import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parseSemicolonCsv, buildArcepIndex, validateArcepRanges } from "../src/utils/arcepCsv.js";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../src/data/arcep");
const SOURCES = {
  MAJNUM: {
    url: "https://extranet.arcep.fr/uploads/MAJNUM.csv",
    pageUrl: "https://extranet.arcep.fr/communications-electroniques/numerotation",
    marker: "MAJNUM : Liste des ressources en numérotation téléphoniques attribuées",
    maxBytes: 8 * 1024 * 1024,
    required: ["EZABPQM", "Tranche_Debut", "Tranche_Fin", "Mnémo", "Territoire", "Date_Attribution"],
  },
  IDENTIFIANTS_CE: {
    url: "https://extranet.arcep.fr/uploads/identifiants_CE.csv",
    pageUrl: "https://extranet.arcep.fr/communications-electroniques/identifiant-ce",
    marker: "Acteurs attributaires ou dépositaires de ressources en numérotation",
    maxBytes: 2 * 1024 * 1024,
    required: ["IDENTITE_OPERATEUR", "CODE_OPERATEUR"],
  },
};
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

export class DatasetChangeConfirmationRequired extends Error {
  constructor(generation, changes) {
    super(`Une nouvelle génération ARCEP a été validée, mais son activation requiert --confirm-generation=${generation}.`);
    this.name = "DatasetChangeConfirmationRequired";
    this.generation = generation;
    this.changes = changes;
  }
}

export class ArcepUpdateAlreadyRunning extends Error {
  constructor() {
    super("Une autre mise à jour ARCEP détient le verrou local; aucune donnée n’a été modifiée.");
    this.name = "ArcepUpdateAlreadyRunning";
  }
}

async function readBoundedBody(response, maxBytes, label) {
  if (!response.body) throw new Error(`${label} sans contenu.`);
  const declaredLength = Number(response.headers?.get("content-length"));
  if (declaredLength && declaredLength > maxBytes) throw new Error(`${label} supérieur à la taille maximale autorisée.`);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > maxBytes) throw new Error(`${label} supérieur à la taille maximale autorisée.`);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, length);
}

async function fetchOfficialCsv(source, fetchImpl) {
  let url = new URL(source.url);
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    if (url.protocol !== "https:" || url.hostname !== "extranet.arcep.fr") {
      throw new Error("Domaine de téléchargement non autorisé.");
    }
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(30_000),
      redirect: "manual",
      headers: { Accept: "text/csv" },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirects === 4) throw new Error("Trop de redirections pendant le téléchargement ARCEP.");
      const location = response.headers?.get("location");
      if (!location) throw new Error("Redirection ARCEP sans destination.");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new Error(`Téléchargement ARCEP refusé : HTTP ${response.status}.`);
    const contentType = response.headers?.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType === "text/html" || contentType === "application/json" || contentType === "application/problem+json") {
      throw new Error(`Réponse ARCEP inattendue pour un CSV : ${contentType}.`);
    }
    return readBoundedBody(response, source.maxBytes, "Fichier ARCEP");
  }
  throw new Error("Trop de redirections pendant le téléchargement ARCEP.");
}

function normalizeText(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

async function fetchPublicationDate(source, fetchImpl, logger, { strict = false } = {}) {
  try {
    let url = new URL(source.pageUrl);
    for (let redirects = 0; redirects <= 4; redirects += 1) {
      if (url.protocol !== "https:" || url.hostname !== "extranet.arcep.fr") {
        throw new Error("Domaine de page de provenance non autorisé.");
      }
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(30_000),
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (redirects === 4) throw new Error("Trop de redirections sur la page de provenance ARCEP.");
        const location = response.headers?.get("location");
        if (!location) throw new Error("Redirection ARCEP sans destination.");
        url = new URL(location, url);
        continue;
      }
      if (!response.ok) throw new Error(`Page de provenance ARCEP inaccessible : HTTP ${response.status}.`);
      const html = (await readBoundedBody(response, PAGE_MAX_BYTES, "Page de provenance ARCEP")).toString("utf8");
      const text = html
        .replace(/<[^>]*>/g, " ")
        .replace(/&eacute;/gi, "é").replace(/&egrave;/gi, "è").replace(/&agrave;/gi, "à")
        .replace(/&ecirc;/gi, "ê").replace(/&ocirc;/gi, "ô").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
        .replace(/\s+/g, " ");
      const normalizedText = normalizeText(text);
      const markerPosition = normalizedText.indexOf(normalizeText(source.marker));
      if (markerPosition < 0) return null;
      const match = normalizedText.slice(markerPosition, markerPosition + 700)
        .match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/);
      if (!match) return null;
      const date = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
      const [year, month, day] = date.split("-").map(Number);
      const parsed = new Date(Date.UTC(year, month - 1, day));
      return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
        ? date : null;
    }
    throw new Error("Trop de redirections sur la page de provenance ARCEP.");
  } catch (error) {
    logger.warn(`Date de provenance ${source.pageUrl} ignorée : ${error.message}`);
    if (strict) throw new Error(`Échec de récupération de la provenance ${source.pageUrl}: ${error.message}`);
    return null;
  }
}

function validateSourceRows(key, rows) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${key} ne contient aucune ligne de données.`);
  const missing = SOURCES[key].required.filter((header) => !Object.hasOwn(rows[0], header));
  if (missing.length) throw new Error(`${key} ne contient pas les colonnes attendues : ${missing.join(", ")}.`);
  return rows;
}

function countValues(items, getValue) {
  const counts = new Map();
  for (const item of items) {
    const value = getValue(item);
    const key = value == null || value === "" ? "[absent]" : String(value);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right, "fr"));
}

export function summarizeGeneration(index) {
  validateArcepRanges(index);
  return {
    allocations: index.length,
    entitiesMatched: index.filter((item) => item.entityName !== null).length,
    territories: countValues(index, (item) => item.territory),
    allocationCodes: countValues(index, (item) => item.allocationCode),
    allocationYears: countValues(index, (item) => item.allocationDate.slice(-4)),
  };
}

function summarizeChanges(previous, next) {
  const changes = [];
  if (previous.allocations !== next.allocations) {
    changes.push(`nombre de ressources ${previous.allocations} → ${next.allocations}`);
  }
  if (previous.entitiesMatched !== next.entitiesMatched) {
    changes.push(`correspondances CE ${previous.entitiesMatched} → ${next.entitiesMatched}`);
  }
  for (const field of ["territories", "allocationCodes", "allocationYears"]) {
    if (!isDeepStrictEqual(previous[field], next[field])) {
      const before = new Map(previous[field]);
      const after = new Map(next[field]);
      const changed = [...new Set([...before.keys(), ...after.keys()])]
        .filter((key) => before.get(key) !== after.get(key));
      const examples = changed.slice(0, 4)
        .map((key) => `${key}: ${before.get(key) || 0} → ${after.get(key) || 0}`)
        .join(", ");
      changes.push(`distribution ${field} modifiée (${changed.length} catégories${examples ? `; ${examples}` : ""})`);
    }
  }
  if (changes.length === 0) changes.push("empreintes sources modifiées malgré des comptes et distributions identiques");
  return changes;
}

function summarizeProfileDifferences(previous, next) {
  if (!previous) return ["aucun snapshot local actif à comparer"];
  const changes = summarizeChanges(previous, next);
  return changes[0] === "empreintes sources modifiées malgré des comptes et distributions identiques"
    ? ["volumes et répartitions identiques"]
    : changes;
}

function isWithinRoot(root, filePath) {
  const relative = path.relative(root, filePath);
  return relative !== "" && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

async function readCurrentGeneration(root, fileSystem) {
  const metadataPath = path.join(root, "metadata.json");
  let metadataBuffer;
  try {
    metadataBuffer = await fileSystem.readFile(metadataPath);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  let metadata;
  try { metadata = JSON.parse(metadataBuffer.toString("utf8")); }
  catch { throw new Error("metadata.json actif est invalide; aucune génération ne sera remplacée."); }
  if (!metadata || typeof metadata.generation !== "string"
    || !/^[a-f0-9]{64}-[a-f0-9]{64}$/.test(metadata.generation)
    || metadata.indexFile !== `processed/${metadata.generation}/index.json`) {
    throw new Error("Métadonnées actives invalides; aucune génération ne sera remplacée.");
  }
  const [numberHash, entitiesHash] = metadata.generation.split("-");
  if (metadata.sources?.MAJNUM?.sha256 !== numberHash
    || metadata.sources?.IDENTIFIANTS_CE?.sha256 !== entitiesHash
    || !Number.isSafeInteger(metadata.sources.MAJNUM.rows)
    || !Number.isSafeInteger(metadata.sources.IDENTIFIANTS_CE.rows)
    || !Number.isSafeInteger(metadata.counts?.entities)
    || !Number.isSafeInteger(metadata.counts?.exactEntityMatches)) {
    throw new Error("Empreintes ou comptes des métadonnées actives invalides; aucune génération ne sera remplacée.");
  }
  const indexPath = path.resolve(root, metadata.indexFile);
  if (!isWithinRoot(root, indexPath)) throw new Error("Le chemin de l’index actif sort du dossier ARCEP.");
  let index;
  try { index = JSON.parse((await fileSystem.readFile(indexPath)).toString("utf8")); }
  catch { throw new Error("Index actif illisible ou invalide; aucune génération ne sera remplacée."); }
  const profile = summarizeGeneration(index);
  const rawRows = {};
  const localSources = {};
  for (const [key, fileStem] of [["MAJNUM", "MAJNUM"], ["IDENTIFIANTS_CE", "identifiants_CE"]]) {
    const source = metadata.sources[key];
    const expectedRawFile = `raw/${fileStem}-${source.sha256}.csv`;
    if (source.rawFile !== expectedRawFile || !Number.isSafeInteger(source.bytes) || source.bytes <= 0) {
      throw new Error(`Provenance du fichier ${key} actif invalide; aucune génération ne sera remplacée.`);
    }
    const rawPath = path.resolve(root, source.rawFile);
    if (!isWithinRoot(root, rawPath)) throw new Error(`Le chemin du fichier ${key} sort du dossier ARCEP.`);
    let raw;
    try { raw = await fileSystem.readFile(rawPath); }
    catch { throw new Error(`Fichier ${key} actif illisible; aucune génération ne sera remplacée.`); }
    const canonicalRaw = Buffer.from(raw.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
    const actualHash = sha256(raw);
    const canonicalHash = sha256(canonicalRaw);
    if (actualHash !== source.sha256 && canonicalHash !== source.sha256) {
      throw new Error(`Empreinte du fichier ${key} actif invalide; aucune génération ne sera remplacée.`);
    }
    if (raw.length !== source.bytes && canonicalRaw.length !== source.bytes) {
      throw new Error(`Taille du fichier ${key} actif incohérente; aucune génération ne sera remplacée.`);
    }
    rawRows[key] = validateSourceRows(key, parseSemicolonCsv(raw));
    if (rawRows[key].length !== source.rows) throw new Error(`Nombre de lignes du fichier ${key} actif incohérent.`);
    localSources[key] = {
      registeredSha256: source.sha256,
      rawSha256: actualHash,
      normalizedSha256: canonicalHash,
      rows: rawRows[key].length,
      bytes: raw.length,
      registeredBytes: source.bytes,
    };
  }
  const rebuilt = buildArcepIndex(rawRows.MAJNUM, rawRows.IDENTIFIANTS_CE);
  if (!isDeepStrictEqual(rebuilt.ranges, index)) {
    throw new Error("Index actif différent des sources brutes; aucune génération ne sera remplacée.");
  }
  if (!Number.isSafeInteger(metadata.counts?.allocations)
    || metadata.counts.allocations !== index.length
    || metadata.sources?.MAJNUM?.rows !== index.length
    || metadata.counts.entities !== metadata.sources?.IDENTIFIANTS_CE?.rows
    || metadata.counts.exactEntityMatches !== profile.entitiesMatched) {
    throw new Error("Comptes des métadonnées et de l’index actif incohérents; aucune génération ne sera remplacée.");
  }
  return { metadata, index, profile, localSources };
}

function makeMetadata({ generation, numberHash, entitiesHash, numbersBuffer, entitiesBuffer, numbers, entities, index, dates, now }) {
  const sourceMetadata = (key, source, buffer, hash, rows, publishedDate) => ({
    dataset: key === "MAJNUM" ? "Ressources en numérotation téléphonique" : "Identifiants de communications électroniques",
    url: source.url,
    datasetUrl: key === "MAJNUM"
      ? "https://www.data.gouv.fr/datasets/ressources-en-numerotation-telephonique"
      : "https://www.data.gouv.fr/datasets/identifiants-de-communications-electroniques",
    producer: "ARCEP",
    license: "Licence Ouverte / Open Licence",
    attribution: `Source : ARCEP, ${key === "MAJNUM" ? "MAJNUM" : "Identifiants CE"}, https://www.data.gouv.fr/datasets/${key === "MAJNUM" ? "ressources-en-numerotation-telephonique" : "identifiants-de-communications-electroniques"}, mise à jour le ${publishedDate || "date non fournie par l’Extranet"}.`,
    sha256: hash,
    bytes: buffer.length,
    rows: rows.length,
    rawFile: `raw/${key === "MAJNUM" ? "MAJNUM" : "identifiants_CE"}-${hash}.csv`,
    encoding: "windows-1252 (CSV ANSI annoncé par la source)",
    delimiter: ";",
    publishedDate,
  });
  return {
    generation,
    activatedAt: now().toISOString(),
    indexFile: `processed/${generation}/index.json`,
    counts: { allocations: index.ranges.length, entities: entities.length, exactEntityMatches: index.mappedCount },
    sources: {
      MAJNUM: sourceMetadata("MAJNUM", SOURCES.MAJNUM, numbersBuffer, numberHash, numbers, dates.MAJNUM),
      IDENTIFIANTS_CE: sourceMetadata("IDENTIFIANTS_CE", SOURCES.IDENTIFIANTS_CE, entitiesBuffer, entitiesHash, entities, dates.IDENTIFIANTS_CE),
    },
    limits: [
      "Les allocations ne prouvent pas l’attribution du numéro à un utilisateur final.",
      "Les données ne déterminent pas l’opérateur actuel d’un numéro porté.",
      "Une ressource attribuée par l’ARCEP n’est pas un indicateur de spam.",
      "Le rapprochement avec les identifiants CE est exact sur le code, sans correspondance approximative.",
    ],
  };
}

async function writeVerifiedTemp({ directory, fileName, buffer, fileSystem, temporaryFiles, validate }) {
  await fileSystem.mkdir(directory, { recursive: true });
  const temporaryPath = path.join(directory, `.${fileName}.${randomUUID()}.tmp`);
  try {
    await fileSystem.writeFile(temporaryPath, buffer, { flag: "wx", mode: 0o600 });
    temporaryFiles.add(temporaryPath);
  } catch (error) {
    if (error.code !== "EEXIST") temporaryFiles.add(temporaryPath);
    throw error;
  }
  const written = await fileSystem.readFile(temporaryPath);
  if (!Buffer.from(written).equals(buffer) || sha256(written) !== sha256(buffer)) {
    throw new Error(`Vérification du fichier temporaire échouée : ${fileName}.`);
  }
  await validate(written);
  return temporaryPath;
}

async function ensureImmutableFile({ temporaryPath, destinationPath, expectedBuffer, fileSystem, validate }) {
  try {
    const existing = await fileSystem.readFile(destinationPath);
    if (!Buffer.from(existing).equals(expectedBuffer) || sha256(existing) !== sha256(expectedBuffer)) {
      throw new Error(`Le fichier versionné existe mais son contenu est différent ou corrompu : ${destinationPath}`);
    }
    await validate(existing);
    return "reused";
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await fileSystem.link(temporaryPath, destinationPath);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const existing = await fileSystem.readFile(destinationPath);
    if (!Buffer.from(existing).equals(expectedBuffer) || sha256(existing) !== sha256(expectedBuffer)) {
      throw new Error(`Collision avec un fichier versionné invalide : ${destinationPath}`);
    }
    await validate(existing);
    return "reused";
  }
  const published = await fileSystem.readFile(destinationPath);
  if (!Buffer.from(published).equals(expectedBuffer) || sha256(published) !== sha256(expectedBuffer)) {
    throw new Error(`Vérification après publication échouée : ${destinationPath}`);
  }
  await validate(published);
  return "published";
}

async function publishMetadata({ root, metadata, fileSystem, temporaryFiles }) {
  const metadataPath = path.join(root, "metadata.json");
  const content = Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`, "utf8");
  const tempPath = await writeVerifiedTemp({
    directory: root,
    fileName: "metadata.json",
    buffer: content,
    fileSystem,
    temporaryFiles,
    validate: async (bytes) => {
      const parsed = JSON.parse(bytes.toString("utf8"));
      if (!isDeepStrictEqual(parsed, metadata)) throw new Error("Métadonnées temporaires incohérentes.");
    },
  });
  await fileSystem.rename(tempPath, metadataPath);
  temporaryFiles.delete(tempPath);
}

async function cleanTemporaryFiles(fileSystem, temporaryFiles) {
  const failures = [];
  for (const temporaryPath of temporaryFiles) {
    try { await fileSystem.rm(temporaryPath, { force: true }); }
    catch (error) { failures.push(`${temporaryPath}: ${error.message}`); }
  }
  return failures;
}

async function cleanAbandonedTemporaryFiles(root, fileSystem, logger) {
  const allowed = /^\.(?:MAJNUM-[a-f0-9]{64}\.csv|identifiants_CE-[a-f0-9]{64}\.csv|index\.json|metadata\.json)\.[0-9a-f-]{36}\.tmp$/;
  const directories = [root, path.join(root, "raw"), path.join(root, "processed")];
  let removed = 0;
  for (let cursor = 0; cursor < directories.length; cursor += 1) {
    const directory = directories[cursor];
    const entries = await fileSystem.readdir(directory, { withFileTypes: true }).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) directories.push(entryPath);
      else if (entry.isFile() && allowed.test(entry.name)) {
        await fileSystem.rm(entryPath, { force: true });
        removed += 1;
      }
    }
  }
  if (removed) logger.log(`Fichiers temporaires abandonnés supprimés : ${removed}.`);
}

async function runArcepUpdateUnlocked({
  root = DEFAULT_ROOT,
  fetchImpl = globalThis.fetch,
  fileSystem = fs,
  confirmGeneration = null,
  now = () => new Date(),
  logger = console,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("Aucun transport HTTP disponible.");
  const absoluteRoot = path.resolve(root);
  const [numbersBuffer, entitiesBuffer] = await Promise.all([
    fetchOfficialCsv(SOURCES.MAJNUM, fetchImpl),
    fetchOfficialCsv(SOURCES.IDENTIFIANTS_CE, fetchImpl),
  ]);
  const dates = Object.fromEntries(await Promise.all(Object.entries(SOURCES).map(async ([key, source]) => [
    key,
    await fetchPublicationDate(source, fetchImpl, logger),
  ])));

  const numbers = validateSourceRows("MAJNUM", parseSemicolonCsv(numbersBuffer));
  const entities = validateSourceRows("IDENTIFIANTS_CE", parseSemicolonCsv(entitiesBuffer));
  const index = buildArcepIndex(numbers, entities);
  if (index.ranges.length !== numbers.length || index.entityCount !== entities.length
    || index.mappedCount > index.ranges.length) {
    throw new Error("Les comptes CSV et index générés sont incohérents.");
  }
  const numberHash = sha256(numbersBuffer);
  const entitiesHash = sha256(entitiesBuffer);
  const generation = `${numberHash}-${entitiesHash}`;
  const current = await readCurrentGeneration(absoluteRoot, fileSystem);

  if (current?.metadata.generation === generation) {
    const metadata = structuredClone(current.metadata);
    let metadataChanged = false;
    for (const key of ["MAJNUM", "IDENTIFIANTS_CE"]) {
      if (dates[key] && metadata.sources[key].publishedDate !== dates[key]) {
        metadata.sources[key].publishedDate = dates[key];
        metadata.sources[key].attribution = `Source : ARCEP, ${key === "MAJNUM" ? "MAJNUM" : "Identifiants CE"}, https://www.data.gouv.fr/datasets/${key === "MAJNUM" ? "ressources-en-numerotation-telephonique" : "identifiants-de-communications-electroniques"}, mise à jour le ${dates[key]}.`;
        metadataChanged = true;
      }
    }
    if (metadataChanged) {
      const temporaryFiles = new Set();
      try { await publishMetadata({ root: absoluteRoot, metadata, fileSystem, temporaryFiles }); }
      finally {
        const failures = await cleanTemporaryFiles(fileSystem, temporaryFiles);
        if (failures.length) logger.warn(`Temporaires de métadonnées à nettoyer : ${failures.join("; ")}`);
      }
    }
    logger.log(metadataChanged
      ? "Les CSV et l’index sont inchangés; les métadonnées de provenance ont été actualisées."
      : "Les CSV et l’index sont inchangés; aucune génération n’a été publiée.");
    logger.log(`Tranches MAJNUM : ${index.ranges.length}; identifiants CE : ${index.entityCount}; correspondances exactes : ${index.mappedCount}.`);
    return { status: "unchanged", generation, metadataChanged };
  }

  const profile = summarizeGeneration(index.ranges);
  if (current && confirmGeneration !== generation) {
    const changes = summarizeChanges(current.profile, profile);
    throw new DatasetChangeConfirmationRequired(generation, changes);
  }

  const metadata = makeMetadata({
    generation, numberHash, entitiesHash, numbersBuffer, entitiesBuffer, numbers, entities, index, dates, now,
  });
  const rawFiles = {
    MAJNUM: `MAJNUM-${numberHash}.csv`,
    IDENTIFIANTS_CE: `identifiants_CE-${entitiesHash}.csv`,
  };
  metadata.sources.MAJNUM.rawFile = `raw/${rawFiles.MAJNUM}`;
  metadata.sources.IDENTIFIANTS_CE.rawFile = `raw/${rawFiles.IDENTIFIANTS_CE}`;
  const processedDirectory = path.join(absoluteRoot, "processed", generation);
  const indexPath = path.join(processedDirectory, "index.json");
  const indexBuffer = Buffer.from(`${JSON.stringify(index.ranges, null, 2)}\n`, "utf8");
  const temporaryFiles = new Set();
  const rawBuffers = { MAJNUM: numbersBuffer, IDENTIFIANTS_CE: entitiesBuffer };
  const staged = {};
  try {
    for (const key of ["MAJNUM", "IDENTIFIANTS_CE"]) {
      staged[key] = await writeVerifiedTemp({
        directory: path.join(absoluteRoot, "raw"),
        fileName: rawFiles[key],
        buffer: rawBuffers[key],
        fileSystem,
        temporaryFiles,
        validate: async (bytes) => {
          if (sha256(bytes) !== metadata.sources[key].sha256) throw new Error(`${key} temporaire : empreinte invalide.`);
          const parsed = validateSourceRows(key, parseSemicolonCsv(bytes));
          if (parsed.length !== metadata.sources[key].rows) throw new Error(`${key} temporaire : nombre de lignes incohérent.`);
        },
      });
    }
    staged.index = await writeVerifiedTemp({
      directory: processedDirectory,
      fileName: "index.json",
      buffer: indexBuffer,
      fileSystem,
      temporaryFiles,
      validate: async (bytes) => {
        const parsed = JSON.parse(bytes.toString("utf8"));
        validateArcepRanges(parsed);
        if (!isDeepStrictEqual(parsed, index.ranges) || parsed.length !== numbers.length) {
          throw new Error("Index temporaire : contenu ou nombre de lignes incohérent.");
        }
      },
    });

    for (const key of ["MAJNUM", "IDENTIFIANTS_CE"]) {
      const destinationPath = path.join(absoluteRoot, "raw", rawFiles[key]);
      await ensureImmutableFile({
        temporaryPath: staged[key],
        destinationPath,
        expectedBuffer: rawBuffers[key],
        fileSystem,
        validate: async (bytes) => {
          if (sha256(bytes) !== metadata.sources[key].sha256) throw new Error(`${key} versionné : empreinte invalide.`);
          validateSourceRows(key, parseSemicolonCsv(bytes));
        },
      });
    }
    await ensureImmutableFile({
      temporaryPath: staged.index,
      destinationPath: indexPath,
      expectedBuffer: indexBuffer,
      fileSystem,
      validate: async (bytes) => {
        const parsed = JSON.parse(bytes.toString("utf8"));
        validateArcepRanges(parsed);
        if (!isDeepStrictEqual(parsed, index.ranges)) throw new Error("Index versionné : contenu incohérent.");
      },
    });

    await publishMetadata({ root: absoluteRoot, metadata, fileSystem, temporaryFiles });
  } finally {
    const failures = await cleanTemporaryFiles(fileSystem, temporaryFiles);
    if (failures.length) logger.warn(`Fichiers temporaires non supprimés : ${failures.join("; ")}`);
  }

  logger.log(`Nouvelle génération ARCEP activée (${generation}).`);
  logger.log(`Tranches MAJNUM : ${index.ranges.length}; identifiants CE : ${index.entityCount}; correspondances exactes : ${index.mappedCount}.`);
  return { status: "activated", generation, profile };
}

async function runArcepCheckOnly({
  root = DEFAULT_ROOT,
  fetchImpl = globalThis.fetch,
  fileSystem = fs,
  logger = console,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("Aucun transport HTTP disponible.");
  const absoluteRoot = path.resolve(root);
  const [numbersBuffer, entitiesBuffer] = await Promise.all([
    fetchOfficialCsv(SOURCES.MAJNUM, fetchImpl),
    fetchOfficialCsv(SOURCES.IDENTIFIANTS_CE, fetchImpl),
  ]);
  const dates = Object.fromEntries(await Promise.all(Object.entries(SOURCES).map(async ([key, source]) => [
    key,
    await fetchPublicationDate(source, fetchImpl, logger, { strict: true }),
  ])));
  const numbers = validateSourceRows("MAJNUM", parseSemicolonCsv(numbersBuffer));
  const entities = validateSourceRows("IDENTIFIANTS_CE", parseSemicolonCsv(entitiesBuffer));
  const index = buildArcepIndex(numbers, entities);
  if (index.ranges.length !== numbers.length || index.entityCount !== entities.length
    || index.mappedCount > index.ranges.length) {
    throw new Error("Les comptes CSV et index générés sont incohérents.");
  }
  const numberHash = sha256(numbersBuffer);
  const entitiesHash = sha256(entitiesBuffer);
  const generation = `${numberHash}-${entitiesHash}`;
  const current = await readCurrentGeneration(absoluteRoot, fileSystem);
  const profile = summarizeGeneration(index.ranges);
  const localRows = current ? {
    MAJNUM: current.localSources.MAJNUM.rows,
    IDENTIFIANTS_CE: current.localSources.IDENTIFIANTS_CE.rows,
  } : {};
  const remoteSources = { MAJNUM: numbersBuffer, IDENTIFIANTS_CE: entitiesBuffer };
  const localSourceReport = current?.localSources || {};
  const sources = Object.fromEntries(Object.keys(SOURCES).map((key) => {
    const local = localSourceReport[key];
    const remoteBuffer = remoteSources[key];
    const remoteHash = sha256(remoteBuffer);
    const localHashMatches = local && [local.rawSha256, local.normalizedSha256, local.registeredSha256].includes(remoteHash);
    return [key, {
      localSha256: local?.rawSha256 || null,
      localRegisteredSha256: local?.registeredSha256 || null,
      remoteSha256: remoteHash,
      localRows: localRows[key] ?? null,
      remoteRows: key === "MAJNUM" ? numbers.length : entities.length,
      identical: Boolean(local && remoteHash === local.registeredSha256),
      localBytesIdentical: Boolean(local && remoteHash === local.rawSha256),
      registeredContentMatches: Boolean(localHashMatches),
      provenance: {
        remotePageDate: dates[key],
        localPublishedDate: current?.metadata.sources[key].publishedDate ?? null,
        note: "La date de la fiche descriptive ne prouve pas une modification du CSV.",
      },
    }];
  }));
  return {
    status: "checked",
    activeGeneration: current?.metadata.generation || null,
    remoteGeneration: generation,
    generationIdentical: current?.metadata.generation === generation,
    sources,
    activeProfile: current?.profile || null,
    remoteProfile: profile,
    profileDifferences: summarizeProfileDifferences(current?.profile, profile),
    provenanceNote: "La date de publication provient de la fiche descriptive ARCEP; elle est distincte du contenu du CSV, de sa récupération et de son activation locale.",
  };
}

export async function runArcepUpdate(options = {}) {
  const fileSystem = options.fileSystem || fs;
  const root = path.resolve(options.root || DEFAULT_ROOT);
  if (options.checkOnly) {
    if (options.confirmGeneration) throw new Error("Le mode check-only ne peut pas être combiné avec une confirmation d’activation.");
    return runArcepCheckOnly({ ...options, root, fileSystem });
  }
  await fileSystem.mkdir(root, { recursive: true });
  const lockPath = path.join(root, ".arcep-update.lock");
  let lockHandle = null;
  try {
    lockHandle = await fileSystem.open(lockPath, "wx", 0o600);
    await lockHandle.writeFile(`${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`);
    await lockHandle.sync();
    await lockHandle.close();
    lockHandle = null;
  } catch (error) {
    await lockHandle?.close().catch(() => {});
    if (lockHandle) await fileSystem.rm(lockPath, { force: true }).catch(() => {});
    if (error.code === "EEXIST") throw new ArcepUpdateAlreadyRunning();
    throw error;
  }
  try {
    await cleanAbandonedTemporaryFiles(root, fileSystem, options.logger || console);
    return await runArcepUpdateUnlocked({ ...options, root, fileSystem });
  } finally {
    await fileSystem.rm(lockPath, { force: true }).catch((error) => {
      (options.logger || console).warn(`Verrou d’import à supprimer manuellement : ${error.message}`);
    });
  }
}

export function parseArcepCliOptions(argv = process.argv.slice(2), env = process.env) {
  const confirmationArgument = argv.find((argument) => argument.startsWith("--confirm-generation="));
  const confirmationFromArgument = confirmationArgument?.slice("--confirm-generation=".length);
  if (confirmationArgument && !confirmationFromArgument) {
    throw new Error("La valeur de --confirm-generation est absente.");
  }
  const hasNpmConfirmation = Object.hasOwn(env, "npm_config_confirm_generation");
  const confirmationFromNpm = env.npm_config_confirm_generation;
  if (hasNpmConfirmation && !confirmationFromNpm) {
    throw new Error("La valeur de npm_config_confirm_generation est invalide.");
  }
  const confirmGeneration = confirmationFromArgument || confirmationFromNpm || null;
  const npmCheckOnlyValue = env.npm_config_check_only;
  const normalizedNpmCheckOnly = npmCheckOnlyValue == null ? null : String(npmCheckOnlyValue).toLowerCase();
  if (normalizedNpmCheckOnly !== null && !["true", "1", "false", "0"].includes(normalizedNpmCheckOnly)) {
    throw new Error("La valeur de npm_config_check_only est invalide; utilisez true ou false.");
  }
  const npmCheckOnly = ["true", "1"].includes(normalizedNpmCheckOnly);
  const checkOnly = argv.includes("--check-only") || npmCheckOnly;
  if (checkOnly && confirmGeneration) {
    throw new Error("--check-only ne peut pas être combiné avec --confirm-generation.");
  }
  return { checkOnly, confirmGeneration };
}

export async function runArcepCli({
  argv = process.argv.slice(2),
  env = process.env,
  runUpdate = runArcepUpdate,
  logger = console,
} = {}) {
  const options = parseArcepCliOptions(argv, env);
  const result = await runUpdate(options);
  if (options.checkOnly) logger.log(JSON.stringify(result, null, 2));
  return result;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH;
if (isMain) {
  runArcepCli()
    .catch((error) => {
      if (error instanceof DatasetChangeConfirmationRequired) {
        console.error(`${error.message}\nChangements détectés : ${error.changes.join("; ")}.`);
        console.error("Après examen des empreintes et des changements, relancez explicitement avec l’argument exact affiché pour activer cette génération.");
      } else {
        console.error(`Échec de l’import ARCEP : ${error.message}`);
      }
      process.exitCode = 1;
    });
}

export { DEFAULT_ROOT, SOURCES };

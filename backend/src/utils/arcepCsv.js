import { TextDecoder } from "node:util";

export function parseSemicolonCsv(buffer) {
  const text = new TextDecoder("windows-1252").decode(buffer).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ";") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("CSV ARCEP invalide : guillemet non fermé.");
  if (field.length || row.length) { row.push(field); if (row.some((value) => value !== "")) rows.push(row); }
  if (rows.length < 2) throw new Error("CSV ARCEP invalide : en-tête ou données absents.");

  const headers = rows[0].map((header) => header.trim());
  if (new Set(headers).size !== headers.length || headers.some((header) => !header)) throw new Error("CSV ARCEP invalide : en-têtes vides ou dupliqués.");
  return rows.slice(1).map((values, index) => {
    if (values.length !== headers.length) throw new Error(`CSV ARCEP invalide : ligne ${index + 2}, nombre de colonnes incorrect.`);
    return Object.fromEntries(headers.map((header, column) => [header, values[column].trim()]));
  });
}

export function isValidArcepDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value || "");
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

export function validateArcepRanges(ranges) {
  if (!Array.isArray(ranges)) throw new Error("Index MAJNUM invalide : liste attendue.");
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index];
    if (!range || typeof range !== "object"
      || typeof range.start !== "string" || typeof range.end !== "string"
      || !/^\d+$/.test(range.start) || !/^\d+$/.test(range.end)
      || range.start.length !== range.end.length || range.start > range.end
      || typeof range.allocationCode !== "string" || !range.allocationCode.trim()
      || typeof range.territory !== "string" || !range.territory.trim()
      || typeof range.resource !== "string" || !range.resource.trim()
      || (range.entityName !== null && typeof range.entityName !== "string")
      || !isValidArcepDate(range.allocationDate)) {
      throw new Error(`Index MAJNUM invalide : champs obligatoires incorrects à l’entrée ${index + 1}.`);
    }
    if (index > 0) {
      const previous = ranges[index - 1];
      if (previous.start.length > range.start.length
        || (previous.start.length === range.start.length && previous.start > range.start)) {
        throw new Error("Index MAJNUM invalide : plages non triées.");
      }
      if (previous.start.length === range.start.length && previous.end >= range.start) {
        throw new Error(`MAJNUM incohérent : plages dupliquées ou chevauchantes (${previous.start}-${previous.end}, ${range.start}-${range.end}).`);
      }
    }
  }
  return ranges;
}

export function buildArcepIndex(numberRows, entityRows) {
  if (!Array.isArray(numberRows) || !Array.isArray(entityRows) || numberRows.length === 0 || entityRows.length === 0) {
    throw new Error("CSV ARCEP incomplet : aucune ressource ou aucun identifiant CE.");
  }
  const entities = new Map();
  for (let index = 0; index < entityRows.length; index += 1) {
    const entity = entityRows[index];
    const code = entity.CODE_OPERATEUR?.trim();
    const name = entity.IDENTITE_OPERATEUR?.trim();
    if (!code || !name) throw new Error("Identifiants CE incohérent : code ou raison sociale absent.");
    if (entities.has(code)) throw new Error(`Identifiants CE incohérent : code dupliqué (${code}) à la ligne ${index + 2}.`);
    entities.set(code, name);
  }

  const ranges = numberRows.map((record, index) => {
    if (!record || typeof record !== "object") throw new Error(`MAJNUM incohérent : ligne invalide à la ligne ${index + 2}.`);
    const start = record.Tranche_Debut?.trim();
    const end = record.Tranche_Fin?.trim();
    const code = record.Mnémo?.trim();
    const resource = record.EZABPQM?.trim();
    if (!start || !end || !/^\d+$/.test(start) || !/^\d+$/.test(end) || start.length !== end.length || start > end) {
      throw new Error(`MAJNUM incohérent : bornes invalides à la ligne ${index + 2}.`);
    }
    if (!code || !record.Territoire?.trim() || !resource || !isValidArcepDate(record.Date_Attribution)) {
      throw new Error(`MAJNUM incohérent : champ obligatoire invalide à la ligne ${index + 2}.`);
    }
    return {
      start, end, allocationCode: code,
      entityName: entities.get(code) || null,
      territory: record.Territoire.trim(),
      allocationDate: record.Date_Attribution,
      resource,
    };
  }).sort((a, b) => a.start.length - b.start.length || a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  validateArcepRanges(ranges);
  return { ranges, entityCount: entities.size, mappedCount: ranges.filter((range) => range.entityName).length };
}

export function findArcepRange(ranges, nationalNumber) {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = ranges[middle];
    if (nationalNumber.length < range.start.length) high = middle - 1;
    else if (nationalNumber.length > range.start.length) low = middle + 1;
    else if (nationalNumber < range.start) high = middle - 1;
    else if (nationalNumber > range.end) low = middle + 1;
    else return range;
  }
  return null;
}

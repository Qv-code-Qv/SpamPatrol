import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  ArcepUpdateAlreadyRunning,
  DatasetChangeConfirmationRequired,
  parseArcepCliOptions,
  runArcepCli,
  runArcepUpdate,
} from "../scripts/arcepUpdate.js";

const quietLogger = { log() {}, warn() {}, error() {} };
const hashes = (buffer) => createHash("sha256").update(buffer).digest("hex");
const generationFor = (numbers, entities = makeEntitiesCsv()) => `${hashes(numbers)}-${hashes(entities)}`;

function makeCsv(count = 2, { date = "01/01/2020", code = "ABCD" } = {}) {
  const rows = [];
  for (let index = 0; index < count; index += 1) {
    const start = String(6_000_000_000 + index * 100).padStart(10, "0");
    const end = String(Number(start) + 9).padStart(10, "0");
    rows.push(`06000;${start};${end};${code};METROPOLE;${date}`);
  }
  return Buffer.from([
    "EZABPQM;Tranche_Debut;Tranche_Fin;Mnémo;Territoire;Date_Attribution",
    ...rows,
  ].join("\r\n") + "\r\n", "latin1");
}

function makeEntitiesCsv(name = "Entite test") {
  return Buffer.from(`IDENTITE_OPERATEUR;CODE_OPERATEUR\r\n${name};ABCD\r\n`, "latin1");
}

function makeFetcher({ numbers = makeCsv(), entities = makeEntitiesCsv(), pageStatus = 200, redirectTo = null, csvContentType = "text/csv", pageDate = "19/10/2026" } = {}) {
  const calls = [];
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    calls.push({ url: url.href, options });
    if (url.pathname.endsWith("/MAJNUM.csv")) {
      if (redirectTo) return new Response(null, { status: 302, headers: { location: redirectTo } });
      return new Response(numbers, { status: 200, headers: { "content-type": csvContentType } });
    }
    if (url.pathname.endsWith("/identifiants_CE.csv")) {
      return new Response(entities, { status: 200, headers: { "content-type": "text/csv" } });
    }
    if (url.pathname.includes("/numerotation")) {
      if (pageStatus !== 200) return new Response("indisponible", { status: pageStatus });
      return new Response(`<h1>MAJNUM : Liste des ressources en numérotation téléphoniques attribuées</h1><p>${pageDate}</p>`, { status: 200 });
    }
    if (url.pathname.includes("/identifiant-ce")) {
      if (pageStatus !== 200) return new Response("indisponible", { status: pageStatus });
      return new Response(`<h1>Acteurs attributaires ou dépositaires de ressources en numérotation</h1><p>${pageDate}</p>`, { status: 200 });
    }
    throw new Error(`URL inattendue dans le test : ${url.href}`);
  };
  return { fetchImpl, calls };
}

async function createRoot(t) {
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "spampatrol-update-test-"));
  const root = path.join(temporaryDirectory, "arcep");
  t.after(() => fs.rm(temporaryDirectory, { recursive: true, force: true }));
  return root;
}

async function readMetadata(root) {
  return JSON.parse(await fs.readFile(path.join(root, "metadata.json"), "utf8"));
}

async function seedActive(root, count = 2) {
  const { fetchImpl } = makeFetcher({ numbers: makeCsv(count) });
  await runArcepUpdate({ root, fetchImpl, logger: quietLogger, now: () => new Date("2026-10-19T15:00:00.000Z") });
  return readMetadata(root);
}

async function allFiles(directory) {
  let result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  })) {
    const entryPath = path.join(directory, entry.name);
    result = result.concat(entry.isDirectory() ? await allFiles(entryPath) : [entryPath]);
  }
  return result;
}

function withFault(operation, failAt, implementation) {
  let calls = 0;
  return new Proxy(fs, {
    get(target, property) {
      if (property === operation) {
        return async (...args) => {
          calls += 1;
          if (calls === failAt) return implementation(target, ...args);
          return target[property](...args);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function readOnlyFileSystem() {
  const mutations = ["mkdir", "open", "writeFile", "appendFile", "rename", "link", "copyFile", "rm", "unlink", "truncate"];
  const calls = [];
  return {
    calls,
    fileSystem: new Proxy(fs, {
      get(target, property) {
        if (mutations.includes(property)) return async (...args) => {
          calls.push({ operation: property, args });
          throw new Error(`Écriture interdite pendant check-only: ${property}`);
        };
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  };
}

async function fileSnapshot(root) {
  const snapshot = new Map();
  for (const file of await allFiles(root)) snapshot.set(path.relative(root, file), hashes(await fs.readFile(file)));
  return snapshot;
}

test("import module is inert until the explicit update function is called", () => {
  assert.equal(typeof runArcepUpdate, "function");
});

test("npm check-only configuration reaches the backend CLI without falling through to import mode", async () => {
  assert.deepEqual(parseArcepCliOptions([], { npm_config_check_only: "true" }), {
    checkOnly: true,
    confirmGeneration: null,
  });
  assert.deepEqual(parseArcepCliOptions(["--check-only"], {}), {
    checkOnly: true,
    confirmGeneration: null,
  });
  assert.deepEqual(parseArcepCliOptions([], {}), {
    checkOnly: false,
    confirmGeneration: null,
  });

  const seen = [];
  await runArcepCli({
    argv: [],
    env: { npm_config_check_only: "true" },
    runUpdate: async (options) => { seen.push(options); return { status: "checked" }; },
    logger: quietLogger,
  });
  assert.deepEqual(seen, [{ checkOnly: true, confirmGeneration: null }]);

  const rootPackage = JSON.parse(await fs.readFile(new URL("../../package.json", import.meta.url), "utf8"));
  const backendPackage = JSON.parse(await fs.readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(rootPackage.scripts["arcep:update"], "node backend/scripts/arcepUpdate.js");
  assert.equal(backendPackage.scripts["arcep:update"], "node scripts/arcepUpdate.js");
  assert.equal(rootPackage.scripts["arcep:update"].includes("npm run"), false);
});

test("npm forwards a check-only request to a harmless synthetic CLI without invoking ARCEP", async (t) => {
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "spampatrol-npm-args-test-"));
  t.after(() => fs.rm(temporaryDirectory, { recursive: true, force: true }));
  const probeScript = "node probe.js";
  await fs.writeFile(path.join(temporaryDirectory, "package.json"), JSON.stringify({
    private: true,
    scripts: { probe: probeScript },
  }));
  await fs.writeFile(path.join(temporaryDirectory, "probe.js"),
    "console.log(JSON.stringify({args:process.argv.slice(2),checkOnly:process.env.npm_config_check_only}));\n");
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => key.toLowerCase() !== "npm_config_check_only"));
  const command = process.platform === "win32"
    ? `Set-Location -LiteralPath '${temporaryDirectory.replaceAll("'", "''")}'; npm run probe -- --check-only`
    : "npm run probe -- --check-only";
  const result = process.platform === "win32"
    ? spawnSync("pwsh.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
      cwd: temporaryDirectory, encoding: "utf8", env,
    })
    : spawnSync("npm", ["run", "probe", "--", "--check-only"], {
      cwd: temporaryDirectory, encoding: "utf8", env,
    });

  assert.equal(result.status, 0, result.stderr);
  const payload = result.stdout.split(/\r?\n/).find((line) => line.startsWith("{"));
  assert.ok(payload, result.stdout);
  const forwarded = JSON.parse(payload);
  const parsed = parseArcepCliOptions(forwarded.args, { npm_config_check_only: forwarded.checkOnly });
  assert.equal(parsed.checkOnly, true);
});

test("check-only and generation confirmation are rejected before invoking the updater", async () => {
  const shouldNotRun = async () => { throw new Error("updater must not run"); };
  for (const [argv, env] of [
    [["--check-only", "--confirm-generation=abc"], {}],
    [[], { npm_config_check_only: "true", npm_config_confirm_generation: "abc" }],
  ]) {
    await assert.rejects(runArcepCli({ argv, env, runUpdate: shouldNotRun }), /ne peut pas être combiné/);
  }
});

test("simulated initial import publishes verified raw files, index, and metadata last", async (t) => {
  const root = await createRoot(t);
  const numbers = makeCsv();
  const entities = makeEntitiesCsv();
  const { fetchImpl, calls } = makeFetcher({ numbers, entities });
  const result = await runArcepUpdate({ root, fetchImpl, logger: quietLogger, now: () => new Date("2026-12-11T12:00:00.000Z") });
  const metadata = await readMetadata(root);

  assert.equal(result.status, "activated");
  assert.equal(calls.length, 4);
  assert.equal(metadata.counts.allocations, 2);
  assert.equal(metadata.sources.MAJNUM.sha256, hashes(numbers));
  assert.equal(metadata.sources.IDENTIFIANTS_CE.sha256, hashes(entities));
  assert.equal(metadata.activatedAt, "2026-12-11T12:00:00.000Z");
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, metadata.indexFile), "utf8")).map((item) => item.start), [
    "6000000000", "6000000100",
  ]);
  assert.deepEqual(await fs.readFile(path.join(root, metadata.sources.MAJNUM.rawFile)), numbers);
  assert.equal((await allFiles(root)).some((file) => file.endsWith(".tmp")), false);
});

test("identical source bytes reuse the active generation without rewriting it", async (t) => {
  const root = await createRoot(t);
  const original = await seedActive(root);
  const { fetchImpl } = makeFetcher();
  const result = await runArcepUpdate({ root, fetchImpl, logger: quietLogger });
  const current = await readMetadata(root);

  assert.equal(result.status, "unchanged");
  assert.deepEqual(current, original);
});

test("same CSV generation can update page provenance without changing its activation time", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const { fetchImpl } = makeFetcher({ pageDate: "20/10/2026" });
  const result = await runArcepUpdate({ root, fetchImpl, logger: quietLogger });
  const current = await readMetadata(root);

  assert.equal(result.status, "unchanged");
  assert.equal(result.metadataChanged, true);
  assert.equal(current.generation, previous.generation);
  assert.equal(current.activatedAt, previous.activatedAt);
  assert.equal(current.sources.MAJNUM.publishedDate, "2026-10-20");
});

test("abandoned importer temporary files are cleaned under the exclusive lock", async (t) => {
  const root = await createRoot(t);
  const metadata = await seedActive(root);
  const uuid = "11111111-1111-4111-8111-111111111111";
  const staleFiles = [
    path.join(root, `.metadata.json.${uuid}.tmp`),
    path.join(root, "raw", `.MAJNUM-${"a".repeat(64)}.csv.${uuid}.tmp`),
    path.join(root, "processed", metadata.generation, `.index.json.${uuid}.tmp`),
  ];
  const unrelated = path.join(root, "raw", "operator-notes.tmp");
  for (const file of [...staleFiles, unrelated]) await fs.writeFile(file, "temporary");

  const { fetchImpl } = makeFetcher();
  await runArcepUpdate({ root, fetchImpl, logger: quietLogger });
  for (const file of staleFiles) await assert.rejects(fs.access(file), { code: "ENOENT" });
  await fs.access(unrelated);
});

test("a concurrent update is rejected before it can contact the source", async (t) => {
  const root = await createRoot(t);
  let markStarted;
  let releaseFirst;
  const started = new Promise((resolve) => { markStarted = resolve; });
  const hold = new Promise((resolve) => { releaseFirst = resolve; });
  const underlying = makeFetcher().fetchImpl;
  let fetchCalls = 0;
  const blockingFetch = async (...args) => {
    fetchCalls += 1;
    markStarted();
    await hold;
    return underlying(...args);
  };
  const firstUpdate = runArcepUpdate({ root, fetchImpl: blockingFetch, logger: quietLogger });
  await started;
  const secondFetcher = makeFetcher();
  await assert.rejects(
    runArcepUpdate({ root, fetchImpl: secondFetcher.fetchImpl, logger: quietLogger }),
    ArcepUpdateAlreadyRunning,
  );
  assert.equal(secondFetcher.calls.length, 0);
  releaseFirst();
  const result = await firstUpdate;
  assert.equal(result.status, "activated");
  assert.equal(fetchCalls, 4);
});

test("an existing lock is preserved and prevents network access", async (t) => {
  const root = await createRoot(t);
  await fs.mkdir(root, { recursive: true });
  const lockPath = path.join(root, ".arcep-update.lock");
  await fs.writeFile(lockPath, "another process owns this lock");
  const { fetchImpl, calls } = makeFetcher();

  await assert.rejects(runArcepUpdate({ root, fetchImpl, logger: quietLogger }), ArcepUpdateAlreadyRunning);
  assert.equal(calls.length, 0);
  assert.equal(await fs.readFile(lockPath, "utf8"), "another process owns this lock");
});

test("new source volume requires explicit confirmation and reports distribution changes", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root, 2);
  const nextNumbers = makeCsv(3);
  const { fetchImpl } = makeFetcher({ numbers: nextNumbers });

  await assert.rejects(
    runArcepUpdate({ root, fetchImpl, logger: quietLogger }),
    (error) => error instanceof DatasetChangeConfirmationRequired
      && error.changes.some((change) => change.includes("nombre de ressources 2 → 3")),
  );
  assert.deepEqual(await readMetadata(root), previous);
  assert.equal((await fs.readdir(path.join(root, "raw"))).length, 2);

  const confirmed = await runArcepUpdate({
    root, fetchImpl, confirmGeneration: generationFor(nextNumbers), logger: quietLogger,
  });
  assert.equal(confirmed.status, "activated");
  assert.equal((await readMetadata(root)).counts.allocations, 3);
});

test("same volume with a changed allocation-code distribution also requires explicit confirmation", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root, 2);
  const candidateNumbers = makeCsv(2, { code: "WXYZ" });
  const { fetchImpl } = makeFetcher({ numbers: candidateNumbers });

  await assert.rejects(
    runArcepUpdate({ root, fetchImpl, logger: quietLogger }),
    (error) => error instanceof DatasetChangeConfirmationRequired
      && error.changes.some((change) => change.includes("distribution allocationCodes modifiée")),
  );
  assert.deepEqual(await readMetadata(root), previous);
  const confirmed = await runArcepUpdate({
    root, fetchImpl, confirmGeneration: generationFor(candidateNumbers), logger: quietLogger,
  });
  assert.equal(confirmed.status, "activated");
});

test("network failure before validation leaves the active generation unchanged", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const fetchImpl = async () => { throw new Error("simulated network failure"); };

  await assert.rejects(runArcepUpdate({ root, fetchImpl, logger: quietLogger }), /simulated network failure/);
  assert.deepEqual(await readMetadata(root), previous);
});

test("truncated CSV, impossible calendar date, and untrusted redirect preserve the active metadata", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const scenarios = [
    { numbers: Buffer.from("EZABPQM;Tranche_Debut;Tranche_Fin;Mnémo;Territoire;Date_Attribution\r\n06000;6000000000;6000000009;ABCD;METROPOLE\r\n", "latin1") },
    { numbers: makeCsv(2, { date: "31/02/2020" }) },
    { csvContentType: "text/html" },
    { redirectTo: "https://example.invalid/MAJNUM.csv" },
  ];
  for (const scenario of scenarios) {
    const { fetchImpl } = makeFetcher(scenario);
    await assert.rejects(runArcepUpdate({ root, fetchImpl, logger: quietLogger }));
    assert.deepEqual(await readMetadata(root), previous);
  }
});

test("unavailable source-information pages do not block a validated CSV import", async (t) => {
  const root = await createRoot(t);
  const warnings = [];
  const { fetchImpl } = makeFetcher({ pageStatus: 503 });
  const result = await runArcepUpdate({
    root,
    fetchImpl,
    logger: { ...quietLogger, warn: (message) => warnings.push(message) },
  });
  const metadata = await readMetadata(root);

  assert.equal(result.status, "activated");
  assert.equal(metadata.sources.MAJNUM.publishedDate, null);
  assert.equal(warnings.length, 2);
});

test("valid pre-existing versioned files are verified and reused", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const candidateRoot = await createRoot(t);
  const { fetchImpl: candidateFetch } = makeFetcher({ numbers: makeCsv(3) });
  const candidate = await runArcepUpdate({ root: candidateRoot, fetchImpl: candidateFetch, logger: quietLogger });
  const candidateMetadata = await readMetadata(candidateRoot);
  for (const key of ["MAJNUM", "IDENTIFIANTS_CE"]) {
    const source = candidateMetadata.sources[key];
    const destination = path.join(root, source.rawFile);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(path.join(candidateRoot, source.rawFile), destination);
  }
  const indexDestination = path.join(root, candidateMetadata.indexFile);
  await fs.mkdir(path.dirname(indexDestination), { recursive: true });
  await fs.copyFile(path.join(candidateRoot, candidateMetadata.indexFile), indexDestination);

  const { fetchImpl } = makeFetcher({ numbers: makeCsv(3) });
  const candidateNumbers = makeCsv(3);
  const result = await runArcepUpdate({
    root, fetchImpl, confirmGeneration: generationFor(candidateNumbers), logger: quietLogger,
  });
  assert.equal(result.status, "activated");
  assert.notDeepEqual(await readMetadata(root), previous);
  assert.equal((await readMetadata(root)).generation, candidate.generation);
});

test("corrupt pre-existing versioned file is rejected without changing the active generation", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const candidateNumbers = makeCsv(3);
  const generation = generationFor(candidateNumbers);
  const corruptFile = path.join(root, "raw", `MAJNUM-${hashes(candidateNumbers)}.csv`);
  await fs.mkdir(path.dirname(corruptFile), { recursive: true });
  await fs.writeFile(corruptFile, Buffer.from("partial CSV"));

  const { fetchImpl } = makeFetcher({ numbers: candidateNumbers });
  await assert.rejects(runArcepUpdate({
    root, fetchImpl, confirmGeneration: generation, logger: quietLogger,
  }), /corrompu|différent/);
  assert.deepEqual(await readMetadata(root), previous);
  assert.notEqual((await readMetadata(root)).generation, generation);
});

test("corrupt pre-existing versioned index is rejected without changing the active generation", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const candidateNumbers = makeCsv(3);
  const generation = generationFor(candidateNumbers);
  const corruptIndex = path.join(root, "processed", generation, "index.json");
  await fs.mkdir(path.dirname(corruptIndex), { recursive: true });
  await fs.writeFile(corruptIndex, Buffer.from("{partial"));

  const { fetchImpl } = makeFetcher({ numbers: candidateNumbers });
  await assert.rejects(runArcepUpdate({
    root, fetchImpl, confirmGeneration: generation, logger: quietLogger,
  }));
  assert.deepEqual(await readMetadata(root), previous);
});

for (const failAt of [1, 2, 3, 4]) {
  test(`write failure ${failAt} leaves the previous generation active and removes temporary files`, async (t) => {
    const root = await createRoot(t);
    const previous = await seedActive(root);
    const { fetchImpl } = makeFetcher({ numbers: makeCsv(3) });
    const fileSystem = withFault("writeFile", failAt, async (target, filePath, data, options) => {
      const buffer = Buffer.from(data);
      await target.writeFile(filePath, buffer.subarray(0, Math.max(1, Math.floor(buffer.length / 2))), options);
      const error = new Error("simulated interrupted write");
      error.code = "EIO";
      throw error;
    });

    await assert.rejects(runArcepUpdate({
      root, fetchImpl, fileSystem, confirmGeneration: generationFor(makeCsv(3)), logger: quietLogger,
    }), /simulated interrupted write/);
    assert.deepEqual(await readMetadata(root), previous);
    assert.equal((await allFiles(root)).some((file) => file.endsWith(".tmp")), false);
  });
}

for (const failAt of [1, 2, 3]) {
  test(`versioned-file publication failure ${failAt} leaves the previous generation active`, async (t) => {
    const root = await createRoot(t);
    const previous = await seedActive(root);
    const candidateNumbers = makeCsv(3);
    const candidateEntities = makeEntitiesCsv("Entite test nouvelle");
    const { fetchImpl } = makeFetcher({ numbers: candidateNumbers, entities: candidateEntities });
    const fileSystem = withFault("link", failAt, async () => {
      const error = new Error("simulated publication failure");
      error.code = "EIO";
      throw error;
    });

    await assert.rejects(runArcepUpdate({
      root, fetchImpl, fileSystem, confirmGeneration: generationFor(candidateNumbers, candidateEntities), logger: quietLogger,
    }), /simulated publication failure/);
    assert.deepEqual(await readMetadata(root), previous);
    assert.equal((await allFiles(root)).some((file) => file.endsWith(".tmp")), false);
  });
}

test("final metadata rename failure keeps the old pointer active", async (t) => {
  const root = await createRoot(t);
  const previous = await seedActive(root);
  const { fetchImpl } = makeFetcher({ numbers: makeCsv(3) });
  const fileSystem = withFault("rename", 1, async () => {
    const error = new Error("simulated metadata rename failure");
    error.code = "EPERM";
    throw error;
  });

  await assert.rejects(runArcepUpdate({
    root, fetchImpl, fileSystem, confirmGeneration: generationFor(makeCsv(3)), logger: quietLogger,
  }), /simulated metadata rename failure/);
  assert.deepEqual(await readMetadata(root), previous);
  assert.equal((await allFiles(root)).some((file) => file.endsWith(".tmp")), false);
});

test("check-only compares identical CSVs and leaves metadata, files, locks, and temporaries untouched", async (t) => {
  const root = await createRoot(t);
  const active = await seedActive(root);
  await fs.writeFile(path.join(root, ".arcep-update.lock"), "existing lock");
  const staleTemporary = path.join(root, `.metadata.json.${"11111111-1111-4111-8111-111111111111"}.tmp`);
  await fs.writeFile(staleTemporary, "preserve me");
  const before = await fileSnapshot(root);
  const { fetchImpl, calls } = makeFetcher();
  const readOnly = readOnlyFileSystem();

  const report = await runArcepUpdate({ root, fetchImpl, fileSystem: readOnly.fileSystem, checkOnly: true, logger: quietLogger });

  assert.equal(report.status, "checked");
  assert.equal(report.activeGeneration, active.generation);
  assert.equal(report.generationIdentical, true);
  assert.equal(report.sources.MAJNUM.identical, true);
  assert.equal(report.sources.IDENTIFIANTS_CE.identical, true);
  assert.equal(report.sources.MAJNUM.localRows, 2);
  assert.equal(report.sources.MAJNUM.remoteRows, 2);
  assert.equal(calls.length, 4);
  assert.deepEqual(readOnly.calls, []);
  assert.deepEqual(await fileSnapshot(root), before);
  assert.deepEqual(await readMetadata(root), active);
});

test("check-only reports modified CSVs and profile differences without writing", async (t) => {
  const root = await createRoot(t);
  const active = await seedActive(root, 2);
  const numbers = makeCsv(3, { code: "WXYZ" });
  const { fetchImpl } = makeFetcher({ numbers, pageDate: "20/10/2026" });
  const readOnly = readOnlyFileSystem();
  const before = await fileSnapshot(root);

  const report = await runArcepUpdate({ root, fetchImpl, fileSystem: readOnly.fileSystem, checkOnly: true, logger: quietLogger });

  assert.equal(report.activeGeneration, active.generation);
  assert.notEqual(report.remoteGeneration, active.generation);
  assert.equal(report.sources.MAJNUM.identical, false);
  assert.equal(report.sources.MAJNUM.remoteSha256, hashes(numbers));
  assert.equal(report.sources.MAJNUM.remoteRows, 3);
  assert.equal(report.sources.MAJNUM.provenance.remotePageDate, "2026-10-20");
  assert.ok(report.profileDifferences.some((change) => change.includes("nombre de ressources 2 → 3")));
  assert.deepEqual(readOnly.calls, []);
  assert.deepEqual(await fileSnapshot(root), before);
});

test("check-only distinguishes a provenance-only date change from CSV changes", async (t) => {
  const root = await createRoot(t);
  const active = await seedActive(root);
  const before = await fileSnapshot(root);
  const { fetchImpl } = makeFetcher({ pageDate: "20/10/2026" });
  const report = await runArcepUpdate({ root, fetchImpl, checkOnly: true, logger: quietLogger });

  assert.equal(report.generationIdentical, true);
  assert.equal(report.remoteGeneration, active.generation);
  assert.equal(report.sources.MAJNUM.identical, true);
  assert.equal(report.sources.MAJNUM.provenance.localPublishedDate, "2026-10-19");
  assert.equal(report.sources.MAJNUM.provenance.remotePageDate, "2026-10-20");
  assert.deepEqual(await fileSnapshot(root), before);
});

test("check-only rejects invalid remote CSVs without changing local files", async (t) => {
  const root = await createRoot(t);
  await seedActive(root);
  const before = await fileSnapshot(root);
  const { fetchImpl } = makeFetcher({ numbers: Buffer.from("not a valid MAJNUM csv") });
  const readOnly = readOnlyFileSystem();

  await assert.rejects(runArcepUpdate({ root, fetchImpl, fileSystem: readOnly.fileSystem, checkOnly: true, logger: quietLogger }));
  assert.deepEqual(readOnly.calls, []);
  assert.deepEqual(await fileSnapshot(root), before);
});

test("check-only rejects network and provenance-page failures without changing local files", async (t) => {
  const root = await createRoot(t);
  await seedActive(root);
  const before = await fileSnapshot(root);
  const networkFailure = async () => { throw new Error("simulated network failure"); };
  await assert.rejects(runArcepUpdate({ root, fetchImpl: networkFailure, checkOnly: true, logger: quietLogger }), /simulated network failure/);

  const { fetchImpl: baseFetch } = makeFetcher({ pageStatus: 503 });
  const pageFailure = async (input, options) => {
    const url = new URL(input);
    if (url.pathname.includes("/numerotation") || url.pathname.includes("/identifiant-ce")) {
      return new Response("indisponible", { status: 503 });
    }
    return baseFetch(input, options);
  };
  await assert.rejects(runArcepUpdate({ root, fetchImpl: pageFailure, checkOnly: true, logger: quietLogger }), /Échec de récupération de la provenance/);
  assert.deepEqual(await fileSnapshot(root), before);
});

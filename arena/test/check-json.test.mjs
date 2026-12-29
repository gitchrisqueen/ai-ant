import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

import { GENE_COUNT, MAX_ENTRY_BYTES, checkEntry } from "../index.js";
import { CHECK_ERROR_CODES, checkEntryFileJson, findDuplicateJsonKeys } from "../cli.mjs";

const ARENA_DIR = resolve(import.meta.dirname, "..");
const ENTRIES_DIR = join(ARENA_DIR, "entries");
const SCHEMA_PATH = join(ARENA_DIR, "entry.schema.json");
const CLI_PATH = join(ARENA_DIR, "cli.mjs");

const SCHEMA = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
const CODE_SET = new Set(CHECK_ERROR_CODES);

const ALLOWED_FIELDS = new Set([
  null,
  "format",
  "name",
  "author",
  "brain",
  "genes",
  "settings",
  "settings.5",
  "settings.6",
  "settings.7",
  "notes",
  ...Array.from({ length: GENE_COUNT }, (_, i) => `genes[${i}]`),
]);

const KNOWN_SCHEMA_KEYWORDS = new Set([
  "$schema",
  "$id",
  "title",
  "description",
  "$defs",
  "$ref",
  "type",
  "const",
  "enum",
  "required",
  "properties",
  "additionalProperties",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "prefixItems",
  "items",
  "minimum",
  "maximum",
]);

function assertOnlyKnownKeywords(node, at = "#") {
  if (!node || typeof node !== "object" || Array.isArray(node)) return;
  for (const key of Object.keys(node)) {
    assert.ok(KNOWN_SCHEMA_KEYWORDS.has(key), `unsupported schema keyword "${key}" at ${at}`);
  }
  if (node.$defs) {
    for (const [name, def] of Object.entries(node.$defs)) {
      assertOnlyKnownKeywords(def, `${at}/$defs/${name}`);
    }
  }
  if (node.properties) {
    for (const [name, prop] of Object.entries(node.properties)) {
      assertOnlyKnownKeywords(prop, `${at}/properties/${name}`);
    }
  }
  if (Array.isArray(node.prefixItems)) {
    node.prefixItems.forEach((item, i) => assertOnlyKnownKeywords(item, `${at}/prefixItems/${i}`));
  }
  if (node.items && typeof node.items === "object") {
    assertOnlyKnownKeywords(node.items, `${at}/items`);
  }
  if (node.additionalProperties && typeof node.additionalProperties === "object") {
    assertOnlyKnownKeywords(node.additionalProperties, `${at}/additionalProperties`);
  }
}

function resolveRef(root, ref) {
  assert.ok(ref.startsWith("#/"), `expected local JSON pointer ref, got ${ref}`);
  let cur = root;
  for (const seg of ref.slice(2).split("/")) {
    const key = seg.replace(/~1/g, "/").replace(/~0/g, "~");
    assert.ok(cur && typeof cur === "object" && Object.hasOwn(cur, key), `broken $ref ${ref}`);
    cur = cur[key];
  }
  return cur;
}

function matchesType(value, expected) {
  if (expected === "null") return value === null;
  if (expected === "boolean") return typeof value === "boolean";
  if (expected === "string") return typeof value === "string";
  if (expected === "number") return typeof value === "number" && Number.isFinite(value);
  if (expected === "integer") return typeof value === "number" && Number.isInteger(value);
  if (expected === "array") return Array.isArray(value);
  if (expected === "object") return typeof value === "object" && value !== null && !Array.isArray(value);
  throw new Error(`Unsupported schema type: ${expected}`);
}

/**
 * Minimal zero-dependency JSON Schema Draft 2020-12 validator for the keywords used in entry.schema.json.
 */
function validateAgainstSchema(value, schema = SCHEMA, root = SCHEMA) {
  if (schema === true) return true;
  if (schema === false) return false;

  if (schema.$ref !== undefined) {
    if (!validateAgainstSchema(value, resolveRef(root, schema.$ref), root)) return false;
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) return false;
  }
  if (Object.hasOwn(schema, "const")) {
    if (value !== schema.const) return false;
  }
  if (schema.enum !== undefined) {
    if (!schema.enum.includes(value)) return false;
  }
  if (typeof value === "string") {
    const cpLen = [...value].length;
    if (schema.minLength !== undefined && cpLen < schema.minLength) return false;
    if (schema.maxLength !== undefined && cpLen > schema.maxLength) return false;
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) return false;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return false;
    if (schema.minimum !== undefined && value < schema.minimum) return false;
    if (schema.maximum !== undefined && value > schema.maximum) return false;
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) return false;
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return false;
    const prefixLen = Array.isArray(schema.prefixItems) ? schema.prefixItems.length : 0;
    for (let i = 0; i < Math.min(value.length, prefixLen); i++) {
      if (!validateAgainstSchema(value[i], schema.prefixItems[i], root)) return false;
    }
    if (schema.items !== undefined) {
      for (let i = prefixLen; i < value.length; i++) {
        if (!validateAgainstSchema(value[i], schema.items, root)) return false;
      }
    }
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    if (schema.required !== undefined) {
      for (const req of schema.required) {
        if (!Object.hasOwn(value, req)) return false;
      }
    }
    const props = schema.properties ?? {};
    for (const [k, propSchema] of Object.entries(props)) {
      if (Object.hasOwn(value, k)) {
        if (!validateAgainstSchema(value[k], propSchema, root)) return false;
      }
    }
    if (schema.additionalProperties !== undefined) {
      for (const k of Object.keys(value)) {
        if (!Object.hasOwn(props, k)) {
          if (!validateAgainstSchema(value[k], schema.additionalProperties, root)) return false;
        }
      }
    }
  }
  return true;
}

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], { encoding: "utf8", ...options });
}

function assertValidJsonResult(obj) {
  assert.deepEqual(Object.keys(obj).sort(), ["errors", "hash", "ok"]);
  assert.equal(typeof obj.ok, "boolean");
  assert.ok(Array.isArray(obj.errors));
  if (obj.ok) {
    assert.match(obj.hash, /^[0-9a-f]{64}$/);
    assert.equal(obj.errors.length, 0);
  } else {
    assert.equal(obj.hash, null);
    assert.ok(obj.errors.length > 0, "failed result must report at least one error");
    for (const err of obj.errors) {
      assert.deepEqual(Object.keys(err).sort(), ["code", "field"]);
      assert.ok(CODE_SET.has(err.code), `unknown error code: ${err.code}`);
      assert.ok(ALLOWED_FIELDS.has(err.field), `unexpected error field: ${err.field}`);
    }
  }
}

function baseEntry(overrides = {}) {
  return {
    format: 1,
    name: "test-colony",
    author: "tester",
    brain: 0,
    ...overrides,
  };
}

function validGenes(fill0to7 = 0.5, fill8to66 = 0) {
  const g = new Array(GENE_COUNT).fill(0);
  for (let i = 0; i <= 7; i++) g[i] = fill0to7;
  for (let i = 8; i <= 66; i++) g[i] = fill8to66;
  return g;
}

test("entry.schema.json is valid Draft 2020-12 and every keyword is enforced by the test validator", () => {
  assert.equal(SCHEMA.$schema, "https://json-schema.org/draft/2020-12/schema");
  assertOnlyKnownKeywords(SCHEMA);
  assert.equal(SCHEMA.properties.genes.prefixItems.length, GENE_COUNT);
});

test("every shipped example entry passes entry.schema.json, checkEntry, and check --json", () => {
  const files = readdirSync(ENTRIES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => join(ENTRIES_DIR, f));
  assert.ok(files.length >= 4);

  const cli = runCli(["check", "--json", ...files]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stderr, "");

  const lines = cli.stdout.trimEnd().split("\n");
  assert.equal(lines.length, files.length);

  for (let i = 0; i < files.length; i++) {
    const raw = readFileSync(files[i], "utf8");
    const parsed = JSON.parse(raw);
    const checked = checkEntry(raw);
    const schemaOk = validateAgainstSchema(parsed);
    const jsonOut = JSON.parse(lines[i]);

    assert.equal(schemaOk, true, `${files[i]} failed entry.schema.json`);
    assert.equal(checked.ok, true, `${files[i]} failed checkEntry`);
    assertValidJsonResult(jsonOut);
    assert.equal(jsonOut.ok, true);
    assert.equal(jsonOut.hash, checked.hash);
  }
});

test("entry.schema.json string patterns agree with checkEntry on every BMP code point", () => {
  const singleLineRe = new RegExp(SCHEMA.properties.name.pattern);
  const notesRe = new RegExp(SCHEMA.properties.notes.pattern);
  assert.equal(SCHEMA.properties.name.pattern, SCHEMA.properties.author.pattern);

  for (let cp = 0; cp <= 0xffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue; // lone UTF-16 surrogates are not valid UTF-8
    const ch = String.fromCharCode(cp);

    const nameSample = `a${ch}b`;
    assert.equal(
      singleLineRe.test(nameSample),
      checkEntry(baseEntry({ name: nameSample })).ok,
      `name pattern mismatch for U+${cp.toString(16).padStart(4, "0")} inside text`,
    );

    assert.equal(
      singleLineRe.test(ch),
      checkEntry(baseEntry({ name: ch })).ok,
      `name pattern mismatch for solo U+${cp.toString(16).padStart(4, "0")}`,
    );

    const notesSample = `a${ch}b`;
    assert.equal(
      notesRe.test(notesSample),
      checkEntry(baseEntry({ notes: notesSample })).ok,
      `notes pattern mismatch for U+${cp.toString(16).padStart(4, "0")}`,
    );
  }
});

test("entry.schema.json, checkEntry, and check --json agree on valid and broken entries", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-schema-agree-"));
  try {
    const boundaryGenes = new Array(GENE_COUNT).fill(0);
    boundaryGenes[0] = 0;
    boundaryGenes[7] = 1;
    boundaryGenes[8] = -4;
    boundaryGenes[66] = 4;

    const validCases = [
      ["minimal rules", baseEntry()],
      ["minimal network", baseEntry({ brain: 1 })],
      ["boundary genes and settings", baseEntry({ brain: 1, genes: boundaryGenes, settings: { 5: 0, 6: 2, 7: 1 }, notes: "Line 1\nLine 2" })],
      ["empty settings object", baseEntry({ settings: {} })],
      ["empty notes string", baseEntry({ notes: "" })],
      ["trimmed name and author", baseEntry({ name: "  trimmed  ", author: "  person  " })],
      ["max-length name, author, notes", baseEntry({ name: "n".repeat(64), author: "a".repeat(64), notes: "x".repeat(500) })],
      ["printable hostile-looking name", baseEntry({ name: "##[error]hi", author: "::warning::auth", notes: "</script><script>" })],
    ];

    const brokenCases = [
      ["null root", null, "not_object", null],
      ["array root", [1, 2, 3], "not_object", null],
      ["string root", "hello", "not_object", null],
      ["number root", 42, "not_object", null],
      ["unknown top-level key", baseEntry({ extra: 1 }), "unknown_field", null],
      ["missing format", { name: "a", author: "b", brain: 0 }, "missing_field", "format"],
      ["format wrong type", baseEntry({ format: "1" }), "invalid_type", "format"],
      ["format wrong value", baseEntry({ format: 2 }), "invalid_value", "format"],
      ["format float", baseEntry({ format: 1.5 }), "invalid_value", "format"],
      ["missing name", { format: 1, author: "b", brain: 0 }, "missing_field", "name"],
      ["name wrong type", baseEntry({ name: 123 }), "invalid_type", "name"],
      ["name empty", baseEntry({ name: "" }), "empty_string", "name"],
      ["name whitespace only", baseEntry({ name: "   " }), "empty_string", "name"],
      ["name too long", baseEntry({ name: "a".repeat(65) }), "too_long", "name"],
      ["name newline", baseEntry({ name: "a\nb" }), "invalid_chars", "name"],
      ["name tab", baseEntry({ name: "a\tb" }), "invalid_chars", "name"],
      ["name DEL", baseEntry({ name: "a\x7fb" }), "invalid_chars", "name"],
      ["name bidi override", baseEntry({ name: "a\u202eb" }), "invalid_chars", "name"],
      ["name bidi isolate", baseEntry({ name: "a\u2066b" }), "invalid_chars", "name"],
      ["name RLM", baseEntry({ name: "a\u200fb" }), "invalid_chars", "name"],
      ["missing author", { format: 1, name: "a", brain: 0 }, "missing_field", "author"],
      ["author wrong type", baseEntry({ author: false }), "invalid_type", "author"],
      ["author whitespace only", baseEntry({ author: "  " }), "empty_string", "author"],
      ["author too long", baseEntry({ author: "a".repeat(65) }), "too_long", "author"],
      ["author control char", baseEntry({ author: "a\rb" }), "invalid_chars", "author"],
      ["missing brain", { format: 1, name: "a", author: "b" }, "missing_field", "brain"],
      ["brain wrong type", baseEntry({ brain: "0" }), "invalid_type", "brain"],
      ["brain out of enum", baseEntry({ brain: 2 }), "invalid_value", "brain"],
      ["brain negative", baseEntry({ brain: -1 }), "invalid_value", "brain"],
      ["brain fractional", baseEntry({ brain: 0.5 }), "invalid_value", "brain"],
      ["genes null", baseEntry({ genes: null }), "invalid_type", "genes"],
      ["genes too short", baseEntry({ genes: new Array(71).fill(0) }), "wrong_length", "genes"],
      ["genes too long", baseEntry({ genes: new Array(73).fill(0) }), "wrong_length", "genes"],
      ["gene 0 above 1", baseEntry({ genes: validGenes(1.01, 0) }), "out_of_range", "genes[0]"],
      ["gene 7 below 0", baseEntry({ genes: (() => { const g = validGenes(); g[7] = -0.01; return g; })() }), "out_of_range", "genes[7]"],
      ["gene 8 below -4", baseEntry({ genes: (() => { const g = validGenes(); g[8] = -4.01; return g; })() }), "out_of_range", "genes[8]"],
      ["gene 66 above 4", baseEntry({ genes: (() => { const g = validGenes(); g[66] = 4.01; return g; })() }), "out_of_range", "genes[66]"],
      ["gene 67 unused nonzero", baseEntry({ genes: (() => { const g = validGenes(); g[67] = 0.001; return g; })() }), "out_of_range", "genes[67]"],
      ["gene 71 unused negative", baseEntry({ genes: (() => { const g = validGenes(); g[71] = -0.001; return g; })() }), "out_of_range", "genes[71]"],
      ["gene string element", baseEntry({ genes: (() => { const g = validGenes(); g[3] = "0.5"; return g; })() }), "invalid_type", "genes[3]"],
      ["settings null", baseEntry({ settings: null }), "invalid_type", "settings"],
      ["settings array", baseEntry({ settings: [] }), "invalid_type", "settings"],
      ["settings world key 1", baseEntry({ settings: { 1: 0.5 } }), "unknown_field", "settings"],
      ["settings key 8", baseEntry({ settings: { 8: 100 } }), "unknown_field", "settings"],
      ["settings unknown key", baseEntry({ settings: { foo: 1 } }), "unknown_field", "settings"],
      ["settings 5 above 1", baseEntry({ settings: { 5: 1.1 } }), "out_of_range", "settings.5"],
      ["settings 5 below 0", baseEntry({ settings: { 5: -0.1 } }), "out_of_range", "settings.5"],
      ["settings 6 above 2", baseEntry({ settings: { 6: 2.01 } }), "out_of_range", "settings.6"],
      ["settings 7 above 1", baseEntry({ settings: { 7: 1.01 } }), "out_of_range", "settings.7"],
      ["settings 6 wrong type", baseEntry({ settings: { 6: "1" } }), "invalid_type", "settings.6"],
      ["notes wrong type", baseEntry({ notes: 42 }), "invalid_type", "notes"],
      ["notes too long", baseEntry({ notes: "n".repeat(501) }), "too_long", "notes"],
      ["notes carriage return", baseEntry({ notes: "a\rb" }), "invalid_chars", "notes"],
      ["notes tab", baseEntry({ notes: "a\tb" }), "invalid_chars", "notes"],
      ["notes bidi", baseEntry({ notes: "a\u202eb" }), "invalid_chars", "notes"],
    ];

    for (let i = 0; i < validCases.length; i++) {
      const [label, value] = validCases[i];
      const file = join(tmp, `valid-${i}.json`);
      const text = JSON.stringify(value);
      writeFileSync(file, text, "utf8");

      const schemaOk = validateAgainstSchema(JSON.parse(text));
      const checked = checkEntry(text);
      const cliJson = checkEntryFileJson(file);

      assert.equal(schemaOk, true, `schema rejected valid case "${label}"`);
      assert.equal(checked.ok, true, `checkEntry rejected valid case "${label}": ${checked.error}`);
      assertValidJsonResult(cliJson);
      assert.equal(cliJson.ok, true, `checkEntryFileJson rejected valid case "${label}"`);
      assert.equal(cliJson.hash, checked.hash);
    }

    for (let i = 0; i < brokenCases.length; i++) {
      const [label, value, expectedCode, expectedField] = brokenCases[i];
      const file = join(tmp, `broken-${i}.json`);
      const text = JSON.stringify(value);
      writeFileSync(file, text, "utf8");

      const schemaOk = validateAgainstSchema(JSON.parse(text));
      const checked = checkEntry(text);
      const cliJson = checkEntryFileJson(file);

      assert.equal(schemaOk, false, `schema accepted broken case "${label}"`);
      assert.equal(checked.ok, false, `checkEntry accepted broken case "${label}"`);
      assertValidJsonResult(cliJson);
      assert.equal(cliJson.ok, false, `checkEntryFileJson accepted broken case "${label}"`);
      assert.ok(
        cliJson.errors.some((e) => e.code === expectedCode && e.field === expectedField),
        `broken case "${label}" expected {${expectedCode}, ${expectedField}}, got ${JSON.stringify(cliJson.errors)}`,
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("check --json never repeats hostile entry text, log commands, or unknown keys", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-hostile-"));
  try {
    const markers = [
      "::warning::",
      "::error::",
      "::add-mask::",
      "##[error]",
      "##[command]",
      "SECRET_TOKEN",
      "HOSTILE_KEY",
      "HOSTILE_VALUE",
      "__proto__",
      "<script>",
      "$(id)",
    ];

    const files = [
      [
        "valid-hostile-strings.json",
        JSON.stringify(
          baseEntry({
            name: "##[error]SECRET_TOKEN ::warning::$(id)",
            author: "::add-mask::HOSTILE_VALUE <script>",
            notes: "##[command]SECRET_TOKEN\n::error::HOSTILE_VALUE",
          }),
        ),
        true,
        null,
      ],
      [
        "bad-name-log-cmd.json",
        JSON.stringify(baseEntry({ name: "x\n::warning::SECRET_TOKEN" })),
        false,
        { code: "invalid_chars", field: "name" },
      ],
      [
        "bad-key-log-cmd.json",
        JSON.stringify({ ...baseEntry(), "HOSTILE_KEY\n::warning::SECRET_TOKEN": 1 }),
        false,
        { code: "unknown_field", field: null },
      ],
      [
        "bad-key-legacy-cmd.json",
        JSON.stringify({ ...baseEntry(), "##[error]HOSTILE_KEY": 1 }),
        false,
        { code: "unknown_field", field: null },
      ],
      [
        "bad-proto-key.json",
        '{"format":1,"name":"a","author":"b","brain":0,"__proto__":{"polluted":true}}',
        false,
        { code: "unknown_field", field: null },
      ],
      [
        "bad-setting-key.json",
        JSON.stringify(baseEntry({ settings: { "##[error]HOSTILE_KEY": 0.5 } })),
        false,
        { code: "unknown_field", field: "settings" },
      ],
      [
        "bad-values.json",
        JSON.stringify({
          format: "::error::HOSTILE_VALUE",
          name: "a",
          author: "b",
          brain: "##[error]HOSTILE_VALUE",
          genes: ["##[command]HOSTILE_VALUE"],
          notes: "x\r::warning::HOSTILE_VALUE",
        }),
        false,
        { code: "invalid_type", field: "brain" },
      ],
      [
        "malformed-json-log-cmd.json",
        '{"::error::SECRET_TOKEN ##[error]HOSTILE_VALUE',
        false,
        { code: "invalid_json", field: null },
      ],
    ];

    const paths = files.map(([filename, content]) => {
      const p = join(tmp, filename);
      writeFileSync(p, content, "utf8");
      return p;
    });

    const cli = runCli(["check", "--json", ...paths]);
    assert.equal(cli.status, 1);
    assert.equal(cli.stderr, "");

    for (const marker of markers) {
      assert.equal(cli.stdout.includes(marker), false, `stdout leaked hostile marker ${JSON.stringify(marker)}`);
      assert.equal(cli.stderr.includes(marker), false, `stderr leaked hostile marker ${JSON.stringify(marker)}`);
    }

    const lines = cli.stdout.trimEnd().split("\n");
    assert.equal(lines.length, files.length);
    for (let i = 0; i < files.length; i++) {
      const [, , expectedOk, expectedErr] = files[i];
      const parsed = JSON.parse(lines[i]);
      assertValidJsonResult(parsed);
      assert.equal(parsed.ok, expectedOk);
      if (expectedErr) {
        assert.ok(
          parsed.errors.some((e) => e.code === expectedErr.code && e.field === expectedErr.field),
          `file ${files[i][0]} missing expected error ${JSON.stringify(expectedErr)} in ${JSON.stringify(parsed.errors)}`,
        );
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("repeated JSON keys are refused with fixed duplicate_key codes", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-dup-keys-"));
  try {
    const cases = [
      [
        "dup-format.json",
        '{"format":1,"format":1,"name":"a","author":"b","brain":0}',
        "format",
      ],
      [
        "dup-brain-diff.json",
        '{"format":1,"name":"a","author":"b","brain":0,"brain":1}',
        "brain",
      ],
      [
        "dup-escaped.json",
        '{"format":1,"name":"a","author":"b","brain":0,"br\\u0061in":1}',
        "brain",
      ],
      [
        "dup-setting.json",
        '{"format":1,"name":"a","author":"b","brain":0,"settings":{"5":0.5,"5":0.9}}',
        "settings.5",
      ],
      [
        "dup-unknown-setting.json",
        '{"format":1,"name":"a","author":"b","brain":0,"settings":{"##[error]x":1,"##[error]x":2}}',
        "settings",
      ],
      [
        "dup-hostile-root.json",
        '{"format":1,"name":"a","author":"b","brain":0,"##[error]dup":1,"##[error]dup":2}',
        null,
      ],
      [
        "dup-proto.json",
        '{"format":1,"name":"a","author":"b","brain":0,"__proto__":{},"__proto__":{}}',
        null,
      ],
    ];

    const paths = cases.map(([name, text]) => {
      const p = join(tmp, name);
      writeFileSync(p, text, "utf8");
      return p;
    });

    const cli = runCli(["check", "--json", ...paths]);
    assert.equal(cli.status, 1);
    assert.equal(cli.stderr, "");
    assert.equal(cli.stdout.includes("##[error]"), false);
    assert.equal(cli.stdout.includes("__proto__"), false);

    const lines = cli.stdout.trimEnd().split("\n");
    assert.equal(lines.length, cases.length);
    for (let i = 0; i < cases.length; i++) {
      const parsed = JSON.parse(lines[i]);
      assertValidJsonResult(parsed);
      assert.equal(parsed.ok, false);
      assert.ok(
        parsed.errors.some((e) => e.code === "duplicate_key" && e.field === cases[i][2]),
        `${cases[i][0]} expected duplicate_key on ${cases[i][2]}, got ${JSON.stringify(parsed.errors)}`,
      );
    }

    // Repeated keys also fail in text mode with exit code 1.
    const textCli = runCli(["check", paths[0]]);
    assert.equal(textCli.status, 1);
    assert.match(textCli.stderr, /FAIL/);

    // Strings containing punctuation/escapes do not trigger false positives.
    assert.deepEqual(
      findDuplicateJsonKeys('{"format":1,"name":"a,\\"b\\":{c}","author":"d\\\\","brain":0}'),
      [],
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("check --json handles file errors, binary/oversized/nested inputs, flag order, and keeps text mode intact", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-check-edge-"));
  try {
    const missing = join(tmp, "does-not-exist-SECRET.json");
    const dir = join(tmp, "subdir");
    mkdirSync(dir);
    const empty = join(tmp, "empty.json");
    writeFileSync(empty, "");
    const tooBig = join(tmp, "too-big.json");
    writeFileSync(tooBig, " ".repeat(MAX_ENTRY_BYTES + 1));
    const badUtf8 = join(tmp, "bad-utf8.json");
    writeFileSync(badUtf8, Buffer.from([0xff, 0xfe, 0x7b, 0x7d]));
    const nulByte = join(tmp, "nul.json");
    writeFileSync(nulByte, JSON.stringify(baseEntry()) + "\0");
    const deep = join(tmp, "deep.json");
    writeFileSync(deep, "[".repeat(4000) + "]".repeat(4000));
    const good = join(ENTRIES_DIR, "default-rules.json");

    // --json works after positional file arguments as well as before.
    const cli = runCli(["check", missing, dir, empty, tooBig, badUtf8, nulByte, deep, good, "--json"]);
    assert.equal(cli.status, 1);
    assert.equal(cli.stderr, "");
    assert.equal(cli.stdout.includes("does-not-exist-SECRET"), false);
    assert.equal(cli.stdout.includes(tmp), false);

    const expected = [
      [false, "file_not_found"],
      [false, "read_error"],
      [false, "empty_input"],
      [false, "too_large"],
      [false, "invalid_utf8"],
      [false, "nul_byte"],
      [false, null], // either invalid_json or not_object depending on V8 recursion limit
      [true, null],
    ];
    const lines = cli.stdout.trimEnd().split("\n");
    assert.equal(lines.length, expected.length);

    for (let i = 0; i < expected.length; i++) {
      const parsed = JSON.parse(lines[i]);
      assertValidJsonResult(parsed);
      assert.equal(parsed.ok, expected[i][0]);
      if (expected[i][1] !== null) {
        assert.equal(parsed.errors[0].code, expected[i][1]);
        assert.equal(parsed.errors[0].field, null);
      }
    }

    // No files -> exit code 2.
    const noFiles = runCli(["check", "--json"]);
    assert.equal(noFiles.status, 2);

    // Non-JSON text output stays as it is.
    const textOk = runCli(["check", good]);
    assert.equal(textOk.status, 0);
    assert.equal(textOk.stderr, "");
    assert.match(textOk.stdout, /^OK\s+.*name="default-rules"\s+brain=0\s+sha256=[0-9a-f]{12}\n$/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("check --json never aborts a batch on deeply nested values or objects without toString", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-no-crash-"));
  try {
    const deep = "[".repeat(7500) + "]".repeat(7500);
    const zeroTail = new Array(GENE_COUNT - 1).fill(0).join(",");
    const cases = [
      ["deep-format.json", `{"format":${deep},"name":"a","author":"b","brain":0}`, "format"],
      ["deep-brain.json", `{"format":1,"name":"a","author":"b","brain":${deep}}`, "brain"],
      ["setting-no-tostring.json", '{"format":1,"name":"a","author":"b","brain":0,"settings":{"5":{"toString":null}}}', "settings.5"],
      ["gene-no-tostring.json", `{"format":1,"name":"a","author":"b","brain":0,"genes":[{"toString":null},${zeroTail}]}`, "genes[0]"],
    ];
    const paths = cases.map(([name, text]) => {
      const p = join(tmp, name);
      writeFileSync(p, text, "utf8");
      return p;
    });
    const good = join(ENTRIES_DIR, "default-rules.json");
    const goodHash = checkEntry(readFileSync(good, "utf8")).hash;

    for (const [, text, field] of cases) {
      const direct = checkEntry(text);
      assert.equal(direct.ok, false);
      assert.ok(direct.issues.some((e) => e.code === "invalid_type" && e.field === field));
    }

    const cli = runCli(["check", "--json", ...paths, good]);
    assert.equal(cli.status, 1);
    assert.equal(cli.stderr, "");
    const lines = cli.stdout.trimEnd().split("\n");
    assert.equal(lines.length, cases.length + 1);
    for (let i = 0; i < cases.length; i++) {
      const parsed = JSON.parse(lines[i]);
      assertValidJsonResult(parsed);
      assert.equal(parsed.ok, false);
      assert.ok(parsed.errors.some((e) => e.code === "invalid_type" && e.field === cases[i][2]));
    }
    const goodLine = JSON.parse(lines[cases.length]);
    assertValidJsonResult(goodLine);
    assert.equal(goodLine.ok, true);
    assert.equal(goodLine.hash, goodHash);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI supports -- separator for filenames starting with -- and rejects unknown options with exit 2", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-dash-files-"));
  try {
    const entryText = JSON.stringify(baseEntry({ name: "dash-file-entry" }));
    writeFileSync(join(tmp, "--dash-entry.json"), entryText, "utf8");
    writeFileSync(join(tmp, "good.json"), entryText, "utf8");

    const jsonWithSep = runCli(["check", "--json", "--", "--dash-entry.json", "good.json"], { cwd: tmp });
    assert.equal(jsonWithSep.status, 0, jsonWithSep.stderr);
    assert.equal(jsonWithSep.stderr, "");
    const lines = jsonWithSep.stdout.trimEnd().split("\n");
    assert.equal(lines.length, 2);
    for (const line of lines) {
      const parsed = JSON.parse(line);
      assertValidJsonResult(parsed);
      assert.equal(parsed.ok, true);
    }

    const textWithSep = runCli(["check", "--", "--dash-entry.json"], { cwd: tmp });
    assert.equal(textWithSep.status, 0, textWithSep.stderr);
    assert.match(textWithSep.stdout, /^OK\s+--dash-entry\.json/);

    // "--json" after "--" is treated as a file name, not an option.
    const literalFlag = runCli(["check", "--json", "--", "--json"], { cwd: tmp });
    assert.equal(literalFlag.status, 1);
    assert.equal(literalFlag.stderr, "");
    const flagRes = JSON.parse(literalFlag.stdout.trim());
    assertValidJsonResult(flagRes);
    assert.equal(flagRes.ok, false);
    assert.equal(flagRes.errors[0].code, "file_not_found");

    // Unknown options before "--" exit 2 with no silent skipping.
    const unknownJson = runCli(["check", "--json", "--dash-entry.json", "good.json"], { cwd: tmp });
    assert.equal(unknownJson.status, 2);
    assert.equal(unknownJson.stdout, "");
    assert.match(unknownJson.stderr, /unknown option/i);
    assert.match(unknownJson.stderr, /\[--\]/);

    const unknownText = runCli(["check", "--bogus", "good.json"], { cwd: tmp });
    assert.equal(unknownText.status, 2);
    assert.equal(unknownText.stdout, "");
    assert.match(unknownText.stderr, /unknown option/i);

    const help = runCli(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /\[--\]/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("a built-in property name is not a command, and fairness refuses file names", () => {
  for (const cmd of ["constructor", "toString", "__proto__"]) {
    const res = runCli([cmd, "ok"]);
    assert.equal(res.status, 2, cmd);
    assert.match(res.stderr, /Unknown command/);
  }
  for (const args of [["missing.json"], ["--", "--missing"]]) {
    const res = runCli(["fairness", "--fake", "--ticks", "10", "--seeds", "1", ...args]);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /takes no file names/);
  }
});

test("text check never prints control characters or long names from an entry or a file name", () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-hostile-text-"));
  try {
    const entry = { format: 1, name: "a", author: "b", brain: 0 };
    const bad = {
      "key.json": JSON.stringify({ ...entry, "\u001b[2J\rOK": 1, "\u202eevil": 1, ["k".repeat(10000)]: 1 }),
      "setting.json": JSON.stringify({ ...entry, settings: { "\u009b31m": 1 } }),
      "syntax.json": '{"name": \u001b[2J',
      "brain.json": JSON.stringify({ ...entry, brain: "\u009b2J\u202e" }),
      "\u001b[2Jname.json": "{}",
    };
    for (const [name, text] of Object.entries(bad)) {
      writeFileSync(join(dir, name), text);
      const res = runCli(["check", join(dir, name)]);
      assert.equal(res.status, 1);
      assert.doesNotMatch(res.stdout + res.stderr, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/);
      assert.ok(res.stderr.length < 1500, `${res.stderr.length} characters`);
    }
    const run = runCli(["run", "--fake", ...Object.keys(bad).map((name) => join(dir, name)).reverse()]);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Invalid entry .*\\u001b\[2Jname\.json/);
    assert.doesNotMatch(run.stdout + run.stderr, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e]/);
    assert.match(checkEntry({ ...entry, extra: 1 }).error, /Unexpected field "extra"/);
    assert.equal(checkEntry("{]").error, "Invalid JSON at position 1.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkEntry counts Unicode code points to match entry.schema.json, and schema description states its limits", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-codepoints-"));
  try {
    // Each ant emoji is 1 Unicode code point (2 UTF-16 code units, 4 UTF-8 bytes).
    for (const [label, value, expectOk, field] of [
      ["64-cp name", baseEntry({ name: "🐜".repeat(64) }), true, null],
      ["64-cp author", baseEntry({ author: "🐜".repeat(64) }), true, null],
      ["500-cp notes", baseEntry({ notes: "🐜".repeat(500) }), true, null],
      ["65-cp name", baseEntry({ name: "🐜".repeat(65) }), false, "name"],
      ["65-cp author", baseEntry({ author: "🐜".repeat(65) }), false, "author"],
      ["501-cp notes", baseEntry({ notes: "🐜".repeat(501) }), false, "notes"],
    ]) {
      const text = JSON.stringify(value);
      const file = join(tmp, `${label.replace(/\s+/g, "-")}.json`);
      writeFileSync(file, text, "utf8");
      assert.equal(validateAgainstSchema(value), expectOk, `schema mismatch for ${label}`);
      const checked = checkEntry(text);
      assert.equal(checked.ok, expectOk, `checkEntry mismatch for ${label}`);
      const cliJson = checkEntryFileJson(file);
      assertValidJsonResult(cliJson);
      assert.equal(cliJson.ok, expectOk, `checkEntryFileJson mismatch for ${label}`);
      if (expectOk) assert.equal(cliJson.hash, checked.hash);
      else assert.ok(cliJson.errors.some((e) => e.code === "too_long" && e.field === field));
    }

    assert.match(SCHEMA.description, /cannot/i);
    assert.match(SCHEMA.description, /16384|size/i);
    assert.match(SCHEMA.description, /duplicate|repeated/i);
    assert.match(SCHEMA.description, /not.*accepted|check/i);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("duplicate keys are refused by run as well as text check, and documented in arena/README.md", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-dup-run-"));
  try {
    const dupFile = join(tmp, "dup.json");
    writeFileSync(dupFile, '{"format":1,"name":"dup-entry","author":"b","brain":0,"brain":1}', "utf8");
    const runRes = runCli(["run", "--fake", "--seeds", "11", "--ticks", "60", dupFile, join(ENTRIES_DIR, "default-rules.json")]);
    assert.equal(runRes.status, 1);
    assert.match(runRes.stderr, /duplicate key/i);

    const readme = readFileSync(join(ARENA_DIR, "README.md"), "utf8");
    assert.match(readme, /schema.*cannot|cannot.*(size|duplicate)/i);
    assert.match(readme, /run.*duplicate|duplicate.*run/i);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

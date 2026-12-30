import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { MIMEType } from "node:util";
import {
  parseMimeType,
  parseProfile,
  validResourceName,
  validateConfig,
} from "../dist/validation.js";
import { Diagnostics, formatSummary, onceSummary } from "../dist/diagnostics.js";
import { schemaUrl } from "../dist/config.js";

const origin = "https://example.crm11.dynamics.com";
const legacy = { environment: origin, webResources: [{ name: "new_/account.js", file: "./account.js" }] };

test("accepts a legacy v1.0.0 configuration unchanged", () => {
  const config = validateConfig(legacy);
  assert.equal(config.origin, origin);
  assert.equal(config.startUrl, origin + "/");
  assert.equal(config.browser, "msedge");
  assert.equal(config.mappings.length, 1);
  assert.deepEqual(config.mappings[0], {
    name: "new_/account.js",
    key: "new_/account.js",
    file: "./account.js",
    contentType: undefined,
    enabled: true,
  });
});

test("ignores unknown top-level and mapping fields", () => {
  const config = validateConfig({
    $schema: schemaUrl,
    environment: origin,
    notes: "editor metadata",
    webResources: [{ name: "new_/a.js", file: "a.js", future: { flag: true }, enabled: false }],
  });
  assert.equal(config.mappings.length, 1);
  assert.equal(config.mappings[0].enabled, false);
});

test("names the offending field and index in validation errors", () => {
  const cases = [
    [{ ...legacy, webResources: [{ name: "new_/a.js", file: "a.js" }, { name: "../b.js", file: "b.js" }] }, /webResources\[1\]\.name/],
    [{ ...legacy, webResources: [{ name: "new_/a.js", file: " " }] }, /webResources\[0\]\.file/],
    [{ ...legacy, webResources: [{ name: "new_/a.js", file: "a.js", contentType: "text/plain\r\nX-Test: yes" }] }, /webResources\[0\]\.contentType/],
    [{ ...legacy, webResources: [{ name: "new_/a.js", file: "a.js", contentType: 42 }] }, /webResources\[0\]\.contentType/],
    [{ ...legacy, webResources: [{ name: "new_/a.js", file: "a.js", enabled: "no" }] }, /webResources\[0\]\.enabled must be a boolean/],
    [{ ...legacy, webResources: [{ name: "new_/a.js", file: "a.js" }, { name: "NEW_/A.JS", file: "b.js", enabled: false }] }, /Duplicate web resource mapping/],
    [{ ...legacy, profile: "Bad Name" }, /Profile names/],
    [{ ...legacy, browser: "firefox" }, /browser/],
    [{ ...legacy, environment: origin + "/main.aspx" }, /environment/],
    [{ ...legacy, startUrl: "https://example.org/main.aspx" }, /startUrl/],
    [{ ...legacy, webResources: [] }, /webResources/],
  ];
  for (const [value, expected] of cases) {
    assert.throws(() => validateConfig(value), expected);
  }
});

test("shared fixtures agree with the CLI validator", async () => {
  const fixtures = JSON.parse(await readFile(new URL("./fixtures/validation-cases.json", import.meta.url), "utf8"));
  for (const item of fixtures.configs) {
    if (item.error !== undefined) {
      assert.throws(
        () => validateConfig(item.config),
        error => error instanceof Error && error.message === item.error,
        item.name,
      );
      continue;
    }
    const config = validateConfig(item.config);
    if (item.expect?.browser !== undefined) assert.equal(config.browser, item.expect.browser, item.name);
    if (item.expect?.enabled !== undefined) assert.equal(config.mappings[0].enabled, item.expect.enabled, item.name);
    if (item.expect?.contentType !== undefined) assert.equal(config.mappings[0].contentType, item.expect.contentType, item.name);
  }
  for (const item of fixtures.mimeTypes) {
    assert.equal(parseMimeType(item.input), item.expected ?? undefined, item.input);
  }
});

test("rejects duplicates regardless of enabled state", () => {
  assert.throws(() => validateConfig({
    environment: origin,
    webResources: [
      { name: "new_/a.js", file: "a.js", enabled: true },
      { name: "new_/a.js", file: "b.js", enabled: false },
    ],
  }), /Duplicate web resource mapping/);
});

test("agrees with node MIMEType for valid and invalid content types", () => {
  const valid = [
    "text/plain",
    "application/json",
    "Text/Plain; Charset=UTF-8",
    'text/plain; a="b c"',
    " text/plain",
    "text/plain ",
    "text/plain; b=1; a=2",
    'text/plain;a="b;c"',
    'multipart/form-data; boundary="a;b"',
    "text/plain;a=",
    "TEXT/PLAIN;CHARSET=UTF-8",
    'text/plain;charset="utf-8"',
    'text/plain; a=""',
    "text/plain;a=1;a=2",
    'a/b;x="y',
    'a/b;x="y"z',
    "a/b;x",
    "a/b;=1",
    "a/b;x==1",
    "a/b; x = 1",
    'a/b;x="a\\"b"',
    "a/b;x= 1",
    "a/b;x=a b",
    'a/b;x="a;b";y=2',
    "a/b;x=a;b=c",
    "a/b;",
    "text/plain;\t",
  ];
  for (const value of valid) {
    assert.equal(parseMimeType(value), new MIMEType(value).toString(), value);
  }

  const invalid = ["", "text", "text/plain\r\nX-Test: yes", "text/plain\u00e9", "a b/c", "a /b", "a/ b"];
  for (const value of invalid) {
    assert.equal(parseMimeType(value), undefined, value);
    assert.throws(() => new MIMEType(value), value);
  }
});

test("enforces the same resource-name restrictions as the CLI", () => {
  for (const name of ["new_/account.js", "new_/a/b", "x"]) {
    assert.equal(validResourceName(name), true, name);
  }
  for (const name of ["../x", "a//b", "a/./b", "a?b", "a#b", "a%b", "a\\b", "a\u0000b"]) {
    assert.equal(validResourceName(name), false, name);
  }
});

test("parses profile names consistently", () => {
  assert.equal(parseProfile("sales-2024_x"), "sales-2024_x");
  assert.throws(() => parseProfile("Sales"), /Profile names/);
  assert.throws(() => parseProfile(""), /Profile names/);
});

test("the validation and diagnostics modules stay browser-safe", async () => {
  for (const file of ["validation", "diagnostics"]) {
    const source = await readFile(new URL("../dist/" + file + ".js", import.meta.url), "utf8");
    assert.doesNotMatch(source, /["']node:/, file + " must not import node: modules");
  }
});

test("counts outcomes and reports enabled mappings that were never requested", () => {
  const diagnostics = new Diagnostics(["new_/a.js", "new_/b.js", "new_/c.js", "new_/e.js"]);
  diagnostics.record({ type: "local", resource: "new_/a.js" });
  diagnostics.record({ type: "local", resource: "new_/a.js" });
  diagnostics.record({ type: "upstream", resource: "new_/b.js" });
  diagnostics.record({ type: "strict-failure", resource: "new_/c.js" });
  // Disabled or unknown mappings are ignored and never reported.
  diagnostics.record({ type: "local", resource: "new_/disabled.js" });
  diagnostics.record({ type: "local", resource: "new_/unknown.js" });
  assert.deepEqual(diagnostics.summary(), {
    enabled: 4,
    requested: 3,
    local: 2,
    upstream: 1,
    strictFailures: 1,
    unused: ["new_/e.js"],
  });
});

test("formats and emits exactly one session summary", () => {
  const diagnostics = new Diagnostics(["new_/a.js", "new_/b.js"]);
  diagnostics.record({ type: "local", resource: "new_/a.js" });
  const text = formatSummary(diagnostics.summary());
  assert.match(text, /Session summary/);
  assert.match(text, /Enabled mappings:\s+2/);
  assert.match(text, /Local responses:\s+1/);
  assert.match(text, /Unused mappings:\s+1/);
  assert.match(text, /new_\/b\.js/);

  const lines = [];
  const summarize = onceSummary(diagnostics, { info: value => lines.push(value) });
  summarize();
  summarize();
  assert.equal(lines.length, 1);
});

test("the published schema documents the contract and init references it", async () => {
  const schema = JSON.parse(await readFile(new URL("../dataverse-dev.schema.json", import.meta.url), "utf8"));
  assert.equal(schema.$id, schemaUrl);
  assert.deepEqual(schema.required, ["environment", "webResources"]);
  assert.equal(schema.additionalProperties, true);
  assert.equal(schema.properties.$schema.type, "string");
  assert.deepEqual(schema.properties.browser.enum, ["msedge", "chrome"]);
  assert.equal(schema.properties.webResources.items.additionalProperties, true);
  assert.equal(schema.properties.webResources.items.properties.enabled.type, "boolean");
  assert.equal(schema.properties.webResources.items.properties.enabled.default, true);
  for (const property of ["name", "file", "contentType", "enabled"]) {
    assert.ok(schema.properties.webResources.items.properties[property], property);
  }
});

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { initConfig, loadConfig, parseConfig, schemaUrl, enabledKeys } from "../dist/config.js";
import { checkFiles, handleRoute } from "../dist/proxy.js";
import { resourceName } from "../dist/resource-url.js";
import { Diagnostics } from "../dist/diagnostics.js";

const origin = "https://example.crm11.dynamics.com";
const name = "new_/forms/account.js";
const settings = { environment: origin, webResources: [{ name, file: "./account.js" }] };
const runCli = promisify(execFile);

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "dataverse-proxy-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("clears the selected profile or all profiles beside a custom config", async t => {
  const dir = await fixture(t);
  const configPath = join(dir, "custom.json");
  const cli = (command, ...args) => runCli(process.execPath, ["dist/cli.js", command, "--config", configPath, ...args]);
  const chrome = join(dir, ".browser-profile", "chrome");
  const edge = join(dir, ".browser-profile", "msedge");
  const sales = join(dir, ".browser-profile", "named", "chrome-sales");
  const support = join(dir, ".browser-profile", "named", "chrome-support");
  await writeFile(configPath, JSON.stringify({ ...settings, browser: "chrome", profile: "sales" }));
  for (const profile of [chrome, edge, sales, support]) {
    await mkdir(profile, { recursive: true });
    await writeFile(join(profile, "state"), "saved");
  }
  await assert.rejects(cli("clear-profile", "--profile", "../sales"), /Profile names/);
  await cli("clear-profile", "--profile", "support");
  await assert.rejects(readFile(join(support, "state")), { code: "ENOENT" });
  assert.equal(await readFile(join(sales, "state"), "utf8"), "saved");
  await cli("clear-profile");
  await assert.rejects(readFile(join(sales, "state")), { code: "ENOENT" });
  assert.equal(await readFile(join(chrome, "state"), "utf8"), "saved");
  assert.equal(await readFile(join(edge, "state"), "utf8"), "saved");
  await mkdir(support);
  await writeFile(join(support, "state"), "saved again");
  await rm(configPath);
  await cli("clear-profiles");
  await assert.rejects(readFile(join(edge, "state")), { code: "ENOENT" });
  await assert.rejects(readFile(join(chrome, "state")), { code: "ENOENT" });
  await assert.rejects(readFile(join(support, "state")), { code: "ENOENT" });
  assert.match((await cli("clear-profiles")).stdout, /No browser profile/);
});

test("refuses to clear profiles through a linked profile directory", async t => {
  const dir = await fixture(t);
  const outside = await fixture(t);
  const state = join(outside, "msedge", "state");
  await mkdir(join(outside, "msedge"));
  await writeFile(state, "saved");
  await symlink(outside, join(dir, ".browser-profile"), "junction");
  await assert.rejects(
    runCli(process.execPath, ["dist/cli.js", "clear-profiles", "-c", join(dir, "custom.json")]),
    /Expected a regular directory/,
  );
  assert.equal(await readFile(state, "utf8"), "saved");
});

test("matches versioned and unversioned Dataverse URLs and ignores queries", () => {
  for (const path of [
    "/WebResources/new_/forms/account.js",
    "/%7B1234%7D/webresources/new_/forms/%61ccount.js?cache=1",
    "/{guid}/WebResources/new_/forms/account.js",
  ]) {
    assert.equal(resourceName(new URL(origin + path), origin), name);
  }
});

test("rejects other origins, routes and malformed escapes", () => {
  for (const url of [
    origin + ".example.org/WebResources/" + name,
    origin + ":444/WebResources/" + name,
    origin.replace("https", "http") + "/WebResources/" + name,
    origin + "/prefix/WebResources/" + name,
    origin + "/WebResources/new_%2Fforms/account.js",
    origin + "/WebResources/new_/forms/%ZZ.js",
    origin + "/WebResources/new_//account.css",
  ]) {
    assert.equal(resourceName(new URL(url), origin), undefined, url);
  }
});

test("serves resources with other extensions and extensionless names", async t => {
  const dir = await fixture(t);
  const bytes = Buffer.from([0, 255, 137]);
  const cases = [
    { name: "new_/style.CSS", file: "style", expected: "text/css" },
    { name: "new_/icon", file: "icon.png", expected: "image/png" },
    { name: "new_/data", file: "data", expected: "application/octet-stream" },
    { name: "new_/custom", file: "custom", contentType: "text/plain", expected: "text/plain" },
  ];
  const config = parseConfig({ ...settings, webResources: cases }, join(dir, "config.json"));
  for (const { name, file, expected } of cases) {
    await writeFile(join(dir, file), bytes);
    await handleRoute({
      request: () => ({ method: () => "GET", url: () => origin + "/%7B42%7D/WebResources/" + name }),
      fulfill: async response => {
        assert.equal(response.contentType, expected);
        assert.deepEqual(response.body, bytes);
      },
      continue: async () => assert.fail("Expected a mapped response"),
    }, config, { info() {}, warn() {} });
  }
  assert.throws(() => parseConfig({
    ...settings, webResources: [{ name, file: "account", contentType: "text/plain\r\nX-Test: yes" }],
  }, "config.json"), /contentType/);
});

test("applies defaults and resolves files relative to the config", () => {
  const config = parseConfig(settings, resolve("nested", "config.json"));
  assert.equal(config.origin, origin);
  assert.equal(config.startUrl, origin + "/");
  assert.equal(config.browser, "msedge");
  assert.equal(config.webResources.get(name), resolve("nested", "account.js"));
  assert.equal(parseConfig({ ...settings, browser: "chrome" }, "config.json").browser, "chrome");
});

test("rejects invalid settings and case-insensitive duplicates", () => {
  for (const update of [
    { environment: origin + "/main.aspx" },
    { environment: "http://example.com" },
    { environment: "https://user@example.com" },
    { startUrl: "https://example.com/main.aspx" },
    { browser: "firefox" },
    { webResources: [] },
    { webResources: [{ name: "../account.js", file: "account.js" }] },
    { webResources: [{ name, file: " " }] },
    { webResources: [...settings.webResources, { name: name.toUpperCase(), file: "other.js" }] },
  ]) {
    assert.throws(() => parseConfig({ ...settings, ...update }, "config.json"));
  }
});

test("init preserves an existing configuration and load reports invalid JSON", async t => {
  const path = join(await fixture(t), "config.json");
  await initConfig(path);
  const original = await readFile(path, "utf8");
  assert.equal(JSON.parse(original).$schema, schemaUrl);
  assert.equal((await loadConfig(path)).webResources.size, 1);
  await assert.rejects(initConfig(path), /already exists/);
  assert.equal(await readFile(path, "utf8"), original);
  await writeFile(path, "{");
  await assert.rejects(loadConfig(path), /Could not load/);
});

test("validates file readability and rejects directories", async t => {
  const dir = await fixture(t);
  const config = parseConfig(settings, join(dir, "config.json"));
  const path = join(dir, "account.js");
  assert.equal((await checkFiles(config)).length, 1);
  await writeFile(path, "");
  assert.deepEqual(await checkFiles(config), []);
  config.webResources.set(name, dir);
  assert.match((await checkFiles(config))[0], /regular file/);
});

test("serves fresh JavaScript, falls back on deletion and recovers when rebuilt", async t => {
  const dir = await fixture(t);
  const config = parseConfig(settings, join(dir, "config.json"));
  const path = join(dir, "account.js");
  const responses = [];
  const warnings = [];
  let continued = 0;
  const route = {
    request: () => ({ method: () => "GET", url: () => origin + "/%7B42%7D/WebResources/" + name.toUpperCase() }),
    fulfill: async response => responses.push(response),
    continue: async () => { continued++; },
  };
  const log = { info() {}, warn: message => warnings.push(message) };
  for (const source of ["first", "second"]) {
    await writeFile(path, source);
    await handleRoute(route, config, log);
    assert.equal(responses.at(-1).body.toString(), source);
    assert.equal(responses.at(-1).status, 200);
    assert.match(responses.at(-1).contentType, /javascript/);
    assert.equal(responses.at(-1).headers["cache-control"], "no-store");
  }
  await rm(path);
  await handleRoute(route, config, log);
  assert.equal(responses.length, 2);
  assert.equal(continued, 1);
  assert.match(warnings[0], /\[upstream\]/);
  await writeFile(path, "rebuilt");
  await handleRoute(route, config, log);
  assert.equal(responses.at(-1).body.toString(), "rebuilt");
});

test("passes through non-GET, unmapped and cross-origin requests", async t => {
  const dir = await fixture(t);
  const config = parseConfig(settings, join(dir, "config.json"));
  await writeFile(join(dir, "account.js"), "local");
  for (const [method, url] of [
    ["POST", origin + "/WebResources/" + name],
    ["GET", origin + "/WebResources/other.js"],
    ["GET", "https://other.example/WebResources/" + name],
  ]) {
    let passed = false;
    const route = {
      request: () => ({ method: () => method, url: () => url }),
      continue: async () => { passed = true; },
      fulfill: async () => assert.fail("Unexpected local response"),
    };
    await handleRoute(route, config);
    assert.equal(passed, true);
  }
});

function routeFor(method, url) {
  const responses = [];
  let continued = 0;
  return {
    responses,
    continued: () => continued,
    route: {
      request: () => ({ method: () => method, url: () => url }),
      fulfill: async response => responses.push(response),
      continue: async () => { continued++; },
    },
  };
}

const requestUrl = resource => origin + "/%7B42%7D/WebResources/" + resource;

test("rejects a non-boolean enabled value with a field-specific error", () => {
  assert.throws(() => parseConfig({
    ...settings,
    webResources: [{ name, file: "account.js", enabled: "no" }],
  }, "config.json"), /webResources\[0\]\.enabled must be a boolean/);
});

test("does not intercept disabled mappings and skips them in file checks", async t => {
  const dir = await fixture(t);
  const config = parseConfig({
    environment: origin,
    webResources: [
      { name: "new_/enabled.js", file: "./enabled.js" },
      { name: "new_/disabled.js", file: "./disabled.js", enabled: false },
    ],
  }, join(dir, "config.json"));
  await writeFile(join(dir, "enabled.js"), "local");

  const disabled = routeFor("GET", requestUrl("new_/disabled.js"));
  await handleRoute(disabled.route, config);
  assert.equal(disabled.continued(), 1);
  assert.equal(disabled.responses.length, 0);

  const enabled = routeFor("GET", requestUrl("new_/enabled.js"));
  await handleRoute(enabled.route, config);
  assert.equal(enabled.responses.length, 1);
  assert.equal(enabled.responses[0].body.toString(), "local");

  // Only the enabled mapping's missing file is reported; the disabled one is skipped.
  await rm(join(dir, "enabled.js"));
  const issues = await checkFiles(config);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /new_\/enabled\.js/);
  assert.doesNotMatch(issues[0], /disabled\.js/);
});

test("supports an all-disabled configuration with missing files", async t => {
  const dir = await fixture(t);
  const configPath = join(dir, "config.json");
  await writeFile(configPath, JSON.stringify({
    environment: origin,
    webResources: [
      { name: "new_/one.js", file: "./one.js", enabled: false },
      { name: "new_/two.js", file: "./two.js", enabled: false },
    ],
  }));
  assert.deepEqual(enabledKeys(await loadConfig(configPath)), []);
  assert.deepEqual(await checkFiles(await loadConfig(configPath)), []);
  const result = await runCli(process.execPath, ["dist/cli.js", "validate", "--config", configPath]);
  assert.match(result.stdout, /Validated 0 of 2 mapping\(s\)/);
});

test("rejects --strict for commands other than start", async t => {
  const configPath = join(await fixture(t), "config.json");
  await writeFile(configPath, JSON.stringify(settings));
  await assert.rejects(
    runCli(process.execPath, ["dist/cli.js", "validate", "--config", configPath, "--strict"]),
    /--strict is available for start/,
  );
});

test("strict mode returns a local 503 without forwarding and recovers after a rebuild", async t => {
  const dir = await fixture(t);
  const config = parseConfig(settings, join(dir, "config.json"));
  const path = join(dir, "account.js");
  const diagnostics = new Diagnostics(["new_/forms/account.js"]);
  const options = { strict: true, diagnostics };
  const log = { info() {}, warn() {} };

  const missing = routeFor("GET", requestUrl(name));
  await handleRoute(missing.route, config, log, options);
  assert.equal(missing.continued(), 0);
  assert.equal(missing.responses.length, 1);
  assert.equal(missing.responses[0].status, 503);
  assert.equal(missing.responses[0].headers["cache-control"], "no-store");
  assert.doesNotMatch(missing.responses[0].body.toString(), new RegExp(dir.replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&")));
  assert.deepEqual(diagnostics.summary().strictFailures, 1);
  assert.deepEqual(diagnostics.summary().unused, []);

  await writeFile(path, "rebuilt");
  const recovered = routeFor("GET", requestUrl(name));
  await handleRoute(recovered.route, config, log, options);
  assert.equal(recovered.continued(), 0);
  assert.equal(recovered.responses[0].status, 200);
  assert.equal(recovered.responses[0].body.toString(), "rebuilt");
});

test("default mode still falls back upstream when an enabled file is unreadable", async t => {
  const dir = await fixture(t);
  const config = parseConfig(settings, join(dir, "config.json"));
  const diagnostics = new Diagnostics(["new_/forms/account.js"]);
  const fallback = routeFor("GET", requestUrl(name));
  await handleRoute(fallback.route, config, { info() {}, warn() {} }, { diagnostics });
  assert.equal(fallback.continued(), 1);
  assert.equal(fallback.responses.length, 0);
  assert.equal(diagnostics.summary().upstream, 1);
});

test("strict mode leaves non-GET, cross-origin, unmapped and disabled requests unaffected", async t => {
  const dir = await fixture(t);
  const config = parseConfig({
    environment: origin,
    webResources: [
      { name: "new_/enabled.js", file: "./enabled.js" },
      { name: "new_/disabled.js", file: "./disabled.js", enabled: false },
    ],
  }, join(dir, "config.json"));
  for (const [method, url] of [
    ["POST", requestUrl("new_/enabled.js")],
    ["GET", "https://other.example/WebResources/new_/enabled.js"],
    ["GET", requestUrl("new_/unmapped.js")],
    ["GET", requestUrl("new_/disabled.js")],
  ]) {
    const outcome = routeFor(method, url);
    await handleRoute(outcome.route, config, { info() {}, warn() {} }, { strict: true });
    assert.equal(outcome.continued(), 1, method + " " + url);
    assert.equal(outcome.responses.length, 0, method + " " + url);
  }
});

test("diagnostics count outcomes, scope to enabled mappings, and identify unused mappings", async t => {
  const dir = await fixture(t);
  const config = parseConfig({
    environment: origin,
    webResources: [
      { name: "new_/a.js", file: "./a.js" },
      { name: "new_/b.js", file: "./b.js" },
      { name: "new_/c.js", file: "./c.js" },
      { name: "new_/unused.js", file: "./unused.js" },
      { name: "new_/off.js", file: "./off.js", enabled: false },
    ],
  }, join(dir, "config.json"));
  await writeFile(join(dir, "a.js"), "local");
  const diagnostics = new Diagnostics(enabledKeys(config));
  const log = { info() {}, warn() {} };

  await handleRoute(routeFor("GET", requestUrl("new_/a.js")).route, config, log, { diagnostics });
  await handleRoute(routeFor("GET", requestUrl("new_/b.js")).route, config, log, { diagnostics });
  await handleRoute(routeFor("GET", requestUrl("new_/c.js")).route, config, log, { strict: true, diagnostics });
  await handleRoute(routeFor("GET", requestUrl("new_/off.js")).route, config, log, { diagnostics });

  assert.deepEqual(diagnostics.summary(), {
    enabled: 4,
    requested: 3,
    local: 1,
    upstream: 1,
    strictFailures: 1,
    unused: ["new_/unused.js"],
  });
});


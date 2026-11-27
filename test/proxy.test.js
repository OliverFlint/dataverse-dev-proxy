import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { initConfig, loadConfig, parseConfig } from "../dist/config.js";
import { checkFiles, handleRoute } from "../dist/proxy.js";
import { resourceName } from "../dist/resource-url.js";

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

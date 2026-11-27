import { open, stat } from "node:fs/promises";
import { chromium, type BrowserContext, type Route } from "playwright";
import { browserProfilePath } from "./browser-profile.js";
import { errorMessage, type Config } from "./config.js";
import { resourceName } from "./resource-url.js";

export async function readLocalFile(path: string): Promise<Buffer> {
  if (!(await stat(path)).isFile()) throw new Error("Expected a regular file.");
  const file = await open(path, "r");
  try {
    if (!(await file.stat()).isFile()) throw new Error("Expected a regular file.");
    return await file.readFile();
  } finally {
    await file.close();
  }
}

export async function checkFiles(config: Config): Promise<string[]> {
  const errors: string[] = [];
  for (const [name, path] of config.webResources) {
    try {
      await readLocalFile(path);
    } catch (error) {
      errors.push(name + " -> " + path + " (" + errorMessage(error) + ")");
    }
  }
  return errors;
}

export async function handleRoute(route: Route, config: Config, log = console): Promise<void> {
  const request = route.request();
  const name = resourceName(new URL(request.url()), config.origin);
  const path = name && config.webResources.get(name.toLowerCase());
  if (request.method() !== "GET" || !path) {
    await route.continue();
    return;
  }

  let body: Buffer;
  try {
    body = await readLocalFile(path);
  } catch (error) {
    log.warn("[upstream] " + name + " -> " + path + " (" + errorMessage(error) + ")");
    await route.continue();
    return;
  }

  await route.fulfill({
    status: 200,
    contentType: "application/javascript; charset=utf-8",
    headers: { "cache-control": "no-store" },
    body,
  });
  log.info("[local] " + name + " -> " + path);
}

export async function installRouting(context: BrowserContext, config: Config): Promise<void> {
  await context.route(url => {
    const name = resourceName(url, config.origin);
    return name !== undefined && config.webResources.has(name.toLowerCase());
  }, route => handleRoute(route, config));
}

export async function startBrowser(config: Config): Promise<void> {
  const profile = browserProfilePath(config.directory, config.browser, config.profile);
  const context = await chromium.launchPersistentContext(profile, {
    channel: config.browser,
    chromiumSandbox: true,
    headless: false,
    serviceWorkers: "block",
  });
  const closed = new Promise<void>(resolve => context.once("close", () => resolve()));
  const close = () => void context.close().catch(error => console.error(errorMessage(error)));
  process.once("SIGINT", close);
  process.once("SIGTERM", close);

  try {
    await installRouting(context, config);
    console.info("Watching " + config.webResources.size + " mapping(s) on " + config.origin);
    console.info("Browser profile: " + profile);
    console.info("Close the browser or press Ctrl+C to stop.");
    const page = context.pages()[0] ?? await context.newPage();
    try {
      await page.goto(config.startUrl, { waitUntil: "domcontentloaded" });
    } catch (error) {
      console.warn("[navigation] " + errorMessage(error));
    }
    await closed;
  } finally {
    process.off("SIGINT", close);
    process.off("SIGTERM", close);
    await context.close();
  }
}

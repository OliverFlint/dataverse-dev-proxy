import { open, stat } from "node:fs/promises";
import { extname } from "node:path";
import { chromium, type BrowserContext, type Route } from "playwright";
import { browserProfilePath } from "./browser-profile.js";
import { enabledKeys, errorMessage, type Config } from "./config.js";
import { Diagnostics, onceSummary } from "./diagnostics.js";
import { resourceName } from "./resource-url.js";

const contentTypes = new Map([
  [".js", "application/javascript; charset=utf-8"],
  [".mjs", "application/javascript; charset=utf-8"],
  [".css", "text/css"],
  [".html", "text/html"],
  [".htm", "text/html"],
  [".json", "application/json"],
  [".map", "application/json"],
  [".xml", "application/xml"],
  [".xsl", "application/xml"],
  [".txt", "text/plain"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".ico", "image/x-icon"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".wasm", "application/wasm"],
]);

export interface SessionOptions {
  /** Return a local 503 instead of falling back upstream when an enabled file is unreadable. */
  strict?: boolean;
  /** Shared request diagnostics for the session. */
  diagnostics?: Diagnostics;
}

function isEnabled(config: Config, key: string): boolean {
  return config.enabled?.get(key) ?? true;
}

export async function readLocalFile(path: string): Promise<Buffer> {
  if (!(await stat(path)).isFile()) throw regularFileError();
  const file = await open(path, "r");
  try {
    if (!(await file.stat()).isFile()) throw regularFileError();
    return await file.readFile();
  } finally {
    await file.close();
  }
}

function regularFileError(): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error("Expected a regular file.");
  error.code = "EISDIR";
  return error;
}

/**
 * A short, path-free reason for a failed read. Used by strict mode so the
 * terminal identifies the resource and reason without disclosing filesystem
 * paths.
 */
function readFailureReason(error: unknown): string {
  switch ((error as NodeJS.ErrnoException)?.code) {
    case "ENOENT": return "file not found";
    case "EACCES":
    case "EPERM": return "permission denied";
    case "EISDIR": return "not a regular file";
    default: return "unreadable";
  }
}

export async function checkFiles(config: Config): Promise<string[]> {
  const errors: string[] = [];
  for (const [name, path] of config.webResources) {
    if (!isEnabled(config, name)) continue;
    try {
      await readLocalFile(path);
    } catch (error) {
      errors.push(name + " -> " + path + " (" + errorMessage(error) + ")");
    }
  }
  return errors;
}

export async function handleRoute(
  route: Route,
  config: Config,
  log = console,
  options: SessionOptions = {},
): Promise<void> {
  const request = route.request();
  const name = resourceName(new URL(request.url()), config.origin);
  const key = name?.toLowerCase();
  const path = key && config.webResources.get(key);
  if (request.method() !== "GET" || !key || !path || !isEnabled(config, key)) {
    await route.continue();
    return;
  }

  let body: Buffer;
  try {
    body = await readLocalFile(path);
  } catch (error) {
    if (options.strict) {
      options.diagnostics?.record({ type: "strict-failure", resource: key });
      log.warn("[strict] " + name + " unavailable: " + readFailureReason(error));
      await route.fulfill({
        status: 503,
        contentType: "text/plain; charset=utf-8",
        headers: { "cache-control": "no-store" },
        body: "The mapped local web resource is temporarily unavailable.\n",
      });
      return;
    }
    options.diagnostics?.record({ type: "upstream", resource: key });
    log.warn("[upstream] " + name + " -> " + path + " (" + errorMessage(error) + ")");
    await route.continue();
    return;
  }

  options.diagnostics?.record({ type: "local", resource: key });
  await route.fulfill({
    status: 200,
    contentType: config.contentTypes?.get(key)
      ?? contentTypes.get(extname(key))
      ?? contentTypes.get(extname(path).toLowerCase())
      ?? "application/octet-stream",
    headers: { "cache-control": "no-store" },
    body,
  });
  log.info("[local] " + name + " -> " + path);
}

export async function installRouting(context: BrowserContext, config: Config, options: SessionOptions = {}): Promise<void> {
  await context.route(url => {
    const name = resourceName(url, config.origin);
    const key = name?.toLowerCase();
    return key !== undefined && config.webResources.has(key) && isEnabled(config, key);
  }, route => handleRoute(route, config, console, options));
}

export async function startBrowser(config: Config, options: SessionOptions = {}): Promise<void> {
  const diagnostics = options.diagnostics ?? new Diagnostics(enabledKeys(config));
  const profile = browserProfilePath(config.directory, config.browser, config.profile);
  const context = await chromium.launchPersistentContext(profile, {
    channel: config.browser,
    chromiumSandbox: true,
    headless: false,
    viewport: null,
    serviceWorkers: "block",
  });
  const closed = new Promise<void>(resolve => context.once("close", () => resolve()));
  const close = () => void context.close().catch(error => console.error(errorMessage(error)));
  process.once("SIGINT", close);
  process.once("SIGTERM", close);

  const summarize = onceSummary(diagnostics, console);

  try {
    await installRouting(context, config, { ...options, diagnostics });
    const configured = config.webResources.size;
    const enabled = enabledKeys(config).length;
    console.info("Watching " + enabled + " of " + configured + " mapping(s) on " + config.origin);
    if (options.strict) {
      console.info("Strict mode: an unreadable enabled file returns a local 503 instead of falling back upstream.");
    }
    if (enabled === 0 && configured > 0) {
      console.info("All mappings are disabled; requests use Dataverse responses.");
    }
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
    try {
      await context.close();
    } finally {
      summarize();
    }
  }
}

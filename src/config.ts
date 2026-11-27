import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { MIMEType } from "node:util";
import { validResourceName } from "./resource-url.js";

export const configName = "dataverse-dev.json";

export interface Config {
  origin: string;
  startUrl: string;
  browser: "msedge" | "chrome";
  profile?: string;
  directory: string;
  webResources: Map<string, string>;
  contentTypes?: Map<string, string>;
}

export function parseProfile(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(value)) {
    throw new Error("Profile names must be 1–64 lowercase letters, digits, hyphens or underscores, starting with a letter or digit.");
  }
  return value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function httpsUrl(value: unknown, field: string): URL {
  const url = typeof value === "string" ? URL.parse(value) : null;
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new Error(field + " must be an HTTPS URL without credentials.");
  }
  return url;
}

export function parseConfig(value: unknown, configPath: string): Config {
  if (!isObject(value)) throw new Error("Configuration must be a JSON object.");

  const environment = httpsUrl(value.environment, "environment");
  if (environment.href !== environment.origin + "/") {
    throw new Error("environment must contain only the origin, such as https://yourorg.crm.dynamics.com.");
  }
  const startUrl = value.startUrl === undefined ? environment : httpsUrl(value.startUrl, "startUrl");
  if (startUrl.origin !== environment.origin) {
    throw new Error("startUrl must use the same origin as environment.");
  }

  const browser = value.browser === undefined ? "msedge" : value.browser;
  if (browser !== "msedge" && browser !== "chrome") {
    throw new Error('browser must be "msedge" or "chrome".');
  }
  if (!Array.isArray(value.webResources) || value.webResources.length === 0) {
    throw new Error("webResources must be a nonempty array of mappings.");
  }

  const directory = dirname(resolve(configPath));
  const webResources = new Map<string, string>();
  const contentTypes = new Map<string, string>();
  for (const [index, mapping] of value.webResources.entries()) {
    const field = "webResources[" + index + "]";
    if (!isObject(mapping) || typeof mapping.name !== "string"
      || mapping.name !== mapping.name.trim() || !validResourceName(mapping.name)) {
      throw new Error(field + ".name must be a logical web resource name.");
    }
    if (typeof mapping.file !== "string" || !mapping.file.trim() || mapping.file.includes("\0")) {
      throw new Error(field + ".file must be a local file path.");
    }
    const name = mapping.name.toLowerCase();
    if (webResources.has(name)) throw new Error("Duplicate web resource mapping: " + mapping.name);
    if (mapping.contentType !== undefined) {
      const type = mapping.contentType;
      if (typeof type !== "string" || !/^[!-~][ -~]*$/u.test(type)) {
        throw new Error(field + ".contentType must be a valid MIME type.");
      }
      try {
        contentTypes.set(name, new MIMEType(type).toString());
      } catch {
        throw new Error(field + ".contentType must be a valid MIME type.");
      }
    }
    webResources.set(name, resolve(directory, mapping.file));
  }

  const profile = value.profile === undefined ? undefined : parseProfile(value.profile);
  return { origin: environment.origin, startUrl: startUrl.href, browser, profile, directory, webResources, contentTypes };
}

export async function loadConfig(path: string): Promise<Config> {
  try {
    const json = (await readFile(path, "utf8")).replace(/^\uFEFF/u, "");
    return parseConfig(JSON.parse(json), path);
  } catch (error) {
    throw new Error("Could not load " + path + ": " + errorMessage(error));
  }
}

export async function initConfig(path: string): Promise<void> {
  const template = {
    environment: "https://yourorg.crm.dynamics.com",
    startUrl: "https://yourorg.crm.dynamics.com/main.aspx",
    browser: "msedge",
    webResources: [{ name: "new_/account.js", file: "./dist/account.js" }],
  };
  try {
    await writeFile(path, JSON.stringify(template, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error(path + " already exists.");
    }
    throw error;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

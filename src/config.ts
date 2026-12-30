import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { validateConfig, type Browser } from "./validation.js";

export { parseProfile, validResourceName } from "./validation.js";

export const configName = "dataverse-dev.json";

export const schemaUrl = "https://raw.githubusercontent.com/OliverFlint/dataverse-dev-proxy/main/dataverse-dev.schema.json";

export interface Config {
  origin: string;
  startUrl: string;
  browser: Browser;
  profile?: string;
  directory: string;
  webResources: Map<string, string>;
  contentTypes?: Map<string, string>;
  /** Whether each mapping (keyed by lowercase logical name) is active. */
  enabled: Map<string, boolean>;
}

export function parseConfig(value: unknown, configPath: string): Config {
  const normalized = validateConfig(value);
  const directory = dirname(resolve(configPath));
  const webResources = new Map<string, string>();
  const contentTypes = new Map<string, string>();
  const enabled = new Map<string, boolean>();
  for (const mapping of normalized.mappings) {
    webResources.set(mapping.key, resolve(directory, mapping.file));
    enabled.set(mapping.key, mapping.enabled);
    if (mapping.contentType !== undefined) contentTypes.set(mapping.key, mapping.contentType);
  }
  return {
    origin: normalized.origin,
    startUrl: normalized.startUrl,
    browser: normalized.browser,
    profile: normalized.profile,
    directory,
    webResources,
    contentTypes,
    enabled,
  };
}

/** Lowercase keys of mappings that are active. Disabled mappings are omitted. */
export function enabledKeys(config: Config): string[] {
  return [...config.webResources.keys()].filter(key => config.enabled?.get(key) ?? true);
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
    $schema: schemaUrl,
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

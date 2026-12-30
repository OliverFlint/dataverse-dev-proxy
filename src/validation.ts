// Platform-independent configuration validation.
//
// This module is shared by the CLI build and the Power Platform ToolBox (PPTB)
// build. It must stay browser-safe: no `node:` imports, no filesystem access,
// and no path resolution. Node-specific concerns (config I/O, path resolution,
// and file readability) live in `config.ts` and `proxy.ts`.
//
// Runtime validation here is authoritative. It never fetches the published JSON
// Schema (`dataverse-dev.schema.json`); the schema only documents the contract
// and cannot express same-origin, case-insensitive duplicate, or MIME checks.

export type Browser = "msedge" | "chrome";

/** A single mapping after validation, before Node path resolution. */
export interface NormalizedMapping {
  /** Logical name exactly as written in the config. */
  name: string;
  /** Lowercase logical name used as the case-insensitive lookup key. */
  key: string;
  /** Local file path exactly as written in the config (unresolved). */
  file: string;
  /** Normalized MIME type when a valid `contentType` was supplied. */
  contentType?: string;
  /** Whether the mapping is active. Defaults to true. */
  enabled: boolean;
}

/** A validated configuration with no platform-specific data. */
export interface NormalizedConfig {
  origin: string;
  startUrl: string;
  browser: Browser;
  profile?: string;
  mappings: NormalizedMapping[];
}

export const browsers: readonly Browser[] = ["msedge", "chrome"];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function httpsUrl(value: unknown, field: string): URL {
  const url = typeof value === "string" ? parseUrl(value) : null;
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new Error(field + " must be an HTTPS URL without credentials.");
  }
  return url;
}

export function parseProfile(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(value)) {
    throw new Error("Profile names must be 1–64 lowercase letters, digits, hyphens or underscores, starting with a letter or digit.");
  }
  return value;
}

/**
 * Logical web resource names reject path traversal, URL delimiters, percent
 * encoding, and control characters. Shared by the CLI and PPTB so both agree
 * on the same restrictions.
 */
export function validResourceName(name: string): boolean {
  return !/[\\?#%\u0000-\u001f\u007f]/u.test(name)
    && name.split("/").every(segment => segment.length > 0 && segment !== "." && segment !== "..");
}

const tokenCodePoint = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]$/u;
const httpWhitespace = /[\t\n\f\r ]/u;

function isTokenCodePoint(value: string): boolean {
  return tokenCodePoint.test(value);
}

function isHttpWhitespace(value: string): boolean {
  return httpWhitespace.test(value);
}

function trimHttpWhitespace(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isHttpWhitespace(value[start])) start++;
  while (end > start && isHttpWhitespace(value[end - 1])) end--;
  return value.slice(start, end);
}

function quoteParameter(value: string): string {
  return '"' + value.replace(/[\\"]/gu, character => "\\" + character) + '"';
}

/**
 * A WHATWG-compatible MIME type parser (MIME Sniffing "parse a MIME type").
 *
 * Replaces `new MIMEType(...)` from `node:util` so the check works in the
 * browser. Returns the normalized serialization, or `undefined` when the value
 * is not a valid MIME type.
 *
 * A single left-to-right scan keeps quoted parameter values intact (they may
 * contain `;` and escapes), so quoted values are not truncated at a `;`.
 */
export function parseMimeType(input: string): string | undefined {
  const source = trimHttpWhitespace(input);
  let position = 0;
  const length = source.length;

  let type = "";
  while (position < length && source[position] !== "/") type += source[position++];
  if (type === "" || ![...type].every(isTokenCodePoint)) return undefined;
  if (position >= length) return undefined;
  position += 1;

  let subtype = "";
  while (position < length && source[position] !== ";") subtype += source[position++];
  subtype = subtype.replace(/[\t\n\f\r ]+$/u, "");
  if (subtype === "" || ![...subtype].every(isTokenCodePoint)) return undefined;

  const parameters: Array<[string, string]> = [];
  const seen = new Set<string>();

  while (position < length) {
    position += 1;
    let parameter = "";
    while (position < length) {
      const character = source[position];
      if (character === ";") break;
      if (character === '"') {
        parameter += character;
        position += 1;
        while (position < length) {
          const quoted = source[position];
          if (quoted === "\\" && position + 1 < length) {
            parameter += quoted + source[position + 1];
            position += 2;
            continue;
          }
          parameter += quoted;
          position += 1;
          if (quoted === '"') break;
        }
        continue;
      }
      parameter += character;
      position += 1;
    }

    parameter = trimHttpWhitespace(parameter);
    if (parameter === "") continue;

    let cursor = 0;
    let name = "";
    while (cursor < parameter.length && parameter[cursor] !== "=" && !isHttpWhitespace(parameter[cursor])) {
      name += parameter[cursor++];
    }
    name = name.replace(/[\t\n\f\r ]+$/u, "");
    if (name === "" || ![...name].every(isTokenCodePoint)) continue;
    if (cursor >= parameter.length || parameter[cursor] !== "=") continue;
    cursor += 1;

    let value = parameter.slice(cursor);
    if (value.startsWith('"')) {
      let unquoted = "";
      let index = 1;
      while (index < value.length) {
        const character = value[index];
        if (character === "\\" && index + 1 < value.length) {
          unquoted += value[index + 1];
          index += 2;
          continue;
        }
        if (character === '"') break;
        unquoted += character;
        index += 1;
      }
      value = unquoted;
    } else {
      value = value.replace(/[\t\n\f\r ]+$/u, "");
      if (value === "") continue;
    }

    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parameters.push([key, value]);
  }

  let serialized = type.toLowerCase() + "/" + subtype.toLowerCase();
  for (const [name, value] of parameters) {
    serialized += ";" + name + "=" + (value !== "" && [...value].every(isTokenCodePoint) ? value : quoteParameter(value));
  }
  return serialized;
}

/**
 * Validates and normalizes a raw configuration object.
 *
 * Throws an `Error` naming the offending field and, for mappings, its index.
 * Unknown top-level and mapping properties are ignored so configs that carry
 * editor metadata or future fields keep working. File paths are returned
 * unresolved; resolving them is a Node-only concern.
 */
export function validateConfig(value: unknown): NormalizedConfig {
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

  const mappings: NormalizedMapping[] = [];
  const keys = new Set<string>();
  for (const [index, mapping] of value.webResources.entries()) {
    const field = "webResources[" + index + "]";
    if (!isObject(mapping) || typeof mapping.name !== "string"
      || mapping.name !== mapping.name.trim() || !validResourceName(mapping.name)) {
      throw new Error(field + ".name must be a logical web resource name.");
    }
    if (typeof mapping.file !== "string" || !mapping.file.trim() || mapping.file.includes("\0")) {
      throw new Error(field + ".file must be a local file path.");
    }

    let contentType: string | undefined;
    if (mapping.contentType !== undefined) {
      if (typeof mapping.contentType !== "string") {
        throw new Error(field + ".contentType must be a valid MIME type.");
      }
      const parsed = parseMimeType(mapping.contentType);
      if (parsed === undefined) throw new Error(field + ".contentType must be a valid MIME type.");
      contentType = parsed;
    }

    let enabled = true;
    if (mapping.enabled !== undefined) {
      if (typeof mapping.enabled !== "boolean") {
        throw new Error(field + ".enabled must be a boolean.");
      }
      enabled = mapping.enabled;
    }

    const key = mapping.name.toLowerCase();
    if (keys.has(key)) throw new Error("Duplicate web resource mapping: " + mapping.name);
    keys.add(key);

    mappings.push({ name: mapping.name, key, file: mapping.file, contentType, enabled });
  }

  const profile = value.profile === undefined ? undefined : parseProfile(value.profile);
  return { origin: environment.origin, startUrl: startUrl.href, browser, profile, mappings };
}

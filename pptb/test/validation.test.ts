import { describe, expect, it } from "vitest";
import { parseMimeType, validateConfig } from "@oliverflint/dataverse-dev-proxy/validation";
import fixtures from "../../test/fixtures/validation-cases.json";

// The same fixtures drive the CLI's node:test suite (test/validation.test.js),
// so a change that makes one platform disagree with the other fails a build.
type ConfigCase = {
  name: string;
  config: unknown;
  error?: string;
  expect?: { browser?: string; contentType?: string; enabled?: boolean };
};
type MimeCase = { input: string; expected: string | null };

const { configs, mimeTypes } = fixtures as { configs: ConfigCase[]; mimeTypes: MimeCase[] };

describe("shared validation fixtures", () => {
  it("agrees with the CLI on configuration validation", () => {
    for (const item of configs) {
      if (item.error !== undefined) {
        let caught: unknown;
        try {
          validateConfig(item.config);
        } catch (error) {
          caught = error;
        }
        expect(caught, item.name).toBeInstanceOf(Error);
        expect((caught as Error).message, item.name).toBe(item.error);
        continue;
      }

      const config = validateConfig(item.config);
      if (item.expect?.browser !== undefined) {
        expect(config.browser, item.name).toBe(item.expect.browser);
      }
      if (item.expect?.enabled !== undefined) {
        expect(config.mappings[0].enabled, item.name).toBe(item.expect.enabled);
      }
      if (item.expect?.contentType !== undefined) {
        expect(config.mappings[0].contentType, item.name).toBe(item.expect.contentType);
      }
    }
  });

  it("agrees with the CLI on MIME type normalisation", () => {
    for (const item of mimeTypes) {
      expect(parseMimeType(item.input), item.input).toBe(item.expected ?? undefined);
    }
  });
});

# Changelog

## Unreleased

### Added

- Shared validation fixtures exercised by both the CLI test suite and a new Power Platform ToolBox vitest suite.

## 1.1.0 (2026-12-30)

### Added

- Published JSON Schema (`dataverse-dev.schema.json`) documenting every configuration property. `init` now writes a `$schema` reference, and configs without `$schema` remain valid.
- Share a single browser-safe validation module between the CLI and the Power Platform ToolBox tool so both agree on browser values, logical resource name restrictions, profile naming, duplicate mappings, and content types. Validation errors name the offending field and index.
- Add an optional Boolean `enabled` property to each mapping. Omitted mappings stay enabled; disabled mappings are not intercepted, are skipped by file checks, and are excluded from the session summary. Configurations with only disabled mappings still launch.
- Add `start --strict`, which returns a local `503 Service Unavailable` (with caching disabled and no filesystem paths in the body) instead of falling back upstream when an enabled local file can't be read. `--strict` is rejected for other commands.
- Print one session summary on browser close or graceful shutdown with enabled, local, upstream, strict-failure, and unused-mapping counts.

## 1.0.0 (2026-11-28)

- First stable CLI release, with local web resource overrides, MIME type configuration, and dedicated Edge and Chrome profiles.
- The CLI moved to `@oliverflint/dataverse-dev-proxy` on npm, and the unscoped package was unpublished. The executable name remains `dataverse-dev-proxy`.

## 0.1.0-beta.3 (2026-11-27)

### Fixed

- The page viewport now resizes with the proxy browser window.

## 0.1.0-beta.2 (2026-11-27)

### Added

- Map non-JavaScript web resources and extensionless resource names or local files.
- Infer response MIME types from known extensions and allow a per-mapping `contentType` override.

## 0.1.0-beta.1 (2026-11-27)

### Added

- Added the MIT license to the project and npm package.
- Added a contributor guide for setup, testing, bug reports, and pull requests.

## 0.1.0-beta.0 (2026-11-27)

### Added

- First npm beta. Launch a dedicated Edge or Chrome session and serve local JavaScript for mapped Dataverse web resources.
- Create and validate a project config with the CLI.
- Keep separate sign-ins with named browser profiles and clear individual or all proxy profiles.

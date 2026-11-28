# Changelog

## Unreleased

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

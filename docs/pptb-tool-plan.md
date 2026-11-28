# Dataverse Dev Proxy for Power Platform ToolBox

**Status** Draft

The [design and plan review](pptb-tool-design.md) covers the screen layout, config round-tripping, and the launch and cleanup tests that determine the first beta's session controls.

Build a Power Platform ToolBox (PPTB) Desktop tool for editing Dataverse web resource mappings and starting a dedicated Edge or Chrome development session. Use Windows Desktop for the first beta. Keep `dataverse-dev.json` compatible with the existing CLI so developers can use either interface with the same project.

## 1. Validate browser launch and cleanup

- Build a minimal local PPTB package that opens an existing project config and runs a pinned CLI version with `npx` in a visible terminal through the Desktop Terminal API. Verify launch from a project path containing spaces. Check for Node.js 22+, npm, npx, and an installed browser. [PPTB Terminal API](https://docs.powerplatformtoolbox.com/tool-development/api-reference/toolbox-api#terminal)
- Reuse the existing Playwright session. Keep its dedicated persistent profile, Chromium sandbox, and native viewport resizing. Use the PPTB connection URL as an optional environment input. Keep browser sign-in in the dedicated browser session.
- Launch a real model-driven app and verify a mapped file produces a `[local]` hit. Test what happens when the browser, terminal, tool tab, or ToolBox closes. Add an integrated **Stop** control only if the prototype can reliably stop the session it started. If cleanup cannot be verified, keep the terminal visible and document how to stop the session during the beta.

## 2. Build the project and mapping editor

- Open or create `dataverse-dev.json` in a selected project folder. Use the File System API for file selection and the Settings API for recent projects. Store mappings in the project config. [PPTB API reference](https://docs.powerplatformtoolbox.com/tool-development/api-reference)
- Show the environment origin and app URL before launch. Offer to prefill the origin from a PPTB connection and flag a mismatch when opening an existing config.
- Edit the logical resource name, local path, and optional `contentType`. Preserve relative paths and share the CLI's rules for invalid names, duplicates, and unreadable files. Support common extensions, custom MIME types, and extensionless resources.
- Select Edge or Chrome and a named profile. Show startup, local hits, upstream fallbacks, and browser errors in the terminal. Keep profile clearing in the CLI until the tool can confirm that the selected profile is idle.

## 3. Package and verify the Desktop beta

- Publish the PPTB tool as a separate npm package with its own manifest and license. Set its minimum API version from the APIs used by the prototype. [PPTB package manifest](https://docs.powerplatformtoolbox.com/tool-development/manifest)
- Reuse the CLI tests and add coverage for config round-tripping, launch failures, and lifecycle behavior. Manually test Edge and Chrome against a development environment. Verify sign-in persistence, resizing, and JavaScript, CSS, and extensionless overrides. Test both ToolBox themes.
- Install from a local package and run `pptb-validate` before publishing. Document prerequisites and show the actual tool in screenshots. Have the maintainer review and submit the marketplace listing, including an AI-assistance disclosure if applicable. [PPTB publishing guide](https://docs.powerplatformtoolbox.com/tool-development/publishing) · [AI-assisted development policy](https://docs.powerplatformtoolbox.com/policies/ai-assisted-development)

The first milestone is a local PPTB package that can launch a sandboxed browser from an existing config and serve a mapped file in a real Dataverse app. The cleanup test determines which session controls ship in the first beta.

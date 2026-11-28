# Dataverse Dev Proxy PPTB Desktop design

**Status** Draft for review

The tool opens a Dataverse project, edits its web resource mappings, and starts the existing proxy in a dedicated Edge or Chrome session. The first target is PPTB Desktop on Windows. The CLI and the tool share the project's `dataverse-dev.json`, so developers can use either interface with the same mappings and browser profiles.

## Plan review

| Finding | Design decision |
| --- | --- |
| **A terminal close does not establish browser cleanup.** The Desktop implementation kills the terminal shell. On Windows, the CLI and its browser may outlive that shell. | Prove the normal stop paths and forced-close behaviour in an installed prototype. Keep the terminal visible and use browser close as the beta's normal stop action. Add in-tool **Stop** only after verifying that it stops the owned browser and releases its profile. [Desktop terminal implementation](https://github.com/PowerPlatformToolBox/desktop-app/blob/main/src/main/managers/terminalManager.ts) |
| **Terminal commands are shell strings.** Combining config paths, URLs, or profile names with a command adds quoting and execution risks. | Pass the project directory through the Terminal API's `cwd` option. Use a fixed command and read browser, app URL, and profile from the saved configuration. [PPTB Terminal API](https://docs.powerplatformtoolbox.com/tool-development/api-reference/toolbox-api#terminal) |
| **The current parser produces runtime data.** It normalises resource names, resolves local paths, and supplies defaults. Serialising that result would rewrite user-authored mappings. | Keep the parsed JSON as the editable document. Share the CLI's validation rules and keep filesystem checks in the platform adapter or runner. Preserve path strings, casing, optional fields, and unknown keys when saving. [Current config parser](../src/config.ts) |
| **PPTB connection selection and browser sign-in have different lifecycles.** | Offer the active connection URL when setting up a project. Launch against the saved project origin and keep Microsoft sign-in in the proxy browser. [PPTB connection API](https://docs.powerplatformtoolbox.com/tool-development/api-reference/toolbox-api#connections) |

## Screen design

```text
Dataverse Dev Proxy                     [Open project…] [New config…]
Account customisations  /  dataverse-dev.json

Environment   https://contoso.crm.dynamics.com       [Use PPTB connection]
App URL       https://contoso.crm.dynamics.com/main.aspx?appid=…
Browser       [Microsoft Edge ▾]      Profile [account-dev         ]

Web resource mappings                                    [+ Add mapping]
Logical name          Local file          Content type        Status
new_/account.js       dist/account.js     Auto                Ready
new_/styles.css       dist/styles.css     Auto                Ready
new_/settings         dist/settings      application/json    File missing

Proxy stopped                              [Save] [Validate] [Start proxy]
```

- **Open project** picks a folder containing `dataverse-dev.json`. **New config** starts an editable draft in a selected folder. If a config already exists there, offer to open it.
- **Add mapping** and row edit open a small form with logical name, local file picker, and optional content type. Show field errors beside the input. Removing a row changes the draft until the user saves.
- **Validate** checks the current draft. Invalid names, duplicate mappings, invalid MIME types, and an app URL on a different origin block launch. Missing build output is a warning. Explain that matching requests go to Dataverse until the file becomes readable.
- **Start proxy** runs the saved configuration. If edits are pending, provide **Save and start**. During a session, show the target origin, browser, and profile used at launch. Edits to source files take effect on the next request. Config edits take effect on the next launch.
- **Show terminal** opens the session log while the browser runs. The first version uses the terminal for local hits, upstream fallbacks, and errors. Keep session status in text and use PPTB theme colours for light and dark modes. At narrow widths, stack the environment controls and open mapping details in the edit form.

## Runtime and storage

1. **PPTB tool UI** reads and writes the project config through the File System API and stores recent project paths through the Settings API. Read the current file before saving and offer **Reload** or **Keep editing** if it changed externally. Preserve relative paths against the config directory. When a picked file is on another Windows drive, store its absolute path. [File System API](https://docs.powerplatformtoolbox.com/tool-development/api-reference/filesystem-api) · [PPTB API reference](https://docs.powerplatformtoolbox.com/tool-development/api-reference)
2. **Terminal adapter** creates a terminal scoped to the tool instance with the selected project as its working directory. It runs `npx --yes --package=dataverse-dev-proxy@0.1.0-beta.3 -- dataverse-dev-proxy start` from the folder containing `dataverse-dev.json`. The pinned runner can be downloaded to npm's cache on first use. The host needs Node.js 22+, npm, and npx on PATH. Verify that the Desktop terminal permits the command in the installed prototype.
3. **CLI and Playwright** read the saved config, open the named or default project profile, and intercept matching GET requests in that browser on the configured origin. The runner keeps binary file handling, content type resolution, upstream fallback, the Chromium sandbox, and native viewport resizing. Profiles stay in the project's existing `.browser-profile/` directory. For the proxy's own checkout, the terminal adapter adds `--prefix ./pptb` to resolve the published package while keeping the checkout root as the working directory. [Current proxy implementation](../src/proxy.ts)

### Session states

| State | UI behaviour |
| --- | --- |
| Ready | Show the selected target. Enable Start when the saved config is valid. |
| Starting | Disable duplicate launches. Show the terminal and surface any startup failure. |
| Running | Show the launch target and **Show terminal**. In the initial version, close the browser to stop. |
| Stopped | Allow a new launch after the CLI exits. A zero exit alone does not confirm that the browser ever started. |
| Failed | Show the error and offer a retry after the CLI exits. Keep the terminal available for diagnosis. |
| Status unknown | If the terminal disconnects, ask the user to check whether the browser is still open before launching the same profile again. |

Use the command result for exit status. Treat a session as running only when a documented output event on the target Desktop version can be tied to that terminal and the runner signals that routing is installed. Otherwise show **Proxy command launched** and let the visible terminal report readiness. The existing CLI's startup log reports routing readiness before Dataverse navigation completes. Browser sign-in and page load are separate from proxy readiness. [PPTB Events API](https://docs.powerplatformtoolbox.com/tool-development/api-reference/events)

Keep profile deletion in the CLI for the first beta. An in-tool **Clear profile** can follow once the tool can reliably identify the selected profile and confirm it is idle, including when started outside PPTB.

## Prototype exit criteria

- A locally installed PPTB package starts the CLI from a project path containing spaces. A missing runtime, unavailable npm registry with an empty cache, missing browser, and rejected terminal command each produce an actionable result.
- A sandboxed Edge or Chrome window opens a real Dataverse development app and serves a mapped file. Resizing follows the window, and a subsequent launch retains sign-in for the same profile.
- Closing the browser ends the runner and allows a restart with the same profile. Record what closing the terminal, tool tab, and ToolBox does to the runner and browser. If those forced-close paths leave a session open, the beta must explain how to find and close it, and the UI must avoid reporting it as stopped.
- A saved mapping round-trips through the CLI with its original path and logical name. Verify JavaScript, CSS, binary, extensionless, and missing-file cases before packaging the beta.

Use a separate scoped npm package for the PPTB tool. Set the manifest's minimum API version after testing the actual host APIs selected for the beta. Run `pptb-validate` and verify local installation before marketplace submission. [PPTB package manifest](https://docs.powerplatformtoolbox.com/tool-development/manifest) · [PPTB publishing guide](https://docs.powerplatformtoolbox.com/tool-development/publishing)

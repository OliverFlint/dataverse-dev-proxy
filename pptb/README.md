# Dataverse Dev Proxy (PPTB)

Test local web resource changes in a Dataverse model-driven app before uploading them. Configure your mappings in Power Platform ToolBox, then open a dedicated Edge or Chrome session that serves local files for matching web resource requests. Edit or rebuild a local file and reload the app to see your changes.

The tool has been tested on Windows. macOS and Linux are untested.

## Requirements

- Power Platform ToolBox Desktop 1.2.7 or later.
- Node.js 22 or later, with npm and npx on PATH, and Microsoft Edge or Google Chrome installed.
- A Dataverse development environment and permission to sign in to its model-driven app.
- An active PPTB connection to that environment if you want to look up web resources. You can also enter logical names manually.

## Get started

1. Install **Dataverse Dev Proxy** from the ToolBox Marketplace and open it from **Installed Tools**.
2. Select **Open project**, choose a folder, then choose the JSON mapping file to open. Use **New config** to create a named file in that folder. `dataverse-dev.json` is the default. Use letters, numbers, spaces, dots, underscores, or hyphens in the filename, starting with a letter or number.
3. Enter your development environment’s HTTPS origin and, optionally, a model-driven app URL on the same origin. **Use PPTB connection** fills in the origin from the active connection.
4. Add a mapping with the web resource’s logical name, such as `new_/account.js`, and the path to your local build output. Use **Look up…** to search by logical or display name. Paths can be absolute or relative to the config file.
5. Select **Save and start** or **Start proxy**, then sign in to the browser that opens. Open the form or page that uses the resource and check the PPTB terminal for a `[local]` entry.
6. Rebuild or edit the file and reload the page. Start a new session after changing the configuration. Close the proxy browser to stop.

## Screenshots

### Mapping editor

![Mapping editor in Power Platform ToolBox with the proxy running in the built-in terminal](https://raw.githubusercontent.com/OliverFlint/dataverse-dev-proxy/main/pptb/public/mapping-editor.png)

### Raw JSON editor

![Raw JSON tab showing a syntax-highlighted Dataverse Dev Proxy configuration](https://raw.githubusercontent.com/OliverFlint/dataverse-dev-proxy/main/pptb/public/json-editor.png)

## Configuration and profiles

- **Content type** supports Dataverse format presets, an extension-based **Auto** option, and a custom MIME type. Logical names and local files can also be extensionless.
- **Enabled** toggles a mapping on or off without deleting it. Enabled is the default. Disabling writes `enabled: false`; re-enabling removes the property so minimal configs stay minimal. Disabled mappings are not served and are skipped by local file checks and unused-mapping reports.
- **Raw JSON** edits the same config as the mapping table. It provides syntax highlighting, line numbers, and inline errors for both JSON syntax and configuration problems such as an invalid `environment`, `startUrl`, `browser`, `profile`, or mapping. The mapping editor and the raw editor validate with the same shared rules the CLI uses, so messages match. Use **Validate saved config** to check the mappings and local files through the CLI.
- Set a **Profile** name to keep sign-ins separate. The arrow beside **Start proxy** lists existing named profiles for the selected browser. Choosing one applies to that launch. The CLI provides profile clearing commands. [CLI documentation](https://github.com/OliverFlint/dataverse-dev-proxy)
- **Strict mode** is a launch-only option beside the start controls. It appends `--strict` to `start` (never to validation) and is never written into the config file. When an enabled mapping cannot be read, the request fails locally instead of falling back upstream, so broken local files surface immediately.

## What this tool changes

- **Project config.** **Save** and **Save and start** create or update the selected JSON file. **Validate saved config** and **Start proxy** pass that file to the CLI. Relative paths resolve from the config folder, and configs in the same folder share its browser profiles. The tool checks whether the file changed on disk before saving. Keep a copy or track the config in version control if you need to restore earlier mappings.
- **Local browser data.** Launching the proxy creates or updates the dedicated browser profile under `.browser-profile/` beside the config. That folder can contain cookies and saved sign-ins. Keep it out of source control.
- **Local npm cache.** The PPTB terminal uses `npx` to run `@oliverflint/dataverse-dev-proxy@1.1.0` for validation and launch. npm downloads the pinned version to its cache as needed.
- **Browser responses.** The proxy serves local bytes for mapped GET requests on the configured Dataverse origin, inside the dedicated browser session. The lookup reads web resource names from the matching PPTB connection. The tool does not upload web resources, publish customizations, or write Dataverse records.

## Data and network use

The tool uses PPTB’s Dataverse API for lookup and its filesystem API for project files. The proxy browser connects to the configured environment and Microsoft sign-in as needed. The tool sends no telemetry to the publisher. Terminal output can include the environment origin, resource names, and local paths, so remove sensitive details before sharing logs.

## Troubleshooting

| Symptom                            | What to check                                                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Access denied when opening files   | Use **Open project** to select the folder and grant PPTB access.                                                                                |
| Lookup fails or returns no results | Check that the active PPTB connection matches the project origin and can read web resources. Try a shorter search or use **Browse all**.        |
| The terminal shows `[upstream]`    | Check the mapped path and build output. The proxy falls back to Dataverse when it cannot read the local file.                                   |
| The terminal shows `[strict]`      | Strict mode is on and a local file was unreadable, so the request failed locally with a 503. Fix the file or turn strict mode off to fall back upstream. |
| The proxy fails to launch          | Check the PPTB terminal. Confirm Node.js, npm, npx, and the chosen browser are available, and close any session already using the same profile. |

Report issues with your PPTB version, Node.js version, browser, and reproduction steps. [GitHub issues](https://github.com/OliverFlint/dataverse-dev-proxy/issues)

## Build from source

From the repository root, use Node.js 22.12 or later for the Vite build.

```sh
npm --prefix pptb ci
npm --prefix pptb run build
npm --prefix pptb run validate
npm --prefix pptb test
```

In PPTB Desktop, enable **Show Debug Setting**, then use **Debug / Install by Package** to load the local `pptb` folder. This workflow requires pnpm. Run `npm --prefix pptb run dev-watch` to rebuild during development. The UI follows the Power Platform ToolBox React template. [PPTB React template](https://github.com/PowerPlatformToolBox/generator-pptb/tree/main/generators/app/templates/react)

## AI Assistance

Codex assisted with implementation, documentation, and automated checks. Oliver Flint maintains the tool.

## License

[MIT](https://github.com/OliverFlint/dataverse-dev-proxy/blob/main/LICENSE)

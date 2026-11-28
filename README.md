# Dataverse Dev Proxy

Test local web resource changes in a Dynamics 365 model-driven app before uploading them to Dataverse. The CLI launches a dedicated Edge or Chrome session and serves your local files when the app requests mapped web resources. Setup requires an installed copy of Edge or Chrome and Node.js 22 or later.

The CLI has been tested on Windows. macOS and Linux are untested.

## Get started

From your Dataverse project, install the CLI as a development dependency and generate a starter config.

```sh
npm install --save-dev @oliverflint/dataverse-dev-proxy
npx @oliverflint/dataverse-dev-proxy init
```

The installed executable is still named `dataverse-dev-proxy`. The unscoped npm package has been unpublished. If your project depends on it, run `npm uninstall dataverse-dev-proxy` before installing the scoped package. Your config and browser profiles carry over.

Edit `dataverse-dev.json` with your environment, app URL, and web resource mappings.

```json
{
  "environment": "https://yourorg.crm11.dynamics.com",
  "startUrl": "https://yourorg.crm11.dynamics.com/main.aspx?appid=YOUR_APP_ID",
  "browser": "msedge",
  "webResources": [
    { "name": "new_/account.js", "file": "./dist/account.js" },
    { "name": "new_/styles.css", "file": "./dist/styles.css" },
    { "name": "new_/settings", "file": "./dist/settings", "contentType": "application/json" }
  ]
}
```

```sh
npx @oliverflint/dataverse-dev-proxy validate
npx @oliverflint/dataverse-dev-proxy start
```

Sign in to the launched browser and open the form or feature that loads the web resource. The terminal logs `[local]` when the proxy serves your file. After editing or rebuilding the file, reload the form or page to pick up the change. Restart the CLI after editing the config. Close the browser or press Ctrl+C to stop.

## Configuration

| Field | Description |
| --- | --- |
| `environment` | Required HTTPS origin of your Dataverse environment. |
| `startUrl` | Optional app URL on the same origin. Defaults to the environment root. |
| `browser` | `msedge` (default) or `chrome`. |
| `profile` | Optional name for a dedicated browser session. |
| `webResources` | One or more mappings. Use the Dataverse logical name without the `WebResources/` prefix. Names are case-insensitive. Each `file` is an absolute path or a path relative to the config file. For TypeScript projects, point it at the compiled JavaScript. |

Both the logical `name` and local `file` can be extensionless. The proxy uses the optional `contentType` first, then looks for a recognized extension on the logical name and then the local file. It falls back to `application/octet-stream` when neither extension is recognized.

The CLI looks for `dataverse-dev.json` in the current directory. Pass `--config <path>` to use another file.

```sh
npx @oliverflint/dataverse-dev-proxy start --config ./config/dataverse-dev.json
```

## Browser profiles

Sign-ins persist in `.browser-profile/` beside the config file. Add that directory to your project's `.gitignore`. Use one running browser per profile. To keep separate sign-ins, run these commands in separate terminals.

```sh
npx @oliverflint/dataverse-dev-proxy start --profile sales
npx @oliverflint/dataverse-dev-proxy start --profile support
```

Set `"profile": "sales"` in the config to make it the default. `--profile` overrides that setting for `start` and `clear-profile`. Names use 1–64 lowercase letters, digits, hyphens or underscores and start with a letter or digit. Named profiles are specific to each browser. When no name is selected, the CLI uses that browser's default proxy profile.

Close the relevant proxy browser before clearing profiles. Clearing a profile deletes its cookies and saved sign-ins.

```sh
npx @oliverflint/dataverse-dev-proxy clear-profile --profile sales
npx @oliverflint/dataverse-dev-proxy clear-profiles
```

## Command reference

| Command | What it does |
| --- | --- |
| `init` | Creates a starter config and refuses to overwrite an existing file. |
| `validate` | Checks the config and reports missing or unreadable mapped files. |
| `start` | Launches the development browser. If a mapped file is unavailable at startup, it warns and retries on matching requests. |
| `clear-profile` | Clears the selected profile for the configured browser. |
| `clear-profiles` | Clears all named and default proxy profiles beside the config path, even if the config file is missing. |

Run `npx @oliverflint/dataverse-dev-proxy --help` for the available options.

## How routing works

The proxy replaces matching GET requests inside the dedicated browser session. It supports both `/WebResources/<name>` and versioned `/%7B<version>%7D/WebResources/<name>` URLs on the configured origin. If a local file can't be read, the terminal logs `[upstream]` and Dataverse handles the request. The session blocks service workers and disables the HTTP cache so reloads reach the route handler. Setup requires no HTTPS interception certificate or Dataverse configuration changes.

## Develop from source

```sh
git clone https://github.com/OliverFlint/dataverse-dev-proxy.git
cd dataverse-dev-proxy
npm ci
npm test
```

`npm test` compiles the CLI and runs the tests without a browser or Dataverse account. After building, use `npm run init`, `npm run validate`, and `npm start` to run the checkout.

See the [contributor guide](https://github.com/OliverFlint/dataverse-dev-proxy/blob/main/CONTRIBUTING.md) for manual testing and pull requests.

## License

[MIT](https://github.com/OliverFlint/dataverse-dev-proxy/blob/main/LICENSE)

## Release history

[Changelog](https://github.com/OliverFlint/dataverse-dev-proxy/blob/main/CHANGELOG.md)

## Power Platform ToolBox

See the [local installation guide](https://github.com/OliverFlint/dataverse-dev-proxy/tree/main/pptb) and the [PPTB Desktop tool design](https://github.com/OliverFlint/dataverse-dev-proxy/blob/main/docs/pptb-tool-design.md).

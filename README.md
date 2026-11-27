# Dataverse Dev Proxy

Develop JavaScript for Dynamics 365 model-driven apps by serving local builds in a dedicated Edge or Chrome session. The proxy runs inside that browser session. It uses the app's existing web resource requests and requires no HTTPS interception certificate or Dataverse configuration changes.

## Setup on Windows

Use Node.js 22 or later and an installed copy of Microsoft Edge or Google Chrome.

```powershell
git clone https://github.com/OliverFlint/dataverse-dev-proxy.git
Set-Location dataverse-dev-proxy
npm.cmd ci
npm.cmd run build
npm.cmd run init
```

Edit the generated `dataverse-dev.json` with your environment, model-driven app URL and local JavaScript mappings.

```json
{
  "environment": "https://yourorg.crm11.dynamics.com",
  "startUrl": "https://yourorg.crm11.dynamics.com/main.aspx?appid=YOUR_APP_ID",
  "browser": "msedge",
  "webResources": [
    { "name": "new_/account.js", "file": "../my-dataverse-project/dist/account.js" }
  ]
}
```

- `environment` is the HTTPS origin of the development environment.
- `startUrl` is optional and defaults to the environment root. Use a URL on the same origin.
- `browser` defaults to `msedge`. Use `chrome` for Google Chrome.
- Each `name` is the JavaScript web resource's logical name in Dataverse, matched case-insensitively. Use the name without the `WebResources/` prefix. Each `file` is an absolute path or a path relative to the config file. If your source is TypeScript, map its JavaScript build output.

```powershell
npm.cmd run validate
npm.cmd start
```

Sign in through the launched browser. Open the form or feature that loads the mapped resource. The terminal prints `[local]` when it serves a replacement. Rebuild or edit the file and reload the form or page to pick up the next version. The proxy reads the file on every matching request. Restart the CLI after changing the JSON config.

Close the browser or press Ctrl+C to stop. The ignored `.browser-profile/` folder beside the config holds the dedicated sessions and sign-in state. Keep it local and use only one running instance per profile. To use the config in a different Git repo, ignore `.browser-profile/` there as well.

## Named browser profiles

Use a separate profile for each account you sign in with. Launch two named sessions in separate terminals to work with both accounts at once.

```powershell
npm.cmd start -- --profile sales
npm.cmd start -- --profile support
npm.cmd run clear-profile -- --profile sales
```

Set `"profile": "sales"` in the JSON config to select it by default. The command-line option overrides that setting. Profile names contain 1–64 lowercase letters, digits, hyphens or underscores and start with a letter or digit. Named sessions are stored per browser in `.browser-profile/named/`. With no name selected, the CLI uses the existing `.browser-profile/<browser>/` session.

## Commands

Close the proxy browser before clearing profiles. Clearing a profile deletes its cookies and saved sign-in state. You’ll need to sign in again the next time you launch that browser.

```powershell
npm.cmd run clear-profile
npm.cmd run clear-profiles
```

`clear-profile` deletes the selected session for the browser in the config. `clear-profiles` deletes all default and named Edge and Chrome profiles beside the config path, even if the config file is missing. Both commands accept `--config` and can be run again if the profiles are already gone.

Use `npm.cmd run init`, `npm.cmd run validate`, or `npm.cmd start` from this checkout after building. The package exposes the same commands as the `dataverse-dev-proxy` executable when installed locally. Use `--config` to specify another JSON file, for example `npm.cmd start -- --config D:\work\dataverse-dev.json`. The default config is relative to the current directory. `init` refuses to overwrite an existing config.

`validate` exits with an error if any mapped file is missing, unreadable or a directory. `start` warns about those files but lets you continue. A failed file read at request time logs `[upstream]` and lets Dataverse handle the request. A later request can use the local file once it is available.

Only mapped GET requests to the configured origin are replaced. Both `/WebResources/<name>` and `/%7B<version>%7D/WebResources/<name>` are supported. The browser context blocks service workers and Playwright routing disables its HTTP cache so page reloads reach the route handler. [Microsoft web resource URLs](https://learn.microsoft.com/power-apps/developer/model-driven-apps/web-resources) · [Playwright network routing](https://playwright.dev/docs/network)

## Tests

Run `npm.cmd test` to compile the CLI and run the Node.js tests. The unit tests do not need a browser or a Dynamics account.

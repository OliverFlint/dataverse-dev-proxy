# Contributing

## Set up the project

Use Node.js 22 or later. Fork the repository, clone your fork, and run these commands from the checkout.

```sh
npm ci
npm test
```

`npm test` compiles the TypeScript in `src/` and runs the tests in `test/`. The tests run without a browser or Dataverse account.

## Test browser changes

For manual testing, install Edge or Chrome and run `npm run init` to create a local config. Point the config at a Dataverse development environment and a local web resource file, then run `npm run validate` and `npm start`. Reload the form or page and look for `[local]` in the terminal to confirm the proxy served the mapped file. See the [README](README.md) for configuration and profile options.

Keep `dataverse-dev.json`, `.browser-profile/`, and generated `dist/` files out of commits. Use placeholder environment URLs and resource names in public examples and reports.

## Report bugs or submit changes

For a bug report, include your Node.js version, OS, browser, CLI command, and steps to reproduce. Include sanitized config and terminal output when they help explain the issue. [GitHub issues](https://github.com/OliverFlint/dataverse-dev-proxy/issues)

Keep pull requests focused. Describe the behavior you changed, why it matters, and how you verified it. Update the README for user-facing changes and include a regression test when existing coverage would miss the issue.

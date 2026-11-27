#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { configName, errorMessage, initConfig, loadConfig, parseProfile } from "./config.js";
import { checkFiles, startBrowser } from "./proxy.js";
import { clearBrowserProfile, clearBrowserProfiles } from "./browser-profile.js";

const help = `Usage: dataverse-dev-proxy <command> [--config <path>]

  init      Create a starter JSON config
  validate  Check the config and read each mapped file
  start     Launch Edge or Chrome with local web resource overrides
  clear-profile   Delete the selected browser profile
  clear-profiles  Delete all dedicated Edge and Chrome profiles

  Close the proxy browser before clearing profiles. Clearing removes saved sign-ins.

  -c, --config <path>  Config file (default: dataverse-dev.json)
  -p, --profile <name> Profile override for start or clear-profile
  -h, --help           Show help`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      config: { type: "string", short: "c" },
      profile: { type: "string", short: "p" },
    },
  });
  if (values.help || !positionals.length) {
    console.log(help);
    return;
  }

  const [command] = positionals;
  if (positionals.length !== 1 || !["init", "validate", "start", "clear-profile", "clear-profiles"].includes(command)) {
    throw new Error("Expected a single command. Run with --help for usage.");
  }
  if (values.profile !== undefined && command !== "start" && command !== "clear-profile") {
    throw new Error("--profile is available for start and clear-profile.");
  }
  const path = resolve(values.config ?? configName);
  if (command === "init") {
    await initConfig(path);
    console.log("Created " + path + ". Edit the environment and mapping before starting.");
    return;
  }

  if (command === "clear-profiles") {
    await clearBrowserProfiles(dirname(path));
    return;
  }

  const config = await loadConfig(path);
  if (values.profile !== undefined) config.profile = parseProfile(values.profile);
  if (command === "clear-profile") {
    await clearBrowserProfile(config.directory, config.browser, config.profile);
    return;
  }
  const issues = await checkFiles(config);
  if (command === "validate") {
    if (issues.length) throw new Error("Unreadable mappings:\n" + issues.join("\n"));
    console.log("Validated " + config.webResources.size + " mapping(s) for " + config.origin);
    return;
  }

  for (const issue of issues) console.warn("[startup] " + issue + " (will try again on request)");
  await startBrowser(config);
}

main().catch(error => {
  console.error("[error] " + errorMessage(error));
  process.exitCode = 1;
});

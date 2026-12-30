import { useEffect, useRef, useState } from "react";
import { validateConfig, type NormalizedConfig } from "@oliverflint/dataverse-dev-proxy/validation";
import WebResourcePicker from "./WebResourcePicker";
import ContentTypeField from "./ContentTypeField";
import JsonEditor from "./JsonEditor";

const runnerPackage = "@oliverflint/dataverse-dev-proxy";
const runnerVersion = "1.1.0";
const configName = "dataverse-dev.json";
const configFilePattern = /^[a-z0-9][a-z0-9_. -]*\.json$/iu;
const profileNamePattern = /^[a-z0-9][a-z0-9_-]{0,63}$/u;

type Mapping = Record<string, unknown> & { name?: string; file?: string; contentType?: string; enabled?: boolean };
type Config = Record<string, unknown> & {
  environment?: string;
  startUrl?: string;
  browser?: string;
  profile?: string;
  webResources: Mapping[];
};
type Project = { directory: string; fileName: string; original?: string; config: Config; dirty: boolean; raw?: string };

const projectPath = (directory: string, name: string) => directory.replace(/[\\/]+$/u, "") + "/" + name;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const textValue = (value: unknown) => typeof value === "string" ? value : "";
const configText = (config: Config) => JSON.stringify(config, null, 2) + "\n";

function parseConfigText(raw: string): Config {
  const config = JSON.parse(raw.replace(/^\uFEFF/u, ""));
  if (!config || typeof config !== "object" || Array.isArray(config) || !Array.isArray(config.webResources)
      || config.webResources.some((row: unknown) => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error("Expected a JSON configuration with a webResources array of mappings.");
  }
  return config;
}

// PPTB-only rules stay at their call sites: the config filename pattern is
// enforced by `openProject`/`execute`, on-disk consistency by `save`/`execute`,
// and the connection-origin match by the lookup picker. Everything else is
// delegated to the shared, browser-safe validator so the CLI and PPTB agree on
// MIME, profile, browser, duplicate-name, and `enabled` rules.
function validateDraft(config: Config): NormalizedConfig {
  return validateConfig(config);
}

/** Effective browser from the shared validator so its default is not duplicated. */
function effectiveBrowser(config: Config): string {
  try {
    return validateConfig(config).browser;
  } catch {
    return "";
  }
}

export default function App() {
  const api = window.toolboxAPI;
  const [project, setProject] = useState<Project>();
  const [configPicker, setConfigPicker] = useState<{ directory: string; create: boolean; files: string[] }>();
  const [selectedConfig, setSelectedConfig] = useState(configName);
  const [view, setView] = useState<"editor" | "json">("editor");
  const terminalId = useRef<string>();
  const [lookup, setLookup] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [strict, setStrict] = useState(false);
  const [profiles, setProfiles] = useState<{ directory: string; browser: string; names: string[] }>();
  const locked = useRef(false);
  const [status, setStatus] = useState({ text: "", error: false });
  const newMapping = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusNewMapping = useRef(false);

  const inform = (text: string, error = false) => setStatus({ text, error });
  const directory = project?.directory;
  let browser = project?.config.browser ?? "msedge";
  if (view === "json" && project?.raw !== undefined) {
    try {
      browser = effectiveBrowser(parseConfigText(project.raw));
    } catch {
      browser = "";
    }
  }
  const existingProfiles = profiles && profiles.directory === directory && profiles.browser === browser
    ? profiles.names : [];

  useEffect(() => {
    if (!api || !directory || busy || (browser !== "msedge" && browser !== "chrome")) return;
    let active = true;
    const folder = projectPath(directory, ".browser-profile/named");
    const prefix = browser + "-";
    void (async () => {
      const entries = await api.fileSystem.exists(folder) ? await api.fileSystem.readDirectory(folder) : [];
      const names = entries
        .filter(entry => entry.type === "directory" && entry.name.startsWith(prefix))
        .map(entry => entry.name.slice(prefix.length))
        .filter(name => profileNamePattern.test(name))
        .sort();
      if (active) setProfiles({ directory, browser, names });
    })().catch(() => {
      if (active) setProfiles(undefined);
    });
    return () => { active = false; };
  }, [api, directory, browser, busy]);

  useEffect(() => {
    if (!api) return;
    let active = true;
    let themeRequest = 0;
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const refreshTheme = () => {
      const request = ++themeRequest;
      void api.utils.getCurrentTheme().then(theme => {
        if (active && request === themeRequest) document.documentElement.dataset.theme = theme;
      }).catch(() => {});
    };
    const isSettingsUpdate = (event: unknown) => event === "settings:updated"
      || (typeof event === "object" && event !== null && "event" in event && event.event === "settings:updated");
    const onToolboxEvent = (event: unknown, payload: unknown) => {
      if (isSettingsUpdate(event) || isSettingsUpdate(payload)) refreshTheme();
    };
    const unsubscribe: unknown = api.events.on(onToolboxEvent);
    // Some Desktop versions do not forward global settings events to the tool.
    const refreshVisibleTheme = () => {
      if (!document.hidden) refreshTheme();
    };
    const themeTimer = window.setInterval(refreshVisibleTheme, 1000);
    window.addEventListener("focus", refreshVisibleTheme);
    document.addEventListener("visibilitychange", refreshVisibleTheme);
    systemTheme.addEventListener("change", refreshTheme);
    refreshTheme();
    return () => {
      active = false;
      if (typeof unsubscribe === "function") unsubscribe();
      else api.events.off(onToolboxEvent);
      window.clearInterval(themeTimer);
      window.removeEventListener("focus", refreshVisibleTheme);
      document.removeEventListener("visibilitychange", refreshVisibleTheme);
      systemTheme.removeEventListener("change", refreshTheme);
    };
  }, [api]);

  useEffect(() => {
    if (focusNewMapping.current) {
      newMapping.current?.focus();
      focusNewMapping.current = false;
    }
  }, [project]);

  async function perform(action: () => Promise<unknown>) {
    if (!api || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      inform(message(error), true);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function readText(path: string) {
    return await api.fileSystem.exists(path) ? api.fileSystem.readText(path) : undefined;
  }

  async function openProject(directory: string, fileName: string, create = false) {
    if (!configFilePattern.test(fileName)) {
      throw new Error("Use a .json filename starting with a letter or number. Other characters can be letters, numbers, spaces, dots, underscores, or hyphens.");
    }
    const original = await readText(projectPath(directory, fileName));
    if (original === undefined && !create) {
      throw new Error("Could not find " + fileName + ". Choose another config or create a new one.");
    }
    let config: Config = { environment: "", browser: "msedge", webResources: [] };
    let parseError: string | undefined;
    if (original !== undefined) {
      try {
        config = parseConfigText(original);
      } catch (error) {
        parseError = message(error);
      }
    }
    setProject({ directory, fileName, original, config, dirty: original === undefined, raw: original });
    setConfigPicker(undefined);
    setView(parseError ? "json" : "editor");
    inform(parseError ?? (create && original !== undefined ? "Opened the existing configuration." : ""), !!parseError);
  }

  function canSwitch() {
    return !project?.dirty || window.confirm("Discard unsaved changes and switch projects?");
  }

  async function chooseProject(create: boolean) {
    if (!canSwitch()) return;
    const directory = await api.fileSystem.selectPath({
      type: "folder", title: "Select a Dataverse project", defaultPath: project?.directory,
    });
    if (!directory) return;
    const entries = create ? [] : await api.fileSystem.readDirectory(directory);
    const files = entries
      .filter(entry => entry.type === "file" && configFilePattern.test(entry.name)
        && !/^(package(?:-lock)?|tsconfig(?:\..+)?|npm-shrinkwrap)\.json$/iu.test(entry.name))
      .map(entry => entry.name).sort();
    setSelectedConfig(create || files.includes(configName) ? configName : files[0] ?? "");
    setConfigPicker({ directory, create, files });
    inform("");
  }

  function edit(update: (config: Config) => Config) {
    setProject(current => current ? { ...current, config: update(current.config), dirty: true, raw: undefined } : current);
  }

  function showEditor(current: Project) {
    try {
      if (current.raw !== undefined) setProject({ ...current, config: parseConfigText(current.raw) });
      setView("editor");
      inform("");
    } catch (error) {
      inform(message(error), true);
    }
  }

  function editField(field: "environment" | "startUrl" | "browser" | "profile", value: string) {
    edit(config => {
      const next = { ...config };
      if (!value && (field === "startUrl" || field === "profile")) delete next[field];
      else next[field] = value;
      return next;
    });
  }

  function editMapping(index: number, field: "name" | "file" | "contentType", value: string) {
    edit(config => ({
      ...config,
      webResources: config.webResources.map((row, position) => {
        if (position !== index) return row;
        const next = { ...row };
        if (field === "contentType" && !value) delete next.contentType;
        else next[field] = value;
        return next;
      }),
    }));
  }

  // Disabling writes `enabled: false`; re-enabling removes the property so
  // minimal configs stay minimal. Unknown mapping fields are preserved.
  function toggleMapping(index: number, enabled: boolean) {
    edit(config => ({
      ...config,
      webResources: config.webResources.map((row, position) => {
        if (position !== index) return row;
        const next = { ...row };
        if (enabled) delete next.enabled;
        else next.enabled = false;
        return next;
      }),
    }));
  }

  async function pickFile(directory: string, index: number) {
    const picked = await api.fileSystem.selectPath({
      type: "file", title: "Select a local web resource", defaultPath: directory,
    });
    if (!picked) return;
    const base = projectPath(directory, "").replaceAll("\\", "/");
    const path = picked.replaceAll("\\", "/");
    editMapping(index, "file", path.toLowerCase().startsWith(base.toLowerCase())
      ? "./" + path.slice(base.length) : picked);
  }

  async function save(current: Project) {
    if (!current.dirty) return current;
    const config = current.raw === undefined ? current.config : parseConfigText(current.raw);
    validateDraft(config);
    const path = projectPath(current.directory, current.fileName);
    if (await readText(path) !== current.original) {
      if (window.confirm("The config changed on disk. Reload it and discard this draft?")) {
        await openProject(current.directory, current.fileName);
      }
      return;
    }
    const contents = current.raw ?? configText(config);
    await api.fileSystem.writeText(path, contents);
    const saved = { ...current, config, original: contents, dirty: false };
    setProject(saved);
    inform("Configuration saved.");
    return saved;
  }

  async function execute(current: Project, command: "validate" | "start", profile?: string, strictMode = false) {
    validateDraft(current.raw === undefined ? current.config : parseConfigText(current.raw));
    if (profile !== undefined && (command !== "start" || !profileNamePattern.test(profile))) {
      throw new Error("Invalid launch profile.");
    }
    const { directory, fileName, original } = current;
    if (!configFilePattern.test(fileName)) throw new Error("Invalid config filename.");
    if (await readText(projectPath(directory, fileName)) !== original) {
      throw new Error("The config changed on disk. Reopen the project before running the proxy.");
    }
    const manifest = await readText(projectPath(directory, "package.json"));
    const isProxyCheckout = manifest !== undefined
      && JSON.parse(manifest.replace(/^\uFEFF/u, ""))?.name === runnerPackage;
    if (isProxyCheckout && !(await api.fileSystem.exists(projectPath(directory, "pptb/package.json")))) {
      throw new Error("The proxy checkout needs its pptb folder to resolve the published runner.");
    }
    // Resolve npm packages outside the runner's own project while retaining the terminal cwd.
    const executable = "npx --yes --prefer-online " + (isProxyCheckout ? "--prefix ./pptb " : "")
      + "--package=" + runnerPackage + "@" + runnerVersion + " -- dataverse-dev-proxy";
    const previousTerminal = terminalId.current;
    if (previousTerminal && await api.terminal.get(previousTerminal)) await api.terminal.close(previousTerminal);
    terminalId.current = undefined;
    const terminal = await api.terminal.create({ name: "Dataverse Dev Proxy", cwd: directory });
    terminalId.current = terminal.id;
    await api.terminal.setVisibility(terminal.id, true);
    inform(command === "start"
      ? "Proxy command launched. Follow startup in the terminal. Close the browser to stop."
      : "Validating the saved configuration…");
    let result;
    try {
      result = await api.terminal.execute(terminal.id,
        executable + " " + command + ' --config "' + fileName + '"' + (profile ? " --profile " + profile : "")
          + (command === "start" && strictMode ? " --strict" : ""));
    } catch (error) {
      throw new Error("Terminal disconnected or rejected the command. Check whether the browser is still open before restarting. " + message(error));
    }
    if (result.exitCode !== 0) throw new Error(result.error || "Command failed. Check the terminal for details.");
    inform(command === "start" ? "Proxy command exited." : "Saved configuration passed validation.");
  }

  function start(current: Project, profile?: string) {
    return perform(async () => {
      const saved = await save(current);
      if (saved) await execute(saved, "start", profile, strict);
    });
  }


  return <main>
    <header>
      <div><h1>Dataverse Dev Proxy</h1><p id="project">{project
        ? projectPath(project.directory, project.fileName) : "Choose a trusted local project to begin."}</p></div>
      <div className="actions">
        <button disabled={!api || busy} onClick={() => void perform(() => chooseProject(false))}>Open project…</button>
        <button disabled={!api || busy} onClick={() => void perform(() => chooseProject(true))}>New config…</button>
      </div>
    </header>
    {configPicker && <section aria-labelledby="config-picker-title">
      <h2 id="config-picker-title">{configPicker.create ? "Name the config" : "Choose a mapping file"}</h2>
      <p>{configPicker.directory}</p>
      <form onSubmit={event => {
        event.preventDefault();
        void perform(() => openProject(configPicker.directory, selectedConfig, configPicker.create));
      }}>
        {configPicker.create
          ? <label>Filename<input value={selectedConfig} disabled={busy}
              onChange={event => setSelectedConfig(event.target.value)} /></label>
          : configPicker.files.length > 0
            ? <label>Mapping file<select disabled={busy} value={selectedConfig}
                onChange={event => setSelectedConfig(event.target.value)}>
                {configPicker.files.map(file => <option key={file}>{file}</option>)}
              </select></label>
            : <p>No supported JSON filenames in this folder. Use New config to create one.</p>}
        <div className="actions config-picker-actions">
          <button type="button" disabled={busy} onClick={() => setConfigPicker(undefined)}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || !selectedConfig}>
            {configPicker.create ? "Continue" : "Open config"}
          </button>
        </div>
      </form>
    </section>}
    {project && !configPicker && <form onSubmit={event => event.preventDefault()}>
      <nav className="editor-tabs" aria-label="Configuration views">
        <button type="button" aria-pressed={view === "editor"} disabled={busy}
          onClick={() => showEditor(project)}>Mapping editor</button>
        <button type="button" aria-pressed={view === "json"} disabled={busy}
          onClick={() => setView("json")}>Raw JSON</button>
      </nav>
      {view === "json" ? <section>
        <h2>Configuration JSON</h2>
        <JsonEditor disabled={busy}
          value={project.raw ?? configText(project.config)}
          onChange={raw => setProject(current => current ? { ...current, raw, dirty: true } : current)} />
      </section> : <>
      <section aria-labelledby="target">
        <div className="section-head"><h2 id="target">Browser target</h2>
          <button type="button" disabled={busy} onClick={() => void perform(async () => {
            const connection = await api.connections.getActiveConnection();
            if (!connection) throw new Error("Select a PPTB connection first.");
            editField("environment", new URL(connection.url).origin);
          })}>Use PPTB connection</button>
        </div>
        <div className="fields">
          <label>Environment origin<input type="url" required disabled={busy} value={textValue(project.config.environment)}
            placeholder="https://yourorg.crm.dynamics.com" onChange={e => editField("environment", e.target.value)} /></label>
          <label>App URL <span>Optional</span><input type="url" disabled={busy} value={textValue(project.config.startUrl)}
            onChange={e => editField("startUrl", e.target.value)} /></label>
          <label>Browser<select disabled={busy} value={project.config.browser ?? "msedge"}
            onChange={e => editField("browser", e.target.value)}>
            <option value="msedge">Microsoft Edge</option><option value="chrome">Google Chrome</option>
          </select></label>
          <label>Profile <span>Optional</span><input disabled={busy} value={textValue(project.config.profile)}
            placeholder="Default profile" onChange={e => editField("profile", e.target.value)} /></label>
        </div>
      </section>
      <section aria-labelledby="mappings">
        <div className="section-head"><h2 id="mappings">Web resource mappings</h2>
          <button type="button" ref={addButton} disabled={busy} onClick={() => {
            focusNewMapping.current = true;
            edit(config => ({ ...config, webResources: [...config.webResources, { name: "", file: "" }] }));
          }}>Add mapping</button>
        </div>
        {!project.config.webResources.length && <p>Add a mapping between a logical resource name and a local file.</p>}
        {project.config.webResources.length > 0 && <fieldset className="mapping-fields" disabled={busy}>
          <div className="mapping-scroll" role="region" aria-label="Scrollable web resource mappings" tabIndex={0}>
            <table className="mapping-table" aria-labelledby="mappings">
              <colgroup><col className="enabled-column" /><col /><col /><col className="type-column" /><col className="actions-column" /></colgroup>
              <thead><tr>
                <th scope="col">Enabled</th><th scope="col">Logical name</th><th scope="col">Local file</th>
                <th scope="col">Content type</th><th scope="col">Actions</th>
              </tr></thead>
              <tbody>{project.config.webResources.map((row, index, mappings) => <tr key={index}>
                <td><input type="checkbox" checked={row.enabled !== false}
                  aria-label={row.name ? "Enabled " + row.name : "Enabled mapping " + (index + 1)}
                  onChange={e => toggleMapping(index, e.target.checked)} /></td>
                <td><div className="file"><input required aria-label="Logical name" value={textValue(row.name)}
                  ref={index === mappings.length - 1 ? newMapping : undefined}
                  placeholder="new_/account.js" onChange={e => editMapping(index, "name", e.target.value)} />
                  <button type="button" disabled={!window.dataverseAPI} onClick={() => setLookup(index)}>Look up…</button></div></td>
                <td><div className="file"><input required aria-label="Local file" value={textValue(row.file)}
                  placeholder="./dist/account.js" onChange={e => editMapping(index, "file", e.target.value)} />
                  <button type="button" onClick={() => void perform(() => pickFile(project.directory, index))}>Browse…</button></div></td>
                <td><ContentTypeField value={textValue(row.contentType)}
                  onChange={value => editMapping(index, "contentType", value)} /></td>
                <td><button type="button" onClick={() => {
                  edit(config => ({ ...config, webResources: config.webResources.filter((_, position) => position !== index) }));
                  addButton.current?.focus();
                }}>Remove</button></td>
              </tr>)}</tbody>
            </table>
          </div>
        </fieldset>}
      </section>
      </>}
      <footer className="actions">
        <button type="button" disabled={busy || !project.dirty} onClick={() => void perform(() => save(project))}>Save</button>
        <button type="button" disabled={busy || project.dirty || project.original === undefined}
          onClick={() => void perform(() => execute(project, "validate"))}>Validate saved config</button>
        <label className="strict-toggle" title="Strict mode fails the request locally instead of falling back upstream.">
          <input type="checkbox" checked={strict} disabled={busy} onChange={e => setStrict(e.target.checked)} />
          Strict mode
          <span className="hint">Launch only · fails the request locally instead of falling back upstream</span>
        </label>
        <div className="start-control">
          <button type="button" className="primary" disabled={busy}
            onClick={() => void start(project)}>{project.dirty ? "Save and start" : "Start proxy"}</button>
          {!busy && existingProfiles.length > 0 && <details className="start-profiles">
            <summary aria-label="Start with an existing profile" title="Start with an existing profile">▾</summary>
            <div className="profile-options">
              {existingProfiles.map(profile => <button type="button" key={profile}
                onClick={() => void start(project, profile)}>{profile}</button>)}
            </div>
          </details>}
        </div>
      </footer>
    </form>}
    {project && lookup !== undefined && <WebResourcePicker environment={project.config.environment}
      onClose={() => setLookup(undefined)}
      onSelect={name => {
        editMapping(lookup, "name", name);
        setLookup(undefined);
      }} />}
    <p id="status" role="status" aria-live="polite" data-error={status.error}>
      {api ? status.text : "Open this tool in Power Platform ToolBox Desktop."}
    </p>
  </main>;
}

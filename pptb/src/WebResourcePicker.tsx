import { useEffect, useRef, useState } from "react";

const limit = 25;
const xmlEntities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const escapeXml = (value: string) => value.replace(/[&<>"']/gu, char => xmlEntities[char]);
const escapeLike = (value: string) => value.replace(/[%_\[\]]/gu, char => "[" + char + "]");

export default function WebResourcePicker({ environment, onSelect, onClose }: {
  environment?: string;
  onSelect: (name: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const searching = useRef(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ name: string; displayName?: string }[]>([]);
  const [status, setStatus] = useState("Search by logical name or display name.");
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [matchedQuery, setMatchedQuery] = useState("");
  const [hasNext, setHasNext] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function search(pageNumber: number) {
    const term = query.trim();
    if (searching.current) return;
    searching.current = true;
    setBusy(true);
    setResults([]);
    setStatus("Searching Dataverse…");
    try {
      const connection = await window.toolboxAPI.connections.getActiveConnection();
      if (!connection) throw new Error("Select a PPTB connection first.");
      if (!environment || new URL(connection.url).origin !== new URL(environment).origin) {
        throw new Error("Select the PPTB connection for this project’s environment.");
      }
      const filters = term.split(/\s+/u).filter(Boolean).map(word => {
        const value = escapeXml("%" + escapeLike(word) + "%");
        return `<filter type="or">
          <condition attribute="name" operator="like" value="${value}" />
          <condition attribute="displayname" operator="like" value="${value}" />
        </filter>`;
      }).join("");
      const { value: records } = await window.dataverseAPI.retrieveMultiple(
        `<fetch count="${limit}" page="${pageNumber}">
          <entity name="webresource">
            <attribute name="name" />
            <attribute name="displayname" />
            <order attribute="name" />
            <order attribute="webresourceid" />
            ${filters ? `<filter type="and">${filters}</filter>` : ""}
          </entity>
        </fetch>`,
      );
      const matches = new Map<string, { name: string; displayName?: string }>();
      for (const record of records.slice(0, limit)) {
        if (typeof record.name === "string" && record.name) {
          matches.set(record.name, {
            name: record.name,
            displayName: typeof record.displayname === "string" ? record.displayname : undefined,
          });
        }
      }
      setResults([...matches.values()]);
      setPage(pageNumber);
      setMatchedQuery(term);
      setHasNext(records.length === limit);
      setStatus(matches.size ? "Page " + pageNumber : pageNumber > 1 ? "No more results." : "No web resources found.");
    } catch (error) {
      setHasNext(false);
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      searching.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="resource-picker-title" onCancel={event => {
    event.preventDefault();
    onClose();
  }}>
    <div className="section-head">
      <h2 id="resource-picker-title">Find a web resource</h2>
      <button type="button" onClick={onClose}>Close</button>
    </div>
    <form className="resource-search" onSubmit={event => { event.preventDefault(); void search(1); }}>
      <label>Search<input autoFocus type="search" value={query} maxLength={256} disabled={busy}
        onChange={event => setQuery(event.target.value)} /></label>
      <button disabled={busy}>{query.trim() ? "Search" : "Browse all"}</button>
    </form>
    <p role="status">{status}</p>
    {results.length > 0 && <ul className="resource-results">{results.map(resource => <li key={resource.name}>
      <button type="button" onClick={() => onSelect(resource.name)}>
        <code>{resource.name}</code>
        {resource.displayName && resource.displayName !== resource.name && <span>{resource.displayName}</span>}
      </button>
    </li>)}</ul>}
    {(page > 1 || hasNext) && <div className="actions">
      <button type="button" disabled={busy || page < 2 || query.trim() !== matchedQuery}
        onClick={() => void search(page - 1)}>Previous</button>
      <button type="button" disabled={busy || !hasNext || query.trim() !== matchedQuery}
        onClick={() => void search(page + 1)}>Next</button>
    </div>}
  </dialog>;
}

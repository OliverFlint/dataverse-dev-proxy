// Session diagnostics for the proxy.
//
// A small, dependency-free abstraction that owns all request counters so the
// routing code stays free of scattered state. It records coarse diagnostic
// events only: never raw URLs, query strings, headers, bodies, cookies, or
// authentication data. It is browser-safe and unit-testable without a live
// browser.
//
// Events are a discriminated union so later features (for example richer
// reporting) can extend the event set without an external logging dependency.

export type DiagnosticEventType = "local" | "upstream" | "strict-failure";

export interface DiagnosticEvent {
  /** How an intercepted request for an enabled mapping was handled. */
  type: DiagnosticEventType;
  /** Lowercase logical web resource name. Never a URL or filesystem path. */
  resource: string;
}

export interface DiagnosticsSummary {
  /** Number of enabled mappings at session start. */
  enabled: number;
  /** Number of distinct enabled mappings that were requested. */
  requested: number;
  /** Successful local responses served from disk. */
  local: number;
  /** Requests that fell back upstream to Dataverse. */
  upstream: number;
  /** Strict-mode failures (local 503 responses). */
  strictFailures: number;
  /** Enabled mappings that were never requested, sorted. */
  unused: string[];
}

export class Diagnostics {
  readonly #enabled: Set<string>;
  readonly #requested = new Set<string>();
  readonly #counts: Record<DiagnosticEventType, number> = { local: 0, upstream: 0, "strict-failure": 0 };

  /** Seeds the session with the enabled mapping keys. */
  constructor(enabledKeys: Iterable<string>) {
    this.#enabled = new Set(enabledKeys);
  }

  /**
   * Records a diagnostic event. Events for mappings that are not enabled (for
   * example a disabled mapping) are ignored, so disabled mappings never appear
   * in unused reporting or counts.
   */
  record(event: DiagnosticEvent): void {
    if (!this.#enabled.has(event.resource)) return;
    this.#requested.add(event.resource);
    this.#counts[event.type] += 1;
  }

  summary(): DiagnosticsSummary {
    return {
      enabled: this.#enabled.size,
      requested: this.#requested.size,
      local: this.#counts.local,
      upstream: this.#counts.upstream,
      strictFailures: this.#counts["strict-failure"],
      unused: [...this.#enabled].filter(key => !this.#requested.has(key)).sort(),
    };
  }
}

/**
 * Returns an idempotent emitter that logs exactly one session summary. Used by
 * the browser session so normal close and graceful signals share a single
 * emission point.
 */
export function onceSummary(diagnostics: Diagnostics, log: Pick<Console, "info">): () => void {
  let emitted = false;
  return () => {
    if (emitted) return;
    emitted = true;
    log.info(formatSummary(diagnostics.summary()));
  };
}

export function formatSummary(summary: DiagnosticsSummary): string {
  const lines = [
    "Session summary",
    "",
    "  Enabled mappings:       " + summary.enabled,
    "  Local responses:        " + summary.local,
    "  Upstream fallbacks:     " + summary.upstream,
    "  Failed local responses: " + summary.strictFailures,
    "  Unused mappings:        " + summary.unused.length,
  ];
  if (summary.unused.length) {
    lines.push("", "Unused mappings:", ...summary.unused.map(name => "  " + name));
  }
  return lines.join("\n");
}

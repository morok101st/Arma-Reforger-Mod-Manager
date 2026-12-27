import React from "react";
import { CheckCircle2, TriangleAlert } from "lucide-react";

import type { createApiClient } from "../lib/api";
import { checkImport, parseModsetImport, trackedDependencies, unknownVersions, type ImportCheck, type ImportEntry } from "../lib/modsetImport";
import type { Modset } from "../types";
import { Dialog, WizardContent } from "./common";

type Row = { modId: string; name: string; version: string | null; source: "database" | "workshop" | null; dependency: boolean; warning?: string };

type Result =
  | { state: "idle" }
  | { state: "checking"; done: number; total: number }
  | { state: "invalid"; errors: string[] }
  | { state: "failed"; message: string }
  | { state: "valid"; entries: ImportEntry[]; rows: Row[] };

const STEPS = ["Name and list", "Check and import"];

export function ImportModsetDialog({ api, onImport, onImported, onClose }: {
  api: ReturnType<typeof createApiClient>;
  onImport: (name: string, entries: ImportEntry[]) => Promise<Modset>;
  onImported: (modset: Modset) => void;
  onClose: () => void;
}) {
  const nameRef = React.useRef<HTMLInputElement>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const shownStep = React.useRef(0);
  const run = React.useRef(0);
  const [step, setStep] = React.useState(0);
  const [name, setName] = React.useState("");
  const [text, setText] = React.useState("");
  const [result, setResult] = React.useState<Result>({ state: "idle" });
  const [error, setError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [takenName, setTakenName] = React.useState<string | null>(null);
  const nameTaken = takenName !== null && takenName === name.trim();
  React.useEffect(() => {
    const wanted = name.trim();
    if (!wanted) return;
    let current = true;
    const timer = window.setTimeout(() => {
      // A failed check stays silent; the import itself still refuses a taken name.
      api.isModsetNameAvailable(wanted).then(available => { if (current && !available) setTakenName(wanted); }).catch(() => null);
    }, 350);
    return () => { current = false; window.clearTimeout(timer); };
  }, [api, name]);
  // The button that changed the step is gone, so focus moves to the new content.
  React.useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    (step === 0 ? nameRef.current : headingRef.current)?.focus({ preventScroll: true });
  }, [step]);
  // Closing the dialog stops the remaining batches.
  React.useEffect(() => () => { run.current++; }, []);

  async function validate() {
    const current = ++run.current;
    const cancelled = () => current !== run.current;
    setError(null);
    setStep(1);
    const parsed = parseModsetImport(text);
    if ("errors" in parsed) { setResult({ state: "invalid", errors: parsed.errors }); return; }
    setResult({ state: "checking", done: 0, total: parsed.entries.length });
    try {
      const checks = await checkImport(parsed.entries, ids => api.validateModsetImport(ids),
        (done, total) => { if (!cancelled()) setResult({ state: "checking", done, total }); }, cancelled);
      if (!cancelled()) setResult(summarize(parsed.entries, checks));
    } catch (failure) {
      if (!cancelled()) setResult({ state: "failed", message: failure instanceof Error ? failure.message : "Could not validate the list. Try again." });
    }
  }

  function back() {
    run.current++;
    setResult({ state: "idle" });
    setError(null);
    setStep(0);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (step === 0) {
      if (name.trim() && text.trim() && !nameTaken) await validate();
      return;
    }
    if (result.state === "invalid" || result.state === "failed") { await validate(); return; }
    if (result.state !== "valid" || nameTaken || importing) return;
    setError(null);
    setImporting(true);
    try {
      const created = await onImport(name.trim(), result.entries);
      onImported(created);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not import the modset. Try again.");
      setImporting(false);
    }
  }

  const retry = result.state === "invalid" || result.state === "failed";

  return <Dialog title="Import modset" initialFocusRef={nameRef} onClose={onClose}>
    <form className="dialog-form import-wizard" onSubmit={submit}>
      <ol className="sync-wizard-steps" aria-label="Import progress">{STEPS.map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined}>{label}</li>)}</ol>
      <WizardContent step={step}>
        <h3 ref={headingRef} tabIndex={-1}>{STEPS[step]}</h3>
        {step === 0 && <>
          <div className="field-with-hint">
            <label>Name<input ref={nameRef} maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="Server A"
              aria-invalid={nameTaken} aria-describedby="import-name-hint" /></label>
            <small className={nameTaken ? "field-problem" : "muted"} id="import-name-hint" aria-live="polite">{nameTaken ? "A modset with this name already exists." : "Must be a new name."}</small>
          </div>
          <div className="field-with-hint">
            <label>Modset JSON
              <textarea className="import-editor" value={text} spellCheck={false} wrap="off"
                placeholder={'[\n  {\n    "modId": "…",\n    "name": "…",\n    "version": "1.0.0"\n  }\n]'}
                aria-describedby="import-json-hint" onChange={event => setText(event.target.value)} />
            </label>
            <small className="muted" id="import-json-hint">Paste the content of an exported modset. Mods without a version stay at “No installed version”.</small>
          </div>
        </>}
        {step === 1 && <>
          {nameTaken && <p className="error-box" role="alert">A modset named “{name.trim()}” already exists. Go back and change the name.</p>}
          {error && <p className="error-box" role="alert" ref={node => node?.scrollIntoView({ block: "nearest" })}>{error}</p>}
          <div className="import-result" role="status">
            {result.state === "checking" && <>
              <p>Checking {result.done} of {result.total} mods…</p>
              <progress max={result.total} value={result.done} aria-label="Validation progress" />
            </>}
            {result.state === "failed" && <p><TriangleAlert className="status-icon warn" size={18} /> {result.message}</p>}
            {result.state === "invalid" && <>
              <p><TriangleAlert className="status-icon warn" size={18} /> {result.errors.length === 1 ? "1 problem" : `${result.errors.length} problems`} found.</p>
              <ul>{result.errors.map(message => <li key={message}>{message}</li>)}</ul>
            </>}
            {result.state === "valid" && <ImportSummary entries={result.entries} rows={result.rows} />}
          </div>
          {result.state === "valid" && <ImportRows rows={result.rows} />}
        </>}
      </WizardContent>
      <div className="dialog-actions">
        <button className="secondary-button compact" type="button" onClick={onClose}>Cancel</button>
        {step === 1 && <button className="secondary-button compact" type="button" disabled={importing} onClick={back}>Back</button>}
        {/* A double click on Validate must not reach Import. */}
        <button className="primary-button compact" onClick={event => { if (event.detail > 1) event.preventDefault(); }}
          disabled={step === 0 ? !name.trim() || !text.trim() || nameTaken : !retry && (result.state !== "valid" || nameTaken || importing)}>
          {step === 0 ? "Validate" : retry ? "Validate again" : importing ? "Importing…" : "Import"}
        </button>
      </div>
    </form>
  </Dialog>;
}

function ImportSummary({ entries, rows }: { entries: ImportEntry[]; rows: Row[] }) {
  const dependencies = rows.filter(row => row.dependency).length;
  const warnings = rows.filter(row => row.warning).length;
  const database = rows.filter(row => row.source === "database").length;
  const workshop = rows.filter(row => row.source === "workshop").length;
  return <>
    <p><CheckCircle2 className="status-icon ok" size={18} /> {describe(entries)}</p>
    {dependencies > 0 && <p className="muted">{dependencies === 1 ? "1 further dependency is" : `${dependencies} further dependencies are`} tracked without a version.</p>}
    <p className="muted">{database} already in a modset, {workshop} new from the Workshop.</p>
    {warnings > 0 && <p><TriangleAlert className="status-icon warn" size={18} /> {warnings === 1 ? "1 warning" : `${warnings} warnings`}, listed first. You can still import.</p>}
  </>;
}

function ImportRows({ rows }: { rows: Row[] }) {
  const sorted = [...rows].sort((a, b) => Number(Boolean(b.warning)) - Number(Boolean(a.warning)));
  return <ul className="import-rows" aria-label="Checked mods">{sorted.map(row => <li key={row.modId}>
    <div>
      <strong>{row.name}</strong>
      <span className="muted">{row.dependency ? "Dependency · " : ""}{row.version ? `Version ${row.version}` : "No installed version"}</span>
      {row.warning && <span className="import-warning"><TriangleAlert className="status-icon warn" size={14} /> {row.warning}</span>}
    </div>
    {row.source && <span className="resource-info-badge">{row.source === "database" ? "Database" : "Workshop"}</span>}
  </li>)}</ul>;
}

function summarize(entries: ImportEntry[], checks: Map<string, ImportCheck>): Result {
  const errors = entries.flatMap(entry => {
    const status = checks.get(entry.modId)?.status;
    if (status === "ok") return [];
    const label = entry.name ? `${entry.name} (${entry.modId})` : entry.modId;
    return [status === "unavailable" ? `${label}: the Workshop did not answer. Validate again.` : `${label}: not found in the Workshop.`];
  });
  if (errors.length) return { state: "invalid", errors };
  const rows: Row[] = entries.map(entry => {
    const check = checks.get(entry.modId);
    return {
      modId: entry.modId, name: check?.name ?? entry.modId, version: entry.version, source: check?.source ?? null, dependency: false,
      warning: unknownVersions([entry], checks).length ? "This version is not listed in the Workshop." : undefined,
    };
  });
  for (const modId of trackedDependencies(entries, checks)) {
    const check = checks.get(modId);
    const ok = check?.status === "ok";
    rows.push({
      modId, name: check?.name ?? modId, version: null, source: ok ? check.source : null, dependency: true,
      warning: ok ? undefined : "Could not be checked. It will be retried later.",
    });
  }
  return { state: "valid", entries, rows };
}

function describe(entries: ImportEntry[]) {
  const without = entries.filter(entry => !entry.version).length;
  const total = entries.length === 1 ? "1 mod ready" : `${entries.length} mods ready`;
  return without ? `${total}: ${entries.length - without} with a version, ${without} without.` : `${total}, all with a version.`;
}

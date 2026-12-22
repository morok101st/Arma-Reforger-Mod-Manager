import React from "react";
import type { ModVersionSelection } from "../lib/api";
import type { Mod } from "../types";
import { Dialog } from "./common";

type Candidate = ModVersionSelection & { name: string };

export function versionUpdateCandidates(mods: Mod[]): Candidate[] {
  return mods.flatMap(mod => mod.status === "UPDATE_AVAILABLE" && !mod.parent_modset_id
    && mod.current_version && mod.latest_version
    ? [{ id: mod.id, name: mod.name || mod.id, current_version: mod.current_version, latest_version: mod.latest_version }]
    : []).sort((left, right) => left.name.localeCompare(right.name));
}

export function ReviewUpdatesDialog({ modsetName, parentName, inheritedCount, childCount, initialCandidates, onClose, onApply, onReload }: {
  modsetName: string;
  parentName?: string | null;
  inheritedCount: number;
  childCount: number;
  initialCandidates: Candidate[];
  onClose: () => void;
  onApply: (selection: ModVersionSelection[]) => Promise<{ updated: number } | null>;
  onReload: () => Promise<Mod[]>;
}) {
  const [candidates, setCandidates] = React.useState(initialCandidates);
  const [selected, setSelected] = React.useState(() => new Set(initialCandidates.map(mod => mod.id)));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!selected.size || busy) return;
    setBusy(true);
    setError(null);
    try {
      const selection = candidates.filter(mod => selected.has(mod.id))
        .map(({ id, current_version, latest_version }) => ({ id, current_version, latest_version }));
      if (await onApply(selection)) {
        onClose();
        return;
      }
      setSelected(new Set());
      const updatedCandidates = versionUpdateCandidates(await onReload());
      setCandidates(updatedCandidates);
      setError("The available updates changed. Review the refreshed list and select the mods to update.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update mod versions.");
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Review updates" onClose={() => { if (!busy) onClose(); }}>
    <form className="dialog-form review-updates-form" onSubmit={submit}>
      <p className="muted">{modsetName}</p>
      {childCount > 0 && <p className="muted">This is a parent modset. New versions also apply to {childCount} {childCount === 1 ? "child modset" : "child modsets"}.</p>}
      {inheritedCount > 0 && <p className="muted">{inheritedCount} inherited {inheritedCount === 1 ? "update is" : "updates are"} managed in {parentName ?? "the parent modset"}.</p>}
      {candidates.length > 0 ? <>
        <button className="secondary-button compact" type="button" disabled={busy}
          onClick={() => setSelected(selected.size === candidates.length ? new Set() : new Set(candidates.map(mod => mod.id)))}>
          {selected.size === candidates.length ? "Deselect all" : "Select all"}
        </button>
        <div className="review-updates-list" role="group" aria-label="Available mod updates">
          {candidates.map(mod => <label key={mod.id} className="checkbox-row review-updates-row">
            <input type="checkbox" checked={selected.has(mod.id)} disabled={busy} onChange={event => {
              const next = new Set(selected);
              if (event.target.checked) next.add(mod.id);
              else next.delete(mod.id);
              setSelected(next);
            }} />
            <strong>{mod.name}</strong>
            <span className="muted">{mod.current_version} → {mod.latest_version}</span>
          </label>)}
        </div>
      </> : <p>No updates available for this modset.</p>}
      {error && <p className="error-box" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="secondary-button compact" type="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="primary-button compact" disabled={busy || !selected.size}>
          {busy ? "Updating…" : `Update ${selected.size} ${selected.size === 1 ? "mod" : "mods"}`}
        </button>
      </div>
    </form>
  </Dialog>;
}

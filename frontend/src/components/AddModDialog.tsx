import React from "react";
import type { LoadState } from "../hooks/useLoadState";
import { ResourceStatus } from "./ResourceStatus";

import type { Modset } from "../types";
import { CustomSelect, Dialog } from "./common";

// A pasted Workshop address stands for the ID in it.
function workshopId(value: string) {
  return value.match(/\/workshop\/([0-9A-Fa-f]{16})/)?.[1] ?? value;
}

export function AddModDialog({
  modsetsLoad,
  loading,
  modsets,
  activeModsetId,
  onClose,
  onSubmit,
}: {
  modsetsLoad: LoadState;
  loading: boolean;
  modsets: Modset[];
  activeModsetId: number | null;
  onClose: () => void;
  onSubmit: (modId: string, modsetId: number) => Promise<void>;
}) {
  const [error, setError] = React.useState<string | null>(null);
  const [modId, setModId] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [targetModsetId, setTargetModsetId] = React.useState<number>(() =>
    modsets.some(modset => modset.id === activeModsetId) ? activeModsetId! : modsets[0]?.id ?? 0);

  React.useEffect(() => {
    setTargetModsetId(current => modsets.some(modset => modset.id === current) ? current
      : modsets.some(modset => modset.id === activeModsetId) ? activeModsetId! : modsets[0]?.id ?? 0);
  }, [activeModsetId, modsets]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!modsetsLoad.loaded || modsetsLoad.error || !modsets.some(modset => modset.id === targetModsetId)) return;
    setError(null);
    setAdding(true);
    try {
      await onSubmit(modId, targetModsetId);
      setModId("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not add mod. Check the Workshop ID and try again.");
    } finally {
      setAdding(false);
    }
  }

  const workshopIdRef = React.useRef<HTMLInputElement>(null);

  return (
    <Dialog title="Add mod" onClose={onClose} initialFocusRef={workshopIdRef}>
      <form className="dialog-form" onSubmit={handleSubmit}>
        <ResourceStatus state={modsetsLoad} label="target modsets" />
        <label>
          Workshop ID
          <input ref={workshopIdRef} disabled={loading} value={modId} onChange={(event) => setModId(workshopId(event.target.value))} placeholder="Insert ModId or Workshop URL" />
        </label>
        <label>
          Modset
          <CustomSelect<number>
            value={targetModsetId}
            options={modsets.map((modset) => ({ value: modset.id, label: modset.name }))}
            onChange={setTargetModsetId}
            disabled={loading || !modsetsLoad.loaded || Boolean(modsetsLoad.error) || modsets.length === 0}
            ariaLabel="Target modset"
          />
        </label>
        {Boolean(modsets.find(set => set.id === targetModsetId)?.child_modsets_count) && <p className="muted">This is a parent modset. The mod is also added to its child modsets with no installed version, replacing their own version of it until you set one here.</p>}
        {error && <p className="error-box" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button compact" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-button compact" disabled={loading || !modsetsLoad.loaded || Boolean(modsetsLoad.error) || !modId.trim() || !targetModsetId}>
            {adding ? "Adding…" : "Add"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

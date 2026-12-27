import { useRowFeedback } from "../hooks/useRowFeedback";
import type { LoadState } from "../hooks/useLoadState";
import { ResourceStatus } from "./ResourceStatus";
import type { GroupPermission } from "../types";
import React from "react";
import { Copy, Download, Layers3, Pencil, Plus, Trash2, TriangleAlert, Upload } from "lucide-react";

import type { GroupSummary, Modset } from "../types";
import type { createApiClient } from "../lib/api";
import { ParentOrderFields } from "./ParentOrderFields";
import { ModsetEditDialog } from "./ModsetEditDialog";
import { ImportModsetDialog } from "./ImportModsetDialog";
import type { ImportEntry } from "../lib/modsetImport";
import { DialogPresence, CustomSelect, Dialog, RowActions } from "./common";

export function ModsetManagement({
  loadState,
  groupsLoad,
  api,
  groups,
  onAccessChanged,
  modsets,
  activeModsetId,
  loading,
  error,
  createModset,
  updateModset,
  duplicateModset,
  importModset,
  deleteModset,
  activateModset,
  exportModset,
}: {
  loadState: LoadState;
  groupsLoad: LoadState;
  api: ReturnType<typeof createApiClient>;
  groups: GroupSummary[];
  onAccessChanged: () => Promise<unknown>;
  modsets: Modset[];
  activeModsetId: number | null;
  loading: boolean;
  error: string | null;
  createModset: (name: string, parentModsetId?: number | null, orderMode?: "parent" | "independent") => Promise<Modset>;
  updateModset: (modsetId: number, name: string, permissions?: GroupPermission[], parentModsetId?: number | null, confirmParentConflicts?: boolean, orderMode?: "parent" | "independent", confirmOrderChange?: boolean) => Promise<void>;
  duplicateModset: (modsetId: number) => Promise<Modset>;
  importModset: (name: string, entries: ImportEntry[]) => Promise<Modset>;
  deleteModset: (modsetId: number) => Promise<void>;
  activateModset: (modsetId: number) => Promise<void>;
  exportModset: (modsetId: number, modsetName: string) => Promise<void>;
}) {
  const createNameRef = React.useRef<HTMLInputElement>(null);
  const [search, setSearch] = React.useState("");
  const { notice, reveal, rowProps } = useRowFeedback();

  const [showImportDialog, setShowImportDialog] = React.useState(false);

  async function handleDuplicate(id: number) {
    const copy = await duplicateModset(id);
    if (!matches(copy)) setSearch("");
    reveal(copy.id, "Modset duplicated.");
  }

  const [createError, setCreateError] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [newName, setNewName] = React.useState("");
  const [parentId, setParentId] = React.useState("");
  const [orderMode, setOrderMode] = React.useState<"parent" | "independent">("parent");
  const [showCreateDialog, setShowCreateDialog] = React.useState(false);
  const [editModsetId, setEditModsetId] = React.useState<number | null>(null);
  const [deleteModsetId, setDeleteModsetId] = React.useState<number | null>(null);

  const editModset = modsets.find((modset) => modset.id === editModsetId) ?? null;
  const deleteModsetTarget = modsets.find((modset) => modset.id === deleteModsetId) ?? null;

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setCreateError(null);
    try {
      const created = await createModset(name, parentId ? Number(parentId) : null, orderMode);
      closeCreateDialog();
      if (!matches(created)) setSearch("");
      reveal(created.id, "Modset created.");
    }
    catch (error) { setCreateError(error instanceof Error ? error.message : "Could not create modset. Try again."); }
  }

  function openEditDialog(modset: Modset) {
    setEditModsetId(modset.id);
  }

  function openCreateDialog() {
    setParentId("");
    setOrderMode("parent");
    setNewName("");
    setCreateError(null);
    setShowCreateDialog(true);
  }

  function closeCreateDialog() {
    setShowCreateDialog(false);
    setNewName("");
  }

  function closeEditDialog() {
    setEditModsetId(null);
  }

  function matches(modset: Modset) {
    const query = search.trim().toLocaleLowerCase();
    return !query || `${modset.name} ${modset.owner_username ?? ""}`.toLocaleLowerCase().includes(query);
  }

  const visibleModsets = modsets.filter(matches);

  return (
    <>
      <header className="modsets-heading">
        <div><h1 className="view-title">Modsets</h1><p className="muted">Open a workspace, export your server configuration or manage group access.</p></div>
        <div className="modsets-heading-actions">
          <button className="secondary-button compact" onClick={() => setShowImportDialog(true)} disabled={loading || !loadState.loaded || Boolean(loadState.error)} type="button"><Upload size={18} /> Import modset</button>
          <button className="primary-button compact" onClick={openCreateDialog} disabled={loading || !loadState.loaded || Boolean(loadState.error)} type="button"><Plus size={18} /> Create modset</button>
        </div>
      </header>
      {error && <p className="error-box" role="alert">{error}</p>}
      <ResourceStatus state={loadState} label="modsets" />
      {loadState.loaded && !loadState.error && <>
      <div className="modsets-filters modsets-directory-filters">
        <label>Search modsets<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or owner" /></label>
        <span className="muted" role="status">{notice?.message ?? `${visibleModsets.length} of ${modsets.length} modsets`}</span>
      </div>
      {modsets.length === 0 ? <div className="modsets-empty"><Layers3 size={28} /><h2 className="section-title">No accessible modsets</h2><p className="muted">Create a modset or ask its owner for group access.</p></div> : <table className="modsets-table modsets-directory" aria-label="Modsets">
        <thead><tr><th scope="col">Modset</th><th scope="col">Owner</th><th scope="col">Access</th><th scope="col">Mods</th><th scope="col">Actions</th></tr></thead>
        <tbody>{visibleModsets.map(modset => <tr key={modset.id}
          {...rowProps(modset.id)}
          className={modset.id === activeModsetId ? "current" : undefined}>
          <td className="modset-name-cell"><div className="modset-row-header"><button className="modset-open" type="button" disabled={loading} onClick={() => activateModset(modset.id).catch(() => null)} aria-label={`Open modset ${modset.name}`}>{modset.name}</button>
            <div className="modset-badges">
              {modset.id === activeModsetId && <span className="resource-status-badge active">Active</span>}
              {modset.parent_modset_id && <span className="resource-info-badge">Parent: {modset.parent_modset_name ?? "Access required"}</span>}
              {Boolean(modset.child_modsets_count) && <span className="resource-info-badge">Parent of {modset.child_modsets_count} {modset.child_modsets_count === 1 ? "child modset" : "child modsets"}</span>}
            </div>
          </div></td>
          <td><span className="mobile-cell-label">Owner</span>{modset.is_owner ? "You" : modset.owner_username ?? "No owner"}</td>
          <td>
            <span className="mobile-cell-label">Access</span>
            <div className="modset-badges">
            {modset.has_group_access && <span>Shared with groups</span>}
            {!modset.can_edit && <span className="resource-info-badge">Read only</span>}
            {modset.can_edit && !modset.has_group_access && <span className="muted">Private</span>}
            </div>
          </td>
          <td className="modset-count"><span className="mobile-cell-label">Mods</span>{modset.tracked_mods_count}</td>
          <td><RowActions label={`More actions for ${modset.name}`}>
              <button type="button" disabled={loading || !modset.can_edit} title={modset.can_edit ? undefined : "You need write access to edit this modset."} onClick={() => openEditDialog(modset)}><Pencil size={16} /> Edit</button>
                <button type="button" disabled={loading} onClick={() => exportModset(modset.id, modset.name).catch(() => null)}><Download size={16} /> Export</button>
                <button type="button" disabled={loading} onClick={() => handleDuplicate(modset.id).catch(() => null)}><Copy size={16} /> Duplicate</button>
                <button className="modset-delete-action" type="button" disabled={loading || !modset.can_delete || Boolean(modset.child_modsets_count) || modsets.length <= 1} title={!modset.can_delete ? "Only the owner or an administrator can delete this modset." : modset.child_modsets_count ? "Detach child modsets before deleting their parent." : modsets.length <= 1 ? "The last modset cannot be deleted." : undefined} onClick={() => { setDeleteError(null); setDeleteModsetId(modset.id); }}><Trash2 size={16} /> Delete</button>
            </RowActions></td>
        </tr>)}</tbody>
      </table>}
      {modsets.length > 0 && visibleModsets.length === 0 && <div className="modsets-empty"><h2 className="section-title">No matching modsets</h2><p className="muted">Try a different name or owner.</p><button className="secondary-button compact" type="button" onClick={() => setSearch("")}>Clear search</button></div>}

      </>}
      <DialogPresence>{showCreateDialog && (
        <Dialog title="Create modset" initialFocusRef={createNameRef} onClose={closeCreateDialog}>
          <form className="dialog-form parent-modset-form" onSubmit={handleCreate}>
            <ResourceStatus state={loadState} label="modsets" />
            <label>
              Name
              <input ref={createNameRef} maxLength={120} disabled={loading} value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Server A" />
            </label>
            <label>Parent modset<CustomSelect value={parentId} onChange={setParentId} disabled={loading} ariaLabel="Parent modset" options={[{value:"", label:"None — independent modset"}, ...modsets.filter(set => !set.parent_modset_id).map(set => ({value:String(set.id), label:set.name}))]} /></label>
            <ParentOrderFields linked={Boolean(parentId)}
              mode={orderMode} onChange={setOrderMode} disabled={loading} />
            {createError && <p className="error-box" role="alert">{createError}</p>}
            <div className="dialog-actions">
              <button className="secondary-button compact" onClick={closeCreateDialog} type="button">
                Cancel
              </button>
              <button className="primary-button compact" disabled={loading || !loadState.loaded || Boolean(loadState.error) || !newName.trim()}>
                Create
              </button>
            </div>
          </form>
        </Dialog>
      )}</DialogPresence>

      <DialogPresence>{showImportDialog && <ImportModsetDialog api={api} onImport={importModset} onClose={() => setShowImportDialog(false)}
        onImported={created => {
          setShowImportDialog(false);
          if (!matches(created)) setSearch("");
          reveal(created.id, "Modset imported.");
        }} />}</DialogPresence>

      <DialogPresence>{editModset && <ModsetEditDialog key={editModset.id} modset={editModset} modsets={modsets} groups={groups} groupsLoad={groupsLoad} modsetsLoad={loadState} api={api}
        updateModset={updateModset} onClose={closeEditDialog} onSaved={async () => {
          await onAccessChanged().catch(() => null);
          reveal(editModset.id, "Changes saved.");
        }} />}</DialogPresence>

      <DialogPresence>{deleteModsetTarget && (
        <Dialog title={`Delete modset ${deleteModsetTarget.name}`} onClose={() => setDeleteModsetId(null)}>
          <div className="dialog-form">
            <ResourceStatus state={loadState} label="modsets" />
            {deleteModsetTarget.tracked_mods_count > 0 && (
              <div className="danger-callout">
                <TriangleAlert className="status-icon warn" size={20} />
                <div>
                  <strong>This modset still contains tracked mods.</strong>
                  <span>
                    {deleteModsetTarget.tracked_mods_count} tracked mod{deleteModsetTarget.tracked_mods_count === 1 ? "" : "s"} will be removed with this modset.
                  </span>
                </div>
              </div>
            )}
            <p className="muted">Delete <strong>{deleteModsetTarget.name}</strong> permanently? This cannot be undone.</p>
            {deleteError && <p className="error-box" role="alert">{deleteError}</p>}
            <div className="dialog-actions">
              <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setDeleteModsetId(null)} type="button">
                Cancel
              </button>
              <button
                className="secondary-button compact danger-button"
                disabled={loading || !loadState.loaded || Boolean(loadState.error)}
                onClick={() => {
                  setDeleteError(null);
                  deleteModset(deleteModsetTarget.id)
                    .then(() => setDeleteModsetId(null))
                    .catch(error => setDeleteError(error instanceof Error ? error.message : "Could not delete modset. Try again."));
                }}
                type="button"
              >
                Delete
              </button>
            </div>
          </div>
        </Dialog>
      )}</DialogPresence>
    </>
  );
}

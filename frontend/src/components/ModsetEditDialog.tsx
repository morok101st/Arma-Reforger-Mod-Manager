import React from "react";
import type { LoadState } from "../hooks/useLoadState";
import { ResourceStatus } from "./ResourceStatus";

import type { createApiClient } from "../lib/api";
import type { GroupPermission, GroupSummary, Modset } from "../types";
import { CustomSelect, Dialog, ParentAccessNotice } from "./common";
import { useAsyncAction } from "../hooks/useAsyncAction";

const parentSteps = ["Edit", "Review changes"];
const editTabs = [{ key: "access", label: "Group access" }, { key: "parent", label: "Parent & order" }] as const;
const permissionLabels = { none: "No access", read: "Read", write: "Write" };

function permissionKey(entries: GroupPermission[]) {
  return JSON.stringify([...entries].sort((a, b) => a.group_id - b.group_id));
}

export function ModsetEditDialog({ modset, modsets, groups, groupsLoad, modsetsLoad, api, updateModset, onClose, onSaved }: {
  groupsLoad: LoadState;
  modsetsLoad: LoadState;
  modset: Modset; modsets: Modset[]; groups: GroupSummary[]; api: ReturnType<typeof createApiClient>;
  updateModset: (id: number, name: string, permissions?: GroupPermission[], parentModsetId?: number | null, confirmParentConflicts?: boolean, orderMode?: "parent" | "independent", confirmOrderChange?: boolean) => Promise<void>;
  onClose: () => void; onSaved: () => Promise<unknown>;
}) {
  const nameRef = React.useRef<HTMLInputElement>(null);
  const [step, setStep] = React.useState(0);
  const [tab, setTab] = React.useState<(typeof editTabs)[number]["key"]>("access");
  const tabsId = React.useId();
  const stepHeading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => { stepHeading.current?.focus(); }, [step]);
  const [groupSearch, setGroupSearch] = React.useState("");
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const [name, setName] = React.useState(modset.name);
  const [parentId, setParentId] = React.useState(String(modset.parent_modset_id ?? ""));
  const [orderMode, setOrderMode] = React.useState<"parent" | "independent">(modset.order_mode ?? "independent");
  const [orderConfirmed, setOrderConfirmed] = React.useState(false);
  const [previewAttempt, setPreviewAttempt] = React.useState(0);
  const [orderPreview, setOrderPreview] = React.useState<{names: string[]; ready: boolean; error: string | null}>({names: [], ready: true, error: null});
  const orderChanged = Boolean(parentId) && orderMode !== (modset.order_mode ?? "independent");
  React.useEffect(() => {
    setOrderConfirmed(false);
    if (!orderChanged) { setOrderPreview({names: [], ready: true, error: null}); return; }
    let cancelled = false;
    setOrderPreview({names: [], ready: false, error: null});
    api.previewExportOrder(modset.id, orderMode, Number(parentId)).then(rows => {
      if (!cancelled) setOrderPreview({names: rows.map(row => row.name), ready: true, error: null});
    }).catch(error => { if (!cancelled) setOrderPreview({names: [], ready: false, error: error instanceof Error ? error.message : "Could not preview export order."}); });
    return () => { cancelled = true; };
  }, [api, modset.id, parentId, orderMode, orderChanged, previewAttempt]);
  const orderReady = !orderChanged || (orderPreview.ready && orderConfirmed);
  const [parentPreviewAttempt, setParentPreviewAttempt] = React.useState(0);
  const [confirmed, setConfirmed] = React.useState(false);
  const [parentPreview, setParentPreview] = React.useState<{conflicts: string[]; error: string | null; loaded: boolean}>({conflicts: [], error: null, loaded: true});
  const parentChanged = parentId !== String(modset.parent_modset_id ?? "");
  React.useEffect(() => {
    setConfirmed(false);
    if (!parentChanged || !parentId) { setParentPreview({conflicts: [], error: null, loaded: true}); return; }
    let cancelled = false;
    setParentPreview({conflicts: [], error: null, loaded: false});
    Promise.all([api.listMods(modset.id), api.listMods(Number(parentId))]).then(([local, parent]) => {
      if (!cancelled) setParentPreview({conflicts: local.filter(mod => parent.some(source => source.id === mod.id)).map(mod => mod.name ?? mod.id), error: null, loaded: true});
    }).catch(() => { if (!cancelled) setParentPreview({conflicts: [], error: "Could not check overlapping mods.", loaded: false}); });
    return () => { cancelled = true; };
  }, [api, modset.id, parentId, parentChanged, parentPreviewAttempt]);
  const [entries, setEntries] = React.useState<GroupPermission[]>([]);
  const [originalEntries, setOriginalEntries] = React.useState<GroupPermission[]>([]);
  const [loaded, setLoaded] = React.useState(!modset.can_manage_access);
  const action = useAsyncAction();
  React.useEffect(() => {
    if (!modset.can_manage_access) return;
    let cancelled = false;
    action.run(async () => {
      const data = await api.listGroupPermissions(modset.id);
      if (!cancelled) { setEntries(data); setOriginalEntries(data); setLoaded(true); }
    }).catch(() => null);
    return () => { cancelled = true; };
  }, [api, modset.id, modset.can_manage_access, loadAttempt]);

  const parentName = modsets.find(set => String(set.id) === parentId)?.name ?? modset.parent_modset_name;
  const childNames = modsets.filter(set => set.parent_modset_id === modset.id);
  const groupsReady = groupsLoad.loaded && !groupsLoad.error;
  const permissionsChanged = modset.can_manage_access && permissionKey(entries) !== permissionKey(originalEntries);
  const changed = name.trim() !== modset.name || permissionsChanged || parentChanged || orderChanged;
  const needsConfirmation = parentChanged && (!parentId || parentPreview.conflicts.length > 0);
  const parentReady = parentPreview.loaded && (!needsConfirmation || confirmed);
  const reviewingParent = parentChanged || orderChanged;
  const permissionOf = (list: GroupPermission[], groupId: number): keyof typeof permissionLabels => list.find(entry => entry.group_id === groupId)?.permission ?? "none";
  const permissionChanges = [...new Set([...originalEntries, ...entries].map(entry => entry.group_id))]
    .map(id => ({ id, name: groups.find(group => group.id === id)?.name ?? `Group ${id}`, from: permissionOf(originalEntries, id), to: permissionOf(entries, id) }))
    .filter(change => change.from !== change.to);
  const canSubmit = modsetsLoad.loaded && !modsetsLoad.error && loaded
    && (!modset.can_manage_access || groupsReady) && !action.loading && Boolean(name.trim()) && changed;
  function setPermission(groupId: number, value: "none" | "read" | "write") {
    setEntries(previous => [...previous.filter(entry => entry.group_id !== groupId),
      ...(value === "none" ? [] : [{ group_id: groupId, permission: value }])]);
  }

  return <Dialog title={`Edit modset ${modset.name}`} initialFocusRef={nameRef} onClose={onClose}>
    <form className={`dialog-form parent-modset-form${modset.can_manage_access ? " parent-change-wizard" : ""}`} onSubmit={event => {
      event.preventDefault();
      if (!canSubmit) return;
      if (reviewingParent && step === 0) {
        setStep(1);
        return;
      }
      if (!parentReady || !orderReady) return;
      action.run(async () => {
        await updateModset(modset.id, name.trim(), permissionsChanged ? entries : undefined, parentChanged ? (parentId ? Number(parentId) : null) : undefined, confirmed, orderChanged ? orderMode : undefined, orderConfirmed);
        await onSaved().catch(() => null); onClose();
      }).catch(() => null);
    }}>
      {step === 1 && <ol className="sync-wizard-steps" aria-label="Parent change progress">
        {parentSteps.map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined}>{label}</li>)}
      </ol>}
      <div className="sync-wizard-content">
        <ResourceStatus state={modsetsLoad} label="modsets" />
        {step === 1 && <h3 ref={stepHeading} tabIndex={-1}>{parentSteps[step]}</h3>}
        <div hidden={step !== 0}>
          <div className="dialog-form">
            <label>Name<input ref={nameRef} value={name} maxLength={120} onChange={event => setName(event.target.value)} disabled={action.loading} /></label>
            {modset.can_manage_access && <>
              <ResourceStatus state={groupsLoad} label="groups" />
              <div className="dialog-tabs" role="tablist" aria-label="Modset settings">
                {editTabs.map(({ key, label }, index) => <button key={key} type="button" role="tab" id={`${tabsId}-${key}-tab`} aria-controls={`${tabsId}-${key}-panel`}
                  aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}
                  onKeyDown={event => {
                    const last = editTabs.length - 1;
                    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
                      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
                      : event.key === "Home" ? 0 : event.key === "End" ? last : null;
                    if (next === null) return;
                    event.preventDefault();
                    setTab(editTabs[next].key);
                    (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                  }}>{label}</button>)}
              </div>
              <div role="tabpanel" id={`${tabsId}-access-panel`} aria-labelledby={`${tabsId}-access-tab`} hidden={tab !== "access"}>
              <fieldset className="modset-tab-fields" aria-label="Group access" disabled={action.loading}>
              <p className="muted">Read: view, copy and export. Write: also edit mods and export order.</p>
              <p className="muted">Owners and administrators always retain full access.</p>
              {!loaded && !action.error && <p role="status">Loading permissions…</p>}
              {loaded && groupsReady && groups.length > 6 && <label>Find a group<input type="search" value={groupSearch} onChange={event => setGroupSearch(event.target.value)} placeholder="Group name" /></label>}
              {loaded && groupsReady && groups.length > 0 && <div className="permission-list">
                {groups.filter(group => group.name.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase())).map(group => <label className="permission-row" key={group.id}>
                  <span>{group.name}</span>
                  <CustomSelect<"none" | "read" | "write"> value={entries.find(entry => entry.group_id === group.id)?.permission ?? "none"}
                    onChange={value => setPermission(group.id, value)} disabled={action.loading} ariaLabel={`Access for ${group.name}`}
                    options={[{value:"none",label:"No access"},{value:"read",label:"Read"},{value:"write",label:"Write"}]} />
                </label>)}
                {!groups.some(group => group.name.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase())) && <p className="muted">No matching groups. Try a different name.</p>}
              </div>}
              {loaded && groupsReady && !groups.length && <p className="muted">No groups available. Ask an administrator to create a group.</p>}
              </fieldset>
              </div>
              <div role="tabpanel" id={`${tabsId}-parent-panel`} aria-labelledby={`${tabsId}-parent-tab`} hidden={tab !== "parent"}>
              {modset.child_modsets_count ? <div className="modset-tab-fields">
                <p><strong>Parent of {modset.child_modsets_count} {modset.child_modsets_count === 1 ? "child modset" : "child modsets"}</strong></p>
                {childNames.length > 0 && <ul>{childNames.map(set => <li key={set.id}>{set.name}</li>)}</ul>}
                <p className="muted">A parent modset cannot have a parent itself.</p>
              </div> : <fieldset className="modset-tab-fields" aria-label="Parent modset" disabled={action.loading}>
              {modset.parent_modset_id ? <p>Linked to <strong>{modset.parent_modset_name ?? "parent modset"}</strong>. Installed versions come from this parent.</p> : <p className="muted">Inherit mods and binding versions from one parent modset.</p>}
              <label>Parent modset<CustomSelect value={parentId} onChange={setParentId} ariaLabel="Parent modset" options={[{value:"", label:modset.parent_modset_id ? "Detach — keep current mods and versions" : "None — independent modset"}, ...modsets.filter(set => set.id !== modset.id && !set.parent_modset_id && (!modset.parent_modset_id || set.id === modset.parent_modset_id)).map(set => ({value:String(set.id),label:set.name}))]} /></label>
              {parentId && <ParentAccessNotice parentName={parentName} />}
              {parentId && <>
                <label>Export order<CustomSelect<"parent" | "independent"> value={orderMode} onChange={setOrderMode} disabled={action.loading} ariaLabel="Export order mode" options={[{value:"parent",label:"Follow parent order"},{value:"independent",label:"Independent order"}]} /></label>
                <p className="muted">{orderMode === "parent" ? "Parent mods keep their relative order. Move local mods between them; later parent changes are merged automatically." : "All export positions stay local. Later parent order changes do not move your mods."}</p>
              </>}
              </fieldset>}
              </div>
            </>}
          </div>
        </div>
        {step === 1 && <>
          {name.trim() !== modset.name && <p>Name: {modset.name} → <strong>{name.trim()}</strong></p>}
          {permissionChanges.length > 0 && <section className="order-mode-preview">
            <strong>Group access changes</strong>
            <ul>{permissionChanges.map(change => <li key={change.id}>{change.name}: {permissionLabels[change.from]} → <strong>{permissionLabels[change.to]}</strong></li>)}</ul>
          </section>}
          {parentChanged && <p>{parentId
            ? <>Link to <strong>{modsets.find(set => String(set.id) === parentId)?.name}</strong> and inherit its installed versions.</>
            : "Detach from the parent and keep the current mods and versions."}</p>}
          {parentChanged && parentId && <ParentAccessNotice parentName={parentName} />}
          {parentId && <p className="muted">Export order: {orderMode === "parent" ? "Follow parent order" : "Independent order"}</p>}
          {!parentPreview.loaded && !parentPreview.error && <p role="status">Checking overlapping mods…</p>}
          {parentPreview.error && <>
            <p className="error-box" role="alert">{parentPreview.error}</p>
            <button className="secondary-button compact" type="button" onClick={() => setParentPreviewAttempt(value => value + 1)}>Retry overlap check</button>
          </>}
          {parentPreview.conflicts.length > 0 && <section className="order-mode-preview">
            <strong>{parentPreview.conflicts.length === 1 ? "1 local mod will use the parent version:" : `${parentPreview.conflicts.length} local mods will use the parent versions:`}</strong>
            <ul>{parentPreview.conflicts.map((name, index) => <li key={index}>{name}</li>)}</ul>
            <p className="muted">{orderMode === "parent"
              ? (parentPreview.conflicts.length === 1 ? "Its export position will follow the parent order." : "Their export positions will follow the parent order.")
              : (parentPreview.conflicts.length === 1 ? "Its export position is retained." : "Their export positions are retained.")}</p>
          </section>}
          {needsConfirmation && parentPreview.loaded && <label className="checkbox-row"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />{!parentId
            ? "Keep the current mods and versions as independent local entries. Future parent changes will no longer apply."
            : parentPreview.conflicts.length === 1 ? "Replace this local entry with the binding parent version." : "Replace these local entries with binding parent versions."}</label>}
          {orderChanged && <>
            <div className="order-mode-preview" aria-label="Export order preview">
              <strong>Export order preview</strong>
              {!orderPreview.ready && !orderPreview.error && <p role="status">Loading preview…</p>}
              {orderPreview.error && <><p className="error-box" role="alert">{orderPreview.error}</p><button className="secondary-button compact" type="button" onClick={() => setPreviewAttempt(value => value + 1)}>Retry preview</button></>}
              {orderPreview.ready && (orderPreview.names.length ? <ol>{orderPreview.names.map((name, index) => <li key={index}>{name}</li>)}</ol> : <p className="muted">No mods with an installed version.</p>)}
            </div>
            {orderPreview.ready && <label className="checkbox-row"><input type="checkbox" checked={orderConfirmed} onChange={event => setOrderConfirmed(event.target.checked)} />Use the previewed export order.</label>}
          </>}
        </>}
        {action.error && <div className="error-box" role="alert">{action.error}{!loaded && <button className="secondary-button compact" type="button" onClick={() => setLoadAttempt(value => value + 1)} disabled={action.loading}>Retry loading permissions</button>}</div>}
      </div>
      <div className="dialog-actions">
        {step === 1 && parentPreview.loaded && (!orderChanged || orderPreview.ready) && (!parentReady || !orderReady) && <p className="muted wizard-confirm-hint">Confirm the changes above to save.</p>}
        {step === 0
          ? <button className="secondary-button compact" onClick={onClose} type="button">Cancel</button>
          : <button className="secondary-button compact" disabled={action.loading} onClick={() => setStep(step - 1)} type="button">Back</button>}
        <button className="primary-button compact" disabled={!canSubmit
          || (step === 1 && (!parentReady || !orderReady))}>
          {reviewingParent && step === 0 ? "Review changes" : "Save"}
        </button>
      </div>
    </form>
  </Dialog>;
}

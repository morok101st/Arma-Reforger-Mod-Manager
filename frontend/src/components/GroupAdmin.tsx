import { useRowFeedback } from "../hooks/useRowFeedback";
import React from "react";
import type { LoadState } from "../hooks/useLoadState";
import { ResourceStatus } from "./ResourceStatus";
import { Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";

import type { useGroups } from "../hooks/useGroups";
import type { UserAccount, UserGroup } from "../types";
import { DialogPresence, Dialog, DialogTabs, MemberChecklist, RowActions } from "./common";

export function GroupAdmin({ data, users, usersLoad }: { usersLoad: LoadState; data: ReturnType<typeof useGroups>; users: UserAccount[] }) {
  const createNameRef = React.useRef<HTMLInputElement>(null);
  const { reload } = data;
  React.useEffect(() => { reload().catch(() => null); }, [reload]);

  const { reveal, rowProps } = useRowFeedback();
  const [editing, setEditing] = React.useState<UserGroup | "new" | null>(null);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [userIds, setUserIds] = React.useState<number[]>([]);
  const oidcUserIds = editing && editing !== "new" ? editing.oidc_user_ids ?? [] : [];
  const [tab, setTab] = React.useState<"general" | "members">("general");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [groupSearch, setGroupSearch] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<UserGroup | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const deleteOverview = data.groups.find(group => group.id === deleteTarget?.id);
  const deleteMembers = deleteTarget ? new Set([...deleteTarget.user_ids, ...(deleteTarget.oidc_user_ids ?? [])]).size : 0;
  const changed = editing === "new" || (editing !== null && (name.trim() !== editing.name || description.trim() !== editing.description
    || userIds.length !== editing.user_ids.length || editing.user_ids.some(id => !userIds.includes(id))));
  const visibleGroups = data.groups.filter(group => group.name.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase()));
  function open(group: UserGroup | "new") {
    setFormError(null); setTab(group === "new" ? "general" : "members");
    setEditing(group); setName(group === "new" ? "" : group.name);
    setDescription(group === "new" ? "" : group.description);
    setUserIds(group === "new" ? [] : group.user_ids);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || !changed) return;
    setFormError(null);
    const saved = await data.save(editing === "new" ? null : editing.id, { name: name.trim(), description, user_ids: userIds });
    if (editing === "new") {
      if (!saved.name.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase())) setGroupSearch("");
      reveal(saved.id);
    }
    setEditing(null);
  }
  return <section className="content-section admin-section">
    <div className="section-title-row"><h2 className="section-title">Groups {data.loadState.loaded && !data.loadState.error && <span className="section-count">{data.groups.length}</span>}</h2>
      <button className="primary-button compact" disabled={!data.loadState.loaded || Boolean(data.loadState.error) || !usersLoad.loaded || Boolean(usersLoad.error)} onClick={() => open("new")} type="button"><Plus size={18} /> Create group</button>
    </div>
    <p className="muted">Groups can contain users and service accounts. Modset owners grant each group read or write access.</p>
    <ResourceStatus state={data.loadState} label="groups" />
    <ResourceStatus state={usersLoad} label="group members" />
    {data.error && !data.loadState.error && <p role="alert">{data.error}</p>}
    {data.loadState.loaded && !data.loadState.error && <>
    {data.groups.length > 0 && <label className="admin-search">Search groups<input type="search" value={groupSearch} onChange={event => setGroupSearch(event.target.value)} placeholder="Group name" /></label>}
    {visibleGroups.length > 0 && <table className="modsets-table admin-records-table groups-table" aria-label="Groups">
      <thead><tr><th scope="col">Group</th><th scope="col">Modsets</th><th scope="col">Actions</th></tr></thead>
      <tbody>{visibleGroups.map(group => {
        const memberCount = new Set([...group.user_ids, ...(group.oidc_user_ids ?? [])]).size;
        return <tr key={group.id} {...rowProps(group.id)}>
          <td className="modset-name-cell">
            <div className="user-row-header">
              <strong>{group.name}</strong>
              <span className="resource-info-badge">{memberCount} {memberCount === 1 ? "member" : "members"}</span>
            </div>
          </td>
          <td>
            <span className="mobile-cell-label">Modsets</span>
            {group.modset_grants.length > 0 ? <ul className="group-modset-grants">
              {group.modset_grants.map(grant => <li key={grant.modset_id}>
                <span>{grant.modset_name}</span>
                <span className="resource-info-badge">{grant.permission === "read" ? "Read" : "Write"}</span>
              </li>)}
            </ul> : <span className="muted">No modset access</span>}
          </td>
          <td>
            <RowActions label={`More actions for group ${group.name}`}>
              <button disabled={data.loading || !usersLoad.loaded || Boolean(usersLoad.error)} title={usersLoad.error ? "Users could not be loaded." : undefined} onClick={() => open(group)} type="button"><Pencil size={16} /> Edit</button>
              <button className="modset-delete-action" disabled={data.loading} onClick={() => { setDeleteError(null); setDeleteTarget(group); }} type="button"><Trash2 size={16} /> Delete</button>
            </RowActions>
          </td>
        </tr>;
      })}</tbody>
    </table>}
    {data.groups.length > 0 && visibleGroups.length === 0 && <p className="muted">No groups match this search.</p>}
    {!data.groups.length && <p className="muted">No groups yet. Create a group, add members, then grant access in Edit modset.</p>}
    </>}
    <DialogPresence>{editing && <Dialog title={editing === "new" ? "Create group" : `Edit group ${editing.name}`} initialFocusRef={editing === "new" ? createNameRef : undefined} onClose={() => setEditing(null)}>
      <form className="dialog-form group-edit-form" onSubmit={event => { submit(event).catch(error => setFormError(error instanceof Error ? error.message : "Could not save group.")); }}>
        <ResourceStatus state={usersLoad} label="group members" />
        {data.loadState.error && <ResourceStatus state={data.loadState} label="groups" />}
        {formError && <p className="error-box" role="alert">{formError}</p>}
        <DialogTabs stableHeight focusActive={editing !== "new"} label="Group settings" active={tab} onChange={setTab} tabs={[
          { key: "general", label: "General", content: <div className="dialog-form">
            <label>Name<input ref={createNameRef} maxLength={120} value={name} onChange={event => setName(event.target.value)} required /></label>
            <label>Description<textarea maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></label>
          </div> },
          { key: "members", label: `Members (${new Set([...userIds, ...oidcUserIds]).size})`, content: <div className="dialog-form">
            {oidcUserIds.length > 0 && <p className="muted">Checkboxes edit manual membership. OIDC memberships are synced at sign-in.</p>}
            <MemberChecklist hideLegend legend="Members" searchLabel="Find members" placeholder="Username"
              items={users.map(user => ({ id: user.id, name: user.username, note: user.is_active ? undefined : " (disabled)", badge: oidcUserIds.includes(user.id) ? "OIDC" : undefined }))}
              selected={userIds} alsoSelected={oidcUserIds} disabled={data.loading} onChange={setUserIds} />
          </div> },
        ]} />
        <div className="dialog-actions">
          <button className="secondary-button compact" type="button" onClick={() => setEditing(null)}>Cancel</button>
          <button className="primary-button compact" disabled={data.loading || !usersLoad.loaded || Boolean(usersLoad.error) || !data.loadState.loaded || Boolean(data.loadState.error) || !name.trim() || !changed}>{editing === "new" ? "Create" : "Save"}</button>
        </div>
      </form>
    </Dialog>}</DialogPresence>
    <DialogPresence>{deleteTarget && <Dialog title={`Delete group ${deleteTarget.name}`} onClose={() => setDeleteTarget(null)}>
      <div className="dialog-form">
        {(deleteMembers > 0 || Boolean(deleteOverview?.modset_grants.length)) && <div className="danger-callout">
          <TriangleAlert className="status-icon warn" size={20} />
          <div>
            <strong>{deleteMembers} {deleteMembers === 1 ? "member" : "members"} will be removed from this group.</strong>
            {deleteOverview?.modset_grants.length ? <>
              <span>They lose the access this group grants to:</span>
              {deleteOverview.modset_grants.map(grant => <span key={grant.modset_id}>{grant.modset_name} ({grant.permission === "read" ? "Read" : "Write"})</span>)}
            </> : <span>This group grants no modset access.</span>}
          </div>
        </div>}
        <p className="muted">Delete <strong>{deleteTarget.name}</strong> permanently? This cannot be undone.</p>
        {deleteError && <p className="error-box" role="alert">{deleteError}</p>}
        <div className="dialog-actions">
          <button className="secondary-button compact" data-dialog-initial-focus type="button" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button className="secondary-button compact danger-button" type="button" disabled={data.loading} onClick={() => {
            setDeleteError(null);
            data.remove(deleteTarget.id).then(() => setDeleteTarget(null))
              .catch(error => setDeleteError(error instanceof Error ? error.message : "Could not delete group."));
          }}>Delete</button>
        </div>
      </div>
    </Dialog>}</DialogPresence>
  </section>;
}

import { useRowFeedback } from "../hooks/useRowFeedback";
import type { UserAccountUpdate, AccentColor } from "../types";
import React from "react";
import type { LoadState } from "../hooks/useLoadState";
import { ResourceStatus } from "./ResourceStatus";
import { ChevronDown, Pencil, Plus, RefreshCw, Save, Trash2, Users, UsersRound, Webhook, ScrollText, KeyRound, TriangleAlert } from "lucide-react";

import { auditActionLabel, auditDetailRows, auditEntityLine, auditFilterLabel, auditSeverity, formatDate } from "../lib/utils";
import type { AuditFilter, AuditLog, AuthUser, DiscordWebhook, Modset, UserAccount, UserRole } from "../types";
import { DialogPresence, CustomSelect, Dialog, DialogTabs, Info, MemberChecklist, RowActions } from "./common";
import { DiscordWebhookAdmin } from "./DiscordWebhookAdmin";
import type { UserGroup } from "../types";
import type { SyncAccessOverview } from "../lib/api";

const roleLabels: Record<UserRole, string> = { user: "User", admin: "Admin" };

const ACCENT_COLORS: { value: AccentColor; label: string; swatch: string }[] = [
  { value: "green", label: "Green", swatch: "#2f6f5f" },
  { value: "blue", label: "Blue", swatch: "#2f5fd0" },
];

export type AdminSection = "account" | "users" | "groups" | "discord" | "sync" | "audit";

export function UserAdmin({
  loadStates,
  groupsLoad,
  section,
  onSectionChange,
  actionError,
  groups,
  groupError,
  groupManagement,
  syncManagement,
  listSyncAccess,
  users,
  webhooks,
  modsets,
  currentUser,
  loading,
  auditLogs,
  auditFilter,
  onAuditFilterChange,
  changeOwnPassword,
  updateAccentColor,
  createDiscordWebhook,
  createUser,
  updateDiscordWebhook,
  updateUserAccount,
  deleteUser,
  deleteDiscordWebhook,
  testDiscordWebhook,
  loadAuditLogs,
  auditLogPage,
  canPageBackAuditLogs,
  canPageForwardAuditLogs,
  previousAuditLogPage,
  nextAuditLogPage,
}: {
  loadStates: { users: LoadState; modsets: LoadState; webhooks: LoadState; audit: LoadState };
  groupsLoad: LoadState;
  section: AdminSection;
  onSectionChange: (section: AdminSection) => void;
  actionError: string | null;
  groups: UserGroup[];
  groupError: string | null;
  groupManagement: React.ReactNode;
  syncManagement: React.ReactNode;
  listSyncAccess: () => Promise<SyncAccessOverview[]>;
  users: UserAccount[];
  webhooks: DiscordWebhook[];
  modsets: Modset[];
  currentUser: AuthUser;
  loading: boolean;
  auditLogs: AuditLog[];
  auditFilter: AuditFilter;
  onAuditFilterChange: (filter: AuditFilter) => void;
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateAccentColor: (accentColor: AccentColor) => Promise<void>;
  createDiscordWebhook: (payload: { name: string; webhook_url: string; is_active: boolean; modset_ids?: number[] }) => Promise<DiscordWebhook>;
  createUser: (username: string, password: string, role: UserRole) => Promise<UserAccount>;
  updateDiscordWebhook: (webhookId: number, payload: { name?: string; webhook_url?: string; is_active?: boolean; modset_ids?: number[] }) => Promise<unknown>;
  updateUserAccount: (userId: number, payload: UserAccountUpdate) => Promise<void>;
  deleteUser: (userId: number) => Promise<void>;
  deleteDiscordWebhook: (webhookId: number) => Promise<void>;
  testDiscordWebhook: (webhookId: number) => Promise<void>;
  loadAuditLogs: () => Promise<void>;
  auditLogPage: number;
  canPageBackAuditLogs: boolean;
  canPageForwardAuditLogs: boolean;
  previousAuditLogPage: () => void;
  nextAuditLogPage: () => void;
}) {
  const effectiveSection = currentUser.role === "admin" ? section : "account";
  const createNameRef = React.useRef<HTMLInputElement>(null);
  const currentPasswordRef = React.useRef<HTMLInputElement>(null);
  const { reveal, rowProps } = useRowFeedback();
  const [showPasswordDialog, setShowPasswordDialog] = React.useState(false);
  const [userSearch, setUserSearch] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newOwnPassword, setNewOwnPassword] = React.useState("");
  const [repeatedPassword, setRepeatedPassword] = React.useState("");
  const [newUsername, setNewUsername] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [newRole, setNewRole] = React.useState<UserRole>("user");
  const [showCreateUserDialog, setShowCreateUserDialog] = React.useState(false);
  const [editUserId, setEditUserId] = React.useState<number | null>(null);
  const [editTab, setEditTab] = React.useState<"account" | "groups">("account");
  const [editRole, setEditRole] = React.useState<UserRole>("user");
  const [editIsActive, setEditIsActive] = React.useState(true);
  const [editGroupIds, setEditGroupIds] = React.useState<number[]>([]);
  const [resetPassword, setResetPassword] = React.useState("");
  const [deleteUserId, setDeleteUserId] = React.useState<number | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  // Sync keys keep working when their issuer loses access, so the dialogs have to say so.
  const [syncRows, setSyncRows] = React.useState<SyncAccessOverview[]>([]);
  const [syncCheckFailed, setSyncCheckFailed] = React.useState(false);
  const syncRequest = React.useRef(0);
  React.useEffect(() => () => { syncRequest.current++; }, [effectiveSection]);
  // The dialogs open once the check is done, so a late warning never moves their buttons.
  function afterSyncKeyCheck(open: () => void) {
    const request = ++syncRequest.current;
    listSyncAccess().then(rows => ({ rows, failed: false }), () => ({ rows: [], failed: true })).then(result => {
      if (request !== syncRequest.current) return;
      setSyncRows(result.rows);
      setSyncCheckFailed(result.failed);
      open();
    });
  }
  function renderSyncKeyWarning(user: UserAccount) {
    const names = syncRows.filter(row => row.created_by_user_id === user.id && row.can_enable).map(row => row.configuration?.name ?? row.modset_name);
    if (!syncCheckFailed && names.length === 0) return null;
    return <div className="danger-callout" role="status">
      <TriangleAlert className="status-icon warn" size={20} />
      <div>
        <strong>{syncCheckFailed ? "Sync keys not checked" : "Sync keys keep working"}</strong>
        <span>{syncCheckFailed
          ? "Could not check whether this user issued sync keys. See Sync access."
          : `${user.username} issued the keys for: ${names.join(", ")}. Renew them under Sync access if this person should lose access.`}</span>
      </div>
    </div>;
  }

  const editUser = users.find((user) => user.id === editUserId) ?? null;
  const deleteTarget = users.find((user) => user.id === deleteUserId) ?? null;
  const ownedModsets = deleteTarget && loadStates.modsets.loaded && !loadStates.modsets.error
    ? modsets.filter(modset => modset.owner_username === deleteTarget.username).length : null;
  const usernameValid = /^[A-Za-z0-9_.-]{3,80}$/.test(newUsername.trim());
  const auditNames = React.useMemo(() => ({
    modsets: new Map(modsets.map(modset => [modset.id, modset.name])),
    users: new Map(users.map(user => [user.id, user.username])),
    groups: new Map(groups.map(group => [group.id, group.name])),
  }), [modsets, users, groups]);

  async function handleOwnPasswordChange(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (repeatedPassword !== newOwnPassword) { setFormError("The new passwords do not match."); return; }
    await changeOwnPassword(currentPassword, newOwnPassword);
    setCurrentPassword("");
    setNewOwnPassword("");
    setRepeatedPassword("");
  }

  function closePasswordDialog() {
    setShowPasswordDialog(false);
    setCurrentPassword("");
    setNewOwnPassword("");
    setRepeatedPassword("");
    setFormError(null);
  }

  async function handleCreateUser(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!usernameValid || newPassword.length < 12) return;
    const created = await createUser(newUsername.trim(), newPassword, newRole);
    if (!created.username.toLocaleLowerCase().includes(userSearch.trim().toLocaleLowerCase())) setUserSearch("");
    reveal(created.id);
    closeCreateUser();
  }

  function closeCreateUser() {
    setNewUsername("");
    setNewPassword("");
    setNewRole("user");
    setFormError(null);
    setShowCreateUserDialog(false);
  }

  function openEditUser(user: UserAccount) {
    setFormError(null);
    setEditUserId(user.id);
    setEditTab("account");
    setEditRole(user.role);
    setEditIsActive(user.is_active);
    setEditGroupIds(groups.filter(group => group.user_ids.includes(user.id)).map(group => group.id));
    setResetPassword("");
  }

  function userChanges(user: UserAccount): UserAccountUpdate {
    const originalGroupIds = groups.filter(group => group.user_ids.includes(user.id)).map(group => group.id);
    const payload: UserAccountUpdate = {};
    if (originalGroupIds.length !== editGroupIds.length || originalGroupIds.some(id => !editGroupIds.includes(id))) payload.group_ids = editGroupIds;
    if (editRole !== user.role) payload.role = editRole;
    if (editIsActive !== user.is_active) payload.is_active = editIsActive;
    if (resetPassword.length >= 12) payload.password = resetPassword;
    return payload;
  }
  const hasUserChanges = editUser !== null && Object.keys(userChanges(editUser)).length > 0;

  async function handleEditUser(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!editUser || !hasUserChanges) return;
    await updateUserAccount(editUser.id, userChanges(editUser));
    setResetPassword("");
    setEditUserId(null);
  }

  return (
    <>
      <header className="administration-heading"><h1 className="view-title">{effectiveSection === "account" ? "Account settings" : "Administration"}</h1>
        <p className="muted">{effectiveSection === "account" ? "Your session, sign-in method and password." : "Manage people, permissions, sync access and update notifications."}</p>
      </header>
      <div className={`admin-workspace ${effectiveSection === "account" ? "account-workspace" : ""}`}>
        {currentUser.role === "admin" && effectiveSection !== "account" && <nav className="admin-navigation" aria-label="Administration sections">
          {([{id:"users",label:"Users",icon:Users},{id:"groups",label:"Groups",icon:UsersRound},{id:"discord",label:"Discord",icon:Webhook},{id:"sync",label:"Sync access",icon:KeyRound},{id:"audit",label:"Audit log",icon:ScrollText}] as const).map(item => <button type="button" key={item.id} aria-current={effectiveSection === item.id ? "page" : undefined} onClick={() => { setFormError(null); onSectionChange(item.id); }}><item.icon size={18} />{item.label}</button>)}
        </nav>}
        <div className="admin-content">
        {actionError && <p className="error-box" role="alert">{actionError}</p>}
        {effectiveSection === "account" && <section className="content-section admin-section session-section">

        <h2 className="section-title">Session</h2>
        <div className="metrics session-metrics">
          <Info label="Signed in as" value={currentUser.username} />
          <Info label="Role" value={roleLabels[currentUser.role]} />
          <Info label="Login" value={authProviderLabel(currentUser.auth_provider)} />
          <Info label="Session expires" value={formatDate(currentUser.session_expires_at)} />
        </div>

        {currentUser.has_local_password ? (
          <div className="content-section">
            <h2 className="section-title">Password</h2>
            <button className="secondary-button compact account-password-button" type="button" onClick={() => { setFormError(null); setShowPasswordDialog(true); }}>
              Change password
            </button>
          </div>
        ) : (
          <div className="content-section">
            <h2 className="section-title">Password</h2>
            <p className="muted">This account signs in through OIDC and has no local ARMM password.</p>
          </div>
        )}
        {/* The accent only exists in light mode. */}
        {currentUser.theme_preference === "light" && (
          <div className="content-section">
            <h2 className="section-title">Appearance</h2>
            <fieldset className="accent-picker" aria-describedby="accent-hint">
              <legend>Accent color</legend>
              {ACCENT_COLORS.map(option => <label key={option.value}>
                <input type="radio" name="accent-color" value={option.value} checked={(currentUser.accent_color ?? "green") === option.value} onChange={() => { updateAccentColor(option.value).catch(() => null); }} />
                <span className="accent-swatch" style={{ background: option.swatch }} aria-hidden="true" />
                {option.label}
              </label>)}
            </fieldset>
            <p className="muted" id="accent-hint">Applies to light mode.</p>
          </div>
        )}

        <DialogPresence>{showPasswordDialog && <Dialog title="Change password" initialFocusRef={currentPasswordRef} onClose={closePasswordDialog}>
          <form className="dialog-form" onSubmit={event => { handleOwnPasswordChange(event).catch(error => setFormError(error instanceof Error ? error.message : "Could not change password.")); }}>
            <label>
              Current password
              <input ref={currentPasswordRef} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} type="password" autoComplete="current-password" />
            </label>
            <label>
              New password
              <input value={newOwnPassword} onChange={(event) => setNewOwnPassword(event.target.value)} type="password" autoComplete="new-password" placeholder="at least 12 characters" />
            </label>
            <label>
              Repeat new password
              <input value={repeatedPassword} onChange={(event) => setRepeatedPassword(event.target.value)} type="password" autoComplete="new-password" />
            </label>
            {formError && <p className="error-box" role="alert">{formError}</p>}
            <div className="dialog-actions">
              <button className="secondary-button compact" type="button" onClick={closePasswordDialog}>Cancel</button>
              <button className="primary-button compact" disabled={loading || !currentPassword || newOwnPassword.length < 12 || !repeatedPassword}>Change password</button>
            </div>
          </form>
        </Dialog>}</DialogPresence>
      </section>}

      {currentUser.role === "admin" && (
        <>
          {effectiveSection === "users" && <section className="content-section admin-section">
            <div className="section-title-row">
              <h2 className="section-title">Users {loadStates.users.loaded && !loadStates.users.error && <span className="section-count">{users.length}</span>}</h2>
              <button className="primary-button compact" onClick={() => { setFormError(null); setShowCreateUserDialog(true); }} type="button">
                <Plus size={18} />
                Create user
              </button>
            </div>

            <ResourceStatus state={loadStates.users} label="users" />
            {groupsLoad.error && <ResourceStatus state={groupsLoad} label="group memberships" />}
            {loadStates.users.loaded && !loadStates.users.error && <>
            <label className="admin-search">Search users<input type="search" value={userSearch} onChange={event => setUserSearch(event.target.value)} placeholder="Username" /></label>
            <table className="modsets-table admin-records-table users-table" aria-label="Users">
              <thead><tr><th scope="col">User</th><th scope="col">Authentication</th><th scope="col">Last login</th><th scope="col">Actions</th></tr></thead>
              <tbody>{users.filter(user => user.username.toLocaleLowerCase().includes(userSearch.trim().toLocaleLowerCase())).map((user) => {
                const memberships = groups.filter(group => group.user_ids.includes(user.id) || group.oidc_user_ids?.includes(user.id));
                return <tr key={user.id} {...rowProps(user.id)}>
                  <td className="modset-name-cell">
                    <div className="user-row-header">
                      <strong>{user.username}</strong>
                      <span className={`resource-status-badge${user.is_active ? " active" : ""}`}>{user.is_active ? "Active" : "Disabled"}</span>
                    </div>
                    <small>{roleLabels[user.role]}{memberships.length > 0 && ` · Groups: ${memberships.map(group => group.name).join(", ")}`}</small>
                  </td>
                  <td><span className="mobile-cell-label">Authentication</span>{authProviderLabel(user.auth_provider)}</td>
                  <td><span className="mobile-cell-label">Last login</span>{formatDate(user.last_login_at) ?? "Never"}</td>
                  <td>
                    <RowActions label={`More actions for user ${user.username}`}>
                      <button disabled={loading || !groupsLoad.loaded || Boolean(groupsLoad.error)} title={groupsLoad.error ? "Group memberships could not be loaded." : undefined} onClick={() => afterSyncKeyCheck(() => openEditUser(user))} type="button">
                        <Pencil size={16} /> Edit
                      </button>
                      <button className="modset-delete-action" disabled={loading || user.id === currentUser.id} title={user.id === currentUser.id ? "You cannot delete your own account." : undefined} onClick={() => afterSyncKeyCheck(() => { setDeleteError(null); setDeleteUserId(user.id); })} type="button">
                        <Trash2 size={16} /> Delete
                      </button>
                    </RowActions>
                  </td>
                </tr>;
              })}</tbody>
            </table>
            {!users.some(user => user.username.toLocaleLowerCase().includes(userSearch.trim().toLocaleLowerCase())) && <p className="muted">No users match this search.</p>}
            </>}
          </section>}

          {effectiveSection === "groups" && groupManagement}
          {effectiveSection === "sync" && syncManagement}

          {effectiveSection === "discord" && <>
            <ResourceStatus state={loadStates.webhooks} label="Discord webhooks" />
            <ResourceStatus state={loadStates.modsets} label="notification modsets" />
            {loadStates.webhooks.loaded && !loadStates.webhooks.error && loadStates.modsets.loaded && !loadStates.modsets.error && <DiscordWebhookAdmin
            webhooks={webhooks}
            modsets={modsets}
            loading={loading}
            createDiscordWebhook={createDiscordWebhook}
            updateDiscordWebhook={updateDiscordWebhook}
            deleteDiscordWebhook={deleteDiscordWebhook}
            testDiscordWebhook={testDiscordWebhook}
          />}</>}

          <DialogPresence>{showCreateUserDialog && (
            <Dialog title="Create user" initialFocusRef={createNameRef} onClose={closeCreateUser}>
              <form className="dialog-form" onSubmit={event => { handleCreateUser(event).catch(error => setFormError(error instanceof Error ? error.message : "Could not create user.")); }}>
                {formError && <p className="error-box" role="alert">{formError}</p>}
                <div className="field-with-hint">
                  <label>
                    Username
                    <input ref={createNameRef} value={newUsername} maxLength={80} onChange={(event) => setNewUsername(event.target.value)} placeholder="admin.user" aria-describedby="new-username-hint" aria-invalid={newUsername.trim() !== "" && !usernameValid} />
                  </label>
                  <small className="muted" id="new-username-hint">3–80 characters: letters, numbers, dot, underscore or hyphen.</small>
                </div>
                <div className="field-with-hint">
                  <label>
                    Initial password
                    <input value={newPassword} maxLength={256} onChange={(event) => setNewPassword(event.target.value)} type="password" autoComplete="new-password" aria-describedby="new-password-hint" />
                  </label>
                  <small className="muted" id="new-password-hint">At least 12 characters.</small>
                </div>
                <label>
                  Role
                  <CustomSelect<UserRole>
                    value={newRole}
                    options={[
                      { value: "user", label: roleLabels.user },
                      { value: "admin", label: roleLabels.admin },
                    ]}
                    onChange={setNewRole}
                    ariaLabel="Role"
                  />
                </label>
                <div className="dialog-actions">
                  <button className="secondary-button compact" onClick={closeCreateUser} type="button">
                    Cancel
                  </button>
                  <button className="primary-button compact" disabled={loading || !usernameValid || newPassword.length < 12}>
                    Create
                  </button>
                </div>
              </form>
            </Dialog>
          )}</DialogPresence>

          <DialogPresence>{editUser && (
            <Dialog title={`Edit user ${editUser.username}`} onClose={() => setEditUserId(null)}>
              <form className="dialog-form" onSubmit={event => { handleEditUser(event).catch(error => setFormError(error instanceof Error ? error.message : "Could not save user.")); }}>
                {formError && <p className="error-box" role="alert">{formError}</p>}
                <ResourceStatus state={groupsLoad} label="group memberships" />
                {renderSyncKeyWarning(editUser)}
                <DialogTabs stableHeight label="User settings" active={editTab} onChange={setEditTab} tabs={[
                  { key: "account", label: "Account", content: <div className="dialog-form">
                    <label>
                      Role
                      <CustomSelect<UserRole>
                        value={editRole}
                        options={[
                          { value: "user", label: roleLabels.user },
                          { value: "admin", label: roleLabels.admin },
                        ]}
                        onChange={setEditRole}
                        disabled={loading}
                        initialDialogFocus
                        ariaLabel={`Role for ${editUser.username}`}
                      />
                    </label>
                    <label>
                      Status
                      <CustomSelect<"active" | "disabled">
                        value={editIsActive ? "active" : "disabled"}
                        options={[
                          { value: "active", label: "Active" },
                          { value: "disabled", label: "Disabled" },
                        ]}
                        onChange={(value) => setEditIsActive(value === "active")}
                        disabled={loading || editUser.id === currentUser.id}
                        ariaLabel={`Status for ${editUser.username}`}
                      />
                    </label>
                    {editUser.id === currentUser.id && <p className="muted">You cannot disable or delete your own account.</p>}
                    <div className="field-with-hint">
                      <label>
                        Reset password
                        <input value={resetPassword} maxLength={256} onChange={(event) => setResetPassword(event.target.value)} type="password" autoComplete="new-password" aria-describedby="reset-password-hint" />
                      </label>
                      <small className="muted" id="reset-password-hint">Leave empty to keep it. A new password needs at least 12 characters.</small>
                    </div>
                    {editUser.auth_provider === "oidc" && (
                      <p className="muted">Setting a password enables additional local login for this OIDC account.</p>
                    )}
                  </div> },
                  { key: "groups", label: `Groups (${new Set([...editGroupIds, ...groups.filter(group => group.oidc_user_ids?.includes(editUser.id)).map(group => group.id)]).size})`, content: <div className="dialog-form">
                    {groupError && !groupsLoad.error && <p role="alert">{groupError}</p>}
                    {groups.some(group => group.oidc_user_ids?.includes(editUser.id)) && <p className="muted">Checkboxes edit manual membership. OIDC memberships are synced at sign-in.</p>}
                    <MemberChecklist hideLegend legend="Groups" searchLabel="Find a group" placeholder="Group name" empty="No groups available. Create groups in the Groups section."
                      items={groups.map(group => ({ id: group.id, name: group.name, badge: group.oidc_user_ids?.includes(editUser.id) ? "OIDC" : undefined }))}
                      selected={editGroupIds} alsoSelected={groups.filter(group => group.oidc_user_ids?.includes(editUser.id)).map(group => group.id)}
                      disabled={loading} onChange={setEditGroupIds} />
                  </div> },
                ]} />
                <div className="dialog-actions">
                  <button className="secondary-button compact" onClick={() => setEditUserId(null)} type="button">
                    Cancel
                  </button>
                  <button
                    className="primary-button compact"
                    disabled={loading || !hasUserChanges || !groupsLoad.loaded || Boolean(groupsLoad.error) || (resetPassword.length > 0 && resetPassword.length < 12)}
                    type="submit"
                  >
                    Save
                  </button>
                </div>
              </form>
            </Dialog>
          )}</DialogPresence>

          <DialogPresence>{deleteTarget && (
            <Dialog title={`Delete user ${deleteTarget.username}`} onClose={() => setDeleteUserId(null)}>
              <div className="dialog-form">
                {Boolean(ownedModsets) && <div className="danger-callout">
                  <TriangleAlert className="status-icon warn" size={20} />
                  <div>
                    <strong>This user owns {ownedModsets} {ownedModsets === 1 ? "modset" : "modsets"}.</strong>
                    <span>{ownedModsets === 1 ? "It" : "They"} will be left without an owner. Only administrators can then delete {ownedModsets === 1 ? "it" : "them"} or change access.</span>
                  </div>
                </div>}
                <p className="muted">Delete <strong>{deleteTarget.username}</strong> permanently? This cannot be undone.</p>
                {deleteError && <p className="error-box" role="alert">{deleteError}</p>}
                {renderSyncKeyWarning(deleteTarget)}
                <div className="dialog-actions">
                  <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setDeleteUserId(null)} type="button">
                    Cancel
                  </button>
                  <button
                    className="secondary-button compact danger-button"
                    disabled={loading}
                    onClick={() => {
                      setDeleteError(null);
                      deleteUser(deleteTarget.id)
                        .then(() => setDeleteUserId(null))
                        .catch(error => setDeleteError(error instanceof Error ? error.message : "Could not delete user."));
                    }}
                    type="button"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </Dialog>
          )}</DialogPresence>

          {effectiveSection === "audit" && <section className="content-section admin-section">
            <div className="section-title-row">
              <h2 className="section-title">Audit log</h2>
              <button className="secondary-button compact" disabled={loading} onClick={() => loadAuditLogs().catch(() => null)} type="button">
                <RefreshCw size={18} />
                Refresh
              </button>
            </div>
            <ResourceStatus state={loadStates.audit} label="audit log" />
            {loadStates.audit.loaded && !loadStates.audit.error && <>
            <div className="audit-filters" aria-label="Audit filters">
              {(["all", "auth", "user", "modset", "mod", "integration", "failures"] as AuditFilter[]).map((filter) => (
                <button className={auditFilter === filter ? "active" : ""} aria-pressed={auditFilter === filter} key={filter} onClick={() => onAuditFilterChange(filter)} type="button">
                  {auditFilterLabel(filter)}
                </button>
              ))}
            </div>
            <div className="audit-list">
              {auditLogs.map((entry) => {
                const { changes, fields } = auditDetailRows(entry.detail, auditNames);
                return <details className="audit-row" key={entry.id}>
                  <summary className="audit-row-summary">
                    <span className="audit-row-header">
                      <strong>{auditActionLabel(entry.action)}</strong>
                      {auditSeverity(entry) === "failure" && <span className="resource-info-badge audit-badge failure">Failure</span>}
                    </span>
                    <span className="audit-row-entity">{auditEntityLine(entry, auditNames)}</span>
                    <time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                    <ChevronDown className="audit-row-chevron" size={16} aria-hidden="true" />
                  </summary>
                  <div className="audit-row-details">
                    {changes.length || fields.length || entry.ip_address ? <dl className="audit-detail-list">
                      {changes.map(change => <React.Fragment key={change.label}>
                        <dt>{change.label}</dt>
                        <dd className="audit-detail-change">{change.previous} → <strong>{change.current}</strong></dd>
                      </React.Fragment>)}
                      {fields.map(field => <React.Fragment key={field.label}>
                        <dt>{field.label}</dt><dd>{field.value}</dd>
                      </React.Fragment>)}
                      {entry.ip_address && <><dt>IP address</dt><dd>{entry.ip_address}</dd></>}
                    </dl> : <p>No additional event details.</p>}
                  </div>
                </details>;
              })}
              {auditLogs.length === 0 && <p className="muted">{auditFilter === "all" ? "No audit entries stored." : "No audit entries match this filter."}</p>}
            </div>
            <div className="list-pagination">
              <span className="muted">{`Page ${auditLogPage + 1}`}</span>
              <div className="dialog-actions">
                <button className="secondary-button compact" disabled={loadStates.audit.loading || !canPageBackAuditLogs} onClick={previousAuditLogPage} type="button">
                  Previous
                </button>
                <button className="secondary-button compact" disabled={loadStates.audit.loading || !canPageForwardAuditLogs} onClick={nextAuditLogPage} type="button">
                  Next
                </button>
              </div>
            </div>
            </>}
          </section>}
        </>
      )}
        </div>
      </div>
    </>
  );
}

function authProviderLabel(provider: UserAccount["auth_provider"] | AuthUser["auth_provider"]) {
  if (provider === "local+oidc") return "Local + OIDC";
  if (provider === "oidc") return "OIDC";
  return "Local";
}

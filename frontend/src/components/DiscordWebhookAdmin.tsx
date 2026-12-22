import React from "react";
import { CheckSquare2, MinusSquare, Pencil, Plus, Send, Trash2, TriangleAlert, Webhook } from "lucide-react";

import type { DiscordWebhook, Modset } from "../types";
import { Dialog, DialogTabs, MemberChecklist, RowActions } from "./common";

export function DiscordWebhookAdmin({
  webhooks,
  modsets,
  loading,
  createDiscordWebhook,
  updateDiscordWebhook,
  deleteDiscordWebhook,
  testDiscordWebhook,
}: {
  webhooks: DiscordWebhook[];
  modsets: Modset[];
  loading: boolean;
  createDiscordWebhook: (payload: { name: string; webhook_url: string; is_active: boolean; modset_ids?: number[] }) => Promise<unknown>;
  updateDiscordWebhook: (webhookId: number, payload: { name?: string; webhook_url?: string; is_active?: boolean; modset_ids?: number[] }) => Promise<unknown>;
  deleteDiscordWebhook: (webhookId: number) => Promise<void>;
  testDiscordWebhook: (webhookId: number) => Promise<void>;
}) {
  const editNameRef = React.useRef<HTMLInputElement>(null);
  const createNameRef = React.useRef<HTMLInputElement>(null);
  const [showCreateDialog, setShowCreateDialog] = React.useState(false);
  const [createName, setCreateName] = React.useState("");
  const [createWebhookUrl, setCreateWebhookUrl] = React.useState("");
  const [createIsActive, setCreateIsActive] = React.useState(true);
  const [createModsetIds, setCreateModsetIds] = React.useState<number[]>([]);

  const [editWebhookId, setEditWebhookId] = React.useState<number | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editWebhookUrl, setEditWebhookUrl] = React.useState("");
  const [editIsActive, setEditIsActive] = React.useState(true);
  const [editModsetIds, setEditModsetIds] = React.useState<number[]>([]);
  const [deleteWebhookId, setDeleteWebhookId] = React.useState<number | null>(null);
  const [testResult, setTestResult] = React.useState<{ name: string; error: string | null } | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<"general" | "modsets">("general");

  const editWebhook = webhooks.find((webhook) => webhook.id === editWebhookId) ?? null;
  const deleteWebhook = webhooks.find((webhook) => webhook.id === deleteWebhookId) ?? null;

  const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
  const urlValid = (value: string) => value.trim() === "" || /^https:\/\/\S+$/.test(value.trim());
  const editChanged = editWebhook !== null && (editName.trim() !== editWebhook.name || editWebhookUrl.trim() !== "" || editIsActive !== editWebhook.is_active
    || editModsetIds.length !== editWebhook.modset_ids.length || editWebhook.modset_ids.some(id => !editModsetIds.includes(id)));

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    const name = createName.trim();
    const webhookUrl = createWebhookUrl.trim();
    if (!name || !webhookUrl || !urlValid(webhookUrl)) return;
    setFormError(null);
    await createDiscordWebhook({ name, webhook_url: webhookUrl, is_active: createIsActive, modset_ids: createModsetIds });
    setTestResult(null);
    closeCreate();
  }

  function closeCreate() {
    setShowCreateDialog(false);
    setCreateName("");
    setCreateWebhookUrl("");
    setCreateIsActive(true);
  }

  async function handleEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editWebhook || !editChanged) return;
    const name = editName.trim();
    if (!name || !urlValid(editWebhookUrl)) return;
    setFormError(null);
    await updateDiscordWebhook(editWebhook.id, {
      name,
      webhook_url: editWebhookUrl.trim() ? editWebhookUrl.trim() : undefined,
      is_active: editIsActive,
      modset_ids: editModsetIds,
    });
    setTestResult(null);
    setEditWebhookId(null);
  }

  function renderSilentWarning(active: boolean, selectedIds: number[]) {
    return active && selectedIds.length === 0 && <div className="danger-callout">
      <TriangleAlert className="status-icon warn" size={20} />
      <div>
        <strong>No modsets selected</strong>
        <span>This webhook is active but will never send update alerts.</span>
      </div>
    </div>;
  }

  function renderModsetSelection(selectedIds: number[], setSelectedIds: React.Dispatch<React.SetStateAction<number[]>>) {
    return <div className="dialog-form webhook-modset-picker">
      <div className="webhook-modset-selection-header">
        <div className="webhook-modset-selection-actions">
          <button className="secondary-button compact" disabled={loading || modsets.length === 0} onClick={() => setSelectedIds(modsets.map((modset) => modset.id))} type="button">
            <CheckSquare2 size={16} />
            All
          </button>
          <button className="secondary-button compact" disabled={loading || modsets.length === 0} onClick={() => setSelectedIds([])} type="button">
            <MinusSquare size={16} />
            None
          </button>
        </div>
      </div>
      <MemberChecklist hideLegend legend="Modsets" searchLabel="Find a modset" placeholder="Modset name" empty="No modsets available."
        items={modsets.map(modset => ({ id: modset.id, name: modset.name, badge: modset.has_group_access ? "Group access" : undefined }))}
        selected={selectedIds} disabled={loading} onChange={setSelectedIds} />
    </div>;
  }

  return (
    <>
      <section className="content-section admin-section">
        <div className="section-title-row">
          <h2 className="section-title">Discord webhooks</h2>
          <button
            className="primary-button compact"
            disabled={loading}
            onClick={() => {
              setCreateModsetIds(modsets.map(modset => modset.id));
              setFormError(null);
              setTab("general");
              setShowCreateDialog(true);
              setTestResult(null);
            }}
            type="button"
          >
            <Plus size={18} />
            Add webhook
          </button>
        </div>
        <p className="muted">
          Choose where scheduled mod updates are sent and which modsets trigger notifications.
        </p>

        {webhooks.length > 0 && <table className="modsets-table admin-records-table discord-table" aria-label="Discord webhooks">
          <thead><tr><th scope="col">Webhook</th><th scope="col">Endpoint</th><th scope="col">Actions</th></tr></thead>
          <tbody>
          {webhooks.map((webhook) => (
            <tr key={webhook.id}>
              <td className="modset-name-cell">
                <div className="webhook-row-header">
                  <strong>{webhook.name}</strong>
                  <div className="webhook-row-badges">
                    <span className={`resource-status-badge ${webhook.is_active ? "active" : "inactive"}`}>{webhook.is_active ? "Active" : "Disabled"}</span>
                    <span className="resource-info-badge">
                      {webhook.modset_ids.length === 0
                        ? "0 modsets"
                        : webhook.modset_ids.length === modsets.length
                          ? `All ${modsets.length} modsets`
                          : `${webhook.modset_ids.length} modsets`}
                    </span>
                    {webhook.is_active && webhook.modset_ids.length === 0 && <span className="resource-info-badge audit-badge failure">Sends no alerts</span>}
                  </div>
                </div>
              </td>
              <td><span className="mobile-cell-label">Endpoint</span><span className="muted">{webhook.masked_webhook_url}</span></td>
              <td><RowActions label={`More actions for webhook ${webhook.name}`}>
                <button
                  disabled={loading}
                  onClick={() => {
                    setTestResult(null);
                    setEditName(webhook.name);
                    setEditWebhookUrl("");
                    setEditIsActive(webhook.is_active);
                    setEditModsetIds([...webhook.modset_ids]);
                    setFormError(null);
                    setTab("modsets");
                    setEditWebhookId(webhook.id);
                  }}
                  type="button"
                >
                  <Pencil size={16} />
                  Edit
                </button>
                <button
                  disabled={loading}
                  onClick={() => {
                    setTestResult(null);
                    testDiscordWebhook(webhook.id)
                      .then(() => setTestResult({ name: webhook.name, error: null }))
                      .catch(error => setTestResult({ name: webhook.name, error: message(error, "Discord webhook test failed.") }));
                  }}
                  type="button"
                >
                  <Send size={16} />
                  Test
                </button>
                <button
                  className="modset-delete-action"
                  disabled={loading}
                  onClick={() => {
                    setTestResult(null);
                    setFormError(null);
                    setDeleteWebhookId(webhook.id);
                  }}
                  type="button"
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              </RowActions></td>
            </tr>
          ))}
          </tbody>
        </table>}
        {webhooks.length === 0 && <p className="muted">No Discord webhooks configured yet.</p>}

        {testResult && (testResult.error
          ? <p className="error-box" role="alert">{testResult.name}: {testResult.error}</p>
          : <div className="status-band save-band" role="status">
            <Webhook className="save-band-icon" size={20} />
            <strong>Test sent</strong>
            <span>Webhook test message delivered to {testResult.name}.</span>
          </div>)}
      </section>

      {showCreateDialog && (
        <Dialog title="Add Discord webhook" initialFocusRef={createNameRef} onClose={closeCreate}>
          <form className="dialog-form" onSubmit={event => { handleCreate(event).catch(error => setFormError(message(error, "Could not add webhook."))); }}>
            {formError && <p className="error-box" role="alert">{formError}</p>}
            {renderSilentWarning(createIsActive, createModsetIds)}
            <DialogTabs stableHeight label="Webhook settings" active={tab} onChange={setTab} tabs={[
              { key: "general", label: "General", content: <div className="dialog-form">
                <label>
                  Name
                  <input ref={createNameRef} maxLength={120} value={createName} onChange={(event) => setCreateName(event.target.value)} placeholder="Discord alerts" />
                </label>
                <div className="field-with-hint">
                  <label>
                    Webhook URL
                    <input value={createWebhookUrl} maxLength={1024} onChange={(event) => setCreateWebhookUrl(event.target.value)} placeholder="https://discord.com/api/webhooks/..." aria-describedby="new-webhook-url-hint" aria-invalid={!urlValid(createWebhookUrl)} />
                  </label>
                  <small className="muted" id="new-webhook-url-hint">Must start with https://</small>
                </div>
                <label className="checkbox-row">
                  <input checked={createIsActive} onChange={(event) => setCreateIsActive(event.target.checked)} type="checkbox" />
                  Active
                </label>
              </div> },
              { key: "modsets", label: `Modsets (${createModsetIds.length})`, content: renderModsetSelection(createModsetIds, setCreateModsetIds) },
            ]} />
            <div className="dialog-actions">
              <button className="secondary-button compact" onClick={closeCreate} type="button">
                Cancel
              </button>
              <button className="primary-button compact" disabled={loading || !createName.trim() || !createWebhookUrl.trim() || !urlValid(createWebhookUrl)}>
                Add
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {editWebhook && (
        <Dialog title={`Edit webhook ${editWebhook.name}`} onClose={() => setEditWebhookId(null)}>
          <form className="dialog-form" onSubmit={event => { handleEdit(event).catch(error => setFormError(message(error, "Could not save webhook."))); }}>
            {formError && <p className="error-box" role="alert">{formError}</p>}
            {renderSilentWarning(editIsActive, editModsetIds)}
            <DialogTabs stableHeight focusActive label="Webhook settings" active={tab} onChange={setTab} tabs={[
              { key: "general", label: "General", content: <div className="dialog-form">
                <label>
                  Name
                  <input maxLength={120} value={editName} onChange={(event) => setEditName(event.target.value)} />
                </label>
                <div className="field-with-hint">
                  <label>
                    Webhook URL
                    <input value={editWebhookUrl} maxLength={1024} onChange={(event) => setEditWebhookUrl(event.target.value)} aria-describedby="edit-webhook-url-hint" aria-invalid={!urlValid(editWebhookUrl)} />
                  </label>
                  <small className="muted webhook-current-url" id="edit-webhook-url-hint">Leave empty to keep {editWebhook.masked_webhook_url}. A new URL must start with https://</small>
                </div>
                <label className="checkbox-row">
                  <input checked={editIsActive} onChange={(event) => setEditIsActive(event.target.checked)} type="checkbox" />
                  Active
                </label>
              </div> },
              { key: "modsets", label: `Modsets (${editModsetIds.length})`, content: renderModsetSelection(editModsetIds, setEditModsetIds) },
            ]} />
            <div className="dialog-actions">
              <button className="secondary-button compact" onClick={() => setEditWebhookId(null)} type="button">
                Cancel
              </button>
              <button className="primary-button compact" disabled={loading || !editName.trim() || !urlValid(editWebhookUrl) || !editChanged}>
                Save
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {deleteWebhook && (
        <Dialog title={`Delete webhook ${deleteWebhook.name}`} onClose={() => setDeleteWebhookId(null)}>
          <div className="dialog-form">
            <div className="danger-callout">
              <TriangleAlert className="status-icon warn" size={20} />
              <div>
                <strong>This webhook will stop receiving update alerts.</strong>
                <span>Discord notifications for ARMM will no longer be sent to this target.</span>
              </div>
            </div>
            <p className="muted">
              Delete <strong>{deleteWebhook.name}</strong> permanently?
            </p>
            {formError && <p className="error-box" role="alert">{formError}</p>}
            <div className="dialog-actions">
              <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setDeleteWebhookId(null)} type="button">
                Cancel
              </button>
              <button
                className="secondary-button compact danger-button"
                disabled={loading}
                onClick={() => {
                  setFormError(null);
                  deleteDiscordWebhook(deleteWebhook.id)
                    .then(() => setDeleteWebhookId(null))
                    .catch(error => setFormError(message(error, "Could not delete webhook.")));
                }}
                type="button"
              >
                Delete
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

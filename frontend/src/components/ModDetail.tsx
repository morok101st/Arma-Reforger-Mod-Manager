import React from "react";
import { ChevronRight, Copy, ExternalLink, RefreshCw, Save, Trash2, CheckCircle2, TriangleAlert } from "lucide-react";

import { compareByName, dependencyKey, dependencyTargetsMod, formatDate, UNKNOWN_VALUE } from "../lib/utils";
import type { ChangelogEntry, Dependency, Mod } from "../types";
import { DisclosurePanel, DialogPresence, CustomSelect, Dialog, StatusIcon, statusLabel } from "./common";

const versionMessages = {
  noCopy: "JSON copy requires an installed version.",
  checking: "Checking Workshop and verifying the latest version…",
  loading: "Loading update check status…",
  failed: "Update check failed or was interrupted. Select Check updates to try again.",
  unavailable: "Update check status is unavailable. Reconnecting automatically…",
  completed: "Update check completed.",
  saved: "Installed version saved.",
};

export function ModDetail({
  compactLayout,
  canEdit,
  selected,
  loading,
  refreshState,
  saveState,
  installedVersionEdit,
  setInstalledVersionEdit,
  refreshMod,
  removeMod,
  updateInstalledVersion,
  changelogEntries,
  expandedChangelogVersions,
  toggleChangelogVersion,
  trackedDependencyMatches,
  allTrackedMods,
  openMod,
}: {
  compactLayout: boolean;
  canEdit: boolean;
  selected: Mod;
  loading: boolean;
  refreshState: "idle" | "checking" | "completed" | "failed" | "loading" | "unavailable";
  saveState: "idle" | "saved";
  installedVersionEdit: string;
  setInstalledVersionEdit: (value: string) => void;
  refreshMod: (id: string) => void;
  removeMod: (id: string, options?: { deactivateOrphanDependencies?: boolean }) => void;
  updateInstalledVersion: (nextVersion?: string, options?: { deactivateOrphanDependencies?: boolean }) => void;
  changelogEntries: ChangelogEntry[];
  expandedChangelogVersions: Set<string>;
  toggleChangelogVersion: (version: string) => void;
  trackedDependencyMatches: Map<string, Mod | null>;
  allTrackedMods: Mod[];
  openMod: (id: string) => void;
}) {
  const refreshing = refreshState === "checking";
  const [manualCheck, setManualCheck] = React.useState<{ previousVersion: string | null } | null>(null);
  const latestVersionChanged = Boolean(manualCheck && selected.latest_version
    && refreshState === "completed" && manualCheck.previousVersion !== selected.latest_version);

  React.useEffect(() => {
    if (refreshState === "idle" || refreshState === "failed") setManualCheck(null);
  }, [refreshState]);
  const refreshUnavailable = refreshState === "loading" || refreshState === "unavailable";
  const [showDeleteDialog, setShowDeleteDialog] = React.useState(false);
  const [showDeactivateDialog, setShowDeactivateDialog] = React.useState(false);
  const [idCopied, setIdCopied] = React.useState(false);
  const idCopyTimerRef = React.useRef<number | null>(null);
  const [copyError, setCopyError] = React.useState<string | null>(null);
  const [modJsonCopied, setModJsonCopied] = React.useState(false);
  const modJsonCopiedTimerRef = React.useRef<number | null>(null);
  const normalizedInstalledVersionEdit = installedVersionEdit.trim();
  const currentInstalledVersion = (selected.current_version ?? "").trim();
  const hasInstalledVersionChange = normalizedInstalledVersionEdit !== currentInstalledVersion;
  const installedVersionOptions = React.useMemo(() => {
    const seen = new Set<string>();
    const versions: string[] = [];

    for (const version of selected.versions) {
      if (version.version && !seen.has(version.version)) {
        seen.add(version.version);
        versions.push(version.version);
      }
    }

    if (selected.latest_version && !seen.has(selected.latest_version)) {
      seen.add(selected.latest_version);
      versions.unshift(selected.latest_version);
    }

    if (selected.current_version && !seen.has(selected.current_version)) {
      seen.add(selected.current_version);
      versions.unshift(selected.current_version);
    }

    return [
      { value: "", label: "No installed version" },
      ...versions.map((version) => {
        const markers = [];
        if (version === selected.latest_version) markers.push("Latest");
        if (version === selected.current_version) markers.push("Installed");
        return {
          value: version,
          label: markers.length > 0 ? `${version} (${markers.join(", ")})` : version,
        };
      }),
    ];
  }, [selected.current_version, selected.latest_version, selected.versions]);
  const orphanedDependencyCandidates = React.useMemo(() => {
    const selectedDependencyIds = new Set(
      selected.dependencies
        .map((dependency) => trackedDependencyMatches.get(dependencyKey(dependency)))
        .filter((mod): mod is Mod => Boolean(mod))
        .filter((mod) => mod.dependency_origin)
        .map((mod) => mod.id),
    );
    if (selectedDependencyIds.size === 0) return [];

    return allTrackedMods.filter((mod) => {
      if (!selectedDependencyIds.has(mod.id)) return false;
      return !allTrackedMods.some((candidate) => {
        if (candidate.id === selected.id || candidate.id === mod.id || !candidate.current_version) return false;
        return candidate.dependencies.some((dependency) => dependencyTargetsMod(dependency, mod));
      });
    });
  }, [allTrackedMods, selected, trackedDependencyMatches]);
  const isSettingNoInstalledVersion = hasInstalledVersionChange && normalizedInstalledVersionEdit === "";
  const canCopyModJson = Boolean(currentInstalledVersion);
  const latestVersion = selected.latest_version;
  const showSaved = saveState === "saved" && !hasInstalledVersionChange;
  const feedback = showSaved && (refreshState === "idle" || refreshState === "completed")
    ? "saved" : refreshState === "idle" && !canCopyModJson ? "noCopy" : refreshState;
  const applyLatest = !hasInstalledVersionChange && saveState !== "saved"
    && Boolean(latestVersion && latestVersion !== selected.current_version);

  React.useEffect(() => {
    setIdCopied(false);
    return () => {
      if (idCopyTimerRef.current !== null) window.clearTimeout(idCopyTimerRef.current);
    };
  }, [selected.id]);

  async function copyWorkshopId() {
    setCopyError(null);
    await copyTextToClipboard(selected.id);
    setIdCopied(true);
    if (idCopyTimerRef.current !== null) window.clearTimeout(idCopyTimerRef.current);
    idCopyTimerRef.current = window.setTimeout(() => setIdCopied(false), 1500);
  }

  React.useEffect(() => {
    setModJsonCopied(false);
    setCopyError(null);
  }, [selected.id, selected.current_version]);

  React.useEffect(() => {
    return () => {
      if (modJsonCopiedTimerRef.current !== null) {
        window.clearTimeout(modJsonCopiedTimerRef.current);
      }
    };
  }, []);

  async function copyModJson() {
    if (!canCopyModJson) return;
    const modJson = JSON.stringify(
      {
        modId: selected.id,
        name: selected.name ?? selected.id,
        version: currentInstalledVersion,
      },
      null,
      2,
    );
    setCopyError(null);
    await copyTextToClipboard(modJson);
    setModJsonCopied(true);
    if (modJsonCopiedTimerRef.current !== null) {
      window.clearTimeout(modJsonCopiedTimerRef.current);
    }
    modJsonCopiedTimerRef.current = window.setTimeout(() => {
      setModJsonCopied(false);
      modJsonCopiedTimerRef.current = null;
    }, 1500);
  }

  const versionActions = (
    <>
          {selected.source_url && (
            <a className="action-link" href={selected.source_url} target="_blank" rel="noreferrer">
              <ExternalLink size={18} />
              Workshop
            </a>
          )}
          <button
            className="secondary-button compact"
            onClick={() => {
              setManualCheck({ previousVersion: selected.latest_version ?? null });
              refreshMod(selected.id);
            }}
            disabled={loading || refreshUnavailable || refreshing || !canEdit}
            aria-busy={refreshing}
            title={canEdit ? undefined : "You need write access to check for updates."}
          >
            <RefreshCw className={refreshing ? "refresh-spin" : undefined} size={18} />
            {refreshing ? "Checking…" : "Check updates"}
          </button>
    </>
  );
  const removeAction = canEdit && !selected.parent_modset_id && (
    <button className="secondary-button compact danger-button mod-remove-action" type="button"
      onClick={() => setShowDeleteDialog(true)} disabled={loading}
      title={selected.delete_blocked ? "This mod is required by other tracked mods." : "Remove from this modset"}>
      <Trash2 size={16} /> Remove mod
    </button>
  );

  return (
    <article className="mod-detail">
      <span className="mod-detail-bracket" key={selected.id} aria-hidden="true" />
      <header className="mod-detail-header">
        <div>
          <h1 className="view-title">{selected.name ?? "Unnamed mod"}</h1>
          <div className="mod-identifier"><span>Workshop ID</span><code>{selected.id}</code>
            <button className="icon-button mod-id-copy" type="button" onClick={() => copyWorkshopId().catch(() => setCopyError("Could not copy Workshop ID. Check clipboard access and try again."))} aria-label="Copy Workshop ID" title={idCopied ? "Copied" : "Copy Workshop ID"}>
              {idCopied ? <CheckCircle2 className="copy-confirmation-icon" size={16} aria-hidden="true" /> : <Copy size={16} />}
            </button><span className="mod-id-feedback" role="status">{idCopied ? "Copied" : ""}</span>
          </div>
          <dl className="mod-header-metadata" aria-label="Technical details">
            <div><dt>Game version</dt><dd>{selected.game_version ?? UNKNOWN_VALUE}</dd></div>
            <div><dt>Size</dt><dd>{selected.size ?? UNKNOWN_VALUE}</dd></div>
            <div><dt>Last checked</dt><dd>{formatDate(selected.last_checked) ?? UNKNOWN_VALUE}</dd></div>
          </dl>
        </div>
        {!compactLayout && <div className="actions">{versionActions}{removeAction}</div>}
      </header>

      <DialogPresence>{showDeleteDialog && (
        <Dialog title="Remove mod" onClose={() => setShowDeleteDialog(false)}>
          <div className="dialog-form">
            {Boolean(selected.child_modsets_count) && <p className="error-box">Removing this parent mod also removes it from {selected.child_modsets_count} {selected.child_modsets_count === 1 ? "child modset" : "child modsets"}. Their export order for other mods stays unchanged.</p>}
            {selected.delete_blocked ? (
              <>
                <div className="danger-callout">
                  <TriangleAlert className="status-icon warn" size={20} />
                  <div>
                    <strong>This mod is still required by other tracked mods.</strong>
                    <span>
                      <strong>{selected.name ?? selected.id}</strong> cannot be removed while it is still required.
                    </span>
                    {selected.blocking_dependents.length > 0 && (
                      <span>Required by: {selected.blocking_dependents.map((mod) => mod.name ?? mod.id).join(", ")}</span>
                    )}
                  </div>
                </div>
                <div className="dialog-actions">
                  <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setShowDeleteDialog(false)} type="button">
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="muted">
                  Remove <strong>{selected.name ?? selected.id}</strong> from this modset?
                </p>
                {orphanedDependencyCandidates.length > 0 && (
                  <div className="danger-callout">
                    <TriangleAlert className="status-icon warn" size={20} />
                    <div>
                      <strong>Dependency follow-up detected.</strong>
                      <span>
                        These dependency mods are no longer required by any other installed tracked mod after removing{" "}
                        <strong>{selected.name ?? selected.id}</strong>.
                      </span>
                      <span>{orphanedDependencyCandidates.map((mod) => mod.name ?? mod.id).join(", ")}</span>
                    </div>
                  </div>
                )}
                <div className="dialog-actions">
                  <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setShowDeleteDialog(false)} type="button">
                    Cancel
                  </button>
                  {orphanedDependencyCandidates.length > 0 && (
                    <>
                      <button
                        className="secondary-button compact danger-button"
                        disabled={loading || !canEdit}
                        onClick={() => {
                          setShowDeleteDialog(false);
                          removeMod(selected.id, { deactivateOrphanDependencies: false });
                        }}
                        type="button"
                      >
                        Remove only this mod
                      </button>
                      <button
                        className="secondary-button compact danger-button"
                        disabled={loading || !canEdit}
                        onClick={() => {
                          setShowDeleteDialog(false);
                          removeMod(selected.id, { deactivateOrphanDependencies: true });
                        }}
                        type="button"
                      >
                        Remove and deactivate dependencies
                      </button>
                    </>
                  )}
                  {orphanedDependencyCandidates.length === 0 && (
                    <button
                      className="secondary-button compact danger-button"
                      disabled={loading || !canEdit}
                      onClick={() => {
                        setShowDeleteDialog(false);
                        removeMod(selected.id, { deactivateOrphanDependencies: false });
                      }}
                      type="button"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}</DialogPresence>

      <DialogPresence>{showDeactivateDialog && (
        <Dialog title="Dependency follow-up" onClose={() => setShowDeactivateDialog(false)}>
          <div className="dialog-form">
            {orphanedDependencyCandidates.length > 0 ? (
              <>
                <div className="danger-callout">
                  <TriangleAlert className="status-icon warn" size={20} />
                  <div>
                    <strong>Set dependent mods to No installed version as well?</strong>
                    <span>
                      These dependency mods are no longer required by any other installed tracked mod after changing{" "}
                      <strong>{selected.name ?? selected.id}</strong> to <strong>No installed version</strong>.
                    </span>
                    <span>{orphanedDependencyCandidates.map((mod) => mod.name ?? mod.id).join(", ")}</span>
                  </div>
                </div>
                <div className="dialog-actions">
                  <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setShowDeactivateDialog(false)} type="button">
                    Cancel
                  </button>
                  <button
                    className="secondary-button compact"
                    disabled={loading || !canEdit}
                    onClick={() => {
                      setShowDeactivateDialog(false);
                      updateInstalledVersion("", { deactivateOrphanDependencies: false });
                    }}
                    type="button"
                  >
                    Keep dependencies installed
                  </button>
                  <button
                    className="primary-button compact"
                    disabled={loading || !canEdit}
                    onClick={() => {
                      setShowDeactivateDialog(false);
                      updateInstalledVersion("", { deactivateOrphanDependencies: true });
                    }}
                    type="button"
                  >
                    Deactivate dependencies too
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="muted">
                  Set <strong>{selected.name ?? selected.id}</strong> to <strong>No installed version</strong>?
                </p>
                <div className="dialog-actions">
                  <button className="secondary-button compact" data-dialog-initial-focus onClick={() => setShowDeactivateDialog(false)} type="button">
                    Cancel
                  </button>
                  <button
                    className="primary-button compact"
                    disabled={loading || !canEdit}
                    onClick={() => {
                      setShowDeactivateDialog(false);
                      updateInstalledVersion("", { deactivateOrphanDependencies: false });
                    }}
                    type="button"
                  >
                    Confirm
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}</DialogPresence>
      <section className="mod-version-section" aria-label="Versions">
        {Boolean(selected.child_modsets_count) && <p className="muted">This is a parent modset. Installed version changes also apply to {selected.child_modsets_count} {selected.child_modsets_count === 1 ? "child modset" : "child modsets"}.</p>}
        <div className={`mod-version-status ${selected.status.toLowerCase()}`}>
          <StatusIcon status={selected.status} />
          <strong>{statusLabel(selected.status)}</strong>
        </div>
        <div className="mod-version-comparison">
          <div><span>Installed version</span><strong className={selected.current_version ? undefined : "version-unavailable"}>{selected.current_version ?? "Not installed"}</strong></div>
          <div><span>{selected.metadata_refresh_pending ? "Latest version · Checking…" : "Latest version"}</span><strong className={latestVersionChanged ? "latest-version-highlight" : selected.latest_version ? undefined : "version-unavailable"}>{selected.latest_version ?? "Unavailable"}</strong></div>
        </div>
        {compactLayout && <div className="mod-version-actions">{versionActions}</div>}
      <div className="version-editor">
        {selected.parent_modset_id && <>
          <div className="mod-inheritance-note">
            <span>Installed version inherited from</span>
            <span>{selected.parent_modset_name ?? "Parent modset"}</span>
          </div>
          <a className="action-link version-action" href={`?modset=${selected.parent_modset_id}&mod=${encodeURIComponent(selected.id)}`}>
            Open parent
          </a>
        </>}
        {canEdit && !selected.parent_modset_id && <>
        <label>
          Set installed version
          <CustomSelect<string>
            value={installedVersionEdit}
            options={installedVersionOptions}
            onChange={setInstalledVersionEdit}
            disabled={loading || !canEdit}
            ariaLabel="Installed version"
          />
        </label>
        <button
          className="primary-button compact version-action"
          disabled={loading || (!hasInstalledVersionChange && !applyLatest)}
          onClick={() => {
            if (isSettingNoInstalledVersion) {
              setShowDeactivateDialog(true);
              return;
            }
            updateInstalledVersion(applyLatest ? latestVersion ?? undefined : undefined);
          }}
          type="button"
        >
          {showSaved ? <CheckCircle2 className="copy-confirmation-icon" size={18} /> : <Save size={18} />}
          {applyLatest ? "Set to latest" : "Save version"}
        </button>
        </>}
        <button
          className="secondary-button compact mod-copy-action"
          disabled={loading || !canCopyModJson}
          onClick={() => copyModJson().catch(() => setCopyError("Could not copy JSON. Check clipboard access and try again."))}
          title={canCopyModJson ? "Copy mod JSON to clipboard" : versionMessages.noCopy}
          type="button"
        >
          {modJsonCopied ? <CheckCircle2 className="copy-confirmation-icon" size={18} aria-hidden="true" /> : <Copy size={18} />}
          Copy JSON
        </button>
        <span className="mod-json-feedback" role="status">{modJsonCopied ? "JSON copied" : ""}</span>
      </div>
        {copyError && <p className="error-box" role="alert">{copyError}</p>}
        <div className="version-feedback" role="status" aria-atomic="true">
          {Object.entries(versionMessages).map(([state, message]) => (
            <p key={state} className="mod-feedback" aria-hidden={feedback !== state}>
              {state === "checking" && <RefreshCw className={refreshing ? "refresh-spin" : undefined} size={16} />}
              {(state === "saved" || state === "completed") && <CheckCircle2 size={16} />}
              {message}
            </p>
          ))}
        </div>
      </section>

      {selected.summary && <section className="mod-description"><h2 className="section-title">About this mod</h2><p>{selected.summary}</p></section>}
      <div className="mod-relationships">
      <section className="content-section">
        <h2 className="section-title">Dependencies <span className="section-count">{selected.dependencies.length}</span></h2>
        {selected.dependencies.length > 0 ? (
          <div className="chips">
            {[...selected.dependencies].sort(compareByName).map((dependency) => {
              const trackedDependency = trackedDependencyMatches.get(dependencyKey(dependency));
              return trackedDependency ? (
                <button key={dependencyKey(dependency)} onClick={() => openMod(trackedDependency.id)} type="button">
                  {dependency.name}
                </button>
              ) : (
                <span key={dependencyKey(dependency)}>{dependency.name}</span>
              );
            })}
          </div>
        ) : (
          <p className="muted">No dependencies detected.</p>
        )}
      </section>

      <section className="content-section">
        <h2 className="section-title">Required by <span className="section-count">{selected.dependents.length}</span></h2>
        {selected.dependents.length > 0 ? (
          <div className="chips">
            {[...selected.dependents].sort(compareByName).map((dependent) => (
              <button key={dependent.id} onClick={() => openMod(dependent.id)} type="button">
                {dependent.name ?? dependent.id}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">No tracked mods depend on this mod.</p>
        )}
      </section>

      </div>
      <section className="content-section mod-changelog">
        <h2 className="section-title">Changelog</h2>
        {changelogEntries.length > 0 ? (
          <div className="changelog-list">
            {changelogEntries.map((entry) => (
              <ChangelogItem
                key={entry.version}
                entry={entry}
                expanded={expandedChangelogVersions.has(entry.version)}
                toggleChangelogVersion={toggleChangelogVersion}
              />
            ))}
          </div>
        ) : (
          <p className="muted">No changelog stored.</p>
        )}
      </section>

      {compactLayout && removeAction && <footer className="mod-detail-footer">{removeAction}</footer>}
    </article>
  );
}

function ChangelogItem({
  entry,
  expanded,
  toggleChangelogVersion,
}: {
  entry: ChangelogEntry;
  expanded: boolean;
  toggleChangelogVersion: (version: string) => void;
}) {
  const contentId = React.useId();
  return (
    <article className="changelog-entry">
      <button className="changelog-toggle" aria-expanded={expanded} aria-controls={contentId} onClick={() => toggleChangelogVersion(entry.version)} type="button">
        <ChevronRight className="disclosure-chevron" size={18} aria-hidden="true" />
        <span className="changelog-heading">
          <strong>{entry.version}</strong>
          <small>Last modified {formatDate(entry.lastModifiedAt) ?? UNKNOWN_VALUE}</small>
        </span>
      </button>
      <DisclosurePanel className="changelog-disclosure" id={contentId} expanded={expanded}>
          <div className="changelog-lines">
            {entry.lines.length > 0 ? entry.lines.map((line, index) => (
              <p className={line.endsWith(":") ? "changelog-label" : ""} key={`${entry.version}-${index}`}>
                {line}
              </p>
            )) : <p className="muted">No notes for this version.</p>}
          </div>
      </DisclosurePanel>
    </article>
  );
}

async function copyTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.setAttribute("readonly", "");
  textArea.style.left = "-9999px";
  textArea.style.position = "fixed";
  document.body.appendChild(textArea);
  textArea.select();
  try {
    if (!document.execCommand("copy")) throw new Error("Clipboard copy failed");
  } finally {
    document.body.removeChild(textArea);
  }
}

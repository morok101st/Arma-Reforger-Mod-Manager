import React from "react";
import type { LoadState } from "../hooks/useLoadState";
import { useRevealDashboardSection } from "../hooks/useRevealDashboardSection";
import { ResourceStatus } from "./ResourceStatus";
import { Activity, ArrowRight, ChevronDown, Plus } from "lucide-react";

import { formatDate, formatScheduleTime, getDashboardStats, modsetActivitySummary, UNKNOWN_VALUE } from "../lib/utils";
import type { Mod, ModsetActivity, ModStatusFilter, SchedulerStatus } from "../types";
import { Info, StatusIcon } from "./common";
import { ExportOrderSection } from "./ExportOrderSection";
import { getModsetSize } from "../lib/modsetSize";

export function Dashboard({
  compactLayout,
  activityLoad,
  schedulerLoad,
  onFilterStatus,
  canEdit,
  mods,
  modsetActivity,
  schedulerStatus,
  openMod,
  activeModsetName,
  loading,
  onAddMod,
  modsetActivityPage,
  canPageBackModsetActivity,
  canPageForwardModsetActivity,
  previousModsetActivityPage,
  nextModsetActivityPage,
  updateExportOrder,
}: {
  compactLayout: boolean;
  activityLoad: LoadState;
  schedulerLoad: LoadState;
  onFilterStatus: (status: ModStatusFilter) => void;
  canEdit: boolean;
  mods: Mod[];
  modsetActivity: ModsetActivity[];
  schedulerStatus: SchedulerStatus | null;
  openMod: (id: string) => void;
  activeModsetName: string;
  loading: boolean;
  onAddMod: () => void;
  modsetActivityPage: number;
  canPageBackModsetActivity: boolean;
  canPageForwardModsetActivity: boolean;
  previousModsetActivityPage: () => void;
  nextModsetActivityPage: () => void;
  updateExportOrder: (modIds: string[]) => Promise<void>;
}) {
  const stats = React.useMemo(() => getDashboardStats(mods), [mods]);
  const modsetSize = React.useMemo(() => getModsetSize(mods), [mods]);
  const trackedModIds = React.useMemo(() => new Set(mods.map((mod) => mod.id)), [mods]);
  const [isActivityExpanded, setIsActivityExpanded] = React.useState(false);
  const [showAllAttention, setShowAllAttention] = React.useState(false);
  const attentionListId = React.useId();
  const attentionPreviewSize = 6;
  const renderAttentionMod = (mod: Mod) => (
    <button key={mod.id} onClick={() => openMod(mod.id)} type="button">
      <StatusIcon status={mod.status} />
      <span>
        <strong>{mod.name ?? mod.id}</strong>
        <small>{mod.current_version ?? "No installed version"} / {mod.latest_version ?? UNKNOWN_VALUE}</small>
      </span>
      <ArrowRight size={16} className="dashboard-row-arrow" aria-hidden="true" />
    </button>
  );
  const activityContentId = React.useId();
  const activityRef = useRevealDashboardSection(isActivityExpanded);
  const sizeHintId = React.useId();
  const [showSizeHint, setShowSizeHint] = React.useState(false);
  React.useEffect(() => {
    if (!showSizeHint) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") setShowSizeHint(false); };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [showSizeHint]);

  const metrics = (
    <>
      <div className="dashboard-stats">
        <Info label="Tracked mods" value={String(stats.total)} />
        <Info label="Dependency links" value={String(stats.dependencyLinks)} />
        <div className="info modset-size" tabIndex={0} aria-describedby={sizeHintId}
          onMouseEnter={() => setShowSizeHint(true)} onMouseLeave={() => setShowSizeHint(false)}
          onFocus={() => setShowSizeHint(true)} onBlur={() => setShowSizeHint(false)}>
          <span>Estimated size</span>
          <strong>{modsetSize.value}</strong>
          {modsetSize.detail && <small>{modsetSize.detail.trim()}</small>}
          <p id={sizeHintId} role="tooltip" className="modset-size-tooltip" aria-hidden={!showSizeHint}>
            Workshop metadata for mods with an installed version; actual disk usage may differ.
          </p>
        </div>
        <Info
          label="Auto schedule"
          value={
            schedulerLoad.error ? "Unavailable" : !schedulerLoad.loaded ? "Loading…" : schedulerStatus
              ? `${schedulerStatus.automatic_run_times.map(formatScheduleTime).join(" / ")} (${schedulerStatus.scheduler_timezone})`
              : null
          }
        />
      </div>

      <ResourceStatus state={schedulerLoad} label="update schedule" />
    </>
  );

  return (
    <>
      <header className="dashboard-hero">
        <div>
          <h1 className="view-title">Overview</h1>
        </div>
      </header>

      {mods.length === 0 ? <div className="modsets-empty overview-empty">
        <h2 className="section-title">No mods yet</h2>
        <p className="muted">{canEdit ? "Add a mod to start the first version check." : "This modset is empty."}</p>
        {canEdit && <button className="primary-button compact" type="button" disabled={loading} onClick={onAddMod}><Plus size={16} />Add mod</button>}
      </div> : <>
      {!compactLayout && metrics}

      <div className="dashboard-grid">
        <section className="dashboard-card version-health-card">
          <h2 className="section-title">Version health</h2>
          <div className="health-distribution" aria-hidden="true">
            <span className="health-fill ok" style={{ flexGrow: stats.upToDate }} />
            <span className="health-fill warn" style={{ flexGrow: stats.updateAvailable }} />
            <span className="health-fill neutral" style={{ flexGrow: stats.notInstalled }} />
            <span className="health-fill unknown" style={{ flexGrow: stats.unknown }} />
          </div>
          <div className="health-summary-grid">
            <HealthSummary onClick={() => onFilterStatus("UP_TO_DATE")} label="Up to date" value={stats.upToDate} total={stats.total} tone="ok" />
            <HealthSummary onClick={() => onFilterStatus("UPDATE_AVAILABLE")} label="Update available" value={stats.updateAvailable} total={stats.total} tone="warn" />
            <HealthSummary onClick={() => onFilterStatus("NOT_INSTALLED")} label="No installed version" value={stats.notInstalled} total={stats.total} tone="neutral" />
            <HealthSummary onClick={() => onFilterStatus("UNKNOWN")} label="No latest version" value={stats.unknown} total={stats.total} tone="unknown" />
          </div>
        </section>

        <section className="dashboard-card priority-card">
          <div className="section-title-row attention-heading">
            <h2 className="section-title">Needs attention <span className="section-count">{stats.attentionMods.length}</span></h2>
            {stats.attentionMods.length > attentionPreviewSize && (
              <button type="button" className="secondary-button compact attention-toggle"
                aria-controls={attentionListId} aria-expanded={showAllAttention}
                onClick={() => setShowAllAttention(expanded => !expanded)}>
                <ChevronDown className="disclosure-chevron" size={16} aria-hidden="true" />
                {showAllAttention ? "Show fewer" : "Show all"}
              </button>
            )}
          </div>
          {stats.attentionMods.length > 0 ? (
            <div className="compact-list" id={attentionListId}>
              {stats.attentionMods.slice(0, attentionPreviewSize).map(renderAttentionMod)}
              {stats.attentionMods.length > attentionPreviewSize && (
                <div className="dashboard-disclosure attention-extra" inert={!showAllAttention} aria-hidden={!showAllAttention}>
                  <div>{stats.attentionMods.slice(attentionPreviewSize).map(renderAttentionMod)}</div>
                </div>
              )}
            </div>
          ) : (
            <p className="muted">No updates or missing latest versions to review.</p>
          )}
        </section>

        <section className="dashboard-card recent-card">
          <h2 className="section-title">Recently checked</h2>
          {stats.recentlyChecked.length > 0 ? (
            <div className="compact-list">
              {stats.recentlyChecked.map((mod) => (
                <button key={mod.id} onClick={() => openMod(mod.id)} type="button">
                  <Activity size={20} aria-hidden="true" />
                  <span>
                    <strong>{mod.name ?? mod.id}</strong>
                    <small>{formatDate(mod.last_checked)}</small>
                  </span>
                  <ArrowRight size={16} className="dashboard-row-arrow" aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">No crawl timestamp stored yet.</p>
          )}
        </section>
      </div>

      {compactLayout && metrics}

      {canEdit && <ExportOrderSection
        activeModsetName={activeModsetName}
        mods={mods}
        loading={loading}
        updateExportOrder={updateExportOrder}
      />}
      </>}

      <section className="dashboard-card activity-card">
        <div className="section-title-row">
          <h2 className="section-title">Modset changes</h2>
          <button
            aria-controls={activityContentId}
            aria-expanded={isActivityExpanded}
            className="secondary-button compact"
            onClick={() => setIsActivityExpanded((current) => !current)}
            type="button"
          >
            <ChevronDown className="disclosure-chevron" size={16} aria-hidden="true" />
            {isActivityExpanded ? "Collapse" : "Expand"}
          </button>
        </div>
        <div ref={activityRef} className="dashboard-disclosure" id={activityContentId} inert={!isActivityExpanded} aria-hidden={!isActivityExpanded}>
          <div>
            <ResourceStatus state={activityLoad} label="modset changes" />
            {activityLoad.loaded && !activityLoad.error && <>
            {modsetActivity.length > 0 ? (
              <div className="compact-list activity-list">
                {modsetActivity.map((entry) => {
                  const canOpen = !!entry.entity_id && trackedModIds.has(entry.entity_id);
                  const content = (
                    <>
                      <Activity className="activity-entry-icon" size={18} />
                      <small className="activity-entry-summary">{modsetActivitySummary(entry)}</small>
                      <time className="activity-entry-time" dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                    </>
                  );

                  return canOpen ? (
                    <button key={entry.id} onClick={() => openMod(entry.entity_id!)} type="button">
                      {content}
                    </button>
                  ) : (
                    <div key={entry.id} className="compact-list-entry static">
                      {content}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="muted">No modset changes recorded.</p>
            )}
            <div className="list-pagination">
              <span className="muted">{`Page ${modsetActivityPage + 1}`}</span>
              <div className="dialog-actions">
                <button className="secondary-button compact" disabled={activityLoad.loading || !canPageBackModsetActivity} onClick={previousModsetActivityPage} type="button">
                  Previous
                </button>
                <button className="secondary-button compact" disabled={activityLoad.loading || !canPageForwardModsetActivity} onClick={nextModsetActivityPage} type="button">
                  Next
                </button>
              </div>
            </div>
            </>}
          </div>
        </div>
      </section>
    </>
  );
}

function HealthSummary({ onClick, label, value, total, tone }: { onClick: () => void; label: string; value: number; total: number; tone: "ok" | "warn" | "neutral" | "unknown" }) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0;

  return (
    <button type="button" onClick={onClick} className={`health-summary ${tone}`}>
      <span className={`health-fill health-key ${tone}`} aria-hidden="true" />
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{percent}%</small>
      <ArrowRight className="health-filter-arrow" size={14} aria-hidden="true" />
    </button>
  );
}

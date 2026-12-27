import React from "react";
import type { LoadState } from "../hooks/useLoadState";
import { ResourceStatus } from "./ResourceStatus";
import { Home, GitFork, Lock, Pin, SlidersHorizontal, X } from "lucide-react";
import { CustomSelect, StatusIcon, UNKNOWN_VALUE } from "./common";
import type { Mod, ModStatusFilter, SortMode } from "../types";

const statusOptions: { value: ModStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "UP_TO_DATE", label: "Up to date" },
  { value: "UPDATE_AVAILABLE", label: "Update available" },
  { value: "NOT_INSTALLED", label: "No installed version" },
  { value: "UNKNOWN", label: "No latest version" },
];

export function Sidebar({
  releaseInfo,
  loadState,
  isMobileDrawerOpen,
  loading,
  showDashboard,
  showModsetAdmin,
  showUserAdmin,
  searchQuery,
  statusFilter,
  filterCue,
  sortMode,
  isChildModset,
  childModsFirst,
  onChildModsFirstChange,
  mods,
  totalModsCount,
  selectedModId,
  onShowDashboard,
  onSearchChange,
  onStatusFilterChange,
  onSortChange,
  onOpenMod,
  onClose,
}: {
  releaseInfo: React.ReactNode;
  loadState: LoadState;
  isChildModset: boolean;
  childModsFirst: boolean;
  onChildModsFirstChange: (value: boolean) => void;
  isMobileDrawerOpen: boolean; loading: boolean; showDashboard: boolean; showModsetAdmin: boolean; showUserAdmin: boolean;
  searchQuery: string; statusFilter: ModStatusFilter; filterCue: number; sortMode: SortMode; mods: Mod[]; totalModsCount: number; selectedModId: string | null;
  onShowDashboard: () => void; onSearchChange: (value: string) => void; onStatusFilterChange: (value: ModStatusFilter) => void;
  onSortChange: (value: SortMode) => void; onOpenMod: (id: string) => void; onClose: () => void;
}) {
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const filtersId = React.useId();
  const filterToggle = React.useRef<HTMLButtonElement>(null);
  const activeFilter = React.useRef<HTMLButtonElement>(null);
  const lastFilterCue = React.useRef(filterCue);

  React.useEffect(() => {
    if (filterCue === lastFilterCue.current) return;
    lastFilterCue.current = filterCue;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const filter = activeFilter.current;
    if (!filter) return;
    const cue = filter.animate([
      { backgroundColor: "var(--md-sys-color-primary-container)", offset: 0 },
      { backgroundColor: "var(--md-sys-color-primary-container)", offset: .35 },
      { backgroundColor: getComputedStyle(filter).backgroundColor },
    ], { duration: 950, easing: "ease-out" });
    return () => cue.cancel();
  }, [filterCue]);
  const activeFilterLabel = statusOptions.find(({ value }) => value === statusFilter)?.label;
  const modRowRefs = React.useRef(new Map<string, HTMLButtonElement>());
  const revealedModId = React.useRef<string | null>(null);
  const deleteBlockedTitle = React.useCallback((mod: Mod) => {
    const names = mod.blocking_dependents.map((dependent) => dependent.name ?? dependent.id).filter(Boolean);
    return names.length > 0 ? `Required by: ${names.join(", ")}` : "Required by another tracked mod";
  }, []);
  React.useEffect(() => {
    if (!selectedModId || showDashboard || showModsetAdmin || showUserAdmin) {
      revealedModId.current = null;
      return;
    }

    if (revealedModId.current === selectedModId) return;
    revealedModId.current = null;

    const node = modRowRefs.current.get(selectedModId);
    if (!node) {
      return;
    }

    node.scrollIntoView({ block: "nearest", inline: "nearest" });
    revealedModId.current = selectedModId;
  }, [selectedModId, showDashboard, showModsetAdmin, showUserAdmin, mods]);


  return <section className={`sidebar ${isMobileDrawerOpen ? "drawer-open" : ""}`} aria-label="Mod management" role={isMobileDrawerOpen ? "dialog" : undefined} aria-modal={isMobileDrawerOpen || undefined}>
    <button className="icon-button drawer-close" onClick={onClose} type="button" aria-label="Close mod list"><X size={18} /></button>
    <div className="mod-browser-heading"><h2>Mods {loadState.loaded && !loadState.error && <span>{totalModsCount}</span>}</h2>
      <div className="mod-browser-actions">
        <button className="icon-button" type="button" onClick={onShowDashboard} disabled={showDashboard} aria-label="Back to overview" title="Back to overview"><Home size={18} /></button>
        <button ref={filterToggle} className="icon-button" type="button" aria-label="Show filters" aria-controls={filtersId} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={18} /></button>
      </div>
    </div>
    <label className="mod-search">Search mods<input type="search" value={searchQuery} onChange={event => onSearchChange(event.target.value)} placeholder="Name or Workshop ID"
      onKeyDown={event => {
        // Escape clears the search first; a second Escape closes the drawer.
        if (event.key !== "Escape" || !searchQuery) return;
        event.preventDefault();
        event.stopPropagation();
        onSearchChange("");
      }} /></label>
    {isChildModset && <label className="checkbox-row child-mods-first" title="Show this child modset’s own mods before inherited parent mods. Sort by applies within each group."><input type="checkbox" checked={childModsFirst} onChange={event => onChildModsFirstChange(event.target.checked)} />Child mods first</label>}
    <div id={filtersId} className="browser-filters" inert={!filtersOpen} aria-hidden={!filtersOpen}>
      <div>
      <div className="filter-row">
        <label>
          Filter
          <CustomSelect<ModStatusFilter>
            value={statusFilter}
            options={statusOptions}
            onChange={onStatusFilterChange}
            ariaLabel="Filter by status"
          />
        </label>
        <fieldset className="browser-sort">
          <legend>Sort by</legend>
          <div className="browser-sort-options">
            {([
              { value: "updates", label: "Updates first" },
              { value: "name", label: "Name" },
            ] as const).map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={sortMode === value} onClick={() => onSortChange(value)}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      </div>
    </div>
    <ResourceStatus state={loadState} label="mods" announce={false} />
    {loadState.loaded && !loadState.error && <>
    <div className="browser-results">
      <p className="browser-result-count" aria-live="polite">{mods.length} of {totalModsCount} mods</p>
      {statusFilter !== "all" && (
        <button ref={activeFilter} className="browser-active-filter" type="button" aria-label={`Clear filter: ${activeFilterLabel}`} onClick={() => { onStatusFilterChange("all"); filterToggle.current?.focus(); }}>
          {activeFilterLabel}<X size={14} aria-hidden="true" />
        </button>
      )}
    </div>

      <div className="mod-list">
        {mods.map((mod, index) => (
          <button
            key={mod.id}
            ref={(node) => {
              if (node) {
                modRowRefs.current.set(mod.id, node);
              } else {
                modRowRefs.current.delete(mod.id);
              }
            }}
            className={`mod-row ${!showDashboard && !showModsetAdmin && !showUserAdmin && selectedModId === mod.id ? "active" : ""}`}
            onClick={() => onOpenMod(mod.id)}
            aria-current={!showDashboard && !showModsetAdmin && !showUserAdmin && selectedModId === mod.id ? "page" : undefined}
            onKeyDown={event => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              const next = mods[index + (event.key === "ArrowDown" ? 1 : -1)];
              if (!next) return;
              modRowRefs.current.get(next.id)?.focus({ preventScroll: true });
              onOpenMod(next.id);
            }}
          >
            <StatusIcon status={mod.status} />
            <span>
              <strong>{mod.name ?? mod.id}</strong>
              <small>
                {mod.current_version ?? "No installed version"} / {mod.latest_version ?? UNKNOWN_VALUE}
                {mod.dependencies.length > 0 && <span className="relation-count">{mod.dependencies.length} deps</span>}
                {mod.dependents.length > 0 && <span className="relation-count">{mod.dependents.length} req</span>}
              </small>
            </span>
            <span className="mod-row-icons">
              {mod.delete_blocked && (
                <span className="mod-row-lock-wrap" title={deleteBlockedTitle(mod)}>
                  <Lock className="mod-row-lock" size={14} />
                </span>
              )}
              {mod.pinned && <Pin size={14} />}
              {mod.parent_modset_id && (
                <span className="mod-row-inherited" role="img" aria-label={`Inherited from ${mod.parent_modset_name ?? "parent modset"}`} title={`Inherited from ${mod.parent_modset_name ?? "parent modset"}. Installed version is managed there.`}>
                  <GitFork size={16} aria-hidden="true" />
                </span>
              )}
            </span>
          </button>
        ))}
        {totalModsCount === 0 && <p className="empty">No mods tracked yet.</p>}
        {totalModsCount > 0 && mods.length === 0 && <p className="empty">No mods match the current filters.</p>}
      </div>
    </>}
    {releaseInfo}
  </section>;
}

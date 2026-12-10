import React from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronsDown, ChevronsUp, GitFork, GripVertical, RotateCcw, TriangleAlert } from "lucide-react";

import type { Mod } from "../types";
import { compareExportOrder } from "../lib/utils";

export function ExportOrderSection({
  activeModsetName,
  mods,
  loading,
  error,
  updateExportOrder,
}: {
  activeModsetName: string;
  mods: Mod[];
  loading: boolean;
  error: string | null;
  updateExportOrder: (modIds: string[]) => Promise<void>;
}) {
  const followsParent = mods.some(mod => mod.order_mode === "parent");
  const [highlight, setHighlight] = React.useState<{ id: string; reveal: boolean } | null>(null);
  const [draggedMod, setDraggedMod] = React.useState<{ id: string; mods: Mod[] } | null>(null);
  const [dropTarget, setDropTarget] = React.useState<{ id: string; after: boolean } | null>(null);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const highlightTimerRef = React.useRef<number | null>(null);
  const contentId = React.useId();
  const tableRef = React.useRef<HTMLDivElement>(null);
  const pendingMove = React.useRef<{
    modsetName: string;
    rows: { id: string; top: number; index: number }[];
  } | null>(null);
  const exportOrderMods = React.useMemo(
    () =>
      mods
        .filter((mod) => Boolean((mod.current_version ?? "").trim()))
        .sort(compareExportOrder),
    [mods],
  );

  React.useEffect(() => {
    setHighlight(null);
  }, [activeModsetName]);

  React.useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  React.useLayoutEffect(() => {
    const move = pendingMove.current;
    const table = tableRef.current;
    if (!move || !table || move.modsetName !== activeModsetName) return;
    if (!move.rows.every(row => exportOrderMods[row.index]?.id === row.id)) return;
    pendingMove.current = null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const tableTop = table.getBoundingClientRect().top;
    const rows = move.rows.map(row => {
      const element = table.querySelector<HTMLElement>(`[data-export-mod="${CSS.escape(row.id)}"]`);
      element?.getAnimations().find(animation => animation.id === "export-order-move")?.cancel();
      const distance = element ? row.top - (element.getBoundingClientRect().top - tableTop) : 0;
      return { element, distance };
    });
    for (const { element, distance } of rows) {
      if (!element || Math.abs(distance) < 1) continue;
      const animation = element.animate(
        [{ transform: `translateY(${distance}px)` }, { transform: "translateY(0)" }],
        { duration: 180, easing: "cubic-bezier(.16, 1, .3, 1)" },
      );
      animation.id = "export-order-move";
    }
  }, [activeModsetName, exportOrderMods]);

  React.useLayoutEffect(() => {
    if (!highlight?.reveal) return;
    tableRef.current?.querySelector(`[data-export-mod="${CSS.escape(highlight.id)}"]`)
      ?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [highlight]);

  async function handleMoveMod(modId: string, targetIndex: number, animateAdjacent = false, reveal = !animateAdjacent) {
    const currentIndex = exportOrderMods.findIndex((mod) => mod.id === modId);
    if (currentIndex < 0) return;
    const boundedTargetIndex = Math.max(0, Math.min(targetIndex, exportOrderMods.length - 1));
    if (boundedTargetIndex === currentIndex) return;
    const reordered = [...exportOrderMods];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(boundedTargetIndex, 0, moved);
    const table = tableRef.current;
    pendingMove.current = null;
    if (animateAdjacent && table && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const tableTop = table.getBoundingClientRect().top;
      const rows = [currentIndex, boundedTargetIndex].flatMap(index => {
        const id = exportOrderMods[index].id;
        const row = table.querySelector<HTMLElement>(`[data-export-mod="${CSS.escape(id)}"]`);
        return row ? [{
          id,
          top: row.getBoundingClientRect().top - tableTop,
          index: index === currentIndex ? boundedTargetIndex : currentIndex,
        }] : [];
      });
      if (rows.length === 2) pendingMove.current = { modsetName: activeModsetName, rows };
    }
    const move = pendingMove.current;
    try {
      await updateExportOrder(reordered.map(mod => mod.id));
    } catch (error) {
      if (pendingMove.current === move) pendingMove.current = null;
      throw error;
    }
    setHighlight({ id: modId, reveal });
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      if (pendingMove.current === move) pendingMove.current = null;
      setHighlight(null);
      highlightTimerRef.current = null;
    }, 1000);
  }

  function clearDrag() {
    setDraggedMod(null);
    setDropTarget(null);
  }

  function getDropPosition(event: React.DragEvent<HTMLDivElement>, index: number) {
    if (loading || !draggedMod || draggedMod.mods !== mods) return null;
    const sourceIndex = exportOrderMods.findIndex(mod => mod.id === draggedMod.id);
    if (sourceIndex < 0 || sourceIndex === index) return null;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const after = event.clientY >= top + height / 2;
    const targetIndex = index + Number(after) - Number(sourceIndex < index);
    return targetIndex === sourceIndex ? null : { after, targetIndex, sourceIndex };
  }

  async function placeLocalModsAtEnd() {
    if (exportOrderMods.length === 0) return;
    await updateExportOrder([
      ...exportOrderMods.filter(mod => mod.parent_modset_id),
      ...exportOrderMods.filter(mod => !mod.parent_modset_id),
    ].map(mod => mod.id));
  }

  return (
    <section className="dashboard-card export-order-card">
      <div className="section-heading">
        <h2 className="section-title">Export order</h2>
        <div className="export-order-heading-actions">
          {isExpanded && followsParent && (
            <button
              className="secondary-button compact"
              disabled={loading || !exportOrderMods.some((mod, index) => !mod.parent_modset_id && exportOrderMods.slice(index + 1).some(row => row.parent_modset_id))}
              onClick={() => placeLocalModsAtEnd().catch(() => null)}
              type="button"
            >
              <RotateCcw size={16} />
              Place local mods at end
            </button>
          )}
          <button
            aria-controls={contentId}
            aria-expanded={isExpanded}
            className="secondary-button compact"
            onClick={() => setIsExpanded((current) => !current)}
            type="button"
          >
            <ChevronDown className="disclosure-chevron" size={16} aria-hidden="true" />
            {isExpanded ? "Collapse" : "Expand"}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="export-order-content" id={contentId}>
          {followsParent && <p className="muted">Inherited mods follow the parent modset’s export order. Move your local mods between the inherited entries. If a parent mod is removed, local mods stay before the next remaining parent mod.</p>}
          {error && (
            <div className="status-band update_available">
              <TriangleAlert className="status-icon warn" size={20} />
              <strong>Action failed</strong>
              <span>{error}</span>
            </div>
          )}

          {exportOrderMods.length > 0 ? (
            <div ref={tableRef} className="export-order-table" role="table" aria-label={`Export order for ${activeModsetName}`}
              onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
              }}>
          <div className="export-order-row export-order-header" role="row">
            <span role="columnheader">Position</span>
            <span role="columnheader">Move</span>
            <span role="columnheader">Mod name</span>
            <span role="columnheader">Mod ID</span>
            <span role="columnheader">Installed version</span>
          </div>
          {exportOrderMods.map((mod, index) => (
            <div
              className={`export-order-row ${highlight?.id === mod.id ? "highlighted" : ""}`}
              role="row"
              key={mod.id}
              data-export-mod={mod.id}
              data-dragging={draggedMod?.id === mod.id || undefined}
              data-drop-edge={dropTarget?.id === mod.id ? (dropTarget.after ? "after" : "before") : undefined}
              onDragOver={event => {
                const position = getDropPosition(event, index);
                if (!position) {
                  setDropTarget(previous => previous ? null : previous);
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTarget(previous => previous?.id === mod.id && previous.after === position.after
                  ? previous : { id: mod.id, after: position.after });
              }}
              onDrop={event => {
                const position = getDropPosition(event, index);
                clearDrag();
                if (!position || !draggedMod) return;
                event.preventDefault();
                const adjacent = Math.abs(position.targetIndex - position.sourceIndex) === 1;
                void handleMoveMod(draggedMod.id, position.targetIndex, adjacent, false).catch(() => null);
              }}
            >
              <span className="export-order-position" role="cell" aria-label={`Export position ${index + 1} for ${mod.name ?? mod.id}`}>
                <span
                  className="export-order-grip"
                  draggable={!loading && exportOrderMods.length > 1 && !(followsParent && mod.parent_modset_id)}
                  onDragStart={event => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("application/x-armm-export-order", mod.id);
                    const row = event.currentTarget.closest("[data-export-mod]");
                    if (row) event.dataTransfer.setDragImage(row, 20, row.clientHeight / 2);
                    setDraggedMod({ id: mod.id, mods });
                  }}
                  onDragEnd={clearDrag}
                  aria-hidden="true"
                  title="Drag to reorder"
                ><GripVertical size={18} /></span>
                {index + 1}
              </span>
              <div className="export-order-move-actions" role="cell">
                <button
                  aria-label={`Move ${mod.name ?? mod.id} to top`}
                  className="icon-button"
                  disabled={loading || (followsParent && Boolean(mod.parent_modset_id)) || index === 0}
                  onClick={() => handleMoveMod(mod.id, 0).catch(() => null)}
                  title="Move to top"
                  type="button"
                >
                  <ChevronsUp size={16} />
                </button>
                <button
                  aria-label={`Move ${mod.name ?? mod.id} up`}
                  className="icon-button"
                  disabled={loading || (followsParent && Boolean(mod.parent_modset_id)) || index === 0}
                  onClick={() => handleMoveMod(mod.id, index - 1, true).catch(() => null)}
                  title="Move up"
                  type="button"
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  aria-label={`Move ${mod.name ?? mod.id} down`}
                  className="icon-button"
                  disabled={loading || (followsParent && Boolean(mod.parent_modset_id)) || index === exportOrderMods.length - 1}
                  onClick={() => handleMoveMod(mod.id, index + 1, true).catch(() => null)}
                  title="Move down"
                  type="button"
                >
                  <ArrowDown size={16} />
                </button>
                <button
                  aria-label={`Move ${mod.name ?? mod.id} to bottom`}
                  className="icon-button"
                  disabled={loading || (followsParent && Boolean(mod.parent_modset_id)) || index === exportOrderMods.length - 1}
                  onClick={() => handleMoveMod(mod.id, exportOrderMods.length - 1).catch(() => null)}
                  title="Move to bottom"
                  type="button"
                >
                  <ChevronsDown size={16} />
                </button>
              </div>
              <strong className="export-order-name" role="cell">
                <span>{mod.name ?? "Unnamed mod"}</span>
                {mod.parent_modset_id && <span className="mod-row-inherited" role="img" aria-label={`Inherited from ${mod.parent_modset_name ?? "parent modset"}`} title={`Inherited from ${mod.parent_modset_name ?? "parent modset"}. Installed version is managed there.`}><GitFork size={16} aria-hidden="true" /></span>}
              </strong>
              <code role="cell">{mod.id}</code>
              <span role="cell">{mod.current_version}</span>
            </div>
          ))}
            </div>
          ) : (
            <p className="muted">No mods with an installed version are included in the export for this modset.</p>
          )}
          <p className="muted export-order-hint">{followsParent ? "Inherited positions are managed in the parent modset. Your local placements are saved automatically." : "Move mods to arrange the server export. Changes are saved automatically."}</p>
        </div>
      )}
    </section>
  );
}

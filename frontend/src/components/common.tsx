import React from "react";
import { CheckCircle2, MoreHorizontal, X, Info as InfoIcon, RefreshCw, TriangleAlert } from "lucide-react";

import { UNKNOWN_VALUE, statusLabel } from "../lib/utils";
import type { ModStatus } from "../types";
import { useExitTransition } from "../hooks/useExitTransition";

export function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex]:not([tabindex="-1"])'))
    .filter(node => !node.matches(":disabled") && node.tabIndex >= 0 && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden");
}

export function RowActions({ label, children }: { label: string; children: React.ReactNode }) {
  function close(menu: HTMLDetailsElement) {
    menu.querySelector("summary")?.focus();
    menu.open = false;
  }

  function place(menu: HTMLDetailsElement) {
    const list = menu.querySelector<HTMLElement>(":scope > div");
    if (!list) return;
    delete menu.dataset.placement;
    const trigger = menu.getBoundingClientRect();
    const below = window.innerHeight - trigger.bottom;
    if (list.getBoundingClientRect().bottom > window.innerHeight && trigger.top > below) menu.dataset.placement = "up";
  }

  return <div className="modset-actions row-action-menu">
    <details className="modset-more"
      onClick={event => {
        if (event.target instanceof Element && event.target.closest("button:not(:disabled)")) close(event.currentTarget);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.preventDefault();
          close(event.currentTarget);
        }
      }}>
      <summary aria-label={label} title="More actions" onClick={event => {
        // Open here rather than natively, so the menu can be measured before it is painted.
        event.preventDefault();
        const menu = event.currentTarget.parentElement as HTMLDetailsElement;
        menu.open = !menu.open;
        if (menu.open) place(menu);
      }}><MoreHorizontal size={18} aria-hidden="true" /></summary>
      <div>{children}</div>
    </details>
  </div>;
}

export function DisclosurePanel({ expanded, children, className = "", id, ref }: {
  expanded: boolean;
  children: React.ReactNode;
  className?: string;
  id?: string;
  ref?: React.Ref<HTMLDivElement>;
}) {
  return <div ref={ref} id={id} className={`disclosure-panel ${className}`} inert={!expanded} aria-hidden={!expanded}>
    <div>{children}</div>
  </div>;
}

const DialogContext = React.createContext<{
  open: boolean;
  ref: React.RefObject<HTMLDialogElement | null>;
} | null>(null);

// Keep the last dialog content during its exit, including dialogs owned by a wizard.
export function DialogPresence({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const open = Boolean(children);
  const mounted = useExitTransition(open, ref);
  const [last, setLast] = React.useState({ open, children, key: 0 });
  const content = open ? children : mounted ? last.children : null;
  // Reopening during the fade must start a fresh form, not resume the old one.
  const key = open && !last.open ? last.key + 1 : last.key;
  if (open !== last.open || content !== last.children) setLast({ open, children: content, key });
  if (!mounted) return null;
  return <DialogContext.Provider key={key} value={{ open, ref }}>{content}</DialogContext.Provider>;
}

export function Dialog({ title, children, onClose, initialFocusRef }: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const presence = React.useContext(DialogContext);
  if (!presence) throw new Error("Dialog requires DialogPresence");
  const { open, ref: dialogRef } = presence;
  const titleId = React.useId();
  React.useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    const opener = document.activeElement;
    dialog.showModal();
    const initialFocus = initialFocusRef?.current
      ?? dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]");
    initialFocus?.focus({ preventScroll: true });
    document.documentElement.classList.add("dialog-open");
    return () => {
      dialog.close();
      if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
      if (!document.querySelector("dialog[open]")) document.documentElement.classList.remove("dialog-open");
    };
  }, [initialFocusRef, open]);

  return (
    <dialog ref={dialogRef} className="dialog-backdrop" aria-labelledby={titleId} inert={!open} aria-hidden={!open}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        const items = focusableElements(event.currentTarget);
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog-panel">
        <header className="dialog-header">
          <h3 id={titleId}>{title}</h3>
          <button className="icon-button" onClick={onClose} type="button" aria-label="Close dialog" title="Close"><X size={18} /></button>
        </header>
        {children}
      </section>
    </dialog>
  );
}

export function DialogTabs<K extends string>({ label, tabs, active, onChange, stableHeight, focusActive }: {
  label: string; tabs: { key: K; label: string; content: React.ReactNode }[]; active: K; onChange: (key: K) => void;
  stableHeight?: boolean; focusActive?: boolean;
}) {
  const id = React.useId();
  return <>
    <div className="dialog-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => <button key={tab.key} type="button" role="tab" id={`${id}-${tab.key}-tab`} aria-controls={`${id}-${tab.key}-panel`}
        aria-selected={active === tab.key} tabIndex={active === tab.key ? 0 : -1} data-dialog-initial-focus={focusActive && active === tab.key ? true : undefined}
        onClick={() => onChange(tab.key)}
        onKeyDown={event => {
          const last = tabs.length - 1;
          const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
            : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
            : event.key === "Home" ? 0 : event.key === "End" ? last : null;
          if (next === null) return;
          event.preventDefault();
          onChange(tabs[next].key);
          (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
        }}>{tab.label}</button>)}
    </div>
    <div className={stableHeight ? "dialog-tab-stack" : undefined}>
      {tabs.map(tab => <div key={tab.key} role="tabpanel" id={`${id}-${tab.key}-panel`} aria-labelledby={`${id}-${tab.key}-tab`}
        {...(stableHeight ? { "data-inactive": active !== tab.key ? true : undefined } : { hidden: active !== tab.key })}>{tab.content}</div>)}
    </div>
  </>;
}

export function WizardContent({ step, children }: { step: number; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const previous = React.useRef(step);
  React.useLayoutEffect(() => {
    if (previous.current === step || !ref.current) return;
    previous.current = step;
    const panel = ref.current;
    panel.scrollTop = 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fade = panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    return () => fade.cancel();
  }, [step]);
  return <div ref={ref} className="sync-wizard-content">{children}</div>;
}

export function ParentAccessNotice({ parentName }: { parentName: string | null | undefined }) {
  return <div className="danger-callout">
    <TriangleAlert className="status-icon warn" size={20} />
    <div>
      <strong>Users need read access to the parent</strong>
      <span>Without read access to {parentName ?? "the parent modset"}, this modset is blocked for them.</span>
    </div>
  </div>;
}

type ChecklistItem = { id: number; name: string; note?: string; badge?: string };

export function MemberChecklist({ legend, searchLabel, placeholder, items, selected, alsoSelected = [], disabled, empty, hideLegend, onChange }: {
  legend: string; searchLabel: string; placeholder: string; items: ChecklistItem[]; selected: number[];
  alsoSelected?: number[]; disabled?: boolean; empty?: string; hideLegend?: boolean; onChange: (ids: number[]) => void;
}) {
  const [search, setSearch] = React.useState("");
  // Both sets are snapshots, so rows never move or vanish while boxes are being ticked.
  const [pinned] = React.useState(() => new Set([...selected, ...alsoSelected]));
  const [shown, setShown] = React.useState<Set<number> | null>(null);
  const searchable = items.length > 8;
  const query = search.trim().toLocaleLowerCase();
  const visible = items
    .filter(item => item.name.toLocaleLowerCase().includes(query) && (!shown || shown.has(item.id)))
    .sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || a.name.localeCompare(b.name));
  return <>
    {searchable && <div className="checklist-tools">
      <label>{searchLabel}<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={placeholder} /></label>
      <label className="checkbox-row"><input type="checkbox" checked={shown !== null} onChange={event => setShown(event.target.checked ? new Set([...selected, ...alsoSelected]) : null)} />Show selected only</label>
    </div>}
    <fieldset className="group-options"><legend className={hideLegend ? "visually-hidden" : undefined}>{legend}</legend>
      <div className={`group-member-list${searchable ? " searchable" : ""}`}>
        {items.length === 0 && empty && <p className="muted">{empty}</p>}
        {items.length > 0 && visible.length === 0 && <p className="muted">No matches.</p>}
        {visible.map(item => <label className="checkbox-row" key={item.id}>
          <input type="checkbox" checked={selected.includes(item.id)} disabled={disabled}
            onChange={event => onChange(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />
          {item.name}{item.note}
          {item.badge && <span className="resource-info-badge">{item.badge}</span>}
        </label>)}
      </div>
    </fieldset>
  </>;
}

export function StatusIcon({ status }: { status: ModStatus }) {
  if (status === "NOT_INSTALLED") return <InfoIcon className="status-icon no-installed" size={20} />;
  if (status === "UPDATE_AVAILABLE") return <TriangleAlert className="status-icon warn" size={20} />;
  if (status === "UP_TO_DATE") return <CheckCircle2 className="status-icon ok" size={20} />;
  return <RefreshCw className="status-icon unknown" size={20} />;
}

export function Info({ label, value, href }: { label: string; value: string | null; href?: string | null }) {
  return (
    <div className="info">
      <span>{label}</span>
      {href && value ? (
        <a href={href} target="_blank" rel="noreferrer">
          {value}
        </a>
      ) : (
        <strong>{value ?? UNKNOWN_VALUE}</strong>
      )}
    </div>
  );
}

export { CustomSelect } from "./Select";

export { UNKNOWN_VALUE, statusLabel };

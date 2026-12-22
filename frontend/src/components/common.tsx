import React from "react";
import { CheckCircle2, MoreHorizontal, X, Info as InfoIcon, RefreshCw, TriangleAlert } from "lucide-react";

import { UNKNOWN_VALUE, statusLabel } from "../lib/utils";
import type { ModStatus } from "../types";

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

export function Dialog({ title, children, onClose, initialFocusRef }: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  React.useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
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
  }, [initialFocusRef]);

  return (
    <dialog ref={dialogRef} className="dialog-backdrop" aria-labelledby={titleId}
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

export function ParentAccessNotice({ parentName }: { parentName: string | null | undefined }) {
  return <div className="danger-callout">
    <TriangleAlert className="status-icon warn" size={20} />
    <div>
      <strong>Users need read access to the parent</strong>
      <span>Without read access to {parentName ?? "the parent modset"}, this modset is blocked for them.</span>
    </div>
  </div>;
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

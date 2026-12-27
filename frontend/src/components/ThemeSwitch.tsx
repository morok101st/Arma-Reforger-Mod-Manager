import React from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";

import type { ThemePreference } from "../types";

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };

export function ThemeSwitch({ theme, onChange }: { theme: ThemePreference; onChange: (theme: ThemePreference) => void }) {
  const dark = theme === "dark";

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const next: ThemePreference = dark ? "light" : "dark";
    const root = document.documentElement;
    const apply = () => {
      flushSync(() => onChange(next));
      root.dataset.theme = next;
    };
    const page = document as TransitionDocument;
    if (!page.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      apply();
      return;
    }
    // The new theme spreads from the switch.
    const box = event.currentTarget.getBoundingClientRect();
    root.style.setProperty("--theme-x", `${box.left + box.width / 2}px`);
    root.style.setProperty("--theme-y", `${box.top + box.height / 2}px`);
    root.classList.add("theme-changing");
    page.startViewTransition(apply).finished.catch(() => null).finally(() => root.classList.remove("theme-changing"));
  }

  return (
    <button type="button" className="theme-switch" role="switch" aria-checked={dark} aria-label="Dark mode"
      title={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggle}>
      <span className="theme-switch-track" aria-hidden="true">
        <span className="theme-switch-stars" />
        <span className="theme-switch-cloud" />
        <span className="theme-switch-thumb">
          <Sun className="theme-switch-sun" size={16} strokeWidth={2.4} />
          <Moon className="theme-switch-moon" size={15} strokeWidth={2.4} />
        </span>
      </span>
    </button>
  );
}

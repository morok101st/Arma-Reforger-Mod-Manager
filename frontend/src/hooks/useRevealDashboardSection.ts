import { useLayoutEffect, useRef } from "react";

export function useRevealDashboardSection(expanded: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const panel = ref.current;
    const card = panel?.closest("section");
    const workspace = panel?.closest<HTMLElement>("#workspace-content");
    if (!expanded || !panel || !card || !workspace) return;

    let cancelled = false;
    // Measure the final height, including the scrollable export table.
    Promise.allSettled(panel.getAnimations().map(animation => animation.finished)).then(() => {
      if (cancelled) return;
      const scroller = getComputedStyle(workspace).overflowY === "visible" ? window : workspace;
      const bounds = workspace.getBoundingClientRect();
      const toolbar = workspace.querySelector(".workspace-toolbar");
      const top = toolbar && getComputedStyle(toolbar).position === "sticky"
        ? toolbar.getBoundingClientRect().bottom : 0;
      const rect = card.getBoundingClientRect();
      const bottom = Math.min(window.innerHeight, bounds.bottom);
      // Keep the heading reachable if the section is taller than the viewport.
      const distance = Math.min(rect.bottom - bottom + 12, rect.top - top - 12);
      if (distance > 0) {
        scroller.scrollBy({
          top: distance,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      }
    });
    return () => { cancelled = true; };
  }, [expanded]);

  return ref;
}

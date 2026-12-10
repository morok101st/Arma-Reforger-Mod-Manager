import React from "react";
import type { Mod } from "../types";

export function ModSelectionConnector({ visibleMods, selectedModId }: { visibleMods: Mod[]; selectedModId: string }) {
  const pathRef = React.useRef<SVGPathElement>(null);
  const position = React.useRef<{ modId: string; x: number; y: number } | null>(null);

  React.useLayoutEffect(() => {
    const path = pathRef.current;
    const shell = path?.closest("main");
    const row = shell?.querySelector<HTMLElement>(".mod-row.active");
    const list = row?.parentElement;
    const bracket = shell?.querySelector<HTMLElement>(".mod-detail-bracket");
    const viewport = bracket?.closest<HTMLElement>(".detail");
    const toolbar = viewport?.querySelector(".workspace-toolbar");
    if (!path || !row || !list || !bracket || !viewport || !toolbar) return;

    const desktop = window.matchMedia("(width > 900px)");
    let frame = 0;
    let motion: Animation | undefined;
    const draw = () => {
      frame = 0;
      const from = row.getBoundingClientRect();
      const listBounds = list.getBoundingClientRect();
      const target = bracket.getBoundingClientRect();
      const viewportBounds = viewport.getBoundingClientRect();
      const x = from.right;
      const y = from.top + from.height / 2;
      const bracketX = target.left + 0.5;
      const top = Math.max(target.top + 8, viewportBounds.top + 8, toolbar.getBoundingClientRect().bottom);
      const bottom = Math.min(target.bottom - 8, viewportBounds.bottom - 8);
      if (!desktop.matches || y < listBounds.top || y > listBounds.bottom || bracketX <= x
        || top > bottom || y < top || y > bottom) {
        motion?.cancel();
        position.current = null;
        path.removeAttribute("d");
        return;
      }
      if (!bracket.style.getPropertyValue("--bracket-opening")) {
        bracket.style.setProperty("--bracket-opening", `${100 * (y - target.top) / target.height}%`);
      }
      const previous = position.current;
      if (motion && previous && (previous.x !== x || previous.y !== y)) motion.cancel();
      path.setAttribute("d", `M ${x} ${y} H ${bracketX}`);
      position.current = { modId: selectedModId, x, y };
      if (previous && previous.modId !== selectedModId && Math.abs(previous.x - x) < 1
        && previous.y >= Math.max(top, listBounds.top) && previous.y <= Math.min(bottom, listBounds.bottom)
        && Math.abs(previous.y - y) > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        motion = path.animate(
          [{ transform: `translateY(${previous.y - y}px)` }, { transform: "translateY(0)" }],
          { duration: 220, easing: "cubic-bezier(.16, 1, .3, 1)" },
        );
      }
    };

    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }

    const observer = new ResizeObserver(schedule);
    [row, list, bracket, viewport, toolbar].forEach(element => observer.observe(element));
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    draw();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      motion?.cancel();
      path.removeAttribute("d");
    };
  }, [selectedModId, visibleMods]);

  return <svg className="mod-selection-connector" aria-hidden="true"><path ref={pathRef} pathLength={1} /></svg>;
}

import { useLayoutEffect, useState, type RefObject } from "react";

// Keep a closing surface mounted only while its CSS transition is running.
export function useExitTransition(open: boolean, ref: RefObject<HTMLElement | null>) {
  const [retained, setRetained] = useState(false);
  useLayoutEffect(() => {
    if (open) {
      setRetained(true);
      return;
    }
    const transitions = ref.current?.getAnimations() ?? [];
    if (!transitions.length) {
      setRetained(false);
      return;
    }
    let cancelled = false;
    Promise.allSettled(transitions.map(t => t.finished)).then(() => {
      if (!cancelled) setRetained(false);
    });
    return () => { cancelled = true; };
  }, [open, ref]);
  return open || retained;
}

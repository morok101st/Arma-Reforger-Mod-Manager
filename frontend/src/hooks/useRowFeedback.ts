import { useCallback, useEffect, useState } from "react";

export function useRowFeedback() {
  const [notice, setNotice] = useState<{ id: number | string; message: string } | null>(null);
  const reveal = useCallback((id: number | string, message = "") => setNotice({ id, message }), []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // The refreshed list can arrive after the create request completes.
  const scrollToRow = useCallback((node: HTMLTableRowElement | null) => {
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
  }, []);

  function rowProps(id: number) {
    return notice?.id === id ? { ref: scrollToRow, "data-confirmed": true } : {};
  }

  return { notice, reveal, rowProps };
}

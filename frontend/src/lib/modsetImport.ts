/** Reads the JSON a modset export produces: a list of { modId, name, version }. */
export type ImportEntry = { modId: string; name?: string; version: string | null };

export type ImportCheck = {
  modId: string;
  status: "ok" | "not_found" | "unavailable";
  name: string | null;
  latest_version: string | null;
  versions: string[];
  dependencies: string[];
  source: "database" | "workshop" | null;
};

export const IMPORT_LIMIT = 1000;

export function parseModsetImport(text: string): { entries: ImportEntry[] } | { errors: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { errors: [`Not valid JSON: ${error instanceof Error ? error.message : "syntax error"}`] };
  }
  if (!Array.isArray(data) || data.length === 0) return { errors: ["Paste the list from “Export modset”: it starts with [ and ends with ]."] };
  if (data.length > IMPORT_LIMIT) return { errors: [`A modset import is limited to ${IMPORT_LIMIT} mods.`] };

  const entries: ImportEntry[] = [];
  const errors: string[] = [];
  const positions = new Map<string, number>();
  data.forEach((item: unknown, index) => {
    const place = `Entry ${index + 1}`;
    const record = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const modId = typeof record.modId === "string" ? record.modId.trim().toUpperCase() : "";
    const version = record.version ?? "";
    if (!/^[A-Z0-9_-]{3,80}$/.test(modId)) errors.push(`${place}: "modId" is missing or not a Workshop ID.`);
    else if (typeof version !== "string" || version.length > 80) errors.push(`${place} (${modId}): "version" must be text of up to 80 characters.`);
    else if (version.trim() && !/^\d+\.\d+\.\d+$/.test(version.trim())) errors.push(`${place} (${modId}): "version" must be three numbers, such as 1.0.0.`);
    else if (positions.has(modId)) errors.push(`${place}: ${modId} is already listed as entry ${positions.get(modId)}.`);
    else {
      positions.set(modId, index + 1);
      entries.push({ modId, name: typeof record.name === "string" ? record.name : undefined, version: version.trim() || null });
    }
  });
  return errors.length ? { errors } : { entries };
}

/**
 * Checks every listed mod and, step by step, the dependencies they lead to.
 * Small batches keep each request short and let the caller show progress.
 */
export async function checkImport(
  entries: ImportEntry[],
  check: (modIds: string[]) => Promise<ImportCheck[]>,
  onProgress: (done: number, total: number) => void,
  cancelled: () => boolean,
): Promise<Map<string, ImportCheck>> {
  const results = new Map<string, ImportCheck>();
  const queue = entries.map(entry => entry.modId);
  const seen = new Set(queue);
  for (let next = 0; next < queue.length && !cancelled();) {
    onProgress(next, queue.length);
    // The queue grows while it is worked off, so advance by what was really sent.
    const batch = queue.slice(next, next + 8);
    next += batch.length;
    for (const result of await check(batch)) {
      results.set(result.modId, result);
      for (const dependency of result.dependencies) {
        const modId = dependency.toUpperCase();
        if (seen.has(modId) || !/^[A-Z0-9_-]{3,80}$/.test(modId)) continue;
        seen.add(modId);
        queue.push(modId);
      }
    }
  }
  return results;
}

/** Unlisted mods the import will track: like the backend, only what installed mods need. */
export function trackedDependencies(entries: ImportEntry[], checks: Map<string, ImportCheck>): string[] {
  const listed = new Set(entries.map(entry => entry.modId));
  const queue = entries.filter(entry => entry.version).map(entry => entry.modId);
  const seen = new Set(queue);
  for (let next = 0; next < queue.length; next++) {
    for (const dependency of checks.get(queue[next])?.dependencies ?? []) {
      const modId = dependency.toUpperCase();
      if (!seen.has(modId)) { seen.add(modId); queue.push(modId); }
    }
  }
  return queue.filter(modId => !listed.has(modId));
}

/** Listed versions the Workshop does not show. A hint only: its history may be incomplete. */
export function unknownVersions(entries: ImportEntry[], checks: Map<string, ImportCheck>): string[] {
  return entries.flatMap(entry => {
    const check = checks.get(entry.modId);
    if (!entry.version || !check) return [];
    const known = [...check.versions, ...(check.latest_version ? [check.latest_version] : [])];
    if (!known.length || known.includes(entry.version)) return [];
    return [`${check.name ?? entry.modId}: version ${entry.version} is not listed in the Workshop.`];
  });
}

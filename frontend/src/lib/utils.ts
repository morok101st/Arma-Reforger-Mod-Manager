import type { AuditFilter, AuditLog, ChangelogEntry, Dependency, Mod, ModStatus, ModStatusFilter, ModVersion, ModsetActivity, SortMode } from "../types";

export const UNKNOWN_VALUE = "unknown";

export function formatDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    hour: "2-digit",
    hour12: true,
    minute: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

export function formatScheduleTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
}

export function statusLabel(status: ModStatus) {
  if (status === "NOT_INSTALLED") return "No installed version";
  if (status === "UPDATE_AVAILABLE") return "Update available";
  if (status === "UP_TO_DATE") return "Up to date";
  return "No latest version";
}

export function auditActionLabel(action: string) {
  return action.replace(/_/g, " ");
}

export function auditFilterLabel(filter: AuditFilter) {
  if (filter === "auth") return "Auth";
  if (filter === "user") return "Users";
  if (filter === "modset") return "Modsets";
  if (filter === "mod") return "Mods";
  if (filter === "integration") return "Integrations";
  if (filter === "failures") return "Failures";
  return "All";
}

export function auditSeverity(entry: AuditLog) {
  return entry.action.includes("failed") || entry.action.includes("rate_limited") ? "failure" : "event";
}

export type AuditNames = Record<"modsets" | "users" | "groups", Map<number, string>>;

export function auditEntityLine(entry: AuditLog, names: AuditNames) {
  const actor = entry.actor_username ?? "system";
  const text = (key: string) => typeof entry.detail[key] === "string" && entry.detail[key] ? String(entry.detail[key]) : null;
  const id = entry.entity_id;
  const subject = (kind: string, name: string | null | undefined) => `${actor} · ${kind}${name || id ? ` ${name || id}` : ""}`;
  if (entry.entity_type === "mod") {
    const modName = text("mod_name");
    return modName ? `${actor} · ${modName}${id ? ` - ${id}` : ""}` : `${actor} · ${id ?? "unknown mod"}`;
  }
  // Older group events were stored with the entity type "user".
  if (entry.action.startsWith("group_")) return subject("group", text("name"));
  if (entry.entity_type === "integration") return subject("webhook", text("name"));
  if (entry.entity_type === "modset") return subject("modset", text("modset_name") ?? names.modsets.get(Number(id)));
  if (entry.entity_type === "user") return subject("user", text("username") ?? names.users.get(Number(id)));
  if (entry.entity_type === "auth") {
    const username = text("username");
    return username && username !== actor ? `${actor} · sign-in ${username}` : `${actor} · sign-in`;
  }
  return subject(entry.entity_type, null);
}

export function auditDetailRows(detail: Record<string, unknown>, names: AuditNames) {
  const changes: { label: string; previous: string; current: string }[] = [];
  const represented = new Set<string>();
  if (typeof detail.old_role === "string" && typeof detail.new_role === "string" && detail.old_role !== detail.new_role) {
    const roleLabel = (role: string) => role === "admin" ? "Admin" : role === "user" ? "User" : role;
    changes.push({ label: "Role", previous: roleLabel(detail.old_role), current: roleLabel(detail.new_role) });
    ["old_role", "new_role", "role_changed"].forEach(key => represented.add(key));
  }
  if (typeof detail.old_active === "boolean" && typeof detail.new_active === "boolean" && detail.old_active !== detail.new_active) {
    changes.push({ label: "Account status", previous: detail.old_active ? "Active" : "Disabled", current: detail.new_active ? "Active" : "Disabled" });
    ["old_active", "new_active", "active_changed"].forEach(key => represented.add(key));
  }
  const fields = Object.entries(detail)
    .filter(([key, value]) => !represented.has(key) && value !== null && value !== undefined && value !== ""
      && (!key.endsWith("_changed") || value !== false))
    .slice(0, 6)
    .map(([key, value]) => auditDetailField(key, value, names));
  return { changes, fields };
}

export function modsetActivityTitle(entry: ModsetActivity) {
  if (entry.action === "mod_created") return "Added mod";
  if (entry.action === "mod_deleted") return "Removed mod";
  if (entry.action === "mod_updated") {
    if (entry.detail.current_version_changed) return "Changed installed version";
    if (entry.detail.pinned_changed) return "Changed pin state";
    return "Updated mod";
  }
  return auditActionLabel(entry.action);
}

export function modsetActivitySummary(entry: ModsetActivity) {
  const modName = typeof entry.detail.mod_name === "string" && entry.detail.mod_name ? entry.detail.mod_name : entry.entity_id ?? "Unknown mod";
  const actor = entry.actor_username ?? "system";

  if (entry.action === "mod_created") {
    const version = typeof entry.detail.current_version === "string" && entry.detail.current_version ? entry.detail.current_version : "No installed version";
    return `${actor} added ${modName} · ${version}`;
  }

  if (entry.action === "mod_deleted") {
    return `${actor} removed ${modName}`;
  }

  if (entry.action === "mod_updated") {
    if (entry.detail.current_version_changed) {
      const version = typeof entry.detail.current_version === "string" && entry.detail.current_version ? entry.detail.current_version : "No installed version";
      return `${actor} set ${modName} to ${version}`;
    }
    if (entry.detail.pinned_changed) {
      const pinned = entry.detail.pinned === true ? "pinned" : "unpinned";
      return `${actor} ${pinned} ${modName}`;
    }
    return `${actor} updated ${modName}`;
  }

  return `${actor} · ${modName}`;
}

function auditDetailLabel(value: string) {
  return value.replace(/_/g, " ");
}

function auditDetailField(key: string, value: unknown, names: AuditNames) {
  const label = auditDetailLabel(key);
  const nameOf = (map: Map<number, string>, id: unknown) => map.get(Number(id)) ?? `#${id}`;
  if (key.endsWith("modset_id")) return { label: label.replace(/ id$/, ""), value: nameOf(names.modsets, value) };
  if (Array.isArray(value)) {
    if (value.length === 0) return { label: label.replace(/ ids$/, "s"), value: "None" };
    if (key === "user_ids") return { label: "users", value: value.map(id => nameOf(names.users, id)).join(", ") };
    if (key === "group_ids") return { label: "groups", value: value.map(id => nameOf(names.groups, id)).join(", ") };
    if (key === "modset_ids") return { label: "modsets", value: value.map(id => nameOf(names.modsets, id)).join(", ") };
    if (key === "mod_ids") return { label: "mods", value: `${value.length} mods` };
    return { label, value: `${value.length} ${value.length === 1 ? "entry" : "entries"}` };
  }
  return { label, value: auditDetailValue(value) };
}

function auditDetailValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function getDashboardStats(mods: Mod[]) {
  const total = mods.length;
  const updateAvailable = mods.filter((mod) => mod.status === "UPDATE_AVAILABLE").length;
  const upToDate = mods.filter((mod) => mod.status === "UP_TO_DATE").length;
  const unknown = mods.filter((mod) => mod.status === "UNKNOWN").length;
  const notInstalled = mods.filter((mod) => mod.status === "NOT_INSTALLED").length;
  const dependencyTracked = mods.filter((mod) => mod.is_dependency).length;
  const dependencyLinks = mods.reduce((sum, mod) => sum + mod.dependencies.length, 0);
  const recentlyChecked = [...mods]
    .filter((mod) => mod.last_checked)
    .sort((left, right) => timestamp(right.last_checked) - timestamp(left.last_checked))
    .slice(0, 5);
  const attentionMods = [...mods]
    .filter((mod) => mod.status === "UPDATE_AVAILABLE" || mod.status === "UNKNOWN")
    .sort((left, right) => statusPriority(left.status) - statusPriority(right.status) || compareByName(left, right));

  const summaryText =
    total === 0
      ? "No mods are tracked yet."
      : `${total} tracked mods, ${updateAvailable} updates, ${unknown} unknown states, ${dependencyTracked} dependency-tracked mods.`;

  return {
    total,
    updateAvailable,
    upToDate,
    unknown,
    notInstalled,
    dependencyTracked,
    dependencyLinks,
    recentlyChecked,
    attentionMods,
    summaryText,
  };
}

export function changelogEntriesFromVersions(versions: ModVersion[]): ChangelogEntry[] {
  return versions
    .map((version) => ({
      version: version.version,
      lastModifiedAt: version.last_modified_at,
      lines: changelogLines(version.changelog, version.version),
    }))
    .filter((entry) => entry.version || entry.lines.length > 0);
}

function changelogLines(value: string | null, version: string): string[] {
  if (!value) return [];
  const lines = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines[0] && normalizeVersionLabel(lines[0]) === normalizeVersionLabel(version)) {
    return lines.slice(1);
  }
  return lines;
}

function normalizeVersionLabel(value: string): string {
  return value.toLowerCase().trim().replace(/^v/, "");
}

function statusPriority(status: ModStatus): number {
  if (status === "UPDATE_AVAILABLE") return 0;
  if (status === "NOT_INSTALLED") return 1;
  if (status === "UNKNOWN") return 2;
  return 3;
}

export function sortMods(mods: Mod[], sortMode: SortMode, childModsFirst = false): Mod[] {
  const statusRank: Record<ModStatus, number> = {
    UPDATE_AVAILABLE: 0,
    NOT_INSTALLED: 1,
    UNKNOWN: 2,
    UP_TO_DATE: 3,
  };

  return [...mods].sort((left, right) => {
    if (childModsFirst) {
      const group = Number(Boolean(left.parent_modset_id)) - Number(Boolean(right.parent_modset_id));
      if (group) return group;
    }
    if (sortMode === "updates") {
      return statusRank[left.status] - statusRank[right.status] || compareByName(left, right);
    }

    if (sortMode === "status") {
      return statusRank[left.status] - statusRank[right.status] || compareByName(left, right);
    }

    if (sortMode === "last_checked") {
      return timestamp(right.last_checked) - timestamp(left.last_checked) || compareByName(left, right);
    }

    if (sortMode === "load_order") {
      return compareExportOrder(left, right);
    }

    return compareByName(left, right);
  });
}

export function filterMods(mods: Mod[], searchQuery: string, statusFilter: ModStatusFilter): Mod[] {
  const query = searchQuery.trim().toLowerCase();
  return mods.filter((mod) => {
    const matchesStatus = statusFilter === "all" || mod.status === statusFilter;
    const matchesSearch = !query || [mod.name, mod.id].filter(Boolean).join(" ").toLowerCase().includes(query);
    return matchesStatus && matchesSearch;
  });
}

export function compareByName(
  left: { name: string | null; id: string | null },
  right: { name: string | null; id: string | null },
): number {
  const leftName = left.name ?? left.id ?? "";
  const rightName = right.name ?? right.id ?? "";
  return leftName.localeCompare(rightName, undefined, { numeric: true, sensitivity: "base" }) || (left.id ?? "").localeCompare(right.id ?? "");
}

function timestamp(value: string | null): number {
  return value ? new Date(value).getTime() || 0 : 0;
}

export function findTrackedDependency(dependency: Dependency, mods: Mod[]): Mod | null {
  return mods.find((mod) => dependencyTargetsMod(dependency, mod)) ?? null;
}

export function dependencyTargetsMod(dependency: Dependency, mod: Mod): boolean {
  const modId = normalizeMatchValue(mod.id);
  const modName = normalizeMatchValue(mod.name);
  const dependencyId = normalizeMatchValue(dependency.id);
  const dependencyName = normalizeMatchValue(dependency.name);
  const dependencyUrl = normalizeMatchValue(dependency.url);

  return dependencyId === modId || Boolean(dependencyUrl && modId && dependencyUrl.includes(modId)) || dependencyName === modId || Boolean(modName && dependencyName === modName);
}

export function dependencyKey(dependency: Dependency): string {
  return `${dependency.id ?? ""}-${dependency.name}-${dependency.url ?? ""}`;
}

function normalizeMatchValue(value: string | null): string {
  if (!value) return "";
  return value.toLowerCase().trim().replace(/\s+/g, " ");
}

/** Server-provided ranks are authoritative, including name/ID tie-breaks. */
export function compareExportOrder(left: Mod, right: Mod): number {
  if (left.export_position != null || right.export_position != null) {
    return (left.export_position ?? Number.MAX_SAFE_INTEGER) - (right.export_position ?? Number.MAX_SAFE_INTEGER);
  }
  const leftName = (left.name || left.id).toLowerCase();
  const rightName = (right.name || right.id).toLowerCase();
  return left.load_order - right.load_order || (leftName < rightName ? -1 : leftName > rightName ? 1 : 0) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

export type ModStatus = "NOT_INSTALLED" | "UNKNOWN" | "UP_TO_DATE" | "UPDATE_AVAILABLE";
export type ModStatusFilter = "all" | "UP_TO_DATE" | "NOT_INSTALLED" | "UNKNOWN" | "UPDATE_AVAILABLE";
export type SortMode = "name" | "status" | "last_checked" | "updates" | "load_order";
export type TrackingReason = "manual" | "dependency";
export type UserRole = "admin" | "user";
export type AuditFilter = "all" | "auth" | "user" | "modset" | "mod" | "integration" | "failures";
export type ThemePreference = "light" | "dark";
export type AccentColor = "green" | "blue";
export type AuthProvider = "local" | "oidc" | "local+oidc";

export type AuthConfig = {
  local_login_enabled: boolean;
  oidc_enabled: boolean;
};

export type AuthUser = {
  id: number;
  username: string;
  role: UserRole;
  theme_preference: ThemePreference;
  accent_color?: AccentColor;
  active_modset_id: number | null;
  active_modset_name: string | null;
  session_expires_at: string | null;
  auth_provider: AuthProvider;
  has_local_password: boolean;
};

export type UserAccount = {
  id: number;
  username: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
  auth_provider: AuthProvider;
  has_local_password: boolean;
  email: string | null;
};

export type UserAccountUpdate = Partial<Pick<UserAccount, "role" | "is_active">> & {
  group_ids?: number[];
  password?: string;
};

export type DiscordWebhook = {
  id: number;
  name: string;
  masked_webhook_url: string;
  is_active: boolean;
  modset_ids: number[];
  created_at: string;
  updated_at: string;
};

export type AuditLog = {
  id: number;
  actor_username: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  detail: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
};

export type ModsetActivity = {
  id: number;
  actor_username: string | null;
  action: string;
  entity_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
};

export type ModVersion = {
  id: number;
  version: string;
  changelog: string | null;
  published_at: string | null;
  last_modified_at: string | null;
  created_at: string;
};

export type Dependency = {
  id: string | null;
  name: string;
  url: string | null;
};

export type ModReference = {
  id: string;
  name: string | null;
  source_url: string | null;
};

export type Mod = {
  export_position?: number | null;
  order_mode?: "parent" | "independent";
  child_modsets_count?: number;
  parent_modset_id?: number | null;
  parent_modset_name?: string | null;
  id: string;
  name: string | null;
  summary: string | null;
  description: string | null;
  latest_version: string | null;
  metadata_refresh_pending?: boolean;
  game_version: string | null;
  size: string | null;
  dependencies: Dependency[];
  dependents: ModReference[];
  source_url: string | null;
  last_checked: string | null;
  current_version: string | null;
  pinned: boolean;
  is_core: boolean;
  dependency_origin: boolean;
  load_order: number;
  is_dependency: boolean;
  tracking_reason: TrackingReason;
  blocking_dependents: ModReference[];
  core_dependents: ModReference[];
  delete_blocked: boolean;
  status: ModStatus;
  versions: ModVersion[];
};

export type ChangelogEntry = {
  version: string;
  lastModifiedAt: string | null;
  lines: string[];
};

export type SchedulerStatus = {
  scheduler_timezone: string;
  automatic_run_times: string[];
  last_automatic_started_at: string | null;
  last_automatic_completed_at: string | null;
  next_automatic_run_at: string | null;
  last_refreshed: number | null;
  last_failed: Record<string, string> | null;
  last_error: string | null;
};

export type Modset = {
  order_mode?: "parent" | "independent";
  parent_modset_id?: number | null;
  parent_modset_name?: string | null;
  child_modsets_count?: number;
  id: number;
  name: string;
  tracked_mods_count: number;
  owner_username: string | null;
  is_owner: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_manage_access: boolean;
  has_group_access: boolean;
  created_at: string;
  updated_at: string;
};

export type GroupSummary = { id: number; name: string };
export type UserGroup = GroupSummary & { description: string; user_ids: number[]; oidc_user_ids?: number[] };
export type GroupOverview = UserGroup & {
  modset_grants: { modset_id: number; modset_name: string; permission: "read" | "write" }[];
};
export type GroupWrite = { name: string; description: string; user_ids: number[] };
export type GroupPermission = { group_id: number; permission: "read" | "write" };

export type ModsetExport = Array<{
  modId: string;
  name: string;
  version: string;
}>;


export type ModRefreshJob = {
  mod_id: string;
  modset_id: number;
  attempt: string;
  state: "queued" | "running" | "succeeded" | "failed";
  requested_at: string;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
};

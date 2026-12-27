import type { UserAccountUpdate } from "../types";
import type { GroupPermission } from "../types";
import React from "react";

import type { DiscordWebhook, Mod, Modset, ModsetExport, ThemePreference, UserAccount, AccentColor } from "../types";
import { useAsyncAction } from "./useAsyncAction";
import type { ImportEntry } from "../lib/modsetImport";

export function useAppActions({
  auth,
  admin,
  mods,
  modsets,
  closeAddModDialog,
  getNavigationVersion,
  openModView,
  showDashboardView,
}: {
  auth: {
    api: {
      changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<unknown>;
      updateThemePreference: (themePreference: ThemePreference) => Promise<unknown>;
      updateAccentColor: (accentColor: AccentColor) => Promise<unknown>;
    };
    login: (username: string, password: string) => Promise<unknown>;
    logout: () => Promise<void>;
    setAuthChecked: (value: boolean) => void;
    setAuthUser: (value: any) => void;
    passwordChanged: () => void;
    setLoginError: (value: string | null) => void;
  };
  admin: {
    createUser: (username: string, password: string, role: UserAccount["role"]) => Promise<UserAccount>;
    createDiscordWebhook: (payload: { name: string; webhook_url: string; is_active: boolean; modset_ids?: number[] }) => Promise<DiscordWebhook>;
    updateDiscordWebhook: (webhookId: number, payload: { name?: string; webhook_url?: string; is_active?: boolean; modset_ids?: number[] }) => Promise<DiscordWebhook>;
    deleteDiscordWebhook: (webhookId: number) => Promise<void>;
    testDiscordWebhook: (webhookId: number) => Promise<{ sent: boolean }>;
    updateUserAccount: (userId: number, payload: UserAccountUpdate) => Promise<unknown>;
    deleteUser: (userId: number) => Promise<void>;
    resetUserPassword: (userId: number, password: string) => Promise<void>;
    loadAuditLogs: () => Promise<unknown>;
  };
  mods: {
    loadMods: () => Promise<unknown>;
    loadModsetActivity: (page?: number) => Promise<unknown>;
    addMod: (modId: string, modsetId?: number) => Promise<Mod>;
    refreshMod: (id: string) => Promise<unknown>;
    removeMod: (id: string, options?: { deactivateOrphanDependencies?: boolean }) => Promise<unknown>;
    updateInstalledVersion: (nextVersion?: string, options?: { deactivateOrphanDependencies?: boolean }) => Promise<unknown>;
    updateExportOrder: (modIds: string[]) => Promise<unknown>;
  };
  modsets: {
    activeModsetId: number | null;
    activateModset: (modsetId: number) => Promise<unknown>;
    createModset: (name: string, parentModsetId?: number | null, orderMode?: "parent" | "independent") => Promise<Modset>;
    updateModset: (modsetId: number, name: string, permissions?: GroupPermission[], parentModsetId?: number | null, confirmParentConflicts?: boolean, orderMode?: "parent" | "independent", confirmOrderChange?: boolean) => Promise<unknown>;
    duplicateModset: (modsetId: number) => Promise<Modset>;
    importModset: (name: string, entries: ImportEntry[]) => Promise<Modset>;
    deleteModset: (modsetId: number) => Promise<unknown>;
    exportModset: (modsetId: number) => Promise<ModsetExport>;
    listModsetMods: (modsetId: number) => Promise<{ current_version?: string | null }[]>;
  };
  getNavigationVersion: () => number;
  closeAddModDialog: () => void;
  openModView: (id?: string, modsetId?: number) => void;
  showDashboardView: () => void;
}) {
  const action = useAsyncAction();

  const login = React.useCallback(
    async (username: string, password: string) => {
      await action
        .run(
          async () => {
            await auth.login(username.trim(), password);
          },
          { rethrow: true, reportError: false },
        )
        .catch((err) => {
          auth.setLoginError(err instanceof Error ? err.message : "Unknown error.");
        });
      auth.setAuthChecked(true);
    },
    [action, auth],
  );

  const logout = React.useCallback(async () => {
    await auth.logout();
    showDashboardView();
  }, [auth, showDashboardView]);

  const changeOwnPassword = React.useCallback(
    async (currentPassword: string, newOwnPassword: string) => {
      await action.run(
        async () => {
          await auth.api.changeOwnPassword(currentPassword, newOwnPassword);
          auth.passwordChanged();
        },
        { rethrow: true, reportError: false },
      );
    },
    [action, admin, auth],
  );

  // The switch reacts at once. Saves run one after another, so the last choice is the one stored.
  const themeSaves = React.useRef<Promise<unknown>>(Promise.resolve());
  const latestTheme = React.useRef<ThemePreference | null>(null);
  const updateThemePreference = React.useCallback(
    (themePreference: ThemePreference) => {
      const apply = (theme: ThemePreference) => auth.setAuthUser((user: any) => user && { ...user, theme_preference: theme });
      latestTheme.current = themePreference;
      apply(themePreference);
      themeSaves.current = themeSaves.current
        .then(() => auth.api.updateThemePreference(themePreference))
        .catch(error => {
          if (latestTheme.current !== themePreference) return;
          apply(themePreference === "dark" ? "light" : "dark");
          action.setError(error instanceof Error ? error.message : "Could not update theme preference.");
        });
    },
    [action, auth],
  );

  const updateAccentColor = React.useCallback(
    async (accentColor: AccentColor) => {
      await action.run(async () => auth.setAuthUser(await auth.api.updateAccentColor(accentColor)));
    },
    [action, auth],
  );

  const createUser = React.useCallback(
    async (username: string, password: string, role: UserAccount["role"]) => {
      return action.run(() => admin.createUser(username, password, role), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const createDiscordWebhook = React.useCallback(
    async (payload: { name: string; webhook_url: string; is_active: boolean; modset_ids?: number[] }) => {
      return action.run(() => admin.createDiscordWebhook(payload), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const updateUserAccount = React.useCallback(
    async (userId: number, payload: UserAccountUpdate) => {
      await action.run(() => admin.updateUserAccount(userId, payload), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const updateDiscordWebhook = React.useCallback(
    async (webhookId: number, payload: { name?: string; webhook_url?: string; is_active?: boolean; modset_ids?: number[] }) => {
      await action.run(() => admin.updateDiscordWebhook(webhookId, payload), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const resetUserPassword = React.useCallback(
    async (userId: number, password: string) => {
      await action.run(() => admin.resetUserPassword(userId, password), { rethrow: true });
    },
    [action, admin],
  );

  const deleteUser = React.useCallback(
    async (userId: number) => {
      await action.run(() => admin.deleteUser(userId), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const deleteDiscordWebhook = React.useCallback(
    async (webhookId: number) => {
      await action.run(() => admin.deleteDiscordWebhook(webhookId), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const testDiscordWebhook = React.useCallback(
    async (webhookId: number) => {
      await action.run(() => admin.testDiscordWebhook(webhookId), { rethrow: true, reportError: false });
    },
    [action, admin],
  );

  const addMod = React.useCallback(
    async (modId: string, modsetId: number) => {
      const version = getNavigationVersion();
      return action.run(
        async () => {
          const created = await mods.addMod(modId.trim(), modsetId);
          if (getNavigationVersion() === version) {
            openModView(created.id, modsetId);
            closeAddModDialog();
            return created;
          }
        },
        { rethrow: true },
      );
    },
    [action, closeAddModDialog, getNavigationVersion, mods, openModView],
  );

  const refreshMod = React.useCallback(async (id: string) => {
    await action.run(() => mods.refreshMod(id));
  }, [action, mods]);

  const removeMod = React.useCallback(async (id: string, options?: { deactivateOrphanDependencies?: boolean }) => {
    const version = getNavigationVersion();
    await action.run(async () => {
      await mods.removeMod(id, options);
      if (getNavigationVersion() === version) showDashboardView();
    });
  }, [action, getNavigationVersion, mods, showDashboardView]);

  const updateInstalledVersion = React.useCallback(async (nextVersion?: string, options?: { deactivateOrphanDependencies?: boolean }) => {
    await action.run(() => mods.updateInstalledVersion(nextVersion, options));
  }, [action, mods]);

  const updateExportOrder = React.useCallback(async (modIds: string[]) => {
    await action.run(() => mods.updateExportOrder(modIds), { rethrow: true, reportError: false });
  }, [action, mods]);

  const activateModset = React.useCallback(async (modsetId: number) => {
    await action.run(() => modsets.activateModset(modsetId), { rethrow: true });
  }, [action, modsets]);

  const createModset = React.useCallback(async (name: string, parentModsetId?: number | null, orderMode?: "parent" | "independent") => {
    return action.run(() => modsets.createModset(name, parentModsetId, orderMode), { rethrow: true });
  }, [action, modsets]);

  const updateModset = React.useCallback(async (modsetId: number, name: string, permissions?: GroupPermission[], parentModsetId?: number | null, confirmParentConflicts?: boolean, orderMode?: "parent" | "independent", confirmOrderChange?: boolean) => {
    await action.run(() => modsets.updateModset(modsetId, name, permissions, parentModsetId, confirmParentConflicts, orderMode, confirmOrderChange), { rethrow: true });
    if ((parentModsetId !== undefined || orderMode !== undefined) && modsetId === modsets.activeModsetId) {
      await Promise.allSettled([mods.loadMods(), mods.loadModsetActivity()]);
    }
  }, [action, modsets, mods]);

  const deleteModset = React.useCallback(async (modsetId: number) => {
    await action.run(() => modsets.deleteModset(modsetId), { rethrow: true });
  }, [action, modsets]);

  // The dialog reports its own progress and errors.
  const importModset = React.useCallback((name: string, entries: ImportEntry[]) => modsets.importModset(name, entries), [modsets]);

  const duplicateModset = React.useCallback(async (modsetId: number) => {
    return action.run(() => modsets.duplicateModset(modsetId), { rethrow: true });
  }, [action, modsets]);

  // The export only holds installed versions, so say what it left out.
  const [exportNotice, setExportNotice] = React.useState<string | null>(null);
  const clearExportNotice = React.useCallback(() => setExportNotice(null), []);

  const exportModset = React.useCallback(
    async (modsetId: number, modsetName: string) => {
      setExportNotice(null);
      await action.run(
        async () => {
          const payload = await modsets.exportModset(modsetId);
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          const safeName = modsetName
            .trim()
            .replace(/[^a-zA-Z0-9._-]+/g, "_")
            .replace(/^_+|_+$/g, "")
            .toLowerCase();
          anchor.href = url;
          anchor.download = `${safeName || `modset-${modsetId}`}-mods.json`;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          URL.revokeObjectURL(url);
          const tracked = await modsets.listModsetMods(modsetId).catch(() => []);
          const omitted = tracked.filter(mod => !mod.current_version?.trim()).length;
          if (omitted) setExportNotice(`${modsetName} exported with ${payload.length} ${payload.length === 1 ? "mod" : "mods"}. ${omitted} without an installed version ${omitted === 1 ? "was" : "were"} left out.`);
        },
        { rethrow: true },
      );
    },
    [action, modsets],
  );

  return {
    loading: action.loading,
    error: action.error,
    setError: action.setError,
    login,
    logout,
    changeOwnPassword,
    updateThemePreference,
    updateAccentColor,
    createUser,
    createDiscordWebhook,
    updateUserAccount,
    updateDiscordWebhook,
    deleteUser,
    resetUserPassword,
    deleteDiscordWebhook,
    testDiscordWebhook,
    addMod,
    refreshMod,
    removeMod,
    updateInstalledVersion,
    updateExportOrder,
    activateModset,
    createModset,
    updateModset,
    duplicateModset,
    importModset,
    deleteModset,
    exportModset,
    exportNotice,
    clearExportNotice,
  };
}

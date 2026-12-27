import React from "react";
import { useRowFeedback } from "./hooks/useRowFeedback";
import { filterMods } from "./lib/utils";
import { Download, Home, Layers3, LogOut, Menu, Moon, Plus, RefreshCw, Shield, Sun, User } from "lucide-react";

import { AddModDialog } from "./components/AddModDialog";
import { BrandLogo } from "./components/BrandLogo";
import { AuthFrame } from "./components/AuthFrame";
import { Dashboard } from "./components/Dashboard";
import { LoginForm } from "./components/LoginForm";
import { ModDetail } from "./components/ModDetail";
import { ModSelectionConnector } from "./components/ModSelectionConnector";
import { ModsetManagement } from "./components/ModsetManagement";
import { DialogPresence, CustomSelect, focusableElements } from "./components/common";
import { ResourceStatus } from "./components/ResourceStatus";
import { ReleaseInfo } from "./components/ReleaseInfo";
import { ReviewUpdatesDialog, versionUpdateCandidates } from "./components/ReviewUpdatesDialog";
import { Sidebar } from "./components/Sidebar";
import { UserAdmin } from "./components/UserAdmin";
import { useAppController } from "./hooks/useAppController";
import { SyncAccessAdmin } from "./components/SyncAccessAdmin";
import { GroupAdmin } from "./components/GroupAdmin";

const compactWorkspace = "(max-width: 900px)";

function subscribeToCompactWorkspace(onChange: () => void) {
  const query = window.matchMedia(compactWorkspace);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getCompactWorkspace() {
  return window.matchMedia(compactWorkspace).matches;
}

export function App() {
  const compactLayout = React.useSyncExternalStore(subscribeToCompactWorkspace, getCompactWorkspace);
  const { detailRef, view, auth, modsets, mods, admin, groups, refreshAccess, actions, openMod } = useAppController();
  const adminSection = view.adminSection;
  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false);
  const [filterCue, setFilterCue] = React.useState(0);
  const [reviewModsetId, setReviewModsetId] = React.useState<number | null>(null);
  const addedMod = useRowFeedback();
  const [updateNotice, setUpdateNotice] = React.useState<{ modsetId: number; count: number } | null>(null);
  const updateCandidates = React.useMemo(() => versionUpdateCandidates(mods.mods), [mods.mods]);
  const { clearExportNotice } = actions;
  React.useEffect(() => { setReviewModsetId(null); setUpdateNotice(null); clearExportNotice(); }, [view.route, clearExportNotice]);
  React.useEffect(() => {
    function dismissMenus(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;

      document.querySelectorAll<HTMLDetailsElement>("details.account-menu[open], details.modset-more[open]").forEach((menu) => {
        if (!menu.contains(target)) menu.open = false;
      });
    }

    document.addEventListener("click", dismissMenus, true);
    return () => document.removeEventListener("click", dismissMenus, true);
  }, []);
  const activeModset = modsets.modsets.find((modset) => modset.id === modsets.activeModsetId);
  const activeModsetName = activeModset?.name ?? "No modset selected";
  const modsetsReady = modsets.loadState.loaded && !modsets.loadState.error;
  const modsReady = mods.loadStates.mods.loaded && !mods.loadStates.mods.error;
  const routeError = view.route.invalid ? "This link is not valid."
    : view.route.view === "admin" && auth.authUser && auth.authUser.role !== "admin" ? "You do not have access to this administration page."
    : !view.showModsetAdmin && !view.showUserAdmin && modsetsReady && view.route.modsetId && !activeModset
      ? "This modset no longer exists or you do not have access to it."
    : !view.showModsetAdmin && !view.showUserAdmin && modsReady && activeModset && view.route.modId && !mods.selected
      ? "This mod is no longer tracked in this modset." : null;
  const canEdit = Boolean(!routeError && modsetsReady && modsReady && activeModset?.can_edit);
  const openSidebar = React.useCallback(() => setMobileSidebarOpen(true), []);
  const closeSidebar = React.useCallback(() => setMobileSidebarOpen(false), []);
  React.useEffect(() => {
    if (mobileSidebarOpen && (!modsetsReady || !activeModset)) closeSidebar();
  }, [mobileSidebarOpen, modsetsReady, activeModset?.id, closeSidebar]);
  React.useEffect(() => { closeSidebar(); detailRef.current?.scrollTo({ top: 0 }); }, [view.route, closeSidebar, detailRef]);
  const handleShowDashboard = React.useCallback(() => {
    closeSidebar();
    view.showDashboardView();
  }, [closeSidebar, view]);
  const handleShowModsetAdmin = React.useCallback(() => {
    closeSidebar();
    view.showModsetAdminView();
  }, [closeSidebar, view]);
  const handleToggleSecurity = React.useCallback(() => {
    closeSidebar();
    if (auth.authUser?.role === "admin") view.toggleSecurityView();
    else view.showAccountView();
  }, [closeSidebar, view, auth.authUser?.role]);
  const handleShowAddMod = React.useCallback(() => {
    closeSidebar();
    view.openAddModDialog();
  }, [closeSidebar, view]);
  const activateAndOpenModset = React.useCallback(async (modsetId: number) => {
    const version = view.getNavigationVersion();
    await actions.activateModset(modsetId);
    if (view.getNavigationVersion() === version) view.openModset(modsetId);
  }, [actions, view]);
  const handleActivateModset = React.useCallback((modsetId: number) => {
    closeSidebar();
    activateAndOpenModset(modsetId).catch(() => null);
  }, [activateAndOpenModset, closeSidebar]);
  const handleOpenMod = React.useCallback(
    (id: string) => {
      closeSidebar();
      openMod(id);
    },
    [closeSidebar, openMod],
  );

  React.useEffect(() => {
    if (!mobileSidebarOpen) return;
    const panel = document.querySelector<HTMLElement>(".sidebar");
    if (!panel) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const background = [document.querySelector<HTMLElement>(".app-navigation"), detailRef.current].filter((node): node is HTMLElement => Boolean(node));
    const previousInert = background.map(node => node.inert);
    background.forEach(node => { node.inert = true; });
    const focusable = () => focusableElements(panel);
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeSidebar(); }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1]?.focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    };
    const media = window.matchMedia(compactWorkspace);
    const onResize = () => { if (!media.matches) closeSidebar(); };
    document.addEventListener("keydown", onKey);
    media.addEventListener("change", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      media.removeEventListener("change", onResize);
      background.forEach((node, index) => { node.inert = previousInert[index]; });
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [mobileSidebarOpen, closeSidebar, detailRef]);

  React.useEffect(() => {
    if (!mobileSidebarOpen) {
      return;
    }

    document.body.classList.add("drawer-open");
    return () => document.body.classList.remove("drawer-open");
  }, [mobileSidebarOpen]);

  // Only the first load after a reload or sign-in fades the content in; later navigation stays instant.
  const contentSettled = Boolean(modsets.loadState.error) || (modsetsReady && (!activeModset || modsReady || Boolean(mods.loadStates.mods.error)));
  const [contentEntered, setContentEntered] = React.useState(false);
  React.useEffect(() => {
    if (!auth.authUser) { setContentEntered(false); return; }
    if (!contentSettled || contentEntered) return;
    const timer = window.setTimeout(() => setContentEntered(true), 300);
    return () => window.clearTimeout(timer);
  }, [auth.authUser, contentSettled, contentEntered]);

  if (!auth.authChecked) {
    return <AuthFrame pending title="Checking session" subtitle="Please wait." />;
  }

  if (!auth.authUser) {
    return (
      <AuthFrame title="Arma Reforger Mod Manager" subtitle="Sign in to manage tracked Workshop mods.">
        <LoginForm
          oidcEnabled={auth.authConfig.oidc_enabled}
          oidcLoginUrl={auth.api.oidcLoginUrl}
          loginError={auth.loginError}
          notice={auth.loginNotice}
          loading={actions.loading}
          onSubmit={actions.login}
        />
      </AuthFrame>
    );
  }

  const authUser = auth.authUser;
  const showSidebar = !view.showModsetAdmin && !view.showUserAdmin && modsetsReady && activeModset;
  const releaseInfo = <ReleaseInfo key={`${authUser.id}:${authUser.role}`} api={auth.api} />;

  return (
    <main data-entry={contentEntered ? undefined : contentSettled ? "reveal" : "pending"}
      data-mod-added={addedMod.notice?.id === `${activeModset?.id}:${mods.selected?.id}` || undefined}
      className={`app-shell redesigned-shell ${view.showModsetAdmin || view.showUserAdmin || !modsetsReady || !activeModset ? "management-shell" : ""} ${mobileSidebarOpen ? "mobile-sidebar-open" : ""}`}>
      <a className="skip-link" href="#workspace-content" onClick={() => detailRef.current?.focus()}>Skip to content</a>
      <header className="app-navigation">
        <a className="navigation-brand" href="/" onClick={event => { event.preventDefault(); handleShowDashboard(); }}><BrandLogo /><strong>ARMM</strong></a>
        <nav aria-label="Main navigation">
          <button type="button" aria-current={!view.showModsetAdmin && !view.showUserAdmin ? "page" : undefined} onClick={handleShowDashboard}><Home size={18} /> Workspace</button>
          <button type="button" aria-current={view.showModsetAdmin ? "page" : undefined} onClick={handleShowModsetAdmin}><Layers3 size={18} /> Modsets</button>
          <button type="button" aria-current={view.showUserAdmin ? "page" : undefined} onClick={handleToggleSecurity}><Shield size={18} /> {authUser.role === "admin" ? "Administration" : "Settings"}</button>
        </nav>
        <details className="account-menu" onKeyDown={event => {
          if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
        }} onClick={event => {
          if ((event.target as HTMLElement).closest("button")) event.currentTarget.open = false;
        }}><summary><User size={18} /><span>{authUser.username}</span></summary><div>
          <button type="button" onClick={() => actions.updateThemePreference(authUser.theme_preference === "dark" ? "light" : "dark")}>
            {authUser.theme_preference === "dark" ? <Sun size={16} /> : <Moon size={16} />} {authUser.theme_preference === "dark" ? "Light mode" : "Dark mode"}
          </button>
          <button type="button" onClick={() => { closeSidebar(); view.showAccountView(); }}><Shield size={16} /> Account settings</button>
          <button type="button" onClick={actions.logout}><LogOut size={16} /> Sign out</button>
          {!showSidebar && releaseInfo}
        </div></details>
      </header>
      {mobileSidebarOpen && <button className="sidebar-backdrop" aria-label="Close mod list" onClick={closeSidebar} type="button" />}
      {showSidebar && <Sidebar
        releaseInfo={releaseInfo}
        loadState={mods.loadStates.mods}
        isMobileDrawerOpen={mobileSidebarOpen}
        loading={actions.loading}
        showDashboard={view.showDashboard}
        showModsetAdmin={view.showModsetAdmin}
        showUserAdmin={view.showUserAdmin}
        searchQuery={mods.searchQuery}
        statusFilter={mods.statusFilter}
        filterCue={filterCue}
        sortMode={mods.sortMode}
        isChildModset={Boolean(showSidebar.parent_modset_id)}
        childModsFirst={mods.childModsFirst}
        onChildModsFirstChange={mods.setChildModsFirst}
        mods={mods.sortedMods}
        totalModsCount={mods.mods.length}
        selectedModId={mods.selected?.id ?? null}
        onShowDashboard={handleShowDashboard}
        onSearchChange={mods.setSearchQuery}
        onStatusFilterChange={mods.setStatusFilter}
        onSortChange={mods.setSortMode}
        onOpenMod={handleOpenMod}
        onClose={closeSidebar}
      />}

      <DialogPresence>{view.showAddModDialog && (
        <AddModDialog
          modsetsLoad={modsets.loadState}
          loading={actions.loading}
          modsets={modsets.modsets.filter(modset => modset.can_edit)}
          activeModsetId={modsets.activeModsetId}
          onClose={view.closeAddModDialog}
          onSubmit={async (id, modsetId) => {
            const created = await actions.addMod(id, modsetId);
            if (!created) return;
            if (!filterMods([created], mods.searchQuery, "all").length) mods.setSearchQuery("");
            if (mods.statusFilter !== "all" && mods.statusFilter !== created.status) mods.setStatusFilter("all");
            addedMod.reveal(`${modsetId}:${created.id}`);
          }}
        />
      )}</DialogPresence>

      <section className="detail" id="workspace-content" tabIndex={-1} aria-label="Workspace content" ref={detailRef}>
        {!view.showModsetAdmin && !view.showUserAdmin && <header className={`workspace-toolbar${!view.showDashboard && mods.selected ? " workspace-toolbar-mod-detail" : ""}`}>
          <div className="workspace-context">
            <button className="icon-button mobile-drawer-button" onClick={openSidebar} disabled={!modsetsReady || !activeModset} type="button" aria-label="Open mod list"><Menu size={18} /></button>
            <label><span className="workspace-modset-label">Active modset</span><CustomSelect<number> value={modsets.activeModsetId ?? 0}
              options={!modsetsReady ? [{ value: 0, label: modsets.loadState.error ? "Modsets unavailable" : "Loading modsets…" }] : modsets.modsets.length ? [...(!activeModset ? [{ value: 0, label: "Select a modset" }] : []), ...modsets.modsets.map(set => ({ value: set.id, label: set.name }))] : [{ value: 0, label: "No accessible modset" }]}
              onChange={id => { if (id) { handleActivateModset(id); } }} disabled={actions.loading || !modsetsReady || !modsets.modsets.length} ariaLabel="Active modset" /></label>
          </div>
          <div className="workspace-actions">
            <button className="secondary-button compact review-updates-button" type="button"
              disabled={!canEdit || actions.loading || !updateCandidates.length}
              title={activeModset && !activeModset.can_edit ? "You need write access to update mods."
                : canEdit && !updateCandidates.length ? "No updates available for this modset." : undefined}
              onClick={() => { if (activeModset) { setUpdateNotice(null); setReviewModsetId(activeModset.id); } }}>
              <RefreshCw size={16} /> Review updates
            </button>
            <button className="secondary-button compact" type="button" disabled={!modsetsReady || !modsReady || !activeModset || actions.loading} onClick={() => activeModset && actions.exportModset(activeModset.id, activeModset.name).catch(() => null)}><Download size={16} /> Export modset</button>
            <button className="primary-button compact" type="button" disabled={!canEdit || actions.loading} title={activeModset && !activeModset.can_edit ? "You need write access to add mods." : undefined} onClick={handleShowAddMod}><Plus size={16} /> Add mod</button>
          </div>
        </header>}
        <DialogPresence>{canEdit && activeModset && reviewModsetId === activeModset.id && <ReviewUpdatesDialog
          modsetName={activeModset.name}
          parentName={activeModset.parent_modset_name}
          inheritedCount={mods.mods.filter(mod => mod.status === "UPDATE_AVAILABLE" && mod.parent_modset_id).length}
          childCount={activeModset.child_modsets_count ?? 0}
          initialCandidates={updateCandidates}
          onClose={() => setReviewModsetId(null)}
          onReload={() => mods.loadMods(true)}
          onApply={async selection => {
            const result = await auth.api.updateModVersions(activeModset.id, selection);
            if (result) {
              setUpdateNotice({ modsetId: activeModset.id, count: result.updated });
              await Promise.allSettled([mods.loadMods(), mods.loadModsetActivity()]);
            }
            return result;
          }}
        />}</DialogPresence>
        {updateNotice && updateNotice.modsetId === activeModset?.id &&
          <p className="muted" role="status">{updateNotice.count === 1 ? "1 mod updated." : `${updateNotice.count} mods updated.`}</p>}
        {actions.exportNotice && !view.showUserAdmin && <p className="muted" role="status">{actions.exportNotice}</p>}
        {actions.error && !view.showModsetAdmin && !view.showUserAdmin && <p className="error-box" role="alert">{actions.error}</p>}
        {!view.showModsetAdmin && !view.showUserAdmin && <ResourceStatus state={modsets.loadState} label="modsets" />}
        {routeError ? <div className="placeholder" role="alert"><h1 className="view-title">Page unavailable</h1><p>{routeError}</p>
          <button type="button" className="secondary-button" onClick={() => view.navigate({ view: "workspace", section: "users", modId: null,
            modsetId: activeModset?.id ?? modsets.modsets[0]?.id ?? null })}>Back to overview</button>
        </div> : !view.showModsetAdmin && !view.showUserAdmin && !modsetsReady ? null
        : !view.showModsetAdmin && !view.showUserAdmin && !activeModset ? <div className="placeholder"><h1 className="view-title">{modsets.modsets.length ? "Select a modset" : "No accessible modset"}</h1><p>{modsets.modsets.length ? "Choose an active modset above to open its workspace." : "Create a modset in Modsets or ask its owner for group access."}</p></div>
        : !view.showModsetAdmin && !view.showUserAdmin && !modsReady ? <ResourceStatus state={mods.loadStates.mods} label="mods" />
        : view.showDashboard ? (
          <Dashboard
            compactLayout={compactLayout}
            activityLoad={mods.loadStates.activity}
            schedulerLoad={mods.loadStates.scheduler}
            onFilterStatus={status => { mods.setStatusFilter(status); setFilterCue(cue => cue + 1); if (window.matchMedia(compactWorkspace).matches) openSidebar(); }}
            canEdit={canEdit}
            mods={mods.mods}
            modsetActivity={mods.modsetActivity}
            schedulerStatus={mods.schedulerStatus}
            openMod={handleOpenMod}
            activeModsetName={activeModsetName}
            loading={actions.loading}
            onAddMod={handleShowAddMod}
            modsetActivityPage={mods.modsetActivityPage}
            canPageBackModsetActivity={mods.canPageBackModsetActivity}
            canPageForwardModsetActivity={mods.canPageForwardModsetActivity}
            previousModsetActivityPage={mods.previousModsetActivityPage}
            nextModsetActivityPage={mods.nextModsetActivityPage}
            updateExportOrder={actions.updateExportOrder}
          />
        ) : view.showModsetAdmin ? (
          <ModsetManagement
            loadState={modsets.loadState}
            groupsLoad={groups.loadState}
            api={auth.api}
            groups={groups.directory}
            onAccessChanged={refreshAccess}
            modsets={modsets.modsets}
            activeModsetId={modsets.activeModsetId}
            loading={actions.loading}
            error={actions.error}
            createModset={actions.createModset}
            updateModset={actions.updateModset}
            duplicateModset={actions.duplicateModset}
            importModset={actions.importModset}
            deleteModset={actions.deleteModset}
            activateModset={activateAndOpenModset}
            exportModset={actions.exportModset}
          />
        ) : view.showUserAdmin ? (
          <>
          <UserAdmin key={adminSection}
            loadStates={admin.loadStates}
            groupsLoad={groups.loadState}
            section={adminSection}
            onSectionChange={section => { view.setAdminSection(section); detailRef.current?.scrollTo({ top: 0 }); }}
            actionError={actions.error}
            groups={groups.groups}
            groupError={groups.error}
            listSyncAccess={() => auth.api.listSyncAccess()}
            syncManagement={adminSection === "sync" ? <SyncAccessAdmin api={auth.api} /> : null}
            groupManagement={<GroupAdmin data={groups} users={admin.users} usersLoad={admin.loadStates.users} />}
            users={admin.users}
            webhooks={admin.discordWebhooks}
            modsets={admin.modsets}
            currentUser={authUser}
            loading={actions.loading || groups.loading}
            auditLogs={admin.auditLogs}
            auditFilter={admin.auditFilter}
            onAuditFilterChange={admin.changeAuditFilter}
            changeOwnPassword={actions.changeOwnPassword}
            updateAccentColor={actions.updateAccentColor}
            createDiscordWebhook={actions.createDiscordWebhook}
            createUser={actions.createUser}
            updateDiscordWebhook={actions.updateDiscordWebhook}
            updateUserAccount={actions.updateUserAccount}
            deleteUser={actions.deleteUser}
            deleteDiscordWebhook={actions.deleteDiscordWebhook}
            testDiscordWebhook={actions.testDiscordWebhook}
            loadAuditLogs={() => admin.loadAuditLogs(admin.auditLogPage).then(() => undefined)}
            auditLogPage={admin.auditLogPage}
            canPageBackAuditLogs={admin.canPageBackAuditLogs}
            canPageForwardAuditLogs={admin.canPageForwardAuditLogs}
            previousAuditLogPage={admin.previousAuditLogPage}
            nextAuditLogPage={admin.nextAuditLogPage}
          />
          </>
        ) : mods.selected ? (
          <>
          <ModDetail
            compactLayout={compactLayout}
            key={`${activeModset?.id}:${mods.selected.id}`}
            canEdit={canEdit}
            selected={mods.selected}
            loading={actions.loading}
            refreshState={mods.getModRefreshState(mods.selected.id)}
            saveState={mods.saveState}
            installedVersionEdit={mods.installedVersionEdit}
            setInstalledVersionEdit={mods.setInstalledVersionEdit}
            refreshMod={actions.refreshMod}
            removeMod={actions.removeMod}
            updateInstalledVersion={actions.updateInstalledVersion}
            changelogEntries={mods.changelogEntries}
            expandedChangelogVersions={mods.expandedChangelogVersions}
            toggleChangelogVersion={mods.toggleChangelogVersion}
            trackedDependencyMatches={mods.trackedDependencyMatches}
            allTrackedMods={mods.mods}
            openMod={handleOpenMod}
          />
          <ModSelectionConnector selectedModId={mods.selected.id} visibleMods={mods.sortedMods} />
          </>
        ) : (
          <div className="placeholder">
            <h1 className="view-title">{!activeModset ? "No accessible modset" : canEdit ? "Add a mod" : "No mods tracked"}</h1>
            <p>{!activeModset ? "Create a modset or ask its owner for group access." : canEdit ? "Use Add mod to start the first fetch." : "This modset is empty."}</p>
          </div>
        )}
      </section>
    </main>
  );
}

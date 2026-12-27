const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const baseUrl = (process.env.ARMM_TEST_URL || "http://127.0.0.1:4178").replace(
  /\/$/,
  "",
);
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.ARMM_TEST_CHROMIUM ? { executablePath: process.env.ARMM_TEST_CHROMIUM } : {}) });
  async function fixture() {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      }),
      page = await context.newPage();
    page.setDefaultTimeout(8000);
    const failures = new Set(),
      gates = new Map(),
      requests = [],
      errors = [];
    let active = 1,
      signedIn = true,
      role = "admin";
    const jobs = new Map();
    const latestVersions = new Map();
    const installedVersions = new Map();
    const added = new Map(),
      removed = new Set();
    page.on("pageerror", (e) => errors.push(e.message));
    const sets = [1, 2].map((id) => ({
      id,
      name: id === 1 ? "Operations" : "Reserve",
      owner_username: "admin",
      is_owner: true,
      can_edit: true,
      can_delete: true,
      can_manage_access: true,
      has_group_access: false,
      tracked_mods_count: 2,
    }));
    const user = () => ({
      id: 1,
      username: "admin",
      role,
      active_modset_id: active,
      theme_preference: "dark",
      auth_provider: "local",
      has_local_password: true,
    });
    const versions = [];
    const mod = (id, set) => ({
      id,
      name: `${set === 1 ? "Operations" : "Reserve"} ${id}`,
      size: id === "ABC" ? "1.2 KB" : "987.65 MB",
      current_version: installedVersions.get(`${set}:${id}`) ?? "1.0",
      latest_version: latestVersions.get(`${set}:${id}`) ?? "2.0",
      status: installedVersions.get(`${set}:${id}`) === (latestVersions.get(`${set}:${id}`) ?? "2.0")
        ? "UP_TO_DATE" : "UPDATE_AVAILABLE",
      dependencies: [],
      dependents: [],
      versions,
      blocking_dependents: [],
      core_dependents: [],
      load_order: 500,
      source_url: null,
    });
    // Never let an incorrectly configured frontend send test actions to a real API.
    await context.route("**/*", (route) => {
      const request = route.request();
      if (
        new URL(request.url()).origin !== new URL(baseUrl).origin ||
        ["fetch", "xhr"].includes(request.resourceType())
      ) {
        errors.push("Unexpected request outside mocked /api: " + request.url());
        return route.abort();
      }
      return route.continue();
    });
    await context.route("**/api/**", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname.replace("/api", ""),
        method = req.method(),
        set = Number(url.searchParams.get("modset_id") || 1),
        key =
          path === "/mods"
            ? method === "POST"
              ? "add"
              : `mods:${set}`
            : method === "DELETE"
              ? "remove"
              : path;
      requests.push({ path, method, set });
      if (gates.has(key)) await gates.get(key).promise;
      if (failures.has(key)) {
        await route.fulfill({
          status: 503,
          json: { detail: "Temporary failure" },
        });
        return;
      }
      let data;
      if (path === "/auth/config")
        data = { local_login_enabled: true, oidc_enabled: true };
      else if (path === "/release-status")
        data = {
          version: "0.2.8",
          revision: null,
          repository_url: "https://github.com/morok101st/Arma-Reforger-Mod-Manager",
          update: role === "admin" ? { version: "0.2.9", url: "https://github.com/morok101st/Arma-Reforger-Mod-Manager/releases/tag/v0.2.9" } : null,
        };
      else if (path === "/auth/me") data = signedIn ? user() : null;
      else if (path === "/auth/login") {
        signedIn = true;
        data = user();
      } else if (path === "/auth/logout") {
        signedIn = false;
        data = {};
      } else if (path === "/modsets" || path === "/admin/modsets") data = sets;
      else if (path === "/users") data = [{ ...user(), is_active: true }];
      else if (path === "/refresh-jobs") data = Array.from(jobs.values()).filter(job => job.modset_id === set);
      else if (path.match(/^\/mods\/[^/]+\/refresh-job$/)) {
        const id = path.split("/")[2], key = `${set}:${id}`;
        const previous = jobs.get(key);
        data = previous && ["queued", "running"].includes(previous.state) ? previous : {
          mod_id: id, modset_id: set, attempt: String(Date.now()), state: "running",
          requested_at: new Date().toISOString(), started_at: new Date().toISOString(), completed_at: null, error: null,
        };
        jobs.set(key, data);
      }
      else if (path === "/groups") data = [];
      else if (path === "/audit") data = [{
        id: 1, actor_username: "admin", action: "login_failed", entity_type: "user",
        entity_id: "5", detail: { old_role: "user", new_role: "admin" }, ip_address: "192.0.2.25", user_agent: null,
        created_at: "2026-11-14T12:00:00Z",
      }];
      else if (path === "/admin/groups") data = [
        { id: 1, name: "Server operators", description: "Manage server configuration", user_ids: [], modset_grants: [{ modset_id: 1, modset_name: "Core access", permission: "read" }, { modset_id: 2, modset_name: "Event access", permission: "write" }] },
      ];
      else if (path === "/discord-webhooks") data = [
        { id: 1, name: "Workshop alerts", masked_webhook_url: "discord.com/api/webhooks/…", is_active: true, modset_ids: [1] },
      ];
      else if (path.endsWith("/activity")) data = [];
      else if (path.match(/^\/modsets\/\d+\/activate$/)) {
        active = Number(path.split("/")[2]);
        data = user();
      } else if (path.match(/^\/modsets\/\d+\/version-updates$/)) {
        const target = Number(path.split("/")[2]);
        const changes = req.postDataJSON();
        if (changes.some(change => mod(change.id, target).latest_version !== change.latest_version)) {
          await route.fulfill({ status: 409, json: { detail: "Versions changed" } });
          return;
        }
        for (const change of changes) installedVersions.set(`${target}:${change.id}`, change.latest_version);
        data = { updated: changes.length };
      } else if (path === "/mods" && method === "POST") {
        data = mod(req.postDataJSON().id, set);
        added.set(`${set}:${data.id}`, data);
      } else if (path.startsWith("/mods/") && method === "PATCH") {
        const id = path.split("/")[2];
        installedVersions.set(`${set}:${id}`, req.postDataJSON().current_version);
        data = mod(id, set);
      } else if (path.startsWith("/mods/") && method === "DELETE") {
        removed.add(`${set}:${path.split("/")[2]}`);
        data = {};
      } else if (path === "/mods")
        data = [
          mod("ABC", set),
          mod("DEF", set),
          ...Array.from(added.values()).filter(
            (m) => added.get(`${set}:${m.id}`) === m,
          ),
        ].filter((m) => !removed.has(`${set}:${m.id}`));
      else if (path === "/admin/sync-access") data = [];
      else if (path === "/scheduler/status")
        data = {
          scheduler_timezone: "Europe/Berlin",
          automatic_run_times: ["10:00", "19:00"],
        };
      else throw new Error(`Unhandled ${method} ${path}`);
      await route.fulfill({ status: 200, json: data });
    });
    return {
      page,
      context,
      failures,
      requests,
      errors,
      versions,
      addAttentionFixtures(count = 6) {
        for (let index = 1; index <= count; index++) {
          const id = `EXTRA${index}`;
          added.set(`1:${id}`, { ...mod(id, 1), status: "UNKNOWN", latest_version: null });
        }
      },
      stageDependency(latest, pending) {
        added.set("1:DEP", {
          ...mod("DEP", 1), current_version: null, latest_version: latest,
          metadata_refresh_pending: pending, status: "NOT_INSTALLED", dependency_origin: true,
        });
      },
      setLatestVersion(id, version) {
        latestVersions.set(`1:${id}`, version);
      },
      finishRefresh(set, id, state, latest) {
        const key = `${set}:${id}`;
        if (latest) latestVersions.set(key, latest);
        jobs.set(key, { ...jobs.get(key), state, completed_at: new Date().toISOString(), error: state === "failed" ? "Interrupted" : null });
      },
      hold(key) {
        let resolve;
        const promise = new Promise((r) => (resolve = r));
        gates.set(key, { promise, resolve });
      },
      release(key) {
        const gate = gates.get(key);
        gates.delete(key);
        gate?.resolve();
      },
      login(value) {
        signedIn = value;
      },
      role(value) {
        role = value;
      },
      async start(query = "") {
        await page.goto(baseUrl + "/" + query);
      },
      async close() {
        assert.deepEqual(errors, []);
        await context.close();
      },
    };
  }
  async function test(name, fn) {
    const f = await fixture();
    try {
      await fn(f);
      console.log("PASS", name);
    } catch (e) {
      console.log("FAIL URL", f.page.url());
      console.log((await f.page.locator("body").innerText()).slice(0, 1500));
      throw e;
    } finally {
      await f.close();
    }
  }
  try {
    await test("release version and GitHub link appear on desktop and mobile; update is admin-only", async (f) => {
      const p = f.page;
      const footer = p.getByLabel("ARMM release");
      await f.start("?modset=1");
      await footer.getByText("ARMM v0.2.8").waitFor();
      assert.equal(await footer.getByRole("link", { name: "GitHub" }).getAttribute("href"),
        "https://github.com/morok101st/Arma-Reforger-Mod-Manager");
      const update = footer.getByRole("link", { name: "Update to v0.2.9 available" });
      await update.waitFor();
      assert.match(await update.getAttribute("href"), /releases\/tag\/v0\.2\.9$/);
      if (process.env.ARMM_TEST_SCREENSHOTS) {
        await p.locator(".sidebar").screenshot({ path: process.env.ARMM_TEST_SCREENSHOTS + "/release-desktop.png" });
      }
      await p.setViewportSize({ width: 320, height: 720 });
      await p.getByRole("button", { name: "Open mod list" }).click();
      await update.waitFor();
      await p.waitForFunction(() => {
        const link = document.querySelector(".sidebar-release-update");
        if (!link) return false;
        const bounds = link.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= window.innerWidth && bounds.bottom <= window.innerHeight;
      });
      if (process.env.ARMM_TEST_SCREENSHOTS) {
        await p.locator(".sidebar").screenshot({ path: process.env.ARMM_TEST_SCREENSHOTS + "/release-mobile.png" });
      }
      f.role("user");
      await p.setViewportSize({ width: 1440, height: 1000 });
      await f.start("?modset=1");
      await footer.getByText("ARMM v0.2.8").waitFor();
      assert.equal(await update.count(), 0);
    });
    await test("mod list arrow keys follow visible order and keep focus without wrapping or intercepting search", async (f) => {
      const p = f.page;
      await f.start("?modset=1&mod=ABC");
      const rows = p.locator(".sidebar .mod-row");
      await rows.first().click();
      const check = async index => {
        await p.waitForFunction(i => {
          const row = document.querySelectorAll(".sidebar .mod-row")[i];
          return row && row === document.activeElement && row.getAttribute("aria-current") === "page";
        }, index);
      };
      await check(0);
      await p.keyboard.press("ArrowUp");
      await check(0);
      await p.keyboard.press("ArrowDown");
      await check(1);
      assert.equal(new URL(p.url()).searchParams.get("mod"), "DEF");
      await p.keyboard.press("ArrowDown");
      await check(1);
      await p.keyboard.press("ArrowUp");
      await check(0);
      const search = p.getByPlaceholder("Name or Workshop ID");
      await search.fill("ABC");
      const url = p.url();
      await p.keyboard.press("ArrowDown");
      assert.equal(p.url(), url);
      assert.equal(await search.evaluate(el => el === document.activeElement), true);
      await rows.first().click();
      await p.keyboard.press("ArrowDown");
      await check(0);
      assert.equal(await rows.count(), 1);
    });
    await test("workspace toolbar wraps its actions as a group", async ({ page, start }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await start("?modset=1");
      const selector = page.getByRole("combobox", { name: "Active modset" });
      const exportButton = page.getByRole("button", { name: "Export modset" });
      const addButton = page.getByRole("button", { name: "Add mod" });
      const reviewButton = page.getByRole("button", { name: "Review updates" });
      await reviewButton.waitFor();
      const bottom = box => box.y + box.height;
      assert.equal(bottom(await selector.boundingBox()), bottom(await exportButton.boundingBox()));
      assert((await reviewButton.boundingBox()).x < (await exportButton.boundingBox()).x);
      await page.setViewportSize({ width: 1100, height: 900 });
      assert.equal(bottom(await reviewButton.boundingBox()), bottom(await exportButton.boundingBox()));
      assert.equal(bottom(await exportButton.boundingBox()), bottom(await addButton.boundingBox()));
      await page.setViewportSize({ width: 390, height: 844 });
      assert(bottom(await selector.boundingBox()) < (await exportButton.boundingBox()).y);
      assert(bottom(await reviewButton.boundingBox()) < (await exportButton.boundingBox()).y);
      assert.equal(bottom(await exportButton.boundingBox()), bottom(await addButton.boundingBox()));
    });
    await test("selected mod connector follows the list scroll position", async ({ page, start }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await start("?modset=1&mod=ABC");
      const path = page.locator(".mod-selection-connector path");
      await page.waitForFunction(() => document.querySelector(".mod-selection-connector path")?.hasAttribute("d"));
      const toolbar = page.locator(".workspace-toolbar");
      const toolbarTop = (await toolbar.boundingBox()).y;
      assert.equal(toolbarTop, (await page.locator(".detail").boundingBox()).y);
      await page.addStyleTag({ content: ".mod-detail { min-height: 1400px; }" });
      await page.locator(".detail").evaluate(detail => { detail.scrollTop = 120; });
      assert.equal(await page.locator(".detail").evaluate(detail => detail.scrollTop), 120);
      assert.equal((await toolbar.boundingBox()).y, toolbarTop);
      await page.locator(".detail").evaluate(detail => { detail.scrollTop = 0; });
      const initial = await path.getAttribute("d");
      assert.match(initial, /^M [\d.]+ [\d.]+ H [\d.]+$/);
      await page.locator(".mod-list").evaluate(list => {
        list.style.maxHeight = "75px";
        list.scrollTop = 8;
      });
      await page.waitForFunction(previous => {
        const current = document.querySelector(".mod-selection-connector path")?.getAttribute("d");
        return current && current !== previous;
      }, initial);
      const bracket = page.locator(".mod-detail-bracket");
      assert.equal(await bracket.evaluate(node => getComputedStyle(node).animationName), "mod-bracket-open");
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await bracket.evaluate(node => getComputedStyle(node).animationName), "none");
      await page.getByPlaceholder("Name or Workshop ID").fill("DEF");
      await page.waitForFunction(() => !document.querySelector(".mod-selection-connector path")?.hasAttribute("d"));
    });
    await test("connector moves on selection and Workspace actions acknowledge filter and copy", async ({ page, start }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.copiedText = text; } } });
        const animate = Element.prototype.animate;
        window.workspaceAnimations = [];
        Element.prototype.animate = function (frames, options) {
          if (this.matches(".mod-selection-connector path, .browser-active-filter")) {
            window.workspaceAnimations.push(this.matches("path") ? "connector" : "filter");
          }
          return animate.call(this, frames, options);
        };
      });
      await start("?modset=1&mod=ABC");
      const path = page.locator(".mod-selection-connector path");
      await page.waitForFunction(() => document.querySelector(".mod-selection-connector path")?.hasAttribute("d"));
      await page.getByRole("button", { name: /Operations DEF/ }).click();
      await page.waitForFunction(() => window.workspaceAnimations.includes("connector"));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.getByRole("button", { name: /Operations ABC/ }).click();
      await page.getByRole("heading", { name: "Operations ABC", exact: true }).waitFor();
      assert.equal(await path.evaluate(el => el.getAnimations().length), 0);
      await page.getByRole("button", { name: "Copy Workshop ID", exact: true }).click();
      await page.getByRole("button", { name: "Copy Workshop ID", exact: true }).locator(".copy-confirmation-icon").waitFor();
      assert.equal(await page.evaluate(() => window.copiedText), "ABC");
      const copyJson = page.getByRole("button", { name: "Copy JSON", exact: true });
      await copyJson.click();
      await copyJson.locator(".copy-confirmation-icon").waitFor();
      assert.equal(await page.evaluate(() => JSON.parse(window.copiedText).modId), "ABC");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.getByRole("button", { name: "Back to overview", exact: true }).click();
      await page.getByRole("button", { name: /^Update available/ }).click();
      await page.getByRole("button", { name: "Clear filter: Update available", exact: true }).waitFor();
      await page.waitForFunction(() => window.workspaceAnimations.includes("filter"));
    });
    await test("overview disclosures open, reverse and respect reduced motion", async (f) => {
      const p = f.page;
      f.addAttentionFixtures();
      await f.start("?modset=1");
      for (const width of [1440, 320]) {
        await p.setViewportSize({ width, height: 800 });
        for (const selector of [".priority-card", ".export-order-card", ".activity-card"]) {
          const card = p.locator(selector);
          const toggle = card.locator("button[aria-expanded]").first();
          const panel = card.locator(".dashboard-disclosure");
          const settle = () => panel.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
          await p.emulateMedia({ reducedMotion: "no-preference" });
          await toggle.click();
          await settle();
          assert((await panel.boundingBox()).height > 0);
          if (selector !== ".priority-card") {
            await p.waitForFunction(selector => {
              const rect = document.querySelector(selector).getBoundingClientRect();
              const toolbar = document.querySelector(".workspace-toolbar");
              const top = getComputedStyle(toolbar).position === "sticky" ? toolbar.getBoundingClientRect().bottom : 0;
              return rect.top >= top && (rect.bottom <= innerHeight || rect.top <= top + 13);
            }, selector, { timeout: 3000 });
          }
          assert.equal(await panel.evaluate(el => el.inert), false);
          await toggle.click();
          await toggle.evaluate(el => el.click());
          await settle();
          assert.equal(await toggle.getAttribute("aria-expanded"), "true");
          await toggle.click();
          await settle();
          assert(await panel.evaluate(el => el.inert && el.offsetHeight === 0));
          await p.emulateMedia({ reducedMotion: "reduce" });
          await toggle.click();
          assert(await panel.evaluate(el => el.offsetHeight > 0 && !el.getAnimations().length));
          await toggle.click();
          assert(await panel.evaluate(el => el.offsetHeight === 0));
          assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
      }
    });
    await test("mobile overview prioritizes statuses and shows the full attention list", async (f) => {
      const p = f.page;
      f.addAttentionFixtures();
      await p.setViewportSize({ width: 320, height: 720 });
      await f.start("?modset=1");
      const health = p.locator(".version-health-card");
      await health.waitFor();
      const bounds = await health.boundingBox();
      assert(bounds.y + bounds.height <= 720);
      assert((await p.locator(".dashboard-stats").boundingBox()).y > bounds.y);
      assert.equal(await health.getByRole("button").count(), 4);
      const attention = p.locator(".priority-card");
      const extra = attention.locator(".attention-extra");
      assert.equal((await extra.boundingBox()).height, 0);
      assert(await extra.evaluate(el => el.inert));
      assert.equal(await attention.locator(".compact-list").getByRole("button").count(), 6);
      await attention.getByRole("button", { name: "Show all", exact: true }).click();
      assert.equal(await attention.locator(".compact-list").getByRole("button").count(), 8);
      await extra.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      assert((await extra.boundingBox()).height > 0);
      assert.equal(await extra.evaluate(el => el.inert), false);
      await attention.getByRole("button", { name: "Show fewer", exact: true }).click();
      assert.equal(await attention.locator(".compact-list").getByRole("button").count(), 6);
      await p.getByRole("button", { name: "Open mod list", exact: true }).click();
      await p.getByLabel("Search mods").fill("ABC");
      await p.getByRole("button", { name: "Close mod list", exact: true }).first().click();
      await health.getByRole("button", { name: /^Update available/ }).click();
      assert.equal(await p.getByLabel("Search mods").inputValue(), "ABC");
      assert.equal(await p.locator(".mod-row").count(), 1);
      await p.locator(".mod-row").click();
      await p.locator(".mod-version-section").getByRole("button", { name: "Check updates", exact: true }).waitFor();
      await p.locator(".mod-detail-footer").getByRole("button", { name: "Remove mod", exact: true }).waitFor();
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.setViewportSize({ width: 1440, height: 900 });
      const heading = p.locator(".mod-detail-header");
      await heading.getByRole("button", { name: "Check updates", exact: true }).waitFor();
      await heading.getByRole("button", { name: "Remove mod", exact: true }).waitFor();
      assert.equal(await p.locator(".mod-detail-footer").count(), 0);
      await p.getByRole("button", { name: "Back to overview", exact: true }).click();
      await health.waitFor();
      assert((await p.locator(".dashboard-stats").boundingBox()).y < (await health.boundingBox()).y);
      await attention.getByRole("button", { name: "Show all", exact: true }).click();
      assert.equal(await attention.locator(".compact-list").getByRole("button").count(), 8);
      assert.equal(await attention.locator(".section-count").innerText(), "8");
    });
    await test("refresh survives reload and second tab, completes and retries after interruption", async (f) => {
      const p = f.page;
      await f.start("?modset=1&mod=ABC");
      const refresh = p.getByRole("button", { name: "Check updates", exact: true });
      await refresh.click();
      await p.getByRole("button", { name: "Checking…", exact: true }).waitFor();
      await p.reload();
      const checking = p.getByRole("button", { name: "Checking…", exact: true });
      await checking.waitFor();
      assert.equal(await checking.isDisabled(), true);
      const second = await f.context.newPage();
      await second.goto(p.url());
      const secondChecking = second.getByRole("button", { name: "Checking…", exact: true });
      await secondChecking.waitFor();
      assert.equal(await secondChecking.isDisabled(), true);
      assert.equal(f.requests.filter(r => r.path.endsWith("/refresh-job")).length, 1);
      f.finishRefresh(1, "ABC", "succeeded");
      await p.getByText("Update check completed.", { exact: true }).waitFor();
      assert.equal(await refresh.isEnabled(), true);
      await refresh.click();
      await checking.waitFor();
      f.finishRefresh(1, "ABC", "failed");
      await p.getByText("Update check failed or was interrupted. Select Check updates to try again.", { exact: true }).waitFor();
      assert.equal(await refresh.isEnabled(), true);
      await p.reload();
      await p.getByText("Update check failed or was interrupted. Select Check updates to try again.", { exact: true }).waitFor();
      await refresh.click();
      await checking.waitFor();
      await second.close();
    });
    await test("refresh job polling slows only when the modset is idle", async (f) => {
      const p = f.page;
      await p.clock.install();
      await f.start("?modset=1&mod=ABC");
      const refresh = p.getByRole("button", { name: "Check updates", exact: true });
      await p.waitForFunction(() => Array.from(document.querySelectorAll("button")).some(button =>
        button.textContent.trim() === "Check updates" && !button.disabled));
      const polls = () => f.requests.filter(request => request.path === "/refresh-jobs").length;
      const pollResponse = () => p.waitForResponse(response => new URL(response.url()).pathname === "/api/refresh-jobs");
      const idleCount = polls();
      await p.clock.runFor(28000);
      assert.equal(polls(), idleCount);

      const focusPoll = pollResponse();
      await p.evaluate(() => window.dispatchEvent(new Event("focus")));
      await focusPoll;
      const started = pollResponse();
      await refresh.click();
      await p.getByRole("button", { name: "Checking…", exact: true }).waitFor();
      await started;
      await p.locator(".mod-row").filter({ hasText: "Operations DEF" }).click();
      await p.getByRole("heading", { name: "Operations DEF", exact: true }).waitFor();
      f.finishRefresh(1, "ABC", "succeeded", "3.0");
      const completionPoll = pollResponse();
      await p.clock.runFor(2500);
      await completionPoll;
      await p.locator(".mod-row").filter({ hasText: "Operations ABC" }).getByText("1.0 / 3.0").waitFor();
      const completedCount = polls();
      await p.clock.runFor(28000);
      assert.equal(polls(), completedCount);
      const idlePoll = pollResponse();
      await p.clock.runFor(2500);
      await idlePoll;
    });
    await test("dependency metadata appears during a background check without a reload", async (f) => {
      const p = f.page;
      f.stageDependency(null, true);
      await f.start("?modset=1&mod=DEP");
      const versions = p.locator(".mod-version-comparison");
      await versions.getByText("Latest version · Checking…", { exact: true }).waitFor();
      f.stageDependency("2.0", true);
      await versions.getByText("2.0", { exact: true }).waitFor();
      await versions.getByText("Latest version · Checking…", { exact: true }).waitFor();
      f.stageDependency("2.1", false);
      await versions.getByText("2.1", { exact: true }).waitFor();
      await versions.getByText("Latest version", { exact: true }).waitFor();
      await versions.getByText("Not installed", { exact: true }).waitFor();
    });
    await test("the sidebar reveals a new selection and keeps its scroll position during metadata polling", async (f) => {
      const p = f.page;
      f.addAttentionFixtures(80);
      f.stageDependency("1.0", true);
      await f.start("?modset=1&mod=ABC");
      const list = p.locator(".mod-list");
      const selected = list.locator(".mod-row.active");
      await selected.getByText("Operations ABC").waitFor();
      const readScroll = () => list.evaluate(node => node.scrollTop);
      await list.evaluate(node => { node.scrollTop = node.scrollHeight; });
      const scrollPosition = await readScroll();
      assert.ok(scrollPosition > 1000);
      f.stageDependency("1.1", false);
      const dependency = list.getByRole("button", { name: /Operations DEP/ });
      await dependency.getByText(/1\.1/).waitFor();
      assert.equal(await readScroll(), scrollPosition);

      await list.getByRole("button", { name: /Operations EXTRA80\b/ }).click();
      await selected.getByText("Operations EXTRA80", { exact: true }).waitFor();
      assert.ok(await readScroll() > 1000);
      await p.goBack();
      await selected.getByText("Operations ABC").waitFor();
      await p.waitForFunction(() => document.querySelector(".mod-list").scrollTop === 0);
    });
    await test("review updates keeps unchecked mods and asks for confirmation again when versions change", async (f) => {
      const p = f.page;
      f.stageDependency("2.0", false);
      await f.start("?modset=1");
      const button = p.getByRole("button", { name: "Review updates" });
      await button.click();
      const dialog = p.getByRole("dialog", { name: "Review updates" });
      const abc = dialog.getByRole("checkbox", { name: /Operations ABC/ });
      const def = dialog.getByRole("checkbox", { name: /Operations DEF/ });
      assert.equal(await dialog.getByRole("checkbox").count(), 2);
      assert.equal(await abc.isChecked(), true);
      assert.equal(await def.isChecked(), true);
      await def.uncheck();
      f.setLatestVersion("ABC", "3.0");
      await dialog.getByRole("button", { name: "Update 1 mod", exact: true }).click();
      await dialog.getByRole("alert").getByText(/Review the refreshed list/).waitFor();
      assert.equal(await abc.isChecked(), false);
      await dialog.getByText("1.0 → 3.0").waitFor();
      await abc.check();
      await dialog.getByRole("button", { name: "Update 1 mod", exact: true }).click();
      await p.getByText("1 mod updated.", { exact: true }).waitFor();
      await dialog.waitFor({ state: "hidden" });
      await button.click();
      assert.equal(await dialog.getByRole("checkbox").count(), 1);
      assert.equal(await def.isChecked(), true);
      await dialog.getByRole("button", { name: "Update 1 mod", exact: true }).click();
      await dialog.waitFor({state: "hidden"});
      assert(await button.isDisabled());
    });
    await test("mod details keep metadata aligned and review updates for the whole modset", async ({page, start}) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await start("?modset=1&mod=ABC");
      const lastChecked = page.locator(".mod-header-metadata").getByText("Last checked", { exact: true });
      const position = () => lastChecked.evaluate(el => el.getBoundingClientRect().left);
      const left = await position();
      await page.getByRole("button", { name: /Operations DEF/ }).click();
      await page.getByRole("heading", { name: "Operations DEF" }).waitFor();
      assert.equal(await position(), left);
      await page.getByRole("button", { name: "Review updates" }).click();
      const dialog = page.getByRole("dialog", { name: "Review updates" });
      assert.equal(await dialog.getByRole("checkbox").count(), 2);
      await dialog.getByRole("button", { name: "Update 2 mods" }).click();
      await page.getByText("2 mods updated.", { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("mod"), "DEF");
      assert(await page.getByRole("button", { name: "Review updates" }).isDisabled());
    });
    for (const width of [1440, 390]) {
      await test(`version feedback stays in place and changelog toggles at ${width}px`, async f => {
        f.versions.push({ version: "2.0", changelog: "Updated terrain" }, { version: "1.0", changelog: "Initial release" });
        const p = f.page;
        await p.setViewportSize({ width, height: 900 });
        await f.start("?modset=1&mod=ABC");
        const height = () => p.locator(".mod-version-section").evaluate(el => el.offsetHeight);
        const initial = await height();
        await p.getByRole("button", { name: "Check updates", exact: true }).click();
        await p.locator(".mod-feedback[aria-hidden=false] .refresh-spin").waitFor();
        assert.equal(await height(), initial);
        f.finishRefresh(1, "ABC", "succeeded");
        await p.getByText("Update check completed.", { exact: true }).waitFor();
        assert.equal(await height(), initial);
        await p.getByRole("button", { name: "Set to latest" }).click();
        await p.getByText("Installed version saved.", { exact: true }).waitFor();
        assert.equal(await height(), initial);
        const item = p.locator(".changelog-entry").last();
        const toggle = item.getByRole("button");
        const panel = item.locator(".changelog-disclosure");
        assert.equal((await panel.boundingBox()).height, 0);
        await toggle.click();
        await panel.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
        assert((await panel.boundingBox()).height > 0);
        await p.emulateMedia({ reducedMotion: "reduce" });
        await toggle.click();
        assert(await panel.evaluate(el => el.inert && !el.offsetHeight && !el.getAnimations().length));
      });
    }
    await test("mod controls handle interrupted transitions and restore keyboard focus", async ({page, start}) => {
      await start("?modset=1&mod=ABC");
      const filters = page.getByRole("button", { name: "Show filters" });
      const panel = page.locator(".browser-filters");
      await filters.click();
      await filters.press("Enter");
      assert(await panel.evaluate(el => el.inert));
      await filters.press("Enter");
      await panel.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      assert(await panel.evaluate(el => !el.inert && el.offsetHeight > 0));
      const version = page.getByRole("combobox", { name: "Installed version" });
      await version.click();
      await page.keyboard.press("Escape");
      await version.press("Enter");
      await page.getByRole("option", { name: "No installed version", exact: true }).click();
      const save = page.getByRole("button", { name: "Save version" });
      await save.click();
      await page.getByRole("dialog", { name: "Dependency follow-up" }).waitFor();
      await page.keyboard.press("Escape");
      assert(await save.evaluate(el => document.activeElement === el));
      await page.locator(".mod-detail dialog").waitFor({ state: "detached" });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await filters.click();
      assert(await panel.evaluate(el => !el.offsetHeight && !el.getAnimations().length));
      const remove = page.getByRole("button", { name: "Remove mod", exact: true });
      await remove.click();
      assert(await page.getByRole("dialog").evaluate(el => !el.getAnimations().length));
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert(await remove.evaluate(el => document.activeElement === el));
    });
    await test("the version editor offers one action for the latest version or a pending selection", async (f) => {
      const p = f.page;
      await f.start("?modset=1&mod=ABC");
      const editor = p.locator(".version-editor");
      const latest = editor.getByRole("button", { name: "Set to latest", exact: true });
      const save = editor.getByRole("button", { name: "Save version", exact: true });
      const version = editor.getByRole("combobox", { name: "Installed version", exact: true });
      await latest.waitFor();
      assert.equal(await save.count(), 0);
      await version.click();
      await p.getByRole("option", { name: "No installed version", exact: true }).click();
      await save.waitFor();
      assert.equal(await latest.count(), 0);
      await version.click();
      await p.getByRole("option", { name: "1.0 (Installed)", exact: true }).click();
      await latest.click();
      await p.locator(".mod-version-comparison > div").first().getByText("2.0", { exact: true }).waitFor();
      assert.equal(await p.locator(".mod-version-comparison > div").first().locator("strong").textContent(), "2.0");
    });
    await test("changed Workshop version is highlighted and a saved version gets a scoped confirmation", async (f) => {
      const p = f.page;
      await p.emulateMedia({ reducedMotion: "reduce" });
      await f.start("?modset=1&mod=ABC");
      await p.getByRole("button", { name: "Check updates", exact: true }).click();
      await p.getByRole("button", { name: "Checking…", exact: true }).waitFor();
      f.finishRefresh(1, "ABC", "succeeded", "3.0");
      const highlight = p.locator(".latest-version-highlight");
      await highlight.getByText("3.0", { exact: true }).waitFor();
      assert.equal(await highlight.evaluate(el => getComputedStyle(el).animationName), "none");
      await p.getByRole("combobox", { name: "Installed version", exact: true }).click();
      await p.getByRole("option", { name: /3\.0/ }).click();
      const save = p.getByRole("button", { name: "Save version", exact: true });
      await save.click();
      await p.getByRole("status").getByText("Installed version saved.", { exact: true }).waitFor();
      await save.locator(".lucide-circle-check").waitFor();
      // The confirmation icon must not wrap the label onto a second line.
      const select = p.getByRole("combobox", { name: "Installed version", exact: true });
      assert.equal((await save.boundingBox()).height, (await select.boundingBox()).height);
      const [content, available] = await save.evaluate(el => [el.scrollWidth, el.clientWidth]);
      assert(content <= available);
      await p.getByRole("button", { name: /Operations DEF/ }).click();
      await p.getByRole("heading", { name: "Operations DEF", exact: true }).waitFor();
      assert.equal(await p.getByText("Installed version saved.", { exact: true }).isVisible(), false);
    });
    await test("refresh status failure recovers and fits mobile in both themes", async (f) => {
      const p = f.page;
      await p.setViewportSize({ width: 390, height: 844 });
      f.failures.add("/refresh-jobs");
      await f.start("?modset=1&mod=ABC");
      await p.getByText("Update check status is unavailable. Reconnecting automatically…", { exact: true }).waitFor();
      assert.equal(await p.getByRole("button", { name: "Check updates", exact: true }).isDisabled(), true);
      for (const theme of ["dark", "light"]) {
        await p.evaluate(t => document.documentElement.dataset.theme = t, theme);
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (process.env.ARMM_TEST_SCREENSHOTS) {
          require("node:fs").mkdirSync(process.env.ARMM_TEST_SCREENSHOTS, { recursive: true });
          await p.screenshot({ path: require("node:path").join(process.env.ARMM_TEST_SCREENSHOTS, `refresh-error-${theme}.png`), fullPage: true });
        }
      }
      f.failures.delete("/refresh-jobs");
      await p.waitForFunction(() => Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === "Check updates")?.disabled === false);
      await p.getByRole("button", { name: "Check updates", exact: true }).click();
      await p.getByRole("button", { name: "Checking…", exact: true }).waitFor();
    });
    await test("view/mod history, reload, exact copied links and sidebar filter independence", async (f) => {
      const p = f.page;
      await f.start();
      await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      assert.equal(new URL(p.url()).searchParams.get("modset"), "1");
      await p.locator(".mod-row").filter({ hasText: "Operations ABC" }).click();
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      const abc = p.url();
      await p.locator(".mod-row").filter({ hasText: "Operations DEF" }).click();
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      await p.goBack();
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      assert.equal(p.url(), abc);
      await p.goForward();
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      await p.reload();
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      await p.getByLabel("Search mods").fill("ABC");
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      assert.equal(new URL(p.url()).searchParams.get("mod"), "DEF");
      await p.getByRole("button", { name: "Modsets", exact: true }).click();
      assert.equal(new URL(p.url()).searchParams.get("view"), "modsets");
      await p.reload();
      await p
        .getByRole("button", { name: "Open modset Reserve", exact: true })
        .waitFor();
      await p.goBack();
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      await p.goto(abc);
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
    });
    await test("administration sections and account restore through back/forward and reload", async (f) => {
      const p = f.page;
      await f.start("?view=admin&section=groups");
      await p.getByRole("heading", { name: /^Groups(?: \d+)?$/ }).waitFor();
      const nav = p.getByRole("navigation", {
        name: "Administration sections",
      });
      await nav.getByRole("button", { name: "Discord", exact: true }).click();
      await p
        .getByRole("heading", { name: "Discord webhooks", exact: true })
        .waitFor();
      await nav.getByRole("button", { name: "Audit log", exact: true }).click();
      await p.reload();
      await p
        .getByRole("heading", { name: "Audit log", exact: true })
        .waitFor();
      assert.equal(new URL(p.url()).searchParams.get("section"), "audit");
      const auditRow = p.locator("details.audit-row");
      const summary = auditRow.locator("summary");
      await summary.getByText("Failure", { exact: true }).waitFor();
      const ipAddress = auditRow.getByText("192.0.2.25", { exact: true });
      assert.equal(await ipAddress.isVisible(), false);
      await summary.focus();
      await p.keyboard.press("Enter");
      await ipAddress.waitFor({ state: "visible" });
      await auditRow.getByText("User → Admin", { exact: true }).waitFor();
      await summary.click();
      await ipAddress.waitFor({ state: "hidden" });
      await p.goBack();
      await p
        .getByRole("heading", { name: "Discord webhooks", exact: true })
        .waitFor();
      await p.goBack();
      await p.getByRole("heading", { name: /^Groups(?: \d+)?$/ }).waitFor();
      await p.goForward();
      await p
        .getByRole("heading", { name: "Discord webhooks", exact: true })
        .waitFor();
      await p.locator(".account-menu summary").click();
      await p
        .getByRole("button", { name: "Account settings", exact: true })
        .click();
      await p.reload();
      await p
        .getByRole("heading", { name: "Account settings", exact: true })
        .waitFor();
      assert.equal(new URL(p.url()).searchParams.get("view"), "account");
    });
    await test("mobile administration rows keep actions beside the name", async ({ page, start }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      for (const section of ["users", "groups", "discord"]) {
        await start(`?view=admin&section=${section}`);
        const row = page.locator(".admin-records-table tbody tr").first();
        const summary = row.locator("summary");
        const identity = row.locator(".modset-name-cell");
        await summary.waitFor();
        const menuBox = await summary.boundingBox();
        const nameBox = await identity.boundingBox();
        assert(menuBox.x >= nameBox.x + nameBox.width, section);
        assert(menuBox.y < nameBox.y + nameBox.height, section);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), section);
        if (section === "groups") {
          await row.getByRole("listitem").filter({ hasText: "Core access" }).getByText("Read", { exact: true }).waitFor();
          await row.getByRole("listitem").filter({ hasText: "Event access" }).getByText("Write", { exact: true }).waitFor();
        }
      }
      await start("?view=admin&section=users");
      await page.locator(".users-table summary").first().click();
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      const role = page.getByRole("dialog").getByRole("combobox", { name: /^Role for / });
      await role.waitFor();
      assert(await role.evaluate(node => node === document.activeElement));
    });
    await test("user dialogs keep errors local and delete separately", async ({ page, start, f }) => {
      await start("?view=admin&section=users");
      const openRow = async (action) => {
        await page.locator(".users-table summary").first().click();
        await page.locator(".users-table").getByRole("button", { name: action, exact: true }).click();
      };
      const dialog = page.getByRole("dialog");
      await page.getByRole("button", { name: "Create user", exact: true }).click();
      await dialog.getByLabel("Username", { exact: true }).fill("bad name");
      await dialog.getByLabel("Initial password", { exact: true }).fill("not-a-real-password");
      assert(await dialog.getByRole("button", { name: "Create", exact: true }).isDisabled());
      await page.keyboard.press("Escape");
      await openRow("Edit");
      assert(await dialog.getByRole("button", { name: "Save", exact: true }).isDisabled());
      assert.equal(await dialog.getByRole("button", { name: "Delete", exact: true }).count(), 0);
      await page.route("**/api/users/*", (route) => route.fulfill({ status: 400, json: { detail: "Rejected for test." } }));
      await dialog.getByLabel("Reset password", { exact: true }).fill("not-a-real-password");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await dialog.getByText("Rejected for test.").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await dialog.count(), 0);
      await page.getByText("Rejected for test.").waitFor({ state: "detached" });
      await openRow("Edit");
      assert.equal(await page.getByText("Rejected for test.").count(), 0);
      await page.keyboard.press("Escape");
      await page.route("**/api/users", (route) => route.fulfill({ json: [{ id: 2, username: "viewer", role: "user", is_active: true, auth_provider: "local", last_login_at: null }] }));
      await start("?view=admin&section=users");
      await openRow("Delete");
      await page.getByRole("dialog", { name: "Delete user viewer" }).waitFor();
      assert.equal(await dialog.getByRole("button", { name: "Save", exact: true }).count(), 0);
      assert(await dialog.getByRole("button", { name: "Cancel", exact: true }).evaluate(node => node === document.activeElement));
    });
    await test("group dialogs keep errors local and delete separately", async ({ page, start }) => {
      await start("?view=admin&section=groups");
      const openRow = async (action) => {
        await page.locator(".groups-table summary").first().click();
        await page.locator(".groups-table").getByRole("button", { name: action, exact: true }).click();
      };
      const dialog = page.getByRole("dialog");
      await openRow("Edit");
      assert.equal(await dialog.getByRole("tab", { name: /^Members/ }).getAttribute("aria-selected"), "true");
      assert(await dialog.getByRole("button", { name: "Save", exact: true }).isDisabled());
      assert.equal(await dialog.getByRole("button", { name: "Delete", exact: true }).count(), 0);
      await dialog.getByRole("tab", { name: "General" }).click();
      await page.route("**/api/admin/groups/*", (route) => route.fulfill({ status: 409, json: { detail: "Rejected for test." } }));
      await dialog.getByLabel("Name", { exact: true }).fill("Renamed");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await dialog.getByText("Rejected for test.").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await dialog.count(), 0);
      await page.getByText("Rejected for test.").waitFor({ state: "detached" });
      await openRow("Delete");
      assert(await dialog.getByRole("button", { name: "Cancel", exact: true }).evaluate(node => node === document.activeElement));
      assert.equal(await dialog.getByRole("button", { name: "Save", exact: true }).count(), 0);
      await dialog.getByRole("button", { name: "Delete", exact: true }).click();
      await dialog.getByText("Rejected for test.").waitFor();
      await page.keyboard.press("Escape");
      await page.getByLabel("Search groups", { exact: true }).fill("no such group");
      await page.getByText("No groups match this search.").waitFor();
    });
    await test("long member lists keep members first and a stable height", async ({ page, start }) => {
      const many = Array.from({ length: 60 }, (_, index) => ({ id: index + 100, username: `user-${String(index).padStart(2, "0")}`, role: "user", is_active: true, auth_provider: "local", last_login_at: null }));
      await page.route("**/api/users", (route) => route.fulfill({ json: many }));
      await start("?view=admin&section=groups");
      // The section reloads on mount and briefly disables its buttons; a click in that gap is lost.
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Create group", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("tab", { name: /^Members/ }).click();
      const list = dialog.locator(".group-member-list");
      const height = () => list.evaluate((node) => node.getBoundingClientRect().height);
      await list.locator("label").nth(59).waitFor({ state: "attached" });
      const before = await height();
      assert(await list.evaluate((node) => node.scrollHeight > node.clientHeight));
      await list.getByRole("checkbox", { name: "user-42" }).check();
      assert.equal(await list.locator("label").first().textContent(), "user-00");
      await dialog.getByLabel("Show selected only").check();
      assert.equal(await list.locator("label").count(), 1);
      await list.getByRole("checkbox", { name: "user-42" }).uncheck();
      assert.equal(await list.locator("label").count(), 1);
      await dialog.getByLabel("Find members").fill("nobody");
      await dialog.getByText("No matches.").waitFor();
      assert.equal(await height(), before);
    });
    await test("webhook dialogs warn, validate and keep errors local", async ({ page, start }) => {
      await start("?view=admin&section=discord");
      const openRow = async (action) => {
        await page.locator(".discord-table summary").first().click();
        await page.locator(".discord-table").getByRole("button", { name: action, exact: true }).click();
      };
      const dialog = page.getByRole("dialog");
      const longError = "Rejected for test: https://example.invalid/" + "x".repeat(160);
      await page.route("**/api/discord-webhooks/1**", (route) => route.fulfill({ status: 502, json: { detail: longError } }));
      await openRow("Test");
      await page.getByText("Workshop alerts: Rejected for test", { exact: false }).waitFor();
      assert.equal(await page.getByText("Test sent").count(), 0);
      await openRow("Edit");
      assert.equal(await dialog.getByText("Rejected for test", { exact: false }).count(), 0);
      assert.equal(await dialog.getByRole("tab", { name: /^Modsets/ }).getAttribute("aria-selected"), "true");
      assert(await dialog.getByRole("button", { name: "Save", exact: true }).isDisabled());
      await dialog.getByRole("button", { name: "None", exact: true }).click();
      await dialog.getByRole("tab", { name: "General", exact: true }).click();
      await dialog.getByLabel("Webhook URL", { exact: true }).fill("http://example.com");
      assert(await dialog.getByRole("button", { name: "Save", exact: true }).isDisabled());
      await dialog.getByLabel("Webhook URL", { exact: true }).fill("");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await dialog.getByText("Rejected for test", { exact: false }).waitFor();
      assert(await dialog.locator(".dialog-panel").evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
      await page.keyboard.press("Escape");
      await openRow("Delete");
      assert.equal(await dialog.getByText("Rejected for test", { exact: false }).count(), 0);
      await page.keyboard.press("Escape");
    });
    await test("user dialogs warn about sync keys that outlive the user", async ({ page, start }) => {
      await page.route("**/api/users", (route) => route.fulfill({ json: [{ id: 7, username: "second.admin", role: "admin", is_active: true, auth_provider: "local", has_local_password: true, last_login_at: null }] }));
      // A slow check must not move the dialog buttons once the dialog is open.
      await page.route("**/api/admin/sync-access", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.fulfill({ json: [{ modset_id: 1, modset_name: "Alpha", created_by_user_id: 7, can_enable: true, configuration: { name: "Community" } }] });
      });
      await start("?view=admin&section=users");
      await page.waitForLoadState("networkidle");
      const openRow = async (action) => {
        await page.locator(".users-table summary").first().click();
        await page.locator(".users-table").getByRole("button", { name: action, exact: true }).click();
      };
      const dialog = page.getByRole("dialog");
      const warning = dialog.getByText("second.admin issued the keys for: Community.", { exact: false });
      const actionsTop = async () => (await dialog.locator(".dialog-actions").boundingBox()).y;
      await openRow("Delete");
      await dialog.waitFor();
      assert.equal(await warning.count(), 1);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await openRow("Edit");
      await dialog.waitFor();
      assert.equal(await warning.count(), 1);
      await page.waitForTimeout(250);
      const before = await actionsTop();
      await dialog.getByRole("combobox", { name: /^Status for / }).click();
      await page.getByRole("option", { name: "Disabled", exact: true }).click();
      assert.equal(await actionsTop(), before);
    });
    await test("audit filters search every entry and show names", async ({ page, start }) => {
      const asked = [];
      await page.route("**/api/audit?**", (route) => {
        const query = new URL(route.request().url()).searchParams;
        asked.push([query.get("category"), query.get("offset")]);
        const entry = (id) => ({ id, actor_username: "admin", action: "group_updated", entity_type: "user", entity_id: "9", detail: { name: "Mappers", user_ids: [] }, ip_address: null, user_agent: null, created_at: "2026-09-01T10:00:00Z" });
        route.fulfill({ json: query.get("category") === "modset" ? [] : Array.from({ length: 26 }, (_, index) => entry(index + 1)) });
      });
      await start("?view=admin&section=audit");
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await page.getByText("Page 2", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Users", exact: true }).last().click();
      await page.getByText("Page 1", { exact: true }).waitFor();
      assert.deepEqual(asked.at(-1), ["user", "0"]);
      await page.getByText("admin · group Mappers", { exact: true }).first().waitFor();
      await page.getByRole("button", { name: "Modsets", exact: true }).last().click();
      await page.getByText("No audit entries match this filter.").waitFor();
    });
    await test("overview shows a hint instead of empty cards", async ({ page, start }) => {
      await page.route("**/api/mods?**", (route) => route.request().method() === "GET" ? route.fulfill({ json: [] }) : route.fallback());
      await start("?modset=1");
      const empty = page.locator(".overview-empty");
      await empty.waitFor();
      assert.equal(await page.locator(".dashboard-grid").count(), 0);
      await page.getByRole("heading", { name: "Modset changes" }).waitFor();
      await empty.getByRole("button", { name: "Add mod" }).click();
      await page.getByRole("dialog").getByText("Add mod").first().waitFor();
    });
    await test("export order search keeps positions and errors stay in the section", async ({ page, start }) => {
      const many = Array.from({ length: 30 }, (_, index) => ({ id: `M${index}`, name: `Searchable ${String(index).padStart(2, "0")}`, current_version: "1.0", latest_version: "1.0", status: "UP_TO_DATE", dependencies: [], dependents: [], versions: [], blocking_dependents: [], core_dependents: [], source_url: null, load_order: 500 + index * 10 }));
      await page.route("**/api/mods?**", (route) => route.request().method() === "GET" ? route.fulfill({ json: many }) : route.fallback());
      await page.route("**/export-order**", (route) => route.fulfill({ status: 409, json: { detail: "Rejected for test" } }));
      await start("?modset=1");
      const card = page.locator(".export-order-card");
      await card.getByRole("button", { name: "Expand" }).click();
      const table = card.locator(".export-order-table");
      assert(await table.evaluate((node) => getComputedStyle(node).overflowY === "auto" && node.clientHeight < innerHeight));
      // A drag past the lower or upper edge scrolls the list.
      const dragTo = (where) => card.evaluate((node, edge) => {
        const list = node.querySelector(".export-order-table"), data = new DataTransfer();
        list.querySelector(".export-order-grip").dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: data }));
        const rect = list.getBoundingClientRect();
        window.dragTimer = setInterval(() => document.dispatchEvent(new DragEvent("dragover", { bubbles: true, clientY: edge === "below" ? rect.bottom + 30 : rect.top - 30 })), 20);
      }, where);
      const stopDrag = () => card.evaluate((node) => { clearInterval(window.dragTimer); node.querySelector(".export-order-grip").dispatchEvent(new DragEvent("dragend", { bubbles: true })); });
      await table.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await dragTo("below");
      await page.waitForFunction(() => document.querySelector(".export-order-table").scrollTop > 200);
      await stopDrag();
      await dragTo("above");
      await page.waitForFunction(() => document.querySelector(".export-order-table").scrollTop === 0);
      await stopDrag();
      await card.getByLabel("Find a mod").fill("Searchable 07");
      assert.equal(await card.locator(".export-order-row:not(.export-order-header)").count(), 1);
      await card.getByRole("cell", { name: "Export position 8 for Searchable 07" }).waitFor();
      assert.equal(await card.locator('.export-order-grip[draggable="true"]').count(), 0);
      await card.getByRole("button", { name: "Move Searchable 07 up" }).click();
      await card.getByText("Rejected for test").waitFor();
      assert.equal(await page.getByText("Rejected for test").count(), 1);
    });
    await test("export and review say what they leave out", async ({ page, start }) => {
      const base = { latest_version: "2.0", dependencies: [], dependents: [], versions: [], blocking_dependents: [], core_dependents: [], source_url: null, load_order: 500 };
      const rows = [
        { ...base, id: "OWN", name: "Own mod", current_version: "1.0", status: "UPDATE_AVAILABLE" },
        { ...base, id: "INH", name: "Inherited mod", current_version: "1.0", status: "UPDATE_AVAILABLE", parent_modset_id: 2, parent_modset_name: "Reserve" },
        { ...base, id: "NONE", name: "Uninstalled mod", current_version: null, status: "NOT_INSTALLED" },
      ];
      await page.route("**/api/mods?**", (route) => route.request().method() === "GET" ? route.fulfill({ json: rows }) : route.fallback());
      await page.route("**/api/modsets/1/export", (route) => route.fulfill({ json: [{ modId: "OWN", name: "Own mod", version: "1.0" }, { modId: "INH", name: "Inherited mod", version: "1.0" }] }));
      await start("?modset=1");
      await page.getByRole("button", { name: "Review updates" }).click();
      const dialog = page.getByRole("dialog", { name: "Review updates" });
      await dialog.getByText("1 inherited update is managed in the parent modset.").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Export modset" }).click();
      await page.getByRole("status").filter({ hasText: "Operations exported with 2 mods. 1 without an installed version was left out." }).waitFor();
    });
    await test("add mod reads the ID from a Workshop address and the mod search clears", async ({ page, start }) => {
      await start("?modset=1");
      await page.getByRole("button", { name: "Add mod" }).click();
      const input = page.getByRole("dialog", { name: "Add mod" }).getByLabel("Workshop ID");
      await input.fill("https://reforger.armaplatform.com/workshop/672B195EAD3036D4-SomeMod");
      assert.equal(await input.inputValue(), "672B195EAD3036D4");
      await page.keyboard.press("Escape");
      const search = page.getByLabel("Search mods");
      await search.fill("zzz");
      await search.press("Escape");
      assert.equal(await search.inputValue(), "");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Open mod list" }).click();
      await search.fill("zzz");
      await search.press("Escape");
      assert.equal(await search.inputValue(), "");
      assert.equal(await search.isVisible(), true);
      await search.press("Escape");
      await search.waitFor({ state: "hidden" });
    });
    await test("password change and sign-in say what happened", async ({ page, start }) => {
      await page.route("**/api/auth/password", (route) => route.fulfill({ json: {} }));
      await start("?view=account");
      assert.equal(await page.getByLabel("Current password").count(), 0);
      await page.getByRole("button", { name: "Change password" }).click();
      const dialog = page.getByRole("dialog", { name: "Change password" });
      const submit = dialog.getByRole("button", { name: "Change password" });
      assert.equal(await page.getByLabel("Current password").evaluate((node) => node === document.activeElement), true);
      await page.getByLabel("Current password").fill("old-password-123");
      await page.getByLabel("New password", { exact: true }).fill("new-password-123");
      await page.getByLabel("Repeat new password").fill("new-password-124");
      await submit.click();
      await page.getByText("The new passwords do not match.").waitFor();
      assert.equal(await page.getByRole("alert").count(), 1);
      await page.getByLabel("Repeat new password").fill("new-password-123");
      await submit.click();
      await page.getByRole("status").filter({ hasText: "Password changed. Sign in with your new password." }).waitFor();
      assert.equal(await page.getByLabel("Username").evaluate((node) => node === document.activeElement), true);
    });
    for (const [section, path, action, record] of [
      ["users", "users", "Create user", {username: "new.operator", role: "user", is_active: true, auth_provider: "local"}],
      ["groups", "admin/groups", "Create group", {name: "New team", user_ids: [], modset_grants: []}],
      ["discord", "discord-webhooks", "Add webhook", {name: "New alerts", masked_webhook_url: "example.invalid", modset_ids: [], is_active: true}],
    ]) {
      await test(`new ${section} entries are revealed by ID`, async ({page, start}) => {
        const rows = Array.from({length: 25}, (_, id) => ({...record, id: id+1, name: "Existing", username: "existing"+id}));
        await page.route("**/api/"+path, route => {
          if (route.request().method() === "GET") return route.fulfill({ json: rows });
          const created = {...record, id: 100};
          rows.push(created);
          return route.fulfill({ json: created });
        });
        await start("?view=admin&section="+section);
        if (section !== "discord") await page.getByLabel("Search "+section).fill("existing");
        await page.getByRole("button", {name: action, exact: true}).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel(record.username ? "Username" : "Name", {exact:true}).fill(record.username || record.name);
        if (section === "users") await dialog.getByLabel("Initial password", {exact:true}).fill("only-for-testing");
        if (section === "discord") await dialog.getByLabel("Webhook URL", {exact:true}).fill("https://example.invalid/test");
        await dialog.getByRole("button", {name: section === "discord" ? "Add" : "Create", exact:true}).click();
        const row = page.locator("tr[data-confirmed]");
        await row.waitFor();
        assert((await row.innerText()).includes(record.username || record.name));
        await page.waitForFunction(() => {
          const box = document.querySelector("tr[data-confirmed]")?.getBoundingClientRect();
          return box && box.top >= 0 && box.bottom <= innerHeight;
        }, null, {timeout: 2500});
      });
    }
    await test("the session check only shows up when it is slow", async ({ page, start }) => {
      let answer;
      const held = new Promise((resolve) => { answer = resolve; });
      await page.route("**/api/auth/me", async (route) => { await held; await route.fallback(); });
      const loading = start("?modset=1");
      const card = page.locator(".auth-pending .auth-card");
      await card.waitFor({ state: "attached" });
      assert.equal(await card.evaluate((el) => getComputedStyle(el).opacity), "0");
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".auth-pending .auth-card")).opacity === "1");
      answer();
      await loading;
    });
    await test("content fades in after the navigation on the first load only", async ({ page, start }) => {
      let answer;
      const held = new Promise((resolve) => { answer = resolve; });
      await page.route("**/api/mods?**", async (route) => { await held; await route.fallback(); });
      const loading = start("?modset=1");
      await page.locator('.app-shell[data-entry="pending"]').waitFor({ state: "attached" });
      const opacity = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).opacity);
      assert.equal(await opacity(".app-navigation"), "1");
      assert.equal(await opacity(".app-shell > .detail"), "0");
      assert.equal(await opacity(".app-shell > .sidebar"), "0");
      answer();
      await loading;
      await page.locator(".app-shell:not([data-entry])").waitFor();
      await page.getByRole("button", { name: "Modsets", exact: true }).click();
      assert.equal(await opacity(".app-shell > .detail"), "1");
    });
    await test("narrow pages stack actions at full width on one background", async ({ page, start }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      const fills = async (button, container) => {
        const [inner, outer] = [await button.boundingBox(), await container.boundingBox()];
        assert(inner.width >= outer.width - 1, `${inner.width} of ${outer.width}`);
      };
      await start("?view=account");
      const password = page.getByRole("button", { name: "Change password", exact: true });
      await fills(password, password.locator(".."));
      const background = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.equal(await background(".app-shell"), await background(".app-shell > .detail"));
      await start("?view=admin&section=audit");
      for (const name of ["Previous", "Next"]) await fills(page.getByRole("button", { name, exact: true }), page.locator(".list-pagination"));
      await start("?modset=1&mod=ABC");
      await fills(page.getByRole("button", { name: "Check updates", exact: true }), page.locator(".mod-version-actions"));
    });
    await test("a pasted modset is validated, then imported", async ({ page, start }) => {
      const imports = [];
      await page.route("**/api/modsets/import/validate", (route) => route.fulfill({ json: route.request().postDataJSON().mod_ids.map((modId) => ({
        modId, status: modId === "MISSING" ? "not_found" : "ok", name: modId, latest_version: "1.0.0", versions: modId === "ALPHA" ? ["0.9.0"] : [], source: modId === "BRAVO" ? "database" : "workshop", dependencies: modId === "ALPHA" ? ["DEPEND"] : [],
      })) }));
      await page.route("**/api/modsets/import/name-available?*", (route) => route.fulfill({ json: { available: new URL(route.request().url()).searchParams.get("name") !== "Operations" } }));
      await page.route("**/api/modsets/import", (route) => {
        imports.push(route.request().postDataJSON());
        return imports.length === 1 ? route.fulfill({ status: 409, json: { detail: "Modset name already exists" } })
          : route.fulfill({ status: 201, json: { id: 1, name: "Operations" } });
      });
      for (const width of [1440, 390]) {
        imports.length = 0;
        await page.setViewportSize({ width, height: 900 });
        await start("?view=modsets");
        await page.getByRole("button", { name: "Import modset", exact: true }).click();
        const dialog = page.getByRole("dialog");
        const json = dialog.getByLabel("Modset JSON");
        const nameField = dialog.getByLabel("Name", { exact: true });
        const submit = dialog.getByRole("button", { name: "Import", exact: true });
        const validate = dialog.getByRole("button", { name: "Validate", exact: true });
        const back = dialog.getByRole("button", { name: "Back", exact: true });
        const actionsTop = async () => (await dialog.locator(".dialog-actions").boundingBox()).y;
        await page.waitForTimeout(250);
        const top = await actionsTop();
        await nameField.fill("Operations");
        await json.fill(JSON.stringify([{ modId: "MISSING", name: "Gone", version: "1.0.0" }]));
        await dialog.getByText("A modset with this name already exists.").waitFor();
        assert(await validate.isDisabled(), "a taken name must block the next step");
        assert.equal(await actionsTop(), top);
        await nameField.fill("Imported");
        await validate.click();
        await dialog.getByText("Gone (MISSING): not found in the Workshop.").waitFor();
        // Within the second step the footer stays where it is, whatever the result.
        const stepTwoTop = await actionsTop();
        await dialog.getByRole("button", { name: "Validate again", exact: true }).waitFor();
        await back.click();
        await json.fill(JSON.stringify([{ modId: "BRAVO" }, { modId: "alpha", version: "8.0.0" }]));
        await validate.click();
        const rows = dialog.getByRole("list", { name: "Checked mods" }).getByRole("listitem");
        await dialog.getByText("2 mods ready: 1 with a version, 1 without.").waitFor();
        await dialog.getByText("1 further dependency is tracked without a version.").waitFor();
        await dialog.getByText("1 already in a modset, 2 new from the Workshop.").waitFor();
        await dialog.getByText("1 warning, listed first. You can still import.").waitFor();
        assert.match(await rows.first().innerText(), /ALPHA[\s\S]*Version 8\.0\.0[\s\S]*not listed[\s\S]*Workshop/);
        assert.match(await rows.nth(1).innerText(), /BRAVO[\s\S]*No installed version[\s\S]*Database/);
        assert.equal(await rows.count(), 3);
        assert.equal(await actionsTop(), stepTwoTop);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await back.click();
        assert.equal(await nameField.inputValue(), "Imported");
        await validate.click();
        await submit.click();
        await dialog.getByRole("alert").filter({ hasText: "Modset name already exists" }).waitFor();
        await submit.click();
        await dialog.waitFor({ state: "detached" });
        await page.getByText("Modset imported.", { exact: true }).waitFor();
        assert.deepEqual(imports[1], { name: "Imported", mods: [{ modId: "BRAVO", version: null }, { modId: "ALPHA", version: "8.0.0" }] });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    });
    await test("the accent color is chosen in the account settings and applies to light mode", async ({ page, start }) => {
      const me = { id: 1, username: "admin", role: "admin", theme_preference: "light", accent_color: "green", active_modset_id: 1, auth_provider: "local", has_local_password: true };
      await page.route("**/api/auth/me", (route) => route.fulfill({ json: me }));
      await page.route("**/api/auth/accent", (route) => {
        me.accent_color = route.request().postDataJSON().accent_color;
        return route.fulfill({ json: me });
      });
      await start("?view=account");
      const primary = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--md-sys-color-primary").trim());
      assert(await page.getByRole("radio", { name: "Green" }).isChecked());
      assert.equal(await primary(), "#2f6f5f");
      await page.getByText("Blue", { exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.accent === "blue");
      assert.equal(await primary(), "#2f5fd0");
      me.theme_preference = "dark";
      await start("?view=account");
      await page.getByRole("heading", { name: "Session", exact: true }).waitFor();
      assert.equal(await primary(), "#ffce3a");
      assert.equal(await page.getByRole("group", { name: "Accent color" }).count(), 0, "dark mode offers no accent choice");
    });
    await test("the header switch changes the theme at once and returns when saving fails", async ({ page, start }) => {
      const saved = [];
      let fail = false;
      await page.route("**/api/auth/theme", (route) => {
        saved.push(route.request().postDataJSON().theme_preference);
        return fail ? route.fulfill({ status: 500, json: { detail: "Could not save the theme." } }) : route.fulfill({ json: {} });
      });
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 });
        saved.length = 0;
        fail = false;
        await start();
        const toggle = page.getByRole("switch", { name: "Dark mode" });
        const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
        assert.equal(await toggle.getAttribute("aria-checked"), "true");
        await toggle.click();
        await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
        assert.equal(await toggle.getAttribute("aria-checked"), "false");
        await toggle.press("Space");
        await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
        await page.waitForFunction(() => !document.documentElement.classList.contains("theme-changing"));
        assert.deepEqual(saved, ["light", "dark"]);
        fail = true;
        await toggle.click();
        await page.getByText("Could not save the theme.").first().waitFor();
        assert.equal(await theme(), "dark");
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.locator(".account-menu summary").click();
      assert.equal(await page.locator(".account-menu").getByRole("button", { name: /(Light|Dark) mode/ }).count(), 0);
    });
    await test("creation dialogs focus the first text field", async ({ page, start }) => {
      for (const [route, action, field] of [
        ["?view=modsets", "Create modset", "Name"],
        ["?view=admin&section=users", "Create user", "Username"],
        ["?view=admin&section=groups", "Create group", "Name"],
        ["?view=admin&section=discord", "Add webhook", "Name"],
      ]) {
        await start(route);
        const opener = page.getByRole("button", { name: action, exact: true });
        await opener.click();
        const input = page.getByRole("dialog").getByLabel(field, { exact: true });
        await input.waitFor();
        assert(await input.evaluate(node => node === document.activeElement), action);
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert(await opener.evaluate(node => node === document.activeElement), action);
      }
    });
    await test("legacy Discord links and delayed mod loading retain intended selection", async (f) => {
      f.hold("mods:2");
      await f.start("?modset=2&mod=DEF");
      await f.page
        .getByText("Loading mods…", { exact: true })
        .first()
        .waitFor();
      assert.equal(new URL(f.page.url()).searchParams.get("mod"), "DEF");
      assert.equal(
        await f.page
          .getByRole("heading", { name: "Operations ABC", exact: true })
          .count(),
        0,
      );
      f.release("mods:2");
      await f.page
        .getByRole("heading", { name: "Reserve DEF", exact: true })
        .waitFor();
      await f.page.reload();
      await f.page
        .getByRole("heading", { name: "Reserve DEF", exact: true })
        .waitFor();
      assert.equal(f.requests.filter((r) => r.method !== "GET").length, 0);
    });
    await test("failed list reads preserve URL and retry selects original target", async (f) => {
      f.failures.add("/modsets");
      await f.start("?modset=2&mod=DEF");
      await f.page
        .getByText("Could not load modsets.", { exact: true })
        .waitFor();
      assert.equal(new URL(f.page.url()).searchParams.get("modset"), "2");
      f.failures.delete("/modsets");
      f.failures.add("mods:2");
      await f.page.getByRole("button", { name: "Retry", exact: true }).click();
      await f.page
        .getByText("Could not load mods.", { exact: true })
        .first()
        .waitFor();
      assert.equal(new URL(f.page.url()).searchParams.get("mod"), "DEF");
      f.failures.delete("mods:2");
      await f.page
        .locator(".detail")
        .getByRole("button", { name: "Retry", exact: true })
        .click();
      await f.page
        .getByRole("heading", { name: "Reserve DEF", exact: true })
        .waitFor();
    });
    await test("local login retains requested destination", async (f) => {
      f.login(false);
      await f.start("?modset=2&mod=DEF");
      await f.page.getByLabel("Username", { exact: true }).fill("admin");
      await f.page
        .getByLabel("Password", { exact: true })
        .fill("test-password");
      await f.page
        .getByRole("button", { name: "Sign in", exact: true })
        .click();
      await f.page
        .getByRole("heading", { name: "Reserve DEF", exact: true })
        .waitFor();
    });
    await test("OIDC round-trip restores destination once from same-tab storage", async (f) => {
      f.login(false);
      await f.start("?view=admin&section=groups&modset=2");
      await f.page
        .getByRole("button", { name: "Sign in with OIDC", exact: true })
        .waitFor();
      await f.page.route("**/api/auth/oidc/login", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html",
          body: "OIDC provider fixture",
        }),
      );
      await f.page
        .getByRole("button", { name: "Sign in with OIDC", exact: true })
        .click();
      await f.page.waitForURL("**/api/auth/oidc/login");
      f.login(true);
      await f.page.goto(baseUrl + "/");
      await f.page
        .getByRole("heading", { name: /^Groups(?: \d+)?$/ })
        .waitFor();
      assert.equal(new URL(f.page.url()).searchParams.get("modset"), "2");
      assert.equal(
        await f.page.evaluate(() =>
          sessionStorage.getItem("armm.loginDestination"),
        ),
        null,
      );
    });
    await test("unavailable targets and malformed links provide recovery without URL rewrite", async (f) => {
      for (const query of [
        "?modset=999&mod=ABC",
        "?modset=2&mod=MISSING",
        "?view=invalid",
        "?modset=bad",
        "?view=admin&section=bad",
      ]) {
        await f.start(query);
        await f.page
          .getByRole("heading", { name: "Page unavailable", level: 1, exact: true })
          .waitFor();
        assert.equal(new URL(f.page.url()).search, query);
        await f.page
          .locator(".detail")
          .getByRole("button", { name: "Back to overview", exact: true })
          .click();
        await f.page
          .getByRole("heading", { name: "Overview", exact: true })
          .waitFor();
      }
    });
    await test("non-admin cannot open administrative URL; account remains available", async (f) => {
      f.role("user");
      await f.start("?view=admin&section=users");
      await f.page
        .getByText("You do not have access to this administration page.", {
          exact: true,
        })
        .waitFor();
      assert.equal(
        f.requests.some((r) => r.path === "/users"),
        false,
      );
      await f.start("?view=account");
      await f.page
        .getByRole("heading", { name: "Account settings", exact: true })
        .waitFor();
    });
    await test("switch modsets then back restores prior mod despite persisted server preference", async (f) => {
      const p = f.page;
      await f.start("?modset=1&mod=DEF");
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      await p
        .getByRole("combobox", { name: "Active modset", exact: true })
        .click();
      await p.getByRole("option", { name: "Reserve", exact: true }).click();
      await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      assert.equal(new URL(p.url()).searchParams.get("modset"), "2");
      await p.goBack();
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
      await p.reload();
      await p
        .getByRole("heading", { name: "Operations DEF", exact: true })
        .waitFor();
    });
    await test("late mod responses and activation cannot overwrite newer browser navigation", async (f) => {
      const p = f.page;
      await f.start("?modset=1&mod=ABC");
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      await p.getByRole("button", { name: "Modsets", exact: true }).click();
      f.hold("/modsets/2/activate");
      await p
        .getByRole("button", { name: "Open modset Reserve", exact: true })
        .click();
      await p.waitForTimeout(100);
      await p.goBack();
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      f.release("/modsets/2/activate");
      await p.waitForTimeout(500);
      assert.equal(new URL(p.url()).searchParams.get("modset"), "1");
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      f.hold("mods:2");
      await p
        .getByRole("combobox", { name: "Active modset", exact: true })
        .click();
      await p.getByRole("option", { name: "Reserve", exact: true }).click();
      await p.getByText("Loading mods…", { exact: true }).first().waitFor();
      await p.goBack();
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      f.release("mods:2");
      await p.waitForTimeout(400);
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
    });
    await test("adding to another modset opens its exact URL and deleting returns to overview", async (f) => {
      const p = f.page;
      await f.start("?modset=1");
      await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      await p.getByRole("button", { name: "Add mod", exact: true }).click();
      let dialog = p.getByRole("dialog");
      const workshopId = dialog.getByLabel("Workshop ID", { exact: true });
      await workshopId.waitFor();
      assert(await workshopId.evaluate(input => input === document.activeElement));
      await workshopId.fill("NEW");
      await dialog
        .getByRole("combobox", { name: "Target modset", exact: true })
        .click();
      await p.getByRole("option", { name: "Reserve", exact: true }).click();
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await p
        .getByRole("heading", { name: "Reserve NEW", exact: true })
        .waitFor();
      assert.equal(new URL(p.url()).searchParams.get("modset"), "2");
      assert.equal(new URL(p.url()).searchParams.get("mod"), "NEW");
      await p.locator("[data-mod-added] .mod-row.active").waitFor();
      await p.getByRole("button", { name: "Remove mod", exact: true }).click();
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Remove", exact: true })
        .click();
      await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      assert.equal(new URL(p.url()).searchParams.has("mod"), false);
      await p.goBack();
      await p
        .getByText("This mod is no longer tracked in this modset.", {
          exact: true,
        })
        .waitFor();
    });
    await test("late mod creation and deletion do not redirect newer browser history", async (f) => {
      const p = f.page;
      await f.start("?modset=1&mod=ABC");
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      await p.getByRole("button", { name: "Workspace", exact: true }).click();
      await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      f.hold("add");
      await p.getByRole("button", { name: "Add mod", exact: true }).click();
      await p
        .getByRole("dialog")
        .getByLabel("Workshop ID", { exact: true })
        .fill("NEW");
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Add", exact: true })
        .click();
      await p.waitForTimeout(100);
      await p.goBack();
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      f.release("add");
      await p.waitForTimeout(400);
      assert.equal(new URL(p.url()).searchParams.get("mod"), "ABC");
      await p.getByRole("button", { name: "Workspace", exact: true }).click();
      await p.locator(".mod-row").filter({ hasText: "Operations ABC" }).click();
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      f.hold("remove");
      await p.getByRole("button", { name: "Remove mod", exact: true }).click();
      await p
        .getByRole("dialog")
        .getByRole("button", { name: "Remove", exact: true })
        .click();
      await p.waitForTimeout(100);
      await p.goBack();
      await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      const before = p.url();
      f.release("remove");
      await p.waitForTimeout(400);
      assert.equal(p.url(), before);
    });
    await test("mobile back closes drawer and errors fit both themes", async (f) => {
      const p = f.page;
      await p.setViewportSize({ width: 390, height: 844 });
      await f.start("?modset=1&mod=ABC");
      await p
        .getByRole("heading", { name: "Operations ABC", exact: true })
        .waitFor();
      await p.getByRole("button", { name: "Modsets", exact: true }).click();
      await p.goBack();
      await p
        .getByRole("button", { name: "Open mod list", exact: true })
        .click();
      await p
        .getByRole("button", { name: "Close mod list", exact: true })
        .first()
        .waitFor();
      await p.goForward();
      await p
        .getByRole("button", { name: "Open modset Reserve", exact: true })
        .waitFor();
      assert.equal(await p.locator(".detail").evaluate((n) => n.inert), false);
      for (const theme of ["dark", "light"]) {
        await f.start("?modset=2&mod=MISSING");
        await p
          .getByRole("heading", { name: "Page unavailable", level: 1, exact: true })
          .waitFor();
        await p.evaluate(
          (t) => (document.documentElement.dataset.theme = t),
          theme,
        );
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await p.waitForTimeout(250);
        if (process.env.ARMM_TEST_SCREENSHOTS) {
          require("node:fs").mkdirSync(process.env.ARMM_TEST_SCREENSHOTS, {
            recursive: true,
          });
          await p.screenshot({
            path: require("node:path").join(
              process.env.ARMM_TEST_SCREENSHOTS,
              `url-error-${theme}.png`,
            ),
            fullPage: true,
          });
        }
      }
    });
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

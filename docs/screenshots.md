# Interface gallery

All captures use **fictional demonstration data** and show the current development build. Build versions, account names and server details are illustrative. The capture script uses a read-only mocked API fixture.

## Workspace

![Dark workspace overview with Version health and mod browser](images/workspace-dark.png)

Global navigation, the active-modset toolbar and four Version health categories. **Review updates** beside **Export modset** is available when there are eligible updates. The theme switch sits next to the account menu. Export order and modset activity remain collapsible below the overview.

### Reviewing mod updates

![Review updates dialog with one selected mod and one deselected mod](images/review-updates-dark.png)

The dialog shows the old and new versions for eligible mods. Here, only **Field Operations Core** is selected. [Reviewing mod updates in the user guide](user-guide.md#reviewing-mod-updates).

## ARMM version and release updates

These captures show a simulated update from 1.0.0 to 1.1.0. The running version and repository link are available to signed-in users. The update link is visible to administrators when a newer stable release is available.

<img src="images/armm-update-desktop.png" alt="Desktop mod sidebar with ARMM version, GitHub link and administrator update notice" width="310" />

<img src="images/armm-update-mobile.png" alt="Mobile mod-list drawer with the administrator update notice at the bottom" width="272" />

The capture script saves these two examples as sidebar crops.

## Mod detail

![Dark mod detail with Workshop ID copy and version comparison](images/mod-detail-dark.png)

The Workshop ID has its own copy action. The selected row connects to the detail view on desktop. The version comparison appears above the description, dependencies and changelog.

## Modsets

![Modset management with name or owner search and row actions](images/modsets-dark.png)

Names open the workspace; Edit combines name and group permissions. Edit, Export, Duplicate and Delete live in additional actions.

## Importing a modset

![Import modset dialog after validation, with a warning listed first](images/modset-import-dark.png)

The second step lists every checked mod with its version marked **Database** (already used in a modset) or **Workshop** (new). Warnings come first and do not block the import. [Importing in the user guide](user-guide.md#import-a-modset).

## Administration

![Administration Users section with focused section navigation](images/administration-dark.png)

Users, Groups, Discord, Sync access and Audit log are separate sections. The administration tables share a three-dot actions menu. Personal Account settings are accessed independently.

## Sync access

![Configured Sync access entries](images/sync-access-dark.png)

Only configured accesses are listed. The actions menu separates Edit, Download, Enable or Disable, Renew key and Delete.

![Sync access setup wizard review](images/sync-wizard-dark.png)

The wizard collects a modset, name and connection hints before final confirmation. This capture does not submit the wizard or create credentials.

## Light mode and mobile

![Workspace overview in light mode](images/workspace-light.png)

<img src="images/mod-detail-mobile.png" alt="Mobile mod detail with stacked actions and a closed mod-list drawer" width="390" />

The mobile browser opens as a drawer. These viewport captures demonstrate layout; they do not claim physical-device or manual screen-reader certification.

## Reproduce the captures

From `frontend`, install the existing development dependencies and Chromium, start the frontend with the internal API base, then run the capture script in another terminal:

```bash
npm ci
npx playwright install --with-deps chromium
VITE_API_BASE_URL=/api npm run dev
```

```bash
cd frontend
ARMM_DOCS_URL=http://localhost:5173 node scripts/capture-docs.cjs
```

The default output is `../docs/images` relative to the working directory; override with `ARMM_DOCS_OUTPUT`. Set `ARMM_DOCS_CHROMIUM` to use an installed Chrome instead of the Playwright browser. The script intercepts all API reads, answers the read-only import validation, rejects mutations and unmocked external requests, fixes locale/timezone/viewport and uses deterministic example data. Desktop captures use a 1440×1000 viewport. The mobile detail uses 390×844 and the cropped mobile drawer uses a 320×720 viewport.

`architecture.svg` and `manual-refresh.svg` are editable vector diagrams of code behavior. They complement the screenshots; they are not generated product illustrations. Keep wiki image copies synchronized when publishing documentation.

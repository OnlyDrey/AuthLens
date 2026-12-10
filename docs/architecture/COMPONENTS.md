# Component Library and UI architecture inventory

Open **`#/settings/component-library`** directly as an authorized administrator or local desktop/development session (intentionally omitted from the ordinary Settings sidebar under `RC-UX-09`). The page is lazy-loaded and uses actual shared components with synthetic identities and local demo state. It has no source-import actions, production settings writes, review decisions or sensitive diagnostics. Saved-filter previews use an injected in-memory adapter with an instance-specific query key; real saved investigations remain untouched. No developer permissions, telemetry, external service, Storybook or UI framework was added.

## Architecture audit

React/TypeScript renders Vite production assets inside either a browser or WebView2. Application state uses React Query, application-scoped dataset loading and a small hash/history router. Existing Tailwind utilities and CSS variables already formed a partial design system. Existing selectors, datepicker, identifiers, status rules and pagination were reused.

Observed inconsistencies: repeated input/button strings in Access and Settings; two separate Settings control-size rules; table font/padding overrides; duplicated status badge rules; action-like segmented page navigation; inline saved-filter management; repeated comparison identities and prose metrics; independent import-tab keyboard handling; text-heavy navbar utilities and a redundant UI refresh clock. These were consolidated incrementally. Specialized role comparison, module registry, CSV editors, matrices and profile layouts remain specialized.

## Canonical component inventory

Paths below are relative to `frontend/src/components/`. The inventory covers reusable component families; full page components remain under their existing feature folders.

| Component / canonical implementation | Real usage and variants | Styling / accessibility / migration decision |
| --- | --- | --- |
| `Shared/Button.tsx`: Button | Access exports/review, pagination, detail actions, library; primary/secondary/outline/success/ghost/destructive, default/compact/icon, loading/disabled | Central tokens; native button/default type=button, forwarded ref, disabled/aria-busy. Intrinsic content width (`white-space: nowrap; flex-shrink: 0`) prevents container compression; wrap multi-action rows in `.ui-actions` or `Toolbar`. Existing filter sidebar controls (`Clear`, `Expand all`, `Collapse all`, `Saved filters`) keep their compact sidebar styling untouched |
| IconButton / Tooltip, same file | Navbar utilities, comparison user links, library | Required label; focus/hover tooltip, Escape, disabled/loading states. No hidden text-only dependency |
| ButtonGroup, same file | Release Table/Matrix, transaction AND/OR, library | Native pressed buttons, named group; this is a presentation/filter control, not page navigation |
| `Shared/Controls.tsx`: Input / SearchInput | Library and shared form contract; legacy Settings/Access inputs use `controlClass` | IDs/ARIA forwarded; search icon space, invalid/disabled states; optional `onClear`/`clearLabel` gives a keyboard-accessible action that respects disabled state and restores input focus; no copied theme color literals |
| `Shared/FunctionalGroupPills.tsx` | User directory and Account Review | One line per cell (BUG-013): the first group (API order) as a 28 px named pill (button, ellipsis at 14rem, full name in title and accessible name) that opens that group's member list, then a `+X` pill (X = remaining groups, never shrinks) that opens the full keyboard-accessible list; no groups shows muted `Unassigned`. Full names stay in DOM/title and every membership remains in `data-export-value`; no classification/filter changes |
| PasswordInput, same file | My Profile, sign-in and password reset, user creation | Flex composite password `<input>` + visibility toggle button (`type="button"`, `aria-pressed`, "Show password"/"Hide password"): physically disjoint siblings inside `.ui-password` so the input never intercepts clicks, native Edge/WebView2 `::-ms-reveal`/`::-ms-clear` suppressed, `onMouseDown` preserves focus, `transform: none` on `:active` eliminates vertical jump/flicker, `:focus-within` frames the whole field, and the value never leaves the input. Use inside FormField |
| `Shared/ActionMenu.tsx` | Users & Security row actions | Compact "more" menu on the shared Popover: trigger named for its row ("Actions for alice"), items with icon, description and optional destructive tone, arrow/Home/End keys, closes after a choice, Escape and outside click restore focus. Use for three or more row actions instead of a button wall |
| FormField | Access Filter alias, Settings Field alias, SAP selector, Data Sources host path and library | Label/control association; optional `action?: ReactNode` inline action slot (`.input-action-row`) aligning Browse/Browse host vertically on the exact control height row while helper text (`description`) sits underneath; retained described-by links. Replaces duplicate label wrappers |
| Checkbox / Toggle, same file | Checkbox preview; real Feature Settings toggles and library | Native checkbox; switch uses native Button with checked state and existing StatusPill, no automatic persistence |
| `Shared/Select.tsx`; SettingsSelect adapter | Settings, Access filters, dates, library | Standard, non-searchable select: a real `<select>` (value, `change` event, labels, validation, disabled state) whose popup is the Combobox list (same surface, option spacing, hover, accent and check mark for the selected option, wrapped long labels, disabled and empty states, group headings). Keyboard: Enter, Space, Arrow keys open it; Arrow keys, Home, End, Page keys and typing move; Enter or Space choose; Escape and Tab close (Escape never reaches a surrounding dialog or panel). Multiple or sized selects keep the browser control. The optional `multiSelection` button trigger and `renderOption` presentation reuse this popup/keyboard contract for compact category selection; native option labels remain the accessible/search names. The caller owns toggling and All semantics. Keep the Settings adapter for compatible styling |
| `Shared/Combobox.tsx` | User/group/area/source selectors and library | Portal listbox, arrows/Enter/Escape/Tab, outside dismissal; string values, optional option labels, local/server filtering. Preserved and extended in place |
| `Shared/SAPUserSelector.tsx` | Comparison's authenticated search adapter and isolated library options | Pure presentation of username plus distinguishing name/email options. Does not fetch, merge or mutate identities |
| `Shared/NorwegianDateInput.tsx` | Assignment date controls, library | Existing localized portal calendar/manual entry, focus/keyboard behavior and maximum-date safety preserved |
| `Shared/AssignmentDateFilters.tsx` | User Directory (inline sidebar), User Details, Release Access & Release Details | Automatic filter application (`RC-BUG-13`: no manual Apply/Cancel buttons; discrete `Valid to` presets and checkboxes apply immediately, custom `DD.MM.YYYY` entries validate live and debounce 250 ms without submitting incomplete/invalid ranges). Supports `Valid to` presets (`All`, `Expired`, `Expiring within 7 days`, `Expiring within 30 days`, `Expiring within 90 days`, `Custom date range`) over inclusive SAP end-date rules (`RC-BUG-12`), `inline` and `Popover` modes, and canonical removable `FilterChip`s. While `keepPreviousData` shows previous rows during a pending filter refresh (`STAB-05`), User Directory sets `aria-busy` and disables selection checkboxes, `Select all matching`, `Assign group`, and `Export CSV` (and User Details disables `Export CSV`) until fresh results arrive |
| `Shared/TransactionFilter.tsx` / useTransactionFilter | Role Lookup, User Directory/Details, library | Existing multi-code live/deferred state and AND/OR; operator group/chip reuse replaces repeated UI. This is the real multi-value selector showcased |
| `Shared/MultiSelectFilter.tsx` | Release Area and Release Group, SoD SAP username and Role suffix, library | Searchable multi-select combobox whose list stays open while options are toggled (outside click, Escape, Tab or Close dismiss it); Select all acts on the listed options and states its scope, Clear selection and removable chips; below the chips a separate right-aligned ghost **Clear all (n)** action (with an `XCircle` icon and the live count) clears only that field and is hidden when nothing is selected; selections survive searching. While a server-backed search is pending (`loading`, including the caller's debounce), Enter toggles the highlighted value only when it matches the typed text, otherwise an exact match, never an unrelated earlier result. Values combine with OR, the caller combines filters with AND |
| `Shared/BulkSelection.tsx` | SoD Access Explorer Assignments, library | `useBulkSelection` keeps an explicit snapshot keyed by stable identifiers; `RowCheckbox`, `PageCheckbox` (indeterminate) and the `BulkToolbar` with count and scope. DOM order equals reading order; the toolbar wraps |
| `Shared/RoleEntry.tsx`, `RoleIdentifier.tsx`, `ConfirmDialog.tsx` | Role Lookup, Single Roles, Access Package, comparison, Release Roles, SoD lists, library | One role presentation (module badge, description, single-line copyable identifier; compact, standard, detailed); confirmation dialog whose button names the action. The header is one centered line: pill, description (`Shared/TruncatedText`: ellipsis, and a button revealing the full text on hover, keyboard focus, click or tap only while it is cut off), actions that never shrink, one minimum header height |
| `Shared/PackageToggle.tsx`, `Shared/AccessPackageBar.tsx` | Role Lookup cards, Release Roles rows and Matrix cells, floating access package action | One round Plus/Check toggle and one floating package action for catalogue and release roles; the package store is shared and unlimited |
| `Shared/WindowsIcon.tsx` | Windows Desktop settings heading, library | Generic four-pane inline mark in currentColor; no third-party artwork or dependency |
| `Shared/FilterChip.tsx` | Transactions and assignment date filters | One removable-chip implementation, explicit removal label, existing focus restoration supplied by caller |
| `Shared/ClearFilterButton.tsx` | Investigation pages/date controls | Canonical Button + filter-x icon; neutral reset styling, explicit accessible text |
| `Shared/SavedFilters.tsx` | Users, roles, releases, review, comparison; memory-only library | Same versioned persistence/CRUD/compatibility logic, compact Popover layered above mobile filter drawers. Existing page-level clears remain singular; menu-only clear available when needed |
| `Shared/Popover.tsx` | Saved-filter menus, library demonstration, truncated-text reveal (`reveal="hover"`: opens on mouse hover and keyboard focus, a click pins it; `isolateClicks` keeps portal clicks away from clickable ancestors) | Anchored nonmodal portal, viewport bounds, scroll/resize placement, outside/Escape/Back dismissal and focus restoration. Forms remain forms, not falsely labeled ARIA menus |
| `Shared/Navigation.tsx`: MainNavigation / MainNavigationItem | Application navbar and library | Named landmark, current page, native keyboard operation, visible responsive labels |
| SecondaryNavigation, same file | User Access and library | Real anchors, bottom-border active state, native modified-click support, history-backed routes |
| ContentTabs / ContentTabList, same file | User Details (`All roles`, `Business Roles — ZC:*`, `Release Roles — ZO:*`, `Other Roles`), Data Source tabs, Users & Security tabs and library | Single roving-keyboard implementation, tab/panel IDs, arrows/Home/End, optional counts/icons; existing source IDs preserved |
| `Shared/InvestigationNavigation.tsx`: DetailNavigation / DetailButton | User/role/release investigations | Existing breadcrumb/record position/focus and global filtered navigation. Routine buttons now canonical; domain routing preserved |
| `Access/Shared.tsx`: Filter / Pagination / QueryState | Access, review, comparison and library | Filter aliases FormField; pagination uses compact Button; shared LoadingState and existing error semantics. Server pagination unchanged |
| `Shared/Presentation.tsx`: Card / Toolbar / PageHeader | Comparison and library | Lightweight layout wrappers with explicit children/classes, no data responsibilities; `PageHeader level={2}` titles a page shown inside a workspace that carries the page h1 (Account Review and Position Changes in Reviews) |
| `Access/UsersNavigation.tsx` | User Directory, Compare Users, Release Access | The Users module tabs (`Users view`) from `USERS_VIEWS`, the same items as the main-navigation dropdown; Release Access opens its list |
| `Reports/ReportsWorkspace.tsx`, `Reports/ReportConfigDialog.tsx` | Reports module (RPT-01..RPT-04, RC-BUG-05) | Consolidated 3-tab Reports workspace (`Reports`, `Evidence`, `Saved Templates`; legacy `#/reports/review`, `#/reports/access`, `#/reports/sod` normalize to `#/reports`); single `Reports` discovery view groups the 7 reports under `Review Reports`, `Access Reports` and `SoD Reports` as spacious vertical interactive discovery tiles (`min-height: 9.5rem`, 3-col desktop / 2-col tablet / 1-col mobile, top 22 px icon + right chevron, full untruncated description); shared `ReportConfigDialog` provides compact format selector, CSV-only delimiter control, canonical 3-column primary filters (`SAP user group`, `Functional Group`, `Manager`), dedicated full-width collapsible `Exact usernames` section with unapplied-draft export guard, human-readable export column labels, grouped Formal Access Review metadata, isolated report-local filter editing, preview and CSV/XLSX/PDF/DOCX export; `Saved Templates` uses a responsive 50/50 desktop grid for Personal and Shared templates |
| DataTable, same file | Comparison and library; existing tables share CSS | Caption, focusable bounded overflow and shared column presentation; row data remains caller-owned |
| StatusBadge / EmptyState / LoadingState, same file | Domain status wrappers, query state and library | Generic presentation only; labels and source interpretation remain in domain components |
| EvidenceDisclosure, same file | Comparison and library | Discoverable information summary, keyboard-operable disclosure; evidence limitations retained |
| `Shared/AccountStatus.tsx` | User Directory/Details, comparison, review, library | Existing SAP validity/lock/AD classifications and friendly type labels unchanged; generic badge rendering reused |
| EvidenceBadge / LockStatus / AccountEvidence / AssignmentStatus in InvestigationNavigation | Access investigation and library | Existing account-versus-assignment semantics retained; generic badge reused |
| `Shared/StatusPill.tsx` / SourceBadge / Notification | Feature controls, source status, app feedback and library | Preserve semantic enabled/source/loading/error states and dismissal behavior; use shared tokens |
| `Shared/RoleIdentifier.tsx` | Roles/users/T-codes and library | Exact code, optional open action, clipboard feedback overlay. Larger copy hit target preserves text-only overlay and two-second timing |
| `Shared/RoleMetadata.tsx` | Role cards/details/assignments | Preserve registry-derived descriptions and classification rules; no generic name inference |
| `Shared/EmployeeInformation.tsx`, Access/EmployeeEnrichment and UserProfile | User Details | Specialized enrichment/manager/status presentation retained; no second profile model |
| `Modules/ModuleRegistry.tsx`, ModuleIcon, CatalogIcon, IconCatalog | All module/role views, Settings icon picker | Existing Lucide catalog, module preferences and theme-aware classification colors retained; no duplicate icon library |
| Settings Controls/ColorControl, ImportSection, ImportPresets, SourceStatus | Settings data/branding workflows | Specialized mapping/preset/color contracts retained; common dimensions and tab behavior consolidated |
| RoleList/RoleCard, RoleDetail panels and RoleComparison subcomponents | Existing role investigations | Specialized selection/overlap/hierarchy presentation retained. No duplicate Role Comparison or generalized data model |
| `Layout/AppLayout.tsx` (header branding), `Shared/FilterLayout.tsx`, `Shared/Charts.tsx`, `Shared/TableRegion.tsx`, `Sod/SodGroupHeatmap.tsx`, `Access/AccountReview.tsx` | Application shell, dashboards, tables, SoD heatmap & Account Review (`RC-BUG-14`..`RC-BUG-18`, `RC-UX-04`..`RC-UX-06`) | Header `#/dashboard` navigation link wraps only the organization `<img>` logo (`.app-brand-logo-link`, no hover background highlight, keyboard focus ring preserved) while organization name and SAP system text remain non-interactive (`RC-BUG-14`). `FilterLayout` supports `persistOpen={false}` so Main Dashboard, SoD Overview, and Reviews Overview always initialize collapsed without reading/writing `localStorage` open flags while preserving manual expansion and table-workspace defaults (`RC-BUG-15`). `DonutChart`, `StackedBar`, `BarChart`, and `SegmentedProgress` render counts (`.chart-count`) and percentages/notes (`.chart-share`) in separate right-aligned `tabular-nums` CSS Grid/`subgrid` columns (`RC-BUG-16`). `TableRegion` synchronously toggles `data-top-scroll-active` on `.table-frame` so `.table-top-scroll` integrates cleanly as one continuous rounded top frame cap without double corners or duplicate borders (`RC-BUG-17`). `SodGroupHeatmap` auto-syncs `Risks`/`Activities` mode on route entry (`overview`→`risk`, `risk-matrix`→`risk`, `activity-matrix`→`activity`, `explorer` preserves mode, manual on-page toggles preserved, `RC-BUG-18`) and renders backend-computed distinct `Findings` (`(SAP user, Risk ID)` / `(SAP user, Activity)`) with deduplicated `Totals`, sorting, column visibility, and CSV/XLSX export (`RC-UX-05`). `AccountReview` uses `<Dialog size="medium">` with a single sticky footer (`Cancel review changes` + `Save review decision`), compact `SAP identity` and `Functional Group review` cards, normal-width actions, directional organizational change transitions, and shared `formatTimestamp` formatting (`RC-UX-06`) |
| Settings navigation/sidebar, diagnostics and health source cards | Consolidated Settings workspace (`RC-UX-09`, `RC-BUG-19`) | Consolidated into **6 primary destinations + About AuthLens** under 3 category headings (`NAVIGATION_GROUPS` in `SettingsView.tsx` + `lib/settingsNavigation.ts`): **General** (`Organization` with `Organization` / `SAP System` tabs; `Appearance & Branding` with `Appearance` / `Branding` tabs housing `ThemeEditor`, `Header logo`, and `ReportBranding`), **Data & Governance** (`Data & Integrations` with `Data Sources` / `SAP Modules` / `Runtime & Scheduling` tabs; `Users & Security` for sign-in server administrators with `Users` / `Session Management` / `Security Audit` tabs; `Access Governance` with `Functional Groups` / `SoD Risk Configuration` tabs), **System** (`System & Maintenance` with `Backup & Restore` / `Health & Diagnostics` / `Features` tabs), and **About AuthLens** in the sticky footer. **Component Library** is removed from the ordinary sidebar and remains reachable directly at `#/settings/component-library` for authorized administrators/local sessions only. Canonical routes (`#/settings/<destination>[/<tab>]`) and legacy aliases (`#/settings/user-management`, `#/settings/data-sources`, `#/settings/sap-modules`, `#/settings/diagnostics`, `#/settings/features`, etc.) resolve through `resolveSettingsRoute`. Non-Settings URLs (`/` / `#/dashboard` / module routes) always initialize with `settings: false`, and first-run onboarding waits for startup `config.data.loading === false` (`RC-BUG-19`). One vertical `tablist` drives arrow-key navigation across visible sidebar items + footer; **Apply settings** uses key-order-independent `settingsEqual`, preserves unsaved drafts across tab/destination switches, and stays open on the active destination/tab (`RC-BUG-09`). |
| Global status banners, Dashboard validation status, filter lifecycle & SoD Overview (`RC-BUG-20`..`RC-BUG-22`, `RC-UX-07`, `RC-UX-08`) | `Layout/AppLayout.tsx`, `Dashboard.tsx`, `hooks/useViewHistory.tsx`, `Sod/SodOverview.tsx`, `Reports/ReportConfigDialog.tsx` | `.service-notice` (`index.css`) uses `width: 100%; margin: 0;` inside the shared `max-w-screen-2xl px-4 sm:px-6` container so global loading/update/service notices align edge-to-edge with `<main>` (`RC-BUG-20`). `DataLifecycleStatus` (`Dashboard.tsx`) renders semantic `CheckCircle2` (`data-tone="success"`) for `ready` (`Data validated`) and `AlertTriangle` (`data-tone="warning"`) for `refresh-failed`/`unavailable` on the neutral status surface (`RC-BUG-21`). `useViewHistory.tsx` (`destinationKey` + `clearTransientFiltersOnTransition`) and `App.tsx` per-destination remount keys reset transient page filters on page/tab transitions while preserving explicit drilldowns/links, `sodContext`, Saved Filters definitions, persisted preferences, same-page state, and Back/Forward history (`RC-BUG-22`). `SodOverview` renders one unified 2-column independent-stack `.sod-overview-main` grid (`minmax(0, 2fr) minmax(0, 1fr)`): left column stacks `Risk Exposure` + `Evidence freshness and coverage`, right column stacks `Reviews` + `Remediation` + `Review period and approval` (`RC-UX-07`). `ReportConfigDialog` previews `Total Risk Findings`, `Total Activity Findings`, and optional historical `findings_comparison` deltas (`RC-UX-08`). |
| Review side panel, Supporting Evidence, Role Review progress, Role Lookup export & SAP User Group scope (`R5-02`, `R5-04`..`R5-11`) | `Shared/SidePanel.tsx`, `Sod/SupportingEvidenceView.tsx`, `Sod/SodInvestigation.tsx`, `Access/UserReviewProgress.tsx`, `Access/UserAccess.tsx`, `RoleList/RoleList.tsx`, `Settings/UserManagement.tsx` | `SidePanel` supports `size="review"` (default `880px`, min `560px`, max `1280px`, full-width `<= 800px`), accessible left-edge pointer/keyboard resize handle (`role="separator"`), expand/reset width button, and isolated `localStorage` persistence (`authlens-review-panel-width`) while `.ui-side-panel-review` renders full untruncated canonical SAP role identifiers and suffixes (`ENK`, `ENP`, `ENS`) (`R5-04`). Shared `SupportingEvidenceView` opens inline from actionable overlap buttons in Activity Review (`mode="activity"`, `R5-05`) and `Evidence` actions on every Risk Review row (`mode="risk"`, grouped by `ACTVT1`/`ACTVT2` conflict sides → activities → contributing role assignments → transaction mappings, available to viewers and frozen snapshots, preserving transaction-derived vs effective-SAP-authorization boundaries, `R5-06`). `UserReviewProgress` (`lib/reviewProgress.ts`) separates **Business Roles reviewed** (`ZC:*`), **Release Roles reviewed** (`ZO:*`), and **Other Roles reviewed** (when `total > 0`) using count-first hyphen status labels (`N - Validated`, `N - Removal recommended`, `N - Pending`, `N - Under investigation`) while preserving persisted `"Keep"` decision values (`R5-08`, `R5-09`). `UserDetails` renders a removable `FilterChip` for active `Assignment status` (`R5-02`). `RoleList` provides `Export all (N)` backed by `GET /api/roles/export` exporting all matching catalogue roles across pages with filter/sort parity (`R5-10`). `UserManagement` integrates `SAP user scope` display and `SAP User Group access scope` configuration directly inside consolidated **Settings → Users & Security → Users** without adding a new top-level Settings item (`R5-07`, `R5-11`). |

Native confirmation dialogs remain the existing deletion safeguard. There is no separate custom ConfirmationDialog or new toast service to showcase. Do not create a second abstraction simply to populate the library.

## Decision controls

`Shared/DecisionChoice` owns the three proposed assignment decisions. They are always presented in the order **Investigate, Keep, Remove** (`DECISION_ORDER`); the values, API payloads and stored records are unchanged and nothing is preselected by the component. Bulk Review starts with no decision (`value={null}`): the group says "No decision selected" (announced through `aria-describedby`), the Preview and Review actions stay disabled until a choice is made, and the choice is cleared when a finished operation is closed or Bulk Review is reopened. Unselected controls use the neutral `secondary` styling. Only the selected one takes its semantic styling through `decisionVariant`: Investigate the configurable primary theme color (`primary`), Keep the success tokens (`success` button variant) and Remove the danger tokens (`destructive`). Selection is also marked without color (`aria-pressed`, weight and an inner ring). Reuse `decisionVariant` for icon-only variants such as the role assignment row; do not add page-level color overrides.

`Shared/ShortHash` shows a technical identifier (for example a source revision) on one line as a shortened value with a copy action; the full value stays in the title, the clipboard and the accessible text, and is never altered in the records.

## KPI

`Shared/Kpi` is the one summary component: label, value, optional icon, note and progress (progress only where numerator and denominator are real data). `layout="compact"` is one line, `layout="expanded"` stacks icon and label above a larger value. Without `onClick` it is an informational group; with `onClick` it is a real button, `active` adds `aria-pressed` for filter KPIs, `navigates` adds the open arrow for KPIs that leave the view. Active states use a full primary border and tint, never a thick side bar. `FilterTile` is a thin wrapper. Where KPI filters combine, values inside one dimension combine with OR and different dimensions with AND.

## APIs and examples

```tsx
<Button variant="primary" loading={saving} onClick={save}>Save</Button>
<IconButton label="Open user" variant="ghost" onClick={open}><ArrowUpRight /></IconButton>
<FormField label="Search users" description="Username, name or email">
  <SearchInput value={search} onChange={event => setSearch(event.target.value)} />
</FormField>
<ContentTabs label="Role sections" value={scope} items={items} onChange={setScope}>
  <RoleTable />
</ContentTabs>
<Popover label="Investigation options" trigger="Options">
  <Button onClick={apply}>Apply</Button>
</Popover>
```

`DataTable` accepts caption, optional regionLabel/tableClassName and native table children. `SavedFilters` retains view/state/apply/clear and supports optional `storage` and `showClear`. Production callers use the default local API; only isolated previews inject storage. The five production views and backend schemas are unchanged.

## Adding a component

Search Shared, Access/Shared and Settings/Controls first. Add a variant when behavior is the same. Keep domain calculations outside presentation. Choose tokens instead of copying color/radius strings; preserve native form semantics and accessible names. Add a library example only after the actual shared component exists. Test keyboard/focus, loading/disabled/invalid states and both themes. Validate real callers as well as the showcase. Do not connect previews to production data APIs or settings mutations.

See [Design system](DESIGN_SYSTEM.md), [Navigation patterns](NAVIGATION.md) and [validation tracker](../validation/README.md).

## CSV lifecycle additions

`Shared/Dialog.tsx` is the canonical modal (sizes: `wide`, the default, for tables and evidence; `medium`, about 720px, for forms and account settings such as My Profile and user editing; `narrow`, about 520px, used by ConfirmDialog and one-time codes; an optional `description` line is linked with `aria-describedby`) used by refresh change/error viewers and the isolated Component Library preview. It portals outside overflow boundaries, makes the app root inert, traps Tab focus, supports Escape, and restores the originating control. `Shared/RefreshReport.tsx` shares the result banner, bounded report viewer and history presentation between Data Sources and Diagnostics. `Settings/DirectoryPreview.tsx` reuses the shared fields, table, status and pagination controls. These components introduce no external service or UI dependency.

The optional `presentation="drawer"` reuses that modal focus/scroll isolation for the application navigation below 1024 px. Drawer presentation
adds outside dismissal and a reduced-motion-aware slide-in surface; ordinary dialogs retain their existing dismissal behavior. The compact header
opens the same permission-filtered route groups with full labels and current-route indication. Navigation, Escape, backdrop interaction and a
desktop resize close it. Settings, theme and refresh utilities remain available inside the drawer. Desktop navigation remains in the header.
The profile icon uses the shared tooltip/Popover, an accessible profile name and the existing profile/session dialog and sign-out flow.
Below 768 px Settings uses a labelled full-text section Select rather than a permanent icon-only rail; returning restores focus to a visible
header control. Tables and matrices retain readable content in intentional horizontal scroll regions.

## Import and evidence refinement

`Settings/ImportControls.tsx` owns SourceFileField, MappingField and ImportPreview.
Their callers retain all selection, parsing and activation decisions. Mapping labels
retain technical accessible names where existing workflows rely on them. Previews
are bounded and explicitly separate from loaded datasets. `SourceHealthSummary`
is shared between Diagnostics and source settings. `InvestigationPatterns.tsx`
provides compact StatusCard, FilterPanel and ResultsToolbar wrappers.

Assignment dates use the shared Popover. Combobox/calendar portals register their
popover ownership so an inner selection does not dismiss its parent. Escape closes
the inner popup first; the next Escape restores focus to the outer trigger. The
Popover and calendar portal into their nearest modal dialog when present, keeping
them above its backdrop and within its Tab focus scope; outside a modal they use the body.
This applies to mobile filter drawers without changing theme or stacking values. The
Component Library uses these actual components with isolated synthetic state.
See [validation tracker](../validation/README.md) for scope and validation.


Navigation containers share the internal `NavigationStrip` in
`frontend/src/components/Shared/Navigation.tsx`. Main/secondary routes retain
navigation landmarks; content tabs retain roving focus and associated panels.
Do not substitute tab semantics for a route. The Settings showcase uses these
same exported components and isolated state.

`SourceBadge` displays Loaded in success styling when a valid dataset remains
available. A failed replacement attempt is reported separately by source health;
it does not erase the distinction between available data and the last attempt.

`Combobox` accepts `openOnFocus` (default `true`). Saved Filters sets it to `false`
so programmatic popover focus does not open a second overlay over Load/Save.
Click, typing and Arrow keys still open the list; Escape closes the list before
its parent popover and restores the expected focus.

## Shared page and investigation refinements

`PageHeader` accepts an optional leading `icon` and adjacent `titleAction`, keeping
route titles, utility actions and labels in one responsive heading pattern.
`MetadataList` accepts `{label, value}` items and renders full-width semantic
key/value rows, stacking on narrow screens. SourceHealthSummary uses it without
substituting import timestamps for source-check evidence.

`SearchInput` accepts an optional `onClear`; callers retain search state and scope.
ImportPreview filters only the bounded validated response rows, reports visible
versus preview counts separately from full CSV totals, and never mutates imports.
The authenticated User Access preview includes at most 20 identity/assignment
samples; these response-only samples remain absent from persistent reports and
sanitized diagnostics. RoleMetadata accepts a leading evidence slot for the
single-role transaction count without changing source classification.

## Compact role evidence

`Shared/RoleIdentifier.tsx` is the canonical exact role identifier and copy action.
It stays on one line inside its own box (BUG-09, reopened): it never wraps, never scrolls and never makes its
container scroll; when the container is narrower than the name the name ends in an ellipsis, while the title,
the accessible name and the copied value keep the complete identifier. The copy and open icons never shrink and
the geometry is identical in every hover, focus and sidebar state (no font scaling).
Optional `moduleId` colors use canonical backend module evidence.
`Shared/RoleMetadata.tsx` never classifies from a description prefix: unknown single
roles stay unclassified when the source has no independent module evidence.
`Shared/TransactionCount.tsx` renders the same compact count badge in catalogue,
single-role, comparison and Component Library views. Single-role zebra backgrounds
remain invariant on hover; only the expand/collapse action has hover feedback.

Saved Filters uses the shared Popover, which measures dynamic content and applies
viewport-constrained scrolling only when needed. Adjacent Save/Clear actions use
an explicit spacing token. User Directory and Account Review use five primary
filter columns at desktop widths; smaller widths retain the existing reflow.
Release PR/PO matrices size to their contents, sharing a row where possible and
stacking at tablet widths, with independent scroll regions.

## Modal investigation and source status

The existing Dialog owns portal placement, focus isolation/restoration, Escape and
bounded body scrolling; textarea controls participate in its focus loop. Title
changes refocus the modal when switching between the change list and record details.
DirectoryMatchDetails, source technical details, ReviewFindings and ChangeRecordDetails
reuse that owner instead of large inline editors. Their private evidence remains in
authenticated application responses; it is not copied into diagnostics exports.

SourceHealthSummary is canonical for all four sources, including Employee Directory and the SoD Matrix;
SourceStatusSummary reads the shared diagnostics query to keep persisted mode, loaded
state, activation, snapshot and validation evidence aligned. Source configuration
navigation is separate from the technical details modal.

Toggle renders an interactive StatusPill directly. The pill describes the draft
Enabled/Disabled preference; pending feedback persists until Apply succeeds. Data
availability and operational status describe saved server evidence separately.
SectionHeader and the real ReviewFindings/ChangeRecordDetails previews are included
in Component Library with isolated synthetic data and no production mutations.

## Anchored layout lifecycle

`lib/observeAnchorLayout.ts` keeps Popover, Combobox and NorwegianDateInput portals
attached while open. It observes real anchor/ancestor size, surrounding content
and ancestor positioning-style changes, plus captured scroll and window resize.
Cleanup disconnects every observer/listener. No delay, remount or frame polling is
used for placement. First-open stale coordinates were reproducible when asynchronous
employee enrichment increased the profile height after the first measurement.
Observing only the popup size missed that movement; reopening happened to remeasure.
Popup coordinates are viewport-clamped and initial focus does not scroll the page.

### Assignment export actions

`Shared/ExportCSVButton.tsx` wraps the canonical outline Button and Lucide Download
icon. User Directory and Release Roles use it beside their result counts; the
Component Library renders an isolated disabled preview.
`hooks/useAssignmentCSVExport.ts` shares authenticated streaming downloads, strict
UTF-8 decoding, a 32 MiB limit, generation/day guards and filter-change cancellation.
It delegates filtering to the existing backend selection functions, never a
second frontend interpretation. The existing native `save_user_access_csv` bridge
accepts the exact new semicolon header only for its two assignment-export filename
prefixes; capability, size and destination protections remain intact.

Component Library uses eight category tabs (actions, navigation, forms, filters, feedback, dialogs, data display and SAP controls); All components is an explicit expanded QA view. Previews use real shared controls and isolated in-memory state. ModuleEditor uses the shared Dialog with a local draft and explicit parent-draft Apply. SourceDetailsDialog groups status, storage and diagnostics, with complete copyable paths. SourceHealthSummary supports a compact dashboard variant from the same diagnostic evidence. Anchored portals stay hidden until measured; event-driven anchor observation continues tracking subsequent layout changes.

Desktop integration uses the supported native bridge and shared frontend lifecycle.

### Refined controls and search

`Shared/Select` supplies the default canonical control class and the shared list popup
(see its entry above); the browser no longer draws the option list. Use `FormField` for explicit label association. Navigation
strips reserve transparent bottom borders for stable hover and active geometry; focus remains an
outline. `Access/Shared.Pagination` and employee pagination use equal compact
Previous/Next controls with directional icons.

Module settings use the existing `ModuleEditor` dialog with responsive tiles and
All/Enabled/Disabled filtering, not a second editor. Appearance/logo controls retain
the existing managed-file and contrast validation with a full-width draft preview.
Employee source diagnostics expose a compact summary and expandable full details.
The Component Library uses these same navigation/select primitives automatically.

Text search lives in `backend/src/AuthLens.Domain/Text/TextMatching.cs` and
`frontend/src/lib/searchMatching.ts`. Both match literal chunks, never execute user
regular expressions. Transaction pattern expansion lives in the existing
`backend/src/AuthLens.Domain/Analysis/TransactionFilters.cs`; internal identity and assignment joins remain unchanged.

## Current refinement behavior

`NavigationStrip` remains the canonical geometry for secondary navigation and
content tabs, using semantic Tailwind utilities. The Component Library starts with
All components and contains wide tables locally. `RoleIdentifier` keeps exact text
and copy behavior with a neutral border independent of SAP area color.

Role Comparison retains high-level similarity metrics and uses responsive
shared-by-all and exclusive-per-composite single-role tiles. Expanded shared tiles
span the available grid width. Exact/wildcard transaction filtering uses the same
matcher as Role Details and retains original totals and parent mapping provenance.
The duplicate detailed pair-overlap section is removed. User Details exposes View role details without duplicating
catalogue-matching disclosures. Release Roles requests the complete filtered list
from one snapshot; assignment-detail and other table pagination remain unchanged.

Appearance & Branding previews draft organization, system, logo and palette at full
content width without saving them. Native Windows Desktop preferences are under
Runtime & Scheduling (with the scheduled refresh) and still use the parent settings draft/Apply/Cancel lifecycle.

## SoD matrix and side panel

`MatrixGrid` (`Shared/MatrixGrid.tsx`) renders a sticky-header matrix with a fixed first
column. Cells are real buttons in a roving-focus grid: arrow keys move between detected cells
(to the nearest one in sparse rows), Home/End jump along a row, Enter opens. Status is shown
by icon, text and tone together, never color alone. Above 48 columns only a window of columns
renders, with scrolling and keyboard focus kept consistent. The scroll region is its own
containing block so wide matrices never widen the page.

`SidePanel` (`Shared/SidePanel.tsx`) is a docked, non-modal detail panel: the list or matrix
behind it keeps its scroll position and filters, Escape closes it and focus returns to the
trigger, and it is full width below 800 px. Use `Dialog` for modal confirmations. Both
components have isolated Component Library previews and are used by the SoD views.

## SoD filter layout (Phase 2)

- `Shared/FilterLayout`: `FilterLayout` (collapsible left sidebar from 1024 px, overlay drawer below; sidebar open state is a per-viewer convenience in `localStorage`, filter values stay in view history; `storageKey` and `defaultOpen` give a view its own remembered state, used by the Dashboard, which starts closed), `FilterSection`, `PageToolbar`, `SortControl`.
- `Sod/SodShared.SodFilters` replaces the old `FilterBar`: each page passes only the filter fields it can act on. Saved Filters sit at the top of the sidebar; applying one clears values for fields the page does not show so hidden filters never narrow results. Search, sort, view options, CSV export and Reset share one toolbar.
- `Shared/IdPill`: compact risk/activity identifier pill. The identifier text always carries the meaning; the optional `color` (validated `#rrggbb`) only tints it.

## Round 2 additions

| Component | Purpose and contract |
| --- | --- |
| `Shared/InfoList.tsx` (`InfoList`, `InfoRow`) | Secondary metrics as rows; a row is a full-width button when it filters or navigates (`aria-pressed` when it toggles). Reserves a fixed-width trailing indicator slot (`.info-row-arrow-slot`, `1rem`) so numeric values align vertically across mixed actionable and non-actionable rows without fake arrows. `primary` enlarges a card's headline figure; `progress` draws a bar under the label from real numerator and denominator, optionally with a semantic `tone`. |
| `Shared/Charts.tsx` (`BarChart`, `StackedBar`) | Real-count charts without a chart library: bars scale to the largest shown value or an explicit common `max`, a value cell with an optional compact share and fixed `.chart-arrow-slot`, native tooltips, rows that open filtered lists; `layout="detailed"` uses a clean two-row composition (risk pill + full untruncated description + right-aligned count/share/arrow on row 1, compact horizontal bar on row 2); stacked parts are mutually exclusive and neutral parts are gray. |
| `Shared/InfoTip.tsx` | Secondary explanation in an anchored popover beside a card title (keyboard and Escape handled by `Popover`). |
| `Shared/IndependentColumns.tsx` | Cards in independent columns that fill in order; expanding one card moves only its own column. |
| `Shared/DisclosureChevron.tsx` | The one expand/collapse glyph: right when collapsed, down when expanded. |
| `lib/health.ts` | Central share thresholds (green from 95%, amber from 85%) and `matchHealthTone`; always shown with the numeric percentage. |
| `lib/sourceState.ts` | Honest source state (Ready, Loading, Refreshing, Failed, Not loaded, Not configured, Disabled) computed from what the backend holds. |
| `lib/localPreference.ts` | Per-browser convenience preferences (for example the heatmap expanded state); never evidence or decisions. |
| `Sod/SodGroupHeatmap.tsx` | The shared SAP User Group heatmap under the Review Context on every SoD page. |
| `Settings/ComponentLibraryPatterns.tsx` | Library demonstrations of the above: compact KPI, information list, charts, health thresholds, table states, codeblock, validation badges, disclosure, multiselect toolbar, heatmap controls and a wide modal. |

`Shared/SAPUserLink.tsx` renders a SAP username through the canonical
`RoleIdentifier`, with the existing User Access route and an independent copy
control. `username` is the actual SAP identity; optional `onOpen` isolates showcase
navigation without changing the link target. Work Queue and Explorer use it;
Component Library demonstrates it with synthetic state.

`IconButton loading` replaces its child icon with the shared spinner (one icon),
keeps its accessible label and exposes `aria-busy`; ordinary loading buttons retain
their text. Review pending state is keyed by assignment ID and action, independently
of confirmed decision styling.


`SourceFileField` supports `hideBrowse` for the optional advanced path input. Data Sources
owns one primary file action: native dialog on desktop or `BrowserSourceUpload` in a browser.
The shared path component remains usable with a Browse button in isolated component previews;
it does not add a second action to real source-management panels.

`Shared/ApplicationFooter` renders the product version and fixed project link in application
pages and Settings. Browser links retain ordinary external-link semantics; Desktop uses a
capability-bound bridge with no caller-provided URL. `Popover.triggerLabel` optionally gives
a compact status trigger a contextual accessible name without changing the panel label.
The SoD review workspace reuses `ReviewState` for role, activity and risk access coverage;
formal risk acceptance remains an explicitly separate lifecycle badge.


`Settings/SodEntityNavigation` owns the shared compact `EntityHeader`, navigation toolbar
and bounded collection of filtered entity IDs. `SodRiskSettings` retains one navigation
history (20 locations), preserving the originating tab/list context. Editors guard unsaved
changes and original revisions. The optional `SodEntityNavigation` context in
`lib/sodAppearance` routes related pills through that workflow; outside it, pills retain
the existing read-only popover behavior. No separate persistence or business model is added.

`Sod/SodDecisionStatus` is the single decision-first badge/popover for role assignments,
activities and normal Risk review, with formal acceptance as separate metadata. Its
`PrimaryDecisionBadge` maps only the four primary labels to CheckCircle2/Trash2/Search/Clock3
and existing semantic tones; business precedence stays in the backend. It consumes
authoritative subject-row summaries, reuses
Popover/StatusBadge/RoleIdentifier and noninteractive SoD pills, and omits unavailable
metadata. `openListOwnsEscape` protects parent dialogs/panels when a portalled popover owns
Escape or has already consumed the event; parent behavior no longer depends on listener order.

### Optional identifier actions and SoD review navigation

`RoleIdentifier.separateOpenAction` gives SAP usernames separate text and icon
controls for the same direct user navigation. `RoleIdentifier.action` accepts an
optional trailing control after exact Copy;
identifier fitting includes that control. `SAPUserLink` adds the shared
`PanelRightOpen` action with tooltip, username-specific accessible label and
`aria-pressed` state. `reviewSupported={false}` disables capability registration
in isolated previews and unsupported modal contexts. `routeLink={false}` preserves
existing button-only navigation; `copyLabel` and `openLabel` retain caller labels.

`SodReviewNavigationProvider` batches registered canonical SAP identities (200 per
request) against `/api/sod/review-subjects` using the selected review context.
It reuses React Query and view history rather than maintaining a second review
store. The application owns one `SodInvestigation` panel, yielding to role details
and Settings. Its panel and selected tab persist across user changes, while its
content is keyed by context and user to isolate queries, forms, selections and
pending callbacks. Decision changes do not refetch source-only eligibility;
source publication does invalidate it. An open decision form protects user
switching with explicit discard confirmation.

## Session notice and bundle layout

`Layout/SessionNotice` is the only component that renders session or connection state (see [session lifecycle](../deployment/DESKTOP_SERVER_DEPLOYMENT.md)). Settings and the SoD workspace and investigation panel are loaded on first use (`lazy` with `Suspense`; Settings then stays mounted so its drafts survive). Measured on the production build: largest chunk 909.5 kB to 361.6 kB, initial JavaScript 926.7 kB to 600.5 kB (gzip 261 kB to 192 kB), at the cost of about 58 more small shared chunks (hoisted lucide icons). Further splitting needs new evidence; do not raise `chunkSizeWarningLimit` or add manual chunks to hide the warning.

`Shared/ExportMenu` is the export button for pages with several formats: an outline **Export CSV** trigger on the shared Popover listing options with a title and one-line description, arrow-key navigation, closing after a choice and Escape returning focus. A disabled menu renders the plain disabled `ExportCSVButton`. First use: SoD Remediation.

## Configurable tables and group pills

`Shared/ConfigurableTable` renders native table children with a shared **Columns** dialog for simple headers. It changes cell DOM order and hidden
state together, preserves locked sticky identity/selection fields, supports default no-wrap and permits Functional Group wrapping. Preferences are
validated and kept in local browser storage; saving one schema preserves other schemas. Source row objects and backend queries are unchanged.
`Shared/ColumnOptions` supplies the common keyboard/touch visibility and up/down editor. `Shared/MatrixGrid` uses that editor against its complete
column definitions, before virtualization, keeping grouped/windowed matrix geometry and keyboard investigation behavior intact.

Displayed-row CSV defaults to visible columns in the chosen order, with an explicit all-column alternative. Matrices export loaded rows in expanded
groups; page-level full-result/evidence exports remain separate. `lib/csv` centralizes unchanged formula/quote escaping and bounded UTF-8 CSV
construction; mismatched row shapes or output above 32 MiB fail without a partial download. Raw HTML, hidden pages and credentials are not exported.

`Shared/FunctionalGroupPills` accepts group IDs/names/status plus username, displays one named pill and a `+X` pill on a single line (BUG-013)
and a read-only expansion dialog; a group without an id stays a non-interactive pill. Its
`data-export-value` exposes the full group list to table projection, including names truncated visually. It does not edit memberships or approvals.

Mobile Filters and Settings navigation reuse the shared Dialog drawer. Desktop/tab navigation and per-page filter/permission state remain owned
by their existing callers. Do not implement another focus trap or reorder the DOM using CSS.

`Shared/OrganizationFilter` accepts an optional `hideEmptyNote` prop for multi-control rows that render one consolidated explanatory line, and `Shared/SAPUserSelector` accepts `selectedUser` so an explicitly selected account remains identifiable even when excluded from the currently filtered selection population. Compare Users places three equally sized searchable selection filters (**SAP user group**, **Functional Group**, **Manager**, combining with AND via `/api/access/users`) on one responsive row above User A and User B, separate from the comparison-result filter sidebar; changing or clearing selection filters never clears the selected accounts or alters comparison results and exports (CMP-01).

## Tables and filter panels (TBL and FLT)

Shared standards from the RC7 manual acceptance (2026-11-27); behaviour and validation are recorded in the
[acceptance tracker](../validation/ACCEPTANCE_TRACKER.md#rc7-table-and-filter-standardization-2026-11-27).

**Application shell scroll region, header navigation and scrollbars (`AppLayout`, `lib/appScroll.ts`, `tokens.css`, UIUX-BUG-02 / UIUX-BUG-03).** The header brand/company logo block is a semantic anchor link targeting `#/dashboard` (`aria-label="Go to Dashboard"`) that triggers client-side Dashboard navigation (respecting unsaved Settings guards, clearing transient page filters, and avoiding full document reloads). `.app-shell` fills `100dvh` with a stationary `<header className="app-header">` and a dedicated `.app-scroll-region` (`data-app-scroll-container="true"`, `overflow-y: auto; scrollbar-gutter: stable`) below it so the main vertical scrollbar starts directly beneath the header instead of overlapping the navbar. Scrollbars use `--scrollbar-size: 11px` (`--scrollbar-radius: 6px`) with high-contrast light/dark track, thumb and hover tokens while keeping wide-table horizontal scrollbars independent. `SessionNotice` renders centered at 100% of the main content container width (inside `.app-scroll-region` on normal routes and above the workspace in Settings).

**Table frame (`Shared/TableRegion`, TBL-02).** A table's scroll region (`access-table`, or `matrix-scroll` for matrices) sits in a frame whose
head holds the table toolbar (the Columns control, which `ConfigurableTable` places there, and table controls passed as `toolbar`) and a
horizontal scrollbar directly above the table header. The head sticks to `top: 0` inside `.app-scroll-region` (`data-app-shell-scroll`, directly
beneath the stationary application header) or to `--app-header-height` on legacy document-scrolled frames; inside a scrolling dialog or panel it
sticks to that container's top. The top scrollbar mirrors the
region's horizontal scroll in both directions, appears only while the region overflows (ResizeObserver on the region and its content, so
filters, columns, viewport and content changes are followed) and replaces the region's own horizontal scrollbar, which is hidden meanwhile;
the region stays focusable and keyboard, wheel, trackpad and touch scrolling are unchanged. A height-limited region keeps its vertical
scrollbar; Firefox keeps the bottom scrollbar of a region that also scrolls vertically (hiding it there would hide the vertical one).
`DataTable`, every `access-table` region, the Release Access matrix and the SoD `MatrixGrid` use it. `.access-table` is `position:relative`,
so absolutely positioned content (sr-only labels) scrolls with a table wider than its region instead of widening the page (TBL-01).

**Column contracts (`ConfigurableTable`, TBL-01 / TBL-04 / TBL-05 / TBL-06).** Standard data tables (`.access-table`, `.comparison-table`, `.ui-data-table`) share the horizontal/vertical cell padding contract (`--table-cell-pad-y: var(--space-3)`, `--table-cell-pad-x: var(--space-4)`, compact `--table-cell-compact-pad-y: var(--space-2)`, `--table-cell-compact-pad-x: var(--space-4)`) with `box-sizing: border-box` and identical header/body alignment so adjacent cell contents keep visible separation (32 px nominal) while compact Release Access and SoD matrices keep their own sizing contracts. A header may declare `data-wrap="text"` for long text (Position Changes `Previous position` / `Current position`, Account Review `Review classification & evidence`, review dialog comparison, SoD Conflicts `Risk`): an 18 rem minimum and 26 rem maximum with `overflow-wrap: anywhere` on body cells and `max-width: 100%; min-width: 0` on direct children so nested grid/flex layouts (such as `.position-cell`) respect the cell content box, wrap naturally without redundant tooltips and never bleed into adjacent columns; the table scrolls horizontally instead (TBL-01, TBL-06). `data-column-key` keeps a renamed header's earlier text as the stable key of the column preference and the client CSV (TBL-04). The first visible column is frozen (`data-sticky-column`, TBL-05) when its label is the canonical *SAP username*: opaque theme backgrounds, a hairline and soft shadow, above scrolled cells and below the sticky header row; hiding or moving the column moves the rule with it; matrices keep their own pinned headers and the User Directory keeps its frozen selection and username columns.

**Results per page (`lib/pageSize`, `PageSizeControl`, TBL-03).** 10, 25, 50, 100 or 250 rows, default 25, remembered per browser and table;
the selector sits in the table toolbar, the `Pagination` below the table keeps the range and Previous/Next (`alwaysShow` on paged tables); a new
size or a filter change starts at the first page; the server pages up to 250 rows (`V1Access.TablePageMax`). Used by the User Directory,
Account Review, Position Changes, Release Access (table and assignment drill-down), Compare Users, Data Health, SoD Access Explorer and
Remediation. Not paged by this control, by design: the Release Access and SoD matrices (whole matrices, or the SoD matrix's own *Users per
page*), Reports previews (first ten rows), the Employee Directory import preview, the refresh change report (v1 query model, pages of up to 100),
and evidence lists inside panels and dialogs (user profile evidence, comparison evidence, group members, suggestion matches, SoD conflict
evidence).

**Filter panels (`Shared/FilterLayout`, FLT-01 to FLT-04).** `FilterLayout` takes a `workspace` key and optional `utility` slot (`SavedFilters`, rendered above the first filter group without counting as a collapsible section). Its sidebar (and the mobile drawer) starts with a sticky *Find a filter...* field and *Expand all* / *Collapse all* (accessible names *Expand all filter groups* / *Collapse all filter groups*). `FilterSection` is a collapsible group: an `h3` with a button (`aria-expanded`, `aria-controls`), a chevron and the active-filter count (chips, filled text fields, single-select `Combobox` values via `data-filter-active`, non-default selects and `data-filter-active` controls, or the `active` prop). Expansion is remembered per user and workspace (`authlens.filter-sections.<user-scope>.<workspace>`), `defaultOpen` sets the initial state, a section holding active filters on first render or receiving them while collapsed (a loaded saved filter, a contextual link) opens, and collapsing never clears a value. Filter discovery matches field labels, section names and terminology aliases ([terminology](TERMINOLOGY.md)), shows matching fields, keeps fields with active filters visible, never changes a value and issues no request; clearing it restores the saved expansion. Outside a `FilterLayout`, `FilterSection` is the plain fieldset it was.

| Workspace (`workspace`) | Groups in order | Collapsed by default |
| --- | --- | --- |
| User Directory (`user-directory`) | Search, Population (exact usernames, SAP user group), Organization, Access (roles, missing roles, transactions), Assignments | Assignments |
| Account Review (`account-review`) | Search, Population, Organization, Review | — |
| Position Changes (`position-changes`) | Search, Population, Organization, Change | — |
| Release Access (`release-access`) | Release Classification (PR/PO, Release SAP user group, Release area, Release group, Release strategy), Assignment, Search, Population, Organization | Population, Organization |
| Reviews Overview (`reviews-overview`), Work Queue (`sod-work-queue`), Bulk Review (`sod-bulk-review`), Remediation (`sod-remediation`), SoD pages (`sod_overview`, `sod_risk_matrix`, `sod_activity_matrix`, `sod_explorer`, `sod_users`, `sod_roles`) | Search, Population, Organization, Access, Risk and activity, Review status, page-specific groups (Role combination, Evaluation, Advanced role matching), Shared SoD filters (only the fields the page offers) | Advanced role matching (Bulk Review) |
| Compare Users (`compare-users`) | Search, Comparison | — |
| Dashboard (`dashboard`) | Population (exact usernames, SAP user group, user type, validity, status), Organization, Access, Access matching, Governance | Access matching, Governance |
| Role Lookup (`role-lookup`) | Search, Access (transactions), Role categories | — |

Saved Filters sits in the shared `utility` slot above the first filter group (not as a collapsible section), and is omitted where the page has no saved filters (Position Changes). Release Access leads with **Release Classification** (the documented exception). Shared SoD and Reviews filter values stay shared across pages; the expansion preference is isolated per user and per page workspace. Justified exceptions outside `FilterLayout`: inline table/admin toolbars with a single search box (Settings > User Management, Data Health preview) and dialog-local controls.

## Unified Dashboard Design System (DSH-01, DSH-02, REV-01, SOD-01)

`Shared/DashboardPrimitives.tsx` and `Shared/Charts.tsx` establish the shared presentation primitives used across the Main Dashboard, SoD Overview and Reviews Overview without adding external chart dependencies:

- `DashboardKpiRow` (`data-count` 2/3/4): primary KPI strip over `Shared/Kpi` (`layout="expanded"`), responsive 4 -> 2 -> 1 columns.
- `DashboardGrid` (`columns` 2 or 3) and `.dashboard-cards`: responsive grids using `align-items: start` so cards keep natural heights with no empty vertical voids.
- `DashboardSection` and `CollapsibleDashboardSection`: consistent section headers, `InfoTip` explanations, and `ScopeBadge` (`global`, `filtered`, `current`, `frozen`, `independent`).
- `DonutChart`: flat SVG ring chart strictly for mutually exclusive population states (never overlapping counts) with authoritative center percentage/label and accessible legend drilldowns.
- `SegmentedProgress`: horizontal multi-segment progress bar with explicit zero-denominator handling (used for separated Role/Activity/Risk review coverage and SoD catalogue coverage).

**Dashboard layouts and authoritative sources:**

- **Main Dashboard (`Dashboard.tsx`, DSH-02, R6-01):** Primary KPI row (`SAP users`, `Role assignment records`, and when SoD is enabled `Users with potential conflicts` and `Outstanding access-review items` with explicit loading/unavailable states, never zero-filled) -> `Access Landscape` -> `Directory & Identity Health` (administrator and reviewer visibility `if (!canReview) return null`, omitted for viewers with zero unused grid space; SAP User Group scoped `DonutChart` for mutually exclusive Matched / Missing / Ambiguous identities + separate `Position changes` row with empty-scope `<EmptyState>` and disabled empty drilldown, scope-keyed React Query cache guard) -> `Role Distribution` (`BarChart` + `Show all` dialog) -> `Assignment Distribution` (`BarChart`) -> `Account Review` (renamed from *Review Progress*, marked `Separate process`, `StackedBar`) -> `Segregation of Duties` summary (`User-risk findings`, `Open remediation actions`, `Overdue remediation actions`, shortcuts to SoD Overview and Reviews Overview) -> `Data Sources & Configuration` (administrator-only, always last, per-source `Last import` separate from `Last successful refresh`).
- **Reviews Overview (`Reviews/ReviewsWorkspace.tsx`, REV-01):** Review context & shared filters + `Open Work Queue` -> 4 Primary KPI cards (`Users in scope`, `Users with completed reviews`, `Users requiring review`, `Outstanding review items`) -> `Access Review Progress` (`DonutChart`: Completed / Partly reviewed / Not started) & `Review Coverage` (3 separated `SegmentedProgress` bars for Role, Activity, Risk: Recorded / Derived / Uncovered, never combined, distinguishing derived risk coverage from formal risk acceptance) -> `Requires Attention` (non-summing actionable rows alongside deduplicated outstanding total) -> `Organizational review progress` (`Table` default + `Visual` toggle, Group by, Sort, horizontal completion bars, distinct-user note) -> `Review Decision Details` (`CollapsibleDashboardSection` collapsed by default, 3 separated review types) -> `Remediation` & `Review Periods` (`Global`) -> `Account reviews` (`Separate process`).
- **SoD Overview & Conflict Heatmap (`Sod/SodOverview.tsx`, `Sod/SodGroupHeatmap.tsx`, SOD-01, RC-UX-07, R6-02):** Context & Conflict Heatmap -> 4 Primary Risk KPI cards (`Users with potential conflicts`, `Users with more than one risk`, `Detected user-risk findings`, `Enabled risk definitions` marked `Global`) -> unified 2:1 independent-stack `.sod-overview-main` grid (`minmax(0, 2fr) minmax(0, 1fr)`, collapsing cleanly to 1 column at `max-width: 860px` so desktop and 1280px/1366px laptop viewports preserve 2:1 with filters collapsed or expanded): left 2/3 column (`.sod-overview-primary`) stacks `Risk Exposure` above `Evidence freshness and coverage` (`Global`, `SegmentedProgress` catalogue coverage); right 1/3 column (`.sod-overview-side`) stacks `Reviews`, `Remediation`, and `Review period and approval` (`Global`) with zero separate bottom 50/50 grid.
- **Heatmap distinct summary counters (SOD-01):** `SodViews.AggregateByGroupWithSummary` (opted in via `summary=true` on `/api/sod/matrix/{kind}?group_by=group`, keeping v1 parity when omitted) computes per-group distinct `users`, detected `risks`, and detected `activities` plus distinct overall `totals` across the complete applicable population (never summed across groups, excluding configured definitions without detected evidence) in both Risks and Activities modes, current and frozen contexts, and `/api/sod/matrix/{kind}/group-export` CSV (`RISKS_IN_GROUP`, `ACTIVITIES_IN_GROUP`, `DISTINCT_USERS_TOTAL`, `DISTINCT_RISKS_TOTAL`, `DISTINCT_ACTIVITIES_TOTAL`). The heatmap table displays `SAP user group`, `Users`, `Risks`, `Activities` before dynamic columns, with `Distinct totals` in `tfoot` and group-filtered matrix navigation from `Risks`/`Activities` counts.

# AuthLens 2.1.0 — Real SAP Data Acceptance Workflow

> **Status:** **Passed with documented limitations — Batch 1 closed (ZO & `COL_FLAG` confirmed), Coordinated SAP Refresh + Atomic Activation implemented and verified (`CR-01`–`CR-28`), and Batch 2 Release acceptance + failure injection + performance profiling completed; real changed-data Batch 2 delta & live in-place Release Playwright check pending operator stop of elevated PID 3700**
> **Target version:** AuthLens `2.1.0` (branch `v2.1.0`, **Development — NOT APPROVED for production**)
> **Data policy:** This document contains **no real SAP data**, credentials, internal hostnames, or customer identifiers. Execute all steps in an isolated test/acceptance environment (`C:\AuthLens\server-test\v2.1.0-acceptance\data`) — never against a live production host (`C:\ProgramData\AuthLens`).

## Purpose

This checklist defines the repeatable acceptance workflow against the five real SAP S/4HANA CSV extracts and the Active Directory CSV. The filenames below are **recommended reference filenames only** — each of the six sources is independently configurable with installation-specific filenames and authorized locations in **Settings → Data & Integrations → Data Sources**:

| # | Source ID | Reference File (not mandatory) | Expected Role |
|---|---|---|---|
| Q01 | `sod` | `sap_sod_risk_tcode.csv` | SoD Risk-to-TCode Matrix (`RISK_TYPE`, `RISK_TEXT`) |
| Q02 | `users` | `sap_user_role.csv` | SAP User-to-Role Assignments (`USER_LOCK_RAW`, `COL_FLAG`) |
| Q03 | `roles` | `sap_role_catalog.csv` | Structural Role Catalogue (`ROLE_BASE` → `CHILD_BASE` → `EFFECTIVE_ROLE`) |
| Q04 | `role_suffixes` | `sap_role_suffix.csv` | Authoritative Assigned Roles & Suffixes (`ROLE_NAME`, `ROLE_SUFFIX`, `PARENT_ROLE`) |
| Q05 | `role_tcodes` | `sap_role_tcode.csv` | Effective Role to Transaction Mapping (`EFFECTIVE_ROLE`, `TCODE`, `TTEXT`) |
| AD | `employees` | Active Directory CSV | Unchanged sixth source (Employee Directory) |

## Acceptance Stage Tracker

| Gate / Stage | Status | Notes |
| --- | --- | --- |
| Source files available (product owner exports) | **Passed (Batch 1 verified; Batch 2 on demand)** | Scheduled direct-to-final-filename SAP exports plus Active Directory CSV validated read-only; initial Q01 (`TYPE`/`TEXT` empty) and Q03 (`FUCNTION_KEY` typo) export defects resolved by product owner in Batch 1 |
| Six-source configurability & isolated 2.1.0 environment | **Passed (verified)** | All 6 sources verified filename-independent; `Clear source data` (`POST /api/data-sources/{source}/clear`), encoding dropdown (`role_suffixes`/`role_tcodes`), `CopyStableSource`, `source_in_use`, balanced 3×2 six-source UI grids, Host File Picker source title, and schema-only SoD missing-column diagnostics implemented |
| Real CSV structural contract validation (WP-B) | **Passed (Batch 1, 6/6 sources)** | All 6 CSVs parsed cleanly with 0 bad row widths, 0 duplicate PKs, valid encodings/delimiters, and exact v2.1.0 headers (`sod`: 552 rows / 14 risks; `users`: 9,157 rows / 264 users; `roles`: 1,812 rows / 98 composite bases / 300 effective roles across 11 modules; `role_suffixes`: 4,419 roles; `role_tcodes`: 6,789 mappings; `employees`: 1,768 records) |
| Real cross-source reconciliation (WP-C) | **Passed (100% 1:1 match)** | Independent Python CSV reconciliation matched AuthLens 2.1.0 API metrics with zero delta across users (264), assignments (9,157; 5,535 active / 3,622 expired / 0 future), active roles (618), active TCodes (5,352), role suffixes (9,157/9,157 = 100%), effective-role TCodes (285/300 = 95%, 15 without TCodes), and SoD conflicts (237 users, 14/14 risks, 676 risk findings, 949 activity findings). Product owner confirmed `ZO` roles (0/413 in Q05, empty `PARENT_ROLE` in Q04) and empty `COL_FLAG` (100% Direct / 0% Inherited in Q02) are intentional for the supplied SAP export model |
| Real data import & functional acceptance (WP-E, items 1–12, 14) | **Passed on Batch 1 (items 1–12 verified against confirmed export scope; item 14 copy-based verified)** | Live isolated `accounts`-mode server verified all 6 imports, Data Health §9 (`missing_role_suffix = 0`, `effective_roles_without_tcodes = 15`), Role Lookup/Detail, Access Package, User Directory/Details (`USER_LOCK_RAW = 128` on locked accounts), Compare Users, CSV exports, SoD Overview/Matrices/Explorer, SoD decision write with 6 sources active (`c47c674` fix #1), Period Compare with 42 real multi-assignment pairs (`c47c674` fix #2), and SoD Report preview. Item 5 (`ZO` roles) & item 9 (`COL_FLAG`) accepted for the supplied dataset while preserving full synthetic coverage for non-composite `PARENT_ROLE` mappings and `Inherited` (`COL_FLAG = X`) assignments |
| Performance & operational readiness (WP-F, item 15) | **Passed (Batch 1)** | Total 6-source initial import `10.8 s`, SQLite `13.79 MB` (+ `6.01 MB` WAL), restart ready `2.31 s`, cold snapshot build `2.37 s`, unchanged Global Refresh `0.81 s`, interactive API queries `18–269 ms`, peak working set `~472 MB` |
| Operational recurring-refresh acceptance (WP-G / WP-H) | **Passed with documented limitations** | Batch 2 in `C:\temp\AuthLens` (`09:14:53`–`09:14:56`, 3 s spread) was verified against a cloned Batch 1 backup DB on Release `AuthLens.Api.exe`: unchanged fast-path verified (`1,486 ms` incl. `500 ms` stability window, `skew = 3s`, `generation_consistency = inferred_within_window`; `2,204 ms` / `mixed_static_dynamic` with Static SoD); real-data disposable-copy failure injection (`H4-1`–`H4-6`) verified coordinated hold on missing/locked/malformed/50%-truncated files while another SAP source had valid changes, 45m timestamp-skew warning, atomic activation (`2,008 ms`, concurrent Dashboard `490 ms`), recovery (`2,035 ms`), and preservation of SoD `Keep` decision & Period 1 (`676` findings). Because real Batch 2 content was identical to Batch 1, real-data changed-record delta activation remains covered synthetically (`CR-01`–`CR-28`) and on disposable copies (`H4-5`/`H4-6`), not yet on a naturally changed real SAP batch |
| Real 2.0.0 upgrade acceptance (item 13) | **Deferred** | Deferred by product owner to a dedicated Upgrade Acceptance phase (automated legacy tests remain passing) |
| Product owner acceptance sign-off | **Pending** | Pending review of Batch 2 handover, operator-authorized in-place Release Playwright check (after stopping elevated PID 3700), and authorization to proceed to Full Local Regression |

## Batch 1 Real Acceptance Evidence (Aggregate Only — 2026-12-14)

All measurements below were collected on an isolated ephemeral `AuthLens.Api.exe` (`2.1.0`, `--auth accounts`, read-only source access, disposable `%TEMP%` data directory deleted upon completion). Zero real SAP usernames, role names, employee details, or risk texts are recorded.

### Structural & Reconciliation Summary (WP-B & WP-C vs WP-E)

| Metric | Independent CSV Join (WP-C) | AuthLens 2.1.0 API (WP-E) | Delta |
| --- | ---: | ---: | ---: |
| Composite roles (`ROLE_BASE`) | 98 | 98 (11 functional areas, 0 unclassified) | 0 |
| Catalogue effective roles (`EFFECTIVE_ROLE`) | 300 | 300 (`285` with TCodes = 95.0%, `15` without) | 0 |
| SAP users (total / with ≥1 active assignment) | 264 / 264 | 264 / 264 | 0 |
| Assignment rows (total / active / expired / future) | 9,157 / 5,535 / 3,622 / 0 | 9,157 / 5,535 / 3,622 / 0 | 0 |
| Distinct active assigned roles / active TCodes | 618 / 5,352 | 618 / 5,352 | 0 |
| Role Suffixes assignment coverage (`missing_role_suffix`) | 9,157 / 9,157 (100%) | 9,157 / 9,157 (`missing_role_suffix = 0`) | 0 |
| Employee Directory records / SAP matches | 1,768 | 1,768 (`257/264` = 97.3% matched, `7` missing, `0` ambiguous) | 0 |
| SoD definitions (total / supported `S`) | 14 / 14 | 14 / 14 | 0 |
| SoD users with conflicts / triggered risks | 237 / 14 | 237 / 14 | 0 |
| SoD distinct `(user, risk)` / `(user, activity)` findings | 676 / 949 | 676 / 949 | 0 |

### Measured Performance Baseline (WP-F, Batch 1)

| Operation | Volume / Context | Measured Duration |
| --- | --- | ---: |
| Fresh server startup (`--auth accounts`) | Empty SQLite DB | 2,370 ms |
| Initial import — Role Catalogue (`roles`) | 1,812 rows | 1,338 ms |
| Initial import — Role Suffixes (`role_suffixes`) | 4,419 rows | 2,134 ms |
| Initial import — Role Transactions (`role_tcodes`) | 6,789 rows | 2,828 ms |
| Initial import — User Roles (`users`) | 9,157 rows | 3,511 ms |
| Initial import — Employee Directory (`employees`) | 1,768 rows | 668 ms |
| Initial import — SoD Matrix (`sod`) | 552 rows | 275 ms |
| Total 6-source initial import | 24,497 source rows combined | 10,754 ms |
| SQLite database footprint after import | `authlens.sqlite3` + WAL | 13.79 MB + 6.01 MB WAL |
| Restart readiness + cold snapshot build | Post-restart `/api/dashboard` | 2,307 ms + 2,370 ms |
| Warm `/api/dashboard` / `/api/data-health` | Full 6-source snapshot | 1,614 ms / 252 ms |
| Role Lookup / Role Detail / Access Package preview | 98 composites, 41 suffixes | 30 ms / 35 ms / 47 ms |
| User Directory (page 250) / User Detail / Compare Users | 264 users | 81 ms / 28 ms / 56 ms |
| CSV exports (`users` / `roles`) | 884 KB / 11.5 KB | 108 ms / 26 ms |
| SoD Risk Matrix / Activity Matrix / Access Explorer | 237 users, 676 risk / 949 activity findings | 174 ms / 158 ms / 269 ms |
| SoD decision write (`c47c674` fix #1) | 6 active sources | 266 ms (HTTP 200) |
| SoD period creation (×2) + compare (`c47c674` fix #2) | 42 real multi-assignment user-role pairs | 1,389 ms / 1,157 ms / 2,177 ms (HTTP 200) |
| SoD formal report preview | Period 1 | 2,746 ms (HTTP 200) |
| Unchanged Global Refresh (`fast_path`) | 5 Dynamic checked, 1 Static skipped | 808 ms |
| Process working set (RSS) | Initial / Post-import / Post-restart | 284 MB / 472 MB / 305 MB |

### Copy-Based Refresh Failure Injection (WP-G, Disposable Copies Only)

| Scenario | Simulated Condition | Refresh Result & Preservation |
| --- | --- | --- |
| `G1` | Unchanged batch | `status = unchanged`, `unchanged = 5` (`616 ms`) |
| `G2` | Missing `role_tcodes` file | `status = partial`, `category = missing`, `previous_preserved = true`, active TCodes stayed `5,352` |
| `G3` | Exclusively locked `role_suffixes` file (`CreateFileW` `dwShareMode=0`) | `status = partial`, `category = source_in_use`, `previous_preserved = true` |
| `G4` | Truncated mid-row `users` CSV | `status = partial`, `category = malformed_csv`, `previous_preserved = true`, active users `264` / assignments `9,157` |
| `G5` | Valid-looking 50% truncated `users` CSV | `status = partial`, `category = needs_confirmation`, `previous_preserved = true`, active users `264` / assignments `9,157` |
| `G6` | Restored valid `users` file | `status = unchanged`, `unchanged = 5` (`398 ms`), recorded SoD `Keep` decision preserved |

### Batch 1 Snapshot Baseline Prefixes & Export Scope Clarifications

- **Snapshot baseline prefixes:** `roles = f00a2a0a5444`, `role_suffixes = 4e119a27993d`, `role_tcodes = 1aa8acc89d0d`, `users = 3ba9c605bea7`, `employees = 634c9ac0a557`, `sod = f8e8decf1e5b`.
- **Isolated Batch 1 baseline backup:** Preserved via SQLite online backup API (`PRAGMA integrity_check: ok`) in `C:\AuthLens\server-test\v2.1.0-acceptance-batch1-backup` before Batch 2 testing.
- **Confirmed `ZO` export scope (closed):** The product owner confirmed that `ZO` release and other non-composite roles (`413` distinct assigned roles in Batch 1) intentionally carry no TCode mappings in Q05 and empty `PARENT_ROLE` values in Q04. Absence of TCode mappings does not imply absence of SAP authorization; `ZO` roles remain fully visible across assignments, reviews, and exports, and AuthLens preserves `PARENT_ROLE` / standalone non-composite TCode resolution (covered synthetically) for installations that supply them.
- **Confirmed `COL_FLAG` behavior (closed):** The product owner confirmed that empty `COL_FLAG` (`100% Direct`, `0% Inherited` across `9,157` rows) is intentional in the supplied Q02 extract. Direct/Inherited badges, User Details origin filters, origin CSV exports, and synthetic inherited-assignment regression tests remain intact for installations that populate `COL_FLAG`.

## Batch 2 Real Acceptance, Coordinated Refresh & Performance Comparison (Aggregate Only — 2026-12-14)

Executed against an isolated **Release** build of `AuthLens.Api.exe` (`2.1.0`) running over a disposable clone of the WAL-consistent Batch 1 backup (`C:\AuthLens\server-test\v2.1.0-acceptance-batch1-backup`), reading `C:\temp\AuthLens` read-only (`WP-H3`) and testing coordinated failure injection on disposable copies (`WP-H4`). Zero real identifiers are recorded.

### Batch 2 Source Discovery & Delta vs Batch 1 (`WP-H1` & `WP-H2`)

- **Observed Batch 2 files (`C:\temp\AuthLens`):** Five SAP files written in a 3-second coordinated cycle (`2026-12-14 09:14:53`–`09:14:56` local / `08:14:53Z`–`08:14:56Z`), plus `ad_users.csv` (`05:00:49`).
- **Content comparison vs Batch 1 backup:** SHA-256 content hashes of all 6 files matched Batch 1 (`0` added, `0` removed, `0` modified records) while modification timestamps were newer than the original `08:37`–`09:07` imports. Independent Python reconciliation reproduced all Batch 1 aggregate metrics with `0` delta (`98` composites / `11` modules, `300` effective roles / `285` with TCodes, `264` users, `9,157` assignments / `5,535` active / `3,622` expired, `618` active roles, `5,352` active TCodes, `1,768` AD rows / `257` matched, `14` SoD risks, `237` users with conflicts / `676` risk findings / `949` activity findings).
- **Honest scope note:** Real Batch 2 verified the **coordinated unchanged fast path**, timestamp-skew calculation (`3 s` spread, `skew_status = ok`, `generation_consistency = inferred_within_window`), and `mixed_static_dynamic` reporting. Real-data changed-record activation was verified via disposable-copy modification (`H4-5`/`H4-6`) and full synthetic coverage (`CoordinatedRefreshTests`, `CR-01`–`CR-28`); a naturally changed real SAP extraction delta remains marked **pending** if required before RC sign-off.

### Real-Data Coordinated Failure Injection (`WP-H4`, Disposable Copies Only)

| Scenario | Simulated Condition (with valid changed `roles` candidate) | Result | Duration |
| --- | --- | --- | ---: |
| `H4-1` | Missing `role_tcodes` | `coordinated_sap.status = held`, `roles` held, `cached_roles = 98` (zero partial activation) | 1,551 ms |
| `H4-2` | Exclusively locked `role_suffixes` (`CreateFileW` `dwShareMode=0`) | `category = source_in_use`, `attempts = 3`, `coordinated_sap.status = held`, `cached_roles = 98` | 4,496 ms |
| `H4-3` | Malformed mid-row `users` | `category = malformed_csv`, `attempts = 1` (deterministic), `coordinated_sap.status = held`, `cached_roles = 98` | 1,297 ms |
| `H4-4` | 50% truncated valid-looking `users` | `category = needs_confirmation`, `coordinated_sap.status = held`, `cached_roles = 98` | 2,702 ms |
| `H4-5` | Valid recovery with 45-minute `users` timestamp skew | `status = activated`, `skew_status = warning` (`2,700 s`), `cached_roles = 99`, concurrent Dashboard `490 ms` | 2,008 ms |
| `H4-6` | Restore aligned Batch 2 `roles` + verify historical state | `status = activated`, `skew_status = ok`, `cached_roles = 98`, SoD `Keep` decision & Period 1 (`676` findings) intact | 2,035 ms |

### Release Performance Comparison (`WP-I`: Batch 1 Baseline vs Batch 2 Coordinated Refresh)

| Operation | Batch 1 Baseline | Batch 2 Coordinated (Release) | Notes |
| --- | ---: | ---: | --- |
| Server startup (populated DB) | 2,307 ms | 2,395 ms | Equivalent |
| Cold / Warm Dashboard | 2,370 ms / 1,614 ms | 1,682 ms / 763 ms | Faster on populated clone |
| Data Health / Role Lookup / User Directory | 252 ms / 30 ms / 81 ms | 69 ms / 17 ms / 56 ms | Within baseline |
| SoD Risk Matrix / Activity Matrix | 174 ms / 158 ms | 181 ms / 118 ms | Within baseline |
| Unchanged Global Refresh (5 Dynamic SAP) | 808 ms | 1,486 ms | +678 ms total (`500 ms` intentional shared stability window + `~178 ms` protected copy overhead) |
| Coordinated changed SAP activation (1 changed + 4 unchanged, real scale) | N/A | 2,008–2,035 ms | Includes `500 ms` stability window + staging + cross-source validation + atomic SQLite commit; concurrent Dashboard `490 ms` |
| Post-refresh RSS / SQLite DB (unchanged Batch 2) | 305 MB / 13.79 MB + 6.01 MB WAL | 299.2 MB / 18.24 MB + 0.08 MB WAL | Zero DB/WAL bloat on unchanged refresh |
| Multi-cycle failure-injection stress RSS / DB (`H4-1`–`H4-6`) | N/A | 1,131 MB peak / 62.7 MB + 33.3 MB WAL | Reflects 6 back-to-back real-scale copy re-imports + staged/discarded cycles prior to retention/checkpoint |

---

## Global Preconditions

1. Deploy or run an isolated AuthLens `2.1.0` build with its own disposable data directory (outside `C:\ProgramData\AuthLens`).
2. Confirm all five SAP CSV extracts plus the Active Directory CSV are staged in an approved test source folder readable by the AuthLens process identity.
3. Confirm the version reported by `/health` and **Settings → About AuthLens** is `2.1.0`.
4. Prepare an isolated evidence folder for screenshots, sanitized API status checks, Data Health summaries, and timing measurements (never commit real SAP outputs or user exports to Git).

---

## Acceptance Verification Checklist (15 Items)

### 1. Import all five SAP CSV extracts + AD Employee Directory
- **Preconditions:** Fresh or reset isolated AuthLens `2.1.0` instance; admin session authenticated; all 6 CSV files present in an approved folder.
- **Verification method:** Open **Settings → Data Sources** and import in order: Role Catalogue (`roles`), Role Suffixes (`role_suffixes`), Role Transactions (`role_tcodes`), User Access (`users`), Employee Directory (`employees`), and SoD Matrix (`sod`).
- **Expected result:** All 6 tabs appear and activate cleanly with `Completed` status, non-zero record counts, and zero blocking validation errors.
- **Required evidence:** Screenshot of Data Sources status tiles/tabs showing all 6 sources active and their record counts (redacted of any sensitive paths if shared).
- **Pass/Fail criteria:** Pass only if all 6 sources reach `Active` without manual CSV edits.

### 2. Header detection, delimiter handling, encoding, and validation messages
- **Preconditions:** Real SAP CSV extracts as exported by SAP automation (including any UTF-8 BOM, CP1252 diacritics, or quoted headers with trailing line breaks).
- **Verification method:** Run **Detect columns** and **Preview import** in **Settings → Data Sources** for each source. Verify accented/Nordic characters (`Æ`, `Ø`, `Å`, `é`, etc.) in descriptions and user names.
- **Expected result:** Delimiters and headers are auto-detected cleanly; trailing CR/LF inside quoted headers are trimmed; encodings preserve diacritics without mojibake; optional unmapped warnings (if any) are accurate.
- **Required evidence:** Preview dialog screenshots or recorded header/encoding/warning summary per source.
- **Pass/Fail criteria:** Pass if all required columns auto-map and no character corruption or parser errors occur.

### 3. Data Health Section 9 cross-source validation checks
- **Preconditions:** All 5 SAP extracts imported.
- **Verification method:** Open **Settings → System & Maintenance → Health & Diagnostics** (and `GET /api/data-health` as administrator). Inspect `missing_role_suffix` (user roles absent from `sap_role_suffix.csv`), `effective_roles_without_tcodes` (catalogue effective roles absent from `sap_role_tcode.csv`), and all source status cards.
- **Expected result:** All 6 sources appear in Data Health. Any non-zero `missing_role_suffix` or `effective_roles_without_tcodes` counts match actual SAP extract gaps and are explainable by SAP export scope (no false positives from trailing colons or casing mismatches).
- **Required evidence:** Data Health summary counts and spot-check verification of 3–5 sample findings (if any exist) against the raw SAP CSVs.
- **Pass/Fail criteria:** Pass if zero unexpected false-positive findings appear and all real gaps match raw SAP source rows.

### 4. Composite role resolution (`ROLE_BASE` → `CHILD_BASE` → `EFFECTIVE_ROLE` → `TCODE`)
- **Preconditions:** All 5 SAP extracts imported; select 3–5 real composite roles (`ZC:*`) including multi-child composites and composites whose children share an `EFFECTIVE_ROLE`.
- **Verification method:** Open **Role Lookup**, open each selected composite role's detail panel, expand single roles, and compare child roles and deduplicated T-codes against `sap_role_catalog.csv` + `sap_role_tcode.csv`.
- **Expected result:** Every child role and effective role resolves cleanly; T-codes shared across multiple children are deduplicated once at the composite level; counts match raw SAP joins.
- **Required evidence:** Role Detail verification notes comparing expected vs displayed child counts and T-code sets for sampled composite roles.
- **Pass/Fail criteria:** 100% exact match on sampled composite roles.

### 5. Non-composite role resolution (`PARENT_ROLE` and direct fallback)
- **Preconditions:** Select 3–5 real non-composite roles assigned to users (both derived roles with populated `PARENT_ROLE` in `sap_role_suffix.csv`, such as `ZO:*` release roles, and standalone single roles with empty `PARENT_ROLE`).
- **Verification method:** Open **Users → User Directory → User Details** for holders of those roles and inspect mapped T-codes and role details.
- **Expected result:** Derived non-composite roles resolve T-codes via `PARENT_ROLE` in `sap_role_tcode.csv`; standalone non-composite roles resolve via `ROLE_NAME` in `sap_role_tcode.csv`.
- **Required evidence:** Sampled user/role T-code comparison against `sap_role_suffix.csv` + `sap_role_tcode.csv`.
- **Pass/Fail criteria:** 100% exact T-code resolution for both `PARENT_ROLE` and standalone cases.

### 6. Authoritative suffix listing (`sap_role_suffix.csv`) in Role Details & Access Package
- **Preconditions:** Select 3–5 suffixed composite roles (`ROLE_BASE` ending with `:` and multiple `ROLE_SUFFIX` rows in `sap_role_suffix.csv`).
- **Verification method:** Inspect the **SAP variants / suffixes** in Role Details, add the roles to **Access Package**, and check the default suffix combobox and per-role suffix dropdowns.
- **Expected result:** Only authoritative suffixes from `sap_role_suffix.csv` appear as `confirmed` variants; no invented suffixes from underscores/hyphens are suggested.
- **Required evidence:** Screenshots of Role Details suffix variants and Access Package preview showing confirmed authoritative names.
- **Pass/Fail criteria:** Suffixes match `sap_role_suffix.csv` exactly; non-existent suffix entries are marked as needing attention/unconfirmed.

### 7. Trailing-colon exact role handling (`ROLE_SUFFIX == ""`)
- **Preconditions:** Identify 2–3 real SAP roles whose full `ROLE_NAME` ends with `:` and whose `ROLE_SUFFIX` in `sap_role_suffix.csv` is empty.
- **Verification method:** Open Role Lookup / Role Details and add those exact roles to **Access Package** with a non-empty default package suffix set.
- **Expected result:** Trailing-colon exact roles are **not** marked suffix-eligible, do **not** have the default suffix appended, and keep their exact SAP name ending in `:` with `confirmed` status.
- **Required evidence:** Access Package preview screenshot/record showing exact trailing-colon role name preserved alongside a suffixed role.
- **Pass/Fail criteria:** Pass if exact trailing-colon roles are never mutated by default suffixes.

### 8. Open-ended and pre-1900 assignment validity behavior
- **Preconditions:** Identify real user assignments with empty `ROLE_VALID_FROM`, empty `ROLE_VALID_TO`, both empty, pre-1900 dates (`0000-00-00` / `00000000` / `< 1900`), `9999-12-31`, expired dates, and future dates.
- **Verification method:** Inspect those users in **User Directory**, **User Details**, **Release Access**, and **SoD Explorer**.
- **Expected result:** Open start, open end, both open, pre-1900 normalized to open, and `9999-12-31` classify as `active`; expired and future dates remain `expired` and `future` respectively.
- **Required evidence:** Spot-check matrix of at least 1 assignment per date category verifying displayed status and SoD inclusion.
- **Pass/Fail criteria:** 100% conformance to Spec §3.2 date semantics.

### 9. `COL_FLAG` (`Direct` vs `Inherited`) badges, filtering, and User Details CSV export
- **Preconditions:** Identify real SAP users holding both Direct (`COL_FLAG` empty) and Inherited (`COL_FLAG == "X"`) assignments (including any user holding the same role both directly and via composite inheritance if present).
- **Verification method:** Open **User Details**, inspect the **Origin** column badges, test **All origins** / **Direct** / **Inherited** filtering, verify removable active filter pill, and export CSV under each filter state. Confirm User Directory and SoD do **not** expose unwanted global origin filters.
- **Expected result:** Badges match `COL_FLAG` accurately; table counts and exported CSV rows match the selected origin filter; CSV contains the `Assignment origin` column (`Direct` / `Inherited`).
- **Required evidence:** Screenshot of User Details filtered by `Inherited` and header/row verification of exported CSV.
- **Pass/Fail criteria:** Exact match between `COL_FLAG`, UI badges, filtered counts, and CSV export rows.

### 10. `USER_LOCK_RAW` secondary display
- **Preconditions:** Identify real SAP users with `USER_LOCK_RAW` values of `"0"` (unlocked), `"64"` (admin-locked), `"128"` (wrong logon), and any composite bitmask (e.g., `"192"`).
- **Verification method:** Open **User Details** for each user; verify normalized lock status pill (`Unlocked` / `Locked`) is unchanged; activate the secondary `SAP raw lock value` info tooltip next to the lock pill and inside the collapsible `User validity and account evidence` table.
- **Expected result:** `"0"` is displayed (never hidden as falsy/missing); non-zero raw SAP lock codes appear accurately in the tooltip without cluttering the primary layout or altering normalized lock status.
- **Required evidence:** Screenshots (light and dark theme) of the `USER_LOCK_RAW` tooltip showing `"0"` and a non-zero lock value.
- **Pass/Fail criteria:** Pass if `"0"` and non-zero raw values display cleanly and normalized lock interpretation is unchanged.

### 11. `NULL` and empty `TTEXT` handling
- **Preconditions:** Identify real rows in `sap_role_tcode.csv` and `sap_sod_risk_tcode.csv` where `TTEXT` is literal `NULL` or empty.
- **Verification method:** Inspect those transactions in Role Details, User Details, SoD Explorer, and exported CSV/PDF/DOCX reports.
- **Expected result:** Literal `"NULL"` never appears as a transaction description anywhere in the UI, API responses, or reports; empty descriptions degrade gracefully.
- **Required evidence:** Spot-check screenshots/notes for sampled `NULL` `TTEXT` transactions across Role Details and SoD Explorer.
- **Pass/Fail criteria:** Zero occurrences of literal `"NULL"` displayed as transaction text.

### 12. SoD conflict detection and review workflow
- **Preconditions:** All 5 SAP extracts active; SoD feature enabled in **Settings → System & Maintenance → Features**.
- **Verification method:** Open **SoD → Overview**, **Access Explorer**, and **Reviews → Work Queue**. Verify:
  1. Conflicts are evaluated on effective active access regardless of `COL_FLAG` (Inherited roles trigger conflicts identically to Direct roles).
  2. Recording an assignment decision (`Keep`/`Remove`/`Investigate`), activity decision, and risk acceptance succeeds with all 6 sources active (verifying no `Too many source versions` 422 error).
  3. Creating two review periods and running **Compare periods** succeeds (even when users hold duplicate active assignments to the same role).
- **Expected result:** Expected real SAP SoD findings appear; all decision writes return HTTP 200 and persist across restart; period comparison and report previews (PDF/DOCX) complete cleanly.
- **Required evidence:** Summary of SoD totals, confirmation of decision persistence across restart, and period comparison screenshot.
- **Pass/Fail criteria:** Zero API errors (4xx/5xx) across SoD analysis, decision writes, period comparison, and report export.

### 13. Upgrade compatibility with an existing AuthLens 2.0.0 SQLite database/backup — *(Deferred to Dedicated Upgrade Acceptance Phase)*
- **Status:** **Deferred** by product owner decision; will be executed in a dedicated Upgrade Acceptance phase. Automated synthetic legacy compatibility (`LegacyRestoreTests`, `V1DataMigrationTests`, `SapExtractV21Tests`) remains preserved and verified.
- **Preconditions:** Obtain an isolated copy of a real or representative AuthLens 2.0.0 encrypted backup or `authlens.sqlite3` database (never modify the live 2.0.0 database).
- **Verification method:** Restore the 2.0.0 backup into the isolated 2.1.0 acceptance instance, start AuthLens 2.1.0, verify existing legacy records, accounts, functional groups, saved filters, review periods, and decision history remain readable before importing the new 5 SAP CSVs; then import the 5 v2.1.0 SAP CSVs and re-verify historical review continuity.
- **Expected result:** Clean startup without crashes; legacy stored data opens safely; existing accounts, functional groups, and frozen review periods remain intact after migrating to the 5 v2.1.0 SAP extracts.
- **Required evidence:** Startup log, pre-import and post-import verification of historical periods, functional groups, and audit chain integrity.
- **Pass/Fail criteria:** Zero data loss, zero schema/deserialization errors, valid decision hash chain.

### 14. Refresh and change-report behavior across all 6 sources
- **Preconditions:** All 5 SAP extracts (Dynamic) + Employee Directory configured; run **Global Refresh** once unchanged, once with a controlled synthetic corruption of one extract (e.g. truncated/malformed copy in the test folder), and once with a valid updated extract.
- **Verification method:** Inspect refresh banners, **Data Sources → History**, change report filtering (`source=roles`, `role_suffixes`, `role_tcodes`, `users`, `employees`, `sod`), and CSV change-report export.
- **Expected result:** Unchanged refresh reports `unchanged` via `fast_path` (no duplicate revisions); corrupted file produces `partial` status with `previous_preserved: true` and keeps active data + decisions intact; valid update records exact added/modified/removed counts and exports formula-safe CSV.
- **Required evidence:** Refresh history entries and filtered change-report verification for all 6 sources.
- **Pass/Fail criteria:** Idempotency, partial-failure retention, and all 6 source filters verified.

### 15. Performance and responsiveness on realistic SAP extract volumes
- **Preconditions:** Full-volume real SAP extracts loaded.
- **Verification method:** Measure wall-clock time for:
  - Initial import of each of the 5 SAP CSVs (especially `sap_user_role.csv` and `sap_role_tcode.csv`).
  - Unchanged Global Refresh (`fast_path`).
  - Cold snapshot build after service restart.
  - Interactive response times for Dashboard, Role Lookup search/paging, User Directory search/paging, User Details origin/date filtering, and SoD Matrix / Access Explorer.
- **Expected result:** Imports complete without timeout or memory exhaustion; UI interactions remain responsive (target: interactive page/filter queries < 2 s; no browser freeze or horizontal overflow at 1280/1440 px).
- **Required evidence:** Recorded table of row counts per CSV and measured timings for import, refresh, restart, and key UI routes.
- **Pass/Fail criteria:** No timeouts, OOM errors, or blocking UI freezes on production-scale SAP volumes.

---

## Diagnostics & Troubleshooting

- **Missing required column on import:** Confirm the file matches the exact v2.1.0 headers in [CSV Schemas](../data/CSV_SCHEMAS.md) (`ROLE_BASE` instead of legacy `AGR_NAME`, `RISK_TYPE`/`RISK_TEXT` instead of legacy `TYPE`/`TEXT`).
- **Duplicate key rejection on `role_suffixes` or `role_tcodes`:** `sap_role_suffix.csv` requires unique `ROLE_NAME` and `sap_role_tcode.csv` requires unique `(EFFECTIVE_ROLE, TCODE)` (with consistent text). Check the SAP query/export aggregation (Q04/Q05) for ungrouped duplicates.
- **Unexpected `missing_role_suffix` or `effective_roles_without_tcodes` spikes:** Check whether the 5 SAP extracts were captured at different timestamps or refreshed mid-export (see [Multi-source refresh behavior](../data/IMPORT_AND_REFRESH.md#multi-source-refresh-behavior-guarantees-and-synchronization-risks-v210)). Re-run Global Refresh once all 5 extracts have completed.
- **Diagnostic bundle:** Use **Settings → System & Maintenance → Health & Diagnostics → Export diagnostics** (sanitized, aggregate-only, no personal data or paths) when reporting issues.

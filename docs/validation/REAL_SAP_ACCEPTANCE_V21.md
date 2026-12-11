# AuthLens 2.1.0 — Real SAP Data Acceptance Workflow

> **Status:** **In Progress — isolated 2.1.0 acceptance environment prepared; awaiting operator source configuration of real SAP extracts**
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
| Source files available (product owner exports) | **Available (paths pending operator configuration)** | Scheduled direct-to-final-filename SAP exports with installation-specific filenames; second batch available on demand |
| Six-source configurability & isolated 2.1.0 environment | **Passed (verified)** | All 6 sources verified filename-independent; `Clear source data` (`POST /api/data-sources/{source}/clear`), encoding dropdown (`role_suffixes`/`role_tcodes`), `CopyStableSource`, and `source_in_use` fixes implemented and tested synthetically |
| Real CSV structural contract validation (WP-B) | **Pending** | Runs read-only once real source paths are configured in the isolated acceptance environment |
| Real cross-source reconciliation (WP-C) | **Pending** | Independent CSV join reconciliation against AuthLens results |
| Real data import & functional acceptance (WP-E, items 1–12, 14) | **Pending** | Executed after real sources are configured in isolated environment |
| Performance & operational readiness (WP-F, item 15) | **Pending** | Measured on real SAP dataset volumes |
| Operational recurring-refresh acceptance (WP-G, 2nd batch) | **Pending** | Requires second coordinated extraction cycle after initial baseline capture |
| Real 2.0.0 upgrade acceptance (item 13) | **Deferred** | Deferred by product owner to a dedicated Upgrade Acceptance phase (automated legacy tests remain passing) |
| Product owner acceptance sign-off | **Pending** | — |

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

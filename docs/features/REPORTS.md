# Reports

Status: implemented in source (RPT-01 / RPT-02, superseding NAV-4); focused backend xUnit, frontend unit and Playwright browser tests pass on this host; Windows acceptance and FULL regression pending. Navigation and routes: [navigation](../architecture/NAVIGATION.md#routing-contract).

Reports is a top-level workspace with five pages in this order: **Review Reports** (default when authorized), **Access Reports**, **SoD Reports**, **Evidence** and **Saved Templates**. There is no Reports Overview page. `#/reports` opens the first page the signed-in account may use.

## Catalog design and boundary with contextual exports

Reports presents a compact, purpose-driven catalog of **7 dedicated reports** rather than permanently visible forms. Selecting any report tile opens the shared configuration dialog (`ReportConfigDialog`). Catalog pages fetch only `/api/reports/availability` until a user opens a report or switches to Evidence or Saved Templates; no report dataset or preview is fetched eagerly.

Operational page exports remain directly on their source workspaces (and keep their existing backend endpoints unchanged) without being duplicated as catalog tiles: Work Queue export, Follow-up Actions, Account Review, Position Changes, Compare Users, Role Membership/Catalogue exports, Data Health/Quality diagnostics and SoD Ruleset export.

## Availability and authorization

`GET /api/reports/availability` returns `catalog_version` (`2`), `can_export`, feature/dataset diagnostics (`features`, `data`), the authorized `pages`, and the report catalog for the signed-in account (each report with its page, description, datasets, supported formats, supported contexts, configurable columns and availability `available` + `reason`):

- Accounts without `read` and `export` receive `can_export: false`, `pages: []`, and `reports: []` — protected report metadata is never exposed to unauthorized users.
- Reports does not depend on the SoD feature switch as a whole. With SoD turned off, SoD and SoD-backed Review reports are omitted while **Access Reports** and **Saved Templates** stay available where User Access data is loaded (`#/reports` resolves to `#/reports/access`).
- A report missing required source data is shown as unavailable with an explicit reason.
- Every report execution, preview and template endpoint (`POST /api/reports/run/{reportId}`, `POST /api/reports/preview/{reportId}`, `/api/reports/templates*`) enforces its own backend `read` + `export` authorization, SoD feature gating and account boundaries independent of navigation visibility.

## Upgrade resilience and explicit workspace states (RPT-02)

- **No-store entry documents & build-mismatch detection:** HTML entry documents (`/`, `/index.html`, `/login.html`) and `/product-version.json` are served with `Cache-Control: no-store, no-cache, must-revalidate` and `Pragma: no-cache`. Every `/api/*` response emits `X-AuthLens-UI-Asset` carrying the server's embedded Vite entry script path (also exposed as `ui_asset` in `/product-version.json`). If an open browser tab survives an in-place Server upgrade and receives a mismatched `X-AuthLens-UI-Asset` header, the application immediately surfaces a non-destructive **Application update available** alert banner with **Reload application** (preserving unsaved form edits until reloaded) and blocks stale rendering inside Reports.
- **No silently empty workspace:** `ReportsWorkspace` explicitly distinguishes loading, loaded catalog, API failure (`role="alert"` with error details and **Retry**), UI/catalog version incompatibility (`role="alert"` with **Reload application** and **Retry**), lack of reporting permissions (`can_export: false`), and disabled features or missing imported datasets. Both **Evidence** and **Saved Templates** also surface explicit `role="alert"` + **Retry** panels on fetch errors.

## Approved report catalog and format matrix

Whenever a report supports **PDF**, it also provides a genuinely editable native **DOCX** equivalent built from the same report model and organization branding (native WordprocessingML text, headings and tables; never full-page images).

| Tab | Report | Datasets | Approved formats | Context |
| --- | --- | --- | --- | --- |
| Review Reports | **Formal Access Review** (`formal_access_review`) | Formal review document (`formal_review`) | **PDF, DOCX** | Frozen review period |
| Review Reports | **Access Remediation** (`access_remediation`) | Access removal recommendations & status (`remediation_recommendations`), Operational SAP role removal list (`role_removal_list`, deduplicated exact SAP username + role name) | **CSV, XLSX, PDF, DOCX** | Current or frozen period |
| Access Reports | **User Access Profile** (`user_access_profile`) | Complete user access profile (`profile_full`, multi-sheet XLSX & structured PDF/DOCX), Role assignments (`role_assignments`, matching or all assignments), Transaction mappings (`transaction_mappings`, role-derived only) | **CSV, XLSX, PDF, DOCX** | Current data |
| Access Reports | **Release Access** (`release_access`) | Distinct release roles (`release_roles`), User-role assignments (`release_assignments`) | **CSV, XLSX** | Current data |
| SoD Reports | **SoD Matrix** (`sod_matrix`) | Risk Matrix (`risk_matrix`), Activity Matrix (`activity_matrix`), SAP User Group Heatmap (`group_heatmap` with SOD-01 distinct `Users`, `Risks`, `Activities` and `Distinct totals`) | **CSV, XLSX** | Current or frozen period |
| SoD Reports | **SoD Analysis** (`sod_analysis`) | Users (`users`), Assignments (`assignments`), Roles (`roles`), Role conflicts (`role_conflicts`), Detailed analysis findings (`detailed_findings`) | **CSV, XLSX** | Current (and frozen for explorer datasets) |
| SoD Reports | **SoD Risk Summary** (`sod_risk_summary`) | Management risk exposure summary (`risk_summary`: distinct users/risks/activities, prevalence, organizational distribution, review coverage, remediation summary) | **XLSX, PDF, DOCX** | Current or frozen period |

## Shared configuration dialog and filter inheritance

Every catalog tile opens `ReportConfigDialog` with consistent sections:

- **Saved templates bar**: load any compatible personal or shared template for that report, or save/update the current configuration as a template.
- **Dataset, export format and context**: dataset selector (where consolidated), allowed format toggle, current vs frozen review period selector (where supported) and CSV delimiter (`;` or `,`) when CSV is selected.
- **Report-local filters**: deterministic copy of applicable operational filters from the source workspace (Users, Release Access, SoD/Reviews), indicated by an **Inherited from workspace** badge with **Restore inherited filters** and **Clear report filters** controls. Editing or clearing filters inside the dialog affects only that report run and never mutates operational workspace state or Saved Filters.
- **Configurable columns**: required identifier columns remain locked; optional columns can be toggled individually or with **Select all** and **Clear optional**.
- **Document options** (PDF / DOCX): report title, prepared by, version, report date (`dd.MM.yyyy`), plus Formal Access Review status (`Draft`/`Reviewed`, and `Approved`/`Externally signed` only on frozen periods), reviewer/approver metadata, comparison period, comments, section selection and appendix toggle.
- **Optional preview and export**: explicit **Preview** fetches bounded rows/summary counts and model checksums on demand; **Export &lt;FORMAT&gt;** streams the generated file without storing copies on disk.

## Named report templates

**Saved Templates** (`#/reports/templates`) manages reusable report definitions stored in SQLite (`ReportTemplates`, EF migration `20261129110000_ReportTemplates`) via `/api/reports/templates`:

- **Personal templates**: scoped to the creating user (`OwnerId`); completely isolated from all other users (including administrators on multi-user servers; other users receive `404`).
- **Shared templates**: visible to all authorized report users; only administrators (`admin`) may create, edit or delete shared templates (non-administrators receive `403`, and may duplicate a shared template into their own personal scope).
- **Context mode**: `dynamic` (resolves current evidence or active context at execution time) or `fixed` (bound to a specific review period ID). If a fixed period is later deleted, the template reports an incompatibility warning and fails explicitly (`404`) rather than silently substituting current evidence.
- **Actions**: Generate directly, Configure (open in `ReportConfigDialog`), Duplicate, Rename and Delete (with confirmation).

## Configurable columns

Configurable tabular reports and preserved contextual CSV exports (`Account Review`, `Position Changes`, `Compare Users`, `User Access Profile`, `Release Access`, `Access Remediation` and `SoD Analysis`) share the backend `ConfigurableCsv` validator in `V1Reports.cs`:

- Required identifier columns (such as SAP username and role/risk identifiers) cannot be omitted; unknown or duplicate column keys return `422`.
- Selected columns are written in the requested order (default selection in definition order when omitted), quoted with the spreadsheet-formula guard and UTF-8 BOM, using either semicolon (`;`) or comma (`,`) delimiter.

## Excel (XLSX) and document rendering

XLSX workbooks are rendered server-side by `XlsxReportRenderer` in `AuthLens.Documents` using the already-installed `DocumentFormat.OpenXml` 3.3.0 package (MIT license; zero new NuGet packages, zero Excel/Office COM, Windows/Linux/single-file compatible). Workbooks preserve SAP identifiers and leading zeros (`InlineString` with `xml:space="preserve"`), neutralize spreadsheet formulas on text cells, freeze header rows and identifier columns, enable AutoFilter, format multi-sheet workbooks with a `Metadata` sheet, include bold `Distinct totals` footer rows outside AutoFilter, and enforce explicit row (`1,048,576`) and file-size (`32 MiB`) limits without silent truncation.

PDF and editable DOCX reports reuse `PdfReportRenderer` and `DocxReportRenderer` with the configured organization logo and branding ([report rendering](../architecture/REPORTING_ARCHITECTURE.md)).

## Evidence

**Evidence** (`#/reports/evidence`) lists review periods with their lifecycle state and, for frozen periods (`Approved`, `Closed`), the integrity checksum of the frozen snapshot, with a direct action to regenerate frozen reports in **Review Reports**. Generated files are never stored on disk.

## Not included (not implemented)

Historical access snapshots for Access Reports, stored report archives, report scheduling and automated email delivery remain out of scope.

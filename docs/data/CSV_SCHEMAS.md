# CSV schemas

AuthLens `2.1.0` imports **five SAP CSV extracts** (reference filenames: `sap_sod_risk_tcode.csv`, `sap_user_role.csv`, `sap_role_catalog.csv`, `sap_role_suffix.csv`, and `sap_role_tcode.csv`) plus the unchanged **Employee Directory** (Active Directory) CSV.

> **Configurable filenames and paths:** All six data sources are independently configurable through **Settings → Data & Integrations → Data Sources**. The filenames listed in this document are **recommended reference filenames**, not mandatory naming requirements — any `.csv` filename and authorized local or UNC path matching the source schema is accepted.

All sample values below are synthetic. Real usernames, e-mail addresses, role names and risk texts must never be copied into documentation, tests or fixtures.

## 1. Naming convention

| Item | Rule | Example |
| --- | --- | --- |
| Query ID | `Q<nn>_<DOMAIN>_<ENTITY>` | `Q03_ROLE_CATALOG` |
| CSV file | `sap_<domain>_<entity>.csv`, lowercase `snake_case` | `sap_role_catalog.csv` |
| Columns | `UPPER_SNAKE_CASE`, no spaces, no line breaks in headers | `ROLE_BASE` |
| Same concept | Same column name in every file | `ROLE_NAME` is always the full role name |
| Empty values | Empty string, never `NULL`, for text columns (empty strings and literal `NULL` in `TTEXT` are treated as missing) | `ROLE_SUFFIX = ""` |
| Dates | ISO `yyyy-mm-dd`; empty when missing or before `1900-01-01`; `9999-12-31` means open-ended | `2026-02-17` |
| Flags | `Y` / `N` for derived flags; raw SAP values are kept in `*_RAW` or `COL_FLAG` | `USER_LOCKED = N` |

## 2. SAP file overview

| Query | File | AuthLens source key | Grain (one row per) | Primary key |
| --- | --- | --- | --- | --- |
| Q01 | `sap_sod_risk_tcode.csv` | `sod` | active risk × activity slot × TCode | `RISK` + `ACTIVITY_SLOT` + `TCODE` |
| Q02 | `sap_user_role.csv` | `users` | user × role assignment (expired rows kept) | `USERNAME` + `ROLE_NAME` + `ROLE_VALID_FROM` + `ROLE_VALID_TO` |
| Q03 | `sap_role_catalog.csv` | `roles` | composite role base × child base × parent role × effective role | `ROLE_BASE` + `CHILD_BASE` + `PARENT_ROLE` + `EFFECTIVE_ROLE` |
| Q04 | `sap_role_suffix.csv` | `role_suffixes` | full role name (composite and single roles) | `ROLE_NAME` |
| Q05 | `sap_role_tcode.csv` | `role_tcodes` | effective role × TCode | `EFFECTIVE_ROLE` + `TCODE` |

## 3. Column dictionary

### 3.1 `sap_sod_risk_tcode.csv` (Q01 — SoD Matrix)

| Column | Description |
| --- | --- |
| `RISK` | SoD risk identifier |
| `CRITICITY` | Criticality code of the risk |
| `RISK_TYPE` | Risk type code (renamed from `TYPE`; only `S` is evaluated by the two-sided policy) |
| `RISK_TEXT` | Risk description (renamed from `TEXT`) |
| `ACTVT1`, `ACTVT2` | The two conflicting SoD activities of the risk |
| `ACTIVITY_SLOT` | `ACTVT1` or `ACTVT2`: which side of the risk this row belongs to |
| `ACTIVITY` | Activity that the TCode belongs to (equals `ACTVT1` or `ACTVT2` depending on the slot) |
| `TCODE` | Transaction code mapped to the activity |
| `TTEXT` | English transaction text; empty string or literal `NULL` is treated as missing |

A risk is a conflict when a user holds at least one TCode from slot `ACTVT1` and at least one from slot `ACTVT2`. See [SoD matrix source](SOD_MATRIX.md) for optional metadata columns and validation details.

### 3.2 `sap_user_role.csv` (Q02)

| Column | Description |
| --- | --- |
| `USERNAME` | Required SAP user ID |
| `ROLE_NAME` | Full assigned role name (blank supports a directory-only row) |
| `USER_GROUP` | User group of the user master record |
| `FIRST_NAME`, `LAST_NAME`, `EMAIL` | Personal data (do not log or commit) |
| `USER_VALID_FROM`, `USER_VALID_TO` | Validity of the user |
| `ROLE_VALID_FROM`, `ROLE_VALID_TO` | Validity of this role assignment |
| `USER_LOCKED` | `Y` locked, `N` not locked, empty if the user master record is missing |
| `USER_TYPE` | SAP user type code |
| `USER_LOCK_RAW` | Raw lock status value as text |
| `COL_FLAG` | Blank = direct assignment; `X` = inherited from a composite role |

The same user and role can appear several times with different validity periods. An assignment is active on a date when `ROLE_VALID_FROM <= date <= ROLE_VALID_TO`. Empty `ROLE_VALID_FROM` counts as open start, and empty `ROLE_VALID_TO` counts as open end. Dates before `1900-01-01` or `0000-00-00` / `00000000` are treated as empty; `9999-12-31` is open-ended. Reversed intervals reject the replacement atomically.

### 3.3 `sap_role_catalog.csv` (Q03 — Role Catalogue)

| Column | Description |
| --- | --- |
| `FUNCTION_KEY` | Business function code, the second `:`-segment of the composite role name |
| `ROLE_BASE` | Required composite role name without suffix |
| `ROLE_TEXT` | Description of the composite role |
| `CHILD_BASE` | Child role name (inside the composite) without suffix; empty if the composite has no child |
| `CHILD_TEXT` | Description of the child role |
| `PARENT_ROLE` | Parent (master) role the child inherits from; empty if the child is not derived |
| `EFFECTIVE_ROLE` | Role that carries the TCodes: `PARENT_ROLE` if set, else the child role, else the composite itself |

Only composite roles are listed here, with the suffix removed, so there is one row per role family rather than one per suffix variant. TCodes live in `sap_role_tcode.csv`.

### 3.4 `sap_role_suffix.csv` (Q04 — Role Suffixes)

| Column | Description |
| --- | --- |
| `ROLE_PREFIX` | First two characters of the role name (`ZC` composite, `ZO` other role type) |
| `FUNCTION_KEY` | Business function code (second segment) |
| `ROLE_BASE` | Role name without suffix |
| `ROLE_SUFFIX` | Suffix (variant code); empty when the role has no suffix |
| `ROLE_NAME` | Required unique full role name |
| `PARENT_ROLE` | Parent role of this role, if derived; empty otherwise |
| `ROLE_TEXT` | Role description |

### 3.5 `sap_role_tcode.csv` (Q05 — Role Transactions)

| Column | Description |
| --- | --- |
| `EFFECTIVE_ROLE` | Required role that carries the TCodes |
| `TCODE` | Required transaction code assigned to the role (unique per `EFFECTIVE_ROLE`) |
| `TTEXT` | English transaction text; empty string or literal `NULL` is treated as missing |

## 4. Role structure and suffix rule

Role names follow `<PREFIX>:<FUNCTION>:<NAME>:<SUFFIX>`.

- The suffix is the text after the last `:`, but only when the name contains **at least 3** colons.
- With fewer than 3 colons the whole name is `ROLE_BASE` and `ROLE_SUFFIX` is empty.
- A name ending with `:` has an empty suffix (master/template roles) and retains the trailing `:` in `ROLE_BASE`.
- Suffix variants of the same base are identical in structure and differ in organizational scope values, which are not part of these extracts.

TCodes live on the effective role. Supported chains:

1. Composite → child (derived) → parent (master). Effective role = parent.
2. Composite → child (not derived). Effective role = child.
3. Composite without child. Effective role = the composite itself.

## 5. Join map

```text
sap_user_role.ROLE_NAME         -> sap_role_suffix.ROLE_NAME        (1 : 1)
sap_role_suffix.ROLE_BASE       -> sap_role_catalog.ROLE_BASE       (many : many, ZC roles)
sap_role_suffix.PARENT_ROLE     -> sap_role_tcode.EFFECTIVE_ROLE    (non-composite roles; use ROLE_NAME if PARENT_ROLE is empty)
sap_role_catalog.EFFECTIVE_ROLE -> sap_role_tcode.EFFECTIVE_ROLE    (many : many)
sap_role_tcode.TCODE            -> sap_sod_risk_tcode.TCODE         (many : many)
```

Resolution of user to TCode: `USERNAME` → `ROLE_NAME` → `ROLE_BASE` → `EFFECTIVE_ROLE` (one or more) → `TCODE`. TCodes are deduplicated per user before evaluating SoD risks, and assignments are filtered by validity date first.

## 6. Sample data (synthetic)

`sap_sod_risk_tcode.csv`

```csv
RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT
R001,C,S,Create vendor and approve payment,AA01,BB02,ACTVT1,AA01,XK01,Create Vendor
R001,C,S,Create vendor and approve payment,AA01,BB02,ACTVT2,BB02,F110,Payment Run
R002,H,S,Maintain order and release it,CC01,CC02,ACTVT1,CC01,ME22N,Change Purchase Order
```

`sap_user_role.csv`

```csv
USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG
USER01,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,First,Last,user01@example.com,2025-01-01,9999-12-31,2026-01-01,2026-06-30,N,A,0,
USER01,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,First,Last,user01@example.com,2025-01-01,9999-12-31,2026-07-01,9999-12-31,N,A,0,
```

`sap_role_catalog.csv`

```csv
FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
MM,ZC:MM:S4_EXAMPLE_ROLE___:,Example composite,ZD:MM:M:S4_EXAMPLE_CHILD:,Example child,ZM:MM:M:S4_EXAMPLE_CHILD:,ZM:MM:M:S4_EXAMPLE_CHILD:
BC,ZC:BC:S4_EXAMPLE_ADMIN__:,Example admin,ZS:BC:D:S4_EXAMPLE_DSP:,Example display,,ZS:BC:D:S4_EXAMPLE_DSP:
```

`sap_role_suffix.csv`

```csv
ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT
ZC,MM,ZC:MM:S4_EXAMPLE_ROLE___:,AAA,ZC:MM:S4_EXAMPLE_ROLE___:AAA,,Example composite
ZC,BC,ZC:BC:S4_EXAMPLE_LIST,,ZC:BC:S4_EXAMPLE_LIST,,Role without suffix
ZC,BC,ZC:BC:S4_EXAMPLE_ADMIN__:,,ZC:BC:S4_EXAMPLE_ADMIN__:,,Name ending with colon
```

`sap_role_tcode.csv`

```csv
EFFECTIVE_ROLE,TCODE,TTEXT
ZM:MM:M:S4_EXAMPLE_CHILD:,ME22N,Change Purchase Order
ZM:MM:M:S4_EXAMPLE_CHILD:,ME23N,Display Purchase Order
ZM:MM:M:S4_EXAMPLE_CHILD:,ZCUSTOM_TCODE,NULL
```

## Parsing, limits and post-refresh validation

- UTF-8 (BOM accepted), BOM-marked UTF-16 and Windows-1252 are supported. Delimiters are auto-detected or selected as comma, semicolon, tab or pipe. Header names are trimmed when reading (stripping whitespace and trailing line breaks).
- Empty/duplicate/ambiguous headers, unavailable mapped columns, invalid row widths, duplicate conflicting keys (`ROLE_NAME` in `sap_role_suffix.csv`, `EFFECTIVE_ROLE` + `TCODE` in `sap_role_tcode.csv`), and nonempty rows missing a required column are rejected atomically.
- Limits: 128 MiB input, one million logical rows, 100,000 distinct SAP users, and 512 characters per identifier.
- Existing SQLite databases or restored backups containing pre-2.1.0 stored records (`AGR_NAME`, `TEXT`, `TYPE`, inline `TCODE`) retain safe read fallback until re-imported with the v2.1.0 extracts.
- Data Health (`GET /api/data-health`) reports post-refresh validation checks including row counts, the share of `sap_user_role.ROLE_NAME` entries missing from `sap_role_suffix.csv`, and `sap_role_catalog.EFFECTIVE_ROLE` entries without rows in `sap_role_tcode.csv`.
- When `sap_role_suffix.csv` is loaded, Access Package (`GET /api/roles/naming`, `POST /api/roles/package/preview`) uses it as the authoritative source for organizational suffixes per `ROLE_BASE` (`available_suffixes`), preserves trailing-colon roles that have only empty `ROLE_SUFFIX` rows as exact names, and Role Details (`GET /api/roles/{agr_name}`) resolves both `ROLE_BASE` and assigned full `ROLE_NAME` entries while listing known SAP suffix variants.

## Employee Directory

The Active Directory Employee Directory CSV schema is unchanged. Use these 16 headers, separated by semicolons (header order may vary):

```text
Site;Name;SamAccountName;UserPrincipalName;Mail;Department;Title;Enabled;DistinguishedName;ManagerDN;ManagerName;ManagerSamAccountName;ManagerMail;ManagerDepartment;ManagerTitle;ManagerLookupStatus
```

All headers are required, case-insensitively and without duplicates. Individual values may be blank. Use UTF-8, optionally with a BOM. Limits: 50 MB, 100,000 records and 4,096 characters per field. See [import and refresh](IMPORT_AND_REFRESH.md), [identity enrichment](EMPLOYEE_DIRECTORY.md), [User Access](../features/USER_ACCESS.md), [Release Roles](../features/RELEASE_ROLES.md) and [synthetic datasets](../../examples/README.md).

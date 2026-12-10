using System.Text;
using System.Text.Json.Nodes;
using AuthLens.Application;
using AuthLens.Application.Accounts;
using AuthLens.Domain.Analysis;
using AuthLens.Domain.Roles;

namespace AuthLens.Api;

/// <summary>One column of a configurable CSV report: a stable key, the header label, whether it is mandatory and whether it is selected by default.</summary>
public sealed record CsvColumn(string Key, string Label, bool Required = false, bool Default = true);

/// <summary>NAV-4: the shared configurable CSV writer of report exports. Columns are validated against the report's definition and written in the requested
/// order (the default selection in definition order when none is requested). Every field is quoted and gets the existing spreadsheet-formula guard, as
/// the exports it serves always did, so a report with its default columns is byte-compatible with its earlier export. <c>preview=true</c> returns the
/// first ten rows and the totals as JSON instead of the file. Nothing is written anywhere.</summary>
public static class ConfigurableCsv
{
    public sealed record Options(int[] Selected, char Delimiter, bool Preview, bool Requested);

    public static (Options? Value, IResult? Error) Parse(IQueryCollection q, IReadOnlyList<CsvColumn> columns, char defaultDelimiter)
    {
        var keys = q["columns"].OfType<string>().Where(c => c.Length > 0).ToList();
        var delimiterText = q["delimiter"].FirstOrDefault();
        var delimiter = delimiterText switch { null or "" => defaultDelimiter, "semicolon" => ';', "comma" => ',', _ => '\0' };
        if (delimiter == '\0') return (null, Bad("Choose the semicolon or comma delimiter."));
        var index = columns.Select((c, i) => (c.Key, i)).ToDictionary(p => p.Key, p => p.i, StringComparer.Ordinal);
        if (keys.Any(k => !index.ContainsKey(k)) || keys.Distinct(StringComparer.Ordinal).Count() != keys.Count) return (null, Bad("Select supported, distinct columns for this report."));
        var selected = keys.Count > 0 ? keys.Select(k => index[k]).ToArray() : [.. columns.Select((c, i) => (c, i)).Where(p => p.c.Default).Select(p => p.i)];
        if (selected.Length == 0) return (null, Bad("Select at least one column."));
        var missing = columns.Where((c, i) => c.Required && !selected.Contains(i)).Select(c => c.Label).ToList();
        if (missing.Count > 0) return (null, Bad("Required columns cannot be left out: " + string.Join(", ", missing) + "."));
        var preview = q["preview"].FirstOrDefault() is "true" or "1";
        return (new Options(selected, delimiter, preview, keys.Count > 0 || !string.IsNullOrEmpty(delimiterText) || preview), null);
    }

    /// <summary>The CSV (or its preview) of <paramref name="rows"/>; each row holds one value per column definition, in definition order.</summary>
    public static IResult Render(HttpContext http, string fileName, IReadOnlyList<CsvColumn> columns, Options options, IReadOnlyList<string?[]> rows, Dictionary<string, object?>? extra = null)
    {
        string Field(string? value) => "\"" + V1Csv.Cell(value).Replace("\"", "\"\"", StringComparison.Ordinal) + "\"";
        if (options.Preview)
        {
            var info = new Dictionary<string, object?>
            {
                ["columns"] = options.Selected.Select(i => new { key = columns[i].Key, label = columns[i].Label }).ToList(),
                ["rows"] = rows.Take(10).Select(r => options.Selected.Select(i => V1Csv.Cell(r[i])).ToList()).ToList(),
                ["total_rows"] = rows.Count,
            };
            foreach (var (k, v) in extra ?? []) info[k] = v;
            return Results.Json(info);
        }
        var csv = new StringBuilder("﻿");
        csv.Append(string.Join(options.Delimiter, options.Selected.Select(i => Field(columns[i].Label)))).Append("\r\n");
        foreach (var row in rows) csv.Append(string.Join(options.Delimiter, options.Selected.Select(i => Field(row[i])))).Append("\r\n");
        http.Response.Headers["Content-Disposition"] = $"attachment; filename=\"{fileName}\"";
        http.Response.Headers["X-AuthLens-Row-Count"] = rows.Count.ToString(System.Globalization.CultureInfo.InvariantCulture);
        http.Response.Headers.CacheControl = "no-store";
        return Results.Text(csv.ToString(), "text/csv; charset=utf-8");
    }

    public static IResult Bad(string detail) => Results.Json(new { detail }, statusCode: 422);
}

/// <summary>NAV-4: the Reports module's report catalogue and availability, and the server-side Account Review, Position Changes and Compare Users exports
/// (moved from the browser so the page export and Reports share one implementation). Report pages and reports are offered per account from the existing
/// permissions, the SoD feature switch and loaded data; every report endpoint keeps its own authorization, independent of what the navigation shows.</summary>
public static class V1Reports
{
    public static readonly CsvColumn[] AccountReviewColumns =
    [
        new("username", "Username", Required: true), new("user_group", "User group"), new("full_name", "Full name"), new("sap_validity", "SAP validity"),
        new("lock_status", "SAP lock status"), new("ad_status", "AD account status"), new("directory_match", "Directory match"), new("findings", "Findings"),
        new("license_classification", "License group classification"), new("review_state", "Review state"), new("reviewer", "Reviewer"),
        new("reviewed_at", "Reviewed at"), new("rationale", "Rationale"), new("evidence_version", "Evidence version"),
        new("reviewed_evidence_version", "Reviewed evidence version"), new("stale", "Stale decision"),
    ];

    /// <summary>Position Changes: only what the Employee Directory imports recorded. The detection time is when a changed value was first seen in an
    /// import, not the date the organizational change happened (that date is not in the data).</summary>
    public static readonly CsvColumn[] PositionColumns =
    [
        new("username", "Username", Required: true), new("full_name", "Full name"), new("user_group", "User group"), new("changed", "Changed fields"),
        new("previous_department", "Previous department"), new("current_department", "Current department"), new("previous_title", "Previous job title"),
        new("current_title", "Current job title"), new("detected_at", "First seen in an import"), new("previous_imported_at", "Previous import", Default: false),
        new("current_imported_at", "Current import", Default: false), new("change_review", "Position change review"), new("review_state", "Review state"),
        new("reviewer", "Reviewer"), new("reviewed_at", "Reviewed at"), new("rationale", "Rationale"),
    ];

    public static readonly CsvColumn[] ComparisonColumns =
    [
        new("username", "Username", Required: true), new("user_group", "User group"), new("compared_with", "Compared with"), new("category", "Category"),
        new("kind", "Kind"), new("identifier", "Identifier", Required: true), new("side", "Side"), new("assigned_role", "Assigned role"), new("valid_from", "Valid from"),
        new("valid_to", "Valid to"), new("assignment_status", "Assignment status"), new("catalogue_match", "Catalogue match"), new("validity", "Validity view"),
        new("as_of", "As of"),
    ];

    /// <summary>Release exports keep their v1 headers (and byte-identical output without report options).</summary>
    public static readonly CsvColumn[] ReleaseRoleColumns =
    [
        new("role_name", "ROLE_NAME", Required: true), new("role_description", "ROLE_DESCRIPTION"), new("release_area", "RELEASE_AREA"), new("release_group", "RELEASE_GROUP"),
        new("release_strategy", "RELEASE_STRATEGY"), new("document_type", "PR_PO"),
    ];

    public static readonly CsvColumn[] AssignmentColumns =
    [
        new("username", "USERNAME", Required: true), new("first_name", "FIRST_NAME"), new("last_name", "LAST_NAME"), new("email", "EMAIL"), new("user_group", "USER_GROUP"),
        new("role_name", "ROLE_NAME", Required: true), new("valid_from", "ROLE_VALID_FROM"), new("valid_to", "ROLE_VALID_TO"), new("assignment_status", "ASSIGNMENT_STATUS"),
        new("document_type", "PR_PO"), new("release_group", "RELEASE_GROUP"), new("release_strategy", "RELEASE_STRATEGY"), new("matched", "MATCHED_FILTER"),
    ];

    public static readonly CsvColumn[] RoleRemovalColumns =
    [
        new("username", "SAP username", Required: true), new("role", "Role name", Required: true),
        new("role_description", "Role description"), new("employee", "Employee name"), new("user_group", "SAP user group"),
        new("functional_group", "Functional group"), new("department", "Department"), new("manager", "Manager"),
        new("review_status", "Review status"), new("review_comment", "Review comment"), new("reviewed_by", "Reviewed by"), new("review_date", "Review date"),
    ];

    public static readonly CsvColumn[] RemediationRecommendationColumns =
    [
        new("user", "SAP username", Required: true), new("user_group", "SAP user group"), new("role", "Role name", Required: true),
        new("recommended", "Recommended handling"), new("activity", "Activity"), new("risks", "Risks"),
        new("activity_decision", "Activity decision"), new("assignment_decision", "Assignment decision"), new("risk_acceptance", "Risk acceptance"),
        new("owner", "Action owner"), new("due_date", "Due date"), new("action_status", "Action status"),
        new("verification", "Verification"), new("controls", "Compensating controls"), new("reason", "Reason"),
    ];

    public static readonly CsvColumn[] UserProfileColumns =
    [
        new("username", "SAP username", Required: true), new("full_name", "Full name"), new("email", "Email"),
        new("user_group", "SAP user group"), new("account_status", "SAP account status"), new("lock_status", "SAP lock status"),
        new("department", "Department"), new("job_title", "Job title"), new("site", "Site"), new("manager", "Manager"),
        new("functional_groups", "Functional Group"), new("directory_status", "AD status"), new("active_roles", "Active roles"),
    ];

    public static readonly CsvColumn[] TransactionMappingColumns =
    [
        new("username", "SAP username", Required: true), new("user_group", "SAP user group"), new("role_name", "Role name", Required: true),
        new("single_role", "Single role"), new("tcode", "Transaction code", Required: true), new("tcode_text", "Transaction description"),
        new("assignment_status", "Assignment status"), new("valid_from", "Valid from"), new("valid_to", "Valid to"),
    ];

    public static readonly CsvColumn[] SodExplorerUserColumns =
    [
        new("user", "SAP username", Required: true), new("groups", "SAP user group"), new("risk_id", "Risk ID", Required: true),
        new("criticality", "Criticality"), new("display_name", "Risk name"), new("category", "Business category"),
        new("activities", "Activities"), new("roles", "Roles"), new("acceptance", "Risk acceptance"),
    ];

    public static readonly CsvColumn[] SodExplorerAssignmentColumns =
    [
        new("user", "SAP username", Required: true), new("user_group", "SAP user group"), new("role", "Role name", Required: true),
        new("suffix", "Role suffix"), new("valid_from", "Valid from"), new("valid_to", "Valid to"),
        new("interval_status", "Assignment status"), new("activities", "Activities"), new("risks", "Risks"), new("decision", "Review decision"),
    ];

    public static readonly CsvColumn[] SodExplorerRoleColumns =
    [
        new("role", "Role name", Required: true), new("users", "Distinct users"), new("activities", "Activities"), new("risks", "Risks"),
    ];

    public static readonly CsvColumn[] SodDetailedFindingColumns =
    [
        new("subject", "Subject", Required: true), new("risk_id", "Risk ID", Required: true), new("criticality", "Criticality"),
        new("display_name", "Risk name"), new("category", "Business category"), new("risk_type", "Risk type"),
        new("current_potential", "Current potential"), new("activities", "Activities"), new("roles", "Roles"), new("tcodes", "Transaction codes"),
    ];

    public sealed record DatasetSpec(string Id, string Label, string Description, CsvColumn[]? Columns, string[]? Formats = null, string[]? Contexts = null, string? SourceWorkspace = null);

    public sealed record CatalogEntry(
        string Id, string Page, string Title, string Description, string[] Formats, bool Sod, string Data,
        DatasetSpec[] Datasets, string[] Contexts, string SourceWorkspace, string Icon)
    {
        public string DefaultDataset => Datasets.Length > 0 ? Datasets[0].Id : Id;
        public bool HasDataset(string dataset) => Datasets.Length == 0 || Datasets.Any(d => d.Id == dataset);
        public CsvColumn[]? ColumnsFor(string dataset) => Datasets.FirstOrDefault(d => d.Id == dataset)?.Columns ?? Datasets.FirstOrDefault()?.Columns;
    }

    /// <summary>Schema version of the dedicated Reports catalog returned by GET /api/reports/availability (RPT-01 / RPT-02).</summary>
    public const int CatalogVersion = 2;

    public sealed record AvailabilityResult(
        List<string> Pages, List<CatalogEntry> Reports, Dictionary<string, string?> Reasons,
        bool SodEnabled, bool CanExport, bool UserRoleMappingEnabled, bool UsersLoaded, bool DirectoryLoaded);

    /// <summary>RPT-01 approved dedicated report catalog and format matrix (per RPT-01 Format Strategy Amendment).
    /// Contextual exports (Work Queue, Follow-up Actions, Account Review, Position Changes, Compare Users, SoD Ruleset) stay on their operational pages.</summary>
    public static readonly CatalogEntry[] Catalogue =
    [
        // Review Reports
        new("formal_access_review", "review", "Formal Access Review",
            "Formal access review documentation for management approval and audit, built from frozen review period evidence.",
            ["pdf", "docx"], true, "sod",
            [new("formal_review", "Formal review document", "Complete formal access review report with executive summary, decisions, approval status and appendices.", null, ["pdf", "docx"], ["period"], "reviews")],
            ["period"], "reviews", "file-check"),
        new("access_remediation", "review", "Access Remediation",
            "Consolidated access removal recommendations, remediation tracking and operational SAP role removal lists.",
            ["csv", "xlsx", "pdf", "docx"], true, "sod",
            [
                new("remediation_recommendations", "Access removal recommendations & status", "Remediation handling per user, activity and assignment with tracking status and SAP verification.", RemediationRecommendationColumns, ["csv", "xlsx", "pdf", "docx"], ["current", "period"], "remediation"),
                new("role_removal_list", "Operational SAP role removal list", "Deduplicated exact SAP username and role name combinations unambiguously decided for removal.", RoleRemovalColumns, ["csv", "xlsx", "pdf", "docx"], ["current", "period"], "queue"),
            ],
            ["current", "period"], "remediation", "wrench"),

        // Access Reports
        new("user_access_profile", "access", "User Access Profile",
            "Complete SAP access profile for selected users covering profile metadata, role assignments and role-derived transaction mappings.",
            ["csv", "xlsx", "pdf", "docx"], false, "users",
            [
                new("profile_full", "Complete user access profile", "User profile summary, role assignments and role-derived transaction mappings (multi-sheet XLSX and structured PDF/DOCX).", UserProfileColumns, ["csv", "xlsx", "pdf", "docx"], ["current"], "users"),
                new("role_assignments", "Role assignments", "SAP role assignments with matching-assignments or all-assignments scope.", AssignmentColumns, ["csv", "xlsx", "pdf", "docx"], ["current"], "users"),
                new("transaction_mappings", "Transaction mappings", "Role-derived SAP transaction code mappings (not verified effective SAP authorization).", TransactionMappingColumns, ["csv", "xlsx", "pdf", "docx"], ["current"], "users"),
            ],
            ["current"], "users", "user-check"),
        new("release_access", "access", "Release Access",
            "PR/PO release role catalog and user-to-release-role assignments for the filtered population.",
            ["csv", "xlsx"], false, "users",
            [
                new("release_roles", "Distinct release roles", "Distinct PR/PO release roles matching the selected classification and population filters.", ReleaseRoleColumns, ["csv", "xlsx"], ["current"], "releases"),
                new("release_assignments", "User-role assignments", "Every user-to-release-role assignment matching the selected filters.", AssignmentColumns, ["csv", "xlsx"], ["current"], "releases"),
            ],
            ["current"], "releases", "file-spreadsheet"),

        // SoD Reports
        new("sod_matrix", "sod", "SoD Matrix",
            "Risk Matrix, Activity Matrix and SAP User Group Heatmap with distinct users, risks and activities totals.",
            ["csv", "xlsx"], true, "sod",
            [
                new("risk_matrix", "Risk Matrix", "SAP users against detected SoD risks for the selected context and filters.", null, ["csv", "xlsx"], ["current", "period"], "riskMatrix"),
                new("activity_matrix", "Activity Matrix", "SAP users against conflict-contributing activities for the selected context and filters.", null, ["csv", "xlsx"], ["current", "period"], "activityMatrix"),
                new("group_heatmap", "SAP User Group Heatmap", "Distinct users, detected risks and detected activities per SAP user group with distinct overall totals.", null, ["csv", "xlsx"], ["current", "period"], "overview"),
            ],
            ["current", "period"], "riskMatrix", "grid"),
        new("sod_analysis", "sod", "SoD Analysis",
            "Consolidated Access Explorer views and detailed SoD conflict analysis datasets with supporting evidence.",
            ["csv", "xlsx"], true, "sod",
            [
                new("users", "Users (user-risk findings)", "Detected user-risk findings with activities, roles and acceptance state.", SodExplorerUserColumns, ["csv", "xlsx"], ["current", "period"], "explorer"),
                new("assignments", "Assignments", "Conflict-relevant role assignments with validity intervals and review decisions.", SodExplorerAssignmentColumns, ["csv", "xlsx"], ["current", "period"], "explorer"),
                new("roles", "Roles", "Roles participating in detected conflicts with distinct user counts.", SodExplorerRoleColumns, ["csv", "xlsx"], ["current", "period"], "explorer"),
                new("role_conflicts", "Role conflicts", "Intra-role potential conflicts detected within catalogue roles.", SodDetailedFindingColumns, ["csv", "xlsx"], ["current"], "explorer"),
                new("detailed_findings", "Detailed analysis findings", "Detailed user-level SoD analysis findings with supporting roles and transaction codes.", SodDetailedFindingColumns, ["csv", "xlsx"], ["current"], "explorer"),
            ],
            ["current", "period"], "explorer", "search"),
        new("sod_risk_summary", "sod", "SoD Risk Summary",
            "Management and audit-oriented aggregated overview of detected risk exposure, organizational distribution, review progress and remediation.",
            ["xlsx", "pdf", "docx"], true, "sod",
            [new("risk_summary", "Management risk exposure summary", "Aggregated distinct users, risks, activities, prevalence, group exposure, review coverage and remediation summary.", null, ["xlsx", "pdf", "docx"], ["current", "period"], "overview")],
            ["current", "period"], "overview", "shield-alert"),

        // Evidence workspace (dedicated operational workspace, not an export tile)
        new("evidence_periods", "evidence", "Review periods and frozen evidence",
            "Review periods with their lifecycle state and integrity checksums of frozen evidence snapshots.",
            [], true, "sod", [], ["period"], "periods", "archive"),
    ];
    private static readonly string[] Pages = ["review", "access", "sod", "evidence"];

    private static bool Can(HttpContext http, string permission) => AccountStore.Permissions[permission].Contains(Actors.Current(http).Role);

    public static async Task<AvailabilityResult> EvaluateAvailabilityAsync(HttpContext http, SnapshotService snapshots, V1Settings store, CancellationToken ct)
    {
        var settings = await store.GetAsync(ct);
        var snapshot = await snapshots.GetAsync(ct);
        var sodEnabled = (bool?)settings["features"]?["sod"] == true;
        var userRoleMappingEnabled = (bool?)settings["features"]?["user_role_mapping"] ?? true;
        var usersLoaded = snapshot.Ids.Users is not null;
        var mapping = userRoleMappingEnabled && usersLoaded;
        var directory = snapshot.Directory is not null;
        var read = Can(http, "read") && Can(http, "export");
        if (!read)
        {
            // Never expose protected report metadata or definitions to unauthorized accounts (RPT-02 §4).
            return new AvailabilityResult([], [], new Dictionary<string, string?>(StringComparer.Ordinal), sodEnabled, false, userRoleMappingEnabled, usersLoaded, directory);
        }
        string? Reason(CatalogEntry r) => r.Sod && !sodEnabled ? "SoD is turned off in Features."
            : r.Data == "users" && !userRoleMappingEnabled ? "User–Role Mapping is turned off in Features."
            : r.Data == "users" && !usersLoaded ? "No validated User Access data is loaded."
            : r.Data == "directory" && (!mapping || !directory) ? "Needs User Access data and an Employee Directory import."
            : null;
        var offered = Catalogue.Where(r => !(r.Sod && !sodEnabled)).ToList();
        var reasons = offered.ToDictionary(r => r.Id, Reason, StringComparer.Ordinal);
        var pages = Pages.Where(p => offered.Any(r => r.Page == p && reasons[r.Id] is null)).ToList();
        if (pages.Count > 0) pages.Add("templates");
        return new AvailabilityResult(pages, offered, reasons, sodEnabled, true, userRoleMappingEnabled, usersLoaded, directory);
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/reports/availability", async (HttpContext http, SnapshotService snapshots, V1Settings store, CancellationToken ct) =>
        {
            var eval = await EvaluateAvailabilityAsync(http, snapshots, store, ct);
            var reports = eval.Reports.Select(r => new
            {
                id = r.Id,
                page = r.Page,
                title = r.Title,
                description = r.Description,
                formats = r.Formats,
                contexts = r.Contexts,
                icon = r.Icon,
                source_workspace = r.SourceWorkspace,
                available = eval.Reasons[r.Id] is null,
                reason = eval.Reasons[r.Id],
                datasets = r.Datasets.Select(d => new
                {
                    id = d.Id,
                    label = d.Label,
                    description = d.Description,
                    formats = d.Formats ?? r.Formats,
                    contexts = d.Contexts ?? r.Contexts,
                    source_workspace = d.SourceWorkspace ?? r.SourceWorkspace,
                    columns = d.Columns?.Select(c => new { key = c.Key, label = c.Label, required = c.Required, @default = c.Default }).ToList(),
                }).ToList(),
                columns = r.Datasets.FirstOrDefault()?.Columns?.Select(c => new { key = c.Key, label = c.Label, required = c.Required, @default = c.Default }).ToList(),
            }).ToList();
            return Results.Ok(new
            {
                catalog_version = CatalogVersion,
                pages = eval.Pages,
                reports,
                sod_enabled = eval.SodEnabled,
                can_export = eval.CanExport,
                features = new { sod = eval.SodEnabled, user_role_mapping = eval.UserRoleMappingEnabled },
                data = new { users_loaded = eval.UsersLoaded, directory_loaded = eval.DirectoryLoaded },
            });
        });

        api.MapGet("/account-review/export", async (HttpContext http, IServiceProvider services, CancellationToken ct) =>
        {
            var (options, invalid) = ConfigurableCsv.Parse(http.Request.Query, AccountReviewColumns, ',');
            if (invalid is not null) return invalid;
            var list = await V1AccountReview.ListRowsAsync(http, services, ct);
            if (list.Error is not null) return list.Error;
            if (!list.Loaded) return Results.Json(new { detail = "No validated User Access dataset is loaded." }, statusCode: 409);
            var rows = list.Rows.Select(r =>
            {
                var decision = r["decision"] as Dictionary<string, object?>;
                return new string?[]
                {
                    (string)r["username"]!, string.Join(" / ", (List<string>)r["groups"]!), (string?)r["name"], Text(r["sap_validity"]), Text(r["lock_status"]), Text(r["ad_status"]),
                    Text(r["match_status"]), string.Join(" / ", ((List<string>)r["findings"]!).Select(f => V1AccountReview.Findings.GetValueOrDefault(f, f))),
                    (bool)r["unlicensed"]! ? "Configured unlicensed group" : "Not classified", Text(r["review_state"]), Text(decision?.GetValueOrDefault("reviewer")),
                    Text(decision?.GetValueOrDefault("timestamp")), Text(decision?.GetValueOrDefault("rationale")), Text(r["evidence_version"]), Text(decision?.GetValueOrDefault("evidence_version")), (bool)r["stale"]! ? "Yes" : "No",
                };
            }).ToList();
            http.Response.Headers["X-SAP-Lens-Data-Revision"] = list.Generation;
            return ConfigurableCsv.Render(http, $"authlens-account-review-review-{Day()}.csv", AccountReviewColumns, options!, rows);
        });

        api.MapGet("/account-review/positions/export", async (HttpContext http, IServiceProvider services, CancellationToken ct) =>
        {
            var (options, invalid) = ConfigurableCsv.Parse(http.Request.Query, PositionColumns, ',');
            if (invalid is not null) return invalid;
            if (string.IsNullOrEmpty(http.Request.Query["position_status"].FirstOrDefault())) return ConfigurableCsv.Bad("Choose position_status pending, reviewed or all.");
            var list = await V1AccountReview.ListRowsAsync(http, services, ct);
            if (list.Error is not null) return list.Error;
            if (!list.Loaded || list.Directory is null) return Results.Json(new { detail = "Position changes need the User Access data and an Employee Directory import." }, statusCode: 409);
            var rows = list.Rows.Where(r => r["position_change"] is Dictionary<string, object?>).Select(r =>
            {
                var change = (Dictionary<string, object?>)r["position_change"]!;
                var decision = r["decision"] as Dictionary<string, object?>;
                var fields = (change["fields"] as JsonArray ?? []).Select(f => (string?)f == "title" ? "Job title" : (string?)f == "department" ? "Department" : (string?)f).ToList();
                return new string?[]
                {
                    (string)r["username"]!, (string?)r["name"], string.Join(" / ", (List<string>)r["groups"]!), string.Join(" and ", fields),
                    (string?)change["previous_department"], (string?)change["current_department"], (string?)change["previous_title"], (string?)change["current_title"],
                    (string?)change["detected_at"], (string?)change["previous_imported_at"], (string?)change["current_imported_at"], (bool)change["open"]! ? "Pending" : "Reviewed",
                    Text(r["review_state"]), Text(decision?.GetValueOrDefault("reviewer")), Text(decision?.GetValueOrDefault("timestamp")), Text(decision?.GetValueOrDefault("rationale")),
                };
            }).ToList();
            http.Response.Headers["X-SAP-Lens-Data-Revision"] = list.Generation;
            return ConfigurableCsv.Render(http, $"authlens-position-changes-{Day()}.csv", PositionColumns, options!, rows);
        });

        api.MapGet("/user-comparison/export", async (HttpContext http, SnapshotService snapshots, CancellationToken ct) =>
        {
            var q = http.Request.Query;
            var (options, invalid) = ConfigurableCsv.Parse(q, ComparisonColumns, ',');
            if (invalid is not null) return invalid;
            var (left, right) = (q["user_a"].FirstOrDefault() ?? "", q["user_b"].FirstOrDefault() ?? "");
            var validity = q["validity"].FirstOrDefault() ?? "active";
            var kind = q["kind"].FirstOrDefault() ?? "roles";
            var difference = q["difference"].FirstOrDefault() ?? "";
            var sort = q["sort"].FirstOrDefault() ?? "identifier";
            if (left.Length is 0 or > 512 || right.Length is 0 or > 512 || !V1Access.Validities.Contains(validity) || kind is not ("roles" or "transactions")
                || difference is not ("" or "shared" or "a" or "b") || sort is not ("identifier" or "difference" or "a" or "b")) return Results.Json(new { detail = "Invalid comparison parameters." }, statusCode: 422);
            var actor = Actors.Current(http);
            var rawSnapshot = await snapshots.GetAsync(ct);
            if (UserAccessScope.RequireAllUsersAccess(actor, rawSnapshot, [left, right]) is { } forbidden) return forbidden;
            var snapshot = UserAccessScope.ScopeSnapshot(actor, rawSnapshot);
            var today = V1Access.Today();
            var asOf = today.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
            ComparisonResult result;
            try { result = UserComparison.Compare(snapshot.Catalogue, snapshot.Users, left, right, validity, today); }
            catch (NotFoundException error) { return Results.Json(new { detail = error.Message }, statusCode: 404); }
            var areas = new HashSet<string>(q["areas"].OfType<string>().Where(a => a.Length > 0), StringComparer.Ordinal);
            var (search, descending) = (q["search"].FirstOrDefault() ?? "", V1Access.Flag(q, "descending"));
            var rows = new List<string?[]>();
            void Add(string side, string identifier, string category, object evidence)
            {
                var (user, other) = side == "a" ? (left, right) : (right, left);
                if (evidence is Dictionary<string, object?> a)
                    rows.Add([user, Text(a.GetValueOrDefault("user_group")), other, category, kind, identifier, side, Text(a.GetValueOrDefault("role_name")),
                        Text(a.GetValueOrDefault("valid_from")), Text(a.GetValueOrDefault("valid_to")), Text(a.GetValueOrDefault("status")), Text(a.GetValueOrDefault("match_status")), validity, asOf]);
                else rows.Add([user, "", other, category, kind, identifier, side, (string)evidence, "", "", "", "", validity, asOf]);
            }
            if (kind == "roles")
                foreach (var r in UserComparison.Select(result.Roles, difference, areas, search, sort, descending, r => r.Identifier, r => r.Difference, r => r.Areas, r => r.Description, r => r.A.Count, r => r.B.Count))
                { foreach (var e in r.A) Add("a", r.Identifier, r.Difference, e); foreach (var e in r.B) Add("b", r.Identifier, r.Difference, e); }
            else
                foreach (var r in UserComparison.Select(result.Transactions, difference, areas, search, sort, descending, r => r.Identifier, r => r.Difference, r => r.Areas, _ => "", r => r.A.Count, r => r.B.Count))
                { foreach (var e in r.A) Add("a", r.Identifier, r.Difference, e); foreach (var e in r.B) Add("b", r.Identifier, r.Difference, e); }
            return ConfigurableCsv.Render(http, $"authlens-user-comparison-review-{asOf}.csv", ComparisonColumns, options!, rows);
        });
    }

    private static string? Text(object? value) => value switch { null => null, string s => s, JsonNode n => n.GetValueKind() == System.Text.Json.JsonValueKind.String ? (string?)n : n.ToJsonString(), _ => Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) };
    private static string Day() => DateTime.Now.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
}

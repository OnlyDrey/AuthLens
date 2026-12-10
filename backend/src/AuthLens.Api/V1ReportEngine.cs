using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Primitives;
using AuthLens.Application;
using AuthLens.Application.Accounts;
using AuthLens.Documents;
using AuthLens.Domain.Analysis;
using AuthLens.Domain.Directory;
using AuthLens.Domain.Roles;
using AuthLens.Domain.Sod;
using AuthLens.Domain.Users;

namespace AuthLens.Api;

/// <summary>RPT-01.3 / RPT-01.4 / RPT-01.5: Unified preview and export engine for all 7 approved dedicated reports across CSV, XLSX, PDF and editable DOCX.
/// Every format reuses the exact same authoritative backend data builders, filters, permissions, feature switches and review contexts.</summary>
public static class V1ReportEngine
{
    private static readonly StringComparer Ordinal = StringComparer.Ordinal;
    private const string AccessLimitation = "Transaction mappings and role assignments reflect imported SAP catalogue and user-role evidence only, not verified effective SAP authorization.";
    private const string SodLimitation = "Potential conflicts are derived from role-to-transaction evidence, not verified effective SAP authorization. Risk prevalence reflects distinct affected users, not risk severity, and overlapping risk populations must not be summed.";

    private sealed record ReportRequest(
        string Dataset,
        string Format,
        string Context,
        string ContextMode,
        JsonObject Filters,
        JsonObject Parameters,
        List<string> Columns,
        char Delimiter,
        JsonObject DocumentOptions,
        JsonObject XlsxOptions);

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/reports/preview/{reportId}", (HttpContext http, string reportId, CancellationToken ct) =>
            ExecuteAsync(http, reportId, preview: true, ct));
        api.MapPost("/reports/run/{reportId}", (HttpContext http, string reportId, CancellationToken ct) =>
            ExecuteAsync(http, reportId, preview: false, ct));
    }

    private static async Task<IResult> ExecuteAsync(HttpContext http, string reportId, bool preview, CancellationToken ct)
    {
        var services = http.RequestServices;
        var snapshots = services.GetRequiredService<SnapshotService>();
        var settingsStore = services.GetRequiredService<V1Settings>();
        var eval = await V1Reports.EvaluateAvailabilityAsync(http, snapshots, settingsStore, ct);
        var def = eval.Reports.FirstOrDefault(r => r.Id == reportId);
        if (def is null) return Results.Json(new { detail = "Unknown or disabled report." }, statusCode: 404);
        if (eval.Reasons[reportId] is { } blocked) return Results.Json(new { detail = blocked }, statusCode: AccountStore.Permissions["export"].Contains(Actors.Current(http).Role) ? 409 : 403);

        var (body, invalid) = await V1Validation.ReadBody(http, ct);
        if (invalid is not null) return invalid;
        var (req, parseError) = ParseRequest(body!, def, preview);
        if (parseError is not null) return parseError;

        // Validate fixed review period explicitly — never silently substitute current evidence.
        if (req!.Context != "current")
        {
            if (!def.Contexts.Contains("period")) return Bad("This report supports current data only.");
            var ds = def.Datasets.FirstOrDefault(d => d.Id == req.Dataset);
            if (ds?.Contexts is not null && !ds.Contexts.Contains("period"))
                return Bad($"Dataset '{ds.Label}' supports current evidence only.");
            var periodsDoc = await services.GetRequiredService<SodPeriodStore>().ReadAsync(ct);
            var exists = (periodsDoc["items"] as JsonArray)?.Any(p => p?["deleted_at"] is null && (string?)p?["id"] == req.Context) == true;
            if (!exists) return Results.Json(new { detail = "The selected review period no longer exists. Choose a valid review period; current evidence is not substituted." }, statusCode: 404);
        }

        try
        {
            return reportId switch
            {
                "formal_access_review" => await RunFormalAccessReviewAsync(http, req, preview, ct),
                "access_remediation" => await RunAccessRemediationAsync(http, def, req, preview, ct),
                "user_access_profile" => await RunUserAccessProfileAsync(http, def, req, preview, ct),
                "release_access" => await RunReleaseAccessAsync(http, def, req, preview, ct),
                "sod_matrix" => await RunSodMatrixAsync(http, req, preview, ct),
                "sod_analysis" => await RunSodAnalysisAsync(http, def, req, preview, ct),
                "sod_risk_summary" => await RunSodRiskSummaryAsync(http, req, preview, ct),
                _ => Bad("Unsupported report."),
            };
        }
        catch (SodReports.ReportException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
        catch (ReportRenderException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
        catch (SodDecisionException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
    }

    private static (ReportRequest? Value, IResult? Error) ParseRequest(JsonObject body, V1Reports.CatalogEntry def, bool preview)
    {
        var dataset = ((string?)body["dataset"] ?? def.DefaultDataset).Trim();
        if (!def.HasDataset(dataset)) return (null, Bad("Select a supported dataset for this report."));
        var dsSpec = def.Datasets.FirstOrDefault(d => d.Id == dataset);
        var allowedFormats = dsSpec?.Formats ?? def.Formats;
        var format = ((string?)body["format"] ?? allowedFormats.FirstOrDefault() ?? "csv").Trim().ToLowerInvariant();
        if (!preview && !allowedFormats.Contains(format))
            return (null, Bad($"Format '{format.ToUpperInvariant()}' is not supported for {def.Title}."));

        var contextMode = ((string?)body["context_mode"] ?? "dynamic").Trim().ToLowerInvariant();
        if (contextMode is not ("dynamic" or "fixed")) return (null, Bad("context_mode must be dynamic or fixed."));
        var context = ((string?)body["context"] ?? (def.Contexts.Contains("current") ? "current" : "")).Trim();
        if (contextMode == "fixed" && (context.Length == 0 || context == "current"))
            return (null, Bad("Choose an existing review period for a fixed-period configuration."));
        if (context.Length == 0 && def.Contexts.Contains("current")) context = "current";

        var delimiterText = ((string?)body["delimiter"] ?? "").Trim().ToLowerInvariant();
        var delimiter = delimiterText switch { "" or "semicolon" => ';', "comma" => ',', _ => '\0' };
        if (delimiter == '\0') return (null, Bad("Choose the semicolon or comma delimiter."));

        var columns = new List<string>();
        if (body["columns"] is JsonArray arr)
            foreach (var c in arr)
                if ((string?)c is { Length: > 0 } k) columns.Add(k);

        return (new ReportRequest(
            dataset, format, context, contextMode,
            body["filters"] as JsonObject ?? new JsonObject(),
            body["parameters"] as JsonObject ?? new JsonObject(),
            columns, delimiter,
            body["document_options"] as JsonObject ?? new JsonObject(),
            body["xlsx_options"] as JsonObject ?? new JsonObject()), null);
    }

    // ---- 1. Formal Access Review (PDF, DOCX)

    private static async Task<IResult> RunFormalAccessReviewAsync(HttpContext http, ReportRequest req, bool preview, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Context) || req.Context == "current")
            return Bad("Select a review period for Formal Access Review.");
        var (options, errors) = SodReports.ParseOptions(req.DocumentOptions);
        if (options is null) return Results.Json(new { detail = errors }, statusCode: 422);
        var model = await SodReports.BuildModelAsync(http.RequestServices, req.Context, options, ct, Actors.Current(http));
        if (preview)
        {
            var sections = (model["sections"] as JsonArray ?? []).Select(s => new
            {
                key = (string?)s?["key"] ?? "",
                title = (string?)s?["title"] ?? "",
                rows = (s?["tables"] as JsonArray ?? []).Sum(t => Math.Max(0, (t?.AsArray().Count ?? 0) - 1)),
            }).ToList();
            var execMetrics = (model["sections"] as JsonArray ?? [])
                .FirstOrDefault(s => (string?)s?["key"] == "executive")?["tables"]?[0] as JsonArray;
            int MetricInt(string measure)
            {
                var row = execMetrics?.Skip(1).FirstOrDefault(r => (string?)r?[0] == measure);
                return int.TryParse((string?)row?[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) ? parsed : 0;
            }
            var summary = new Dictionary<string, int>
            {
                ["users_with_conflicts"] = MetricInt("Users with detected potential conflicts"),
                ["total_risk_findings"] = MetricInt("Detected potential conflicts"),
            };
            if (execMetrics?.Skip(1).Any(r => (string?)r?[0] == "Activities in review scope") == true)
                summary["total_activity_findings"] = MetricInt("Activities in review scope");
            return Results.Ok(new
            {
                total_rows = sections.Sum(s => s.rows),
                sections,
                summary,
                status = (string?)model["status"] ?? "",
                status_statement = (string?)model["status_statement"] ?? "",
                snapshot_checksum = (string?)model["snapshot_checksum"] ?? "",
                model_checksum = (string?)model["model_checksum"] ?? "",
                limitation = (string?)model["limitation"] ?? "",
                scope_note = $"Review period {model["period"]?["name"]} ({model["period"]?["state"]}).",
            });
        }
        var payload = SodReports.Render(http.RequestServices, model, req.Format);
        var date = (string?)model["report_date"] ?? TodayIso();
        return DocumentDownload(http, payload, req.Format, $"authlens-formal-access-review-{req.Context}-{date}.{req.Format}");
    }

    // ---- 2. Access Remediation (CSV, XLSX, PDF, DOCX)

    private static async Task<IResult> RunAccessRemediationAsync(HttpContext http, V1Reports.CatalogEntry def, ReportRequest req, bool preview, CancellationToken ct)
    {
        var services = http.RequestServices;
        var today = V1Access.Today();
        var dsCols = def.ColumnsFor(req.Dataset)!;
        var (selectedCols, colErr) = ResolveColumns(req.Columns, dsCols);
        if (colErr is not null) return colErr;

        if (req.Dataset == "role_removal_list")
        {
            // Safeguards matching V1ReviewExport: exact SAP user + role deduplication, every visible assignment must be "Removal required",
            // mixed decisions excluded & counted, investigation/activity/risk decisions never become role removals.
            var frozen = req.Context != "current";
            HashSet<string> currentOnly = ["role_description", "employee", "functional_group", "department", "manager"];
            if (frozen)
            {
                if (req.Columns.Count == 0) selectedCols = [.. selectedCols.Where(i => !currentOnly.Contains(dsCols[i].Key))];
                else if (selectedCols.Select(i => dsCols[i].Key).FirstOrDefault(currentOnly.Contains) is { } badCol)
                    return Bad($"{badCol} needs current data; frozen review-period evidence does not contain it and current data is never substituted.");
            }
            var actor = Actors.Current(http);
            var q = await BuildSodQueryAsync(services, req.Context, req.Filters, reviewPopulation: true, ct, actor);
            var scope = await SodScope.ScopedAsync(services, q, ct, actor);
            Func<string, string> employee = _ => "", functional = _ => "", department = _ => "", manager = _ => "", description = _ => "";
            if (!frozen && selectedCols.Any(i => currentOnly.Contains(dsCols[i].Key)))
            {
                var snapshot = UserAccessScope.ScopeSnapshot(actor, await services.GetRequiredService<SnapshotService>().GetAsync(ct));
                var settings = await services.GetRequiredService<V1Settings>().GetAsync(ct);
                var byKey = snapshot.Users.Users.Values.GroupBy(u => SubjectSelection.Key(u.Username)).ToDictionary(g => g.Key, g => g.First(), Ordinal);
                var directory = V1Employees.Available(snapshot, settings);
                var owners = directory is not null ? EmployeeDirectory.SapEmailOwners(snapshot.Users.Users.Values) : null;
                Dictionary<string, object?>? Matched(string user) =>
                    directory is not null && byKey.TryGetValue(SubjectSelection.Key(user), out var sap) && directory.MatchSapIdentity(sap, owners!) is ("matched", { } e) ? e : null;
                employee = user => byKey.TryGetValue(SubjectSelection.Key(user), out var sap) ? string.Join("; ", sap.Names.Select(n => $"{n.First} {n.Last}".Trim()).Where(n => n.Length > 0).Distinct(Ordinal)) : "";
                department = user => Matched(user) is { } e && e.TryGetValue("department", out var v) ? v?.ToString() ?? "" : "";
                manager = user => Matched(user)?["manager"] is Dictionary<string, object?> m ? (string?)m["name"] ?? (string?)m["email"] ?? "" : "";
                if (selectedCols.Any(i => dsCols[i].Key == "functional_group"))
                {
                    var fgData = await services.GetRequiredService<FunctionalGroupStore>().ReadAsync(ct);
                    var classes = FunctionalGroupStore.ClassificationMap(fgData);
                    var labels = FunctionalGroupStore.ListGroups(fgData).ToDictionary(g => (string)g["id"]!, g => (string)g["name"]!, Ordinal);
                    functional = user => string.Join("; ", V1FunctionalGroups.GroupKeys(classes, user).Where(k => k != "unassigned").Select(k => labels.GetValueOrDefault(k, k)));
                }
                description = role => snapshot.Catalogue.Roles.TryGetValue(role, out var r) || snapshot.Catalogue.Roles.TryGetValue(RoleNames.Normalize(role), out r) ? r.Text ?? "" : "";
            }

            var rows = new List<string?[]>();
            var ambiguous = 0;
            foreach (var (user, entry) in scope.View.OrderBy(p => SodViews.Fold(p.Key), Ordinal))
                foreach (var byRole in SodViews.Shown(entry).GroupBy(a => a.Role, Ordinal).OrderBy(g => g.Key, Ordinal))
                {
                    var states = byRole.Select(a => (Assignment: a, State: scope.State.Items["assignment"][a.Id])).ToList();
                    var removal = states.Count(s => s.State.Lifecycle == "Removal required");
                    if (removal == 0) continue;
                    if (removal < states.Count) { ambiguous++; continue; }
                    var events = states.Select(s => s.State.Event).OfType<SodDecisionEvent>().OrderBy(e => e.Timestamp, Ordinal).ToList();
                    rows.Add([
                        user, byRole.Key, description(byRole.Key), employee(user),
                        string.Join("; ", states.Select(s => s.Assignment.UserGroup).Where(g => g.Length > 0).Distinct(Ordinal).Order(Ordinal)),
                        functional(user), department(user), manager(user),
                        "Removal required",
                        string.Join(" | ", events.Select(e => e.Justification).Where(j => j.Length > 0).Distinct(Ordinal)),
                        string.Join("; ", events.Select(e => e.Reviewer).Where(r => r.Length > 0).Distinct(Ordinal)),
                        events.LastOrDefault()?.Timestamp ?? "",
                    ]);
                }

            var scopeRiskFindings = scope.View.Values.Sum(e => e.Findings.Count);
            var scopeActivityFindings = scope.View.Values.Sum(e => e.Activities.Count);
            var extra = new Dictionary<string, object?>
            {
                ["ambiguous_excluded"] = ambiguous,
                ["summary"] = new Dictionary<string, int>
                {
                    ["eligible_role_removals"] = rows.Count,
                    ["total_risk_findings"] = scopeRiskFindings,
                    ["total_activity_findings"] = scopeActivityFindings,
                },
                ["scope_note"] = $"Operational SAP role removal list ({(frozen ? "frozen period" : "current evidence")}). Deduplicated exact user-role pairs; {ambiguous} mixed-decision role pair(s) excluded. Scope context: {scopeRiskFindings} risk finding(s), {scopeActivityFindings} activity finding(s).",
            };
            if (preview) return PreviewJson(dsCols, selectedCols, rows, extra);
            var fileBase = $"authlens-role-removal-list-{TodayIso()}";
            if (req.Format == "csv") return CsvDownload(http, $"{fileBase}.csv", dsCols, selectedCols, rows, req.Delimiter);
            if (req.Format == "xlsx")
            {
                var scopeSheet = XlsxReportRenderer.BuildMetadataSheet("Access Remediation — Operational SAP Role Removal List", [
                    ("Dataset", "Operational SAP role removal list"),
                    ("Context", frozen ? $"Frozen period ({req.Context})" : "Current evidence"),
                    ("Generated", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture)),
                    ("Eligible removals", rows.Count.ToString(CultureInfo.InvariantCulture)),
                    ("Excluded (mixed decisions)", ambiguous.ToString(CultureInfo.InvariantCulture)),
                    ("Total Risk Findings (in scope)", scopeRiskFindings.ToString(CultureInfo.InvariantCulture)),
                    ("Total Activity Findings (in scope)", scopeActivityFindings.ToString(CultureInfo.InvariantCulture)),
                    ("Safeguard", "Includes only exact user-role combinations where every visible assignment is decided Removal required. Recommendations are not proof of removal in SAP."),
                ]);
                var dataSheet = BuildTabularSheet("Role Removal List", dsCols, selectedCols, rows, freezeCols: Math.Min(2, selectedCols.Length));
                return XlsxDownload(http, $"{fileBase}.xlsx", XlsxReportRenderer.Render("Access Remediation — Role Removal List", [scopeSheet, dataSheet], Actors.Name(http)), rows.Count);
            }
            var doc = await BuildGenericDocumentModelAsync(services,
                Title(req.DocumentOptions, "Access Remediation - Operational SAP Role Removal List"),
                PreparedBy(req.DocumentOptions, http),
                DocVersion(req.DocumentOptions),
                ReportDate(req.DocumentOptions, today),
                req.Context, frozen ? "Frozen review period" : "Current evidence",
                "Recommendations are access-review decisions, not proof that the assignment has been removed in SAP. Mixed-decision user-role combinations are excluded.",
                [
                    ("Scope and Safeguards", [
                        $"Context: {(frozen ? $"Review period {req.Context}" : "Current live evidence")}.",
                        $"Eligible deduplicated user-role removals: {rows.Count}. Excluded mixed-decision user-role combinations: {ambiguous}.",
                        $"Detected conflict scope: {scopeRiskFindings} distinct risk finding(s) (user, risk) and {scopeActivityFindings} distinct activity finding(s) (user, activity).",
                    ], []),
                    ("Operational Role Removals", rows.Count == 0 ? ["No role assignments meet the unambiguous removal eligibility rule in this scope."] : [],
                        rows.Count == 0 ? [] : [BuildDocTable(dsCols, selectedCols, rows)]),
                ], ct);
            return DocumentDownload(http, SodReports.Render(services, doc, req.Format), req.Format, $"{fileBase}.{req.Format}");
        }

        // Dataset: remediation_recommendations
        var remOptsNode = req.DocumentOptions.DeepClone().AsObject();
        if (req.Parameters["recommended"] is JsonArray recArr && recArr.Count > 0) remOptsNode["recommended"] = recArr.DeepClone();
        var (remOpts, remErrors) = SodReports.ParseRemediationOptions(remOptsNode);
        if (remOpts is null) return Results.Json(new { detail = remErrors }, statusCode: 422);
        var popFilters = PickOrgFilters(req.Filters);
        var model = await SodReports.BuildRemediationAsync(services, req.Context, remOpts, ct, popFilters.Count > 0 ? popFilters : null, Actors.Current(http));
        var rawRows = (model["rows"] as JsonArray ?? []).Select(r => r!.AsObject()).ToList();
        var tableRows = rawRows.Select(r => new string?[]
        {
            (string?)r["user"], (string?)r["user_group"], (string?)r["role"], (string?)r["recommended"],
            (string?)r["activity"], JoinArr(r["risks"]), (string?)r["activity_decision"], (string?)r["assignment_decision"],
            JoinArr(r["risk_acceptance"]), (string?)r["owner"], (string?)r["due_date"], (string?)r["action_status"],
            (string?)r["verification"], (string?)r["controls"], (string?)r["reason"],
        }).ToList();

        var distinctRemRiskFindings = rawRows
            .SelectMany(r => (r["risks"] as JsonArray ?? []).Select(rk => ((string?)r["user"] ?? "", (string?)rk ?? "")))
            .Where(pair => pair.Item1.Length > 0 && pair.Item2.Length > 0)
            .Distinct()
            .Count();
        var distinctRemActivityFindings = rawRows
            .Select(r => ((string?)r["user"] ?? "", (string?)r["activity"] ?? ""))
            .Where(pair => pair.Item1.Length > 0 && pair.Item2.Length > 0)
            .Distinct()
            .Count();

        if (preview)
            return PreviewJson(dsCols, selectedCols, tableRows, new()
            {
                ["model_checksum"] = (string?)model["model_checksum"] ?? "",
                ["summary"] = new Dictionary<string, int>
                {
                    ["remediation_rows"] = tableRows.Count,
                    ["total_risk_findings"] = distinctRemRiskFindings,
                    ["total_activity_findings"] = distinctRemActivityFindings,
                },
                ["scope_note"] = $"Remediation recommendations ({(req.Context == "current" ? "current evidence" : $"period {req.Context}")}). {distinctRemRiskFindings} distinct risk finding(s), {distinctRemActivityFindings} distinct activity finding(s). Distinguishes recommendations, recorded actions and SAP-verified removals.",
            });

        var baseName = $"authlens-access-remediation-{req.Context}-{TodayIso()}";
        if (req.Format == "csv") return CsvDownload(http, $"{baseName}.csv", dsCols, selectedCols, tableRows, req.Delimiter);
        if (req.Format == "xlsx")
        {
            var scopeSheet = XlsxReportRenderer.BuildMetadataSheet(remOpts.Title, [
                ("Dataset", "Access removal recommendations & status"),
                ("Context", req.Context == "current" ? "Current evidence" : req.Context),
                ("Prepared by", remOpts.PreparedBy),
                ("Report date", remOpts.ReportDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)),
                ("Remediation rows", tableRows.Count.ToString(CultureInfo.InvariantCulture)),
                ("Total Risk Findings", distinctRemRiskFindings.ToString(CultureInfo.InvariantCulture)),
                ("Total Activity Findings", distinctRemActivityFindings.ToString(CultureInfo.InvariantCulture)),
                ("Note", "Recommendations and manually completed actions are not proof of removal; verification reflects newer imported SAP evidence."),
            ]);
            var dataSheet = BuildTabularSheet("Remediation", dsCols, selectedCols, tableRows, freezeCols: 1);
            return XlsxDownload(http, $"{baseName}.xlsx", XlsxReportRenderer.Render(remOpts.Title, [scopeSheet, dataSheet], Actors.Name(http)), tableRows.Count);
        }
        return DocumentDownload(http, SodReports.Render(services, model, req.Format), req.Format, $"{baseName}.{req.Format}");
    }

    // ---- 3. User Access Profile (CSV, XLSX, PDF, DOCX)

    private static async Task<IResult> RunUserAccessProfileAsync(HttpContext http, V1Reports.CatalogEntry def, ReportRequest req, bool preview, CancellationToken ct)
    {
        var services = http.RequestServices;
        var actor = Actors.Current(http);
        var snapshots = services.GetRequiredService<SnapshotService>();
        var snapshot = UserAccessScope.ScopeSnapshot(actor, await snapshots.GetAsync(ct));
        if (snapshot.Ids.Users is null) return Results.Json(new { detail = "No validated User Access dataset is loaded." }, statusCode: 409);
        var settings = await services.GetRequiredService<V1Settings>().GetAsync(ct);
        var today = V1Access.Today();

        var q = BuildQueryCollection(req.Filters, req.Parameters);
        var status = q["status"].FirstOrDefault() ?? "active";
        if (!V1Access.Validities.Contains(status)) return Bad("Unsupported assignment validity filter.");
        var showExpired = status is "all" or "expired";
        var exportScope = (string?)req.Parameters["export_scope"] ?? q["export_scope"].FirstOrDefault() ?? "matching";
        if (exportScope is not ("matching" or "all_assignments")) return Bad("export_scope must be matching or all_assignments.");

        var search = q["search"].FirstOrDefault() ?? "";
        var groups = q["groups"].OfType<string>().Where(v => v.Length > 0).ToList();
        var roles = q["roles"].OfType<string>().Where(v => v.Length > 0).ToList();
        var roleText = q["role"].FirstOrDefault() ?? "";
        var tcodes = q["tcodes"].OfType<string>().Where(v => v.Length > 0).ToList();
        var tcodeText = q["tcode"].FirstOrDefault() ?? "";
        var sites = q["sites"].OfType<string>().Where(v => v.Length > 0).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var departments = q["departments"].OfType<string>().Where(v => v.Length > 0).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var lookupQuery = new UserLookupQuery(search, "", groups, roleText, roles, tcodeText, tcodes, "and", false, null, "any", status, showExpired, "username", false);
        var directory = V1Employees.Available(snapshot, settings);
        var owners = directory is not null ? EmployeeDirectory.SapEmailOwners(snapshot.Users.Users.Values) : null;
        var fgData = await services.GetRequiredService<FunctionalGroupStore>().ReadAsync(ct);
        var fgClasses = FunctionalGroupStore.ClassificationMap(fgData);
        var fgLabels = FunctionalGroupStore.ListGroups(fgData).ToDictionary(g => (string)g["id"]!, g => (string)g["name"]!, Ordinal);
        var (subjectNames, selErr) = await SubjectSelection.ResolveAsync(services, q, ct, actor: actor);
        if (selErr is not null) return selErr;

        Dictionary<string, object?>? MatchDir(SapUser sap) =>
            directory is not null && directory.MatchSapIdentity(sap, owners!) is ("matched", { } e) ? e : null;

        var (found, evidence) = UserLookup.FindWithEvidence(snapshot.Users, snapshot.Catalogue.Roles.Count > 0, lookupQuery, today, key =>
        {
            if (snapshot.Users.Users.TryGetValue(key, out var sap) && MatchDir(sap) is { } e)
                return (((string?)e["title"] ?? "").Trim(), ((string?)e["department"] ?? "").Trim());
            return ("", "");
        });

        var users = found.Where(u =>
        {
            if (subjectNames is not null && !subjectNames.Contains(u.UserKey)) return false;
            if (!snapshot.Users.Users.TryGetValue(u.UserKey, out var sap)) return false;
            var dir = MatchDir(sap);
            if (departments.Count > 0)
            {
                var dept = ((string?)dir?.GetValueOrDefault("department") ?? "").Trim();
                if (!departments.Contains(dept)) return false;
            }
            if (sites.Count > 0)
            {
                var site = ((string?)dir?.GetValueOrDefault("site") ?? "").Trim();
                if (!sites.Contains(site)) return false;
            }
            return true;
        }).ToList();

        // Build exact role assignment scope (matching vs all_assignments)
        var roleFilterActive = !string.IsNullOrWhiteSpace(roleText) || roles.Count > 0 || !string.IsNullOrWhiteSpace(tcodeText) || tcodes.Count > 0;
        HashSet<int>? matchingRoleScope = null;
        if (exportScope == "matching" && roleFilterActive)
        {
            var matchedRoles = new HashSet<int>();
            foreach (var u in users)
                if (evidence.TryGetValue(u.UserKey, out var hits))
                    foreach (var hit in hits) matchedRoles.Add(hit.Id);
            matchingRoleScope = matchedRoles;
        }

        static string LocalDate(string? value) => SapDates.Parse(value) is { } d ? $"{d.Day:00}.{d.Month:00}.{d.Year:0000}" : "";
        var profileRows = new List<string?[]>();
        var assignmentRows = new List<string?[]>();
        var tcodeRows = new List<string?[]>();

        foreach (var u in users)
        {
            var sap = snapshot.Users.Users[u.UserKey];
            var dir = MatchDir(sap);
            var fullName = $"{u.FirstName} {u.LastName}".Trim();
            var dept = ((string?)dir?.GetValueOrDefault("department") ?? "").Trim();
            var title = ((string?)dir?.GetValueOrDefault("title") ?? "").Trim();
            var site = ((string?)dir?.GetValueOrDefault("site") ?? "").Trim();
            var mgr = dir?.GetValueOrDefault("manager") is Dictionary<string, object?> m ? (string?)m.GetValueOrDefault("name") ?? (string?)m.GetValueOrDefault("email") ?? "" : "";
            var adStatus = ((string?)dir?.GetValueOrDefault("status") ?? "").Trim();
            var fgs = string.Join("; ", V1FunctionalGroups.GroupKeys(fgClasses, u.Username).Where(k => k != "unassigned").Select(k => fgLabels.GetValueOrDefault(k, k)));

            var userAssignments = sap.Assignments
                .Where(a => a.Scope != "other" && UserLookup.Relevant(a, status, showExpired, today))
                .Where(a => matchingRoleScope is null || matchingRoleScope.Contains(a.Id))
                .OrderBy(a => RoleNames.Normalize(a.RoleName), Ordinal).ThenBy(a => a.ValidFrom ?? "", Ordinal)
                .ToList();

            var activeCount = sap.Assignments.Count(a => a.Scope is "business" or "release" && SapDates.IntervalStatus(a.ValidFrom, a.ValidTo, today) == "active");
            profileRows.Add([
                u.Username, fullName, u.Email, string.Join("; ", u.Groups), u.AccountStatus, u.LockStatus,
                dept, title, site, mgr, fgs, adStatus, activeCount.ToString(CultureInfo.InvariantCulture),
            ]);

            var seenTcodes = new HashSet<(string Role, string Single, string Tcode)>();
            foreach (var a in userAssignments)
            {
                var interval = SapDates.IntervalStatus(a.ValidFrom, a.ValidTo, today);
                var statusLabel = char.ToUpperInvariant(interval[0]) + interval[1..];
                var matched = evidence.TryGetValue(u.UserKey, out var hit) && hit.Any(e => e.Id == a.Id);
                assignmentRows.Add([
                    a.Username, u.FirstName, u.LastName, u.Email, a.UserGroup, a.RoleName,
                    LocalDate(a.ValidFrom), LocalDate(a.ValidTo), statusLabel,
                    a.Release?.DocumentType, a.Release?.ReleaseGroup, a.Release?.ReleaseStrategy, matched ? "Yes" : "No",
                ]);

                if (a.Resolved)
                {
                    foreach (var catKey in a.CatalogueRoles)
                    {
                        if (!snapshot.Catalogue.Roles.TryGetValue(catKey, out var catRole)) continue;
                        foreach (var sr in catRole.SingleRoles)
                        {
                            foreach (var tc in sr.Tcodes)
                            {
                                if (!seenTcodes.Add((a.RoleName, sr.ChildAgr, tc.Code))) continue;
                                tcodeRows.Add([a.Username, a.UserGroup, a.RoleName, sr.ChildAgr, tc.Code, tc.Text, statusLabel, LocalDate(a.ValidFrom), LocalDate(a.ValidTo)]);
                            }
                        }
                    }
                }
            }
        }

        var dsCols = def.ColumnsFor(req.Dataset)!;
        var (selectedCols, colErr) = ResolveColumns(req.Columns, dsCols);
        if (colErr is not null) return colErr;
        var activeRows = req.Dataset switch
        {
            "role_assignments" => assignmentRows,
            "transaction_mappings" => tcodeRows,
            _ => profileRows,
        };
        var scopeLabel = exportScope == "matching" ? "Matching role assignments" : "All assignments for matching users";
        if (preview)
            return PreviewJson(dsCols, selectedCols, activeRows, new()
            {
                ["users_count"] = profileRows.Count,
                ["assignments_count"] = assignmentRows.Count,
                ["transactions_count"] = tcodeRows.Count,
                ["export_scope"] = exportScope,
                ["scope_note"] = $"{profileRows.Count} user(s), {assignmentRows.Count} assignment(s), {tcodeRows.Count} role-derived transaction mapping(s) · Scope: {scopeLabel}. {AccessLimitation}",
            });

        var fileBase = $"authlens-user-access-profile-{TodayIso()}";
        if (req.Format == "csv")
            return CsvDownload(http, $"{fileBase}.csv", dsCols, selectedCols, activeRows, req.Delimiter);

        if (req.Format == "xlsx")
        {
            var sheets = new List<XlsxSheet>
            {
                XlsxReportRenderer.BuildMetadataSheet("User Access Profile", [
                    ("Dataset", req.Dataset),
                    ("Assignment scope", scopeLabel),
                    ("Assignment validity", status),
                    ("Matched users", profileRows.Count.ToString(CultureInfo.InvariantCulture)),
                    ("Role assignments", assignmentRows.Count.ToString(CultureInfo.InvariantCulture)),
                    ("Transaction mappings", tcodeRows.Count.ToString(CultureInfo.InvariantCulture)),
                    ("Generated", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture)),
                    ("Limitation", AccessLimitation),
                ]),
            };
            if (req.Dataset == "profile_full")
            {
                sheets.Add(BuildTabularSheet("User Profiles", V1Reports.UserProfileColumns, selectedCols, profileRows, freezeCols: 1, numericKeys: ["active_roles"]));
                sheets.Add(BuildTabularSheet("Role Assignments", V1Reports.AssignmentColumns, [.. Enumerable.Range(0, V1Reports.AssignmentColumns.Length)], assignmentRows, freezeCols: 1));
                sheets.Add(BuildTabularSheet("Transaction Mappings", V1Reports.TransactionMappingColumns, [.. Enumerable.Range(0, V1Reports.TransactionMappingColumns.Length)], tcodeRows, freezeCols: 1));
            }
            else
            {
                var sheetName = req.Dataset == "role_assignments" ? "Role Assignments" : "Transaction Mappings";
                sheets.Add(BuildTabularSheet(sheetName, dsCols, selectedCols, activeRows, freezeCols: 1));
            }
            return XlsxDownload(http, $"{fileBase}.xlsx", XlsxReportRenderer.Render("User Access Profile", sheets, Actors.Name(http)), activeRows.Count);
        }

        // PDF & editable DOCX via shared canonical document renderer
        var docSections = new List<(string Title, List<string> Paragraphs, List<List<List<string>>> Tables)>
        {
            ("Scope and Population", [
                $"Assignment scope: {scopeLabel}. Assignment validity: {status}.",
                $"Matched SAP users: {profileRows.Count}. Role assignments included: {assignmentRows.Count}. Role-derived transaction mappings: {tcodeRows.Count}.",
                AccessLimitation,
            ], []),
        };
        if (req.Dataset == "profile_full")
        {
            docSections.Add(("User Profiles", profileRows.Count == 0 ? ["No SAP users matched the selected filters."] : [], profileRows.Count == 0 ? [] : [BuildDocTable(V1Reports.UserProfileColumns, selectedCols, profileRows)]));
            docSections.Add(("Role Assignments", assignmentRows.Count == 0 ? ["No role assignments matched the selected scope."] : [], assignmentRows.Count == 0 ? [] : [BuildDocTable(V1Reports.AssignmentColumns, [0, 4, 5, 6, 7, 8], assignmentRows)]));
            docSections.Add(("Role-Derived Transaction Mappings", tcodeRows.Count == 0 ? ["No catalogue transaction mappings are available for the selected assignments."] : [AccessLimitation],
                tcodeRows.Count == 0 ? [] : [BuildDocTable(V1Reports.TransactionMappingColumns, [0, 2, 3, 4, 5], tcodeRows.Take(500).ToList())]));
        }
        else
        {
            var heading = req.Dataset == "role_assignments" ? "Role Assignments" : "Role-Derived Transaction Mappings";
            docSections.Add((heading, activeRows.Count == 0 ? ["No records matched the selected filters."] : [], activeRows.Count == 0 ? [] : [BuildDocTable(dsCols, selectedCols, activeRows)]));
        }

        var docModel = await BuildGenericDocumentModelAsync(services,
            Title(req.DocumentOptions, "User Access Profile"),
            PreparedBy(req.DocumentOptions, http),
            DocVersion(req.DocumentOptions),
            ReportDate(req.DocumentOptions, today),
            "current", "Current SAP evidence", AccessLimitation, docSections, ct);
        return DocumentDownload(http, SodReports.Render(services, docModel, req.Format), req.Format, $"{fileBase}.{req.Format}");
    }

    // ---- 4. Release Access (CSV, XLSX)

    private static async Task<IResult> RunReleaseAccessAsync(HttpContext http, V1Reports.CatalogEntry def, ReportRequest req, bool preview, CancellationToken ct)
    {
        var dsCols = def.ColumnsFor(req.Dataset)!;
        var (selectedCols, colErr) = ResolveColumns(req.Columns, dsCols);
        if (colErr is not null) return colErr;

        // Pass filters cleanly through HttpContext query semantics into V1ReleaseRoles.BuildReportRowsAsync
        var q = BuildQueryCollection(req.Filters, req.Parameters);
        var original = http.Request.Query;
        http.Request.Query = q;
        List<string?[]>? rows;
        IResult? err;
        try { (rows, err) = await V1ReleaseRoles.BuildReportRowsAsync(http, q, req.Dataset, ct); }
        finally { http.Request.Query = original; }
        if (err is not null) return err;

        if (preview)
            return PreviewJson(dsCols, selectedCols, rows!, new()
            {
                ["scope_note"] = req.Dataset == "release_roles" ? "Distinct PR/PO release roles matching the selected filters." : "User-to-release-role assignments matching the selected filters.",
            });

        var fileBase = req.Dataset == "release_roles" ? $"authlens-release-roles-{TodayIso()}" : $"authlens-release-assignments-{TodayIso()}";
        if (req.Format == "csv") return CsvDownload(http, $"{fileBase}.csv", dsCols, selectedCols, rows!, req.Delimiter);

        var scopeSheet = XlsxReportRenderer.BuildMetadataSheet("Release Access", [
            ("Dataset", req.Dataset == "release_roles" ? "Distinct release roles" : "User-role assignments"),
            ("Context", "Current evidence"),
            ("Rows", rows!.Count.ToString(CultureInfo.InvariantCulture)),
            ("Generated", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture)),
        ]);
        var dataSheet = BuildTabularSheet(req.Dataset == "release_roles" ? "Release Roles" : "Release Assignments", dsCols, selectedCols, rows, freezeCols: 1);
        return XlsxDownload(http, $"{fileBase}.xlsx", XlsxReportRenderer.Render("Release Access", [scopeSheet, dataSheet], Actors.Name(http)), rows.Count);
    }

    // ---- 5. SoD Matrix (CSV, XLSX) — Risk Matrix, Activity Matrix, SAP User Group Heatmap (with SOD-01 distinct counters)

    private static async Task<IResult> RunSodMatrixAsync(HttpContext http, ReportRequest req, bool preview, CancellationToken ct)
    {
        var services = http.RequestServices;
        var actor = Actors.Current(http);
        var q = await BuildSodQueryAsync(services, req.Context, req.Filters, reviewPopulation: false, ct, actor);
        var scope = await SodScope.ScopedAsync(services, q, ct, actor);

        if (req.Dataset == "group_heatmap")
        {
            var mode = ((string?)req.Parameters["heatmap_mode"] ?? "risk").Trim().ToLowerInvariant();
            if (mode is not ("risk" or "activity")) return Bad("heatmap_mode must be risk or activity.");
            var rawMatrix = mode == "risk" ? SodViews.RiskMatrix(scope.View, scope.State) : SodViews.ActivityMatrix(scope.View, scope.State);
            var grouped = SodViews.AggregateByGroupWithSummary(rawMatrix, scope.View);
            var dynamicCols = (grouped["columns"] as JsonArray ?? []).Select(c => (
                Id: (string)(c![mode == "risk" ? "risk_id" : "activity"]!),
                Users: (int)c["users"]!
            )).OrderByDescending(c => c.Users).ThenBy(c => c.Id, Ordinal).ToList();
            var groupRows = (grouped["rows"] as JsonArray ?? []).Select(r => r!.AsObject()).ToList();
            var totals = grouped["totals"]!.AsObject();
            var totalUsers = (int)(totals["users"] ?? 0);
            var totalRisks = (int)(totals["risks"] ?? 0);
            var totalActivities = (int)(totals["activities"] ?? 0);
            var totalFindings = (int)(totals["findings"] ?? 0);
            var totalRiskFindings = (int)(totals["user_risk"] ?? 0);
            var totalActivityFindings = (int)(totals["user_activity"] ?? 0);

            var isRiskMode = mode == "risk";
            var modeHeader = isRiskMode ? "Risks" : "Activities";
            var modeTotal = isRiskMode ? totalRisks : totalActivities;

            var headers = new List<string> { "SAP user group", "Users", modeHeader, "Findings" };
            headers.AddRange(dynamicCols.Select(c => c.Id));
            var maxCell = Math.Max(1, groupRows.SelectMany(r => r["cells"]!.AsObject().Select(c => (int)(c.Value!["users"] ?? 0))).DefaultIfEmpty(1).Max());

            var csvCols = headers.Select((h, i) => new CsvColumn(i < 4 ? h.ToLowerInvariant().Replace(' ', '_') : h, h)).ToList();
            var selected = Enumerable.Range(0, csvCols.Count).ToArray();
            var stringRows = groupRows.Select(r =>
            {
                var cells = r["cells"]!.AsObject();
                var arr = new string?[headers.Count];
                arr[0] = (string?)r["user"];
                arr[1] = ((int)(r["users"] ?? 0)).ToString(CultureInfo.InvariantCulture);
                arr[2] = ((int)(r[isRiskMode ? "risks" : "activities"] ?? 0)).ToString(CultureInfo.InvariantCulture);
                arr[3] = ((int)(r["findings"] ?? 0)).ToString(CultureInfo.InvariantCulture);
                for (var i = 0; i < dynamicCols.Count; i++)
                    arr[4 + i] = cells.TryGetPropertyValue(dynamicCols[i].Id, out var c) && c is not null ? ((int)(c["users"] ?? 0)).ToString(CultureInfo.InvariantCulture) : "0";
                return arr;
            }).ToList();

            if (preview)
                return PreviewJson(csvCols, selected, stringRows, new()
                {
                    ["totals"] = new
                    {
                        users = totalUsers,
                        risks = totalRisks,
                        activities = totalActivities,
                        findings = totalFindings,
                        total_risk_findings = totalRiskFindings,
                        total_activity_findings = totalActivityFindings,
                    },
                    ["summary"] = new Dictionary<string, int>
                    {
                        ["distinct_users"] = totalUsers,
                        [isRiskMode ? "distinct_risks" : "distinct_activities"] = modeTotal,
                        [isRiskMode ? "total_risk_findings" : "total_activity_findings"] = totalFindings,
                    },
                    ["scope_note"] = $"SAP User Group Heatmap ({mode} mode · {req.Context}). Totals: {totalUsers} users, {modeTotal} {modeHeader.ToLowerInvariant()}, {totalFindings} {(isRiskMode ? "risk" : "activity")} findings (deduplicated across complete scope).",
                });

            var fileBase = $"authlens-sod-group-{mode}-heatmap-{TodayIso()}";
            if (req.Format == "csv")
            {
                var totalsRow = new string?[headers.Count];
                totalsRow[0] = "Totals";
                totalsRow[1] = totalUsers.ToString(CultureInfo.InvariantCulture);
                totalsRow[2] = modeTotal.ToString(CultureInfo.InvariantCulture);
                totalsRow[3] = totalFindings.ToString(CultureInfo.InvariantCulture);
                for (var i = 0; i < dynamicCols.Count; i++) totalsRow[4 + i] = dynamicCols[i].Users.ToString(CultureInfo.InvariantCulture);
                return CsvDownload(http, $"{fileBase}.csv", csvCols, selected, [.. stringRows, totalsRow], req.Delimiter);
            }

            // XLSX: preserve numeric matrix cells, restrained heatmap fills, frozen header & SAP user group column, and deduplicated Totals footer (SOD-02 / RC-UX-05).
            var xlsxRows = new List<IReadOnlyList<XlsxCell>>();
            foreach (var r in groupRows)
            {
                var cells = r["cells"]!.AsObject();
                var rowCells = new List<XlsxCell>
                {
                    XlsxCell.Text((string?)r["user"]),
                    XlsxCell.Int((int)(r["users"] ?? 0)),
                    XlsxCell.Int((int)(r[isRiskMode ? "risks" : "activities"] ?? 0)),
                    XlsxCell.Int((int)(r["findings"] ?? 0)),
                };
                foreach (var col in dynamicCols)
                {
                    var val = cells.TryGetPropertyValue(col.Id, out var c) && c is not null ? (int)(c["users"] ?? 0) : 0;
                    rowCells.Add(val > 0 ? XlsxCell.Heat(val, maxCell) : XlsxCell.Int(0));
                }
                xlsxRows.Add(rowCells);
            }
            var footer = new List<XlsxCell>
            {
                XlsxCell.Text("Totals"),
                XlsxCell.Int(totalUsers),
                XlsxCell.Int(modeTotal),
                XlsxCell.Int(totalFindings),
            };
            footer.AddRange(dynamicCols.Select(c => XlsxCell.Int(c.Users)));

            var scopeSheet = XlsxReportRenderer.BuildMetadataSheet("SoD Matrix — SAP User Group Heatmap", [
                ("Dataset", $"SAP User Group Heatmap ({mode} mode)"),
                ("Context", req.Context == "current" ? "Current evidence" : req.Context),
                ("Evaluation date", scope.Bundle.AsOf),
                ("Distinct users", totalUsers.ToString(CultureInfo.InvariantCulture)),
                (isRiskMode ? "Distinct detected risks" : "Distinct detected activities", modeTotal.ToString(CultureInfo.InvariantCulture)),
                (isRiskMode ? "Total Risk Findings" : "Total Activity Findings", totalFindings.ToString(CultureInfo.InvariantCulture)),
                ("Note", "Totals are calculated across the complete applicable population, never by summing group counts. " + SodLimitation),
            ]);
            var heatSheet = new XlsxSheet("Group Heatmap", headers, xlsxRows, FreezeRows: 1, FreezeColumns: 1, AutoFilter: true, FooterRow: footer);
            return XlsxDownload(http, $"{fileBase}.xlsx", XlsxReportRenderer.Render("SoD SAP User Group Heatmap", [scopeSheet, heatSheet], Actors.Name(http)), xlsxRows.Count);
        }

        // Risk Matrix or Activity Matrix
        var isRisk = req.Dataset == "risk_matrix";
        var matrix = isRisk ? SodViews.RiskMatrix(scope.View, scope.State) : SodViews.ActivityMatrix(scope.View, scope.State);
        var cols = (matrix["columns"] as JsonArray ?? []).Select(c => (string)c![isRisk ? "risk_id" : "activity"]!).ToList();
        var matrixRows = (matrix["rows"] as JsonArray ?? []).Select(r => r!.AsObject()).ToList();
        var matrixFindings = (int)(matrix["totals"]?[isRisk ? "user_risk" : "user_activity"] ?? 0);
        var mHeaders = new List<string> { "SAP username", "SAP user group" };
        mHeaders.AddRange(cols);
        var mCsvCols = mHeaders.Select((h, i) => new CsvColumn(i == 0 ? "username" : i == 1 ? "groups" : h, h)).ToList();
        var mSelected = Enumerable.Range(0, mCsvCols.Count).ToArray();
        var mStringRows = matrixRows.Select(r =>
        {
            var cells = r["cells"]!.AsObject();
            var arr = new string?[mHeaders.Count];
            arr[0] = (string?)r["user"];
            arr[1] = JoinArr(r["groups"]);
            for (var i = 0; i < cols.Count; i++)
                arr[2 + i] = cells.TryGetPropertyValue(cols[i], out var c) && c is not null ? (string?)c[isRisk ? "acceptance" : "decision"] ?? "Detected" : "";
            return arr;
        }).ToList();

        if (preview)
            return PreviewJson(mCsvCols, mSelected, mStringRows, new()
            {
                ["columns_count"] = cols.Count,
                ["summary"] = new Dictionary<string, int>
                {
                    ["distinct_users"] = matrixRows.Count,
                    [isRisk ? "distinct_risks" : "distinct_activities"] = cols.Count,
                    [isRisk ? "total_risk_findings" : "total_activity_findings"] = matrixFindings,
                },
                ["scope_note"] = $"{(isRisk ? "Risk Matrix" : "Activity Matrix")} ({req.Context}) · {matrixRows.Count} user(s) × {cols.Count} {(isRisk ? "risk(s)" : "activity(ies)")} · {matrixFindings} distinct {(isRisk ? "risk" : "activity")} finding(s).",
            });

        var mBase = isRisk ? $"authlens-sod-risk-matrix-{TodayIso()}" : $"authlens-sod-activity-matrix-{TodayIso()}";
        if (req.Format == "csv") return CsvDownload(http, $"{mBase}.csv", mCsvCols, mSelected, mStringRows, req.Delimiter);

        var mScope = XlsxReportRenderer.BuildMetadataSheet(isRisk ? "SoD Risk Matrix" : "SoD Activity Matrix", [
            ("Dataset", isRisk ? "Risk Matrix" : "Activity Matrix"),
            ("Context", req.Context == "current" ? "Current evidence" : req.Context),
            ("Evaluation date", scope.Bundle.AsOf),
            ("Distinct users", matrixRows.Count.ToString(CultureInfo.InvariantCulture)),
            (isRisk ? "Distinct risks" : "Distinct activities", cols.Count.ToString(CultureInfo.InvariantCulture)),
            (isRisk ? "Total Risk Findings" : "Total Activity Findings", matrixFindings.ToString(CultureInfo.InvariantCulture)),
            ("Limitation", SodLimitation),
        ]);
        var mSheet = BuildTabularSheet(isRisk ? "Risk Matrix" : "Activity Matrix", mCsvCols, mSelected, mStringRows, freezeCols: 1);
        return XlsxDownload(http, $"{mBase}.xlsx", XlsxReportRenderer.Render(isRisk ? "SoD Risk Matrix" : "SoD Activity Matrix", [mScope, mSheet], Actors.Name(http)), mStringRows.Count);
    }

    // ---- 6. SoD Analysis (CSV, XLSX) — consolidated Access Explorer + detailed SoD Analysis

    private static async Task<IResult> RunSodAnalysisAsync(HttpContext http, V1Reports.CatalogEntry def, ReportRequest req, bool preview, CancellationToken ct)
    {
        var services = http.RequestServices;
        var dsCols = def.ColumnsFor(req.Dataset)!;
        var (selectedCols, colErr) = ResolveColumns(req.Columns, dsCols);
        if (colErr is not null) return colErr;

        var rows = new List<string?[]>();
        string evalDate;
        int? distinctUsersCount = null;
        int? totalRiskFindingsCount = null;
        int? totalActivityFindingsCount = null;

        if (req.Dataset is "users" or "assignments" or "roles")
        {
            var actor = Actors.Current(http);
            var table = req.Dataset switch { "users" => "user_risk", "assignments" => "access_list", _ => "lookup" };
            var q = await BuildSodQueryAsync(services, req.Context, req.Filters, reviewPopulation: false, ct, actor);
            var scope = await SodScope.ScopedAsync(services, q, ct, actor);
            evalDate = scope.Bundle.AsOf;
            distinctUsersCount = scope.View.Count;
            totalRiskFindingsCount = scope.View.Values.Sum(e => e.Findings.Count);
            totalActivityFindingsCount = scope.View.Values.Sum(e => e.Activities.Count);
            var raw = SodViews.ExplorerRows(table, scope.View, scope.State);
            if (req.Dataset == "users")
                rows = [.. raw.Select(n => n!.AsObject()).Select(r => new string?[] { (string?)r["user"], JoinArr(r["groups"]), (string?)r["risk_id"], (string?)r["criticality"], (string?)r["display_name"], (string?)r["category"], JoinArr(r["activities"]), JoinArr(r["roles"]), (string?)r["acceptance"] })];
            else if (req.Dataset == "assignments")
                rows = [.. raw.Select(n => n!.AsObject()).Select(r => new string?[] { (string?)r["user"], (string?)r["user_group"], (string?)r["role"], (string?)r["suffix"], (string?)r["valid_from"], (string?)r["valid_to"], (string?)r["interval_status"], JoinArr(r["activities"]), JoinArr(r["risks"]), (string?)r["decision"] })];
            else
                rows = [.. raw.Select(n => n!.AsObject()).Select(r => new string?[] { (string?)r["role"], ((int)(r["users"] ?? 0)).ToString(CultureInfo.InvariantCulture), JoinArr(r["activities"]), JoinArr(r["risks"]) })];
        }
        else
        {
            // role_conflicts or detailed_findings via V1SodAnalysis.CaptureAsync
            var q = BuildQueryCollection(req.Filters, req.Parameters);
            var (parsed, err) = V1SodAnalysis.Parse(q);
            if (err is not null) return err;
            var effective = parsed! with { Kind = req.Dataset == "role_conflicts" ? "roles" : "users" };
            var actor = Actors.Current(http);
            effective = await V1SodAnalysis.OrganizationalAsync(services, effective, q, ct, actor);
            var (captured, capErr) = await V1SodAnalysis.CaptureAsync(services, effective, ct, actor);
            if (capErr is not null) return capErr;
            evalDate = captured!.AsOf;
            var source = req.Dataset == "role_conflicts" ? captured.Roles : captured.Users;
            if (req.Dataset == "detailed_findings")
            {
                distinctUsersCount = source.Select(f => (string?)f["subject"]).Where(s => !string.IsNullOrEmpty(s)).Distinct(Ordinal).Count();
                totalRiskFindingsCount = source.Count;
            }
            rows = [.. source.Select(f =>
            {
                var risk = f["risk"] as JsonObject;
                var acts = (f["matched_activities"] as JsonArray ?? []).Select(a => (string?)a?["activity"]).Where(s => !string.IsNullOrEmpty(s)).Distinct(Ordinal);
                var rolesList = (f["matched_activities"] as JsonArray ?? []).SelectMany(a => (a?["roles"] as JsonArray ?? []).Select(x => (string?)x)).Where(s => !string.IsNullOrEmpty(s)).Distinct(Ordinal);
                var tcodesList = (f["matched_activities"] as JsonArray ?? []).SelectMany(a => (a?["tcodes"] as JsonArray ?? []).Select(x => (string?)x)).Where(s => !string.IsNullOrEmpty(s)).Distinct(Ordinal);
                return new string?[]
                {
                    (string?)f["subject"], (string?)f["risk_id"], (string?)f["criticality"],
                    (string?)risk?["display_name"] ?? (string?)risk?["source_text"] ?? "", (string?)risk?["business_category"] ?? "", (string?)risk?["risk_type"] ?? "",
                    (bool?)f["current_potential"] == true ? "Yes" : "No",
                    string.Join("; ", acts), string.Join("; ", rolesList), string.Join("; ", tcodesList),
                };
            })];
        }

        var analysisSummary = new Dictionary<string, int>();
        if (distinctUsersCount is { } du) analysisSummary["distinct_users"] = du;
        if (totalRiskFindingsCount is { } trf) analysisSummary["total_risk_findings"] = trf;
        if (totalActivityFindingsCount is { } taf) analysisSummary["total_activity_findings"] = taf;

        if (preview)
        {
            var extra = new Dictionary<string, object?>
            {
                ["scope_note"] = $"SoD Analysis ({req.Dataset} · {req.Context} · evaluation date {evalDate})" +
                    (totalRiskFindingsCount is { } rf ? $" · {rf} distinct risk finding(s)" : "") +
                    (totalActivityFindingsCount is { } af ? $", {af} distinct activity finding(s)" : "") +
                    $". {SodLimitation}",
            };
            if (analysisSummary.Count > 0) extra["summary"] = analysisSummary;
            return PreviewJson(dsCols, selectedCols, rows, extra);
        }

        var fileBase = $"authlens-sod-analysis-{req.Dataset}-{TodayIso()}";
        if (req.Format == "csv") return CsvDownload(http, $"{fileBase}.csv", dsCols, selectedCols, rows, req.Delimiter);

        var scopeMeta = new List<(string, string)>
        {
            ("Dataset", req.Dataset),
            ("Context", req.Context == "current" ? "Current evidence" : req.Context),
            ("Evaluation date", evalDate),
            ("Rows", rows.Count.ToString(CultureInfo.InvariantCulture)),
        };
        if (distinctUsersCount is { } duMeta) scopeMeta.Add(("Distinct affected SAP users", duMeta.ToString(CultureInfo.InvariantCulture)));
        if (totalRiskFindingsCount is { } trfMeta) scopeMeta.Add(("Total Risk Findings", trfMeta.ToString(CultureInfo.InvariantCulture)));
        if (totalActivityFindingsCount is { } tafMeta) scopeMeta.Add(("Total Activity Findings", tafMeta.ToString(CultureInfo.InvariantCulture)));
        scopeMeta.Add(("Limitation", SodLimitation));
        var scopeSheet = XlsxReportRenderer.BuildMetadataSheet($"SoD Analysis — {req.Dataset}", scopeMeta);
        var numericKeys = req.Dataset == "roles" ? new HashSet<string>(Ordinal) { "users" } : null;
        var dataSheet = BuildTabularSheet("SoD Analysis", dsCols, selectedCols, rows, freezeCols: 1, numericKeys: numericKeys);
        return XlsxDownload(http, $"{fileBase}.xlsx", XlsxReportRenderer.Render("SoD Analysis", [scopeSheet, dataSheet], Actors.Name(http)), rows.Count);
    }

    // ---- 7. SoD Risk Summary (XLSX, PDF, DOCX) — RPT-01G Management & Audit Aggregated Risk Exposure Report

    private static async Task<IResult> RunSodRiskSummaryAsync(HttpContext http, ReportRequest req, bool preview, CancellationToken ct)
    {
        var services = http.RequestServices;
        var actor = Actors.Current(http);
        var today = V1Access.Today();
        var q = await BuildSodQueryAsync(services, req.Context, req.Filters, reviewPopulation: false, ct, actor);
        var scope = await SodScope.ScopedAsync(services, q, ct, actor);
        var catCtx = await V1SodCatalogue.ContextAsync(services, ct);
        var entries = catCtx.Storage["entries"]!.AsObject();
        var configuredEnabled = entries.Count(p => (bool?)p.Value?["metadata"]?["enabled"] ?? true);
        var configuredTotal = entries.Count;

        // Authoritative metrics matching SoD Overview & Reviews Overview (DSH-01 / SOD-01 / REV-01)
        var riskMatrix = SodViews.RiskMatrix(scope.View, scope.State);
        var grouped = SodViews.AggregateByGroupWithSummary(riskMatrix, scope.View);
        var concentration = SodViews.ConflictConcentration(scope.View);
        var totals = grouped["totals"]!.AsObject();

        var distinctUsers = (int)(totals["users"] ?? 0);
        var distinctRisks = (int)(totals["risks"] ?? 0);
        var distinctActivities = (int)(totals["activities"] ?? 0);
        var multiRiskUsers = (int)(concentration["multi_risk_users"] ?? 0);
        var userRiskFindings = (int)(totals["user_risk"] ?? riskMatrix["totals"]?["user_risk"] ?? 0);
        var userActivityFindings = (int)(totals["user_activity"] ?? 0);

        // RC-UX-08: read existing authoritative refresh observation baseline for unfiltered current evidence (never fabricate trends).
        JsonObject? changeObs = null;
        if (req.Context == "current" && req.Filters.Count == 0 && scope.Bundle.OnlyCurrent)
        {
            var observed = await SodScope.ObserveAsync(services, scope.Bundle, scope.View, ct);
            if (observed is JsonObject obs && !((bool?)obs["unavailable"] ?? false))
                changeObs = obs;
        }
        int? prevFindings = changeObs is not null ? (int)(changeObs["previous_total"] ?? 0) : null;
        int? currFindings = changeObs is not null ? (int)(changeObs["total"] ?? 0) : null;
        int? newlyDetected = changeObs is not null ? (int)(changeObs["new"] ?? 0) : null;
        int? noLongerDetected = changeObs is not null ? (int)(changeObs["no_longer_detected"] ?? 0) : null;
        int? netReduction = prevFindings.HasValue && currFindings.HasValue ? prevFindings.Value - currFindings.Value : null;
        double? reductionPct = prevFindings.HasValue && netReduction.HasValue && prevFindings.Value > 0
            ? Math.Round(netReduction.Value * 100.0 / prevFindings.Value, 1)
            : null;
        var reductionPctText = prevFindings.HasValue
            ? (reductionPct.HasValue ? $"{reductionPct.Value.ToString("0.0", CultureInfo.InvariantCulture)}%" : "N/A (no baseline findings)")
            : null;

        // Risk prevalence (authoritative distinct users per detected risk; never summed!)
        var prevalence = (riskMatrix["columns"] as JsonArray ?? []).Select(c => new
        {
            RiskId = (string)c!["risk_id"]!,
            Name = ((string?)c["display_name"] is { Length: > 0 } dn ? dn : (string?)c["source_text"]) ?? "",
            Criticality = (string?)c["criticality"] ?? "",
            Category = (string?)c["category"] ?? "",
            Users = (int)(c["users"] ?? 0),
        }).OrderByDescending(r => r.Users).ThenBy(r => r.RiskId, Ordinal).ToList();

        // Organizational exposure by SAP user group (distinct Users, Risks, Activities, Risk Findings, Activity Findings + deduplicated Distinct totals)
        var orgExposure = (grouped["rows"] as JsonArray ?? []).Select(r => new
        {
            Group = (string)r!["user"]!,
            Users = (int)(r["users"] ?? 0),
            Risks = (int)(r["risks"] ?? 0),
            Activities = (int)(r["activities"] ?? 0),
            RiskFindings = (int)(r["risk_findings"] ?? 0),
            ActivityFindings = (int)(r["activity_findings"] ?? 0),
        }).OrderByDescending(g => g.Users).ThenBy(g => g.Group, Ordinal).ToList();

        // Review coverage (separated by type: Role / Activity / Risk, distinguishing Recorded vs Derived vs Formal Risk Acceptance)
        var queueItems = SodViews.QueueItems(scope.View, scope.State);
        (int Total, int Covered, int Recorded, int Derived, int FormalAccepted, int Pending) Cov(string kind)
        {
            var subset = queueItems.Where(i => (string)i["kind"]! == kind && (string)i["lifecycle"]! is not ("Historical" or "Resolved")).ToList();
            var recorded = subset.Count(i => i["review_coverage"]?["reviewed"] is JsonValue rv && (bool)rv && (string?)i["review_coverage"]?["provenance"] == "explicit");
            var derived = subset.Count(i => i["review_coverage"]?["reviewed"] is JsonValue rv && (bool)rv && (string?)i["review_coverage"]?["provenance"] != "explicit");
            var formal = kind == "acceptance" ? subset.Count(i => (string)i["lifecycle"]! == "Accepted") : 0;
            return (subset.Count, recorded + derived, recorded, derived, formal, subset.Count - (recorded + derived));
        }
        var roleCov = Cov("assignment");
        var actCov = Cov("activity");
        var riskCov = Cov("acceptance");

        // Remediation summary
        var actions = await SodScope.ActionsAsync(services, scope.Bundle, ct);
        Func<string, string, string> verify;
        if (scope.Bundle.FrozenDecisions is not null)
        {
            var frozenVer = scope.Bundle.FrozenDecisions["verification"] as JsonObject ?? [];
            verify = (_, aid) => (string?)frozenVer[aid] ?? "Not assessed at approval";
        }
        else verify = (await SodScope.VerifierAsync(services, null, ct)).Verify;
        var (remRows, remSummary) = SodViews.RemediationRows(scope.View, scope.State, actions, verify, today);
        var removalRecommended = remRows.Count(r => (string)r["recommended"]! == "Remove assignment");
        var openActions = actions.Count(a => (string?)a["status"] is "Open" or "In progress");
        var overdueActions = (int)(remSummary["overdue"] ?? 0);
        var verifiedRemovals = remRows.Count(r => (string?)r["verification"] == "Verified removed");

        var scopeText = req.Context == "current" ? "Current evidence" : $"Review period {scope.Bundle.Period?["name"] ?? req.Context} ({scope.Bundle.Period?["state"] ?? "Snapshot"})";
        var filterSummary = req.Filters.Count > 0 ? req.Filters.ToJsonString() : "None (all users in review context)";

        if (preview)
        {
            return Results.Ok(new
            {
                total_rows = prevalence.Count,
                scope_note = $"SoD Risk Summary ({scopeText} · evaluation date {scope.Bundle.AsOf}). {userRiskFindings} distinct risk finding(s), {userActivityFindings} distinct activity finding(s).",
                summary = new
                {
                    configured_enabled_risks = configuredEnabled,
                    configured_total_risks = configuredTotal,
                    distinct_affected_users = distinctUsers,
                    distinct_detected_risks = distinctRisks,
                    distinct_detected_activities = distinctActivities,
                    users_with_multiple_risks = multiRiskUsers,
                    total_risk_findings = userRiskFindings,
                    total_activity_findings = userActivityFindings,
                    user_risk_findings = userRiskFindings,
                    removal_recommended = removalRecommended,
                    open_remediation_actions = openActions,
                    overdue_remediation_actions = overdueActions,
                    verified_removals = verifiedRemovals,
                },
                findings_comparison = changeObs is not null ? new
                {
                    since = (string?)changeObs["since"],
                    previous_findings = prevFindings!.Value,
                    current_findings = currFindings!.Value,
                    newly_detected = newlyDetected!.Value,
                    no_longer_detected = noLongerDetected!.Value,
                    net_reduction = netReduction!.Value,
                    reduction_pct = reductionPct,
                } : null,
                columns = new[] { new { key = "risk_id", label = "Risk ID" }, new { key = "name", label = "Risk name" }, new { key = "criticality", label = "Criticality" }, new { key = "users", label = "Distinct affected users" } },
                rows = prevalence.Take(10).Select(r => new[] { r.RiskId, r.Name, r.Criticality, r.Users.ToString(CultureInfo.InvariantCulture) }).ToList(),
            });
        }

        var fileBase = $"authlens-sod-risk-summary-{req.Context}-{TodayIso()}";
        if (req.Format == "xlsx")
        {
            var scopeSheet = XlsxReportRenderer.BuildMetadataSheet("SoD Risk Summary", [
                ("Context", scopeText),
                ("Evaluation date", scope.Bundle.AsOf),
                ("Applied filters", filterSummary),
                ("Total Risk Findings", userRiskFindings.ToString(CultureInfo.InvariantCulture)),
                ("Total Activity Findings", userActivityFindings.ToString(CultureInfo.InvariantCulture)),
                ("Generated", DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture)),
                ("Prepared by", PreparedBy(req.DocumentOptions, http)),
                ("Limitation", SodLimitation),
            ]);

            var execRows = new List<IReadOnlyList<XlsxCell>>
            {
                new[] { XlsxCell.Text("Configured enabled risk definitions (global ruleset)"), XlsxCell.Int(configuredEnabled), XlsxCell.Text($"of {configuredTotal} total definitions; includes definitions without detected conflicts") },
                new[] { XlsxCell.Text("Distinct detected risks (in scope)"), XlsxCell.Int(distinctRisks), XlsxCell.Text("Distinct risk IDs with detected evidence in this scope") },
                new[] { XlsxCell.Text("Distinct detected activities (in scope)"), XlsxCell.Int(distinctActivities), XlsxCell.Text("Distinct conflict-contributing activities detected in this scope") },
                new[] { XlsxCell.Text("Distinct affected SAP users"), XlsxCell.Int(distinctUsers), XlsxCell.Text("SAP users with at least one detected potential conflict") },
                new[] { XlsxCell.Text("Users with multiple risks (2+ risk IDs)"), XlsxCell.Int(multiRiskUsers), XlsxCell.Text("Distinct SAP users holding two or more different detected risk IDs") },
                new[] { XlsxCell.Text("Total Risk Findings"), XlsxCell.Int(userRiskFindings), XlsxCell.Text("Distinct (SAP user, Risk ID) conflict findings; accepting a risk never reduces detected findings") },
                new[] { XlsxCell.Text("Total Activity Findings"), XlsxCell.Int(userActivityFindings), XlsxCell.Text("Distinct (SAP user, Activity) conflict findings; reported separately from Risk Findings") },
            };
            if (changeObs is not null)
            {
                execRows.Add(new[] { XlsxCell.Text("Previous findings (prior refresh baseline)"), XlsxCell.Int(prevFindings!.Value), XlsxCell.Text("Distinct (SAP user, Risk ID) findings in previous refresh observation") });
                execRows.Add(new[] { XlsxCell.Text("Current findings"), XlsxCell.Int(currFindings!.Value), XlsxCell.Text("Distinct (SAP user, Risk ID) findings in current evidence") });
                execRows.Add(new[] { XlsxCell.Text("Newly detected findings"), XlsxCell.Int(newlyDetected!.Value), XlsxCell.Text("Distinct findings present now that were not in the previous refresh") });
                execRows.Add(new[] { XlsxCell.Text("No longer detected findings"), XlsxCell.Int(noLongerDetected!.Value), XlsxCell.Text("Prior findings absent now (reflects source comparison, not proof of verified SAP removal)") });
                execRows.Add(new[] { XlsxCell.Text("Net findings reduction"), XlsxCell.Int(netReduction!.Value), XlsxCell.Text("Previous findings minus current findings (positive indicates reduction)") });
                execRows.Add(new[] { XlsxCell.Text("Findings reduction %"), XlsxCell.Text(reductionPctText!), XlsxCell.Text("Net reduction as a percentage of previous findings") });
            }
            var execSheet = new XlsxSheet("Executive Summary", ["Metric", "Count", "Definition & Scope"], execRows, FreezeRows: 1, FreezeColumns: 0, AutoFilter: false);

            var prevRows = prevalence.Select(r => (IReadOnlyList<XlsxCell>)new[]
            {
                XlsxCell.Text(r.RiskId), XlsxCell.Text(r.Name), XlsxCell.Text(r.Criticality), XlsxCell.Text(r.Category), XlsxCell.Int(r.Users),
            }).ToList();
            var prevSheet = new XlsxSheet("Risk Prevalence", ["Risk ID", "Risk Name", "Criticality", "Business Category", "Distinct Affected Users"], prevRows, FreezeRows: 1, FreezeColumns: 1, AutoFilter: true);

            var orgRows = orgExposure.Select(g => (IReadOnlyList<XlsxCell>)new[]
            {
                XlsxCell.Text(g.Group), XlsxCell.Int(g.Users), XlsxCell.Int(g.Risks), XlsxCell.Int(g.Activities), XlsxCell.Int(g.RiskFindings), XlsxCell.Int(g.ActivityFindings),
            }).ToList();
            var orgFooter = new[] { XlsxCell.Text("Distinct totals"), XlsxCell.Int(distinctUsers), XlsxCell.Int(distinctRisks), XlsxCell.Int(distinctActivities), XlsxCell.Int(userRiskFindings), XlsxCell.Int(userActivityFindings) };
            var orgSheet = new XlsxSheet("Organizational Exposure", ["SAP User Group", "Distinct Users", "Distinct Risks", "Distinct Activities", "Risk Findings", "Activity Findings"], orgRows, FreezeRows: 1, FreezeColumns: 1, AutoFilter: true, FooterRow: orgFooter);

            var revRows = new List<IReadOnlyList<XlsxCell>>
            {
                new[] { XlsxCell.Text("Role reviews"), XlsxCell.Int(roleCov.Total), XlsxCell.Int(roleCov.Recorded), XlsxCell.Int(roleCov.Derived), XlsxCell.Int(roleCov.Pending), XlsxCell.Text("Recorded and derived coverage counted once") },
                new[] { XlsxCell.Text("Activity reviews"), XlsxCell.Int(actCov.Total), XlsxCell.Int(actCov.Recorded), XlsxCell.Int(actCov.Derived), XlsxCell.Int(actCov.Pending), XlsxCell.Text("Recorded and derived coverage counted once") },
                new[] { XlsxCell.Text("Risk reviews"), XlsxCell.Int(riskCov.Total), XlsxCell.Int(riskCov.Recorded), XlsxCell.Int(riskCov.Derived), XlsxCell.Int(riskCov.Pending), XlsxCell.Text($"Formal risk acceptances: {riskCov.FormalAccepted} (derived risk coverage is not formal acceptance)") },
                new[] { XlsxCell.Text("Assignments recommended for removal"), XlsxCell.Int(removalRecommended), XlsxCell.Int(openActions), XlsxCell.Int(overdueActions), XlsxCell.Int(verifiedRemovals), XlsxCell.Text("Columns: Recommended / Open Actions / Overdue / SAP-Verified Removals") },
            };
            var revSheet = new XlsxSheet("Review & Remediation", ["Category", "Total / Recommended", "Recorded / Open", "Derived / Overdue", "Uncovered / Verified", "Notes"], revRows, FreezeRows: 1, FreezeColumns: 0, AutoFilter: false);

            return XlsxDownload(http, $"{fileBase}.xlsx", XlsxReportRenderer.Render("SoD Risk Summary", [scopeSheet, execSheet, prevSheet, orgSheet, revSheet], Actors.Name(http)), prevalence.Count);
        }

        // PDF & editable DOCX via shared canonical document renderer
        var docSections = new List<(string Title, List<string> Paragraphs, List<List<List<string>>> Tables)>
        {
            ("Scope and Evidence Context", [
                $"Evidence context: {scopeText}. Evaluation date: {scope.Bundle.AsOf}. Applied filters: {filterSummary}.",
                SodLimitation,
            ], []),
            ("Key Exposure Metrics", [
                "Configured risk definitions describe the global ruleset and are distinct from detected risks in scope. Risk Findings count distinct (SAP user, Risk ID) pairs and Activity Findings count distinct (SAP user, Activity) pairs; they are reported separately and never summed. Accepting a risk never reduces detected findings.",
            ], [
                [
                    ["Metric", "Count", "Notes"],
                    ["Configured enabled risk definitions (global)", configuredEnabled.ToString(CultureInfo.InvariantCulture), $"of {configuredTotal} total definitions"],
                    ["Distinct detected risks", distinctRisks.ToString(CultureInfo.InvariantCulture), "Detected in applicable scope"],
                    ["Distinct detected activities", distinctActivities.ToString(CultureInfo.InvariantCulture), "Detected in applicable scope"],
                    ["Distinct affected SAP users", distinctUsers.ToString(CultureInfo.InvariantCulture), "Users with 1+ detected potential conflict"],
                    ["Users with multiple risks", multiRiskUsers.ToString(CultureInfo.InvariantCulture), "Users with 2+ different risk IDs"],
                    ["Total Risk Findings", userRiskFindings.ToString(CultureInfo.InvariantCulture), "Distinct (SAP user, Risk ID) conflict findings"],
                    ["Total Activity Findings", userActivityFindings.ToString(CultureInfo.InvariantCulture), "Distinct (SAP user, Activity) conflict findings"],
                ],
            ]),
            ("Risk Prevalence", [
                "Distinct affected SAP users per detected risk. Prevalence indicates breadth of exposure, not risk severity; one user can appear in multiple rows.",
            ], prevalence.Count == 0 ? [] : [
                [
                    ["Risk ID", "Risk Name", "Criticality", "Category", "Distinct Users"],
                    .. prevalence.Select(r => new List<string> { r.RiskId, r.Name, r.Criticality, r.Category, r.Users.ToString(CultureInfo.InvariantCulture) }),
                ],
            ]),
            ("Organizational Risk Distribution", [
                "Distinct users, detected risks, detected activities, risk findings and activity findings per SAP user group. Distinct totals are computed across the complete population, never by summing group counts.",
            ], orgExposure.Count == 0 ? [] : [
                [
                    ["SAP User Group", "Users", "Risks", "Activities", "Risk Findings", "Activity Findings"],
                    .. orgExposure.Select(g => new List<string> { g.Group, g.Users.ToString(CultureInfo.InvariantCulture), g.Risks.ToString(CultureInfo.InvariantCulture), g.Activities.ToString(CultureInfo.InvariantCulture), g.RiskFindings.ToString(CultureInfo.InvariantCulture), g.ActivityFindings.ToString(CultureInfo.InvariantCulture) }),
                    ["Distinct totals", distinctUsers.ToString(CultureInfo.InvariantCulture), distinctRisks.ToString(CultureInfo.InvariantCulture), distinctActivities.ToString(CultureInfo.InvariantCulture), userRiskFindings.ToString(CultureInfo.InvariantCulture), userActivityFindings.ToString(CultureInfo.InvariantCulture)],
                ],
            ]),
            ("Review Progress and Remediation Summary", [
                $"Role reviews: {roleCov.Covered}/{roleCov.Total} covered ({roleCov.Recorded} recorded, {roleCov.Derived} derived, {roleCov.Pending} uncovered).",
                $"Activity reviews: {actCov.Covered}/{actCov.Total} covered ({actCov.Recorded} recorded, {actCov.Derived} derived, {actCov.Pending} uncovered).",
                $"Risk reviews: {riskCov.Covered}/{riskCov.Total} covered ({riskCov.Recorded} recorded, {riskCov.Derived} derived, {riskCov.Pending} uncovered; formal risk acceptance: {riskCov.FormalAccepted}). Derived risk coverage is not formal risk acceptance.",
                $"Remediation: {removalRecommended} removal recommendation(s), {openActions} open action(s), {overdueActions} overdue action(s), {verifiedRemovals} removal(s) confirmed by newer SAP evidence.",
            ], []),
        };
        if (changeObs is not null)
        {
            docSections.Add(("Changes Since Previous Refresh", [
                "Comparison of distinct (SAP user, Risk ID) findings against the previous refresh observation. No-longer-detected findings reflect source evidence comparison and remain distinct from verified SAP removals.",
            ], [
                [
                    ["Findings metric", "Value", "Notes"],
                    ["Previous findings", prevFindings!.Value.ToString(CultureInfo.InvariantCulture), "Distinct (SAP user, Risk ID) findings in previous baseline"],
                    ["Current findings", currFindings!.Value.ToString(CultureInfo.InvariantCulture), "Distinct (SAP user, Risk ID) findings in current evidence"],
                    ["Newly detected", newlyDetected!.Value.ToString(CultureInfo.InvariantCulture), "Present now, absent in previous baseline"],
                    ["No longer detected", noLongerDetected!.Value.ToString(CultureInfo.InvariantCulture), "Absent now (not proof of verified SAP removal)"],
                    ["Net reduction", netReduction!.Value.ToString(CultureInfo.InvariantCulture), "Previous findings minus current findings"],
                    ["Reduction %", reductionPctText!, "Net reduction relative to previous baseline"],
                ],
            ]));
        }
        docSections.Add(("Evidence Coverage and Limitations", [
            SodLimitation,
            changeObs is not null
                ? "Historical comparison uses the authoritative previous refresh observation recorded for current evidence."
                : "This summary reports authoritative metrics for the selected evaluation snapshot only and does not fabricate historical trends.",
        ], []));

        var docModel = await BuildGenericDocumentModelAsync(services,
            Title(req.DocumentOptions, "SoD Risk Summary"),
            PreparedBy(req.DocumentOptions, http),
            DocVersion(req.DocumentOptions),
            ReportDate(req.DocumentOptions, today),
            req.Context, scopeText, SodLimitation, docSections, ct);
        return DocumentDownload(http, SodReports.Render(services, docModel, req.Format), req.Format, $"{fileBase}.{req.Format}");
    }

    // ---- Shared helpers

    private static (int[] Selected, IResult? Error) ResolveColumns(List<string> requested, CsvColumn[] definitions)
    {
        var index = definitions.Select((c, i) => (c.Key, i)).ToDictionary(p => p.Key, p => p.i, Ordinal);
        if (requested.Any(k => !index.ContainsKey(k)) || requested.Distinct(Ordinal).Count() != requested.Count)
            return ([], Bad("Select supported, distinct columns for this report."));
        var selected = requested.Count > 0
            ? requested.Select(k => index[k]).ToArray()
            : [.. definitions.Select((c, i) => (c, i)).Where(p => p.c.Default).Select(p => p.i)];
        if (selected.Length == 0) return ([], Bad("Select at least one column."));
        var missing = definitions.Where((c, i) => c.Required && !selected.Contains(i)).Select(c => c.Label).ToList();
        if (missing.Count > 0) return ([], Bad("Required columns cannot be left out: " + string.Join(", ", missing) + "."));
        return (selected, null);
    }

    private static IResult PreviewJson(IReadOnlyList<CsvColumn> cols, int[] selected, IReadOnlyList<string?[]> rows, Dictionary<string, object?>? extra = null)
    {
        var payload = new Dictionary<string, object?>
        {
            ["columns"] = selected.Select(i => new { key = cols[i].Key, label = cols[i].Label }).ToList(),
            ["rows"] = rows.Take(10).Select(r => selected.Select(i => V1Csv.Cell(r[i])).ToList()).ToList(),
            ["total_rows"] = rows.Count,
        };
        foreach (var (k, v) in extra ?? []) payload[k] = v;
        return Results.Json(payload);
    }

    private static IResult CsvDownload(HttpContext http, string fileName, IReadOnlyList<CsvColumn> cols, int[] selected, IReadOnlyList<string?[]> rows, char delimiter)
    {
        var options = new ConfigurableCsv.Options(selected, delimiter, Preview: false, Requested: true);
        return ConfigurableCsv.Render(http, fileName, cols, options, rows);
    }

    private static IResult XlsxDownload(HttpContext http, string fileName, byte[] payload, int rowCount)
    {
        http.Response.Headers["Content-Disposition"] = $"attachment; filename=\"{fileName}\"";
        http.Response.Headers["X-AuthLens-Row-Count"] = rowCount.ToString(CultureInfo.InvariantCulture);
        http.Response.Headers.CacheControl = "no-store";
        return Results.Bytes(payload, XlsxReportRenderer.MediaType);
    }

    private static IResult DocumentDownload(HttpContext http, byte[] payload, string format, string fileName)
    {
        http.Response.Headers["Content-Disposition"] = $"attachment; filename=\"{fileName}\"";
        http.Response.Headers["X-AuthLens-File-SHA256"] = Convert.ToHexStringLower(SHA256.HashData(payload));
        http.Response.Headers.CacheControl = "no-store";
        var media = format == "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        return Results.Bytes(payload, media);
    }

    private static XlsxSheet BuildTabularSheet(string name, IReadOnlyList<CsvColumn> cols, int[] selected, IReadOnlyList<string?[]> rows, int freezeCols = 0, HashSet<string>? numericKeys = null)
    {
        var headers = selected.Select(i => cols[i].Label).ToList();
        var body = new List<IReadOnlyList<XlsxCell>>(rows.Count);
        foreach (var r in rows)
        {
            var cells = new XlsxCell[selected.Length];
            for (var j = 0; j < selected.Length; j++)
            {
                var idx = selected[j];
                var raw = r[idx] ?? "";
                if (numericKeys is not null && numericKeys.Contains(cols[idx].Key) && long.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var num))
                    cells[j] = XlsxCell.Int(num);
                else
                    cells[j] = XlsxCell.Text(raw);
            }
            body.Add(cells);
        }
        return new XlsxSheet(name, headers, body, FreezeRows: 1, FreezeColumns: freezeCols, AutoFilter: true);
    }

    private static List<List<string>> BuildDocTable(IReadOnlyList<CsvColumn> cols, int[] selected, IReadOnlyList<string?[]> rows)
    {
        var table = new List<List<string>> { selected.Select(i => cols[i].Label).ToList() };
        foreach (var r in rows) table.Add(selected.Select(i => r[i] ?? "").ToList());
        return table;
    }

    private static async Task<JsonObject> BuildGenericDocumentModelAsync(
        IServiceProvider services, string title, string preparedBy, string version, DateOnly reportDate,
        string contextId, string contextName, string limitation,
        List<(string Title, List<string> Paragraphs, List<List<List<string>>> Tables)> sections, CancellationToken ct)
    {
        var (org, logoId) = await SodReports.BrandingAsync(services, ct);
        var dateIso = reportDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var secArray = new JsonArray();
        foreach (var (sTitle, paras, tables) in sections)
        {
            var pArr = new JsonArray([.. paras.Select(p => (JsonNode?)p)]);
            var tArr = new JsonArray();
            foreach (var tbl in tables)
                tArr.Add(new JsonArray([.. tbl.Select(row => (JsonNode?)new JsonArray([.. row.Select(cell => (JsonNode?)cell)]))]));
            secArray.Add(new JsonObject { ["key"] = sTitle.ToLowerInvariant().Replace(' ', '_'), ["title"] = sTitle, ["paragraphs"] = pArr, ["tables"] = tArr });
        }
        var snapshotSeed = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"{contextId}:{dateIso}:{title}")));
        var model = new JsonObject
        {
            ["title"] = title,
            ["organization"] = org,
            ["period"] = new JsonObject { ["id"] = contextId, ["name"] = contextName, ["start"] = dateIso, ["end"] = dateIso, ["state"] = contextId == "current" ? "Current" : "Snapshot" },
            ["status"] = "Generated",
            ["status_statement"] = "Generated directly from authoritative AuthLens evidence on request.",
            ["prepared_by"] = preparedBy,
            ["report_date"] = dateIso,
            ["document_version"] = version,
            ["limitation"] = limitation,
            ["snapshot_checksum"] = snapshotSeed,
            ["logo_id"] = logoId,
            ["sections"] = secArray,
        };
        SodReports.SealModel(model);
        return model;
    }

    private static async Task<SodQuery> BuildSodQueryAsync(IServiceProvider services, string context, JsonObject filters, bool reviewPopulation, CancellationToken ct, Principal? actor = null)
    {
        var dict = new Dictionary<string, StringValues>(Ordinal) { ["context"] = context };
        AddJsonToQuery(dict, filters);
        var (q, err) = SodScope.Parse(new QueryCollection(dict));
        if (err is not null) throw new SodReports.ReportException(422, "Invalid report filter parameters.");
        var query = q! with { ReviewPopulation = reviewPopulation };
        return await SodScope.OrganizationalAsync(services, query, ct, actor);
    }

    private static IQueryCollection BuildQueryCollection(JsonObject filters, JsonObject parameters)
    {
        var dict = new Dictionary<string, StringValues>(Ordinal);
        AddJsonToQuery(dict, filters);
        AddJsonToQuery(dict, parameters);
        return new QueryCollection(dict);
    }

    private static void AddJsonToQuery(Dictionary<string, StringValues> dict, JsonObject source)
    {
        foreach (var (key, node) in source)
        {
            if (node is null) continue;
            if (node is JsonArray arr)
            {
                var vals = arr.Select(x => x?.ToString()).Where(s => !string.IsNullOrEmpty(s)).Select(s => s!).ToArray();
                if (vals.Length > 0) dict[key] = new StringValues(vals);
            }
            else if (node is JsonValue val)
            {
                var text = val.GetValueKind() switch
                {
                    System.Text.Json.JsonValueKind.True => "true",
                    System.Text.Json.JsonValueKind.False => "false",
                    _ => val.ToString(),
                };
                if (!string.IsNullOrEmpty(text)) dict[key] = text;
            }
        }
    }

    private static JsonObject PickOrgFilters(JsonObject filters)
    {
        var result = new JsonObject();
        foreach (var key in new[] { "functional_groups", "managers", "usernames" })
            if (filters[key] is JsonArray arr && arr.Count > 0) result[key] = arr.DeepClone();
        return result;
    }

    private static string JoinArr(JsonNode? node) => node is JsonArray arr ? string.Join("; ", arr.Select(x => x?.ToString()).Where(s => !string.IsNullOrEmpty(s))) : "";
    private static string Title(JsonObject opts, string fallback) => (string?)opts["title"] is { Length: > 0 } t ? t.Trim() : fallback;
    private static string PreparedBy(JsonObject opts, HttpContext http) => (string?)opts["prepared_by"] is { Length: > 0 } p ? p.Trim() : Actors.Name(http);
    private static string DocVersion(JsonObject opts) => (string?)opts["document_version"] is { Length: > 0 } v ? v.Trim() : "1.0";
    private static DateOnly ReportDate(JsonObject opts, DateOnly fallback) =>
        (string?)opts["report_date"] is { Length: >= 10 } d && DateOnly.TryParseExact(d[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed) ? parsed : fallback;
    private static string TodayIso() => DateOnly.FromDateTime(DateTime.Now).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private static IResult Bad(string detail) => Results.Json(new { detail }, statusCode: 422);
}

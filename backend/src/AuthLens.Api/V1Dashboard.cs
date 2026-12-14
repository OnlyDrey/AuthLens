using AuthLens.Application;
using AuthLens.Domain.Roles;

namespace AuthLens.Api;

/// <summary>Port of routers/dashboard.py: aggregates of the active validated snapshots. Missing or disabled sources are never zero-filled.
/// A metric whose source is not loaded is null with an explicit reason, never estimated.</summary>
public static class V1Dashboard
{
    /// <summary>R6-01: Operational identity-matching and position-change metrics of the Directory &amp; Identity Health card,
    /// returned to administrators and reviewers (strictly scoped by SAP User Group access scope) and omitted for viewers.</summary>
    internal static readonly HashSet<string> IdentityHealthMetrics = ["email_matches", "directory_missing", "directory_ambiguous", "unresolved", "position_changes"];

    public static readonly string[] Bands = ["0–5", "6–10", "11–20", "21–30", "31+"];

    public static string Band(int count) => count <= 5 ? Bands[0] : count <= 10 ? Bands[1] : count <= 20 ? Bands[2] : count <= 30 ? Bands[3] : Bands[4];

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/dashboard/filter-options", async (HttpContext http, SnapshotService snapshots, V1Settings store, IServiceProvider services, CancellationToken ct) =>
        {
            var state = await snapshots.GetAsync(ct);
            if (state.Ids.Users is null) return Results.Ok(new { available = false });
            return Results.Ok(await SubjectSelection.OptionsAsync(services, state, await store.GetAsync(ct), ct, Actors.Current(http)));
        });
        api.MapGet("/dashboard", async (HttpContext http, SnapshotService snapshots, V1Settings store, IServiceProvider services, CancellationToken ct) =>
        {
            var actor = Actors.Current(http);
            var state = UserAccessScope.ScopeSnapshot(actor, await snapshots.GetAsync(ct));
            var settings = await store.GetAsync(ct);
            var hasExplicitFilters = SubjectSelection.HasExplicitFilters(http.Request.Query);
            var (selectedNames, selectionError) = await SubjectSelection.ResolveAsync(services, http.Request.Query, ct, actor: actor);
            if (selectionError is not null) return selectionError;
            var people = state.Users.Users.Values.Where(u => selectedNames is null || selectedNames.Contains(SubjectSelection.Key(u.Username))).ToList();
            var today = DateOnly.FromDateTime(DateTime.Now);
            var catalogue = state.Ids.Roles is not null;
            var mappingEnabled = (bool?)settings["features"]?["user_role_mapping"] ?? true;
            var mapping = mappingEnabled && state.Ids.Users is not null;
            var metrics = new List<Dictionary<string, object?>>();
            void Add(string id, string label, int? value, string destination, string context, string reason = "Source not loaded") => metrics.Add(new()
            {
                ["id"] = id, ["label"] = label, ["value"] = value, ["destination"] = destination, ["context"] = context, ["unavailable_reason"] = value is null ? reason : null,
            });
            Add("roles", "Catalogue roles", catalogue ? state.Catalogue.Roles.Count : null, "roles", "Open the complete role catalogue.");
            Add("areas", "Enabled SAP areas", catalogue ? state.Catalogue.Ordered.Select(r => r.FunctionKey).Distinct(StringComparer.Ordinal)
                .Select(k => V1Compatibility.ModuleEnabled(k, settings["module_overrides"] as System.Text.Json.Nodes.JsonObject) ? 1 : 0).Sum() : null, "roles", "Open Role Lookup and its SAP area filters.");
            Add("mappings", "Role/T-code mappings", catalogue ? state.Catalogue.Ordered.Sum(r => r.TcodeCount) : null, "roles", "Distinct role/code pairs; open Role Lookup.");
            var populationAssignments = state.Users.Assignments.Where(a => selectedNames is null || selectedNames.Contains(SubjectSelection.Key(a.Username))).ToList();
            var assignmentMapping = mappingEnabled && state.Ids.Users is not null;
            // WP30: access scoped to the population (complete access of the selected users, current validity only). In the matching-access mode only
            // the assignments that match every access filter count.
            var matchingAccess = SubjectSelection.MatchingAssignments(state, http.Request.Query);
            var currentAccess = populationAssignments.Where(a => a.Scope is "business" or "release" && SubjectSelection.IsCurrent(a, today) && (matchingAccess is null || matchingAccess(a))).ToList();
            Add("assigned_roles", "Distinct assigned roles", assignmentMapping ? currentAccess.Select(a => RoleNames.Normalize(a.RoleName)).Distinct(StringComparer.Ordinal).Count() : null, "users",
                "Distinct currently valid business and release roles held by the selected population.", mappingEnabled ? "User Access CSV not loaded" : "User\u2013Role Mapping disabled");
            Add("assigned_tcodes", "Transaction codes in use", assignmentMapping ? currentAccess.SelectMany(a => a.Tcodes).Distinct(StringComparer.OrdinalIgnoreCase).Count() : null, "users",
                "Distinct transaction codes supplied by the currently valid roles of the selected population.", mappingEnabled ? "User Access CSV not loaded" : "User\u2013Role Mapping disabled");
            Add("assigned_mappings", "Role/T-code mappings in use", assignmentMapping ? currentAccess.SelectMany(a => a.Tcodes.Select(t => RoleNames.Normalize(a.RoleName) + "\u0000" + t.ToUpperInvariant())).Distinct(StringComparer.Ordinal).Count() : null, "users",
                "Distinct role and transaction pairs of the currently valid roles held by the selected population.", mappingEnabled ? "User Access CSV not loaded" : "User\u2013Role Mapping disabled");
            var reason = mappingEnabled ? "User Access CSV not loaded" : "User–Role Mapping disabled";
            var assignments = state.Users.Assignments.Where(a => (selectedNames is null || selectedNames.Contains(SubjectSelection.Key(a.Username))) && (matchingAccess is null || matchingAccess(a))).ToList();
            Add("users", "SAP users", mapping ? people.Count : null, "users", "Open SAP users in the selected population.", reason);
            Add("assignments", "Role assignment records", mapping ? assignments.Count : null, "users", "All imported intervals, including technical roles; open all users.", reason);
            Add("assigned_users", "Users with assignments", mapping ? assignments.Select(a => a.UserKey).Distinct(StringComparer.Ordinal).Count() : null, "users",
                "Any imported assignment; open all users, including users without assignments.", reason);
            Add("releases", "Release roles", mapping ? assignments.Where(a => a.Scope == "release").Select(a => RoleNames.Normalize(a.RoleName)).Distinct(StringComparer.Ordinal).Count() : null,
                "releases", "Distinct release roles across all validity states; opens the currently-valid release view.", reason);
            var statuses = mapping ? assignments.GroupBy(a => SapDates.IntervalStatus(a.ValidFrom, a.ValidTo, today)).ToDictionary(g => g.Key, g => g.Count()) : [];
            foreach (var status in new[] { "expired", "future" })
                Add(status, char.ToUpperInvariant(status[0]) + status[1..] + " assignment records", mapping ? statuses.GetValueOrDefault(status) : null, "users",
                    "Snapshot validity, not account state. Opens all users; select assignment status in User Details.", reason);
            var administrator = AuthLens.Application.Accounts.AccountStore.Permissions["admin"].Contains(actor.Role);
            var canReview = AuthLens.Application.Accounts.AccountStore.Permissions["review"].Contains(actor.Role);
            var restrictedEmptyScope = !UserAccessScope.IsUnrestricted(actor) && mapping && state.Users.Users.Count == 0;
            var directory = V1Employees.Status(state, settings, @private: false);
            var directoryEnabled = (bool)directory["enabled"]!;
            var coverage = (Dictionary<string, int>)directory["coverage"]!;
            var coverageTotal = (int)directory["coverage_total"]!;
            if (selectedNames is not null && mapping && directoryEnabled && state.Directory is { } employeeDirectory)
            {
                var owners = AuthLens.Domain.Directory.EmployeeDirectory.SapEmailOwners(state.Users.Users.Values);
                coverage = coverage.Keys.ToDictionary(key => key, _ => 0);
                foreach (var person in people)
                {
                    var match = employeeDirectory.MatchSapIdentity(person, owners).Status;
                    coverage[match] = coverage.GetValueOrDefault(match) + 1;
                }
                coverageTotal = people.Count;
            }
            var coverageReason =
                !directoryEnabled ? (administrator ? "Enable Employee Directory in Feature Settings." : "Employee Directory is not enabled.")
                : state.Directory is null ? (administrator ? "Import directory records first." : "Employee Directory is not loaded.")
                : !mappingEnabled ? (administrator ? "Enable User\u2013Role Mapping in Feature Settings to evaluate SAP email matches." : "User\u2013Role Mapping is not enabled.")
                : !mapping ? (administrator ? "Load the User Access CSV to evaluate SAP email matches." : "User Access data is not loaded.")
                : restrictedEmptyScope ? "No SAP users are within your configured SAP User Group access scope."
                : hasExplicitFilters && people.Count == 0 ? "No SAP users match the current dashboard filters."
                : coverageTotal == 0 ? (administrator ? "The User Access CSV contains no SAP users." : "No SAP users are currently available.")
                : "";
            int? Coverage(Func<Dictionary<string, int>, int> value) => coverageTotal > 0 ? value(coverage) : null;
            Add("employees", "Employee Directory records", directoryEnabled && (bool)directory["loaded"]! ? state.Directory!.Rows.Count : null, "employees", "Open directory import and data quality.",
                directoryEnabled ? "Import directory records first" : "Employee Directory disabled");
            Add("email_matches", "Matched SAP identities", Coverage(c => c.GetValueOrDefault("matched")), "review", $"Exact matches of {coverageTotal} SAP identities; open them in Account Review.", coverageReason);
            Add("directory_missing", "Missing matches", Coverage(c => c.GetValueOrDefault("missing_email") + c.GetValueOrDefault("unmatched")), "review",
                "SAP users without an email or whose email is not in the directory; open them in Account Review.", coverageReason);
            Add("directory_ambiguous", "Ambiguous matches", Coverage(c => c.GetValueOrDefault("duplicate_email") + c.GetValueOrDefault("ambiguous_sap_email")), "review",
                "Duplicate directory emails or SAP emails shared by several users; open them in Account Review.", coverageReason);
            Add("unresolved", "Missing or ambiguous directory matches", Coverage(c => c.Where(p => p.Key != "matched").Sum(p => p.Value)), "review",
                "Includes missing SAP email, unmatched and ambiguous evidence; open them in Account Review.", coverageReason);
            if (mapping)
            {
                var rows = (await V1AccountReview.CurrentAsync(services, ct, actor)).Rows.Where(r => selectedNames is null || selectedNames.Contains(SubjectSelection.Key((string)r["username"]!))).ToList();
                Add("account_review", "Accounts requiring review", rows.Count(r => (bool)r["needs_review"]!), "review",
                    "Review supported account evidence and stale annotations, not effective authorization or license savings.");
                var reviewed = rows.Count(r => V1AccountReview.Has(r, "reviewed"));
                foreach (var (id, label, value) in new[] { ("reviewed", "Completed reviews", reviewed), ("pending", "Pending reviews", rows.Count - reviewed), ("outdated", "Outdated reviews", rows.Count(r => (bool)r["stale"]!)) })
                    Add(id, label, value, "review", "All currently imported SAP accounts form the review population; outdated reviews are included in pending.");
                var directoryLoaded = directoryEnabled && (bool)directory["loaded"]!;
                Add("position_changes", "Users requiring review — Position changes",
                    directoryLoaded ? rows.Count(r => r["position_change"] is Dictionary<string, object?> pc && (bool)pc["open"]!) : null, "review",
                    "Department or job title changed between Employee Directory imports and not yet reviewed. Separate from SoD conflicts and other account findings; opens Position Changes.",
                    "Employee Directory not loaded");
                Add("ad_disabled_open", "AD disabled / SAP valid and unlocked", directoryLoaded ? rows.Count(r => ((List<string>)r["findings"]!).Contains("ad_disabled_open")) : null, "review",
                    "Reliably matched AD and SAP account evidence.", coverageReason);
            }
            else
            {
                Add("account_review", "Accounts requiring review", null, "review", "Open Account Review.", reason);
                foreach (var (id, label) in new[] { ("reviewed", "Completed reviews"), ("pending", "Pending reviews"), ("outdated", "Outdated reviews") })
                    Add(id, label, null, "review", "Open Account Review.", reason);
            }

            // WP30: with a population the distribution counts the catalogue roles that population currently holds; without one, the whole catalogue.
            var areaOf = catalogue ? state.Catalogue.Ordered.GroupBy(r => RoleNames.Normalize(r.AgrName), StringComparer.Ordinal).ToDictionary(g => g.Key, g => string.IsNullOrEmpty(g.First().FunctionKey) ? "UNCLASSIFIED" : g.First().FunctionKey, StringComparer.Ordinal) : null;
            Dictionary<string, int>? roleDistribution = !catalogue ? null : !hasExplicitFilters
                ? state.Catalogue.Ordered.GroupBy(r => string.IsNullOrEmpty(r.FunctionKey) ? "UNCLASSIFIED" : r.FunctionKey, StringComparer.Ordinal).ToDictionary(g => g.Key, g => g.Count())
                : currentAccess.SelectMany(a => a.CatalogueRoles).Select(RoleNames.Normalize).Distinct(StringComparer.Ordinal).GroupBy(r => areaOf!.GetValueOrDefault(r, "UNCLASSIFIED"), StringComparer.Ordinal).ToDictionary(g => g.Key, g => g.Count());
            Dictionary<string, int>? assignmentDistribution = null;
            if (mapping)
            {
                assignmentDistribution = Bands.ToDictionary(b => b, _ => 0);
                foreach (var user in people)
                {
                    var current = user.Assignments.Where(a => a.Scope is "business" or "release" && SapDates.IntervalStatus(a.ValidFrom, a.ValidTo, today) == "active")
                        .Select(a => RoleNames.Normalize(a.RoleName)).Distinct(StringComparer.Ordinal).Count();
                    assignmentDistribution[Band(current)]++;
                }
            }
            var lifecycle = settings["data_lifecycle"]?.AsObject();
            (string? Import, string? Checked) Freshness(string key, string pathField)
            {
                var reference = lifecycle?["sources"]?[key];
                return reference is not null && (string?)reference["path"] == ((string?)settings[pathField] ?? "") ? ((string?)reference["imported_at"], (string?)reference["checked_at"]) : (null, null);
            }
            static object Source(string id, string name, bool enabled, bool configured, bool available, (string? Import, string? Checked) f) =>
                new { id, name, enabled, configured, available, last_import = f.Import, last_checked = f.Checked };
            // R6-01: Operational identity-matching and position-change statistics (Directory & Identity Health) are returned
            // to administrators and reviewers (strictly scoped by SAP User Group access scope) and omitted for viewers.
            // Administrative Data Sources & Configuration, raw Employee Directory counts, and refresh timestamps remain administrator-only.
            if (!administrator) metrics.RemoveAll(m => (string)m["id"]! == "employees");
            if (!canReview) metrics.RemoveAll(m => IdentityHealthMetrics.Contains((string)m["id"]!));
            return Results.Ok(new
            {
                metrics,
                review_population = mapping ? people.Count : (int?)null,
                scope = new { user_filters_applied = hasExplicitFilters, access_scope_empty = restrictedEmptyScope, organizational_basis = "current", access_semantics = matchingAccess is null ? "user_population" : "matching_access", role_distribution = !hasExplicitFilters ? "catalogue" : "population",
                    global_metrics = administrator ? new[] { "roles", "areas", "mappings", "employees" } : new[] { "roles", "areas", "mappings" } },
                // Drill-down context: the resolved population as exact usernames when small enough to carry (detail pages apply exact usernames).
                population_usernames = hasExplicitFilters && selectedNames is not null && selectedNames.Count <= 500 ? state.Users.Users.Values.Where(u => selectedNames.Contains(SubjectSelection.Key(u.Username))).Select(u => u.Username).OrderBy(u => u, StringComparer.Ordinal).ToArray() : null,
                role_distribution = roleDistribution,
                assignment_distribution = assignmentDistribution,
                last_successful_refresh = administrator ? IsoTimestamp.Repair((string?)lifecycle?["last_successful_refresh"]) : null,
                coordinated_refresh = administrator && lifecycle?["coordinated_sap"] is System.Text.Json.Nodes.JsonObject cs ? new
                {
                    status = (string?)cs["status"],
                    last_attempted_at = IsoTimestamp.Repair((string?)cs["last_attempted_at"]),
                    last_successful_at = IsoTimestamp.Repair((string?)cs["last_successful_at"]),
                    previous_preserved = (bool?)cs["previous_preserved"] ?? false,
                    generation_consistency = (string?)cs["generation_consistency"],
                    skew_status = (string?)cs["skew_status"],
                    timestamp_skew_seconds = (double?)cs["timestamp_skew_seconds"],
                    skew_message = (string?)cs["skew_message"],
                } : null,
                source_warning = (string?)null,
                coverage_total = canReview ? coverageTotal : (int?)null,
                sources = administrator
                    ? new[]
                    {
                        Source("roles", "Role Catalogue", true, !string.IsNullOrEmpty((string?)settings["data_csv_path"]), catalogue, Freshness("roles", "data_csv_path")),
                        Source("role_suffixes", "Role Suffixes", true, !string.IsNullOrEmpty((string?)settings["role_suffix_csv_path"]), state.Ids.RoleSuffixes is not null, Freshness("role_suffixes", "role_suffix_csv_path")),
                        Source("role_tcodes", "Role Transactions", true, !string.IsNullOrEmpty((string?)settings["role_tcode_csv_path"]), state.Ids.RoleTcodes is not null, Freshness("role_tcodes", "role_tcode_csv_path")),
                        Source("users", "User–Role Mapping", mappingEnabled, !string.IsNullOrEmpty((string?)settings["user_csv_path"]), state.Ids.Users is not null, Freshness("users", "user_csv_path")),
                        Source("employees", "Employee Directory", directoryEnabled, (bool)directory["configured"]!, (bool)directory["loaded"]!, Freshness("employees", "employee_csv_path")),
                    }
                    : null,
                as_of = state.Directory is { } d && (bool)directory["loaded"]! ? d.ImportedAt : null,
                notice = "Current local snapshots only; no historical trends or effective-authorization claims.",
            });
        });
    }
}

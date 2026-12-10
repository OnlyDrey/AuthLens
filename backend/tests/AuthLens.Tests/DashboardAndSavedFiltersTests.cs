using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using AuthLens.Api;

namespace AuthLens.Tests;

/// <summary>GET /api/dashboard and /api/saved-filters in the v1 shapes: real snapshot aggregates (null with a reason when a source is missing or not
/// migrated, never zero-filled) and saved-filter CRUD with v1 validation, optimistic concurrency and persistence across restarts.</summary>
public sealed class DashboardAndSavedFiltersTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-dash-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private HttpClient _client = null!;

    public Task InitializeAsync() => Start();

    private async Task Start()
    {
        _app = AuthLensHost.Build(new HostSettings { DataDirectory = Path.Combine(_root, "data"), Port = 0, AccessToken = _token, JsonConsoleLogging = false });
        await _app.StartAsync();
        _client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        _client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
    }

    private async Task Stop()
    {
        _client.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
    }

    public async Task DisposeAsync()
    {
        await Stop();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private async Task Import(string source, string csv)
    {
        var job = JsonNode.Parse(await (await _client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
        for (var i = 0; i < 200 && (string)JsonNode.Parse(await _client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
    }

    private static JsonNode Metric(JsonNode dashboard, string id) => dashboard["metrics"]!.AsArray().Single(m => (string)m!["id"]! == id)!;

    [Fact]
    public async Task Dashboard_reports_unavailable_sources_as_null_with_a_reason_and_counts_the_active_snapshots()
    {
        var empty = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard"))!;
        Assert.Null((int?)Metric(empty, "roles")["value"]);
        Assert.Equal("Source not loaded", (string?)Metric(empty, "roles")["unavailable_reason"]);
        Assert.Equal("User Access CSV not loaded", (string?)Metric(empty, "users")["unavailable_reason"]);
        Assert.Null(empty["role_distribution"]);
        Assert.Null(empty["assignment_distribution"]);
        Assert.Null(empty["review_population"]);

        await Import("roles", Csv.Roles(10));
        await Import("role_tcodes", Csv.RoleTcodes(10));
        const string active = "20000101;99991231";
        var lines = Enumerable.Range(0, 7).Select(r => $"USER0001;ZC:FI:ROLE_{r:D4};GRP_FIN;First;Last;;;;{active};;A")
            .Append("USER0001;ZC:FI:ROLE_0007;GRP_FIN;First;Last;;;;20000101;20010101;;A")   // expired
            .Append("USER0001;ZC:FI:ROLE_0008;GRP_FIN;First;Last;;;;20990101;99991231;;A")   // future
            .Append($"USER0002;ZC:FI:ROLE_0001;GRP_FIN;First;Last;;;;{active};;A");
        await Import("users", Csv.UsersHeader + "\n" + string.Join("\n", lines) + "\n");
        var dashboard = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard"))!;
        Assert.Equal(10, (int)Metric(dashboard, "roles")["value"]!);
        Assert.Equal(30, (int)Metric(dashboard, "mappings")["value"]!);
        Assert.Equal(1, (int)Metric(dashboard, "areas")["value"]!);
        Assert.Equal(2, (int)Metric(dashboard, "users")["value"]!);
        Assert.Equal(10, (int)Metric(dashboard, "assignments")["value"]!);
        Assert.Equal(2, (int)Metric(dashboard, "assigned_users")["value"]!);
        Assert.Equal(1, (int)Metric(dashboard, "expired")["value"]!);
        Assert.Equal(1, (int)Metric(dashboard, "future")["value"]!);
        Assert.Null(Metric(dashboard, "expired")["unavailable_reason"]);
        Assert.Equal(10, (int)dashboard["role_distribution"]!["FI"]!);
        Assert.Equal(1, (int)dashboard["assignment_distribution"]!["0–5"]!);
        Assert.Equal(1, (int)dashboard["assignment_distribution"]!["6–10"]!);
        Assert.Equal(0, (int)dashboard["assignment_distribution"]!["31+"]!);
        Assert.Equal(2, (int)dashboard["review_population"]!);
        // Not migrated yet: explicit null with a reason, never an estimate.
        Assert.Equal((0, 0, 2, 0), ((int)Metric(dashboard, "account_review")["value"]!, (int)Metric(dashboard, "reviewed")["value"]!, (int)Metric(dashboard, "pending")["value"]!, (int)Metric(dashboard, "outdated")["value"]!));
        Assert.Null((int?)Metric(dashboard, "position_changes")["value"]);
        Assert.Equal("Employee Directory not loaded", (string?)Metric(dashboard, "position_changes")["unavailable_reason"]);
        Assert.Equal("Employee Directory disabled", (string?)Metric(dashboard, "employees")["unavailable_reason"]);
        Assert.Equal("Enable Employee Directory in Feature Settings.", (string?)Metric(dashboard, "email_matches")["unavailable_reason"]);
        Assert.Equal("Current local snapshots only; no historical trends or effective-authorization claims.", (string)dashboard["notice"]!);
        Assert.Equal(5, dashboard["sources"]!.AsArray().Count);
    }

    [Fact]
    public async Task Dashboard_population_filters_combine_OR_within_and_AND_between_dimensions_and_scope_access_metrics()
    {
        await Import("roles", Csv.Roles(4));                                        // ROLE_0000 T000-T002, ROLE_0001 T003-T005, ROLE_0002 T006-T008
        await Import("role_tcodes", Csv.RoleTcodes(4));
        const string open = "20000101;99991231";
        await Import("users", Csv.UsersHeader + "\n" + string.Join("\n",
            $"USER0001;ZC:FI:ROLE_0000;GRP_FIN;First;Last;;{open};{open};;A",
            $"USER0001;ZC:FI:ROLE_0002;GRP_FIN;First;Last;;{open};{open};;A",
            $"USER0002;ZC:FI:ROLE_0001;GRP_HR;First;Last;;{open};{open};;S",
            $"USER0003;ZC:FI:ROLE_0002;GRP_HR;First;Last;;20000101;20010101;{open};;A") + "\n");
        async Task<JsonNode> Get(string query) => JsonNode.Parse(await _client.GetStringAsync("/api/dashboard" + query))!;
        var all = await Get("");
        Assert.Equal(3, (int)Metric(all, "users")["value"]!);
        Assert.Equal(3, (int)Metric(all, "assigned_roles")["value"]!);
        Assert.Equal(9, (int)Metric(all, "assigned_tcodes")["value"]!);
        Assert.Equal(4, (int)all["role_distribution"]!["FI"]!);                     // no population: the whole catalogue
        Assert.Null(all["population_usernames"]);

        var hr = await Get("?user_groups=GRP_HR");
        Assert.Equal(2, (int)Metric(hr, "users")["value"]!);
        Assert.Equal(2, (int)Metric(hr, "assigned_roles")["value"]!);              // ROLE_0001 and ROLE_0002 (current role validity)
        Assert.Equal(6, (int)Metric(hr, "assigned_mappings")["value"]!);
        Assert.Equal(4, (int)Metric(hr, "roles")["value"]!);                       // catalogue metrics stay global and are labelled so
        Assert.Contains("roles", hr["scope"]!["global_metrics"]!.AsArray().Select(m => (string)m!));
        Assert.Equal("population", (string)hr["scope"]!["role_distribution"]!);
        Assert.Equal(2, (int)hr["role_distribution"]!["FI"]!);
        Assert.Equal(new[] { "USER0002", "USER0003" }, hr["population_usernames"]!.AsArray().Select(u => (string)u!));
        // OR inside a dimension, AND between dimensions.
        Assert.Equal(3, (int)Metric(await Get("?user_groups=GRP_HR&user_groups=GRP_FIN"), "users")["value"]!);
        Assert.Equal(1, (int)Metric(await Get("?user_groups=GRP_HR&user_types=S"), "users")["value"]!);
        Assert.Equal(2, (int)Metric(await Get("?roles=ZC:FI:ROLE_0002"), "users")["value"]!);                     // users holding the role
        Assert.Equal(1, (int)Metric(await Get("?roles=ZC:FI:ROLE_0002&user_groups=GRP_FIN"), "users")["value"]!);
        Assert.Equal(1, (int)Metric(await Get("?tcodes=T004"), "users")["value"]!);
        // Role and transaction filters may be met by different assignments of the same user (documented user-population semantics).
        Assert.Equal(1, (int)Metric(await Get("?roles=ZC:FI:ROLE_0000&tcodes=T007"), "users")["value"]!);
        Assert.Equal(1, (int)Metric(await Get("?account_states=expired"), "users")["value"]!);
        Assert.Equal(0, (int)Metric(await Get("?user_groups=GRP_UNKNOWN"), "users")["value"]!);              // an empty population is reported, not hidden
        var options = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard/filter-options"))!;
        Assert.Contains(options["user_groups"]!.AsArray(), o => (string)o!["value"]! == "GRP_HR" && (int)o["count"]! == 2);
        Assert.Contains(options["account_states"]!.AsArray(), o => (string)o!["value"]! == "expired");
        Assert.Contains(options["tcodes"]!.AsArray(), o => (string)o!["value"]! == "T004");
        Assert.False((bool)options["directory_available"]!);
        Assert.Empty(options["departments"]!.AsArray());                           // no directory: no invented directory values
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _client.GetAsync("/api/dashboard?" + string.Join("&", Enumerable.Range(0, 201).Select(i => $"tcodes=T{i}")))).StatusCode);
    }

    [Fact]
    public async Task Dashboard_access_modes_role_types_suffixes_lock_and_governance_dimensions()
    {
        await Import("roles", Csv.Roles(4));                                        // ROLE_0000 T000-T002, ROLE_0001 T003-T005, ROLE_0002 T006-T008
        await Import("role_tcodes", Csv.RoleTcodes(4));
        const string open = "20000101;99991231";
        await Import("users", Csv.UsersHeader + "\n" + string.Join("\n",
            $"USER0001;ZC:FI:ROLE_0000;GRP_FIN;First;Last;;{open};{open};;A",
            $"USER0001;ZC:FI:ROLE_0002;GRP_FIN;First;Last;;{open};{open};;A",
            $"USER0002;ZC:FI:AP:N100;GRP_HR;First;Last;;{open};{open};X;A",              // locked; organizational suffix N100 under two stems
            $"USER0002;ZC:MM:PO:N100;GRP_HR;First;Last;;{open};{open};X;A",
            $"USER0003;ZO:MM:PLANT:PR_REL_ST_01_02:N100;GRP_HR;First;Last;;{open};20000101;20000102;;A") + "\n");   // expired release role
        async Task<JsonNode> Get(string query) => JsonNode.Parse(await _client.GetStringAsync("/api/dashboard" + query))!;
        int Users(JsonNode d) => (int)Metric(d, "users")["value"]!;
        // Population (default): role and code may come from different current assignments; matching: one assignment must carry both.
        Assert.Equal(1, Users(await Get("?roles=ZC:FI:ROLE_0000&tcodes=T007")));
        var matching = await Get("?roles=ZC:FI:ROLE_0000&tcodes=T007&access_scope=matching");
        Assert.Equal(0, Users(matching));
        Assert.Equal("matching_access", (string)matching["scope"]!["access_semantics"]!);
        var population = await Get("?roles=ZC:FI:ROLE_0000");
        Assert.Equal(2, (int)Metric(population, "assigned_roles")["value"]!);                         // the user's complete current access
        Assert.Equal(1, (int)Metric(await Get("?roles=ZC:FI:ROLE_0000&access_scope=matching"), "assigned_roles")["value"]!);   // only the matching role
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _client.GetAsync("/api/dashboard?access_scope=other")).StatusCode);
        // Role type and organizational suffix use currently valid assignments only (USER0003's release role has expired).
        Assert.Equal(0, Users(await Get("?role_types=release")));
        Assert.Equal(2, Users(await Get("?role_types=business")));
        Assert.Equal(1, Users(await Get("?org_suffixes=N100")));
        Assert.Equal(1, Users(await Get("?lock_states=locked")));
        // Governance: review status from the current Account Review evaluation; SoD risk needs enabled SoD with a matrix.
        Assert.Equal(3, Users(await Get("?review_states=pending")));
        Assert.Equal(0, Users(await Get("?review_states=completed")));
        Assert.Equal(HttpStatusCode.Conflict, (await _client.GetAsync("/api/dashboard?sod_risks=R001")).StatusCode);
        var options = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard/filter-options"))!;
        Assert.Contains(options["org_suffixes"]!.AsArray(), o => (string)o!["value"]! == "N100" && (int)o["count"]! == 1);
        Assert.DoesNotContain(options["role_types"]!.AsArray(), o => (string)o!["value"]! == "release");
        Assert.Contains(options["lock_states"]!.AsArray(), o => (string)o!["value"]! == "locked");
        Assert.Contains(options["review_states"]!.AsArray(), o => (string)o!["value"]! == "pending" && (int)o["count"]! == 3);
        Assert.False((bool)options["sod_available"]!);
        Assert.Empty(options["sod_risks"]!.AsArray());
    }

    [Fact]
    public async Task Dashboard_SoD_risk_filter_selects_users_with_current_findings_and_keeps_their_complete_access()
    {
        foreach (var source in new[] { "roles", "role_tcodes", "users", "sod" })
            await Import(source, File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "sod", "analysis", source + ".sod.txt")));
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = true;
        Assert.True((await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);
        var options = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard/filter-options"))!;
        Assert.True((bool)options["sod_available"]!);
        var risk = options["sod_risks"]!.AsArray().First()!;
        var dashboard = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard?sod_risks=" + Uri.EscapeDataString((string)risk["value"]!)))!;
        Assert.Equal((int)risk["count"]!, (int)Metric(dashboard, "users")["value"]!);
        // The SoD summary for the same population evaluates every conflict of those users (an access filter never hides a conflicting role).
        var overview = await _client.GetAsync("/api/sod/overview?sod_risks=" + Uri.EscapeDataString((string)risk["value"]!));
        Assert.Equal(HttpStatusCode.OK, overview.StatusCode);
        var all = JsonNode.Parse(await _client.GetStringAsync("/api/dashboard"))!;
        Assert.True((int)Metric(dashboard, "assigned_roles")["value"]! <= (int)Metric(all, "assigned_roles")["value"]!);
    }

    /// <summary>BUG-015: the SAP User Group heatmap (group_by=group) and its CSV follow the SoD Overview population (population=overview, the same
    /// SubjectSelection resolver as /api/sod/overview): the filtered KPI and the heatmap's distinct total agree, every selected user keeps the
    /// complete conflicts of their access, users in several groups count once in the distinct total, and no population means the global view.</summary>
    [Fact]
    public async Task SoD_group_heatmap_and_export_follow_the_overview_population()
    {
        foreach (var source in new[] { "roles", "role_tcodes", "users", "sod" })
            await Import(source, File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "sod", "analysis", source + ".sod.txt")));
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = true;
        Assert.True((await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);
        async Task<JsonNode> Get(string url) => JsonNode.Parse(await _client.GetStringAsync(url))!;
        int Users(JsonNode overview) => (int)overview["governance"]!["users_with_conflicts"]!;
        foreach (var kind in new[] { "risk", "activity" })
        {
            var globalMap = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&limit=200");
            var globalOverview = await Get("/api/sod/overview?context=current");
            Assert.Null(globalMap["population"]);                                                          // v1 contract unchanged without the parameter
            Assert.Equal(Users(globalOverview), (int)globalMap["totals"]!["users"]!);                   // unfiltered: the same population
            var unfiltered = (await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&limit=200&population=overview")).AsObject();
            Assert.Equal("global", (string)unfiltered["population"]!);                                       // no population filter: the global view
            unfiltered.Remove("population");
            Assert.Equal(globalMap.ToJsonString(), unfiltered.ToJsonString());
            var byUser = await Get($"/api/sod/matrix/{kind}?context=current&limit=200");
            var users = byUser["rows"]!.AsArray().Select(r => r!.AsObject()).ToList();
            Assert.True(users.Count >= 2, "the fixture needs at least two users with conflicts");
            var chosen = users.Take(2).ToList();
            var names = string.Join("&", chosen.Select(r => "usernames=" + Uri.EscapeDataString((string)r["user"]!)));
            var filteredOverview = await Get($"/api/sod/overview?context=current&{names}");
            var map = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&limit=200&population=overview&{names}");
            Assert.Equal("overview", (string)map["population"]!);
            Assert.Equal(2, Users(filteredOverview));
            Assert.Equal(Users(filteredOverview), (int)map["totals"]!["users"]!);                        // KPI and heatmap agree (the reported discrepancy)
            var expectedGroups = chosen.SelectMany(r => r["groups"]!.AsArray().Select(g => (string)g!)).Distinct().OrderBy(g => g, StringComparer.Ordinal).ToList();
            var rows = map["rows"]!.AsArray().Select(r => r!.AsObject()).ToList();
            if (expectedGroups.Count > 0) Assert.Equal(expectedGroups, rows.Select(r => (string)r["user"]!).Where(g => expectedGroups.Contains(g)).OrderBy(g => g, StringComparer.Ordinal).ToList());
            Assert.True(rows.Sum(r => (int)r["users"]!) >= (int)map["totals"]!["users"]!);                // group rows may add up to more than the distinct total
            // Complete conflicts: the population matrix keeps every cell of each selected user exactly as in the global matrix.
            var scopedUsers = await Get($"/api/sod/matrix/{kind}?context=current&limit=200&population=overview&{names}");
            foreach (var row in chosen)
            {
                var scoped = scopedUsers["rows"]!.AsArray().Single(r => (string)r!["user"]! == (string)row["user"]!)!;
                Assert.Equal(row["cells"]!.AsObject().Select(c => c.Key).OrderBy(k => k, StringComparer.Ordinal), scoped["cells"]!.AsObject().Select(c => c.Key).OrderBy(k => k, StringComparer.Ordinal));
            }
            foreach (var column in map["columns"]!.AsArray()) Assert.True((int)column!["users"]! <= 2);
            // The CSV export follows the same population.
            var csv = await _client.GetStringAsync($"/api/sod/matrix/{kind}/group-export?context=current&population=overview&{names}");
            var groupsInCsv = csv.Split('\n', StringSplitOptions.RemoveEmptyEntries).Skip(1).Select(l => l.Split(';')[0].Trim('"', '\r')).Distinct().ToList();   // v1 CSV: quoted, ';'
            Assert.All(groupsInCsv, g => Assert.Contains(g, rows.Select(r => (string)r["user"]!)));
            var globalCsv = await _client.GetStringAsync($"/api/sod/matrix/{kind}/group-export?context=current");
            Assert.True(csv.Length <= globalCsv.Length);
            // An empty population is empty, not global; an unknown population mode is refused.
            var empty = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&population=overview&usernames=NO_SUCH_USER_X");
            Assert.Equal(0, (int)empty["totals"]!["users"]!);
            Assert.Empty(empty["rows"]!.AsArray());
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _client.GetAsync($"/api/sod/matrix/{kind}?context=current&population=everyone")).StatusCode);   // the routes' validation status
        }
    }

    /// <summary>SOD-01: group heatmap summary returns distinct detected risks and activities per SAP user group and distinct overall totals
    /// across both risk and activity modes, current and frozen review contexts, and CSV exports without summing group counts or counting
    /// configured definitions that lack detected evidence.</summary>
    [Fact]
    public async Task SoD_group_heatmap_summary_computes_distinct_risks_and_activities_per_group_and_total()
    {
        foreach (var source in new[] { "roles", "role_tcodes", "users", "sod" })
            await Import(source, File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "sod", "analysis", source + ".sod.txt")));
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = true;
        Assert.True((await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);
        async Task<JsonNode> Get(string url) => JsonNode.Parse(await _client.GetStringAsync(url))!;

        var riskUsers = await Get("/api/sod/matrix/risk?context=current&limit=200");
        var activityUsers = await Get("/api/sod/matrix/activity?context=current&limit=200");
        var risksByUser = riskUsers["rows"]!.AsArray().ToDictionary(
            r => (string)r!["user"]!,
            r => r!["cells"]!.AsObject().Select(c => c.Key).ToHashSet(StringComparer.Ordinal),
            StringComparer.Ordinal);
        var activitiesByUser = activityUsers["rows"]!.AsArray().ToDictionary(
            r => (string)r!["user"]!,
            r => r!["cells"]!.AsObject().Select(c => c.Key).ToHashSet(StringComparer.Ordinal),
            StringComparer.Ordinal);
        var groupsByUser = riskUsers["rows"]!.AsArray().ToDictionary(
            r => (string)r!["user"]!,
            r => { var g = r!["groups"]!.AsArray().Select(x => (string)x!).ToList(); return g.Count > 0 ? g : new List<string> { "(no group)" }; },
            StringComparer.Ordinal);

        var expectedGroupUsers = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        var expectedGroupRisks = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        var expectedGroupActivities = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        var expectedGroupRiskFindings = new Dictionary<string, HashSet<(string, string)>>();
        var expectedGroupActivityFindings = new Dictionary<string, HashSet<(string, string)>>();
        var allExpectedRisks = new HashSet<string>(StringComparer.Ordinal);
        var allExpectedActivities = new HashSet<string>(StringComparer.Ordinal);
        var allExpectedRiskFindings = new HashSet<(string, string)>();
        var allExpectedActivityFindings = new HashSet<(string, string)>();
        foreach (var (user, userGroups) in groupsByUser)
        {
            var ur = risksByUser.GetValueOrDefault(user) ?? [];
            var ua = activitiesByUser.GetValueOrDefault(user) ?? [];
            allExpectedRisks.UnionWith(ur);
            allExpectedActivities.UnionWith(ua);
            foreach (var rId in ur) allExpectedRiskFindings.Add((user, rId));
            foreach (var aId in ua) allExpectedActivityFindings.Add((user, aId));
            foreach (var group in userGroups)
            {
                if (!expectedGroupUsers.TryGetValue(group, out var gu)) expectedGroupUsers[group] = gu = new(StringComparer.Ordinal);
                if (!expectedGroupRisks.TryGetValue(group, out var gr)) expectedGroupRisks[group] = gr = new(StringComparer.Ordinal);
                if (!expectedGroupActivities.TryGetValue(group, out var ga)) expectedGroupActivities[group] = ga = new(StringComparer.Ordinal);
                if (!expectedGroupRiskFindings.TryGetValue(group, out var grf)) expectedGroupRiskFindings[group] = grf = new();
                if (!expectedGroupActivityFindings.TryGetValue(group, out var gaf)) expectedGroupActivityFindings[group] = gaf = new();
                gu.Add(user);
                gr.UnionWith(ur);
                ga.UnionWith(ua);
                foreach (var rId in ur) grf.Add((user, rId));
                foreach (var aId in ua) gaf.Add((user, aId));
            }
        }

        // Reconcile Risk Findings total with SoD Overview Detected user-risk findings KPI.
        var overview = await Get("/api/sod/overview");
        Assert.Equal(allExpectedRiskFindings.Count, (int)overview["governance"]!["user_risk_findings"]!);

        foreach (var kind in new[] { "risk", "activity" })
        {
            var expectedTotalFindings = kind == "risk" ? allExpectedRiskFindings.Count : allExpectedActivityFindings.Count;

            // Without summary=true, v1 row shape has no risks/activities/findings counters.
            var legacy = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&limit=200");
            Assert.All(legacy["rows"]!.AsArray(), r => { Assert.Null(r!["risks"]); Assert.Null(r["activities"]); Assert.Null(r["findings"]); });

            // With summary=true, both risk and activity modes expose exact per-group and overall distinct counts including Findings.
            var summary = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&limit=200&summary=true");
            var rows = summary["rows"]!.AsArray().Select(r => r!.AsObject()).ToList();
            Assert.NotEmpty(rows);
            foreach (var row in rows)
            {
                var group = (string)row["user"]!;
                Assert.Equal(expectedGroupUsers[group].Count, (int)row["users"]!);
                Assert.Equal(expectedGroupRisks[group].Count, (int)row["risks"]!);
                Assert.Equal(expectedGroupActivities[group].Count, (int)row["activities"]!);
                var expectedGroupFindings = kind == "risk" ? expectedGroupRiskFindings[group].Count : expectedGroupActivityFindings[group].Count;
                Assert.Equal(expectedGroupFindings, (int)row["findings"]!);
                Assert.Equal(expectedGroupRiskFindings[group].Count, (int)row["risk_findings"]!);
                Assert.Equal(expectedGroupActivityFindings[group].Count, (int)row["activity_findings"]!);
            }
            var totals = summary["totals"]!.AsObject();
            Assert.Equal(groupsByUser.Count, (int)totals["users"]!);
            Assert.Equal(allExpectedRisks.Count, (int)totals["risks"]!);
            Assert.Equal(allExpectedActivities.Count, (int)totals["activities"]!);
            Assert.Equal(expectedTotalFindings, (int)totals["findings"]!);
            // Pagination independence: requesting limit=1 still returns the complete deduplicated totals.findings.
            var paged = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&limit=1&offset=0&summary=true");
            Assert.Equal(expectedTotalFindings, (int)paged["totals"]!["findings"]!);
            // Distinct totals must never exceed the sum of per-group counts.
            Assert.True((int)totals["risks"]! <= rows.Sum(r => (int)r["risks"]!));
            Assert.True((int)totals["activities"]! <= rows.Sum(r => (int)r["activities"]!));
            Assert.True((int)totals["findings"]! <= rows.Sum(r => (int)r["findings"]!));
            // Only detected risks are counted (never configured definitions without detected evidence).
            Assert.Equal(riskUsers["columns"]!.AsArray().Count, (int)totals["risks"]!);
            Assert.Equal(activityUsers["columns"]!.AsArray().Count, (int)totals["activities"]!);

            // Empty population returns 0 across all distinct totals including findings.
            var empty = await Get($"/api/sod/matrix/{kind}?context=current&group_by=group&summary=true&population=overview&usernames=NO_SUCH_USER_X");
            Assert.Empty(empty["rows"]!.AsArray());
            Assert.Equal(0, (int)empty["totals"]!["users"]!);
            Assert.Equal(0, (int)empty["totals"]!["risks"]!);
            Assert.Equal(0, (int)empty["totals"]!["activities"]!);
            Assert.Equal(0, (int)empty["totals"]!["findings"]!);

            // CSV export includes mode-specific per-group summary columns, FINDINGS_IN_GROUP, and DISTINCT_FINDINGS_TOTAL.
            var csv = await _client.GetStringAsync($"/api/sod/matrix/{kind}/group-export?context=current");
            var lines = csv.Split('\n', StringSplitOptions.RemoveEmptyEntries);
            var header = lines[0].Trim('\r').Split(';').Select(c => c.Trim('"')).ToArray();
            var expectedHeader = kind == "risk"
                ? new[] { "SAP_USER_GROUP", "RISK_ID", "USERS_WITH_ITEM", "USERS_IN_GROUP_WITH_ITEMS", "RISKS_IN_GROUP", "FINDINGS_IN_GROUP", "DISTINCT_USERS_TOTAL", "DISTINCT_RISKS_TOTAL", "DISTINCT_FINDINGS_TOTAL" }
                : new[] { "SAP_USER_GROUP", "ACTIVITY", "USERS_WITH_ITEM", "USERS_IN_GROUP_WITH_ITEMS", "ACTIVITIES_IN_GROUP", "FINDINGS_IN_GROUP", "DISTINCT_USERS_TOTAL", "DISTINCT_ACTIVITIES_TOTAL", "DISTINCT_FINDINGS_TOTAL" };
            Assert.Equal(expectedHeader, header);
            Assert.True(lines.Length > 1);
            var first = lines[1].Trim('\r').Split(';').Select(c => c.Trim('"')).ToArray();
            Assert.Equal(groupsByUser.Count.ToString(), first[6]);
            Assert.Equal((kind == "risk" ? allExpectedRisks.Count : allExpectedActivities.Count).ToString(), first[7]);
            Assert.Equal(expectedTotalFindings.ToString(), first[8]);
        }

        // Frozen review period context produces matching distinct summary counters including Findings.
        var periodIndex = await Get("/api/sod/periods");
        var periodPayload = new JsonObject
        {
            ["name"] = "SOD-01 Frozen Check",
            ["start"] = "2026-01-01",
            ["end"] = "2026-12-31",
            ["evaluation_date"] = "2026-06-01",
            ["expected_revision"] = (int)periodIndex["revision"]!,
        };
        var periodResp = await _client.PostAsync("/api/sod/periods", new StringContent(periodPayload.ToJsonString(), Encoding.UTF8, "application/json"));
        Assert.True(periodResp.IsSuccessStatusCode, await periodResp.Content.ReadAsStringAsync());
        var periodId = (string)JsonNode.Parse(await periodResp.Content.ReadAsStringAsync())!["period"]!["id"]!;
        var frozen = await Get($"/api/sod/matrix/risk?context={Uri.EscapeDataString(periodId)}&group_by=group&limit=200&summary=true");
        Assert.Equal(periodId, (string)frozen["period"]!["id"]!);
        Assert.Equal(groupsByUser.Count, (int)frozen["totals"]!["users"]!);
        Assert.Equal(allExpectedRisks.Count, (int)frozen["totals"]!["risks"]!);
        Assert.Equal(allExpectedActivities.Count, (int)frozen["totals"]!["activities"]!);
        Assert.Equal(allExpectedRiskFindings.Count, (int)frozen["totals"]!["findings"]!);
    }

    /// <summary>RC-UX-05: synthetic multi-risk, duplicate-role-assignment, and overlapping-SAP-group dataset verifying exact distinct (user, risk) and (user, activity) Findings calculation.</summary>
    [Fact]
    public async Task SoD_group_heatmap_findings_deduplicate_duplicate_assignments_and_overlapping_groups()
    {
        // Roles: two separate roles supply the exact same activity A1 (duplicate assignment test), plus A2 and A3 -> R1 = A1+A2, R2 = A1+A3.
        await Import("roles", string.Join("\n",
            "FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE",
            "FI,ZC:FI:ACT1_A,Activity 1 Role A,ZS:FI:1A,Activity 1A,,ZS:FI:1A",
            "FI,ZC:FI:ACT1_B,Activity 1 Role B,ZS:FI:1B,Activity 1B,,ZS:FI:1B",
            "FI,ZC:FI:ACT2,Activity 2 Role,ZS:FI:2,Activity 2,,ZS:FI:2",
            "MM,ZC:MM:ACT3,Activity 3 Role,ZS:MM:3,Activity 3,,ZS:MM:3"));
        await Import("role_tcodes", string.Join("\n",
            "EFFECTIVE_ROLE,TCODE,TTEXT",
            "ZS:FI:1A,FB60,Enter Vendor Invoice",
            "ZS:FI:1B,FB60,Enter Vendor Invoice",
            "ZS:FI:2,F110,Automatic Payment",
            "ZS:MM:3,ME21N,Create Purchase Order"));
        // U1: belongs to BOTH GRP_A and GRP_B, holds duplicate roles for A1 plus A2 and A3 -> 2 distinct risk findings (R1, R2) & 3 distinct activity findings (A1, A2, A3).
        // U2: belongs only to GRP_A, holds A1 + A2 -> 1 distinct risk finding (R1) & 2 distinct activity findings (A1, A2).
        await Import("users", string.Join("\n",
            "USERNAME,ROLE_NAME,USER_GROUP,ROLE_VALID_FROM,ROLE_VALID_TO",
            "U1,ZC:FI:ACT1_A,GRP_A,20200101,99991231",
            "U1,ZC:FI:ACT1_B,GRP_A,20200101,99991231",
            "U1,ZC:FI:ACT2,GRP_A,20200101,99991231",
            "U1,ZC:MM:ACT3,GRP_B,20200101,99991231",
            "U2,ZC:FI:ACT1_A,GRP_A,20200101,99991231",
            "U2,ZC:FI:ACT2,GRP_A,20200101,99991231"));
        await Import("sod", string.Join("\n",
            "RISK;CRITICITY;RISK_TYPE;RISK_TEXT;ACTVT1;ACTVT2;ACTIVITY_SLOT;ACTIVITY;TCODE;TTEXT",
            "R001;High;S;Invoice and Payment;AP_INV;AP_PAY;ACTVT1;AP_INV;FB60;Enter Vendor Invoice",
            "R001;High;S;Invoice and Payment;AP_INV;AP_PAY;ACTVT2;AP_PAY;F110;Automatic Payment",
            "R002;Medium;S;Invoice and PO;AP_INV;MM_PO;ACTVT1;AP_INV;FB60;Enter Vendor Invoice",
            "R002;Medium;S;Invoice and PO;AP_INV;MM_PO;ACTVT2;MM_PO;ME21N;Create Purchase Order"));
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = true;
        Assert.True((await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);
        async Task<JsonNode> Get(string url) => JsonNode.Parse(await _client.GetStringAsync(url))!;

        var riskHeat = await Get("/api/sod/matrix/risk?context=current&group_by=group&limit=200&summary=true");
        var riskRows = riskHeat["rows"]!.AsArray().ToDictionary(r => (string)r!["user"]!, r => r!.AsObject(), StringComparer.Ordinal);
        // GRP_A has U1 (R001, R002) + U2 (R001) -> 2 users, 2 distinct risks, 3 distinct (user, risk) findings (duplicate ACT1_A/ACT1_B does NOT inflate).
        Assert.Equal(2, (int)riskRows["GRP_A"]["users"]!);
        Assert.Equal(2, (int)riskRows["GRP_A"]["risks"]!);
        Assert.Equal(3, (int)riskRows["GRP_A"]["findings"]!);
        // GRP_B has U1 (R001, R002) -> 1 user, 2 distinct risks, 2 distinct (user, risk) findings.
        Assert.Equal(1, (int)riskRows["GRP_B"]["users"]!);
        Assert.Equal(2, (int)riskRows["GRP_B"]["risks"]!);
        Assert.Equal(2, (int)riskRows["GRP_B"]["findings"]!);
        // Overall deduplicated totals across overlapping GRP_A + GRP_B: 2 users, 2 risks, 3 distinct (user, risk) findings (NOT 3 + 2 = 5!).
        Assert.Equal(2, (int)riskHeat["totals"]!["users"]!);
        Assert.Equal(2, (int)riskHeat["totals"]!["risks"]!);
        Assert.Equal(3, (int)riskHeat["totals"]!["findings"]!);

        // Reconciles 1:1 with SoD Overview Detected user-risk findings KPI.
        var overview = await Get("/api/sod/overview");
        Assert.Equal(3, (int)overview["governance"]!["user_risk_findings"]!);

        // Activities mode: GRP_A has U1 (AP_INV, AP_PAY, MM_PO) + U2 (AP_INV, AP_PAY) = 5 findings; GRP_B has U1 = 3 findings; overall deduplicated = 5 findings (NOT 8).
        var actHeat = await Get("/api/sod/matrix/activity?context=current&group_by=group&limit=200&summary=true");
        var actRows = actHeat["rows"]!.AsArray().ToDictionary(r => (string)r!["user"]!, r => r!.AsObject(), StringComparer.Ordinal);
        Assert.Equal(5, (int)actRows["GRP_A"]["findings"]!);
        Assert.Equal(3, (int)actRows["GRP_B"]["findings"]!);
        Assert.Equal(5, (int)actHeat["totals"]!["findings"]!);

        // Filtered population (usernames=U2) narrows Findings cleanly to 1 risk finding / 2 activity findings.
        var filteredRisk = await Get("/api/sod/matrix/risk?context=current&group_by=group&limit=200&summary=true&population=overview&usernames=U2");
        Assert.Equal(1, (int)filteredRisk["totals"]!["users"]!);
        Assert.Equal(1, (int)filteredRisk["totals"]!["findings"]!);
        var filteredAct = await Get("/api/sod/matrix/activity?context=current&group_by=group&limit=200&summary=true&population=overview&usernames=U2");
        Assert.Equal(2, (int)filteredAct["totals"]!["findings"]!);
    }

    [Theory]
    [InlineData(0, "0–5")]
    [InlineData(5, "0–5")]
    [InlineData(6, "6–10")]
    [InlineData(20, "11–20")]
    [InlineData(21, "21–30")]
    [InlineData(31, "31+")]
    public void Assignment_bands_match_v1(int count, string band) => Assert.Equal(band, V1Dashboard.Band(count));

    private async Task<(HttpStatusCode Status, JsonNode? Body)> Save(object body)
    {
        var response = await _client.PostAsJsonAsync("/api/saved-filters", body);
        return (response.StatusCode, JsonNode.Parse(await response.Content.ReadAsStringAsync()));
    }

    /// <summary>Found during BUG-014: the "dashboard" view was accepted but had no field list, so every save failed with HTTP 500.</summary>
    [Fact]
    public async Task Every_saved_filter_view_has_a_field_list_and_dashboard_filters_save()
    {
        foreach (var view in V1SavedFilters.Views) Assert.True(V1SavedFilters.Allowed.ContainsKey(view), view);
        var (status, created) = await Save(new { name = "Dashboard G1", view = "dashboard", filters = new { user_groups = new[] { "G1" }, roles = new[] { "ZC:MM:A" }, functional_groups = new[] { "fg-1" }, usernames = new[] { "DEMO_ONE" }, access_scope = "matching" } });
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("dashboard", (string)created!["view"]!);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await Save(new { name = "Dashboard result", view = "dashboard", filters = new { users = 3 } })).Status);
    }

    [Fact]
    public async Task Saved_filters_create_update_rename_delete_and_survive_a_restart()
    {
        Assert.Empty(JsonNode.Parse(await _client.GetStringAsync("/api/saved-filters"))!["items"]!.AsArray());
        var (status, created) = await Save(new { name = "  Finance users ", view = "users", filters = new { search = "FI", groups = new[] { "GRP_FIN" }, descending = true, expired = 1 } });
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("Finance users", (string)created!["name"]!);
        Assert.Matches("^[a-f0-9]{32}$", (string)created["id"]!);
        Assert.Equal(1, (int)created["filter_schema"]!);
        Assert.Equal((string)created["created"]!, (string)created["modified"]!);
        var id = (string)created["id"]!;
        var (_, second) = await Save(new { name = "Roles", view = "roles", filters = new { search = "X" } });

        // Duplicate names are compared case-insensitively per view; the same name in another view is allowed.
        Assert.Equal(HttpStatusCode.Conflict, (await Save(new { name = "FINANCE USERS", view = "users", filters = new { } })).Status);
        Assert.Equal(HttpStatusCode.OK, (await Save(new { name = "Finance users", view = "review", filters = new { } })).Status);

        // Updates need the current modified stamp; a stale one is refused.
        var (updatedStatus, updated) = await Save(new { name = "Finance users", view = "users", filters = new { search = "CO" }, id, expected = (string)created["modified"]! });
        Assert.Equal(HttpStatusCode.OK, updatedStatus);
        Assert.Equal("CO", (string)updated!["filters"]!["search"]!);
        Assert.Equal((string)created["created"]!, (string)updated["created"]!);
        var stale = await Save(new { name = "Finance users", view = "users", filters = new { }, id, expected = (string)created["modified"]! });
        Assert.Equal(HttpStatusCode.Conflict, stale.Status);
        Assert.Equal("Saved filter changed. Reload before updating.", (string)stale.Body!["detail"]!);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await Save(new { name = "Moved", view = "roles", filters = new { }, id, expected = (string)updated["modified"]! })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Save(new { name = "Ghost", view = "users", filters = new { }, id = "0123", expected = "x" })).Status);

        // Rename keeps the filters and ignores the allow-list.
        var (_, renamed) = await Save(new { name = "Renamed", view = "users", filters = new { anything = "x" }, id, expected = (string)updated["modified"]!, rename = true });
        Assert.Equal("Renamed", (string)renamed!["name"]!);
        Assert.Equal("CO", (string)renamed["filters"]!["search"]!);

        // v1 order: a saved entry moves to the end.
        var names = JsonNode.Parse(await _client.GetStringAsync("/api/saved-filters"))!["items"]!.AsArray().Select(i => (string)i!["name"]!).ToList();
        Assert.Equal(["Roles", "Finance users", "Renamed"], names);

        await Stop();
        await Start();
        var items = JsonNode.Parse(await _client.GetStringAsync("/api/saved-filters"))!["items"]!.AsArray();
        Assert.Equal(3, items.Count);
        Assert.Equal((string)renamed["modified"]!, (string)items.Single(i => (string)i!["id"]! == id)!["modified"]!);

        var staleDelete = await _client.PostAsJsonAsync("/api/saved-filters/delete", new { id, expected = (string)created["modified"]! });
        Assert.Equal(HttpStatusCode.Conflict, staleDelete.StatusCode);
        var delete = await _client.PostAsJsonAsync("/api/saved-filters/delete", new { id, expected = (string)renamed["modified"]! });
        Assert.Equal("deleted", (string)JsonNode.Parse(await delete.Content.ReadAsStringAsync())!["status"]!);
        Assert.Equal(HttpStatusCode.NotFound, (await _client.PostAsJsonAsync("/api/saved-filters/delete", new { id, expected = "x" })).StatusCode);
        Assert.Equal(2, JsonNode.Parse(await _client.GetStringAsync("/api/saved-filters"))!["items"]!.AsArray().Count);
        Assert.NotNull(second);
    }

    [Fact]
    public async Task Saved_filter_validation_matches_v1()
    {
        async Task<JsonNode> Refused(object body)
        {
            var (status, detail) = await Save(body);
            Assert.Equal(HttpStatusCode.UnprocessableEntity, status);
            return detail!["detail"]!;
        }
        Assert.Equal("Unsupported filter fields; result datasets cannot be saved.", (string)(await Refused(new { name = "A", view = "roles", filters = new { rows = new[] { "x" } } }))!);
        Assert.Equal("extra_forbidden", (string)(await Refused(new { name = "A", view = "roles", filters = new { }, extra = 1 }))[0]!["type"]!);
        Assert.Equal("literal_error", (string)(await Refused(new { name = "A", view = "unknown", filters = new { } }))[0]!["type"]!);
        Assert.Contains("nonempty readable name", (string)(await Refused(new { name = "   ", view = "roles", filters = new { } }))[0]!["msg"]!);
        Assert.Equal("string_too_long", (string)(await Refused(new { name = new string('a', 81), view = "roles", filters = new { } }))[0]!["type"]!);
        Assert.Contains("bounded scalar", (string)(await Refused(new { name = "A", view = "roles", filters = new { search = 1.5 } }))[0]!["msg"]!);
        Assert.Contains("bounded scalar", (string)(await Refused(new { name = "A", view = "roles", filters = new { search = new { nested = 1 } } }))[0]!["msg"]!);
        Assert.Contains("too long", (string)(await Refused(new { name = "A", view = "roles", filters = new { search = new string('x', 513) } }))[0]!["msg"]!);
        Assert.Contains("too large", (string)(await Refused(new { name = "A", view = "users", filters = new { usernames = new string('é', 3000) } }))[0]!["msg"]!);
        Assert.Equal("too_long", (string)(await Refused(new { name = "A", view = "roles", filters = Enumerable.Range(0, 41).ToDictionary(i => $"k{i}", _ => "v") }))[0]!["type"]!);
        // 12 000 characters are allowed for usernames only.
        Assert.Equal(HttpStatusCode.OK, (await Save(new { name = "Many users", view = "users", filters = new { usernames = new string('U', 12000) } })).Status);
        Assert.DoesNotContain(JsonNode.Parse(await _client.GetStringAsync("/api/saved-filters"))!["items"]!.AsArray(), i => (string)i!["name"]! == "A");
    }

    [Fact]
    public async Task Python_json_length_matches_json_dumps()
    {
        // json.dumps({"a": [1, "é\n"], "b": true}) == '{"a": [1, "\\u00e9\\n"], "b": true}'
        Assert.Equal("{\"a\": [1, \"\\u00e9\\n\"], \"b\": true}", V1SavedFilters.PyJson(JsonNode.Parse("{\"a\":[1,\"é\\n\"],\"b\":true}"), ensureAscii: true));
        Assert.Equal("{\"a\": \"é\"}", V1SavedFilters.PyJson(JsonNode.Parse("{\"a\":\"é\"}"), ensureAscii: false));
        await Task.CompletedTask;
    }
}

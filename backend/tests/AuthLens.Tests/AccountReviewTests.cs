using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using AuthLens.Api;
using AuthLens.Application;
using AuthLens.Application.Accounts;
using AuthLens.Persistence;
using Microsoft.EntityFrameworkCore;

namespace AuthLens.Tests;

/// <summary>Account Review (port of account_review.py and routers/account_review.py) on the append-only, hash-chained review store, with per-user
/// attribution from v1 accounts. Synthetic users only.</summary>
public sealed class AccountReviewTests : IAsyncLifetime
{
    [Fact]
    public async Task Compatibility_reads_preserve_mixed_history_and_the_database_hash_chain()
    {
        await Import("users", Users(false));
        var snapshot = await _app.Services.GetRequiredService<SnapshotService>().GetAsync(default);
        var service = _app.Services.GetRequiredService<ReviewService>();
        await service.RecordAccountAsync("USER0001", "Investigating", new string('a', 64), "Legacy reviewer", "Synthetic legacy history", "{\"evidence_schema\":2}", snapshot.Ids.Users!.Value, _ => true);
        var session = await SignIn("reviewer1");
        var current = (string)Row(await session.Get("/api/account-review"), "USER0001")["evidence_version"]!;
        await service.RecordAccountAsync("USER0001", "No action required", current, "reviewer1", "Synthetic modern history", "{\"evidence_schema\":2}", snapshot.Ids.Users.Value, _ => true);
        async Task<string> Stored()
        {
            await using var db = await _app.Services.GetRequiredService<IDbContextFactory<AuthLensDb>>().CreateDbContextAsync();
            return System.Text.Json.JsonSerializer.Serialize(await db.ReviewDecisions.AsNoTracking().OrderBy(d => d.Id).ToListAsync());
        }
        var before = await Stored();
        Assert.False((bool)Row(await session.Get("/api/account-review?include_completed=true"), "USER0001")["stale"]!);
        Assert.Equal(1, (int)(await session.Get("/api/account-review/history/USER0001"))["total"]!);
        Assert.True((await service.VerifyChainAsync()).Ok);
        Assert.Equal(before, await Stored());
    }
    private const string Password = "Synthetic review password 123";
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-review-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private Uri _base = null!;

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings { DataDirectory = Path.Combine(_root, "data"), Port = 0, AccessToken = _token, JsonConsoleLogging = false, Authentication = AuthenticationMode.Accounts });
        await _app.StartAsync();
        _base = new Uri(_app.Urls.First());
        var store = _app.Services.GetRequiredService<AccountStore>();
        var (code, _, _) = await store.IssueAsync();
        await store.CompleteAsync(code, "admin", "Admin", Password, false);
        var admin = (await store.LoginAsync("admin", Password, "fixture")).Principal;
        await store.CreateUserAsync(admin, "reviewer1", "Reviewer One", "reviewer", Password, "all");
        await store.CreateUserAsync(admin, "viewer1", "Viewer One", "viewer", Password, "all");
    }

    public async Task DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private const string Active = "20000101;99991231";
    private static string Users(bool withSecond = true, string secondLock = "") => Csv.UsersHeader + "\n"
        + $"USER0001;ZC:FI:ROLE_0001;GRP_FIN;Ada;One;ada@example.invalid;20000101;99991231;{Active};;A\n"
        + (withSecond ? $"USER0002;ZC:FI:ROLE_0002;GRP_FIN;Bo;Two;bo@example.invalid;20000101;99991231;{Active};{secondLock};A\n" : "")
        + $"SVC0001;ZC:FI:ROLE_0001;GRP_TECH;;;;20000101;99991231;{Active};;S\n";

    private async Task Import(string source, string csv)
    {
        using var client = new HttpClient { BaseAddress = _base };
        client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        var job = JsonNode.Parse(await (await client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
        for (var i = 0; i < 200 && (string)JsonNode.Parse(await client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
    }

    private sealed class Session(HttpClient client, CookieContainer cookies)
    {
        public HttpClient Client => client;
        public async Task<HttpResponseMessage> Post(string path, object body)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
            request.Headers.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));
            if (cookies.GetCookies(client.BaseAddress)[V1Auth.CsrfCookie] is { } csrf) request.Headers.Add(V1Auth.CsrfHeader, csrf.Value);
            return await client.SendAsync(request);
        }
        public async Task<JsonNode> Get(string path) => JsonNode.Parse(await client.GetStringAsync(path))!;
    }

    [Fact]
    public async Task Data_health_is_administrator_only_while_dashboard_identity_health_is_restricted_to_administrators_and_reviewers()
    {
        // R6-01: /api/data-health and Data Sources & Configuration stay administrator-only;
        // Directory & Identity Health metrics (and coverage_total) are returned to administrators and reviewers only, and omitted for viewers.
        await Import("roles", Csv.Roles(3));
        await Import("users", Users());
        string[] health = ["email_matches", "directory_missing", "directory_ambiguous", "unresolved", "position_changes"];
        static string[] Ids(JsonNode page) => page["metrics"]!.AsArray().Select(m => (string)m!["id"]!).ToArray();

        // Viewer: forbidden from /api/data-health; receives NO identity-health metrics, NO coverage_total, NO sources, NO employees metric.
        var viewer = await SignIn("viewer1");
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.Client.GetAsync("/api/data-health")).StatusCode);
        var viewerDash = await viewer.Get("/api/dashboard");
        Assert.Empty(Ids(viewerDash).Intersect(health));
        Assert.Null(viewerDash["coverage_total"]);
        Assert.Null(viewerDash["sources"]);
        Assert.DoesNotContain("employees", Ids(viewerDash));
        Assert.Contains("account_review", Ids(viewerDash));
        Assert.Equal(HttpStatusCode.OK, (await viewer.Client.GetAsync("/api/account-review")).StatusCode);

        // Reviewer: still forbidden from /api/data-health; receives operational identity-health metrics & coverage_total, but NO sources/employees.
        var reviewer = await SignIn("reviewer1");
        Assert.Equal(HttpStatusCode.Forbidden, (await reviewer.Client.GetAsync("/api/data-health")).StatusCode);
        var reviewerDash = await reviewer.Get("/api/dashboard");
        Assert.Equal(health.Order(), Ids(reviewerDash).Intersect(health).Order());
        Assert.NotNull(reviewerDash["coverage_total"]);
        Assert.Null(reviewerDash["sources"]);
        Assert.Null(reviewerDash["last_successful_refresh"]);
        Assert.DoesNotContain("employees", Ids(reviewerDash));
        Assert.Contains("account_review", Ids(reviewerDash));
        Assert.Equal(HttpStatusCode.OK, (await reviewer.Client.GetAsync("/api/account-review")).StatusCode);

        // Administrator: full access to /api/data-health, operational identity health, sources, and employees metric.
        var admin = await SignIn("admin");
        Assert.Equal(HttpStatusCode.OK, (await admin.Client.GetAsync("/api/data-health")).StatusCode);
        var full = await admin.Get("/api/dashboard");
        Assert.Equal(health.Order(), Ids(full).Intersect(health).Order());
        Assert.NotNull(full["coverage_total"]);
        Assert.NotNull(full["sources"]);
        Assert.Contains("employees", Ids(full));
    }

    [Fact]
    public async Task Data_sources_and_configuration_are_restricted_to_administrators_while_presentation_stays_safe()
    {
        // RC-BUG-11 / STAB-02: Administrative endpoints and sensitive configuration fields are administrator-only;
        // ordinary authenticated users receive only safe runtime/presentation fields via /api/presentation,
        // keep legitimate personal actions, and never see synthetic sensitive markers in any accessible response.
        await Import("roles", Csv.Roles(3));
        await Import("users", Users());

        // Inject recognizable synthetic sensitive markers into administrative configuration (paths, import profiles, unlicensed groups).
        var admin = await SignIn("admin");
        var initialCfg = (await admin.Get("/api/configuration"))["settings"]!.AsObject();
        const string profileMarker = "SECRET_IMPORT_PROFILE_MARKER_991";
        const string groupMarker = "SECRET_UNLICENSED_GROUP_MARKER_992";
        const string pathMarker = "SECRET_LOCAL_PATH_MARKER_993";
        var markerCsv = Path.Combine(_root, $"{pathMarker}_roles.csv");
        File.WriteAllText(markerCsv, Csv.Roles(3));
        var clonedProfile = initialCfg["import_profiles"]!.AsArray()[0]!.DeepClone().AsObject();
        clonedProfile["id"] = profileMarker;
        clonedProfile["name"] = profileMarker;
        initialCfg["import_profiles"]!.AsArray().Add(clonedProfile);
        initialCfg["unlicensed_user_groups"] = new JsonArray(groupMarker);
        Assert.Equal(HttpStatusCode.OK, (await admin.Post("/api/configuration", initialCfg)).StatusCode);
        var savedRev = (int)(await admin.Get("/api/configuration"))["settings"]!["revision"]!;
        // Record a local path marker via server source validation/selection if allowed, or verify marker absence from persisted settings & lifecycle.
        _ = await admin.Post("/api/data-sources/roles/select", new { path = markerCsv, revision = savedRev, mode = "static" });

        string[] sensitiveKeys =
        [
            "data_csv_path", "user_csv_path", "sod_csv_path", "employee_csv_path", "employee_snapshot_id",
            "import_profiles", "user_import_profiles", "sod_import", "active_import", "active_user_import",
            "source_modes", "data_lifecycle", "refresh_schedule", "import_checks", "desktop",
            "session_inactivity", "unlicensed_user_groups",
        ];
        string[] adminOnlyEndpoints =
        [
            "/api/configuration", "/api/settings", "/api/diagnostics", "/api/data-health",
            "/api/data-sources/history", "/api/data-sources/roles/preview",
            "/api/data-sources/reports/abc", "/api/data-sources/reports/abc/export",
            "/api/refresh-schedule", "/api/employees/status",
            "/api/server/sources/roles", "/api/server/sources/roots",
            "/api/backups", "/api/storage/status", "/api/retention",
            "/api/functional-groups/audit",
            "/api/v1/admin/status", "/api/v1/datasets", "/api/v1/jobs/1",
        ];
        string[] safeOrdinaryEndpoints =
        [
            "/api/presentation", "/api/dashboard", "/api/roles", "/api/access/users",
            "/api/saved-filters", "/api/runtime", "/api/application-info", "/api/auth/me",
        ];

        // 1. Unauthenticated requests are rejected with 401 across both administrative and authenticated ordinary endpoints.
        using var anonymous = new HttpClient { BaseAddress = _base };
        foreach (var path in adminOnlyEndpoints.Concat(safeOrdinaryEndpoints))
            Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(path)).StatusCode);

        // 2. Non-administrators (viewer & reviewer) are forbidden from every administrative endpoint, receive sanitized payloads
        // with zero synthetic sensitive markers, and retain legitimate personal actions (theme, session continue, saved filters).
        foreach (var name in new[] { "viewer1", "reviewer1" })
        {
            var session = await SignIn(name);
            foreach (var path in adminOnlyEndpoints)
                Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync(path)).StatusCode);

            foreach (var path in safeOrdinaryEndpoints)
            {
                var resp = await session.Client.GetAsync(path);
                Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
                var raw = await resp.Content.ReadAsStringAsync();
                foreach (var marker in new[] { profileMarker, groupMarker, pathMarker })
                    Assert.DoesNotContain(marker, raw, StringComparison.OrdinalIgnoreCase);
            }

            var presentation = await session.Get("/api/presentation");
            Assert.True((bool)presentation["has_usable_data"]!);
            Assert.Null(presentation["notice"]);
            Assert.Null(presentation["error"]);
            Assert.False((bool)presentation["loading"]!);
            Assert.Null(presentation["progress"]);
            Assert.Empty(presentation["analysis"]!.AsObject());
            Assert.NotNull(presentation["data_revision"]);
            Assert.NotNull(presentation["instance_id"]);
            var safeSettings = presentation["settings"]!.AsObject();
            foreach (var required in new[] { "organization", "theme", "theme_colors", "module_overrides", "features" })
                Assert.True(safeSettings.ContainsKey(required), $"presentation.settings.{required}");
            foreach (var secret in sensitiveKeys)
                Assert.False(safeSettings.ContainsKey(secret), $"presentation.settings must not expose {secret}");

            var dashboard = await session.Get("/api/dashboard");
            Assert.Null(dashboard["sources"]);
            Assert.Null(dashboard["last_successful_refresh"]);
            if (name == "viewer1") Assert.Null(dashboard["coverage_total"]);
            else Assert.NotNull(dashboard["coverage_total"]);
            Assert.DoesNotContain("Feature Settings", dashboard.ToJsonString());
            var metricIds = dashboard["metrics"]!.AsArray().Select(m => (string)m!["id"]!).ToArray();
            Assert.DoesNotContain("employees", metricIds);
            Assert.Contains("users", metricIds);
            Assert.Contains("roles", metricIds);

            // Personal user actions remain allowed for ordinary users.
            Assert.Equal(HttpStatusCode.OK, (await session.Post("/api/auth/preferences/theme", new { theme = "dark" })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await session.Post("/api/auth/session/continue", new { })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await session.Client.GetAsync("/api/auth/sessions")).StatusCode);
        }

        // 3. Administrators retain full access to configuration, data sources, diagnostics, native datasets, and Dashboard source status.
        foreach (var path in new[]
        {
            "/api/configuration", "/api/settings", "/api/diagnostics", "/api/data-health",
            "/api/data-sources/history", "/api/refresh-schedule", "/api/employees/status",
            "/api/backups", "/api/storage/status", "/api/retention",
            "/api/functional-groups/audit", "/api/v1/datasets",
        })
        {
            var resp = await admin.Client.GetAsync(path);
            Assert.True(resp.StatusCode == HttpStatusCode.OK, $"Admin GET {path} returned {resp.StatusCode}");
        }
        // Server-mode-only routes and nonexistent refresh report IDs pass administrator authorization (never 401/403).
        foreach (var path in new[] { "/api/server/sources/roots", "/api/data-sources/reports/abc", "/api/data-sources/reports/abc/export" })
        {
            var status = (await admin.Client.GetAsync(path)).StatusCode;
            Assert.NotEqual(HttpStatusCode.Unauthorized, status);
            Assert.NotEqual(HttpStatusCode.Forbidden, status);
        }
        var adminConfig = await admin.Get("/api/configuration");
        Assert.True((bool)adminConfig["has_usable_data"]!);
        Assert.True(adminConfig["settings"]!.AsObject().ContainsKey("data_csv_path"));
        Assert.Contains(profileMarker, adminConfig.ToJsonString());
        var adminDashboard = await admin.Get("/api/dashboard");
        Assert.NotNull(adminDashboard["sources"]);
        Assert.Contains("employees", adminDashboard["metrics"]!.AsArray().Select(m => (string)m!["id"]!));
    }

    private async Task<Session> SignIn(string username)
    {
        var cookies = new CookieContainer();
        var session = new Session(new HttpClient(new HttpClientHandler { CookieContainer = cookies }) { BaseAddress = _base }, cookies);
        Assert.Equal(HttpStatusCode.OK, (await session.Post("/api/auth/login", new { username, password = Password })).StatusCode);
        return session;
    }

    private static JsonNode Row(JsonNode page, string username) => page["items"]!.AsArray().Single(r => (string)r!["username"]! == username)!;

    [Fact]
    public async Task Decisions_are_attributed_concurrency_checked_kept_as_history_and_invalidated_by_disappearance_or_evidence_change()
    {
        await Import("roles", Csv.Roles(3));
        await Import("users", Users());
        var reviewer = await SignIn("reviewer1");
        var page = await reviewer.Get("/api/account-review?include_completed=true");
        Assert.Equal(3, (int)page["summary"]!["total"]!);
        Assert.Equal(["technical"], Row(page, "SVC0001")["findings"]!.AsArray().Select(f => (string)f!));
        Assert.Equal(1, (int)page["summary"]!["requiring_review"]!);
        var exact = await reviewer.Get("/api/account-review?include_completed=true&usernames=user0002&limit=1");
        Assert.Equal(1, (int)exact["total"]!);
        Assert.Equal(1, (int)exact["summary"]!["total"]!);
        Assert.Equal("USER0002", (string)exact["items"]![0]!["username"]!);
        var row = Row(page, "USER0002");
        var evidence = (string)row["evidence_version"]!;

        // Signed-in reviewers must send the decision version they saw ('' when none); the reviewer is the account, not the text sent.
        Assert.Equal(HttpStatusCode.Conflict, (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "Investigating", reviewer = "x", rationale = "Check", evidence_version = evidence })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "Investigating", reviewer = "x", rationale = "Check", evidence_version = new string('0', 64), expected_decision = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "Delete it", reviewer = "x", rationale = "Check", evidence_version = evidence, expected_decision = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "Investigating", reviewer = "Someone Else", rationale = "Check access", evidence_version = evidence, expected_decision = "" })).StatusCode);
        var decision = Row(await reviewer.Get("/api/account-review"), "USER0002")["decision"]!;
        Assert.Equal(("reviewer1", "server-session", "Reviewer One"), ((string)decision["reviewer"]!, (string)decision["actor_identity"]!["provenance"]!, (string)decision["actor_identity"]!["display_name"]!));
        var stale = (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "No action required", reviewer = "x", rationale = "Fine", evidence_version = evidence, expected_decision = "" })).StatusCode;
        Assert.Equal(HttpStatusCode.Conflict, stale); // another decision was recorded after the version this request saw

        Assert.Equal(HttpStatusCode.OK, (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "No action required", reviewer = "x", rationale = "Confirmed with owner", evidence_version = evidence, expected_decision = (string)decision["timestamp"]! })).StatusCode);
        var queue = await reviewer.Get("/api/account-review");
        Assert.Equal(1, (int)queue["completed_hidden"]!); // a completed review leaves the default queue
        Assert.DoesNotContain(queue["items"]!.AsArray(), r => (string)r!["username"]! == "USER0002");
        var completed = Row(await reviewer.Get("/api/account-review?include_completed=true"), "USER0002");
        Assert.Equal(("completed", "No action required", 1), ((string)completed["workflow_status"]!, (string)completed["review_state"]!, (int)completed["history_count"]!));
        // COR-2: the Review decision filter matches the effective review state; a completed decision is shown when it is filtered for.
        static string[] Names(JsonNode page) => page["items"]!.AsArray().Select(r => (string)r!["username"]!).ToArray();
        var byDecision = await reviewer.Get("/api/account-review?review_states=No%20action%20required");
        Assert.Equal(["USER0002"], Names(byDecision));
        Assert.Equal((1, 0), ((int)byDecision["total"]!, (int)byDecision["completed_hidden"]!));
        Assert.Equal(["USER0002"], Names(await reviewer.Get("/api/account-review?review_states=No+action+required&review_states=Investigating")));
        Assert.DoesNotContain("USER0002", Names(await reviewer.Get("/api/account-review?review_states=Investigating&include_completed=true")));
        Assert.Contains("USER0001", Names(await reviewer.Get("/api/account-review?review_states=Needs%20review")));
        // NAV-4: the server-side review CSV carries the decision fields of the list (reviewer, time, rationale) with the formula guard.
        var csv = await reviewer.Client.GetStringAsync("/api/account-review/export?include_completed=true&columns=username&columns=review_state&columns=reviewer&columns=rationale");
        Assert.Contains("\"USER0002\",\"No action required\",\"reviewer1\",\"Confirmed with owner\"", csv);
        var history = await reviewer.Get("/api/account-review/history/USER0002");
        Assert.Equal(("Investigating", 1), ((string)history["items"]![0]!["state"]!, (int)history["total"]!));

        // Viewers cannot record decisions.
        var viewer = await SignIn("viewer1");
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.Post("/api/account-review/decision/USER0001", new { state = "Investigating", reviewer = "v", rationale = "r", evidence_version = evidence, expected_decision = "" })).StatusCode);

        // The account disappears and returns: the decision stays in history but no longer applies.
        await Import("users", Users(withSecond: false));
        await Import("users", Users());
        var returned = Row(await reviewer.Get("/api/account-review?include_completed=true"), "USER0002");
        Assert.Equal((true, "Needs review", "open"), ((bool)returned["stale"]!, (string)returned["review_state"]!, (string)returned["workflow_status"]!));
        Assert.Equal("No action required", (string)returned["decision"]!["state"]!);

        // Changed account evidence (now locked) also makes a fresh decision outdated.
        var fresh = (string)returned["evidence_version"]!;
        Assert.Equal(HttpStatusCode.OK, (await reviewer.Post("/api/account-review/decision/USER0002", new { state = "No action required", reviewer = "x", rationale = "Re-reviewed", evidence_version = fresh, expected_decision = (string)returned["decision"]!["timestamp"]! })).StatusCode);
        Assert.False((bool)Row(await reviewer.Get("/api/account-review?include_completed=true"), "USER0002")["stale"]!);
        await Import("users", Users(secondLock: "X"));
        Assert.True((bool)Row(await reviewer.Get("/api/account-review?include_completed=true"), "USER0002")["stale"]!);

        // Every decision is in the hash chain and the chain verifies.
        var chain = await _app.Services.GetRequiredService<ReviewService>().VerifyChainAsync();
        Assert.True(chain.Ok);
        Assert.Equal(3, chain.Count);
    }

    [Fact]
    public async Task Desktop_decisions_use_the_stable_profile_and_ignore_a_submitted_alias()
    {
        var data = Path.Combine(_root, "isolated-desktop");
        await using var desktop = AuthLensHost.Build(new HostSettings { DataDirectory = data, Port = 0, AccessToken = _token, Mode = HostMode.Desktop, JsonConsoleLogging = false });
        await desktop.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(desktop.Urls.First()) };
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
            client.DefaultRequestHeaders.Add("Origin", client.BaseAddress.GetLeftPart(UriPartial.Authority));
            foreach (var (source, csv) in new[] { ("roles", Csv.Roles(3)), ("users", Users()) })
            {
                var file = Path.Combine(_root, "desktop-" + source + ".csv"); File.WriteAllText(file, csv);
                var revision = (int)JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
                var imported = await client.PostAsJsonAsync($"/api/data-sources/{source}/select", new { path=file, revision, mode="static" });
                Assert.True(imported.IsSuccessStatusCode, await imported.Content.ReadAsStringAsync());
            }
            Assert.True((await client.PostAsJsonAsync("/api/reviewer-profile", new {display_name="Actual local reviewer",expected_revision=0})).IsSuccessStatusCode);
            var profile = JsonNode.Parse(await client.GetStringAsync("/api/reviewer-profile"))!;
            var row = Row(JsonNode.Parse(await client.GetStringAsync("/api/account-review"))!, "SVC0001");
            var response = await client.PostAsJsonAsync("/api/account-review/decision/SVC0001", new {state="Investigating",reviewer="Forged alias",rationale="Synthetic review",evidence_version=(string)row["evidence_version"]!,expected_decision=""});
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
            var decision = Row(JsonNode.Parse(await client.GetStringAsync("/api/account-review"))!, "SVC0001")["decision"]!;
            Assert.Equal("Actual local reviewer", (string)decision["reviewer"]!);
            Assert.Equal((string)profile["identity"]!["id"]!, (string)decision["actor_identity"]!["id"]!);
            Assert.Equal("desktop-local", (string)decision["actor_identity"]!["provenance"]!);
        }
        finally { await desktop.StopAsync(); }
    }

    [Fact]
    public async Task A_shared_access_token_is_not_a_reviewer_identity()
    {
        await Import("roles", Csv.Roles(3));
        await Import("users", Users());
        using var client = new HttpClient { BaseAddress = _base };
        client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        var row = Row(JsonNode.Parse(await client.GetStringAsync("/api/account-review"))!, "SVC0001");
        var response = await client.PostAsJsonAsync("/api/account-review/decision/SVC0001", new { state = "Investigating", reviewer = "operator", rationale = "r", evidence_version = (string)row["evidence_version"]!, expected_decision = "" });
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Contains("individual sign-in", await response.Content.ReadAsStringAsync());
    }
}

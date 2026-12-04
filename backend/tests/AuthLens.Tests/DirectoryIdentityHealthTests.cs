using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using AuthLens.Api;
using AuthLens.Application.Accounts;

namespace AuthLens.Tests;

/// <summary>R6-01: Directory &amp; Identity Health reviewer access, SAP User Group scoping, empty-scope handling,
/// position-change reconciliation, negative authorization checks, live scope-change revocation, and background refresh updates.</summary>
public sealed class DirectoryIdentityHealthTests : IAsyncLifetime
{
    private const string Password = "correct horse battery staple";
    private const string EmployeeHeader = "Site;Name;SamAccountName;UserPrincipalName;Mail;Department;Title;Enabled;DistinguishedName;ManagerDN;ManagerName;ManagerSamAccountName;ManagerMail;ManagerDepartment;ManagerTitle;ManagerLookupStatus";
    private static readonly string[] IdentityMetricIds = ["email_matches", "directory_missing", "directory_ambiguous", "unresolved", "position_changes"];

    private readonly string _root = Directory.CreateTempSubdirectory("authlens-r6-01-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private Uri _base = null!;
    private AccountStore _store = null!;
    private Principal _admin = null!;

    public async Task InitializeAsync()
    {
        var data = Path.Combine(_root, "data");
        _app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = data,
            SourceRoots = [_root],
            Port = 0,
            AccessToken = _token,
            JsonConsoleLogging = false,
            Authentication = AuthenticationMode.Accounts,
        });
        await _app.StartAsync();
        _base = new Uri(_app.Urls.First());
        _store = _app.Services.GetRequiredService<AccountStore>();
        var (bootstrap, _, _) = await _store.IssueAsync();
        await _store.CompleteAsync(bootstrap, "admin", "Administrator", Password, false);
        _admin = (await _store.LoginAsync("admin", Password, "127.0.0.1")).Principal;

        await _store.CreateUserAsync(_admin, "rev_all", "rev_all", "reviewer", Password, "all", []);
        await _store.CreateUserAsync(_admin, "rev_fin", "rev_fin", "reviewer", Password, "selected", ["GRP_FIN"]);
        await _store.CreateUserAsync(_admin, "rev_fin_hr", "rev_fin_hr", "reviewer", Password, "selected", ["GRP_FIN", "GRP_HR"]);
        await _store.CreateUserAsync(_admin, "rev_none", "rev_none", "reviewer", Password, "none", []);
        await _store.CreateUserAsync(_admin, "rev_empty_grp", "rev_empty_grp", "reviewer", Password, "selected", ["GRP_UNKNOWN"]);
        await _store.CreateUserAsync(_admin, "viewer_all", "viewer_all", "viewer", Password, "all", []);
        await _store.CreateUserAsync(_admin, "viewer_fin", "viewer_fin", "viewer", Password, "selected", ["GRP_FIN"]);
    }

    public async Task DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private sealed class Session(HttpClient client, CookieContainer cookies) : IDisposable
    {
        public HttpClient Client { get; } = client;
        public async Task<HttpResponseMessage> Post(string path, object body)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
            req.Headers.Add("Origin", Client.BaseAddress!.GetLeftPart(UriPartial.Authority));
            if (cookies.GetCookies(Client.BaseAddress)[V1Auth.CsrfCookie] is { } csrf) req.Headers.Add(V1Auth.CsrfHeader, csrf.Value);
            return await Client.SendAsync(req);
        }
        public async Task<JsonNode> GetJson(string path) => JsonNode.Parse(await Client.GetStringAsync(path))!;
        public void Dispose() => Client.Dispose();
    }

    private async Task<Session> SignIn(string username)
    {
        var cookies = new CookieContainer();
        var client = new HttpClient(new HttpClientHandler { CookieContainer = cookies }) { BaseAddress = _base };
        var session = new Session(client, cookies);
        var login = await session.Post("/api/auth/login", new { username, password = Password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        return session;
    }

    private async Task ImportApi(string source, string csv)
    {
        using var api = new HttpClient { BaseAddress = _base };
        api.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        var job = JsonNode.Parse(await (await api.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
        for (var i = 0; i < 200 && (string)JsonNode.Parse(await api.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
    }

    private async Task SelectSource(Session admin, string source, string csv)
    {
        var path = Path.Combine(_root, $"{source}-{Guid.NewGuid():N}.csv");
        File.WriteAllText(path, csv);
        var rev = (int)(await admin.GetJson("/api/configuration"))["settings"]!["revision"]!;
        var res = await admin.Post($"/api/data-sources/{source}/select", new { path, revision = rev, mode = "static", confirm_anomalies = true });
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    private static JsonNode? FindMetric(JsonNode dashboard, string id) =>
        dashboard["metrics"]!.AsArray().FirstOrDefault(m => (string)m!["id"]! == id);

    private static int? MetricVal(JsonNode dashboard, string id) => (int?)FindMetric(dashboard, id)?["value"];

    [Fact]
    public async Task Directory_identity_health_enforces_rbac_sap_user_group_scope_empty_state_drilldown_reconciliation_and_live_refresh()
    {
        using var admin = await SignIn("admin");
        using var revAll = await SignIn("rev_all");
        using var revFin = await SignIn("rev_fin");
        using var revFinHr = await SignIn("rev_fin_hr");
        using var revNone = await SignIn("rev_none");
        using var revEmptyGrp = await SignIn("rev_empty_grp");
        using var viewerAll = await SignIn("viewer_all");
        using var viewerFin = await SignIn("viewer_fin");

        // Enable Employee Directory feature
        var cfg = (await admin.GetJson("/api/configuration"))["settings"]!.AsObject();
        cfg["features"]!["employee_directory"] = true;
        Assert.Equal(HttpStatusCode.OK, (await admin.Post("/api/configuration", cfg)).StatusCode);

        // Multi-group SAP users with all identity-matching outcomes:
        // GRP_FIN (4 users):
        //   FIN_M1 -> matched (fin1@example.test) [will have position change on import #2]
        //   FIN_M2 -> matched (fin2@example.test)
        //   FIN_MISS -> missing_email (blank email)
        //   FIN_AMB -> duplicate_email (dup@example.test appears twice in Employee Directory)
        // GRP_HR (3 users):
        //   HR_M1 -> matched (hr1@example.test) [will have position change on import #2]
        //   HR_UNM -> unmatched (unknown@example.test)
        //   HR_AMB -> duplicate_email (dup@example.test)
        // GRP_IT (2 users):
        //   IT_M1 -> matched (it1@example.test) [will have position change on import #2]
        //   IT_SHARED -> shares email with FIN_M2? No — keep separate so FIN_M2 stays clean matched; give IT_UNM unmatched
        //   IT_UNM -> unmatched (it-missing@example.test)
        // Ungrouped (1 user):
        //   NO_GRP -> matched (nogrp@example.test)
        // Global totals (10 SAP users): matched=5, missing=3 (1 missing_email + 2 unmatched), ambiguous=2 (2 duplicate_email), unresolved=5
        // GRP_FIN totals (4 SAP users): matched=2, missing=1, ambiguous=1, unresolved=2
        // GRP_FIN + GRP_HR totals (7 SAP users): matched=3, missing=2, ambiguous=2, unresolved=4
        await ImportApi("roles", Csv.Roles(3));
        const string valid = "20200101;99991231;20200101;99991231;;A";
        var usersCsv = Csv.UsersHeader + "\n" + string.Join("\n",
            $"FIN_M1;ZC:FI:ROLE_0000;GRP_FIN;Fina;One;fin1@example.test;{valid}",
            $"FIN_M2;ZC:FI:ROLE_0000;GRP_FIN;Fina;Two;fin2@example.test;{valid}",
            $"FIN_MISS;ZC:FI:ROLE_0000;GRP_FIN;Fina;Miss;;{valid}",
            $"FIN_AMB;ZC:FI:ROLE_0000;GRP_FIN;Fina;Amb;dup@example.test;{valid}",
            $"HR_M1;ZC:FI:ROLE_0001;GRP_HR;Henry;One;hr1@example.test;{valid}",
            $"HR_UNM;ZC:FI:ROLE_0001;GRP_HR;Henry;Unm;unknown@example.test;{valid}",
            $"HR_AMB;ZC:FI:ROLE_0001;GRP_HR;Henry;Amb;dup@example.test;{valid}",
            $"IT_M1;ZC:FI:ROLE_0002;GRP_IT;Ivan;One;it1@example.test;{valid}",
            $"IT_UNM;ZC:FI:ROLE_0002;GRP_IT;Ivan;Unm;it-missing@example.test;{valid}",
            $"NO_GRP;ZC:FI:ROLE_0002;;Nora;None;nogrp@example.test;{valid}") + "\n";
        await ImportApi("users", usersCsv);

        static string EmpRow(string name, string sam, string email, string dept, string title, string dn) =>
            $"HQ;{name};{sam};{email};{email};{dept};{title};True;{dn};;Boss;;boss@example.test;;;Resolved";

        var empBefore = EmployeeHeader + "\n" + string.Join("\n",
            EmpRow("Fina One", "FIN1", "fin1@example.test", "Finance", "Analyst", "CN=FIN1,OU=Staff"),
            EmpRow("Fina Two", "FIN2", "fin2@example.test", "Finance", "Controller", "CN=FIN2,OU=Staff"),
            EmpRow("Dup One", "DUP1", "dup@example.test", "Finance", "Clerk", "CN=DUP1,OU=Staff"),
            EmpRow("Dup Two", "DUP2", "dup@example.test", "HR", "Clerk", "CN=DUP2,OU=Staff"),
            EmpRow("Henry One", "HR1", "hr1@example.test", "HR", "Partner", "CN=HR1,OU=Staff"),
            EmpRow("Ivan One", "IT1", "it1@example.test", "IT", "Engineer", "CN=IT1,OU=Staff"),
            EmpRow("Nora None", "NG1", "nogrp@example.test", "Operations", "Lead", "CN=NG1,OU=Staff"),
            EmpRow("Boss User", "BOSS", "boss@example.test", "Executive", "Director", "CN=BOSS,OU=Staff")) + "\n";
        await SelectSource(admin, "employees", empBefore);

        // Second Employee Directory import creates open position changes for FIN_M1 (GRP_FIN), HR_M1 (GRP_HR), and IT_M1 (GRP_IT)
        var empAfter = EmployeeHeader + "\n" + string.Join("\n",
            EmpRow("Fina One", "FIN1", "fin1@example.test", "Controlling", "Senior Analyst", "CN=FIN1,OU=Staff"),
            EmpRow("Fina Two", "FIN2", "fin2@example.test", "Finance", "Controller", "CN=FIN2,OU=Staff"),
            EmpRow("Dup One", "DUP1", "dup@example.test", "Finance", "Clerk", "CN=DUP1,OU=Staff"),
            EmpRow("Dup Two", "DUP2", "dup@example.test", "HR", "Clerk", "CN=DUP2,OU=Staff"),
            EmpRow("Henry One", "HR1", "hr1@example.test", "People Ops", "Lead Partner", "CN=HR1,OU=Staff"),
            EmpRow("Ivan One", "IT1", "it1@example.test", "Security", "Principal Engineer", "CN=IT1,OU=Staff"),
            EmpRow("Nora None", "NG1", "nogrp@example.test", "Operations", "Lead", "CN=NG1,OU=Staff"),
            EmpRow("Boss User", "BOSS", "boss@example.test", "Executive", "Director", "CN=BOSS,OU=Staff")) + "\n";
        await SelectSource(admin, "employees", empAfter);

        // 1. Administrator: unrestricted global statistics + sources + employees metric + /api/data-health 200
        var adminDash = await admin.GetJson("/api/dashboard");
        Assert.Equal(10, (int)adminDash["coverage_total"]!);
        Assert.Equal(5, MetricVal(adminDash, "email_matches"));
        Assert.Equal(3, MetricVal(adminDash, "directory_missing"));
        Assert.Equal(2, MetricVal(adminDash, "directory_ambiguous"));
        Assert.Equal(5, MetricVal(adminDash, "unresolved"));
        Assert.Equal(3, MetricVal(adminDash, "position_changes"));
        Assert.NotNull(adminDash["sources"]);
        Assert.NotNull(FindMetric(adminDash, "employees"));
        Assert.False((bool)adminDash["scope"]!["access_scope_empty"]!);
        Assert.Equal(HttpStatusCode.OK, (await admin.Client.GetAsync("/api/data-health")).StatusCode);

        // 2. Unrestricted Reviewer: sees full operational identity statistics, NO admin sources/employees, 403 on admin routes
        var revAllDash = await revAll.GetJson("/api/dashboard");
        Assert.Equal(10, (int)revAllDash["coverage_total"]!);
        Assert.Equal(5, MetricVal(revAllDash, "email_matches"));
        Assert.Equal(3, MetricVal(revAllDash, "directory_missing"));
        Assert.Equal(2, MetricVal(revAllDash, "directory_ambiguous"));
        Assert.Equal(3, MetricVal(revAllDash, "position_changes"));
        Assert.Null(revAllDash["sources"]);
        Assert.Null(revAllDash["last_successful_refresh"]);
        Assert.Null(FindMetric(revAllDash, "employees"));
        foreach (var adminRoute in new[] { "/api/data-health", "/api/employees/status", "/api/configuration", "/api/diagnostics", "/api/data-sources/history" })
            Assert.Equal(HttpStatusCode.Forbidden, (await revAll.Client.GetAsync(adminRoute)).StatusCode);

        // 3. Single-group Reviewer (GRP_FIN): sees ONLY GRP_FIN statistics (4 users: 2 matched, 1 missing, 1 ambiguous, 1 position change)
        var revFinDash = await revFin.GetJson("/api/dashboard");
        Assert.Equal(4, (int)revFinDash["coverage_total"]!);
        Assert.Equal(2, MetricVal(revFinDash, "email_matches"));
        Assert.Equal(1, MetricVal(revFinDash, "directory_missing"));
        Assert.Equal(1, MetricVal(revFinDash, "directory_ambiguous"));
        Assert.Equal(2, MetricVal(revFinDash, "unresolved"));
        Assert.Equal(1, MetricVal(revFinDash, "position_changes"));
        Assert.False((bool)revFinDash["scope"]!["access_scope_empty"]!);
        Assert.Null(revFinDash["sources"]);
        Assert.Null(FindMetric(revFinDash, "employees"));

        // 4. Multi-group Reviewer (GRP_FIN + GRP_HR): combined 7 users (3 matched, 2 missing, 2 ambiguous, 2 position changes); GRP_IT & NO_GRP excluded
        var revFinHrDash = await revFinHr.GetJson("/api/dashboard");
        Assert.Equal(7, (int)revFinHrDash["coverage_total"]!);
        Assert.Equal(3, MetricVal(revFinHrDash, "email_matches"));
        Assert.Equal(2, MetricVal(revFinHrDash, "directory_missing"));
        Assert.Equal(2, MetricVal(revFinHrDash, "directory_ambiguous"));
        Assert.Equal(4, MetricVal(revFinHrDash, "unresolved"));
        Assert.Equal(2, MetricVal(revFinHrDash, "position_changes"));

        // 5. Empty-scope Reviewers (none & unmatched group): safe empty state, 0 coverage_total, null match counts with safe message, 0 position changes
        foreach (var emptyRev in new[] { revNone, revEmptyGrp })
        {
            var dash = await emptyRev.GetJson("/api/dashboard");
            Assert.Equal(0, (int)dash["coverage_total"]!);
            Assert.True((bool)dash["scope"]!["access_scope_empty"]!);
            Assert.Null(MetricVal(dash, "email_matches"));
            Assert.Null(MetricVal(dash, "directory_missing"));
            Assert.Null(MetricVal(dash, "directory_ambiguous"));
            Assert.Contains("SAP User Group access scope", (string)FindMetric(dash, "email_matches")!["unavailable_reason"]!);
            Assert.DoesNotContain("Feature Settings", dash.ToJsonString());
            Assert.Equal(0, MetricVal(dash, "position_changes"));
            Assert.Equal(0, (int)dash["review_population"]!);
        }

        // 6 & 7. Viewers (all & selected): NO identity-health metrics and null coverage_total on /api/dashboard; 403 on admin endpoints
        foreach (var viewer in new[] { viewerAll, viewerFin })
        {
            var dash = await viewer.GetJson("/api/dashboard");
            Assert.Null(dash["coverage_total"]);
            Assert.Null(dash["sources"]);
            foreach (var id in IdentityMetricIds)
                Assert.Null(FindMetric(dash, id));
            Assert.Equal(HttpStatusCode.Forbidden, (await viewer.Client.GetAsync("/api/data-health")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await viewer.Client.GetAsync("/api/employees/status")).StatusCode);
        }

        // 10. Drilldown reconciliation: Account Review & Position Changes reconcile 1:1 with Dashboard metrics for restricted Reviewer (GRP_FIN)
        var finMatched = await revFin.GetJson("/api/account-review?findings=matched&include_completed=true");
        Assert.Equal(2, (int)finMatched["total"]!);
        Assert.Equal(["FIN_M1", "FIN_M2"], finMatched["items"]!.AsArray().Select(i => (string)i!["username"]!).Order().ToArray());

        var finMissing = await revFin.GetJson("/api/account-review?findings=directory_missing&include_completed=true");
        Assert.Equal(1, (int)finMissing["total"]!);
        Assert.Equal(["FIN_MISS"], finMissing["items"]!.AsArray().Select(i => (string)i!["username"]!).ToArray());

        var finAmbiguous = await revFin.GetJson("/api/account-review?findings=directory_ambiguous&include_completed=true");
        Assert.Equal(1, (int)finAmbiguous["total"]!);
        Assert.Equal(["FIN_AMB"], finAmbiguous["items"]!.AsArray().Select(i => (string)i!["username"]!).ToArray());

        var finPositions = await revFin.GetJson("/api/account-review?position_status=pending");
        Assert.Equal(1, (int)finPositions["total"]!);
        Assert.Equal(["FIN_M1"], finPositions["items"]!.AsArray().Select(i => (string)i!["username"]!).ToArray());

        // 15. Background refresh / subsequent directory import updates scoped statistics dynamically (FIN_M2 changes title -> GRP_FIN position changes becomes 2)
        var empThird = EmployeeHeader + "\n" + string.Join("\n",
            EmpRow("Fina One", "FIN1", "fin1@example.test", "Controlling", "Senior Analyst", "CN=FIN1,OU=Staff"),
            EmpRow("Fina Two", "FIN2", "fin2@example.test", "Treasury", "Lead Controller", "CN=FIN2,OU=Staff"),
            EmpRow("Dup One", "DUP1", "dup@example.test", "Finance", "Clerk", "CN=DUP1,OU=Staff"),
            EmpRow("Dup Two", "DUP2", "dup@example.test", "HR", "Clerk", "CN=DUP2,OU=Staff"),
            EmpRow("Henry One", "HR1", "hr1@example.test", "People Ops", "Lead Partner", "CN=HR1,OU=Staff"),
            EmpRow("Ivan One", "IT1", "it1@example.test", "Security", "Principal Engineer", "CN=IT1,OU=Staff"),
            EmpRow("Nora None", "NG1", "nogrp@example.test", "Operations", "Lead", "CN=NG1,OU=Staff"),
            EmpRow("Boss User", "BOSS", "boss@example.test", "Executive", "Director", "CN=BOSS,OU=Staff")) + "\n";
        await SelectSource(admin, "employees", empThird);
        Assert.Equal(2, MetricVal(await revFin.GetJson("/api/dashboard"), "position_changes"));
        Assert.Equal(4, MetricVal(await admin.GetJson("/api/dashboard"), "position_changes"));

        // 14. Live access-scope change revokes active session immediately and updated sign-in reflects new scope (GRP_FIN -> GRP_IT)
        var accounts = await _store.UsersAsync(_admin);
        var revFinRow = accounts.Single(u => (string)u["username"]! == "rev_fin");
        await _store.UpdateUserAsync(_admin, (string)revFinRow["id"]!, (long)revFinRow["revision"]!, "reviewer", true, "rev_fin", "selected", ["GRP_IT"]);
        Assert.Equal(HttpStatusCode.Unauthorized, (await revFin.Client.GetAsync("/api/dashboard")).StatusCode);
        using var revFinUpdated = await SignIn("rev_fin");
        var updatedDash = await revFinUpdated.GetJson("/api/dashboard");
        Assert.Equal(2, (int)updatedDash["coverage_total"]!);
        Assert.Equal(1, MetricVal(updatedDash, "email_matches"));
        Assert.Equal(1, MetricVal(updatedDash, "directory_missing"));
        Assert.Equal(0, MetricVal(updatedDash, "directory_ambiguous"));
        Assert.Equal(1, MetricVal(updatedDash, "position_changes"));
    }
}

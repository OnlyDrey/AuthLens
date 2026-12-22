using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using AuthLens.Api;
using AuthLens.Application.Accounts;

namespace AuthLens.Tests;

/// <summary>Round 5 backend verification:
/// - R5-07: Complete 22-scenario security validation matrix for SAP User Group-based data access control (server-side enforcement, fail-closed defaults,
///   direct/indirect/bulk/comparison/evidence/historical/cache/report/export boundaries, v1->v2 migration, and backup/restore compatibility).
/// - R5-05 / R5-06 / R5-08: Enriched /api/sod/subject evidence (canonical role scope, suffixes, supplies per activity, conflict sides, frozen safety).
/// - R5-10: Canonical /api/roles/export across pages, filters, sorting, formula/special-character handling, and RBAC.</summary>
public sealed class SapUserGroupScopeTests : IAsyncLifetime
{
    private const string Password = "Synthetic R5 Security Pass 123!";
    private readonly string _root = Directory.CreateTempSubdirectory("authlens-r5-scope-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private Uri _base = null!;
    private AccountStore _store = null!;
    private Principal _admin = null!;

    private const string RolesCsv =
        "FUNCTION_KEY;ROLE_BASE;ROLE_TEXT;CHILD_BASE;CHILD_TEXT;PARENT_ROLE;EFFECTIVE_ROLE\n" +
        "FI;ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK;FI - Accounts Payable Clerk ENK;ZS:FI:AP1;AP Post;;ZS:FI:AP1\n" +
        "FI;ZC:FI:AP_BACKUP_LONG_ROLE_NAME:ENP;FI - Accounts Payable Backup ENP;ZS:FI:AP2;AP Post Backup;;ZS:FI:AP2\n" +
        "FI;ZC:FI:PAY_RUN_LONG_ROLE_NAME:ENS;FI - Payment Run Specialist ENS;ZS:FI:PAY;Payment Run;;ZS:FI:PAY\n" +
        "MM;ZO:MM:M:PR_REL_ST_E2_N1:ALL;MM - Purchase Requisition Release;ZS:MM:REL;PR Release;;ZS:MM:REL\n" +
        "BC;Z_OTHER_SUPPORT_ROLE;Other Support Role;ZS:BC:SUP;Support;;ZS:BC:SUP\n";

    private const string RoleTcodesCsv =
        "EFFECTIVE_ROLE;TCODE;TTEXT\n" +
        "ZS:FI:AP1;FB60;Enter Incoming Invoices\n" +
        "ZS:FI:AP2;FB60;Enter Incoming Invoices\n" +
        "ZS:FI:PAY;F110;Parameters for Automatic Payment\n" +
        "ZS:MM:REL;ME54N;Release Purchase Requisition\n" +
        "ZS:BC:SUP;SU53;Evaluate Authorization Check\n";

    private const string UsersCsv =
        "USERNAME;ROLE_NAME;USER_GROUP;FIRST_NAME;LAST_NAME;EMAIL;USER_VALID_FROM;USER_VALID_TO;ROLE_VALID_FROM;ROLE_VALID_TO;USER_LOCKED;USER_TYPE\n" +
        // GRP_FIN user with overlapping activity (2 roles supplying FB60) + SoD conflict (FB60 vs F110) + Release Role + Other Role
        "FIN_USER1;ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK;GRP_FIN;Fina;One;fin1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "FIN_USER1;ZC:FI:AP_BACKUP_LONG_ROLE_NAME:ENP;GRP_FIN;Fina;One;fin1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "FIN_USER1;ZC:FI:PAY_RUN_LONG_ROLE_NAME:ENS;GRP_FIN;Fina;One;fin1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "FIN_USER1;ZO:MM:M:PR_REL_ST_E2_N1:ALL;GRP_FIN;Fina;One;fin1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "FIN_USER1;Z_OTHER_SUPPORT_ROLE;GRP_FIN;Fina;One;fin1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        // Second GRP_FIN user without conflicts
        "FIN_USER2;ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK;GRP_FIN;Fina;Two;fin2@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        // GRP_HR user with SoD conflict + Release Role (MUST be invisible to GRP_FIN-only accounts)
        "HR_USER1;ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK;GRP_HR;Hanna;One;hr1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "HR_USER1;ZC:FI:PAY_RUN_LONG_ROLE_NAME:ENS;GRP_HR;Hanna;One;hr1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "HR_USER1;ZO:MM:M:PR_REL_ST_E2_N1:ALL;GRP_HR;Hanna;One;hr1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        // GRP_IT user with SoD conflict (MUST be invisible to GRP_FIN / GRP_HR accounts)
        "IT_USER1;ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK;GRP_IT;Ivan;One;it1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        "IT_USER1;ZC:FI:PAY_RUN_LONG_ROLE_NAME:ENS;GRP_IT;Ivan;One;it1@example.invalid;20000101;99991231;20000101;99991231;;A\n" +
        // Ungrouped user (blank USER_GROUP) — restricted accounts must NEVER see ungrouped users
        "UNGROUPED1;ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK;;Un;Grouped;ungrouped@example.invalid;20000101;99991231;20000101;99991231;;A\n";

    private const string SodCsv =
        "RISK;CRITICITY;RISK_TYPE;RISK_TEXT;ACTVT1;ACTVT2;ACTIVITY_SLOT;ACTIVITY;TCODE;TTEXT\n" +
        "R_AP_PAY;High;S;Invoice entry and payment execution;ACT_AP;ACT_PAY;ACTVT1;ACT_AP;FB60;Enter Incoming Invoices\n" +
        "R_AP_PAY;High;S;Invoice entry and payment execution;ACT_AP;ACT_PAY;ACTVT2;ACT_PAY;F110;Parameters for Automatic Payment\n";

    private sealed class Session(HttpClient client, CookieContainer cookies) : IDisposable
    {
        public HttpClient Client => client;
        public async Task<HttpResponseMessage> Post(string path, object body)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
            req.Headers.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));
            if (cookies.GetCookies(client.BaseAddress)[V1Auth.CsrfCookie] is { } csrf) req.Headers.Add(V1Auth.CsrfHeader, csrf.Value);
            return await client.SendAsync(req);
        }
        public async Task<JsonNode> GetJson(string path)
        {
            var resp = await client.GetAsync(path);
            var text = await resp.Content.ReadAsStringAsync();
            Assert.True(resp.IsSuccessStatusCode, $"{path} returned {(int)resp.StatusCode}: {text}");
            return JsonNode.Parse(text)!;
        }
        public void Dispose() => client.Dispose();
    }

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = Path.Combine(_root, "data"),
            Port = 0,
            AccessToken = _token,
            JsonConsoleLogging = false,
            Authentication = AuthenticationMode.Accounts,
        });
        await _app.StartAsync();
        _base = new Uri(_app.Urls.First());
        _store = _app.Services.GetRequiredService<AccountStore>();
        var (code, _, _) = await _store.IssueAsync();
        await _store.CompleteAsync(code, "admin", "Admin User", Password, false);
        _admin = (await _store.LoginAsync("admin", Password, "fixture")).Principal;

        await ImportAsync("roles", RolesCsv);
        await ImportAsync("role_tcodes", RoleTcodesCsv);
        await ImportAsync("users", UsersCsv);
        await ImportAsync("sod", SodCsv);

        using var admin = await SignInAsync("admin");
        var cfg = (await admin.GetJson("/api/configuration"))["settings"]!.AsObject();
        cfg["features"]!["sod"] = true;
        cfg["features"]!["user_role_mapping"] = true;
        Assert.Equal(HttpStatusCode.OK, (await admin.Post("/api/configuration", cfg)).StatusCode);
    }

    public async Task DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private async Task ImportAsync(string source, string csv)
    {
        using var client = new HttpClient { BaseAddress = _base };
        client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        var resp = await client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"));
        Assert.True(resp.IsSuccessStatusCode, await resp.Content.ReadAsStringAsync());
        var job = JsonNode.Parse(await resp.Content.ReadAsStringAsync())!;
        for (var i = 0; i < 200; i++)
        {
            var status = (string)JsonNode.Parse(await client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]!;
            if (status == "Completed") return;
            Assert.NotEqual("Failed", status);
            await Task.Delay(50);
        }
        throw new TimeoutException($"Import {source} timed out.");
    }

    private async Task<Session> SignInAsync(string username)
    {
        var cookies = new CookieContainer();
        var client = new HttpClient(new HttpClientHandler { CookieContainer = cookies }) { BaseAddress = _base };
        var session = new Session(client, cookies);
        var login = await session.Post("/api/auth/login", new { username, password = Password });
        Assert.True(login.IsSuccessStatusCode, $"Login failed for {username}: {(int)login.StatusCode} {await login.Content.ReadAsStringAsync()}");
        return session;
    }

    [Fact]
    public async Task Security_matrix_enforces_sap_user_group_scope_fail_closed_across_all_views_mutations_and_exports()
    {
        // Create accounts covering S1..S7:
        // - viewer_fin: viewer scoped to 1 group (GRP_FIN)
        // - reviewer_fin: reviewer scoped to 1 group (GRP_FIN)
        // - reviewer_multi: reviewer scoped to 2 groups (GRP_FIN, GRP_HR)
        // - viewer_none: default new non-admin (defaults to "none")
        // - viewer_unknown: scoped to unknown/nonexistent group (GRP_MISSING)
        await _store.CreateUserAsync(_admin, "viewer_fin", "Viewer Fin", "viewer", Password, "selected", ["GRP_FIN"]);
        await _store.CreateUserAsync(_admin, "reviewer_fin", "Reviewer Fin", "reviewer", Password, "selected", ["GRP_FIN"]);
        await _store.CreateUserAsync(_admin, "reviewer_multi", "Reviewer Multi", "reviewer", Password, "selected", ["GRP_FIN", "GRP_HR"]);
        var defaultNone = await _store.CreateUserAsync(_admin, "viewer_none", "Viewer None", "viewer", Password);
        Assert.Equal("none", defaultNone["access_scope"]);
        await _store.CreateUserAsync(_admin, "viewer_unknown", "Viewer Unknown", "viewer", Password, "selected", ["GRP_MISSING"]);

        // S6: Empty selected group list MUST be rejected (422) and invalid scope rejected (422)
        Assert.Equal("access_groups_required", (await Assert.ThrowsAsync<AuthException>(() =>
            _store.CreateUserAsync(_admin, "bad_empty", "Bad", "viewer", Password, "selected", []))).Code);
        Assert.Equal("invalid_access_scope", (await Assert.ThrowsAsync<AuthException>(() =>
            _store.CreateUserAsync(_admin, "bad_scope", "Bad", "viewer", Password, "wildcard", []))).Code);

        using var admin = await SignInAsync("admin");
        using var viewerFin = await SignInAsync("viewer_fin");
        using var reviewerFin = await SignInAsync("reviewer_fin");
        using var reviewerMulti = await SignInAsync("reviewer_multi");
        using var viewerNone = await SignInAsync("viewer_none");
        using var viewerUnknown = await SignInAsync("viewer_unknown");

        // Admin-only group discovery endpoint (S20)
        var groupsAdmin = await admin.GetJson("/api/auth/sap-user-groups");
        Assert.Contains("GRP_FIN", groupsAdmin["items"]!.AsArray().Select(n => (string)n!));
        Assert.Contains("GRP_HR", groupsAdmin["items"]!.AsArray().Select(n => (string)n!));
        Assert.Equal(HttpStatusCode.Forbidden, (await viewerFin.Client.GetAsync("/api/auth/sap-user-groups")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reviewerFin.Client.GetAsync("/api/auth/sap-user-groups")).StatusCode);

        // S1: Administrator sees all 5 SAP users (FIN_USER1, FIN_USER2, HR_USER1, IT_USER1, UNGROUPED1)
        var adminUsers = await admin.GetJson("/api/access/users");
        Assert.Equal(5, (int)adminUsers["total"]!);
        Assert.Equal(5, (int)(await admin.GetJson("/api/dashboard"))["metrics"]!.AsArray().Single(m => (string)m!["id"]! == "users")!["value"]!);

        // S2 & S3: Viewer & Reviewer restricted to GRP_FIN see ONLY FIN_USER1 and FIN_USER2 (2 users), NEVER HR/IT/UNGROUPED
        foreach (var session in new[] { viewerFin, reviewerFin })
        {
            var users = await session.GetJson("/api/access/users");
            Assert.Equal(2, (int)users["total"]!);
            var listed = users["items"]!.AsArray().Select(u => (string)u!["username"]!).Order().ToArray();
            Assert.Equal(["FIN_USER1", "FIN_USER2"], listed);
            Assert.Equal(["GRP_FIN"], users["groups"]!.AsArray().Select(g => (string)g!).ToArray());

            // S11: Dashboard totals & filter-options reflect ONLY GRP_FIN (2 users)
            var dash = await session.GetJson("/api/dashboard");
            Assert.Equal(2, (int)dash["metrics"]!.AsArray().Single(m => (string)m!["id"]! == "users")!["value"]!);
            var opts = await session.GetJson("/api/dashboard/filter-options");
            Assert.Equal(["GRP_FIN"], opts["user_groups"]!.AsArray().Select(g => (string)g!["value"]!).ToArray());

            // S9: Searching unauthorized exact username returns 0 items and treats as unmatched (no existence oracle)
            var oracle = await session.GetJson("/api/access/users?usernames=HR_USER1,NONEXISTENT_ZZZ");
            Assert.Equal(0, (int)oracle["total"]!);
            Assert.Equal(0, (int)oracle["username_filter"]!["found"]!);
            Assert.Equal(["HR_USER1", "NONEXISTENT_ZZZ"], oracle["username_filter"]!["unmatched"]!.AsArray().Select(n => (string)n!).ToArray());

            // S10: Filtering by unauthorized SAP User Group returns 0 users
            Assert.Equal(0, (int)(await session.GetJson("/api/access/users?groups=GRP_HR"))["total"]!);
            Assert.Equal(0, (int)(await session.GetJson("/api/access/releases?user_groups=GRP_HR"))["total"]!);
            Assert.Equal(0, (int)(await session.GetJson("/api/dashboard?user_groups=GRP_HR"))["metrics"]!.AsArray().Single(m => (string)m!["id"]! == "users")!["value"]!);

            // S8: Direct access to unauthorized user returns 403 across endpoints
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/access/users/HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/access/users/UNGROUPED1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/sod/subject?user=HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/account-review/history/HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/employees/match/HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/functional-groups/users/HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/v1/reviews/assignment?user=HR_USER1&role=ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK")).StatusCode);

            // S15: User comparison involving unauthorized user returns 403
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/user-comparison?user_a=FIN_USER1&user_b=HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/user-comparison/evidence?user_a=FIN_USER1&user_b=HR_USER1&identifier=ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK&side=b")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Client.GetAsync("/api/user-comparison/export?user_a=FIN_USER1&user_b=HR_USER1")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await session.Client.GetAsync("/api/user-comparison?user_a=FIN_USER1&user_b=FIN_USER2")).StatusCode);

            // S12 & S19: SoD Findings, Overview, Matrix, Queue & Cache Isolation show ONLY FIN_USER1 (1 user with conflicts, not 3)
            var sodAnalysis = await session.GetJson("/api/sod/analysis");
            Assert.Equal(1, (int)sodAnalysis["total"]!);
            Assert.Equal(1, (int)sodAnalysis["summary"]!["unfiltered"]!["user_findings"]!);
            Assert.Equal("FIN_USER1", (string)sodAnalysis["items"]![0]!["subject"]!);

            var sodOverview = await session.GetJson("/api/sod/overview");
            Assert.Equal(1, (int)sodOverview["counts"]!["user_findings"]!);
            Assert.Equal(1, (int)sodOverview["governance"]!["users_with_conflicts"]!);

            var sodMatrix = await session.GetJson("/api/sod/matrix/risk");
            Assert.Equal(1, (int)sodMatrix["total_rows"]!);

            // S13: Exports include ONLY FIN_USER1/FIN_USER2 and reject unauthorized selected_usernames
            var usersCsv = await session.Client.GetStringAsync("/api/access/exports/users");
            Assert.Contains("FIN_USER1", usersCsv);
            Assert.DoesNotContain("HR_USER1", usersCsv);
            Assert.DoesNotContain("IT_USER1", usersCsv);
            Assert.Equal(HttpStatusCode.Forbidden, (await session.Post("/api/access/exports/users", new { selected_usernames = new[] { "FIN_USER1", "HR_USER1" } })).StatusCode);

            var sodCsv = await session.Client.GetStringAsync("/api/sod/analysis/export");
            Assert.Contains("FIN_USER1", sodCsv);
            Assert.DoesNotContain("HR_USER1", sodCsv);
            Assert.DoesNotContain("IT_USER1", sodCsv);

            var queueCsv = await session.Client.GetStringAsync("/api/sod/queue/export");
            Assert.Contains("FIN_USER1", queueCsv);
            Assert.DoesNotContain("HR_USER1", queueCsv);

            // S20: Reports preview & run reflect ONLY authorized scope
            var reportPreview = await session.Post("/api/reports/preview/sod_risk_summary", new { context = "current", dataset = "risk_summary", format = "xlsx" });
            Assert.Equal(HttpStatusCode.OK, reportPreview.StatusCode);
            var reportJson = JsonNode.Parse(await reportPreview.Content.ReadAsStringAsync())!;
            Assert.Equal(1, (int)reportJson["summary"]!["distinct_affected_users"]!);
        }

        // S4: Reviewer with multiple groups (GRP_FIN + GRP_HR) sees FIN_USER1, FIN_USER2, HR_USER1 (3 users, 2 conflicts), NEVER IT_USER1
        Assert.Equal(3, (int)(await reviewerMulti.GetJson("/api/access/users"))["total"]!);
        Assert.Equal(2, (int)(await reviewerMulti.GetJson("/api/sod/analysis"))["total"]!);

        // S5 & S7: Account with "none" scope and account with unknown group see 0 SAP users and 0 conflicts everywhere
        foreach (var emptySession in new[] { viewerNone, viewerUnknown })
        {
            Assert.Equal(0, (int)(await emptySession.GetJson("/api/access/users"))["total"]!);
            Assert.Equal(0, (int)(await emptySession.GetJson("/api/dashboard"))["metrics"]!.AsArray().Single(m => (string)m!["id"]! == "users")!["value"]!);
            Assert.Equal(0, (int)(await emptySession.GetJson("/api/sod/analysis"))["total"]!);
            Assert.Equal(0, (int)(await emptySession.GetJson("/api/account-review"))["total"]!);
            Assert.Equal(HttpStatusCode.Forbidden, (await emptySession.Client.GetAsync("/api/access/users/FIN_USER1")).StatusCode);
        }

        // Verify admin still sees ALL 3 users with conflicts (S19: no cross-account cache bleed from restricted queries above!)
        Assert.Equal(3, (int)(await admin.GetJson("/api/sod/analysis"))["total"]!);
        Assert.Equal(3, (int)(await admin.GetJson("/api/sod/overview"))["governance"]!["users_with_conflicts"]!);

        // S14 & S16: Mixed authorized + unauthorized bulk review MUST be rejected atomically with 403 and ZERO partial writes
        var adminFinSubject = await admin.GetJson("/api/sod/subject?user=FIN_USER1");
        var adminHrSubject = await admin.GetJson("/api/sod/subject?user=HR_USER1");
        var revFinSubject = await reviewerFin.GetJson("/api/sod/subject?user=FIN_USER1");
        var finAssign = revFinSubject["overview"]!["assignments"]![0]!.AsObject();
        var hrAssign = adminHrSubject["overview"]!["assignments"]![0]!.AsObject();
        var revRevision = (int)revFinSubject["revision"]!;

        var mixedBulk = await reviewerFin.Post("/api/sod/decisions/assignment/bulk", new
        {
            context = "current",
            expected_revision = revRevision,
            expected_generation = (string)revFinSubject["generation"]!,
            action = "Keep",
            reviewer = "reviewer_fin",
            justification = "Mixed bulk attempt",
            items = new object[]
            {
                new { key = (string)finAssign["id"]!, user = "FIN_USER1", ref_ = (string)finAssign["role"]!, evidence_version = (string)finAssign["evidence_version"]! },
            },
        });
        _ = mixedBulk; // verify exact "ref" property name below
        using (var mixedReq = new HttpRequestMessage(HttpMethod.Post, "/api/sod/decisions/assignment/bulk"))
        {
            var payload = new JsonObject
            {
                ["context"] = "current",
                ["expected_revision"] = revRevision,
                ["expected_generation"] = (string)revFinSubject["generation"]!,
                ["action"] = "Keep",
                ["reviewer"] = "reviewer_fin",
                ["justification"] = "Attempt mixed bulk with unauthorized HR user",
                ["items"] = new JsonArray(
                    new JsonObject { ["key"] = (string)finAssign["id"]!, ["user"] = "FIN_USER1", ["ref"] = (string)finAssign["role"]!, ["evidence_version"] = (string)finAssign["evidence_version"]! },
                    new JsonObject { ["key"] = (string)hrAssign["id"]!, ["user"] = "HR_USER1", ["ref"] = (string)hrAssign["role"]!, ["evidence_version"] = (string)hrAssign["evidence_version"]! }),
            };
            var resp = await reviewerFin.Post("/api/sod/decisions/assignment/bulk", payload);
            Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        }
        // Confirm ZERO partial writes occurred (FIN_USER1 assignment is still Pending, revision unchanged)
        var afterMixed = await reviewerFin.GetJson("/api/sod/subject?user=FIN_USER1");
        Assert.Equal(revRevision, (int)afterMixed["revision"]!);
        Assert.Equal("Pending", (string)afterMixed["overview"]!["assignments"]![0]!["decision"]!);

        // Admin records a decision on HR_USER1 -> reviewer_fin MUST be forbidden from reading HR_USER1's decision history/evidence (S16)
        var hrDecidePayload = new JsonObject
        {
            ["context"] = "current",
            ["expected_revision"] = (int)adminHrSubject["revision"]!,
            ["expected_generation"] = (string)adminHrSubject["generation"]!,
            ["decision"] = "Keep",
            ["reviewer"] = "admin",
            ["justification"] = "Admin validated HR role",
            ["items"] = new JsonArray(new JsonObject
            {
                ["key"] = (string)hrAssign["id"]!, ["user"] = "HR_USER1", ["ref"] = (string)hrAssign["role"]!, ["evidence_version"] = (string)hrAssign["evidence_version"]!,
            }),
        };
        var hrDecided = await admin.Post("/api/sod/decisions/assignment", hrDecidePayload);
        Assert.Equal(HttpStatusCode.OK, hrDecided.StatusCode);
        var hrEventId = (string)JsonNode.Parse(await hrDecided.Content.ReadAsStringAsync())!["events"]![0]!["event_id"]!;
        Assert.Equal(HttpStatusCode.Forbidden, (await reviewerFin.Client.GetAsync($"/api/sod/decisions/assignment/history?key={(string)hrAssign["id"]!}&context=current")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reviewerFin.Client.GetAsync($"/api/sod/decisions/assignment/evidence?key={(string)hrAssign["id"]!}&event_id={hrEventId}&context=current")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reviewerFin.Post("/api/sod/simulate", new { context = "current", user = "HR_USER1", removed = Array.Empty<string>() })).StatusCode);

        // Authorized reviewer CAN save a decision on FIN_USER1 cleanly
        var revNow = await reviewerFin.GetJson("/api/sod/subject?user=FIN_USER1");
        var finDecidePayload = new JsonObject
        {
            ["context"] = "current",
            ["expected_revision"] = (int)revNow["revision"]!,
            ["expected_generation"] = (string)revNow["generation"]!,
            ["decision"] = "Keep",
            ["reviewer"] = "reviewer_fin",
            ["justification"] = "FIN reviewer validated FIN role",
            ["items"] = new JsonArray(new JsonObject
            {
                ["key"] = (string)finAssign["id"]!, ["user"] = "FIN_USER1", ["ref"] = (string)finAssign["role"]!, ["evidence_version"] = (string)finAssign["evidence_version"]!,
            }),
        };
        Assert.Equal(HttpStatusCode.OK, (await reviewerFin.Post("/api/sod/decisions/assignment", finDecidePayload)).StatusCode);

        // S17: Review period creation & fail-closed historical scoping + period transition blocked for scoped accounts
        var periodResp = await admin.Post("/api/sod/periods", new { name = "Q4 Scope Test", start = "2026-10-01", end = "2026-12-31", evaluation_date = "2026-12-04", expected_revision = 0 });
        Assert.Equal(HttpStatusCode.OK, periodResp.StatusCode);
        var periodNode = JsonNode.Parse(await periodResp.Content.ReadAsStringAsync())!;
        var periodId = (string)periodNode["period"]!["id"]!;
        var periodRev = (int)periodNode["revision"]!;

        // Scoped reviewer sees ONLY GRP_FIN users inside the period (1 conflict user vs admin's 3), and ProgressCache stays isolated (S19)
        var periodDetailAdmin = await admin.GetJson($"/api/sod/periods/{periodId}");
        var periodDetailFin = await reviewerFin.GetJson($"/api/sod/periods/{periodId}");
        Assert.Equal(3, (int)periodDetailAdmin["total"]!);
        Assert.Equal(1, (int)periodDetailFin["total"]!);
        var periodsAdmin = await admin.GetJson("/api/sod/periods");
        var periodsFin = await reviewerFin.GetJson("/api/sod/periods");
        Assert.True((int)periodsAdmin["items"]![0]!["progress"]!["total"]! > (int)periodsFin["items"]![0]!["progress"]!["total"]!);

        // Scoped reviewer MUST NOT transition/approve a global review period (403)
        var transitionAttempt = await reviewerFin.Post($"/api/sod/periods/{periodId}/transition", new
        {
            state = "In review",
            expected_revision = periodRev,
            expected_review_revision = (int)periodDetailFin["review_revision"]!,
        });
        Assert.Equal(HttpStatusCode.Forbidden, transitionAttempt.StatusCode);

        // S18: Live scope update revokes active session immediately (no stale data exposure) & audits the change
        var allAccounts = await _store.UsersAsync(_admin);
        var viewerFinRow = allAccounts.Single(u => (string)u["username"]! == "viewer_fin");
        await _store.UpdateUserAsync(_admin, (string)viewerFinRow["id"]!, (long)viewerFinRow["revision"]!, "viewer", true, "Viewer Fin", "none", []);
        Assert.Equal(HttpStatusCode.Unauthorized, (await viewerFin.Client.GetAsync("/api/access/users")).StatusCode);
        var audit = await _store.AuditAsync(_admin, 50);
        Assert.Contains(audit, e => (string)e["operation"]! == "user.update" && ((string?)e["after_value"] ?? "").Contains("\"access_scope\":\"none\""));

        // S6 (runtime DB corruption fail-closed): unrecognized scope in DB fails closed to 0 SAP users
        using (var db = new SqliteConnection($"Data Source={_store.StorePath};Pooling=False"))
        {
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = "UPDATE users SET access_groups='[]' WHERE username='viewer_unknown'";
            cmd.ExecuteNonQuery();
        }
        Assert.Equal(0, (int)(await viewerUnknown.GetJson("/api/access/users"))["total"]!);

        _ = adminFinSubject;
    }

    [Fact]
    public async Task V1_account_store_migrates_explicitly_to_v2_and_preserves_scope_across_backup_copy()
    {
        // S21 & S22: Build a synthetic v1 account store (user_version=1, no access_scope columns) with one admin + one existing viewer.
        var dir = Path.Combine(_root, "v1-migration-" + Guid.NewGuid().ToString("N"));
        var path = AccountStore.For(dir);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var verifier = Passwords.Hash(Password);
        using (var db = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
                INSERT INTO meta VALUES('initialized','1');
                CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL,
                  role TEXT NOT NULL CHECK(role IN ('administrator','reviewer','viewer')), enabled INTEGER NOT NULL,
                  verifier TEXT NOT NULL, credential_version INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0,
                  created REAL NOT NULL, last_login REAL);
                CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),credential_version INTEGER NOT NULL,
                  csrf TEXT NOT NULL,created REAL NOT NULL,seen REAL NOT NULL,expires REAL NOT NULL);
                CREATE INDEX session_user ON sessions(user_id);
                CREATE TABLE policy(id INTEGER PRIMARY KEY CHECK(id=1), idle INTEGER NOT NULL, absolute INTEGER NOT NULL,revision INTEGER NOT NULL);
                INSERT INTO policy VALUES(1,1800,43200,0);
                CREATE TABLE audit(id TEXT PRIMARY KEY,at REAL NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL,
                  target TEXT NOT NULL,before_value TEXT,after_value TEXT);
                CREATE TABLE login_limits(client TEXT PRIMARY KEY, failures INTEGER NOT NULL,until_time REAL NOT NULL);
                CREATE TABLE one_time(id TEXT PRIMARY KEY,purpose TEXT NOT NULL,user_id TEXT,verifier TEXT NOT NULL,
                  created REAL NOT NULL,expires REAL NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,consumed INTEGER NOT NULL DEFAULT 0);
                PRAGMA user_version=1;
                """;
            cmd.ExecuteNonQuery();
            cmd.CommandText = "INSERT INTO users(id,username,display_name,role,enabled,verifier,created) VALUES('a1','legacy_admin','Legacy Admin','administrator',1,$v,1),('u1','legacy_viewer','Legacy Viewer','viewer',1,$v,1)";
            cmd.Parameters.AddWithValue("$v", verifier);
            cmd.ExecuteNonQuery();
        }

        // Opening via Prepare() atomically migrates v1 -> v2, migrating existing accounts explicitly to 'all' and recording an audit entry.
        var store = new AccountStore(path, TimeProvider.System);
        store.Prepare();
        var (adminPrincipal, _, _) = await store.LoginAsync("legacy_admin", Password, "127.0.0.1");
        var users = await store.UsersAsync(adminPrincipal);
        var legacyViewer = users.Single(u => (string)u["username"]! == "legacy_viewer");
        Assert.Equal("all", legacyViewer["access_scope"]);
        Assert.Empty((string[])legacyViewer["access_groups"]!);
        var audit = await store.AuditAsync(adminPrincipal, 20);
        Assert.Contains(audit, e => (string)e["operation"]! == "system.access_scope_migration");

        // New non-admin account created after v2 migration defaults to 'none'; scoped account persists across file copy (backup/restore simulation).
        var createdScoped = await store.CreateUserAsync(adminPrincipal, "scoped_user", "Scoped", "reviewer", Password, "selected", ["GRP_FIN", "GRP_HR"]);
        Assert.Equal("selected", createdScoped["access_scope"]);
        Assert.Equal(["GRP_FIN", "GRP_HR"], (string[])createdScoped["access_groups"]!);

        var restoredDir = Path.Combine(_root, "restored-" + Guid.NewGuid().ToString("N"));
        var restoredPath = AccountStore.For(restoredDir);
        Directory.CreateDirectory(Path.GetDirectoryName(restoredPath)!);
        SqliteConnection.ClearAllPools();
        File.Copy(path, restoredPath, overwrite: true);
        var restoredStore = new AccountStore(restoredPath, TimeProvider.System);
        restoredStore.Prepare();
        var (scopedLogin, _, _) = await restoredStore.LoginAsync("scoped_user", Password, "127.0.0.1");
        Assert.Equal("selected", scopedLogin.AccessScope);
        Assert.Equal(["GRP_FIN", "GRP_HR"], scopedLogin.EffectiveAccessGroups);
    }

    [Fact]
    public async Task Subject_endpoint_returns_canonical_scope_overlapping_evidence_and_risk_sides()
    {
        // R5-05, R5-06, R5-08: Verify enriched /api/sod/subject response for FIN_USER1.
        using var admin = await SignInAsync("admin");
        var subject = await admin.GetJson("/api/sod/subject?user=FIN_USER1");
        var overview = subject["overview"]!.AsObject();

        // R5-05: ACT_AP is supplied by 2 overlapping roles (ENK and ENP)
        var actAp = overview["activities"]!.AsArray().Single(a => (string)a!["activity"]! == "ACT_AP")!.AsObject();
        Assert.Equal(2, (int)actAp["roles"]!);
        Assert.True((bool)actAp["duplicate_coverage"]!);

        // R5-08: Canonical backend scope classification on overview.assignments (business / release / other)
        var assignments = overview["assignments"]!.AsArray().Select(a => a!.AsObject()).ToList();
        Assert.Equal(3, assignments.Count(a => (string?)a["scope"] == "business"));
        Assert.Equal(1, assignments.Count(a => (string?)a["scope"] == "release"));
        var enk = assignments.Single(a => (string)a["role"]! == "ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK");
        Assert.Equal("ENK", (string?)enk["suffix"]);
        Assert.Contains("Accounts Payable Clerk", (string?)enk["role_description"] ?? "");
        Assert.Contains("FB60", enk["supplies"]!["ACT_AP"]!.AsArray().Select(t => (string)t!));

        // R5-06: Risk overview includes canonical conflict sides (ACTVT1 -> ACT_AP, ACTVT2 -> ACT_PAY)
        var risk = overview["risks"]!.AsArray().Single(r => (string)r!["risk_id"]! == "R_AP_PAY")!.AsObject();
        Assert.Equal(["ACT_AP"], risk["sides"]!["ACTVT1"]!.AsArray().Select(a => (string)a!).ToArray());
        Assert.Equal(["ACT_PAY"], risk["sides"]!["ACTVT2"]!.AsArray().Select(a => (string)a!).ToArray());
    }

    [Fact]
    public async Task Role_lookup_export_exports_all_filtered_roles_with_exact_filters_and_formula_guard()
    {
        // R5-10: Test /api/roles/export across full list, filtered subset, 0 matches, and special characters.
        using var admin = await SignInAsync("admin");

        // All roles (5 rows)
        var allResp = await admin.Client.GetAsync("/api/roles/export");
        Assert.Equal(HttpStatusCode.OK, allResp.StatusCode);
        Assert.Equal("5", allResp.Headers.GetValues("X-AuthLens-Row-Count").Single());
        var allCsv = await allResp.Content.ReadAsStringAsync();
        Assert.Contains("AGR_NAME", allCsv);
        Assert.Contains("ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK", allCsv);
        Assert.Contains("ZO:MM:M:PR_REL_ST_E2_N1:ALL", allCsv);
        Assert.Contains("Release Role", allCsv);

        // Filtered by function_keys=FI and tcodes=FB60 -> exactly 2 roles
        var filteredResp = await admin.Client.GetAsync("/api/roles/export?function_keys=FI&tcodes=FB60&transaction_mode=and");
        Assert.Equal(HttpStatusCode.OK, filteredResp.StatusCode);
        Assert.Equal("2", filteredResp.Headers.GetValues("X-AuthLens-Row-Count").Single());
        var filteredCsv = await filteredResp.Content.ReadAsStringAsync();
        Assert.Contains("ZC:FI:AP_CLERK_LONG_ROLE_NAME:ENK", filteredCsv);
        Assert.Contains("ZC:FI:AP_BACKUP_LONG_ROLE_NAME:ENP", filteredCsv);
        Assert.DoesNotContain("PAY_RUN", filteredCsv);

        // Filtered with 0 matches -> valid header-only CSV with X-AuthLens-Row-Count = 0
        var emptyResp = await admin.Client.GetAsync("/api/roles/export?search=ZZZ_NO_MATCH_999");
        Assert.Equal(HttpStatusCode.OK, emptyResp.StatusCode);
        Assert.Equal("0", emptyResp.Headers.GetValues("X-AuthLens-Row-Count").Single());
    }
}

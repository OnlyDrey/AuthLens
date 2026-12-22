using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using AuthLens.Api;
using AuthLens.Application;
using AuthLens.Persistence;

namespace AuthLens.Tests;

/// <summary>
/// WP-G: Deterministic synthetic regression & failure-injection suite covering CR-01 through CR-28
/// for coordinated SAP refresh, pre-read stability checks, bounded transient retries, atomic SQLite
/// activation, timestamp-skew diagnostics, independent AD refresh, and security boundaries.
/// All fixtures are strictly synthetic.
/// </summary>
public sealed class CoordinatedRefreshTests
{
    private static readonly string RolesV1 = """
        FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
        MM,ZC:MM:SYN_COMP_A:,Composite A V1,ZD:MM:SYN_CHILD_A:,Child A,ZM:MM:SYN_EFF_A:,ZM:MM:SYN_EFF_A:
        FI,ZC:FI:SYN_COMP_B:,Composite B V1,ZD:FI:SYN_CHILD_B:,Child B,ZM:FI:SYN_EFF_B:,ZM:FI:SYN_EFF_B:
        """;

    private static readonly string RolesV2 = """
        FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
        MM,ZC:MM:SYN_COMP_A:,Composite A V2,ZD:MM:SYN_CHILD_A:,Child A,ZM:MM:SYN_EFF_A:,ZM:MM:SYN_EFF_A:
        FI,ZC:FI:SYN_COMP_B:,Composite B V2,ZD:FI:SYN_CHILD_B:,Child B,ZM:FI:SYN_EFF_B:,ZM:FI:SYN_EFF_B:
        SD,ZC:SD:SYN_COMP_C:,Composite C V2,ZD:SD:SYN_CHILD_C:,Child C,ZM:SD:SYN_EFF_C:,ZM:SD:SYN_EFF_C:
        """;

    private static readonly string SuffixV1 = """
        ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT
        ZC,MM,ZC:MM:SYN_COMP_A:,1000,ZC:MM:SYN_COMP_A:1000,,Composite A 1000
        ZC,FI,ZC:FI:SYN_COMP_B:,1000,ZC:FI:SYN_COMP_B:1000,,Composite B 1000
        ZO,MM,ZO:MM:SYN_REL_ONLY:,1000,ZO:MM:SYN_REL_ONLY:1000,,Release role intentionally without TCodes
        """;

    private static readonly string SuffixV2 = """
        ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT
        ZC,MM,ZC:MM:SYN_COMP_A:,1000,ZC:MM:SYN_COMP_A:1000,,Composite A 1000 V2
        ZC,FI,ZC:FI:SYN_COMP_B:,1000,ZC:FI:SYN_COMP_B:1000,,Composite B 1000 V2
        ZC,SD,ZC:SD:SYN_COMP_C:,1000,ZC:SD:SYN_COMP_C:1000,,Composite C 1000 V2
        ZO,MM,ZO:MM:SYN_REL_ONLY:,1000,ZO:MM:SYN_REL_ONLY:1000,,Release role intentionally without TCodes
        """;

    private static readonly string TcodesV1 = """
        EFFECTIVE_ROLE,TCODE,TTEXT
        ZM:MM:SYN_EFF_A:,ME21N,Create Purchase Order
        ZM:MM:SYN_EFF_A:,ME29N,Release Purchase Order
        ZM:FI:SYN_EFF_B:,FB01,Post Document
        """;

    private static readonly string TcodesV2 = """
        EFFECTIVE_ROLE,TCODE,TTEXT
        ZM:MM:SYN_EFF_A:,ME21N,Create Purchase Order
        ZM:MM:SYN_EFF_A:,ME29N,Release Purchase Order
        ZM:FI:SYN_EFF_B:,FB01,Post Document
        ZM:SD:SYN_EFF_C:,VA01,Create Sales Order
        """;

    private static readonly string SodV1 = """
        RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT
        SYN_R01,H,S,Create and release PO V1,A1,A2,ACTVT1,A1,ME21N,Create Purchase Order
        SYN_R01,H,S,Create and release PO V1,A1,A2,ACTVT2,A2,ME29N,Release Purchase Order
        """;

    private static readonly string SodV2 = """
        RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT
        SYN_R01,C,S,Create and release PO V2,A1,A2,ACTVT1,A1,ME21N,Create Purchase Order
        SYN_R01,C,S,Create and release PO V2,A1,A2,ACTVT2,A2,ME29N,Release Purchase Order
        """;

    private static string BuildUsersCsv(int count, bool includeCompC = false)
    {
        var sb = new StringBuilder();
        sb.AppendLine("USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG");
        for (var i = 1; i <= count; i++)
        {
            var u = $"SYN_U{i:D3}";
            sb.AppendLine($"{u},ZC:MM:SYN_COMP_A:1000,GRP_SYN,First{i},Last{i},{u.ToLowerInvariant()}@example.com,2025-01-01,9999-12-31,2025-01-01,9999-12-31,N,A,0,");
            sb.AppendLine($"{u},ZO:MM:SYN_REL_ONLY:1000,GRP_SYN,First{i},Last{i},{u.ToLowerInvariant()}@example.com,2025-01-01,9999-12-31,2025-01-01,9999-12-31,N,A,0,");
            if (includeCompC && i == 1)
                sb.AppendLine($"{u},ZC:SD:SYN_COMP_C:1000,GRP_SYN,First{i},Last{i},{u.ToLowerInvariant()}@example.com,2025-01-01,9999-12-31,2025-01-01,9999-12-31,N,A,0,");
        }
        return sb.ToString();
    }

    private static string BuildEmployeesCsv(int count)
    {
        var sb = new StringBuilder();
        sb.AppendLine("Site;Name;SamAccountName;UserPrincipalName;Mail;Department;Title;Enabled;DistinguishedName;ManagerDN;ManagerName;ManagerSamAccountName;ManagerMail;ManagerDepartment;ManagerTitle;ManagerLookupStatus");
        for (var i = 1; i <= count; i++)
        {
            var u = $"SYN_U{i:D3}";
            sb.AppendLine($"HQ;First{i} Last{i};{u};{u.ToLowerInvariant()}@example.com;{u.ToLowerInvariant()}@example.com;Ops;Analyst;True;CN={u},DC=example,DC=com;CN=MGR01,DC=example,DC=com;Mgr One;MGR01;mgr01@example.com;Ops;Lead;Matched");
        }
        return sb.ToString();
    }

    private sealed class Harness : IAsyncDisposable
    {
        public string Root { get; } = Directory.CreateTempSubdirectory("authlens-coord-").FullName;
        public string DataDir => Path.Combine(Root, "data");
        public string SourcesDir => Path.Combine(Root, "sources");
        public string Token { get; } = HostSettings.NewToken();
        public RefreshCoordinationOptions Options { get; }
        public WebApplication App { get; private set; } = null!;
        public HttpClient Client { get; private set; } = null!;
        public Dictionary<string, string> Paths { get; }

        public Harness(RefreshCoordinationOptions? options = null)
        {
            Directory.CreateDirectory(SourcesDir);
            Options = options ?? new RefreshCoordinationOptions
            {
                StabilityInterval = TimeSpan.FromMilliseconds(20),
                MaxTransientAttempts = 3,
                RetryDelay = TimeSpan.FromMilliseconds(25),
                MaxRetryDuration = TimeSpan.FromSeconds(5),
                SkewWarningTolerance = TimeSpan.FromMinutes(15),
            };
            Paths = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["roles"] = Path.Combine(SourcesDir, "custom_catalog.csv"),
                ["role_suffixes"] = Path.Combine(SourcesDir, "custom_suffix.csv"),
                ["role_tcodes"] = Path.Combine(SourcesDir, "custom_tcode.csv"),
                ["users"] = Path.Combine(SourcesDir, "custom_users.csv"),
                ["sod"] = Path.Combine(SourcesDir, "custom_sod.csv"),
                ["employees"] = Path.Combine(SourcesDir, "custom_ad.csv"),
            };
        }

        public async Task StartAsync(HostMode mode = HostMode.Desktop, AuthenticationMode auth = AuthenticationMode.SharedToken, Action<WebApplicationBuilder>? extra = null)
        {
            App = AuthLensHost.Build(new HostSettings
            {
                DataDirectory = DataDir,
                Port = 0,
                AccessToken = Token,
                JsonConsoleLogging = false,
                PrincipalName = "coord-admin",
                Mode = mode,
                Authentication = auth,
                SourceRoots = mode == HostMode.Server ? [SourcesDir] : [],
            }, configure: b =>
            {
                b.Services.AddSingleton(Options);
                extra?.Invoke(b);
            });
            await App.StartAsync();
            Client = new HttpClient { BaseAddress = new Uri(App.Urls.First()) };
            Client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, Token);
            Client.DefaultRequestHeaders.Add("Origin", Client.BaseAddress.GetLeftPart(UriPartial.Authority));
        }

        public async Task RestartAsync()
        {
            Client.Dispose();
            await App.StopAsync();
            await App.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            await StartAsync();
        }

        public void WriteV1Files(int userCount = 25, int employeeCount = 10, DateTime? mtimeUtc = null)
        {
            File.WriteAllText(Paths["roles"], RolesV1, new UTF8Encoding(false));
            File.WriteAllText(Paths["role_suffixes"], SuffixV1, new UTF8Encoding(false));
            File.WriteAllText(Paths["role_tcodes"], TcodesV1, new UTF8Encoding(false));
            File.WriteAllText(Paths["users"], BuildUsersCsv(userCount), new UTF8Encoding(false));
            File.WriteAllText(Paths["sod"], SodV1, new UTF8Encoding(false));
            File.WriteAllText(Paths["employees"], BuildEmployeesCsv(employeeCount), new UTF8Encoding(true));
            if (mtimeUtc is { } mt)
                foreach (var p in Paths.Values) File.SetLastWriteTimeUtc(p, mt);
        }

        public async Task SelectAllV1Async(string sodMode = "dynamic", string adMode = "dynamic")
        {
            foreach (var (src, mode) in new[] { ("roles", "dynamic"), ("role_suffixes", "dynamic"), ("role_tcodes", "dynamic"), ("users", "dynamic"), ("sod", sodMode), ("employees", adMode) })
            {
                var rev = (int)JsonNode.Parse(await Client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
                var resp = await Client.PostAsJsonAsync($"/api/data-sources/{src}/select", new { path = Paths[src], revision = rev, mode, confirm_anomalies = true });
                Assert.True(resp.IsSuccessStatusCode, $"{src}: {await resp.Content.ReadAsStringAsync()}");
            }
            var cfg = JsonNode.Parse(await Client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            cfg["features"]!["sod"] = true;
            cfg["features"]!["employee_directory"] = true;
            var saved = await Client.PostAsJsonAsync("/api/configuration", cfg);
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        }

        public async Task<JsonObject> RefreshAsync()
        {
            var resp = await Client.PostAsync("/api/refresh", null);
            var text = await resp.Content.ReadAsStringAsync();
            Assert.True(resp.IsSuccessStatusCode, text);
            return JsonNode.Parse(text)!.AsObject();
        }

        public async Task<Dictionary<string, Dataset>> ActiveDatasetsAsync()
        {
            await using var db = await App.Services.GetRequiredService<IDbContextFactory<AuthLensDb>>().CreateDbContextAsync();
            return await db.Datasets.AsNoTracking().Where(d => d.Status == DatasetStatus.Active).ToDictionaryAsync(d => d.Source);
        }

        public async ValueTask DisposeAsync()
        {
            Client?.Dispose();
            if (App is not null)
            {
                await App.StopAsync();
                await App.DisposeAsync();
            }
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(Root, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task CR01_CR02_CR14_CR24_CR25_CR27_Coordinated_activation_unchanged_fast_path_partial_changes_ZO_and_empty_COL_FLAG()
    {
        await using var h = new Harness();
        await h.StartAsync();
        var t0 = new DateTime(2026, 12, 14, 9, 0, 0, DateTimeKind.Utc);
        h.WriteV1Files(userCount: 25, mtimeUtc: t0);

        // CR-27, CR-24 (ZO unmapped without TCodes), CR-25 (empty COL_FLAG = 100% Direct): first-time onboarding works cleanly.
        await h.SelectAllV1Async();
        var activeBefore = await h.ActiveDatasetsAsync();
        Assert.Equal(6, activeBefore.Count);

        // CR-02: All sources unchanged -> fast path, zero new revisions.
        var unchanged = await h.RefreshAsync();
        Assert.Equal("unchanged", (string)unchanged["refresh"]!["status"]!);
        Assert.Equal("unchanged", (string)unchanged["refresh"]!["coordinated_sap"]!["status"]!);
        var activeAfterUnchanged = await h.ActiveDatasetsAsync();
        foreach (var src in Sources.SapGroup) Assert.Equal(activeBefore[src].Id, activeAfterUnchanged[src].Id);

        // CR-01: All 5 SAP sources change together -> activated atomically with one shared ActivatedUtc timestamp.
        var t1 = t0.AddMinutes(1);
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_suffixes"], SuffixV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_tcodes"], TcodesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(26, includeCompC: true), new UTF8Encoding(false));
        File.WriteAllText(h.Paths["sod"], SodV2, new UTF8Encoding(false));
        foreach (var src in Sources.SapGroup) File.SetLastWriteTimeUtc(h.Paths[src], t1);

        var activated = await h.RefreshAsync();
        Assert.Equal("changed", (string)activated["refresh"]!["status"]!);
        var coord = activated["refresh"]!["coordinated_sap"]!;
        Assert.Equal("activated", (string)coord["status"]!);
        Assert.Equal(5, coord["activated_sources"]!.AsArray().Count);
        Assert.Equal("inferred_within_window", (string)coord["generation_consistency"]!);
        var activeV2 = await h.ActiveDatasetsAsync();
        var stamps = Sources.SapGroup.Select(s => activeV2[s].ActivatedUtc).Distinct().ToList();
        Assert.Single(stamps); // All 5 SAP datasets committed at the exact same atomic timestamp!
        Assert.Equal(3, (int)activated["cached_roles"]!);

        // CR-24 & CR-25: ZO roles stay visible in user access and empty COL_FLAG stays Direct with zero false-positive errors.
        var u1Detail = JsonNode.Parse(await h.Client.GetStringAsync("/api/access/users/SYN_U001"))!;
        Assert.Equal(3, (int)u1Detail["total"]!);
        Assert.All(u1Detail["items"]!.AsArray(), item => Assert.Equal("direct", (string)item!["assignment_origin"]!));
        Assert.Contains(u1Detail["items"]!.AsArray(), item => (string)item!["role_name"]! == "ZO:MM:SYN_REL_ONLY:1000");

        // CR-14: Only 2 SAP sources change (roles + users) while 3 stay unchanged -> unchanged sources reuse existing active dataset IDs.
        File.WriteAllText(h.Paths["roles"], RolesV2.Replace("Composite C V2", "Composite C V3"), new UTF8Encoding(false));
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(27, includeCompC: true), new UTF8Encoding(false));
        foreach (var src in Sources.SapGroup) File.SetLastWriteTimeUtc(h.Paths[src], t1.AddSeconds(20));

        var partialChange = await h.RefreshAsync();
        Assert.Equal("activated", (string)partialChange["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.Equal(["roles", "users"], partialChange["refresh"]!["coordinated_sap"]!["activated_sources"]!.AsArray().Select(n => (string)n!).Order().ToList());
        var activeV3 = await h.ActiveDatasetsAsync();
        Assert.NotEqual(activeV2["roles"].Id, activeV3["roles"].Id);
        Assert.NotEqual(activeV2["users"].Id, activeV3["users"].Id);
        Assert.Equal(activeV2["role_suffixes"].Id, activeV3["role_suffixes"].Id);
        Assert.Equal(activeV2["role_tcodes"].Id, activeV3["role_tcodes"].Id);
        Assert.Equal(activeV2["sod"].Id, activeV3["sod"].Id);
    }

    [Fact]
    public async Task CR03_CR07_CR08_CR09_CR10_CR21_Coordinated_hold_on_failures_and_recovery_without_partial_activation()
    {
        await using var h = new Harness();
        await h.StartAsync();
        var t0 = new DateTime(2026, 12, 14, 9, 0, 0, DateTimeKind.Utc);
        h.WriteV1Files(userCount: 25, mtimeUtc: t0);
        await h.SelectAllV1Async();
        var baseline = await h.ActiveDatasetsAsync();

        // Prepare valid changes to roles & role_tcodes that MUST NOT activate when another SAP source fails!
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_tcodes"], TcodesV2, new UTF8Encoding(false));

        // CR-03: Missing users file -> roles & role_tcodes held, ZERO partial activation.
        File.Delete(h.Paths["users"]);
        var rMissing = await h.RefreshAsync();
        Assert.Equal("held", (string)rMissing["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.True((bool)rMissing["refresh"]!["coordinated_sap"]!["previous_preserved"]!);
        Assert.Equal("held", (string)rMissing["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "roles")!["status"]!);
        Assert.Equal("missing", (string)rMissing["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "users")!["category"]!);
        var afterMissing = await h.ActiveDatasetsAsync();
        foreach (var src in Sources.SapGroup) Assert.Equal(baseline[src].Id, afterMissing[src].Id);

        // CR-07: Malformed CSV in users -> coordinated hold, ZERO partial activation.
        File.WriteAllText(h.Paths["users"], "USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG\nBROKEN_ONLY_TWO_COLS,X", new UTF8Encoding(false));
        var rMalformed = await h.RefreshAsync();
        Assert.Equal("held", (string)rMalformed["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.Equal("malformed_csv", (string)rMalformed["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "users")!["category"]!);
        Assert.Equal(baseline["roles"].Id, (await h.ActiveDatasetsAsync())["roles"].Id);

        // CR-08: Missing required SoD column values -> deterministic failure (1 attempt, zero retries), actionable schema message, coordinated hold.
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(25), new UTF8Encoding(false));
        File.WriteAllText(h.Paths["sod"], "RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT\nSYN_R01,H,,,A1,A2,ACTVT1,A1,ME21N,Create PO\n", new UTF8Encoding(false));
        var rHeaders = await h.RefreshAsync();
        var sodRes = rHeaders["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "sod")!;
        Assert.Equal("headers", (string)sodRes["category"]!);
        Assert.Equal(1, (int)sodRes["attempts"]!); // Deterministic failure never wastes retries!
        Assert.Contains("RISK_TYPE", (string)sodRes["message"]!);
        Assert.Contains("RISK_TEXT", (string)sodRes["message"]!);
        Assert.DoesNotContain("SYN_R01", (string)sodRes["message"]!);
        Assert.Equal("held", (string)rHeaders["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.Equal(baseline["roles"].Id, (await h.ActiveDatasetsAsync())["roles"].Id);

        // CR-09: Large valid-looking partial export drop in users (25 -> 5 = -80%) -> anomaly holds users AND prevents roles/role_tcodes from activating!
        File.WriteAllText(h.Paths["sod"], SodV1, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(5), new UTF8Encoding(false));
        var rAnomaly = await h.RefreshAsync();
        Assert.Equal("needs_confirmation", (string)rAnomaly["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "users")!["category"]!);
        Assert.Equal("held", (string)rAnomaly["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.Equal(baseline["roles"].Id, (await h.ActiveDatasetsAsync())["roles"].Id);
        Assert.Equal(baseline["role_tcodes"].Id, (await h.ActiveDatasetsAsync())["role_tcodes"].Id);

        // CR-10 & CR-21: Valid-looking partial export within anomaly threshold (25 -> 22 = -12%, below 30%) activates cleanly on recovery,
        // and diagnostics explicitly carry the limitation_note rather than claiming guaranteed completeness.
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(22), new UTF8Encoding(false));
        var rRecovered = await h.RefreshAsync();
        Assert.Equal("activated", (string)rRecovered["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.Contains("inferred", (string)rRecovered["refresh"]!["coordinated_sap"]!["limitation_note"]!);
        var afterRecovery = await h.ActiveDatasetsAsync();
        Assert.NotEqual(baseline["roles"].Id, afterRecovery["roles"].Id);
        Assert.NotEqual(baseline["role_tcodes"].Id, afterRecovery["role_tcodes"].Id);
        Assert.NotEqual(baseline["users"].Id, afterRecovery["users"].Id);
    }

    [Fact]
    public async Task CR04_CR05_CR06_Bounded_retry_for_locked_source_stability_mutation_and_staging_mutation()
    {
        await using var h = new Harness();
        await h.StartAsync();
        h.WriteV1Files(userCount: 25);
        await h.SelectAllV1Async();
        var baseline = await h.ActiveDatasetsAsync();

        // CR-04a: Persistently locked file exhausts bounded retries (3 attempts), classifies source_in_use, holds changed roles.
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        using (new FileStream(h.Paths["role_suffixes"], FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        {
            var rLocked = await h.RefreshAsync();
            var sufRes = rLocked["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_suffixes")!;
            Assert.Equal("source_in_use", (string)sufRes["category"]!);
            Assert.Equal(3, (int)sufRes["attempts"]!);
            Assert.Equal("held", (string)rLocked["refresh"]!["coordinated_sap"]!["status"]!);
            Assert.Equal(baseline["roles"].Id, (await h.ActiveDatasetsAsync())["roles"].Id);
        }

        // CR-05: Source mutates during stability check on attempt 1 -> retries and succeeds on attempt 2!
        var stabilityMutations = 0;
        h.Options.OnStabilityCheck = (src, attempt) =>
        {
            if (src == "role_tcodes" && attempt == 1 && Interlocked.Increment(ref stabilityMutations) == 1)
                File.WriteAllText(h.Paths["role_tcodes"], TcodesV2, new UTF8Encoding(false));
        };
        var rStab = await h.RefreshAsync();
        h.Options.OnStabilityCheck = null;
        var tcRes = rStab["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_tcodes")!;
        Assert.Equal("updated", (string)tcRes["status"]!);
        Assert.Equal(2, (int)tcRes["attempts"]!);
        Assert.Equal("activated", (string)rStab["refresh"]!["coordinated_sap"]!["status"]!);

        // CR-06: Source mutates right before staging copy (signature mismatch) on attempt 1 -> CopyStableSource detects source_changed, retries and succeeds on attempt 2!
        var stageMutations = 0;
        h.Options.OnBeforeStageCopy = (src, attempt) =>
        {
            if (src == "roles" && attempt == 1 && Interlocked.Increment(ref stageMutations) == 1)
                File.WriteAllText(h.Paths["roles"], RolesV2.Replace("Composite A V2", "Composite A Mutated"), new UTF8Encoding(false));
        };
        var rStage = await h.RefreshAsync();
        h.Options.OnBeforeStageCopy = null;
        var roleRes = rStage["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "roles")!;
        Assert.Equal("updated", (string)roleRes["status"]!);
        Assert.Equal(2, (int)roleRes["attempts"]!);
        Assert.Equal("activated", (string)rStage["refresh"]!["coordinated_sap"]!["status"]!);
    }

    [Fact]
    public async Task CR11_CR12_CR13_Timestamp_skew_policy_and_mixed_static_dynamic_sources()
    {
        await using var h = new Harness();
        await h.StartAsync();
        var t0 = new DateTime(2026, 12, 14, 9, 0, 0, DateTimeKind.Utc);
        h.WriteV1Files(userCount: 25, mtimeUtc: t0);
        // CR-13: Mix Static SoD (older file!) with 4 Dynamic SAP sources.
        await h.SelectAllV1Async(sodMode: "static", adMode: "static");
        File.SetLastWriteTimeUtc(h.Paths["sod"], t0.AddDays(-10));

        // CR-12 & CR-13: Dynamic SAP sources within 2 minutes -> no blocking, mixed_static_dynamic clearly indicated, old Static SoD ignored in skew.
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.SetLastWriteTimeUtc(h.Paths["roles"], t0.AddMinutes(2));
        File.SetLastWriteTimeUtc(h.Paths["role_suffixes"], t0.AddMinutes(1));
        File.SetLastWriteTimeUtc(h.Paths["role_tcodes"], t0.AddMinutes(1));
        File.SetLastWriteTimeUtc(h.Paths["users"], t0);

        var rMixed = await h.RefreshAsync();
        var coordMixed = rMixed["refresh"]!["coordinated_sap"]!;
        Assert.Equal("activated", (string)coordMixed["status"]!);
        Assert.Equal("ok", (string)coordMixed["skew_status"]!);
        Assert.Equal("mixed_static_dynamic", (string)coordMixed["generation_consistency"]!);

        // CR-11a: Default warning-only policy with 45-minute dynamic SAP skew -> warns without blocking.
        File.WriteAllText(h.Paths["roles"], RolesV1, new UTF8Encoding(false));
        File.SetLastWriteTimeUtc(h.Paths["roles"], t0.AddMinutes(45));
        File.SetLastWriteTimeUtc(h.Paths["users"], t0);
        var rWarn = await h.RefreshAsync();
        var coordWarn = rWarn["refresh"]!["coordinated_sap"]!;
        Assert.Equal("activated", (string)coordWarn["status"]!);
        Assert.Equal("warning", (string)coordWarn["skew_status"]!);
        Assert.Equal("warning_timestamp_skew", (string)coordWarn["generation_consistency"]!);
        Assert.Contains("45m", (string)coordWarn["skew_message"]!);

        // Verify diagnostics & Data Health expose the skew warning cleanly (path-free!).
        var health = JsonNode.Parse(await h.Client.GetStringAsync("/api/data-health"))!;
        Assert.Equal("warning", (string)health["coordinated_refresh"]!["skew_status"]!);
        var diagExport = await h.Client.GetStringAsync("/api/diagnostics/export");
        Assert.Contains("warning_timestamp_skew", diagExport);
        Assert.DoesNotContain(h.SourcesDir.Replace("\\", "\\\\"), diagExport);

        // CR-11b: Configured blocking skew policy (30m) holds coordinated activation when dynamic skew is 45m.
        var beforeBlocked = await h.ActiveDatasetsAsync();
        h.Options.SkewBlockTolerance = TimeSpan.FromMinutes(30);
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.SetLastWriteTimeUtc(h.Paths["roles"], t0.AddMinutes(45));
        var rBlocked = await h.RefreshAsync();
        var coordBlocked = rBlocked["refresh"]!["coordinated_sap"]!;
        Assert.Equal("held", (string)coordBlocked["status"]!);
        Assert.Equal("blocked", (string)coordBlocked["skew_status"]!);
        Assert.True((bool)coordBlocked["previous_preserved"]!);
        Assert.Equal(beforeBlocked["roles"].Id, (await h.ActiveDatasetsAsync())["roles"].Id);
    }

    [Fact]
    public async Task CR15_CR16_CR17_Independent_AD_refresh_concurrency_serialization_and_cancellation()
    {
        await using var h = new Harness();
        await h.StartAsync();
        h.WriteV1Files(userCount: 25, employeeCount: 10);
        await h.SelectAllV1Async(adMode: "dynamic");
        var baseline = await h.ActiveDatasetsAsync();

        // CR-15: SAP fails (users missing) while AD Employee Directory updates (10 -> 12 employees) -> AD activates independently while SAP stays preserved!
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.Delete(h.Paths["users"]);
        File.WriteAllText(h.Paths["employees"], BuildEmployeesCsv(12), new UTF8Encoding(true));
        var rAdIndep = await h.RefreshAsync();
        Assert.Equal("held", (string)rAdIndep["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.Equal("updated", (string)rAdIndep["refresh"]!["coordinated_sap"]!["employees_independent"]!["status"]!);
        var afterAd = await h.ActiveDatasetsAsync();
        Assert.Equal(baseline["roles"].Id, afterAd["roles"].Id);
        Assert.NotEqual(baseline["employees"].Id, afterAd["employees"].Id);
        Assert.Equal(12, afterAd["employees"].RecordCount);
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(25), new UTF8Encoding(false));

        // CR-16: Overlapping manual & scheduled refresh while DataLoadGate is held -> 409 on manual, "skipped" on scheduler!
        var gate = h.App.Services.GetRequiredService<DataLoadGate>();
        await gate.Loading.WaitAsync();
        try
        {
            var busyManual = await h.Client.PostAsync("/api/refresh", null);
            Assert.Equal(HttpStatusCode.Conflict, busyManual.StatusCode);

            var cfg = JsonNode.Parse(await h.Client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            cfg["refresh_schedule"] = new JsonObject { ["enabled"] = true, ["mode"] = "cron", ["cron"] = "*/15 * * * *", ["time"] = "06:00", ["timezone"] = "UTC" };
            Assert.Equal(HttpStatusCode.OK, (await h.Client.PostAsJsonAsync("/api/configuration", cfg)).StatusCode);
            var scheduler = h.App.Services.GetServices<IHostedService>().OfType<RefreshScheduler>().Single();
            var now = new DateTimeOffset(2026, 12, 14, 10, 1, 0, TimeSpan.Zero);
            Assert.Equal("idle", await scheduler.TickAsync(now, CancellationToken.None));
            Assert.Equal("skipped", await scheduler.TickAsync(now.AddMinutes(15), CancellationToken.None));
        }
        finally
        {
            gate.Loading.Release();
        }

        // CR-17: Cancellation during stability/staging preserves active datasets cleanly and removes staging files.
        h.Options.StabilityInterval = TimeSpan.FromSeconds(5);
        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(100));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => V1Refresh.RunAsync(h.App.Services, "cancel-test", cts.Token));
        h.Options.StabilityInterval = TimeSpan.FromMilliseconds(20);
        Assert.Equal(baseline["roles"].Id, (await h.ActiveDatasetsAsync())["roles"].Id);
        var leftoverDirs = Directory.Exists(Path.Combine(h.DataDir, "uploads"))
            ? Directory.GetDirectories(Path.Combine(h.DataDir, "uploads"), "coord-*")
            : [];
        Assert.Empty(leftoverDirs);
    }

    [Fact]
    public async Task CR18_CR19_CR20_CR22_CR23_Atomic_rollback_restart_recovery_concurrent_reads_and_historical_integrity()
    {
        await using var h = new Harness();
        await h.StartAsync();
        h.WriteV1Files(userCount: 25);
        await h.SelectAllV1Async();
        var baseline = await h.ActiveDatasetsAsync();

        // Record a real SoD assignment decision (CR-22) and capture a frozen Review Period (CR-23).
        var subj = JsonNode.Parse(await h.Client.GetStringAsync("/api/sod/subject?user=SYN_U001"))!;
        var asgn = subj["overview"]!["assignments"]!.AsArray().First(a => (string)a!["role"]! == "ZC:MM:SYN_COMP_A:1000")!;
        var asgnKey = (string)asgn["id"]!;
        var decResp = await h.Client.PostAsJsonAsync("/api/sod/decisions/assignment", new
        {
            expected_revision = (int)subj["revision"]!,
            expected_generation = (string)subj["generation"]!,
            decision = "Keep",
            justification = "Synthetic CR-22 preservation check",
            items = new[] { new { key = asgnKey, user = "SYN_U001", @ref = "ZC:MM:SYN_COMP_A:1000", evidence_version = (string)asgn["evidence_version"]! } },
        });
        Assert.True(decResp.IsSuccessStatusCode, await decResp.Content.ReadAsStringAsync());

        var pIdx = JsonNode.Parse(await h.Client.GetStringAsync("/api/sod/periods"))!;
        var pResp = await h.Client.PostAsJsonAsync("/api/sod/periods", new { name = "CR-23 Period 1", start = "2026-12-01", end = "2026-12-31", evaluation_date = "2026-12-14", expected_revision = (int)pIdx["revision"]! });
        Assert.True(pResp.IsSuccessStatusCode, await pResp.Content.ReadAsStringAsync());
        var periodId = (string)JsonNode.Parse(await pResp.Content.ReadAsStringAsync())!["period"]!["id"]!;

        // Prepare V2 changes across all 5 SAP sources.
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_suffixes"], SuffixV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_tcodes"], TcodesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(26, includeCompC: true), new UTF8Encoding(false));
        File.WriteAllText(h.Paths["sod"], SodV2, new UTF8Encoding(false));

        // CR-18: Inject failure inside the atomic activation transaction -> complete rollback!
        h.Options.BeforeAtomicCommit = (_, _) => throw new IOException("Simulated failure inside atomic commit");
        var rRollback = await h.RefreshAsync();
        h.Options.BeforeAtomicCommit = null;
        Assert.Equal("failed", (string)rRollback["refresh"]!["coordinated_sap"]!["status"]!);
        Assert.True((bool)rRollback["refresh"]!["coordinated_sap"]!["previous_preserved"]!);
        var afterRollback = await h.ActiveDatasetsAsync();
        foreach (var src in Sources.SapGroup) Assert.Equal(baseline[src].Id, afterRollback[src].Id);

        // CR-19: Restart application after interrupted activation -> consistent active dataset restored (zero partial V2 rows).
        await h.RestartAsync();
        var afterRestart = await h.ActiveDatasetsAsync();
        foreach (var src in Sources.SapGroup) Assert.Equal(baseline[src].Id, afterRestart[src].Id);
        Assert.Equal(2, JsonNode.Parse(await h.Client.GetStringAsync("/api/roles"))!.AsArray().Count);

        // CR-20: Concurrent application reads during real atomic 5-source activation NEVER observe mixed V1/V2 generations!
        var refreshTask = h.RefreshAsync();
        var readTasks = Enumerable.Range(0, 12).Select(async _ =>
        {
            var dash = JsonNode.Parse(await h.Client.GetStringAsync("/api/dashboard"))!;
            var metrics = dash["metrics"]!.AsArray().ToDictionary(m => (string)m!["id"]!, m => (int?)m!["value"]);
            // Either V1 (2 roles, 25 users) OR V2 (3 roles, 26 users) — NEVER mixed (e.g., 3 roles with 25 users or 2 roles with 26 users)!
            var pair = (metrics["roles"], metrics["users"]);
            Assert.True(pair is (2, 25) or (3, 26), $"Observed partially activated mixed generation: roles={pair.Item1}, users={pair.Item2}");
        }).ToList();
        await Task.WhenAll(readTasks);
        var activated = await refreshTask;
        Assert.Equal("activated", (string)activated["refresh"]!["coordinated_sap"]!["status"]!);

        // CR-22 & CR-23: Historical review decision and captured Review Period remain intact after coordinated activation!
        var subjAfter = JsonNode.Parse(await h.Client.GetStringAsync("/api/sod/subject?user=SYN_U001"))!;
        var asgnAfter = subjAfter["overview"]!["assignments"]!.AsArray().First(a => (string)a!["id"]! == asgnKey)!;
        Assert.Equal("Keep", (string)asgnAfter["decision"]!);
        var periodDetails = JsonNode.Parse(await h.Client.GetStringAsync($"/api/sod/periods/{periodId}"))!;
        Assert.Equal(25, (int)periodDetails["captured_population"]!);
    }

    [Fact]
    public async Task CR26_CR28_Individual_SAP_operations_and_source_authorization_boundaries()
    {
        await using var h = new Harness();
        await h.StartAsync(mode: HostMode.Server);
        h.WriteV1Files(userCount: 25);
        await h.SelectAllV1Async();

        // First run a verified coordinated refresh.
        var rCoord = await h.RefreshAsync();
        Assert.Equal("unchanged", (string)rCoord["refresh"]!["coordinated_sap"]!["status"]!);

        // CR-26: Individual SAP source replacement must NOT masquerade as a verified coordinated batch.
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        var rev = (int)JsonNode.Parse(await h.Client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
        var sel = await h.Client.PostAsJsonAsync("/api/data-sources/roles/select", new { path = h.Paths["roles"], revision = rev, mode = "dynamic", confirm_anomalies = true });
        Assert.Equal(HttpStatusCode.OK, sel.StatusCode);
        var diagAfterManual = JsonNode.Parse(await h.Client.GetStringAsync("/api/diagnostics"))!;
        Assert.Equal("unverified_individual_change", (string)diagAfterManual["coordinated_refresh"]!["status"]!);
        Assert.Equal("unknown", (string)diagAfterManual["coordinated_refresh"]!["generation_consistency"]!);

        // CR-28: Source outside Approved Folders is refused by ServerSourcePolicy without touching active datasets.
        var outsideDir = Directory.CreateTempSubdirectory("authlens-unapproved-").FullName;
        try
        {
            var outsideFile = Path.Combine(outsideDir, "outside_roles.csv");
            File.WriteAllText(outsideFile, RolesV1, new UTF8Encoding(false));
            var rev2 = (int)JsonNode.Parse(await h.Client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
            var refused = await h.Client.PostAsJsonAsync("/api/data-sources/roles/select", new { path = outsideFile, revision = rev2, mode = "dynamic" });
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal(3, JsonNode.Parse(await h.Client.GetStringAsync("/api/roles"))!.AsArray().Count);
        }
        finally
        {
            try { Directory.Delete(outsideDir, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task WP_F_Discarded_and_duplicate_held_refreshes_do_not_accumulate_DatasetRecords()
    {
        await using var h = new Harness();
        await h.StartAsync();
        h.WriteV1Files(userCount: 25);
        await h.SelectAllV1Async();
        var baseline = await h.ActiveDatasetsAsync();

        // 1. Repeated coordinated failures (4 changed SAP sources + 1 malformed SAP source):
        //    staged candidates are discarded and must leave ZERO DatasetRecords under Discarded datasets.
        File.WriteAllText(h.Paths["roles"], RolesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_suffixes"], SuffixV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_tcodes"], TcodesV2, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(26, includeCompC: true), new UTF8Encoding(false));
        File.WriteAllText(h.Paths["sod"], "BROKEN_HEADER_1;BROKEN_HEADER_2\n1;2\n", new UTF8Encoding(false));
        for (var i = 0; i < 3; i++)
        {
            var rFail = await h.RefreshAsync();
            Assert.Equal("held", (string)rFail["refresh"]!["coordinated_sap"]!["status"]!);
        }

        await using (var db = await h.App!.Services.GetRequiredService<IDbContextFactory<AuthLensDb>>().CreateDbContextAsync())
        {
            var discardedRecordCount = await db.DatasetRecords
                .Join(db.Datasets.Where(d => d.Status == DatasetStatus.Discarded), r => r.DatasetId, d => d.Id, (r, d) => r.Id)
                .CountAsync();
            Assert.Equal(0, discardedRecordCount);
            var stagedCount = await db.Datasets.CountAsync(d => d.Status == DatasetStatus.Staged);
            Assert.Equal(0, stagedCount);
        }

        // 2. Repeated anomaly-held refreshes (truncated Users file: 25 -> 2 users) must deduplicate into ONE Held dataset (not 3 copies!).
        File.WriteAllText(h.Paths["sod"], SodV1, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["roles"], RolesV1, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_suffixes"], SuffixV1, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["role_tcodes"], TcodesV1, new UTF8Encoding(false));
        File.WriteAllText(h.Paths["users"], BuildUsersCsv(2), new UTF8Encoding(false));

        for (var i = 0; i < 3; i++)
        {
            var rHeld = await h.RefreshAsync();
            Assert.Equal("held", (string)rHeld["refresh"]!["coordinated_sap"]!["status"]!);
            var userRes = rHeld["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "users")!;
            Assert.Equal("needs_confirmation", (string)userRes["category"]!);
        }

        long heldDatasetId;
        await using (var db = await h.App!.Services.GetRequiredService<IDbContextFactory<AuthLensDb>>().CreateDbContextAsync())
        {
            var heldDatasets = await db.Datasets.AsNoTracking().Where(d => d.Source == "users" && d.Status == DatasetStatus.Held).ToListAsync();
            Assert.Single(heldDatasets);
            heldDatasetId = heldDatasets[0].Id;
            var heldRecords = await db.DatasetRecords.CountAsync(r => r.DatasetId == heldDatasetId);
            Assert.Equal(heldDatasets[0].RecordCount, heldRecords);
            var discardedRecordCount = await db.DatasetRecords
                .Join(db.Datasets.Where(d => d.Status == DatasetStatus.Discarded), r => r.DatasetId, d => d.Id, (r, d) => r.Id)
                .CountAsync();
            Assert.Equal(0, discardedRecordCount);
        }

        // Active datasets remain completely untouched and the single deduplicated Held dataset stays confirmable!
        var afterHeld = await h.ActiveDatasetsAsync();
        foreach (var src in Sources.SapGroup) Assert.Equal(baseline[src].Id, afterHeld[src].Id);
        var confirmed = await h.App!.Services.GetRequiredService<ImportService>().ConfirmAsync(heldDatasetId, "tester");
        Assert.Equal(DatasetStatus.Active, confirmed.Status);
    }
}

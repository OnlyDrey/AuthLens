using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using AuthLens.Api;
using AuthLens.Application;
using AuthLens.Domain.Catalogue;
using AuthLens.Domain.Csv;
using AuthLens.Domain.Roles;
using AuthLens.Domain.Sod;
using AuthLens.Domain.Users;
using AuthLens.Persistence;

namespace AuthLens.Tests;

/// <summary>
/// v2.1.0 regression suite for the 5 SAP CSV extracts (Q01-Q05):
/// sap_sod_risk_tcode.csv, sap_user_role.csv, sap_role_catalog.csv, sap_role_suffix.csv, sap_role_tcode.csv.
/// All sample values are strictly synthetic.
/// </summary>
public sealed class SapExtractV21Tests
{
    private const string SampleSod = """
        RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT
        R001,C,S,Create vendor and approve payment,AA01,BB02,ACTVT1,AA01,XK01,Create Vendor
        R001,C,S,Create vendor and approve payment,AA01,BB02,ACTVT2,BB02,F110,Payment Run
        R002,H,S,Maintain order and release it,CC01,CC02,ACTVT1,CC01,ME22N,Change Purchase Order
        R002,H,S,Maintain order and release it,CC01,CC02,ACTVT2,CC02,ME29N,NULL
        """;

    private const string SampleUsers = """
        USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG
        USER01,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,First,Last,user01@example.com,2025-01-01,9999-12-31,2026-01-01,2026-06-30,N,A,0,
        USER01,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,First,Last,user01@example.com,2025-01-01,9999-12-31,2026-07-01,9999-12-31,N,A,0,
        USER01,ZO:MM:S4_RELEASE_PO___:AAA,GROUP-A,First,Last,user01@example.com,2025-01-01,9999-12-31,,9999-12-31,N,A,0,X
        USER02,ZC:MM:MISSING_FROM_SUFFIX:BBB,GROUP-A,Second,User,user02@example.com,2025-01-01,9999-12-31,2026-01-01,,N,A,64,
        """;

    private const string SampleRoleCatalog = """
        FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
        MM,ZC:MM:S4_EXAMPLE_ROLE___:,Example composite,ZD:MM:M:S4_EXAMPLE_CHILD:,Example child,ZM:MM:M:S4_EXAMPLE_CHILD:,ZM:MM:M:S4_EXAMPLE_CHILD:
        BC,ZC:BC:S4_EXAMPLE_ADMIN__:,Example admin,ZS:BC:D:S4_EXAMPLE_DSP:,Example display,,ZS:BC:D:S4_EXAMPLE_DSP:
        """;

    private const string SampleRoleSuffix = """
        ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT
        ZC,MM,ZC:MM:S4_EXAMPLE_ROLE___:,AAA,ZC:MM:S4_EXAMPLE_ROLE___:AAA,,Example composite
        ZC,BC,ZC:BC:S4_EXAMPLE_LIST,,ZC:BC:S4_EXAMPLE_LIST,,Role without suffix
        ZC,BC,ZC:BC:S4_EXAMPLE_ADMIN__:,,ZC:BC:S4_EXAMPLE_ADMIN__:,,Name ending with colon
        ZO,MM,ZO:MM:S4_RELEASE_PO___:,AAA,ZO:MM:S4_RELEASE_PO___:AAA,ZM:MM:S4_RELEASE_PO___:,PO release derived role
        """;

    private const string SampleRoleTcodes = """
        EFFECTIVE_ROLE,TCODE,TTEXT
        ZM:MM:M:S4_EXAMPLE_CHILD:,ME22N,Change Purchase Order
        ZM:MM:M:S4_EXAMPLE_CHILD:,ME23N,Display Purchase Order
        ZM:MM:M:S4_EXAMPLE_CHILD:,ZCUSTOM_TCODE,NULL
        ZM:MM:S4_RELEASE_PO___:,ME29N,Release Purchase Order
        """;

    [Theory]
    [InlineData("ZC:MM:S4_EXAMPLE_ROLE___:AAA", "ZC:MM:S4_EXAMPLE_ROLE___:", "AAA")]
    [InlineData("ZC:BC:S4_EXAMPLE_LIST", "ZC:BC:S4_EXAMPLE_LIST", "")]
    [InlineData("ZC:BC:S4_EXAMPLE_ADMIN__:", "ZC:BC:S4_EXAMPLE_ADMIN__:", "")]
    [InlineData("ZO:MM:M:PR_REL_ST_01_02:ENP", "ZO:MM:M:PR_REL_ST_01_02:", "ENP")]
    public void Section4_role_suffix_rule_splits_bases_and_suffixes_identically(string full, string expectedBase, string expectedSuffix)
    {
        var (roleBase, roleSuffix) = RoleNames.SplitSuffix(full);
        Assert.Equal(expectedBase, roleBase);
        Assert.Equal(expectedSuffix, roleSuffix);
        Assert.Equal(expectedSuffix, SodViews.RoleSuffix(full));
    }

    [Fact]
    public void Open_start_and_open_end_dates_count_as_active_and_pre_1900_is_treated_as_empty()
    {
        var today = new DateOnly(2026, 8, 1);
        Assert.Null(SapDates.Parse("1899-12-31"));
        Assert.Null(SapDates.Parse("0000-00-00"));
        Assert.Equal("active", SapDates.IntervalStatus(null, new DateOnly(9999, 12, 31), today));
        Assert.Equal("active", SapDates.IntervalStatus(new DateOnly(2026, 1, 1), null, today));
        Assert.Equal("active", SapDates.IntervalStatus((DateOnly?)null, null, today));
        Assert.Equal("expired", SapDates.IntervalStatus(null, new DateOnly(2026, 6, 30), today));
        Assert.Equal("future", SapDates.IntervalStatus(new DateOnly(2026, 9, 1), null, today));
    }

    [Fact]
    public async Task Five_file_join_resolves_composite_and_non_composite_tcodes_deduplicates_and_evaluates_sod()
    {
        await using var env = await CoreEnv.StartAsync();
        await env.RunImportAsync(Sources.Roles, SampleRoleCatalog);
        await env.RunImportAsync(Sources.RoleSuffixes, SampleRoleSuffix);
        await env.RunImportAsync(Sources.RoleTcodes, SampleRoleTcodes);
        await env.RunImportAsync(Sources.Users, SampleUsers);
        await env.RunImportAsync(Sources.Sod, SampleSod);

        var snapshot = await env.Snapshots.GetAsync();

        // Q03 + Q05 join: composite role receives TCodes via EFFECTIVE_ROLE; literal NULL TTEXT becomes null.
        var composite = snapshot.Catalogue.Roles["ZC:MM:S4_EXAMPLE_ROLE___:"];
        Assert.Equal(3, composite.TcodeCount);
        var customTcode = composite.SingleRoles.SelectMany(s => s.Tcodes).Single(t => t.Code == "ZCUSTOM_TCODE");
        Assert.Null(customTcode.Text);
        // ZS:BC:D:S4_EXAMPLE_DSP: has no row in sap_role_tcode.csv -> reported in EffectiveRolesWithoutTcodes.
        Assert.Contains("ZS:BC:D:S4_EXAMPLE_DSP:", snapshot.Catalogue.EffectiveRolesWithoutTcodes);

        // Q02 + Q04 + Q03 + Q05 join: USER01 gets composite TCodes (ME22N, ME23N, ZCUSTOM_TCODE) and non-composite parent TCodes (ME29N).
        var user01 = snapshot.Users.Users["USER01"];
        Assert.Equal(3, user01.Assignments.Count);
        var directAssignment = user01.Assignments.First(a => a.RoleName == "ZC:MM:S4_EXAMPLE_ROLE___:AAA" && a.ValidTo == "9999-12-31");
        Assert.Equal("direct", directAssignment.AssignmentOrigin);
        Assert.Equal("0", directAssignment.UserLockRaw);
        Assert.Equal("AAA", directAssignment.RoleSuffix);
        Assert.True(directAssignment.SuffixFound);
        Assert.Contains("ME22N", directAssignment.Tcodes);

        var inheritedRelease = user01.Assignments.Single(a => a.RoleName == "ZO:MM:S4_RELEASE_PO___:AAA");
        Assert.Equal("inherited", inheritedRelease.AssignmentOrigin);
        Assert.Equal("X", inheritedRelease.ColFlag);
        Assert.Equal("ZM:MM:S4_RELEASE_PO___:", inheritedRelease.EffectiveRole);
        Assert.Equal(["ME29N"], inheritedRelease.Tcodes);

        // USER02 missing from sap_role_suffix.csv -> tracked for section 9 validation check.
        Assert.Equal(1, snapshot.Users.MissingSuffixAssignments);
        Assert.Equal("64", snapshot.Users.Users["USER02"].Assignments.Single().UserLockRaw);

        // SoD R002 (ME22N + ME29N): USER01 triggers R002 on 2026-08-01 (active assignments only), and TTEXT NULL on ME29N is normalized to "".
        Assert.NotNull(snapshot.Sod);
        var sodResult = SodAnalyzer.Analyze(snapshot.Catalogue, snapshot.Users, snapshot.Sod, new DateOnly(2026, 8, 1), validity: "active");
        var finding = Assert.Single(sodResult.Users);
        Assert.Equal("USER01", finding.Subject);
        Assert.Equal("R002", finding.RiskId);
        Assert.True(finding.CurrentPotential);
    }

    [Fact]
    public async Task Headers_with_trailing_line_breaks_are_trimmed_and_duplicate_keys_are_rejected()
    {
        await using var env = await CoreEnv.StartAsync();
        var headersWithLineBreaks = "\"USERNAME\r\n\",\"ROLE_NAME\n\",\"USER_GROUP\",\"COL_FLAG\"\nUSER01,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,X\n";
        var imported = await env.RunImportAsync(Sources.Users, headersWithLineBreaks);
        Assert.Equal(1, imported.Records);

        // Duplicate conflicting ROLE_NAME in sap_role_suffix.csv must fail validation.
        var duplicateSuffix = """
            ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT
            ZC,MM,ZC:MM:S4_EXAMPLE_ROLE___:,AAA,ZC:MM:S4_EXAMPLE_ROLE___:AAA,,First text
            ZC,MM,ZC:MM:S4_EXAMPLE_ROLE___:,AAA,ZC:MM:S4_EXAMPLE_ROLE___:AAA,,Conflicting text
            """;
        await Assert.ThrowsAsync<DomainValidationException>(() => env.RunImportAsync(Sources.RoleSuffixes, duplicateSuffix));

        // Duplicate conflicting EFFECTIVE_ROLE + TCODE in sap_role_tcode.csv must fail validation.
        var duplicateTcode = """
            EFFECTIVE_ROLE,TCODE,TTEXT
            ZM:MM:M:S4_EXAMPLE_CHILD:,ME22N,Change Purchase Order
            ZM:MM:M:S4_EXAMPLE_CHILD:,ME22N,Different Text
            """;
        await Assert.ThrowsAsync<DomainValidationException>(() => env.RunImportAsync(Sources.RoleTcodes, duplicateTcode));
    }

    [Fact]
    public async Task Stored_legacy_v2_records_open_safely_without_crashing()
    {
        await using var env = await CoreEnv.StartAsync();
        await env.Writer.WriteAsync((db, _) =>
        {
            var rolesDataset = new Dataset { Source = Sources.Roles, Revision = 1, Status = DatasetStatus.Active, ContentHash = "legacy-roles", RecordCount = 1, FileName = "sap_role_export.csv", CreatedUtc = DateTime.UtcNow, ActivatedUtc = DateTime.UtcNow };
            var sodDataset = new Dataset { Source = Sources.Sod, Revision = 1, Status = DatasetStatus.Active, ContentHash = "legacy-sod", RecordCount = 2, FileName = "sod_export.csv", CreatedUtc = DateTime.UtcNow, ActivatedUtc = DateTime.UtcNow };
            db.Datasets.AddRange(rolesDataset, sodDataset);
            db.SaveChanges();
            db.DatasetRecords.Add(new DatasetRecord
            {
                DatasetId = rolesDataset.Id, Ordinal = 0,
                Payload = Sources.Serialize(new Dictionary<string, string>
                {
                    ["FUNCTION_KEY"] = "MM", ["AGR_NAME"] = "ZC:MM:LEGACY:AAA", ["TEXT"] = "Legacy composite",
                    ["CHILD_AGR"] = "ZS:MM:LEGACY", ["CHILD_AGR_TEXT"] = "Legacy child", ["PARENT_AGR"] = "", ["Effective_Role"] = "ZS:MM:LEGACY", ["TCODE"] = "XK01", ["TTEXT"] = "Create Vendor",
                }),
            });
            db.DatasetRecords.Add(new DatasetRecord
            {
                DatasetId = sodDataset.Id, Ordinal = 0,
                Payload = Sources.Serialize(new Dictionary<string, string>
                {
                    ["RISK"] = "R001", ["CRITICITY"] = "C", ["TYPE"] = "S", ["TEXT"] = "Legacy risk",
                    ["ACTVT1"] = "AA01", ["ACTVT2"] = "BB02", ["ACTIVITY_SLOT"] = "ACTVT1", ["ACTIVITY"] = "AA01", ["TCODE"] = "XK01", ["TTEXT"] = "Create Vendor",
                }),
            });
            db.DatasetRecords.Add(new DatasetRecord
            {
                DatasetId = sodDataset.Id, Ordinal = 1,
                Payload = Sources.Serialize(new Dictionary<string, string>
                {
                    ["RISK"] = "R001", ["CRITICITY"] = "C", ["TYPE"] = "S", ["TEXT"] = "Legacy risk",
                    ["ACTVT1"] = "AA01", ["ACTVT2"] = "BB02", ["ACTIVITY_SLOT"] = "ACTVT2", ["ACTIVITY"] = "BB02", ["TCODE"] = "F110", ["TTEXT"] = "Payment Run",
                }),
            });
            return Task.CompletedTask;
        });

        var snapshot = await env.Snapshots.GetAsync();
        Assert.True(snapshot.Catalogue.Roles.ContainsKey("ZC:MM:LEGACY:AAA"));
        Assert.Equal(1, snapshot.Catalogue.Roles["ZC:MM:LEGACY:AAA"].TcodeCount);
        Assert.NotNull(snapshot.Sod);
        Assert.Single(snapshot.Sod!.Risks);
        Assert.Equal("Legacy risk", snapshot.Sod.Risks[0]["source_text"]);
    }

    [Fact]
    public async Task Api_imports_all_five_sap_sources_exposes_col_flag_origin_and_section9_data_health_checks()
    {
        var root = Directory.CreateTempSubdirectory("authlens-v21-api-").FullName;
        var sourceDir = Directory.CreateTempSubdirectory("authlens-v21-src-").FullName;
        var token = HostSettings.NewToken();
        var app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = Path.Combine(root, "data"),
            SourceRoots = [sourceDir],
            Port = 0,
            AccessToken = token,
            JsonConsoleLogging = false,
            Mode = HostMode.Server,
        });
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.First()) };
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, token);

            async Task ActivateAsync(string source, string fileName, string csv)
            {
                var file = Path.Combine(sourceDir, fileName);
                await File.WriteAllTextAsync(file, csv, new UTF8Encoding(false));
                var cfg = JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!;
                var rev = (int)cfg["settings"]!["revision"]!;
                var response = await client.PostAsJsonAsync($"/api/data-sources/{source}/select", new { path = file, revision = rev, mode = "dynamic" });
                var body = await response.Content.ReadAsStringAsync();
                Assert.True(response.StatusCode == HttpStatusCode.OK, $"{source} select returned {(int)response.StatusCode}: {body}");
            }

            await ActivateAsync("roles", "sap_role_catalog.csv", SampleRoleCatalog);
            await ActivateAsync("role_suffixes", "sap_role_suffix.csv", SampleRoleSuffix);
            await ActivateAsync("role_tcodes", "sap_role_tcode.csv", SampleRoleTcodes);
            await ActivateAsync("users", "sap_user_role.csv", SampleUsers);
            await ActivateAsync("sod", "sap_sod_risk_tcode.csv", SampleSod);

            // Data Health exposes all 6 sources plus section 9 validation checks.
            var health = JsonNode.Parse(await client.GetStringAsync("/api/data-health"))!;
            var sourceIds = health["sources"]!.AsArray().Select(s => (string)s!["id"]!).ToList();
            Assert.Equal(["roles", "role_suffixes", "role_tcodes", "users", "employees", "sod"], sourceIds);
            var findings = health["findings"]!.AsArray().ToDictionary(f => (string)f!["id"]!, f => (int?)f!["count"]);
            Assert.Equal(1, findings["missing_role_suffix"]);
            Assert.Equal(1, findings["effective_roles_without_tcodes"]);

            // User Details exposes assignment_origin (direct vs inherited) and supports origin filter.
            var inheritedOnly = JsonNode.Parse(await client.GetStringAsync("/api/access/users/USER01?origin=inherited&show_expired=true"))!;
            Assert.Equal(1, (int)inheritedOnly["total"]!);
            Assert.Equal("inherited", (string)inheritedOnly["items"]![0]!["assignment_origin"]!);
            Assert.Equal("X", (string)inheritedOnly["items"]![0]!["col_flag"]!);

            var directOnly = JsonNode.Parse(await client.GetStringAsync("/api/access/users/USER01?origin=direct&show_expired=true"))!;
            Assert.Equal(2, (int)directOnly["total"]!);
            Assert.All(directOnly["items"]!.AsArray(), item => Assert.Equal("direct", (string)item!["assignment_origin"]!));

            // Role Details resolves both ROLE_BASE and assigned full ROLE_NAME, and exposes SAP suffix_variants.
            var roleDetail = JsonNode.Parse(await client.GetStringAsync("/api/roles/ZC:MM:S4_EXAMPLE_ROLE___:AAA"))!;
            Assert.Equal("ZC:MM:S4_EXAMPLE_ROLE___:", (string)roleDetail["agr_name"]!);
            Assert.Contains(roleDetail["suffix_variants"]!.AsArray(), v => (string)v!["role_name"]! == "ZC:MM:S4_EXAMPLE_ROLE___:AAA" && (string)v["role_suffix"]! == "AAA");

            // Access Package uses sap_role_suffix.csv as authoritative source for available_suffixes and exact trailing-colon roles.
            var naming = JsonNode.Parse(await client.GetStringAsync("/api/roles/naming"))!;
            Assert.Contains(naming["suffixes"]!.AsArray(), s => (string)s!["value"]! == "AAA");
            var pkgResponse = await client.PostAsJsonAsync("/api/roles/package/preview", new
            {
                default_suffix = "AAA",
                items = new[]
                {
                    new { role = "ZC:MM:S4_EXAMPLE_ROLE___:", suffix = "", source = "catalogue" },
                    new { role = "ZC:BC:S4_EXAMPLE_ADMIN__:", suffix = "", source = "catalogue" },
                },
            });
            var pkgBody = await pkgResponse.Content.ReadAsStringAsync();
            Assert.True(pkgResponse.StatusCode == HttpStatusCode.OK, pkgBody);
            var pkgItems = JsonNode.Parse(pkgBody)!["items"]!.AsArray();
            // Template with suffix variant AAA -> suffix-eligible, lists available_suffixes = ["AAA"], confirmed.
            Assert.True((bool)pkgItems[0]!["suffix_eligible"]!);
            Assert.Equal(["AAA"], pkgItems[0]!["available_suffixes"]!.AsArray().Select(s => (string)s!).ToArray());
            Assert.Equal("ZC:MM:S4_EXAMPLE_ROLE___:AAA", (string)pkgItems[0]!["name"]!);
            Assert.Equal("confirmed", (string)pkgItems[0]!["validation"]!);
            // Exact trailing-colon role (ROLE_SUFFIX == "" only) -> NOT suffix-eligible, keeps exact name, confirmed.
            Assert.False((bool)pkgItems[1]!["suffix_eligible"]!);
            Assert.Empty(pkgItems[1]!["available_suffixes"]!.AsArray());
            Assert.Equal("ZC:BC:S4_EXAMPLE_ADMIN__:", (string)pkgItems[1]!["name"]!);
            Assert.Equal("confirmed", (string)pkgItems[1]!["validation"]!);

            // Refresh change reports accept role_suffixes and role_tcodes source filters without 422.
            var history = JsonNode.Parse(await client.GetStringAsync("/api/data-sources/history"))!;
            var reportId = (string)history["items"]![0]!["id"]!;
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/data-sources/reports/{reportId}?source=role_suffixes")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/data-sources/reports/{reportId}?source=role_tcodes")).StatusCode);
        }
        finally
        {
            await app.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(root, true); } catch (IOException) { }
            try { Directory.Delete(sourceDir, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task Assignment_origin_filters_deduplicates_tcodes_and_evaluates_sod_and_period_compare_independently()
    {
        var usersWithMixedOrigin = """
            USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG
            USER_BOTH,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,Both,Origins,both@example.com,2025-01-01,9999-12-31,2026-01-01,9999-12-31,N,A,0,
            USER_BOTH,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,Both,Origins,both@example.com,2025-01-01,9999-12-31,2026-01-01,9999-12-31,N,A,0,X
            USER_BOTH,ZO:MM:S4_RELEASE_PO___:AAA,GROUP-A,Both,Origins,both@example.com,2025-01-01,9999-12-31,,9999-12-31,N,A,0,x
            USER_INH,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,Inherited,Only,inh@example.com,2025-01-01,9999-12-31,,9999-12-31,N,A,0,X
            USER_INH,ZO:MM:S4_RELEASE_PO___:AAA,GROUP-A,Inherited,Only,inh@example.com,2025-01-01,9999-12-31,,9999-12-31,N,A,0,X
            USER_DIR,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,Direct,Only,dir@example.com,2025-01-01,9999-12-31,,9999-12-31,N,A,0,
            USER_DIR,ZO:MM:S4_RELEASE_PO___:AAA,GROUP-A,Direct,Only,dir@example.com,2025-01-01,9999-12-31,,9999-12-31,N,A,0,
            """;

        var root = Directory.CreateTempSubdirectory("authlens-v21-origin-").FullName;
        var token = HostSettings.NewToken();
        var app = AuthLensHost.Build(new HostSettings { DataDirectory = Path.Combine(root, "data"), Port = 0, AccessToken = token, JsonConsoleLogging = false, Mode = HostMode.Desktop });
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.First()) };
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, token);
            async Task ImportCsvAsync(string source, string csv)
            {
                var job = JsonNode.Parse(await (await client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
                for (var i = 0; i < 400 && (string)JsonNode.Parse(await client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
            }
            async Task<(HttpStatusCode Status, JsonNode? Body)> PostJsonAsync(string path, JsonNode body)
            {
                var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
                req.Headers.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));
                var resp = await client.SendAsync(req);
                var txt = await resp.Content.ReadAsStringAsync();
                return (resp.StatusCode, txt.Length == 0 ? null : JsonNode.Parse(txt));
            }

            await ImportCsvAsync("roles", SampleRoleCatalog);
            await ImportCsvAsync("role_suffixes", SampleRoleSuffix);
            await ImportCsvAsync("role_tcodes", SampleRoleTcodes);
            await ImportCsvAsync("users", usersWithMixedOrigin);
            await ImportCsvAsync("sod", SampleSod);
            var settings = JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            settings["features"]!["sod"] = true;
            Assert.Equal(HttpStatusCode.OK, (await PostJsonAsync("/api/configuration", settings)).Status);

            // User Details: USER_BOTH has 1 Direct + 2 Inherited rows (case-insensitive 'x' normalized as inherited).
            var all = JsonNode.Parse(await client.GetStringAsync("/api/access/users/USER_BOTH?show_expired=true"))!;
            Assert.Equal(3, (int)all["total"]!);
            var direct = JsonNode.Parse(await client.GetStringAsync("/api/access/users/USER_BOTH?origin=direct&show_expired=true"))!;
            Assert.Equal(1, (int)direct["total"]!);
            Assert.Equal("direct", (string)direct["items"]![0]!["assignment_origin"]!);
            var inherited = JsonNode.Parse(await client.GetStringAsync("/api/access/users/USER_BOTH?origin=inherited&show_expired=true"))!;
            Assert.Equal(2, (int)inherited["total"]!);
            Assert.All(inherited["items"]!.AsArray(), r => Assert.Equal("inherited", (string)r!["assignment_origin"]!));
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.GetAsync("/api/access/users/USER_BOTH?origin=invalid")).StatusCode);

            // Effective user access deduplicates TCodes across duplicate Direct + Inherited rows.
            var dirList = JsonNode.Parse(await client.GetStringAsync("/api/access/users?search=USER_BOTH"))!;
            Assert.Equal(1, (int)dirList["total"]!);
            var snapshot = await app.Services.GetRequiredService<SnapshotService>().GetAsync();
            Assert.Equal(["ME22N", "ME23N", "ME29N", "ZCUSTOM_TCODE"], snapshot.Users.Users["USER_BOTH"].Assignments.SelectMany(a => a.Tcodes).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal));

            // SoD evaluates effective access identically regardless of COL_FLAG (Direct, Inherited, and Mixed all trigger R002).
            var sod = JsonNode.Parse(await client.GetStringAsync("/api/sod/analysis?limit=25"))!;
            var subjects = sod["items"]!.AsArray().Select(i => ((string)i!["subject"]!, (string)i["risk_id"]!)).Order().ToList();
            Assert.Equal([("USER_BOTH", "R002"), ("USER_DIR", "R002"), ("USER_INH", "R002")], subjects);

            // Period comparison must succeed (HTTP 200) even when USER_BOTH holds duplicate active assignments to the same role.
            var periodsIndex = JsonNode.Parse(await client.GetStringAsync("/api/sod/periods"))!;
            var p1 = await PostJsonAsync("/api/sod/periods", new JsonObject { ["name"] = "Origin P1", ["start"] = "2026-01-01", ["end"] = "2026-12-31", ["evaluation_date"] = "2026-08-01", ["expected_revision"] = periodsIndex["revision"]!.DeepClone() });
            Assert.True(p1.Status == HttpStatusCode.OK, p1.Body?.ToJsonString());
            var p2 = await PostJsonAsync("/api/sod/periods", new JsonObject { ["name"] = "Origin P2", ["start"] = "2026-01-01", ["end"] = "2026-12-31", ["evaluation_date"] = "2026-08-01", ["expected_revision"] = p1.Body!["revision"]!.DeepClone() });
            Assert.True(p2.Status == HttpStatusCode.OK, p2.Body?.ToJsonString());
            var cmp = await client.GetAsync($"/api/sod/periods/compare?left={(string)p1.Body["period"]!["id"]!}&right={(string)p2.Body!["period"]!["id"]!}");
            Assert.Equal(HttpStatusCode.OK, cmp.StatusCode);
            var cmpJson = JsonNode.Parse(await cmp.Content.ReadAsStringAsync())!;
            Assert.Equal(3, (int)cmpJson["summary"]!["Unchanged"]!);
        }
        finally
        {
            await app.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(root, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task Cross_source_integrity_handles_multi_child_composites_multi_path_effective_roles_non_composite_fallbacks_and_validity_boundaries()
    {
        var catalog = """
            FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
            MM,ZC:MM:MULTI_COMP:,Multi-child composite,ZD:MM:CHILD_A:,Child A,ZM:MM:SHARED_EFF:,ZM:MM:SHARED_EFF:
            MM,ZC:MM:MULTI_COMP:,Multi-child composite,ZD:MM:CHILD_B:,Child B,ZM:MM:SHARED_EFF:,ZM:MM:SHARED_EFF:
            MM,ZC:MM:MULTI_COMP:,Multi-child composite,ZD:MM:CHILD_C:,Child C,,ZS:MM:DIRECT_EFF:
            """;
        var suffixes = """
            ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT
            ZC,MM,ZC:MM:MULTI_COMP:,1000,ZC:MM:MULTI_COMP:1000,,Multi composite 1000
            ZO,MM,ZO:MM:DERIVED_REL:,1000,ZO:MM:DERIVED_REL:1000,ZM:MM:DERIVED_PARENT:,Derived release role
            ZS,FI,ZS:FI:STANDALONE,,ZS:FI:STANDALONE,,Standalone non-composite without parent
            """;
        var tcodes = """
            EFFECTIVE_ROLE,TCODE,TTEXT
            ZM:MM:SHARED_EFF:,ME21N,Create Purchase Order
            ZS:MM:DIRECT_EFF:,ME21N,Create Purchase Order
            ZS:MM:DIRECT_EFF:,ME22N,NULL
            ZM:MM:DERIVED_PARENT:,ME29N,
            ZS:FI:STANDALONE,FB03,Display Document
            """;
        var users = """
            USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG
            U_MULTI,ZC:MM:MULTI_COMP:1000,GRP1,Multi,Path,m@example.com,2025-01-01,9999-12-31,,,N,A,0,
            U_MULTI,ZO:MM:DERIVED_REL:1000,GRP1,Multi,Path,m@example.com,2025-01-01,9999-12-31,1899-12-31,9999-12-31,N,A,0,X
            U_MULTI,ZS:FI:STANDALONE,GRP1,Multi,Path,m@example.com,2025-01-01,9999-12-31,0000-00-00,,N,A,0,
            U_DATES,ZS:FI:STANDALONE,GRP1,Date,Edge,d@example.com,2025-01-01,9999-12-31,2020-01-01,2020-12-31,N,A,0,
            U_DATES,ZO:MM:DERIVED_REL:1000,GRP1,Date,Edge,d@example.com,2025-01-01,9999-12-31,2099-01-01,2099-12-31,N,A,0,
            """;
        var sodWithDup = """
            RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT
            R900,C,S,Duplicate risk test,A1,A2,ACTVT1,A1,ME22N,NULL
            R900,C,S,Duplicate risk test,A1,A2,ACTVT1,A1,ME22N,NULL
            R900,C,S,Duplicate risk test,A1,A2,ACTVT2,A2,ME29N,
            """;

        await using var env = await CoreEnv.StartAsync();
        await env.RunImportAsync(Sources.Roles, catalog);
        await env.RunImportAsync(Sources.RoleSuffixes, suffixes);
        await env.RunImportAsync(Sources.RoleTcodes, tcodes);
        await env.RunImportAsync(Sources.Users, users);
        var sodImport = await env.RunImportAsync(Sources.Sod, sodWithDup);

        var snapshot = await env.Snapshots.GetAsync();
        // Multi-path composite: ME21N appears through 3 paths (CHILD_A, CHILD_B via SHARED_EFF, and CHILD_C via DIRECT_EFF) but deduplicates cleanly to 2 unique TCodes (ME21N, ME22N).
        var comp = snapshot.Catalogue.Roles["ZC:MM:MULTI_COMP:"];
        Assert.Equal(3, comp.SingleRoles.Count);
        Assert.Equal(2, comp.TcodeCount);
        Assert.Null(comp.SingleRoles.SelectMany(s => s.Tcodes).Single(t => t.Code == "ME22N").Text);

        // Non-composite via PARENT_ROLE (ZO:MM:DERIVED_REL:1000 -> ME29N) and non-composite fallback via ROLE_NAME (ZS:FI:STANDALONE -> FB03).
        var uMulti = snapshot.Users.Users["U_MULTI"];
        Assert.Equal(["FB03", "ME21N", "ME22N", "ME29N"], uMulti.Assignments.SelectMany(a => a.Tcodes).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal));
        var today = new DateOnly(2026, 8, 1);
        Assert.All(uMulti.Assignments, a => Assert.Equal("active", SapDates.IntervalStatus(a.ValidFrom, a.ValidTo, today)));

        // Expired and future bounds stay exact; malformed 'not-a-date' fails validation cleanly without applying data.
        Assert.Throws<DomainValidationException>(() => SapDates.Parse("not-a-date"));
        var uDates = snapshot.Users.Users["U_DATES"];
        Assert.Equal("expired", SapDates.IntervalStatus(uDates.Assignments[0].ValidFrom, uDates.Assignments[0].ValidTo, today));
        Assert.Equal("future", SapDates.IntervalStatus(uDates.Assignments[1].ValidFrom, uDates.Assignments[1].ValidTo, today));

        // Duplicate identical SoD row deduplicated cleanly (3 input rows -> 2 canonical rows); NULL/empty TTEXT normalized to "" (never "NULL").
        Assert.NotNull(snapshot.Sod);
        Assert.Equal(2, sodImport.Records);
        Assert.Equal(2, snapshot.Sod!.Records.Count);
        var sodRes = SodAnalyzer.Analyze(snapshot.Catalogue, snapshot.Users, snapshot.Sod, today, validity: "active");
        var finding = Assert.Single(sodRes.Users);
        Assert.Equal(("U_MULTI", "R900"), (finding.Subject, finding.RiskId));
        var findingJson = SodGovernance.FindingJson(finding);
        var allEvidenceTtexts = findingJson["evidence"]!.AsObject().SelectMany(kv => kv.Value!.AsArray()).Select(p => (string?)p!["ttext"]).ToList();
        Assert.DoesNotContain("NULL", allEvidenceTtexts);
    }

    [Fact]
    public async Task Multi_source_refresh_is_idempotent_retains_previous_data_on_failure_and_preserves_review_decisions()
    {
        var root = Directory.CreateTempSubdirectory("authlens-v21-refresh-").FullName;
        var sourceDir = Directory.CreateTempSubdirectory("authlens-v21-rsrc-").FullName;
        var token = HostSettings.NewToken();
        var app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = Path.Combine(root, "data"),
            SourceRoots = [sourceDir],
            Port = 0,
            AccessToken = token,
            JsonConsoleLogging = false,
            Mode = HostMode.Desktop,
        });
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.First()) };
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, token);
            async Task<(HttpStatusCode Status, JsonNode? Body)> PostJsonAsync(string path, JsonNode body)
            {
                var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
                req.Headers.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));
                var resp = await client.SendAsync(req);
                var txt = await resp.Content.ReadAsStringAsync();
                return (resp.StatusCode, txt.Length == 0 ? null : JsonNode.Parse(txt));
            }
            async Task ActivateAsync(string source, string fileName, string csv)
            {
                var file = Path.Combine(sourceDir, fileName);
                await File.WriteAllTextAsync(file, csv, new UTF8Encoding(false));
                var rev = (int)JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
                var resp = await client.PostAsJsonAsync($"/api/data-sources/{source}/select", new { path = file, revision = rev, mode = "dynamic" });
                Assert.True(resp.StatusCode == HttpStatusCode.OK, await resp.Content.ReadAsStringAsync());
            }

            await ActivateAsync("roles", "sap_role_catalog.csv", SampleRoleCatalog);
            await ActivateAsync("role_suffixes", "sap_role_suffix.csv", SampleRoleSuffix);
            await ActivateAsync("role_tcodes", "sap_role_tcode.csv", SampleRoleTcodes);
            await ActivateAsync("users", "sap_user_role.csv", SampleUsers);
            await ActivateAsync("sod", "sap_sod_risk_tcode.csv", SampleSod);
            var settings = JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            settings["features"]!["sod"] = true;
            Assert.Equal(HttpStatusCode.OK, (await PostJsonAsync("/api/configuration", settings)).Status);

            // Record an assignment decision on USER01 before refresh.
            var subject = JsonNode.Parse(await client.GetStringAsync("/api/sod/subject?user=USER01"))!;
            var row = subject["overview"]!["assignments"]!.AsArray().First(a => (string)a!["role"]! == "ZO:MM:S4_RELEASE_PO___:AAA")!;
            var decided = await PostJsonAsync("/api/sod/decisions/assignment", new JsonObject
            {
                ["expected_revision"] = subject["revision"]!.DeepClone(),
                ["expected_generation"] = subject["generation"]!.DeepClone(),
                ["decision"] = "Keep",
                ["justification"] = "Refresh safety test",
                ["items"] = new JsonArray(new JsonObject { ["key"] = row["id"]!.DeepClone(), ["user"] = "USER01", ["ref"] = row["role"]!.DeepClone(), ["evidence_version"] = row["evidence_version"]!.DeepClone() }),
            });
            Assert.True(decided.Status == HttpStatusCode.OK, decided.Body?.ToJsonString());

            // 1. Idempotent refresh with unchanged files: all 5 SAP sources report unchanged via fast_path.
            var r1 = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal(HttpStatusCode.OK, r1.Status);
            Assert.Equal("unchanged", (string)r1.Body!["refresh"]!["status"]!);
            Assert.Equal(5, (int)r1.Body["refresh"]!["unchanged"]!);
            Assert.Equal(0, (int)r1.Body["refresh"]!["updated"]!);

            // 2. Corrupt role_tcodes (conflicting duplicate key): partial failure retains active data and review decision.
            var brokenTcodes = SampleRoleTcodes + "\nZM:MM:S4_RELEASE_PO___:,ME29N,Conflicting duplicate description\n";
            await File.WriteAllTextAsync(Path.Combine(sourceDir, "sap_role_tcode.csv"), brokenTcodes, new UTF8Encoding(false));
            var r2 = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal(HttpStatusCode.OK, r2.Status);
            Assert.Equal("partial", (string)r2.Body!["refresh"]!["status"]!);
            var failedSrc = r2.Body["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_tcodes")!;
            Assert.Equal("failed", (string)failedSrc["status"]!);
            Assert.True((bool)failedSrc["previous_preserved"]!);

            // Previous T-codes and recorded Keep decision remain completely intact.
            var afterFailSubject = JsonNode.Parse(await client.GetStringAsync("/api/sod/subject?user=USER01"))!;
            var preserved = afterFailSubject["overview"]!["assignments"]!.AsArray().Single(a => (string)a!["id"]! == (string)row["id"]!)!;
            Assert.Equal("Keep", (string)preserved["decision"]!);

            // 3. Restore role_tcodes and add a new user to users: only users updates (1 updated, 4 unchanged), existing decision preserved.
            await File.WriteAllTextAsync(Path.Combine(sourceDir, "sap_role_tcode.csv"), SampleRoleTcodes, new UTF8Encoding(false));
            var expandedUsers = SampleUsers + "\nUSER03,ZC:BC:S4_EXAMPLE_ADMIN__:,GROUP-A,Third,User,user03@example.com,2025-01-01,9999-12-31,2026-01-01,9999-12-31,N,A,0,\n";
            await File.WriteAllTextAsync(Path.Combine(sourceDir, "sap_user_role.csv"), expandedUsers, new UTF8Encoding(false));
            var r3 = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal(HttpStatusCode.OK, r3.Status);
            Assert.Equal("changed", (string)r3.Body!["refresh"]!["status"]!);
            Assert.Equal((1, 4, 0), ((int)r3.Body["refresh"]!["updated"]!, (int)r3.Body["refresh"]!["unchanged"]!, (int)r3.Body["refresh"]!["failed"]!));
            var afterUpdateSubject = JsonNode.Parse(await client.GetStringAsync("/api/sod/subject?user=USER01"))!;
            var stillKept = afterUpdateSubject["overview"]!["assignments"]!.AsArray().Single(a => (string)a!["id"]! == (string)row["id"]!)!;
            Assert.Equal("Keep", (string)stillKept["decision"]!);
        }
        finally
        {
            await app.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(root, true); } catch (IOException) { }
            try { Directory.Delete(sourceDir, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task All_six_sources_support_arbitrary_filenames_distinct_folders_and_clear_and_replace()
    {
        var root = Path.Combine(Path.GetTempPath(), "authlens-v21-custom-names-" + Guid.NewGuid().ToString("N"));
        var folderA = Path.Combine(root, "exports-a");
        var folderB = Path.Combine(root, "exports-b");
        Directory.CreateDirectory(folderA);
        Directory.CreateDirectory(folderB);
        var host = new HostSettings { DataDirectory = Path.Combine(root, "data"), Mode = HostMode.Desktop, Port = 0, AccessToken = HostSettings.NewToken(), JsonConsoleLogging = false };
        var app = AuthLensHost.Build(host);
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.First()) };
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, host.AccessToken);

            async Task<(HttpStatusCode Status, JsonNode? Body)> PostJsonAsync(string path, JsonObject payload)
            {
                var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json") };
                req.Headers.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));
                using var response = await client.SendAsync(req);
                var text = await response.Content.ReadAsStringAsync();
                return (response.StatusCode, string.IsNullOrWhiteSpace(text) ? null : JsonNode.Parse(text));
            }

            const string sampleEmployees = """
Site;Name;SamAccountName;UserPrincipalName;Mail;Department;Title;Enabled;DistinguishedName;ManagerDN;ManagerName;ManagerSamAccountName;ManagerMail;ManagerDepartment;ManagerTitle;ManagerLookupStatus
SiteA;One User;user01;user01@example.com;user01@example.com;Procurement;Buyer;True;CN=User01,DC=example,DC=com;;;;;;;Missing
""";

            var files = new (string Source, string Dir, string FileName, string Content, string Mode)[]
            {
                ("roles", folderA, "custom_catalog_export_2026.csv", SampleRoleCatalog, "dynamic"),
                ("role_suffixes", folderB, "prod_suffix_list_v2.csv", SampleRoleSuffix, "dynamic"),
                ("role_tcodes", folderA, "effective_transactions_en.csv", SampleRoleTcodes, "dynamic"),
                ("users", folderB, "user_assignments_daily.csv", SampleUsers, "dynamic"),
                ("sod", folderA, "grc_ruleset_matrix.csv", SampleSod, "static"),
                ("employees", folderB, "corp_ad_directory.csv", sampleEmployees, "static"),
            };

            foreach (var (source, dir, name, content, mode) in files)
            {
                var path = Path.Combine(dir, name);
                await File.WriteAllTextAsync(path, content, new UTF8Encoding(false));
                var rev = (int)JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
                var (status, body) = await PostJsonAsync($"/api/data-sources/{source}/select", new JsonObject { ["path"] = path, ["revision"] = rev, ["mode"] = mode });
                Assert.True(status == HttpStatusCode.OK, $"{source} ({name}) failed: {body?.ToJsonString()}");
                Assert.Equal(name, (string)body!["file_name"]!);
            }

            // All six sources load cleanly regardless of filename or directory.
            var healthBefore = JsonNode.Parse(await client.GetStringAsync("/api/data-health"))!;
            var sourcesBefore = healthBefore["sources"]!.AsArray().ToDictionary(s => (string)s!["id"]!, s => s!);
            foreach (var source in new[] { "roles", "role_suffixes", "role_tcodes", "users", "employees", "sod" })
                Assert.True((bool)sourcesBefore[source]["available"]!, $"{source} should be available");

            // Clearing a SAP source via POST /api/data-sources/{source}/clear retires its active dataset and clears its path atomically.
            var revBeforeClear = (int)JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
            var staleClear = await PostJsonAsync("/api/data-sources/role_suffixes/clear", new JsonObject { ["revision"] = revBeforeClear - 1 });
            Assert.Equal(HttpStatusCode.Conflict, staleClear.Status);

            var cleared = await PostJsonAsync("/api/data-sources/role_suffixes/clear", new JsonObject { ["revision"] = revBeforeClear });
            Assert.Equal(HttpStatusCode.OK, cleared.Status);
            var cfgAfterClear = JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!;
            Assert.Equal("", (string)cfgAfterClear["role_suffix_csv_path"]!);
            var healthAfterClear = JsonNode.Parse(await client.GetStringAsync("/api/data-health"))!;
            var suffixAfterClear = healthAfterClear["sources"]!.AsArray().Single(s => (string)s!["id"]! == "role_suffixes")!;
            Assert.False((bool)suffixAfterClear["available"]!);

            // Re-activating with yet another filename restores full availability.
            var replacementPath = Path.Combine(folderA, "renamed_suffix_replacement.csv");
            await File.WriteAllTextAsync(replacementPath, SampleRoleSuffix, new UTF8Encoding(false));
            var reselect = await PostJsonAsync("/api/data-sources/role_suffixes/select", new JsonObject { ["path"] = replacementPath, ["revision"] = (int)cfgAfterClear["revision"]!, ["mode"] = "dynamic" });
            Assert.Equal(HttpStatusCode.OK, reselect.Status);
            Assert.Equal("renamed_suffix_replacement.csv", (string)reselect.Body!["file_name"]!);
        }
        finally
        {
            await app.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(root, true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task Direct_to_final_filename_refresh_handles_locked_missing_truncated_held_and_mixed_generation_sources()
    {
        var root = Path.Combine(Path.GetTempPath(), "authlens-v21-refresh-safety-" + Guid.NewGuid().ToString("N"));
        var sourceDir = Path.Combine(root, "sources");
        Directory.CreateDirectory(sourceDir);
        var host = new HostSettings { DataDirectory = Path.Combine(root, "data"), Mode = HostMode.Desktop, Port = 0, AccessToken = HostSettings.NewToken(), JsonConsoleLogging = false };
        var app = AuthLensHost.Build(host);
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.First()) };
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, host.AccessToken);

            async Task<(HttpStatusCode Status, JsonNode? Body)> PostJsonAsync(string path, JsonObject payload)
            {
                var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json") };
                req.Headers.Add("Origin", client.BaseAddress!.GetLeftPart(UriPartial.Authority));
                using var response = await client.SendAsync(req);
                var text = await response.Content.ReadAsStringAsync();
                return (response.StatusCode, string.IsNullOrWhiteSpace(text) ? null : JsonNode.Parse(text));
            }

            async Task<string> ActivateAsync(string source, string name, string content)
            {
                var path = Path.Combine(sourceDir, name);
                await File.WriteAllTextAsync(path, content, new UTF8Encoding(false));
                var rev = (int)JsonNode.Parse(await client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!;
                var (status, body) = await PostJsonAsync($"/api/data-sources/{source}/select", new JsonObject { ["path"] = path, ["revision"] = rev, ["mode"] = "dynamic" });
                Assert.True(status == HttpStatusCode.OK, $"{source} failed: {body?.ToJsonString()}");
                return path;
            }

            // Build a 25-user synthetic extract so ImportChecks (min_previous_records=20, max_drop_percent=30) triggers on partial drops.
            var bigUsersBuilder = new StringBuilder();
            bigUsersBuilder.AppendLine("USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG");
            for (var i = 1; i <= 25; i++)
                bigUsersBuilder.AppendLine($"SYN_U{i:D2},ZC:MM:S4_EXAMPLE_ROLE___:AAA,GROUP-A,User,{i:D2},u{i:D2}@example.com,2025-01-01,9999-12-31,2026-01-01,9999-12-31,N,A,0,");
            var bigUsers = bigUsersBuilder.ToString();

            var rolesPath = await ActivateAsync("roles", "r.csv", SampleRoleCatalog);
            var suffixPath = await ActivateAsync("role_suffixes", "s.csv", SampleRoleSuffix);
            var tcodePath = await ActivateAsync("role_tcodes", "t.csv", SampleRoleTcodes);
            var usersPath = await ActivateAsync("users", "u.csv", bigUsers);
            var sodPath = await ActivateAsync("sod", "m.csv", SampleSod);

            // Scenario 4: Temporarily missing source retains active data with category="missing".
            File.Delete(tcodePath);
            var missingRes = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal("partial", (string)missingRes.Body!["refresh"]!["status"]!);
            var missingSrc = missingRes.Body["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_tcodes")!;
            Assert.Equal("missing", (string)missingSrc["category"]!);
            Assert.True((bool)missingSrc["previous_preserved"]!);
            await File.WriteAllTextAsync(tcodePath, SampleRoleTcodes, new UTF8Encoding(false));

            // Scenario 5a: Exclusively locked file (write in progress on Windows) reports source_in_use and retains active data.
            if (OperatingSystem.IsWindows())
            {
                using (var exclusiveLock = new FileStream(suffixPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    var lockedRes = await PostJsonAsync("/api/refresh", new JsonObject());
                    Assert.Equal("partial", (string)lockedRes.Body!["refresh"]!["status"]!);
                    var lockedSrc = lockedRes.Body["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_suffixes")!;
                    Assert.Equal("source_in_use", (string)lockedSrc["category"]!);
                    Assert.True((bool)lockedSrc["previous_preserved"]!);
                }
            }

            // Scenario 5b: Truncated CSV mid-quote -> malformed_csv, active data preserved.
            await File.WriteAllTextAsync(tcodePath, "EFFECTIVE_ROLE,TCODE,TTEXT\nZM:MM:S4_EXAMPLE_CHILD:,ME21N,\"Truncated quote", new UTF8Encoding(false));
            var truncQuoteRes = await PostJsonAsync("/api/refresh", new JsonObject());
            var truncQuoteSrc = truncQuoteRes.Body!["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_tcodes")!;
            Assert.Equal("malformed_csv", (string)truncQuoteSrc["category"]!);
            Assert.True((bool)truncQuoteSrc["previous_preserved"]!);

            // Scenario 5c: Truncated CSV mid-row (wrong column count) -> malformed_csv, active data preserved.
            await File.WriteAllTextAsync(tcodePath, "EFFECTIVE_ROLE,TCODE,TTEXT\nZM:MM:S4_EXAMPLE_CHILD:,ME21N", new UTF8Encoding(false));
            var truncRowRes = await PostJsonAsync("/api/refresh", new JsonObject());
            var truncRowSrc = truncRowRes.Body!["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "role_tcodes")!;
            Assert.Equal("malformed_csv", (string)truncRowSrc["category"]!);
            Assert.True((bool)truncRowSrc["previous_preserved"]!);
            await File.WriteAllTextAsync(tcodePath, SampleRoleTcodes, new UTF8Encoding(false));

            // Scenario 5d: CopyStableSource refuses a source whose signature mutated before copy.
            Assert.Throws<SourceChangedException>(() => V1DataSources.CopyStableSource(tcodePath, Path.Combine(root, "mutated.csv"), (1L, 0L)));

            // Scenario 5e: Valid-looking partial export (>30% drop) is held (needs_confirmation) and NOT activated during refresh.
            var truncatedHalfUsers = string.Join('\n', bigUsers.Split('\n', StringSplitOptions.RemoveEmptyEntries).Take(6)) + "\n"; // 5 users vs 25 (-80%)
            await File.WriteAllTextAsync(usersPath, truncatedHalfUsers, new UTF8Encoding(false));
            var heldRes = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal("partial", (string)heldRes.Body!["refresh"]!["status"]!);
            var heldSrc = heldRes.Body["refresh"]!["sources"]!.AsArray().Single(s => (string)s!["source"]! == "users")!;
            Assert.Equal("needs_confirmation", (string)heldSrc["category"]!);
            Assert.True((bool)heldSrc["previous_preserved"]!);
            var usersAfterHeld = JsonNode.Parse(await client.GetStringAsync("/api/access/users"))!;
            Assert.Equal(25, (int)usersAfterHeld["total"]!);

            // Scenario 6 & 10: Mixed-generation batch (users updates with a new role before role_suffixes is updated) surfaces missing_role_suffix in Data Health.
            var mixedUsers = bigUsers + "SYN_U26,ZC:MM:S4_NEW_CYCLE_ROLE:AAA,GROUP-A,New,Cycle,u26@example.com,2025-01-01,9999-12-31,2026-01-01,9999-12-31,N,A,0,\n";
            await File.WriteAllTextAsync(usersPath, mixedUsers, new UTF8Encoding(false));
            var mixedRes = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal("changed", (string)mixedRes.Body!["refresh"]!["status"]!);
            var healthMixed = JsonNode.Parse(await client.GetStringAsync("/api/data-health"))!;
            var missingSuffixFinding = healthMixed["findings"]!.AsArray().Single(f => (string)f!["id"]! == "missing_role_suffix")!;
            Assert.Equal(1, (int)missingSuffixFinding["count"]!);

            // Scenario 8: Recovery once the lagging role_suffixes extract arrives clears missing_role_suffix back to 0.
            var updatedSuffix = SampleRoleSuffix + "\nZC,MM,ZC:MM:S4_NEW_CYCLE_ROLE:,AAA,ZC:MM:S4_NEW_CYCLE_ROLE:AAA,,New cycle role\n";
            await File.WriteAllTextAsync(suffixPath, updatedSuffix, new UTF8Encoding(false));
            var recoveredRes = await PostJsonAsync("/api/refresh", new JsonObject());
            Assert.Equal("changed", (string)recoveredRes.Body!["refresh"]!["status"]!);
            var healthRecovered = JsonNode.Parse(await client.GetStringAsync("/api/data-health"))!;
            var recoveredFinding = healthRecovered["findings"]!.AsArray().Single(f => (string)f!["id"]! == "missing_role_suffix")!;
            Assert.Equal(0, (int)recoveredFinding["count"]!);

            // Silence unused variable warnings for paths kept for readability.
            Assert.True(File.Exists(rolesPath) && File.Exists(sodPath));
        }
        finally
        {
            await app.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(root, true); } catch (IOException) { }
        }
    }

    [Fact]
    public void Sod_missing_required_column_values_report_exact_column_names_without_row_data()
    {
        var row = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["RISK"] = "SYN_R99", ["RISK_TYPE"] = "", ["RISK_TEXT"] = " ", ["CRITICITY"] = "H",
            ["ACTVT1"] = "ACT_A", ["ACTVT2"] = "ACT_B", ["ACTIVITY_SLOT"] = "ACTVT1", ["ACTIVITY"] = "ACT_A",
            ["TCODE"] = "ME21N", ["TTEXT"] = "Create PO",
        };
        var error = Assert.Throws<DomainValidationException>(() => SodSource.Build([row]));
        Assert.Contains("RISK_TYPE", error.Message, StringComparison.Ordinal);
        Assert.Contains("RISK_TEXT", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("SYN_R99", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("ME21N", error.Message, StringComparison.Ordinal);

        var (category, message) = V1Refresh.Category(error);
        Assert.Equal("headers", category);
        Assert.Equal(error.Message, message);
    }
}

using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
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
}

using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using AuthLens.Api;

namespace AuthLens.Tests;

/// <summary>Phase 2B contract tests: v1 User Access and Compare Users routes served from the C# domain (equivalence-tested separately against Python).</summary>
public sealed class AccessTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-access-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private HttpClient _client = null!;

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings { DataDirectory = Path.Combine(_root, "data"), Port = 0, AccessToken = _token, JsonConsoleLogging = false });
        await _app.StartAsync();
        _client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        _client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        foreach (var (source, csv) in new[] { ("roles", Csv.Roles(40)), ("role_tcodes", Csv.RoleTcodes(40)), ("users", Csv.Users(Csv.Assignments(25, 3, 40))) })
        {
            var job = JsonNode.Parse(await (await _client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
            for (var i = 0; i < 200 && (string)JsonNode.Parse(await _client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
        }
    }

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private async Task<(HttpStatusCode Status, JsonNode Body)> Get(string path)
    {
        var response = await _client.GetAsync(path);
        return (response.StatusCode, JsonNode.Parse(await response.Content.ReadAsStringAsync())!);
    }

    [Fact]
    public async Task Disabling_user_role_mapping_answers_409_on_every_access_endpoint_and_keeps_the_data()
    {
        async Task SetMapping(bool enabled)
        {
            var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            settings["features"]!["user_role_mapping"] = enabled;
            var saved = await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        }
        await SetMapping(false);
        foreach (var path in new[] { "/api/access/users", "/api/access/users/user0001", "/api/access/exports/users", "/api/access/release-roles", "/api/access/users-selection" })
            Assert.Equal(HttpStatusCode.Conflict, (await Get(path)).Status);
        Assert.Equal(HttpStatusCode.OK, (await Get("/api/roles")).Status);                                  // Role Lookup stays independent
        await SetMapping(true);
        Assert.Equal(HttpStatusCode.OK, (await Get("/api/access/users?show_expired=true")).Status);        // retained data serves again, no reimport
    }

    [Fact]
    public async Task User_list_follows_the_v1_page_shape_filters_and_navigation()
    {
        var (status, page) = await Get("/api/access/users?limit=10&show_expired=true");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal(25, (int)page["total"]!);
        Assert.Equal(10, page["items"]!.AsArray().Count);
        Assert.True((bool)page["loaded"]!);
        Assert.True((bool)page["catalogue_loaded"]!);
        Assert.Equal(["GRP_FIN"], page["groups"]!.AsArray().Select(g => (string)g!));
        Assert.Equal(75, (int)page["export_assignments"]!);
        var row = page["items"]![0]!;
        foreach (var key in new[] { "username", "user_key", "groups", "first_name", "last_name", "email", "account_status", "lock_status", "relevant_roles", "directory_status", "functional_groups", "classification_status" })
            Assert.True(row.AsObject().ContainsKey(key), key);
        Assert.Equal("unavailable", (string)row["directory_status"]!);
        Assert.Equal("USER0000", (string)row["username"]!);

        Assert.Equal(3, (int)(await Get("/api/access/users?roles=ZC:FI:ROLE_0002&show_expired=true")).Body["total"]!);
        Assert.Equal(1, (int)(await Get("/api/access/users?search=USER0007&show_expired=true")).Body["total"]!);
        Assert.Equal("USER0024", (string)(await Get("/api/access/users?descending=true&limit=1&show_expired=true")).Body["items"]![0]!["username"]!);
        var navigation = (await Get("/api/access/users?anchor=user0003&show_expired=true")).Body["navigation"]!;
        Assert.Equal(3, (int)navigation["index"]!);
        Assert.Equal("USER0002", (string)navigation["previous"]!);
        Assert.Equal("USER0004", (string)navigation["next"]!);
        Assert.Equal((HttpStatusCode)422, (await Get("/api/access/users?sort=password")).Status);
        // TBL-03: result tables page up to 250 rows (AuthLens extension of the v1 cap of 100); larger pages are refused
        Assert.Equal(HttpStatusCode.OK, (await Get("/api/access/users?limit=250")).Status);
        Assert.Equal((HttpStatusCode)422, (await Get("/api/access/users?limit=251")).Status);
    }

    [Fact]
    public async Task User_detail_lists_assignments_in_the_v1_shape()
    {
        var (status, detail) = await Get("/api/access/users/user0001?show_expired=true");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("USER0001", (string)detail["username"]!);
        Assert.Equal(3, (int)detail["total"]!);
        Assert.Equal(3, (int)detail["retained_assignments"]!);
        Assert.True((bool)detail["mapping_available"]!);
        var assignment = detail["items"]![0]!;
        Assert.Equal("ZC:FI:ROLE_0001", (string)assignment["role_name"]!);
        Assert.Equal("exact", (string)assignment["match_status"]!);
        Assert.Equal("Role 1", (string)assignment["role_description"]!);
        Assert.Equal(3, (int)assignment["tcode_count"]!);
        Assert.Equal("business", (string)assignment["scope"]!);
        Assert.Single(detail["accounts"]!.AsArray());
        var filtered = (await Get($"/api/access/users/USER0001?show_expired=true&tcodes={Uri.EscapeDataString((string)assignment["tcodes"]![0]!)}")).Body;
        Assert.True((int)filtered["total"]! >= 1);
        Assert.NotEmpty(filtered["items"]![0]!["transaction_roles"]!.AsArray());
        Assert.Contains("not found", (string)(await Get("/api/access/users/NOBODY")).Body["detail"]!);
    }

    [Fact]
    public async Task Comparison_returns_rows_summary_users_and_evidence_in_the_v1_shape()
    {
        var (status, result) = await Get("/api/user-comparison?user_a=USER0001&user_b=user0002&validity=all");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal(4, (int)result["total"]!); // roles 1,2,3 and 2,3,4
        Assert.Equal(2, (int)result["summary"]!["roles"]!["shared"]!);
        Assert.Equal(1, (int)result["summary"]!["roles"]!["a"]!);
        Assert.Equal(["USER0001", "USER0002"], result["users"]!.AsArray().Select(u => (string)u!["username"]!));
        Assert.False((bool)result["users"]![0]!["identity_ambiguous"]!);
        var first = result["items"]![0]!;
        Assert.Equal("ZC:FI:ROLE_0001", (string)first["identifier"]!);
        Assert.Equal("a", (string)first["difference"]!);
        Assert.Equal(1, (int)first["a_total"]!);
        Assert.Equal(["Financial Accounting"], result["areas"]!.AsArray().Select(a => (string)a!));

        var shared = (await Get("/api/user-comparison?user_a=USER0001&user_b=USER0002&validity=all&difference=shared")).Body;
        Assert.Equal(2, (int)shared["total"]!);
        var transactions = (await Get("/api/user-comparison?user_a=USER0001&user_b=USER0002&validity=all&kind=transactions")).Body;
        Assert.True((int)transactions["total"]! > 0);
        Assert.True(transactions["assignment_evidence"]!["a"]!.AsObject().Count > 0);

        var evidence = (await Get("/api/user-comparison/evidence?user_a=USER0001&user_b=USER0002&validity=all&identifier=zc:fi:role_0001&side=a")).Body;
        Assert.Equal(1, (int)evidence["total"]!);
        Assert.Equal("USER0001", (string)evidence["items"]![0]!["username"]!);

        var same = await Get("/api/user-comparison?user_a=USER0001&user_b=user0001");
        Assert.Equal(HttpStatusCode.BadRequest, same.Status);
        Assert.Contains("two different", (string)same.Body["detail"]!);
        Assert.Equal(HttpStatusCode.NotFound, (await Get("/api/user-comparison?user_a=USER0001&user_b=NOBODY")).Status);
        Assert.Equal((HttpStatusCode)422, (await Get("/api/user-comparison?user_a=USER0001&user_b=USER0002&kind=packages")).Status);
    }

    [Fact]
    public void AssignmentDateFilter_enforces_inclusive_validity_boundaries_missing_and_open_ended_dates()
    {
        var today = new DateOnly(2026, 6, 15);

        var expired = new AuthLens.Domain.Roles.AssignmentDateFilter(ValidToPreset: "expired");
        Assert.True(expired.HasFilter);
        Assert.True(expired.IncludesExpired(today));
        Assert.True(expired.Matches("2020-01-01", "2026-06-14", today));
        Assert.False(expired.Matches("2020-01-01", "2026-06-15", today)); // inclusive end date: active on today
        Assert.False(expired.Matches("2020-01-01", "2026-06-20", today));
        Assert.False(expired.Matches("2020-01-01", null, today));
        Assert.False(expired.Matches("2020-01-01", "9999-12-31", today));

        var exp7 = new AuthLens.Domain.Roles.AssignmentDateFilter(ValidToPreset: "expiring_7");
        Assert.False(exp7.IncludesExpired(today));
        Assert.False(exp7.Matches("2020-01-01", "2026-06-14", today));
        Assert.True(exp7.Matches("2020-01-01", "2026-06-15", today));
        Assert.True(exp7.Matches("2020-01-01", "2026-06-22", today));
        Assert.False(exp7.Matches("2020-01-01", "2026-06-23", today));
        Assert.False(exp7.Matches("2020-01-01", null, today));
        Assert.False(exp7.Matches("2020-01-01", "9999-12-31", today));

        var exp30 = new AuthLens.Domain.Roles.AssignmentDateFilter(ValidToPreset: "expiring_30");
        Assert.True(exp30.Matches("2020-01-01", "2026-07-15", today));
        Assert.False(exp30.Matches("2020-01-01", "2026-07-16", today));
        Assert.False(exp30.Matches("2020-01-01", "2026-06-14", today));
        Assert.False(exp30.Matches("2020-01-01", "9999-12-31", today));

        var exp90 = new AuthLens.Domain.Roles.AssignmentDateFilter(ValidToPreset: "expiring_90");
        Assert.True(exp90.Matches("2020-01-01", "2026-09-13", today));
        Assert.False(exp90.Matches("2020-01-01", "2026-09-14", today));
        Assert.False(exp90.Matches("2020-01-01", "9999-12-31", today));

        var customExcludingMissing = new AuthLens.Domain.Roles.AssignmentDateFilter(
            ValidToPreset: "custom",
            ToMin: new DateOnly(2026, 6, 1),
            ToMax: new DateOnly(2026, 6, 30),
            IncludeMissingEnd: false);
        Assert.True(customExcludingMissing.IncludesExpired(today));
        Assert.True(customExcludingMissing.Matches("2020-01-01", "2026-06-01", today));
        Assert.True(customExcludingMissing.Matches("2020-01-01", "2026-06-14", today));
        Assert.True(customExcludingMissing.Matches("2020-01-01", "2026-06-30", today));
        Assert.False(customExcludingMissing.Matches("2020-01-01", "2026-05-31", today));
        Assert.False(customExcludingMissing.Matches("2020-01-01", "2026-07-01", today));
        Assert.False(customExcludingMissing.Matches("2020-01-01", null, today));
        Assert.False(customExcludingMissing.Matches("2020-01-01", "9999-12-31", today));

        var customFutureWithMissing = new AuthLens.Domain.Roles.AssignmentDateFilter(
            ValidToPreset: "custom",
            ToMin: new DateOnly(2026, 6, 20),
            ToMax: new DateOnly(2026, 6, 30),
            IncludeMissingEnd: true);
        Assert.False(customFutureWithMissing.IncludesExpired(today));
        Assert.True(customFutureWithMissing.Matches("2020-01-01", null, today));
        Assert.True(customFutureWithMissing.Matches("2020-01-01", "2026-06-25", today));
        Assert.False(customFutureWithMissing.Matches("2020-01-01", "2026-06-19", today));
    }

    [Fact]
    public async Task Access_users_and_detail_support_valid_to_presets_custom_ranges_and_role_categories()
    {
        var today = DateOnly.FromDateTime(DateTime.Now);
        static string Sap(DateOnly d) => d.ToString("yyyyMMdd", System.Globalization.CultureInfo.InvariantCulture);
        static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

        var tempDir = Directory.CreateTempSubdirectory("authlens-access-rc12-").FullName;
        var token = HostSettings.NewToken();
        var app = AuthLensHost.Build(new HostSettings { DataDirectory = Path.Combine(tempDir, "data"), Port = 0, AccessToken = token, JsonConsoleLogging = false });
        await app.StartAsync();
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.First()) };
        client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, token);
        try
        {
            async Task<(HttpStatusCode Status, JsonNode Body)> LocalGet(string path)
            {
                var resp = await client.GetAsync(path);
                return (resp.StatusCode, JsonNode.Parse(await resp.Content.ReadAsStringAsync())!);
            }

            var rolesCsv = Csv.RolesHeader + "\n" + string.Join('\n',
                "FI;ZC:FI:BIZ_1;Finance Business 1;;;;ZC:FI:BIZ_1",
                "FI;ZC:FI:BIZ_2;Finance Business 2;;;;ZC:FI:BIZ_2",
                "MM;ZO:MM:M:PR_REL_ST_G1_N1:ALL;PR Release G1;;;;ZO:MM:M:PR_REL_ST_G1_N1:ALL",
                "MM;ZO:MM:M:PO_REL_ST_G2_N2:ALL;PO Release G2;;;;ZO:MM:M:PO_REL_ST_G2_N2:ALL",
                "BASIS;ZT:CUSTOM:OTHER_1;Custom Other 1;;;;ZT:CUSTOM:OTHER_1",
                "BASIS;ZT:CUSTOM:OTHER_2;Custom Other 2;;;;ZT:CUSTOM:OTHER_2") + "\n";

            var usersCsv = Csv.UsersHeader + "\n" + string.Join('\n',
                $"U_EXPIRED;ZC:FI:BIZ_1;GRP_A;Exp;User;exp@example.test;20200101;99991231;20200101;{Sap(today.AddDays(-2))};;A",
                $"U_TODAY;ZC:FI:BIZ_1;GRP_A;Today;User;today@example.test;20200101;99991231;20200101;{Sap(today)};;A",
                $"U_D5;ZO:MM:M:PR_REL_ST_G1_N1:ALL;GRP_B;Five;User;d5@example.test;20200101;99991231;20200101;{Sap(today.AddDays(5))};;A",
                $"U_D20;ZC:FI:BIZ_2;GRP_B;Twenty;User;d20@example.test;20200101;99991231;20200101;{Sap(today.AddDays(20))};;A",
                $"U_OTHER_D25;ZT:CUSTOM:OTHER_1;GRP_B;Other;User;other@example.test;20200101;99991231;20200101;{Sap(today.AddDays(25))};;A",
                $"U_D60;ZC:FI:BIZ_2;GRP_A;Sixty;User;d60@example.test;20200101;99991231;20200101;{Sap(today.AddDays(60))};;A",
                $"U_D120;ZC:FI:BIZ_2;GRP_A;Long;User;d120@example.test;20200101;99991231;20200101;{Sap(today.AddDays(120))};;A",
                "U_OPEN;ZT:CUSTOM:OTHER_2;GRP_B;Open;User;open@example.test;20200101;99991231;20200101;99991231;;A",
                "U_MISSING;ZO:MM:M:PO_REL_ST_G2_N2:ALL;GRP_B;Missing;User;missing@example.test;20200101;99991231;20200101;00000000;;A",
                $"U_MULTI;ZC:FI:BIZ_1;GRP_A;Multi;User;multi@example.test;20200101;99991231;20200101;{Sap(today.AddDays(-5))};;A",
                $"U_MULTI;ZO:MM:M:PR_REL_ST_G1_N1:ALL;GRP_A;Multi;User;multi@example.test;20200101;99991231;20200101;{Sap(today.AddDays(3))};;A",
                $"U_MULTI;ZT:CUSTOM:OTHER_1;GRP_A;Multi;User;multi@example.test;20200101;99991231;20200101;{Sap(today.AddDays(25))};;A",
                "U_MULTI;ZC:FI:BIZ_2;GRP_A;Multi;User;multi@example.test;20200101;99991231;20200101;99991231;;A") + "\n";

            foreach (var (source, csv) in new[] { ("roles", rolesCsv), ("users", usersCsv) })
            {
                var importResp = await client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"));
                Assert.True(importResp.IsSuccessStatusCode, await importResp.Content.ReadAsStringAsync());
                var job = JsonNode.Parse(await importResp.Content.ReadAsStringAsync())!;
                string status = "";
                for (var i = 0; i < 200; i++)
                {
                    status = (string)JsonNode.Parse(await client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]!;
                    if (status is "Completed" or "Failed") break;
                    await Task.Delay(50);
                }
                Assert.Equal("Completed", status);
            }

            async Task<string[]> Usernames(string query) =>
                (await LocalGet($"/api/access/users?{query}")).Body["items"]!.AsArray().Select(u => (string)u!["username"]!).OrderBy(x => x, StringComparer.Ordinal).ToArray();

            // Valid to presets (expired auto-includes expired assignments without requiring show_expired=true)
            Assert.Equal(["U_EXPIRED", "U_MULTI"], await Usernames("valid_to_preset=expired"));
            Assert.Equal(["U_D5", "U_MULTI", "U_TODAY"], await Usernames("valid_to_preset=expiring_7"));
            Assert.Equal(["U_D20", "U_D5", "U_MULTI", "U_TODAY"], await Usernames("valid_to_preset=expiring_30"));
            Assert.Equal(["U_D20", "U_D5", "U_D60", "U_MULTI", "U_TODAY"], await Usernames("valid_to_preset=expiring_90"));

            // Custom date range excluding missing end dates (default All roles = business + release)
            Assert.Equal(
                ["U_D20", "U_D60"],
                await Usernames($"valid_to_min={Iso(today.AddDays(15))}&valid_to_max={Iso(today.AddDays(70))}&include_missing_end=false"));

            // Role categories across business (ZC:*), release (ZO:*), and other (ZT:*)
            Assert.Equal(["U_D120", "U_D20", "U_D60", "U_EXPIRED", "U_MULTI", "U_TODAY"], await Usernames("role_category=business&show_expired=true"));
            Assert.Equal(["U_D5", "U_MISSING", "U_MULTI"], await Usernames("role_category=release&show_expired=true"));
            Assert.Equal(["U_MULTI", "U_OPEN", "U_OTHER_D25"], await Usernames("role_category=other&show_expired=true"));

            // Combined filters: category + Valid to preset + selection + CSV export consistency
            Assert.Equal(["U_MULTI", "U_OTHER_D25"], await Usernames("role_category=other&valid_to_preset=expiring_30"));
            var selection = (await LocalGet("/api/access/users-selection?role_category=other&valid_to_preset=expiring_30")).Body;
            Assert.Equal(["U_MULTI", "U_OTHER_D25"], selection["usernames"]!.AsArray().Select(u => (string)u!).OrderBy(x => x, StringComparer.Ordinal).ToArray());

            var exportResponse = await client.GetAsync("/api/access/exports/users?role_category=other&valid_to_preset=expiring_30");
            Assert.Equal(HttpStatusCode.OK, exportResponse.StatusCode);
            var exportCsv = await exportResponse.Content.ReadAsStringAsync();
            Assert.Contains("ZT:CUSTOM:OTHER_1", exportCsv);
            Assert.DoesNotContain("ZC:FI:BIZ_2", exportCsv);
            Assert.DoesNotContain("U_OPEN", exportCsv);

            // User details: scope=other, valid_to_preset=expired, and combined scope+preset
            var otherDetail = (await LocalGet("/api/access/users/U_MULTI?scope=other")).Body;
            Assert.Equal(1, (int)otherDetail["total"]!);
            Assert.Equal("ZT:CUSTOM:OTHER_1", (string)otherDetail["items"]![0]!["role_name"]!);
            Assert.Equal("other", (string)otherDetail["items"]![0]!["scope"]!);

            var expiredDetail = (await LocalGet("/api/access/users/U_MULTI?valid_to_preset=expired")).Body;
            Assert.Equal(1, (int)expiredDetail["total"]!);
            Assert.Equal("ZC:FI:BIZ_1", (string)expiredDetail["items"]![0]!["role_name"]!);

            var combinedDetail = (await LocalGet("/api/access/users/U_MULTI?scope=release&valid_to_preset=expiring_7")).Body;
            Assert.Equal(1, (int)combinedDetail["total"]!);
            Assert.Equal("ZO:MM:M:PR_REL_ST_G1_N1:ALL", (string)combinedDetail["items"]![0]!["role_name"]!);

            // Validation rejects unsupported presets and categories with 422
            Assert.Equal((HttpStatusCode)422, (await LocalGet("/api/access/users?valid_to_preset=unknown")).Status);
            Assert.Equal((HttpStatusCode)422, (await LocalGet("/api/access/users?role_category=invalid")).Status);
            Assert.Equal((HttpStatusCode)422, (await LocalGet("/api/access/users/U_MULTI?valid_to_preset=unknown")).Status);
        }
        finally
        {
            await app.StopAsync();
            await app.DisposeAsync();
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            try { Directory.Delete(tempDir, true); } catch (IOException) { }
        }
    }
}

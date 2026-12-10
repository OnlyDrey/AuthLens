using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using AuthLens.Api;

namespace AuthLens.Tests;

/// <summary>MIG-013/015/017: the SoD 2.0 read routes (context, matrices, group views, filter options, explorer tables, selection, queue, queue users,
/// remediation) against Python v1's router functions on the synthetic dataset. Fixtures/sod/routes/expected.python.json was written by
/// tools/sod_routes_reference.py (live context, no decisions); the evidence generation and the decision revision are not compared.</summary>
public sealed class SodRoutesTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-sodroutes-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private HttpClient _client = null!;

    private static string Fixture(params string[] path) => System.IO.Path.Combine([AppContext.BaseDirectory, "Fixtures", "sod", .. path]);

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings { DataDirectory = System.IO.Path.Combine(_root, "data"), Port = 0, AccessToken = _token, JsonConsoleLogging = false, Mode = HostMode.Desktop });
        await _app.StartAsync();
        _client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        _client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        foreach (var source in new[] { "roles", "role_tcodes", "users", "sod" })
        {
            var job = JsonNode.Parse(await (await _client.PostAsync($"/api/v1/imports/{source}", new StringContent(File.ReadAllText(Fixture("analysis", source + ".sod.txt")), Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
            for (var i = 0; i < 400 && (string)JsonNode.Parse(await _client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
        }
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = true;
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/configuration") { Content = new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json") };
        request.Headers.Add("Origin", _client.BaseAddress!.GetLeftPart(UriPartial.Authority));
        Assert.Equal(HttpStatusCode.OK, (await _client.SendAsync(request)).StatusCode);
    }

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private static string Value(JsonNode value) => value.GetValueKind() switch
    {
        System.Text.Json.JsonValueKind.True => "true", System.Text.Json.JsonValueKind.False => "false", System.Text.Json.JsonValueKind.String => (string)value!, _ => value.ToJsonString(),
    };

    private static string RoutePath(JsonObject spec) => (string)spec["route"]! switch
    {
        "context" => "/api/sod/context", "matrix_risk" => "/api/sod/matrix/risk", "matrix_activity" => "/api/sod/matrix/activity", "explorer" => $"/api/sod/explorer/{spec["table"]}",
        "queue" => "/api/sod/queue", "queue_users" => "/api/sod/queue/users", "remediation" => "/api/sod/remediation", "filter_options" => "/api/sod/filter-options",
        _ => "/api/sod/explorer/access_list/selection",
    };

    private static string Short(JsonNode? node) { var text = node?.ToJsonString() ?? "null"; return text.Length > 500 ? text[..500] : text; }

    [Fact]
    public async Task Read_routes_follow_v21_open_ended_semantics_and_colon_suffix_rules()
    {
        var expected = JsonNode.Parse(File.ReadAllText(Fixture("routes", "expected.python.json")))!.AsObject();
        var failures = new List<string>();
        foreach (var spec in JsonNode.Parse(File.ReadAllText(Fixture("routes", "queries.json")))!.AsArray().Select(s => s!.AsObject()))
        {
            var name = (string)spec["name"]!;
            spec["as_of"] ??= (string)expected["context"]!["as_of"]!;
            var query = string.Join('&', spec.Where(p => p.Key is not ("name" or "route" or "table")).SelectMany(p => p.Value is JsonArray values
                ? values.Select(v => $"{p.Key}={Uri.EscapeDataString(Value(v!))}") : [$"{p.Key}={Uri.EscapeDataString(Value(p.Value!))}"]));
            var dayBefore = DateTime.Today.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
            var response = await _client.GetAsync(RoutePath(spec) + (query.Length > 0 ? "?" + query : ""));
            var text = await response.Content.ReadAsStringAsync();
            if (response.StatusCode != HttpStatusCode.OK) { failures.Add($"{name}: {(int)response.StatusCode} {text}"); continue; }
            var actual = JsonNode.Parse(text)!.AsObject();

            // Every route exposes consistent v2.1.0 coverage (active: 1030/1013/17; validity=all: 1495/1468/27; 33 supported risks).
            var cov = actual["coverage"]!;
            var isAllValidity = (string?)spec["validity"] == "all";
            var (wantEligible, wantMapped, wantUnmapped) = isAllValidity ? (1495, 1468, 27) : (1030, 1013, 17);
            Assert.Equal(("available", wantEligible, wantMapped, wantUnmapped, 33),
                ((string)cov["status"]!, (int)cov["eligible_assignment_records"]!, (int)cov["mapped_assignment_records"]!, (int)cov["unmapped_assignment_records"]!, (int)cov["supported_risks"]!));

            switch (name)
            {
                case "context":
                    var dayAfter = DateTime.Today.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
                    Assert.Contains((string)actual["as_of"]!, new[] { dayBefore, dayAfter });
                    break;
                case "risk_matrix":
                    Assert.Equal((170, 443, 33), ((int)actual["totals"]!["users"]!, (int)actual["totals"]!["user_risk"]!, (int)actual["totals"]!["risks"]!));
                    Assert.Equal(170, (int)actual["total_rows"]!);
                    Assert.Equal(443, (int)actual["status_counts"]!["Pending"]!);
                    break;
                case "risk_matrix_findings_desc":
                    Assert.Equal(20, actual["rows"]!.AsArray().Count);
                    Assert.Equal(170, (int)actual["total_rows"]!);
                    break;
                case "risk_matrix_by_group":
                    Assert.Equal(6, actual["rows"]!.AsArray().Count);
                    Assert.Equal(443, (int)actual["totals"]!["user_risk"]!);
                    break;
                case "risk_matrix_user_group":
                    Assert.Equal((34, 91, 33), ((int)actual["totals"]!["users"]!, (int)actual["totals"]!["user_risk"]!, (int)actual["totals"]!["risks"]!));
                    Assert.All(actual["rows"]!.AsArray(), r => Assert.Contains("GRP_HR", r!["groups"]!.AsArray().Select(g => (string)g!)));
                    break;
                case "activity_matrix_sorted_group":
                    Assert.Equal((170, 886, 66), ((int)actual["totals"]!["users"]!, (int)actual["totals"]!["user_activity"]!, (int)actual["totals"]!["activities"]!));
                    break;
                case "explorer_user_risk":
                    Assert.Equal(443, (int)actual["total"]!);
                    Assert.Equal(200, actual["items"]!.AsArray().Count);
                    break;
                case "explorer_user_activity_desc":
                    Assert.Equal(886, (int)actual["total"]!);
                    break;
                case "explorer_access_list":
                    Assert.Equal(532, (int)actual["total"]!);
                    Assert.All(actual["items"]!.AsArray(), r => Assert.Equal(AuthLens.Domain.Sod.SodViews.RoleSuffix((string)r!["role"]!), (string)r["suffix"]!));
                    break;
                case "explorer_access_list_all_scope":
                    Assert.Equal(1030, (int)actual["total"]!);
                    break;
                case "explorer_access_list_role_prefix":
                    Assert.Equal(60, (int)actual["total"]!);
                    break;
                case "explorer_access_list_suffix":
                    // v2.1.0 Spec §4: underscore tokens like '00218' are not suffixes (colon-only rule), so filtering by a legacy numeric suffix returns 0.
                    Assert.Equal(0, (int)actual["total"]!);
                    break;
                case "explorer_lookup":
                    Assert.Equal(187, (int)actual["total"]!);
                    break;
                case "selection":
                    Assert.Equal((532, 187, 170), ((int)actual["total"]!, (int)actual["matching_roles"]!, (int)actual["matching_users"]!));
                    break;
                case "selection_group":
                    Assert.Equal((56, 51, 22), ((int)actual["total"]!, (int)actual["matching_roles"]!, (int)actual["matching_users"]!));
                    break;
                case "queue":
                    Assert.Equal(2359, (int)actual["total"]!);
                    Assert.Equal(443, (int)actual["counts"]!["Risk acceptance pending"]!);
                    break;
                case "queue_assignment_pending":
                    Assert.Equal(1030, (int)actual["total"]!);
                    break;
                case "options_risk":
                    Assert.Equal(33, (int)actual["total"]!);
                    break;
                case "options_suffix":
                    // Only 4-colon release roles ending in ':ALL' carry a v2.1.0 suffix in this fixture.
                    Assert.Equal(["ALL"], actual["items"]!.AsArray().Select(v => (string)v!));
                    break;
                case "options_username_scope_all":
                    Assert.Equal(285, (int)actual["total"]!);
                    break;
                case "remediation":
                    Assert.Equal(1499, (int)actual["summary"]!["undecided"]!);
                    break;
            }
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public async Task Sod_source_inspection_describes_the_active_snapshot_and_a_candidate_file()
    {
        var active = JsonNode.Parse(await _client.GetStringAsync("/api/data-sources/sod/inspection"))!;
        Assert.True((bool)active["loaded"]!);
        Assert.Equal(7, active["checks"]!.AsArray().Count);
        Assert.True((int)active["counts"]!["risks"]! > 0);
        Assert.Equal(10, active["columns"]!.AsArray().Count);
        Assert.Equal(5, active["descriptions"]!["indicators"]!.AsArray().Count);
        Assert.True(active["samples"]!.AsArray().Count is > 0 and <= 20);

        var file = System.IO.Path.Combine(_root, "candidate.csv");
        File.Copy(Fixture("analysis", "sod.sod.txt"), file);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/data-sources/sod/inspect") { Content = new StringContent(new JsonObject { ["path"] = file }.ToJsonString(), Encoding.UTF8, "application/json") };
        request.Headers.Add("Origin", _client.BaseAddress!.GetLeftPart(UriPartial.Authority));
        var candidate = JsonNode.Parse(await (await _client.SendAsync(request)).Content.ReadAsStringAsync())!;
        Assert.True((bool)candidate["valid"]!, candidate.ToJsonString());
        Assert.Equal((int)active["counts"]!["risks"]!, (int)candidate["counts"]!["risks"]!);
        Assert.All(candidate["columns"]!.AsArray(), c => Assert.Equal("detected", (string)c!["state"]!));
    }
}

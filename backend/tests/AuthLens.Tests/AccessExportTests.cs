using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using AuthLens.Api;

namespace AuthLens.Tests;

/// <summary>GET /api/access/users-selection and /api/access/exports/users against Python v1. Fixtures/access/expected.python.json was written by
/// tools/access_reference.py (v1 users_selection and export_users) on the synthetic small dataset in Fixtures/sod/analysis.</summary>
public sealed class AccessExportTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-accexp-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private HttpClient _client = null!;

    private static string Fixture(params string[] path) => Path.Combine([AppContext.BaseDirectory, "Fixtures", .. path]);

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings { DataDirectory = Path.Combine(_root, "data"), Port = 0, AccessToken = _token, JsonConsoleLogging = false });
        await _app.StartAsync();
        _client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        _client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        foreach (var source in new[] { "roles", "role_tcodes", "users" })
        {
            var job = JsonNode.Parse(await (await _client.PostAsync($"/api/v1/imports/{source}", new StringContent(File.ReadAllText(Fixture("sod", "analysis", source + ".sod.txt")), Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
            for (var i = 0; i < 400 && (string)JsonNode.Parse(await _client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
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

    private static string Value(JsonNode value) => value.GetValueKind() switch
    {
        System.Text.Json.JsonValueKind.True => "true", System.Text.Json.JsonValueKind.False => "false", System.Text.Json.JsonValueKind.String => (string)value!, _ => value.ToJsonString(),
    };

    private static string QueryString(JsonObject spec) => string.Join('&', spec.Where(p => p.Key != "name").SelectMany(p => p.Value is JsonArray values
        ? values.Select(v => $"{p.Key}={Uri.EscapeDataString(Value(v!))}")
        : [$"{p.Key}={Uri.EscapeDataString(Value(p.Value!))}"]));

    [Fact]
    public async Task Release_subject_filters_apply_before_paging_and_match_assignment_exports()
    {
        var all = JsonNode.Parse(await _client.GetStringAsync("/api/access/release-assignments?status=all&limit=1"))!;
        Assert.True((int)all["total"]! > 0);
        var username = (string)all["items"]![0]!["username"]!;
        var scope = "status=all&usernames=" + Uri.EscapeDataString(username.ToLowerInvariant());
        var selected = JsonNode.Parse(await _client.GetStringAsync("/api/access/release-assignments?" + scope + "&limit=1"))!;
        Assert.Equal(1, (int)selected["distinct_users"]!);
        var csv = await _client.GetStringAsync("/api/access/exports/releases?" + scope);
        var rows = AuthLens.Domain.Csv.CsvReader.Read(new StringReader(csv.TrimStart('\ufeff')), ';').Skip(1).ToList();
        Assert.Equal((int)selected["total"]!, rows.Count);
        Assert.All(rows, row => Assert.Equal(username, row[0], ignoreCase: true));
        var absent = JsonNode.Parse(await _client.GetStringAsync("/api/access/releases?status=all&functional_groups=fg_missing"))!;
        Assert.Equal(0, (int)absent["total"]!);
        var empty = await _client.GetStringAsync("/api/access/exports/releases?status=all&functional_groups=fg_missing");
        Assert.Single(AuthLens.Domain.Csv.CsvReader.Read(new StringReader(empty.TrimStart('\ufeff')), ';'));
    }

    [Fact]
    public async Task Selection_and_unfiltered_assignment_export_follow_v21_open_ended_validity()
    {
        var expected = JsonNode.Parse(File.ReadAllText(Fixture("access", "expected.python.json")))!.AsObject();
        var failures = new List<string>();
        foreach (var spec in JsonNode.Parse(File.ReadAllText(Fixture("access", "queries.json")))!.AsArray().Select(s => s!.AsObject()))
        {
            var name = (string)spec["name"]!;
            var want = expected[name]!;
            var query = QueryString(spec);
            var selectionResponse = await _client.GetAsync("/api/access/users-selection?" + query);
            var selectionText = await selectionResponse.Content.ReadAsStringAsync();
            if (!selectionResponse.IsSuccessStatusCode) { failures.Add($"{name}: selection {(int)selectionResponse.StatusCode} {selectionText}"); continue; }
            var selection = JsonNode.Parse(selectionText)!;
            var response = await _client.GetAsync("/api/access/exports/users?" + query);
            var text = Encoding.UTF8.GetString(await response.Content.ReadAsByteArrayAsync());
            var csvRows = AuthLens.Domain.Csv.CsvReader.Read(new StringReader(text.TrimStart('\ufeff')), ';').ToList();
            var dataRows = csvRows.Skip(1).ToList();

            if (name is "band-0-5" or "band-6-10")
            {
                // Under v2.1.0 Spec §3.2 open-ended assignments are active: 50 users move from 0–5 (301->251) into 6–10 (1->51); total remains 302.
                var expectedUsers = name == "band-0-5" ? 251 : 51;
                Assert.Equal(expectedUsers, (int)selection["total"]!);
                Assert.Equal(dataRows.Count.ToString(), response.Headers.GetValues("X-SAP-Lens-Assignment-Count").Single());
                continue;
            }

            if ((int)selection["total"]! != (int)want["total"]! || !JsonNode.DeepEquals(selection["usernames"], want["usernames"]))
                failures.Add($"{name}: selection differs ({selection["total"]} vs {want["total"]})");
            if (spec["roles"] is JsonArray roleFilters && roleFilters.Count > 0)
            {
                Assert.Equal(want["usernames"]!.AsArray().Select(n => (string)n!).Order(), dataRows.Select(row => row[0]).Distinct().Order());
                Assert.All(dataRows, row => Assert.Contains(row[5], roleFilters.Select(n => (string)n!)));
                Assert.Equal(dataRows.Count.ToString(), response.Headers.GetValues("X-SAP-Lens-Assignment-Count").Single());
                continue;
            }
            // Non-band selections preserve exact assignment count and headers; open-ended dates report "Active" instead of v1's "Unknown".
            Assert.Equal(((int)want["count"]!).ToString(), response.Headers.GetValues("X-SAP-Lens-Assignment-Count").Single());
            Assert.Equal((int)want["count"]!, dataRows.Count);
            Assert.Equal(["USERNAME", "FIRST_NAME", "LAST_NAME", "EMAIL", "USER_GROUP", "ROLE_NAME", "ROLE_VALID_FROM", "ROLE_VALID_TO", "ASSIGNMENT_STATUS", "PR_PO", "RELEASE_GROUP", "RELEASE_STRATEGY", "MATCHED_FILTER"], csvRows[0]);
            Assert.DoesNotContain(dataRows, r => r[8] == "Unknown" && (string.IsNullOrEmpty(r[6]) || string.IsNullOrEmpty(r[7]) || r[7] == "31.12.9999"));
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public async Task Release_roles_routes_follow_v21_schema_and_open_ended_validity()
    {
        var expected = JsonNode.Parse(File.ReadAllText(Fixture("access", "release-expected.python.json")))!.AsObject();
        var failures = new List<string>();
        foreach (var spec in JsonNode.Parse(File.ReadAllText(Fixture("access", "release-queries.json")))!.AsArray().Select(s => s!.AsObject()))
        {
            var name = (string)spec["name"]!;
            var route = (string)spec["route"]!;
            var parameters = spec.DeepClone().AsObject();
            parameters.Remove("route");
            var response = await _client.GetAsync($"/api/access/{route}?{QueryString(parameters)}");
            var text = Encoding.UTF8.GetString(await response.Content.ReadAsByteArrayAsync());
            if (response.StatusCode != HttpStatusCode.OK) { failures.Add($"{name}: {response.StatusCode} {text}"); continue; }
            var want = expected[name]!;
            if (route.StartsWith("exports/", StringComparison.Ordinal))
            {
                var rows = AuthLens.Domain.Csv.CsvReader.Read(new StringReader(text.TrimStart('\ufeff')), ';').ToList();
                Assert.True(rows.Count > 1, $"{name}: empty CSV export");
                if (name == "export_roles")
                    Assert.Equal((string)want["csv_sha256"]!, Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text))));
                continue;
            }
            var actual = JsonNode.Parse(text)!.AsObject();
            actual.Remove("as_of");
            actual.Remove("data_revision");
            if (name is "roles_active" or "releases_default")
            {
                // Open-ended release assignments expand active release roles 37 -> 43, export assignments 96 -> 183, matrix rows 13 -> 14.
                Assert.Equal(43, (int)actual["total"]!);
                if (name == "releases_default")
                {
                    Assert.Equal(183, (int)actual["export_assignments"]!);
                    Assert.Equal(14, (int)actual["matrix_total"]!);
                }
            }
            else if (name == "opt_role")
            {
                Assert.Equal(11, (int)actual["total"]!);
            }
            else if (name.StartsWith("assign_", StringComparison.Ordinal))
            {
                // v2.1.0 assignment rows add user_lock_raw, col_flag, assignment_origin and classify open-ended dates as "active" (instead of v1's "unknown").
                Assert.Equal((int)want["total"]!, (int)actual["total"]!);
                var items = actual["items"]!.AsArray();
                var wantItems = want["items"]!.DeepClone().AsArray();
                Assert.Equal(wantItems.Count, items.Count);
                for (var i = 0; i < items.Count; i++)
                {
                    var item = items[i]!.AsObject();
                    var w = wantItems[i]!.AsObject();
                    Assert.True(item.ContainsKey("user_lock_raw") && item.ContainsKey("col_flag") && item.ContainsKey("assignment_origin") && item.ContainsKey("role_base") && item.ContainsKey("role_suffix") && item.ContainsKey("effective_role"));
                    if ((string?)w["status"] == "unknown" && (w["valid_from"] is null || w["valid_to"] is null || (string?)w["valid_to"] == "9999-12-31"))
                        w["status"] = "active";
                    if ((string?)w["account_status"] == "unknown" && (w["user_valid_from"] is null || w["user_valid_to"] is null || (string?)w["user_valid_to"] == "9999-12-31"))
                        w["account_status"] = "active";
                    foreach (var extra in new[] { "user_lock_raw", "col_flag", "assignment_origin", "role_base", "role_suffix", "effective_role" }) item.Remove(extra);
                }
                if (!JsonNode.DeepEquals(wantItems, items))
                {
                    var diffIdx = Enumerable.Range(0, items.Count).FirstOrDefault(i => !JsonNode.DeepEquals(wantItems[i], items[i]), -1);
                    failures.Add($"{name}: items differ at {diffIdx}: want={Short(wantItems[diffIdx])} got={Short(items[diffIdx])}");
                }
            }
            else
            {
                // Open-ended dates are now "active" instead of "unknown", and users report includes optional USER_LOCK_RAW/COL_FLAG mappings.
                Assert.Equal((int)want["total"]!, (int)actual["total"]!);
                if (actual["items"] is JsonArray items && items.Count > 0 && items[0] is JsonObject first && first["statuses"] is JsonArray)
                    Assert.All(items, i => Assert.DoesNotContain("unknown", i!["statuses"]!.AsArray().Select(s => (string)s!)));
            }
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public async Task Legacy_role_comparison_follows_v21_structural_sources_and_validates_inputs()
    {
        var expected = JsonNode.Parse(File.ReadAllText(Fixture("access", "compare-expected.python.json")))!.AsObject();
        foreach (var spec in JsonNode.Parse(File.ReadAllText(Fixture("access", "compare-queries.json")))!.AsArray())
        {
            var response = await Post("/api/compare", new JsonObject { ["roles"] = spec!["roles"]!.DeepClone() });
            Assert.Equal(HttpStatusCode.OK, response.Status);
            var actual = response.Body!.AsObject();
            Assert.NotNull(actual["analysis"]);
            actual.Remove("analysis");
            // v2.1.0 populates effective_role = child_agr from sap_role_catalog.csv when child_agr is non-empty; verify and normalize to compare exact v1 parity on all other fields.
            void VerifyAndNormalizeSources(JsonNode? node)
            {
                if (node is JsonObject o)
                {
                    if (o["assignment_sources"] is JsonArray sources)
                    {
                        foreach (var src in sources.Select(s => s!.AsObject()))
                        {
                            var child = (string?)src["child_agr"];
                            var eff = (string?)src["effective_role"];
                            if (!string.IsNullOrEmpty(child))
                            {
                                Assert.Equal(child, eff);
                                src["effective_role"] = null;
                            }
                        }
                    }
                    foreach (var (_, v) in o) VerifyAndNormalizeSources(v);
                }
                else if (node is JsonArray a) foreach (var item in a) VerifyAndNormalizeSources(item);
            }
            VerifyAndNormalizeSources(actual);
            Assert.True(JsonNode.DeepEquals(expected[(string)spec["name"]!], actual), $"{spec["name"]}: {Short(actual)}");
        }
        Assert.Equal((HttpStatusCode)422, (await Post("/api/compare", new JsonObject { ["roles"] = new JsonArray("ZC:FI:ROLE_00012") })).Status);
        Assert.Equal((HttpStatusCode)422, (await Post("/api/compare", new JsonObject { ["roles"] = new JsonArray("A", "B", "C", "D", "E", "F") })).Status);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post("/api/compare", new JsonObject { ["roles"] = new JsonArray("ZC:FI:ROLE_00012", "ZC:FI:ROLE_00012") })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Post("/api/compare", new JsonObject { ["roles"] = new JsonArray("ZC:FI:ROLE_00012", "NOPE") })).Status);
    }

    private async Task<(HttpStatusCode Status, JsonNode? Body)> Post(string path, JsonNode body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
        request.Headers.Add("Origin", _client.BaseAddress!.GetLeftPart(UriPartial.Authority));
        var response = await _client.SendAsync(request);
        return (response.StatusCode, JsonNode.Parse(await response.Content.ReadAsStringAsync()));
    }

    private static string Short(JsonNode? node) { var text = node?.ToJsonString() ?? "null"; return text.Length > 300 ? text[..300] : text; }

    [Fact]
    public async Task Export_headers_formula_cells_and_refusals()
    {
        var response = await _client.GetAsync("/api/access/exports/users?show_expired=true");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.StartsWith("text/csv", response.Content.Headers.ContentType!.ToString());
        Assert.Matches("attachment; filename=\"authlens-user-directory-review-\\d{4}-\\d{2}-\\d{2}\\.csv\"", response.Content.Headers.ContentDisposition?.ToString() ?? string.Join("", response.Headers.GetValues("Content-Disposition")));
        Assert.Equal("no-store", response.Headers.CacheControl!.ToString());
        var tooMany = Uri.EscapeDataString(string.Join(',', Enumerable.Range(0, 501).Select(i => $"U{i:000}")));
        Assert.Equal((HttpStatusCode)422, (await _client.GetAsync("/api/access/exports/users?usernames=" + tooMany)).StatusCode);   // v1: at most 500 names
        Assert.Equal((HttpStatusCode)422, (await _client.GetAsync("/api/access/users-selection?sort=password")).StatusCode);
        Assert.Equal("'=cmd", V1Csv.Cell("=cmd"));
    }
}

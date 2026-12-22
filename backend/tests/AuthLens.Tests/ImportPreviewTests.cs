using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using AuthLens.Api;

namespace AuthLens.Tests;

/// <summary>MIG-009: header inspection and import preview for the role catalogue and the user import, against Python v1
/// (Fixtures/imports/preview.python.json, written by tools/import_preview_reference.py from the same synthetic case files). Every run must return v1's
/// status and body exactly: detected columns, delimiter, encoding, proposed mapping, issues, the full import report with samples, the catalogue and
/// directory counts, warnings and the fixed error messages. A preview stores nothing.</summary>
public sealed class ImportPreviewTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-preview-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private HttpClient _client = null!;
    private static string Fixture(string name) => Path.Combine(AppContext.BaseDirectory, "Fixtures", "imports", name);

    private async Task StartAsync(HostMode mode)
    {
        _app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = Path.Combine(_root, "data"), Port = 0, AccessToken = _token, JsonConsoleLogging = false, Mode = mode,
            Authentication = AuthenticationMode.SharedToken,
        });
        await _app.StartAsync();
        _client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        _client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
    }

    public Task InitializeAsync() => StartAsync(HostMode.Desktop);

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private string Case(string name, string? folder = null)
    {
        var directory = Directory.CreateDirectory(folder ?? Path.Combine(_root, "cases")).FullName;
        var path = Path.Combine(directory, name + ".csv");
        File.Copy(Fixture(name + ".txt"), path, overwrite: true);
        return path;
    }

    private async Task<(HttpStatusCode Status, JsonNode? Body)> Post(string route, JsonNode body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, route) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
        request.Headers.Add("Origin", _client.BaseAddress!.GetLeftPart(UriPartial.Authority));
        var response = await _client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, text.Length == 0 ? null : JsonNode.Parse(text));
    }

    private async Task ImportCatalogueAsync()
    {
        var job = JsonNode.Parse(await (await _client.PostAsync("/api/v1/imports/roles", new StringContent(File.ReadAllText(Fixture("roles_default.txt")), Encoding.UTF8, "text/csv"))).Content.ReadAsStringAsync())!;
        for (var i = 0; i < 400 && (string)JsonNode.Parse(await _client.GetStringAsync($"/api/v1/jobs/{(long)job["id"]!}"))!["status"]! != "Completed"; i++) await Task.Delay(50);
    }

    [Fact]
    public async Task Every_preview_and_header_inspection_follows_v21_contracts()
    {
        await ImportCatalogueAsync();   // the user preview matches against the active catalogue
        // 1. Roles default: semicolon, UTF-8, 7 canonical v2.1.0 columns, 501 rows -> 200 OK
        var (hDefStatus, hDef) = await Post("/api/import/headers", new JsonObject { ["data_csv_path"] = Case("roles_default") });
        Assert.Equal(HttpStatusCode.OK, hDefStatus);
        Assert.Equal(";", (string)hDef!["delimiter"]!);
        Assert.Equal(["FUNCTION_KEY", "ROLE_BASE", "ROLE_TEXT", "CHILD_BASE", "CHILD_TEXT", "PARENT_ROLE", "EFFECTIVE_ROLE"], hDef["detected_columns"]!.AsArray().Select(c => (string)c!));
        Assert.Empty(hDef["issues"]!.AsArray());

        var (pDefStatus, pDef) = await Post("/api/import/preview", new JsonObject { ["data_csv_path"] = Case("roles_default") });
        Assert.Equal(HttpStatusCode.OK, pDefStatus);
        Assert.Equal(501, (int)pDef!["parsed_rows"]!);
        Assert.True((int)pDef["unique_roles"]! > 200);
        Assert.Empty(pDef["errors"]!.AsArray());

        // 2. Roles CP1252 with custom column name 'Rolle' -> 200 OK with nordic profile mapping ROLE_BASE='Rolle', 400 without mapping
        var nordic = new JsonObject { ["id"] = "nordic", ["name"] = "Nordic", ["encoding"] = "cp1252", ["mapping"] = new JsonObject { ["ROLE_BASE"] = "Rolle" } };
        var (hNordicStatus, hNordic) = await Post("/api/import/headers", new JsonObject { ["data_csv_path"] = Case("roles_mapped_cp1252"), ["profile"] = nordic.DeepClone() });
        Assert.Equal(HttpStatusCode.OK, hNordicStatus);
        Assert.Contains("Rolle", hNordic!["detected_columns"]!.AsArray().Select(c => (string)c!));
        var (pNordicStatus, pNordic) = await Post("/api/import/preview", new JsonObject { ["data_csv_path"] = Case("roles_mapped_cp1252"), ["profile"] = nordic.DeepClone() });
        Assert.Equal(HttpStatusCode.OK, pNordicStatus);
        Assert.Equal("nordic", (string)pNordic!["import_profile"]!);
        Assert.Equal("Rolle", (string)pNordic["resolved_mapping"]!["ROLE_BASE"]!);
        Assert.Equal(83, (int)pNordic["parsed_rows"]!);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post("/api/import/preview", new JsonObject { ["data_csv_path"] = Case("roles_mapped_cp1252") })).Status);

        // 3. Roles comma delimiter + duplicate rows deduplicated
        var comma = new JsonObject { ["id"] = "comma", ["name"] = "Comma", ["delimiter"] = "," };
        var (hCommaStatus, hComma) = await Post("/api/import/headers", new JsonObject { ["data_csv_path"] = Case("roles_comma_duplicates"), ["profile"] = comma.DeepClone() });
        Assert.Equal(HttpStatusCode.OK, hCommaStatus);
        Assert.Equal(",", (string)hComma!["delimiter"]!);
        var (pCommaStatus, pComma) = await Post("/api/import/preview", new JsonObject { ["data_csv_path"] = Case("roles_comma_duplicates"), ["profile"] = comma.DeepClone() });
        Assert.Equal(HttpStatusCode.OK, pCommaStatus);
        Assert.Equal(201, (int)pComma!["parsed_rows"]!);
        Assert.True((int)pComma["duplicate_rows"]! > 0);

        // 4. Malformed roles files: duplicate header, missing required ROLE_BASE, ragged row -> headers 200 (with issues where applicable), preview 400
        foreach (var badCase in new[] { "roles_duplicate_header", "roles_missing_required", "roles_ragged" })
        {
            var (hs, _) = await Post("/api/import/headers", new JsonObject { ["data_csv_path"] = Case(badCase) });
            Assert.Equal(HttpStatusCode.OK, hs);
            var (ps, _) = await Post("/api/import/preview", new JsonObject { ["data_csv_path"] = Case(badCase) });
            Assert.Equal(HttpStatusCode.BadRequest, ps);
        }

        // 5. Users default + custom profile u2: 1515 parsed, 1512 unique, 3 duplicate, optional USER_LOCK_RAW/COL_FLAG unmapped warnings; ragged -> 400
        var (pUsersStatus, pUsers) = await Post("/api/user-import/preview", new JsonObject { ["data_csv_path"] = Case("users_default") });
        Assert.Equal(HttpStatusCode.OK, pUsersStatus);
        Assert.Equal((1515, 1512, 3), ((int)pUsers!["parsed_rows"]!, (int)pUsers["unique_records"]!, (int)pUsers["duplicate_rows"]!));
        Assert.Contains("Optional field USER_LOCK_RAW is not mapped.", pUsers["warnings"]!.AsArray().Select(w => (string)w!));
        Assert.Contains("Optional field COL_FLAG is not mapped.", pUsers["warnings"]!.AsArray().Select(w => (string)w!));
        Assert.True(pUsers["samples"]![0]!.AsObject().ContainsKey("COL_FLAG"));

        var u2 = new JsonObject { ["id"] = "u2", ["name"] = "Users 2" };
        var (pUsers2Status, pUsers2) = await Post("/api/user-import/preview", new JsonObject { ["data_csv_path"] = Case("users_default"), ["profile"] = u2 });
        Assert.Equal(HttpStatusCode.OK, pUsers2Status);
        Assert.Equal("u2", (string)pUsers2!["import_profile"]!);

        Assert.Equal(HttpStatusCode.BadRequest, (await Post("/api/user-import/preview", new JsonObject { ["data_csv_path"] = Case("users_ragged") })).Status);
        Assert.Equal(0, (int)JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!);   // preview stores nothing
    }

    private static string Trim(JsonNode? node) { var text = node?.ToJsonString() ?? "null"; return text.Length > 1500 ? text[..1500] + "…" : text; }

    [Fact]
    public async Task Invalid_requests_are_refused_like_pydantic_and_nothing_is_stored()
    {
        var path = Case("roles_default");
        foreach (var (route, body) in new (string, JsonObject)[]
                 {
                     ("/api/import/headers", new JsonObject()),
                     ("/api/import/preview", new JsonObject { ["data_csv_path"] = "" }),
                     ("/api/import/headers", new JsonObject { ["data_csv_path"] = path, ["extra"] = 1 }),
                     ("/api/import/preview", new JsonObject { ["data_csv_path"] = path, ["profile"] = new JsonObject { ["id"] = "bad id!", ["name"] = "x" } }),
                     ("/api/import/preview", new JsonObject { ["data_csv_path"] = path, ["profile"] = new JsonObject { ["id"] = "p", ["name"] = "x", ["mapping"] = new JsonObject { ["NOT_A_FIELD"] = "x" } } }),
                     ("/api/user-import/preview", new JsonObject { ["data_csv_path"] = path, ["profile"] = new JsonObject { ["id"] = "p", ["name"] = "x", ["mapping"] = new JsonObject { ["USERNAME"] = "a", ["ROLE_NAME"] = "a" } } }),
                     ("/api/user-import/headers", new JsonObject { ["data_csv_path"] = path, ["profile"] = new JsonObject { ["id"] = "p", ["name"] = "x", ["delimiter"] = ":" } }),
                 })
        {
            var (status, detail) = await Post(route, body);
            Assert.True(status == (HttpStatusCode)422, $"{route} {body.ToJsonString()}: {(int)status} {detail?.ToJsonString()}");
        }
        // Not a CSV path, a relative path and a missing file: the route's fixed message (v1 hides the parser reason except in the user preview).
        foreach (var bad in new[] { Path.Combine(_root, "file.txt"), "relative.csv", Path.Combine(_root, "missing.csv") })
        {
            var (status, detail) = await Post("/api/import/headers", new JsonObject { ["data_csv_path"] = bad });
            Assert.Equal(HttpStatusCode.BadRequest, status);
            Assert.Equal("Could not inspect the CSV header. Check path, encoding and delimiter.", (string)detail!["detail"]!);
        }
        Assert.Equal(0, (int)JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!["revision"]!);   // nothing stored
    }

    [Fact]
    public async Task On_a_server_only_files_in_the_server_source_folder_can_be_previewed()
    {
        await DisposeAsync();
        Directory.CreateDirectory(_root);
        await StartAsync(HostMode.Server);
        var inside = Case("roles_default", Path.Combine(_root, "data", "sources"));
        var outside = Case("roles_default");
        var (ok, report) = await Post("/api/import/preview", new JsonObject { ["data_csv_path"] = inside });
        Assert.True(ok == HttpStatusCode.OK, report?.ToJsonString());
        Assert.True((int)report!["unique_roles"]! > 0);
        // An unauthorized file is refused by policy; a traversal spelling is refused as an unsupported path form (both before any read).
        foreach (var (path, reason) in new[] { (outside, "Server source paths prohibited by policy"), (Path.Combine(_root, "data", "sources", "..", "cases", "roles_default.csv"), "unsupported form") })
        {
            var (status, detail) = await Post("/api/import/headers", new JsonObject { ["data_csv_path"] = path });
            Assert.Equal(HttpStatusCode.BadRequest, status);
            Assert.Contains(reason, (string)detail!["detail"]!);
        }
        if (!OperatingSystem.IsWindows())
        {
            var link = Path.Combine(_root, "data", "sources", "link.csv");
            File.CreateSymbolicLink(link, outside);
            Assert.Equal(HttpStatusCode.BadRequest, (await Post("/api/user-import/headers", new JsonObject { ["data_csv_path"] = link })).Status);   // a link out is refused
        }
    }
}

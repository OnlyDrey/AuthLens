using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using Microsoft.AspNetCore.Builder;
using AuthLens.Api;
using AuthLens.Documents;

namespace AuthLens.Tests;

/// <summary>RPT-01 backend regression suite: approved 7-report catalog & format matrix, shared OpenXML XLSX renderer,
/// consolidated & new reports (User Access Profile, Release Access, SoD Matrix, SoD Analysis, Access Remediation, SoD Risk Summary),
/// PDF + editable DOCX equivalence, contextual export preservation, and personal/shared named report templates with user isolation.</summary>
public sealed class ReportsWorkspaceTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("authlens-rpt01-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private HttpClient _client = null!;

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = Path.Combine(_root, "data"),
            Port = 0,
            AccessToken = _token,
            JsonConsoleLogging = false,
            PrincipalName = "admin-op",
            Mode = HostMode.Desktop,
        });
        await _app.StartAsync();
        _client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        _client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
    }

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private async Task SeedAllAsync()
    {
        foreach (var source in new[] { "roles", "role_tcodes", "users", "sod" })
        {
            var csv = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "sod", "analysis", source + ".sod.txt"));
            var resp = await _client.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"));
            Assert.True(resp.IsSuccessStatusCode, $"import {source}: {await resp.Content.ReadAsStringAsync()}");
            var jobId = (long)JsonNode.Parse(await resp.Content.ReadAsStringAsync())!["id"]!;
            for (var i = 0; i < 60; i++)
            {
                var job = JsonNode.Parse(await _client.GetStringAsync($"/api/v1/jobs/{jobId}"))!;
                if ((string)job["status"]! == "Completed") break;
                await Task.Delay(100);
            }
        }
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = true;
        var saved = await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"));
        Assert.True(saved.IsSuccessStatusCode);
    }

    [Fact]
    public void Xlsx_renderer_preserves_leading_zeros_unicode_numbers_freezes_and_guards_formulas_and_row_limits()
    {
        var sheet = new XlsxSheet(
            "Test:Sheet/Name*LongerThanThirtyOneCharacters",
            ["SAP Username", "Code", "Note", "Count"],
            [
                [XlsxCell.Text("000123"), XlsxCell.Text("=CMD|' /C calc'!A0"), XlsxCell.Text("Øyvind Ås — Größe"), XlsxCell.Int(42)],
                [XlsxCell.Text("USER_B"), XlsxCell.Text("+1+2"), XlsxCell.Text("-danger"), XlsxCell.Heat(10, 10)],
            ],
            FreezeRows: 1,
            FreezeColumns: 1,
            AutoFilter: true,
            FooterRow: [XlsxCell.Text("Distinct totals"), XlsxCell.Text(""), XlsxCell.Text(""), XlsxCell.Int(52)]);

        var bytes = XlsxReportRenderer.Render("Unit Test Workbook", [sheet], "tester");
        Assert.True(bytes.Length > 500);
        using var ms = new MemoryStream(bytes);
        using var doc = SpreadsheetDocument.Open(ms, false);
        var wb = doc.WorkbookPart!.Workbook;
        var s = wb.Sheets!.Elements<Sheet>().Single();
        Assert.True(s.Name!.Value!.Length <= 31);
        Assert.DoesNotContain(":", s.Name.Value);

        var ws = ((WorksheetPart)doc.WorkbookPart.GetPartById(s.Id!)).Worksheet;
        var pane = ws.SheetViews!.Elements<SheetView>().Single().Elements<Pane>().Single();
        Assert.Equal(PaneStateValues.Frozen, pane.State!.Value);
        Assert.Equal(1.0, pane.VerticalSplit!.Value);
        Assert.Equal(1.0, pane.HorizontalSplit!.Value);
        Assert.NotNull(ws.Elements<AutoFilter>().SingleOrDefault());

        var rows = ws.GetFirstChild<SheetData>()!.Elements<Row>().ToList();
        Assert.Equal(4, rows.Count); // header + 2 data + 1 footer
        var row1Cells = rows[1].Elements<Cell>().ToList();
        Assert.Equal("000123", row1Cells[0].InlineString!.Text!.Text);
        Assert.Equal("'=CMD|' /C calc'!A0", row1Cells[1].InlineString!.Text!.Text);
        Assert.Equal("Øyvind Ås — Größe", row1Cells[2].InlineString!.Text!.Text);
        Assert.Equal(CellValues.Number, row1Cells[3].DataType!.Value);
        Assert.Equal("42", row1Cells[3].CellValue!.Text);

        var row2Cells = rows[2].Elements<Cell>().ToList();
        Assert.Equal("'+1+2", row2Cells[1].InlineString!.Text!.Text);
        Assert.Equal("'-danger", row2Cells[2].InlineString!.Text!.Text);
        Assert.Equal("10", row2Cells[3].CellValue!.Text);

        // Footer row
        var footCells = rows[3].Elements<Cell>().ToList();
        Assert.Equal("Distinct totals", footCells[0].InlineString!.Text!.Text);
        Assert.Equal("52", footCells[3].CellValue!.Text);

        // Excel row limit refusal (never silent truncation)
        var huge = Enumerable.Repeat<IReadOnlyList<XlsxCell>>([XlsxCell.Text("x")], XlsxReportRenderer.MaxExcelRows).ToList();
        var ex = Assert.Throws<ReportRenderException>(() => XlsxReportRenderer.Render("Huge", [new XlsxSheet("Big", ["A"], huge)]));
        Assert.Equal(422, ex.Status);
    }

    [Fact]
    public async Task Report_catalog_matches_approved_matrix_and_excludes_contextual_only_exports()
    {
        await SeedAllAsync();
        var avail = JsonNode.Parse(await _client.GetStringAsync("/api/reports/availability"))!;
        Assert.Equal(["review", "access", "sod", "evidence", "templates"], avail["pages"]!.AsArray().Select(n => (string)n!).ToArray());
        var reports = avail["reports"]!.AsArray().Select(n => n!.AsObject()).ToDictionary(r => (string)r["id"]!, StringComparer.Ordinal);

        // Approved 7 dedicated reports + evidence workspace
        Assert.Equal(
            ["access_remediation", "evidence_periods", "formal_access_review", "release_access", "sod_analysis", "sod_matrix", "sod_risk_summary", "user_access_profile"],
            reports.Keys.OrderBy(k => k, StringComparer.Ordinal).ToArray());

        // Approved format matrix (Amendment)
        string[] Fmts(string id) => [.. reports[id]["formats"]!.AsArray().Select(f => (string)f!)];
        Assert.Equal(["pdf", "docx"], Fmts("formal_access_review"));
        Assert.Equal(["csv", "xlsx", "pdf", "docx"], Fmts("access_remediation"));
        Assert.Equal(["csv", "xlsx", "pdf", "docx"], Fmts("user_access_profile"));
        Assert.Equal(["csv", "xlsx"], Fmts("release_access"));
        Assert.Equal(["csv", "xlsx"], Fmts("sod_matrix"));
        Assert.Equal(["csv", "xlsx"], Fmts("sod_analysis"));
        Assert.Equal(["xlsx", "pdf", "docx"], Fmts("sod_risk_summary"));

        // Contextual exports remain intact on their existing endpoints
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync("/api/account-review/export")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync("/api/access/exports/users")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync("/api/sod/catalogue/export")).StatusCode);
    }

    [Fact]
    public async Task All_consolidated_and_new_reports_preview_and_export_reconciled_csv_xlsx_pdf_and_editable_docx()
    {
        await SeedAllAsync();
        async Task<HttpResponseMessage> Post(string path, object body) =>
            await _client.PostAsync(path, new StringContent(System.Text.Json.JsonSerializer.Serialize(body), Encoding.UTF8, "application/json"));

        // 1. User Access Profile: CSV, multi-sheet XLSX, PDF, editable DOCX
        var uapPreview = await Post("/api/reports/preview/user_access_profile", new { dataset = "profile_full", format = "xlsx", filters = new { }, parameters = new { status = "active", export_scope = "matching" } });
        Assert.True(uapPreview.IsSuccessStatusCode, await uapPreview.Content.ReadAsStringAsync());
        var uapPreviewJson = JsonNode.Parse(await uapPreview.Content.ReadAsStringAsync())!;
        var userCount = (int)uapPreviewJson["users_count"]!;
        Assert.True(userCount > 0);

        var uapXlsx = await Post("/api/reports/run/user_access_profile", new { dataset = "profile_full", format = "xlsx", filters = new { }, parameters = new { status = "active", export_scope = "matching" } });
        Assert.True(uapXlsx.IsSuccessStatusCode, await uapXlsx.Content.ReadAsStringAsync());
        using (var ms = new MemoryStream(await uapXlsx.Content.ReadAsByteArrayAsync()))
        using (var wb = SpreadsheetDocument.Open(ms, false))
        {
            var sheetNames = wb.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>().Select(s => s.Name!.Value!).ToList();
            Assert.Equal(["Report Scope", "User Profiles", "Role Assignments", "Transaction Mappings"], sheetNames);
        }

        var uapPdf = await Post("/api/reports/run/user_access_profile", new { dataset = "profile_full", format = "pdf", filters = new { }, parameters = new { status = "active" } });
        Assert.True(uapPdf.IsSuccessStatusCode, await uapPdf.Content.ReadAsStringAsync());
        var pdfBytes = await uapPdf.Content.ReadAsByteArrayAsync();
        Assert.StartsWith("%PDF-", Encoding.ASCII.GetString(pdfBytes, 0, 5));

        var uapDocx = await Post("/api/reports/run/user_access_profile", new { dataset = "profile_full", format = "docx", filters = new { }, parameters = new { status = "active" } });
        Assert.True(uapDocx.IsSuccessStatusCode, await uapDocx.Content.ReadAsStringAsync());
        using (var ms = new MemoryStream(await uapDocx.Content.ReadAsByteArrayAsync()))
        using (var doc = WordprocessingDocument.Open(ms, false))
        {
            var bodyText = doc.MainDocumentPart!.Document.Body!.InnerText;
            Assert.Contains("User Access Profile", bodyText);
            Assert.NotEmpty(doc.MainDocumentPart.Document.Body.Descendants<DocumentFormat.OpenXml.Wordprocessing.Table>());
        }

        // 2. SoD Matrix: SAP User Group Heatmap CSV + XLSX with SOD-01 distinct Users/Risks/Activities & Distinct totals
        var heatPreview = await Post("/api/reports/preview/sod_matrix", new { dataset = "group_heatmap", format = "xlsx", context = "current", parameters = new { heatmap_mode = "risk" } });
        Assert.True(heatPreview.IsSuccessStatusCode, await heatPreview.Content.ReadAsStringAsync());
        var heatTotals = JsonNode.Parse(await heatPreview.Content.ReadAsStringAsync())!["totals"]!;
        Assert.True((int)heatTotals["users"]! > 0);
        Assert.True((int)heatTotals["risks"]! > 0);
        Assert.True((int)heatTotals["activities"]! > 0);

        var heatXlsx = await Post("/api/reports/run/sod_matrix", new { dataset = "group_heatmap", format = "xlsx", context = "current", parameters = new { heatmap_mode = "risk" } });
        Assert.True(heatXlsx.IsSuccessStatusCode);
        using (var ms = new MemoryStream(await heatXlsx.Content.ReadAsByteArrayAsync()))
        using (var wb = SpreadsheetDocument.Open(ms, false))
        {
            var sheet = wb.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>().Single(s => s.Name!.Value == "Group Heatmap");
            var ws = ((WorksheetPart)wb.WorkbookPart.GetPartById(sheet.Id!)).Worksheet;
            var rows = ws.GetFirstChild<SheetData>()!.Elements<Row>().ToList();
            var headerTexts = rows[0].Elements<Cell>().Take(3).Select(c => c.InlineString!.Text!.Text).ToArray();
            Assert.Equal(["SAP user group", "Users", "Risks"], headerTexts);
            var footTexts = rows.Last().Elements<Cell>().Take(3).Select(c => c.InlineString?.Text?.Text ?? c.CellValue!.Text).ToArray();
            Assert.Equal(["Totals", heatTotals["users"]!.ToString(), heatTotals["risks"]!.ToString()], footTexts);
        }

        var activityHeatXlsx = await Post("/api/reports/run/sod_matrix", new { dataset = "group_heatmap", format = "xlsx", context = "current", parameters = new { heatmap_mode = "activity" } });
        Assert.True(activityHeatXlsx.IsSuccessStatusCode);
        using (var ms = new MemoryStream(await activityHeatXlsx.Content.ReadAsByteArrayAsync()))
        using (var wb = SpreadsheetDocument.Open(ms, false))
        {
            var sheet = wb.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>().Single(s => s.Name!.Value == "Group Heatmap");
            var ws = ((WorksheetPart)wb.WorkbookPart.GetPartById(sheet.Id!)).Worksheet;
            var rows = ws.GetFirstChild<SheetData>()!.Elements<Row>().ToList();
            var headerTexts = rows[0].Elements<Cell>().Take(3).Select(c => c.InlineString!.Text!.Text).ToArray();
            Assert.Equal(["SAP user group", "Users", "Activities"], headerTexts);
            var footTexts = rows.Last().Elements<Cell>().Take(3).Select(c => c.InlineString?.Text?.Text ?? c.CellValue!.Text).ToArray();
            Assert.Equal(["Totals", heatTotals["users"]!.ToString(), heatTotals["activities"]!.ToString()], footTexts);
        }

        // 3. SoD Risk Summary: XLSX (5 sheets), PDF, editable DOCX
        var sumPreview = await Post("/api/reports/preview/sod_risk_summary", new { dataset = "risk_summary", format = "xlsx", context = "current" });
        Assert.True(sumPreview.IsSuccessStatusCode, await sumPreview.Content.ReadAsStringAsync());
        var sumJson = JsonNode.Parse(await sumPreview.Content.ReadAsStringAsync())!["summary"]!;
        Assert.Equal((int)heatTotals["users"]!, (int)sumJson["distinct_affected_users"]!);
        Assert.Equal((int)heatTotals["risks"]!, (int)sumJson["distinct_detected_risks"]!);
        Assert.Equal((int)heatTotals["activities"]!, (int)sumJson["distinct_detected_activities"]!);

        var sumXlsx = await Post("/api/reports/run/sod_risk_summary", new { dataset = "risk_summary", format = "xlsx", context = "current" });
        Assert.True(sumXlsx.IsSuccessStatusCode);
        using (var ms = new MemoryStream(await sumXlsx.Content.ReadAsByteArrayAsync()))
        using (var wb = SpreadsheetDocument.Open(ms, false))
        {
            Assert.Equal(["Report Scope", "Executive Summary", "Risk Prevalence", "Organizational Exposure", "Review & Remediation"],
                wb.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>().Select(s => s.Name!.Value!).ToList());
        }
        var sumPdf = await Post("/api/reports/run/sod_risk_summary", new { dataset = "risk_summary", format = "pdf", context = "current" });
        Assert.True(sumPdf.IsSuccessStatusCode, await sumPdf.Content.ReadAsStringAsync());
        Assert.StartsWith("%PDF-", Encoding.ASCII.GetString(await sumPdf.Content.ReadAsByteArrayAsync(), 0, 5));
        var sumDocx = await Post("/api/reports/run/sod_risk_summary", new { dataset = "risk_summary", format = "docx", context = "current" });
        Assert.True(sumDocx.IsSuccessStatusCode, await sumDocx.Content.ReadAsStringAsync());
        using (var ms = new MemoryStream(await sumDocx.Content.ReadAsByteArrayAsync()))
        using (var doc = WordprocessingDocument.Open(ms, false))
        {
            Assert.Contains("SoD Risk Summary", doc.MainDocumentPart!.Document.Body!.InnerText);
        }

        // 4. Release Access & SoD Analysis CSV/XLSX
        var relXlsx = await Post("/api/reports/run/release_access", new { dataset = "release_roles", format = "xlsx" });
        Assert.True(relXlsx.IsSuccessStatusCode, await relXlsx.Content.ReadAsStringAsync());
        var anaXlsx = await Post("/api/reports/run/sod_analysis", new { dataset = "users", format = "xlsx", context = "current" });
        Assert.True(anaXlsx.IsSuccessStatusCode, await anaXlsx.Content.ReadAsStringAsync());
        // Access Remediation minimal 2-column role removal list CSV + XLSX
        var remCsv = await Post("/api/reports/run/access_remediation", new { dataset = "role_removal_list", format = "csv", context = "current", columns = new[] { "username", "role" } });
        Assert.True(remCsv.IsSuccessStatusCode, await remCsv.Content.ReadAsStringAsync());
        Assert.StartsWith("\"SAP username\";\"Role name\"", (await remCsv.Content.ReadAsStringAsync()).TrimStart('\ufeff'));

        // Unsupported format refused with 422
        var badFmt = await Post("/api/reports/run/release_access", new { dataset = "release_roles", format = "pdf" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, badFmt.StatusCode);
    }

    [Fact]
    public async Task Report_templates_persist_crud_duplicate_and_flag_missing_fixed_periods()
    {
        await SeedAllAsync();
        async Task<HttpResponseMessage> Send(HttpMethod method, string path, object? body = null)
        {
            var req = new HttpRequestMessage(method, path);
            if (body is not null) req.Content = new StringContent(System.Text.Json.JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
            return await _client.SendAsync(req);
        }

        // Create personal and shared templates
        var p1 = await Send(HttpMethod.Post, "/api/reports/templates", new
        {
            scope = "personal",
            report_id = "sod_risk_summary",
            dataset = "risk_summary",
            name = "Quarterly Risk Brief",
            description = "Executive summary in XLSX",
            config = new { format = "xlsx", context_mode = "dynamic", context = "current", filters = new { }, parameters = new { } },
        });
        Assert.Equal(HttpStatusCode.Created, p1.StatusCode);
        var p1Json = JsonNode.Parse(await p1.Content.ReadAsStringAsync())!;
        var p1Id = (string)p1Json["id"]!;

        var s1 = await Send(HttpMethod.Post, "/api/reports/templates", new
        {
            scope = "shared",
            report_id = "sod_matrix",
            dataset = "group_heatmap",
            name = "Shared Heatmap",
            description = "Company-wide SAP user group heatmap",
            config = new { format = "xlsx", context_mode = "fixed", context = "00000000000000000000000000000000", filters = new { }, parameters = new { heatmap_mode = "risk" } },
        });
        Assert.Equal(HttpStatusCode.Created, s1.StatusCode);
        var s1Id = (string)JsonNode.Parse(await s1.Content.ReadAsStringAsync())!["id"]!;

        // List: shared template referencing a nonexistent period is flagged incompatible with warning (never silently substituted)
        var list = JsonNode.Parse(await _client.GetStringAsync("/api/reports/templates"))!["items"]!.AsArray();
        Assert.Equal(2, list.Count);
        var sharedItem = list.Single(x => (string)x!["id"]! == s1Id)!;
        Assert.False((bool)sharedItem["compatible"]!);
        Assert.NotEmpty(sharedItem["warnings"]!.AsArray());

        // Generating with that missing fixed period refuses with 404 (never substitutes current)
        var missingRun = await Send(HttpMethod.Post, "/api/reports/run/sod_matrix", new { dataset = "group_heatmap", format = "xlsx", context_mode = "fixed", context = "00000000000000000000000000000000" });
        Assert.Equal(HttpStatusCode.NotFound, missingRun.StatusCode);

        // Edit/rename personal template
        var upd = await Send(HttpMethod.Put, $"/api/reports/templates/{p1Id}", new { name = "Quarterly Risk Brief v2", description = "Updated" });
        Assert.Equal(HttpStatusCode.OK, upd.StatusCode);
        Assert.Equal("Quarterly Risk Brief v2", (string)JsonNode.Parse(await upd.Content.ReadAsStringAsync())!["name"]!);

        // Duplicate template
        var dup = await Send(HttpMethod.Post, $"/api/reports/templates/{p1Id}/duplicate", new { scope = "personal" });
        Assert.Equal(HttpStatusCode.Created, dup.StatusCode);
        var dupId = (string)JsonNode.Parse(await dup.Content.ReadAsStringAsync())!["id"]!;
        Assert.NotEqual(p1Id, dupId);

        // Delete template
        var del = await Send(HttpMethod.Delete, $"/api/reports/templates/{dupId}");
        Assert.Equal(HttpStatusCode.OK, del.StatusCode);
        var afterDel = JsonNode.Parse(await _client.GetStringAsync("/api/reports/templates"))!["items"]!.AsArray();
        Assert.Equal(2, afterDel.Count);
    }

    [Fact]
    public async Task Report_templates_enforce_user_isolation_and_admin_only_shared_management_in_accounts_mode()
    {
        var data = Directory.CreateDirectory(Path.Combine(_root, "accounts-data")).FullName;
        var token = HostSettings.NewToken();
        await using var host = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = data,
            Port = 0,
            AccessToken = token,
            JsonConsoleLogging = false,
            Mode = HostMode.Server,
            Authentication = AuthenticationMode.Accounts,
        });
        await host.StartAsync();
        try
        {
            var baseUri = new Uri(host.Urls.First());
            var store = new AuthLens.Application.Accounts.AccountStore(AuthLens.Application.Accounts.AccountStore.For(data), TimeProvider.System);
            var adminCode = (string)MaintenanceCommands.AdministratorCode(data, null)["code"]!;
            await store.CompleteAsync(adminCode, "alice", "Alice Admin", "Synthetic Admin Pass 123!", false);

            async Task<(HttpClient Client, string Csrf)> SignIn(string user, string pass)
            {
                var cookies = new CookieContainer();
                var handler = new HttpClientHandler { CookieContainer = cookies };
                var c = new HttpClient(handler) { BaseAddress = baseUri };
                c.DefaultRequestHeaders.Add("Origin", baseUri.GetLeftPart(UriPartial.Authority));
                var login = await c.PostAsync("/api/auth/login", new StringContent(System.Text.Json.JsonSerializer.Serialize(new { username = user, password = pass }), Encoding.UTF8, "application/json"));
                Assert.True(login.IsSuccessStatusCode, await login.Content.ReadAsStringAsync());
                var csrf = cookies.GetCookies(baseUri).Single(ck => ck.Name == V1Auth.CsrfCookie).Value;
                c.DefaultRequestHeaders.Add(V1Auth.CsrfHeader, csrf);
                return (c, csrf);
            }

            var (alice, _) = await SignIn("alice", "Synthetic Admin Pass 123!");
            foreach (var (u, d, p) in new[] { ("bob", "Bob Viewer", "Synthetic Bob Pass 123!"), ("carol", "Carol Viewer", "Synthetic Carol Pass 123!") })
            {
                var created = await alice.PostAsync("/api/auth/users", new StringContent(System.Text.Json.JsonSerializer.Serialize(new { username = u, display_name = d, role = "viewer", password = p }), Encoding.UTF8, "application/json"));
                Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
            }
            var (bob, _) = await SignIn("bob", "Synthetic Bob Pass 123!");
            var (carol, _) = await SignIn("carol", "Synthetic Carol Pass 123!");
            try
            {
                // Admin creates a shared template
                var sharedResp = await alice.PostAsync("/api/reports/templates", new StringContent(System.Text.Json.JsonSerializer.Serialize(new
                {
                    scope = "shared",
                    report_id = "user_access_profile",
                    dataset = "profile_full",
                    name = "Standard Access Profile",
                    config = new { format = "xlsx", context_mode = "dynamic", context = "current" },
                }), Encoding.UTF8, "application/json"));
                Assert.Equal(HttpStatusCode.Created, sharedResp.StatusCode);
                var sharedId = (string)JsonNode.Parse(await sharedResp.Content.ReadAsStringAsync())!["id"]!;

                // Viewer Bob cannot create, edit or delete shared templates (403)
                var bobShared = await bob.PostAsync("/api/reports/templates", new StringContent(System.Text.Json.JsonSerializer.Serialize(new
                {
                    scope = "shared",
                    report_id = "user_access_profile",
                    dataset = "profile_full",
                    name = "Unauthorized Shared",
                    config = new { format = "xlsx", context_mode = "dynamic", context = "current" },
                }), Encoding.UTF8, "application/json"));
                Assert.Equal(HttpStatusCode.Forbidden, bobShared.StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await bob.PutAsync($"/api/reports/templates/{sharedId}", new StringContent("{\"name\":\"Hijack\"}", Encoding.UTF8, "application/json"))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await bob.DeleteAsync($"/api/reports/templates/{sharedId}")).StatusCode);

                // Viewer Bob creates a personal template and can duplicate the shared template into a personal copy
                var bobPersonal = await bob.PostAsync("/api/reports/templates", new StringContent(System.Text.Json.JsonSerializer.Serialize(new
                {
                    scope = "personal",
                    report_id = "user_access_profile",
                    dataset = "role_assignments",
                    name = "Bob Personal",
                    config = new { format = "csv", context_mode = "dynamic", context = "current" },
                }), Encoding.UTF8, "application/json"));
                Assert.Equal(HttpStatusCode.Created, bobPersonal.StatusCode);
                var bobId = (string)JsonNode.Parse(await bobPersonal.Content.ReadAsStringAsync())!["id"]!;

                var bobDup = await bob.PostAsync($"/api/reports/templates/{sharedId}/duplicate", new StringContent("{\"scope\":\"personal\"}", Encoding.UTF8, "application/json"));
                Assert.Equal(HttpStatusCode.Created, bobDup.StatusCode);

                // Viewer Carol sees the shared template, NEVER sees Bob's personal templates, and gets 404 on edit/delete/duplicate of Bob's personal template
                var carolList = JsonNode.Parse(await carol.GetStringAsync("/api/reports/templates"))!["items"]!.AsArray();
                Assert.Single(carolList);
                Assert.Equal(sharedId, (string)carolList[0]!["id"]!);
                Assert.False((bool)carolList[0]!["can_edit"]!);
                Assert.Equal(HttpStatusCode.NotFound, (await carol.PutAsync($"/api/reports/templates/{bobId}", new StringContent("{\"name\":\"Steal\"}", Encoding.UTF8, "application/json"))).StatusCode);
                Assert.Equal(HttpStatusCode.NotFound, (await carol.DeleteAsync($"/api/reports/templates/{bobId}")).StatusCode);
                Assert.Equal(HttpStatusCode.NotFound, (await carol.PostAsync($"/api/reports/templates/{bobId}/duplicate", new StringContent("{\"scope\":\"personal\"}", Encoding.UTF8, "application/json"))).StatusCode);
            }
            finally
            {
                alice.Dispose(); bob.Dispose(); carol.Dispose();
            }
        }
        finally
        {
            await host.StopAsync();
        }
    }

    [Fact]
    public async Task Upgraded_pre_rpt01_database_in_accounts_mode_serves_full_7_report_catalog_and_templates_for_all_roles()
    {
        var data = Path.Combine(_root, "upgraded-accounts");
        var tok = HostSettings.NewToken();

        // 1. Seed a full dataset & persisted pre-RPT-01 settings in a host, then rewind schema to pre-RPT-01 (no ReportTemplates table).
        await using (var pre = AuthLensHost.Build(new HostSettings { DataDirectory = data, Port = 0, AccessToken = tok, JsonConsoleLogging = false, Mode = HostMode.Desktop }))
        {
            await pre.StartAsync();
            using var seedClient = new HttpClient { BaseAddress = new Uri(pre.Urls.First()) };
            seedClient.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, tok);
            foreach (var source in new[] { "roles", "role_tcodes", "users", "sod" })
            {
                var csv = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "sod", "analysis", source + ".sod.txt"));
                var resp = await seedClient.PostAsync($"/api/v1/imports/{source}", new StringContent(csv, Encoding.UTF8, "text/csv"));
                Assert.True(resp.IsSuccessStatusCode);
                var jobId = (long)JsonNode.Parse(await resp.Content.ReadAsStringAsync())!["id"]!;
                for (var i = 0; i < 60 && (string)JsonNode.Parse(await seedClient.GetStringAsync($"/api/v1/jobs/{jobId}"))!["status"]! != "Completed"; i++)
                    await Task.Delay(100);
            }
            var settings = JsonNode.Parse(await seedClient.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            settings["features"]!["sod"] = true;
            settings["features"]!["user_role_mapping"] = true;
            Assert.True((await seedClient.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);
            await pre.StopAsync();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        var dbPath = Path.Combine(data, AuthLens.Application.Backups.ApplicationBackups.DatabaseEntry);
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = """
                DROP TABLE ReportTemplates;
                DELETE FROM __EFMigrationsHistory WHERE MigrationId = '20261129110000_ReportTemplates';
                """;
            cmd.ExecuteNonQuery();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        // 2. Run the exact installer schema migration step and provision administrator, reviewer, and viewer accounts.
        var migrated = MaintenanceCommands.MigrateDatabase(data);
        Assert.True((bool)migrated["migrated"]!);
        Assert.True((bool)migrated["integrity_ok"]!);

        var store = new AuthLens.Application.Accounts.AccountStore(AuthLens.Application.Accounts.AccountStore.For(data), TimeProvider.System);
        store.Prepare();
        var (code, _, _) = await store.IssueAsync();
        await store.CompleteAsync(code, "admin", "Admin User", "Synthetic Admin Pass 123!", recovery: false);

        // 3. Boot upgraded Server in Accounts mode and verify full 7-report catalog for all 3 roles.
        await using var host = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = data,
            Port = 0,
            AccessToken = tok,
            JsonConsoleLogging = false,
            Mode = HostMode.Server,
            Authentication = AuthenticationMode.Accounts,
        });
        await host.StartAsync();
        try
        {
            var baseUri = new Uri(host.Urls.First());
            async Task<HttpClient> SignIn(string username, string password)
            {
                var cookies = new CookieContainer();
                var client = new HttpClient(new HttpClientHandler { CookieContainer = cookies }) { BaseAddress = baseUri };
                client.DefaultRequestHeaders.Add("Origin", baseUri.GetLeftPart(UriPartial.Authority));
                var login = await client.PostAsync("/api/auth/login", new StringContent(System.Text.Json.JsonSerializer.Serialize(new { username, password }), Encoding.UTF8, "application/json"));
                Assert.True(login.IsSuccessStatusCode, await login.Content.ReadAsStringAsync());
                var csrf = cookies.GetCookies(baseUri).Single(ck => ck.Name == V1Auth.CsrfCookie).Value;
                client.DefaultRequestHeaders.Add(V1Auth.CsrfHeader, csrf);
                return client;
            }

            using var admin = await SignIn("admin", "Synthetic Admin Pass 123!");
            foreach (var (u, d, role, p) in new[] { ("rev", "Reviewer User", "reviewer", "Synthetic Reviewer Pass 123!"), ("view", "Viewer User", "viewer", "Synthetic Viewer Pass 123!") })
            {
                var created = await admin.PostAsync("/api/auth/users", new StringContent(System.Text.Json.JsonSerializer.Serialize(new { username = u, display_name = d, role, password = p }), Encoding.UTF8, "application/json"));
                Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
            }
            using var reviewer = await SignIn("rev", "Synthetic Reviewer Pass 123!");
            using var viewer = await SignIn("view", "Synthetic Viewer Pass 123!");

            foreach (var (label, client) in new[] { ("administrator", admin), ("reviewer", reviewer), ("viewer", viewer) })
            {
                var resp = await client.GetAsync("/api/reports/availability");
                Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
                Assert.True(resp.Headers.TryGetValues(UiAssets.UiAssetHeader, out var uiHeaders) && !string.IsNullOrWhiteSpace(uiHeaders.Single()), $"{label}: missing {UiAssets.UiAssetHeader}");

                var avail = JsonNode.Parse(await resp.Content.ReadAsStringAsync())!;
                Assert.Equal(V1Reports.CatalogVersion, (int)avail["catalog_version"]!);
                Assert.True((bool)avail["can_export"]!, label);
                Assert.True((bool)avail["sod_enabled"]!, label);
                Assert.Equal(["review", "access", "sod", "evidence", "templates"], avail["pages"]!.AsArray().Select(n => (string)n!).ToArray());

                var reports = avail["reports"]!.AsArray().Select(n => n!.AsObject()).ToList();
                Assert.Equal(2, reports.Count(r => (string)r["page"]! == "review" && (bool)r["available"]!));
                Assert.Equal(2, reports.Count(r => (string)r["page"]! == "access" && (bool)r["available"]!));
                Assert.Equal(3, reports.Count(r => (string)r["page"]! == "sod" && (bool)r["available"]!));
                Assert.Equal(1, reports.Count(r => (string)r["id"]! == "evidence_periods" && (bool)r["available"]!));

                var tplResp = await client.GetAsync("/api/reports/templates");
                Assert.Equal(HttpStatusCode.OK, tplResp.StatusCode);
            }
        }
        finally
        {
            await host.StopAsync();
        }
    }

    [Fact]
    public async Task Entry_html_and_product_identity_enforce_no_store_and_api_responses_emit_matching_ui_asset_header()
    {
        var rootResp = await _client.GetAsync("/");
        Assert.Equal(HttpStatusCode.OK, rootResp.StatusCode);
        var rootCache = rootResp.Headers.CacheControl?.ToString() ?? "";
        Assert.Contains("no-store", rootCache, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("no-cache", rootCache, StringComparison.OrdinalIgnoreCase);

        var idResp = await _client.GetAsync("/product-version.json");
        Assert.Equal(HttpStatusCode.OK, idResp.StatusCode);
        Assert.Contains("no-store", idResp.Headers.CacheControl?.ToString() ?? "", StringComparison.OrdinalIgnoreCase);
        var uiAsset = (string)JsonNode.Parse(await idResp.Content.ReadAsStringAsync())!["ui_asset"]!;
        Assert.False(string.IsNullOrWhiteSpace(uiAsset));

        var availResp = await _client.GetAsync("/api/reports/availability");
        Assert.Equal(HttpStatusCode.OK, availResp.StatusCode);
        Assert.Equal(uiAsset, availResp.Headers.GetValues(UiAssets.UiAssetHeader).Single());

        // When index.html references a Vite-hashed entry script, ui_asset matches it verbatim.
        var html = await rootResp.Content.ReadAsStringAsync();
        if (uiAsset.StartsWith("/assets/index-", StringComparison.Ordinal))
            Assert.Contains($"src=\"{uiAsset}\"", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Availability_reflects_disabled_features_and_missing_data_honestly()
    {
        // Fresh DB before any import: SoD is off and no User Access dataset is loaded -> zero pages, explicit diagnostics.
        var fresh = JsonNode.Parse(await _client.GetStringAsync("/api/reports/availability"))!;
        Assert.Equal(V1Reports.CatalogVersion, (int)fresh["catalog_version"]!);
        Assert.True((bool)fresh["can_export"]!);
        Assert.False((bool)fresh["sod_enabled"]!);
        Assert.False((bool)fresh["features"]!["sod"]!);
        Assert.True((bool)fresh["features"]!["user_role_mapping"]!);
        Assert.False((bool)fresh["data"]!["users_loaded"]!);
        Assert.Empty(fresh["pages"]!.AsArray());

        // Seed datasets with SoD enabled, then turn SoD off -> Access Reports + Saved Templates remain available.
        await SeedAllAsync();
        var settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["sod"] = false;
        Assert.True((await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);

        var sodOff = JsonNode.Parse(await _client.GetStringAsync("/api/reports/availability"))!;
        Assert.False((bool)sodOff["sod_enabled"]!);
        Assert.Equal(["access", "templates"], sodOff["pages"]!.AsArray().Select(n => (string)n!).ToArray());
        Assert.Equal(2, sodOff["reports"]!.AsArray().Count(r => (string)r!["page"]! == "access" && (bool)r["available"]!));

        // Turn User-Role Mapping off as well -> zero pages, explicit feature flags.
        settings = JsonNode.Parse(await _client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
        settings["features"]!["user_role_mapping"] = false;
        Assert.True((await _client.PostAsync("/api/configuration", new StringContent(settings.ToJsonString(), Encoding.UTF8, "application/json"))).IsSuccessStatusCode);

        var allOff = JsonNode.Parse(await _client.GetStringAsync("/api/reports/availability"))!;
        Assert.False((bool)allOff["features"]!["sod"]!);
        Assert.False((bool)allOff["features"]!["user_role_mapping"]!);
        Assert.Empty(allOff["pages"]!.AsArray());
    }

    [Fact]
    public async Task Sod_reports_expose_distinct_risk_and_activity_findings_and_historical_deltas_without_summing_or_hiding_accepted_risks()
    {
        await SeedAllAsync();
        async Task<HttpResponseMessage> Post(string path, object body) =>
            await _client.PostAsync(path, new StringContent(System.Text.Json.JsonSerializer.Serialize(body), Encoding.UTF8, "application/json"));

        // 1. Authoritative baseline counts from SoD Risk Matrix and Activity Matrix APIs
        var apiRiskMatrix = JsonNode.Parse(await _client.GetStringAsync("/api/sod/matrix/risk?context=current&group_by=group&summary=true"))!;
        var apiActMatrix = JsonNode.Parse(await _client.GetStringAsync("/api/sod/matrix/activity?context=current&group_by=group&summary=true"))!;
        var expectedUsers = (int)apiRiskMatrix["totals"]!["users"]!;
        var expectedRiskFindings = (int)apiRiskMatrix["totals"]!["user_risk"]!;
        var expectedActivityFindings = (int)apiActMatrix["totals"]!["user_activity"]!;
        Assert.True(expectedRiskFindings > 0);
        Assert.True(expectedActivityFindings > 0);

        // 2. SoD Risk Summary: Preview, XLSX (Executive Summary + Organizational Exposure + Distinct totals footer), PDF, DOCX
        var sumPreview = await Post("/api/reports/preview/sod_risk_summary", new { dataset = "risk_summary", format = "xlsx", context = "current" });
        Assert.True(sumPreview.IsSuccessStatusCode, await sumPreview.Content.ReadAsStringAsync());
        var sumJson = JsonNode.Parse(await sumPreview.Content.ReadAsStringAsync())!["summary"]!;
        Assert.Equal(expectedRiskFindings, (int)sumJson["total_risk_findings"]!);
        Assert.Equal(expectedActivityFindings, (int)sumJson["total_activity_findings"]!);
        Assert.Equal(expectedRiskFindings, (int)sumJson["user_risk_findings"]!);

        var sumXlsx = await Post("/api/reports/run/sod_risk_summary", new { dataset = "risk_summary", format = "xlsx", context = "current" });
        Assert.True(sumXlsx.IsSuccessStatusCode);
        using (var ms = new MemoryStream(await sumXlsx.Content.ReadAsByteArrayAsync()))
        using (var wb = SpreadsheetDocument.Open(ms, false))
        {
            static List<string[]> ReadRows(SpreadsheetDocument doc, string sheetName)
            {
                var s = doc.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>().Single(x => x.Name!.Value == sheetName);
                var ws = ((WorksheetPart)doc.WorkbookPart.GetPartById(s.Id!)).Worksheet;
                return ws.GetFirstChild<SheetData>()!.Elements<Row>()
                    .Select(r => r.Elements<Cell>().Select(c => c.InlineString?.Text?.Text ?? c.CellValue?.Text ?? "").ToArray())
                    .ToList();
            }
            var execRows = ReadRows(wb, "Executive Summary");
            Assert.Contains(execRows, r => r.Length >= 2 && r[0] == "Total Risk Findings" && r[1] == expectedRiskFindings.ToString());
            Assert.Contains(execRows, r => r.Length >= 2 && r[0] == "Total Activity Findings" && r[1] == expectedActivityFindings.ToString());

            var orgRows = ReadRows(wb, "Organizational Exposure");
            Assert.Equal(["SAP User Group", "Distinct Users", "Distinct Risks", "Distinct Activities", "Risk Findings", "Activity Findings"], orgRows[0]);
            var orgFooter = orgRows.Last();
            Assert.Equal("Distinct totals", orgFooter[0]);
            Assert.Equal(expectedUsers.ToString(), orgFooter[1]);
            Assert.Equal(expectedRiskFindings.ToString(), orgFooter[4]);
            Assert.Equal(expectedActivityFindings.ToString(), orgFooter[5]);
        }

        var sumDocx = await Post("/api/reports/run/sod_risk_summary", new { dataset = "risk_summary", format = "docx", context = "current" });
        Assert.True(sumDocx.IsSuccessStatusCode);
        using (var ms = new MemoryStream(await sumDocx.Content.ReadAsByteArrayAsync()))
        using (var doc = WordprocessingDocument.Open(ms, false))
        {
            var body = doc.MainDocumentPart!.Document.Body!.InnerText;
            Assert.Contains("Total Risk Findings", body);
            Assert.Contains("Total Activity Findings", body);
            Assert.Contains("Risk Findings", body);
            Assert.Contains("Activity Findings", body);
        }

        // 3. SoD Matrix (risk_matrix & activity_matrix) and SoD Analysis expose distinct findings counts
        var rmPrev = JsonNode.Parse(await (await Post("/api/reports/preview/sod_matrix", new { dataset = "risk_matrix", format = "xlsx", context = "current" })).Content.ReadAsStringAsync())!;
        Assert.Equal(expectedRiskFindings, (int)rmPrev["summary"]!["total_risk_findings"]!);
        var amPrev = JsonNode.Parse(await (await Post("/api/reports/preview/sod_matrix", new { dataset = "activity_matrix", format = "xlsx", context = "current" })).Content.ReadAsStringAsync())!;
        Assert.Equal(expectedActivityFindings, (int)amPrev["summary"]!["total_activity_findings"]!);
        var anaPrev = JsonNode.Parse(await (await Post("/api/reports/preview/sod_analysis", new { dataset = "users", format = "xlsx", context = "current" })).Content.ReadAsStringAsync())!;
        Assert.Equal(expectedRiskFindings, (int)anaPrev["summary"]!["total_risk_findings"]!);
        Assert.Equal(expectedActivityFindings, (int)anaPrev["summary"]!["total_activity_findings"]!);

        // 4. Accepting a risk NEVER reduces detected Total Risk Findings or Total Activity Findings
        var queue = JsonNode.Parse(await _client.GetStringAsync("/api/sod/queue?context=current&kind=acceptance&limit=1"))!;
        var generation = (string)queue["generation"]!;
        var item = queue["items"]!.AsArray().First()!.AsObject();
        var acceptResp = await Post("/api/sod/decisions/acceptance", new
        {
            expected_revision = 0,
            expected_generation = generation,
            decision = "Accepted",
            reviewer = "Test Reviewer",
            justification = "Business risk accepted for RC-UX-08 verification",
            items = new[]
            {
                new
                {
                    key = (string)item["key"]!,
                    user = (string)item["user"]!,
                    @ref = (string)item["ref"]!,
                    evidence_version = (string)item["evidence_version"]!,
                },
            },
        });
        Assert.True(acceptResp.IsSuccessStatusCode, await acceptResp.Content.ReadAsStringAsync());

        var afterAccept = JsonNode.Parse(await (await Post("/api/reports/preview/sod_risk_summary", new { dataset = "risk_summary", format = "xlsx", context = "current" })).Content.ReadAsStringAsync())!["summary"]!;
        Assert.Equal(expectedRiskFindings, (int)afterAccept["total_risk_findings"]!);
        Assert.Equal(expectedActivityFindings, (int)afterAccept["total_activity_findings"]!);

        // 5. Historical comparison between two periods in Formal Access Review (distinct-identity deltas + zero-baseline safe math)
        async Task<int> PeriodRev() => (int)JsonNode.Parse(await _client.GetStringAsync("/api/sod/periods"))!["revision"]!;
        async Task<string> CreatePeriod(string name, string start, string end, string evalDate)
        {
            var r = await Post("/api/sod/periods", new { name, start, end, evaluation_date = evalDate, expected_revision = await PeriodRev() });
            Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync());
            return (string)JsonNode.Parse(await r.Content.ReadAsStringAsync())!["period"]!["id"]!;
        }
        async Task DecideAll(string ctx, string kind, string decision, Dictionary<string, object?>? extra = null)
        {
            var q = JsonNode.Parse(await _client.GetStringAsync($"/api/sod/queue?context={ctx}&kind={kind}&limit=200"))!;
            var allItems = q["items"]!.AsArray().Select(i => i!.AsObject()).ToList();
            for (var offset = 200; offset < (int)q["total"]!; offset += 200)
                allItems.AddRange(JsonNode.Parse(await _client.GetStringAsync($"/api/sod/queue?context={ctx}&kind={kind}&limit=200&offset={offset}"))!["items"]!.AsArray().Select(i => i!.AsObject()));
            foreach (var chunk in allItems.Chunk(100))
            {
                var info = JsonNode.Parse(await _client.GetStringAsync($"/api/sod/context?context={ctx}"))!;
                var payload = new JsonObject
                {
                    ["context"] = ctx,
                    ["expected_revision"] = (int)info["revision"]!,
                    ["expected_generation"] = (string)info["generation"]!,
                    ["decision"] = decision,
                    ["justification"] = "RC-UX-08 historical comparison verification",
                    ["items"] = new JsonArray([.. chunk.Select(i => (JsonNode?)new JsonObject
                    {
                        ["key"] = i["key"]!.DeepClone(),
                        ["user"] = i["user"]!.DeepClone(),
                        ["ref"] = i["ref"]!.DeepClone(),
                        ["evidence_version"] = i["evidence_version"]!.DeepClone(),
                    })]),
                };
                foreach (var (k, v) in extra ?? []) payload[k] = JsonValue.Create(v);
                var r = await _client.PostAsync($"/api/sod/decisions/{kind}", new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"));
                Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync());
            }
        }
        async Task Transition(string pid, string toState, Dictionary<string, object?>? extra = null)
        {
            var info = JsonNode.Parse(await _client.GetStringAsync($"/api/sod/context?context={pid}"))!;
            var payload = new JsonObject
            {
                ["state"] = toState,
                ["expected_revision"] = await PeriodRev(),
                ["expected_review_revision"] = (int)info["revision"]!,
            };
            foreach (var (k, v) in extra ?? []) payload[k] = JsonValue.Create(v);
            var r = await _client.PostAsync($"/api/sod/periods/{pid}/transition", new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync());
        }

        var p1Id = await CreatePeriod("Baseline P1", "2026-01-01", "2026-03-31", "2026-03-31");
        await Transition(p1Id, "In review");
        await DecideAll(p1Id, "activity", "Approved");
        await DecideAll(p1Id, "acceptance", "Accepted", new() { ["approver"] = "Approver", ["expires"] = "2099-12-31" });
        await Transition(p1Id, "Ready for approval");
        await Transition(p1Id, "Approved", new() { ["confirm"] = true, ["approval_date"] = "2026-03-31" });

        var p2Id = await CreatePeriod("Followup P2", "2026-04-01", "2026-06-30", "2026-06-30");

        var cmpJson = JsonNode.Parse(await _client.GetStringAsync($"/api/sod/periods/compare?left={p1Id}&right={p2Id}"))!;
        var fc = cmpJson["findings_comparison"]!;
        Assert.Equal(expectedRiskFindings, (int)fc["previous_findings"]!);
        Assert.Equal(expectedRiskFindings, (int)fc["current_findings"]!);
        Assert.Equal(0, (int)fc["newly_detected"]!);
        Assert.Equal(0, (int)fc["no_longer_detected"]!);
        Assert.Equal(0, (int)fc["net_reduction"]!);
        Assert.Equal(0.0, (double)fc["reduction_pct"]!);

        var formalPrev = await Post("/api/reports/preview/formal_access_review", new
        {
            dataset = "formal_review",
            format = "docx",
            context_mode = "fixed",
            context = p2Id,
            document_options = new { previous_period_id = p1Id, include_appendices = false },
        });
        Assert.True(formalPrev.IsSuccessStatusCode, await formalPrev.Content.ReadAsStringAsync());
        var formalPrevJson = JsonNode.Parse(await formalPrev.Content.ReadAsStringAsync())!;
        Assert.Equal(expectedRiskFindings, (int)formalPrevJson["summary"]!["total_risk_findings"]!);
        Assert.Equal(expectedActivityFindings, (int)formalPrevJson["summary"]!["total_activity_findings"]!);

        var formalDocx = await Post("/api/reports/run/formal_access_review", new
        {
            dataset = "formal_review",
            format = "docx",
            context_mode = "fixed",
            context = p2Id,
            document_options = new { previous_period_id = p1Id, include_appendices = false },
        });
        Assert.True(formalDocx.IsSuccessStatusCode, await formalDocx.Content.ReadAsStringAsync());
        using (var ms = new MemoryStream(await formalDocx.Content.ReadAsByteArrayAsync()))
        using (var doc = WordprocessingDocument.Open(ms, false))
        {
            var body = doc.MainDocumentPart!.Document.Body!.InnerText;
            Assert.Contains("Previous findings", body);
            Assert.Contains("Current findings", body);
            Assert.Contains("Newly detected", body);
            Assert.Contains("No longer detected", body);
            Assert.Contains("Net reduction", body);
            Assert.Contains("Reduction %", body);
        }
    }
}

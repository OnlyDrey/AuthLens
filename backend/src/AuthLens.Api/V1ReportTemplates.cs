using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using AuthLens.Application;
using AuthLens.Application.Accounts;
using AuthLens.Persistence;

namespace AuthLens.Api;

/// <summary>RPT-01.6: Named report configuration templates persisted in SQLite (<see cref="ReportTemplate"/>).
/// Supports multiple personal templates isolated per authenticated user and administrator-managed shared templates.
/// Templates store configuration only (never generated files or historical results), carry a schema version, and never bypass current
/// authorization, feature switches or fixed review-period availability.</summary>
public static class V1ReportTemplates
{
    public const int CurrentSchemaVersion = 1;
    public const int MaxPersonalTemplates = 100;
    public const int MaxSharedTemplates = 100;
    public const int MaxConfigBytes = 64 * 1024;

    private static bool Can(HttpContext http, string permission) => AccountStore.Permissions[permission].Contains(Actors.Current(http).Role);
    private static string Fold(string value) => AuthLens.Domain.Text.PythonText.Casefold(value.Trim());
    private static string Stamp(TimeProvider clock) => clock.GetUtcNow().UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/reports/templates", async (HttpContext http, IDbContextFactory<AuthLensDb> factory, SnapshotService snapshots, V1Settings settingsStore, CancellationToken ct) =>
        {
            if (!Can(http, "read") || !Can(http, "export")) return Results.Json(new { detail = "Your account cannot access report templates." }, statusCode: 403);
            var actor = Actors.Current(http);
            var isAdmin = Can(http, "admin");
            var reportFilter = http.Request.Query["report_id"].FirstOrDefault()?.Trim() ?? "";
            var availability = await V1Reports.EvaluateAvailabilityAsync(http, snapshots, settingsStore, ct);
            var authorizedReports = availability.Reports.ToDictionary(r => r.Id, StringComparer.Ordinal);

            // Gather existing (non-deleted) period IDs so fixed-period templates report compatibility accurately without silently substituting current evidence.
            var periodIds = new HashSet<string>(StringComparer.Ordinal);
            if (availability.SodEnabled)
            {
                var periodsDoc = await http.RequestServices.GetRequiredService<SodPeriodStore>().ReadAsync(ct);
                if (periodsDoc["items"] is JsonArray arr)
                    foreach (var p in arr)
                        if (p?["deleted_at"] is null && (string?)p?["id"] is { Length: > 0 } pid) periodIds.Add(pid);
            }

            await using var db = await factory.CreateDbContextAsync(ct);
            var query = db.ReportTemplates.AsNoTracking()
                .Where(t => t.Scope == "shared" || (t.Scope == "personal" && t.OwnerId == actor.Id));
            if (reportFilter.Length > 0) query = query.Where(t => t.ReportId == reportFilter);
            var rows = await query.OrderBy(t => t.Scope == "shared" ? 0 : 1).ThenBy(t => t.ReportId).ThenBy(t => t.Name).ToListAsync(ct);

            var items = new JsonArray();
            foreach (var row in rows)
            {
                // Never expose templates for reports hidden by feature switches or authorization.
                if (!authorizedReports.TryGetValue(row.ReportId, out var def)) continue;
                var config = ParseConfig(row.ConfigJson);
                var warnings = EvaluateCompatibility(row, config, def, periodIds);
                var canEdit = row.Scope == "shared" ? isAdmin : row.OwnerId == actor.Id;
                items.Add(ToJson(row, config, def, warnings, canEdit));
            }
            return Results.Content(new JsonObject { ["items"] = items }.ToJsonString(), "application/json");
        });

        api.MapPost("/reports/templates", async (HttpContext http, WriteCoordinator writer, SnapshotService snapshots, V1Settings settingsStore, TimeProvider clock, CancellationToken ct) =>
        {
            if (!Can(http, "read") || !Can(http, "export")) return Results.Json(new { detail = "Your account cannot create report templates." }, statusCode: 403);
            var (body, invalid) = await V1Validation.ReadBody(http, ct);
            if (invalid is not null) return invalid;
            var actor = Actors.Current(http);
            var isAdmin = Can(http, "admin");

            var scope = ((string?)body!["scope"] ?? "personal").Trim().ToLowerInvariant();
            if (scope is not ("personal" or "shared")) return Bad("Scope must be personal or shared.");
            if (scope == "shared" && !isAdmin) return Results.Json(new { detail = "Only administrators can create shared report templates." }, statusCode: 403);

            var reportId = ((string?)body["report_id"] ?? "").Trim();
            var availability = await V1Reports.EvaluateAvailabilityAsync(http, snapshots, settingsStore, ct);
            var def = availability.Reports.FirstOrDefault(r => r.Id == reportId);
            if (def is null) return Bad("Select a supported, authorized report for this template.");

            var name = ((string?)body["name"] ?? "").Trim();
            if (name.Length is < 1 or > 120) return Bad("Template name must be between 1 and 120 characters.");
            var description = ((string?)body["description"] ?? "").Trim();
            if (description.Length > 500) return Bad("Template description must be at most 500 characters.");
            var dataset = ((string?)body["dataset"] ?? def.DefaultDataset).Trim();
            if (!def.HasDataset(dataset)) return Bad("Select a supported dataset for this report.");

            var (config, configError) = ValidateConfig(body["config"] as JsonObject, def, dataset);
            if (configError is not null) return Bad(configError);

            var ownerId = scope == "shared" ? "" : actor.Id;
            var nameKey = Fold(name);
            var stamp = Stamp(clock);
            try
            {
                var created = await writer.WriteAsync(async (db, token) =>
                {
                    var count = await db.ReportTemplates.CountAsync(t => t.Scope == scope && t.OwnerId == ownerId, token);
                    var limit = scope == "shared" ? MaxSharedTemplates : MaxPersonalTemplates;
                    if (count >= limit) throw new TemplateException(422, $"The {limit}-template limit for {scope} templates has been reached.");
                    var duplicate = await db.ReportTemplates.AnyAsync(t => t.Scope == scope && t.OwnerId == ownerId && t.ReportId == reportId && t.NameKey == nameKey, token);
                    if (duplicate) throw new TemplateException(409, "A template with this name already exists for this report.");
                    var entity = new ReportTemplate
                    {
                        Id = Guid.NewGuid().ToString("N"),
                        Scope = scope,
                        OwnerId = ownerId,
                        ReportId = reportId,
                        Dataset = dataset,
                        Name = name,
                        NameKey = nameKey,
                        Description = description,
                        SchemaVersion = CurrentSchemaVersion,
                        ConfigJson = config!.ToJsonString(),
                        CreatedUtc = stamp,
                        ModifiedUtc = stamp,
                        CreatedBy = actor.Username,
                        ModifiedBy = actor.Username,
                    };
                    db.ReportTemplates.Add(entity);
                    return entity;
                }, ct);
                return Results.Content(ToJson(created, config!, def, [], true).ToJsonString(), "application/json", statusCode: 201);
            }
            catch (TemplateException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
        });

        api.MapPut("/reports/templates/{id}", async (HttpContext http, string id, WriteCoordinator writer, SnapshotService snapshots, V1Settings settingsStore, TimeProvider clock, CancellationToken ct) =>
        {
            if (!Can(http, "read") || !Can(http, "export")) return Results.Json(new { detail = "Your account cannot modify report templates." }, statusCode: 403);
            var (body, invalid) = await V1Validation.ReadBody(http, ct);
            if (invalid is not null) return invalid;
            var actor = Actors.Current(http);
            var isAdmin = Can(http, "admin");
            var availability = await V1Reports.EvaluateAvailabilityAsync(http, snapshots, settingsStore, ct);

            try
            {
                var (updated, config, def) = await writer.WriteAsync(async (db, token) =>
                {
                    var entity = await db.ReportTemplates.FirstOrDefaultAsync(t => t.Id == id, token);
                    if (entity is null || (entity.Scope == "personal" && entity.OwnerId != actor.Id))
                        throw new TemplateException(404, "Report template not found.");
                    if (entity.Scope == "shared" && !isAdmin)
                        throw new TemplateException(403, "Only administrators can modify shared report templates.");
                    if ((string?)body!["expected_modified"] is { Length: > 0 } expected && entity.ModifiedUtc != expected)
                        throw new TemplateException(409, "This template was changed elsewhere. Reload before saving.");

                    var reportDef = availability.Reports.FirstOrDefault(r => r.Id == entity.ReportId)
                        ?? throw new TemplateException(403, "This report is not available for your account.");

                    var nextName = body.ContainsKey("name") ? ((string?)body["name"] ?? "").Trim() : entity.Name;
                    if (nextName.Length is < 1 or > 120) throw new TemplateException(422, "Template name must be between 1 and 120 characters.");
                    var nextDesc = body.ContainsKey("description") ? ((string?)body["description"] ?? "").Trim() : entity.Description;
                    if (nextDesc.Length > 500) throw new TemplateException(422, "Template description must be at most 500 characters.");
                    var nextDataset = body.ContainsKey("dataset") ? ((string?)body["dataset"] ?? "").Trim() : entity.Dataset;
                    if (!reportDef.HasDataset(nextDataset)) throw new TemplateException(422, "Select a supported dataset for this report.");

                    var nextConfigNode = body.ContainsKey("config") ? body["config"] as JsonObject : ParseConfig(entity.ConfigJson);
                    var (validConfig, cfgErr) = ValidateConfig(nextConfigNode, reportDef, nextDataset);
                    if (cfgErr is not null) throw new TemplateException(422, cfgErr);

                    var nextKey = Fold(nextName);
                    var duplicate = await db.ReportTemplates.AnyAsync(t => t.Scope == entity.Scope && t.OwnerId == entity.OwnerId && t.ReportId == entity.ReportId && t.NameKey == nextKey && t.Id != entity.Id, token);
                    if (duplicate) throw new TemplateException(409, "A template with this name already exists for this report.");

                    entity.Name = nextName;
                    entity.NameKey = nextKey;
                    entity.Description = nextDesc;
                    entity.Dataset = nextDataset;
                    entity.ConfigJson = validConfig!.ToJsonString();
                    entity.SchemaVersion = CurrentSchemaVersion;
                    entity.ModifiedUtc = Stamp(clock);
                    entity.ModifiedBy = actor.Username;
                    return (entity, validConfig, reportDef);
                }, ct);
                return Results.Content(ToJson(updated, config, def, [], true).ToJsonString(), "application/json");
            }
            catch (TemplateException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
        });

        api.MapPost("/reports/templates/{id}/duplicate", async (HttpContext http, string id, WriteCoordinator writer, SnapshotService snapshots, V1Settings settingsStore, TimeProvider clock, CancellationToken ct) =>
        {
            if (!Can(http, "read") || !Can(http, "export")) return Results.Json(new { detail = "Your account cannot duplicate report templates." }, statusCode: 403);
            JsonObject body = [];
            if (http.Request.ContentLength is > 0)
            {
                var (parsed, invalid) = await V1Validation.ReadBody(http, ct);
                if (invalid is not null) return invalid;
                body = parsed!;
            }
            var actor = Actors.Current(http);
            var isAdmin = Can(http, "admin");
            var targetScope = ((string?)body["scope"] ?? "personal").Trim().ToLowerInvariant();
            if (targetScope is not ("personal" or "shared")) return Bad("Scope must be personal or shared.");
            if (targetScope == "shared" && !isAdmin) return Results.Json(new { detail = "Only administrators can create shared report templates." }, statusCode: 403);

            var availability = await V1Reports.EvaluateAvailabilityAsync(http, snapshots, settingsStore, ct);
            var targetOwner = targetScope == "shared" ? "" : actor.Id;
            var stamp = Stamp(clock);

            try
            {
                var (copy, config, def) = await writer.WriteAsync(async (db, token) =>
                {
                    var source = await db.ReportTemplates.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id, token);
                    if (source is null || (source.Scope == "personal" && source.OwnerId != actor.Id))
                        throw new TemplateException(404, "Report template not found.");
                    var reportDef = availability.Reports.FirstOrDefault(r => r.Id == source.ReportId)
                        ?? throw new TemplateException(403, "This report is not available for your account.");
                    var count = await db.ReportTemplates.CountAsync(t => t.Scope == targetScope && t.OwnerId == targetOwner, token);
                    var limit = targetScope == "shared" ? MaxSharedTemplates : MaxPersonalTemplates;
                    if (count >= limit) throw new TemplateException(422, $"The {limit}-template limit for {targetScope} templates has been reached.");

                    var requested = ((string?)body["name"] ?? "").Trim();
                    var baseName = requested.Length > 0 ? requested : $"{source.Name} (Copy)";
                    if (baseName.Length > 120) baseName = baseName[..120].TrimEnd();
                    var candidate = baseName;
                    var suffix = 2;
                    while (await db.ReportTemplates.AnyAsync(t => t.Scope == targetScope && t.OwnerId == targetOwner && t.ReportId == source.ReportId && t.NameKey == Fold(candidate), token))
                    {
                        var tag = $" ({suffix++})";
                        candidate = (baseName.Length + tag.Length > 120 ? baseName[..(120 - tag.Length)] : baseName) + tag;
                    }
                    var entity = new ReportTemplate
                    {
                        Id = Guid.NewGuid().ToString("N"),
                        Scope = targetScope,
                        OwnerId = targetOwner,
                        ReportId = source.ReportId,
                        Dataset = source.Dataset,
                        Name = candidate,
                        NameKey = Fold(candidate),
                        Description = source.Description,
                        SchemaVersion = source.SchemaVersion,
                        ConfigJson = source.ConfigJson,
                        CreatedUtc = stamp,
                        ModifiedUtc = stamp,
                        CreatedBy = actor.Username,
                        ModifiedBy = actor.Username,
                    };
                    db.ReportTemplates.Add(entity);
                    return (entity, ParseConfig(entity.ConfigJson), reportDef);
                }, ct);
                return Results.Content(ToJson(copy, config, def, [], true).ToJsonString(), "application/json", statusCode: 201);
            }
            catch (TemplateException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
        });

        api.MapDelete("/reports/templates/{id}", async (HttpContext http, string id, WriteCoordinator writer, CancellationToken ct) =>
        {
            if (!Can(http, "read") || !Can(http, "export")) return Results.Json(new { detail = "Your account cannot delete report templates." }, statusCode: 403);
            var actor = Actors.Current(http);
            var isAdmin = Can(http, "admin");
            try
            {
                await writer.WriteAsync(async (db, token) =>
                {
                    var entity = await db.ReportTemplates.FirstOrDefaultAsync(t => t.Id == id, token);
                    if (entity is null || (entity.Scope == "personal" && entity.OwnerId != actor.Id))
                        throw new TemplateException(404, "Report template not found.");
                    if (entity.Scope == "shared" && !isAdmin)
                        throw new TemplateException(403, "Only administrators can delete shared report templates.");
                    db.ReportTemplates.Remove(entity);
                    return true;
                }, ct);
                return Results.Ok(new { status = "deleted" });
            }
            catch (TemplateException ex) { return Results.Json(new { detail = ex.Message }, statusCode: ex.Status); }
        });
    }

    private static (JsonObject? Config, string? Error) ValidateConfig(JsonObject? raw, V1Reports.CatalogEntry def, string dataset)
    {
        if (raw is null) return (null, "A template configuration object is required.");
        if (Encoding.UTF8.GetByteCount(raw.ToJsonString()) > MaxConfigBytes) return (null, "Template configuration exceeds the 64 KiB size limit.");

        var format = ((string?)raw["format"] ?? def.Formats.FirstOrDefault() ?? "").Trim().ToLowerInvariant();
        if (format.Length > 0 && !def.Formats.Contains(format)) return (null, $"Format '{format}' is not supported for {def.Title}.");

        var contextMode = ((string?)raw["context_mode"] ?? "dynamic").Trim().ToLowerInvariant();
        if (contextMode is not ("dynamic" or "fixed")) return (null, "context_mode must be dynamic or fixed.");
        var context = ((string?)raw["context"] ?? "current").Trim();
        if (contextMode == "fixed" && (context.Length == 0 || context == "current"))
            return (null, "Select an existing review period when saving a fixed review-period template.");

        var clean = new JsonObject
        {
            ["format"] = format,
            ["context_mode"] = contextMode,
            ["context"] = contextMode == "dynamic" ? "current" : context,
            ["filters"] = raw["filters"] is JsonObject f ? f.DeepClone() : new JsonObject(),
            ["parameters"] = raw["parameters"] is JsonObject p ? p.DeepClone() : new JsonObject(),
            ["columns"] = raw["columns"] is JsonArray c ? c.DeepClone() : new JsonArray(),
            ["delimiter"] = ((string?)raw["delimiter"] ?? "").Trim(),
            ["document_options"] = raw["document_options"] is JsonObject d ? d.DeepClone() : new JsonObject(),
            ["xlsx_options"] = raw["xlsx_options"] is JsonObject x ? x.DeepClone() : new JsonObject(),
        };
        if ((string)clean["delimiter"]! is not ("" or "semicolon" or "comma"))
            return (null, "Delimiter must be empty, semicolon or comma.");
        return (clean, null);
    }

    private static List<string> EvaluateCompatibility(ReportTemplate row, JsonObject config, V1Reports.CatalogEntry def, HashSet<string> periodIds)
    {
        var warnings = new List<string>();
        if (!def.HasDataset(row.Dataset))
            warnings.Add($"Saved dataset '{row.Dataset}' is no longer available for {def.Title}.");
        var fmt = (string?)config["format"] ?? "";
        if (fmt.Length > 0 && !def.Formats.Contains(fmt))
            warnings.Add($"Saved format '{fmt.ToUpperInvariant()}' is not supported for {def.Title}.");
        var mode = (string?)config["context_mode"] ?? "dynamic";
        var ctx = (string?)config["context"] ?? "current";
        if (mode == "fixed" && ctx != "current" && !periodIds.Contains(ctx))
            warnings.Add("The referenced review period is no longer available. Select a valid review period; current evidence will not be substituted automatically.");
        var dsCols = def.ColumnsFor(row.Dataset);
        if (dsCols is not null && config["columns"] is JsonArray cols && cols.Count > 0)
        {
            var validKeys = dsCols.Select(c => c.Key).ToHashSet(StringComparer.Ordinal);
            var unknown = cols.Select(c => (string?)c).Where(k => !string.IsNullOrEmpty(k) && !validKeys.Contains(k!)).ToList();
            if (unknown.Count > 0) warnings.Add($"Some saved columns are no longer available ({string.Join(", ", unknown)}). Review column selection before generating.");
        }
        return warnings;
    }

    private static JsonObject ParseConfig(string json)
    {
        try { return JsonNode.Parse(json) as JsonObject ?? new JsonObject(); }
        catch (JsonException) { return new JsonObject(); }
    }

    private static JsonObject ToJson(ReportTemplate row, JsonObject config, V1Reports.CatalogEntry def, List<string> warnings, bool canEdit) => new()
    {
        ["id"] = row.Id,
        ["scope"] = row.Scope,
        ["report_id"] = row.ReportId,
        ["report_title"] = def.Title,
        ["report_page"] = def.Page,
        ["dataset"] = row.Dataset,
        ["name"] = row.Name,
        ["description"] = row.Description,
        ["schema_version"] = row.SchemaVersion,
        ["config"] = config.DeepClone(),
        ["created_utc"] = row.CreatedUtc,
        ["modified_utc"] = row.ModifiedUtc,
        ["created_by"] = row.CreatedBy,
        ["modified_by"] = row.ModifiedBy,
        ["can_edit"] = canEdit,
        ["compatible"] = warnings.Count == 0,
        ["warnings"] = new JsonArray([.. warnings.Select(w => (JsonNode?)w)]),
    };

    private static IResult Bad(string detail) => Results.Json(new { detail }, statusCode: 422);
    private sealed class TemplateException(int status, string message) : Exception(message) { public int Status { get; } = status; }
}

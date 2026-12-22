using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using AuthLens.Application;
using AuthLens.Domain.Csv;
using AuthLens.Domain.Imports;
using AuthLens.Domain.Roles;
using AuthLens.Domain.Scheduling;
using AuthLens.Persistence;

namespace AuthLens.Api;

/// <summary>MIG-008, port of `POST /api/refresh` (csv_lifecycle.load with operation "refresh"): every configured Dynamic source with a path is read
/// again with its active import profile. A file whose records equal the active revision is reported unchanged without a new revision (v1 compares a
/// file fingerprint; this compares the parsed records' content hash). Otherwise it is imported through the normal import job: a suspicious change is
/// never activated by a refresh (it needs an explicit import and confirmation), a failure keeps the previous data. Static, disabled and unconfigured
/// sources are skipped. One immutable report covers all sources; its changed records stay private (detail and export routes).</summary>
public static class V1Refresh
{
    private static readonly string[] Order = ["roles", "role_suffixes", "role_tcodes", "users", "employees", "sod"];
    private static readonly Dictionary<string, string> PathField = new()
    {
        ["roles"] = "data_csv_path", ["role_suffixes"] = "role_suffix_csv_path", ["role_tcodes"] = "role_tcode_csv_path",
        ["users"] = "user_csv_path", ["employees"] = "employee_csv_path", ["sod"] = "sod_csv_path",
    };

    public static void Map(RouteGroupBuilder api)
    {
        // Legacy single-path settings API uses the same operator-approved CSV policy as source selection.
        api.MapGet("/settings", async (V1Settings store, DataLoadGate gate, CancellationToken ct) => Results.Json(new
        {
            data_csv_path = (string?)(await store.GetAsync(ct))["data_csv_path"] ?? "", error = (string?)null, loading = gate.Loading.CurrentCount == 0,
        }));
        api.MapPost("/settings", async (HttpContext http, HostSettings host, IServiceProvider services, V1Settings store, DataLoadGate gate, CancellationToken ct) =>
        {
            var (body, invalid) = await V1Validation.ReadBody(http, ct);
            if (invalid is not null) return invalid;
            var path = body!["data_csv_path"] is JsonValue v && v.TryGetValue<string>(out var text) ? text : null;
            if (path is null || path.Length is < 1 or > 4096)
                return Results.Json(new { detail = new[] { new { type = "string_too_short", loc = new[] { "body", "data_csv_path" }, msg = "String should have at least 1 character" } } }, statusCode: 422);
            path = path.Trim();
            try { path = ServerSourcePolicy.Resolve(host, path, "roles"); }
            catch (Exception error) when (error is ArgumentException or IOException or UnauthorizedAccessException)
            { return Results.Json(new { detail = Category(error).Message }, statusCode: 400); }
            if (path.Length == 0 || path.Contains("://", StringComparison.Ordinal) || path.Contains('\0') || !Path.IsPathFullyQualified(path))
                return Results.Json(new { detail = "Enter a full local or network-share CSV path." }, statusCode: 400);
            var candidate = await store.GetAsync(ct);
            candidate["data_csv_path"] = path;
            var (report, busy) = await ImportWithSettingsAsync(services, Actors.Name(http), candidate, new HashSet<string> { "roles" },
                saved => saved["data_csv_path"] = path, ct);
            if (busy) return Results.Json(new { detail = "A CSV is already loading. Wait or cancel it before trying another file." }, statusCode: 409);
            var failed = report?["sources"] is JsonArray sources ? sources.OfType<JsonObject>().FirstOrDefault(r => (string?)r["source"] == "roles" && (string?)r["status"] == "failed") : null;
            return Results.Json(new { data_csv_path = (string?)(await store.GetAsync(ct))["data_csv_path"] ?? "", error = (string?)failed?["message"], loading = gate.Loading.CurrentCount == 0 });
        });

        api.MapPost("/refresh", async (HttpContext http, IServiceProvider services, CancellationToken ct) =>
        {
            var (report, busy) = await RunAsync(services, Actors.Name(http), ct);
            if (busy) return Results.Json(new { detail = "A CSV is already loading. Wait or cancel it before trying another file." }, statusCode: 409);
            var health = await HealthAsync(services, ct);
            health["refresh"] = report;
            return Results.Content(health.ToJsonString(), "application/json");
        });
    }

    /// <summary>The v1 `/health` body the refresh response extends (also served at GET /health).</summary>
    public static async Task<JsonObject> HealthAsync(IServiceProvider services, CancellationToken ct)
    {
        var snapshot = await services.GetRequiredService<SnapshotService>().GetAsync(ct);
        await using var db = await services.GetRequiredService<IDbContextFactory<AuthLensDb>>().CreateDbContextAsync(ct);
        var loaded = await db.Datasets.AsNoTracking().Where(d => d.Status == DatasetStatus.Active && (d.Source == Sources.Roles || d.Source == Sources.Users))
            .Select(d => d.ActivatedUtc ?? d.CreatedUtc).ToListAsync(ct);
        var last = loaded.Count > 0 ? loaded.Max() : (DateTime?)null;
        return new JsonObject
        {
            ["app"] = "sap-lens", ["version"] = V1Compatibility.Version, ["instance_id"] = V1Compatibility.Boot,
            ["status"] = last is null ? "needs_configuration" : "ok", ["cached_roles"] = snapshot.Catalogue.Roles.Count,
            ["last_loaded"] = last?.ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'+00:00'", System.Globalization.CultureInfo.InvariantCulture),
        };
    }

    /// <summary>Runs one refresh. Returns the report summary, or busy when another CSV load holds the loader (v1 409).</summary>
    public static async Task<(JsonObject? Report, bool Busy)> RunAsync(IServiceProvider services, string actor, CancellationToken ct)
    {
        var gate = services.GetRequiredService<DataLoadGate>();
        if (!await gate.Loading.WaitAsync(0, ct)) return (null, true);
        var linked = gate.BeginRefresh(ct);
        try { return (await RefreshAsync(services, actor, linked.Token), false); }
        finally { gate.EndRefresh(linked); gate.Loading.Release(); }
    }

    /// <summary>MIG-002, csv_lifecycle.load(operation="import") from a settings save: the sources whose import format changed are imported again with
    /// the candidate settings (whatever their mode); the others are not touched. The candidate settings are saved only when every forced source imported
    /// (v1 commits the configuration with the data). Returns the report, or busy.</summary>
    public static async Task<(JsonObject? Report, bool Busy)> ImportWithSettingsAsync(IServiceProvider services, string actor, JsonObject candidate, IReadOnlySet<string> forced,
        Action<JsonObject> save, CancellationToken ct)
    {
        var gate = services.GetRequiredService<DataLoadGate>();
        if (!await gate.Loading.WaitAsync(0, ct)) return (null, true);
        var linked = gate.BeginRefresh(ct);
        try { return (await RefreshAsync(services, actor, linked.Token, candidate, forced, save), false); }
        finally { gate.EndRefresh(linked); gate.Loading.Release(); }
    }

    /// <summary>Path-free coordinated SAP refresh summary shared across Data Health, Diagnostics (including sanitized export), and Admin Dashboard.</summary>
    public static JsonObject CoordinatedSummary(JsonObject settings, IReadOnlyList<Dataset> activeDatasets)
    {
        var lifecycle = settings["data_lifecycle"] as JsonObject ?? [];
        var modes = settings["source_modes"] as JsonObject ?? [];
        var refs = lifecycle["sources"] as JsonObject ?? [];
        var saved = lifecycle["coordinated_sap"] as JsonObject;
        var activeBySource = activeDatasets.ToDictionary(d => d.Source, StringComparer.Ordinal);

        var activeVersions = new JsonObject();
        foreach (var src in Sources.SapGroup)
        {
            var ds = activeBySource.GetValueOrDefault(src);
            var refNode = refs[src] as JsonObject;
            var mode = (string?)modes[src] ?? (src is "roles" or "role_suffixes" or "role_tcodes" or "users" ? "dynamic" : "static");
            activeVersions[src] = new JsonObject
            {
                ["dataset_id"] = ds?.Id,
                ["snapshot_prefix"] = ds?.ContentHash is { Length: >= 12 } h ? h[..12] : ds?.ContentHash,
                ["mode"] = mode,
                ["source_modified_at"] = IsoTimestamp.Repair(refNode?["source_modified_at"]),
                ["activated_at"] = RefreshCoordination.IsoUtc(ds?.ActivatedUtc ?? ds?.CreatedUtc),
            };
        }

        if (saved is null)
        {
            return new JsonObject
            {
                ["status"] = activeBySource.Keys.Any(Sources.IsSapSource) ? "unverified_individual_change" : "not_run",
                ["last_attempted_at"] = null,
                ["last_successful_at"] = IsoTimestamp.Repair(lifecycle["last_successful_refresh"]),
                ["last_held_at"] = null,
                ["previous_preserved"] = false,
                ["generation_consistency"] = "unknown",
                ["timestamp_skew_seconds"] = null,
                ["skew_status"] = "unavailable",
                ["skew_tolerance_seconds"] = (int)TimeSpan.FromMinutes(15).TotalSeconds,
                ["skew_message"] = null,
                ["failed_sources"] = new JsonArray(),
                ["active_versions"] = activeVersions,
                ["employees_independent"] = new JsonObject { ["checked"] = false, ["mode"] = (string?)modes[Sources.Employees] ?? "static", ["status"] = "skipped", ["checked_at"] = null },
                ["limitation_note"] = "Atomic activation publishes accepted SAP sources together; without an external SAP batch manifest, extraction-generation membership is inferred from source timestamps rather than proven.",
            };
        }

        var copy = saved.DeepClone().AsObject();
        foreach (var tsKey in new[] { "last_attempted_at", "last_successful_at", "last_held_at", "last_individual_change_at" })
            if (copy.ContainsKey(tsKey)) copy[tsKey] = IsoTimestamp.Repair(copy[tsKey]);
        copy["active_versions"] = activeVersions;
        return copy;
    }

    private static async Task<JsonObject> RefreshAsync(IServiceProvider services, string actor, CancellationToken ct, JsonObject? candidate = null,
        IReadOnlySet<string>? forced = null, Action<JsonObject>? save = null)
    {
        var operation = forced is null ? "refresh" : "import";
        var store = services.GetRequiredService<V1Settings>();
        var factory = services.GetRequiredService<IDbContextFactory<AuthLensDb>>();
        var clock = services.GetRequiredService<TimeProvider>();
        var host = services.GetRequiredService<HostSettings>();
        var database = services.GetRequiredService<DatabaseOptions>();
        var imports = services.GetRequiredService<ImportService>();
        var options = services.GetService<RefreshCoordinationOptions>() ?? new RefreshCoordinationOptions();
        var settings = candidate ?? await store.GetAsync(ct);
        var stamp = V1DataSources.Stamp(clock);
        var lifecycle = settings["data_lifecycle"]!.AsObject();
        var previousCoord = lifecycle["coordinated_sap"] as JsonObject;
        var features = settings["features"] as JsonObject ?? [];
        var modes = settings["source_modes"] as JsonObject ?? [];
        var importPolicy = V1DataSources.ImportPolicy(settings);

        await using var readDb = await factory.CreateDbContextAsync(ct);
        var active = await readDb.Datasets.AsNoTracking().Where(d => d.Status == DatasetStatus.Active).ToDictionaryAsync(d => d.Source, ct);

        var results = new List<JsonObject>();
        var resultBySource = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        var changes = new Dictionary<string, JsonArray>(StringComparer.Ordinal);
        var sapResolvedPaths = new Dictionary<string, string>(StringComparer.Ordinal);
        var sapProfiles = new Dictionary<string, CsvProfile>(StringComparer.Ordinal);
        var sapModes = new Dictionary<string, string>(StringComparer.Ordinal);
        var adChecked = false;
        var adResolvedPath = "";
        var adMode = "static";
        var hasStaticActiveSap = false;
        var sapCheckedSources = new List<string>();

        // 1. Discover configured sources and partition SAP coordinated group vs independent AD Employee Directory.
        foreach (var source in Order)
        {
            var path = (string?)settings[PathField[source]] ?? "";
            if (source == "sod" && path.Length == 0 && !active.ContainsKey("sod") && lifecycle["sources"]?["sod"] is null) continue;
            var enabled = source switch
            {
                "roles" or "role_suffixes" or "role_tcodes" => true, "users" => (bool?)features["user_role_mapping"] ?? true, "sod" => (bool?)features["sod"] ?? true,
                _ => (bool?)features["employee_directory"] ?? true,
            };
            var mode = (string?)modes[source] ?? (source is "roles" or "role_suffixes" or "role_tcodes" or "users" ? "dynamic" : "static");
            if (Sources.IsSapSource(source))
            {
                sapModes[source] = mode;
                if (mode == "static" && active.ContainsKey(source)) hasStaticActiveSap = true;
            }
            else adMode = mode;

            var result = new JsonObject { ["source"] = source, ["name"] = V1DataSources.Names[source], ["mode"] = mode, ["checked_at"] = stamp };
            results.Add(result);
            resultBySource[source] = result;

            var force = forced?.Contains(source) == true;
            if (path.Length == 0 || !force && (!enabled || mode == "static" || forced is not null))
            {
                var reason = path.Length == 0 ? "unconfigured" : forced is not null ? "not_selected" : !enabled ? "disabled" : "static";
                result["status"] = "skipped"; result["reason"] = reason; result["message"] = $"Source skipped: {reason}.";
                continue;
            }

            if (Sources.IsSapSource(source)) sapCheckedSources.Add(source);
            else adChecked = true;

            active.TryGetValue(source, out var current);
            try
            {
                var resolved = ServerSourcePolicy.Resolve(host, path, source);
                var profile = V1DataSources.ActiveProfile(settings, source) ?? throw new DomainValidationException("The source import profile is invalid. Review its column mapping and format.");
                if (Sources.IsSapSource(source))
                {
                    sapResolvedPaths[source] = resolved;
                    sapProfiles[source] = profile;
                }
                else adResolvedPath = resolved;
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                var (category, message) = Category(error);
                Failure(result, category, message);
                result["severity"] = "invalid"; result["confirmable"] = false; result["previous_preserved"] = current is not null; result["attempts"] = 1;
            }
        }

        var stagingDir = Path.Combine(database.DataDirectory, "uploads", $"coord-{Guid.NewGuid():N}");
        var stagedSap = new Dictionary<string, StagedCandidate>(StringComparer.Ordinal);
        var heldAnomalySap = new Dictionary<string, StagedCandidate>(StringComparer.Ordinal);
        var sapReferences = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        var dynamicSapTimestamps = new Dictionary<string, DateTime>(StringComparer.Ordinal);
        var allStagedDatasetIds = new List<long>();
        var activatedSapDatasetIds = new HashSet<long>();
        var adReferences = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        var retryBudgetStart = DateTimeOffset.UtcNow;

        try
        {
            // 2. Shared pre-read stability check + bounded retry + coordinated staging for SAP sources (NO premature activation).
            if (sapResolvedPaths.Count > 0)
            {
                Directory.CreateDirectory(stagingDir);
                var initialBatch = await RefreshCoordination.ObserveStabilityBatchAsync(sapResolvedPaths, options, attempt: 1, ct);
                foreach (var source in sapCheckedSources)
                {
                    if (!sapResolvedPaths.TryGetValue(source, out var resolvedPath)) continue;
                    var result = resultBySource[source];
                    active.TryGetValue(source, out var current);
                    var profile = sapProfiles[source];
                    var observed = initialBatch[source];
                    await StageSourceWithBoundedRetryAsync(
                        source, resolvedPath, profile, current, result, observed, stagingDir,
                        imports, importPolicy, lifecycle, stamp, options, retryBudgetStart,
                        onUnchanged: (hash, mtimeUtc) =>
                        {
                            sapReferences[source] = Reference(lifecycle, source, hash, resolvedPath, stamp, imported: false, mtimeUtc);
                            if (sapModes.GetValueOrDefault(source) == "dynamic" && mtimeUtc is { } mt) dynamicSapTimestamps[source] = mt;
                        },
                        onStaged: candidate =>
                        {
                            allStagedDatasetIds.Add(candidate.DatasetId);
                            if (sapModes.GetValueOrDefault(source) == "dynamic" && candidate.SourceModifiedUtc is { } mt) dynamicSapTimestamps[source] = mt;
                            if (candidate.Suspicious) heldAnomalySap[source] = candidate;
                            else stagedSap[source] = candidate;
                        },
                        ct);
                }
            }

            // 3. Evaluate cross-source timestamp skew across checked dynamic SAP sources.
            var (skewSeconds, skewStatus, skewMessage) = RefreshCoordination.EvaluateTimestampSkew(dynamicSapTimestamps, options);
            var sapFailures = sapCheckedSources.Where(s => (string?)resultBySource[s]["status"] == "failed").ToList();
            var sapBlockedBySkew = skewStatus == "blocked";

            // 4. Independent AD Employee Directory refresh (always runs outside the SAP coordinated group).
            if (adChecked && adResolvedPath.Length > 0)
            {
                Directory.CreateDirectory(stagingDir);
                var adResult = resultBySource[Sources.Employees];
                active.TryGetValue(Sources.Employees, out var adCurrent);
                var adObserved = (await RefreshCoordination.ObserveStabilityBatchAsync(new Dictionary<string, string> { [Sources.Employees] = adResolvedPath }, options, attempt: 1, ct))[Sources.Employees];
                StagedCandidate? adCandidate = null;
                await StageSourceWithBoundedRetryAsync(
                    Sources.Employees, adResolvedPath, new CsvProfile(Id: "employees"), adCurrent, adResult, adObserved, stagingDir,
                    imports, importPolicy, lifecycle, stamp, options, retryBudgetStart,
                    onUnchanged: (hash, mtimeUtc) => adReferences[Sources.Employees] = Reference(lifecycle, Sources.Employees, hash, adResolvedPath, stamp, imported: false, mtimeUtc),
                    onStaged: candidate =>
                    {
                        allStagedDatasetIds.Add(candidate.DatasetId);
                        if (!candidate.Suspicious) adCandidate = candidate;
                    },
                    ct);
                if (adCandidate is not null)
                {
                    try
                    {
                        await using var adDiffDb = await factory.CreateDbContextAsync(ct);
                        var adDatasetRow = await adDiffDb.Datasets.AsNoTracking().FirstAsync(d => d.Id == adCandidate.DatasetId, ct);
                        var adEval = JsonNode.Parse(adCandidate.EvaluationJson)!.AsObject();
                        changes[Sources.Employees] = await V1DataSources.CompareAsync(adDiffDb, adResult, adDatasetRow, adEval, ct);
                        var adActivated = await imports.ActivateCoordinatedAsync([adCandidate], [], null, ct);
                        activatedSapDatasetIds.Add(adCandidate.DatasetId);
                        adReferences[Sources.Employees] = Reference(lifecycle, Sources.Employees, adCandidate.ContentHash, adResolvedPath, stamp, imported: true, adCandidate.SourceModifiedUtc);
                    }
                    catch (Exception error) when (error is not OperationCanceledException)
                    {
                        await imports.DiscardStagedAsync([adCandidate.DatasetId], CancellationToken.None);
                        var (cat, msg) = Category(error);
                        Failure(adResult, cat, msg);
                        adResult["previous_preserved"] = adCurrent is not null;
                    }
                }
            }

            // 5. Decide coordinated SAP activation vs coordinated hold/failure.
            var sapCoordStatus = "skipped";
            var sapActivatedList = new List<string>();
            var sapHeldList = new List<string>();
            var sapCrossValidationError = (string?)null;
            IReadOnlyList<string> removedUserKeys = [];
            var sapActivatedDatasets = new Dictionary<string, Dataset>(StringComparer.Ordinal);

            if (sapCheckedSources.Count > 0)
            {
                if (sapFailures.Count > 0 || sapBlockedBySkew)
                {
                    // Coordinated fail-closed: discard staged SAP candidates so ZERO SAP sources activate partially.
                    await imports.DiscardStagedAsync(stagedSap.Values.Select(c => c.DatasetId), CancellationToken.None);
                    foreach (var (src, cand) in stagedSap)
                    {
                        var r = resultBySource[src];
                        r["status"] = "held";
                        r["category"] = sapBlockedBySkew && sapFailures.Count == 0 ? "timestamp_skew" : "coordinated_hold";
                        r["previous_preserved"] = true;
                        r["message"] = sapBlockedBySkew && sapFailures.Count == 0
                            ? skewMessage!
                            : "Staged changes were held because another SAP source failed validation. Previous validated data is retained.";
                        r["recovery"] = "Resolve the failing SAP source(s) and run Global Refresh again. Previous validated data remains active.";
                        sapHeldList.Add(src);
                    }
                    if (sapBlockedBySkew && sapFailures.Count == 0 && stagedSap.Count == 0)
                    {
                        // Even when all checked files looked unchanged/mixed, surface skew block explicitly.
                        foreach (var src in sapCheckedSources)
                        {
                            var r = resultBySource[src];
                            r["status"] = "held"; r["category"] = "timestamp_skew"; r["previous_preserved"] = true; r["message"] = skewMessage!;
                            sapHeldList.Add(src);
                        }
                    }
                    sapCoordStatus = (sapHeldList.Count > 0 || heldAnomalySap.Count > 0 || sapBlockedBySkew) ? "held" : "failed";
                }
                else if (stagedSap.Count > 0)
                {
                    // Cross-source domain validation of the complete candidate set BEFORE opening the activation transaction.
                    try
                    {
                        removedUserKeys = await imports.ValidateCoordinatedSetAsync(stagedSap, ct);
                        await using var diffDb = await factory.CreateDbContextAsync(ct);
                        foreach (var (src, cand) in stagedSap)
                        {
                            var row = await diffDb.Datasets.AsNoTracking().FirstAsync(d => d.Id == cand.DatasetId, ct);
                            var eval = JsonNode.Parse(cand.EvaluationJson)!.AsObject();
                            changes[src] = await V1DataSources.CompareAsync(diffDb, resultBySource[src], row, eval, ct);
                            sapReferences[src] = Reference(lifecycle, src, cand.ContentHash, sapResolvedPaths[src], stamp, imported: true, cand.SourceModifiedUtc);
                            sapActivatedList.Add(src);
                        }
                        sapCoordStatus = "activated";
                    }
                    catch (Exception error) when (error is not OperationCanceledException)
                    {
                        await imports.DiscardStagedAsync(stagedSap.Values.Select(c => c.DatasetId), CancellationToken.None);
                        sapCrossValidationError = Category(error).Message;
                        foreach (var src in stagedSap.Keys)
                        {
                            var r = resultBySource[src];
                            Failure(r, Category(error).Category, sapCrossValidationError);
                            r["previous_preserved"] = active.ContainsKey(src);
                            sapFailures.Add(src);
                        }
                        sapActivatedList.Clear();
                        sapCoordStatus = "failed";
                    }
                }
                else
                {
                    sapCoordStatus = "unchanged";
                }
            }

            // 6. Build report & coordinated diagnostics, then commit atomically (all SAP datasets + RefreshReport + SettingsDocument in ONE transaction when activating!).
            JsonObject BuildReport(string finalCoordStatus, IReadOnlyList<string> finalActivated, IReadOnlyList<string> finalHeld, Dictionary<string, Dataset> activeAfter, string reportId)
            {
                int Count(string status) => results.Count(r => (string?)r["status"] == status);
                var failedCount = Count("failed");
                var heldCount = Count("held");
                var updatedCount = Count("updated");
                var unchangedCount = Count("unchanged");
                var skippedCount = Count("skipped");
                var successfulCount = updatedCount + unchangedCount;
                var problemCount = failedCount + heldCount;
                var topStatus = problemCount > 0 && successfulCount > 0 ? "partial" : problemCount > 0 ? "failed" : updatedCount > 0 ? "changed" : "unchanged";

                var generationConsistency = finalCoordStatus switch
                {
                    "held" or "failed" => "held_previous_retained",
                    _ when skewStatus == "warning" => "warning_timestamp_skew",
                    _ when hasStaticActiveSap && dynamicSapTimestamps.Count > 0 => "mixed_static_dynamic",
                    _ when skewStatus == "ok" => "inferred_within_window",
                    _ => "unknown",
                };

                var failedDetails = new JsonArray();
                foreach (var src in sapCheckedSources)
                {
                    var r = resultBySource[src];
                    if ((string?)r["status"] is "failed" or "held")
                        failedDetails.Add(new JsonObject
                        {
                            ["source"] = src, ["name"] = r["name"]?.DeepClone(), ["status"] = r["status"]?.DeepClone(),
                            ["category"] = r["category"]?.DeepClone(), ["message"] = r["message"]?.DeepClone(),
                            ["attempts"] = r["attempts"]?.DeepClone() ?? 1,
                        });
                }

                var activeVersions = new JsonObject();
                foreach (var src in Sources.SapGroup)
                {
                    var ds = activeAfter.GetValueOrDefault(src);
                    var refNode = sapReferences.GetValueOrDefault(src) ?? (lifecycle["sources"]?[src] as JsonObject);
                    activeVersions[src] = new JsonObject
                    {
                        ["dataset_id"] = ds?.Id,
                        ["snapshot_prefix"] = ds?.ContentHash is { Length: >= 12 } h ? h[..12] : ds?.ContentHash,
                        ["mode"] = sapModes.GetValueOrDefault(src, "dynamic"),
                        ["source_modified_at"] = refNode?["source_modified_at"]?.DeepClone(),
                        ["activated_at"] = RefreshCoordination.IsoUtc(ds?.ActivatedUtc ?? ds?.CreatedUtc),
                    };
                }

                var sapSuccess = finalCoordStatus is "activated" or "unchanged";
                var coord = new JsonObject
                {
                    ["status"] = finalCoordStatus,
                    ["last_attempted_at"] = stamp,
                    ["last_successful_at"] = sapSuccess ? stamp : previousCoord?["last_successful_at"]?.DeepClone(),
                    ["last_held_at"] = finalCoordStatus == "held" ? stamp : previousCoord?["last_held_at"]?.DeepClone(),
                    ["previous_preserved"] = finalCoordStatus is "held" or "failed",
                    ["generation_consistency"] = generationConsistency,
                    ["timestamp_skew_seconds"] = skewSeconds,
                    ["skew_status"] = skewStatus,
                    ["skew_tolerance_seconds"] = (int)options.SkewWarningTolerance.TotalSeconds,
                    ["skew_message"] = skewMessage,
                    ["checked_sources"] = new JsonArray([.. sapCheckedSources.Select(s => (JsonNode?)s)]),
                    ["activated_sources"] = new JsonArray([.. finalActivated.Select(s => (JsonNode?)s)]),
                    ["held_sources"] = new JsonArray([.. finalHeld.Select(s => (JsonNode?)s)]),
                    ["failed_sources"] = failedDetails,
                    ["active_versions"] = activeVersions,
                    ["employees_independent"] = new JsonObject
                    {
                        ["checked"] = adChecked,
                        ["mode"] = adMode,
                        ["status"] = resultBySource.TryGetValue(Sources.Employees, out var adRes) ? adRes["status"]?.DeepClone() : "skipped",
                        ["checked_at"] = adChecked ? stamp : previousCoord?["employees_independent"]?["checked_at"]?.DeepClone(),
                    },
                    ["limitation_note"] = "Atomic activation publishes accepted SAP sources together; without an external SAP batch manifest, extraction-generation membership is inferred from source timestamps rather than proven.",
                };

                return new JsonObject
                {
                    ["version"] = 1, ["timestamp"] = stamp, ["operation"] = operation, ["sources"] = new JsonArray([.. results.Select(r => r.DeepClone())]),
                    ["checked"] = results.Count - skippedCount, ["updated"] = updatedCount, ["unchanged"] = unchangedCount, ["failed"] = failedCount, ["held"] = heldCount, ["skipped"] = skippedCount,
                    ["status"] = topStatus, ["id"] = reportId, ["coordinated_sap"] = coord,
                };
            }

            void ApplyLifecycleSettings(JsonObject s, JsonObject finalReport, string finalReportId, bool allowSettingsSave, bool includeSapRefs)
            {
                var lifecycleNow = s["data_lifecycle"]!.AsObject();
                var failedCount = (int)finalReport["failed"]! + (int)finalReport["held"]!;
                if (operation == "refresh" && (int)finalReport["checked"]! > 0)
                    lifecycleNow[failedCount > 0 ? "last_failed_refresh" : "last_successful_refresh"] = stamp;
                if (save is not null && allowSettingsSave && failedCount == 0) save(s);
                if (includeSapRefs)
                    foreach (var (src, reference) in sapReferences)
                        lifecycleNow["sources"]![src] = reference.DeepClone();
                foreach (var (src, reference) in adReferences)
                {
                    lifecycleNow["sources"]![src] = reference.DeepClone();
                    if (src == Sources.Employees) s["employee_snapshot_id"] = (string?)reference["snapshot"];
                }
                if (sapCheckedSources.Count > 0 || adChecked)
                    lifecycleNow["coordinated_sap"] = finalReport["coordinated_sap"]!.DeepClone();
                V1DataSources.RecordHistory(lifecycleNow, finalReportId, finalReport);
            }

            var reportId = V1DataSources.NewReportId();
            JsonObject report;
            if (sapCoordStatus == "activated" && stagedSap.Count > 0)
            {
                // Single atomic SQLite BEGIN IMMEDIATE transaction for ALL SAP dataset activations + RefreshReport + SettingsDocument!
                try
                {
                    var activeAfterPreview = new Dictionary<string, Dataset>(active, StringComparer.Ordinal);
                    report = BuildReport("activated", sapActivatedList, sapHeldList, activeAfterPreview, reportId);

                    sapActivatedDatasets = await imports.ActivateCoordinatedAsync(
                        [.. stagedSap.Values],
                        removedUserKeys,
                        async (txDb, targets, now, token) =>
                        {
                            if (options.BeforeAtomicCommit is not null)
                                await options.BeforeAtomicCommit(txDb, token);
                            foreach (var (src, ds) in targets) activeAfterPreview[src] = ds;
                            report = BuildReport("activated", sapActivatedList, sapHeldList, activeAfterPreview, reportId);
                            var stored = report.DeepClone().AsObject();
                            foreach (var r in stored["sources"]!.AsArray().OfType<JsonObject>())
                                if (changes.TryGetValue((string)r["source"]!, out var list)) r["changes"] = list.DeepClone();
                            txDb.RefreshReports.Add(new RefreshReport { Id = reportId, TimestampUtc = now, Operation = operation, Status = (string)report["status"]!, Json = stored.ToJsonString() });
                            await store.ApplyInTransactionAsync(txDb, null, s => ApplyLifecycleSettings(s, report, reportId, allowSettingsSave: true, includeSapRefs: true), actor, token);
                        },
                        ct);
                    foreach (var ds in sapActivatedDatasets.Values) activatedSapDatasetIds.Add(ds.Id);
                    return report;
                }
                catch (Exception error) when (error is not OperationCanceledException)
                {
                    // Transaction rolled back completely: active SAP datasets and SettingsDocument remain untouched!
                    await imports.DiscardStagedAsync(stagedSap.Values.Select(c => c.DatasetId), CancellationToken.None);
                    var (cat, msg) = error is ImportConflictException ? ("conflict", error.Message) : ("activation_failed", "Atomic SAP dataset activation failed and rolled back cleanly. Previous validated data is retained.");
                    foreach (var src in stagedSap.Keys)
                    {
                        var r = resultBySource[src];
                        Failure(r, cat, msg);
                        r["previous_preserved"] = active.ContainsKey(src);
                    }
                    sapReferences.Clear();
                    sapActivatedList.Clear();
                    sapCoordStatus = "failed";
                }
            }

            // No SAP activation occurred (unchanged, held, failed, or AD-only): record report and lifecycle atomically.
            report = BuildReport(sapCoordStatus, sapActivatedList, sapHeldList, active, reportId);
            var storedNonActivated = report.DeepClone().AsObject();
            foreach (var r in storedNonActivated["sources"]!.AsArray().OfType<JsonObject>())
                if (changes.TryGetValue((string)r["source"]!, out var list)) r["changes"] = list;
            await services.GetRequiredService<WriteCoordinator>().WriteAsync(async (txDb, token) =>
            {
                txDb.RefreshReports.Add(new RefreshReport { Id = reportId, TimestampUtc = clock.GetUtcNow().UtcDateTime, Operation = operation, Status = (string)report["status"]!, Json = storedNonActivated.ToJsonString() });
                await store.ApplyInTransactionAsync(txDb, null, s => ApplyLifecycleSettings(s, report, reportId, allowSettingsSave: sapCoordStatus is "unchanged" or "skipped", includeSapRefs: sapCoordStatus == "unchanged"), actor, token);
            }, ct);
            return report;
        }
        finally
        {
            // Discard any unactivated Staged datasets if cancelled/aborted mid-flight, and always clean up disposable staging files.
            var unactivated = allStagedDatasetIds.Where(id => !activatedSapDatasetIds.Contains(id) && !heldAnomalySap.Values.Any(h => h.DatasetId == id)).ToList();
            if (unactivated.Count > 0)
                try { await imports.DiscardStagedAsync(unactivated, CancellationToken.None); }
                catch (Exception error) when (error is not OutOfMemoryException) { }
            TryDeleteDirectory(stagingDir);
        }
    }

    private static async Task StageSourceWithBoundedRetryAsync(
        string source,
        string resolvedPath,
        CsvProfile profile,
        Dataset? current,
        JsonObject result,
        ((long Length, long LastWriteTicks)? Signature, bool Unstable) initialObservation,
        string stagingDir,
        ImportService imports,
        ImportCheckSettings importPolicy,
        JsonObject lifecycle,
        string stamp,
        RefreshCoordinationOptions options,
        DateTimeOffset retryBudgetStart,
        Action<string, DateTime?> onUnchanged,
        Action<StagedCandidate> onStaged,
        CancellationToken ct)
    {
        var maxAttempts = Math.Max(1, options.MaxTransientAttempts);
        var observation = initialObservation;

        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            ct.ThrowIfCancellationRequested();
            result["attempts"] = attempt;
            var stagedFile = Path.Combine(stagingDir, $"{source}-{attempt}-{Guid.NewGuid():N}.csv");
            try
            {
                if (attempt > 1)
                {
                    var batch = await RefreshCoordination.ObserveStabilityBatchAsync(new Dictionary<string, string> { [source] = resolvedPath }, options, attempt, ct);
                    observation = batch[source];
                }
                if (observation.Unstable) throw new SourceChangedException();

                options.OnBeforeStageCopy?.Invoke(source, attempt);
                await Task.Run(() => V1DataSources.CopyStableSource(resolvedPath, stagedFile, observation.Signature), ct);
                var mtimeUtc = observation.Signature is { } sig ? new DateTime(sig.LastWriteTicks, DateTimeKind.Utc) : (DateTime?)null;
                if (mtimeUtc is not null) result["source_modified_at"] = RefreshCoordination.IsoUtc(mtimeUtc);

                // Fast path on the immutable staged copy: stream hash without holding full record lists in memory.
                var (hash, recordCount, missingIdentifiers) = await Task.Run(() => HashStaged(source, stagedFile, profile, ct), ct);
                if (current is not null && current.ContentHash == hash)
                {
                    var same = new RecordDiffResult(new DiffCounts(0, 0, 0, recordCount, 0), [], missingIdentifiers, recordCount);
                    result["status"] = "unchanged";
                    result["records"] = same.Records;
                    V1DataSources.Counts(result, same);
                    result["fast_path"] = true;
                    onUnchanged(current.ContentHash, mtimeUtc);
                    return;
                }

                var candidate = await imports.StageCandidateAsync(source, stagedFile, Path.GetFileName(resolvedPath), profile, importPolicy, mtimeUtc, ct);
                if (candidate.Suspicious)
                {
                    var evaluation = JsonNode.Parse(candidate.EvaluationJson)!.AsObject();
                    result["status"] = "failed"; result["category"] = "needs_confirmation"; result["severity"] = "suspicious"; result["confirmable"] = true;
                    result["previous_preserved"] = true; result["anomalies"] = evaluation["anomalies"]?.DeepClone() ?? new JsonArray();
                    result["old"] = evaluation["old"]?.DeepClone(); result["new"] = evaluation["new"]?.DeepClone();
                    result["message"] = "The new file differs sharply from the active data and needs explicit confirmation. Previous data is retained.";
                    result["recovery"] = "Review the change report. If the smaller file is correct, import it again and confirm; otherwise export the complete source again.";
                }
                onStaged(candidate);
                return;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception error)
            {
                var (category, message) = error is OperationCanceledException ? ("read_failed", "The source could not be prepared. Check source access and retry.") : Category(error);
                var canRetry = RefreshCoordination.IsTransient(category)
                    && attempt < maxAttempts
                    && (DateTimeOffset.UtcNow - retryBudgetStart) < options.MaxRetryDuration;
                if (canRetry)
                {
                    if (options.RetryDelay > TimeSpan.Zero)
                        await Task.Delay(options.RetryDelay, ct);
                    continue;
                }
                Failure(result, category, message);
                result["severity"] = "invalid"; result["confirmable"] = false; result["previous_preserved"] = current is not null;
                return;
            }
            finally
            {
                TryDeleteFile(stagedFile);
            }
        }
    }

    private static void TryDeleteFile(string path) { try { if (File.Exists(path)) File.Delete(path); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
    private static void TryDeleteDirectory(string path) { try { if (Directory.Exists(path)) Directory.Delete(path, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }

    private static void Failure(JsonObject result, string category, string message)
    {
        result["status"] = "failed"; result["category"] = category; result["message"] = message; result["previous_preserved"] = true;
        result["recovery"] = "Review this source under Settings → Data Sources. Previous validated records remain available.";
    }

    /// <summary>The source reference in data_lifecycle; an unchanged source keeps its import time and records the check.</summary>
    private static JsonObject Reference(JsonObject lifecycle, string source, string snapshot, string path, string stamp, bool imported, DateTime? sourceModifiedUtc = null)
    {
        var previous = lifecycle["sources"]?[source] as JsonObject;
        var reference = new JsonObject
        {
            ["snapshot"] = snapshot, ["path"] = path,
            ["imported_at"] = imported ? stamp : previous?["imported_at"]?.DeepClone() ?? stamp, ["checked_at"] = stamp,
        };
        if (sourceModifiedUtc is not null) reference["source_modified_at"] = RefreshCoordination.IsoUtc(sourceModifiedUtc);
        else if (previous?["source_modified_at"] is { } prevMod) reference["source_modified_at"] = prevMod.DeepClone();
        return reference;
    }

    /// <summary>Streams the immutable staged copy with the active profile and hashes its records identically to ImportService without holding all records in memory.</summary>
    private static (string Hash, int Records, int MissingIdentifiers) HashStaged(string source, string stagedPath, CsvProfile profile, CancellationToken ct)
    {
        var (records, _) = Sources.Read(source, stagedPath, ct, profile);
        using var hasher = new ContentHasher();
        var count = 0;
        var missing = 0;
        HashSet<string>? sodDistinct = source == Sources.Sod ? new HashSet<string>(StringComparer.Ordinal) : null;
        foreach (var record in records)
        {
            hasher.Add(Sources.Serialize(record));
            if (sodDistinct is not null)
            {
                sodDistinct.Add(string.Join('\u001e', CsvSpec.SodHeaders.OrderBy(f => f, StringComparer.Ordinal).Select(f =>
                    f + "\u001f" + (record.TryGetValue(f, out var v) ? v
                        : f == "RISK_TYPE" && record.TryGetValue("TYPE", out var lt) ? lt
                        : f == "RISK_TEXT" && record.TryGetValue("TEXT", out var ltx) ? ltx : ""))));
            }
            else
            {
                count++;
                if (RecordDiff.Key(source, record) is null) missing++;
            }
        }
        return (hasher.Finish(), sodDistinct?.Count ?? count, missing * 2);
    }

    /// <summary>csv_lifecycle.error_result: the category and safe message of a failed source (never the path or record values).</summary>
    internal static (string Category, string Message) Category(Exception error)
    {
        switch (error)
        {
            case SourceChangedException: return ("source_changed", "The CSV changed since validation. Validate the source again; previous data is retained.");
            case System.Net.Sockets.SocketException: return ("network_unavailable", "The network source name could not be resolved. Check enterprise DNS and connectivity; previous data is retained.");
            case SourcePolicyException { Failure: SourcePolicyFailure.NotAFile }: return ("not_a_file", error.Message);
            case SourcePolicyException { Failure: SourcePolicyFailure.InvalidPath or SourcePolicyFailure.UnsafePath }: return ("invalid_path", error.Message);
            case SourcePolicyException: return ("policy_prohibited", error.Message);
            case EmptySourceException: return ("empty", error.Message);
            case FileNotFoundException or DirectoryNotFoundException: return ("missing", "The configured CSV is missing. Reconnect the share or choose an existing file.");
            case UnauthorizedAccessException: return ("access_denied", "The CSV could not be read. Check file and network-share permissions.");
            case IOException io when (io.HResult & 0xffff) is 32 or 33:
                return ("source_in_use", "The CSV is currently in use by another process (for example, an export in progress). Wait for the export to finish and retry; previous data is retained.");
            case IOException io when (io.HResult & 0xffff) is 53 or 64 or 67 or 121 or 1231:
                return ("network_unavailable", "The network source is unavailable. Check connectivity, the share and the Windows Service identity; previous data is retained.");
            case System.Text.DecoderFallbackException: return ("encoding", "The CSV encoding is invalid. Review the source encoding and import format.");
            case CsvFormatException: return ("malformed_csv", "The CSV has malformed quoting or records. Correct the export and validate it again.");
            case DomainValidationException or ArgumentException or InvalidDataException:
                var text = error.Message.PyLower();
                if (text.Contains("no usable records")) return ("empty", "The CSV contains no usable records (empty or header only). Previous data is retained; use Clear source data to remove it intentionally.");
                if (text.Contains("changed while being read")) return ("source_changed", "The CSV changed during validation. Wait for the external export to finish, then retry.");
                if (text.Contains("row width") || text.Contains("malformed")) return ("malformed_csv", "CSV records do not match the expected structure. Review quoting, delimiters and row widths.");
                if (error.Message.StartsWith("A SoD record is missing required column value(s):", StringComparison.Ordinal)) return ("headers", error.Message);
                if (new[] { "header", "mapped", "column" }.Any(text.Contains)) return ("headers", "Required headers or column mappings are invalid. Review this source’s CSV import format.");
                if (text.Contains("utf") || text.Contains("encoding")) return ("encoding", "The CSV encoding is invalid. Review the source encoding and import format.");
                if (text.Contains("date") || text.Contains("validity")) return ("dates", "Assignment or account dates are invalid. Review date formats and reversed validity intervals.");
                return ("validation", "The CSV failed validation. Review identifiers, field lengths and import settings before retrying.");
            default: return ("read_failed", "The source could not be prepared. Check source access and retry.");
        }
    }
}

/// <summary>MIG-008, port of routers/refresh_schedule.py and the RefreshSchedule settings model: the schedule's status (definition, last outcome, next
/// runs) and the validation of an unsaved draft.</summary>
public static partial class V1RefreshSchedule
{
    [GeneratedRegex(@"^(local|UTC|[A-Za-z0-9_+\-]{1,32}(/[A-Za-z0-9_+\-]{1,32}){0,2})$")]
    private static partial Regex ZonePattern();

    public sealed record Schedule(bool Enabled, string Mode, string Time, string Cron, string Timezone)
    {
        public string Expression => Mode == "daily" ? CronSchedule.DailyCron(Time) : Cron.Trim();
        public JsonObject ToJson() => new() { ["enabled"] = Enabled, ["mode"] = Mode, ["time"] = Time, ["cron"] = Cron, ["timezone"] = Timezone };
    }

    /// <summary>The RefreshSchedule model (strict): its first error as v1's preview reports it ("field: message", or the message alone for the schedule
    /// itself and cron errors).</summary>
    public static (Schedule? Schedule, string? Error) Parse(JsonObject draft)
    {
        string? Field(string name, string message) => message.Contains("cron", StringComparison.OrdinalIgnoreCase) ? message : $"{name}: {message}";
        var enabled = false;
        if (draft["enabled"] is { } e)
        {
            // Pydantic's lax boolean: true/false, 0/1 and the usual words.
            var kind = e.GetValueKind();
            var word = kind == JsonValueKind.String ? e.GetValue<string>().PyLower() : kind == JsonValueKind.Number ? e.ToJsonString() : null;
            if (kind is JsonValueKind.True or JsonValueKind.False) enabled = e.GetValue<bool>();
            else if (word is "1" or "true" or "t" or "yes" or "y" or "on") enabled = true;
            else if (word is "0" or "false" or "f" or "no" or "n" or "off") enabled = false;
            else return (null, Field("enabled", word is null ? "Input should be a valid boolean" : "Input should be a valid boolean, unable to interpret input"));
        }
        string? Text(string name, string fallback, int max, out string? error)
        {
            error = null;
            if (draft[name] is not { } node) return fallback;
            if (node.GetValueKind() != JsonValueKind.String) { error = Field(name, "Input should be a valid string"); return null; }
            var value = node.GetValue<string>();
            if (V1Validation.Length(value) > max) { error = Field(name, $"String should have at most {max} characters"); return null; }
            return value;
        }
        var mode = Text("mode", "daily", int.MaxValue, out var problem);
        if (problem is not null) return (null, problem);
        if (mode is not ("daily" or "cron")) return (null, Field("mode", "Input should be 'daily' or 'cron'"));
        var time = Text("time", "06:00", 5, out problem);
        if (problem is not null) return (null, problem);
        var cron = Text("cron", "0 6 * * *", 100, out problem);
        if (problem is not null) return (null, problem);
        var zone = Text("timezone", "local", 64, out problem);
        if (problem is not null) return (null, problem);
        if (!ZonePattern().IsMatch(zone!)) return (null, Field("timezone", @"String should match pattern '^(local|UTC|[A-Za-z0-9_+\-]{1,32}(/[A-Za-z0-9_+\-]{1,32}){0,2})$'"));
        var extra = draft.Select(p => p.Key).FirstOrDefault(k => k is not ("enabled" or "mode" or "time" or "cron" or "timezone"));
        if (extra is not null) return (null, Field(extra, "Extra inputs are not permitted"));
        var schedule = new Schedule(enabled, mode!, time!, cron!, zone!);
        try { CronSchedule.Parse(schedule.Expression); }        // the model validator: a readable expression
        catch (ArgumentException error) { return (null, error.Message); }
        return (schedule, null);
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/refresh-schedule", async (V1Settings settings, HostSettings host, RefreshScheduleState state, TimeProvider clock, CancellationToken ct) =>
            Results.Content(Status(await settings.GetAsync(ct), host, state, clock.GetUtcNow(), clock.LocalTimeZone).ToJsonString(), "application/json"));

        api.MapPost("/refresh-schedule/preview", async (HttpContext http, TimeProvider clock, CancellationToken ct) =>
        {
            var (body, invalid) = await V1Validation.ReadBody(http, ct);
            if (invalid is not null) return invalid;
            var (schedule, error) = Parse(body!);
            JsonObject Invalid(string message) => new() { ["valid"] = false, ["expression"] = null, ["description"] = null, ["next_runs"] = new JsonArray(), ["error"] = message };
            if (schedule is null) return Results.Content(Invalid(error!).ToJsonString(), "application/json");
            try
            {
                var runs = CronSchedule.Check(schedule.Expression, schedule.Timezone, clock.GetUtcNow(), clock.LocalTimeZone);
                return Results.Content(new JsonObject
                {
                    ["valid"] = true, ["expression"] = schedule.Expression, ["description"] = CronSchedule.Describe(schedule.Expression, schedule.Timezone),
                    ["next_runs"] = new JsonArray([.. runs.Select(r => (JsonNode)Iso(r))]), ["error"] = null,
                }.ToJsonString(), "application/json");
            }
            catch (ArgumentException failure) { return Results.Content(Invalid(failure.Message).ToJsonString(), "application/json"); }
        });
    }

    internal static string Iso(DateTimeOffset value) => value.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'+00:00'", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>Scheduler.status: the saved definition, the last outcome, what the deployment needs, and the next runs (or why there are none).</summary>
    public static JsonObject Status(JsonObject settings, HostSettings host, RefreshScheduleState state, DateTimeOffset now, TimeZoneInfo? localZone = null)
    {
        var saved = settings["refresh_schedule"] as JsonObject ?? [];
        var (schedule, parseError) = Parse(saved.DeepClone().AsObject());
        var server = host.Mode == HostMode.Server;
        var info = new JsonObject
        {
            ["schedule"] = schedule?.ToJson() ?? saved.DeepClone(), ["state"] = state.Read(),
            ["runtime"] = new JsonObject { ["deployment_mode"] = server ? "server" : "desktop", ["requires_running_application"] = !server },
            ["expression"] = null, ["description"] = null, ["next_runs"] = new JsonArray(), ["error"] = parseError,
        };
        if (schedule is not null)
            try
            {
                info["expression"] = schedule.Expression;
                info["description"] = CronSchedule.Describe(schedule.Expression, schedule.Timezone);
                info["next_runs"] = new JsonArray([.. CronSchedule.Check(schedule.Expression, schedule.Timezone, now, localZone).Select(r => (JsonNode)Iso(r))]);
            }
            catch (ArgumentException error) { info["error"] = error.Message; }
        var runs = info["next_runs"]!.AsArray();
        info["next_run"] = schedule?.Enabled == true && runs.Count > 0 ? runs[0]!.DeepClone() : null;
        // An enabled schedule without an upcoming run is never reported as healthy.
        if (schedule?.Enabled == true && runs.Count == 0 && info["error"] is null) info["error"] = "The schedule has no upcoming run.";
        info["scheduler_active"] = host.WorkerEnabled;
        return info;
    }
}

/// <summary>The scheduler's last outcome (v1 refresh-schedule.json): attempt, success and failure times, status, message and consecutive failures.
/// A small file in the data directory, written atomically; an unreadable file reads as "never attempted".</summary>
public sealed class RefreshScheduleState(DatabaseOptions options)
{
    private static readonly string[] Fields = ["last_attempt", "last_success", "last_failure", "last_status", "last_message", "consecutive_failures"];
    private readonly Lock _gate = new();
    private string FilePath => Path.Combine(options.DataDirectory, "refresh-schedule.json");

    public JsonObject Read()
    {
        lock (_gate)
        {
            var empty = new JsonObject(Fields.Select(f => KeyValuePair.Create(f, (JsonNode?)null)));
            try
            {
                if (!File.Exists(FilePath)) return empty;
                if (JsonNode.Parse(File.ReadAllText(FilePath)) is not JsonObject data) return empty;
                // Earlier builds may have written regional time separators; repair them instead of discarding the whole state.
                var state = new JsonObject(Fields.Select(f => KeyValuePair.Create(f, IsoTimestamp.Repair(data[f]))));
                foreach (var key in new[] { "last_attempt", "last_success", "last_failure" })
                    if (state[key] is { } value && !DateTimeOffset.TryParse((string?)value, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out _)) return empty;
                if ((string?)state["last_status"] is not (null or "succeeded" or "partial" or "failed" or "skipped")) return empty;
                if (state["consecutive_failures"] is { } failures && failures.GetValueKind() != JsonValueKind.Number) return empty;
                return state;
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException or FormatException) { return empty; }
        }
    }

    public void Write(JsonObject state)
    {
        lock (_gate)
        {
            var temporary = FilePath + ".tmp";
            File.WriteAllText(temporary, new JsonObject(Fields.Select(f => KeyValuePair.Create(f, state[f]?.DeepClone()))).ToJsonString());
            File.Move(temporary, FilePath, overwrite: true);
        }
    }
}

/// <summary>MIG-008, port of scheduler.py: the scheduled refresh inside the server process (no browser needed). Evaluated every 20 seconds; a changed
/// definition starts from now; missed slots (application stopped or busy) are skipped, never replayed; a refresh that is still running is skipped; a
/// failed refresh keeps the previous data. A refresh is cancelled after 30 minutes (an unreachable share) and the schedule keeps running.</summary>
public sealed class RefreshScheduler(IServiceProvider services, RefreshScheduleState state, TimeProvider clock, ILogger<RefreshScheduler> logger) : BackgroundService
{
    public static readonly TimeSpan Tick = TimeSpan.FromSeconds(20);
    public TimeSpan Deadline { get; set; } = TimeSpan.FromMinutes(30);
    private DateTimeOffset _cursor = clock.GetUtcNow();
    private string? _signature;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await TickAsync(clock.GetUtcNow(), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception error) { logger.LogWarning("Scheduler evaluation failed ({Type}).", error.GetType().Name); }
            try { await Task.Delay(Tick, clock, stoppingToken); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Evaluates once: "idle", "skipped", "succeeded", "partial" or "failed".</summary>
    public async Task<string> TickAsync(DateTimeOffset now, CancellationToken ct)
    {
        var settings = await services.GetRequiredService<V1Settings>().GetAsync(ct);
        var saved = settings["refresh_schedule"] as JsonObject ?? [];
        var signature = saved.ToJsonString();
        if (signature != _signature) (_signature, _cursor) = (signature, now);   // a changed definition starts from now
        var (schedule, parseError) = V1RefreshSchedule.Parse(saved.DeepClone().AsObject());
        if (schedule is null && (bool?)saved["enabled"] == true) Unusable(signature, parseError ?? "invalid schedule");
        if (schedule is null || !schedule.Enabled) { _cursor = now; return "idle"; }
        List<DateTimeOffset> due;
        try { due = CronSchedule.NextRuns(schedule.Expression, schedule.Timezone, _cursor, 1, clock.LocalTimeZone); }
        catch (ArgumentException error) { Unusable(signature, error.Message); _cursor = now; return "idle"; }
        _cursor = now;   // slots missed while stopped or busy are skipped, never replayed in a burst
        if (due.Count == 0 || due[0] > now) return "idle";
        return await RunAsync(now, ct);
    }

    private async Task<string> RunAsync(DateTimeOffset now, CancellationToken ct)
    {
        var current = state.Read();
        current["last_attempt"] = V1RefreshSchedule.Iso(now);
        string outcome, message;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(Deadline);
        try
        {
            var (report, busy) = await V1Refresh.RunAsync(services, "scheduled-refresh", deadline.Token);
            if (busy)
            {
                current["last_status"] = "skipped"; current["last_message"] = "Skipped: another load or refresh was already running.";
                Save(current);
                return "skipped";
            }
            var status = (string)report!["status"]!;
            outcome = status is "changed" or "unchanged" ? "succeeded" : status == "partial" ? "partial" : "failed";
            message = outcome switch
            {
                "succeeded" => "Refresh completed.", "partial" => "Some sources failed; their previous validated data was kept.",
                _ => "The refresh failed; previous validated data was kept.",
            };
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            var minutes = Math.Max(1, (int)Math.Round(Deadline.TotalMinutes));
            (outcome, message) = ("failed", $"The refresh did not finish within {minutes} minutes and was cancelled (a source may be unreachable); previous validated data was kept.");
            logger.LogWarning("Scheduled refresh exceeded its deadline and was cancelled; previous data retained.");
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            (outcome, message) = ("failed", "The refresh could not run; previous validated data was kept.");
            logger.LogWarning("Scheduled refresh failed ({Type}); previous data retained.", error.GetType().Name);
        }
        var stamp = V1RefreshSchedule.Iso(now);
        if (outcome == "failed") { current["last_failure"] = stamp; current["consecutive_failures"] = ((int?)current["consecutive_failures"] ?? 0) + 1; }
        else
        {
            current["last_success"] = stamp; current["consecutive_failures"] = 0;
            if (outcome == "partial") current["last_failure"] = stamp;
        }
        current["last_status"] = outcome; current["last_message"] = message;
        Save(current);
        logger.LogInformation("Scheduled refresh finished (status={Status}).", outcome);
        return outcome;
    }

    private string? _reported;
    /// <summary>An enabled schedule that cannot be evaluated never runs; say so once per definition instead of idling silently (the status API
    /// reports the same reason as `error`).</summary>
    private void Unusable(string signature, string reason)
    {
        if (_reported == signature) return;
        _reported = signature;
        logger.LogWarning("Scheduled refresh is enabled but cannot be scheduled: {Reason}. No scheduled refresh will run until the schedule is corrected.", reason);
    }

    private void Save(JsonObject current)
    {
        try { state.Write(current); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { logger.LogWarning("Scheduled refresh status could not be saved; the schedule keeps running."); }
    }
}

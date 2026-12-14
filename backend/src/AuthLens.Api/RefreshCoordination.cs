using System.Text.Json.Nodes;
using AuthLens.Persistence;

namespace AuthLens.Api;

/// <summary>WP-B/C/D/E: Configuration and deterministic test seams for coordinated SAP refresh, pre-read stability checks, bounded transient retries,
/// and cross-source timestamp-skew diagnostics.</summary>
public sealed class RefreshCoordinationOptions
{
    /// <summary>Observation window used to confirm dynamic source file length and last-write timestamp remain stable before staging.</summary>
    public TimeSpan StabilityInterval { get; set; } = TimeSpan.FromMilliseconds(500);

    /// <summary>Maximum attempts (initial + retries) for transient source failures (source_in_use, source_changed, network_unavailable, missing).</summary>
    public int MaxTransientAttempts { get; set; } = 3;

    /// <summary>Delay between bounded retry attempts for transient source failures.</summary>
    public TimeSpan RetryDelay { get; set; } = TimeSpan.FromSeconds(1);

    /// <summary>Maximum total elapsed time spent retrying transient source failures within one refresh.</summary>
    public TimeSpan MaxRetryDuration { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>Non-blocking warning threshold for last-write timestamp spread across dynamic SAP sources in one coordinated refresh.</summary>
    public TimeSpan SkewWarningTolerance { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>Optional blocking threshold for dynamic SAP timestamp skew. Null by default (warning-only unless explicitly configured).</summary>
    public TimeSpan? SkewBlockTolerance { get; set; }

    /// <summary>Internal test seam invoked inside the atomic activation transaction before SQLite commit (for CR-18/CR-19 rollback/crash tests).</summary>
    internal Func<AuthLensDb, CancellationToken, Task>? BeforeAtomicCommit { get; set; }

    /// <summary>Internal test seam invoked between pre-read stability observation checks (for CR-05 stability-mutation tests).</summary>
    internal Action<string, int>? OnStabilityCheck { get; set; }

    /// <summary>Internal test seam invoked immediately before protected copy of a source (for CR-06 staging-mutation tests).</summary>
    internal Action<string, int>? OnBeforeStageCopy { get; set; }
}

/// <summary>WP-B/E helpers: transient-failure classification, pre-read file stability observation, and cross-source timestamp-skew evaluation.</summary>
internal static class RefreshCoordination
{
    internal static readonly HashSet<string> TransientCategories = new(StringComparer.Ordinal)
    {
        "source_in_use",
        "source_changed",
        "network_unavailable",
        "missing",
    };

    internal static bool IsTransient(string category) => TransientCategories.Contains(category);

    internal static (long Length, long LastWriteTicks)? TrySignature(string path)
    {
        try
        {
            var info = new FileInfo(path);
            return info.Exists ? (info.Length, info.LastWriteTimeUtc.Ticks) : null;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    internal static string? IsoUtc(DateTime? utc) => utc is { } value
        ? DateTime.SpecifyKind(value, DateTimeKind.Utc).ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'+00:00'", System.Globalization.CultureInfo.InvariantCulture)
        : null;

    /// <summary>Observes all dynamic file signatures across one shared stability window so a 5-file SAP batch incurs only one stability wait rather than five.</summary>
    internal static async Task<Dictionary<string, ((long Length, long LastWriteTicks)? Signature, bool Unstable)>> ObserveStabilityBatchAsync(
        IReadOnlyDictionary<string, string> resolvedPaths,
        RefreshCoordinationOptions options,
        int attempt,
        CancellationToken ct)
    {
        var first = new Dictionary<string, (long Length, long LastWriteTicks)?>(StringComparer.Ordinal);
        var anyExisting = false;
        foreach (var (source, path) in resolvedPaths)
        {
            var sig = TrySignature(path);
            first[source] = sig;
            if (sig is not null) anyExisting = true;
        }

        if (anyExisting)
        {
            foreach (var source in resolvedPaths.Keys) options.OnStabilityCheck?.Invoke(source, attempt);
            if (options.StabilityInterval > TimeSpan.Zero)
                await Task.Delay(options.StabilityInterval, ct);
        }

        var result = new Dictionary<string, ((long Length, long LastWriteTicks)? Signature, bool Unstable)>(StringComparer.Ordinal);
        foreach (var (source, path) in resolvedPaths)
        {
            var before = first[source];
            var after = TrySignature(path);
            var unstable = before is not null && after is not null && before != after;
            result[source] = (after, unstable);
        }
        return result;
    }

    /// <summary>Evaluates last-write timestamp spread across dynamic SAP sources (excluding Static sources intentionally retaining older snapshots).</summary>
    internal static (double? SkewSeconds, string SkewStatus, string? Message) EvaluateTimestampSkew(
        IReadOnlyDictionary<string, DateTime> dynamicSapTimestamps,
        RefreshCoordinationOptions options)
    {
        if (dynamicSapTimestamps.Count < 2)
            return (null, "unavailable", null);

        var min = dynamicSapTimestamps.Values.Min();
        var max = dynamicSapTimestamps.Values.Max();
        var skew = Math.Round((max - min).TotalSeconds, 1);

        if (options.SkewBlockTolerance is { } block && skew > block.TotalSeconds)
            return (skew, "blocked", $"Dynamic SAP source timestamps differ by {FormatDuration(skew)}, exceeding the configured blocking tolerance ({FormatDuration(block.TotalSeconds)}). Coordinated activation was held; previous validated data is retained.");

        if (skew > options.SkewWarningTolerance.TotalSeconds)
            return (skew, "warning", $"Dynamic SAP source timestamps differ by {FormatDuration(skew)} (warning tolerance: {FormatDuration(options.SkewWarningTolerance.TotalSeconds)}). Verify that all SAP export jobs completed from the same extraction cycle.");

        return (skew, "ok", null);
    }

    internal static string FormatDuration(double seconds)
    {
        if (seconds < 60) return $"{Math.Round(seconds):0}s";
        if (seconds < 3600) return $"{Math.Round(seconds / 60.0, 1):0.#}m";
        return $"{Math.Round(seconds / 3600.0, 1):0.#}h";
    }

    /// <summary>Marks data_lifecycle.coordinated_sap when an individual SAP source is manually selected, uploaded, or cleared outside coordinated refresh.</summary>
    internal static void RecordIndividualSapChange(JsonObject lifecycle, string source, string stamp, string action)
    {
        var coord = lifecycle["coordinated_sap"] as JsonObject ?? new JsonObject();
        coord["status"] = "unverified_individual_change";
        coord["generation_consistency"] = "unknown";
        coord["last_individual_change_at"] = stamp;
        coord["last_individual_source"] = source;
        coord["last_individual_action"] = action;
        coord["message"] = $"Source '{source}' was modified individually ({action}). Run a coordinated SAP refresh to verify cross-source consistency across all dynamic SAP extracts.";
        lifecycle["coordinated_sap"] = coord;
    }
}

using System.Globalization;
using System.Text.RegularExpressions;

namespace AuthLens.Domain.Roles;

public sealed class DomainValidationException(string message) : Exception(message);

/// <summary>Port of user_access.sap_date / interval_status. Today is always passed explicitly so results are reproducible.</summary>
public static partial class SapDates
{
    [GeneratedRegex(@"^\d{8}$")] private static partial Regex Compact();
    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}$")] private static partial Regex Iso();

    private static readonly DateOnly MinSupportedDate = new(1900, 1, 1);

    public static DateOnly? Parse(string? value)
    {
        if (string.IsNullOrEmpty(value) || value is "00000000" or "0000-00-00") return null;
        if (Compact().IsMatch(value) && DateOnly.TryParseExact(value, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var a))
            return a < MinSupportedDate ? null : a;
        if (Iso().IsMatch(value) && DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var b))
            return b < MinSupportedDate ? null : b;
        throw new DomainValidationException("Invalid SAP date. Use YYYY-MM-DD or YYYYMMDD; no data was applied.");
    }

    public static string? Iso8601(DateOnly? value) => value?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>
    /// v2.1.0 assignment/account validity semantics (SAP CSV extracts section 3.2):
    /// Active when ROLE_VALID_FROM &lt;= today &lt;= ROLE_VALID_TO; empty start counts as open start and empty end counts as open end.
    /// </summary>
    public static string IntervalStatus(DateOnly? start, DateOnly? end, DateOnly today)
    {
        if (end is { } e && e < today) return "expired";
        if (start is { } s && s > today) return "future";
        return "active";
    }

    public static string IntervalStatus(string? start, string? end, DateOnly today) => IntervalStatus(Parse(start), Parse(end), today);
}

/// <summary>RC-BUG-12: single source of truth for inclusive SAP assignment validity-date and Valid-to expiration filtering.
/// Validity end dates are inclusive (valid_to == today is active, valid_to &lt; today is expired, 9999-12-31 is open-ended maximum SAP date,
/// null/00000000 is missing/unknown). Upcoming expiration presets (7/30/90 days) include assignments expiring today through today+N and
/// exclude already-expired, missing-end, and open-ended assignments.</summary>
public sealed record AssignmentDateFilter(
    DateOnly? FromMin = null,
    DateOnly? FromMax = null,
    DateOnly? ToMin = null,
    DateOnly? ToMax = null,
    string OpenEnded = "",
    bool IncludeMissingEnd = true,
    string ValidToPreset = "")
{
    public static readonly string[] SupportedPresets = ["", "all", "expired", "expiring_7", "expiring_30", "expiring_90", "custom"];

    public bool HasFilter => FromMin is not null || FromMax is not null || ToMin is not null || ToMax is not null
        || OpenEnded.Length > 0 || !IncludeMissingEnd || ValidToPreset is not ("" or "all");

    /// <summary>True when this filter explicitly targets expired assignments (expired preset or custom end range overlapping dates before today).</summary>
    public bool IncludesExpired(DateOnly today) => ValidToPreset == "expired"
        || (ToMin is { } min && min < today)
        || (ToMax is { } max && max < today);

    public bool Matches(string? validFrom, string? validTo, DateOnly today)
    {
        var from = SapDates.Parse(validFrom);
        if ((FromMin is not null || FromMax is not null) && (from is null || from < FromMin || from > FromMax)) return false;
        var to = SapDates.Parse(validTo);
        switch (ValidToPreset)
        {
            case "expired":
                if (to is null || to >= today) return false;
                break;
            case "expiring_7":
                if (to is null || to < today || to > today.AddDays(7)) return false;
                break;
            case "expiring_30":
                if (to is null || to < today || to > today.AddDays(30)) return false;
                break;
            case "expiring_90":
                if (to is null || to < today || to > today.AddDays(90)) return false;
                break;
            default:
                if (to is null) { if (!IncludeMissingEnd) return false; }
                else if ((ToMin is not null || ToMax is not null) && (to < ToMin || to > ToMax)) return false;
                break;
        }
        if (OpenEnded == "only" && validTo != "9999-12-31") return false;
        if (OpenEnded == "exclude" && validTo == "9999-12-31") return false;
        return true;
    }
}

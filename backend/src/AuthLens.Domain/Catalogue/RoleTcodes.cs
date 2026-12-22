using AuthLens.Domain.Csv;
using AuthLens.Domain.Roles;

namespace AuthLens.Domain.Catalogue;

/// <summary>One row of sap_role_tcode.csv (Q05): effective role to transaction code mapping.</summary>
public sealed record RoleTcodeEntry(string EffectiveRole, string Tcode, string? Ttext);

/// <summary>Authoritative index built from sap_role_tcode.csv. Enforces unique EFFECTIVE_ROLE + TCODE and normalizes literal NULL TTEXT.</summary>
public sealed class RoleTcodeCatalog
{
    public static readonly RoleTcodeCatalog Empty = new();

    public Dictionary<string, List<RoleTcodeEntry>> ByNormalizedEffectiveRole { get; } = new(StringComparer.Ordinal);
    public int UniquePairs { get; private set; }
    public int UniqueTransactions { get; private set; }
    public int MissingTtextCount { get; private set; }
    public List<string> Warnings { get; } = [];
    public bool Loaded => UniquePairs > 0;

    public static RoleTcodeCatalog Build(IEnumerable<IReadOnlyDictionary<string, string>> records)
    {
        var catalog = new RoleTcodeCatalog();
        var seenPairs = new Dictionary<(string Effective, string Code), string?>(EqualityComparer<(string, string)>.Default);
        var uniqueCodes = new HashSet<string>(StringComparer.Ordinal);
        var missingText = 0;

        foreach (var row in records)
        {
            var effectiveRole = row.GetValueOrDefault("EFFECTIVE_ROLE", "").Trim();
            var tcode = row.GetValueOrDefault("TCODE", "").Trim();
            if (effectiveRole.Length == 0 || tcode.Length == 0)
                throw new DomainValidationException("Every sap_role_tcode.csv record requires EFFECTIVE_ROLE and TCODE; no data was applied.");
            var text = CsvImport.NormalizeTtext(row.GetValueOrDefault("TTEXT", ""));
            var ttext = text.Length > 0 ? text : null;

            var normalizedEffective = RoleNames.Normalize(effectiveRole);
            var pairKey = (normalizedEffective, tcode.PyUpper());
            if (seenPairs.TryGetValue(pairKey, out var existingText))
            {
                if (!string.Equals(existingText, ttext, StringComparison.Ordinal))
                    throw new DomainValidationException($"Duplicate conflicting EFFECTIVE_ROLE + TCODE pair ({effectiveRole}, {tcode}) in sap_role_tcode.csv.");
                continue;
            }
            seenPairs[pairKey] = ttext;
            if (ttext is null) missingText++;
            uniqueCodes.Add(tcode);
            if (!catalog.ByNormalizedEffectiveRole.TryGetValue(normalizedEffective, out var list))
                catalog.ByNormalizedEffectiveRole[normalizedEffective] = list = [];
            list.Add(new RoleTcodeEntry(effectiveRole, tcode, ttext));
        }

        catalog.UniquePairs = seenPairs.Count;
        catalog.UniqueTransactions = uniqueCodes.Count;
        catalog.MissingTtextCount = missingText;
        if (missingText > 0)
            catalog.Warnings.Add($"{missingText} role transaction mappings have no TTEXT description.");
        return catalog;
    }

    public IReadOnlyList<RoleTcodeEntry> ForEffectiveRole(string? effectiveRole)
    {
        if (string.IsNullOrWhiteSpace(effectiveRole)) return [];
        return ByNormalizedEffectiveRole.GetValueOrDefault(RoleNames.Normalize(effectiveRole)) ?? [];
    }
}

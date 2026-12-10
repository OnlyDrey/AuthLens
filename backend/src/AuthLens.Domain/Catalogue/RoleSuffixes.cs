using AuthLens.Domain.Roles;

namespace AuthLens.Domain.Catalogue;

/// <summary>One row of sap_role_suffix.csv (Q04): full role name (composite or single) mapped to base, suffix, parent and description.</summary>
public sealed record RoleSuffixEntry(
    string RolePrefix,
    string FunctionKey,
    string RoleBase,
    string RoleSuffix,
    string RoleName,
    string ParentRole,
    string RoleText);

/// <summary>Authoritative index built from sap_role_suffix.csv. Enforces unique ROLE_NAME and supplies suffix/base lookups.</summary>
public sealed class RoleSuffixCatalog
{
    public static readonly RoleSuffixCatalog Empty = new();

    public List<RoleSuffixEntry> Entries { get; } = [];
    public Dictionary<string, RoleSuffixEntry> ByNormalizedName { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, List<RoleSuffixEntry>> ByNormalizedBase { get; } = new(StringComparer.Ordinal);
    /// <summary>Non-empty organizational suffix (normalized) to count of distinct role bases using it.</summary>
    public Dictionary<string, int> SuffixStems { get; } = new(StringComparer.Ordinal);
    public List<string> Warnings { get; } = [];
    public bool Loaded => Entries.Count > 0;

    public static RoleSuffixCatalog Build(IEnumerable<IReadOnlyDictionary<string, string>> records)
    {
        var catalog = new RoleSuffixCatalog();
        var stemsBySuffix = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        foreach (var row in records)
        {
            var roleName = row.GetValueOrDefault("ROLE_NAME", "").Trim();
            if (roleName.Length == 0) throw new DomainValidationException("A Role Suffixes record is missing ROLE_NAME; no data was applied.");
            var normalizedName = RoleNames.Normalize(roleName);
            var (fallbackBase, fallbackSuffix) = RoleNames.SplitSuffix(roleName);
            var roleBase = row.GetValueOrDefault("ROLE_BASE", "").Trim();
            if (roleBase.Length == 0) roleBase = fallbackBase;
            var roleSuffix = row.GetValueOrDefault("ROLE_SUFFIX", "").Trim();
            if (roleSuffix.Length == 0 && string.Equals(roleBase, fallbackBase, StringComparison.Ordinal)) roleSuffix = fallbackSuffix;
            var rolePrefix = row.GetValueOrDefault("ROLE_PREFIX", "").Trim();
            if (rolePrefix.Length == 0) rolePrefix = RoleNames.Prefix(roleName);
            var functionKey = row.GetValueOrDefault("FUNCTION_KEY", "").Trim();
            var parentRole = row.GetValueOrDefault("PARENT_ROLE", "").Trim();
            var roleText = row.GetValueOrDefault("ROLE_TEXT", "").Trim();

            var entry = new RoleSuffixEntry(rolePrefix, functionKey, roleBase, roleSuffix, roleName, parentRole, roleText);
            if (catalog.ByNormalizedName.TryGetValue(normalizedName, out var existing))
            {
                if (existing != entry)
                    throw new DomainValidationException($"Duplicate conflicting ROLE_NAME '{roleName}' in sap_role_suffix.csv; ROLE_NAME must be unique.");
                continue;
            }
            catalog.ByNormalizedName[normalizedName] = entry;
            catalog.Entries.Add(entry);
            var normalizedBase = RoleNames.Normalize(roleBase);
            if (!catalog.ByNormalizedBase.TryGetValue(normalizedBase, out var group)) catalog.ByNormalizedBase[normalizedBase] = group = [];
            group.Add(entry);
            var normalizedSuffix = RoleNames.Normalize(roleSuffix);
            if (normalizedSuffix.Length > 0)
            {
                if (!stemsBySuffix.TryGetValue(normalizedSuffix, out var set)) stemsBySuffix[normalizedSuffix] = set = new HashSet<string>(StringComparer.Ordinal);
                set.Add(normalizedBase);
            }
        }
        foreach (var (suffix, bases) in stemsBySuffix) catalog.SuffixStems[suffix] = bases.Count;
        return catalog;
    }

    public RoleSuffixEntry? Find(string? roleName)
    {
        if (string.IsNullOrWhiteSpace(roleName)) return null;
        return ByNormalizedName.GetValueOrDefault(RoleNames.Normalize(roleName));
    }
}

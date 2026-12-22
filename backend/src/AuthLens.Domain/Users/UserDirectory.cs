using AuthLens.Domain.Catalogue;
using AuthLens.Domain.Roles;

namespace AuthLens.Domain.Users;

public sealed record Account(string? ValidFrom, string? ValidTo, bool? Locked, string UserType, string UserGroup, string UserLockRaw = "");

public sealed class Assignment
{
    public int Id { get; init; }
    public required string Username { get; init; }
    public required string UserKey { get; init; }
    public required string RoleName { get; init; }
    public required string UserGroup { get; init; }
    public required string Scope { get; init; }
    public string? ValidFrom { get; init; }
    public string? ValidTo { get; init; }
    public string? UserValidFrom { get; init; }
    public string? UserValidTo { get; init; }
    public bool? UserLocked { get; init; }
    public string UserLockRaw { get; init; } = "";
    public string ColFlag { get; init; } = "";
    public string AssignmentOrigin => ColFlag == "X" ? "inherited" : "direct";
    public required string UserType { get; init; }
    public required string MatchStatus { get; init; }
    public required IReadOnlyList<string> CatalogueRoles { get; init; }
    public required IReadOnlyList<string> Tcodes { get; init; }
    public ReleaseRole? Release { get; init; }
    public string RoleBase { get; init; } = "";
    public string RoleSuffix { get; init; } = "";
    public string RolePrefix { get; init; } = "";
    public bool SuffixFound { get; init; }
    public string? EffectiveRole { get; init; }
    public string? SuffixRoleText { get; init; }
    public bool Resolved => MatchStatus is "exact" or "wildcard";
}

public sealed class SapUser
{
    public required string Username { get; init; }
    public List<(string First, string Last)> Names { get; set; } = [];
    public List<string> Emails { get; set; } = [];
    public List<string> Groups { get; set; } = [];
    public List<Account> Accounts { get; set; } = [];
    public List<Assignment> Assignments { get; } = [];
}

public sealed class UserDirectory
{
    public Dictionary<string, SapUser> Users { get; } = new(StringComparer.Ordinal);
    public List<string> UserOrder { get; } = [];
    public List<Assignment> Assignments { get; } = [];
    public Dictionary<string, List<Assignment>> RoleIndex { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, List<string>> TcodeIndex { get; } = new(StringComparer.Ordinal);
    public int GroupCount { get; set; }
    public int InvalidCataloguePatterns { get; set; }
    public bool SuffixCatalogLoaded { get; set; }
    public int RelevantAssignments => Assignments.Count(a => a.Scope != "other");
    public int DirectoryOnlyUsers => Users.Values.Count(u => u.Assignments.Count == 0);
    public int MissingSuffixAssignments => Assignments.Count(a => !a.SuffixFound);
}

/// <summary>Builds SAP user directory and resolves assigned roles via sap_role_suffix.csv, sap_role_catalog.csv and sap_role_tcode.csv.</summary>
public static class UserDirectoryBuilder
{
    public const int MaxUsers = 100_000;

    private sealed record ResolvedRole(
        RoleMatch Match,
        List<string> Codes,
        string RoleBase,
        string RoleSuffix,
        string RolePrefix,
        bool SuffixFound,
        string? EffectiveRole,
        string? SuffixRoleText);

    public static UserDirectory Build(IEnumerable<IReadOnlyDictionary<string, string>> records, RoleCatalogue catalogue) =>
        Build(records, catalogue, null, null);

    public static UserDirectory Build(
        IEnumerable<IReadOnlyDictionary<string, string>> records,
        RoleCatalogue catalogue,
        RoleSuffixCatalog? suffixes,
        RoleTcodeCatalog? tcodes)
    {
        var state = new UserDirectory { SuffixCatalogLoaded = suffixes is { Loaded: true } };
        var matcher = new RoleMatcher(catalogue.Ordered.Select(r => r.AgrName));
        var catalogueByBase = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        foreach (var role in catalogue.Ordered)
        {
            var baseKey = RoleNames.Normalize(role.AgrName);
            if (!catalogueByBase.TryGetValue(baseKey, out var list)) catalogueByBase[baseKey] = list = [];
            list.Add(role.AgrName);
        }
        var matched = new Dictionary<string, ResolvedRole>(StringComparer.Ordinal);
        var unique = new HashSet<string>(StringComparer.Ordinal);
        var names = new Dictionary<string, HashSet<(string, string)>>();
        var emails = new Dictionary<string, HashSet<string>>();
        var groups = new Dictionary<string, HashSet<string>>();
        var accounts = new Dictionary<string, HashSet<Account>>();
        foreach (var row in records)
        {
            var key = RoleNames.NormalizeUsername(row["USERNAME"]);
            if (!state.Users.TryGetValue(key, out var user))
            {
                if (state.Users.Count >= MaxUsers) throw new DomainValidationException("User CSV exceeds the 100,000-user safety limit; no data was applied.");
                state.Users[key] = user = new SapUser { Username = row["USERNAME"] };
                state.UserOrder.Add(key);
                names[key] = []; emails[key] = new(StringComparer.Ordinal); groups[key] = new(StringComparer.Ordinal); accounts[key] = [];
            }
            names[key].Add((row.GetValueOrDefault("FIRST_NAME", ""), row.GetValueOrDefault("LAST_NAME", "")));
            var email = row.GetValueOrDefault("EMAIL", "");
            if (email.Length > 0) emails[key].Add(email);
            var userGroup = row.GetValueOrDefault("USER_GROUP", "");
            groups[key].Add(userGroup);
            var start = SapDates.Parse(row.GetValueOrDefault("USER_VALID_FROM", ""));
            var end = SapDates.Parse(row.GetValueOrDefault("USER_VALID_TO", ""));
            var roleStart = SapDates.Parse(row.GetValueOrDefault("ROLE_VALID_FROM", ""));
            var roleEnd = SapDates.Parse(row.GetValueOrDefault("ROLE_VALID_TO", ""));
            if ((start is { } s && end is { } e && s > e) || (roleStart is { } rs && roleEnd is { } re && rs > re))
                throw new DomainValidationException("A validity interval ends before it starts; no data was applied.");
            var lockText = row.GetValueOrDefault("USER_LOCKED", "").Trim().PyUpper();
            bool? locked = lockText.Length == 0 ? null
                : lockText is "0" or "FALSE" or "NO" or "N" or "UNLOCKED" ? false
                : lockText is "X" or "TRUE" or "YES" or "Y" or "LOCKED" || (lockText.All(char.IsAsciiDigit) && lockText.Any(c => c != '0')) ? true : null;
            var userLockRaw = row.GetValueOrDefault("USER_LOCK_RAW", "").Trim();
            var colFlag = row.GetValueOrDefault("COL_FLAG", "").Trim().PyUpper();
            var userType = row.GetValueOrDefault("USER_TYPE", "");
            accounts[key].Add(new Account(SapDates.Iso8601(start), SapDates.Iso8601(end), locked, userType, userGroup, userLockRaw));
            var role = row.GetValueOrDefault("ROLE_NAME", "");
            if (role.Length == 0) continue; // supported directory-only record
            var identity = string.Join('\u001f', key, role, userGroup, start, end, roleStart, roleEnd, locked, userType, colFlag);
            if (!unique.Add(identity)) continue;
            if (role.Contains('*')) throw new DomainValidationException("User exports require exact assigned role names, not catalogue wildcard patterns.");
            var normalized = RoleNames.Normalize(role);
            if (!matched.TryGetValue(normalized, out var hit))
            {
                hit = Resolve(role, catalogue, catalogueByBase, matcher, suffixes, tcodes);
                matched[normalized] = hit;
            }
            var scope = RoleNames.Scope(role);
            var entry = new Assignment
            {
                Id = state.Assignments.Count, Username = user.Username, UserKey = key, RoleName = role, UserGroup = userGroup, Scope = scope,
                ValidFrom = SapDates.Iso8601(roleStart), ValidTo = SapDates.Iso8601(roleEnd), UserValidFrom = SapDates.Iso8601(start), UserValidTo = SapDates.Iso8601(end),
                UserLocked = locked, UserLockRaw = userLockRaw, ColFlag = colFlag, UserType = userType,
                MatchStatus = hit.Match.Status, CatalogueRoles = hit.Match.Candidates, Tcodes = hit.Codes,
                Release = scope == "release" ? RoleNames.ParseRelease(role) : null,
                RoleBase = hit.RoleBase, RoleSuffix = hit.RoleSuffix, RolePrefix = hit.RolePrefix,
                SuffixFound = hit.SuffixFound, EffectiveRole = hit.EffectiveRole, SuffixRoleText = hit.SuffixRoleText,
            };
            state.Assignments.Add(entry);
            user.Assignments.Add(entry);
            if (hit.Match.Resolved)
            {
                if (hit.Match.Candidates.Count > 0)
                {
                    foreach (var name in hit.Match.Candidates)
                    {
                        if (!state.RoleIndex.TryGetValue(name, out var list)) state.RoleIndex[name] = list = [];
                        list.Add(entry);
                    }
                }
                else if (hit.Codes.Count > 0)
                {
                    if (!state.RoleIndex.TryGetValue(role, out var list)) state.RoleIndex[role] = list = [];
                    list.Add(entry);
                }
            }
        }
        foreach (var (name, list) in state.RoleIndex)
        {
            var codes = catalogue.Roles.TryGetValue(name, out var catalogRole)
                ? catalogRole.SingleRoles.SelectMany(s => s.Tcodes).Select(t => t.Code.PyUpper()).Distinct()
                : list.SelectMany(a => a.Tcodes).Select(t => t.PyUpper()).Distinct();
            foreach (var code in codes)
            {
                if (!state.TcodeIndex.TryGetValue(code, out var holders)) state.TcodeIndex[code] = holders = [];
                holders.Add(name);
            }
        }
        foreach (var key in state.UserOrder)
        {
            var user = state.Users[key];
            user.Names = names[key].OrderBy(n => n.Item1, StringComparer.Ordinal).ThenBy(n => n.Item2, StringComparer.Ordinal).ToList();
            user.Emails = emails[key].Order(StringComparer.Ordinal).ToList();
            user.Groups = groups[key].Order(StringComparer.Ordinal).ToList();
            user.Accounts = accounts[key].OrderBy(PyRepr, StringComparer.Ordinal).ToList();
        }
        state.GroupCount = state.Users.Values.SelectMany(u => u.Groups).Where(g => g.Length > 0).Distinct().Count();
        state.InvalidCataloguePatterns = matcher.InvalidPatterns.Count;
        return state;
    }

    private static ResolvedRole Resolve(
        string role,
        RoleCatalogue catalogue,
        Dictionary<string, List<string>> catalogueByBase,
        RoleMatcher matcher,
        RoleSuffixCatalog? suffixes,
        RoleTcodeCatalog? tcodes)
    {
        static List<string> CatalogueTcodes(RoleCatalogue cat, IReadOnlyList<string> candidates) =>
            candidates.SelectMany(n => cat.Roles[n].SingleRoles).SelectMany(s => s.Tcodes).Select(t => t.Code).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList();

        var suffixEntry = suffixes?.Find(role);
        if (suffixEntry is not null)
        {
            var baseKey = RoleNames.Normalize(suffixEntry.RoleBase);
            if (catalogueByBase.TryGetValue(baseKey, out var baseCandidates))
            {
                var status = baseCandidates.Count == 1 ? "exact" : "ambiguous";
                var ordered = baseCandidates.Order(StringComparer.Ordinal).ToList();
                var codes = status == "exact" ? CatalogueTcodes(catalogue, ordered) : [];
                return new ResolvedRole(new RoleMatch(status, ordered), codes, suffixEntry.RoleBase, suffixEntry.RoleSuffix, suffixEntry.RolePrefix,
                    SuffixFound: true, EffectiveRole: null, SuffixRoleText: suffixEntry.RoleText.Length > 0 ? suffixEntry.RoleText : null);
            }
            // Non-composite roles (e.g. ZO or single roles): sap_role_suffix.PARENT_ROLE -> sap_role_tcode.EFFECTIVE_ROLE (use ROLE_NAME if PARENT_ROLE is empty).
            var effective = suffixEntry.ParentRole.Length > 0 ? suffixEntry.ParentRole : suffixEntry.RoleName;
            var direct = tcodes?.ForEffectiveRole(effective) ?? [];
            if (direct.Count > 0)
            {
                var codes = direct.Select(t => t.Tcode).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList();
                return new ResolvedRole(new RoleMatch("exact", []), codes, suffixEntry.RoleBase, suffixEntry.RoleSuffix, suffixEntry.RolePrefix,
                    SuffixFound: true, EffectiveRole: effective, SuffixRoleText: suffixEntry.RoleText.Length > 0 ? suffixEntry.RoleText : null);
            }
            var fallback = matcher.Match(role);
            var fallbackCodes = fallback.Resolved ? CatalogueTcodes(catalogue, fallback.Candidates) : [];
            return new ResolvedRole(fallback, fallbackCodes, suffixEntry.RoleBase, suffixEntry.RoleSuffix, suffixEntry.RolePrefix,
                SuffixFound: true, EffectiveRole: effective, SuffixRoleText: suffixEntry.RoleText.Length > 0 ? suffixEntry.RoleText : null);
        }

        var (derivedBase, derivedSuffix) = RoleNames.SplitSuffix(role);
        var derivedPrefix = RoleNames.Prefix(role);
        var match = matcher.Match(role);
        if (!match.Resolved && derivedBase.Length > 0 && catalogueByBase.TryGetValue(RoleNames.Normalize(derivedBase), out var derivedCandidates))
            match = new RoleMatch(derivedCandidates.Count == 1 ? "exact" : "ambiguous", derivedCandidates.Order(StringComparer.Ordinal).ToList());
        if (match.Resolved)
            return new ResolvedRole(match, CatalogueTcodes(catalogue, match.Candidates), derivedBase, derivedSuffix, derivedPrefix,
                SuffixFound: false, EffectiveRole: null, SuffixRoleText: null);

        if (tcodes is { Loaded: true })
        {
            var direct = tcodes.ForEffectiveRole(role);
            if (direct.Count > 0)
                return new ResolvedRole(new RoleMatch("exact", []),
                    direct.Select(t => t.Tcode).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList(),
                    derivedBase, derivedSuffix, derivedPrefix, SuffixFound: false, EffectiveRole: role, SuffixRoleText: null);
        }
        return new ResolvedRole(match, [], derivedBase, derivedSuffix, derivedPrefix, SuffixFound: false, EffectiveRole: null, SuffixRoleText: null);
    }

    /// <summary>The order Python gives `sorted(accounts, key=repr)`: the repr text of the (from, to, locked, type, group) tuple.</summary>
    private static string PyRepr(Account a) => $"({Repr(a.ValidFrom)}, {Repr(a.ValidTo)}, {(a.Locked is null ? "None" : a.Locked.Value ? "True" : "False")}, {Repr(a.UserType)}, {Repr(a.UserGroup)})";

    private static string Repr(string? value)
    {
        if (value is null) return "None";
        var quote = value.Contains('\'') && !value.Contains('"') ? '"' : '\'';
        var body = value.Replace("\\", "\\\\", StringComparison.Ordinal);
        if (quote == '\'') body = body.Replace("'", "\\'", StringComparison.Ordinal);
        return quote + body.Replace("\n", "\\n", StringComparison.Ordinal).Replace("\r", "\\r", StringComparison.Ordinal).Replace("\t", "\\t", StringComparison.Ordinal) + quote;
    }
}

using AuthLens.Application;
using AuthLens.Application.Accounts;
using AuthLens.Domain.Roles;
using AuthLens.Domain.Users;

namespace AuthLens.Api;

/// <summary>R5-07: Centralized server-side SAP User Group data authorization service.
/// Restricts which SAP users an AuthLens account may view, search, aggregate, review, compare, or export.
/// Administrators and <c>all</c>-scoped accounts remain unrestricted; <c>none</c>, empty <c>selected</c>, missing,
/// or unrecognized scopes fail closed to zero SAP users.</summary>
public static class UserAccessScope
{
    public const string ForbiddenDetail = "You do not have access to this SAP user under your configured SAP User Group scope.";

    public static bool IsUnrestricted(Principal actor) => actor.IsUnrestricted;

    public static bool MatchesGroup(Principal actor, string? group)
    {
        if (IsUnrestricted(actor)) return true;
        if (!string.Equals(actor.AccessScope, "selected", StringComparison.Ordinal)) return false;
        if (string.IsNullOrWhiteSpace(group)) return false;
        var trimmed = group.Trim();
        foreach (var allowed in actor.EffectiveAccessGroups)
            if (string.Equals(allowed, trimmed, StringComparison.OrdinalIgnoreCase))
                return true;
        return false;
    }

    public static bool CanAccessUser(Principal actor, SapUser user)
    {
        if (IsUnrestricted(actor)) return true;
        if (!string.Equals(actor.AccessScope, "selected", StringComparison.Ordinal)) return false;
        foreach (var g in user.Groups)
            if (MatchesGroup(actor, g)) return true;
        foreach (var account in user.Accounts)
            if (MatchesGroup(actor, account.UserGroup)) return true;
        return false;
    }

    /// <summary>Returns <c>null</c> when the actor is unrestricted; otherwise the exact set of authorized normalized SAP user keys
    /// (empty set when <c>none</c> or when no SAP user matches the actor's assigned groups — never <c>null</c>).</summary>
    public static HashSet<string>? AllowedUserKeys(Principal actor, UserDirectory users)
    {
        if (IsUnrestricted(actor)) return null;
        var allowed = new HashSet<string>(StringComparer.Ordinal);
        if (!string.Equals(actor.AccessScope, "selected", StringComparison.Ordinal) || actor.EffectiveAccessGroups.Count == 0)
            return allowed;
        foreach (var (key, user) in users.Users)
            if (CanAccessUser(actor, user))
                allowed.Add(key);
        return allowed;
    }

    public static HashSet<string>? Intersect(HashSet<string>? requested, HashSet<string>? allowed)
    {
        if (allowed is null) return requested;
        if (requested is null) return allowed;
        var result = new HashSet<string>(StringComparer.Ordinal);
        foreach (var key in requested)
            if (allowed.Contains(key)) result.Add(key);
        return result;
    }

    /// <summary>Fail-closed check for a specific SAP username against the active SAP user directory.
    /// For restricted accounts, historical/frozen access never grants authority beyond current SAP User Group membership.</summary>
    public static bool CanAccessUsername(Principal actor, Snapshot snapshot, string? username)
    {
        if (IsUnrestricted(actor)) return true;
        if (string.IsNullOrWhiteSpace(username)) return false;
        var key = RoleNames.NormalizeUsername(username);
        return snapshot.Users.Users.TryGetValue(key, out var user) && CanAccessUser(actor, user);
    }

    public static IResult ForbiddenResult(string? detail = null) =>
        Results.Json(new { detail = detail ?? ForbiddenDetail, code = "user_scope_forbidden" }, statusCode: 403);

    public static IResult? RequireUserAccess(Principal actor, Snapshot snapshot, string? username) =>
        CanAccessUsername(actor, snapshot, username) ? null : ForbiddenResult();

    public static IResult? RequireAllUsersAccess(Principal actor, Snapshot snapshot, IEnumerable<string?> usernames)
    {
        if (IsUnrestricted(actor)) return null;
        foreach (var username in usernames)
            if (!CanAccessUsername(actor, snapshot, username))
                return ForbiddenResult();
        return null;
    }

    public static IResult? RequireUnrestrictedForGlobalPeriod(Principal actor) =>
        IsUnrestricted(actor) ? null : ForbiddenResult("A scoped account cannot approve or transition a global review period.");

    /// <summary>Deterministic cache discriminator so restricted accounts never share cached aggregates with other scopes.</summary>
    public static string ScopeCacheKey(Principal actor)
    {
        if (IsUnrestricted(actor)) return "all";
        if (!string.Equals(actor.AccessScope, "selected", StringComparison.Ordinal) || actor.EffectiveAccessGroups.Count == 0)
            return "none";
        return "selected:" + string.Join('\u001f', actor.EffectiveAccessGroups.Select(g => g.ToUpperInvariant()).OrderBy(g => g, StringComparer.Ordinal));
    }

    /// <summary>Builds a strictly scoped <see cref="UserDirectory"/> containing only authorized SAP users, their assignments,
    /// and indexes (returning <paramref name="source"/> untouched when unrestricted).</summary>
    public static UserDirectory FilterDirectory(Principal actor, UserDirectory source)
    {
        if (IsUnrestricted(actor)) return source;
        var scoped = new UserDirectory { InvalidCataloguePatterns = source.InvalidCataloguePatterns, SuffixCatalogLoaded = source.SuffixCatalogLoaded };
        if (!string.Equals(actor.AccessScope, "selected", StringComparison.Ordinal) || actor.EffectiveAccessGroups.Count == 0)
            return scoped;
        var seenGroups = new HashSet<string>(StringComparer.Ordinal);
        foreach (var key in source.UserOrder)
        {
            if (!source.Users.TryGetValue(key, out var user) || !CanAccessUser(actor, user)) continue;
            scoped.Users[key] = user;
            scoped.UserOrder.Add(key);
            foreach (var g in user.Groups) if (!string.IsNullOrEmpty(g)) seenGroups.Add(g);
            foreach (var a in user.Assignments)
            {
                scoped.Assignments.Add(a);
                if (a.Resolved)
                {
                    if (a.CatalogueRoles.Count > 0)
                        foreach (var name in a.CatalogueRoles)
                        {
                            if (!scoped.RoleIndex.TryGetValue(name, out var list)) scoped.RoleIndex[name] = list = [];
                            list.Add(a);
                        }
                    else if (a.Tcodes.Count > 0)
                    {
                        if (!scoped.RoleIndex.TryGetValue(a.RoleName, out var list)) scoped.RoleIndex[a.RoleName] = list = [];
                        list.Add(a);
                    }
                }
            }
        }
        foreach (var (code, holders) in source.TcodeIndex)
        {
            var matched = holders.Where(scoped.RoleIndex.ContainsKey).ToList();
            if (matched.Count > 0) scoped.TcodeIndex[code] = matched;
        }
        scoped.GroupCount = seenGroups.Count;
        return scoped;
    }

    /// <summary>Returns a <see cref="Snapshot"/> whose <see cref="Snapshot.Users"/> is filtered to the actor's authorized scope.</summary>
    public static Snapshot ScopeSnapshot(Principal actor, Snapshot snapshot)
    {
        if (IsUnrestricted(actor)) return snapshot;
        var scopedUsers = FilterDirectory(actor, snapshot.Users);
        return new Snapshot
        {
            Ids = snapshot.Ids,
            Catalogue = snapshot.Catalogue,
            RoleSuffixes = snapshot.RoleSuffixes,
            RoleTcodes = snapshot.RoleTcodes,
            Users = scopedUsers,
            Sod = snapshot.Sod,
            Directory = snapshot.Directory,
            AssignmentKeys = snapshot.AssignmentKeys,
            ModuleNames = snapshot.ModuleNames,
        };
    }
}

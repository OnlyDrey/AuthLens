namespace AuthLens.Domain.Catalogue;

public sealed record AssignmentSource(string? ChildAgr, string? ParentAgr, string? EffectiveRole);

public sealed class TCode
{
    public required string Code { get; init; }
    public string? Text { get; set; }
    public List<AssignmentSource> AssignmentSources { get; } = [];
    public List<string> AlternateTexts { get; } = [];
}

public sealed class SingleRole
{
    public required string AssignmentKind { get; init; }
    public required string ChildAgr { get; init; }
    public string? ChildAgrText { get; init; }
    public required List<TCode> Tcodes { get; init; }
    public string FunctionKey { get; init; } = "UNCLASSIFIED";
    public string ModuleName { get; init; } = "Unclassified";
    public List<string> AlternateDescriptions { get; init; } = [];
}

public sealed class Role
{
    public required string AgrName { get; init; }
    public string? Text { get; init; }
    public required string FunctionKey { get; init; }
    public required string ModuleName { get; init; }
    public int TcodeCount { get; init; }
    public required List<SingleRole> SingleRoles { get; init; }
    public required List<AssignmentSource> Relationships { get; init; }
    public List<string> AlternateDescriptions { get; init; } = [];
    public bool ModuleAmbiguous { get; init; }
    public List<string> SourceModules { get; init; } = [];
}

public sealed class RoleCatalogue
{
    public List<Role> Ordered { get; } = [];
    public Dictionary<string, Role> Roles { get; } = new(StringComparer.Ordinal);
    /// <summary>Upper-cased T-code to the roles that hold it (port of tcode_index).</summary>
    public Dictionary<string, HashSet<string>> TcodeIndex { get; } = new(StringComparer.Ordinal);
    public List<string> Warnings { get; } = [];
    public int UniqueTransactions { get; set; }
    public int TransactionAssignments { get; set; }
    public int RelationshipCount { get; set; }
    public int EffectiveRoleCount { get; set; }
    /// <summary>Distinct EFFECTIVE_ROLE values from sap_role_catalog.csv with zero rows in sap_role_tcode.csv (validation check section 9).</summary>
    public List<string> EffectiveRolesWithoutTcodes { get; } = [];
}

/// <summary>Builds the role catalogue from sap_role_catalog.csv (Q03) joined with sap_role_tcode.csv (Q05) on EFFECTIVE_ROLE,
/// with safe read fallback for already-stored legacy SQLite records containing AGR_NAME/TCODE columns.</summary>
public static class CatalogueBuilder
{
    private sealed class SingleDraft
    {
        public string? Text; public readonly HashSet<string> Texts = new(StringComparer.Ordinal);
        public readonly List<TCode> Tcodes = []; public readonly Dictionary<string, TCode> ByCode = new(StringComparer.Ordinal);
        public readonly HashSet<string> Kinds = new(StringComparer.Ordinal);
    }

    private sealed class RoleDraft
    {
        public string? Text; public readonly List<string> Modules = [];
        public readonly List<string> SingleOrder = []; public readonly Dictionary<string, SingleDraft> Singles = new(StringComparer.Ordinal);
        public readonly HashSet<(string, string, string)> Relationships = []; public readonly HashSet<string> Texts = new(StringComparer.Ordinal);
    }

    private static string Field(IReadOnlyDictionary<string, string> row, string primary, string legacy) =>
        row.TryGetValue(primary, out var value) ? value : row.GetValueOrDefault(legacy, "");

    /// <param name="moduleName">Display name per module id (v1 module_definition with the saved module_overrides); the registry name by default.</param>
    public static RoleCatalogue Build(IEnumerable<IReadOnlyDictionary<string, string>> records, Func<string, string>? moduleName = null) =>
        Build(records, null, moduleName);

    /// <summary>Builds the composite role catalogue by joining sap_role_catalog.csv rows with sap_role_tcode.csv on EFFECTIVE_ROLE.</summary>
    public static RoleCatalogue Build(IEnumerable<IReadOnlyDictionary<string, string>> records, RoleTcodeCatalog? tcodes, Func<string, string>? moduleName = null)
    {
        moduleName ??= ModuleRegistry.Name;
        var order = new List<string>();
        var raw = new Dictionary<string, RoleDraft>(StringComparer.Ordinal);
        var assignments = new HashSet<string>(StringComparer.Ordinal);
        var warnings = new List<string>();
        var effectiveRoles = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in records)
        {
            var name = Field(row, "ROLE_BASE", "AGR_NAME");
            if (name.Length == 0) continue;
            var functionKey = row.GetValueOrDefault("FUNCTION_KEY", "");
            var roleText = Field(row, "ROLE_TEXT", "TEXT");
            var childAgr = Field(row, "CHILD_BASE", "CHILD_AGR");
            var childText = Field(row, "CHILD_TEXT", "CHILD_AGR_TEXT");
            var parentAgr = Field(row, "PARENT_ROLE", "PARENT_AGR");
            var effectiveRole = Field(row, "EFFECTIVE_ROLE", "Effective_Role");
            var inlineTcode = row.GetValueOrDefault("TCODE", "");
            var inlineTtext = Csv.CsvImport.NormalizeTtext(row.GetValueOrDefault("TTEXT", ""));

            if (!raw.TryGetValue(name, out var data)) { raw[name] = data = new RoleDraft { Text = Null(roleText) }; order.Add(name); }
            if (functionKey.Length > 0 && !data.Modules.Contains(functionKey)) data.Modules.Add(functionKey);
            if (roleText.Length > 0) data.Texts.Add(roleText);
            if (roleText.Length > 0 && data.Text is null) data.Text = roleText;
            data.Relationships.Add((childAgr, parentAgr, effectiveRole));
            if (effectiveRole.Length > 0) effectiveRoles.Add(effectiveRole);

            var resolvedEffective = effectiveRole.Length > 0 ? effectiveRole : parentAgr.Length > 0 ? parentAgr : childAgr.Length > 0 ? childAgr : name;
            var joinedTcodes = tcodes is { Loaded: true } ? tcodes.ForEffectiveRole(resolvedEffective) : [];
            var hasTcodes = joinedTcodes.Count > 0 || (tcodes is not { Loaded: true } && inlineTcode.Length > 0);

            var child = childAgr.Length > 0 ? childAgr : effectiveRole.Length > 0 ? effectiveRole : hasTcodes ? name : "";
            if (child.Length == 0) continue;
            if (!data.Singles.TryGetValue(child, out var single)) { data.Singles[child] = single = new SingleDraft { Text = Null(childText) }; data.SingleOrder.Add(child); }
            single.Kinds.Add(childAgr.Length > 0 ? "child" : effectiveRole.Length > 0 ? "effective" : "direct");
            if (childText.Length > 0) single.Texts.Add(childText);
            if (single.Text is null && childText.Length > 0) single.Text = childText;

            void AttachTcode(string code, string? text)
            {
                if (childAgr.Length == 0 && effectiveRole.Length == 0)
                    warnings.Add("Transactions without CHILD_BASE/EFFECTIVE_ROLE are retained as direct composite assignments.");
                var source = new AssignmentSource(Null(childAgr), Null(parentAgr), Null(effectiveRole));
                if (!single.ByCode.TryGetValue(code, out var tc)) { single.ByCode[code] = tc = new TCode { Code = code, Text = text }; single.Tcodes.Add(tc); }
                if (tc.Text is null && text is not null) tc.Text = text;
                if (text is not null && text != tc.Text && !tc.AlternateTexts.Contains(text))
                {
                    tc.AlternateTexts.Add(text);
                    warnings.Add("Conflicting transaction descriptions are retained as alternate texts.");
                }
                if (!tc.AssignmentSources.Contains(source)) tc.AssignmentSources.Add(source);
                assignments.Add(string.Join('\u001f', name, childAgr, parentAgr, effectiveRole, code));
            }

            if (tcodes is { Loaded: true })
            {
                foreach (var entry in joinedTcodes) AttachTcode(entry.Tcode, entry.Ttext);
            }
            else if (inlineTcode.Length > 0)
            {
                AttachTcode(inlineTcode, Null(inlineTtext));
            }
        }
        var catalogue = new RoleCatalogue();
        var transactionCodes = new HashSet<string>(StringComparer.Ordinal);
        foreach (var name in order)
        {
            var data = raw[name];
            var normalized = data.Modules.Select(m => ModuleRegistry.Resolve(m) ?? "UNCLASSIFIED").ToHashSet(StringComparer.Ordinal);
            var moduleId = normalized.Count == 1 ? normalized.First() : "UNCLASSIFIED";
            var ambiguous = data.Modules.Distinct().Count() > 1 && normalized.Count > 1;
            if (ambiguous) warnings.Add("Some roles have conflicting CSV SAP areas; shown as Unclassified.");
            var singles = data.SingleOrder.Select(child => data.Singles[child]).Zip(data.SingleOrder, (s, child) => new SingleRole
            {
                AssignmentKind = s.Kinds.Count == 1 ? s.Kinds.First() : "mixed", ChildAgr = child, ChildAgrText = s.Text, Tcodes = s.Tcodes,
                AlternateDescriptions = s.Texts.Where(t => t != s.Text).Order(StringComparer.Ordinal).ToList(),
            }).ToList();
            var codes = singles.SelectMany(s => s.Tcodes).Select(t => t.Code).ToHashSet(StringComparer.Ordinal);
            var relationships = data.Relationships.OrderBy(r => r.Item1, StringComparer.Ordinal).ThenBy(r => r.Item2, StringComparer.Ordinal).ThenBy(r => r.Item3, StringComparer.Ordinal)
                .Select(r => new AssignmentSource(Null(r.Item1), Null(r.Item2), Null(r.Item3))).ToList();
            var role = new Role
            {
                AgrName = name, Text = data.Text, FunctionKey = moduleId, ModuleName = moduleName(moduleId), TcodeCount = codes.Count, SingleRoles = singles,
                Relationships = relationships, ModuleAmbiguous = ambiguous, SourceModules = data.Modules,
                AlternateDescriptions = data.Texts.Where(t => t != data.Text).Order(StringComparer.Ordinal).ToList(),
            };
            catalogue.Ordered.Add(role);
            catalogue.Roles[name] = role;
            foreach (var code in codes)
            {
                transactionCodes.Add(code);
                var key = code.PyUpper();
                if (!catalogue.TcodeIndex.TryGetValue(key, out var holders)) catalogue.TcodeIndex[key] = holders = new HashSet<string>(StringComparer.Ordinal);
                holders.Add(name);
            }
        }
        if (catalogue.Ordered.Any(r => r.AlternateDescriptions.Count > 0 || r.SingleRoles.Any(s => s.AlternateDescriptions.Count > 0)))
            warnings.Add("Conflicting role descriptions are retained as alternate descriptions.");
        catalogue.EffectiveRoleCount = effectiveRoles.Count;
        if (tcodes is { Loaded: true })
        {
            foreach (var eff in effectiveRoles.Order(StringComparer.Ordinal))
                if (tcodes.ForEffectiveRole(eff).Count == 0) catalogue.EffectiveRolesWithoutTcodes.Add(eff);
            warnings.AddRange(tcodes.Warnings);
        }
        catalogue.Warnings.AddRange(warnings.Distinct());
        catalogue.UniqueTransactions = transactionCodes.Count;
        catalogue.TransactionAssignments = assignments.Count;
        catalogue.RelationshipCount = catalogue.Ordered.Sum(r => r.Relationships.Count);
        return catalogue;
    }

    private static string? Null(string value) => value.Length > 0 ? value : null;
}

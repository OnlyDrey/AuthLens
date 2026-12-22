using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using AuthLens.Application.Backups;
using AuthLens.Domain.Json;
using AuthLens.Persistence;

namespace AuthLens.Api;

/// <summary>Local, non-listening maintenance commands of the server binary for operators and the deployment script. None starts the server.
/// Inspection/backup commands do not change source data; explicit account administration and copy-only upload rebasing do write
/// their selected local store. Output is one JSON document on standard output, refusals go to standard error with exit code 3.
///
/// <list type="bullet">
/// <item><c>--inspect-data --data-dir D</c>: integrity/schema/source-path inspection of private scratch copies; original SQLite is never opened.</item>
/// <item><c>--rebase-upload-paths OLD --migration-copy --expected-db-sha SHA --data-dir COPY</c>: checked private-upload location changes in a
/// separate offline migration copy; external paths and immutable imported records remain unchanged.</item>
/// <item><c>--schema-info --data-dir D</c>: migrations this build knows, migrations the database applied, and whether this build can open it
/// (opened read-only; a missing database is reported, never created).</item>
/// <item><c>--backup-local DIR --data-dir D</c>: a verified, host-key encrypted archive of the data directory (online SQLite copies, so the running
/// service keeps serving), written to DIR. Needs the configured host backup key.</item>
/// <item><c>--backup-verify FILE --data-dir D</c>: decrypts an archive with the host key and runs the full restore validation (manifest hashes,
/// SQLite integrity, known migrations, an enabled administrator if accounts are included) in a temporary folder that is removed afterwards.</item>
/// <item><c>--restore FILE --replace-all-data --data-dir D</c>: stages and confirms an AuthLens or SAP Lens .slbak backup for this data directory
/// with the same validation as Settings > Backup & Restore (host key from <c>--backup-key use</c>, or AUTHLENS_BACKUP_PASSPHRASE). It is applied at
/// the next start, before the database opens, and rolled back by itself on failure. A new installation needs no recovery backup.</item>
/// <item><c>--fingerprint-data --data-dir D</c>: integrity, foreign keys and per-table row fingerprints of private scratch copies (restore and
/// upgrade verification); no row content, usernames or credentials.</item>
/// <item><c>--adopt-legacy-database --data-dir D</c>: converts an unused SAP Lens database (sap-lens-v2.sqlite3) of D into authlens.sqlite3 with
/// SQLite's backup API, verifies integrity, migration history and row counts, and only then gives the copy its name. The SAP Lens file is kept.</item>
/// </list></summary>
public static class MaintenanceCommands
{
    public static readonly string[] Names = ["--server-preflight", "--certificate-info", "--certificate-export-public", "--schema-info", "--migrate-database", "--restore-local", "--inspect-data", "--backup-local", "--backup-verify", "--accounts-code", "--rebase-upload-paths", "--restore", "--adopt-legacy-database", "--fingerprint-data"];

    public static bool Handles(string[] args) => Names.Any(args.Contains);

    public static int Run(string[] args)
    {
        try
        {
            string? Value(string name) { var i = Array.IndexOf(args, name); return i >= 0 && i + 1 < args.Length && !args[i + 1].StartsWith("--", StringComparison.Ordinal) ? args[i + 1] : null; }
            var data = Value("--data-dir") ?? Environment.GetEnvironmentVariable("AUTHLENS_DATA_DIR") ?? throw new InvalidOperationException("--data-dir (or AUTHLENS_DATA_DIR) is required.");
            if (!Path.IsPathFullyQualified(data)) throw new InvalidOperationException("--data-dir must be an absolute path.");
            data = Path.GetFullPath(data);
            JsonObject result;
            if (args.Contains("--server-preflight"))
            {
                if (Names.Count(args.Contains) != 1 || args.Count(a => a == "--server-preflight") != 1)
                    throw new InvalidOperationException("Server preflight accepts exactly one read-only operation.");
                result = ServerPreflight(args.Where(a => a != "--server-preflight").ToArray());
            }
            else if (args.Contains("--certificate-info") || args.Contains("--certificate-export-public"))
            {
                if (Names.Count(args.Contains) != 1) throw new InvalidOperationException("Certificate inspection accepts exactly one operation.");
                var destination = Value("--certificate-export-public");
                if (args.Contains("--certificate-export-public") && destination is null) throw new InvalidOperationException("--certificate-export-public needs the destination file.");
                var options = args.Where((a, i) => a != "--certificate-info" && a != "--certificate-export-public" && !(i > 0 && args[i - 1] == "--certificate-export-public")).ToArray();
                result = destination is null ? CertificateInfo(options) : ExportPublicCertificate(options, destination);
            }
            else if (args.Contains("--rebase-upload-paths"))
            {
                if (!args.Contains("--migration-copy") || Names.Count(args.Contains) != 1)
                    throw new InvalidOperationException("Upload rebasing requires --migration-copy and exactly one maintenance command.");
                result = RebaseUploadedPaths(data, Value("--rebase-upload-paths") ?? throw new InvalidOperationException("Select the original data directory."),
                    Value("--expected-db-sha") ?? throw new InvalidOperationException("The verified copy's --expected-db-sha is required."));
            }
            else if (args.Contains("--accounts-code"))
            {
                result = AdministratorCode(data, Value("--recover-administrator"));
            }
            else if (args.Contains("--adopt-legacy-database")) result = AdoptLegacyDatabase(data);
            else if (args.Contains("--restore"))
                result = RestoreArchive(data, Value("--restore") ?? throw new InvalidOperationException("--restore needs the archive path."), args.Contains("--replace-all-data"),
                    Environment.GetEnvironmentVariable("AUTHLENS_BACKUP_PASSPHRASE") ?? "");
            else if (args.Contains("--fingerprint-data")) result = FingerprintData(data);
            else if (args.Contains("--inspect-data")) result = InspectData(data);
            else if (args.Contains("--schema-info")) result = SchemaInfo(data);
            else if (args.Contains("--migrate-database"))
            {
                if (Names.Count(args.Contains) != 1) throw new InvalidOperationException("--migrate-database must be run as a standalone maintenance operation.");
                result = MigrateDatabase(data);
            }
            else if (args.Contains("--restore-local"))
            {
                if (Names.Count(args.Contains) != 1) throw new InvalidOperationException("--restore-local must be run as a standalone maintenance operation.");
                result = RestoreLocal(data, Value("--restore-local") ?? throw new InvalidOperationException("--restore-local needs the backup archive path."),
                    Value("--expected-sha256") ?? throw new InvalidOperationException("--restore-local requires --expected-sha256 matching the recorded backup digest."),
                    DateTimeOffset.UtcNow);
            }
            else if (Value("--backup-local") is { } folder) result = BackupLocal(data, folder, DateTimeOffset.UtcNow);
            else if (Value("--backup-verify") is { } file) result = BackupVerify(data, file);
            else throw new InvalidOperationException("--backup-local and --backup-verify need a path.");
            Console.Out.WriteLine(result.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
            return 0;
        }
        catch (Exception error) when (error is InvalidOperationException or BackupException or IOException or UnauthorizedAccessException or SqliteException or System.Text.Json.JsonException or AuthLens.Application.Accounts.AuthException)
        {
            Console.Error.WriteLine($"maintenance refused: {error.Message}");
            return 3;
        }
    }

    /// <summary>Read-only certificate description for the configured Server options (the same endpoint-identity rule as the preflight), also when the
    /// certificate would be refused: operators see which identities are missing. No listener, token or data initialization.</summary>
    public static JsonObject CertificateInfo(string[] options)
    {
        var settings = ServerConfiguration.Parse(options, _ => null, inspection: true);
        try
        {
            if (settings.Certificate is null) throw new InvalidOperationException("Certificate inspection requires an explicit HTTPS certificate (--cert).");
            var info = CertificatePolicy.Describe(settings.Certificate, CertificatePolicy.RequiredIdentities(settings), DateTimeOffset.UtcNow);
            info["read_only"] = true; info["network_access"] = settings.NetworkAccess; info["listen_address"] = settings.ListenAddress.ToString();
            return info;
        }
        finally { settings.Certificate?.Dispose(); }
    }

    /// <summary>Writes the public certificate (DER, .cer) to a new file for client trust distribution. Create-only; the private key and its password
    /// are never exported.</summary>
    public static JsonObject ExportPublicCertificate(string[] options, string destination)
    {
        if (!Path.IsPathFullyQualified(destination)) throw new InvalidOperationException("Select an absolute destination file for the public certificate.");
        destination = Path.GetFullPath(destination);
        if (Directory.Exists(destination)) throw new InvalidOperationException("The destination is a directory; select a file name such as AuthLens-server.cer.");
        if (!string.Equals(Path.GetExtension(destination), ".cer", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("The public certificate file name must end in .cer.");
        if (!Directory.Exists(Path.GetDirectoryName(destination))) throw new InvalidOperationException("The destination directory does not exist.");
        var settings = ServerConfiguration.Parse(options, _ => null, inspection: true);
        try
        {
            if (settings.Certificate is null) throw new InvalidOperationException("Public certificate export requires an explicit HTTPS certificate (--cert).");
            var bytes = settings.Certificate.Export(System.Security.Cryptography.X509Certificates.X509ContentType.Cert);
            try { using var stream = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None); stream.Write(bytes); stream.Flush(true); }
            catch (IOException) when (File.Exists(destination)) { throw new InvalidOperationException("The destination file already exists; it was not overwritten."); }
            return new JsonObject { ["exported"] = true, ["path"] = destination, ["format"] = "DER", ["private_key_included"] = false,
                ["thumbprint_sha256"] = settings.Certificate.GetCertHashString(System.Security.Cryptography.HashAlgorithmName.SHA256), ["subject"] = settings.Certificate.Subject };
        }
        finally { settings.Certificate?.Dispose(); }
    }

    /// <summary>Actual host policy plus read-only schema/integrity checks; never initializes data/token files, persists keys or binds a listener.</summary>
    public static JsonObject ServerPreflight(string[] options)
    {
        var settings = ServerConfiguration.Parse(options, _ => null, inspection: true);
        try
        {
            settings.Validate();
            if (settings.Certificate is null) throw new InvalidOperationException("Server Setup preflight requires an explicit HTTPS certificate.");
            var required = CertificatePolicy.RequiredIdentities(settings);
            var check = CertificatePolicy.Validate(settings.Certificate, required, DateTimeOffset.UtcNow);
            if (check.Problems.Count > 0) throw new InvalidOperationException("Server preflight refused the TLS certificate: " + string.Join(" ", check.Problems));
            var schema = SchemaInfo(settings.DataDirectory);
            if (!(bool)schema["compatible"]!) throw new InvalidOperationException("Server preflight refused a database written by a newer schema.");
            var exists = (bool)schema["database_exists"]!;
            if (exists && !DatabaseMaintenance.VerifyFileAsync(Path.Combine(settings.DataDirectory, ApplicationBackups.DatabaseEntry)).GetAwaiter().GetResult().Ok)
                throw new InvalidOperationException("Server preflight database integrity/foreign-key validation failed; source data was not modified.");
            var backupKey = exists ? BackupKeys.Host(settings.DataDirectory) : null;
            try
            {
                if (exists && backupKey is null) throw new InvalidOperationException("An existing database needs its configured host backup key before Setup can prove backup readiness. No key was generated or replaced.");
                return new JsonObject { ["validated"] = true, ["read_only"] = true, ["data_modified"] = false, ["database_opened_read_only"] = exists, ["schema"] = schema,
                    ["version"] = ProductIdentity.Version, ["source_sha"] = ProductIdentity.Commit, ["network_access"] = settings.NetworkAccess,
                    ["backup_key_state"] = exists ? "existing key readable; archive verification occurs before service changes" : "not required for empty target",
                    ["certificate_warnings"] = new JsonArray(check.Warnings.Select(w => (JsonNode?)JsonValue.Create(w)).ToArray()),
                    ["certificate"] = CertificatePolicy.Describe(settings.Certificate, required, DateTimeOffset.UtcNow) };
            }
            finally { if (backupKey is not null) System.Security.Cryptography.CryptographicOperations.ZeroMemory(backupKey); }
        }
        finally { settings.Certificate?.Dispose(); }
    }

    /// <summary>Rebase only verified copies of application-managed uploads after a directory move. Never opens the original database.</summary>
    public static JsonObject RebaseUploadedPaths(string data, string sourceData, string expectedHash)
    {
        if (!Path.IsPathFullyQualified(data) || !Path.IsPathFullyQualified(sourceData)) throw new InvalidOperationException("Select absolute source and copy directories.");
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        data = Path.GetFullPath(data).TrimEnd(Path.DirectorySeparatorChar);
        sourceData = Path.GetFullPath(sourceData).TrimEnd(Path.DirectorySeparatorChar);
        var oldPrefix = sourceData + Path.DirectorySeparatorChar;
        var newPrefix = data + Path.DirectorySeparatorChar;
        if (data.Equals(sourceData, comparison) || data.StartsWith(oldPrefix, comparison) || sourceData.StartsWith(newPrefix, comparison))
            throw new InvalidOperationException("Upload rebasing requires a separate, disjoint migration copy.");
        void Plain(string path)
        {
            for (string? item = path; item is not null; item = Path.GetDirectoryName(item))
                if ((File.Exists(item) || Directory.Exists(item)) && (File.GetAttributes(item) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("Migration copy paths must not traverse links.");
        }
        Plain(data); Plain(sourceData);
        var database = Path.Combine(data, ApplicationBackups.DatabaseEntry);
        if (expectedHash.Length != 64 || !expectedHash.All(Uri.IsHexDigit) || !File.Exists(database) || !Digests.File(database).Equals(expectedHash, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The migration copy does not match its expected database SHA-256.");
        if (!(bool)SchemaInfo(data)["compatible"]! || !DatabaseMaintenance.VerifyFileAsync(database).GetAwaiter().GetResult().Ok)
            throw new InvalidOperationException("The migration copy has incompatible schema or failed integrity checks.");
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = database, Mode = SqliteOpenMode.ReadWrite, Pooling = false }.ToString());
        connection.Open();
        using var transaction = connection.BeginTransaction(deferred: false);
        using var command = connection.CreateCommand(); command.Transaction = transaction;
        command.CommandText = "SELECT Revision,Json FROM Settings WHERE Id=1";
        JsonObject? settings = null; var revision = 0;
        using (var reader = command.ExecuteReader())
            if (reader.Read()) { revision = reader.GetInt32(0); settings = JsonNode.Parse(reader.GetString(1))!.AsObject(); }
        var changed = new JsonArray();
        foreach (var (field, source) in new[] { ("data_csv_path", "roles"), ("role_suffix_csv_path", "role_suffixes"), ("role_tcode_csv_path", "role_tcodes"), ("user_csv_path", "users"), ("employee_csv_path", "employees"), ("sod_csv_path", "sod") })
        {
            if ((string?)settings?[field] is not { Length: > 0 } path || !Path.IsPathFullyQualified(path)) continue;
            path = Path.GetFullPath(path);
            if (!path.StartsWith(oldPrefix, comparison)) continue;
            var relative = Path.GetRelativePath(sourceData, path);
            if (!System.Text.RegularExpressions.Regex.IsMatch(relative.Replace('\\', '/'), @"\Asources/" + source + @"-[a-f0-9]{16}\.csv\z"))
                throw new InvalidOperationException("A source inside the old data directory is not an application-managed upload; review it explicitly.");
            var target = Path.Combine(data, relative); Plain(path); Plain(target);
            if (File.Exists(path) != File.Exists(target) || File.Exists(path) && Digests.File(path) != Digests.File(target))
                throw new InvalidOperationException("An application-managed upload differs from its copied source.");
            settings![field] = target; changed.Add(field);
        }
        if (changed.Count > 0)
        {
            command.CommandText = "UPDATE Settings SET Json=$json,Revision=Revision+1,UpdatedUtc=$now,UpdatedBy='directory-migration' WHERE Id=1 AND Revision=$revision";
            command.Parameters.AddWithValue("$json", settings!.ToJsonString());
            command.Parameters.AddWithValue("$now", DateTime.UtcNow);
            command.Parameters.AddWithValue("$revision", revision);
            if (command.ExecuteNonQuery() != 1) throw new InvalidOperationException("Migration copy settings changed during rebasing.");
        }
        transaction.Commit();
        return new JsonObject { ["rebased"] = changed.Count, ["changed_fields"] = changed, ["settings_revision"] = revision + (changed.Count > 0 ? 1 : 0) };
    }

    /// <summary>The migrations compiled into this build.</summary>
    public static JsonObject AdministratorCode(string data, string? username)
    {
        if (!Directory.Exists(data)) throw new InvalidOperationException("Select an existing application data directory.");
        var store = new AuthLens.Application.Accounts.AccountStore(AuthLens.Application.Accounts.AccountStore.For(data), TimeProvider.System);
        store.Prepare();
        var issued = store.IssueAsync(username).GetAwaiter().GetResult();
        return new JsonObject { ["code"] = issued.Code, ["purpose"] = issued.Purpose, ["expires"] = issued.Expires };
    }

    /// <summary>The migrations compiled into this build.</summary>
    public static List<string> KnownMigrations()
    {
        var builder = new DbContextOptionsBuilder<AuthLensDb>();
        builder.UseSqlite("Data Source=:memory:");
        using var db = new AuthLensDb(builder.Options);
        return [.. db.Database.GetMigrations()];
    }

    public static JsonObject SchemaInfo(string data)
    {
        DatabaseOptions.ValidateLocal(data);
        data = Path.GetFullPath(data);
        var known = KnownMigrations();
        var database = Path.Combine(data, ApplicationBackups.DatabaseEntry);
        var applied = new List<string>();
        if (File.Exists(database))
        {
            using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = database, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
            connection.Open();
            using var command = connection.CreateCommand();
            command.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='__EFMigrationsHistory'";
            if (Convert.ToInt64(command.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture) > 0)
            {
                command.CommandText = "SELECT MigrationId FROM __EFMigrationsHistory ORDER BY MigrationId";
                using var reader = command.ExecuteReader();
                while (reader.Read()) applied.Add(reader.GetString(0));
            }
        }
        var unknown = applied.Where(m => !known.Contains(m)).ToList();
        return new JsonObject
        {
            ["product_version"] = ProductIdentity.Version, ["database_exists"] = File.Exists(database),
            ["known"] = new JsonArray([.. known.Select(m => (JsonNode?)m)]), ["applied"] = new JsonArray([.. applied.Select(m => (JsonNode?)m)]),
            ["unknown_applied"] = new JsonArray([.. unknown.Select(m => (JsonNode?)m)]),
            ["pending"] = new JsonArray([.. known.Where(m => !applied.Contains(m)).Select(m => (JsonNode?)m)]),
            // This build opens the database unchanged or after its own migrations; a database with migrations it does not know was written by a newer build.
            ["compatible"] = unknown.Count == 0,
        };
    }

    private static void AssertExclusiveAccess(string databasePath)
    {
        if (!File.Exists(databasePath)) return;
        try
        {
            using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = databasePath, Mode = SqliteOpenMode.ReadWrite, Pooling = false, DefaultTimeout = 1 }.ToString());
            connection.Open();
            foreach (var sql in new[] { "PRAGMA busy_timeout = 0;", "PRAGMA locking_mode = EXCLUSIVE;", "BEGIN EXCLUSIVE;", "COMMIT;", "PRAGMA wal_checkpoint(TRUNCATE);" })
            {
                using var command = connection.CreateCommand();
                command.CommandTimeout = 1;
                command.CommandText = sql;
                command.ExecuteNonQuery();
            }
        }
        catch (SqliteException error) when (error.SqliteErrorCode is 5 or 6)
        {
            throw new InvalidOperationException($"Database '{Path.GetFileName(databasePath)}' is currently in use by another process. Stop the AuthLens service before migrating or restoring.");
        }
        finally
        {
            SqliteConnection.ClearAllPools();
        }
    }

    /// <summary>Controlled offline application of pending EF Core migrations while the service is stopped. Verifies schema compatibility,
    /// exclusive database access and pre-migration integrity first, runs DatabaseMaintenance.InitializeAsync (including its protected
    /// migration backup), then re-verifies integrity and confirms zero remaining pending migrations.</summary>
    public static JsonObject MigrateDatabase(string data)
    {
        DatabaseOptions.ValidateLocal(data);
        data = Path.GetFullPath(data);
        DatabaseOptions.RefuseUnadoptedLegacy(data);
        var database = Path.Combine(data, ApplicationBackups.DatabaseEntry);
        if (!File.Exists(database))
            throw new InvalidOperationException("Cannot migrate database: authlens.sqlite3 does not exist in the selected data directory.");
        var before = SchemaInfo(data);
        if (!(bool)before["compatible"]!)
            throw new InvalidOperationException("Database migration refused: the database contains migrations unknown to this build (newer schema).");
        var preIntegrity = DatabaseMaintenance.VerifyFileAsync(database).GetAwaiter().GetResult();
        if (!preIntegrity.Ok)
            throw new InvalidOperationException("Pre-migration database integrity check failed; no schema changes were applied: " + string.Join("; ", preIntegrity.Problems.Take(5)));
        AssertExclusiveAccess(database);
        var pendingBefore = before["pending"]!.AsArray().Select(n => (string)n!).ToList();
        var appliedBefore = before["applied"]!.AsArray().Select(n => (string)n!).ToList();
        if (pendingBefore.Count == 0)
        {
            return new JsonObject
            {
                ["migrated"] = false,
                ["already_current"] = true,
                ["database_exists"] = true,
                ["applied_before"] = before["applied"]!.DeepClone(),
                ["applied_after"] = before["applied"]!.DeepClone(),
                ["applied_migrations"] = new JsonArray(),
                ["pending"] = new JsonArray(),
                ["integrity_ok"] = true,
            };
        }
        var options = new DatabaseOptions { DataDirectory = data };
        var builder = new DbContextOptionsBuilder<AuthLensDb>();
        options.Configure(builder);
        var factory = new Microsoft.EntityFrameworkCore.Infrastructure.PooledDbContextFactory<AuthLensDb>(builder.Options);
        var maintenance = new DatabaseMaintenance(options, factory, Microsoft.Extensions.Logging.Abstractions.NullLogger<DatabaseMaintenance>.Instance);
        try
        {
            maintenance.InitializeAsync(CancellationToken.None).GetAwaiter().GetResult();
            if (!maintenance.Ready)
                throw new InvalidOperationException(maintenance.NotReadyReason ?? "Database migration did not reach ready state.");
        }
        finally
        {
            SqliteConnection.ClearAllPools();
        }
        var after = SchemaInfo(data);
        var remaining = after["pending"]!.AsArray().Select(n => (string)n!).ToList();
        if (!(bool)after["compatible"]! || remaining.Count > 0)
            throw new InvalidOperationException("Database migration verification failed: pending migrations remain after MigrateAsync.");
        var postIntegrity = DatabaseMaintenance.VerifyFileAsync(database).GetAwaiter().GetResult();
        SqliteConnection.ClearAllPools();
        if (!postIntegrity.Ok)
            throw new InvalidOperationException("Post-migration database integrity check failed: " + string.Join("; ", postIntegrity.Problems.Take(5)));
        var appliedAfter = after["applied"]!.AsArray().Select(n => (string)n!).ToList();
        var newlyApplied = appliedAfter.Where(m => !appliedBefore.Contains(m, StringComparer.Ordinal)).ToList();
        return new JsonObject
        {
            ["migrated"] = true,
            ["already_current"] = false,
            ["database_exists"] = true,
            ["applied_before"] = before["applied"]!.DeepClone(),
            ["applied_after"] = after["applied"]!.DeepClone(),
            ["applied_migrations"] = new JsonArray([.. newlyApplied.Select(m => (JsonNode?)m)]),
            ["pending"] = new JsonArray(),
            ["integrity_ok"] = true,
        };
    }

    /// <summary>Offline verified restoration from a pre-deployment SLBAK3 backup during transactional rollback.</summary>
    public static JsonObject RestoreLocal(string data, string archive, string expectedSha256, DateTimeOffset now) =>
        ApplicationBackups.RestoreLocal(data, archive, expectedSha256, KnownMigrations(), now);

    /// <summary>Inspect a private scratch copy, including WAL, without opening any source database in SQLite.
    /// A changing source is refused; the final authoritative inspection is repeated after service shutdown.</summary>
    public static JsonObject InspectData(string data)
    {
        DatabaseOptions.ValidateLocal(data);
        data = Path.GetFullPath(data);
        if (!Directory.Exists(data)) throw new InvalidOperationException("The data directory does not exist.");
        void Plain(string path)
        {
            for (string? item = path; item is not null; item = Path.GetDirectoryName(item))
                if ((File.Exists(item) || Directory.Exists(item)) && (File.GetAttributes(item) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("Data paths must not traverse reparse points.");
        }
        Plain(data);
        var files = new List<string>();
        void Visit(string folder)
        {
            foreach (var entry in Directory.EnumerateFileSystemEntries(folder))
            {
                var attributes = File.GetAttributes(entry);
                if ((attributes & FileAttributes.ReparsePoint) != 0) throw new InvalidOperationException("Data contains a reparse point; inspect it manually.");
                if ((attributes & FileAttributes.Directory) != 0) Visit(entry);
                else files.Add(entry);
            }
        }
        Visit(data);
        var application = new DatabaseOptions { DataDirectory = data }.DatabasePath;
        var accounts = AuthLens.Application.Accounts.AccountStore.For(data);
        if (!File.Exists(application))
            throw new InvalidOperationException($"The active AuthLens database is missing: {application}. Historical and security databases are not substitutes.");
        // Explicit authoritative stores only. Completed v1 migrations/backups stay untouched, not opened as active databases.
        var databases = new[] { application, accounts }.Where(File.Exists).ToArray();
        var scratch = Directory.CreateTempSubdirectory("authlens-inspect-").FullName;
        static string SharedHash(string path)
        {
            using var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(input));
        }
        try
        {
            string[] Inputs(string database) => new[] { database, database + "-wal", database + "-journal" }.Where(File.Exists).ToArray();
            var inputsByDatabase = databases.ToDictionary(database => database, Inputs);
            var hashes = inputsByDatabase.Values.SelectMany(inputs => inputs).ToDictionary(path => path, path => { Plain(path); return SharedHash(path); });
            var copies = new Dictionary<string, string>();
            var results = new JsonArray();
            foreach (var database in databases)
            {
                var relative = Path.GetRelativePath(data, database);
                var target = Path.Combine(scratch, relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                // SHM is a disposable WAL index with Windows byte-range locks, not durable data.
                // SQLite rebuilds it in scratch from the copied database and WAL. Never read the live lock bytes.
                var inputs = inputsByDatabase[database];
                var sidecars = new[] { database + "-wal", database + "-shm", database + "-journal" }.Where(File.Exists).Select(Path.GetFileName).ToArray();
                foreach (var input in inputs)
                {
                    Plain(input);
                    using var source = new FileStream(input, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    var copied = target + input[database.Length..];
                    using var destination = new FileStream(copied, FileMode.CreateNew, FileAccess.Write);
                    source.CopyTo(destination);
                    copies.Add(input, copied);
                }
                results.Add(new JsonObject { ["file"] = relative, ["role"] = database == application ? "application" : "security",
                    ["sidecars"] = new JsonArray([.. sidecars.Select(f => (JsonNode?)f)]) });
            }
            // A live read is observational, not a backup: require unchanged source sets/bytes AND matching copied bytes
            // across both stores before opening SQLite, and refuse activity instead of accepting a main-file-only copy.
            if (new[] { application, accounts }.Where(File.Exists).Except(databases).Any() ||
                inputsByDatabase.Any(pair => !pair.Value.SequenceEqual(Inputs(pair.Key))) ||
                hashes.Any(pair => { Plain(pair.Key); return !File.Exists(pair.Key) || pair.Value != SharedHash(pair.Key) || pair.Value != SharedHash(copies[pair.Key]); }))
                throw new InvalidOperationException("An active SQLite store changed during inspection. Repeat during a quiet period; preflight never stops the service.");
            foreach (var result in results)
            {
                var target = Path.Combine(scratch, (string)result!["file"]!);
                var integrity = DatabaseMaintenance.VerifyFileAsync(target).GetAwaiter().GetResult();
                result["ok"] = integrity.Ok;
            }
            var schema = SchemaInfo(scratch);
            var sourcePaths = new JsonObject();
            using (var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = Path.Combine(scratch, ApplicationBackups.DatabaseEntry), Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
            {
                connection.Open();
                using var command = connection.CreateCommand();
                command.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='Settings'";
                if (Convert.ToInt64(command.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture) > 0)
                {
                    command.CommandText = "SELECT Json FROM Settings WHERE Id=1";
                    if (command.ExecuteScalar() is string json)
                    {
                        var settings = JsonNode.Parse(json)!.AsObject();
                        foreach (var field in V1Settings.PathFields)
                            if ((string?)settings[field] is { Length: > 0 } path) sourcePaths[field] = path;
                    }
                }
            }
            return new JsonObject { ["ok"] = results.All(r => (bool)r!["ok"]!), ["databases"] = results, ["schema"] = schema, ["source_paths"] = sourcePaths,
                ["data_directory"] = data, ["database_path"] = application, ["database_exists"] = true, ["inspection_mode"] = "stable-private-copy",
                ["ignored_historical_databases"] = files.Count(file => !databases.Contains(file) && (file.EndsWith(".sqlite3", StringComparison.OrdinalIgnoreCase) || file.EndsWith(".db", StringComparison.OrdinalIgnoreCase))),
                ["capabilities"] = new JsonArray("rebase-upload-paths-v1", "canonical-sqlite-stores-v1") };
        }
        finally
        {
            Directory.Delete(scratch, true);
        }
    }

    /// <summary>Read-only data fingerprints for restore and upgrade verification (WP22): integrity and foreign-key checks, then per table the row
    /// count and a SHA-256 over every row in primary-key order, for the application and accounts stores. Works on private scratch copies (a
    /// source that changes during the copy is refused), never on the original files. Prints no row content, usernames or credentials; the
    /// accounts summary is only the number of users and of enabled administrators.</summary>
    public static JsonObject FingerprintData(string data)
    {
        DatabaseOptions.ValidateLocal(data);
        if (!Directory.Exists(data)) throw new InvalidOperationException("The data directory does not exist.");
        var application = new DatabaseOptions { DataDirectory = data }.DatabasePath;
        if (!File.Exists(application)) throw new InvalidOperationException("The active AuthLens database is missing.");
        var accounts = AuthLens.Application.Accounts.AccountStore.For(data);
        static string SharedHash(string path)
        {
            using var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(input));
        }
        var scratch = Directory.CreateTempSubdirectory("authlens-fingerprint-").FullName;
        try
        {
            var stores = new JsonObject();
            foreach (var (name, database) in new[] { ("authlens.sqlite3", application), ("security/accounts.sqlite3", accounts) })
            {
                if (!File.Exists(database)) { stores[name] = null; continue; }
                var target = Path.Combine(scratch, name.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                foreach (var suffix in new[] { "", "-wal", "-journal" })
                {
                    var input = database + suffix;
                    if (!File.Exists(input)) continue;
                    var before = SharedHash(input);
                    using (var source = new FileStream(input, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                    using (var copy = new FileStream(target + suffix, FileMode.CreateNew, FileAccess.Write)) source.CopyTo(copy);
                    if (SharedHash(input) != before || SharedHash(target + suffix) != before)
                        throw new InvalidOperationException("A store changed while it was copied; fingerprint a stopped or isolated data directory.");
                }
                stores[name] = FingerprintStore(target, name.StartsWith("security/", StringComparison.Ordinal));
            }
            return new JsonObject { ["read_only"] = true, ["mode"] = "stable-private-copy", ["stores"] = stores };
        }
        finally { SqliteConnection.ClearAllPools(); Directory.Delete(scratch, true); }
    }

    private static JsonObject FingerprintStore(string path, bool accountsStore)
    {
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString());
        connection.Open();
        string Scalar(string sql) { using var c = connection.CreateCommand(); c.CommandText = sql; return Convert.ToString(c.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture) ?? ""; }
        var integrity = Scalar("PRAGMA integrity_check");
        int violations; using (var fk = connection.CreateCommand()) { fk.CommandText = "PRAGMA foreign_key_check"; using var r = fk.ExecuteReader(); violations = 0; while (r.Read()) violations++; }
        var names = new List<string>();
        using (var list = connection.CreateCommand()) { list.CommandText = "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"; using var r = list.ExecuteReader(); while (r.Read()) names.Add(r.GetString(0)); }
        var tables = new JsonObject();
        foreach (var table in names)
        {
            var quoted = "\"" + table.Replace("\"", "\"\"") + "\"";
            var columns = new List<(string Name, int Key)>();
            using (var info = connection.CreateCommand()) { info.CommandText = $"PRAGMA table_info({quoted})"; using var r = info.ExecuteReader(); while (r.Read()) columns.Add((r.GetString(1), r.GetInt32(5))); }
            var order = columns.Where(c => c.Key > 0).OrderBy(c => c.Key).Select(c => c.Name).ToList();
            if (order.Count == 0) order = columns.Select(c => c.Name).ToList();
            using var rows = connection.CreateCommand();
            rows.CommandText = $"SELECT * FROM {quoted} ORDER BY " + string.Join(",", order.Select(c => "\"" + c.Replace("\"", "\"\"") + "\" COLLATE BINARY"));
            using var hash = System.Security.Cryptography.IncrementalHash.CreateHash(System.Security.Cryptography.HashAlgorithmName.SHA256);
            long count = 0;
            using (var reader = rows.ExecuteReader())
                while (reader.Read())
                {
                    var row = new JsonArray();
                    for (var i = 0; i < reader.FieldCount; i++)
                        row.Add(reader.IsDBNull(i) ? null : reader.GetValue(i) switch { byte[] b => JsonValue.Create("blob:" + Convert.ToHexString(b)), long l => JsonValue.Create(l), double d => JsonValue.Create(d), var v => JsonValue.Create(Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture)) });
                    var bytes = System.Text.Encoding.UTF8.GetBytes(row.ToJsonString());
                    hash.AppendData(BitConverter.GetBytes((long)bytes.Length)); hash.AppendData(bytes); count++;
                }
            tables[table] = new JsonObject { ["count"] = count, ["sha256"] = Convert.ToHexStringLower(hash.GetHashAndReset()) };
        }
        var store = new JsonObject { ["integrity"] = integrity, ["foreign_key_violations"] = violations, ["tables"] = tables };
        if (accountsStore && names.Contains("users"))
        {
            var userColumns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            using (var info = connection.CreateCommand()) { info.CommandText = "PRAGMA table_info(users)"; using var r = info.ExecuteReader(); while (r.Read()) userColumns.Add(r.GetString(1)); }
            store["users"] = long.Parse(Scalar("SELECT COUNT(*) FROM users"), System.Globalization.CultureInfo.InvariantCulture);
            if (userColumns.Contains("enabled") && userColumns.Contains("role"))
                store["enabled_administrators"] = long.Parse(Scalar("SELECT COUNT(*) FROM users WHERE enabled=1 AND role='administrator'"), System.Globalization.CultureInfo.InvariantCulture);
        }
        if (!accountsStore && names.Contains("Settings") && Scalar("SELECT Json FROM Settings WHERE Id=1") is { Length: > 0 } json)
        {
            var schedule = JsonNode.Parse(json)?["refresh_schedule"];
            store["scheduled_refresh_enabled"] = schedule?["enabled"] is JsonValue enabled && enabled.TryGetValue<bool>(out var on) && on;
        }
        return store;
    }

    /// <summary>Stages and confirms a backup for this data directory without starting the server (fresh installation or offline restore).</summary>
    public static JsonObject RestoreArchive(string data, string archive, bool replaceAll, string passphrase)
    {
        if (!replaceAll) throw new InvalidOperationException("--restore replaces all application data, review history, settings and accounts of this data directory at its next start; repeat with --replace-all-data.");
        if (!Path.IsPathFullyQualified(archive) || !File.Exists(archive)) throw new InvalidOperationException("--restore needs an existing archive path.");
        DatabaseOptions.ValidateLocal(data);
        Directory.CreateDirectory(data);
        var options = new DatabaseOptions { DataDirectory = data };
        var builder = new DbContextOptionsBuilder<AuthLensDb>();
        options.Configure(builder);
        var backups = new ApplicationBackups(options, new Microsoft.EntityFrameworkCore.Infrastructure.PooledDbContextFactory<AuthLensDb>(builder.Options), TimeProvider.System);
        JsonObject preview;
        using (var stream = File.OpenRead(archive)) preview = backups.StageAsync(stream, passphrase, CancellationToken.None).GetAwaiter().GetResult();
        var status = backups.Confirm((string)preview["id"]!, (string)preview["archive_sha256"]!, true, true, "local restore");
        return new JsonObject
        {
            ["staged"] = preview, ["status"] = status,
            ["next"] = "Start AuthLens (the service, or AuthLens.Api with this --data-dir): the restore is applied before the database opens and rolled back on failure.",
        };
    }

    /// <summary>Converts an unused SAP Lens database into the AuthLens database of the same data directory. Refused while anything uses the SAP Lens
    /// file, when authlens.sqlite3 exists, or when the verified copy differs (integrity, migration history, row counts); the copy is then removed and
    /// nothing is renamed. The SAP Lens file stays where it is (its write-ahead log is checkpointed into it first).</summary>
    public static JsonObject AdoptLegacyDatabase(string data)
    {
        var legacy = Path.Combine(data, DatabaseOptions.LegacyDatabaseFileName);
        var target = Path.Combine(data, DatabaseOptions.DatabaseFileName);
        var temporary = target + ".adopting";
        if (!File.Exists(legacy)) throw new InvalidOperationException($"There is no SAP Lens database ({DatabaseOptions.LegacyDatabaseFileName}) in {data}.");
        if (File.Exists(target)) throw new InvalidOperationException($"{DatabaseOptions.DatabaseFileName} already exists in {data}; nothing was changed.");
        if (File.Exists(temporary)) throw new InvalidOperationException($"{temporary} remains from an interrupted conversion; inspect and remove it, nothing was changed.");
        static long Scalar(SqliteConnection c, string sql) { using var command = c.CreateCommand(); command.CommandText = sql; return Convert.ToInt64(command.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture); }
        static List<string> Strings(SqliteConnection c, string sql) { using var command = c.CreateCommand(); command.CommandText = sql; using var r = command.ExecuteReader(); var list = new List<string>(); while (r.Read()) list.Add(r.GetString(0)); return list; }
        static JsonObject Shape(SqliteConnection c)
        {
            var tables = new JsonObject();
            foreach (var table in Strings(c, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"))
                tables[table] = Scalar(c, $"SELECT COUNT(*) FROM \"{table.Replace("\"", "\"\"", StringComparison.Ordinal)}\"");
            return new JsonObject { ["migrations"] = new JsonArray([.. Strings(c, "SELECT MigrationId FROM __EFMigrationsHistory ORDER BY MigrationId").Select(m => (JsonNode)m)]), ["tables"] = tables };
        }
        JsonObject before;
        try
        {
            using (var source = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = legacy, Mode = SqliteOpenMode.ReadWrite, Pooling = false, DefaultTimeout = 1 }.ToString()))
            {
                source.Open();
                // Exclusive locking mode: BEGIN EXCLUSIVE succeeds only when no other connection has the file open, and the lock is then kept until this
                // connection closes, so nothing can read or write it during the checks and the copy. The log is checkpointed into the file first.
                using (var exclusive = source.CreateCommand())
                {
                    exclusive.CommandText = "PRAGMA busy_timeout = 0; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT; PRAGMA wal_checkpoint(TRUNCATE);";
                    exclusive.ExecuteNonQuery();
                }
                if (Scalar(source, "SELECT COUNT(*) FROM pragma_integrity_check WHERE integrity_check <> 'ok'") != 0) throw new InvalidOperationException("The SAP Lens database fails its integrity check; nothing was changed.");
                before = Shape(source);
                using var destination = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = temporary, Mode = SqliteOpenMode.ReadWriteCreate, Pooling = false }.ToString());
                destination.Open();
                source.BackupDatabase(destination);
            }
            using (var copy = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = temporary, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
            {
                copy.Open();
                if (Scalar(copy, "SELECT COUNT(*) FROM pragma_integrity_check WHERE integrity_check <> 'ok'") != 0 || !JsonNode.DeepEquals(before, Shape(copy)))
                    throw new InvalidOperationException("The converted copy differs from the SAP Lens database; nothing was renamed.");
            }
        }
        catch (Exception error) when (error is SqliteException or InvalidOperationException or IOException)
        {
            SqliteConnection.ClearAllPools();
            try { if (File.Exists(temporary)) File.Delete(temporary); } catch (IOException) { }
            if (error is SqliteException sqlite && sqlite.SqliteErrorCode is 5 or 6) throw new InvalidOperationException("The SAP Lens database is in use. Stop the SAP Lens service or application first; nothing was changed.");
            throw;
        }
        File.Move(temporary, target, overwrite: false);
        return new JsonObject
        {
            ["adopted"] = true, ["database"] = target, ["kept"] = legacy, ["sha256"] = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(target))),
            ["migrations"] = before["migrations"]!.DeepClone(), ["tables"] = before["tables"]!.DeepClone(),
        };
    }

    public static JsonObject BackupLocal(string data, string folder, DateTimeOffset now)
    {
        if (!Path.IsPathFullyQualified(folder)) throw new InvalidOperationException("--backup-local needs an absolute folder.");
        var host = BackupKeys.Host(data) ?? throw new BackupException("Configure the host backup key first (--backup-key create|use); pre-deployment backups are always encrypted.");
        Directory.CreateDirectory(folder);
        var target = Path.Combine(folder, $"authlens-{now.UtcDateTime:yyyyMMdd'T'HHmmss'Z'}-{Guid.NewGuid().ToString("N")[..8]}.slbak");
        var (sha, size, manifest) = ApplicationBackups.WriteArchive(data, target, "", host, "pre-deployment", now);   // verified by decryption before it is kept
        return new JsonObject
        {
            ["file"] = target, ["sha256"] = sha, ["size"] = size, ["key_fingerprint"] = BackupKeys.Fingerprint(host), ["created"] = manifest["created"]?.DeepClone(),
            ["files"] = manifest["files"]!.AsArray().Count, ["migrations"] = manifest["migrations"]?.DeepClone(), ["accounts"] = manifest["accounts"]?.DeepClone(),
        };
    }

    public static JsonObject BackupVerify(string data, string file)
    {
        if (!Path.IsPathFullyQualified(file) || !File.Exists(file)) throw new InvalidOperationException("--backup-verify needs an existing archive path.");
        var host = BackupKeys.Host(data) ?? throw new BackupException("The host backup key is not configured for this data directory.");
        var work = Path.Combine(Path.GetTempPath(), "authlens-verify-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(work);
        try
        {
            var zip = Path.Combine(work, "payload.zip");
            using (var input = File.OpenRead(file))
            using (var output = new FileStream(zip, FileMode.CreateNew, FileAccess.Write))
                BackupArchive.Unseal(input, output, "", host);
            var manifest = ApplicationBackups.Extract(zip, Path.Combine(work, "staged"), KnownMigrations());
            SqliteConnection.ClearAllPools();
            return new JsonObject
            {
                ["file"] = file, ["sha256"] = Digests.File(file), ["verified"] = true, ["created"] = manifest["created"]?.DeepClone(), ["version"] = manifest["version"]?.DeepClone(),
                ["files"] = manifest["files"]!.AsArray().Count, ["accounts"] = manifest["accounts"]?.DeepClone(),
            };
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            try { Directory.Delete(work, true); } catch (IOException) { }
        }
    }
}

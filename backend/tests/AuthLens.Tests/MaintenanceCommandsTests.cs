using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using AuthLens.Api;
using AuthLens.Application.Backups;
using AuthLens.Persistence;

namespace AuthLens.Tests;

/// <summary>The local maintenance commands the Windows deployment relies on: schema compatibility (decides whether a rollback to the previous release
/// is safe) and the encrypted pre-deployment backup taken while the server keeps running, with its independent verification.</summary>
public sealed class MaintenanceCommandsTests : IAsyncLifetime
{
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-maintenance-").FullName;
    private readonly string _token = HostSettings.NewToken();
    private WebApplication _app = null!;
    private string Data => Path.Combine(_root, "data");

    public async Task InitializeAsync()
    {
        _app = AuthLensHost.Build(new HostSettings { DataDirectory = Data, Port = 0, AccessToken = _token, JsonConsoleLogging = false, PrincipalName = "operator", Mode = HostMode.Desktop });
        await _app.StartAsync();
    }

    public async Task DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    [Fact]
    public async Task Packaged_server_issues_local_activation_and_recovery_codes_without_starting_a_host()
    {
        var data = Directory.CreateDirectory(Path.Combine(_root, "local-admin")).FullName;
        Assert.True(MaintenanceCommands.Handles(["--accounts-code"]));
        var activation = MaintenanceCommands.AdministratorCode(data, null);
        Assert.Equal("bootstrap", (string)activation["purpose"]!);
        var store = new AuthLens.Application.Accounts.AccountStore(AuthLens.Application.Accounts.AccountStore.For(data), TimeProvider.System);
        await store.CompleteAsync((string)activation["code"]!, "admin", "Synthetic administrator", "Synthetic local password 123!", false);
        Assert.Throws<AuthLens.Application.Accounts.AuthException>(() => MaintenanceCommands.AdministratorCode(data, null));
        Assert.Equal("recovery", (string)MaintenanceCommands.AdministratorCode(data, "admin")["purpose"]!);
        var missing = Path.Combine(_root, "unselected-data");
        Assert.Throws<InvalidOperationException>(() => MaintenanceCommands.AdministratorCode(missing, null));
        Assert.False(Directory.Exists(missing));
    }

    [Fact]
    public async Task Fingerprint_data_is_read_only_deterministic_free_of_account_content_and_detects_changes()
    {
        var data = Directory.CreateDirectory(Path.Combine(_root, "fingerprint")).FullName;
        await using (var host = AuthLensHost.Build(new HostSettings { DataDirectory = data, Port = 0, AccessToken = HostSettings.NewToken(), JsonConsoleLogging = false, PrincipalName = "operator", Mode = HostMode.Desktop }))
        { await host.StartAsync(); await host.StopAsync(); }
        var activation = MaintenanceCommands.AdministratorCode(data, null);
        var store = new AuthLens.Application.Accounts.AccountStore(AuthLens.Application.Accounts.AccountStore.For(data), TimeProvider.System);
        await store.CompleteAsync((string)activation["code"]!, "fp.admin", "Synthetic fingerprint administrator", "Synthetic local password 123!", false);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        static string Hash(string path) { using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(s)); }
        var files = Directory.GetFiles(data, "*.sqlite3*", SearchOption.AllDirectories).Where(f => !f.EndsWith("-shm", StringComparison.Ordinal)).ToDictionary(f => f, Hash);

        var first = MaintenanceCommands.FingerprintData(data);
        var second = MaintenanceCommands.FingerprintData(data);
        Assert.Equal(first.ToJsonString(), second.ToJsonString());
        foreach (var file in files.Keys) Assert.Equal(files[file], Hash(file));              // originals never opened for writing
        var application = first["stores"]!["authlens.sqlite3"]!;
        Assert.Equal("ok", (string)application["integrity"]!);
        Assert.Equal(0, (int)application["foreign_key_violations"]!);
        var accounts = first["stores"]!["security/accounts.sqlite3"]!;
        Assert.Equal(1, (long)accounts["users"]!);
        var text = first.ToJsonString();
        Assert.DoesNotContain("fp.admin", text, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Synthetic", text, StringComparison.OrdinalIgnoreCase);

        using (var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={new DatabaseOptions { DataDirectory = data }.DatabasePath};Pooling=False"))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            command.CommandText = "UPDATE __EFMigrationsHistory SET ProductVersion = ProductVersion || '-probe'";
            Assert.True(command.ExecuteNonQuery() > 0);
        }
        var changed = MaintenanceCommands.FingerprintData(data);
        Assert.NotEqual((string)application["tables"]!["__EFMigrationsHistory"]!["sha256"]!, (string)changed["stores"]!["authlens.sqlite3"]!["tables"]!["__EFMigrationsHistory"]!["sha256"]!);
        Assert.Equal((string)accounts["tables"]!["users"]!["sha256"]!, (string)changed["stores"]!["security/accounts.sqlite3"]!["tables"]!["users"]!["sha256"]!);
        Assert.Throws<InvalidOperationException>(() => MaintenanceCommands.FingerprintData(Path.Combine(_root, "missing-fingerprint")));
    }

    [Fact]
    public void Schema_info_reports_known_applied_and_newer_migrations_without_writing()
    {
        var missing = MaintenanceCommands.SchemaInfo(Path.Combine(_root, "nothing"));
        Assert.False((bool)missing["database_exists"]!);
        Assert.False(Directory.Exists(Path.Combine(_root, "nothing")));                          // never creates anything
        var info = MaintenanceCommands.SchemaInfo(Data);
        Assert.True((bool)info["compatible"]!);
        Assert.Equal(info["known"]!.ToJsonString(), info["applied"]!.ToJsonString());
        Assert.Empty(info["pending"]!.AsArray());

        // A database a newer build migrated: this build reports it as incompatible (a rollback to it would be unsafe).
        using (var db = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={Path.Combine(Data, ApplicationBackups.DatabaseEntry)};Pooling=False"))
        {
            db.Open();
            using var command = db.CreateCommand();
            command.CommandText = "INSERT INTO __EFMigrationsHistory VALUES ('29991231000000_FromTheFuture', '99.0')";
            command.ExecuteNonQuery();
        }
        var newer = MaintenanceCommands.SchemaInfo(Data);
        Assert.False((bool)newer["compatible"]!);
        Assert.Equal(["29991231000000_FromTheFuture"], newer["unknown_applied"]!.AsArray().Select(m => (string)m!));
    }

    [Fact]
    public async Task Directory_migration_rebases_only_verified_private_upload_copies_and_preserves_original_data()
    {
        var name = "roles-0123456789abcdef.csv";
        var upload = Path.Combine(Data, "sources", name);
        Directory.CreateDirectory(Path.GetDirectoryName(upload)!);
        File.WriteAllText(upload, "FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE\nMM,ZC:SYN,Synthetic,ZS:SYN,Synthetic,,ZS:SYN\n");
        var external = Path.Combine(_root, "external-users.csv");
        File.WriteAllText(external, "USERNAME,ROLE_NAME\nSYNTHETIC,ZC:SYN\n");
        var settings = _app.Services.GetRequiredService<V1Settings>();
        using var client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
        client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
        client.DefaultRequestHeaders.Add("Origin", client.BaseAddress.GetLeftPart(UriPartial.Authority));
        foreach (var (source, file) in new[] { ("roles", upload), ("users", external) })
        {
            var revision = (int)(await settings.GetAsync(default))["revision"]!;
            var selected = await client.PostAsJsonAsync($"/api/data-sources/{source}/select", new { path = file, mode = "static", revision });
            Assert.True(selected.IsSuccessStatusCode, await selected.Content.ReadAsStringAsync());
        }
        var original = await settings.GetAsync(default);
        var backup = await _app.Services.GetRequiredService<DatabaseMaintenance>().BackupAsync(BackupKind.Manual, "synthetic offline copy", recordInDatabase: false);
        var archive = Path.Combine(_app.Services.GetRequiredService<DatabaseOptions>().BackupDirectory, backup.FileName);
        string Copy(string label, string bytes)
        {
            var copy = Directory.CreateDirectory(Path.Combine(_root, label)).FullName;
            Directory.CreateDirectory(Path.Combine(copy, "sources"));
            File.Copy(archive, Path.Combine(copy, ApplicationBackups.DatabaseEntry));
            File.WriteAllText(Path.Combine(copy, "sources", name), bytes);
            return copy;
        }
        static string Hash(string data) => Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(Path.Combine(data, ApplicationBackups.DatabaseEntry))));
        static (JsonObject Settings, int Revision, long Records) Read(string data)
        {
            using var connection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={Path.Combine(data, ApplicationBackups.DatabaseEntry)};Mode=ReadOnly;Pooling=False");
            connection.Open(); using var command = connection.CreateCommand();
            command.CommandText = "SELECT Json,Revision FROM Settings WHERE Id=1";
            JsonObject json; int revision;
            using (var reader = command.ExecuteReader()) { Assert.True(reader.Read()); json = JsonNode.Parse(reader.GetString(0))!.AsObject(); revision = reader.GetInt32(1); }
            command.CommandText = "SELECT COUNT(*) FROM DatasetRecords";
            return (json, revision, (long)command.ExecuteScalar()!);
        }
        var copy = Copy("copy", File.ReadAllText(upload));
        var before = Read(copy); Assert.True(before.Records > 0);
        Assert.True(MaintenanceCommands.Handles(["--rebase-upload-paths"]));
        Assert.Equal(0, MaintenanceCommands.Run(["--rebase-upload-paths", Data, "--data-dir", copy, "--migration-copy", "--expected-db-sha", Hash(copy)]));
        var after = Read(copy);
        Assert.Equal(Path.Combine(copy, "sources", name), (string)after.Settings["data_csv_path"]!);
        Assert.Equal(external, (string)after.Settings["user_csv_path"]!);
        Assert.Equal((before.Revision + 1, before.Records), (after.Revision, after.Records));
        Assert.Equal(original.ToJsonString(), (await settings.GetAsync(default)).ToJsonString());
        var unchanged = Hash(copy);
        Assert.Equal(0, (int)MaintenanceCommands.RebaseUploadedPaths(copy, Data, unchanged)["rebased"]!);
        Assert.Equal(unchanged, Hash(copy));
        Assert.Throws<InvalidOperationException>(() => MaintenanceCommands.RebaseUploadedPaths(Data, Data, unchanged));
        Assert.Throws<InvalidOperationException>(() => MaintenanceCommands.RebaseUploadedPaths(copy, Data, new string('0', 64)));
        Assert.Equal(unchanged, Hash(copy));
        var tampered = Copy("tampered", "different copied bytes"); var tamperedHash = Hash(tampered);
        Assert.Throws<InvalidOperationException>(() => MaintenanceCommands.RebaseUploadedPaths(tampered, Data, tamperedHash));
        Assert.Equal(tamperedHash, Hash(tampered));
        Assert.Equal(upload, (string)Read(tampered).Settings["data_csv_path"]!);
        Assert.Equal(3, MaintenanceCommands.Run(["--rebase-upload-paths", Data, "--data-dir", tampered, "--expected-db-sha", tamperedHash]));
        var missing = Copy("missing-source-copy", File.ReadAllText(upload));
        File.Delete(upload); File.Delete(Path.Combine(missing, "sources", name));
        Assert.Equal(1, (int)MaintenanceCommands.RebaseUploadedPaths(missing, Data, Hash(missing))["rebased"]!);
        Assert.Equal(before.Records, Read(missing).Records); // missing CSVs never erase immutable imported records
    }

    [Fact]
    public async Task Inspection_checks_private_copies_and_leaves_source_files_unchanged()
    {
        // Quiesce this fixture's background retention/jobs before asserting an exact inventory.
        // The leased SQLite connection below still reproduces live WAL/SHM locking on Windows.
        await _app.StopAsync();
        // Other parallel host fixtures clear pooled SQLite connections on shutdown. Keep a leased,
        // non-pooled source connection alive so that their cleanup cannot checkpoint away our WAL/SHM.
        using var sourceConnection = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={Path.Combine(Data, ApplicationBackups.DatabaseEntry)};Pooling=False");
        sourceConnection.Open();
        using (var settings = sourceConnection.CreateCommand())
        {
            settings.CommandText = "INSERT OR REPLACE INTO Settings (Id,Revision,Json,UpdatedUtc,UpdatedBy) VALUES (1,1,$json,'2026-11-18','synthetic')";
            settings.Parameters.AddWithValue("$json", new JsonObject { ["data_csv_path"] = Path.Combine(_root, "external", "roles.csv") }.ToJsonString());
            settings.ExecuteNonQuery();
        }
        var files = Directory.GetFiles(Data, "*", SearchOption.AllDirectories);
        static string Hash(string path)
        {
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(stream));
        }
        var before = files.Where(f => !f.EndsWith("-shm", StringComparison.Ordinal)).ToDictionary(f => f, Hash);
        var shmBefore = files.Where(f => f.EndsWith("-shm", StringComparison.Ordinal)).ToDictionary(f => f, File.GetLastWriteTimeUtc);
        var inspection = MaintenanceCommands.InspectData(Data);
        Assert.True((bool)inspection["ok"]!);
        Assert.NotEmpty(inspection["databases"]!.AsArray());
        Assert.Contains("rebase-upload-paths-v1", inspection["capabilities"]!.AsArray().Select(c => (string)c!));
        Assert.Equal(Path.Combine(_root, "external", "roles.csv"), (string)inspection["source_paths"]!["data_csv_path"]!);
        Assert.Equal(files.Select(f => Path.GetRelativePath(Data, f)).Order(), Directory.GetFiles(Data, "*", SearchOption.AllDirectories).Select(f => Path.GetRelativePath(Data, f)).Order());
        foreach (var file in before.Keys) Assert.Equal(before[file], Hash(file));
        foreach (var file in shmBefore.Keys) Assert.Equal(shmBefore[file], File.GetLastWriteTimeUtc(file));
        Assert.Throws<InvalidOperationException>(() => MaintenanceCommands.InspectData(Path.Combine(_root, "missing")));
        Assert.False(Directory.Exists(Path.Combine(_root, "missing")));
        var bad = AuthLens.Application.Accounts.AccountStore.For(Data);
        Directory.CreateDirectory(Path.GetDirectoryName(bad)!);
        File.WriteAllText(bad, "not SQLite");
        Assert.Throws<Microsoft.Data.Sqlite.SqliteException>(() => MaintenanceCommands.InspectData(Data));
    }

    [Fact]
    public async Task A_pre_deployment_backup_is_encrypted_verified_and_taken_while_the_server_runs()
    {
        var folder = Path.Combine(_root, "predeploy");
        Assert.Throws<BackupException>(() => MaintenanceCommands.BackupLocal(Data, folder, DateTimeOffset.UtcNow));    // never unencrypted
        Directory.CreateDirectory(Path.Combine(_root, "keys"));
        BackupKeys.Create(Path.Combine(_root, "keys", "host.key"), Data);
        using (var client = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) })
        {
            client.DefaultRequestHeaders.Add(RequestBoundary.TokenHeader, _token);
            client.DefaultRequestHeaders.Add("Origin", client.BaseAddress.GetLeftPart(UriPartial.Authority));
            Assert.True((await client.PostAsJsonAsync("/api/saved-filters", new { name = "Before deployment", view = "users", filters = new { search = "x" } })).IsSuccessStatusCode);
        }
        var backup = MaintenanceCommands.BackupLocal(Data, folder, DateTimeOffset.UtcNow);
        var file = (string)backup["file"]!;
        Assert.True(BackupArchive.IsV2(File.ReadAllBytes(file).AsSpan(0, 8)));
        var verified = MaintenanceCommands.BackupVerify(Data, file);
        Assert.True((bool)verified["verified"]!);
        Assert.Equal((string)backup["sha256"]!, (string)verified["sha256"]!);

        var damaged = file + ".damaged";
        var bytes = File.ReadAllBytes(file);
        bytes[^10] ^= 1;
        File.WriteAllBytes(damaged, bytes);
        Assert.Throws<BackupException>(() => MaintenanceCommands.BackupVerify(Data, damaged));
    }

    [Fact]
    public async Task MigrateDatabase_applies_pending_ReportTemplates_and_multiple_migrations_preserving_data_and_review_evidence()
    {
        await _app.StopAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        var dbPath = Path.Combine(Data, ApplicationBackups.DatabaseEntry);

        // Seed real application settings, saved filter and an immutable review decision row, then roll back
        // the ReportTemplates migration so the database reproduces a pre-RPT-01 installation.
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = """
                INSERT OR REPLACE INTO Settings (Id,Revision,Json,UpdatedUtc,UpdatedBy) VALUES (1,1,'{"organization":"Example Co"}','2026-11-28T00:00:00Z','test');
                INSERT INTO Datasets (Source,Revision,Status,ContentHash,RecordCount,ReportJson,EvaluationJson,CreatedUtc) VALUES ('users',1,'Active','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',1,'{}','{}','2026-11-28T00:00:00Z');
                INSERT INTO ReviewDecisions (DatasetId,SubjectType,SubjectKey,Decision,Reviewer,Comment,DecidedUtc,PreviousHash,Hash) VALUES (last_insert_rowid(),'assignment','U1|R1','Keep','reviewer1','evidence preserved','2026-11-28T00:00:00Z','0000000000000000000000000000000000000000000000000000000000000000','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
                DROP TABLE ReportTemplates;
                DELETE FROM __EFMigrationsHistory WHERE MigrationId = '20261129110000_ReportTemplates';
                """;
            cmd.ExecuteNonQuery();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        var before = MaintenanceCommands.SchemaInfo(Data);
        Assert.True((bool)before["compatible"]!);
        Assert.Equal(["20261129110000_ReportTemplates"], before["pending"]!.AsArray().Select(n => (string)n!).ToArray());

        var migrated = MaintenanceCommands.MigrateDatabase(Data);
        Assert.True((bool)migrated["migrated"]!);
        Assert.False((bool)migrated["already_current"]!);
        Assert.True((bool)migrated["integrity_ok"]!);
        Assert.Empty(migrated["pending"]!.AsArray());
        Assert.Equal(["20261129110000_ReportTemplates"], migrated["applied_migrations"]!.AsArray().Select(n => (string)n!).ToArray());

        // Re-running is idempotent
        var again = MaintenanceCommands.MigrateDatabase(Data);
        Assert.False((bool)again["migrated"]!);
        Assert.True((bool)again["already_current"]!);
        Assert.True((bool)again["integrity_ok"]!);

        // Verify ReportTemplates exists AND prior data & immutable review evidence survived untouched
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='ReportTemplates'";
            Assert.Equal(1L, Convert.ToInt64(cmd.ExecuteScalar()));
            cmd.CommandText = "SELECT Decision || '|' || Comment FROM ReviewDecisions WHERE SubjectKey='U1|R1'";
            Assert.Equal("Keep|evidence preserved", (string)cmd.ExecuteScalar()!);
            cmd.CommandText = "SELECT Json FROM Settings WHERE Id=1";
            Assert.Contains("Example Co", (string)cmd.ExecuteScalar()!);
        }

        // Multiple pending migrations (drop last two migrations + tables)
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = """
                DROP TABLE ReportTemplates;
                DROP TABLE SodDecisionEvents;
                DROP TABLE SodEvidenceSnapshots;
                DELETE FROM __EFMigrationsHistory WHERE MigrationId IN ('20261129110000_ReportTemplates','20261116122120_SodDecisionEvents');
                """;
            cmd.ExecuteNonQuery();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        var multi = MaintenanceCommands.MigrateDatabase(Data);
        Assert.True((bool)multi["migrated"]!);
        Assert.True((bool)multi["integrity_ok"]!);
        Assert.Equal(2, multi["applied_migrations"]!.AsArray().Count);
        Assert.Empty(multi["pending"]!.AsArray());
    }

    [Fact]
    public async Task MigrateDatabase_refuses_unknown_newer_migrations_and_locked_database()
    {
        await _app.StopAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        var dbPath = Path.Combine(Data, ApplicationBackups.DatabaseEntry);

        // Exclusive lock held by another connection -> refused (exit 3)
        using (var lockConn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            lockConn.Open();
            using var tx = lockConn.BeginTransaction(deferred: false);
            using var writeCmd = lockConn.CreateCommand();
            writeCmd.Transaction = tx;
            writeCmd.CommandText = "INSERT OR REPLACE INTO Settings (Id,Revision,Json,UpdatedUtc,UpdatedBy) VALUES (1,2,'{}','2026-11-29T00:00:00Z','lock')";
            writeCmd.ExecuteNonQuery();
            Assert.Equal(3, MaintenanceCommands.Run(["--migrate-database", "--data-dir", Data]));
            tx.Rollback();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        // Unknown future migration -> refused (exit 3)
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "INSERT INTO __EFMigrationsHistory (MigrationId, ProductVersion) VALUES ('20991231235959_Future', '9.0.0')";
            cmd.ExecuteNonQuery();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        Assert.Equal(3, MaintenanceCommands.Run(["--migrate-database", "--data-dir", Data]));
    }

    [Fact]
    public async Task RestoreLocal_restores_verified_pre_migration_backup_cleaning_wal_shm_and_refuses_tampering()
    {
        await _app.StopAsync();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        var dbPath = Path.Combine(Data, ApplicationBackups.DatabaseEntry);
        var backupFolder = Path.Combine(_root, "predeploy");
        Directory.CreateDirectory(Path.Combine(_root, "keys"));
        BackupKeys.Create(Path.Combine(_root, "keys", "host.key"), Data);

        // Prepare pre-RPT-01 database with preserved evidence
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = """
                INSERT OR REPLACE INTO Settings (Id,Revision,Json,UpdatedUtc,UpdatedBy) VALUES (1,1,'{"sentinel":"pre-migration"}','2026-11-28T00:00:00Z','test');
                DROP TABLE ReportTemplates;
                DELETE FROM __EFMigrationsHistory WHERE MigrationId = '20261129110000_ReportTemplates';
                """;
            cmd.ExecuteNonQuery();
        }
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        var backup = MaintenanceCommands.BackupLocal(Data, backupFolder, DateTimeOffset.UtcNow);
        var archiveFile = (string)backup["file"]!;
        var archiveSha = (string)backup["sha256"]!;
        Assert.True((bool)MaintenanceCommands.BackupVerify(Data, archiveFile)["verified"]!);

        // Migrate forward and create WAL/SHM sidecars + new data
        Assert.True((bool)MaintenanceCommands.MigrateDatabase(Data)["migrated"]!);
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = """
                PRAGMA journal_mode = WAL;
                INSERT INTO ReportTemplates (Id,Scope,OwnerId,ReportId,Dataset,Name,NameKey,Description,SchemaVersion,ConfigJson,CreatedUtc,ModifiedUtc,CreatedBy,ModifiedBy)
                VALUES ('t1','personal','local','sod_risk_summary','risk_summary','Temp','temp','',1,'{}','2026-11-29T00:00:00Z','2026-11-29T00:00:00Z','local','local');
                """;
            cmd.ExecuteNonQuery();
        }
        // Leave synthetic WAL/SHM files to prove RestoreLocal cleans all SQLite sidecars
        if (!File.Exists(dbPath + "-wal")) File.WriteAllBytes(dbPath + "-wal", [1, 2, 3]);
        if (!File.Exists(dbPath + "-shm")) File.WriteAllBytes(dbPath + "-shm", [4, 5, 6]);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        // Refuses wrong expected SHA-256 without touching database
        Assert.Equal(3, MaintenanceCommands.Run(["--restore-local", archiveFile, "--expected-sha256", new string('0', 64), "--data-dir", Data]));
        Assert.Empty(MaintenanceCommands.SchemaInfo(Data)["pending"]!.AsArray());

        // Restore verified pre-migration backup
        var restored = MaintenanceCommands.RestoreLocal(Data, archiveFile, archiveSha, DateTimeOffset.UtcNow);
        Assert.True((bool)restored["restored"]!);
        Assert.True((bool)restored["integrity_ok"]!);
        Assert.False(File.Exists(dbPath + "-wal"));
        Assert.False(File.Exists(dbPath + "-shm"));
        Assert.True(Directory.Exists((string)restored["preserved_failed_data"]!));
        Assert.True(File.Exists(Path.Combine((string)restored["preserved_failed_data"]!, ApplicationBackups.DatabaseEntry)));

        // Restored database is back at pre-RPT-01 schema with original sentinel intact
        var afterSchema = MaintenanceCommands.SchemaInfo(Data);
        Assert.Equal(["20261129110000_ReportTemplates"], afterSchema["pending"]!.AsArray().Select(n => (string)n!).ToArray());
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "SELECT Json FROM Settings WHERE Id=1";
            Assert.Contains("pre-migration", (string)cmd.ExecuteScalar()!);
        }
    }
}

using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using AuthLens.Api;
using AuthLens.Application.Accounts;

namespace AuthLens.Tests;

/// <summary>Port of the v1 account tests (test_auth_store.py, test_auth_provisioning.py, test_session_auth_api.py): verifier compatibility with
/// argon2-cffi, activation, sessions, CSRF, roles, credential versions, last-administrator protection, throttling, resets, audit hygiene, and the
/// HTTP boundary with per-user attribution. Synthetic accounts and temporary directories only.</summary>
public sealed class AccountsTests : IDisposable
{
    private const string Password = "Synthetic HTTP password 123!";
    // Written by Python argon2-cffi PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2) for "Correct horse battery 1".
    private const string PythonVerifier = "$argon2id$v=19$m=65536,t=3,p=2$d0afxEn9t+YX3vkt2Xe+hQ$29MRHuM2oRTyLUlQlbtusbHYJ6T4N1Kvi+dlMEu60oI";
    private readonly string _root = Directory.CreateTempSubdirectory("saplens-accounts-").FullName;

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(_root, true); } catch (IOException) { }
    }

    private (AccountStore Store, FakeTimeProvider Clock) NewStore()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var store = new AccountStore(AccountStore.For(Path.Combine(_root, Guid.NewGuid().ToString("N"))), clock);
        store.Prepare();
        return (store, clock);
    }

    private static async Task<Principal> Bootstrap(AccountStore store, string username = "admin")
    {
        var (code, _, purpose) = await store.IssueAsync();
        Assert.Equal("bootstrap", purpose);
        await store.CompleteAsync(code, username, "Admin", Password, recovery: false);
        return (await store.LoginAsync(username, Password, "fixture")).Principal;
    }

    [Fact]
    public async Task Inactivity_expiry_ignores_passive_reads_honours_activity_and_explicit_continue_and_never_extends_the_absolute_lifetime()
    {
        var (store, clock) = NewStore();
        var admin = await Bootstrap(store);
        await store.UpdatePolicyAsync(admin, 0, idle: 600, absolute: 3600);
        var (_, token, _) = await store.LoginAsync("admin", Password, "browser");
        var principal = await store.SessionAsync(token);
        var timing = await store.SessionTimingAsync(principal);
        Assert.Equal(600L, timing["idle_seconds"]);
        Assert.Equal(120L, timing["warning_seconds"]);                                          // a fifth of 10 minutes
        Assert.Equal("inactivity", timing["reason"]);

        // Background polling every few minutes for longer than the idle lifetime does not keep the session alive.
        for (var i = 0; i < 4; i++) { clock.Advance(TimeSpan.FromSeconds(140)); await store.SessionAsync(token, touch: false); }
        clock.Advance(TimeSpan.FromSeconds(41));                                                // 601 s without activity
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(token, touch: false))).Status);
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(token))).Status);   // and cannot be revived
        await Assert.ThrowsAsync<AuthException>(() => store.ContinueSessionAsync(principal));

        // User activity and the explicit continue move the inactivity clock.
        var (_, second, _) = await store.LoginAsync("admin", Password, "browser");
        var active = await store.SessionAsync(second);
        clock.Advance(TimeSpan.FromSeconds(500)); await store.SessionAsync(second);              // activity at 500 s
        clock.Advance(TimeSpan.FromSeconds(500)); await store.SessionAsync(second, touch: false);  // still valid at 1000 s
        clock.Advance(TimeSpan.FromSeconds(90));
        var continued = await store.ContinueSessionAsync(active);
        Assert.Equal((double)continued["now"]! + 600, (double)continued["idle_expires_at"]!, 3);
        var created = (double)continued["absolute_expires_at"]!;

        // The absolute lifetime is never extended by activity or continuation.
        for (var i = 0; i < 5; i++) { clock.Advance(TimeSpan.FromSeconds(420)); await store.ContinueSessionAsync(active); }   // 1090 + 2100 s < 3600 s
        Assert.Equal(created, (double)(await store.SessionTimingAsync(active))["absolute_expires_at"]!, 3);
        clock.Advance(TimeSpan.FromSeconds(3600));
        await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(second));
        Assert.Equal(60, AccountStore.WarningSeconds(300));
        Assert.Equal(300, AccountStore.WarningSeconds(28800));
        await Assert.ThrowsAsync<AuthException>(() => store.UpdatePolicyAsync(admin, 1, idle: 100, absolute: 3600));     // invalid values refused
        await Assert.ThrowsAsync<AuthException>(() => store.UpdatePolicyAsync(admin, 1, idle: 7200, absolute: 3600));
    }

    [Fact]
    public async Task Passive_activity_header_applies_only_to_reads_over_http_and_session_endpoints_report_and_continue()
    {
        await using var server = await StartServer();
        var admin = await Bootstrap(server.Store);
        await server.Post("/api/auth/login", new { username = "admin", password = Password });
        using var passive = new HttpRequestMessage(HttpMethod.Get, "/api/auth/session");
        passive.Headers.Add("X-AuthLens-Activity", "passive");
        var timing = JsonNode.Parse(await (await server.Client.SendAsync(passive)).Content.ReadAsStringAsync())!;
        Assert.Equal("inactivity", (string)timing["reason"]!);
        Assert.True((double)timing["expires_at"]! > (double)timing["now"]!);
        var continued = await server.Post("/api/auth/session/continue", new { });
        Assert.Equal(HttpStatusCode.OK, continued.StatusCode);
        Assert.NotNull(JsonNode.Parse(await continued.Content.ReadAsStringAsync())!["idle_expires_at"]);
        _ = admin;
    }

    [Fact]
    public async Task Host_file_browsing_and_folder_approval_require_administration()
    {
        await using var server = await StartServer();
        var admin = await Bootstrap(server.Store);
        await server.Store.CreateUserAsync(admin, "reviewer", "Reviewer", "reviewer", Password);
        await server.Post("/api/auth/login", new { username = "reviewer", password = Password });
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.GetAsync("/api/server/sources/browse")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.GetAsync("/api/server/sources/browse?path=C%3A%5CExports")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.GetAsync("/api/server/sources/roots")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/server/sources/roots", new { path = @"C:\Exports", approve_folder_access = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Delete("/api/server/sources/roots?path=C%3A%5CExports", new { })).StatusCode);
        await server.Post("/api/auth/logout");
        await server.Post("/api/auth/login", new { username = "admin", password = Password });
        var adminRoots = JsonNode.Parse(await server.Client.GetStringAsync("/api/server/sources/roots"))!.AsObject();
        Assert.NotNull(adminRoots["host"]);
        Assert.NotNull(adminRoots["dependencies"]);
    }

    [Fact]
    public async Task Personal_theme_is_independent_for_reviewers_and_persists_across_sessions_and_store_restart()
    {
        var (store, clock) = NewStore();
        var admin = await Bootstrap(store);
        await store.CreateUserAsync(admin, "reviewer", "Reviewer", "reviewer", Password);
        var reviewer = (await store.LoginAsync("reviewer", Password, "browser-one")).Principal;
        Assert.Null((await store.MeAsync(reviewer))["theme"]);
        await store.SetThemeAsync(admin, "dark");
        await store.SetThemeAsync(reviewer, "light");
        var other = (await store.LoginAsync("reviewer", Password, "browser-two")).Principal;
        Assert.Equal("light", (await store.MeAsync(other))["theme"]);
        Assert.Equal("dark", (await store.MeAsync(admin))["theme"]);
        Assert.DoesNotContain("admin", (string[])(await store.MeAsync(reviewer))["permissions"]!);
        Assert.Contains("profile", (string[])(await store.MeAsync(reviewer))["permissions"]!);
        await store.LogoutAsync(reviewer);
        var restarted = new AccountStore(store.StorePath, clock); restarted.Prepare();
        reviewer = (await restarted.LoginAsync("reviewer", Password, "browser-three")).Principal;
        Assert.Equal("light", (await restarted.MeAsync(reviewer))["theme"]);
        await restarted.SetThemeAsync(reviewer, "system");
        Assert.Equal("system", (await store.MeAsync(other))["theme"]);
        await restarted.SetThemeAsync(reviewer, "default");
        Assert.Null((await store.MeAsync(other))["theme"]);
        await Assert.ThrowsAsync<AuthException>(() => restarted.SetThemeAsync(reviewer, "invalid"));
    }

    [Fact]
    public async Task Personal_theme_http_uses_only_authenticated_identity_and_rejects_target_account_fields()
    {
        await using var server = await StartServer();
        var admin = await Bootstrap(server.Store);
        await server.Store.CreateUserAsync(admin, "reviewer", "Reviewer", "reviewer", Password);
        await server.Post("/api/auth/login", new { username = "reviewer", password = Password });
        var me = JsonNode.Parse(await server.Client.GetStringAsync("/api/auth/me"))!;
        var presentation = JsonNode.Parse(await server.Client.GetStringAsync("/api/presentation"))!;
        Assert.Equal((string?)presentation["settings"]!["theme"], (string?)me["default_theme"]);
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/preferences/theme", new { theme = "light" })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await server.Post("/api/auth/preferences/theme", new { theme = "dark", user_id = admin.Id })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/configuration/theme", new { theme = "dark" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/refresh")).StatusCode);
        Assert.Null((await server.Store.MeAsync(admin))["theme"]);
    }

    [Fact]
    public async Task Recovery_copy_authorization_requires_password_and_expires_is_session_bound_and_single_use()
    {
        var (store, clock) = NewStore();
        var admin = await Bootstrap(store);
        await Assert.ThrowsAsync<AuthException>(() => store.IssueBackupVerificationAsync(admin, "wrong"));
        var code = await store.IssueBackupVerificationAsync(admin, Password);
        var other = (await store.LoginAsync("admin", Password, "another-client")).Principal;
        await Assert.ThrowsAsync<AuthException>(() => store.ConsumeBackupVerificationAsync(other, code));
        await store.ConsumeBackupVerificationAsync(admin, code);
        await Assert.ThrowsAsync<AuthException>(() => store.ConsumeBackupVerificationAsync(admin, code));
        var expired = await store.IssueBackupVerificationAsync(admin, Password);
        clock.Advance(TimeSpan.FromMinutes(6));
        await Assert.ThrowsAsync<AuthException>(() => store.ConsumeBackupVerificationAsync(admin, expired));
        var audit = System.Text.Json.JsonSerializer.Serialize(await store.AuditAsync(admin, 100));
        Assert.Contains("backup.reauthenticated", audit);
        Assert.DoesNotContain(code, audit); Assert.DoesNotContain(Password, audit);
    }

    [Fact]
    public async Task Recovery_copy_http_verification_requires_csrf_current_password_and_one_use_proof()
    {
        await using var server = await StartServer();
        await Bootstrap(server.Store);
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/login", new { username = "admin", password = Password })).StatusCode);
        var data = server.App.Services.GetRequiredService<AuthLens.Persistence.DatabaseOptions>().DataDirectory;
        var file = Path.Combine(_root, "host-" + Guid.NewGuid().ToString("N") + ".key");
        AuthLens.Application.Backups.BackupKeys.Create(file, data);
        var recovery = File.ReadAllText(file).Trim();
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/backups/key/verify", new { recovery_key = recovery })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/auth/backup-reauth", new { current_password = Password }, csrf: false)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await server.Post("/api/auth/backup-reauth", new { current_password = "wrong" })).StatusCode);
        var issued = await server.Post("/api/auth/backup-reauth", new { current_password = Password });
        Assert.Equal(HttpStatusCode.OK, issued.StatusCode);
        var proof = (string)JsonNode.Parse(await issued.Content.ReadAsStringAsync())!["code"]!;
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/backups/key/verify", new { recovery_key = recovery, reauth_code = proof })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/backups/key/verify", new { recovery_key = recovery, reauth_code = proof })).StatusCode);
        var status = await server.Client.GetStringAsync("/api/backups");
        Assert.True((bool)JsonNode.Parse(status)!["key_provider"]!["escrow_verified"]!);
        Assert.DoesNotContain(recovery, status); Assert.DoesNotContain(file, status);
        var created = JsonNode.Parse(await (await server.Post("/api/backups/create")).Content.ReadAsStringAsync())!;
        var archive = await server.Client.GetByteArrayAsync($"/api/backups/{(string)created["id"]!}/download");
        var payload = Path.Combine(_root, "accounts-snapshot.zip");
        using (var output = File.Create(payload))
            AuthLens.Application.Backups.BackupArchive.Unseal(new MemoryStream(archive), output, "", AuthLens.Application.Backups.BackupKeys.Host(data));
        var extracted = Path.Combine(_root, "accounts-snapshot");
        AuthLens.Application.Backups.ApplicationBackups.Extract(payload, extracted, MaintenanceCommands.KnownMigrations());
        using var copy = new SqliteConnection($"Data Source={Path.Combine(extracted, "security", "accounts.sqlite3")};Mode=ReadOnly;Pooling=False");
        copy.Open(); using var command = copy.CreateCommand();
        command.CommandText = "SELECT (SELECT COUNT(*) FROM sessions) + (SELECT COUNT(*) FROM one_time)";
        Assert.Equal(0L, command.ExecuteScalar());
        Assert.Equal(HttpStatusCode.OK, (await server.Client.GetAsync("/api/auth/me")).StatusCode); // the live session is unchanged
    }

    [Fact]
    public void Verifiers_interoperate_with_python_argon2_and_v1_pbkdf2()
    {
        Assert.True(Passwords.Verify(PythonVerifier, "Correct horse battery 1"));
        Assert.False(Passwords.Verify(PythonVerifier, "Correct horse battery 2"));
        Assert.False(Passwords.NeedsRehash(PythonVerifier));
        var own = Passwords.Hash("Correct horse battery 1");
        Assert.StartsWith("$argon2id$v=19$m=65536,t=3,p=2$", own);
        Assert.True(Passwords.Verify(own, "Correct horse battery 1"));
        Assert.True(Passwords.NeedsRehash("$argon2id$v=19$m=32768,t=2,p=1$d0afxEn9t+YX3vkt2Xe+hQ$29MRHuM2oRTyLUlQlbtusbHYJ6T4N1Kvi+dlMEu60oI"));
        var salt = new byte[32];
        var hash = System.Security.Cryptography.Rfc2898DeriveBytes.Pbkdf2("Legacy password 123"u8.ToArray(), salt, 600_000, System.Security.Cryptography.HashAlgorithmName.SHA256, 32);
        var legacy = "pbkdf2:" + System.Text.Json.JsonSerializer.Serialize(new { iterations = 600_000, salt = Convert.ToBase64String(salt), hash = Convert.ToBase64String(hash) });
        Assert.True(Passwords.Verify(legacy, "Legacy password 123"));
        Assert.False(Passwords.Verify(legacy.Replace("600000", "1000"), "Legacy password 123"));
        Assert.Throws<AuthException>(() => Passwords.Hash("short"));
        Assert.False(Passwords.Verify(PythonVerifier, new string('x', 1025)));
    }

    [Fact]
    public async Task Activation_is_single_use_and_closes_setup_atomically()
    {
        var (store, _) = NewStore();
        Assert.True((bool)(await store.StateAsync())["setup_required"]!);
        Assert.Equal("invalid_activation", (await Assert.ThrowsAsync<AuthException>(() => store.CompleteAsync(new string('x', 43), "admin", "Admin", Password, false))).Code);
        var (code, _, _) = await store.IssueAsync();
        Assert.Equal("invalid_username", (await Assert.ThrowsAsync<AuthException>(() => store.CompleteAsync(code, "bad name", "Admin", Password, false))).Code);
        await store.CompleteAsync(code, "admin", " Admin ", Password, false);
        Assert.False((bool)(await store.StateAsync())["setup_required"]!);
        Assert.Equal("bootstrap_closed", (await Assert.ThrowsAsync<AuthException>(() => store.IssueAsync())).Code);
        Assert.Equal("invalid_activation", (await Assert.ThrowsAsync<AuthException>(() => store.CompleteAsync(code, "second", "Second", Password, false))).Code);
        // Recovery: local code for an existing administrator; sign-in is blocked until it is used, then the new password works.
        var (recovery, _, purpose) = await store.IssueAsync("admin");
        Assert.Equal("recovery", purpose);
        Assert.Equal("invalid_credentials", (await Assert.ThrowsAsync<AuthException>(() => store.LoginAsync("admin", Password, "c1"))).Code);
        await store.CompleteAsync(recovery, "", "", Password + " new", recovery: true);
        Assert.Equal("Admin", (await store.LoginAsync("admin", Password + " new", "c1")).Principal.DisplayName);
    }

    [Fact]
    public async Task Sessions_csrf_roles_credential_versions_and_last_administrator()
    {
        var (store, clock) = NewStore();
        var admin = await Bootstrap(store);
        var viewer = await store.CreateUserAsync(admin, "viewer", "Viewer", "viewer", Password);
        Assert.Equal("username_exists", (await Assert.ThrowsAsync<AuthException>(() => store.CreateUserAsync(admin, "viewer", "Again", "viewer", Password))).Code);
        var (principal, token, csrf) = await store.LoginAsync("viewer", Password, "client");
        Assert.Equal("viewer", (await store.SessionAsync(token)).Role);
        await store.CsrfAsync(principal, csrf);
        Assert.Equal("csrf_required", (await Assert.ThrowsAsync<AuthException>(() => store.CsrfAsync(principal, "wrong"))).Code);
        Assert.Equal("permission_denied", (await Assert.ThrowsAsync<AuthException>(() => store.UsersAsync(principal))).Code);
        // A role change ends every session of that account.
        var updated = await store.UpdateUserAsync(admin, (string)viewer["id"]!, 0, "reviewer", true, "Viewer");
        Assert.Equal(1L, updated["revision"]);
        Assert.Equal("authentication_required", (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(token))).Code);
        Assert.Equal("stale_user", (await Assert.ThrowsAsync<AuthException>(() => store.UpdateUserAsync(admin, (string)viewer["id"]!, 0, "viewer", true, "Viewer"))).Code);
        Assert.Equal("last_administrator", (await Assert.ThrowsAsync<AuthException>(() => store.UpdateUserAsync(admin, admin.Id, 0, "viewer", true, "Admin"))).Code);
        // Idle timeout (policy 1800 s) and absolute lifetime.
        var (_, idleToken, _) = await store.LoginAsync("viewer", Password, "client");
        clock.Advance(TimeSpan.FromSeconds(1801));
        Assert.Equal("authentication_required", (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(idleToken))).Code);
        var fresh = (await store.LoginAsync("admin", Password, "client")).Principal;
        Assert.Equal("invalid_session_policy", (await Assert.ThrowsAsync<AuthException>(() => store.UpdatePolicyAsync(fresh, 0, 100, 3600))).Code);
        Assert.Equal(1L, (await store.UpdatePolicyAsync(fresh, 0, 600, 3600))["revision"]);
        Assert.Equal("stale_policy", (await Assert.ThrowsAsync<AuthException>(() => store.UpdatePolicyAsync(fresh, 0, 600, 3600))).Code);
    }

    [Fact]
    public async Task Failed_sign_ins_throttle_the_client_and_resets_are_single_use()
    {
        var (store, clock) = NewStore();
        var admin = await Bootstrap(store);
        for (var i = 0; i < 5; i++) await Assert.ThrowsAsync<AuthException>(() => store.LoginAsync("admin", "Wrong password 1234", "attacker"));
        Assert.Equal("temporarily_throttled", (await Assert.ThrowsAsync<AuthException>(() => store.LoginAsync("admin", Password, "attacker"))).Code);
        Assert.Equal("admin", (await store.LoginAsync("admin", Password, "other client")).Principal.Username); // only the failing client is held
        clock.Advance(TimeSpan.FromSeconds(31));
        await store.LoginAsync("admin", Password, "attacker");

        var reviewer = await store.CreateUserAsync(admin, "reviewer", "Reviewer", "reviewer", Password);
        Assert.Equal("use_own_password_change", (await Assert.ThrowsAsync<AuthException>(() => store.IssueResetAsync(admin, admin.Id, 0))).Code);
        var (code, _) = await store.IssueResetAsync(admin, (string)reviewer["id"]!, 0);
        Assert.Equal("invalid_credentials", (await Assert.ThrowsAsync<AuthException>(() => store.LoginAsync("reviewer", Password, "c"))).Code); // pending reset blocks the old password
        await store.CompleteResetAsync(code, Password + " reset", "c");
        Assert.Equal("invalid_reset", (await Assert.ThrowsAsync<AuthException>(() => store.CompleteResetAsync(code, Password + " again", "c"))).Code);
        Assert.Equal("reviewer", (await store.LoginAsync("reviewer", Password + " reset", "c")).Principal.Role);

        // The audit holds operations and public metadata, never verifiers, codes or tokens.
        var audit = await store.AuditAsync((await store.LoginAsync("admin", Password, "c")).Principal, 200);
        var text = System.Text.Json.JsonSerializer.Serialize(audit);
        Assert.Contains("password.reset_requested", text);
        Assert.Contains("session.login_denied", text);
        Assert.DoesNotContain("argon2", text);
        Assert.DoesNotContain(code, text);
    }

    [Fact]
    public async Task Plain_http_from_the_network_is_refused_before_any_credential_is_read()
    {
        var (store, _) = NewStore();
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/auth/login";
        context.Request.Method = "POST";
        context.Connection.RemoteIpAddress = IPAddress.Parse("192.0.2.10");
        var refusal = await V1Auth.AuthorizeAsync(context, store, tokenAuthenticated: false);
        Assert.NotNull(refusal);
        context.Connection.RemoteIpAddress = IPAddress.Loopback;
        Assert.Null(await V1Auth.AuthorizeAsync(context, store, tokenAuthenticated: false));
    }

    [Theory]
    [InlineData("GET", "/api/roles", "read")]
    [InlineData("GET", "/api/presentation", "read")]
    [InlineData("GET", "/api/dashboard", "read")]
    [InlineData("GET", "/api/runtime", "read")]
    [InlineData("GET", "/api/application-info", "read")]
    [InlineData("GET", "/api/configuration", "admin")]
    [InlineData("GET", "/api/data-health", "admin")]
    [InlineData("GET", "/api/data-sources/history", "admin")]
    [InlineData("GET", "/api/employees/status", "admin")]
    [InlineData("GET", "/api/auth/users", "accounts")]
    [InlineData("POST", "/api/auth/password", "profile")]
    [InlineData("POST", "/api/configuration", "admin")]
    [InlineData("POST", "/api/saved-filters", "admin")]
    [InlineData("POST", "/api/account-review/decision/USER1", "review")]
    [InlineData("POST", "/api/sod/periods/p1/transition", "approve")]
    [InlineData("POST", "/api/sod/decisions/assignment", "review")]
    [InlineData("POST", "/api/sod/decisions/acceptance", "review")]
    [InlineData("POST", "/api/sod/decisions/assignment/bulk", "review")]
    [InlineData("POST", "/api/sod/decisions/role", "unknown")]
    [InlineData("GET", "/api/sod/decisions/assignment/history", "read")]
    [InlineData("POST", "/api/storage/lifecycle/rebaseline", "admin")]
    [InlineData("GET", "/api/data-sources/reports/abc", "admin")]
    [InlineData("POST", "/api/refresh", "admin")]
    [InlineData("POST", "/api/branding/preview", "unknown")]
    [InlineData("GET", "/api/branding/logo", "read")]
    [InlineData("PUT", "/api/sod/reports/branding", "admin")]
    [InlineData("DELETE", "/api/sod/reports/branding", "admin")]
    [InlineData("PUT", "/api/retention/policy", "admin")]
    [InlineData("PUT", "/api/sod/reference", "admin")]
    [InlineData("PUT", "/api/roles", "unknown")]
    [InlineData("DELETE", "/api/sod/decisions/assignment", "unknown")]
    [InlineData("PATCH", "/api/functional-groups/g1", "admin")]
    [InlineData("PATCH", "/api/roles/x", "unknown")]
    [InlineData("GET", "/api/v1/admin/backups", "admin")]
    [InlineData("GET", "/api/v1/admin/integrity", "admin")]
    [InlineData("GET", "/api/v1/datasets", "admin")]
    [InlineData("GET", "/api/v1/jobs/1", "admin")]
    [InlineData("GET", "/api/sod/reports/branding", "read")]
    [InlineData("GET", "/api/refresh-schedule", "admin")]
    [InlineData("POST", "/api/refresh-schedule/preview", "admin")]
    [InlineData("GET", "/api/data-sources/reports/abc/export", "admin")]
    [InlineData("POST", "/api/import/headers", "admin")]
    [InlineData("POST", "/api/import/preview", "admin")]
    [InlineData("POST", "/api/user-import/headers", "admin")]
    [InlineData("POST", "/api/user-import/preview", "admin")]
    [InlineData("POST", "/api/sod/remediation/actions", "review")]
    [InlineData("POST", "/api/sod/simulate", "export")]
    [InlineData("POST", "/api/sod/reports/pdf", "export")]
    [InlineData("POST", "/api/roles/package/preview", "export")]
    [InlineData("POST", "/api/not-a-permitted-operation", "unknown")]
    [InlineData("DELETE", "/api/roles", "unknown")]
    [InlineData("POST", "/api/v1/imports/roles", "unknown")]
    public void Route_permissions_follow_the_v1_session_boundary(string method, string path, string expected) => Assert.Equal(expected, V1Auth.Permission(method, path));

    private sealed class Server : IAsyncDisposable
    {
        public required WebApplication App { get; init; }
        public required HttpClient Client { get; init; }
        public required CookieContainer Cookies { get; init; }
        public required string Token { get; init; }
        public AccountStore Store => App.Services.GetRequiredService<AccountStore>();

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await App.StopAsync();
            await App.DisposeAsync();
        }

        public string Csrf => Cookies.GetCookies(Client.BaseAddress!)[V1Auth.CsrfCookie]!.Value;

        public async Task<HttpResponseMessage> Post(string path, object? body = null, bool csrf = true)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body ?? new { }) };
            request.Headers.Add("Origin", Client.BaseAddress!.GetLeftPart(UriPartial.Authority));
            if (csrf && Cookies.GetCookies(Client.BaseAddress)[V1Auth.CsrfCookie] is not null) request.Headers.Add(V1Auth.CsrfHeader, Csrf);
            return await Client.SendAsync(request);
        }

        public async Task<HttpResponseMessage> Delete(string path, object body, bool csrf = true)
        {
            using var request = new HttpRequestMessage(HttpMethod.Delete, path) { Content = JsonContent.Create(body) };
            request.Headers.Add("Origin", Client.BaseAddress!.GetLeftPart(UriPartial.Authority));
            if (csrf && Cookies.GetCookies(Client.BaseAddress)[V1Auth.CsrfCookie] is not null) request.Headers.Add(V1Auth.CsrfHeader, Csrf);
            return await Client.SendAsync(request);
        }
    }

    [Fact]
    public async Task Permanent_deletion_http_requires_admin_csrf_confirmation_and_preserves_business_state()
    {
        await using var server = await StartServer();
        var admin = await Bootstrap(server.Store);
        var viewer = await server.Store.CreateUserAsync(admin, "delete-viewer", "Delete Viewer", "viewer", Password);
        var target = await server.Store.CreateUserAsync(admin, "delete-target", "Delete Target", "reviewer", Password);
        var id = (string)target["id"]!;
        var body = new { expected_revision = 0, confirm_username = "delete-target", confirm = true };
        Assert.Equal(HttpStatusCode.Unauthorized, (await server.Delete("/api/auth/users/" + id, body)).StatusCode);
        await server.Post("/api/auth/login", new { username = "delete-viewer", password = Password });
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Delete("/api/auth/users/" + id, body)).StatusCode);
        await server.Post("/api/auth/logout");
        await server.Post("/api/auth/login", new { username = "admin", password = Password });
        await server.Post("/api/saved-filters", new { name = "Unrelated", view = "roles", filters = new { } });
        var filters = await server.Client.GetStringAsync("/api/saved-filters");
        var settings = await server.Client.GetStringAsync("/api/configuration");
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Delete("/api/auth/users/" + id, body, csrf: false)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await server.Delete("/api/auth/users/" + id, new { expected_revision = 0, confirm_username = "delete-target", confirm = false })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await server.Delete("/api/auth/users/" + id, new { confirm = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await server.Delete("/api/auth/users/" + id, new { expected_revision = 1, confirm_username = "delete-target", confirm = true })).StatusCode);
        var token = (await server.Store.LoginAsync("delete-target", Password, "fixture")).Token;
        Assert.Equal(HttpStatusCode.OK, (await server.Delete("/api/auth/users/" + id, body)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await server.Delete("/api/auth/users/" + id, body)).StatusCode);
        await Assert.ThrowsAsync<AuthException>(() => server.Store.SessionAsync(token));
        Assert.Equal(filters, await server.Client.GetStringAsync("/api/saved-filters"));
        Assert.Equal(settings, await server.Client.GetStringAsync("/api/configuration"));
        Assert.Equal(HttpStatusCode.OK, (await server.Client.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await server.Post("/api/auth/login", new { username = "delete-target", password = Password })).StatusCode);
    }

    private async Task<Server> StartServer(string? dataDirectory = null, TimeProvider? clock = null)
    {
        var token = HostSettings.NewToken();
        var dir = dataDirectory ?? Path.Combine(_root, "server-" + Guid.NewGuid().ToString("N"));
        var app = AuthLensHost.Build(new HostSettings
        {
            DataDirectory = dir, Port = 0, AccessToken = token, JsonConsoleLogging = false, Authentication = AuthenticationMode.Accounts,
        }, configure: clock is null ? null : b =>
        {
            var store = new AccountStore(AccountStore.For(dir), clock);
            store.Prepare();
            b.Services.AddSingleton(store);
        });
        await app.StartAsync();
        var cookies = new CookieContainer();
        var client = new HttpClient(new HttpClientHandler { CookieContainer = cookies }) { BaseAddress = new Uri(app.Urls.First()) };
        return new Server { App = app, Client = client, Cookies = cookies, Token = token };
    }

    [Fact]
    public async Task Http_activation_sign_in_csrf_permissions_and_attribution()
    {
        await using var server = await StartServer();
        var state = JsonNode.Parse(await server.Client.GetStringAsync("/api/auth/state"))!;
        Assert.Equal("local-sessions", (string)state["provider"]!);
        Assert.True((bool)state["setup_required"]!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await server.Client.GetAsync("/api/roles")).StatusCode); // nothing without a session

        var (code, _, _) = await server.Store.IssueAsync();
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/activate", new { username = "admin", display_name = "Admin", password = Password, code })).StatusCode);
        var secret = new string('s', 1100);
        var tooLong = await server.Post("/api/auth/login", new { username = "admin", password = secret });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, tooLong.StatusCode);
        Assert.DoesNotContain(secret, await tooLong.Content.ReadAsStringAsync());
        using (var evil = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = JsonContent.Create(new { username = "admin", password = Password }) })
        {
            evil.Headers.Add("Origin", "https://evil.example.invalid");
            Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.SendAsync(evil)).StatusCode);
        }

        var login = await server.Post("/api/auth/login", new { username = "admin", password = Password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var cookies = login.Headers.GetValues("Set-Cookie").ToList();
        var session = cookies.Single(c => c.StartsWith("sap-lens-session=", StringComparison.Ordinal));
        Assert.Contains("httponly", session, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", session, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("secure", session, StringComparison.OrdinalIgnoreCase); // loopback HTTP only
        Assert.DoesNotContain("httponly", cookies.Single(c => c.StartsWith("sap-lens-csrf=", StringComparison.Ordinal)), StringComparison.OrdinalIgnoreCase);
        var me = await server.Client.GetAsync("/api/auth/me");
        Assert.Equal("no-store", me.Headers.CacheControl!.ToString());
        Assert.Equal("server-session", (string)JsonNode.Parse(await me.Content.ReadAsStringAsync())!["provenance"]!);

        // Writes need the per-session CSRF header; attribution is the signed-in account.
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/saved-filters", new { name = "Mine", view = "roles", filters = new { } }, csrf: false)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/saved-filters", new { name = "Mine", view = "roles", filters = new { } })).StatusCode);
        await using (var db = await server.App.Services.GetRequiredService<Microsoft.EntityFrameworkCore.IDbContextFactory<AuthLens.Persistence.AuthLensDb>>().CreateDbContextAsync())
            Assert.Equal("admin", db.SavedFilters.Single().CreatedBy);
        Assert.Equal("admin", (string)JsonNode.Parse(await server.Client.GetStringAsync("/api/runtime"))!["username"]!);

        Assert.Equal("[]", JsonNode.Parse(await server.Client.GetStringAsync("/api/auth/migration"))!["items"]!.ToJsonString());
        Assert.Equal(HttpStatusCode.Conflict, (await server.Post("/api/auth/migration/0123/confirm", new { confirm = true })).StatusCode);
        var created = await server.Post("/api/auth/users", new { username = "viewer", display_name = "Viewer", role = "viewer", password = Password });
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/not-a-permitted-operation")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/logout")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await server.Client.GetAsync("/api/auth/me")).StatusCode);

        // Viewer: reads, presentation settings and package preview; no account administration, settings writes or saved-filter writes.
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/login", new { username = "viewer", password = Password })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.GetAsync("/api/auth/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.GetAsync("/api/auth/migration")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Client.GetAsync("/api/configuration")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await server.Client.GetAsync("/api/presentation")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/configuration", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/saved-filters", new { name = "Viewer", view = "roles", filters = new { } })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/roles/package/preview", new { items = Array.Empty<object>() })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/access/exports/users", new { selected_usernames = new[] { "SYNTHETIC" } }, csrf: false)).StatusCode);
        // Export is a read available to viewers, but the POST selection still requires the existing CSRF proof.
        Assert.Equal(HttpStatusCode.Conflict, (await server.Post("/api/access/exports/users", new { selected_usernames = new[] { "SYNTHETIC" } })).StatusCode); // no dataset loaded
        var runtime = JsonNode.Parse(await server.Client.GetStringAsync("/api/runtime"))!;
        Assert.Equal(("viewer", "viewer"), ((string)runtime["username"]!, (string)runtime["role"]!));
        Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/password", new { current_password = Password, new_password = Password + " new" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await server.Client.GetAsync("/api/auth/me")).StatusCode); // a password change ends the session

        // API clients holding the protected access token act as the operator principal.
        using var api = new HttpRequestMessage(HttpMethod.Get, "/api/runtime");
        api.Headers.Add(RequestBoundary.TokenHeader, server.Token);
        Assert.Equal(HttpStatusCode.OK, (await server.Client.SendAsync(api)).StatusCode);
        using var form = new HttpRequestMessage(HttpMethod.Post, "/auth/login") { Content = new FormUrlEncodedContent([new("token", server.Token)]) };
        form.Headers.Add("Origin", server.Client.BaseAddress!.GetLeftPart(UriPartial.Authority));
        Assert.Equal(HttpStatusCode.NotFound, (await server.Client.SendAsync(form)).StatusCode); // no shared-token web sign-in in Accounts mode
    }

    [Fact]
    public async Task Session_inactivity_configuration_enforces_durations_disabling_security_boundaries_and_audit()
    {
        var (store, clock) = NewStore();
        var admin = await Bootstrap(store);
        var reviewer = await store.CreateUserAsync(admin, "sec01-rev", "Sec01 Reviewer", "reviewer", Password);
        var reviewerId = (string)reviewer["id"]!;

        // Default preserves existing behavior: enabled, 30 minutes (1800 s), independent 12 h absolute cap.
        var initial = await store.ReadInactivityPolicyAsync();
        Assert.Equal((true, 1800L, 43200L), initial);

        // Non-administrator cannot modify inactivity policy.
        var (revPrincipal, revToken, _) = await store.LoginAsync("sec01-rev", Password, "rev-browser");
        Assert.Equal(403, (await Assert.ThrowsAsync<AuthException>(() => store.UpdateInactivityPolicyAsync(revPrincipal, false, 1800))).Status);

        // Unsupported durations refused; all 8 supported durations accepted.
        foreach (var bad in new long[] { 0, 60, 600, 2700, 172800 })
            await Assert.ThrowsAsync<AuthException>(() => store.UpdateInactivityPolicyAsync(admin, true, bad));
        foreach (var supported in AccountStore.SupportedIdleDurations)
        {
            var updated = await store.UpdateInactivityPolicyAsync(admin, true, supported);
            Assert.Equal(supported, updated["idle"]);
            Assert.Equal(true, updated["idle_enabled"]);
            Assert.Equal(43200L, updated["absolute"]); // independent absolute lifetime never weakened
        }

        // Tighten live to 5 minutes (300 s): takes effect immediately without restart.
        await store.UpdateInactivityPolicyAsync(admin, true, 300);
        var (_, shortToken, _) = await store.LoginAsync("sec01-rev", Password, "short-browser");
        // Passive polling does not renew inactivity; active read does.
        clock.Advance(TimeSpan.FromSeconds(200));
        await store.SessionAsync(shortToken, touch: false);
        clock.Advance(TimeSpan.FromSeconds(105));
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(shortToken, touch: false))).Status);

        // Genuine user activity renews the 5-minute window.
        var (_, activeToken, _) = await store.LoginAsync("sec01-rev", Password, "active-browser");
        clock.Advance(TimeSpan.FromSeconds(200));
        await store.SessionAsync(activeToken, touch: true);
        clock.Advance(TimeSpan.FromSeconds(200));
        await store.SessionAsync(activeToken, touch: false); // 400s total, 200s since activity -> still valid

        // Disable inactivity timeout while retaining 5-minute (300 s) duration (using a fresh active admin session).
        var (adminActive, _, _) = await store.LoginAsync("admin", Password, "admin-active");
        await store.UpdateInactivityPolicyAsync(adminActive, false, 300);
        var timingDisabled = await store.SessionTimingAsync(await store.SessionAsync(activeToken, touch: false));
        Assert.Equal(false, timingDisabled["idle_enabled"]);
        Assert.Null(timingDisabled["idle_expires_at"]);
        Assert.Equal("absolute", timingDisabled["reason"]);

        // Session stays valid well past the retained 5-minute and 30-minute windows without activity.
        clock.Advance(TimeSpan.FromHours(2));
        await store.SessionAsync(activeToken, touch: false);

        // Security boundary 1: explicit logout still ends session immediately.
        var (logoutPrincipal, logoutToken, _) = await store.LoginAsync("sec01-rev", Password, "logout-browser");
        await store.LogoutAsync(logoutPrincipal);
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(logoutToken))).Status);

        // Security boundary 2: admin session revocation still ends sessions immediately.
        var (_, revokedToken, _) = await store.LoginAsync("sec01-rev", Password, "revoke-browser");
        await store.RevokeAsync(adminActive, reviewerId);
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(revokedToken))).Status);
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(activeToken))).Status);

        // Security boundary 3: independent absolute session lifetime (12h) still expires sessions even when inactivity timeout is disabled.
        var (_, absToken, _) = await store.LoginAsync("sec01-rev", Password, "abs-browser");
        clock.Advance(TimeSpan.FromHours(11));
        await store.SessionAsync(absToken, touch: false); // still valid at 11h
        clock.Advance(TimeSpan.FromHours(1).Add(TimeSpan.FromSeconds(5)));
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(absToken))).Status);

        // Security boundary 4: account disablement still terminates sessions and blocks sign-in.
        var (admin2, _, _) = await store.LoginAsync("admin", Password, "admin-browser");
        var (_, disabledUserToken, _) = await store.LoginAsync("sec01-rev", Password, "disable-browser");
        await store.UpdateUserAsync(admin2, reviewerId, 0, "reviewer", false, "Sec01 Reviewer");
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.SessionAsync(disabledUserToken))).Status);
        Assert.Equal(401, (await Assert.ThrowsAsync<AuthException>(() => store.LoginAsync("sec01-rev", Password, "disable-browser"))).Status);

        // Security audit records inactivity policy changes.
        var audit = await store.AuditAsync(admin2, 50);
        Assert.Contains(audit, e => (string)e["operation"]! == "policy.session_inactivity_update" && e["after_value"]?.ToString()?.Contains("\"idle_enabled\":false") == true);
        _ = revToken;
    }

    [Fact]
    public async Task Session_inactivity_http_persists_across_restart_enforces_admin_and_audits()
    {
        var dir = Path.Combine(_root, "sec01-http-" + Guid.NewGuid().ToString("N"));
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using (var server = await StartServer(dir, clock))
        {
            var admin = await Bootstrap(server.Store);
            await server.Store.CreateUserAsync(admin, "reviewer", "Reviewer", "reviewer", Password);
            Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/login", new { username = "admin", password = Password })).StatusCode);

            // Default configuration exposes enabled=true, timeout_minutes=30.
            var cfg = JsonNode.Parse(await server.Client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            Assert.True((bool)cfg["session_inactivity"]!["enabled"]!);
            Assert.Equal(30, (int)cfg["session_inactivity"]!["timeout_minutes"]!);

            // Invalid duration rejected with 422.
            var invalid = cfg.DeepClone().AsObject();
            invalid["session_inactivity"] = new JsonObject { ["enabled"] = true, ["timeout_minutes"] = 45 };
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await server.Post("/api/configuration", invalid)).StatusCode);

            // Save 5-minute timeout via existing Apply settings endpoint (POST /api/configuration).
            cfg["session_inactivity"] = new JsonObject { ["enabled"] = true, ["timeout_minutes"] = 5 };
            var saved = await server.Post("/api/configuration", cfg);
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var savedSettings = JsonNode.Parse(await saved.Content.ReadAsStringAsync())!["settings"]!.AsObject();
            Assert.Equal(5, (int)savedSettings["session_inactivity"]!["timeout_minutes"]!);

            // Live timing immediately reflects 300s without restart.
            using (var passive = new HttpRequestMessage(HttpMethod.Get, "/api/auth/session"))
            {
                passive.Headers.Add(V1Auth.ActivityHeader, "passive");
                var timing = JsonNode.Parse(await (await server.Client.SendAsync(passive)).Content.ReadAsStringAsync())!;
                Assert.True((bool)timing["idle_enabled"]!);
                Assert.Equal(300L, (long)timing["idle_seconds"]!);
            }

            // Disable inactivity timeout while retaining 5 minutes.
            savedSettings["session_inactivity"] = new JsonObject { ["enabled"] = false, ["timeout_minutes"] = 5 };
            Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/configuration", savedSettings)).StatusCode);

            // Session survives 45 minutes of inactivity when disabled, and audit records the change.
            clock.Advance(TimeSpan.FromMinutes(45));
            using (var passive = new HttpRequestMessage(HttpMethod.Get, "/api/auth/session"))
            {
                passive.Headers.Add(V1Auth.ActivityHeader, "passive");
                var resp = await server.Client.SendAsync(passive);
                Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
                var timing = JsonNode.Parse(await resp.Content.ReadAsStringAsync())!;
                Assert.False((bool)timing["idle_enabled"]!);
                Assert.Null(timing["idle_expires_at"]);
                Assert.Equal("absolute", (string)timing["reason"]!);
            }
            var audit = JsonNode.Parse(await server.Client.GetStringAsync("/api/auth/audit"))!["items"]!.AsArray();
            Assert.Contains(audit, item => (string)item!["operation"]! == "policy.session_inactivity_update");

            // Reviewer cannot read or update session inactivity configuration.
            await server.Post("/api/auth/logout");
            Assert.Equal(HttpStatusCode.OK, (await server.Post("/api/auth/login", new { username = "reviewer", password = Password })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await server.Post("/api/configuration", savedSettings)).StatusCode);
        }

        // Restart server on the same data directory: disabled state and retained 5-minute duration persist.
        await using (var restarted = await StartServer(dir, clock))
        {
            Assert.Equal(HttpStatusCode.OK, (await restarted.Post("/api/auth/login", new { username = "admin", password = Password })).StatusCode);
            var cfg = JsonNode.Parse(await restarted.Client.GetStringAsync("/api/configuration"))!["settings"]!.AsObject();
            Assert.False((bool)cfg["session_inactivity"]!["enabled"]!);
            Assert.Equal(5, (int)cfg["session_inactivity"]!["timeout_minutes"]!);
            var timing = JsonNode.Parse(await restarted.Client.GetStringAsync("/api/auth/session"))!;
            Assert.False((bool)timing["idle_enabled"]!);
            Assert.Equal(300L, (long)timing["idle_seconds"]!);
        }
    }
}

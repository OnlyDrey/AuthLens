using System.Diagnostics;
using System.Net;
using Microsoft.Data.Sqlite;
using AuthLens.Api;

// Test-only executable. Production hosts never accept test environment settings.
var data = Environment.GetEnvironmentVariable("AUTHLENS_BROWSER_DATA") ?? throw new InvalidOperationException("An owned disposable data directory is required.");
if (!Path.IsPathFullyQualified(data)) throw new InvalidOperationException("Test data must be absolute.");
var port = int.Parse(Environment.GetEnvironmentVariable("AUTHLENS_BROWSER_TEST_PORT") ?? "18745");
var token = Environment.GetEnvironmentVariable("AUTHLENS_BROWSER_TOKEN") ?? throw new InvalidOperationException("Test token required.");
using var shutdown = new CancellationTokenSource();
if (int.TryParse(Environment.GetEnvironmentVariable("AUTHLENS_BROWSER_PARENT_PID"), out var parentPid) && parentPid > 0)
{
    _ = Task.Run(async () =>
    {
        try
        {
            using var parent = Process.GetProcessById(parentPid);
            await parent.WaitForExitAsync(shutdown.Token);
        }
        catch (ArgumentException) { /* Parent already exited. */ }
        catch (InvalidOperationException) { /* Parent exited before wait. */ }
        catch (OperationCanceledException) { return; }
        shutdown.Cancel();
    });
}
await using var app = AuthLensHost.Build(new HostSettings {
    Mode = HostMode.Desktop, DataDirectory = data, ListenAddress = IPAddress.Loopback,
    Port = port, AccessToken = token, PrincipalName = "Synthetic browser reviewer", JsonConsoleLogging = false,
});
try { await app.RunAsync(shutdown.Token); }
catch (OperationCanceledException) when (shutdown.IsCancellationRequested) { }
finally
{
    shutdown.Cancel();
    SqliteConnection.ClearAllPools();
}

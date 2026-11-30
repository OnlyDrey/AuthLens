# Regression tests for migration-aware Server upgrades, transactional rollback and recovery (Phase 5).
BeforeAll {
    . (Join-Path $PSScriptRoot 'TestHelpers.ps1')
    Import-TestDeploymentModule
    $script:M = 'AuthLens.Deploy'
}

Describe 'Server setup preflight classifies upgrades and enforces migration safety boundaries' {
    BeforeEach {
        $script:Root = Join-Path $TestDrive ([guid]::NewGuid().ToString('N'))
        $script:Config = [pscustomobject]@{
            Root = $script:Root
            ReleasesRoot = Join-Path $script:Root 'releases'
            DataDirectory = Join-Path $script:Root 'data'
            BackupRoot = Join-Path $script:Root 'backups'
            WorkRoot = Join-Path $script:Root 'deployment'
            ConfigFile = Join-Path $script:Root 'config\deploy.json'
            CertificatePath = Join-Path $script:Root 'tls\server.pfx'
            CertificatePasswordFile = Join-Path $script:Root 'tls\cert-password'
            ServiceName = 'AuthLens'
            ServiceAccount = 'NT SERVICE\AuthLens'
            ListenAddress = '127.0.0.1'
            Port = 18795
            AllowedHosts = @('localhost')
            ProxyHosts = @()
            TrustedProxies = @()
            AccessMode = 'Local'
            StopTimeoutSeconds = 5
            ReadyTimeoutSeconds = 5
        }
        foreach ($d in @((Split-Path $script:Config.ConfigFile), (Split-Path $script:Config.CertificatePath), $script:Config.DataDirectory, $script:Config.BackupRoot, $script:Config.ReleasesRoot, $script:Config.WorkRoot)) {
            New-Item -ItemType Directory -Force $d | Out-Null
        }
        [IO.File]::WriteAllText($script:Config.ConfigFile, '{}')
        [IO.File]::WriteAllText($script:Config.CertificatePath, 'pfx')
        [IO.File]::WriteAllText($script:Config.CertificatePasswordFile, 'pwd')
        # Create a small sentinel database file for storage calculations
        [IO.File]::WriteAllBytes((Join-Path $script:Config.DataDirectory 'authlens.sqlite3'), (New-Object byte[] 1048576))
        $script:Resolved = [pscustomobject]@{
            Config = $script:Config
            ProgramDirectory = Join-Path $script:Root 'app'
            ConfigSha256 = (Get-FileHash -LiteralPath $script:Config.ConfigFile -Algorithm SHA256).Hash.ToLowerInvariant()
            Registered = $true
        }
        $script:OldSha = '1' * 40
        $script:NewSha = '2' * 40
        $script:Previous = Join-Path $script:Config.ReleasesRoot 'AuthLens-2.0.0-20261128-151810-1111111-win-x64'
        $script:Package = Join-Path $TestDrive ('pkg-' + [guid]::NewGuid().ToString('N'))
        foreach ($dir in @($script:Previous, $script:Package)) {
            New-Item -ItemType Directory -Force (Join-Path $dir 'server') | Out-Null
            [IO.File]::WriteAllText((Join-Path $dir 'server\AuthLens.Api.exe'), 'exe')
        }
        $script:OldManifest = [pscustomobject]@{ product = 'AuthLens'; version = '2.0.0'; file_version = @(2,0,0,0); source_sha = $script:OldSha; source_dirty = $false; target_platform = 'win-x64'; build_timestamp_utc = '2026-11-28T15:18:10Z' }
        $script:NewManifest = [pscustomobject]@{ product = 'AuthLens'; version = '2.0.0'; file_version = @(2,0,0,0); source_sha = $script:NewSha; source_dirty = $false; target_platform = 'win-x64'; build_timestamp_utc = '2026-11-29T11:34:00Z' }
        [IO.File]::WriteAllText((Join-Path $script:Previous 'build-manifest.json'), ($script:OldManifest | ConvertTo-Json -Depth 5))
        [IO.File]::WriteAllText((Join-Path $script:Package 'build-manifest.json'), ($script:NewManifest | ConvertTo-Json -Depth 5))

        $script:Pending = @('20261129110000_ReportTemplates')
        $script:NewCompatible = $true
        $script:OldCompatible = $true
        $script:FreeBytes = [long]10GB
        $script:PreflightKind = 'upgrade'
        $script:LinkedPrevious = $script:Previous

        Mock -ModuleName $M Assert-ALInstallerServerPreflight { $script:PreflightKind }
        Mock -ModuleName $M Assert-ALAclPlan { [pscustomobject]@{ safe = $true } }
        Mock -ModuleName $M Test-ALInstallerListenAddress { $true }
        Mock -ModuleName $M Get-ALService { [pscustomobject]@{ Exists = ($script:PreflightKind -ne 'fresh installation'); State = 'Running'; ProcessId = 42; Account = 'NT SERVICE\AuthLens'; PathName = (Get-ALBinaryPath $script:Config) } }
        Mock -ModuleName $M Get-ALListener { @() }
        Mock -ModuleName $M Get-ALInstallerPackage { $script:NewManifest }
        Mock -ModuleName $M Get-ALLink { $script:LinkedPrevious }
        Mock -ModuleName $M Get-ALInstallerFreeBytes { $script:FreeBytes }
        Mock -ModuleName $M Invoke-ALMaintenance {
            param($ExePath, $Arguments)
            if ($Arguments[0] -eq '--server-preflight') {
                return [pscustomobject]@{
                    validated = $true; read_only = $true; version = $script:NewManifest.version; source_sha = $script:NewManifest.source_sha
                    schema = [pscustomobject]@{ compatible = $script:NewCompatible; database_exists = ($script:PreflightKind -ne 'fresh installation'); applied = @('m1'); pending = $script:Pending; unknown_applied = $(if ($script:NewCompatible) { @() } else { @('2099_Future') }) }
                    certificate = [pscustomobject]@{ subject = 'CN=localhost'; issuer = 'CN=localhost'; not_after_utc = '2027-11-29T00:00:00Z'; thumbprint_sha256 = ('a' * 64); self_signed = $true; required_identities = @() }
                }
            }
            if ($Arguments[0] -eq '--schema-info') {
                return [pscustomobject]@{ compatible = $script:OldCompatible; database_exists = $true; applied = @('m1'); pending = @(); unknown_applied = $(if ($script:OldCompatible) { @() } else { @('m_unknown') }) }
            }
            throw "Unexpected maintenance call: $($Arguments -join ' ')"
        }
    }

    It 'allows a supported RPT-01 ReportTemplates pending migration and writes migration details to the Setup plan INI' {
        $plan = Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade
        $plan.operation | Should -Be 'upgrade'
        $plan.upgrade_kind | Should -Be 'schema_migration'
        @($plan.pending_migrations) | Should -Be @('20261129110000_ReportTemplates')
        $plan.pending_migration_count | Should -Be 1
        $plan.schema_summary | Should -Match '20261129110000_ReportTemplates'
        @($plan.storage.volumes[0].items.category) | Should -Contain 'migration_workspace'

        $ini = Join-Path $script:Root 'plan.ini'
        Write-ALServerSetupPlan $ini $plan
        $raw = Get-Content -LiteralPath $ini -Raw
        $raw | Should -Match 'upgrade_kind=schema_migration'
        $raw | Should -Match 'pending_migrations=20261129110000_ReportTemplates'
        $raw | Should -Match 'pending_migration_count=1'
    }

    It 'classifies multiple pending migrations, binary-only upgrades and fresh installations distinctly' {
        $script:Pending = @('20261116122120_SodDecisionEvents', '20261129110000_ReportTemplates')
        $multi = Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade
        $multi.upgrade_kind | Should -Be 'schema_migration'
        $multi.pending_migration_count | Should -Be 2

        $script:Pending = @()
        $bin = Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade
        $bin.upgrade_kind | Should -Be 'binary_only'
        $bin.pending_migration_count | Should -Be 0
        @($bin.storage.volumes[0].items.category) | Should -Not -Contain 'migration_workspace'

        Remove-Item -LiteralPath (Join-Path $script:Config.DataDirectory 'authlens.sqlite3') -Force
        Remove-Item -LiteralPath $script:Previous -Recurse -Force
        $script:PreflightKind = 'fresh installation'
        $script:LinkedPrevious = $null
        $fresh = Get-ALServerSetupPlan $script:Resolved $script:Package Install
        $fresh.upgrade_kind | Should -Be 'fresh'
    }

    It 'refuses insufficient storage, downgrades, unknown migrations, incompatible previous releases and Repair with pending migrations' {
        # Insufficient disk space
        $script:FreeBytes = [long]10MB
        { Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade } | Should -Throw '*Insufficient free storage*'
        $script:FreeBytes = [long]10GB

        # Unknown newer schema
        $script:NewCompatible = $false
        { Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade } | Should -Throw '*newer AuthLens build*'
        $script:NewCompatible = $true

        # Previous release cannot open pre-migration schema
        $script:OldCompatible = $false
        { Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade } | Should -Throw '*previous release cannot open the current schema*'
        $script:OldCompatible = $true

        # Product downgrade
        $script:NewManifest.version = '1.9.0'
        { Get-ALServerSetupPlan $script:Resolved $script:Package Upgrade } | Should -Throw '*downgrades*'
        $script:NewManifest.version = '2.0.0'

        # Repair with pending migrations refused even on identical build
        $script:NewManifest.source_sha = $script:OldSha
        { Get-ALServerSetupPlan $script:Resolved $script:Package Repair } | Should -Throw '*Offline repair requires an up-to-date schema*'
    }
}

Describe 'Schema-changing upgrade transaction, automatic rollback and interrupted recovery' {
    BeforeEach {
        $script:Root = Join-Path $TestDrive ([guid]::NewGuid().ToString('N'))
        $script:Config = [pscustomobject]@{
            Root = $script:Root
            ReleasesRoot = Join-Path $script:Root 'releases'
            DataDirectory = Join-Path $script:Root 'data'
            BackupRoot = Join-Path $script:Root 'backups'
            WorkRoot = Join-Path $script:Root 'deployment'
            ConfigFile = Join-Path $script:Root 'config\deploy.json'
            CertificatePath = Join-Path $script:Root 'tls\server.pfx'
            CertificatePasswordFile = Join-Path $script:Root 'tls\cert-password'
            ServiceName = 'AuthLens'
            ServiceAccount = 'NT SERVICE\AuthLens'
            ListenAddress = '127.0.0.1'
            Port = 18795
            AllowedHosts = @('localhost')
            ProxyHosts = @()
            TrustedProxies = @()
            AccessMode = 'Local'
            StopTimeoutSeconds = 5
            ReadyTimeoutSeconds = 5
        }
        foreach ($d in @((Split-Path $script:Config.ConfigFile), $script:Config.DataDirectory, $script:Config.BackupRoot, $script:Config.ReleasesRoot, $script:Config.WorkRoot)) {
            New-Item -ItemType Directory -Force $d | Out-Null
        }
        $script:OldSha = 'a' * 40
        $script:NewSha = 'b' * 40
        $script:Previous = Join-Path $script:Config.ReleasesRoot 'old'
        $script:Target = Join-Path $script:Config.ReleasesRoot 'new'
        foreach ($pair in @(@($script:Previous, $script:OldSha, '2026-11-28T10:00:00Z'), @($script:Target, $script:NewSha, '2026-11-29T11:34:00Z'))) {
            New-Item -ItemType Directory -Force (Join-Path $pair[0] 'server') | Out-Null
            [IO.File]::WriteAllText((Join-Path $pair[0] 'server\AuthLens.Api.exe'), 'exe')
            [IO.File]::WriteAllText((Join-Path $pair[0] 'build-manifest.json'), (@{
                product = 'AuthLens'; version = '2.0.0'; file_version = @(2,0,0,0); source_sha = $pair[1]; source_dirty = $false; target_platform = 'win-x64'; build_timestamp_utc = $pair[2]
            } | ConvertTo-Json -Depth 4))
        }

        $script:Calls = [System.Collections.Generic.List[string]]::new()
        $script:State = @{
            Link = $script:Previous
            Service = 'Running'
            Pid = 100
            Applied = @('20261116122120_SodDecisionEvents')
            Pending = @('20261129110000_ReportTemplates')
            BackupFile = Join-Path $script:Config.BackupRoot 'pre-mig.slbak'
            BackupSha = ''
            FailBackup = $false
            FailMigrate = $false
            FailLink = $false
            FailStartNew = $false
            FailReadyNew = $false
            TamperBackupAfterCreate = $false
        }

        Mock -ModuleName $M Test-ALPublishedRelease { [pscustomobject]@{ Verified = $true } }
        Mock -ModuleName $M Initialize-ALSourceAuthorityDirectory { $script:Calls.Add('source-authority') }
        Mock -ModuleName $M Grant-ALAccess { $script:Calls.Add('grant-access') }
        Mock -ModuleName $M Get-ALService {
            [pscustomobject]@{ Exists = $true; State = $script:State.Service; ProcessId = $script:State.Pid; Account = 'NT SERVICE\AuthLens'; PathName = (Get-ALBinaryPath $script:Config) }
        }
        Mock -ModuleName $M Get-ALListener { if ($script:State.Service -eq 'Running') { @($script:State.Pid) } else { @() } }
        Mock -ModuleName $M Get-ALLink { $script:State.Link }
        Mock -ModuleName $M Set-ALLink {
            param($Link, $Target)
            $tag = Split-Path $Target -Leaf
            $script:Calls.Add("link:$tag")
            if ($tag -eq 'new' -and $script:State.FailLink) { Stop-AL 'synthetic link activation failure' 1 }
            $script:State.Link = $Target
        }
        Mock -ModuleName $M Stop-ALService {
            $script:Calls.Add('stop')
            $script:State.Service = 'Stopped'
        }
        Mock -ModuleName $M Start-ALService {
            $tag = Split-Path $script:State.Link -Leaf
            $script:Calls.Add("start:$tag")
            if ($tag -eq 'new' -and $script:State.FailStartNew) { Stop-AL 'synthetic candidate service start failure' 1 }
            $script:State.Service = 'Running'
            $script:State.Pid++
        }
        Mock -ModuleName $M Invoke-ALConfiguredHttp {
            param($Config, $Path)
            $tag = Split-Path $script:State.Link -Leaf
            if ($Path -eq '/health/ready') {
                if ($tag -eq 'new' -and $script:State.FailReadyNew) { return [pscustomobject]@{ Status = 503; Body = '' } }
                return [pscustomobject]@{ Status = 200; Body = '{"ready":true}' }
            }
            $sha = if ($tag -eq 'new') { $script:NewSha } else { $script:OldSha }
            return [pscustomobject]@{ Status = 200; Body = (@{ version = '2.0.0'; source_sha = $sha } | ConvertTo-Json -Compress) }
        }
        Mock -ModuleName $M Wait-ALReady {
            param($Config, $Commit, $Version)
            $tag = Split-Path $script:State.Link -Leaf
            $script:Calls.Add("ready:$tag")
            if ($tag -eq 'new' -and $script:State.FailReadyNew) { Stop-AL 'synthetic post-upgrade readiness failure' 1 }
            return [pscustomobject]@{ process_id = $script:State.Pid; identity = [pscustomobject]@{ version = $Version; source_sha = $Commit } }
        }
        Mock -ModuleName $M Invoke-ALMaintenance {
            param($ExePath, $Arguments)
            $isNew = $ExePath -like '*\new\*'
            $tag = if ($isNew) { 'new' } else { 'old' }
            switch ($Arguments[0]) {
                '--schema-info' {
                    $script:Calls.Add("schema:$tag")
                    $hasNew = $script:State.Applied -contains '20261129110000_ReportTemplates'
                    $compat = if ($isNew) { $true } else { -not $hasNew }
                    return [pscustomobject]@{
                        compatible = $compat; database_exists = $true; applied = @($script:State.Applied)
                        pending = $(if ($isNew) { @($script:State.Pending) } else { @() })
                        unknown_applied = $(if ($compat) { @() } else { @('20261129110000_ReportTemplates') })
                    }
                }
                '--backup-local' {
                    $script:Calls.Add("backup:$tag")
                    if ($script:State.FailBackup) { Stop-AL 'synthetic backup failure' 1 }
                    [IO.File]::WriteAllText($script:State.BackupFile, 'verified pre-migration archive bytes')
                    $script:State.BackupSha = (Get-FileHash -LiteralPath $script:State.BackupFile -Algorithm SHA256).Hash.ToLowerInvariant()
                    return [pscustomobject]@{ file = $script:State.BackupFile; sha256 = $script:State.BackupSha; size = 36 }
                }
                '--backup-verify' {
                    $script:Calls.Add("verify:$tag")
                    $actual = (Get-FileHash -LiteralPath $Arguments[1] -Algorithm SHA256).Hash.ToLowerInvariant()
                    return [pscustomobject]@{ verified = ($actual -eq $script:State.BackupSha); sha256 = $actual }
                }
                '--migrate-database' {
                    $script:Calls.Add("migrate:$tag")
                    if ($script:State.FailMigrate) {
                        # Simulate partial migration leaving DB incompatible with previous binary
                        $script:State.Applied = @('20261116122120_SodDecisionEvents', '20261129110000_ReportTemplates')
                        Stop-AL 'synthetic migration SQL failure' 1
                    }
                    $script:State.Applied = @('20261116122120_SodDecisionEvents', '20261129110000_ReportTemplates')
                    $script:State.Pending = @()
                    if ($script:State.TamperBackupAfterCreate) { [IO.File]::WriteAllText($script:State.BackupFile, 'corrupted') }
                    return [pscustomobject]@{ migrated = $true; integrity_ok = $true; pending = @(); applied_after = @($script:State.Applied) }
                }
                '--restore-local' {
                    $script:Calls.Add("restore-local:$tag")
                    $script:State.Applied = @('20261116122120_SodDecisionEvents')
                    $script:State.Pending = @('20261129110000_ReportTemplates')
                    return [pscustomobject]@{ restored = $true; integrity_ok = $true; sha256 = $script:State.BackupSha }
                }
                default { throw "Unexpected maintenance call: $($Arguments -join ' ')" }
            }
        }
        $null = New-ALRun $script:Config 'schema-upgrade-test'
    }

    It 'executes controlled stop -> quiesced backup -> migrate -> grant -> activate -> start -> verify for schema-changing upgrade' {
        $result = Invoke-ALDeploy $script:Config $script:Target $script:NewSha -RequireRollback
        $result.deployed | Should -BeTrue
        $result.schema_migrated | Should -BeTrue
        @($result.applied_migrations) | Should -Be @('20261129110000_ReportTemplates')
        $journal = Read-ALJournal $script:Config
        $journal.phase | Should -Be 'complete'
        $journal.backup.quiesced | Should -BeTrue
        $journal.schema_migration | Should -BeTrue
        ($script:Calls -join ' ') | Should -Be 'schema:new schema:old source-authority stop backup:old verify:old migrate:new grant-access link:new start:new ready:new schema:new'
    }

    It 'rolls back cleanly without touching database when quiesced pre-migration backup fails' {
        $script:State.FailBackup = $true
        { Invoke-ALDeploy $script:Config $script:Target $script:NewSha -RequireRollback } | Should -Throw '*rolled back*'
        $script:Calls | Should -Not -Contain 'migrate:new'
        $script:Calls | Should -Not -Contain 'restore-local:new'
        $script:State.Link | Should -Be $script:Previous
        $script:State.Service | Should -Be 'Running'
        (Read-ALJournal $script:Config).phase | Should -Be 'rolled_back'
    }

    It 'restores verified pre-migration database and previous binaries on <Scenario>' -ForEach @(
        @{ Scenario = 'failed migration'; Key = 'FailMigrate' }
        @{ Scenario = 'failed activation after migration'; Key = 'FailLink' }
        @{ Scenario = 'failed service startup after migration'; Key = 'FailStartNew' }
        @{ Scenario = 'failed post-upgrade health verification'; Key = 'FailReadyNew' }
    ) {
        $script:State[$Key] = $true
        { Invoke-ALDeploy $script:Config $script:Target $script:NewSha -RequireRollback } | Should -Throw '*rolled back*'
        $script:Calls | Should -Contain 'restore-local:new'
        $script:State.Link | Should -Be $script:Previous
        $script:State.Service | Should -Be 'Running'
        $script:State.Applied | Should -Not -Contain '20261129110000_ReportTemplates'
        $journal = Read-ALJournal $script:Config
        $journal.phase | Should -Be 'rolled_back'
        $journal.database_restored | Should -BeTrue
    }

    It 'refuses automatic rollback and requires manual recovery when backup integrity is compromised after migration' {
        $script:State.FailReadyNew = $true
        $script:State.TamperBackupAfterCreate = $true
        { Invoke-ALDeploy $script:Config $script:Target $script:NewSha -RequireRollback } | Should -Throw '*backup digest changed*'
        $script:Calls | Should -Not -Contain 'restore-local:new'
        $script:Calls | Should -Not -Contain 'start:old'
        $script:State.Link | Should -Be $script:Target
        (Read-ALJournal $script:Config).phase | Should -Be 'manual_recovery_required'
    }

    It 'recovers an interrupted migration deployment via Rollback and permits a clean repeated upgrade afterwards' {
        # Prepare a valid quiesced backup and an interrupted journal in phase 'migrating'
        [IO.File]::WriteAllText($script:State.BackupFile, 'verified pre-migration archive bytes')
        $script:State.BackupSha = (Get-FileHash -LiteralPath $script:State.BackupFile -Algorithm SHA256).Hash.ToLowerInvariant()
        $script:State.Service = 'Stopped'
        $script:State.Applied = @('20261116122120_SodDecisionEvents', '20261129110000_ReportTemplates')
        $script:State.Pending = @()
        Write-ALJournal $script:Config ([pscustomobject]@{
            run = 'interrupted-mig-1'; commit = $script:NewSha; version = '2.0.0'
            to_release = $script:Target; from_release = $script:Previous
            service_state_before = 'Running'; applied_before = @('20261116122120_SodDecisionEvents')
            pending_migrations = @('20261129110000_ReportTemplates'); schema_migration = $true
            backup = [pscustomobject]@{ file = $script:State.BackupFile; sha256 = $script:State.BackupSha; size = 36; quiesced = $true }
            phase = 'migrating'; history = @(); updated = ''
        })

        # Normal upgrade is blocked while journal is in critical phase 'migrating'
        { Invoke-ALDeploy $script:Config $script:Target $script:NewSha -RequireRollback } | Should -Throw "*interrupted in phase 'migrating'*"

        # Explicit Rollback recovery restores pre-migration DB, previous binaries and starts service
        $rec = Invoke-ALRecover $script:Config -RecoveryAction Rollback
        $rec.recovered | Should -BeTrue
        $rec.phase | Should -Be 'rolled_back'
        $script:State.Link | Should -Be $script:Previous
        $script:State.Service | Should -Be 'Running'
        $script:State.Applied | Should -Not -Contain '20261129110000_ReportTemplates'

        # Repeated upgrade attempt after successful recovery completes cleanly
        $script:Calls.Clear()
        $retry = Invoke-ALDeploy $script:Config $script:Target $script:NewSha -RequireRollback
        $retry.deployed | Should -BeTrue
        $retry.schema_migrated | Should -BeTrue
        (Read-ALJournal $script:Config).phase | Should -Be 'complete'
    }
}

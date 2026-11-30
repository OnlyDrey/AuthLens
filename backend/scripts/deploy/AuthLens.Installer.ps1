# Installer adapters for the existing release verifier, deployment journal and application backup engine.
# No service or file operations occur on import. Setup payloads and failed runs are never reused or overwritten.
$script:InstallerTools = @('Install-AuthLens.ps1','verify-release.ps1','deploy/AuthLens.Deploy.psm1','deploy/Deploy-AuthLens.ps1','deploy/AuthLens.Paths.ps1','deploy/AuthLens.Acl.ps1','deploy/AuthLens.Installer.ps1','recovery/New-AuthLensRecoveryBundle.ps1','recovery/Test-AuthLensRestoreRehearsal.ps1','acceptance/AuthLens.Acceptance.psm1')
function Save-ALInstallerRecoveryTools([string]$Run) {
    $tools = Join-AL $Run 'recovery-tools'
    $entries = foreach ($relative in $script:InstallerTools) {
        $source = Join-AL (Split-Path $PSScriptRoot) ($relative -replace '/', [IO.Path]::DirectorySeparatorChar)
        $target = Join-AL $tools ($relative -replace '/', [IO.Path]::DirectorySeparatorChar)
        New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
        Copy-Item -LiteralPath $source -Destination $target
        [ordered]@{path=$relative;sha256=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()}
    }
    [IO.File]::WriteAllText((Join-AL $tools 'installer-tools.json'),(@{schema=1;files=@($entries)} | ConvertTo-Json -Depth 5))
}
function Assert-ALInstallerPath([string]$Path) {
    if (-not [IO.Path]::IsPathRooted($Path) -or $Path.StartsWith('\\') -or $Path.StartsWith('//')) { Stop-AL 'Installer paths must be absolute local paths.' }
    $full = [IO.Path]::GetFullPath($Path).TrimEnd('\','/')
    if (Test-ALAclForbidden $full) { Stop-AL 'Global Windows directories are not installer targets.' }
    if ($env:SystemRoot -and (Test-ALPathWithin $full $env:SystemRoot)) { Stop-AL 'Windows system directories are protected.' }
    if ($full.Length -lt 4 -or $full -match '^(?i)C:\\saplens2($|\\)|^(?i)C:\\sap-lens($|\\)') { Stop-AL 'Protected legacy installations and drive roots are never installer targets.' }
    $local = [Environment]::GetFolderPath('LocalApplicationData')
    foreach ($old in 'SAP Lens','SAP Lens Desktop','SAP Lens 2 Prototype','Programs\SAP Lens','Programs\SAP Lens Desktop') {
        if ($local -and (Test-ALPathWithin $full (Join-AL $local $old))) { Stop-AL 'Earlier product profiles are protected.' }
    }
    Test-ALPathTree $full
}

function Get-ALInstallerPackage([string]$Package,[switch]$PublishedServer) {
    Assert-ALInstallerPath $Package
    $null = @(Get-ALTreeFiles $Package)
    $verifier = Join-AL (Split-Path $PSScriptRoot) 'verify-release.ps1'
    $arguments=@('-NoProfile','-NonInteractive','-File',$verifier,'-ReleasePath',$Package)
    if($PublishedServer){$arguments+=@('-Scope','Server')}
    $result = Invoke-ALProcess (Get-ALShell) $arguments ''
    if ($result.ExitCode -ne 0) { Stop-AL 'Installer package integrity verification failed; no installed files were replaced.' }
    $manifest = Get-Content -LiteralPath (Join-AL $Package 'build-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($manifest.product -cne 'AuthLens' -or $manifest.target_platform -ne 'win-x64' -or $manifest.source_dirty) { Stop-AL 'Only a clean AuthLens Windows package may be installed.' }
    $manifest
}

function Invoke-ALInstallerServer($Config, [string]$Package, [switch]$Recover,[ValidateSet('Auto','VerifyCandidate','Resume','Rollback','Cancel')][string]$RecoveryAction='Auto',[string]$RecoveryCertificateFile='',[string]$RecoveryCertificatePasswordFile='') {
    # All SCM calls remain in the existing state machine. Explicit configuration is required, even on first install.
    if ($Recover) {
        Assert-ALInstallerServerConfiguration $Config
        $null=Assert-ALAclPlan (Get-ALAclPlan $Config) 'Server installer recovery'
        Enter-ALLock $Config
        try {
            if(Test-Path -LiteralPath (Join-AL $Config.WorkRoot 'repair-pending.json')){
                return Invoke-ALInstallerRepairRecover $Config
            }
            $null=New-ALRun $Config 'installer-recover'
            Save-ALInstallerRecoveryTools $script:RunFolder
            $result=Invoke-ALRecover $Config -RecoveryAction $RecoveryAction -CertificateFile $RecoveryCertificateFile -CertificatePasswordFile $RecoveryCertificatePasswordFile
            if($result -and $result.recovered -and $result.PSObject.Properties['phase'] -and $result.phase -eq 'complete' -and $result.PSObject.Properties['instance_id'] -and $result.instance_id){
                $manifest=Get-Content -LiteralPath (Join-AL $result.release 'build-manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
                Write-ALInstallerServerIdentity $Config $manifest $result.release $result.instance_id
                # G-005: the Setup registration left pending by the interrupted Setup is reconciled only with proven ownership.
                $result|Add-Member -NotePropertyName setup_registration -NotePropertyValue (Update-ALInstallerRegistrationAfterRecovery $Config $result.release $manifest) -Force
            }
            return $result
        } finally { Exit-ALLock }
    }
    $manifest = Get-ALInstallerPackage $Package
    Initialize-ALInstallerServerRoot $Config
    Enter-ALLock $Config
    try {
        $null = New-ALRun $Config 'installer'
        Save-ALInstallerRecoveryTools $script:RunFolder
        $instance=Initialize-ALInstallerDataOwnership $Config
        $published = Publish-ALRelease $Config $Package $manifest
        $result=Invoke-ALDeploy $Config $published $manifest.source_sha -FirstInstall -RequireRollback
        Write-ALInstallerServerIdentity $Config $manifest $published $instance
        $result
    } finally { Exit-ALLock }
}

function Initialize-ALInstallerDataOwnership($Config) {
    $marker=Join-AL $Config.DataDirectory '.authlens-owned-data.json'
    if(Test-Path -LiteralPath $marker){
        $owned=Get-Content -LiteralPath $marker -Raw -Encoding UTF8|ConvertFrom-Json
        if($owned.schema -ne 1 -or $owned.product -cne 'AuthLens' -or $owned.root -ine $Config.Root -or $owned.data_directory -ine $Config.DataDirectory -or $owned.instance_id -notmatch '^[a-f0-9]{32}$'){Stop-AL 'Application data ownership marker is invalid; no data was adopted.'}
        return $owned.instance_id
    }
    $instance=[guid]::NewGuid().ToString('N')
    # Existing installations receive a product receipt, never a claim that their data is disposable.
    $fresh=-not (Get-ALService $Config.ServiceName).Exists -and -not(Test-Path -LiteralPath (Join-AL $Config.DataDirectory 'authlens.sqlite3')) -and -not(Get-ALLink (Get-ALCurrentLink $Config))
    if($fresh){
        if(@(Get-ChildItem -LiteralPath $Config.DataDirectory -Force).Count){Stop-AL 'Fresh ownership cannot be assigned to populated application data.'}
        Write-ALInstallerPrivateBytes $marker ([Text.Encoding]::UTF8.GetBytes((@{schema=1;product='AuthLens';instance_id=$instance;root=$Config.Root;data_directory=$Config.DataDirectory}|ConvertTo-Json -Compress)))
    }
    $instance
}

function Get-ALInstallerServerIdentity($Config) {
    $file=Join-AL (Join-AL $Config.Root 'config') 'installed-product.json'
    if(-not(Test-Path -LiteralPath $file)){return $null}
    $identity=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json
    if($identity.schema -ne 1 -or $identity.product -cne 'AuthLens' -or $identity.root -ine $Config.Root -or $identity.service_name -cne $Config.ServiceName -or $identity.instance_id -notmatch '^[a-f0-9]{32}$' -or $identity.manifest_sha256 -notmatch '^[a-f0-9]{64}$'){Stop-AL 'Installed product ownership receipt is invalid; no resource was adopted.'}
    $identity
}
function Write-ALInstallerServerIdentity($Config,$Manifest,[string]$Release,[string]$InstanceId='') {
    if(-not(Test-ALPathWithin $Release $Config.ReleasesRoot)){Stop-AL 'Installed release identity is outside its approved root.'}
    $previous=Get-ALInstallerServerIdentity $Config
    if($previous){$InstanceId=$previous.instance_id}
    if(-not $InstanceId){$InstanceId=[guid]::NewGuid().ToString('N')}
    $identity=[ordered]@{schema=1;product='AuthLens';instance_id=$InstanceId;root=$Config.Root;data_directory=$Config.DataDirectory;service_name=$Config.ServiceName;service_account=$Config.ServiceAccount;config_file=$Config.ConfigFile;config_sha256=(Get-FileHash -LiteralPath $Config.ConfigFile).Hash.ToLowerInvariant();manifest_sha256=(Get-FileHash -LiteralPath (Join-AL $Release 'build-manifest.json')).Hash.ToLowerInvariant();manifest=$Manifest;release=$Release;phase='installed';updated_utc=[DateTime]::UtcNow.ToString('o')}
    Write-ALInstallerJournal (Join-AL (Join-AL $Config.Root 'config') 'installed-product.json') $identity
}

# G-005: after a verified command-line recovery of a fresh installation, write the same discovery values Setup writes after verified success
# (Root, ProgramDirectory, ConfigFile, FileVersion, SetupState=verified and the uninstall display name), only when ownership is proven: the
# Server key is in the pending state Setup itself wrote, the Inno Setup uninstall entry of this product exists, and the payload Setup staged in its
# program directory is the recovered release (manifest hash, product, version and commit). Nothing is invented: a missing or different
# registration is reported, never created or replaced. SetupState is written last, so a failure leaves the pending state for review.
$script:ServerUninstallKey='Registry::HKEY_LOCAL_MACHINE\Software\Microsoft\Windows\CurrentVersion\Uninstall\{B961C010-9B53-4514-9D2A-73A4641E4AAF}_is1'
function Update-ALInstallerRegistrationAfterRecovery($Config,[string]$Release,$Manifest,[string]$ServerKey='Registry::HKEY_LOCAL_MACHINE\Software\AuthLens\Server',[string]$UninstallKey=$script:ServerUninstallKey) {
    $outcome={param($State,$Reason) Write-ALLog "Setup registration: $State ($Reason)"; [pscustomobject]@{state=$State;reason=$Reason}}
    try{
        if(-not(Test-Path -LiteralPath $ServerKey)){return (& $outcome 'not_present' 'No Setup registration exists (installed without Setup); nothing to reconcile.')}
        $record=Get-ItemProperty -LiteralPath $ServerKey
        $state=if($record.PSObject.Properties['SetupState']){[string]$record.SetupState}else{''}
        if($state -ceq 'verified'){
            $registered=if($record.PSObject.Properties['ConfigFile']){[string]$record.ConfigFile}else{''}
            if($registered -and $registered -ine $Config.ConfigFile){return (& $outcome 'conflict' 'The verified Setup registration names another configuration; it was not changed.')}
            return (& $outcome 'already_verified' 'The Setup registration is already verified.')
        }
        if($state -cne 'pending-verification'){return (& $outcome 'not_reconciled' "Unexpected SetupState '$state'; the registration was not changed.")}
        if(-not(Test-Path -LiteralPath $UninstallKey)){return (& $outcome 'not_reconciled' 'The Setup uninstall registration of AuthLens Server is missing; ownership cannot be proven, so nothing was written.')}
        $uninstall=Get-ItemProperty -LiteralPath $UninstallKey
        $app=if($uninstall.PSObject.Properties['Inno Setup: App Path']){[string]$uninstall.'Inno Setup: App Path'}else{''}
        if(-not $app -or -not [IO.Path]::IsPathRooted($app)){return (& $outcome 'not_reconciled' 'The Setup uninstall registration has no program directory; nothing was written.')}
        $app=[IO.Path]::GetFullPath($app).TrimEnd('\')
        $package=Split-Path $Release -Leaf
        $staged=Join-AL (Join-AL (Join-AL (Join-AL (Join-AL $app 'setup') $package) 'payload') $package) 'build-manifest.json'
        $recovered=Join-AL $Release 'build-manifest.json'
        if(-not(Test-Path -LiteralPath $staged -PathType Leaf)){return (& $outcome 'not_reconciled' 'The program directory Setup registered does not contain the recovered release payload; nothing was written.')}
        $stagedManifest=Get-Content -LiteralPath $staged -Raw -Encoding UTF8|ConvertFrom-Json
        if((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash -ine (Get-FileHash -LiteralPath $recovered -Algorithm SHA256).Hash -or $stagedManifest.product -cne 'AuthLens' -or
            $stagedManifest.source_sha -cne $Manifest.source_sha -or $stagedManifest.version -cne $Manifest.version){return (& $outcome 'not_reconciled' 'The payload Setup staged is not the recovered release; nothing was written.')}
        $numeric=(@($Manifest.file_version)|ForEach-Object{[string]$_}) -join '.'
        if($numeric -notmatch '^\d+\.\d+\.\d+\.\d+$'){return (& $outcome 'not_reconciled' 'The release manifest has no four-part file version; nothing was written.')}
        foreach($pair in @(@('Root',$Config.Root),@('ProgramDirectory',$app),@('ConfigFile',$Config.ConfigFile),@('FileVersion',$numeric))){Set-ItemProperty -LiteralPath $ServerKey -Name $pair[0] -Value $pair[1] -Type String}
        Set-ItemProperty -LiteralPath $UninstallKey -Name 'DisplayName' -Value 'AuthLens Server' -Type String
        Set-ItemProperty -LiteralPath $ServerKey -Name 'SetupState' -Value 'verified' -Type String
        & $outcome 'reconciled' "Setup registration verified for $package (program directory $app)."
    }catch{
        & $outcome 'failed' ("The Setup registration could not be reconciled and remains pending for review: " + $_.Exception.Message)
    }
}

function Assert-ALInstallerServerConfiguration($Config) {
    if ($Config.ServiceName -in @('SapLens2','sap-lens','SapLens')) { Stop-AL 'Legacy services are protected.' }
    foreach ($path in $Config.Root,$Config.DataDirectory,$Config.WorkRoot,$Config.ReleasesRoot,$Config.BackupRoot,$Config.ConfigFile,$Config.CertificatePath,$Config.CertificatePasswordFile) {
        if($path.IndexOfAny([char[]]"`r`n`0`"") -ge 0){Stop-AL 'Server paths contain unsupported delimiters.'}
        Assert-ALInstallerPath $path
        if([IO.Path]::GetFullPath($path).TrimEnd('\','/') -ine $path.Replace([IO.Path]::AltDirectorySeparatorChar,[IO.Path]::DirectorySeparatorChar).TrimEnd('\','/')){Stop-AL 'Server paths must be normalized absolute paths without dot segments.'}
        $local=[Environment]::GetFolderPath('LocalApplicationData')
        if($local -and ((Test-ALPathWithin $path (Join-AL $local 'AuthLens')) -or (Test-ALPathWithin $path (Join-AL $local 'Programs\AuthLens Desktop')))){Stop-AL 'Server Setup cannot use the current Desktop application or data profile.'}
    }
}
function Assert-ALInstallerUpgradeIdentity($Previous, $Next) {
    foreach ($manifest in $Previous,$Next) {
        if ($manifest.product -cne 'AuthLens' -or $manifest.source_sha -notmatch '^[a-f0-9]{40}$' -or
            (@($manifest.file_version) -join '.') -notmatch '^\d+\.\d+\.\d+\.\d+$') { Stop-AL 'Upgrade identity is incomplete; retain the installed release and recovery evidence.' }
    }
    $comparison=if ($Previous.PSObject.Properties['version'] -and $Next.PSObject.Properties['version']) { Compare-ALProductVersion $Next.version $Previous.version } else { ([version](@($Next.file_version) -join '.')).CompareTo([version](@($Previous.file_version) -join '.')) }
    if ($comparison -lt 0) { Stop-AL 'Installer downgrades are not supported; use a separately authorized compatible rollback/recovery plan.' }
    if ($comparison -eq 0 -and $Previous.source_sha -ne $Next.source_sha) {
        if (-not $Previous.PSObject.Properties['build_timestamp_utc'] -or -not $Next.PSObject.Properties['build_timestamp_utc']) { Stop-AL 'Same-version update requires a newer verified build identity; silent replacement is refused.' }
        $prevStamp = if ($Previous.build_timestamp_utc -is [datetime]) { $Previous.build_timestamp_utc.ToUniversalTime() } else { [datetime]::Parse([string]$Previous.build_timestamp_utc, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() }
        $nextStamp = if ($Next.build_timestamp_utc -is [datetime]) { $Next.build_timestamp_utc.ToUniversalTime() } else { [datetime]::Parse([string]$Next.build_timestamp_utc, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() }
        if ($nextStamp -le $prevStamp) { Stop-AL 'Same-version update requires a newer verified build identity; silent replacement is refused.' }
    }
}

# Product channel ordering is separate from Windows' four numeric version fields.
function Compare-ALProductVersion([string]$Left, [string]$Right) {
    $values=@()
    foreach ($value in $Left,$Right) {
        if ($value -notmatch '^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})(?:-(alpha|beta|rc)\.([1-9]\d{0,4}))?$') { Stop-AL 'Invalid AuthLens product version; verified release metadata is required.' }
        $rank=if(-not $Matches[4]){3}elseif($Matches[4]-eq 'alpha'){0}elseif($Matches[4]-eq 'beta'){1}else{2}
        $sequence=if($Matches[5]){[int]$Matches[5]}else{0}
        $values+=,@([int]$Matches[1],[int]$Matches[2],[int]$Matches[3],$rank,$sequence)
    }
    for($i=0;$i -lt 5;$i++){if($values[0][$i] -lt $values[1][$i]){return -1};if($values[0][$i] -gt $values[1][$i]){return 1}}
    0
}

function Get-ALServerSetupRegistration {
    $key='Registry::HKEY_LOCAL_MACHINE\Software\AuthLens\Server'
    if(Test-Path -LiteralPath $key){
        $record=Get-ItemProperty -LiteralPath $key
        if($record.PSObject.Properties['Root'] -or $record.PSObject.Properties['ConfigFile'] -or $record.PSObject.Properties['ProgramDirectory']){
            foreach($field in 'Root','ConfigFile','ProgramDirectory'){if(-not $record.PSObject.Properties[$field] -or -not $record.$field){Stop-AL 'Server installer registration is incomplete; review its deployment history before continuing.'}}
        }
        if($record.PSObject.Properties['ConfigFile'] -and $record.ConfigFile){
            return [pscustomobject]@{ConfigFile=[string]$record.ConfigFile;Root=[string]$record.Root;ProgramDirectory=[string]$record.ProgramDirectory}
        }
    }
    $null
}

function Resolve-ALServerSetupConfiguration([string]$ConfigFile='',[string]$InstallRoot='') {
    $registration=Get-ALServerSetupRegistration
    $discoveredRoot=''
    if(-not $ConfigFile){
        if($registration){$ConfigFile=$registration.ConfigFile}
        else{
            $service=Get-ALService 'AuthLens'
            if($service.Exists){
                $parts=@(Split-ALCommandLine $service.PathName)
                if(-not $parts.Count -or $parts[0] -notmatch '^(?<root>[A-Za-z]:[\\/].+)[\\/]releases[\\/]current[\\/]server[\\/]AuthLens\.Api\.exe$'){Stop-AL 'Existing service is not a discoverable managed Server; supply its reviewed configuration explicitly. No service is adopted.'}
                $discoveredRoot=$Matches.root
                $ConfigFile=Join-AL (Join-AL $discoveredRoot 'config') 'deploy.json'
            }else{$ConfigFile=Join-AL (Join-AL $script:DefaultRoot 'config') 'deploy.json'}
        }
    }
    Assert-ALInstallerPath $ConfigFile
    $before=(Get-FileHash -LiteralPath $ConfigFile -Algorithm SHA256).Hash
    $config=Read-AuthLensSettings $ConfigFile -Packaged
    $after=(Get-FileHash -LiteralPath $ConfigFile -Algorithm SHA256).Hash
    if($before -ine $after){Stop-AL 'Deployment configuration changed while loading; repeat detection before continuing.'}
    if($config.ServiceName -cne 'AuthLens'){Stop-AL 'Server Setup supports one canonical AuthLens service per machine. Custom test services use the separate deployment acceptance tooling.'}
    Assert-ALInstallerServerConfiguration $config
    if([IO.Path]::GetFullPath($config.ReleasesRoot).TrimEnd('\','/') -ine [IO.Path]::GetFullPath((Join-AL $config.Root 'releases')) -or
        [IO.Path]::GetFullPath($config.WorkRoot).TrimEnd('\','/') -ine [IO.Path]::GetFullPath((Join-AL $config.Root 'deployment'))){Stop-AL 'Setup requires releases/deployment beneath the selected root. Existing nonstandard layouts need a separately reviewed procedure; no relocation was attempted.'}
    $observed=Get-ALService 'AuthLens'
    if($observed.Exists -and -not(Test-ALServiceBinary $observed.PathName $config)){Stop-AL 'Existing AuthLens service and selected configuration/root disagree. Setup never adopts an unrelated service or relocates its installation.'}
    if($discoveredRoot -and [IO.Path]::GetFullPath($discoveredRoot).TrimEnd('\','/') -ine [IO.Path]::GetFullPath($config.Root).TrimEnd('\','/')){Stop-AL 'Managed service root and discovered configuration disagree; relocation is refused.'}
    $program=[IO.Path]::GetFullPath((Join-AL $config.Root 'app')).TrimEnd('\','/')
    Assert-ALInstallerPath $program
    if($InstallRoot -and [IO.Path]::GetFullPath($InstallRoot).TrimEnd('\','/') -ine $program){Stop-AL 'Explicit program directory conflicts with configuration Root\app. Remove /DIR or select the matching deployment configuration; no path validation was bypassed.'}
    if($registration -and ([IO.Path]::GetFullPath($registration.Root).TrimEnd('\','/') -ine [IO.Path]::GetFullPath($config.Root).TrimEnd('\','/') -or
        [IO.Path]::GetFullPath($registration.ConfigFile) -ine [IO.Path]::GetFullPath($ConfigFile) -or
        [IO.Path]::GetFullPath($registration.ProgramDirectory).TrimEnd('\','/') -ine $program)){Stop-AL 'Registered Server identity and deployment configuration disagree. Relocation is not an upgrade; retain the current installation and review its registration.'}
    [pscustomobject]@{Config=$config;ProgramDirectory=$program;ConfigSha256=$after.ToLowerInvariant();Registered=[bool]$registration}
}

function Assert-ALFreshSetupMetadata([string]$App,[string]$Stage,[string]$Package,[string]$Receipt) {
    # An elevated Setup writes this create-only receipt after its empty-root preflight and extraction.
    # Names alone are not ownership: bind the exact Inno files to this verified payload and their bytes.
    $expected=Join-AL $Stage 'setup-metadata.ini'
    if([IO.Path]::GetFullPath($Receipt) -ine [IO.Path]::GetFullPath($expected)){Stop-AL 'Fresh Setup metadata receipt is outside this payload; retain evidence for explicit recovery.'}
    Test-ALPathTree $Receipt
    $lines=@(Get-Content -LiteralPath $Receipt -Encoding UTF8)
    if($lines.Count -ne 5 -or $lines[0] -cne '[AuthLensSetup]' -or $lines[1] -cne 'schema=1'){Stop-AL 'Fresh Setup metadata receipt is invalid; no files were adopted.'}
    $keys=@('manifest_sha256','unins000.exe','unins000.dat')
    for($i=0;$i -lt $keys.Count;$i++){
        $key=$keys[$i];$match=[regex]::Match($lines[$i+2],'^'+[regex]::Escape($key)+'=([a-f0-9]{64})$')
        if(-not $match.Success){Stop-AL 'Fresh Setup metadata receipt has an invalid inventory; no files were adopted.'}
        $file=if($i -eq 0){Join-AL $Package 'build-manifest.json'}else{Join-AL $App $key}
        Test-ALPathTree $file
        if(-not(Test-Path -LiteralPath $file -PathType Leaf) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ine $match.Groups[1].Value){Stop-AL 'Fresh Setup metadata integrity changed; retain all files and use explicit recovery.'}
    }
}

function Get-ALInstallerFileBytes([object[]]$Files) {
    # Measure-Object emits no object for an empty pipeline in Windows PowerShell 5.1.
    # An explicit Int64 accumulator preserves StrictMode and rejects invalid Length properties.
    [long]$bytes=0
    foreach($file in $Files){$bytes += [long]$file.Length}
    $bytes
}

function Get-ALInstallerPublicErrors {
    # Only literal product errors from the verified helper sources are safe to echo verbatim.
    # Interpolated errors may contain configuration values or child-process output.
    foreach($name in 'AuthLens.Installer.ps1','AuthLens.Deploy.psm1','AuthLens.Paths.ps1','AuthLens.Acl.ps1'){
        $tokens=$null;$errors=$null
        $ast=[Management.Automation.Language.Parser]::ParseFile((Join-AL $PSScriptRoot $name),[ref]$tokens,[ref]$errors)
        if($errors.Count){Stop-AL 'Installer helper source could not be parsed.'}
        foreach($command in $ast.FindAll({param($node) $node -is [Management.Automation.Language.CommandAst] -and $node.GetCommandName() -eq 'Stop-AL'},$true)){
            if($command.CommandElements.Count -gt 1 -and $command.CommandElements[1] -is [Management.Automation.Language.StringConstantExpressionAst]){$command.CommandElements[1].Value}
        }
    }
}

function Assert-ALFailedPreflightOwner([string]$Path) {
    Test-ALPathTree $Path
    $acl=Get-Acl -LiteralPath $Path
    if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544')){Stop-AL 'Failed Setup evidence requires administrative ownership.'}
    $write=[long]852310 -bor [long]1073741824 -bor [long]268435456
    foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
        if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544') -and ([long]$rule.FileSystemRights -band $write)){Stop-AL 'Failed Setup evidence permits non-administrative mutation.'}
    }
}

function Get-ALFailedPreflightInventory($Resolved,[string]$Package,[string]$Stage) {
    Test-ALPathTree $Stage
    $null=Assert-ALAclPlan @([pscustomobject]@{Path=$Stage;Class='private';Role='failed Setup evidence';Recurse=$true}) 'Failed Setup evidence'
    Assert-ALFailedPreflightOwner $Stage
    foreach($directory in @(Get-ALAclItems $Stage|Where-Object PSIsContainer)){Assert-ALFailedPreflightOwner $directory.FullName}
    $tools=Join-AL $Stage 'tools'
    $toolItems=@(Get-ALAclItems $tools)
    $toolFiles=@($toolItems|Where-Object {-not $_.PSIsContainer}|ForEach-Object{$_.FullName.Substring($tools.Length+1).Replace('\','/')}|Sort-Object)
    $toolDirectories=@($script:InstallerTools|Where-Object{$_.Contains('/')}|ForEach-Object{Join-AL $tools $_.Split('/')[0]}|Select-Object -Unique)
    if(($toolFiles -join '|') -cne ((@($script:InstallerTools)+@('installer-tools.json')|Sort-Object) -join '|') -or
        @($toolItems|Where-Object{$_.PSIsContainer -and $_.FullName -ine $tools -and $_.FullName -notin $toolDirectories}).Count){Stop-AL 'Failed Setup helper inventory contains unrelated entries.'}
    $paths=@($Resolved.Config.ConfigFile,(Join-AL $Package 'build-manifest.json'),(Join-AL $Stage 'setup-metadata.ini'),(Join-AL $Stage 'operation-result.json'),(Join-AL $Stage 'transaction-diagnostic.txt'),(Join-AL $Stage 'tools/installer-tools.json'))
    foreach($relative in $script:InstallerTools){$paths+=Join-AL $Stage ('tools/'+$relative)}
    foreach($path in $paths){
        Test-ALPathTree $path
        if(-not(Test-Path -LiteralPath $path -PathType Leaf)){Stop-AL 'Failed Setup evidence file is missing; no files were adopted.'}
        Assert-ALFailedPreflightOwner $path
        [pscustomobject]@{path=[IO.Path]::GetFullPath($path);sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()}
    }
}

function Write-ALFailedPreflightEvidence($Resolved,[string]$Package,[string]$Stage,[string]$OperationId) {
    Assert-ALFreshSetupMetadata $Resolved.ProgramDirectory $Stage $Package (Join-AL $Stage 'setup-metadata.ini')
    $inventory=@(Get-ALFailedPreflightInventory $Resolved $Package $Stage)
    $proof=@{schema=1;operation_id=$OperationId;files=$inventory}|ConvertTo-Json -Depth 6
    $stream=[IO.File]::Open((Join-AL $Stage 'preflight-failure.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $writer=[IO.StreamWriter]::new($stream)
    try{$writer.Write($proof)}finally{$writer.Dispose()}
}

function Assert-ALFailedPreflightEvidence($Resolved,[string]$Package,[string]$Receipt) {
    $stage=Split-Path (Split-Path $Package)
    if([IO.Path]::GetFullPath($Receipt) -ine (Join-AL $stage 'preflight-failure.json')){Stop-AL 'Failure receipt is outside this Setup stage.'}
    Test-ALPathTree $Receipt
    Assert-ALFailedPreflightOwner $Receipt
    $proof=Get-Content -LiteralPath $Receipt -Raw -Encoding UTF8|ConvertFrom-Json
    $result=Get-Content -LiteralPath (Join-AL $stage 'operation-result.json') -Raw -Encoding UTF8|ConvertFrom-Json
    if($proof.schema -ne 1 -or $proof.operation_id -notmatch '^[a-f0-9]{32}$' -or $proof.operation_id -cne $result.operation_id -or
        $result.status -cne 'refused_or_failed' -or $result.stage -cne 'Server installation preflight' -or $result.exit_code -ne 2 -or
        $result.deployment_journal_exists -ne $false -or $result.deployment_journal_status -cne 'not_created_or_unavailable' -or
        $result.deployment_journal_expected -ine (Get-ALJournalPath $Resolved.Config) -or (Test-Path -LiteralPath (Get-ALJournalPath $Resolved.Config))){Stop-AL 'Failure evidence does not prove a pre-deployment preflight refusal; explicit recovery is required.'}
    $actual=@(Get-ALFailedPreflightInventory $Resolved $Package $stage)
    if(@($proof.files).Count -ne $actual.Count){Stop-AL 'Failure evidence inventory is incomplete.'}
    for($i=0;$i -lt $actual.Count;$i++){
        if($proof.files[$i].path -cne $actual[$i].path -or $proof.files[$i].sha256 -cne $actual[$i].sha256){Stop-AL 'Failure evidence integrity changed; no files were adopted.'}
    }
}

function Get-ALServerSetupPlan($Resolved,[string]$Package='',[ValidateSet('Auto','Install','Upgrade','Repair')][string]$Operation='Auto',[string]$SetupMetadataFile='',[string]$FailedPreflightReceipt='') {
    $config=$Resolved.Config
    $access=Get-ALServerAccessPlan $config
    Assert-ALServerSetupFingerprint $Resolved $Resolved.ConfigSha256
    # Nothing here initializes paths, locks, journals, databases, keys or services.
    $kind=Assert-ALInstallerServerPreflight $config
    if($Operation -eq 'Install' -and $kind -ne 'fresh installation'){Stop-AL 'Install was requested but an existing Server was found.'}
    if($Operation -in @('Upgrade','Repair') -and $kind -eq 'fresh installation'){Stop-AL 'The requested operation requires a verified existing Server.'}
    foreach($path in $config.DataDirectory,$config.BackupRoot){
        foreach($protected in (Join-AL $config.Root 'app'),$config.ReleasesRoot,$config.WorkRoot,(Split-Path $config.ConfigFile),(Split-Path $config.CertificatePath),(Join-AL $config.Root 'keys')){
            if(Test-ALPathOverlap $path $protected){Stop-AL 'Data/backup storage overlaps program, deployment, configuration, TLS or key storage.'}
        }
    }
    if(Test-ALPathOverlap $config.DataDirectory $config.BackupRoot){Stop-AL 'Data and pre-deployment backup directories must be separate.'}
    $null=Assert-ALAclPlan @([pscustomobject]@{Path=$config.Root;Class='private';Role='installation root';Recurse=$false}) 'Server installation root'
    $null=Assert-ALAclPlan (Get-ALAclPlan $config) 'Server preflight'
    foreach($file in $config.CertificatePath,$config.CertificatePasswordFile){if(-not(Test-Path -LiteralPath $file -PathType Leaf)){Stop-AL 'TLS certificate/password file is missing; Setup never invents or replaces TLS secrets.'}}
    if(-not (Test-ALInstallerListenAddress $config.ListenAddress)){Stop-AL 'The configured listen address is not assigned to this machine; no listener or interface was changed.'}
    $service=Get-ALService $config.ServiceName
    $listeners=@(Get-ALListener $config.ListenAddress ([int]$config.Port))
    if(@($listeners|Where-Object{-not $service.Exists -or $_ -ne $service.ProcessId}).Count){Stop-AL 'Configured port is owned by another process; it will never be terminated by Setup.'}
    if($kind -eq 'fresh installation' -and (Test-Path -LiteralPath (Join-AL $config.DataDirectory 'authlens.sqlite3'))){Stop-AL 'Existing database without a verified Server identity requires recovery or an explicit isolated restore; empty initialization/adoption is refused.'}
    $manifest=if($Package){Get-ALInstallerPackage $Package}else{$null}
    if($kind -eq 'fresh installation'){
        foreach($directory in $config.DataDirectory,$config.ReleasesRoot,$config.WorkRoot){
            if((Test-Path -LiteralPath $directory) -and @(Get-ChildItem -LiteralPath $directory -Force).Count){Stop-AL 'Fresh installation found retained or unrelated data/program/deployment files. Review recovery; Setup never treats an unregistered populated directory as empty.'}
        }
        $app=Join-AL $config.Root 'app'
        if((Test-Path -LiteralPath $app) -and @(Get-ChildItem -LiteralPath $app -Force).Count){
            $name=if($Package){Split-Path $Package -Leaf}else{''}
            $expected=Join-AL (Join-AL (Join-AL (Join-AL $app 'setup') $name) 'payload') $name
            $stage=Join-AL (Join-AL $app 'setup') $name
            $allowed=@('setup')
            $stageAllowed=@('payload','tools','LICENSE.md','setup-metadata.ini')
            if($FailedPreflightReceipt){
                if(-not $SetupMetadataFile){Stop-AL 'Failure retry requires the original Setup metadata receipt.'}
                Assert-ALFailedPreflightEvidence $Resolved $Package $FailedPreflightReceipt
                $stageAllowed+=@('operation-result.json','transaction-diagnostic.txt','preflight-failure.json')
            }
            if($SetupMetadataFile){
                Assert-ALFreshSetupMetadata $app $stage $Package $SetupMetadataFile
                $allowed+=@('unins000.exe','unins000.dat')
            }
            if(-not $Package -or [IO.Path]::GetFullPath($Package).TrimEnd('\','/') -ine [IO.Path]::GetFullPath($expected) -or
                @(Get-ChildItem -LiteralPath $app -Force|Where-Object Name -notin $allowed).Count -or
                @(Get-ChildItem -LiteralPath (Join-AL $app 'setup') -Force|Where-Object Name -ne $name).Count -or
                @(Get-ChildItem -LiteralPath $stage -Force|Where-Object Name -notin $stageAllowed).Count -or
                @(Get-ChildItem -LiteralPath (Join-AL $stage 'payload') -Force|Where-Object Name -ne $name).Count){Stop-AL 'Fresh program directory is populated beyond this verified Setup payload; explicit recovery is required.'}
        }
        if(Test-Path -LiteralPath $config.Root){
            foreach($entry in Get-ChildItem -LiteralPath $config.Root -Force){if($entry.Name -notin @('app','releases','config','tls','keys','deployment','data','backups')){Stop-AL 'Selected fresh root contains unrelated entries. Choose a dedicated installation root; no cleanup is automatic.'}}
        }
    }
    if($kind -eq 'fresh installation' -and $config.ServiceAccount -ine ('NT SERVICE\'+$config.ServiceName)){Stop-AL 'Fresh Setup supports the virtual service account only. Password-bearing and gMSA provisioning require a separate validated service-logon procedure.'}
    $tlsInfo=$null
    $pendingMigrations=@()
    $upgradeKind=if($Operation -eq 'Repair'){'repair'}elseif($kind -eq 'fresh installation'){'fresh'}else{'binary_only'}
    $schemaSummary=if($kind -eq 'fresh installation'){'New database will be initialized on first start.'}else{'Database schema is up to date (no pending migrations).'}
    if($Package){
        $network=Invoke-ALMaintenance (Join-AL $Package 'server/AuthLens.Api.exe') (@('--server-preflight')+@(Get-ALServiceArguments $config))
        if(-not $network.validated -or -not $network.read_only){Stop-AL 'The packaged Server did not prove read-only network/TLS configuration validation.'}
        if($network.version -cne $manifest.version -or $network.source_sha -cne $manifest.source_sha){Stop-AL 'Verified manifest and Server preflight runtime identity disagree; no installation was provisioned.'}
        if($network.PSObject.Properties['schema'] -and $network.schema -and $network.schema.PSObject.Properties['compatible'] -and -not $network.schema.compatible){Stop-AL 'The data directory was written by a newer AuthLens build; upgrade or downgrade is refused.'}
        if($network.PSObject.Properties['schema'] -and $network.schema -and $network.schema.PSObject.Properties['pending']){$pendingMigrations=@($network.schema.pending)}
        # WP20: the certificate the review page shows, validated by the packaged host against the final network settings (endpoint identities).
        if($network.PSObject.Properties['certificate']){$tlsInfo=$network.certificate}
        $previous=Get-ALLink (Get-ALCurrentLink $config)
        if($previous){
            $old=Get-Content -LiteralPath (Join-AL $previous 'build-manifest.json') -Raw | ConvertFrom-Json
            if($Operation -eq 'Repair' -and ($old.source_sha -ne $manifest.source_sha -or (Compare-ALProductVersion $manifest.version $old.version) -ne 0)){Stop-AL 'Repair requires the identical verified product/build; use Upgrade for a different build.'}
            Assert-ALInstallerUpgradeIdentity $old $manifest
            if($Operation -eq 'Repair' -and $pendingMigrations.Count -gt 0){Stop-AL 'Offline repair requires an up-to-date schema with no pending migrations; use Upgrade for schema changes.'}
            $oldSchema=Invoke-ALMaintenance (Join-AL $previous 'server/AuthLens.Api.exe') @('--schema-info','--data-dir',$config.DataDirectory)
            if(-not $oldSchema.compatible){Stop-AL 'The previous release cannot open the current schema; repair/upgrade rollback is not safe.'}
            if($pendingMigrations.Count -gt 0){
                $upgradeKind='schema_migration'
                $schemaSummary='Pending database schema migration(s): '+($pendingMigrations -join ', ')+' (verified quiesced pre-migration backup and transactional rollback enabled).'
            }
        }
        $payloadFiles=@(Get-ALTreeFiles $Package)
        $stageName=Get-ALReleaseName $Package $manifest
        $staging=Join-AL (Join-AL (Join-AL (Join-AL (Join-AL $config.Root 'app') 'setup') $stageName) 'payload') $stageName
        $packagePath=[IO.Path]::GetFullPath($Package).TrimEnd('\','/')
        foreach($file in $payloadFiles){if((Join-AL $staging $file.FullName.Substring($packagePath.Length+1)).Length -ge 248){Stop-AL 'Staged payload exceeds the supported Windows PowerShell path length. Choose a shorter dedicated root; no file was moved.'}}
        $storage=Get-ALInstallerStoragePlan $config $Package $payloadFiles $manifest $Operation $pendingMigrations.Count
        if(-not $storage.sufficient){
            # The literal refusal stays the public message; the computed breakdown (numbers, volume roots and category names only) travels with it.
            try{Stop-AL 'Insufficient free storage for immutable staging/publication and a verified backup; nothing was provisioned.'}
            catch{$_.Exception.Data['AuthLensStorage']=$storage;throw}
        }
    }
    [pscustomobject]@{schema=1;operation_id=[guid]::NewGuid().ToString('N');operation=$(if($Operation-eq 'Repair'){'repair'}else{$kind});upgrade_kind=$upgradeKind;pending_migrations=$pendingMigrations;pending_migration_count=$pendingMigrations.Count;schema_summary=$schemaSummary;read_only=$true;package_network_database_verified=[bool]$Package;root=$config.Root;program_directory=$Resolved.ProgramDirectory;config_file=$config.ConfigFile;config_sha256=$Resolved.ConfigSha256;data_directory=$config.DataDirectory;backup_directory=$config.BackupRoot;listen_address=$config.ListenAddress;port=$config.Port;service_name=$config.ServiceName;service_account=$config.ServiceAccount;certificate=$config.CertificatePath;allowed_hosts=@($config.AllowedHosts);proxy_hosts=@($config.ProxyHosts);trusted_proxies=@($config.TrustedProxies);firewall='unchanged; no automatic rule creation';access_mode=$access.access_mode;certificate_subject=$(if($tlsInfo){$tlsInfo.subject}else{''});certificate_issuer=$(if($tlsInfo){$tlsInfo.issuer}else{''});certificate_expires=$(if($tlsInfo){$tlsInfo.not_after_utc}else{''});certificate_thumbprint=$(if($tlsInfo){$tlsInfo.thumbprint_sha256}else{''});certificate_self_signed=$(if($tlsInfo){[string][bool]$tlsInfo.self_signed}else{''});certificate_identities=$(if($tlsInfo){@($tlsInfo.required_identities|ForEach-Object{$_.identity})}else{@()});network_access=$access.network_access;version=$(if($manifest){$manifest.version}else{''});source_sha=$(if($manifest){$manifest.source_sha}else{''});storage=$(if($Package){$storage}else{$null});storage_summary=$(if($Package){$storage.summary}else{''});limitations=@('Service-identity key access, encrypted backup verification and final Windows TLS/readiness are mandatory transaction checks.','Custom-account provisioning, automatic firewall changes, destructive uninstall and legacy restore remain separate explicit operations.')}
}

function Get-ALInstallerFreeBytes([string]$Drive){([IO.DriveInfo]::new($Drive)).AvailableFreeSpace}

function Format-ALBytes([long]$Bytes){
    if([Math]::Abs($Bytes) -ge 1GB){return [string]::Format([Globalization.CultureInfo]::InvariantCulture,'{0:0.00} GB',$Bytes/1GB)}
    [string]::Format([Globalization.CultureInfo]::InvariantCulture,'{0:0.0} MB',$Bytes/1MB)
}

# WP34 (INST-117/118): Server Setup free-storage preflight per volume with a breakdown per category. Reservations follow the actual write sequence:
#   setup_staging         Inno copies the verified payload to <Root>\app\setup\<package>\payload\<package>. Zero when -Package IS that staged copy
#                         (the transaction-time recheck after Inno copied it, AuthLens-Transaction.iss); counting it again was double counting.
#   release_publication   Publish-ALRelease copies every file except desktop\ and symbols\ to <ReleasesRoot>\.staging and renames it into place.
#                         Zero when the same release (same name and commit) is already published and is reused (never for Repair).
#   backup_work           ApplicationBackups.WriteArchive: online copies plus payload.zip in <DataDirectory>\backups\work-* (data volume).
#   backup_archive        the sealed archive in BackupRoot (written as .partial, renamed, kept).
#   verification_extract  --backup-verify: unsealed payload.zip plus the staged extraction in the operator's temporary directory.
# The backup source is the data directory without <DataDirectory>\backups (in-app archives and transient work folders WriteArchive never reads).
# An archive is reserved at source + 1% + 1 MB (incompressible data and the envelope). The backup write and its verification run one after the
# other, so a volume reserves its persistent items plus the larger of the two phases, never their sum. Every affected volume keeps a fixed
# 256 MB safety margin (previously 64 MB per reservation, 192 MB on a single-volume installation). Read-only: nothing is created or deleted.
$script:StorageMarginBytes=[long]256MB
function Get-ALInstallerStoragePlan($Config,[string]$Package,[object[]]$PayloadFiles,$Manifest,[string]$Operation='Auto',[int]$PendingMigrationsCount=0) {
    $packagePath=[IO.Path]::GetFullPath($Package).TrimEnd('\','/')
    $name=Get-ALReleaseName $packagePath $Manifest
    $staging=[IO.Path]::GetFullPath((Join-AL (Join-AL (Join-AL (Join-AL (Join-AL $Config.Root 'app') 'setup') $name) 'payload') $name)).TrimEnd('\','/')
    $payload=Get-ALInstallerFileBytes $PayloadFiles
    $server=Get-ALInstallerFileBytes @($PayloadFiles|Where-Object{$relative=$_.FullName.Substring($packagePath.Length+1).Replace('\','/');$relative -notlike 'desktop/*' -and $relative -notlike 'symbols/*'})
    $present=[Collections.Generic.List[string]]::new()
    $stagingBytes=$payload
    if($staging -ieq $packagePath){$stagingBytes=[long]0;$present.Add('staged Setup payload')}
    $publicationBytes=$server
    $published=Join-AL $Config.ReleasesRoot $name
    if($Operation -ne 'Repair' -and $Manifest -and (Test-Path -LiteralPath (Join-AL $published 'build-manifest.json') -PathType Leaf)){
        try{$existing=Get-Content -LiteralPath (Join-AL $published 'build-manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json;if($existing.source_sha -ceq $Manifest.source_sha){$publicationBytes=[long]0;$present.Add('published release (reused)')}}catch{$publicationBytes=$server}
    }
    $dataFiles=if(Test-Path -LiteralPath $Config.DataDirectory){@(Get-ALTreeFiles $Config.DataDirectory)}else{@()}
    $inAppBackups=Join-AL $Config.DataDirectory 'backups'
    $source=Get-ALInstallerFileBytes @($dataFiles|Where-Object{-not (Test-ALPathWithin $_.FullName $inAppBackups)})
    $excluded=(Get-ALInstallerFileBytes $dataFiles)-$source
    $archive=if($source -gt 0){[long]($source+[Math]::Ceiling($source/100)+1MB)}else{[long]0}
    $drive={param($Path) [IO.Path]::GetPathRoot([IO.Path]::GetFullPath($Path)).ToUpperInvariant()}
    $items=@(
        [pscustomobject]@{category='setup_staging';location='program';volume=(& $drive (Join-AL $Config.Root 'app'));phase='persistent';bytes=[long]$stagingBytes},
        [pscustomobject]@{category='release_publication';location='releases';volume=(& $drive $Config.ReleasesRoot);phase='persistent';bytes=[long]$publicationBytes},
        [pscustomobject]@{category='backup_work';location='data';volume=(& $drive $Config.DataDirectory);phase='backup_write';bytes=[long]($source+$archive)},
        [pscustomobject]@{category='backup_archive';location='backups';volume=(& $drive $Config.BackupRoot);phase='backup_write_and_verification';bytes=[long]$archive},
        [pscustomobject]@{category='verification_extract';location='temporary';volume=(& $drive ([IO.Path]::GetTempPath()));phase='verification';bytes=[long]($archive+$source)})
    if($PendingMigrationsCount -gt 0 -and $source -gt 0){
        # Reserve room on the data volume for the internal migration backup and any rollback snapshot preservation.
        $items+=@([pscustomobject]@{category='migration_workspace';location='data';volume=(& $drive $Config.DataDirectory);phase='persistent';bytes=[long]$source})
    }
    $volumes=foreach($volume in @($items|ForEach-Object volume|Select-Object -Unique)){
        $here=@($items|Where-Object volume -eq $volume)
        $sum={param($Phases) [long](@($here|Where-Object{$_.phase -in $Phases}|ForEach-Object bytes)|Measure-Object -Sum).Sum}
        $persistent=& $sum @('persistent','backup_write_and_verification')
        $peak=[Math]::Max((& $sum @('backup_write')),(& $sum @('verification')))
        $required=[long]($persistent+$peak+$script:StorageMarginBytes)
        $available=[long](Get-ALInstallerFreeBytes $volume)
        $deficit=[long][Math]::Max([long]0,[long]($required-$available))
        [pscustomobject]@{volume=$volume;available_bytes=$available;required_bytes=$required;deficit_bytes=$deficit;margin_bytes=$script:StorageMarginBytes;sufficient=($deficit -eq 0)
            items=@($here|ForEach-Object{[pscustomobject]@{category=$_.category;location=$_.location;phase=$_.phase;bytes=$_.bytes}})}
    }
    $volumes=@($volumes)
    $reclaimable=$null
    try{$inventory=Get-ALArtifactInventory $Config;$reclaimable=[pscustomobject]@{bytes=$inventory.eligible_bytes;count=$inventory.eligible_count;cleanup_allowed=$inventory.cleanup_allowed}}catch{$reclaimable=$null}
    $parts=foreach($v in $volumes){
        $detail=(@($v.items|Where-Object{$_.bytes -gt 0}|ForEach-Object{$_.category.Replace('_',' ')+' '+(Format-ALBytes $_.bytes)}) -join ', ')
        if(-not $detail){$detail='no new files'}
        'Volume {0} available {1}, required {2}, deficit {3} ({4}; sequential backup phases counted once; margin {5})' -f $v.volume,(Format-ALBytes $v.available_bytes),(Format-ALBytes $v.required_bytes),(Format-ALBytes $v.deficit_bytes),$detail,(Format-ALBytes $v.margin_bytes)
    }
    $summary=(@($parts) -join '; ')+'.'
    if($present.Count){$summary+=' Already present and not counted again: '+($present -join ', ')+'.'}
    if($excluded -gt 0){$summary+=' In-app backups in the data directory ('+(Format-ALBytes $excluded)+') are not part of the pre-deployment backup.'}
    $sufficient=-not @($volumes|Where-Object{-not $_.sufficient}).Count
    if(-not $sufficient){
        $summary+=' Free the deficit on the named volume before retrying; nothing is deleted automatically.'
        if($reclaimable -and $reclaimable.bytes -gt 0){$summary+=' Superseded installation artifacts eligible for reviewed cleanup: '+(Format-ALBytes $reclaimable.bytes)+' (preview: Deploy-AuthLens.ps1 -Action ArtifactInventory; cleanup only with PruneArtifacts -Yes).'}
        else{$summary+=' Review installation artifacts with Deploy-AuthLens.ps1 -Action ArtifactInventory (read-only).'}
    }
    [pscustomobject]@{schema=1;sufficient=$sufficient;volumes=$volumes;payload_bytes=$payload;server_publication_bytes=$server;backup_source_bytes=$source;in_app_backup_bytes_excluded=$excluded
        archive_reservation_bytes=$archive;already_present=@($present);reclaimable=$reclaimable;summary=$summary}
}

function Get-ALServerInstallationState($Resolved,[string]$Package='',[string]$Metadata='',[string]$FailureReceipt='') {
    $config=$Resolved.Config
    Assert-ALInstallerServerConfiguration $config
    $service=Get-ALService $config.ServiceName
    $journalPath=Get-ALJournalPath $config
    $journalExists=Test-Path -LiteralPath $journalPath
    $state='unknown_or_ambiguous';$actions=@('inspect_evidence');$reason='Ownership or transaction prerequisites need review.'
    if($journalExists){
        $journal=Read-ALJournal $config
        if($journal -and $journal.phase -in $script:CriticalPhases){
            $state='interrupted_deployment';$actions=@('inspect_evidence','recover');$reason='An actual nonterminal or manual-recovery journal exists; program cleanup is unavailable.'
        }elseif($service.Exists -and (Test-ALServiceBinary $service.PathName $config)){
            $state='owned_installation';$reason='Owned service with terminal deployment evidence; readiness and package identity still require validation.'
        }
    }elseif($service.Exists){
        $reason='A service exists without a complete verified transaction history; no artifact is adopted.'
    }elseif((Test-Path -LiteralPath $config.DataDirectory) -and @(Get-ChildItem -LiteralPath $config.DataDirectory -Force).Count){
        $state='protected_application_data';$reason='Retained application data requires isolated restore or recovery; cleanup is unavailable.'
    }elseif(@(foreach($directory in @($config.ReleasesRoot,$config.WorkRoot)){if((Test-Path -LiteralPath $directory) -and @(Get-ChildItem -LiteralPath $directory -Force).Count){$directory}}).Count){
        $reason='Retained release or deployment artifacts exist without a verified transaction; preserve them for review.'
    }else{
        $app=Join-AL $config.Root 'app'
        if(-not(Test-Path -LiteralPath $app) -or -not @(Get-ChildItem -LiteralPath $app -Force).Count){
            $state='clean_program_target';$actions=@('review_fresh_install');$reason='No service, deployment journal or populated program/data directory was found. Configuration, TLS, keys and backups remain protected.'
        }elseif($Package -and $Metadata -and $FailureReceipt){
            try{
                $null=Get-ALServerSetupPlan $Resolved $Package Install $Metadata $FailureReceipt
                $state='verified_failed_setup';$actions=@('read_only_retry','quarantine_program');$reason='Exact package, metadata and failure-receipt checks passed; only program artifacts may be quarantined after explicit approval.'
            }catch{$reason='Failed Setup artifact integrity or ownership is unverified; preserve every artifact.'}
        }
    }
    [pscustomobject]@{read_only=$true;state=$state;reason=$reason;available_actions=$actions;program_directory=(Join-AL $config.Root 'app');deployment_journal_exists=[bool]$journalExists;service_state=$service.State;legacy=(Get-ALInstallerLegacyPresence -ServicesOnly);persistent_data_action='preserve; never delete or adopt'}
}

function Assert-ALProgramQuarantineInventory([string]$Directory,$Files) {
    Test-ALPathTree $Directory
    $actual=@(Get-ALTreeFiles $Directory)
    $seen=@{}
    if($actual.Count -ne @($Files).Count){Stop-AL 'Program quarantine inventory changed; preserve all evidence.'}
    foreach($entry in $Files){
        if($entry.relative -match '(^[\\/]|:|(^|[\\/])\.\.([\\/]|$))' -or $entry.sha256 -notmatch '^[a-f0-9]{64}$'){Stop-AL 'Invalid program quarantine inventory.'}
        $path=[IO.Path]::GetFullPath((Join-AL $Directory $entry.relative))
        if($seen.ContainsKey($path)){Stop-AL 'Duplicate program quarantine inventory path.'};$seen[$path]=$true
        if(-not(Test-ALPathWithin $path $Directory) -or -not(Test-Path -LiteralPath $path -PathType Leaf) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ine $entry.sha256){Stop-AL 'Program quarantine integrity changed; preserve all evidence.'}
    }
}

function Move-ALFailedSetupProgramToEvidence($Resolved,[string]$Package,[string]$Metadata,[string]$FailureReceipt,[string]$EvidenceDirectory,[switch]$Approved) {
    if(-not $Approved){Stop-AL 'Program quarantine requires explicit approval after inspecting the exact program directory and evidence destination.'}
    $config=$Resolved.Config;$app=[IO.Path]::GetFullPath((Join-AL $config.Root 'app'))
    Assert-ALInstallerServerConfiguration $config
    Assert-ALInstallerPath $EvidenceDirectory
    $destination=[IO.Path]::GetFullPath($EvidenceDirectory)
    foreach($protected in @($config.Root,$config.DataDirectory,$config.BackupRoot,$config.ReleasesRoot,$config.WorkRoot,(Split-Path $config.CertificatePath),(Split-Path $config.ConfigFile))){
        if(Test-ALPathOverlap $destination $protected){Stop-AL 'Quarantine storage overlaps protected installation or persistent storage.'}
    }
    if([IO.Path]::GetPathRoot($app) -ine [IO.Path]::GetPathRoot($destination)){Stop-AL 'Program quarantine requires the same volume for an atomic directory move.'}
    foreach($protected in @($config.DataDirectory,$config.BackupRoot,$config.ReleasesRoot,$config.WorkRoot,$config.ConfigFile,$config.CertificatePath,$config.CertificatePasswordFile,(Join-AL $config.Root 'keys'))){
        if(Test-ALPathOverlap $app $protected){Stop-AL 'Protected storage overlaps the program quarantine boundary.'}
    }
    $target=Join-AL $destination 'app';$recordFile=Join-AL $destination 'program-quarantine.json'
    Enter-ALLock $config -MutexOnly
    try{
        Assert-ALServerSetupFingerprint $Resolved $Resolved.ConfigSha256
        if((Get-ALService $config.ServiceName).Exists -or (Test-Path -LiteralPath (Get-ALJournalPath $config)) -or @(Get-ALListener $config.ListenAddress ([int]$config.Port)).Count){Stop-AL 'A service, listener or deployment journal exists; program cleanup is unavailable.'}
        foreach($directory in @($config.DataDirectory,$config.ReleasesRoot,$config.WorkRoot)){
            if((Test-Path -LiteralPath $directory) -and @(Get-ChildItem -LiteralPath $directory -Force).Count){Stop-AL 'Retained data or deployment state forbids program quarantine.'}
        }
        if(Test-Path -LiteralPath $destination){
            Assert-ALFailedPreflightOwner $destination
            Assert-ALFailedPreflightOwner $recordFile
            $record=Get-Content -LiteralPath $recordFile -Raw -Encoding UTF8|ConvertFrom-Json
            if($record.schema -ne 1 -or $record.product -cne 'AuthLens' -or $record.source -ine $app -or $record.target -ine $target -or $record.config_sha256 -cne $Resolved.ConfigSha256 -or $record.phase -notin @('prepared','complete') -or -not @($record.files).Count){Stop-AL 'Quarantine evidence does not belong to this reviewed operation.'}
        }else{
            $null=Get-ALServerSetupPlan $Resolved $Package Install $Metadata $FailureReceipt
            if(-not $FailureReceipt){Stop-AL 'Program quarantine requires a verified failed-preflight receipt.'}
            $null=Assert-ALAclPlan @([pscustomobject]@{Path=$app;Class='private';Role='program quarantine';Recurse=$true}) 'Program quarantine'
            foreach($item in @(Get-ALAclItems $app)){Assert-ALFailedPreflightOwner $item.FullName}
            $files=@(Get-ALTreeFiles $app|ForEach-Object{@{relative=$_.FullName.Substring($app.Length+1);sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}})
            if(-not $files.Count){Stop-AL 'An empty directory is not failed Setup evidence.'}
            $record=[pscustomobject]@{schema=1;product='AuthLens';operation_id=[guid]::NewGuid().ToString('N');phase='prepared';source=$app;target=$target;config_sha256=$Resolved.ConfigSha256;files=$files}
            Assert-ALFailedPreflightOwner (Split-Path $destination)
            New-ALDirectoryWithAcl $destination (New-ALProtectedDirectorySecurity)
            Write-ALInstallerPrivateBytes $recordFile ([Text.Encoding]::UTF8.GetBytes(($record|ConvertTo-Json -Depth 6)))
        }
        $null=Assert-ALAclPlan @([pscustomobject]@{Path=$destination;Class='private';Role='quarantine evidence';Recurse=$true}) 'Program quarantine evidence'
        if(Test-Path -LiteralPath $app){
            if(Test-Path -LiteralPath $target){Stop-AL 'Both original and quarantined program directories exist; no move is safe.'}
            Assert-ALProgramQuarantineInventory $app $record.files
            # Both absolute endpoints are fixed above: Root\app and the new, separate EvidenceDirectory\app.
            # Same-volume Directory.Move is atomic, refuses an existing target and never merges or deletes files.
            [IO.Directory]::Move($app,$target)
        }
        Assert-ALProgramQuarantineInventory $target $record.files
        if($record.phase -ne 'complete'){$record.phase='complete';Write-ALInstallerJournal $recordFile $record}
        if(Test-Path -LiteralPath $app){Stop-AL 'Program target reappeared during cleanup; review concurrent activity.'}
        [pscustomobject]@{quarantined=$true;program_directory=$app;evidence_directory=$destination;operation_id=$record.operation_id;phase='complete';data_deleted=$false;registration='retained; pending verification until successful Setup';next='review a fresh Setup retry; persistent configuration and data were not moved'}
    }finally{Exit-ALLock}
}

function Assert-ALServerSetupFingerprint($Resolved,[string]$Expected){
    if($Expected -and (Get-FileHash -LiteralPath $Resolved.Config.ConfigFile -Algorithm SHA256).Hash -ine $Expected){Stop-AL 'Deployment configuration changed after review; repeat detection and preflight before installation.'}
}

function Test-ALInstallerListenAddress([string]$Address){
    $ip=$null
    if(-not [Net.IPAddress]::TryParse($Address,[ref]$ip)){return $false}
    if([Net.IPAddress]::IsLoopback($ip)){return $true}
    foreach($adapter in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()){
        foreach($unicast in $adapter.GetIPProperties().UnicastAddresses){if($unicast.Address.Equals($ip)){return $true}}
    }
    $false
}

function Get-ALInstallerLegacyPresence([switch]$ServicesOnly){
    $present=@();$unknown=@()
    foreach($name in 'sap-lens','SapLens','SapLens2'){
        try{if((Get-ALService $name).Exists){$present+=('service:'+ $name)}}catch{$unknown+=('service:'+ $name)}
    }
    if(-not $ServicesOnly){foreach($path in 'C:\sap-lens','C:\saplens2'){try{if(Test-Path -LiteralPath $path){$present+=('protected path:'+ $path)}}catch{$unknown+=('protected path:'+ $path)}}}
    [pscustomobject]@{present=$present;unknown=$unknown;policy='read-only presence only; never adopted, modified or deleted'}
}

function Write-ALServerSetupPlan([string]$Path,$Plan) {
    # GUI uses a private INI bridge; automation consumes the same JSON plan on stdout.
    $lines=@('[AuthLens]')
    foreach($name in @('operation_id','operation','upgrade_kind','pending_migrations','pending_migration_count','schema_summary','root','program_directory','config_file','config_sha256','data_directory','backup_directory','listen_address','port','service_name','service_account','certificate','allowed_hosts','proxy_hosts','trusted_proxies','access_mode','network_access','interfaces','wildcard_supported','certificate_subject','certificate_issuer','certificate_expires','certificate_thumbprint','certificate_self_signed','certificate_identities','storage_summary')){
        $value=if($Plan.PSObject.Properties[$name]){@($Plan.$name) -join ', '}else{''}
        if($value.IndexOfAny([char[]]"`r`n`0") -ge 0){Stop-AL 'Setup plan contains invalid line delimiters.'}
        $lines+=($name+'='+$value)
    }
    $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $writer=[IO.StreamWriter]::new($stream,[Text.Encoding]::Unicode)
    try{$writer.Write($lines -join "`r`n")}finally{$writer.Dispose()}
}
function Get-ALServerRepairPlan($Resolved,[string]$Package) {
    $config=$Resolved.Config
    Assert-ALNoPendingRepair $config
    Assert-ALServerSetupFingerprint $Resolved $Resolved.ConfigSha256
    Assert-ALInstallerServerConfiguration $config
    $null=Assert-ALAclPlan (Get-ALAclPlan $config) 'Server repair'
    $journal=Read-ALJournal $config
    if($journal -and $journal.phase -in $script:CriticalPhases){Stop-AL 'Interrupted deployment requires recovery before repair.' 4}
    $service=Get-ALService $config.ServiceName
    if($service.Exists -and $service.State -ne 'Stopped'){Stop-AL 'Offline repair requires the owned service to be stopped explicitly; Setup will not stop a running installation for repair.'}
    if($service.Exists){
        if($service.Account -ine $config.ServiceAccount -or -not(Test-ALServiceBinary $service.PathName $config) -or
            @(Compare-ALServiceArguments @((Split-ALCommandLine $service.PathName)|Select-Object -Skip 1) @(Get-ALServiceArguments $config)).Count){Stop-AL 'Repair service identity or arguments disagree with the reviewed configuration.'}
    }else{
        $identity=Get-ALInstallerServerIdentity $config
        if(-not $identity -or $identity.service_account -ine $config.ServiceAccount -or $identity.data_directory -ine $config.DataDirectory -or $identity.config_file -ine $config.ConfigFile -or $identity.config_sha256 -cne $Resolved.ConfigSha256 -or $config.ServiceAccount -ine "NT SERVICE\$($config.ServiceName)"){Stop-AL 'Missing service repair requires a matching installed product receipt and the default virtual service account; credentials are never inferred.'}
    }
    $previous=Get-ALLink (Get-ALCurrentLink $config)
    if(-not $previous -or -not(Test-ALPathWithin $previous $config.ReleasesRoot)){Stop-AL 'Repair requires an owned release pointer and retained installation identity.'}
    Assert-ALInstallerPath $previous
    $manifest=Get-ALInstallerPackage $Package
    $oldManifest=Join-AL $previous 'build-manifest.json'
    if(-not(Test-Path -LiteralPath $oldManifest) -or (Get-FileHash -LiteralPath $oldManifest).Hash -ine (Get-FileHash -LiteralPath (Join-AL $Package 'build-manifest.json')).Hash){Stop-AL 'Repair requires the exact installed manifest; missing or changed product identity needs manual recovery.'}
    if(-not $service.Exists -and $identity.manifest_sha256 -cne (Get-FileHash -LiteralPath $oldManifest).Hash.ToLowerInvariant()){Stop-AL 'Missing service repair product receipt does not match the retained manifest.'}
    if(-not(Test-Path -LiteralPath (Join-AL $config.DataDirectory 'authlens.sqlite3') -PathType Leaf)){Stop-AL 'Repair refuses a missing database; empty initialization is not repair.'}
    $probe=Invoke-ALMaintenance (Join-AL $Package 'server/AuthLens.Api.exe') (@('--server-preflight')+@(Get-ALServiceArguments $config))
    if(-not $probe.validated -or -not $probe.read_only -or $probe.source_sha -cne $manifest.source_sha -or $probe.version -cne $manifest.version -or @($probe.schema.pending).Count){Stop-AL 'Repair cannot prove package/TLS/database compatibility without schema changes.'}
    [pscustomobject]@{operation='offline repair';previous=$previous;manifest=$manifest;root=$config.Root;program_directory=$Resolved.ProgramDirectory;config_file=$config.ConfigFile;config_sha256=$Resolved.ConfigSha256;data_directory=$config.DataDirectory;backup_directory=$config.BackupRoot;listen_address=$config.ListenAddress;port=$config.Port;service_name=$config.ServiceName;service_account=$config.ServiceAccount;certificate=$config.CertificatePath;allowed_hosts=@($config.AllowedHosts);proxy_hosts=@($config.ProxyHosts);trusted_proxies=@($config.TrustedProxies);operation_id=[guid]::NewGuid().ToString('N')}
}

function Invoke-ALInstallerServerRepair($Resolved,[string]$Package) {
    $config=$Resolved.Config
    Enter-ALLock $config
    try{
        $plan=Get-ALServerRepairPlan $Resolved $Package
        $null=New-ALRun $config 'installer-repair'
        if(-not $script:RunFolder -or -not(Test-ALPathWithin $script:RunFolder $config.WorkRoot)){Stop-AL 'Repair evidence directory is outside the deployment workspace; no files were activated.'}
        Save-ALInstallerRecoveryTools $script:RunFolder
        $exe=Join-AL $Package 'server/AuthLens.Api.exe'
        $backup=Invoke-ALMaintenance $exe @('--backup-local',$config.BackupRoot,'--data-dir',$config.DataDirectory)
        $verified=Invoke-ALMaintenance $exe @('--backup-verify',$backup.file,'--data-dir',$config.DataDirectory)
        if(-not $verified.verified -or $verified.sha256 -cne $backup.sha256){Stop-AL 'Repair backup verification failed; no release pointer or service was changed.'}
        $candidate=Publish-ALRelease $config $Package $plan.manifest -RepairId ([guid]::NewGuid().ToString('N'))
        $journal=[pscustomobject]@{schema=2;operation='offline repair';phase='prepared';root=$config.Root;config_file=$config.ConfigFile;config_sha256=$Resolved.ConfigSha256;service_name=$config.ServiceName;service_account=$config.ServiceAccount;source_sha=$plan.manifest.source_sha;version=$plan.manifest.version;from_release=$plan.previous;to_release=$candidate;backup=$backup;run=$script:RunFolder}
        $path=Join-AL $script:RunFolder 'repair-journal.json'
        Write-ALInstallerJournal $path $journal
        $marker=Join-AL $config.WorkRoot 'repair-pending.json'
        $stream=[IO.File]::Open($marker,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try{$bytes=[Text.Encoding]::UTF8.GetBytes($path);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
        $activated=$false
        try{
            # Recheck immediately before the only pointer mutation; never replace damaged bytes in place.
            $observed=Get-ALService $config.ServiceName
            if($observed.Exists -and $observed.State -ne 'Stopped'){Stop-AL 'Service started during offline repair; publication was retained but not activated.'}
            $journal.phase='switching';Write-ALInstallerJournal $path $journal
            Set-ALLink (Get-ALCurrentLink $config) $candidate
            $activated=$true
            if(-not $observed.Exists){Install-ALService $config}
            Grant-ALAccess $config
            Start-ALService $config.ServiceName
            $null=Wait-ALReady $config $plan.manifest.source_sha $plan.manifest.version
            $journal.phase='complete';Write-ALInstallerJournal $path $journal
            Remove-Item -LiteralPath $marker -ErrorAction Stop
            @{repaired=$true;release=$candidate;preserved_damaged_release=$plan.previous;backup=$backup.file;run=$script:RunFolder}
        }catch{
            # The previous payload may be damaged: keep it for forensic recovery, never claim it is a working rollback.
            if($activated){try{Stop-ALService $config.ServiceName ([int]$config.StopTimeoutSeconds)}catch{}}
            $journal.phase='manual_recovery_required';Write-ALInstallerJournal $path $journal
            Stop-AL 'Offline repair did not verify readiness. Service stop was attempted; both payloads, verified backup and repair journal are preserved. Review recovery before restarting.' 4
        }
    }finally{Exit-ALLock}
}

function Invoke-ALInstallerRepairRecover($Config) {
    # Caller owns the deployment lock. Legacy journals lack the bindings required for unattended recovery.
    $marker=Join-AL $Config.WorkRoot 'repair-pending.json'
    $path=[IO.File]::ReadAllText($marker).Trim()
    if(-not [IO.Path]::IsPathRooted($path) -or -not(Test-ALPathWithin $path (Join-AL $Config.WorkRoot 'runs')) -or (Split-Path $path -Leaf) -cne 'repair-journal.json'){Stop-AL 'Repair recovery journal path is outside its approved evidence directory.' 4}
    Assert-ALInstallerPath $path
    $journal=Get-Content -LiteralPath $path -Raw -Encoding UTF8|ConvertFrom-Json
    if($journal.schema -ne 2 -or $journal.operation -cne 'offline repair' -or $journal.root -ine $Config.Root -or $journal.config_file -ine $Config.ConfigFile -or $journal.service_name -cne $Config.ServiceName -or $journal.service_account -ine $Config.ServiceAccount -or $journal.config_sha256 -cne (Get-FileHash -LiteralPath $Config.ConfigFile).Hash.ToLowerInvariant() -or $journal.source_sha -notmatch '^[a-f0-9]{40}$' -or $journal.backup.sha256 -notmatch '^[a-f0-9]{64}$'){Stop-AL 'Repair recovery bindings are incomplete or changed; retain the journal for manual review.' 4}
    foreach($release in $journal.from_release,$journal.to_release){
        if(-not(Test-ALPathWithin $release $Config.ReleasesRoot)){Stop-AL 'Repair recovery release is outside the owned release root.' 4}
        Assert-ALInstallerPath $release
    }
    if($journal.phase -notin @('prepared','switching','manual_recovery_required','complete')){Stop-AL 'Unsupported repair recovery checkpoint.' 4}
    $current=Get-ALLink (Get-ALCurrentLink $Config)
    if($current -notin @($journal.from_release,$journal.to_release)){Stop-AL 'Repair recovery refuses an unrelated active release.' 4}
    if(-not(Test-Path -LiteralPath (Join-AL $Config.DataDirectory 'authlens.sqlite3') -PathType Leaf)){Stop-AL 'Repair recovery refuses missing application data.' 4}
    $manifest=Get-ALInstallerPackage $journal.to_release -PublishedServer
    $original=Join-AL $journal.from_release 'build-manifest.json'
    if($manifest.source_sha -cne $journal.source_sha -or $manifest.version -cne $journal.version -or -not(Test-Path -LiteralPath $original) -or (Get-FileHash -LiteralPath $original).Hash -ine (Get-FileHash -LiteralPath (Join-AL $journal.to_release 'build-manifest.json')).Hash){Stop-AL 'Repair recovery payload differs from the retained installed identity.' 4}
    $service=Get-ALService $Config.ServiceName
    if($service.Exists){
        if($service.Account -ine $Config.ServiceAccount -or -not(Test-ALServiceBinary $service.PathName $Config) -or @(Compare-ALServiceArguments @((Split-ALCommandLine $service.PathName)|Select-Object -Skip 1) @(Get-ALServiceArguments $Config)).Count){Stop-AL 'Repair recovery service ownership is not verified.' 4}
    }else{
        $identity=Get-ALInstallerServerIdentity $Config
        if(-not $identity -or $Config.ServiceAccount -ine "NT SERVICE\$($Config.ServiceName)" -or $identity.service_account -ine $Config.ServiceAccount -or $identity.config_file -ine $Config.ConfigFile -or $identity.data_directory -ine $Config.DataDirectory -or $identity.config_sha256 -cne $journal.config_sha256 -or $identity.manifest_sha256 -cne (Get-FileHash -LiteralPath $original).Hash.ToLowerInvariant()){Stop-AL 'Missing service recovery requires matching installed ownership and virtual identity.' 4}
    }
    $exe=Join-AL $journal.to_release 'server/AuthLens.Api.exe'
    $verified=Invoke-ALMaintenance $exe @('--backup-verify',$journal.backup.file,'--data-dir',$Config.DataDirectory)
    if(-not $verified.verified -or $verified.sha256 -cne $journal.backup.sha256){Stop-AL 'Repair recovery backup no longer verifies; no service was changed.' 4}
    $probe=Invoke-ALMaintenance $exe (@('--server-preflight')+@(Get-ALServiceArguments $Config))
    if(-not $probe.validated -or -not $probe.read_only -or $probe.source_sha -cne $manifest.source_sha -or $probe.version -cne $manifest.version -or @($probe.schema.pending).Count){Stop-AL 'Repair recovery cannot prove TLS/database/schema compatibility.' 4}
    try{
        if($service.Exists){Stop-ALService $Config.ServiceName ([int]$Config.StopTimeoutSeconds)}
        $journal.phase='switching';Write-ALInstallerJournal $path $journal
        Set-ALLink (Get-ALCurrentLink $Config) $journal.to_release
        if(-not $service.Exists){Install-ALService $Config}
        Grant-ALAccess $Config
        Start-ALService $Config.ServiceName
        $null=Wait-ALReady $Config $manifest.source_sha $manifest.version
        $journal.phase='complete';Write-ALInstallerJournal $path $journal
        Remove-Item -LiteralPath $marker -ErrorAction Stop
        @{recovered=$true;repaired=$true;release=$journal.to_release;preserved_damaged_release=$journal.from_release;backup=$journal.backup.file;run=$journal.run}
    }catch{
        try{Stop-ALService $Config.ServiceName ([int]$Config.StopTimeoutSeconds)}catch{}
        $journal.phase='manual_recovery_required';Write-ALInstallerJournal $path $journal
        Stop-AL 'Repair recovery failed readiness; journal, backup and both payloads remain available.' 4
    }
}

function Get-ALServerUninstallPlan($Resolved) {
    $config=$Resolved.Config
    Assert-ALServerSetupFingerprint $Resolved $Resolved.ConfigSha256
    Assert-ALInstallerServerConfiguration $config
    $null=Assert-ALAclPlan (Get-ALAclPlan $config) 'Server uninstall'
    foreach($name in 'repair-pending.json','firewall-pending.json'){
        if(Test-Path -LiteralPath (Join-AL $config.WorkRoot $name)){Stop-AL 'Pending repair/firewall recovery must finish before uninstall.' 4}
    }
    $deployment=Read-ALJournal $config
    if($deployment -and $deployment.phase -in $script:CriticalPhases){Stop-AL 'Pending deployment recovery must finish before uninstall.' 4}
    $identity=Get-ALInstallerServerIdentity $config
    if(-not $identity -or $identity.config_file -ine $config.ConfigFile -or $identity.config_sha256 -cne $Resolved.ConfigSha256 -or $identity.data_directory -ine $config.DataDirectory -or $identity.service_account -ine $config.ServiceAccount){Stop-AL 'Uninstall requires a matching installed-product receipt and unchanged deployment configuration.'}
    $release=Get-ALLink (Get-ALCurrentLink $config)
    if(-not $release -or -not(Test-ALPathWithin $release $config.ReleasesRoot)){Stop-AL 'Uninstall release ownership is not verified.'}
    $manifest=Get-ALInstallerPackage $release -PublishedServer
    if($identity.manifest_sha256 -cne (Get-FileHash -LiteralPath (Join-AL $release 'build-manifest.json')).Hash.ToLowerInvariant()){Stop-AL 'Uninstall installed manifest disagrees with the ownership receipt.'}
    $service=Get-ALService $config.ServiceName
    if($service.Exists -and ($service.Account -ine $config.ServiceAccount -or -not(Test-ALServiceBinary $service.PathName $config) -or @(Compare-ALServiceArguments @((Split-ALCommandLine $service.PathName)|Select-Object -Skip 1) @(Get-ALServiceArguments $config)).Count)){Stop-AL 'Uninstall refuses an unrelated service registration.'}
    if(-not(Test-Path -LiteralPath (Join-AL $config.DataDirectory 'authlens.sqlite3') -PathType Leaf)){Stop-AL 'Uninstall cannot verify a recovery backup for missing application data.'}
    $rules=@(Get-ALOwnedFirewallReceipts $config)
    [pscustomobject]@{operation='uninstall';read_only=$true;root=$config.Root;program_directory=$Resolved.ProgramDirectory;config_file=$config.ConfigFile;config_sha256=$Resolved.ConfigSha256;instance_id=$identity.instance_id;release=$release;manifest=$manifest;service=$service;firewall_rules=@($rules|ForEach-Object{$_.name});data_retention='preserve all';preserved_paths=@($config.DataDirectory,$config.BackupRoot,$config.ReleasesRoot,$config.WorkRoot,$config.ConfigFile,$config.CertificatePath,$config.CertificatePasswordFile,(Join-AL $config.Root 'keys'))}
}

function Invoke-ALInstallerServerUninstall($Resolved) {
    $config=$Resolved.Config
    Enter-ALLock $config
    try{
        $plan=Get-ALServerUninstallPlan $Resolved
        $pending=Join-AL $config.WorkRoot 'uninstall-pending.json'
        $exe=Join-AL $plan.release 'server/AuthLens.Api.exe'
        if(Test-Path -LiteralPath $pending){
            $journal=Get-Content -LiteralPath $pending -Raw -Encoding UTF8|ConvertFrom-Json
            if($journal.schema -ne 1 -or $journal.operation -cne 'uninstall' -or $journal.root -ine $config.Root -or $journal.config_sha256 -cne $Resolved.ConfigSha256 -or $journal.instance_id -cne $plan.instance_id -or $journal.release -ine $plan.release -or $journal.backup.sha256 -notmatch '^[a-f0-9]{64}$' -or -not(Test-ALPathWithin $journal.run (Join-AL $config.WorkRoot 'runs'))){Stop-AL 'Uninstall recovery bindings changed; preserve the journal for manual review.' 4}
        }else{
            $null=New-ALRun $config 'installer-uninstall'
            Save-ALInstallerRecoveryTools $script:RunFolder
            $backup=Invoke-ALMaintenance $exe @('--backup-local',$config.BackupRoot,'--data-dir',$config.DataDirectory)
            $journal=[pscustomobject]@{schema=1;operation='uninstall';phase='backup';root=$config.Root;instance_id=$plan.instance_id;config_sha256=$Resolved.ConfigSha256;release=$plan.release;backup=$backup;run=$script:RunFolder;data_retention='preserve all'}
            Write-ALInstallerJournal $pending $journal
        }
        $verified=Invoke-ALMaintenance $exe @('--backup-verify',$journal.backup.file,'--data-dir',$config.DataDirectory)
        if(-not $verified.verified -or $verified.sha256 -cne $journal.backup.sha256){Stop-AL 'Uninstall backup verification failed; no service or firewall was changed.' 4}
        # All persistent files, certificates, keys, payloads and recovery evidence remain in place.
        $journal.phase='removing-service';Write-ALInstallerJournal $pending $journal
        if($plan.service.Exists){Stop-ALService $config.ServiceName ([int]$config.StopTimeoutSeconds)}
        $null=Invoke-ALInstallerFirewallChange $config '' -Remove -Approved -LockHeld
        $observed=Get-ALService $config.ServiceName
        if($observed.Exists){
            if($observed.State -ne 'Stopped' -or $observed.Account -ine $config.ServiceAccount -or -not(Test-ALServiceBinary $observed.PathName $config)){Stop-AL 'Uninstall service changed or did not stop; registration was preserved.' 4}
            $removed=Invoke-ALProcess 'sc.exe' @('delete',$config.ServiceName) ''
            if($removed.ExitCode -ne 0 -or (Get-ALService $config.ServiceName).Exists){Stop-AL 'Service removal has not verified; retain the uninstall journal and retry explicit recovery after handles close.' 4}
        }
        $journal.phase='complete';Write-ALInstallerJournal (Join-AL $journal.run 'uninstall-journal.json') $journal
        Remove-Item -LiteralPath $pending -ErrorAction Stop
        @{uninstalled=$true;service_removed=$true;data_retention='preserve all';preserved_paths=$plan.preserved_paths;backup=$journal.backup.file;run=$journal.run}
    }finally{Exit-ALLock}
}

function Get-ALInstallerFirewallPlan($Config,[string]$Sources,[string]$Profiles='Private',[switch]$AllowOwnedUpdate) {
    $ip=$null
    if(-not [Net.IPAddress]::TryParse($Config.ListenAddress,[ref]$ip)){Stop-AL 'Firewall requires an explicit listening IP.'}
    if([Net.IPAddress]::IsLoopback($ip)){
        if($Sources){Stop-AL 'Loopback deployments do not accept inbound firewall exceptions.'}
        return [pscustomobject]@{required=$false;remote_addresses=@();profiles=@();port=$Config.Port;local_address=$Config.ListenAddress}
    }
    $addresses=@($Sources.Split(',')|ForEach-Object{$_.Trim()}|Where-Object{$_}|Sort-Object -Unique)
    if(-not $addresses.Count){Stop-AL 'Firewall approval requires explicit source IP addresses or subnets.'}
    foreach($source in $addresses){
        $parts=$source.Split('/');$address=$null
        if($parts.Count -gt 2 -or -not [Net.IPAddress]::TryParse($parts[0],[ref]$address) -or $address.Equals([Net.IPAddress]::Any) -or $address.Equals([Net.IPAddress]::IPv6Any)){
            Stop-AL 'Firewall sources must be explicit IP addresses or restricted CIDR subnets; aliases and wildcards are refused.'
        }
        if($parts.Count -eq 2){
            $prefix=0;$max=if($address.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork){32}else{128}
            if(-not [int]::TryParse($parts[1],[ref]$prefix) -or $prefix -lt 1 -or $prefix -gt $max){Stop-AL 'Firewall subnet prefix is invalid or unrestricted.'}
        }
    }
    $selected=@($Profiles.Split(',')|ForEach-Object{$_.Trim()}|Sort-Object -Unique)
    if(-not $selected.Count -or @($selected|Where-Object{$_ -notin @('Private','Domain')}).Count){Stop-AL 'Firewall profiles must explicitly select Private and/or Domain; Public and Any are refused.'}
    if(-not $AllowOwnedUpdate -and (Test-Path -LiteralPath $Config.WorkRoot) -and @(Get-ChildItem -LiteralPath $Config.WorkRoot -Filter 'firewall-*.json' -File).Count){Stop-AL 'Existing Setup firewall evidence requires ownership/recovery review before changing scope. No rule was updated or duplicated.'}
    [pscustomobject]@{required=$true;remote_addresses=$addresses;profiles=$selected;port=[int]$Config.Port;local_address=$Config.ListenAddress}
}

function Install-ALInstallerFirewallRule($Config,$Plan,[switch]$Approved,[switch]$OwnedHistoryVerified) {
    if(-not $Plan.required){return @{changed=$false;reason='loopback'}}
    if(-not $Approved){Stop-AL 'Firewall changes require explicit security approval.'}
    $null=Get-ALInstallerFirewallPlan $Config ($Plan.remote_addresses -join ',') ($Plan.profiles -join ',') -AllowOwnedUpdate:$OwnedHistoryVerified
    # A fresh, uniquely named rule is used; administrator-created rules are never edited or removed.
    # Persist intent before the OS mutation so interrupted work can be identified without inferring ownership by display name.
    $id=[guid]::NewGuid().ToString('N')
    $name='AuthLens-Setup-'+$id
    $receipt=Join-AL $Config.WorkRoot ('firewall-'+$id+'.json')
    $record=[ordered]@{schema=1;owner='AuthLens Setup';name=$name;root=$Config.Root;phase='prepared';plan=$Plan}
    $stream=[IO.File]::Open($receipt,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $writer=[IO.StreamWriter]::new($stream)
    try{$writer.Write(($record|ConvertTo-Json -Depth 6));$writer.Flush();$stream.Flush($true)}finally{$writer.Dispose()}
    try{
        $null=New-NetFirewallRule -PolicyStore PersistentStore -Name $name -DisplayName 'AuthLens Server (Setup owned)' -Group 'AuthLens Setup' -Direction Inbound -Action Allow -Enabled True -Protocol TCP -LocalAddress $Plan.local_address -LocalPort $Plan.port -RemoteAddress $Plan.remote_addresses -Profile $Plan.profiles -Service $Config.ServiceName -ErrorAction Stop
        Assert-ALOwnedFirewallRule $Config $record
        $record.phase='applied'
        Write-ALInstallerJournal $receipt $record
    }catch{
        # Only this transaction's unpredictable rule ID can be rolled back.
        Remove-NetFirewallRule -PolicyStore PersistentStore -Name $name -ErrorAction SilentlyContinue
        Stop-AL 'Firewall provisioning failed; its uniquely named rule was removed where possible. Preserve the receipt and verify Windows Firewall before retrying.' 4
    }
    @{changed=$true;name=$name;receipt=$receipt}
}

function Get-ALFirewallAddressIdentity([string]$Value) {
    $parts=$Value.Split('/');$ip=$null
    if($parts.Count -gt 2 -or -not [Net.IPAddress]::TryParse($parts[0],[ref]$ip)){Stop-AL 'Firewall address identity cannot be proven.'}
    $bytes=$ip.GetAddressBytes();$width=$bytes.Length*8;$prefix=$width
    if($parts.Count -eq 2){
        if(-not [int]::TryParse($parts[1],[ref]$prefix)){
            $mask=$null
            if(-not [Net.IPAddress]::TryParse($parts[1],[ref]$mask) -or $mask.GetAddressBytes().Length -ne $bytes.Length){Stop-AL 'Firewall subnet mask cannot be proven.'}
            $prefix=0;$zero=$false
            foreach($octet in $mask.GetAddressBytes()){for($bit=7;$bit -ge 0;$bit--){if($octet -band (1 -shl $bit)){if($zero){Stop-AL 'Firewall subnet mask is not contiguous.'};$prefix++}else{$zero=$true}}}
        }
        if($prefix -lt 1 -or $prefix -gt $width){Stop-AL 'Unrestricted or invalid firewall subnet identity.'}
    }
    for($bit=0;$bit -lt $width;$bit++){if($bit -ge $prefix){$index=[int][Math]::Floor($bit/8);$bytes[$index]=$bytes[$index] -band (255 -bxor (1 -shl (7-($bit%8))))}}
    ([BitConverter]::ToString($bytes))+'/'+$prefix
}
function Get-ALNativeFirewallState([string]$Name) {
    $rules=@(Get-NetFirewallRule -PolicyStore PersistentStore -Name $Name -ErrorAction SilentlyContinue)
    if(-not $rules.Count){return $null}
    if($rules.Count -ne 1){Stop-AL 'Firewall rule name is ambiguous; nothing was changed.'}
    $rule=$rules[0]
    $address=$rule|Get-NetFirewallAddressFilter -ErrorAction Stop
    $port=$rule|Get-NetFirewallPortFilter -ErrorAction Stop
    $service=$rule|Get-NetFirewallServiceFilter -ErrorAction Stop
    $application=$rule|Get-NetFirewallApplicationFilter -ErrorAction Stop
    $security=$rule|Get-NetFirewallSecurityFilter -ErrorAction Stop
    $interface=$rule|Get-NetFirewallInterfaceFilter -ErrorAction Stop
    $interfaceType=$rule|Get-NetFirewallInterfaceTypeFilter -ErrorAction Stop
    [pscustomobject]@{name=$rule.Name;group=$rule.Group;direction=[string]$rule.Direction;action=[string]$rule.Action;enabled=([string]$rule.Enabled -eq 'True');profiles=([string]$rule.Profile);edge=[string]$rule.EdgeTraversalPolicy;protocol=[string]$port.Protocol;local_ports=@($port.LocalPort);remote_ports=@($port.RemotePort);local_addresses=@($address.LocalAddress);remote_addresses=@($address.RemoteAddress);service=$service.Service;program=$application.Program;authentication=[string]$security.Authentication;encryption=[string]$security.Encryption;override_block=[bool]$security.OverrideBlockRules;local_user=[string]$security.LocalUser;remote_user=[string]$security.RemoteUser;remote_machine=[string]$security.RemoteMachine;interfaces=@($interface.InterfaceAlias);interface_type=[string]$interfaceType.InterfaceType}
}
function Assert-ALFirewallOwnershipRecord($Config,$Record) {
    if($Record.schema -ne 1 -or $Record.owner -cne 'AuthLens Setup' -or $Record.root -ine $Config.Root -or $Record.name -notmatch '^AuthLens-Setup-([a-f0-9]{32})$'){Stop-AL 'Firewall ownership receipt is invalid; administrator rules were preserved.'}
    $id=$Matches[1]
    if([int]$Record.plan.port -lt 1 -or [int]$Record.plan.port -gt 65535){Stop-AL 'Firewall receipt port is invalid.'}
    $scope=[pscustomobject]@{ListenAddress=$Record.plan.local_address;Port=$Record.plan.port;WorkRoot=$Config.WorkRoot}
    $validated=Get-ALInstallerFirewallPlan $scope ($Record.plan.remote_addresses -join ',') ($Record.plan.profiles -join ',') -AllowOwnedUpdate
    if(-not $validated.required){Stop-AL 'Firewall receipt cannot authorize loopback exposure.'}
    $Record|Add-Member -NotePropertyName receipt -NotePropertyValue (Join-AL $Config.WorkRoot ('firewall-'+$id+'.json')) -Force
}
function Assert-ALOwnedFirewallRule($Config,$Record,[bool]$Enabled=$true) {
    Assert-ALFirewallOwnershipRecord $Config $Record
    $rule=Get-ALNativeFirewallState $Record.name
    if(-not $rule){Stop-AL 'Owned firewall rule is missing; explicit firewall recovery is required.'}
    $profiles=@($rule.profiles.Split(',')|ForEach-Object{$_.Trim()}|Sort-Object)
    $expected=@($Record.plan.profiles|Sort-Object)
    if($rule.group -cne 'AuthLens Setup' -or $rule.direction -ne 'Inbound' -or $rule.action -ne 'Allow' -or $rule.enabled -ne $Enabled -or $rule.edge -ne 'Block' -or
        $rule.protocol -notin @('TCP','6') -or (@($rule.local_ports)-join ',') -ne [string]$Record.plan.port -or (@($rule.remote_ports)-join ',') -ne 'Any' -or
        $rule.service -ine $Config.ServiceName -or $rule.program -ne 'Any' -or ($profiles -join ',') -ine ($expected -join ',') -or
        $rule.authentication -ne 'NotRequired' -or $rule.encryption -ne 'NotRequired' -or $rule.override_block -or $rule.local_user -ne 'Any' -or $rule.remote_user -ne 'Any' -or $rule.remote_machine -ne 'Any' -or
        (@($rule.interfaces)-join ',') -ne 'Any' -or $rule.interface_type -ne 'Any'){Stop-AL 'Firewall definition differs from its ownership receipt; administrator changes were preserved.'}
    $actualLocal=@($rule.local_addresses|ForEach-Object{Get-ALFirewallAddressIdentity $_}|Sort-Object)
    $actualRemote=@($rule.remote_addresses|ForEach-Object{Get-ALFirewallAddressIdentity $_}|Sort-Object)
    $expectedRemote=@($Record.plan.remote_addresses|ForEach-Object{Get-ALFirewallAddressIdentity $_}|Sort-Object)
    if(($actualLocal -join ',') -cne (Get-ALFirewallAddressIdentity $Record.plan.local_address) -or ($actualRemote -join ',') -cne ($expectedRemote -join ',')){Stop-AL 'Firewall addresses differ from their approved scope; administrator changes were preserved.'}
}
function New-ALNativeOwnedFirewallRule($Config,$Record) {
    Assert-ALFirewallOwnershipRecord $Config $Record
    $null=New-NetFirewallRule -PolicyStore PersistentStore -Name $Record.name -DisplayName 'AuthLens Server (Setup owned)' -Group 'AuthLens Setup' -Direction Inbound -Action Allow -Enabled True -Protocol TCP -LocalAddress $Record.plan.local_address -LocalPort $Record.plan.port -RemoteAddress $Record.plan.remote_addresses -Profile $Record.plan.profiles -Service $Config.ServiceName -EdgeTraversalPolicy Block -ErrorAction Stop
}
function Get-ALOwnedFirewallReceipts($Config) {
    if(-not(Test-Path -LiteralPath $Config.WorkRoot)){return @()}
    $records=@()
    foreach($file in Get-ChildItem -LiteralPath $Config.WorkRoot -Filter 'firewall-*.json' -File){
        if($file.Name -eq 'firewall-pending.json'){continue}
        $record=Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8|ConvertFrom-Json
        Assert-ALFirewallOwnershipRecord $Config $record
        if($file.FullName -ine $record.receipt){Stop-AL 'Unrecognized firewall evidence was preserved; no rule was adopted.'}
        if($record.phase -eq 'applied'){Assert-ALOwnedFirewallRule $Config $record;$records+=$record}
        elseif($record.phase -in @('removed','superseded','aborted')){if(Get-ALNativeFirewallState $record.name){Stop-AL 'An inactive ownership receipt still has a rule; explicit firewall recovery is required.'}}
        else{Stop-AL 'Interrupted firewall evidence requires recovery before another mutation.' 4}
    }
    ,$records
}
function Test-ALInstallerFirewallRecoveryNeeded($Config) {
    if(Test-Path -LiteralPath (Join-AL $Config.WorkRoot 'firewall-pending.json')){return $true}
    if(Test-Path -LiteralPath $Config.WorkRoot){
        foreach($file in Get-ChildItem -LiteralPath $Config.WorkRoot -Filter 'firewall-*.json' -File){
            if((Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8|ConvertFrom-Json).phase -eq 'prepared'){return $true}
        }
    }
    $false
}
function Invoke-ALInstallerFirewallChange($Config,[string]$Sources,[string]$Profiles='Private',[switch]$Remove,[switch]$Approved,[switch]$LockHeld) {
    if(-not $Approved){Stop-AL 'Firewall changes require explicit security approval.'}
    if(-not $LockHeld){Enter-ALLock $Config}
    try{
        $pending=Join-AL $Config.WorkRoot 'firewall-pending.json'
        if(Test-Path -LiteralPath $pending){Stop-AL 'Interrupted firewall transaction requires recovery.' 4}
        $records=Get-ALOwnedFirewallReceipts $Config
        if(@($records).Count -gt 1){Stop-AL 'Multiple active owned rules require explicit recovery review; no scope was changed.'}
        $previous=if(@($records).Count){$records[0]}else{$null}
        $plan=if(-not $Remove){Get-ALInstallerFirewallPlan $Config $Sources $Profiles -AllowOwnedUpdate}else{$null}
        if(-not $previous){
            if($Remove -or -not $plan.required){return @{changed=$false}}
            return Install-ALInstallerFirewallRule $Config $plan -Approved -OwnedHistoryVerified
        }
        $next=$null
        if(-not $Remove -and $plan.required){
            $id=[guid]::NewGuid().ToString('N')
            $next=[pscustomobject]@{schema=1;owner='AuthLens Setup';name=('AuthLens-Setup-'+$id);root=$Config.Root;phase='prepared';plan=$plan;receipt=(Join-AL $Config.WorkRoot ('firewall-'+$id+'.json'))}
            Write-ALInstallerJournal $next.receipt $next
        }
        $journal=[pscustomobject]@{schema=1;root=$Config.Root;phase='prepared';previous=$previous;next=$next}
        Write-ALInstallerJournal $pending $journal
        try{
            Assert-ALOwnedFirewallRule $Config $previous
            Disable-NetFirewallRule -PolicyStore PersistentStore -Name $previous.name -ErrorAction Stop|Out-Null
            Assert-ALOwnedFirewallRule $Config $previous $false
            if($next){New-ALNativeOwnedFirewallRule $Config $next;Assert-ALOwnedFirewallRule $Config $next}
            Remove-NetFirewallRule -PolicyStore PersistentStore -Name $previous.name -ErrorAction Stop
            if(Get-ALNativeFirewallState $previous.name){Stop-AL 'Old firewall rule removal did not verify.' 4}
            $previous.phase=if($next){'superseded'}else{'removed'};Write-ALInstallerJournal $previous.receipt $previous
            if($next){$next.phase='applied';Write-ALInstallerJournal $next.receipt $next}
            $journal.phase='complete';Write-ALInstallerJournal $pending $journal
            Remove-Item -LiteralPath $pending -ErrorAction Stop
            @{changed=$true;removed=[bool](-not $next);rule=$(if($next){$next.name}else{''})}
        }catch{
            $journal|Add-Member -NotePropertyName failure_type -NotePropertyValue $_.Exception.GetType().Name -Force
            $journal|Add-Member -NotePropertyName failure_hresult -NotePropertyValue $_.Exception.HResult -Force
            $journal|Add-Member -NotePropertyName failure_line -NotePropertyValue $_.InvocationInfo.ScriptLineNumber -Force
            Write-ALInstallerJournal $pending $journal
            Stop-AL 'Firewall transition did not complete. Retained receipts/journal require explicit recovery; no administrator rule was adopted or replaced.' 4
        }
    }finally{if(-not $LockHeld){Exit-ALLock}}
}
function Invoke-ALInstallerFirewallRecover($Config,[switch]$Rollback) {
    Enter-ALLock $Config
    try{
        $pending=Join-AL $Config.WorkRoot 'firewall-pending.json'
        if(-not(Test-Path -LiteralPath $pending)){
            if($Rollback){Stop-AL 'Firewall rollback requires a retained transition journal.'}
            $recovered=0
            foreach($file in Get-ChildItem -LiteralPath $Config.WorkRoot -Filter 'firewall-*.json' -File){
                $record=Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8|ConvertFrom-Json
                Assert-ALFirewallOwnershipRecord $Config $record
                if($file.FullName -ine $record.receipt){Stop-AL 'Firewall recovery receipt path mismatch.'}
                if($record.phase -eq 'prepared'){
                    if(Get-ALNativeFirewallState $record.name){Assert-ALOwnedFirewallRule $Config $record;$record.phase='applied'}else{$record.phase='aborted'}
                    Write-ALInstallerJournal $record.receipt $record;$recovered++
                }
            }
            $null=Get-ALOwnedFirewallReceipts $Config
            return @{recovered=$true;creation_receipts_verified=$recovered;firewall_rollback_verified=$false}
        }
        $journal=Get-Content -LiteralPath $pending -Raw -Encoding UTF8|ConvertFrom-Json
        if($journal.schema -ne 1 -or $journal.root -ine $Config.Root){Stop-AL 'Firewall recovery root mismatch.'}
        $old=$journal.previous;$next=$journal.next
        Assert-ALFirewallOwnershipRecord $Config $old
        if($next){Assert-ALFirewallOwnershipRecord $Config $next}
        if($journal.phase -eq 'rolled_back' -and -not $Rollback){
            Assert-ALOwnedFirewallRule $Config $old
            if($next -and (Get-ALNativeFirewallState $next.name)){Stop-AL 'A rolled-back transaction still has a replacement rule; manual review is required.' 4}
            Remove-Item -LiteralPath $pending -ErrorAction Stop
            return @{recovered=$true;firewall_rollback_verified=$true;restored_rule=$old.name}
        }
        if(-not $Rollback){
            # Complete the latest explicitly approved intent. Do not silently reopen a superseded wider scope.
            $state=Get-ALNativeFirewallState $old.name
            if($state){
                Assert-ALOwnedFirewallRule $Config $old ([bool]$state.enabled)
                if($state.enabled){Disable-NetFirewallRule -PolicyStore PersistentStore -Name $old.name -ErrorAction Stop|Out-Null}
                Assert-ALOwnedFirewallRule $Config $old $false
            }
            if($next){
                if(-not(Get-ALNativeFirewallState $next.name)){New-ALNativeOwnedFirewallRule $Config $next}
                Assert-ALOwnedFirewallRule $Config $next
            }
            if($state){Remove-NetFirewallRule -PolicyStore PersistentStore -Name $old.name -ErrorAction Stop}
            if(Get-ALNativeFirewallState $old.name){Stop-AL 'Old firewall rule removal did not verify during recovery.' 4}
            $old.phase=if($next){'superseded'}else{'removed'};Write-ALInstallerJournal $old.receipt $old
            if($next){$next.phase='applied';Write-ALInstallerJournal $next.receipt $next}
            $journal.phase='complete';Write-ALInstallerJournal $pending $journal
            Remove-Item -LiteralPath $pending -ErrorAction Stop
            return @{recovered=$true;firewall_transition_verified=$true;firewall_rollback_verified=$false}
        }
        # Roll back to the previously approved scope. Never infer ownership from display names.
        if($next){
            $state=Get-ALNativeFirewallState $next.name
            if($state){Assert-ALOwnedFirewallRule $Config $next;Remove-NetFirewallRule -PolicyStore PersistentStore -Name $next.name -ErrorAction Stop}
            if(Get-ALNativeFirewallState $next.name){Stop-AL 'New rule removal did not verify during firewall recovery.' 4}
            $next.phase='aborted';Write-ALInstallerJournal $next.receipt $next
        }
        $state=Get-ALNativeFirewallState $old.name
        if(-not $state){New-ALNativeOwnedFirewallRule $Config $old}
        elseif(-not $state.enabled){Assert-ALOwnedFirewallRule $Config $old $false;Enable-NetFirewallRule -PolicyStore PersistentStore -Name $old.name -ErrorAction Stop|Out-Null}
        Assert-ALOwnedFirewallRule $Config $old
        $old.phase='applied';Write-ALInstallerJournal $old.receipt $old
        $journal.phase='rolled_back';Write-ALInstallerJournal $pending $journal
        Remove-Item -LiteralPath $pending -ErrorAction Stop
        @{recovered=$true;firewall_rollback_verified=$true;restored_rule=$old.name}
    }finally{Exit-ALLock}
}

function New-ALInstallerTlsDirectory([string]$Path) {
    Assert-ALInstallerPath $Path
    if(Test-Path -LiteralPath $Path){Stop-AL 'TLS destination already exists; certificate material is never overwritten.'}
    $security=New-ALProtectedDirectorySecurity
    $security.SetOwner([Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))
    New-ALDirectoryWithAcl $Path $security
}
function Assert-ALInstallerTlsBoundary([string]$Path) {
    Test-ALPathTree $Path
    $acl=Get-Acl -LiteralPath $Path
    if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544')){Stop-AL 'TLS staging requires administrative ownership; an existing user-owned directory was not adopted.'}
    $write=[long]852310 -bor [long]1073741824 -bor [long]268435456
    foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
        if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544') -and ([long]$rule.FileSystemRights -band $write)){Stop-AL 'TLS staging permits non-administrative mutation; no secret was written.'}
    }
}
function Get-ALInstallerBytesHash([byte[]]$Bytes) {
    $hash=[Security.Cryptography.SHA256]::Create()
    try{([BitConverter]::ToString($hash.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Write-ALInstallerPrivateBytes([string]$Path,[byte[]]$Bytes) {
    $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try{$stream.Write($Bytes,0,$Bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function New-ALServerTlsMaterial([string]$Directory,[string]$ListenAddress,[string[]]$Hosts) {
    $address=$null
    if(-not [Net.IPAddress]::TryParse($ListenAddress,[ref]$address) -or $address.Equals([Net.IPAddress]::Any) -or $address.Equals([Net.IPAddress]::IPv6Any)){
        Stop-AL 'Local TLS generation requires one explicit listening IP.'
    }
    $names=@($ListenAddress)+@($Hosts)
    if([Net.IPAddress]::IsLoopback($address)){$names+=@('localhost')}
    foreach($name in $names){
        $ip=$null
        if(-not [Net.IPAddress]::TryParse($name,[ref]$ip) -and ($name.Contains('*') -or [Uri]::CheckHostName($name) -ne [UriHostNameType]::Dns)){Stop-AL 'TLS names must be literal IP addresses or DNS host names; wildcards and URLs are refused.'}
    }
    New-ALInstallerTlsDirectory $Directory
    $rsa=$null;$certificate=$null;$rng=$null;$entropy=New-Object byte[] 32;$pfx=$null;$passwordBytes=$null
    try{
        $rsa=[Security.Cryptography.RSACng]::new(3072)
        $request=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=AuthLens local HTTPS',$rsa,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $san=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
        foreach($name in @($names|Sort-Object -Unique)){
            $ip=$null
            if([Net.IPAddress]::TryParse($name,[ref]$ip)){$san.AddIpAddress($ip)}else{$san.AddDnsName($name)}
        }
        $request.CertificateExtensions.Add($san.Build())
        $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
        $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(([Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment),$true))
        $usages=[Security.Cryptography.OidCollection]::new();$null=$usages.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
        $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usages,$true))
        $certificate=$request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddDays(365))
        $rng=[Security.Cryptography.RandomNumberGenerator]::Create();$rng.GetBytes($entropy)
        $password=[Convert]::ToBase64String($entropy)
        $pfx=$certificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pkcs12,$password)
        $passwordBytes=[Text.Encoding]::UTF8.GetBytes($password)
        Write-ALInstallerPrivateBytes (Join-AL $Directory 'server.pfx') $pfx
        Write-ALInstallerPrivateBytes (Join-AL $Directory 'cert-password') $passwordBytes
        Write-ALInstallerPrivateBytes (Join-AL $Directory 'server.cer') ($certificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
        [pscustomobject]@{certificate=(Join-AL $Directory 'server.pfx');password_file=(Join-AL $Directory 'cert-password');public_certificate=(Join-AL $Directory 'server.cer');thumbprint=$certificate.Thumbprint;expires_utc=$certificate.NotAfter.ToUniversalTime().ToString('o');self_signed=$true;trust_store_modified=$false}
    }catch{
        Stop-AL 'TLS generation failed; partial protected material was retained for review. No certificate or trust store was replaced.' 4
    }finally{
        if($certificate){$certificate.Dispose()};if($rsa){$rsa.Dispose()};if($rng){$rng.Dispose()}
        [Array]::Clear($entropy,0,$entropy.Length)
        if($pfx){[Array]::Clear($pfx,0,$pfx.Length)};if($passwordBytes){[Array]::Clear($passwordBytes,0,$passwordBytes.Length)}
        $password=$null
    }
}
function Copy-ALServerTlsMaterial($Config,[string]$Directory) {
    # Read leases prevent source replacement during import. Each version has new paths and create-only files.
    $certificate=$null;$password=$null
    try{
        if([IO.Path]::GetExtension($Config.CertificatePath) -notin @('.pfx','.p12')){Stop-AL 'TLS import requires a PFX/PKCS12 certificate. Existing PEM deployments may retain their explicit external files without import.'}
        $certificate=[IO.File]::Open($Config.CertificatePath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
        $password=[IO.File]::Open($Config.CertificatePasswordFile,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
        New-ALInstallerTlsDirectory $Directory
        foreach($entry in @(@($certificate,'server.pfx'),@($password,'cert-password'))){
            $destination=Join-AL $Directory $entry[1]
            $output=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
            try{$entry[0].CopyTo($output);$output.Flush($true)}finally{$output.Dispose()}
        }
        foreach($entry in @(@($Config.CertificatePath,'server.pfx'),@($Config.CertificatePasswordFile,'cert-password'))){
            if((Get-FileHash -LiteralPath $entry[0]).Hash -ine (Get-FileHash -LiteralPath (Join-AL $Directory $entry[1])).Hash){Stop-AL 'TLS import verification failed; original material was preserved.' 4}
        }
        Export-ALServerPublicCertificate $Config (Join-AL $Directory 'server.cer')
        [pscustomobject]@{certificate=(Join-AL $Directory 'server.pfx');password_file=(Join-AL $Directory 'cert-password');public_certificate=(Join-AL $Directory 'server.cer')}
    }finally{if($certificate){$certificate.Dispose()};if($password){$password.Dispose()}}
}
function Export-ALServerPublicCertificate($Config,[string]$Destination) {
    $certificate=$null;$password=$null
    try{
        $password=[IO.File]::ReadAllText($Config.CertificatePasswordFile).Trim()
        $certificate=[Security.Cryptography.X509Certificates.X509Certificate2]::new($Config.CertificatePath,$password,[Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet)
        Write-ALInstallerPrivateBytes $Destination ($certificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
    }finally{if($certificate){$certificate.Dispose()};$password=$null}
}
function Publish-ALServerSetupConfiguration($Resolved,[switch]$ImportTls) {
    # Called only after complete package/host preflight and protected directory preparation.
    # Publication is create-only: retries retain the reviewed file and never replace an upgrade's configuration.
    $config=$Resolved.Config
    if((Get-ALService $config.ServiceName).Exists -or (Get-ALLink (Get-ALCurrentLink $config))){Stop-AL 'Fresh configuration publication refuses an existing service or release pointer.'}
    Assert-ALServerSetupFingerprint $Resolved $Resolved.ConfigSha256
    $target=Join-AL (Join-AL $config.Root 'config') 'deploy.json'
    Assert-ALInstallerPath $target
    $bytes=[IO.File]::ReadAllBytes($config.ConfigFile)
    if((Get-ALInstallerBytesHash $bytes) -ine $Resolved.ConfigSha256){Stop-AL 'Deployment configuration changed before publication; repeat review.'}
    $receipt=Join-AL (Join-AL $config.Root 'config') 'fresh-publication.json'
    if(Test-Path -LiteralPath $target){
        $hash=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        if($hash -ine $Resolved.ConfigSha256){
            if(-not(Test-Path -LiteralPath $receipt)){Stop-AL 'Existing deployment configuration differs; it was preserved.'}
            $proof=Get-Content -LiteralPath $receipt -Raw -Encoding UTF8|ConvertFrom-Json
            if($proof.schema -ne 1 -or $proof.source_sha256 -ine $Resolved.ConfigSha256 -or $proof.published_sha256 -ine $hash -or @($proof.tls_files).Count -ne 3){Stop-AL 'Existing deployment configuration differs; it was preserved.'}
            foreach($file in $proof.tls_files){if(-not(Test-ALPathWithin $file.path (Join-AL $config.Root 'tls')) -or (Get-FileHash -LiteralPath $file.path).Hash -ine $file.sha256){Stop-AL 'Published TLS material changed; explicit recovery is required.' 4}}
        }
        return Resolve-ALServerSetupConfiguration $target
    }else{
        $null=Assert-ALAclPlan @([pscustomobject]@{Path=(Split-Path $target);Class='private';Role='configuration';Recurse=$false}) 'Fresh configuration publication'
        $tls=$null
        if($ImportTls){
            $tls=Copy-ALServerTlsMaterial $config (Join-AL (Join-AL $config.Root 'tls') ('setup-'+[guid]::NewGuid().ToString('N')))
            $raw=[Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json
            $raw|Add-Member -NotePropertyName CertificatePath -NotePropertyValue $tls.certificate -Force
            $raw|Add-Member -NotePropertyName CertificatePasswordFile -NotePropertyValue $tls.password_file -Force
            $bytes=[Text.Encoding]::UTF8.GetBytes(($raw|ConvertTo-Json -Depth 5))
        }
        $stream=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    }
    $hash=Get-ALInstallerBytesHash $bytes
    if((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ine $hash){Stop-AL 'Published configuration verification failed; retain evidence and review before retrying.' 4}
    if($ImportTls){
        $proof=@{schema=1;source_sha256=$Resolved.ConfigSha256;published_sha256=$hash;tls_files=@($tls.certificate,$tls.password_file,$tls.public_certificate)|ForEach-Object{@{path=$_;sha256=(Get-FileHash -LiteralPath $_).Hash.ToLowerInvariant()}}}
        Write-ALInstallerPrivateBytes $receipt ([Text.Encoding]::UTF8.GetBytes(($proof|ConvertTo-Json -Depth 5)))
    }
    Resolve-ALServerSetupConfiguration $target
}
function Initialize-ALInstallerServerRoot($Config) {
    Assert-ALInstallerServerConfiguration $Config
    if (-not (Test-Path -LiteralPath $Config.Root)) { New-ALDirectoryWithAcl $Config.Root (New-ALProtectedDirectorySecurity) }
    $null=Assert-ALAclPlan @([pscustomobject]@{Path=$Config.Root;Class='private';Role='installation root';Recurse=$false}) 'Server installation root'
    Initialize-ALInstallation $Config
}
function Assert-ALInstallerServerPreflight($Config) {
    Assert-ALNoPendingRepair $Config
    Assert-ALInstallerServerConfiguration $Config
    $journal=Read-ALJournal $Config
    if ($journal -and $journal.phase -in $script:CriticalPhases) { Stop-AL 'An interrupted Server deployment requires explicit recovery before Setup can continue.' 4 }
    $service=Get-ALService $Config.ServiceName
    $previous=Get-ALLink (Get-ALCurrentLink $Config)
    if ($service.Exists) {
        if (-not (Test-ALServiceBinary $service.PathName $Config)) { Stop-AL 'Existing service is outside the managed release link; Setup will not adopt or replace it.' }
        if ($service.Account -ine $Config.ServiceAccount) { Stop-AL 'Existing service identity differs; Setup will not reconfigure it.' }
        $arguments=@(Split-ALCommandLine $service.PathName)
        if (@(Compare-ALServiceArguments @($arguments | Select-Object -Skip 1) @(Get-ALServiceArguments $Config)).Count) { Stop-AL 'Existing service configuration differs; review explicit deployment settings before Setup.' }
        if (-not $previous -or -not (Test-ALPathWithin $previous $Config.ReleasesRoot) -or -not (Test-ALPublishedRelease $previous).Verified) { Stop-AL 'Existing Server release cannot prove rollback; nothing was changed.' }
        return 'upgrade'
    }
    if ($previous) { Stop-AL 'A release pointer exists without its service; explicit recovery is required.' }
    'fresh installation'
}

function New-ALInstallerPrivateDirectory([string]$Path) {
    Assert-ALInstallerPath $Path
    if (Test-Path -LiteralPath $Path) { Stop-AL 'Installer recovery directory already exists; it was preserved.' }
    $security = New-ALProtectedDirectorySecurity
    $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit, ObjectInherit','None','Allow'))
    New-ALDirectoryWithAcl $Path $security
}

function Assert-ALDesktopIdle([string]$Data) {
    $normal = Join-AL ([Environment]::GetFolderPath('LocalApplicationData')) 'AuthLens\data'
    $name = 'Local\AuthLensDesktop'
    if ([IO.Path]::GetFullPath($Data).TrimEnd('\') -ine [IO.Path]::GetFullPath($normal)) {
        $hash = [Security.Cryptography.SHA256]::Create()
        try { $suffix = ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($Data).TrimEnd('\').ToUpperInvariant())))).Replace('-','').Substring(0,16) } finally { $hash.Dispose() }
        $name += '-' + $suffix
    }
    try { $mutex = [Threading.Mutex]::OpenExisting($name) } catch [Threading.WaitHandleCannotBeOpenedException] { return }
    $mutex.Dispose()
    Stop-AL 'Close the selected AuthLens Desktop before installing or recovering. It is never terminated.'
}

function Invoke-ALDesktopProbe([string]$Exe, [string]$Data) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName=$Exe; $info.Arguments='--data-dir "'+[IO.Path]::GetFullPath($Data).TrimEnd('\','/')+'" --self-check'
    $info.UseShellExecute=$false; $info.CreateNoWindow=$true; $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true
    $process=[Diagnostics.Process]::Start($info)
    try {
        $output=$process.StandardOutput.ReadToEndAsync(); $errorOutput=$process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(60000)) { Stop-AL "Owned Desktop readiness probe $($process.Id) did not exit; it was not terminated. Review its data-directory log before recovery." 4 }
        if ($process.ExitCode -ne 0) { Stop-AL 'Desktop readiness failed; see its isolated data-directory log.' 1 }
        $null=$output.GetAwaiter().GetResult(); $null=$errorOutput.GetAwaiter().GetResult()
    } finally { $process.Dispose() }
}

function Write-ALInstallerJournal([string]$Path, $Journal) {
    # Atomic checkpoints; the run's immutable previous files and encrypted backup are separate from this replaceable status.
    $temporary = $Path + '.' + [Guid]::NewGuid().ToString('N') + '.part'
    [IO.File]::WriteAllText($temporary,($Journal | ConvertTo-Json -Depth 8))
    if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($temporary,$Path,($Path+'.previous-'+[Guid]::NewGuid().ToString('N'))) } else { [IO.File]::Move($temporary,$Path) }
}

function Assert-ALInstalledDesktop([string]$Root) {
    $manifest = Get-Content -LiteralPath (Join-AL $Root 'build-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $entry = @($manifest.artifacts | Where-Object path -CEQ 'desktop/AuthLens.exe')
    if ($manifest.product -cne 'AuthLens' -or $entry.Count -ne 1 -or (Get-FileHash -LiteralPath (Join-AL $Root 'AuthLens.exe') -Algorithm SHA256).Hash -ine $entry[0].sha256) { Stop-AL 'The previous Desktop executable does not match its manifest; no update is allowed.' }
    $manifest
}

function Restore-ALInstallerDesktop([string]$Root, [string]$Data, [string]$JournalPath, $Journal, [string]$MaintenanceExe) {
    Assert-ALDesktopIdle $Data
    $schema = Invoke-ALMaintenance $MaintenanceExe @('--schema-info','--data-dir',$Data)
    $schemaChanged = ((@($Journal.applied_before) -join '|') -cne (@($schema.applied) -join '|')) -or ($Journal.phase -eq 'migrating')
    if ($schemaChanged) {
        $b = if ($Journal.PSObject.Properties['backup']) { $Journal.backup } else { $null }
        $canRestore = [bool]($b -and $b.PSObject.Properties['quiesced'] -and $b.quiesced -eq $true -and $b.PSObject.Properties['file'] -and $b.file -and $b.PSObject.Properties['sha256'] -and $b.sha256 -match '^[a-f0-9]{64}$' -and (Test-Path -LiteralPath $b.file -PathType Leaf) -and ((Get-FileHash -LiteralPath $b.file -Algorithm SHA256).Hash -ieq $b.sha256))
        if (-not $canRestore) { Stop-AL 'Data schema changed; automatic binary rollback is refused. Recovery evidence was preserved.' 4 }
        $proof = Invoke-ALMaintenance $MaintenanceExe @('--backup-verify',$b.file,'--data-dir',$Data)
        if (-not $proof.verified -or $proof.sha256 -ine $b.sha256) { Stop-AL 'Data schema changed; pre-migration backup verification failed. Recovery evidence was preserved.' 4 }
        $restored = Invoke-ALMaintenance $MaintenanceExe @('--restore-local',$b.file,'--expected-sha256',$b.sha256,'--data-dir',$Data)
        if (-not $restored.restored -or -not $restored.integrity_ok) { Stop-AL 'Data schema changed; pre-migration database restoration failed. Recovery evidence was preserved.' 4 }
        $afterRestore = Invoke-ALMaintenance $MaintenanceExe @('--schema-info','--data-dir',$Data)
        if ((@($Journal.applied_before) -join '|') -cne (@($afterRestore.applied) -join '|')) { Stop-AL 'Data schema changed; restored database schema did not match pre-migration state. Recovery evidence was preserved.' 4 }
    }
    $old = Join-AL $Journal.run 'previous.exe'
    if (-not (Test-Path -LiteralPath $old) -or (Get-FileHash -LiteralPath $old -Algorithm SHA256).Hash -ine $Journal.previous_sha256) { Stop-AL 'Previous executable recovery proof is missing or changed.' 4 }
    if ((Get-FileHash -LiteralPath (Join-AL $Journal.run 'previous-manifest.json') -Algorithm SHA256).Hash -ine $Journal.previous_manifest_sha256) { Stop-AL 'Previous manifest recovery proof changed.' 4 }
    $next = Join-AL $Root ('restore-' + [Guid]::NewGuid().ToString('N') + '.exe')
    Copy-Item -LiteralPath $old -Destination $next
    $installed = Join-AL $Root 'AuthLens.exe'
    # Keep the unique preserved candidate inside its recovery run without exceeding WinPS 5.1's file-path budget.
    if (Test-Path -LiteralPath $installed) { [IO.File]::Replace($next,$installed,(Join-AL $Journal.run ([Guid]::NewGuid().ToString('N')+'.exe'))) } else { [IO.File]::Move($next,$installed) }
    Copy-Item -LiteralPath (Join-AL $Journal.run 'previous-manifest.json') -Destination (Join-AL $Root 'build-manifest.json') -Force
    Invoke-ALDesktopProbe $installed $Data
    $Journal.phase = 'rolled_back'; Write-ALInstallerJournal $JournalPath $Journal
}

function Invoke-ALInstallerDesktop([string]$Root, [string]$Data, [string]$Package, [switch]$Recover) {
    foreach ($path in $Root,$Data) { Assert-ALInstallerPath $path }
    # The longest packaged helper path decides the budget (QA-028 added recovery/ and acceptance/ helpers).
    $longest=@($script:InstallerTools|Sort-Object Length -Descending)[0]
    $recoveryTool=Join-AL $Root ('.setup-state/'+('f'*32)+'/recovery-tools/'+$longest)
    if($recoveryTool.Length -ge 260){Stop-AL 'Desktop program path exceeds the validated Windows PowerShell recovery path limit. Choose a shorter dedicated program directory; no files were changed.'}
    if (Test-ALPathOverlap $Root $Data) { Stop-AL 'Desktop data must be outside its program directory.' }
    if (Test-Path -LiteralPath $Root) { $null = @(Get-ALTreeFiles $Root) }
    $manifest = Get-ALInstallerPackage $Package
    $maintenance = Join-AL $Package 'server\AuthLens.Api.exe'
    Assert-ALDesktopIdle $Data
    $state = Join-AL $Root '.setup-state'
    $journalPath = Join-AL $state 'journal.json'
    if (-not (Test-Path -LiteralPath $Root)) { New-ALInstallerPrivateDirectory $Root }
    if (-not (Test-Path -LiteralPath $state)) { New-ALInstallerPrivateDirectory $state }
    if (-not (Test-Path -LiteralPath $Data)) {
        $parent = Split-Path $Data
        if (-not (Test-Path -LiteralPath $parent)) { New-ALInstallerPrivateDirectory $parent }
        New-ALInstallerPrivateDirectory $Data
    }
    $null = Assert-ALAclPlan @(
        [pscustomobject]@{Path=$Root;Class='binaries';Role='Desktop programs';Recurse=$true},
        [pscustomobject]@{Path=$state;Class='private';Role='installer recovery';Recurse=$true},
        [pscustomobject]@{Path=$Data;Class='private';Role='Desktop data';Recurse=$true}
    ) 'Desktop installer state'
    $lock = [IO.File]::Open((Join-AL $state 'installer.lock'),'OpenOrCreate','ReadWrite','None')
    try {
        if (Test-Path -LiteralPath $journalPath) {
            $prior = Get-Content -LiteralPath $journalPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($prior.install_root -ine [IO.Path]::GetFullPath($Root) -or $prior.data_directory -ine [IO.Path]::GetFullPath($Data)) { Stop-AL 'Installer paths differ from the recorded installation; configuration is never silently replaced.' 4 }
            if ($prior.phase -notin @('complete','rolled_back','aborted')) {
                if (-not $Recover) { Stop-AL 'An interrupted installer operation needs explicit recovery; existing artifacts were preserved.' 4 }
                if (-not (Test-ALPathWithin $prior.run $state)) { Stop-AL 'Invalid recovery run path.' 4 }
                if ($prior.install_root -ine [IO.Path]::GetFullPath($Root) -or $prior.data_directory -ine [IO.Path]::GetFullPath($Data)) { Stop-AL 'Recovery paths differ from the recorded operation.' 4 }
                Restore-ALInstallerDesktop $Root $Data $journalPath $prior $maintenance
                return [pscustomobject]@{ recovered=$true; phase='rolled_back' }
            }
        }
        if ($Recover) { return [pscustomobject]@{ recovered=$false; reason='no incomplete operation' } }
        $schema = Invoke-ALMaintenance $maintenance @('--schema-info','--data-dir',$Data)
        if (-not $schema.compatible) { Stop-AL 'The selected data is incompatible with this package.' }
        $installed = Join-AL $Root 'AuthLens.exe'
        $updating = Test-Path -LiteralPath $installed
        if (-not $schema.database_exists -and (Test-Path -LiteralPath $Data) -and @(Get-ChildItem -LiteralPath $Data -Force).Count) { Stop-AL 'Data exists without its canonical database; inspect it instead of initializing a replacement.' }
        $pendingDesktop = @($schema.pending)
        $isSchemaMigration = [bool]($updating -and $schema.database_exists -and $pendingDesktop.Count -gt 0)
        if ($updating) {
            $oldManifest = Assert-ALInstalledDesktop $Root
            if ($oldManifest.PSObject.Properties['file_version'] -and $manifest.PSObject.Properties['file_version']) { Assert-ALInstallerUpgradeIdentity $oldManifest $manifest }
        } elseif (Test-Path -LiteralPath (Join-AL $Root 'build-manifest.json')) { Stop-AL 'A manifest exists without its installed Desktop; inspect the incomplete installation before proceeding.' }
        $run = Join-AL $state ([Guid]::NewGuid().ToString('N')); New-ALInstallerPrivateDirectory $run
        Save-ALInstallerRecoveryTools $run
        $journal = [pscustomobject]@{ phase='prepared'; run=$run; install_root=[IO.Path]::GetFullPath($Root); data_directory=[IO.Path]::GetFullPath($Data); package_sha=$manifest.source_sha; applied_before=@($schema.applied); pending_migrations=$pendingDesktop; schema_migration=$isSchemaMigration; previous_sha256=''; previous_manifest_sha256=''; backup=$null; had_previous=[bool]$updating }
        if ($updating) {
            Copy-Item -LiteralPath $installed -Destination (Join-AL $run 'previous.exe')
            Copy-Item -LiteralPath (Join-AL $Root 'build-manifest.json') -Destination (Join-AL $run 'previous-manifest.json')
            $journal.previous_sha256 = (Get-FileHash -LiteralPath (Join-AL $run 'previous.exe') -Algorithm SHA256).Hash
            $journal.previous_manifest_sha256 = (Get-FileHash -LiteralPath (Join-AL $run 'previous-manifest.json') -Algorithm SHA256).Hash
            $journal.phase='backup'; Write-ALInstallerJournal $journalPath $journal
            if ($schema.database_exists) {
                $backup = Invoke-ALMaintenance $maintenance @('--backup-local',$run,'--data-dir',$Data)
                $verified = Invoke-ALMaintenance $maintenance @('--backup-verify',$backup.file,'--data-dir',$Data)
                if (-not $verified.verified -or $verified.sha256 -ne $backup.sha256) { Stop-AL 'Protective backup verification failed; nothing was replaced.' }
                $journal.backup = [pscustomobject]@{ file=$backup.file; sha256=$backup.sha256; size=$backup.size; quiesced=$isSchemaMigration }
            }
            Invoke-ALDesktopProbe $installed $Data # prove the previous version worked before replacement
        }
        Write-ALInstallerJournal $journalPath $journal
        try {
            Assert-ALDesktopIdle $Data
            if ($isSchemaMigration) {
                $journal.phase='migrating'; Write-ALInstallerJournal $journalPath $journal
                $migrated = Invoke-ALMaintenance $maintenance @('--migrate-database','--data-dir',$Data)
                if (-not $migrated.integrity_ok -or @($migrated.pending).Count -gt 0) { Stop-AL 'Database schema migration verification failed.' 1 }
            }
            $journal.phase='replacing'; Write-ALInstallerJournal $journalPath $journal
            $next = Join-AL $Root ('candidate-' + [Guid]::NewGuid().ToString('N') + '.exe')
            Copy-Item -LiteralPath (Join-AL $Package 'desktop\AuthLens.exe') -Destination $next
            if ((Get-FileHash -LiteralPath $next -Algorithm SHA256).Hash -ine (@($manifest.artifacts | Where-Object path -CEQ 'desktop/AuthLens.exe')[0].sha256)) { Stop-AL 'Staged executable changed before replacement.' }
            if ($updating) { [IO.File]::Replace($next,$installed,(Join-AL $run 'replaced.exe')) } else { [IO.File]::Move($next,$installed) }
            Copy-Item -LiteralPath (Join-AL $Package 'build-manifest.json') -Destination (Join-AL $Root 'build-manifest.json') -Force
            $journal.phase='verifying'; Write-ALInstallerJournal $journalPath $journal
            Invoke-ALDesktopProbe $installed $Data
            $journal.phase='complete'; Write-ALInstallerJournal $journalPath $journal
            [pscustomobject]@{ installed=$true; updated=[bool]$updating; backup=$journal.backup; run=$run }
        } catch {
            $failure=$_.Exception.Message
            if ($updating) {
                try { Restore-ALInstallerDesktop $Root $Data $journalPath $journal $maintenance }
                catch { $journal.phase='manual_recovery_required'; Write-ALInstallerJournal $journalPath $journal; Stop-AL 'Installer rollback could not be verified; close Desktop and use explicit recovery. All evidence was preserved.' 4 }
                Stop-AL "Update failed and the previous Desktop was restored and verified: $failure" 1
            }
            $journal.phase='manual_recovery_required'; Write-ALInstallerJournal $journalPath $journal
            Stop-AL 'Fresh Desktop installation did not become ready; files and diagnostics were preserved for review.' 4
        }
    } finally { $lock.Dispose() }
}

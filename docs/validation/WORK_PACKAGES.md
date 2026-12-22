# AuthLens 2.0.0 remediation: work-package tracker

Acceptance results are recorded in the [acceptance tracker](ACCEPTANCE_TRACKER.md). Current candidate: **RC6** from `839123c` (build id `2026-11-26_0330-839123c`, `C:\AuthLens\Build\2.0.0\2026-11-26_0330-839123c`; NOT APPROVED, native acceptance not started; [open items](STATUS.md#rc6-candidate-status)). Previous: **RC5** from `b10dd50` (`C:\AuthLens\AuthLens-2.0.0-2026-11-25_1442-b10dd50`; native results in the tracker), **RC4** from `37eadd5` (`C:\AuthLens\AuthLens-2.0.0-2026-11-25_0807-37eadd5`), **RC3-VM130** from `19a1113` (same product source as RC2 `af744c9`, which corrects D-001, D-002, G-001); the RC1 record below (`c780ff6`) is kept for traceability and is superseded. Open 2.0.0 implementation work: the FILE-008 pre-import change indication; everything else awaits native acceptance ([RC6 open items](STATUS.md#rc6-candidate-status)).

**Release status: NOT APPROVED.** This tracker lets the next agent resume without reconstructing earlier sessions. It records implemented
work and actual test evidence; native Windows acceptance is listed separately and is never implied by focused tests.

Status vocabulary: **Remaining implementation** · **Implemented and verified** (focused automated tests on this host passed) · **Awaiting native
acceptance** (implemented; needs an installed service, SCM, SMB, elevation or an isolated machine) · **External blocker** · **Product-owner decision**.

Environment of the 2026-11-24 Claude rounds: VM130 (`WINDOWS-VM`, Windows 11 Pro build 26300, WORKGROUP, 10.0.7.50), which also hosts the
existing AuthLens 2.0.0-alpha.1 service (`NT SERVICE\AuthLens`, port 18795). Earlier wording called it a developer workstation without an
AuthLens service; that was wrong. The sessions never installed, changed or stopped that service: they used temporary test drives, the
isolated browser test host and read-only queries. .NET SDK 10.0.404, Node 24, Windows PowerShell 5.1 with Pester 5.9.1 (no PowerShell 7), Inno
Setup 6, Microsoft Edge and the repository-pinned Playwright Chromium (user cache). Python checks ran in an isolated virtual environment outside
the repository with `scripts/requirements-checks.txt`. Earlier rounds: Codex (installer, deployment, filters, accounts, checkpoint `dcbb38a`).

Nothing was installed or changed machine-wide: no Windows Service, firewall rule, trusted root, registry key or system ACL. DASH1 was not touched.

## Summary

| # | Package | Implementation | Verified on this host | Awaiting native acceptance |
| --- | --- | --- | --- | --- |
| 1 | Installer network configuration and readiness | Implemented (Codex `e1299db`, `3b146d6`, `dcbb38a`) | `InnoIsolation` compile of all four installer variants | Local/Corporate/Reverse Proxy wizard runs, readiness (checklist §3, 8.14) |
| 2 | Installation state and controlled cleanup | Implemented (Codex `f6a3765`) | `Installer-FailureRecovery` | Failed fresh install, quarantine |
| 3 | Transactions, recovery and retry | Implemented (Codex `a4569ae`); certificate replacement adds its own recorded transaction | `AuthLens.Deploy`, `Deployment-Recovery`, `Server-CertificateReplacement` | Interrupted deployment and retry under SCM |
| 4 | Installer UX and progress | Implemented: consolidated Ready-page review (fresh vs upgrade), Installing-page progress text, progress page during helper checks (`c780ff6`) | ISCC probe compile of the production Pascal code; `InnoIsolation` | Native wizard run (8.14) |
| 5 | Diagnostics and error handling | Implemented; this round: `backup_key_service_access` and `certificate_replacement_pending` in `-Action Status`, Service Manager key-access line | `Server-Diagnostics`, `Service-Manager` | Diagnostics on an installed service |
| 6 | Firewall, DNS and TLS | Implemented (Codex); installed-certificate replacement implemented this round | `Server-Tls`, `Server-CertificateReplacement` | Firewall/GPO, DNS, TLS identity, replacement under SCM (8.13) |
| 7 | Service Manager | Implemented; `GrantKeyAccess`, service-identity resolution, key-access status; RC2: network status/change (G-001), installation resolution from Setup registration (D-002) | `Service-Manager` (6 tests, real DACL on synthetic files) | Run elevated against an installed service |
| 8 | Recovery keys and service permissions | Implemented: key states (`68ee12b`); least-privilege provisioning (this round) | `BackupCryptoTests` (earlier round), `Service-Manager`, `Server-Diagnostics` | Service-identity read under SCM (8.9, 8.10) |
| 9 | Backup and restore | Implemented; restore copies and selects the key and re-grants service read (`Grant-ALAccess`); source authority excluded from backups by design | Earlier round `ApplicationBackupTests` | Encrypted backup and cross-instance restore (8.8) |
| 10 | All server-side sources | Implemented; sixth round: precise validation outcomes (`not_a_file`, `invalid_path`, `empty`) and one-step **Validate and import** | Earlier round: `ServerSourcePolicyTests`, `DataSourcesTests`, `server-source-configuration.spec.ts`; sixth round: `DataSourcesTests`, `ServerSourcePolicyTests`, refresh, preview, reimport, directory, SoD metadata, backup and legacy restore classes (84), `server-source-configuration.spec.ts` | Service-identity reads (8.2) |
| 11 | Local and UNC paths | Implemented (lexical + DNS policy, exact authority, revocation) | Earlier round (focused .NET) | **Blocker until run**: real SMB as the service (8.3, 8.5) |
| 12 | Static/Dynamic and Global Refresh | Implemented | Earlier round (focused .NET) | Under SCM, restart, reboot (8.4, 8.7) |
| 13 | Personal themes | Implemented (Codex `0817d57`) | Earlier round `personal-preferences.spec.ts` | Cross-browser on a server |
| 14 | Permission-aware UI | Implemented; Reviews now follows effective permissions and feature availability independently | `reviews-workspace.spec.ts` | Administrator/Reviewer smoke (8.11) |
| 15 | Functional Groups across screens | Implemented (Codex `2a78dfc`); coverage audit below | `filter-consistency.spec.ts` | 8.12 |
| 16 | SoD Manager and Exact Usernames | Implemented (Codex `2a78dfc`) | `filter-consistency.spec.ts` | 8.12 |
| 17 | Regression and acceptance preparation | Focused validation below; acceptance procedure in [Windows checklist §8](../deployment/WINDOWS_DEPLOYMENT.md#8-server-sources-recovery-key-service-access-and-reviews-200-remediation) (8.1 to 8.14) | FULL not run (not authorized) | Entire §8 |
| 18 | Dedicated Reviews workspace | Implemented; SoD independence, Account Review entry, complete contextual entry points, global Overview counters (`c780ff6`) | `reviews-workspace.spec.ts` (5 tests) and affected specs | Administrator/Reviewer smoke (8.11) |
| 19 | Service Manager usability review | Implemented (fifth round): grouped menus, status overview, guided key export with automatic verification, TLS, backup, diagnostics and guided recovery (D-005, G-003) | `Service-Manager.Workflow` (19), `Service-Manager` (6), `Packaged-Runtime` | C6, C11, B11 |
| 20 | Installer and TLS lifecycle review | Implemented (`6fbfd48`): shared endpoint-identity rule, certificate description and public export, combined network and certificate change, certificate step in recovery, Setup review details (D-004, G-007, D-003) | .NET `ServerPreflightTests` with host-policy classes (95); Pester `Server-TlsLifecycle`, `Server-NetworkChange`, `Deployment-Recovery`, installer set (133) | B12, C12, C13 |

**Remaining implementation:** none for packages 1 to 20 (WP19, WP20 and the P0 defect D-006 were implemented in the fifth round, see the
[fourth round](#fourth-round-service-manager-usability-and-tls-lifecycle-wp19-wp20) for their scope); deferred: G-004, G-005, G-006 and the
older-journal fixture of T-001 ([acceptance tracker](ACCEPTANCE_TRACKER.md#required-corrections-for-the-next-candidate)). What remains is native
acceptance, the external blockers and the product-owner decisions below.

## Release qualification (third round)

### Product decisions approved for 2.0.0

| Decision | Effect in the repository |
| --- | --- |
| Historical snapshot enrichment deferred (provisionally 2.1.0) | Evidence contract unchanged; frozen snapshots never rewritten; design kept as a [recommendation](../features/REVIEWS.md#historical-organizational-evidence-recommendation-not-implemented) |
| `NT SERVICE\AuthLens` is the primary supported identity; dedicated domain account/gMSA provisioning deferred | [Supported service identities](../deployment/WINDOWS_DEPLOYMENT.md#supported-service-identities-200-product-decision) documented; no credential handling added; local and UNC access under the virtual account stays mandatory acceptance |
| Reviews Overview counters global within the authorized scope; detail views keep filtered counters | Implemented (`c780ff6`): the access-review counters no longer use Work Queue filters; both cards state their scope; a note links to the filtered Work Queue |

### Implementation reconciliation

"Native acceptance" means implemented and focused-tested, but not yet executed on an installed service ([VM runbook](WINDOWS_VM_ACCEPTANCE.md)).

| Requirement | Implementation | Status |
| --- | --- | --- |
| Recovery-key provisioning | Service Manager `CreateKey` grants the resolved service identity read on the key file; `GrantKeyAccess` repairs; deployment/restore re-grant (`Grant-ALAccess`) | Implemented; native acceptance (C3 to C5) |
| Directory traversal to the key | No folder grant by design; relies on the default *Bypass traverse checking* right; a hardened policy is diagnosed (`inaccessible`, `backup_key_service_access`) and needs a reviewed grant | Implemented and documented; native acceptance (C4) |
| Actual service identity resolution | Service Manager reads `Win32_Service.StartName` and resolves virtual, built-in, local, domain and gMSA accounts to a SID; unresolvable identities are refused | Implemented (Pester); native acceptance (C5) |
| Installer integration of key provisioning | Setup never creates keys (no key material in the installer transaction); the Ready and Finish pages direct to Service Manager `CreateKey`, which grants service read; upgrade preserves the key file ACL | Implemented as designed; native acceptance (B2, C5) |
| Post-installation network configuration | `Deploy-AuthLens.ps1 -Action InstallService -Reconfigure` after a reviewed configuration edit, then restart and Health; Service Manager does not offer it and there is **no automatic rollback** | Implemented for RC2 (G-001): Service Manager network workflow over the shared configuration transaction; Pester-tested; native acceptance C9 |
| Certificate replacement and rollback | `-Action ReplaceCertificate`: validation first, create-only import, recorded switch, pinned readiness, automatic restoration and interrupted-run restoration | Implemented (Pester 7 tests); native acceptance (C8) |
| Installer responsiveness during certificate generation and preflight | Marquee progress page naming the running helper check (`c780ff6`) | Implemented (ISCC compile, `InnoIsolation`); native acceptance (B2) |
| Meaningful progress reporting | Progress page for wizard checks, Installing-page transaction text, consolidated Ready page | Implemented; native acceptance (B2) |
| Fresh-install recovery | Failed fresh install evidence, quarantine and retry (Codex `f6a3765`) | Implemented (Pester); native acceptance (B6) |
| Local, Corporate and Reverse Proxy modes | Wizard pages, draft configuration, server preflight and runtime host/proxy policy | Implemented; native acceptance (B2, B4, B5) |
| All server-side source types | Browser upload, local path, UNC for every file-based source ([matrix](../data/IMPORT_AND_REFRESH.md#data-source-compatibility-matrix)) | Implemented (focused .NET); native acceptance (D1 to D3) |
| Static and Dynamic refresh, Global Refresh | Implemented | Focused .NET; native acceptance (D4, D9) |
| Backup and restore compatibility | Encrypted archives, key-bound restore, source authority excluded and re-authorized | Implemented; native acceptance (E1 to E5) |
| Permission-aware Reviews navigation | Effective permissions and feature availability applied independently | Browser tests passed; native smoke (F1, F2, F5) |
| Historical evidence integrity | Unchanged evidence contract and checksums | No change this cycle; native check E4 |

No mandatory 2.0.0 implementation requirement was found deferred without documentation. The only functional limitation is the manual
post-installation network reconfiguration without automatic rollback (C9); a transactional network change would be a new feature and was not added.

### Release candidate

**AuthLens 2.0.0 release candidate, NOT APPROVED** (native acceptance and FULL regression outstanding). Built on VM130 with
the canonical `build.ps1` (authorized release-candidate and installer build); nothing was installed, signed, tagged, uploaded or merged.

| Item | Value |
| --- | --- |
| Source commit | `c780ff6d3f525d8589e3b64f29ffe99cdf4fa9fa` on `experiment/dotnet-backend` (clean; manifest `source_dirty: false`) |
| Build directory | `C:\AuthLens\AuthLens-2.0.0-2026-11-24_1815-c780ff6` on VM130 (relocated from a user-profile root with before/after verification; binaries are not committed) |
| Release folder | `build\AuthLens-2.0.0-20261124-181522-c780ff6-win-x64` (built `2026-11-24T18:15:22Z`, win-x64, .NET SDK 10.0.404, Node 24) |
| Command | `.\build.ps1 -OutputRoot <build root> -TestFilter <focused>` |
| Tests run by the build | Focused filter, recorded in `build-summary.json`: the deployment focused classes (`StartupTests`, `ApiTests`, `NetworkTests`, `ReverseProxyTests`, `SessionTests`, `AccountsTests`, `AccountCompatibilityTests`, `PersistenceTests`, `ApplicationBackupTests`, `LegacyRestoreTests`, `MaintenanceCommandsTests`, `V1CompatibilityTests`, `VersioningTests`, `V1DataMigrationTests`) plus `ServerSourcePolicyTests`, `DataSourcesTests`, `BackupCryptoTests`: **194 passed, 0 failed**. Not FULL |
| Verification | `build-summary.json` status `passed`; release, secrets, installers and branding verification `true`; `verify-release.ps1` (repository and packaged copy) exit 0: 17 artifacts |
| Unsigned | Code signing is a separate authorized step |

| Artifact | Size (bytes) | SHA-256 |
| --- | --- | --- |
| `installer\AuthLens-Server-2.0.0-Setup.exe` | 93,405,080 | `f7fde8da9cb66351d36bdc0978787b20b6e15b5a268c58138a6f357ef0f9f983` |
| `installer\AuthLens-2.0.0-Setup.exe` (Desktop) | 93,397,477 | `4df6a6c2b4fc25255fb1d8e880b559c25d5612f3a2632a1a6da41c62e25dde50` |
| `server\AuthLens.Api.exe` | 123,305,575 | `6114e76c7db3a73af65d66511d64a50c5589d6f46c7f0a1a098280fbe7634b49` |
| `desktop\AuthLens.exe` | 178,506,366 | `5e31774798138177c26b4fca9326d56ff77e3f0146f397221d5b7062ed4c5c83` |
| `build-manifest.json` | — | `5837d41be8a7b7b2621a55c873ced9166da8b2935a563e66fedfa0877bf5d282` |
| `SHA256SUMS` | — | `7bb16c1f2405d7c0432a427194ab5b79367c0a955d288f29307094a5dc83c532` |

The installer hashes equal `installer\installers-SHA256SUMS` and `installer\installer-manifest.json`. Commits after `c780ff6` change
documentation only; they do not change the candidate.

## Fourth round: Service Manager usability and TLS lifecycle (WP19, WP20)

Recorded 2026-11-25 from native DASH1 findings (review of RC3 `19a1113` and the `8ec7f77` executable installed on DASH1). **Implemented in the
fifth round** (2026-11-25, approved): D-006 first (`c077eaf`), then WP20 (`6fbfd48`) and WP19; the corrections below describe what was built.
Focused tests only (Level 1 and 2); FULL, a candidate build and native acceptance are not run. DASH1 was not modified by the agent; it was
remediated manually by the operator (G-007 workaround) and its journal completed by D-006
([acceptance tracker](ACCEPTANCE_TRACKER.md#dash1-interrupted-first-installation-2026-11-24)).

### Fifth round: D-006 and implementation of WP19 and WP20

| Item | Implemented | Focused evidence (this host, VM130) |
| --- | --- | --- |
| D-006 (P0) | One action policy (`Get-ALActionPolicy`): read-only, simulated (Deploy, Recover, ReplaceCertificate, ChangeNetwork, ProtectAcl) or refusing `-DryRun` (Build, InstallService, Restore, Rollback, RestoreAcl, ExportCertificate); `-DryRun` never replaces `-Yes`; read-only `Recover -DryRun` preview sharing the real decision; simulations hold the mutex only, write nothing and are verified by a persistent-state snapshot; a finished journal is never reopened | `Deployment-DryRun` 11, affected Pester files 109 |
| WP20 | `CertificatePolicy.RequiredIdentities` everywhere; `--certificate-info`, `--certificate-export-public`; Status `certificate_status`; `ExportCertificate`; ReplaceCertificate and ChangeNetwork summaries with old and new thumbprints and the client-trust notice; combined network and certificate transaction; certificate step inside VerifyCandidate/Resume (also `Install-AuthLens.ps1 -RecoveryCertificateFile`); D-003 rule; Setup review page certificate details | .NET 16 + 79 (preflight, network policy, LAN HTTPS, origin, reverse proxy, configuration, maintenance, startup); Pester 42 (TLS lifecycle, network change, recovery, DryRun, replacement) and installer set 133 (1 skipped) |
| WP19 | Service Manager rewrite on the existing helpers: overview, seven groups with Back/Exit, menu loop and diagnostic log, guided key export (separate prompts, default name, extension, validation, confirmed protected folder, automatic verification, guidance), certificate status, export and replacement, encrypted backup with verification, diagnostics report, guided recovery (simulation first, explicit action, `YES`, installed Setup tools); all earlier `-Action` contracts kept | `Service-Manager.Workflow` 19, `Service-Manager` 6, `Packaged-Runtime` 6 |
| Not done | G-004 (actor and hashes in history), G-005 (registration update after CLI recovery), G-006 (audited adoption of restored data), T-001 older-build journal fixture; Desktop installer unchanged (no TLS); restart of the service from Service Manager is not offered (Services console) | — |

### WP19 Service Manager usability review

RC3 inventory (`backend/scripts/Service-Manager.ps1`, menu and `-Action`): 1 key status, 2 create host key, 3 export recovery copy, 4 verify
recovery copy, 7 grant the service key read, 5 activation code, 6 administrator recovery code, 8 network status, 9 network change. Deployment
status, certificate replacement, recovery and diagnostics exist only in `Deploy-AuthLens.ps1` and `Install-AuthLens.ps1`.

| Finding | Current behavior | Correction |
| --- | --- | --- |
| SM-01 (D-005) | One "absolute key file path" prompt; a directory passes validation; the packaged host refuses with access denied and the script ends | Separate directory and file-name prompts; default `AuthLens-<ComputerName>-recovery`; `.key` appended once (case-insensitive, never `.key.key`); quoted paths and spaces accepted; invalid file-name characters, relative paths, reparse points and the data directory refused before execution |
| SM-02 | Export does not verify the copy; escrow stays unverified until a separate VerifyKey | Successful export runs VerifyKey on the exported file and shows the fingerprint and `escrow_verified`; standalone VerifyKey stays |
| SM-03 | CreateKey creates a missing directory without asking; export never creates one; no write-access check | Missing directory: explicit confirmation, then the protected ACL CreateKey already uses; write access checked with a create-only probe file that is removed; an existing destination is refused and a new name requested (never overwritten) |
| SM-04 | One action per start; any error ends the script; raw stderr/JSON in messages | Menu loop; every action returns to its menu after a recoverable error with an actionable message; technical details (exit code, error type, message, operation) go to `<Root>\logs\service-manager\` without process output of key or code actions |
| SM-05 | Start shows data directory and executable only | Startup overview: service state and identity, running version and commit, readiness, access mode and listener, certificate expiry and missing identities, key state and escrow, journal phase, pending configuration change |
| SM-06 | Banner "never stops, starts or migrates services" although ChangeNetwork restarts the service | Each action labelled read-only, changes data or restarts the service; one confirmation style (summary, then `YES`) for every disruptive or sensitive action |
| SM-07 | Flat, out-of-order menu (7 between 4 and 5) | Grouped menus: 1 Service status and management, 2 Network, 3 TLS certificates, 4 Backup and recovery keys, 5 Administrator accounts, 6 Deployment and recovery, 7 Diagnostics and logs; `B` Back, `Q` Exit everywhere |
| SM-08 | No TLS operations | Group 3 over WP20: status, missing identities, replacement, public certificate export |
| SM-09 (G-003) | No deployment-recovery workflow, backup creation/verification or diagnostics export | Group 6: journal phase and history with only the actions valid for the state (VerifyCandidate, Resume, Rollback, Cancel) over `Install-AuthLens.ps1 -Recover -RecoveryAction`; group 4: verified local backup; group 7: Status/diagnostic bundle without secrets |
| SM-10 | Executable fallback `C:\ProgramData\AuthLens\releases\current` ignores a registered custom root (only when run outside the installed payload) | Resolve from the registered configuration's `Root` and `ReleasesRoot` |

Contracts kept: every existing `-Action` and parameter, `-Yes` for non-interactive use, exit codes, no key value or one-use code in logs,
existing host keys and fingerprints untouched, custom roots honored. In non-interactive mode a directory `-Path` is refused with a message naming
the default file name (no silent naming). Service Manager stays a client of the existing deployment tools and the packaged host; no duplicate
transaction or key logic.

### WP20 Installer and TLS certificate lifecycle review

| Finding | Current behavior | Correction |
| --- | --- | --- |
| TLS-01 (D-004) | Generation: listen address + allowed hosts (+ `localhost` on loopback). Runtime startup: allowed hosts in network mode, none on loopback. `--server-preflight`: allowed hosts **and the bind address** in every mode | One endpoint-identity rule shared by generation, runtime, preflight, ChangeNetwork, ReplaceCertificate and recovery: every allowed host in network mode, the readiness probe authority, the loopback address in Local mode. The bind address is required only when it is an intended identity (listed as an allowed host). Requests with any other Host value are already refused by the Host filter, so nothing is weakened |
| TLS-02 | ChangeNetwork keeps the certificate ("it must cover the new hosts"); a change to a new IP or host needs a separate replacement first | Network change shows the missing identities and offers a combined certificate replacement in the same recorded transaction |
| TLS-03 (G-007) | VerifyCandidate needs the configured certificate to pass the candidate's preflight; ReplaceCertificate and ChangeNetwork refuse under the journal barrier | Recorded certificate step inside VerifyCandidate (tracker G-007) |
| TLS-04 (D-003) | Probe authority: loopback listen address, else the first allowed host; Auto-mode configurations are not checked for a probe authority the Host filter rejects | Preflight refuses when the probe authority is not an accepted host or not covered by the certificate, in every access mode |
| TLS-05 | Status shows the certificate path only; `server.cer` exists only for generated certificates | Certificate status: subject, issuer, validity, SAN coverage per required identity, SHA-256 thumbprint, self-signed or CA-issued; public certificate export (DER/PEM, no private key) for generated and imported certificates |
| TLS-06 | No explanation of the client-trust effect of a new self-signed certificate | Replacement summary states which clients must trust the new certificate and that the old thumbprint stops working |
| TLS-07 | A generated certificate is checked by the packaged preflight right after generation (source-verified); the import path and certificate preservation on upgrade and repair were not re-verified in this review | Tests that Setup validates against the final network page values before committing, and that upgrade and repair never replace a certificate unless replacement is requested |
| TLS-08 | Generated certificates are valid 365 days; expiry under 30 days is only a startup log warning | Expiry in the status overview and Status JSON; renewal through the replacement workflow |

Constraints kept: no weaker hostname verification, pinning, chain trust or Host restrictions; no trust-store change; previous TLS files are
never deleted; every certificate change is a recorded transaction with rollback and interruption recovery.

### Focused tests required (Level 1 and 2; FULL not authorized)

| Package | Tests |
| --- | --- |
| WP19 | `Service-Manager.Tests.ps1`: directory-only destination gets the default name; missing extension; `.key` and `.KEY` not duplicated; spaces and quoted paths; relative path, invalid characters, reparse point and data directory refused; missing directory with confirmation yes and no; write-permission failure (Deny ACL on a TestDrive folder) refused before execution; existing file refused and unchanged; cancellation at each prompt writes nothing; export followed by automatic verification (mocked executable) and a verification failure reported; menu returns after an error; Back and Exit; output and diagnostic log contain no key value; CLI `-Action ExportKey -Path <file> -Yes` unchanged and a directory `-Path` refused. `BackupCryptoTests`: export to a directory gives a 422 refusal, not access denied. Recovery workflow: journal state matrix offers exactly the valid actions |
| WP20 | .NET `CertificatePolicy`/`ServerPreflight`: required identities per access mode, bind IP not required unless allowed, allowed IP required, wildcard DNS, runtime and preflight agree. Pester `Server-Tls` (generation from the final configuration), `Server-NetworkChange` (listener change accepted when the IP is not an identity; an added identity the certificate lacks refused before any change with that identity named; combined network and certificate change with rollback), `Server-CertificateReplacement` (status fields, public export has no private key, upgrade/repair preserve), `Deployment-Recovery` (VerifyCandidate with a certificate completes; failure restores the previous certificate and phase; ordinary ReplaceCertificate still refused under the barrier), `Installer-Preflight` (imported certificate missing an identity refused before commit) |

Native acceptance for the next candidate: runbook scenarios C11 to C13, B11 and B12 ([runbook](WINDOWS_VM_ACCEPTANCE.md#c-security-and-administration-from-s1-snapshot-s2-admin-after-c4)).

## Sixteenth round: Compare Users selection filters (CMP-01, 2026-11-29)

Status: implemented in source on `experiment/dotnet-backend`; Level 1–2 validation passed; FULL regression, release build and Windows acceptance not run (not authorized). Version 2.0.0 unchanged; existing `C:\AuthLens` release artifacts untouched. Details: [acceptance tracker](ACCEPTANCE_TRACKER.md#cmp-01-compare-users-selection-filters-2026-11-29).

| Package | Status | Implemented | Tests |
| --- | --- | --- | --- |
| CMP-01 | Implemented and verified | Three equally sized searchable selection filters (**SAP user group**, **Functional Group**, **Manager**) on one responsive row above User A / User B (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`) with one consolidated explanatory line and `Clear selection filters`; AND-combined via `/api/access/users` (`limit=25`, shared cache); preserves explicitly selected accounts (`SAPUserSelector.selectedUser`) and leaves comparison results, sidebar filters and CSV exports untouched | `compare-users-selection-filters.spec.ts` (13/13, 375–1600 px, light/dark), `filter-consistency.spec.ts` (2/2), `consolidated-refinement.spec.ts` (12/12), `refinement-completion.spec.ts` (15/15), `role-codeblocks.spec.ts` (13/13) |

## Fifteenth round: RC8 manual acceptance corrections (TBL-06, FLT-04, 2026-11-28)

Status: implemented in source on `experiment/dotnet-backend`; Level 1–2 validation passed (150/150 across 14 affected browser specs); FULL regression, release build and Windows acceptance not run (not authorized). Version 2.0.0 unchanged; existing `C:\AuthLens` release artifacts and evidence untouched. Details and Phase 1 build/asset verification: [acceptance tracker](ACCEPTANCE_TRACKER.md#rc8-manual-acceptance-corrections-2026-11-28).

| Package | Status | Implemented | Tests |
| --- | --- | --- | --- |
| TBL-06 | Implemented and verified | Shared table cell spacing tokens (`--table-cell-pad-x: var(--space-4)`, 32 px nominal inter-column separation), `box-sizing: border-box` header/body alignment, `18rem`–`26rem` bounded `[data-wrap="text"]` containment for Position Changes, Account Review findings, Review dialog comparison and SoD Conflicts Risk; redundant position tooltips removed; compact matrix contracts preserved | `position-changes.spec.ts` (13/13, 375–1600 px, light/dark), `table-standards.spec.ts` (13/13), `table-top-scrollbar.spec.ts` (13/13), `table-page-size.spec.ts` (2/2), `release-matrix-width.spec.ts` (20/20) |
| FLT-04 | Implemented and verified | `SavedFilters` moved to the shared `FilterLayout` `utility` slot (no longer a collapsible section pushing primary groups down); Release Access ordered **Release Classification** → **Assignment** → **Search** → **Population** (collapsed) → **Organization** (collapsed); per-user and per-workspace expansion persistence (`authlens.filter-sections.<user-scope>.<workspace>`); distinct workspace keys for Reviews Overview, Work Queue, Bulk Review and Remediation; Bulk Review `Advanced role matching` migrated to `FilterSection`; single-select `Combobox`, `Include completed reviews` and `Role categories` active-filter counting and discovery alias expansion; Dashboard `Exact usernames` moved into `Population` | `filter-panels.spec.ts` (15/15, 375–1600 px, light/dark), `release-roles.spec.ts` (13/13), `sod-layout.spec.ts` (16/16), `filter-consistency.spec.ts` (2/2), `sod-complete-bulk.spec.ts` (9/9), `navigation-a11y.spec.ts` (13/13), `dashboard-filters.spec.ts` (6/6), `account-review-completed.spec.ts` (3/3), `consolidated-refinement.spec.ts` (12/12) |

## Fourteenth round: shared table and filter standards from RC7 manual acceptance (TBL-01 to TBL-05, FLT-01 to FLT-03, 2026-11-27)

Status: implemented in source; targeted validation below; FULL regression, release build and Windows acceptance not run (not authorized).
Version 2.0.0 unchanged; RC7 artifacts and evidence untouched. Details and root causes: [acceptance tracker](ACCEPTANCE_TRACKER.md#rc7-table-and-filter-standardization-2026-11-27).

| Package | Status | Implemented | Tests |
| --- | --- | --- | --- |
| TBL-01 | Implemented | Long-text column contract; table regions contain absolutely positioned content | `position-changes.spec.ts` (TBL-01, 375-1600 px, both themes) |
| TBL-02 | Implemented | `TableRegion` sticky head with mirrored top scrollbar | `table-top-scrollbar.spec.ts`, `release-matrix-width.spec.ts`, `sod-evidence-modals.spec.ts` |
| TBL-03 | Implemented | Standard page sizes, per-table preference, 250-row server pages | `table-page-size.spec.ts`, `release-roles.spec.ts`, `AccessTests` |
| TBL-04 | Implemented | Canonical labels, stable column keys, unchanged CSV headers | `table-standards.spec.ts` and the specs whose labels changed |
| TBL-05 | Implemented | Frozen SAP username column | `table-standards.spec.ts` (375-1600 px, both themes) |
| FLT-01 | Implemented | Filter group order; Release Access exception | `filter-panels.spec.ts` |
| FLT-02 | Implemented | Collapsible, persisted, counted sections | `filter-panels.spec.ts` |
| FLT-03 | Implemented | Filter discovery | `filter-panels.spec.ts` |

Validation: Level 1 per package: TBL-01 `position-changes.spec.ts` 13/13; TBL-02 `table-top-scrollbar.spec.ts` 13/13; TBL-04/05 `table-standards.spec.ts` 13/13; TBL-03 `table-page-size.spec.ts` 2/2 and the Release Access pagination test; MW-1 `release-matrix-width.spec.ts` 20/20 after the table frame; FLT `filter-panels.spec.ts` 6/6. Backend (page cap): `AccessTests`, `AccountReviewTests`, `ReportsTests`, `SodPeriodsTests`, `SodAnalysisTests`, `FunctionalGroupTests`, `PositionChangeTests` and the other classes that page tables, 99/99. Level 2, 65 affected spec files in one process: 564 passed, 18 failed (1.6 h); the 18 were test contracts made obsolete by the new standards (collapsed secondary groups, the 25-row default where a test assumed 50, the rows-per-page selector now in the table toolbar, the canonical labels, *Expand all* names shared with page controls, the keyboard order with group headers), corrected without weakening assertions, plus one measurement race. Rerun of the 12 affected files: 110 passed, 2 failed, both then corrected (3/3); Level 3 `refinement-27.spec.ts` `--repeat-each 3`: 48/48. Static: type check, ESLint of `src` and `tests`, frontend unit tests, `check-docs`, `check-secrets`, `check-structure`, `git diff --check`: passed. FULL not run.

## Thirteenth round: FULL regression corrections (FULL-FIX-01) and Release Access matrix width (MW-1, 2026-11-27)

FULL regression of `de71c0b`: **failed** (20 of 21 stages; .NET 581/0, Pester 640/0/12 skipped, Playwright 938 passed and 23 failed of
961), evidence `C:\AuthLens\Validation\2.0.0\20261127-081117-de71c0b`. Status of the corrections: implemented in source; targeted
validation below; no new FULL run (not authorized). Version 2.0.0 unchanged.

| Package | Status | Implemented | Tests |
| --- | --- | --- | --- |
| FULL-FIX-01 | Implemented | The 23 failures: 20 obsolete test contracts (navigation and Settings drawers, NAV-3/NAV-4 module structure, renamed theme control), 2 locale-dependent number expectations, 1 test synchronization defect; no application defect ([disposition](ACCEPTANCE_TRACKER.md#full-regression-of-de71c0b-and-full-fix-01-2026-11-27)) | The 15 affected spec files (Level 2), locale Level 3 |
| MW-1 | Implemented | Release Access matrix spans the whole content width with the filter sidebar open or closed, one matrix per SAP User Group when comparing; internal horizontal scroll only when its columns exceed the width ([Release Access](../features/RELEASE_ROLES.md#matrix)) | `release-matrix-width.spec.ts` (20), the matrix specs (Level 2) |

Validation: Level 1, the 23 failed tests with every width and theme variant (15 spec files, one process): 35 passed, 0 failed. Level 3 locale, `refinement-r2.spec.ts:240` and `storage-upgrade.spec.ts:8` under nb-NO, en-US and de-CH: 2 of 2 each. MW-1: `release-matrix-width.spec.ts` failed on `de71c0b` (reproduction), 20 of 20 after the fix. Level 2, the 15 affected spec files plus the Release Access matrix specs (`access-investigation`, `investigation-filter-refinement`, `investigation-ux`, `refinement-completion`, `refinement-27`, `refinement-round2`, `stabilization`): 237 passed, 1 failed (`refinement-completion.spec.ts:79`, the compact-column contract broken by the first MW-1 variant); after the corrected MW-1, the nine matrix spec files (with `release-roles` and `release-matrix-width`): 137 passed, 0 failed, 0 skipped. No backend or script changed, so no .NET or Pester run. Static: ESLint of the changed specs, `check-docs`, `check-secrets`, `check-structure`, `git diff --check` passed. FULL not rerun.

## Twelfth round: pre-release test stabilization (TS-1) and User Directory export scope (#35, 2026-11-27)

Status: implemented in source on `experiment/dotnet-backend`; Level 1 and Level 2 validation of the affected specs and backend classes passed
(below); FULL regression, release build and Windows acceptance not run (not authorized). Version 2.0.0 unchanged.

| Package | Status | Implemented | Tests |
| --- | --- | --- | --- |
| TS-1 | Implemented | The 36 pre-existing browser failures and the two flaky tests resolved one by one ([TS-1 resolution](ACCEPTANCE_TRACKER.md#ts-1-resolution-2026-11-27)): obsolete expectations rewritten with the shared navigation and Settings helpers, order assertions re-measured, positional and stale locators replaced, the stale-session race and the saved-filter isolation fixed; no assertion weakened | The affected spec files (Level 2) |
| #35 | Implemented | User Directory CSV export scope `export_scope=matching\|all_assignments` (default matching; absent = unchanged v1 behaviour) on `/api/access/exports/users` and the `export_assignments` count of `/api/access/users`; *Assignment CSV rows* under Export scope and *Assignment rows* in Reports → Access Reports; the User Directory report now offers its columns and preview ([User Access](../features/USER_ACCESS.md#directory-assignment-csv-export)) | `UserRoleExportScopeTests`, `ReportsTests`, `user-directory-scope.spec.ts`, `reports.spec.ts`, `refinement-round2.spec.ts` (Task 31) |

Validation: Level 2 browser, the 14 affected spec files in one process (`navigation-a11y`, `stabilization`, `ui-consistency`, `user-role-export`, `design-system`, `investigation-tools`, `refinement-27`, `refinement-round2`, `bulk-group-assignment`, `loading-consolidation`, `status-consistency-r6`, `reports`, `user-directory-scope`, `data-aware-ux`): 166 passed, 0 failed (21.5 min); Level 3 `data-aware-ux.spec.ts:186` `--repeat-each 5`: 5 of 5. Backend: `UserRoleExportScopeTests`, `AccessExportTests`, `AccessTests`, `ReportsTests`, `AccountsTests`, `DataSourcesTests`, `FunctionalGroupTests`, `PositionChangeTests`, `UnicodeTests`, `V1DataMigrationTests`: all passed. Type check, ESLint of the changed files, `check-docs`, `check-secrets`, `check-structure`, `git diff --check`: passed. FULL regression not run.

## Eleventh round: navigation and information architecture (NAV-1 to NAV-8, COR-1, COR-2, COR-T, 2026-11-27)

Status: implemented in source on `experiment/dotnet-backend`; focused backend and browser validation passed (below); FULL regression and Windows
acceptance not run (not authorized). Version 2.0.0, packaging and release procedures are unchanged. Implementation approval of 2026-11-26
superseded the assessment where they differ: the SoD Overview keeps its Conflicts, Reviews and Remediation sections, period card and evidence
freshness card (the compact *Review status* row was rejected), Reports gets dedicated report generation, the Account Review and Compare Users
CSV exports moved to the backend, and NAV-8 was added. NAV-6 was amended on 2026-11-27: one column per strategy key with the key only as
header, PR/PO through the existing filter, no grouped headers.

| Package | Status | Implemented | Tests |
| --- | --- | --- | --- |
| COR-T | Implemented | Obsolete navigation, Settings and count expectations corrected with the shared drawer and Settings helpers; brittle counts made behavioural; the *Saved filters* failure was a stale locator (filters are a drawer dialog below 1024 px), not order dependence | The corrected specs |
| COR-1 | Implemented | Compare Users subject column has a fixed content width; long descriptions and identifiers truncate with the full value in the tooltip and copy (BUG-09 contract) | `refinement-completion` compact evidence, `role-codeblocks` Compare Users at 375 and 1280 px |
| COR-2 | Implemented | Root cause: the shared population resolver has a `review_states` dimension (pending/completed), and Account Review forwarded its own decision filter of the same name, emptying the population; the decision filter is no longer forwarded | `AccountReviewTests`, `account-review-completed`, `account-review-refinement` |
| NAV-1 | Implemented | Canonical routes and legacy redirects with query and history; main-navigation links always open the module's default landing page fresh (BUG-08 boundary, also within a module); dropdown items and tabs open their pages directly; the Release Roles contextual-return conflict is resolved in favour of the landing page, with Back for the earlier entry | `navigation-routes.spec.ts`, navigation and route specs |
| NAV-2 | Implemented | Users (User Directory, Compare Users, Release Access) with shared `UsersNavigation` tabs; Release Roles renamed Release Access under Users | Users, Release Access and navigation specs |
| NAV-3 | Implemented | Reviews: Overview, Work Queue, Position Changes, Account Review, Bulk Review, Remediation, Review Periods; the account pages on their shared implementation, independent of the SoD switch, with user details inside Reviews | `reviews-workspace`, `position-changes`, Account Review specs |
| NAV-4 | Implemented | Reports module with per-report availability (`/api/reports/availability`), report forms on existing endpoints, shared configurable CSV writer, server-side Account Review and Compare Users exports, new Position Changes CSV, Evidence page ([Reports](../features/REPORTS.md)) | `ReportsTests`, `reports.spec.ts` |
| NAV-5 | Implemented | `/api/data-health` administrator read; Dashboard card and its figures administrator-only | `AccountReviewTests.Data_health_and_the_dashboard_directory_figures_are_administrator_only`, `navigation-routes` (viewer) |
| NAV-6 | Implemented (amended) | One Release Access matrix with one column per strategy key; shared PR/PO strategies are one column with backend distinct users; `matrix_totals` per Release Group, strategy, type and in total; drill-downs reconcile (`parsed=true` with the matrix filters) | `ReleaseAccessMatrixTests`, `release-roles`, `refinement-completion` matrix tests |
| NAV-7 | Implemented | Shared navigation components for all multi-page modules, landing pages, active states, drawer; documentation and the tracker updated | Navigation specs at 375, 800, 1280 and 1600 px |
| NAV-8 | Implemented | Access Explorer *Review in Bulk Review* hands the exact selection, context and filters to the one bulk workflow (atomic); investigation action tracking is preserved and created in the decisions' transaction | `SodBulkReviewTests.An_atomic_investigation_tracks_its_actions_in_the_same_transaction`, `sod-bulk-review`, `consolidated-refinement` |

Decisions made without explicit guidance: Release Access keeps its internal page key and saved-filter view key; the account pages render
their title as a section heading under the Reviews page title; Bulk Review stays atomic and keeps investigation action tracking by creating the actions in the
decisions' own transaction (`atomic_actions`; the v1 refusal of `atomic` + `track_action` is unchanged); Account Review and Compare Users keep their earlier formula guard on every field,
identifiers included; SoD CSV exports keep their fixed columns; n/a marks a Release Group without a release role of a strategy (a valid
combination without users is not knowable from assignment data).

The assessment that preceded the implementation follows unchanged for traceability.

### Approved decisions

| Area | Approved requirement |
| --- | --- |
| Top level, in order | Dashboard, Role Lookup, Users, SoD, Reviews, Reports. Existing icons and the Settings utility are kept |
| Dashboard | Unchanged, except that the whole *Directory & Data Health* card is hidden from non-administrators (no reduced version) |
| Role Lookup | Unchanged: Role Lookup, Role Cart and Access Packages stay one integrated page |
| Users (renamed from User Access) | User Directory, Compare Users, Release Access (Release Roles renamed and moved here) |
| SoD | Stays a top-level module; the heatmap stays only in SoD; internal changes need separate approval (recommendation below) |
| Reviews, in order | Overview, Work Queue, Position Changes, Account Review, Bulk Review, Remediation, Review Periods. Position Changes and Account Review stay separate pages on their shared implementation; Work Queue and Bulk Review stay separate |
| Reports | Review Reports (default), Access Reports, SoD Reports, Evidence; no Reports Overview page; dedicated report generation that reuses existing services |
| Settings | Structure and the *Data & Integrations* group unchanged; no Data Management group; Data Health stays in Data & Integrations › Data Sources and is administrator-only |
| Routes | New canonical routes; every existing bookmark, deep link, supported query parameter and contextual link resolves to the new destination; one implementation per page |
| Reports availability | Independent of the SoD switch; authorization and module availability per report and evidence item, enforced in the backend as well; the default resolves to an authorized page; no empty destinations |
| Release Access | One matrix for PR and PO, the PR/PO filter reused, Matrix and Table kept with columns, sorting, filters, drill-down, comparison, Role Cart and exports; PR and PO stay distinct dimensions; an authoritative backend count of distinct users across PR and PO |
| Navigation pattern | Top-level modules, dropdowns for multi-page modules, module tabs, the existing shared navigation components and tokens; no per-module navigation system |

### Current navigation inventory (repository, `bbcfc0d`)

Main navigation (`App.tsx`, `lib/navigationItems.tsx`); routes from `hooks/useViewHistory.tsx`. `read` is held by every role.

| Main entry | Pages and routes | Gating |
| --- | --- | --- |
| Dashboard | `#/dashboard`; cards including *Directory & Data Health* (rendered for every role; its figures come from `GET /api/dashboard`) | `read` |
| Role Lookup | `#/role-lookup`; role details, comparison, Access Package panel | `read`; package export `export` |
| User Access | User directory `#/user-access`, user `#/user-access/user/<name>`, Account Review `/account-review`, Position Changes `/position-changes`, Compare users `/compare` | `read`; decisions `review` |
| Release Roles | `#/release-roles`; Table and Matrix (one PR and one PO matrix, per SAP User Group when comparing) | `read` |
| SoD | Overview `#/sod`, Risk Matrix `/risk-matrix`, Activity Matrix `/activity-matrix`, Access Explorer `/explorer` (`/users`, `/roles` select its tabs) | SoD switch |
| Reviews | Overview `#/reviews`, Work Queue `/queue`, Bulk Review `/bulk`, Remediation `/remediation`, Review Periods `/periods`, Reports and Evidence `/reports` | Overview always; the rest follow the SoD switch; actions `review`, period transitions `approve` |
| Settings (utility) | General, Data & Integrations (Data Sources with Data Health, SAP Modules, Runtime & Scheduling, Functional Groups), Security & Governance, System & Tools | `admin` (Desktop and access-token sessions are administrators) |

Legacy `#/sod/reviews[/bulk|/remediation]`, `#/sod/periods` and `#/sod/reports` already redirect through `normalize`. Saved Filters are keyed
by view (`users`, `roles`, `release`, `dashboard`, `sod_overview`, `sod_risk_matrix`, `sod_activity_matrix`, `sod_explorer`, `sod_queue`, ...;
`V1SavedFilters.Allowed`).

### Current-to-target route mapping

| Current route | Canonical target | Notes |
| --- | --- | --- |
| `#/dashboard`, `#/role-lookup` | Unchanged | — |
| `#/user-access` | `#/users` (User Directory) | Directory filters and `userContext` carried over |
| `#/user-access/user/<name>` | `#/users/user/<name>` | `userHref` callers (SoD, Reviews, Release drill-down) switch to the new builder |
| `#/user-access/compare` | `#/users/compare` | Compare selection kept |
| `#/release-roles` | `#/users/release-access` | `release` drill state and saved-filter view `release` unchanged |
| `#/user-access/account-review` | `#/reviews/account-review` | Must stay available with SoD turned off |
| `#/user-access/position-changes` | `#/reviews/position-changes` | Must stay available with SoD turned off |
| `#/sod`, `/risk-matrix`, `/activity-matrix`, `/explorer`, `/users`, `/roles` | Unchanged | — |
| `#/reviews`, `/queue`, `/bulk`, `/remediation`, `/periods` | Unchanged | — |
| `#/reviews/reports`, legacy `#/sod/reports` | `#/reports/review` | `#/reports` resolves to the first authorized report page |
| — | `#/reports/access`, `#/reports/sod`, `#/reports/evidence` | New |
| Legacy `#/sod/reviews*`, `#/sod/periods` | Unchanged redirect to Reviews | — |

The hash query (`?...`) is carried over on every redirect, stored `history.state` views are normalized by the same reader, and saved-filter
view keys and local preference keys keep their names, so stored filters and preferences remain valid.

### SoD: existing structure and recommendation

| Page or subview | Purpose (repository) |
| --- | --- |
| SoD header and *review context* bar (`ContextBar`) | Current evidence or a review period as the evaluation context for every SoD page |
| SAP User Group heatmap (`SodGroupHeatmap`) | Users per SAP User Group and risk or activity; rendered above Overview, Risk Matrix, Activity Matrix and Access Explorer; follows the page's filters (Overview population since BUG-015) |
| Overview (`SodOverview`) | Filters; *Open Work Queue*; key figures in three sections: **Conflicts** (users with conflicts, multi-risk users, user-risk findings, enabled risks), **Reviews** (activities pending/approved/removal, risks accepted/rejected/pending), **Remediation** (assignments marked for removal, open and overdue actions, awaiting action); *Review period and approval*; *Evidence freshness and coverage* |
| Risk Matrix, Activity Matrix (`SodMatrices`) | Users against risks or activities with paging, grouping by SAP User Group and CSV export |
| Access Explorer (`SodExplorer`) | Tabs **Users** (findings grouped by risk or activity, evidence modal), **Assignments** (role assignments with review progress and bulk selection), **Roles** (users behind a role), **Role conflicts** (`ConflictView`) |
| SoD Review panel (`SodInvestigation`, application-level side panel) | Subject summary, supporting evidence, remediation impact, what-if simulation and the decision form; opened from SoD, Reviews and User Access |

Functional overlaps: the Overview's *Reviews* and *Remediation* sections and its period card repeat figures that the Reviews Overview (WP37)
shows with the Work Queue population; Access Explorer **Users** grouped by risk or activity overlaps the Risk and Activity Matrix (list versus
grid of the same findings); the Explorer **Assignments** tab carries bulk selection that leads into Bulk Review.

Recommended SoD structure (needs approval; no change without it):

| Change | Rationale | Impact |
| --- | --- | --- |
| Keep Overview, Risk Matrix, Activity Matrix and Access Explorer, with their routes, names and the heatmap | Analysis views that the review workflows depend on; the heatmap requirement keeps it in SoD | None |
| Overview: replace the *Reviews* and *Remediation* tile sections and the period card with one compact *Review status* row (pending, removals, open actions) that opens the Reviews Overview, Work Queue or Remediation with the SoD filters | One place for review figures; avoids two pages with different populations for the same metric | Review workflows and decisions unchanged; drill-down targets move from SoD pages to Reviews pages; the SoD Overview browser specs change |
| Keep the Explorer **Assignments** bulk selection as an entry point that opens Bulk Review with the selection, not a second bulk workflow | Work Queue and Bulk Review stay the review pages | None for permissions (`review` gate unchanged) |
| No merge of the Explorer **Users** tab into the matrices | List and grid answer different questions; merging would remove evidence modals or paging | None |

Permissions and evidence: unchanged (SoD switch, `read`, `review` and `approve`); decisions, snapshots and frozen periods are not touched.

### Reports: existing reports and exports by category

| Category | Existing (reusable) | Generated by | Availability |
| --- | --- | --- | --- |
| Review Reports (default) | Formal review report DOCX/PDF (`/api/sod/reports/{kind}`, preview, period, status, comparison, comments); access remediation report DOCX/PDF/CSV (`/api/sod/reports/remediation/{kind}`, context, filters); configurable Work Queue CSV (`/api/sod/queue/export/configured`, presets, columns, delimiter, current or frozen context); remediation actions CSV (`/api/sod/reviews/actions/export`); Account Review CSV | Backend report builders; Account Review CSV in the browser (`lib/accessExport`) | SoD reports follow the SoD switch; Account Review CSV does not, so Review Reports stays available with SoD off |
| Access Reports | User directory CSV (`/api/access/exports/users`, scope and columns); Compare users CSV (browser); release role list (`/api/access/exports/release-roles`); release assignments (`/api/access/exports/releases`) | Backend, except Compare users | `read`/`export`; current snapshot only |
| SoD Reports | Risk and Activity Matrix CSV and the heatmap export (`/api/sod/matrix/{kind}/group-export`); Access Explorer exports (`/api/sod/explorer/{table}/export`, users-findings); SoD analysis export (`/api/sod/analysis/export`); remediation CSV (`/api/sod/remediation/export`); ruleset export (`/api/sod/catalogue/export`) | Backend | SoD switch |
| Evidence | Review periods with lifecycle state and frozen snapshots; report preview with `model_checksum`; formal and remediation reports regenerated from a frozen period | Backend | SoD switch |

Kept as contextual exports on their pages: Access Package CSV (Role Lookup; depends on the cart), refresh change CSV (Settings, data
administration), diagnostics and configuration exports (Settings), and the page exports above (Reports reuses them; nothing is removed).

Proposed dedicated report generation: one report page per category with a report picker, a description, the parameters the report supports
(population filters through the shared `FilterLayout`/`SodFilters`, scope, columns where the export supports them, output format, current
or frozen review context), a preview count and *Generate*. Every report calls the existing endpoint with the same filter semantics, so the
counts equal those of the source page.

Missing capabilities (new functionality, presented for approval; no placeholder pages):

1. **Server-side Account Review and Compare users reports.** Both are browser-built today; a Reports page outside their pages needs either the
   shared browser builder with the page's queries or a new backend export (recommended for consistent authorization and scope).
2. **Position Changes report.** No dedicated export exists (the Account Review CSV carries the rows); a position-change export is new.
3. **Column selection** exists only for the Work Queue and user directory exports; other exports have fixed columns, and adding selection is
   a backend parameter change per export.
4. **Historical context for access reports.** User Access data is the current snapshot only; historical access reports cannot be offered.
5. **Evidence index.** Generated documents are rendered on demand and not stored; Evidence can list frozen periods and regenerate their reports.
   Storing issued reports would be new functionality.
6. **Report availability.** A small backend endpoint (or configuration field) that states which reports the principal may use, built from the
   existing permissions and the SoD switch, so the default destination and the navigation never show inaccessible pages. Every report endpoint
   keeps its own authorization.

### Release Access: combined matrix

- **Layout.** One matrix per scope (one, or one per SAP User Group when comparing). Rows are Release Groups. Columns use a two-level header:
  the first level is the release type (PR, PO), the second its Release Strategies. A strategy column is identified by (type, strategy), so
  identically named strategies under PR and PO are separate columns and are never aggregated. Cells show distinct users as today and keep
  their click-through (`/api/access/release-assignments` with type, group and strategy). The PR/PO filter limits the matrix to one type.
- **Totals.** Per row and for the matrix: distinct users for PR, for PO and **combined**. The combined value comes from the backend.
- **Backend calculation.** In `GET /api/access/releases`, the existing loop over the filtered assignments already groups users by cell
  (`HashSet` of `UserKey`, the authoritative SAP identity). Add, in the same pass and the same filter scope, sets keyed by scope and type and by
  scope and Release Group (per type and combined), and return them as `matrix_totals` (counts only). A user with PR and PO assignments is one
  member of the combined set. Unparsed release names keep their existing treatment (Table only, *include unparsed* on request).
- **Drill-downs and exports.** A total opens the assignment list with the same parameters minus the strategy (and minus the type for the
  combined total); `release-assignments` already returns `distinct_users`, which must equal the total. The role list and assignment exports are
  unchanged and keep the page filters; KPI, matrix, drill-down and export counts are tested against each other.
- **Tests.** Backend: overlapping PR and PO assignments for one user, identical strategy names under both types, SAP User Group comparison,
  filtered populations. Browser: combined header, totals reconcile with the drill-down, Table and Matrix parity, Role Cart and export unchanged.

### Data Health and the Dashboard card (administrator-only)

- `GET /api/data-health` is a `read` route today (not in `V1Auth.AdminRead`); it becomes administrator-only by adding it to `AdminRead`.
- The Dashboard card is rendered from `GET /api/dashboard`, which returns the directory and data-health figures to every role. The card is
  hidden for non-administrators and the backend omits those figures for non-administrators; figures used by other authorized features
  (Account Review counters, Position Changes) keep their own endpoints and permissions.
- No new permission: the existing `admin` permission (`useAuthentication().can('admin')`, `V1Auth.Permission`).

### Open defects from the BUG-09 Level 2 run, classified

Each was reproduced at HEAD `bbcfc0d` without the BUG-09 change, and the cause was checked against the code and history.

| Test | Finding | Class | Package |
| --- | --- | --- | --- |
| `access-investigation.spec.ts:35` | Expects 4 main navigation links; Reviews (`e457ab6`) made it 5 | Obsolete navigation expectation | NAV-7 (counts change again with NAV-2 and NAV-4) |
| `access-investigation.spec.ts:152` | Expects the open release role detail after the main *Release Roles* link; BUG-08 made main navigation a page boundary, while a comment in `App.tsx` still describes returning to the open record | Contract conflict to settle | NAV-1 |
| `data-aware-ux.spec.ts:119`, `consolidated-role-ui.spec.ts:136` (800 px), `ui-polish-actions.spec.ts:146` (375 px) | Click main navigation links directly; below 1024 px they are in the drawer (`bb3bceb`, after the tests) | Obsolete navigation expectation (the shared `goTo` helper handles the drawer) | NAV-7 |
| `ui-polish-actions.spec.ts:107` | Looks for a *Reports* link; the page is *Reports and Evidence* (`e457ab6`) | Obsolete navigation expectation | NAV-4 |
| `refinement-search-layout.spec.ts:16` (375 px) | Clicks the *SAP Modules* tab; below 768 px Settings uses the sections drawer (`61c4830`, after the test; `selectSettingsSection` exists) | Settings navigation test defect | COR-T |
| `role-visuals.spec.ts:195` | Clicks *Appearance & Branding* without opening Settings | Settings navigation test defect, to confirm | COR-T |
| `refinement-completion.spec.ts:26` | In the full run *Saved filters* was missing in User Access; in isolation that step passes and the test stops at the source health summary, which has 5 rows since `555293c` added *Last source attempt* | Order-dependent state (isolation to investigate) and an obsolete count | COR-T (isolation first) |
| `refinement-completion.spec.ts:102` | 200 buttons instead of 199: the matrix region now holds *Columns for PR release matrix* | Obsolete count | NAV-6 (the matrix is replaced) |
| `refinement-completion.spec.ts:115` | Compare users: the *Role / transaction* column is 1439 px wide at 1280 px (table about 2150 px) | Application defect (responsive table layout) | COR-1, before NAV-2 |
| `account-review-completed.spec.ts:35`, `account-review-refinement.spec.ts:625` | *Review decision* filter returns no accounts | Application defect (filter) | COR-2, before NAV-3 |

No assertion is weakened: obsolete expectations are rewritten to the current, approved behavior, and defects are fixed in the application.

### Work packages

| Package | Scope | Depends on | Affected components and routes | Backend | Regression coverage | Related defects | Risks and open points |
| --- | --- | --- | --- | --- | --- | --- | --- |
| COR-1 | Compare users table column sizing | — | `UserComparison.tsx`, table CSS | — | `refinement-completion` :115, Compare specs at 375 to 1600 px | `:115` | Identifier and table contract (BUG-09) |
| COR-2 | Account Review decision filter | — | `AccountReview.tsx`, `V1AccountReview.cs` | Possibly the filter | Account Review classes, the two specs | `:35`, `:625` | Root cause unknown |
| COR-T | Test corrections and isolation | — | Specs only | — | The listed specs, `--repeat-each 3` for the order-dependent case | Settings and isolation rows | Must not weaken assertions |
| NAV-1 | Route model: canonical `#/users`, `#/reviews/account-review`, `#/reviews/position-changes`, `#/reports/*`; `normalize`, href builders, `readView`, legacy redirects with query and history state; settle the main-link return contract | COR-T | `useViewHistory`, `App.tsx`, every `userAccessHref`/`userHref`/`pageHref`/`sodHref` caller | — | Deep links, reload, Back/Forward, legacy URLs, saved filters | `access-investigation:152` | Broken bookmarks; done first, invisible |
| NAV-2 | Users: rename, User Directory, Compare Users, Release Access (moved, renamed) | NAV-1, COR-1 | `navigationItems`, `UserAccess`, `ReleaseRoles`, `App.tsx`, Role details parent labels | — | User Access, Release Roles, comparison and navigation specs | — | Labels in tests and documentation |
| NAV-3 | Reviews: Position Changes and Account Review pages in the approved order, available with SoD off | NAV-1, COR-2 | `navigationItems` (`REVIEWS_VIEWS`), `ReviewsWorkspace`, `AccountReview` (`mode`), Reviews Overview entry points | — | Account Review, Position Changes, Reviews workspace, SoD-off specs | — | Account Review must not follow the SoD switch; counters stay separate |
| NAV-4 | Reports module: Review Reports (default), Access Reports, SoD Reports, Evidence with dedicated generation on existing services; availability per report; authorized default | NAV-1; approval of the missing capabilities | New Reports workspace, `SodReports` (moved), export clients | Report availability; any approved new exports | Each report against its source page counts, viewer role, SoD off, frozen context | `ui-polish-actions:107` | Scope of new exports; no placeholder pages |
| NAV-5 | Administrator-only Data Health and Dashboard card | — | `Dashboard.tsx`, `V1Auth.AdminRead`, `V1Dashboard.cs` | `/api/data-health` admin; dashboard omits directory figures for non-admins | Viewer and administrator browser specs, `V1Auth` and dashboard tests | — | Other features must keep their data |
| NAV-6 | Release Access combined matrix and `matrix_totals` | NAV-2 | `ReleaseRoles` matrix, `V1ReleaseRoles.cs` | Distinct-user totals per type and combined | Backend overlap and filter tests; matrix, drill-down and export reconciliation | `refinement-completion:102` | Wide matrices at 375 px |
| NAV-7 | Navigation consistency, count-based assertions, Component Library and documentation (README, NAVIGATION, REVIEWS, feature guides) | NAV-2 to NAV-6 | Navigation specs, docs | — | `check-docs.py`, navigation specs at 375/800/1280/1600 px in both themes | `access-investigation:35`, drawer rows | Documentation drift |

Remaining decisions: the SoD recommendation above; which missing report capabilities (1 to 6) are in scope for NAV-4; whether COR-2 may
change backend filter logic if the root cause is there.

## Tenth round: RC7 consolidation (WP37 and RC6 acceptance defects, 2026-11-26)

Source-level work after RC6 (`839123c`); RC6 stays the immutable packaged baseline and remains installed on VM130 and DASH1 (operator
report). Defects found in RC6 acceptance (BUG-013 to BUG-015, the WP30 saved-filter defect, culture-dependent scheduled-refresh timestamps)
are recorded with root cause and tests in the [acceptance tracker](ACCEPTANCE_TRACKER.md); WP35 (frontend-only deployment) was assessed as not
feasible without a backend change ([assessment](../architecture/UI_INTEGRATION.md#frontend-only-deployment-assessment-wp35-2026-11-26)).
The brief's `REV-001` to `REV-013` are written `WP37/REV-n`; no `REV-` identifier exists elsewhere.

| Requirement | Status | Evidence and limits |
| --- | --- | --- |
| WP37/REV-1 replace navigation cards | Implemented | Cards removed; Review views navigation unchanged; **Open Work Queue** in the page toolbar |
| WP37/REV-2 shared dashboard design | Implemented | `dashboard-workspace`/`dashboard-cards` grid (container-query reflow from BUG-014), `SectionHeader`, `InfoList`/`InfoRow`, `DataTable`, shared states; light and dark |
| WP37/REV-3 review progress | Implemented | Users, requiring review (partly reviewed, not started), complete, completion, removal and outdated as overlapping indicators. *Users with no applicable items* is not shown: users without review items are not part of the review population |
| WP37/REV-4 review coverage | Implemented | Per type covered/applicable, recorded vs derived (each item once), explicit *No applicable items*, no combined percentage |
| WP37/REV-5 review workload | Implemented | Pending (investigations named), outdated, outstanding total without double counting; links to the Work Queue *Needs review* (user level) |
| WP37/REV-6 review decisions | Implemented | Existing states per type; derived coverage and outdated listed separately; no new states |
| WP37/REV-7 remediation | Implemented | Removal follow-up definitions of Reports and Evidence; recommendation, action, completed (manual) and evidence-confirmed removal kept apart |
| WP37/REV-8 review periods | Implemented | Existing lifecycle states, labelled global. No deadlines are shown: the period model has none beyond its start and end dates |
| WP37/REV-9 organizational progress | Implemented | SAP User Group, Functional Group, Manager, Department, Site; distinct totals; unassigned rows; frozen periods: SAP User Group only |
| WP37/REV-10 integrated filter panel | Implemented | Shared `FilterLayout` via `SodFilters` (new optional `storageKey`/`defaultOpen`), closed by default, Work Queue filters and Saved Filters (`sod_queue`). Department, site and review/decision/remediation status are not offered as filters: the Work Queue has no such population filter, and adding one would change its semantics |
| WP37/REV-11 consistent scope | Implemented | One endpoint, the Work Queue population; metric scope matrix in [Reviews](../features/REVIEWS.md#metric-scope-matrix-wp37) |
| WP37/REV-12 context-preserving drill-down | Implemented | Filters kept, metric constraint added (`queueProgress`, remediation `tracking`, group filters); destination counts reconcile (browser tests) |
| WP37/REV-13 review context and history | Implemented | All metrics follow the context; frozen evidence read only; unavailable dimensions stated |

Tests: backend `SodPeriodsTests.Reviews_overview_reconciles_with_the_work_queue_remediation_and_periods` (with the SoD route and saved-filter
classes 39/39); browser `reviews-overview.spec.ts` and `reviews-workspace.spec.ts`. Native acceptance: R7-RV1.

## Ninth round: RC6 implementation and consolidation (WP29 to WP34, 2026-11-25)

Source-level work after RC5 (`b10dd50`); RC5 stays the immutable packaged baseline. RC5 native results and the RC6 bug and baseline-failure
tables are in the [acceptance tracker](ACCEPTANCE_TRACKER.md#rc5-consolidated-candidate-after-wp21-to-wp28-native-acceptance-partly-run);
operator procedures in the [runbook](WINDOWS_VM_ACCEPTANCE.md#rc6-scenarios-wp29-to-wp31-wp33-run-only-on-a-candidate-whose-build-record-lists-them).

| Package | Implemented | Focused evidence |
| --- | --- | --- |
| WP33 file sources (FILE-001 to FILE-008, FILE-010) | One **File location** choice (upload or file on the host) for every CSV source, separate **Update mode**, Explorer-like host file picker through the service identity, approved browse folders with backend enforcement (no UNC contact outside approved roots; reparse points, system and private locations refused), unified validate/import (hash-bound) (`7e680a1`, `906f16e`) | .NET `ServerSourceBrowserTests`, `AccountsTests`; browser `server-source-configuration.spec.ts`; native R6-F1 to R6-F4 pending (FILE-011/012) |
| WP31 ACL status (SEC-001 to SEC-007) | SAFE / REVIEW_REQUIRED / UNSAFE with classified principals, exit codes 0/3/2, unauthorized named write on binaries is critical, scoped authorizations with reason and approver, controlled removal with preview; nothing removed automatically (`76a3412`) | Pester `Acl-NamedPrincipals`; read-only VM130 audit (UNSAFE, development source); native R6-S1 pending |
| WP29 mobile (BUG-011, BUG-012) | Shared Select leaves touch input to the native picker; one-row phone header with 44 px targets and safe-area insets | Browser `mobile-ui-wp29.spec.ts`, `mobile-acceptance.spec.ts`; iOS Safari (R6-M1) pending |
| WP30 dashboard (DASH-001 to DASH-015) | Global and filtered modes, closed-by-default Filters side panel with Apply/Reset, active count, chips and Saved Filters (`dashboard`); organization, SAP account (validity, lock status), access (role, transaction, role type, organizational suffix) and governance (SoD risk, review status) dimensions through the shared resolver (OR within, AND between); user-population and matching-access modes; metric scope matrix; drill-down with the population. Large-dataset performance not measured | .NET `DashboardAndSavedFiltersTests`; browser `dashboard-filters.spec.ts`, `filter-consistency.spec.ts` |
| Baseline browser failures | Four outdated test expectations corrected with root causes; no assertion weakened | Tracker table "Baseline browser failures investigated in RC6" |
| WP24 native acceptance | Tracker reconciled with RC5 evidence (readiness PASS, B14 approval 11/11, Lifecycle 17/17, D-007, D-008, DASH1 upgrade); RC6 scenarios added | Evidence under `C:\AuthLens\acceptance` |
| WP32 artifact organization (BUILD-001 to BUILD-010) | `C:\AuthLens\{Build,Installer,Acceptance}\<version>\<build-id>` with one build id `<UTC yyyy-MM-dd_HHmm>-<sha7>`, documented collision suffix, release directly in the Build directory, Setup names `AuthLens-<version>-Server-Setup.exe`/`-Desktop-Setup.exe`, optional `-ZipPackage`, `New-AuthLensPackage.ps1` for existing builds, safe `Expand-AuthLensPackage.ps1`; RC5 and older run directories resolved in place ([canonical build](../deployment/WINDOWS_DEPLOYMENT.md#canonical-windows-build)) | Pester `Artifact-Layout`, `Build-Workflow`, `Upgrade-Readiness`, `start-server-test`; node `branding.test.mjs`; first native build (RC6) and native extraction pending |
| WP34 storage and artifact lifecycle (INST-117 to INST-121) | Per-volume storage preflight with breakdown, deficit and guidance in Setup; staged payload no longer counted twice, in-app backups excluded, sequential backup phases counted once, data volume reserved, 256 MB margin per volume; `ArtifactInventory`/`PruneArtifacts` (installation) and `Invoke-AuthLensArtifactRetention.ps1` (build host) with preview, approval and preservation rules ([storage preflight](../deployment/WINDOWS_DEPLOYMENT.md#storage-preflight-and-installation-artifact-retention-wp34)) | Pester `Server-Setup`, `Artifact-Retention`, `Artifact-Layout`, `Deployment-DryRun`; native DASH1-like check and GUI text pending |
| QA-028 recovery tooling in Service Manager | Recovery scripts in the packaged helper inventory and the ZIP; Service Manager `CreateRecoveryBundle`/`VerifyRecoveryBundle` | Pester `Service-Manager`, `AuthLens.Installer`; native verification pending |

**Not complete in RC6.** FILE-008 is partially implemented (no pre-import "changed since validation" indication) and remains an open
2.0.0 requirement; all packages above still need native acceptance, and FULL regression has not run. Summary:
[RC6 candidate status](STATUS.md#rc6-candidate-status).

**Identifiers.** The RC6 brief numbers requirements per package (`FILE-001` to `FILE-012`, `SEC-001` to `SEC-007`, `DASH-001` to
`DASH-015`, `BUILD-001` to `BUILD-010`, `INST-117` to `INST-121`, `QA-028`). `SEC-00n` and `DASH-00n` already exist in
[validation-items.csv](validation-items.csv) with other meanings (API boundary, exports, dashboard cards); those validation items keep their
IDs. In this repository the brief's items are therefore written with their package prefix (`WP31/SEC-1`, `WP30/DASH-1`), never as new
validation-item IDs.

#### WP33 requirement reconciliation (FILE-001 to FILE-012)

| Item | Status | Evidence and limits |
| --- | --- | --- |
| FILE-001 unified configuration | Implemented | One `SourceManager` with **File location** and **Update mode** for every CSV source (Role Catalogue, User-Role Mapping, Employee Directory, SoD Matrix); shared `ServerFileSource`, `HostFilePicker`, validation and import contracts |
| FILE-002 location separate from update mode | Implemented | Upload from this device or file on the host; local and UNC paths share one field; the backend detects the path type (badge Local file on the host or Network file) |
| FILE-003 server-side browser | Implemented | `GET /api/server/sources/browse` as the service identity; approved, configured and recently used locations (recent ones are kept in the browser only), direct path entry, parent folder, refusal categories |
| FILE-003A Explorer-like picker | Implemented | Host name, locations, breadcrumbs, parent, path entry, icons, name/size/modified, sorting, search, CSV filter, Select/Cancel, loading/empty/unavailable/denied states; no file management actions. Desktop keeps the native system file dialog for local and network files |
| FILE-004 secure authorization | Implemented (source); native UNC pending | Approved roots enforced in the backend; no UNC contact outside them; reparse points, devices, ADS, volume/share roots, system and private AuthLens locations refused; bounded enumeration (2,000 entries) and network timeout; administration role required (`ServerSourceBrowserTests`, `AccountsTests`). Real UNC behaviour needs R6-F2 |
| FILE-005 unified validation and import | Implemented | Validate and import, Validate only, Import validated file; hash-bound (`validated_sha256`); validation independent of update mode; failures never replace the active dataset |
| FILE-006 static/dynamic transitions | Implemented | Mode changes keep the path and the active dataset; the notice states that saving reads nothing; uploads are explained as copies that cannot follow the original |
| FILE-007 editing and replacement | Implemented | Change path, browse again, replace an upload, switch location, change mode, revalidate, refresh; draft, saved configuration and active data are described separately |
| FILE-008 diagnostics | **Partially implemented (open 2.0.0 requirement)** | Location, type, mode, authorization, availability, last check and attempt, last import, records, snapshot, categorized errors are shown. Changed content is detected and refused at import (hash mismatch, `source_changed`), but the required **pre-import indication that the source changed since validation is not implemented**. Not deferred to a later version; it remains open for 2.0.0 |
| FILE-009 refresh consistency | Implemented (unchanged pipeline) | Global and scheduled refresh use the existing shared refresh service and authorization; static sources are skipped; last valid snapshot retained (existing refresh tests) |
| FILE-010 responsive and accessible | Implemented (source); iOS pending | Dialog, keyboard, labels, mobile layout; R6-M1 and R6-F1 on a real iPhone remain |
| FILE-011 compatibility | Implemented | Existing settings fields and authority files are read unchanged (no migration step, no reconfiguration); upgrade check in R6-F4 |
| FILE-012 acceptance | Automated part done; native pending | .NET and browser coverage above; native D2 to D12 and R6-F1 to R6-F4 (same-host and remote UNC with the service identity) are operator scenarios |

#### WP31 requirement reconciliation (WP31/SEC-1 to SEC-7)

| Item | Status | Evidence and limits |
| --- | --- | --- |
| SEC-1 status contract and exit codes | Implemented | `status` SAFE / REVIEW_REQUIRED / UNSAFE; AuditAcl exit 0 / 3 / 2; `safe` keeps its broad-only meaning for existing installer and upgrade gates |
| SEC-2 principal classification | Implemented | Expected (SYSTEM, Administrators, TrustedInstaller, CREATOR OWNER, service identity), `authorized` (scoped registry entry), `unreviewed`, `unauthorized_binary_write` |
| SEC-3 broad versus named findings, explicit and inherited | Implemented | Separate `findings` and `named_principals` per location, inheritance reported |
| SEC-4 binary write is critical | Implemented | Unauthorized named write on binaries makes the status UNSAFE |
| SEC-5 strict readiness gate | Implemented | `Test-AuthLensUpgradeReadiness.ps1` reports `acl_status`; `-StrictAcl` refuses REVIEW_REQUIRED, UNSAFE and an unverifiable audit (Pester `Upgrade-Readiness`); native run pending |
| SEC-6 Service Manager presentation | Implemented | Group 7, option 3: read-only status, classified principals and remediation commands |
| SEC-7 controlled remediation | Implemented | `AuthorizeAclPrincipal` / `RevokeAclPrincipal` with reason and approver; `ProtectAcl -RemovePrincipal` previews with `-DryRun`, needs `-Yes`, saves an ACL inventory first and rolls back with `RestoreAcl`; nothing is removed automatically; VM130 and DASH1 were only audited |

## Eighth round: release stabilization, acceptance harness and user feedback (WP21 to WP28, 2026-11-25)

Source-level work after RC4 (`37eadd5`); RC4 stays the immutable packaged baseline. Results per scenario and per user-reported item are in the
[acceptance tracker](ACCEPTANCE_TRACKER.md#rc4-native-results-on-vm130-2026-11-25).

| Package | Implemented | Focused evidence |
| --- | --- | --- |
| WP21 acceptance harness | `backend/scripts/acceptance` (QA-001 to QA-016, QA-018): reason, simulation and mutation assertions, guarded B14 groups, Lifecycle prerequisites | Pester `Acceptance-Harness` 16; native B13 26/26 and B14 elevation 5/5 (non-elevated) |
| WP22 recovery tooling | `backend/scripts/recovery` bundle and isolated restore rehearsal; `--fingerprint-data`; readiness diagnostics (QA-017, QA-019 to QA-032 except QA-028, deferred) | Pester `Recovery-Tooling` 3, `Upgrade-Readiness` 45; .NET `MaintenanceCommandsTests`; native restore rehearsal PASS |
| WP23 investigations | D-007 confirmed and corrected (update provisions the source authority); D-008 audit gap corrected (named-account findings), VM130 ACE environmental | Pester `AuthLens.Deploy` 48, `Acl-NamedPrincipals`; native read-only Status/AuditAcl with the source tools |
| WP24 native acceptance | A1, B1, B13, B14 (elevation), readiness, restore rehearsal, C12 (executable) passed; mutating scenarios need operator authorization; D-scenarios blocked (sign-in, D-007, remote SMB) | Acceptance tracker |
| WP26 review workflows | BUG-01 toggle, BUG-02 Release role review, BUG-03 group navigation, BUG-07 profile progress | `user-feedback-2026-11.spec.ts`, `sod-evidence-modals.spec.ts`, `release-roles.spec.ts` |
| WP27 sessions and preferences | BUG-04 inactivity warning, passive reads, explicit continue; BUG-05 verified with account-switching coverage | .NET `AccountsTests` 57; `session-timeout.spec.ts`, `personal-preferences.spec.ts`; unit `session-timing` |
| WP28 filters and layout | BUG-06 content-sized group cells, BUG-08 page-boundary filter reset, BUG-10 whole-word label wrapping; BUG-09 not reproduced | `user-feedback-2026-11.spec.ts`; affected navigation and filter specs |
| WP25 release assessment | RC5 built from `b10dd50` (`C:\AuthLens\AuthLens-2.0.0-2026-11-25_1442-b10dd50`, verified, unsigned); release NO-GO until native acceptance, D3, FULL and signing | Build focused tests 154 passed; agent verification in the acceptance tracker |
## Seventh round: final remediation before RC4 (2026-11-25)

| Item | Implemented | Focused evidence (VM130) |
| --- | --- | --- |
| G-004 recovery audit | `<WorkRoot>\recovery-audit.jsonl` (one line per acting recovery attempt: action, decision, outcome, operator from the process token or `null`, runs, phases, version, commit, manifest and configuration hashes, certificate replaced, redacted reason); recovery history entries carry action, run and operator; original entries kept; simulations and "nothing to recover" write nothing | `Recovery-AuditRegistration` (G-004 3 tests), `Deployment-DryRun` (no audit file) |
| G-005 Setup registration | After installer recovery: Setup's verified-success values written only with proven ownership (pending state, Inno uninstall entry, staged payload equals the recovered release); explicit outcome states; nothing invented | `Recovery-AuditRegistration` (G-005 3 tests on disposable HKCU keys; the machine registration is never touched) |
| G-006 | **Deferred** to a later release; fail-safe refusal kept | — |
| T-001 | Older-build journal fixture: consistent correction completes, five inconsistent states refused | `Recovery-AuditRegistration` (2 tests) |
| WP19 restart | `Deploy-AuthLens.ps1 -Action RestartService` (simulated, approval-gated, refused during pending recovery, verifies listener, readiness and identity) and Service Manager group 1 | `Recovery-AuditRegistration` (3), `Service-Manager.Workflow` (2), `Deployment-DryRun` (policy, entry point) |
| WP20 installer export | Server installer finish-page option runs the installed Service Manager `-Action ExportCertificate -Interactive` (destination prompt, no overwrite, public `.cer`, thumbprint and trust guidance) | Inno compile in the installer set; `Service-Manager.Workflow` destination tests |
| Validation | Affected Pester 84 and 77 (after a strict-mode fix in the audit writer), installer and deployment set 227 passed (2 failures fixed and rerun), 1 skipped; Python repository unit tests, workflow, structure and secret checks passed in the isolated venv; ruff not installed there (no Python changed); FULL not run | — |

## Sixth round: unified CSV import and server-side data sources (2026-11-25)

Review of the existing implementation against the brief (all file-based sources, upload, local and UNC paths, Static and Dynamic, validation,
security, integrity, Global Refresh, status, backup/restore/migration). Most of it was already implemented in earlier rounds and is
verified by the focused tests listed in the [data-source coverage matrix](../data/IMPORT_AND_REFRESH.md#data-source-coverage-matrix).

| Item | Result |
| --- | --- |
| Implemented | Validation outcomes distinguish a folder (`not_a_file`), an invalid or unsupported path (`invalid_path`), authorization required (`policy_prohibited`) and an empty dataset (`empty`, also in refresh results) instead of `access_denied`, a policy message or a generic `validation`; a UNC path is never touched before authorization. **Validate and import** in the server file panel validates as the service and imports exactly the validated content in one step; Test and Activate remain |
| Verified existing | Shared policy and pipeline for all four sources, browser upload (Static), exact authorization and revocation, hash-bound activation, Static/Dynamic refresh semantics, last valid dataset kept, held suspicious imports, restart persistence, restore and legacy migration of snapshots, refresh reports |
| Remaining gaps | Native Windows Service local/UNC reads (D2, D3, D6, D7, D12), restored-source reauthorization end to end (E3), persisted authorization audit trail (P2), source type shown in the compact source summary (the panel shows it in the source-type selector) |
| Focused tests | .NET 84 passed (data sources, source policy, refresh, refresh reports, import preview, reimport, employee directory, SoD metadata, application backup, legacy restore); TypeScript check, ESLint (changed files) and `server-source-configuration.spec.ts` (bundled Chromium) passed; Python repository unit tests not run (PyYAML missing outside the isolated venv; no workflow changed) |

## Changes in the 2026-11-24 second round

### Reviews information architecture (package 18, commit `146c463`)

- Reviews is independent of the SoD feature switch; only SoD access-review pages follow it. With SoD off, Reviews offers the Overview with a
  turned-off notice and the Account reviews card; bookmarked SoD review pages show the notice instead of data. Backend gating is unchanged.
- Account Review stays a separate governance concept in User Access and is discoverable from the Reviews Overview (own counters, **Open Account
  Review** on the unchanged route). Decisions and counters are never merged.
- Contextual entry points verified or added: Dashboard (existing), Role Lookup via role details (existing), SoD Overview (**Open Work Queue**, new),
  Access Explorer (**Open Work Queue**, new; Bulk Review existing), SoD conflict analysis panel (**Open in Work Queue**, new). Page-only filters that
  the Work Queue does not apply are named next to the button. Exclusions documented in [Reviews](../features/REVIEWS.md#context-preservation).
- SoD Overview row-height defect fixed: "Role assignments marked for removal" wrapped to two lines at 1280 px (47 px against 34 px for every other
  row) in both Edge and the bundled Chromium; the visible label is now "Assignments marked for removal" with the full meaning as its title. The
  frozen report wording is unchanged.

### Windows implementation (packages 4 to 8, commit `815420c` and the following commit)

- **Recovery-key provisioning:** confirmed defect: a key created with Service Manager after installation was readable only by the administrator,
  SYSTEM and Administrators, so the running service reported it `inaccessible` until a later deployment. `CreateKey` now resolves the installed
  service's logon identity and adds one explicit read rule on the key file only; `GrantKeyAccess` repairs existing installations; `Status` reports
  access. DACL-only reads/writes: `Get-Acl`/`Set-Acl` required SeSecurityPrivilege and failed even for an elevated token (found by Pester).
- **Installed certificate replacement:** `Deploy-AuthLens.ps1 -Action ReplaceCertificate` (see
  [Windows deployment](../deployment/WINDOWS_DEPLOYMENT.md#installed-certificate-replacement)). A `[IO.File]::Replace` call with `$null` as backup
  path (PowerShell passes an empty string) was found and fixed by Pester before commit.
- **Setup review and progress:** consolidated Ready page and Installing-page progress text. The ISCC probe found a forward reference
  (`ServerFreshInstall` used before declaration), fixed before commit.
- **Status diagnostics:** `backup_key_service_access`, `certificate_replacement_pending`.
- **Test isolation:** `AuthLens.Deploy.Tests.ps1` created the protected authority folder in TestDrive; on a non-elevated Windows host Pester could not
  clean it up and 17 later tests failed (reproduced on the untouched module). The unrelated test now mocks the provisioning.

### Functional coverage audit (packages 10 to 16)

| Requirement | Finding |
| --- | --- |
| Functional Group filtering | Shared `functional_group`/`functional_groups` dimension on every SoD and Reviews page with a username field; Dashboard, User Access, Account Review, Release Roles and Employee Directory as listed in the [coverage matrix](../features/FILTERS.md#organizational-and-exact-username-filter-coverage). No gap found. |
| Manager and Exact Usernames on SoD and Reviews | Same shared dimensions (`managers`, `usernames`) through `subjectFilterFields`; carried by every Reviews entry point. No gap found. |
| Saved filters | `V1SavedFilters` allows `functional_groups`, `managers`, `usernames` for `sod_overview`, `sod_risk_matrix`, `sod_activity_matrix`, `sod_explorer`, `sod_queue` (Work Queue, Bulk Review, Remediation) and the User Access/Release/Account Review views. No gap found. |
| Review counters and filtered exports | Reviews Overview counters use the Work Queue endpoint and filters; Remediation and Explorer exports use `scopeParams` with the same filters (server-side `SodScope`). Account Review counters are separate and unfiltered by design. |
| Permission-aware navigation | Reviews visible to every signed-in account (all roles hold `read`); Bulk Review card only with `review`; Open Features only with `admin`. |
| Server-source configuration per source type | Covered by the [source compatibility matrix](../data/IMPORT_AND_REFRESH.md#data-source-compatibility-matrix) (earlier round). |
| Static/Dynamic, Global Refresh, revocation, last valid snapshots | Implemented and focused-tested in the earlier round (`DataSourcesTests`, `ServerSourcePolicyTests`). |
| Backup and restore compatibility | Source authority excluded from backups and re-authorized on restore; restore re-grants service key read. |

No further independently testable functional defect was found in this audit.

## Focused validation (this round, this host)

| Command | Result |
| --- | --- |
| `npm run check:types`; `npx eslint` on changed files; `npm run build` | Passed |
| `npm run test:browser -- tests/reviews-workspace.spec.ts tests/sod-feature.spec.ts` (Edge) | 7 passed |
| Affected specs (Edge): `navigation-r3`, `responsive-navigation`, `secondary-navigation-icons`, `sod-overview-actionable`, `filter-consistency`, `sod-stability`, `mobile-acceptance`, `sod-evidence-modals`, `decision-controls` | 75 passed, 1 failed (row height, pre-existing; root cause found and fixed) |
| Bundled Playwright Chromium (no override): `sod-overview-actionable`, `kpi-semantic-tones`, `reviews-workspace` after the fix | 13 passed |
| Pester (Windows PowerShell 5.1): `AuthLens.Deploy`, `Deployment-Recovery`, `Server-Tls`, `Server-Setup`, `Server-CertificateReplacement`, `Service-Manager`, `Installer-FailureRecovery`, `InnoIsolation`, `Server-SourceAuthority` | 138 passed, 0 failed |
| Pester `Server-Diagnostics` (+ `AuthLens.Deploy`, `Server-CertificateReplacement` rerun after the status change) | 2 passed (56 rerun passed) |
| ISCC compile probe of `AuthLens-Server-Code.iss` + `AuthLens-Transaction.iss` (no payload, never run) | Compiled after fixing the forward reference |
| `backend/scripts/check-powershell.ps1` | 53 scripts, 0 errors |
| `python -m unittest discover -s scripts/tests -p "test_*.py"` (isolated venv with PyYAML) | 7 passed (the earlier 6 errors were only the missing PyYAML) |
| `check-docs.py`, `check-secrets.py`, `check-structure.py`, `check-workflows.py`, `git diff --check` | Passed |
| `node --test` over `scripts/tests/*.test.mjs` (explicit file list; PowerShell does not expand the glob) | 12 passed |

Not run: whole .NET suite and whole browser suite (FULL, not authorized); release and installer builds (not authorized); any elevated,
SCM, SMB or firewall operation; Linux host. No .NET code changed this round, so the earlier focused .NET results stand.

## Remaining native Windows acceptance (isolated machine)

The executable, ordered procedure is the [VM acceptance runbook](WINDOWS_VM_ACCEPTANCE.md); the list below is its summary.

Prerequisites: a disposable Windows Server VM/snapshot without DASH1, local administrator rights, an installed AuthLens service from an
authorized release/installer build, a same-server and a remote SMB share with NTFS/share permissions for the service identity, a domain for
gMSA/domain-account cases, and a lab certificate (and a second one without the configured SAN) for 8.13.

1. Authorized release and installer build on the build host; Pester focused set and `Get-ALTestFilter focused`.
2. Inno wizard: Local, Corporate, Reverse Proxy; Ready-page review and progress (8.14); readiness and host headers.
3. Fresh install, failed-install retry, upgrade, repair, interrupted deployment and cleanup (packages 2, 3).
4. Recovery key: 8.9 (CLI key, `inaccessible`), 8.10 (`GrantKeyAccess`, `usable`, preserved across upgrade/repair).
5. Sources under the service: 8.1 to 8.8 (local, same-server and remote UNC, denied/unavailable, revocation, restart, reboot, restore).
6. Encrypted backup and cross-instance restore.
7. Certificate replacement (8.13), Service Manager maintenance, firewall/GPO, DNS and TLS identity.
8. Administrator and Reviewer smoke, Reviews with SoD on and off, filtering and evidence integrity (8.11, 8.12).
9. FULL regression only with explicit authorization before a merge to `main`.

## Open items

| Class | Item |
| --- | --- |
| P0 release blockers (acceptance) | Native UNC/NTFS reads as the service identity; recovery-key service read under SCM; fresh install/upgrade/repair acceptance; encrypted cross-instance restore; certificate replacement under SCM |
| Deferred by product decision | Dedicated domain account / gMSA provisioning (2.0.0 supports `NT SERVICE\AuthLens`; existing compatible identities preserved); historical organizational snapshot enrichment (provisionally 2.1.0) |
| External blockers | SMB infrastructure, a domain and a second Windows VM are not available on VM130; native acceptance runs on the operator's VM ([runbook](WINDOWS_VM_ACCEPTANCE.md)) |
| G-001 (P1) | Post-installation network configuration through Service Manager: implemented (Service Manager options 8/9, `-Action ChangeNetwork`), Pester-tested; native acceptance pending ([acceptance tracker](ACCEPTANCE_TRACKER.md#defects-and-gaps)) |
| D-006 (P0), WP19, WP20 (next candidate) | Implemented in the sources after RC3 with focused tests; native acceptance pending (B11 to B13, C11 to C13); not in any built candidate. Deferred: G-004, G-005, G-006, T-001 fixture |
| D-001 (P0), D-002 (P1) | Installed `Deploy-AuthLens.ps1` refused Setup configurations; Service Manager ignored custom data directories. Both corrected in implementation with Pester evidence on a Setup-shaped configuration and the installed tool layout; native acceptance pending |
| P1 issues | Reviewer smoke on a server; restored-source reauthorization end to end; Linux host run of source tests |
| P2 improvements | Persist an audit trail of source authorization beyond service logs; browser coverage of every filter screen; optional Windows DACL check of the key file inside the server's own key status (today the deployment ACL audit and `backup_key_service_access` cover it) |
| Product-owner decisions | None open for 2.0.0 (snapshot enrichment deferred, virtual-account scope, global Overview counters: decided in the third round) |
| Unverified native behavior | SCM lifecycle, firewall/GPO, DNS/TLS trust, reboot recovery, WebView2 Desktop |

## Unified Dashboard Design System (DSH-01, DSH-02, REV-01, SOD-01)

Implemented and verified with Level 1–2 backend, unit and browser tests on this host (not yet in a built RC; native Windows acceptance and FULL regression pending explicit authorization):

- **DSH-01 (`Shared/DashboardPrimitives.tsx`, `Shared/Charts.tsx`, `components.css`):** Shared `DashboardKpiRow`, `DashboardGrid`, `DashboardSection`, `CollapsibleDashboardSection`, `ScopeBadge`, `DonutChart` (mutually exclusive segments only), and `SegmentedProgress` reusing existing design tokens and `Kpi`/`InfoList`/`BarChart`/`StackedBar` without adding third-party chart dependencies.
- **REV-01 (`Reviews/ReviewsWorkspace.tsx`):** Reorganized Reviews Overview into Review context & filters -> 4 Primary KPI cards -> `Access Review Progress` (`DonutChart`) & `Review Coverage` (3 separated `SegmentedProgress` bars: Role, Activity, Risk; Recorded / Derived / Uncovered, never combined) -> `Requires Attention` (non-summing actionable follow-up) -> `Organizational review progress` (`Table` default + `Visual` toggle, Group by, Sort, horizontal completion bars) -> collapsible `Review Decision Details` (collapsed by default) -> `Remediation` & `Review Periods` (`Global`) -> `Account reviews` (`Separate process`).
- **DSH-02 (`Dashboard.tsx`):** Reorganized Main Dashboard into compact header/status -> 4 Primary KPI cards (2 when SoD is disabled; never zero-filled during load/unavailable) -> `Access Landscape` -> administrator-only `Directory & Data Health` (`DonutChart` for Matched / Missing / Ambiguous + separate `Position changes`) -> `Role Distribution` -> `Assignment Distribution` -> `Account Review` (renamed from *Review Progress*) -> `Segregation of Duties` summary with shortcuts to SoD Overview and Reviews Overview -> `Data Sources & Configuration` (always last, per-source `Last import` separate from `Last successful refresh`).
- **SOD-01 (`Sod/SodOverview.tsx`, `Sod/SodGroupHeatmap.tsx`, `Sod/SodWorkspace.tsx`, `SodViews.cs`, `V1SodGovernance.cs`):** Reorganized SoD Overview into Context & filters -> 4 Primary Risk KPI cards -> Conflict Heatmap directly below primary KPIs on Overview (and beneath `ContextBar` on Matrix/Explorer) -> `Risk Exposure` (`BarChart` from authoritative `/api/sod/matrix/risk` distinct-user counts + `Show all` dialog) -> `Reviews` & `Remediation` -> `Review period and approval` (`Global`) & `Evidence freshness and coverage` (`Global`, `SegmentedProgress` catalogue coverage). Added authoritative backend `SodViews.AggregateByGroupWithSummary` (`summary=true` opt-in preserving v1 parity) and heatmap columns `SAP user group | Users | Risks | Activities` with `Distinct totals` across the complete applicable population (never summed across groups, excluding definitions without detected evidence) in both Risks and Activities modes, current and frozen contexts, and `/api/sod/matrix/{kind}/group-export` CSV.
- **Validation (Level 1–2):** Backend xUnit (`SodViewsTests`, `SodRoutesTests`, `DashboardAndSavedFiltersTests`): **23 passed, 0 failed**. Frontend `check:types`, `eslint`, `test:unit` (**53 passed**), `npm run build`: **passed**. Playwright against production build on isolated `.NET` host (`unified-dashboards`, `reviews-overview`, `sod-shared-heatmap`, `sod-heatmap-population`, `sod-overview-heatmap`, `sod-layout`, `navigation-routes`, `refinement-r2`, `sod-dashboard-startup`): **66 passed, 0 failed** (including light/dark at 375, 800, 1024, 1280 and 1600 px with zero horizontal overflow).

## Reports Workspace Redesign (RPT-01, with Format Strategy Amendment)

Implemented and verified with Level 1–2 backend, unit and browser tests on this host (not yet in a built RC; native Windows acceptance and FULL regression pending explicit authorization):

- **Catalog & 5-tab workspace (`ReportsWorkspace.tsx`, `V1Reports.cs`, `navigationItems.tsx`, `useViewHistory.tsx`):** Replaced permanently visible forms with a compact 7-report catalog across `Review Reports` (default when authorized), `Access Reports`, `SoD Reports`, `Evidence` and `Saved Templates` (`#/reports/templates`). Approved catalog: `Formal Access Review` (PDF, DOCX), `Access Remediation` (CSV, XLSX, PDF, DOCX), `User Access Profile` (CSV, XLSX, PDF, DOCX), `Release Access` (CSV, XLSX), `SoD Matrix` (CSV, XLSX — including SOD-01 distinct `Users`/`Risks`/`Activities` heatmap + `Distinct totals`), `SoD Analysis` (CSV, XLSX) and `SoD Risk Summary` (XLSX, PDF, DOCX). Existing contextual page exports and backend endpoints remain preserved untouched on their operational pages.
- **Shared configuration dialog (`ReportConfigDialog.tsx`):** Unified modal for dataset switching, format selection, dynamic/fixed review-period context, deterministic operational workspace filter inheritance (local copy with restore/clear; never mutating workspace or saved filters), configurable columns (`Select all`, `Clear optional`, locked required identifiers), PDF/DOCX document options, optional preview and direct download.
- **Shared OpenXML XLSX & PDF/DOCX engine (`XlsxReportRenderer.cs`, `V1ReportEngine.cs`, `SodReports.cs`):** Server-side OpenXML XLSX generation reusing already-installed `DocumentFormat.OpenXml 3.3.0` (MIT; zero new NuGet packages, zero Office COM, typed cells, leading-zero preservation, formula-injection guard, frozen panes, AutoFilter, multi-sheet `Metadata`, `Distinct totals` footer, explicit row/size limits). Every PDF-capable report provides a genuinely editable native DOCX equivalent using the shared organization branding and logo.
- **Named report templates (`ReportTemplates` EF migration `20261129110000_ReportTemplates`, `V1ReportTemplates.cs`):** Personal templates isolated per user (`OwnerId`; 404 to other users) and administrator-managed shared templates (403 to non-admins for create/edit/delete; duplicate into personal scope supported), dynamic vs fixed period context with explicit compatibility checks (never substituting current evidence when a fixed period is deleted).
- **Validation (Level 1–2):** Backend xUnit (`ReportsWorkspaceTests`, `ReportsTests`, `PersistenceTests`, `MaintenanceCommandsTests`): **21 passed + 12 passed, 0 failed** (including multi-user `AuthenticationMode.Accounts` isolation and admin-only shared template authorization). Frontend `check:types`, `eslint`, `test:unit` (**53 passed**), `npm run build`: **passed**. Playwright against production build on isolated `.NET` host (`reports-workspace-rpt01`, `reports`, `sod-reports`, `reviews-workspace`, `sod-layout`, `sod-shared-heatmap`): **36 passed, 0 failed** (including light/dark at 375–1600 px with zero horizontal overflow, plus before/after visual verification).

## Migration-Aware Installer Upgrade & Transactional Rollback (BUG — Pending Schema Migration Upgrade Refusal)

Implemented and verified with Level 1–2 `.NET` xUnit and Pester 5 regression tests on disposable installations and databases (not yet in a built RC; native Windows SCM / GUI installer acceptance and FULL regression pending explicit authorization):

- **Confirmed root cause:** Candidate `2026-11-29_1134-b6cfe17` introduced the additive EF Core migration `20261129110000_ReportTemplates` (`compatible: true`, `unknown_applied: []`, `pending: ["20261129110000_ReportTemplates"]`). Three hard-coded checks (`AuthLens.Installer.ps1:Get-ALServerSetupPlan`, `AuthLens.Deploy.psm1:Invoke-ALDeploy -RequireRollback`, and `AuthLens.Installer.ps1:Invoke-ALInstallerDesktop`) unconditionally refused any pending migration because the original installer only implemented binary-only rollback without database restoration.
- **Offline maintenance commands (`MaintenanceCommands.cs`, `ApplicationBackups.cs`):** Added `--migrate-database` (verifies schema compatibility, pre-migration SQLite integrity/FKs and exclusive access before running `DatabaseMaintenance.InitializeAsync` with its internal migration backup, then re-verifies zero pending migrations and post-migration integrity) and `--restore-local` (verifies exact expected SHA-256 and host-key archive integrity, moves aside the failed database and all `-wal`/`-shm`/`-journal` sidecars as preserved diagnostic evidence under `data/restore/rollback-<id>/failed-upgrade/`, restores the verified pre-migration database/accounts/branding/sources, cleans empty sidecars, verifies integrity and migration history, and rolls back its own moves on failure).
- **Migration-aware Server & Desktop transaction (`AuthLens.Deploy.psm1`, `AuthLens.Installer.ps1`, `AuthLens-Server-Code.iss`, `AuthLens-Transaction.iss`):**
  - Preflight classifies `fresh`, `binary_only`, `schema_migration` and `repair`, exports `upgrade_kind`, `pending_migrations`, `pending_migration_count` and `schema_summary` to the Setup Ready page, reserves `migration_workspace` on the data volume, and continues refusing downgrades, unknown newer migrations, incompatible previous releases, `Repair` across pending migrations, missing backup key, insufficient storage and interrupted critical journals (`stopping`, `migrating`, `switched`, `starting`, `verifying`, `manual_recovery_required`).
  - Supported schema-changing upgrades execute: `stopping` -> quiesced pre-migration backup (`quiesced: true`) & `--backup-verify` -> `migrating` (`--migrate-database` + `Grant-ALAccess`) -> `switched` -> `starting` -> `verifying` (`Wait-ALReady` + post-upgrade `--schema-info`) -> `complete`.
  - On failure during migration, activation, startup or verification (or interrupted `Rollback` recovery), `Invoke-ALRollbackCore` restores BOTH the verified quiesced pre-migration database (`--restore-local` + `Grant-ALAccess` + previous-binary compatibility check) and previous binaries, and restores the prior service state. If rollback cannot be proven safe (non-quiesced or missing/tampered backup), automatic rollback fails closed to `manual_recovery_required` (exit 4) with `RECOVERY-REQUIRED.txt`.
- **Validation (Level 1–2):** `backend/scripts/check-powershell.ps1`: **73 scripts, 0 errors**. Backend xUnit (`MaintenanceCommandsTests`, `PersistenceTests`, `ApplicationBackupTests`): **30 passed, 0 failed**. Pester 5 (`Schema-MigrationUpgrade` 11/11 + 10 affected suites `AuthLens.Deploy`, `AuthLens.Installer`, `Server-Setup`, `Installer-Preflight`, `Installer-FailureRecovery`, `Deployment-Recovery`, `Deployment-DryRun`, `Packaged-Runtime`, `InnoIsolation`, `InnoMetadata`): **179 passed, 0 failed, 1 skipped** (edition-specific skip).

## Reports Workspace Upgrade Resilience & Regression Fix (RPT-02)

Implemented and verified with Level 1–2 backend xUnit, frontend unit and Playwright regression tests on this host (not yet in a built RC; native Windows upgrade acceptance and FULL regression pending explicit authorization):

- **Confirmed root cause (installed Server `ee31f7e` -> `9684a00`):** Read-only inspection of `C:\ProgramData\AuthLens` confirmed the installed Server (`9684a00`) migrated `20261129110000_ReportTemplates` cleanly, preserved `features: { sod: true, user_role_mapping: true, employee_directory: true }` and active datasets, and embeds/serves the new RPT-01 frontend (`index-m9hEmidq.js` -> `ReportsWorkspace-o7_X0_b3.js`). However, because `Accounts`-mode sessions persist across an in-place Server upgrade and AuthLens lacked frontend/backend build-version mismatch detection (and served `index.html` with `Cache-Control: no-cache` instead of `no-store`), an already-open or cached pre-RPT-01 browser tab (`ee31f7e`: `index-Kovz-dN3.js` / `ReportsWorkspace-CyBBx4BZ.js`) kept polling `/api/configuration`, observed the new `instance_id` / `X-Data-Revision`, and silently re-fetched `/api/reports/availability` from the upgraded `9684a00` backend. Because `ee31f7e`'s `REPORTS_NAVIGATION` omitted `'templates'`, its `<ContextBar />` rendered unconditionally on `view === 'sod'`, and its `<ReportCard>` returned `null` for all 7 renamed RPT-01 report IDs, the mismatched tab produced the exact 5 observed symptoms (no tiles on Review/Access/SoD Reports, context selector visible only on SoD Reports, Saved Templates tab missing, Evidence tab visible). Additionally, `useReportAvailability()` previously swallowed API errors and collapsed them into a generic empty state.
- **Backend hardening (`UiAssets.cs`, `AuthLensHost.cs`, `V1Compatibility.cs`, `V1Reports.cs`):** Served HTML entry documents (`/`, `/index.html`, `/login.html`) and `/product-version.json` with `Cache-Control: no-store, no-cache, must-revalidate` and `Pragma: no-cache`; added `UiBuildInfo` (`X-AuthLens-UI-Asset` header on every `/api/*` response and `ui_asset` in `/product-version.json`); added `catalog_version: 2`, `can_export`, `features` and `data` diagnostics to `GET /api/reports/availability`; prevented protected report metadata exposure when `!can_export` (`reports: []`); registered the RPT-01/RPT-02 routes in `V1Compatibility.Migrated`.
- **Frontend hardening (`uiVersion.ts`, `useUiVersionMismatch.ts`, `client.ts`, `AppLayout.tsx`, `reports.ts`, `App.tsx`, `ReportsWorkspace.tsx`):** Observed `X-AuthLens-UI-Asset` on every API response to surface an immediate non-destructive **Application update available** alert banner (`Reload application`, never auto-reloading unsaved drafts); validated `/api/reports/availability` schema and `catalog_version`; distinguished all 6 workspace states (loading, loaded 7-report catalog, UI/catalog incompatibility with Reload + Retry, API failure with Retry, unauthorized user without metadata exposure, and disabled features / missing data), plus explicit error + Retry states in `Evidence` and `Saved Templates`.
- **Validation (Level 1–2):** Backend xUnit (`ReportsWorkspaceTests`, `ReportsTests`, `VersioningTests`, `V1CompatibilityTests`): **31 passed, 0 failed** (including upgraded pre-RPT-01 database in `AuthenticationMode.Accounts` across `administrator`, `reviewer` and `viewer`, `no-store` / `X-AuthLens-UI-Asset` headers, and feature/data availability matrix). Frontend `check:types`, `eslint`, `test:unit` (**57 passed**, including `ui-version.test.ts`), `npm run build`: **passed**. Playwright against production build on isolated `.NET` host (`reports-workspace-rpt02`, `reports-workspace-rpt01`, `reports`, `dotnet-host`): **14 passed, 0 failed**, plus visual screenshot verification of all 5 tabs, upgrade mismatch alert and API error recovery.

## CI Validation Workflow Modernization (CI-01)

**Status: Implemented (provisionally accepted in source at commit `b91d375`); pending runtime validation — NOT verified acceptance.**

Implemented in source on `experiment/dotnet-backend` at checkpoint commit `b91d375` (preserved unchanged as an independent checkpoint). Only lightweight static and AST syntax checks ran during implementation (`check-workflows.py`, `test_infrastructure.py`, `check-docs.py`, `check-secrets.py`, `check-structure.py`, `backend/scripts/check-powershell.ps1`, pure-ASCII check, `git diff --check`). Local `.NET` and PowerShell/Pester runtime validation remain pending operator execution per the Build and Test Execution Policy; no CI dispatch, release build, deployment or merge to `main` was performed.

- **Ubuntu `.NET` fixes (`ServerSourceBrowserTests.cs`):** Used platform hidden-file convention (`.hidden.csv` on POSIX, `FileAttributes.Hidden` on Windows, since `File.SetAttributes(Hidden)` is a no-op on Linux) and asserted fail-closed `InvalidPath` on Linux vs `Authorization` on Windows for unapproved Windows UNC syntax (`\\192.0.2.10\share\exports`), preserving zero filesystem/network contact.
- **Windows PowerShell 7 (`pwsh`) & cross-edition Pester fixes:**
  - Replaced hard-coded `Join-Path $PSHOME 'powershell.exe'` with `Get-TestPowerShellExecutable` in `Packaged-Runtime.Tests.ps1`, `Recovery-Tooling.Tests.ps1`, and `Build-Workflow.Tests.ps1`, added `Get-AuthLensPowerShellExecutable` in `Service-Manager.ps1`, and guarded `-ExecutionPolicy Bypass` on non-Windows in `AuthLens.Deploy.psm1` (`Test-ALPublishedRelease`).
  - Replaced removed .NET Core ACL methods (`DirectoryInfo.GetAccessControl`/`SetAccessControl`, `[IO.Directory]::SetAccessControl`) with `[IO.FileSystemAclExtensions]` on PowerShell Core in `Service-Manager.Workflow.Tests.ps1` and `Server-SourceAuthority.Tests.ps1`.
  - Fixed obsolete .NET 9 APIs: `Initialize-ALPinnedHttp` (`AuthLens.Deploy.psm1`) avoids `new X509Certificate2(X509Certificate)` (`SYSLIB0057`) and passes `-IgnoreWarnings` on PowerShell Core for `WebRequest.Create` (`SYSLIB0014`), and `Server-Tls.Tests.ps1` uses `[RSACertificateExtensions]::GetRSAPublicKey($certificate).KeySize` instead of obsolete `PublicKey.Key`.
  - Normalized PowerShell 7 `ConvertFrom-Json` ISO-8601 `[DateTime]` auto-conversion in `Build-Workflow.ps1` (`Assert-AuthLensBuildIdentity`), `AuthLens.Installer.ps1` (`Assert-ALInstallerUpgradeIdentity`), `Build-Workflow.Tests.ps1`, and `Recovery-AuditRegistration.Tests.ps1`.
  - Fixed cross-platform path separators in `ReleaseFixture.ps1` and `Acceptance-Harness.Tests.ps1`.
- **CI vs Native Windows Acceptance separation (`.github/workflows/validate.yml`, `scripts/check-workflows.py`, `scripts/tests/test_infrastructure.py`, `docs/development/CI.md`):**
  - Tagged native Windows acceptance suites (`InnoIsolation`, `InnoMetadata`, `AuthLens.Admin.System`, `AuthLens.Acl.Native`, `AuthLens.Acl.Performance`, `AuthLens.Junction`, and the opt-in release-binary `Describe` block of `AuthLens.Installer.Tests.ps1`) with `-Tag 'NativeAcceptance'`.
  - Updated `validate.yml` (preserving `push: branches: [main]`, `permissions: contents: read`, pinned action SHAs and bounded timeouts) to run portable Pester tests + SSH tests on `ubuntu-latest`, Windows CI-compatible Pester tests with `-ExcludeTag 'NativeAcceptance'` on `windows-latest`, and upload `.trx` + `pester-results.xml` failure diagnostics.
  - Hardened `scripts/check-workflows.py` and `test_infrastructure.py` to enforce `NativeAcceptance` exclusion and forbid installer/deployment invocations in CI.
- **Pending mandatory pre-release validation (runtime — not yet executed):**
  - **Source authorization (`.NET`):** `ServerSourceBrowserTests` passed on Windows during targeted backend validation; Linux/Ubuntu validation remains pending CI on authorized merge to `main`.
  - **PowerShell 7 (`pwsh`) Windows CI-compatible suite (single-quoted child script block — no parent variable expansion):** `pwsh -NoProfile -Command '& { $c = New-PesterConfiguration; $c.Run.Path = ''backend/scripts/tests''; $c.Run.Exit = $true; $c.Filter.ExcludeTag = @(''NativeAcceptance''); Invoke-Pester -Configuration $c }'`.
  - **Windows PowerShell 5.1 parity & focused TLS, deployment, installer, recovery and source-authority behavior:** run `Invoke-Pester` under Windows PowerShell 5.1 (`powershell -NoProfile -ExecutionPolicy Bypass -Command '& { ... }'`) with `ExcludeTag = @('NativeAcceptance')` across `TestHelpers`, `verify-release`, `Acceptance-Harness`, `Build-Workflow`, `Packaged-Runtime`, `Recovery-Tooling`, `Recovery-AuditRegistration`, `Service-Manager.Workflow`, `Server-SourceAuthority`, `Server-Tls`, `AuthLens.Deploy`, and `AuthLens.Installer`.
  - **Local Native Windows acceptance verification (retained in local Windows acceptance workflow):** `Invoke-Pester` with `Tag = @('NativeAcceptance')` (or full `Invoke-Pester .\backend\scripts\tests -Output Detailed`) on the Windows build/acceptance host.
  - **Missing Python lint check:** `python -m ruff check scripts/check-workflows.py scripts/tests/test_infrastructure.py` (not executed locally because `ruff` is not installed in the local Python 3.13 environment; must be run in an environment with `scripts/requirements-checks.txt` or on CI after authorized merge to `main`).

## Application-wide UI/UX Consistency & Refinement (UI-01..02, RPT-01..04, USR-01..02, SOD-01..03, DSH-01..03, SET-01..07)

**Status: Implemented and provisionally accepted at commit `b665816` (plus targeted pre-RC CSS/spec/security follow-up); automated targeted tests verified on this host (reconciled below); pending operator runtime validation (remaining browser specs, Pester, Ruff), native Windows Server acceptance, FULL regression and authorized release build.**

Implemented in logically grouped commits (`8d63ddb`..`b665816`) on `experiment/dotnet-backend` on top of preserved CI-01 checkpoint `b91d375`:

- **Shared Foundations (`UI-01`, `UI-02`):** Protected `.ui-button` intrinsic content width and wrapping (`.ui-actions`, fixed `.ui-button-icon` sizing, `.ui-button-group` sizing) while keeping existing filter sidebar buttons (`Clear`, `Expand all`, `Collapse all`, `Saved filters`) untouched (pre-RC audit caught and fixed `min-width: var(--control-compact)` on `.filter-sidebar-actions .ui-button-icon` so the sidebar close icon remains exact `32×32 px`); standardized `.dashboard-card` / `.settings-card` bordered surfaces, 3-column container-responsive `DashboardGrid`, aligned multi-line `Checkbox` wrapping, and container-responsive `BarChart` `layout="detailed"` rows preventing label/bar overlap at all widths. Updated `ComponentLibrary` and `docs/architecture/COMPONENTS.md`.
- **Reports Workspace & Templates (`RPT-01`..`RPT-04`):** Consolidated Reports navigation to 3 tabs (`Reports`, `Evidence`, `Saved Templates`; legacy `#/reports/review`, `#/reports/access`, `#/reports/sod` normalize to `#/reports`); grouped all 7 reports under `Review Reports`, `Access Reports`, `SoD Reports` as compact fully-clickable tiles; redesigned `ReportConfigDialog` (compact format selector, CSV-only delimiter, canonical 3-col primary filters, dedicated full-width collapsible `Exact usernames` with unapplied-draft export guard, human-readable export column labels, grouped Formal Access Review options); laid out `Saved Templates` 50/50 side-by-side on desktop.
- **Users Workspace (`USR-01`, `USR-02`):** Compacted User Details (`Functional Groups` reusing wrapping `.fg-chip` pills; compact `Role review` summary with `SegmentedProgress`, side-by-side in `.profile-summary-row`); extended `GET /api/functional-groups/options` with authoritative cascading faceted counts (`groups`, `functional_groups`, `managers`, `matching_users`; 422 on >50 items) and wired Compare Users selection filters to cascade without silently clearing selections or mutating User A / User B.
- **SoD Workspace & Dashboards (`SOD-01`..`SOD-03`, `DSH-01`..`DSH-03`):** Placed full-width `Conflicts by SAP user group` heatmap directly under Review Context across all 4 SoD views (`Overview`, `Risk Matrix`, `Activity Matrix`, `Access Explorer`), displaying mode-specific summary columns (`Users` + `Risks` in Risks mode; `Users` + `Activities` in Activities mode) and `Totals` footer row in UI and CSV/XLSX exports while preserving backend deduplication; resolved Risk Exposure bar/label overlap (`layout="detailed"`, percentage-accurate scaling); defaulted filter sidebars closed across all 3 dashboards (`Dashboard`, `SoD Overview`, `Reviews Overview`) and aligned all 3 dashboards to consistent 3-column bordered cards.
- **Settings & Approved Folders Administration (`SET-01`..`SET-07`):** Structured Data Sources into 4 cards (`Source configuration`, `Update behavior`, `Source status`, `Source actions` with destructive `Clear source data`); fixed `HostFilePicker` multi-line approval alignment and permission-aware non-approved folder messaging; migrated `BackupHistory` and `DataRetention` policy/history tables to shared `<DataTable>`; replaced `Diagnostics` source-card columns with equal-height `.diagnostic-source-grid` and shared `<Button>`; refined `Features` cards with explicit `Derived capability` badge for `SAP Identity Enrichment`; enriched `GET /api/server/sources/roots` with `host` and `dependencies` (lexical read-only mapping of configured sources) and added discoverable **Settings → Data Sources → Approved Folders** administration (`ApprovedFoldersAdmin`) for Server administrators without relaxing any security control.
- **Reconciled automated validation (Level 1–2 targeted):**
  - **UI/UX initial 9 Playwright specs (`41` unique tests — NOT 43; exact per-spec breakdown `4+5+4+3+2+13+5+3+2 = 41`):**
    - Single clean passes after final `b665816` frontend build: `reports-workspace-rpt01` (**5/5**), `sod-heatmap-population` (**2/2**).
    - Consolidated incremental passes (failed selector fixed & targeted test rerun — not one uninterrupted run): `ui-ux-refinement` (**4/4**: 3/4 + 1/1), `unified-dashboards` (**13/13**: 12/13 + 1/1).
    - Passed in earlier `b665816` batch prior to final label/ARIA tweaks (not rerun solely for reporting): `reports-workspace-rpt02` (**4/4**), `reports` (**3/3**), `sod-reports` (**2/2**), `sod-shared-heatmap` (**5/5**), `sod-overview-heatmap` (**3/3**).
  - **Pre-RC updated & added Playwright specs (verified after filter CSS + Approved Folders + SEC-01 build):** `navigation-r3` (**19/19** single clean run), `reviews-workspace` (**5/5** consolidated incremental: 4/5 + 1/1 after updating stale `Current evidence` subtitle assertion), `server-source-configuration` (**4/4** consolidated incremental: 3/4 + 1/1 for new Approved Folders admin UI security test).
  - **Remaining untouched browser specs pending operator validation:** `navigation-a11y`, `navigation-routes`, `sod-layout`, `ui-polish-actions`.
  - **Backend `.NET` targeted validation:** UI/UX batch (`FunctionalGroupTests`, `DashboardAndSavedFiltersTests`, `ReportsWorkspaceTests`, `ServerSourcePolicyTests`, `ServerSourceBrowserTests`: **46/46** consolidated incremental: 45/46 + 1/1); pre-RC Approved Folders DELETE 403 check + SEC-01 (`AccountsTests`, `ConfigurationTests`, `ServerSourcePolicyTests`: **73/73** consolidated incremental: 72/73 + 1/1).

## Configurable Session Inactivity Timeout (SEC-01)

**Status: Implemented and verified with Level 1–2 targeted backend, unit and Playwright tests on this host; pending operator pre-RC validation, native Windows Server manual acceptance, FULL regression and authorized release build.**

- **Backend enforcement & compatibility (`AccountStore.cs`, `V1Settings.cs`, `V1DataSources.cs`, `V1Configuration.cs`, `V1Compatibility.cs`, `AuthLensHost.cs`):**
  - Added administrator-configurable `session_inactivity: { enabled, timeout_minutes }` supporting `5`, `15`, `30` (default), `60`, `120`, `240`, `480`, and `1440` minutes (unsupported durations rejected with `422`), persisted in `SettingsDocument` via existing `POST /api/configuration` (**Apply settings**) and synchronized live into `security/accounts.sqlite3` (`policy.idle` + `meta['policy:idle_enabled']`, preserving `PRAGMA user_version=1` with zero DB schema migration).
  - Enforced live per request without service restart: tightening/loosening/disabling applies immediately to existing authenticated sessions; genuine user activity renews inactivity while passive/background reads (`X-AuthLens-Activity: passive`) never extend an inactive session.
  - Disabling inactivity timeout suppresses only inactivity expiry (`idle_enabled: false`, `idle_expires_at: null`, `reason: "absolute"`) and never weakens explicit logout, administrative session revocation, account disablement enforcement, authentication/authorization/CSRF checks, or the independent absolute session lifetime (default 12 hours).
  - Restricted updates to administrators (`403 Forbidden` for `reviewer`/`viewer`), recorded `policy.session_inactivity_update` (`before`/`after` `{ idle_enabled, idle, absolute }`) in security audit, preserved v1 configuration export/import compatibility (`Export_equals_python_v1_redacted_and_private` unchanged; custom non-default settings round-trip in private exports; legacy packages without `session_inactivity` preserve existing policy; reset restores enabled / 30 min), and synced on startup.
- **Frontend Settings UI & session timer (`UserManagement.tsx`, `SettingsView.tsx`, `SessionTimeout.tsx`, `sessionTiming.ts`, `configuration.ts`):**
  - Added **Session Management** under **Settings → Security & Governance → User Management** (administrator-only) reusing the standard Settings `Apply settings` / `Cancel` workflow, `Toggle`, `Select`, and `Notification` components.
  - Disables the duration selector when toggled off while retaining the previously selected duration, displays a concise security warning when disabled, and broadcasts `policy-updated` on `BroadcastChannel` (`SESSION_CHANNEL`) so open tabs refresh `/api/auth/session` immediately.
  - Updated `sessionCountdown` so disabled inactivity timeout suppresses idle warnings while honoring the independent absolute session lifetime warning.
- **Validation (Level 1–2 targeted):**
  - Backend `.NET` (`AccountsTests`, `ConfigurationTests`, `ServerSourcePolicyTests`): **73/73 unique tests passed** (consolidated incremental: 72/73 + 1/1 after fixing test's own idle admin session).
  - Frontend static & unit: `check:types` (0 errors), targeted `eslint` (0 errors), `test:unit` (**58/58**, including new disabled-inactivity `session-timing.test.ts` test), production `npm run build` (**passed**).
  - Playwright browser tests: `session-inactivity-settings.spec.ts` (**2/2** single clean run), `session-timeout.spec.ts` (**4/4** single clean run).
  - Documentation updated: [SERVER_NETWORK_ACCESS.md](../deployment/SERVER_NETWORK_ACCESS.md#3-local-accounts-and-sessions), `WORK_PACKAGES.md`, `ACCEPTANCE_TRACKER.md`.

## Release Candidate Acceptance Fixes (`RC-BUG-01`..`RC-BUG-10`) & UI/UX Bug Fixes (`UIUX-BUG-01`..`UIUX-BUG-03`)

**Status: Implemented on `experiment/dotnet-backend` after baseline commit `ccf4aed` (build `2026-12-01_0321-ccf4aed`); Level 1–2 targeted backend, frontend unit, static, Playwright browser (58/58 across 10 specs) and before/after visual inspection verified on this host; pending native Windows Desktop/WebView2 & Server acceptance, CI-01 Pester/Ruff checks, FULL regression and authorized release build.**

### Release Candidate Acceptance Fixes (`RC-BUG-01`..`RC-BUG-10`)

- **RC-BUG-01 (Global Connection Status Banner):** Centered `.session-notice` at 100% of the main content container width (`max-w-screen-2xl mx-auto px-4 sm:px-6`, removing the `680px` cap), rendered inside `.app-scroll-region` on normal routes (pixel-exact alignment with `<main>` including scrollbar gutter) and above Settings when open, with right-aligned `Retry connection`, preserved `Technical details`, and verified light/dark contrast (`AppLayout.tsx`, `components.css`).
- **RC-BUG-02 (User Details Separate Functional Tiles):** Kept the primary User Details card focused on Identity/Directory match, `SAP Identity`, `Account Status`, and `Organization`, and moved `Role review` (`UserReviewProgress`) and `Functional Groups` (`FunctionalGroupPanel`) below into independent sibling `.user-profile-tiles` cards (50/50 desktop split, full-width fallback when one tile renders, vertical stack `<= 900px`) (`UserProfile.tsx`, `components.css`).
- **RC-BUG-03 (SoD Overview Refinement):** Preserved the 3-column desktop card structure while upgrading `Risk Exposure` (`BarChart layout="detailed"` two-row layout with full untruncated risk description + dedicated bar row below), adding a compact `SegmentedProgress` coverage bar and footnote to `Reviews`, tightening `Remediation` rows/footnotes, eliminating character-by-character wrapping on long period names in `Review period and approval`, and structuring `Evidence freshness and coverage` into 3 clear sections (`Evidence timestamps`, `Changes since previous refresh`, `Catalogue coverage`) (`SodOverview.tsx`, `Charts.tsx`, `components.css`).
- **RC-BUG-04 (Consistent Dashboard Drilldown Indicators & Card Headers):** Reserved a fixed `1rem` trailing slot (`.info-row-arrow-slot` / `.chart-arrow-slot`) so numeric values align vertically across mixed actionable and non-actionable rows without fake arrows, kept valid zero-value drilldowns clickable, and made `.ui-section-header` / `.dashboard-section-meta` wrap cleanly so titles and actions (including Reviews Overview `Account reviews`) never compress (`InfoList.tsx`, `Charts.tsx`, `DashboardPrimitives.tsx`, `components.css`).
- **RC-BUG-05 (Reports Larger Discovery Tiles):** Upgraded `.report-tile` to a spacious vertical card (`min-height: 9.5rem`, 22 px top icon + right chevron, full untruncated description removing `-webkit-line-clamp: 2`, 3-col desktop / 2-col tablet / 1-col mobile grid) without format/count badge clutter (`ReportsWorkspace.tsx`, `components.css`).
- **RC-BUG-06 (Data Sources Browse Host Alignment):** Added optional `action?: ReactNode` (`.input-action-row`) to shared `FormField` so `Browse host…` (`ServerFileSource.tsx`) and `Browse` (`ImportControls.tsx`) align vertically on the exact `var(--control-height)` input row with helper text underneath (`Controls.tsx`, `ServerFileSource.tsx`, `ImportControls.tsx`, `components.css`).
- **RC-BUG-07 (Source Health 2×2 Layout & Status Row):** Adopted a balanced 2×2 desktop `.diagnostic-source-grid` (`align-items: start`, documented exception to the 3-col standard) with full-width single-line source titles and a dedicated status row below displaying `Enabled` + `Loaded` (or disabled/missing/error) together (`Diagnostics.tsx`, `SourceStatus.tsx`, `components.css`).
- **RC-BUG-08 (Settings Users & Security Refactor):** Renamed `User Management` to `Users & Security` with legacy bookmark/target compatibility (`#/settings/user-management`, `#/settings/users-security`, `#/settings/users`), organized into 3 shared `ContentTabs` (`Users`, `Session Management`, `Security Audit`), added human-readable audit operation labels (`lib/auditOperations.ts`: `describeAuditOperation` with safe fallback + preserved monospace `Operation ID`), standardized locale-aware 24-hour `dd.MM.yyyy HH:mm` timestamps (`formatAccountTime` via `formatTimestamp`), added unsaved-changes awareness across tabs while keeping `Apply settings` visible when dirty, and removed duplicate `Settings saved successfully.` notices (`UserManagement.tsx`, `SettingsView.tsx`, `Authentication.tsx`, `useViewHistory.tsx`, `AppLayout.tsx`).
- **RC-BUG-09 (Apply Settings Keeps Settings Open):** Removed `onClose()` from `Apply settings` in `SettingsView.tsx`, split open-focus management from revision hydration so Settings stays on the exact section, tab and scroll position after saving, clears dirty state, disables `Apply settings`, shows one `<Notification variant="success">`, preserves edits on error, and retains explicit `Cancel` / `Back to AuthLens` exit with unsaved-change protection.
- **RC-BUG-10 (Application Startup Default to Dashboard):** Added authoritative `has_usable_data` on `GET /api/configuration` (`V1Compatibility.cs`) computed from active snapshots and enabled features (covering single-source setups, disabled optional sources, and retained snapshots during transient source errors); `SettingsView` auto-opens onboarding only when `!open && !hasExplicitInitialRoute() && (!hasUsableData || invalidNotice)` (`V1Compatibility.cs`, `configuration.ts`, `SettingsView.tsx`, `useViewHistory.tsx`).

### UI/UX Bug Fixes (`UIUX-BUG-01`..`UIUX-BUG-03`)

- **UIUX-BUG-01 (Password Visibility Toggle):** Refactored `.ui-password` into a flex composite container so `<input>` and `<button>` are physically disjoint siblings (eliminating pointer-event interception by `<input>`), suppressed Edge/WebView2 native `::-ms-reveal` and `::-ms-clear`, set explicit `type="button"` and `onMouseDown={e => e.preventDefault()}`, and set `transform: none` on `:active` to eliminate vertical jumping/flickering (`Controls.tsx`, `components.css`).
- **UIUX-BUG-02 (Company Logo Navigation):** Converted the header brand/company logo into an accessible anchor link targeting `#/dashboard` (`aria-label="Go to Dashboard"`, `className="app-brand app-brand-link"`) wired to client-side `go('dashboard')` navigation (respecting unsaved Settings guards, clearing transient page filters, working with custom or default logos, zero full-page reload) (`AppLayout.tsx`, `App.tsx`, `index.css`).
- **UIUX-BUG-03 (Scrollbar Usability & Layout):** Upgraded `--scrollbar-size` to `11px` (`--scrollbar-radius: 6px`) with high-contrast light/dark track/thumb/hover tokens; restructured `.app-shell` (`height: 100dvh; overflow: hidden`) with stationary `.app-header` and dedicated `.app-scroll-region` (`data-app-scroll-container="true"`, `overflow-y: auto; scrollbar-gutter: stable`) starting directly below the header; integrated `TableRegion` (`data-app-shell-scroll`) so TBL-02 sticky table heads + top scrollbars stick cleanly at `top: 0`, and added `lib/appScroll.ts` for scroll save/restore (`tokens.css`, `index.css`, `components.css`, `AppLayout.tsx`, `TableRegion.tsx`, `appScroll.ts`, `App.tsx`, `UserAccess.tsx`).

### Targeted Validation Executed (Level 1–2, on this host)

- **Backend `.NET`:** `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); targeted xUnit (`V1CompatibilityTests`, `ConfigurationTests`, `AccountsTests`): **76/76 unique tests passed** (consolidated: 75/76 initial run + 11/11 `V1CompatibilityTests` clean pass after fixing Employee Directory test CSV header format).
- **Frontend static & unit:** `npm run check:types` (0 errors), targeted `npx eslint` on all modified files (0 errors), `npm run test:unit` (**60/60** including new `audit-operations.test.ts`), `npm run build` (**passed**).
- **Playwright targeted browser validation (58/58 passed across 10 specs):**
  - `rc-acceptance-fixes.spec.ts` (**7/7** single clean run — covers all 13 bugs + light/dark at 375, 800, 1280, 1600, 1920 px).
  - `account-deletion.spec.ts` (**3/3**), `session-inactivity-settings.spec.ts` (**2/2**), `settings-navigation.spec.ts` (**6/6**), `settings-refinement.spec.ts` (**6/6**), `session-recovery.spec.ts` (**8/8**), `user-profile-layout.spec.ts` (**3/3**), `table-top-scrollbar.spec.ts` (**13/13**), `global-navigation.spec.ts` (**5/5**), `reports-workspace-rpt01.spec.ts` (**5/5**).
- **Before/after visual evidence:** Captured and visually inspected baseline (`ccf4aed`) vs after screenshots across dark and light modes; no remaining layout, truncation, overlap, alignment, or double-icon defects observed in Chromium headless. Native Edge/WebView2 password reveal suppression, native Windows Desktop/Server acceptance, CI-01 Pester/Ruff checks, FULL regression, and RC build remain pending operator execution.

## Release Candidate Acceptance Fixes – Round 2 (`RC-BUG-11`..`RC-BUG-13`)

**Status: Implemented on `experiment/dotnet-backend` after baseline commit `6750dcf`; Level 1–2 targeted backend xUnit (39/39), frontend static/unit (60/60), Playwright browser (79/85 across 9 specs, with all Round 2 and Round 1 assertions passing; 6 pre-existing heading assertions in `refinement-round2.spec.ts` predating Round 2 documented below), and visual screenshot inspection verified on this host; pending native Windows Desktop/Server manual acceptance, CI-01 Pester/Ruff checks, FULL regression, and authorized release build. Release status remains NOT APPROVED.**

- **RC-BUG-11 (Restrict Data Sources & Configuration to Administrators):**
  - Added `/api/data-sources`, `/api/refresh-schedule`, and `/api/employees/status` to `V1Auth.AdminRead` (`403 Forbidden` for `viewer`/`reviewer`, `401 Unauthorized` anonymous).
  - Split `GET /api/presentation` from `GET /api/configuration` (`V1Compatibility.PresentationResponse`) so authenticated non-administrators receive only safe branding/theme/feature flags and authoritative `has_usable_data` for Dashboard-default startup without exposing CSV/UNC paths, import profiles, source modes, lifecycle history, refresh schedules, or administrative policies.
  - Updated `GET /api/dashboard` (`V1Dashboard.cs`) for non-administrators to omit `sources`, `last_successful_refresh`, `coverage_total`, the `employees` metric, and admin-only `"Feature Settings"` wording.
  - Updated Dashboard (`Dashboard.tsx`, `SourceStatus.tsx`), `AppLayout.tsx`, `useViewHistory.tsx`, `EmployeeEnrichment.tsx`, and `MappingAvailability.tsx` so non-administrators never call `/api/diagnostics` or `/api/configuration`, never see `Data Sources & Configuration`, `Open settings`, `Review data source`, or `RefreshBanner`, have zero empty layout gaps on desktop or mobile, and are gracefully blocked with an administrator-required warning when navigating directly to `#/settings*` hash routes.
- **RC-BUG-12 (Extended Role & Assignment Filtering):**
  - Added `AssignmentDateFilter` in `AuthLens.Domain/Roles/SapDates.cs` as the single source of truth for SAP inclusive end-date validity (`valid_to == today` active/upcoming, `< today` expired, `00000000`/null missing, `9999-12-31` open-ended SAP max; `IncludesExpired(today)` handles both `expired` preset and custom ranges overlapping dates before `today`).
  - Extended `UserLookup` (`UserLookupQuery.RoleScope`, `UserLookupQuery.Dates`), `V1ReleaseRoles.Dates`, and `V1Access` (`/api/access/users`, `/api/access/users-selection`, `/api/access/exports/users`, `/api/access/users/{username}`) with server-side `valid_to_preset` (`all`, `expired`, `expiring_7`, `expiring_30`, `expiring_90`, `custom`, 422 on invalid) and `role_category` / `scope` (`business`, `release`, `other`, 422 on invalid), keeping `All roles` default semantics (`business` + `release`) consistent with existing contracts while exposing `Other Roles` explicitly.
  - Added `Valid to` presets + `inline` mode to `AssignmentDateFilters.tsx`, added `Role category` + inline `Valid to` filter + removable `FilterChip`s + `SavedFilters` serialization to User Directory (`UserAccess.tsx`), and integrated `Other Roles` as the 4th tab in User Details (`User role sections`) with CSV export support (`accessExport.ts`).
- **RC-BUG-13 (Automatic Filter Application):**
  - Removed manual `Apply filters` buttons from `DashboardFilters.tsx` (enabling debounced `autoApply` on Dashboard `ExactUsernameFilter`) and removed `Apply date filters` / `Cancel date changes` from `AssignmentDateFilters.tsx` while preserving explicit confirmation actions (`Apply settings`, Save, review decisions, bulk operations, and `ExactUsernameFilter`'s default explicit button in SoD / `ReportConfigDialog`).
  - Wired TanStack Query `AbortSignal` through `apiRequest` (`client.ts`) and `accessQuery` (`access.ts`) so superseded filter requests are cancelled cleanly without triggering `"Connection lost"` session notices, and added `placeholderData: keepPreviousData` in `Dashboard.tsx` and `UserAccess.tsx` so filter sidebars stay open with preserved focus/scroll and stale responses never overwrite newer selections.
- **Targeted Validation Executed (Level 1–2, on this host):**
  - **Backend `.NET`:** `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); targeted xUnit (`AccountReviewTests`, `AccessTests`, `V1CompatibilityTests`, `DashboardAndSavedFiltersTests`, `ReleaseRolesTests`): **39/39 passed** (plus isolated 6/6 re-run of `AccountReviewTests` after adding the non-admin `"Feature Settings"` exclusion check).
  - **Frontend static & unit:** `npm run check:types` (0 errors), targeted `npx eslint` on all 23 modified/added frontend files (0 errors), `npm run test:unit` (**60/60**), `npm run build` (**passed**).
  - **Playwright targeted browser validation:**
    - `rc-round2-fixes.spec.ts`: **3/3** single clean run (covers `RC-BUG-11`, `RC-BUG-12`, `RC-BUG-13` including out-of-order delayed `/api/dashboard` response race check, and light/dark 375/800/1280 px overflow checks).
    - `rc-acceptance-fixes.spec.ts`: **7/7** single clean run (confirms all Round 1 `RC-BUG-01..10` and `UIUX-BUG-01..03` fixes preserved).
    - `dashboard-filters.spec.ts`: **6/6** single clean run (updated for automatic filters and KPI tile selector).
    - `filter-consistency.spec.ts` (**2/2**), `consolidated-role-ui.spec.ts` (**7/7**), `design-system.spec.ts` (**20/20**), `investigation-filter-refinement.spec.ts` (**11/11**), targeted calendar specs in `account-review-refinement.spec.ts` + `employee-directory.spec.ts` (**2/2**).
    - `refinement-round2.spec.ts`: **21/27** passed (all date-control and popover positioning tests passed; 6 pre-existing tests fail on obsolete Dashboard card names `'Access & Risk'`/`'Review Progress'` renamed prior to Round 2 — tracked as a separate pre-existing test cleanup item, not a Round 2 regression).
  - **Visual verification:** Captured and visually inspected light/dark screenshots (`1440px` and `375px`) for non-admin Dashboard (zero `Data Sources & Configuration`, zero layout gap), Dashboard automatic filter sidebar, User Directory extended filters, and User Details 4-tab role categories + `Valid to` popover.

## RC Stabilization & Validation Cleanup (`STAB-01`..`STAB-06`)

**Status: Completed on `experiment/dotnet-backend` after baseline commit `6d28ae4`; all targeted `.NET` xUnit, frontend unit/static, Playwright browser (`STAB-01` + `STAB-02` + `STAB-03` + `STAB-05` + RC Round 1/2 regression), and Windows PowerShell 5.1 CI-compatible Pester (`617 passed / 0 failed`) validations passed on this host. Host environment limitations (`pwsh` PowerShell 7 and Python `ruff` not installed locally) remain explicitly tracked; FULL regression, canonical RC build (`build.ps1`), native Windows Server/Desktop acceptance, and merge to `main` remain separate authorized gates. Release status remains NOT APPROVED.**

- **STAB-01 (`refinement-round2.spec.ts` resolution — 27/27 single clean pass):** Investigated all 6 previously failing tests (`tasks 22–26` and 5 `round 2 visual` light/dark viewport checks at `375`, `800`, `1280`, `1600 px`). Confirmed all 6 were obsolete pre-`DSH-02` Dashboard selectors/copy (zero product regression): updated `'Review Progress'` -> `'Account Review'`, `'Access & Risk'` -> `'Access Landscape'`, outdated-review banner wording, `DonutChart` `img` role, and row-1 responsive grid pairing (`Access Landscape` + `Directory & Data Health`), preserving every functional, drilldown, modal, and overflow assertion.
- **STAB-02 (Authorization & Information Exposure Audit):**
  - Audited every `api.Map*` route across `backend/src/AuthLens.Api/*.cs` and `GET /api/presentation`.
  - **Product fix (`backend/src/AuthLens.Api/V1Auth.cs`):** Added `"/api/v1/datasets"` and `"/api/v1/jobs"` to `AdminRead` so authenticated non-administrators cannot read dataset metadata or import job diagnostics (`403 Forbidden` for `viewer`/`reviewer`, `401 Unauthorized` anonymous).
  - Verified `GET /api/presentation` strictly whitelists branding/theme/feature flags and `has_usable_data`, returning `notice: null`, `error: null`, `loading: false`, `progress: null`, `analysis: {}`.
  - Expanded `backend/tests/AuthLens.Tests/AccountReviewTests.cs` (`Data_sources_and_configuration_are_restricted_to_administrators_while_presentation_stays_safe`) with synthetic sensitive markers across **17 admin-only endpoints**, **8 ordinary endpoints** (verified zero marker leakage), and **3 personal endpoints** (`POST /api/auth/preferences/theme`, `POST /api/auth/session/continue`, `GET /api/auth/sessions`).
  - Added Playwright `STAB-02` regression test in `frontend/tests/rc-round2-fixes.spec.ts` verifying empty-data non-admin startup stays on Dashboard without Settings loops, `My Profile` (`Profile & sessions`) + header personal theme persistence, Saved Filters availability, clickable company logo returning to Dashboard, and immediate live privilege-loss handling (admin -> viewer closes Settings with administrator-required notice).
- **STAB-03 (Outstanding Targeted Browser Validation & Real Regressions Resolved):**
  - Executed all 7 previously pending targeted browser specs (`navigation-a11y`, `navigation-routes`, `ui-polish-actions`, `ux`, `enterprise`, `access-investigation`, `sod-layout`) — **70 unique tests, 70/70 passed** after resolving 3 genuine frontend product defects uncovered by `ux.spec.ts` and 2 obsolete post-`RC-BUG-09`/`DSH-03` test assertions:
    - **Product fix (`frontend/src/lib/sourceDraft.ts`, `frontend/src/components/Settings/SettingsView.tsx`):** Replaced key-order-sensitive `JSON.stringify` dirty checks with `settingsEqual(a, b)` and cancelled overlapping `['configuration']` queries before `qc.setQueryData` in `accepted()`, fixing a real TanStack Query `structuralSharing` bug where saving a Theme preset left `Unsaved changes` stuck alongside `"Settings saved successfully."`. Added unit test in `frontend/tests/unit/source-draft.test.ts` (**61/61 unit tests**).
    - **Product fix (`frontend/src/components/Settings/SettingsView.tsx`, `frontend/src/components/Layout/AppLayout.tsx`):** Focused `Data Sources` recovery when reloading `#/settings` without an explicit section target during an active CSV error (preserving `RC-BUG-10` Dashboard-default startup) and prevented rendering the hidden main-content error node while Settings is open so `Data Sources` shows a single error alert.
    - **Test updates:** Updated `ux.spec.ts:99` non-retrying `apply.isEnabled()` check, `enterprise.spec.ts:127` for intentional `RC-BUG-09` stay-open-after-Apply behavior (verifying save notice, disabled Apply, then `Back to AuthLens`), and `sod-layout.spec.ts:188` for intentional `DSH-03`/`RC-BUG-03` 3-column `DashboardGrid` (verifying `Remediation` and `Review period and approval` share a balanced two-column row at 800px).
- **STAB-04 (PowerShell Pester & Python Ruff Status):**
  - **Windows PowerShell 5.1 (`5.1.26100.9818`, Pester `5.9.1`) — EXECUTED & PASSED:** Ran full CI-compatible Pester suite (`ExcludeTag = @('NativeAcceptance')`) across all 44 files in `backend/scripts/tests`: **617 Passed, 0 Failed, 9 Skipped, 37 NotRun (`NativeAcceptance`), exit code 0**.
  - **PowerShell 7 (`pwsh`) — ENVIRONMENT-BLOCKED ON THIS HOST:** `pwsh` is not installed locally (not installed silently); exact command retained for CI or a PowerShell 7 workstation.
  - **Python `ruff` — ENVIRONMENT-BLOCKED ON THIS HOST:** `ruff` is not installed in the local Python 3.13 environment (not installed silently); exact command retained for an environment with `scripts/requirements-checks.txt` or CI.
- **STAB-05 (Filtering Consistency & Action Safety During `keepPreviousData`):**
  - **Product fix (`frontend/src/components/Access/UserAccess.tsx`, `frontend/src/components/Dashboard.tsx`):** Guarded User Directory bulk/row selection (`Select all matching`, `Assign group`, `Clear selection`, header/row checkboxes) and `Export CSV` (plus User Details `Export CSV`) against `result.isPlaceholderData` with `aria-busy` and subtle `· Updating…` indicator so users cannot select or export stale rows while a new filter query is in flight; gated User Directory empty-data `"Settings → Data Source & Import"` copy behind `canAdmin`; added `aria-busy` to `.dashboard-workspace`.
  - Added Playwright `STAB-05` regression test in `frontend/tests/rc-round2-fixes.spec.ts` verifying controls disable with `aria-busy="true"` during a held filter request and re-enable once fresh rows load.
- **STAB-06 (Documentation Reconciliation & Static Checks):** Reconciled `WORK_PACKAGES.md`, `ACCEPTANCE_TRACKER.md`, `SERVER_NETWORK_ACCESS.md`, and `COMPONENTS.md`; verified `check-docs.py`, `check-secrets.py`, `check-structure.py`, and `git diff --check`.
- **Newly Executed Stabilization Validation Summary (on this host):**
  - Backend `.NET`: `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); `AccountReviewTests` (**6/6** single clean run); `AccessTests` (**6/6** single clean run).
  - Frontend static & unit: `npm run check:types` (0 errors), targeted `npx eslint` on all modified source files (0 errors), `npm run test:unit` (**61/61** single clean run), `npm run build` (**passed**).
  - Playwright browser tests (newly executed): `refinement-round2.spec.ts` (**27/27** single clean run); `navigation-a11y.spec.ts` (**13/13** single clean run); `navigation-routes.spec.ts` (**4/4** single clean run); `ui-polish-actions.spec.ts` (**11/11** single clean run); `access-investigation.spec.ts` (**11/11** single clean run); `enterprise.spec.ts` (**4/4** consolidated: 3/4 + 1/1 after `RC-BUG-09` test update); `sod-layout.spec.ts` (**16/16** consolidated: 15/16 + 1/1 after `DSH-03` grid update); `ux.spec.ts` (**11/11** consolidated: 10/11 + 1/1 after `AppLayout`/`SettingsView` fix); final regression verification run of fixed STAB-03 tests + `rc-round2-fixes.spec.ts` (**5/5**, incl. `STAB-02` & `STAB-05`) + `rc-acceptance-fixes.spec.ts` (**7/7**) = **15/15** single clean run on final `frontend/dist`.
  - PowerShell 5.1 Pester: **617 passed, 0 failed, 9 skipped, 37 `NativeAcceptance` excluded** (single clean run, exit code 0).

### RC Build Blocker Fix (`AccountsTests` Route Permission Reconciliation — post-`e2673fa`)

- **Confirmed root cause:** Canonical Windows build at `e2673fa` failed 4 of 161 tests in `AccountsTests.Route_permissions_follow_the_v1_session_boundary` (`backend/tests/AuthLens.Tests/AccountsTests.cs:374`) because four pre-`RC-BUG-11`/`STAB-02` `[InlineData]` rows still expected `"read"` for endpoints intentionally hardened to `"admin"` in `V1Auth.AdminRead`: `GET /api/data-sources/reports/abc`, `GET /api/data-sources/reports/abc/export`, `GET /api/v1/datasets`, and `GET /api/refresh-schedule`. No production security rule was weakened.
- **Test updates:** Updated those 4 obsolete expectations to `"admin"` in `AccountsTests.cs`, added explicit `V1Auth.Permission` assertions for `RC-BUG-11`/`STAB-02` admin routes (`/api/v1/jobs/1`, `/api/data-health`, `/api/data-sources/history`, `/api/employees/status`) and safe ordinary routes (`/api/presentation`, `/api/dashboard`, `/api/runtime`, `/api/application-info`), and expanded `AccountReviewTests.Data_sources_and_configuration_are_restricted_to_administrators_while_presentation_stays_safe` to assert server-side HTTP `401` anonymous / `403` non-admin (`viewer`/`reviewer`) / authorized admin responses on `/api/data-sources/reports/abc` and `/api/data-sources/reports/abc/export` (19 admin-only endpoints verified end-to-end). Audited all other `V1Auth.Permission` tests (`FunctionalGroupTests`, `ServerSourcePolicyTests`, `SodCatalogueTests`, `UserRoleExportScopeTests`); zero additional stale expectations found.
- **Validation (executed in order on this host):**
  1. `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors) + `AccountsTests`: **68/68 passed, 0 failed**.
  2. RBAC & security regression (`AccountReviewTests`, `FunctionalGroupTests`, `ServerSourcePolicyTests`, `SodCatalogueTests`, `UserRoleExportScopeTests`, `SessionTests`): **49/49 passed, 0 failed**.
  3. Exact canonical focused backend filter (`Get-ALTestFilter focused`, 14 classes): **169/169 passed, 0 failed, 0 skipped**.
  4. Repository static checks (`check-docs.py`, `check-secrets.py`, `check-structure.py`, `git diff --check`): **passed**.

## Release Candidate Acceptance Fixes – Round 3 (`RC-BUG-14`..`RC-BUG-18`, `RC-UX-04`..`RC-UX-06`)

**Status: Implemented on `experiment/dotnet-backend` after baseline commit `6ca0696`; Level 1–2 targeted `.NET` xUnit (32/32), canonical focused backend gate (`Get-ALTestFilter focused`: 169/169), frontend static/unit/build (61/61), Playwright browser validation (87/87 across 12 specs), and light/dark visual screenshot verification passed on this host. Native Windows Server & Desktop (WebView2) acceptance, PowerShell 7 Pester / Python `ruff`, FULL regression, and operator-executed canonical RC build (`build.ps1`) remain separate gates. Release status remains NOT APPROVED.**

- **RC-BUG-14 (Header Organization Logo Interaction):** Restricted the `#/dashboard` anchor link in `AppLayout.tsx` (`.app-brand-logo-link` in `index.css`) strictly to the organization `<img>` logo with zero hover background highlight, while keeping organization name and SAP system metadata as non-interactive sibling text; preserved keyboard activation, `:focus-visible` outline, and custom/fallback logos.
- **RC-BUG-15 (Dashboard Filters Closed by Default):** Added `persistOpen = true` to `FilterLayout` (forwarded through `SodFilters`) and passed `persistOpen={false}` alongside `defaultOpen={false}` on Main Dashboard (`Dashboard.tsx`), SoD Overview (`SodOverview.tsx`), and Reviews Overview (`ReviewsWorkspace.tsx`) so all dashboard/overview pages always open with filters collapsed (ignoring legacy `localStorage` open flags), while preserving manual expansion during active filtering, active-filter count badges, and persistent defaults on table-based investigation/review workspaces.
- **RC-BUG-16 (KPI Numeric Value Alignment):** Separated counts (`.chart-count`) and percentages/notes (`.chart-share`) into distinct right-aligned `tabular-nums` CSS Grid / `subgrid` columns across `DonutChart`, `StackedBar`, `BarChart`, and `SegmentedProgress` (`Charts.tsx`, `components.css`) with secondary muted styling for percentages, clear column separation, and consistent drilldown arrow alignment.
- **RC-BUG-17 (Integrated Horizontal Scrollbar Frame):** Synchronously toggled `data-top-scroll-active` on `.table-frame` in `TableRegion.tsx` so `.table-top-scroll` forms a single rounded top cap seamlessly joining `.access-table`/`.matrix-scroll` (zero double-rounded corners, zero gap, zero duplicate top border when overflowing; unchanged rounded frame when no overflow exists).
- **RC-BUG-18 (Heatmap Mode Synchronization):** Synchronized `SodGroupHeatmap` mode on initial mount and `sodView` route changes (`overview` → `risk`, `risk-matrix` → `risk`, `activity-matrix` → `activity`, `explorer` → preserve current mode) while preserving manual Risks/Activities toggles during filter updates on the current page.
- **RC-UX-04 (SoD Overview Layout):** Reorganized SoD Overview (`SodOverview.tsx`, `components.css`) below the heatmap and 4 primary KPIs into a 2/3 dominant `Risk Exposure` card beside a 1/3 right-hand column stacking `Reviews` above `Remediation` (`.sod-overview-main` / `.sod-overview-side`, adapting to 2-column side cards at tablet widths and 1-column on mobile), followed by a balanced 2-column row (`Review period and approval` + `Evidence freshness and coverage`).
- **RC-UX-05 (Heatmap Findings Count):** Extended `SodViews.AggregateByGroupWithSummary` (`SodViews.cs`) to compute exact distinct `(SAP user, Risk ID)` and `(SAP user, Activity)` finding pairs per SAP user group (`findings`, `risk_findings`, `activity_findings`) and deduplicated across the complete applicable population in `totals.findings` (independent of pagination, column hiding, or duplicate role assignments; reconciles 1:1 with SoD Overview `Detected user-risk findings` KPI for identical scope/context). Updated `V1SodGovernance.cs` (group sort + `FINDINGS_IN_GROUP` / `DISTINCT_FINDINGS_TOTAL` CSV columns), `V1ReportEngine.cs` (`group_heatmap` CSV/XLSX/preview), `SodGroupHeatmap.tsx` (`SAP user group | Users | Risks/Activities | Findings | ...`, sorting, column visibility, `Totals` row, tooltips), and scoped `V1SodAnalysis.Cache` per `DataDirectory` to prevent cross-host cache collisions in tests/restores while keeping `Captured.Generation` unchanged.
- **RC-UX-06 (Redesigned Review Account Dialog):** Refactored `AccountReview.tsx` and `FunctionalGroupPanel.tsx` (`FunctionalGroupReview`) to use `<Dialog size="medium">` with a single sticky footer (`Cancel review changes` + `Save review decision`, zero duplicate `Close`), compact bordered `SAP identity` card with status badge and 3-column metadata grid, bordered `Functional Group review` card with normal-width action button, directional `Previous → Current` manager/department/title transitions, shared `formatTimestamp` formatting (eliminating raw ISO timestamps), `overflow-x-auto` position-change table, and compact bordered decision & history cards.
- **Targeted Validation Executed (on this host):**
  - Frontend static, unit & build: `npm run check:types` (0 errors), targeted `npx eslint` on all 12 modified files (0 errors), `npm run test:unit` (**61/61**), `npm run build` (**passed**).
  - Backend `.NET`: `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); targeted SoD & Reports (`DashboardAndSavedFiltersTests`, `SodViewsTests`, `SodRoutesTests`, `ReportsWorkspaceTests`): **32/32 passed** (including new deduplication/reconciliation test); exact canonical focused gate (`Get-ALTestFilter focused`, 14 classes): **169/169 passed, 0 failed, 0 skipped** (clean second run after a transient pre-existing async upload-cleanup timing failure in `ApiTests.Malformed_import_fails_with_its_message_and_upload_is_removed` on run 1).
  - Playwright targeted browser validation (**87/87 unique tests passed across 12 specs**): `rc-round3-fixes` (**3/3**), `table-top-scrollbar` (**13/13**), `sod-shared-heatmap` (**5/5**), `sod-heatmap-population` (**2/2**), `sod-overview-heatmap` (**3/3**), `reviews-overview` (**4/4**), `unified-dashboards` (**13/13**), `sod-layout` (**16/16**), `functional-groups` (**11/11**), `rc-acceptance-fixes` (**7/7**), `rc-round2-fixes` (**5/5**), `global-navigation` (**5/5**).
  - Visual screenshot verification: Inspected light and dark screenshots covering header logo hover, Reviews Overview closed filters & aligned numeric columns, integrated table scrollbar frame, SoD Overview layout, Activity Matrix heatmap mode + Findings column/totals, and redesigned Review Account dialog.

## Release Candidate Acceptance Fixes – Round 4 (`RC-BUG-19`..`RC-BUG-22`, `RC-UX-07`..`RC-UX-09`)

**Status: Implemented on `experiment/dotnet-backend` after baseline commit `42b8e26`; Level 1–2 targeted `.NET` xUnit (`ReportsWorkspaceTests` / `ReportsTests` / `SodReportsTests` / `SodViewsTests` / `SodPeriodsTests`: 27/27), exact canonical focused backend gate (`Get-ALTestFilter focused`: 169/169), frontend static/unit/build (61/61), targeted Playwright browser validation (30/30 across 5 specs), light/dark visual screenshot verification, and repository static checks passed on this host. Native Windows Server & Desktop (WebView2) acceptance, PowerShell 7 Pester / Python `ruff`, FULL regression, and operator-executed canonical RC build (`build.ps1`) remain separate gates. Release status remains NOT APPROVED.**

- **RC-BUG-19 (Settings Opens Unexpectedly During Startup):** Fixed both interacting causes: (1) `useViewHistory.tsx` now encodes `#/settings/<dest>[/<tab>]` in `viewUrl` while Settings is open and unconditionally forces `settings: false` (clearing `settingsTarget`/`settingsSection`/`settingsTab`) in `readView()` whenever the URL hash is not `#/settings*`, preventing stale `history.state.authLensView.settings` from reopening Settings after Apply or reload on `/` / `#/dashboard`; (2) `SettingsView.tsx` defers first-run onboarding evaluation until `config.data.loading === false`, preventing in-progress startup refreshes from triggering onboarding while preserving genuine first-run onboarding and explicit authorized `#/settings*` deep links.
- **RC-BUG-20 (Status Banner Full Container Width):** Updated `.service-notice` (`frontend/src/index.css`) to `width: 100%; margin: 0;` inside the existing `max-w-screen-2xl mx-auto px-4 sm:px-6` wrapper in `AppLayout.tsx`, eliminating the redundant nested 24px horizontal inset so `Loading CSV data…`, `Application update available`, and `Local service unavailable` align edge-to-edge with `<main>`.
- **RC-BUG-21 (Data Validated Status Banner Icon):** Added semantic `CheckCircle2` (`data-tone="success"`) for `state === 'ready'` and `AlertTriangle` (`data-tone="warning"`) for `unavailable`/`refresh-failed` in `DataLifecycleStatus` (`Dashboard.tsx`, `.dashboard-status-icon` in `components.css`), matching existing loading/warning icon sizing and spacing on the neutral banner surface.
- **RC-BUG-22 (Transient Filter Reset on Page Navigation):** Added `destinationKey` and centralized `clearTransientFiltersOnTransition` in `useViewHistory.tsx` plus per-destination visit keys in `App.tsx` so navigating between distinct pages/tabs (including SoD tabs, Reviews tabs, Users tabs, and main modules) resets transient page filters to destination defaults, while preserving explicit navigation filters/drilldowns (`OpenInReviewsButton`, KPI/Risk Exposure/heatmap drilldowns, user/role links), `sodContext`, Saved Filters definitions, persisted preferences, same-page panels/sorting/paging/refreshes, and Browser Back/Forward history.
- **RC-UX-07 (Unified 2/3 + 1/3 SoD Overview Grid):** Replaced the lower 50/50 row in `SodOverview.tsx` + `components.css` with one consistent 2-column independent-stack `.sod-overview-main` layout (`minmax(0, 2fr) minmax(0, 1fr)`): left column (`.sod-overview-primary`) stacks `Risk Exposure` above `Evidence freshness and coverage`, right column (`.sod-overview-side`) stacks `Reviews`, `Remediation`, and `Review period and approval` with zero cross-column row-height coupling and clean 1-column collapse below `1040px`.
- **RC-UX-08 (Findings as First-Class Metric in SoD Reports):** Reused canonical `SodViews` distinct aggregation (`(SAP user, Risk ID)` and `(SAP user, Activity)`) across `V1ReportEngine.cs`, `SodPeriods.cs`, `SodReports.cs`, and `ReportConfigDialog.tsx`: exposed distinct `Total Risk Findings` and `Total Activity Findings` across `SoD Risk Summary` (Preview, XLSX Executive Summary & Organizational Exposure + deduplicated `Distinct totals` footer, PDF, DOCX), `SoD Matrix` (`group_heatmap`, `risk_matrix`, `activity_matrix`), `SoD Analysis`, `Access Remediation` (scope context), and `Formal Access Review` (Preview + PDF/DOCX), preserving 100% of v1 checksum compatibility (`SodReportsTests`) and ensuring risk acceptance never reduces detected findings. Added distinct-identity historical comparison (`Previous findings`, `Current findings`, `Newly detected`, `No longer detected`, `Net reduction`, zero-baseline-safe `Reduction %`, distinguishing no-longer-detected from verified SAP removals) in `SodPeriods.CompareAsync`, `Formal Access Review` (`Changes Since Previous Review`), and `SoD Risk Summary` (when an authoritative current-evidence refresh baseline exists; never fabricated when absent).
- **RC-UX-09 (Consolidated Settings Navigation):** Introduced `frontend/src/lib/settingsNavigation.ts` and refactored `SettingsView.tsx` + `UserManagement.tsx` to **6 primary destinations + About AuthLens** under 3 category headings (`General`: `Organization`, `Appearance & Branding`; `Data & Governance`: `Data & Integrations`, `Users & Security` [server admin only], `Access Governance`; `System`: `System & Maintenance`; Footer: `About AuthLens`) with shared internal horizontal tabs (`ContentTabList`/`ContentTabs`), addressable canonical routes (`#/settings/<dest>[/<tab>]`), full legacy alias compatibility, updated internal `settingsTarget` callers, preserved `Apply settings` / unsaved-draft / RBAC semantics, and **Component Library** removed from the ordinary sidebar while preserved at authorized developer route `#/settings/component-library`.
- **Targeted Validation Executed (on this host):**
  - Frontend static, unit & build: `npm run check:types` (0 errors), targeted `npx eslint` on all 10 modified frontend files (0 errors), `npm run test:unit` (**61/61**), `npm run build` (**passed**).
  - Backend `.NET`: `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); targeted Reports & SoD (`ReportsWorkspaceTests`, `ReportsTests`, `SodReportsTests`, `SodViewsTests`, `SodPeriodsTests`): **27/27 passed** (consolidated: 26/27 + 1/1 new `RC-UX-08` end-to-end test covering Preview/XLSX/DOCX/risk-acceptance invariance/historical comparison); exact canonical focused gate (`Get-ALTestFilter focused`, 14 classes): **169/169 passed, 0 failed, 0 skipped**.
  - Playwright targeted browser validation (**30/30 unique tests passed across 5 specs**): `rc-round4-fixes` (**6/6**, consolidated 5/6 + 1/1), `settings-navigation` (**6/6** single clean run), `rc-round3-fixes` (**3/3** single clean run), `reports-workspace-rpt01` (**5/5** single clean run), `component-library` (**10/10** single clean run).
  - Visual screenshot verification: Inspected genuine light and dark screenshots covering Dashboard startup & `Data validated` icon (`RC-BUG-19`/`RC-BUG-21`), full-width `Loading CSV data…` notice (`RC-BUG-20`), unified 2/3 + 1/3 SoD Overview grid (`RC-UX-07`), SoD Risk Summary preview with `Total Risk Findings` & `Total Activity Findings` (`RC-UX-08`), and consolidated Settings sidebar & internal tabs (`RC-UX-09`).

## Release Candidate Acceptance – Round 5 (`R5-01`..`R5-11`)

**Status: Implemented/verified on `experiment/dotnet-backend` after baseline commit `059e324`; Level 1–2 `.NET` xUnit (`SapUserGroupScopeTests`: 4/4 incl. 22-scenario security matrix + v1→v2 migration/backup preservation; directly affected Round 5 backend classes: 77/77; exact canonical focused backend gate `Get-ALTestFilter focused`: 169/169), frontend static/unit/build (`check:types` 0 errors, targeted `eslint` 0 errors, `test:unit` 65/65, `vite build` passed), Playwright browser validation (21/21 unique tests across 4 specs), light/dark visual screenshot verification (14 screenshots inspected), and repository static checks passed on this host. PowerShell 7 (`pwsh`) Pester, Python `ruff`, FULL regression, operator-executed canonical RC build (`build.ps1`), and native Windows Server/Desktop (WebView2) manual acceptance remain separate gates. Release status remains NOT APPROVED.**

- **R5-01 (Admin-Only Data Sources & Configuration — `VERIFIED EXISTING`):** Confirmed `RC-BUG-11`/`STAB-02` controls remain intact across consolidated Round 4 Settings routes (`401`/`403` on all 19 admin routes, sanitized `GET /api/presentation`, Dashboard omission of `Data Sources & Configuration` and `Directory & Data Health` for non-administrators).
- **R5-02 (Assignment Validity & Role Category Filtering — `VERIFIED EXISTING` + UX gap closed):** Confirmed `RC-BUG-12` validity presets (`All`, `Expired`, `Expiring within 7/30/90 days`, `Custom date range`), inclusive SAP end-date handling, and 4 role categories (`All`, `Business Roles — ZC:*`, `Release Roles — ZO:*`, `Other Roles`) across User Directory & User Details; added removable `FilterChip` for active `Assignment status` in `UserDetails` (`UserAccess.tsx`).
- **R5-03 (Automatic Filtering — `VERIFIED EXISTING`):** Confirmed `RC-BUG-13` automatic filter application across Dashboard, User Directory, User Details, Role Lookup, Release Access, and SoD views with zero stale manual `Apply filters` buttons.
- **R5-04 (Full Role Names in Review Side Panels — `IMPLEMENTED`):** Extended `SidePanel.tsx` with `size="review"` (default `880px`, min `560px`, max `1280px`, full-width `<= 800px`), accessible pointer/keyboard left-edge resize handle (`role="separator"`), expand/reset width button, and isolated `localStorage` persistence (`authlens-review-panel-width`). Updated `.ui-side-panel-review` CSS so canonical SAP role names and suffixes (`ENK`, `ENP`, `ENS`) render completely untruncated without ellipsis while unrelated side panels retain default `680px`.
- **R5-05 (Contributing Roles for Overlapping Assignments — `IMPLEMENTED`):** Added actionable overlap trigger button on Activity Review rows in `SodInvestigation.tsx` opening shared `SupportingEvidenceView` (`mode="activity"`), backed by enriched `/api/sod/subject` assignment metadata (`suffix`, `role_description` live-only, `scope`, `supplies`, `single_roles`, `tcodes`), reconciling 1:1 with canonical `roles` counts and preserving frozen snapshot immutability.
- **R5-06 (Contributing Roles & Access Evidence in Risk Review — `IMPLEMENTED`):** Added `Evidence` button on every Risk Review row (available to reviewers, viewers, and frozen snapshots) opening shared `SupportingEvidenceView` (`mode="risk"`), backed by enriched `/api/sod/subject` `overview.risks[]` (`sides`, `category`, `risk_type`, `activities`), grouped by conflict side (`ACTVT1`/`ACTVT2`) → activity → contributing role assignments → transaction mappings while explicitly preserving transaction-derived vs effective-SAP-authorization and derived coverage vs formal acceptance boundaries.
- **R5-07 (Server-Side SAP User Group Data Access Control — `IMPLEMENTED`):** Added atomic `security/accounts.sqlite3` schema v1 → v2 migration (`access_scope`, `access_groups`) in `AccountStore.cs` (pre-existing v1 accounts explicitly migrated to `all` with `system.access_scope_migration` audit event; new non-admin accounts default to `none`; administrators locked to `all`; empty `selected` rejected `422` and fails closed to `none` at runtime; scope changes audited and revoke active sessions). Added centralized `UserAccessScope.cs` enforced across all SAP user-derived endpoints, exports, reports, comparisons, reviews, remediation, periods, caches (`V1SodAnalysis.Cache`, `SodPeriods.ProgressCache`), historical/frozen period reads (fail-closed without mutating snapshots), and global period transitions (`403 Forbidden` for scoped accounts). Added `GET /api/auth/sap-user-groups`, integrated scope display & editor into consolidated **Settings → Users & Security → Users** (`UserManagement.tsx`), and cleared `QueryClient` cache on auth/scope transitions (`Authentication.tsx`).
- **R5-08 & R5-09 (Separate Business/Release Role Review Progress & Count-First `Validated` Formatting — `IMPLEMENTED`):** Updated `reviewProgress.ts` and `UserReviewProgress.tsx` to partition review progress using canonical backend `RoleNames.Scope` into **Business Roles reviewed** (`ZC:*`), **Release Roles reviewed** (`ZO:*`), and **Other Roles reviewed** (when `other.total > 0`), with reconciled `pending` counts (`validated + removal + investigating + pending === total`) and count-first hyphen labels (`N - Validated`, `N - Removal recommended`, `N - Pending`, `N - Under investigation`) while preserving persisted `"Keep"` decision values/APIs.
- **R5-10 (Export All Filtered Roles in Role Lookup — `IMPLEMENTED`):** Added canonical `GET /api/roles/export` (`V1Compatibility.cs`, permission `"export"`, registered before `/roles/{**agrName}`) reusing `RoleLookup.Find` + `V1Csv` with full filter/sort parity across all pages and CSV formula injection protection. Wired `Export all (N)` button in `RoleList.tsx` disabled when `N === 0` or loading/settling while keeping active filters intact.
- **R5-11 (Verify Settings Navigation Consolidation — `VERIFIED EXISTING` + integrated `R5-07` + regression test):** Forensic check confirmed Round 4 commits (`39c6a8b`/`059e324`) already delivered the consolidated 6-destination + `About AuthLens` Settings sidebar in `SettingsView.tsx` / `settingsNavigation.ts` with zero legacy sidebar components in `frontend/src/` or `frontend/dist/`, and both Desktop and Server embed identical `frontend/dist` inside `AuthLens.Api.dll`; the operator screenshot originated from an earlier installed build predating Round 4. Integrated `R5-07` cleanly inside **Users & Security → Users** and added explicit 7-tab + zero-legacy-entry Playwright assertions in `rc-round5-fixes.spec.ts`.
- **Targeted Validation Executed (on this host):**
  - Backend `.NET`: `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); `SapUserGroupScopeTests` (**4/4**, 22-scenario security matrix + v1→v2 migration/backup + R5-05/06/08/10); exact canonical focused gate (`Get-ALTestFilter focused`, 14 classes): **169/169 passed, 0 failed, 0 skipped**; directly affected Round 5 backend classes (`AccountDeletionTests`, `AccountReviewTests`, `ReportsWorkspaceTests`, `SodDecisionRoutesTests`, `SodPeriodsTests`, `SodReportsTests`, `SodBulkReviewTests`, `SodSimulateTests`, `SodGovernanceTests`, `AccessExportTests`, `AccessPackageTests`, `UserRoleExportScopeTests`): **77/77 passed, 0 failed, 0 skipped**.
  - Frontend static, unit & build: `npm run check:types` (0 errors), targeted `npx eslint` (0 errors), `npm run test:unit` (**65/65**, incl. 4 new `reviewProgress.test.ts`), `npm run build` (**passed**).
  - Playwright targeted browser validation (**21/21 unique tests passed across 4 specs**): `rc-round5-fixes.spec.ts` (**4/4** single clean run), `settings-navigation.spec.ts` (**6/6** single clean run), `rc-round2-fixes.spec.ts` (**5/5** single clean run), `rc-round4-fixes.spec.ts` (**6/6** consolidated incremental: 5/6 + 1/1 `RC-UX-08` rerun).
  - Visual screenshot verification: Inspected all 14 captured light and dark screenshots (`r5-04`, `r5-05`, `r5-06`, `r5-07-11`, `r5-07-create-user`, `r5-08-09`, `r5-10`).

## Release Candidate Acceptance – Round 6 (`R6-01`, `R6-02`)

**Status: Implemented/verified on `experiment/dotnet-backend` after baseline commit `bc289a1`; Level 1–2 `.NET` xUnit (`DirectoryIdentityHealthTests` 1/1 + affected Dashboard/RBAC/Scope/Directory/Position-Change classes 34/34 = 35/35; exact canonical focused backend gate `Get-ALTestFilter focused`: 169/169), frontend static/unit/build (`check:types` 0 errors, targeted `eslint` 0 errors, `test:unit` 65/65, `vite build` passed), Playwright browser validation (49/49 unique tests across 7 specs), full light/dark visual screenshot verification (13 screenshots inspected), and repository static checks passed on this host. PowerShell 7 (`pwsh`) Pester, Python `ruff`, FULL regression, operator-executed canonical RC build (`build.ps1`), and native Windows Server/Desktop (WebView2) manual acceptance remain separate gates. Release status remains NOT APPROVED.**

- **R6-01 (Directory & Identity Health Reviewer Access — `IMPLEMENTED`):**
  - Renamed Dashboard card from `Directory & Data Health` to `Directory & Identity Health` (`Dashboard.tsx`) and revised visibility from `canAdmin` to `canReview` (visible to Administrators and Reviewers; completely omitted for Viewers on both backend and frontend with zero unused grid space).
  - Updated `V1Dashboard.cs` (`IdentityHealthMetrics`, `coverage_total`, `scope.access_scope_empty`) to expose only operational identity-matching and position-change metrics to Administrators and Reviewers strictly scoped by the centralized `R5-07` `UserAccessScope.ScopeSnapshot` infrastructure before computing counts, percentages, and position changes, while keeping `sources`, `last_successful_refresh`, `employees`, `/api/data-health`, `/api/employees/status`, `/api/configuration`, `/api/diagnostics`, and `/api/data-sources/*` strictly administrator-only (`403 Forbidden` to Reviewers and Viewers).
  - Handled empty SAP User Group access scope safely (`access_scope_empty: true`, `coverage_total: 0`, null match metrics with explicit empty-scope reason, established `<EmptyState>`, zero misleading percentage/donut, disabled non-clickable `Position changes` row).
  - Updated tooltip copy to describe identity matching and position changes rather than administrative source health, scoped Dashboard/SoD React Query cache keys by `userScopeKey` with scope-guarded `placeholderData` to eliminate cross-account stale flashes, and verified all 4 drilldowns (`Account Review` with `matched`/`directory_missing`/`directory_ambiguous`, `Reviews → Position Changes`) reconcile 1:1 with scoped counts without admin permission.
- **R6-02 (Correct SoD Overview Grid Layout — `VERIFIED EXISTING` + responsive laptop breakpoint fix):**
  - Forensic root-cause verification confirmed that Round 4 commit `39c6a8b` (`RC-UX-07`) already removed the Round 3 (`76c3638`) separate bottom 50/50 `<DashboardGrid columns={2}>` from the sole `SodOverview.tsx` implementation (shared by Desktop & Server); the operator screenshot showing the 50/50 bottom grid (alongside the legacy Settings sidebar from `R5-11`) came from an earlier installed build predating `39c6a8b`.
  - Identified and fixed a genuine responsive CSS defect in `frontend/src/styles/components.css`: `.sod-overview-main` collapsed to 1 column at `max-width: 1040px`, causing 1280px and 1366px laptop viewports with expanded Filters (`~936px` / `~1022px` content width) to collapse prematurely. Refined `.sod-overview-main` collapse breakpoint to `max-width: 860px` (`@container dashboard-workspace` and `@media`) so desktop (1440px) and laptop (1280px/1366px) viewports preserve the approved 2:1 two-column independent-stack grid with filters both collapsed and expanded while narrow viewports (`800px`, `375px`) collapse cleanly into 1 column with zero overflow.
  - Updated obsolete pre-`RC-UX-07` assertion in `sod-layout.spec.ts` and added explicit bounding-box regression assertions + full-page light/dark screenshots in `rc-round6-r6-02.spec.ts`.
- **Targeted Validation Executed (on this host):**
  - Backend `.NET`: `dotnet build backend/AuthLens.slnx -c Release --no-restore` (0 warnings, 0 errors); targeted R6-01 backend suite (`DirectoryIdentityHealthTests` **1/1**, `AccountReviewTests`, `DashboardAndSavedFiltersTests`, `SapUserGroupScopeTests`, `EmployeeDirectoryTests`, `PositionChangeTests`: **35/35** consolidated incremental); exact canonical focused gate (`Get-ALTestFilter focused`, 14 classes): **169/169 passed, 0 failed, 0 skipped**.
  - Frontend static, unit & build: `npm run check:types` (0 errors), targeted `npx eslint` (0 errors), `npm run test:unit` (**65/65**), `npm run build` (**passed**).
  - Playwright targeted browser validation (**49/49 unique tests passed across 7 specs**): `rc-round6-r6-01.spec.ts` (**4/4** single clean run), `rc-round6-r6-02.spec.ts` (**1/1** single clean run), `navigation-routes.spec.ts` (**4/4** single clean run), `position-changes.spec.ts` (**13/13** single clean run), `rc-round2-fixes.spec.ts` (**5/5** single clean run), `rc-round4-fixes.spec.ts` (**6/6** single clean run), `sod-layout.spec.ts` (**16/16** consolidated incremental: 15/16 + 1/1 after updating obsolete pre-`RC-UX-07` 800px row assertion).
  - Visual screenshot verification: Inspected all 13 captured light/dark screenshots (8 `R6-01` Dashboard role/scope states + 5 full-page `R6-02` SoD Overview states across 1440px collapsed/expanded and 1280px expanded).

## AuthLens 2.1.0 — Five-Extract SAP CSV Schema, Test Migration & Local Regression Gate (`WP-210-01`..`WP-210-11`)

**Status: Implemented and validated through the full local regression gate on branch `v2.1.0` (version `2.1.0`, validated code commit `0ba810f`, status: Development — NOT APPROVED for production). All 7 stages of the operator-executed `WP-F` local regression gate (`C:\AuthLens\Validation\2.1.0\wp-f-0ba810f-20261216-221614\`) passed with zero failures: static checks (`52` docs, `0` secrets, `0` vulnerable NuGet refs, `8/8` Python + `13/13` Node script tests, `1447` Lucide icons, `74` PowerShell AST files), frontend (`check:types` 0 errors, `lint` 0 errors / 73 warnings, `test:unit` 68/68, `vite build`, `npm audit --omit=dev` 0 vulnerabilities), clean `--no-incremental` Release `.NET` build (`0` warnings / `0` errors), full `.NET` xUnit (`642/642`), Windows PowerShell 5.1 Pester (`616 passed, 0 failed, 10 skipped, 37 NativeAcceptance NotRun`), 30-cycle real-scale soak (`0` discarded records, `Decision=Keep`, `Period1=676`) + Release Server & Desktop smoke (`PASSED`, `AuthLens.exe --self-check` exit `0`), and full sequential Playwright regression (`1,110/1,110` passed, `0` failed, `0` skipped, `0 ENOENT`, `0` orphan `AuthLens.BrowserHost` processes). PowerShell 7 (`pwsh`) Pester and Python `ruff` (not installed on this host), authorized canonical RC packaging (`build.ps1`), dedicated AuthLens 2.0.0 upgrade acceptance, native Windows Server/Desktop manual acceptance, and merge to `main` remain separate pending gates.**

| Package | Scope | Implementation & Evidence | Status |
| --- | --- | --- | --- |
| `WP-210-01` | Five-extract SAP CSV schema & join pipeline (`sap_sod_risk_tcode.csv`, `sap_user_role.csv`, `sap_role_catalog.csv`, `sap_role_suffix.csv`, `sap_role_tcode.csv`, plus unchanged AD Employee Directory), open-ended validity semantics, Data Health §9 checks | Implemented in `76349f9` (`backend/src/AuthLens.Domain`, `AuthLens.Application`, `AuthLens.Api`, `docs/data/CSV_SCHEMAS.md`) | Verified (synthetic) |
| `WP-210-02` | Authoritative role suffixes (`sap_role_suffix.csv`) in Access Package & Role Lookup, six-source Data Sources UI, and initial v2.1.0 backend test suite | Implemented in `f300240` (`SapExtractV21Tests`, `AccessPackageTests`, `AccessTests`, `DiagnosticsTests`, `RefreshTests`) | Verified (synthetic) |
| `WP-210-03` | Legacy upgrade & backup restore compatibility (read-only adoption of pre-2.1.0 databases and encrypted backups without silent data loss) | Preserved in `SapExtractV21Tests`, `LegacyRestoreTests`, `V1DataMigrationTests` | Verified (synthetic) |
| `WP-210-04` (WP-G / WP-H Real SAP Acceptance) | Real SAP Data Acceptance workflow, isolated acceptance environment (`C:\AuthLens\server-test\v2.1.0-acceptance`), WAL-consistent Batch 1 backup (`v2.1.0-acceptance-batch1-backup`), Batch 1 closure (confirmed `ZO` & empty `COL_FLAG` export scope), Batch 1 & Batch 2 read-only structural validation, 100% 1:1 independent reconciliation, Release performance profiling (`WP-I`), and real-data disposable-copy failure injection (`H4-1`–`H4-6`) | [REAL_SAP_ACCEPTANCE_V21.md](REAL_SAP_ACCEPTANCE_V21.md); Batch 1 100% 1:1 reconciled (264 users, 9,157 assignments, 98 composites / 11 modules, 618 active roles, 5,352 TCodes, 237 SoD users / 676 risk / 949 activity findings); Batch 2 unchanged coordinated fast-path (`1,486 ms`, `skew = 3s`, `inferred_within_window`) and `H4-1`–`H4-6` verified on Release build; real 2.0.0 upgrade acceptance (item 13) deferred | **Passed with documented limitations (Batch 1 closed; Batch 2 unchanged fast-path + copy-based coordinated hold/activation passed; naturally changed real SAP delta synthetic/copy-verified)** |
| `WP-210-10` (Coordinated SAP Refresh & Atomic Activation) | Pre-read shared stability observation (`500 ms`), bounded transient retry (`3` attempts / `1 s` / `30 s`), coordinated SAP staging (`ImportService.StageCandidateAsync` + `ValidateCoordinatedSetAsync`), single-transaction atomic SQLite `BEGIN IMMEDIATE` activation (`ActivateCoordinatedAsync` + `ApplyInTransactionAsync`), fail-closed coordinated hold, independent AD refresh, timestamp-skew diagnostics (`15 m` warning / optional block), individual-change marking, and Dashboard/RefreshBanner/Diagnostics UI integration | `RefreshCoordination.cs`, `ImportService.cs`, `V1Refresh.cs`, `V1DataSources.cs`, `V1Settings.cs`, `V1DataHealth.cs`, `V1Diagnostics.cs`, `V1Dashboard.cs`, `RefreshReport.tsx`, `Dashboard.tsx`, `Diagnostics.tsx`; in-place **Release** build (`AuthLens.slnx` 0 warnings/errors, `AuthLens.Api.exe --version` `2.1.0`, `AuthLens.exe --self-check` exit 0); `CoordinatedRefreshTests` (**7/7 covering all `CR-01`–`CR-28`**), `RefreshTests` + `SapExtractV21Tests` + `DiagnosticsTests` + `DataHealthTests` (**39/39**), `Get-ALTestFilter focused` (**169/169**), frontend `check:types`/`lint`/`test:unit`/`build`, and focused Release Playwright (`rc-acceptance-fixes` **7/7**, `server-source-configuration` **4/4**, `sap-v21-extracts` **3/3**); documented in [IMPORT_AND_REFRESH.md](../data/IMPORT_AND_REFRESH.md) | **Verified (Release build, backend, frontend, focused Playwright 14/14, real-scale Release `H4-1`–`H4-6`)** |
| `WP-210-05` (WP-A) | Native v2.1.0 backend golden fixture & test migration (plus two real v2.1.0 production bugs uncovered and fixed in `c47c674`) | Migrated `Fixtures/sod/*.sod.txt`, `Fixtures/sod/analysis/*.sod.txt`, `Fixtures/imports/*.txt`, and 18 backend test classes in `8c25ede`; fixed `SodPeriods.cs` duplicate-role-assignment dictionary key (keyed by unique `assignment_id` instead of `(Kind, User, Ref)`) and `SodDecisionStore.cs` hardcoded `<= 4` source-version cap (`<= Sources.All.Length` = `6`) in `c47c674` | Verified (synthetic) |
| `WP-210-06` (WP-B) | Native v2.1.0 Playwright fixture migration (`sod-fixture.ts` and all inline legacy CSVs across `frontend/tests/*.spec.ts`) without broad legacy shims | Migrated all Playwright CSV fixtures (`FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE` + `EFFECTIVE_ROLE,TCODE,TTEXT` + `sap_role_suffix.csv` + `RISK_TYPE`/`RISK_TEXT`), added dedicated `frontend/tests/sap-v21-extracts.spec.ts`, updated `user-role-export.spec.ts` `DEMO_UNKNOWN` expectation for v2.1.0 open-ended validity semantics and 3 stale v2.0.0 UI assertions; focused Playwright specs verified | Verified (focused specs; FULL browser suite not run) |
| `WP-210-07` (WP-C & WP-D) | `USER_LOCK_RAW` secondary metadata presentation in User Details (`InfoTip` `"SAP raw lock value"`, preserving `"0"` and `"64"` without altering normalized lock status) + `COL_FLAG` (`Direct`/`Inherited`) origin filtering, CSV export, T-code deduplication, and SoD/period-compare independence (no global origin filter in User Directory or SoD) | Implemented `frontend/src/lib/lockMetadata.ts`, `UserProfile.tsx`, `UserAccess.tsx`, unit tests `lock-metadata.test.ts` (2/2) in `b48870a`; backend regression in `SapExtractV21Tests` (12/12); end-to-end Playwright verification in `sap-v21-extracts.spec.ts` (2/2); documented in [USER_ACCESS.md](../features/USER_ACCESS.md) | Verified (synthetic) |
| `WP-210-08` (WP-E & WP-F) | Cross-source data integrity (multi-child composites, multi-path effective roles, non-composite `PARENT_ROLE`/fallback, trailing-colon bases, duplicate-key rejection, `NULL`/`""` `TTEXT`, validity boundaries, Data Health §9) + multi-source refresh safety, idempotence, partial-failure retention, decision preservation, and documented synchronization risks | Added comprehensive synthetic tests in `SapExtractV21Tests` (`8c25ede`); documented six-source refresh guarantees, limitations, and multi-source synchronization risks in [IMPORT_AND_REFRESH.md](../data/IMPORT_AND_REFRESH.md) | Verified (synthetic) |
| `WP-210-09` (WP-H) | Documentation & validation tracker reconciliation across `CSV_SCHEMAS.md`, `IMPORT_AND_REFRESH.md`, `USER_ACCESS.md`, `REAL_SAP_ACCEPTANCE_V21.md`, `README.md`, `WORK_PACKAGES.md`, and `ACCEPTANCE_TRACKER.md` | Verified with `node scripts/product-version.mjs` (`2.1.0`), `check-docs.py`, `check-structure.py`, `check-secrets.py`, and `git diff --check` | Verified (source) |
| `WP-210-11` (Full Regression Failure Triage, Stabilization & Final Local Gate: `WP-A`–`WP-G`) | Preserved baseline full sequential Playwright evidence (`989/1,110` passed, `121` failed across `43` specs) in `C:\AuthLens\Validation\2.1.0\2026-12-15-full-playwright-989-of-1110\`; classified all 121 failures; resolved Playwright trace `ENOENT` & `AuthLens.BrowserHost` orphan lifecycle (`Program.cs`, `scripts/browser-server.mjs`, `playwright.config.ts`); fixed confirmed backend/refresh resource buildup (`ImportService.cs`, `V1Refresh.cs`, `V1SavedFilters.cs`, `AccessPackage.cs`, `Build-Workflow.ps1`) and 11 confirmed frontend/UI/a11y/CSS defects (`useViewHistory.tsx`, `App.tsx`, `ApplicationData.tsx` `CancelledError` race on post-activation `fetchConfiguration`, `UserAccess.tsx`, `ReviewsWorkspace.tsx`, `SettingsView.tsx`, `ImportControls.tsx`, `BrowserSourceUpload.tsx` duplicate `.sr-only` tab stop, `Navigation.tsx`, `index.css`, `components.css`); aligned obsolete Playwright assertions across all affected specs without weakening assertions or skipping tests | Operator-executed `WP-F` final local regression gate on validated code commit `0ba810f` (`C:\AuthLens\Validation\2.1.0\wp-f-0ba810f-20261216-221614\`): `01-static-checks` passed (`52` docs, `0` secrets, `0` vulnerable NuGet refs, `8/8` Python + `13/13` Node script tests, `1447` Lucide icons, `74` PS AST); `02-frontend` passed (`check:types` 0, `lint` 0 errors / 73 warnings, `test:unit` **68/68**, `vite build` 5.49 s, `npm audit --omit=dev` 0); `03-dotnet-build` clean `--no-incremental` Release (**0 warnings, 0 errors**, 52.75 s); `04-dotnet-tests` full `.NET` (`Category!=Publish`, **642/642**, 5 m 33 s); `05-pester` PS 5.1 (**616 passed, 0 failed, 10 skipped, 37 NativeAcceptance NotRun**, 281.64 s); `06-soak-and-smoke` 30-cycle soak (`PeakWS=835.7 MB`, `PostRestartWS=245.1 MB`, `Discarded` records = `0`, `Decision=Keep`, `Period1=676`) + Release Server & Desktop smoke (**PASSED**, `AuthLens.exe --self-check` exit `0`); `07-playwright-full` (**1,110 passed, 0 failed, 0 skipped, 0 ENOENT, 0 orphan `BrowserHost` processes**, 2.4 h); installed `AuthLens` service unchanged (preceded by targeted 8-spec rerun **90/90** at `wp-e-final-7-specs-0ba810f`) | **Passed (`WP-A`–`WP-F` complete on `0ba810f`; ready for authorized RC packaging — Development, NOT APPROVED for production)** |

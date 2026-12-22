# AuthLens 2.0.0 Windows acceptance tracker

**Current candidate: RC6** (`839123c`, build id `2026-11-26_0330-839123c`), built and verified, **native acceptance not started; NOT APPROVED for production.** This file records only results the operator actually
produced on the disposable Windows VM. A scenario is **Passed** only with operator evidence; otherwise it is Not run, Blocked (environment) or
Failed (product). Procedures: [VM acceptance runbook](WINDOWS_VM_ACCEPTANCE.md). Implementation status: [work packages](WORK_PACKAGES.md).

## Candidates

Internal identifiers only; the product version is 2.0.0 for every candidate and nothing is branded RC. Acceptance results belong to one exact
artifact identity and are never transferred between candidates.

### RC6 (consolidated candidate after WP29 to WP34 and QA-028; native acceptance not started)

Built by the agent session with the canonical `build.ps1 -ZipPackage` from `839123c`, the first candidate in the WP32 category layout; see
the [RC6 build record](#rc6-build-record). Product version 2.0.0. **NOT APPROVED**: no native acceptance has run on RC6; RC5 results do not
transfer to it.

### RC6 build record

| Item | Value |
| --- | --- |
| Source commit | `839123cd74d381add81468c25617cd204e507d5f` on `experiment/dotnet-backend` (pushed; working tree clean before the build) |
| Build | `Import-Module .\backend\scripts\deploy\AuthLens.Deploy.psm1 -Force; .\build.ps1 -OutputRoot C:\AuthLens -TestFilter (Get-ALTestFilter focused) -ZipPackage`; UTC `2026-11-26T03:30:10.4341404Z`; win-x64; .NET SDK 10.0.404, Node.js 24.22.3, npm 11.19.1, Windows PowerShell 5.1.26100.9818 |
| Build id | `2026-11-26_0330-839123c` |
| Build | `C:\AuthLens\Build\2.0.0\2026-11-26_0330-839123c` (`build-summary.json` schema 2, layout `category`, status `passed`) |
| Installer | `C:\AuthLens\Installer\2.0.0\2026-11-26_0330-839123c` (both Setups, `installer-manifest.json`, `installers-SHA256SUMS`, `DEPLOY.txt`, `Expand-AuthLensPackage.ps1`, 10 packaged helpers) |
| Acceptance | `C:\AuthLens\Acceptance\2.0.0\2026-11-26_0330-839123c\<run>` (created by the first acceptance run; the folder does not exist yet) |
| Deployment package | `C:\AuthLens\Packages\AuthLens-2.0.0-2026-11-26_0330-839123c.zip`, 186,171,774 bytes, SHA-256 `f2ef8584f75ecb9dbd171f603c4c799bea3195601ed387b98a50a4a571e12d59` (checksum file `….zip.sha256`; original nested layout, kept unchanged) |
| Flat deployment package (WP32 amendment) | `C:\AuthLens\Packages\AuthLens-2.0.0-2026-11-26_0330-839123c-pkg2.zip`, 186,171,623 bytes, SHA-256 `4d1249800a735f1195da482633c2f4e42f10e0c4c1aaa859772f973c5c0c81f0`: the same build repackaged with `New-AuthLensPackage.ps1 -PackageRevision 2` (no rebuild; build id and commit unchanged). Agent verification on the build host: root holds both Setups, `Expand-AuthLensPackage.ps1`, `README.txt`, `installer-manifest.json`, `package-manifest.json`, `SHA256SUMS.txt` and 11 `Tools/` entries; hardened extraction into an empty temporary folder with `-ExpectedSha256`: `verified`, layout `flat`, revision 2, 17 files; `-VerifyOnly` of the extracted folder passed; both Setups and `installer-manifest.json` byte-identical to the Installer folder; the original ZIP still hashes to `f2ef8584…`. Extraction on a target machine pending |
| Tests run by the build | Standard focused filter: **155 passed, 0 failed, 0 skipped** |
| Build verification | installers, secrets, branding and release: all `true`; package: passed (independent extraction verified by the build) |
| Agent verification (read-only) | Manifest AuthLens 2.0.0, commit `839123c…`, not dirty; ZIP digest equals the checksum file; 18 entries, all under `Installer/2.0.0/2026-11-26_0330-839123c/`, none with keys, certificates, databases, backups, sources or tests; separate extraction with the packaged `Expand-AuthLensPackage.ps1` into an empty temporary folder: `verified`, 17 files, identical hashes to the Installer tree; a second extraction to the same place refused (never overwritten); the path-length guard refused a long destination before writing |
| Signature status | Both Setups **NotSigned** (Authenticode); checksums establish integrity only, not publisher authenticity |
| Not done | Signing, tagging, publishing (not authorized); deployment to VM130 or DASH1 (not authorized); native acceptance; FULL regression |

| Artifact | Size (bytes) | SHA-256 |
| --- | --- | --- |
| `AuthLens-2.0.0-Server-Setup.exe` | 93,505,058 | `34c3f209451d6a89f970ab452eeb2a45f5c393aa8d6dba1f007e946e3d645cf9` |
| `AuthLens-2.0.0-Desktop-Setup.exe` | 93,510,735 | `c696f737f9c543b47937a3207a73d4bc9346a247476d190e5374243b02c12fc0` |
| `installer-manifest.json` | 924 | `a97baf6677a3bf85220ef3155b0320a6feed49ce1f1568e7c7793c517ef93dc5` |
| `installers-SHA256SUMS` | 371 | `67c58a3767b2369b6a63fe63e2d2f98d035f25abc3d7567114e0315c7f655a89` |
| `AuthLens-2.0.0-2026-11-26_0330-839123c.zip` | 186,171,774 | `f2ef8584f75ecb9dbd171f603c4c799bea3195601ed387b98a50a4a571e12d59` |
| `AuthLens-2.0.0-2026-11-26_0330-839123c-pkg2.zip` (flat) | 186,171,623 | `4d1249800a735f1195da482633c2f4e42f10e0c4c1aaa859772f973c5c0c81f0` |

**Known limits of RC6 (not acceptance results):** FILE-008 partial (no pre-import change indication); FULL regression not executed; both
Setup programs unsigned; RC5 and older cannot be packaged as ZIP. See [RC6 candidate status](STATUS.md#rc6-candidate-status).

**Acceptance to run on RC6** (it replaces RC5): A1 against this record; package transfer and extraction on the target (copy the ZIP and
`.zip.sha256` to `C:\AuthLens`, verify, extract with `Expand-AuthLensPackage.ps1`); B17 Lifecycle upgrade RC5 to RC6 with repair; readiness
with `-StrictAcl` (expected to refuse while the named operator account is unreviewed); B11 to B16, T-001, C11 to C14; D2 to D12 and R6-F1 to
R6-F4 (including remote UNC with the service identity); R6-S1, R6-M1 (real iPhone), R6-A1; storage preflight text in Setup and
`ArtifactInventory` / `PruneArtifacts -DryRun`; Service Manager recovery bundle creation and verification (QA-028); F1 to F10.

### RC5 (consolidated candidate after WP21 to WP28; native acceptance partly run)

Built on VM130 by the agent session with the canonical `build.ps1` from `b10dd50` (corrections D-007 and D-008, BUG-01 to BUG-10, the
acceptance and recovery tooling); see the [RC5 build record](#rc5-build-record). Product version 2.0.0. **NOT APPROVED**: native acceptance
is partial (below); RC4 results do not transfer to it.

**RC5 native results (operator evidence, reconciled in WP24).** Evidence: `C:\AuthLens\acceptance\AuthLens-2.0.0-2026-11-25_1442-b10dd50`
and `C:\AuthLens\acceptance\RC5-readiness.txt` on VM130.

| Host | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| VM130 | Upgrade readiness (RC3-VM130 installed, RC5 candidate, explicit recovery report) | **Passed**: 5 checks, `status` PASS, 2026-11-25T15:12Z | `RC5-readiness.txt` |
| VM130 | B14 approval group (11 `-Yes`-less refusals, elevated) | **Passed** 11/11, exit 0 | `B14-approval-1
esults.json` |
| VM130 | B14 elevation group | Not run (no evidence on disk) | — |
| VM130 | B17 Lifecycle: upgrade RC3-VM130 to RC5, installed tools, identity, preserved data, C12 status/export/no-overwrite, C14 simulation and restart, B15 simulation without audit, repair plan, repair and preserved data | **Passed** 17/17, exit 0; fingerprints before/after upgrade and repair recorded | `Lifecycle-1
esults.json` |
| VM130 | D-007: `source_authority` after the upgrade | **Passed**: `present` | `Lifecycle-1\B17-status-after-upgrade.txt` |
| VM130 | D-008: named-account reporting in AuditAcl | **Passed** (reported; nothing removed). The WP31 development-source audit classifies one named operator account as UNSAFE (unauthorized named access); left for the operator to authorize or remove | `WP31-source\AuditAcl-VM130.txt` |
| DASH1 | Upgrade RC3 to RC5 | **Passed** after freeing storage: the first preflight refused with about 2 GB free (see WP34) | Operator report; evidence directory not on this host |
| DASH1 | CSV source usability | **Failed (product usability)**: separate local/UNC workflows and no host file selection; addressed in WP33 (source), native re-test pending | Operator report |
| VM130, DASH1 | B11, B12, B13, B15, B16, T-001, C11, C13, D2 to D7, D12, D3 (UNC/SMB), F1 to F10 with BUG-01 to BUG-10 | Not run on RC5 | — |

### RC4 (superseded by RC5 for new acceptance; artifacts and evidence preserved)

Built on VM130 by the agent session with the canonical `build.ps1` from `37eadd5`, the first candidate with the corrections for D-004 to D-006,
G-003 to G-005, G-007, WP19 and WP20; see the [RC4 build record](#rc4-build-record). Product version 2.0.0 (RC4 is an internal identifier).
**NOT APPROVED**: native acceptance ([runbook priority order](WINDOWS_VM_ACCEPTANCE.md#rc4-and-rc5-priority-order-historical)) and the final FULL regression are
outstanding; D3 (UNC/SMB with the service identity) is a release blocker.

### RC3-VM130 (superseded by RC4 for new acceptance; artifacts and evidence preserved)

Built on VM130 itself from `19a1113`; see the [RC3-VM130 build record](#rc3-vm130-build-record). Accepted for controlled testing only; NOT APPROVED.
Known defects present in this candidate (found 2026-11-25; corrected in the sources after RC3, not in this artifact): **D-006 (P0: `-DryRun` on
Recover, Restore, Rollback, InstallService and RestoreAcl runs the real action; never use it with these tools)**, D-004 (the preflight requires the
bind address in the certificate; affects C8, C9 and any listener change) and D-005 (recovery-key export needs a complete file path; affects C6).
Acceptance on RC3 continues; record these defects against the affected scenarios instead of working around them.

### RC2 (superseded for VM130 acceptance; artifacts preserved)

Built on VM130 by the agent session from the correction commit for D-001, D-002 and G-001 (`af744c9`); see the
[RC2 build record](#rc2-build-record). Same product source as RC3-VM130 (see reconciliation) but a different artifact identity; no acceptance
was run on it.

### RC1 (superseded before acceptance)

Not used for acceptance: D-001 affected too many installed administration and recovery operations. Artifacts are preserved unchanged.

| Item | Value |
| --- | --- |
| Source commit | `c780ff6d3f525d8589e3b64f29ffe99cdf4fa9fa` |
| Release folder | `AuthLens-2.0.0-20261124-181522-c780ff6-win-x64` |
| Server installer | `AuthLens-Server-2.0.0-Setup.exe`, 93,405,080 bytes, SHA-256 `f7fde8da9cb66351d36bdc0978787b20b6e15b5a268c58138a6f357ef0f9f983` |
| Desktop installer | `AuthLens-2.0.0-Setup.exe`, 93,397,477 bytes, SHA-256 `4df6a6c2b4fc25255fb1d8e880b559c25d5612f3a2632a1a6da41c62e25dde50` |
| `server\AuthLens.Api.exe` | SHA-256 `6114e76c7db3a73af65d66511d64a50c5589d6f46c7f0a1a098280fbe7634b49` |
| `build-manifest.json` | SHA-256 `5837d41be8a7b7b2621a55c873ced9166da8b2935a563e66fedfa0877bf5d282` |

### RC5 build record

| Item | Value |
| --- | --- |
| Source commit | `b10dd507cca629a0b5ccd8d91ca460871deb196c` on `experiment/dotnet-backend` (pushed; working tree clean before the build) |
| Build | `Import-Module .\backend\scripts\deploy\AuthLens.Deploy.psm1 -Force; .\build.ps1 -OutputRoot C:\AuthLens -TestFilter (Get-ALTestFilter focused)` on VM130; UTC `2026-11-25T14:42:46.6873498Z`; win-x64; .NET SDK 10.0.404, Node.js 24.22.3, npm 11.19.1, Windows PowerShell 5.1.26100.9818 |
| Run directory | `C:\AuthLens\AuthLens-2.0.0-2026-11-25_1442-b10dd50` with `build\AuthLens-2.0.0-20261125-144246-b10dd50-win-x64`, `installer\`, `build-summary.json` (status `passed`), `build.log` |
| Tests run by the build | Standard focused filter (14 classes): **154 passed, 0 failed, 0 skipped** |
| Build verification | installers, secrets, branding and release: all `true` |
| Agent verification (read-only) | Manifest AuthLens 2.0.0, file version 2.0.0.0, commit `b10dd50…`, not dirty; all 32 artifacts match `build-summary.json`; packaged and repository `verify-release.ps1 -Scope Full`: 17 artifacts; `installers-SHA256SUMS` OK; 7 helpers match `installer-tools.json`; packaged tools contain the D-006 policy, G-004, G-005, restart, D-007 provisioning, `source_authority` status and D-008 named-account findings; the server executable has `--fingerprint-data`; `--schema-info`: compatible, 6 migrations; executables `2.0.0+b10dd50…`; installers unsigned |
| Not done | Signing, tagging, publishing (not authorized); native acceptance; FULL regression |

| Artifact | Size (bytes) | SHA-256 |
| --- | --- | --- |
| `installer\AuthLens-Server-2.0.0-Setup.exe` | 93,443,648 | `77150b1af65b58a8b28cee634dfe170139da1b47b57d712278fde567129b2510` |
| `installer\AuthLens-2.0.0-Setup.exe` (Desktop) | 93,426,737 | `0957cf29d8c465a0a052b58d454e44c97f2ea29e1deeb0b88e445557ae0e825a` |
| `server\AuthLens.Api.exe` | 123,342,439 | `54c7738a5488ecad8a99fc44cfe8f6b0030af0881f80642a05d58600fcb9f25c` |
| `desktop\AuthLens.exe` | 178,543,230 | `523820b8629e8ff892f58e7d5441daefa4f903c5ff2a85472f970f0a7e0bbc4a` |
| `build-manifest.json` | 5,933 | `676e2cbfb74ffe5ad6f9c5ccfc885559fb2b5178553220642327cb1e58e956a7` |
| `installer\installer-manifest.json` | 916 | `9962f6fe7192ae17e631867d96a17f13857cfcc2722635677ad8131feb7e32c5` |
| `installer\installer-tools-63434c46f2394313a1a700e08bceb60f\installer-tools.json` | 1,484 | `f12bf1fb13e605046cf58aef70190dc6ceeb6ce639a23709e1f76b4818a650c7` |

**Acceptance to run on RC5** (it replaces RC4 for all of these): A1 against this record; B13 (terminal and interrupted state) and both
B14 groups with the WP21 harness; B17 Lifecycle (upgrade RC3-VM130 to RC5, repair) including the D-007 check (`source_authority: present`
after the upgrade) and AuditAcl named-account reporting; B11, B12, B15, B16, T-001; C11 to C14; D2 to D7, D12 and D3 (local, same-host UNC,
remote SMB); F1 to F10 including BUG-01 to BUG-10 and the BUG-04 inactivity warning with real sessions.

**Browser suite state (source level).** In the affected set of 19 spec files (131 tests) 113 passed; 3 failures came from this round's
intentional behaviour changes and their specs were updated (BUG-01 toggle in `sod-assignment-decisions`, BUG-08 in `investigation-ux` and
`global-navigation`, all passing afterwards); the other 15 (`investigation-ux` visual and import-source tests, `live-filters-polish`,
`navigation-modules` data-source focus tests, `startup-reliability` revision tests) fail identically on the unmodified RC4 frontend
(`ab30b0b`) on this host, so they predate this round. They are open test or product findings to resolve before FULL.

### RC4 build record

| Item | Value |
| --- | --- |
| Source commit | `37eadd529ba81bf3a3602d7352128ab5de8497e7` on `experiment/dotnet-backend` (pushed; working tree clean before the build) |
| Build | `Import-Module .\backend\scripts\deploy\AuthLens.Deploy.psm1 -Force; .\build.ps1 -OutputRoot C:\AuthLens -TestFilter (Get-ALTestFilter focused)` on VM130 from `C:\Users\arkasa\Git\AuthLens`; UTC `2026-11-25T08:07:58.1944720Z`; win-x64; .NET SDK 10.0.404, Node.js 24.22.3, npm 11.19.1, Windows PowerShell 5.1.26100.9818 |
| Run directory | `C:\AuthLens\AuthLens-2.0.0-2026-11-25_0807-37eadd5` with `build\AuthLens-2.0.0-20261125-080758-37eadd5-win-x64`, `installer\`, `build-summary.json` (status `passed`), `build.log` |
| Tests run by the build | Standard focused filter (14 classes): **151 passed, 0 failed, 0 skipped** |
| Build verification (`build-summary.json`) | installers, secrets (secret scan), branding and release: all `true` |
| Agent verification (read-only, 2026-11-25) | Manifest product AuthLens, version 2.0.0, file version 2.0.0.0, commit `37eadd5…`, not dirty, win-x64; all 32 artifacts in `build-summary.json` match size and SHA-256; packaged and repository `verify-release.ps1 -Scope Full`: 17 artifacts verified; `installers-SHA256SUMS` OK for both installers; 7 packaged helpers match `installer-tools.json`; the packaged tools contain the D-006 policy, G-004 audit, G-005 reconciliation and restart; `--schema-info` on an empty folder: compatible, 6 known migrations; executables report `2.0.0+37eadd5…`; installers unsigned, ProductVersion 2.0.0 |
| Packaged tools | `installer\installer-tools-c50faa4915564d788c81dd0a4ce54271`, `installer-tools.json` SHA-256 `25e49fd4dc85a43d594bd8746069dd89f16da59645816a110bc57490003a6f20` |
| Not done | Signing, tagging, publishing (not authorized); native acceptance; FULL regression |

| Artifact | Size (bytes) | SHA-256 |
| --- | --- | --- |
| `installer\AuthLens-Server-2.0.0-Setup.exe` | 93,446,379 | `c0a93d7542a7b8136d9d90a529d14c05a0d90ad8a30ae23c31c1a0e74fb0156a` |
| `installer\AuthLens-2.0.0-Setup.exe` (Desktop) | 93,408,097 | `d052972824abff450b6a36918604b29cbdcecb33ec09595215fb07e55a8b4b66` |
| `server\AuthLens.Api.exe` | 123,317,863 | `941722a823321f5c327218e7484173af498d6e9995713f2f65c8b5be51bcee71` |
| `desktop\AuthLens.exe` | 178,518,654 | `85f2ca1831014a3a45cc73c3a5e8b107626d14a179a90d5601aac8177b305223` |
| `build-manifest.json` | 5,933 | `74f07479de9a9763a80f719dda286c853eacf9202c8e86bee0a2b402adc27185` |
| `installer\installer-manifest.json` | 916 | `a1be5e99005e995dd7964b32411afefd108a2c031639924dd4d850626d55086a` |

Earlier run directories (`…_0948-8ec7f77`, `…_1815-c780ff6` RC1, `…_1926-af744c9` RC2, `…_2021-19a1113` RC3-VM130) are unchanged.

### RC2 build record

| Item | Value |
| --- | --- |
| Source commit | `af744c9f807a7191213b75cec86ba34c6eb1f3f5` on `experiment/dotnet-backend` (manifest `source_dirty: false`) |
| Build directory | `C:\AuthLens\AuthLens-2.0.0-2026-11-24_1926-af744c9` on VM130 (relocated 2026-11-24 from a user-profile root; 32 build-summary artifacts and `verify-release.ps1` verified before and after; not committed) |
| Release folder | `build\AuthLens-2.0.0-20261124-192657-af744c9-win-x64`, built `2026-11-24T19:26:57Z`, win-x64 |
| Command | `.\build.ps1 -OutputRoot <RC2 build root> -TestFilter <focused>` (canonical build; installers built by it) |
| Tests run by the build | Same focused filter as RC1 (deployment focused classes plus `ServerSourcePolicyTests`, `DataSourcesTests`, `BackupCryptoTests`): **194 passed, 0 failed**. Not FULL |
| Verification | `build-summary.json` status `passed`; release, secrets, installers and branding `true`; `verify-release.ps1` (repository and packaged copy) exit 0, 17 artifacts; installer hashes equal `installers-SHA256SUMS` and `installer-manifest.json`; shipped `AuthLens.Deploy.psm1`, `Deploy-AuthLens.ps1` and `Service-Manager.ps1` equal the commit's sources |
| Focused Pester before the build (Windows PowerShell 5.1, Pester 5.9.1) | 20 deployment/installer suites: **255 passed, 0 failed** (includes `Packaged-Runtime`, `Server-NetworkChange`, `Server-CertificateReplacement`, `Service-Manager`, `InnoIsolation` compiling all installer variants) |
| Unsigned | Code signing is a separate authorized step |

| Artifact | Size (bytes) | SHA-256 |
| --- | --- | --- |
| `installer\AuthLens-Server-2.0.0-Setup.exe` | 93,410,825 | `ed0dd3cf194d7f9e1d5d3b37e63a0276b7f035827057eec7e24166472624d99b` |
| `installer\AuthLens-2.0.0-Setup.exe` (Desktop) | 93,406,953 | `311fd6d8a730baf45ae7dcf15e10348cbd60ff90c94ca7f16cee74028b3a457d` |
| `server\AuthLens.Api.exe` | 123,305,575 | `ca5af577d9fbd84cce6bfb1a1f112450bd9b8141adaaddee534d3e1a7cd8bf03` |
| `desktop\AuthLens.exe` | 178,506,366 | `c38bc1039bbbc262f833ee0beba304b07d5299735a56105025cd2634d2360e23` |
| `build-manifest.json` | 5,933 | `16c481948516af064dc5076337d5aab11be9c3f3c1f21d168d3f4b4d8aabe33a` |
| `SHA256SUMS` | 1,769 | `7c5fe599e8fa08cb3f24b463e7125b22676c519096479b387e76dad821686305` |

### RC3-VM130 build record

Reported by the operator from the VM130 build. The release and installers were produced by `build-release.ps1` and `build-installers.ps1`
invoked directly, not by `build.ps1`, so the run directory has **no `build-summary.json`** (not fabricated). Lower-case hashes below equal the
operator-reported upper-case values. Integrity evidence for this candidate: release manifest identity, the packaged and repository
`verify-release.ps1`, `SHA256SUMS`, `installers-SHA256SUMS`, `installer-manifest.json`, the `installer-tools.json` helper hashes and the five
recorded hashes.

| Item | Value |
| --- | --- |
| Source commit | `19a1113adffe780630b52edba8f1ee8dc70bc110` on `experiment/dotnet-backend` |
| Build | On VM130 with `build-release.ps1 -TestFilter (Get-ALTestFilter focused)` and `build-installers.ps1` (lower-level scripts; deviation from the `build.ps1` standard); UTC `2026-11-24T20:21:17.2986796Z`; win-x64; .NET SDK 10.0.404; Node.js 24.22.3 |
| Original output path | `C:\AuthLens-Acceptance\RC2-20261124-212116-19a1113` (non-canonical root and name; local time UTC+1) |
| Canonical path | `C:\AuthLens\AuthLens-2.0.0-2026-11-24_2021-19a1113` (the name `build.ps1` derives from the manifest identity), with `build\AuthLens-2.0.0-20261124-202117-19a1113-win-x64` and `installer\`. Already relocated by the operator; the original path no longer exists |
| Pre-check (agent, read-only, 2026-11-24T20:45Z, on VM130) | Batch 1 section A in self-check mode: all five recorded artifacts, `installers-SHA256SUMS`, `installer-manifest.json`, the seven packaged helpers, packaged and repository `verify-release.ps1` (17 artifacts) and the helpers' equality with the repository at an unchanged commit verified. This validates the batch; A1 itself is recorded from the operator run |
| Upgrade-readiness limitation | `Test-AuthLensUpgradeReadiness.ps1` requires `build-summary.json` (and a recovery report), which this manually orchestrated candidate lacks. Supported read-only substitute: the packaged `Install-AuthLens.ps1 -Mode Server -Operation Upgrade -PreflightOnly -Package <release>` plus the integrity checks above; the wrapper is not bypassed or fed fabricated metadata |
| Tests run by the build | Standard focused filter: **151 passed, 0 failed, 0 skipped** |
| Verification (operator-reported) | Secret scan 0 findings; release verification 17 artifacts; Server and Desktop publish, Server and Desktop installers passed; unsigned |

| Artifact | SHA-256 |
| --- | --- |
| `AuthLens-Server-2.0.0-Setup.exe` | `9718614ff1186ce597985cba88ad7967f8bfba8cca8d5b94107ef4e17e4fc84c` |
| `AuthLens-2.0.0-Setup.exe` (Desktop) | `305589c614cfaccba869bd9d8366b76885524e1468983bb367ddee0d2e558c48` |
| `server\AuthLens.Api.exe` | `7309a99f32bffe340a773e14baed35cf34df999a09083562f888caadcb067b6a` |
| `desktop\AuthLens.exe` | `6181981854527d41c9dec1a67880195cec78422780ab24170ac02465ff42f622` |
| `build-manifest.json` | `92858ab9348edb716ddda820e8a540dc06e5d3ff0bbd05548d21061f6211fec3` |

**Reconciliation with RC2 (`af744c9`):**

- `git diff af744c9 19a1113` changes only `docs/validation/ACCEPTANCE_TRACKER.md` and `docs/validation/WORK_PACKAGES.md`. Documentation is not a
  build input (the release `README.txt` comes from `backend/scripts/release-README.txt`, unchanged), so code, scripts, installer sources and
  packaged helpers are identical. Artifact hashes differ because every artifact embeds the commit and build time.
- Test selection: RC1/RC2 used the standard focused classes **plus** `ServerSourcePolicyTests`, `DataSourcesTests` and `BackupCryptoTests`
  (194 = 151 + 43). RC3-VM130 used the standard `Get-ALTestFilter focused` (151). The 43 tests of those three classes passed on identical source
  (RC2 build on the workstation) but were not run for this artifact; batch 2 runs them natively on VM130 against the RC3 build outputs, together
  with the focused Pester suites for the packaged runtime, network change and certificate replacement. These are test runs, not acceptance.
- Operator note: the source-commit guard in an earlier manual PowerShell sequence reported a mismatch while later commands continued.
  Operator batches now run as one unit whose guards throw (AGENTS.md).

### Build-root deviations (corrected)

| Candidate | Original location | Canonical location | Verification |
| --- | --- | --- | --- |
| RC1 `c780ff6` | `<user profile>\AuthLens-RC\…` | `C:\AuthLens\AuthLens-2.0.0-2026-11-24_1815-c780ff6` | 32 build-summary artifacts and `verify-release.ps1` exit 0, before and after the move (agent, 2026-11-24) |
| RC2 `af744c9` | `<user profile>\AuthLens-RC2\…` | `C:\AuthLens\AuthLens-2.0.0-2026-11-24_1926-af744c9` | Same, before and after |
| RC3-VM130 `19a1113` | `C:\AuthLens-Acceptance\RC2-20261124-212116-19a1113` | `C:\AuthLens\AuthLens-2.0.0-2026-11-24_2021-19a1113` | Moved by the operator; integrity re-verified by batch 1 |

An earlier run `C:\AuthLens\AuthLens-2.0.0-2026-11-24_0948-8ec7f77` (another session) is preserved untouched. From now on only `C:\AuthLens` is
used ([canonical Windows build](../deployment/WINDOWS_DEPLOYMENT.md#canonical-windows-build)).

**Environment correction.** The machine described in earlier reports as the "development workstation" is VM130 itself (`WINDOWS-VM`,
10.0.7.50, WORKGROUP) with the existing AuthLens 2.0.0-alpha.1 service running as `NT SERVICE\AuthLens` on port 18795. Earlier statements that
no AuthLens service existed on that host were wrong. The agent sessions did not install, stop, reconfigure or change that service, its
configuration, data, keys or firewall rules: their test runs used temporary Pester drives, the isolated browser test host on 127.0.0.1:18745,
and read-only service queries.

## Test environment

| Item | Value |
| --- | --- |
| VM | VM130 (`WINDOWS-VM`): Windows 11 Pro build 26300, WORKGROUP (not domain-joined), IPv4 10.0.7.50 (confirmed read-only by the agent; recorded again by batch 1). Repository `C:\Users\<operator>\Git\AuthLens` |
| Existing state | AuthLens 2.0.0 RC3-VM130 (`19a1113`) installed as a service (network mode, behind a trusted reverse proxy) with application data; port 18795 in use by it; journal terminal. Preserve its backups, keys and data. Independent recovery bundle `C:\AuthLens-Recovery\20261125T1218352809646Z-…` (verified, escrow verified, restore rehearsal passed) |
| Snapshot names | _to be recorded_ |
| Operator | _to be recorded_ |

## Stage prerequisites

| Stage | Needs | Does not need |
| --- | --- | --- |
| 1 Core installation | VM snapshot, local administrator, the copied build directory, ~2 GB free on `C:` | Domain, DNS, certificates, SMB, proxy, second VM |
| 2 Core application and data | Stage 1 passed; synthetic CSV set for every source; a second browser profile; a folder `D:\` or `C:\AuthLens-Private` for recovery copies; Desktop Edge on the VM | Domain, remote SMB, proxy (backup/restore within the same VM) |
| 3 Enterprise networking | Static private IP and DNS record; domain membership; lab PFX set (valid, renewed, wrong-name) whose SANs include every host used in C9; a client in the domain; a remote SMB share; a reverse-proxy host | — |
| 4 Lifecycle and recovery | A **second newer** candidate for upgrade (built later from a newer commit; RC1 is older than RC2 but has D-001 and must not be used); a second VM (or snapshot clone) for cross-instance restore; a synthetic SAP Lens 1 backup | — |

## Scenario results

Status values: Not run · Passed · Failed · Blocked (environment). Evidence names refer to files in the operator's evidence package.

| Stage | ID | Scenario | Status | Actual result | Evidence | Defects |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A1 | Candidate integrity | Not run | | | |
| 1 | B1 | Read-only network suggestions | Not run | | | |
| 1 | B2 | Fresh install, Local mode, review and progress | Not run | | | |
| 1 | B3 | Service registration, identity, startup, readiness, product identity | Not run | | | |
| 1 | C1 | Administrator activation and basic access | Not run | | | |
| 2 | C3 | Key not readable by the service | Not run | | | |
| 2 | C4 | GrantKeyAccess, permissions, traversal | Not run | | | |
| 2 | C5 | CreateKey through Service Manager | Not run | | | |
| 2 | C6 | Recovery-copy export and verification | Not run | | | |
| 2 | C2/F1 | Reviewer account and permissions | Not run | | | |
| 2 | D0 to D2, D4 to D6, D8 to D10 | Local sources for every type, browser upload, Static/Dynamic, refresh, failures, revocation, persistence | Not run | | | |
| 2 | E1, E2 | Encrypted backup, recovery-copy requirement | Not run | | | |
| 2 | F2 to F7 | Navigation, themes, Reviews SoD on/off, Account Review, organizational filters | Not run | | | |
| 3 | B4 | Corporate mode | Not run | | | |
| 3 | B5 | Reverse Proxy mode | Not run | | | |
| 3 | C8 | Certificate replacement and rollback | Not run | | | |
| 3 | C9 | Post-installation network change (Service Manager) | Not run | | | |
| 3 | C10 | Firewall, DNS, TLS, allowed hosts | Not run | | | |
| 3 | D3, D7 | Same-server and remote UNC, unavailable share | Not run | | | |
| 3 | D12 | Validation outcomes from the service (next candidate) | Not run | | | |
| 4 | B6 to B10 | Failed-install retry, upgrade, repair, interrupted deployment, cleanup | Not run | | | |
| 4 | E3 to E5 | Cross-instance restore, evidence integrity, SAP Lens backup migration | Not run | | | |
| 4 | F9 | Service restart and VM reboot | Not run | | | |

### RC4 native results on VM130 (2026-11-25)

Candidate RC4 `37eadd5` (run directory `C:\AuthLens\AuthLens-2.0.0-2026-11-25_0807-37eadd5`); installed baseline RC3-VM130 `19a1113` (not
upgraded); evidence `C:\AuthLens\acceptance\AuthLens-2.0.0-2026-11-25_0807-37eadd5\<scenario>`. Agent-run steps used a non-elevated session
unless stated; the operator ran the elevated read-only OP1 batch and the recovery capture. Statuses: PASS · FAIL · BLOCKED · NOT RUN · N/A.

| ID | Scope and context | Result | Evidence | Status |
| --- | --- | --- | --- | --- |
| A1 | RC4 artifact identity | All 32 artifacts match `build-summary.json`; both verifiers 17 artifacts at `37eadd5`; installer checksums OK; 7 helpers match; installers unsigned | `A1-verify\rc4-verify.txt`, `OP1\A1.txt` | PASS |
| B1 | Read-only network suggestions, RC4 tools | `10.0.7.50`, host `windows-vm`; nothing created under `C:\ProgramData\AuthLens` | `B1\` | PASS |
| B13 | Simulations on the installed terminal-journal state, RC4 packaged tools | 26/26 non-elevated and 26/26 elevated (original runner: exit, simulation fields and full state comparison per case); 26/26 again non-elevated with the WP21 harness asserting the exact reason, `simulation`, `changes_applied` and unchanged state. Interrupted-journal simulation (runbook B13 procedure on a `manual_recovery_required` install) not covered | `B13\`, `B13-elevated\`, `B13-wp21-nonelevated\results.json` | PASS (terminal state); interrupted state NOT RUN |
| B14 | Elevation refusals with `-Yes`, non-elevated, WP21 harness | 5/5 refused on the elevation gate (reason asserted; the approval reason forbidden), state unchanged | `B14-elevation-wp21\results.json` | PASS |
| B14 | Approval refusals without `-Yes`, elevated | Not run: needs the elevated `B14Approval` group (the original `B14\cases.json` mixed both and was never executed) | — | NOT RUN (operator) |
| B17 | Upgrade readiness and read-only upgrade preflight | Preflight exit 0 (OP1); readiness FAIL `protected_file_hash_mismatch` with the alpha-era bundle, then PASS twice with the new RC3 bundle (39 protected files; `upgrade_authorized: false`, `NO-GO`) | `OP1\B17-upgrade-preflight.*`, `B17-upgrade-readiness-recheck-*.txt` | PASS (readiness only) |
| B17 | Upgrade, repair and preservation | Not run: needs `-Operation Lifecycle` (snapshot attestation, operator authorization) | — | NOT RUN (operator) |
| WP22 | Isolated restore rehearsal of the RC3-VM130 bundle `20261125T1218352809646Z-…` | Archive verified with the copied key; actual restore activated in an owned loopback process (synthetic TLS, `--no-worker`); HTTPS, identity `19a1113` and frontend; integrity and foreign keys ok; 10 business/evidence tables and the accounts fingerprint identical across archive, restore and restart (1 user, 1 enabled administrator); active service (PID 152), configuration, certificate, key and archive unchanged | `WP22-restore-rehearsal\restore-result.json` | PASS |
| C12 | Certificate details and public export, RC4 server executable against the installed configuration | Identities `10.0.7.50`, `WINDOWS-VM`, `localhost` covered; public DER `.cer` without private key; second export refused, file unchanged | `C12\` | PASS (executable); installed Service Manager NOT RUN (RC3 installed; the build copy refuses without its installed tools, as designed) |
| D0 | Source authority folder | Absent on VM130 (alpha.1 install updated to RC3) | `D0\`, `WP23-source\Status.txt` | FAIL → D-007 |
| ACL | Named-account access to private material | `windows-vm\<operator>` explicit FullControl on `C:\ProgramData\AuthLens`, inherited by every private folder; RC4 AuditAcl `safe: true`; development source reports it (`named_principal_access: true`) | `phase1\AuditAcl.txt`, `WP23-source\AuditAcl.txt` | Finding → D-008 |
| B11, B12, B15, B16, T-001, C11, C13, C14 | Recovery, certificate, network, restart scenarios | Need interrupted or changed installation states, elevation and a retained snapshot | — | NOT RUN (operator) |
| D1–D12 | CSV and server sources through the installed service | Need an administrator sign-in on VM130 and source files; D-007 blocks server-source authorization on this installation until provisioned | — | BLOCKED |
| D3 remote | Remote SMB with the service identity | VM130 is a workgroup machine with no remote file server or domain computer account | — | BLOCKED (infrastructure) |
| F1–F10 | Functional acceptance in the installed UI | Need operator sign-in; source-level browser specs ran instead (not native acceptance) | — | NOT RUN |

### User feedback of 25 November 2026 (BUG-01 to BUG-10)

Source-level only (development source after RC4; browser specs against the isolated test host, not packaged native acceptance). Each item
needs native acceptance on a candidate that contains it (RC5).

| Item | Priority | Reproduction | Root cause | Resolution | Regression tests | Status |
| --- | --- | --- | --- | --- | --- | --- |
| BUG-01 Toggle review panel | Medium | Reproduced (source): row control only opened | `useSodReviewAction` exposed `open` only | Same control toggles (stable name, `aria-pressed`, icon/tooltip state); closing changes only the subject | `user-feedback-2026-11.spec.ts` BUG-01; `sod-evidence-modals.spec.ts` | Fixed (source) |
| BUG-02 Review from Release role details | High | Reproduced: plain identifier, no review action | Release drill table did not use the shared review action | **Review** per reviewable user opens the shared panel with the role highlighted; non-reviewable users show none | BUG-02 test | Fixed (source) |
| BUG-03 Functional Group navigation | Medium | Reproduced: groups were plain text | Dialog listed names only | Groups with an id open their member list (read-only without admin) | BUG-03 test | Fixed (source) |
| BUG-04 Inactivity timeout | High | Reproduced (source): `/api/auth/me` refresh every 30 s and every request moved the idle clock | No distinction between user activity and background reads; no warning | Passive reads, server timing and explicit continue, warning dialog, tab sync, cache clearing on expiry; server-enforced | `AccountsTests` (2 new), `session-timeout.spec.ts`, `session-timing.test.ts` | Fixed (source) |
| BUG-05 Personal theme | High | Not reproduced: already per user, `profile` permission, persistent | — | Verified; account-switching coverage added | `AccountsTests` (existing), `personal-preferences.spec.ts`, `session-timeout.spec.ts` | Verified (source) |
| BUG-06 Group cell width | Medium | Reproduced: fixed `width:17rem` and `min-width:18rem` | Fixed widths | Content-sized chips and column (max 20rem, labels max 14rem with tooltip) | BUG-06 assertion | Fixed (source) |
| BUG-07 Progress on profile | Medium | Reproduced: no progress outside the panel | — | Profile **Role review** from the same query and counting rule as the panel | BUG-07 test | Fixed (source) |
| BUG-08 Filter reset on navigation | Medium | Reproduced: pages stayed mounted with their filters | Kept-alive pages and history filters across main navigation | Main navigation is a page boundary (remount, clear temporary history filters); context links, Back/Forward and Saved Filters unaffected | BUG-08 test; navigation and filter specs | Fixed (source) |
| BUG-09 Sidebar horizontal scrollbar (reopened: username and role identifiers wrap, overflow and resize) | Medium | First round not reproduced (Role Lookup sidebar, 1440/1600 px). Reopened and reproduced with long synthetic role names: the role card (`div.role-entry`) scrolled sideways and the name left its box at 375 to 1280 px, and identifiers changed size while the filter sidebar opened or closed | `RoleIdentifier` scaled its font with a ResizeObserver and, below 9 px, marked itself `data-fit="overflow"`, which made the surrounding container scroll; the size was recomputed during each sidebar transition; the copy feedback took a full-width flex line and wrapped the row | One line inside the identifier box: fixed font size, `text-overflow: ellipsis` with the full name in the title, accessible name and copied value; copy and open icons never shrink; no container scrolling; copy feedback is an overlay. Tables and matrices keep their own scrolling | `role-codeblocks.spec.ts` (Role Lookup, Access Package, User Access, SoD at 375/800/1280 px; hover, focus and four sidebar toggles in light and dark; exact copy) | Fixed (source); Windows acceptance pending |
| BUG-10 Word wrapping | Medium | Reproduced by inspection: `overflow-wrap:anywhere` on labels | `anywhere` lowers min-content to one character | Labels use `break-word`; technical values keep `anywhere`; identifiers unchanged | BUG-10 assertion | Fixed (source) |

### RC6 mobile defects (WP29, BUG-011 and BUG-012)

Source-level only: Chromium touch emulation and narrow viewports against the isolated test host. **No iOS Safari acceptance has run**; desktop
WebKit or emulation is not evidence for iOS Safari. Native check: open Release Roles and a Settings select on a real iPhone (Safari), confirm
exactly one picker appears, and confirm the header is one row without clipped actions in portrait and landscape.

| Item | Reproduction | Root cause | Resolution | Regression tests | Status |
| --- | --- | --- | --- | --- | --- |
| BUG-011 Duplicate dropdown on iOS Safari | Reasoned from the code path; not reproducible without iOS Safari | Shared `Select` opened its custom popup on `mousedown`; iOS also shows the native picker for the touched `<select>`, so two lists appeared | Touch pointers (`pointerType` `touch`) leave the native picker alone and close the custom popup; mouse and keyboard are unchanged | `mobile-ui-wp29.spec.ts` (touch versus mouse), existing Select specs | Fixed (source), iOS pending |
| BUG-012 Mobile header and sticky areas | Reproduced: header wrapped to 116 px at 390 px | Brand and utilities wrapped onto two rows | One nowrap row below 768 px, brand ellipsized, 44 px touch targets kept, safe-area insets for the header and the Settings action bar | `mobile-ui-wp29.spec.ts` (≤ 64 px at 390/375/320, no horizontal scroll), `mobile-acceptance.spec.ts` touch targets | Fixed (source), iOS pending |

### RC6 Functional Group pill layout (BUG-013, P1, target 2.0.0)

Found during RC6 acceptance on DASH1: in the User directory and Account Review the Functional Group cell showed two stacked pills with the
**View groups** action drawn over them. Frontend-only; the RC6 backend already returns group id, name and status in `functional_groups` and
serves `/api/functional-groups/<id>/members` (no backend source change since `839123c`).

| Item | Root cause | Resolution | Regression tests | Status |
| --- | --- | --- | --- | --- |
| BUG-013 Functional Group pills overlap | `.fg-chip-stack` was a CSS grid whose auto track had the min-content of the nowrap label (up to 14rem), so it could not shrink inside the bounded cell; the two stacked pills overflowed and the ghost **View groups** button was laid over them | `Shared/FunctionalGroupPills`: one nowrap line, the first group as a named pill (ellipsis, full name in title and accessible name) that opens its member list, then `+X` (X = remaining groups) that never shrinks and opens the full list; 0 groups shows `Unassigned`; no fixed column width | `user-directory-scope.spec.ts` (0, 1, 2, 3, 5 groups, long name, narrow column, 390/1280 px, light/dark, keyboard and dialogs), `functional-groups.spec.ts` (User directory and Account Review), `user-feedback-2026-11.spec.ts` (BUG-03/BUG-06) | Fixed (source). Browser: the three specs passed 21/23, the two 390 px cases failed because the named pill was scrolled under the sticky username column (focus obscured); fixed with `scroll-padding-inline-start` on the table, then `user-directory-scope.spec.ts` 6/6. DASH1 recheck with RC7 |

Pills stay 28 px high (below the 44 px touch target guidance); no real iPhone check has run.

### Position Changes page and a pre-existing Account Review defect (after RC6)

| Item | Finding | Resolution | Tests | Status |
| --- | --- | --- | --- | --- |
| Position Changes page | The priority table took most of Account Review | Dedicated User Access page reusing the Account Review rows, decisions and dialog; Account Review keeps the metric, which opens the page | `PositionChangeTests` (filters, overlapping counts, shared decision, validation), Account Review classes 18/18; `position-changes.spec.ts`, `account-review-refinement.spec.ts` (tile navigation instead of filtering), navigation specs | Implemented (source) |
| Account Review *Review decision* filter returns no accounts | Reproduced at HEAD before the Position Changes change: `account-review-completed.spec.ts:35` and `account-review-refinement.spec.ts:625` fail identically | Root cause (COR-2): the shared population resolver has a `review_states` governance dimension (pending/completed); Account Review forwarded its decision filter of the same name, so the population was empty. The decision filter is no longer forwarded; decisions, history and other resolver dimensions are unchanged | `AccountReviewTests` (single, multiple and completed decisions), the two browser specs | Fixed (source); Windows acceptance pending |
| Stale browser expectations found during the BUG-09 Level 2 run | Classified against code and history and handled in COR-T, COR-1 and NAV-1/4/6/7 | Obsolete expectations rewritten to the current behaviour (drawer and Settings helpers, behavioural instead of count assertions); the Compare Users column width was an application defect (COR-1, fixed); the *Saved filters* case was a stale locator, not order dependence | The corrected specs | Fixed (source) |
| Further browser failures that predate the navigation work | 38 tests failed identically at HEAD `f63ee31` (before NAV-1); two (`access-investigation` :35 and :152) pass since NAV-1/NAV-2 corrected them. The other 36 are classified one by one in [pre-existing browser failures](#pre-existing-browser-failures-classified-2026-11-27) | Resolved in TS-1 (pre-release test stabilization): 34 obsolete expectations or test defects corrected without weakening assertions, one export-scope question decided and implemented (#35), the remaining one verified as current behaviour; see [TS-1 resolution](#ts-1-resolution-2026-11-27) | Level 2 of the affected spec files (TS-1) | **Resolved (TS-1)** |

### Pre-existing browser failures, classified (2026-11-27)

Each test failed at HEAD `f63ee31` and still fails after NAV-1 to NAV-8 with the same cause; the classification comes from the failure detail and
the git history. *Obsolete* means the test predates an intentional, documented change and needs rewriting to the current behaviour (no
assertion weakened); *unconfirmed* needs a focused investigation before it is changed. None is fixed here.

| # | Test | Failure | Class | Evidence |
| --- | --- | --- | --- | --- |
| 1-2 | `navigation-a11y.spec.ts:117` User Directory keyboard order at 375 and 800 px | Clicks the main-navigation *Users* link, which is in the drawer below 1024 px | Obsolete expectation (navigation) | Drawer since `bb3bceb`; the shared `goTo` helper handles it |
| 3-4 | `navigation-a11y.spec.ts:117` at 1280 and 1600 px | Tab order: *Exact usernames* now precedes *Search users*, the test expects *Show expired assignments* there | Probably an obsolete expectation (sidebar control order) | The exact-usernames filter was added to the shared sidebar later; that its DOM order equals its visual order still needs to be checked before the expected order is rewritten |
| 5 | `navigation-a11y.spec.ts:201` SoD secondary navigation icons | Expects 7 SoD view links, there are 4 | Obsolete expectation (page structure) | Review pages moved to Reviews in `e457ab6` |
| 6-9 | `stabilization.spec.ts:92` visual at 375 and 800 px (light, dark) | Clicks the main-navigation *Role Lookup* link below 1024 px | Obsolete expectation (navigation) | Drawer since `bb3bceb` |
| 10 | `stabilization.spec.ts:63` review validity and Release Access view | Looks for an *Account Review* link on the Users page | Obsolete expectation on current code (page structure) | Account Review is a Reviews page (NAV-3); the cause of its earlier failure at HEAD was not recorded separately |
| 11-14 | `ui-consistency.spec.ts:19` at 375 and 800 px (light, dark) | Clicks the main-navigation *Users* link below 1024 px | Obsolete expectation (navigation) | Drawer since `bb3bceb` |
| 15-16 | `user-role-export.spec.ts:85` at 800 px (light, dark) | Clicks the main-navigation *Users* link below 1024 px | Obsolete expectation (navigation) | Drawer since `bb3bceb` |
| 17-18 | `design-system.spec.ts:348` component contracts at 375 px (light, dark) | Clicks the *Component Library* Settings tab, which is in the Settings sections drawer below 768 px | Obsolete expectation (Settings navigation) | Settings drawer since `61c4830`; `selectSettingsSection` exists |
| 19-20 | `design-system.spec.ts:462` import settings at 375 px (light, dark) | Looks for an *About AuthLens* tab below 768 px | Obsolete expectation (Settings navigation) | Settings drawer since `61c4830` |
| 21-24 | `design-system.spec.ts:462` import settings at 800 and 1280 px (light, dark) | The *Advanced server source path* disclosure of the Role Catalogue source is not found | Unconfirmed: probably an obsolete expectation of the source panel | The Data Sources panel was reworked (`555293c` server CSV refresh workflows); needs a check that the path editing it covered still exists |
| 25 | `investigation-tools.spec.ts:649` visual at 375 px | Clicks the *Data Sources* Settings tab below 768 px | Obsolete expectation (Settings navigation) | Settings drawer since `61c4830` |
| 26-27 | `refinement-27.spec.ts:85` visual at 375 px (light, dark) | Clicks the *Appearance & Branding* Settings tab below 768 px | Obsolete expectation (Settings navigation) | Settings drawer since `61c4830` |
| 28 | `refinement-round2.spec.ts:82` visual at 375 px | Clicks the *Health & Diagnostics* Settings tab below 768 px | Obsolete expectation (Settings navigation) | Settings drawer since `61c4830` |
| 29 | `bulk-group-assignment.spec.ts:24` | Expects the assigned group name in the user row; the row shows the first group as a pill and `+1` | Obsolete expectation (cell design) | BUG-013 one-pill design (`5281b62`): further groups are behind `+X` |
| 30 | `loading-consolidation.spec.ts:398` | Expects the User Access search to survive leaving through main navigation | Obsolete expectation (page boundary) | BUG-08: main navigation is a page boundary; Back restores the earlier entry |
| 31 | `refinement-27.spec.ts:92` profile match placement | Reads the fifth table cell, which is now *AD account status* (`Not recorded`), not the validity | Obsolete expectation (column order) | Account Review columns are configurable and were reordered; the test addresses cells by position |
| 32 | `investigation-tools.spec.ts:577` Role Lookup saved filters | *Clear filters* in the sidebar header is covered by the still open *roles saved filters* popover | Test defect (the test does not close the popover); possible usability defect | The popover is non-modal and overlaps the sidebar header; the overlap should be reviewed |
| 33 | `investigation-tools.spec.ts:304` saved filters lifecycle | No *Delete* button in the saved filter dialog | Unconfirmed: obsolete label or application defect | Its failure leaves saved filters behind, which makes `design-system.spec.ts:497` (empty saved filters) fail when it runs later (order dependence) |
| 34 | `refinement-27.spec.ts:16` catalogue search order | The transaction field is not left of the name field (both at x 37) | Unconfirmed: layout change or visual-order defect | Role Lookup search controls were rearranged; DOM and visual order need checking against the keyboard order rule |
| 35 | `refinement-round2.spec.ts:136` directory export of filtered users (resolved by #35, see TS-1) | Expects all 5 assignments of the matched user, gets 1 (only the matching assignment) | **Possible application defect** (export scope) or an unrecorded scope decision | The User Directory CSV now limits rows to the role-filter scope (`ExportRoleScope`); Task 31 required every assignment of a filtered user. Needs a product decision |
| 36 | `status-consistency-r6.spec.ts:30` | Looks for a *Review Periods* link where it no longer is | Obsolete expectation (page structure) | Review Periods is a Reviews page (`e457ab6`) |

Flaky or order-dependent outside this list: `design-system.spec.ts:497` (order dependence on #33, passes alone);
`data-aware-ux.spec.ts:186` stale desktop session (failed once, passed on every rerun).

### TS-1 resolution (2026-11-27)

Baseline `bd0b732`. Every correction was checked against the application before an assertion changed; DOM, visual and keyboard order were
measured before the order assertions were rewritten (temporary measurement specs, removed). No retry, delay or weaker assertion was added.

| # | Resolution | Fix |
| --- | --- | --- |
| 1-2, 6-9, 11-16 | Obsolete expectation: main-navigation links are in the drawer below 1024 px | Tests use the shared `goTo`, `openFilters` and `closeFilters` helpers |
| 3-4 | Obsolete expectation; DOM, visual and Tab order measured and equal (Saved filters, search, Exact usernames, the directory filters, then the role and transaction filters) | The expected Tab sequence is the measured one; the backward sequence is checked too |
| 5 | Obsolete expectation | The SoD view links are asserted by name (Overview, Risk Matrix, Activity Matrix, Access Explorer), not by count |
| 10, 36 | Obsolete expectation: Account Review and Review Periods are Reviews pages | `goTo` to the Reviews page |
| 17-20, 25-28 | Obsolete expectation: Settings sections are in the sections drawer below 768 px | `selectSettingsSection` (also in the local helper of `refinement-27`); the section order check reads the drawer list at 375 px |
| 21-24 | Confirmed obsolete expectation: WP33 (`906f16e`) replaced the collapsed *Advanced server source path* with the directly shown path field | The test asserts the disclosure is gone and keeps the field width and no-horizontal-scroll checks |
| 29 | Obsolete expectation (BUG-013 one-pill cell) | Membership is read from the `+X` list of each user, which must contain both groups |
| 30 | Obsolete expectation (BUG-08 page boundary, [navigation](../architecture/NAVIGATION.md#filter-lifecycle-at-page-boundaries-bug-08-after-rc4)) | Asserts that the Dashboard action left comparison mode and that a main-navigation return opens Users fresh |
| 31 | Test defect (cell addressed by position) | The validity cell is found through its column header (`data-column-index`); same fix in `stabilization.spec.ts:63` |
| 32 | Test defect; **not** a usability defect. Measured: after *Save as new* the popover grows (238 to 420 px with Update, Rename and Delete) and flips above its trigger, staying anchored; it then covers the sidebar header. It is non-modal, closes on Escape and outside click and contains its own *Clear filters* | The test closes the popover (Escape) before using the sidebar *Clear* |
| 33 | Obsolete expectation, not an application defect: *Delete* acts on the chosen saved filter, and a main-navigation return opens the page fresh with none chosen (BUG-08) | The test asserts Delete is absent without a choice, chooses the filter, then deletes it |
| 34 | Obsolete expectation: the Role Lookup controls are stacked in the shared filter sidebar | Vertical order = DOM order = Tab order is asserted (role search above the include and exclude transaction fields; Tab from include reaches exclude) |
| 35 | Product decision (2026-11-27): both export scopes, default *Matching role assignments*; implemented as #35 ([User Access](../features/USER_ACCESS.md#directory-assignment-csv-export)) | The Task 31 test chooses *All assignments for matching users* and also checks the default |
| Flaky `data-aware-ux.spec.ts:186` | Test defect, reproduced (1 of 5 with `--repeat-each 5`): the checks after *Refresh* were already true before the click, so they could pass before the refused write was sent | The test waits for the write and the rotated read; 5 of 5 afterwards |
| Order-dependent `design-system.spec.ts:497` | Test isolation defect: it required globally empty saved filters, which configuration reset keeps | Compared with the saved filters at the test's own start (plus the existing no-write check) |

Application change found on the way: the User Directory report in Reports offered no columns or preview although its endpoint validates the
assignment columns; the report catalogue now lists them (`ReportsTests`).

Validation: Level 2 browser, the 14 affected spec files in one process (`navigation-a11y`, `stabilization`, `ui-consistency`, `user-role-export`, `design-system`, `investigation-tools`, `refinement-27`, `refinement-round2`, `bulk-group-assignment`, `loading-consolidation`, `status-consistency-r6`, `reports`, `user-directory-scope`, `data-aware-ux`): 166 passed, 0 failed (21.5 min); Level 3 `data-aware-ux.spec.ts:186` `--repeat-each 5`: 5 of 5. Backend: `UserRoleExportScopeTests`, `AccessExportTests`, `AccessTests`, `ReportsTests`, `AccountsTests`, `DataSourcesTests`, `FunctionalGroupTests`, `PositionChangeTests`, `UnicodeTests`, `V1DataMigrationTests`: all passed. Type check, ESLint of the changed files, `check-docs`, `check-secrets`, `check-structure`, `git diff --check`: passed. FULL regression not run.

### FULL regression of `de71c0b` and FULL-FIX-01 (2026-11-27)

**FULL result: FAILED** (recorded as run; not changed by the later targeted results). Windows FULL validation of `de71c0b` on
`experiment/dotnet-backend`, evidence `C:\AuthLens\Validation\2.0.0\20261127-081117-de71c0b` (`summary.json`, `21-browser-full.log`,
`browser-results`): 20 of 21 stages passed; .NET 581 passed, 0 failed; Pester 640 passed, 0 failed, 12 skipped; Playwright 938 passed,
23 failed of 961 (2 h 37 min). The evidence was read, not modified.

FULL-FIX-01 resolved the 23 browser failures. Each was checked against the failure detail, the page snapshot and the git history before an
assertion changed; no timeout, sleep, retry, skip or weaker assertion was added. No application defect caused any of them.

| # | Test | Class | Root cause | Correction |
| --- | --- | --- | --- | --- |
| 1 | `enterprise.spec.ts:9` identity, logo storage, persisted theme, backup/restore | Obsolete test contract | The *Theme* control is *Application default theme* since `0817d57` (personal themes) | Selector renamed; the persisted theme, logo storage and backup/restore assertions pass unchanged |
| 2 | `refinement-r2.spec.ts:240` Data Sources records | Environment / localization | The application renders counts with `toLocaleString()` in the browser's locale; the FULL host groups thousands with a non-breaking space (`5 120`), the test hard-coded `5,120` | Expected text formatted by the page (`localeNumber` in `support.ts`); passes under nb-NO, en-US and de-CH |
| 3 | `release-roles.spec.ts:239` SAP User Group multi-select | Test synchronization defect | The first table read ran before the first response (0 roles) | Waits for the loaded table and reads settled results (`settledRoles`); fixture, PR/PO filter and strategy-key matrix unchanged |
| 4 | `settings-r2.spec.ts:48` Component Library tab strip (375 px) | Obsolete test contract | Settings sections are a drawer below 768 px (`61c4830`) | `selectSettingsSection` |
| 5 | `settings-runtime-theme.spec.ts:12` feature cards at 375 px | Obsolete test contract | Same (local helper) | `selectSettingsSection` in the helper |
| 6 | `sod-analysis.spec.ts:42` conflict preview light 375 | Obsolete test contract | Main navigation is a drawer below 1024 px (`bb3bceb`) | `goTo` |
| 7-8 | `sod-catalogue.spec.ts:72`, `:163` light 375 | Obsolete test contract | Settings drawer below 768 px | `selectSettingsSection` in the local helper |
| 9-13 | `sod-integration.spec.ts:20` light 375/800/1280/1600, dark 1280 | Obsolete test contract | Work Queue and Review Periods are Reviews pages (heading *Reviews*, NAV-3), the review reports a Reports page (NAV-4); the test expected the SoD heading everywhere | Heading per module; the screenshot and no-overflow checks of every view stay. No secondary screenshot or artifact-path error was found |
| 14-15 | `sod-integration.spec.ts:26` main navigation at 375 and 414 px | Obsolete test contract | Below 1024 px the main navigation is the drawer; with SoD on there are six destinations, not five links | The drawer must offer Dashboard, Role Lookup and the Users, SoD, Reviews and Reports groups, with no clipped label, no drawer scroll and no page overflow |
| 16 | `sod-layout.spec.ts:179` review context bar | Obsolete test contract | Each module has its own view navigation (SoD views, Review views, Report views) | The context bar must sit beneath the navigation of its module on every SoD, Reviews and Reports page |
| 17 | `sod-metadata.spec.ts:285` SoD configuration at 375 px | Obsolete test contract | Settings drawer below 768 px | `selectSettingsSection` |
| 18 | `sod-periods-dialogs.spec.ts:64` Compare periods toolbar | Obsolete test contract | Review Periods is a Reviews page (`e457ab6`) | `goTo(page, 'Review Periods')` |
| 19 | `sod-risk-config-r6.spec.ts:15` new risk badge at 375 px | Obsolete test contract | Settings drawer below 768 px | `selectSettingsSection` |
| 20 | `sod-shared-filters.spec.ts:18` shared selections | Obsolete test contract | The SoD *Reviews* page is the Reviews *Work Queue* (NAV-3); the Reviews Overview has no filter sidebar | The selections are checked on Activity Matrix, Access Explorer and the Work Queue and again on the SoD Overview: shared selections survive SoD to Reviews and back; all persistence assertions kept |
| 21 | `sod-shared-filters.spec.ts:111` review context across pages | Obsolete test contract | After the Reviews pages the test looked for the SoD view links on a Reviews page | SoD views are reached through SoD, Reviews pages through Reviews; the context must stay selected on every page and page filters stay independent |
| 22 | `storage-upgrade.spec.ts:8` migration backup | Environment / localization | As #2 (`48 000` rows) | `localeNumber` |
| 23 | `ux.spec.ts:33` theme preview, presets, system appearance, cancel | Obsolete test contract | As #1 | Selector renamed; system appearance, custom preset persistence and cancel assertions pass unchanged |

Audit of the remaining suite: direct Settings tab clicks and main-navigation link clicks remain in about 40 other spec files, all of which
passed this FULL run because those calls run only at widths where the tabs and links exist (768 px and above for Settings, 1024 px and above
for the main navigation), where the shared helpers do the same; they are not obsolete and were not rewritten (no unrelated refactoring).
Hard-coded grouped numbers: only #2 and #22. Theme selector: only #1 and #23.

MW-1 (application defect, Release Access): the matrix used about half of the content width (1280 px: 464 of 944 px), because
`.release-matrices` was still the two-column grid of the earlier separate PR and PO matrices and the table did not fill its container.
Fix scoped to Release Access in `components.css` (one column, so the matrix container spans the content width; the table keeps its
compact content-sized columns, which `refinement-completion.spec.ts:79` requires, and scrolls inside the container only when they exceed
it); shared table components are unchanged (`ConfigurableTable` was not a cause). A first variant that stretched the table to the container
width broke that compact-column contract in Level 2 and was replaced. Reproduced on `de71c0b` by the new
`release-matrix-width.spec.ts` before the fix.

Validation: Level 1, the 23 failed tests with every width and theme variant (15 spec files, one process): 35 passed, 0 failed. Level 3 locale, `refinement-r2.spec.ts:240` and `storage-upgrade.spec.ts:8` under nb-NO, en-US and de-CH: 2 of 2 each. MW-1: `release-matrix-width.spec.ts` failed on `de71c0b` (reproduction), 20 of 20 after the fix. Level 2, the 15 affected spec files plus the Release Access matrix specs (`access-investigation`, `investigation-filter-refinement`, `investigation-ux`, `refinement-completion`, `refinement-27`, `refinement-round2`, `stabilization`): 237 passed, 1 failed (`refinement-completion.spec.ts:79`, the compact-column contract broken by the first MW-1 variant); after the corrected MW-1, the nine matrix spec files (with `release-roles` and `release-matrix-width`): 137 passed, 0 failed, 0 skipped. No backend or script changed, so no .NET or Pester run. Static: ESLint of the changed specs, `check-docs`, `check-secrets`, `check-structure`, `git diff --check` passed. FULL not rerun.

Next checkpoint recommended: the 15 corrected spec files and the Release Access matrix specs already passed at Level 2; before a merge,
one FULL browser run (the .NET and Pester FULL stages of `de71c0b` passed and no backend or script changed), subject to approval.

### CMP-01 Compare Users selection filters (2026-11-29)

Extended Compare Users user-selection filtering above User A and User B from a single Functional Group selector to three equally sized searchable controls (**SAP user group**, **Functional Group**, **Manager**) on one responsive row (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`), reusing `MultiSelectFilter`, `OrganizationFilter` (`hideEmptyNote`), `SAPUserSelector` (`selectedUser`), and `GET /api/access/users` (`groups`, `functional_groups`, `managers`, `limit=25`, AND across dimensions, OR within). One explanatory line and `Clear selection filters` sit beneath the row; empty selection populations show an inline status message; selected accounts stay visible and identifiable even when excluded from the filtered selection pool, and comparison results, sidebar filters and CSV exports are untouched.

Validation: `npm run check:types`, ESLint, `npm run test:unit` (53/53), `npm run build`, `check-docs.py`, `check-secrets.py`, `check-structure.py`, `git diff --check`; Playwright against the production frontend build on the disposable .NET host: `compare-users-selection-filters.spec.ts` 13/13 (375–1600 px, light/dark, individual/combined AND/empty/clear/preservation/export/missing managers), `filter-consistency.spec.ts` 2/2, `consolidated-refinement.spec.ts` 12/12, `refinement-completion.spec.ts` 15/15, `role-codeblocks.spec.ts` 13/13 (**55/55 passed**, 0 failed). FULL regression, release build and Windows acceptance not run.

### RC8 manual acceptance corrections (2026-11-28)

Phase 1 build and asset audit before changing code: `C:\AuthLens\Build\2.0.0\2026-11-27_1859-c5cafff\server\AuthLens.Api.exe` (SHA-256 `8b89fbac...`), `desktop\AuthLens.exe`, `C:\AuthLens\Packages\AuthLens-2.0.0-2026-11-27_1859-c5cafff.zip` and the installed `C:\ProgramData\AuthLens\releases\current\server\AuthLens.Api.exe` (upgraded from `839123c` at `2026-11-28T09:28Z`) all embed the `c5cafff` frontend (`index-7vSI-DiE.js` / `index-DaqZeIVm.css`), which already included `Find a filter...`, `filter-section-toggle` and `data-wrap="text"`. By contrast, the earlier RC7 build `2026-11-27_1224-6da63a0` (`index-Bn4st11D.js`) predated TBL-01–05/FLT-01–03, so an un-upgraded host or pre-upgrade browser tab would display the old filter panel. Independently of build/caching state, auditing the actual rendered `c5cafff` routes identified real defects in both table cell spacing and filter standard integration, corrected below. Status: implemented on `experiment/dotnet-backend`; Level 1–2 validation passed; FULL regression, release build and Windows acceptance not run (not authorized).

| Item | Finding / requirement | Root cause and implementation | Status |
| --- | --- | --- | --- |
| TBL-06 Table cell spacing and long-text containment | Adjacent columns (Previous position, Current position, Priority, Review status) had tight separation (24 px total from `padding: var(--space-3)`), narrow `15rem` wrapped columns (`132 px` value track inside `4.75rem` label grid), redundant tooltips on wrapped position values, and uncontained long-text columns on Account Review and SoD Conflicts | Shared spacing tokens (`--table-cell-pad-x: var(--space-4)`, `--table-cell-compact-pad-x: var(--space-4)`, 32 px nominal inter-column separation) with `box-sizing: border-box` header/body alignment across `.access-table`, `.comparison-table` and `.ui-data-table` (compact `.release-matrix` and `.matrix-grid` sizing untouched). `[data-wrap="text"]` widened to `18rem`–`26rem` with `max-width: 100%; min-width: 0` on direct children; `.position-cell` uses `5.25rem minmax(0, 1fr)` without redundant `title` attributes; Account Review `Review classification & evidence`, review dialog comparison and SoD Conflicts `Risk` adopt `data-wrap="text"`. Previous tests checked bounding-box containment only and did not assert cell padding, inter-column content gap or header/body alignment | Fixed (application) |
| FLT-04 Complete filter standard integration | On `c5cafff`, `Saved Filters` was rendered as a collapsible `FilterSection` ahead of `Release classification`; Release Access lacked separate `Search` and `Organization` groups; Reviews Overview, Work Queue, Bulk Review and Remediation all shared `workspace="sod_queue"`; Bulk Review `Advanced role matching` used raw `<details>`; expansion keys were browser-only rather than per-user and per-workspace; single-select `Combobox` values (`PR/PO`, `Release username`, `Release role name`), `Include completed reviews` and `Role categories` were not counted as active filters; Dashboard placed `Exact usernames` inside `Organization` | `SavedFilters` moved to a dedicated `FilterLayout` `utility` slot above the first group across all workspaces; Release Access groups ordered **Release Classification** (PR/PO, Release SAP user group, Release area, Release group, Release strategy) → **Assignment** → **Search** → **Population** (collapsed) → **Organization** (collapsed); `FilterLayout` keys section preferences by user and workspace (`authlens.filter-sections.<user-scope>.<workspace>`); `SodFilters` accepts distinct `workspace` keys (`reviews-overview`, `sod-work-queue`, `sod-bulk-review`, `sod-remediation`); Bulk Review `Advanced role matching` uses `FilterSection` with restored-mode auto-reveal; `Combobox` sets `data-filter-active`, Account Review checkbox sets `data-filter-active`, Role Lookup passes `active={activeModules.length}`, `FIELD_ALIASES` expanded, Dashboard `Exact usernames` moved into `Population`. Previous tests (`release-roles.spec.ts`, `sod-layout.spec.ts`, `filter-panels.spec.ts`) codified `Saved Filters` as the first section and did not test single-select active counts or Reviews workspace isolation | Fixed (application) |

Validation: production frontend build (`npm run build`), `npm run check:types`, ESLint on all changed files, `npm run test:unit`; Playwright against the production build on the disposable .NET host: `filter-panels.spec.ts` 15/15 (375–1600 px, light/dark, open/closed sidebar), `position-changes.spec.ts` 13/13 (TBL-06 geometry/padding/gap/alignment/scroll across 375–1600 px, light/dark), `table-standards.spec.ts` 13/13, `table-top-scrollbar.spec.ts` 13/13, `table-page-size.spec.ts` 2/2, `release-matrix-width.spec.ts` 20/20, `release-roles.spec.ts` 13/13, `sod-layout.spec.ts` 16/16, `filter-consistency.spec.ts` 2/2, `sod-complete-bulk.spec.ts` 9/9, `navigation-a11y.spec.ts` 13/13, `dashboard-filters.spec.ts` 6/6, `account-review-completed.spec.ts` 3/3, `consolidated-refinement.spec.ts` 12/12 (**150/150 passed**, 0 failed). Static checks: `check-docs.py`, `check-secrets.py`, `check-structure.py`, `git diff --check`. FULL regression, release candidate build and Windows acceptance not run.

### RC7 table and filter standardization (2026-11-27)

RC7 manual acceptance found a table layout defect (Position Changes) and requested shared table and filter usability standards. Status:
implemented in source on `experiment/dotnet-backend`, targeted validation below; not part of RC7 and not in any package; FULL not run.

| Item | Finding / requirement | Root cause and implementation | Status |
| --- | --- | --- | --- |
| TBL-01 Position Changes overflow (RC7 manual acceptance) | Previous and Current position overlapped Priority and Review status | The position values sat in a grid track `minmax(0,1fr)` inside a `ConfigurableTable` with one-line values, so their minimum width was 0 while the text could not wrap (measured: 17 px wide, 475 px of content). Long-text columns now declare `data-wrap="text"` (15rem minimum, wrapping inside it); `.access-table` became the containing block of absolutely positioned content, which had widened the page once the table scrolled (found by the new test). Audit: no other table showed content beyond its cell (15 table pages, 1280 and 800 px) | Fixed (application) |
| TBL-02 Sticky top horizontal scrollbar | Scroll sideways without scrolling to the table end | `TableRegion`: sticky head (table toolbar, then a mirrored scrollbar) above the table, beneath the application header or the top of a scrolling dialog; shown only on overflow; replaces the bottom scrollbar ([components](../architecture/COMPONENTS.md#tables-and-filter-panels-tbl-and-flt)). Found on the way: in a scrolling dialog the head first used the page header offset and covered rows; it now sticks to the container | Implemented |
| TBL-03 Results per page | 10, 25, 50, 100, 250; default 25; persisted per table | `usePageSize` and `PageSizeControl` in the table toolbar on nine result tables; server pages up to 250 rows (approved AuthLens extension of the v1 cap of 100); Release Access moved from 10, 20, 50, 100 with 20 to the standard. Exceptions (matrices, previews, evidence lists, the refresh change report's v1 model) are documented | Implemented |
| TBL-04 Field terminology | One label per field across modules | `lib/fieldLabels` and [terminology](../architecture/TERMINOLOGY.md); stable column keys keep saved column preferences; CSV headers unchanged (no export-header change made; aligning them needs approval) | Implemented |
| TBL-05 Frozen SAP username column | First SAP username column stays visible | `ConfigurableTable` freezes a first visible column labelled *SAP username* (opaque, separated, stacking below sticky headers) | Implemented |
| FLT-01 Filter organization | Search, Population, Organization, Access, page groups; Release Access exception | Groups reordered on eight workspaces; Release classification first with PR/PO first | Implemented |
| FLT-02 Collapsible sections | Accessible, persisted per workspace, active counts, reveal of restored filters | `FilterSection` disclosure, Expand all / Collapse all, `authlens.filter-sections.<workspace>`; default expansion per workspace in [components](../architecture/COMPONENTS.md#tables-and-filter-panels-tbl-and-flt) | Implemented |
| FLT-03 Filter discovery | Find filter controls without touching the data | *Find a filter...*: labels, section names and aliases; no request, no value change | Implemented |

Validation: Level 1 per package: TBL-01 `position-changes.spec.ts` 13/13; TBL-02 `table-top-scrollbar.spec.ts` 13/13; TBL-04/05 `table-standards.spec.ts` 13/13; TBL-03 `table-page-size.spec.ts` 2/2 and the Release Access pagination test; MW-1 `release-matrix-width.spec.ts` 20/20 after the table frame; FLT `filter-panels.spec.ts` 6/6. Backend (page cap): `AccessTests`, `AccountReviewTests`, `ReportsTests`, `SodPeriodsTests`, `SodAnalysisTests`, `FunctionalGroupTests`, `PositionChangeTests` and the other classes that page tables, 99/99. Level 2, 65 affected spec files in one process: 564 passed, 18 failed (1.6 h); the 18 were test contracts made obsolete by the new standards (collapsed secondary groups, the 25-row default where a test assumed 50, the rows-per-page selector now in the table toolbar, the canonical labels, *Expand all* names shared with page controls, the keyboard order with group headers), corrected without weakening assertions, plus one measurement race. Rerun of the 12 affected files: 110 passed, 2 failed, both then corrected (3/3); Level 3 `refinement-27.spec.ts` `--repeat-each 3`: 48/48. Static: type check, ESLint of `src` and `tests`, frontend unit tests, `check-docs`, `check-secrets`, `check-structure`, `git diff --check`: passed. FULL not run.

### RC7 build preparation (Windows release build of `7e5a6e7`)

| Item | Root cause | Resolution | Tests | Status |
| --- | --- | --- | --- | --- |
| `build.ps1` failed in a clean detached-HEAD worktree (line 21, `InvokeMethodOnNull`) | `git branch --show-current` prints nothing for a detached HEAD, and `.Trim()` was called on null; `build-release.ps1` records `rev-parse --abbrev-ref HEAD` (`HEAD`), so the two identities would also have disagreed | `Get-AuthLensBranch` (Build-Workflow.ps1) reads the same `rev-parse --abbrev-ref HEAD` as the manifest and refuses an unidentifiable HEAD; dirty-tree refusal unchanged | Pester `Artifact-Layout.Tests.ps1` (real Git repository: branch, detached, dirty, not a repository) 37/37 | Fixed (source) |
| `SodRoutesTests.Read_routes_equal_python_v1` failed (population field) | The build used `7e5a6e7`, before the fix `c619224` (BUG-015 reported `population` on every matrix response) | `c619224` is in the branch; no further change | `SodRoutesTests`, heatmap and analysis tests 5/5 on the current code | Fixed; confirm in the next Windows build |

### RC6 scheduled refresh and source timestamps (no identifier assigned; target 2.0.0)

Reported from the installed Windows Server: daily 09:05 Europe/Oslo enabled, but the three upcoming runs and *Next run* showed *Not
available*, the outcome *Never*, the Dashboard *Last successful refresh: Not available*, and Role Catalogue (96 records, durable snapshot)
*Not yet loaded* / *Not yet checked*. Backend and frontend change; ships with RC7.

| Item | Finding | Resolution | Regression tests | Status |
| --- | --- | --- | --- | --- |
| Culture-dependent ISO timestamps | Confirmed in code and reproduced under .NET 10/ICU: `ToString("yyyy-MM-dd'T'HH:mm:ss...")` without a culture uses the regional time separator (`08.05.00` under da-DK, fi-FI). The UI shows *Not available* only when a value is present but unparseable (an absent `next_run` reads *Not scheduled*), so the reported screen matches this cause. Affected: scheduler runs and state (`V1RefreshSchedule.Iso`), source import/check stamps (`V1DataSources.Stamp`), refresh lifecycle, diagnostics, storage, backups, retention, data health, employee import, migration | Host runs culture-invariant (`AuthLensHost.UseInvariantCulture`, also Server and Desktop entry points); every custom format names `InvariantCulture`; `IsoTimestamp.Repair` reads earlier dotted values (scheduler state, diagnostics, dashboard) and the UI formatter accepts them | `RefreshTests` (da-DK formatting, repair, invariant host, Europe/Oslo daily with DST and three runs, runtime change, run-once, persisted state and restart, Dashboard and Diagnostics agreement, dotted state repaired, unusable schedules refused) 20/20; affected classes 170/170; `date-format.test.ts`; `scheduled-refresh.spec.ts` 4/4 | Fixed (source) |
| Did the scheduler run? | Not determinable from the report: with dotted timestamps the state file is discarded on read, so *Never* is shown whether or not a run happened; the schedule calculation itself works for Europe/Oslo on Windows | RC7 reads earlier state; the native check below establishes it | Windows procedure | Native pending |
| Silent failure | An enabled schedule that cannot be evaluated idled without a log entry | Logged once per definition; the status reports `error`, an enabled schedule without upcoming runs is never healthy; `scheduler_active` exposes `--no-worker` | `RefreshTests` | Fixed (source) |
| Unknown history | Not reproduced as a separate defect: with an active dataset the source reports its activation time; *Not yet loaded* came from an unparseable stored stamp | No fabricated timestamps; unchanged semantics of activation, check, attempt and refresh | — | Closed (explained) |

**Windows acceptance (after installing RC7; read-only first).** 1. Before the upgrade, record `Get-Content <data>\refresh-schedule.json`
and the Data Sources timestamps (dots between hours and minutes confirm the cause). 2. After the upgrade, Settings > Runtime & Scheduling
shows three upcoming runs and *Next run* as dates; earlier outcomes appear instead of *Never*. 3. Set the daily time 10 minutes ahead in
Europe/Oslo, Apply, and without a browser open wait past it: *Last attempted run* and *Last successful run* show that time; the Dashboard
*Last successful refresh* and each Dynamic source's *Last source attempt* update; Static sources are unchanged. 4. Restart the service: the
schedule and outcome remain. 5. Disable the schedule: no further run. Evidence: screenshots and the service log lines `Scheduled refresh
finished (status=...)`.

### RC6 SoD heatmap population (BUG-015, P1, target 2.0.0)

Found during RC6 acceptance on DASH1: with Functional Group *Controlling (7)* the SoD Overview reported 7 users with potential conflicts
while the **Conflicts by SAP User Group** heatmap still showed 249 distinct users. Backend and frontend change; ships with RC7.

| Item | Root cause | Resolution | Regression tests | Status |
| --- | --- | --- | --- | --- |
| BUG-015 Heatmap ignores the Overview filters | `SodGroupHeatmap` always requested `/api/sod/matrix/{kind}?group_by=group` and the CSV with `emptyFilters`, so it was global on every page, while the Overview key figures use `SubjectSelection` | New optional `population=overview` on `/api/sod/matrix/{kind}` and `/group-export`: the population is resolved by the same `SubjectSelection` call as `/api/sod/overview` and selects whole users after conflict evaluation (complete conflicts kept); without the parameter the routes are unchanged. The heatmap sends the page's population (Overview filters, or the page's own filters without its group and risk/activity selection) to the matrix and the CSV, and states Global or Filtered | `DashboardAndSavedFiltersTests.SoD_group_heatmap_and_export_follow_the_overview_population` (global equality, KPI = distinct total, complete user conflicts, group rows, CSV, empty population, invalid mode; risk and activity), `sod-heatmap-population.spec.ts` (filtered KPI and heatmap agree in both modes, multi-conflict user, empty population, clearing, filtered CSV, drill-down keeps the population) | Fixed (source); DASH1 recheck with RC7 |

Level 2 for BUG-015 (`sod-overview-heatmap`, `sod-shared-heatmap`, `filter-consistency`, `mobile-acceptance`, `consolidated-refinement`)
found pre-existing test defects, not product defects: four `sod-shared-heatmap` tests and one `consolidated-refinement` test still expected
Reviews, Review Periods and Reports inside the SoD workspace, but these moved to the top-level Reviews workspace, which intentionally has no
SoD heatmap. The expectations now cover the four SoD subtabs and assert the heatmap's absence in the Reviews workspace; one layout-timing
measurement (sidebar Clear/Close alignment, 3/3 alone, failing only under load) now waits for a settled layout with the same 2 px tolerance.
Result after the corrections: all affected files passed.

### RC6 Dashboard filter layout (BUG-014, P1, target 2.0.0)

Found during RC6 acceptance: the WP30 dashboard filters opened as a right-hand drawer over the cards instead of the integrated filter
sidebar every other module uses. WP35 found frontend-only deployment not feasible, so BUG-013 and BUG-014 ship with the next consolidated
candidate (RC7).

| Item | Root cause | Resolution | Regression tests | Status |
| --- | --- | --- | --- | --- |
| BUG-014 Dashboard filters overlay the cards | WP30 built a dashboard-specific `SidePanel` (right, 460 px, over the content) instead of reusing `Shared/FilterLayout` | Dashboard uses `FilterLayout` like User Access: integrated left sidebar from 1024 px (no dialog, backdrop or focus trap), the shared drawer below; closed by default with its own remembered state (`storageKey`, `defaultOpen`, backward compatible); `FilterSection` groups; Apply at the top and bottom of the sidebar; Clear (`Reset dashboard filters`) in the sidebar header and **Reset filters** in the toolbar; card columns follow the workspace width (container query) so an open sidebar reflows the cards. Filter semantics, queries and drill-down unchanged | `dashboard-filters.spec.ts` (closed default, integrated left sidebar, reflow and hide, no dialog, no page overflow, toggling keeps filters and requests no dashboard data, chips, Apply, both Resets, drill-down, Saved Filters round-trip, matching mode, 375 px drawer, light/dark), `filter-consistency.spec.ts`, `dashboard-user-transactions.spec.ts`, `startup-reliability.spec.ts`: 21 passed | Fixed (source); DASH1 recheck with RC7 |
| WP30 defect: saving dashboard filters failed (found by BUG-014) | `V1SavedFilters.Views` accepted `dashboard`, but `Allowed` had no field list for it, so every save raised `KeyNotFoundException` (HTTP 500) | Field list for `dashboard` (population dimensions, exact usernames, `access_scope`, Functional Group and Manager); a test asserts every accepted view has a field list. Backend change, so it needs RC7 | `DashboardAndSavedFiltersTests` 14/14 | Fixed (source) |

Baseline browser failures investigated in RC6 (all test defects with outdated expectations; no assertion was weakened):

| Spec | Root cause | Correction |
| --- | --- | --- |
| `live-filters-polish` catalogue exact OR filtering | Category pills became the shared multi-select dropdown in `8c6ea68`; the spec still clicked the old button | Selects MM through the `Role categories` dropdown; the same counts are asserted |
| `startup-reliability` loading and restart cases | Since `2a78dfc` the dashboard sent `/api/dashboard?…`; the route mock `**/api/dashboard` no longer matched, so the modelled states never reached the page | Route matches the endpoint with or without a query string (never `/filter-options`); the dashboard also omits an empty `?` |
| Visual specs at 375 px (`employee-directory`, `live-filters-polish`, `csv-lifecycle`) | Main navigation and Settings tabs move into drawers below 1024 and 768 px | Use the responsive `goTo` and `selectSettingsSection` helpers |
| `dashboard-user-transactions` KPI navigation | BUG-08 made main navigation a page boundary; the spec expected Role Lookup to keep its search | Expects the fresh page, then checks the KPI reset separately |
| `investigation-ux` (visual, import source) and `navigation-modules` (data-source focus) | The Desktop CSV path field sat inside a collapsed `<details>`, so the specs could not reach it (the RC4 and RC5 "CSV file location hidden" failures) | Fixed in the product by WP33 (the field is shown directly); both specs pass unchanged |

Regression run after these corrections (isolated test host, Chromium): `user-feedback-2026-11` (BUG-01 to BUG-10), `session-timeout`,
`global-navigation`, `investigation-ux`, `sod-assignment-decisions`, `personal-preferences`, `navigation-modules`: **40 passed, 0 failed**;
`startup-reliability`, `live-filters-polish`, `dashboard-user-transactions`, `dashboard-filters`: passed. FULL browser suite not run.

### Acceptance tooling and recovery requirements (QA-001 to QA-032)

| IDs | Status | Implementation |
| --- | --- | --- |
| QA-001, 004, 010, 012, 018 | Implemented | `backend/scripts/acceptance` (`Invoke-AcceptanceGroup`, Lifecycle `Assert-Step`): failed mandatory steps throw, groups stop on mutation, no completion after a failure, `results.json`, exit 0/1/2/3 (Pester `Acceptance-Harness`) |
| QA-002, 003, 016 | Implemented | `Test-AcceptanceMutationPrerequisites`: explicit passed recovery report, readiness PASS for the candidate within 24 h that used an explicit report, verified escrow, installed baseline, snapshot attestation recorded as not verified |
| QA-005, 011 | Implemented | `B14-approval.json` (elevated, no `-Yes`) and `B14-elevation.json` (non-elevated, `-Yes`); context checked before anything runs; `-Yes` cases refused in groups that may run elevated |
| QA-006, 013, 014, 015 | Implemented | Expected and forbidden refusal reasons, `simulation`, `changes_applied`, result fields asserted per case; exit-only cases refused |
| QA-007 | Implemented | `-Tools Installed` uses the staged `app\setup\<package>\tools`; Lifecycle uses the installed Service Manager and tools after the upgrade |
| QA-008, 009 | Implemented (Lifecycle, not run natively) | Fingerprints (`--fingerprint-data`) before/after upgrade and repair compared separately; certificate thumbprint, configuration hash and service account/start/command line checked |
| QA-017, 021, 022, 023 | Implemented | Readiness: mismatch category, side and file; recovery versus active program identity; explicit report selection reported, fallback warned |
| QA-019, 020, 024 to 027, 029, 031 | Implemented | `backend/scripts/recovery` bundle and rehearsal scripts; restore rehearsal PASS natively |
| QA-028 | Implemented, native verification pending | Recovery bundle and rehearsal scripts (with the acceptance module the rehearsal imports) are in the packaged helper inventory and the portable package; Service Manager `CreateRecoveryBundle`/`VerifyRecoveryBundle` (elevated, explicit destination outside the installation, private ACL, verification with the copied key, no restore) run the installed hash-verified tooling; Pester `Service-Manager`, `AuthLens.Installer`, `Upgrade-Readiness`; not yet run natively |
| QA-030 | Implemented | Lifecycle refuses without verified escrow; rehearsal uses only the bundle's copied key |
| QA-032 | Implemented | Bundle ACL check includes named principals; AuditAcl named-account findings (D-008) |

### WP25 release assessment (2026-11-25)

| Gate | State |
| --- | --- |
| Artifact identity and integrity (RC4) | PASS (A1); unsigned |
| Simulation and approval safety (D-006) | B13 PASS on the terminal state; B14 elevation PASS; B14 approval and interrupted-state B13 NOT RUN |
| Recovery and restore | Bundle verified, escrow verified, isolated restore rehearsal PASS; snapshot only operator-attested |
| Upgrade, repair, recovery scenarios on the installation | NOT RUN (operator authorization and snapshot required) |
| Session security | BUG-04 corrected in source (server-enforced idle expiry no longer extended by background reads); native acceptance pending |
| CSV and server sources | BLOCKED (sign-in; D-007 on VM130; remote SMB infrastructure) |
| Browser acceptance | Source-level specs only |
| Signing, AppLocker/deployment policy | Not done (not authorized); unsigned |
| FULL regression | Not run (not authorized) |

**RC5 decision.** The changes after RC4 alter runtime code (session handling, source authority API, `--fingerprint-data`), the frontend and the
packaged deployment tools (D-007, D-008), so a release needs a new consolidated candidate; RC4 evidence does not transfer to it. **RC5 was built** from `b10dd50` ([build record](#rc5-build-record)). **Release
recommendation: NO-GO** until native acceptance on that candidate, remote UNC (D3), the final FULL regression and signing are complete. DASH1
is not to be changed.

## Defects and gaps

"Corrected in implementation" means fixed in source with focused automated evidence on the development workstation; native acceptance on the
VM is still required and is tracked by the scenario rows above.

| ID | Class | Found | Description | Root cause | Correction | Status |
| --- | --- | --- | --- | --- | --- | --- |
| D-001 | Product defect (P0) | 2026-11-24, reproduced on the workstation with a Setup-shaped configuration | Installed `Deploy-AuthLens.ps1` refused Setup-published configurations ("Deployment setting 'RepositoryPath' is required"): Status, Health, InstallService, ReplaceCertificate (and its rollback), Restore, Rollback and Recover all failed on Setup-created servers | `Read-AuthLensSettings` required `RepositoryPath` unless the caller passed `-Packaged`; only the installer adapter did, `Deploy-AuthLens.ps1` and the certificate restoration did not. The `-Packaged` path also substituted the module folder as a fake repository path | Execution context derived from the configuration (`repository` with `RepositoryPath`, else `packaged`); no invented path; only source builds (`Resolve-ALCommit`, `New-ALWorktree`) refuse in packaged context; Status reports `execution_context` | Corrected in implementation: `Packaged-Runtime.Tests.ps1` (Setup-shaped configuration; installed tool layout copied from the `build-installers.ps1` inventory and run outside the repository from another working directory), `Server-CertificateReplacement.Tests.ps1` and `Server-NetworkChange.Tests.ps1` on Setup-shaped configurations; native pending (B3, C8, C9, E3) |
| D-002 | Product defect (P1) | 2026-11-24, packaged-runtime audit (source inspection) | The Start-menu Service Manager shortcut passes no `-DataDirectory`, and Service Manager defaulted to `C:\ProgramData\AuthLens\data`, so on a custom root or data directory key and code operations targeted the wrong (possibly new) directory | Hard-coded default instead of the installation's configuration | Without `-DataDirectory`, Service Manager resolves the configuration Setup registered (`HKLM\Software\AuthLens\Server` `ConfigFile`) and uses its `DataDirectory` (or `Root\data`) and `ServiceName` | Corrected in implementation (`Packaged-Runtime.Tests.ps1`); native pending (C3 to C7 on a custom root) |
| G-001 | Implementation gap (P1, original remediation scope) | Product owner, 2026-11-24 | No supported post-installation network configuration: manual JSON edit plus `InstallService -Reconfigure` without validation or rollback | Not implemented in the first remediation | Service Manager options 8/9 (`NetworkStatus`, `ChangeNetwork`) over `Deploy-AuthLens.ps1 -Action ChangeNetwork`: validation (access-mode rules, assigned address, port ownership, packaged-host preflight with the existing certificate), consolidated summary, explicit confirmation, recorded transaction shared with certificate replacement, readiness/listener/identity verification, automatic restoration, interrupted-run recovery (`Recover`), explicit owned-firewall decision | Implemented: `Server-NetworkChange.Tests.ps1` (7 tests); native pending (C9, 8.15) |
| D-004 | Product defect (P1) | 2026-11-25, DASH1 (operator, native) | The installer-generated certificate does not cover a listener IP configured later (`10.26.1.55`), and the installed release's `--server-preflight` refuses it, so every operation gated by that preflight (Setup, VerifyCandidate, ReplaceCertificate, ChangeNetwork) refuses the installation | Three inconsistent SAN requirement sets (source inspection): runtime startup (`HostSettings.Validate`) requires the allowed hosts in network mode only; `--server-preflight` (`MaintenanceCommands.ServerPreflight`, since `503b0f9`, also in `8ec7f77`) requires allowed hosts **plus the bind address** in every mode; generation (`New-ALServerTlsMaterial`) issues listen address + allowed hosts (+ `localhost` on loopback) once, at fresh install. A bind address that no client uses as Host is required anyway, and a later listener change invalidates an otherwise valid certificate | WP20: one shared endpoint-identity rule for generation, runtime, preflight, network change, replacement and recovery (allowed hosts in network mode, the readiness probe authority, the loopback address in Local mode; the bind address only when it is an intended HTTPS identity, that is, listed as an allowed host); hostname verification, pinning, trust and the Host filter unchanged | Corrected in implementation (WP20, `6fbfd48`; operator report INST-109 to INST-113): shared `RequiredIdentities` rule in runtime, preflight, network change, replacement and recovery; `--certificate-info`, `--certificate-export-public`, Status `certificate_status`, Setup review page. .NET `ServerPreflightTests` (DNS-only certificate with an IP listener accepted, allowed IP required, wildcard, loopback); Pester `Server-TlsLifecycle`, `Server-NetworkChange`. Native pending (C12, C13). DASH1 operational evidence: replacement certificate active since the manual remediation |
| D-005 | Product defect (P2, usability) | 2026-11-25, DASH1 (operator, native) | Service Manager recovery-key export with a directory instead of a file name ended Service Manager with an access-denied exception | One "absolute key file path" prompt validated only that the path is absolute; the packaged host opened the directory create-only (`UnauthorizedAccessException`, exit 3); the script rethrew at top level and ended (the Start-menu shortcut runs `powershell.exe -File` without `-NoExit`). `recovery.export_requested` is audited before the write; a failed export adds no failure audit entry | WP19: separate directory and file-name prompts, default `AuthLens-<ComputerName>-recovery.key`, extension normalization, destination validation before execution, automatic verification of the exported copy, menu loop with actionable errors | Corrected in implementation (WP19): separate folder and file-name prompts, default `AuthLens-<computer>-recovery`, `.key` added once, quotes and spaces, complete destination validation (folder as file, relative, invalid names, junctions, data directory, existing file, write access) before anything runs, confirmed protected folder creation, automatic verification after export, menu loop with actionable errors and a diagnostic log without secrets. `Service-Manager.Workflow.Tests.ps1`; native pending (C6, C11) |
| D-006 | Product defect (**P0, release blocker**) | 2026-11-25, DASH1 (operator, native; operator report INST-114 to INST-116) | `Deploy-AuthLens.ps1 -Action Recover -RecoveryAction VerifyCandidate -DryRun` (RC3-VM130 packaged tools) performed the real recovery: exit 0, `recovered: true, phase: complete`; the journal moved from `manual_recovery_required` to `complete` (new history entry 2026-11-25T06:48:03Z, earlier history kept), `recovery_needed` false; service PID 4944, runtime identity and readiness unchanged; no data restored. The same command without `-DryRun` had correctly refused for missing `-Yes` | The approval gate exempted every changing action when `-DryRun` was given (`$changing = ... -and -not $DryRun`), but only Deploy, ReplaceCertificate, ChangeNetwork and ProtectAcl implement a simulation. **Recover, Restore, Rollback, InstallService and RestoreAcl ignored `-DryRun` and ran for real without `-Yes` and without the elevation check**; Build also ignored it (no approval needed). Simulations also created the deployment lock file and a run folder | One action policy (`Get-ALActionPolicy`): read-only actions; simulated actions (Deploy, Recover, ReplaceCertificate, ChangeNetwork, ProtectAcl); every other action refuses `-DryRun` (exit 2) before anything runs; `-DryRun` never replaces `-Yes`, and `-DryRun -Yes` is a simulation. New read-only `Recover -DryRun` preview (`Get-ALRecoveryPreview`: the same decision as the real run, every check, `would_succeed`/`would_phase`, no journal, note, service or configuration change). Simulations take the host mutex only (no lock file, run folder or log file), every result carries `simulation: true, changes_applied: false` and a SIMULATION line, a result claiming a completed operation is turned into exit 4, and a persistent-state snapshot (configuration, installed-product record, WorkRoot state files, release pointer and folders, TLS and key folders, service registration and process, Setup registry values) taken before and after a simulation must be identical (else exit 4). Also: an explicit recovery action on a finished journal now reports nothing to recover instead of re-verifying it (and, on a refusal, downgrading it to `manual_recovery_required`) | Corrected in implementation: `Deployment-DryRun.Tests.ps1` (11 tests: policy matrix of every action with and without `-DryRun`/`-Yes`; read-only previews; the real entry point on a synthetic installation with state compared before and after); affected Pester files 109/109; native pending (B13). DASH1's journal is `complete` now; its recovery result stands (all checks passed before completion) but was not an approved action |
| D-007 | Product defect (P2, confirmed) | 2026-11-25, VM130 (agent, native read-only; source inspection) | Installations created before the web source authority existed and updated since have no `.authlens-source-policy-*` folder, so authorizing a server source fails (the service cannot create the folder in the protected root) | Only service installation, repair (on activation), restore and configuration changes call `Grant-ALAccess`/`Initialize-ALSourceAuthorityDirectory`; `Invoke-ALDeploy` (Setup and CLI updates) did not | `Invoke-ALDeploy` provisions it before any change (create-only, service Modify; existing folders validated, never widened); Status `source_authority`; API 409 with remediation | Corrected in implementation after RC4 (`AuthLens.Deploy.Tests`); native: confirmed missing on VM130 (Status `missing` with the source tools); fix pending native acceptance on RC5. Workaround on RC4: installer Repair or `InstallService -Reconfigure -Yes` |
| D-008 | Audit gap (P2) plus environmental configuration | 2026-11-25, VM130 (agent, native read-only) | AuditAcl reported `safe: true` while an explicit named operator account held FullControl on the installation root and thereby on keys, TLS password, API token and database | The audit evaluates broad principals only, by design; the named ACE was added outside the product (installation code grants only SYSTEM, Administrators and the service) | Named-account findings (`named_principals`, `named_principal_access`, `review_required`) without changing `safe` or removing anything; bundle ACL checks include them | Audit improvement implemented after RC4 (`Acl-NamedPrincipals.Tests`), confirmed natively with the source tools; the VM130 ACE is an environmental issue for the operator to review (`icacls C:\ProgramData\AuthLens /remove:g windows-vm\<operator>` only if not deliberately approved) |
| G-007 | Implementation gap (P1; workaround verified on DASH1) | 2026-11-25, DASH1 analysis (source inspection) | No supported route when the active certificate itself blocks recovery: VerifyCandidate runs the **candidate's** `--server-preflight` with the configured certificate (on DASH1 the installed `8ec7f77` executable, which has the D-004 rule), and ReplaceCertificate/ChangeNetwork refuse while the journal is in a critical phase (`Assert-ALConfigurationChangeAllowed`: "An interrupted deployment requires -Action Recover before the configuration can be changed"). Setup upgrade and repair stop at the same journal barrier | Recovery and configuration transactions were designed separately; neither accepts a certificate change for an interrupted fresh install | WP20: a recorded certificate step inside candidate recovery (`Recover -RecoveryAction VerifyCandidate` with an explicit replacement PFX): import create-only into `tls\renew-<id>`, candidate preflight against the final configuration, service read grant, configuration and command line replaced through `configuration-pending.json`, restart, readiness pinned to the new certificate, completion; any failure restores the previous certificate and command line and leaves `manual_recovery_required`. Because DASH1 runs `8ec7f77`, correcting D-004 alone does not unblock it | **Operational workaround verified on DASH1** (2026-11-25, manual, see the DASH1 section): not a supported or intended deployment workflow. Product correction implemented (WP20, `6fbfd48`): `Recover -RecoveryAction VerifyCandidate|Resume` with `-CertificateFile`/`-CertificatePasswordFile` (`Install-AuthLens.ps1 -RecoveryCertificateFile`, Service Manager group 6) through the recorded configuration transaction; preview with `-DryRun`; failure restores the previous certificate and keeps `manual_recovery_required`; an interrupted step is restored before any journal decision. Pester `Deployment-Recovery`; native pending (B12) |

### DASH1 interrupted first installation (2026-11-24)

Reported by the operator; DASH1 is not a candidate under test and is not modified by the agent.

| Item | Finding |
| --- | --- |
| State | Service `AuthLens` running as `NT SERVICE\AuthLens`, installed `2.0.0` `8ec7f77`, readiness `ready`; journal `20261124-101158-installer-840e61e7` phase `manual_recovery_required` (history backup > switched > starting > verifying > manual_recovery_required), no previous release, no backup. RC3 Setup refused the upgrade in read-only preflight (exit 4, journal barrier); nothing was changed |
| Journal `to_release` | Reported as `AuthLens-2.0.0-20261124-094806-8c6ea68-win-x64`; the `8ec7f77` build produced `AuthLens-2.0.0-20261124-094806-8ec7f77-win-x64` (8c6ea68 is the alpha.1 commit). R1 verifies the actual pointer, folder and manifest |
| Root cause (D-003) | `8ec7f77` probed readiness with the first allowed host even for a loopback listener and had no access-mode consistency rules, so a loopback listener with corporate hosts passed preflight and failed with HTTP 421 after the service was installed. Current sources probe loopback with its own address; Setup-authored configurations carry an access mode whose rules refuse the combination. Residual: configurations without `AccessMode` (Auto) are not checked for it |
| Existing capability | Current tools (RC3 `19a1113`) support this case: `Recover -RecoveryAction VerifyCandidate` revalidates a running owned fresh candidate without a previous release or backup (Pester `Deployment-Recovery`: "fixes forward a running owned fresh candidate..."). `8ec7f77` itself cannot: it treats `manual_recovery_required` as final and has no recovery choices |
| Procedure | [Reconciling an interrupted first installation](../deployment/WINDOWS_DEPLOYMENT.md#reconciling-an-interrupted-first-installation-that-was-corrected-manually): R1 read-only preconditions, R2 verified backup, R3 VerifyCandidate (no service restart), R4 confirmation. R1 was self-tested read-only on VM130 (all probes executed; identity checks correctly refused VM130's own completed journal) |
| Reconciliation attempt (operator, 2026-11-25) | Reconciliation failed on the TLS certificate: the installer-generated certificate lacks the later listener IP `10.26.1.55`, and the installed release's read-only preflight refuses it (D-004). A replacement certificate (all original DNS names and IPs plus `10.26.1.55`) passed the same read-only preflight: database compatible, all 6 migrations applied, no certificate warnings. It is **not activated**. Recovery-key export through Service Manager failed on a directory path (D-005) |
| Manual certificate remediation (operator, 2026-11-25) | Installed release `8ec7f77`, root `C:\ProgramData\AuthLens`, service `AuthLens` as `NT SERVICE\AuthLens`, listener `10.26.1.55:18795`, allowed hosts `enp-emea-dash1.emea.ecm.era`, `enp-emea-dash1`. Replacement self-signed certificate covering the required DNS names and IP addresses in a separate protected TLS directory; service-account read verified; read-only preflight passed before activation; original certificate and rollback configuration preserved; controlled manual switch of the deployment configuration and the SCM service arguments; then service configuration, listener ownership, HTTPS readiness, runtime identity and active preflight verified (6 migrations applied, none pending, no certificate warnings). Browsers required new trust for the changed fingerprint. Escrow recovery-key copy created and verified; encrypted application backup created (restore-preview validation not yet confirmed in the evidence) |
| Journal completion | Completed by `Recover -RecoveryAction VerifyCandidate -DryRun`, which ran the real recovery because of D-006: journal `complete` (2026-11-25T06:48:03Z), history kept, service PID 4944 and runtime identity unchanged, no restore |
| Status | **Operational.** G-007 workaround verified on DASH1; the product defect stays open until WP20 is accepted natively. Open: restore-preview validation of the new backup; the Setup registration still shows the state of the failed Setup (G-005). Do not repeat the manual procedure elsewhere; use the WP20 recovery certificate step once accepted |

### VM130 upgrade alpha.1 to RC3-VM130 (observation)

Operator functional test passed; formal evidence pending. Agent read-only observation during the R1 self-test (2026-11-24T21:29Z): journal
`20261124-211931-installer-ab89b53f` phase `complete` (backup > stopping > switched > starting > verifying > complete) from
`AuthLens-2.0.0-alpha.1-20261123-120358-8c6ea68-win-x64` with a pre-deployment backup; service running as `NT SERVICE\AuthLens`, command line
equals the configuration, listener owned by the service, ACL audit safe, `--server-preflight` validated (schema compatible, 6 applied, none
pending), pinned readiness 200 with runtime identity `2.0.0 19a1113`, Setup registration `verified`. Host key usable, recovery copy not yet
verified (backups blocked until it is). B7 stays **Not run** until the operator's evidence batch.

## Required corrections for the next candidate

Gaps from the DASH1 investigation and their delivery for the next candidate (implemented items are in the sources after RC3; a candidate build
needs approval). They are delivered through two work packages ([work-package tracker](WORK_PACKAGES.md#fourth-round-service-manager-usability-and-tls-lifecycle-wp19-wp20)); each ID is listed
once and keeps its own focused tests:

| Work package | Includes | Status |
| --- | --- | --- |
| D-006 (P0) | Simulation and approval policy of every deployment action | Corrected in implementation (`c077eaf`); native pending (B13) |
| WP19 Service Manager usability | D-005, G-003 (guided deployment recovery) | Implemented (Pester); native pending (C6, C11, B11) |
| WP20 Installer and TLS lifecycle | D-004, G-007, D-003 (loopback listener host rule), the certificate parts of G-001 network changes; operator report INST-109 to INST-113 | Implemented (`6fbfd48`, .NET and Pester); native pending (B12, C12, C13) |
| Recovery records | G-004, G-005, G-006 | G-004 and G-005 implemented (seventh round, Pester); **G-006 deferred** to a later release (refusal kept, no automatic adoption) |
| T-001 | Older-journal recovery cases | Automated part implemented (`Recovery-AuditRegistration.Tests.ps1`: older-build journal shape, configuration without AccessMode, consistent correction completes, five inconsistent states refused); native T-001 against an installed older release pending |

| ID | Class | Gap | Proposed correction | Focused tests |
| --- | --- | --- | --- | --- |
| D-004 | Product defect (P1) | Preflight requires the bind address in the certificate SANs; SAN rules differ between generation, runtime and preflight | WP20 shared endpoint-identity rule (see [D-004](#defects-and-gaps)) | `CertificatePolicy`/`ServerPreflight` .NET tests per access mode; `Server-Tls`, `Server-NetworkChange`, `Installer-Preflight` |
| D-005 | Product defect (P2) | Recovery-key export accepts a directory and ends Service Manager on access denied | WP19 guided export | `Service-Manager.Tests.ps1` path, permission, cancellation and verification cases; `BackupCryptoTests` directory destination |
| D-006 | Product defect (P0) | `-DryRun` bypassed approval and ran Recover, Restore, Rollback, InstallService and RestoreAcl for real | One action policy, read-only Recover preview, state snapshot guard (corrected in implementation) | `Deployment-DryRun.Tests.ps1` |
| G-007 | Implementation gap (P1) | No certificate step inside candidate recovery; configuration changes refuse under the journal barrier | WP20 recorded certificate step in VerifyCandidate | `Deployment-Recovery.Tests.ps1`: recovery with certificate completes; failure restores the previous certificate and phase; ordinary ReplaceCertificate still refuses under the barrier |
| D-003 | Product defect (corrected in implementation, WP20: loopback listeners refuse non-loopback hosts in every mode; `Server-TlsLifecycle`) | Loopback listener with non-loopback allowed hosts passes preflight in Auto mode | Refuse in preflight when the probe authority the readiness check will use is not accepted by the configured host policy (all modes, including Auto); Setup shows the reason before installing | Access plan and `Wait-ALReady` probe authority for loopback + corporate hosts in Auto, Local and Corporate; Setup preflight refusal before any service change |
| G-003 | Implementation gap (P1; implemented, WP19: Service Manager group 6; `Service-Manager.Workflow`) | Service Manager had no deployment-recovery workflow; Setup only says recovery is required | Service Manager option: show journal phase/history and offer only the actions valid for the state (VerifyCandidate when running, owned, no previous release; Resume when stopped; Rollback only with a verified previous release and backup; Cancel only at prepared/backup); run `Install-AuthLens.ps1 -Recover -RecoveryAction` after a summary and confirmation | State-matrix tests: each journal shape offers exactly its valid actions; refused actions never change the journal |
| G-004 | Implementation gap (P2; implemented: `recovery-audit.jsonl` and history entries, see the deployment guide) | The completion entry records only the phase, not which recovery action or operator reconciled it | Append action, actor, configuration and manifest hashes and the result operation ID to the history entry | Journal history contents after VerifyCandidate, Resume and Rollback |
| G-005 | Implementation gap (P2; implemented: reconciliation with proven ownership, registry outcome reported) | After CLI recovery the Setup registry key keeps `SetupState=pending-verification` and lacks `ConfigFile`/`Root`; readiness refuses until a Setup run rewrites it | Bind a supported registration update to a successful VerifyCandidate (same values Setup writes), never a manual edit | Registration before/after recovery; readiness wrapper accepts the reconciled registration |
| G-006 | Implementation gap (P1, conditional; **deferred** to a later release, refusal kept) | No supported reconciliation when the fresh-install data-ownership marker is gone (for example data copied back manually) | Explicit, audited "adopt verified restored data" path bound to a verified backup identity and the existing instance, never automatic | Missing/invalid marker refusal stays; adoption only with matching verified backup evidence |
| T-001 | Test gap (automated part implemented; native pending) | VerifyCandidate is not tested against a journal written by an older build (`manual_recovery_required` as terminal, no `-RecoveryAction` era) with a configuration without `AccessMode`/`RepositoryPath` and service arguments changed manually afterwards | Add the cases: consistent manual correction completes and preserves history; inconsistent command line, changed pointer, manifest/commit mismatch, pending markers and missing marker refuse | `Deployment-Recovery.Tests.ps1` |

New findings from RC3 acceptance are added above and consolidated before any further candidate.

### Unified Dashboard Design System (DSH-01, DSH-02, REV-01, SOD-01 — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after RC8 corrections and CMP-01; verified on this host with Level 1–2 backend xUnit (23/23), frontend unit (53/53) and Playwright browser tests (66/66 across 9 affected specs including light/dark 375–1600 px responsive checks and before/after visual verification). Not yet included in a built RC; FULL regression, release build and native Windows acceptance remain pending explicit authorization.

| Work package | Scope | Automated verification (source) | Native Windows acceptance |
| --- | --- | --- | --- |
| DSH-01 | Shared dashboard primitives (`DashboardKpiRow`, `DashboardGrid`, `DashboardSection`, `CollapsibleDashboardSection`, `ScopeBadge`, `DonutChart`, `SegmentedProgress`) | `unified-dashboards.spec.ts` (13/13) | Pending next candidate |
| REV-01 | Reviews Overview hierarchy, KPI row, mutually exclusive progress donut, 3 separate coverage bars, Requires Attention, org Table/Visual toggle, collapsed Review Decision Details, separate Account reviews | `reviews-overview.spec.ts` (4/4), `unified-dashboards.spec.ts` | Pending next candidate |
| DSH-02 | Main Dashboard hierarchy, 4/2 primary KPIs, Access Landscape, admin-only Directory & Data Health donut + Position changes, Account Review rename, SoD summary + shortcuts, Data Sources | `refinement-r2.spec.ts` (15/15), `navigation-routes.spec.ts` (4/4), `sod-dashboard-startup.spec.ts` (4/4), `unified-dashboards.spec.ts` | Pending next candidate |
| SOD-01 | SoD Overview hierarchy, KPI row above Conflict Heatmap, Risk Exposure chart, Reviews & Remediation, Period & Freshness; backend & UI distinct `Users`/`Risks`/`Activities` heatmap counters + `Distinct totals` + CSV export | `DashboardAndSavedFiltersTests`, `SodViewsTests`, `SodRoutesTests` (23/23); `sod-shared-heatmap.spec.ts` (5/5), `sod-heatmap-population.spec.ts` (2/2), `sod-overview-heatmap.spec.ts` (3/3), `sod-layout.spec.ts` (16/16), `unified-dashboards.spec.ts` | Pending next candidate |

### Reports Workspace Redesign (RPT-01 — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after DSH-01/DSH-02/REV-01/SOD-01; verified on this host with Level 1–2 backend xUnit (`ReportsWorkspaceTests`, `ReportsTests`, `PersistenceTests`, `MaintenanceCommandsTests`: 21/21 + 12/12), frontend `check:types`, `eslint`, `test:unit` (53/53), production `npm run build`, and Playwright browser tests (36/36 across 6 affected specs including light/dark 375–1600 px checks and before/after visual verification). Not yet included in a built RC; FULL regression, release build and native Windows acceptance remain pending explicit authorization.

| Work package | Scope | Automated verification (source) | Native Windows acceptance |
| --- | --- | --- | --- |
| RPT-01 | 5-tab compact 7-report catalog (`Review Reports`, `Access Reports`, `SoD Reports`, `Evidence`, `Saved Templates`), shared `ReportConfigDialog` with isolated workspace filter inheritance, OpenXML XLSX renderer (`DocumentFormat.OpenXml 3.3.0`, zero new NuGet packages), PDF + editable DOCX parity, `SoD Risk Summary`, SQLite `ReportTemplates` (`20261129110000_ReportTemplates`) with personal isolation & admin-managed shared templates, preserved contextual exports | `ReportsWorkspaceTests`, `ReportsTests`, `PersistenceTests`, `MaintenanceCommandsTests` (21/21 + 12/12); `reports-workspace-rpt01.spec.ts` (5/5), `reports.spec.ts` (3/3), `sod-reports.spec.ts` (2/2), `reviews-workspace.spec.ts` (5/5), `sod-layout.spec.ts` (16/16), `sod-shared-heatmap.spec.ts` (5/5) | Pending next candidate |

### Migration-Aware Installer Upgrade & Transactional Rollback (source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after `b6cfe17` to resolve exit-2 installer preflight refusal on supported EF Core schema migrations (`20261129110000_ReportTemplates` and multi-migration upgrades); verified on this host with Level 1–2 `.NET` xUnit (30/30), PowerShell syntax check (73 scripts, 0 errors), and Pester 5 across 11 affected suites (179 passed, 0 failed, 1 skipped). Not yet included in a built RC; native Windows SCM / GUI installer upgrade acceptance, release candidate build (`build.ps1`) and FULL regression remain pending explicit authorization.

| Item | Scope | Automated verification (source) | Native Windows acceptance |
| --- | --- | --- | --- |
| Migration-aware installer upgrade & rollback | Preflight upgrade classification (`fresh`, `binary_only`, `schema_migration`, `repair`), `migration_workspace` storage check, offline `--migrate-database` & `--restore-local` (WAL/SHM cleanup + failed-upgrade preservation), quiesced post-stop backup (`quiesced: true`), automatic & recovery DB+binary rollback, Setup Ready-page migration summary, fail-closed refusal for downgrades/unknown schemas/tampered backups/interrupted journals | `MaintenanceCommandsTests`, `PersistenceTests`, `ApplicationBackupTests` (30/30); `Schema-MigrationUpgrade.Tests.ps1` (11/11) + 10 affected Pester suites (179 passed, 0 failed, 1 skipped); `check-powershell.ps1` (73/73) | Pending next candidate |

### Reports Workspace Upgrade Resilience & Regression Fix (RPT-02 — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after `9684a00` following manual upgrade acceptance investigation on `C:\ProgramData\AuthLens`; verified on this host with Level 1–2 backend xUnit (`ReportsWorkspaceTests`, `ReportsTests`, `VersioningTests`, `V1CompatibilityTests`: 31/31), frontend `check:types`, `eslint`, `test:unit` (57/57 including `ui-version.test.ts`), production `npm run build`, and Playwright browser tests (14/14 across `reports-workspace-rpt02`, `reports-workspace-rpt01`, `reports`, `dotnet-host`) plus visual screenshot verification. Not yet included in a built RC; native Windows browser-upgrade acceptance, release candidate build (`build.ps1`) and FULL regression remain pending explicit authorization.

| Work package | Scope | Automated verification (source) | Native Windows acceptance |
| --- | --- | --- | --- |
| RPT-02 | `Cache-Control: no-store` on HTML entry documents and `/product-version.json`, `X-AuthLens-UI-Asset` build-mismatch detection across in-place upgrades with non-destructive reload banner, `catalog_version: 2` + `can_export`/`features`/`data` availability contract (no metadata leak when unauthorized), explicit non-empty workspace states (loading, loaded 7-report catalog, UI/catalog mismatch, API failure + Retry, unauthorized, disabled features/missing data), upgraded pre-RPT-01 `Accounts`-mode multi-role verification | `ReportsWorkspaceTests`, `ReportsTests`, `VersioningTests`, `V1CompatibilityTests` (31/31); `ui-version.test.ts` (4/4, 57/57 unit total); `reports-workspace-rpt02.spec.ts` (4/4), `reports-workspace-rpt01.spec.ts` (5/5), `reports.spec.ts` (3/3), `dotnet-host.spec.ts` (2/2) | Pending next candidate |

### CI Validation Workflow Modernization (CI-01 — implemented at `b91d375`, pending runtime validation)

**Classification:** Implemented (provisionally accepted in source at checkpoint commit `b91d375`); **NOT verified acceptance**. Implemented on `experiment/dotnet-backend` to resolve Run `46008621658` failures on Ubuntu (`ServerSourceBrowserTests`) and Windows (`pwsh` Pester failures) while preserving the `main`-only read-only CI contract and cleanly separating `-Tag 'NativeAcceptance'` suites into the local Windows acceptance workflow. Only static repository checks and PowerShell AST parsing ran during implementation; `.NET`, Windows PowerShell 5.1, PowerShell 7 (`pwsh`), focused TLS/deployment/installer/recovery/source-authorization checks, and Python `ruff` lint remain mandatory pending validation before release. GitHub Actions validation runs only after an authorized merge to `main`.

| Work package | Scope | Static checks completed | Pending mandatory runtime validation | Native Windows / CI acceptance |
| --- | --- | --- | --- | --- |
| CI-01 (`b91d375`) | Cross-platform `ServerSourceBrowserTests` (hidden files + UNC lexical vs authorization refusal), PowerShell 7 & 5.1 compatibility (`Get-TestPowerShellExecutable`, `Get-AuthLensPowerShellExecutable`, `FileSystemAclExtensions`, `SYSLIB0014`/`SYSLIB0057`/`RSACertificateExtensions`, `ConvertFrom-Json` `[DateTime]` handling, conditional `-ExecutionPolicy Bypass`), `-Tag 'NativeAcceptance'` separation (`InnoIsolation`, `InnoMetadata`, `AuthLens.Admin.System`, `AuthLens.Acl.Native`, `AuthLens.Acl.Performance`, `AuthLens.Junction`, opt-in `AuthLens.Installer`), `validate.yml` OS-scoped Pester + `.trx`/`NUnitXml` failure diagnostics, `check-workflows.py` hardening, `docs/development/CI.md` classification | `check-workflows.py`, `test_infrastructure.py` (7/7), `check-docs.py`, `check-secrets.py`, `check-structure.py`, `check-powershell.ps1` (73 scripts, 0 parse errors), pure-ASCII & `git diff --check`. **Missing static lint:** `python -m ruff check scripts/check-workflows.py scripts/tests/test_infrastructure.py` (`ruff` not installed locally). | 1. `.NET` source authorization (`ServerSourceBrowserTests` verified passing on Windows during UI/UX backend run; Ubuntu run pending CI)<br>2. PowerShell 7 (`pwsh`) Windows CI-compatible Pester suite (`ExcludeTag = 'NativeAcceptance'`)<br>3. Windows PowerShell 5.1 compatibility & focused TLS, deployment, installer, recovery and source-authority Pester specs (`Server-Tls`, `AuthLens.Deploy`, `AuthLens.Installer`, `Packaged-Runtime`, `Recovery-Tooling`, `Recovery-AuditRegistration`, `Service-Manager.Workflow`, `Server-SourceAuthority`, `Build-Workflow`, `verify-release`, `Acceptance-Harness`, `TestHelpers`)<br>4. Python `ruff` check on modified scripts | Pending operator runtime validation, optional `-Tag 'NativeAcceptance'` run, & next authorized `main` push |

### Application-wide UI/UX Consistency & Refinement (provisionally accepted at `b665816`, awaiting pre-RC validation & next candidate)

Implemented on `experiment/dotnet-backend` on top of preserved CI-01 checkpoint `b91d375` (`8d63ddb`..`b665816`, plus pre-RC follow-up fixing filter sidebar Close icon `min-width`, updating 3 stale browser specs, and adding Approved Folders admin UI and DELETE 403 security tests). Not yet included in a built RC; operator runtime validation (remaining browser specs, PowerShell 7 & 5.1 Pester, Ruff), FULL regression, native Windows Server acceptance (including Approved Folders Server UI with live NTFS/UNC service-identity access checks), and release build remain pending operator execution.

| Work packages | Scope | Automated verification (source) | Pending runtime validation | Native Windows acceptance |
| --- | --- | --- | --- | --- |
| `UI-01..02`, `RPT-01..04`, `USR-01..02`, `SOD-01..03`, `DSH-01..03`, `SET-01..07` | Intrinsic button sizing/wrapping (filter sidebar controls preserved, including `32×32 px` Close icon fix); consolidated 3-tab Reports catalog, redesigned `ReportConfigDialog` (conditional CSV delimiter, full-width collapsible `Exact usernames` + unapplied-draft guard, readable columns, grouped Formal Review), 50/50 `Saved Templates`; compact User Details (`Functional Groups` chips + `SegmentedProgress` Role review); backend/UI cascading faceted Compare Users selection filters; consistent top full-width SoD heatmap with mode-specific summary columns & `Totals` (UI + CSV/XLSX), Risk Exposure non-overlap `layout="detailed"`; default-closed filter sidebars and 3-column bordered cards across all 3 dashboards; structured Data Sources, aligned `HostFilePicker`, shared `<DataTable>` in Backup History & Data Retention, equal-height Diagnostics cards, Features `Derived capability` badge, and discoverable **Settings → Data Sources → Approved Folders** Server administration (`/api/server/sources/roots` with `host` & `dependencies`) | `.NET` xUnit: UI/UX batch **46/46** consolidated incremental (`FunctionalGroupTests`, `DashboardAndSavedFiltersTests`, `ReportsWorkspaceTests`, `ServerSourcePolicyTests`, `ServerSourceBrowserTests`) + Approved Folders DELETE 403 & `host`/`dependencies` check in `AccountsTests`. Playwright initial 9 specs: **41/41** unique tests (`4+5+4+3+2+13+5+3+2 = 41`: single clean passes `reports-workspace-rpt01` 5/5, `sod-heatmap-population` 2/2; consolidated incremental `ui-ux-refinement` 4/4, `unified-dashboards` 13/13; earlier-batch passes `reports-workspace-rpt02` 4/4, `reports` 3/3, `sod-reports` 2/2, `sod-shared-heatmap` 5/5, `sod-overview-heatmap` 3/3). Pre-RC updated specs: `navigation-r3` **19/19** (single clean), `reviews-workspace` **5/5** (consolidated incremental), `server-source-configuration` **4/4** (consolidated incremental, incl. Approved Folders admin tab test). Before/after visual inspection completed | Remaining 4 browser specs (`navigation-a11y`, `navigation-routes`, `sod-layout`, `ui-polish-actions`), CI-01 Pester 7 & 5.1, Ruff lint | Pending next candidate (all 21 UI/UX items + Server-mode Approved Folders UI, live NTFS/UNC service-identity checks, admin enforcement, revoke preservation) |

### Configurable Session Inactivity Timeout (SEC-01 — source level, awaiting pre-RC validation & next candidate)

Implemented on `experiment/dotnet-backend` after `b665816`; verified on this host with Level 1–2 `.NET` xUnit, frontend `check:types`/`eslint`/`test:unit`/`build`, and targeted Playwright tests. Not yet included in a built RC; native Windows Server acceptance, FULL regression, and authorized release build remain pending operator execution.

| Work package | Scope | Automated verification (source) | Pending runtime validation | Native Windows acceptance |
| --- | --- | --- | --- | --- |
| `SEC-01` | **Session Management** under **Settings → Security & Governance → Users & Security** (admin-only, standard **Apply settings** workflow): `Enable inactivity timeout` toggle, 8 supported durations (`5m`, `15m`, `30m` default, `1h`, `2h`, `4h`, `8h`, `24h`), duration disabled & retained when toggled off + security warning banner; live backend enforcement in `AccountStore` without service restart (`meta['policy:idle_enabled']` + `policy.idle`, `user_version=1`), immediate effect on active sessions + cross-tab `BroadcastChannel` refresh, passive polling (`X-AuthLens-Activity: passive`) never extends inactivity, independent 12h absolute lifetime / explicit logout / admin revocation / account disablement / authz / CSRF never weakened, `policy.session_inactivity_update` audit event, restart persistence & v1 config/backup compatibility | `.NET` xUnit (`AccountsTests`, `ConfigurationTests`, `ServerSourcePolicyTests`): **73/73** unique tests passed (consolidated incremental: 72/73 + 1/1); frontend `check:types` (0), targeted `eslint` (0 errors), `test:unit` (**58/58**, incl. `session-timing.test.ts`), `npm run build`; Playwright `session-inactivity-settings.spec.ts` (**2/2** single clean run), `session-timeout.spec.ts` (**4/4** single clean run) | Included in consolidated pre-RC validation plan | Pending next candidate (Server Accounts mode: toggle/durations, live enforcement without restart, passive polling, disabled warning & security boundaries, restart persistence, audit trail, non-admin refusal) |

### Release Candidate Acceptance Fixes (`RC-BUG-01`..`RC-BUG-10`) & UI/UX Bug Fixes (`UIUX-BUG-01`..`UIUX-BUG-03` — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after baseline commit `ccf4aed` (build `2026-12-01_0321-ccf4aed`); verified on this host with Level 1–2 `.NET` xUnit, frontend `check:types`/`eslint`/`test:unit`/`build`, targeted Playwright browser tests (**58/58** across 10 specs), and before/after visual screenshot verification. Not yet included in a built RC; native Windows Desktop (WebView2) & Server manual acceptance, CI-01 Pester/Ruff checks, FULL regression, and authorized release build remain pending operator execution.

| Initiative | Scope | Automated & visual verification (source) | Pending runtime / static validation | Native Windows acceptance |
| --- | --- | --- | --- | --- |
| `RC-BUG-01`..`RC-BUG-10` | Centered full-width global `SessionNotice` (`RC-BUG-01`); separated 50/50 `Role review` & `Functional Groups` tiles below User Details card (`RC-BUG-02`); SoD Overview 2-row untruncated Risk Exposure, Reviews coverage bar, tightened Remediation, non-wrapping Review period, 3-section Evidence freshness (`RC-BUG-03`); fixed trailing drilldown indicator slots & wrapping card headers (`RC-BUG-04`); larger 3/2/1-col vertical Reports tiles with untruncated descriptions (`RC-BUG-05`); `FormField` inline `action` aligning `Browse host…` beside input (`RC-BUG-06`); 2×2 Source Health cards with single-line title & `Enabled`+`Loaded` status row (`RC-BUG-07`); `Users & Security` 3-tab refactor (`Users`, `Session Management`, `Security Audit`), readable audit labels + preserved `Operation ID`, 24h timestamps, legacy `#/settings/user-management` route (`RC-BUG-08`); `Apply settings` keeps Settings open on active section/tab with single success feedback (`RC-BUG-09`); authoritative `has_usable_data` defaulting startup to Dashboard (`RC-BUG-10`) | `.NET` xUnit (`V1CompatibilityTests`, `ConfigurationTests`, `AccountsTests`): **76/76** unique tests passed (consolidated: 75/76 + 11/11 `V1CompatibilityTests`); frontend `check:types` (0), targeted `eslint` (0 errors), `test:unit` (**60/60**, incl. `audit-operations.test.ts`), `npm run build`; Playwright (**58/58** across 10 specs: `rc-acceptance-fixes` 7/7, `account-deletion` 3/3, `session-inactivity-settings` 2/2, `settings-navigation` 6/6, `settings-refinement` 6/6, `session-recovery` 8/8, `user-profile-layout` 3/3, `table-top-scrollbar` 13/13, `global-navigation` 5/5, `reports-workspace-rpt01` 5/5); before/after dark & light visual inspection passed | CI-01 Pester 7 & 5.1, Python `ruff`, remaining untouched Playwright specs (`ux`, `enterprise`, `access-investigation`, `navigation-a11y`, `navigation-routes`, `sod-layout`, `ui-polish-actions`), FULL regression | Pending next candidate (installed Windows Server & Desktop upgrade/acceptance) |
| `UIUX-BUG-01`..`UIUX-BUG-03` | Flex composite `PasswordInput` suppressing native `::-ms-reveal`/`::-ms-clear`, physically separating input and toggle button with `type="button"`, `onMouseDown` focus lock and `:active { transform: none }` (`UIUX-BUG-01`); clickable header logo anchor link targeting `#/dashboard` with client-side Dashboard navigation (`UIUX-BUG-02`); `11px` high-contrast scrollbars & `.app-shell` + `.app-scroll-region` starting directly below stationary header with `TableRegion` TBL-02 integration (`UIUX-BUG-03`) | Covered in `rc-acceptance-fixes.spec.ts` (tests 6–7), `table-top-scrollbar.spec.ts` (13/13), `global-navigation.spec.ts` (5/5), light/dark 375–1920 px overflow checks, and after-screenshot inspection | Native Edge / WebView2 manual verification of `::-ms-reveal` suppression on Windows Desktop | Pending next candidate (Windows Desktop WebView2 + Edge/Chrome Server UI verification) |

### Release Candidate Acceptance Fixes – Round 2 (`RC-BUG-11`..`RC-BUG-13` — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after baseline commit `6750dcf`; verified on this host with Level 1–2 `.NET` xUnit (39/39), frontend `check:types`/`eslint`/`test:unit` (60/60)/`build`, targeted Playwright browser tests (`rc-round2-fixes` 3/3, `rc-acceptance-fixes` 7/7, `dashboard-filters` 6/6, `filter-consistency` 2/2, `consolidated-role-ui` 7/7, `design-system` 20/20, `investigation-filter-refinement` 11/11, modified calendar tests in `account-review-refinement` + `employee-directory` 2/2, plus 21/27 in `refinement-round2` where all date tests pass and 6 pre-existing Dashboard heading checks predate Round 2), and light/dark desktop + mobile screenshot inspection. Not yet included in a built RC; native Windows Desktop & Server manual acceptance, CI-01 Pester/Ruff checks, FULL regression, and authorized release build remain pending operator execution.

| Initiative | Scope | Automated & visual verification (source) | Pending runtime / static validation | Native Windows acceptance |
| --- | --- | --- | --- | --- |
| `RC-BUG-11` | Restrict `Data Sources & Configuration` to administrators: admin-only `/api/data-sources/*`, `/api/refresh-schedule`, `/api/employees/status` (`403` non-admin / `401` anonymous); dedicated sanitized `GET /api/presentation` (`organization`, `theme`, `theme_colors`, `logo_id`, `module_overrides`, `features`, `has_usable_data`, `data_revision`, `instance_id` only); Dashboard omits sources, `Directory & Data Health`, employee metrics, and Settings hints for non-admins; direct `#/settings*` hash routes blocked gracefully with administrator-required notice | `.NET` `AccountReviewTests` (6/6, incl. `Data_sources_and_configuration_are_restricted_to_administrators_while_presentation_stays_safe`), Playwright `rc-round2-fixes.spec.ts` (test 1), light/dark 1440px & 375px screenshots | CI-01 Pester 7 & 5.1, Python `ruff`, FULL regression | Pending next candidate (live Server `viewer`/`reviewer` vs `administrator` sign-in, direct URL navigation, API 403 spot-check) |
| `RC-BUG-12` | Extended role and assignment filtering: domain `AssignmentDateFilter` single source of truth (inclusive SAP end dates, missing/open-ended handling); `Valid to` presets (`All`, `Expired`, `Expiring within 7/30/90 days`, `Custom date range`) + `Role category` (`All roles`, `Business Roles — ZC:*`, `Release Roles — ZO:*`, `Other Roles`) across User Directory (sidebar + selection + CSV export + Saved Filters + removable chips) and User Details (4-tab `User role sections` + `Assignment date filters` popover + CSV export) | `.NET` `AccessTests` (6/6, domain boundary + API integration) + `ReleaseRolesTests`, Playwright `rc-round2-fixes.spec.ts` (test 2), `consolidated-role-ui.spec.ts` (7/7), `design-system.spec.ts` (20/20), `investigation-filter-refinement.spec.ts` (11/11), light/dark screenshots | FULL regression | Pending next candidate (real SAP role dataset verification across Business/Release/Other and expiration boundaries) |
| `RC-BUG-13` | Automatic filter application: removed manual `Apply filters` from `DashboardFilters` and `Apply date filters`/`Cancel date changes` from `AssignmentDateFilters`; immediate discrete updates, debounced text/custom dates, `AbortSignal` request cancellation without false `"Connection lost"` notices, `keepPreviousData` preventing layout jumps/stale overwrites; explicit confirmation preserved for `Apply settings`, Save, reviews, bulk actions, and SoD/Report `ExactUsernameFilter` | Frontend `check:types` / `eslint` / `test:unit` (60/60) / `build`; Playwright `rc-round2-fixes.spec.ts` (test 3 incl. out-of-order delayed response test), `dashboard-filters.spec.ts` (6/6), `filter-consistency.spec.ts` (2/2), `rc-acceptance-fixes.spec.ts` (7/7), modified calendar tests (2/2), light/dark 375–1440 px screenshots | Pre-existing 6 obsolete Dashboard heading assertions in `refinement-round2.spec.ts` (resolved in `STAB-01`), FULL regression | Pending next candidate (interactive filter responsiveness under Windows Server/Desktop latency) |

### RC Stabilization & Validation Cleanup (`STAB-01`..`STAB-06` — source level, awaiting authorized RC build)

Completed on `experiment/dotnet-backend` after baseline commit `6d28ae4` to eliminate accumulated validation debt, audit `RC-BUG-11` authorization and information exposure, fix real product regressions uncovered during targeted testing (`V1Auth.cs` `/api/v1/datasets`+`/api/v1/jobs`, `SettingsView.tsx`/`sourceDraft.ts` `settingsEqual` + `cancelQueries`, `SettingsView.tsx`/`AppLayout.tsx` CSV error recovery, `UserAccess.tsx` `keepPreviousData` stale-row action safety), and reconcile all validation documentation. All targeted browser specs (`refinement-round2` 27/27, `navigation-a11y` 13/13, `navigation-routes` 4/4, `ui-polish-actions` 11/11, `access-investigation` 11/11, `enterprise` 4/4, `sod-layout` 16/16, `ux` 11/11, plus final 15/15 clean run covering `rc-round2-fixes` 5/5 & `rc-acceptance-fixes` 7/7) and Windows PowerShell 5.1 CI-compatible Pester (`617 passed, 0 failed, 9 skipped, 37 NativeAcceptance excluded`) passed on this host. PowerShell 7 (`pwsh`) and Python `ruff` are not installed on this host and remain explicitly tracked; FULL regression, canonical RC build (`build.ps1`), native Windows acceptance, and merge to `main` remain separate authorized gates. Release status remains **NOT APPROVED**.

| Task | Scope | Verified evidence (this host) | Remaining / environment-blocked |
| --- | --- | --- | --- |
| `STAB-01` | Resolved all 6 pre-existing obsolete pre-`DSH-02` Dashboard assertions in `refinement-round2.spec.ts` without weakening functional coverage | `refinement-round2.spec.ts` (**27/27** single clean run) | None (source level) |
| `STAB-02` | Audited all API routes & `GET /api/presentation`; added `/api/v1/datasets` & `/api/v1/jobs` to `V1Auth.AdminRead`; verified 17 admin endpoints (`401`/`403`), 8 ordinary endpoints (zero synthetic marker leakage), personal actions, empty-data non-admin startup, and live privilege loss | `.NET` `AccountReviewTests` (**6/6** single clean run); Playwright `rc-round2-fixes.spec.ts` (`STAB-02`, part of **15/15** clean run) | Native Windows Server multi-role acceptance on next candidate |
| `STAB-03` | Completed all 7 remaining targeted browser specs; fixed real `SettingsView` theme-preset dirty-state bug (`settingsEqual` + `cancelQueries`) & `#/settings` CSV error recovery focus (`Data Sources`), plus 2 obsolete `enterprise`/`sod-layout` test assertions | `navigation-a11y` (**13/13**), `navigation-routes` (**4/4**), `ui-polish-actions` (**11/11**), `access-investigation` (**11/11**), `enterprise` (**4/4**), `sod-layout` (**16/16**), `ux` (**11/11**); unit `source-draft.test.ts` (**61/61** total); final **15/15** clean regression run | FULL browser regression (separate authorized gate) |
| `STAB-04` | Executed CI-compatible Pester suite under Windows PowerShell 5.1 (`5.1.26100.9818`, Pester `5.9.1`); verified host availability of `pwsh` and `ruff` | Windows PowerShell 5.1 Pester (`ExcludeTag = 'NativeAcceptance'`): **617 passed, 0 failed, 9 skipped, 37 NotRun**, exit 0 | `pwsh` (PowerShell 7) & Python `ruff` not installed on this host (retained for CI / operator host with tooling) |
| `STAB-05` | Verified `RC-BUG-12`/`RC-BUG-13` consistency and disabled User Directory selection/bulk/export actions + User Details export while `keepPreviousData` shows stale rows (`aria-busy`); gated empty-data Settings text behind `canAdmin` | `.NET` `AccessTests` (**6/6**); Playwright `rc-round2-fixes.spec.ts` (`STAB-05`, part of **15/15** clean run) | Native latency check during Windows acceptance |
| `STAB-06` | Reconciled `WORK_PACKAGES.md`, `ACCEPTANCE_TRACKER.md`, `SERVER_NETWORK_ACCESS.md`, `COMPONENTS.md`; ran static repository checks | `check-docs.py`, `check-secrets.py`, `check-structure.py`, `git diff --check` | Authorized RC build (`build.ps1`), FULL regression, native Windows acceptance, merge to `main` |
| `RC build blocker` (post-`e2673fa`) | Reconciled 4 obsolete `read` → `admin` route permission assertions in `AccountsTests` (`/api/data-sources/reports/abc`, `/api/data-sources/reports/abc/export`, `/api/v1/datasets`, `/api/refresh-schedule`), added explicit `RC-BUG-11`/`STAB-02` admin + ordinary-user route boundary assertions, and added HTTP `401`/`403` verification for refresh report endpoints in `AccountReviewTests` (zero production security controls weakened) | `AccountsTests` (**68/68**), RBAC/security regression (**49/49**), exact canonical `Get-ALTestFilter focused` (**169/169** passed, 0 failed, 0 skipped), `check-docs.py`/`check-secrets.py`/`check-structure.py`/`git diff --check` | Operator-executed canonical RC build (`build.ps1`), `pwsh` Pester & `ruff`, FULL regression, native Windows acceptance, merge to `main` |

### Release Candidate Acceptance Fixes – Round 3 (`RC-BUG-14`..`RC-BUG-18`, `RC-UX-04`..`RC-UX-06` — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after baseline commit `6ca0696`; verified on this host with Level 1–2 `.NET` xUnit (32/32 SoD/Reports + **169/169** exact canonical `Get-ALTestFilter focused` gate), frontend `check:types`/`eslint`/`test:unit` (61/61)/`build`, Playwright browser validation (**87/87** unique tests across 12 affected specs), light/dark visual screenshot verification, and repository static checks. Not yet included in a built RC; operator-executed canonical RC build, PowerShell 7 Pester / Python `ruff`, FULL regression, and native Windows Server/Desktop (WebView2) manual acceptance remain separate gates. Release status remains **NOT APPROVED**.

| ID | Scope | Automated & visual verification (source) | Native Windows acceptance |
| --- | --- | --- | --- |
| `RC-BUG-14` | Header logo-only `#/dashboard` link without hover highlight; organization name and SAP system text non-interactive | `rc-round3-fixes.spec.ts` (test 1), `rc-acceptance-fixes.spec.ts` (7/7), `rc-round2-fixes.spec.ts` (5/5), header hover screenshot | Pending next candidate |
| `RC-BUG-15` | Main Dashboard, SoD Overview, and Reviews Overview always initialize filter sidebar closed (`persistOpen={false}`), preserving manual expansion, active filters, and table-workspace defaults | `rc-round3-fixes.spec.ts` (test 1 incl. legacy `localStorage` open flags), `reviews-overview.spec.ts` (4/4), `unified-dashboards.spec.ts` (13/13), Reviews Overview screenshot | Pending next candidate |
| `RC-BUG-16` | Shared CSS Grid/`subgrid` right-aligned `tabular-nums` count & muted percentage columns in `DonutChart`, `StackedBar`, `BarChart`, `SegmentedProgress` | `rc-round3-fixes.spec.ts` (test 1 geometry + `tabular-nums` checks), `reviews-overview.spec.ts` (4/4), Reviews & SoD screenshots | Pending next candidate |
| `RC-BUG-17` | Integrated top horizontal scrollbar cap seamlessly joined into `.table-frame` (`data-top-scroll-active`, zero double corners/gap/duplicate border) | `rc-round3-fixes.spec.ts` (test 3), `table-top-scrollbar.spec.ts` (**13/13** light/dark 375–1600 px), integrated table screenshot | Pending next candidate |
| `RC-BUG-18` | `SodGroupHeatmap` auto-syncs mode on `overview` (`risk`), `risk-matrix` (`risk`), `activity-matrix` (`activity`) and preserves Explorer & manual on-page toggles | `rc-round3-fixes.spec.ts` (test 2), `sod-shared-heatmap.spec.ts` (5/5), `sod-heatmap-population.spec.ts` (2/2), Activity Matrix screenshot | Pending next candidate |
| `RC-UX-04` | SoD Overview layout: 2/3 dominant `Risk Exposure` beside stacked `Reviews` + `Remediation` (1/3), followed by balanced 2-col `Review period and approval` + `Evidence freshness and coverage` | `rc-round3-fixes.spec.ts` (test 2), `sod-layout.spec.ts` (16/16), `unified-dashboards.spec.ts` (13/13), light/dark SoD Overview screenshots | Pending next candidate |
| `RC-UX-05` | Backend & UI `Findings` column (`distinct (user, risk_id)` / `(user, activity)`) in heatmap, deduplicated `Totals`, sorting, column visibility, CSV/XLSX exports, 1:1 KPI reconciliation (`V1SodAnalysis.Cache` scoped per `DataDirectory`) | `.NET` `DashboardAndSavedFiltersTests`, `SodViewsTests`, `SodRoutesTests`, `ReportsWorkspaceTests` (**32/32**); canonical `Get-ALTestFilter focused` (**169/169**); `rc-round3-fixes.spec.ts` (test 2), `unified-dashboards.spec.ts` (13/13) | Pending next candidate |
| `RC-UX-06` | Redesigned `Review account` dialog (`size="medium"`, sticky footer with no duplicate `Close`, compact `SAP identity` card, bordered `Functional Group review` card, normal-width actions, directional manager/title changes, `formatTimestamp` formatting) | `rc-round3-fixes.spec.ts` (test 3), `functional-groups.spec.ts` (11/11), light/dark Review Account dialog screenshots | Pending next candidate |

### Release Candidate Acceptance Fixes – Round 4 (`RC-BUG-19`..`RC-BUG-22`, `RC-UX-07`..`RC-UX-09` — source level, awaiting next candidate)

Implemented on `experiment/dotnet-backend` after baseline commit `42b8e26`; verified on this host with Level 1–2 `.NET` xUnit (27/27 Reports/SoD + **169/169** exact canonical `Get-ALTestFilter focused` gate), frontend `check:types`/`eslint`/`test:unit` (61/61)/`build`, Playwright browser validation (**30/30** unique tests across 5 affected specs), light/dark visual screenshot verification, and repository static checks. Not yet included in a built RC; operator-executed canonical RC build (`build.ps1`), PowerShell 7 Pester / Python `ruff`, FULL regression, and native Windows Server/Desktop (WebView2) manual acceptance remain separate gates. Release status remains **NOT APPROVED**.

| ID | Scope | Automated & visual verification (source) | Native Windows acceptance |
| --- | --- | --- | --- |
| `RC-BUG-19` | Startup lands on Dashboard with Settings closed (`readView` clears `settings` on non-Settings URLs; onboarding waits for `loading === false`); explicit `#/settings*` deep links & genuine first-run onboarding preserved | `rc-round4-fixes.spec.ts` (test 1), Dashboard startup screenshot | Pending next candidate (Desktop WebView2 & Server cold/warm restart) |
| `RC-BUG-20` | `.service-notice` aligns 100% with `<main>` container width (`width: 100%; margin: 0;` inside `max-w-screen-2xl px-4 sm:px-6`) | `rc-round4-fixes.spec.ts` (test 2 bounding-box alignment <= 2px), light/dark `Loading CSV data…` screenshots | Pending next candidate |
| `RC-BUG-21` | `DataLifecycleStatus` renders semantic `CheckCircle2` (`success`) icon on `Data validated` banner and `AlertTriangle` (`warning`) on `unavailable`/`refresh-failed` on neutral surface | `rc-round4-fixes.spec.ts` (test 2), light/dark Dashboard `Data validated` screenshots | Pending next candidate |
| `RC-BUG-22` | Centralized destination-transition filter reset (`destinationKey` + `clearTransientFiltersOnTransition` + per-destination remount keys) resetting transient filters on page/tab switches while preserving drilldowns, `sodContext`, Saved Filters, preferences, same-page state, and Back/Forward | `rc-round4-fixes.spec.ts` (test 3), `reports-workspace-rpt01.spec.ts` (5/5) | Pending next candidate |
| `RC-UX-07` | Unified 2/3 + 1/3 independent-stack SoD Overview layout (Left: `Risk Exposure` + `Evidence freshness and coverage`; Right: `Reviews` + `Remediation` + `Review period and approval`) | `rc-round4-fixes.spec.ts` (test 4 incl. 800px collapse), `rc-round3-fixes.spec.ts` (3/3), light/dark SoD Overview screenshots | Pending next candidate |
| `RC-UX-08` | Canonical distinct `Total Risk Findings` & `Total Activity Findings` across SoD reports (Preview, CSV, XLSX incl. deduplicated `Distinct totals`, PDF, DOCX), risk-acceptance invariance, and distinct-identity historical deltas (`Previous findings`, `Current findings`, `Newly detected`, `No longer detected`, `Net reduction`, zero-baseline-safe `Reduction %`) | `.NET` `ReportsWorkspaceTests`, `ReportsTests`, `SodReportsTests`, `SodViewsTests`, `SodPeriodsTests` (**27/27**); canonical `Get-ALTestFilter focused` (**169/169**); `rc-round4-fixes.spec.ts` (test 5), `reports-workspace-rpt01.spec.ts` (5/5), light/dark preview screenshots | Pending next candidate (verify exported XLSX/PDF/DOCX files on Windows) |
| `RC-UX-09` | Consolidated Settings sidebar (6 primary destinations + `About AuthLens` under 3 categories), internal `ContentTabList`/`ContentTabs`, canonical `#/settings/<dest>[/<tab>]` routes + legacy aliases, updated `settingsTarget` callers, and hidden authorized `#/settings/component-library` developer route | `rc-round4-fixes.spec.ts` (test 6), `settings-navigation.spec.ts` (**6/6**), `component-library.spec.ts` (**10/10**), light/dark Settings screenshots | Pending next candidate (Server admin `Users & Security` vs non-admin RBAC verification) |

### Release Candidate Acceptance – Round 5 (`R5-01`..`R5-11` — source level, awaiting next candidate)

Implemented/verified on `experiment/dotnet-backend` after baseline commit `059e324`; verified on this host with Level 1–2 `.NET` xUnit (`SapUserGroupScopeTests` **4/4** incl. 22-scenario `R5-07` security matrix & v1→v2 migration/backup; directly affected classes **77/77**; exact canonical `Get-ALTestFilter focused` gate **169/169**), frontend `check:types` (0) / targeted `eslint` (0 errors) / `test:unit` (**65/65**) / `build`, Playwright browser validation (**21/21** unique tests across 4 specs), 14 light/dark visual screenshots inspected, and repository static checks. Not yet included in a built RC; operator-executed canonical RC build (`build.ps1`), PowerShell 7 Pester / Python `ruff`, FULL regression, and native Windows Server/Desktop (WebView2) manual acceptance remain separate gates. Release status remains **NOT APPROVED**.

| ID | Classification | Scope | Automated & visual verification (source) | Native Windows acceptance |
| --- | --- | --- | --- | --- |
| `R5-01` | `VERIFIED EXISTING` | Admin-only Data Sources & Configuration (`RC-BUG-11`/`STAB-02`) preserved across consolidated Settings routes | `AccountReviewTests`, `AccountsTests` (part of **169/169** focused + **77/77** affected), `rc-round2-fixes.spec.ts` (**5/5**) | Pending next candidate |
| `R5-02` | `VERIFIED EXISTING` (+ minor chip fix) | Validity presets, custom date range, role categories (`All`/`ZC:*`/`ZO:*`/`Other`) + removable `Assignment status` `FilterChip` in `UserDetails` | `rc-round5-fixes.spec.ts` (test 2), `rc-round2-fixes.spec.ts` (**5/5**) | Pending next candidate |
| `R5-03` | `VERIFIED EXISTING` | Automatic filter application (`RC-BUG-13`) with zero stale manual `Apply filters` buttons | `rc-round2-fixes.spec.ts` (**5/5**), `rc-round4-fixes.spec.ts` (**6/6**) | Pending next candidate |
| `R5-04` | `IMPLEMENTED` | Wider resizable review side panel (`880px` default, `560–1280px`, accessible separator, expand/reset, `authlens-review-panel-width`) showing complete untruncated SAP role names & suffixes (`ENK`/`ENP`/`ENS`) | `rc-round5-fixes.spec.ts` (test 1 width, zero-ellipsis & persisted-width assertions), light/dark screenshots | Pending next candidate (WebView2 & Server browser check) |
| `R5-05` | `IMPLEMENTED` | Actionable overlap trigger in Activity Review opening shared `SupportingEvidenceView` (`mode="activity"`) reconciling 1:1 with canonical `roles` count | `SapUserGroupScopeTests` (backend payload), `rc-round5-fixes.spec.ts` (test 1), light/dark screenshots | Pending next candidate |
| `R5-06` | `IMPLEMENTED` | `Evidence` button on every Risk Review row opening shared `SupportingEvidenceView` (`mode="risk"`) grouped by `ACTVT1`/`ACTVT2` → activities → contributing roles → transactions (available to viewers & frozen snapshots) | `SapUserGroupScopeTests` (backend payload), `rc-round5-fixes.spec.ts` (test 1), light/dark screenshots | Pending next candidate |
| `R5-07` | `IMPLEMENTED` | Server-side fail-closed SAP User Group access control (`all`/`selected`/`none`), atomic v1→v2 `security/accounts.sqlite3` migration (`all` for existing v1, `none` default for new non-admins, locked `all` for admins), centralized `UserAccessScope.cs` across all user-derived APIs/reports/exports/periods/caches, `403` on unauthorized direct/bulk/period-transition access, session revocation + audit, `Settings → Users & Security → Users` UI & `QueryClient.clear()` | `SapUserGroupScopeTests` (**4/4**: 22-scenario security matrix + v1→v2 migration/backup preservation), `AccountsTests` & `AccountCompatibilityTests` (**169/169** focused), affected backend (**77/77**), `rc-round5-fixes.spec.ts` (test 4), light/dark screenshots | Pending next candidate (live Server multi-group sign-in, upgrade from v1 `accounts.sqlite3`, backup/restore) |
| `R5-08` | `IMPLEMENTED` | Separate **Business Roles reviewed** (`ZC:*`), **Release Roles reviewed** (`ZO:*`), and **Other Roles reviewed** (`> 0`) sections in `UserReviewProgress` using canonical backend `RoleNames.Scope` + fixed `pending` reconciliation | `reviewProgress.test.ts` (**65/65** unit), `SapUserGroupScopeTests`, `rc-round5-fixes.spec.ts` (test 2), light/dark screenshots | Pending next candidate |
| `R5-09` | `IMPLEMENTED` | Count-first hyphen labels (`N - Validated`, `N - Removal recommended`, `N - Pending`, `N - Under investigation`) replacing `Kept` with `Validated` while preserving persisted `"Keep"` decision values | `reviewProgress.test.ts` (**65/65** unit), `rc-round5-fixes.spec.ts` (test 2), light/dark screenshots | Pending next candidate |
| `R5-10` | `IMPLEMENTED` | `Export all (N)` button in Role Lookup backed by canonical `GET /api/roles/export` exporting all matching filtered roles across pages with exact filter/sort parity & formula-injection guard | `SapUserGroupScopeTests` (backend CSV export), `rc-round5-fixes.spec.ts` (test 3, 110+ roles across pages), light/dark screenshots | Pending next candidate |
| `R5-11` | `VERIFIED EXISTING` | Confirmed consolidated Settings sidebar (6 grouped destinations + `About AuthLens`, zero legacy entries) already built in Round 4 (`39c6a8b`/`059e324`) and identically embedded for Desktop & Server; operator screenshot came from an earlier installed build predating Round 4; `R5-07` integrated cleanly under `Users & Security → Users` | `rc-round5-fixes.spec.ts` (test 4 explicit 7-tab & zero-legacy-entry check), `settings-navigation.spec.ts` (**6/6**), `rc-round4-fixes.spec.ts` (test 6), light/dark screenshots | Pending next candidate (install newly built RC on target host to observe consolidated sidebar live) |

### Release Candidate Acceptance – Round 6 (`R6-01`, `R6-02` — source level, awaiting next candidate)

Implemented/verified on `experiment/dotnet-backend` after baseline commit `bc289a1`; verified on this host with Level 1–2 `.NET` xUnit (`DirectoryIdentityHealthTests` **1/1** + affected backend classes **34/34** = **35/35**; exact canonical `Get-ALTestFilter focused` gate **169/169**), frontend `check:types` (0) / targeted `eslint` (0 errors) / `test:unit` (**65/65**) / `build`, Playwright browser validation (**49/49** unique tests across 7 specs), 13 light/dark screenshots inspected, and repository static checks. Not yet included in a built RC; operator-executed canonical RC build (`build.ps1`), PowerShell 7 Pester / Python `ruff`, FULL regression, and native Windows Server/Desktop (WebView2) manual acceptance remain separate gates. Release status remains **NOT APPROVED**.

| ID | Classification | Scope | Automated & visual verification (source) | Native Windows acceptance |
| --- | --- | --- | --- | --- |
| `R6-01` | `IMPLEMENTED` | Renamed `Directory & Data Health` → `Directory & Identity Health`; exposed operational SAP User Group-scoped identity-matching & position-change metrics to Administrators & Reviewers (`canReview`), omitted for Viewers (backend + frontend, zero unused grid space), safe empty-scope `<EmptyState>` + disabled empty drilldown, updated tooltip, scope-keyed React Query cache guard, preserved admin-only restrictions on `/api/data-health`, `/api/employees/status`, `/api/configuration`, `/api/diagnostics`, `/api/data-sources/*`, and `Data Sources & Configuration` | `.NET` `DirectoryIdentityHealthTests` (**1/1**), `AccountReviewTests`, `DashboardAndSavedFiltersTests`, `SapUserGroupScopeTests`, `EmployeeDirectoryTests`, `PositionChangeTests` (**35/35** total); canonical `Get-ALTestFilter focused` (**169/169**); Playwright `rc-round6-r6-01.spec.ts` (**4/4**), `navigation-routes.spec.ts` (**4/4**), `position-changes.spec.ts` (**13/13**), `rc-round2-fixes.spec.ts` (**5/5**); 8 light/dark Dashboard role/scope screenshots | Pending next candidate (live Server multi-group Reviewer vs Viewer vs Admin sign-in & drilldowns) |
| `R6-02` | `VERIFIED EXISTING` + responsive breakpoint fix | Confirmed Round 4 `39c6a8b` already removed the separate bottom 50/50 grid from the sole `SodOverview.tsx` (operator screenshot predates Round 4); fixed premature `.sod-overview-main` collapse breakpoint (`1040px` → `860px`) so 1280px/1366px laptops preserve the approved 2:1 layout even with Filters expanded while 800px/375px collapse cleanly; updated obsolete pre-`RC-UX-07` assertion in `sod-layout.spec.ts` | Playwright `rc-round6-r6-02.spec.ts` (**1/1**), `sod-layout.spec.ts` (**16/16**), `rc-round4-fixes.spec.ts` (**6/6**); 5 full-page light/dark SoD Overview screenshots (1440px collapsed/expanded + 1280px expanded) | Pending next candidate (install newly built RC on target host to verify unified 2:1 SoD Overview live) |

### AuthLens 2.1.0 — Five-Extract Schema, Real SAP Acceptance & Final Local Regression Gate (`WP-210-01`..`WP-210-11` — Development, NOT APPROVED for production)

Implemented and validated on branch `v2.1.0` (version `2.1.0`, validated code commit `0ba810f`). All native backend and Playwright fixtures were migrated to the five-extract SAP CSV schema (`sap_sod_risk_tcode.csv`, `sap_user_role.csv`, `sap_role_catalog.csv`, `sap_role_suffix.csv`, `sap_role_tcode.csv` + unchanged AD Employee Directory), Batch 1/2 real SAP data acceptance and coordinated SAP refresh were verified (`WP-210-04`, `WP-210-10`), and all 7 stages of the operator-executed `WP-F` final local regression gate (`C:\AuthLens\Validation\2.1.0\wp-f-0ba810f-20261216-221614\`) passed 100% (`642/642` `.NET`, `616 passed / 0 failed / 10 skipped / 37 NativeAcceptance NotRun` Windows PowerShell 5.1 Pester, `68/68` frontend unit, `0` Release build warnings/errors, 30-cycle real-scale soak + Release Server/Desktop smoke `PASSED`, `1,110/1,110` Playwright with `0 ENOENT` and `0` orphan `BrowserHost` processes). Environment-limited checks (`pwsh` Pester and Python `ruff`, not installed on this host), authorized canonical RC packaging (`build.ps1`), dedicated AuthLens 2.0.0 upgrade acceptance, native Windows Server/Desktop manual acceptance, and merge to `main` remain separate pending gates.

| ID | Work Package | Scope & Findings | Automated Verification (Synthetic, This Host) | Real SAP / Release Gate |
| --- | --- | --- | --- | --- |
| `WP-210-05` | WP-A — Backend Fixture Migration & SoD Fixes | Migrated `Fixtures/sod/*.sod.txt`, `Fixtures/sod/analysis/*.sod.txt`, `Fixtures/imports/*.txt`, and 18 backend test classes to native v2.1.0; fixed two production bugs (`c47c674`): `SodPeriods.cs` keyed by unique `assignment_id` for users with multiple active assignments to the same role, and `SodDecisionStore.cs` raised hardcoded `<= 4` source-version limit to `<= Sources.All.Length` (`6`) | All 18 migrated backend test classes passed; `SapExtractV21Tests` (**12/12**); canonical `Get-ALTestFilter focused` passed | FULL `.NET` suite pending authorization |
| `WP-210-06` | WP-B — Playwright Fixture Migration | Migrated `frontend/tests/sod-fixture.ts` and all inline legacy CSV fixtures across `frontend/tests/*.spec.ts` to native v2.1.0; added `sap-v21-extracts.spec.ts`; updated `user-role-export.spec.ts` (`DEMO_UNKNOWN` active under v2.1.0 open-ended bounds) and 3 stale v2.0.0 assertions (`dashboard-filters`, `stabilization`, `compare-users-selection-filters`) | `npm run check:types` (0 errors), `npm run lint` (0 errors), `npm run build` passed; focused Playwright specs (`dotnet-host`, `rc-round6-r6-02`, `sod-analysis`, `sap-v21-extracts`, `data-source-browse`, `access-package`, `reports`, `rc-round5-fixes`, `sod-source-import`, plus fixed tests in `user-role-export`, `dashboard-filters`, `compare-users-selection-filters`, `stabilization`) verified passing | FULL Playwright suite pending authorization |
| `WP-210-07` | WP-C & WP-D — `USER_LOCK_RAW` & Assignment Origin (`COL_FLAG`) | Surfaced `USER_LOCK_RAW` via `<InfoTip label="SAP raw lock value">` in User Details (preserving `"0"` and `"64"`, normalized lock status unchanged); verified `Direct`/`Inherited` filter & CSV export in User Details, T-code deduplication, and SoD/period-compare independence (no global origin filter in User Directory or SoD) | Frontend `lock-metadata.test.ts` (part of **68/68** unit tests); `SapExtractV21Tests` (**12/12**); Playwright `sap-v21-extracts.spec.ts` (**2/2**) | Real SAP `USER_LOCK_RAW` & `COL_FLAG` checks (`REAL_SAP_ACCEPTANCE_V21.md` §§6–7) |
| `WP-210-08` | WP-E & WP-F — Cross-Source Integrity & Multi-Source Refresh Readiness | Verified multi-child composites, multi-path effective roles, non-composite `PARENT_ROLE` & fallback, trailing-colon bases, duplicate-key rejections, `NULL`/`""` `TTEXT`, validity boundaries, Data Health §9 checks, idempotent refresh, partial-failure retention, and review-decision preservation; documented six-source refresh synchronization risks in [IMPORT_AND_REFRESH.md](../data/IMPORT_AND_REFRESH.md) | `SapExtractV21Tests` (**12/12**); `LegacyRestoreTests` & `V1DataMigrationTests` preserved and passing | Real SAP refresh & upgrade rehearsal (`REAL_SAP_ACCEPTANCE_V21.md` §§9–15) |
| `WP-210-04` | Real SAP Data Acceptance (Batch 1 Closed & Batch 2 Verified) | Closed Batch 1 SAP scope clarifications (confirmed `ZO` roles with 0 TCodes and empty `COL_FLAG` are intentional while preserving synthetic support); backed up Batch 1 SQLite DB (`v2.1.0-acceptance-batch1-backup`, WAL-consistent `PRAGMA integrity_check: ok`); verified Batch 2 (`C:\temp\AuthLens`, 3 s export spread, identical content hashes to Batch 1) against cloned Batch 1 DB on Release `AuthLens.Api.exe` (unchanged fast-path `1,486 ms`, `skew = 3 s`, `inferred_within_window`), real-data disposable-copy coordinated failure injection (`H4-1`–`H4-6`), historical `Keep` + Period 1 (`676` findings) continuity, and Release performance comparison (`WP-I`); deferred item 13 (real 2.0.0 upgrade) | In-place Release `AuthLens.slnx` (`AuthLens.Api.exe --version` `2.1.0`, `AuthLens.exe --self-check` exit 0); Batch 1 & Batch 2 read-only reconciliation (`0` delta); `H4-1`–`H4-6` passed; `check-docs.py`, `check-secrets.py`, `check-structure.py` | **Passed with documented limitations** (real Batch 2 was content-identical so real changed-record delta stays synthetic/copy-verified; ready for authorized Full Local Regression) ([REAL_SAP_ACCEPTANCE_V21.md](REAL_SAP_ACCEPTANCE_V21.md)) |
| `WP-210-10` | Coordinated SAP Refresh, Atomic Activation & Consistency Diagnostics | Implemented shared pre-read stability check (`500 ms`), bounded transient retry (`3` attempts / `1 s` / `30 s`), coordinated SAP staging (`StageCandidateAsync` + `ValidateCoordinatedSetAsync`), single-transaction atomic SQLite `BEGIN IMMEDIATE` activation (`ActivateCoordinatedAsync` + `ApplyInTransactionAsync`), fail-closed coordinated hold, independent AD refresh, dynamic SAP timestamp-skew detection (`15 m` warning / optional block), individual-change invalidation, and Dashboard / RefreshBanner / Diagnostics UI integration; updated obsolete pre-Round-4 selectors in `rc-acceptance-fixes.spec.ts` and `server-source-configuration.spec.ts` and added coordinated-diagnostics assertions in `sap-v21-extracts.spec.ts` | In-place **Release** `CoordinatedRefreshTests` + `RefreshTests` + `SapExtractV21Tests` + `DiagnosticsTests` + `DataHealthTests` (**46/46**), `Get-ALTestFilter focused` (**169/169**), frontend `check:types` (0) / `lint` (0 errors) / `test:unit` / `build`, focused Release Playwright (`rc-acceptance-fixes` **7/7**, `server-source-configuration` **4/4**, `sap-v21-extracts` **3/3**) | **Verified (Release backend, frontend, focused Playwright 14/14, real-scale Release `H4-1`–`H4-6`)** |
| `WP-210-09` | WP-H — Documentation & Tracking | Reconciled [IMPORT_AND_REFRESH.md](../data/IMPORT_AND_REFRESH.md), [USER_ACCESS.md](../features/USER_ACCESS.md), [validation README](README.md), [WORK_PACKAGES.md](WORK_PACKAGES.md), and [ACCEPTANCE_TRACKER.md](ACCEPTANCE_TRACKER.md) | `check-docs.py` (0 failures), `check-secrets.py` (0 findings), `check-structure.py` (passed), `git diff --check` | Pre-release gate & RC build pending explicit authorization |
| `WP-210-11` | Full Regression Failure Triage, Stabilization & Final Local Gate (`WP-A`–`WP-G`) | Baseline full sequential Playwright run (`23e824f`, `--workers=1`, 3.6 h) recorded `989 passed / 121 failed / 0 skipped` (`1,110` total across `43` failing specs; preserved at `C:\AuthLens\Validation\2.1.0\2026-12-15-full-playwright-989-of-1110\`). Intermediate full run at `9021bde` (`wp-f-9021bde-20261215-125252\playwright-full-20261215-193407`, 2.6 h) reached `1,094/1,110` (`0 ENOENT`, `0` orphans). Final fixes in `43af1f0`–`0ba810f` resolved the remaining 16 failures (2 production defects: `ApplicationData.tsx` post-activation `CancelledError` race and `BrowserSourceUpload.tsx` duplicate `.sr-only` tab stop; 4 spec updates; 1 transient `net::ERR_NO_BUFFER_SPACE` re-verified clean). Targeted 8-spec rerun (`wp-e-final-7-specs-0ba810f`, 20.4 m) passed **90/90** (`A11Y_PROBLEMS 0`), followed by the complete 7-stage `WP-F` gate on `0ba810f` (`C:\AuthLens\Validation\2.1.0\wp-f-0ba810f-20261216-221614\`) | Operator-executed `WP-F` on `0ba810f`: `01-static-checks` passed (`2.1.0`, `52` docs, `0` secrets, `0` vulnerable NuGet refs, `8/8` Python + `13/13` Node script tests, `1447` Lucide icons, `74` PS AST, `git diff --check`); `02-frontend` (`check:types` 0, `lint` 0 errors / 73 warnings, `test:unit` **68/68**, `vite build` 5.49 s, `npm audit --omit=dev` 0); `03-dotnet-build` clean `--no-incremental` Release (**0 warnings, 0 errors**, 52.75 s); `04-dotnet-tests` full `.NET` (`Category!=Publish`, **642 passed, 0 failed, 0 skipped**, 5 m 33 s); `05-pester` Windows PowerShell 5.1 (**616 passed, 0 failed, 10 skipped, 37 NativeAcceptance NotRun**, 281.64 s); `06-soak-and-smoke` 30-cycle real-scale soak (`PeakWS=835.7 MB`, `PostRestartWS=245.1 MB`, `DB=73.38 MB`, `WAL=36.58 MB`, `staging=0`, `Discarded` records = `0`, `Decision=Keep`, `Period1=676`) + Release Server & Desktop smoke (`AuthLens server 2.1.0`, `AuthLens.exe --self-check` exit `0`, `WP_H_SMOKE_RESULT: PASSED`); `07-playwright-full` (**1,110 passed, 0 failed, 0 skipped, 0 ENOENT, 0 orphan `BrowserHost` processes**, 2.4 h); installed `AuthLens` service unchanged | **Passed on `0ba810f` (`WP-A`–`WP-F` complete).** Remaining separate gates: `pwsh` Pester & Python `ruff` (not installed on host), authorized canonical RC build (`build.ps1`), dedicated AuthLens 2.0.0 upgrade acceptance, native Windows Server/Desktop manual acceptance, and merge to `main`. **Development — NOT APPROVED for production.** |

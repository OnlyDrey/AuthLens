# Local validation and GitHub Actions (AuthLens)

The sole active workflow is `.github/workflows/validate.yml`, triggered **only by
push to main**. No experiment/work/PR, dispatch, schedule, downstream workflow or
production deployment trigger exists. Jobs have read-only repository permissions,
pinned 40-character SHA actions, bounded timeouts (`15`–`25` min) and no publish
or deployment credentials. No workflow is executed or dispatched during local
development.

## Jobs and CI scope (CI-01)

- **Frontend (`ubuntu-latest`, 15 min):** reproducible `npm ci`, version and
  repository contracts (`product-version.mjs`, `scripts/tests/*.test.mjs`,
  `check-workflows.py`, `check-structure.py`, `scripts/tests/test_*.py`),
  `check-docs.py`, `check-secrets.py`, TypeScript (`check:types`), ESLint,
  frontend unit tests (`test:unit`), `sync-lucide-catalog.mjs --check`,
  `npm audit --omit=dev`, and production `npm run build`. Uploads `frontend-dist`
  once for backend and browser jobs.
- **Backend (`ubuntu-latest` and `windows-latest`, 25 min):**
  - Both runners: `.NET 10.0.x` restore/build and non-publish xUnit tests
    (`Category!=Publish`, `.trx` logger), NuGet advisory audit
    (`scripts/check-dependencies.py`), active PowerShell syntax check
    (`backend/scripts/check-powershell.ps1` under `pwsh`), and pinned
    Pester `5.7.1`.
  - Linux (`ubuntu-latest`): SSH orchestrator tests
    (`bash backend/scripts/tests/deploy-windows.test.sh`) and portable
    cross-platform Pester tests.
  - Windows (`windows-latest`): Windows CI-compatible Pester tests under `pwsh`
    excluding `-Tag 'NativeAcceptance'`.
  - Failure diagnostics: `.trx` and `pester-results.xml` artifacts are uploaded
    on failure (`retention-days: 7`).
- **Browser (`ubuntu-latest`, 15 min):** `.NET` production host (`AuthLens.BrowserHost`),
  one worker, focused UI/host smoke (`dotnet-host.spec.ts`, `component-library.spec.ts`).
  Failure traces are uploaded on failure (`retention-days: 7`). The complete browser
  regression suite remains local.

## PowerShell and Pester test classification

| Category | Where it runs | Suites / scope |
| --- | --- | --- |
| **Portable CI tests** | GitHub Actions (`ubuntu-latest` & `windows-latest`) + local (`pwsh` / `powershell`) | `check-powershell.ps1`, `deploy-windows.test.sh` (Linux), `TestHelpers.Tests.ps1`, `verify-release.Tests.ps1`, `Acceptance-Harness.Tests.ps1`, `Build-Workflow.Tests.ps1` |
| **Windows CI-compatible tests** | GitHub Actions (`windows-latest`, `pwsh`, `-ExcludeTag 'NativeAcceptance'`) + local Windows | All remaining mocked/disposable suites under `backend/scripts/tests/` (including `AuthLens.Deploy`, `AuthLens.Installer` unit/transaction blocks, `Schema-MigrationUpgrade`, `Installer-Preflight`, `Installer-FailureRecovery`, `Installer-StateRecovery`, `Installer-PublishedRelease`, `Deployment-DryRun`, `Deployment-Network`, `Deployment-Recovery`, `Packaged-Runtime`, `Recovery-AuditRegistration`, `Recovery-Tooling`, `Artifact-Layout`, `Artifact-Retention`, `Server-*`, `Service-Manager*`, `Upgrade-Readiness`, `Acl-NamedPrincipals`, `AuthLens.Acl`, `AuthLens.Admin`, `start-server-test`) |
| **Native Windows acceptance tests (`-Tag 'NativeAcceptance'`)** | Local Windows acceptance / build host only (never executed in CI) | `InnoIsolation.Tests.ps1` (ISCC compile), `InnoMetadata.Tests.ps1` (live Inno probe install/uninstall), `AuthLens.Admin.System.Tests.ps1` (elevated SYSTEM Task Scheduler), `AuthLens.Acl.Native.Tests.ps1` (real NTFS DACL & elevated `icacls /restore`), `AuthLens.Acl.Performance.Tests.ps1` (1,000-file NTFS ACL benchmark), `AuthLens.Junction.Tests.ps1` (real NTFS junctions & elevated `icacls /restore`), and the opt-in release-binary `Describe` block in `AuthLens.Installer.Tests.ps1` (`AUTHLENS_INSTALLER_TEST_RELEASE`) |

CI never installs or deploys AuthLens, never registers Windows services or SYSTEM
tasks, and never compiles or executes Setup programs. On elevated GitHub Windows
runners, the non-elevation refusal test in `Recovery-Tooling.Tests.ps1` is skipped
by its explicit elevation guard and verified locally in a non-elevated Windows shell.

## Release and local equivalents

Only `validate.yml` is active. No automatic release publisher is enabled: stable
promotion, validated exact-commit artifacts and release approval remain required
before any future publication. Installer/deployment scripts validate manifests
and checksums locally.

Local repository checks, from the repository root:

```bash
python3 -m pip install -r scripts/requirements-checks.txt
python3 scripts/check-workflows.py
python3 scripts/check-structure.py
python3 -m unittest discover -s scripts/tests -p 'test_*.py'
node --test scripts/tests/*.test.mjs
node scripts/product-version.mjs
node scripts/sync-lucide-catalog.mjs --check
python3 scripts/check-docs.py
python3 scripts/check-secrets.py
```

`.NET`/frontend/browser commands and progressive scope are in
[development](README.md). `scripts/check-dependencies.py` fails on advisory findings
or malformed audit output; an unavailable advisory service is not a clean audit.
Python is required only for repository checks and optional historical reference
generators, never to start the active application or its default browser host.

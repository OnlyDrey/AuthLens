# Server network access, HTTPS and reverse proxies

AuthLens Server supports a specifically configured private LAN endpoint over HTTPS. Desktop remains loopback-only. Use dedicated installation,
data, keys and certificates; deployment does not infer credentials, TLS or existing data. Current verification boundaries are in
[acceptance status](../validation/STATUS.md).

## 1. Hosting boundary

### Personal appearance and effective UI permissions

Authenticated account themes are personal (`light`, `dark`, `system`, or application-default fallback).
The header toggle saves only the signed-in account; **My Profile → Personal theme** also offers System
and Application default. Preferences live in the existing private account store metadata and survive
sign-out, restart and account-store backups. Deleting an account removes its live personal preference.
Application theme and palettes remain administrative defaults; Desktop/shared-token mode keeps its
existing local application preference. The authenticated theme is loaded before the application shell
and applied before paint. A stored browser hint is only an initial appearance hint, never account authority.

The account response supplies effective permissions from the backend permission map. Settings and Global
Refresh are absent when `admin` is unavailable; account and source management remain inside the guarded
Settings container. Personal appearance needs only `profile`. Review and export permissions are unchanged.
Account sessions refresh on window focus and every 30 seconds (passive reads that do not extend the inactivity lifetime), synchronizing personal appearance and
permissions across browsers/devices. Permission changes remain enforced on every API request immediately;
the UI is a convenience, never an authorization boundary. An open Settings view closes when administrative
permission is lost. Direct API calls still require the existing authorization and CSRF checks.

Focused account tests cover independent users, session/restart persistence, account switching in one browser (BUG-05, `session-timeout.spec.ts`), default fallback and attempts
to target another account. Native deployed UI acceptance remains separate from isolated browser tests.

| UI boundary reviewed | Effective permission and behavior |
| --- | --- |
| Main navigation and read-only user/access/risk views | Existing read access retained; non-administrators bootstrap branding, feature flags and `has_usable_data` from sanitized `GET /api/presentation` without touching `/api/configuration` or `/api/diagnostics` (`RC-BUG-11`) |
| Dashboard `Data Sources & Configuration` | Administrator-only (`admin`); completely omitted from both UI and `GET /api/dashboard` (`sources`, `last_successful_refresh`, `employees` metric, and Settings hints excluded) for `viewer`/`reviewer` roles (`RC-BUG-11`, `R6-01`) |
| Dashboard `Directory & Identity Health` (`R6-01`) | Administrators and reviewers (`review`); operational identity-matching (`email_matches`, `directory_missing`, `directory_ambiguous`, `unresolved`, `coverage_total`) and `position_changes` statistics strictly scoped by the account's SAP User Group access scope on the server (`V1Dashboard.cs`); completely omitted from both UI and `GET /api/dashboard` for `viewer` roles; administrative `/api/data-health`, `/api/employees/status`, `/api/data-sources/*`, `/api/configuration`, and `/api/diagnostics` remain strictly administrator-only (`403 Forbidden` to reviewers and viewers) |
| Settings, imports, source management, refresh schedules, backup/restore, account management | Settings container requires `admin` (direct `#/settings*` routes redirect away with an administrator-required notice); `/api/configuration`, `/api/settings`, `/api/diagnostics`, `/api/data-sources/*`, `/api/refresh-schedule`, `/api/employees/status`, `/api/server/sources/*`, `/api/v1/datasets`, `/api/v1/jobs` return `403 Forbidden` to non-administrators and `401` to anonymous callers; account APIs additionally require `accounts` (`RC-BUG-11`, `STAB-02`) |
| Header Global Refresh | Hidden without `admin`; API authorization unchanged |
| Personal appearance and profile | Own account only, `profile`; no administrative access needed |
| Saved Filters | Reading/loading/clearing retained; shared save/rename/delete controls require `admin` |
| Functional Group membership management | Add/manage and mutation dialogs require existing `admin`; classification reads retained |
| SoD periods | Create/delete/recapture require `admin`; transition controls require existing `approve`; frozen-evidence rules unchanged |
| SoD review decisions and remediation | Existing `review` checks retained; Reviewer workflow unchanged |
| Exports and reports | Existing `export` permission remains available to all defined account roles; no permission expansion |
| Direct API and route access | Existing request boundary, CSRF and store authorization remain authoritative |
| SAP User Group data access scope (`R5-07`) | Server-side fail-closed scoping per application account (`all` / `selected` / `none`) enforced across every SAP user-derived API, Dashboard, Directory, User Details, Compare Users, Release Access, Account Review, Employee Directory, Functional Groups, SoD views/decisions/simulation/periods, Reports, Exports, and caches (`UserAccessScope.cs`); direct unauthorized user/comparison/mutation/export requests return `403 Forbidden`, and non-unrestricted accounts cannot transition/approve global review periods (`403 Forbidden`) |

- Default: loopback only. Desktop always uses `127.0.0.1` and an OS-assigned port.
- Network Server requires `--network`, one specific private `--listen` address, a fixed port, a usable certificate and explicit `--allowed-hosts`.
- All-interface, public, multicast and loopback addresses are refused for network mode. Hostnames are exact; wildcards are refused.
- Direct allowed hosts must be covered by the backend certificate SAN. A certificate also needs a private key, validity, server-authentication usage
  and adequate key strength. Clients and proxies must independently validate chain trust and the name they connect to.
- A TLS startup self-check verifies that the operating system can use the private key. Windows ephemeral keys are prepared for SChannel.
  Do not disable TLS verification to work around a handshake failure.

## 2. Configuration

CLI options override their `AUTHLENS_*` environment counterparts. Unknown or incomplete options fail closed. Use `AuthLens.Api --help` for the
complete maintenance-command reference. Secrets are not accepted on the command line.

| Option | Environment | Purpose |
| --- | --- | --- |
| `--data-dir` | `AUTHLENS_DATA_DIR` | Absolute dedicated local data directory |
| `--listen` | `AUTHLENS_LISTEN` | Specific listen IP |
| `--port` | `AUTHLENS_PORT` | Fixed network port |
| `--network` | `AUTHLENS_NETWORK=true` | Explicit LAN enablement |
| `--allowed-hosts` | `AUTHLENS_ALLOWED_HOSTS` | Direct HTTP hosts with backend SAN coverage |
| `--proxy-hosts` | `AUTHLENS_PROXY_HOSTS` | Public HTTP hosts accepted only from trusted TCP peers |
| `--trusted-proxies` | `AUTHLENS_TRUSTED_PROXIES` | Verified proxy IPs or narrow CIDRs; default none |
| `--trusted-proxy-hops` | `AUTHLENS_TRUSTED_PROXY_HOPS` | Maximum trusted hops, default 1, range 1–5 |
| `--cert` | `AUTHLENS_CERT` | PFX/PKCS#12 or PEM certificate |
| `--cert-key` | `AUTHLENS_CERT_KEY` | PEM private-key path |
| `--cert-password-file` | `AUTHLENS_CERT_PASSWORD_FILE` | Protected password file |
| `--auth` | `AUTHLENS_AUTH` | `accounts` by default; `shared-token` for isolated clients/tests |
| `--no-worker` | — | Disable the import worker for isolated diagnostics |

`AUTHLENS_CERT_PASSWORD` is an environment-only alternative when no password file is configured. The generated/protected API capability and
`AUTHLENS_PRINCIPAL` belong to local automation; they do not replace an administrator account for account/storage administration.

## 3. Local accounts and sessions

Server stores local accounts in `<data-dir>/security/accounts.sqlite3`, separately from business evidence. Passwords use Argon2id verification;
account activation/recovery codes are local, one-use and expire. Bootstrap through the supported local administration workflow or
`AuthLens.Api --data-dir <directory> --accounts-code`. Never log or commit the returned code or credentials.

Sessions use host-only Secure, HttpOnly, SameSite=Strict cookies over HTTPS. Each account session has its own CSRF secret. The frontend echoes
that value on writes in addition to same-origin enforcement. Session identifiers, CSRF values and one-time codes are stored as digests where applicable.
Failed sign-ins are throttled. Unknown users receive the same password-verification path.

**Inactivity and absolute session lifetime (BUG-04, SEC-01, RC-BUG-08).** The server ends a session after the configured inactivity lifetime (default
30 minutes; administrator-configurable in **Settings → Security & Governance → Users & Security → Session Management** — legacy bookmark `#/settings/user-management` supported — across `5 minutes`,
`15 minutes`, `30 minutes`, `1 hour`, `2 hours`, `4 hours`, `8 hours`, and `24 hours`, or disabled entirely) or its independent absolute
lifetime (default 12 hours, 1 to 24 hours; also configurable via `/api/auth/policy`), whichever comes first. Administrators save Session
Management changes through the standard **Apply settings** (`POST /api/configuration`) workflow, which persists `session_inactivity` in
settings and synchronizes `security/accounts.sqlite3` live without requiring a service restart. Changes take effect immediately on existing
authenticated sessions (evaluated per request: tightening enforces the shorter window immediately, loosening extends the inactivity window,
and disabling stops inactivity expiry without signing out active sessions), broadcast across open browser tabs, persist across application
and service restarts, and record `policy.session_inactivity_update` (`before`/`after` `{ idle_enabled, idle, absolute }`) in the security
audit. Non-administrators receive `403 Forbidden`. Existing configurations and backups lacking `session_inactivity` remain compatible and
preserve the 30-minute enabled default on fresh installations and resets (custom values travel in private exports).

Disabling the inactivity timeout disables only inactivity-based automatic sign-out (the duration selector is disabled while retaining the
previously selected duration, and a security warning is displayed). It never disables explicit logout, administrative session revocation,
account disablement enforcement, authentication/authorization/CSRF checks, or the independent absolute session lifetime (default 12 hours).

Expiry is enforced by
the request boundary on every API call, so an expired session is refused (401) and cannot be revived. Only user activity moves the inactivity
clock: reads the browser makes without recent user input (polling, refresh on focus, the session timer) carry `X-AuthLens-Activity: passive`
and do not extend it, while writes and reads within a minute of real input do. Before an inactivity expiry the UI shows **Are you still
there?** with a countdown and **Continue session** (an explicit `POST /api/auth/session/continue`) or **Sign out**; the warning starts a fifth of
the inactivity lifetime before the end (at least one, at most five minutes, never more than the lifetime itself). The absolute lifetime is never
extended; its warning offers only sign-out (and remains active when inactivity timeout is disabled). On expiry the UI clears every cached query,
shows the sign-in page with the reason, and submits nothing pending (an open review decision stays unsent). Other tabs follow a continue,
policy update, or sign-out within a second (BroadcastChannel) and otherwise on their next 30-second read. API responses are `no-store`. Covered
by .NET `AccountsTests` and `ConfigurationTests` (all 8 durations, disabled state, live enforcement, passive reads, activity, continue,
explicit logout, admin revocation, account disablement, absolute lifetime, admin permission enforcement, restart persistence, audit logging,
and legacy import/export compatibility), frontend unit tests (`session-timing.test.ts`), and browser specs (`session-timeout.spec.ts`,
`session-inactivity-settings.spec.ts`); native acceptance pending on a candidate that contains it.

Permissions are enforced per route: viewers read/export, reviewers also record permitted decisions, administrators manage data/settings/accounts.
Unknown writes are denied. Account management requires a real administrator session. Permanent deletion checks expected revision and exact username,
prevents self-deletion and deletion of the last active administrator, removes credentials/sessions/one-time codes and minimizes attributable security
metadata while preserving opaque audit links and immutable business evidence. Retained backups remain protected and can contain earlier account state.

**SAP User Group data access control (`R5-07`).** In addition to role-based permissions, Server mode enforces server-side data-level access
control per application account based on canonical SAP User Group (`CLASS` / `user_group`):

- **Supported modes:** `all` (All SAP User Groups — mandatory and locked for `administrator` accounts), `selected` (Selected SAP User Groups —
  explicit non-empty allowlist of canonical SAP User Groups; empty selections are rejected with `422` and fail closed to `none` at runtime), and
  `none` (No SAP user access — zero SAP users, zero conflicts/reviews/reports/exports for SAP users; mandatory default for newly created
  non-administrator accounts).
- **Fail-closed enforcement:** Missing, malformed, or unrecognized `access_scope` values fail closed to `none`. Direct access to out-of-scope
  SAP users (detail pages, comparisons, reviews, decision histories/evidence, simulations, employee records, functional-group mutations, explicit
  export username lists, or mixed authorized/unauthorized bulk review payloads) returns `403 Forbidden` with zero partial writes. Users without
  a SAP User Group are accessible only to unrestricted (`all`) accounts.
- **Historical & frozen snapshots:** Viewing historical/frozen review periods applies the account's current SAP User Group scope fail-closed
  without mutating frozen snapshot records; scoped accounts are blocked (`403 Forbidden`) from transitioning or approving global review periods.
- **Cache isolation & session revocation:** Backend SoD analysis and period-progress caches are keyed by effective access scope; updating an
  account's scope in **Settings → Users & Security → Users** records a security audit event (`user.update`), immediately revokes active sessions
  for that account, and clears frontend React Query cache on account/scope transitions.
- **Schema v1 → v2 migration & backup compatibility:** `security/accounts.sqlite3` upgrades atomically from schema v1 to v2 (`access_scope`,
  `access_groups` columns). Pre-existing v1 accounts are explicitly migrated to `all` (recorded via `system.access_scope_migration` audit event)
  while newly created non-administrator accounts default to `none`; encrypted backups and restores preserve schema v2 access scopes cleanly.
  Covered by .NET `SapUserGroupScopeTests` (22-scenario security matrix + v1→v2 migration/backup preservation), `AccountsTests`,
  `AccountCompatibilityTests`, and Playwright `rc-round5-fixes.spec.ts`; native Windows Server acceptance pending on a candidate containing it.

## 4. Host, Origin and CSRF

State-changing browser requests need the exact effective scheme/host/port to match Origin, or the supported same-origin browser signal when Origin
is absent. Invalid, opaque, foreign or wrong-port origins are rejected. Session CSRF verification and authorization still apply afterwards.
Do not configure permissive CORS, wildcard origins or trust-all proxies. HTTPS cannot be downgraded by forwarded headers; secure cookies and
HSTS remain enabled. Static assets and health endpoints contain no authenticated business data.

Boundary refusals include a correlation ID. Protected server logs contain sanitized raw/effective host/scheme, Origin comparison, original TCP peer,
trust/application status and parsed forwarded values. They do not echo cookies, authorization, credentials or arbitrary malformed header content.

## 5. Reverse proxy (Pangolin or another trusted proxy)

The proxy's public HTTPS origin and its internal TLS target are separate identities. A backend certificate does not need the public hostname when
the proxy connects using a different, certificate-valid internal IP/name.

Example: public `https://lens.example.com`, upstream `https://192.168.10.20:18795`, verified connector peer `192.168.10.30`:

```powershell
& .\AuthLens.Api.exe --data-dir C:\AuthLens\server-test\data --network --listen 192.168.10.20 --port 18795 `
  --allowed-hosts 192.168.10.20 --proxy-hosts lens.example.com --trusted-proxies 192.168.10.30 `
  --cert C:\AuthLens\server-test\tls\server.pfx --cert-password-file C:\AuthLens\server-test\tls\cert-password
```

For managed Windows deployment set `AllowedHosts`, `ProxyHosts` and `TrustedProxies` in explicit deployment JSON. The test launcher supports
`AllowedHosts`/`TrustedProxies`; use the Server CLI or deployment module when proxy-only hosts are needed.

### Trust boundary

Confirm the TCP peer from network/refusal evidence before trusting it. With Newt it is usually the connector machine's LAN address, not the public
Pangolin host, DNS address or browser IP. No address is trusted implicitly, including loopback. CIDRs wider than IPv4 /24 or IPv6 /64 are refused;
prefer a single verified peer. Forwarded Host must be allowed, forwarded scheme must remain HTTPS and every walked hop must itself be trusted.
Client-supplied earlier hops are not trusted automatically. RFC `Forwarded` and Cloudflare-specific identity headers are not interpreted.

### Proxy resource checklist

| Setting | Requirement |
| --- | --- |
| Public domain | Intended AuthLens resource only |
| Upstream | Correct internal IP/name, HTTPS protocol and required port |
| Backend TLS | Verification enabled; upstream name matches SAN; trust configured in the component that opens the TLS connection |
| Host/forwarding | Preserve public Host or `X-Forwarded-Host`, `X-Forwarded-Proto: https` and the legitimate `X-Forwarded-For` chain |
| Authentication | Preserve existing proxy gate, access policies and AuthLens authentication |
| Exposure | Keep the backend behind the proxy; do not publish its management/listen port unnecessarily |

A proxy-gate 401 does not prove backend reachability. Authenticate through both gates and verify frontend assets, API requests, sessions and any
applicable WebSockets from outside the LAN. Do not weaken authentication to complete acceptance.

## 6. Firewall (one verified source, one port)

Inspect current service-scoped rules before changing them. Restrict new allowances to the verified connector and required direct-access clients/subnets,
TCP port and intended private/domain profiles. Do not add public/all-source rules or change unrelated resources. Confirm the connector can reach the
backend without disabling certificate validation. Opening a firewall port is not authentication.

## 7. Windows service and filesystem permissions

Use [supported Windows deployment](WINDOWS_DEPLOYMENT.md) with service `AuthLens`, identity `NT SERVICE\AuthLens`, explicit paths and verified
release packages. The service needs read access to program/TLS/keys and modify access only to its dedicated mutable storage. Keep root/configuration
restricted to administrators/SYSTEM and the intended operator. Never grant broad write access to fix a startup problem.

Audit before remediation. Preserve DACL backups, checksums and incomplete journals; a junction is accepted only at the explicitly configured release
pointer and only after target validation. See [NTFS permissions](WINDOWS_DEPLOYMENT.md#ntfs-permissions). Do not reset global Windows ACLs.

## 8. Acceptance

Verify normal chain/name TLS validation, readiness, correct build, account authorization, local same-origin login, rejection of foreign Origin,
missing CSRF and spoofed forwarding from an untrusted client. Restart the service and compare data/account/evidence fingerprints. Check external
access independently after proxy authentication. Use synthetic probes and focused tests, never credentials in logs or full regression by default.

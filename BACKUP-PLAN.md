# Cloud backup — plan

**Status:** phase 1 implemented (manual backup + restore), not yet deployed and not
yet exercised against a real repository. Phase 2 (auto-backup) is specified in §7 but
not built.

**Not verified yet:** real GitHub API calls (needs the `exs-data` repo and a token),
and therefore CORS behaviour in practice. Everything else — envelope round-trip,
tamper detection, sha handling on create vs update, the no-configuration invariant and
the UI — is covered by the suites.

## 1. Goal and non-goals

**Goal:** a copy of the data survives the phone. If the device is lost, wiped, or the
browser evicts storage, the expenses can be restored.

**Not goal:** sync. No merge, no conflict resolution, no live multi-device editing.
One snapshot leaves the device; the user can pull it back if they need it. This is
the difference between a weekend of work and the hardest part of the app.

Explicitly out: making two devices stay in step. If a backup is restored on a second
device, that is a *fork*, and the UI should say so rather than pretend to reconcile.

## 2. Security invariants (non-negotiable)

These are the rules that keep this feature from becoming a data leak. Each one is
testable, and each has a test in §11.

1. **No baked-in destination.** The app ships with no repository and no default
   path. A fresh install has nothing configured and therefore cannot transmit
   anything. The destination is per-device configuration, never a default, never a
   fallback, never a "just works" convenience path.
2. **No credential in the app bundle.** No PAT, not even a read-only one. The app
   repository is public for Pages, so anything in the JS is scraped within hours —
   and a `contents: write` token in the bundle would additionally funnel every
   user's backup into that one repository.
3. **The token never enters `Doc`.** It lives in its own storage key, outside the
   document, and is excluded from export. Otherwise every backup file and every
   manual export would contain it.
4. **The token never gets logged or displayed** beyond a masked suffix.
5. **Least privilege:** fine-grained PAT, scoped to one repo, `Contents: read and
   write` only, with an expiry date. No `workflow`, no admin, no org scopes.

Consequence of (1) and (2): other people using the published app send their backups
to *their* repositories, using *their* tokens, or nowhere at all. Nothing of the
owner's is reachable without a token that grants it, and a private repository
rejects unauthenticated writes outright.

## 3. Where backups go

| Option | Free forever | Verdict |
| --- | --- | --- |
| **Private GitHub repo via REST API** | Yes — API is free, Pages already free | **Recommended** |
| GitHub Gist | Yes | "Secret" gist is *unlisted*, not private; every save rewrites the whole file. No |
| Google Drive / Dropbox | Yes, but OAuth | Public-client OAuth + token refresh; Google expires refresh tokens after 7 days for unverified apps. More moving parts than value |
| S3 / R2 / B2 | Free *tier* | Precisely the "free until it isn't" risk we ruled out at the start |
| WebDAV / NAS | Only with hardware | Needs an always-on machine |

**A second, private repository is required** — `exs-data`, separate from the public
app repo. Expenses must never land in the Pages repository.

## 4. Backup file format

Not the bare document. A thin envelope:

```jsonc
{
  "format": "exs-backup",
  "formatVersion": 1,
  "exportedAt": "2026-12-05T22:41:03.000Z",
  "deviceLabel": "Pixel 8",       // optional, helps identify the source
  "checksum": "sha256:…",         // over the JSON of `doc`
  "doc": { "version": 1, "settings": {}, "categories": [], "expenses": [] }
}
```

Why an envelope: restore can verify integrity *before* replacing anything, and the
format can evolve without touching the stored document. Import stays
backwards-compatible — accept a bare `Doc` (today's export) as well as an envelope.

The **data contract still governs `doc`**: the frozen fixture round-trip test must
pass against a restored envelope.

## 5. Repository layout

**Recommended:** a single `data.json`, overwritten on each backup. Git history *is*
the version history — no retention logic to write, no snapshot silently lost, and
any past state is recoverable from the GitHub UI. ~50 KB per commit, compressed far
smaller; thousands of backups stay well under any limit.

**Alternative:** dated files (`backups/2026-12-05.json`). Easier to eyeball in the
GitHub UI, but cleanup becomes the user's problem. See decision 2.

## 6. GitHub API surface

Base: `https://api.github.com` · `Accept: application/vnd.github+json` ·
`X-GitHub-Api-Version: 2022-11-28` · `Authorization: Bearer <token>`.
`api.github.com` sends permissive CORS headers, so a static app can call it directly.

**Test connection**

```
GET /user                          → confirms the token is live, returns the login
GET /repos/{owner}/{repo}          → confirms the repo exists and is reachable
GET /repos/{owner}/{repo}/contents/data.json
                                   → 404 means "empty target, fine"
```

**Back up**

```
GET  /repos/{owner}/{repo}/contents/data.json   → current sha (or 404)
PUT  /repos/{owner}/{repo}/contents/data.json
     { "message": "exs backup 2026-12-05T22:41Z",
       "content": "<base64 of the envelope>",
       "sha": "<sha from the GET, omitted when creating>" }
```

One commit per backup. `PUT` without `sha` creates; with a stale `sha` returns 409 /
422 — refetch and retry once.

**Restore**

```
GET /repos/{owner}/{repo}/contents/data.json
    → base64 content, decode, parse envelope, verify checksum
```

Rate limits (5,000 requests/hour authenticated) are irrelevant at this volume.

## 7. Flows

**Configure** (~3 minutes, one time). **Settings → Data → Cloud backup** opens the
setup sheet: repo (`you/exs-data`) + PAT, **Test connection** before saving, token
shown masked. This is the only place credentials are entered.

**Quick backup.** A sync button in the **Settings header** (top right) backs up
immediately with no confirmation. When nothing is configured it opens the setup
sheet instead of failing, and makes no network request.

**Back up now.** Also available inside the setup sheet. Build envelope → `GET` sha →
`PUT`. Fire-and-forget; the UI never waits on it. Status line reports "backed up 2
hours ago" or the last error.

**Restore.** Fetch → verify checksum → preview (expense count, category count,
`exportedAt`, `deviceLabel`) → explicit confirm → replace via `sanitizeDoc`. Same
two-step confirmation as Clear all data.

**Status.** Reuse `settings.lastBackupAt` and the existing 14-day nudge; add relative
time plus the last error if the most recent attempt failed.

### Auto-backup mechanics (phase 2)

The only reliable trigger for a web app is **app open**. A closed PWA cannot push
(network on `pagehide` is not dependable; Background Sync is Chromium-only and fires
at the browser's discretion). So the trigger is foreground, gated by staleness.

On boot, ~3 s after the UI is interactive:

1. Configured? if not, stop.
2. Online? if not, queue and stop.
3. `lastBackupAt` older than 24 h? if not, stop.
4. Document fingerprint differs from the one stored at the last backup? if not, stop.
5. `GET` sha → `PUT` envelope. One commit, in the background.
6. Update `lastBackupAt` + fingerprint, and the status line.

Step 4 is what keeps this quiet: GitHub creates a commit on every `PUT`, even for
byte-identical content, so the fingerprint is checked locally **before any request**.

Failures never surface as a modal — only as a status line, with the existing 14-day
staleness nudge as the backstop for a silently expired token. Ships behind a toggle
(default on once configured), so it is phase 1 plus one switch.

**Assumes one device per repository.** With a single overwritten file, a second
device would clobber the first or be refused by the "remote newer" guard every day.
If a second device ever appears, give it its own repo (or a per-device path).

## 8. Safety rules

1. **Never block logging.** A failure is a status line, never a modal.
2. **Never clobber a newer remote.** Before overwriting, compare the remote
   `exportedAt` with local `lastBackupAt`; if the remote is newer, refuse and ask.
   This is the guard against restoring old data somewhere and erasing today's.
3. **Offline:** queue the request, run it when connectivity returns.
4. **Idempotent:** backing up twice in a row is harmless.
5. **409 on write:** refetch the `sha`, retry once, then surface the error.
6. **No destination → inert.** Empty configuration means zero network calls.

## 9. Deliberately not building

Merge / CRDT · multi-device sync · background backup while the app is closed (a web
app cannot) · automatic restore · encryption by default · third-party cloud providers.

## 10. Phases

| Phase | Scope | Effort |
| --- | --- | --- |
| **1** | Manual "Back up now" + "Restore" + configure/test connection + status and errors | Half a day |
| **2** | Auto-backup on app open when the last one is >24 h old and the document changed; offline queue | Half a day |
| **3** | Optional passphrase encryption (AES-GCM) so a leaked token exposes nothing; dated snapshots with retention | Optional |

Encryption trade-off: protects the payload even if the token leaks, but the file is
no longer human-readable and the passphrase becomes a thing that can be lost. See
decision 4.

## 11. Test plan

- GitHub client behind an interface and injected — tests use a fake, no network.
- Unit: envelope build/parse, checksum verify, raw-vs-envelope import detection,
  "remote newer than local" guard, retry-on-409.
- **Invariant tests:** a backup attempt with no configuration performs no network
  request; the exported document never contains the token or repo path.
- Contract: a restored envelope round-trips through `sanitizeDoc` unchanged, using
  the frozen fixture.
- Smoke: Settings renders backup state; stubbed success and failure paths.

## 12. Risks

- **Setup friction** — creating a repo and a token is the least pleasant part. It is
  why Test connection exists, and why "does nothing useful until configured" is a
  feature rather than a gap.
- **Token on an unlocked phone** is readable. Mitigated by scope and expiry; revoking
  takes ten seconds.
- **Nothing here replaces the manual export.** Export stays as the zero-config escape
  hatch, and the backup feature's value is that it happens without remembering.

## 13. Decisions

| # | Decision | Outcome |
| --- | --- | --- |
| 1 | Backup target | **Private repo `exs-data`**, separate from the public app repo |
| 2 | Storage layout | **Single `data.json`**, overwritten; git history is the archive |
| 3 | Scope | **Manual only** (phase 1, built). Auto-backup stays specified in §7 for later |
| 4 | Encryption | **Not encrypting.** Trust the private repo plus a scoped, expiring token |

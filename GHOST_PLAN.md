# Ghost: binding decisions and security rules

Everything this plan set out to build has shipped (visual overhaul, GitHub Pages copy, Bungie sign-in). What still applies is here: the decisions and the **Security** section, a release blocker for every change. The build steps (tracks V1–V5 and A1–A8, which some code comments name) were removed on 2026-12-29; they are in this file's git history (`git show ba4785b:GHOST_PLAN.md`). `HANDOFF.md` has the current state.

Written 2026-11-15 on claude.ai with the user. Design source: the doc "Ghost (formerly Vault Sorter): Visual Overhaul Themes & Rated Design Ideas" (https://claude.ai/artifact/TeWLXp3gdSdxVjfGBYhjLR). Read `CLAUDE.md` and `HANDOFF.md` first. This plan **replaces** the HANDOFF decision "There's no Bungie API OAuth app": the user has now chosen to add one, for the hosted copy only.

## Decisions (made by the user, don't relitigate)
- **Name:** the app is now **Ghost**. Rename the visible strings only: `<title>`, header brand, manifest `name`/`short_name`, Help text. **Do not** rename the `vs:` localStorage keys or the db paths. Existing data must keep loading.
- **Two builds from one source:**
  - **Artifact build:** the claude.ai copy stays for the user, working as it does today (CSV in, CSV out, db persistence, sprite sheet). It has no Bungie API code, because the artifact's CSP blocks bungie.net.
  - **Hosted build:** on **GitHub Pages** for the user and a few friends. It adds "Sign in with Bungie", loads inventory from the API, and keeps the DIM CSV drop for tags/notes.
- **Look:** **Tower Terminal** is the base (editorial and infographic style). **Elemental Glow** is used on item cards. **Sigil Minimal** is used for navigation, empty states and loading.
- **Accent:** **Tower amber** when no element applies.
- **Themes:** dark only. The optional light mode, Bone & Sepia, was retired on 2026-11-15 at the user's request.
- **Gilded Deco:** only on *selected* exotics, and the user hasn't picked them yet, so build it behind a list (`GILT_EXOTICS = []`, keyed by item hash) and ask. Exotics with a strong design of their own get a treatment based on that design instead. Don't invent per-exotic designs; ask the user which ones.
- **Motion:** copy the bray.tech motion measured on its Character, Dresstiny browse and Maps pages (measured values: track V4 in the git history).
- **Non-commercial, always:** no ads, donations, fees or paid tiers. Add an **About** screen with Bungie's required notice and a line saying "Ghost is not affiliated with or endorsed by Bungie."
- **Art:** the user reports that **every artist whose work is in `UI Inspo/` has given permission** for it to be used. All of them, plus Bungie, are credited in the About screen.
  - The UI chrome is still original CSS/SVG. Inspo images may be used as imagery, for example loading-screen or view-header backgrounds.
  - Ask the user which images go where, and for each artist's credit exactly as they want it: name, handle and link. **Don't guess credits from filenames**; many files are named `download (N)`. `UI Inspo/_image-index.csv` maps numbers to files.
  - Convert the chosen images to WebP, size them for their slot, and lazy-load them.
  - Ask whether they ship in the claude.ai artifact build too, or only in the hosted build.
- **Security is top priority.** Follow the Security section below strictly. A step isn't done while any security check fails.
- **Never assume:** ask the user whenever something isn't covered here.

## Security (strict; it applies to every step)
Treat every rule here as a release blocker. If a rule conflicts with a feature, stop and ask the user. Never weaken a rule to make something work.

**Secrets and accounts**
- The Bungie API key and client_id are never committed, logged or pasted into issues or commits.
  - The key lives only in a GitHub Actions secret, injected at build time.
  - Locally it lives in a gitignored `config/local.json`.
- Turn on GitHub secret scanning and push protection for the repo. Add a `gitleaks` (or equivalent) check to CI and as a pre-commit hook.
- `.gitignore` must cover `private/`, `*.csv`, `config/local.json`, `.env*` and the user's real vault exports.
- Ask the user before creating repos, changing repo settings, adding secrets, registering apps, or publishing anything. The user enters credentials themselves; never handle their passwords.

**OAuth and tokens (hosted build)**
- **`state`:** 32+ random bytes from `crypto.getRandomValues`, stored in `sessionStorage`, single use, compared exactly on callback. Reject on mismatch and show a clear error.
- **Callback URL:** after the code exchange, remove `code` and `state` from the address bar with `history.replaceState`.
- **Token storage:** the access token lives in memory plus `sessionStorage` only, never in `localStorage`, IndexedDB, cookies or the service worker cache. Clear it on sign-out and on a 401.
- **Scopes:** ~~request read-only scopes only~~ **Changed with the user 2026-11-16:** the Bungie app ("Ghost Buddy") keeps move/equip permission for a future build/loadout feature. Until such a feature is approved, Ghost's code may only send the token exchange and read-only GETs: `Bungie.allowed()` in `src/bungie.js` enforces it, and `test/security.test.js` fails if any write endpoint (transfer, equip, lock, postmaster, socket insert, actions) appears in `bungie.js` or is allowed.
- **Triumphs, read only (2026-12-29, user):** the profile GET also asks for component 900 (records), only to tell whether an exotic's catalyst was found. No new endpoint or permission; only `[found, progress, goal]` per exotic weapon is kept.
- **Write actions approved 2026-11-17 (user):** weapon perk switches, armor mod swaps, equipping weapons/armor (equipping replaces what's in the slot; there is no unequip), and the vault moves needed for that. Exactly three endpoints, all needing only the move/equip scope the app already has (no AdvancedWriteActions): `InsertSocketPlugFree` (free, reversible plugs only, 0.5 s per user), `EquipItem` and `TransferItem` (0.1 s). Extended the same day (user): **Equip build** puts a whole build on a character with those same three endpoints: equip the subclass, plug its super / abilities / aspects / fragments (subclass plugs are free), equip the weapons and armor, and plug the build's armor mods. Since 2026-12-27 (user) it also equips the build's artifact and plugs its perks, with the same endpoints and body shapes. Rules:
  - `Bungie.allowed()` permits only those three exact POST paths besides the token exchange; `Bungie.writeBody()` permits only their exact body shapes (digit-string ids, `socketArrayType: 0`, `stackSize: 1`); anything else is refused before it leaves the browser.
  - Every write starts from a confirmation sheet listing each request (`runActions` in app.html); `BG.act` has exactly one call site, inside its Confirm handler. Requests go one at a time with Bungie's gap, are never retried, and stop at the first error with a plain message (e.g. "go to orbit").
  - Only for vaults loaded from Bungie while signed in; perk switches only between options the weapon already has in that perk socket; mods only for the socket's own slot. The character in orbit/social/offline rule is Bungie's.
  - Tests: `test/security.test.js` (exact allowlist, body shapes, `act()` gap/errors/no network on refusal, one call site), `test/bungie.e2e.js` (fake bungie.net: equip from vault = TransferItem then EquipItem, perk switch, mod swap, refused action stops, no CSP violations).
- **Key in the hosted page:** **Decided with the user 2026-11-16:** a public client needs the API key and client_id in the browser, so the hosted build carries them (injected from the Actions secrets at deploy, origin-locked by Bungie). They stay out of the repo, logs and the artifact build (`check-secrets --dir dist` in CI and deploy).
- **Logging:** never put tokens, codes or the API key in console output, error messages or toasts.
- **Throttling:** honor `ThrottleSeconds` and HTTP 429 with backoff, and never retry-storm.

**Untrusted data and XSS.** Everything from the Bungie API, DIM CSVs, light.gg, Clarity and the Compendium is untrusted input.
- Escape on output: keep and extend the existing `esc()`, and audit every `innerHTML` and template string.
- Clarity and Compendium HTML is rendered as markup. Sanitize it with a strict allowlist of the tags, classes and attributes they actually use; drop event handlers, `style` URLs, `javascript:` and `data:` URLs. Either inline a vetted sanitizer with a pinned version and hash, or write a tested allowlist.
- No `eval`, `new Function`, string `setTimeout`, or dynamic `<script>`.
- **CSV import:** cap file size and row count, and reject malformed input cleanly.
- **CSV export:** keep the formula-injection guard, prefixing `= + - @` values with `'`.

**Content Security Policy (hosted build)**
- Put a strict CSP in a `<meta http-equiv>` tag. GitHub Pages can't set headers.
- Required directives:
  - `default-src 'none'`
  - `script-src` with **sha256 hashes generated by `build.py`** (no `'unsafe-inline'`, no `'unsafe-eval'`)
  - `connect-src 'self' https://www.bungie.net`
  - `img-src 'self' data: https://www.bungie.net`
  - `style-src 'self'` plus hashes, or `'unsafe-inline'` only if the inline `style=""` variables make it unavoidable. Document why if so.
  - `font-src 'self' data:`
  - `manifest-src 'self'`
  - `worker-src 'self'`
  - `base-uri 'none'`
  - `form-action 'none'`
  - `object-src 'none'`
- Also add `<meta name="referrer" content="no-referrer">`.
- A meta CSP can't set `frame-ancestors`, so the page refuses to run sign-in when `window.top !== window.self`.
- Zero CSP violations in the console is a test requirement.

**Service worker.** Cache only same-origin static build files, with a versioned cache name. Never cache bungie.net API responses or anything with an `Authorization` header. Delete old caches on activate.

**Supply chain and CI**
- No runtime third-party scripts or CDNs; everything is inlined at build time.
- Commit the lockfile. Use `npm ci` in CI, and run `npm audit --audit-level=high` as a failing check. Turn on Dependabot.
- Pin GitHub Actions to full commit SHAs. Give each workflow minimum permissions (`contents: read`, plus `pages: write` and `id-token: write` only on the deploy job).
- Enforce HTTPS in the Pages settings, and protect `main` so changes go through a PR with checks passing.

**Privacy**
- No analytics, trackers or backend. Each friend's vault and tokens stay in their own browser.
- The About screen says what's stored locally and how to clear it, and offers a "Delete my data" button.

**Security gates (run before every commit that touches code, and before every deploy)**
1. `npm test` and `npm run e2e`, plus new security tests:
   - XSS payloads in item names, notes, perk text and CSV cells render as inert text
   - a mismatched OAuth `state` is rejected
   - no token reaches `localStorage` or the SW cache
   - the CSP produces no violations
   - export formula injection is blocked
2. The secret scan finds nothing, and `npm audit` shows no high or critical issues.
3. A full security review of the diff, using Claude Code's `/security-review` if available, or a manual checklist pass over this section. Fix every high or medium finding before moving on. Report low findings to the user.
4. Tell the user what was checked and the results before deploying.

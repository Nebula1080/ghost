# Handoff: Ghost

Updated 2026-12-23. `CLAUDE.md` describes how everything works; this file is only the current state, what is open and what is already decided. Earlier progress notes are in this file's git history.

## Status
- **Live:** https://nebula1080.github.io/ghost/ (GitHub Pages, from `main` of github.com/Nebula1080/ghost). A merged pull request deploys by itself in about 10 minutes.
- **The claude.ai artifact** (slug `f7efae1b-2831-4dd2-83dd-80c970fc780d`) is an older copy. Changes ship to the live site; republish the artifact only when the user asks.
- **Working:** vault panes and search, Ghost's own ratings, item panel, Compare, Clean up, Builds (picker ranking, job checklist, boss damage check, Finish this build, armor optimizer, premade builds, Send to DIM), Subclasses index, Fashion (3D outfits, saved looks, looks from a screenshot), Perk ratings, Bungie sign-in with equip and transfer, profiles, Send to another device.
- **Game data:** last refreshed 2026-12-22. A monthly check opens a GitHub issue when a source changes; refreshing is manual (`npm run defs`, `ratings`, `aegis`, `weapons`, `lineage`, `sources:save`; then `npm test` names every curated quote that no longer matches its source).

## How changes ship
Own worktree and branch → `npm run gates` → pull request → green checks → squash merge → check the live page. Never edit the shared main checkout. The user's DIM exports are private and never committed.

## Open ideas (not approved; ask first)
1. Data Lineage page (phase 2; owner-only, PC-only). Its data is built already.
2. Subclasses phase 2: chain explorer and pinning cards to Builds.
3. `GILT_EXOTICS`: which exotics get the gilt arch, chosen with the user.

## Not tested
- Fashion: screenshots other than one real 1080p one (other classes, armor without an ornament, HDR), and the 3D view on a physical phone.
- A physical iPhone, and a real Bungie sign-in in automated tests (they use a fake bungie.net).

## Decided (don't reopen without the user)
- DIM's CSV round trip is the only way tags and notes reach DIM (there is no DIM Sync API for outside apps). Export only changed rows: DIM clears tags and notes for rows given with empty values.
- light.gg is dropped; ratings are Ghost's own (CLAUDE.md → *Ratings*) and score the best possible roll.
- Dark themes only. One self-contained HTML file; the only exception is the Fashion tab's 3D page and data, loaded when the tab opens (user go-ahead 2026-12-23).
- The boss damage check shows on every build; there is no boss picker.
- Find armor searches only when its button is pressed.
- Premade builds: the creator's stat order decides; set bonuses stay unless they cost more than 70 stat points in total; armor that needs its masterwork is used and named.
- Premade artifacts: always the creator's artifact and perks, from the DIM link or the video; builds made earlier change only when the user presses *Use this artifact*.
- Creators are named only on premade builds and on About, each with a link to the video.

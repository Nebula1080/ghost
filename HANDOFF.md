# Handoff: Ghost

Updated 2026-12-30. `CLAUDE.md` describes how everything works; this file is only the current state, what is open and what is already decided. Earlier progress notes are in this file's git history.

## Status
- **Live:** https://nebula1080.github.io/ghost/ (GitHub Pages, from `main` of github.com/Nebula1080/ghost). A merged pull request deploys by itself in about 10 minutes.
- **The claude.ai artifact** (slug `f7efae1b-2831-4dd2-83dd-80c970fc780d`) is an older copy. Changes ship to the live site; republish the artifact only when the user asks.
- **Working:** vault panes and search, Ghost's own ratings, item panel, Compare, Clean up, Builds (picker ranking, job checklist, boss damage check, Finish this build, Generate a build, armor optimizer, premade builds, Send to DIM), Subclasses index, Perk ratings, Bungie sign-in with equip and transfer, profiles, Send to another device, and the owner's Data Lineage page (PC only).
- **Game data:** last refreshed 2026-12-22. A monthly check opens a GitHub issue when a source changes; refreshing is manual (`npm run defs`, `ratings`, `aegis`, `weapons`, `lineage`, `sources:save`; then `npm test` names every curated quote that no longer matches its source).

## How changes ship
Own worktree and branch → `npm run gates` → pull request → green checks → squash merge → check the live page. Never edit the shared main checkout. The user's DIM exports are private and never committed.

## Open ideas (not approved; ask first)
1. Subclasses phase 2 (the user said go on 2026-12-29; each part is its own pull request the user reviews before it goes live): pins, the draft, the Wanted list, the chain explorer and *Finish this build* putting the Wanted list first are all built.
2. `GILT_EXOTICS`: which exotics get the gilt arch, chosen with the user.

## Not tested
- A real Bungie sign-in in automated tests (they use a fake bungie.net). The user ran sign-in, search, equip from the vault and Equip build with its artifact by hand on a physical iPhone on 2026-12-28, and confirmed in-game loadouts bring the right artifact perks on 2026-12-29: all passed.

## Decided (don't reopen without the user)
- DIM's CSV round trip is the only way tags and notes reach DIM (there is no DIM Sync API for outside apps). Export only changed rows: DIM clears tags and notes for rows given with empty values.
- light.gg is dropped; ratings are Ghost's own (CLAUDE.md → *Ratings*) and score the best possible roll.
- Dark themes only. One self-contained HTML file.
- No Fashion tab. It was live for a day (#110–#112) and the user removed it (2026-12-23): many armor lighting effects were missing, 3D took long to load, and it could be slow on weaker computers.
- The boss damage check shows on every build; there is no boss picker.
- Find armor searches only when its button is pressed.
- Premade builds: the creator's stat order decides; set bonuses stay unless they cost more than 70 stat points in total; armor that needs its masterwork is used and named.
- Finish this build looks for gaps first (a real boss weapon, an exotic weapon) and favors pieces that serve what the build is built around; the sheet says what it read.
- A synergy counts only when every part of it is in the build; an artifact is fitted to the build, never the other way round. Volatile Marksman keeps counting with slow Void weapons, slightly lower.
- Nothing overrides a weapon's intrinsic champion breaker (user's in-game test, 2026-12-30): Radiant, Volatile Rounds and Unraveling Rounds don't count as a Barrier stun.
- Generate a build understands text with Ghost's own word list, no AI service (2026-12-30); the user's word meanings are in `docs/BUILDS.md`.
- An exotic weapon's rating counts only for builds that have what it was rated with (Leviathan's Breath: Moebius Quiver).
- Finish this build tries everything owned; junk and infuse items only when clearly better, with the tag named.
- Premade artifacts: always the creator's artifact and perks, from the DIM link or the video; builds made earlier change only when the user presses *Use this artifact*.
- Creators are named only on premade builds and on About, each with a link to the video.

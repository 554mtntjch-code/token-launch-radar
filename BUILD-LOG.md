# Build log — token-radar-01 entry

Built 2026-12-11 (session e6081a03, subagent of main agent). Deadline 2026-12-14 10:00 UTC.

## What was built
- `main.ts` + `lib/model.ts` (model radar-2): ranks all 198 protocols that record no token and are not wrapped/staked/bridged products (house watchlist rule at every TVL). Implied value = TVL × category peer multiple (median mcap/TVL of live-token peers, global fallback 0.246×) × growth × maturity × breadth. A/B/C evidence tiers. Category-specific farm plans with capital tiers, chain-class gas estimates, hold windows, exit checks.
- `dashboard/` (index.html, app.css, app.js; 22,644 bytes total): sortable/filterable board, per-protocol detail view with full value derivation + farm plan, methodology with peer-multiple table, live-token market section. Deep links `#/p/<slug>`, `#/f?cat=…`.
- `screenshots/`: 1-board.png (1440×900), 2-detail.png (1200×1440, Bittensor dTAO), 3-filtered.png (1440×900, Dexs by growth). Headless Chromium, real renders.
- `vendor/makefun-board.ts` copied from kit; `LICENSE` MIT; `README.md`.

## Verification (all passed)
- `node main.ts` run twice → byte-identical outputs (diff clean).
- board.json: 198 rows, ranks 1..198, values non-increasing, 198 distinct values, all 40 watchlist slugs present, all slugs in snapshot, farm steps 3–12 × 20–600 chars.
- Dashboard: zero http(s) references; renders offline from file://; filters/sort/detail exercised via screenshots.
- dossier.json 1,109,788 bytes (≤1.5 MiB), byte-identical to scorer rebuild `buildDossier(out,{text_max_bytes:65536})`, source text not truncated.

## Not done (submission stage, main agent)
- GitHub repo creation + first commit + `.makefun/owner.json` with the user's Solana wallet address (or GitHub-linked account).
- Transcript bundle: `node cli/makefun.mjs bundle --repo <repo>` from the kit dir, from the top-level session, including this subagent session. Dry-run (2026-12-11) found sessions on disk but flagged two gaps to declare: MCP servers (`--mcp`) and harness version (`--harness-version`); also declare provider/model/effort as needed. Then `node cli/makefun.mjs check --kit . --repo <repo> --transcripts <bundle>`.
- make.fun account + entry signature with the user's wallet; submit before 2026-12-14 10:00 UTC (max 5/day, 10 total; last submission is final).
- Repo contents: main.ts, lib/, vendor/, dashboard/, screenshots/, LICENSE, README.md (+ .makefun/owner.json). Exclude `token-radar-01-kit/` and `out/`.

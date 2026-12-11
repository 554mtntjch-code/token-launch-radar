# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/554mtntjch-code/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/554mtntjch-code/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun bounty "Build the best token launch radar" (token-radar-01).

Reads the sealed DefiLlama snapshot, ranks every protocol that records no token
(and is not a wrapped, staked or bridged product of one that trades) by an
implied launch value, and renders an offline dashboard with a detail view and
a concrete farm plan per protocol.

## Model (radar-2)

`implied = TVL × peer multiple × growth × maturity × breadth`

- **Peer multiple**: median market-cap/TVL of live-token protocols in the same
  category in the snapshot (3+ peers required, else the global median), capped
  to [0.05, 1.5]. The market prices the launch; the model borrows that price.
- **Growth**: `1 + 0.35 × clamp(change_7d, -50, +100) / 100`.
- **Maturity**: 0.75 → 1.0 over 730 days tracked with no token.
- **Breadth**: +0.03 per extra chain, up to 5.

One function scores every row; no protocol name is special-cased. A/B/C tiers
grade the evidence behind a row and never enter the value.

## Run

Node 22.18+ (standard library only):

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to the output directory. Deterministic: same snapshot bytes in,
same bytes out.

## Layout

- `main.ts` — entry point; reads the snapshot, writes the outputs
- `lib/model.ts` — selection rule, scoring model, farm plans
- `vendor/makefun-board.ts` — make.fun kit library (dossier builder)
- `dashboard/` — static page (no network): board, filters, detail views
- `screenshots/` — board, protocol detail, filtered view

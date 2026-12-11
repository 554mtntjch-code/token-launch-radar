// Token launch radar model (radar-2).
//
// Input: the sealed DefiLlama snapshot (758 protocols, a 40-slug watchlist).
// Output: a ranked board of every protocol that records no token and is not a
// wrapped, staked or bridged product of one that trades, plus the dashboard data.
//
// Who gets ranked (the house watchlist rule, applied at every TVL, not only at
// the $50M floor): mcap_usd, gecko_id and symbol all null; category not one of
// Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC,
// CEX; name carries no version marker and no whole word wrapped/staked/staking;
// name does not begin with an exchange's name. Protocols whose token already
// trades are never ranked: they are the market evidence the model prices from.
//
// Implied value, from the snapshot's own figures only:
//
//   peer_multiple  = median(mcap_usd / tvl_usd) of live-token protocols in the
//                    same category (needs 3+ peers, else the global median of
//                    all live-token protocols), capped to [0.05, 1.5]
//   growth_mult    = 1 + 0.35 * clamp(change_7d, -50, 100) / 100   (null -> 1)
//   maturity_mult  = 0.75 + 0.25 * min(age_days, 730) / 730        (unknown age -> 0.875)
//   breadth_mult   = 1 + 0.03 * min(chains - 1, 5)
//   implied        = round(tvl_usd * peer_multiple * growth_mult
//                          * maturity_mult * breadth_mult), at least 1
//
// The same function scores every row; no protocol name is special-cased. A
// confidence tier (A/B/C) is reported beside the value, never inside it.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-2';

export const MODEL = {
  growth_weight: 0.35,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.75,
  maturity_range: 0.25,
  maturity_days: 730,
  breadth_step: 0.03,
  breadth_max_extra: 5,
  multiple_min: 0.05,
  multiple_max: 1.5,
  peer_min: 3,
};

const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Whole days from listed_at to as_of; null when either date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Records no token at all in the snapshot. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A token already trades for this protocol (it has a market cap on record). */
export function isLive(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** Why a pre-token protocol is kept off the board, or null when it may rank. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return 'token already trades';
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) {
    return p.category === 'CEX' ? 'centralised exchange' : 'wrapped, staked or bridged product';
  }
  if (VERSIONED.test(p.name)) return 'versioned pool of another protocol';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped or staked product';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange product';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return exclusionReason(p) === null;
}

/** Median of a non-empty list. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface PeerTable {
  global_multiple: number;
  global_peers: number;
  by_category: Map<string, { multiple: number; peers: number }>;
}

/** Category mcap/TVL medians from the snapshot's live-token protocols. */
export function peerTable(snapshot: Snapshot): PeerTable {
  const all: number[] = [];
  const byCat = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (!isLive(p) || p.category === 'CEX') continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? '(none)';
    const list = byCat.get(key) ?? [];
    list.push(ratio);
    byCat.set(key, list);
  }
  const cap = (m: number): number => Math.min(MODEL.multiple_max, Math.max(MODEL.multiple_min, m));
  const by_category = new Map<string, { multiple: number; peers: number }>();
  for (const [key, list] of byCat) {
    if (list.length >= MODEL.peer_min) by_category.set(key, { multiple: round4(cap(median(list))), peers: list.length });
  }
  return { global_multiple: round4(cap(median(all))), global_peers: all.length, by_category };
}

export interface Score {
  implied: number;
  peer_multiple: number;
  peer_source: string;
  peer_count: number;
  growth_pct: number | null;
  growth_mult: number;
  maturity_mult: number;
  breadth_mult: number;
  age_days: number | null;
  tier: 'A' | 'B' | 'C';
}

/** Score one rankable protocol. Pure function of the snapshot record. */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, peers: PeerTable): Score {
  const cat = peers.by_category.get(p.category ?? '(none)');
  const peer_multiple = cat ? cat.multiple : peers.global_multiple;
  const peer_count = cat ? cat.peers : peers.global_peers;
  const peer_source = cat ? `category median, ${cat.peers} live peers` : `global median, ${peers.global_peers} live peers`;

  const growth_pct = p.change_7d === null ? null : Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, p.change_7d));
  const growth_mult = growth_pct === null ? 1 : 1 + (growth_pct / 100) * MODEL.growth_weight;

  const age = ageDays(asOf, p.listed_at);
  const maturity_mult =
    age === null
      ? MODEL.maturity_floor + MODEL.maturity_range / 2
      : MODEL.maturity_floor + (Math.min(age, MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;

  const breadth_mult = 1 + MODEL.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_extra);

  const implied = Math.max(1, Math.round(p.tvl_usd * peer_multiple * growth_mult * maturity_mult * breadth_mult));

  // Tier: how much evidence stands behind the row (size, track record, peer depth).
  let points = 0;
  if (p.tvl_usd >= 50_000_000) points += 2;
  else if (p.tvl_usd >= 15_000_000) points += 1;
  if (age !== null && age >= 365) points += 1;
  if (cat) points += 1;
  if (p.change_7d !== null) points += 1;
  const tier = points >= 4 ? 'A' : points >= 2 ? 'B' : 'C';

  return {
    implied,
    peer_multiple,
    peer_source,
    peer_count,
    growth_pct: growth_pct === null ? null : round4(growth_pct),
    growth_mult: round4(growth_mult),
    maturity_mult: round4(maturity_mult),
    breadth_mult: round4(breadth_mult),
    age_days: age,
    tier,
  };
}

// ---------- farm plans ----------

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** Capital for one qualifying position, scaled to the protocol's TVL. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 200_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  if (tvl >= 15_000_000) return 50;
  return 25;
}

/** Rough per-transaction gas by chain class, stated as an estimate. */
function gasNote(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 'Ethereum mainnet gas, roughly $3-$15 a transaction';
  if (c === 'solana' || c === 'sui' || c === 'aptos' || c === 'near' || c === 'ton') return 'well under $0.50 a transaction on this chain';
  if (c === 'bitcoin') return 'Bitcoin network fees, roughly $1-$5 a transaction';
  return 'L2 gas, roughly $0.05-$1 a transaction';
}

/** The core qualifying action, worded for the protocol's category. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend')) return `Supply $${capital} of USDC on ${n} (${chain}), then borrow about $20 against it and repay after a week so both sides of the market see activity.`;
  if (c.includes('cdp') || c.includes('stablecoin')) return `Mint about $${capital} of ${n}'s stable asset on ${chain} against collateral, keep the vault healthy, and hold the minted asset instead of selling it.`;
  if (c.includes('dex')) return `Add $${capital} to ${n}'s deepest stablecoin pool on ${chain} (USDC/USDT or the chain's main pair) and leave the LP position open.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options')) return `Deposit $${capital} of USDC margin on ${n} (${chain}), open one small hedged trade (long and short legs near-equal), and close it after a few days.`;
  if (c.includes('basis')) return `Deposit $${capital} into ${n}'s basis vault on ${chain} and keep the vault shares; do not withdraw between weekly reward snapshots.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield aggregator')) return `Deposit $${capital} of USDC into a ${n} vault on ${chain} and hold the vault shares; note the vault name in your farm log.`;
  if (c.includes('yield')) return `Put $${capital} into ${n}'s main yield position on ${chain} and keep it there; claim any yield to the same wallet rather than a new one.`;
  if (c.includes('rwa')) return `Buy or mint $${capital} of ${n}'s tokenised asset on ${chain} and hold it in the farming wallet; keep the purchase receipt.`;
  if (c.includes('restak') || c.includes('staking pool')) return `Stake $${capital} worth of the staking asset through ${n} on ${chain} and keep the receipt token in the same wallet.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${n} (${chain}) and place one small position in a liquid market; settle it rather than cashing out early.`;
  if (c.includes('insurance')) return `Buy about $${capital} of cover on ${n} (${chain}) for a position you actually hold, and let the policy run its full term.`;
  if (c.includes('chain')) return `Bridge $${capital} onto ${chain} and make one real transaction a week there (a swap or a contract call), not just a transfer to yourself.`;
  if (c.includes('privacy')) return `Deposit $${capital} into ${n}'s pool on ${chain}, wait at least a day, and withdraw to the same wallet so the deposit and withdrawal both count.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} through its main product and keep the position open.`;
}

/** The weekly repeat action, worded for the category. */
function weeklyAction(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend')) return 'Once a week, top up or partially repay so the account shows fresh activity in every weekly snapshot.';
  if (c.includes('dex')) return 'Once a week, make one small swap through the same pool and leave the LP position untouched.';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('basis')) return 'Once a week, open and close one small trade so volume accrues without directional risk.';
  if (c.includes('prediction')) return 'Once a week, settle one small market position rather than leaving the account idle.';
  return 'Once a week, make one small qualifying action (a top-up, a claim, or a vote) from the same wallet.';
}

/** Hold length by track record: younger protocols need a longer qualifying window. */
function holdDays(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** A concrete farm plan derived from the protocol's own record. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDays(age);
  const gas = gasNote(chain);
  const steps: FarmStep[] = [
    {
      text: `Use one dedicated wallet for ${p.name} only, funded with the $${capital} position plus a gas buffer, and keep its seed phrase offline. One wallet per protocol keeps each farm's history clean and auditable.`,
      cost: `a first funding transaction, ${gas}`,
      time: '10 minutes',
    },
    {
      text: coreAction(p, capital, chain),
      cost: `$${capital} of capital plus gas (${gas})`,
      time: '15-20 minutes to set up',
    },
  ];
  if (p.chains.length > 1) {
    steps.push({
      text: `${p.name} also runs on ${p.chains.slice(1, 4).join(', ')}: repeat a smaller $25 position on ${p.chains[1]} so the farm is not tied to one chain's snapshot.`,
      cost: '$25 of capital plus one bridge or funding transaction',
      time: '15 minutes',
    });
  }
  steps.push(
    {
      text: weeklyAction(p),
      cost: `one transaction a week, ${gas}`,
      time: '5 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, spanning several weekly snapshots, and do not withdraw and re-deposit the same funds to fake volume.`,
      cost: `the $${capital} stays deployed; no extra fees`,
      time: `${hold} days`,
    },
    {
      text: `Check the position weekly: if ${p.name}'s TVL falls more than 30% in a week or the protocol announces a wind-down, unwind and stop farming it.`,
      cost: 'nothing to check; one exit transaction if you leave',
      time: '5 minutes a week',
    },
    {
      text: `When a points, rewards or claim page appears, reach it only from ${p.name}'s own site or app, and never pay a fee or sign a blind approval to claim.`,
      cost: 'no fee to check; a real claim costs only gas',
      time: '10 minutes',
    },
    {
      text: 'Log the wallet address, dates, amounts and transaction hashes in a farm log, so the position can be repeated, proven, or unwound without guesswork.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps;
}

/** One board.json farm step string: action, cost and time, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and re-check weekly.`;
  return s;
}

// ---------- board ----------

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  tier: 'A' | 'B' | 'C';
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_source: string;
    peer_count: number;
    growth_pct: number | null;
    growth_mult: number;
    maturity_mult: number;
    breadth_mult: number;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  tier: 'A' | 'B' | 'C';
  implied_value_usd: number;
  peer_multiple: number;
  peer_source: string;
  growth_mult: number;
  maturity_mult: number;
  breadth_mult: number;
  farm: FarmStep[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: typeof MODEL;
  global_multiple: number;
  global_peers: number;
  category_multiples: { category: string; multiple: number; peers: number }[];
  counts: {
    protocols: number;
    watchlist: number;
    board: number;
    live: number;
    excluded_products: number;
    cex: number;
  };
  rows: RadarRow[];
  live: LiveRow[];
}

/** Build the ranked board and the dashboard dataset from one snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const peers = peerTable(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const rankable = snapshot.protocols.filter(isRankable);

  const scored = rankable.map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, peers) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const board: BoardRow[] = scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: s.age_days,
    on_watchlist: watchlist.has(p.slug),
    tier: s.tier,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: s.peer_multiple,
      peer_source: s.peer_source,
      peer_count: s.peer_count,
      growth_pct: s.growth_pct,
      growth_mult: s.growth_mult,
      maturity_mult: s.maturity_mult,
      breadth_mult: s.breadth_mult,
    },
    farm_steps: farmSteps(p, s.age_days).map(stepText),
  }));

  const rows: RadarRow[] = scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: s.age_days,
    on_watchlist: watchlist.has(p.slug),
    tier: s.tier,
    implied_value_usd: s.implied,
    peer_multiple: s.peer_multiple,
    peer_source: s.peer_source,
    growth_mult: s.growth_mult,
    maturity_mult: s.maturity_mult,
    breadth_mult: s.breadth_mult,
    farm: farmSteps(p, s.age_days),
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => isLive(p) && p.category !== 'CEX')
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, 30)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
      change_7d: p.change_7d,
    }));

  const category_multiples = [...peers.by_category.entries()]
    .map(([category, v]) => ({ category, multiple: v.multiple, peers: v.peers }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: MODEL,
    global_multiple: peers.global_multiple,
    global_peers: peers.global_peers,
    category_multiples,
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      live: snapshot.protocols.filter((p) => !isPreToken(p)).length,
      excluded_products: snapshot.protocols.filter((p) => {
        const r = exclusionReason(p);
        return r !== null && r !== 'token already trades' && r !== 'centralised exchange';
      }).length,
      cex: snapshot.protocols.filter((p) => p.category === 'CEX').length,
    },
    rows,
    live,
  };
  return { board, radar };
}

/** Why a board would fail the gate, or null. Mirrors the gate's board rows. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `board names unknown slug ${r.slug}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: not a ranking';
  }
  return null;
}

/** Parse and validate the snapshot file's text. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** The dashboard dataset as one script: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

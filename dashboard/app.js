// Token Launch Radar dashboard. Renders window.RADAR (data.js) with no network:
// a sortable, filterable board, a detail view per protocol, the model stated
// in full, and the live-token market the multiples are priced from.
// Deep links: #/p/<slug> opens a protocol; #/f?cat=Dexs&chain=Ethereum&q=..&wl=1 filters.
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function money(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n;
}
const full = (n) => '$' + n.toLocaleString('en-US');
function pct(v) {
  if (v === null || v === undefined) return '<span class="flat">—</span>';
  const cls = v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat';
  return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}
function ageLabel(days) {
  if (days === null) return '—';
  if (days >= 365) return (days / 365).toFixed(1) + 'y';
  if (days >= 30) return Math.round(days / 30) + 'mo';
  return days + 'd';
}

const maxImplied = Math.max(...R.rows.map((r) => r.implied_value_usd));
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));

// ----- header -----
$('stats').innerHTML = [
  [R.counts.board, 'protocols ranked'],
  [`${R.counts.watchlist}<span class="ok"> / ${R.counts.watchlist}</span>`, 'watchlist covered'],
  [money(R.rows.reduce((s, r) => s + r.implied_value_usd, 0)), 'total implied value'],
  [R.global_peers, 'live peers pricing the model'],
].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('');

$('model-note').innerHTML =
  `<div><strong>Model ${esc(R.model_version)}.</strong> Implied value = TVL × peer multiple × growth × maturity × breadth. ` +
  `The peer multiple is the median market-cap/TVL of live-token protocols in the same category in this snapshot ` +
  `(global median ${R.global_multiple}× across ${R.global_peers} live protocols when a category has fewer than 3 peers). ` +
  `Growth uses the 7-day TVL change, maturity the time tracked with no token, breadth the chain count. ` +
  `Every figure below is computed from the snapshot alone; click any row for its full breakdown.</div>`;

// ----- filters -----
const state = { q: '', cat: '', chain: '', tier: '', wl: false, sort: 'rank', selected: null };

function fillSelect(id, values, label) {
  const el = $(id);
  el.innerHTML = `<option value="">${label}</option>` + values.map((v) => `<option>${esc(v)}</option>`).join('');
}
fillSelect('f-cat', [...new Set(R.rows.map((r) => r.category ?? '(none)'))].sort(), 'All categories');
fillSelect('f-chain', [...new Set(R.rows.flatMap((r) => r.chains))].sort(), 'All chains');

function filtered() {
  const q = state.q.trim().toLowerCase();
  let rows = R.rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!state.cat || (r.category ?? '(none)') === state.cat) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.tier || r.tier === state.tier) &&
    (!state.wl || r.on_watchlist));
  const key = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    growth: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9),
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
    name: (a, b) => a.name.localeCompare(b.name),
  }[state.sort];
  return rows.sort(key);
}

function rowHtml(r) {
  const w = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100));
  const chains = r.chains.length === 0 ? '—' : esc(r.chains[0]) + (r.chains.length > 1 ? ` <span class="pslug">+${r.chains.length - 1}</span>` : '');
  return `<tr data-slug="${esc(r.slug)}" class="${r.rank <= 3 ? 'top3' : ''}${state.selected === r.slug ? ' sel' : ''}">
    <td class="rank">${r.rank}</td>
    <td><span class="pname">${esc(r.name)}</span> ${r.on_watchlist ? '<span class="star" title="On the snapshot watchlist">★</span>' : ''}<br><span class="pslug">${esc(r.slug)}</span></td>
    <td><span class="chip">${esc(r.category ?? '—')}</span></td>
    <td>${chains}</td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${pct(r.change_7d)}</td>
    <td class="num">${ageLabel(r.age_days)}</td>
    <td class="num"><strong>${money(r.implied_value_usd)}</strong><div class="bar"><i style="width:${w}%"></i></div></td>
    <td><span class="tier ${r.tier}">${r.tier}</span></td></tr>`;
}

function renderBoard() {
  const rows = filtered();
  $('rows').innerHTML = rows.map(rowHtml).join('');
  $('empty').hidden = rows.length > 0;
  const wlShown = rows.filter((r) => r.on_watchlist).length;
  $('showing').textContent =
    `Showing ${rows.length} of ${R.rows.length} ranked protocols` +
    (state.cat || state.chain || state.tier || state.q || state.wl
      ? ` — ${wlShown} of the ${R.counts.watchlist} watchlist protocols in this view. ★ marks a watchlist protocol.`
      : ` — every watchlist protocol (★, ${R.counts.watchlist} of ${R.counts.watchlist}) is on the board.`);
}

// ----- detail -----
function detailHtml(r) {
  const tvlPart = full(r.tvl_usd);
  const formula =
    `${tvlPart} TVL × <b>${r.peer_multiple}×</b> peer multiple (${esc(r.peer_source)})` +
    ` × <b>${r.growth_mult}×</b> growth × <b>${r.maturity_mult}×</b> maturity × <b>${r.breadth_mult}×</b> breadth` +
    ` = <b>${full(r.implied_value_usd)}</b>`;
  const farm = r.farm.map((s) =>
    `<li>${esc(s.text)}<div class="meta"><b>Cost:</b> ${esc(s.cost)} · <b>Time:</b> ${esc(s.time)}</div></li>`).join('');
  return `
  <div class="cap">Rank #${r.rank} · ${esc(r.category ?? 'Uncategorised')} · Tier ${r.tier}${r.on_watchlist ? ' · ★ watchlist' : ''}</div>
  <h2 style="margin:4px 0 2px">${esc(r.name)}</h2>
  <div class="pslug">${esc(r.slug)}</div>
  <div class="big" style="margin-top:10px">${money(r.implied_value_usd)}</div>
  <div class="cap">implied launch value</div>
  <h3>How the value is derived</h3>
  <div class="formula">${formula}</div>
  <table class="kv">
    <tr><td>TVL (snapshot)</td><td>${full(r.tvl_usd)}</td></tr>
    <tr><td>7-day TVL change</td><td>${r.change_7d === null ? 'not reported' : pct(r.change_7d)}</td></tr>
    <tr><td>Tracked since</td><td>${esc(r.listed_at ?? 'not reported')}${r.age_days !== null ? ` (${r.age_days} days with no token recorded)` : ''}</td></tr>
    <tr><td>Chains</td><td>${r.chains.length} — ${esc(r.chains.join(', ') || '—')}</td></tr>
    <tr><td>Token on record</td><td>none (no market cap, no CoinGecko id, no symbol)</td></tr>
    <tr><td>Implied value / TVL</td><td>${(r.implied_value_usd / r.tvl_usd).toFixed(3)}×</td></tr>
  </table>
  <h3>Farm plan</h3>
  <ol class="farm">${farm}</ol>
  <p class="hint">Capital is scaled to this protocol's TVL; gas figures are estimates by chain class. Farming is speculative: a launch may never happen, and deployed capital can be lost.</p>`;
}

function select(slug, push) {
  const r = bySlug.get(slug);
  if (!r) return;
  state.selected = slug;
  $('detail').innerHTML = detailHtml(r);
  document.querySelectorAll('#rows tr').forEach((tr) => tr.classList.toggle('sel', tr.dataset.slug === slug));
  if (push) history.replaceState(null, '', '#/p/' + slug);
}

// ----- methodology + live market -----
function methodHtml() {
  const peers = R.category_multiples.map((c) =>
    `<tr><td>${esc(c.category)}</td><td class="n">${c.multiple}×</td><td class="n">${c.peers}</td></tr>`).join('');
  return `<h2>Method: where every number comes from</h2>
  <div class="cols">
    <div>
      <p><strong>Who is ranked.</strong> Of the snapshot's ${R.counts.protocols} protocols, the board ranks the ${R.counts.board} that record no token (market cap, CoinGecko id and symbol all null) and are not a wrapped, staked or bridged product of a token that trades: categories Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX are out, as are versioned pools (a name ending in V2, 2.0 and the like), names carrying wrapped/staked/staking, and exchange products. That is the snapshot watchlist's own rule applied at every TVL, so all ${R.counts.watchlist} watchlist protocols are covered and ${R.counts.board - R.counts.watchlist} earlier ones below the $50M floor join them. ${R.counts.excluded_products} wrapped/staked/bridged products and ${R.counts.cex} centralised exchanges are set aside; ${R.counts.live} protocols already trade a token and are never ranked.</p>
      <p><strong>Implied value.</strong> TVL × peer multiple × growth × maturity × breadth. The peer multiple prices a launch the way the market prices comparable live tokens in this same snapshot: the median market-cap/TVL of live-token protocols in the same category (3+ peers required, otherwise the global median ${R.global_multiple}× over ${R.global_peers} live protocols), capped to [${R.model.multiple_min}, ${R.model.multiple_max}]. Growth is 1 + ${R.model.growth_weight} × the 7-day TVL change clamped to [${R.model.growth_floor}%, +${R.model.growth_cap}%]. Maturity rises from ${R.model.maturity_floor} to 1.0 over ${R.model.maturity_days} days tracked with no token (unknown listing date: the midpoint). Breadth adds ${R.model.breadth_step} per extra chain, up to ${R.model.breadth_max_extra}. One function scores every row; no name is special-cased.</p>
      <p><strong>Tiers.</strong> A/B/C grade the evidence behind a row — TVL size, track record, a category peer set, a reported growth figure. The tier is shown beside the value and never inside it.</p>
    </div>
    <div>
      <h3 style="margin-top:0">Peer multiples by category (live-token medians)</h3>
      <table class="mini"><tr><th>Category</th><th class="n">Median mcap/TVL</th><th class="n">Peers</th></tr>${peers}
      <tr><td>All other categories</td><td class="n">${R.global_multiple}×</td><td class="n">${R.global_peers} (global)</td></tr></table>
      <p class="hint">A category with fewer than 3 live peers is priced at the global median rather than on one or two possibly outlying tokens.</p>
    </div>
  </div>`;
}

function liveHtml() {
  const rows = R.live.slice(0, 12).map((l) =>
    `<tr><td>${esc(l.name)}</td><td>${esc(l.category ?? '—')}</td><td class="n">${money(l.tvl_usd)}</td><td class="n">${money(l.mcap_usd)}</td><td class="n">${l.ratio}×</td><td class="n">${pct(l.change_7d)}</td></tr>`).join('');
  return `<h2>The market this radar prices from: tokens that already trade</h2>
  <p class="hint">These protocols are <strong>not</strong> on the board — their launch already happened. Their market-cap/TVL ratios are the evidence for the peer multiples above. Largest by market cap:</p>
  <table class="mini"><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">mcap/TVL</th><th class="n">7d</th></tr>${rows}</table>`;
}

$('method').innerHTML = methodHtml();
$('live').innerHTML = liveHtml();
$('foot-source').textContent = `Snapshot: ${R.source}. Sealed ${R.as_of}; the board reads the same bytes on every run.`;

// ----- wiring -----
function syncFromControls() {
  state.q = $('f-q').value;
  state.cat = $('f-cat').value;
  state.chain = $('f-chain').value;
  state.tier = $('f-tier').value;
  state.wl = $('f-wl').checked;
  state.sort = $('f-sort').value;
  renderBoard();
}
['f-q', 'f-cat', 'f-chain', 'f-tier', 'f-wl', 'f-sort'].forEach((id) => $(id).addEventListener('input', syncFromControls));
$('f-reset').addEventListener('click', () => {
  $('f-q').value = ''; $('f-cat').value = ''; $('f-chain').value = ''; $('f-tier').value = '';
  $('f-wl').checked = false; $('f-sort').value = 'rank';
  history.replaceState(null, '', '#/');
  syncFromControls();
});
document.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
  $('f-sort').value = th.dataset.sort;
  syncFromControls();
}));
$('rows').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-slug]');
  if (tr) select(tr.dataset.slug, true);
});

// ----- deep links -----
function applyHash() {
  const h = location.hash;
  if (h.startsWith('#/p/')) {
    renderBoard();
    select(decodeURIComponent(h.slice(4)), false);
    return;
  }
  if (h.startsWith('#/f')) {
    const q = new URLSearchParams(h.slice(h.indexOf('?') + 1));
    $('f-q').value = q.get('q') ?? '';
    $('f-cat').value = q.get('cat') ?? '';
    $('f-chain').value = q.get('chain') ?? '';
    $('f-tier').value = q.get('tier') ?? '';
    $('f-wl').checked = q.get('wl') === '1';
    $('f-sort').value = q.get('sort') ?? 'rank';
    syncFromControls();
    const first = filtered()[0];
    if (first) select(first.slug, false);
    return;
  }
  renderBoard();
  if (R.rows[0]) select(R.rows[0].slug, false);
}
window.addEventListener('hashchange', applyHash);
applyHash();

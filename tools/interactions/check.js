// Validates curated interactions (data/interactions): glossary terms, piece records, conditions and quotes.
//   node tools/interactions/check.js                 all files
//   node tools/interactions/check.js subclass-void   one group (pieces/subclass-void.json)
// Exported for test/interactions.test.js.
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '../../data/interactions');
const VERBS = new Set(['creates', 'applies', 'grants', 'uses', 'modifies', 'consumes', 'counts']);
const KINDS = new Set(['debuff', 'buff', 'object', 'energy', 'resource', 'ability', 'damage', 'state']);
const SLOTS = new Set(['super', 'classAbility', 'movement', 'melee', 'grenade']);
const ELS = new Set(['solar', 'arc', 'void', 'stasis', 'strand', 'kinetic', 'prismatic', '']);
const SRCS = new Set(['bungie', 'clarity', 'clarityEnhanced', 'compendium']);
const DR_VS = new Set(['all', 'combatants', 'players', 'melee', 'ranged', 'explosive', 'sniper', 'precision', 'solar', 'arc', 'void', 'stasis', 'strand', 'kinetic', 'elemental', 'blocked', 'subclass']);
const flat = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));

function load() {
  const src = {}; const groups = [];
  for (const f of fs.readdirSync(path.join(DIR, 'src')).filter(f => f.endsWith('.json') && f !== 'glossary-sources.json')) {
    const g = f.replace(/\.json$/, ''); groups.push(g);
    for (const r of readJson(path.join(DIR, 'src', f))) src[r.id] = { ...r, group: g };
  }
  const gsrc = readJson(path.join(DIR, 'src/glossary-sources.json'));
  const terms = {}; const termFiles = [path.join(DIR, 'glossary.json')];
  const gdir = path.join(DIR, 'glossary'); if (fs.existsSync(gdir)) for (const f of fs.readdirSync(gdir).filter(f => f.endsWith('.json'))) termFiles.push(path.join(gdir, f));
  const dupTerms = [];
  for (const f of termFiles) if (fs.existsSync(f)) for (const [id, t] of Object.entries(readJson(f).terms || {})) { if (terms[id]) dupTerms.push(id + ' (' + path.basename(f) + ')'); else terms[id] = { ...t, file: path.basename(f) }; }
  // every piece name a condition may name (subclass pieces, any class)
  const pieceNames = new Set(Object.values(src).filter(r => r.id.startsWith('sub:')).map(r => r.n));
  const itemNames = new Set(Object.values(src).filter(r => /^(xw|xa):/.test(r.id)).map(r => r.n));
  return { src, gsrc, terms, groups, pieceNames, itemNames, dupTerms };
}
// all text of one source of a piece (perk sources included for exotics)
function sourceText(rec, s, perk) {
  const parts = [];
  if (!perk) parts.push(rec.src?.[s]);
  for (const p of rec.perks || []) if (!perk || p.n === perk) parts.push(p.src?.[s]);
  return flat(parts.filter(Boolean).join(' \n '));
}
function check(only) {
  const L = load(); const errors = []; const warnings = L.dupTerms.map(d => 'duplicate term id ' + d);
  const err = (where, m) => errors.push(`${where}: ${m}`);
  const tabOf = s => s === 'ingame' ? L.gsrc.ingame : String(s || '').startsWith('compendium:') ? L.gsrc[s.slice(11)] : null;
  for (const [id, t] of Object.entries(L.terms)) {
    const w = `term ${id}`;
    if (!/^[a-z0-9]+$/.test(id)) err(w, 'id must be lowercase letters/digits');
    if (!t.l) err(w, 'missing l (label)');
    if (!KINDS.has(t.kind)) err(w, 'bad kind ' + t.kind);
    if (t.el != null && !ELS.has(t.el)) err(w, 'bad el ' + t.el);
    if (!t.def) err(w, 'missing def');
    for (const k of t.also || []) if (!KINDS.has(k)) err(w, 'also names unknown kind ' + k);
    if (t.nat != null && t.nat !== true && !['solar', 'arc', 'void', 'stasis', 'strand', 'prism'].includes(t.nat)) err(w, 'nat must be true or a subclass element');
    // pick: what picking the pickup up gives (Firesprite → grenade energy); terms that must exist, and an object
    for (const g of t.pick || []) { if (!L.terms[g]) err(w, 'pick names unknown term ' + g); if (t.kind !== 'object') err(w, 'pick only on object terms'); }
    // then: the debuff a weapon buff makes weapons of its element apply (Unraveling Rounds → Unravel)
    if (t.then && (L.terms[t.then]?.kind !== 'debuff' || t.kind !== 'buff' || !t.el)) err(w, 'then must name a debuff, on a buff with an element');
    for (const g of t.isa || []) if (!L.terms[g] && !String(g).match(/^[a-z0-9]+$/)) err(w, 'isa names unknown term ' + g);
    if (t.dr) { const d = t.dr; const tab = String(d.src || '').startsWith('compendium:') ? L.gsrc[d.src.slice(11)] : null;
      if (!(typeof d.amt === 'number' && d.amt > 0 && d.amt < 100)) err(w, 'dr.amt must be a percent');
      if (!tab || !flat(tab).includes(flat(d.q)) || !String(d.q).includes(String(d.amt))) err(w, 'dr.q must be a Compendium quote (dr.src compendium:<tab>) containing dr.amt'); }
    // leads: what a buff or debuff turns into (Sever → Tangle on kill); a quote, known terms, only abil/subclass conditions
    for (const l of t.leads || []) { const tab = tabOf(l.src); if (!L.terms[l.t] || !l.on) err(w, 'leads needs a known t and an on');
      if (!tab || !l.q || !flat(tab).includes(flat(l.q))) err(w, 'leads.q must be a quote from its src: ' + l.t);
      for (const c of l.if || []) if (!['solar', 'arc', 'void', 'stasis', 'strand'].includes(c.abil || c.subclass)) err(w, 'leads.if takes abil or subclass'); }
    // brk: the champion this debuff stuns (1 Barrier, 2 Overload, 3 Unstoppable), with the Compendium's line
    if (t.brk) { const d = t.brk; const tab = tabOf(d.src);
      if (![1, 2, 3].includes(d.b)) err(w, 'brk.b must be 1, 2 or 3');
      // every weapon has an intrinsic breaker that nothing overrides, so Radiant and the like can't add one
      if (t.kind === 'buff') err(w, 'a buff cannot have brk: it cannot change a weapon\'s intrinsic breaker');
      if (!tab || !flat(tab).includes(flat(d.q))) err(w, 'brk.q must be a quote from brk.src (compendium:<tab> or ingame)'); }
    if (!t.q || !t.src) err(w, 'missing q/src');
    else {
      const hay = String(t.src).startsWith('compendium:') ? flat(L.gsrc[t.src.slice(11)]) : L.src[t.src] ? flat(Object.values(L.src[t.src].src || {}).join(' ') + ' ' + (L.src[t.src].perks || []).map(p => Object.values(p.src || {}).join(' ')).join(' ')) : null;
      if (hay == null) err(w, 'unknown src ' + t.src); else if (!hay.includes(flat(t.q))) err(w, 'quote not found in ' + t.src + ': "' + String(t.q).slice(0, 80) + '"');
    }
  }
  // breakers.json: pieces whose own text says they stun a champion type
  const bkf = path.join(DIR, 'breakers.json');
  if (fs.existsSync(bkf)) for (const r of readJson(bkf)) { const w = 'breakers ' + r.id; const rec = L.src[r.id];
    if (!rec) { err(w, 'unknown piece'); continue; }
    if (![1, 2, 3].includes(r.b)) err(w, 'b must be 1, 2 or 3');
    const hay = flat(['bungie', 'clarity', 'compendium'].map(s => sourceText(rec, s)).join(' '));
    if (!r.q || !hay.includes(flat(r.q))) err(w, 'quote not found: "' + String(r.q).slice(0, 80) + '"');
    if (!r.on) err(w, 'missing on');
    const nk = Object.keys(r.need || {}); if (nk.some(k => !['grenadeEl', 'term', 'wtype', 'frame', 'wel', 'piece'].includes(k))) err(w, 'unknown need key');
    if (r.need?.term && !L.terms[r.need.term]) err(w, 'need.term unknown'); }
  // philosophy.json: build purposes, strengths and mod copy rules (names must exist, copy rules must quote the packet)
  const phf = path.join(DIR, 'philosophy.json');
  if (fs.existsSync(phf)) { const ph = readJson(phf); const ids = new Set(ph.purposes.map(p => p.id));
    const num = v => typeof v === 'number' && v >= -10 && v <= 10;
    const vals = (w, o) => { for (const [k, v] of Object.entries(o || {})) { if (k !== '' && !ids.has(k)) err(w, 'unknown purpose ' + k); if (!num(v)) err(w, 'value out of range for ' + (k || 'general')); } };
    if (!/^\d{4}-\d\d-\d\d$/.test(ph.reviewed || '')) err('philosophy', 'reviewed must be a date');
    for (const p of ph.purposes) if (!/^[a-z]{2,8}$/.test(p.id) || !p.l || !p.d) err('philosophy purpose ' + p.id, 'needs id, l and d');
    for (const [k, j] of Object.entries(ph.jobs)) { for (const t of j.t) if (!L.terms[t]) err('philosophy job ' + k, 'unknown term ' + t); vals('philosophy job ' + k, j.v); }
    for (const k of Object.keys(ph.tags)) if (!ids.has(k) || !ph.off[k] || !ph.use[k]) err('philosophy tags ' + k, 'unknown purpose, or missing off / use');
    for (const w of ph.weapons) vals('philosophy weapon ' + w.ty, w.v);
    for (const t of ph.always) if (!L.terms[t]) err('philosophy always', 'unknown term ' + t);
    const abil = new Set(Object.keys(L.src).filter(k => k.startsWith('sub:')).map(k => k.slice(4)));
    for (const [k, v] of Object.entries(ph.abilities)) { if (!abil.has(k)) err('philosophy ability ' + k, 'unknown subclass piece'); vals('philosophy ability ' + k, v); }
    const purposes = new Set(['', ...ph.purposes.map(p => p.id)]), known = new Set([...Object.keys(L.src).map(k => k.replace(/^[a-z]+:/, '')), ...Object.keys(readJson(path.join(DIR, '../aegis.json')).xa), ...readJson(path.join(DIR, '../aegis.json')).w.map(r => flat(r.n).replace(/[^a-z0-9]/g, ''))]), fam = new Set(ph.mods.map(m => m.id));
    for (const j of ph.checklist) { const w = 'philosophy checklist ' + j.id; if (!j.l || !j.d || !j.fix || !Array.isArray(j.need) || !j.need.every(x => purposes.has(x))) err(w, 'needs l, d, fix and known purposes in need');
      if (j.parts && (!j.parts.every(p => p.id && p.l && p.fix) || !j.need.every(r => j.want?.[r] >= 1 && j.want[r] <= j.parts.length))) err(w, 'parts need id, l and fix, and want a count per purpose'); }
    for (const j of ph.checklist.flatMap(j => [j, ...(j.parts || []).map(p => ({ ...p, light: j.light, id: j.id + ' ' + p.id }))])) { const w = 'philosophy checklist ' + j.id;
      for (const t of [...(j.t || []), ...(j.weak || []), ...(j.ally || []), ...(j.allyWeak || [])]) if (!L.terms[t]) err(w, 'unknown term ' + t);
      for (const m of j.mods || []) if (!fam.has(m)) err(w, 'unknown mod family ' + m);
      for (const k of [...(j.pieces || []), ...(j.helps || []), ...(j.light || []), ...(j.not || [])]) if (!known.has(k)) err(w, 'unknown piece ' + k);
      for (const k of j.pieces || []) if ((j.helps || []).includes(k) || (j.light || []).includes(k)) err(w, k + ' is in pieces and also helps or light'); }
    for (const j of ph.checklist) for (const [k, v] of Object.entries(j.block || {})) for (const x of [k, ...v]) if (!known.has(x)) err('philosophy checklist ' + j.id, 'unknown piece in block: ' + x);
    // boss fight strengths: known pieces, three 0-3 values per range, and combos of the checklist
    const req = (w, q) => { if (typeof q === 'string') { if (!known.has(q)) err(w, 'unknown piece ' + q); } else if (q?.mod) { if (!L.src['mod:' + q.mod]) err(w, 'unknown mod ' + q.mod); } else if (!q?.ty?.length && !q?.ammo && !q?.el?.length && !q?.perk) err(w, 'a weapon requirement needs ty, ammo, el or perk'); };
    const row3 = (w, a, hi) => { if (!Array.isArray(a) || a.length !== 3 || !a.every(v => typeof v === 'number' && v >= 0 && v <= hi)) err(w, 'needs three values from 0 to ' + hi); };
    for (const j of ph.checklist) for (const c of j.combos || []) for (const q of c) req('philosophy combo ' + j.id, q);
    const F = ph.fights; if (F.len.length !== 3) err('philosophy fights', 'needs three lengths');
    for (const s of [...F.setups, ...F.types]) { const w = 'philosophy fight ' + JSON.stringify(s.all || s.ty); for (const q of s.all || [s]) req(w, q); row3(w, s.c, 3); row3(w, s.f, 3); if (![0, 1, 2].includes(s.crit)) err(w, 'crit must be 0, 1 or 2'); }
    for (const b of F.boost) { const w = 'philosophy fight boost ' + b.p; for (const q of [b.p, ...(b.with || []), ...(b.on || []), ...(b.not || [])]) req(w, q); row3(w, b.add, 1); if (!b.on && !b.ty && !b.el && !b.ammo && !b.wep && !b.perk && b.crit === undefined) err(w, 'needs on, ty, el, ammo, wep, perk or crit'); if (b.rows && !b.rows.every(r => ['c', 'f', 'm'].includes(r))) err(w, 'rows must be c, f or m'); if (b.perk && !known.has(flat(b.perk).replace(/[^a-z0-9]/g, ''))) err(w, 'unknown perk ' + b.perk); }
    for (const [k, v] of Object.entries(F.known)) if (!/^[a-z0-9]+$/.test(k) || !(v > 0 && v <= 1)) err('philosophy fight known ' + k, 'needs a name and a value up to 1');
    for (const k of F.backup) req('philosophy fight backup', k);
    for (const s of F.setups) if (s.lacks) { req('philosophy fight lacks', s.lacks.p); if (!(s.lacks.x > 0 && s.lacks.x < 1) || !s.lacks.n) err('philosophy fight lacks ' + s.lacks.p, 'needs x between 0 and 1 and a note'); }
    for (const s of [...F.setups, ...F.types]) { if (s.dps !== undefined && !(s.dps > 0 && s.dps < 100000)) err('philosophy fight dps', 'needs a measured number'); if (s.effort !== undefined && !F.effort?.[s.effort]) err('philosophy fight effort', 'unknown effort ' + s.effort);
      if (s.mv !== undefined && !(s.mv > 0 && s.mv <= 1)) err('philosophy fight mv', 'must be over 0 and at most 1');
      for (const [k, v] of Object.entries(s.size || {})) if (!F.sizes?.some(z => z.id === k) || !(v > 0 && v <= 2)) err('philosophy fight size', 'unknown size ' + k + ' or bad value'); }
    if (!(F.move > 0 && F.move <= 1)) err('philosophy fight move', 'needs a default between 0 and 1');
    for (const q of F.needs || []) { req('philosophy fight needs', q.p); for (const x of q.any || []) if (typeof x === 'string') req('philosophy fight needs', x); else if (!x.perk || !known.has(flat(x.perk).replace(/[^a-z0-9]/g, ''))) err('philosophy fight needs ' + q.p, 'unknown perk'); if (!q.any?.length || !q.n) err('philosophy fight needs ' + q.p, 'needs any and a note'); }
    for (const t of F.team || []) { req('philosophy fight team', t.p); if (!t.n) err('philosophy fight team ' + t.p, 'needs a note'); }
    for (const [k, v] of Object.entries(ph.artFit || {})) if (v.off) { if (!L.src['art:' + k]) err('philosophy artFit ' + k, 'unknown artifact perk'); for (const [r, x] of Object.entries(v.off)) if (!(r === '*' || ph.purposes.some(q => q.id === r)) || !x) err('philosophy artFit ' + k, 'off needs a purpose or * with a reason'); }
    for (const c of ph.clash || []) { req('philosophy clash', c.a); req('philosophy clash', c.b); if (!c.n) err('philosophy clash ' + c.a, 'needs a note'); if (c.keep != null && !(c.keep > 0 && c.keep < 1 && typeof c.a === 'string' && typeof c.b === 'string')) err('philosophy clash ' + c.a, 'keep is a share between 0 and 1, between two named pieces'); }
    for (const x of ph.fights.setups) { if (x.dps != null && !(x.dps > 0)) err('philosophy fights ' + x.all[0], 'dps must be a number'); if (x.tip != null && !(typeof x.tip === 'string' && x.tip)) err('philosophy fights ' + x.all[0], 'tip must be text'); }
    for (const [k, q] of Object.entries(ph.ratedWith || {})) { if (!L.src['xw:' + k]) err('philosophy ratedWith ' + k, 'unknown exotic weapon'); req('philosophy ratedWith ' + k, q.p); if (!(q.t in ph.tier) || !q.n || Object.entries(q.marks || {}).some(([m, v]) => !['roam', 'dps'].includes(m) || !(v in ph.marks))) err('philosophy ratedWith ' + k, 'needs a tier, a reason, and valid marks'); }
    { const w = ph.artWeigh || {}; for (const k of ['base', 'role', 'link', 'cap', 'weapon', 'loose', 'focus']) if (!(w[k] >= 0)) err('philosophy artWeigh', `${k} needs a number of 0 or more`); }
    for (const [k, v] of Object.entries(ph.artFit || {})) if (v.less && !(v.less.by > 0 && L.src['art:' + k])) err('philosophy artFit ' + k, 'less needs by, and a known artifact perk');
    for (const [k, q] of Object.entries(ph.pieceNeeds)) if (q.keep != null && !(q.keep > 0 && q.keep < 1)) err('philosophy pieceNeeds ' + k, 'keep is a share between 0 and 1');
    for (const [k, q] of Object.entries(ph.pieceNeeds)) { const w = 'philosophy pieceNeeds ' + k; if (!L.src['xa:' + k] && !L.src['xw:' + k]) err(w, 'unknown exotic');
      if (!q.sub?.length === !q.wty?.length) err(w, 'needs sub or wty'); for (const x of q.sub || []) if (![...abil].some(a => a.includes(flat(x).replace(/[^a-z0-9]/gi, '').toLowerCase()))) err(w, 'no subclass piece named ' + x); }
    for (const p of ids) if (!ph.useArmor[p]?.length || !ph.useArmor[p].every(m => ['dps', 'off', 'def', 'uti'].includes(m))) err('philosophy useArmor ' + p, 'needs the exotic armor marks it reads');
    for (const [k, v] of Object.entries(ph.exotics.pieces)) { const w = 'philosophy exotics ' + k; if (!L.src['xa:' + k]) err(w, 'unknown exotic armor');
      const ks = Object.keys(v).filter(x => x !== 'fits'); if (v.fits && !(Object.keys(v.fits).length && Object.entries(v.fits).every(([r, l]) => ph.exotics.fill?.fades?.[r] != null && Array.isArray(l) && l.length && l.every(x => /^[a-z0-9]+$/.test(x))))) err(w, 'fits needs purposes with lists of Super names'); if (!ks.length || !ks.every(x => ph.exotics.kinds[x] && typeof v[x] === 'string' && v[x].length > 10 && v[x].length < 160)) err(w, 'needs known kinds with a short reason each'); if (v.fades && v.holds) err(w, 'cannot both fade and hold up'); }
    for (const [k, v] of Object.entries(ph.escapes)) { if (!abil.has(k)) err('philosophy escape ' + k, 'unknown subclass piece'); vals('philosophy escape ' + k, v); }
    for (const k of Object.keys(ph.needs)) if (!L.src[k]) err('philosophy need ' + k, 'unknown artifact perk');
    for (const m of ph.mods) { const w = 'philosophy mod ' + m.id; vals(w, m.v); if (!('' in m.v)) err(w, 'needs a general value');
      if (!Array.isArray(m.x) || m.x.length !== 3 || !m.x.every(num)) err(w, 'x needs three copy values');
      if (m.max) { if (!m.why) err(w, 'a copy rule needs why'); if (!L.src[m.src]) err(w, 'unknown src ' + m.src); else if (!m.q || !sourceText(L.src[m.src], 'clarity').includes(flat(m.q))) err(w, 'quote not in clarity of ' + m.src + ': "' + m.q + '"'); } } }
  const files = fs.existsSync(path.join(DIR, 'pieces')) ? fs.readdirSync(path.join(DIR, 'pieces')).filter(f => f.endsWith('.json')) : [];
  const seen = new Set(); const covered = {};
  for (const f of files) {
    const g = f.replace(/\.json$/, '').split('.')[0]; if (only && only !== g && only !== f.replace(/\.json$/, '')) continue;  // <group>.json or <group>.<part>.json
    if (!L.groups.includes(g)) { err(f, 'no source packet src/' + f); continue; }
    let recs; try { recs = readJson(path.join(DIR, 'pieces', f)); } catch (e) { err(f, 'invalid JSON: ' + e.message); continue; }
    if (!Array.isArray(recs)) { err(f, 'must be an array'); continue; }
    covered[g] ||= 0;
    for (const r of recs) {
      if (r.id === '_skipped') { for (const id of r.ids || []) { if (!L.src[id]) err(f, 'skipped unknown id ' + id); seen.add(id); covered[g]++; } continue; }
      const w = `${f} ${r.id}`; const s = L.src[r.id];
      if (!s) { err(w, 'unknown piece id'); continue; }
      if (s.group !== g) err(w, 'belongs in pieces/' + s.group + '.json');
      if (seen.has(r.id)) err(w, 'duplicate record'); seen.add(r.id); covered[g]++;
      if (!Array.isArray(r.fx)) { err(w, 'fx must be an array'); continue; }
      const needs = new Set(r.fx.filter(e => ['uses', 'consumes'].includes(e.do)).map(e => e.t));
      r.fx.forEach((e, i) => {
        const we = `${w} fx[${i}]`;
        if (!VERBS.has(e.do)) err(we, 'bad verb ' + e.do);
        if (!L.terms[e.t]) err(we, 'unknown term ' + e.t);
        if (e.do === 'counts' && !L.terms[e.as]) err(we, 'counts needs a known "as" term');
        if (e.by && !L.terms[e.by]) err(we, 'unknown by-term ' + e.by);
        if (e.perk && !(s.perks || []).some(p => p.n === e.perk)) err(we, 'unknown perk ' + e.perk);
        // `from` = the damage source a debuff / damage / ability must come from; a buff or energy has no damage source
        if (e.from && e.do !== 'grants' && ['buff', 'energy'].includes(L.terms[e.t]?.kind)) err(we, `from on a ${L.terms[e.t].kind} (${e.t}) has no meaning; put the kill type in pay / note`);
        for (const k of ['dmg', 'from']) if (e[k] != null) { if (!Array.isArray(e[k]) || !e[k].length) err(we, k + ' must be a non-empty array'); else for (const x of e[k]) if (!L.terms[x]) err(we, `${k} names unknown term ${x}`); }
        if (e.t === 'damageresistance' && e.do === 'grants') {
          if (e.amt != null && !(typeof e.amt === 'number' && e.amt > 0 && e.amt < 100)) err(we, 'amt must be a number between 0 and 100 (percent)');
          if (e.amt != null && !String(e.q).includes(String(e.amt))) err(we, 'the quote must contain the amount ' + e.amt);
          if (e.who && !['self', 'allies', 'team', 'enemies'].includes(e.who)) err(we, 'bad who ' + e.who);
          for (const v of e.vs || []) if (!DR_VS.has(v)) err(we, 'bad vs ' + v);
          if (e.amts != null && (!Array.isArray(e.amts) || !e.amts.every(x => typeof x === 'number' && x > 0 && x < 100 && String(e.q).includes(String(x))))) err(we, 'amts must be percents that all appear in the quote');
        }
        const conds = (e.if || []).flatMap(c => c.any ? (Array.isArray(c.any) && c.any.length ? c.any : [{ bad: 1 }]) : [c]);
        for (const c of conds) {
          if (c.slot) { if (!SLOTS.has(c.slot)) err(we, 'bad slot ' + c.slot); for (const n of c.is || []) if (!L.pieceNames.has(n)) err(we, 'condition names unknown piece ' + n); if (!Array.isArray(c.is) || !c.is.length) err(we, 'slot condition needs "is"'); }
          else if (c.has) { if (!L.terms[c.has]) err(we, 'condition has unknown term ' + c.has); }
          else if (c.subclass) { if (!['solar', 'arc', 'void', 'stasis', 'strand', 'prismatic'].includes(c.subclass)) err(we, 'bad subclass ' + c.subclass); }
          else if (c.item) { if (!L.itemNames.has(c.item)) err(we, 'condition names unknown exotic ' + c.item); }
          else if (c.piece) { if (!L.pieceNames.has(c.piece)) err(we, 'condition names unknown piece ' + c.piece); }
          else if (c.superEl) { if (!['solar', 'arc', 'void', 'stasis', 'strand'].includes(c.superEl)) err(we, 'bad Super element ' + c.superEl); }
          else if (c.weapon) { if (c.ty != null && (typeof c.ty !== 'string' || !/^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(c.ty) || !ELS.has(c.weapon))) err(we, 'bad weapon type ' + c.ty); if (!(ELS.has(c.weapon) || ['super', 'grenade', 'melee'].includes(c.weapon)) || !c.weapon) err(we, 'bad weapon element ' + c.weapon); }
          else err(we, 'unknown condition ' + JSON.stringify(c));
        }
        // via: which of the piece's own needs cause this effect ([] = none of them); required once the piece needs anything
        if (['creates', 'applies', 'grants'].includes(e.do) && needs.size) {
          if (!Array.isArray(e.via)) err(we, 'missing via (which of its needs cause it; [] = none of them)');
          else { for (const x of e.via) if (!needs.has(x)) err(we, `via names ${x}, which the piece does not use or consume`); if (new Set(e.via).size !== e.via.length) err(we, 'via names a term twice'); }
        } else if (e.via != null) err(we, 'via only on creates / applies / grants of a piece that uses or consumes something');
        if (['uses', 'modifies', 'consumes'].includes(e.do) && !(typeof e.pay === 'string' && e.pay.trim().length >= 4)) err(we, 'missing pay (what the payoff does)');
        if (e.pq != null) { const hay2 = sourceText(s, e.s, e.perk); if (!hay2.includes(flat(e.pq))) err(we, `pq not in ${e.s}: "${String(e.pq).slice(0, 90)}"`); }
        if (!SRCS.has(e.s)) err(we, 'bad s ' + e.s);
        else if (!e.q) err(we, 'missing quote');
        else { const hay = sourceText(s, e.s, e.perk); if (!hay.includes(flat(e.q))) err(we, `quote not in ${e.s}${e.perk ? ' of ' + e.perk : ''}: "${String(e.q).slice(0, 90)}"`); }
      });
    }
  }
  return { errors, warnings, covered, total: Object.fromEntries(L.groups.map(g => [g, Object.values(L.src).filter(r => r.group === g).length])) };
}
module.exports = { check, load, flat };
if (require.main === module) {
  const r = check(process.argv[2]);
  for (const w of r.warnings) console.log('warn ', w);
  for (const e of r.errors) console.log('ERROR', e);
  for (const [g, n] of Object.entries(r.covered)) console.log(`${g}: ${n}/${r.total[g]} pieces curated`);
  console.log(r.errors.length ? `${r.errors.length} error(s)` : 'interactions OK');
  process.exit(r.errors.length ? 1 : 0);
}

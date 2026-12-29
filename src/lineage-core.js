// Data Lineage, the parts without a page: search, stored comments and the export (Node tests load this file directly).
// Hosted build only; see src/lineage.js.
const Lineage = (() => {
  const norm = Core.norm;
  const LIM = { comments: 500, text: 2000, quote: 600, label: 200 };
  const DO = { add: 'Add lines', remove: 'Remove lines', drop: 'Don’t use this source here', other: 'Something else' };
  const ID = /^[a-z]:[^\u0000-\u001f<>"'`]{1,120}$/;
  const SRC_ID = /^[a-z0-9-]{2,40}$/;
  const okId = x => typeof x === 'string' && ID.test(x);
  const okUrl = x => typeof x === 'string' && x.length <= 500 && /^https:\/\/[^\s"'<>`]+$/.test(x);
  const shard = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 64; };

  // ---- search: Ghost's query syntax over things { id, n, kind, sub, src: [source ids] }
  const KEYS = ['name', 'exactname', 'kind', 'type', 'is', 'source', 'element', 'class', 'set', 'artifact', 'text'];
  const FLAGS = ['gap', 'uncurated', 'skipped', 'curated', 'commented', 'perk', 'subclass'];
  const words = s => String(s ?? '').toLowerCase().split(/\s+/).map(w => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
  // spaces are ignored only between whole words, like item names elsewhere in Ghost
  function hasWords(hay, needle) {
    const n = norm(needle); if (!n) return true; if (!norm(hay).includes(n)) return false;
    const ws = words(hay); if (ws.some(w => w.includes(n))) return true;
    const nw = words(needle); if (nw.length > 1 && ws.join(' ').includes(nw.join(' '))) return true;
    return ws.some((_, i) => { let s = ''; for (let k = i; k < ws.length && s.length < n.length; k++) s += ws[k]; return s === n; });
  }
  function hit(t, x, ctx) {
    const v = String(t.val ?? '');
    switch (t.key) {
      case '(': return anyGroup(t.groups, x, ctx);
      case 'text': return hasWords(x.n, v) || hasWords(x.kind, v) || hasWords(x.sub, v);
      case 'name': return hasWords(x.n, v);
      case 'exactname': return norm(x.n) === norm(v);
      case 'kind': case 'type': return hasWords(x.kind, v) || hasWords(x.sub, v);
      case 'element': case 'class': case 'set': case 'artifact': return hasWords(x.sub, v);
      case 'source': return x.src.some(s => norm(s).includes(norm(v)) || hasWords(ctx.srcName(s), v));
      case 'is': switch (norm(v)) {
        case 'gap': return ctx.gaps.has(x.id);
        case 'uncurated': return ctx.uncurated.has(x.id);
        case 'skipped': return ctx.skipped.has(x.id);
        case 'curated': return x.src.includes('ghost-curated');
        case 'commented': return ctx.commented.has(x.id);
        case 'perk': return /^(trait|barrel|magazine|origin trait)$/.test(x.kind);
        case 'subclass': return x.id.startsWith('s:');
        default: return hasWords(x.kind, v) || hasWords(x.sub, v);
      }
      default: return hasWords(x.n, `${t.key}:${v}`);
    }
  }
  const anyGroup = (gs, x, ctx) => gs.some(g => g.every(t => hit(t, x, ctx) !== !!t.neg));
  const unknownKeys = gs => [...new Set(gs.flat().flatMap(t => t.key === '(' ? unknownKeys(t.groups) : KEYS.includes(t.key) ? [] : [t.key]))];
  function search(things, q, ctx) {
    const p = Core.parseQuery(String(q || '').slice(0, 300)); const list = p.groups.length ? things.filter(x => anyGroup(p.groups, x, ctx)) : things.slice().sort((a, b) => !/^\p{L}/u.test(a.n) - !/^\p{L}/u.test(b.n)); // names that start with a sign or number go last
    const plain = p.groups.length === 1 ? norm(p.groups[0].filter(t => !t.neg && (t.key === 'text' || t.key === 'name')).map(t => t.val).join('')) : '';
    const rank = x => { const n = norm(x.n); return !plain ? 0 : n === plain ? 0 : n.startsWith(plain) ? 1 : n.includes(plain) ? 2 : 3; };
    if (plain) list.sort((a, b) => rank(a) - rank(b) || a.n.localeCompare(b.n));
    return { list, unknown: unknownKeys(p.groups) };
  }

  // ---- text with marked parts -> [[text, marked]], tolerant of ranges that overlap or fall outside the text
  function segments(x, hl) {
    x = String(x ?? ''); const out = []; let at = 0;
    const rs = (Array.isArray(hl) ? hl : []).filter(r => Array.isArray(r) && Number.isInteger(r[0]) && Number.isInteger(r[1])).map(([a, b]) => [Math.max(0, a), Math.min(x.length, b)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    for (const [a, b] of rs) { if (b <= at) continue; const s = Math.max(a, at); if (s > at) out.push([x.slice(at, s), false]); out.push([x.slice(s, b), true]); at = b; }
    if (at < x.length) out.push([x.slice(at), false]);
    return out;
  }

  // ---- what is stored: { c: [comment], r: { links: {source: url}, want: [source] } }. Anything malformed is dropped.
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  function clean(raw) {
    const c = (Array.isArray(raw?.c) ? raw.c : []).slice(0, LIM.comments).filter(x => x && typeof x === 'object' && /^[a-z0-9]{4,20}$/.test(x.id) && okId(x.t) && typeof x.x === 'string' && (x.x.trim() || x.do === 'drop'))
      .map(x => ({ id: x.id, t: x.t, n: str(x.n, LIM.label), src: SRC_ID.test(x.src) ? x.src : '', w: str(x.w, LIM.label), do: Object.hasOwn(DO, x.do) ? x.do : 'other', q: str(x.q, LIM.quote), x: str(x.x, LIM.text), at: /^\d{4}-\d\d-\d\d$/.test(x.at) ? x.at : '' }));
    const links = Object.fromEntries(Object.entries(raw?.r?.links && typeof raw.r.links === 'object' ? raw.r.links : {}).filter(([k, v]) => SRC_ID.test(k) && okUrl(v)).slice(0, 60));
    const want = [...new Set((Array.isArray(raw?.r?.want) ? raw.r.want : []).filter(k => typeof k === 'string' && SRC_ID.test(k)))].slice(0, 60);
    return { c, r: { links, want } };
  }
  // the file handed to Claude: plain JSON that names each thing, source and the exact entry a comment is about
  function exportJson(st, ix, at) {
    const name = s => ix.src[s]?.n || s;
    return JSON.stringify({
      ghost: 'data-lineage-comments', v: 1, at, data: { manifest: ix.v, built: ix.built },
      comments: st.c.map(c => ({ thing: c.t, name: c.n, ...(c.src ? { source: c.src, sourceName: name(c.src) } : {}), ...(c.w ? { entry: c.w } : {}), change: c.do, ...(c.q ? { selected: c.q } : {}), comment: c.x, date: c.at })),
      refresh: [...new Set([...st.r.want, ...Object.keys(st.r.links)])].map(s => ({ source: s, sourceName: name(s), ...(st.r.links[s] ? { newLink: st.r.links[s] } : {}) })),
    }, null, 2);
  }
  // whole days since an ISO date, null when there is none
  const daysOld = (d, now) => /^\d{4}-\d\d-\d\d$/.test(d || '') ? Math.max(0, Math.floor((now - Date.parse(d + 'T00:00:00Z')) / 864e5)) : null;
  return { LIM, DO, KEYS, FLAGS, okId, okUrl, shard, search, segments, clean, exportJson, daysOld };
})();
if (typeof module !== 'undefined') module.exports = Lineage;

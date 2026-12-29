// ---------- Data Lineage (hosted build, PC only, the owner's Bungie account only) ----------
// Search every weapon, armor piece, perk, mod, subclass option and keyword, and see which sources Ghost used for it with
// their own text around what Ghost took. Comments and refresh requests are kept in this browser (vs:lineage) and handed
// over as a file; nothing here sends anything.
// The lock hides the tool, it doesn't make the data secret: the data is public in the repository. build.py writes a salted
// PBKDF2 hash of the owner's bungie.net id into window.VS_OWNER, never the id; the data files load only after a match.
// All text from the data files is plain text: esc() only.
const LIN = (() => {
  const own = window.VS_OWNER;
  if (!own || !BG || !/^[0-9a-f]{32}$/.test(own.s) || !/^[0-9a-f]{64}$/.test(own.h) || !(own.n >= 1000)) return null;
  const PC = matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)');
  const st = { ok: false, mid: '', back: 'vault', tab: 'things', q: '', kind: '', n: 120, id: '', all: false, ix: null, health: null, things: [], byId: new Map(), shards: new Map(), store: Lineage.clean(LS.get('lineage')), form: null, err: '' };
  const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
  async function matches(mid) {
    if (!mid || !crypto.subtle) return false;
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(mid), 'PBKDF2', false, ['deriveBits']);
    const salt = Uint8Array.from(own.s.match(/../g), x => parseInt(x, 16));
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: own.n }, k, 256)) === own.h;
  }
  const allowed = () => st.ok && PC.matches && !!st.mid && BG.memberId() === st.mid;
  // called at start, on sign-in / sign-out, when the window changes and every 30 s (a sign-in lasts about an hour)
  async function gate() {
    const mid = BG.memberId();
    if (!mid || !PC.matches) st.ok = false;
    else if (!st.ok || mid !== st.mid) { const ok = await matches(mid).catch(() => false); st.ok = ok && BG.memberId() === mid; st.mid = st.ok ? mid : ''; }
    let b = $('#bLineage');
    if (allowed()) {
      if (!b) { b = document.createElement('button'); b.className = 'btn'; b.id = 'bLineage'; b.textContent = 'Data Lineage'; b.onclick = () => open(); $('#bRatings').after(b); }
      if (location.hash.startsWith('#lineage') && VIEW !== 'lineage') fromHash();
    } else {
      b?.remove();
      if (VIEW === 'lineage') { $('#lineage').innerHTML = ''; setView(st.back); }
      if (location.hash.startsWith('#lineage')) setHash('');
    }
  }
  const setHash = h => { try { history.replaceState(null, '', location.pathname + location.search + h); } catch {} };
  function fromHash() {
    const m = /^#lineage(?:=(.{1,400}))?$/.exec(location.hash); if (!m) return;
    let id = ''; try { id = decodeURIComponent(m[1] || ''); } catch {}
    open(Lineage.okId(id) ? id : '');
  }
  async function open(id) {
    if (!allowed()) return;
    if (VIEW !== 'lineage') st.back = VIEW || 'vault';
    if (id) { st.id = id; st.tab = 'things'; }
    closeDrawer(); setView('lineage');
  }
  function leave() { if (location.hash.startsWith('#lineage')) setHash(''); }

  // ---- data
  async function file(f) { const r = await fetch('lineage/' + f, { cache: 'no-cache', credentials: 'same-origin' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  async function load() {
    if (st.ix) return;
    const [ix, health] = await Promise.all([file('index.json'), file('health.json')]);
    st.things = ix.t.map(([id, n, kind, sub, mask]) => ({ id, n, kind, sub, src: ix.srcOrder.filter((_, i) => mask & (1 << i)) }));
    st.byId = new Map(st.things.map(t => [t.id, t])); st.health = health; st.ix = ix;
    st.gaps = new Set(Object.values(health.gaps).flatMap(g => g.ids.filter((_, i) => g.cat[i] === 'gap')));
    st.uncurated = new Set(health.gaps.notCurated?.ids || []); st.skipped = new Set(health.skipped?.ids || []);
  }
  async function detail(id) {
    const i = Lineage.shard(id);
    if (!st.shards.has(i)) st.shards.set(i, await file(`d/${String(i).padStart(2, '0')}.json`));
    return st.shards.get(i)[id] || null;
  }
  const save = () => LS.set('lineage', st.store);
  const ctx = () => ({ gaps: st.gaps, uncurated: st.uncurated, skipped: st.skipped, commented: new Set(st.store.c.map(c => c.t)), srcName: s => st.ix.src[s]?.n || s });

  // ---- small pieces of markup
  const thingBtn = (id, n) => `<button type="button" class="lnk" data-lid="${esc(id)}">${esc(n)}</button>`;
  const ext = (u, l) => Lineage.okUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a>` : '';
  const snapDate = s => s.snap?.fetched || s.snap?.date || '';
  const age = s => { const d = Lineage.daysOld(snapDate(s), Date.now()); return d == null ? '' : `${snapDate(s)} · ${d === 0 ? 'today' : d === 1 ? '1 day ago' : d + ' days ago'}`; };
  const marks = (x, hl) => Lineage.segments(x, hl).map(([t, m]) => m ? `<mark>${esc(t)}</mark>` : esc(t)).join('');
  function rawHtml(r) {
    if (r.t === 'text') return `<div class="ln-raw ln-text">${marks(r.x, r.hl)}</div>`;
    if (r.t === 'value') return `<div class="ln-raw ln-text"><mark>${esc(r.x)}</mark></div>`;
    if (r.t === 'lines') return `<div class="ln-raw"><p class="ln-cap">${esc(r.file)} · ${Number(r.n)} lines for this weapon</p><table class="ln-tab"><tbody>${r.b.map(([no, note, c, first]) => `<tr><th scope="row">${Number(no)}</th><td>${note ? `<span class="ln-note">${esc(note)}</span>` : ''}<mark>${esc(first)}</mark>${c > 1 ? `<small> and ${Number(c) - 1} more like it</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    if (r.t !== 'sheet') return '';
    const cols = [...new Set(r.rows.flatMap(([, cs]) => cs.map(c => c[0])))].sort((a, b) => a - b), on = new Set((r.hl || []).map(h => h.join(':')));
    return `<div class="ln-raw"><p class="ln-cap">Tab “${esc(r.tab)}”</p><table class="ln-tab"><tbody>${r.rows.map(([no, cs]) => { const at = new Map(cs); return `<tr${no === 1 ? ' class="hd"' : ''}><th scope="row">${Number(no)}</th>${cols.map(c => `<td>${at.has(c) ? on.has(no + ':' + c) ? `<mark>${esc(at.get(c))}</mark>` : esc(at.get(c)) : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
  }
  const commentHtml = (c, where) => `<div class="ln-c" data-c="${esc(c.id)}">${where ? `<div>${thingBtn(c.t, c.n)}${c.src ? ` · ${esc(st.ix.src[c.src]?.n || c.src)}` : ''}${c.w ? `<small> ${esc(c.w)}</small>` : ''}</div>` : ''}<b>${esc(Lineage.DO[c.do])}</b>${c.q ? `<blockquote>${esc(c.q)}</blockquote>` : ''}${c.x ? `<p>${esc(c.x)}</p>` : ''}<button type="button" class="btn small" data-cdel="${esc(c.id)}">Delete comment</button></div>`;
  const formHtml = q => `<form class="ln-form"><label>What should change?<select name="do">${Object.entries(Lineage.DO).map(([k, l]) => `<option value="${k}"${(q ? 'remove' : 'add') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>${q ? `<blockquote>${esc(q)}</blockquote>` : '<p class="ln-cap">To comment on certain lines only, select them first, then press Comment.</p>'}<label>Comment<textarea class="notes" name="x" maxlength="${Lineage.LIM.text}" rows="3"></textarea></label><div class="ln-act"><button class="btn primary small">Save comment</button><button type="button" class="btn small" data-ccancel>Cancel</button></div></form>`;

  // ---- one thing
  // the curated piece behind a thing (same name and family), and the thing behind a piece
  const FAM = { sub: 's', xa: 'a', xw: 'w', wp: 'p', art: 'r', set: 'b', am: 'p' };
  let pieceMap = null;
  function pieces() {
    if (pieceMap) return pieceMap;
    pieceMap = { of: new Map(), th: new Map() }; const by = new Map();
    for (const t of st.things) { const k = t.id[0] + Core.norm(t.n); if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
    for (const [pid, m] of Object.entries(IX?.m || {})) { const l = by.get((FAM[pid.split(':')[0]] || '?') + Core.norm(m[0])) || [];
      if (l.length) pieceMap.th.set(pid, l[0].id); for (const t of l) if (!pieceMap.of.has(t.id)) pieceMap.of.set(t.id, pid); }
    return pieceMap;
  }
  const ROLE_L = { make: 'Makes', pay: 'Pays off', change: 'Changes' };
  function worksHtml(id) {
    const P = pieces(), sec = (l, items) => items.length ? `<dt>${l}</dt><dd>${items.slice(0, 80).join(', ')}${items.length > 80 ? ` and ${items.length - 80} more` : ''}</dd>` : '';
    const r = { make: new Map(), pay: new Map(), change: new Map() };
    if (id.startsWith('k:')) {
      const t = id.slice(2);
      for (const [pid, fx] of Object.entries(IX?.p || {})) for (const f of fx) { const role = f.t === t && Core.IDX_ROLE[f.do], th = role && P.th.get(pid); if (th) r[role].set(th, st.byId.get(th).n); }
      const body = Object.keys(r).map(k => sec(ROLE_L[k] + ' it', [...r[k]].sort((a, b) => a[1].localeCompare(b[1])).map(x => thingBtn(...x)))).join('');
      return body ? `<dl class="ln-dl">${body}</dl>` : '<p class="ln-none">No curated piece uses this keyword.</p>';
    }
    const fx = IX?.p?.[P.of.get(id)]; if (!fx?.length) return '';
    for (const f of fx) { const role = Core.IDX_ROLE[f.do]; if (role && IX.t[f.t]) r[role].set('k:' + f.t, IX.t[f.t].l || f.t); }
    return `<dl class="ln-dl">${Object.keys(r).map(k => sec(ROLE_L[k], [...r[k]].map(x => thingBtn(...x)))).join('')}</dl>`;
  }
  function gameHtml(id, t) {
    const out = [], fam = id[0], h = String(t.h[0] || ''), K = window.VS_SOCK;
    if (fam === 'w' || fam === 'a') {
      const cols = fam === 'w' && t.h.map(x => K?.w?.[x]).filter(Boolean).pop();
      if (cols) out.push(`<h4>Perk columns${t.h.length > 1 ? ' <small>newest copy</small>' : ''}</h4><div class="ln-cols">${cols.map(c => { const ns = (K.ps[c] || []).map(i => K.n[i]).filter(Boolean); return ns.length ? `<ul>${ns.map(n => `<li>${perkLink(n)}</li>`).join('')}</ul>` : ''; }).join('')}</div>`);
      const mine = S.items.filter(i => i.name === t.n && i.kind === (fam === 'w' ? 'weapon' : 'armor'));
      out.push(`<h4>Copies in your vault</h4>${mine.length ? mine.slice(0, 12).map(i => `<div class="ln-own"><button type="button" class="lnk" data-own="${esc(i.id)}">Power ${esc(i.power ?? '–')}${i.tier ? ` · tier ${esc(i.tier)}` : ''}${i.rating != null ? ` · PvE ${esc(i.pve ?? '–')} · PvP ${esc(i.pvp ?? '–')}` : ''}</button><small>${Object.entries(i.stats || {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${esc(k)} ${esc(v)}`).join(' · ')}</small></div>`).join('') : '<p class="ln-none">None. Stats come from copies you own.</p>'}`);
    } else if (fam === 'p') {
      if (/trait|barrel|magazine/.test(t.kind)) {
        const p = RT.pk.get(Core.norm(t.n)), u = UR.p[Core.norm(t.n)] || {};
        if (p) out.push(`<h4>Rating</h4><dl class="ln-dl">${['e', 'p'].map(m => `<dt>${MODE_L[m]}</dt><dd>${tierBadge(Core.perkTier(t.n, m, RT, UR))} ${esc(u[m] ? 'Your own rating, instead of ' + (p[m] ? 'tier ' + p[m] : 'no default') : (m === 'e' ? p.se : p.sp) || 'No default')}</dd>`).join('')}</dl>`);
      }
      const w = Core.perkWeapons(WIX, t.n), li = l => l.map(x => x.n).filter((n, i, a) => a.indexOf(n) === i).map(n => { const k = 'w:' + Core.norm(n); return st.byId.has(k) ? thingBtn(k, n) : esc(n); }).join(', ');
      if (w.now.length || w.old.length) out.push(`<h4>Weapons that can roll it</h4><dl class="ln-dl">${w.now.length ? `<dt>Can still get</dt><dd>${li(w.now)}</dd>` : ''}${w.old.length ? `<dt>Older copies</dt><dd>${li(w.old)}</dd>` : ''}</dl>`);
    }
    const works = worksHtml(id); if (works) out.push(`<h4>In builds</h4>${works}`);
    if (h) out.push(`<p class="ln-cap">Game id${t.h.length > 1 ? 's' : ''}: ${t.h.map(x => esc(x)).join(', ')}</p>`);
    return out.join('');
  }
  const perkLink = n => { const k = Core.norm(n), id = ['t', 'o', 'b', 'm', 'i', 'w', 'k', 'c'].map(x => `p:${k}:${x}`).find(x => st.byId.has(x)); return id ? thingBtn(id, n) : esc(n); };
  function shownHtml(id, t) {
    if (id.startsWith('k:')) { const g = IX?.t?.[id.slice(2)]; return `<div class="btxt">${esc(g?.def || '')}</div>`; }
    const bd = t.s.find(e => e.s === 'bungie-manifest' && e.raw.t === 'text')?.raw.x, fam = id[0];
    if (fam !== 'w' && fam !== 'a') return infoHtml(t.n, { kind: t.kind, bd, hash: t.h[0], ikind: fam === 'p' ? (/^armor/.test(t.kind) ? 'armor' : 'weapon') : undefined });
    // weapons and armor: the item's text, the Compendium's notes, Aegis's section, then its exotic perks
    const ikind = fam === 'w' ? 'weapon' : 'armor', hash = String(t.h.find(h => AEG.xh.get(String(h)) || AEG.wh.get(String(h))) || t.h[0] || '');
    const extra = seen => {
      const dx = fam === 'w' ? D.dcx?.[Core.norm(t.n)] : '', ae = fam === 'w' ? aegisWeaponHtml({ hash, perks: [] }) : /exotic/.test(t.kind) ? aegisArmorHtml(t.n) : '';
      const xp = IX?.m?.[pieces().of.get(id)]?.[5] || [];
      return (dx && !seenText(seen, dx) ? `<span class="src2">Data Compendium</span><div class="dctx">${SH(dx)}</div>` : '') + (ae ? `<span class="src2">${AE_CREDIT}</span>${ae}` : '')
        + (xp.length ? `<div class="sx-xps">${xp.map(([n, , d]) => `<div class="sx-xp">${infoHtml(n, { kind: 'Exotic perk', bd: d, quiet: true, seen, xName: t.n, ikind })}</div>`).join('')}</div>` : '');
    };
    return infoHtml(t.n, { kind: t.kind, bd: String(bd || '').replace(/\n?Breaker: [^\n]*$/, ''), hash, iconHtml: itemIcon({ hash: String(t.h[0] || ''), kind: ikind, perks: [], frame: '' }, 48), quiet: true, extra });
  }
  async function renderDetail() {
    const box = $('#lnDet'); if (!box) return;
    const id = st.id, row = st.byId.get(id);
    if (!row) { box.innerHTML = '<div class="empty"><b>Pick something from the list</b><span>You’ll see its sources, what Ghost took from each, and what Ghost shows.</span></div>'; return; }
    setHash('#lineage=' + encodeURIComponent(id));
    let t; try { t = await detail(id); } catch { if (st.id === id && $('#lnDet') === box) box.innerHTML = '<div class="empty"><b>Couldn’t load this entry</b><span>Check your connection, then pick it again.</span></div>'; return; }
    if (st.id !== id || $('#lnDet') !== box || !t) return;
    const X = st.ix, groups = X.srcOrder.map(s => [s, t.s.map((e, i) => [e, i]).filter(([e]) => e.s === s)]).filter(([, l]) => l.length);
    const none = X.srcOrder.filter(s => X.src[s].status === 'used' && !groups.some(([g]) => g === s)).map(s => X.src[s].n);
    const cs = st.store.c.filter(c => c.t === id), used = [...new Set(t.s.map(e => e.g).filter(Boolean))];
    const CUR = { pending: 'Not reviewed for synergies yet', skipped: 'Skipped on purpose for synergies' };
    box.innerHTML = `<div class="ln-h"><h2>${esc(t.n)}</h2><p>${esc([t.kind, t.sub].filter(Boolean).join(' · '))}${CUR[t.cur] ? ` · ${CUR[t.cur]}` : ''}</p></div>
      <section><h3>Sources used</h3><p class="ln-cap"><mark>Marked</mark> text is what Ghost uses. The rest is what surrounds it in the source.</p>
      ${groups.map(([s, l]) => { const r = X.src[s]; return `<article class="ln-src"><h4>${esc(r.n)} <small>${esc(r.by)}${age(r) ? ' · ' + age(r) : ''}</small> ${ext(r.url, 'Open source')}</h4>
        ${l.map(([e, i]) => `<div class="ln-e" data-e="${i}"><div class="ln-eh"><div><b>${esc(e.w)}</b><small>Shown in: ${esc(e.g)}</small></div><button type="button" class="btn small" data-comment>Comment</button></div>${rawHtml(e.raw)}<div class="ln-cs">${cs.filter(c => c.src === s && c.w === e.w.slice(0, Lineage.LIM.label)).map(c => commentHtml(c)).join('')}</div></div>`).join('')}</article>`; }).join('')}
      ${none.length ? `<p class="ln-none">Nothing from: ${none.map(esc).join(', ')}.</p>` : ''}</section>
      <section class="ln-e" data-e=""><div class="ln-eh"><h3>What Ghost shows</h3><button type="button" class="btn small" data-comment>Comment</button></div><div class="ln-shown ln-raw pdet">${shownHtml(id, t)}</div><div class="ln-cs">${cs.filter(c => !c.src).map(c => commentHtml(c)).join('')}</div></section>
      <section><h3>Game data</h3>${gameHtml(id, t)}</section>
      <section><h3>Used in</h3><ul class="ln-used">${used.map(u => `<li>${esc(u)}</li>`).join('')}</ul></section>`;
    const up = box.getBoundingClientRect().top; if (up < 0) V.scrollTop += up - 12;
    box.querySelectorAll('[data-comment]').forEach(b => {
      let picked = '';
      const grab = () => { const s = getSelection(), raw = b.closest('.ln-e').querySelector('.ln-raw'); picked = s && !s.isCollapsed && raw?.contains(s.anchorNode) && raw.contains(s.focusNode) ? s.toString().trim().slice(0, Lineage.LIM.quote) : ''; };
      b.addEventListener('pointerdown', grab); b.addEventListener('keydown', grab);
      b.onclick = () => {
        const e = b.closest('.ln-e'); box.querySelectorAll('.ln-form').forEach(f => f.remove()); e.querySelector('.ln-cs').insertAdjacentHTML('beforebegin', formHtml(picked));
        const f = e.querySelector('.ln-form'), ent = e.dataset.e === '' ? null : t.s[+e.dataset.e], q = picked; f.x.focus();
        f.querySelector('[data-ccancel]').onclick = () => { f.remove(); b.focus(); };
        f.onsubmit = ev => { ev.preventDefault();
          const x = f.x.value.trim(); if (!x && f.do.value !== 'drop') { toast('Write a comment first.'); f.x.focus(); return; }
          if (st.store.c.length >= Lineage.LIM.comments) { toast('That’s the most comments Ghost keeps. Export and clear them first.', 5000); return; }
          const c = { id: uid() + Date.now().toString(36).slice(-4), t: id, n: t.n, src: ent?.s || '', w: (ent?.w || '').slice(0, Lineage.LIM.label), do: f.do.value, q, x, at: new Date().toISOString().slice(0, 10) };
          st.store = Lineage.clean({ ...st.store, c: [...st.store.c, c] }); save(); f.remove(); e.querySelector('.ln-cs').insertAdjacentHTML('beforeend', commentHtml(c)); tabs(); toast('Comment saved. Export it from the Comments tab.');
        };
      };
    });
  }

  // ---- the tabs
  function listHtml() {
    const { list, unknown } = Lineage.search(st.kind ? st.things.filter(t => t.kind === st.kind) : st.things, st.q, ctx());
    return `<p class="ln-cap" role="status">${list.length.toLocaleString()} match${list.length === 1 ? '' : 'es'}${unknown.length ? `. No filter called ${unknown.map(k => esc(k) + ':').join(', ')}` : ''}</p>${list.slice(0, st.n).map(t => `<button type="button" class="ln-row${t.id === st.id ? ' on' : ''}" data-lid="${esc(t.id)}"><b>${esc(t.n)}</b><small>${esc([t.kind, t.sub].filter(Boolean).join(' · '))}</small></button>`).join('')}${list.length > st.n ? `<button type="button" class="btn" data-lmore>Show more (${(list.length - st.n).toLocaleString()} more)</button>` : ''}`;
  }
  function thingsHtml() {
    const kinds = {}; for (const t of st.things) kinds[t.kind] = (kinds[t.kind] || 0) + 1;
    return `<div class="ln-split"><div class="ln-side"><input class="qin" id="lnQ" type="search" value="${esc(st.q)}" maxlength="300" spellcheck="false" placeholder="Name, or source:clarity -is:gap" aria-label="Search everything in the game data">
      <label class="rsel"><span>Kind</span><select id="lnKind"><option value="">Everything (${st.things.length.toLocaleString()})</option>${Object.keys(kinds).sort().map(k => `<option value="${esc(k)}"${k === st.kind ? ' selected' : ''}>${esc(k[0].toUpperCase() + k.slice(1))} (${kinds[k]})</option>`).join('')}</select></label>
      <details class="ln-help"><summary>Search filters</summary><p><code>name:</code> <code>kind:</code> <code>source:</code> <code>element:</code> <code>class:</code> <code>set:</code> <code>artifact:</code></p><p><code>is:gap</code> missing data, <code>is:uncurated</code>, <code>is:skipped</code>, <code>is:commented</code>, <code>is:perk</code>, <code>is:subclass</code></p><p><code>-</code> excludes, <code>or</code>, <code>"quotes"</code> and <code>( )</code> work as in the Vault.</p></details>
      <div id="lnList">${listHtml()}</div></div><div class="ln-det" id="lnDet"></div></div>`;
  }
  function sourcesHtml() {
    const X = st.ix, L = { used: 'Used', registered: 'Not used yet', runtime: 'Read while Ghost runs', reference: 'Method or format only', retired: 'No longer used' }, r = st.store.r;
    return `<p class="ln-lead">Tick a source to ask for a refresh, or paste a new link for it. Export the request from the Comments tab and hand the file to Claude.</p><div class="ln-act"><button type="button" class="btn small" data-wall>Ask to refresh every source in use</button></div>
      ${X.srcOrder.map(id => { const s = X.src[id], facts = Object.entries(s.snap || {}).filter(([k]) => !['fetched', 'date'].includes(k)).map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${typeof v === 'number' ? v.toLocaleString() : v}`);
        const can = ['used', 'registered'].includes(s.status) && !['curated', 'art'].includes(s.kind), n = st.things.filter(t => t.src.includes(id)).length;
        return `<article class="ln-src" data-src="${esc(id)}"><h3>${esc(s.n)} <small>${esc(s.by)}</small></h3><p class="ln-cap">${esc(L[s.status] || s.status)}${age(s) ? ` · last read ${age(s)}` : ''}${n ? ` · ${n.toLocaleString()} things` : ''} ${ext(s.url, 'Open source')}</p>
          <ul>${s.supplies.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${s.planned ? `<p>Planned: ${esc(s.planned)}</p>` : ''}
          <details><summary>Credit, license and snapshot</summary><p>${esc(s.credit)}</p><p>${esc(s.license)}</p>${facts.length ? `<p>${esc(facts.join(' · '))}</p>` : ''}<p>${esc(s.refresh)}</p></details>
          ${s.tabs ? `<details><summary>${s.tabs.used.length} tabs read, ${s.tabs.unused.length} not read</summary><table class="ln-tab"><tbody>${[...s.tabs.used.map(t => [t, 1]), ...s.tabs.unused.map(t => [t, 0])].map(([t, u]) => `<tr><th scope="row">${esc(t)}</th><td>${u ? 'Read' : 'Not read'}</td><td>${esc(s.tabUse?.[t] || '')}</td></tr>`).join('')}</tbody></table></details>` : ''}
          ${can ? `<div class="ln-req"><label class="rchk"><input type="checkbox" data-want${r.want.includes(id) ? ' checked' : ''}> Refresh this source</label><label>New link<input class="qin" type="url" data-link value="${esc(r.links[id] || '')}" maxlength="500" placeholder="https://…" spellcheck="false"></label></div>` : ''}</article>`; }).join('')}`;
  }
  const CAT_L = { gap: 'missing', old: 'old gear', basic: 'basic gear', expected: 'not covered by that source' };
  function healthHtml() {
    const H = st.health, X = st.ix;
    const rows = Object.entries(H.gaps).map(([k, g]) => { const ids = g.ids.filter((_, i) => st.all || g.cat[i] === 'gap'); const by = {}; for (const id of ids) { const t = st.byId.get(id); if (t) (by[t.kind] ||= []).push(t); }
      const other = Object.entries(CAT_L).filter(([c]) => c !== 'gap').map(([c, l]) => [g.cat.filter(x => x === c).length, l]).filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(', ');
      return `<details class="ln-src"><summary><b>${esc(g.why)}</b> <span>${g.open} missing</span>${other ? ` <small>${esc(other)}</small>` : ''}</summary>${Object.entries(by).map(([kind, l]) => `<h4>${esc(kind)} <small>${l.length}</small></h4><p>${l.map(t => thingBtn(t.id, t.n)).join(', ')}</p>`).join('') || '<p class="ln-none">Nothing is missing here.</p>'}</details>`; }).join('') + (H.skipped?.ids?.length ? `<details class="ln-src"><summary><b>Skipped on purpose</b> <span>${H.skipped.ids.length}</span> <small>${esc(H.skipped.why)}</small></summary><p>${H.skipped.ids.map(id => st.byId.get(id)).filter(Boolean).map(t => thingBtn(t.id, t.n)).join(', ')}</p></details>` : '');
    const dated = X.srcOrder.map(id => X.src[id]).filter(s => snapDate(s)).sort((a, b) => snapDate(a).localeCompare(snapDate(b)));
    const errs = H.check?.errors || [], total = Object.values(H.check?.total || {}).reduce((a, b) => a + b, 0), cov = Object.values(H.check?.covered || {}).reduce((a, b) => a + b, 0);
    return `<section><h3>Quotes</h3>${H.quotes.length ? `<p>${H.quotes.length} curated quotes no longer match their source text.</p><table class="ln-tab"><tbody>${H.quotes.slice(0, 200).map(q => `<tr>${q.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>Every curated quote still matches its source text.</p>'}
      ${errs.length ? `<ul>${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : `<p>The curation check has no errors. ${cov.toLocaleString()} of ${total.toLocaleString()} pieces are reviewed or skipped on purpose.</p>`}</section>
      <section><h3>Missing data</h3><label class="rchk"><input type="checkbox" id="lnAll"${st.all ? ' checked' : ''}> Also list old gear, basic gear and things a source never covers</label>${rows}</section>
      <section><h3>Last read</h3><table class="ln-tab"><tbody>${dated.map(s => `<tr><th scope="row">${esc(s.n)}</th><td>${age(s)}</td></tr>`).join('')}</tbody></table><p class="ln-cap">Built ${esc(X.built)}${X.curated ? `, curated entries updated ${esc(X.curated)}` : ''}, for game version ${esc(X.v)}. A monthly check on GitHub opens an issue when a source has changed.</p></section>`;
  }
  const nReq = () => new Set([...st.store.r.want, ...Object.keys(st.store.r.links)]).size;
  function commentsHtml() {
    const c = st.store.c, r = nReq(), names = [...new Set([...st.store.r.want, ...Object.keys(st.store.r.links)])];
    if (!c.length && !r) return '<div class="empty"><b>No comments yet</b><span>Press Comment on any source entry, or ask for a refresh in the Sources tab. They wait here until you export them.</span></div>';
    return `<p class="ln-lead">Export this file and attach it in a chat with Claude to have the changes made. Comments stay in this browser until you delete them.</p><div class="ln-act"><button type="button" class="btn primary" data-exp>Export for Claude</button><button type="button" class="btn" data-copy>Copy as text</button><button type="button" class="btn warn" data-clear>Delete all</button></div>
      ${r ? `<section><h3>Refresh requests</h3><ul>${names.map(s => `<li>${esc(st.ix.src[s]?.n || s)}${st.store.r.links[s] ? ` <small>new link: ${esc(st.store.r.links[s])}</small>` : ''}</li>`).join('')}</ul></section>` : ''}${c.length ? `<section><h3>Comments</h3>${c.map(x => commentHtml(x, true)).join('')}</section>` : ''}`;
  }
  const TABS = { things: ['Search', thingsHtml], sources: ['Sources', sourcesHtml], health: ['Health', healthHtml], comments: ['Comments', commentsHtml] };
  function tabs() { const el = $('#lnTabs'); if (!el) return; const n = st.store.c.length + nReq(); el.innerHTML = Object.entries(TABS).map(([k, [l]]) => `<button type="button" class="tab${st.tab === k ? ' on' : ''}" data-ltab="${k}" role="tab" aria-selected="${st.tab === k}">${l}${k === 'comments' && n ? ` (${n})` : ''}</button>`).join(''); }
  function body() {
    tabs(); const b = $('#lnBody'); if (!b) return; b.className = 'ln-body t-' + st.tab; b.innerHTML = TABS[st.tab][1]();
    if (st.tab === 'things') renderDetail();
  }
  async function render() {
    if (!allowed()) return;
    const v = $('#lineage');
    if (!location.hash.startsWith('#lineage')) setHash('#lineage');
    v.innerHTML = `<div class="band slim"><div class="band-row"><div><h1>Data Lineage</h1><p>Where everything Ghost says comes from. Only you see this page.</p></div><button class="btn" id="lnClose">Close</button></div><div class="blist" role="tablist" id="lnTabs"></div></div><div id="lnBody" class="ln-body"><div class="empty"><b>Loading the lineage data</b></div></div>`;
    $('#lnClose').onclick = () => setView(st.back === 'lineage' ? 'vault' : st.back);
    try { await load(); } catch { if (allowed() && VIEW === 'lineage') { $('#lnBody').innerHTML = '<div class="empty"><b>Couldn’t load the lineage data</b><span>Check your connection, then try again.</span><button type="button" class="btn" data-retry>Try again</button></div>'; } return; }
    if (allowed() && VIEW === 'lineage') body();
  }
  function pick(id) { if (!st.byId.has(id)) return; st.id = id; if (st.tab !== 'things') { st.tab = 'things'; st.q = ''; st.kind = ''; body(); } else { $('#lnList').querySelectorAll('.ln-row').forEach(r => r.classList.toggle('on', r.dataset.lid === id)); renderDetail(); } }
  async function download() {
    const at = new Date().toISOString().slice(0, 10), a = document.createElement('a'), url = URL.createObjectURL(new Blob([Lineage.exportJson(st.store, st.ix, at)], { type: 'application/json' }));
    a.href = url; a.download = `ghost-data-comments-${at}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  // one set of listeners on the view; everything inside is redrawn freely
  const V = $('#lineage'); let qt;
  V.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.ltab) { st.tab = d.ltab; body(); $('#lnTabs .on')?.focus(); }
    else if (d.lid) pick(d.lid);
    else if (d.own) openItem(d.own);
    else if ('lmore' in d) { st.n += 200; $('#lnList').innerHTML = listHtml(); }
    else if ('retry' in d) render();
    else if (d.cdel) { st.store.c = st.store.c.filter(c => c.id !== d.cdel); save(); if (st.tab === 'comments') body(); else { b.closest('.ln-c').remove(); tabs(); } }
    else if ('wall' in d) { st.store.r.want = st.ix.srcOrder.filter(s => st.ix.src[s].status === 'used' && !['curated', 'art'].includes(st.ix.src[s].kind)); save(); body(); toast('Every source is on the request. Export it from the Comments tab.'); }
    else if ('exp' in d) download();
    else if ('copy' in d) { try { await navigator.clipboard.writeText(Lineage.exportJson(st.store, st.ix, new Date().toISOString().slice(0, 10))); toast('Copied.'); } catch { toast('Copy was blocked. Use Export for Claude instead.'); } }
    else if ('clear' in d) { modal('<h2>Delete all comments?</h2><p>This removes every comment and refresh request from this browser. Export them first if you still need them.</p><div class="msheet"><button class="btn warn" id="lnClr">Delete all</button><button class="btn" data-close>Cancel</button></div>'); $('#lnClr').onclick = () => { st.store = Lineage.clean(null); save(); closeModal(); body(); }; }
  });
  V.addEventListener('input', e => { if (e.target.id !== 'lnQ') return; clearTimeout(qt); qt = setTimeout(() => { st.q = e.target.value.slice(0, 300); st.n = 120; const l = $('#lnList'); if (l) l.innerHTML = listHtml(); }, 150); });
  V.addEventListener('change', e => {
    const t = e.target, src = t.closest('[data-src]')?.dataset.src, r = st.store.r;
    if (t.id === 'lnKind') { st.kind = t.value; st.n = 120; $('#lnList').innerHTML = listHtml(); }
    else if (t.id === 'lnAll') { st.all = t.checked; body(); }
    else if (src && 'want' in t.dataset) { r.want = r.want.filter(x => x !== src); if (t.checked) r.want.push(src); save(); tabs(); }
    else if (src && 'link' in t.dataset) { const u = t.value.trim(); if (u && !Lineage.okUrl(u)) { toast('That isn’t an https link, so it wasn’t saved.', 4000); return; } if (u) r.links[src] = u; else delete r.links[src]; save(); tabs(); }
  });
  PC.addEventListener('change', gate); setInterval(gate, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) gate(); });
  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#lineage')) return; if (allowed()) fromHash(); else gate(); });
  return { gate, allowed, render, leave };
})();

// ===== Vault Sorter core (pure logic, no DOM) =====
const Core = (() => {
  // ---------- CSV ----------
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = []; let row = []; let f = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
      } else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    if (!rows.length) return [];
    const head = rows[0].map(h => h.trim());
    return rows.slice(1).map(r => { const o = {}; head.forEach((h, i) => { o[h] = r[i] ?? ''; }); return o; });
  }
  // Spreadsheet formula injection guard: a cell starting with = + - @ (or tab / CR) gets a leading ',
  // the same rule DIM's own export uses (PapaParse escapeFormulae). `guard` lists the columns it applies to.
  const FORMULA_START = /^[=+\-@\t\r]/;
  function csvCell(v, guard) {
    v = v == null ? '' : String(v);
    if (guard && FORMULA_START.test(v)) v = "'" + v;
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function toCSV(headers, rows, guardCols = headers) {
    const g = new Set(guardCols);
    return [headers.map(h => csvCell(h, true)).join(','), ...rows.map(r => headers.map(h => csvCell(r[h], g.has(h))).join(','))].join('\r\n');
  }

  // ---------- untrusted input limits ----------
  const LIMITS = { csvBytes: 25 * 1024 * 1024, csvRows: 20000, csvCols: 600, cell: 20000 };
  const ID_RE = /^\d{1,20}$/;

  // ---------- HTML / CSS sanitizer for Clarity + Data Compendium text (strict allowlist) ----------
  // The reference text is rendered as markup to keep its colours and formatting. It is untrusted, so it is
  // re-serialised from scratch: only <div> <span> <br>, only the class names those sources use, and a plain
  // title on <span>. Every other tag is dropped (its text kept, except inside script/style-like elements),
  // every other attribute is dropped, and stray < > & become entities.
  const SAN_TAGS = new Set(['div', 'span', 'br']);
  const SAN_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'textarea', 'title', 'xmp', 'svg', 'math', 'select', 'option', 'frameset', 'frame', 'noembed', 'plaintext']);
  const SAN_CLASS = /^(cl-[A-Za-z]{1,32}|d\d{1,4})$/;
  const escAmp = s => s.replace(/&(?!(?:[a-zA-Z]{2,10}|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/g, '&amp;');
  const escText = s => escAmp(s).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escAttr = s => s.replace(/&/g, '&amp;').replace(/[<>"']/g, c => ({ '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const decodeAttr = s => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const TAG_RE = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/;
  const ATTR_RE = /([^\s"'<>\/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
  const sanCache = new Map();
  function sanitizeHtml(html) {
    if (html == null) return '';
    html = String(html);
    const hit = sanCache.get(html); if (hit !== undefined) return hit;
    let out = '', i = 0, drop = null; const open = [];
    while (i < html.length) {
      const lt = html.indexOf('<', i);
      const text = html.slice(i, lt < 0 ? html.length : lt);
      if (!drop && text) out += escText(text);
      if (lt < 0) break;
      // comment markers written as \x3c / \x3e: this file is inlined into a script tag, and a literal comment
      // opener/closer there can be cut out by hosts that strip HTML comments (the artifact host did: "Core is not defined")
      if (html.startsWith('\x3c!--', lt)) { const e = html.indexOf('--\x3e', lt + 4); i = e < 0 ? html.length : e + 3; continue; }
      const m = TAG_RE.exec(html.slice(lt));
      if (!m) { if (!drop) out += '&lt;'; i = lt + 1; continue; }
      i = lt + m[0].length;
      const close = !!m[1], tag = m[2].toLowerCase();
      if (drop) { if (close && tag === drop) drop = null; continue; }
      if (SAN_DROP.has(tag)) { if (!close && !m[4]) drop = tag; continue; }
      if (!SAN_TAGS.has(tag)) continue;
      if (tag === 'br') { if (!close) out += '<br>'; continue; }
      if (close) { const k = open.lastIndexOf(tag); if (k < 0) continue; while (open.length > k) out += `</${open.pop()}>`; continue; }
      let attrs = '';
      for (const a of m[3].matchAll(ATTR_RE)) {
        const name = a[1].toLowerCase(); let val = a[2] ?? ''; if (/^["']/.test(val)) val = val.slice(1, -1);
        val = decodeAttr(val);
        if (name === 'class') { const cls = val.split(/\s+/).filter(c => SAN_CLASS.test(c)); if (cls.length) attrs += ` class="${cls.join(' ')}"`; }
        else if (name === 'title' && tag === 'span') attrs += ` title="${escAttr(val)}"`;
      }
      out += `<${tag}${attrs}>`; open.push(tag);
    }
    while (open.length) out += `</${open.pop()}>`;
    if (sanCache.size < 20000) sanCache.set(html, out);
    return out;
  }
  // Compendium cell styles become CSS classes; only these properties and plain values survive.
  const CSS_OK = {
    'color': /^#[0-9a-fA-F]{3,8}$/, 'background-color': /^#[0-9a-fA-F]{3,8}$/,
    'font-weight': /^(normal|bold|[1-9]00)$/, 'font-style': /^(normal|italic)$/,
    'text-decoration': /^(none|underline|line-through)( (underline|line-through))?$/,
  };
  function sanitizeCss(decls) {
    return String(decls ?? '').split(';').map(d => {
      const k = d.indexOf(':'); if (k < 0) return '';
      const p = d.slice(0, k).trim().toLowerCase(), v = d.slice(k + 1).trim();
      return CSS_OK[p]?.test(v) ? `${p}:${v}` : '';
    }).filter(Boolean).join(';');
  }

  // ---------- normalise ----------
  const META = new Set(['Name','Hash','Id','Tag','Rarity','Tier','Type','Source','Equippable','Category','Element','Ammo','Power','Light','Energy Capacity','Archetype','Tertiary Stat','Tuning Stat','Masterwork Type','Masterwork Tier','Owner','Locked','Equipped','Featured','Holofoil','Year','Season','Event','Crafted','Crafted Level','Kill Tracker','Foundry','Seasonal Mod','Loadouts','Notes','% Quality','% Leveled','DTR Rating','# of Reviews']);
  const unesc = v => (typeof v === 'string' && /^'[=+\-@\t\r]/.test(v)) ? v.slice(1) : (v ?? '');
  const num = v => { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? null : n; };
  const bool = v => /^(true|yes|crafted|1)$/i.test(String(v).trim());
  // memoized: the build search asks for the same few thousand names millions of times
  const NORM = new Map(), normNew = s => String(s ?? '').toLowerCase().replace(/^enhanced\s+/, '').replace(/[^a-z0-9]/g, '');
  const norm = s => { if (typeof s !== 'string') return normNew(s); let r = NORM.get(s); if (r === undefined) { if (NORM.size > 20000) NORM.clear(); NORM.set(s, r = normNew(s)); } return r; };
  const JUNK_PERK = /(shader|ornament|combat flair|empty .*socket|tracker|memento|^default |deepsight|weapon level boost|change frame|^upgrade armor)/i;

  function rowToItem(r, kindHint) {
    r = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, unesc(v)]));
    const id = String(r.Id || '').replace(/["']/g, '').trim();
    if (!ID_RE.test(id)) return null;   // DIM instance ids are digit strings; anything else is not an item row
    const stats = {}, base = {}, perks = [];
    for (const [k, v] of Object.entries(r)) {
      if (/^Perks \d+$/.test(k)) {
        if (v) { const sel = v.endsWith('*'); const n = sel ? v.slice(0, -1) : v; perks.push({ n, s: sel ? 1 : 0, j: JUNK_PERK.test(n) ? 1 : 0 }); }
      } else if (!META.has(k) && v !== '') {
        const n = num(v); if (n === null) continue;
        const m = k.match(/^(.*) \(Base\)$/);
        if (m) base[m[1]] = n; else stats[k] = n;
      }
    }
    let kind = kindHint;
    if (!kind) kind = ('Impact' in r || 'ROF' in r || 'Ammo' in r || r.Element) ? 'weapon' : (('Health' in r || 'Total' in r) ? 'armor' : 'other');
    const tierN = num(r.Tier);
    return {
      id, hash: String(r.Hash || '').replace(/\D/g, ''), name: r.Name, kind,
      tag: (r.Tag || '').toLowerCase(), notes: r.Notes || '',
      rarity: r.Rarity || '', tier: tierN, type: r.Type || '', source: r.Source || '',
      equippable: r.Equippable || '', category: r.Category || '', element: r.Element || '',
      ammo: r.Ammo || '', power: num(r.Power ?? r.Light), energy: num(r['Energy Capacity']),
      frame: r.Archetype || '', tertiary: r['Tertiary Stat'] || '', tuning: r['Tuning Stat'] || '',
      mwType: r['Masterwork Type'] || '', mwTier: num(r['Masterwork Tier']), owner: r.Owner || '',
      locked: bool(r.Locked), equipped: bool(r.Equipped), featured: bool(r.Featured), holofoil: bool(r.Holofoil),
      year: num(r.Year), season: num(r.Season), event: r.Event || '', crafted: bool(r.Crafted),
      level: num(r['Crafted Level']), kills: num(r['Kill Tracker']), foundry: r.Foundry || '',
      loadouts: r.Loadouts || '', stats, base, perks,
    };
  }
  function detectKind(rows) {
    const h = rows[0] ? Object.keys(rows[0]) : [];
    if (h.includes('Impact') || h.includes('ROF') || h.includes('Element') || h.includes('Ammo')) return 'weapon';
    if (h.includes('Health') || h.includes('Grenade') || h.includes('Mobility') || h.includes('Energy Capacity')) return 'armor';
    return 'other';
  }
  function parseDimCsv(text) {
    if (typeof text !== 'string') throw new Error('Could not read this file as text.');
    if (text.length > LIMITS.csvBytes) throw new Error(`The file is larger than ${LIMITS.csvBytes / 1048576} MB, so it was not loaded.`);
    const rows = parseCSV(text);
    if (!rows.length) throw new Error('The file is empty.');
    if (rows.length > LIMITS.csvRows) throw new Error(`The file has more than ${LIMITS.csvRows} rows, so it was not loaded.`);
    const h = Object.keys(rows[0]);
    if (h.length > LIMITS.csvCols) throw new Error(`The file has more than ${LIMITS.csvCols} columns, so it was not loaded.`);
    if (rows.some(r => Object.values(r).some(v => v.length > LIMITS.cell))) throw new Error('A cell in this file is too long for a DIM export, so it was not loaded.');
    if (!h.includes('Id') || !h.includes('Hash') || !h.includes('Name')) throw new Error('This does not look like a DIM spreadsheet export (missing Name / Hash / Id columns).');
    const kind = detectKind(rows);
    return { kind, items: rows.map(r => rowToItem(r, kind)).filter(Boolean) };
  }

  // ---------- Bungie API profile -> the same item objects rowToItem builds (hosted build, GHOST_PLAN A5) ----------
  // resp: the Response of Destiny2/{type}/Profile/{id}/ with components 100,102,200,201,205,300,304,305,310.
  // ad: data/api-defs.json (tools/build-api-defs.mjs). Everything from the API is untrusted: ids must be digit
  // strings, hashes digits only, names come from our own defs table (never from the response), numbers are coerced.
  const API_ELEMENT = { 1: 'Kinetic', 2: 'Arc', 3: 'Solar', 4: 'Void', 6: 'Stasis', 7: 'Strand' };
  const API_AMMO = { 1: 'primary', 2: 'special', 3: 'heavy' };
  const API_SLOT = { 1498876634: 'KineticSlot', 2465295065: 'EnergySlot', 953998645: 'PowerSlot' };
  const API_CLASS = { 0: 'Titan', 1: 'Hunter', 2: 'Warlock' };
  const ARMOR_STATS = ['Weapons', 'Health', 'Class', 'Grenade', 'Super', 'Melee'];
  function apiToItems(resp, ad) {
    if (!resp || typeof resp !== 'object' || !ad?.i) throw new Error('Bungie returned an unexpected profile.');
    const comp = resp.itemComponents || {};
    const inst = comp.instances?.data || {}, st = comp.stats?.data || {}, so = comp.sockets?.data || {}, rp = comp.reusablePlugs?.data || {};
    const chars = resp.characters?.data || {}; const chars0 = () => chars;
    const clsOf = cid => API_CLASS[chars[cid]?.classType] || 'Character';
    const n = v => (typeof v === 'number' && isFinite(v) ? v : null);
    const plugName = h => ad.p?.[String(h)]?.[0] || '';
    const plugCat = h => ad.p?.[String(h)]?.[1] || '';
    const raw = [];
    // catalyst triumphs (component 900): [obtained?, progress, goal], or null when Bungie sent nothing for it. A triumph
    // still "obscured" (state bit 8) isn't found yet. One is counted per character: the furthest one speaks for all.
    const recs = [resp.profileRecords?.data?.records, ...Object.values(resp.characterRecords?.data || {}).map(c => c?.records)].filter(r => r && typeof r === 'object');
    const catRec = h => {
      const rec = ad.cr?.[h]; if (!rec) return null; let best = null;
      for (const r of recs) {
        const x = r[rec[0]]; const s = n(x?.state); if (s == null) continue;
        const o = (Array.isArray(x.objectives) ? x.objectives : []).find(q => n(q?.completionValue) > 0);
        const got = s & 8 ? 0 : 1, goal = o ? Math.round(o.completionValue) : 0, done = !(s & 4) ? goal : o ? Math.max(0, Math.min(goal, Math.round(n(o.progress) || 0))) : 0;
        if (!best || got > best[0] || got === best[0] && done > best[1]) best = [got, done, goal];
      }
      return best;
    };
    for (const it of resp.profileInventory?.data?.items || []) raw.push([it, 'Vault', false, '']);
    for (const [cid, inv] of Object.entries(resp.characterInventories?.data || {})) for (const it of inv?.items || []) raw.push([it, clsOf(cid), false, cid]);
    for (const [cid, inv] of Object.entries(resp.characterEquipment?.data || {})) for (const it of inv?.items || []) raw.push([it, clsOf(cid), true, cid]);
    const weapons = [], armor = [], subs = [], arts = [];
    for (const [r, owner, equipped, cid0] of raw) {
      const id = String(r?.itemInstanceId ?? ''); if (!ID_RE.test(id)) continue;
      const hash = String(r.itemHash ?? '').replace(/\D/g, '');
      // subclasses and artifacts on a character: their inserted plugs per socket, so Ghost can equip a build's setup
      if (ad.c?.[hash] || ad.a?.[hash]) {
        const sk = so[id]?.sockets;
        if (ID_RE.test(String(cid0)) && Array.isArray(sk)) (ad.c?.[hash] ? subs : arts).push({ id, hash: +hash, cid: String(cid0), eq: !!equipped, plugs: sk.map(x => /^\d{1,10}$/.test(String(x?.plugHash ?? '')) ? +x.plugHash : 0) });
        continue;
      }
      const def = ad.i[hash]; if (!def) continue;
      const [name, k, type, rarity, ammoT, bucket, classType, perkSockets] = def;
      const rollIdx = new Set(Array.isArray(perkSockets) ? perkSockets : []);
      const kind = k === 'w' ? 'weapon' : 'armor';
      const ins = inst[id] || {}; const state = n(r.state) || 0;
      // perks: socket by socket, every option the item can switch to, the inserted one marked (like DIM's Perks N)
      const perks = []; let frame = '', mwType = '', mwTier = null; const aBase = {}; let tuned = '';
      const sockets = Array.isArray(so[id]?.sockets) ? so[id].sockets : [];
      const opts = rp[id]?.plugs || {};
      sockets.forEach((s, i) => {
        if (!s || s.isVisible === false) return;
        // only perk sockets list the roll's other options; mods, masterwork and the rest show what's inserted
        const cur = String(s.plugHash ?? ''); const list = rollIdx.has(i) && Array.isArray(opts[i]) ? opts[i].map(o => String(o?.plugItemHash ?? '')) : [];
        if (cur && !list.includes(cur)) list.unshift(cur);
        for (const h of list) {
          const pn = plugName(h); if (!pn) continue;
          // si / h: the socket index and plug hash, so Ghost can switch perks and mods through Bungie (src: 'api' only)
          const pc = plugCat(h);
          perks.push({ n: pn, s: h === cur ? 1 : 0, j: JUNK_PERK.test(pn) ? 1 : 0, si: i, h: /^\d{1,10}$/.test(h) ? +h : 0, ...(/^a[hacglx]$/.test(pc) ? { ac: pc } : {}), ...(rollIdx.has(i) ? { roll: 1 } : {}) });
        }
        const cat = plugCat(cur), cn = plugName(cur);
        // Armor 3.0: the stat-roll plugs give the piece's base stats; the tuning socket's options name its Tuned stat
        if (kind === 'armor') for (const [sn, v] of Object.entries(ad.as?.[cur] || {})) aBase[sn] = (aBase[sn] || 0) + v;
        // the copy's own tuning options (component 310): one "+Stat" = its Tuned stat; several = it takes any tuning
        // mod (some legendary copies do, like exotics; 2026-11-29, Triumphal Anthem Gloves)
        if (kind === 'armor' && cat === 'u' && Array.isArray(opts[i])) { const ups = new Set(); for (const o of opts[i]) { if (o?.canInsert === false || o?.enabled === false) continue; const m = plugName(String(o?.plugItemHash ?? '')).match(/^\+(\w+) \//); if (m) ups.add(m[1]); }
          if (ups.size === 1) tuned = [...ups][0]; else if (ups.size > 1) tuned = 'Any'; }
        if (!frame && cn && (cat === 'i' && kind === 'weapon' || cat === 'r' && kind === 'armor')) frame = cn;
        if (cat === 'm' && cn) {
          const m = cn.match(/^Tier (\d+): (.+)$/) || cn.match(/^Masterworked: (.+)$/);
          if (m) { mwType = m[2] || m[1]; mwTier = m[2] ? +m[1] : 10; }
        }
      });
      const stats = {};
      for (const [sh, sv] of Object.entries(st[id]?.stats || {})) { const sn = ad.s?.[sh]; const v = n(sv?.value); if (sn && v != null) stats[sn] = v; }
      let tertiary = ''; 
      if (kind === 'armor') {
        const vals = ARMOR_STATS.filter(s => s in stats);
        if (vals.length) stats.Total = vals.reduce((a, s) => a + stats[s], 0);
        // Armor 3.0: archetype sets the top two stats; the third-highest rolled stat is the tertiary
        const ranked = vals.filter(s => stats[s] > 0).sort((a, b) => stats[b] - stats[a]);
        tertiary = (ranked[2] || '').toLowerCase();
      }
      const item = {
        id, hash, name, kind, tag: '', notes: '', rarity, tier: n(ins.gearTier), type, source: '',
        equippable: kind === 'armor' ? (API_CLASS[classType] || '') : '', category: kind === 'weapon' ? (API_SLOT[bucket] || '') : '',
        element: kind === 'weapon' ? (API_ELEMENT[ins.damageType] || '') : '', ammo: kind === 'weapon' ? (API_AMMO[ammoT] || '') : '',
        power: n(ins.primaryStat?.value), energy: n(ins.energy?.energyCapacity), frame, tertiary, tuning: tuned,
        mwType, mwTier, owner, locked: !!(state & 1), equipped, featured: false, holofoil: false,
        year: null, season: null, event: '', crafted: !!(state & 8), level: null, kills: null, foundry: '', loadouts: '',
        stats, base: Object.keys(aBase).length ? Object.fromEntries(ARMOR_STATS.map(k => [k, aBase[k] || 0])) : {}, perks, src: 'api', cid: ID_RE.test(String(cid0)) ? String(cid0) : '', bucket: Number(bucket) || 0,
      };
      if (kind === 'weapon') { const cr = catRec(hash); if (cr) item.catr = cr; }
      (kind === 'weapon' ? weapons : armor).push(item);
    }
    // the account's characters (id + class), for equip / transfer actions
    const charList = Object.entries(chars0()).map(([id, c]) => ({ id, cls: API_CLASS[c?.classType] || '' })).filter(c => ID_RE.test(c.id) && c.cls);
    return { weapons, armor, chars: charList, subs, arts };
  }

  // ---------- reference data (data/defs.json, built by tools/build-defs.mjs) ----------
  // Adds the intrinsic breaker (exotics only; from Bungie's manifest) and fills a missing ammo type.
  const AMMO_NAMES = { 1: 'Primary', 2: 'Special', 3: 'Heavy' };
  const AMMO_ORDER = { primary: 1, special: 2, heavy: 3 };
  const BREAKER_NAMES = { 1: 'Shield Piercing', 2: 'Disruption', 3: 'Stagger' };
  const BREAKER_ALIAS = { shieldpiercing: 1, piercing: 1, shield: 1, barrier: 1, antibarrier: 1, ab: 1, disruption: 2, disrupt: 2, overload: 2, ol: 2, stagger: 3, unstoppable: 3, us: 3 };
  // Update 9.7.0 ("Anti-Champion 2.0"): artifact anti-champion mods are gone; every weapon has an intrinsic
  // breaker from its archetype. Specific archetypes first (frame keyword + weapon type), then the base frames.
  // 1 Shield Piercing (Barrier), 2 Disruption (Overload), 3 Stagger (Unstoppable)
  const ARCH_EXC = [
    [/support/, /autorifle/, 2], [/adaptiveburst/, /linearfusion/, 1], [/areadenial/, /grenadelauncher/, 2],
    [/doublefire/, /grenadelauncher/, 3], [/micromissile/, /grenadelauncher/, 3], [/compressedwave/, /grenadelauncher/, 3],
    [/wave/, /grenadelauncher/, 3], [/heavyburst/, /handcannon/, 3], [/spreadshot/, /handcannon/, 2],
    [/aggressiveburst/, /submachinegun|pulserifle/, 3], [/heavyburst/, /pulserifle/, 3], [/legacypr55|pr55/, /pulserifle/, 1],
    [/rocketassisted/, /pulserifle|sidearm/, 3], [/disruption/, /sniperrifle/, 1], [/caster/, /sword/, 1],
    [/vortex/, /sword/, 2], [/wave/, /sword/, 3], [/dynamicheat|balancedheat/, /./, 2],
  ];
  const ARCH_BASE = [[/aggressive|highimpact/, 3], [/precision|adaptive/, 1], [/lightweight|rapidfire/, 2]];
  function archetypeBreaker(frame, type) {
    const f = norm(frame), t = norm(type); if (!f) return 0;
    for (const [fr, ty, b] of ARCH_EXC) if (fr.test(f) && ty.test(t)) return b;
    for (const [fr, b] of ARCH_BASE) if (fr.test(f)) return b;
    return 0;
  }
  // it.breaker    = intrinsic breaker: the exotic's own (Bungie breakerType / intrinsic perk text), else its archetype's
  // it.breakerSrc = 'exotic' | 'archetype'
  // it.set        = armor set name (Bungie equipable item set)
  function applyDefs(items, defs) {
    for (const it of items) {
      it.breaker = ''; it.breakerSrc = ''; it.abreaker = ''; it.abreakerSrc = ''; it.set = '';
      if (!defs) continue;
      // shaders, ornaments, trackers, mementos: never shown as sockets
      defs._cos ||= new Set(defs.cos || []);
      for (const p of it.perks) if (defs._cos.has(norm(p.n))) p.j = 1;
      if (it.kind === 'armor') { const s = defs.sets?.[defs.as?.[it.hash]]; if (s) it.set = s.n; continue; }
      if (it.kind !== 'weapon') continue;
      if (!it.ammo && defs.wa?.[it.hash]) it.ammo = AMMO_NAMES[defs.wa[it.hash]] || '';
      // Bungie's own per-weapon value (champion perk on the intrinsic plug) first; then the same intrinsic on other
      // weapons; only for weapons newer than this data snapshot fall back to the 9.7.0 archetype table
      let b = defs.wb?.[it.hash], src = 'bungie';
      if (!b) b = defs.fb?.[norm(it.frame)];
      if (!b) { b = archetypeBreaker(it.frame, it.type); src = 'rule'; }
      if (b) { it.breaker = (defs.breakers?.[b]) || BREAKER_NAMES[b] || ''; it.breakerSrc = src; it.breakerArch = it.frame; }
    }
  }
  const breakerId = name => BREAKER_ALIAS[norm(name)] ?? null;
  const anyBreaker = it => it.breaker || it.abreaker || '';
  // Plug definition for a name, respecting the item kind: armor-only plugs (archetypes, armor mods) never apply to
  // weapons and weapon-only plugs never to armor (e.g. "Demolitionist" is both a weapon trait and an armor archetype)
  const W_TYPES = new Set(['i', 'b', 'm', 't', 'o', 'w', 'k', 'c']), A_TYPES = new Set(['i', 'r', 'a', 'k']);
  function plugOf(name, defs, kind) {
    const k = norm(name);
    let p = (kind === 'armor' && defs?.pa?.[k]) || (kind === 'weapon' && defs?.pw?.[k]) || defs?.pi?.[k];
    if (p && kind && !(kind === 'armor' ? A_TYPES : W_TYPES).has(p[1])) p = null;
    return p || null;
  }
  // Everything known about one plug/perk name: Clarity, Data Compendium (formatted), Bungie text + socket type
  // Masterwork: the inserted masterwork plug and the exact stat bonus it adds (defs.mwp, from Bungie's investment
  // stats: "Tier 5: Reload Speed" = Reload +5). Armor 3.0 masterwork bonuses are computed by the game and aren't in
  // Bungie's plug data, so armor reports the tier only (bonus {} unless the plug itself lists stats).
  function masterwork(it, defs) {
    const p = sockets(it, defs).mw.find(x => x.s !== 0);
    if (!p && it.mwTier == null) return null;
    const st = p && defs?.mwp?.[norm(p.n)];
    return { name: p?.n || (it.mwType ? `${it.mwType} ${it.mwTier ?? ''}`.trim() : ''), tier: it.mwTier ?? null, bonus: st ? Object.fromEntries(st) : {} };
  }
  // Exotic catalyst: 'has' (inserted, with its stat bonus and effect), 'missing' (the weapon has one but it isn't
  // inserted / unlocked yet) or 'none' (no catalyst exists for this weapon). defs.cata / defs.wc, tools/build-defs.mjs.
  // A missing one also says whether the player has found it: got true / false, or null when unknown (a DIM CSV doesn't
  // say; a Bungie load does, from the catalyst's triumph), its progress [done, goal] and how to get it (defs.cr).
  function catalyst(it, defs) {
    if (it?.kind !== 'weapon' || !/exotic/i.test(it.rarity || '')) return null;
    const ins = it.perks.find(p => p.s !== 0 && defs?.cata?.[norm(p.n)]);
    if (ins) { const c = defs.cata[norm(ins.n)]; return { state: 'has', name: ins.n, bonus: Object.fromEntries(c.st || []), d: c.d || '' }; }
    const avail = defs?.wc?.[it.hash];
    if (avail || it.perks.some(p => /^empty catalyst socket$/i.test(p.n))) {
      const c = avail && defs.cata?.[norm(avail)];
      const r = Array.isArray(it.catr) ? it.catr.map(Number) : null, got = r ? r[0] === 1 : null;
      return { state: 'missing', name: avail || 'Catalyst', bonus: Object.fromEntries(c?.st || []), d: c?.d || '', got,
        prog: got && r[2] > 0 ? [Math.min(r[1] || 0, r[2]), r[2]] : null, how: got === false ? defs?.cr?.[it.hash]?.[1] || '' : '' };
    }
    return { state: 'none', name: '', bonus: {}, d: '' };
  }
  // the state in words, the same everywhere: [label, detail]
  function catalystText(c) {
    if (!c || c.state === 'none') return ['', ''];
    if (c.state === 'has') return ['Active', ''];
    if (c.got == null) return ['Not active', ''];
    if (!c.got) return ['Not obtained', c.how || ''];
    return ['Obtained, not active', c.prog ? (c.prog[0] >= c.prog[1] ? 'Objective done: apply it on the weapon in game' : `Objective ${c.prog[0].toLocaleString('en-US')} of ${c.prog[1].toLocaleString('en-US')}`) : ''];
  }
  // Intrinsics repeat names across weapon types with different effects ("Aggressive Frame" on swords, fusion
  // rifles, pulse rifles…), so a weapon's own intrinsic is looked up by its plug hash (defs.wi / defs.ih,
  // tools/build-defs.mjs). Returns the hash when `name` is that weapon's intrinsic and the name is ambiguous.
  function intrinsicHash(it, name, defs) {
    if (!it || it.kind !== 'weapon' || !defs?.wi) return null;
    const h = defs.wi[it.hash]; const e = h && defs.ih?.[h];
    return e && norm(name) === norm(e[0]) ? String(h) : null;
  }
  function perkInfo(name, defs, kind, ph) {
    if (!defs) return null;
    const ih = ph && defs.ih?.[ph];
    if (ih) return { cl: ih[2] ? { h: ih[2], ty: ih[3] || 'Intrinsic' } : null, dc: null, bd: ih[1] || '', ty: 'i', hash: Number(ph) };
    const k = norm(name); const cl = defs.cl?.[k]; let dc = defs.dc?.[k];
    if (dc?.x) dc = { h: defs.dcx?.[dc.x] || '', s: dc.s };
    const p = plugOf(name, defs, kind);
    const bd = p?.[2] || '';
    return cl || dc || bd ? { cl, dc, bd, ty: p?.[1] || '', hash: p?.[3] || null } : null;
  }
  // ---------- description text (Bungie + Clarity + Data Compendium), for keyword search ----------
  // HTML -> plain text. Tags are removed until none are left (a single pass can leave "<scr<b>ipt>" behind), and
  // entities are decoded with &amp; last, so "&amp;lt;" stays "&lt;" instead of turning into "<".
  function stripAllTags(h, sep = '') { let s = String(h || ''), p; do { p = s; s = s.replace(/<[^<>]*>/g, sep); } while (s !== p); return s; }
  const decodeEntities = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const stripTags = h => decodeEntities(stripAllTags(h, ' '));
  function descText(name, defs) {
    defs._dt ||= new Map(); const k = norm(name);
    if (defs._dt.has(k)) return defs._dt.get(k);
    const i = perkInfo(name, defs);
    const t = i ? stripTags([i.bd, i.cl?.h, i.cl?.e, i.dc?.h].join(' ')).toLowerCase() : '';
    defs._dt.set(k, t); return t;
  }
  // Keyword -> regex that also catches the word's other forms (freeze/frozen, ignite/ignition, suppress/suppression…)
  const KW = { freeze: 'freez|frozen|froze', frozen: 'freez|frozen|froze', ignition: 'ignit', ignite: 'ignit', invisible: 'invisib', invis: 'invisib', invisibility: 'invisib', radiant: 'radian', restoration: 'restor', amplified: 'amplif', amplify: 'amplif', overshield: 'overshield', weaken: 'weaken', weakened: 'weaken', unravel: 'unravel', suspend: 'suspen', suspended: 'suspen', sever: 'sever', jolt: 'jolt', blind: 'blind', scorch: 'scorch', slow: 'slow', shatter: 'shatter', volatile: 'volatil', devour: 'devour', cure: 'cure|cured|curing', tangle: 'tangle', threadling: 'threadling' };
  const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function keywordRe(v) {
    v = String(v || '').toLowerCase().trim(); if (v.length < 3) return null;
    if (KW[v]) return new RegExp(KW[v], 'i');
    let stem = v;
    if (!v.includes(' ')) for (const suf of ['ation', 'ition', 'ions', 'ion', 'ing', 'ed', 'es', 's', 'e']) if (v.length - suf.length >= 4 && v.endsWith(suf)) { stem = v.slice(0, -suf.length); break; }
    return new RegExp(reEsc(stem), 'i');
  }
  // Which parts of an item have description text matching re: its perks/mods, armor set bonus, exotic weapon notes
  function descHits(it, re, defs) {
    if (!defs || !re) return [];
    const hits = it.perks.filter(p => !p.j && re.test(descText(p.n, defs))).map(p => 'perk:' + p.n);
    const set = defs.sets?.[defs.as?.[it.hash]];
    if (set) { const ds = defs.dset?.[norm(set.n)]; if (re.test(set.p.map(x => x.n + ' ' + x.d).join(' ') + ' ' + stripTags(Object.values(ds?.p || {}).map(x => x[1]).join(' ')))) hits.push('set'); }
    const ex = /exotic/i.test(it.rarity) && defs.dcx?.[norm(it.name)];
    if (ex && re.test(stripTags(ex))) hits.push('frame');
    return hits;
  }

  // ---------- triage: an item's defining identifiers as search terms ----------
  const q = v => /[\s"]/.test(v) ? '"' + String(v).replace(/"/g, '') + '"' : v;
  function identifiers(it, defs) {
    const out = [];
    const add = (id, group, label, term, def) => out.push({ id, group, label, term, def: !!def });
    out.push({ id: 'kind', group: 'Kind', label: it.kind === 'armor' ? 'Armor' : 'Weapon', term: 'is:' + it.kind, def: true, fixed: true });
    if (it.type) add('type', it.kind === 'armor' ? 'Armor type' : 'Weapon type', it.type, 'exacttype:' + q(it.type), true);
    if (it.kind === 'armor' && it.equippable && it.equippable !== 'Any') add('class', 'Class', it.equippable, 'class:' + q(it.equippable.toLowerCase()), true);
    if (it.frame) add('frame', 'Archetype', it.frame, 'exactframe:' + q(it.frame), it.kind === 'weapon');
    if (it.kind === 'weapon' && it.element) add('element', 'Element', it.element, 'element:' + norm(it.element));
    if (it.kind === 'weapon' && it.ammo) add('ammo', 'Ammo', it.ammo, 'ammo:' + norm(it.ammo));
    if (it.breaker) add('breaker', 'Breaker', it.breaker, 'breaker:' + norm(it.breaker));
    if (it.set) add('set', 'Armor set', it.set, 'exactset:' + q(it.set));
    if (it.kind === 'armor' && it.tertiary) add('tertiary', 'Tertiary stat', it.tertiary, 'tertiary:' + q(it.tertiary));
    if (it.rarity) add('rarity', 'Rarity', it.rarity, 'is:' + norm(it.rarity));
    // equipped perks / traits (not the intrinsic, mods or masterwork)
    const sk = sockets(it, defs);
    for (const c of sk.cols) for (const p of c.perks.filter(p => p.s)) add('perk:' + p.n, c.ty === 't' ? 'Trait' : c.ty === 'o' ? 'Origin trait' : 'Perk', p.n.replace(/^Enhanced\s+/i, ''), 'exactperk:' + q(p.n.replace(/^Enhanced\s+/i, '')));
    for (const p of sk.exotic) add('perk:' + p.n, 'Exotic perk', p.n, 'exactperk:' + q(p.n));
    if (it.name) add('name', 'Name', it.name, 'exactname:' + q(it.name));
    if (it.source) add('source', 'Source', sourceName(it.source), 'exactsource:' + q(it.source));
    return out;
  }

  // Game-style socket layout from DIM's flat perk list: intrinsic, perk columns, mods.
  // Columns break when the socket type changes or a second equipped perk of the same type appears.
  const COL_TYPES = new Set(['b', 'm', 't', 'o']);
  function sockets(it, defs) {
    const out = { intrinsic: [], cols: [], mods: [], exotic: [], mw: [], catalyst: [], cfg: [] };
    let cur = null; const colPerks = [];
    // the old guess: a new column when the type changes or a second equipped perk appears
    const guess = (p, colTy) => {
      if (!cur || (colTy !== '?' && cur.ty !== '?' && colTy !== cur.ty) || (p.s && cur.perks.some(x => x.s))) { cur = { ty: colTy, perks: [] }; out.cols.push(cur); }
      cur.perks.push(p);
    };
    for (const p of it.perks) {
      if (p.j) continue;
      const ty = plugOf(p.n, defs, it.kind)?.[1] || '';
      const isIntr = ty === 'i' || norm(p.n) === norm(it.frame);
      if (it.kind === 'armor') {
        // archetype (Bulwark, Paragon…) is the intrinsic; exotic perks and Solipsism's spirits go in "exotic"
        if (ty === 'r' || norm(p.n) === norm(it.frame)) out.intrinsic.push(p);
        else if (isIntr || /^spirit of/i.test(p.n) || norm(p.n) === norm(it.name) || (!ty && /exotic/i.test(it.rarity))) out.exotic.push(p);
        else if (ty === 'k' || /masterwork/i.test(p.n)) out.mw.push(p);
        else out.mods.push(p);
        continue;
      }
      // the intrinsic comes before any perk column; a later plug that shares an intrinsic's name is a column perk
      // ("Honed Edge" is a sword blade perk and Izanagi's Burden's intrinsic)
      if (isIntr && (!colPerks.length || norm(p.n) === norm(it.frame))) { out.intrinsic.push(p); continue; }
      if (isIntr) { colPerks.push([p, '?']); continue; }
      if (ty === 'k' || /^masterwork|masterwork$|^tier \d+:/i.test(p.n)) { out.mw.push(p); continue; }
      if (ty === 'c' || /catalyst/i.test(p.n)) { out.catalyst.push(p); continue; }
      const colTy = COL_TYPES.has(ty) ? ty : (ty ? '' : '?');
      if (!colTy) { out.mods.push(p); continue; }
      colPerks.push([p, colTy]);
    }
    // perk columns: Bungie's own sockets. API items carry the socket index (si); CSV items are matched against the
    // weapon's per-column perk lists (defs.sock); only unknown weapons fall back to guessing from the flat order.
    const known = it.kind === 'weapon' && defs?.sock?.w?.[it.hash];
    if (colPerks.length && colPerks.every(([p]) => Number.isInteger(p.si))) {
      const by = new Map(); for (const [p, ty] of colPerks) { if (!by.has(p.si)) by.set(p.si, { ty, perks: [] }); const c = by.get(p.si); c.perks.push(p); if (c.ty === '?' && ty !== '?') c.ty = ty; }
      out.cols = [...by.entries()].sort((a, b) => a[0] - b[0]).map(x => x[1]);
    } else if (known) {
      const sets = known.map(ph => new Set((defs.sock.ps[ph] || []).map(i => norm(defs.sock.n[i]))));
      const cols = known.map(() => ({ ty: '?', perks: [] })); const loose = [];
      for (const [p, ty] of colPerks) {
        const k = norm(p.n.replace(/^Enhanced\s+/i, ''));
        const cand = sets.map((s, i) => s.has(k) ? i : -1).filter(i => i >= 0);
        // a perk two columns share (some traits) goes to the first of them that has no equipped perk yet
        const i = cand.find(c => !(p.s && cols[c].perks.some(x => x.s))) ?? cand[0];
        if (i == null) { loose.push([p, ty]); continue; }
        cols[i].perks.push(p); if (cols[i].ty === '?' && ty !== '?') cols[i].ty = ty;
      }
      out.cols = cols.filter(c => c.perks.length);
      for (const [p, ty] of loose) guess(p, ty);
    } else for (const [p, ty] of colPerks) guess(p, ty);
    // configurable exotics (defs.xs: Praxic Blade's Form / Blade Focus / Power Core / Crystal, Vexcalibur's Authorization
    // mod, switchable traits like Cull's Shadow's Soulfire): a choice that is a perk column gets its other options; the
    // rest leave Mods and form their own labelled groups (out.cfg), equipped first, so the panel shows what can be swapped
    for (const [label, names] of (it.kind === 'weapon' && defs?.xs?.[it.hash]) || []) {
      const ks = new Set(names.map(norm)); const opt = n => ({ n, s: 0 });
      const col = out.cols.find(c => c.perks.some(p => ks.has(norm(p.n))));
      if (col) { const have = new Set(col.perks.map(p => norm(p.n))); for (const n of names) if (!have.has(norm(n))) col.perks.push(opt(n)); continue; }
      const eq = out.mods.filter(p => ks.has(norm(p.n))); out.mods = out.mods.filter(p => !ks.has(norm(p.n)));
      const have = new Set(eq.map(p => norm(p.n)));
      if (eq.length || it.src === 'api') out.cfg.push({ label, perks: [...eq.map(p => ({ ...p, s: p.s ?? 1 })), ...names.filter(n => !have.has(norm(n))).map(opt)] });
    }
    // one entry per perk name in a column: Bungie lists the equipped plug again among the options (often as its
    // enhanced twin with the same name), which showed Quickdraw twice on Blasphemer
    for (const c of out.cols) { c.perks.sort((a, b) => b.s - a.s); const seen = new Set(); c.perks = c.perks.filter(p => { const k = norm(p.n.replace(/^Enhanced\s+/i, '')); if (seen.has(k)) return false; seen.add(k); return true; }); }
    return out;
  }

  // ---------- Ghost ratings: DIM wish lists + Aegis's Endgame Analysis + perk ratings ----------
  // Each weapon gets a PvE and a PvP score (0–100) from three parts, mixed by user-adjustable weights:
  //   perks – Ghost's perk / combo ratings (defaults shipped in data/ratings.json, personal overrides per profile)
  //   wish  – best match against the DIM community wish list (voltron.txt) rolls tagged for that mode
  //   aegis – Aegis's Endgame Analysis weapon tier (PvE only)
  // A missing part is left out and the others rescaled. rating = mean of PvE and PvP.
  const WL = { PVE: 1, PVP: 2, MKB: 4, CTRL: 8, TRASH: 16 };
  const WL_ANY = '69420'; // DIM: item=-69420 applies the roll to every item
  const TAG_TOKEN = /^(pve|pvp|m\+kb|mkb|kbm|controller)(-[\w+-]*)?$/i;
  const tagGroup = g => {
    const toks = g.split(/[\s/\\,]+/).filter(Boolean);
    return toks.length && toks.every(t => TAG_TOKEN.test(t) || /^[\w+]+-[\w+-]+$/.test(t)) && toks.some(t => TAG_TOKEN.test(t)) ? toks : null;
  };
  // Tags from "|tags:pve,mkb", a tag group in parentheses "(PvE PvE-Minor M+KB Controller)", the list title,
  // or (last) the words PvE / PvP in the note.
  function wlTags(notes, title) {
    const s = String(notes || '');
    const flag = words => {
      let f = 0;
      for (const w of words) {
        const x = w.toLowerCase();
        if (/^pve($|-)|-pve$/.test(x)) f |= WL.PVE;
        if (/^pvp($|-)|-pvp$/.test(x)) f |= WL.PVP;
        if (/^(m\+kb|mkb|kbm)$/.test(x)) f |= WL.MKB;
        if (x === 'controller') f |= WL.CTRL;
      }
      return f;
    };
    const tm = s.match(/\|tags:([^|]*)$/i);
    if (tm) return flag(tm[1].split(/[\s,]+/).filter(Boolean));
    for (const g of s.matchAll(/\(([^()]{2,200})\)/g)) { const toks = tagGroup(g[1]); if (toks) return flag(toks); }
    let f = 0;
    for (const src of [title, s]) {
      const t = String(src || '').toLowerCase(); const e = /\bpve\b/.test(t), p = /\bpvp\b/.test(t);
      if (e !== p) { f |= e ? WL.PVE : WL.PVP; break; }
    }
    if (/(^|[^\w+])(m\+kb|mkb)\b/i.test(s)) f |= WL.MKB;
    if (/\bcontroller\b/i.test(s)) f |= WL.CTRL;
    return f;
  }
  // Parses DIM's wish list format (DIM docs/COMMUNITY_CURATIONS.md):
  //   title:… / description:…                   list header
  //   //notes:…                                 notes for the following rolls (until a blank line or a new title)
  //   dimwishlist:item=H&perks=a,b,c#notes:…    H = item hash; -H = trash roll; -69420 = every item
  // Returns rolls { item: 'H' | '*', trash, perks: ['hash'…], notes, tags }. Text is untrusted: lengths capped,
  // hashes must be digits, malformed lines are skipped.
  function parseWishlist(text, max = 2000000) {
    const out = { title: '', description: '', rolls: [] };
    let title = '', block = '';
    const lines = String(text || '').split(/\r?\n/);
    for (let i = 0; i < lines.length && out.rolls.length < max; i++) {
      const raw = lines[i]; if (raw.length > 20000) continue;
      const ln = raw.trim();
      if (!ln) { block = ''; continue; }
      if (/^@?title:/i.test(ln)) { title = ln.replace(/^@?title:/i, '').trim().slice(0, 300); if (!out.title) out.title = title; block = ''; continue; }
      if (/^@?description:/i.test(ln)) { if (!out.description) out.description = ln.replace(/^@?description:/i, '').trim().slice(0, 2000); continue; }
      if (/^\/\/\s*notes:/i.test(ln)) { block = ln.replace(/^\/\/\s*notes:/i, '').trim().slice(0, 4000); continue; }
      const m = ln.match(/^dimwishlist:item=(-?)(\d{1,10})(?:&perks=([^#]*))?(?:#notes:(.*))?$/i);
      if (!m) continue;
      const perks = (m[3] || '').split(',').map(x => x.trim()).filter(x => /^\d{1,10}$/.test(x)).slice(0, 20);
      const notes = (m[4] != null ? m[4].trim() : block).slice(0, 4000);
      const any = m[1] === '-' && m[2] === WL_ANY;
      out.rolls.push({ item: any ? '*' : m[2], trash: m[1] === '-' && !any, perks, notes, tags: wlTags(notes, title), title });
    }
    return out;
  }
  // Note text without the tag list, shortened for the item panel.
  function wlNote(notes, max = 180) {
    let s = String(notes || '').replace(/\|tags:[^|]*$/i, '').replace(/\s*\(([^()]{2,200})\)/g, (m, g) => tagGroup(g) ? '' : m).replace(/\s+/g, ' ').trim();
    if (s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
    return s;
  }

  // The committed table is build output from untrusted sources: coerce shapes and sizes once at load.
  // data/ratings.json = { wl: { p: [perkName], n: [note], w: { hash: [[flags, noteIdx, [[perkIdx…]…]]…] } },
  //   ae: { tabs: [tab], n: [note], w: { hash: [tier, tabIdx, noteIdx, [[tier, label]…]?] } },
  //   pk: { normName: [name, kind 'w'|'a', col b|m|t|o|r, pveTier|'', pvpTier|'', srcPve, srcPvp, [weapon types], onlyElement|''] },
  //   cb: [[a, b, pveTier|'', pvpTier|'', weapons]], meta: {wl, ae, credits} }
  const TIERS = ['S', 'A', 'B', 'C', 'D', 'E', 'F'];
  const TIER_SCORE = { S: 100, A: 85, B: 70, C: 55, D: 40, E: 25, F: 10 };
  const isTier = t => typeof t === 'string' && Object.prototype.hasOwnProperty.call(TIER_SCORE, t);
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : -1;
  function prepGhostRatings(raw) {
    const R = { wl: { p: [], n: [], w: new Map() }, ae: { tabs: [], n: [], w: new Map() }, pk: new Map(), cb: [], meta: { wl: '', ae: '', credits: '' } };
    if (!raw || typeof raw !== 'object') return R;
    const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const wl = obj(raw.wl);
    R.wl.p = (Array.isArray(wl.p) ? wl.p : []).slice(0, 20000).map(x => str(x, 120));
    R.wl.n = (Array.isArray(wl.n) ? wl.n : []).slice(0, 50000).map(x => str(x, 400));
    for (const [h, rolls] of Object.entries(obj(wl.w))) {
      if (!/^(\d{1,10}|\*)$/.test(h) || !Array.isArray(rolls)) continue;
      const list = [];
      for (const r of rolls.slice(0, 400)) {
        if (!Array.isArray(r) || !Array.isArray(r[2])) continue;
        const sets = r[2].slice(0, 8).map(s => (Array.isArray(s) ? s : []).slice(0, 40).filter(i => int(i, 0, R.wl.p.length - 1) >= 0)).filter(s => s.length);
        list.push({ f: int(r[0], 0, 31) < 0 ? 0 : r[0], note: int(r[1], 0, R.wl.n.length - 1), sets });
      }
      if (list.length) R.wl.w.set(h, list);
    }
    const ae = obj(raw.ae);
    R.ae.tabs = (Array.isArray(ae.tabs) ? ae.tabs : []).slice(0, 60).map(x => str(x, 60));
    R.ae.n = (Array.isArray(ae.n) ? ae.n : []).slice(0, 20000).map(x => str(x, 400));
    for (const [h, a] of Object.entries(obj(ae.w))) {
      if (!/^\d{1,10}$/.test(h) || !Array.isArray(a) || !isTier(a[0])) continue;
      const alts = (Array.isArray(a[3]) ? a[3] : []).slice(0, 6).filter(x => Array.isArray(x) && isTier(x[0])).map(x => [x[0], str(x[1], 80)]);
      R.ae.w.set(h, { tier: a[0], tab: R.ae.tabs[int(a[1], 0, R.ae.tabs.length - 1)] || '', note: R.ae.n[int(a[2], 0, R.ae.n.length - 1)] || '', alts });
    }
    for (const [k, v] of Object.entries(obj(raw.pk))) {
      if (!Array.isArray(v) || typeof v[0] !== 'string' || !k || k !== norm(v[0])) continue;
      R.pk.set(k, { n: str(v[0], 120), kind: v[1] === 'a' ? 'a' : 'w', col: str(v[2], 2), e: isTier(v[3]) ? v[3] : '', p: isTier(v[4]) ? v[4] : '', se: str(v[5], 200), sp: str(v[6], 200),
        types: (Array.isArray(v[7]) ? v[7] : []).slice(0, 30).map(x => str(x, 40)).filter(Boolean), el: str(v[8], 20) });
    }
    for (const c of (Array.isArray(raw.cb) ? raw.cb : []).slice(0, 2000)) {
      if (!Array.isArray(c) || typeof c[0] !== 'string' || typeof c[1] !== 'string' || !norm(c[0]) || !norm(c[1])) continue;
      R.cb.push({ a: str(c[0], 120), b: str(c[1], 120), e: isTier(c[2]) ? c[2] : '', p: isTier(c[3]) ? c[3] : '', w: int(c[4], 0, 1e5) < 0 ? 0 : c[4] });
    }
    const m = obj(raw.meta);
    R.meta = { wl: str(m.wl, 40), ae: str(m.ae, 40), credits: str(m.credits, 2000) };
    return R;
  }
  const comboKey = (a, b) => [norm(a), norm(b)].sort().join('|');
  // Personal overrides (per profile): { p: {normName: {e, p}}, c: {comboKey: {a, b, e, p}}, w: {perks, wish, aegis} }
  // A tier ('S'…'F'), 'x' = unrated on purpose; missing = use Ghost's default.
  const DEFAULT_WEIGHTS = { perks: 50, wish: 25, aegis: 25 };
  // ---- Send to another device (2026-11-21): a profile's builds / tags & notes / panes / perk ratings travel in a link
  // (#xfer=...). The payload is untrusted (anyone can make such a link): every field is rebuilt here; builds are
  // rebuilt again by the page's validBuild. Shape: {v:1, from:{name, at}, b:[build], e:{itemId:{t,n,h,m}}, p:[pane], r:{p,c,w}}
  const XFER_MAX = { builds: 60, edits: 20000, panes: 12 };
  const XFER_TAGS = ['', 'favorite', 'keep', 'junk', 'infuse', 'archive'];
  function xferClean(x) {
    if (!x || typeof x !== 'object' || x.v !== 1) return null;
    const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    const out = { v: 1, from: { name: str(x.from?.name, 60).trim() || 'Another device', at: Number.isFinite(x.from?.at) ? x.from.at : 0 } };
    if (Array.isArray(x.b)) out.b = x.b.slice(0, XFER_MAX.builds);
    if (x.e && typeof x.e === 'object' && !Array.isArray(x.e)) {
      out.e = {}; let n = 0;
      for (const [id, e] of Object.entries(x.e)) {
        if (n >= XFER_MAX.edits) break;
        if (!/^\d{1,20}$/.test(id) || !e || typeof e !== 'object') continue;
        const o = {};
        if ('t' in e && XFER_TAGS.includes(e.t)) o.tag = e.t;
        if ('n' in e && typeof e.n === 'string') o.notes = e.n.slice(0, 1024);
        if (!('tag' in o) && !('notes' in o)) continue;
        o.hash = String(e.h ?? '').replace(/\D/g, '').slice(0, 12); o.name = str(e.m, 120);
        out.e[id] = o; n++;
      }
    }
    if (Array.isArray(x.p)) {
      const key = v => typeof v === 'string' && /^[\w:. -]{0,40}$/.test(v) ? v : '';
      out.p = x.p.slice(0, XFER_MAX.panes).filter(p => p && typeof p === 'object' && /^[a-z0-9]{1,16}$/.test(String(p.id)))
        .map(p => ({ id: String(p.id), title: str(p.title, 60), q: str(p.q, 1000), sort: key(p.sort), dir: p.dir === 'asc' ? 'asc' : 'desc', group: key(p.group), wide: p.wide === true }));
    }
    if (x.r && typeof x.r === 'object') out.r = prepUserRatings(x.r);
    return out;
  }
  // Aegis's Endgame Analysis, every tab Ghost reads (data/aegis.json from tools/build-aegis.mjs). Untrusted sheet text:
  // rebuilt field by field from a fixed spec (strings capped, arrays of strings, tiers checked); the page escapes all of it.
  // Shape: w [weapon rows] + wh {hash: row}, x [exotic rows] + xh, p {normName: perk / origin trait}, arch {cols, rows},
  // sb {normBonus: set bonus}, fr {normName: fragment}, asp {normName: aspect}, am {normName: [artifact perk rows]}, keys {tab: {mark: meaning}}.
  const AE_MARKS = new Set(['✔', '▲', '!', '✖', '']);
  function prepAegis(raw) {
    const A = { w: [], wh: new Map(), x: [], xh: new Map(), xa: new Map(), p: new Map(), arch: { cols: [], rows: [] }, sb: new Map(), fr: new Map(), asp: new Map(), am: new Map(), keys: {}, tabs: [] };
    if (!raw || typeof raw !== 'object') return A;
    const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const arr = (v, n, len) => (Array.isArray(v) ? v : []).slice(0, n).map(x => str(x, len)).filter(Boolean);
    const num = (v, hi) => Number.isInteger(v) && v >= 0 && v <= hi ? v : 0;
    const rec = (o, spec) => { o = obj(o); const r = {}; for (const [k, t] of Object.entries(spec)) r[k] = t === 't' ? (isTier(o[k]) ? o[k] : '') : t === 'n' ? num(o[k], 9999) : t === 'm' ? (AE_MARKS.has(o[k]) ? o[k] : '') : Array.isArray(t) ? arr(o[k], t[0], t[1]) : str(o[k], t); return r; };
    const name = (k, r) => typeof k === 'string' && r.n && k === norm(r.n);
    A.tabs = arr(raw.tabs, 60, 40);
    for (const [tab, m] of Object.entries(obj(raw.keys)).slice(0, 60)) { const o = {}; for (const [k, v] of Object.entries(obj(m)).slice(0, 12)) if (typeof k === 'string' && k.length <= 3) o[k] = str(v, 160); A.keys[str(tab, 40)] = o; }
    const W = { n: 80, v: 80, tab: 'n', t: 't', r: 'n', of: 'n', s: 10, el: 20, f: 40, src: 60, am: 10, up: 10, note: 600 };
    for (const w of (Array.isArray(raw.w) ? raw.w : []).slice(0, 3000)) {
      const r = rec(w, W); const rc = obj(obj(w).rec);
      r.rec = { b: arr(rc.b, 8, 80), m: arr(rc.m, 8, 80), mw: arr(rc.mw, 4, 40), p1: arr(rc.p1, 8, 80), p2: arr(rc.p2, 8, 80), o: arr(rc.o, 8, 80) };
      r.x = {}; for (const [k, v] of Object.entries(obj(obj(w).x)).slice(0, 6)) if (/^(Shield|Charge|Impact|Stun)$/.test(k)) r.x[k] = str(v, 40);
      r.tabName = A.tabs[r.tab] || ''; if (r.n && r.t) A.w.push(r); else A.w.push(null);
    }
    for (const [h, i] of Object.entries(obj(raw.wh))) if (/^\d{1,10}$/.test(h) && A.w[int(i, 0, A.w.length - 1)]) A.wh.set(h, A.w[i]);
    A.w = A.w.filter(Boolean);
    const X = { n: 80, t: 't', s: 10, am: 10, ty: 20, tags: [4, 30], d: 600, roam: 'm', dps: 'm', chall: 'm', speed: 'm', u: 600 };
    for (const x of (Array.isArray(raw.x) ? raw.x : []).slice(0, 400)) { const r = rec(x, X); A.x.push(r.n && r.t ? r : null); }
    for (const [h, i] of Object.entries(obj(raw.xh))) if (/^\d{1,10}$/.test(h) && A.x[int(i, 0, A.x.length - 1)]) A.xh.set(h, A.x[i]);
    A.x = A.x.filter(Boolean);
    const XA = { n: 80, t: 't', s: 10, cls: 2, d: 600, dps: 'm', off: 'm', def: 'm', uti: 'm', u: 600 };
    for (const [k, v] of Object.entries(obj(raw.xa)).slice(0, 400)) { const r = rec(v, XA); if (name(k, r) && r.t) A.xa.set(k, r); }
    const P = { n: 80, k: 2, t: 't', r: 'n', of: 'n', s: 10, tags: [4, 30], tr: 600, ef: 600, en: 600, d: 600, u: 600, nw: 300 };
    for (const [k, v] of Object.entries(obj(raw.p)).slice(0, 2000)) { const r = rec(v, P); if (name(k, r) && r.t) A.p.set(k, r); }
    const ac = obj(raw.arch); A.arch.cols = arr(ac.cols, 60, 60);
    for (const a of (Array.isArray(ac.rows) ? ac.rows : []).slice(0, 400)) { const r = rec(a, { w: 40, f: [3, 40], t: 't', note: 600 }); r.v = (Array.isArray(obj(a).v) ? a.v : []).slice(0, A.arch.cols.length).map(x => str(x, 20)); if (r.w && r.f.length) A.arch.rows.push(r); }
    const SB = { n: 80, set: [2, 60], pcs: 'n', t: 't', r: 'n', of: 'n', s: 10, tags: [4, 30], tr: 600, ef: 600, d: 600 };
    for (const [k, v] of Object.entries(obj(raw.sb)).slice(0, 1000)) { const r = rec(v, SB); if (name(k, r) && r.t) A.sb.set(k, r); }
    const FR = { n: 80, sc: 20, t: 't', r: 'n', of: 'n', tags: [4, 30], tr: 600, ef: 600, st: 80, u: 600 };
    for (const [k, v] of Object.entries(obj(raw.fr)).slice(0, 500)) { const r = rec(v, FR); if (name(k, r) && r.t) A.fr.set(k, r); }
    const AS = { n: 80, sc: 20, cls: 4, fs: 10, t: 't', r: 'n', of: 'n', tr: 600, ef: 600, u: 600 };
    for (const [k, v] of Object.entries(obj(raw.asp)).slice(0, 500)) { const r = rec(v, AS); if (name(k, r) && r.t) A.asp.set(k, r); }
    const AM = { n: 80, art: 60, col: 4, t: 't', tags: [4, 30], tr: 600, ef: 600, d: 600 };
    for (const [k, list] of Object.entries(obj(raw.am)).slice(0, 1000)) { const rows = (Array.isArray(list) ? list : []).slice(0, 8).map(v => rec(v, AM)).filter(r => name(k, r) && r.t); if (rows.length) A.am.set(k, rows); }
    return A;
  }
  // Aegis's archetype rows for a weapon: his weapon name ("Hand cannon", "Grenade launcher - drum") + frame (first line of
  // his Frame cell; later lines are his test conditions, e.g. "Accelerated Coils") vs Bungie's type, ammo and frame.
  const AE_TYPE = { combatbow: 'bow', submachinegun: 'smg' };
  function aegisArch(A, type, frame, ammo) {
    if (!A || !type || !frame) return [];
    let t = norm(type); t = AE_TYPE[t] || t;
    if (t === 'grenadelauncher') t += /heavy|power/i.test(ammo || '') ? 'drum' : 'breech';
    const f = norm(String(frame).replace(/\s*frame$/i, ''));
    return A.arch.rows.filter(r => norm(r.w) === t && norm(r.f[0] || '') === f);
  }

  function prepUserRatings(raw) {
    const U = { p: {}, c: {}, w: { ...DEFAULT_WEIGHTS } };
    if (!raw || typeof raw !== 'object') return U;
    const ok = v => v === 'x' || isTier(v);
    const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    let n = 0;
    for (const [k, v] of Object.entries(obj(raw.p))) {
      if (++n > 5000) break;
      if (!/^[a-z0-9]{1,80}$/.test(k) || !v || typeof v !== 'object') continue;
      const o = {}; if (ok(v.e)) o.e = v.e; if (ok(v.p)) o.p = v.p;
      if (o.e || o.p) U.p[k] = o;
    }
    n = 0;
    for (const [k, v] of Object.entries(obj(raw.c))) {
      if (++n > 2000) break;
      if (!/^[a-z0-9]{1,80}\|[a-z0-9]{1,80}$/.test(k) || !v || typeof v !== 'object') continue;
      const a = str(v.a, 120), b = str(v.b, 120); if (!a || !b || comboKey(a, b) !== k || norm(a) === norm(b)) continue;
      const o = { a, b }; if (ok(v.e)) o.e = v.e; if (ok(v.p)) o.p = v.p; if (v.add === 1) o.add = 1;
      U.c[k] = o;
    }
    const w = obj(raw.w);
    for (const k of Object.keys(DEFAULT_WEIGHTS)) { const x = Number(w[k]); if (w[k] != null && w[k] !== '' && Number.isFinite(x) && x >= 0 && x <= 100) U.w[k] = Math.round(x); }
    return U;
  }
  // Effective tier of a perk for a mode ('e' PvE, 'p' PvP): personal override, else Ghost's default.
  function perkTier(name, mode, R, U) {
    const k = norm(name); const o = U?.p?.[k]?.[mode];
    if (o === 'x') return ''; if (o) return o;
    return R?.pk?.get(k)?.[mode] || '';
  }
  // Defaults merged with personal combos / overrides: Map comboKey -> {a, b, e, p, def, user}
  function combos(R, U) {
    const m = new Map();
    for (const c of R?.cb || []) m.set(comboKey(c.a, c.b), { a: c.a, b: c.b, e: c.e, p: c.p, def: c, user: null });
    for (const [k, c] of Object.entries(U?.c || {})) {
      const d = m.get(k)?.def || null;
      const pick = mode => c[mode] === 'x' ? '' : c[mode] || d?.[mode] || '';
      m.set(k, { a: d?.a || c.a, b: d?.b || c.b, e: pick('e'), p: pick('p'), def: d, user: c });
    }
    return m;
  }
  const RATE_COL_W = { b: 1, m: 1, t: 2, o: 0.5, '?': 1 };
  const equippedOf = c => c.perks.find(p => p.s) || (c.perks.length === 1 ? c.perks[0] : null);
  // Perk part = the best roll this weapon can have: one perk per column chosen from every option it rolled
  // (equipped or not), so a better trait combo sitting unselected counts. Each column scores its chosen perk's
  // tier (barrel/mag ×1, traits ×2, origin ×0.5) and the best rated combo among the chosen perks counts ×2.
  // Ties prefer the equipped perks. The result lists the chosen perks and which ones differ from equipped.
  const BEST_MAX = 20000; // selections tried per weapon and mode; past this each column keeps its top 4 options
  // miss = trait columns a full roll would have and this weapon doesn't (low-rarity weapons): each counts as the lowest
  // tier, so having fewer perks never raises a score.
  function perkPart(cols, mode, R, U, cmap, miss = 0) {
    const cand = cols.map(c => {
      const eq = equippedOf(c);
      const rated = c.perks.map(p => ({ p, t: perkTier(p.n, mode, R, U) })).filter(x => x.t);
      return { c, eq, list: rated.length ? rated : [{ p: eq || c.perks[0], t: '' }] };
    });
    let n = cand.reduce((a, x) => a * x.list.length, 1);
    if (n > BEST_MAX) {
      for (const x of cand) x.list = x.list.sort((a, b) => TIER_SCORE[b.t] - TIER_SCORE[a.t] || (b.p === x.eq) - (a.p === x.eq)).slice(0, 4);
      n = cand.reduce((a, x) => a * x.list.length, 1);
    }
    const evalSel = sel => {
      let sum = 0, w = 0, eqN = 0, combo = null;
      sel.forEach((x, i) => { if (x.p === cand[i].eq) eqN++; if (!x.t) return; const wt = RATE_COL_W[cand[i].c.ty] ?? 1; sum += TIER_SCORE[x.t] * wt; w += wt; });
      for (let i = 0; i < sel.length; i++) for (let j = i + 1; j < sel.length; j++) {
        const c = cmap.get(comboKey(sel[i].p.n, sel[j].p.n)); const t = c?.[mode];
        if (t && (!combo || TIER_SCORE[t] > TIER_SCORE[combo.tier])) combo = { a: sel[i].p.n, b: sel[j].p.n, tier: t, score: TIER_SCORE[t], equipped: sel[i].p === cand[i].eq && sel[j].p === cand[j].eq };
      }
      if (combo) { sum += combo.score * 2; w += 2; }
      if (w) { sum += miss * RATE_COL_W.t * TIER_SCORE.F; w += miss * RATE_COL_W.t; }
      return { score: w ? sum / w : null, eqN, combo };
    };
    let best = null, bestSel = null;
    const idx = new Array(cand.length).fill(0);
    for (let k = 0; k < n; k++) {
      const sel = cand.map((x, i) => x.list[idx[i]]);
      const r = evalSel(sel);
      if (r.score != null && (!best || r.score > best.score + 1e-9 || (Math.abs(r.score - best.score) < 1e-9 && r.eqN > best.eqN))) { best = r; bestSel = sel; }
      for (let i = 0; i < idx.length; i++) { if (++idx[i] < cand[i].list.length) break; idx[i] = 0; }
    }
    // the equipped roll's own score, for "equipped vs best" in the item panel
    const eqSel = cand.map(x => ({ p: x.eq || x.c.perks[0], t: x.eq ? perkTier(x.eq.n, mode, R, U) : '' }));
    const eqR = evalSel(eqSel);
    const why = cand.map((x, i) => {
      const s = bestSel?.[i]; const pick = s?.t ? s.p : null;
      return { ty: x.c.ty, pick: pick?.n || '', tier: pick ? s.t : '', eq: x.eq?.n || '', eqTier: x.eq ? perkTier(x.eq.n, mode, R, U) : '',
        switched: !!(pick && x.eq && pick !== x.eq), score: pick ? TIER_SCORE[s.t] : null };
    });
    return { miss, score: best ? Math.round(best.score) : null, cols: why, combos: best?.combo ? [best.combo] : [],
      equipped: eqR.score != null ? Math.round(eqR.score) : null, switched: why.filter(c => c.switched).map(c => c.pick) };
  }
  // Wish-list match: per listed roll, each perk set scores 1 if the equipped perk is in it, 0.4 if only another
  // option is, else 0; trait sets count double. The best roll per mode wins. A trash roll fully matched by
  // equipped perks sets that mode to 0.
  function wishPart(it, cols, R) {
    const rolls = [...(R?.wl?.w.get(String(it.hash)) || []), ...(R?.wl?.w.get('*') || [])];
    if (!rolls.length) return null;
    const where = new Map(); // normName -> {s: equipped, ty}
    for (const c of cols) { const eq = equippedOf(c); for (const p of c.perks) { const k = norm(p.n); const s = p === eq; const cur = where.get(k); if (!cur || s) where.set(k, { s, ty: c.ty }); } }
    const res = { e: null, p: null };
    const trash = { e: false, p: false };
    for (const r of rolls) {
      if (!r.sets.length) continue;
      let sum = 0, w = 0, full = true; const hit = [];
      for (const set of r.sets) {
        let best = 0, ty = '?', name = '';
        for (const i of set) { const n = R.wl.p[i]; const at = where.get(norm(n)); if (!at) continue; const v = at.s ? 1 : 0.4; if (v > best) { best = v; ty = at.ty; name = n; } }
        const wt = ty === 't' ? 2 : 1; sum += best * wt; w += wt; if (best < 1) full = false;
        hit.push({ perks: set.map(i => R.wl.p[i]), got: name, s: best === 1 });
      }
      const score = Math.round(100 * sum / w);
      for (const mode of ['e', 'p']) {
        const bit = mode === 'e' ? WL.PVE : WL.PVP;
        if ((r.f & (WL.PVE | WL.PVP)) && !(r.f & bit)) continue;
        if (r.f & WL.TRASH) { if (full) trash[mode] = true; continue; }
        if (!res[mode] || score > res[mode].score) res[mode] = { score, note: R.wl.n[r.note] || '', sets: hit, f: r.f };
      }
    }
    for (const mode of ['e', 'p']) if (trash[mode]) res[mode] = { score: 0, note: '', sets: [], f: WL.TRASH, trash: true };
    return res.e || res.p ? res : null;
  }
  // Letter grade for a 0–100 rating: the nearest tier score (S 100, A 85, B 70 … F 10). Used as a stamp next to the
  // number in Compare, where colour alone would read like the green "best stat" highlight.
  function ratingGrade(r) {
    if (r == null || !Number.isFinite(Number(r))) return '';
    let best = 'F', d = Infinity;
    for (const t of TIERS) { const x = Math.abs(TIER_SCORE[t] - Number(r)); if (x < d) { d = x; best = t; } }
    return best;
  }
  function mixParts(parts, W) {
    let s = 0, w = 0;
    for (const [k, v] of Object.entries(parts)) if (v != null && W[k] > 0) { s += v * W[k]; w += W[k]; }
    return w ? Math.round(s / w) : null;
  }
  // The main score follows what the player rates for: PvE, PvP or both (the average, or the one that exists).
  const RATE_MODES = ['pve', 'pvp', 'both'];
  const mainRating = (it, mode) => mode === 'pve' ? it.pve : mode === 'pvp' ? it.pvp : it.pve != null && it.pvp != null ? Math.round((it.pve + it.pvp) / 2) : it.pve ?? it.pvp;
  // Sets it.rating / it.pve / it.pvp (0–100), it.why (each part, for the item panel) and it.perkRel (perk tiers).
  function rateGhost(it, defs, R, U, cmap, mode = 'both') {
    it.rating = null; it.pve = null; it.pvp = null; it.perkRel = {}; it.why = null;
    if (it.kind !== 'weapon' || !R) return;
    const W = U?.w || DEFAULT_WEIGHTS; cmap = cmap || combos(R, U);
    const cols = sockets(it, defs).cols.filter(c => c.perks.length);
    // a full roll has barrel + magazine + two traits (origin aside); exotics are built differently, so they're never marked down
    const miss = norm(it.rarity) === 'exotic' ? 0 : Math.max(0, 2 - Math.max(0, cols.filter(c => c.ty !== 'o').length - 2));
    const pe = perkPart(cols, 'e', R, U, cmap, miss), pp = perkPart(cols, 'p', R, U, cmap, miss);
    const wl = wishPart(it, cols, R);
    const ae = R.ae.w.get(String(it.hash)) || null;
    it.pve = mixParts({ perks: pe.score, wish: wl?.e?.score ?? null, aegis: ae ? TIER_SCORE[ae.tier] : null }, W);
    it.pvp = mixParts({ perks: pp.score, wish: wl?.p?.score ?? null }, W);
    it.rating = mainRating(it, mode);
    for (const c of cols) for (const p of c.perks) {
      const e = perkTier(p.n, 'e', R, U), v = perkTier(p.n, 'p', R, U);
      if (e || v) it.perkRel[p.n] = { e, p: v, rel: Math.max(e && mode !== 'pvp' ? TIER_SCORE[e] : 0, v && mode !== 'pve' ? TIER_SCORE[v] : 0) };
    }
    it.why = { perks: { e: pe, p: pp }, wish: wl, aegis: ae, w: W };
  }

  // ---------- query language ----------
  // Words split at spaces ("quotes" keep them together). A bracket is its own token when it opens a word ("(", "-(",
  // "not:(") or closes an open group; brackets inside a word, like "Hung(Adept)", stay part of it.
  function tokenize(s) {
    const out = []; let i = 0, depth = 0; s = s.trim();
    while (i < s.length) {
      while (s[i] === ' ') i++;
      if (i >= s.length) break;
      const open = /^(-|not:)?\(/i.exec(s.slice(i, i + 5));
      if (open) { out.push(open[1] ? '-(' : '('); depth++; i += open[0].length; continue; }
      let tok = '', inner = 0;
      while (i < s.length && s[i] !== ' ') {
        if (s[i] === '"') { const j = s.indexOf('"', i + 1); const end = j < 0 ? s.length : j; tok += s.slice(i, end + 1); i = end + 1; continue; }
        if (s[i] === '(') inner++;
        else if (s[i] === ')') { if (inner) inner--; else if (depth) break; }
        tok += s[i++];
      }
      if (tok) out.push(tok);
      if (s[i] === ')') { out.push(')'); depth--; i++; }
    }
    return out;
  }
  const unq = v => v.replace(/^"|"$/g, '');
  function parseTerm(tok) {
    let neg = false;
    if (tok.startsWith('-') && tok.length > 1) { neg = true; tok = tok.slice(1); }
    if (tok.startsWith('not:')) { neg = !neg; tok = tok.slice(4); }
    // key:op:val | key:opval | keyopval
    let m = tok.match(/^([a-z%][a-z0-9_%]*)(?::([a-z0-9_ "'\-.]+?))?(?::)?(>=|<=|>|<|=)(-?[\d.]+)$/i);
    if (m && /^(power|tier|stat|basestat|rating|pve|pvp|level|kills|season|year|energy|mwtier|total|count|rank)$/i.test(m[1])) {
      return { neg, key: m[1].toLowerCase(), sub: m[2] ? unq(m[2]) : '', op: m[3], val: parseFloat(m[4]) };
    }
    m = tok.match(/^([a-z][a-z0-9_]*):(.*)$/i);
    if (m) {
      const key = m[1].toLowerCase(); let val = unq(m[2]);
      if (/^(power|tier|rating|pve|pvp|level|kills|season|year|energy|mwtier|total|count|rank)$/.test(key) && /^-?[\d.]+$/.test(val)) return { neg, key, sub: '', op: '=', val: parseFloat(val) };
      if (/^(stat|basestat)$/.test(key)) { const s2 = val.match(/^([a-z0-9 ]+):?(>=|<=|>|<|=)?(-?[\d.]+)$/i); if (s2) return { neg, key, sub: s2[1], op: s2[2] || '>=', val: parseFloat(s2[3]) }; }
      return { neg, key, val };
    }
    return { neg, key: 'text', val: unq(tok) };
  }
  const MAX_NEST = 20; // brackets nested deeper than this are read as if they weren't there
  // { groups: [[term…]…], sort }: groups are alternatives, the terms in one are all required; a bracketed part is a term
  // { key: '(', neg, groups }; no typed word can produce that key, so `group:x` stays an ordinary (unknown) term.
  function parseQuery(q) {
    const root = { groups: [[]] }, stack = [root]; let sort = null, skip = 0;
    const close = () => { const g = stack.pop(); g.groups = g.groups.filter(x => x.length); if (g.groups.length) { const up = stack[stack.length - 1]; up.groups[up.groups.length - 1].push(g); } };
    for (const t of tokenize(q || '')) {
      const cur = stack[stack.length - 1];
      if (t === '(' || t === '-(') { if (stack.length > MAX_NEST) skip++; else stack.push({ neg: t === '-(', key: '(', groups: [[]] }); continue; }
      if (t === ')') { if (skip) skip--; else if (stack.length > 1) close(); continue; }
      if (/^or$/i.test(t) || t === '|') { cur.groups.push([]); continue; }
      if (/^and$/i.test(t)) continue;
      const pt = parseTerm(t);
      if (pt.key === 'sort') { sort = pt.val; continue; }
      cur.groups[cur.groups.length - 1].push(pt);
    }
    while (stack.length > 1) close();
    return { groups: root.groups.filter(g => g.length), sort };
  }
  // ---- terms that can never match: a filter Ghost doesn't have, or a value it doesn't know. Without this a typo just
  // shows an empty list. Returns [{ term, hint }] with hint = the closest real term, or ''.
  const IS_WORDS = ['weapon', 'armor', 'armour', ...['kinetic', 'arc', 'solar', 'void', 'stasis', 'strand', 'prismatic'], 'exotic', 'legendary', 'rare', 'uncommon', 'common',
    'primary', 'special', 'heavy', 'titan', 'hunter', 'warlock', 'crafted', 'new', 'breaker', 'champion', 'antichampion', 'intrinsicbreaker', 'artifactbreaker',
    'shieldpiercing', 'antibarrier', 'disruption', 'overload', 'stagger', 'unstoppable', 'setbonus', 'armorset', 'locked', 'unlocked', 'equipped', 'vault', 'invault', 'holofoil',
    'featured', 'newgear', 'masterwork', 'masterworked', 'catalyst', 'catalyzed', 'nocatalyst', 'catalystmissing', 'tagged', 'untagged', 'hasnotes', 'notes', 'dupe', 'dupes', 'duplicate',
    'rated', 'unrated', 'outclassed', 'edited', 'pending'];
  const IS_TYPES = ['autorifle', 'handcannon', 'pulserifle', 'scoutrifle', 'sidearm', 'submachinegun', 'combatbow', 'crossbow', 'shotgun', 'sniperrifle', 'fusionrifle', 'linearfusionrifle', 'tracerifle',
    'grenadelauncher', 'rocketlauncher', 'machinegun', 'sword', 'glaive', 'helmet', 'gauntlets', 'chestarmor', 'legarmor', 'classitem', 'kineticslot', 'energyslot', 'powerslot'];
  const TYPE_ALIAS = { smg: 'submachinegun', lmg: 'machinegun', gl: 'grenadelauncher', lfr: 'linearfusionrifle' };
  const NUM_KEYS = ['power', 'tier', 'rating', 'pve', 'pvp', 'rank', 'level', 'kills', 'season', 'year', 'energy', 'mwtier', 'total', 'count'];
  const TERM_KEYS = ['is', 'tag', 'notes', 'note', 'name', 'exactname', 'exacttype', 'exactframe', 'exactarchetype', 'exactsource', 'exactset', 'rarity', 'element', 'damage', 'dmg', 'type', 'weapontype', 'archetype', 'frame',
    'intrinsic', 'source', 'ammo', 'breaker', 'champion', 'set', 'armorset', 'desc', 'perkdesc', 'clarity', 'class', 'slot', 'category', 'owner', 'location', 'tertiary', 'tertiarystat', 'tuning', 'tunedstat', 'mw',
    'masterwork', 'event', 'foundry', 'perk', 'exactperk', 'perksel', 'perkname', 'stat', 'basestat', 'text', 'sort', 'id', ...NUM_KEYS];
  const editDist = (a, b) => { let r = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) n[j] = Math.min(n[j - 1] + 1, r[j] + 1, r[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); r = n; } return r[b.length]; };
  function closest(w, list) {
    if (w.length < 2 || w.length > 30) return '';
    const pre = list.find(x => x.startsWith(w)); if (pre) return pre;
    let best = '', d = w.length < 5 ? 2 : 3; for (const x of list) { const n = editDist(w, x); if (n < d) { d = n; best = x; } } return best;
  }
  function queryIssues(parsed, items) {
    const out = [], add = (term, hint) => { if (out.length < 3 && !out.some(x => x.term === term)) out.push({ term, hint }); };
    const walk = gs => { for (const g of gs) for (const t of g) {
      if (t.key === '(') { walk(t.groups); continue; }
      if (t.key === 'text') continue;
      const v = norm(t.val), k = t.key;
      if (!TERM_KEYS.includes(k)) {
        const text = `${k}:${t.val}`; if (items.some(it => has(it.name, text) || it.perks.some(p => has(p.n, text)))) continue; // a name with a colon in it
        const h = closest(k, TERM_KEYS); add(text, h ? `${h}${NUM_KEYS.includes(h) ? '>=' : ':'}${t.val}` : ''); continue;
      }
      if (v === '' && !t.op) continue; // still being typed
      if (k === 'is') { if (!IS_WORDS.includes(v) && !TYPE_ALIAS[v] && !IS_TYPES.some(x => x.includes(v)) && !items.some(it => has(it.type, v) || has(it.category, v))) { const h = closest(v, [...IS_WORDS, ...IS_TYPES]); add('is:' + t.val, h ? 'is:' + h : ''); } }
      else if (k === 'tag') { const T = ['favorite', 'keep', 'junk', 'infuse', 'archive', 'none', 'any']; if (!T.includes(String(t.val).toLowerCase())) { const h = closest(v, T); add('tag:' + t.val, h ? 'tag:' + h : ''); } }
      else if (NUM_KEYS.includes(k)) { if (!t.op || !Number.isFinite(t.val)) add(`${k}:${t.val}`, `${k}>=10`); }
      else if (k === 'stat' || k === 'basestat') {
        const n = t.op ? t.sub : String(t.val).replace(/[^a-z ].*$/i, ''); const names = [...new Set(items.flatMap(it => Object.keys(it.stats)))]; if (!names.length) continue;
        const known = items.some(it => findStat(it.stats, n)[0]); if (known && t.op) continue;
        const h = known ? norm(n) : closest(norm(n), names.map(norm)); add(t.op ? `${k}:${t.sub}${t.op}${t.val}` : `${k}:${t.val}`, h ? `${k}:${h}${t.op || '>='}${t.op ? t.val : 50}` : '');
      }
    } };
    walk(parsed.groups); return out;
  }
  const cmp = (a, op, b) => a !== null && a !== undefined && (op === '>=' ? a >= b : op === '<=' ? a <= b : op === '>' ? a > b : op === '<' ? a < b : a === b);
  const has = (hay, needle) => norm(hay).includes(norm(needle));
  // has() for names and other running text: spaces are ignored only between whole words, so "item" isn't found across
  // the gap in "Finite Maybe", while "finitemaybe", "bxr55" and "dead man" still find their items
  const wordsOf = s => String(s ?? '').toLowerCase().replace(/^enhanced\s+/, '').split(/\s+/).map(w => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
  function hasWords(hay, needle) {
    if (!has(hay, needle)) return false;
    const n = norm(needle), ws = wordsOf(hay); if (!n || ws.some(w => w.includes(n))) return true;
    const nw = wordsOf(needle); if (nw.length > 1 && ws.join(' ').includes(nw.join(' '))) return true;
    return ws.some((_, i) => { let s = ''; for (let k = i; k < ws.length && s.length < n.length; k++) s += ws[k]; return s === n; });
  }
  const ELEMENTS = ['kinetic', 'arc', 'solar', 'void', 'stasis', 'strand', 'prismatic'];
  const RARITIES = ['exotic', 'legendary', 'rare', 'uncommon', 'common'];
  function findStat(obj, name) {
    const n = norm(name); if (!n) return [null, null];
    const alias = { rpm: 'rof', rof: 'rof', mag: 'mag', magazine: 'mag', aa: 'aa', aimassist: 'aa', aimassistance: 'aa', reloadspeed: 'reload', mobility: 'weapons', resilience: 'health', recovery: 'class', discipline: 'grenade', intellect: 'super', strength: 'melee' }[n];
    for (const k of Object.keys(obj)) { const kn = norm(k); if (kn === n || kn === alias || (n.length >= 3 && kn.startsWith(n))) return [k, obj[k]]; }
    return [null, null];
  }
  // Evaluate one term -> array of hit field keys (truthy) or null
  function evalTerm(t, it, ctx) {
    const v = String(t.val ?? '').toLowerCase();
    switch (t.key) {
      case '(': { const h = evalGroups(t.groups, it, ctx); return h ? [...h] : null; }
      case 'is': {
        if (v === 'weapon') return it.kind === 'weapon' ? ['kind'] : null;
        if (v === 'armor' || v === 'armour') return it.kind === 'armor' ? ['kind'] : null;
        if (RARITIES.includes(v)) return norm(it.rarity) === v ? ['rarity'] : null;
        if (ELEMENTS.includes(v)) return norm(it.element) === v ? ['element'] : null;
        if (['primary', 'special', 'heavy'].includes(v)) return has(it.ammo, v) ? ['ammo'] : null;
        if (['titan', 'hunter', 'warlock'].includes(v)) return has(it.equippable, v) ? ['equippable'] : null;
        if (v === 'crafted') return it.crafted ? ['crafted'] : null;
        if (v === 'new') return it.isNew ? ['new'] : null;
        if (['breaker', 'champion', 'antichampion'].includes(v)) return anyBreaker(it) ? ['breaker'] : null;
        if (v === 'intrinsicbreaker') return it.breaker ? ['breaker'] : null;
        if (v === 'artifactbreaker') return it.abreaker ? ['breaker'] : null;
        if (['shieldpiercing', 'antibarrier', 'disruption', 'overload', 'stagger', 'unstoppable'].includes(norm(v))) return [it.breaker, it.abreaker].some(b => b && breakerId(b) === BREAKER_ALIAS[norm(v)]) ? ['breaker'] : null;
        if (v === 'setbonus' || v === 'armorset') return it.set ? ['set'] : null;
        if (v === 'locked') return it.locked ? ['locked'] : null;
        if (v === 'unlocked') return !it.locked ? ['locked'] : null;
        if (v === 'equipped') return it.equipped ? ['owner'] : null;
        if (v === 'vault' || v === 'invault') return /vault/i.test(it.owner) ? ['owner'] : null;
        if (v === 'holofoil') return it.holofoil ? ['holofoil'] : null;
        if (v === 'featured' || v === 'new gear' || v === 'newgear') return it.featured ? ['featured'] : null;
        if (v === 'masterwork' || v === 'masterworked') return (it.mwTier ?? 0) >= 10 ? ['mw'] : null;
        if (v === 'catalyst' || v === 'catalyzed') return ctx.defs && catalyst(it, ctx.defs)?.state === 'has' ? ['catalyst'] : null;
        if (v === 'nocatalyst' || v === 'catalystmissing') return ctx.defs && catalyst(it, ctx.defs)?.state === 'missing' ? ['catalyst'] : null;
        if (v === 'tagged') return it.tag ? ['tag'] : null;
        if (v === 'untagged') return !it.tag ? ['tag'] : null;
        if (v === 'hasnotes' || v === 'notes') return it.notes ? ['notes'] : null;
        if (v === 'dupe' || v === 'dupes' || v === 'duplicate') return (ctx.dupeCount[it.name + '|' + it.kind] || 0) > 1 ? ['name'] : null;
        if (v === 'rated') return it.rating != null ? ['rating'] : null;
        if (v === 'unrated') return it.rating == null && it.kind === 'weapon' ? ['rating'] : null;
        if (v === 'outclassed') return ctx.outclassed(it) ? ['rating'] : null;
        if (v === 'edited' || v === 'pending') return ctx.edited.has(it.id) ? ['tag', 'notes'] : null;
        // fall through: type match e.g. is:handcannon / is:helmet
        const ty = TYPE_ALIAS[v] || v; return has(it.type, ty) ? ['type'] : (has(it.category, ty) ? ['type'] : null);
      }
      case 'tag': {
        if (v === 'none') return !it.tag ? ['tag'] : null;
        if (v === 'any') return it.tag ? ['tag'] : null;
        return it.tag === v ? ['tag'] : null;
      }
      case 'notes': case 'note':
        if (v === 'none') return !it.notes ? ['notes'] : null;
        return hasWords(it.notes, v) || it.notes.toLowerCase().includes(v) ? ['notes'] : null;
      case 'name': return hasWords(it.name, v) ? ['name'] : null;
      // exact-match variants (used by the triage buttons so "Fusion Rifle" doesn't also match "Linear Fusion Rifle")
      case 'exactname': return norm(it.name) === norm(v) ? ['name'] : null;
      case 'exacttype': return norm(it.type) === norm(v) ? ['type'] : null;
      case 'exactframe': case 'exactarchetype': return norm(it.frame) === norm(v) ? ['frame'] : null;
      case 'exactsource': return norm(it.source) === norm(v) ? ['source'] : null;
      case 'exactset': return norm(it.set) === norm(v) ? ['set'] : null;
      case 'rarity': return has(it.rarity, v) ? ['rarity'] : null;
      case 'element': case 'damage': case 'dmg': return has(it.element, v) ? ['element'] : null;
      case 'type': case 'weapontype': return has(it.type, v) ? ['type'] : null;
      case 'archetype': case 'frame': case 'intrinsic': return has(it.frame, v) ? ['frame'] : null;
      case 'source': return hasWords(it.source, v) ? ['source'] : null;
      case 'ammo': return has(it.ammo, v) ? ['ammo'] : null;
      case 'breaker': case 'champion': {
        if (v === 'none') return !anyBreaker(it) && it.kind === 'weapon' ? ['breaker'] : null;
        if (v === 'any') return anyBreaker(it) ? ['breaker'] : null;
        const id = BREAKER_ALIAS[norm(v)];
        return [it.breaker, it.abreaker].some(b => b && (id ? breakerId(b) === id : has(b, v))) ? ['breaker'] : null;
      }
      case 'set': case 'armorset': {
        if (v === 'none') return it.kind === 'armor' && !it.set ? ['set'] : null;
        if (v === 'any') return it.set ? ['set'] : null;
        return it.set && hasWords(it.set, v) ? ['set'] : null;
      }
      case 'desc': case 'perkdesc': case 'clarity': {
        // search the Clarity / Data Compendium text of the item's perks
        if (!ctx.defs || !v) return null;
        const hits = descHits(it, ctx.kw(v), ctx.defs);
        return hits.length ? hits : null;
      }
      case 'class': return has(it.equippable, v) ? ['equippable'] : null;
      case 'slot': case 'category': return has(it.category, v) ? ['type'] : null;
      case 'owner': case 'location': return has(it.owner, v) ? ['owner'] : null;
      case 'tertiary': case 'tertiarystat': return has(it.tertiary, v) ? ['tertiary'] : null;
      case 'tuning': case 'tunedstat': return has(it.tuning, v) ? ['tuning'] : null;
      case 'mw': case 'masterwork': return has(it.mwType, v) ? ['mw'] : null;
      case 'event': return has(it.event, v) ? ['event'] : null;
      case 'foundry': return has(it.foundry, v) ? ['foundry'] : null;
      case 'perk': case 'exactperk': case 'perksel': case 'perkname': {
        const exact = t.key === 'exactperk';
        const hits = it.perks.filter(p => (t.key !== 'perksel' || p.s) && (exact ? norm(p.n) === norm(v) : hasWords(p.n, v))).map(p => 'perk:' + p.n);
        if (!hits.length && (exact ? norm(it.frame) === norm(v) : has(it.frame, v)) && v) return ['frame'];
        return hits.length ? hits : null;
      }
      case 'power': return cmp(it.power, t.op, t.val) ? ['power'] : null;
      case 'tier': return cmp(it.tier, t.op, t.val) ? ['tier'] : null;
      case 'level': return cmp(it.level, t.op, t.val) ? ['level'] : null;
      case 'kills': return cmp(it.kills, t.op, t.val) ? ['kills'] : null;
      case 'season': return cmp(it.season, t.op, t.val) ? ['season'] : null;
      case 'year': return cmp(it.year, t.op, t.val) ? ['season'] : null;
      case 'energy': return cmp(it.energy, t.op, t.val) ? ['energy'] : null;
      case 'mwtier': return cmp(it.mwTier, t.op, t.val) ? ['mw'] : null;
      case 'rating': return cmp(it.rating, t.op, t.val) ? ['rating'] : null;
      case 'pve': return cmp(it.pve, t.op, t.val) ? ['rating'] : null;
      case 'pvp': return cmp(it.pvp, t.op, t.val) ? ['rating'] : null;
      case 'rank': return cmp(ctx.rank(it), t.op, t.val) ? ['rating'] : null;
      case 'count': return cmp(ctx.dupeCount[it.name + '|' + it.kind] || 0, t.op, t.val) ? ['name'] : null;
      case 'total': { const [k, val] = findStat(it.stats, 'total'); return cmp(val, t.op, t.val) ? ['stat:' + k] : null; }
      case 'stat': case 'basestat': {
        const src = t.key === 'basestat' && Object.keys(it.base).length ? it.base : it.stats;
        const [k, val] = findStat(src, t.sub); return cmp(val, t.op, t.val) ? ['stat:' + k] : null;
      }
      case 'text': default: {
        const needle = t.key === 'text' ? v : (t.key + ':' + v);
        // plain words for an item's own flags and rarity match the item, like the matching is: term
        // ("crafted" found only perks that mention crafting, not the crafted weapons: user report 2026-11-28)
        if (t.key === 'text') {
          const w = norm(v);
          if (w === 'crafted' && it.crafted) return ['crafted'];
          if (w === 'locked' && it.locked) return ['locked'];
          if (/^masterwork(ed)?$/.test(w) && (it.mwTier ?? 0) >= 10) return ['mw'];
          if (w === 'holofoil' && it.holofoil) return ['holofoil'];
          if (w === 'new' && it.isNew) return ['new'];
          if (/^(exotic|legendary|rare|uncommon|common)$/.test(w) && norm(it.rarity) === w) return ['rarity'];
        }
        if (hasWords(it.name, needle)) return ['name'];
        if (has(it.type, needle)) return ['type'];
        if (has(it.frame, needle)) return ['frame'];
        const ph = it.perks.filter(p => hasWords(p.n, needle)).map(p => 'perk:' + p.n);
        if (ph.length) return ph;
        if (it.notes.toLowerCase().includes(needle)) return ['notes'];
        if (hasWords(it.source, needle)) return ['source'];
        if (hasWords(it.set, needle)) return ['set'];
        if ([it.breaker, it.abreaker].some(b => b && has(b, needle))) return ['breaker'];
        // keywords inside perk / mod / set bonus / exotic descriptions (ignition, freeze, suppress…)
        const dh = descHits(it, ctx.kw(needle), ctx.defs);
        return dh.length ? dh : null;
      }
    }
  }
  // the alternatives of a query against one item: the union of what matched, or null
  function evalGroups(groups, it, ctx) {
    let matched = null;
    for (const g of groups) {
      const hits = new Set(); let ok = true;
      for (const t of g) {
        const h = evalTerm(t, it, ctx);
        if (t.neg ? h : !h) { ok = false; break; }
        if (!t.neg) h.forEach(x => hits.add(x));
      }
      if (ok) { matched = matched || new Set(); hits.forEach(x => matched.add(x)); }
    }
    return matched;
  }
  // returns Map(id -> Set(hitKeys)) of matching items
  function runQuery(parsed, items, ctx) {
    const res = new Map();
    if (!parsed.groups.length) { items.forEach(it => res.set(it.id, new Set())); return res; }
    for (const it of items) { const m = evalGroups(parsed.groups, it, ctx); if (m) res.set(it.id, m); }
    return res;
  }
  // Where a weapon's rating stands in this vault: rank(it) = the share (0–100) of your rated weapons of the same rarity that
  // score lower; outclassed(it) = you own a better-rated copy of the same weapon. Ratings bunch up (good vaults mostly
  // hold good rolls), so "low" and "top" only mean something next to the rest of the vault.
  function ratingRanks(items) {
    let by = null, best = null;
    const init = () => { by = new Map(); best = new Map(); for (const it of items) if (it.kind === 'weapon' && it.rating != null) { const r = norm(it.rarity), n = norm(it.name); if (!by.has(r)) by.set(r, []); by.get(r).push(it.rating); best.set(n, Math.max(best.get(n) ?? -1, it.rating)); } };
    return {
      rank: it => { if (it.kind !== 'weapon' || it.rating == null) return null; if (!by) init(); const l = by.get(norm(it.rarity)) || []; return l.length ? 100 * l.filter(r => r < it.rating).length / l.length : null; },
      outclassed: it => { if (it.kind !== 'weapon' || it.rating == null) return false; if (!by) init(); return (best.get(norm(it.name)) ?? -1) > it.rating; },
    };
  }
  function buildCtx(items, edited, defs) {
    const dupeCount = {};
    items.forEach(it => { const k = it.name + '|' + it.kind; dupeCount[k] = (dupeCount[k] || 0) + 1; });
    const kwCache = new Map();
    const kw = v => { if (!kwCache.has(v)) kwCache.set(v, keywordRe(v)); return kwCache.get(v); };
    return { dupeCount, edited: edited || new Set(), defs: defs || null, kw, ...ratingRanks(items) };
  }

  // ---------- sorting / grouping ----------
  const RAR_ORDER = { exotic: 0, legendary: 1, rare: 2, uncommon: 3, common: 4 };
  const TAG_ORDER = { favorite: 0, keep: 1, infuse: 2, archive: 3, junk: 4, '': 5 };
  function sortVal(it, key) {
    if (key.startsWith('stat:')) { const [, v] = findStat(it.stats, key.slice(5)); return v; }
    switch (key) {
      case 'rating': return it.rating; case 'pve': return it.pve; case 'pvp': return it.pvp;
      case 'power': return it.power; case 'tier': return it.tier; case 'name': return it.name.toLowerCase();
      case 'rarity': return RAR_ORDER[norm(it.rarity)] ?? 9; case 'tag': return TAG_ORDER[it.tag] ?? 6;
      case 'type': return it.type; case 'frame': return it.frame; case 'element': return it.element;
      case 'season': return it.season; case 'source': return it.source; case 'kills': return it.kills;
      case 'total': return findStat(it.stats, 'total')[1];
      case 'ammo': return AMMO_ORDER[norm(it.ammo)] ?? null;
      case 'breaker': return breakerId(anyBreaker(it));
      case 'crafted': return it.crafted ? 1 : 0;
      case 'set': return it.set ? it.set.toLowerCase() : null;
      case 'class': return it.equippable || null;
      default: return null;
    }
  }
  function sortItems(arr, key, dir) {
    const d = dir === 'asc' ? 1 : -1;
    return arr.sort((a, b) => {
      const x = sortVal(a, key), y = sortVal(b, key);
      if (x == null && y == null) return a.name.localeCompare(b.name);
      if (x == null) return 1; if (y == null) return -1;
      const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return c ? c * d : a.name.localeCompare(b.name);
    });
  }
  function groupKey(it, g) {
    switch (g) {
      case 'type': return it.type || '—'; case 'frame': return it.frame || '—'; case 'element': return it.element || '—';
      case 'rarity': return it.rarity || '—'; case 'tier': return it.tier != null ? 'Tier ' + it.tier : 'No tier';
      case 'tag': return it.tag || 'untagged'; case 'source': return sourceName(it.source) || '—';
      case 'season': return it.season != null ? 'Season ' + it.season : '—'; case 'name': return it.name;
      case 'class': return it.equippable || '—'; case 'ammo': return it.ammo || '—';
      case 'breaker': return anyBreaker(it) || 'No breaker';
      case 'set': return it.set || 'No set bonus';
      case 'crafted': return it.crafted ? 'Crafted' : 'Not crafted';
      default: return '';
    }
  }
  // order for group headers where alphabetical is wrong
  function groupOrder(g, name) {
    if (g === 'ammo') return AMMO_ORDER[norm(name)] ?? 9;
    if (g === 'breaker') return breakerId(name) ?? 9;
    if (g === 'set') return name === 'No set bonus' ? 1 : 0;
    return null;
  }

  // ---------- build maker: element keyword synergies ----------
  // Every build piece (super, abilities, aspects, fragments, weapons, armor, mods) is read from its own description
  // text (Bungie + Clarity; the Data Compendium only where neither has text). For each keyword we decide, per
  // sentence, whether the piece PRODUCES it ("make you radiant", "targets are scorched"), USES it ("while radiant",
  // "defeating scorched targets") or only MENTIONS it. Sentences that negate ("does not", "cannot") are skipped.
  // A producer and a user of the same keyword form an interaction; the sentence is kept as evidence.
  const SYN = [
    ['scorch', 'Scorch', 'solar', 'scorch'], ['ignite', 'Ignition', 'solar', 'ignit'], ['radiant', 'Radiant', 'solar', 'radian'],
    ['restoration', 'Restoration', 'solar', '\\brestoration\\b'], ['cure', 'Cure', 'solar', '\\bcur(?:e|es|ed|ing)\\b'],
    ['firesprite', 'Firesprite', 'solar', 'firesprite'], ['sunspot', 'Sunspot', 'solar', 'sunspot'],
    ['jolt', 'Jolt', 'arc', 'jolt'], ['blind', 'Blind', 'arc', '\\bblind'], ['amplified', 'Amplified', 'arc', 'amplif'],
    ['ionictrace', 'Ionic Trace', 'arc', 'ionic trace'], ['boltcharge', 'Bolt Charge', 'arc', 'bolt charge'],
    ['volatile', 'Volatile', 'void', 'volatil'], ['weaken', 'Weaken', 'void', 'weaken'], ['suppress', 'Suppress', 'void', 'suppress'],
    ['devour', 'Devour', 'void', 'devour'], ['overshield', 'Overshield', 'void', 'overshield'], ['invisible', 'Invisibility', 'void', 'invisib'],
    ['voidbreach', 'Void Breach', 'void', 'void breach'],
    ['slow', 'Slow', 'stasis', '\\bslow(?:s|ed|ing)?\\b'], ['freeze', 'Freeze', 'stasis', 'freez|frozen'], ['shatter', 'Shatter', 'stasis', 'shatter'],
    ['crystal', 'Stasis crystal', 'stasis', 'crystal'], ['shard', 'Stasis shard', 'stasis', '\\bshards?\\b'], ['frostarmor', 'Frost Armor', 'stasis', 'frost armor'],
    ['sever', 'Sever', 'strand', '\\bsever'], ['suspend', 'Suspend', 'strand', 'suspen'], ['unravel', 'Unravel', 'strand', 'unravel'],
    ['wovenmail', 'Woven Mail', 'strand', 'woven mail'], ['threadling', 'Threadling', 'strand', 'threadling'], ['tangle', 'Tangle', 'strand', 'tangle'],
    ['transcend', 'Transcendence', 'prism', 'transcend'],
    ['orb', 'Orbs of Power', '', 'orbs? of (?:power|light)'], ['armorcharge', 'Armor Charge', '', 'armor charge'],
    ['finisher', 'Finisher', '', 'finisher'], ['healing', 'Healing', '', '\\bheal(?:s|ed|ing)?\\b'],
    ['grenadeenergy', 'Grenade energy', '', 'grenade energy'], ['meleeenergy', 'Melee energy', '', 'melee energy'],
    ['classenergy', 'Class ability energy', '', 'class ability energy'], ['superenergy', 'Super energy', '', 'super energy'],
  ].map(([k, l, el, re]) => ({ k, l, el, re: new RegExp(re, 'gi') }));
  const SYN_BY = Object.fromEntries(SYN.map(s => [s.k, s]));
  // ability energy is "used" by the build's own ability of that kind (super, grenade, melee, class ability)
  const ENERGY_OF = { grenadeenergy: 'grenade', meleeenergy: 'melee', classenergy: 'classAbility', superenergy: 'super' };
  const USE_W = /^(against|at|on|to|defeating|killing|damaging|while|whilst|when|whenever|if|pick|picking|picks|collect\w*|absorb\w*|consum\w*|from|affected|extend\w*|duration|destroy\w*|shooting|breaking|hitting|requires?|have|has|having)$/;
  const PROD_W = /^(make|makes|making|become|becomes|becoming|grant|grants|granting|gain|gains|gaining|apply|applies|applying|create|creates|creating|spawn|spawns|spawning|generate|generates|cause|causes|inflict|inflicts|emit|emits|summon|summons|are|is|be|get|gets|leave|leaves|release|releases|produce|produces|return|returns|restore|restores|refund|refunds|give|gives|into|cast|casts|spread|spreads|spreading|trigger|triggers)$/;
  const NEG = /\b(does not|doesn't|do not|don't|cannot|can't|no longer|will not|won't|unable)\b/i;
  const TARGETY = /^\s*(targets?|combatants?|enemies|enemy|foes?|them|nearby|the target|you|allies)\b/i;
  const sentences = t => String(t || '').split(/(?<=[.!?])\s+|\n+|•/).map(x => x.trim()).filter(x => x.length > 2);
  // role of one keyword occurrence: the nearest trigger word before it in the same clause decides
  function roleAt(clause, idx, tok) {
    const words = clause.slice(0, idx).toLowerCase().split(/[^a-z']+/).filter(Boolean).reverse();
    // nearest trigger wins; "use" words count only within 3 words ("defeating scorched", "while radiant"),
    // "produce" words within 6 ("make you and nearby allies radiant", "cause targets to become severed")
    for (let i = 0; i < Math.min(6, words.length); i++) { if (i < 3 && USE_W.test(words[i])) return 'u'; if (PROD_W.test(words[i])) return 'p'; }
    if (TARGETY.test(clause.slice(idx + tok.length)) && !/ed$/i.test(tok)) return 'p';   // "scorches targets", not "scorched targets"
    if (/ing$/i.test(tok)) return 'p';                                              // "a scorching explosion"
    return 'm';
  }
  // text -> { key: { p?: evidence, u?: evidence, m?: evidence } }; src labels where the text came from
  function synTags(parts) {
    const out = {};
    for (const [src, text] of parts) for (const sen of sentences(text)) {
      if (NEG.test(sen)) continue;
      for (const s of SYN) {
        s.re.lastIndex = 0; let m;
        while ((m = s.re.exec(sen))) {
          const cs = sen.lastIndexOf(',', m.index) + 1;                  // clause start
          const tok = m[0] + (sen.slice(m.index + m[0].length).match(/^[a-z]*/i)?.[0] || '');   // whole word: scorch -> scorches
          const role = roleAt(sen.slice(cs), m.index - cs, tok);
          const t = (out[s.k] ||= {});
          if (!t[role]) t[role] = { src, text: sen.length > 260 ? sen.slice(0, 257) + '…' : sen };
        }
      }
    }
    return out;
  }
  // description text of a plug / ability by name: [[source, plainText], …]
  function pieceText(name, defs, bungie, kind, ph) {
    const i = perkInfo(name, defs, kind, ph) || {};
    const out = [];
    const bd = bungie || i.bd; if (bd) out.push(['Bungie', bd]);
    if (i.cl) out.push(['Clarity', stripTags(String(i.cl.h || '').replace(/<\/div>|<br>/g, '\n'))]);
    if (!out.length && i.dc?.h) out.push(['Data Compendium', stripTags(String(i.dc.h).replace(/<\/div>|<br>/g, '\n'))]);
    return out;
  }
  // slots
  const W_SLOTS = ['kinetic', 'energy', 'power'], A_SLOTS = ['head', 'arms', 'chest', 'legs', 'class'];
  const weaponSlot = it => /kinetic/i.test(it.category) ? 'kinetic' : /energy/i.test(it.category) ? 'energy' : /power|heavy/i.test(it.category) ? 'power' : '';
  function armorSlot(it) {
    const t = `${it.category} ${it.type}`.toLowerCase();
    return /helmet|head/.test(t) ? 'head' : /gauntlet|arms|glove/.test(t) ? 'arms' : /chest/.test(t) ? 'chest' : /leg|boots|greaves|strides/.test(t) ? 'legs' : /class item|bond|mark|cloak/.test(t) ? 'class' : '';
  }
  const SUB_SINGLE = ['super', 'classAbility', 'movement', 'melee', 'grenade'];
  const subOf = (b, defs) => defs?.sub?.[b?.cls]?.[b?.el] || null;
  // choices a player makes; Prismatic's prism_grenade socket is the fixed transcendence grenade, shown with Transcendence
  const subList = (sc, sec) => sec === 'grenade' ? (sc?.s?.grenade || []).filter(a => !/prism_grenade$/.test(a.c || '')) : sec === 'transcendence' ? [...(sc?.s?.transcendence || []), ...(sc?.s?.grenade || []).filter(a => /prism_grenade$/.test(a.c || ''))] : (sc?.s?.[sec] || []);
  const findSub = (sc, sec, h) => subList(sc, sec).find(a => a.h === h) || null;
  // fragment slots: the chosen aspects' capacities (Bungie energyCapacity)
  const fragSlots = (b, defs) => (b?.sub?.aspects || []).reduce((n, h) => n + (findSub(subOf(b, defs), 'aspects', h)?.fc || 0), 0);
  // keep a build's choices inside the game's limits (2 aspects, fragments up to the aspects' slots, ≤3 mods a slot)
  function normBuild(b, defs) {
    const sc = subOf(b, defs);
    b.sub ||= {}; b.w ||= {}; b.a ||= {}; b.mods ||= {};
    for (const k of SUB_SINGLE) if (b.sub[k] != null && !findSub(sc, k, b.sub[k])) delete b.sub[k];
    b.sub.aspects = [...new Set((b.sub.aspects || []).filter(h => findSub(sc, 'aspects', h)))].slice(0, 2);
    b.sub.fragments = [...new Set((b.sub.fragments || []).filter(h => findSub(sc, 'fragments', h)))].slice(0, fragSlots(b, defs));
    // armor mods follow the chosen piece's own sockets (general, slot, tuning, artifice, raid…): b.mods[slot][i] is
    // the mod in socket i of modLayout (null = empty); stored names that don't fit a socket move to one that fits
    for (const s of A_SLOTS) b.mods[s] = placeMods(b.mods[s], modLayout(b.a?.[s]?.hash, defs), s, defs);
    b.art = artValid(b.art, artOf(b, defs));
    return b;
  }
  // artifacts (Monument of Triumph): defs.artp = [{h, n, d, i, p: [[hash, name, tier, text, icon]]}]. One artifact per
  // build, 7 perk slots: 2 take tier-1 perks, 3 take tier 1-2, 2 take any tier (Bungie socket categories).
  const ART_MAX = 7, ART_SLOTS = [2, 3, 2];
  const artOf = (b, defs) => (defs?.artp || []).find(a => a.h === b?.artA) || null;
  // which of the 7 slots each chosen perk sits in, like the in-game artifact: row 0 = 2 tier-1 slots, row 1 = 3 slots for
  // tier 1-2, row 2 = 2 slots for any tier. Higher tiers take their only rows first, tier 1 fills from the top.
  function artSlots(list, art) {
    const rows = ART_SLOTS.map(n => Array(n).fill(null));
    const ps = (list || []).map(h => art?.p.find(x => x[0] === h)).filter(Boolean).sort((x, y) => y[2] - x[2]);
    for (const p of ps) { for (let r = p[2] - 1; r < 3; r++) { const k = rows[r].indexOf(null); if (k >= 0) { rows[r][k] = p; break; } } }
    return rows;
  }
  function artValid(list, art) {
    const out = []; const n = [0, 0, 0];
    for (const h of Array.isArray(list) ? list : []) {
      const p = art?.p.find(x => x[0] === h); if (!p || out.includes(h)) continue;
      const t = p[2]; const fits = out.length < ART_MAX && (t < 3 || n[2] < ART_SLOTS[2]) && (t < 2 || n[1] + n[2] < ART_SLOTS[1] + ART_SLOTS[2]);
      if (fits) { out.push(h); n[t - 1]++; }
    }
    return out;
  }
  // every piece of a build with its text: { g: group, slot, n: name, label, it?, parts }
  // lite: without the description texts (Core.fillSearch grades thousands of drafts and only needs the pieces)
  function buildPieces(b, defs, byId, lite = false) {
    const text = lite ? () => [] : pieceText;
    const out = []; const sc = subOf(b, defs);
    out.subEl = b.el;
    if (sc) {
      const SEC_L = { super: 'Super', classAbility: 'Class ability', movement: 'Movement', melee: 'Melee', grenade: 'Grenade', aspects: 'Aspect', fragments: 'Fragment' };
      // an ability's own element (Prismatic borrows abilities from the other subclasses)
      const elOf = (k, n) => b.el !== 'prism' ? b.el : Object.entries(defs.sub[b.cls] || {}).find(([e, s]) => e !== 'prism' && (s.s[k] || []).some(x => x.n === n))?.[0] || '';
      for (const k of SUB_SINGLE) { const a = findSub(sc, k, b.sub?.[k]); if (a) out.push({ g: 'subclass', slot: k, n: a.n, label: SEC_L[k], el: elOf(k, a.n), parts: text(a.n, defs, a.d) }); }
      for (const k of ['aspects', 'fragments']) for (const h of b.sub?.[k] || []) { const a = findSub(sc, k, h); if (a) out.push({ g: 'subclass', slot: k, n: a.n, label: SEC_L[k], ...(k === 'aspects' ? { ael: elOf(k, a.n) } : {}), st: a.st, parts: text(a.n, defs, a.d) }); }
      for (const a of subList(sc, 'transcendence')) out.push({ g: 'subclass', slot: 'transcendence', n: a.n, label: 'Transcendence', parts: text(a.n, defs, a.d) });
    }
    const itemPieces = (it, slot, g) => {
      const label = g === 'weapon' ? { kinetic: 'Kinetic', energy: 'Energy', power: 'Power' }[slot] : { head: 'Helmet', arms: 'Arms', chest: 'Chest', legs: 'Legs', class: 'Class item' }[slot];
      const sk = sockets(it, defs);
      const perks = g === 'weapon' ? [...sk.intrinsic, ...sk.exotic, ...sk.cols.flatMap(c => c.perks.filter(p => p.s && c.ty !== 'b' && c.ty !== 'm')), ...sk.catalyst.filter(p => p.s)] : [...sk.exotic];
      const parts = [];
      for (const p of perks) for (const [src, t] of text(p.n, defs, null, it.kind, intrinsicHash(it, p.n, defs))) parts.push([`${p.n} · ${src}`, t]);
      if (g === 'weapon' && /exotic/i.test(it.rarity) && !perks.length && defs?.dcx?.[norm(it.name)]) parts.push(['Data Compendium', stripTags(defs.dcx[norm(it.name)])]);
      out.push({ g, slot, n: it.name, label, it, parts });
    };
    for (const s of W_SLOTS) { const it = byId?.get(b.w?.[s]?.id); if (it) itemPieces(it, s, 'weapon'); }
    for (const s of A_SLOTS) { const it = byId?.get(b.a?.[s]?.id); if (it) itemPieces(it, s, 'armor'); }
    // armor set bonuses that the chosen pieces complete
    const setN = {};
    for (const s of A_SLOTS) { const it = byId?.get(b.a?.[s]?.id); const si = it && defs?.as?.[it.hash]; if (si != null) setN[si] = (setN[si] || 0) + 1; }
    for (const [si, n] of Object.entries(setN)) for (const p of defs.sets[si]?.p || []) if (n >= p.c) out.push({ g: 'armor', slot: 'set', n: p.n, label: `${defs.sets[si].n} · ${p.c}-piece bonus`, parts: [['Bungie', p.d]] });
    for (const s of A_SLOTS) for (const n of (b.mods?.[s] || []).filter(n => n && n !== MOD_NONE && !modLocked(n, defs))) out.push({ g: 'mod', slot: s, n, label: 'Armor mod', parts: text(n, defs, null, 'armor') });
    // artifact perks (one artifact per build)
    const art = artOf(b, defs);
    for (const h of b.art || []) { const p = art?.p.find(x => x[0] === h); if (p) out.push({ g: 'artifact', slot: 'artifact', n: p[1], label: `${art.n} · tier ${p[2]}`, parts: p[3] ? [['Bungie', p[3]]] : [] }); }
    for (const p of out) p.subEl = b.el;
    return out;
  }
  // ---------- curated interactions (data/interactions → window.VS_IX; see data/interactions/README.md) ----------
  // ix = { t: {term: {l, kind, el, def}}, p: {pieceId: [effect…]}, pending: [pieceId…] }. Every effect was written by
  // reading the piece's Bungie / Clarity / Compendium text and carries an exact quote. Conditions are checked against
  // the build; effects whose conditions fail are listed as inactive with the reason, never shown as interactions.
  const ABIL_TERM = { super: 'super', classAbility: 'classability', movement: 'movement', melee: 'melee', grenade: 'grenade' };
  const FAMILY = [[/\brift\b/i, 'rift'], [/barricade/i, 'barricade'], [/dodge/i, 'dodge']];
  const PROVIDE = new Set(['creates', 'applies', 'grants']), CONSUME = new Set(['uses', 'modifies', 'consumes']);
  const ENERGY_ABIL = { grenadeenergy: 'grenade', meleeenergy: 'melee', classenergy: 'classAbility', superenergy: 'super' };
  const SLOT_L = { super: 'Super', classAbility: 'class ability', movement: 'movement', melee: 'melee', grenade: 'grenade' };
  // the curated record ids a build piece can have
  function ixIds(pc, defs) {
    if (pc.g === 'subclass') return ['sub:' + norm(pc.n)];
    if (pc.g === 'mod') return ['mod:' + norm(pc.n)];
    if (pc.g === 'weapon' && pc.it) {
      if (/exotic/i.test(pc.it.rarity)) return ['xw:' + norm(pc.it.name)];
      const sk = sockets(pc.it, defs);
      return [...new Set(sk.cols.flatMap(c => c.perks.filter(p => p.s)).map(p => 'wp:' + norm(p.n)))];
    }
    if (pc.g === 'armor' && pc.slot === 'set') return ['set:' + norm(pc.n)];
    if (pc.g === 'artifact') return ['art:' + norm(pc.n)];
    if (pc.g === 'armor' && pc.it) return /exotic/i.test(pc.it.rarity) ? ['xa:' + norm(pc.it.name)] : [];
    return [];
  }
  // exotic class items roll two Spirits per copy, and their record covers several: an effect of a Spirit counts only on a
  // copy that rolled it
  const rolledSpirit = (pc, e) => !/^spirit of /i.test(e.perk || '') || pc.g !== 'armor' || !pc.it || (pc.it.perks || []).some(p => p.s && norm(p.n) === norm(e.perk));
  const tLabel = (ix, t) => ix?.t?.[t]?.l || t;
  function ixEval(pieces, ix, defs, subEl) {
    const slotName = {}; for (const pc of pieces) if (pc.g === 'subclass' && ABIL_TERM[pc.slot]) slotName[pc.slot] = pc.n;
    const wEls = new Set(pieces.filter(p => p.g === 'weapon' && p.it).map(p => norm(p.it.element)));
    const fx = [];
    // Arc / Solar / Void deal Light damage, Stasis / Strand deal Darkness damage (Facet of Balance and friends)
    const lightDark = (i, el) => { const t = /^(arc|solar|void)$/.test(el) ? 'lightdamage' : /^(stasis|strand)$/.test(el) ? 'darknessdamage' : ''; if (t && ix?.t?.[t]) fx.push({ i, e: { do: 'creates', t }, implicit: 1 }); };
    pieces.forEach((pc, i) => {
      if (pc.g === 'weapon' && pc.it) {
        lightDark(i, norm(pc.it.element));
        // a weapon is weapon damage, its type (handcannon, glaive…), its element (solarweapon…) and its ammo (primaryweapon)
        const ty = norm(pc.it.type).replace(/^combat/, '');
        for (const t of ['weapon', ty, norm(pc.it.element) + 'weapon', /primary/i.test(pc.it.ammo) ? 'primaryweapon' : '']) if (t && ix?.t?.[t]) fx.push({ i, e: { do: 'creates', t }, implicit: 1 });
        // since Update 9.7.0 every weapon carries a Champion breaker, so any weapon can stun
        if (ix?.t?.stun) fx.push({ i, e: { do: 'applies', t: 'stun' }, implicit: 1 });
      }
      pc.ixIds = ixIds(pc, defs);
      const recs = pc.ixIds.map(id => [id, ix?.p?.[id]]).filter(x => x[1]);
      pc.ixState = recs.length ? 'curated' : pc.ixIds.some(id => ix?.pending?.includes(id)) ? 'pending' : 'none';
      for (const [id, list] of recs) list.forEach((e, k) => { if (rolledSpirit(pc, e)) fx.push({ i, e, key: `${id}#${k}` }); });
      // the chosen abilities are themselves things other pieces use, and they spend their own energy
      if (pc.g === 'subclass' && ABIL_TERM[pc.slot]) {
        fx.push({ i, e: { do: 'creates', t: ABIL_TERM[pc.slot] }, implicit: 1 });
        // your charged melee is powered melee damage (Heavy Handed, Impact Induction, Focusing Strike…)
        if (pc.slot === 'melee' && ix?.t?.poweredmelee) fx.push({ i, e: { do: 'creates', t: 'poweredmelee' }, implicit: 1 });
        // a Void grenade / melee / Super is Void ability damage (terms solarability, arcability, voidability…)
        if (pc.el && ['super', 'melee', 'grenade'].includes(pc.slot) && ix?.t?.[pc.el + 'ability']) fx.push({ i, e: { do: 'creates', t: pc.el + 'ability' }, implicit: 1 });
        if (pc.el && ['super', 'melee', 'grenade'].includes(pc.slot)) lightDark(i, pc.el);
        if (pc.slot === 'classAbility') for (const [re, t] of FAMILY) if (re.test(pc.n)) fx.push({ i, e: { do: 'creates', t }, implicit: 1 });
        for (const [t, sl] of Object.entries(ENERGY_ABIL)) if (sl === pc.slot) fx.push({ i, e: { do: 'uses', t }, implicit: 1 });
      }
    });
    // pickups: picking one up gives what the glossary says (a Firesprite grants grenade energy, an Orb of Power Super
    // energy), so the piece that creates it also feeds whatever spends that energy; it inherits the creator's conditions
    for (const f of [...fx]) { const tm = ix?.t?.[f.e.t]; if (!PROVIDE.has(f.e.do) || !Array.isArray(tm?.pick)) continue;
      for (const p of tm.pick) if (ix.t[p]) fx.push({ i: f.i, e: { do: 'grants', t: p, on: `picking up a ${tm.l}`, q: tm.q, s: String(tm.src || '').startsWith('compendium') ? 'compendium' : 'bungie', ...(f.e.if ? { if: f.e.if } : {}), ...(f.e.perk ? { perk: f.e.perk } : {}) }, key: (f.key || 'x') + '>pick:' + p, pick: f.e.t, ...(f.implicit ? { implicit: 1 } : {}) }); }
    // rounds: a buff that makes weapons of its element apply a debuff (Unraveling Rounds → Unravel), so what grants the rounds
    // also provides the debuff, with a weapon of that element (a weapon that grants them to itself is that weapon)
    for (const f of [...fx]) { const tm = ix?.t?.[f.e.t], to = tm?.then; if (!to || !ix.t[to] || !PROVIDE.has(f.e.do) || fx.some(g => g.i === f.i && g.e.t === to && PROVIDE.has(g.e.do))) continue;
      const cs = f.e.if || []; fx.push({ i: f.i, e: { do: 'applies', t: to, on: tm.l, q: tm.q, s: 'compendium', if: pieces[f.i]?.g === 'weapon' || cs.some(c => c.weapon) ? cs : [...cs, { weapon: tm.el }], ...(f.e.perk ? { perk: f.e.perk } : {}), ...(f.e.who ? { who: f.e.who } : {}) }, key: (f.key || 'x') + '>then:' + to, then: f.e.t, from: pieces[f.i]?.n }); }
    // what a debuff or buff leads to (Sever → a Tangle when the target dies, Devour → grenade energy on kills): the piece that
    // applies it provides that too, under its own conditions and the lead's. `build` marks what needs stacks first (100 Scorch)
    for (let k = 0; k < fx.length; k++) { const f = fx[k], tm = ix?.t?.[f.e.t]; if (!tm?.leads || !PROVIDE.has(f.e.do) || f.implicit) continue;
      for (const l of tm.leads) { const cs = [...(f.e.if || []), ...(l.if || [])], id = JSON.stringify(cs), kind = ix.t[l.t]?.kind;
        if (!kind || fx.some(g => g.i === f.i && g.e.t === l.t && PROVIDE.has(g.e.do) && (!(g.e.if || []).length || JSON.stringify(g.e.if) === id))) continue;
        fx.push({ i: f.i, e: { do: kind === 'object' ? 'creates' : kind === 'debuff' || kind === 'state' ? 'applies' : 'grants', t: l.t, on: l.on, q: l.q, s: l.src === 'ingame' ? 'bungie' : 'compendium', if: cs, ...(f.e.perk ? { perk: f.e.perk } : {}), ...(f.e.who ? { who: f.e.who } : {}), ...(f.e.vs ? { vs: f.e.vs } : {}) },
          key: (f.key || 'x') + '>lead:' + l.t, then: f.e.t, lead: 1, from: pieces[f.i]?.n, ...(l.build || f.build ? { build: 1 } : {}) }); } }
    const abilEl = Object.fromEntries(pieces.filter(p => p.g === 'subclass' && p.el && ABIL_TERM[p.slot]).map(p => [p.slot, p.el]));
    // a weapon's own perks (Physic, Golden Tricorn…) look at that weapon's element; anything else at every weapon in the build
    const wOk = (w, f) => { const own = pieces[f?.i]?.g === 'weapon' && pieces[f.i].it ? new Set([norm(pieces[f.i].it.element)]) : wEls;
      return ['super', 'grenade', 'melee'].includes(w) ? !!abilEl[w] && own.has(abilEl[w]) : own.has(w); };
    const names = new Set(pieces.filter(p => p.g === 'subclass').map(p => p.n)), items = new Set(pieces.filter(p => p.it).map(p => p.it.name));
    // the elements of the build's abilities and aspects: a Strand one allows Tangles on Prismatic, an Arc one Amplified
    const abilOf = new Set([subEl === 'prism' ? '' : subEl, ...pieces.filter(p => p.g === 'subclass').map(p => p.slot === 'aspects' ? p.ael : ['super', 'melee', 'grenade'].includes(p.slot) ? p.el : '')]);
    const fails = (c, provided, f) => c.any ? c.any.every(x => fails(x, provided, f)) : c.abil ? !abilOf.has(c.abil) : c.subclass ? (c.subclass === 'prismatic' ? 'prism' : c.subclass) !== subEl : c.piece ? !names.has(c.piece) : c.item ? !items.has(c.item) : c.slot ? !(c.is || []).includes(slotName[c.slot]) : c.weapon ? !(c.ty ? pieces.some(p => p.g === 'weapon' && p.it && p.it.type === c.ty && norm(p.it.element) === c.weapon) : wOk(c.weapon, f)) : c.superEl ? abilEl.super !== c.superEl : c.has ? !provided.has(c.has) : true;
    // an exotic's catalyst effects only count when that weapon has its catalyst applied (Core.catalyst)
    const catOf = new Map();
    const catGate = f => { const pc = pieces[f.i]; if (!f.e.perk || !defs?.cata?.[norm(f.e.perk)] || pc?.g !== 'weapon' || !pc.it) return [];
      if (!catOf.has(f.i)) catOf.set(f.i, catalyst(pc.it, defs)); const c = catOf.get(f.i);
      return c?.state === 'has' && norm(c.name) === norm(f.e.perk) ? [] : [{ catalyst: f.e.perk }]; };
    const unmetOf = (f, provided) => [...catGate(f), ...(f.e.if || []).filter(c => fails(c, provided, f))];
    let provided = new Set();
    for (let pass = 0; pass < 3; pass++) {           // `has` conditions can depend on other conditional effects
      const next = new Set();
      for (const f of fx) { f.unmet = unmetOf(f, provided); f.ok = !f.unmet.length; if (f.ok && PROVIDE.has(f.e.do)) next.add(f.e.t); }
      for (const f of fx) if (f.ok && f.e.do === 'counts' && next.has(f.e.t)) next.add(f.e.as);
      provided = next;
    }
    // providers per term, including "counts as" (a Void Soul counts as a grenade)
    const prov = new Map(); const addP = (t, p) => { if (!prov.has(t)) prov.set(t, []); prov.get(t).push(p); };
    for (const f of fx) if (f.ok && PROVIDE.has(f.e.do)) addP(f.e.t, { f });
    for (const c of fx) if (c.ok && c.e.do === 'counts') for (const p of [...(prov.get(c.e.t) || [])]) if (!p.via) addP(c.e.as, { f: p.f, via: c });
    // glossary "is a": a more specific term also provides the general one (a Void Overshield is an overshield)
    for (const [t, list] of [...prov.entries()]) for (const g of ix?.t?.[t]?.isa || []) for (const p of list) addP(g, { f: p.f, via: p.via, isa: t });
    // damage sources: what an effect's damage counts as (weapon, grenade, melee, classability, super…). Curated `dmg`
    // wins; otherwise the piece's own kind (a weapon deals weapon damage, your grenade grenade damage). Active
    // "counts" rules extend it (Well of Radiance: weapon → super; a Void Soul counts as a grenade).
    const counts = fx.filter(c => c.ok && c.e.do === 'counts');
    const LD = el => /^(arc|solar|void)$/.test(el) ? 'lightdamage' : /^(stasis|strand)$/.test(el) ? 'darknessdamage' : '';
    const natSrc = pc => {
      if (pc.g === 'weapon' && pc.it) { const el = norm(pc.it.element); return ['weapon', norm(pc.it.type).replace(/^combat/, ''), el + 'weapon', /primary/i.test(pc.it.ammo) ? 'primaryweapon' : '', LD(el)].filter(Boolean); }
      if (pc.g === 'subclass' && ABIL_TERM[pc.slot]) return [ABIL_TERM[pc.slot], pc.slot === 'melee' ? 'poweredmelee' : '', pc.el && ['super', 'melee', 'grenade'].includes(pc.slot) ? pc.el + 'ability' : '', LD(pc.el)].filter(Boolean);
      return [];
    };
    const srcOf = f => {
      const out = new Set(Array.isArray(f.e.dmg) ? f.e.dmg : f.e.by ? [] : natSrc(pieces[f.i]));
      if (f.e.by) out.add(f.e.by);
      for (let n = 0; n < 3; n++) for (const c of counts) if (out.has(c.e.t)) out.add(c.e.as);
      return out;
    };
    // nat: true = any build can enter it; nat: '<element>' = that subclass grants it intrinsically (Arc → Amplified)
    const natHas = t => { const n = ix?.t?.[t]?.nat; return n === true || (!!n && (n === subEl || abilOf.has(n))); };
    const links = [], gaps = [], unmatched = [];
    const abil = new Set(Object.values(ABIL_TERM));
    for (const c of fx) {
      if (!c.ok || !CONSUME.has(c.e.do)) continue;
      let ps = (prov.get(c.e.t) || []).filter(p => p.f.i !== c.i);
      // a payoff that needs a specific damage source (e.g. "weapon-applied scorch") only links to matching providers
      if (Array.isArray(c.e.from) && c.e.from.length && ps.length) {
        // a piece that provides the term itself is that kind of damage (an aspect that "creates" powered melee damage)
        const ok = ps.filter(p => { const s = srcOf(p.f); return c.e.from.includes(c.e.t) || c.e.from.some(x => s.has(x)); });
        if (!ok.length) { unmatched.push({ c, ps }); continue; }
        ps = ok;
      }
      // states you can always enter (jumping, sprinting, sliding, finishers, low health) are never missing
      if (!ps.length) { if (!c.implicit && c.e.do === 'uses' && !(prov.get(c.e.t) || []).length && !abil.has(c.e.t) && !natHas(c.e.t)) gaps.push(c); continue; }
      const seen = new Set();
      for (const p of ps) { const id = p.f.i + '>' + c.i; if (seen.has(id)) continue; seen.add(id); links.push({ t: c.e.t, l: tLabel(ix, c.e.t), from: p.f.i, to: c.i, pf: p.f, cf: c, via: p.via }); }
    }
    // "any of" payoffs (one quote naming several buffs / debuffs, e.g. Shieldcrush, Limit Break): once one alternative
    // links, the others aren't missing
    const linkedQ = new Set(links.map(l => l.to + '|' + (l.cf.e.q || '')));
    for (let k = gaps.length - 1; k >= 0; k--) if (gaps[k].e.q && linkedQ.has(gaps[k].i + '|' + gaps[k].e.q)) gaps.splice(k, 1);
    // a meaningful interaction has at least one curated side (not just "your grenade spends grenade energy")
    const real = links.filter(l => !(l.pf.implicit && l.cf.implicit));
    const keys = [];
    for (const l of real) {
      let k = keys.find(x => x.t === l.t);
      if (!k) keys.push(k = { t: l.t, l: l.l, el: ix?.t?.[l.t]?.el || '', kind: ix?.t?.[l.t]?.kind || '', p: [], u: [], links: [] });
      if (!k.p.includes(l.from)) k.p.push(l.from); if (!k.u.includes(l.to)) k.u.push(l.to); k.links.push(l);
    }
    const inactive = fx.filter(f => !f.ok && !f.implicit && !f.then && f.e.do !== 'counts').map(f => ({ ...f, why: f.unmet.map(function say(c) { return c.any ? c.any.map(say).join(' or ') : c.catalyst ? `needs ${c.catalyst} applied` : c.subclass ? `needs a ${c.subclass[0].toUpperCase() + c.subclass.slice(1)} subclass` : c.piece ? `needs ${c.piece}` : c.item ? `needs ${c.item}` : c.slot ? `needs ${c.is.join(' or ')} (${slotName[c.slot] ? 'you have ' + slotName[c.slot] : 'no ' + SLOT_L[c.slot] + ' chosen'})` : c.superEl ? `needs a ${c.superEl[0].toUpperCase() + c.superEl.slice(1)} Super` : c.ty ? `needs a ${c.weapon[0].toUpperCase() + c.weapon.slice(1)} ${c.ty.toLowerCase()}` : c.weapon ? (['super', 'grenade', 'melee'].includes(c.weapon) ? `needs a weapon matching your ${c.weapon}'s element` : pieces[f.i]?.g === 'weapon' ? `only when this weapon is ${c.weapon[0].toUpperCase() + c.weapon.slice(1)} (it's ${pieces[f.i].it?.element || 'unknown'})` : `needs a ${c.weapon[0].toUpperCase() + c.weapon.slice(1)} weapon`) : `needs ${tLabel(ix, c.has)}`; }) }));
    // damage resistance: active curated amounts per kind of incoming damage, stacked multiplicatively (each source
    // multiplies the damage you take by 1 - amount); the same `cat` counts once (highest). Situational sources (with a
    // trigger `on`) are totalled separately from always-on ones.
    const drFx = fx.filter(f => f.ok && f.e.do === 'grants' && f.e.t === 'damageresistance' && f.e.who !== 'allies' && typeof f.e.amt === 'number' && f.e.amt > 0 && f.e.amt < 100);
    // buffs whose glossary entry carries a resistance (Woven Mail 45%, Frost Armor…): granting the buff adds it, once
    for (const f of fx) { const d = f.ok && f.e.do === 'grants' && ix?.t?.[f.e.t]?.dr; if (d && typeof d.amt === 'number') drFx.push({ i: f.i, ok: true, key: 'term:' + f.e.t + '@' + f.i, e: { do: 'grants', t: 'damageresistance', amt: d.amt, vs: d.vs, cat: 'term:' + f.e.t, on: d.on || `while you have ${ix.t[f.e.t].l}`, q: d.q, s: 'compendium', note: d.note } }); }
    // the generic Resist buff ("Resist x2" in the quote) is one buff whoever grants it: only the highest counts
    for (const f of drFx) f.cat = f.e.cat || (/\bResist x\d/i.test(f.e.q || '') ? 'resist' : '');
    const ownPvp = new Set(drFx.filter(f => (f.e.vs || []).includes('players')).map(f => f.i));
    const dr = {};
    const subV = subEl && subEl !== 'prism' ? subEl : 'subclass';   // "matching your subclass element"
    for (const f of drFx) for (const v0 of (Array.isArray(f.e.vs) && f.e.vs.length ? f.e.vs : ['all'])) { const v = v0 === 'subclass' ? subV : v0; (dr[v] ||= { items: [] }).items.push(f); }
    // a `cat` counts once: the highest amount, or with `amts` the amount for the number of copies (15|25|30% for 1|2|3 mods)
    const amtOf = (f, n) => Array.isArray(f.e.amts) && f.e.amts.length ? f.e.amts[Math.min(n, f.e.amts.length) - 1] : f.e.amt;
    const stack = list => { const g = new Map(); for (const f of list) { const k = f.cat || f.key; const x = g.get(k) || { f, n: 0, best: 0 }; x.n++; x.best = Math.max(x.best, f.e.amt); x.f = f; g.set(k, x); } return Math.round((1 - [...g.values()].reduce((m, x) => m * (1 - (Array.isArray(x.f.e.amts) ? amtOf(x.f, x.n) : x.best) / 100), 1)) * 1000) / 10; };
    // a hit of one kind is also reduced by "all damage" resistance, and PvE kinds by "combatants" resistance
    for (const [v, b] of Object.entries(dr)) {
      const extra = v === 'all' ? [] : [...(dr.all?.items || []), ...(v !== 'players' && v !== 'combatants' ? dr.combatants?.items || [] : [])].filter(f => v !== 'players' || !ownPvp.has(f.i));   // a piece with its own PvP amount doesn't also add its PvE one
      const list = [...b.items, ...extra.filter(f => !b.items.includes(f))];
      b.always = stack(list.filter(f => !f.e.on)); b.all = stack(list); b.shared = new Set(list.filter(f => f.cat === 'resist').map(f => f.i)).size > 1; b.incl = extra.length ? [...new Set(extra.map(f => (f.e.vs || ['all']).includes('all') ? 'all' : 'combatants'))] : [];
    }
    return { fx, els: abilOf, links: real, keys, gaps, inactive, unmatched, dr, srcOf, pending: pieces.map((pc, i) => pc.ixState === 'pending' ? i : -1).filter(i => i >= 0) };
  }
  const synergy = (pieces, ix, defs, subEl) => ixEval(pieces, ix, defs, subEl);
  const DR_VS = { all: 'All incoming damage', combatants: 'Combatants (PvE)', players: 'Players (PvP)', melee: 'Melee', ranged: 'Ranged', explosive: 'Explosive', sniper: 'Sniper', precision: 'Precision', solar: 'Solar', arc: 'Arc', void: 'Void', stasis: 'Stasis', strand: 'Strand', kinetic: 'Kinetic', elemental: 'Elemental', blocked: 'Blocked attacks', subclass: 'Your subclass element' };
  // ---------- build purpose + build-crafting judgement (data/interactions/philosophy.json → ix.ph; see its README) ----------
  // Suggestions put a piece's own strength first (Aegis tiers, mod values), then how well it suits what the build is
  // for, and keyword links last and capped: synergy for its own sake must not outrank a piece that does the job.
  const roleOf = (r, ix) => (ix?.ph?.purposes || []).some(p => p.id === r) ? r : '';
  const MOD_EL = { 'Thermodynamic Siphon': ['solar', 'stasis'], 'Kinetic Charge Siphon': ['kinetic', 'arc'], 'Kinetic Entropy Siphon': ['kinetic', 'void'], 'Kinetic Thermal Siphon': ['kinetic', 'solar'] };
  const PH_EL = /\b(Arc|Solar|Void|Stasis|Strand|Kinetic|Harmonic)\b/g;
  // the philosophy row of a mod, and the weapon elements it works with ('harmonic' = your Super's element)
  const RULES = new WeakMap();
  function modRule(n, ix) {
    const key = String(n || ''), l = ix?.ph?.mods; if (!l) return null; let c = RULES.get(l); if (!c) RULES.set(l, c = new Map());
    if (!c.has(key)) c.set(key, modRuleNew(key, ix)); return c.get(key);
  }
  function modRuleNew(key, ix) {
    const bare = key.replace(PH_EL, '{el}');
    const m = (ix?.ph?.mods || []).find(m => m.names.includes(key)) || (ix?.ph?.mods || []).find(m => m.names.includes(bare));
    return m ? { ...m, els: MOD_EL[key] || (key.match(PH_EL) || []).map(x => x.toLowerCase()) } : null;
  }
  const wepFits = (it, need) => (!need.ty || need.ty.includes(it.type)) && (!need.el || need.el.includes(norm(it.element))) && (!need.fr || new RegExp(need.fr, 'i').test(it.frame || '')) && (!need.leg || !isExo(it))
    && (!need.ammo || (need.ammo === 'notprimary' ? !/primary/i.test(it.ammo || '') : norm(it.ammo) === need.ammo))
    && (!need.perk || (it.perks || []).some(x => x.s !== false && norm(x.n) === norm(need.perk)));
  const avg = a => a.length ? a.reduce((n, x) => n + x, 0) / a.length : null;
  // exotics built around one ability or weapon type (ph.pieceNeeds): is it here, is there still room for it, and its name
  const meetsNeed = (q, pieces) => !q || pieces.some(p => q.sub ? p.g === 'subclass' && q.sub.some(x => norm(p.n).includes(norm(x))) : p.g === 'weapon' && p.it && q.wty.includes(p.it.type));
  const needFull = (q, pieces) => q.sub ? ['super', 'melee', 'grenade', 'classAbility'].every(s => pieces.some(p => p.slot === s)) : pieces.filter(p => p.g === 'weapon').length > 2;
  const needText = q => q.n || (q.sub || q.wty.map(x => (/^[AEIOU]/.test(x) ? 'an ' : 'a ') + x)).join(' or ');
  const offNote = (af, role) => af?.off?.['*'] || af?.off?.[role] || '';
  // how an exotic holds up (ph.exotics): [{ k: 'fades' | 'holds' | 'swap' | 'cost', l: label, d: why }]
  function exoticLabels(n, ix) { const E = ix?.ph?.exotics, r = E?.pieces?.[norm(n)]; if (!r) return []; return Object.keys(E.kinds).filter(k => typeof r[k] === 'string').map(k => ({ k, l: E.kinds[k], d: r[k] })); }
  // { tier, base, role, note, off }: strength (0-10) and purpose bonus of one piece, before links. off = it does nothing here.
  function pieceWorth(pc, rest, ix, defs, role, copies = 0, size = '') {
    const ph = ix?.ph, ae = defs?.ae; const r = { tier: '', base: 0, role: 0, note: '', off: false };
    if (!ph) return r;
    const pts = t => ph.tier[t] ?? 0; const k = norm(pc.n); const weps = rest.filter(p => p.g === 'weapon' && p.it).map(p => p.it);
    const byTags = tags => { const w = ph.tags[role]; if (!w || !tags?.length) return 0; if (tags.every(t => t === ph.off[role])) return -ph.offCost; return Math.max(0, ...tags.map(t => w[t] || 0)); };
    const byJobs = () => { if (!role) return 0; const ts = new Set((pc.fxOk || []).map(e => e.t)); return Math.max(0, ...Object.values(ph.jobs).filter(j => j.t.some(t => ts.has(t))).map(j => j.v[role] || 0)); };
    if (pc.g === 'mod') {
      const m = modRule(pc.n, ix); if (!m) return r;
      r.base = (m.v[role] ?? m.v['']) * (m.x[Math.min(copies, m.x.length - 1)] ?? 1);
      if (copies && m.max && copies >= m.max) r.note = m.why;
      // an artifact perk that already gives what this mod does (ph.clash)
      const twin = (ph.clash || []).filter(c => c.b.mod === k).map(c => rest.find(p => isPiece(p, c.a))).find(Boolean); if (twin) { r.base *= 0.2; r.note = `${twin.n} already does this`; }
      if ((m.wel || m.ammo) && weps.length) {
        const sup = rest.find(p => p.slot === 'super')?.el || pc.subEl; const els = m.wel ? m.els.map(e => e === 'harmonic' ? sup : e) : null;
        if (!weps.some(it => wepFits(it, { el: els, ammo: m.ammo }))) { r.off = true; r.note = `no ${[els?.join(' or '), m.ammo === 'notprimary' ? 'special or heavy' : m.ammo].filter(Boolean).join(' ')} weapon in this build`; }
      } else if (m.wel || m.ammo) r.base *= 0.5;
      if (m.one && rest.some(p => p.g === 'mod' && p.n !== pc.n && modRule(p.n, ix)?.one === m.one)) { r.base *= 0.2; r.note = `another ${m.one} mod is already in this build`; }
      return r;
    }
    if (pc.g === 'weapon' && pc.it) {
      const it = pc.it, h = String(it.hash || ''); const x = exoRow(it, rest, ix, ae), w = ae?.wh?.get(h);
      if (x) { r.tier = x.t; r.note = x.lacks || ''; r.base = pts(x.t); if (role) r.role = (ph.marks[x[ph.use[role]]] ?? 0) * (role === 'surv' ? 0.5 : 1); if (role === 'surv' && x.tags.includes('survivability')) r.role += 3; return r; }
      // a legendary's tier ranks it inside its own weapon type; its frame's tier says how good that type is
      const arch = ae ? aegisArch(ae, it.type, it.frame, it.ammo).map(a => a.t).filter(Boolean) : [];
      r.tier = w?.t || ''; const b = avg([...(w?.t ? [pts(w.t)] : []), ...(arch.length ? [pts(arch[0])] : [])]); r.base = b ?? 0;
      if (role) r.role = Math.max(0, ...ph.weapons.filter(y => wepFits(it, y)).map(y => y.v[role] || 0));
      return r;
    }
    if (pc.g === 'armor') {
      const x = pc.slot === 'set' ? null : ae?.xa?.get(k); if (!x) { r.role = byJobs(); return r; }
      r.tier = x.t; r.base = pts(x.t); if (role) r.role = Math.max(...ph.useArmor[role].map(m => ph.marks[x[m]] ?? 0));
      // built around an ability or weapon this build has chosen not to bring: it keeps only a share of its worth
      const q = ph.pieceNeeds?.[k]; if (q && !meetsNeed(q, rest) && needFull(q, rest)) { r.base *= q.keep ?? ph.idle; r.role = Math.min(0, r.role); r.note = `needs ${needText(q)}`; }
      return r;
    }
    if (pc.g === 'artifact') {
      const row = (ae?.am?.get(k) || [])[0]; if (row) { r.tier = row.t; r.base = pts(row.t); r.role = byTags(row.tags); }
      const need = ph.needs['art:' + k];
      if (need?.solo && size !== '1') { r.base *= ph.idle; r.role = 0; r.note = 'only works when you play alone'; }
      else if (need && !need.solo && !weps.some(it => wepFits(it, need))) { r.off = true; r.note = `needs a ${[need.leg ? 'non-exotic' : '', need.el?.join(' or '), need.ty?.join(' or ') || 'weapon', need.fr ? '(micro-missile frame)' : ''].filter(Boolean).join(' ')}`; }
      // ph.artFit: worth more in a small team, for a purpose, with a piece or an Overload weapon; or only with one piece
      const af = ph.artFit?.[k]; if (af && !r.off) {
        const has = q => rest.some(p => isPiece(p, q)), off = offNote(af, role); if (off) { r.off = true; r.note = off; }
        if (af.less && !weps.some(it => wepFits(it, af.less))) r.role -= af.less.by;
        if (af.only && !af.only.some(has)) { r.base *= ph.idle; r.role = Math.min(0, r.role); r.note = af.n; }
        r.role += (af.size?.[size] || 0) + (af.role?.[role] ?? 0) + (af.with?.some(has) ? af.add : 0) + (af.brk && weps.some(it => new RegExp(af.brk === 'overload' ? 'overload|disruption' : af.brk, 'i').test(it.breaker || '')) ? af.add : 0);
      }
      return r;
    }
    if (pc.g === 'subclass') {
      const ab = SUB_SINGLE.includes(pc.slot) ? ph.abilities[k] : null;
      // a choice an exotic already covers or doesn't add up with (ph.clash with keep) is worth only that share
      const cover = (ph.clash || []).find(c => c.keep && c.b === k && rest.some(p => isPiece(p, c.a))), less = () => { if (cover) { r.base *= cover.keep; r.role = Math.min(0, r.role); r.note = `adds little next to ${rest.find(p => isPiece(p, cover.a)).n}`; } return r; };
      if (ab) { r.base = ab[role] || 0; return less(); }
      const row = pc.slot === 'aspects' ? ae?.asp?.get(k) : pc.slot === 'fragments' ? ae?.fr?.get(k) : null;
      if (row) { r.tier = row.t; r.base = pts(row.t); }
      r.role = Math.max(row?.tags?.length ? byTags(row.tags) : byJobs(), ph.escapes[k]?.[role] || 0); less();
    }
    return r;
  }
  // the piece (not a mod) that already heals you on every Orb of Power, which makes orb-healing mods redundant
  const orbHealer = (pieces, ev, me = -1) => pieces.find((p, i) => i !== me && p.g !== 'mod' && ev.fx.some(f => f.i === i && f.ok && f.e.do === 'uses' && f.e.t === 'orbofpower')
    && ev.fx.some(f => f.i === i && f.ok && f.e.do === 'grants' && f.e.who !== 'allies' && (f.e.t === 'healing' || f.e.t === 'restoration')));
  // ---------- job checklist: does this build cover what its purpose asks for? (ph.checklist) ----------
  // Each source counts 2 (does the job alone) or 1 (helps); 2 points = covered, 1 = light. Returns
  // { jobs: [{ id, l, d, fix, need, state: have|light|none, by: [{ i, w }] }], notes: [text] }, or null without data.
  function buildJobs(pieces, ev, ix, defs, role) {
    const ph = ix?.ph, ae = defs?.ae; if (!ph?.checklist) return null; role = roleOf(role, ix);
    const waits = new Set(ev.gaps.map(g => g.i));
    // exotics built around one ability or weapon type do nothing for a job without it (ph.pieceNeeds)
    const needOf = pc => (pc.g === 'armor' || pc.g === 'weapon') ? ph.pieceNeeds?.[norm(pc.n)] : null;
    const idle = pieces.map((pc, i) => { const own = ev.fx.filter(f => f.i === i && !f.implicit); return !meetsNeed(needOf(pc), pieces) || (own.length > 0 && !own.some(f => f.ok)); });
    const lost = [], K = pieces.map(pc => norm(pc.n));
    const own0 = pieces.map(() => null); // a piece's active effects, worked out once for all jobs
    const active = i => own0[i] ||= ev.fx.filter(f => f.i === i && f.ok && !f.implicit && !f.pick && !f.lead && PROVIDE.has(f.e.do) && !(f.e.vs?.length && f.e.vs.every(v => v === 'players' || v === 'blocked')));
    const score = j => {
      const by = []; let mods = 0, minor = 0;
      pieces.forEach((pc, i) => {
        const k = K[i]; let w = 0, gives = []; if (j.not?.includes(k)) return;
        // an exotic that takes this piece's job away (Hoarfrost-Z and your barricade)
        const thief = j.block && pieces.find((p, n) => n !== i && p.g === 'armor' && !idle[n] && j.block[K[n]]?.includes(k)); if (thief) { lost.push(`${thief.n} changes ${pc.n}, so it doesn’t count as a ${j.l.toLowerCase()}.`); return; }
        if (pc.g === 'weapon' && pc.it) {
          const x = exoRow(pc.it, pieces, ix, ae);
          const fit = (j.wep || []).some(y => wepFits(pc.it, y)), m = j.mark && x?.[j.mark];
          // a heavy exotic isn't boss damage just for its type: its own boss rating has to be good (j.rated)
          if (m === '✔' || (fit && !(j.rated && m && m !== '▲'))) w = 2; else if (m === '▲') w = 1;
        } else if (pc.g === 'mod') { if ((j.mods || []).includes(modRule(pc.n, ix)?.id) && mods < (j.modMax ?? 9)) { w = 1; mods++; } else if ((j.weakMods || []).includes(modRule(pc.n, ix)?.id)) { w = 1; minor++; } }
        else if (j.sup && pc.slot === 'super' && (ph.abilities[k]?.boss || 0) >= j.sup) w = 1; // one burst every few minutes: the build still needs a weapon that hurts a boss
        if (idle[i] && pc.g !== 'weapon') { if (w) by.push({ i, w }); return; }
        if ((j.pieces || []).includes(k) || (j.combos || []).some(c => c[0] === k && c.slice(1).every(q => pieces.some(p => isPiece(p, q))))) w = 2; else if ((j.helps || []).includes(k)) w = Math.max(w, 1);
        // a Super's own healing or resistance can't be relied on between casts
        if ((w < 2 || j.ally) && pc.g !== 'mod' && !(j.notSuper && pc.slot === 'super') && pc.slot !== 'transcendence') {
          const own = active(i);
          const ts = own.filter(f => f.e.who !== 'allies').map(f => f.e.t), al = own.filter(f => f.e.who === 'allies' || f.e.who === 'team' || f.e.t === 'healallies').map(f => f.e.t);
          // damage resistance big enough to do the job (strongAmt percent), not a few percent from a mod or a stack
          const bigDr = j.strongAmt ? own.filter(f => f.e.t === 'damageresistance' && f.e.who !== 'allies' && f.e.amt >= j.strongAmt).map(f => f.e.t) : [];
          const strong = [...bigDr, ...ts.filter(t => (j.t || []).includes(t)), ...al.filter(t => (j.ally || []).includes(t))], minorAlly = al.filter(t => (j.allyWeak || []).includes(t));
          if (j.ally) gives = [...new Set([...strong, ...minorAlly, ...ts.filter(t => j.weak.includes(t))])].map(t => tLabel(ix, t));
          if (strong.length) w = Math.max(w, waits.has(i) || j.light?.includes(k) ? 1 : 2); else if (!w && minorAlly.length) { w = 1; minor++; } else if (!w && ts.some(t => (j.weak || []).includes(t))) { w = 1; minor++; }
        }
        if (w) by.push(gives.length ? { i, w, gives } : { i, w });
      });
      const n = by.reduce((a, x) => a + x.w, 0) - Math.max(0, minor - 1);   // small effects help, but never add up to the job
      return { state: n >= 2 ? 'have' : n ? 'light' : 'none', by: by.sort((a, b) => b.w - a.w) };
    };
    const jobs = ph.checklist.map(j => {
      const r = { id: j.id, l: j.l, d: j.d, fix: j.fix, need: j.need.includes(role) };
      if (!j.parts) return { ...r, ...score(j) };
      // a job made of parts (healing, protection, enemy control): each part is judged alone, and the purpose says how many it wants (want)
      const parts = j.parts.map(p => ({ id: p.id, l: p.l, fix: p.fix, ...score({ notSuper: j.notSuper, light: j.light, not: j.not, ...p }) })), want = j.want[role] ?? 1;
      const got = parts.filter(p => p.state === 'have').length, top = new Map(); for (const p of parts) for (const x of p.by) if (!(top.get(x.i) >= x.w)) top.set(x.i, x.w);
      const miss = parts.filter(p => p.state !== 'have').map(p => p.fix);
      return { ...r, want, parts, state: got >= want ? 'have' : top.size ? 'light' : 'none', fix: `This purpose wants ${want === 1 ? 'one' : want === 2 ? 'two' : 'all three'} of the three. Add ${miss.slice(0, -1).join(', ')}${miss.length > 1 ? ', or ' : ''}${miss[miss.length - 1] || ''}.`, by: [...top].map(([i, w]) => ({ i, w })).sort((a, b) => b.w - a.w) };
    });
    const notes = [...lost]; const open = jobs.filter(j => j.need && j.state !== 'have');
    const swap = open.find(j => [c => c.wep, c => c.parts?.some(p => p.wep)].some(f => f(ph.checklist.find(c => c.id === j.id))));
    const same = (jobs.find(j => j.id === 'hits')?.by || []).filter(x => pieces[x.i].g === 'weapon').map(x => pieces[x.i].n);
    if (same.length > 2 || (same.length === 2 && swap)) notes.push(`${same.slice(0, -1).join(', ')} and ${same[same.length - 1]} do similar work${swap ? `. One of those slots could cover ${swap.l.toLowerCase()} instead` : ''}.`);
    // an exotic that can't do its job, once the slots it depends on are filled
    for (const pc of pieces) { const q = needOf(pc); if (q && !q.keep && !meetsNeed(q, pieces) && needFull(q, pieces)) notes.push(`${pc.n} needs ${needText(q)} to do its job.`); }
    // pieces that work against each other (ph.clash)
    for (const c of ph.clash || []) if (pieces.some(p => isPiece(p, c.a)) && pieces.some(p => isPiece(p, c.b))) notes.push(c.n);
    // artifact perks that do nothing, or nothing for this purpose (ph.artFit off)
    for (const p of pieces) { const off = p.g === 'artifact' && offNote(ph.artFit?.[norm(p.n)], role); if (off) notes.push(`${p.n} ${off}.`); }
    const oh = orbHealer(pieces, ev);
    if (oh) for (const n of new Set(pieces.filter(p => p.g === 'mod' && modRule(p.n, ix)?.orbheal).map(p => p.n))) notes.push(`${n} adds little here: ${oh.n} already heals you when you pick up Orbs.`);
    return { jobs, notes };
  }
  // a piece named in philosophy.json: its normalized name, or { ty, ammo, el, fr } for any such weapon
  const isPiece = (p, q) => typeof q === 'string' ? p.g !== 'mod' && norm(p.n) === q : q.mod ? p.g === 'mod' && norm(p.n) === q.mod : q.perk ? hasPerk(p, q.perk) : p.g === 'weapon' && !!p.it && wepFits(p.it, q);
  // a weapon whose selected perks include this one (Shoot to Loot, Burning Ambition)
  const hasPerk = (p, n) => p.g === 'weapon' && !!p.it && (p.it.perks || []).some(x => x.s !== false && norm(x.n) === norm(n));
  // ---------- which boss fights a build suits (ph.fights) ----------
  // Every damage setup the build holds scores 0-3 in six cells: up close (c) / at range (f) x short, medium, long.
  // A cell takes its best setup. Returns { cells: { c: [cell x3], f: [cell x3] }, notes, backup }, cell = { v, state:
  // strong|good|some|none, crit: 0 no crit spot needed | 1 crits help | 2 needs an easy one, by: [piece index], help: [...] }.
  // size: '' raid (6), '3' dungeon, '1' solo. Setups that need teammates (Hierarchy rings) lose value in small teams, Supers gain it,
  // and the damage floor drops because small-team bosses ask for less. Row m = a boss that moves a lot: each setup keeps mv of its best range.
  function buildFights(pieces, ix, defs, size = '') {
    const F = ix?.ph?.fights, ae = defs?.ae; if (!F) return null; size = F.sizes?.some(z => z.id === size) ? size : '';
    const floor = F.floorBy?.[size] ?? F.floor;
    const at = (q, used = []) => pieces.findIndex((p, i) => !used.includes(i) && isPiece(p, q));
    const xo = p => p.g === 'weapon' && p.it ? ae?.xh?.get(String(p.it.hash || '')) : null;
    const exotic = p => !!xo(p) || p.it?.rarity === 'Exotic';
    // a legendary counts by its tier; an exotic without its own setup by its boss-damage mark
    const qual = p => F.known?.[norm(p.n)] ?? F.qual[ae?.wh?.get(String(p.it.hash || ''))?.t || ''] ?? F.qual[''];
    const found = [], named = new Set(), lack = new Set(), low = new Set();
    for (const s of F.setups) {
      const by = []; for (const q of s.all) { const i = at(q, by); if (i < 0) break; by.push(i); } if (by.length < s.all.length) continue;
      // a setup much weaker without a piece (bow setups without Moebius Quiver) keeps lacks.x of its value, and says why
      const miss = s.lacks && at(s.lacks.p) < 0; if (miss) lack.add(s.lacks.n);
      by.forEach(i => named.add(i)); found.push({ s, by, q: (miss ? s.lacks.x : 1) * (s.size?.[size] ?? 1) * Math.min(1, ...by.filter((i, n) => typeof s.all[n] !== 'string' && !exotic(pieces[i])).map(i => qual(pieces[i]))) });
    }
    pieces.forEach((p, i) => { if (p.g !== 'weapon' || !p.it || (exotic(p) && named.has(i))) return;
      const s = F.types.find(y => wepFits(p.it, y)); if (s) found.push({ s, by: [i], q: exotic(p) ? F.mark[xo(p)?.dps] ?? 0 : qual(p) }); });
    const helpers = F.boost.flatMap(b => { const i = at(b.p); return i >= 0 && (b.with || []).every(q => at(q) >= 0) ? [{ ...b, i }] : []; });
    const helps = (b, o) => b.crit !== undefined ? o.s.crit >= b.crit && o.by.some(i => pieces[i].g === 'weapon') : b.not && o.by.some(i => b.not.includes(norm(pieces[i].n))) ? false : b.perk ? o.by.some(i => hasPerk(pieces[i], b.perk)) : b.on ? o.by.some(i => b.on.includes(norm(pieces[i].n))) : o.by.some(i => pieces[i].g === 'weapon' && (b.wep || wepFits(pieces[i].it, b)));
    const base = (s, r, n) => r === 'm' ? Math.max(s.c[n] || 0, s.f[n] || 0) * (s.mv ?? F.move ?? 0.7) : s[r][n] || 0;
    const cell = (r, n) => { let best = null;
      for (const o of found) { let v = base(o.s, r, n) * o.q; if (v < 1) continue;
        const hs = helpers.filter(b => (!b.rows || b.rows.includes(r)) && helps(b, o)); v = Math.min(3, v + Math.max(0, ...hs.map(b => b.add[n]))); // a setup measured below the floor (F.floor damage per second) can't rate good, however it's boosted
        if (o.s.dps && floor && o.s.dps < floor && v >= 1.5) { v = 1.4; low.add(o.s); }
        // Divinity makes any crit easy to hit
        const crit = hs.some(b => b.crit !== undefined) ? 0 : o.s.crit;
        if (!best || v > best.v) best = { v, crit, effort: o.s.effort || 0, by: o.by, help: hs.map(b => b.i), o }; }
      return best ? { ...best, state: best.v >= 2.5 ? 'strong' : best.v >= 1.5 ? 'good' : 'some' } : { v: 0, state: 'none', crit: 0, by: [], help: [] }; };
    const cells = { c: [0, 1, 2].map(n => cell('c', n)), f: [0, 1, 2].map(n => cell('f', n)), m: [0, 1, 2].map(n => cell('m', n)) }; const all = [...cells.c, ...cells.f, ...cells.m];
    // notes in three groups: warn (what holds the build back), team (what it needs from or gives teammates), tip (how to play it)
    const warn = [...new Set([...all.filter(x => x.v >= 1.5 && x.o.s.n).map(x => x.o.s.n), ...lack,
      ...(F.needs || []).filter(q => at(q.p) >= 0 && !q.any.some(x => at(x) >= 0)).map(q => q.n),
      ...[...low].map(s => `${s.all ? s.all.map(q => typeof q === 'string' ? (pieces[at(q)]?.n || q) : q.ty?.join(' or ')).join(' with ') : s.ty.join(' or ')} measured under ${floor.toLocaleString('en-US')} damage per second, below what most ${size ? 'small teams' : 'teams'} need.`)])];
    const team = [...new Set([...(F.team || []).filter(t => at(t.p) >= 0).map(t => t.n), ...(size && all.some(x => x.v) && F.small ? [F.small] : [])])];
    // tip on a setup: what a Super was measured at, shown whatever its cells
    const tip = [...new Set([...[...new Set(all.filter(x => x.v >= 1.5 && x.o.s.open).map(x => x.o.s))].map(s => F.openNote?.replace('{x}', s.all.filter(q => typeof q === 'string').map(q => pieces[at(q)]?.n || q).join(' with '))), ...found.map(o => o.s.tip)].filter(Boolean))];
    for (const x of all) delete x.o;
    return { cells, notes: [...warn, ...team, ...tip], groups: { warn, team, tip }, backup: pieces.map((p, i) => i).filter(i => pieces[i].g === 'weapon' && F.backup.includes(norm(pieces[i].n))) };
  }
  // one sentence for the strongest cells: "Best in short and medium fights at range, with no crit spot needed."
  function fightLine(fg, F) {
    const all = ['c', 'f'].flatMap(r => fg.cells[r].map((x, n) => ({ ...x, r, n }))); const st = all.some(x => x.state === 'strong') ? 'strong' : all.some(x => x.state === 'good') ? 'good' : '';
    if (!st) return all.some(x => x.state === 'some') ? 'Some boss damage, but nothing it’s good at yet.' : 'Nothing here is good for boss damage yet. Try another heavy weapon or a damage Super.';
    const set = r => all.filter(x => x.r === r && x.state === st).map(x => x.n), say = ns => ns.length === 3 ? 'fights of any length' : ns.map(n => F.len[n].l.toLowerCase()).join(' and ') + ' fights';
    const c = set('c'), f = set('f'), same = c.length && c.join() === f.join();
    const where = same ? `${say(c)}, up close or at range` : [f.length && `${say(f)} at range`, c.length && `${say(c)} up close`].filter(Boolean).join(', and ');
    const cr = [...new Set(all.filter(x => x.state === st).map(x => x.crit))]; const crit = cr.length > 1 ? '' : [' No crit spot needed.', ' Crits help.', ' Needs a crit spot that’s easy to hit.'][cr[0]];
    const m = (fg.cells.m || []).some(x => x.state === 'strong' || x.state === 'good'), mv = !fg.cells.m ? '' : m ? ' Holds up when the boss moves.' : ' Struggles when the boss moves.';
    return `${st === 'strong' ? 'Strong' : 'Good'} in ${where}.${crit}${mv}`;
  }
  // a piece whose own effects can't run here is off; one that waits for something nothing here provides keeps ph.idle
  function idleRule(v, mine, me, own, ev, nRest, ix, subEl) {
    const ph = ix?.ph;
    if (own.length && !own.some(f => f.ok)) { v.off = true; v.note ||= 'its effects aren’t active in this build'; }
    else if (ph && !v.off && nRest >= ph.settled && mine.g !== 'weapon' && mine.g !== 'mod' && !ev.links.some(l => l.to === me)) {
      // what it builds on (a buff, debuff or object it uses or changes) that nothing here provides
      const nat = t => { const n = ix?.t?.[t]?.nat; return n === true || (!!n && (n === subEl || ev.els?.has(n))); };
      const g = own.find(f => f.ok && CONSUME.has(f.e.do) && ['buff', 'debuff', 'object'].includes(ix?.t?.[f.e.t]?.kind) && !nat(f.e.t) && !ph.always.includes(f.e.t)
        && (mine.g === 'artifact' || !mine.fxOk.some(e => e.t === f.e.t))); if (g) { if (mine.g === 'artifact') v.off = true; v.base *= ph.idle; v.role = Math.min(0, v.role);
        // something here would provide it with the right weapon: say so
        const near = ev.fx.find(f => f.then && !f.ok && f.i !== me && f.e.t === g.e.t && f.unmet?.length && f.unmet.every(c => c.weapon || c.abil)), cap = s => s[0].toUpperCase() + s.slice(1), nw = near?.unmet.find(c => c.weapon), na = near?.unmet.find(c => c.abil);
        v.note ||= nw ? `needs a ${cap(nw.weapon)} weapon for ${tLabel(ix, near.then)} (${near.from})` : na ? `needs a ${cap(na.abil)} ability or aspect to make a ${tLabel(ix, g.e.t)}` : `nothing in this build provides ${tLabel(ix, g.e.t)}`; }
    }
  }
  // ---------- what a build is built around (Finish this build) ----------
  // Every piece that runs on an ability (uses it, or feeds its energy or damage) votes for it: exotic armor counts most, then
  // aspects, and a stat pushed past 100 counts too. One ability clearly ahead of the others is the build's focus:
  // { id, l, by: [piece names], out: terms its pieces provide }. No clear winner: null.
  const FOCUS = { melee: { l: 'melee', stat: 'Melee', t: ['melee', 'poweredmelee', 'meleeenergy', 'meleedamage', 'meleestat', 'grapplemelee'] }, grenade: { l: 'grenades', stat: 'Grenade', t: ['grenade', 'grenadeenergy', 'grenadestat'] },
    super: { l: 'your Super', stat: 'Super', t: ['super', 'superenergy', 'superdamage', 'superstat'] }, classAbility: { l: 'your class ability', stat: 'Class', t: ['classability', 'classenergy'] } };
  const ANY_ENERGY = new Set(['meleeenergy', 'grenadeenergy', 'classenergy']); // energy for every ability isn't about one of them
  const FOCUS_MIN = 5, FOCUS_LEAD = 1.3, FOCUS_CAP = 7;
  function buildFocus(pieces, ix, defs, el) {
    const ev = ixEval(pieces, ix, defs, el), own = pieces.map((_, i) => ev.fx.filter(f => f.i === i && f.ok && !f.implicit));
    const worth = p => p.g === 'armor' ? isExo(p.it) ? 3 : 0.5 : p.slot === 'aspects' ? 2 : p.slot === 'fragments' || p.g === 'weapon' ? 1 : p.g === 'mod' ? 0.5 : 0;
    // an exotic made for one ability (Cuirass of the Falling Star: Thundercrash) speaks for that ability only, whatever else it touches
    const tied = pieces.map(p => { const q = p.g === 'armor' && ix.ph?.pieceNeeds?.[norm(p.n)]; const s = q?.sub ? pieces.filter(o => FOCUS[o.slot] && meetsNeed(q, [o])).map(o => o.slot) : []; return s.length ? s : null; });
    const l = Object.entries(FOCUS).map(([id, F]) => { let v = 0; const by = [], runs = new Set();
      pieces.forEach((p, i) => { if (p.slot === id) runs.add(i); const w = worth(p), uses = own[i].some(f => CONSUME.has(f.e.do) && F.t.includes(f.e.t)), feeds = !uses && own[i].some(f => F.t.includes(f.e.t));
        if (!w || !(uses || feeds) || (tied[i] && !tied[i].includes(id))) return; v += uses ? w : w / 2; if (uses && p.g !== 'mod') { runs.add(i); by.push([w, p.n]); } });
      const st = pieces.reduce((n, p) => n + (p.g === 'armor' && p.it ? optPiece(p.it, defs)?.st[ARMOR3.indexOf(F.stat)] || 0 : 0), 0); v += st >= 130 ? 3 : st >= 100 ? 2 : 0;
      return { id, l: F.l, v, by: by.sort((a, b) => b[0] - a[0]).map(x => x[1]), out: new Set([...runs].flatMap(i => own[i].filter(f => PROVIDE.has(f.e.do) && !F.t.includes(f.e.t) && ['buff', 'debuff'].includes(ix.t?.[f.e.t]?.kind)).map(f => f.e.t))) }; }).sort((a, b) => b.v - a.v);
    return l[0].v >= FOCUS_MIN && l[0].by.length && l[0].v >= l[1].v * FOCUS_LEAD ? l[0] : null;
  }
  // does this piece run on the focus, or pay off what it sets up?
  const focusUse = (focus, fx) => !!focus && fx.some(f => f.ok && !f.implicit && CONSUME.has(f.e.do) && (FOCUS[focus.id].t.includes(f.e.t) || focus.out.has(f.e.t)));
  // how much a piece does for the focus: running on it or feeding it counts most, then paying off what it sets up
  // an exotic weapon's Aegis row as it applies to this build: one rated together with a piece this build doesn't have
  // (ph.ratedWith: Leviathan's Breath with the Hunter Super Moebius Quiver) gets its tier and marks without that piece
  const exoRow = (it, pieces, ix, ae) => { const x = ae?.xh?.get(String(it?.hash || '')), q = x && ix?.ph?.ratedWith?.[norm(it.name)]; return q && !pieces.some(p => isPiece(p, q.p)) ? { ...x, t: q.t, ...q.marks, lacks: q.n } : x; };
  function focusFit(focus, fx) {
    if (!focus) return 0; const T = FOCUS[focus.id].t, ok = fx.filter(f => f.ok && !f.implicit); const has = (set, q) => ok.some(f => set.has(f.e.do) && q(f.e.t));
    return Math.min(FOCUS_CAP, (has(CONSUME, t => T.includes(t)) ? 5 : 0) + (has(PROVIDE, t => T.includes(t)) ? has(PROVIDE, t => ANY_ENERGY.has(t) && !T.includes(t)) ? 1 : 3 : 0) + Math.min(2, new Set(ok.filter(f => CONSUME.has(f.e.do) && focus.out.has(f.e.t)).map(f => f.e.t)).size));
  }
  // how well one candidate piece fits the rest of the build (picker suggestions):
  //   score = strength + purpose + links. Links: element terms 2, others 1, once per term and role, halved for every
  //   other piece that already provides the term (a fifth source of scorch goes unnoticed); +2 per effect of another
  //   piece it switches on (Healing Rift turns on Child of the Old Gods' energy); capped at ph.linkCap.
  // A piece whose own effects can't run here scores 0; one that waits for something nothing provides keeps ph.idle of it,
  // once the build has ph.settled pieces (a build just started isn't missing anything yet).
  // ev0: ixEval of `rest` when the caller already has it (many candidates against the same build)
  function fitScore(mine, rest, ix, defs, role, copies = 0, size = '', ev0 = null) {
    const all = [...rest, mine]; const me = all.length - 1; const ph = ix?.ph; role = roleOf(role, ix);
    const subEl = all.find(p => p.subEl)?.subEl; const ev = ixEval(all, ix, defs, subEl); const base = ev0 || ixEval(rest, ix, defs, subEl);
    const why = []; let links = 0; const counted = new Set();
    const w = t => ix?.t?.[t]?.el ? 2 : 1;
    const others = t => new Set(base.fx.filter(f => f.ok && PROVIDE.has(f.e.do) && f.e.t === t).map(f => f.i)).size;
    for (const l of ev.links) if (l.from === me || l.to === me) {
      const prov = l.from === me;
      if (!counted.has(l.t + prov)) { counted.add(l.t + prov); links += prov ? w(l.t) * 0.5 ** others(l.t) : w(l.t); }
      why.push({ k: l.t, l: l.l, role: prov ? 'p' : 'u', other: all[prov ? l.to : l.from].n });
    }
    const was = new Map(base.fx.filter(f => f.key).map(f => [f.key + '@' + f.i, f.ok]));
    for (const f of ev.fx) if (f.key && f.i !== me && f.ok && was.get(f.key + '@' + f.i) === false) { links += 2; why.push({ k: f.e.t, l: tLabel(ix, f.e.t), role: 'on', other: all[f.i].n }); }
    const art = mine.g === 'artifact' && ph?.artWeigh; if (ph) links = Math.min(links, art ? art.cap : ph.linkCap);
    const own = ev.fx.filter(f => f.key && f.i === me); mine.fxOk = own.filter(f => f.ok && PROVIDE.has(f.e.do)).map(f => f.e);
    const v = pieceWorth(mine, rest, ix, defs, role, copies, size);
    if (mine.g === 'mod' && modRule(mine.n, ix)?.orbheal) { const oh = orbHealer(all, ev, me); if (oh) { v.base *= 0.4; v.note ||= `${oh.n} already heals you on Orb pickups`; } }
    idleRule(v, mine, me, own, ev, rest.length, ix, subEl);
    // the playstyle adds to an artifact perk in proportion to how strong the perk is, so a weak one never wins by naming it
    let play = 0; if (v.off) v.base = v.role = links = 0; else if (ix?.focus) play = focusFit(ix.focus, own) * (art ? art.focus * v.base / ph.tier.A : 1);
    const r1 = x => Math.round(x * 10) / 10; const seen = new Set();
    // an artifact perk is judged by this build more than by its tier: links count for more, a weapon it names is a link too,
    // and a perk nothing here has to do with loses points (ph.artWeigh)
    if (art && !v.off) { const w = !!ph.needs['art:' + norm(mine.n)] && !ph.needs['art:' + norm(mine.n)].solo || own.some(f => f.ok && (f.e.if || []).some(c => c.weapon || c.any?.some(y => y.weapon)));
      v.base *= art.base; v.role *= art.role; links = links * art.link + (w ? art.weapon : 0); if (links + play < 1) v.base = Math.max(0, v.base - art.loose); }
    return { score: Math.max(0, Math.round(v.base + v.role + links + play)), fit: { tier: v.tier, base: r1(v.base), role: r1(v.role), links: r1(links), play: r1(play), note: v.note },
      why: why.filter(x => { const id = x.k + x.role + (x.other || ''); if (seen.has(id)) return false; seen.add(id); return true; }) };
  }
  // the mods that end up in an armor slot: the planned one, else the one on the armor now
  const modsIn = (b, slot, it, defs) => { const ins = it ? armorParts(it, defs, slot)?.inserted || [] : [];
    return modLayout(b.a?.[slot]?.hash, defs, tuneTier(it)).map((_, i) => { const m = b.mods?.[slot]?.[i]; return m === MOD_NONE ? null : m || ins[i] || null; }); };
  // copies of a mod beyond the point where another does nearly nothing: [{ slot, n, count, max, why }]
  function modWarnings(b, defs, byId, ix) {
    const out = [];
    for (const s of A_SLOTS) {
      const n = {}; for (const m of modsIn(b, s, byId?.get(b.a?.[s]?.id), defs)) if (m && !modLocked(m, defs)) n[m] = (n[m] || 0) + 1;
      for (const [m, c] of Object.entries(n)) { const r = modRule(m, ix); if (r?.max && c > r.max) out.push({ slot: s, n: m, count: c, max: r.max, why: r.why }); }
    }
    return out;
  }
  // a vault item as a candidate for a weapon / armor slot
  function synScore(it, pieces, defs, slot, ix, role) {
    const g = it.kind === 'weapon' ? 'weapon' : 'armor';
    const mine = buildPieces({ w: g === 'weapon' ? { [slot]: { id: it.id } } : {}, a: g === 'armor' ? { [slot]: { id: it.id } } : {} }, defs, new Map([[it.id, it]]))[0];
    return mine ? fitScore(mine, pieces.filter(p => !(p.g === g && p.slot === slot)), ix, defs, role) : { score: 0, why: [] };
  }
  // a subclass choice (super, ability, aspect, fragment) as a candidate; replaces the current pick of a single slot
  function subScore(b, defs, sec, h, pieces, ix) {
    const a = findSub(subOf(b, defs), sec, h); if (!a) return { score: 0, why: [] };
    const mine = { g: 'subclass', slot: sec, n: a.n, label: sec, subEl: b.el };
    return fitScore(mine, pieces.filter(p => !(p.g === 'subclass' && (p.n === a.n || (SUB_SINGLE.includes(sec) && p.slot === sec)))), ix, defs, b.role);
  }
  // artifacts: each perk scored like any other candidate (against the build without its artifact perks), then the
  // best set that fits the 7 slots. The slot rules (≤2 tier 3, ≤5 tier 2-3, ≤7 in all) form a matroid, so taking the
  // highest-scoring perk whenever it still fits gives the best total.
  const artFits = ps => { const n = [0, 0, 0]; for (const p of ps) n[p[2] - 1]++; return ps.length <= ART_MAX && n[2] <= ART_SLOTS[2] && n[1] + n[2] <= ART_SLOTS[1] + ART_SLOTS[2]; };
  function artPerkScore(p, art, pieces, ix, defs, role, size = '', ev0 = null) {
    const mine = { g: 'artifact', slot: 'artifact', n: p[1], label: `${art.n} · tier ${p[2]}`, parts: p[3] ? [['Bungie', p[3]]] : [] };
    return fitScore(mine, pieces.filter(q => q.g !== 'artifact'), ix, defs, role, 0, size, ev0);
  }
  function artBest(art, pieces, ix, defs, role, size = '') {
    const rest = pieces.filter(q => q.g !== 'artifact'), ev0 = ixEval(rest, ix, defs, rest.find(p => p.subEl)?.subEl);
    const perks = (art?.p || []).map(p => ({ p, ...artPerkScore(p, art, pieces, ix, defs, role, size, ev0) }));
    const picks = [];
    for (const x of perks.filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.p[2] - b.p[2])) if (artFits([...picks.map(y => y.p), x.p])) picks.push(x);
    return { score: picks.reduce((n, x) => n + x.score, 0), picks, perks };
  }
  // a mod as a candidate for an armor slot
  // copies = how many of it the slot's other sockets already hold
  function modScore(n, slot, defs, pieces, ix, role, copies = 0, ev0 = null) {
    const mine = { g: 'mod', slot, n, label: 'Armor mod' };
    const rest = pieces.filter(p => !(p.g === 'mod' && p.n === n)); return fitScore(mine, rest, ix, defs, role, copies, '', rest.length === pieces.length ? ev0 : null);
  }
  // character stats: armor (base values when DIM gives them, else current) + fragment and mod bonuses
  const ARMOR3 = ['Weapons', 'Health', 'Class', 'Grenade', 'Super', 'Melee'];
  // the order the game (and DIM) lists them; ARMOR3 keeps its order because saved optimizer targets index into it
  const STAT_ORDER = ['Health', 'Melee', 'Grenade', 'Super', 'Class', 'Weapons'];
  const byStatOrder = list => [...list].sort((a, b) => STAT_ORDER.indexOf(a) - STAT_ORDER.indexOf(b));
  const TUNE_RE = /^(balanced tuning|[+][a-z]+ \/ -[a-z]+)$/i;
  function buildStats(b, defs, byId) {
    // per stat: totals by part, and src = every contribution [part, what, slot, value] (the page lists them)
    const out = Object.fromEntries(ARMOR3.map(k => [k, { armor: 0, mw: 0, tune: 0, frag: 0, mods: 0, total: 0, src: [] }]));
    const add = (k, part, what, slot, v) => { if (!out[k] || !v) return; out[k][part] += v; out[k].src.push([part, what, slot, v]); };
    let src = ''; const pieces = {};
    for (const s of A_SLOTS) {
      const it = byId?.get(b.a?.[s]?.id); const pt = armorParts(it, defs, s); if (!pt) continue;
      pieces[s] = pt; src ||= pt.hasBase ? (it.src === 'api' ? 'api' : 'base') : 'current';
      for (const k of ARMOR3) { add(k, 'armor', it.name, s, pt.base[k]); add(k, 'mw', 'Masterwork', s, pt.mw[k]); }
      // each mod socket: the build's mod, else the one on the piece now (Equip build leaves those in place)
      pt.lay.forEach(([, c], i) => {
        const n = b.mods?.[s]?.[i] || pt.inserted[i]; if (!n || n === MOD_NONE) return;
        for (const [k, v] of Object.entries(modStatsOn(n, s, pt.base, defs))) add(k, c === 't' || TUNE_RE.test(n) ? 'tune' : 'mods', n, s, v);
      });
    }
    // mods chosen for slots without a piece still count
    for (const s of A_SLOTS) if (!pieces[s]) for (const n of (b.mods?.[s] || []).filter(n => n && n !== MOD_NONE)) for (const [k, v] of Object.entries(modStatsOn(n, s, {}, defs))) add(k, TUNE_RE.test(n) ? 'tune' : 'mods', n, s, v);
    const sc = subOf(b, defs);
    for (const h of b.sub?.fragments || []) { const f = findSub(sc, 'fragments', h); for (const [k, v] of Object.entries(f?.st || {})) add(k, 'frag', f.n, '', v); }
    for (const k of ARMOR3) out[k].total = out[k].armor + out[k].mw + out[k].tune + out[k].frag + out[k].mods;
    return { stats: out, src, pieces, total: ARMOR3.reduce((a, k) => a + out[k].total, 0) };
  }

  // ---------- Armor 3.0 (Edge of Fate) ----------
  // Bungie's rules, from the manifest: an archetype names the piece's primary and secondary stat (plus a random
  // tertiary); a Masterwork raises the piece's 3 lowest stats by 1 per level, up to +5 each ("Upgrade this armor to
  // improve its 3 lowest stats by 1, up to a maximum of 5"); legacy armor's Masterwork gives +2 to all stats; Tier 5
  // armor has a tuning socket whose mods follow its Tuned stat (+5 tuned / -5 another) or Balanced Tuning ("slightly
  // increases the three lowest stats", +1 each). Stats run 0-200; above 100 each stat gives an enhanced benefit.
  const ARCH_RE = /Primary Stat:\s*(\w+)\s*Secondary Stat:\s*(\w+)/i;
  function archetypeOf(name, defs) { const d = plugOf(name, defs, 'armor')?.[2] || ''; const m = d.match(ARCH_RE); return m ? { n: name, pri: m[1], sec: m[2] } : null; }
  const lowest3 = base => ARMOR3.slice().sort((a, b) => (base[a] || 0) - (base[b] || 0) || ARMOR3.indexOf(a) - ARMOR3.indexOf(b)).slice(0, 3);
  // a mod's stats: {stat: n}; Balanced Tuning: +1 to the piece's three lowest base stats
  function modStatsOn(n, slot, base, defs) {
    if (/^balanced tuning$/i.test(n)) return Object.fromEntries(lowest3(base).map(k => [k, 1]));
    const m = modsFor(slot, defs).find(x => norm(x[0]) === norm(n)); return m?.[2] || {};
  }
  // one armor piece split into what it's made of: base roll, masterwork, the mods on it now (by socket)
  function armorParts(it, defs, slot) {
    if (!it || it.kind !== 'armor') return null;
    // the sockets the page shows (no tuning socket below Tier 5 on legendaries), so socket i means the same everywhere
    const lay = modLayout(it.hash, defs, tuneTier(it));
    const gen3 = (Number(it.tier) || 0) >= 1 || modLayout(it.hash, defs).some(([, c]) => c === 't');
    const hasBase = ARMOR3.some(k => it.base?.[k] != null);
    const base = Object.fromEntries(ARMOR3.map(k => [k, (hasBase ? it.base[k] : it.stats?.[k]) || 0]));
    // mods on the piece right now: every equipped plug that is a mod some socket of this piece takes
    const on = (it.perks || []).filter(p => p.s && !/^empty|^default/i.test(p.n) && lay.some(([, c]) => modFits(p.n, c, slot, defs))).map(p => p.n);
    const inserted = placeMods(on, lay, slot, defs);
    const insSt = {}; for (const n of inserted.filter(Boolean)) for (const [k, v] of Object.entries(modStatsOn(n, slot, base, defs))) insSt[k] = (insSt[k] || 0) + v;
    // no base columns: the current stats include the mods on it, so take those out (changing a mod then shows)
    if (!hasBase) for (const k of ARMOR3) base[k] = Math.max(0, base[k] - (insSt[k] || 0));
    // the masterwork is what's left between the current stats and base + mods on it
    // (Armor 3.0: only the 3 lowest stats, at most +5; legacy: at most +2 each), anything else unexplained is ignored
    const low = lowest3(base);
    const mw = Object.fromEntries(ARMOR3.map(k => [k, !hasBase || (gen3 && !low.includes(k)) ? 0 : Math.min(gen3 ? 5 : 2, Math.max(0, (it.stats?.[k] || 0) - base[k] - (insSt[k] || 0)))])); const mwLevel = gen3 ? Math.min(5, Math.max(0, ...low.map(k => mw[k]))) : null;
    return { gen3, hasBase, base, mw, mwLevel, low, inserted, lay, arch: archetypeOf(it.frame, defs), tertiary: it.tertiary || '', tuned: it.tuning || '' };
  }
  // ---------- character stat effects + ability cooldowns (data/stats.json = Clarity Character Stats v2) ----------
  // defs.stats = window.VS_STATS. A field is a constant or [from, [value per stat point]]: read at the stat, clamped.
  const CLASS_HASH = { titan: 3655393761, hunter: 671679327, warlock: 2271682572 };
  const STAT_KEY = { super: 'Super', classAbility: 'Class', melee: 'Melee', grenade: 'Grenade' };
  function statAt(name, v, defs) {
    const st = defs?.stats?.stats?.[name]; if (!st) return null;
    return Object.fromEntries(Object.entries(st.f).map(([k, f]) => [k, Array.isArray(f) ? f[1][Math.max(0, Math.min(f[1].length - 1, Math.round(v) - f[0]))] : f]));
  }
  // what in the build can trigger a cooldown override: class, subclass, its pieces, armor and weapons
  function activeHashes(b, defs) {
    const sc = subOf(b, defs); const out = new Set([CLASS_HASH[b?.cls], sc?.h]);
    for (const k of SUB_SINGLE) if (b?.sub?.[k]) out.add(b.sub[k]);
    for (const h of [...(b?.sub?.aspects || []), ...(b?.sub?.fragments || [])]) out.add(h);
    for (const r of [...Object.values(b?.a || {}), ...Object.values(b?.w || {})]) if (r?.hash) out.add(Number(r.hash));
    out.delete(undefined); return out;
  }
  // an ability's passive cooldown at a stat value (Clarity's recipe: base, overrides, scalars, then the stat curve);
  // Supers don't scale with their stat. Falls back to the Data Compendium's base cooldown by name.
  function abilityCooldown(slot, a, v, b, defs) {
    const S = defs?.stats; const statName = STAT_KEY[slot]; const st = S?.stats?.[statName]; if (!st || !a) return null;
    const rec = slot === 'super' ? st.sup?.[a.h] : st.ab?.[a.h];
    const fb = !rec && S.ddc?.[norm(a.n)];
    let base = rec ? rec[1] : fb ? fb[0] : null; if (base == null) return null;
    const act = activeHashes(b, defs); const sc = subOf(b, defs); const applied = [];
    let secs = base; const scal = [];
    for (const [hashes, name, rules] of st.ov || []) {
      if (!hashes.some(h => act.has(h))) continue;
      const on = rules.filter(([ab, sb, su]) => (!ab || ab === a.h) && (!sb || sb === sc?.h) && (!su || su === b?.sub?.super)); if (!on.length) continue;
      applied.push(name);
      for (const r of on) { if (r[3] != null) secs = r[3]; if (r[4] != null) scal.push(r[4]); }
    }
    for (const x of scal) secs *= x;
    const curve = slot === 'super' ? 1 : (statAt(statName, v, defs)?.CooldownScalars ?? 1);
    return { base, cd: Math.round(secs * curve * 10) / 10, scalar: curve, applied, src: rec ? 'clarity' : 'compendium', ...(slot === 'super' ? { activeRegen: rec?.[2] ?? null, duration: rec?.[3] ?? null } : { chunk: rec ? rec[2] : fb[1], charges: rec?.[3] || null }) };
  }
  // armor mods a slot can take (its own list + general) and their energy cost
  // ---------- in-game loadouts (Bungie sign-in, component 206 CharacterLoadouts; read only) ----------
  // apiLoadouts: [{cid, idx, items: [{id, plugs: [plug hash per socket index | 0]}]}], empty slots dropped.
  function apiLoadouts(resp) {
    const out = [];
    for (const [cid, v] of Object.entries(resp?.characterLoadouts?.data || {})) {
      if (!ID_RE.test(cid)) continue;
      (Array.isArray(v?.loadouts) ? v.loadouts : []).slice(0, 20).forEach((lo, idx) => {
        const items = (Array.isArray(lo?.items) ? lo.items : []).slice(0, 20).map(x => ({ id: String(x?.itemInstanceId ?? ''), plugs: (Array.isArray(x?.plugItemHashes) ? x.plugItemHashes : []).slice(0, 32).map(h => Number.isInteger(h) && h > 0 && h < 2 ** 32 ? h : 0) }))
          .filter(x => ID_RE.test(x.id) && !/^0+$/.test(x.id));
        if (items.length) out.push({ cid, idx, items });
      });
    }
    return out;
  }
  // one in-game loadout as a Ghost build: the subclass item's plugs become its choices, items match by instance id,
  // each armor piece's plugs become its mods per socket (plugItemHashes are indexed by socket index), and the artifact
  // (saved in loadouts since Monument of Triumph) is the item none of those match whose plugs are one artifact's perks
  function fromBungieLoadout(lo, subs, chars, defs, items) {
    const CLS = { Titan: 'titan', Hunter: 'hunter', Warlock: 'warlock' }; const cls = CLS[(chars || []).find(c => c.id === lo.cid)?.cls] || 'warlock';
    const byId = new Map((items || []).map(i => [String(i.id), i]));
    const modName = new Map(); for (const l of Object.values(defs?.am || {})) for (const m of l) modName.set(m[3], m[0]);
    for (const l of Object.values(defs?.sock?.m || {})) for (const m of l) if (!modName.has(m[3])) modName.set(m[3], m[0]);
    const b = { name: `In-game loadout ${lo.idx + 1}`, cls, el: 'solar', sub: { aspects: [], fragments: [] }, w: {}, a: {}, mods: {} };
    for (const x of lo.items) {
      const sub = (subs || []).find(s => s.id === x.id);
      if (sub) {
        const el = Object.entries(defs?.sub?.[cls] || {}).find(([, sc]) => sc.h === sub.hash)?.[0]; if (!el) continue; b.el = el; const sc = defs.sub[cls][el];
        for (const h of x.plugs) { if (!h) continue; const k = SUB_SINGLE.find(k => findSub(sc, k, h)); if (k) b.sub[k] = h; else if (findSub(sc, 'aspects', h)) b.sub.aspects.push(h); else if (findSub(sc, 'fragments', h)) b.sub.fragments.push(h); }
        continue;
      }
      const it = byId.get(x.id);
      if (!it) {
        let best = null; for (const a of defs?.artp || []) { const ps = x.plugs.filter(h => h && a.p.some(p => p[0] === h)); if (ps.length > (best?.ps.length || 0)) best = { h: a.h, ps }; }
        if (best) { b.artA = best.h; b.art = artValid(best.ps, artOf({ artA: best.h }, defs)); }
        continue;
      }
      const ref = { id: String(it.id), hash: String(it.hash || ''), name: it.name };
      if (it.kind === 'weapon') { const s = weaponSlot(it); if (s) b.w[s] = ref; }
      else if (it.kind === 'armor') { const s = armorSlot(it); if (!s) continue; b.a[s] = ref; b.mods[s] = modLayout(it.hash, defs, tuneTier(it)).map(([si]) => si >= 0 ? modName.get(x.plugs[si]) || null : null); }
    }
    return b;
  }
  // what makes two builds the same loadout: class, subclass and its choices, the items, and the mods each armor piece
  // ends up with (the build's mod, else the one on the piece). The jump is compared only when the build sets one, the
  // artifact and its perks only when the in-game loadout has them.
  function loadoutSig(b, defs, byId, withJump = true, withArt = false) {
    const subs = [...SUB_SINGLE.filter(k => withJump || k !== 'movement').map(k => b?.sub?.[k] || 0), ...[...(b?.sub?.aspects || [])].sort(), '|', ...[...(b?.sub?.fragments || [])].sort()];
    const ids = [...W_SLOTS.map(s => b?.w?.[s]?.id || ''), ...A_SLOTS.map(s => b?.a?.[s]?.id || '')];
    const mods = A_SLOTS.map(s => { const it = byId?.get(b?.a?.[s]?.id); const ap = it ? armorParts(it, defs, s) : null; const lay = modLayout(b?.a?.[s]?.hash, defs, tuneTier(it));
      return lay.map((_, i) => { const n = b?.mods?.[s]?.[i]; return n === MOD_NONE ? '' : (n || ap?.inserted?.[i] || ''); }).filter(Boolean).sort().join(','); });
    return JSON.stringify([b?.cls, subOf(b, defs)?.h || 0, subs, ids, mods, withArt ? [b?.artA || 0, ...[...(b?.art || [])].sort()] : 0]);
  }
  const sameLoadout = (ghost, game, defs, byId) => { const j = !!ghost?.sub?.movement, a = !!game?.art?.length; return loadoutSig(ghost, defs, byId, j, a) === loadoutSig(game, defs, byId, j, a); };
  // ---------- champion breakers per build ----------
  // 1 Shield Piercing (Barrier), 2 Disruption (Overload), 3 Stagger (Unstoppable). Sources: every weapon's intrinsic
  // breaker; debuffs the build applies whose glossary term says they stun a champion (Compendium: Jolt, Slow and
  // Suppression stun Overload; Ignition, Blind, Shatter and Suspend stun Unstoppable); pieces whose own text says
  // they stun one (ix.bk, data/interactions/breakers.json), when the build has what they need. A buff on
  // your weapons (Radiant, Volatile or Unraveling Rounds) never counts: it can't replace the weapon's intrinsic breaker.
  const BRK_IDS = [1, 2, 3];
  function buildBreakers(pieces, ev, ix, defs) {
    const out = { 1: [], 2: [], 3: [] }; const seen = new Set();
    const add = (b, x) => { const k = b + '|' + x.n + '|' + x.how; if (!out[b] || seen.has(k)) return; seen.add(k); out[b].push(x); };
    const weapons = pieces.filter(p => p.g === 'weapon' && p.it);
    for (const p of weapons) { const b = breakerId(p.it.breaker); if (b) add(b, { n: p.it.name, how: `intrinsic (${p.it.frame || p.it.type || 'archetype'})`, g: 'weapon', it: p.it }); }
    for (const f of ev?.fx || []) {
      if (!f.ok || f.build || !PROVIDE.has(f.e.do)) continue; const tm = ix?.t?.[f.e.t]; const b = tm?.brk?.b; if (!b) continue;
      if (/stun/i.test(String(f.e.q || '') + ' ' + String(f.e.on || ''))) continue;   // only after a stun (Revitalizing Blast): not a way to stun
      const pc = pieces[f.i]; if (!pc) continue; add(b, { n: pc.n, how: `${tm.l}: ${tm.brk.q}`, g: pc.g, slot: pc.slot, term: f.e.t, it: pc.it });
    }
    const names = new Set(pieces.map(p => p.n)); const provided = new Set((ev?.fx || []).filter(f => f.ok && PROVIDE.has(f.e.do)).map(f => f.e.t));
    const gren = pieces.find(p => p.g === 'subclass' && p.slot === 'grenade');
    const voidGren = gren && Object.values(defs?.sub || {}).some(c => (c.void?.s?.grenade || []).some(a => a.n === gren.n));
    const ok = need => !need || Object.entries(need).every(([k, v]) =>
      k === 'piece' ? v.some(n => names.has(n)) : k === 'term' ? provided.has(v) : k === 'grenadeEl' ? (v === 'void' ? !!voidGren : false)
        : k === 'wtype' ? weapons.some(p => norm(p.it.type) === norm(v)) : k === 'frame' ? weapons.some(p => norm(p.it.frame).includes(norm(v)))
          : k === 'wel' ? weapons.some(p => norm(p.it.element) === norm(v)) : false);
    for (const r of ix?.bk || []) {
      if (!BRK_IDS.includes(r.b)) continue;
      const pc = pieces.find((p, i) => ixIds(p, defs).includes(r.id)); if (!pc || !ok(r.need)) continue;
      add(r.b, { n: pc.n, how: `${r.on}: ${r.q}`, g: pc.g, slot: pc.slot, it: pc.it });
    }
    return out;
  }
  // ---------- gameplay loops (share image) ----------
  // Closed cycles in the interaction graph: piece A gives a term to piece B … and the last piece feeds A again
  // (Healing Grenade → cure → Ember of Benevolence → grenade energy → Healing Grenade). Each cycle is found once (from
  // its lowest piece index), 2-5 steps. Ranked by how central its pieces are (abilities, aspects, exotics first), a
  // little against length. Returns up to `max` loops: [[{i, n, t: what step i gives the next}]].
  function buildLoops(links, pieces, max = 3) {
    const adj = new Map();
    for (const l of links || []) { if (l.from === l.to) continue; if (!adj.has(l.from)) adj.set(l.from, new Map()); const m = adj.get(l.from); if (!m.has(l.to)) m.set(l.to, l.l || l.t); }
    const weight = pc => !pc ? 0 : pc.g === 'subclass' ? ({ super: 3, grenade: 3, melee: 3, classAbility: 3, aspects: 2.5, fragments: 1.5 }[pc.slot] || 1)
      : pc.it ? (/exotic/i.test(pc.it.rarity || '') ? 3 : 1.5) : pc.g === 'artifact' ? 1 : 1.2;
    const out = []; let budget = 20000;
    const dfs = (start, cur, path) => {
      for (const [to] of adj.get(cur) || []) {
        if (--budget < 0) return;
        if (to === start && path.length >= 2) out.push(path.slice());
        else if (to > start && !path.includes(to) && path.length < 5) { path.push(to); dfs(start, to, path); path.pop(); }
      }
    };
    for (const s of [...adj.keys()].sort((a, b) => a - b)) dfs(s, s, [s]);
    const seen = new Set();
    return out.map(p => ({ p, score: p.reduce((n, i) => n + weight(pieces[i]), 0) / (1 + 0.2 * (p.length - 2)) }))
      .sort((a, b) => b.score - a.score)
      .filter(({ p }) => { const k = p.map(i => pieces[i]?.n).sort().join('|'); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, max).map(({ p }) => p.map((i, k) => ({ i, n: pieces[i]?.n || '', t: adj.get(i).get(p[(k + 1) % p.length]) || '' })));
  }
  // ---------- build tips: how to play this build, written from what Ghost found in it ----------
  // Sources: closed loops (buildLoops), linked buffs / debuffs / creations (ixEval keys), the job checklist, and the
  // lessons in philosophy.json (exotic labels, boss fight tips). Returns [{ h: heading, l: [sentence] }].
  function buildTips(pieces, ev, ix, defs, role, size = '') {
    const ph = ix?.ph; if (!ph || !pieces.length) return []; role = roleOf(role, ix);
    const out = [], add = (h, l) => { l = [...new Set(l.filter(Boolean))]; if (l.length) out.push({ h, l }); };
    const and = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
    // loops you can run all the time come before ones that wait for the Super; the second one must be mostly different
    const isSup = L => L.some(s => pieces[s.i].slot === 'super'), all = buildLoops(ev.links, pieces, 24), loops = [];
    for (const L of [...all.filter(L => !isSup(L)), ...all.filter(isSup)]) if (loops.length < 2 && !loops.some(o => o.filter(s => L.some(t => t.i === s.i)).length > L.length / 2)) loops.push(L);
    add('Gameplay loop', loops.map(L => `${L.map(s => `${s.n} → (${s.t.toLowerCase()})`).join(' ')} → back to ${L[0].n}.`));
    // linked keywords: how to get them, then what builds on them
    const big = i => pieces[i].g !== 'mod', name = is => [...new Set(is.map(i => pieces[i].n))];
    const syn = ev.keys.filter(k => ['buff', 'debuff', 'object'].includes(k.kind) && !['stun', 'healallies', 'orbofpower'].includes(k.t)).map(k => {
      const use = name(k.u.filter(big)); if (!use.length) return null;
      // the source you can use most often: with a named trigger, and not the Super
      const src = k.links.filter(l => big(l.from) && l.pf.ok && pieces[l.from].n !== k.l).map(l => ({ i: l.from, on: l.pf.e.on || '', v: (pieces[l.from].slot === 'super' ? 0 : 2) + (l.pf.e.on ? 1 : 0) })).sort((x, y) => y.v - x.v)[0]; if (!src) return null;
      const pay = use.filter(n => n !== pieces[src.i].n).slice(0, 3); if (!pay.length) return null;
      const from = pieces[src.i].n + (src.on ? ` (${src.on})` : ''), s = pay.length > 1 ? '' : 's';
      return { v: pay.length + (k.el ? 1 : 0), t: k.kind === 'buff' ? `Keep ${k.l} up with ${from}. ${and(pay)} build${s} on it.` : k.kind === 'debuff' ? `Apply ${k.l} with ${from}. ${and(pay)} pay${s} off on it.` : `Make ${k.l} with ${from}. ${and(pay)} use${s} it.` };
    }).filter(Boolean).sort((x, y) => y.v - x.v).slice(0, 4).map(x => x.t);
    add('Synergies', syn);
    const jb = buildJobs(pieces, ev, ix, defs, role), by = id => name((jb?.jobs.find(j => j.id === id)?.by || []).filter(x => x.w >= 2).map(x => x.i)).slice(0, 3);
    const part = (...ids) => name([...new Set((jb?.jobs.find(j => j.id === 'alive')?.parts || []).filter(p => ids.includes(p.id)).flatMap(p => p.by.filter(x => x.w >= 2).map(x => x.i)))]).slice(0, 3);
    const alive = part('heal', 'guard'), control = part('control'), panic = by('panic'), ammo = by('ammo');
    add('Staying alive', [alive.length ? `Your healing and protection: ${and(alive)}.` : '', control.length ? `Keep enemies off you with ${and(control)}.` : '', panic.length ? `When things go wrong, use ${panic.length > 1 ? `${panic.slice(0, -1).join(', ')} or ${panic[panic.length - 1]}` : panic[0]}.` : '', ammo.length ? `Ammo comes from ${and(ammo)}.` : '']);
    const fg = buildFights(pieces, ix, defs, size);
    if (fg) add('Boss damage', [...fg.groups.tip, fg.backup.length ? `When heavy ammo runs out: ${and(name(fg.backup))}.` : '', (role === '' || role === 'boss') && pieces.some(p => p.slot === 'super') ? ph.fights.finalStand : '']);
    if (fg) { const helps = by('team'); add('Team', [helps.length ? `You help teammates with ${and(helps)}.` : '', ...fg.groups.team]); }
    add('Know your exotics', pieces.filter(p => p.it && /exotic/i.test(p.it.rarity || '')).flatMap(p => exoticLabels(p.n, ix).map(x => x.d.includes(p.n) ? x.d : `${p.n}: ${x.d}`)));
    return out;
  }
  // the player's notes first, then as many whole tips as fit (DIM keeps 1024 characters)
  function tipNotes(notes, tips, max = 1024) {
    let out = String(notes || '').trim().slice(0, max);
    for (const g of tips || []) { let open = false; for (const t of g.l) { const add = (open ? '\n' : `${out ? '\n\n' : ''}${g.h}\n`) + '- ' + t; if (out.length + add.length > max) continue; out += add; open = true; } }
    return out;
  }
  // ---------- DIM loadout import ----------
  // The reverse of dimLoadout: DIM's API Loadout JSON (from a ?loadout= share URL, or the JSON itself) -> a Ghost
  // build. Subclass + artifact come from their socketOverrides; weapons and armor are matched to the vault by
  // instance id, else by item hash; parameters.mods are placed in the pieces' sockets (slot mods on their slot,
  // then raid / artifice / tuning / general wherever a socket takes them).
  // Returns { b, missing: [hash], unplaced: [mod name], cls } (b still needs normBuild).
  function parseDimLoadout(text) {
    const t = String(text || '').trim(); if (!t) return { err: 'empty' };
    if (/^\{/.test(t)) { try { return { lo: JSON.parse(t) }; } catch { return { err: 'json' }; } }
    if (/^(https?:\/\/)?dim\.gg\//i.test(t) || /^[a-z0-9]{7,}$/i.test(t)) return { err: 'dimgg' };
    try {
      const u = new URL(/^https?:/i.test(t) ? t : 'https://' + t); const j = u.searchParams.get('loadout');
      if (!/destinyitemmanager\.com$/i.test(u.hostname) || !j) return { err: 'url' };
      return { lo: JSON.parse(j) };
    } catch { return { err: 'url' }; }
  }
  function fromDimLoadout(lo, defs, items) {
    const CLS = ['titan', 'hunter', 'warlock'];
    const all = [...(Array.isArray(lo?.equipped) ? lo.equipped : []).map(e => [e, true]), ...(Array.isArray(lo?.unequipped) ? lo.unequipped : []).map(e => [e, false])];
    let sub = null, art = null;
    for (const [e] of all) {
      const h = Number(e?.hash);
      for (const c of CLS) for (const [el, sc] of Object.entries(defs?.sub?.[c] || {})) if (sc?.h === h) sub ||= { c, el, sc, ov: e.socketOverrides || {} };
      const a = (defs?.artp || []).find(x => x.h === h); if (a) art ||= { a, ov: e.socketOverrides || {} };
    }
    const cls = CLS[lo?.classType] || sub?.c || 'warlock';
    const b = { name: String(lo?.name || 'DIM loadout').slice(0, 60), cls, el: sub?.c === cls ? sub.el : 'solar', sub: { aspects: [], fragments: [] }, w: {}, a: {}, mods: {} };
    if (lo?.notes) b.notes = String(lo.notes).slice(0, 1024);
    if (sub && sub.c === cls) for (const h of Object.values(sub.ov).map(Number)) {
      const k = SUB_SINGLE.find(k => findSub(sub.sc, k, h)); if (k) { b.sub[k] = h; continue; }
      for (const k2 of ['aspects', 'fragments']) if (findSub(sub.sc, k2, h)) b.sub[k2].push(h);
    }
    if (art) { b.artA = art.a.h; b.art = Object.values(art.ov).map(Number).filter(h => art.a.p.some(p => p[0] === h)); }
    // weapons and armor: the same copy (instance id), else another copy of the same item in the vault
    const byId = new Map((items || []).map(it => [String(it.id), it])); const used = new Set(); const missing = [];
    for (const [e, eq] of all) {
      const h = String(e?.hash || ''); if (!h || (sub && Number(h) === sub.sc.h) || (art && Number(h) === art.a.h)) continue;
      let it = byId.get(String(e.id || ''));
      if (!it || String(it.hash) !== h) it = (items || []).find(x => String(x.hash) === h && !used.has(String(x.id)) && (x.kind !== 'armor' || !x.equippable || norm(x.equippable) === cls || /any/i.test(x.equippable)));
      if (!it) { if (eq && !(defs?.sub && Object.values(defs.sub).some(o => Object.values(o).some(sc => sc.h === Number(h))))) missing.push(Number(h)); continue; }
      const g = it.kind === 'weapon' ? 'w' : it.kind === 'armor' ? 'a' : ''; const s = g === 'w' ? weaponSlot(it) : g === 'a' ? armorSlot(it) : '';
      if (!s || (b[g][s] && !eq)) continue;
      b[g][s] = { id: String(it.id), hash: String(it.hash || ''), name: it.name }; used.add(String(it.id));
    }
    // mods: name + which sockets take it
    const info = new Map();
    for (const s of A_SLOTS) for (const m of defs?.am?.[s] || []) info.set(m[3], [m[0], 's', s]);
    for (const m of defs?.am?.general || []) info.set(m[3], [m[0], 'g']);
    for (const [code, list] of Object.entries(defs?.sock?.m || {})) for (const m of list) if (!info.has(m[3])) info.set(m[3], [m[0], code]);
    const pieceOf = s => (items || []).find(x => String(x.id) === b.a[s]?.id);
    const lays = Object.fromEntries(A_SLOTS.map(s => { const it = pieceOf(s); return [s, modLayout(b.a[s]?.hash, defs, it ? tuneTier(it) : undefined)]; }));
    for (const s of A_SLOTS) b.mods[s] = lays[s].map(() => null);
    const rank = ([n, c]) => c === 's' ? 0 : c.startsWith('x:') ? 1 : c === 'a' ? 2 : c === 't' ? (/^balanced/i.test(n) ? 4 : 3) : 5;
    const wanted = (Array.isArray(lo?.parameters?.mods) ? lo.parameters.mods : []).map(h => info.get(Number(h))).filter(Boolean).sort((x, y) => rank(x) - rank(y));
    const unplaced = [];
    for (const [n, code, slot] of wanted) {
      const fits = s => { const it = pieceOf(s); if (code === 't' && !tuneFits(n, it)) return -1;
        return lays[s].findIndex(([, c], i) => b.mods[s][i] == null && c === code && (code !== 's' || s === slot)); };
      const order = code === 's' ? [slot] : code === 't' ? [...A_SLOTS].sort((p, q) => tuneAny(pieceOf(p)) - tuneAny(pieceOf(q))) : A_SLOTS;
      const s = order.find(s => fits(s) >= 0);
      if (s) b.mods[s][fits(s)] = n; else unplaced.push(n);
    }
    return { b, missing, unplaced, cls };
  }
  // ---------- premade builds (data/premade.json, tools/build-premade.mjs) ----------
  // what a premade asks for and which of it the vault has: the same version first, then another version of the same
  // item (a reissue, or the Adept copy); of several copies the highest tier, then the best rated
  // builds are made for PvE, whatever the vault is rated for
  const buildRating = it => it?.pve ?? it?.rating ?? null;
  // how close a weapon comes to one a premade asks for. o = [type, element, frame, ammo] (premade.json `wi`).
  // {v: 0–27, same: ['type', 'element', …]}
  function weaponLike(o, it) {
    if (!o) return { v: 0, same: [] };
    const eq = (a, b) => !!a && norm(a) === norm(b), ty = eq(o[0], it.type), same = [];
    if (ty) same.push('type'); if (ty && eq(o[2], it.frame)) same.push('frame'); if (eq(o[1], it.element)) same.push('element'); if (eq(o[3], it.ammo)) same.push('ammo');
    const V = { type: 12, frame: 6, element: 5, ammo: 4 }; return { v: same.reduce((n, k) => n + V[k], 0), same };
  }
  // the closest owned weapon for a premade's slot, or null when nothing comes near (another ammo type or another role)
  function premadeNear(x, items, wi) {
    const o = wi?.[x.h]; if (!o || x.g !== 'w') return null; let best = null;
    for (const it of items) { if (it.kind !== 'weapon' || it.tag === 'junk' || it.tag === 'infuse' || weaponSlot(it) !== x.s || (!x.x && /exotic/i.test(it.rarity))) continue;
      const l = weaponLike(o, it); if (l.v < 9) continue; const v = l.v + (buildRating(it) || 0) / 100; if (!best || v > best.v) best = { it, v, same: l.same }; }
    return best;
  }
  const premadeName = n => norm(String(n || '').replace(/\s*\((adept|timelost|harrowed|baroque)\)\s*$/i, ''));
  function premadeIndex(items) {
    const m = new Map();
    for (const it of items || []) { if (it.kind !== 'weapon' && it.kind !== 'armor') continue; const k = it.kind + '|' + premadeName(it.name); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
    return m;
  }
  function premadePieces(p, index) {
    const out = [];
    for (const [g, slots, kind] of [['a', A_SLOTS, 'armor'], ['w', W_SLOTS, 'weapon']]) for (const s of slots) {
      const x = p[g]?.[s]; if (!x) continue;
      const val = it => (String(it.hash) === String(x[0]) ? 1e6 : 0) + (Number(it.tier) || 0) * 1e3 + (Number(buildRating(it)) || 0);
      const it = (index.get(kind + '|' + premadeName(x[1])) || [])
        .filter(i => (g === 'w' ? weaponSlot(i) : armorSlot(i)) === s && (g === 'w' || !i.equippable || norm(i.equippable) === p.cls || /any/i.test(i.equippable)))
        .sort((a, b) => val(b) - val(a))[0] || null;
      out.push({ g, s, h: x[0], n: x[1], x: !!x[2], it });
    }
    return out;
  }
  // A premade's stat plan, e.g. "W200 > S100+ > M50! > C70 = G70": stats in the order the build wants them (H M G S C W),
  // `=` ties, `+` more is welcome, `!` more is wasted. Targets are what armor, mods and fragments should reach;
  // font mods add to them while Armor Charge lasts. {want: [{k, t, up, cap, lv}], val(stats[6]), w[6]}
  const PLAN_K = { H: 'Health', M: 'Melee', G: 'Grenade', S: 'Super', C: 'Class', W: 'Weapons' }, PLAN_W = [1, 0.5, 0.28, 0.16, 0.1];
  function statPlan(str) {
    const want = String(str || '').split('>').flatMap((g, lv) => g.split('=').map(x => { const m = x.trim().match(/^([HMGSCW])(\d{1,3})([+!]?)$/); return m && Number(m[2]) > 0 ? { k: PLAN_K[m[1]], t: Math.min(OPT_CAP, Number(m[2])), up: m[3] === '+', cap: m[3] === '!', lv } : null; })).filter(Boolean);
    if (!want.length) return null;
    const by = ARMOR3.map(k => want.find(x => x.k === k)), w = by.map(x => x ? PLAN_W[Math.min(x.lv, 4)] : 0);
    // each point toward a target counts by the stat's place; tied stats grow together. Past the target it counts a little
    // where more is welcome, next to nothing elsewhere, and against the build where it is wasted.
    const one = (i, v) => { const p = by[i], x = Math.max(0, Math.min(OPT_CAP, v)); if (!p) return x * (ARMOR3[i] === 'Health' ? 0.002 : 0.01);
      const f = Math.min(1, x / p.t); return w[i] * p.t * (0.85 * f + 0.15 * (1 - (1 - f) * (1 - f))) + Math.max(0, x - p.t) * (p.up ? 0.04 : p.cap ? -0.01 : 0.006); };
    return { want, w, one, val: st => { let n = 0; for (let i = 0; i < 6; i++) n += one(i, st[i]); return n; } };
  }
  // font mods in a build: {stat: points while you have Armor Charge}; one, two or three give 20, 40 or 50
  function fontStats(b) { const o = {}; for (const s of A_SLOTS) for (const n of b.mods?.[s] || []) { const m = /^(\w+) Font$/.exec(n || ''); if (m && ARMOR3.includes(m[1])) o[m[1]] = Math.min(50, (o[m[1]] || 0) + 20); } return o; }
  const STAT_SOCK = 'gta';
  const isStatMod = (n, defs) => !!(defs?.am?.general || []).some(m => m[0] === n) || TUNE_RE.test(n) || / Forged$/.test(n);
  // the armor that gets closest to a stat plan: the best drafts, [{slot: item}], or none when the sets can't be worn.
  // keep: {slot: copies of the exotic to wear, or null = leave open}; need: {set index: pieces to wear}. The original's own pieces win
  // ties, and so does armor that is already masterworked. A small beam over the slots; every draft counts the five +10 mods it can still take. Armor counts as
  // masterworked (optPiece), so a piece that still needs it can win; armorUpgrade says what is left to do.
  function fitArmor(p, plan, base, keep, need, items, defs) {
    const hashes = new Set(Object.values(p.a).map(x => String(x[0])));
    const opt = it => { const o = optPiece(it, defs); if (!o) return null; const st = o.st.slice(), h = ARMOR3.indexOf('Health');
      // Tier 5 tuning: 5 points from the stat the plan wants least
      const u = o.tune?.fixed ?? (o.tune?.flex ? plan.w.indexOf(Math.max(...plan.w)) : null);
      if (u != null && plan.w[u]) { const d = st[h] >= 5 ? h : st.map((v, i) => i).filter(i => i !== u && st[i] >= 5).sort((x, y) => plan.w[x] - plan.w[y])[0]; if (d != null) { st[u] += 5; st[d] -= 5; } }
      return { it, st, set: defs?.as?.[it.hash], bon: (hashes.has(String(it.hash)) ? 0.5 : 0) - (armorUpgrade(it, defs) ? 3 : 0), v: st.reduce((n, x, i) => n + x * plan.w[i], 0) }; };
    const withMods = st => { const x = st.slice(); let v = plan.val(x); for (let n = 0; n < 5; n++) { let bi = -1, bg = 0; for (let i = 0; i < 6; i++) { if (!plan.w[i]) continue; const g = plan.one(i, x[i] + OPT_MAJOR) - plan.one(i, x[i]); if (g > bg) { bg = g; bi = i; } } if (bi < 0) break; x[bi] += OPT_MAJOR; v += bg; } return v; };
    const mine = items.filter(it => it.kind === 'armor' && !isExo(it) && it.tag !== 'junk' && it.tag !== 'infuse' && (!it.equippable || norm(it.equippable) === p.cls || /any/i.test(it.equippable)));
    const pools = [];
    for (const s of [...A_SLOTS].sort((x, y) => (y in keep) - (x in keep))) {
      if (s in keep) { if (keep[s]) pools.push([s, keep[s].map(it => opt(it) || { it, st: [0, 0, 0, 0, 0, 0], bon: 0 })]); continue; }
      const per = {}, l = mine.filter(it => armorSlot(it) === s).map(opt).filter(Boolean).sort((x, y) => y.v + y.bon - x.v - x.bon).filter((o, i) => { const k = o.set ?? '-'; per[k] = (per[k] || 0) + 1; return i < 40 || (need[k] && per[k] <= 10); });
      if (l.length) pools.push([s, l]);
    }
    let ds = [{ st: base, n: {}, ids: {}, bon: 0 }];
    pools.forEach(([s, pool], at) => {
      const left = pools.slice(at + 1), can = n => { let sum = 0; for (const k in need) { const m = need[k] - (n[k] || 0); if (m > 0) { sum += m; if (left.filter(([, l]) => l.some(o => String(o.set) === k)).length < m) return false; } } return sum <= left.length; };
      const next = []; for (const d of ds) for (const o of pool) { const n = o.set != null ? { ...d.n, [o.set]: (d.n[o.set] || 0) + 1 } : d.n; if (!can(n)) continue;
        const st = d.st.map((v, i) => v + o.st[i]), bon = d.bon + o.bon; next.push({ st, n, bon, ids: { ...d.ids, [s]: o.it }, v: withMods(st) + bon }); }
      ds = next.sort((x, y) => y.v - x.v).slice(0, 120);
    });
    return ds.slice(0, 12).map(d => ({ ids: d.ids, bon: d.bon }));
  }
  // what a piece still gains from upgrading: {st: {stat: +n}, energy: [now, full]}, or null when nothing is left
  const fullEnergy = it => Math.max(it.energy || 0, Number(it.tier) >= 4 ? 11 : 10);
  function armorUpgrade(it, defs) {
    const s = it && armorSlot(it), pt = s && armorParts(it, defs, s), o = pt && optPiece(it, defs); if (!o) return null;
    const st = {}; ARMOR3.forEach((k, i) => { const d = o.st[i] - pt.base[k] - pt.mw[k]; if (d > 0) st[k] = d; });
    const energy = it.energy != null && it.energy < fullEnergy(it) ? [it.energy, fullEnergy(it)] : null;
    return Object.keys(st).length || energy ? { st, energy } : null;
  }
  // stat mods, tuning and artifice mods for a plan: every such socket of the build is set again, the slot mods stay.
  // A mod already on the armor that works against the plan is planned out (MOD_NONE). Armor counts as fully
  // masterworked, like the original's; armorUpgrade names what a piece still needs. Returns the stats.
  function fitMods(b, plan, defs, byId) {
    const socks = [], st = ARMOR3.map(() => 0);
    for (const s of A_SLOTS) {
      const it = byId.get(b.a?.[s]?.id); if (!it) continue; const pt = armorParts(it, defs, s), l = pt.lay.map((_, i) => b.mods?.[s]?.[i] || null);
      pt.lay.forEach(([, c], i) => { if (STAT_SOCK.includes(c)) l[i] = MOD_NONE; });
      const cost = n => n && n !== MOD_NONE ? modCost(n, s, defs) : 0; let left = fullEnergy(it) - l.reduce((n, m) => n + cost(m), 0);
      b.mods[s] = l; const e = { left, use: 0 };
      pt.lay.forEach(([, c], i) => { if (!STAT_SOCK.includes(c)) return;
        const opts = modsFor(s, defs, c).filter(m => !/^empty|^default/i.test(m[0]) && !modLocked(m[0], defs) && (c !== 't' || tuneFits(m[0], it))).map(m => [m[0], m[1] || 0, ARMOR3.map(k => modStatsOn(m[0], s, pt.base, defs)[k] || 0)]).filter(m => m[2].some(Boolean));
        socks.push({ s, i, e, opts, on: null }); });
      optPiece(it, defs).st.forEach((v, i) => { st[i] += v; });
      // what is on the armor in a slot-mod socket with nothing planned stays if the energy allows
      pt.lay.forEach(([, c], i) => { if (l[i] || !pt.inserted[i]) return; const n = cost(pt.inserted[i]); e.ins = [...(e.ins || []), [i, n, l]]; });
    }
    buildFrag(b, defs).forEach((v, i) => { st[i] += v; });
    const plus = (a, m, k) => { for (let i = 0; i < 6; i++) a[i] += k * m[2][i]; };
    // best single choice first, then every socket is tried again with the others in place
    const bestFor = x => { let r = null, v0 = plan.val(st); for (const m of x.opts) { if (x.e.use + m[1] > x.e.left) continue; plus(st, m, 1); const g = plan.val(st) - v0; plus(st, m, -1); if (g > 0.05 && (!r || g > r.g + 1e-9 || (Math.abs(g - r.g) < 1e-9 && m[1] < r.m[1]))) r = { x, m, g }; } return r; };
    const put = (x, m) => { x.on = m; if (m) { plus(st, m, 1); x.e.use += m[1]; } }, take = x => { if (x.on) { plus(st, x.on, -1); x.e.use -= x.on[1]; x.on = null; } };
    for (;;) { const r = socks.filter(x => !x.on).map(bestFor).filter(Boolean).sort((p, q) => q.g - p.g)[0]; if (!r) break; put(r.x, r.m); }
    for (let n = 0; n < 2; n++) for (const x of socks) { take(x); const r = bestFor(x); if (r) put(x, r.m); }
    for (const x of socks) if (x.on) b.mods[x.s][x.i] = x.on[0];
    for (const e of new Set(socks.map(x => x.e))) for (const [i, n, l] of e.ins || []) { if (e.use + n <= e.left) e.use += n; else l[i] = MOD_NONE; }
    return st;
  }
  const buildFrag = (b, defs) => { const out = ARMOR3.map(() => 0), sc = subOf(b, defs); for (const h of b.sub?.fragments || []) for (const [k, v] of Object.entries(findSub(sc, 'fragments', h)?.st || {})) { const i = ARMOR3.indexOf(k); if (i >= 0) out[i] += v; } return out; };
  // fit a build that started from premade p to its stat plan: the exotic it wears stays (its best copy), the other four
  // slots take the owned legendary armor that gets closest, with the original's set bonuses where they don't cost too much,
  // then stat mods and tuning. b needs cls, el, sub, a, mods; slot mods move along with their slot.
  const SET_COST = 70;
  function premadeFit(b, p, defs, items) {
    const plan = statPlan(p.st); if (!plan) return b;
    const byId = new Map(items.map(it => [it.id, it])), pieces = premadePieces(p, premadeIndex(items)), keep = {}, base = buildFrag(b, defs);
    const worn = A_SLOTS.map(s => byId.get(b.a?.[s]?.id)).find(isExo);
    for (const x of pieces) if (x.g === 'a' && x.x && !worn) keep[x.s] = null;
    // exotic class items roll different perks, so the copy that is worn stays; other exotics can take any copy
    if (worn) { const s = armorSlot(worn); const l = s === 'class' ? [] : items.filter(it => it.kind === 'armor' && isExo(it) && String(it.hash) === String(worn.hash) && it.tag !== 'junk' && it.tag !== 'infuse'); keep[s] = l.length ? l : [worn]; }
    const slotMods = {}, own = { a: b.a, mods: b.mods };
    for (const s of A_SLOTS) slotMods[s] = (b.mods?.[s] || []).filter(n => n && n !== MOD_NONE && !isStatMod(n, defs));
    // the best drafts are settled by the stats they reach with real mods in real sockets
    const settle = need => { let win = null; for (const { ids, bon } of fitArmor(p, plan, base, keep, need, items, defs)) { b.a = { ...own.a }; b.mods = structuredClone(own.mods); let lost = 0; for (const s of A_SLOTS) { const it = ids[s]; if (!it) continue; b.a[s] = { id: String(it.id), hash: String(it.hash || ''), name: it.name }; b.mods[s] = placeMods(slotMods[s], modLayout(it.hash, defs, tuneTier(it)), s, defs); lost += slotMods[s].length - b.mods[s].filter(Boolean).length; }
      // armor without a socket for one of the build's own mods is worth less
      const st = fitMods(b, plan, defs, byId), v = plan.val(st) + bon - 15 * lost; if (!win || v > win.v) win = { v, tot: st.reduce((n, x) => n + x, 0), a: b.a, mods: b.mods }; } return win; };
    // the original's set bonuses stay unless they cost more than SET_COST points of the stat total (user rule 2026-12-22);
    // when all of them cost too much, fewer of them get the same test
    const cnt = {}; for (const [h] of Object.values(p.a)) { const s = defs?.as?.[h]; if (s != null) cnt[s] = (cnt[s] || 0) + 1; }
    let goals = [{}]; for (const s in cnt) if (cnt[s] > 1) goals = goals.flatMap(g => [...(cnt[s] > 3 ? [{ ...g, [s]: 4 }] : []), { ...g, [s]: 2 }, g]);
    const worth = g => Object.values(g).reduce((n, c) => n + c, 0), free = settle({}); let win = free;
    for (const w of [...new Set(goals.map(worth))].sort((x, y) => y - x)) { if (!w) break; const r = goals.filter(g => worth(g) === w).map(settle).filter(x => x && free.tot - x.tot <= SET_COST).sort((x, y) => y.v - x.v)[0]; if (r) { win = r; break; } }
    b.a = win.a; b.mods = win.mods;
    // a slot that stays open gets its stat mod with its piece
    for (const s of A_SLOTS) if (!b.a[s] && b.mods[s]) b.mods[s] = b.mods[s].map(n => n && n !== MOD_NONE && isStatMod(n, defs) ? null : n);
    return b;
  }
  // the parts of a build a premade fills: subclass, artifact, the weapons and armor the vault has, and the mods that
  // fit them. Everything else stays open for the player. {b: {sub, w, a, mods, artA, art}, missing, unplaced}
  function premadeFill(p, defs, items) {
    const pieces = premadePieces(p, premadeIndex(items)), own = pieces.filter(x => x.it).map(x => x.it);
    const ov = l => Object.fromEntries(l.filter(Boolean).map((h, i) => [i, h]));
    const lo = { classType: DIM_CLASS[p.cls], equipped: [
      { hash: defs?.sub?.[p.cls]?.[p.el]?.h, socketOverrides: ov([...SUB_SINGLE.map(k => p.sub[k]), ...(p.sub.aspects || []), ...(p.sub.fragments || [])]) },
      ...(p.artA ? [{ hash: p.artA, socketOverrides: ov(p.art || []) }] : []),
      ...own.map(it => ({ id: String(it.id), hash: it.hash }))], parameters: { mods: p.mods || [] } };
    const r = fromDimLoadout(lo, defs, own);
    const b = { cls: p.cls, el: p.el, sub: r.b.sub, w: r.b.w, a: r.b.a, mods: r.b.mods };
    if (p.st && items?.some(it => it.kind === 'armor')) premadeFit(b, p, defs, items);
    return { b: { sub: b.sub, w: b.w, a: b.a, mods: b.mods, artA: r.b.artA || 0, art: r.b.art || [] }, missing: pieces.filter(x => !b[x.g][x.s]), unplaced: r.unplaced };
  }
  // ---------- DIM loadout share link ----------
  // DIM opens https://app.destinyitemmanager.com/loadouts?loadout=<JSON of its API Loadout> (DIM source:
  // loadout-share/loadout-import.ts decodeUrlLoadout; type: dim-api api/shapes/loadouts.ts). The subclass is an
  // equipped item with socketOverrides {socketIndex: plugHash}; weapons/armor are {id, hash}; mods go in
  // parameters.mods as hashes and DIM assigns them to armor pieces itself.
  const DIM_CLASS = { titan: 0, hunter: 1, warlock: 2 };
  function dimLoadout(b, defs, byId, id) {
    const equipped = []; const sc = subOf(b, defs);
    if (sc?.so) {
      const ov = {}; const used = new Set();
      const place = a => { if (!a?.c) return; const i = sc.so.findIndex((c, k) => !used.has(k) && c.split('|').includes(a.c)); if (i >= 0) { used.add(i); ov[i] = a.h; } };
      for (const k of SUB_SINGLE) place(findSub(sc, k, b.sub?.[k]));
      for (const k of ['aspects', 'fragments']) for (const h of b.sub?.[k] || []) place(findSub(sc, k, h));
      equipped.push(Object.keys(ov).length ? { hash: sc.h, socketOverrides: ov } : { hash: sc.h });
    }
    for (const [g, slots] of [['w', W_SLOTS], ['a', A_SLOTS]]) for (const s of slots) {
      const r = b[g]?.[s]; if (!r) continue;
      const hash = Number(byId?.get(r.id)?.hash || r.hash); if (!hash) continue;
      equipped.push(ID_RE.test(String(r.id)) ? { id: String(r.id), hash } : { hash });
    }
    // artifact: an equipped item like the subclass, its perks as socketOverrides (row r, cell k -> the k-th socket of tier r+1)
    const art = artOf(b, defs);
    if (art) {
      const ov = {}; const socks = [1, 2, 3].map(t => (art.s || []).filter(x => x[1] === t).map(x => x[0]));
      artSlots(artValid(b.art, art), art).forEach((row, r) => row.forEach((p, k) => { if (p && socks[r][k] != null) ov[socks[r][k]] = p[0]; }));
      equipped.push(Object.keys(ov).length ? { hash: art.h, socketOverrides: ov } : { hash: art.h });
    }
    // armor mods: exactly what the page shows per socket, the build's mod or else the one on the armor now
    // (DIM counts only the mods in the loadout); planned-empty sockets ask DIM to clear the rest
    const mods = []; let clear = false;
    const hashOf = (n, s, c) => (modsFor(s, defs, c).find(x => norm(x[0]) === norm(n)) || modsFor(s, defs).find(x => norm(x[0]) === norm(n)))?.[3];
    for (const s of A_SLOTS) {
      const list = b.mods?.[s] || []; const it = byId?.get(b.a?.[s]?.id);
      const pt = it && armorParts(it, defs, s); const lay = pt?.lay || modLayout(b.a?.[s]?.hash, defs); const ins = pt?.inserted || [];
      lay.forEach(([, c], i) => { if (list[i] === MOD_NONE) { clear = true; return; } const n = list[i] || ins[i]; const h = n && !modLocked(n, defs) && hashOf(n, s, c); if (h) mods.push(h); });
    }
    const lo = { id, name: String(b.name || 'Ghost build').slice(0, 60), classType: DIM_CLASS[b.cls] ?? 3, equipped, unequipped: [] };
    if (mods.length || clear) lo.parameters = { mods, ...(clear ? { clearMods: true } : {}) };
    if (b.notes) lo.notes = String(b.notes).slice(0, 1024);
    return lo;
  }
  const dimLink = lo => 'https://app.destinyitemmanager.com/loadouts?loadout=' + encodeURIComponent(JSON.stringify(lo));
  // the subclass socket changes that turn a character's subclass (inst.plugs, init = each socket's empty plug) into
  // the build's choices. Order matters to Bungie: unwanted fragments come out first (aspects set how many fragment
  // sockets are open, and a fragment can't sit in two sockets), then aspects, abilities, and the new fragments.
  const SUB_RE = { super: /\.supers$/, classAbility: /\.class_abilities$/, movement: /\.movement$/, melee: /\.melee$/, grenade: /\.grenades$/, aspects: /\.aspects$/, fragments: /\.fragments$/ };
  function subclassPlan(b, defs, inst, init) {
    const sc = subOf(b, defs); if (!sc || !inst || !Array.isArray(inst.plugs)) return null;
    const so = sc.so || [], cur = inst.plugs.slice(), ini = Array.isArray(init) ? init : [];
    const socks = k => so.map((c, i) => String(c).split('|').some(x => SUB_RE[k].test(x)) ? i : -1).filter(i => i >= 0);
    const nameOf = h => { for (const k of Object.keys(SUB_RE)) { const a = findSub(sc, k, h); if (a) return a.n; } return ''; };
    const L = { super: 'Super', classAbility: 'class ability', movement: 'jump', melee: 'melee', grenade: 'grenade' };
    const removes = [], aspects = [], abil = [], frags = [];
    // place the wanted plugs: keep those already in one of the target sockets, fill free targets with the rest,
    // empty the other sockets that hold something unwanted
    const place = (idx, targets, want, out, rmOut, what) => {
      const kept = new Set(), used = new Set();
      for (const i of targets) if (want.includes(cur[i]) && !kept.has(cur[i])) { kept.add(cur[i]); used.add(i); }
      const free = targets.filter(i => !used.has(i));
      for (const h of want) if (!kept.has(h)) { const i = free.shift(); if (i == null) break; used.add(i); out.push({ si: i, h, label: `${what}: ${nameOf(h)}` }); }
      for (const i of idx) if (!used.has(i) && ini[i] && cur[i] && cur[i] !== ini[i]) rmOut.push({ si: i, h: ini[i], label: `Remove ${what.toLowerCase()} ${nameOf(cur[i]) || ''}`.trim() });
    };
    const fi = socks('fragments'), ai = socks('aspects');
    place(fi, fi.slice(0, fragSlots(b, defs)), b.sub?.fragments || [], frags, removes, 'Fragment');
    place(ai, ai, b.sub?.aspects || [], aspects, aspects, 'Aspect');
    for (const k of SUB_SINGLE) {
      const a = findSub(sc, k, b.sub?.[k]); const i = socks(k)[0];
      if (a && i != null && cur[i] !== a.h) abil.push({ si: i, h: a.h, label: `${k === 'super' ? 'Super' : L[k][0].toUpperCase() + L[k].slice(1)}: ${a.n}` });
    }
    return [...removes, ...aspects, ...abil, ...frags];
  }
  // builds saved by several open windows: base = what this window last read or wrote (Map id -> JSON), mine = its list,
  // theirs = what is stored now. A build only one side changed takes that change, both sides: the newest; a build deleted
  // on one side goes unless the other side changed it.
  function mergeBuilds(base, mine, theirs) {
    const js = JSON.stringify, their = new Map(theirs.map(b => [b.id, b])), own = new Set(mine.map(b => b.id)), out = [];
    for (const m of mine) {
      const t = their.get(m.id), was = base.get(m.id), changed = js(m) !== was;
      if (!t) { if (was == null || changed) out.push(m); continue; }
      out.push(js(t) !== was && js(t) !== js(m) && (!changed || (t.updated || 0) > (m.updated || 0)) ? t : m);
    }
    for (const t of theirs) if (!own.has(t.id) && js(t) !== base.get(t.id)) out.push(t);
    return out;
  }
  // the artifact socket changes that turn a character's artifact (inst.plugs, init = each socket's empty plug) into the
  // build's perks: [{ si, h, was, n }]. Perks already in a socket that takes them stay; a socket the build has no perk
  // for keeps what it holds. Bungie refuses the same perk twice, so a perk that moves leaves its old socket first.
  function artifactPlan(b, defs, inst, init) {
    const art = artOf(b, defs); if (!art || !inst || !Array.isArray(inst.plugs)) return null;
    const cur = inst.plugs.slice(), socks = art.s || [], nameOf = h => art.p.find(p => p[0] === h)?.[1] || '';
    const want = artValid(b.art, art).map(h => art.p.find(p => p[0] === h));
    // the placement that leaves the most sockets as they are (7 sockets at most)
    let best = null; const at = new Map();
    const go = (k, kept) => {
      if (best && kept + want.length - k <= best.kept) return;
      if (k === want.length) { best = { kept, at: new Map(at) }; return; }
      const p = want[k];
      for (const [si, tier] of [...socks].sort((x, y) => (cur[y[0]] === p[0]) - (cur[x[0]] === p[0]) || x[1] - y[1])) {
        if (tier < p[2] || at.has(si)) continue;
        at.set(si, p[0]); go(k + 1, kept + (cur[si] === p[0] ? 1 : 0)); at.delete(si);
      }
    };
    go(0, 0); if (!best) return [];
    const todo = [...best.at].filter(([si, h]) => cur[si] !== h).sort((x, y) => x[0] - y[0]), out = [];
    const put = (si, h) => { out.push({ si, h, was: nameOf(cur[si]), n: nameOf(h) }); cur[si] = h; };
    while (todo.length) {
      const i = todo.findIndex(([, h]) => !cur.includes(h));
      if (i >= 0) { put(...todo[i]); todo.splice(i, 1); continue; }
      const from = cur.indexOf(todo[0][1]); if (!init?.[from]) return null;
      put(from, init[from]);
    }
    return out;
  }
  // armor mod sockets of one armor piece (Bungie, defs.sock): [[socketIndex, code]], code g general, s slot-specific,
  // t tuning, a artifice, x:<name> raid / seasonal. Without a known piece: 1 general + 3 slot sockets (Armor 3.0).
  const MOD_DEFAULT = [[-1, 'g'], [-1, 's'], [-1, 's'], [-1, 's']];
  // tier: the piece's gear tier when known; the tuning socket only works on Tier 5 armor
  function modLayout(hash, defs, tier) {
    const sk = defs?.sock; const i = sk?.a?.[String(hash || '')]; const lay = i != null ? sk.lay[i] : MOD_DEFAULT;
    return lay.filter(([, c]) => c === 'g' || c === 's' || ((c === 't' || c === 'a' || c.startsWith('x:')) && (sk?.m?.[c] || []).length && !(c === 't' && tier != null && tier !== '' && Number(tier) < 5)));
  }
  // the tier that decides the tuning socket: exotics take any tuning mod at any tier, legendaries need Tier 5
  const isExoticArmor = it => /exotic/i.test(it?.rarity || '');
  const tuneTier = it => isExoticArmor(it) ? 5 : it?.tier;
  // can this tuning mod go on this piece: Balanced anywhere; +X / -Y only where X is the Tuned stat (exotics: any).
  // DIM writes the Tuned stat in lower case ("weapons"), the mod names are capitalised.
  // any +5 / −5 pair fits: exotics, and legendary copies whose tuning socket offers every pair (it.tuning 'Any')
  const tuneAny = it => isExoticArmor(it) || /^any$/i.test(String(it?.tuning || ''));
  const tuneFits = (n, it) => !/^[+]/.test(n) || !it || tuneAny(it) || !it.tuning || n.toLowerCase().startsWith(`+${String(it.tuning).toLowerCase()} /`);
  // mods whose only copy needs a Seasonal Artifact selection no current artifact offers (dual / combo siphons)
  const modLocked = (n, defs) => !!defs?.aml?.includes(n);
  // The curated interactions without armor mods nobody can equip now: the dual / combo siphons only work from an artifact, and
  // no artifact offers them (defs.aml, from Bungie's own insertion rule, so a data refresh brings back any that returns).
  function liveIx(ix, defs) {
    for (const [id, m] of Object.entries(ix?.m || {})) if (id.startsWith('mod:') && modLocked(m[0], defs)) { delete ix.m[id]; if (ix.p) delete ix.p[id]; }
    return ix;
  }
  const MOD_SOCK_L = { g: 'General', t: 'Tuning', a: 'Artifice' };
  const modSockLabel = (c, slotLabel) => c === 's' ? slotLabel : MOD_SOCK_L[c] || (/^x:raid/.test(c) ? 'Raid' : /^x:season/.test(c) ? 'Seasonal' : 'Activity');
  // the mods one socket takes (code given), or every mod an armor slot can hold (lookups: costs, stats, hashes)
  // DIM's source keys are lowercase words run together; show them spaced and capitalised. Unknown keys fall back to
  // the key with its first letter capitalised. Search still matches the raw key (norm drops spaces).
  const SOURCE_NAMES = {"monumentoftriumph": "Monument of Triumph", "dungeon": "Dungeon", "ironbanner": "Iron Banner", "crucible": "Crucible", "engram": "Engram", "seasonpass": "Season Pass", "events": "Events", "lastwish": "Last Wish", "rahool": "Rahool", "paleheart": "Pale Heart", "duality": "Duality", "renegades": "Renegades", "campaign": "Campaign", "exoticquest": "Exotic Quest", "brave": "BRAVE", "30th": "30th Anniversary", "pantheon": "Pantheon", "rootofnightmares": "Root of Nightmares", "blackarmory": "Black Armory", "desertperpetual": "Desert Perpetual", "edgeoffate": "Edge of Fate", "moon": "Moon", "nightfall": "Nightfall", "europa": "Europa", "deluxe": "Deluxe", "sonar": "Sonar", "kepler": "Kepler", "battlegrounds": "Battlegrounds", "deepstonecrypt": "Deep Stone Crypt", "dreaming": "Dreaming", "sparrowracingleague": "Sparrow Racing League", "rivenslair": "Riven's Lair", "strikes": "Strikes", "contact": "Contact", "reclaim": "Reclaim", "rasputin": "Rasputin", "throneworld": "Throne World", "pinnacleops": "Pinnacle Ops", "echoes": "Echoes", "edz": "EDZ", "heresy": "Heresy", "wellspring": "Wellspring", "crotasend": "Crota's End", "neomuna": "Neomuna", "revenant": "Revenant", "gardenofsalvation": "Garden of Salvation", "trials": "Trials", "dcv": "DCV", "gambit": "Gambit", "nessus": "Nessus", "evidenceboard": "Evidence Board", "haunted": "Haunted", "mercury": "Mercury", "ritual-weapon": "Ritual Weapon", "cosmodrome": "Cosmodrome", "avalon": "Avalon", "lost": "Lost", "lostsectors": "Lost Sectors", "vaultofglass": "Vault of Glass", "kingsfall": "King's Fall", "vowofthedisciple": "Vow of the Disciple", "salvationsedge": "Salvation's Edge", "ghostsofthedeep": "Ghosts of the Deep", "prophecy": "Prophecy", "pitofheresy": "Pit of Heresy", "shatteredthrone": "Shattered Throne", "spireofthewatcher": "Spire of the Watcher", "warlordsruin": "Warlord's Ruin", "vespershost": "Vesper's Host", "sundereddoctrine": "Sundered Doctrine", "dreamingcity": "Dreaming City", "tangledshore": "Tangled Shore", "zerohour": "Zero Hour", "presage": "Presage", "raid": "Raid", "gunsmith": "Gunsmith", "xur": "Xûr", "eververse": "Eververse", "vanguard": "Vanguard"};
  const sourceName = k => !k ? '' : SOURCE_NAMES[String(k).toLowerCase()] || (String(k)[0].toUpperCase() + String(k).slice(1));
  const modsFor = (slot, defs, code) => code === 'g' ? (defs?.am?.general || []) : code === 's' ? (defs?.am?.[slot] || []) : code ? (defs?.sock?.m?.[code] || [])
    : [...(defs?.am?.[slot] || []), ...(defs?.am?.general || []), ...Object.values(defs?.sock?.m || {}).flat()];
  const modFits = (n, code, slot, defs) => modsFor(slot, defs, code).some(x => norm(x[0]) === norm(n));
  // b.mods[slot][i] === MOD_NONE: the socket is planned empty (take out the mod that's on the armor); it stays put
  const MOD_NONE = '-';
  function placeMods(list, lay, slot, defs) {
    const out = lay.map(() => null); const rest = [];
    (Array.isArray(list) ? list : []).forEach((n, i) => { if (typeof n !== 'string' || !n) return; if (n === MOD_NONE) { if (i < lay.length) out[i] = MOD_NONE; return; } if (i < lay.length && out[i] == null && modFits(n, lay[i][1], slot, defs)) out[i] = n; else rest.push(n); });
    for (const n of rest) { const j = out.findIndex((x, k) => x == null && modFits(n, lay[k][1], slot, defs)); if (j >= 0) out[j] = n; }
    return out;
  }
  const modCost = (n, slot, defs) => modsFor(slot, defs).find(x => norm(x[0]) === norm(n))?.[1] || 0;

  // ---------- Armor optimizer ----------
  // Based on D2ArmorPicker by Mijago (d2armorpicker.com, github.com/Mijago/D2ArmorPicker), used with the author's
  // permission; Ghost's version is a rewrite of its approach: dedupe and prune each slot, try every combination of
  // the five slots (one exotic at most), and for each one find the fewest stat mods (one per piece's general socket:
  // minor +5 / major +10; artifice sockets +3) and Tier 5 tunings (+5 / -5, or Balanced +1 to the three lowest) that
  // reach the target of every stat. Stats run to 200. Masterwork: Armor 3.0 +1 per level to the 3 lowest base stats
  // (D2AP: the non-archetype stats), legacy +2 to all.
  const OPT_CAP = 200;
  const OPT_MINOR = 5, OPT_MAJOR = 10, OPT_ART = 3, OPT_TUNE = 5;
  const OPT_COST = { minor: 1, major: 3 };
  // per stat distance d: every way to cover it ([artifice, minor, major, points]) that no other way beats on all three
  // counts (D2AP precomputes the same table)
  const OPT_TABLE = (() => {
    const all = [];
    for (let a = 0; a <= 5; a++) for (let mi = 0; mi <= 5; mi++) for (let ma = 0; mi + ma <= 5; ma++) all.push([a, mi, ma, a * OPT_ART + mi * OPT_MINOR + ma * OPT_MAJOR]);
    const T = [];
    for (let d = 0; d <= 80; d++) {
      const ok = all.filter(e => e[3] >= d);
      const keep = ok.filter(e => !ok.some(f => f !== e && f[0] <= e[0] && f[2] <= e[2] && f[1] + f[2] <= e[1] + e[2] && (f[0] < e[0] || f[2] < e[2] || f[1] + f[2] < e[1] + e[2] || f[3] < e[3])));
      keep.sort((x, y) => (x[1] + x[2]) - (y[1] + y[2]) || x[2] - y[2] || x[0] - y[0]);
      T.push(keep);
    }
    return T;
  })();
  const optScore = (mi, ma, a) => (mi + ma) * 1000 + (mi * OPT_COST.minor + ma * OPT_COST.major) * 10 + a;
  // fewest mods covering dist[6]: {score, pick: [[a, mi, ma, pts] per stat]} or null. lim = {art, mods, major}
  function optSolve(dist, lim, bound = Infinity) {
    let sum = 0; for (let i = 0; i < 6; i++) { if (dist[i] > 80) return null; sum += dist[i]; }
    if (!sum) return { score: 0, pick: dist.map(() => [0, 0, 0, 0]) };
    if (sum > lim.art * OPT_ART + Math.min(lim.mods, lim.major) * OPT_MAJOR + Math.max(0, lim.mods - lim.major) * OPT_MINOR) return null;
    let best = null, bestS = bound; const cur = [];
    const dfs = (i, a, mi, ma) => {
      if (optScore(mi, ma, a) >= bestS) return;
      if (i === 6) { bestS = optScore(mi, ma, a); best = cur.slice(); return; }
      for (const e of OPT_TABLE[dist[i]]) {
        const na = a + e[0], nmi = mi + e[1], nma = ma + e[2];
        if (na > lim.art || nma > lim.major || nmi + nma > lim.mods) continue;
        cur[i] = e; dfs(i + 1, na, nmi, nma);
      }
    };
    dfs(0, 0, 0, 0);
    return best ? { score: bestS, pick: best } : null;
  }
  // one vault piece as the optimizer sees it (null when it can't take part)
  // an exotic class item is its two Spirits: copies with other Spirits are other items ('' for everything else)
  const spiritsOf = it => isExoticArmor(it) ? (it.perks || []).filter(p => p.s && /^spirit of /i.test(p.n)).map(p => p.n).sort().join(' + ') : '';
  function optPiece(it, defs, cfg = {}) {
    const slot = armorSlot(it); const ap = slot && armorParts(it, defs, slot); if (!ap) return null;
    const exotic = /exotic/i.test(it.rarity || '');
    const assume = exotic ? cfg.assumeExoticMw !== false : cfg.assumeLegendaryMw !== false;
    const st = ARMOR3.map(k => ap.base[k] || 0);
    if (ap.hasBase) {
      if (ap.gen3) { const lvl = assume ? 5 : (ap.mwLevel || 0); ARMOR3.forEach((k, i) => { if (ap.low.includes(k)) st[i] += lvl; }); }
      else { const on = assume || Object.values(ap.mw).some(Boolean); if (on) for (let i = 0; i < 6; i++) st[i] += 2; }
    }
    const lay = modLayout(it.hash, defs, tuneTier(it));
    const art = lay.some(([, c]) => c === 'a') ? 1 : 0;
    // Tier 5 tuning: a legendary follows its Tuned stat; an exotic can tune any pair at any tier
    const tuneSock = ap.gen3 && lay.some(([, c]) => c === 't') && (exotic || Number(it.tier) >= 5);
    const tunedK = ARMOR3.find(k => norm(k) === norm(it.tuning || '') || norm(k) === norm(String(it.tuning || '').replace(/s$/i, '')));
    const tune = !tuneSock ? null : exotic || tuneAny(it) ? { flex: true } : tunedK ? { fixed: ARMOR3.indexOf(tunedK) } : { bal: true };
    const low = lowest3(ap.base).map(k => ARMOR3.indexOf(k));
    return { id: String(it.id), hash: String(it.hash || ''), name: it.name, slot, exotic, gen3: ap.gen3, st, art, tune, low, roll: spiritsOf(it), set: it.set || '', cls: norm(it.equippable || ''), tier: Number(it.tier) || 0 };
  }
  // tuning choices of one piece that could help: [vector, mod name] (no change is always allowed)
  function optTunes(p, need) {
    if (!p.tune) return [];
    const out = [];
    if (p.low.some(i => need[i])) { const v = [0, 0, 0, 0, 0, 0]; for (const i of p.low) v[i] = 1; out.push([v, 'Balanced Tuning']); }
    if (p.tune.bal) return out;
    const ups = p.tune.flex ? [0, 1, 2, 3, 4, 5] : [p.tune.fixed];
    for (const u of ups) { if (!need[u]) continue; for (let d = 0; d < 6; d++) if (d !== u) { const v = [0, 0, 0, 0, 0, 0]; v[u] = OPT_TUNE; v[d] = -OPT_TUNE; out.push([v, `+${ARMOR3[u]} / -${ARMOR3[d]}`]); } }
    return out;
  }
  // run the search. items: vault armor; cfg: {cls, target[6], exotic ('' at most one | 'none' | 'any' | hash),
  // lock {slot: id}, exclude [ids], sets [{n, c}], bonus[6], maxMods, maxMajor, tuning, assumeLegendaryMw,
  // assumeExoticMw, limit}. A generator: yields progress {done, total} now and then; returns
  // {results, max[6], checked, total, truncated, pieces: Map(id → piece)}.
  function* armorSearch(items, defs, cfg = {}) {
    const target = ARMOR3.map((_, i) => Math.max(0, Math.min(OPT_CAP, Number(cfg.target?.[i]) || 0)));
    const bonus = ARMOR3.map((_, i) => Number(cfg.bonus?.[i]) || 0);
    const lim = { mods: Math.max(0, Math.min(5, cfg.maxMods ?? 5)), major: Math.max(0, Math.min(5, cfg.maxMajor ?? 5)) };
    const exclude = new Set(cfg.exclude || []); const lock = cfg.lock || {}; const limit = cfg.limit || 30000;
    const ex = cfg.exotic || '';
    const pieces = new Map(); const by = Object.fromEntries(A_SLOTS.map(s => [s, []]));
    for (const it of items || []) {
      if (it?.kind !== 'armor' || exclude.has(String(it.id))) continue;
      const p = optPiece(it, defs, cfg); if (!p || (cfg.cls && p.cls && p.cls !== norm(cfg.cls))) continue;
      if (lock[p.slot] && lock[p.slot] !== p.id) continue;
      if (p.exotic && (ex === 'none' || (ex && ex !== 'any' && p.hash !== String(ex)))) continue;
      if (!cfg.tuning) p.tune = null;
      pieces.set(p.id, p); by[p.slot].push(p);
    }
    // a chosen exotic must be in its slot: other slots then take legendaries only (dropped below)
    const exSlot = ex && ex !== 'any' && ex !== 'none' ? A_SLOTS.find(s => by[s].some(p => p.exotic)) : null;
    if (exSlot) for (const s of A_SLOTS) by[s] = s === exSlot ? by[s].filter(p => p.exotic) : by[s].filter(p => !p.exotic);
    // dedupe + prune: within pieces that are the same apart from stats (exotic, set, artifice, tuning), drop any piece
    // another one matches or beats on every stat (D2AP's per-slot pruning)
    // q covers p: same exotic (or both legendary), same set where sets are asked for, at least p's artifice, a tuning
    // at least as useful (none < balanced < one fixed stat < any stat), and every stat at least as high
    const setNames = new Set((cfg.sets || []).map(x => x.n));
    // Stats without a target only matter as a whole (they can give 5 points to a tuning, and add to the total), so
    // they're compared as one sum; a fixed tuning into a stat with no target works like Balanced. Armor 3.0 rolls are
    // spreads of 30/25/20/5, so comparing every stat would keep almost every piece (~300M combinations for 300 pieces).
    const tv = [0, 1, 2, 3, 4, 5].filter(i => target[i] > 0);
    const rest = p => p.st.reduce((n, v, i) => n + (target[i] > 0 ? 0 : v), 0);
    const tl = p => !p.tune ? 0 : p.tune.flex ? 3 : p.tune.fixed != null && target[p.tune.fixed] > 0 ? 2 : 1;
    const tuneCovers = (q, p) => tl(q) >= tl(p) && (tl(p) !== 2 || tl(q) === 3 || q.tune.fixed === p.tune.fixed);
    const covers = (q, p) => (q.exotic ? q.hash + q.roll : 'L') === (p.exotic ? p.hash + p.roll : 'L') && (!setNames.size || (setNames.has(q.set) ? q.set : '') === (setNames.has(p.set) ? p.set : ''))
      && q.art >= p.art && tuneCovers(q, p) && tv.every(k => q.st[k] >= p.st[k]) && rest(q) >= rest(p);
    for (const s of A_SLOTS) {
      const l = by[s];
      by[s] = l.filter((p, i) => !l.some((q, j) => j !== i && covers(q, p) && !(covers(p, q) && j > i)));
    }
    const lists = A_SLOTS.map(s => by[s]);
    if (lists.some(l => !l.length)) return { results: [], max: target.map(() => 0), exact: tv, checked: 0, total: 0, truncated: false, pieces, empty: A_SLOTS.filter(s => !by[s].length) };
    // best case left per slot onwards (stats, artifice, tuning) for pruning partial combinations
    const remMax = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0]); const remArt = [0, 0, 0, 0, 0, 0], remTune = [0, 0, 0, 0, 0, 0];
    for (let k = 4; k >= 0; k--) for (let i = 0; i < 6; i++) {
      remMax[k][i] = remMax[k + 1][i] + Math.max(...lists[k].map(p => p.st[i]));
      if (i === 0) { remArt[k] = remArt[k + 1] + (lists[k].some(p => p.art) ? 1 : 0); remTune[k] = remTune[k + 1] + (lists[k].some(p => p.tune && !p.tune.bal) ? OPT_TUNE : lists[k].some(p => p.tune) ? 1 : 0); }
    }
    const modMax = Math.min(lim.mods, lim.major) * OPT_MAJOR + Math.max(0, lim.mods - lim.major) * OPT_MINOR;
    const total = lists.reduce((n, l) => n * l.length, 1);
    const results = []; const max = target.map(() => 0); let checked = 0, truncated = false;
    const rank = r => r.nMods * 1e6 + r.cost * 1e4 - r.total; let worst = Infinity;
    const trim = () => { results.sort((x, y) => rank(x) - rank(y)); results.length = Math.min(results.length, limit); truncated = true; worst = rank(results[results.length - 1]); };
    const pick = [null, null, null, null, null]; const acc = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < 6; i++) acc[0][i] = bonus[i];
    const setsOk = () => { if (!cfg.sets?.length) return true; const n = {}; for (const p of pick) if (p.set) n[p.set] = (n[p.set] || 0) + 1; return cfg.sets.every(x => (n[x.n] || 0) >= x.c); };
    // best stat mods + tunings for the picked five: {score, mods, tunes, stats} or null
    // quick: only whether the targets can be reached (a solution without tuning is enough)
    const L = { art: 0, mods: lim.mods, major: lim.major }; const dist = [0, 0, 0, 0, 0, 0];
    const evalCombo = (st, tgt, quick) => {
      let art = 0, tun = false; for (const p of pick) { art += p.art; if (p.tune) tun = true; } L.art = art;
      let any = false; for (let i = 0; i < 6; i++) { dist[i] = tgt[i] > st[i] ? tgt[i] - st[i] : 0; if (dist[i]) any = true; }
      let best = null; const base = optSolve(dist, L);
      if (base) best = { score: base.score, sol: base, net: [0, 0, 0, 0, 0, 0], tunes: [] };
      if (!any || !tun || (base && (quick || !base.score))) return best;
      // tunings, one piece at a time: each moves 5 points from the stat with the most room above its target into the
      // stat that is furthest short (Balanced: +1 to the piece's 3 lowest). Kept only while they save mods.
      const cur = st.slice(); const net = [0, 0, 0, 0, 0, 0]; const tunes = []; const short = [0, 0, 0, 0, 0, 0];
      // fixed tunings first, flexible (exotic) ones last so they cover whatever is still short
      for (let pass = 0; pass < 2; pass++) for (let k = 0; k < 5; k++) {
        const p = pick[k]; if (!p.tune || (pass === 0) === !!p.tune.flex) continue;
        for (let i = 0; i < 6; i++) short[i] = tgt[i] - cur[i];
        let up = -1;
        if (p.tune.fixed != null) up = short[p.tune.fixed] > 0 ? p.tune.fixed : -1;
        else if (p.tune.flex) { for (let i = 0; i < 6; i++) if (short[i] > 0 && (up < 0 || short[i] > short[up])) up = i; }
        let v = null, name = '';
        if (up >= 0) {
          let dn = -1; for (let i = 0; i < 6; i++) if (i !== up && -short[i] >= OPT_TUNE && (dn < 0 || -short[i] > -short[dn])) dn = i;
          if (dn >= 0) { v = [0, 0, 0, 0, 0, 0]; v[up] = OPT_TUNE; v[dn] = -OPT_TUNE; name = `+${ARMOR3[up]} / -${ARMOR3[dn]}`; }
        }
        if (!v && (short[p.low[0]] > 0 || short[p.low[1]] > 0 || short[p.low[2]] > 0)) { v = [0, 0, 0, 0, 0, 0]; for (const i of p.low) v[i] = 1; name = 'Balanced Tuning'; }
        if (!v) continue;
        for (let i = 0; i < 6; i++) { cur[i] += v[i]; net[i] += v[i]; dist[i] = tgt[i] > cur[i] ? tgt[i] - cur[i] : 0; }
        tunes.push([k, name, v]);
        const sol = optSolve(dist, L, best ? best.score : Infinity);
        if (sol) { best = { score: sol.score, sol, net: net.slice(), tunes: tunes.slice() }; if (!sol.score) break; }
      }
      // then leave out every tuning that doesn't save a mod (the stats it moves stay where the armor has them)
      if (best?.tunes.length) for (let j = best.tunes.length - 1; j >= 0; j--) {
        const v = best.tunes[j][2]; const n2 = best.net.map((x, i) => x - v[i]);
        const sol = optSolve(st.map((x, i) => Math.max(0, tgt[i] - x - n2[i])), L, best.score + 1);
        if (sol) best = { score: sol.score, sol, net: n2, tunes: best.tunes.filter((_, i) => i !== j) };
      }
      if (best) best.tunes = best.tunes.map(([k, n]) => [k, n]);
      return best;
    };
    // highest value stat i can reach with the others' targets kept (D2AP's reachable tiers)
    const reach = (st, i, extra) => {
      let lo = Math.max(max[i], target[i]), hi = Math.min(OPT_CAP, st[i] + extra);
      if (hi <= lo) return;
      const tg = target.slice(); tg[i] = lo + 1;
      if (!evalCombo(st, tg, true)) return;
      lo += 1;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); tg[i] = mid; if (evalCombo(st, tg, true)) lo = mid; else hi = mid - 1; }
      max[i] = Math.max(max[i], lo);
    };
    let since = 0;
    function* walk(k, exo) {
      for (const p of lists[k]) {
        if (p.exotic && exo) continue;
        const nexo = exo + (p.exotic ? 1 : 0);
        if (k === 4 && ex === 'any' && !nexo) continue;
        pick[k] = p; const a = acc[k], b = acc[k + 1];
        for (let i = 0; i < 6; i++) b[i] = a[i] + p.st[i];
        if (k < 4) {
          // prune: even the best of the remaining slots plus every mod and tuning can't reach the targets
          let short = 0; for (let i = 0; i < 6; i++) short += Math.max(0, target[i] - b[i] - remMax[k + 1][i]);
          const extra = modMax + OPT_ART * (pick.slice(0, k + 1).reduce((n, q) => n + q.art, 0) + remArt[k + 1]) + OPT_TUNE * 5;
          if (short > extra) { const skip = lists.slice(k + 1).reduce((n, l) => n * l.length, 1); checked += skip; since += skip; continue; }
          yield* walk(k + 1, nexo);
          continue;
        }
        checked++; since++;
        if (since >= 3000) { since = 0; yield { done: checked, total, sizes: lists.map(l => l.length) }; }
        if (!setsOk()) continue;
        const st = b.slice();
        let extra = modMax, free = 0; for (const q of pick) { const t = q.tune ? (q.tune.bal ? 3 : OPT_TUNE) : 0; extra += q.art * OPT_ART + t; free += q.art * OPT_ART + t; }
        // once the kept results all need no mods, a combination that can't do without mods only matters for the
        // reachable maximums
        if (worst < 0) { let need = 0; for (let i = 0; i < 6; i++) need += target[i] > st[i] ? target[i] - st[i] : 0;
          if (need > free) { for (const i of tv) if (st[i] + extra > max[i]) reach(st, i, extra); truncated = true; continue; } }
        const r = evalCombo(st, target); if (!r) continue;
        for (const i of tv) if (st[i] + extra > max[i]) reach(st, i, extra);
        const mods = r.sol.pick.map(e => [e[0], e[1], e[2]]);
        const fin = st.map((v, i) => Math.max(0, v + r.net[i] + r.sol.pick[i][3]));
        const nMods = mods.reduce((n, m) => n + m[1] + m[2], 0), cost = mods.reduce((n, m) => n + m[1] * OPT_COST.minor + m[2] * OPT_COST.major, 0);
        const rec = { ids: pick.map(q => q.id), stats: fin, base: st, mods, tunes: r.tunes.map(([s, n]) => [A_SLOTS[s], n]), nMods, cost, art: mods.reduce((n, m) => n + m[0], 0),
          total: fin.reduce((x, y) => x + Math.min(OPT_CAP, y), 0), waste: fin.reduce((x, y) => x + Math.max(0, y - OPT_CAP), 0), exotic: pick.find(q => q.exotic)?.id || '' };
        // keep the best `limit` (fewest mods, then the highest total): trim back to the limit whenever twice as many pile up
        if (results.length >= limit && rank(rec) >= worst) { truncated = true; continue; }
        results.push(rec);
        if (results.length >= limit * 2) trim();
      }
    }
    yield* walk(0, 0);
    if (results.length > limit) trim();
    return { results, max, exact: tv, checked, total, truncated, pieces, sizes: lists.map(l => l.length) };
  }
  // run armorSearch to the end in one go (tests, small vaults)
  function armorOptimize(items, defs, cfg) { const g = armorSearch(items, defs, cfg); let r; do r = g.next(); while (!r.done); return r.value; }
  // where a result's mods go: per slot {g: stat mod, a: artifice mod, t: tuning mod}. Each piece's general socket
  // takes one stat mod (majors first), artifice sockets one +3 each, tunings stay on the piece that has them.
  function optMods(res, pieces) {
    const out = Object.fromEntries(A_SLOTS.map(s => [s, {}]));
    const majors = [], minors = [], arts = [];
    res.mods.forEach(([a, mi, ma], i) => { for (let n = 0; n < ma; n++) majors.push(`${ARMOR3[i]} Mod`); for (let n = 0; n < mi; n++) minors.push(`Minor ${ARMOR3[i]} Mod`); for (let n = 0; n < a; n++) arts.push(`${ARMOR3[i]} Forged`); });
    const gen = [...majors, ...minors];
    A_SLOTS.forEach((s, k) => { if (gen[k]) out[s].g = gen[k]; });
    for (const s of A_SLOTS) { const p = pieces.get(res.ids[A_SLOTS.indexOf(s)]); if (p?.art && arts.length) out[s].a = arts.shift(); }
    for (const [s, n] of res.tunes) out[s].t = n;
    return out;
  }

  // ---------- Finish this build: fill every empty slot from the vault ----------
  // Whatever the build already holds stays. The rest is searched as a whole, not slot by slot: a small beam of drafts
  // goes through exotic armor, Super, weapons, aspects, abilities and fragments, each draft graded by fillGrade, then a
  // polish pass retries every slot it filled with everything owned (every copy of a weapon), so neither the shortlist nor an
  // early pick can trap the result. Legendary armor follows the purpose's stat plan (ph.statPlan; a premade's own plan,
  // `want`, goes first) and set bonuses; then artifact perks and mods, inside the game's limits. With all of that in place the
  // earlier picks are tried again: a swap stays when the whole build, finished anew around it, comes out better.
  // Items tagged junk or infuse cost points (FILL.tagged), so one is only picked when it is clearly better.
  const FILL = { beam: 6, jobMore: { damage: 1.5 }, jobNeed: 20, jobLight: 8, jobExtra: 2, note: 6, fight: { boss: 14, '': 10 }, exo: 12, link: 0.6, mod: 0.5, tagged: { weapon: 6, exotic: 6, armor: 2 }, plan: 18, rounds: 3, tries: 14, close: 35, want: 80 };
  const isTagged = it => it?.tag === 'junk' || it?.tag === 'infuse';
  const tagCost = it => isTagged(it) ? FILL.tagged[isExo(it) ? 'exotic' : it.kind] || 0 : 0;
  const isExo = it => /exotic/i.test(it?.rarity || '');
  // a build holds one exotic weapon, and going without one is a gap: an exotic earns FILL.exo points, by how well it does this
  // purpose's job (its Aegis mark for add clear or bosses; General takes the better of the two), not by its overall tier
  const EXO_MARK = { '✔': 1, '▲': 0.75, '!': 0.4, '✖': 0.1 };
  const exoFills = (p, P, ix, defs, role) => { if (p.g !== 'weapon' || !isExo(p.it)) return 0; const x = exoRow(p.it, P, ix, defs?.ae), use = ix.ph.use?.[role];
    return FILL.exo * (x ? Math.max(...(use ? [use] : ['roam', 'dps']).map(k => EXO_MARK[x[k]] ?? 0.1)) : 0.3); };
  // `fits` on an exotic (ph.exotics.pieces) names the Supers that make up for it at a purpose, e.g. Winter's Guile with Song
  // of Flame for Boss damage; while the Super is still open it isn't held against the exotic. sup = normalized Super name.
  const exoticCost = (n, ix, role, sup) => { const F = ix?.ph?.exotics?.fill, fits = ix?.ph?.exotics?.pieces?.[norm(n)]?.fits?.[role]; if (fits && (!sup || fits.includes(sup))) return 0; return F ? exoticLabels(n, ix).reduce((t, x) => t + (F[x.k]?.[role] || 0), 0) : 0; };
  const fillClone = b => ({ ...b, sub: { ...b.sub, aspects: [...(b.sub?.aspects || [])], fragments: [...(b.sub?.fragments || [])] }, w: { ...b.w }, a: { ...b.a }, mods: Object.fromEntries(A_SLOTS.map(s => [s, [...(b.mods?.[s] || [])]])), art: [...(b.art || [])] });
  // one number for a whole build: piece strength and purpose, jobs covered, boss damage, links, minus clashes
  function fillGrade(b, defs, byId, ix, like) {
    const P = buildPieces(b, defs, byId, true), ph = ix?.ph, role = roleOf(b.role, ix), size = b.size || ''; if (!ph) return { v: 0 };
    const ev = ixEval(P, ix, defs, b.el); let v = 0;
    const byI = new Map(); for (const f of ev.fx) if (f.key) { if (!byI.has(f.i)) byI.set(f.i, []); byI.get(f.i).push(f); }
    P.forEach((p, i) => { p.fxOk = (byI.get(i) || []).filter(f => f.ok && PROVIDE.has(f.e.do)).map(f => f.e); });
    P.forEach((p, i) => {
      const w = pieceWorth(p, P.filter(q => q !== p), ix, defs, role, 0, size); idleRule(w, p, i, byI.get(i) || [], ev, P.length - 1, ix, b.el);
      if (w.off) return;
      v += Math.max(0, w.base + w.role) * (p.g === 'mod' ? FILL.mod : 1);
      if (p.g === 'weapon' && p.it) v += (buildRating(p.it) || 0) / 25 + (like?.[p.slot] ? weaponLike(like[p.slot], p.it).v * 2 : 0); // the better roll, up to 4 points
    });
    // exotics Ghost itself warns about (fades in hard content, only worn for a moment) need a real reason to be picked
    const sup = norm(P.find(p => p.slot === 'super')?.n || '');
    for (const p of P) if (p.it && isExo(p.it)) v += exoFills(p, P, ix, defs, role) - exoticCost(p.n, ix, role, sup);
    // pieces that serve what the build is built around (ix.focus, from what the user chose)
    if (ix.focus) P.forEach((p, i) => { if (p.g !== 'mod') v += focusFit(ix.focus, byI.get(i) || []); });
    for (const p of P) if (p.it) v -= tagCost(p.it);
    for (const k of ev.keys) v += (k.el ? 2 : 1) * FILL.link * Math.min(3, k.u.length);
    const jb = buildJobs(P, ev, ix, defs, role);
    for (const j of jb?.jobs || []) v += j.need ? (j.state === 'have' ? FILL.jobNeed : j.state === 'light' ? FILL.jobLight : 0) * (FILL.jobMore[j.id] || 1) : j.state === 'have' ? FILL.jobExtra : 0;
    v -= (jb?.notes.length || 0) * FILL.note;
    const fg = buildFights(P, ix, defs, size);
    if (fg) { const all = [...fg.cells.c, ...fg.cells.f, ...fg.cells.m]; v += all.reduce((n, x) => n + x.v, 0) / all.length * (FILL.fight[role] ?? 2); }
    // Generate a build (src/describe.js) adds what the description asked for
    if (ix.extra) v += ix.extra({ P, byI, fights: fg });
    for (const p of P) if (p.st) for (const [k, n] of Object.entries(p.st)) v += n * 0.05 * (ph.statPlan?.[role]?.[k]?.[1] || 0);
    return { v, pieces: P, ev, jobs: jb, fights: fg };
  }
  // the slots a build still has open: ['sub:super', 'w:power', 'a:head', 'art', 'mods', …]
  function fillOpen(b, defs) {
    const out = []; const sc = subOf(b, defs);
    if (sc) { for (const k of SUB_SINGLE) if (!b.sub?.[k] && subList(sc, k).length) out.push('sub:' + k);
      if ((b.sub?.aspects || []).length < Math.min(2, subList(sc, 'aspects').length)) out.push('sub:aspects');
      if ((b.sub?.aspects || []).length < 2 || (b.sub?.fragments || []).length < fragSlots(b, defs)) out.push('sub:fragments'); }
    for (const s of W_SLOTS) if (!b.w?.[s]) out.push('w:' + s);
    for (const s of A_SLOTS) if (!b.a?.[s]) out.push('a:' + s);
    if (A_SLOTS.some(s => modLayout(b.a?.[s]?.hash, defs).some(([, c], i) => (c === 'g' || c === 's') && !b.mods?.[s]?.[i]))) out.push('mods');
    if ((defs?.artp || []).length && (b.art || []).length < ART_MAX) out.push('art');
    return out;
  }
  // generator: yields { done, total } while it works, returns { b: the finished draft, empty: [slots nothing fits], stats }
  // like: {weapon slot: [type, element, frame, ammo, exotic]} = what a premade had there; when something close is owned
  // (premadeNear's rule), only close weapons are tried
  // ms: how long it may run in all; past it the look back stops and the best build so far is returned (slow phones)
  function* fillSearch(b0, items, defs, ix, like, want, ms = Infinity) {
    const until = ms === Infinity ? ms : Date.now() + ms, late = () => until !== Infinity && Date.now() > until;
    const ph = ix?.ph, role = roleOf(b0.role, ix), byId = new Map(items.map(it => [it.id, it])); const base = normBuild(fillClone(b0), defs); const sc = subOf(base, defs);
    if (ph) ix = { ...ix, focus: buildFocus(buildPieces(base, defs, byId, true), ix, defs, base.el) };
    const ref = it => ({ id: it.id, hash: it.hash, name: it.name });
    const usable = items;
    const plan = ph?.statPlan?.[role] || ph?.statPlan?.[''] || {}; const tgt = want ? ARMOR3.map((k, i) => [want.want.find(x => x.k === k)?.t || 0, want.w[i]]) : ARMOR3.map(k => plan[k] || [100, 0.5]);
    // the further a stat is below its target the more a point is worth; points past it count a little, never past 200
    const statVal = want ? want.val : st => { let n = 0; for (let i = 0; i < 6; i++) { const [t, w] = tgt[i], x = Math.max(0, Math.min(OPT_CAP, st[i])); const m = 1 - Math.min(x, t) / t; n += w * t * (1 - m * m) + 0.12 * Math.max(0, x - t); } return n; };
    const statPt = FILL.plan / Math.max(1, statVal(tgt.map(x => x[0]))); // what a stat plan point is worth in fillGrade points
    let steps = 0; const total = 9; const tick = () => ({ done: ++steps, total });
    // the artifact is fitted to the build, never the build to the artifact: perks this search added give no credit to the pieces
    // they work with (else a weapon and the perks picked for it hold each other up). Perks the user chose do count.
    // the Wanted list comes first: each pin a draft holds is worth more than any job. Half of a fragment pin's worth is
    // the slot for it, so aspects that open enough slots win before the fragments are picked
    const pins = wantLeft(base, defs, byId, ix), pinT = f => pins.filter(f), pinFr = pinT(id => pinOf(id, base.cls, base.el, defs, ix).sec === 'fragments'), pinGo = pinT(id => /^(sub|xa|xw|wp):/.test(id) && !pinFr.includes(id));
    const wantPts = b => { if (!pins.length) return 0; const fr = pinFr.filter(id => pinHas(b, id, defs, byId)).length;
      return FILL.want * (pinGo.filter(id => pinHas(b, id, defs, byId)).length + fr / 2 + Math.min(pinFr.length, Math.max(fr, fragSlots(b, defs) - base.sub.fragments.length)) / 2); };
    const held = b => pins.filter(id => pinHas(b, id, defs, byId)).length;
    const grade = b => fillGrade({ ...b, art: base.art }, defs, byId, ix, like).v + wantPts(b);
    // ---- candidates
    // every owned weapon, ranked by what it adds to the build as it stands: [{ it, v }], best first
    const near = (s, it) => pinGo.some(id => pinItem(id, it)) || weaponLike(like[s], it).v >= 9 && (like[s][4] || !isExo(it));
    const wAll = {}, wPool = {};
    for (const s of W_SLOTS) { wAll[s] = []; wPool[s] = []; if (base.w[s]) continue;
      let l = usable.filter(it => it.kind === 'weapon' && weaponSlot(it) === s); if (like?.[s] && l.some(it => near(s, it))) l = l.filter(it => near(s, it));
      for (const [i, it] of l.entries()) { wAll[s].push({ it, v: grade({ ...base, w: { ...base.w, [s]: ref(it) } }) }); if (i % 12 === 11) yield { done: steps, total }; }
      wAll[s].sort((x, y) => y.v - x.v);
      // the first drafts use the best copy of the 16 best weapons and the best of each type; the polish pass tries them all
      const seen = new Set(), ty = new Set(), one = wAll[s].filter(x => !seen.has(x.it.hash) && seen.add(x.it.hash));
      wPool[s] = one.filter((x, i) => { const k = x.it.type + isExo(x.it), first = !ty.has(k); ty.add(k); return i < 16 || first; }).map(x => x.it); }
    const mine = usable.filter(it => it.kind === 'armor' && (norm(it.equippable || '') === base.cls || !it.equippable || /^any$/i.test(it.equippable)));
    const opt = new Map(mine.map(it => [it.id, optPiece(it, defs)]).filter(x => x[1]));
    const pieceVal = it => { const o = opt.get(it.id); return o ? o.st.reduce((n, v, i) => n + v * tgt[i][1], 0) : -1; };
    const locA = A_SLOTS.map(s => byId.get(base.a[s]?.id)).filter(Boolean), exoLocked = locA.some(isExo);
    // the best copy of every exotic armor piece owned; exotic class items differ by their perks, so each kind of roll counts
    const xPool = exoLocked ? [] : (() => { const best = new Map(), val = it => pieceVal(it) - tagCost(it) * 10;
      for (const it of mine) if (isExo(it) && !base.a[armorSlot(it)]) { const k = it.hash + (armorSlot(it) === 'class' ? '|' + (it.perks || []).map(p => p.n).join() : ''), o = best.get(k); if (!o || val(it) > val(o)) best.set(k, it); }
      return [...best.values()]; })();
    // ---- moves: every way to fill one slot of a draft
    const setSub = (k, h) => b => { const c = fillClone(b); c.sub[k] = h; return c; };
    const setW = (s, it) => b => { if (isExo(it) && W_SLOTS.some(o => o !== s && isExo(byId.get(b.w[o]?.id)))) return null; const c = fillClone(b); c.w[s] = ref(it); return c; };
    // later passes may move the exotic weapon to another slot: the best legendary takes the place it leaves
    const swapW = (s, it) => b => { const o = isExo(it) && W_SLOTS.find(o => o !== s && isExo(byId.get(b.w[o]?.id))); if (!o) return setW(s, it)(b); const l = !base.w[o] && wPool[o].find(x => !isExo(x)); if (!l) return null;
      const c = fillClone(b); c.w[o] = ref(l); c.w[s] = ref(it); return c; };
    const setX = it => b => { const c = fillClone(b); for (const s of A_SLOTS) if (!base.a[s]) delete c.a[s]; c.a[armorSlot(it)] = ref(it); return c; };
    const aspL = subList(sc, 'aspects').map(a => a.h), keepA = base.sub.aspects;
    const aspSets = keepA.length >= 2 ? [] : keepA.length ? aspL.filter(h => !keepA.includes(h)).map(h => [...keepA, h]) : aspL.flatMap((h, i) => aspL.slice(i + 1).map(g => [h, g]));
    const setAsp = l => b => { const c = fillClone(b); c.sub.aspects = l; c.sub.fragments = c.sub.fragments.slice(0, Math.max(keepF.length, fragSlots(c, defs))); return c; };
    const keepF = base.sub.fragments, frL = subList(sc, 'fragments').map(a => a.h);
    const stages = [];
    if (xPool.length) stages.push(['x', xPool.map(setX)]);
    for (const k of ['super']) if (sc && !base.sub[k]) stages.push([k, subList(sc, k).map(a => setSub(k, a.h))]);
    if (sc && aspSets.length) stages.push(['aspects', aspSets.map(setAsp)]);
    for (const s of ['power', 'energy', 'kinetic']) if (!base.w[s] && wPool[s].length) stages.push(['w' + s, wPool[s].map(it => setW(s, it))]);
    for (const k of ['classAbility', 'grenade', 'melee', 'movement']) if (sc && !base.sub[k]) stages.push([k, subList(sc, k).map(a => setSub(k, a.h))]);
    const retry = stages.map(([k, l]) => [k, k[0] === 'w' && W_SLOTS.includes(k.slice(1)) ? wAll[k.slice(1)].map(x => swapW(k.slice(1), x.it)) : l]);
    const sig = b => JSON.stringify([b.sub, W_SLOTS.map(s => b.w[s]?.id), A_SLOTS.map(s => b.a[s]?.id)]);
    let beam = [{ b: base, v: grade(base) }];
    const spread = Math.ceil(stages.length / 4) || 1;
    for (let n = 0; n < stages.length; n++) {
      const next = []; let c = 0;
      for (const d of beam) for (const mv of stages[n][1]) { const x = mv(d.b); if (x) next.push({ b: x, v: grade(x) }); if (++c % 12 === 0) yield { done: steps, total }; }
      if (!next.length) continue; next.sort((x, y) => y.v - x.v);
      // keep different exotics alive for as long as weapons are still open: at most two drafts per exotic + Super
      const seen = {}; beam = next.filter(d => { const k = A_SLOTS.map(s => d.b.a[s]?.hash).join() + d.b.sub.super; return (seen[k] = (seen[k] || 0) + 1) <= (n < stages.length - 4 ? 2 : FILL.beam); }).slice(0, FILL.beam);
      if ((n + 1) % spread === 0 && steps < 4) yield tick();
    }
    steps = 4;
    // ---- fragments: one at a time, the best next one
    function* frags(d) {
      let cur = d;
      while (sc && cur.b.sub.fragments.length < fragSlots(cur.b, defs)) {
        let best = null; for (const h of frL) { if (cur.b.sub.fragments.includes(h)) continue; const c = fillClone(cur.b); c.sub.fragments.push(h); const v = grade(c); if (!best || v > best.v) best = { b: c, v }; }
        yield { done: steps, total }; if (!best) break; cur = best;
      }
      return cur;
    }
    const fin = []; for (const d of beam.slice(0, 3)) fin.push(yield* frags(d)); yield tick();
    let cur = fin.sort((x, y) => y.v - x.v)[0];
    // ---- polish: retry every slot this search filled until nothing improves
    for (let pass = 0; pass < 2; pass++) { const was = cur.v;
      for (const [, mvs] of retry) for (const mv of mvs) { let x = mv(cur.b); if (!x) continue; let v = grade(x); yield { done: steps, total };
        if (sc && x.sub.fragments.length < fragSlots(x, defs)) { if (v < cur.v - 25) continue; const f = yield* frags({ b: x, v }); x = f.b; v = f.v; }
        if (v > cur.v + 0.01) cur = { b: x, v }; }
      for (let i = keepF.length; i < cur.b.sub.fragments.length; i++) for (const h of frL) { if (cur.b.sub.fragments.includes(h)) continue; const c = fillClone(cur.b); c.sub.fragments[i] = h; const v = grade(c); if (v > cur.v + 0.01) cur = { b: c, v }; }
      yield { done: steps, total }; if (cur.v <= was + 0.01) break; }
    yield tick();
    // ---- legendary armor: the best stats for the plan, plus set bonuses this build can use
    function* finish(d) {
    const b = fillClone(d); const openA = A_SLOTS.filter(s => !b.a[s]); const pcs = () => buildPieces(b, defs, byId, true);
    if (openA.length) {
      const P = pcs(), ev0 = ixEval(P, ix, defs, b.el); const bonus = new Map(); const setOf = it => defs?.as?.[it.hash];
      const setVal = (si, n) => { const k = si + ':' + n; if (!bonus.has(k)) bonus.set(k, (defs.sets?.[si]?.p || []).filter(p => n >= p.c).reduce((t, p) => t + 2 * fitScore({ g: 'armor', slot: 'set', n: p.n, label: '', parts: [] }, P, ix, defs, role, 0, '', ev0).score, 0)); return bonus.get(k); };
      const st0 = [0, 0, 0, 0, 0, 0], n0 = {};
      for (const s of A_SLOTS) { const it = byId.get(b.a[s]?.id), o = it && (opt.get(it.id) || optPiece(it, defs)); if (o) o.st.forEach((v, i) => { st0[i] += v; }); if (it && setOf(it) != null) n0[setOf(it)] = (n0[setOf(it)] || 0) + 1; }
      for (const h of b.sub.fragments) for (const [k, v] of Object.entries(findSub(sc, 'fragments', h)?.st || {})) { const i = ARMOR3.indexOf(k); if (i >= 0) st0[i] += v; }
      const wSet = {}; for (const id of pinT(id => id.startsWith('set:'))) for (const [si, x] of Object.entries(defs?.sets || {})) for (const p of x.p) if ('set:' + norm(p.n) === id) (wSet[si] ||= []).push(p.c);
      const val = d => { let n = statVal(d.st); for (const si in d.n) { n += setVal(si, d.n[si]); for (const c of wSet[si] || []) n += FILL.want / statPt * Math.min(d.n[si], c) / c; } return n - (d.tag || 0); };
      let ds = [{ st: st0, n: n0, ids: [] }];
      for (const s of openA) {
        const l = mine.filter(it => !isExo(it) && armorSlot(it) === s && opt.has(it.id)).map(it => [it, pieceVal(it) - tagCost(it) / statPt]).sort((x, y) => y[1] - x[1]); const per = {};
        const pool = l.filter(([it], i) => { const k = setOf(it) ?? '-'; per[k] = (per[k] || 0) + 1; return i < 30 || per[k] <= 2; }).map(x => x[0]);
        yield { done: steps, total }; if (!pool.length) { ds = ds.map(d => ({ ...d, ids: [...d.ids, null] })); continue; }
        ds = ds.flatMap(d => pool.map(it => { const x = { st: d.st.map((v, i) => v + opt.get(it.id).st[i]), n: { ...d.n }, ids: [...d.ids, it], tag: (d.tag || 0) + tagCost(it) / statPt }; const k = setOf(it); if (k != null) x.n[k] = (x.n[k] || 0) + 1; x.v = val(x); return x; })).sort((x, y) => y.v - x.v).slice(0, 120);
      }
      openA.forEach((s, i) => { if (ds[0].ids[i]) b.a[s] = ref(ds[0].ids[i]); });
    }
    yield { done: steps, total };
    // ---- artifact: the best perks for the free slots (of the chosen artifact, or the one that helps most)
    if (b.art.length < ART_MAX && defs?.artp?.length) {
      const P = pcs(); let best = null;
      // an artifact perk that works against a piece already here (ph.clash) is left out
      const fights = (n, ps) => (ph?.clash || []).some(c => [[c.a, c.b], [c.b, c.a]].some(([x, y]) => typeof x === 'string' && x === norm(n) && ps.some(p => isPiece(p, y))));
      for (const a of b.artA ? [artOf(b, defs)].filter(Boolean) : defs.artp) { const keep = b.art.map(h => a.p.find(p => p[0] === h)).filter(Boolean), r = artBest(a, P, ix, defs, role, b.size || ''); const l = keep.slice(); let n = 0; const pin = x => pins.includes('art:' + norm(x.p[1]));
        for (const x of r.perks.map(x => pin(x) ? { ...x, score: Math.max(0, x.score) + FILL.want } : x).filter(x => x.score > 0).sort((p, q) => q.score - p.score || p.p[2] - q.p[2])) if (!l.includes(x.p) && artFits([...l, x.p]) && (pin(x) || !fights(x.p[1], P))) { l.push(x.p); n += x.score; }
        if (n && (!best || n > best.n)) best = { a, l, n }; yield { done: steps, total }; }
      if (best) { b.artA = best.a.h; b.art = artValid(best.l.map(p => p[0]), best.a); }
    }
    yield { done: steps, total };
    // ---- mods: a stat mod for the stat that gains most, then the best slot mods that still fit the armor's energy
    const gain = (st, m) => { const x = st.slice(); for (const [k, v] of Object.entries(m)) { const i = ARMOR3.indexOf(k); if (i >= 0) x[i] += v; } return statVal(x) - statVal(st); };
    const dead = n => modLocked(n, defs) || /deprecated|no longer functions/i.test(plugOf(n, defs, 'armor')?.[2] || '');
    const live = {}; const modsOf = (s, c) => live[c === 's' ? s : c] ||= modsFor(s, defs, c).filter(m => !/^empty|^default/i.test(m[0]) && !dead(m[0]));
    // wanted mods take their sockets before Ghost's own choices, within the armor's energy
    for (const id of pinT(id => id.startsWith('mod:'))) { if (pinHas(b, id, defs, byId)) continue; const n = String(ix.m[id][0]), used = s => (b.mods[s] || []).reduce((t, m) => t + (m && m !== MOD_NONE ? modCost(m, s, defs) : 0), 0);
      const x = pinSockets(b, n, defs, byId, true).find(x => !b.mods[x.s]?.[x.i] && used(x.s) + modCost(n, x.s, defs) <= (x.it.energy ?? 10)); if (!x || dead(n)) continue;
      const l = (b.mods[x.s] || []).slice(); while (l.length <= x.i) l.push(null); l[x.i] = n; b.mods[x.s] = l; }
    for (const s of A_SLOTS) {
      const it = byId.get(b.a[s]?.id); if (!it) continue;
      const pt = armorParts(it, defs, s), lay = pt.lay, cap = it.energy ?? 10; const cur2 = lay.map((_, i) => b.mods[s]?.[i] ?? null);
      const cost = n => n && n !== MOD_NONE ? modCost(n, s, defs) : 0; let left = cap - cur2.reduce((n, m) => n + cost(m), 0);
      const now = () => ARMOR3.map(k => buildStats({ ...b, mods: { ...b.mods, [s]: cur2 } }, defs, byId).stats[k].total);
      for (const [i, [, c]] of lay.entries()) { if (cur2[i] || !'gta'.includes(c)) continue; const st = now(); if (c !== 't') for (const [k, v] of Object.entries(pt.inserted[i] ? modStatsOn(pt.inserted[i], s, pt.base, defs) : {})) st[ARMOR3.indexOf(k)] -= v;
        const l = modsOf(s, c).filter(m => m[1] <= left && (c !== 't' || tuneFits(m[0], it))).map(m => [m, gain(st, modStatsOn(m[0], s, pt.base, defs))]).filter(x => x[1] > 0).sort((x, y) => y[1] - x[1] || x[0][1] - y[0][1]);
        if (l.length) { cur2[i] = l[0][0][0]; left -= l[0][0][1]; } }
      b.mods[s] = cur2;
      for (const [i, [, c]] of lay.entries()) { if (cur2[i] || c !== 's') continue; const P = pcs(), ev0 = ixEval(P, ix, defs, b.el); const cnt = n => cur2.filter(m => m === n).length;
        const l = modsOf(s, 's').filter(m => m[1] <= left).map(m => [m, pieceWorth({ g: 'mod', slot: s, n: m[0], subEl: b.el }, P, ix, defs, role, cnt(m[0]))]).filter(x => !x[1].off && x[1].base > 0).sort((x, y) => y[1].base - x[1].base).slice(0, 8)
          .map(([m]) => [m, modScore(m[0], s, defs, P, ix, role, cnt(m[0]), ev0).score]).filter(x => x[1] > 1).sort((x, y) => y[1] - x[1] || x[0][1] - y[0][1]);
        if (l.length) { cur2[i] = l[0][0][0]; left -= l[0][0][1]; } yield { done: steps, total }; }
      // a mod already on the armor stays in a socket nothing was planned for, unless its energy is needed
      for (const [i] of lay.entries()) if (!cur2[i] && pt.inserted[i]) { const n = cost(pt.inserted[i]); if (n <= left) left -= n; else cur2[i] = MOD_NONE; }
    }
    normBuild(b, defs); yield { done: steps, total };
    const st = buildStats(b, defs, byId).stats; return { core: d, b, pins: held(b), jobs: need(b), v: grade(b) + statPt * statVal(ARMOR3.map(k => st[k].total)) };
    }
    const need = b => (fillGrade(b, defs, byId, ix, like).jobs?.jobs || []).filter(j => j.need && j.state === 'have').length;
    // a better build never covers fewer of the purpose's jobs
    const beats = (x, y) => x.pins !== y.pins ? x.pins > y.pins : x.jobs > y.jobs ? x.v > y.v - FILL.jobNeed : x.jobs === y.jobs && x.v > y.v + 0.01;
    // `lead` climbs by score alone, so it can pass through a build that covers fewer jobs; `best` is what counts in the end
    let lead = yield* finish(cur.b), best = lead;
    for (const d of fin.slice(1)) { const r = yield* finish(d.b); if (beats(r, best)) best = r; }
    yield tick();
    // ---- look back: with armor, artifact and mods in place, try the earlier picks again. The most promising swaps are
    // each finished as a build of their own; the best whole build wins
    const seen = new Set([sig(cur.b)]);
    for (let round = 0; round < FILL.rounds && !late(); round++) {
      const tries = [], g0 = grade(lead.b), c0 = grade(lead.core); let n = 0;
      const add = (k, mv) => { const c = mv(lead.core); if (!c || seen.has(sig(c))) return; const x = k === 'x' ? null : mv(lead.b);
        const v = grade(c) - c0; if (v > -FILL.close) tries.push({ k, c, v: x ? Math.max(v, grade(x) - g0) : v }); };
      for (const [k, mvs] of retry) for (const mv of mvs) { if (late()) break; add(k, mv); if (++n % 6 === 0) yield { done: steps, total }; }
      for (let i = keepF.length; i < lead.core.sub.fragments.length; i++) for (const h of frL) { if (lead.core.sub.fragments.includes(h)) continue; add('fragments', b => { const c = fillClone(b); c.sub.fragments[i] = h; return c; }); if (++n % 6 === 0) yield { done: steps, total }; }
      // a few of each kind, so one slot with many near-equal weapons doesn't use up all tries
      const per = {}; const l = tries.sort((x, y) => y.v - x.v).filter(x => (per[x.k] = (per[x.k] || 0) + 1) <= 3).slice(0, FILL.tries); const was = lead;
      for (const x of l) { if (late()) break; let c = x.c; if (sc && c.sub.fragments.length < fragSlots(c, defs)) c = (yield* frags({ b: c, v: grade(c) })).b;
        if (seen.has(sig(c))) continue; seen.add(sig(c)); const r = yield* finish(c); if (beats(r, best)) best = r; if (r.v > lead.v + 0.01) lead = r; }
      if (round < 2) yield tick(); if (lead === was) break;
    }
    const b = best.b; steps = total - 1; yield tick();
    return { b, wanted: pins.filter(id => pinHas(b, id, defs, byId)), focus: ix?.focus || null, empty: fillOpen(b, defs).filter(k => k !== 'mods' && k !== 'art'), plan: Object.fromEntries(ARMOR3.map((k, i) => [k, tgt[i][0]])) };
  }
  function fillBuild(b, items, defs, ix, like, want) { const g = fillSearch(b, items, defs, ix, like, want); let r; do r = g.next(); while (!r.done); return r.value; }

  // ---------- Subclasses index: everything that touches a subclass's keywords ----------
  // ix = window.VS_IX ({t: glossary terms, p: id -> effects, m: id -> [name, kind, classes, subclass elements]}),
  // wix = window.VS_WIX (tools/build-weapon-index.mjs). Roles: make (creates/applies/grants), pay (uses/consumes),
  // change (modifies/counts). Sources: kit, xa exotic armor, xw exotic weapons, wl legendary perks, wo origin traits,
  // wx exotic weapon perks, mod armor mods, set armor set bonuses, art artifact perks.
  const IDX_SRC = [['kit', 'Your kit'], ['xa', 'Exotic armor'], ['xw', 'Exotic weapons'], ['wl', 'Legendary perks'], ['wo', 'Origin traits'],
    ['wx', 'Exotic weapon perks'], ['mod', 'Armor mods'], ['set', 'Armor set bonuses'], ['art', 'Artifact perks']];
  const IDX_ROLE = { creates: 'make', applies: 'make', grants: 'make', uses: 'pay', consumes: 'pay', modifies: 'change', counts: 'change' };
  const IDX_EL = { solar: 'solar', arc: 'arc', void: 'void', stasis: 'stasis', strand: 'strand', prism: 'prismatic' };
  function idxSource(id, meta, wix) {
    const pre = String(id).split(':')[0];
    if (pre === 'sub') return 'kit';
    if (pre === 'xa' || pre === 'xw' || pre === 'mod' || pre === 'set' || pre === 'art') return pre;
    if (pre === 'wp') {
      const k = wix?.p?.[meta?.[0]]?.[0];
      if (k === 'o' || meta?.[1] === 'originTrait') return 'wo';
      return k === 'x' || k === 'f' || k === 'c' ? 'wx' : 'wl';   // c = exotic catalyst perk
    }
    return null;
  }
  // does this piece belong in the index of class `cls`, subclass element `el` (SV element key: solar … prism)?
  function idxFits(id, meta, cls, el) {
    const pre = String(id).split(':')[0];
    if (pre === 'sub') return !!meta && (meta[3] || []).includes(el) && (!meta[2]?.length || meta[2].includes(cls));
    if (pre === 'xa') return !!meta && (meta[2] || []).includes(cls);
    return true;
  }
  function subIndex(ix, wix, cls, el) {
    const pieces = {}, terms = {};
    for (const [id, fx] of Object.entries(ix?.p || {})) {
      const meta = ix.m?.[id]; const src = idxSource(id, meta, wix);
      if (!src || !idxFits(id, meta, cls, el) || !Array.isArray(fx)) continue;
      const roles = {};
      for (const f of fx) {
        const role = IDX_ROLE[f?.do]; const t = f?.t;
        if (!role || !t || !ix.t?.[t]) continue;
        (roles[t] ||= new Set()).add(role);
      }
      if (!Object.keys(roles).length) continue;
      pieces[id] = { id, n: meta?.[0] || id, src, kind: meta?.[1] || '', roles };
      for (const [t, rs] of Object.entries(roles)) {
        terms[t] ||= { make: [], pay: [], change: [] };
        for (const r of rs) terms[t][r].push(id);
      }
    }
    return { pieces, terms };
  }
  // keyword chip groups for the index: this element's own terms, the ability economy, abilities & states, other elements
  function idxGroups(ix, idx, el) {
    const own = IDX_EL[el], g = { own: [], eco: [], abil: [], other: [] };
    for (const [t, r] of Object.entries(idx.terms)) {
      const term = ix.t[t]; const n = new Set([...r.make, ...r.pay, ...r.change]).size;
      const e = term.el || '';
      const mine = e === own || (own === 'prismatic' && e && e !== 'kinetic');   // Prismatic uses every element's keywords
      const k = mine ? 'own' : e ? 'other' : term.kind === 'energy' || term.kind === 'resource' || t === 'orbofpower' ? 'eco' : 'abil';
      g[k].push({ t, l: term.l || t, el: e, kind: term.kind, n, make: r.make.length, pay: r.pay.length, change: r.change.length });
    }
    for (const k in g) g[k].sort((a, b) => b.n - a.n || a.l.localeCompare(b.l));
    return g;
  }
  // weapons that can roll perk `name` (wix rows), split into ones you can still get and older copies only
  function perkWeapons(wix, name) {
    const e = wix?.p?.[name]; if (!e) return { kind: '', now: [], old: [] };
    const row = i => { const w = wix.w[i]; return w ? { i, n: w[0], type: w[1], ammo: w[2], el: w[3], rar: w[4], now: w[5], old: w[6], hash: String(w[7] || '') } : null; };
    return { kind: e[0], now: e[1].map(row).filter(Boolean), old: e[2].map(row).filter(Boolean) };
  }

  // ---------- pins: a draft of pieces from Subclasses, and a build's Wanted list ----------
  // A pin is a curated record id ('sub:incineratorsnap', 'wp:incandescent'…). A draft holds pins for one class and
  // subclass; sending it to a build puts what fits into empty slots and keeps the rest in b.want until the build has it.
  const PIN_RE = /^(sub|xa|xw|wp|mod|set|art):[a-z0-9]{1,60}$/, PIN_MAX = 40;
  const pinIds = (l, ix) => [...new Set((Array.isArray(l) ? l : []).filter(id => typeof id === 'string' && PIN_RE.test(id) && (!ix?.m || Object.prototype.hasOwnProperty.call(ix.m, id))))].slice(0, PIN_MAX);
  const plainItem = n => norm(String(n || '').replace(/ \((Adept|Timelost|Harrowed|Baroque)\)$/, ''));
  const plainPerk = n => norm(String(n || '').replace(/^Enhanced\s+/i, ''));
  // what a pin is for this class and subclass: { id, n, pre, sec?, a? (the subclass plug) }; null = another class's or subclass's
  function pinOf(id, cls, el, defs, ix) {
    const meta = ix?.m?.[id]; if (!meta || !PIN_RE.test(id)) return null;
    const pre = id.split(':')[0], out = { id, n: String(meta[0]), pre };
    if (pre === 'xa') return (meta[2] || []).includes(cls) ? out : null;
    if (pre !== 'sub') return out;
    const sc = defs?.sub?.[cls]?.[el]; if (!sc) return null;
    for (const sec of [...SUB_SINGLE, 'aspects', 'fragments', 'transcendence']) { const a = subList(sc, sec).find(x => 'sub:' + norm(x.n) === id); if (a) return { ...out, sec, a }; }
    return null;
  }
  // does this item carry the pinned perk (any option it rolled, selected or not), or is it the pinned exotic?
  function pinItem(id, it) {
    const [pre, key] = id.split(':');
    if (pre === 'wp') return it?.kind === 'weapon' && (it.perks || []).some(p => !p.j && plainPerk(p.n) === key);
    return (pre === 'xw' && it?.kind === 'weapon' || pre === 'xa' && it?.kind === 'armor') && isExoticArmor(it) && plainItem(it.name) === key;
  }
  // the vault's copies for a pin, best first
  const CLS_NAME = { warlock: 'Warlock', titan: 'Titan', hunter: 'Hunter' };
  const pinOwned = (id, items, cls) => (items || []).filter(it => pinItem(id, it) && (it.kind !== 'armor' || !it.equippable || it.equippable === 'Any' || it.equippable === CLS_NAME[cls]))
    .sort((x, y) => (x.tag === 'junk') - (y.tag === 'junk') || (x.kind === 'weapon' ? (buildRating(y) ?? -1) - (buildRating(x) ?? -1) : (y.tier || 0) - (x.tier || 0) || (y.stats?.Total || 0) - (x.stats?.Total || 0)) || (y.power || 0) - (x.power || 0));
  const pinSet = (id, defs) => { for (const s of Object.values(defs?.sets || {})) { const p = s.p.find(x => 'set:' + norm(x.n) === id); if (p) return { set: s.n, c: p.c }; } return null; };
  // pins that can't all go into one build: [{ k, ids, msg }]
  const PIN_ONE = { super: 'Supers', classAbility: 'class abilities', movement: 'jumps', melee: 'melees', grenade: 'grenades' };
  function pinClash(ids, cls, el, defs, ix, wix) {
    const out = [], P = ids.map(id => pinOf(id, cls, el, defs, ix)).filter(Boolean), of = f => P.filter(f), idl = l => l.map(p => p.id);
    for (const [sec, l] of Object.entries(PIN_ONE)) { const x = of(p => p.sec === sec); if (x.length > 1) out.push({ k: sec, ids: idl(x), msg: `${x.length} ${l} pinned. A build has room for one.` }); }
    const asp = of(p => p.sec === 'aspects'), fr = of(p => p.sec === 'fragments'), slots = asp.reduce((n, p) => n + (p.a.fc || 0), 0);
    if (asp.length > 2) out.push({ k: 'aspects', ids: idl(asp), msg: `${asp.length} aspects pinned. A build has room for two.` });
    if (fr.length && !asp.length) out.push({ k: 'fragments', ids: idl(fr), msg: 'Fragments need the slots an aspect opens. Pin an aspect too.' });
    else if (fr.length > slots && asp.length <= 2) out.push({ k: 'fragments', ids: idl(fr), msg: `${fr.length} fragments pinned, but your pinned aspect${asp.length === 1 ? ' opens' : 's open'} ${slots} slot${slots === 1 ? '' : 's'}.` });
    const xa = of(p => p.pre === 'xa'); if (xa.length > 1) out.push({ k: 'xa', ids: idl(xa), msg: `${xa.length} exotic armor pieces pinned. You can wear one.` });
    // a perk only one exotic has counts as that exotic
    const gun = p => p.pre === 'xw' ? p.n : p.pre === 'wp' && idxSource(p.id, ix.m[p.id], wix) === 'wx' ? [...new Set([...perkWeapons(wix, p.n).now, ...perkWeapons(wix, p.n).old].map(w => w.n))].join('|') : '';
    const xw = of(gun); if (new Set(xw.map(gun)).size > 1) out.push({ k: 'xw', ids: idl(xw), msg: 'These need more than one exotic weapon. You can equip one.' });
    const art = of(p => p.pre === 'art'); if (art.length > ART_MAX) out.push({ k: 'art', ids: idl(art), msg: `${art.length} artifact perks pinned. An artifact has ${ART_MAX} slots.` });
    else if (art.length > 1 && !(defs?.artp || []).some(a => art.every(p => a.p.some(x => 'art:' + norm(x[1]) === p.id)))) out.push({ k: 'art', ids: idl(art), msg: 'No single artifact has all of these artifact perks.' });
    return out;
  }
  // is the pin in the build already?
  function pinHas(b, id, defs, byId) {
    const [pre, key] = id.split(':');
    if (pre === 'sub') { const sc = subOf(b, defs); return SUB_SINGLE.some(k => { const a = findSub(sc, k, b.sub?.[k]); return a && norm(a.n) === key; }) || ['aspects', 'fragments'].some(k => (b.sub?.[k] || []).some(h => norm(findSub(sc, k, h)?.n || '') === key)) || subList(sc, 'transcendence').some(a => norm(a.n) === key); }
    if (pre === 'wp' || pre === 'xw') return W_SLOTS.some(s => pinItem(id, byId?.get(b.w?.[s]?.id)));
    if (pre === 'xa') return A_SLOTS.some(s => pinItem(id, byId?.get(b.a?.[s]?.id)));
    if (pre === 'mod') return A_SLOTS.some(s => (b.a?.[s] || b.mods?.[s]?.some(Boolean)) && modsIn(b, s, byId?.get(b.a?.[s]?.id), defs).some(m => m && norm(m) === key));
    if (pre === 'set') return buildPieces(b, defs, byId, true).some(p => p.slot === 'set' && norm(p.n) === key);
    if (pre === 'art') { const a = artOf(b, defs); return (b.art || []).some(h => norm(a?.p.find(p => p[0] === h)?.[1] || '') === key); }
    return false;
  }
  // the Wanted list as shown: pins for this class and subclass that the build doesn't hold yet
  const wantLeft = (b, defs, byId, ix) => (b.want || []).filter(id => pinOf(id, b.cls, b.el, defs, ix) && !pinHas(b, id, defs, byId));
  // empty sockets of the build's armor that take this mod, within the piece's energy; all: also the taken ones
  function pinSockets(b, n, defs, byId, all) {
    const out = [];
    for (const s of A_SLOTS) {
      const it = byId?.get(b.a?.[s]?.id); if (!it) continue;
      const lay = modLayout(it.hash, defs, tuneTier(it)), eff = modsIn(b, s, it, defs), used = eff.reduce((t, m) => t + (m ? modCost(m, s, defs) : 0), 0);
      lay.forEach(([, c], i) => { if (!modFits(n, c, s, defs) || (c === 't' && !tuneFits(n, it))) return;
        const over = it.energy ? used - (eff[i] ? modCost(eff[i], s, defs) : 0) + modCost(n, s, defs) > it.energy : false;
        if (all || (!eff[i] && b.mods?.[s]?.[i] !== MOD_NONE && !over)) out.push({ s, i, c, cur: eff[i] || '', over, it }); });
    }
    return out;
  }
  // Put pins into a copy of the build. Empty slots only; a taken slot is replaced only when its pin is in `swap`.
  // -> { b, rows: [{ id, n, to: 'in' already there | 'put' | 'swap' could replace `was` | 'want', at, was, why }], lost: [fragment names] }
  function pinSend(b0, ids, swap, defs, items, byId, ix) {
    const b = normBuild(JSON.parse(JSON.stringify(b0)), defs), rows = new Map(), lost = [], yes = id => !!swap?.has(id), mine = new Set();
    const P = ids.map(id => pinOf(id, b.cls, b.el, defs, ix)).filter(p => p && p.sec !== 'transcendence'), row = (p, r) => rows.set(p.id, { id: p.id, n: p.n, ...r });
    const sc = subOf(b, defs), nameOf = (k, h) => findSub(sc, k, h)?.n || '';
    for (const p of P) if (pinHas(b, p.id, defs, byId)) { row(p, { to: 'in' }); if (p.a) mine.add(p.a.h); }
    const todo = f => P.filter(p => !rows.has(p.id) && f(p));
    for (const p of todo(p => PIN_ONE[p.sec])) {
      const was = nameOf(p.sec, b.sub[p.sec]);
      if (was && mine.has(b.sub[p.sec])) row(p, { to: 'want', why: `Another pin, ${was}, has this slot` });
      else if (was && !yes(p.id)) row(p, { to: 'swap', was });
      else { b.sub[p.sec] = p.a.h; mine.add(p.a.h); row(p, { to: 'put', was }); }
    }
    for (const p of todo(p => p.sec === 'aspects')) {
      const l = b.sub.aspects;
      if (l.length < 2) { l.push(p.a.h); mine.add(p.a.h); row(p, { to: 'put' }); continue; }
      const i = l.findIndex(h => !mine.has(h)), was = nameOf('aspects', l[i]);
      if (i < 0) row(p, { to: 'want', why: 'Other pins have both aspect slots' });
      else if (!yes(p.id)) row(p, { to: 'swap', was });
      else { l[i] = p.a.h; mine.add(p.a.h); row(p, { to: 'put', was }); }
    }
    // a swapped aspect may open fewer fragment slots: pinned fragments stay, the last others go
    while (b.sub.fragments.length > fragSlots(b, defs)) { const l = b.sub.fragments; let i = l.length - 1; while (i > 0 && mine.has(l[i])) i--; lost.push(nameOf('fragments', l[i])); l.splice(i, 1); }
    for (const p of todo(p => p.sec === 'fragments')) {
      const n = fragSlots(b, defs);
      if (b.sub.fragments.length < n) { b.sub.fragments.push(p.a.h); row(p, { to: 'put' }); } else row(p, { to: 'want', why: n ? 'All fragment slots are taken' : 'Needs an aspect with fragment slots' });
    }
    for (const p of todo(p => p.pre === 'xw' || p.pre === 'xa')) {
      const g = p.pre === 'xw' ? 'w' : 'a', it = pinOwned(p.id, items, b.cls)[0], at = it && (g === 'w' ? weaponSlot(it) : armorSlot(it));
      if (!at) { row(p, { to: 'want', why: 'Not in your vault' }); continue; }
      const out = Object.entries(b[g]).filter(([s, r]) => r && (s === at || isExoticArmor(byId?.get(r.id)))), was = out.map(([, r]) => r.name).join(' and ');
      if (out.some(([, r]) => mine.has(r.id))) row(p, { to: 'want', why: `Another pin, ${was}, is the build’s exotic` });
      else if (out.length && !yes(p.id)) row(p, { to: 'swap', was, at });
      else { for (const [s] of out) delete b[g][s]; b[g][at] = { id: it.id, hash: it.hash, name: it.name }; mine.add(it.id); row(p, { to: 'put', was, at }); }
    }
    normBuild(b, defs);
    for (const p of todo(p => p.pre === 'mod')) {
      const s = pinSockets(b, p.n, defs, byId)[0]; if (!s) { row(p, { to: 'want', why: Object.keys(b.a).length ? 'No free socket for it on this armor' : 'Needs armor in the build' }); continue; }
      const l = (b.mods[s.s] || []).slice(); while (l.length <= s.i) l.push(null); l[s.i] = p.n; b.mods[s.s] = l; row(p, { to: 'put', at: s.s });
    }
    // no artifact yet: the one that has the most pinned perks
    const arts = todo(p => p.pre === 'art'), hit = (a, p) => a?.p.find(x => 'art:' + norm(x[1]) === p.id);
    if (arts.length && !artOf(b, defs)) { const best = (defs.artp || []).map(a => [a, arts.filter(p => hit(a, p)).length]).sort((x, y) => y[1] - x[1])[0]; if (best?.[1]) { b.artA = best[0].h; b.art = []; } }
    for (const p of arts) { const a = artOf(b, defs), x = hit(a, p), l = x && artValid([...(b.art || []), x[0]], a); if (x && l.includes(x[0])) { b.art = l; row(p, { to: 'put' }); } else row(p, { to: 'want', why: x ? 'No free slot of its tier' : a ? `Not in ${a.n}` : 'Choose an artifact that has it' }); }
    for (const p of todo(p => p.pre === 'set')) row(p, { to: 'want', why: 'Find armor can require it' });
    for (const p of todo(p => p.pre === 'wp')) { const n = pinOwned(p.id, items, b.cls).length; row(p, { to: 'want', why: n ? `Choose one of your ${n === 1 ? 'weapons' : n + ' weapons'} with it` : 'No weapon in your vault has it' }); }
    b.want = pinIds([...(b0.want || []).filter(id => !rows.has(id) || rows.get(id).to === 'want' || rows.get(id).to === 'swap'), ...P.map(p => rows.get(p.id)).filter(r => r.to === 'want' || r.to === 'swap').map(r => r.id)], ix);
    return { b, rows: P.map(p => rows.get(p.id)), lost };
  }

  // ---------- chain explorer: what a piece feeds, and what feeds it ----------
  // A chain is a row of slots: { id, t } or null (empty). t = the keyword the slot before gives it; a piece without t isn't
  // linked to the slot before. The loop checks take a chain without gaps: [{ id }, { id, t }, …].
  // Only checked causes count: `via` on a curated effect names which of the piece's needs lead to it. An ability's own
  // energy is a cause of everything it does, and using the ability is something it gives.
  const CHAIN_MAX = 6, CHAIN_SLOTS = 5;   // a build's gameplay loop holds six steps; five slots show from the start
  const CH_MAKE = new Set(['creates', 'applies', 'grants']), CH_NEED = new Set(['uses', 'consumes', 'modifies']);
  const CH_USE = { super: 'super', classAbility: 'classability', melee: 'melee', grenade: 'grenade' }, CH_EN = { super: 'superenergy', classAbility: 'classenergy', melee: 'meleeenergy', grenade: 'grenadeenergy' };
  const CH_ORDER = ['melee', 'grenade', 'aspects', 'fragments', 'classAbility', 'super', 'movement', 'transcendence', 'xa', 'xw', 'wl', 'wo', 'mod', 'set', 'art'];
  function chainGraph(ix, wix, cls, el, defs) {
    const P = Object.create(null), makers = Object.create(null), users = Object.create(null), X = subIndex(ix, wix, cls, el), sc = defs?.sub?.[cls]?.[el];
    // damage types and states (airborne, sliding…) are too common to say anything about a loop
    const skip = t => { const k = ix.t[t]; return !k || k.kind === 'damage' || k.kind === 'state' || t === 'stun' || t === 'weapon'; };
    const byName = new Map(); for (const [id, m] of Object.entries(ix?.m || {})) { if (!byName.has(m[0])) byName.set(m[0], []); byName.get(m[0]).push(id); }
    const here = id => id.startsWith('sub:') ? !!pinOf(id, cls, el, defs, ix) : idxFits(id, ix.m[id], cls, el);
    const elName = el === 'prism' ? 'prismatic' : el;
    // a condition in words; '' = always true on this subclass; null = can't be met on it
    const say = c => {
      if (c.any) { const l = c.any.map(say); if (l.includes('')) return ''; const ok = [...new Set(l.filter(x => x !== null))]; return ok.length ? ok.join(' or ') : null; }
      if (c.subclass) return (c.subclass === 'prism' ? 'prismatic' : c.subclass) === elName ? '' : null;
      if (c.superEl) return el === 'prism' ? `a ${c.superEl} Super` : c.superEl === el ? '' : null;
      if (c.slot) { const all = subList(sc, c.slot).map(a => a.n), l = (c.is || []).filter(n => all.includes(n)); return !l.length ? null : l.length === all.length ? '' : l.join(' or '); }
      if (c.piece) { const ids = byName.get(c.piece); return ids && !ids.some(here) ? null : c.piece; }
      if (c.item) { const ids = byName.get(c.item); return ids && !ids.some(here) ? null : c.item; }
      if (c.weapon) return CH_USE[c.weapon] || c.weapon === 'melee' ? `your ${c.weapon}` : `a ${c.weapon} ${c.ty ? c.ty.toLowerCase() : 'weapon'}`;
      return c.has ? ix.t[c.has]?.l || c.has : c.catalyst ? `${c.catalyst} applied` : '';
    };
    const cond = l => { const w = (l || []).map(say); return w.includes(null) ? null : [...new Set(w.filter(Boolean))].join(', '); };
    for (const p of Object.values(X.pieces)) {
      if (p.src === 'wx') continue;   // an exotic weapon's perks belong to the weapon's own record
      const sec = p.src === 'kit' ? pinOf(p.id, cls, el, defs, ix)?.sec : p.src; if (!sec) continue;
      const ins = [], outs = [], en = CH_EN[sec];
      const need = (t, on, c) => { const x = ins.find(x => x.t === t); if (!x) ins.push({ t, on, if: c }); else if (x.if && !c) Object.assign(x, { on, if: '' }); };
      const give = (t, on, via, c) => { if (!outs.some(x => x.t === t && x.if === c && x.via.join() === via.join())) outs.push({ t, on, via, if: c }); };
      for (const f of ix.p[p.id]) {
        if (skip(f.t) || !CH_NEED.has(f.do)) continue; const c = cond(f.if); if (c !== null) need(f.t, f.pay || f.on || '', c);
      }
      if (en) need(en, 'recharges it', '');
      for (const f of ix.p[p.id]) {
        if (skip(f.t) || !CH_MAKE.has(f.do)) continue; const c = cond(f.if); if (c === null) continue;
        // a cause this subclass can't meet doesn't count; with no other cause the effect never happens here
        const from = (f.via || []).filter(t => !skip(t)), met = from.filter(t => ins.some(x => x.t === t)); if (from.length && !met.length) continue;
        const via = [...new Set([...met, ...(en ? [en] : [])])], tm = ix.t[f.t];
        give(f.t, f.on || '', via, c);
        for (const k of tm.pick || []) if (!skip(k)) give(k, `picking up a ${tm.l}`, via, c);
        for (const l of tm.leads || []) if (!skip(l.t) && !(l.if || []).length) give(l.t, l.on || '', via, c);
      }
      if (en) { give(CH_USE[sec], 'using it', [en], ''); if (sec === 'melee' && ix.t.poweredmelee) give('poweredmelee', 'using it', [en], ''); }
      if (!ins.length && !outs.length) continue;
      P[p.id] = { id: p.id, n: p.n, src: p.src, sec, ins, outs };
      for (const x of ins) (users[x.t] ||= []).push(p.id);
      for (const t of new Set(outs.map(x => x.t))) (makers[t] ||= []).push(p.id);
    }
    return { P, makers, users };
  }
  // does keyword a lead piece `id` to give keyword b?
  const chainCause = (g, id, a, b) => !!g.P[id]?.outs.some(x => x.t === b && x.via.includes(a));
  // is every link inside the chain a real cause? (the first piece's own trigger is judged when the loop closes)
  const chainSound = (g, tr) => tr.every((s, k) => !k || k === tr.length - 1 || chainCause(g, s.id, s.t, tr[k + 1].t));
  // the keyword with which the last step feeds the first one again; '' = open
  function chainLoop(g, tr) {
    if (tr.length < 2 || !chainSound(g, tr)) return '';
    const a = tr[0], z = tr[tr.length - 1];
    return g.P[z.id].outs.find(x => x.via.includes(z.t) && chainCause(g, a.id, x.t, tr[1].t))?.t || '';
  }
  // what the last step would have to give for the loop to close
  const chainNeeds = (g, tr) => tr.length < 2 ? [] : g.P[tr[0].id].ins.map(x => x.t).filter(t => chainCause(g, tr[0].id, t, tr[1].t));
  // the piece of the chain that `id` can't share a build with
  function chainClash(g, tr, id) {
    const s = g.P[id].sec, l = tr.filter(x => x.id !== id && g.P[x.id].sec === s);
    return PIN_ONE[s] || s === 'xa' || s === 'xw' ? l[0] || null : s === 'aspects' && new Set(l.map(x => x.id)).size > 1 ? l[0] : null;
  }
  // One side of step `at`. out: what it feeds (else what feeds it). -> { via, main, extra, groups: [{ t, on, if, own, rows: [{ id, here, prev, shuts, closes }] }] }
  // main = groups that belong to this chain; own = the piece does this without the step before (or it doesn't lead to the
  // next step), listed only with opt.extra or when there is nothing else. opt: fit, only (loops), q, extra, rank(id).
  // Slots (chainSlot): all = ids elsewhere in the chain, clash = steps to fit with, loop(id, t) = does it close the loop,
  // links(id, t) = does it also link to the filled slot on its other side.
  function chainSide(g, tr, at, out, opt = {}) {
    const me = tr[at], P = g.P[me.id], pre = out ? me.t : tr[at + 1]?.t || '', q = String(opt.q || '').trim().toLowerCase(), ix = opt.ix;
    const uniq = l => l.filter((x, k) => l.findIndex(y => y.t === x.t) === k);
    const main = uniq((out ? P.outs : P.ins).filter(x => out ? !pre || x.via.includes(pre) : !pre || chainCause(g, me.id, x.t, pre)));
    const pool = t => ((out ? g.users : g.makers)[t] || []).filter(id => id !== me.id);
    const rest = uniq((out ? P.outs : P.ins).filter(x => !main.some(y => y.t === x.t))).filter(x => pool(x.t).length);
    const kept = out ? tr.slice(0, at + 1) : tr.slice(at), first = kept[0], last = kept[kept.length - 1], ok = chainSound(g, kept);
    const away = (opt.all || []).filter(id => !kept.some(s => s.id === id)), inTr = id => away.includes(id) || kept.some(s => s.id === id);
    const rows = (x, own) => {
      const sound = ok && !own, prev = !out && at > 0 && me.t === x.t ? tr[at - 1].id : '';
      const closes = id => sound && !inTr(id) && (opt.loop ? opt.loop(id, x.t) : out ? g.P[id].outs.some(o => o.via.includes(x.t) && chainCause(g, first.id, o.t, kept[1] ? kept[1].t : x.t))
        : g.P[id].ins.some(i => chainCause(g, id, i.t, x.t) && chainCause(g, last.id, kept[1] ? last.t : x.t, i.t)));
      const shuts = id => { const k = kept.findIndex(s => s.id === id); return sound && k >= 0 && !away.length && (out ? chainCause(g, id, x.t, kept[k + 1] ? kept[k + 1].t : x.t) : chainCause(g, id, kept[k].t || x.t, x.t)); };
      let ids = pool(x.t); if (opt.fit) ids = ids.filter(id => inTr(id) || id === prev || !chainClash(g, opt.clash || kept, id));
      const by = {}; for (const id of ids) if (!inTr(id) && id !== prev) (by[g.P[id].sec] ||= []).push({ id, closes: closes(id), ...(opt.links ? { links: !own && opt.links(id, x.t) } : {}), r: opt.rank?.(id) || 0 });
      for (const l of Object.values(by)) l.sort((a, b) => b.closes - a.closes || !!b.links - !!a.links || b.r - a.r || g.P[a.id].n.localeCompare(g.P[b.id].n));
      // one of each kind in turn, so exotics and perks aren't buried under the kit; loops first
      const mix = []; for (let k = 0, more = true; more; k++) { more = false; for (const s of CH_ORDER) if (by[s]?.[k]) { mix.push(by[s][k]); more = true; } }
      let l = [...[...kept.map(s => s.id), ...away].filter((id, k, a) => id !== prev && ids.includes(id) && a.indexOf(id) === k).map(id => ({ id, here: true, shuts: shuts(id) })), ...(prev && ids.includes(prev) ? [{ id: prev, prev: true }] : []), ...mix.filter(r => r.closes), ...mix.filter(r => !r.closes && r.links), ...mix.filter(r => !r.closes && !r.links)];
      if (opt.only) l = l.filter(r => r.shuts || r.closes);
      if (q && !String(ix?.t?.[x.t]?.l || x.t).toLowerCase().includes(q)) l = l.filter(r => g.P[r.id].n.toLowerCase().includes(q));
      return l;
    };
    const w = x => (x.own ? -9 : 0) + (x.rows.some(r => r.shuts) ? 3 : 0) + (opt.mine?.(x.t) ? 2 : 0);
    const mains = main.map(x => ({ t: x.t, on: x.on, if: x.if, own: false, rows: rows(x, false) })), noMain = !main.some(x => pool(x.t).length);
    const groups = [...mains, ...(opt.extra || noMain || q ? rest.map(x => ({ t: x.t, on: x.on, if: x.if, own: true, rows: rows(x, true) })) : [])].filter(x => x.rows.length).sort((a, b) => w(b) - w(a));
    return { pre, extra: noMain ? 0 : rest.length, groups };
  }
  // ---- slots ----
  const chainTrim = S => { const l = S.map(x => x ? { ...x } : null); while (l.length && !l[l.length - 1]) l.pop(); return l; };
  // how many slots to show: five, and a sixth once the fifth is taken
  const chainRoom = S => Math.min(CHAIN_MAX, Math.max(CHAIN_SLOTS, chainTrim(S).length + 1));
  // the filled slots as one chain; null while there is a gap or a missing link between them
  function chainWhole(S) {
    const l = chainTrim(S); while (l.length && !l[0]) l.shift();
    return l.length && l.every((x, k) => x && (!k || x.t)) ? l.map((x, k) => k ? x : { id: x.id }) : null;
  }
  // the linked steps around filled slot k: { tr, at }
  function chainRun(S, k) {
    let a = k, z = k; while (a > 0 && S[a].t && S[a - 1]) a--; while (S[z + 1]?.t) z++;
    return { tr: S.slice(a, z + 1).map((x, i) => i ? x : { id: x.id }), at: k - a };
  }
  // the keyword that links step a to piece id (which gives `next` to the step after it); '' = nothing does
  function chainTie(g, a, id, next) {
    const l = g.P[a.id].outs.filter(o => g.users[o.t]?.includes(id)).map(o => ({ t: o.t, w: (!a.t || o.via.includes(a.t) ? 2 : 0) + (!next || chainCause(g, id, o.t, next) ? 1 : 0) }));
    return l.sort((x, y) => y.w - x.w)[0]?.t || '';
  }
  // Put a piece in slot k (-1 = a new first slot; the others move down). Only that slot changes; its links on both sides are
  // worked out again. t = the keyword it was chosen for: from the slot before (out true) or to the slot after (out false).
  function chainPut(g, S, k, id, t, out) {
    const l = chainTrim(S);
    if (k < 0) {
      if (l.length >= CHAIN_MAX) { const e = l.lastIndexOf(null); if (e < 0) return null; l.splice(e, 1); if (l[e] && l[e - 1]) { const x = chainTie(g, l[e - 1], l[e].id, l[e + 1]?.t); if (x) l[e].t = x; } }
      l.unshift(null); k = 0;
    }
    if (k >= CHAIN_MAX) return null; while (l.length <= k) l.push(null);
    const me = l[k] = { id }, was = l[k - 1], next = l[k + 1], tie = (x, u) => { if (u) x.t = u; else delete x.t; };
    if (next && t && out === false) next.t = t;
    if (was) tie(me, t && out ? t : chainTie(g, was, id, next && t && out === false ? t : ''));
    if (next && !(t && out === false)) tie(next, chainTie(g, me, next.id, l[k + 2]?.t));
    return { tr: l, at: k };
  }
  // Move the piece in slot a to slot b. An empty slot just takes it; at a filled one the pieces between shift by one, so
  // nothing is replaced. Two pieces that stay next to each other keep their link, new neighbours get one if there is any.
  const chainShift = (S, a, b) => S.map((_, k) => k === a ? b : !S[b] ? (k === b ? a : k) : a < b ? (k > a && k <= b ? k - 1 : k) : k >= b && k < a ? k + 1 : k);
  function chainMove(g, S, a, b) {
    const o = chainTrim(S); if (a === b || !o[a] || !(b >= 0 && b < CHAIN_MAX)) return null; while (o.length <= b) o.push(null);
    const l = []; chainShift(o, a, b).forEach((to, k) => { l[to] = o[k] && { id: o[k].id }; });
    const had = (x, y) => { const k = o.findIndex(s => s?.id === y); return k > 0 && o[k - 1]?.id === x && o[k].t || ''; }, near = f => l.forEach((x, k) => { if (k && x && l[k - 1]) f(x, l[k - 1], l[k + 1]); });
    near((x, was) => { const u = had(was.id, x.id); if (u) x.t = u; });
    near((x, was, next) => { const u = x.t || chainTie(g, was, x.id, next?.t); if (u) x.t = u; });
    return { tr: chainTrim(l), at: b };
  }
  // empty slot k; everything else stays where it is
  function chainDrop(S, k) { const l = S.map(x => x ? { ...x } : null); l[k] = null; if (l[k + 1]) delete l[k + 1].t; return chainTrim(l); }
  // Choices for one side of the selected slot. from = the filled slot they are read from, to = the slot a choice goes in
  // (-1 = a new first one), had = the piece already there, far = the piece on the other side of it. Next to a filled slot
  // that is the slot after (out) or before it; an empty slot is filled from its neighbours. null = nothing to read from.
  function chainAim(S, at, out) {
    const from = S[at] ? at : out ? at - 1 : at + 1; if (!S[from]) return null; const to = S[at] ? (out ? at + 1 : at - 1) : at;
    const full = to >= CHAIN_MAX || (to < 0 && chainTrim(S).length >= CHAIN_MAX && !S.slice(0, CHAIN_MAX).includes(null));
    return { from, to, full, had: S[to]?.id || '', far: S[out ? to + 1 : to - 1]?.id || '' };
  }
  function chainSlot(g, S, at, out, opt = {}) {
    const m = chainAim(S, at, out); if (!m) return null; if (m.full) return { ...m, pre: '', extra: 0, groups: [] };
    const run = chainRun(S, m.from), far = m.far && g.P[m.far], ft = far && (out ? S[m.to + 2]?.t : S[m.to - 1]?.t), others = S.filter((x, k) => x && k !== m.to);
    const links = !far ? null : (id, t) => out ? far.ins.some(i => chainCause(g, id, t, i.t) && (!ft || chainCause(g, far.id, i.t, ft))) : far.outs.some(o => (!ft || o.via.includes(ft)) && chainCause(g, id, o.t, t));
    const loop = (id, t) => { const p = chainPut(g, S, m.to, id, t, out), w = p && chainWhole(p.tr); return !!w && !!chainLoop(g, w); };
    return { ...m, ...chainSide(g, run.tr, run.at, out, { ...opt, all: S.filter(Boolean).map(x => x.id), clash: others, loop, links }) };
  }
  // choices for an empty slot with nothing next to it: every piece, by kind
  function chainAny(g, S, opt = {}) {
    const have = S.filter(Boolean), q = String(opt.q || '').trim().toLowerCase(), by = {};
    for (const p of Object.values(g.P)) if (!have.some(s => s.id === p.id) && (!q || p.n.toLowerCase().includes(q)) && (!opt.fit || !chainClash(g, have, p.id))) (by[p.sec] ||= []).push({ id: p.id, r: opt.rank?.(p.id) || 0 });
    return CH_ORDER.filter(s => by[s]).map(sec => ({ sec, rows: by[sec].sort((a, b) => b.r - a.r || g.P[a.id].n.localeCompare(g.P[b.id].n)) }));
  }
  // a stored chain: known pieces only, each once, and only links the graph has
  function chainClean(g, v) {
    const l = Array.isArray(v?.tr) ? v.tr.slice(0, CHAIN_MAX) : [], tr = [];
    for (const s of l) {
      if (!s || typeof s.id !== 'string' || !g.P[s.id] || tr.some(x => x?.id === s.id)) { tr.push(null); continue; }
      const was = tr[tr.length - 1]; tr.push(was && typeof s.t === 'string' && g.users[s.t]?.includes(s.id) && g.makers[s.t]?.includes(was.id) ? { id: s.id, t: s.t } : { id: s.id });
    }
    const S = chainTrim(tr); return S.length ? { tr: S, at: Number.isInteger(v.at) && v.at >= 0 && v.at < chainRoom(S) ? v.at : S.length - 1 } : null;
  }
  // the chain as a build's gameplay loop: [{ n: piece, t: what it gives the next step }]
  const chainSteps = (g, tr, ix) => { const lp = chainLoop(g, tr), l = t => ix.t[t]?.l || ''; return tr.map((s, k) => ({ n: g.P[s.id].n, t: l(tr[k + 1] ? tr[k + 1].t : lp).slice(0, 32) })); };

  return { catalystText, CHAIN_MAX, chainGraph, chainCause, chainLoop, chainNeeds, chainClash, chainSide, chainRoom, chainWhole, chainPut, chainShift, chainMove, chainDrop, liveIx, chainAim, chainSlot, chainAny, chainClean, chainSteps, RATE_MODES, mainRating, buildRating, weaponLike, premadeNear, prepAegis, aegisArch, stripAllTags, decodeEntities, IDX_SRC, IDX_ROLE, idxSource, idxFits, subIndex, idxGroups, perkWeapons, PIN_MAX, pinIds, pinOf, pinItem, pinOwned, pinSet, pinClash, pinHas, wantLeft, pinSockets, pinSend, LIMITS, xferClean, XFER_MAX, sourceName, sanitizeHtml, sanitizeCss, parseCSV, toCSV, parseDimCsv, rowToItem, apiToItems, intrinsicHash, masterwork, catalyst, WL, wlTags, parseWishlist, wlNote, TIERS, TIER_SCORE, prepGhostRatings, prepUserRatings, DEFAULT_WEIGHTS, comboKey, perkTier, combos, rateGhost, ratingGrade, parseQuery, queryIssues, ratingRanks, runQuery, buildCtx, sortItems, groupKey, groupOrder, norm, findStat, applyDefs, perkInfo, breakerId, anyBreaker, sockets, descText, keywordRe, descHits, identifiers, plugOf, archetypeBreaker,
    SYN, SYN_BY, synTags, pieceText, buildPieces, synergy, ixEval, ixIds, DR_VS, synScore, subScore, modScore, fitScore, roleOf, modRule, modsIn, modWarnings, buildJobs, buildFights, buildFocus, focusUse, fightLine, exoticLabels, buildStats, STAT_ORDER, byStatOrder, normBuild, fragSlots, weaponSlot, armorSlot, W_SLOTS, A_SLOTS, ARMOR3, modsFor, modCost, modLayout, armorParts, statAt, abilityCooldown, activeHashes, CLASS_HASH, archetypeOf, lowest3, modSockLabel, modFits, modLocked, tuneTier, tuneFits, tuneAny, isExoticArmor, placeMods, subList, subclassPlan, artifactPlan, mergeBuilds, spiritsOf, artValid, artOf, artSlots, ART_MAX, ART_SLOTS, dimLoadout, dimLink, parseDimLoadout, fromDimLoadout, premadeIndex, premadePieces, premadeFill, premadeFit, armorUpgrade, statPlan, fontStats, buildLoops, buildBreakers, BREAKER_NAMES, apiLoadouts, fromBungieLoadout, loadoutSig, sameLoadout,
    MOD_NONE, artFits, artPerkScore, artBest, OPT_CAP, OPT_TABLE, optSolve, optPiece, optTunes, armorSearch, armorOptimize, optMods, buildTips, tipNotes, descHits, fillGrade, fillSearch, fillBuild, fillOpen, isTagged };
})();
if (typeof module !== 'undefined') module.exports = Core;

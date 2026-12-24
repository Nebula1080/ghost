// Reads the in-game Appearance Customization screen: finds the shader and ornament icon of each armor row
// and matches them against a small index of Bungie's icons. Everything stays in the browser.
const ROW = [462, 567, 672, 777, 882], N = 10;
const SHADER_X = 342, ORNAMENT_X = 702, SMALL = 48, WORN_X = 132, BIG = 96;       // measured on a 1920x1080 screenshot
const GOOD = .7; let index;
const load = () => index ||= fetch('icons.bin' + location.search).then(r => { if (!r.ok) throw new Error('icons.bin: ' + r.status); return r.arrayBuffer(); }).then(b => new Uint8Array(b)).catch(e => { index = null; throw e; });
function sampler(bmp) {
  const c = document.createElement('canvas'), W = c.width = bmp.width, H = c.height = bmp.height, g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, W, H).data;
  return { W, H, d, cell(x, y, w) {                                  // average color of a 10x10 grid inside the icon, border left out
    const out = new Float32Array(N * N * 3), a = x + w * .0625, b = y + w * .0625, k = w * .875 / N;
    for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
      const x0 = Math.round(a + q * k), x1 = Math.max(x0 + 1, Math.round(a + (q + 1) * k)), y0 = Math.round(b + r * k), y1 = Math.max(y0 + 1, Math.round(b + (r + 1) * k));
      if (x0 < 0 || y0 < 0 || x1 > W || y1 > H) return null;
      let R = 0, G = 0, B = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * W + i) * 4; R += d[p]; G += d[p + 1]; B += d[p + 2]; }
      const n = (x1 - x0) * (y1 - y0), o = (r * N + q) * 3; out[o] = R / n; out[o + 1] = G / n; out[o + 2] = B / n;
    }
    return out;
  } };
}
function rank(cell, group, pics) {                               // closest icons first; distance is the typical color difference, 0-255
  const res = [];
  for (const pic of group) {
    let s = 0, n = 0; const o = pic * N * N * 3;
    for (let i = 0; i < cell.length; i++) { const e = cell[i] - pics[o + i]; s += e * e; n++; }
    res.push([Math.sqrt(s / n), pic]);
  }
  return res.sort((a, b) => a[0] - b[0]);
}
const like2 = (S, x, y, w, pic, pics) => { const c = S.cell(x, y, w); return c ? alike(c, pic, pics) : 0; };
const nudges = []; for (const dx of [0, -1, 1, -2, 2]) for (const dy of [0, -1, 1, -2, 2]) nudges.push([dx, dy]);
const best = (S, x, y, w, group, pics) => { let top = null; for (const [dx, dy] of nudges) { const c = S.cell(x + dx * w / 48, y + dy * w / 48, w); if (!c) continue; const r = rank(c, group, pics); if (!top || r[0][0] < top[0][0]) top = r; } return top; };
// the worn item's big icon carries a level in the corner, a season mark on top and tier diamonds down the left, so those cells are ignored
const clear = [...Array(N * N * 3).keys()].filter(i => { const c = Math.floor(i / 3), r = Math.floor(c / N), q = c % N; return !((r > 6 && q > 2) || (r < 3 && q < 3) || q < 2); });
// how alike the pattern is, 1 = same; a smooth background can be close in color but never in pattern
function alike(cell, pic, pics) {
  const o = pic * N * N * 3, n = cell.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += cell[i]; mb += pics[o + i]; } ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { const a = cell[i] - ma, b = pics[o + i] - mb; ab += a * b; aa += a * a; bb += b * b; }
  return aa / n < 25 ? 0 : ab / Math.sqrt(aa * bb || 1);
}
// with so much covered, color alone picks wrong armor: pattern and color together got 9 of 10 right on real screenshots, color 8
function bestWorn(S, x, y, w, group, pics) {
  const top = new Map(), part = new Uint8Array(clear.length * group.length); group.forEach((pic, g) => clear.forEach((i, j) => { part[g * clear.length + j] = pics[pic * N * N * 3 + i]; }));
  const n = clear.length; for (const [dx, dy] of nudges) {
    const all = S.cell(x + dx * w / 48, y + dy * w / 48, w); if (!all) continue; const c = clear.map(i => all[i]), ma = c.reduce((a, b) => a + b) / n, aa = c.reduce((a, b) => a + (b - ma) ** 2, 0);
    group.forEach((pic, g) => {
      const o = g * n; let mb = 0, s = 0, ab = 0, bb = 0; for (let j = 0; j < n; j++) mb += part[o + j]; mb /= n;
      for (let j = 0; j < n; j++) { const b = part[o + j]; s += (c[j] - b) ** 2; ab += (c[j] - ma) * (b - mb); bb += (b - mb) ** 2; }
      const v = ab / Math.sqrt(aa * bb || 1) - Math.sqrt(s / n) / 100; if (!(top.get(pic) >= v)) top.set(pic, v);
    });
  }
  return top.size ? [...top].sort((a, b) => b[1] - a[1]).map(([pic, v]) => [v, pic]) : null;
}
// cropped pictures: look for the thin square frames around the small icons, and work out size and position from their spacing
function frames({ W, H, d }) {
  const L = new Float32Array(W * H); for (let i = 0; i < L.length; i++) L[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11;
  const h = new Int32Array(W * H), v = new Int32Array(W * H);     // running counts of bright line pixels, across and down
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, q = L[i], up = y > 2 && y < H - 3 && q > 80 && (q - L[i - 3 * W] > 15 || q - L[i + 3 * W] > 15), side = x > 2 && x < W - 3 && q > 80 && (q - L[i - 3] > 15 || q - L[i + 3] > 15);
    h[i] = (x ? h[i - 1] : 0) + (up ? 1 : 0); v[i] = (y ? v[i - W] : 0) + (side ? 1 : 0);
  }
  const out = [], across = (x, y, w) => h[y * W + x + w - 1] - (x ? h[y * W + x - 1] : 0), down = (x, y, w) => v[(y + w - 1) * W + x] - (y ? v[(y - 1) * W + x] : 0);
  for (let y = 0; y < H - 16; y++) for (let x = 0; x < W - 16; x++) {
    if (across(x, y, 16) < 12 || down(x, y, 16) < 12) continue;
    for (let w = 16; w <= 110 && x + w < W && y + w < H; w++) { const m = w * .75; if (across(x, y, w) < m || down(x, y, w) < m) break; if (across(x, y + w - 1, w) >= m && down(x + w - 1, y, w) >= m) { out.push([x, y, w]); break; } }
  }
  return out;
}
function cropFits(S) {
  const sq = frames(S), seen = new Map();
  for (const a of sq) for (const b of sq) {
    if (Math.abs(a[0] - b[0]) > 2 || Math.abs(a[2] - b[2]) > 2 || b[1] <= a[1]) continue;
    const n = Math.round((b[1] - a[1]) / (a[2] * 105 / 48)); if (n < 1 || n > 4) continue;
    const k = (b[1] - a[1]) / (105 * n); if (Math.abs(k * 48 - a[2]) > 3) continue;
    for (const col of [SHADER_X, ORNAMENT_X]) for (let r = 0; r + n < 5; r++) {
      const f = [k, a[0] - col * k, a[1] - (ROW[r] - 24) * k], key = f.map((q, i) => Math.round(i ? q / 4 : q * 60)).join(); const e = seen.get(key) || [0, f]; e[0]++; if (n > (e[2] || 0)) { e[1] = f; e[2] = n; } seen.set(key, e);
    }
  }
  return [...seen.values()].sort((a, b) => b[0] - a[0]).slice(0, 24).map(e => e[1]);
}
// groups: icon numbers per slot (head, arms, chest, legs, class, shader). Answers with the best icons per row.
async function readLook(bmp, groups) {
  const pics = await load(), S = sampler(bmp);
  // the third is the menu as a console draws it: a little further right and up
  const fits = [[S.H / 1080, (S.W - 1920 * S.H / 1080) / 2, 0], [S.H / 1080, 0, 0], [S.H / 1080, 5.5 * S.H / 1080, -8.5 * S.H / 1080], [S.W / 1920, 0, (S.H - 1080 * S.W / 1920) / 2]];
  let fit = null;
  const tryFit = ([k, ox, oy]) => {
    const sh = ROW.map(y => best(S, ox + SHADER_X * k, oy + (y - 24) * k, SMALL * k, groups[5], pics)); if (sh.some(x => !x)) return;
    const like = (r, x, i) => { const c = r && S.cell(ox + x * k, oy + (ROW[i] - 24) * k, SMALL * k); return c ? alike(c, r[0][1], pics) : 0; };
    let score = sh.map((r, i) => like(r, SHADER_X, i)).sort((a, b) => a - b)[2];
    // the same shader is often on every piece, so rows could slip by one: the armor icons settle it
    if (score >= GOOD) score += SLOTS.reduce((t, slot, i) => t + like(best(S, ox + ORNAMENT_X * k, oy + (ROW[i] - 24) * k, SMALL * k, groups[i], pics), ORNAMENT_X, i) + like(sh[i], SHADER_X, i), 0);
    if (!fit || score > fit.score) fit = { k, ox, oy, sh, score };
  };
  fits.forEach(tryFit); if (!fit || fit.score < 6) cropFits(S).forEach(tryFit);
  if (!fit || fit.score < GOOD) return { ok: false, why: 'screen' };
  const { k, ox, oy } = fit;
  const rows = ROW.map((y, i) => {
    const x0 = ox + ORNAMENT_X * k, y0 = oy + (y - 24) * k, cell = S.cell(x0, y0, SMALL * k);
    let top = best(S, x0, y0, SMALL * k, groups[i], pics), from = 'ornament', sure = cell && top ? alike(cell, top[0][1], pics) : 0;
    if (sure < GOOD) {                                       // no ornament on this piece: read the armor's own big icon
      const big = bestWorn(S, ox + WORN_X * k, oy + (y - 48) * k, BIG * k, groups[i], pics); if (big) { top = big; from = 'armor'; }
    }
    const sh = fit.sh[i];
    return { from, pics: top ? top.slice(0, 4).map(t => t[1]) : [], shader: sh[0][1], shaderSure: like2(S, ox + SHADER_X * k, y0, SMALL * k, sh[0][1], pics) >= GOOD };
  });
  return { ok: true, rows };
}

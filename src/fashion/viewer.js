// The Fashion tab's 3D preview (hosted build only). Runs in its own page inside a frame (dist-hosted/fashion/view.html,
// built by build.py with its own CSP); src/app.html owns the look, this page draws it and reads screenshots.
// Models, textures and dyes come straight from bungie.net. How the materials work: CLAUDE.md -> Fashion.
const CDN = 'https://www.bungie.net/common/destiny2_content/geometry/';
const CHANNELS = 3, SLOTS = ['head', 'arms', 'chest', 'legs', 'class'];
const tell = m => parent.postMessage(m, location.origin);

/* ---------- files: each one once, dropped again when nothing on screen uses it ---------- */
const files = new Map();
const get = (path, kind) => {
  if (!files.has(path)) {
    const p = fetch(CDN + path, { credentials: 'omit' }).then(async r => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return kind === 'json' ? r.json() : unpack(await r.arrayBuffer()); });
    p.catch(() => files.delete(path)); files.set(path, p);
  }
  return files.get(path);
};
const geoPath = f => `platform/mobile/geometry/${f}.tgxm`, texPath = f => `platform/mobile/textures/${f}.tgxm.bin`, gearPath = f => `gear/${f}.js`;
const geoFile = f => get(geoPath(f)), texFile = f => get(texPath(f)), gearFile = f => get(gearPath(f), 'json');

function unpack(buf) {                                       // TGXM archive -> Map(name -> bytes)
  const v = new DataView(buf), off = v.getUint32(8, true), n = v.getUint32(12, true), out = new Map(), td = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const p = off + i * 272, name = td.decode(new Uint8Array(buf, p, 256)).split('\0')[0];
    out.set(name, new Uint8Array(buf, v.getUint32(p + 256, true), v.getUint32(p + 264, true)));
  }
  return out;
}

/* ---------- renderer, light ---------- */
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.append(renderer.domElement);
Object.assign(renderer.domElement, { tabIndex: 0 }); renderer.domElement.setAttribute('role', 'img'); renderer.domElement.setAttribute('aria-label', 'Your Guardian in 3D. Arrow keys turn it, plus and minus zoom.');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(24, 1, 0.05, 50);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enablePan: false, minDistance: 1.1, maxDistance: 8 });

function studio() {                                          // soft boxes for reflections
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x16181d, side: THREE.BackSide })));
  const box = (x, y, z, w, h, k, tint = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  box(-5, 5, 7, 5, 5, 7, 0xfffaf4); box(7, 2, 5, 2.5, 8, 3, 0xdfe9ff); box(-8, 1, -4, 2, 9, 9, 0xe8f0ff); box(8, 3, -5, 2, 9, 9, 0xf6f4ff);
  box(0, 10, 0, 7, 7, 3); box(0, -9, 2, 12, 12, .35);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, 0.02).texture; p.dispose(); return t;
}
scene.environment = studio();
scene.environmentIntensity = 0.75;
const sun = (x, y, z, k, tint, shadow) => {
  const l = new THREE.DirectionalLight(tint, k); l.position.set(x, y, z); l.target.position.set(0, 0.95, 0);
  if (shadow) {
    l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 5; l.shadow.normalBias = 0.006; l.shadow.bias = -0.0004;
    Object.assign(l.shadow.camera, { left: -1.2, right: 1.2, top: 1.3, bottom: -1.3, near: 1, far: 12 });
  }
  scene.add(l, l.target); return l;
};
sun(-2.2, 4.2, 4, 2.9, 0xfffaf2, true); sun(3.5, 2.5, -4, 2.4, 0xdce8ff); sun(-4, 2, -3, 2, 0xf0f2ff);
const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.ShadowMaterial({ opacity: .45 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const guardian = new THREE.Group(); guardian.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); scene.add(guardian);   // Bungie models are Z-up and face +X

let queued = false;
const draw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); }); } };
controls.addEventListener('change', draw);
function fit() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio * 1.5)); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); draw();
}
new ResizeObserver(() => { fit(); if (!touched) look(view, false); }).observe(stage);
renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); tell({ t: 'lost' }); });

/* ---------- camera ---------- */
const VIEWS = { full: [-14, .95, 5.2], head: [-14, 1.62, 1.55], chest: [-14, 1.3, 2.1], arms: [-62, 1.2, 2.6], legs: [-20, .5, 2.9], class: [160, .95, 5.2] };   // angle, look-at height, distance
let view = 'full', touched = false, moving = 0;
const spot = (v, aspect) => { const [deg, y, d0] = VIEWS[v], r = deg * Math.PI / 180, d = d0 * Math.max(1, (v === 'full' || v === 'class' ? .62 : .8) / aspect); return [new THREE.Vector3(0, y, 0), new THREE.Vector3(Math.sin(r) * d, y + d * .05, Math.cos(r) * d)]; };
function look(v, ease = true) {
  view = v; touched = false; cancelAnimationFrame(moving);
  const [t1, p1] = spot(v, camera.aspect), t0 = controls.target.clone(), a = new THREE.Spherical().setFromVector3(camera.position.clone().sub(t0)), b = new THREE.Spherical().setFromVector3(p1.clone().sub(t1));
  if (!ease || matchMedia('(prefers-reduced-motion:reduce)').matches) { controls.target.copy(t1); camera.position.copy(p1); controls.update(); draw(); return; }
  let turn = b.theta - a.theta; turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI; const start = performance.now();
  const step = now => {
    const x = Math.min(1, Math.max(0, now - start) / 420), k = 1 - (1 - x) ** 3;
    controls.target.lerpVectors(t0, t1, k); camera.position.setFromSpherical(new THREE.Spherical(a.radius + (b.radius - a.radius) * k, a.phi + (b.phi - a.phi) * k, a.theta + turn * k)).add(controls.target); controls.update(); draw();
    if (x < 1) moving = requestAnimationFrame(step);
  };
  moving = requestAnimationFrame(step);
}
controls.addEventListener('start', () => { cancelAnimationFrame(moving); touched = true; });
renderer.domElement.addEventListener('keydown', e => {
  const d = { ArrowLeft: [-.15, 1], ArrowRight: [.15, 1], '+': [0, .9], '=': [0, .9], '-': [0, 1.1] }[e.key]; if (!d) return; e.preventDefault(); touched = true;
  const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)); s.theta += d[0]; s.radius *= d[1]; camera.position.setFromSpherical(s).add(controls.target); controls.update(); draw();
});

/* ---------- textures: decoded off the main thread, placed on the graphics card ---------- */
const bitmap = b => createImageBitmap(new Blob([b]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
const aniso = renderer.capabilities.getMaxAnisotropy();
function setup(t, srgb, repeat) {
  t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
const solid = (r, g, b, a) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
const BLANK = { diffuse: solid(128, 128, 128, 255), normal: solid(128, 128, 255, 255), gearstack: solid(255, 90, 0, 60), dyeslot: solid(0, 0, 0, 0), detail: solid(64, 64, 64, 64) };
const singles = new Map();
function single(name, tiles, srgb, repeat = true) {
  const key = name + srgb; if (!singles.has(key)) singles.set(key, bitmap(tiles.get(name)).then(b => setup(new THREE.Texture(b), srgb, repeat)));
  return singles.get(key);
}
async function atlas(plate, tiles, role) {
  const scale = role === 'dyeslot' ? 4 : 1, w = plate.plate_size[0] / scale, h = plate.plate_size[1] / scale;
  const dst = setup(new THREE.DataTexture(new Uint8Array(w * h * 4), w, h), role === 'diffuse');
  if (role === 'dyeslot') { dst.generateMipmaps = false; dst.minFilter = THREE.LinearFilter; }
  const parts = await Promise.all(plate.texture_placements.map(async p => tiles.has(p.texture_tag_name) && [p, await bitmap(tiles.get(p.texture_tag_name))]));
  renderer.initTexture(dst);
  for (const x of parts) if (x) {
    const src = setup(new THREE.Texture(x[1]), role === 'diffuse');
    renderer.copyTextureToTexture(src, dst, null, new THREE.Vector2(x[0].position_x, x[0].position_y)); src.dispose();
  }
  return dst;
}

/* ---------- geometry ---------- */
const FULL_DETAIL = new Set([0, 1, 2, 3]);                   // level-of-detail groups that include the best level
const SIZE = { float: 4, short: 2, ubyte: 1, byte: 1 };
function readMesh(pack, mesh, idx, from = 0, to = 1, only = null) {      // stages: 0 solid, 1-2 decals
  const parts = mesh.stage_part_list, off = mesh.stage_part_offsets;
  const lod = p => typeof p.lod_category === 'object' ? p.lod_category.value : p.lod_category;
  const opaque = parts.filter((p, n) => n >= off[from] && n < off[to] && FULL_DETAIL.has(lod(p)) && (!only || only(p)));
  const seen = new Set(), use = opaque.filter(p => { const k = p.start_index + ':' + p.index_count; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!use.length) return null;
  const layout = mesh.stage_part_vertex_stream_layout_definitions[0].formats, attr = {};
  layout.forEach((f, s) => {
    const raw = pack.get(`${idx}.${s}.vertexbuffer.tgx`); if (!raw) return;
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), n = Math.floor(raw.byteLength / f.stride);
    let next = 0;                                            // the listed offsets are wrong for packed normals; the fields simply follow each other
    for (const el of f.elements) {
      const e = { ...el, offset: next }; next += el.size;
      const key = e.semantic.replace('_tfx_vb_semantic_', '') + (e.semantic_index || ''); if (!['position', 'normal', 'texcoord'].includes(key)) continue;
      const [, type, c] = e.type.match(/_(float|short|ubyte|byte)(\d)$/), out = new Float32Array(n * c), ids = key === 'normal' && type === 'short' ? new Float32Array(n) : null;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < c; j++) {
          const o = i * f.stride + e.offset + j * SIZE[type];
          out[i * c + j] = type === 'float' ? v.getFloat32(o, true) : type === 'short' ? Math.max(-1, v.getInt16(o, true) / 32767) : v.getUint8(o) / 255;
        }
        if (ids) ids[i] = v.getUint16(i * f.stride + e.offset + 6, true) & 7;   // material id is packed in normal.w
      }
      attr[key] = { a: out, c: +c, n, ids };
    }
  });
  const ib = pack.get(`${idx}.indexbuffer.tgx`), I = new Uint16Array(ib.buffer.slice(ib.byteOffset, ib.byteOffset + ib.byteLength));
  const n = attr.position.n, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const [su, sv] = mesh.texcoord_scale, [ou, ov] = mesh.texcoord_offset;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) { pos[i * 3 + j] = attr.position.a[i * attr.position.c + j]; nor[i * 3 + j] = attr.normal.a[i * attr.normal.c + j]; }
    uv[i * 2] = attr.texcoord.a[i * attr.texcoord.c] * su + ou; uv[i * 2 + 1] = attr.texcoord.a[i * attr.texcoord.c + 1] * sv + ov;
  }
  // corners are un-shared so each triangle can carry one material id
  const tri = [], id = [], cut = [];
  for (const p of use) {
    const end = p.start_index + p.index_count, strip = p.primitive_type === 5;
    const add = (a, b, c) => {
      tri.push(a, b, c);
      const ids = strip && attr.normal.ids, d = ids && ids[a] === ids[b] && ids[b] === ids[c] ? ids[a] : p.gear_dye_change_color_index;
      id.push(d, d, d); const k = p.flags & 8 ? 1 : 0; cut.push(k, k, k);
    };
    if (!strip) { for (let i = p.start_index; i + 2 < end; i += 3) add(I[i], I[i + 1], I[i + 2]); continue; }
    let start = p.start_index;
    for (let i = p.start_index; i + 2 < end; i++) {
      const a = I[i], b = I[i + 1], c = I[i + 2];
      if (c === 65535) { start = i + 3; continue; } if (a === 65535 || b === 65535 || a === b || b === c || a === c) continue;
      (i - start) & 1 ? add(a, c, b) : add(a, b, c);
    }
  }
  // make every triangle face the way its normals point
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t] * 3, tri[t + 1] * 3, tri[t + 2] * 3], e = (u, w) => [0, 1, 2].map(j => pos[u + j] - pos[w + j]), [x1, y1, z1] = e(b, a), [x2, y2, z2] = e(c, a);
    const d = [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2].reduce((m, f, j) => m + f * (nor[a + j] + nor[b + j] + nor[c + j]), 0);
    if (d < 0) { [tri[t + 1], tri[t + 2]] = [tri[t + 2], tri[t + 1]]; }
  }
  const pick = (src, c) => { const o = new Float32Array(tri.length * c); tri.forEach((v, i) => { for (let j = 0; j < c; j++) o[i * c + j] = src[v * c + j]; }); return o; };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pick(pos, 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(pick(nor, 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(pick(uv, 2), 2));
  g.setAttribute('gid', new THREE.BufferAttribute(new Float32Array(id.flatMap((d, i) => [d, cut[i]])), 2));
  return g;
}

/* ---------- material: Bungie's packed channels on top of physical lighting ---------- */
// color-shift table: 64 view angles across, one row per effect number. Bungie's art, taken from Destiny Collada Generator.
const SHIFT = { value: BLANK.dyeslot };
const V4 = n => Array.from({ length: n }, () => new THREE.Vector4());
const makeUniforms = () => ({ shiftMap: SHIFT, gDif: { value: BLANK.diffuse }, gNor: { value: BLANK.normal }, gStk: { value: BLANK.gearstack }, gSlot: { value: BLANK.dyeslot },
  dDif: { value: [BLANK.detail, BLANK.detail, BLANK.detail] }, dNor: { value: [BLANK.normal, BLANK.normal, BLANK.normal] },
  dTf: { value: V4(3) }, nTf: { value: V4(3) },
  mTint: { value: V4(6) }, mWorn: { value: V4(6) }, mWear: { value: V4(6) }, mRough: { value: V4(6) }, mWRough: { value: V4(6) },
  mPar: { value: V4(6) }, mWPar: { value: V4(6) }, mAdv: { value: V4(6) }, mEmi: { value: V4(6) },
});
const HEAD = `
uniform sampler2D gDif, gNor, gStk, gSlot, dDif[3], dNor[3];
uniform vec4 dTf[3], nTf[3], mTint[6], mWorn[6], mWear[6], mRough[6], mWRough[6], mPar[6], mWPar[6], mAdv[6], mEmi[6];
uniform sampler2D shiftMap;
varying vec2 gUv; flat varying vec2 vGid;
vec4 shiftAt(float row, float facing) { float x = facing * 63.; int y = int(row + .5), a = int(x); return mix(texelFetch(shiftMap, ivec2(a, y), 0), texelFetch(shiftMap, ivec2(min(a + 1, 63), y), 0), fract(x)); }
float remap(float x, vec4 r) { return saturate(x * r.y + r.x) * r.w + r.z; }
vec3 over(vec3 base, vec3 blend) { return blend * clamp(base * 4., 0., 1.) + clamp(base - .25, 0., 1.); }
vec4 pickD(int s, vec2 uv, vec2 dx, vec2 dy) { return s == 0 ? textureGrad(dDif[0], uv, dx, dy) : s == 1 ? textureGrad(dDif[1], uv, dx, dy) : textureGrad(dDif[2], uv, dx, dy); }
vec4 pickN(int s, vec2 uv, vec2 dx, vec2 dy) { return s == 0 ? textureGrad(dNor[0], uv, dx, dy) : s == 1 ? textureGrad(dNor[1], uv, dx, dy) : textureGrad(dNor[2], uv, dx, dy); }
`;
const SURFACE = `
vec4 stk = texture2D(gStk, gUv);
if (vGid.y > .5 && stk.b * 7.97 < .5) discard;
vec3 base = texture2D(gDif, gUv).rgb;
int id = int(vGid.x + .5);
vec4 sl = texture2D(gSlot, gUv);
if (sl.a > .5) { bvec3 f = greaterThan(sl.rgb, vec3(.5));
  if (f.r && f.g && f.b) id = 5; else if (!f.r && f.b) id = 4; else if (f.r && f.g) id = 3; else if (f.g) id = 2; else if (f.r) id = 1; }
bool dyed = stk.a > .157 && id < 6; int q = min(id, 5), ds = q / 2;
float wearSig = clamp((stk.a - .188) * 1.232, 0., 1.), keep = saturate(remap(wearSig, mWear[q]));
bool noWear = mWear[q] == vec4(0.); if (noWear) keep = 1.;      // a wear range of all zeros means no wear, so the main color
bool unset = noWear && mPar[q] == vec4(0.);
vec4 par = mix(mWPar[q], mPar[q], unset ? 0. : keep);      // material values not set: the worn ones count
if (unset && mWPar[q] == vec4(0.)) par.x = 1.;                 // nothing set at all: Bungie's icons show these with the full pattern (Snowbound's runes)
par.xz = clamp(par.xz, 0., 1.);                 // some shaders ask for 5x pattern strength; past 1 the colors break
vec2 dUv = gUv * 5., du = dUv * dTf[ds].xy + dTf[ds].zw, nu = dUv * nTf[ds].xy + nTf[ds].zw, dX = dFdx(dUv), dY = dFdy(dUv);
vec4 det = pickD(ds, du, dX * dTf[ds].xy, dY * dTf[ds].xy); vec4 detN = pickN(ds, nu, dX * nTf[ds].xy, dY * nTf[ds].xy);
vec3 alb = base; float gSmooth = stk.g, gMetal = clamp(stk.a * 7.97, 0., 1.), gFuzz = 0.; vec3 gEmi = vec3(0.), dyeCol = mix(mWorn[q].rgb, mTint[q].rgb, keep);
if (dyed) gEmi = mEmi[q].rgb * mEmi[q].w * clamp((stk.b - .157) * 1.186, 0., 1.);   // only dyed parts glow; Bungie's own pictures show undyed screens unlit
if (dyed) {
  alb = over(base, dyeCol);
  alb = max(mix(alb, alb * clamp(det.rgb * 4., 0., 1.) + clamp(det.rgb - .25, 0., 1.), par.x), 0.);
  float sm = mix(stk.g, det.a * clamp(stk.g * 4., 0., 1.) + clamp(stk.g - .25, 0., 1.), par.z);
  gSmooth = mix(remap(sm, mWRough[q]), remap(sm, mRough[q]), noWear && mRough[q] == vec4(0.) ? 0. : keep); gFuzz = max(mAdv[q].y, 0.);
  gMetal = par.w;
}
alb = min(alb, 1.);                            // tints go up to 2 and beyond; the game stores at most 1
diffuseColor.rgb = alb;
#ifdef KIND_DECAL
  diffuseColor.a = clamp(stk.b * 7.97, 0., 1.);
#endif
`;
const NORMAL = `
vec2 nxy = texture2D(gNor, gUv).xy * 2. - 1.;
if (dyed) nxy += (detN.xy * 2. - 1.) * par.y;
vec3 tn = vec3(nxy, sqrt(max(1. - dot(nxy, nxy), .04)));
{ vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 ux = dFdx(gUv), uy = dFdy(gUv);
  vec3 a = cross(py, nonPerturbedNormal), b = cross(nonPerturbedNormal, px);
  vec3 T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y; float m = max(dot(T, T), dot(B, B)); float s = m == 0. ? 0. : inversesqrt(m);
  normal = normalize(T * s * tn.x + B * s * -tn.y + nonPerturbedNormal * tn.z); }
vec4 shiftC = vec4(0.); float shiftK = 0.;                    // color shift: even rows act as colored metal, odd rows only tint reflections
if (dyed && mAdv[q].x > -.5) {
  shiftC = shiftAt(mAdv[q].x, saturate(dot(normal, normalize(vViewPosition))));
  float k = saturate(1. - dot(dyeCol, vec3(.2126, .7152, .0722)));
  if (int(mAdv[q].x + .5) % 2 == 0) { k *= 1. - gMetal; diffuseColor.rgb = mix(diffuseColor.rgb * mix(shiftC.a, 1., gMetal), shiftC.rgb, k); metalnessFactor = mix(metalnessFactor, 1., k); }   // a part that is metal already keeps its own color
  else { diffuseColor.rgb *= shiftC.a; shiftK = k; }
}
`;
// see-through materials (ice, jade, jelly): light from the far side and along the rim comes through in the material's own color
const THROUGH = `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
if (dyed && mAdv[q].z > 0.) { float thin = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.); vec3 lit = vec3(0.);
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) { lit += directionalLights[i].color * (.18 + .5 * saturate(-dot(normal, directionalLights[i].direction)) + .5 * thin) * RECIPROCAL_PI; }
  #pragma unroll_loop_end
  reflectedLight.directDiffuse += alb * lit * saturate(mAdv[q].z); }
#endif`;
function makeMaterial(u, kind = 'solid') {
  const m = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, sheen: 1, sheenRoughness: .6 });
  if (kind !== 'solid') Object.assign(m, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.defines = { ...m.defines, ['KIND_' + kind.toUpperCase()]: '' };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 gid; varying vec2 gUv; flat varying vec2 vGid;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngUv = uv; vGid = gid;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(pow(1. - clamp(gSmooth, 0., 1.), 0.72), .08, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmi;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor = alb * gFuzz * .8; material.sheenRoughness = .6;\nmaterial.specularColor = mix(material.specularColor, shiftC.rgb, shiftK); material.specularColorBlended = mix(material.specularColorBlended, shiftC.rgb, shiftK);')
      .replace('#include <lights_fragment_end>', THROUGH)
      .replace('#include <aomap_fragment>', `float ao = stk.r; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= clamp(pow(saturate(dot(normal, normalize(vViewPosition))) + ao, 1.5) - 1. + ao, 0., 1.);`);
  };
  return m;
}

/* ---------- dyes: locked colors, then the shader, then the item's own colors ---------- */
async function readDyes(piece, shader) {                       // the new uniform values; nothing on screen changes until they are all here
  const it = piece.item, [own, sh] = await Promise.all([gearFile(it.gear), shader && gearFile(shader.gear)]);
  const tiles = new Map(piece.tiles);
  if (shader) for (const t of await Promise.all(shader.tex.map(texFile))) for (const [k, v] of t) if (!tiles.has(k)) tiles.set(k, v);
  const find = (gear, hash) => hash && ['default_dyes', 'custom_dyes', 'locked_dyes'].flatMap(k => gear[k] || []).find(d => d.investment_hash === hash);
  const u = makeUniforms();
  await Promise.all(Array.from({ length: CHANNELS }, async (_, s) => {
    const d = find(own, it.locked?.[s]) || (sh && find(sh, shader.dyes?.[s])) || find(own, it.dyes?.[s]); if (!d) return;
    const p = d.material_properties;
    ['primary', 'secondary'].forEach((side, k) => {
      const i = s * 2 + k, set = (n, v) => { if (v) u[n].value[i].fromArray(v); };
      set('mTint', p[side + '_albedo_tint']); set('mWorn', p[side + '_worn_albedo_tint'] || p.worn_albedo_tint);
      set('mWear', p[side + '_wear_remap'] || p.wear_remap); set('mRough', p[side + '_roughness_remap']);
      set('mWRough', p[side + '_worn_roughness_remap'] || p.worn_roughness_remap); set('mPar', p[side + '_material_params']);
      set('mWPar', p[side + '_worn_material_parameters'] || p.worn_material_parameters); set('mAdv', p[side + '_material_advanced_params']);
      set('mEmi', p[side + '_emissive_tint_color_and_intensity_bias']);
    });
    for (const [v, t] of [[u.dTf.value[s], p.detail_diffuse_transform], [u.nTf.value[s], p.detail_normal_transform]]) {
      v.fromArray(t); if (!v.x && !v.y) v.x = v.y = 1; }   // size 0 = not set, so 1 (it would stretch one texel over the whole piece)
    const dn = d.textures?.diffuse?.name, nn = d.textures?.normal?.name;
    if (tiles.has(dn)) u.dDif.value[s] = await single(dn, tiles, true);
    if (tiles.has(nn)) u.dNor.value[s] = await single(nn, tiles, false);
  }));
  return u;
}
const DYED = ['dDif', 'dNor', 'dTf', 'nTf', 'mTint', 'mWorn', 'mWear', 'mRough', 'mWRough', 'mPar', 'mWPar', 'mAdv', 'mEmi'];

/* ---------- one armor piece ---------- */
const SKIN = new THREE.MeshStandardMaterial({ color: 0x0b0d13, roughness: .55, side: THREE.DoubleSide });   // bare hands: dark, like Bungie's mannequin
function glowOf(gear, id) {                                   // the item's own glow color, softened toward white like in the game; null when it has none
  const q = id > 5 ? 0 : id, p = gear.default_dyes?.[q >> 1]?.material_properties, c = p?.[(q & 1 ? 'secondary' : 'primary') + '_emissive_tint_color_and_intensity_bias'];
  return c && Math.max(c[0], c[1], c[2]) > .05 ? new THREE.Color(c[0], c[1], c[2]).lerp(new THREE.Color(1, 1, 1), .35) : null;
}
async function loadPiece(item, body) {
  const want = ((body === 'f' ? item.f : item.m) || item.geo.map((_, i) => i)).filter(i => item.geo[i]);
  const [geos, texs, gear] = await Promise.all([Promise.all(want.map(i => geoFile(item.geo[i]))), Promise.all(item.tex.map(texFile)), gearFile(item.gear)]);
  const tiles = new Map(); for (const t of texs) for (const [k, v] of t) tiles.set(k, v);
  const metas = geos.map(g => JSON.parse(new TextDecoder().decode(g.get('render_metadata.js'))));
  const placed = new Set(metas.flatMap(m => (m.texture_plates || []).flatMap(p => Object.values(p.plate_set).flatMap(x => (x.texture_placements || []).map(t => t.texture_tag_name)))));
  const loose = r => [...tiles.keys()].find(k => k.endsWith('_' + r) && !placed.has(k));
  const piece = { item, tiles, group: new THREE.Group(), uniforms: null }, shared = makeUniforms();
  const own = n => [...tiles.keys()].find(k => k.endsWith(n)), gd = own('_player_gloves_dif'), gn = own('_player_gloves_norm');   // the plain gloves everyone wears
  const gloves = gd && new THREE.MeshStandardMaterial({ map: await single(gd, tiles, true), normalMap: gn ? await single(gn, tiles, false) : null, roughness: .75, side: THREE.DoubleSide });
  piece.uniforms = shared; const plates = new Map();
  await Promise.all(geos.map(async (g, gi) => {
    const set = metas[gi].texture_plates?.[0]?.plate_set, u = { ...shared, gDif: { value: BLANK.diffuse }, gNor: { value: BLANK.normal }, gStk: { value: BLANK.gearstack }, gSlot: { value: BLANK.dyeslot } };
    const roles = [['diffuse', 'gDif', 0], ['normal', 'gNor', 1], ['gearstack', 'gStk', 2], ['dyeslot', 'gSlot', 3]];
    await Promise.all(roles.map(async ([role, key, n]) => {
      const p = set?.[role];
      if (p?.texture_placements?.length) {
        const k = role + p.texture_placements.map(t => t.texture_tag_name + t.position_x + ',' + t.position_y).join();
        if (!plates.has(k)) plates.set(k, atlas(p, tiles, role)); u[key].value = await plates.get(k);
      } else if (!set && loose(n)) u[key].value = await single(loose(n), tiles, n === 0, false);
    }));
    metas[gi].render_model.render_meshes.forEach((mesh, mi) => {
      const bare = !set && !loose(0), collar = p => (p.shader?.static_textures || []).some(t => t.includes('collar'));
      const add = (geo, mat, u) => { if (!geo) return; const o = new THREE.Mesh(geo, mat); if (u) o.userData.maps = [u.gDif.value, u.gNor.value, u.gStk.value, u.gSlot.value]; o.castShadow = o.receiveShadow = true; piece.group.add(o); };
      if (bare) { add(readMesh(g, mesh, mi, 0, 1, collar), SKIN); add(readMesh(g, mesh, mi, 0, 1, p => !collar(p)), gloves || SKIN); return; }
      const solid = readMesh(g, mesh, mi); add(solid, makeMaterial(u), u);
      const over = readMesh(g, mesh, mi, 1, 3);
      if (over) { const k = new THREE.Mesh(over, makeMaterial(u, 'decal')); k.receiveShadow = true; k.renderOrder = 1; k.userData.kind = 'decal'; piece.group.add(k); }
      // stage 7 (animated energy overlays) is left out on top of solid parts: the files don't say what color it is there.
      // A part with nothing else is made of light (Racer's Scarf's ribbons): drawn see-through in the item's own glow color, which shaders don't change
      const light = !solid && !over && readMesh(g, mesh, mi, 7, 8), glow = light && glowOf(gear, light.getAttribute('gid').getX(0));
      if (glow) { const k = new THREE.Mesh(light, new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: .6, depthWrite: false, side: THREE.DoubleSide })); k.renderOrder = 2; k.userData.kind = 'light'; piece.group.add(k); }
      else if (light) light.dispose();
    });
  }));
  piece.plates = await Promise.all(plates.values()); piece.gloves = gloves;
  return piece;
}

/* ---------- the look on screen ---------- */
const worn = {}, turn = {}; let body = 'm', looks = 0;
function drop(p) {
  guardian.remove(p.group); p.group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== SKIN) o.material.dispose(); } });
  p.plates.forEach(t => t.dispose());
}
function tidy() {                                             // free textures and files nothing on screen needs
  const used = new Set(), paths = new Set();
  for (const p of Object.values(worn)) {
    p.group.traverse(o => { if (o.isMesh && o.userData.maps) o.userData.maps.forEach(t => used.add(t)); });
    [...p.uniforms.dDif.value, ...p.uniforms.dNor.value, p.gloves?.map, p.gloves?.normalMap].forEach(t => used.add(t));
    for (const x of [p.item, p.shader]) if (x) { x.geo.forEach(f => paths.add(geoPath(f))); x.tex.forEach(f => paths.add(texPath(f))); paths.add(gearPath(x.gear)); }
  }
  for (const [k, v] of singles) v.then(t => { if (!used.has(t) && singles.get(k) === v) { singles.delete(k); t.dispose(); } });
  for (const k of files.keys()) if (!paths.has(k)) files.delete(k);
}
async function wear(m) {
  const n = ++looks, missing = []; let left = SLOTS.length, waiting = SLOTS.length, open; const all = new Promise(ok => { open = ok; }), arrived = () => { if (!--waiting) open(); };
  // another outfit appears all at once, so two looks never mix on screen; the first one builds up piece by piece
  const whole = Object.keys(worn).length && SLOTS.filter(s => worn[s] && worn[s].item.hash !== m.pieces[s]?.item.hash).length > 2;
  await Promise.all(SLOTS.map(async slot => {
    const want = m.pieces[slot], my = turn[slot] = (turn[slot] || 0) + 1, old = worn[slot]; let here = false; const meet = () => { if (!here) { here = true; arrived(); } return whole ? all : null; };
    try {
      if (!want) { await meet(); if (turn[slot] !== my) return; if (old) { drop(old); delete worn[slot]; } }
      else {
        const same = old && old.item.hash === want.item.hash && old.body === m.body, p = same ? old : await loadPiece(want.item, m.body);
        let u; try { u = await readDyes(p, want.shader); } catch (e) { if (!same) drop(p); throw e; }
        left--; if (n === looks && left) tell({ t: 'step', n: m.n, left }); await meet();
        if (turn[slot] !== my) { if (!same && worn[slot] !== p) drop(p); return; }
        for (const k of DYED) p.uniforms[k].value = u[k].value;
        p.shader = want.shader; p.body = m.body;
        if (!same) { if (worn[slot]) drop(worn[slot]); worn[slot] = p; guardian.add(p.group); }
      }
    } catch (e) { console.warn(e); await meet(); if (turn[slot] === my) { missing.push(slot); if (old) { drop(old); delete worn[slot]; } } }
    meet(); draw();
  }));
  if (n !== looks) return;
  renderer.render(scene, camera); tidy(); tell({ t: 'done', n: m.n, missing });
}
function snap() {                                             // small picture for the saved look, always from the front
  const w = 160, h = 240, cam = new THREE.PerspectiveCamera(24, w / h, .05, 50), [t, p] = spot('full', w / h); cam.position.copy(p); cam.lookAt(t);
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/webp', .82); fit(); renderer.render(scene, camera); return url;
}
async function read(m) {
  if (!(m.file instanceof Blob) || m.file.size > 40e6) return { ok: false, why: 'big' };
  let bmp; try { bmp = await createImageBitmap(m.file); } catch { return { ok: false, why: 'type' }; }
  if (bmp.width > 4096 || bmp.height > 4096) { const k = 4096 / Math.max(bmp.width, bmp.height); bmp = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' }); }
  try { return await readLook(bmp, m.groups); } finally { bmp.close(); }
}
addEventListener('message', async e => {
  if (e.source !== parent || e.origin !== location.origin || !e.data) return; const m = e.data;
  if (m.t === 'look') wear(m);
  if (m.t === 'view' && Object.hasOwn(VIEWS, m.v)) look(m.v);
  if (m.t === 'snap') tell({ t: 'snap', n: m.n, url: snap() });
  if (m.t === 'read') { let res; try { res = await read(m); } catch (x) { console.warn(x); res = { ok: false, why: 'net' }; } tell({ t: 'read', n: m.n, res }); }
});
// a picture dropped on the 3D view belongs to the tab
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) tell({ t: 'file', file: f }); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f) tell({ t: 'file', file: f }); });
addEventListener('keydown', e => { if (e.key === 'Escape') tell({ t: 'esc' }); });
fit(); look('full', false);
fetch('color-shift.png' + location.search).then(r => r.arrayBuffer()).then(bitmap).then(b => { const t = setup(new THREE.Texture(b), false, false); t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.NearestFilter; SHIFT.value = t; draw(); }).catch(e => console.warn(e)).finally(() => tell({ t: 'ready' }));

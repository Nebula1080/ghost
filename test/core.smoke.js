const C=require('../src/core.js'),fs=require('fs');
let defs=null; try { defs=JSON.parse(fs.readFileSync(__dirname+'/../data/defs.json','utf8')); } catch {}
const {kind,items}=C.parseDimCsv(fs.readFileSync(__dirname+'/fixtures/sample-weapons.csv','utf8'));
C.applyDefs(items, defs);
console.log(kind, items.length, items[1].id, items[1].perks.map(p=>p.n+(p.s?'*':'')).join('|'), items[0].stats, items[0].notes);
console.log('breakers', items.map(i=>[i.name,i.breaker||'-',i.ammo,i.crafted]));
items.forEach((i,k)=>{ i.rating=[82,64,null][k%3]; i.pve=i.rating; i.pvp=null; i.perkRel={}; });
console.log(items.map(i=>[i.name,i.rating,i.pve]));
const ctx=C.buildCtx(items,null,defs);
for (const q of ['is:dupe','perk:"triple tap" or perk:vorpal','stat:range>=55 -tag:junk','tier>=3','rating<70','frame:precision is:stasis','tag:none','notes:pvp','is:exotic power:>=555','handcannon','sort:power is:weapon','stat:rpm:=120',
  'is:breaker','breaker:stagger','is:shieldpiercing','is:disruption','breaker:overload','breaker:none','ammo:heavy','is:special','desc:"reload"','is:crafted']) {
  const p=C.parseQuery(q); const r=C.runQuery(p,items,ctx);
  console.log(q.padEnd(34),'→',[...r].map(([id,h])=>id.slice(-1)+':'+[...h].join(',')).join('  '), p.sort||'');
}
console.log('sort rating', C.sortItems([...items],'rating','desc').map(i=>i.id.slice(-1)));
console.log('sort ammo asc', C.sortItems([...items],'ammo','asc').map(i=>i.name+':'+i.ammo));
console.log('sort breaker asc', C.sortItems([...items],'breaker','asc').map(i=>i.name+':'+(i.breaker||'-')));
console.log('group breaker', items.map(i=>C.groupKey(i,'breaker')), C.groupOrder('ammo','Heavy'));
console.log(C.toCSV(['Id','Hash','Tag','Notes'],[{Id:'1',Hash:'2',Tag:'keep',Notes:'a, "b"'}]));
// readable source names (DIM keys run words together); unknown keys keep the key, capitalised; search still matches
{ const ok = C.sourceName('monumentoftriumph') === 'Monument of Triumph' && C.sourceName('lastwish') === 'Last Wish' && C.sourceName('zzkey') === 'Zzkey' && C.sourceName('') === '';
  const it = { id: '9', kind: 'weapon', name: 'x', source: 'lastwish', perks: [], stats: {} };
  const hit = C.runQuery(C.parseQuery('source:"last wish"'), [it], {}).size === 1 && C.groupKey(it, 'source') === 'Last Wish';
  if (!ok || !hit) { console.error('FAIL sourceName'); process.exit(1); } console.log('sourceName ok'); }

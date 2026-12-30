/* Generate a build: what a player types -> what Ghost understood (reader) -> builds from the vault (generate).
   No AI and no service: a word list with player language, read longest phrase first. Pure logic, no DOM; also loaded by Node tests.

   A chip is one understood thing: {k kind, id, l label, neg: leave it out, p: 1.5 high / 0.4 low priority}
     theme  what the build is about: t = {glossary term: weight}, one = needs one of these subclass pieces, st = stats that matter
     must   a named piece (a pin id, see Core.pinOf)    cls / el / wtype / content / size / role / pvp
     range  long / mid / close / any    dmg  burst (first seconds) / total    champ  a breaker, or any
   Word meanings the user set (2026-12-30, binding): "high / max / most X" puts X first, "low / less X" the opposite; "ability regen" is
   grenade, melee and class ability, never the Super; "output" means nothing by itself, only the word before it counts; "melee focused" is
   the melee ability, "full melee" is melee in every slot. test/describe.test.js holds them. */
const Describe = (() => {
  function makeReader(LEX){
  const nz=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’']/g,'').replace(/[^a-z0-9.%+]+/g,' ').replace(/\.(?=\s|$)/g,' ').trim();
  const W=[];const add=(words,c)=>{for(const w of typeof words==='string'&&words.includes('|')?words.split('|'):[].concat(words)){const k=nz(w);if(k.length>1)W.push([k,c])}};
  const th=(id,l,t,words,x)=>add(words,{k:'theme',id,l,t,...x});
  // ---- themes: player language -> glossary terms. st = stats that matter for it
  th('turret','Turrets',{ionicsentry:14,stasisturret:14,healingturret:10,hellion:10},'turret|turrets|sentry|sentries|buddy|buddies|set and forget|pet|pets|summon|summons|summoner|minion master',{one:['ionicsentry','bleakwatcher','hellion']});
  th('melee','Melee',{melee:10,poweredmelee:12,meleeenergy:10,meleedamage:12,combinationblow:8,knockout:6},'melee|melees|punch|punches|punching|punchy|fists|fist|brawler|brawling|fisting|melee damage|melee regen|melee energy regen|melee uptime|melee build|melee focused|melee focus|melee ability|melee abilities|powered melee|melee spam|slap|slapping|beat things up|bonk hammer',{st:['Melee']});
  th('knife','Knives',{melee:10,poweredmelee:12,meleeenergy:10},'knife|knives|throwing knife|throwing knives|knife build',{one:['weightedthrowingknife','lightweightknife','proximityexplosiveknife','knifetrick'],st:['Melee']});
  th('grenade','Grenades',{grenade:12,grenadeenergy:12,prismaticgrenade:4},'grenade|grenades|nade|nades|grenade spam|nade spam|grenade damage|grenade regen|grenade energy regen|more grenades|grenade uptime|grenade build|grenadier',{st:['Grenade']});
  th('regen','Fast ability regen',{grenadeenergy:12,meleeenergy:12,classenergy:12},'throw abilities|throwing abilities|abilities nonstop|ability|abilities|ability regen|ability regeneration|ability energy|ability energy regen|ability recharge|ability uptime|ability spam|spam abilities|spamming abilities|ability build|ability focused|ability loop|ability cooldown|ability cooldowns|low cooldown|low cooldowns|short cooldown|short cooldowns|lower cooldowns|cooldown|cooldowns|cooldown reduction|cdr|regen|regenerate|regenerates|regeneration|recharge|recharges|energy regen|abilities back|abilities up|abilities always up|infinite abilities|endless abilities|refund|refunds',{st:['Grenade','Melee','Class']});
  th('classab','Class ability often',{classenergy:14,classability:8},'class ability|class abilities|class ability regen|rift|rifts|dodge|dodges|dodging|barricade|barricades|rift regen|dodge regen|barricade regen|wall|walls',{st:['Class']});
  th('tanky','Hard to kill',{damageresistance:10,restoration:8,wovenmail:8,frostarmor:8,overshield:8,devour:7,healing:6,cure:5},'alive|stay alive|stays alive|staying alive|keep me alive|keeps me alive|keep myself alive|survive|survives|surviving|survivor|survivability|survivable|survival|tanky|tank|tankiness|tanking|unkillable|unkillability|immortal|immortality|invincible|invulnerable|god mode|never die|never dies|never dying|not die|not dying|dont die|cant die|dont want to die|wont die|without dying|hard to kill|durable|durability|sturdy|beefy|bulky|resilient|resilience|defensive|defense|defence|damage reduction|damage resist|damage resistance|resistance|resist|dr|take less damage|less damage taken|low damage taken|take hits|soak damage|face tank|facetank|safe|safety|safely|tough|toughness|squishy',{st:['Health','Class']});
  th('heal','Heals itself',{healing:10,restoration:10,cure:10,devour:10,orbofpower:3},'heal|heals|healing|self heal|self heals|self healing|heal myself|heals me|heal me|health regen|health regeneration|regen health|health back|sustain|lifesteal|life steal|recovery|recover|health',{st:['Health']});
  th('shield','Shields',{overshield:12,overshieldgeneric:12,frostarmor:8,wovenmail:6,frontalshield:8},'shield|shields|shielding|overshield|overshields|armor up',{st:['Class']});
  th('healteam','Help the team',{healallies:14,healing:8,cure:8,restoration:6},'heal my team|healing my team|heals my team|heal the team|heal team|team heal|team healing|heal others|heal allies|healing allies|heal teammates|heal my friends|healer|medic|support|supportive|support build|support my team|keep my team alive|keep the team alive|keep teammates alive|keep my teammates alive|keep my friends alive|keep everyone alive|keep us alive|keeps my team alive|keeps the team alive|keeps everyone alive|keeps us alive|keeps teammates alive|keeps my teammates alive|keeping everyone alive|keeping my team alive|keeping us alive|revive|revives|reviving|rez|res|revive teammates|revives teammates|protect|protects|protect my team|protects my team|help my team|help the team|team support|carry');
  th('buff','Buff the damage',{radiant:12,weapondamage:12,weaponsurge:8,superdamage:4},'buff|buffs|buffing|damage buff|damage buffs|empower|empowering|weapon buff|damage boost|boost damage|more damage for my team');
  th('debuff','Weaken enemies',{weaken:14},'debuff|debuffs|debuffing|tether|tethers|weaken bosses|make them weaker');
  th('control','Hold enemies in place',{suspend:12,freeze:12,slow:8,blind:10,suppress:8,disorient:4},'control|crowd control|cc|lock down|lockdown|lock enemies down|hold enemies|stop enemies|shut down|shutdown|disable|disables|cant fight back|cant shoot back|cant move|hard cc|control the room|control build');
  th('explode','Explosions',{ignition:10,volatile:10,shatter:6},'explode|explodes|exploding|explosion|explosions|explosive|boom|booms|blow up|blow things up|blow stuff up|blows up|chain explosions|chain reaction|chain reactions|kaboom|bombs|bomb');
  th('freeze','Freeze',{freeze:12,slow:6,shatter:8,stasiscrystal:5},'freeze|freezes|freezing|frozen|ice|icy|frost|cold');
  th('ignition','Ignitions',{ignition:12,scorch:8},'ignition|ignitions|ignite|ignites|burn|burns|burning|fire|fiery|flames|flame|on fire|set things on fire|scorching');
  th('jolt','Jolt',{jolt:12,boltcharge:5,ionictrace:4},'jolt|jolts|jolting|lightning|chain lightning|electric|electricity|shock|shocking|zap|zapping|thunder');
  th('suspend','Suspend',{suspend:14},'suspend|suspends|suspending|hang');
  th('invis','Invisibility',{invisibility:14},'invis|invisible|invisibility|stealth|stealthy|cloak|sneaky|ninja|assassin|go invis|smoke|smokes');
  th('devour','Devour',{devour:14},'devour');
  th('threadling','Threadlings',{threadling:14,perchedthreadling:10},'threadling|threadlings|minions|bugs|green bugs|critters|swarm');
  th('volatile','Volatile',{volatile:14,volatilerounds:10},'volatile|volatile rounds');
  th('super','Super often',{superenergy:14,superdamage:8,orbofpower:4},'super|supers|super fast|super spam|super regen|super energy|super uptime|super build|super back|super damage|super cooldown|ult|ults|ultimate|ultimates|multiple supers|spam super|spam supers',{st:['Super']});
  th('weapons','Weapons first',{weapondamage:12,radiant:8,weaponsurge:10,reloadspeed:5},'just shoot|just want to shoot|gun build|guns|gun|gunplay|gunslinging|weapon|weapons|weapon build|weapon focused|weapon damage|weapon based|shoot|shooting|shooter|bullets|gun damage',{st:['Weapons']});
  th('reload','Fast reloads',{reloadspeed:14,reload:12,handling:6},'reload|reloads|reloading|fast reload|fast reloads|reload speed|never reload|auto reload|handling',{st:['Weapons']});
  th('ammo','More ammo',{ammobrick:16},'ammo|heavy ammo|special ammo|ammo generation|ammo economy|infinite ammo|unlimited ammo|never run out of ammo|lots of ammo|ammo finder|bricks');
  th('move','Moves fast',{speedbooster:12,amplified:8,movement:6,airborne:3,sprinting:6,sliding:5,grapple:5},'mobility|mobile|speed|speedy|movement|agile|agility|moving|zoomy|zoomies|run fast|move fast|moving fast|moves fast|fast movement|quick on my feet|speedrun|speed run|speedrunning|speedster|slide|sliding|sprint|sprinting');
  th('air','In the air',{airborne:14,airborneeffectiveness:8,heatrises:12},'air|airborne|in the air|fly|flying|flies|floating|float|aerial|mid air|glide|hover');
  th('orbs','Orbs of Power',{orbofpower:14},'orbs|orb|orb generation|orbs of power|make orbs');
  th('finish','Finishers',{finisher:14},'finisher|finishers|finishing');
  th('simple','Easy to play',{},'easy|easier|simple|lazy|relaxed|relaxing|chill|beginner|beginner friendly|new player|noob|casual|brain off|braindead|brain dead|brainless|mindless|no brain|afk|low effort|no effort|minimal effort|low skill|comfy|comfortable|forgiving|consistent|reliable|easy to play|easy to use|straightforward',{easy:1});
  add('high health|max health|lots of health',{k:'theme',id:'tanky',l:'Hard to kill',t:W.find(w=>w[0]==='alive')[1].t,st:['Health','Class'],p:1.5});
  th('fullmelee','Melee in every slot',{melee:10,poweredmelee:12,meleeenergy:10,meleedamage:14,combinationblow:8,knockout:8,glaive:8,sword:8},'full melee|fully melee|all melee|pure melee|only melee|melee only|entirely melee|completely melee|full on melee|full melee build|melee everything|everything melee|total melee|nothing but melee',{st:['Melee'],wt:['Sword','Glaive'],near:1});
  th('grapple','Grapple melee',{grapplemelee:14,grapple:10,grappletangle:6},'spiderman|spider man|spidey|tarzan|webslinger|web slinger|web slinging|grapple|grapples|grappling|grapple melee|grapple melees|grapple punch|swing around|swinging|grappling hook',{one:['grapple'],st:['Grenade','Melee']});
  // ---- damage: burst = most of it in the first seconds, total = the whole damage phase
  add('burst|burst damage|burst dps|burst window|bursty|nuke|nukes|nuking|one shot|one shots|oneshot|oneshots|one tap|one phase|delete|deletes|deleting|melt|melts|melting|front loaded|quick damage|fast damage|instant damage|big hits|big hit|alpha strike|huge hits|obliterate|vaporize',{k:'dmg',id:'burst',l:'Burst damage'});
  add('damage|dmg|total damage|damage per second|overall damage|sustained|sustained damage|sustained dps|long dps|deal damage|deals damage|dealing damage|do damage|does damage|hit hard|hits hard|hard hitting|big damage|big numbers|dps|pure damage|raw damage|damage dealer|offense|offensive|dps build|damage build|glass cannon|kill fast|kills fast|kill stuff fast|kill things fast|lethal|lethality|firepower',{k:'dmg',id:'total',l:'Total damage'});
  // ---- range: bands from the ADS damage falloff distances in Aegis's Archetypes tab
  add('range|ranged|range play|range build|long range|longrange|from range|at range|from a distance|distance|at a distance|long distance|from afar|afar|far|far away|from far away|safe distance|keep my distance|keep distance|stay back|staying back|hang back|sit back|backline|back line|from the back|snipe|sniping|marksman|sniper build|across the map|out of reach',{k:'range',id:'long',l:'Long range'});
  add('mid range|midrange|medium range|mid|mid distance|middle range|medium distance',{k:'range',id:'mid',l:'Mid range'});
  add('close range|closerange|close|short range|shortrange|close quarters|close combat|cqc|up close|up close and personal|in your face|in their face|in their faces|point blank|aggressive|aggro|rushdown|rush|rushing|frontline|front line|hand to hand|shotgun range',{k:'range',id:'close',l:'Close range'});
  add('any range|all ranges|every range|versatile|all rounder|all round|allround|well rounded|do it all|jack of all trades|flexible|balanced|general|generalist|general purpose|all purpose|everyday|daily driver',{k:'range',id:'any',l:'Works at every range'});
  // ---- champions
  add('stun|stuns|stunning|champion|champions|champ|champs|stun champions|champion stun|stun champs|champion killer',{k:'champ',id:'any',l:'Stuns champions'});
  add('barrier|barriers|anti barrier|antibarrier|barrier champions|barrier champs|shield piercing',{k:'champ',id:'Shield Piercing',l:'Stuns Barrier champions'});
  add('overload|overloads|overload champions|overload champs',{k:'champ',id:'Disruption',l:'Stuns Overload champions'});
  add('unstoppable|unstoppables|unstop|unstops|unstoppable champions|unstoppable champs',{k:'champ',id:'Stagger',l:'Stuns Unstoppable champions'});
  // ---- names players use for a class + subclass + Super at once
  const cls=(c,l)=>({k:'cls',id:c,l}),EL={solar:'Solar',arc:'Arc',void:'Void',stasis:'Stasis',strand:'Strand',prism:'Prismatic'},el=e=>({k:'el',id:e,l:EL[e]}),CL={titan:'Titan',hunter:'Hunter',warlock:'Warlock'};
  const both=(w,c,e,...p)=>add(w,{multi:[...(c?[cls(c,CL[c])]:[]),...(e?[el(e)]:[]),...p.map(([l,id])=>({k:'must',id:'sub:'+id,l}))]});
  both('well lock|welllock|well locks|well warlock|well warlocks|well|well of radiance|well build|well bot|solar well|wellock','warlock','solar',['Well of Radiance','wellofradiance']);
  both('bubble|bubble titan|bubbles|ward titan|ward of dawn','titan','void',['Ward of Dawn','wardofdawn']);
  both('nova|nova lock|nova warlock|nova bomb|nova bombs','warlock',null,['Nova Bomb: Cataclysm','novabombcataclysm']);
  both('tcrash|t crash|thundercrash|thunder crash|thundercrash titan|missile titan|cuirass titan','titan',null,['Thundercrash','thundercrash']);
  both('tether hunter|shadowshot|tether super','hunter',null,['Shadowshot: Deadfall','shadowshotdeadfall']);
  both('golden gun|goldie|golden gun hunter|gg hunter','hunter',null,['Golden Gun: Marksman','goldengunmarksman']);
  both('celestial|celestial hunter|celestial golden gun','hunter','solar',['Golden Gun: Marksman','goldengunmarksman'],['Celestial Nighthawk','x']);
  both('blade barrage','hunter','solar',['Blade Barrage','bladebarrage']);both('needlestorm|needle storm|needle warlock','warlock',null,['Needlestorm','needlestorm']);
  both('chaos reach|laser warlock|kamehameha','warlock','arc',['Chaos Reach','chaosreach']);both('palpatine|emperor palpatine|darth sidious|sith|unlimited power|force lightning|stormtrance|storm trance|stormtrance warlock','warlock',null,['Stormtrance','stormtrance']);both('song of flame|songflame','warlock',null,['Song of Flame','songofflame']);
  both('hammer titan|hammers titan','titan','solar',['Hammer of Sol','hammerofsol']);both('bonk|bonk titan|throwing hammer','titan','solar');both('banner titan','titan','strand');
  for(const[n,c,e]of[['dawnblade','warlock','solar'],['voidwalker','warlock','void'],['stormcaller','warlock','arc'],['shadebinder','warlock','stasis'],['broodweaver','warlock','strand'],['sunbreaker','titan','solar'],['sentinel','titan','void'],['striker','titan','arc'],['behemoth','titan','stasis'],['berserker','titan','strand'],['gunslinger','hunter','solar'],['nightstalker','hunter','void'],['arcstrider','hunter','arc'],['revenant','hunter','stasis'],['threadrunner','hunter','strand']])both([n,n+'s'],c,e);
  for(const[c,w]of[['titan','titan|titans'],['hunter','hunter|hunters'],['warlock','warlock|warlocks|lock|locks|wizard']])add(w,cls(c,CL[c]));
  for(const[e,w]of[['solar','solar|solar build'],['arc','arc|arc build'],['void','void|void build'],['stasis','stasis|stasis build'],['strand','strand|strand build'],['prism','prismatic|prism|prismatic build']])add(w,el(e));
  // ---- weapons
  for(const[t,w]of[['Sword','sword'],['Rocket Launcher','rocket launcher|rocket'],['Machine Gun','machine gun|machinegun|lmg|mg'],['Linear Fusion Rifle','linear fusion rifle|linear fusion|linear|lfr'],['Fusion Rifle','fusion rifle|fusion'],['Grenade Launcher','grenade launcher|gl|hgl|nade launcher|noob tube'],['Sniper Rifle','sniper rifle|sniper'],['Shotgun','shotgun|shotty|shottie'],['Trace Rifle','trace rifle|trace|laser|laser beam|laser rifle|laser gun|beam'],['Glaive','glaive'],['Combat Bow','combat bow|bow'],['Hand Cannon','hand cannon|handcannon|hc|handie'],['Auto Rifle','auto rifle|auto'],['Pulse Rifle','pulse rifle|pulse'],['Scout Rifle','scout rifle|scout'],['Submachine Gun','submachine gun|smg|sub machine gun'],['Sidearm','sidearm']])add(w.split('|').flatMap(x=>[x,x+'s']),{k:'wtype',id:t,l:t+'s'});
  // ---- content, team, purpose
  const ct=(id,l,size,role,w)=>add(w,{k:'content',id,l,size,role});
  ct('raid','Raid','','boss','raid|raids|raiding|day one|contest|contest mode|master raid|last wish|garden of salvation|deep stone crypt|dsc|vault of glass|vog|vow of the disciple|kings fall|root of nightmares|crotas end|salvations edge|desert perpetual');
  ct('dungeon','Dungeon','3','','dungeon|dungeons|master dungeon|shattered throne|pit of heresy|prophecy|grasp of avarice|spire of the watcher|ghosts of the deep|warlords ruin|vespers host|sundered doctrine|equilibrium');
  ct('pinnacle','Pinnacle Ops','3','surv','pinnacle|pinnacle ops|gm|gms|grandmaster|grandmasters|grand master|nightfall|nightfalls|endgame|end game|high end content|hard content|harder content|difficult content|high level content|hardest content|toughest content|conquest|conquests|ultimatum|master|grandmaster nightfall');
  ct('fireteam','Fireteam Ops','3','clear','fireteam ops|strike|strikes|exotic mission|exotic missions|battleground|battlegrounds|onslaught|vanguard|vanguard ops|seasonal activity|seasonal activities');ct('arena','Arena Ops','','clear','arena ops|arena');
  ct('solo','Solo Ops','1','surv','solo ops|lost sector|lost sectors|legend lost sector|master lost sector');ct('world','Open world','1','clear','open world|patrol|patrols|public event|public events|roaming|campaign|legendary campaign|story|story missions|destinations|bounties');
  add('solo|soloing|alone|by myself|on my own|solo player|one player|single player',{k:'size',id:'1',l:'Playing solo'});
  add('duo|trio|small team|three players|3 players|3 man|three man|two players|fireteam|with a friend|with two friends',{k:'size',id:'3',l:'Small team'});add('six players|6 players|6 man|six man|full team',{k:'size',id:'',l:'Team of six'});
  const rl=(id,l,w)=>add(w,{k:'role',id,l});
  rl('boss','Boss damage','boss|bosses|boss damage|boss dps|boss killer|boss killing|boss melting|boss phase|damage phase|dps phase|big enemies|majors|ultras|tormentors');
  rl('clear','Add clear','add clear|adclear|addclear|ad clear|add clearing|ad clearing|adds|ads|add|mob|mobs|clear adds|clearing adds|clear ads|kill adds|clear rooms|clear a room|clearing rooms|clear the room|room clear|clear|clearing|trash|trash mobs|red bars|redbars|red bar|horde|hordes|crowd|crowds|groups|big groups|packs|waves|swarms|everything dies|kill everything|wipe rooms|aoe|area damage|splash|splash damage|farm|farming|grind|grinding|bounty');
  rl('mech','Mechanics','mechanics|mechanic|run mechanics|do mechanics|ad hoc roles|runner|relic');
  add('pvp|crucible|trials|trials of osiris|iron banner|gambit|competitive|comp|control pvp|6v6|3v3',{k:'pvp',id:'pvp',l:'PvP'});
  // ---- glossary terms and every piece name, then the short names players use for exotics
  for(const[l,id,aka]of LEX.terms)add([l,...aka],{k:'theme',id,l,t:{[id]:12}});
  const P=new Map();for(const[n,id,c,e]of LEX.pieces){const x={k:'must',id,l:n,cls:c,els:e};add([n],x);if(!P.has(nz(n)))P.set(nz(n),x)}
  for(const[w,n]of[['gally|gjally|ghorn|g horn','Gjallarhorn'],['izi|izzy|izanagi|izanagis','Izanagi’s Burden'],['wither','Witherhoard'],['1k|1k voices|one k voices','One Thousand Voices'],['tlord|t lord','Thunderlord'],['outbreak','Outbreak Perfected'],['whisper','Whisper of the Worm'],['sleeper','Sleeper Simulant'],['div','Divinity'],['tractor','Tractor Cannon'],['levi breath|leviathans|leviathan','Leviathan’s Breath'],['hierarchy|hon','Hierarchy of Needs'],['mida','MIDA Multi-Tool'],['lament','The Lament'],['acrius','Legend of Acrius'],['ace','Ace of Spades'],['mountaintop','The Mountaintop'],['trinity','Trinity Ghoul'],['osteo','Osteo Striga'],['xeno','Xenophage'],['dmt','Dead Man’s Tale'],['navigator','The Navigator'],['chaperone','The Chaperone'],['queenbreaker','The Queenbreaker'],['monarque','Le Monarque'],['choir','Choir of One'],['vex mythoclast|mythoclast','Vex Mythoclast'],
   ['cuirass','Cuirass of the Falling Star'],['synthos|synthoceps','Synthoceps'],['hoil|heart of inmost','Heart of Inmost Light'],['nighthawk','Celestial Nighthawk'],['starfire','Starfire Protocol'],['geomags','Geomag Stabilizers'],['nezarecs|nez sin','Nezarec’s Sin'],['contraverse','Contraverse Hold'],['getaway','Getaway Artist'],['skull of dire|dire ahamkara','Skull of Dire Ahamkara'],['phoenix','Phoenix Protocol'],['speakers','Speaker’s Sight'],['necrotics|necrotic','Necrotic Grip'],['osmio|osmiomancy','Osmiomancy Gloves'],['lunas|lunafactions','Lunafaction Boots'],['assemblers','Boots of the Assembler'],['transversives','Transversive Steps'],['cowl','Assassin’s Cowl'],['gyrfalcon|gyrfalcons','Gyrfalcon’s Hauberk'],['orpheus','Orpheus Rig'],['star eaters|star eater','Star-Eater Scales'],['galanor','Shards of Galanor'],['caliban|calibans','Caliban’s Hand'],['loreley','Loreley Splendor Helm'],['pyrogale|pyrogales','Pyrogale Gauntlets'],['skullfort','An Insurmountable Skullfort'],['wormgod','Wormgod Caress'],['hoarfrost','Hoarfrost-Z'],['verity|veritys','Verity’s Brow'],['stag','The Stag'],['liars','Liar’s Handshake'],['spine|ahamkaras spine','Young Ahamkara’s Spine']]){const x=P.get(nz(n));if(x)add(w,x)}
  W.sort((a,b)=>b[0].length-a[0].length);const by=new Map();for(const[w,c]of W)if(!by.has(w))by.set(w,c);
  // "x" marks a must-have named by its label only
  for(const c of by.values())if(c.multi)c.multi=c.multi.map(m=>m.id==='sub:x'?P.get(nz(m.l)):m).filter(Boolean);
  const MAX=Math.max(...[...by.keys()].map(w=>w.split(' ').length)),KEYS=[...by.keys()].filter(w=>w.length>4&&!w.includes(' '));
  const S=s=>new Set(s.split(' '));
  const HIGH=S('high higher highest max maxed maxing maximum maximize maximise maximal maximized most more lots lot tons ton loads plenty massive huge insane crazy extreme extremely super-high strong stronger strongest very really heavily great big bigger biggest full best top peak ultimate enormous absurd ridiculous serious excellent amazing prioritize prioritise prioritizing prioritising priority mainly mostly primarily especially focus focused focusing focuses emphasis emphasize fast faster fastest quick quicker quickly rapid constant constantly nonstop permanent endless infinite unlimited always important importantly good better increased increase boost boosted heavy');
  const LOW=S('low lower lowest less lesser least minimal minimum min little slight slightly weak weaker reduced reduce small smaller tiny modest secondary bit touch some decent moderate okay fewer');
  const NEG=S('no without avoid not except minus hate zero never nothing dont isnt excluding exclude skip ditch');
  const OVER=S('over above before'),STOP=S('a an and or the that this these those with for to of in on i im ive id me we our us it its is are be been being can could do does doing done make makes making made maker build builds loadout loadouts setup setups want wants wanting would should will like likes some something someone somehow all any every everything everyone each as many much enough possible just please who which when where while what how why from into at by up down out off so if then than have has had having use uses using used get gets getting got give gives giving let lets letting throw throws throwing spam spamming keep keeps keeping stay stays staying need needs needing must also too them they their theyre you your youre my mine myself enemies enemy target targets thing things stuff play plays playing playstyle style way run runs running fight fights fighting go goes going based around about people friends friend teammates teammate team group party whole entire already still even only own personal kind sort type overall help helps helping work works working good great best nice cool fun awesome sick op broken meta favorite favourite new old exotic exotics armor gear perk perks destiny game guardian pve activity activities content mode ability-wise time times between during after again back able try trying find feel feels feeling looking look see know think maybe kinda sort-of basically literally actually lol pls thx thanks hi hey hello ghost generate create give bring brings put take takes kill kills killing killer shot shots die dies dead one two three lot focus well-rounded rather instead other others another while through across level able there here end amount amounts number numbers levels mode care against often moment moments long hard big always easily whenever wherever anything anyone someone whatever really quite pretty both either because since want wanna gonna gotta trying hoping hope wish wishing love loves enjoy enjoys prefer prefers preferably ideally mix combo combine combined combination paired pair pairs alongside plus also along main version variant type types style styles certain specific different new current currently right now today season patch update equipped equip owned own vault inventory item items slot slots stat stats piece pieces option options idea ideas suggestion suggest recommend recommended recommendation please role roles job purpose content activity situation situations encounter encounters room rooms area areas level kinda sorta actual truly simply entirely completely totally fully nearly almost mean means meaning called named allow allows allowing able ensure making sure course happen happens become becomes turn turns turning into onto off per run uptime backstab everywhere'.replace(/-/g,'')+' high-value');
  // one typo in a word of 5+ letters, two in 9+
  const dist=(a,b,m)=>{if(Math.abs(a.length-b.length)>m)return 9;let p2,p=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){const r=[i];for(let j=1;j<=b.length;j++){r[j]=Math.min(p[j]+1,r[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])r[j]=Math.min(r[j],p2[j-2]+1)}p2=p;p=r}return p[b.length]};
  const typo=w=>{if(w.length<5)return;const m=w.length>8?2:1;let b,bd=9;for(const k of KEYS){if(k[0]!==w[0])continue;const d=dist(w,k,m);if(d<=m&&d<bd){b=k;bd=d}}return b&&by.get(b)};
  const NEGK=S('wtype must theme el cls range dmg role champ content');
  return text=>{const chips=[],unk=[];let last=null,what=false;
   const put=(c,neg,p)=>{for(const m of neg&&c.multi?.some(m=>m.k==='must')?c.multi.filter(m=>m.k==='must'):c.multi||[c]){const n=neg&&NEGK.has(m.k),o=chips.find(x=>x.k===m.k&&x.id===m.id);if(o){if(p)o.p=p;last=o;continue}const x={...m,neg:n};if(p&&!n&&!m.p&&['theme','dmg','role','range','champ'].includes(m.k))x.p=p;chips.push(x);last=x}};
   text=text.replace(/\b(never|doesn.?t|don.?t|without) stop(s|ping)?\b|\bnon[- ]stop\b/gi,'constant').replace(/\bnot (only|just)\b|\bno matter\b/gi,' ');
   for(const part of text.split(/([,;!?\n]+|\.(?:\s|$))/)){const w=nz(part).split(' ').filter(Boolean);let neg=0,pr=0,prLeft=0,join=0,held=null,prev=-1,lone=false,un=false;
    const drop=()=>{if(held)unk.push(held);held=null};
    for(let i=0;i<w.length;){let hit=null,n;for(n=Math.min(MAX,w.length-i);n>0;n--){hit=by.get(w.slice(i,i+n).join(' '));if(hit)break}
     // words that are both an amount and a name count as an amount when something follows
     const t=w[i];
     if(t==='output'||t==='outputs'){if(prev!==i&&!lone){lone=!un}else if(prev===i)prev=i+1;i++;continue}
     if(!hit&&!HIGH.has(t)&&!LOW.has(t)&&!NEG.has(t)&&!OVER.has(t)&&!STOP.has(t)&&!/^\d+$/.test(t)){hit=typo(t);n=1}
     if(hit&&hit.k==='theme'&&hit.id==='weapons'&&n===1&&last&&prev===i&&(last.k==='range'||last.k==='wtype'||last.k==='el')){i++;continue}
     if(hit){lone=false;put(hit,neg>0,pr);prev=i+n;held=null;i+=n;join=pr;prLeft=0;pr=0;continue}
     if(t==='and'||t==='or'){if(join){pr=join;prLeft=2}i++;continue}
     if(OVER.has(t)&&last||((t==='instead'||t==='rather')&&last)){if(last.k!=='content')last.p=1.5;if(t==='instead'||t==='rather')neg=4;else{pr=0.4;prLeft=4}i++;if(w[i]==='of'||w[i]==='than')i++;continue}
     if(NEG.has(t)){neg=4;i++;continue}
     if(t==='but'||t==='with'){neg=0;join=0;i++;continue}
     if(neg)neg--;
     if(pr&&prLeft&&/^(focus|emphasis|priority|important)/.test(t)){i++;continue}
     if(HIGH.has(t)||LOW.has(t)){const v=HIGH.has(t)?1.5:0.4;
      if(neg&&HIGH.has(t)){pr=0.4;neg=0}else pr=v; prLeft=4;join=0;held=STOP.has(t)?null:t;
      // "survivability maxed", "damage is the most important": nothing follows, so it belongs to what came before
      if(!w.slice(i+1).some(x=>by.has(x))&&last&&last.k!=='content'&&!last.neg&&i>0&&!w.slice(i+1).some((x,j)=>by.has(w.slice(i+1+j,i+3+j).join(' ')))){if(!['cls','el','must','wtype','size','pvp'].includes(last.k)&&!last.p)last.p=pr;held=null;pr=0}
      i++;continue}
     if(prLeft&&--prLeft===0)pr=0;
     if(!STOP.has(t)&&!/^\d+$/.test(t)){unk.push(t);un=true}i++}
    if(lone){what=true;held=null}drop()}
   return{chips,unk:[...new Set(unk)],what}}}

  // ---------- the word list for this build of Ghost: glossary terms and every curated piece ----------
  const NOTERM = /stat$|^(weapon|super|melee|grenade|movement|stun|sword|bow|glaive|sidearm)$|gun$|cannon$|rifle$|launcher$/;
  const lexicon = ix => ({ terms: Object.entries(ix.t).filter(([k]) => !NOTERM.test(k)).map(([k, t]) => [t.l, k, t.aka || []]),
    pieces: Object.entries(ix.m).filter(([k]) => /^(sub|xa|xw|wp|set):/.test(k)).map(([k, m]) => [m[0], k, m[2], m[3]]) });

  // ---------- weapon ranges ----------
  // The metres where a weapon's damage starts to fall off when aiming, per type + frame: "ADS falloff Range" in Aegis's Archetypes tab.
  // He lists none for snipers, linear fusions and bows (made for distance), swords (reach) and launchers (no range of their own).
  const AE_TYPE = { 'Auto rifle': 'Auto Rifle', 'Fusion rifle': 'Fusion Rifle', 'Hand cannon': 'Hand Cannon', 'Machine gun': 'Machine Gun', 'Pulse rifle': 'Pulse Rifle', 'Scout rifle': 'Scout Rifle', SMG: 'Submachine Gun', 'Trace rifle': 'Trace Rifle' };
  const FAR = new Set(['Sniper Rifle', 'Linear Fusion Rifle', 'Combat Bow']), LOB = new Set(['Rocket Launcher', 'Grenade Launcher']);
  function ranges(ae) {
    const by = {}, all = {}, col = (ae?.arch?.cols || []).indexOf('ADS falloff Range');
    if (col >= 0) for (const r of ae.arch.rows) { const m = parseFloat(r.v[col]); if (!(m > 0)) continue; const t = AE_TYPE[r.w] || r.w; by[t + '|' + String(r.f[0] || '').toLowerCase()] = m; (all[t] ||= []).push(m); }
    // a frame he doesn't measure (exotics) takes the middle of its type
    for (const t in all) { all[t].sort((a, b) => a - b); all[t] = all[t][all[t].length >> 1]; }
    const metres = it => it.type === 'Sword' ? 3 : by[it.type + '|' + String(it.frame || '').toLowerCase().replace(/ (frame|glaive)$/, '')] ?? all[it.type] ?? null;
    const band = it => { if (FAR.has(it.type)) return 'long'; if (LOB.has(it.type)) return 'any'; const m = metres(it); return m == null ? 'any' : m < 22 ? 'close' : m < 42 ? 'mid' : 'long'; };
    // points for a weapon when a range is asked for
    const FIT = { long: { long: 14, mid: 5, close: -16, any: 4 }, mid: { mid: 14, long: 5, close: -6, any: 4 }, close: { close: 14, mid: 3, long: -12, any: 0 } };
    const fit = (r, it) => { const b = band(it); return (FIT[r]?.[b] || 0) + (r === 'long' && b === 'mid' ? Math.max(-3, Math.min(5, metres(it) - 30)) : 0); };
    const say = it => { const b = band(it); return b === 'any' ? 'no set range' : FAR.has(it.type) ? 'made for distance' : it.type === 'Sword' ? 'arm’s length' : `full damage to about ${Math.round(metres(it))} m`; };
    return { metres, band, fit, say };
  }
  // kit that only works next to an enemy: costs points in a build that plays from range
  const NEAR = new Set('lightningsurge novawarp burningmaul fistsofhavoc glacialquake spectralblades arcstaff bladefury knockout combinationblow consecration arcaneneedle synthoceps liarshandshake wormgodcaress karnsteinarmlets necroticgrip aninsurmountableskullfort ballidorsewrathweavers flechettestorm'.split(' '));

  // ---------- class + subclass: what was named, what the named pieces allow, else the classes this vault has armor for ----------
  const armorCount = (items, c) => items.filter(it => it.kind === 'armor' && Core.norm(it.equippable || '') === c).length;
  function candidates(chips, items, defs, ix) {
    const pick = (k, neg) => chips.filter(c => c.k === k && !!c.neg === neg), left = (k, all) => { const y = pick(k, false).map(c => c.id), n = new Set(pick(k, true).map(c => c.id)); return (y.length ? y : all).filter(x => !n.has(x)); };
    const pins = pick('must', false).filter(m => /^(sub|xa):/.test(m.id)), one = pick('theme', false).find(c => c.one)?.one, classes = left('cls', Object.keys(defs.sub));
    const pairs = cs => { const out = []; for (const c of cs) for (const e of left('el', Object.keys(defs.sub[c])).filter(e => defs.sub[c][e])) if (pins.every(m => Core.pinOf(m.id, c, e, defs, ix)))
      for (const pin of one ? one.map(k => 'sub:' + k).filter(id => Core.pinOf(id, c, e, defs, ix)) : [null]) out.push({ c, e, pin }); return out; };
    if (pick('cls', false).length) return pairs(classes);
    const all = pairs(classes), can = [...new Set(all.map(d => d.c))], n = Object.fromEntries(can.map(c => [c, armorCount(items, c)])), top = Math.max(0, ...Object.values(n)), rich = can.filter(c => n[c] >= Math.max(5, top / 4));
    return rich.length ? all.filter(d => rich.includes(d.c)) : all;
  }

  // ---------- chips -> what to search for ----------
  function plan(chips, items, defs, ix) {
    const norm = Core.norm, pick = (k, neg = false) => chips.filter(c => c.k === k && !!c.neg === neg), R = ranges(defs.ae);
    const themes = pick('theme'), dmg = pick('dmg')[0], rng = pick('range').find(c => c.id !== 'any'), champ = pick('champ')[0], ct = pick('content')[0], must = pick('must'), hard = !!dmg && !(dmg.p < 1);
    const role = pick('role')[0]?.id ?? (hard ? 'boss' : ct?.role ?? ''), size = pick('size')[0]?.id ?? ct?.size ?? '';
    const ask = {}; for (const c of themes) for (const [t, w] of Object.entries(c.t)) ask[t] = Math.max(ask[t] || 0, w * (c.p || 1));
    for (const c of pick('theme', true)) for (const t of Object.keys(c.t)) ask[t] = (ask[t] || 0) - 4;
    const wt = new Set(pick('wtype').map(c => c.id)), also = new Set(themes.flatMap(c => c.wt || [])), easy = themes.some(c => c.easy);
    // left out: weapon types, named items, whole ranges
    const no = [...pick('wtype', true).map(c => it => it.type === c.id), ...pick('must', true).map(c => it => norm(it.name) === norm(c.l)), ...pick('range', true).map(c => it => it.kind === 'weapon' && R.band(it) === c.id)];
    const noKit = new Set(pick('must', true).filter(c => c.id.startsWith('sub:')).map(c => norm(c.l)));
    // the stat plan leans towards what was asked for
    const sp = { ...(ix.ph.statPlan[role] || ix.ph.statPlan['']) };
    for (const c of themes) for (const k of c.st || []) { const [t, w] = sp[k] || [70, 0.4], p = c.p || 1; sp[k] = p < 1 ? [t, w * 0.5] : [Math.max(t, p > 1 ? 130 : 100), w * (p > 1 ? 1.7 : 1.3)]; }
    // Supers with a measured boss number, for damage; col = the part of a damage phase that counts
    const sups = new Map((ix.ph.fights?.setups || []).filter(s => s.all.length === 1 && typeof s.all[0] === 'string' && s.dps).map(s => [s.all[0], s])), col = dmg?.id === 'burst' ? 0 : 1;
    const rows = rng?.id === 'long' ? ['f'] : rng?.id === 'close' ? ['c'] : ['c', 'f'], cols = dmg?.id === 'burst' ? [0] : dmg ? [0, 1, 2] : [1, 2], fw = (dmg ? 12 * (dmg.p || 1) : 0) + (rng && role === 'boss' ? 8 : 0), rp = rng?.p || 1;
    const extra = ({ P, byI, fights }) => {
      let v = 0; const cnt = {}, br = new Set();
      P.forEach((p, i) => {
        if (p.g === 'mod') return; const n = norm(p.n);
        // theme: what the piece does here, less for every further piece doing the same, capped so one piece can't carry a build
        let s = 0; for (const t of new Set((byI.get(i) || []).filter(f => f.ok && !f.implicit && ask[f.e.t]).map(f => f.e.t))) { cnt[t] = (cnt[t] || 0) + 1; s += ask[t] / (1 + 0.25 * (cnt[t] - 1)); }
        v += Math.min(s, 24);
        if (rng?.id === 'long' && NEAR.has(n)) v -= 45 * rp;
        if (noKit.has(n)) v -= 80;
        if (hard && p.slot === 'super' && sups.has(n)) { const x = sups.get(n); v += 6 * (dmg.p || 1) * (rng?.id === 'long' ? x.f[col] : Math.max(x.c[col], x.f[col])); }
        if (p.g === 'weapon' && p.it) { v += (wt.has(p.it.type) ? 22 : 0) + (also.has(p.it.type) ? 16 : 0) + (rng ? R.fit(rng.id, p.it) * rp : 0);
          if (champ?.id === 'any' && p.it.breaker && !br.has(p.it.breaker)) { br.add(p.it.breaker); v += 8; } else if (champ && p.it.breaker === champ.id && !br.has(1)) { br.add(1); v += 25; } }
      });
      if (fights && (fw || easy)) { const l = rows.flatMap(r => cols.map(n => fights.cells[r][n])); v += l.reduce((n, x) => n + x.v, 0) / l.length * fw; if (easy) v -= Math.max(0, ...l.map(x => x.effort || 0)) * 8; }
      return v;
    };
    const themeOne = themes.find(c => c.one)?.one; let drafts = candidates(chips, items, defs, ix);
    // the kits that can serve the themes best come first: every aspect, fragment and ability, by the terms it works with
    const worth = {}; const kitScore = (c, e) => worth[c + e] ??= Object.entries(ix.m).filter(([k]) => k.startsWith('sub:') && Core.pinOf(k, c, e, defs, ix)).map(([k]) => [...new Set((ix.p[k] || []).map(f => f.t))].reduce((n, t) => n + Math.max(0, ask[t] || 0), 0)).sort((a, b) => b - a).slice(0, 8).reduce((n, x) => n + x, 0);
    drafts.sort((a, b) => kitScore(b.c, b.e) - kitScore(a.c, a.e)); drafts = drafts.slice(0, DRAFTS);
    return { role, size, themes, must, dmg, rng, champ, wt, ask, R, sups, rows, cols, col, one: themeOne, drafts, items: items.filter(it => !no.some(f => f(it))), cls: drafts[0]?.c || '',
      ix: { ...ix, extra, ph: { ...ix.ph, statPlan: { ...ix.ph.statPlan, [role]: sp } } } };
  }
  const DRAFTS = 6, SHOW = 3, LIMIT = 40000;

  // ---------- builds ----------
  // generator: yields {done, total} while it works, returns {res: [{b, serve: [[label, [pieces]]], miss}], lost: [named pieces the vault doesn't hold], ...}
  // Each subclass on the shortlist gets one quick Finish this build. Results that serve everything asked for win; the three shown differ in
  // subclass, else in their exotics.
  function* generate(chips, items, defs, ix, limit = LIMIT) {
    const q = plan(chips, items, defs, ix), byId = new Map(items.map(it => [it.id, it])), norm = Core.norm, t0 = Date.now(), late = x => Date.now() - t0 > limit * x;
    const isX = it => /exotic/i.test(it?.rarity || ''), exo = (o, k) => Object.values(o[k]).map(x => byId.get(x.id)).find(isX); let done = 0; const total = Math.max(q.drafts.length, SHOW);
    function* run(d, vault) {
      const b0 = { ...Core.normBuild({ cls: d.c, el: d.e, role: q.role, size: q.size }, defs), want: [...new Set([...q.must.map(m => m.id), ...(d.pin ? [d.pin] : [])])] };
      const g = Core.fillSearch(b0, vault, defs, q.ix, null, null, 1); let r = g.next(); while (!r.done) { yield { done: done + Math.min(1, r.value.done / r.value.total), total }; r = g.next(); }
      done = Math.min(total - 0.2, done + 1);
      const b = r.value.b, f = Core.fillGrade(b, defs, byId, q.ix), W = Core.W_SLOTS.map(s => byId.get(b.w[s]?.id)).filter(Boolean), does = (i, ok) => f.ev.fx.some(x => x.i === i && x.ok && !x.implicit && ok(x.e.t)), serve = [];
      const held = new Set(r.value.wanted || []), say = (l, names, soft) => serve.push([l, [...new Set(names)], !!soft]);
      if (q.rng) say(q.rng.l, W.filter(it => q.R.fit(q.rng.id, it) > 0).sort((x, y) => q.R.fit(q.rng.id, y) - q.R.fit(q.rng.id, x)).map(it => `${it.name} (${q.R.say(it)})`));
      if (q.dmg) { const c = f.fights?.cells, l = c ? q.rows.flatMap(r => q.cols.map(n => c[r][n])).filter(x => x.v >= 1).sort((x, y) => y.v - x.v) : [];
        say(q.dmg.l, [...f.pieces.filter(p => p.slot === 'super' && Math.max(q.sups.get(norm(p.n))?.c[q.col] || 0, q.sups.get(norm(p.n))?.f[q.col] || 0) >= 1).map(p => p.n), ...l.flatMap(x => [...x.by, ...x.help]).map(i => f.pieces[i]?.n).filter(Boolean)], q.dmg.p < 1); }
      const has = q.must.filter(m => held.has(m.id) || Core.pinHas(b, m.id, defs, byId)); if (has.length) say('You asked for', has.map(m => m.l));
      if (q.wt.size) say('Weapons you asked for', W.filter(it => q.wt.has(it.type)).map(it => it.name));
      if (q.champ) say('Champions', W.filter(it => q.champ.id === 'any' ? it.breaker : it.breaker === q.champ.id).map(it => `${it.name} (${it.breaker})`), q.champ.p < 1);
      let hits = 0; for (const c of q.themes) { if (c.easy) continue; const l = f.pieces.filter((p, i) => p.g !== 'mod' && p.g !== 'artifact' && does(i, t => c.t[t] >= 8)).map(p => p.n); say(c.l, l, c.p < 1); hits += Math.min(4, new Set(l).size); }
      const kit = f.pieces.filter((p, i) => p.g === 'subclass' && does(i, t => q.ask[t] >= 8)).length;
      b.want = q.must.map(m => m.id).filter(id => !held.has(id) && !Core.pinHas(b, id, defs, byId));
      return { d, b, serve: serve.map(x => x.slice(0, 2)), miss: f.jobs?.jobs.filter(j => j.need && j.state !== 'have').map(j => j.l) || [], kit, full: serve.every(x => x[1].length || x[2]), score: f.v + 6 * hits };
    }
    let all = []; for (const d of q.drafts) { if (late(1) && all.length >= SHOW) break; all.push(yield* run(d, q.items)); }
    const theme = q.themes.some(c => !c.easy), good = all.filter(r => r.full && (r.kit >= 2 || q.one || !theme || q.must.length)); if (good.length) all = good;
    all.sort((x, y) => y.score - x.score); const seen = new Set(); let out = all.filter(r => !seen.has(r.d.c + r.d.e) && seen.add(r.d.c + r.d.e)).slice(0, SHOW);
    // too few subclasses: the same ones again, without the exotics already shown (never one the user named)
    const keep = it => q.must.some(m => norm(m.l) === norm(it.name)), first = out.slice();
    for (const r0 of first) { let v = q.items, last = r0; const more = Math.ceil((SHOW - out.length) / (first.length - first.indexOf(r0)));
      for (let i = 0; i < more && out.length < SHOW && !late(1.5); i++) { const x = new Set([exo(last.b, 'a'), exo(last.b, 'w')].filter(it => it && !keep(it)).map(it => it.name)); if (!x.size) break;
        v = v.filter(it => !x.has(it.name)); last = yield* run(r0.d, v); if (last.full || out.length < 2) out.push(last); } }
    const lost = q.must.filter(m => out.length && out.every(r => r.b.want.includes(m.id))).map(m => m.l);
    return { res: out.map(({ d, kit, full, score, ...r }) => r), lost, role: q.role, size: q.size, cls: q.cls };
  }
  return { lexicon, makeReader, ranges, armorCount, candidates, plan, generate };
})();
if (typeof module !== 'undefined') { globalThis.Core = globalThis.Core || require('./core.js'); module.exports = Describe; }

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {joinFighterSources} from './lib/fighter-identity.mjs';
import {buildFighter,parseScheduledDate} from './fetch-ufc-data.ts';
import {parseOfficialRankings,assignRankings,readCurrentRankings} from './fetch-rankings.mjs';
import {divisionRoster,rankingIssues} from '../src/lib/rankings.mjs';
import {readProfileText} from './lib/fetch.mjs';
import {failedIngestions} from './verify-ingestion.mjs';
import {applyFighterEditorialFields,preserveRecordScope} from './lib/record-sanity.mjs';
import {getPeleador} from '../src/lib/peleadores.ts';
import {generarTextoComparativo} from '../src/lib/comparar.ts';
const a='1111111111111111',b='2222222222222222';
const rows=[{FIGHTER:'Bruno Silva',HEIGHT:`5' 4"`,WEIGHT:'125 lbs.',REACH:'65"',STANCE:'Orthodox',DOB:'Mar 16, 1990',URL:'http://ufcstats.com/fighter-details/'+a},{FIGHTER:'Bruno Silva',HEIGHT:`6' 0"`,WEIGHT:'185 lbs.',REACH:'74"',STANCE:'Orthodox',DOB:'Jul 13, 1989',URL:'http://ufcstats.com/fighter-details/'+b}];
test('same-name athletes retain separate identities, measures, corners and results',()=>{
 const data=joinFighterSources(rows,[{FIRST:'Bruno',LAST:'Silva',NICKNAME:'Bulldog',URL:rows[0].URL},{FIRST:'Bruno',LAST:'Silva',NICKNAME:'Blindado',URL:rows[1].URL}],[{BOUT:'Bruno Silva vs. A Rival',EVENT:'A',OUTCOME:'W/L',URL:'fight-a',WEIGHTCLASS:'Flyweight'},{BOUT:'B Rival vs. Bruno Silva',EVENT:'B',OUTCOME:'W/L',URL:'fight-b',WEIGHTCLASS:'Middleweight'}],new Map([['A','2026-01-01'],['B','2026-01-02']]),{profiles:{[a]:{slug:'bruno-silva'},[b]:{slug:'bruno-silva-blindado'}},fights:{'fight-a':[a,null],'fight-b':[null,b]}});
 assert.equal(data.profiles.length,2);assert.equal(data.history.get(a)[0].result,'W');assert.equal(data.history.get(b)[0].result,'L');
 const csv:any={...data,fightsByFighter:data.history};const previous=new Map([['bruno-silva',{slug:'bruno-silva',name:'Bruno Silva',rank:'7',div:'Flyweight',ufcStatsId:a}]]);
 const f=buildFighter(data.profiles[0],csv,previous as any),other=buildFighter(data.profiles[1],csv,previous as any);
 assert.equal(f.ufcRec,'1-0-0');assert.equal(other.ufcRec,'0-1-0');assert.equal(f.height,`5' 4"`);assert.equal(other.weight,'185 lbs');assert.equal(f.nick,'Bulldog');assert.equal(other.nick,'Blindado');assert.equal(f.rank,'7');assert.equal(other.rank,undefined);
});
test('unresolved homonyms cannot be merged and source failure blocks publication',()=>{
 const data=joinFighterSources(rows,[],[{BOUT:'Bruno Silva vs. Rival',EVENT:'A',OUTCOME:'W/L',URL:'unknown'}],new Map(),{profiles:{[a]:{slug:'bruno-silva'},[b]:{slug:'bruno-silva-blindado'}},fights:{}});
 assert.equal(data.history.get(a).length,0);assert.equal(data.history.get(b).length,0);assert.equal(data.unresolved.get(a),1);
 const steps=Object.fromEntries(['identities','base','rankings','records','details','history','images'].map(k=>[k,{outcome:'success'}]));
 assert.deepEqual(failedIngestions(steps),[]);steps.rankings.outcome='failure';assert.deepEqual(failedIngestions(steps),['rankings']);
});
test('record lookup retries a transient outage once and respects rate limits',async()=>{
 const pause=async()=>{};
 let attempts=0;
 const transient=()=>{attempts++;throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}})};
 assert.equal(await readProfileText('url',{},async()=>attempts?{text:async()=>'ok'}:transient(),pause),'ok');
 attempts=0;
 await assert.rejects(readProfileText('url',{},transient,pause),/fetch failed/);
 assert.equal(attempts,2);
 attempts=0;
 await assert.rejects(readProfileText('url',{},async()=>{attempts++;throw Object.assign(new Error('stop'),{status:429})},pause),/stop/);
 assert.equal(attempts,1);
});
test('only complete calendar dates can become scheduled events',()=>{
 for(const raw of ['2027','Jan 2027','TBD','February 30, 2027','2027-02-29'])assert.equal(parseScheduledDate(raw),null);
 for(const raw of ['Jan 16, 2027','January 16, 2027','2027-01-16'])assert.equal(parseScheduledDate(raw)?.date,'2027-01-16');
});
test('ranking importer reads only the visible current block and refuses missing divisions',async()=>{
 const divisions=['Peso mosca','Peso gallo','Peso pluma','Ligero','Peso welter','Peso medio','Peso semipesado','De peso pesado','Peso de la mujer',"Women's Flyweight",'Gallo de las mujeres'];
 const group=(div:string,i:number)=>`<div class="view-grouping"><div class="view-grouping-header">${div}</div><div class="rankings--athlete--champion"><h5><a href="/athlete/champ-${i}">Champ ${i}</a></h5></div><table><tbody>${Array.from({length:15},(_,n)=>`<tr><td>${n+1}</td><td><a href="/athlete/f-${i}-${n}">F ${i} ${n}</a></td></tr>`).join('')}</tbody></table></div>`;
 const html='<div class="view-display-id-block_1">'+divisions.map(group).join('')+'</div><div class="view-display-id-meta_rankings">'+group('Peso mosca',99)+'</div>';
 const entries=parseOfficialRankings(html);assert.equal(entries.length,176);assert.ok(entries.every(e=>!e.name.includes('99')));
 const regional=html.replace('/athlete/champ-0','https://ufc.com/athlete/champ-0').replace('/athlete/champ-1','https://www.ufcespanol.com/athlete/champ-1/');
 assert.equal(parseOfficialRankings(regional)[0].ufcProfileUrl,'https://www.ufc.com/athlete/champ-0');
 assert.equal(parseOfficialRankings(regional)[16].ufcProfileUrl,'https://www.ufc.com/athlete/champ-1');
 assert.equal(parseOfficialRankings(html.replace('/athlete/champ-0','/index%2ephp/athlete/champ-0'))[0].ufcProfileUrl,'https://www.ufc.com/athlete/champ-0');
 assert.equal(parseOfficialRankings(html.replace('/athlete/champ-0','/index.php/athlete/champ-0'))[0].ufcProfileUrl,'https://www.ufc.com/athlete/champ-0');
 assert.throws(()=>parseOfficialRankings(html.replace('/athlete/champ-0','https://example.com/athlete/champ-0')),/Invalid official athlete URL/);
 assert.throws(()=>parseOfficialRankings(html.replace('view-display-id-block_1','other')),/block not found/);
 const partial=html.replace(group(divisions[1],1),'');
 const multi=html.replace('f-1-1"','f-0-0"').replace('F 1 1<','F 0 0<');
 const result=await readCurrentRankings(async(url:string)=>({url,text:async()=>url.includes('ufcespanol')?multi:partial}));
 assert.match(result.source,/ufcespanol/);
 await assert.rejects(readCurrentRankings(async()=>({text:async()=>partial})),/missing Bantamweight/);
 const rows=result.entries.map(e=>({...e,slug:e.sourceSlug}));
 const fighters:any[]=Array.from(new Set(rows.map(e=>e.slug)),slug=>({slug,div:'Bantamweight'}));
 fighters.push({slug:'retired',rank:'1',rankCheckedAt:'before'});
 assert.equal(assignRankings(fighters,rows,'today'),175);
 assert.deepEqual(rankingIssues(fighters,rows),[]);
 assert.ok(rankingIssues(fighters,rows.slice(1)).length);
 assert.deepEqual(fighters.at(-1),{slug:'retired'});
 const double=fighters.find(f=>f.slug==='f-0-0');
 assert.equal(double.rank,'2');
 assignRankings(fighters,[...rows].reverse(),'today');
 assert.equal(double.div,'Bantamweight');
 const roster=divisionRoster(fighters,rows);
 assert.equal(roster.filter(f=>f.rank).length,176);
 assert.deepEqual(roster.filter(f=>f.slug===double.slug).map(f=>f.rank),['1','2']);
 const pair=rows.filter(e=>e.slug===double.slug);
 assert.throws(()=>assignRankings(fighters,[...rows,pair[0]],'today'),/Duplicate athlete/);
 assert.throws(()=>assignRankings(fighters,[pair[0],{...pair[1],ufcProfileUrl:'other'}],'today'),/Conflicting/);
 assignRankings(fighters,[{...pair[0],rank:'C'},pair[1]],'today');
 assert.equal(double.div,'Flyweight');
});
test('renamed events count once per bout ID, preserve rematches and reject conflicts',()=>{
 const match={EVENT:'Noche UFC',BOUT:'Bruno Silva vs. Rival',OUTCOME:'D/D',URL:'http://ufcstats.com/fight-details/1234567890abcdef'};
 const alias={...match,EVENT:'Fight Night',URL:match.URL.replace('http:','https:')+'/'};
 const rematch={...match,EVENT:'Next fight',OUTCOME:'W/L',URL:match.URL.replace('1234','ffff')};
 const dates=new Map([['Fight Night','2025-09-13'],['Next fight','2026-02-01']]);
 const join=(bouts:typeof match[])=>joinFighterSources([rows[0]],[],bouts,dates,{profiles:{},fights:{}}).history.get(a);
 assert.deepEqual(join([match,alias,rematch]).map((r:any)=>[r.date,r.result]),[['2026-02-01','W'],['2025-09-13','D']]);
 assert.throws(()=>join([match,{...alias,OUTCOME:'L/W'}]),/Conflicting UFCStats/);
});
test('editorial fields cannot overwrite official totals or the verified UFC subset',()=>{
 const athlete={slug:'athlete',rec:'9-1-0',recScope:'ufc',ufcRec:'9-1-0'};
 const merged=applyFighterEditorialFields({...athlete},{rec:'17-0-0',recScope:'pro',ufcRec:'0-0-0',slug:'wrong',team:'Lima'});
 assert.deepEqual(merged,{...athlete,team:'Lima'});
});
test('contradictory professional totals retain the verified UFC scope',()=>{
 const f=preserveRecordScope({rec:'17-0-0',recScope:'pro',ufcRec:'9-1-0',recordSourceUrl:'source',ufcStatsUrl:'stats'});
 assert.equal(f.rec,'9-1-0');assert.equal(f.recScope,'ufc');assert.equal(f.recordConflict.reportedRecord,'17-0-0');
});
test('a provider name change preserves the published URL through the immutable ID',()=>{
 const data=joinFighterSources([rows[0]],[],[],new Map(),{profiles:{},fights:{}});
 const previous=new Map([['published-name',{slug:'published-name',name:'Old Name',ufcStatsId:a,rec:'8-2-0',recScope:'pro',recordCheckedAt:'2026-11-16'}]]);
 const f=buildFighter(data.profiles[0],{...data,fightsByFighter:data.history} as any,previous as any);
 assert.equal(f.slug,'published-name');assert.equal(f.rec,'8-2-0');assert.equal(f.recordCheckedAt,'2026-11-16');
});
test('comparison prose does not promote a UFC subset to an unbeaten professional record',()=>{
 const a=structuredClone(getPeleador('ilia-topuria')!),b=structuredClone(getPeleador('max-holloway')!);
 assert.ok(a&&b);a.record={texto:'5-0-0',victorias:5,derrotas:0,empates:0,scope:'ufc'};b.record={texto:'20-5-0',victorias:20,derrotas:5,empates:0,scope:'pro'};
 const text=generarTextoComparativo(a,b).join(' ');
 assert.match(text,/récord en UFC/);assert.doesNotMatch(text,/llega invicto|Ninguno de los dos conoce la derrota/);
});

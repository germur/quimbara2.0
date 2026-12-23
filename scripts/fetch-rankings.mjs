import fs from 'node:fs';
import {load} from 'cheerio';
import {fetchBounded} from './lib/fetch.mjs';
import {recordHealth} from './lib/health.mjs';
import {rankingIssues} from '../src/lib/rankings.mjs';
import {identityName,identitySlug} from './lib/fighter-identity.mjs';
import {parseUfcProfile,profileNameMatches} from './lib/ufc-profile.mjs';
const DIV_MAP = {
  'Peso mosca':              'Flyweight',
  'Peso gallo':              'Bantamweight',
  'Peso pluma':              'Featherweight',
  'Peso ligero':             'Lightweight',
  'Ligero':                  'Lightweight',
  'Peso wélter':             'Welterweight',
  'Peso welter':             'Welterweight',
  'Peso medio':              'Middleweight',
  'Peso semipesado':         'Light Heavyweight',
  'Peso pesado':             'Heavyweight',
  'De peso pesado':          'Heavyweight',
  'Peso paja femenino':      "Women's Strawweight",
  'Peso de la mujer':        "Women's Strawweight",
  'Peso mosca femenino':     "Women's Flyweight",
  'Peso gallo femenino':     "Women's Bantamweight",
  'Gallo de las mujeres':    "Women's Bantamweight",
  // Inglés (fallback)
  'Flyweight':               'Flyweight',
  'Bantamweight':             'Bantamweight',
  'Featherweight':            'Featherweight',
  'Lightweight':              'Lightweight',
  'Welterweight':             'Welterweight',
  'Middleweight':             'Middleweight',
  'Light Heavyweight':        'Light Heavyweight',
  'Heavyweight':              'Heavyweight',
  "Women's Strawweight":      "Women's Strawweight",
  "Women's Flyweight":        "Women's Flyweight",
  "Women's Bantamweight":     "Women's Bantamweight",
};


const divisionsByLabel=new Map(Object.entries(DIV_MAP).map(([label,div])=>[identityName(label),div]));
export function parseOfficialRankings(html){
 const $=load(html),entries=[],divisions=new Set(),keys=new Set();
 const groups=$('.view-display-id-block_1 .view-grouping');
 if(!groups.length)throw new Error('Current rankings block not found; previous rankings retained');
 for(const group of groups.toArray()){
  const heading=$(group).find('.view-grouping-header').text().trim();
  const div=divisionsByLabel.get(identityName(heading)) ??
    divisionsByLabel.get(identityName($(group).find('.rankings--athlete--champion h4').first().text()));
  if(!div)continue;
  if(divisions.has(div))throw new Error('Duplicate current division');divisions.add(div);
  const champ=$(group).find('.rankings--athlete--champion h5 a').first();
  const links=[{link:champ,rank:'C'},...$(group).find('tbody tr').toArray().map(tr=>({link:$(tr).find('td').eq(1).find('a').first(),rank:$(tr).find('td').first().text().trim()}))];
  if(links.length!==16)throw new Error('Incomplete division: '+div);
  for(const {link,rank} of links){
   const name=link.text().trim(),href=link.attr('href');
   if(!name||!href||rank!=='C'&&!/^(?:[1-9]|1[0-5])$/.test(rank))throw new Error('Invalid ranking row');
   const linked=new URL(href,'https://www.ufc.com');
   const path=decodeURIComponent(linked.pathname).replace(/^\/index\.php(?=\/athlete\/)/,'');
   if(!['https:','http:'].includes(linked.protocol)||!['www.ufc.com','ufc.com','www.ufcespanol.com','ufcespanol.com'].includes(linked.hostname)||!/^\/athlete\/[a-z0-9-]+\/?$/i.test(path))throw new Error('Invalid official athlete URL for '+name+': '+href);
   const url=new URL(path.replace(/\/+$/,''),'https://www.ufc.com');
   const key=div+'|'+url.pathname;if(keys.has(key))throw new Error('Duplicate athlete in division');keys.add(key);
   entries.push({name,rank,div,ufcProfileUrl:url.href,sourceSlug:url.pathname.split('/').filter(Boolean).at(-1)});
  }
 }
 if(divisions.size!==11){
  const missing=[...new Set(Object.values(DIV_MAP))].filter(d=>!divisions.has(d));
  throw new Error('Expected 11 current divisions; missing '+missing.join(', ')+'; previous rankings retained');
 }
 return entries;
}
export async function readCurrentRankings(read=fetchBounded,warn=console.warn){
 const sources=['https://www.ufc.com/rankings','https://www.ufcespanol.com/rankings'];
 const errors=[];
 for(const source of sources){
  try {
   const response=await read(source);
   return {entries:parseOfficialRankings(await response.text()),source:response.url||source};
  } catch(error){
   errors.push(source+' '+error.message);
   warn('::warning::'+errors.at(-1));
  }
 }
 throw new Error('No complete official rankings. '+errors.join(' | '));
}
// Keep one person for records, pictures and profile URLs. The snapshot
// stores all placements, including a second weight class for the same URL.
export function assignRankings(fighters,entries,checkedAt){
 const bySlug=new Map(fighters.map(f=>[f.slug,f]));
 const placements=new Map();
 for(const row of entries){
  if(!bySlug.has(row.slug))throw new Error('Unresolved ranked athlete: '+row.name);
  const list=placements.get(row.slug)??[];
  if(list.some(e=>e.div===row.div))throw new Error('Duplicate athlete in division: '+row.slug);
  if(list.some(e=>e.ufcProfileUrl!==row.ufcProfileUrl||identityName(e.name)!==identityName(row.name)))
   throw new Error('Conflicting ranked identities: '+row.slug);
  list.push(row);
  placements.set(row.slug,list);
 }
 for(const f of fighters){
  const list=placements.get(f.slug);
  if(!list){delete f.rank;delete f.rankCheckedAt;continue;}
  // Prefer the belt, then the previous division. Never depend on table order.
  const primary=[...list].sort((a,b)=>Number(b.rank==='C')-Number(a.rank==='C') ||
   Number(b.div===f.div)-Number(a.div===f.div) || Number(a.rank)-Number(b.rank) || a.div.localeCompare(b.div))[0];
  Object.assign(f,{rank:primary.rank,div:primary.div,ufcProfileUrl:primary.ufcProfileUrl,rankCheckedAt:checkedAt});
 }
 return placements.size;
}
export async function updateRankings(){
 const {entries,source}=await readCurrentRankings();
 const candidate=JSON.parse(fs.readFileSync('src/data/fighters.json'));
 const media=JSON.parse(fs.readFileSync('src/data/fighter-media-extra.json'));
 for(const entry of entries){
  let options=candidate.filter(f=>f.ufcProfileUrl===entry.ufcProfileUrl||f.photoSource?.profileUrl===entry.ufcProfileUrl);
  if(!options.length)options=candidate.filter(f=>f.slug===entry.sourceSlug);
  if(!options.length)options=candidate.filter(f=>identityName(f.name)===identityName(entry.name));
  if(options.length>1)throw new Error('Ambiguous ranked athlete: '+entry.name);
  let fighter=options[0];
  if(!fighter){
   const profile=parseUfcProfile(await(await fetchBounded(entry.ufcProfileUrl)).text());
   if(!profileNameMatches(entry.name,profile)||!profile.rec)throw new Error('New ranked profile identity unverified: '+entry.name);
   const extra=media.find(m=>m.slug===entry.sourceSlug);
   fighter={slug:entry.sourceSlug,name:entry.name,nick:profile.nick,div:entry.div,rec:profile.rec,recScope:'pro',recordCheckedAt:new Date().toISOString(),recordSourceUrl:entry.ufcProfileUrl,from:profile.from,img:extra?.img??'',...(extra?.photoSource?{photoSource:extra.photoSource}:{}),height:profile.height,weight:profile.weight,reach:profile.reach,stance:'',team:'',form:[],formTypes:[]};
   candidate.push(fighter);
  }
  entry.slug=fighter.slug;
 }
 const checkedAt=new Date().toISOString();
 const assigned=assignRankings(candidate,entries,checkedAt);
 const issues=rankingIssues(candidate,entries);
 if(issues.length)throw new Error(issues.join(' | '));
 fs.writeFileSync('src/data/fighters.json',JSON.stringify(candidate,null,2)+'\n');
 fs.writeFileSync('src/data/rankings-snapshot.json',JSON.stringify({checkedAt,source,entries},null,2)+'\n');
 recordHealth('rankings',true,{sourceEntries:entries.length,assigned,divisions:11});
 console.log('Official rankings:',entries.length,'entries;',assigned,'athletes, fully assigned');
}
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href)updateRankings().catch(e=>{recordHealth('rankings',false,{error:e.message});console.error(e);process.exitCode=1;});

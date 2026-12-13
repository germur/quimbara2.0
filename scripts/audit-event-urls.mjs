import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {load} from 'cheerio';
import registry from '../src/data/event-urls.json' with {type:'json'};
import events from '../src/data/events-all.json' with {type:'json'};
import {eventPath,canonicalEvents} from '../src/lib/event-routing.mjs';
import {validDate} from '../src/lib/event-data.mjs';
import {calendarUpcomingEvents, bogotaDate} from '../src/lib/upcoming-fights.mjs';
import {mainCardHours} from '../src/lib/event-programs.mjs';
import programs from '../src/data/event-programs.json' with {type:'json'};
import archive from '../src/data/event-results.json' with {type:'json'};
import results from '../src/data/results.json' with {type:'json'};
const redirects=readFileSync('dist/_redirects','utf8');
const home=load(readFileSync('dist/index.html','utf8'));
const calendar=load(readFileSync('dist/eventos/index.html','utf8'));
const upcoming=calendarUpcomingEvents(events);
const next=upcoming[0];
if(next){
  const target=eventPath(next.slug);
  assert.ok(home(`a[href="${target}"]`).length,'Homepage missing next event');
  assert.equal(calendar('[data-answer-first] a').first().attr('href'),target,'Calendar points to a different next event');
  assert.ok(calendar('head title').text().includes(next.date.slice(0,4)),'Incorrect calendar year');
  const hours=mainCardHours(next,programs).find(hour=>hour.pais==='Colombia');
  if(hours)assert.ok(calendar('[data-answer-first]').text().includes('Colombia '+hours.hora),'Incorrect next main card time');
}
const latest=archive.find(entry=>entry.results.some(result=>result.sourceUrl===results[0]?.sourceUrl));
if(latest&&latest.date<=bogotaDate(Date.now())){
  const path=eventPath(latest.eventId);
  const detail=load(readFileSync('dist'+path+'index.html','utf8'));
  assert.ok(home(`a[href="${path}#resultados"]`).length,'Missing results link from home');
  assert.ok(detail('#resultados').text().includes(latest.results[0].w),'Latest result missing');
}
const sitemap=readFileSync('dist/sitemap-0.xml','utf8');
let aliases=0;
for(const e of events) assert.ok(validDate(e.date),`Invalid event date: ${e.slug}`);
const owners=new Map();
for(const entry of registry.events) {
  for(const alias of entry.aliases) {
    assert.ok(!owners.has(alias),`Alias has two owners: ${alias}`);owners.set(alias,entry.slug);
    if(alias===entry.slug)continue;
    const rule=`/eventos/${alias}/ /eventos/${entry.slug}/ 301!`;
    assert.ok(redirects.includes(rule),`Missing permanent redirect: ${alias}`);
    assert.ok(!sitemap.includes(`<loc>https://quimbara.org/eventos/${alias}/</loc>`),`Legacy URL in sitemap: ${alias}`);
    aliases++;
  }
}
for(const e of canonicalEvents(events)) {
  const path=eventPath(e.slug),file='dist'+path+'index.html';
  assert.ok(existsSync(file),`Missing canonical page: ${path}`);
  const $=load(readFileSync(file,'utf8'));
  assert.equal($('h1').length,1);
  assert.equal($('link[rel=canonical]').attr('href'),'https://quimbara.org'+path);
  if(e.main!=='TBD')assert.ok(sitemap.includes('https://quimbara.org'+path));
  if(e.date>=new Date().toISOString().slice(0,10))assert.ok(!$('main').text().includes('Evento pasado'),`Future event presented as past: ${path}`);
  assert.ok(!$('script[type="application/ld+json"]').text().includes('EventCompleted'));
  if(e.fightCard?.length)assert.ok(existsSync('dist'+path+'quiniela/index.html'),`Missing predictions page: ${path}`);
}
console.log(`OK: ${canonicalEvents(events).length} event identities, ${aliases} legacy redirects, canonicals, sitemap and predictions routes.`);

import { canonicalEvents, eventIdentity } from '../../src/lib/event-routing.mjs';
import { expandAnnouncedNames, normalizeName, sameFighterName, validDate } from '../../src/lib/event-data.mjs';
import { listingDates, localEventDay } from './event-dates.mjs';

function samePair(first, second) {
  return (sameFighterName(first.w, second.w) && sameFighterName(first.l, second.l)) ||
    (sameFighterName(first.w, second.l) && sameFighterName(first.l, second.w));
}

// Long breaks between cards are normal. Keep the age alarm if even one
// confirmed event is missing, or if we have no evidence of the next card.
export function calendarBreak(newest, events, archive, today) {
  if (![newest,today].every(validDate) || newest > today ||
      !archive.some(a=>a.date===newest && a.results?.length)) return false;
  if (archive.some(a=>a.date>newest && a.date<=today)) return false;
  const calendar=canonicalEvents(events).filter(e=>validDate(e.date) && e.date>newest &&
    !['cancelled','postponed','unconfirmed'].includes(e.status) && e.main && e.main!=='TBD');
  return calendar.length>0 && calendar[0].date>=today && Boolean(calendar[0].espnEventId);
}

// Fill the interval between publication of a result and the next UFCStats
// export. Start from the raw export on each run to avoid counting a bout twice.
export function supplementRecentFights(history, profiles, events, archive, newest, today) {
  if(!validDate(newest)||!validDate(today))return 0;
  const people=new Map(profiles.filter(p=>!p.ambiguous).map(p=>[p.slug,p]));
  let added=0;
  for (const entry of [...archive].sort((a,b)=>a.date.localeCompare(b.date))) {
    if(!validDate(entry.date)||entry.date<=newest||entry.date>today)continue;
    const event=canonicalEvents(events).find(e=>eventIdentity(e.slug)===entry.eventId && e.date===entry.date);
    if(!event?.fightCard?.length || ['cancelled','postponed'].includes(event.status))continue;
    for(const result of entry.results) {
      if(!['win','draw','nc'].includes(result.outcome)||!result.sourceUrl||!result.method)continue;
      const names=[result.w,result.l];
      const pairs=event.fightCard.flatMap(bout=>[[bout.f1Id,bout.f2Id],[bout.f2Id,bout.f1Id]])
        .map(ids=>ids.map(id=>people.get(id)))
        .filter(pair=>pair.every((p,i)=>p && (sameFighterName(names[i],p.name) ||
          (p.slug==='roque-conceicao' && normalizeName(names[i])==='roqueconceicaomoreirajunior'))));
      if(pairs.length!==1)continue;
      const [pair]=pairs;
      if(pair[0].id===pair[1].id || pair.some((p,i)=>!history.has(p.id) ||
        history.get(p.id).some(row=>validDate(row.date) ? row.date>=entry.date :
          !row.opponent || sameFighterName(row.opponent,pair[1-i].name))))continue;
      for(const [i,p] of pair.entries()){
        const rows=history.get(p.id);
        const outcome=result.outcome==='nc'?'NC':result.outcome==='draw'?'D':i===0?'W':'L';
        rows.unshift({result:outcome,method:result.method,opponent:pair[1-i].name,date:entry.date,
          weightClass:rows[0]?.weightClass??'',sourceFightUrl:result.sourceUrl,fromArchive:true});
      }
      added++;
    }
  }
  return added;
}

export function archiveEventResults(archive, events, date, results) {
  if (!validDate(date) || !results.length) return null;
  const matches = canonicalEvents(events).filter(event => {
    if (!event.main || event.main === 'TBD') return false;
    if (event.date !== date && !(listingDates(event).includes(date) && localEventDay(event,event.programmingStartUTC))) return false;
    const { f1, f2 } = expandAnnouncedNames(event);
    return samePair(results[0], { w: f1, l: f2 });
  });
  if (matches.length !== 1) return null;

  const eventId = eventIdentity(matches[0].slug);
  date = matches[0].date;
  const previous = archive.find(entry => entry.eventId === eventId && entry.date === date);
  // A source may briefly expose only part of a card. Keep the earlier fights,
  // and preserve results already verified against the official UFC scorecards.
  const official = previous?.results.filter(result => result.sourceUrl.startsWith('https://www.ufc.com/')) ?? [];
  const merged = [...results.map(result => official.find(saved => samePair(saved, result)) ?? result)];
  for (const saved of previous?.results ?? []) {
    if (!merged.some(result => samePair(result, saved))) merged.push(saved);
  }
  return [
    ...archive.filter(entry => entry !== previous),
    { eventId, date, results: merged },
  ].sort((a, b) => a.date.localeCompare(b.date) || a.eventId.localeCompare(b.eventId));
}

import {nameSlug,sameMediaName} from './fighter-media.mjs';

// An article mentioning the fighter may be the opponent's biography.
// Verify the resolved title (including redirects), not the search term.
export function historyIdentityMatches(fighter,history) {
  if(!fighter?.name||!history?.wikipedia)return false;
  if(history.ufcStatsId&&fighter.ufcStatsId&&history.ufcStatsId!==fighter.ufcStatsId)return false;
  const dob=history.bio?.nacimiento;
  const sameBirth=Boolean(dob&&fighter.birthDate===dob);
  if((fighter.birthDate&&dob&&!sameBirth)||(fighter.identityAmbiguousName&&!sameBirth))return false;
  const title=history.wikipedia.replaceAll('_',' ').replace(/\s*\([^()]*\)\s*$/,'').trim();
  if(sameMediaName(fighter.name,title))return true;
  // Longer names (e.g. a middle name) need independent confirmation.
  const parts=nameSlug(fighter.name).split('-').filter(Boolean);
  const words=new Set(nameSlug(title).split('-'));
  return sameBirth&&parts.length>0&&parts.every(part=>words.has(part));
}

export function recordParts(value) {
  const match=String(value??'').replace(/[–−]/g,'-').match(/^\s*(\d+)\s*-\s*(\d+)(?:\s*-\s*(\d+))?/);
  return match?[Number(match[1]),Number(match[2]),Number(match[3]??0)]:null;
}
export function historyMatchesRecord(history,fighter) {
  if(fighter?.recScope!=='pro'||!history?.peleas?.length)return false;
  const expected=recordParts(fighter.rec), reported=recordParts(history.recordWiki);
  if(!expected||!reported||expected.some((n,i)=>n!==reported[i]))return false;
  const totals=['victoria','derrota','empate'].map(result=>history.peleas.filter(p=>p.resultado===result).length);
  return totals.every((n,i)=>n===expected[i])&&history.peleas.every(p=>
    ['victoria','derrota','empate','nc'].includes(p.resultado)&&(!p.fecha||p.fecha<=new Date().toISOString().slice(0,10)));
}

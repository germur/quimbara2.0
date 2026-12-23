// The directory has one profile per athlete. Weight-class tables have
// one row per official placement, even when two rows share a profile.
export function divisionRoster(fighters,entries) {
  const bySlug=new Map(fighters.map(f=>[f.slug,f]));
  const rows=entries.map(({slug,div,rank})=>{
    const person=bySlug.get(slug);
    if(!person)throw new Error('Ranking references a missing profile: '+slug);
    return {...person,div,rank,secondaryDivision:person.div!==div};
  });
  return [...rows,...fighters.filter(f=>!f.rank)];
}

export function rankingIssues(fighters,entries) {
  const errors=[], bySlug=new Map(fighters.map(f=>[f.slug,f]));
  const slots=new Set(), primary=new Set(), divisions=new Map();
  for(const {slug,div,rank,ufcProfileUrl} of entries){
    const key=slug+'|'+div, f=bySlug.get(slug);
    if(slots.has(key))errors.push('Duplicate ranked athlete in division: '+key);
    slots.add(key);
    if(!f?.rank||!ufcProfileUrl||f.ufcProfileUrl!==ufcProfileUrl)
      errors.push('Official ranking identity mismatch: '+key);
    if(f?.div===div&&f?.rank===rank)primary.add(slug);
    const group=divisions.get(div)??[];
    group.push(rank);
    divisions.set(div,group);
  }
  if(divisions.size!==11)errors.push('Expected 11 divisions');
  for(const [div,ranks] of divisions){
    // The official table may contain ties.
    if(ranks.length!==16 || ranks.filter(r=>r==='C').length!==1 ||
       ranks.some(r=>r!=='C'&&!/^(?:[1-9]|1[0-5])$/.test(r)))
      errors.push('Invalid ranking coverage: '+div);
  }
  for(const f of fighters)if(f.rank&&!primary.has(f.slug))
    errors.push('Primary placement missing from official rankings: '+f.slug);
  return errors;
}

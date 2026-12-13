import verifications from '../../src/data/record-verifications.json' with {type:'json'};
// Authored text can supplement a profile, but cannot set its identity or scores.
export function applyFighterEditorialFields(fighter,fields){
 for(const key of ['from','team','nick','weight','bio','style','trayectoria','faq','metaTitle','metaDescription','arma','styleMeta']){
  if(Object.hasOwn(fields,key))fighter[key]=fields[key];
 }
 return fighter;
}
export function preserveRecordScope(fighter){
 const stale=verifications.find(v=>v.slug===fighter.slug&&v.ufcStatsId===fighter.ufcStatsId&&v.reportedRecord===fighter.rec);
 if(fighter.recScope==='pro'&&stale&&fighter.ufcRec&&fighter.ufcRec!==stale.ufcRecAtVerification){
  fighter.recordConflict={reportedRecord:fighter.rec,sourceUrl:fighter.recordSourceUrl,checkedAt:fighter.recordCheckedAt,reason:'Known stale profile record; new UFC results require professional record reconciliation'};
  fighter.rec=fighter.ufcRec;fighter.recScope='ufc';fighter.recordSourceUrl=fighter.ufcStatsUrl;
  delete fighter.recordVerification;return fighter;
 }
 const verified=verifications.find(v=>v.slug===fighter.slug&&v.ufcStatsId===fighter.ufcStatsId&&v.reportedRecord===fighter.rec&&v.ufcRecAtVerification===fighter.ufcRec);
 if(fighter.recScope==='pro'&&verified){
  fighter.recordVerification={reportedRecord:fighter.rec,profileSourceUrl:fighter.recordSourceUrl,sourceUrl:verified.sourceUrl,throughDate:verified.throughDate};
  fighter.rec=verified.verifiedRecord;fighter.recordSourceUrl=verified.sourceUrl;
 }
 if(fighter.recScope!=='pro'||!fighter.ufcRec)return fighter;
 const professional=fighter.rec.split('-').map(Number),ufc=fighter.ufcRec.split('-').map(Number);
 if(professional.length!==3||ufc.length!==3||professional.some((n,i)=>!Number.isFinite(n)||n<ufc[i])){
  fighter.recordConflict={reportedRecord:fighter.rec,sourceUrl:fighter.recordSourceUrl,checkedAt:fighter.recordCheckedAt,reason:'Reported professional record is below the verified UFC subset'};
  fighter.rec=fighter.ufcRec;fighter.recScope='ufc';fighter.recordSourceUrl=fighter.ufcStatsUrl;
 }else delete fighter.recordConflict;
 return fighter;
}

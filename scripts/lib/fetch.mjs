export async function fetchBounded(url, options={}) {
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
  if(!response.ok) throw Object.assign(new Error(`${url}: HTTP ${response.status}`),{status:response.status});
  return response;
}

// Retry a transient transport failure once, including incomplete response bodies.
// Never retry access denials or rate limits.
export async function readProfileText(url,options,read=fetchBounded,pause=()=>new Promise(resolve=>setTimeout(resolve,1500))){
  const attempt=async()=> (await read(url,options)).text();
  try { return await attempt(); }
  catch(error){
    if(![502,503,504].includes(error.status) && error.name!=='TimeoutError' &&
       !(error instanceof TypeError && error.cause?.code))throw error;
    await pause();
    return attempt();
  }
}

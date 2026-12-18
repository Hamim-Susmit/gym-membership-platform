// Offline queue adapted to Peak's API, not the retired Supabase schema.
// No body weight, device health data, or account credentials are stored here.
export type WorkoutDraft={title:string,minutes:number,effort:number}
export type QueuedWorkout=WorkoutDraft&{clientId:string,completedAt:number}
export type QueueStorage={getItemAsync:(key:string)=>Promise<string|null>,setItemAsync:(key:string,value:string)=>Promise<void>,deleteItemAsync:(key:string)=>Promise<void>}
export function workoutQueueKey(url:string,uid:number,email:string=''){
  return 'peak.workouts.'+Array.from(url+'|'+uid+'|'+email,c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')
}
export async function readQueue(storage:QueueStorage,key:string):Promise<QueuedWorkout[]>{
  const raw=await storage.getItemAsync(key)
  if(!raw)return []
  const data=JSON.parse(raw)
  if(!Array.isArray(data)||data.length>5)throw Error('Offline queue is unavailable. Do not overwrite it.')
  return data
}
export async function queueWorkout(storage:QueueStorage,key:string,draft:WorkoutDraft){
  if(!draft.title.trim()||draft.title.length>80||!Number.isInteger(draft.minutes)||draft.minutes<1||draft.minutes>600||!Number.isInteger(draft.effort)||draft.effort<1||draft.effort>10)throw Error('Check workout minutes and effort.')
  const rows=await readQueue(storage,key)
  if(rows.length>=5)throw Error('Offline queue is full. Sync or discard before saving more.')
  const completedAt=Date.now()
  const clientId=completedAt.toString(36)+'_'+Math.random().toString(36).slice(2)+'_'+Math.random().toString(36).slice(2)
  const next=[...rows,{...draft,completedAt,clientId}]
  await storage.setItemAsync(key,JSON.stringify(next))
  return next.length
}
export async function syncWorkouts(storage:QueueStorage,key:string,send:(entry:QueuedWorkout)=>Promise<unknown>){
  let rows=await readQueue(storage,key),sent=0
  while(rows.length){
    await send(rows[0]) // failures retain the pending entry; server deduplicates retries
    rows=rows.slice(1)
    if(rows.length)await storage.setItemAsync(key,JSON.stringify(rows))
    else await storage.deleteItemAsync(key)
    sent++
  }
  return sent
}

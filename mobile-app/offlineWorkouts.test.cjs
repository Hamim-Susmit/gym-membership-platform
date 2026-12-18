const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const source=require('node:fs').readFileSync(__dirname+'/offlineWorkouts.ts','utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const adapter={}
new Function('exports',compiled)(adapter)
const {workoutQueueKey,queueWorkout,readQueue,syncWorkouts}=adapter
test('offline queue is account-scoped; retries retain the same ID and time',async()=>{
 const map=new Map(),storage={getItemAsync:async k=>map.get(k)||null,setItemAsync:async(k,v)=>map.set(k,v),deleteItemAsync:async k=>map.delete(k)}
 const a=workoutQueueKey('https://example.com',1,'a@example.com'),b=workoutQueueKey('https://example.com',2,'b@example.com')
 assert.notEqual(a,b)
 await queueWorkout(storage,a,{title:'Walk',minutes:10,effort:3})
 assert.equal((await readQueue(storage,b)).length,0)
 const [entry]=await readQueue(storage,a)
 await assert.rejects(syncWorkouts(storage,a,async row=>{assert.deepEqual(row,entry);throw Error('network')}))
 assert.deepEqual(await readQueue(storage,a),[entry])
 assert.equal(await syncWorkouts(storage,a,async row=>assert.deepEqual(row,entry)),1)
 assert.deepEqual(await readQueue(storage,a),[])
 await assert.rejects(queueWorkout(storage,a,{title:'Walk',minutes:0,effort:3}))
})

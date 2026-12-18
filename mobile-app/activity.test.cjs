const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const source=require('fs').readFileSync(__dirname+'/activity.ts','utf8')
function adapter(OS,apple={},android={}){
  const modules={'react-native':{Platform:{OS}},'react-native-health':apple,'react-native-health-connect':android}
  const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}})
  const exports={}
  new Function('require','exports',out.outputText)(k=>modules[k],exports)
  return exports
}
test('iOS uses read-only permission and a single calendar date',async()=>{
  const api=adapter('ios',{
    Constants:{Permissions:{Steps:'Steps',ActivitySummary:'ActivitySummary'}},
    initHealthKit:({permissions},cb)=>{assert.deepEqual(permissions.write,[]);cb(null)},
    getStepCount:(opts,cb)=>{assert.equal(opts.includeManuallyAdded,false);cb(null,{value:5260})},
    getActivitySummary:({startDate,endDate},cb)=>{assert.equal(startDate,endDate);cb(null,[{activeEnergyBurned:225.6}])}
  })
  assert.deepEqual(await api.preview(0),{source:'Apple Health',steps:5260,active:226,localday:api.day()})
})
test('Health Connect partial access never reads active energy without permission',async()=>{
  const api=adapter('android',{},{
    initialize:async()=>true,getGrantedPermissions:async()=>[{accessType:'read',recordType:'Steps'}],
    aggregateRecord:async input=>{
      assert.equal(input.recordType,'Steps')
      assert.equal(new Date(input.timeRangeFilter.startTime).getHours(),0)
      return {COUNT_TOTAL:4200,dataOrigins:['test']}
    }
  })
  const day=await api.preview(1)
  assert.equal(day.active,null)
  assert.equal(day.steps,4200)
})
test('Health Connect returns kcal and never sums overlapping source totals',async()=>{
  const api=adapter('android',{},{
    initialize:async()=>true,getGrantedPermissions:async()=>[],
    requestPermission:async p=>{assert(p.every(x=>x.accessType==='read'));return p},
    aggregateRecord:async ({recordType})=>recordType==='Steps'?{COUNT_TOTAL:3000,dataOrigins:['a','b']}:{ACTIVE_CALORIES_TOTAL:{inKilocalories:450.4},dataOrigins:['b']}
  })
  const d=await api.preview(0)
  assert.equal(d.active,450)
  assert.equal(d.steps,3000)
})
test('denied permissions and missing providers report unavailable',async()=>{
  const denied=adapter('android',{},{initialize:async()=>true,getGrantedPermissions:async()=>[],requestPermission:async()=>[]})
  await assert.rejects(denied.preview(0),/No readable/)
  await assert.rejects(adapter('ios').preview(0),/HealthKit/)
  await assert.rejects(adapter('android',{},{initialize:async()=>false}).preview(0),/Health Connect/)
})

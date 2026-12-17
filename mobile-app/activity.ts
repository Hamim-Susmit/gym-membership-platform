import {Platform} from 'react-native'
import Apple from 'react-native-health'
import * as Connect from 'react-native-health-connect'

export type Daily={localday:string,source:string,steps:number|null,active:number|null}
export function day(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
const valid=(n?:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=0?Math.round(n):null
export async function preview(offset:number):Promise<Daily>{
  const now=new Date()
  const start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-offset)
  const next=new Date(start.getFullYear(),start.getMonth(),start.getDate()+1)
  const end=new Date(Math.min(+next,+now))
  const localday=day(start)
  let steps:number|null=null,active:number|null=null
  if(Platform.OS==='ios'){
    if(!Apple.initHealthKit)throw Error('Install the HealthKit-enabled Peak build on your iPhone.')
    const p=Apple.Constants.Permissions
    await new Promise<void>((resolve,reject)=>Apple.initHealthKit(
      {permissions:{read:[p.Steps,p.ActivitySummary],write:[]}},
      err=>err?reject(Error('HealthKit could not be opened. Check your iPhone permissions.')):resolve()))
    // Activity summaries use inclusive calendar days, not a sum of overlapping samples.
    const instant=start.toISOString()
    steps=await new Promise<number|null>(resolve=>Apple.getStepCount(
      {date:instant,includeManuallyAdded:false},(err,r)=>resolve(err?null:valid(r?.value))))
    active=await new Promise<number|null>(resolve=>Apple.getActivitySummary(
      {startDate:instant,endDate:instant},(err,r)=>resolve(err?null:valid(r?.[0]?.activeEnergyBurned))))
    if(steps===0)steps=null // An inaccessible HealthKit quantity can look empty.
  }else if(Platform.OS==='android'){
    if(!await Connect.initialize())throw Error('Enable or install Health Connect on this phone.')
    const wanted=['Steps','ActiveCaloriesBurned'] as const
    const allowed=await Connect.getGrantedPermissions()
    const grants=allowed.some(p=>p.accessType==='read'&&wanted.some(t=>t===p.recordType))
      ?allowed:await Connect.requestPermission(wanted.map(recordType=>({accessType:'read',recordType})))
    const timeRangeFilter={operator:'between' as const,startTime:start.toISOString(),endTime:end.toISOString()}
    if(grants.some(p=>p.recordType==='Steps'&&p.accessType==='read')){
      const result=await Connect.aggregateRecord({recordType:'Steps',timeRangeFilter})
      steps=result.dataOrigins.length||result.COUNT_TOTAL>0?valid(result.COUNT_TOTAL):null
    }
    if(grants.some(p=>p.recordType==='ActiveCaloriesBurned'&&p.accessType==='read')){
      const result=await Connect.aggregateRecord({recordType:'ActiveCaloriesBurned',timeRangeFilter})
      const kcal=result.ACTIVE_CALORIES_TOTAL?.inKilocalories
      active=result.dataOrigins.length||kcal>0?valid(kcal):null
    }
  }else throw Error('Open Peak on iOS or Android.')
  if(steps===null&&active===null)throw Error('No readable totals. Check sharing permissions and sync your watch with the phone first.')
  return {localday,steps,active,source:Platform.OS==='ios'?'Apple Health':'Health Connect'}
}
export function permissions(){
  if(Platform.OS==='android')Connect.openHealthConnectSettings()
}

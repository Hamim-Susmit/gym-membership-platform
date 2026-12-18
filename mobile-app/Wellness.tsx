import React,{useState,useEffect,useRef} from 'react'
import {Alert,Text,View,Pressable,TextInput,StyleSheet,Platform} from 'react-native'
import {preview,day,permissions,Daily} from './activity'
import * as Secure from 'expo-secure-store'
import {readQueue,queueWorkout} from './offlineWorkouts'
type Food=[number,string,number,number,number,number]
type Meal={id:number,name:string,meal:string,localday:string,quantity:number,kcal:number,protein:number,carbs:number,fat:number}
export type WellnessData={health:Daily[],meals:Meal[],exercises:string[][],activities:[string,number][],logs:{title:string,minutes:number,kcal:number|null,created:number}[]}
type Props={queueKey:string,syncOffline:()=>Promise<number>,data:WellnessData,tab:string,run:(action:string,body?:object)=>Promise<void>,api:(action:'foods',body:{q:string})=>Promise<{results:Food[]}>}
function Action({title,press}:{title:string,press:()=>void}){
  return <Pressable accessibilityRole="button" onPress={press} style={s.button}><Text style={s.strong}>{title}</Text></Pressable>
}
export default function Wellness({data,tab,run,api,queueKey,syncOffline}:Props){
  const [draft,setDraft]=useState<Daily|null>(null),[loading,setLoading]=useState(false)
  const [q,query]=useState(''),[foods,results]=useState<Food[]>([]),[food,pick]=useState<Food|null>(null)
  const [grams,portion]=useState('100'),[meal,choose]=useState('Lunch')
  const [kg,weight]=useState(''),[mins,duration]=useState('20'),[activity,type]=useState(0),[effort,rate]=useState('5')
  const [move,expand]=useState(-1)
  const [queued,setQueued]=useState(0),[queueReady,setQueueReady]=useState(false),queueLock=useRef(false)
  async function refreshQueue(){setQueued((await readQueue(Secure,queueKey)).length);setQueueReady(true)}
  useEffect(()=>{if(tab==='Training'&&Platform.OS!=='web')refreshQueue().catch(()=>setQueueReady(false))},[queueKey,tab])
  async function queueAction(action:()=>Promise<unknown>){
    if(queueLock.current)return
    queueLock.current=true
    try{await action()}catch(e){Alert.alert('Offline workouts',String(e))}
    finally{try{await refreshQueue()}catch{setQueueReady(false)}queueLock.current=false}
  }
  const today=day()
  const entries=data.meals.filter(m=>m.localday===today)
  const sum=(key:'protein'|'carbs'|'fat'|'kcal')=>entries.reduce((n,m)=>n+m[key],0)
  const device=Platform.OS==='ios'?'Apple Health':'Health Connect'
  async function read(offset:number){
    if(loading)return
    setDraft(null);setLoading(true)
    try{setDraft(await preview(offset))}
    catch(e){Alert.alert('Activity unavailable',String(e))}
    finally{setLoading(false)}
  }
  if(tab==='Devices')return <View style={s.card}>
    <Text style={s.heading}>{device}</Text>
    <Text>Sync your watch with its phone app first. Allow that app to share steps and active energy with {device}. Peak requests read access only. No GPS, heart rate or background uploads.</Text>
    <Text>Preview stays on this device. Save sends just the day, source and totals to your member account. A new save replaces that day, including any missing values.</Text>
    <Action title={loading?'Reading…':'Preview today'} press={()=>read(0)}/>
    <Action title="Preview yesterday" press={()=>read(1)}/>
    {draft&&<View style={s.group}><Text>{draft.localday} · {draft.steps??'—'} steps · {draft.active??'—'} active kcal</Text>
      <Action title="Share these totals with Peak" press={async()=>{await run('healthSync',{...draft,consent:true});setDraft(null)}}/>
      <Action title="Discard preview" press={()=>setDraft(null)}/></View>}
    <Text style={s.strong}>Recent imports</Text>
    {data.health.slice(0,7).map(h=><Text key={h.localday}>{h.localday} · {h.source} · {h.steps??'—'} steps · {h.active??'—'} active kcal</Text>)}
    {Platform.OS==='android'?<Action title="Manage Health Connect permissions" press={()=>{try{permissions()}catch{Alert.alert('Open Health Connect in Android settings.')}}}/>:<Text>To revoke access, open Health → profile → Apps → Peak and turn off access.</Text>}
    <Action title="Erase all imports from Peak" press={()=>Alert.alert('Delete saved totals?','Watch and phone records stay intact.',[{text:'Cancel'},{text:'Delete',style:'destructive',onPress:()=>{setDraft(null);void run('eraseHealth')}}])}/>
  </View>
  if(tab==='Nutrition')return <View style={s.card}>
    <Text style={s.heading}>Today · {sum('kcal')} kcal</Text>
    <Text>Protein {sum('protein')/10} g · Carbs {sum('carbs')/10} g · Fat {sum('fat')/10} g</Text>
    <Text>Water {entries.filter(m=>m.meal==='Water').reduce((n,m)=>n+m.quantity,0)} ml</Text>
    <Action title="+ 250 ml water" press={()=>run('water',{ml:250,localday:today})}/>
    <TextInput accessibilityLabel="Find food" style={s.field} value={q} placeholder="Search foods, e.g. bananas raw" onChangeText={v=>{query(v);pick(null);results([])}}/>
    <Action title="Search foods" press={async()=>{try{const r=await api('foods',{q});results(r.results);pick(null);if(!r.results.length)Alert.alert('Try a different food name')}catch(e){Alert.alert(String(e))}}}/>
    {!food&&foods.map(f=><Action key={f[0]} title={f[1]+' · '+f[2]+' kcal / 100 g'} press={()=>pick(f)}/>)}
    {food&&<><Text style={s.strong}>{food[1]}</Text><Text>Portion in grams</Text>
      <TextInput style={s.field} keyboardType="number-pad" value={grams} onChangeText={portion}/>
      {['Breakfast','Lunch','Dinner','Snack'].map(m=><Action key={m} title={(m===meal?'✓ ':'')+m} press={()=>choose(m)}/>)}
      <Action title={'Log '+Math.round(food[2]*Number(grams)/100)+' kcal'} press={async()=>{await run('meal',{meal,grams:Number(grams),food:food[0],localday:day()});pick(null);results([]);query('')}}/></>}
    <Text>Food nutrition data from TempoLife (tempolife.app), CC-BY-4.0. USDA subset. Check your product label.</Text>
    {entries.map(m=><View key={m.id}><Text>{m.meal} · {m.name} · {m.quantity}{m.meal==='Water'?' ml':' g · '+m.kcal+' kcal'}</Text><Action title="Remove" press={()=>run('removeEntry',{id:m.id})}/></View>)}
  </View>
  if(tab!=='Training')return null
  const [name,met]=data.activities[activity]
  return <View style={s.card}>
    <Text style={s.heading}>Movement library</Text>
    <Text>Choose a comfortable range. Stop if you feel pain or dizziness.</Text>
    {data.exercises.map(([title,area,gear,reps,...steps],i)=><View key={title}>
      <Action title={title+' · '+area} press={()=>expand(move===i?-1:i)}/>
      {move===i&&<View style={s.group}><Text style={s.strong}>{gear} · {reps}</Text>{steps.map((x,j)=><Text key={j}>{j+1}. {x}</Text>)}</View>}
    </View>)}
    <Text style={s.heading}>Log a workout</Text>
    {data.activities.map(([label],i)=><Action key={label} title={(i===activity?'✓ ':'')+label} press={()=>type(i)}/>)}
    <Text>Minutes</Text><TextInput style={s.field} keyboardType="number-pad" value={mins} onChangeText={duration}/>
    <Text>Effort · 1 to 10</Text><TextInput style={s.field} keyboardType="number-pad" value={effort} onChangeText={rate}/>
    <Text>Weight in kg · optional, used for this calculation only</Text><TextInput style={s.field} keyboardType="decimal-pad" value={kg} onChangeText={weight}/>
    {!!Number(kg)&&<Text>Estimated gross energy · {Math.round(met*3.5*Number(kg)*Number(mins)/200)} kcal. Includes resting energy. Keep separate from watch totals.</Text>}
    <Action title="Save session" press={()=>run('log',{title:name,activity,minutes:Number(mins),effort:Number(effort),kg:kg?Number(kg):null})}/>
    {Platform.OS!=='web'&&<View style={s.group}>
      <Text style={s.strong}>Offline workouts · {queued} pending</Text>
      <Text>Save a session securely on this phone, without body weight. Return to Training and sync when online while signed into the same account.</Text>
      {queueReady?<><Action title="Save offline" press={()=>void queueAction(()=>queueWorkout(Secure,queueKey,{title:name,minutes:Number(mins),effort:Number(effort)}))}/>
      {queued>0&&<><Action title="Sync pending workouts" press={()=>void queueAction(async()=>{const n=await syncOffline();Alert.alert(n+' workout(s) synced')})}/>
      <Action title="Discard pending workouts" press={()=>Alert.alert('Discard all unsynced workouts?','Saved server workouts are unaffected.',[{text:'Cancel',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>void queueAction(()=>Secure.deleteItemAsync(queueKey))}])}/></>}</>:<Text>Secure offline storage is unavailable.</Text>}
    </View>}
    {data.logs.slice(0,5).map((l,i)=><Text key={i}>{l.title} · {l.minutes} min · {l.kcal??'—'} kcal</Text>)}
  </View>
}
const s=StyleSheet.create({card:{margin:10,padding:18,gap:12,backgroundColor:'white',borderRadius:18},group:{gap:8,padding:12},field:{padding:12,borderWidth:1,borderColor:'#b5c6be',borderRadius:10},heading:{fontWeight:'800',fontSize:22},strong:{fontWeight:'600',color:'#15322a'},button:{padding:12,backgroundColor:'#e5f6d8',borderRadius:12}})

import Wellness,{WellnessData} from './Wellness'
import React,{useState,useEffect,useRef} from 'react'
import {SafeAreaView,Text,TextInput,ScrollView,View,Pressable,StyleSheet,Alert,RefreshControl,Linking} from 'react-native'
import {CameraView,useCameraPermissions} from 'expo-camera'
import * as Secure from 'expo-secure-store'
import {workoutQueueKey,syncWorkouts} from './offlineWorkouts'

const url=process.env.EXPO_PUBLIC_PEAK_URL!
const key='peak.session'
type Person={id:number,email?:string,name:string,role:string,plan:string,state:string,expires:number}
type State=WellnessData & {
  me:Person;members:Person[];preference:{club:number};clubs:{id:number,name:string,inside:number,capacity:number}[]
  visits:{uid:number,departure:number|null,arrival:number,club:number}[]
  classes:{id:number,title:string,start:number,capacity:number,club:number,cancelled:number}[]
  bookings:{cid:number,uid:number,status:string}[];counts:{cid:number,n:number}[]
  workouts:{id:number,title:string,instructions:string,done:number|null}[]
  notices:{id:number,body:string}[]
}
type Pass={modules:boolean[][],expires:number,code:string}
function Button({text,onPress}:{text:string,onPress:()=>void}){
  return <Pressable accessibilityRole="button" style={s.button} onPress={onPress}><Text style={s.bold}>{text}</Text></Pressable>
}
export default function Peak(){
  const [state,set]=useState<State|null>(null),[email,mail]=useState(''),[password,pwd]=useState(''),[otp,setOtp]=useState('')
  const [qr,pass]=useState<Pass|null>(null),[scanning,scan]=useState(false),[permission,ask]=useCameraPermissions()
  const [pending,wait]=useState(false),lock=useRef(false),[tab,select]=useState('Club')
  const [code,input]=useState('')
  async function api(path:string,body?:object){
    const token=await Secure.getItemAsync(key)
    const r=await fetch(url+'/api/'+path,{method:body?'POST':'GET',credentials:'omit',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+(token||'')},body:body?JSON.stringify(body):undefined})
    const json=await r.json()
    if(r.status===401){await Secure.deleteItemAsync(key);set(null);pass(null)}
    if(!r.ok)throw Error(json.error||'Request failed')
    return json
  }
  async function run(action='',body:object={}){
    if(lock.current)return
    lock.current=true;wait(true)
    try{
      if(action){
        const result=await api(action,body)
        if(action==='login'){await Secure.setItemAsync(key,result.token);pwd('');setOtp('')}
        if(action==='logout'){await Secure.deleteItemAsync(key);set(null);pass(null);select('Club');return}
        if(action==='pass')pass(result)
        if(action==='enter')input('')
        if(result.message)Alert.alert(result.message)
      }
      set(await api('state'))
    }catch(e){Alert.alert('Peak',String(e))}
    finally{wait(false);lock.current=false}
  }
  async function syncOffline(){
    if(lock.current||!state||state.me.role!=='Member')throw Error('Sign in to your member account first.')
    lock.current=true;wait(true)
    try{
      const n=await syncWorkouts(Secure,workoutQueueKey(url,state.me.id,state.me.email),entry=>api('log',entry))
      set(await api('state'))
      return n
    }finally{wait(false);lock.current=false}
  }
  useEffect(()=>{Secure.getItemAsync(key).then(t=>{if(t)void run()})},[])
  useEffect(()=>{
    if(!qr)return
    const timer=setTimeout(()=>pass(null),Math.max(0,qr.expires-Date.now()))
    return ()=>clearTimeout(timer)
  },[qr])
  if(!state)return <SafeAreaView style={s.page}><View style={s.card}>
    <Text style={s.heading}>Peak Athletic Club</Text>
    <TextInput style={s.field} placeholder="Email" value={email} onChangeText={mail} keyboardType="email-address" autoCapitalize="none"/>
    <TextInput style={s.field} placeholder="Password" secureTextEntry value={password} onChangeText={pwd}/>
    <TextInput style={s.field} placeholder="Authenticator code if enabled" accessibilityLabel="Authenticator code" keyboardType="number-pad" maxLength={6} value={otp} onChangeText={setOtp}/>
    <Button text={pending?'Connecting…':'Sign in'} onPress={()=>run('login',{email,password,otp,native:true})}/>
  </View></SafeAreaView>
  const me=state.me,member=me.role==='Member',desk=['Owner','Staff'].includes(me.role)
  const club=state.preference.club
  return <SafeAreaView style={s.page}><ScrollView refreshControl={<RefreshControl refreshing={pending} onRefresh={()=>run()}/>}>
    <View style={s.card}><Text style={s.heading}>{me.name}</Text><Text>{me.role} · {me.plan||'Peak'} {member?(me.expires>Date.now()?me.state:'Inactive'):''}</Text>
    <ScrollView horizontal>{['Club','Classes','Training',...(member?['Nutrition','Devices']:[]),'Inbox'].map(k=><Button key={k} text={k===tab?'• '+k:k} onPress={()=>{select(k);scan(false);void run()}}/>)}</ScrollView></View>
    {tab==='Club'&&<View style={s.card}>
      {state.clubs.map(c=><Button key={c.id} text={(club===c.id?'✓ ':'')+c.name+' · '+c.inside+'/'+c.capacity} onPress={()=>run('choose',{club:c.id})}/>)}
      {member&&<Button text="Generate two-minute pass" onPress={()=>run('pass')}/>}
      {member&&qr&&<View style={{alignItems:'center',padding:20}}>{qr.modules.map((row,y)=><View key={y} style={{flexDirection:'row'}}>{row.map((bit,x)=><View key={x} style={{width:8,height:8,backgroundColor:bit?'black':'white'}}/>)}</View>)}<Text selectable>{qr.code}</Text></View>}
      {desk&&<>
        <Button text={scanning?'Stop camera':'Scan QR'} onPress={async()=>{if(permission?.granted||(await ask()).granted)scan(!scanning)}}/>
        {scanning&&<CameraView style={{height:300}} barcodeScannerSettings={{barcodeTypes:['qr']}} onBarcodeScanned={({data})=>{scan(false);void run('enter',{code:data})}}/>}
        <TextInput style={s.field} placeholder="Or paste pass code" value={code} onChangeText={input}/>
        <Button text="Check in" onPress={()=>run('enter',{code})}/>
      </>}
      {state.visits.filter(v=>v.club===club&&(member||!v.departure)).slice(0,40).map(v=><View key={v.uid+'-'+v.arrival}><Text>{state.members.find(m=>m.id===v.uid)?.name} · {new Date(v.arrival).toLocaleString()}</Text>{desk&&<Button text="Check out" onPress={()=>run('exit',{uid:v.uid})}/>}</View>)}
    </View>}
    {tab==='Classes'&&state.classes.filter(c=>!c.cancelled&&c.club===club&&c.start>Date.now()).map(c=>{
      const b=state.bookings.find(x=>x.uid===me.id&&x.cid===c.id&&x.status!=='Cancelled')
      const count=state.counts.find(x=>x.cid===c.id)?.n||0
      return <View key={c.id} style={s.card}><Text style={s.bold}>{c.title} · {count}/{c.capacity}</Text><Text>{new Date(c.start).toLocaleString()}</Text>
        {member?<Button text={b?b.status+' · Leave':count>=c.capacity?'Join waitlist':'Reserve'} onPress={()=>run(b?'leave':'book',{cid:c.id})}/>:state.bookings.filter(x=>x.cid===c.id&&x.status!=='Cancelled').map(x=><Text key={x.uid}>{state.members.find(m=>m.id===x.uid)?.name} · {x.status}</Text>)}
      </View>
    })}
    {member&&<Wellness key={me.id+tab} tab={tab} data={state} run={run} api={api} queueKey={workoutQueueKey(url,me.id,me.email)} syncOffline={syncOffline}/>}
    {tab==='Training'&&state.workouts.map(w=><View key={w.id} style={s.card}><Text style={s.bold}>{w.title}</Text><Text>{w.instructions}</Text>{member&&!w.done&&<Button text="Complete" onPress={()=>run('complete',{id:w.id})}/>}</View>)}
    {tab==='Inbox'&&<View style={s.card}>{state.notices.map(n=><Text key={n.id}>{n.body}</Text>)}<Button text="Mark read" onPress={()=>run('read')}/></View>}
    <View style={s.card}><Button text="Open full web dashboard" onPress={()=>Linking.openURL(url)}/><Button text="Sign out" onPress={()=>run('logout')}/></View>
  </ScrollView></SafeAreaView>
}
const s=StyleSheet.create({page:{flex:1,backgroundColor:'#13231f',paddingTop:28},card:{backgroundColor:'white',padding:20,margin:10,borderRadius:18,gap:12},heading:{fontSize:26,fontWeight:'800'},bold:{fontWeight:'700',color:'#13231f'},button:{backgroundColor:'#c2fa68',padding:14,borderRadius:12,marginRight:6},field:{borderWidth:1,borderColor:'#ccd6d0',padding:14,borderRadius:8}})

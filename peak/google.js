const {createHash,randomBytes}=require('node:crypto')
const random=()=>randomBytes(32).toString('base64url')
const sha=s=>createHash('sha256').update(s).digest('base64url')

// Browser binding and PKCE are independent of the provider's account identifier.
module.exports=function google({config,demo,one,run,check,verify,issue,session,hash,field}){
  const {GOOGLE_CLIENT_ID:client_id,GOOGLE_CLIENT_SECRET:client_secret,APP_URL:base}=config
  const enabled=Boolean(!demo&&client_id&&client_secret&&/^https:\/\//.test(base||''))
  const redirect_uri=enabled?base.replace(/\/$/,'')+'/google/callback':null
  const flows=new Map()
  function save(flow){
    for(const [id,value] of flows)if(value.expires<Date.now())flows.delete(id)
    check(flows.size<1000,'Please try again later.',429)
    const id=random()
    flows.set(id,{...flow,expires:Date.now()+300000})
    return id
  }
  async function start(key,b){
    check(enabled,'Google is unavailable.',403)
    const state=random(),verifier=random()
    let uid
    if(b.link){
      const u=await session(key)
      const row=await one('SELECT hash FROM users WHERE id=?',u.id)
      check(hash(field(b.current,128),row.hash.split(':')[0])===row.hash,'Incorrect password.')
      await verify(u.id,b.otp)
      uid=u.id
    }
    const id=save({state,verifier,uid,key:uid?key:null})
    const params=new URLSearchParams({client_id,redirect_uri,response_type:'code',scope:'openid email',state,
      code_challenge:sha(verifier),code_challenge_method:'S256',prompt:'select_account'})
    return {id,url:'https://accounts.google.com/o/oauth2/v2/auth?'+params}
  }
  async function callback(id,params){
    const flow=flows.get(id)
    check(enabled&&flow?.verifier&&flow.expires>Date.now()&&flow.state===params.get('state')&&params.get('code'),'Invalid Google callback.')
    flows.delete(id)
    const resp=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
      body:new URLSearchParams({code:params.get('code'),client_id,client_secret,redirect_uri,grant_type:'authorization_code',code_verifier:flow.verifier})})
    const access=resp.ok&&(await resp.json()).access_token
    check(access,'Google authorization failed.')
    const profile=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{redirect:'error',signal:AbortSignal.timeout(7000),headers:{Authorization:'Bearer '+access}})
    const info=profile.ok&&await profile.json()
    check(info.email_verified===true&&typeof info.sub==='string'&&info.sub.length>0,'Verified Google account required.')
    if(flow.uid){
      const user=await session(flow.key)
      check(user.id===flow.uid&&user.email===info.email?.toLowerCase(),'Use the Google account matching your club email.')
      await run('INSERT INTO google_links(uid,subject) VALUES(?,?) ON CONFLICT DO NOTHING',user.id,info.sub)
      check(await one('SELECT uid FROM google_links WHERE uid=? AND subject=?',user.id,info.sub),'Already linked.')
      return {linked:true}
    }
    const link=await one('SELECT uid FROM google_links WHERE subject=?',info.sub)
    check(link,'Link Google from Account first.')
    return {id:save({subject:info.sub,uid:link.uid})}
  }
  async function finish(id,otp){
    const flow=flows.get(id)
    check(flow?.subject&&flow.expires>Date.now(),'Restart Google sign-in.')
    flows.delete(id)
    check(await one('SELECT uid FROM google_links WHERE uid=? AND subject=?',flow.uid,flow.subject),'Link removed.')
    await verify(flow.uid,otp)
    return issue(flow.uid)
  }
  return {enabled,start,callback,finish}
}

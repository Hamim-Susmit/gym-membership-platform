const {randomBytes,createHmac}=require('node:crypto')
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const day=86400000
function otp(secret,step){
  const bits=[...secret].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join('')
  const key=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2)))
  const counter=Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac=createHmac('sha1',key).update(counter).digest()
  return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0')
}
const articles=[
  ['Trial and pricing','A trial lasts seven days and ends without a charge. Compare paid plans under Explore clubs.'],
  ['Book a class or cancel a reservation','Sign in, open Classes and choose a session. Full classes offer a waitlist. Cancel from your reservations.'],
  ['Billing and renewal','Open Billing for receipts and payment options. Use the billing portal for an online subscription.'],
  ['Freeze membership for vacation','Eligible offline members can pause in Billing after checkout. This releases reservations and does not extend expiry.'],
  ['Health and watch sync','Use Devices to review sharing options. Health data requires your permission and a compatible device.'],
  ['Equipment repair','Report a machine problem to the front desk or open a Support ticket.'],
  ['Food and calories','Use Nutrition to log portions and water. Workout calories are estimates.'],
  ['Password and authentication','Manage your password and authenticator under Account. Contact your club if you lose your authenticator.']
]
function retrieve(q){
  const words=[...new Set(q.toLowerCase().match(/[a-z]{4,}/g)||[])].filter(w=>!['what','when','where','with','have','does','your','from','about','that'].includes(w))
  return articles.map(([title,body])=>({title,body,score:words.filter(w=>(title+' '+body).toLowerCase().includes(w)).length}))
    .filter(x=>x.score).sort((a,b)=>b.score-a.score).slice(0,2)
}
function community({one,all,run,update,atomic,check,number,field,email,hash,digest,token,notify,demo,config}){
  const relay=!demo && /^https:\/\//.test(config.RELAY_URL||'') && !!config.RELAY_TOKEN
  const deliver=async payload=>{
    const res=await fetch(config.RELAY_URL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Authorization:'Bearer '+config.RELAY_TOKEN,'Content-Type':'application/json','Idempotency-Key':payload.id},
      body:JSON.stringify(payload)})
    if(!res.ok)throw Error('Relay unavailable')
  }
  async function verify(uid,code,requireActive=false){
    const factor=await one('SELECT * FROM factors WHERE uid=?',uid)
    if(!factor||factor.last_step<0){
      check(!requireActive,'Set up an authenticator first.')
      return
    }
    await consume(factor,code)
  }
  async function consume(factor,code){
    const step=Math.floor(Date.now()/30000)
    const match=[step,step-1,step+1].find(t=>otp(factor.secret,t)===code)
    check(match && await update('UPDATE factors SET last_step=? WHERE uid=? AND secret=? AND last_step<?',match,factor.uid,factor.secret,match),
      'Enter a fresh authenticator code.',401)
  }
  async function publicAction(action,b){
    if(action==='ask'){
      const sources=retrieve(field(b.question,240))
      let answer=sources.map(x=>x.body).join(' ')||'Contact the club below for help with this question.'
      let generated=false
      // Only send public articles. No account information or visitor text leaves the service.
      if(sources.length&&!demo&&config.HELP_MODEL&&config.HELP_KEY&&/^https:\/\//.test(config.HELP_URL||'')){
        try{
          const res=await fetch(config.HELP_URL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),
            headers:{Authorization:'Bearer '+config.HELP_KEY,'Content-Type':'application/json'},
            body:JSON.stringify({model:config.HELP_MODEL,messages:[{role:'user',content:'Summarize only these gym help articles briefly. Keep all limitations. '+answer}]})})
          const text=res.ok&&(await res.json()).choices?.[0]?.message?.content
          if(typeof text==='string'&&text.trim()){answer=text.slice(0,900);generated=true}
        }catch{}
      }
      return {answer,generated,sources:sources.map(s=>s.title)}
    }
    if(action==='inquire'){
      check(['Contact','Careers','Trial reminder'].includes(b.topic),'Choose an inquiry type.')
      check(await one('SELECT id FROM clubs WHERE id=?',number(b.club)),'Unknown location.')
      const address=email(b.email)
      if(b.topic==='Trial reminder'){
        check(relay&&b.consent==='yes','A reminder requires email consent and an enabled relay.')
        if(await one('SELECT id FROM leads WHERE email=? AND topic=? AND created>?',address,b.topic,Date.now()-day))
          return {message:'Request recorded.'}
      }
      await run('INSERT INTO leads(id,club,email,topic,body,created) VALUES(?,?,?,?,?,?)',
        token(),b.club,address,b.topic,field(b.body,500),Date.now())
      return {message:'Request recorded.'}
    }
    check(relay,'Contact the front desk for account recovery.',403)
    if(action==='recover'){
      const u=await one('SELECT id,email FROM users WHERE email=?',email(b.email))
      if(u){
        const code=token()
        if(await update('INSERT INTO resets VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET proof=excluded.proof,expires=excluded.expires WHERE resets.expires<?',
          u.id,digest(code),Date.now()+900000,Date.now()+840000)){
          void deliver({id:token(),channel:'email',to:u.email,body:'Peak password reset code (15 minutes): '+code}).catch(()=>console.error('Recovery delivery failed'))
        }
      }
      return {message:'If eligible, check your email for a reset code.'}
    }
    check(action==='reset','Unknown request.')
    return atomic(async()=>{
      const r=await one('SELECT uid FROM resets WHERE proof=? AND expires>?',digest(field(b.proof,48,48)),Date.now())
      check(r,'Invalid or expired recovery code.')
      await verify(r.uid,b.otp)
      await run('UPDATE users SET hash=? WHERE id=?',hash(field(b.password,128,10)),r.uid)
      await run('DELETE FROM sessions WHERE uid=?',r.uid)
      await run('DELETE FROM passes WHERE uid=?',r.uid)
      await run('DELETE FROM resets WHERE uid=?',r.uid)
      return {message:'Password updated. Sign in again.'}
    })
  }
  async function state(u,club){
    const result={relay,twoFactor:!!await one('SELECT uid FROM factors WHERE uid=? AND last_step>=0',u.id),
      outreach:await one('SELECT birthday,channel FROM outreach WHERE uid=?',u.id),
      videos:await all('SELECT * FROM demonstrations')}
    if(['Owner','Staff'].includes(u.role))
      result.leads=await all('SELECT * FROM leads WHERE club=? AND closed=0 ORDER BY created DESC',club)
    if(u.role==='Owner')result.jobs=await all('SELECT * FROM vacancies WHERE club=?',club)
    if(u.role==='Trainer')result.bio=await one('SELECT * FROM biographies WHERE uid=?',u.id)
    return result
  }
  async function act(u,club,a,b){
    const owner=u.role==='Owner'
    switch(a){
      case 'unlinkGoogle':
        await run('DELETE FROM google_links WHERE uid=?',u.id)
        await run('DELETE FROM sessions WHERE uid=?',u.id)
        break
      case 'setupFactor':case 'disableFactor':{
        const old=(await one('SELECT hash FROM users WHERE id=?',u.id)).hash
        check(hash(field(b.current,128),old.split(':')[0])===old,'Incorrect password.')
        if(a==='disableFactor'){
          await verify(u.id,b.otp,true)
          await run('DELETE FROM factors WHERE uid=?',u.id)
          await run('DELETE FROM sessions WHERE uid=?',u.id)
          return {}
        }
        const secret=Array.from(randomBytes(32),v=>alphabet[v&31]).join('')
        check(await update('INSERT INTO factors VALUES(?,?,-1) ON CONFLICT(uid) DO UPDATE SET secret=excluded.secret WHERE factors.last_step=-1',u.id,secret),'Already enabled.')
        return {secret}
      }
      case 'confirmFactor':{
        const f=await one('SELECT * FROM factors WHERE uid=? AND last_step=-1',u.id)
        check(f,'Request a setup key.')
        await consume(f,b.otp)
        await run('DELETE FROM sessions WHERE uid=?',u.id)
        return {}
      }
      case 'preferences':{
        check(u.role==='Member'&&['off','email','sms'].includes(b.channel),'Invalid preference.')
        check(b.channel==='off'||(relay&&b.consent==='yes'),'Confirm your delivery preference.')
        if(b.channel==='sms')check(/^\+[1-9]\d{7,14}$/.test(u.phone||''),'Save an international phone number first.')
        const md=b.birthday||''
        check(!md||(/^\d\d-\d\d$/.test(md)&&!isNaN(Date.parse('2000-'+md))&&new Date('2000-'+md).toISOString().slice(5,10)===md),'Enter MM-DD.')
        const prev=await one('SELECT birthday FROM outreach WHERE uid=?',u.id)
        check(!prev?.birthday||!md||prev.birthday===md,'Birthday already saved.')
        await run('INSERT INTO outreach VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET birthday=excluded.birthday,channel=excluded.channel',u.id,md,b.channel)
        await run('DELETE FROM deliveries WHERE uid=? AND sent IS NULL',u.id)
        break
      }
      case 'biography':
        check(u.role==='Trainer','Trainer only.',403)
        await run('INSERT INTO biographies VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET specialty=excluded.specialty,bio=excluded.bio',u.id,field(b.specialty,80),field(b.bio,300))
        break
      case 'closeLead':
        check(owner||u.role==='Staff','Desk only.',403)
        check(await update('UPDATE leads SET closed=1 WHERE id=? AND club=?',field(b.ref),club),'Unknown request.')
        break
      case 'job':
        check(owner,'Owner only.',403)
        await run('INSERT INTO vacancies VALUES(?,?,?,?)',token(),club,field(b.title),field(b.description,500))
        break
      case 'removeJob':
        check(owner,'Owner only.',403)
        await run('DELETE FROM vacancies WHERE id=? AND club=?',field(b.ref),club)
        break
      case 'video':{
        check(owner,'Owner only.',403)
        const title=field(b.title)
        if(!b.url)await run('DELETE FROM demonstrations WHERE title=?',title)
        else {
          const url=field(b.url,500)
          check(/^https:\/\/[^\s]+$/i.test(url),'Use an HTTPS video URL.')
          await run('INSERT INTO demonstrations VALUES(?,?) ON CONFLICT(title) DO UPDATE SET url=excluded.url',title,url)
        }
        break
      }
      default:return null
    }
    return {}
  }
  async function campaigns(now){
    const date=new Date(now).toISOString(),year=Number(date.slice(0,4))
    await atomic(async()=>{
      for(const m of await all("SELECT u.id,u.expires,o.birthday,o.channel FROM users u JOIN outreach o ON o.uid=u.id WHERE u.role='Member' AND u.state='Active'")){
        const queue=async(kind,due,body)=>{
          if(await update('INSERT INTO reminders VALUES(?,?,?) ON CONFLICT DO NOTHING',m.id,kind,due)){
            await notify(m.id,body)
            if(relay&&m.channel!=='off')await run('INSERT INTO deliveries(id,uid,body) VALUES(?,?,?)',token(),m.id,body)
          }
        }
        if(m.birthday===date.slice(5,10))await queue('birthday',year,'Happy birthday! We added 25 loyalty points.')
        if(m.expires&&m.channel!=='off'){
          if(m.expires>now&&m.expires<=now+3*day&&relay)
            await run('INSERT INTO deliveries(id,uid,body) VALUES(?,?,?) ON CONFLICT DO NOTHING',digest('renew:'+m.id+':'+m.expires),m.id,'Your term is ending soon. Check Billing for renewal options.')
          if(m.expires<=now-14*day&&m.expires>now-30*day)
            await queue('return',m.expires,'Ready to return? Explore the current class schedule and membership options.')
        }
      }
    })
    if(!relay)return
    for(const d of await all('SELECT d.*,u.email,u.phone,o.channel FROM deliveries d JOIN users u ON u.id=d.uid JOIN outreach o ON o.uid=u.id WHERE d.sent IS NULL AND d.attempts<5 LIMIT 50')){
      if(d.channel==='off')continue
      await run('UPDATE deliveries SET attempts=attempts+1 WHERE id=?',d.id)
      try{
        await deliver({id:d.id,to:d.channel==='sms'?d.phone:d.email,channel:d.channel,body:d.body})
        await run('UPDATE deliveries SET sent=? WHERE id=?',now,d.id)
      }catch{console.error('Campaign delivery failed')}
    }
    for(const l of await all("SELECT * FROM leads WHERE topic='Trial reminder' AND closed=0 AND created<? LIMIT 50",now-day)){
      if(!await one('SELECT id FROM users WHERE email=?',l.email)&&l.created>now-7*day){
        try{await deliver({id:l.id,channel:'email',to:l.email,body:'Your requested reminder to finish registering for a Peak trial.'})}
        catch{continue}
      }
      await run('UPDATE leads SET closed=1 WHERE id=?',l.id)
    }
  }
  const directory=async()=>({relay,jobs:await all('SELECT * FROM vacancies'),
    coaches:await all("SELECT u.id,u.name,b.specialty,b.bio FROM biographies b JOIN users u ON u.id=b.uid WHERE u.role='Trainer'")})
  return {directory,state,publicAction,act,verify,campaigns}
}
module.exports={community,otp,retrieve}

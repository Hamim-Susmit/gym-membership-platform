const test=require('node:test'),assert=require('node:assert/strict'),{open}=require('../store')
async function club(t,demo=true){
 const db=await open(':memory:',demo)
 t.after(()=>db.close())
 const actor=async name=>db.session(await db.login(name+'@peak.test','PeakDemo24!'))
 return {db,actor}
}
test('Class attendance and missed session after the scheduled start',async t=>{
 const {db,actor}=await club(t), coach=await actor('trainer')
 const real=Date.now,begin=Date.now()+10*3600000
 t.after(()=>Date.now=real)
 await db.change(coach,'schedule',{title:'Practice',start:begin,minutes:30,capacity:2})
 const cid=(await db.snapshot(coach)).classes.find(x=>x.title==='Practice').id
 for(const name of ['member','user1'])await db.change(await actor(name),'book',{cid})
 await assert.rejects(db.change(coach,'attendance',{uid:4,cid,status:'Attended'}))
 Date.now=()=>begin+5000
 for(const [uid,status] of [[4,'Attended'],[5,'Missed']])await db.change(coach,'attendance',{uid,status,cid})
 assert.deepEqual((await db.snapshot(coach)).bookings.filter(b=>b.cid===cid).map(x=>x.status).sort(),['Attended','Missed'])
})
test('Unpaid and expired memberships cannot check in',async t=>{
 const {db,actor}=await club(t),owner=await actor('owner')
 const {id}=await db.change(owner,'create',{name:'Guest',email:'guest@peak.test',password:'PeakDemo24!',role:'Member'})
 for(const uid of [id,19])await assert.rejects(db.change(owner,'enter',{uid}))
})
test('Returning from a vacation does not silently rebook released classes',async t=>{
 const {db,actor}=await club(t),m=await actor('member')
 await db.change(m,'book',{cid:1})
 await db.change(m,'vacation',{days:1})
 await db.change(m,'vacation',{resume:true})
 assert.equal((await db.snapshot(m)).bookings.find(x=>x.cid===1).status,'Cancelled')
})
async function billing(t){
 const prev={...process.env},fetch0=global.fetch
 t.after(()=>{global.fetch=fetch0;process.env=prev})
 Object.assign(process.env,{OWNER_EMAIL:'owner@peak.test',OWNER_PASSWORD:'PeakDemo24!',STRIPE_SECRET_KEY:'fixture',STRIPE_WEBHOOK_SECRET:'fixture',APP_URL:'https://example.test'})
 const {db,actor}=await club(t,false),owner=await actor('owner')
 await db.change(owner,'create',{name:'Trial',email:'guest@peak.test',password:'PeakDemo24!',role:'Member'})
 const m=await actor('guest'),sessions=[]
 global.fetch=async(url,opt)=>{
 if(url.endsWith('/checkout/sessions'))sessions.push([opt.headers['Idempotency-Key'],String(opt.body)])
 return {ok:true,json:async()=>({id:'cus_qa',url:'https://example.test/checkout'})}
 }
 const now=Math.floor(Date.now()/1000)
 let n=0
 async function send(type,id,end,price){
 const raw=JSON.stringify({type,id:'evt_'+ ++n,created:now,data:{object:{id,customer:'cus_qa',subscription:'sub_test',status:'paid',currency:'usd',amount_paid:6900,amount_remaining:6900,subscription_details:{metadata:{peak_plan:'Plus',peak_club:'1'}},lines:{data:[{period:{end},pricing:{price_details:{price}}}]}}}})
 const sig=require('node:crypto').createHmac('sha256','fixture').update(now+'.'+raw).digest('hex')
 return db.webhook(raw,'t='+now+',v1='+sig)
 }
 await db.redirect(m,'checkout',{plan:'Plus'})
 return {db,m,send,now,sessions,actor}
}
test('Paid subscription goes past due and returns to active after successful next invoice',async t=>{
 const {db,m,send,now,actor}=await billing(t)
 await send('invoice.paid','in_a',now+2592000)
 await send('invoice.payment_failed','in_b',now+5184000)
 assert.equal((await db.snapshot(m)).billing.status,'past_due')
 assert.equal((await db.snapshot(await actor('owner'))).outstanding[0].cents,6900)
 assert.equal((await db.snapshot(m)).outstanding,undefined)
 await send('invoice.paid','in_b',now+5184000)
 assert.equal((await db.snapshot(await actor('guest'))).billing.status,'active')
 assert.equal((await db.snapshot(m)).payments.length,2)
 assert.equal((await db.snapshot(await actor('owner'))).outstanding.length,0)
 assert((await db.redirect(m,'portal',{})).url)
})
test('Changing the checkout plan on the same day uses a distinct request key',async t=>{
 const {db,m,sessions}=await billing(t)
 await db.redirect(m,'checkout',{plan:'Annual'})
 assert.notEqual(sessions[0][1],sessions[1][1])
 assert.notEqual(sessions[0][0],sessions[1][0])
 await db.redirect(m,"checkout",{plan:"Plus"})
 assert.equal(sessions[0][0],sessions[2][0])
})
test('A late failure notification for an already paid invoice keeps the account active',async t=>{
 const {db,m,send,now}=await billing(t)
 await send('invoice.paid','in_a',now+2592000)
 await send('invoice.payment_failed','in_a',now+2592000)
 assert.equal((await db.snapshot(m)).billing.status,'active')
})
test('Add, rename and select a club, provision equipment and prevent duplicate machines',async t=>{
 const {db,actor}=await club(t),owner=await actor('owner')
 const c={name:'Gym East',address:'123 Example St',hours:'9-5',amenities:'Pool',capacity:25}
 await db.change(owner,'club',c)
 const id=(await db.snapshot(owner)).clubs.find(x=>x.name===c.name).id
 await db.change(owner,'club',{...c,id,name:'Gym South'})
 await db.change(owner,'choose',{club:id})
 const e={label:'Rower 03',zone:'Cardio'}
 await db.change(owner,'machine',e)
 await assert.rejects(db.change(owner,'machine',e),{status:409})
 const state=await db.snapshot(owner)
 assert.equal(state.clubs.find(x=>x.id===id).name,'Gym South')
 assert.equal(state.equipment.find(x=>x.label===e.label).club,id)
})
test('Guest pass revocation, admission and separate departure',async t=>{
 const {db,actor}=await club(t),m=await actor('member'),s=await actor('staff')
 await db.change(s,'enter',{uid:m.id})
 await db.change(m,'guest',{name:'Guest 1'})
 const id=(await db.snapshot(m)).guests[0].id
 await db.change(m,'revoke',{id})
 await assert.rejects(db.change(s,'admit',{id}),{status:409})
 await db.change(m,'guest',{name:'Guest 2'})
 const other=(await db.snapshot(m)).guests[0].id
 await db.change(s,'admit',{id:other})
 const inside=(await db.snapshot(m)).clubs[0].inside
 await db.change(s,'depart',{id:other})
 assert.equal((await db.snapshot(m)).clubs[0].inside,inside-1)
})
test('Profile edits survive a new session',async t=>{
 const {db,actor}=await club(t),m=await actor('member')
 await db.change(m,'profile',{name:'New Name',phone:'5550100'})
 const updated=await actor('member')
 assert.equal(updated.name,'New Name')
 assert.equal(updated.phone,'5550100')
})
test('Food catalog IDs, names, energy and macros are internally valid',()=>{
 const foods=require('../foods.json')
 assert.equal(new Set(foods.map(f=>f[0])).size,foods.length)
 assert.equal(foods.length,7233)
 assert.ok(foods.every(([id,name,...v])=>Number.isInteger(id)&&id>0&&name&&v.length===4&&v.every(n=>Number.isFinite(n)&&n>=0)))
})

const {otp}=require('../community')
test('Authenticator setup, session revocation, time counter and replay protection',async t=>{
 assert.equal(otp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',1), '287082')
 const {db,actor}=await club(t)
 const password='PeakDemo24!',login=code=>db.login('member@peak.test',password,code)
 const key=await login(),u=await db.session(key)
 await assert.rejects(db.change(u,'setupFactor',{current:'wrong'}))
 const {secret}=await db.change(u,'setupFactor',{current:password})
 const step=Math.floor(Date.now()/30000)
 await db.change(u,'confirmFactor',{otp:otp(secret,step-1)})
 await assert.rejects(db.session(key))
 await assert.rejects(login())
 const code=otp(secret,step)
 const state=await db.snapshot(await db.session(await login(code)))
 assert.equal(state.twoFactor,true)
 assert(!JSON.stringify(state).includes(secret))
 await assert.rejects(login(code))
 await assert.rejects(db.change(u,'setupFactor',{current:password}))
 assert.equal((await db.snapshot(await actor('staff'))).twoFactor,false)
})
test('Public directory separates job listings, coach profiles and private branch inquiries',async t=>{
 const {db,actor}=await club(t),owner=await actor('owner'),member=await actor('member')
 const job={title:'Trainer',description:'Morning classes'}
 await assert.rejects(db.change(member,'job',job))
 await db.change(owner,'job',job)
 await db.change(await actor('trainer'),'biography',{specialty:'Cycling',bio:'I teach spin.'})
 await db.publicAction('inquire',{topic:'Careers',club:2,email:'apply@example.test',body:'Interested'})
 const directory=await db.catalog()
 assert.equal(directory.coaches[0].specialty,'Cycling')
 assert.equal(directory.jobs[0].title,job.title)
 assert(!JSON.stringify(directory).includes('apply@example.test'))
 assert.equal((await db.snapshot(owner)).leads.length,0)
 assert.equal((await db.snapshot(member)).leads,undefined)
 await db.change(owner,'choose',{club:2})
 const lead=(await db.snapshot(owner)).leads[0]
 await db.change(owner,'closeLead',{ref:lead.id})
 assert.equal((await db.snapshot(owner)).leads.length,0)
 await assert.rejects(db.change(owner,'video',{title:'Wall push-up',url:'file:///unavailable'}))
 await db.change(owner,'video',{title:'Wall push-up',url:'https://example.test/video'})
 assert.equal((await db.snapshot(member)).videos.length,1)
 assert((await db.publicAction('ask',{question:'freeze for vacation'})).answer.includes('Billing'))
 assert.equal((await db.publicAction('ask',{question:'unknown'})).sources.length,0)
})
test('Birthday credit is issued only once per calendar year and demo delivery is off',async t=>{
 const {db,actor}=await club(t),u=await actor('member')
 const birthday=new Date().toISOString().slice(5,10)
 await assert.rejects(db.change(u,'preferences',{birthday,channel:'email',consent:'yes'}))
 await db.change(u,'preferences',{birthday,channel:'off'})
 const before=(await db.snapshot(u)).points
 await db.remind()
 await db.remind()
 assert.equal((await db.snapshot(u)).points,before+25)
})
test('Relay fixtures cover opt-in, reminders, account recovery and private FAQ summarization',async t=>{
 const fetch0=global.fetch,requests=[]
 global.fetch=async(url,opts)=>{
   requests.push(JSON.parse(opts.body))
   return {ok:true,json:async()=>({choices:[{message:{content:'Seven days.'}}]})}
 }
 const config={OWNER_EMAIL:'owner@peak.test',OWNER_PASSWORD:'PeakDemo24!',RELAY_URL:'https://relay.test',RELAY_TOKEN:'fixture',
   HELP_URL:'https://help.test',HELP_MODEL:'fixture',HELP_KEY:'test'}
 const db=await open(':memory:',false,config)
 t.after(()=>{global.fetch=fetch0;return db.close()})
 const email='test@example.test',password=config.OWNER_PASSWORD
 const owner=await db.session(await db.login(config.OWNER_EMAIL,password))
 await db.change(owner,'create',{role:'Member',email,name:'Tester',password})
 const key=await db.login(email,password),u=await db.session(key)
 const answer=await db.publicAction('ask',{question:'trial pricing for test@example.test'})
 assert(answer.generated)
 assert(!JSON.stringify(requests[0]).includes(email))
 await db.publicAction('recover',{email})
 const proof=requests.at(-1).body.split(' ').pop()
 const args={proof,password:'next-password'}
 await db.publicAction('reset',args)
 await assert.rejects(db.publicAction('reset',args))
 await assert.rejects(db.session(key))
 const member=await db.session(await db.login(email,args.password))
 await assert.rejects(db.change(member,'preferences',{channel:'email'}))
 const now=Date.now()+2*86400000
 await db.change(member,'preferences',{channel:'email',consent:'yes',birthday:new Date(now).toISOString().slice(5,10)})
 for(const address of [email,'unregistered@example.test'])
   await db.publicAction('inquire',{email:address,topic:'Trial reminder',club:1,body:'Reminder',consent:'yes'})
 await db.remind(now)
 await db.remind(now)
 assert.equal(requests.filter(r=>r.body?.includes('birthday')).length,1)
 assert.equal(requests.filter(r=>r.body?.includes('finish registering')).length,1)
 assert.equal(requests.at(-1).to,'unregistered@example.test')
})
test('Google code flow requires explicit linking, state, matching email and one-use completion',async t=>{
 const cfg={OWNER_EMAIL:'owner@peak.test',OWNER_PASSWORD:'PeakDemo24!',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'fixture',APP_URL:'https://example.test'}
 const db=await open(':memory:',false,cfg)
 const original=global.fetch
 t.after(()=>{global.fetch=original;return db.close()})
 const key=await db.login(cfg.OWNER_EMAIL,cfg.OWNER_PASSWORD)
 let address='different@example.test'
 global.fetch=async(url,options)=>{
   if(url.endsWith('/token')){
     assert(options.body.get('code_verifier'))
     assert.equal(options.body.get('redirect_uri'),'https://example.test/google/callback')
     return {ok:true,json:async()=>({access_token:'fixture'})}
   }
   assert.equal(options.headers.Authorization,'Bearer fixture')
   return {ok:true,json:async()=>({sub:'google-id',email:address,email_verified:true})}
 }
 const flow=async link=>{
   const {url,id}=await db.google.start(key,{link,current:cfg.OWNER_PASSWORD})
   const params=new URL(url).searchParams
   assert.equal(params.get('code_challenge_method'),'S256')
   await assert.rejects(db.google.callback(id,new URLSearchParams('code=test&state=wrong')))
   params.set('code','test')
   return db.google.callback(id,params)
 }
 await assert.rejects(flow(true))
 address=cfg.OWNER_EMAIL
 await assert.rejects(flow(false))
 assert((await flow(true)).linked)
 const {id}=await flow(false)
 const user=await db.session(await db.google.finish(id))
 assert.equal(user.email,address)
 await assert.rejects(db.google.finish(id))
 await db.change(user,'unlinkGoogle',{})
 await assert.rejects(flow(false))
})

test('Mapped recurring prices follow paid plan changes and reject an unknown price',async t=>{
 const original=process.env.STRIPE_PRICES
 process.env.STRIPE_PRICES=JSON.stringify({Plus:'price_P',Annual:'price_A',Essential:'price_E'})
 t.after(()=>{if(original===undefined)delete process.env.STRIPE_PRICES;else process.env.STRIPE_PRICES=original})
 const {db,m,send,now,sessions,actor}=await billing(t)
 assert.equal(new URLSearchParams(sessions[0][1]).get('line_items[0][price]'),'price_P')
 await send('invoice.paid','initial',now+2592000,'price_P')
 await assert.rejects(send('invoice.paid','unknown',now+31536000,'price_missing'))
 await send('invoice.paid','upgrade',now+31536000,'price_A')
 assert.equal((await actor('guest')).plan,'Annual')
 await send('invoice.paid','downgrade',now+34560000,'price_E')
 assert.equal((await actor('guest')).plan,'Essential')
 assert.equal((await db.snapshot(m)).payments.length,3)
})

test('offline workout retries are idempotent per member, including after journal removal',async t=>{
 const {db,actor}=await club(t),member=await actor('member'),other=await actor('user1'),owner=await actor('owner')
 const draft={title:'Offline walk',minutes:14,effort:4,clientId:'retry_123456789012345678',completedAt:Date.now()-86400000}
 await assert.rejects(db.change(owner,'log',draft),{status:403})
 await assert.rejects(db.change(member,'log',{...draft,clientId:'bad'}),{status:400})
 await assert.rejects(db.change(member,'log',{...draft,kg:70}),{status:400})
 await db.change(member,'log',draft)
 assert.equal((await db.change(member,'log',draft)).duplicate,true)
 const rows=(await db.snapshot(member)).logs.filter(l=>l.title===draft.title)
 assert.equal(rows.length,1)
 assert.equal(rows[0].created,draft.completedAt)
 await db.change(other,'log',draft)
 assert.equal((await db.snapshot(other)).logs.filter(l=>l.title===draft.title).length,1)
 await db.change(member,'removeLog',{id:rows[0].id})
 assert.equal((await db.change(member,'log',draft)).duplicate,true)
 assert.equal((await db.snapshot(member)).logs.filter(l=>l.title===draft.title).length,0)
})
test('workout celebrations are opt-in, club-scoped, limited fields and revocable',async t=>{
 const {db,actor}=await club(t),m=await actor('member'),other=await actor('user1'),owner=await actor('owner')
 await db.change(m,'log',{title:'Private workout title',minutes:22,effort:5})
 const id=(await db.snapshot(m)).logs.find(l=>l.title==='Private workout title').id
 assert.equal((await db.snapshot(other)).workoutFeed.length,0)
 await assert.rejects(db.change(m,'shareWorkout',{id}),{status:403})
 await assert.rejects(db.change(other,'shareWorkout',{id,consent:true}),{status:404})
 await db.change(m,'shareWorkout',{id,consent:true})
 await db.change(m,'shareWorkout',{id,consent:true})
 const feed=(await db.snapshot(other)).workoutFeed
 assert.equal(feed.length,1)
 assert.deepEqual(Object.keys(feed[0]).sort(),['created','logid','name'])
 assert.equal(feed[0].logid,null)
 assert.equal((await db.snapshot(m)).workoutFeed[0].logid,id)
 assert.equal((await db.snapshot(owner)).workoutFeed,undefined)
 await db.change(other,'choose',{club:2})
 assert.equal((await db.snapshot(other)).workoutFeed.length,0)
 await db.change(m,'unshareWorkout',{id})
 assert.equal((await db.snapshot(m)).workoutFeed.length,0)
 await db.change(m,'shareWorkout',{id,consent:true})
 await db.change(m,'removeLog',{id})
 assert.equal((await db.snapshot(m)).workoutFeed.length,0)
})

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
 async function send(type,id,end){
 const raw=JSON.stringify({type,id:'evt_'+ ++n,created:now,data:{object:{id,customer:'cus_qa',subscription:'sub_test',status:'paid',currency:'usd',amount_paid:6900,subscription_details:{metadata:{peak_plan:'Plus',peak_club:'1'}},lines:{data:[{period:{end}}]}}}})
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
 await send('invoice.paid','in_b',now+5184000)
 assert.equal((await db.snapshot(await actor('guest'))).billing.status,'active')
 assert.equal((await db.snapshot(m)).payments.length,2)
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

const {
  test,
  before,
  after
} = require('node:test');
const assert = require('node:assert/strict');
const {
  once
} = require('node:events');
const {
  start
} = require('../server');
const server = start({
  port: 0,
  file: process.env.PEAK_TEST_POSTGRES ? 'postgres' : ':memory:'
});
let base, owner, staff, trainer, member;
function client() {
  let cookie = '';
  return async (action, payload, expected = 200) => {
    const r = await fetch(base + action, {
      headers: {
        cookie,
        'Content-Type': 'application/json'
      },
      method: payload ? 'POST' : 'GET',
      body: payload ? JSON.stringify(payload) : undefined
    });
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const result = await r.json();
    assert.equal(r.status, expected, action + ' ' + (result.error || 'unexpected success'));
    return result;
  };
}
async function login(name) {
  const c = client();
  await c('login', {
    email: name + '@peak.test',
    password: 'PeakDemo24!'
  });
  return c;
}
before(async () => {
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api/';
  [owner, staff, trainer, member] = await Promise.all(['owner', 'staff', 'trainer', 'member'].map(login));
});
after(async () => server.close());
test('authentication, role isolation and privacy', async () => {
  const c = client();
  await c('state', null, 401);
  await c('login', {
    email: 'owner@peak.test',
    password: 'wrong'
  }, 401);
  await member('create', {
    role: 'Staff'
  }, 403);
  await member('sell', {
    plan: 'Plus'
  }, 403);
  await staff('refund', {
    id: 1
  }, 403);
  await trainer('enter', {
    uid: 4
  }, 403);
  const s = await member('state');
  assert.equal(s.members.length, 1);
  assert.equal(s.audit.length, 0);
  for (const rows of [s.visits, s.workouts, s.bookings, s.payments]) assert(rows.every(r => r.uid === 4));
  assert(!(await trainer('state')).members.some(m => m.email));
  assert(!JSON.stringify(s).includes('hash'));
});
test('one-use QR, duplicate entry, checkout and expired member', async () => {
  const {
    code,
    modules
  } = await member('pass', {});
  assert.equal(modules.length, 25);
  await staff('enter', {
    code
  });
  await staff('enter', {
    uid: 4
  }, 409);
  await staff('exit', {
    uid: 4
  });
  await staff('enter', {
    code
  }, 409);
  await staff('enter', {
    uid: 19
  }, 409);
  const first = await member('pass', {});
  await member('pass', {});
  await staff('enter', {
    code: first.code
  }, 409);
});
test('concurrent bookings, waitlist promotion and cancellation', async () => {
  const start = Date.now() + 36000000;
  await trainer('schedule', {
    title: 'Private',
    start,
    minutes: 30,
    capacity: 1
  });
  await trainer('schedule', {
    title: 'Overlap',
    start,
    minutes: 45,
    capacity: 1
  }, 409);
  const cid = (await owner('state')).classes.find(c => c.title === 'Private').id;
  await Promise.all([4, 5].map(uid => staff('book', {
    uid,
    cid
  })));
  const bs = (await owner('state')).bookings.filter(b => b.cid === cid);
  assert.equal(bs.length, 2);
  const first = bs.find(b => b.status === 'Booked'),
    other = bs.find(b => b.status === 'Waiting');
  await staff('book', {
    uid: first.uid,
    cid
  }, 409);
  await staff('leave', {
    uid: first.uid,
    cid
  });
  assert.equal((await owner('state')).bookings.find(b => b.id === other.id).status, 'Booked');
  await trainer('cancelClass', {
    cid
  });
  await member('book', {
    cid
  }, 409);
});
test('new membership, renewal, reversal order and rollback', async () => {
  const account = {
    role: 'Member',
    name: 'Pat Test',
    email: 'pat@peak.test',
    password: 'PeakDemo24!'
  };
  const {
    id: uid
  } = await staff('create', account);
  await staff('create', account, 409);
  await staff('enter', {
    uid
  }, 409);
  await owner('plan', {
    name: 'Trial',
    days: 7,
    cents: 1000
  });
  await staff('sell', {
    uid,
    plan: 'Trial'
  });
  const pat = await login('pat');
  const before = await pat('state');
  await staff('sell', {
    uid,
    plan: 'Plus'
  });
  await owner('refund', {
    id: before.payments[0].id
  }, 409);
  const state = await pat('state');
  assert.equal(state.me.expires - before.me.expires, 30 * 86400000);
  await owner('refund', {
    id: state.payments[0].id
  });
  assert.equal((await pat('state')).me.expires, before.me.expires);
  await owner('refund', {
    id: state.payments[0].id
  }, 409);
  await owner('refund', {
    id: before.payments[0].id
  });
  await pat('pass', {}, 400);
});
test('pause invalidates passes and releases bookings', async () => {
  const {
    code
  } = await member('pass', {});
  await member('book', {
    cid: 1
  });
  await staff('status', {
    uid: 4,
    state: 'Paused'
  });
  await member('pass', {}, 400);
  assert.equal((await member('state')).bookings.find(x => x.cid === 1).status, 'Cancelled');
  await staff('status', {
    uid: 4,
    state: 'Active'
  });
  await staff('enter', {
    code
  }, 409);
});
test('trainer assignment, completion and inbox', async () => {
  await trainer('workout', {
    uid: 4,
    title: 'Test',
    instructions: 'Test session'
  });
  const {
    id
  } = (await member('state')).workouts[0];
  await (await login('user1'))('complete', {
    id
  }, 400);
  await member('complete', {
    id
  });
  assert((await trainer('state')).workouts.find(w => w.id === id).done);
  await owner('announce', {
    body: 'Open house'
  });
  assert.equal((await member('state')).notices[0].body, 'Open house');
  await member('read', {});
  assert((await member('state')).notices.every(n => n.seen));
});
test('logout and password rotation revoke sessions', async () => {
  const c = await login('user2'),
    other = await login('user2');
  await c('password', {
    current: 'PeakDemo24!',
    password: 'changed-password'
  });
  await other('state', null, 401);
  await c('login', {
    email: 'user2@peak.test',
    password: 'changed-password'
  });
  await c('logout', {});
  await c('state', null, 401);
});
test('render all four roles against live API responses in a minimal DOM harness', async () => {
  const vm = require('node:vm');
  const src = require('node:fs').readFileSync(__dirname + '/../public/app.js', 'utf8').split("const basePath=")[0];
  for (const account of [owner, trainer, staff, member]) {
    const fixture = await account('state');
    const nodes = {};
    const document = {
      querySelector: key => nodes[key] ??= {},
      addEventListener() {}
    };
    const context = vm.createContext({
      document,
      fixture,
      setInterval() {}
    });
    vm.runInContext(src + ';data=fixture;render()', context);
    const tabs = [...nodes['#app'].innerHTML.matchAll(/data-a="nav" data-id="(\w+)"/g)];
    assert(tabs.length >= 5);
    for (const [, tab] of tabs) {
      vm.runInContext("page='" + tab + "';render()", context);
      assert.match(nodes['#content'].innerHTML, /<section/);
      assert.doesNotMatch(nodes['#content'].innerHTML, /undefined|NaN/);
    }
  }
});
test('exact pass and session expiration boundaries', async () => {
  const store = await require('../store').open(':memory:', true);
  const clock = Date.now;
  const start = clock();
  try {
    Date.now = () => start;
    const key = await store.login('member@peak.test', 'PeakDemo24!');
    const clerk = await store.session(await store.login('staff@peak.test', 'PeakDemo24!'));
    const pass = await store.change(await store.session(key), 'pass', {});
    assert.equal(pass.expires, start + 120000);
    Date.now = () => pass.expires;
    await assert.rejects(async () => await store.change(clerk, 'enter', {
      code: pass.code
    }), /expired/);
    Date.now = () => start + 8 * 3600000;
    await assert.rejects(async () => await store.session(key), /sign in/);
  } finally {
    Date.now = clock;
    await store.close();
  }
});
test('private accounts persist across database reopen', async () => {
  const fs = require('node:fs');
  const file = './test-' + require('node:crypto').randomUUID() + '.sqlite';
  const open = require('../store').open;
  const previous = [process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD];
  try {
    process.env.OWNER_EMAIL = 'private@example.test';
    process.env.OWNER_PASSWORD = 'local-test-only';
    const first = await open(file, false);
    const key = await first.login(process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD);
    await first.change(await first.session(key), 'create', {
      role: 'Member',
      name: 'Test User',
      email: 'sample@example.test',
      password: 'Sample password'
    });
    await first.close();
    const second = await open(file, false);
    assert.equal((await second.snapshot(await second.session(key))).members.length, 1);
    await second.close();
  } finally {
    for (const [i, name] of ['OWNER_EMAIL', 'OWNER_PASSWORD'].entries()) {
      if (previous[i] === undefined) delete process.env[name];else process.env[name] = previous[i];
    }
    for (const suffix of ['', '-shm', '-wal']) fs.rmSync(file + suffix, {
      force: true
    });
  }
});
test('club capacity, host requirement, guest checkout and selected location', async () => {
  await owner('club', {
    name: 'Studio',
    address: '1 Test Way',
    amenities: 'Yoga',
    hours: '9–5',
    capacity: 2
  });
  const club = (await owner('state')).clubs.at(-1).id;
  await member('choose', {
    club
  });
  await member('guest', {
    name: 'Visitor'
  });
  const id = (await member('state')).guests[0].id;
  await staff('admit', {
    id
  }, 409);
  await staff('choose', {
    club
  });
  await staff('admit', {
    id
  }, 409);
  await staff('enter', {
    uid: 4
  });
  await staff('admit', {
    id
  });
  await staff('enter', {
    uid: 5
  }, 409);
  assert.equal((await member('state')).clubs.at(-1).inside, 2);
  await staff('exit', {
    uid: 4
  });
  assert.equal((await member('state')).clubs.at(-1).inside, 0);
  await staff('admit', {
    id
  }, 409);
  await staff('choose', {
    club: 1
  });
  await member('choose', {
    club: 1
  });
});
test('private progress, bounded effort and targets', async () => {
  await member('goal', {
    goal: 5
  });
  await member('log', {
    title: 'Run',
    minutes: 30,
    effort: 8
  });
  await member('log', {
    title: 'Run',
    minutes: 30,
    effort: 20
  }, 400);
  assert.equal((await member('state')).logs.length, 1);
  assert.equal((await member('state')).preference.goal, 5);
  assert.equal((await owner('state')).logs.length, 0);
});
test('Stripe checkout, signed paid invoice, replay and subscription cancellation',async()=>{
  const env={...process.env},original=global.fetch
  Object.assign(process.env,{OWNER_EMAIL:'test@example.test',OWNER_PASSWORD:'owner-test-password',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'fixture',APP_URL:'https://example.test'})
  const db=await require('../store').open(':memory:',false)
  try{
    const user=async email=>db.session(await db.login(email,'owner-test-password'))
    const owner=await user('test@example.test')
    await db.change(owner,'create',{name:'New',email:'new@example.test',password:'owner-test-password',role:'Member'})
    const m=await user('new@example.test')
    global.fetch=async url=>({ok:true,json:async()=>url.endsWith('/customers')?{id:'cus_123'}:{url:'https://checkout.stripe.test/fixture'}})
    assert((await db.redirect(m,'checkout',{plan:'Plus'})).url)
    assert.equal(m.expires,null)
    const t=Math.floor(Date.now()/1000),end=t+2592000
    const send=async(type,object,id)=>{
      const raw=JSON.stringify({id,type,created:t,data:{object:{customer:'cus_123',...object}}})
      const sig=require('crypto').createHmac('sha256','fixture').update(t+'.'+raw).digest('hex')
      await assert.rejects(db.webhook(raw,'t='+t+',v1=bad'),/signature/)
      return db.webhook(raw,'t='+t+',v1='+sig)
    }
    const invoice={id:'in_123',status:'paid',amount_paid:6900,currency:'usd',parent:{subscription_details:{metadata:{peak_plan:'Plus',peak_club:'1'},subscription:'sub_123'}},lines:{data:[{period:{end}}]}}
    for(const id of ['evt1','evt1','evt2'])await send('invoice.paid',invoice,id)
    const s=await db.snapshot(await user(m.email))
    assert.equal(s.me.expires,end*1000)
    assert.equal(s.payments.length,1)
    await assert.rejects(db.change(owner,'refund',{id:s.payments[0].id}),/Stripe/)
    await send('customer.subscription.deleted',{id:'sub_123'},'evt3')
    assert.equal((await db.snapshot(m)).billing.status,'ended')
  }finally{global.fetch=original;process.env=env;await db.close()}
})
test('native bearer authentication works without cookies and revokes on logout',async()=>{
  const {token}=await client()('login',{email:'member@peak.test',password:'PeakDemo24!',native:true})
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
  assert.equal((await fetch(base+'state',{headers})).status,200)
  await fetch(base+'logout',{headers,method:'POST',body:'{}'})
  assert.equal((await fetch(base+'state',{headers})).status,401)
})

test('nutrition search, measured portions, custom labels, water and account ownership',async()=>{
  const localday=new Date().toISOString().slice(0,10)
  const {results}=await member('foods',{q:'raw bananas'})
  const food=results.find(x=>x[1]==='Bananas, raw')[0]
  const entry={food,localday,meal:'Breakfast',grams:150}
  await member('meal',entry)
  let m=(await member('state')).meals[0]
  assert.equal(m.kcal,134)
  assert.equal(m.carbs,342)
  await member('meal',{...entry,grams:-1},400)
  await member('meal',{...entry,localday:'2024-02-30'},400)
  await member('water',{ml:250,localday})
  await member('meal',{meal:'Snack',name:'Test label',localday,grams:50,kcal:200,protein:12,carbs:8,fat:13})
  assert.equal((await member('state')).meals[0].protein,60)
  const other=await login('user1')
  await other('removeEntry',{id:m.id},404)
  await staff('meal',entry,403)
  await member('removeEntry',{id:m.id})
  assert.equal((await member('state')).meals.length,2)
  assert.equal((await owner('state')).meals,undefined)
})
test('manual workout estimate uses the selected activity and weight only once',async()=>{
  const body={title:'Strength',activity:0,minutes:30,kg:70,effort:5}
  const out=await member('log',body)
  assert.equal(out.kcal,110)
  const latest=(await member('state')).logs[0]
  assert.equal(latest.kcal,110)
  assert(!('kg' in latest))
  await member('log',{...body,activity:100},400)
  await (await login('user1'))('removeLog',{id:latest.id},404)
  await member('removeLog',{id:latest.id})
})
test('health sharing is opt-in, member-private, replaces a day and supports erase',async()=>{
  const body={localday:new Date().toISOString().slice(0,10),steps:4200,active:180,source:'Apple Health'}
  await member('healthSync',body,403)
  body.consent=true
  await trainer('healthSync',body,403)
  await member('healthSync',body)
  await member('healthSync',{...body,source:'Health Connect',steps:4600,active:null})
  const rows=(await member('state')).health
  assert.equal(rows.length,1)
  assert.equal(rows[0].steps,4600)
  assert.equal(rows[0].active,null)
  await member('healthSync',{...body,steps:-2},400)
  assert.equal((await owner('state')).health,undefined)
  assert.equal((await (await login('user1'))('state')).health.length,0)
  await member('eraseHealth',{})
  assert.equal((await member('state')).health.length,0)
})
test('equipment claims, cross-member isolation, repair and checkout release',async()=>{
  const member2=await login('user1')
  const id=(await member('state')).equipment.find(e=>e.club===1).id
  await member('use',{id},409)
  await staff('enter',{uid:4})
  await member('use',{id})
  await member2('returnMachine',{id},403)
  await member('report',{id,issue:'Loose cable'})
  await member('repair',{id},403)
  assert.equal((await member('state')).equipment.find(e=>e.id===id).issue,null)
  await staff('repair',{id})
  await member('use',{id})
  await staff('exit',{uid:4})
  assert.equal((await member('state')).equipment.find(e=>e.id===id).state,'Available')
})
test('free trial cannot be restarted or sold and expenses are owner only',async()=>{
  const {id:uid}=await staff('create',{name:'Trial Tester',email:'trial@peak.test',password:'test-password',role:'Member'})
  await staff('trial',{uid})
  await staff('trial',{uid},409)
  await staff('sell',{uid,plan:'Peak 7-day access'},400)
  await staff('expense',{description:'Cleaning',cents:100},403)
  await owner('expense',{description:'Cleaning',cents:100})
  assert.equal((await member('state')).expenses.length,0)
  await member('favorite',{id:3})
  assert.deepEqual((await member('state')).favorites,[3])
})
test('public onboarding, privacy, agreement, promo redemption and support',async()=>{
  const visitor=client()
  const catalog=await visitor('catalog')
  assert(!JSON.stringify(catalog).includes('@peak.test'))
  const body={name:'Sam',email:'sam@peak.test',password:'sample-password',club:1}
  await visitor('register',body,400)
  await visitor('register',{...body,accept:'trial-v1'})
  await visitor('login',body)
  const state=await visitor('state')
  assert.equal(state.agreement.version,'trial-v1')
  assert.equal(state.me.plan,'Peak 7-day access')
  await visitor('measure',{grams:72000,waist:832})
  assert.equal((await visitor('state')).measures.length,1)
  assert.equal((await owner('state')).measures,undefined)
  await visitor('ticket',{kind:'Support',body:'When is class?'})
  const ticket=(await visitor('state')).cases[0]
  await visitor('resolve',{id:ticket.id,reply:'oops'},403)
  await owner('choose',{club:1})
  await owner('resolve',{id:ticket.id,reply:'Tomorrow'})
  assert.equal((await visitor('state')).cases[0].reply,'Tomorrow')
  await owner('promo',{code:'HALF',discount:50,days:10})
  const sale={uid:state.me.id,plan:'Essential',code:'half'}
  await owner('sell',sale)
  await owner('sell',sale,409)
  assert.equal((await visitor('state')).payments[0].cents,catalog.plans.find(p=>p.name==='Essential').cents/2)
})
test('branch scope revokes existing sessions and guards API reads and writes',async()=>{
  await owner('scope',{uid:2,club:2})
  await staff('state',null,401)
  const clerk=await login('staff')
  const s=await clerk('state')
  assert.deepEqual(s.clubs.map(c=>c.id),[2])
  assert.equal(s.members.length,0)
  assert(!s.payments&&!s.audit)
  await clerk('choose',{club:1},403)
  await clerk('scope',{uid:2,club:0},403)
  await clerk('report',{id:1,issue:'wrong site'},404)
  await clerk('stock',{item:'Bottle',qty:2,club:1})
  await clerk('stock',{item:'Bottle',qty:-3},409)
  assert.equal((await clerk('state')).stock[0].qty,2)
  assert.equal((await owner('state')).stock.length,0)
  const shift={uid:2,start:Date.now()+86400000,minutes:360,cents:2000}
  await owner('shift',shift,403)
  await owner('choose',{club:2})
  await owner('shift',shift)
  await owner('shift',shift,409)
  await owner('scope',{uid:2,club:0})
})
test('organization routing rejects unknown hosts and cross-tenant session replay',async t=>{
  const fs=require('node:fs'),http=require('node:http')
  const dir=fs.mkdtempSync('./org-test-')
  const org={OWNER_EMAIL:'owner@org.test',OWNER_PASSWORD:'example-password'}
  const srv=start({file:dir,demo:false,port:0,tenants:{'one.test':org,'two.test':org}})
  await once(srv,'listening')
  t.after(async()=>{srv.close();await once(srv,'close');fs.rmSync(dir,{recursive:true})})
  const request=(host,action,cookie='',payload)=>new Promise((resolve,reject)=>{
    const r=http.request({host:'127.0.0.1',port:srv.address().port,path:'/api/'+action,method:payload?'POST':'GET',headers:{host,cookie,'Content-Type':'application/json'}},res=>{
      res.resume()
      res.on('end',()=>resolve([res.statusCode,res.headers['set-cookie']?.[0].split(';')[0]]))
    })
    r.on('error',reject)
    r.end(JSON.stringify(payload))
  })
  const [status,cookie]=await request('one.test','login','',{email:org.OWNER_EMAIL,password:org.OWNER_PASSWORD})
  assert.equal(status,200)
  assert.equal((await request('one.test','state',cookie))[0],200)
  assert.equal((await request('two.test','state',cookie))[0],401)
  assert.equal((await request('three.test','state',cookie))[0],421)
})
test('member map, preferences, vacation resume, reminders and verified restore',async t=>{
  const {open}=require('../store'),{copy}=require('../recovery'),fs=require('node:fs')
  const dir=fs.mkdtempSync('./recovery-test-')
  t.after(()=>fs.rmSync(dir,{recursive:true}))
  const file=dir+'/local.sqlite'
  const db=await open(file,true)
  t.after(()=>db.close())
  const token=await db.login('member@peak.test','PeakDemo24!')
  const m=await db.session(token),owner=await db.session(await db.login('owner@peak.test','PeakDemo24!'))
  await db.change(m,'saveClass',{id:1})
  assert.equal((await db.snapshot(m)).saved.length,1)
  await assert.rejects(db.change(m,'pin',{id:1,slot:19}),{status:403})
  await db.change(owner,'pin',{id:1,slot:19})
  await assert.rejects(db.change(owner,'pin',{id:2,slot:19}),{status:409})
  assert.equal((await db.snapshot(m)).positions.find(p=>p.machine===1).slot,19)
  await db.change(m,'vacation',{days:1})
  assert.equal((await db.session(token)).state,'Paused')
  const later=Date.now()+86400001
  assert(await db.remind(later)>0)
  assert.equal(await db.remind(later),0)
  assert.equal((await db.session(token)).state,'Active')
  await db.change(m,'vacation',{days:1})
  await db.change(owner,'status',{uid:m.id,state:'Cancelled'})
  await db.remind(later+5000)
  assert.equal((await db.session(token)).state,'Cancelled')
  await copy(file,dir+'/backup.sqlite')
  await assert.rejects(copy(file,dir+'/backup.sqlite'))
  await copy(dir+'/backup.sqlite',dir+'/restore.sqlite',true)
  const restored=await open(dir+'/restore.sqlite',true)
  await assert.rejects(restored.session(token),{status:401})
  const after=await restored.session(await restored.login('member@peak.test','PeakDemo24!'))
  assert.equal(after.state,'Cancelled')
  await restored.close()
})
test('group limits, referral credits, discount exclusions and reversals',async()=>{
  await owner('sponsor',{name:'City',kind:'Corporate',seats:2,discount:20})
  for(const uid of [5,6])await owner('linkGroup',{uid,sponsor:'City'})
  await owner('linkGroup',{uid:7,sponsor:'City'},409)
  await owner('sell',{uid:5,plan:'Plus',code:'HALF'},400)
  await owner('sell',{uid:5,plan:'Plus'})
  const s=await owner('state')
  const plan=s.plans.find(x=>x.name==='Plus')
  assert.equal(s.payments[0].cents,Math.round(plan.cents*.8))
  const m=await login('user3')
  await m('invite',{})
  const {invite,points,me}=await m('state')
  const guest=client()
  await guest('register',{name:'Lee',email:'lee@peak.test',password:'sample-password',club:1,accept:'trial-v1',invite:invite.code})
  const uid=(await owner('state')).members.find(x=>x.email==='lee@peak.test').id
  await owner('sell',{uid,plan:'Plus'})
  assert.equal((await m('state')).points,points+100)
  await owner('sell',{uid:me.id,plan:'Plus',redeem:true})
  const sale=(await m('state')).payments[0]
  assert.equal(sale.cents,plan.cents-500)
  assert.equal((await m('state')).points,points+10)
  await owner('refund',{id:sale.id})
  assert.equal((await m('state')).points,points+100)
})

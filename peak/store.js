const {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash
} = require('node:crypto');
const QR = require('./vendor/QRCode');
const day = 86400000;
const token = () => randomBytes(24).toString('hex');
const digest = s => createHash('sha256').update(s).digest('hex');
const hash = (password, salt = token()) => salt + ':' + scryptSync(password, salt, 32).toString('hex');
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), {
    status
  });
}
function field(value, max = 80, min = 1) {
  check(typeof value === 'string' && value.trim().length >= min && value.trim().length <= max, 'Check required fields and lengths.');
  return value.trim();
}
function number(n, min = 1, max = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(n) && n >= min && n <= max, 'Invalid number.');
  return n;
}
function email(s) {
  s = field(s, 160).toLowerCase();
  check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s), 'Enter a valid email.');
  return s;
}
async function open(file, demo = false, credentials = process.env) {
  const {
    all,
    one,
    run,
    atomic,
    update,
    close,
    pg
  } = await require('./database').connect(file);
  async function add(name, address, password, role = 'Member', plan = null, expires = null) {
    address = email(address);
    check(!(await one('SELECT id FROM users WHERE email=?', address)), 'Email already registered.', 409);
    return await run('INSERT INTO users(name,email,hash,role,plan,expires) VALUES(?,?,?,?,?,?)', field(name), address, hash(field(password, 128, 10)), role, plan, expires);
  }

  // Preserve the original single-site database on upgrade.
  await atomic(async () => {
    if (!pg) for (const table of ['visits', 'classes', 'ledger']) {
      if (!(await all('PRAGMA table_info(' + table + ')')).some(c => c.name === 'club')) await run('ALTER TABLE ' + table + ' ADD COLUMN club INTEGER NOT NULL DEFAULT 1');
    }
    if (!(await one('SELECT id FROM clubs'))) {
      await run("INSERT INTO clubs(name,address,hours,amenities,capacity) VALUES('Peak Central','120 Union Square','5am – 11pm','Strength · Cycling · Sauna',80)");
      if (demo) await run("INSERT INTO clubs(name,address,hours,amenities,capacity) VALUES('Peak Harbor','8 Pier Lane','Open 24 hours','Pool · Yoga · Boxing',48)");
    }
  });
  const preference = async id => (await one('SELECT * FROM preferences WHERE uid=?', id)) || {
    club: 1,
    goal: 3
  };
  const occupancy = async id => (await one('SELECT COUNT(*) n FROM visits WHERE departure IS NULL AND club=?', id)).n + (await one('SELECT COUNT(*) n FROM guests WHERE redeemed IS NOT NULL AND departed IS NULL AND club=?', id)).n;
  const config = await one('SELECT demo FROM settings');
  check(!config || Boolean(config.demo) === demo, 'Use different database files for demo and private mode.');
  if (!(await one('SELECT id FROM users'))) await atomic(async () => {
    await run('INSERT INTO settings VALUES(?)', Number(demo));
    await run("INSERT INTO plans VALUES ('Essential',3900,30),('Plus',6900,30),('Annual',59900,365)");
    if (!demo) {
      check(credentials.OWNER_PASSWORD && credentials.OWNER_EMAIL, 'Set OWNER_EMAIL and OWNER_PASSWORD.');
      await add('Club owner', credentials.OWNER_EMAIL, credentials.OWNER_PASSWORD, 'Owner');
      return;
    }
    const now = Date.now(),
      password = 'PeakDemo24!';
    await add('Alex Chen', 'owner@peak.test', password, 'Owner');
    await add('Nora Lee', 'staff@peak.test', password, 'Staff');
    await add('Kai Ellis', 'trainer@peak.test', password, 'Trainer');
    for (const club of [1,2]){
      for(const [machine,zone] of [['Treadmill 01','Cardio'],['Treadmill 02','Cardio'],['Cycle 01','Cardio'],['Cable tower','Strength'],['Squat rack','Strength'],['Rowing machine','Cardio']]){
        await run('INSERT INTO equipment(club,label,zone) VALUES(?,?,?)',club,machine,zone)
      }
    }
    const names = ['Maya Brooks', 'Lucas Park', 'Avery Moore', 'Isabel Diaz', 'Leo Reed', 'Zara Khan', 'Eli Hill', 'Ali Shah', 'Nina Liu', 'James Singh', 'Emma West', 'Tia Moss', 'Amir Patel', 'Ian Davis', 'Eva King', 'Sam Lane'];
    for (const [i, name] of names.entries()) {
      const plan = i % 3 ? 'Essential' : 'Plus',
        end = now + (24 - i * 2) * day;
      const uid = await add(name, (i ? 'user' + i : 'member') + '@peak.test', password, 'Member', plan, end);
      await run("INSERT INTO ledger(uid,plan,cents,paid,oldstate) VALUES(?,?,?,?,'Active')", uid, plan, i % 3 ? 3900 : 6900, end - 30 * day);
      for (let j = 0; j < 14; j++) {
        const at = now - j * day - (i * 7 + 5) * 60000;
        if ((i !== 0 || j !== 0) && at < end && (i * 7 + j * 3) % 13 < 4 + j % 5) await run('INSERT INTO visits(uid,arrival,departure,source) VALUES(?,?,?,?)', uid, at, j || i > 4 ? Math.min(now, at + 3600000) : null, 'Desk');
      }
    }
    await run("UPDATE users SET state='Paused' WHERE id=14");
    for (const [i, name] of ['Strength foundations', 'Power yoga', 'Interval training', 'Core & balance', 'Boxing basics', 'Mobility lab'].entries()) {
      const start = Math.ceil(now / 1800000) * 1800000 + [1, 3, 6, 24, 28, 49][i] * 3600000;
      const cid = await run('INSERT INTO classes(title,trainer,start,minutes,capacity) VALUES(?,3,?,45,?)', name, start, i === 1 ? 4 : 12);
      for (let j = 0; j < [7, 4, 5, 3, 2, 1][i]; j++) await run("INSERT INTO bookings(cid,uid,status) VALUES(?,?,'Booked')", cid, 5 + j);
    }
    await run("UPDATE classes SET club=2 WHERE id IN (3,5)");
    await run("UPDATE visits SET club=2 WHERE uid%3=0");
    await run("INSERT INTO workouts(uid,trainer,title,instructions,created) VALUES(4,3,'Lower body A','3 rounds · 8 goblet squats, 10 step-ups, 60 seconds rest.',?)", now);
  });
  if(demo&&!await one('SELECT machine FROM positions')&&!await one("SELECT id FROM audit WHERE action='pin'")){
    for(const e of await all('SELECT id,club FROM equipment WHERE id<=12 ORDER BY id'))
      await run('INSERT INTO positions VALUES(?,?,?) ON CONFLICT DO NOTHING',e.id,e.club,[1,2,3,21,22,16][(e.id-1)%6])
  }
  const user = async id => await one('SELECT id,name,email,role,plan,state,expires,phone FROM users WHERE id=?', id);
  const notify = async (id, msg) => await run('INSERT INTO notices(uid,body,created) VALUES(?,?,?)', id, msg, Date.now());
  const active = (m, at) => m.state === 'Active' && m.expires > at;
  const community=require('./community').community({one,all,run,update,atomic,check,number,field,email,hash,digest,token,notify,demo,config:credentials})
  async function login(address, password, code) {
    const u = await one('SELECT * FROM users WHERE email=?', email(address));
    const test = hash(field(password, 128), u?.hash.split(':')[0] || 'missing');
    check(u && timingSafeEqual(Buffer.from(test), Buffer.from(u.hash)), 'Invalid email or password.', 401);
    await community.verify(u.id,code);
    return issue(u.id);
  }
  async function issue(uid){
    const key = token();
    await run('DELETE FROM sessions WHERE expires<=?', Date.now());
    await run('INSERT INTO sessions VALUES(?,?,?)', digest(key), uid, Date.now() + 8 * 3600000);
    return key;
  }
  async function session(key) {
    const s = await one('SELECT uid FROM sessions WHERE token=? AND expires>?', digest(key), Date.now());
    check(s, 'Please sign in.', 401);
    return await user(s.uid);
  }
  const wallet=require('./wallet')(credentials,demo)
  const google=require('./google')({config:credentials,demo,one,run,check,verify:community.verify,issue,session,hash,field})
  const wellness=require('./wellness')({one,all,run,update,check,number,field});
  const enterprise=require('./enterprise')({one,all,run,atomic,update,add,notify,field,number,check,token})
  async function snapshot(u) {
    const bound=await enterprise.scope(u.id)
    const site=bound||(await preference(u.id)).club
    const extra={wallet:wallet.options,googleLinked:google.enabled&&!!await one("SELECT uid FROM google_links WHERE uid=?",u.id),...await enterprise.state(u,site),...await community.state(u,site)}
    if(bound) return {
      ...extra,shifts:extra.shifts.filter(s=>s.club===bound),me:u,bound,visits:[],classes:[],workouts:[],bookings:[],counts:[],now:Date.now(),preference:{club:bound},
      clubs:[{...await one('SELECT * FROM clubs WHERE id=?',bound),inside:await occupancy(bound)}],
      team:[u],members:[],notices:await all('SELECT * FROM notices WHERE uid=? ORDER BY id DESC LIMIT 50',u.id),
      equipment:await all("SELECT id,label,zone,club,issue,CASE WHEN issue IS NOT NULL THEN 'Maintenance' WHEN occupant IS NULL THEN 'Available' ELSE 'In use' END AS state FROM equipment WHERE club=?",bound),
      repairs:await all('SELECT r.*,e.label,e.club FROM repairs r JOIN equipment e ON e.id=r.equipment WHERE e.club=? ORDER BY r.id DESC',bound)
    }
    const member = u.role === 'Member',
      trainer = u.role === 'Trainer',
      desk = !member && !trainer;
    const uid = member ? u.id : null;
    return {
      ...extra,me: u,
      equipment:(await all('SELECT * FROM equipment ORDER BY zone,label')).map(e=>({
        id:e.id,club:e.club,label:e.label,zone:e.zone,
        state:e.issue?'Maintenance':e.occupant===u.id?'Yours':e.occupant?'In use':'Available',
        issue:desk?e.issue:null
      })),
      repairs:desk?await all('SELECT r.*,e.label,e.club FROM repairs r JOIN equipment e ON e.id=r.equipment ORDER BY r.id DESC'):[],
      expenses:u.role==='Owner'?await all('SELECT * FROM expenses ORDER BY id DESC'):[],
      favorites:member?(await all('SELECT trainer FROM favorites WHERE uid=?',u.id)).map(x=>x.trainer):[],
      trials:desk?await all('SELECT * FROM trials'):[],
      preference: await preference(u.id),
      clubs: await Promise.all((await all('SELECT * FROM clubs ORDER BY id')).map(async c => ({
        ...c,
        inside: await occupancy(c.id)
      }))),
      guests: trainer ? [] : await all('SELECT * FROM guests WHERE ? IS NULL OR uid=? ORDER BY id DESC', uid, uid),
      ...(member ? await wellness.state(u.id,site) : {}),
      logs: member ? await all('SELECT l.*,e.kcal,e.activity FROM logs l LEFT JOIN expenditure e ON l.id=e.logid WHERE l.uid=? ORDER BY l.created DESC', u.id) : [],
      billing: (await one('SELECT status FROM customers WHERE uid=?', u.id)) || null,
      checkout: !demo && !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && process.env.APP_URL),
      now: Date.now(),
      plans: await all('SELECT * FROM plans ORDER BY cents'),
      members: member ? [u] : await all("SELECT id,name,plan,state,expires" + (desk ? ',email,phone' : '') + " FROM users WHERE role='Member' ORDER BY name"),
      team: await all("SELECT id,name,role FROM users WHERE role!='Member'"),
      visits: trainer ? [] : await all('SELECT * FROM visits WHERE ? IS NULL OR uid=? ORDER BY arrival DESC', uid, uid),
      classes: await all('SELECT * FROM classes ORDER BY start'),
      bookings: await all('SELECT b.* FROM bookings b JOIN classes c ON c.id=b.cid WHERE (? IS NULL OR b.uid=?) AND (? IS NULL OR c.trainer=?)', uid, uid, trainer ? u.id : null, trainer ? u.id : null),
      counts: await all("SELECT cid,count(*) AS n FROM bookings WHERE status IN ('Booked','Attended','Missed') GROUP BY cid"),
      payments: trainer ? [] : await all('SELECT l.*,i.invoice,c.valid_until FROM ledger l LEFT JOIN invoices i ON l.id=i.receipt LEFT JOIN coverage c ON c.receipt=l.id WHERE ? IS NULL OR uid=? ORDER BY l.id DESC', uid, uid),
      workouts: u.role === 'Staff' ? [] : await all('SELECT * FROM workouts WHERE (? IS NULL OR uid=?) AND (? IS NULL OR trainer=?) ORDER BY id DESC', uid, uid, trainer ? u.id : null, trainer ? u.id : null),
      notices: await all('SELECT * FROM notices WHERE uid=? ORDER BY id DESC LIMIT 50', u.id),
      audit: u.role === 'Owner' ? await all('SELECT * FROM audit ORDER BY id DESC LIMIT 250') : []
    };
  }
  async function mutate(u, action, b) {
    const owner = u.role === 'Owner',
      desk = owner || u.role === 'Staff',
      member = u.role === 'Member';
    const now = Date.now();
    const allow = ok => check(ok, 'Access denied.', 403);
    const getMember = async id => {
      const m = await user(number(id));
      check(m?.role === 'Member', 'Member not found.', 404);
      return m;
    };
    const target = async () => await getMember(member ? u.id : b.uid);
    const getClass = async id => {
      const c = await one('SELECT * FROM classes WHERE id=? AND cancelled=0', number(id));
      check(c, 'Class unavailable.', 409);
      return c;
    };
    async function available(id, c) {
      return !(await one(`SELECT b.id FROM bookings b JOIN classes x ON b.cid=x.id WHERE b.uid=? AND x.id!=?
        AND b.status='Booked' AND x.start<? AND x.start+x.minutes*60000>?`, id, c.id, c.start + c.minutes * 60000, c.start));
    }
    async function promote(c) {
      if (c.start <= now) return;
      for (const w of await all("SELECT * FROM bookings WHERE cid=? AND status='Waiting' ORDER BY id", c.id)) {
        if (active(await user(w.uid), c.start) && (await available(w.uid, c))) {
          await run("UPDATE bookings SET status='Booked' WHERE id=?", w.id);
          await notify(w.uid, 'A spot opened. You are booked for ' + c.title);
          break;
        }
      }
    }
    async function release(id, after) {
      for (const b of await all("SELECT b.* FROM bookings b JOIN classes c ON b.cid=c.id WHERE b.uid=? AND c.start>=? AND b.status IN ('Booked','Waiting')", id, after)) {
        await run("UPDATE bookings SET status='Cancelled' WHERE id=?", b.id);
        if (b.status === 'Booked') await promote(await getClass(b.cid));
      }
      await run('UPDATE guests SET revoked=? WHERE uid=? AND redeemed IS NULL AND expires>?', now, id, after);
      await run('DELETE FROM passes WHERE uid=?', id);
    }
    let result = {},
      ref = u.id;
    const bound=await enterprise.scope(u.id)
    if(bound)allow(['unlinkGoogle','setupFactor','confirmFactor','disableFactor','closeLead','stock','ticket','resolve','returnMachine','repair','report','password','profile','read'].includes(action))
    const site = bound||(await preference(u.id)).club;
    const handled=await community.act(u,site,action,b)||await enterprise.act(u,site,action,b)
    if(handled)return handled
    const location = await one('SELECT * FROM clubs WHERE id=?', site);
    if(wellness.actions.has(action)||action==='log'){
      allow(member);
      return action==='log'?wellness.log(u.id,b):wellness.change(u.id,action,b,site);
    }
    switch (action) {
      case 'favorite': {
        allow(member);
        const id=number(b.id);
        check((await user(id))?.role==='Trainer','Unknown instructor.');
        if(!await update('DELETE FROM favorites WHERE uid=? AND trainer=?',u.id,id))
          await run('INSERT INTO favorites VALUES(?,?)',u.id,id);
        return {};
      }
      case 'expense':
        allow(owner);
        await run('INSERT INTO expenses(club,description,cents,created) VALUES(?,?,?,?)',site,field(b.description),number(b.cents,1,100000000),now);
        ref=site;
        break;
      case 'trial': {
        allow(desk);
        const m=await target();
        check(!m.plan&&!m.expires&&!await one('SELECT uid FROM trials WHERE uid=?',m.id)&&!await one('SELECT id FROM ledger WHERE uid=?',m.id),'Only new members can start a trial.',409);
        await run("INSERT INTO plans VALUES('Peak 7-day access',0,7) ON CONFLICT(name) DO NOTHING");
        await run('INSERT INTO trials VALUES(?,?)',m.id,now);
        await run("UPDATE users SET plan='Peak 7-day access',state='Active',expires=? WHERE id=?",now+7*day,m.id);
        await notify(m.id,'Your seven-day trial is active. It will expire without any charge.');
        ref=m.id;
        break;
      }
      case 'machine':
        allow(owner);
        check(!await one('SELECT id FROM equipment WHERE club=? AND label=?',site,field(b.label)),'Choose a unique equipment name.',409);
        await run('INSERT INTO equipment(club,label,zone) VALUES(?,?,?)',site,field(b.label),field(b.zone));
        ref=site;
        break;
      case 'use':
      case 'returnMachine':
      case 'report':
      case 'repair': {
        const e=await one('SELECT * FROM equipment WHERE id=? AND club=?',number(b.id),site);
        check(e,'Select the correct club.',404);
        ref=e.id;
        if(action==='use'){
          allow(member);
          check(active(u,now)&&await one('SELECT id FROM visits WHERE uid=? AND club=? AND departure IS NULL',u.id,site),'Check in at this club first.',409);
          check(!e.issue&&!e.occupant&&!await one('SELECT id FROM equipment WHERE occupant=?',u.id),'Machine unavailable or already using another machine.',409);
          await run('INSERT INTO machine_sessions(equipment,begins) VALUES(?,?)',e.id,now)
          await run('UPDATE equipment SET occupant=? WHERE id=?',u.id,e.id);
        }else if(action==='returnMachine'){
          allow(desk||e.occupant===u.id);
          await run('UPDATE machine_sessions SET ends=? WHERE equipment=? AND ends IS NULL',now,e.id)
          await run('UPDATE equipment SET occupant=NULL WHERE id=?',e.id);
        }else if(action==='report'){
          allow(desk||u.role==='Trainer'||!!await one('SELECT id FROM visits WHERE uid=? AND club=? AND departure IS NULL',u.id,site));
          check(!e.issue,'Already reported.',409);
          const issue=field(b.issue,200);
          await run('UPDATE machine_sessions SET ends=? WHERE equipment=? AND ends IS NULL',now,e.id)
          await run('UPDATE equipment SET issue=?,occupant=NULL WHERE id=?',issue,e.id);
          await run('INSERT INTO repairs(equipment,opened,issue) VALUES(?,?,?)',e.id,now,issue);
          if(e.occupant)await notify(e.occupant,e.label+' is out of service. Please contact the desk.');
        }else{
          allow(desk);
          check(e.issue,'No open ticket.',409);
          await run('UPDATE repairs SET closed=? WHERE equipment=? AND closed IS NULL',now,e.id);
          await run('UPDATE equipment SET issue=NULL WHERE id=?',e.id);
        }
        break;
      }
      case 'club':
        {
          allow(owner);
          const fields = [field(b.name), field(b.address, 180), field(b.hours), field(b.amenities, 200), number(b.capacity, 1, 10000)];
          check(!(await one('SELECT id FROM clubs WHERE name=? AND id!=?', fields[0], b.id || 0)), 'Name already in use.', 409);
          if (b.id) {
            check((await one('SELECT id FROM clubs WHERE id=?', number(b.id))) && (await occupancy(b.id)) <= fields[4], 'Check site and capacity.');
            await run('UPDATE clubs SET name=?,address=?,hours=?,amenities=?,capacity=? WHERE id=?', ...fields, b.id);
            ref = b.id;
          } else ref = await run('INSERT INTO clubs(name,address,hours,amenities,capacity) VALUES(?,?,?,?,?)', ...fields);
          break;
        }
      case 'choose':
        {
          check(await one('SELECT id FROM clubs WHERE id=?', number(b.club)), 'Unknown club.');
          await run('INSERT INTO preferences(uid,club) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET club=excluded.club', u.id, b.club);
          ref = b.club;
          break;
        }
      case 'goal':
        allow(member);
        await run('INSERT INTO preferences(uid,club,goal) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET goal=excluded.goal', u.id, site, number(b.goal, 1, 14));
        break;
      case 'guest':
        allow(member);
        check(active(u, now), 'Active membership required.');
        check((await one('SELECT count(*) n FROM guests WHERE uid=? AND issued>? AND revoked IS NULL', u.id, now - 30 * day)).n < 2, 'Two guest passes per rolling 30 days.', 409);
        ref = await run('INSERT INTO guests(uid,club,name,issued,expires) VALUES(?,?,?,?,?)', u.id, site, field(b.name), now, Math.min(now + day, u.expires));
        break;
      case 'admit':
      case 'depart':
      case 'revoke':
        {
          const g = await one('SELECT * FROM guests WHERE id=? AND club=?', number(b.id), site);
          check(g && !g.revoked, 'Guest pass unavailable.', 409);
          ref = g.id;
          if (action === 'revoke') {
            allow(g.uid === u.id || desk);
            check(!g.redeemed, 'Already admitted.', 409);
            await run('UPDATE guests SET revoked=? WHERE id=?', now, g.id);
          } else {
            allow(desk);
            if (action === 'admit') {
              check(!g.redeemed && g.expires > now && active(await user(g.uid), now), 'Pass unavailable.', 409);
              check(await one('SELECT id FROM visits WHERE club=? AND uid=? AND departure IS NULL', site, g.uid), 'Host must be inside this club.', 409);
              check((await occupancy(site)) < location.capacity, 'Club full.', 409);
              await run('UPDATE guests SET redeemed=? WHERE id=?', now, g.id);
            } else {
              check(g.redeemed && !g.departed, 'Guest is not inside.', 409);
              await run('UPDATE guests SET departed=? WHERE id=?', now, g.id);
            }
          }
          break;
        }
      case 'profile':
        if (u.phone!==b.phone) await run("UPDATE outreach SET channel='off' WHERE uid=? AND channel='sms'",u.id);
        await run('UPDATE users SET name=?,phone=? WHERE id=?', field(b.name), field(b.phone, 30, 0), u.id);
        break;
      case 'password':
        {
          const old = (await one('SELECT hash FROM users WHERE id=?', u.id)).hash;
          check(hash(field(b.current, 128), old.split(':')[0]) === old, 'Current password incorrect.');
          await run('DELETE FROM resets WHERE uid=?',u.id);
          await run('UPDATE users SET hash=? WHERE id=?', hash(field(b.password, 128, 10)), u.id);
          await run('DELETE FROM sessions WHERE uid=?', u.id);
          await run('DELETE FROM passes WHERE uid=?', u.id);
          break;
        }
      case 'create':
        {
          allow(desk && (b.role === 'Member' || owner && ['Trainer', 'Staff'].includes(b.role)));
          ref = await add(b.name, b.email, b.password, b.role);
          result = {
            id: ref
          };
          break;
        }
      case 'plan':
        allow(owner);
        check(field(b.name).toLowerCase()!=='peak 7-day access','Reserved plan name.');
        await run('INSERT INTO plans VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET cents=excluded.cents,days=excluded.days', field(b.name, 30), number(b.cents, 1, 10000000), number(b.days, 1, 730));
        ref = b.name;
        break;
      case 'sell':
        {
          allow(desk);
          const m = await target(),
            p = await one('SELECT * FROM plans WHERE name=?', field(b.plan));
          check(p&&p.cents>0, 'Choose a paid plan.');
          check(!(await one('SELECT uid FROM customers WHERE uid=? AND subscription IS NOT NULL', m.id)), 'Manage online billing in Stripe.', 409);
          check(m.state !== 'Paused', 'Resume before renewal.');
          const group=await one('SELECT s.* FROM sponsors s JOIN sponsorships p ON p.sponsor=s.name WHERE p.uid=?',m.id)
          check(!(group&&(b.code||b.redeem))&&!(b.code&&b.redeem),'Discounts cannot be combined.')
          if(group)p.cents=Math.max(1,Math.round(p.cents*(100-group.discount)/100))
          if(b.redeem){
            check(await enterprise.points(m.id)>=100&&p.cents>500,'Requires 100 points and a price over $5.',409)
            p.cents-=500
          }
          let code=''
          if(b.code){
            code=field(b.code,20).toUpperCase()
            const promo=await one('SELECT discount FROM promos WHERE code=? AND ends>?',code,now)
            check(promo&&!await one('SELECT uid FROM redeemed WHERE uid=? AND code=?',m.id,code),'Invalid, expired or already used code.',409)
            p.cents=Math.max(1,Math.round(p.cents*(100-promo.discount)/100))
          }
          ref = await run('INSERT INTO ledger(club,uid,plan,cents,paid,prior,oldplan,oldstate) VALUES(?,?,?,?,?,?,?,?)', site, m.id, p.name, p.cents, now, m.expires, m.plan, m.state);
          if(code)await run('INSERT INTO redeemed VALUES(?,?,?)',m.id,code,ref)
          if(group)await run('INSERT INTO sponsored_sales VALUES(?,?)',ref,group.name)
          if(b.redeem)await run('INSERT INTO rewards VALUES(?,?)',ref,100)
          if(code||group||b.redeem)result.message='Recorded $'+(p.cents/100).toFixed(2)
          const end = (active(m, now) ? m.expires : now) + p.days * day;
          await run('INSERT INTO coverage VALUES(?,?)',ref,end);
          await run("UPDATE users SET plan=?,state='Active',expires=? WHERE id=?", p.name, end, m.id);
          await notify(m.id, p.name + ' membership recorded for ' + p.days + ' days.');
          break;
        }
      case 'refund':
        {
          allow(owner);
          const p = await one('SELECT * FROM ledger WHERE id=? AND refunded IS NULL', number(b.id));
          check(!(await one('SELECT invoice FROM invoices WHERE receipt=?', b.id)), 'Online receipts must be handled in Stripe.', 409);
          check(p && !(await one('SELECT id FROM ledger WHERE uid=? AND id>? AND refunded IS NULL', p.uid, p.id)), 'Only the latest outstanding sale can be refunded.', 409);
          await run('DELETE FROM vacations WHERE uid=?',p.uid)
          await run('UPDATE ledger SET refunded=? WHERE id=?', now, p.id);
          await run('UPDATE users SET plan=?,expires=?,state=? WHERE id=?', p.oldplan, p.prior, p.oldstate, p.uid);
          await release(p.uid, p.oldstate === 'Active' ? Math.max(now, p.prior || 0) : now);
          await notify(p.uid, 'Refund recorded for receipt #' + p.id);
          ref = p.id;
          break;
        }
      case 'vacation': {
        allow(member)
        const m=await user(u.id)
        check(!await one('SELECT uid FROM customers WHERE uid=? AND subscription IS NOT NULL',m.id),'Use your billing portal.',409)
        if(b.resume===true){
          check(m.state==='Paused'&&await update('DELETE FROM vacations WHERE uid=?',m.id),'Only a vacation pause can be resumed here.')
          await run("UPDATE users SET state='Active' WHERE id=?",m.id)
        }else{
          const until=now+number(b.days,1,30)*day
          check(active(m,now)&&m.expires>until&&!await one('SELECT id FROM visits WHERE uid=? AND departure IS NULL',m.id),'Check out and choose a period within your active term.')
          await run('INSERT INTO vacations VALUES(?,?)',m.id,until)
          await run("UPDATE users SET state='Paused' WHERE id=?",m.id)
          await release(m.id,now)
        }
        break
      }
      case 'status':
        {
          allow(desk);
          const m = await target();
          check(!(await one('SELECT uid FROM customers WHERE uid=? AND subscription IS NOT NULL', m.id)), 'Manage online billing in Stripe.', 409);
          check(['Active', 'Paused', 'Cancelled'].includes(b.state) && m.expires > now && m.state !== 'Cancelled' && m.state !== b.state, 'Invalid membership transition.');
          await run('DELETE FROM vacations WHERE uid=?',m.id)
          await run('UPDATE users SET state=? WHERE id=?', b.state, m.id);
          if (b.state !== 'Active') await release(m.id, now);
          await notify(m.id, 'Membership status changed to ' + b.state);
          ref = m.id + ': ' + b.state;
          break;
        }
      case 'pass':
        {
          allow(member);
          check(active(u, now), 'Active membership required.');
          const code = randomBytes(12).toString('hex'),
            qr = new QR(2, 1);
          qr.addData(code);
          qr.make();
          await run('INSERT INTO passes VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET token=excluded.token,expires=excluded.expires', u.id, digest(code), now + 120000);
          return {
            code,
            modules: qr.modules,
            expires: now + 120000
          };
        }
      case 'enter':
        {
          allow(desk);
          const pass = b.code ? await one('SELECT uid FROM passes WHERE token=? AND expires>?', digest(field(b.code)), now) : null;
          check(!b.code || pass, 'Invalid, expired or used pass.', 409);
          const m = await getMember(pass ? pass.uid : b.uid);
          check(active(m, now), 'Active membership required.', 409);
          check(!(await one('SELECT id FROM visits WHERE uid=? AND departure IS NULL', m.id)), 'Already checked in.', 409);
          check((await occupancy(site)) < location.capacity, 'Club full.', 409);
          await run('INSERT INTO visits(club,uid,arrival,source) VALUES(?,?,?,?)', site, m.id, now, pass ? 'QR' : 'Desk');
          await run('DELETE FROM passes WHERE uid=?', m.id);
          result = {
            message: 'Welcome, ' + m.name
          };
          ref = m.id;
          break;
        }
      case 'exit':
        allow(desk);
        ref = number(b.uid);
        check(await update('UPDATE visits SET departure=? WHERE uid=? AND departure IS NULL AND club=?', now, ref, site), 'No open visit.', 409);
        await run('UPDATE machine_sessions SET ends=? WHERE ends IS NULL AND equipment IN (SELECT id FROM equipment WHERE occupant=?)',now,ref)
        await run('UPDATE equipment SET occupant=NULL WHERE occupant=?',ref);
        await run('UPDATE guests SET departed=? WHERE uid=? AND club=? AND redeemed IS NOT NULL AND departed IS NULL', now, ref, site);
        break;
      case 'schedule':
        {
          allow(desk || u.role === 'Trainer');
          const tid = u.role === 'Trainer' ? u.id : number(b.trainer);
          check((await user(tid))?.role === 'Trainer', 'Select a trainer.');
          const start = number(b.start, now + 1, now + 730 * day),
            mins = number(b.minutes, 10, 240);
          check(!(await one('SELECT id FROM classes WHERE trainer=? AND cancelled=0 AND start<? AND start+minutes*60000>?', tid, start + mins * 60000, start)), 'Trainer already scheduled.', 409);
          ref = await run('INSERT INTO classes(club,title,trainer,start,minutes,capacity) VALUES(?,?,?,?,?,?)', site, field(b.title), tid, start, mins, number(b.capacity, 1, 200));
          break;
        }
      case 'cancelClass':
        {
          const c = await getClass(b.cid);
          allow(desk || c.trainer === u.id);
          check(c.start > now, 'Class already started.');
          for (const x of await all("SELECT uid FROM bookings WHERE cid=? AND status!='Cancelled'", c.id)) await notify(x.uid, c.title + ' was cancelled.');
          await run('UPDATE classes SET cancelled=1 WHERE id=?', c.id);
          await run("UPDATE bookings SET status='Cancelled' WHERE cid=?", c.id);
          ref = c.id;
          break;
        }
      case 'book':
      case 'leave':
        {
          allow(member || desk);
          const m = await target(),
            c = await getClass(b.cid);
          check(c.start > now, 'Class already started.');
          const old = await one("SELECT * FROM bookings WHERE uid=? AND cid=? AND status!='Cancelled'", m.id, c.id);
          if (action === 'leave') {
            check(old, 'No booking.', 409);
            await run("UPDATE bookings SET status='Cancelled' WHERE id=?", old.id);
            if (old.status === 'Booked') await promote(c);
          } else {
            check(!old, 'Already registered.', 409);
            check(active(m, now) && active(m, c.start), 'Membership must cover class start.');
            check(await available(m.id, c), 'Overlapping booking.', 409);
            const n = (await one("SELECT count(*) AS n FROM bookings WHERE cid=? AND status='Booked'", c.id)).n;
            const status = n < c.capacity ? 'Booked' : 'Waiting';
            await run('DELETE FROM bookings WHERE cid=? AND uid=?', c.id, m.id);
            await run('INSERT INTO bookings(cid,uid,status) VALUES(?,?,?)', c.id, m.id, status);
            result = {
              message: status === 'Booked' ? 'Spot reserved' : 'Added to waitlist'
            };
          }
          ref = c.id + ' / member ' + m.id;
          break;
        }
      case 'attendance':
        {
          const c = await getClass(b.cid);
          allow(desk || c.trainer === u.id);
          check(now >= c.start && ['Attended', 'Missed'].includes(b.status), 'Check class start and status.');
          check(await update("UPDATE bookings SET status=? WHERE cid=? AND uid=? AND status='Booked'", b.status, c.id, number(b.uid)), 'Booking not found.');
          ref = c.id + ' / ' + b.uid + ' ' + b.status;
          break;
        }
      case 'workout':
        {
          allow(u.role === 'Trainer');
          const m = await target();
          ref = await run('INSERT INTO workouts(uid,trainer,title,instructions,created) VALUES(?,?,?,?,?)', m.id, u.id, field(b.title), field(b.instructions, 1000), now);
          await notify(m.id, 'New workout from ' + u.name);
          break;
        }
      case 'complete':
        allow(member);
        ref = number(b.id);
        check(await update('UPDATE workouts SET done=? WHERE uid=? AND id=? AND done IS NULL', now, u.id, ref), 'Workout unavailable.');
        break;
      case 'announce':
        allow(owner);
        for (const m of await all("SELECT id FROM users WHERE role='Member'")) await notify(m.id, field(b.body, 500));
        break;
      case 'read':
        await run('UPDATE notices SET seen=1 WHERE uid=?', u.id);
        return {};
      default:
        check(false, 'Unknown operation.', 404);
    }
    await run('INSERT INTO audit(actor,action,target,created) VALUES(?,?,?,?)', u.id, action, String(ref), now);
    return result;
  }
  return {
    ...require('./stripe').billing({
      one,
      run,
      atomic,
      check,
      notify,
      user,
      preference,
      demo
    }),
    catalog:async()=>({...await enterprise.catalog(),...await community.directory()}),
    publicAction:community.publicAction,
    register:enterprise.register,
    remind:async(now=Date.now())=>{
      const count=await enterprise.remind(now)
      await community.campaigns(now)
      return count
    },
    google,login,
    card:(u,provider)=>{
      check(u.role==='Member'&&active(u,Date.now()),'Active membership required.',403)
      return wallet.card(u,provider)
    },
    session,
    snapshot,
    logout: async key => await run('DELETE FROM sessions WHERE token=?', digest(key)),
    change: async (u, a, b) => await atomic(async () => await mutate(u, a, b)),
    close
  };
}
module.exports = {
  open
};

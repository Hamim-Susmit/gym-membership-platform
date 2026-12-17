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
  file: ':memory:'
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
after(() => server.close());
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
  const src = require('node:fs').readFileSync(__dirname + '/../public/app.js', 'utf8').split("fetch('/health')")[0];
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
test('exact pass and session expiration boundaries', () => {
  const store = require('../store').open(':memory:', true);
  const clock = Date.now;
  const start = clock();
  try {
    Date.now = () => start;
    const key = store.login('member@peak.test', 'PeakDemo24!');
    const clerk = store.session(store.login('staff@peak.test', 'PeakDemo24!'));
    const pass = store.change(store.session(key), 'pass', {});
    assert.equal(pass.expires, start + 120000);
    Date.now = () => pass.expires;
    assert.throws(() => store.change(clerk, 'enter', {
      code: pass.code
    }), /expired/);
    Date.now = () => start + 8 * 3600000;
    assert.throws(() => store.session(key), /sign in/);
  } finally {
    Date.now = clock;
    store.close();
  }
});
test('private accounts persist across database reopen', () => {
  const fs = require('node:fs');
  const file = './test-' + require('node:crypto').randomUUID() + '.sqlite';
  const open = require('../store').open;
  const previous = [process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD];
  try {
    process.env.OWNER_EMAIL = 'private@example.test';
    process.env.OWNER_PASSWORD = 'local-test-only';
    const first = open(file, false);
    const key = first.login(process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD);
    first.change(first.session(key), 'create', {
      role: 'Member',
      name: 'Test User',
      email: 'sample@example.test',
      password: 'Sample password'
    });
    first.close();
    const second = open(file, false);
    assert.equal(second.snapshot(second.session(key)).members.length, 1);
    second.close();
  } finally {
    for (const [i, name] of ['OWNER_EMAIL', 'OWNER_PASSWORD'].entries()) {
      if (previous[i] === undefined) delete process.env[name];else process.env[name] = previous[i];
    }
    for (const suffix of ['', '-shm', '-wal']) fs.rmSync(file + suffix, {
      force: true
    });
  }
});
test('club capacity, host requirement, guest checkout and selected location',async()=>{
  await owner('club',{name:'Studio',address:'1 Test Way',amenities:'Yoga',hours:'9–5',capacity:2})
  const club=(await owner('state')).clubs.at(-1).id
  await member('choose',{club})
  await member('guest',{name:'Visitor'})
  const id=(await member('state')).guests[0].id
  await staff('admit',{id},409)
  await staff('choose',{club})
  await staff('admit',{id},409)
  await staff('enter',{uid:4})
  await staff('admit',{id})
  await staff('enter',{uid:5},409)
  assert.equal((await member('state')).clubs.at(-1).inside,2)
  await staff('exit',{uid:4})
  assert.equal((await member('state')).clubs.at(-1).inside,0)
  await staff('admit',{id},409)
  await staff('choose',{club:1})
  await member('choose',{club:1})
})
test('private progress, bounded effort and targets',async()=>{
  await member('goal',{goal:5})
  await member('log',{title:'Run',minutes:30,effort:8})
  await member('log',{title:'Run',minutes:30,effort:20},400)
  assert.equal((await member('state')).logs.length,1)
  assert.equal((await member('state')).preference.goal,5)
  assert.equal((await owner('state')).logs.length,0)
})

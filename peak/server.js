const http = require('node:http');
const fs = require('node:fs');
const {
  open
} = require('./store');
function start({
  demo = true,
  file = 'demo.sqlite',
  tenants = null,
  port = 3000,
  host = '127.0.0.1'
} = {}) {
  // Each configured DNS name gets its own SQLite database and owner.
  const registry=new Map()
  if(tenants){
    if(demo||process.env.STRIPE_SECRET_KEY||process.env.STRIPE_WEBHOOK_SECRET)throw Error('Use private mode and separate payment infrastructure for managed hosts.')
    const names=Object.keys(tenants)
    if(!names.length||names.some(name=>!/^[a-z0-9][a-z0-9.-]*$/.test(name)))throw Error('Invalid organization hostname')
    const root=require('node:path').resolve(file)
    fs.mkdirSync(root,{recursive:true,mode:0o700})
    for(const name of names){
      const db=root+'/'+name+'.sqlite'
      if(fs.existsSync(db)&&fs.lstatSync(db).isSymbolicLink())throw Error('Invalid database path')
      registry.set(name,open(db,false,tenants[name]))
    }
  }else registry.set('*',open(file,demo))
  const reminders=setInterval(async()=>{
    for(const pending of registry.values()){
      try{await (await pending).remind()}catch{console.error('Reminder job failed')}
    }
  },3600000)
  reminders.unref()
  const attempts = new Map();
  const files = {
    '/discover': ['index.html', 'text/html'],
    '/': ['index.html', 'text/html'],
    '/app.js': ['app.js', 'text/javascript'],
    '/style.css': ['style.css', 'text/css']
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; media-src 'self' blob:");
    const send = (data, status = 200) => {
      res.writeHead(status, {
        'Content-Type': 'application/json'
      });
      res.end(JSON.stringify(data));
    };
    try {
      const hostname=(req.headers.host||'').toLowerCase().split(':')[0]
      const ready=registry.get(tenants?hostname:'*')
      if(!ready)return send({error:'Unknown organization'},421)
      const store=await ready
      if(req.url==='/api/catalog'&&req.method==='GET')return send({...await store.catalog(),registration:demo||process.env.PUBLIC_TRIALS==='1'})
      const path = req.url;
      if (req.method === 'GET' && Object.hasOwn(files, path)) {
        const [name, type] = files[path];
        res.setHeader('Content-Type', type + '; charset=utf-8');
        const file = fs.readFileSync(__dirname + '/public/' + name);
        return res.end(name==='index.html' && process.env.PEAK_PREFIX==='/peak'?file.toString().replaceAll('="/','="/peak/'):file);
      }
      if (path === '/health') return send({
        ok: true,
        demo
      });
      const key = req.headers.authorization?.match(/^Bearer ([0-9a-f]{48})$/)?.[1] || req.headers.cookie?.match(/(?:^|; )peak=([0-9a-f]{48})/)?.[1] || '';
      if (req.method === 'GET' && path === '/api/state') return send(await store.snapshot(await store.session(key)));
      if (req.method !== 'POST' || !path.startsWith('/api/')) return send({
        error: 'Not found'
      }, 404);
      if (req.headers['content-type']?.split(';')[0] !== 'application/json' || req.headers['sec-fetch-site'] === 'cross-site') return send({
        error: 'Invalid request'
      }, 403);
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > (path === '/api/webhook' ? 500000 : 12000)) return send({
          error: 'Request too large'
        }, 413);
      }
      if (path === '/api/webhook') return send(await store.webhook(raw, req.headers['stripe-signature']));
      let body;
      try {
        body = JSON.parse(raw);
      } catch {}
      if (!body || Array.isArray(body) || typeof body !== 'object') return send({
        error: 'Invalid JSON'
      }, 400);
      const action = path.slice(5);
      function cookie(value) {
        res.setHeader('Set-Cookie', 'peak=' + value + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (value ? 28800 : 0) + (process.env.SECURE_COOKIE === '1' ? '; Secure' : ''));
      }
      if (action === 'login'||action==='register') {
        const ip = hostname+':'+action+':'+req.socket.remoteAddress;
        const recent = (attempts.get(ip) || []).filter(t => Date.now() - t < 60000);
        if (recent.length >= 10) return send({
          error: 'Try again in one minute.'
        }, 429);
        attempts.set(ip, [...recent, Date.now()]);
        if(action==='register'){
          if(!demo&&process.env.PUBLIC_TRIALS!=='1')return send({error:'Contact the front desk to start a trial.'},403)
          return send(await store.register(body))
        }
        const next = await store.login(body.email, body.password);
        attempts.delete(ip);
        await store.logout(key);
        if(body.native===true)return send({token:next});
        cookie(next);
        return send({});
      }
      if (action === 'logout') {
        await store.logout(key);
        cookie('');
        return send({});
      }
      if (action === 'checkout' || action === 'portal') return send(await store.redirect(await store.session(key), action, body));
      const result = await store.change(await store.session(key), action, body);
      if (action === 'password') cookie('');
      send(result);
    } catch (e) {
      if (!e.status) console.error(e);
      send({
        error: e.status ? e.message : 'Server error'
      }, e.status || 500);
    }
  });
  server.on('close', () => {clearInterval(reminders);for(const ready of registry.values())ready.then(s=>s.close())});
  return server.listen(port, host);
}
if (require.main === module) {
  const demo = process.env.DEMO !== '0';
  if (demo && process.env.HOST && process.env.HOST !== '127.0.0.1') throw Error('Demo is loopback only.');
  const server = start({
    demo,
    tenants:process.env.PEAK_TENANTS?JSON.parse(fs.readFileSync(process.env.PEAK_TENANTS,'utf8')):null,
    file: process.env.DB_FILE || (demo ? 'demo.sqlite' : 'peak.sqlite'),
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST
  });
  server.on('listening', () => console.log('Peak • http://' + server.address().address + ':' + server.address().port));
}
module.exports = {
  start
};

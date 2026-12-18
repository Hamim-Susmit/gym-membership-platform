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
  const registry=new Map(),databases=[]
  const attach=(name,file,ready)=>{
    registry.set(name,ready)
    if(file!==':memory:'&&file!=='postgres')databases.push(file)
  }
  if(tenants){
    if(demo||process.env.STRIPE_SECRET_KEY||process.env.STRIPE_WEBHOOK_SECRET)throw Error('Use private mode and separate payment infrastructure for managed hosts.')
    const names=Object.keys(tenants)
    if(!names.length||names.some(name=>!/^[a-z0-9][a-z0-9.-]*$/.test(name)))throw Error('Invalid organization hostname')
    const root=require('node:path').resolve(file)
    fs.mkdirSync(root,{recursive:true,mode:0o700})
    for(const name of names){
      const db=root+'/'+name+'.sqlite'
      if(fs.existsSync(db)&&fs.lstatSync(db).isSymbolicLink())throw Error('Invalid database path')
      attach(name,db,open(db,false,tenants[name]))
    }
  }else attach('*',file,open(file,demo))
  const reminders=setInterval(async()=>{
    for(const pending of registry.values()){
      try{await (await pending).remind()}catch{console.error('Reminder job failed')}
    }
  },3600000)
  reminders.unref()
  const attempts = new Map(), traffic = new Map()
  const cleanup=setInterval(()=>{
    for(const [k,t] of attempts)if(t.at(-1)<Date.now()-60000)attempts.delete(k)
    for(const [k,t] of traffic)if(t.until<=Date.now())traffic.delete(k)
  },60000)
  cleanup.unref()
  const backups=process.env.BACKUP_DIR&&setInterval(async()=>{
    for(const db of databases){
      try{await require('./recovery').snapshot(db,process.env.BACKUP_DIR)}
      catch{console.error('Scheduled SQLite backup failed')}
    }
  },86400000)
  backups?.unref()
  const files = {
    '/discover': ['index.html', 'text/html'],
    '/': ['index.html', 'text/html'],
    '/app.js': ['app.js', 'text/javascript'],
    '/style.css': ['style.css', 'text/css']
  };
  // Drop logs rather than block club requests during a collector outage.
  const logs=[]
  const collector=/^https:\/\//.test(process.env.PEAK_LOG_URL||'')&&process.env.PEAK_LOG_TOKEN
  const flush=collector&&setInterval(async()=>{
    if(!logs.length)return
    try{
      const res=await fetch(process.env.PEAK_LOG_URL,{method:'POST',redirect:'error',
        signal:AbortSignal.timeout(3500),body:JSON.stringify({events:logs.splice(0,250)}),
        headers:{Authorization:'Bearer '+process.env.PEAK_LOG_TOKEN,'Content-Type':'application/json'}})
      if(!res.ok)throw Error()
    }catch{console.error('Log collector unavailable')}
  },5000)
  if(flush)flush.unref()
  const metrics={requests:0,errors:0,totalMs:0}
  const server = http.createServer(async (req, res) => {
    const started=performance.now()
    res.on('finish',()=>{
      if(collector&&logs.length<500)logs.push({at:Date.now(),method:req.method,status:res.statusCode,ms:Math.round(performance.now()-started)})
      metrics.requests++
      if(res.statusCode>=500)metrics.errors++
      metrics.totalMs+=performance.now()-started
    })
    if(process.env.PEAK_LOG==='1'){
      const at=Date.now()
      res.on('finish',()=>console.log(JSON.stringify({at,method:req.method,status:res.statusCode,ms:Date.now()-at})))
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; media-src 'self' blob:; frame-src https://www.google.com");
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
      const peer=(tenants?hostname:'*')+':'+req.socket.remoteAddress
      if(req.url.startsWith('/api/')&&req.url!=='/api/webhook'){
        const now=Date.now()
        if(!traffic.has(peer)||traffic.get(peer).until<=now)traffic.set(peer,{until:now+60000,count:0})
        if(++traffic.get(peer).count>600)return send({error:'Request limit reached.'},429)
      }
      const store=await ready
      if(req.url==='/openapi.json'&&req.method==='GET')return send(require('./openapi'))
      const tenant=tenants?hostname:'*'
      if(req.url==='/metrics'&&process.env.METRICS_TOKEN&&req.headers.authorization==='Bearer '+process.env.METRICS_TOKEN){
        res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'})
        return res.end('peak_requests_total '+metrics.requests+'\npeak_errors_total '+metrics.errors+'\npeak_request_seconds_total '+metrics.totalMs/1000+'\n')
      }
      const browserId=req.headers.cookie?.match(/(?:^|; )__Host-peakflow=([\w-]{43})/)?.[1]
      const flowCookie=id=>'__Host-peakflow='+id+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+(id?300:0)
      if(req.method==='GET'&&req.url.startsWith('/google/callback?')){
        const home=process.env.PEAK_PREFIX==='/peak'?'/peak':'/'
        res.setHeader('Referrer-Policy','no-referrer')
        try{
          const result=await store.google.callback(browserId,new URL(req.url,'https://localhost').searchParams)
          res.writeHead(303,{'Set-Cookie':flowCookie(result.id||''),Location:home+(result.linked?'#linked':'#google')})
        }catch{
          res.writeHead(303,{'Set-Cookie':flowCookie(''),Location:home+'#google-error'})
        }
        return res.end()
      }
      if(req.url==='/api/catalog'&&req.method==='GET')return send({...await live.catalog(tenant,store),registration:demo||process.env.PUBLIC_TRIALS==='1'})
      const path = req.url;
      if (req.method === 'GET' && Object.hasOwn(files, path)) {
        const [name, type] = files[path];
        res.setHeader('Content-Type', type + '; charset=utf-8');
        const file = fs.readFileSync(__dirname + '/public/' + name);
        return res.end(name==='index.html' && process.env.PEAK_PREFIX==='/peak'?file.toString().replaceAll('="/','="/peak/'):file);
      }
      if (path === '/health') return send({
        ok: true,...(/^[a-f0-9]{40}$/.test(process.env.PEAK_REVISION||'')?{revision:process.env.PEAK_REVISION}:{}),...(process.env.PEAK_LIVE==='1'?{live:true}:{}),...(store.google.enabled?{google:true}:{}),
        demo
      });
      const key = req.headers.authorization?.match(/^Bearer ([0-9a-f]{48})$/)?.[1] || req.headers.cookie?.match(/(?:^|; )peak=([0-9a-f]{48})/)?.[1] || '';
      if (req.method === 'GET' && path === '/api/state') return send(await store.snapshot(await store.session(key)));
      if (req.method !== 'POST' || !path.startsWith('/api/')) return send({
        error: 'Not found'
      }, 404);
      if (req.headers['content-type']?.split(';')[0] !== 'application/json' || ['cross-site','same-site'].includes(req.headers['sec-fetch-site'])) return send({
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
        res.setHeader('Set-Cookie', 'peak=' + value + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (value ? 28800 : 0) + (process.env.SECURE_COOKIE === '1'||store.google.enabled ? '; Secure' : ''));
      }
      if (['login','register','inquire','ask','recover','reset','googleStart','googleFinish'].includes(action)) {
        const ip = peer+':'+action;
        const recent = (attempts.get(ip) || []).filter(t => Date.now() - t < 60000);
        if (recent.length >= 10) return send({
          error: 'Try again in one minute.'
        }, 429);
        attempts.set(ip, [...recent, Date.now()]);
        if(action==='register'){
          if(!demo&&process.env.PUBLIC_TRIALS!=='1')return send({error:'Contact the front desk to start a trial.'},403)
          return send(await store.register(body))
        }
        if(action==='googleStart'){
          const flow=await store.google.start(key,body)
          res.setHeader('Set-Cookie',flowCookie(flow.id))
          return send({url:flow.url})
        }
        if(action==='googleFinish'){
          const next=await store.google.finish(browserId,body.otp)
          await store.logout(key)
          cookie(next)
          return send({})
        }
        if(action!=='login')return send(await store.publicAction(action,body))
        const next = await store.login(body.email, body.password, body.otp);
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
      if(action==='wallet')return send(store.card(await store.session(key),body.provider))
      const result = await store.change(await store.session(key), action, body);
      if(['use','returnMachine','machine','report','repair','enter','exit','schedule','cancelClass','book','leave','attendance','club','job','removeJob','biography','publishReview','plan'].includes(action))live.invalidate(tenant)
      if (action === 'password') cookie('');
      send(result);
    } catch (e) {
      if (!e.status) console.error(e);
      send({
        error: e.status ? e.message : 'Server error'
      }, e.status || 500);
    }
  });
  const live=require('./live')(server,registry,tenants)
  server.on('close', () => {clearInterval(flush);clearInterval(reminders);clearInterval(cleanup);clearInterval(backups);for(const ready of registry.values())ready.then(s=>s.close())});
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

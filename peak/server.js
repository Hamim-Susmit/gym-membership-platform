const http = require('node:http');
const fs = require('node:fs');
const {
  open
} = require('./store');
function start({
  demo = true,
  file = 'demo.sqlite',
  port = 3000,
  host = '127.0.0.1'
} = {}) {
  const ready = open(file, demo);
  const attempts = new Map();
  const files = {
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
      const store = await ready;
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
      if (action === 'login') {
        const ip = req.socket.remoteAddress;
        const recent = (attempts.get(ip) || []).filter(t => Date.now() - t < 60000);
        if (recent.length >= 10) return send({
          error: 'Try again in one minute.'
        }, 429);
        attempts.set(ip, [...recent, Date.now()]);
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
  server.on('close', () => ready.then(s => s.close()));
  return server.listen(port, host);
}
if (require.main === module) {
  const demo = process.env.DEMO !== '0';
  if (demo && process.env.HOST && process.env.HOST !== '127.0.0.1') throw Error('Demo is loopback only.');
  const server = start({
    demo,
    file: process.env.DB_FILE || (demo ? 'demo.sqlite' : 'peak.sqlite'),
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST
  });
  server.on('listening', () => console.log('Peak • http://' + server.address().address + ':' + server.address().port));
}
module.exports = {
  start
};

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {start}=require('../server')
const WS=require('ws')

test('authenticated live refresh, metrics and optional Redis public catalog',{timeout:20000},async t=>{
  process.env.PEAK_LIVE='1'
  process.env.METRICS_TOKEN='local-metrics'
  process.env.PEAK_CACHE_NAMESPACE=require('node:crypto').randomUUID()
  const server=start({file:':memory:',port:0})
  t.after(()=>server.close())
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const post=(path,body,cookie='')=>fetch(base+'/api/'+path,{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const r=await post('login',{email:'owner@peak.test',password:'PeakDemo24!'})
  const cookie=r.headers.get('set-cookie').split(';')[0]
  const ws=new WS(base.replace('http','ws')+'/live',{origin:base,headers:{cookie}})
  t.after(()=>ws.terminate())
  await once(ws,'open')
  if(process.env.REDIS_URL){
    const cache=require('redis').createClient({url:process.env.REDIS_URL})
    await cache.connect()
    t.after(()=>cache.destroy())
    const key='peak:'+require('node:crypto').createHash('sha256').update(JSON.stringify([process.env.PEAK_CACHE_NAMESPACE,'*'])).digest('hex')
    for(let i=0;i<10&&!await cache.exists(key);i++){
      await fetch(base+'/api/catalog')
      await new Promise(r=>setTimeout(r,100))
    }
    const catalog=JSON.parse(await cache.get(key))
    assert(catalog.clubs.length)
    assert(!JSON.stringify(catalog).includes('@peak.test'))
  }
  const event=once(ws,'message')
  assert.equal((await post('job',{title:'Coach',description:'Part time'},cookie)).status,200)
  assert.equal(String((await event)[0]),'refresh')
  assert.equal((await (await fetch(base+'/api/catalog')).json()).jobs[0].title,'Coach')
  assert.equal((await fetch(base+'/metrics')).status,404)
  assert.match(await (await fetch(base+'/metrics',{headers:{Authorization:'Bearer local-metrics'}})).text(),/peak_requests_total/)
  ws.close()
  await once(ws,'close')
})
test('Google membership card signature validates and contains no door credentials',t=>{
  const crypto=require('node:crypto'),fs=require('node:fs')
  const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048})
  const path=require('node:path').join(require('node:os').tmpdir(),crypto.randomUUID())
  fs.writeFileSync(path,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600})
  t.after(()=>fs.unlinkSync(path))
  const w=require('../wallet')({APP_URL:'https://example.test',WALLET_ISSUER:'123',WALLET_CLASS:'123.generic',
    WALLET_EMAIL:'issuer@example.test',WALLET_KEY_FILE:path},false)
  const {url}=w.card({id:1,name:'Member',email:'member@example.test'},'google')
  const [a,b,c]=url.split('/').pop().split('.')
  assert(crypto.verify('RSA-SHA256',Buffer.from(a+'.'+b),publicKey,Buffer.from(c,'base64url')))
  const card=JSON.parse(Buffer.from(b,'base64url')).payload.genericObjects[0]
  assert.equal(card.classId,'123.generic')
  assert(!card.barcode&&!JSON.stringify(card).includes('member@example.test'))
})

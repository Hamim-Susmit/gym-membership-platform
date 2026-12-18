// One isolated demo server. Never sends traffic to a user-supplied host.
const {once}=require('node:events')
const {start}=require('../server')
async function main(){
  const server=start({port:0,file:':memory:'})
  try {
    await once(server,'listening')
    const base='http://127.0.0.1:'+server.address().port+'/api/'
    const res=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:'member@peak.test',password:'PeakDemo24!',native:true})})
    const {token}=await res.json()
    const times=[],begin=performance.now()
    await Promise.all(Array.from({length:10},async()=>{
      for(let i=0;i<25;i++){
        const at=performance.now()
        const r=await fetch(base+'state',{headers:{Authorization:'Bearer '+token}})
        if(!r.ok||(await r.json()).me.role!=='Member')throw Error('Unexpected response')
        times.push(performance.now()-at)
      }
    }))
    times.sort((a,b)=>a-b)
    console.log({requests:times.length,concurrency:10,p95ms:times[237],perSecond:250000/(performance.now()-begin)})
  } finally {server.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

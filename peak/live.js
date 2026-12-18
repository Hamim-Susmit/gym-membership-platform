const {createHash}=require('node:crypto')
module.exports=function live(server,registry,tenants){
  let socket,cache
  const {REDIS_URL,PEAK_CACHE_NAMESPACE}=process.env
  if(REDIS_URL&&PEAK_CACHE_NAMESPACE){
    cache=require('redis').createClient({url:REDIS_URL,disableOfflineQueue:true,socket:{connectTimeout:1500}})
    cache.on('error',()=>{})
    cache.connect().catch(()=>console.error('Catalog cache unavailable'))
  }
  const key=tenant=>'peak:'+createHash('sha256').update(JSON.stringify([PEAK_CACHE_NAMESPACE,tenant])).digest('hex')
  async function catalog(tenant,store){
    if(!cache?.isReady)return store.catalog()
    const id=key(tenant)
    try{
      const hit=await cache.get(id)
      if(hit)return JSON.parse(hit)
    }catch{}
    const data=await store.catalog()
    await cache.set(id,JSON.stringify(data),{EX:10}).catch(()=>{})
    return data
  }
  if(process.env.PEAK_LIVE==='1'){
    const {WebSocketServer}=require('ws')
    socket=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false})
    server.on('upgrade',async(req,stream,head)=>{
      try{
        const origin=new URL(req.headers.origin)
        if(req.url!=='/live'||origin.host!==req.headers.host||!['https:','http:'].includes(origin.protocol))return stream.destroy()
        const tenant=tenants?origin.hostname:'*'
        const store=await registry.get(tenant)
        const session=req.headers.cookie?.match(/(?:^|; )peak=([0-9a-f]{48})/)?.[1]
        if(!session||!store||socket.clients.size>=500)return stream.destroy()
        await store.session(session)
        socket.handleUpgrade(req,stream,head,ws=>{
          ws.tenant=tenant
          ws.on('error',()=>ws.terminate())
          ws.on('message',()=>ws.close(1008))
          const ttl=setTimeout(()=>ws.close(),300000)
          ws.once('close',()=>clearTimeout(ttl))
        })
      }catch{stream.destroy()}
    })
  }
  server.on('close',()=>{
    for(const ws of socket?.clients||[])ws.terminate()
    socket?.close()
    if(cache?.isOpen)cache.destroy()
  })
  function invalidate(tenant){
    if(cache?.isReady)cache.del(key(tenant)).catch(()=>{})
    for(const ws of socket?.clients||[])
      if(ws.tenant===tenant&&ws.readyState===1)ws.send('refresh')
  }
  return {catalog,invalidate}
}

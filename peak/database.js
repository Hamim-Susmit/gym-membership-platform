const fs = require('node:fs')
const {AsyncLocalStorage}=require('node:async_hooks')
async function connect(file){
  if(file==='postgres')return postgres()
  const {DatabaseSync}=require('node:sqlite')
  const db=new DatabaseSync(file)
  db.exec(fs.readFileSync(__dirname+'/schema.sql','utf8'))
  db.exec('CREATE TABLE IF NOT EXISTS settings(demo INTEGER NOT NULL)')
  return {
    all:(sql,...args)=>db.prepare(sql).all(...args),
    one:(sql,...args)=>db.prepare(sql).get(...args),
    run:(sql,...args)=>db.prepare(sql).run(...args).lastInsertRowid,
    update:(sql,...args)=>db.prepare(sql).run(...args).changes,
    async atomic(fn){
      db.exec('BEGIN IMMEDIATE')
      try {const result=await fn();db.exec('COMMIT');return result}
      catch(e){db.exec('ROLLBACK');throw e}
    },
    close:()=>db.close()
  }
}
async function postgres(){
  const {PrismaClient}=require('../backend/node_modules/@prisma/client')
  const prisma=new PrismaClient()
  const context=new AsyncLocalStorage()
  const client=()=>context.getStore()||prisma
  const atomic=fn=>prisma.$transaction(async tx=>{
    // All mutations share one transaction-scoped lock, including seat allocation.
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(842503)')
    return context.run(tx,fn)
  },{timeout:30000,maxWait:10000})
  await atomic(async()=>{
    for(const sql of fs.readFileSync(__dirname+'/postgres.sql','utf8').split(';')){
      if(sql.trim())await client().$executeRawUnsafe(sql)
    }
  })
  // SQL is always a server-side literal. User fields travel as bound parameters.
  function bind(sql){
    let i=0
    return sql.replace(/\? IS NULL/g,'CAST(? AS BIGINT) IS NULL').replace(/\?/g,()=>'$'+(++i))
  }
  async function all(sql,...args){
    const result=await client().$queryRawUnsafe(bind(sql),...args)
    return result.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='bigint'?Number(v):v])))
  }
  const update=(sql,...args)=>client().$executeRawUnsafe(bind(sql),...args)
  return {pg:true,all,atomic,update,
    one:async(sql,...args)=>(await all(sql,...args))[0],
    async run(sql,...args){
      if(/^INSERT INTO (users|classes|clubs|guests|ledger|workouts|logs|bookings|notices|audit|visits)\b/i.test(sql))
        return (await all(sql+' RETURNING id',...args))[0].id
      return update(sql,...args)
    },
    close:()=>prisma.$disconnect()
  }
}
module.exports={connect}

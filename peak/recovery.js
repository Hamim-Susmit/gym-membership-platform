// Write only to a fresh destination. Keep the source intact for rollback.
const fs = require('node:fs')
const path = require('node:path')
const {DatabaseSync, backup} = require('node:sqlite')

async function copy(source, target, restoring=false) {
  if (!fs.statSync(source).isFile()) throw Error('Expected an existing SQLite file')
  for(const suffix of ['-wal','-shm','-journal']) {
    if(fs.existsSync(target+suffix)) throw Error('Destination has sidecars')
  }
  const db = new DatabaseSync(source,{readOnly:true})
  try {
    db.prepare('SELECT demo FROM settings').get()
    fs.closeSync(fs.openSync(target,'wx',0o600))
    try {
      await backup(db,target)
      const dest = new DatabaseSync(target)
      try {
        if (dest.prepare('PRAGMA integrity_check').get().integrity_check!=='ok' ||
            dest.prepare('PRAGMA foreign_key_check').get()) throw Error('Integrity check failed')
        if(restoring){
          dest.exec('BEGIN; DELETE FROM sessions; DELETE FROM passes;')
          if(dest.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='resets'").get())
            dest.exec('DELETE FROM resets')
          dest.exec('COMMIT')
        }
      } finally { dest.close() }
    } catch (error) {
      fs.unlinkSync(target)
      throw error
    }
  } finally { db.close() }
}
async function snapshot(file,folder) {
  fs.mkdirSync(folder,{recursive:true,mode:0o700})
  const target=path.join(folder,path.basename(file)+'-'+Date.now()+'.sqlite')
  await copy(file,target)
  return target
}
module.exports={copy,snapshot}
if(require.main===module){
  const [action,source,target]=process.argv.slice(2)
  if(!['restore','backup'].includes(action)||!source||!target)
    throw Error('Usage: node recovery.js backup|restore source.sqlite fresh.sqlite')
  copy(source,target,action==='restore').then(()=>console.log('Verified',target))
}

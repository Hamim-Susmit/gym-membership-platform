const DAY = 86400000
const terms = "Seven days of club access starting now. No payment or automatic renewal. Follow posted club rules. We store your registration and agreement to operate your account."
module.exports = function enterprise({all,one,run,update,atomic,add,check,field,number,notify,token}) {
  const scope = async id => (await one('SELECT club FROM boundaries WHERE uid=?',id))?.club
  async function catalog(){
    return {
      terms,
      clubs:await all('SELECT id,name,address,hours,amenities FROM clubs ORDER BY id'),
      plans:await all('SELECT * FROM plans WHERE cents>0 ORDER BY cents'),
      classes:await all(`SELECT c.id,c.club,c.title,c.start,c.minutes,u.name,c.capacity-
        (SELECT count(*) FROM bookings b WHERE b.cid=c.id AND b.status IN ('Booked','Attended','Missed')) AS seats
        FROM classes c JOIN users u ON c.trainer=u.id WHERE c.cancelled=0 AND c.start>? ORDER BY c.start LIMIT 100`,Date.now()),
      reviews:await all('SELECT club,stars,body FROM reviews WHERE approved=1')
    }
  }
  async function register(b){
    return atomic(async()=>{
      check(b.accept==='trial-v1','Accept the current trial terms.')
      check(await one('SELECT id FROM clubs WHERE id=?',number(b.club)),'Unknown location.')
      const uid=await add(b.name,b.email,b.password)
      if(b.invite){
        const from=await one('SELECT uid FROM invite_codes WHERE code=?',field(b.invite,24).toLowerCase())
        check(from,'Referral code not recognized.')
        await run('INSERT INTO referrals VALUES(?,?)',uid,from.uid)
      }
      const now=Date.now()
      await run('INSERT INTO preferences(uid,club) VALUES(?,?)',uid,b.club)
      await run('INSERT INTO agreements VALUES(?,?,?,?)',uid,b.club,'trial-v1',now)
      await run("INSERT INTO plans VALUES('Peak 7-day access',0,7) ON CONFLICT(name) DO NOTHING")
      await run('INSERT INTO trials VALUES(?,?)',uid,now)
      await run("UPDATE users SET plan='Peak 7-day access',expires=? WHERE id=?",now+7*DAY,uid)
      await notify(uid,'Welcome! Your free trial ends in seven days with no automatic charge.')
      return {message:'Trial activated. Sign in to reserve a class.'}
    })
  }
  async function points(uid){
    const referrals=(await one('SELECT count(*) AS n FROM referrals r WHERE referrer=? AND EXISTS (SELECT id FROM ledger l WHERE l.uid=r.uid AND l.refunded IS NULL AND l.cents>0)',uid)).n
    const earned=(await one('SELECT count(*) AS n FROM ledger WHERE uid=? AND refunded IS NULL AND cents>0',uid)).n
    const used=(await one('SELECT coalesce(sum(r.points),0) AS n FROM rewards r JOIN ledger l ON l.id=r.receipt WHERE l.uid=? AND l.refunded IS NULL',uid)).n
    const birthdays=(await one("SELECT count(*) AS n FROM reminders WHERE uid=? AND kind='birthday'",uid)).n
    return referrals*100+earned*10+birthdays*25-used
  }
  async function state(u,club){
    const owner=u.role==='Owner',desk=owner||u.role==='Staff',member=u.role==='Member'
    const result={
      positions:await all('SELECT machine,slot FROM positions WHERE club=?',club),
      cases:desk?await all('SELECT * FROM cases WHERE club=? ORDER BY id DESC',club):await all('SELECT * FROM cases WHERE author=? ORDER BY id DESC',u.id),
      shifts:owner?await all('SELECT * FROM shifts ORDER BY begins'):member?[]:await all('SELECT * FROM shifts WHERE employee=? ORDER BY begins',u.id),
      stock:desk?await all('SELECT * FROM stock WHERE club=? ORDER BY item',club):[],
      moves:desk?await all('SELECT * FROM movements WHERE club=? ORDER BY id DESC LIMIT 50',club):[]
    }
    if(member)Object.assign(result,{
      points:await points(u.id),
      invite:await one('SELECT code FROM invite_codes WHERE uid=?',u.id),
      sponsor:await one('SELECT s.* FROM sponsors s JOIN sponsorships p ON p.sponsor=s.name WHERE p.uid=?',u.id),
      vacation:await one('SELECT until_at FROM vacations WHERE uid=?',u.id),
      saved:(await all('SELECT title FROM saved_classes WHERE uid=?',u.id)).map(r=>r.title),
      measures:await all('SELECT * FROM measures WHERE uid=? ORDER BY id DESC',u.id),
      agreement:await one('SELECT * FROM agreements WHERE uid=?',u.id),terms
    })
    if(owner)Object.assign(result,{
      sponsors:await all('SELECT * FROM sponsors'),
      links:await all('SELECT * FROM sponsorships'),
      sponsored:await all('SELECT * FROM sponsored_sales'),
      boundaries:await all('SELECT * FROM boundaries'),
      reviews:await all('SELECT * FROM reviews'),
      promos:await all('SELECT * FROM promos'),
      outstanding:await all('SELECT uid,club,cents FROM amounts_due'),
      customers:await all('SELECT uid,status FROM customers'),
      usage:await all('SELECT s.*,e.club FROM machine_sessions s JOIN equipment e ON e.id=s.equipment')
    })
    return result
  }
  async function act(u,club,action,b){
    const owner=u.role==='Owner',desk=owner||u.role==='Staff',member=u.role==='Member',now=Date.now()
    const allow=ok=>check(ok,'Access denied.',403)
    switch(action){
      case 'invite':
        allow(member)
        await run('INSERT INTO invite_codes VALUES(?,?) ON CONFLICT(uid) DO NOTHING',u.id,token().slice(0,16))
        return {}
      case 'sponsor':{
        allow(owner)
        const name=field(b.name)
        check(['Family','Corporate'].includes(b.kind)&&!await one('SELECT name FROM sponsors WHERE name=?',name),'Choose a new group name.')
        await run('INSERT INTO sponsors VALUES(?,?,?,?)',name,b.kind,number(b.seats,2,5000),number(b.discount,1,80))
        break
      }
      case 'linkGroup':{
        allow(owner)
        check(await one("SELECT id FROM users WHERE id=? AND role='Member'",number(b.uid)),'Select a member.')
        await run('DELETE FROM sponsorships WHERE uid=?',b.uid)
        if(b.sponsor){
          const group=await one('SELECT * FROM sponsors WHERE name=?',field(b.sponsor))
          check(group&&(await one('SELECT count(*) AS n FROM sponsorships WHERE sponsor=?',group.name)).n<group.limit_count,'Group full or unavailable.',409)
          await run('INSERT INTO sponsorships VALUES(?,?)',b.uid,group.name)
        }
        await notify(b.uid,'Your group pricing has changed. See Billing.')
        break
      }
      case 'pin':{
        allow(owner)
        check(await one('SELECT id FROM equipment WHERE club=? AND id=?',club,number(b.id)),'Choose a machine at this club.')
        await run('DELETE FROM positions WHERE machine=?',b.id)
        if(number(b.slot,0,36)){
          check(!await one('SELECT machine FROM positions WHERE club=? AND slot=?',club,b.slot),'Space occupied.',409)
          await run('INSERT INTO positions VALUES(?,?,?)',b.id,club,b.slot)
        }
        break
      }
      case 'saveClass':{
        allow(member)
        const c=await one('SELECT title FROM classes WHERE id=?',number(b.id))
        check(c,'Unknown class.')
        if(!await update('DELETE FROM saved_classes WHERE uid=? AND title=?',u.id,c.title))
          await run('INSERT INTO saved_classes VALUES(?,?)',u.id,c.title)
        return {}
      }
      case 'scope': {
        allow(owner)
        check(await one("SELECT id FROM users WHERE role='Staff' AND id=?",number(b.uid)),'Select staff.')
        await run('DELETE FROM boundaries WHERE uid=?',b.uid)
        if(number(b.club,0)){
          check(await one('SELECT id FROM clubs WHERE id=?',b.club),'Unknown location.')
          await run('INSERT INTO boundaries VALUES(?,?)',b.uid,b.club)
          await run('INSERT INTO preferences(uid,club) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET club=excluded.club',b.uid,b.club)
        }
        await run('DELETE FROM sessions WHERE uid=?',b.uid)
        break
      }
      case 'shift': {
        allow(owner)
        check(await one("SELECT id FROM users WHERE role!='Member' AND id=?",number(b.uid)),'Select employee.')
        const limit=await scope(b.uid)
        allow(!limit||limit===club)
        const end=number(b.start,now)+number(b.minutes,15,960)*60000
        check(!await one('SELECT id FROM shifts WHERE employee=? AND begins<? AND ends>?',b.uid,end,b.start),'Overlapping shift.',409)
        await run('INSERT INTO shifts(club,employee,begins,ends,commission) VALUES(?,?,?,?,?)',club,b.uid,b.start,end,number(b.cents,0,10000000))
        await notify(b.uid,'New shift scheduled. See Operations.')
        break
      }
      case 'unshift':
        allow(owner)
        check(await update('DELETE FROM shifts WHERE id=? AND begins>?',number(b.id),now),'Only future shifts can be removed.')
        break
      case 'stock': {
        allow(desk)
        const item=field(b.item),delta=number(b.qty,-100000,100000)
        check(delta!==0,'Quantity must change.')
        await run('INSERT INTO stock VALUES(?,?,0) ON CONFLICT(club,item) DO NOTHING',club,item)
        check(await update('UPDATE stock SET qty=qty+? WHERE club=? AND item=? AND qty+?>=0',delta,club,item,delta),'Insufficient stock.',409)
        await run('INSERT INTO movements(club,item,qty,created,actor) VALUES(?,?,?,?,?)',club,item,delta,now,u.id)
        break
      }
      case 'ticket':
        allow(b.kind==='Support'||(!member&&b.kind==='Incident'))
        await run('INSERT INTO cases(club,author,kind,body,created) VALUES(?,?,?,?,?)',club,u.id,b.kind,field(b.body,500),now)
        break
      case 'resolve': {
        allow(desk)
        const row=await one('SELECT * FROM cases WHERE id=? AND club=? AND reply IS NULL',number(b.id),club)
        check(row,'Ticket unavailable.',409)
        await run('UPDATE cases SET reply=? WHERE id=?',field(b.reply,500),b.id)
        await notify(row.author,'Ticket #'+b.id+' resolved. Open support for the reply.')
        break
      }
      case 'measure':
        allow(member)
        await run('INSERT INTO measures(uid,created,grams,waist) VALUES(?,?,?,?)',u.id,now,number(b.grams,1000,1000000),number(b.waist,1,5000))
        return {}
      case 'eraseMeasure':
        allow(member)
        await run('DELETE FROM measures WHERE uid=? AND id=?',u.id,number(b.id))
        return {}
      case 'review':
        allow(member)
        check(await one('SELECT id FROM visits WHERE uid=? AND club=?',u.id,club),'Visit this club first.')
        await run('INSERT INTO reviews(uid,club,stars,body) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET club=excluded.club,stars=excluded.stars,body=excluded.body,approved=0',u.id,club,number(b.stars,1,5),field(b.body,240))
        break
      case 'publishReview':
        allow(owner)
        check(await update('UPDATE reviews SET approved=1-approved WHERE uid=?',number(b.id)),'Unknown review.')
        break
      case 'promo': {
        allow(owner)
        const code=field(b.code,20).toUpperCase()
        check(/^[A-Z0-9]+$/.test(code)&&!await one('SELECT code FROM promos WHERE code=?',code),'Choose a unique alphanumeric code.')
        await run('INSERT INTO promos VALUES(?,?,?)',code,number(b.discount,1,90),now+number(b.days,1,365)*DAY)
        break
      }
      default:return null
    }
    await run('INSERT INTO audit(actor,action,target,created) VALUES(?,?,?,?)',u.id,action,String(b.id||b.uid||club),now)
    return {}
  }
  async function remind(now=Date.now()){
    return atomic(async()=>{
      let sent=0
      for(const v of await all('SELECT uid FROM vacations WHERE until_at<=?',now)){
        if(await update("UPDATE users SET state='Active' WHERE id=? AND state='Paused' AND expires>?",v.uid,now))
          await notify(v.uid,'Your vacation pause has ended.')
        await run('DELETE FROM vacations WHERE uid=?',v.uid)
      }
      for(const m of await all("SELECT id,expires FROM users WHERE role='Member' AND state='Active' AND expires BETWEEN ? AND ?",now-30*DAY,now+3*DAY)){
        const kind=m.expires>now?'renew':'expired'
        if(await update('INSERT INTO reminders VALUES(?,?,?) ON CONFLICT(uid,kind,due) DO NOTHING',m.id,kind,m.expires)){
          await notify(m.id,kind==='renew'?'Your current term ends in the next three days. Check Billing for renewal details.':'Your term ended. Visit Billing to explore plans.')
          sent++
        }
      }
      return sent
    })
  }
  return {scope,state,act,catalog,register,remind,points}
}

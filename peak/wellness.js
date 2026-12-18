// Member-only actions bypass the shared staff audit feed. The calorie calculator discards its input weight. Explicit progress readings are stored separately.
const foods = require('./foods.json')
const activities = [
  ['Bodyweight strength',3.0], ['Level walk · 2.8–3.4 mph',3.8],
  ['Weight training · varied resistance',3.5], ['Stationary bike · general',6.8],
  ['Calisthenics · moderate',3.8], ['Gentle stretching',2.3]
]
const exercises = [
 ['Chair stand','Legs','Stable chair','5 reps','Place a sturdy chair against a wall. Sit near its front edge, feet flat under knees.','Lean forward slightly, press through both feet and stand tall.','Sit down slowly. Use the armrests for support if needed.'],
 ['Wall push-up','Upper body','Wall','5 reps','Face a clear wall. Set palms about shoulder-width apart at chest height.','Keep your body straight. Bend your elbows slowly to bring your chest toward the wall.','Press back without locking your elbows. Stand closer to make it easier.'],
 ['Supported calf raise','Calves','Stable chair','5 reps','Stand behind a stable chair and rest your hands on the back.','Raise both heels slowly, keeping weight evenly distributed across your forefeet.','Lower with control. Use a smaller range if balance is difficult.'],
 ['Glute bridge','Hips','Mat','6 reps','Lie on your back with feet flat, knees bent and arms by your sides.','Gently brace your trunk and press through your feet to lift your hips.','Stop before your back arches. Pause and lower slowly.'],
 ['Supported side raise','Hips','Stable chair','5 each side','Stand facing a sturdy support, feet pointing ahead.','Move one leg a short distance out to the side without leaning your trunk.','Bring it back slowly. Repeat on the other side.'],
 ['Bird dog','Core','Mat','4 each side','Start on hands and knees, hands under shoulders and knees under hips.','Slide one foot back. If steady, lift that leg and reach the opposite arm forward.','Keep hips level. Return to the start and switch sides.'],
 ['Mini squat','Legs','Stable chair','5 reps','Stand tall behind a stable chair. Keep feet hip-width apart and hold the back lightly.','Bend your knees a little and send your hips back. Keep heels down and knees aligned with toes.','Push through both feet to stand. Only use a comfortable depth.'],
 ['Supported hip extension','Hips','Stable chair','5 each side','Stand upright facing the chair and hold it for balance.','Move one leg a little behind you without arching the lower back.','Return slowly, then repeat on the other leg.']
]
const routines = [
 ['Standing basics',[0,1,2,4]],['Lower body',[6,2,7,0]],['Mat and core',[3,5,3,5]]
]
const actions=new Set(['foods','meal','water','removeEntry','healthSync','eraseHealth','removeLog','shareWorkout','unshareWorkout'])
function wellness({one,all,run,update,check,number,field}){
  function dateKey(value){
    check(typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value,'Invalid calendar day.')
    check(Date.parse(value)<=Date.now()+86400000,'Future entries are unavailable.')
    return value
  }
  async function state(uid,club){
    return {
      activities,exercises,routines,foodCount:foods.length,
      sharedWorkouts:await all('SELECT logid,club FROM workout_shares WHERE uid=?',uid),
      workoutFeed:await all('SELECT CASE WHEN s.uid=? THEN s.logid ELSE NULL END AS logid,u.name,s.created FROM workout_shares s JOIN users u ON u.id=s.uid WHERE s.club=? AND s.created>=? ORDER BY s.created DESC,s.logid DESC LIMIT 50',uid,club,Date.now()-30*86400000),
      meals:await all('SELECT * FROM diary WHERE uid=? ORDER BY id DESC',uid),
      health:await all('SELECT * FROM daily_health WHERE uid=? ORDER BY localday DESC',uid)
    }
  }
  async function log(uid,b){
    const minutes=number(b.minutes,1,600)
    const title=field(b.title)
    const effort=number(b.effort,1,10)
    const kg=b.kg
    const retry=b.clientId!==undefined||b.completedAt!==undefined
    let created=Date.now()
    if(retry){
      check(typeof b.clientId==='string'&&/^[A-Za-z0-9_-]{16,80}$/.test(b.clientId),'Invalid workout request ID.')
      created=number(b.completedAt,1,Date.now()+60000)
      if(await one('SELECT client_id FROM workout_receipts WHERE uid=? AND client_id=?',uid,b.clientId))return {message:'Workout already saved',duplicate:true}
      check(created>=Date.now()-90*86400000,'Offline workout is more than 90 days old.')
      check(kg==null,'Offline workouts cannot include body weight.')
    }
    let kcal=null,activity=null
    if(kg!=null){
      check(Number.isFinite(kg)&&kg>=20&&kg<=500,'Check weight and units.')
      const [name,met]=activities[number(b.activity,0,activities.length-1)]
      activity=name
      kcal=Math.round(met*3.5*kg*minutes/200)
    }
    const id=await run('INSERT INTO logs(uid,title,minutes,effort,created) VALUES(?,?,?,?,?)',uid,title,minutes,effort,created)
    if(retry)await run('INSERT INTO workout_receipts(uid,client_id,created) VALUES(?,?,?)',uid,b.clientId,Date.now())
    if(kcal!==null)await run('INSERT INTO expenditure(logid,activity,kcal) VALUES(?,?,?)',id,activity,kcal)
    return {message:kcal===null?'Workout saved':'Workout saved · about '+kcal+' kcal',kcal}
  }
  async function change(uid,action,b,club){
    if(action==='shareWorkout'||action==='unshareWorkout'){
      const id=number(b.id)
      check(await one('SELECT id FROM logs WHERE id=? AND uid=?',id,uid),'Workout unavailable.',404)
      if(action==='unshareWorkout'){
        await run('DELETE FROM workout_shares WHERE logid=? AND uid=?',id,uid)
        return {message:'Workout is private'}
      }
      check(b.consent===true,'Confirm sharing your name and workout completion.',403)
      await run('INSERT INTO workout_shares(logid,uid,club,created) VALUES(?,?,?,?) ON CONFLICT(logid) DO NOTHING',id,uid,club,Date.now())
      return {message:'Shared with members viewing this club'}
    }
    if(action==='foods'){
      const tokens=field(b.q,90,2).toLowerCase().split(/\s+/)
      return {results:foods.filter(f=>tokens.every(t=>f[1].toLowerCase().includes(t))).slice(0,35)}
    }
    if(action==='removeLog'){
      const id=number(b.id)
      check(await one('SELECT id FROM logs WHERE id=? AND uid=?',id,uid),'Workout unavailable.',404)
      await run('DELETE FROM workout_shares WHERE logid=? AND uid=?',id,uid)
      await run('DELETE FROM expenditure WHERE logid=?',id)
      await run('DELETE FROM logs WHERE id=? AND uid=?',id,uid)
      return {}
    }
    if(action==='removeEntry'){
      check(await update('DELETE FROM diary WHERE id=? AND uid=?',number(b.id),uid),'Entry unavailable.',404)
      return {}
    }
    if(action==='eraseHealth'){
      await run('DELETE FROM daily_health WHERE uid=?',uid)
      return {message:'Imported totals removed from Peak'}
    }
    const d=dateKey(b.localday)
    if(action==='healthSync'){
      check(b.consent===true,'Confirm sharing before importing.',403)
      check(['Apple Health','Health Connect','Manual'].includes(b.source),'Unknown source.')
      const steps=b.steps==null?null:number(b.steps,0,300000)
      const active=b.active==null?null:number(b.active,0,30000)
      check(steps!==null||active!==null,'No data available.')
      await run(`INSERT INTO daily_health(uid,localday,source,steps,active,updated) VALUES(?,?,?,?,?,?)
        ON CONFLICT(uid,localday) DO UPDATE SET source=excluded.source,steps=excluded.steps,
        active=excluded.active,updated=excluded.updated`,uid,d,b.source,steps,active,Date.now())
      return {message:'Daily activity updated'}
    }
    if(action==='water'){
      await run("INSERT INTO diary(uid,localday,meal,name,quantity,kcal,protein,carbs,fat) VALUES(?,?,'Water','Water',?,0,0,0,0)",uid,d,number(b.ml,1,5000))
      return {}
    }
    check(['Breakfast','Lunch','Dinner','Snack'].includes(b.meal),'Choose a meal.')
    const grams=number(b.grams,1,5000)
    let item
    if(b.food!=null){
      item=foods.find(f=>f[0]===number(b.food))
      check(item,'Select a food.')
    }else{
      const values=[b.kcal,b.protein,b.carbs,b.fat]
      check(values.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=(i?100:910)),'Enter label values per 100 grams.')
      item=[0,field(b.name),...values]
    }
    const kcal=Math.round(item[2]*grams/100)
    const [protein,carbs,fat]=item.slice(3).map(v=>Math.round(v*grams/10))
    await run('INSERT INTO diary(uid,localday,meal,name,quantity,kcal,protein,carbs,fat) VALUES(?,?,?,?,?,?,?,?,?)',uid,d,b.meal,item[1],grams,kcal,protein,carbs,fat)
    return {message:'Meal saved'}
  }
  return {state,log,change,actions}
}
module.exports=wellness

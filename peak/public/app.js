const $ = s => document.querySelector(s),
  app = $('#app'),
  modal = $('dialog');
let googleEnabled=false,data,
  page = 'Overview',
  demo = false,
  stream,
  timer,
  toastTimer,
  busy = false,
  version = 0;
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[c]);
const money = n => new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD'
}).format(n / 100);
const date = t => t ? new Date(t).toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
}) : '—';
const time = t => new Date(t).toLocaleTimeString('en-US', {
  hour: 'numeric',
  minute: '2-digit'
});
const stamp = t => date(t) + ' · ' + time(t);
const role = () => data.me.role,
  owner = () => role() === 'Owner',
  member = () => role() === 'Member',
  trainer = () => role() === 'Trainer',
  desk = () => owner() || role() === 'Staff';
const who = id => esc([...data.members, ...data.team].find(m => m.id === id)?.name || '—');
const status = m => !m.plan ? 'Unpaid' : m.state === 'Cancelled' ? 'Cancelled' : m.expires <= data.now ? 'Expired' : m.state;
const inside = id => data.visits.some(v => v.uid === id && !v.departure);
const badge = s => `<span class="badge ` + (['Booked', 'Active', 'Paid', 'Attended', 'Done', 'Inside'].includes(s) ? 'green' : '') + `">` + esc(s) + '</span>';
const btn = (label, act, id = '', cls = '') => `<button type="button" class="` + cls + `" data-a="` + act + `" data-id="` + id + `">` + label + '</button>';
const empty = s => '<p class="empty">' + s + '</p>';
const panel = (title, body, action = '') => '<section><header><h3>' + title + '</h3>' + action + '</header>' + body + '</section>';
const table = (heads, rows) => rows.length ? '<div class="scroll"><table><thead><tr>' + heads.split('|').map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : empty('No records yet.');
const brand = '<div class="brand"><svg viewBox="0 0 40 32" width="39" aria-hidden="true"><path fill="currentColor" d="M0 30 17 1h9L9 30zm14 0L28 6l12 24H29l-2-7-4 7z"/></svg>PEAK</div>';
const icons = {
  Overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  Members: 'M16 21v-2a6 6 0 0 0-12 0v2 M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 4q6 3 0 7 M18 14q4 2 3 7',
  Visits: 'M3 12h13m-5-5 5 5-5 5 M15 3h6v18h-6',
  Classes: 'M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4 M8 15h3',
  Billing: 'M2 5h20v14H2z M2 10h20 M6 15h4',
  Training: 'M3 9v6 M6 6v12 M6 12h12 M18 6v12 M21 9v6',
  Inbox: 'M3 5h18v14H3z M3 6l9 7 9-7',
  Account: 'M19 21a7 7 0 0 0-14 0 M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  Team: 'M12 2 3 6v6q0 6 9 10 9-4 9-10V6z M8 12l3 3 5-6'
};
const icon = k => '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[k] + '"/></svg>';
async function api(action, body) {
  const r = await fetch(basePath+'/api/' + action, body ? {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  } : {});
  const result = await r.json();
  if (!r.ok) {
    if (r.status === 401 && action !== 'login') login();
    throw Error(result.error);
  }
  return result;
}
function toast(s) {
  clearTimeout(toastTimer);
  $('#toast').textContent = s;
  toastTimer = setTimeout(() => $('#toast').textContent = '', 3700);
}
function login() {
  version++;
  liveSocket?.close();liveSocket=null
  modal.close();
  data = null; journalDay='';matched=[];routine=null;
  page = 'Overview';branchFilter=0;reportRows=[];
  app.innerHTML = '<main class="login"><div class="intro">' + brand + '<div><small>PEAK ATHLETIC CLUB</small><h1>Make every<br>rep count<span>.</span></h1></div><small>MEMBERSHIP & CLUB OPERATIONS</small></div><div class="signin"><h2>Welcome back</h2><p>Sign in to your club account.</p>'+btn('Explore clubs & free trial','discover','','link') + form('login', input('Email', 'email', 'email') + input('Password', 'password', 'password')+input('Authenticator code if enabled','otp','text','','optional'), 'Sign in →')+btn('Forgot password?','forgot')+(googleEnabled?btn('Continue with Google','googleLogin'):'') + (demo ? '<hr><small>LOCAL DEMO · CHOOSE A ROLE</small><div class="roles">' + ['Owner', 'Staff', 'Trainer', 'Member'].map(r => btn(r, 'demo', r)).join('') + '</div><p>Sample data only. Payments are simulated.</p>' : '') + '</div></main>';
}
async function refresh() {
  const v = ++version;
  const next = await api('state');
  if (v !== version) return;
  data = next;
  connectLive()
  render();
}
function render() {
  const extra=member()?'Support':'Operations'
  if(data.bound&& !['Operations','Equipment','Inbox','Account'].includes(page))page='Operations'
  icons.Support=icons.Operations=icons.Inbox
  icons.Executive=icons.Overview
  const pages = data.bound?['Operations','Equipment','Inbox','Account']:['Overview','Clubs','Equipment',...(owner()?['Executive','Insights']:[]), ...(member()?['Nutrition','Progress','Devices']:[]), ...(desk() ? ['Members'] : []), ...(!trainer() ? ['Visits'] : []), 'Classes', ...(role() !== 'Staff' ? ['Training'] : []), ...(!trainer() ? ['Billing'] : []), ...(owner() ? ['Team'] : []), extra,'Inbox', 'Account'];
  icons.Equipment='M3 3h7v9H3zM14 3h7v5h-7zM3 16h7v5H3zM14 12h7v9h-7z'
  icons.Insights='M4 20V9h3v11zM11 20V4h3v16zM18 20v-7h3v7z'
  icons.Clubs='M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13M15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0';
  icons.Nutrition='M4 3v6q0 3 3 3t3-3V3M7 3v18M19 21V3q-5 1-5 11h5'
  icons.Devices='M8 6l1-4h6l1 4M8 18l1 4h6l1-4M5 6h14v12H5zM12 9v3l2 1'
  icons.Progress='M3 20V4 M3 20H22 M6 15l5-6 4 4 6-8';
  const unread = data.notices.filter(n => !n.seen).length;
  app.innerHTML = '<aside>' + brand + '<small>ATHLETIC CLUB</small><nav>' + pages.map(k => btn(icon(k) + k + (k === 'Inbox' && unread ? '<span aria-hidden="true"> (' + unread + ')</span>' : ''), 'nav', k, k === page ? 'on' : '')).join('') + '</nav><footer><b>' + esc(data.me.name) + '</b><br>' + role() + ' ' + btn('Sign out', 'logout', '', 'link') + '</footer></aside><main><div class="location">'+(data.bound?siteName(data.bound):btn(siteName(data.preference.club)+' ▾','nav','Clubs','link'))+'<span>'+site().inside+' / '+site().capacity+' inside</span></div><header class="top"><div><small>' + esc(new Date(data.now).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).toUpperCase()) + '</small><h1>' + page + '</h1></div><div class="actions">' + (data.bound?'':desk() ? btn('Scan pass', 'scan', '', 'dark') + btn('+ Member', 'create', 'Member', 'lime') : member() ? btn('My QR pass', 'pass', '', 'lime') : btn('+ Class', 'schedule', '', 'dark')) + '</div></header><div id="content"></div><p class="fine">' + (demo ? 'Local demo · Synthetic data · ' : '') + 'Times shown in your browser timezone</p></main>';
  $('#content').innerHTML = {
    Operations:operations,Support:operations,Executive:executive,Overview: overview,Clubs:clubs,Equipment:facility,Insights:insights,Progress:progress,Nutrition:nutrition,Devices:devices,
    Members: members,
    Classes: classes,
    Training: ()=> (member()?guides():'')+training(),
    Billing: billing,
    Visits: visits,
    Team: team,
    Inbox: inbox,
    Account: account
  }[page]();
}
function stats(items) {
  return '<div class="stats">' + items.map(([label, value, sub]) => '<section><small>' + label + '</small><strong>' + value + '</strong><span>' + sub + '</span></section>').join('') + '</div>';
}
const site=()=>data.clubs.find(c=>c.id===data.preference.club);
const siteName=id=>esc(data.clubs.find(c=>c.id===id)?.name);
function clubs(){
  const list=data.clubs.map(c=>'<section class="branch"><small>'+ (c.id===site().id?'SELECTED CLUB':'CLUB '+c.id)+'</small><h3>'+esc(c.name)+'</h3><p>'+esc(c.address)+'<br>'+esc(c.hours)+'<br>'+esc(c.amenities)+'</p><progress value="'+c.inside+'" max="'+c.capacity+'"></progress><p>'+c.inside+' inside · '+(c.capacity-c.inside)+' spots left</p>'+(c.id===site().id?btn('View classes','nav','Classes','lime'):btn('Select club','choose',c.id))+(owner()?btn('Edit','club',c.id):'')+'</section>').join('');
  const guests=data.guests.filter(g=>g.club===site().id).map(g=>{
    const state=g.revoked?'Revoked':g.departed?'Left':g.redeemed?'Inside':g.expires<=data.now?'Expired':'Valid';
    return ['#'+g.id+' '+esc(g.name),who(g.uid),stamp(g.expires),badge(state),state==='Valid'?(desk()?btn('Admit','admit',g.id):'')+btn('Revoke','revoke',g.id):state==='Inside'&&desk()?btn('Check out','depart',g.id):''];
  });
  return (owner()?btn('+ Add club','club','','dark'):'')+'<div class="branches">'+list+'</div>'+(trainer()?'':panel('Guests · '+siteName(site().id),table('Guest|Host|Expires|Status|',guests),member()?btn('Invite guest','guest'):''));
}
// Calendar keys are device-local. Device activity and workout estimates stay separate.
function localKey(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
let journalDay='',searchVersion=0
const todayKey=()=>localKey(new Date(data.now))
const amount=(list,k)=>list.reduce((s,item)=>s+(item[k]||0),0)
const recentDays=()=>Array.from({length:7},(_,i)=>{
  const d=new Date(data.now)
  d.setDate(d.getDate()-6+i)
  return localKey(d)
})
function nutrition(){
  const current=journalDay||todayKey()
  const entries=data.meals.filter(m=>m.localday===current),foods=entries.filter(m=>m.meal!=='Water')
  const menu=btn('+ Food','food','','dark')+btn('+ Water','water')
  const diary=entries.map(m=>'<article><div class="grow"><small>'+esc(m.meal.toUpperCase())+'</small><b>'+esc(m.name)+'</b><small>'+m.quantity+(m.meal==='Water'?' ml':' g · '+m.kcal+' kcal · '+m.protein/10+' g protein')+'</small></div>'+btn('Remove','removeEntry',m.id)+'</article>').join('')
  const dateInput='<label>Journal date<input id="journalDay" type="date" value="'+current+'" max="'+todayKey()+'"></label>'
  const water=amount(entries.filter(m=>m.meal==='Water'),'quantity')
  const total=amount(foods,'kcal')
  return '<section class="pass"><header><div><small>FOOD JOURNAL</small><h2>'+total.toLocaleString()+' kcal</h2>'+foods.length+' items · '+water+' ml water</div>'+dateInput+'</header></section>'+
    stats([['Protein',amount(foods,'protein')/10+' g','Logged'],['Carbohydrates',amount(foods,'carbs')/10+' g','Logged'],['Fat',amount(foods,'fat')/10+' g','Logged']])+
    panel('Meals & water',diary||empty('Start with a food or drink. You can search by ingredient or enter a label.'),menu)+
    panel('Meal ideas',[
      ['Oat bowl','Mix oats with yogurt and sliced banana. Add cinnamon to taste.'],
      ['Lentil bowl','Combine cooked lentils, rice, cucumber and tomatoes. Dress with lemon and olive oil.'],
      ['Chicken & greens','Serve cooked chicken with roasted sweet potato and sautéed greens.']
    ].map(([name,description])=>'<article><div class="grow"><b>'+name+'</b><small>'+description+'</small></div>'+btn('Add ingredient','food')+'</article>').join(''))+
    panel('Last seven days',table('Day|Food (kcal)|Protein (g)|Water (ml)',recentDays().reverse().map(d=>{
      const rows=data.meals.filter(m=>m.localday===d)
      return [d,rows.length?amount(rows,'kcal'):'—',rows.length?amount(rows,'protein')/10:'—',rows.length?amount(rows.filter(m=>m.meal==='Water'),'quantity'):'—']
    })),btn('CSV','csv','meals'))+
    '<p class="fine">Food nutrition data from TempoLife (tempolife.app), CC-BY-4.0. USDA subset · '+data.foodCount.toLocaleString()+' foods. Values are approximate. Check labels and allergens.</p>'
}
function foodDialog(){
  show('Find a food','<label>Search '+data.foodCount.toLocaleString()+' foods<input type="search" id="foodQuery" placeholder="Try bananas, eggs or brown rice"></label><div id="matches" aria-live="polite"></div>'+btn('Use a package label','custom'))
  $('#foodQuery').focus()
}
let matched=[]
async function findFood(query){
  const token=++searchVersion
  const node=$('#matches')
  node.textContent=''
  if(query.trim().length<2)return
  const r=await api('foods',{q:query})
  if(token!==searchVersion||node!==$('#matches'))return
  matched=r.results
  node.innerHTML=matched.map(([id,name,kcal],i)=>'<article><div class="grow"><b>'+esc(name)+'</b><small>'+kcal+' kcal / 100 g</small></div>'+btn('Select','portion',i)+'</article>').join('')||empty('No matches. Try another name or use a label.')
}
function portion(item){
  const labels=['Breakfast','Lunch','Dinner','Snack']
  const fields=item?input('','food','hidden',item[0])+'<p>'+esc(item[1])+' · '+item[2]+' kcal per 100 g</p>':
    input('Food name','name')+'<b>Label values per 100 g</b>'+['kcal','protein','carbs','fat'].map(k=>input(k+(k==='kcal'?'':' (g)'),k,'number','','min="0" step="0.1"')).join('')
  show('Log food',form('meal',fields+select('Meal','meal',labels.map(m=>[m,m]))+input('Portion in grams','grams','number',100,'min="1" max="5000"')+'<output id="portionPreview"></output>','Add to journal'))
  if(item)$('#portionPreview').dataset.energy=item[2]
  previewEnergy()
}
function previewEnergy(){
  const out=$('#portionPreview')
  if(out){
    const energy=Number(out.dataset.energy??$('[name=kcal]')?.value)
    const grams=Number($('[name=grams]').value)
    out.textContent=grams>0&&energy>=0?Math.round(energy*grams/100)+' kcal for this portion':''
  }
  const kcal=$('#caloriePreview')
  if(kcal){
    const kg=Number($('[name=weight]').value)*($('[name=unit]').value==='lb'?0.45359237:1)
    const met=data.activities[Number($('[name=activity]').value)][1]
    const mins=Number($('[name=minutes]').value)
    kcal.textContent=kg>=20&&kg<=500&&mins>0?'Estimated gross energy · '+Math.round(met*3.5*kg*mins/200)+' kcal':'Leave weight empty to skip the estimate.'
  }
}
document.addEventListener('input',e=>{
  if(e.target.id==='foodQuery')findFood(e.target.value).catch(fail)
  if(modal.open)previewEnergy()
})
document.addEventListener('change',e=>{
  if(e.target.id==='journalDay'&&e.target.validity.valid&&e.target.value){
    journalDay=e.target.value;render()
  }
})
function logDialog(name='',minutes=20){
  show('Log a workout',form('log',input('Session name','title','text',name)+
    select('Activity for calorie estimate','activity',data.activities.map(([title],i)=>[i,title]))+
    input('Minutes','minutes','number',minutes,'min="1" max="600"')+
    input('Perceived effort · 1–10','effort','number',5,'min="1" max="10"')+
    '<div class="pair"><label>Weight · optional<input name="weight" type="number" step="0.1" min="1"></label>'+select('Unit','unit',[['kg','kg'],['lb','lb']])+'</div><output id="caloriePreview"></output><small>Adult MET estimate including resting energy. Weight is used for this calculation only. Never add this estimate to your watch’s active calories.</small>','Save workout'))
  previewEnergy()
}
function mapView(list){
  const slotName=i=>'ABCDEF'[Math.floor((i-1)/6)]+((i-1)%6+1)
  const cells=Array.from({length:36},(_,k)=>{
    const slot=k+1
    const machine=list.find(m=>m.id===data.positions.find(p=>p.slot===slot)?.machine)
    const label=slotName(slot)
    if(!machine)return '<span>'+label+'</span>'
    return btn(label+' · '+esc(machine.label)+'<br>'+esc(machine.state),'mapDetails',machine.id,machine.state==='Available'?'lime':'dark')
  })
  return panel('Floor map','<p>Select a machine for details. Unmapped equipment is listed by zone below.</p><div class="scroll"><div class="gridmap">'+cells.join('')+'</div></div>',owner()&&list.length?btn('Place machine','pin'):'')
}
function facility(){
  const list=data.equipment.filter(e=>e.club===site().id)
  const zones=[...new Set(list.map(e=>e.zone))]
  const cards=zones.map(zone=>panel(esc(zone),'<div class="floor">'+list.filter(e=>e.zone===zone).map(e=>{
    const fault=e.state==='Maintenance'
    const use=e.state==='Available'&&member()?btn('Start using','use',e.id):e.state==='Yours'||desk()&&e.state==='In use'?btn('Release','returnMachine',e.id):''
    const fix=fault?(desk()?btn('Resolve ticket','repair',e.id):''):btn('Report issue','report',e.id,'link')
    return '<div class="machine"><b>'+esc(e.label)+'</b>'+badge(e.state)+(e.issue?'<p>'+esc(e.issue)+'</p>':'')+'<div>'+use+fix+'</div></div>'
  }).join('')+'</div>')).join('')
  const fixes=data.repairs.filter(r=>r.club===site().id)
  return '<section class="pass"><header><h3>'+siteName(site().id)+'</h3>'+(owner()?btn('+ Equipment','machine','','lime'):'')+'</header><h2>'+list.filter(e=>e.state==='Available').length+' / '+list.length+' available</h2>Check in before using equipment. Members report use. Returning a machine or checking out frees it.</section>'+
    mapView(list)+(cards||panel('Equipment',empty('No machines have been added for this location.')))+
    (desk()?panel('Maintenance history',table('Machine|Issue|Opened|Closed',fixes.map(r=>[esc(r.label),esc(r.issue),stamp(r.opened),r.closed?stamp(r.closed):badge('Open')]))):'')
}
let period=30
function insights(){
  const cutoff=data.now-period*86400000
  const sales=data.payments.filter(p=>p.paid>=cutoff&&!p.refunded)
  const expenses=data.expenses.filter(e=>e.created>=cutoff)
  const visits=data.visits.filter(v=>v.arrival>=cutoff)
  const completed=visits.filter(v=>v.departure)
  const gross=amount(sales,'cents'),spent=amount(expenses,'cents')
  const byClub=data.clubs.map(c=>{
    const local=list=>list.filter(x=>x.club===c.id)
    const v=local(visits),paid=amount(local(sales),'cents'),cost=amount(local(expenses),'cents')
    const hours=Array(24).fill(0)
    v.forEach(x=>hours[new Date(x.arrival).getHours()]++)
    const peak=hours.indexOf(Math.max(...hours))
    return [esc(c.name),v.length,v.length?String(peak).padStart(2,'0')+':00':'—',money(paid),money(cost),money(paid-cost)]
  })
  const signups=data.trials.filter(t=>t.started>=cutoff)
  const converted=signups.filter(t=>data.payments.some(p=>p.uid===t.uid&&!p.refunded&&p.paid>=t.started))
  const roster=data.members.filter(m=>status(m)==='Active').map(m=>{
    const last=data.visits.find(v=>v.uid===m.id)
    const days=last?Math.floor((data.now-last.arrival)/86400000):null
    const left=Math.ceil((m.expires-data.now)/86400000)
    return {m,days,left}
  }).filter(r=>r.days===null||r.days>=14||r.left<=7).sort((a,b)=>a.left-b.left)
  const classes=data.classes.filter(c=>!c.cancelled&&c.start>=cutoff&&c.start<=data.now)
  const trainers=data.team.filter(t=>t.role==='Trainer').map(t=>{
    const cs=classes.filter(c=>c.trainer===t.id)
    const bookings=data.bookings.filter(b=>cs.some(c=>c.id===b.cid))
    const n=bookings.filter(b=>b.status==='Attended').length,miss=bookings.filter(b=>b.status==='Missed').length
    return [who(t.id),cs.length,n,miss,n+miss?Math.round(miss/(n+miss)*100)+'%':'—']
  })
  return '<div class="filters">'+[7,30,90].map(n=>btn(n+' days','range',n,n===period?'dark':'')).join('')+btn('Print report','print')+'</div>'+
    stats([['Net receipts',money(gross),'Excludes reversed sales'],['Logged expenses',money(spent),'All clubs'],['Balance',money(gross-spent),'Receipts less logged costs'],['Visitors',new Set(visits.map(v=>v.uid)).size,'Unique members'],['Mean visit',completed.length?Math.round(completed.reduce((s,v)=>s+v.departure-v.arrival,0)/60000/completed.length)+' min':'—',completed.length+' completed visits'],['Trial conversion',signups.length?Math.round(100*converted.length/signups.length)+'%':'—',converted.length+' of '+signups.length+' new trials']])+
    panel('Location performance',table('Club|Visits|Peak hour|Payments|Costs|Balance',byClub),btn('Add expense','expense'))+
    panel('Attendance',table('Trainer|Classes|Attended|Missed|No-show rate',trainers))+
    panel('Follow up today','<p>Active members with no recorded visits, 14 days away or a renewal within seven days. This list uses attendance and membership dates only.</p>'+table('Name|Last visit|Days left|',roster.map(({m,days,left})=>[who(m.id),days===null?'No visit':days+' days ago',left,btn('Review','manage',m.id)])))+
    panel('Expenses',table('Date|Location|Item|Amount',expenses.map(e=>[date(e.created),siteName(e.club),esc(e.description),money(e.cents)])),btn('All expenses CSV','csv','expenses'))
}
function favoriteClasses(){
  const titles=[...new Map(data.classes.map(c=>[c.title,c])).values()]
  return panel('Class preferences','<p>Saved titles come first, followed by favorite coaches and classes you attended.</p><div class="filters">'+titles.map(c=>btn((data.saved.includes(c.title)?'★ ':'☆ ')+esc(c.title),'saveClass',c.id)).join('')+'</div>')+panel('Favorite instructors',data.team.filter(t=>t.role==='Trainer').map(t=>'<article><b>'+who(t.id)+'</b>'+btn(data.favorites.includes(t.id)?'★ Saved':'☆ Save','favorite',t.id)+'</article>').join('')||empty('No trainers yet.'))
}
function achievements(){
  const days=new Set(data.logs.map(x=>localKey(new Date(x.created))))
  const d=new Date(data.now)
  if(!days.has(localKey(d)))d.setDate(d.getDate()-1)
  let streak=0
  while(days.has(localKey(d))){streak++;d.setDate(d.getDate()-1)}
  return panel('Milestones','<div class="filters">'+badge(streak+' day streak')+badge(data.logs.length?'First session ✓':'Log your first workout')+badge(days.size>=5?'Five training days ✓':days.size+' / 5 training days')+'</div>')
}

function guides(){
  const routines=data.routines.map(([name,indices],i)=>'<article><div class="grow"><b>'+esc(name)+'</b><small>'+indices.map(n=>esc(data.exercises[n][0])).join(' · ')+'</small></div>'+btn('Start','begin',i,'dark')+'</article>').join('')
  const library=data.exercises.map(([title,area,gear,reps,...steps],i)=>'<details><summary>'+esc(title)+'<small>'+esc(area)+' · '+esc(gear)+' · '+esc(reps)+'</small></summary><ol>'+steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol>'+demonstration(title)+btn('Practice','practice',i)+'</details>').join('')
  const order=data.routines.map(([name],i)=>({name,i,last:data.logs.find(l=>l.title===name)?.created||0})).sort((a,b)=>a.last-b.last)
  const next=order[0]
  return panel('Try next · '+esc(next.name),'<p>Rotate through routines, starting with one you have not logged recently. Choose a session that suits you.</p>',btn('Try routine','begin',next.i))+panel('Guided routines',routines,btn('+ Log workout','log'))+panel('Exercise library','<p>Warm up at an easy pace. Use a comfortable range, take breaks as needed and stop if you feel pain or dizziness.</p>'+library)
}
let routine
function begin(name,sequence){
  routine={name,sequence,index:0,elapsed:0,since:Date.now(),paused:false}
  drawMove()
}
function durationMs(){return routine.elapsed+(routine.paused?0:Date.now()-routine.since)}
function drawMove(){
  const r=routine
  const [title,area,gear,reps,...steps]=data.exercises[r.sequence[r.index]]
  show(esc(r.name),'<div class="move"><small>MOVE '+(r.index+1)+' OF '+r.sequence.length+' · '+esc(area)+'</small><h2>'+esc(title)+'</h2>'+esc(reps)+' · '+esc(gear)+'</div><ol>'+steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol><small>Use a comfortable range. Stop if you feel pain or dizziness.</small><article><b id="elapsed"></b>'+btn(r.paused?'Resume':'Pause','pauseMove')+(r.index?btn('Back','prevMove'):'')+btn(r.index+1===r.sequence.length?'Finish':'Next move','nextMove','','dark')+'</article>')
  const tick=()=>{const s=Math.floor(durationMs()/1000);$('#elapsed').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
  tick();timer=setInterval(tick,500)
}
function devices(){
  const h=data.health.find(x=>x.localday===todayKey())
  return '<section class="pass"><small>DAILY ACTIVITY · TODAY</small><h2>'+(h?.steps==null?'—':h.steps.toLocaleString())+' steps</h2>'+(h?.active??'—')+' active kcal · '+(h?esc(h.source):'No import yet')+'</section>'+
    panel('Connect a watch','<ol><li>Sync your watch with its companion app on your phone.</li><li>Allow that app to share steps and active energy with Apple Health or Android Health Connect.</li><li>In the Peak native app open Devices. Preview today or yesterday, then confirm the totals you want to save.</li></ol><p>The browser cannot read your phone’s health data. For other devices, copy the totals manually. Saving replaces the selected day. Only your member account can read this journal through Peak.</p>',btn('Enter totals','manualHealth','','dark'))+
    panel('Activity history',table('Day|Source|Steps|Active kcal|Saved',data.health.map(h=>[h.localday,esc(h.source),h.steps??'—',h.active??'—',stamp(h.updated)])),data.health.length?btn('Export CSV','csv','health')+btn('Erase imports','eraseHealth'):'')
}
function workoutCommunity(){
  const feed=data.workoutFeed||[]
  return panel('Club workout celebrations','<p>Only workouts you choose to share appear here. Members viewing this club can see your display name and share time, but not your workout title, effort, health data or duration. Posts disappear from the feed after 30 days.</p>'+feed.map(e=>'<article><div class="grow"><b>'+esc(e.name)+'</b><small>Completed a workout · '+stamp(e.created)+'</small></div>'+(e.logid!=null?btn('Unshare','unshareWorkout',e.logid):'')+'</article>').join('')+(feed.length?'':empty('No shared workouts yet.')))
}
function progress(){
  const recent=data.logs.filter(l=>l.created>data.now-604800000)
  const estimated=recent.filter(l=>l.kcal!==null)
  const observed=data.health.filter(h=>recentDays().includes(h.localday)&&h.active!==null)
  return stats([['Workouts',recent.length,'Rolling seven days'],['Minutes',amount(recent,'minutes'),'Logged duration'],['Estimated kcal',estimated.length?amount(estimated,'kcal'):'—',estimated.length+' workouts · gross'],['Active kcal',observed.length?amount(observed,'active'):'—',observed.length+' days · device or manual']])+
    achievements()+workoutCommunity()+measurements()+panel('Weekly target','<progress value="'+recent.length+'" max="'+data.preference.goal+'"></progress><p>'+recent.length+' of '+data.preference.goal+' sessions · Active calories and gross workout estimates overlap and are never added.</p>',btn('Edit goal','goal'))+
    panel('Workout journal',table('Session|Date|Minutes|Effort|Gross kcal|',data.logs.map(l=>[esc(l.title),stamp(l.created),l.minutes,l.effort+'/10',l.kcal??'—',(data.sharedWorkouts.some(s=>s.logid===l.id)?btn('Unshare','unshareWorkout',l.id):btn('Share completion','shareWorkout',l.id))+btn('Remove','removeLog',l.id)])),btn('CSV','csv','logs')+btn('+ Log workout','log','','dark'))
}

function overview() {
  const m = data.me,
    upcoming = data.classes.filter(c => !c.cancelled && c.start > data.now);
  if (trainer()) return stats([['Your classes', upcoming.filter(c => c.trainer === m.id).length, 'Upcoming'], ['Workouts', data.workouts.length, 'Assigned'], ['Completed', data.workouts.filter(x => x.done).length, 'Workouts']]) + classes() + training();
  if (member()) return '<section class="pass"><small>MEMBER #' + m.id + '</small><h2>' + esc(m.name) + '</h2>' + badge(status(m)) + ' ' + esc(m.plan || 'No plan') + ' · Expires ' + date(m.expires) + '</section>' + stats([['Visits', data.visits.length, inside(m.id) ? 'Checked in' : 'All time'], ['Bookings', upcoming.filter(c => data.bookings.some(b => b.cid === c.id && b.status === 'Booked')).length, 'Upcoming'], ['Workouts', data.workouts.filter(w => !w.done).length, 'To complete']]) + panel('My schedule', classList(upcoming.filter(c => data.bookings.some(b => b.cid === c.id && b.status !== 'Cancelled'))), btn('Find classes →', 'nav', 'Classes')) + training();
  const active = data.members.filter(m => status(m) === 'Active');
  const days = Array.from({
    length: 7
  }, (_, i) => {
    let d = new Date(data.now);
    d.setDate(d.getDate() - 6 + i);
    return d;
  });
  const counts = days.map(d => data.visits.filter(v => date(v.arrival) === date(+d)).length);
  const max = Math.max(1, ...counts);
  const chart = '<section class="chart"><header><h3>Check-ins</h3><small>LAST 7 DAYS</small></header><div class="bars">' + days.map((d, i) => '<div><svg viewBox="0 0 50 148"><text x="25" y="' + (135 - 115 * counts[i] / max) + '" text-anchor="middle">' + counts[i] + '</text><rect x="6" y="' + (145 - 115 * counts[i] / max) + '" width="38" height="' + (1 + 115 * counts[i] / max) + '" rx="5"/></svg>' + d.toLocaleDateString('en-US', {
    weekday: 'short'
  }) + '</div>').join('') + '</div></section>';
  return stats([['Network active', active.length, 'Of ' + data.members.length + ' members'], ['Inside selected club',site().inside, site().capacity+' capacity'], ['Due to renew', active.filter(m => m.expires <= data.now + 604800000).length, 'Within 7 days'], ['Network net sales', money(data.payments.filter(p => !p.refunded && p.paid >= data.now - 2592000000).reduce((s, p) => s + p.cents, 0)), 'Last 30 days · by sale date']]) + '<div class="split">' + chart + panel('Up next', classList(upcoming.slice(0, 3), true), btn('Schedule →', 'nav', 'Classes', 'link')) + '</div>' + panel('Recent visits', visitTable(data.visits.slice(0, 5)), btn('View all →', 'nav', 'Visits', 'link'));
}
function members() {
  return panel('Directory', '<div class="filters"><input id="search" aria-label="Search members" placeholder="Search by name, email or ID"><select id="filter" aria-label="Membership status"><option>All statuses</option>' + ['Active', 'Paused', 'Expired', 'Cancelled', 'Unpaid', 'Due within 7 days'].map(x => '<option>' + x + '</option>').join('') + '</select></div><div id="results">' + directory(data.members) + '</div>');
}
function directory(ms) {
  return table('Member|Plan|Status|Expires|Front desk|', ms.map(m => [who(m.id) + '<small>#' + m.id + ' · ' + esc(m.email) + '</small>', esc(m.plan || '—'), badge(status(m)), date(m.expires), inside(m.id) ? btn('Check out', 'exit', m.id) : status(m) === 'Active' ? btn('Check in', 'enter', m.id) : '—', btn('Manage', 'manage', m.id, 'dark')]));
}
document.addEventListener('input', e => {
  if (!['search', 'filter'].includes(e.target.id)) return;
  const q = $('#search').value.toLowerCase(),
    f = $('#filter').value;
  $('#results').innerHTML = directory(data.members.filter(m => (m.name + ' ' + m.email + ' #' + m.id).toLowerCase().includes(q) && (f === 'All statuses' || status(m) === f || f === 'Due within 7 days' && status(m) === 'Active' && m.expires <= data.now + 604800000)));
});
function visitTable(vs) {
  return table('Member|Club|Arrival|Source|Departure|', vs.map(v => [who(v.uid),siteName(v.club), stamp(v.arrival), esc(v.source), v.departure ? stamp(v.departure) : badge('Inside'), !v.departure && desk() && v.club===site().id ? btn('Check out', 'exit', v.uid) : '']));
}
function visits() {
  return panel('Visit history', visitTable(data.visits), btn('Export CSV', 'csv', 'visits'));
}
function classList(cs, compact = false) {
  return cs.map(c => {
    const n = data.counts.find(b => b.cid === c.id)?.n || 0;
    const mine = member() && data.bookings.find(b => b.cid === c.id && b.status !== 'Cancelled');
    const future = c.start > data.now;
    const manage = desk() || c.trainer === data.me.id;
    return '<article><div class="slot">' + time(c.start) + '<small>' + date(c.start).split(',')[0] + '</small></div><div class="grow"><b>' + esc(c.title) + '</b><small>'+siteName(c.club)+' · ' + who(c.trainer) + ' · ' + c.minutes + ' min</small></div>' + badge(c.cancelled ? 'Cancelled' : n + '/' + c.capacity) + (mine ? badge(mine.status) : '') + (compact || c.cancelled ? '' : member() && future ? btn(mine ? 'Leave' : n < c.capacity ? 'Book' : 'Join waitlist', mine ? 'leave' : 'book', c.id, 'dark') : manage ? btn('Roster', 'roster', c.id) : '') + '</article>';
  }).join('') || empty('No classes here yet.');
}
function classes() {
  const future = c => c.start > data.now && !c.cancelled;
  const upcoming=data.classes.filter(c=>future(c)&&c.club===site().id)
  if(member()){
    const attended=data.classes.filter(c=>data.bookings.some(b=>b.cid===c.id&&b.status==='Attended'))
    const rank=c=>4*Number(data.saved.includes(c.title))+2*Number(data.favorites.includes(c.trainer))+Number(attended.some(x=>x.title===c.title))
    upcoming.sort((a,b)=>rank(b)-rank(a)||a.start-b.start)
  }
  return (member()?favoriteClasses():'')+panel('Upcoming · '+siteName(site().id), classList(upcoming), member() ? '' : btn('+ Schedule', 'schedule')) + panel('Past & cancelled', classList(data.classes.filter(c => !future(c)&&c.club===site().id).reverse()));
}
function training() {
  return panel('Workout plans', data.workouts.map(w => '<article><div class="grow"><b>' + esc(w.title) + '</b><small>' + who(w.trainer) + ' → ' + who(w.uid) + ' · ' + date(w.created) + '</small><p>' + esc(w.instructions) + '</p></div>' + (w.done ? badge('Done') + ' ' + date(w.done) : member() ? btn('Complete', 'complete', w.id) : badge('Assigned')) + '</article>').join('') || empty('No assignments.'), trainer() ? btn('+ Assign', 'workout') : '');
}
function billing() {
  const pause=member()?(data.vacation?panel('Paused until '+stamp(data.vacation.until_at),btn('Resume now','resumeVacation')):status(data.me)==='Active'&&!data.billing?panel('Taking a break?',btn('Vacation pause','vacation')):''):''
  const loyalty=member()?panel('Member rewards · '+data.points+' points','<p>Earn 10 points per paid term and 100 per referred trial member who purchases. Refunds reverse earnings. Redeem 100 points for $5 at the desk on terms over $5. Discounts cannot be combined.</p>'+(data.invite?'<p>Trial referral code <b>'+esc(data.invite.code)+'</b></p>':btn('Get referral code','invite'))+(data.sponsor?'<p>'+esc(data.sponsor.name)+' · '+data.sponsor.discount+'% off at the desk</p>':'')):''
  return loyalty+pause+(member()&&data.checkout&&data.billing?panel('Online billing',btn('Manage subscription','portal')):'')+panel('Plans', data.plans.map((p,i) => '<article><b class="grow">' + esc(p.name) + '</b>' + money(p.cents) + ' / ' + p.days + ' days'+(member()&&data.checkout&&[30,365].includes(p.days)?btn('Subscribe '+(p.days===30?'monthly':'yearly'),'checkout',i):'')+'</article>').join(''), owner() ? btn('Add or edit', 'plan') : '') + panel('Receipts', table('Receipt|Member|Plan|Recorded|Amount|State|', data.payments.map(p => ['#' + p.id, who(p.uid), esc(p.plan), date(p.paid), money(p.cents), badge(p.refunded ? 'Refunded' : 'Paid'), btn('Receipt', 'receipt', p.id) + (owner() && !p.invoice && !p.refunded ? btn('Refund', 'refund', p.id) : '')])), btn('Export CSV', 'csv', 'payments'));
}
function team() {
  return panel('Club team', table('Name|Role|Access', data.team.map(m => [esc(m.name), m.role,m.role==='Staff'?btn(siteName(data.boundaries.find(b=>b.uid===m.id)?.club)||'All clubs','scope',m.id):'Network'])), btn('+ Staff', 'create', 'Staff') + btn('+ Trainer', 'create', 'Trainer')) + panel('Activity log', table('Time|Actor|Action|Reference', data.audit.map(a => [stamp(a.created), who(a.actor), esc(a.action), esc(a.target)])), btn('Export CSV', 'csv', 'audit'));
}
function inbox() {
  return panel('Messages', data.notices.map(n => '<article><div class="grow">' + esc(n.body) + '<small>' + stamp(n.created) + '</small></div>' + (n.seen ? '' : badge('New')) + '</article>').join('') || empty('No messages.'), btn('Mark read', 'read') + (owner() ? btn('Message members', 'announce') : ''));
}
function publicExtras(d){
  const coaches=d.coaches.map(c=>'<section><small>'+esc(c.specialty)+'</small><h3>'+esc(c.name)+'</h3><p>'+esc(c.bio)+'</p>'+btn('Request training','coach',c.id)+'</section>').join('')
  const jobs=d.jobs.map(j=>'<section><small>'+esc(d.clubs.find(c=>c.id===j.club)?.name)+'</small><h3>'+esc(j.title)+'</h3><p>'+esc(j.description)+'</p>'+btn('Express interest','apply',j.id)+'</section>').join('')
  return (coaches?'<h2>Coach profiles</h2><div class="floor">'+coaches+'</div>':'')+
    panel('Careers',jobs?'<div class="floor">'+jobs+'</div>':'<p>No openings right now. You can still contact a local team.</p>')+
    panel('Help center',form('ask',input('Ask about club services · omit personal details','question','text','','maxlength="240"'),'Find an answer')+
      '<div id="answer" aria-live="polite"></div>',btn('Contact a club','contact'))
}
function inquiry(club,topic='Contact',text=''){
  const choices=[...publicCatalog.clubs].sort((a,b)=>Number(b.id===club)-Number(a.id===club))
  show(topic,form('inquire','<input type="hidden" name="topic" value="'+topic+'">'+select('Club','club',choices.map(c=>[c.id,c.name]))+
    input('Email','email','email')+(topic==='Trial reminder'?'<input type="hidden" name="body" value="Requested trial reminder"><label><input name="consent" value="yes" type="checkbox" required> Email me once tomorrow if I have not signed up.</label>':
    input('Message · no sensitive information','body','text',text,'maxlength="500"')),'Send request'))
}
function communityAccount(){
  const p=data.outreach||{}
  const google=googleEnabled?panel('Google sign-in',data.googleLinked?btn('Disconnect & sign out','unlinkGoogle'):form('googleStart','<input type="hidden" name="link" value="yes">'+input('Club password','current','password')+(data.twoFactor?input('One-time code','otp'):''),'Link matching Google account')):''
  const factor=google+panel('Authenticator app',data.twoFactor?
    form('disableFactor',input('Current password','current','password')+input('One-time code','otp'),'Disable & sign out'):
    form('setupFactor',input('Confirm password','current','password'),'Set up two-step login'))
  if(role()==='Trainer')return factor+panel('Public coach profile',form('biography',input('Specialty','specialty','text',data.bio?.specialty)+input('About you','bio','text',data.bio?.bio),'Publish profile'))
  if(!member())return factor
  const channels=data.relay?['off','email','sms']:['off']
  return factor+panel('Rewards & reminders','<p>Earn 25 points once a year on your birthday (UTC). Clear the field to remove it. Current delivery: '+esc(p.channel||'off')+'.</p>'+
    form('preferences',input('Birthday · MM-DD (optional)','birthday','text',p.birthday,'optional')+
      select('Delivery','channel',channels.sort((a,b)=>Number(b===p.channel)-Number(a===p.channel)).map(c=>[c,c]))+
      (data.relay?'<label><input type="checkbox" name="consent" value="yes"> I agree to renewal reminders, birthday and return offers by the selected channel. Choose off to stop.</label>':'<p>External messages are disabled.</p>'),'Save preferences'))
}
function communityDesk(d){
  if(!desk())return ''
  const inbox=panel('Club inquiries',d.leads.map(l=>'<article><div class="grow"><small>'+esc(l.topic)+' · '+stamp(l.created)+'</small><b>'+esc(l.email)+'</b><p>'+esc(l.body)+'</p></div>'+btn('Close request','closeLead',l.id)+'</article>').join('')||empty('No open inquiries.'))
  if(!owner())return inbox
  return inbox+panel('Careers at '+siteName(site().id),d.jobs.map(j=>'<article><b>'+esc(j.title)+'</b>'+btn('Unpublish','removeJob',j.id)+'</article>').join('')+
    form('job',input('Job title','title')+input('Description','description'),'Publish opening'))+
    panel('Exercise demonstrations',d.videos.map(v=>'<p>'+esc(v.title)+' · '+esc(v.url)+'</p>').join('')+
    form('video',select('Exercise','title',['Chair stand','Wall push-up','Supported calf raise','Glute bridge','Supported side raise','Bird dog','Mini squat','Supported hip extension'].map(t=>[t,t]))+input('Approved HTTPS video URL · clear to remove','url','url','','optional'),'Update video'))
}
function demonstration(title){
  const nhs='https://www.nhs.uk/live-well/exercise/strength-and-flex-exercise-plan-how-to-videos/'
  const resources={
    'Chair stand':[nhs,'NHS · Sit to stand'],
    'Wall push-up':[nhs,'NHS · Standing press-up'],
    'Supported calf raise':[nhs,'NHS · Sit to stand with calf raise (variation)'],
    'Glute bridge':['https://www.ouh.nhs.uk/oxparc/information/videos/bridging/','Oxford University Hospitals · Bridging'],
    'Supported side raise':['https://www.southtees.nhs.uk/resources/hip-abduction-in-standing/','South Tees · Standing hip abduction'],
    'Bird dog':['https://www.hingehealth.com/resources/articles/bird-dog/','Hinge Health · Bird dog'],
    'Mini squat':[nhs,'NHS · Squat (variation)'],
    'Supported hip extension':['https://www.southtees.nhs.uk/resources/hip-extension-in-standing/','South Tees · Standing hip extension']
  }
  const clip=data.videos.find(x=>x.title===title)
  if(!clip&&resources[title]){
    const [url,label]=resources[title]
    return '<p><a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">Demonstration · '+esc(label)+' ↗</a></p>'
  }
  return clip?'<p><a target="_blank" rel="noopener noreferrer" href="'+esc(clip.url)+'">Watch demonstration ↗</a></p>':''
}

function account() {
  return panel(esc(data.me.email), form('profile', input('Name', 'name', 'text', data.me.name) + input('Phone', 'phone', 'tel', data.me.phone, 'optional')) + form('password', input('Current password', 'current', 'password') + input('New password', 'password', 'password', '', 'minlength="10"'), 'Change password & sign out') + btn('Sign out', 'logout'))+communityAccount();
}
function input(label, name, type = 'text', value = '', attr = '') {
  return '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' + (attr === 'optional' ? '' : 'required ' + attr) + '></label>';
}
function select(label, name, options) {
  return '<label>' + label + '<select name="' + name + '" required>' + options.map(([id, s]) => '<option value="' + esc(id) + '">' + esc(s) + '</option>').join('') + '</select></label>';
}
function form(action, fields, label = 'Save') {
  return '<form data-action="' + action + '">' + fields + '<button class="dark">' + label + '</button><output></output></form>';
}
function show(title, body) {
  stop();
  modal.innerHTML = '<header><h3>' + title + '</h3>' + btn('Close', 'close') + '</header>' + body + '<p id="err" role="alert"></p>';
  if (!modal.open) modal.showModal();
}
function stop() {
  clearInterval(timer);
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
}
modal.onclose = stop;
function fail(e) {
  if (modal.open) $('#err').textContent = e.message;else toast(e.message);
}
async function change(action, body = {}) {
  if (busy) return;
  busy = true;
  app.setAttribute?.('aria-busy','true')
  try {
    const r = await api(action, body);
    modal.close();
    if(action==='googleStart'){location.assign(r.url);return}
    if(action==='setupFactor')return show('Add this key to your authenticator','<p>Use a time-based, six-digit account with a 30-second period. Save this key securely before continuing.</p><code>'+esc(r.secret)+'</code>'+form('confirmFactor',input('One-time code','otp'),'Enable & sign out'))
    if(action==='ask'){
      $('#answer').innerHTML='<p>'+esc(r.answer)+'</p><small>'+(r.generated?'AI summary · ':'')+esc(r.sources.join(' · '))+'</small>'
      return
    }
    if(action==='recover')return show('Reset password','<p>'+esc(r.message)+'</p>'+form('reset',input('Recovery code','proof')+input('New password','password','password')+input('Authenticator code if enabled','otp','text','','optional'),'Reset password'))
    if(action==='inquire'){toast(r.message);return}
    if(['register','reset'].includes(action)){login();toast(r.message);return}
    if (['logout','unlinkGoogle','password','confirmFactor','disableFactor'].includes(action)) {
      login();
      return;
    }
    await refresh();
    if (action === 'create' && body.role === 'Member') manage(r.id);
    toast(r.message || {
      login: 'Welcome back',
      enter: 'Checked in',
      exit: 'Checked out',
      book: 'Booked'
    }[action] || 'Saved');
  } finally {
    busy = false;
    app.removeAttribute?.('aria-busy')
  }
}
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target,
    b = Object.fromEntries(new FormData(f));
  for (const k of ['goal','effort','id','club','uid', 'trainer', 'minutes', 'capacity', 'days', 'cid']) if (k in b) b[k] = Number(b[k]);
  const action=f.dataset.action
  if(action==='meal'||action==='water')b.localday=journalDay||todayKey()
  for(const key of ['activity','grams','food','kcal','protein','carbs','fat','ml','steps','active'])if(key in b)b[key]=b[key]===''?null:Number(b[key])
  if(action==='healthSync'){b.source='Manual';b.consent=true}
  if(action==='log'){
    b.kg=b.weight?Number(b.weight)*(b.unit==='lb'?0.45359237:1):null
    delete b.weight;delete b.unit
  }
  if(action==='measure'){b.grams=Math.round(Number(b.mass)*1000);b.waist=Math.round(Number(b.waist)*10)}
  for(const k of ['qty','discount','stars','slot','seats'])if(k in b)b[k]=Number(b[k])
  if (b.start) b.start = new Date(b.start).getTime();
  if (b.price) b.cents = Math.round(Number(b.price) * 100);
  change(f.dataset.action, b).catch(fail);
});
function manage(id) {
  const m = data.members.find(x => x.id === id),
    s = status(m);
  show(who(id), (s==='Unpaid'&&!data.trials.some(t=>t.uid===id)?btn('Start free trial','trial',id):'')+'<p>' + esc(m.email) + ' · ' + esc(m.phone) + '</p>' + badge(s) + ' ' + esc(m.plan) + ' · ' + date(m.expires) + '<p>Visits: ' + data.visits.filter(v => v.uid === id).length + '</p>' + (['Paused', 'Active'].includes(s) ? btn(s === 'Paused' ? 'Resume' : 'Pause', s === 'Paused' ? 'Active' : 'Paused', id) + btn('Cancel membership', 'Cancelled', id) : '') + (s !== 'Paused' ? form('sell', input('', 'uid', 'hidden', id) + select('Record an offline payment', 'plan', data.plans.filter(p=>p.cents>0).map(p => [p.name, p.name + ' · ' + money(p.cents) + ' / ' + p.days + ' days'])) + input('Promo code (optional)','code','text','','optional')+'<label><input type="checkbox" name="redeem"> Redeem 100 points for $5 with member consent</label><p>Group pricing applies automatically. Discounts cannot be combined.</p>' + '<p>No card will be charged. Renewals extend active terms. A new plan name takes effect immediately.</p>', 'Record payment & activate') : '<p>Resume to renew. Pausing does not extend expiry.</p>'));
}
function roster(id) {
  const c = data.classes.find(c => c.id === id),
    future = c.start > data.now;
  show(esc(c.title), '<p>' + stamp(c.start) + '</p>' + data.bookings.filter(b => b.cid === id && b.status !== 'Cancelled').map(b => '<article><b class="grow">' + who(b.uid) + '</b>' + badge(b.status) + (!future && b.status === 'Booked' ? btn('Present', 'Attended', b.uid) + btn('Absent', 'Missed', b.uid) : future && desk() ? btn('Remove', 'remove', b.uid) : '') + '</article>').join('') + (future && desk() ? form('book', input('', 'cid', 'hidden', id) + pickMember(), 'Book or waitlist') : '') + (future ? btn('Cancel class', 'cancelClass', id) : ''));
  modal.dataset.cid = id;
}
const pickMember = () => select('Member', 'uid', data.members.map(m => [m.id, m.name + ' #' + m.id]));
async function scan() {
  show('Check in by pass', '<video hidden muted playsinline></video><p id="camera">Enter the code below or allow camera access.</p>' + form('enter', input('Pass code', 'code'), 'Check in'));
  const video = $('video');
  try {
    if (!window.BarcodeDetector) throw Error();
    const detector = new BarcodeDetector({
      formats: ['qr_code']
    });
    const live = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'environment'
      }
    });
    if (!modal.open || video !== $('video')) {
      live.getTracks().forEach(t => t.stop());
      return;
    }
    stream = live;
    video.srcObject = live;
    await video.play();
    video.hidden = false;
    timer = setInterval(async () => {
      try {
        const [read] = await detector.detect(video);
        if (read && modal.open && video === $('video')) {
          stop();
          await change('enter', {
            code: read.rawValue
          });
        }
      } catch (e) {
        stop();
        fail(e);
      }
    }, 350);
  } catch {
    if ($('#camera')) $('#camera').textContent = 'Camera scanning unavailable. Paste the member’s pass code.';
  }
}
async function pass() {
  const r = await api('pass', {}),
    n = r.modules.length + 8;
  const path = r.modules.map((row, y) => row.map((on, x) => on ? 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z' : '').join('')).join('');
  show('Member pass', '<svg class="qr" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges"><path d="' + path + '"/></svg><code>' + r.code + '</code><p id="ttl">Single use · 120 seconds</p>' + btn('New pass', 'pass')+(data.wallet.google?btn('Save to Google Wallet','wallet','google'):'')+(data.wallet.apple?btn('Add to Apple Wallet','wallet','apple'):''));
  timer = setInterval(() => {
    const left = Math.ceil((r.expires - Date.now()) / 1000);
    $('#ttl').textContent = left > 0 ? 'Single use · ' + left + ' seconds' : 'Expired · request a new pass';
    if (left <= 0) {
      $('.qr').remove();
      $('code').remove();
      stop();
    }
  }, 1000);
}
function csv(k) {
  const rows = k==='meals'?data.meals.map(({protein,carbs,fat,...rest})=>({...rest,protein_g:protein/10,carbs_g:carbs/10,fat_g:fat/10,unit:rest.meal==='Water'?'ml':'g'})):data[k];
  if (!rows.length) return toast('Nothing to export.');
  const keys = Object.keys(rows[0]);
  const quote = x => '"' + String(x ?? '').replace(/^[\s]*[=+@-]/, s => "'" + s).replaceAll('"', '""') + '"';
  const text = [keys, ...rows.map(r => keys.map(key => r[key] && ['paid', 'prior', 'refunded', 'arrival', 'departure', 'created'].includes(key) ? new Date(r[key]).toISOString() : r[key]))].map(row => row.map(quote).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {
    type: 'text/csv'
  }));
  a.download = k + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function click(a, key) {
  const id = Number(key);
  switch (a) {
    case 'invite':return change(a)
    case 'sponsor':return show('Group pricing',form(a,input('Group name','name')+select('Type','kind',[['Family','Family'],['Corporate','Corporate']])+input('Seat limit','seats','number',4)+input('Discount (%)','discount','number',10)))
    case 'linkGroup':return show('Update group',form(a,pickMember()+select('Group','sponsor',[['','Remove from group'],...data.sponsors.map(s=>[s.name,s.name])]).replace(' required','')))
    case 'mapDetails':{
      const e=data.equipment.find(m=>m.id===id)
      return show(esc(e.label),'<p>'+esc(e.zone)+' · '+esc(e.state)+'</p>'+(member()&&e.state==='Available'?btn('Start using','use',id):e.state==='Yours'?btn('Release','returnMachine',id):''))
    }
    case 'pin':return show('Map position',form(a,select('Machine','id',data.equipment.filter(e=>e.club===site().id).map(e=>[e.id,e.label]))+select('Slot','slot',[[0,'Remove from map'],...Array.from({length:36},(_,i)=>[i+1,'ABCDEF'[Math.floor(i/6)]+(i%6+1)])])))
    case 'saveClass':return change(a,{id})
    case 'vacation':return show('Vacation pause',form(a,'<p>This releases all future bookings, guest invites and entry passes. Expiry stays the same. Access resumes on the next hourly check after your pause.</p>'+input('Days','days','number',1,'min="1" max="30"'),'Pause now'))
    case 'resumeVacation':return change('vacation',{resume:true})
    case 'filterBranch':branchFilter=id;render();return
    case 'excel':return workbook()
    case 'discover':return discover()
    case 'googleLogin':return change('googleStart')
    case 'forgot':return show('Account recovery',form('recover',input('Account email','email','email'),'Request a code'))
    case 'contact':return inquiry(id)
    case 'reminder':return inquiry(id,'Trial reminder')
    case 'coach':return inquiry(0,'Contact','Training request for '+publicCatalog.coaches.find(c=>c.id===id).name+' — ')
    case 'apply':{
      const job=publicCatalog.jobs.find(j=>j.id===key)
      return inquiry(job.club,'Careers',job.title+' — ')
    }
    case 'closeLead':case 'removeJob':return change(a,{ref:key})
    case 'clubMap':{
      const club=publicCatalog.clubs.find(c=>c.id===id)
      return show(esc(club.name),'<iframe width="100%" height="320" title="Club location on Google Maps" referrerpolicy="no-referrer" src="https://www.google.com/maps?output=embed&amp;q='+encodeURIComponent(club.address)+'"></iframe>')
    }
    case 'signin':return login()
    case 'enrol':return enroll(id)
    case 'scope':return show('Staff access',form(a,input('','uid','hidden',id)+select('Access (signs employee out)','club',[[0,'All clubs · full desk'],...data.clubs.map(c=>[c.id,c.name+' · operations only'])])))
    case 'ticket':return show('New ticket',form(a,select('Type','kind',(member()?['Support']:['Support','Incident']).map(n=>[n,n]))+input('Details · omit sensitive information','body')))
    case 'resolve':return show('Resolve ticket',form(a,input('','id','hidden',id)+input('Reply to reporter','reply')))
    case 'shift':return show('Schedule · '+siteName(site().id),form(a,select('Employee','uid',data.team.map(t=>[t.id,t.name]))+input('Start','start','datetime-local')+input('Minutes','minutes','number',240)+input('Flat commission ($)','price','number',0,'min="0" step=".01"')))
    case 'promo':return show('New discount',form(a,input('Code','code')+input('Discount (%)','discount','number',10)+input('Valid days','days','number',30)))
    case 'stock':return show('Adjust inventory',form(a,input('Product name','item')+input('Change (+ received, − issued)','qty','number')))
    case 'measure':return show('Private reading',form(a,input('Weight (kg)','mass','number','','step="0.01"')+input('Waist (cm)','waist','number','','step="0.1"')))
    case 'publishReview':return change(a,{id})
    case 'unshift':case 'eraseMeasure':if(confirm('Remove this record?'))return change(a,{id});return
    case 'choose': return change('choose',{club:id});
    case 'club': {
      const c=data.clubs.find(x=>x.id===id)||{};
      return show('Club details',form('club',(id?input('','id','hidden',id):'')+input('Name','name','text',c.name)+input('Address','address','text',c.address)+input('Hours','hours','text',c.hours)+input('Amenities','amenities','text',c.amenities)+input('Occupancy limit','capacity','number',c.capacity||80)));
    }
    case 'goal':return show('Weekly target',form('goal',input('Sessions in seven days','goal','number',data.preference.goal,'min="1" max="14"')));
    case 'print':return window.print()
    case 'range':period=id;render();return
    case 'machine':return show('Equipment · '+siteName(site().id),form(a,input('Equipment name','label')+input('Zone','zone')))
    case 'report':return show('Take out of service',form(a,input('','id','hidden',id)+input('Describe the equipment issue','issue'),'Open ticket'))
    case 'repair':if(confirm('Confirm the equipment was inspected and is ready for use.'))return change(a,{id});return
    case 'expense':return show('Expense · '+siteName(site().id),form(a,input('Description','description')+input('Cost in USD','price','number','','min="0.01" step="0.01"')))
    case 'trial':if(confirm('Start a seven-day trial without a charge?'))return change(a,{uid:id});return
    case 'log':return logDialog()
    case 'food':return foodDialog()
    case 'custom':return portion()
    case 'portion':return portion(matched[id])
    case 'water':return show('Log water',form('water',input('Milliliters','ml','number',250,'min="1" max="5000"')))
    case 'begin':return begin(...data.routines[id])
    case 'practice':return begin(data.exercises[id][0],[id])
    case 'pauseMove':
      routine.elapsed=durationMs();routine.since=Date.now();routine.paused=!routine.paused;return drawMove()
    case 'prevMove':routine.index--;return drawMove()
    case 'nextMove':
      if(++routine.index===routine.sequence.length)return logDialog(routine.name,Math.max(1,Math.round(durationMs()/60000)))
      return drawMove()
    case 'shareWorkout':return show('Share workout completion?', '<p>Your display name and the share time will be visible to members viewing this club. Your workout title, measurements and other workout details stay private.</p>'+btn('Share completion','confirmShareWorkout',id))
    case 'confirmShareWorkout':return change('shareWorkout',{id,consent:true})
    case 'unshareWorkout':return change(a,{id})
    case 'removeLog':case 'removeEntry':
      if(confirm('Remove this entry from your journal?'))return change(a,{id})
      return
    case 'manualHealth':return show('Record daily totals',form('healthSync',input('Date','localday','date',todayKey(),'max="'+todayKey()+'"')+input('Steps · optional','steps','number','','optional')+input('Active kcal · optional','active','number','','optional')+'<p>This replaces the whole day, including fields left blank.</p>','Save totals'))
    case 'eraseHealth':
      if(confirm('Remove all manual and imported daily totals from Peak? Watch and phone data will stay intact.'))return change(a)
      return
    case 'guest':return show('Bring a guest',form('guest',input('Guest name','name')+'<p>Valid at '+siteName(site().id)+' for up to 24 hours. Check in before your guest. Two passes per rolling 30 days.</p>','Issue pass'));
    case 'checkout':case 'portal':{
      const result=await api(a,{plan:data.plans[id]?.name});
      window.location.assign(result.url);return;
    }
    case 'close':
      return modal.close();
    case 'nav':
      page = key;
      await refresh();
      window.scrollTo(0, 0);
      return;
    case 'demo':
      return change('login', {
        email: key.toLowerCase() + '@peak.test',
        password: 'PeakDemo24!'
      });
    case 'manage':
      return manage(id);
    case 'roster':
      return roster(id);
    case 'scan':
      return scan();
    case 'wallet':{
      const result=await api('wallet',{provider:key})
      if(result.url)return location.assign(result.url)
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(result.pkpass),c=>c.charCodeAt(0))],{type:'application/vnd.apple.pkpass'}))
      a.download='Peak.pkpass';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
      return
    }
    case 'pass':
      return pass();
    case 'csv':
      return csv(key);
    case 'create':
      return show('New ' + key.toLowerCase(), form('create', input('', 'role', 'hidden', key) + input('Full name', 'name') + input('Email', 'email', 'email') + input('Initial password · 10+ characters', 'password', 'password', '', 'minlength="10"'), 'Create account'));
    case 'schedule':
      return show('Schedule a class', form(a, input('Class name', 'title') + (trainer() ? '' : select('Trainer', 'trainer', data.team.filter(t => t.role === 'Trainer').map(t => [t.id, t.name]))) + input('Starts at', 'start', 'datetime-local') + input('Duration in minutes', 'minutes', 'number', 45, 'min="10" max="240"') + input('Capacity · use 1 for private training', 'capacity', 'number', 12, 'min="1" max="200"')));
    case 'workout':
      return show('Assign workout', form(a, pickMember() + input('Title', 'title') + '<label>Instructions<textarea maxlength="1000" name="instructions" required></textarea></label>'));
    case 'plan':
      return show('Plan settings', form(a, input('Plan name · use an existing name to update', 'name') + input('Price in USD', 'price', 'number', '', 'min="0.01" step="0.01"') + input('Term in days', 'days', 'number', 30, 'min="1" max="730"')));
    case 'announce':
      return show('Message all members', form(a, '<textarea aria-label="Message" name="body" maxlength="500" required></textarea>', 'Post to member inboxes'));
    case 'receipt':
      {
        const p = data.payments.find(p => p.id === id);
        return show('Receipt #' + id, '<h2>' + money(p.cents) + '</h2><p>' + who(p.uid) + ' · ' + esc(p.plan) + '</p><p>' + stamp(p.paid) + '</p><p>' + (p.refunded ? 'Refunded ' + stamp(p.refunded) : 'Recorded as paid') + '</p>'+(p.invoice?'Stripe · '+esc(p.invoice):'Offline ledger'));
      }
    case 'Paused':
    case 'Active':
    case 'Cancelled':
      if (a === 'Active' || confirm('Change status to ' + a + '? Future bookings will be released.')) return change('status', {
        uid: id,
        state: a
      });
      return;
    case 'Attended':
    case 'Missed':
      return change('attendance', {
        uid: id,
        cid: Number(modal.dataset.cid),
        status: a
      });
    case 'remove':
      return change('leave', {
        uid: id,
        cid: Number(modal.dataset.cid)
      });
    case 'refund':
      if (!confirm('Reverse this sale and restore the previous term? Any uncovered future bookings will be released.')) return;
      break;
    case 'cancelClass':
      if (!confirm('Cancel class and notify participants?')) return;
      break;
  }
  return change(a, {
    id,
    uid: id,
    cid: id
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b) click(b.dataset.a, b.dataset.id).catch(fail);
});
setInterval(() => {
  if (data && !modal.open && !busy && !document.hidden && ['Overview', 'Visits', 'Classes','Clubs','Equipment'].includes(page)) refresh().catch(fail);
}, 15000);
let publicCatalog
async function discover(){
  publicCatalog=await api('catalog')
  if(data)return
  const d=publicCatalog
  const places=d.clubs.map(c=>'<section class="place"><h3>'+esc(c.name)+'</h3><p>'+esc(c.address)+'<br>'+esc(c.hours)+'</p><p>'+esc(c.amenities)+'</p><a rel="noreferrer" target="_blank" href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(c.address)+'">Directions ↗</a> '+btn('Google Map','clubMap',c.id)+btn('Contact','contact',c.id)+btn('Try this club','enrol',c.id,'dark')+'</section>').join('')
  const plans=d.plans.map(p=>'<section><small>'+esc(p.name)+'</small><h2>'+money(p.cents)+'</h2><p>Per '+p.days+' days · '+money(p.cents/p.days)+' per day</p>'+btn('Start free trial','enrol')+'</section>').join('')
  const classes=d.classes.map(c=>[esc(c.title),esc(c.name),esc(d.clubs.find(x=>x.id===c.club)?.name),stamp(c.start),c.minutes+' min',c.seats+' open',btn('Join club','enrol',c.club)])
  const reviews=d.reviews.map(r=>'<section><b>'+'★'.repeat(r.stars)+'</b><p>'+esc(r.body)+'</p><small>Verified visit · '+esc(d.clubs.find(x=>x.id===r.club)?.name)+'</small></section>').join('')
  app.innerHTML='<main class="discover"><div class="summit"><header>'+brand+btn('Member sign in','signin')+'</header><small>ATHLETIC CLUB &nbsp; / &nbsp; '+d.clubs.length+' LOCATIONS</small><h1>Find your<br>rhythm.</h1><p>One membership. Every location. Your first seven days are on us.</p>'+btn('Start free trial →','enrol','','lime')+' <a href="#schedule">View schedule ↓</a></div>'+
    (demo?'<p>Demo only · Use fictional details. Locations and schedules are simulated.</p>':'')+
    '<header><h2>Find a club</h2><input id="findClub" type="search" aria-label="Search locations and amenities" placeholder="Search clubs or amenities"></header><div class="floor">'+places+'</div><h2>Compare memberships</h2><div class="floor">'+plans+'</div><h2 id="schedule">Meet your coaches</h2>'+panel('Upcoming classes',table('Session|Coach|Club|Start|Duration|Seats|',classes),btn('Refresh','discover'))+
    (reviews?'<h2>From our members</h2><div class="floor">'+reviews+'</div>':'')+
    publicExtras(d)+panel('Questions before you join?','<details><summary>When will I be charged?</summary><p>The free trial ends automatically. Choose a paid membership separately.</p></details><details><summary>How do I reserve a spot?</summary><p>Sign in and select Classes. Full sessions offer a waitlist. For help, open Support after signing in.</p></details>')+'</main>'
  $('#findClub').oninput=e=>document.querySelectorAll('.place').forEach(el=>el.hidden=!el.textContent.toLowerCase().includes(e.target.value.toLowerCase()))
}
function enroll(id){
  if(!publicCatalog.registration)return show('Trial registration','<p>Visit a club during opening hours to activate your trial with the front desk.</p>')
  const d=publicCatalog
  show('Seven days free',(d.relay?btn('Remind me tomorrow','reminder',id):'')+form('register',select('Club','club',[...d.clubs].sort((x,y)=>Number(y.id===id)-Number(x.id===id)).map(c=>[c.id,c.name]))+input('Name','name')+input('Email','email','email')+input('Referral code (optional)','invite','text','','optional')+input('Create password','password','password','','minlength="10" maxlength="128"')+'<p>'+esc(d.terms)+'</p><label><input type="checkbox" name="accept" value="trial-v1" required> I accept these trial terms</label>','Activate trial'))
}
function operations(){
  const d=data
  const cases=panel('Requests · '+siteName(site().id),d.cases.map(c=>'<article><div class="grow"><small>'+esc(c.kind)+' #'+c.id+' · '+stamp(c.created)+'</small><p>'+esc(c.body)+'</p>'+(c.reply?'<b>Resolved</b><p>'+esc(c.reply)+'</p>':badge('Open'))+'</div>'+(!c.reply&&desk()?btn('Respond','resolve',c.id):'')+'</article>').join('')||empty('No requests yet.'),btn('New ticket','ticket','','dark'))
  if(member())return cases+panel('Share a review','<p>One anonymous public review per account. Requires a visit to this location and owner approval. Omit personal details.</p>'+form('review',select('Stars','stars',[5,4,3,2,1].map(n=>[n,n]))+input('Review','body','text','','maxlength="240"'),'Submit for review'))+(d.agreement?panel('Your trial agreement','<p>'+esc(d.terms)+'</p>'+date(d.agreement.accepted)+' · '+esc(d.agreement.version)):'')
  const shifts=panel('Scheduled shifts',table('Team member|Location|Start|End|Commission|',d.shifts.map(s=>[who(s.employee),siteName(s.club),stamp(s.begins),stamp(s.ends),money(s.commission),owner()&&s.begins>d.now?btn('Cancel','unshift',s.id):''])),owner()?btn('Schedule shift','shift'):'')
  const stock=desk()?panel('Inventory · '+siteName(site().id),table('Product|On hand',d.stock.map(s=>[esc(s.item),s.qty]))+'<details><summary>Latest movements</summary>'+table('Time|Item|Change|By',d.moves.map(m=>[stamp(m.created),esc(m.item),m.qty,'#'+m.actor]))+'</details>',btn('Adjust stock','stock')):''
  const groups=owner()?panel('Family & corporate pricing',table('Group|Type|Seats|Discount|Net sales',d.sponsors.map(g=>[esc(g.name),g.kind,d.links.filter(l=>l.sponsor===g.name).length+' / '+g.limit_count,g.discount+'%',money(amount(d.payments.filter(p=>!p.refunded&&d.sponsored.some(s=>s.receipt===p.id&&s.sponsor===g.name)),'cents'))]))+table('Member|Group',d.links.map(l=>[who(l.uid),esc(l.sponsor)])),btn('New group','sponsor')+btn('Assign member','linkGroup')):''
  return groups+shifts+stock+cases+communityDesk(d)+(owner()?panel('Review moderation',table('Club|Stars|Feedback|',d.reviews.map(r=>[siteName(r.club),r.stars,esc(r.body),btn(r.approved?'Hide':'Publish','publishReview',r.uid)])))+panel('Offline discount codes',table('Code|Discount|Expires',d.promos.map(p=>[esc(p.code),p.discount+'%',stamp(p.ends)])),btn('New promotion','promo')):'')
}
function measurements(){
  const rows=data.measures
  const chart=(key,unit,scale)=>{
    const points=rows.slice(0,20).reverse().map(r=>r[key]/scale)
    const low=Math.min(...points),range=Math.max(...points)-low||1
    return '<p>'+unit+' · last '+points.length+' readings</p><svg viewBox="0 0 400 76" role="img" aria-label="'+unit+' trend, '+points.join(', ')+'"><polyline fill="none" stroke="#327552" stroke-width="3" points="'+points.map((p,i)=>(5+i*390/(points.length-1))+','+(69-(p-low)/range*60)).join(' ')+'"/></svg>'
  }
  return panel('Private measurements',(rows.length>1?'<div class="floor"><div>'+chart('grams','Weight (kg)',1000)+'</div><div>'+chart('waist','Waist (cm)',10)+'</div></div>':'')+table('Recorded|Weight|Waist|',rows.map(r=>[stamp(r.created),r.grams/1000+' kg',r.waist/10+' cm',btn('Delete','eraseMeasure',r.id)])),btn('Add reading','measure'))
}

let branchFilter=0,reportRows=[]
const pct=(a,b)=>b?Math.round(100*a/b)+'%':'—'
function executive(){
  const d=data,day=86400000,end=d.now,start=end-period*day
  const local=x=>!branchFilter||x.club===branchFilter
  const paid=d.payments.filter(x=>!x.refunded).sort((a,b)=>a.paid-b.paid||a.id-b.id)
  const first=new Map(),latest=new Map()
  for(const x of paid){if(!first.has(x.uid))first.set(x.uid,x);latest.set(x.uid,x)}
  const current=paid.filter(x=>local(x)&&x.paid>=start)
  const active=d.members.filter(m=>status(m)==='Active'&&latest.has(m.id)&&local(latest.get(m.id)))
  const subs=active.filter(m=>d.customers.some(c=>c.uid===m.id&&c.status==='active'))
  const mrr=subs.reduce((sum,m)=>{
    const p=d.plans.find(p=>p.name===m.plan)
    return sum+(p?p.cents*(p.days===365?1/12:p.days===30?1:365/(12*p.days)):0)
  },0)
  const outstanding=d.outstanding.filter(local)
  const balance=money(amount(outstanding.filter(x=>x.cents!==null),'cents'))
  const receipts=paid.filter(local)
  const payerCount=new Set(receipts.map(x=>x.uid)).size
  const lifetime=payerCount?money(amount(receipts,'cents')/payerCount):'—'
  function summary(from,to){
    const rows=paid.filter(x=>local(x)&&x.paid>=from&&x.paid<to)
    const costs=d.expenses.filter(x=>local(x)&&x.created>=from&&x.created<to)
    const visits=d.visits.filter(x=>local(x)&&x.arrival>=from&&x.arrival<to)
    const sessions=d.classes.filter(x=>local(x)&&!x.cancelled&&x.start>=from&&x.start<to)
    const seats=d.bookings.filter(b=>sessions.some(c=>b.cid===c.id)&&['Attended','Missed','Booked'].includes(b.status))
    const missed=seats.filter(x=>x.status==='Missed').length
    const people=new Set(rows.map(x=>x.uid)).size,gross=amount(rows,'cents'),cost=amount(costs,'cents')
    const acquired=rows.filter(r=>r===first.get(r.uid)).length
    const mins=visits.filter(x=>x.departure).map(v=>(v.departure-v.arrival)/60000)
    const shifts=d.shifts.filter(s=>local(s)&&s.begins>=from&&s.begins<to&&d.team.some(t=>t.role==='Trainer'&&t.id===s.employee))
    const scheduled=shifts.reduce((n,s)=>n+s.ends-s.begins,0)
    const taught=shifts.reduce((n,s)=>n+sessions.filter(c=>c.club===s.club&&c.trainer===s.employee).reduce((a,c)=>a+Math.max(0,Math.min(c.start+c.minutes*60000,s.ends)-Math.max(c.start,s.begins)),0),0)
    const usage=d.usage.filter(local).reduce((a,x)=>a+Math.max(0,Math.min(to,x.ends||end)-Math.max(from,x.begins)),0)
    // Paid coverage at the boundaries. Use the latest valid receipt per member.
    const terms=paid.filter(x=>x.paid<to).map(x=>({...x,until:x.valid_until||
      Math.max(x.paid,x.prior||0)+(d.plans.find(p=>p.name===x.plan)?.days||0)*day}))
    const covered=t=>{
      const map=new Map()
      for(const x of terms)if(x.paid<t&&x.until>=t)map.set(x.uid,x)
      return [...map.values()].filter(local)
    }
    const opening=covered(from),closing=covered(to),currentIds=new Set(closing.map(x=>x.uid))
    const retained=opening.filter(x=>currentIds.has(x.uid)).length
    const due=opening.filter(x=>x.until<to)
    const renewed=due.filter(x=>terms.some(y=>y.uid===x.uid&&y.paid>=from&&y.until>x.until&&y.paid<=x.until)).length
    return [
      ['Paid members at start',opening.length],['Paid members at end',closing.length],
      ['Paid membership growth',pct(closing.length-opening.length,opening.length)],
      ['Paid retention',pct(retained,opening.length)],['Paid churn',pct(opening.length-retained,opening.length)],
      ['On-time renewal',pct(renewed,due.length)],
      ['Net receipts',money(gross)],['Recorded costs',money(cost)],['Cash margin',pct(gross-cost,gross)],
      ['Revenue per covered member',opening.length+closing.length?money(2*gross/(opening.length+closing.length)):'—'],
      ['Revenue per payer',people?money(gross/people):'—'],['First-time payers',acquired],
      ['Acquisition cost per new payer',acquired?money(amount(costs.filter(x=>/^marketing:/i.test(x.description)),'cents')/acquired):'—'],
      ['Repeat sale share',pct(rows.length-acquired,rows.length)],['Visits',visits.length],
      ['Average visit (min)',mins.length?Math.round(mins.reduce((a,b)=>a+b)/mins.length):'—'],
      ['Class seats reserved',pct(seats.length,amount(sessions,'capacity'))],
      ['No-shows among marked seats',pct(missed,missed+seats.filter(x=>x.status==='Attended').length)],
      ['Trainer shift time in classes',pct(taught,scheduled)],['Machine time claimed',pct(usage,(to-from)*d.equipment.filter(local).length)]
    ]
  }
  const recent=summary(start,end+1),previous=summary(start-period*day,start)
  const rows=recent.map(([name,val],i)=>[name,val,previous[i][1]])
  const cohorts=new Map()
  for(const x of first.values())if(local(x)){
    const key=new Date(x.paid).toISOString().slice(0,7)
    if(!cohorts.has(key))cohorts.set(key,[])
    cohorts.get(key).push(x)
  }
  const heat=[...cohorts.entries()].reverse().slice(0,12).map(([month,group])=>[month,group.length,...[1,2,3,4,5,6].map(k=>{
    const eligible=group.filter(x=>end>=x.paid+(k+1)*30*day)
    const n=eligible.filter(x=>d.visits.some(v=>v.uid===x.uid&&v.arrival>=x.paid+k*30*day&&v.arrival<x.paid+(k+1)*30*day)).length
    return eligible.length?'<span class="heat h'+Math.floor(n/eligible.length*4)+'">'+pct(n,eligible.length)+'</span>':'—'
  })])
  const details=current.map(x=>[x.id,date(x.paid),siteName(x.club),who(x.uid),esc(x.plan),money(x.cents)])
  reportRows=[['Location',branchFilter?d.clubs.find(c=>c.id===branchFilter).name:'All'],['Through',new Date(end).toISOString()],['MRR',money(mrr)],['ARR',money(12*mrr)],['Metric',period+' days','Prior '+period+' days'],...rows,['Receipt','Date','Club','Member','Plan','Amount'],...current.map(x=>[x.id,date(x.paid),d.clubs.find(c=>c.id===x.club)?.name,d.members.find(m=>m.id===x.uid)?.name,x.plan,x.cents/100])]
  return '<div class="filters">'+[[0,'All clubs'],...d.clubs.map(c=>[c.id,esc(c.name)])].map(([id,n])=>btn(n,'filterBranch',id,id===branchFilter?'dark':'')).join('')+'</div><div class="filters">'+[7,30,90].map(n=>btn(n+' days','range',n,n===period?'dark':'')).join('')+btn('Print / PDF','print')+btn('Excel XML','excel')+'</div>'+
    stats([['Monthly recurring',money(mrr),subs.length+' active subscriptions'],['Annual run rate',money(mrr*12),'12 × MRR'],['Active payers',active.length,'Latest payment location'],['Payment issues',d.customers.filter(c=>c.status==='past_due'&&(!branchFilter||latest.has(c.uid)&&local(latest.get(c.uid)))).length,'Past-due accounts']])+
    stats([['Reported outstanding',balance,outstanding.length+' failed invoices · '+outstanding.filter(x=>x.cents===null).length+' unknown amounts'],['Lifetime receipts per payer',lifetime,'Observed history · '+payerCount+' payers']])+
    panel('Period comparison',table('Metric|Last '+period+' days|Previous '+period+' days',rows))+
    panel('Visit retention by first purchase','<p>Share returning anywhere in successive 30-day windows after purchase. Only completed windows count. Cohort months use UTC.</p>'+table('Cohort|Payers|30–59d|60–89d|90–119d|120–149d|150–179d|180–209d',heat))+
    panel('Receipt detail',table('Receipt|Date|Club|Member|Plan|Amount',details))+
    panel('Definitions','<p>Outstanding sums reported USD balances on unpaid failure events. Unknown balances are excluded. Revenue per covered member uses mean opening and closing paid counts. Lifetime receipts reflect observed gross payments only. Paid retention tracks coverage at both boundaries by latest sale location. Churn includes transfers out. Renewal counts extensions by the due date. Legacy terms use current plan lengths and approximate prior expiry. Coverage excludes refunds and ignores early cancellations. MRR uses current list prices of active online plans. Offline renewals are excluded. Refunds remove original receipts. Cash margin uses logged costs. Label expenses “Marketing:” to count acquisition spend. Machine usage is reported time over 24-hour capacity. A dash means no denominator.</p>')
}
function workbook(){
  const xml='<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Executive"><Table>'+reportRows.map(row=>'<Row>'+row.map(v=>'<Cell><Data ss:Type="'+(typeof v==='number'?'Number':'String')+'">'+esc(v)+'</Data></Cell>').join('')+'</Row>').join('')+'</Table></Worksheet></Workbook>'
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([xml],{type:'application/xml'}))
  link.download='peak-executive.xml';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}

let liveSocket,liveEnabled=false
function connectLive(){
  if(!liveEnabled||liveSocket||!data)return
  const ws=liveSocket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+basePath+'/live')
  ws.onmessage=()=>{
    if(!busy&&!modal.open&&!document.hidden&&['Overview','Visits','Classes','Clubs','Equipment'].includes(page))refresh().catch(fail)
  }
  ws.onclose=()=>{if(liveSocket===ws){liveSocket=null;setTimeout(connectLive,15000)}}
}
const basePath=location.pathname.startsWith('/peak')?'/peak':'';
fetch(basePath+'/health').then(r => r.json()).then(r => {
  demo = r.demo;
  liveEnabled=!!r.live
  googleEnabled=!!r.google
  if(googleEnabled&&['#google','#linked','#google-error'].includes(location.hash)){
    const outcome=location.hash
    history.replaceState(null,'',location.pathname)
    if(outcome==='#google'){
      login()
      return show('Complete Google sign-in',form('googleFinish',input('Authenticator code if enabled','otp','text','','optional'),'Continue'))
    }
    if(outcome==='#google-error'){login();return toast('Google sign-in failed. Link a matching account in Account first.')}
    toast('Google account connected.')
  }
  if(location.pathname.endsWith('/discover'))return discover()
  return refresh();
}).catch(e => {
  if (!app.innerHTML) fail(e);
});

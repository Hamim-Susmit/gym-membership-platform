import assert from 'node:assert/strict';
import {test} from 'node:test';
import jwt from 'jsonwebtoken';
import {app} from '../dist/app.js';
import {prisma} from '../dist/utils/prisma.js';

test('competing reservations, ownership, cancellation and rebooking', async t => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { server.close(); await prisma.$disconnect(); });
  const users = await Promise.all(['one','two'].map(firstName => prisma.user.create({data:{
    firstName,lastName:'Fixture',email:firstName+'@example.invalid',passwordHash:'unused'
  }})));
  const location = await prisma.location.create({data:{name:'Gym', address:'Street',city:'Town',state:'NY',
    postalCode:'00000',country:'US',timezone:'UTC',amenities:[],openingHours:{}}});
  const session = await prisma.class.create({data:{locationId:location.id,name:'Spin',trainerId:users[0].id,room:'A',
    capacity:1,startTime:new Date(Date.now()+3600000),endTime:new Date(Date.now()+7200000)}});
  const call = (user,path='/bookings',method='POST',body={classId:session.id}) =>
    fetch('http://127.0.0.1:'+server.address().port+path,{method,body:JSON.stringify(body),headers:{
      'Content-Type':'application/json', Authorization:'Bearer '+jwt.sign({userId:user.id,roles:[]},process.env.JWT_SECRET)
    }});
  const responses = await Promise.all(users.map(user => call(user)));
  assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
  const winner = responses.findIndex(r=>r.status===201);
  const {booking} = await responses[winner].json();
  const change = (user,status) => call(user,'/bookings/'+booking.id,'PATCH',{status});
  assert.equal((await change(users[1-winner],'CANCELLED')).status,404);
  assert.equal((await change(users[winner],'ATTENDED')).status,400);
  assert.equal((await change(users[winner],'CANCELLED')).status,200);
  assert.equal((await call(users[winner])).status,201);
  assert.equal(await prisma.classBooking.count({where:{classId:session.id,status:'BOOKED'}}),1);
});

test('web endpoints enforce current roles and location assignments', async t => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { server.close(); await prisma.$disconnect(); });
  const base = 'http://127.0.0.1:'+server.address().port;
  const response = await fetch(base+'/auth/register', {
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),
      firstName:'Web',lastName:'Tester',roles:[{name:'SUPER_ADMIN'}]})
  });
  const {user,accessToken} = await response.json();
  assert.deepEqual(user.roles.map(r=>r.name),['MEMBER']);
  const get = async (path,status=200) => {
    const r=await fetch(base+path,{headers:{Authorization:'Bearer '+accessToken}});
    assert.equal(r.status,status,path);
    return r.json();
  };
  await get('/checkins');
  await get('/notifications');
  for(const path of ['/admin/announcements','/reports','/members','/trainers','/trainer/clients','/trainer/sessions']) await get(path,403);
  const branches=await Promise.all(['East','West'].map(name=>prisma.location.create({data:{name,address:'Street',city:'Town',state:'NY',
    postalCode:'00000',country:'US',timezone:'UTC',amenities:[],openingHours:{}}})));
  async function assign(userId,name,locationId){
    const role=await prisma.role.upsert({where:{name},create:{name},update:{}});
    return prisma.userRole.create({data:{userId,roleId:role.id,locationId}});
  }
  const admin=await assign(user.id,'LOCATION_ADMIN',branches[0].id);
  for(const {id,name} of branches){
    const other=await prisma.user.create({data:{firstName:name,lastName:'User',email:crypto.randomUUID()+'@example.test',passwordHash:'unused'}});
    await assign(other.id,'MEMBER',id);
    await assign(other.id,'TRAINER',id);
    await prisma.checkIn.create({data:{userId:other.id,locationId:id}});
  }
  await get('/admin/announcements');
  assert.deepEqual((await get('/members')).members.map(m=>m.firstName),['East']);
  assert.deepEqual((await get('/trainers')).trainers.map(m=>m.firstName),['East']);
  assert.deepEqual((await get('/checkins')).checkIns.map(c=>c.locationId),[branches[0].id]);
  for(const path of ['/reports','/reports/admin-stats','/admin/reports/admin-stats']){
    const {stats}=await get(path);
    assert.equal(stats.activeMembers,1);
    assert.equal(stats.weeklyCheckIns,1);
  }
  await prisma.userRole.delete({where:{id:admin.id}});
  await get('/members',403);
  await assign(user.id,'TRAINER',branches[0].id);
  await get('/trainer/clients');
  await get('/trainer/sessions');
});

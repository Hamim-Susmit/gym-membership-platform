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

const groups={
  Access:'login logout register recover reset googleStart googleFinish unlinkGoogle setupFactor confirmFactor disableFactor password profile',
  Community:'inquire ask preferences biography job removeJob closeLead video ticket resolve review publishReview',
  Membership:'create trial sell refund status vacation plan invite sponsor linkGroup promo checkout portal wallet',
  Visits:'pass enter exit guest admit depart revoke choose',
  Training:'favorite saveClass schedule cancelClass book leave attendance workout complete goal log removeLog shareWorkout unshareWorkout',
  Wellness:'foods meal water removeEntry healthSync eraseHealth measure eraseMeasure',
  Operations:'club machine use returnMachine report repair pin expense stock shift unshift scope announce read'
}
const publicActions=new Set('health catalog login register recover reset googleStart googleFinish inquire ask'.split(' '))
const fields={
  login:'email password otp? native?',recover:'email',reset:'proof password otp?',setupFactor:'current',confirmFactor:'otp',
  disableFactor:'current otp',googleStart:'link? current? otp?',googleFinish:'otp?',ask:'question',inquire:'club topic email body consent?',
  biography:'specialty bio',job:'title description',video:'title url?',closeLead:'ref',removeJob:'ref',preferences:'channel consent? birthday?',
  wallet:'provider',register:'name email password club accept invite?',profile:'name phone',password:'current password',
  book:'cid',leave:'cid',choose:'club',checkout:'plan',measure:'grams waist',water:'ml localday',healthSync:'localday source steps? active? consent',
  log:'title minutes effort activity? kg? clientId? completedAt?',shareWorkout:'id consent',unshareWorkout:'id',use:'id',goal:'goal',create:'name email password role',sell:'uid plan',refund:'id',plan:'name cents days',expense:'description cents'
}
function operation(action,tag,post){
  const op={operationId:action,tags:[tag],summary:action.replace(/[A-Z]/g,c=>' '+c.toLowerCase()),
    security:publicActions.has(action)?[]:[{cookie:[]},{bearer:[]}],
    responses:{200:{description:'Successful operation'},default:{description:'JSON error and HTTP status'}}}
  if(post){
    const schema={type:'object',properties:{}},required=[]
    for(const part of fields[action]?.split(' ')||[]){
      const key=part.replace('?','')
      if(key===part)required.push(key)
      const type=['club','cid','id','uid','goal','grams','waist','ml','steps','active','cents','days','minutes','effort','activity','completedAt'].includes(key)?'integer':
        key==='native'||key==='consent'?'boolean':key==='kg'?'number':'string'
      schema.properties[key]={type}
    }
    if(required.length)schema.required=required
    op.requestBody={required:true,content:{'application/json':{schema}}}
  }
  return op
}
const paths={}
for(const action of ['health','catalog','state'])paths[action==='health'?'/health':'/api/'+action]={get:operation(action,'Read',false)}
for(const [tag,names] of Object.entries(groups))
  for(const action of names.split(' '))paths['/api/'+action]={post:operation(action,tag,true)}
paths['/api/webhook']={post:{...operation('webhook','Billing',true),security:[{stripe:[]}]}}
module.exports={openapi:'3.0.3',info:{title:'Peak club API',version:'1.1.0',description:'JSON operations. See API.md and ROADMAP.md for roles and additional fields.'},
  servers:[{url:'.'}],paths,components:{securitySchemes:{cookie:{type:'apiKey',in:'cookie',name:'peak'},
    bearer:{type:'http',scheme:'bearer'},stripe:{type:'apiKey',in:'header',name:'stripe-signature'}}}}

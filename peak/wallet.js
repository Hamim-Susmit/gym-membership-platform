const {sign,createHash}=require('node:crypto')
const {readFileSync}=require('node:fs')
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const localized=value=>({defaultValue:{language:'en-US',value}})
function wallet(config,demo){
  const {APP_URL:url,WALLET_ISSUER:issuer,WALLET_CLASS:classId,WALLET_EMAIL:email,WALLET_KEY_FILE:key,
    APPLE_PASS_ID:passTypeIdentifier,APPLE_TEAM_ID:teamIdentifier,APPLE_WALLET_DIR:dir}=config
  const enabled=!demo&&/^https:\/\//.test(url||'')
  const google=!!(enabled&&issuer&&classId?.startsWith(issuer+'.')&&email&&key)
  const apple=!!(enabled&&dir&&passTypeIdentifier&&teamIdentifier)
  function card(u,provider){
    // A saved card identifies the membership. It never encodes a reusable door credential.
    const id=createHash('sha256').update(JSON.stringify([url,u.id,u.email])).digest('hex').slice(0,32)
    if(google&&provider==='google'){
      const object={id:issuer+'.peak_'+id,classId,state:'ACTIVE',cardTitle:localized('Peak Athletic Club'),
        header:localized(u.name),subheader:localized('Member · open Peak for entry'),
        linksModuleData:{uris:[{uri:url,description:'Open Peak for a single-use pass',id:'entry'}]}}
      const claim={iss:email,aud:'google',typ:'savetowallet',iat:Math.floor(Date.now()/1000),
        origins:[new URL(url).hostname],payload:{genericObjects:[object]}}
      const body=encode({alg:'RS256',typ:'JWT'})+'.'+encode(claim)
      return {url:'https://pay.google.com/gp/v/save/'+body+'.'+sign('RSA-SHA256',Buffer.from(body),readFileSync(key)).toString('base64url')}
    }
    if(apple&&provider==='apple'){
      const {PKPass}=require('passkit-generator')
      const read=file=>readFileSync(dir+'/'+file)
      const pass=new PKPass({'icon.png':read('icon.png'),'icon@2x.png':read('icon@2x.png')},
        {wwdr:read('wwdr.pem'),signerCert:read('signer.pem'),signerKey:read('key.pem'),signerKeyPassphrase:config.APPLE_KEY_PASSWORD},
        {serialNumber:id,passTypeIdentifier,teamIdentifier,organizationName:'Peak Athletic Club',
          description:'Peak membership',logoText:'Peak Athletic Club',backgroundColor:'rgb(22, 36, 32)',foregroundColor:'rgb(244, 255, 249)'})
      pass.type='generic'
      pass.primaryFields.push({key:'member',label:'MEMBER',value:u.name})
      pass.backFields.push({key:'entry',label:'Open Peak for your single-use pass',value:url})
      return {pkpass:pass.getAsBuffer().toString('base64')}
    }
    throw Object.assign(Error('Wallet issuer unavailable.'),{status:400})
  }
  return {options:{apple,google},card}
}
module.exports=wallet

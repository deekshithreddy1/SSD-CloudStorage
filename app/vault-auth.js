'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const derive=require('node:util').promisify(crypto.scrypt);

function failure(status,message){throw Object.assign(Error(message),{status});}
function wrap(key,secret){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',secret,iv);
 return Buffer.concat([iv,cipher.update(key),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
function unwrap(box,secret){
 const data=Buffer.from(box,'base64'),decipher=crypto.createDecipheriv('aes-256-gcm',secret,data.subarray(0,12));
 decipher.setAuthTag(data.subarray(-16));return Buffer.concat([decipher.update(data.subarray(12,-16)),decipher.final()]);
}
function profileStore(dir){
 const file=path.join(dir,'profiles.json'),pending=new Map(),sessions=new Map(),attempts=new Map();
 const data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)): {pepper:crypto.randomBytes(32).toString('hex'),profiles:{}};
 const labels=data.labels||{iphone1:'Profile 1',iphone2:'Profile 2'};
 const names=()=>Object.keys(labels);
 function addUser(label){
  if(typeof label!=='string'||!label.trim()||label.trim().length>48||/[\x00-\x1f]/.test(label))failure(400,'Enter a name of 1 to 48 characters.');
  label=label.trim();
  if(Object.values(labels).some(existing=>existing.toLowerCase()===label.toLowerCase()))failure(409,'That name is already in use.');
  const name='user-'+crypto.randomUUID(),next={...labels,[name]:label};
  fs.writeFileSync(file+'.tmp',JSON.stringify({...data,labels:next}),{mode:0o600});fs.renameSync(file+'.tmp',file);
  labels[name]=label;data.labels=labels;return {name,label};
 }
 const tag=value=>crypto.createHmac('sha256',Buffer.from(data.pepper,'hex')).update(value).digest('hex');
 function save(name,record){
  const profiles={...data.profiles,[name]:record};
  fs.writeFileSync(file+'.tmp',JSON.stringify({...data,profiles}),{mode:0o600});fs.renameSync(file+'.tmp',file);data.profiles=profiles;
 }
 function check(name){if(!names().includes(name))failure(400,'Choose a profile.');}
 function unique(code){return !Object.values(data.profiles).some(r=>r.tag===tag(code));}
 async function record(code,key){
  const salt=crypto.randomBytes(16).toString('hex');return {salt,tag:tag(code),box:wrap(key,await derive(code,salt,32))};
 }
 function propose(name){
  check(name);if(data.profiles[name])failure(409,'This profile already has a code.');
  if(!pending.has(name)){let code;do{code=String(crypto.randomInt(10000000000)).padStart(10,'0');}while(!unique(code)||[...pending.values()].includes(code));pending.set(name,code);}
  return pending.get(name);
 }
 async function activate(name,code){
  check(name);if(data.profiles[name]||!pending.has(name)||pending.get(name)!==code)failure(409,'Show the initial code again.');
  const r=await record(code,crypto.randomBytes(32));
  if(data.profiles[name]||!unique(code))failure(409,'Profile already configured.');
  save(name,r);pending.delete(name);
 }
 async function unlock(name,code,ip){
  check(name);const record=data.profiles[name];
  const now=Date.now(),bucket=attempts.get(ip);
  if(!bucket||bucket.until<now)attempts.set(ip,{count:0,until:now+60000});
  if(++attempts.get(ip).count>10)failure(429,'Wait one minute before trying again.');
  if(!record||typeof code!=='string'||!/^\d{10}$/.test(code)||tag(code)!==record.tag)failure(403,'Check the profile and 10-digit code.');
  const key=unwrap(record.box,await derive(code,record.salt,32));
  if(data.profiles[name]!==record)failure(409,'The code changed. Sign in again.');
  return key;
 }
 function session(token){const s=sessions.get(token);if(!s||Date.now()>s.until){sessions.delete(token);return null;}return s;}
 async function login(name,code,ip){
  const key=await unlock(name,code,ip),token=crypto.randomBytes(32).toString('hex');sessions.set(token,{name,key,until:Date.now()+8*3600000});return {token,key:key.toString('base64')};
 }
 async function change(token,old,next,ip){
  const s=session(token);if(!s)failure(401,'Sign in again.');
  const before=data.profiles[s.name],key=await unlock(s.name,old,ip);
  if(typeof next!=='string'||!/^\d{10}$/.test(next)||!unique(next)||[...pending.values()].includes(next))failure(400,'Choose a different, unique 10-digit code.');
  const r=await record(next,key);
  if(data.profiles[s.name]!==before||!unique(next))failure(409,'Code changed. Try again.');
  save(s.name,r);
  for(const [id,x] of sessions)if(x.name===s.name&&id!==token)sessions.delete(id);
 }
 function automation(token,enable){
  const s=session(token);if(!s)failure(401,'Sign in again.');
  const r={...data.profiles[s.name]};delete r.automation;
  let credential;
  if(enable){credential=crypto.randomBytes(32).toString('hex');r.automation={tag:tag(credential),box:wrap(s.key,Buffer.from(credential,'hex'))};}
  save(s.name,r);return credential;
 }
 function uploader(credential){
  if(typeof credential!=='string'||!/^\w{64}$/.test(credential))return null;
  for(const name of names()){const a=data.profiles[name]?.automation;if(a&&a.tag===tag(credential))return {name,key:unwrap(a.box,Buffer.from(credential,'hex'))};}
  return null;
 }
 return {addUser,session,canReadLegacy:name=>['iphone1','iphone2'].includes(name)&&!(data.retiredLegacy||[]).includes(name),propose,activate,login,change,automation,uploader,owner:t=>session(t)?.name,logout:t=>sessions.delete(t),
  listing:()=>names().map(name=>({name,label:labels[name],ready:!!data.profiles[name]}))};
}
module.exports={profileStore,failure};

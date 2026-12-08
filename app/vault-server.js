'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),https=require('node:https'),os=require('node:os');
const {profileStore,failure}=require('./vault-auth');
const {fileStore,read}=require('./vault-store');
const legacy=require('./ssd-files');
const localDir=path.join(__dirname,'.vault-local'),port=8787;
const ipv4=require('./vault-network');
const phone=ipv4?'https://'+ipv4+':'+port:null;
const auth=profileStore(localDir),store=fileStore();
const {phoneUpload}=require('./phone-upload');
const crypto=require('node:crypto');
const {preview}=require('./vault-preview');
const adminFile=path.join(localDir,'Admin key.txt');
if(!fs.existsSync(adminFile))fs.writeFileSync(adminFile,crypto.randomBytes(24).toString('base64url')+'\n',{flag:'wx',mode:0o600});
const adminHash=crypto.createHash('sha256').update(fs.readFileSync(adminFile,'utf8').trim()).digest();
const adminSessions=new Map();
function adminSession(req){
 const token=(req.headers.cookie||'').match(/(?:^|;\s*)ssd_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
 return adminSessions.get(token)>Date.now();
}
function disk(){
 try {
  const selected=JSON.parse(fs.readFileSync(path.join(__dirname,'selected-ssd.json'),'utf8').replace(/^\uFEFF/,''));
  if(selected.folder){
   const folder=selected.folder;
   if(!path.isAbsolute(folder)||!selected.marker||fs.readFileSync(path.join(folder,'.ssd-library-location'),'utf8')!==selected.marker)return null;
   return {id:folder};
  }
  const obs=JSON.parse(fs.readFileSync(path.join(__dirname,'usb-volumes.json'),'utf8').replace(/^\uFEFF/,''));
  return Date.now()-obs.time<15000?obs.volumes.find(v=>v.id===selected.id):null;
 }catch{return null;}
}
function json(res,value){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));}
async function body(req){try{return JSON.parse((await read(req,24000)).toString());}catch{failure(400,'Invalid request.');}}
function handler(local){return async(req,res)=>{
 const route=req.url.split('?')[0],post=req.method==='POST',get=req.method==='GET';
 const origin=local?'http://127.0.0.1:'+port:phone;
 const token=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-ssd=([a-f0-9]{64})(?:;|$)/)?.[1];
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 try{
  if(!origin||req.headers.host!==new URL(origin).host)failure(403,'Open the address shown on the laptop.');
  if(!local&&post&&route==='/auto-upload'){
   const credential=(req.headers.authorization||'').replace(/^Bearer /,'');
   const profile=auth.uploader(credential);if(!profile)failure(401,'Upload credential required.');
   const drive=disk();if(!drive)failure(503,'Reconnect the SSD.');
   const filename=new URL(req.url,origin).searchParams.get('name');
   const result=await phoneUpload(req,filename,profile,drive.id,store,()=>!!auth.uploader(credential)&&disk()?.id===drive.id);
   return json(res,result);
  }
  if(post&&(req.headers.origin!==origin||req.headers['x-ssd']!=='1'))failure(403,'Refresh the library and try again.');
  if(get&&route==='/touch-icon.png'){res.setHeader('Content-Type','image/png');return res.end(fs.readFileSync(path.join(__dirname,'touch-icon.png')));}
  if(get&&route==='/offline-restore.html'){
   res.setHeader('Content-Disposition','attachment; filename="offline-restore.html"');
   res.setHeader('Content-Type','application/octet-stream');
   return res.end(fs.readFileSync(path.join(__dirname,'offline-restore.html')));
  }
  if(get&&['/','/_access','/vault.js','/vault.css'].includes(route)){
   const f=route==='/vault.js'?'vault.js':route==='/vault.css'?'vault.css':'vault.html';
   res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html; charset=utf-8');return res.end(fs.readFileSync(path.join(__dirname,f)));
  }
  if(get&&route==='/state')return json(res,{local,...(local?{installation:__dirname}:{}),phone,connected:!!disk(),admin:local&&adminSession(req),profiles:auth.listing()});
  if(local&&post&&route==='/admin/unlock'){
   const b=await body(req);
   if(typeof b.key!=='string'||!crypto.timingSafeEqual(adminHash,crypto.createHash('sha256').update(b.key.trim()).digest()))failure(403,'Incorrect admin key.');
   const session=crypto.randomBytes(32).toString('hex'),now=Date.now();
   for(const [id,end] of adminSessions)if(end<=now)adminSessions.delete(id);
   adminSessions.set(session,now+900000);
   res.setHeader('Set-Cookie','ssd_admin='+session+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=900');
   return json(res,{});
  }
  if(local&&post&&(route.startsWith('/setup/')||route==='/admin/add')&&!adminSession(req))failure(403,'Unlock with the admin key first.');
  if(local&&post&&route==='/admin/add'){const b=await body(req);return json(res,auth.addUser(b.label));}
  if(local&&post&&route==='/setup/show'){const b=await body(req);return json(res,{code:auth.propose(b.name)});}
  if(local&&post&&route==='/setup/activate'){const b=await body(req);await auth.activate(b.name,b.code);return json(res,{});}
  if(local)failure(403,'Use the HTTPS library to sign in.');
  if(post&&route==='/login'){const b=await body(req),s=await auth.login(b.name,b.code,req.socket.remoteAddress);
   res.setHeader('Set-Cookie','__Host-ssd='+s.token+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800');return json(res,{key:s.key});}
  if(post&&route==='/change-code'){const b=await body(req);await auth.change(token,b.old,b.next,req.socket.remoteAddress);return json(res,{});}
  if(post&&route==='/automation'){const b=await body(req);return json(res,{credential:auth.automation(token,b.enable===true)});}
  if(post&&route==='/logout'){auth.logout(token);res.setHeader('Set-Cookie','__Host-ssd=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');return json(res,{});}
  const owner=auth.owner(token);if(!owner)failure(401,'Sign in again.');
  const drive=disk();if(!drive)failure(503,'Reconnect the paired SSD.');
  const volume=drive.id,parts=route.split('/');
  if((get||req.method==='HEAD')&&parts[1]==='preview'&&parts.length===3)return await preview(req,res,auth.session(token),volume,parts[2],store,()=>auth.owner(token)===owner);
  if(get&&route==='/legacy')return json(res,auth.canReadLegacy(owner)?legacy.list(volume,owner):[]);
  if(get&&parts[1]==='legacy'&&parts.length===3&&auth.canReadLegacy(owner))return legacy.download(req,res,volume,decodeURIComponent(parts[2]),owner);
  if(get&&route==='/objects')return json(res,store.list(owner,volume));
  if(post&&route==='/begin')return json(res,{job:store.start(owner,volume)});
  if(post&&parts[1]==='part'){await store.put(owner,volume,parts[2],Number(parts[3]),req);return json(res,{});}
  if(post&&parts[1]==='finish'){const record=await body(req);if(auth.owner(token)!==owner)failure(401,'Sign in again.');return json(res,store.finish(owner,volume,parts[2],record));}
  if(post&&parts[1]==='cancel'){store.cancel(owner,volume,parts[2]);return json(res,{});}
  if(get&&parts[1]==='chunk'){res.setHeader('Content-Type','application/octet-stream');return res.end(store.chunk(owner,volume,parts[2],Number(parts[3])));}
  failure(404,'Unavailable.');
 }catch(e){if(res.headersSent)return res.destroy();res.statusCode=e.status||(e.code==='ENOENT'?404:503);json(res,{error:e.status?e.message:'The request could not be completed. Check the SSD and try again.'});}
};}
const localServer=http.createServer(handler(true));localServer.listen(port,'127.0.0.1');
if(ipv4){
 const pfx=path.join(localDir,'server.pfx');
 const identity=fs.existsSync(pfx)?{pfx:fs.readFileSync(pfx),passphrase:''}:{key:fs.readFileSync(path.join(localDir,'server.key')),cert:fs.readFileSync(path.join(localDir,'server.pem'))};
 https.createServer({...identity,minVersion:'TLSv1.2'},handler(false)).listen(port,ipv4);
}

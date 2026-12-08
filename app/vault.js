'use strict';
const $=id=>document.getElementById(id), enc=new TextEncoder(),dec=new TextDecoder();
const chunkSize=4*1024*1024;
const hex=data=>Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,'0')).join('');
const b64=data=>btoa(String.fromCharCode(...new Uint8Array(data)));
const un64=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
function join(a,b){const out=new Uint8Array(a.byteLength+b.byteLength);out.set(new Uint8Array(a));out.set(new Uint8Array(b),a.byteLength);return out;}
async function digest(data){return new Uint8Array(await crypto.subtle.digest('SHA-256',data));}
const random=n=>crypto.getRandomValues(new Uint8Array(n));
let master=null,username=null,known=new Set(),watcher=null,busy=false,epoch=0;
const say=s=>{$('message').textContent=s;};
async function request(path,options={}){
 const r=await fetch(path,options);
 if(!r.ok){const e=await r.json().catch(()=>({}));throw Error(e.error||'Connection failed.');}
 return r;
}
async function post(path,data={}){
 return (await request(path,{method:'POST',headers:{'Content-Type':'application/json','X-SSD':'1'},body:JSON.stringify(data)})).json();
}
function listen(id,fn){$(id).onclick=()=>Promise.resolve().then(fn).catch(e=>say(e.message));}
async function keys(raw,owner){
 const base=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
 function derive(purpose,salt,alg,uses){return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:enc.encode('ssd-library-v1/'+owner+'/'+purpose)},base,alg,false,uses);}
 return {meta:await derive('metadata',new Uint8Array(32),{name:'AES-GCM',length:256},['encrypt','decrypt']),
 tag:await derive('dedup',new Uint8Array(32),{name:'HMAC',hash:'SHA-256',length:256},['sign']),
 file:salt=>derive('file',salt,{name:'AES-GCM',length:256},['encrypt','decrypt']),
 fingerprint:hex(await digest(join(enc.encode('ssd-key-check/'+owner+'/'),raw)))};
}
function ivFor(i){const iv=new Uint8Array(12);new DataView(iv.buffer).setUint32(8,i);return iv;}
function parts(size){return Math.max(1,Math.ceil(size/chunkSize));}
async function fileId(file,k){
 let chain=new Uint8Array(32);
 for(let i=0;i<parts(file.size);i++){
  const bytes=await file.slice(i*chunkSize,(i+1)*chunkSize).arrayBuffer();
  chain=await digest(join(chain,await digest(bytes)));
 }
 return hex(await crypto.subtle.sign('HMAC',k.tag,chain));
}
async function encryptFile(file,k){
 const id=await fileId(file,k);if(known.has(id))return true;
 const salt=random(32),key=await k.file(salt),count=parts(file.size);
 const {job}=await post('/begin');let done=false;
 try{
  for(let i=0;i<count;i++){
   if(k!==master)throw Error('Library locked.');
   const chunk=await file.slice(i*chunkSize,(i+1)*chunkSize).arrayBuffer();
   const data=await crypto.subtle.encrypt({name:'AES-GCM',iv:ivFor(i),additionalData:enc.encode(id)},key,chunk);
   await request('/part/'+job+'/'+i,{method:'POST',headers:{'X-SSD':'1'},body:data});
   $('progress').value=(i+1)/count;
  }
  const iv=random(12),info={name:file.name,size:file.size,count,salt:b64(salt)};
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},k.meta,enc.encode(JSON.stringify(info)));
  const result=await post('/finish/'+job,{id,count,meta:b64(join(iv,sealed))});done=true;known.add(id);return result.duplicate;
 }finally{if(!done)await post('/cancel/'+job).catch(()=>{});}
}
async function download(id,info){
 const key=await master.file(un64(info.salt)),chunks=[];
 for(let i=0;i<info.count;i++){
  const r=await request('/chunk/'+id+'/'+i);
  chunks.push(await crypto.subtle.decrypt({name:'AES-GCM',iv:ivFor(i),additionalData:enc.encode(info.aad||id)},key,await r.arrayBuffer()));
 }
 const blob=new Blob(chunks,{type:'application/octet-stream'});
 if(blob.size!==info.size)throw Error('Incomplete file.');
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=info.name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),120000);
}
function mediaKind(name){
 const ext=name.split('.').pop().toLowerCase();
 if(['jpg','jpeg','png','gif','webp','heic','heif','avif','bmp'].includes(ext))return 'image';
 if(['mp4','m4v','mov','webm','ogv'].includes(ext))return 'video';
 return '';
}
function openViewer(name,url,kind){
 const viewer=$('viewer'),media=document.createElement(kind==='video'?'video':'img');
 $('viewtitle').textContent=name;$('viewerror').textContent='';
 $('saveoriginal').href=url;$('saveoriginal').download=name;
 if(kind==='video'){media.controls=true;media.playsInline=true;media.preload='metadata';}else media.alt=name;
 media.onerror=()=>{$('viewerror').textContent='Preview unavailable on this device. Try downloading the original.';};
 $('stage').replaceChildren(media);viewer.showModal();media.src=url;
}
listen('closeviewer',()=>$('viewer').close());
$('viewer').onclose=()=>{const media=$('stage').firstChild;if(media){if(media.pause)media.pause();media.removeAttribute('src');if(media.load)media.load();}$('stage').replaceChildren();$('saveoriginal').removeAttribute('href');};
function mediaButton(name,url,kind){
 const button=document.createElement('button');button.className='mediaTile';button.type='button';
 button.setAttribute('aria-label',(kind==='video'?'Play ':'View ')+name);
 const action=document.createElement('span');action.textContent=kind==='video'?'?  Play video':'View photo';
 if(kind==='image'){
  const img=document.createElement('img');img.loading='lazy';img.alt='';img.onerror=()=>img.remove();img.src=url;button.append(img);
 }
 button.append(action);button.onclick=()=>openViewer(name,url,kind);return button;
}
async function refreshFiles(){
 const k=master;if(!k)return;const rows=await (await request('/objects')).json();const view=document.createDocumentFragment(),ids=new Set();
 for(const row of rows){
  const data=un64(row.meta);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:enc.encode(row.id)},k.meta,data.slice(12));
  const f=JSON.parse(dec.decode(plain));ids.add(row.id);
  const card=document.createElement('article');card.className='file';
  const type=document.createElement('small');type.textContent=(f.name.split('.').pop()||'File').toUpperCase()+' · '+(f.size/1048576).toFixed(1)+' MB';
  const name=document.createElement('strong');name.textContent=f.name;
  const button=document.createElement('button');button.className='secondary';button.textContent='Download';
  button.onclick=async()=>{button.disabled=true;try{await download(row.id,f);}catch(e){say(e.message);}finally{button.disabled=false;}};
  const kind=mediaKind(f.name);if(kind)card.append(mediaButton(f.name,'/preview/'+row.id,kind));
  card.append(type,name,button);view.append(card);
 }
 if(k!==master)return;
 known=ids;$('items').replaceChildren(view);if(!rows.length)$('items').textContent='Your first encrypted backup will appear here.';
 const old=await(await request('/legacy')).json();$('old').hidden=!old.length;$('oldfiles').replaceChildren();
 for(const f of old){const url='/legacy/'+encodeURIComponent(f.name),kind=mediaKind(f.name);
  const card=document.createElement('article');card.className='file';
  if(kind)card.append(mediaButton(f.name,url,kind));const a=document.createElement('a');a.href=url;a.textContent=f.name;a.download=f.name;card.append(a);$('oldfiles').append(card);}

}
async function batch(items,quiet=false){
 if(busy||!master)return;busy=true;const k=master;
 $('media').disabled=true;$('files').disabled=true;$('progress').hidden=false;$('progress').max=1;$('results').replaceChildren();
 try{await refreshFiles();for await(const file of items){
  if(k!==master)break;const li=document.createElement('li');$('progress').value=0;
  try{say('Checking '+file.name+'…');const duplicate=await encryptFile(file,k);if(quiet&&duplicate)continue;li.textContent=(duplicate?'Already saved · ':'Saved · ')+file.name;}
  catch(e){li.textContent=file.name+' · '+e.message;}
  $('results').append(li);
 }say('Backup check finished.');}finally{busy=false;$('media').disabled=false;$('media').value='';$('files').disabled=false;$('progress').hidden=true;$('files').value='';if(k===master)await refreshFiles();}
}
async function* walk(handle){for await(const child of handle.values()){if(child.kind==='directory')yield* walk(child);else yield await child.getFile();}}
listen('watch',async()=>{if(watcher){clearInterval(watcher);watcher=null;$('watch').textContent='Watch a folder';$('watchstate').textContent='';return;}
 const handle=await window.showDirectoryPicker();const session=epoch;
 const scan=()=>{if(epoch===session&&!busy)return batch(walk(handle),true).catch(e=>say(e.message));};
 watcher=setInterval(scan,60000);$('watch').textContent='Stop watching';$('watchstate').textContent='Checking '+handle.name+' every minute while this page is open.';await scan();
});
$('files').onchange=()=>batch(Array.from($('files').files).sort((a,b)=>b.lastModified-a.lastModified)).catch(e=>say(e.message));

$('media').onchange=()=>batch(Array.from($('media').files).sort((a,b)=>b.lastModified-a.lastModified)).catch(e=>say(e.message));
let rawKey;
function tab(settings){
 $('settings').hidden=!settings;$('collection').hidden=settings;
 $('tabsettings').setAttribute('aria-pressed',String(settings));$('tablibrary').setAttribute('aria-pressed',String(!settings));say('');
}
listen('tabsettings',()=>tab(true));listen('tablibrary',()=>tab(false));
$('signin').onsubmit=async event=>{
 event.preventDefault();try{
  const name=$('name').value,r=await post('/login',{name,code:$('pin').value});
  rawKey=r.key;master=await keys(un64(rawKey),name);username=name;epoch++;
  $('pin').value='';$('auth').hidden=true;$('library').hidden=false;$('identity').textContent=$('name').selectedOptions[0].textContent;
  $('watch').hidden=!window.showDirectoryPicker;tab(false);await refreshFiles();
 }catch(e){say(e.message);}
};
listen('lock',async()=>{if(busy)throw Error('Wait for the upload to finish.');await post('/logout');location.reload();});
listen('reload',refreshFiles);
$('change').onsubmit=async event=>{
 event.preventDefault();try{
  if($('next').value!==$('again').value)throw Error('Enter the same new code twice.');
  await post('/change-code',{old:$('current').value,next:$('next').value});
  $('change').reset();$('credential').textContent='';say('Code changed. Use your new code next time. Reconnect any Shortcuts automation.');
 }catch(e){say(e.message);}
};
listen('enableauto',async()=>{if($('credential').textContent&&!confirm('Replace the existing Shortcuts credential?'))return;
 const r=await post('/automation',{enable:true});$('credential').textContent='Bearer '+r.credential;
 say('Copy this upload credential into Shortcuts. Creating a new one replaces the previous one.');
});
listen('disableauto',async()=>{await post('/automation',{enable:false});$('credential').textContent='';say('Automatic upload access revoked.');});
listen('recovery',()=>{if(!confirm('Save your private offline recovery key separately from the SSD?'))return;
 const url=URL.createObjectURL(new Blob(['SSD Library recovery card\nProfile: '+username+'\nPrivate key: '+rawKey+'\nUse offline-restore.html with SSD Private/'+username+'.']));
 const a=document.createElement('a');a.href=url;a.download=username+'-recovery.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),120000);
});
$('adminunlock').onsubmit=async e=>{e.preventDefault();try{await post('/admin/unlock',{key:$('adminkey').value});$('adminkey').value='';await init();}catch(err){say(err.message);}};
$('adduser').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;try{const result=await post('/admin/add',{label:$('newname').value});$('newname').value='';await init();const card=document.getElementById('card-'+result.name);card?.scrollIntoView({block:'center'});card?.querySelector('button')?.focus();say('User added. Choose Show first code to finish setup.');}catch(err){say(err.message);}finally{button.disabled=false;}};
async function init(){
 const s=await(await request('/state')).json();$('disk').textContent=s.connected?'Storage connected':'Storage disconnected';
 if(!s.local){$('name').replaceChildren(...s.profiles.filter(p=>p.ready).map(p=>new Option(p.label,p.name)));$('auth').hidden=false;$('endpoint').textContent=s.phone+'/auto-upload?name=';return;}
 $('admin').hidden=false;$('address').href=s.phone;$('address').textContent=s.phone;
 $('profiles').replaceChildren();$('adminunlock').hidden=s.admin;$('adduser').hidden=!s.admin;
 for(const profile of s.profiles){
  const card=document.createElement('section'),title=document.createElement('h2');card.id='card-'+profile.name;title.textContent=profile.label;card.append(title);
  if(profile.ready){const text=document.createElement('p');text.textContent='Ready to sign in';card.append(text);}
  else if(s.admin){const button=document.createElement('button');button.textContent='Show first code';card.append(button);
   button.onclick=async()=>{try{const {code}=await post('/setup/show',{name:profile.name});
    const shown=document.createElement('strong');shown.className='bigcode';shown.textContent=code;
    const hint=document.createElement('p');hint.textContent='Take a private photo of this code and its profile name before continuing.';
    button.remove();const done=document.createElement('button');done.textContent='Activate profile';card.append(shown,hint,done);
    done.onclick=async()=>{try{await post('/setup/activate',{name:profile.name,code});location.reload();}catch(e){say(e.message);}};
   }catch(e){say(e.message);}};
  }
  $('profiles').append(card);
 }
}
init().catch(e=>say(e.message));

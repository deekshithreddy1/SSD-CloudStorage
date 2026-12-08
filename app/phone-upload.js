'use strict';
const crypto=require('node:crypto');
const {Readable}=require('node:stream');
const {chunkBytes}=require('./vault-store');
const {failure}=require('./vault-auth');
function seal(key,iv,aad,bytes){
 const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(aad));return Buffer.concat([cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
}
async function phoneUpload(input,name,profile,volume,store,authorized){
 if(!name||name.length>255||/[\\/\x00-\x1f]/.test(name))failure(400,'Include a valid filename.');
 const derive=(purpose,salt)=>crypto.hkdfSync('sha256',profile.key,salt,Buffer.from('ssd-library-v1/'+profile.name+'/'+purpose),32);
 const salt=crypto.randomBytes(32),aad=crypto.randomBytes(32).toString('hex'),key=derive('file',salt);
 const job=store.start(profile.name,volume),buffer=Buffer.alloc(chunkBytes);
 let used=0,size=0,count=0,chain=Buffer.alloc(32),complete=false;
 async function flush(){
  const bytes=buffer.subarray(0,used),iv=Buffer.alloc(12);iv.writeUInt32BE(count,8);
  chain=crypto.createHash('sha256').update(chain).update(crypto.createHash('sha256').update(bytes).digest()).digest();
  await store.put(profile.name,volume,job,count,Readable.from([seal(key,iv,aad,bytes)]));count++;used=0;
 }
 try{
  for await(const bytes of input){let offset=0;size+=bytes.length;
   while(offset<bytes.length){const n=bytes.copy(buffer,used,offset,offset+chunkBytes-used);used+=n;offset+=n;if(used===chunkBytes)await flush();}}
  if(used||!count)await flush();
  if(!authorized())failure(403,'Upload permission expired.');
  const id=crypto.createHmac('sha256',derive('dedup',Buffer.alloc(32))).update(chain).digest('hex');
  const iv=crypto.randomBytes(12),info={name,size,count,salt:salt.toString('base64'),aad};
  const meta=Buffer.concat([iv,seal(derive('metadata',Buffer.alloc(32)),iv,id,Buffer.from(JSON.stringify(info)))]).toString('base64');
  const result=store.finish(profile.name,volume,job,{id,meta,count});complete=true;return result;
 }finally{if(!complete)store.cancel(profile.name,volume,job);}
}
module.exports={phoneUpload};

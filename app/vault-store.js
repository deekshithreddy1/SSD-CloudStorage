'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {failure}=require('./vault-auth');
const chunkBytes=4*1024*1024;
const idOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function dir(parent,name,create=false){
  const p=path.join(parent,name);
  if(create){try{fs.mkdirSync(p);}catch(e){if(e.code!=='EEXIST')throw e;}}
  const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink())failure(409,'Unsafe vault directory.');
  return p;
}
function vault(volume,owner,create){return dir(dir(volume,'SSD Private',create),owner,create);}
async function read(req,max){
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>max)failure(413,'Request too large.');chunks.push(chunk);}
  return Buffer.concat(chunks,size);
}
function safeRead(p){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink())failure(409,'Invalid stored object.');return fs.readFileSync(p);}
function fileStore(){
  const jobs=new Map();
  function get(owner,volume,id){const j=jobs.get(id);if(!j||j.owner!==owner||j.volume!==volume)failure(404,'Transfer unavailable.');return j;}
  function discard(j){jobs.delete(j.id);try{for(const n of fs.readdirSync(j.temp))fs.unlinkSync(path.join(j.temp,n));fs.rmdirSync(j.temp);}catch{}}
  const timer=setInterval(()=>{for(const j of jobs.values())if(!j.busy&&Date.now()-j.time>1800000)discard(j);},60000);timer.unref();
  return {
    metadata(owner,volume,id){
      if(!idOK(id))failure(404,'Unknown file.');
      return safeRead(path.join(dir(vault(volume,owner,false),id),'meta'));
    },
    list(owner,volume){
      let root;try{root=vault(volume,owner,false);}catch(e){if(e.code==='ENOENT')return [];throw e;}
      return fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&idOK(e.name)).map(e=>({id:e.name,meta:safeRead(path.join(dir(root,e.name),'meta')).toString('base64')}));
    },
    start(owner,volume){const root=vault(volume,owner,true);const id=crypto.randomUUID();const temp=dir(root,'.incoming-'+id,true);
      jobs.set(id,{id,owner,volume,root,temp,count:0,time:Date.now(),busy:false});return id;},
    async put(owner,volume,id,index,req){const j=get(owner,volume,id);if(j.busy||index!==j.count)failure(409,'Unexpected chunk.');j.busy=true;
      try{const b=await read(req,chunkBytes+16);if(b.length<16)failure(400,'Invalid encrypted chunk.');
        fs.writeFileSync(path.join(j.temp,String(index)),b,{flag:'wx',flush:true});j.count++;j.time=Date.now();
      }finally{j.busy=false;}},
    finish(owner,volume,id,record){const j=get(owner,volume,id);
      if(j.busy||!idOK(record.id)||record.count!==j.count||j.count<1||typeof record.meta!=='string'||record.meta.length>16000)failure(400,'Incomplete backup.');
      fs.writeFileSync(path.join(j.temp,'meta'),Buffer.from(record.meta,'base64'),{flush:true});
      const dest=path.join(j.root,record.id);
      if(fs.existsSync(dest)){dir(j.root,record.id);discard(j);return {duplicate:true};}
      fs.renameSync(j.temp,dest);jobs.delete(id);return {duplicate:false};},
    cancel(owner,volume,id){const j=get(owner,volume,id);if(!j.busy)discard(j);},
    chunk(owner,volume,id,index){if(!idOK(id)||!Number.isSafeInteger(index)||index<0)failure(404,'Unknown file.');
      return safeRead(path.join(dir(vault(volume,owner,false),id),String(index)));}
  };
}
module.exports={fileStore,read,chunkBytes};

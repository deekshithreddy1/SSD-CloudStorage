'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { chunkBytes } = require('./vault-store');
const { failure } = require('./vault-auth');

const types = new Map(Object.entries({
 jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp',
 heic:'image/heic', heif:'image/heif', avif:'image/avif', bmp:'image/bmp',
 mp4:'video/mp4', m4v:'video/mp4', mov:'video/quicktime', webm:'video/webm', ogv:'video/ogg'
}));
function decrypt(bytes,key,iv,aad) {
 const decipher=crypto.createDecipheriv('aes-256-gcm',key,iv);
 decipher.setAAD(Buffer.from(aad));decipher.setAuthTag(bytes.subarray(-16));
 return Buffer.concat([decipher.update(bytes.subarray(0,-16)),decipher.final()]);
}
function byteRange(header,size) {
 if(header===undefined)return [0,size-1];
 const match=/^bytes=(\d*)-(\d*)$/.exec(header);
 if(!match||(!match[1]&&!match[2])||!size)return null;
 const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
 const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=end?[start,end]:null;
}
async function preview(req,res,profile,volume,id,store,authorized) {
 const derive=(purpose,salt)=>crypto.hkdfSync('sha256',profile.key,salt,Buffer.from('ssd-library-v1/'+profile.name+'/'+purpose),32);
 const meta=store.metadata(profile.name,volume,id);
 const info=JSON.parse(decrypt(meta.subarray(12),derive('metadata',Buffer.alloc(32)),meta.subarray(0,12),id));
 const type=types.get(path.extname(info.name).slice(1).toLowerCase());
 if(!type)failure(415,'Use Download to open this format.');
 if(!Number.isSafeInteger(info.size)||info.size<0||info.count!==Math.max(1,Math.ceil(info.size/chunkBytes)))failure(409,'Incomplete file.');
 res.setHeader('Accept-Ranges','bytes');
 const range=byteRange(req.headers.range,info.size);
 if(!range){res.writeHead(416,{'Content-Range':'bytes */'+info.size});return res.end();}
 const [start,end]=range,key=derive('file',Buffer.from(info.salt,'base64'));
 res.setHeader('Content-Type',type);res.setHeader('Content-Length',end-start+1);
 if(req.headers.range){res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+info.size);}
 if(req.method==='HEAD'||!info.size)return res.end();
 async function* bytes(){
  for(let i=Math.floor(start/chunkBytes);i<=Math.floor(end/chunkBytes);i++){
   if(!authorized())throw Error('Session expired.');
   const iv=Buffer.alloc(12);iv.writeUInt32BE(i,8);
   const plain=decrypt(store.chunk(profile.name,volume,id,i),key,iv,info.aad||id);
   if(plain.length!==Math.min(chunkBytes,info.size-i*chunkBytes))throw Error('Incomplete chunk.');
   yield plain.subarray(Math.max(0,start-i*chunkBytes),Math.min(plain.length,end-i*chunkBytes+1));
  }
 }
 try{await pipeline(Readable.from(bytes()),res);}catch(e){if(!res.destroyed)throw e;}
}
module.exports={preview,byteRange};

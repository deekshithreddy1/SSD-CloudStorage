'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const formats = {
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', heic:'image/heic', heif:'image/heif', gif:'image/gif', webp:'image/webp',
  mov:'video/quicktime', mp4:'video/mp4', m4v:'video/mp4', webm:'video/webm', mkv:'video/x-matroska',
  pdf:'application/pdf', txt:'text/plain', csv:'text/csv', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt:'application/vnd.ms-powerpoint',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation', pages:'application/octet-stream', numbers:'application/octet-stream', key:'application/octet-stream', zip:'application/zip'
};
function mime(name) {const ext=path.extname(name).slice(1).toLowerCase();return Object.hasOwn(formats,ext) ? formats[ext] : null;}
function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 180 && !/[<>:"/\\|?*\x00-\x1f]/.test(name) &&
    !/^[.]|[. ]$|^(con|prn|aux|nul|com[1-9]|lpt[1-9])([.]|$)/i.test(name) && Boolean(mime(name));
}
function checkedDirectory(dir, create) {
  if (create) {try { fs.mkdirSync(dir); } catch (error) {if(error.code !== 'EEXIST') throw error;}}
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('SSD Library must be a folder on the selected drive.');
  return dir;
}
function folder(volume,create,owner) {
  const root=checkedDirectory(path.join(volume,'SSD Library'),create);
  return owner ? checkedDirectory(path.join(root,owner),create) : root;
}
const pending = new Set();
async function upload(req, res, volume, online, owner) {
  let name;
  try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch {}
  if (!validName(name)) {res.writeHead(415);return res.end('Choose a supported document, photo or video with a Windows-compatible filename.');}
  const dir = folder(volume,true,owner);
  const temp = path.join(dir,'.upload-'+crypto.randomUUID());
  const output = fs.createWriteStream(temp,{flags:'wx',flush:true});
  let owned = false;
  output.once('open',()=>{owned=true;});
  try {
    await pipeline(req,output);
    if (!req.complete || !online()) throw Error('Drive disconnected or upload interrupted.');
    const stat = fs.statSync(temp);
    if (!stat.size || (req.headers['content-length'] && stat.size !== Number(req.headers['content-length']))) throw Error('Incomplete file.');
    const ext=path.extname(name), stem=name.slice(0,-ext.length);
    // Reserve the destination exclusively. Windows rename replaces our own empty reservation.
    for (let i=1; ;i++) {
      const saved=i===1?name:stem+' ('+i+')'+ext, dest=path.join(dir,saved);
      let reservation;
      try {reservation=fs.openSync(dest,'wx');} catch(error){if(error.code==='EEXIST')continue;throw error;}
      fs.closeSync(reservation);
      pending.add(dest);
      try {fs.renameSync(temp,dest);} catch(error){try{fs.unlinkSync(dest);}catch{} throw error;}
      finally {pending.delete(dest);}
      res.writeHead(201,{'Content-Type':'application/json'});
      return res.end(JSON.stringify({name:saved,bytes:stat.size}));
    }
  } finally {if(owned){try{fs.unlinkSync(temp);}catch{}}}
}
function list(volume,owner) {
  let dir;
  try {dir=folder(volume,false,owner);} catch(e){if(e.code==='ENOENT')return [];throw e;}
  return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&validName(e.name)&&!pending.has(path.join(dir,e.name)))
    .map(e=>{const s=fs.statSync(path.join(dir,e.name));return {name:e.name,size:s.size,time:s.mtimeMs,type:mime(e.name)};}).sort((a,b)=>b.time-a.time);
}
function download(req,res,volume,name,owner) {
  if(!validName(name)){res.writeHead(404);return res.end();}
  const file=path.join(folder(volume,false,owner),name);
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||pending.has(file)){res.writeHead(404);return res.end();}
  let start=0,end=stat.size-1;
  if(req.headers.range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if(m){start=m[1]?Number(m[1]):Math.max(0,stat.size-Number(m[2]));end=m[1]&&m[2]?Math.min(end,Number(m[2])):end;}
    if(!m||(!m[1]&&!m[2])||start>end){res.writeHead(416,{'Content-Range':'bytes */'+stat.size});return res.end();}
    res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+stat.size);
  }
  res.setHeader('Content-Type',mime(name));res.setHeader('Accept-Ranges','bytes');res.setHeader('Content-Length',end-start+1);
  if(req.method==='HEAD'||!stat.size)return res.end();
  const stream=fs.createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}
module.exports={upload,list,download};

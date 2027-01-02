'use strict';
const https=require('node:https');
const fs=require('node:fs');
const path=require('node:path');
const express=require('express');
const app=express();
const tls=name=>fs.readFileSync(path.resolve(process.env.LOCALAPPDATA,'FitPod/local-https',name+'.pem'));
const dist=path.resolve(__dirname,'../../../web-app/dist');
app.use((req,res,next)=>{
  if(req.headers.host!=='localhost:5397'||(req.headers.origin&&req.headers.origin!=='https://localhost:5397'))return res.sendStatus(403);
  res.set('Content-Security-Policy',"connect-src 'self'; form-action 'self'; frame-ancestors 'none'");
  next();
});
app.use('/api',(req,res)=>{
  const upstream=https.request({host:'127.0.0.1',port:5297,servername:'localhost',ca:tls('ca'),
    path:req.originalUrl,method:req.method,headers:{...req.headers,host:'localhost:5297'}},reply=>{
      res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);
    });
  upstream.on('error',()=>res.sendStatus(502));
  req.pipe(upstream);
});
app.use(express.static(dist));
app.use((req,res)=>res.sendFile(path.join(dist,'index.html')));
const server=https.createServer({cert:tls('localhost'),key:tls('localhost-key')},app);
server.listen(5397,'127.0.0.1',()=>{
  console.log('Isolated Web ready');
  require('./shutdown.cjs')('Web').then(()=>server.close());
});

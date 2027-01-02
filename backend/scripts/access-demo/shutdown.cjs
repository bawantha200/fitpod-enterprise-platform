'use strict';
// Only this directory's rehearsal processes observe these non-secret stop markers.
const fs=require('node:fs');
module.exports=name=>{
  const path=name+'.stop';
  const value=()=>fs.existsSync(path)?fs.readFileSync(path,'utf8'):'';
  const original=value();
  return new Promise(resolve=>{
    function stop(){clearInterval(timer);resolve();}
    const timer=setInterval(()=>{if(value()!==original)stop();},500);
    timer.unref();
    for(const signal of ['SIGINT','SIGTERM','SIGBREAK'])process.once(signal,stop);
  });
};

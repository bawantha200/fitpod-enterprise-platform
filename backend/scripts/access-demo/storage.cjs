'use strict';
const crypto=require('node:crypto');
const v8=require('node:v8');
const fs=require('node:fs');
module.exports=function storage(filename,secret){
  const key=Buffer.from(secret,'hex');
  if(key.length!==32)throw Error();
  return {
    load(){
      if(!fs.existsSync(filename))return null;
      const bytes=fs.readFileSync(filename);
      const reader=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
      reader.setAuthTag(bytes.subarray(12,28));
      return v8.deserialize(Buffer.concat([reader.update(bytes.subarray(28)),reader.final()]));
    },
    save(state){
      const iv=crypto.randomBytes(12);
      const writer=crypto.createCipheriv('aes-256-gcm',key,iv);
      const payload=Buffer.concat([writer.update(v8.serialize(state)),writer.final()]);
      const tmp=filename+'.'+crypto.randomUUID();
      fs.writeFileSync(tmp,Buffer.concat([iv,writer.getAuthTag(),payload]),{flag:'wx',flush:true});
      fs.renameSync(tmp,filename);
    },
  };
};

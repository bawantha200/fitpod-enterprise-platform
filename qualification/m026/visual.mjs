import {registerHooks} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
globalThis.week07=JSON.parse(fs.readFileSync(new URL('./calendar.json',import.meta.url)));
globalThis.capture07=async(send,evaluate)=>{
 await evaluate('document.querySelector(\'[aria-label="Scrollable week schedule"]\').firstElementChild.children[2].scrollIntoView({block:"center",inline:"start"})');
 await new Promise(resolve=>setTimeout(resolve,500));
 const {data}=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(new URL('./mixed.png',import.meta.url),Buffer.from(data,'base64'));
};
registerHooks({load(url,context,next){
 const result=next(url,context);
 if(!/\/(adminSession.browser|adminBookingBrowser)\.mjs$/.test(url)) return result;
 let source=Buffer.from(result.source).toString();
 function inject(a,b){assert.equal(source.split(a).length,2);source=source.replace(a,b);}
 inject('checkBookingBrowser({ evaluate,','checkBookingBrowser({ send, evaluate,');
 if(url.endsWith('adminBookingBrowser.mjs')){
  inject('observed.calendars.push(query);',"observed.calendars.push(query); if(query.view==='week') return globalThis.week07;");
  inject("'Week calendar did not render');","'Week calendar did not render'); await globalThis.capture07(send,evaluate);");
 }
 return {...result,source};
}});
await import('../../web-app/tests/adminSession.browser.mjs');

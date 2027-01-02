import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter,Route,Routes} from 'react-router-dom';
import AdminSessionProvider from '/src/admin/auth/AdminSessionProvider.jsx';
import {getAdminRoutes} from '/src/admin/routes.jsx';
import CustomerLayout from '/src/customer/layout/CustomerLayout.jsx';
import Wallet from '/src/customer/features/wallet/views/pages/WalletPage.jsx';
import '/src/index.css';
import api from '/src/shared/services/api/apiClient.js';
api.defaults.baseURL='/api';

const wait=async check=>{
  for(let i=0;i<500;i++){
    const value=check();
    if(value)return value;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error();
};
const set=(input,value)=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
  input.dispatchEvent(new Event('input',{bubbles:true}));
};
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text));
window.checkWallet=async ({emails,password,wallet,round})=>{
  let stage='customer login';
  try{
    const response=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:emails.customer,password})});
    const {token,user}= (await response.json()).data;
    localStorage.setItem('fitpod_user',JSON.stringify({id:user.id,userType:user.userType,name:user.name}));
    if(!token)throw Error();
    localStorage.setItem('fitpod_token',token);
    const denied=async bearer=>fetch('/api/admin/wallets/'+wallet+'/status',{method:'PATCH',
      headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},
      body:JSON.stringify({status:'INACTIVE',reason:'REVIEW',expectedCount:round,correlation:crypto.randomUUID()})});
    const payments=(access,path='')=>fetch('/api/admin/payments'+path,{
      headers:access?{Authorization:'Bearer '+access}:{}});
    for(const bearer of [null,token])if(![401,403].includes((await payments(bearer)).status))throw Error();
    stage='denials';
    for(const bearer of [null,token])if(![401,403].includes((await denied(bearer)).status))throw Error();
    const root=createRoot(document.querySelector('#root'));
    const view=async status=>{
      stage='customer '+status;
      root.render(<MemoryRouter initialEntries={['/wallet']}><Routes><Route element={<CustomerLayout/>}>
        <Route path="/wallet" element={<Wallet/>}/></Route></Routes></MemoryRouter>);
      const detail=await wait(()=>[...document.querySelectorAll('.portal-wallet summary')].find(s=>s.textContent==='Wallet details'));
      detail.click();
      await wait(()=>document.body.innerText.includes('Status: '+status)&&document.body.innerText.includes('98.25'));
    };
    await view(round?'INACTIVE':'ACTIVE');
    stage='customer top-up details';
    const topup=async (id,access=token)=>fetch('/api/wallet/topups/'+id,{headers:access?{Authorization:'Bearer '+access}:{}});
    if((await topup('WTEST-1',null)).status!==401)throw Error();
    const evidence=(await (await topup('WTEST-1')).json()).data;
    if(evidence?.verification!=='review'||evidence.creditConfirmed||evidence.status!=='pending'||
      /LATE_SUCCESS|CHARGEBACK|request_key|requestKey|password|secret|token/i.test(JSON.stringify(evidence)))throw Error();
    const posted=(await (await topup('WB-261229-ABCDEF')).json()).data;
    if(posted?.status!=='paid'||posted.newBalance!==98.25||!posted.transactionId||!posted.creditConfirmed)throw Error();
    if(!round){
      stage='customer receipt';
      (await wait(()=>button('Wallet top-up'))).click();
      (await wait(()=>button('View payment details'))).click();
      await wait(()=>document.body.innerText.includes('Wallet credit confirmed')&&
        document.body.innerText.includes(posted.transactionId));
      window.paymentStage='customer';
      await wait(()=>window.paymentStage==='checked');
    }
    stage='portal login';
    root.render(<MemoryRouter key="admin" initialEntries={['/admin/wallets']}><Routes>
      <Route element={<AdminSessionProvider/>}>{getAdminRoutes()}</Route>
    </Routes></MemoryRouter>);
    set(await wait(()=>document.getElementById('admin-email')),emails.admin);
    set(document.getElementById('admin-password'),password);
    document.querySelector('button[type=submit]').click();
    if(!round){
      stage='payment navigation';
      (await wait(()=>document.querySelector('a[href="/admin/payments"]'))).click();
      stage='payment page mount';
      const root=await wait(()=>document.querySelector('[data-payment-workspace]'));
      const form=root.querySelector('form');
      const rows=()=>root.querySelectorAll('[data-payment-row]');
      const has=text=>root.innerText.includes(text);
      const search=value=>{set(form.elements.search,value);form.requestSubmit();};
      const choice=(key,value)=>{
        const input=form.elements[key];
        input.value=value;
        input.dispatchEvent(new Event('change',{bubbles:true}));
      };
      stage='initial payment read';
      await wait(()=>rows().length===20);
      stage='payment pagination';
      button('Next').click();
      await wait(()=>has('Page 2')&&rows().length===8);
      button('Previous').click();
      await wait(()=>has('Page 1'));
      stage='payment loading';
      search('Wallet Fixture');
      await wait(()=>has('Loading payment records'));
      await wait(()=>rows().length===20);
      stage='payment retry';
      search('simulate unavailable');
      (await wait(()=>button('Retry'))).click();
      await wait(()=>has('No matching payments'));
      stage='payment filters';
      choice('module','TOPUP');choice('method','PAYHERE');choice('status','FAILED');
      set(form.elements.from,'2027-01-01');set(form.elements.to,'2027-01-01');
      search('GATEWAY-ONE');
      await wait(()=>rows().length===1 && has('Review required') && has('WTEST-1'));
      window.paymentStage='list';
      await wait(()=>window.paymentStage==='checked');
      stage='payment details';
      rows()[0].click();
      await wait(()=>has('Late success')&&has('Payment details')&&has('GATEWAY-ONE'));
      window.paymentStage='details';
      await wait(()=>window.paymentStage==='checked');
      button('Back to payments').click();
      await wait(()=>rows().length===1);
      button('Clear').click();
      await wait(()=>rows().length===20);
      search('C-REF');
      await wait(()=>rows().length===1 && has('REFUND PROCESSED'));
      stage='Booking card refund details';
      search('B-CARD-REF');
      await wait(()=>rows().length===1 && has('B-CARD-REF'));
      rows()[0].click();
      await wait(()=>has('Original payment method') && has('REFUND PENDING') && has('12345') && has('Review required'));
      button('Back to payments').click();
    }
    stage='navigation';
    (await wait(()=>document.querySelector('a[href="/admin/wallets"]'))).click();
    stage='directory';
    set(await wait(()=>document.querySelector('input[type=search]')),'Wallet Fixture');
    button('Search').click();
    await new Promise(r=>setTimeout(r,400));
    (await wait(()=>button('Wallet Fixture'))).click();
    stage='history';
    (await wait(()=>[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('Wallet top-up')))).click();
    await wait(()=>document.body.innerText.includes('Transaction'));
    stage='reason';
    button(round?'Activate Wallet':'Deactivate Wallet').click();
    const reason=await wait(()=>document.querySelector('dialog select'));
    if(!button('Confirm change').disabled)throw Error();
    reason.value='REVIEW';
    reason.dispatchEvent(new Event('change',{bubbles:true}));
    const submit=await wait(()=>!button('Confirm change')?.disabled&&button('Confirm change'));
    submit.click();submit.click();
    stage='refresh';
    await wait(()=>button(round?'Deactivate Wallet':'Activate Wallet')&&document.body.innerText.includes('Wallet status updated'));
    const audit=await wait(()=>[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('Wallet status history')));
    audit.click();
    await wait(()=>document.body.innerText.includes('Correlation'));
    await view(round?'ACTIVE':'INACTIVE');
    stage='session denials';
    const sessionHeaders={'X-FitPod-Staff-Request':'browser-v1'};
    const end=async sessionRef=>{
      const reply=await fetch('/api/admin/auth/logout',{method:'POST',headers:{...sessionHeaders,'X-FitPod-Session-Ref':sessionRef}});
      if(reply.status!==204)throw Error();
    };
    const current=await fetch('/api/admin/auth/session',{headers:sessionHeaders});
    await end((await current.json()).data.sessionRef);
    const signIn=async email=>fetch('/api/admin/auth/login',{
      method:'POST',headers:{...sessionHeaders,'Content-Type':'application/json'},
      body:JSON.stringify({email,password})});
    const list=async access=>fetch('/api/admin/wallets',{headers:{Authorization:'Bearer '+access}});
    if((await signIn(emails.combined)).status!==401)throw Error();
    stage='system denial';
    const system=(await (await signIn(emails.system)).json()).data;
    if(system?.user?.role!=='SYSTEM_ADMIN'||(await list(system.accessToken)).status!==403||
      (await denied(system.accessToken)).status!==403)throw Error();
    if((await payments(system.accessToken)).status!==403)throw Error();
    await end(system.sessionRef);
    stage='session revocation';
    const admin=(await (await signIn(emails.admin)).json()).data;
    if(admin?.user?.role!=='SUPER_ADMIN'||!(await list(admin.accessToken)).ok)throw Error();
    stage='payment direct API';
    const access=admin.accessToken;
    for(const path of ['?limit=51','?status=INVALID','?from=2027-02-30','?method=bad',
      '?search=a&search=b','?search='+'a'.repeat(121),'?cursor=bad','/invalid']){
      if((await payments(access,path)).status!==400)throw Error();
    }
    const page=await (await payments(access,'?search='+encodeURIComponent(emails.customer))).json();
    if(page.data.items.length!==20)throw Error();
    const detail=await (await payments(access,'/'+page.data.items[0].id)).json();
    if(!detail.success||/password|token|request_key|requestKey|secret|cvv|card_number/i.test(JSON.stringify(detail)))throw Error();
    if((await payments(access,'/'+crypto.randomUUID())).status!==404)throw Error();
    await end(admin.sessionRef);
    if((await payments(access)).status!==401)throw Error();
    if(![401,403].includes((await denied(admin.accessToken)).status))throw Error();
    return 'PASS';
  }catch{return stage;}finally{window.paymentStage='done';}
};

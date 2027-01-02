import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter,Outlet,Route,Routes} from 'react-router-dom';
import {AdminSessionContext} from '/src/admin/auth/adminSessionContext.js';
import Admin from '/src/admin/features/wallet-management/WalletManagementPage.jsx';
import Wallet from '/src/customer/features/wallet/views/pages/WalletPage.jsx';
import '/src/index.css';
import '/src/customer/layout/customer.css';
import '/src/customer/layout/mobile.css';
import api from '/src/shared/services/api/apiClient.js';
api.defaults.baseURL='/api';

const mount=createRoot(document.querySelector('#root'));
const wait=async check=>{
  for(let n=0;n<150;n++){
    const found=check();
    if(found)return found;
    await new Promise(resolve=>setTimeout(resolve,35));
  }
  throw Error();
};
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text));
const customer=mobile=>mount.render(<MemoryRouter key={String(mobile)} initialEntries={['/wallet']}>
  <Routes><Route element={<Outlet context={{mobile,name:'Fixture'}}/>}>
    <Route path="/wallet" element={<Wallet/>}/>
  </Route></Routes>
</MemoryRouter>);
window.widthCheck=async width=>{
  customer(width<768);
  await wait(()=>innerWidth===width&&!!document.querySelector('.phone-wallet')===(width<768));
  await wait(()=>document.body.innerText.includes('98.25') && document.querySelector('[aria-expanded]'));
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  return document.documentElement.scrollWidth-document.documentElement.clientWidth;
};
window.checkWallet=async password=>{
  let stage='customer login';
  let changes=0;
  try {
    const login=async account=>{
      const res=await fetch(account==='admin'?'/api/admin/auth/login':'/api/auth/login',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:account+'@example.org',password})});
      if(!res.ok){stage+=' '+res.status;throw Error();}
      return (await res.json()).data;
    };
    const {token}=await login('customer');
    localStorage.setItem('fitpod_token',token);
    stage='admin login';
    const {accessToken,user}=await login('admin');
    const request=async ({path,params={},method='GET',data,signal})=>{
      if(method==='PATCH')changes++;
      const result=await fetch('/api/admin'+path+'?'+new URLSearchParams(params),{
        signal,method,body:JSON.stringify(data),headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'}});
      if(!result.ok){stage+=' '+result.status;throw Error();}
      return {data:await result.json()};
    };
    const context={snapshot:{user:{...user,permissions:['admin.portal.access','admin.portal.full_access','admin.wallets.read','admin.wallets.update','admin.audit_logs.read']}},session:{request}};
    async function transition(action,next){
      stage=action+' list';
      mount.render(<AdminSessionContext.Provider value={context}><Admin/></AdminSessionContext.Provider>);
      const filter=await wait(()=>document.querySelector('select'));
      filter.value=action==='Activate Wallet'?'INACTIVE':'ACTIVE';
      filter.dispatchEvent(new Event('change',{bubbles:true}));
      await wait(()=>button('Wallet Fixture'));
      const search=document.querySelector('input[type=search]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'Wallet Fixture');
      search.dispatchEvent(new Event('input',{bubbles:true}));
      button('Search').click();
      await new Promise(resolve=>setTimeout(resolve,400));
      (await wait(()=>button('Wallet Fixture'))).click();
      stage=action+' details';
      (await wait(()=>document.querySelector('details summary')&&button(action))).click();
      stage=action+' reason';
      const reason=await wait(()=>document.querySelector('dialog select'));
      if(!button('Confirm change').disabled)throw Error();
      reason.value='REVIEW';
      reason.dispatchEvent(new Event('change',{bubbles:true}));
      const submit=await wait(()=>!button('Confirm change')?.disabled&&button('Confirm change'));
      submit.click();submit.click();
      stage=action+' refresh';
      await wait(()=>button(next)&&document.body.innerText.includes('Wallet status updated'));
      stage=action+' audit and history';
      await wait(()=>document.querySelectorAll('details').length>1);
      document.querySelectorAll('summary').forEach(s=>s.click());
      await wait(()=>document.body.innerText.includes('Correlation')&&document.body.innerText.includes('Transaction'));
    }
    async function verify(inactive){
      stage='customer '+(inactive?'inactive':'active');
      customer(false);
      const details=await wait(()=>[...document.querySelectorAll('summary')].find(s=>s.textContent==='Wallet details'));
      stage+=' status';
      details.click();
      await wait(()=>document.body.innerText.includes('Status: '+(inactive?'INACTIVE':'ACTIVE'))&&document.body.innerText.includes('98.25'));
      stage+=' funding';
      if(document.querySelector('button[type=submit]')?.disabled!==inactive)throw Error();
      stage='customer ledger';
      (await wait(()=>document.querySelector('button[aria-expanded]'))).click();
      await wait(()=>document.querySelector('button[aria-expanded=true]'));
    }
    await verify(true);
    await transition('Activate Wallet','Deactivate Wallet');
    await verify(false);
    await transition('Deactivate Wallet','Activate Wallet');
    await verify(true);
    await transition('Activate Wallet','Deactivate Wallet');
    await verify(false);
    return changes===3?'PASS':'duplicate';
  } catch {return stage;}
};

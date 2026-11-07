import {boot,api,fb,fbOK,C,esc,icon} from "/js/shared.js";
const {me,main}=await boot({open:true});
const s={mode:"in",name:"",email:"",err:""};
const shell=h=>main.innerHTML=`<div class="min-h-[calc(100vh-5rem)] flex items-center justify-center px-4 py-10"><div class="${C.card} w-full max-w-lg space-y-5 sm:p-10 shadow-xl">${h}</div></div>`;
const field=(id,l,t,x="")=>`<div><label for="${id}" class="${C.lbl}">${l}</label><input id="${id}" type="${t}" class="${C.inp}" required ${x}></div>`;
const head=(t,p)=>`<div class="text-center space-y-2"><span class="${C.tag} bg-secondary-container/20 text-secondary">${icon("badge",16)} Librarian area</span><h1 class="font-headline-lg-mobile text-headline-lg-mobile text-primary">${t}</h1><p class="font-body-sm text-body-sm text-on-surface-variant">${p}</p></div>`;
const form=()=>shell(head(s.mode==="in"?"Librarian sign in":"Request librarian access",s.mode==="in"?"For approved BookBridge librarians only.":"Create an account. An approver is emailed to decide, and you can sign in once you are approved and your email is verified.")+`${fbOK?"":`<p class="p-3 rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">Firebase isn’t configured yet. Add the FIREBASE_ values to .env and restart.</p>`}<form id="f" class="space-y-4">${s.mode==="up"?field("name","Full name","text",`value="${esc(s.name)}"`):""}${field("email","Email address","email",`value="${esc(s.email)}"`)}${field("pw","Password","password",'minlength="6"')}${s.mode==="in"?`<button type="button" id="forgot" class="font-label-md text-label-md text-secondary hover:underline">Forgot password?</button>`:""}<p role="alert" class="font-body-sm text-body-sm text-error">${esc(s.err)}</p><button class="${C.btn} w-full h-12">${s.mode==="in"?"Sign in":"Send my request"}</button></form><p class="text-center font-body-sm text-body-sm text-on-surface-variant">${s.mode==="in"?"Need access?":"Already approved?"} <button id="swap" class="font-label-lg text-label-lg text-secondary underline">${s.mode==="in"?"Request librarian access":"Sign in"}</button></p>`);
function notice(m){const b=(a,l,c=C.btn2)=>`<button data-a="${a}" class="${c} w-full">${l}</button>`;
  const t=m.role==="admin"?"You are a librarian, but your email isn’t verified yet. Click the link we emailed you, then sign in again.":m.admin_request==="Pending"?"Your librarian request is waiting for approval. You’ll get an email when it’s decided.":m.admin_request==="Rejected"?"Your last librarian request was declined.":"This account isn’t a librarian account.";
  shell(head("Librarian area",t)+`<div class="space-y-2">${m.role==="admin"?b("resend","Resend verification email"):(m.admin_request==="Pending"?"":b("req","Request librarian access",C.btn))}${b("out","Sign out")}</div>`)}
const check=m=>{if(m.role==="admin"&&m.email_verified)location.href="/admin/index.html";else notice(m)};
const msg=e=>({"auth/invalid-credential":"Email or password is incorrect.","auth/email-already-in-use":"That email already has an account. Choose Sign in, then request access.","auth/weak-password":"Choose a password with at least 6 characters.","auth/invalid-email":"Enter a valid email address.","auth/too-many-requests":"Too many attempts. Please wait a minute and try again."}[e.code]||e.message||"Something went wrong.");
const keep=()=>{const g=i=>document.getElementById(i);if(g("name"))s.name=g("name").value;if(g("email"))s.email=g("email").value};
main.addEventListener("click",async e=>{const t=e.target.closest("button");if(!t)return;
  if(t.id==="swap"){keep();s.mode=s.mode==="in"?"up":"in";s.err="";form()}
  if(t.id==="forgot"){keep();if(!s.email){s.err="Type your email first, then tap Forgot password.";form();return}try{await fb.reset(s.email);alert("Password reset email sent. Check your inbox.")}catch(er){s.err=msg(er);form()}}
  if(t.dataset.a==="out"){await fb.out();location.reload()}
  if(t.dataset.a==="resend"){try{await fb.verify();alert("Verification email sent.")}catch(er){alert("Please wait a minute before asking again.")}}
  if(t.dataset.a==="req"){try{await api("/admin-requests","POST");check(await api("/me"))}catch(er){alert(er.message)}}});
main.addEventListener("submit",async e=>{e.preventDefault();keep();const pw=document.getElementById("pw").value;
  try{if(s.mode==="up")await fb.signUp(s.email,pw,s.name);else await fb.signIn(s.email,pw);
    await api("/auth/sync","POST",{name:s.name,wantsAdmin:s.mode==="up"?"admin":""});check(await api("/me"))}catch(er){s.err=msg(er);form()}});
if(me)check(me);else form();

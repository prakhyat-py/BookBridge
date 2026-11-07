const FS={"display-lg-mobile":[30,36,-0.025,800],"label-md":[12,16,0.03,600],"title-md":[18,26,-0.005,600],"display-lg":[40,48,-0.03,800],"label-lg":[14,20,0.02,600],"headline-lg-mobile":[24,32,-0.015,700],"headline-md":[24,32,-0.015,600],"body-sm":[13,20,0.01,400],"title-sm":[16,24,0,600],"label-sm":[11,14,0.04,700],"headline-sm":[20,28,-0.01,600],"headline-lg":[32,40,-0.02,700],"body-md":[15,24,0.005,400],"body-lg":[18,28,0,400]};
tailwind.config={darkMode:"class",theme:{extend:{colors:{"on-secondary-fixed":"#2f1500","surface-dim":"#cbdbf5","outline-variant":"#c5c6cd","on-background":"#0b1c30","on-primary-fixed-variant":"#3c475a","secondary":"#904d00","on-error":"#ffffff","primary-fixed-dim":"#bcc7de","inverse-primary":"#bcc7de","surface":"#f8f9ff","secondary-fixed":"#ffdcc3","primary":"#091426","background":"#f8f9ff","surface-container-high":"#dce9ff","on-tertiary-fixed":"#002114","tertiary-fixed":"#85f8c4","on-primary-container":"#8590a6","on-surface":"#0b1c30","surface-variant":"#d3e4fe","surface-container-highest":"#d3e4fe","error-container":"#ffdad6","on-secondary-container":"#663500","secondary-container":"#fe932c","on-error-container":"#93000a","tertiary":"#00190e","inverse-surface":"#213145","outline":"#75777d","surface-container":"#e5eeff","on-secondary-fixed-variant":"#6e3900","tertiary-fixed-dim":"#68dba9","error":"#ba1a1a","surface-container-lowest":"#ffffff","on-tertiary-container":"#24a375","surface-container-low":"#eff4ff","on-primary":"#ffffff","on-secondary":"#ffffff","primary-fixed":"#d8e3fb","on-tertiary-fixed-variant":"#005137","tertiary-container":"#00301f","on-surface-variant":"#45474c","primary-container":"#1e293b","secondary-fixed-dim":"#ffb77d"},borderRadius:{DEFAULT:"0.25rem",lg:"0.5rem",xl:"0.75rem",full:"9999px"},fontFamily:Object.fromEntries(Object.keys(FS).map(k=>[k,["Plus Jakarta Sans"]])),fontSize:Object.fromEntries(Object.entries(FS).map(([k,[s,l,t,w]])=>[k,[s+"px",{lineHeight:l+"px",letterSpacing:t+"em",fontWeight:String(w)}]]))}}};
for(const h of ["https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap","https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200"]){const l=document.createElement("link");l.rel="stylesheet";l.href=h;document.head.appendChild(l)}
document.head.insertAdjacentHTML("beforeend","<style>body{margin:0;font-family:'Plus Jakarta Sans',system-ui,sans-serif}</style>");

// ---- Firebase ----
const cfg=await fetch("/api/config").then(r=>r.json());
const fa=await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
const A=await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js");
export const fbOK=!!(cfg.firebase&&cfg.firebase.apiKey);
export const fbAuth=fbOK?A.getAuth(fa.initializeApp(cfg.firebase)):null;
const userReady=fbOK?new Promise(r=>A.onAuthStateChanged(fbAuth,r)):Promise.resolve(null);
export const fb={
  signIn:(e,p)=>A.signInWithEmailAndPassword(fbAuth,e,p),
  signUp:async(e,p,name)=>{const c=await A.createUserWithEmailAndPassword(fbAuth,e,p);await A.updateProfile(c.user,{displayName:name});await A.sendEmailVerification(c.user);return c},
  google:()=>A.signInWithPopup(fbAuth,new A.GoogleAuthProvider()),
  reset:e=>A.sendPasswordResetEmail(fbAuth,e),
  verify:()=>A.sendEmailVerification(fbAuth.currentUser),
  out:()=>A.signOut(fbAuth)};

// ---- helpers ----
export const $=(s,r=document)=>r.querySelector(s);
export const esc=t=>String(t??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export async function api(path,method="GET",body){
  const h={"Content-Type":"application/json"};
  if(fbAuth&&fbAuth.currentUser)h.Authorization="Bearer "+await fbAuth.currentUser.getIdToken();
  const r=await fetch("/api"+path,{method,headers:h,body:body?JSON.stringify(body):undefined});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||"Request failed");
  return j}
export function toast(m){const t=document.createElement("div");t.className="pointer-events-auto bg-primary text-on-primary px-4 py-3 rounded-xl shadow-xl font-body-sm text-body-sm max-w-sm";t.textContent=m;let c=$("#toasts");if(!c)return;c.appendChild(t);setTimeout(()=>t.remove(),4200)}
export const C={
  card:"bg-surface-container-lowest rounded-2xl shadow-sm p-6",
  btn:"px-4 py-2.5 rounded-lg bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-1.5",
  btn2:"px-4 py-2.5 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-colors inline-flex items-center justify-center gap-1.5",
  inp:"w-full h-11 px-4 rounded-xl bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:shadow-md outline-none transition-all",
  tag:"inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label-sm text-label-sm",
  lbl:"font-label-lg text-label-lg text-on-surface block mb-1.5"};
export const icon=(n,s=18)=>`<span class="material-symbols-outlined text-[${s}px]" aria-hidden="true">${n}</span>`;
export const hero=(badge,title,sub,right="")=>`<section class="w-full bg-surface-container-low px-6 lg:px-12 py-10"><div class="max-w-7xl mx-auto flex flex-col md:flex-row md:items-end justify-between gap-6"><div class="max-w-3xl space-y-2"><span class="${C.tag} bg-secondary-container/20 text-secondary">${badge}</span><h1 class="font-headline-lg-mobile md:font-display-lg text-headline-lg-mobile md:text-display-lg text-primary tracking-tight">${title}</h1><p class="font-body-lg text-body-lg text-on-surface-variant">${sub}</p></div>${right}</div></section>`;
export const wrap=h=>`<div class="max-w-7xl mx-auto px-6 lg:px-12 py-8 space-y-8">${h}</div>`;
export const empty=m=>`<p class="p-8 text-center text-on-surface-variant bg-surface-container-lowest rounded-2xl font-body-md text-body-md">${m}</p>`;
export const cover=(b,cls="w-24 h-32")=>b.cover_image?`<img src="${b.cover_image}" alt="Cover of ${esc(b.title)}" class="${cls} rounded-lg object-cover shadow-sm shrink-0">`:`<div aria-hidden="true" class="${cls} rounded-lg bg-primary-container text-on-primary-container flex items-center justify-center text-3xl font-bold shrink-0">${esc((b.title||"?")[0])}</div>`;
export const CATS=["Computer Science","Mathematics","Science","Literature","Languages","School Textbooks","Competitive Exams","General Knowledge"];
export const fmt=d=>d?new Date(String(d).slice(0,10)+"T00:00").toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}):"";
export const daysLeft=d=>Math.round((new Date(String(d).slice(0,10)+"T00:00")-new Date(new Date().toDateString()))/864e5);
export const km=(a,b,c,d)=>{const r=x=>x*Math.PI/180,A2=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 12742*Math.asin(Math.sqrt(A2))};
export const eta=k=>Math.max(1,Math.round(k*2.4));
export const shrink=file=>new Promise((ok,no)=>{const im=new Image(),u=URL.createObjectURL(file);im.onload=()=>{const s=Math.min(1,360/im.width),c=document.createElement("canvas");c.width=im.width*s;c.height=im.height*s;c.getContext("2d").drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);ok(c.toDataURL("image/jpeg",.78))};im.onerror=()=>no(new Error("That file isn’t a readable image."));im.src=u});

// ---- Google Maps, locked to Bengaluru ----
export const BLR={north:13.17,south:12.78,east:77.80,west:77.44};
let mp;export const loadMaps=()=>mp||(mp=(async()=>{if(!cfg.mapsKey)throw new Error("Google Maps is not set up yet. Add GOOGLE_MAPS_API_KEY to the server settings.");await new Promise((ok,no)=>{window.__gm=ok;const s=document.createElement("script");s.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(cfg.mapsKey)+"&callback=__gm";s.onerror=()=>no(new Error("Google Maps failed to load."));document.head.appendChild(s)})})().catch(e=>{mp=null;throw e}));
export const newMap=(el,o={})=>new google.maps.Map(el,{center:{lat:12.9716,lng:77.5946},zoom:11,minZoom:10,clickableIcons:false,restriction:{latLngBounds:BLR,strictBounds:true},mapTypeControl:false,streetViewControl:false,fullscreenControl:false,...o});

// ---- page shell: two sites, /... for members and /admin/... for librarians ----
export const SITE=location.pathname.startsWith("/admin")?"admin":"member";
const NAV={guest:[["/index.html","Catalogue"],["/centers.html","Centers"],["/login.html","Log in"]],member:[["/index.html","Catalogue"],["/donate.html","Donate & Track"],["/centers.html","Centers"],["/mybooks.html","My Books"],["/profile.html","Profile"]],admin:[["/admin/index.html","Librarian Desk"],["/admin/centers.html","Donation Centers"],["/admin/profile.html","Profile"]]};
const HOME=SITE==="admin"?"/admin/index.html":"/index.html",LOGIN=SITE==="admin"?"/admin/login.html":"/login.html";
export async function boot({need=null,open=false}={}){
  const u=await userReady;let me=null;
  if(u){try{me=await api("/me")}catch(e){}}
  const go=p=>{location.href=p;return new Promise(()=>{})};
  if(SITE==="admin"&&!open){if(!me||me.role!=="admin"||!me.email_verified)return go("/admin/login.html")}
  else if(need&&!me)return go(LOGIN);
  const here=location.pathname.endsWith("/")?location.pathname+"index.html":location.pathname;
  const nav=SITE==="admin"?(me?NAV.admin:[]):NAV[me?"member":"guest"];
  document.body.className="bg-background font-body-md text-on-surface antialiased";
  document.body.innerHTML=`<header class="fixed top-0 left-0 w-full z-50 bg-surface/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.04)]"><div class="h-20 max-w-7xl mx-auto px-4 lg:px-12 flex items-center justify-between gap-3"><a href="${HOME}" class="flex items-center gap-3 shrink-0"><span class="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center">${icon(SITE==="admin"?"badge":"local_library",22)}</span><span class="hidden sm:flex flex-col"><span class="font-title-sm text-title-sm text-primary leading-tight">BookBridge</span><span class="font-label-sm text-label-sm text-on-surface-variant leading-none">${SITE==="admin"?"Librarian area":"Bengaluru Public Library"}</span></span></a><nav class="flex items-center gap-1 overflow-x-auto min-w-0" aria-label="Main">${nav.map(([p,l])=>`<a href="${p}"${p===here?' aria-current="page"':""} class="px-3 py-2 rounded-lg whitespace-nowrap font-label-lg text-label-lg transition-colors ${p===here?"bg-primary-container text-on-primary-container font-bold shadow-sm":"text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"}">${l}</a>`).join("")}</nav>${me?`<div class="flex items-center gap-2 shrink-0"><div class="hidden md:flex flex-col text-right"><span class="font-label-md text-label-md text-on-surface leading-tight">${esc(me.name)}</span><span class="font-label-sm text-label-sm text-on-surface-variant leading-none">${me.role==="admin"?"Librarian":"Member"}</span></div><button id="logout" class="p-2 rounded-full text-on-surface-variant hover:bg-surface-container-high" aria-label="Log out">${icon("logout",22)}</button></div>`:""}</div></header><main class="w-full pt-20 bg-background min-h-screen">${me&&!me.email_verified?`<div class="bg-secondary-fixed text-on-secondary-fixed px-6 py-2 text-center font-body-sm text-body-sm">Please verify your email address (check your inbox). <button id="resend" class="underline font-bold">Resend email</button></div>`:""}<div id="page"></div></main><footer class="w-full bg-surface-container-low py-10"><div class="max-w-7xl mx-auto px-6 lg:px-12 font-body-sm text-body-sm text-on-surface-variant"><b class="text-primary">BookBridge Bengaluru</b> · A neighbourhood library network supporting UN SDG 4: Quality Education.</div></footer><div id="toasts" class="fixed bottom-6 right-6 z-50 flex flex-col gap-3 pointer-events-none"></div>`;
  $("#logout")?.addEventListener("click",async()=>{await fb.out();location.href=LOGIN});
  $("#resend")?.addEventListener("click",async()=>{try{await fb.verify();toast("Verification email sent.")}catch(e){toast("Please wait a minute before asking again.")}});
  return {me,main:$("#page")}}

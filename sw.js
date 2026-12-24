// 電波がなくても開けるようにするファイル。画面は新しいものを優先し、表紙は一度見たものを使い回す
const C='dokusho-v2',V='dokusho-covers',SHELL=['./','index.html','style.css','app.js','icon-180.png','manifest.webmanifest'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('dokusho-')&&x!==C&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),own=u.origin===location.origin&&u.pathname.startsWith(new URL('./',location).pathname),font=/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname),cover=/^books\.google\./.test(u.hostname)&&e.request.destination==='image';
 if(e.request.method!=='GET'||!(own||font||cover))return; // 本の情報を調べる通信には触らない
 e.respondWith((async()=>{
  const c=await caches.open(cover?V:C),old=await c.match(e.request,{ignoreSearch:own});
  if((font||cover)&&old)return old;
  const net=fetch(e.request,own?{cache:'no-cache'}:{}).then(r=>{if(r.ok||cover&&r.type==='opaque')c.put(e.request,r.clone()).catch(()=>{});return r});
  if(!old)return net;net.catch(()=>{});
  return Promise.race([net.then(r=>r.ok?r:old),new Promise(ok=>setTimeout(ok,2500,old))]).catch(()=>old);
 })());
});

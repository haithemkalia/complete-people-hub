const C='relooking-crm-v3',F=['./','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url);
 if(url.origin!==location.origin||url.pathname.startsWith('/api/')||url.pathname==='/app.html'||url.pathname==='/business-client.js'||url.pathname==='/crm-workflows.js')return;
 if(e.request.mode==='navigate'){
  e.respondWith(fetch(e.request).catch(()=>caches.match('./')));
  return;
 }
 e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(n=>{
  if(n.ok&&['image','manifest'].includes(e.request.destination)){const c=n.clone();caches.open(C).then(x=>x.put(e.request,c))}
  return n;
 })));
});

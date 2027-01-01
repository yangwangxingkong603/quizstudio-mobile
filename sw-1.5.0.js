const version='1.5.0';
const cacheName='quizstudio-offline-'+version;
const assets=['/quizstudio-mobile/','/quizstudio-mobile/manifest.webmanifest','/quizstudio-mobile/app.js','/quizstudio-mobile/style.css','/quizstudio-mobile/offline-api.mjs','/quizstudio-mobile/offline-store.mjs','/quizstudio-mobile/preferences.mjs','/quizstudio-mobile/updates.mjs','/quizstudio-mobile/ai-daily.mjs','/quizstudio-mobile/quizpack.mjs','/quizstudio-mobile/parser-core.mjs','/quizstudio-mobile/browser-parser.mjs','/quizstudio-mobile/icon-192.png','/quizstudio-mobile/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const check=await fetch('/quizstudio-mobile/version.json',{cache:'no-store'});
 if(!check.ok||(await check.json()).version!==version)throw Error('Incomplete release');
 const cache=await caches.open(cacheName);
 // Request reload bypasses HTTP cache without changing the URL used on subsequent offline reads.
 await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})));
})()));
self.addEventListener('message',event=>{
 if(event.data?.type==='QUIZSTUDIO_ACTIVATE')event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim();
 const previous=(await caches.keys()).filter(key=>key.startsWith('quizstudio-offline-')&&key!==cacheName).sort().reverse();
 // Keep one previous release while already-open clients finish their work.
 await Promise.all(previous.slice(1).map(key=>caches.delete(key)));
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==location.origin||!assets.includes(url.pathname))return;
 event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(url.pathname))||fetch(event.request)));
});

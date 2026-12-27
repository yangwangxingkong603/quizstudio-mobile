const name='quizstudio-offline-v4';
const assets=['/quizstudio-mobile/','/quizstudio-mobile/manifest.webmanifest','/quizstudio-mobile/app.js','/quizstudio-mobile/style.css','/quizstudio-mobile/offline-api.mjs','/quizstudio-mobile/offline-store.mjs','/quizstudio-mobile/quizpack.mjs','/quizstudio-mobile/parser-core.mjs','/quizstudio-mobile/browser-parser.mjs','/quizstudio-mobile/icon-192.png','/quizstudio-mobile/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(assets)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('quizstudio-offline-')&&k!==name).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||url.origin!==location.origin||!assets.includes(url.pathname))return;
 e.respondWith(caches.open(name).then(async cache=>(await cache.match(url.pathname))||fetch(e.request)));
});



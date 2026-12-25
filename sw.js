/* عمو شريمبو — Service Worker v49
   - الصفحات والـmanifest: network-first (مفيش كاش قديم للمنيو)
   - الأصول الثابتة (صور/أيقونات/خطوط): cache-first
   - أوفلاين: offline.html
   - طلبات Firestore/API وأي طلب خارج النطاق: لا تُخزَّن أبدًا
*/
const CACHE = "amu-shrimbo-v49";
const OFFLINE_URL = "offline.html";
const PRECACHE = [
  OFFLINE_URL,
  "manifest.json",
  "assets/logo.png?v=12",
  "assets/food.jpg?v=12",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/icon-maskable-512.png",
  "assets/icon-180.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // صفحة الأوفلاين أساسية: لو فشلت، يفشل التثبيت بدل ما يشتغل ناقص
      await cache.add(OFFLINE_URL);
      await Promise.allSettled(
        PRECACHE.filter((url) => url !== OFFLINE_URL).map((url) => cache.add(url))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => {
        if (self.registration.navigationPreload) {
          return self.registration.navigationPreload.enable().catch(() => {});
        }
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isDocumentRequest(request, url) {
  return request.mode === "navigate" ||
    request.destination === "document" ||
    url.pathname.endsWith("/") ||
    url.pathname.endsWith(".html");
}

function isStaticAsset(request, url) {
  if (["image", "style", "script", "font"].includes(request.destination)) return true;
  return /\.(?:png|jpe?g|gif|webp|svg|ico|css|js|woff2?|ttf)$/i.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // أي طلب خارج النطاق (Firestore / Google APIs / عدّادات / واتساب) يمر مباشرة ولا يُخزَّن
  if (url.origin !== self.location.origin) return;

  // حماية إضافية: أي مسار API أو Firestore داخل النطاق لا يُخزَّن
  if (/\/(?:api|firestore)(?:\/|$)/i.test(url.pathname)) return;

  // لا نخزّن ملف الـSW نفسه
  if (url.pathname.endsWith("/sw.js") || url.pathname === "/sw.js") return;

  // الصفحات: network-first دائمًا، والأوفلاين يروح لصفحة offline.html
  // (لا نعرض نسخة منيو مخزّنة قديمة)
  if (isDocumentRequest(request, url)) {
    event.respondWith((async () => {
      try {
        // فشل الـpreload وحده لا يعني انقطاع النت: جرّب الشبكة بعده قبل صفحة الأوفلاين
        let preload = null;
        try {
          // مهلة للـpreload: في WebView أندرويد ممكن يعلّق من غير ما يفشل،
          // وساعتها التنقّل كله بيقف على شاشة فاضية. بعد 2.5 ثانية نروح للشبكة.
          preload = event.preloadResponse ? await Promise.race([
            event.preloadResponse,
            new Promise((resolve) => setTimeout(() => resolve(null), 2500))
          ]) : null;
        } catch (e) { preload = null; }
        if (preload) return preload;
        return await fetch(request);
      } catch (err) {
        const offline = await caches.match(OFFLINE_URL, { ignoreSearch: true });
        if (offline) return offline;
        throw err;
      }
    })());
    return;
  }

  // الـmanifest: network-first مع تحديث الكاش، ورجوع للكاش أوفلاين
  if (url.pathname.endsWith("/manifest.json") || url.pathname === "/manifest.json") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put("manifest.json", copy));
        }
        return response;
      } catch (err) {
        const cached = await caches.match("manifest.json", { ignoreSearch: true });
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  // الأصول الثابتة: cache-first مع تخزين ما يُجلب من الشبكة
  if (isStaticAsset(request, url)) {
    event.respondWith((async () => {
      const cached = await caches.match(request, { ignoreSearch: false });
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    })());
    return;
  }

  // أي طلب آخر داخل النطاق: شبكة فقط، بدون تخزين
});

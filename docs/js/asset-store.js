(function () {
  const DB_NAME = "gyu-assets-db";
  const STORE_NAME = "custom";
  const BUNDLE_KEY = "bundle";
  const LS_FALLBACK = "gyu-custom-assets";

  /** Soft caps — IndexedDB라 수십 MB까지 허용 */
  const LIMITS = {
    maxImages: 80,
    maxSounds: 30,
    maxTotalChars: 50 * 1024 * 1024,
  };

  let cache = { images: [], sounds: [] };

  function normalizeBundle(raw) {
    if (!raw || typeof raw !== "object") return { images: [], sounds: [] };
    return {
      images: Array.isArray(raw.images) ? raw.images : [],
      sounds: Array.isArray(raw.sounds) ? raw.sounds : [],
    };
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("indexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("idb open failed"));
    });
  }

  function idbGet(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(BUNDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function idbPut(db, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, BUNDLE_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("idb abort"));
    });
  }

  function loadFromLocalStorage() {
    try {
      const raw = localStorage.getItem(LS_FALLBACK);
      if (!raw) return null;
      return normalizeBundle(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  function clearLocalStorageBundle() {
    try {
      localStorage.removeItem(LS_FALLBACK);
    } catch {}
  }

  function footprint(bundle) {
    let n = 0;
    (bundle.images || []).forEach((a) => {
      n += String(a && a.dataUrl ? a.dataUrl : "").length;
    });
    (bundle.sounds || []).forEach((a) => {
      n += String(a && a.dataUrl ? a.dataUrl : "").length;
    });
    return n;
  }

  function canAdd(bundle, kind, dataUrl) {
    const next = String(dataUrl || "");
    if (kind === "image" && (bundle.images || []).length >= LIMITS.maxImages) {
      return `사진은 최대 ${LIMITS.maxImages}장까지 올릴 수 있어요.`;
    }
    if (kind === "sound" && (bundle.sounds || []).length >= LIMITS.maxSounds) {
      return `음원은 최대 ${LIMITS.maxSounds}개까지 올릴 수 있어요.`;
    }
    if (footprint(bundle) + next.length > LIMITS.maxTotalChars) {
      return "저장 용량이 거의 찼어요 (약 50MB). 안 쓰는 사진을 줄인 뒤 다시 올려 주세요.";
    }
    return null;
  }

  async function load() {
    try {
      const db = await openDb();
      const fromIdb = normalizeBundle(await idbGet(db));
      if (fromIdb.images.length || fromIdb.sounds.length) {
        cache = fromIdb;
        clearLocalStorageBundle();
        return cache;
      }
    } catch (err) {
      console.warn("asset-store idb load", err);
    }

    const fromLs = loadFromLocalStorage();
    if (fromLs && (fromLs.images.length || fromLs.sounds.length)) {
      cache = fromLs;
      const saved = await save(cache);
      if (saved) clearLocalStorageBundle();
      return cache;
    }

    return cache;
  }

  async function save(bundle) {
    cache = normalizeBundle(bundle);
    try {
      const db = await openDb();
      await idbPut(db, cache);
      clearLocalStorageBundle();
      return true;
    } catch (err) {
      console.warn("asset-store idb save", err);
      // 최후 수단: 아주 작을 때만 LS (미리보기 깨짐 방지용)
      try {
        const json = JSON.stringify(cache);
        if (json.length < 2.5 * 1024 * 1024) {
          localStorage.setItem(LS_FALLBACK, json);
          return true;
        }
      } catch {}
      return false;
    }
  }

  function getCached() {
    return cache;
  }

  function setCache(bundle) {
    cache = normalizeBundle(bundle);
  }

  window.GYU_ASSET_STORE = {
    LIMITS,
    load,
    save,
    getCached,
    setCache,
    footprint,
    canAdd,
  };
})();

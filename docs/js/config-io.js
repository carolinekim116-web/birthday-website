(function () {
  function deepMerge(base, patch) {
    if (!patch || typeof patch !== "object") return structuredClone(base);
    const out = Array.isArray(base) ? [...base] : { ...base };
    for (const [k, v] of Object.entries(patch)) {
      if (Array.isArray(v)) {
        out[k] = v.map((item) =>
          item && typeof item === "object" ? structuredClone(item) : item
        );
      } else if (
        v &&
        typeof v === "object" &&
        base[k] &&
        typeof base[k] === "object" &&
        !Array.isArray(base[k])
      ) {
        out[k] = deepMerge(base[k], v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  function encodeConfig(cfg) {
    const json = JSON.stringify(cfg);
    const b64 = btoa(unescape(encodeURIComponent(json)));
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeConfig(token) {
    if (!token) return null;
    try {
      let b64 = token.replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const json = decodeURIComponent(escape(atob(b64)));
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  /** 공유/배포 링크에 쓰는 공개 도메인 (로컬만 location.origin 유지) */
  const PUBLIC_SITE_ORIGIN = "https://hbd.cyhuh.com";

  function getPublicOrigin() {
    try {
      const host = String(location.hostname || "").toLowerCase();
      if (host === "localhost" || host === "127.0.0.1") return location.origin;
    } catch {}
    return PUBLIC_SITE_ORIGIN;
  }

  function resolvePublishOrigin(origin) {
    const fallback = getPublicOrigin();
    const raw = String(origin || fallback).replace(/\/$/, "");
    try {
      const host = new URL(raw).hostname.toLowerCase();
      if (host === "localhost" || host === "127.0.0.1") return raw;
      if (host === "hbd.cyhuh.com") return PUBLIC_SITE_ORIGIN;
    } catch {}
    return PUBLIC_SITE_ORIGIN;
  }

  function getOrCreatePreviewSessionId() {
    try {
      let id = sessionStorage.getItem("gyu-preview-sid");
      if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
        id = randomHex(8);
        sessionStorage.setItem("gyu-preview-sid", id);
      }
      return id.toLowerCase();
    } catch {
      return randomHex(8);
    }
  }

  function previewStorageKey(sid) {
    return `gyu-live-preview:${sid}`;
  }

  function getPreviewIdFromLocation() {
    const params = new URLSearchParams(location.search);
    for (const [key, value] of params.entries()) {
      if (key.toLowerCase() !== "preview") continue;
      if (/^[a-f0-9]{16}$/i.test(value)) return value.toLowerCase();
      if (
        value === "" ||
        value === "1" ||
        /^true$/i.test(value) ||
        /^yes$/i.test(value)
      ) {
        return "legacy";
      }
    }
    return null;
  }

  function isLivePreviewLocation() {
    return getPreviewIdFromLocation() != null;
  }

  function savePreview(cfg, sid = getOrCreatePreviewSessionId()) {
    const key = previewStorageKey(sid);
    localStorage.setItem(key, JSON.stringify(cfg));
    // keep a short pointer for this tab; full-play new tab uses ?preview=sid
    try {
      sessionStorage.setItem("gyu-preview-sid", sid);
    } catch {}
    return sid;
  }

  function loadPreviewConfig(sid) {
    if (!sid) return null;
    try {
      const key =
        sid === "legacy" ? "gyu-live-preview" : previewStorageKey(sid);
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function randomPublishId() {
    return randomHex(16);
  }

  function extractDataUrls(cfg) {
    const assets = [];
    const indexByData = new Map();
    const config = JSON.parse(JSON.stringify(cfg), (_key, value) => {
      if (typeof value === "string" && value.startsWith("data:")) {
        if (indexByData.has(value)) {
          return `__ASSET_${indexByData.get(value)}__`;
        }
        const index = assets.length;
        indexByData.set(value, index);
        assets.push(value);
        return `__ASSET_${index}__`;
      }
      return value;
    });
    return { config, assets };
  }

  function bindAssetUrls(config, id) {
    return JSON.parse(JSON.stringify(config), (_key, value) => {
      if (typeof value === "string") {
        const m = value.match(/^__ASSET_(\d+)__$/);
        if (m) return `/api/asset/${id}/${m[1]}`;
      }
      return value;
    });
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 90_000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("요청 시간이 초과됐어요. 사진 용량을 줄이거나 다시 시도해 주세요.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function publishRemote(cfg, origin = getPublicOrigin(), onProgress) {
    const base = resolvePublishOrigin(origin);
    const id = randomPublishId();
    const { config: stripped, assets } = extractDataUrls(cfg);
    if (assets.length > 60) {
      throw new Error("업로드 에셋이 너무 많아요 (최대 60개)");
    }
    for (const dataUrl of assets) {
      if (/^data:video\//i.test(dataUrl)) {
        throw new Error(
          "영상 원본이 포함되어 있어요. 사운드 메뉴에서 영상을 다시 올려 음원 추출한 뒤 배포해 주세요."
        );
      }
    }
    // custom- id가 남으면 음원/사진이 Blob에 안 올라가서 배포 사이트에서 재생 안 됨
    const unresolved = [];
    JSON.stringify(stripped, (_k, v) => {
      if (typeof v === "string" && v.startsWith("custom-")) unresolved.push(v);
      return v;
    });
    if (unresolved.length) {
      throw new Error(
        "업로드한 음원/사진이 배포에 포함되지 않았어요. 해당 파일을 다시 올린 뒤 배포해 주세요."
      );
    }
    const config = bindAssetUrls(stripped, id);
    let authHeaders = {};
    try {
      if (window.GYU_AUTH && typeof window.GYU_AUTH.authHeaders === "function") {
        authHeaders = (await window.GYU_AUTH.authHeaders()) || {};
      }
    } catch (err) {
      console.warn("auth headers skipped", err);
    }

    for (let i = 0; i < assets.length; i++) {
      if (typeof onProgress === "function") {
        onProgress(`업로드 중… (${i + 1}/${assets.length})`);
      }
      const res = await fetchWithTimeout("/api/publish-asset", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ id, index: i, dataUrl: assets[i] }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `에셋 업로드 실패 (${i + 1}/${assets.length})`);
      }
    }

    if (typeof onProgress === "function") onProgress("배포 중…");
    const res = await fetchWithTimeout("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ id, config }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "배포 실패");
    }
    const data = await res.json();
    return `${base}/p/${data.id || id}`;
  }

  function getPublishIdFromLocation() {
    const pathMatch = location.pathname.match(/^\/p\/([a-f0-9]{32})\/?$/i);
    if (pathMatch) return pathMatch[1].toLowerCase();
    const params = new URLSearchParams(location.search);
    const q = params.get("p");
    if (q && /^[a-f0-9]{32}$/i.test(q)) return q.toLowerCase();
    return null;
  }

  async function fetchPublishedConfig(id) {
    const res = await fetch(`/api/config/${id}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("config load failed");
    return res.json();
  }

  function loadCustomAssets() {
    if (window.GYU_ASSET_STORE && typeof window.GYU_ASSET_STORE.getCached === "function") {
      return window.GYU_ASSET_STORE.getCached();
    }
    try {
      const raw = localStorage.getItem("gyu-custom-assets");
      if (!raw) return { images: [], sounds: [] };
      const parsed = JSON.parse(raw);
      return {
        images: Array.isArray(parsed.images) ? parsed.images : [],
        sounds: Array.isArray(parsed.sounds) ? parsed.sounds : [],
      };
    } catch {
      return { images: [], sounds: [] };
    }
  }

  async function ensureCustomAssetsLoaded() {
    if (window.GYU_ASSET_STORE && typeof window.GYU_ASSET_STORE.load === "function") {
      try {
        await window.GYU_ASSET_STORE.load();
      } catch (err) {
        console.warn("custom assets load failed", err);
      }
    }
  }

  function resolveCustomRefs(cfg) {
    const custom = loadCustomAssets();
    const map = new Map();
    custom.images.forEach((a) => {
      if (a && a.id && a.dataUrl) map.set(a.id, a.dataUrl);
    });
    custom.sounds.forEach((a) => {
      if (a && a.id && a.dataUrl) map.set(a.id, a.dataUrl);
    });
    const resolve = (v) => {
      if (typeof v === "string" && map.has(v)) return map.get(v);
      return v;
    };
    const out = structuredClone(cfg);
    if (out.meta && out.meta.shareImage != null) {
      out.meta.shareImage = resolve(out.meta.shareImage);
    }
    Object.keys(out.images || {}).forEach((k) => {
      if (out.images[k] && out.images[k].src != null) {
        out.images[k].src = resolve(out.images[k].src);
      }
    });
    Object.keys(out.sounds || {}).forEach((k) => {
      out.sounds[k] = resolve(out.sounds[k]);
    });
    (out.slides || []).forEach((s) => {
      s.image = resolve(s.image);
      s.sound = resolve(s.sound);
      s.bottomImage = resolve(s.bottomImage);
    });
    return out;
  }

  function resolveMediaUrl(src) {
    if (!src) return src;
    if (/^(data:|https?:|blob:)/i.test(src)) return src;
    if (String(src).startsWith("custom-")) return src;
    // Absolute app paths that aren't built-in media stay same-origin.
    // Built-in media (and legacy "/cat2.svg") go through R2 CDN.
    if (window.GYU_ASSET_CDN && typeof window.GYU_ASSET_CDN.url === "function") {
      const raw = String(src).replace(/^\.\//, "");
      const looksLikeMedia =
        /\.(svg|png|jpe?g|gif|webp|mp3|wav|ogg|m4a|aac)(\?.*)?$/i.test(raw) ||
        (window.GYU_ASSET_ALIASES &&
          window.GYU_ASSET_ALIASES[raw.replace(/^\//, "")]);
      if (looksLikeMedia) return window.GYU_ASSET_CDN.url(raw);
    }
    if (String(src).startsWith("/")) return src;
    return `/${String(src).replace(/^\.\//, "")}`;
  }

  function normalizeMediaPaths(cfg) {
    const out = structuredClone(cfg);
    if (out.meta && out.meta.shareImage) {
      out.meta.shareImage = resolveMediaUrl(out.meta.shareImage);
    }
    Object.keys(out.images || {}).forEach((k) => {
      if (out.images[k] && out.images[k].src) {
        out.images[k].src = resolveMediaUrl(out.images[k].src);
      }
    });
    Object.keys(out.sounds || {}).forEach((k) => {
      out.sounds[k] = resolveMediaUrl(out.sounds[k]);
    });
    (out.slides || []).forEach((s) => {
      s.image = resolveMediaUrl(s.image);
      s.sound = resolveMediaUrl(s.sound);
      s.bottomImage = resolveMediaUrl(s.bottomImage);
    });
    return out;
  }

  function loadConfigSync() {
    const defaults = window.GYU_DEFAULT_CONFIG;
    const previewId = getPreviewIdFromLocation();
    if (previewId) {
      const fromPreview = loadPreviewConfig(previewId);
      if (fromPreview) {
        return normalizeMediaPaths(
          resolveCustomRefs(deepMerge(defaults, fromPreview))
        );
      }
    }

    const params = new URLSearchParams(location.search);
    const id = params.get("id");
    if (id) {
      try {
        const raw = localStorage.getItem(`gyu-pub-${id}`);
        if (raw) {
          return normalizeMediaPaths(
            resolveCustomRefs(deepMerge(defaults, JSON.parse(raw)))
          );
        }
      } catch {}
    }

    let token = params.get("c");
    if (!token && location.hash.startsWith("#c=")) {
      token = location.hash.slice(3);
    }
    const fromUrl = decodeConfig(token);
    if (fromUrl) {
      return normalizeMediaPaths(resolveCustomRefs(deepMerge(defaults, fromUrl)));
    }

    try {
      const raw = localStorage.getItem("gyu-active-config");
      if (raw) {
        return normalizeMediaPaths(
          resolveCustomRefs(deepMerge(defaults, JSON.parse(raw)))
        );
      }
    } catch {}

    return normalizeMediaPaths(structuredClone(defaults));
  }

  async function loadConfig() {
    await ensureCustomAssetsLoaded();
    const defaults = window.GYU_DEFAULT_CONFIG;
    const publishId = getPublishIdFromLocation();
    if (publishId) {
      try {
        const remote = await fetchPublishedConfig(publishId);
        if (remote) {
          window.GYU_LOAD_ERROR = null;
          return normalizeMediaPaths(deepMerge(defaults, remote));
        }
        window.GYU_LOAD_ERROR = "not_found";
      } catch {
        window.GYU_LOAD_ERROR = "load_failed";
      }
      return normalizeMediaPaths(structuredClone(defaults));
    }

    const previewId = getPreviewIdFromLocation();
    if (previewId && !loadPreviewConfig(previewId)) {
      window.GYU_LOAD_ERROR = "preview_missing";
    } else {
      window.GYU_LOAD_ERROR = null;
    }
    return loadConfigSync();
  }

  function saveLocal(cfg) {
    localStorage.setItem("gyu-active-config", JSON.stringify(cfg));
  }

  function configHasHeavyPayload(cfg) {
    const json = JSON.stringify(cfg);
    return json.length > 4000 || json.includes("data:");
  }

  function previewUrl(extra = {}) {
    const sid = getOrCreatePreviewSessionId();
    const params = new URLSearchParams();
    params.set("preview", sid);
    Object.entries(extra).forEach(([k, v]) => {
      if (v == null || v === "") return;
      params.set(k, String(v));
    });
    return `/?${params.toString()}`;
  }

  window.GYU_CONFIG_IO = {
    deepMerge,
    encodeConfig,
    decodeConfig,
    loadConfig,
    loadConfigSync,
    saveLocal,
    savePreview,
    publishRemote,
    getPublicOrigin,
    randomPublishId,
    getPublishIdFromLocation,
    getOrCreatePreviewSessionId,
    getPreviewIdFromLocation,
    isLivePreviewLocation,
    previewUrl,
    resolveMediaUrl,
    normalizeMediaPaths,
    configHasHeavyPayload,
  };
})();

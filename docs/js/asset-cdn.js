/** Built-in media CDN (Cloudflare R2). Keeps Vercel Fast Transfer off heavy files. */
(function () {
  // Custom domain for built-in media (Cloudflare R2).
  const PRIMARY = "https://hbd-cdn.cyhuh.com";
  const FALLBACK = "https://pub-d9f1abcffda343cd99450922f7ffd6c3.r2.dev";
  window.GYU_ASSET_BASE = PRIMARY;

  /** Legacy filenames → compressed CDN object keys */
  window.GYU_ASSET_ALIASES = {
    "cat1.svg": "cat1.webp",
    "cat2.svg": "cat2.webp",
    "feet.svg": "feet.webp",
    "usagi.png": "usagi.webp",
    "image.png": "image.webp",
    "image copy.png": "image copy.webp",
    "image copy 2.png": "image copy 2.webp",
    "image copy 3.png": "image copy 3.webp",
    "image copy 4.png": "image copy 4.webp",
    "image copy 5.png": "image copy 5.webp",
    "image copy 6.png": "image copy 6.webp",
    "IMG_6639.JPG": "IMG_6639.webp",
    "IMG_6640.JPG": "IMG_6640.webp",
    "IMG_0264.JPG": "IMG_0264.webp",
    "example.png": "example.webp",
    "cat.png": "cat.webp",
    "dinosaur-game-seeklogo.svg": "dinosaur-game-seeklogo.webp",
  };

  for (let i = 1; i <= 36; i++) {
    window.GYU_ASSET_ALIASES[`new_image${i}.jpeg`] = `new_image${i}.webp`;
  }

  window.GYU_ASSET_CDN = {
    base: PRIMARY,
    fallback: FALLBACK,
    canonicalize(id) {
      if (!id) return id;
      const raw = String(id);
      if (/^(data:|https?:|blob:)/i.test(raw)) return raw;
      if (raw.startsWith("custom-")) return raw;
      const stripped = raw.replace(/^\.\//, "").replace(/^\//, "");
      const decoded = (() => {
        try {
          return decodeURIComponent(stripped);
        } catch {
          return stripped;
        }
      })();
      return window.GYU_ASSET_ALIASES[decoded] || decoded;
    },
    url(id) {
      const key = this.canonicalize(id);
      if (!key) return "";
      if (/^(data:|https?:|blob:)/i.test(key)) return key;
      if (String(key).startsWith("custom-")) return key;
      const path = String(key)
        .split("/")
        .map((seg) => encodeURIComponent(seg))
        .join("/");
      return `${this.base.replace(/\/$/, "")}/${path}`;
    },
  };
})();

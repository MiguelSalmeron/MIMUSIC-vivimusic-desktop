export type AlbumColors = {
  dominant: string;
  secondary: string;
  accent: string;
};

export const DEFAULT_COLORS: AlbumColors = {
  dominant: "rgb(124, 92, 255)",
  secondary: "rgb(177, 76, 255)",
  accent: "rgb(124, 92, 255)",
};

/** In-memory cache so PlayerBar / Expanded / PiP don't re-quantize the same art. */
const cache = new Map<string, AlbumColors>();
const MAX_CACHE = 48;

function cacheSet(url: string, colors: AlbumColors) {
  if (cache.size >= MAX_CACHE) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(url, colors);
}

/**
 * Quantized palette extraction from a thumbnail URL.
 * Cheap (64×64 canvas, sparse sample) and cached per URL.
 */
export function extractColors(
  imgUrl: string,
  cb: (colors: AlbumColors) => void
) {
  if (!imgUrl) {
    cb(DEFAULT_COLORS);
    return;
  }
  const hit = cache.get(imgUrl);
  if (hit) {
    cb(hit);
    return;
  }

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      const size = 48;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        cb(DEFAULT_COLORS);
        return;
      }
      ctx.drawImage(img, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;

      const buckets: Record<string, { r: number; g: number; b: number; count: number }> = {};
      // Sample every 4th pixel (step 16 bytes = 4 px RGBA)
      for (let i = 0; i < data.length; i += 16) {
        const r = Math.round(data[i] / 32) * 32;
        const g = Math.round(data[i + 1] / 32) * 32;
        const b = Math.round(data[i + 2] / 32) * 32;
        const key = `${r},${g},${b}`;
        if (!buckets[key]) buckets[key] = { r, g, b, count: 0 };
        buckets[key].count++;
      }

      const sorted = Object.values(buckets)
        .filter((c) => {
          const brightness = (c.r + c.g + c.b) / 3;
          return brightness > 30 && brightness < 230;
        })
        .sort((a, b) => b.count - a.count);

      const dom = sorted[0] || { r: 124, g: 92, b: 255 };
      const sec = sorted[1] || sorted[0] || { r: 177, g: 76, b: 255 };
      const vivid =
        sorted.find((c) => {
          const max = Math.max(c.r, c.g, c.b);
          const min = Math.min(c.r, c.g, c.b);
          return max - min > 40;
        }) || dom;

      const colors: AlbumColors = {
        dominant: `rgb(${dom.r}, ${dom.g}, ${dom.b})`,
        secondary: `rgb(${sec.r}, ${sec.g}, ${sec.b})`,
        accent: `rgb(${vivid.r}, ${vivid.g}, ${vivid.b})`,
      };
      cacheSet(imgUrl, colors);
      cb(colors);
    } catch {
      cb(DEFAULT_COLORS);
    }
  };
  img.onerror = () => cb(DEFAULT_COLORS);
  img.src = imgUrl;
}

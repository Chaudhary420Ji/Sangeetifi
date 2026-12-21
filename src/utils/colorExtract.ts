// Fast dominant color extractor with warm amber fallback for dynamic ambient mesh backgrounds

const colorCache = new Map<string, string>();
const DEFAULT_AMBIENT = '#B45309'; // rich warm gold-amber

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

export async function extractDominantColor(imageUrl: string): Promise<string> {
  if (!imageUrl) return DEFAULT_AMBIENT;
  const cached = colorCache.get(imageUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const timer = window.setTimeout(() => {
      resolve(DEFAULT_AMBIENT);
    }, 2000);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(DEFAULT_AMBIENT);

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 510;
          const sat = max === min ? 0 : (max - min) / (max + min > 255 ? 510 - max - min : max + min);

          // Skip pure black/white pixels and prefer rich vibrant tones
          if (lum < 0.12 || lum > 0.9) continue;
          const w = 0.25 + sat * 2.2;
          rSum += r * w;
          gSum += g * w;
          bSum += b * w;
          weightSum += w;
        }

        if (weightSum <= 0) {
          colorCache.set(imageUrl, DEFAULT_AMBIENT);
          return resolve(DEFAULT_AMBIENT);
        }

        const rAvg = rSum / weightSum;
        const gAvg = gSum / weightSum;
        const bAvg = bSum / weightSum;
        // Blend subtly toward warm gold so it always harmonizes with Sangeetifi's yellow accent
        const hex = rgbToHex(rAvg * 0.78 + 250 * 0.22, gAvg * 0.78 + 185 * 0.22, bAvg * 0.78 + 25 * 0.22);
        colorCache.set(imageUrl, hex);
        resolve(hex);
      } catch {
        // Canvas tainted by CORS: graceful warm amber fallback
        colorCache.set(imageUrl, DEFAULT_AMBIENT);
        resolve(DEFAULT_AMBIENT);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(DEFAULT_AMBIENT);
    };

    img.src = imageUrl;
  });
}

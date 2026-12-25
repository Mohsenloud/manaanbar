/**
 * Optimizes raster base64 data URLs (logos / header images) before storing in settings & localStorage.
 * - Preserves transparency (uses WebP or PNG fallback)
 * - Caps dimensions (default 480px) so a 2MB upload compresses down to ~15–45 KB
 * - Never corrupts SVGs or external HTTP(S) URLs
 */
export async function optimizeLogoDataUrl(
  rawUrl: string,
  options: { maxDim?: number; quality?: number; minBytesToOptimize?: number } = {}
): Promise<string> {
  const value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!value || !value.startsWith('data:image/')) {
    return value;
  }
  // Keep vector SVGs untouched
  if (value.startsWith('data:image/svg+xml')) {
    return value;
  }
  const minChars = options.minBytesToOptimize ?? 24 * 1024;
  if (value.length <= minChars) {
    return value;
  }
  if (typeof window === 'undefined' || typeof Image === 'undefined' || typeof document === 'undefined') {
    return value;
  }

  const maxDim = Math.max(128, options.maxDim ?? 480);
  const quality = Math.min(0.95, Math.max(0.5, options.quality ?? 0.86));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: string) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    const timeout = setTimeout(() => finish(value), 4000);
    const img = new Image();
    img.onload = () => {
      clearTimeout(timeout);
      try {
        const origW = img.naturalWidth || img.width;
        const origH = img.naturalHeight || img.height;
        if (!origW || !origH) {
          return finish(value);
        }

        const scale = Math.min(1, maxDim / Math.max(origW, origH));
        const targetW = Math.max(1, Math.round(origW * scale));
        const targetH = Math.max(1, Math.round(origH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return finish(value);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const candidates: string[] = [];
        try {
          const webp = canvas.toDataURL('image/webp', quality);
          if (webp.startsWith('data:image/webp')) {
            candidates.push(webp);
          }
        } catch {
          // ignore
        }

        // Check whether the image has any transparent pixels; if opaque, JPEG is even smaller
        let hasAlpha = false;
        try {
          const imgData = ctx.getImageData(0, 0, targetW, targetH).data;
          for (let i = 3; i < imgData.length; i += 16) {
            if (imgData[i] < 250) {
              hasAlpha = true;
              break;
            }
          }
        } catch {
          hasAlpha = true;
        }

        if (!hasAlpha) {
          try {
            const jpegCanvas = document.createElement('canvas');
            jpegCanvas.width = targetW;
            jpegCanvas.height = targetH;
            const jCtx = jpegCanvas.getContext('2d');
            if (jCtx) {
              jCtx.fillStyle = '#ffffff';
              jCtx.fillRect(0, 0, targetW, targetH);
              jCtx.drawImage(canvas, 0, 0);
              const jpg = jpegCanvas.toDataURL('image/jpeg', quality);
              if (jpg.startsWith('data:image/jpeg')) {
                candidates.push(jpg);
              }
            }
          } catch {
            // ignore
          }
        } else {
          try {
            const png = canvas.toDataURL('image/png');
            if (png.startsWith('data:image/png')) {
              candidates.push(png);
            }
          } catch {
            // ignore
          }
        }

        let best = value;
        for (const c of candidates) {
          if (c && c.length > 0 && c.length < best.length) {
            best = c;
          }
        }
        finish(best);
      } catch {
        finish(value);
      }
    };
    img.onerror = () => {
      clearTimeout(timeout);
      finish(value);
    };
    img.src = value;
  });
}

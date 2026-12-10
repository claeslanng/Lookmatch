/** Image decoding: File/Blob → ImageBitmap (EXIF orientation applied), with HEIC fallbacks. */

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp';

export function isHeic(file: Blob & { name?: string }): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name ?? '');
}

async function viaImgElement(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return await createImageBitmap(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function decodeImage(file: Blob & { name?: string }): Promise<ImageBitmap> {
  if (isHeic(file)) {
    // Safari decodes HEIC natively; other browsers get a lazily-loaded WASM decoder.
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      try {
        return await viaImgElement(file);
      } catch {
        const { default: heic2any } = await import('heic2any');
        const jpeg = (await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 })) as Blob;
        return createImageBitmap(jpeg, { imageOrientation: 'from-image' });
      }
    }
  }
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return viaImgElement(file);
  }
}

/** Fit (w, h) inside maxEdge, keeping aspect. */
export function fitSize(w: number, h: number, maxEdge: number): { w: number; h: number } {
  const s = Math.min(1, maxEdge / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

export async function resizeBitmap(bmp: ImageBitmap, maxEdge: number): Promise<ImageBitmap> {
  const { w, h } = fitSize(bmp.width, bmp.height, maxEdge);
  if (w === bmp.width && h === bmp.height) return bmp;
  return createImageBitmap(bmp, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
}

/** RGBA pixels of an image scaled to at most maxEdge (for analysis in the worker). */
export function pixelsOf(src: CanvasImageSource & { width: number; height: number }, maxEdge: number): ImageData {
  const { w, h } = fitSize(src.width, src.height, maxEdge);
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Small JPEG thumbnail as an object URL / blob. */
export async function thumbnailBlob(src: CanvasImageSource & { width: number; height: number }, maxEdge = 320): Promise<Blob> {
  const { w, h } = fitSize(src.width, src.height, maxEdge);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('thumbnail failed'))), 'image/jpeg', 0.85));
}

/** Encoding rendered pixels and getting them to the user (share sheet on iOS, download elsewhere). */

export type ExportFormat = 'jpeg' | 'png';

/** Canvas area limit on iOS Safari (≈16.7 MP). Above it we encode in JS. */
const CANVAS_MAX_AREA = 16_777_216;

export async function encodePixels(data: Uint8ClampedArray, w: number, h: number, format: ExportFormat, quality = 0.95): Promise<{ blob: Blob; note?: string }> {
  if (w * h <= CANVAS_MAX_AREA) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, format === 'png' ? 'image/png' : 'image/jpeg', quality));
    c.width = c.height = 0; // release memory early (iOS)
    if (blob) return { blob };
  }
  // Too big for a canvas on this device: encode JPEG in JavaScript.
  const { encode } = await import('jpeg-js');
  const res = encode({ data, width: w, height: h }, Math.round(quality * 100));
  return {
    blob: new Blob([res.data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }),
    note: format === 'png' ? 'Image too large for PNG on this device; saved as JPEG.' : undefined,
  };
}

export function exportName(original: string, lookName: string, format: ExportFormat): string {
  const base = original.replace(/\.[^.]+$/, '') || 'photo';
  const look = lookName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'look';
  return `${base}-${look}.${format === 'png' ? 'png' : 'jpg'}`;
}

export const isTouchDevice = () => typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 1 || /iPhone|iPad|Android/i.test(navigator.userAgent));

/**
 * Hand files to the user. On phones, the share sheet ("Save Image" → Photos); otherwise
 * downloads (several files are zipped so the browser doesn't block multiple downloads).
 */
export async function deliver(files: { blob: Blob; name: string }[], opts: { zipName?: string } = {}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const asFiles = files.map((f) => new File([f.blob], f.name, { type: f.blob.type }));
  if (isTouchDevice() && navigator.canShare?.({ files: asFiles })) {
    try {
      await navigator.share({ files: asFiles });
      return 'shared';
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
      // fall through to download
    }
  }
  if (files.length === 1) {
    download(files[0].blob, files[0].name);
  } else {
    const { zipSync } = await import('fflate');
    const entries: Record<string, Uint8Array> = {};
    for (const f of files) entries[f.name] = new Uint8Array(await f.blob.arrayBuffer());
    const zip = zipSync(entries, { level: 0 });
    download(new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), opts.zipName ?? 'lookmatch.zip');
  }
  return 'downloaded';
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

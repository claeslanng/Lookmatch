import { useEffect, useState } from 'react';
import type { Look } from '../../engine/types';

/** Object URL for a Look's thumbnail blob, revoked on unmount. */
export function useBlobUrl(blob?: Blob): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function lookPalette(look: Look) {
  return look.analysis?.palette ?? look.summary?.palette ?? [];
}
export function lookTags(look: Look) {
  return look.analysis?.tags ?? look.summary?.tags ?? [];
}

export function LookThumb({ look, className = '' }: { look: Look; className?: string }) {
  const url = useBlobUrl(look.thumbnail);
  return url ? <img src={url} alt="" className={`object-cover ${className}`} /> : <div className={`bg-white/10 ${className}`} />;
}

export function PaletteStrip({ look, className = 'h-2' }: { look: Look; className?: string }) {
  const pal = lookPalette(look);
  return (
    <div className={`flex overflow-hidden rounded-full ${className}`}>
      {pal.map((c, i) => (
        <div key={i} style={{ background: `rgb(${c.rgb.join(',')})`, flexGrow: Math.max(0.35, c.weight * 10) }} />
      ))}
    </div>
  );
}

import { useEffect } from 'react';
import { consumePendingImage } from './pendingImage';
import { loadImageFromBlob } from './download';

export function usePendingImage(
  onLoaded: (canvas: HTMLCanvasElement, filename: string, blob?: Blob) => void
) {
  useEffect(() => {
    let active = true;
    consumePendingImage().then(async (rec) => {
      if (!active || !rec) return;
      try {
        const img = await loadImageFromBlob(rec.blob);
        if (!active) return;
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        onLoaded(c, rec.name, rec.blob);
      } catch {
        // ignore decode error
      }
    });
    return () => {
      active = false;
    };
  }, []);
}

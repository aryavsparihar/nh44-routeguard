// The sizes (longest side, in px) at which a chosen picture is searched for a
// QR, in order. An Aadhaar Secure QR is dense (about version 30, 137 squares
// a side), and jsQR finds such a code at some sizes and misses it at others:
// with a test code of 3200 random digits it read one photo at 1400, 2000 and
// 2400 px and missed it at 1000, 1600 and 4000. So we try several sizes,
// enlarging small pictures too, and stop at the first that reads.
// scripts/aadhaar/qr-kind.mjs uses the same list.
export const PICTURE_SIZES = [1400, 2000, 2400, 1600, 3000, 1000];
export const MAX_PICTURE_SIZE = 3000; // a 3000 x 3000 canvas is about 36 MB

export function pictureSizes(longest: number): number[] {
  const own = longest > 0 && longest <= MAX_PICTURE_SIZE ? [Math.round(longest)] : [];
  return [...new Set([...own, ...PICTURE_SIZES])];
}

// Width and height for drawing a w x h picture with its longest side at `size`.
export function scaledTo(w: number, h: number, size: number): { width: number; height: number } {
  const k = size / Math.max(w, h);
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

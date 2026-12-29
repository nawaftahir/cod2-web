/**
 * One transparent image from the same picture drawn on black and on white (RGBA rows, `out` may be `black`).
 * A normal alpha channel would lose the additive sprites, which add light but cover nothing.
 */
export function mergeTransparent(
  black: Uint8Array | Uint8ClampedArray,
  white: Uint8Array | Uint8ClampedArray,
  out: Uint8ClampedArray,
): void {
  for (let i = 0; i < black.length; i += 4) {
    const r = black[i];
    const g = black[i + 1];
    const b = black[i + 2];
    const through = Math.min(white[i] - r, white[i + 1] - g, white[i + 2] - b);
    const alpha = Math.min(255, Math.max(0, 255 - through));
    const scale = alpha > 0 ? 255 / alpha : 0;
    out[i] = r * scale;
    out[i + 1] = g * scale;
    out[i + 2] = b * scale;
    out[i + 3] = alpha;
  }
}

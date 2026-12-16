// Read a data PNG in the browser: shared by the map and the USF 1 km detail.
// Decoded in JavaScript, not through a canvas: Safari's fingerprinting
// protection adds random noise to canvas reads, which turned empty pixels
// into scattered "lowest level" dots on iPhones (DECISIONS.md, 2026-12-16).
import { decode } from "fast-png";

/** Read the data PNG's raw values: one byte (0–255) per pixel. */
export async function loadCodes(url: string, width: number, height: number, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const png = decode(new Uint8Array(await response.arrayBuffer()));
  if (png.width !== width || png.height !== height) {
    throw new Error(`The image size doesn't match its JSON (${url})`);
  }
  if (png.depth !== 8 || png.palette) throw new Error(`Expected an 8-bit gray or color PNG (${url})`);
  const n = width * height, ch = png.channels;
  const data = png.data;
  if (ch === 1) return new Uint8Array(data.buffer, data.byteOffset, n).slice();
  const codes = new Uint8Array(n);
  for (let i = 0; i < n; i++) codes[i] = data[i * ch]; // gray stored as color: R = G = B
  return codes;
}

import { writeFileSync } from "node:fs";
/** Writes a short fake-camera video (Y4M) showing one EAN-13 barcode. */
export function barcodeVideo(path: string, code12: string) {
  const d = [...code12].map(Number), code = code12 + ((10 - (d.reduce((a, x, i) => a + x * (i % 2 ? 3 : 1), 0) % 10)) % 10), n = [...code].map(Number);
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"], inv = (s: string) => [...s].map((c) => (c === "0" ? "1" : "0")).join(""), rev = (s: string) => [...s].reverse().join("");
  const par = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"][n[0]];
  const bits = "101" + n.slice(1, 7).map((x, i) => (par[i] === "L" ? L[x] : rev(inv(L[x])))).join("") + "01010" + n.slice(7).map((x) => inv(L[x])).join("") + "101";
  const W = 640, H = 480, m = 4, x0 = (W - 95 * m) >> 1, y = Buffer.alloc(W * H, 235), uv = Buffer.alloc((W * H) / 2, 128);
  for (let r = 120; r < 360; r++) for (let i = 0; i < 95; i++) if (bits[i] === "1") y.fill(16, r * W + x0 + i * m, r * W + x0 + (i + 1) * m);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, uv]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420\n`), ...Array(10).fill(frame)]));
  return code;
}

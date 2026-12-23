// Makes the pictures that come from code, and the small copies of the logo: node art/draw.mjs
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const at = (path) => new URL(path, import.meta.url), data = async (path, type) => `data:image/${type};base64,${(await readFile(at(path))).toString("base64")}`;
const keep = (name, bytes) => writeFile(fileURLToPath(at(`../public/${name}`)), bytes), bytes = (url) => Buffer.from(url.split(",")[1], "base64"), save = (name, url) => keep(name, bytes(url));
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1600, height: 984 } });

const show = async (path) => { await page.goto(at(path).href); await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())])); };

// The two pages on the Mac's screen.
for (const name of ["shop", "checkout"]) {
  await show(`screen.html#${name}`);
  await save(`assets/${name}.webp`, await page.evaluate(async (png) => {
    const image = new Image(), canvas = document.createElement("canvas"); image.src = `data:image/png;base64,${png}`; await image.decode();
    canvas.width = image.width; canvas.height = image.height; canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", .86);
  }, (await page.screenshot()).toString("base64")));
}

// The logo: a P with a face, and a gold full stop. Sizes are the P's own pixels, 723 by 922.
const files = await page.evaluate(async ([letter, bare, stop]) => {
  const load = async (src) => { const image = new Image(); image.src = src; await image.decode(); return image; };
  const [p, skin, dot] = await Promise.all([letter, bare, stop].map(load)), W = 723, H = 922;
  const pen = (w, h) => { const canvas = document.createElement("canvas"); canvas.width = Math.round(w); canvas.height = Math.round(h); const g = canvas.getContext("2d"); g.imageSmoothingQuality = "high"; return g; };
  const mark = (g) => { g.drawImage(p, 0, 0, W, H); g.drawImage(dot, 430, 702, 220, 220); };
  const fit = (g, px, pad) => { const k = (px - 2 * pad) / H; g.translate((px - W * k) / 2, pad); g.scale(k, k); };

  const k = 480 / H, small = pen(W * k, H * k); small.scale(k, k); small.drawImage(p, 0, 0, W, H);
  const round = pen(128, 128); round.drawImage(dot, 0, 0, 128, 128);

  // Both eyes shut: the letter's skin over the open eyes, faded at the edges, with a soft curve on each.
  const [x, y, w, h] = [200, 200, 410, 125], shut = pen(w * k, h * k); shut.scale(k, k); shut.translate(-x, -y);
  for (const [ex, ey] of [[260, 262], [549, 262]]) {
    const lid = pen(W, H); lid.drawImage(skin, 0, 0, W, H); lid.globalCompositeOperation = "destination-in"; lid.translate(ex, ey); lid.scale(1, 1.12);
    const edge = lid.createRadialGradient(0, 0, 44, 0, 0, 54); edge.addColorStop(0, "#000"); edge.addColorStop(1, "transparent"); lid.fillStyle = edge; lid.fillRect(-W, -H, 2 * W, 2 * H);
    shut.drawImage(lid.canvas, 0, 0); shut.lineWidth = 11; shut.lineCap = "round"; shut.strokeStyle = "#4a1a08"; shut.beginPath(); shut.arc(ex, ey - 10, 30, .16 * Math.PI, .84 * Math.PI); shut.stroke();
  }

  const icon = (px) => { const g = pen(px, px); fit(g, px, 0); mark(g); return g.canvas.toDataURL(); };
  // Apple fills see-through corners with black, so this one has its own cream back.
  const apple = pen(180, 180), cream = apple.createLinearGradient(0, 0, 0, 180); cream.addColorStop(0, "#fffdfc"); cream.addColorStop(1, "#ffe9df"); apple.fillStyle = cream; apple.fillRect(0, 0, 180, 180); fit(apple, 180, 28); mark(apple);
  return { "assets/logo.webp": small.canvas.toDataURL("image/webp", .9), "assets/dot.webp": round.canvas.toDataURL("image/webp", .9), "assets/logo-shut.webp": shut.canvas.toDataURL("image/webp", .9), "icon.png": icon(96), "icon-192.png": icon(192), "icon-512.png": icon(512), "apple-touch-icon.png": apple.canvas.toDataURL(), "favicon.ico": [16, 32, 48].map((px) => [px, icon(px)]) };
}, await Promise.all([data("logo.webp", "webp"), data("../../docs/films/source/assets/logo-plain.webp", "webp"), data("dot.webp", "webp")]));
const { "favicon.ico": sizes, ...rest } = files;
for (const [name, url] of Object.entries(rest)) await save(name, url);

// An .ico file is a short list of sizes, then a PNG for each.
const pictures = sizes.map(([, url]) => bytes(url)), list = Buffer.alloc(6 + 16 * sizes.length);
list.writeUInt16LE(1, 2); list.writeUInt16LE(sizes.length, 4);
sizes.reduce((start, [px], i) => { const entry = list.subarray(6 + 16 * i); entry[0] = entry[1] = px; entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6); entry.writeUInt32LE(pictures[i].length, 8); entry.writeUInt32LE(start, 12); return start + pictures[i].length; }, list.length);
await keep("favicon.ico", Buffer.concat([list, ...pictures]));

// The picture that shows when someone shares the link.
await page.setViewportSize({ width: 1200, height: 630 });
await show("social.html");
await keep("social.jpg", await page.screenshot({ type: "jpeg", quality: 90 }));
await browser.close();

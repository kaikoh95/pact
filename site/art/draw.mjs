// Saves the shop on the Mac's screen as public/assets/screen.webp: node art/draw.mjs
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright"), here = dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1600, height: 984 } });
await page.goto(pathToFileURL(join(here, "screen.html")).href);
await page.evaluate(() => document.fonts.ready);
const png = (await page.screenshot()).toString("base64");
const webp = await page.evaluate(async (png) => {
  const image = new Image(), canvas = document.createElement("canvas"); image.src = `data:image/png;base64,${png}`; await image.decode();
  canvas.width = image.width; canvas.height = image.height; canvas.getContext("2d").drawImage(image, 0, 0);
  return canvas.toDataURL("image/webp", .86).split(",")[1];
}, png);
await writeFile(join(here, "../public/assets/screen.webp"), Buffer.from(webp, "base64"));
await browser.close();

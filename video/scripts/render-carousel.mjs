// 블로그연쇄 캐러셀 HTML → 인스타 업로드용 JPG
// 사용법: node scripts/render-carousel.mjs <html 경로> <출력 폴더>
//
// export-ig.mjs 는 site/public/cardnews/<회차>.html 만 받는다. 블로그연쇄 캐러셀은
// 사이트에 올리지 않으므로 경로를 직접 받는 이 스크립트를 따로 둔다.
// HTML 규칙: 장마다 <section class="slide"> 하나, 1080x1350.
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";

const [htmlArg, outArg] = process.argv.slice(2);
if (!htmlArg || !outArg) {
  console.error("사용법: node scripts/render-carousel.mjs <html> <출력 폴더>");
  process.exit(1);
}
const htmlPath = resolve(htmlArg);
const outDir = resolve(outArg);
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

const slides = await page.$$("section.slide");
if (slides.length === 0 || slides.length > 10) {
  console.error(`slide 수가 ${slides.length}장입니다. 1~10장이어야 합니다.`);
  await browser.close();
  process.exit(1);
}
for (let i = 0; i < slides.length; i++) {
  const file = resolve(outDir, `${String(i + 1).padStart(2, "0")}.jpg`);
  await slides[i].screenshot({ path: file, type: "jpeg", quality: 92 });
  console.log(file);
}
await browser.close();

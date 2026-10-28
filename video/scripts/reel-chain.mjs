// 블로그연쇄 캐러셀 HTML → 유튜브 쇼츠/릴스용 9:16 영상 (한 번에)
// 사용법: node scripts/reel-chain.mjs <chain 폴더> [--mood 차분|밝음|경쾌|따뜻] [--audio <mp3 경로>] [--max 58]
//   예) node scripts/reel-chain.mjs ../blog-naver/chain/2026-10-26-224454056649
// 결과: <chain 폴더>/shorts/shorts.mp4  (video/out/chain-<폴더이름>.mp4 복사본)
// reel.mjs 는 site/public/cardnews/NN.html 만 받는다. 블로그연쇄 캐러셀(section.slide)은
// 사이트에 올리지 않으므로 경로를 직접 받는 이 스크립트를 따로 둔다.
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve, basename } from "node:path";
import { mkdir, rm, writeFile, copyFile, access } from "node:fs/promises";
import { spawn } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const videoRoot = resolve(__dirname, "..");
const FPS = 30;
const TRANSITION = 18; // src/theme.ts TRANSITION_FRAMES 와 같아야 함
const READ = { BASE: 2.5, PER_CHAR: 0.04, MIN: 3.5, MAX: 8.0 }; // 쇼츠는 카드뉴스보다 조금 빠르게

const args = process.argv.slice(2);
const dirArg = args.find((a) => !a.startsWith("--"));
if (!dirArg) {
  console.error("사용법: node scripts/reel-chain.mjs <chain 폴더> [--audio <mp3>] [--max 58]");
  process.exit(1);
}
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const chainDir = resolve(dirArg);
const id = `chain-${basename(chainDir)}`;
const htmlPath = resolve(chainDir, "carousel.html");
const maxSec = Number(opt("--max", "58"));
const exists = (p) => access(p).then(() => true, () => false);

async function run(cmd, a) {
  await new Promise((res, rej) => {
    const p = spawn(cmd, a, { cwd: videoRoot, stdio: "inherit" });
    p.on("close", (c) => (c === 0 ? res() : rej(new Error(`${cmd} ${a.join(" ")} → exit ${c}`))));
  });
}

// 1. 캡처 (section.slide → PNG + 배경색·글자 수)
if (!(await exists(htmlPath))) { console.error(`carousel.html 이 없습니다: ${htmlPath}`); process.exit(1); }
const cardsDir = resolve(videoRoot, "public/cards", id);
await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);
const slides = page.locator("section.slide");
const n = await slides.count();
if (n === 0 || n > 10) { console.error(`section.slide 가 ${n}장입니다(1~10장이어야 함).`); await browser.close(); process.exit(1); }
const meta = [];
for (let i = 0; i < n; i++) {
  const nn = String(i + 1).padStart(2, "0");
  await slides.nth(i).screenshot({ path: resolve(cardsDir, `${nn}.png`) });
  meta.push(await slides.nth(i).evaluate((el) => {
    const cs = getComputedStyle(el);
    let bg = cs.backgroundColor;
    if (!bg || bg === "rgba(0, 0, 0, 0)" || bg === "transparent") {
      const m = (cs.backgroundImage || "").match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/);
      bg = m ? m[0] : "#F5E6D0";
    }
    return { bg, chars: (el.innerText || "").replace(/\s/g, "").length };
  }));
  console.log(`  카드 ${nn} 캡처 (bg ${meta[i].bg}, ${meta[i].chars}자)`);
}
await browser.close();

// 2. 설정 — 읽는 시간 배분, 전체가 maxSec 를 넘으면 비례로 줄임(쇼츠 60초 제한)
let secs = meta.map((m) => Math.min(READ.MAX, Math.max(READ.MIN, READ.BASE + m.chars * READ.PER_CHAR)));
const total = () => secs.reduce((s, v) => s + v, 0) - ((n - 1) * TRANSITION) / FPS;
if (total() > maxSec) {
  const k = maxSec / total();
  secs = secs.map((s) => Math.max(2.5, s * k));
}
// 음악: --audio 가 있으면 그 파일, 없으면 창고(audio-library.mjs)에서 덜 쓴 곡을 고르고 사용 기록, 창고가 비면 chain-default
const audioArg = opt("--audio", null);
let audioRel = null, audioNote = "없음(무음)";
if (audioArg) {
  await copyFile(resolve(audioArg), resolve(videoRoot, "public/audio", `${id}.mp3`));
  audioRel = `audio/${id}.mp3`; audioNote = audioArg;
} else {
  const { pick } = await import("./audio-library.mjs");
  const t = await pick({ mood: opt("--mood", null), forId: id });
  if (t) {
    await copyFile(t.path, resolve(videoRoot, "public/audio", `${id}.mp3`));
    audioRel = `audio/${id}.mp3`; audioNote = `창고 ${t.file} (${t.mood}, ${t.title})`;
  } else if (await exists(resolve(videoRoot, "public/audio/chain-default.mp3"))) {
    audioRel = "audio/chain-default.mp3"; audioNote = "chain-default(창고 비어 있음)";
  }
}
const config = {
  id, title: "", fps: FPS,
  cards: meta.map((m, i) => ({ image: `cards/${id}/${String(i + 1).padStart(2, "0")}.png`, bg: m.bg, durationInFrames: Math.round(secs[i] * FPS) })),
  audio: audioRel,
};
await mkdir(resolve(videoRoot, "public/config"), { recursive: true });
const cfgPath = resolve(videoRoot, "public/config", `${id}.json`);
await writeFile(cfgPath, JSON.stringify(config, null, 2), "utf8");
console.log(`✅ 설정: ${cfgPath} · 카드 ${n}장 · 약 ${total().toFixed(1)}초 · 음악 ${audioNote}`);

// 3. 렌더 → chain 폴더 shorts/
await mkdir(resolve(videoRoot, "out"), { recursive: true });
const outMp4 = resolve(videoRoot, "out", `${id}.mp4`);
await run("node", ["node_modules/@remotion/cli/remotion-cli.js", "render", "Reel", `out/${id}.mp4`, `--props=public/config/${id}.json`]);
const shortsDir = resolve(chainDir, "shorts");
await mkdir(shortsDir, { recursive: true });
await copyFile(outMp4, resolve(shortsDir, "shorts.mp4"));
console.log(`\n🎬 완료: ${resolve(shortsDir, "shorts.mp4")} (${total().toFixed(1)}초)`);

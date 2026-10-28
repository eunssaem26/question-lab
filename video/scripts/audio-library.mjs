// 배경음악 창고 — public/audio/library/ + library.json
// 사용법:
//   node scripts/audio-library.mjs add <mp3 경로> --title "<제목>" --mood <차분|밝음|경쾌|따뜻>  [--source suno]
//   node scripts/audio-library.mjs list
//   node scripts/audio-library.mjs pick [--mood <분위기>] [--for <영상 id>]   # 30일 안 안 쓴 곡 중 덜 쓴 곡을 고르고 사용 기록(--for 있을 때만)
//   node scripts/audio-library.mjs check [--need 8]                          # 쓸 수 있는 곡이 모자라면 exit 1
// 규칙: 같은 분위기 중 usedBy 가 가장 적은 곡, 같으면 먼저 넣은 곡. 분위기에 맞는 곡이 없으면 전체에서 고른다.
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve, basename, extname } from "node:path";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const videoRoot = resolve(__dirname, "..");
const LIB_DIR = resolve(videoRoot, "public/audio/library");
const LIB_JSON = resolve(LIB_DIR, "library.json");
const MOODS = ["차분", "밝음", "경쾌", "따뜻", "미정"];

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
const args = isMain ? process.argv.slice(2) : [];
const cmd = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

async function load() { try { return JSON.parse(await readFile(LIB_JSON, "utf8")); } catch { return { tracks: [] }; } }
async function save(lib) { await mkdir(LIB_DIR, { recursive: true }); await writeFile(LIB_JSON, JSON.stringify(lib, null, 2) + "\n", "utf8"); }
function duration(p) { try { return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).toString().trim()).toFixed(1); } catch { return null; } }

export async function pick({ mood = null, forId = null } = {}) {
  const lib = await load();
  if (lib.tracks.length === 0) return null;
  let pool = mood ? lib.tracks.filter((t) => t.mood === mood) : lib.tracks;
  if (pool.length === 0) pool = lib.tracks;
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const recent = (t) => t.usedBy.some((u) => u.date >= cutoff) ? 1 : 0;   // 30일 안에 쓴 곡은 뒤로
  pool = [...pool].sort((a, b) => (recent(a) - recent(b)) || (a.usedBy.length - b.usedBy.length) || (a.addedAt < b.addedAt ? -1 : 1));
  const t = pool[0];
  if (forId) { t.usedBy.push({ id: forId, date: new Date().toISOString().slice(0, 10) }); await save(lib); }
  return { ...t, path: resolve(LIB_DIR, t.file) };
}

if (cmd === "add") {
  const src = args[1];
  if (!src) { console.error("add <mp3 경로> --title --mood"); process.exit(1); }
  const mood = opt("--mood", "미정");
  if (!MOODS.includes(mood)) { console.error(`--mood 는 ${MOODS.join("|")} 중 하나`); process.exit(1); }
  const lib = await load();
  const n = String(lib.tracks.length + 1).padStart(2, "0");
  const file = `lib-${n}${extname(src) || ".mp3"}`;
  await mkdir(LIB_DIR, { recursive: true });
  await copyFile(resolve(src), resolve(LIB_DIR, file));
  lib.tracks.push({ file, title: opt("--title", basename(src, extname(src))), mood, source: opt("--source", "suno"), seconds: duration(resolve(LIB_DIR, file)), addedAt: new Date().toISOString().slice(0, 10), usedBy: [] });
  await save(lib);
  console.log(`✅ 창고에 추가: ${file} · ${mood} · ${lib.tracks.at(-1).seconds}초`);
} else if (cmd === "list") {
  const lib = await load();
  for (const t of lib.tracks) console.log(`${t.file}  ${t.mood.padEnd(2)}  ${String(t.seconds ?? "?").padStart(6)}초  쓴 횟수 ${t.usedBy.length}  ${t.title}`);
  console.log(`총 ${lib.tracks.length}곡`);
} else if (cmd === "pick") {
  const t = await pick({ mood: opt("--mood", null), forId: opt("--for", null) });
  if (!t) { console.error("창고가 비어 있음"); process.exit(2); }
  console.log(t.path);
} else if (cmd === "check") {
  // 창고 건강 점검: 30일 안 안 쓴 곡(지금 쓸 수 있는 곡)이 NEED 곡 밑이면 exit 1 (보충 알림용)
  const NEED = Number(opt("--need", "8"));
  const lib = await load();
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const avail = lib.tracks.filter((t) => !t.usedBy.some((u) => u.date >= cutoff));
  const fresh = lib.tracks.filter((t) => t.usedBy.length === 0);
  const byMood = {};
  for (const t of avail) byMood[t.mood] = (byMood[t.mood] || 0) + 1;
  const line = `창고 ${lib.tracks.length}곡 · 지금 쓸 수 있는 곡 ${avail.length}(한 번도 안 쓴 곡 ${fresh.length}) · 분위기별 ${Object.entries(byMood).map(([m, n]) => `${m} ${n}`).join(", ") || "없음"}`;
  console.log(line);
  if (avail.length < NEED) { console.log(`⚠️ ${NEED}곡 밑 → 수노 창고 채우기(어사이드 02 「창고 채우기」 10곡) 필요`); process.exit(1); }
} else if (isMain) {
  console.error("사용법: add | list | pick | check"); process.exit(1);
}

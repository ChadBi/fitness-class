/**
 * 把原始示范视频转成适合手机播放的 MP4（720×1280 · 2.5Mbps · 无音轨）。
 *
 * 本机没有带 h264 编码器的 ffmpeg，所以借 Chrome：本地起一个支持 Range 的静态服务，
 * 页面里把 <video> 逐帧画到 canvas，用 captureStream + MediaRecorder 录成 MP4。
 *
 * 运行：npx tsx scripts/prep-demo-video.ts --src "E:/.../标准teas.mp4" --out .tmp-cam/demo-720.mp4
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const arg = (n: string, d = "") => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const SRC = path.resolve(arg("src", "E:/python/AIPE/AIPEdev/video/标准teas.mp4"));
const OUT = path.resolve(arg("out", ".tmp-cam/demo-720.mp4"));
const W = Number(arg("w", "720"));
const H = Number(arg("h", "1280"));
const FPS = Number(arg("fps", "30"));
const BITRATE = Number(arg("bitrate", "2500000"));

if (!fs.existsSync(SRC)) throw new Error(`视频不存在：${SRC}`);
const size = fs.statSync(SRC).size;

const srv = http.createServer((req, res) => {
  if (req.url === "/") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><meta charset="utf-8"><video id="v" src="/video" muted playsinline></video>`);
    return;
  }
  if (req.url === "/video") {
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      const start = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Number(m[2]) : size - 1;
      res.writeHead(206, {
        "content-type": "video/mp4",
        "content-range": `bytes ${start}-${end}/${size}`,
        "content-length": end - start + 1,
        "accept-ranges": "bytes",
      });
      fs.createReadStream(SRC, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "content-type": "video/mp4", "content-length": size, "accept-ranges": "bytes" });
      fs.createReadStream(SRC).pipe(res);
    }
    return;
  }
  res.writeHead(404).end();
});

const PAGE_JS = `(async () => {
  const W = ${W}, H = ${H}, FPS = ${FPS}, BITRATE = ${BITRATE};
  const v = document.getElementById("v");
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  await new Promise((r) => { if (v.readyState >= 1) r(); else v.addEventListener("loadedmetadata", r, { once: true }); });
  v.currentTime = 0;
  await new Promise((r) => { if (v.readyState >= 2) r(); else v.addEventListener("loadeddata", r, { once: true }); });

  const stream = canvas.captureStream(FPS);
  const mime = ["video/mp4;codecs=avc1.42E01F", "video/mp4", "video/webm;codecs=vp9", "video/webm"]
    .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || "";
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: BITRATE });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });

  const draw = () => {
    // 等比铺满，居中裁切（源是 9:16，目标也是 9:16，基本不用裁）
    const s = Math.max(W / v.videoWidth, H / v.videoHeight);
    const dw = v.videoWidth * s, dh = v.videoHeight * s;
    ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
  };
  await v.play();
  rec.start(1000);
  await new Promise((resolve) => {
    const tick = () => {
      draw();
      if (v.ended) return resolve();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await v.play().catch(() => {});
  rec.stop();
  await stopped;
  const blob = new Blob(chunks, { type: mime });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  const CH = 0x8000;
  for (let i = 0; i < buf.length; i += CH) bin += String.fromCharCode(...buf.subarray(i, i + CH));
  return { mime, bytes: buf.length, base64: btoa(bin) };
})()`;

async function main() {
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as { port: number }).port;
  const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome");
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
    console.log(`转码 ${path.basename(SRC)} → ${W}×${H} @ ${BITRATE / 1e6}Mbps …`);
    const r = (await page.evaluate(PAGE_JS)) as { mime: string; bytes: number; base64: string };
    const buf = Buffer.from(r.base64, "base64");
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, buf);
    console.log(`输出 ${OUT}`);
    console.log(`编码 ${r.mime}　体积 ${(buf.length / 1024 / 1024).toFixed(2)} MB（原始 ${(size / 1024 / 1024).toFixed(1)} MB）`);
  } finally {
    await browser.close();
    srv.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

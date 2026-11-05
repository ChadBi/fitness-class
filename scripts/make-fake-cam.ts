/**
 * 把真实视频转成 Chrome 假摄像头能吃的 Y4M 文件。
 *
 * 为什么需要这个：
 *   `--use-fake-device-for-media-stream` 给的是一个转动的彩色扇形，
 *   里面**没有人**。MediaPipe 检出 0/33 点，画布上自然什么都没有。
 *   用这种画面去验「骨架画出来没有」「蒙皮像不像人」，永远验不出东西——
 *   黑屏到底是没渲染，还是没人可渲染，脚本分不清。
 *
 *   `--use-file-for-fake-video-capture` 可以把任意 Y4M 当作摄像头画面。
 *   于是浏览器拿到的就是一段真人跳操的视频，整条链路（推理→骨架→蒙皮→
 *   录制→回放）都能真验。
 *
 * 为什么要用浏览器来转：
 *   本机的 ffmpeg 是 Playwright 附带的精简版（n7.0.1-playwright-build），
 *   没有 mov/mp4 解封装、没有 h264 解码、也没有 yuv4mpeg 输出，转不了。
 *   而 Chrome 自带完整的 h264 解码器——让它解码、画到 canvas、
 *   在页面里拼出 Y4M 再下载回来，是最省事的一条路。
 *
 * 运行：
 *   npx tsx scripts/make-fake-cam.ts --src .tmp-cam/seg1.mp4 --out scripts/.fake-cam.y4m --seconds 8
 */

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const SRC = path.resolve(arg("src", ".tmp-cam/seg1.mp4"));
const OUT = path.resolve(arg("out", "scripts/.fake-cam.y4m"));
const SECONDS = Number(arg("seconds", "8"));
const FPS = Number(arg("fps", "15"));
const MAX_W = Number(arg("maxw", "640"));

/**
 * 页面内构建 Y4M。
 *
 * **必须是字符串**：tsx 用 esbuild 转译并开启 keepNames，函数体里会插入
 * `__name(...)`，序列化进页面执行时直接 `ReferenceError`。
 *
 * 4:2:0 的色度用 2×2 块左上角像素近似。这是给姿态模型看的素材，
 * 不是给人看的成片，色度精度无所谓，速度更重要。
 */
const BUILD_JS = `(async () => {
  const W = window.__W, H = window.__H, FPS = window.__FPS, SECONDS = window.__SECONDS;
  const video = document.querySelector("video");
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d", { willReadFrequently: true });

  const ySize = W * H;
  const cSize = (W >> 1) * (H >> 1);
  const frameBytes = ySize + cSize * 2;
  const total = Math.round(FPS * SECONDS);

  const header = new TextEncoder().encode("YUV4MPEG2 W" + W + " H" + H + " F" + FPS + ":1 Ip A1:1 C420jpeg\\n");
  const chunks = [header];
  const frameTag = new TextEncoder().encode("FRAME\\n");

  for (let f = 0; f < total; f += 1) {
    const t = f / FPS;
    if (Math.abs(video.currentTime - t) > 0.001) {
      await new Promise((resolve) => {
        video.addEventListener("seeked", resolve, { once: true });
        video.currentTime = t;
      });
    }
    ctx.drawImage(video, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;

    const buf = new Uint8Array(frameBytes);
    // Y 平面
    for (let i = 0, p = 0; i < ySize; i += 1, p += 4) {
      buf[i] = (0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]) | 0;
    }
    // U / V 平面（4:2:0，按 2×2 块左上角取色）
    let ci = ySize;
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const p = (y * W + x) * 4;
        const r = px[p], g = px[p + 1], b = px[p + 2];
        buf[ci] = (-0.169 * r - 0.331 * g + 0.5 * b + 128) | 0;
        buf[ci + cSize] = (0.5 * r - 0.419 * g - 0.081 * b + 128) | 0;
        ci += 1;
      }
    }

    chunks.push(frameTag, buf);
    if (f % 15 === 0) window.__progress = f;
  }

  const blob = new Blob(chunks, { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "fakecam.y4m";
  document.body.appendChild(a);
  a.click();
  return { frames: total, bytes: blob.size, w: W, h: H, srcW: video.videoWidth, srcH: video.videoHeight };
})()`;

async function main() {
  if (!fs.existsSync(SRC)) throw new Error(`找不到源视频：${SRC}`);
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge");

  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });

  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 900, height: 700 } });
  const page = await ctx.newPage();

  // 不把视频塞进 public：用路由拦截把本地文件直接当 http 响应喂给页面
  const body = fs.readFileSync(SRC);
  await page.route("**/fakecam.mp4", (route) =>
    route.fulfill({ status: 200, contentType: "video/mp4", body })
  );

  /**
   * 页面必须是 http://localhost 同源，且视频走 blob。
   *
   * 直接在 about:blank 里放 `src="http://localhost/fakecam.mp4"` 会让画布
   * 变成跨域污染状态，`getImageData` 抛 SecurityError，整段转换直接失败。
   */
  await page.route("**/fakecam.html", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><meta charset="utf-8">
<body style="margin:0;background:#000">
  <video id="v" muted playsinline preload="auto"></video>
  <script>
    fetch("/fakecam.mp4")
      .then(function (r) { return r.blob(); })
      .then(function (b) { document.getElementById("v").src = URL.createObjectURL(b); });
  </script>
</body>`,
    })
  );

  try {
    await page.goto("http://localhost/fakecam.html", { waitUntil: "domcontentloaded" });

    const meta = (await page.evaluate(`(async () => {
      const v = document.querySelector("video");
      if (v.readyState < 1) {
        await new Promise((r) => {
          v.addEventListener("loadedmetadata", r, { once: true });
          v.addEventListener("error", r, { once: true });
        });
      }
      return { w: v.videoWidth, h: v.videoHeight, dur: v.duration, err: v.error ? v.error.code : 0 };
    })()`)) as { w: number; h: number; dur: number; err: number };

    if (!meta.w || !meta.h) throw new Error(`视频元数据读不到（error code ${meta.err}）`);
    console.log(`源视频 ${meta.w}×${meta.h}，时长 ${meta.dur.toFixed(1)}s`);

    // 等比缩到 maxw，宽高取偶数（4:2:0 要求）
    const scale = Math.min(1, MAX_W / meta.w);
    const W = Math.max(2, Math.round((meta.w * scale) / 2) * 2);
    const H = Math.max(2, Math.round((meta.h * scale) / 2) * 2);
    const seconds = Math.min(SECONDS, Math.max(1, meta.dur - 0.2));

    console.log(`输出 ${W}×${H} @ ${FPS}fps × ${seconds}s ≈ ${((W * H * 1.5 * FPS * seconds) / 1e6).toFixed(0)}MB`);

    const downloadPromise = page.waitForEvent("download", { timeout: 600_000 });
    // 先挂上 catch：evaluate 抛错时若留着这个悬空的 Promise，
    // Node 会以 unhandled rejection 直接退出，把真正的错误信息盖掉
    downloadPromise.catch(() => {});

    await page.evaluate(`window.__W=${W};window.__H=${H};window.__FPS=${FPS};window.__SECONDS=${seconds};`);
    let result: { frames: number; bytes: number; w: number; h: number; srcW: number; srcH: number };
    try {
      result = (await page.evaluate(BUILD_JS)) as typeof result;
    } catch (err) {
      throw new Error(`页面内拼装失败：${err instanceof Error ? err.message : String(err)}`);
    }
    console.log(`页面内拼装完成：${result.frames} 帧 / ${(result.bytes / 1e6).toFixed(1)}MB`);

    const dl = await downloadPromise;
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    await dl.saveAs(OUT);

    const size = fs.statSync(OUT).size;
    console.log(`已写入 ${OUT}  (${(size / 1e6).toFixed(1)}MB)`);
    console.log(`\n用法：Chrome 启动参数加`);
    console.log(`  --use-fake-device-for-media-stream`);
    console.log(`  --use-file-for-fake-video-capture=${OUT.replace(/\\/g, "/")}`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});

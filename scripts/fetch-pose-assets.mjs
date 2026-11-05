#!/usr/bin/env node
/**
 * 把 MediaPipe Pose Landmarker 的运行时资源准备到 public/pose/v{version}/ 下。
 *
 * 为什么需要这一步：
 *   - wasm 运行时随 npm 包一起装（node_modules/@mediapipe/tasks-vision/wasm），
 *     但浏览器要从静态资源地址加载，所以复制到 public/ 由 Next 托管。
 *   - 模型文件（.task）不在 npm 包里，需要从官方模型仓库下载。
 *
 * 资源目录带版本号（v1.1.1），配合 nginx 的 immutable 缓存策略可长期缓存。
 * wasm 与 npm 包版本必须严格一致，所以版本号直接读 package.json，不手填。
 *
 * 用法：
 *   npm run pose:assets
 *   POSE_MODEL_MIRROR=https://your-cdn/mediapipe npm run pose:assets
 *
 * 幂等：已存在且大小非 0 的文件直接跳过。
 */

import { mkdir, copyFile, stat, writeFile, readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import path from "node:path";

const gzipAsync = promisify(gzip);

const root = path.resolve(import.meta.dirname, "..");

// 该包的 exports 未暴露 ./package.json，只能按目录约定直接读磁盘
const pkgDir = path.join(root, "node_modules", "@mediapipe", "tasks-vision");
const pkgPath = path.join(pkgDir, "package.json");
if (!existsSync(pkgPath)) {
  throw new Error(`未安装 @mediapipe/tasks-vision，请先执行 npm install`);
}
const version = JSON.parse(await readFile(pkgPath, "utf8")).version;

/** 官方模型仓库；国内网络可指向自建镜像 */
const MODEL_MIRROR =
  process.env.POSE_MODEL_MIRROR?.replace(/\/+$/, "") ||
  "https://storage.googleapis.com/mediapipe-models";

const MODELS = [
  {
    file: "pose_landmarker_lite.task",
    url: `${MODEL_MIRROR}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  },
  {
    file: "pose_landmarker_full.task",
    url: `${MODEL_MIRROR}/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
  },
];

/** FilesetResolver 会按 SIMD 支持情况二选一，所以两套都要有 */
const WASM_FILES = [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
];

const outRoot = path.join(root, "public", "pose", `v${version}`);
const wasmOut = path.join(outRoot, "wasm");
const modelsOut = path.join(outRoot, "models");

const MB = 1024 * 1024;
const fmt = (n) => `${(n / MB).toFixed(1)} MB`;

async function nonEmpty(p) {
  try {
    const s = await stat(p);
    return s.size > 0 ? s.size : 0;
  } catch {
    return 0;
  }
}

async function copyWasm() {
  await mkdir(wasmOut, { recursive: true });
  let copied = 0;
  let total = 0;

  for (const name of WASM_FILES) {
    const src = path.join(pkgDir, "wasm", name);
    const dst = path.join(wasmOut, name);

    if (!existsSync(src)) {
      throw new Error(`npm 包里缺少 wasm 文件：${src}`);
    }

    const existing = await nonEmpty(dst);
    if (existing > 0) {
      console.log(`  跳过（已存在） ${name}  ${fmt(existing)}`);
      total += existing;
      continue;
    }

    await copyFile(src, dst);
    const size = await nonEmpty(dst);
    console.log(`  复制 ${name}  ${fmt(size)}`);
    total += size;
    copied += 1;
  }
  return { copied, total };
}

async function downloadModels() {
  await mkdir(modelsOut, { recursive: true });
  let downloaded = 0;
  let total = 0;

  for (const m of MODELS) {
    const dst = path.join(modelsOut, m.file);
    const existing = await nonEmpty(dst);
    if (existing > 0) {
      console.log(`  跳过（已存在） ${m.file}  ${fmt(existing)}`);
      total += existing;
      continue;
    }

    process.stdout.write(`  下载 ${m.file} … `);
    const res = await fetch(m.url, { redirect: "follow" });
    if (!res.ok) {
      throw new Error(`下载失败 ${m.file}：HTTP ${res.status}（可设置 POSE_MODEL_MIRROR 指向镜像）`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 1024) {
      throw new Error(`下载内容过小，可能不是模型文件：${m.file}（${buf.byteLength} 字节）`);
    }
    await writeFile(dst, buf);
    console.log(fmt(buf.byteLength));
    total += buf.byteLength;
    downloaded += 1;
  }
  return { downloaded, total };
}

/**
 * 预压缩 .wasm 与 .js，生成同目录的 .gz。
 *
 * 为什么不让 nginx 现场 gzip：
 *   12.9MB 的 wasm 压一次要 1–2 秒 CPU，而服务器只有 2 核。
 *   一个班 40 人同时进训练页，现场压缩会把 CPU 打满，首屏反而更慢。
 *   预压缩后 nginx 用 gzip_static 直接发，零 CPU 开销。
 *
 * 只压 .wasm/.js（压缩率 70%+）。.task 是 zip 容器，只能压 14%，
 * 额外存一份 4.7MB 不值得，让它原样走。
 */
const PREGZIP_EXT = [".wasm", ".js"];

async function precompress() {
  let made = 0;
  let total = 0;
  let saved = 0;

  for (const dir of [wasmOut, modelsOut]) {
    if (!existsSync(dir)) continue;
    for (const name of await readdir(dir)) {
      if (!PREGZIP_EXT.some((ext) => name.endsWith(ext))) continue;

      const src = path.join(dir, name);
      const dst = `${src}.gz`;
      const srcStat = await stat(src);
      const gzStat = await stat(dst).catch(() => null);

      // 幂等：.gz 比源文件新就跳过
      if (gzStat && gzStat.mtimeMs >= srcStat.mtimeMs && gzStat.size > 0) {
        total += gzStat.size;
        continue;
      }

      const out = await gzipAsync(await readFile(src), { level: 6 });
      await writeFile(dst, out);
      made += 1;
      total += out.byteLength;
      saved += srcStat.size - out.byteLength;
      console.log(`  预压缩 ${name}  ${fmt(srcStat.size)} → ${fmt(out.byteLength)}`);
    }
  }
  return { made, total, saved };
}

async function main() {
  console.log(`MediaPipe 资源准备：@mediapipe/tasks-vision@${version}`);
  console.log(`目标目录：${path.relative(root, outRoot)}`);
  console.log(`模型来源：${MODEL_MIRROR}`);

  const w = await copyWasm();
  const m = await downloadModels();
  const g = await precompress();

  const grand = w.total + m.total;
  console.log(
    `\n完成：wasm ${w.copied} 个新增 / 模型 ${m.downloaded} 个新增 / 预压缩 ${g.made} 个`
  );
  if (g.made > 0) {
    console.log(`目录合计 ${fmt(grand)}，预压缩副本 ${fmt(g.total)}（本次省 ${fmt(g.saved)} 传输）`);
  } else {
    console.log(`目录合计 ${fmt(grand)}，预压缩副本 ${fmt(g.total)}（已是最新）`);
  }
  console.log(`\n下一步：设置 NEXT_PUBLIC_POSE_ASSET_VERSION="${version}"`);
  console.log("部署：bash scripts/deploy.sh（会把整个 public/pose 同步到服务器）");
}

main().catch((err) => {
  console.error(`\n失败：${err.message}`);
  process.exit(1);
});

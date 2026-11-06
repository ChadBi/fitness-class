/**
 * 示范视频存储测试。
 *
 * 两部分：
 *  (a) 纯函数单测：src/lib/media.ts 的 id 校验、路径、Range 解析、文件头嗅探。不需要服务器。
 *  (b) HTTP 集成测试（仅在给了 --site 时运行）：对一个已经起着的服务走完整流程
 *      建临时套路 → PUT 两片 → 偏移不符 409 → 超大分片 413 → complete 各种错误 → complete
 *      → GET 全量 / Range 206 / 416 / HEAD → DELETE → 临时套路置为 ARCHIVED。
 *      本脚本不会自己启动 dev server。
 *
 * 鉴权：与 scripts/verify-record-visual.ts 一样，用 AUTH_SECRET 现签教师会话 cookie，
 *   不走登录表单（那是 server action）。教师默认是演示账号 13900000001，
 *   uid 从 DATABASE_URL 指向的库里按 loginName 查；连不到那个库时用 --uid 直接给。
 *   AUTH_SECRET / DATABASE_URL 从环境变量或项目根目录 .env 读取。
 *
 * 运行：
 *   npx tsx scripts/test-media.ts
 *   npx tsx scripts/test-media.ts --site http://localhost:3000 [--teacher 13900000001] [--uid <User.id>]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function arg(name: string, fallback = ""): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const SITE = arg("site").replace(/\/+$/, "");
const TEACHER = arg("teacher", "13900000001");
const UID_ARG = arg("uid");

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, note = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${note ? `  —— ${note}` : ""}`);
}
function throws(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* ─────────────────────────── (a) 纯函数 ─────────────────────────── */

async function unitTests() {
  console.log("\n[a] 纯函数");

  // MEDIA_DIR 在模块加载时读取，所以先设环境变量再动态 import
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "media-test-"));
  process.env.MEDIA_DIR = tmp;
  const m = await import("../src/lib/media");

  check("MEDIA_DIR 读环境变量", m.MEDIA_DIR === path.resolve(tmp), m.MEDIA_DIR);
  check("routineVideoDir", m.routineVideoDir() === path.join(tmp, "routines"));

  const id = "cmabc123def456ghi789jkl0"; // 24 位，cuid 形态
  check("合法 id", m.isMediaId(id) && !throws(() => m.assertMediaId(id)));
  check("id 长度下限 20", m.isMediaId("a".repeat(20)) && !m.isMediaId("a".repeat(19)));
  check("id 长度上限 40", m.isMediaId("a".repeat(40)) && !m.isMediaId("a".repeat(41)));
  for (const bad of ["../../../../etc/passwd", "cmabc123def456ghi789/../x", "cmabc123def456ghi789jk.", "", "cmabc123def456ghi789jk%2F", "cmabc123def456ghi789jk\0"]) {
    check(`拒绝 id ${JSON.stringify(bad)}`, throws(() => m.partPath(bad)) && throws(() => m.routineVideoPath(bad, "mp4")));
  }

  check("routineVideoRelPath 正斜杠", m.routineVideoRelPath(id, "webm") === `routines/${id}.webm`);
  check("routineVideoPath", m.routineVideoPath(id, "mp4") === path.join(tmp, "routines", `${id}.mp4`));
  check("partPath", m.partPath(id) === path.join(tmp, "routines", `${id}.part`));
  check("resolveMediaPath 越界抛错", throws(() => m.resolveMediaPath("../x.mp4")) && throws(() => m.resolveMediaPath("/etc/passwd")));
  check("resolveMediaPath 不允许解析成 MEDIA_DIR 本身", throws(() => m.resolveMediaPath(".")));

  check("baseMime 去参数", m.baseMime("Video/WebM; codecs=vp9,opus") === "video/webm");
  check("videoExtForMime mp4", m.videoExtForMime("video/mp4;codecs=avc1.42E01E") === "mp4");
  check("videoExtForMime webm", m.videoExtForMime("video/webm") === "webm");
  check("videoExtForMime 拒绝其他", m.videoExtForMime("video/quicktime") === null && m.videoExtForMime("text/html") === null);

  check("routineVideoSrc", m.routineVideoSrc(id, new Date(1700000000000)) === `/api/aerobics/routines/${id}/video?v=1700000000000`);

  const mp4Head = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const webmHead = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);
  check("嗅探 mp4", m.sniffVideoExt(mp4Head) === "mp4");
  check("嗅探 webm", m.sniffVideoExt(webmHead) === "webm");
  check("嗅探其他为 null", m.sniffVideoExt(new TextEncoder().encode("<html><body>")) === null && m.sniffVideoExt(new Uint8Array()) === null);

  // Range
  const S = 1000;
  const cases: Array<[string | null, unknown]> = [
    [null, { kind: "none" }],
    ["", { kind: "none" }],
    ["bytes=0-99", { kind: "partial", start: 0, end: 99 }],
    ["bytes=0-0", { kind: "partial", start: 0, end: 0 }],
    ["bytes=500-", { kind: "partial", start: 500, end: 999 }],
    ["bytes=0-", { kind: "partial", start: 0, end: 999 }],
    ["bytes=-100", { kind: "partial", start: 900, end: 999 }],
    ["bytes=-5000", { kind: "partial", start: 0, end: 999 }],
    ["bytes=900-5000", { kind: "partial", start: 900, end: 999 }],
    ["bytes=999-999", { kind: "partial", start: 999, end: 999 }],
    [" bytes = 10 - 20 ", { kind: "partial", start: 10, end: 20 }],
    ["BYTES=1-2", { kind: "partial", start: 1, end: 2 }],
    ["bytes=1000-", { kind: "unsatisfiable" }],
    ["bytes=1000-1001", { kind: "unsatisfiable" }],
    ["bytes=-0", { kind: "unsatisfiable" }],
    ["bytes=20-10", { kind: "none" }],
    ["bytes=-", { kind: "none" }],
    ["bytes=0-1,5-9", { kind: "none" }],
    ["items=0-1", { kind: "none" }],
    ["bytes=abc", { kind: "none" }],
    ["bytes=99999999999999999999-", { kind: "none" }],
  ];
  for (const [h, want] of cases) {
    const got = m.parseRange(h, S);
    check(`parseRange(${JSON.stringify(h)})`, eq(got, want), eq(got, want) ? "" : `得到 ${JSON.stringify(got)}`);
  }
  check("parseRange 空文件 bytes=0- → 416", eq(m.parseRange("bytes=0-", 0), { kind: "unsatisfiable" }));
  check("parseRange 空文件 bytes=-1 → 416", eq(m.parseRange("bytes=-1", 0), { kind: "unsatisfiable" }));

  // 文件操作
  await m.ensureDir();
  check("ensureDir 建出 routines/", fs.existsSync(m.routineVideoDir()));
  const free = await m.freeBytes();
  check("freeBytes > 0", Number.isFinite(free) && free > 0, `${(free / 1024 ** 3).toFixed(1)} GB`);
  check("fileSize 不存在为 null", (await m.fileSize(m.partPath(id))) === null);
  fs.writeFileSync(m.partPath(id), Buffer.from(mp4Head));
  check("fileSize", (await m.fileSize(m.partPath(id))) === mp4Head.length);
  check("readHead + 嗅探", m.sniffVideoExt(await m.readHead(m.partPath(id))) === "mp4");
  await m.removeFile(m.partPath(id));
  await m.removeFile(m.partPath(id)); // 第二次不存在也不报错
  check("removeFile 幂等", !fs.existsSync(m.partPath(id)));

  fs.rmSync(tmp, { recursive: true, force: true });
}
/* ─────────────────────────── (b) HTTP 集成 ─────────────────────────── */

function loadDotEnv() {
  const file = path.resolve(import.meta.dirname, "..", ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const mm = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!mm || process.env[mm[1]!] !== undefined) continue;
    process.env[mm[1]!] = mm[2]!.replace(/^(['"])(.*)\1$/, "$2");
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function mintToken(secret: string, uid: string, name: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid, role: "TEACHER", name, iat: now, exp: now + 3600 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

async function resolveTeacher(): Promise<{ uid: string; name: string }> {
  if (UID_ARG) return { uid: UID_ARG, name: "测试教师" };
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const u = await prisma.user.findUnique({
      where: { loginName: TEACHER },
      select: { id: true, displayName: true, role: true, status: true },
    });
    if (!u || u.role !== "TEACHER" || u.status !== "ACTIVE") {
      throw new Error(`本地库里找不到可用的教师账号 ${TEACHER}，可用 --uid 指定`);
    }
    return { uid: u.id, name: u.displayName };
  } finally {
    await prisma.$disconnect();
  }
}

const sha = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");

async function httpTests() {
  console.log(`\n[b] HTTP 集成：${SITE}`);
  loadDotEnv();
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要环境变量 AUTH_SECRET（或项目根目录 .env）");
  const { BYTES_PER_FRAME } = await import("../src/lib/pose/template");

  const teacher = await resolveTeacher();
  const cookie = `fc_session=${mintToken(secret, teacher.uid, teacher.name)}`;
  // 服务端拒绝超限分片时会提前关连接，undici 可能复用到这条已断的 keep-alive 连接（ECONNRESET）。
  // 只对「普通 body」重试一次；流式 body 无法重放，不重试。
  const api = async (p: string, init: RequestInit = {}) => {
    const go = () => fetch(`${SITE}${p}`, { ...init, headers: { cookie, ...(init.headers as Record<string, string>) } });
    try {
      return await go();
    } catch (e) {
      if (init.body instanceof ReadableStream) throw e;
      await new Promise((r) => setTimeout(r, 200));
      return go();
    }
  };

  // 未登录
  const anon = await fetch(`${SITE}/api/aerobics/routines/cmabc123def456ghi789jkl0/video`);
  check("未登录 GET → 401", anon.status === 401, String(anon.status));

  // 临时套路：走正常的创建接口
  const frameCount = 20;
  const meta = {
    name: `[test-media] 临时 ${new Date().toISOString()}`,
    description: "scripts/test-media.ts 自动创建，测试结束即停用",
    level: "LEVEL_1",
    sampleFps: 10,
    frameCount,
    durationMs: 2000,
    meta: { videoW: 640, videoH: 480, aspect: 4 / 3, model: "lite", delegate: "CPU", clampCount: 0, device: "test", appVersion: "test" },
    segments: [],
  };
  const form = new FormData();
  form.set("meta", JSON.stringify(meta));
  form.set("frames", new Blob([new Uint8Array(frameCount * BYTES_PER_FRAME)]));
  const created = await api("/api/aerobics/routines", { method: "POST", body: form });
  const createdJson = (await created.json()) as { ok: boolean; routine?: { id: string }; error?: string };
  if (!createdJson.ok || !createdJson.routine) {
    throw new Error(`创建临时套路失败：${created.status} ${createdJson.error ?? ""}`);
  }
  const id = createdJson.routine.id;
  const base = `/api/aerobics/routines/${id}/video`;
  console.log(`  临时套路 ${id}`);

  try {
    const r404 = await api(base);
    check("无视频 GET → 404", r404.status === 404, String(r404.status));

    // 两片随机字节，头部伪装成 MP4（ftyp），否则 complete 的文件头校验会拒
    const A = new Uint8Array(crypto.randomBytes(3 * 1024 * 1024 + 123));
    A.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
    const B = new Uint8Array(crypto.randomBytes(2 * 1024 * 1024 + 77));
    const total = A.length + B.length;
    const all = new Uint8Array(total);
    all.set(A, 0);
    all.set(B, A.length);

    const put = (offset: number, body: BodyInit, extra: RequestInit = {}) =>
      api(`${base}?offset=${offset}`, { method: "PUT", body, ...extra });

    let r = await put(0, A);
    let j = (await r.json()) as { ok: boolean; received?: number };
    check("PUT 第 1 片 → 200", r.status === 200 && j.received === A.length, `${r.status} received=${j.received}`);

    r = await put(A.length + 10, B);
    j = (await r.json()) as { ok: boolean; received?: number };
    check("偏移不符 → 409 + received", r.status === 409 && j.received === A.length, `${r.status} received=${j.received}`);

    r = await put(0x7fffffff, B);
    check("offset 超 400MB → 413", r.status === 413, String(r.status));

    r = await api(`${base}?offset=abc`, { method: "PUT", body: B });
    check("offset 非法 → 400", r.status === 400, String(r.status));

    // 超过 8MB 的分片：带 Content-Length 时提前拒
    r = await put(A.length, new Uint8Array(8 * 1024 * 1024 + 1));
    j = (await r.json()) as { ok: boolean; received?: number };
    check("单片 > 8MB → 413", r.status === 413, String(r.status));

    // 不带 Content-Length 的流式上传：在写入过程中拒，并把 .part 回滚到分片边界
    const big = new Uint8Array(9 * 1024 * 1024);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let o = 0; o < big.length; o += 1024 * 1024) c.enqueue(big.subarray(o, o + 1024 * 1024));
        c.close();
      },
    });
    r = await put(A.length, stream, { duplex: "half" } as RequestInit);
    check("流式单片 > 8MB → 413", r.status === 413, String(r.status));

    // 用错误偏移探测当前已收字节，确认回滚
    r = await put(1, B);
    j = (await r.json()) as { ok: boolean; received?: number };
    check("超限后 .part 回滚到分片边界", j.received === A.length, `received=${j.received}`);

    r = await put(A.length, B);
    j = (await r.json()) as { ok: boolean; received?: number };
    check("PUT 第 2 片（续传）→ 200", r.status === 200 && j.received === total, `${r.status} received=${j.received}`);

    const complete = (body: unknown) =>
      api(`${base}?action=complete`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    r = await api(`${base}?action=nope`, { method: "POST", body: "{}" });
    check("未知 action → 400", r.status === 400, String(r.status));
    r = await complete({ mime: "video/mp4", size: total + 1, offsetMs: 0 });
    j = (await r.json()) as { ok: boolean; received?: number };
    check("complete size 不符 → 409", r.status === 409 && j.received === total, String(r.status));
    r = await complete({ mime: "video/quicktime", size: total, offsetMs: 0 });
    check("complete mime 不允许 → 400", r.status === 400, String(r.status));
    r = await complete({ mime: "video/mp4", size: total, offsetMs: 10001 });
    check("complete offsetMs 越界 → 400", r.status === 400, String(r.status));
    r = await complete({ mime: "video/webm", size: total, offsetMs: 0 });
    check("complete 声明与文件头不符 → 400", r.status === 400, String(r.status));

    const MIME = "video/mp4;codecs=avc1.42E01E";
    r = await complete({ mime: MIME, size: total, offsetMs: 1234 });
    const cj = (await r.json()) as { ok: boolean; video?: { src: string; mime: string; bytes: number; offsetMs: number } };
    check(
      "complete → 200",
      r.status === 200 && cj.ok && cj.video?.mime === MIME && cj.video.bytes === total && cj.video.offsetMs === 1234,
      `${r.status} ${JSON.stringify(cj.video)}`
    );
    check("src 格式", /^\/api\/aerobics\/routines\/[a-z0-9]+\/video\?v=\d+$/i.test(cj.video?.src ?? "") && cj.video!.src.includes(id), cj.video?.src);
    const src = cj.video?.src ?? base;

    // GET 全量
    r = await api(src);
    const full = new Uint8Array(await r.arrayBuffer());
    check("GET 全量 200 且内容一致", r.status === 200 && full.length === total && sha(full) === sha(all), `${r.status} ${full.length}B`);
    check("Content-Type = 完整 mime", r.headers.get("content-type") === MIME, r.headers.get("content-type") ?? "");
    check("Accept-Ranges: bytes", r.headers.get("accept-ranges") === "bytes");
    check("Cache-Control", r.headers.get("cache-control") === "private, max-age=86400", r.headers.get("cache-control") ?? "");

    const ranged = async (range: string, start: number, end: number) => {
      const rr = await api(src, { headers: { range } });
      const body = new Uint8Array(await rr.arrayBuffer());
      const ok =
        rr.status === 206 &&
        rr.headers.get("content-range") === `bytes ${start}-${end}/${total}` &&
        rr.headers.get("content-length") === String(end - start + 1) &&
        rr.headers.get("accept-ranges") === "bytes" &&
        sha(body) === sha(all.subarray(start, end + 1));
      check(`Range ${range} → 206`, ok, `${rr.status} ${rr.headers.get("content-range")} ${body.length}B`);
    };
    await ranged("bytes=0-99", 0, 99);
    await ranged(`bytes=${A.length - 10}-${A.length + 10}`, A.length - 10, A.length + 10);
    await ranged(`bytes=${total - 500}-`, total - 500, total - 1);
    await ranged("bytes=-50", total - 50, total - 1);
    await ranged(`bytes=${total - 1}-${total + 999}`, total - 1, total - 1);

    r = await api(src, { headers: { range: `bytes=${total}-` } });
    check(
      "Range 越界 → 416 + Content-Range: bytes */size",
      r.status === 416 && r.headers.get("content-range") === `bytes */${total}`,
      `${r.status} ${r.headers.get("content-range")}`
    );

    r = await api(src, { method: "HEAD" });
    check("HEAD → 200 + Content-Length", r.status === 200 && r.headers.get("content-length") === String(total), `${r.status} ${r.headers.get("content-length")}`);

    // DELETE
    r = await api(base, { method: "DELETE" });
    check("DELETE → 200", r.status === 200, String(r.status));
    r = await api(src);
    check("删除后 GET → 404", r.status === 404, String(r.status));
    r = await api(base, { method: "DELETE" });
    const dj = (await r.json()) as { ok: boolean; alreadyEmpty?: boolean };
    check("重复 DELETE 幂等", r.status === 200 && dj.alreadyEmpty === true, String(r.status));
  } finally {
    // 不留垃圾：清视频（若中途失败）并停用临时套路
    await api(base, { method: "DELETE" }).catch(() => {});
    const arch = await api(`/api/aerobics/routines/${id}`, { method: "DELETE" }).catch(() => null);
    check("临时套路已置为 ARCHIVED", arch?.status === 200, String(arch?.status));
  }
}

async function main() {
  await unitTests();
  if (SITE) await httpTests();
  else console.log("\n[b] HTTP 集成：未给 --site，跳过");

  console.log(`\n通过 ${passed}，失败 ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

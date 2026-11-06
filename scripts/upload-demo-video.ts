/**
 * 把本地视频分片上传到指定套路的示范视频槽位。
 *
 * 走的是应用自己的接口：PUT ?offset=（每片 < 8MB）→ POST ?action=complete。
 * 鉴权与网页一致：用 AUTH_SECRET 现签教师会话 cookie。
 *
 * 运行：
 *   AUTH_SECRET=xxx npx tsx scripts/upload-demo-video.ts \
 *     --api https://tice.chaina1.com --routine <routineId> --file .tmp-cam/demo-720.mp4 \
 *     --uid <Teacher.user.id> [--offset-ms 0] [--mime video/mp4]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const arg = (n: string, d = "") => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};

const API = arg("api", "http://localhost:3000").replace(/\/+$/, "");
const ROUTINE = arg("routine");
const FILE = path.resolve(arg("file"));
const UID = arg("uid");
const NAME = arg("name", "示范视频上传");
const OFFSET_MS = Number(arg("offset-ms", "0"));
const MIME = arg("mime", "");
const CHUNK = 8 * 1024 * 1024 - 64 * 1024;

function mint(secret: string, uid: string, name: string): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid, role: "TEACHER", name, iat: now, exp: now + 1800 });
  return `${h}.${p}.${crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
}

/** 只嗅探文件头，决定 mime（服务端也会校验） */
function sniff(file: string): string {
  const head = fs.readFileSync(file).subarray(0, 16);
  if (head.subarray(4, 8).toString("latin1") === "ftyp") return "video/mp4";
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return "video/webm";
  throw new Error("不是 mp4 / webm 文件");
}

async function main() {
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要 AUTH_SECRET");
  if (!ROUTINE) throw new Error("需要 --routine");
  if (!UID) throw new Error("需要 --uid（教师 User.id）");
  if (!fs.existsSync(FILE)) throw new Error(`文件不存在：${FILE}`);

  const buf = fs.readFileSync(FILE);
  const mime = MIME || sniff(FILE);
  const cookie = `fc_session=${mint(secret, UID, NAME)}`;
  const base = `${API}/api/aerobics/routines/${ROUTINE}/video`;
  console.log(`上传 ${path.basename(FILE)}（${(buf.length / 1024 / 1024).toFixed(2)} MB，${mime}）→ ${ROUTINE}`);

  let offset = 0;
  let retries = 0;
  while (offset < buf.length) {
    const end = Math.min(buf.length, offset + CHUNK);
    const res = await fetch(`${base}?offset=${offset}`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/octet-stream" },
      body: buf.subarray(offset, end),
    }).catch(() => null);
    if (!res) {
      if (++retries > 3) throw new Error("网络中断");
      await new Promise((r) => setTimeout(r, 800 * retries));
      continue;
    }
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; received?: number; error?: string };
    if (res.status === 409 && typeof j.received === "number") {
      offset = j.received;
      continue;
    }
    if (!res.ok || !j.ok) throw new Error(`HTTP ${res.status} ${j.error ?? ""}`);
    offset = end;
    console.log(`  已上传 ${(offset / 1024 / 1024).toFixed(2)} / ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
  }

  const done = await fetch(`${base}?action=complete`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ mime, size: buf.length, offsetMs: OFFSET_MS }),
  });
  const dj = (await done.json().catch(() => ({}))) as { ok?: boolean; error?: string; video?: unknown };
  if (!done.ok || !dj.ok) throw new Error(`complete 失败：HTTP ${done.status} ${dj.error ?? ""}`);
  console.log("完成：", JSON.stringify(dj.video));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

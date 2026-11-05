// 部署验收用：用容器的 AUTH_SECRET 签一个临时会话 token（不碰密码）
const crypto = require("crypto");

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const [, , role, uid, name, sid] = process.argv;

const now = Math.floor(Date.now() / 1000);
const payload = { uid, role, name: name || "验收", iat: now, exp: now + 3600 };
if (sid) payload.sid = sid;

const h = b64({ alg: "HS256", typ: "JWT" });
const p = b64(payload);
const sig = crypto
  .createHmac("sha256", process.env.AUTH_SECRET)
  .update(`${h}.${p}`)
  .digest("base64url");

console.log(`${h}.${p}.${sig}`);

/**
 * 用 Chrome DevTools Protocol 截图（支持带登录 Cookie 的页面）
 *
 * 用法：
 *   node scripts/shot.mjs <输出.png> <url> [cookieValue] [宽] [高]
 *
 * 为什么不用 --screenshot：那样没法设置 Cookie，
 * 而设计验收最需要看的恰恰是登录之后的页面。
 * Node 22 自带 WebSocket，所以不需要任何依赖。
 */
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const [, , outPath, url, cookie, w = "1440", h = "900"] = process.argv;

if (!outPath || !url) {
  console.error("用法: node scripts/shot.mjs <out.png> <url> [cookie] [w] [h]");
  process.exit(1);
}

const PORT = 9411 + Math.floor(Math.random() * 200);
const profile = `${tmpdir()}/shot-${Date.now()}`;

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevtools() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch {
      /* 还没起来 */
    }
    await sleep(150);
  }
  throw new Error("Chrome 调试端口没起来");
}

function cdp(ws) {
  let id = 0;
  const pending = new Map();
  const events = new Map();

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) {
      (events.get(msg.method) ?? []).forEach((fn) => fn(msg.params));
    }
  });

  return {
    send(method, params = {}) {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        pending.set(msgId, { resolve, reject });
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });
    },
    once(method) {
      return new Promise((resolve) => {
        const list = events.get(method) ?? [];
        const fn = (p) => {
          events.set(method, (events.get(method) ?? []).filter((x) => x !== fn));
          resolve(p);
        };
        events.set(method, [...list, fn]);
      });
    },
  };
}

async function main() {
  await waitForDevtools();

  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, {
    method: "PUT",
  }).then((r) => r.json());

  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });

  const client = cdp(ws);
  await client.send("Page.enable");
  await client.send("Network.enable");
  await client.send("Emulation.setDeviceMetricsOverride", {
    width: Number(w),
    height: Number(h),
    deviceScaleFactor: 1,
    mobile: Number(w) < 700,
  });

  if (cookie) {
    const host = new URL(url).hostname;
    await client.send("Network.setCookie", {
      name: "fc_session",
      value: cookie,
      domain: host,
      path: "/",
      secure: true,
      httpOnly: true,
    });
  }

  const loaded = client.once("Page.loadEventFired");
  await client.send("Page.navigate", { url });
  await Promise.race([loaded, sleep(15000)]);
  // 等字体换装和流式内容
  await sleep(2200);

  // 需要在截图前跑一段 JS（比如打开弹窗）
  if (process.env.EVAL) {
    const r = await client.send("Runtime.evaluate", {
      expression: process.env.EVAL,
      returnByValue: true,
    });
    if (r?.result?.value !== undefined) console.log("[eval]", JSON.stringify(r.result.value));
    await sleep(600);
  }

  // 浅色模式：注入 class 后再等一拍
  if (process.env.LIGHT === "1") {
    await client.send("Runtime.evaluate", {
      expression: "document.documentElement.classList.add('light')",
    });
    await sleep(500);
  }

  const shot = await client.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
  });

  const abs = resolve(outPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, Buffer.from(shot.data, "base64"));
  console.log(`已保存 ${abs}`);

  ws.close();
  chrome.kill();
  process.exit(0);
}

main().catch((e) => {
  console.error("截图失败:", e.message);
  chrome.kill();
  process.exit(1);
});

// 诊断容器到 AI 接口的连通性，把 fetch 的 cause 打出来
const dns = require("dns").promises;
const https = require("https");

const HOST = "ai.wegoo.site";

async function tryFetch(label, url, headers) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
    console.log(`${label.padEnd(28)} HTTP ${r.status}  ${Date.now() - t0}ms`);
    return true;
  } catch (e) {
    const cause = e.cause ? e.cause.code || e.cause.message : "-";
    console.log(`${label.padEnd(28)} 失败 ${e.message} / cause=${cause}  ${Date.now() - t0}ms`);
    return false;
  }
}

(async () => {
  const addrs = await dns.lookup(HOST, { all: true }).catch((e) => [{ address: "DNS失败:" + e.code }]);
  console.log("解析结果:", addrs.map((a) => `${a.address} (v${a.family})`).join(", "));

  await tryFetch("直连域名", `https://${HOST}/v1/models`, { Authorization: "Bearer test" });

  for (const a of addrs) {
    if (a.address.includes(":")) continue;
    await tryFetch(`直连 ${a.address}`, `https://${a.address}/v1/models`, {
      Host: HOST,
      Authorization: "Bearer test",
    });
  }

  // 用底层 https 再试一次，能看到更原始的错误
  await new Promise((resolve) => {
    const req = https.get(
      { host: HOST, path: "/v1/models", timeout: 12000, headers: { Authorization: "Bearer test" } },
      (res) => {
        console.log("https.get 状态:", res.statusCode);
        res.resume();
        resolve();
      }
    );
    req.on("timeout", () => {
      console.log("https.get 超时");
      req.destroy();
      resolve();
    });
    req.on("error", (e) => {
      console.log("https.get 错误:", e.code || e.message);
      resolve();
    });
  });
})();

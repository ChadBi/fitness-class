// 部署验收用：在容器内部直接请求本机端口，排除 Cloudflare 往返，测真实渲染耗时
const paths = (process.env.PATHS || "/login").split(",");

(async () => {
  for (const p of paths) {
    const t0 = Date.now();
    const headers = {};
    if (process.env.TOK) headers.Cookie = `fc_session=${process.env.TOK}`;
    const r = await fetch(`http://127.0.0.1:3000${p}`, { headers, redirect: "manual" });
    console.log(`${p.padEnd(44)} ${r.status}  ${Date.now() - t0}ms`);
  }
})();

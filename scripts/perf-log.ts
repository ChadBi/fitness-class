/**
 * 路由级耗时探针：从 dev server 日志里读出每个请求的实际处理时间
 * 只解析 stdout，不改动应用代码
 */
import fs from "node:fs";

const logPath = process.argv[2] ?? "/tmp/dev-baseline.log";
const text = fs.readFileSync(logPath, "utf8");
const lines = text.split("\n");

interface Rec {
  route: string;
  compileMs: number | null;
  modules: number | null;
  reqMs: number | null;
  status: number | null;
}

const recs: Rec[] = [];
let pending: Rec | null = null;

for (const line of lines) {
  let m = line.match(/Compiling (\S+) \.\.\./);
  if (m) {
    pending = { route: m[1], compileMs: null, modules: null, reqMs: null, status: null };
    continue;
  }
  m = line.match(/Compiled (\S+) in ([\d.]+)(s|ms) \((\d+) modules\)/);
  if (m) {
    const ms = m[3] === "s" ? parseFloat(m[2]) * 1000 : parseFloat(m[2]);
    if (!pending || pending.route !== m[1]) {
      pending = { route: m[1], compileMs: null, modules: null, reqMs: null, status: null };
    }
    pending.compileMs = ms;
    pending.modules = parseInt(m[4], 10);
    recs.push(pending);
    pending = null;
    continue;
  }
  m = line.match(/(GET|POST) (\S+) (\d+) in ([\d.]+)(ms|s)/);
  if (m) {
    const ms = m[5] === "s" ? parseFloat(m[4]) * 1000 : parseFloat(m[4]);
    const route = m[2].split("?")[0];
    const hit = recs.filter((r) => r.route === route && r.reqMs === null).pop();
    if (hit) {
      hit.reqMs = ms;
      hit.status = parseInt(m[3], 10);
    } else {
      recs.push({ route, compileMs: null, modules: null, reqMs: ms, status: parseInt(m[3], 10) });
    }
  }
}

console.log("");
console.log("═══════════════════════════════════════════════════════════════════");
console.log(" 开发服务器日志拆解");
console.log("═══════════════════════════════════════════════════════════════════");
console.log(
  " " + "路由".padEnd(42) + "编译".padStart(9) + "模块".padStart(8) + "请求".padStart(10)
);
console.log("─".repeat(67));
for (const r of recs) {
  console.log(
    " " +
      r.route.padEnd(42) +
      (r.compileMs != null ? `${r.compileMs.toFixed(0)}ms` : "—").padStart(9) +
      (r.modules != null ? String(r.modules) : "—").padStart(8) +
      (r.reqMs != null ? `${r.reqMs.toFixed(0)}ms` : "—").padStart(10)
  );
}
console.log("═══════════════════════════════════════════════════════════════════");
console.log("");

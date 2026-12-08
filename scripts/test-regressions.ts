/**
 * 回归护栏（无需数据库 / 外部服务）：
 *  - 登录 IP 识别：X-Forwarded-For 必须取第一段客户端，避免 IP 限流误伤
 *  - 智能体会话历史：数据库「最近优先」结果必须反转为时间正序
 */
import { chronologicalHistory } from "../src/lib/agent/history";
import { pickClientIp } from "../src/lib/auth/client-ip";

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}${extra ? " — " + extra : ""}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? " — " + extra : ""}`);
  }
}

function main() {
  console.log("\n回归护栏单元测试\n");

  const xff = new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1, 10.0.0.2" });
  ok("XFF 取第一段客户端地址", pickClientIp(xff) === "1.2.3.4", pickClientIp(xff));

  const both = new Headers({
    "x-real-ip": "1.2.3.4",
    "x-forwarded-for": "9.9.9.9, 10.0.0.1",
  });
  ok("X-Real-IP 优先于 XFF", pickClientIp(both) === "1.2.3.4");

  ok("无请求头时回落 unknown", pickClientIp(new Headers()) === "unknown");

  const recent = ["m3", "m2", "m1"];
  const ordered = chronologicalHistory(recent);
  ok("最近优先结果反转为时间正序", ordered.join(",") === "m1,m2,m3", ordered.join(","));
  ok("反转不改变原数组", recent.join(",") === "m3,m2,m1");

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
  if (fail > 0) process.exitCode = 1;
}

main();

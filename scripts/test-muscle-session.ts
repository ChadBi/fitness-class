/**
 * 体感会话统计单元测试（纯函数）。
 */
import { emptySession, pushSample, sessionSummary } from "../src/lib/pose/muscle-session";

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
  console.log("\n体感会话统计单元测试\n");

  let s = emptySession();
  ok("初始状态为空", s.frames === 0 && s.avg === 0 && s.best === 0);

  s = pushSample(s, { score: 80, hit: true, t: 1 });
  s = pushSample(s, { score: 90, hit: true, t: 2 });
  ok("滑动平均正确", s.avg === 85, String(s.avg));
  ok("最高分正确", s.best === 90);
  ok("单帧未达稳定阈值", !s.stableHit && s.streak === 2);

  s = pushSample(s, { score: 100, hit: true, t: 3 });
  ok("连续 3 帧才稳定命中", s.stableHit && s.hitCount === 1, `streak=${s.streak}`);
  s = pushSample(s, { score: 100, hit: true, t: 4 });
  ok("稳定后不重复计数", s.hitCount === 1);

  s = pushSample(s, { score: 30, hit: false, t: 5 });
  ok("未命中打断连续", s.streak === 0 && !s.stableHit);
  ok("最长连续被保留", s.longestStreak === 4, String(s.longestStreak));

  s = pushSample(s, { score: 70, hit: true, t: 6 });
  s = pushSample(s, { score: 70, hit: true, t: 7 });
  s = pushSample(s, { score: 70, hit: true, t: 8 });
  ok("再次达标单独计一次", s.hitCount === 2, String(s.hitCount));

  let w = emptySession();
  for (let i = 0; i < 30; i++) w = pushSample(w, { score: i, hit: false, t: i }, { window: 5 });
  ok("窗口只保留最近样本", w.samples.length === 5 && w.samples[0]!.t === 25);

  ok("小结包含统计数字", /平均 2[0-9] 分/.test(sessionSummary(w)), sessionSummary(w));
  ok("原状态未被修改", emptySession().samples.length === 0);

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项\n`);
  if (fail > 0) process.exitCode = 1;
}

main();

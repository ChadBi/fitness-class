/**
 * 肌肉动作规则单元测试（纯逻辑，不需要摄像头 / 数据库）。
 * 用合成关节角验证：达标判定、失败反馈、关节高亮、缺失关节处理。
 */
import {
  actionForKeyword,
  evaluateMuscleAction,
  MUSCLE_ACTIONS,
  type MuscleAction,
} from "../src/lib/pose/muscle-actions";
import type { FrameFeatures, JointAngles } from "../src/lib/pose/types";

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

function frame(angles: JointAngles, asym: FrameFeatures["asym"] = {}, torsoTilt = 0): FrameFeatures {
  return { t: 0, angles, asym, torsoTilt, validJoints: Object.keys(angles).length };
}

function action(id: string): MuscleAction {
  const a = MUSCLE_ACTIONS.find((x) => x.id === id);
  if (!a) throw new Error(`missing action ${id}`);
  return a;
}

function main() {
  console.log("\n肌肉动作规则单元测试\n");

  const deltoid = action("deltoid-lateral-raise");
  const good = evaluateMuscleAction(
    deltoid,
    frame(
      { left_shoulder: 90, right_shoulder: 92, left_elbow: 165, right_elbow: 168 },
      { shoulder: 4 },
      3
    )
  );
  ok("侧平举达标", good.hit, `分数 ${good.score}`);
  ok("达标分数 ≥ 90", good.score >= 90);
  ok("达标反馈是肯定句", good.message.includes("动作到位"));

  const bad = evaluateMuscleAction(
    deltoid,
    frame(
      { left_shoulder: 30, right_shoulder: 32, left_elbow: 80, right_elbow: 85 },
      { shoulder: 22 },
      18
    )
  );
  ok("动作不足不判达标", !bad.hit, `分数 ${bad.score}`);
  ok("反馈带实测数值", /\d+°/.test(bad.message), bad.message);
  ok("失败时在骨架上标出肩关节", bad.highlight.left_shoulder === "bad" || bad.highlight.right_shoulder === "bad");

  const biceps = action("biceps-curl");
  const curl = evaluateMuscleAction(
    biceps,
    frame(
      { left_elbow: 55, right_elbow: 58, left_shoulder: 18, right_shoulder: 20 },
      { elbow: 5 },
      4
    )
  );
  ok("弯举达标", curl.hit, `分数 ${curl.score}`);

  const squat = action("quadriceps-squat");
  const deep = evaluateMuscleAction(
    squat,
    frame(
      { left_knee: 95, right_knee: 98, left_hip: 100, right_hip: 103 },
      { knee: 4 },
      9
    )
  );
  ok("深蹲达标", deep.hit, `分数 ${deep.score}`);

  const none = evaluateMuscleAction(deltoid, frame({}, {}, 0));
  ok("没有关键点时拒绝判定", !none.hit && none.score === 0);
  ok("缺失关节时提示进入画面", none.message.includes("摄像头"), none.message);

  ok("按肌肉关键词能找到动作", actionForKeyword("Deltoid, right")?.id === "deltoid-lateral-raise");
  ok("无关关键词不误匹配", actionForKeyword("femur") === null);

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项\n`);
  if (fail > 0) process.exitCode = 1;
}

main();

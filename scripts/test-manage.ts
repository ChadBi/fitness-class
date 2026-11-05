/**
 * 名单维护测试（直连数据库，不走 HTTP）
 * 运行：npx tsx scripts/test-manage.ts
 *
 * 起因：曾把年级写成 Y1/Y2/Y3/Y4（真实枚举是 FRESHMAN…），
 * 还用 `as unknown as Grade[]` 把类型检查绕过去，导致添加学生必 500 而 tsc 全绿。
 * 所以这里既测数据约束，也做一条**源码静态检查**，把这个具体错误钉死。
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { GRADE_LABEL } from "../src/lib/standard";

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? " — " + extra : ""}`);
  }
};

/** 递归收集 src 下的 ts/tsx */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

async function main() {
  /* ── 1. 年级枚举一致性（回归测试） ── */
  console.log("\n[1] 年级枚举与表单选项一致");
  const enumValues = new Set(["FRESHMAN", "SOPHOMORE", "JUNIOR", "SENIOR"]);
  const labelKeys = Object.keys(GRADE_LABEL);
  ok("GRADE_LABEL 的键都是合法枚举值", labelKeys.every((k) => enumValues.has(k)), labelKeys.join(","));
  ok("四个年级都在 GRADE_LABEL 里", enumValues.size === labelKeys.length);

  /* ── 2. 源码里不能再出现 Y1/Y2 这类伪枚举 ── */
  console.log("\n[2] 源码中不含伪枚举 Y1..Y4");
  const bad: string[] = [];
  for (const f of walk("src")) {
    const text = readFileSync(f, "utf-8");
    // 只匹配作为字符串字面量出现的 "Y1"…"Y4"，避免误伤注释里的 Y1_Y2 权重分组
    if (/"Y[1-4]"|'Y[1-4]'/.test(text)) bad.push(f);
  }
  ok("没有文件使用 Y1..Y4 作为年级值", bad.length === 0, bad.join(", "));

  /* ── 3. 添加学生的真实约束 ── */
  console.log("\n[3] 学生创建与约束");
  const teacher = await prisma.user.findFirst({ where: { role: "TEACHER" }, select: { id: true } });
  if (!teacher) {
    console.log("  ! 没有教师账号，跳过数据测试");
  } else {
    const cls = await prisma.classGroup.create({
      data: { name: `测试班-${Date.now()}`, schoolYear: "2026-2027", teacherId: teacher.id },
      select: { id: true },
    });

    try {
      // 每个年级都能成功创建（枚举全部可用）
      let created = 0;
      for (const g of labelKeys) {
        await prisma.student.create({
          data: {
            classId: cls.id,
            studentNo: `T${g.slice(0, 2)}${Date.now() % 100000}`,
            name: "测试生",
            gender: "M",
            grade: g as never,
          },
        });
        created++;
      }
      ok("四个年级都能创建学生", created === 4, `实际 ${created}`);

      // 学号唯一
      const dupNo = `DUP${Date.now() % 100000}`;
      await prisma.student.create({
        data: { classId: cls.id, studentNo: dupNo, name: "甲", gender: "M", grade: "FRESHMAN" },
      });
      let dupBlocked = false;
      try {
        await prisma.student.create({
          data: { classId: cls.id, studentNo: dupNo, name: "乙", gender: "F", grade: "FRESHMAN" },
        });
      } catch {
        dupBlocked = true;
      }
      ok("重复学号被数据库拒绝", dupBlocked);

      // 有成绩的学生：删除会级联带走成绩，所以业务层禁止；这里验证级联确实存在
      const stu = await prisma.student.findFirstOrThrow({
        where: { classId: cls.id },
        select: { id: true },
      });
      const batch = await prisma.batch.create({
        data: {
          classId: cls.id,
          name: "测试批次",
          schoolYear: "2026-2027",
          testDate: new Date(),
          standardVersion: "2014",
        },
        select: { id: true },
      });
      await prisma.batchResult.create({
        data: { batchId: batch.id, studentId: stu.id, grade: "及格", totalScore: 60 },
      });
      const before = await prisma.batchResult.count({ where: { studentId: stu.id } });
      await prisma.student.delete({ where: { id: stu.id } });
      const after = await prisma.batchResult.count({ where: { studentId: stu.id } });
      ok("删除学生会级联删除其成绩（所以业务层要先拦）", before === 1 && after === 0);
    } finally {
      // 无论成败都清干净
      await prisma.classGroup.delete({ where: { id: cls.id } }).catch(() => {});
    }
    ok("测试班级已清理", (await prisma.classGroup.count({ where: { id: cls.id } })) === 0);
  }

  console.log("\n" + "=".repeat(52));
  if (fail === 0) {
    console.log(`全部通过：${pass} 项`);
    process.exit(0);
  } else {
    console.log(`失败 ${fail} 项，通过 ${pass} 项`);
    process.exit(1);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

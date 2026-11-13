/**
 * v2 改造自检：多资料按份分配 + 全文尾部覆盖、填空等价答案、到期惰性收卷。
 * 运行：npm run test:exam:v2（需要本地 Postgres）
 */
import {
  allocateByMaterial,
  computeBatchSpecs,
  totalQuestions,
  type TypeCounts,
} from "../src/lib/exam/chunk";
import { gradeAttempt } from "../src/lib/exam/grade";
import { autoCloseExpiredForClass } from "../src/lib/exam/auto-close";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const snapshot = {
  type: "FILL_BLANK" as const,
  stem: "肺活量的常用单位是____。",
  options: [],
  answer: "毫升|mL|立方厘米",
  analysis: "",
  chapter: null,
  difficulty: "MEDIUM" as const,
};

function pureTests() {
  const counts: TypeCounts = { SINGLE_CHOICE: 6, MULTI_CHOICE: 4, TRUE_FALSE: 2, FILL_BLANK: 0 };
  assert(totalQuestions(counts) === 12, "题目总数");
  assert(allocateByMaterial(12, 2).join(",") === "6,6", "两份资料平均分配");
  assert(allocateByMaterial(10, 3).join(",") === "4,3,3", "三份资料余数依次分配");

  const materials = [
    { id: "m1", fileName: "甲.txt", text: "甲资料头部。" + "心肺耐力的测量原理。".repeat(1200) + "甲资料尾部考点Z。" },
    { id: "m2", fileName: "乙.txt", text: "乙资料头部。" + "柔韧性测试注意事项。".repeat(1100) + "乙资料尾部考点Y。" },
  ];
  const specs = computeBatchSpecs(materials, counts);
  assert(specs.length >= 2, "多资料至少两批，实际 " + specs.length);
  assert(specs.every((s) => s.charCount <= 12000), "每批文本不超过 12000 字");
  assert(specs.reduce((n, s) => n + totalQuestions(s.typeCounts as TypeCounts), 0) === 12, "题目总数守恒");
  const byMaterial = new Map<string, number>();
  for (const s of specs) {
    byMaterial.set(s.materialId, (byMaterial.get(s.materialId) ?? 0) + totalQuestions(s.typeCounts as TypeCounts));
  }
  assert(byMaterial.get("m1") === 6 && byMaterial.get("m2") === 6, "两份各 6 题，实际 " + JSON.stringify([...byMaterial]));
  const allText = specs.map((s) => s.text).join("\n");
  assert(allText.includes("甲资料尾部考点Z"), "第一份资料尾部被覆盖");
  assert(allText.includes("乙资料尾部考点Y"), "第二份资料尾部被覆盖");

  const rows = [{ examQuestionId: "q1", orderNo: 0, points: 2, snapshot }];
  for (const answer of ["毫升", "毫 升", "ｍｌ", "mL", "立方厘米"]) {
    const r = gradeAttempt(rows, new Map([["q1", answer]]));
    assert(r.score === 2 && r.correctCount === 1, `等价答案「${answer}」应判对`);
  }
  const wrong = gradeAttempt(rows, new Map([["q1", "千克"]]));
  assert(wrong.score === 0, "无关答案判错");

  console.log("PASS  多资料按份分配 / 全文尾部覆盖 / 填空等价答案");
}

async function dbTests() {
  const { prisma } = await import("../src/lib/db");
  const cls = await prisma.classGroup.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
  const teacher = await prisma.user.findFirst({ where: { role: "TEACHER" }, select: { id: true } });
  const student = cls
    ? await prisma.student.findFirst({ where: { classId: cls.id, status: "ACTIVE" }, select: { id: true } })
    : null;
  if (!cls || !teacher || !student) {
    console.log("SKIP  自动收卷（本地库缺少班级/教师/学生）");
    await prisma.$disconnect();
    return;
  }

  const title = "[v2自检] 到期自动收卷 " + Date.now();
  const exam = await prisma.exam.create({
    data: {
      classId: cls.id,
      createdById: teacher.id,
      title,
      status: "PUBLISHED",
      endAt: new Date(Date.now() - 60_000),
      startAt: new Date(Date.now() - 120_000),
      publishedAt: new Date(Date.now() - 120_000),
      totalPoints: 2,
    },
    select: { id: true },
  });

  let attemptId = "";
  try {
    const eq = await prisma.examQuestion.create({
      data: { examId: exam.id, snapshot: snapshot as never, points: 2, orderNo: 0 },
      select: { id: true },
    });
    const attempt = await prisma.examAttempt.create({
      data: { examId: exam.id, studentId: student.id, status: "IN_PROGRESS" },
      select: { id: true },
    });
    attemptId = attempt.id;
    await prisma.examAnswer.create({
      data: { attemptId: attempt.id, examQuestionId: eq.id, answerText: "毫升" },
    });

    const closed = await autoCloseExpiredForClass(cls.id);
    assert(closed >= 1, "至少收卷 1 场，实际 " + closed);
    const after = await prisma.exam.findUnique({ where: { id: exam.id }, select: { status: true } });
    const att = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { status: true, score: true },
    });
    assert(after?.status === "CLOSED", "考试已置 CLOSED");
    assert(att?.status === "SUBMITTED" && att.score === 2, "答卷自动交卷并判分，实际 " + JSON.stringify(att));
    console.log("PASS  到期惰性自动收卷 + 按已保存答案判分");
  } finally {
    await prisma.exam.delete({ where: { id: exam.id } }).catch(() => {});
    await prisma.$disconnect();
    void attemptId;
  }
}

async function main() {
  pureTests();
  await dbTests();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

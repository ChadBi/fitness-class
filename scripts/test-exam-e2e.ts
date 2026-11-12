/**
 * 真实数据库端到端自检：组卷 → 答题 → 交卷判分 → 幂等 → AI 报告 → 清理。
 *
 * 不通过 HTTP、不需要登录态，直接调用与接口相同的服务端逻辑。
 * 会临时写入开发库并在 finally 里全部删除；只在有演示数据的库里跑。
 * 用法: npm run test:exam:e2e
 */
import fs from "node:fs";

const NL = String.fromCharCode(10);
for (const line of fs.readFileSync(".env", "utf8").split(NL)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq < 1) continue;
  const key = t.slice(0, eq).trim();
  const value = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  if (key && !process.env[key]) process.env[key] = value;
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const TAG = "[e2e-" + Date.now() + "] ";

const QDEFS = [
  {
    type: "SINGLE_CHOICE" as const,
    stem: TAG + "肺活量的单位是什么？",
    options: ["毫升", "千克", "秒", "米"],
    answer: "A",
    analysis: "肺活量以毫升记录",
    chapter: "第一章",
    difficulty: "MEDIUM" as const,
  },
  {
    type: "MULTI_CHOICE" as const,
    stem: TAG + "以下哪些属于有氧项目？",
    options: ["跑步", "游泳", "举重", "跳远"],
    answer: "A,B",
    analysis: "",
    chapter: "第二章",
    difficulty: "MEDIUM" as const,
  },
  {
    type: "TRUE_FALSE" as const,
    stem: TAG + "BMI 与身高无关。",
    options: ["正确", "错误"],
    answer: "错误",
    analysis: "",
    chapter: "第一章",
    difficulty: "MEDIUM" as const,
  },
  {
    type: "FILL_BLANK" as const,
    stem: TAG + "肺活量的常用单位是____。",
    options: [],
    answer: "毫升",
    analysis: "",
    chapter: "第三章",
    difficulty: "MEDIUM" as const,
  },
];
const POINTS = [2, 3, 2, 3];

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { submitAttempt } = await import("../src/lib/exam/submit");
  const { ensureExamReport } = await import("../src/lib/exam/report");

  const teacher = await prisma.user.findFirst({
    where: { role: "TEACHER", status: "ACTIVE" },
    select: { id: true, displayName: true },
  });
  const cls = teacher
    ? await prisma.classGroup.findFirst({ where: { teacherId: teacher.id }, select: { id: true, name: true } })
    : null;
  const student = cls
    ? await prisma.student.findFirst({ where: { classId: cls.id, status: "ACTIVE" }, select: { id: true, name: true } })
    : null;
  if (!teacher || !cls || !student) {
    console.log("SKIP  开发库里没有教师/班级/学生演示数据，请先运行 npm run db:seed");
    return;
  }

  let bankId: string | null = null;
  let examId: string | null = null;
  try {
    const bank = await prisma.questionBank.create({
      data: { title: TAG + "题库", teacherId: teacher.id, classId: cls.id, source: "AI" },
      select: { id: true },
    });
    bankId = bank.id;

    await prisma.question.createMany({
      data: QDEFS.map((q) => ({
        bankId: bank.id,
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        analysis: q.analysis,
        chapter: q.chapter,
        difficulty: q.difficulty,
        status: "PUBLISHED" as const,
        source: "AI" as const,
      })),
    });
    const questions = await prisma.question.findMany({
      where: { bankId: bank.id },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    assert(questions.length === 4, "题库写入 4 道题");

    const exam = await prisma.exam.create({
      data: {
        classId: cls.id,
        bankId: bank.id,
        createdById: teacher.id,
        title: TAG + "考试",
        status: "PUBLISHED",
        publishedAt: new Date(),
        totalPoints: 10,
        mode: "EXAM",
      },
      select: { id: true },
    });
    examId = exam.id;

    await prisma.examQuestion.createMany({
      data: QDEFS.map((q, i) => ({
        examId: exam.id,
        questionId: questions[i]!.id,
        snapshot: q as never,
        points: POINTS[i]!,
        orderNo: i,
      })),
    });
    const eqs = await prisma.examQuestion.findMany({
      where: { examId: exam.id },
      orderBy: { orderNo: "asc" },
      select: { id: true },
    });
    assert(eqs.length === 4, "试卷快照 4 道题");

    const attempt = await prisma.examAttempt.create({
      data: { examId: exam.id, studentId: student.id },
      select: { id: true },
    });
    await prisma.examAnswer.createMany({
      data: [
        { attemptId: attempt.id, examQuestionId: eqs[0]!.id, answerText: "A" },
        { attemptId: attempt.id, examQuestionId: eqs[1]!.id, answerText: "B,A" },
        { attemptId: attempt.id, examQuestionId: eqs[2]!.id, answerText: "正确" },
        { attemptId: attempt.id, examQuestionId: eqs[3]!.id, answerText: "毫升" },
      ],
    });

    // q3 故意答错，应得 8 分 / 答对 3 题
    const first = await submitAttempt(attempt.id);
    assert(first.ok && !first.already, "首次交卷成功");
    assert(first.score === 8, "判分 8 分，实际=" + first.score);
    assert(first.correctCount === 3 && first.wrongCount === 1, "答对 3 题 / 答错 1 题");

    const again = await submitAttempt(attempt.id);
    assert(again.ok && again.already === true, "重复交卷幂等");

    const stored = await prisma.examAttempt.findUnique({
      where: { id: attempt.id },
      select: { status: true, score: true, correctCount: true, elapsedSec: true },
    });
    if (!stored) throw new Error("FAIL: 答卷未落库");
    assert(stored.status === "SUBMITTED" && stored.score === 8, "分数落库");
    assert(typeof stored.elapsedSec === "number", "用时已记录（仅展示，不计时）");

    // 一人一次：唯一约束必须挡住第二份答卷
    let duplicateBlocked = false;
    // 用静默 client：这次 create 是故意撞唯一约束，别让 Prisma 打一条吓人的 error 日志
    const { PrismaClient } = await import("@prisma/client");
    const quiet = new PrismaClient({ log: [] });
    try {
      await quiet.examAttempt.create({ data: { examId: exam.id, studentId: student.id } });
    } catch {
      duplicateBlocked = true;
    } finally {
      await quiet.$disconnect();
    }
    assert(duplicateBlocked, "不允许补考的唯一约束");

    const report = await ensureExamReport(attempt.id);
    if (!report || !report.summary) throw new Error("FAIL: 报告生成失败");
    const weak = Array.isArray(report.weakPoints) ? report.weakPoints : [];
    assert(weak.length > 0, "薄弱点已按章节聚合");

    console.log(
      "PASS  " + cls.name + " / " + student.name + "：交卷 " + first.score + " 分，" +
      "幂等 OK，一人一次 OK，报告 " + (report.model ? "AI 生成" : "降级文案") + "，薄弱点 " + weak.length + " 项"
    );
  } finally {
    if (examId) await prisma.exam.delete({ where: { id: examId } }).catch(() => {});
    if (bankId) await prisma.questionBank.delete({ where: { id: bankId } }).catch(() => {});
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

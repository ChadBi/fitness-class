/**
 * 数据库层性能探针
 * 分离三件事：Prisma 引擎冷启动、当前实现的查询耗时、优化后的查询耗时
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient({ log: [] });
const t = () => performance.now();
const fmt = (ms: number) => `${ms.toFixed(0)}ms`;

async function main() {
  /* 1. 引擎冷启动 */
  let t0 = t();
  await prisma.$queryRaw`SELECT 1`;
  const coldConnect = t() - t0;

  t0 = t();
  await prisma.$queryRaw`SELECT 1`;
  const warmConnect = t() - t0;

  const teacher = await prisma.user.findFirst({
    where: { role: "TEACHER" },
    select: { id: true },
  });
  if (!teacher) throw new Error("没有教师账号");

  /* 2. 当前 /teacher 实现：1 + N*2 次查询 */
  t0 = t();
  const classes = await prisma.classGroup.findMany({
    where: { teacherId: teacher.id, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    include: {
      _count: { select: { students: true } },
      batches: { where: { status: "ACTIVE" }, orderBy: { testDate: "desc" }, take: 1 },
    },
  });
  const curCards = await Promise.all(
    classes.map(async (c) => {
      const batch = c.batches[0] ?? null;
      let tested = 0;
      if (batch) {
        const results = await prisma.batchResult.findMany({
          where: { batchId: batch.id },
          select: { grade: true, totalScore: true },
        });
        tested = results.filter((r) => r.grade && r.grade !== "免测" && r.totalScore != null).length;
      }
      const first = await prisma.student.findFirst({
        where: { classId: c.id },
        select: { grade: true },
        orderBy: { studentNo: "asc" },
      });
      return { id: c.id, tested, grade: first?.grade };
    })
  );
  const curTeacherMs = t() - t0;

  /* 3. 优化实现：3 次查询 */
  t0 = t();
  const classes2 = await prisma.classGroup.findMany({
    where: { teacherId: teacher.id, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      schoolYear: true,
      _count: { select: { students: true } },
      batches: {
        where: { status: "ACTIVE" },
        orderBy: { testDate: "desc" },
        take: 1,
        select: { id: true, name: true, testDate: true },
      },
    },
  });
  const batchIds = classes2.map((c) => c.batches[0]?.id).filter((x): x is string => !!x);
  const [allResults, firstStudents] = await Promise.all([
    batchIds.length
      ? prisma.batchResult.groupBy({
          by: ["batchId", "grade"],
          where: { batchId: { in: batchIds } },
          _count: { _all: true },
          _avg: { totalScore: true },
        })
      : Promise.resolve([]),
    prisma.student.groupBy({
      by: ["classId"],
      where: { classId: { in: classes2.map((c) => c.id) } },
      _min: { studentNo: true },
    }),
  ]);
  const optTeacherMs = t() - t0;

  /* 4. 班级总览的 insight 查询 */
  const cls = classes2[0];
  const batchId = cls?.batches[0]?.id;
  let insightMs = 0;
  let insightSeqMs = 0;
  if (batchId) {
    t0 = t();
    await Promise.all([
      prisma.student.findMany({
        where: { classId: cls.id, status: "ACTIVE" },
        select: { id: true, studentNo: true, name: true, gender: true },
      }),
      prisma.batchResult.findMany({ where: { batchId } }),
      prisma.batch.findUnique({ where: { id: batchId }, select: { testDate: true, name: true } }),
    ]);
    insightMs = t() - t0;

    // 串行版（当前 insight.ts 里前后批次是串行的）
    t0 = t();
    const b = await prisma.batch.findUnique({
      where: { id: batchId },
      select: { testDate: true, name: true },
    });
    const prev = await prisma.batch.findFirst({
      where: { classId: cls.id, testDate: { lt: b!.testDate }, status: { not: "ARCHIVED" } },
      orderBy: { testDate: "desc" },
      select: { id: true, name: true },
    });
    if (prev) {
      await prisma.batchResult.findMany({
        where: { batchId: prev.id, grade: { not: "免测" }, totalScore: { not: null } },
        select: { studentId: true, totalScore: true },
      });
    }
    insightSeqMs = t() - t0;
  }

  /* 5. 学生首页 */
  const stu = await prisma.student.findFirst({ select: { id: true, classId: true } });
  t0 = t();
  if (stu) {
    const s = await prisma.student.findUnique({
      where: { id: stu.id },
      include: { class: { select: { name: true, schoolYear: true } } },
    });
    const bt = await prisma.batch.findFirst({
      where: { classId: s!.classId, status: "ACTIVE" },
      orderBy: { testDate: "desc" },
    });
    const r = bt
      ? await prisma.batchResult.findFirst({ where: { batchId: bt.id, studentId: s!.id } })
      : null;
    if (bt && r?.totalScore != null) {
      await prisma.batchResult.findMany({
        where: { batchId: bt.id, grade: { not: "免测" }, totalScore: { not: null } },
        select: { totalScore: true },
      });
    }
  }
  const meMs = t() - t0;

  console.log("");
  console.log("══════════════════════════════════════════════════");
  console.log(" Prisma 连接");
  console.log("══════════════════════════════════════════════════");
  console.log(` 引擎冷启动（首次查询）      ${fmt(coldConnect)}`);
  console.log(` 预热后单次查询              ${fmt(warmConnect)}`);
  console.log("");
  console.log("══════════════════════════════════════════════════");
  console.log(" 查询耗时");
  console.log("══════════════════════════════════════════════════");
  console.log(` /teacher 当前（1+N*2 次）    ${fmt(curTeacherMs)}   ${classes.length} 个班`);
  console.log(` /teacher 优化（3 次）        ${fmt(optTeacherMs)}`);
  console.log(` 班级总览基础查询（并行）      ${fmt(insightMs)}`);
  console.log(` 班级总览前后批次（串行）      ${fmt(insightSeqMs)}`);
  console.log(` 学生首页当前（串行 4 次）     ${fmt(meMs)}`);
  console.log("══════════════════════════════════════════════════");
  console.log("");

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});

import { prisma } from "./db";
import { hashPassword, initialPasswordFor, TEACHER_INITIAL_PASSWORD } from "./auth/password";
import { STANDARD } from "./standard";
import { scoreStudent } from "./scoring/engine.mjs";
import type { Gender, Grade } from "@prisma/client";

/**
 * 演示数据生成器
 *
 * 目的：让新装好的系统立刻有内容可看，方便给同事演示。
 * 安全：所有生成的班级都带 isDemo 标记，「清空演示数据」只删这些，
 *      绝不会碰真实班级和学生。
 */

export const DEMO_TEACHER_PHONE = "13900000000";
export const DEMO_STUDENT_PREFIX = "99";

const SURNAMES =
  "王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾萧田董潘袁蔡蒋余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤".split(
    ""
  );
const GIVEN_M = ["浩然", "子轩", "宇航", "博文", "俊杰", "泽宇", "天佑", "明轩", "思远", "嘉懿", "奕辰", "绍辉", "志强", "文轩", "雨泽", "睿哲"];
const GIVEN_F = ["欣怡", "梓涵", "诗琪", "雨欣", "思彤", "佳怡", "雅雯", "梦洁", "若曦", "紫涵", "语桐", "静怡", "一诺", "晨曦", "书瑶", "宛儿"];

function makeRng(seed: number) {
  let s = seed;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}'${String(sec % 60).padStart(2, "0")}"`;

const GRADE_CYCLE: Grade[] = ["FRESHMAN", "SOPHOMORE", "JUNIOR", "SENIOR"];

const GRADE_TO_LABEL: Record<Grade, "大一" | "大二" | "大三" | "大四"> = {
  FRESHMAN: "大一",
  SOPHOMORE: "大二",
  JUNIOR: "大三",
  SENIOR: "大四",
};

export interface DemoOptions {
  classCount: number;
  studentsPerClass: number;
  batchCount: number;
}

export interface DemoResult {
  teacherPhone: string;
  teacherPassword: string;
  classes: number;
  students: number;
  batches: number;
  scores: number;
}

/** 确保演示教师存在 */
async function ensureDemoTeacher() {
  const exists = await prisma.user.findUnique({
    where: { loginName: DEMO_TEACHER_PHONE },
    select: { id: true, role: true },
  });
  if (exists && exists.role === "TEACHER") return exists.id;

  const u = await prisma.user.create({
    data: {
      loginName: DEMO_TEACHER_PHONE,
      passwordHash: await hashPassword(TEACHER_INITIAL_PASSWORD),
      role: "TEACHER",
      displayName: "演示教师",
      mustChangePassword: false,
    },
    select: { id: true },
  });
  return u.id;
}

/** 生成演示班级 + 学生 + 批次 + 成绩 */
export async function generateDemoData(opts: DemoOptions): Promise<DemoResult> {
  const classCount = Math.min(Math.max(opts.classCount, 1), 6);
  const studentsPerClass = Math.min(Math.max(opts.studentsPerClass, 5), 60);
  const batchCount = Math.min(Math.max(opts.batchCount, 1), 3);

  const teacherId = await ensureDemoTeacher();
  const rnd = makeRng(Date.now() % 100000);

  // 学年与批次
  const now = new Date();
  const year = now.getFullYear();
  const schoolYear = `${year}-${year + 1}`;
  const batchSpecs = [
    { name: `${year - 1} 秋季体测`, date: new Date(`${year - 1}-10-20`) },
    { name: `${year} 春季体测`, date: new Date(`${year}-04-15`) },
    { name: `${year} 秋季体测`, date: new Date(`${year}-10-20`) },
  ].slice(-batchCount);

  let totalStudents = 0;
  let totalScores = 0;

  // 班级名在同教师同学年内必须唯一：从已有演示班级数往后编号，
  // 这样连续点两次「生成」不会撞唯一约束
  const existingDemo = await prisma.classGroup.count({
    where: { teacherId, schoolYear, isDemo: true },
  });

  for (let ci = 0; ci < classCount; ci++) {
    const classNo = existingDemo + ci + 1; // 全局班级序号，用于班级名与学号
    const grade = GRADE_CYCLE[(classNo - 1) % GRADE_CYCLE.length];
    const cls = await prisma.classGroup.create({
      data: {
        name: `演示 ${GRADE_TO_LABEL[grade]} ${classNo} 班`,
        schoolYear,
        teacherId,
        isDemo: true,
      },
      select: { id: true },
    });

    // 学生
    const students: Array<{ id: string; gender: Gender; grade: Grade }> = [];
    for (let i = 0; i < studentsPerClass; i++) {
      const gender: Gender = rnd() < 0.5 ? "M" : "F";
      const name = SURNAMES[Math.floor(rnd() * SURNAMES.length)] + (gender === "M" ? GIVEN_M[Math.floor(rnd() * GIVEN_M.length)] : GIVEN_F[Math.floor(rnd() * GIVEN_F.length)]);
      // 演示学号统一 99 开头，避免与真实学号冲突
      const studentNo = `${DEMO_STUDENT_PREFIX}${String(classNo).padStart(2, "0")}${String(i + 1).padStart(4, "0")}`;

      const s = await prisma.student.create({
        data: {
          studentNo,
          name,
          gender,
          grade,
          classId: cls.id,
          user: {
            create: {
              loginName: studentNo,
              passwordHash: await hashPassword(initialPasswordFor(studentNo)),
              role: "STUDENT",
              displayName: name,
              mustChangePassword: false,
            },
          },
        },
        select: { id: true },
      });
      students.push({ id: s.id, gender, grade });
    }
    totalStudents += students.length;

    // 批次 + 成绩
    for (const [bi, bs] of batchSpecs.entries()) {
      const batch = await prisma.batch.create({
        data: {
          classId: cls.id,
          schoolYear,
          name: bs.name,
          testDate: bs.date,
          standardVersion: "2014",
          status: "ACTIVE",
        },
        select: { id: true },
      });

      const drift = 1 + bi * 0.015; // 后面批次略好一点，方便看趋势

      for (const [si, stu] of students.entries()) {
        const male = stu.gender === "M";
        const isExempt = si === 1; // 每班固定第 2 人免测，用于验证分母剔除

        const height = male ? 165 + rnd() * 18 : 153 + rnd() * 19;
        const weight = male ? 55 + rnd() * 33 : 43 + rnd() * 25;
        const vital = Math.round((male ? 2600 + rnd() * 2700 : 1900 + rnd() * 1800) * drift);
        const sprint = Number(((male ? 6.6 + rnd() * 3.2 : 7.4 + rnd() * 3.6) / drift).toFixed(1));
        const sar = Number(((male ? -4 + rnd() * 30 : 1 + rnd() * 26) * drift).toFixed(1));
        const slj = Math.round((male ? 180 + rnd() * 100 : 125 + rnd() * 87) * drift);
        const pull = male ? Math.round(rnd() * 24 * drift) : 0;
        const situp = male ? 0 : Math.round((12 + rnd() * 48) * drift);
        const runSec = Math.round((male ? 185 + rnd() * 195 : 195 + rnd() * 145) / drift);

        const items: Record<string, string> = {
          vitalCapacity: String(vital),
          sprint50: String(sprint),
          sitAndReach: String(sar),
          standingLongJump: String(slj),
          ...(male
            ? { pullUp: String(pull), run1000: fmtTime(runSec) }
            : { sitUp60: String(situp), run800: fmtTime(runSec) }),
        };

        const measures: Record<string, string> = {
          height: height.toFixed(1),
          weight: weight.toFixed(1),
        };

        await prisma.scoreRecord.createMany({
          data: Object.entries({ ...measures, ...items }).map(([itemCode, rawValue]) => ({
            batchId: batch.id,
            studentId: stu.id,
            itemCode,
            rawValue,
            isExempt,
          })),
        });
        totalScores += Object.keys({ ...measures, ...items }).length;

        const r = scoreStudent(STANDARD, {
          gender: stu.gender,
          grade: GRADE_TO_LABEL[stu.grade],
          heightCm: Number(height.toFixed(1)),
          weightKg: Number(weight.toFixed(1)),
          items,
          isExempt,
        });

        await prisma.batchResult.create({
          data: {
            batchId: batch.id,
            studentId: stu.id,
            standardScore: r.standardScore,
            bonusScore: r.bonusScore,
            totalScore: r.totalScore,
            grade: r.grade,
            itemScores: r.breakdown as never,
            source: "COMPUTED",
          },
        });
      }
    }
  }

  return {
    teacherPhone: DEMO_TEACHER_PHONE,
    teacherPassword: TEACHER_INITIAL_PASSWORD,
    classes: classCount,
    students: totalStudents,
    batches: classCount * batchSpecs.length,
    scores: totalScores,
  };
}

/** 清空演示数据：只删 isDemo 班级，真实数据不受影响 */
export async function clearDemoData(): Promise<{ classes: number; students: number }> {
  const demoClasses = await prisma.classGroup.findMany({
    where: { isDemo: true },
    select: { id: true, _count: { select: { students: true } } },
  });
  if (demoClasses.length === 0) return { classes: 0, students: 0 };

  const students = demoClasses.reduce((a, c) => a + c._count.students, 0);

  // 学生删除会级联删掉其 User（User.studentId 为 SetNull，需先删学生对应的账号）
  const studentUsers = await prisma.user.findMany({
    where: { role: "STUDENT", student: { class: { isDemo: true } } },
    select: { id: true },
  });
  await prisma.user.deleteMany({ where: { id: { in: studentUsers.map((u) => u.id) } } });

  // 删除班级会级联删除 学生 / 批次 / 成绩 / 结果 / AI 产出
  await prisma.classGroup.deleteMany({ where: { isDemo: true } });

  // 演示教师若已无班级，一并清掉
  const teacher = await prisma.user.findUnique({
    where: { loginName: DEMO_TEACHER_PHONE },
    select: { id: true, _count: { select: { teachingClasses: true } } },
  });
  if (teacher && teacher._count.teachingClasses === 0) {
    await prisma.user.delete({ where: { id: teacher.id } });
  }

  return { classes: demoClasses.length, students };
}

/** 统计当前演示数据规模 */
export async function demoStats() {
  const classes = await prisma.classGroup.findMany({
    where: { isDemo: true },
    select: { id: true, _count: { select: { students: true, batches: true } } },
  });
  return {
    classCount: classes.length,
    studentCount: classes.reduce((a, c) => a + c._count.students, 0),
    batchCount: classes.reduce((a, c) => a + c._count.batches, 0),
  };
}

/**
 * 初始化数据：管理员、教师、班级、学生、两个批次成绩
 * 运行：npm run db:seed
 *
 * 用固定种子的伪随机数，保证每次 seed 出来的演示数据一致，便于对账。
 */
import { PrismaClient, type Gender, type Grade } from "@prisma/client";
import bcrypt from "bcryptjs";
import standardJson from "../data/standard/university-2014.json";
import { scoreStudent } from "../src/lib/scoring/engine.mjs";

const prisma = new PrismaClient();
const STANDARD = standardJson as any;

const TEACHER_INITIAL_PASSWORD = "jndx123456";

/* ── 固定种子 PRNG（mulberry32） ── */
let seed = 20261022;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (min: number, max: number) => min + rnd() * (max - min);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];

const SURNAMES = "王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾萧田董潘袁蔡蒋余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤".split("");
const GIVEN_M = ["浩然", "子轩", "宇航", "博文", "俊杰", "泽宇", "天佑", "明轩", "思远", "嘉懿", "奕辰", "绍辉", "志强", "文轩", "雨泽", "睿哲", "铭泽", "浩宇", "承泽", "景行"];
const GIVEN_F = ["欣怡", "梓涵", "诗琪", "雨欣", "思彤", "佳怡", "雅雯", "梦洁", "若曦", "紫涵", "语桐", "静怡", "一诺", "晨曦", "书瑶", "宛儿", "清妍", "曼妮", "亦菲", "沐阳"];

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}'${String(sec % 60).padStart(2, "0")}"`;

async function main() {
  console.log("清理旧数据…");
  // 删除顺序必须遵守外键：ClassGroup.teacherId 是 Restrict，必须晚于 User 之前的关联表
  await prisma.aiArtifact.deleteMany();
  await prisma.batchResult.deleteMany();
  await prisma.scoreRecord.deleteMany();
  await prisma.batch.deleteMany();
  await prisma.student.deleteMany();
  await prisma.classGroup.deleteMany();
  await prisma.user.deleteMany();

  const pwd = await bcrypt.hash(TEACHER_INITIAL_PASSWORD, 10);

  /* ── 管理员 ── */
  const admin = await prisma.user.create({
    data: {
      loginName: "13800000000",
      passwordHash: pwd,
      role: "ADMIN",
      displayName: "系统管理员",
      mustChangePassword: false,
    },
  });
  console.log(`管理员 ${admin.loginName} / ${TEACHER_INITIAL_PASSWORD}`);

  /* ── 教师 ── */
  const teachers = [];
  for (const [i, name] of ["张伟", "李静"].entries()) {
    const t = await prisma.user.create({
      data: {
        loginName: `1390000000${i + 1}`,
        passwordHash: pwd,
        role: "TEACHER",
        displayName: name,
        mustChangePassword: false,
      },
    });
    teachers.push(t);
    console.log(`教师 ${t.loginName} / ${TEACHER_INITIAL_PASSWORD}  (${name})`);
  }

  /* ── 班级 ── */
  const classSpec: Array<{ name: string; teacher: number; grade: Grade; enroll: number; size: number }> = [
    { name: "计算机 2301 班", teacher: 0, grade: "JUNIOR", enroll: 2023, size: 42 },
    { name: "计算机 2302 班", teacher: 0, grade: "JUNIOR", enroll: 2023, size: 40 },
    { name: "软件工程 2501 班", teacher: 1, grade: "FRESHMAN", enroll: 2025, size: 38 },
  ];

  const batchesSpec = [
    { name: "2025 秋季体测", schoolYear: "2025-2026", date: new Date("2025-10-20") },
    { name: "2026 春季体测", schoolYear: "2025-2026", date: new Date("2026-04-15") },
  ];

  let totalStudents = 0;
  let totalRecords = 0;

  for (const [ci, spec] of classSpec.entries()) {
    const cls = await prisma.classGroup.create({
      data: {
        name: spec.name,
        schoolYear: "2025-2026",
        teacherId: teachers[spec.teacher].id,
      },
    });

    /* ── 学生 ── */
    const students = [];
    for (let i = 0; i < spec.size; i++) {
      const gender: Gender = rnd() < 0.5 ? "M" : "F";
      const name = pick(SURNAMES) + (gender === "M" ? pick(GIVEN_M) : pick(GIVEN_F));
      const studentNo = `${spec.enroll}${String(ci + 1).padStart(2, "0")}${String(i + 1).padStart(4, "0")}`;

      const s = await prisma.student.create({
        data: {
          studentNo,
          name,
          gender,
          grade: spec.grade,
          classId: cls.id,
          user: {
            create: {
              loginName: studentNo,
              passwordHash: await bcrypt.hash(studentNo.slice(-6), 10),
              role: "STUDENT",
              displayName: name,
              mustChangePassword: false,
            },
          },
        },
      });
      students.push(s);
    }
    totalStudents += students.length;

    /* ── 两个批次成绩 ── */
    for (const [bi, bspec] of batchesSpec.entries()) {
      const batch = await prisma.batch.create({
        data: {
          classId: cls.id,
          schoolYear: bspec.schoolYear,
          name: bspec.name,
          testDate: bspec.date,
          standardVersion: "2014",
          status: "ACTIVE",
        },
      });

      for (const [si, stu] of students.entries()) {
        const male = stu.gender === "M";
        // 每班固定第 3、17 位学生免测，用于验证分母剔除
        const isExempt = si === 2 || si === 16;

        // 第二批整体比第一批好一点，便于看趋势
        const drift = bi === 1 ? 1.03 : 1;

        const height = male ? between(165, 183) : between(153, 172);
        const weight = male ? between(55, 88) : between(43, 68);
        const vital = Math.round((male ? between(2600, 5300) : between(1900, 3700)) * drift);
        const sprint = Number(((male ? between(6.6, 9.8) : between(7.4, 11.0)) / drift).toFixed(1));
        const sar = Number(((male ? between(-4, 26) : between(1, 27)) * drift).toFixed(1));
        const slj = Math.round((male ? between(180, 280) : between(125, 212)) * drift);
        const pull = male ? Math.round(between(0, 24) * drift) : null;
        const situp = male ? null : Math.round(between(12, 60) * drift);
        const runSec = Math.round((male ? between(185, 380) : between(195, 340)) / drift);

        const items: Record<string, string> = {
          vitalCapacity: String(vital),
          sprint50: String(sprint),
          sitAndReach: String(sar),
          standingLongJump: String(slj),
          ...(male ? { pullUp: String(pull), run1000: fmtTime(runSec) } : { sitUp60: String(situp), run800: fmtTime(runSec) }),
        };

        // 身高体重也按批次存（BMI 由二者实时计算，不单独存分）
        const measures: Record<string, string> = {
          height: height.toFixed(1),
          weight: weight.toFixed(1),
        };

        for (const [code, raw] of Object.entries({ ...measures, ...items })) {
          await prisma.scoreRecord.create({
            data: { batchId: batch.id, studentId: stu.id, itemCode: code, rawValue: raw, isExempt },
          });
          totalRecords++;
        }

        const result = scoreStudent(STANDARD, {
          gender: stu.gender,
          grade: mapGrade(stu.grade),
          heightCm: Number(height.toFixed(1)),
          weightKg: Number(weight.toFixed(1)),
          items,
          isExempt,
        });

        await prisma.batchResult.create({
          data: {
            batchId: batch.id,
            studentId: stu.id,
            standardScore: result.standardScore,
            bonusScore: result.bonusScore,
            totalScore: result.totalScore,
            grade: result.grade,
            itemScores: result.breakdown as any,
            source: "COMPUTED",
          },
        });
      }
      console.log(`  ${spec.name} · ${bspec.name}：${students.length} 人`);
    }
  }

  console.log(`\n完成：${classSpec.length} 个班，${totalStudents} 名学生，${totalRecords} 条成绩记录`);
  console.log(`\n登录信息：`);
  console.log(`  管理员  13800000000 / ${TEACHER_INITIAL_PASSWORD}`);
  console.log(`  教师    13900000001 / ${TEACHER_INITIAL_PASSWORD}`);
  console.log(`  学生    ${classSpec[0].enroll}010001 / 010001  （学号后六位）`);
}

function mapGrade(g: Grade): "大一" | "大二" | "大三" | "大四" {
  return ({ FRESHMAN: "大一", SOPHOMORE: "大二", JUNIOR: "大三", SENIOR: "大四" } as const)[g];
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

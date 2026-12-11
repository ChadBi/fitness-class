/**
 * 多角色智能体受控工具集（Tool Router）：
 *  - 所有数据查询与算分均由服务端代码执行，绝不让 LLM 直写 SQL
 *  - 身份边界由服务端 session 强制注入，彻底阻断跨学生/跨教师/管理员越权
 */
import type { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import type { SessionPayload } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getClassInsight, HONOR_LINE } from "@/lib/insight";
import { computeFor, type BreakdownRow } from "@/lib/items";
import { searchKnowledge } from "@/lib/kb/search";
import { GRADE_LABEL, STANDARD } from "@/lib/standard";
import type { AgentCard, AgentCitation } from "./types";

export interface OpenAiToolDef {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolExecutionOutput {
  label: string;
  summary: string;
  resultJson: string;
  citations?: AgentCitation[];
  card?: AgentCard;
}

const TOOL_LABELS: Record<string, string> = {
  search_knowledge: "检索知识库",
  get_my_fitness_profile: "读取个人体测成绩",
  simulate_score_target: "体测目标分数试算",
  get_my_aerobics_summary: "读取个人健美操记录",
  get_my_exam_summary: "读取个人考试与错题情况",
  list_my_classes: "汇总所带班级情况",
  get_class_fitness_analysis: "分析班级体测指标",
  get_student_case_detail: "查看学生个案数据",
  get_class_exam_diagnostics: "分析班级随堂考试",
  get_class_aerobics_summary: "汇总班级健美操训练",
  get_school_fitness_dashboard: "读取全校体测大盘",
  get_audit_summary: "汇总操作审计日志",
  get_system_exam_overview: "读取全校考试概览",
};

const SEARCH_KB_DEF: OpenAiToolDef = {
  type: "function",
  function: {
    name: "search_knowledge",
    description: "在当前用户有权访问的知识库（国标文件、教学课件、公共制度、授权资料）中检索相关内容。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "检索问题或关键词" },
        limit: { type: "number", description: "返回片段条数，1-10，默认 5" },
      },
      required: ["query"],
    },
  },
};

const STUDENT_TOOLS: OpenAiToolDef[] = [
  SEARCH_KB_DEF,
  {
    type: "function",
    function: {
      name: "get_my_fitness_profile",
      description: "获取当前登录学生自己的历次体测成绩、七项明细、BMI 与班级/同性别百分位。",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "simulate_score_target",
      description: "基于国标评分引擎，试算若将部分项目调整到目标成绩后，总分、标准分、附加分和等级的变化。",
      parameters: {
        type: "object",
        properties: {
          updates: {
            type: "object",
            description: "项目代码到目标原始值的映射，例如 {\"run1000\":\"3'35\\\"\",\"pullUp\":\"16\",\"vitalCapacity\":\"4600\"}",
            additionalProperties: { type: "string" },
          },
        },
        required: ["updates"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_my_aerobics_summary",
      description: "获取当前登录学生的健美操 AI 训练记录、五维平均分与主要偏差关节。",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_my_exam_summary",
      description: "获取当前登录学生已交卷的随堂考试成绩与按章节聚合的薄弱知识点。",
      parameters: { type: "object", properties: {} },
    },
  },
];

const TEACHER_TOOLS: OpenAiToolDef[] = [
  SEARCH_KB_DEF,
  {
    type: "function",
    function: {
      name: "list_my_classes",
      description: "列出当前教师名下全部在带班级的最新批次人数、均分、达标率与优秀率。",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_class_fitness_analysis",
      description: "对当前教师名下的某个班级做深度体测分析，包括等级分布、薄弱项、重点关注学生、接近评优线与历次对比。不传 classId 时默认分析第一个班。",
      parameters: {
        type: "object",
        properties: {
          classId: { type: "string", description: "班级 ID（可选）" },
          className: { type: "string", description: "班级名称关键字（可选）" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_student_case_detail",
      description: "按姓名或学号查询当前教师所带班级中某名学生的体测、健美操和随堂考试表现。",
      parameters: {
        type: "object",
        properties: {
          keyword: { type: "string", description: "学生姓名或学号" },
        },
        required: ["keyword"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_class_exam_diagnostics",
      description: "汇总当前教师发布的随堂考试成绩分布、交卷率与高频错题章节。",
      parameters: {
        type: "object",
        properties: {
          classId: { type: "string", description: "可选按班级 ID 过滤" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_class_aerobics_summary",
      description: "汇总当前教师所带班级的健美操训练次数、平均总分与五维表现。",
      parameters: {
        type: "object",
        properties: {
          classId: { type: "string", description: "可选按班级 ID 过滤" },
        },
      },
    },
  },
];

const ADMIN_TOOLS: OpenAiToolDef[] = [
  SEARCH_KB_DEF,
  {
    type: "function",
    function: {
      name: "get_school_fitness_dashboard",
      description: "获取全校只读体测宏观统计、各班达标率/均分与低于 80% 达标率的预警班级。",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_audit_summary",
      description: "汇总最近的操作审计日志（改分、名单/批次变动、资料与题库操作），识别高频或高风险操作。",
      parameters: {
        type: "object",
        properties: {
          days: { type: "number", description: "统计最近几天，1-90，默认 14" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_system_exam_overview",
      description: "只读查看全校随堂考试发布数量、答卷人数与平均得分情况。",
      parameters: { type: "object", properties: {} },
    },
  },
];

export function getToolsForRole(role: Role): OpenAiToolDef[] {
  if (role === "STUDENT") return STUDENT_TOOLS;
  if (role === "TEACHER") return TEACHER_TOOLS;
  // ADMIN 保留全校监管工具，同时可使用跨教师的班级/学生/考试/健美操查询。
  // 两组都含 search_knowledge，按函数名去重后再交给模型。
  const tools = [...ADMIN_TOOLS, ...TEACHER_TOOLS];
  return [...new Map(tools.map((tool) => [tool.function.name, tool])).values()];
}

/** TEACHER 限本人班级；ADMIN 不限。 */
function classScope(session: SessionPayload): Prisma.ClassGroupWhereInput {
  return session.role === "ADMIN" ? {} : { teacherId: session.uid };
}

/* ─────────────────────────── 工具实现 ─────────────────────────── */

async function runSearchKnowledge(session: SessionPayload, args: unknown): Promise<ToolExecutionOutput> {
  const parsed = z
    .object({ query: z.string().trim().min(1).max(400), limit: z.number().int().min(1).max(10).optional() })
    .safeParse(args);
  if (!parsed.success) {
    return { label: TOOL_LABELS.search_knowledge, summary: "检索参数为空", resultJson: JSON.stringify({ hits: [] }) };
  }
  const hits = await searchKnowledge(session, parsed.data.query, { limit: parsed.data.limit ?? 5 });
  const citations: AgentCitation[] = hits.map((h, i) => ({
    index: i + 1,
    documentId: h.documentId,
    fileName: h.fileName,
    scope: h.scope,
    section: h.section,
    excerpt: h.content.slice(0, 260),
    matchType: h.matchType,
  }));
  return {
    label: TOOL_LABELS.search_knowledge,
    summary: hits.length > 0 ? `命中 ${hits.length} 条知识片段` : "未命中相关资料",
    citations,
    resultJson: JSON.stringify({
      hits: hits.map((h, i) => ({
        citationIndex: i + 1,
        fileName: h.fileName,
        section: h.section,
        matchType: h.matchType,
        content: h.content,
      })),
    }),
  };
}

async function runStudentProfile(session: SessionPayload): Promise<ToolExecutionOutput> {
  if (!session.sid) return { label: TOOL_LABELS.get_my_fitness_profile, summary: "无学生身份", resultJson: "{}" };
  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    select: {
      id: true,
      studentNo: true,
      name: true,
      gender: true,
      grade: true,
      classId: true,
      class: { select: { name: true, schoolYear: true } },
    },
  });
  if (!student) return { label: TOOL_LABELS.get_my_fitness_profile, summary: "未找到学生档案", resultJson: "{}" };

  const results = await prisma.batchResult.findMany({
    where: { studentId: student.id, batch: { classId: student.classId } },
    orderBy: { batch: { testDate: "desc" } },
    take: 8,
    select: {
      batchId: true,
      standardScore: true,
      bonusScore: true,
      totalScore: true,
      grade: true,
      itemScores: true,
      batch: { select: { name: true, testDate: true } },
    },
  });

  const latest = results[0];
  let percentile: number | null = null;
  if (latest?.totalScore != null) {
    const peerScores = await prisma.batchResult.findMany({
      where: {
        batchId: latest.batchId,
        grade: { not: "免测" },
        totalScore: { not: null },
        student: { gender: student.gender },
      },
      select: { totalScore: true },
    });
    if (peerScores.length > 0) {
      const belowOrEq = peerScores.filter((p) => (p.totalScore ?? 0) <= latest.totalScore!).length;
      percentile = Math.round((belowOrEq / peerScores.length) * 100);
    }
  }

  const latestItems = ((latest?.itemScores as unknown as BreakdownRow[] | null) ?? []).map((r) => ({
    code: r.code,
    name: r.name,
    raw: r.raw,
    score: r.score,
    bonus: r.bonus,
    band: r.band,
    missing: r.missing ?? false,
  }));

  const card: AgentCard | undefined = latest
    ? {
        kind: "stats",
        title: `${student.class.name} · ${latest.batch.name}`,
        items: [
          { label: "总分", value: latest.totalScore != null ? latest.totalScore.toFixed(1) : latest.grade ?? "—", hint: latest.grade ?? undefined },
          { label: "标准分", value: latest.standardScore != null ? latest.standardScore.toFixed(1) : "—" },
          { label: "附加分", value: String(latest.bonusScore ?? 0) },
          { label: "同性别百分位", value: percentile != null ? `超过 ${percentile}%` : "—" },
        ],
      }
    : undefined;

  return {
    label: TOOL_LABELS.get_my_fitness_profile,
    summary: latest ? `已获取 ${results.length} 次体测记录` : "暂无体测成绩",
    card,
    resultJson: JSON.stringify({
      student: {
        name: student.name,
        studentNo: student.studentNo,
        gender: student.gender === "M" ? "男" : "女",
        grade: GRADE_LABEL[student.grade],
        className: student.class.name,
      },
      percentileAmongSameGender: percentile,
      honorLine: HONOR_LINE,
      latestBatch: latest
        ? {
            name: latest.batch.name,
            totalScore: latest.totalScore,
            standardScore: latest.standardScore,
            bonusScore: latest.bonusScore,
            grade: latest.grade,
            items: latestItems,
          }
        : null,
      history: results.map((r) => ({
        batchName: r.batch.name,
        testDate: r.batch.testDate.toISOString().slice(0, 10),
        totalScore: r.totalScore,
        grade: r.grade,
      })),
    }),
  };
}

async function runSimulateScore(session: SessionPayload, args: unknown): Promise<ToolExecutionOutput> {
  if (!session.sid) return { label: TOOL_LABELS.simulate_score_target, summary: "无学生身份", resultJson: "{}" };
  const parsed = z.object({ updates: z.record(z.string(), z.string()) }).safeParse(args);
  if (!parsed.success) {
    return { label: TOOL_LABELS.simulate_score_target, summary: "试算参数格式无效", resultJson: JSON.stringify({ error: "缺少 updates" }) };
  }

  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    select: { id: true, gender: true, grade: true, classId: true },
  });
  if (!student) return { label: TOOL_LABELS.simulate_score_target, summary: "未找到学生", resultJson: "{}" };

  const latestBatch = await prisma.batch.findFirst({
    where: { classId: student.classId, results: { some: { studentId: student.id } } },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true },
  });

  const existingRecords = latestBatch
    ? await prisma.scoreRecord.findMany({
        where: { batchId: latestBatch.id, studentId: student.id },
        select: { itemCode: true, rawValue: true, isExempt: true },
      })
    : [];

  const before = computeFor(student.gender, student.grade, existingRecords);
  const map = new Map(existingRecords.map((r) => [r.itemCode, { ...r }]));
  for (const [code, val] of Object.entries(parsed.data.updates)) {
    if (code === "height" || code === "weight" || STANDARD.items[code]) {
      map.set(code, { itemCode: code, rawValue: val, isExempt: false });
    }
  }
  const after = computeFor(student.gender, student.grade, [...map.values()]);

  return {
    label: TOOL_LABELS.simulate_score_target,
    summary: `试算总分 ${before.totalScore ?? "—"} → ${after.totalScore ?? "—"}`,
    resultJson: JSON.stringify({
      batchName: latestBatch?.name ?? "无历史批次（按空白基线模拟）",
      before: {
        standardScore: before.standardScore,
        bonusScore: before.bonusScore,
        totalScore: before.totalScore,
        grade: before.grade,
      },
      after: {
        standardScore: after.standardScore,
        bonusScore: after.bonusScore,
        totalScore: after.totalScore,
        grade: after.grade,
        breakdown: after.breakdown,
      },
      deltaTotal:
        before.totalScore != null && after.totalScore != null
          ? Math.round((after.totalScore - before.totalScore) * 10) / 10
          : null,
    }),
  };
}

async function runStudentAerobics(session: SessionPayload): Promise<ToolExecutionOutput> {
  if (!session.sid) return { label: TOOL_LABELS.get_my_aerobics_summary, summary: "无学生身份", resultJson: "{}" };
  const sessions = await prisma.aerobicSession.findMany({
    where: { studentId: session.sid },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      totalScore: true,
      dimensionScores: true,
      validFrameRatio: true,
      createdAt: true,
      routine: { select: { name: true } },
    },
  });
  return {
    label: TOOL_LABELS.get_my_aerobics_summary,
    summary: sessions.length ? `读取 ${sessions.length} 次健美操训练记录` : "暂无健美操训练记录",
    resultJson: JSON.stringify({
      experimentalNote: "健美操为浏览器端试验性动作评分，不计入国标体测总分。",
      sessions: sessions.map((s) => ({
        routineName: s.routine.name,
        totalScore: s.totalScore,
        dimensionScores: s.dimensionScores,
        validFrameRatio: s.validFrameRatio,
        date: s.createdAt.toISOString().slice(0, 10),
      })),
    }),
  };
}

async function runStudentExams(session: SessionPayload): Promise<ToolExecutionOutput> {
  if (!session.sid) return { label: TOOL_LABELS.get_my_exam_summary, summary: "无学生身份", resultJson: "{}" };
  const attempts = await prisma.examAttempt.findMany({
    where: { studentId: session.sid, status: "SUBMITTED" },
    orderBy: { submittedAt: "desc" },
    take: 10,
    select: {
      score: true,
      totalPoints: true,
      correctCount: true,
      wrongCount: true,
      submittedAt: true,
      exam: { select: { title: true } },
      report: { select: { weakPoints: true, summary: true } },
    },
  });
  return {
    label: TOOL_LABELS.get_my_exam_summary,
    summary: attempts.length ? `读取 ${attempts.length} 场已交卷考试` : "暂无已交卷考试",
    resultJson: JSON.stringify({
      attempts: attempts.map((a) => ({
        title: a.exam.title,
        score: a.score,
        totalPoints: a.totalPoints,
        correctCount: a.correctCount,
        wrongCount: a.wrongCount,
        submittedAt: a.submittedAt?.toISOString().slice(0, 10) ?? null,
        weakPoints: a.report?.weakPoints ?? [],
        summary: a.report?.summary ?? null,
      })),
    }),
  };
}

async function runTeacherListClasses(session: SessionPayload): Promise<ToolExecutionOutput> {
  const classes = await prisma.classGroup.findMany({
    where: { ...classScope(session), status: "ACTIVE" },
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
        select: { id: true, name: true },
      },
    },
  });
  const batchIds = classes.map((c) => c.batches[0]?.id).filter((x): x is string => !!x);
  const results = batchIds.length
    ? await prisma.batchResult.findMany({
        where: { batchId: { in: batchIds } },
        select: { batchId: true, grade: true, totalScore: true },
      })
    : [];

  const summaryRows = classes.map((c) => {
    const b = c.batches[0];
    const rs = b ? results.filter((r) => r.batchId === b.id && r.grade && r.grade !== "免测" && r.totalScore != null) : [];
    const tested = rs.length;
    const avg = tested ? rs.reduce((s, r) => s + (r.totalScore ?? 0), 0) / tested : null;
    const pass = rs.filter((r) => r.grade !== "不及格").length;
    const excellent = rs.filter((r) => r.grade === "优秀").length;
    return {
      classId: c.id,
      name: c.name,
      schoolYear: c.schoolYear,
      studentCount: c._count.students,
      latestBatch: b?.name ?? null,
      tested,
      avg: avg != null ? Math.round(avg * 10) / 10 : null,
      passRatePct: tested ? Math.round((pass / tested) * 1000) / 10 : null,
      excellentRatePct: tested ? Math.round((excellent / tested) * 1000) / 10 : null,
    };
  });

  const barRows = summaryRows
    .filter((r) => r.avg != null)
    .map((r) => ({
      label: r.name,
      value: r.avg!,
      sub: r.passRatePct != null ? `达标 ${r.passRatePct}%` : undefined,
    }));

  return {
    label: TOOL_LABELS.list_my_classes,
    summary: `共 ${summaryRows.length} 个在带班级`,
    card: barRows.length > 0 ? { kind: "bars", title: "各班最新均分对比", unit: "分", rows: barRows } : undefined,
    resultJson: JSON.stringify({ classes: summaryRows }),
  };
}

async function runTeacherClassAnalysis(session: SessionPayload, args: unknown): Promise<ToolExecutionOutput> {
  const parsed = z.object({ classId: z.string().optional(), className: z.string().optional() }).safeParse(args);
  const arg = parsed.success ? parsed.data : {};

  const classes = await prisma.classGroup.findMany({
    where: { ...classScope(session), status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, schoolYear: true },
  });
  if (classes.length === 0) {
    return { label: TOOL_LABELS.get_class_fitness_analysis, summary: "暂无班级", resultJson: "{}" };
  }

  let cls = classes[0]!;
  if (arg.classId) {
    const found = classes.find((c) => c.id === arg.classId);
    if (!found) return { label: TOOL_LABELS.get_class_fitness_analysis, summary: "无权访问该班级", resultJson: JSON.stringify({ error: "班级不存在或不属于你" }) };
    cls = found;
  } else if (arg.className) {
    const found = classes.find((c) => c.name.includes(arg.className!));
    if (found) cls = found;
  }

  const batch = await prisma.batch.findFirst({
    where: { classId: cls.id, status: "ACTIVE" },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true },
  });
  if (!batch) {
    return { label: TOOL_LABELS.get_class_fitness_analysis, summary: `${cls.name} 暂无测试批次`, resultJson: JSON.stringify({ className: cls.name, batch: null }) };
  }

  const ins = await getClassInsight(cls.id, batch.id);
  const card: AgentCard = {
    kind: "stats",
    title: `${cls.name} · ${batch.name}`,
    items: [
      { label: "实测/应测", value: `${ins.tested}/${ins.totalStudents}` },
      { label: "班级均分", value: ins.avg != null ? ins.avg.toFixed(1) : "—" },
      { label: "达标率", value: ins.passRate != null ? `${(ins.passRate * 100).toFixed(1)}%` : "—" },
      { label: "达评优线(≥80)", value: ins.honorRate != null ? `${(ins.honorRate * 100).toFixed(1)}%` : "—" },
    ],
  };

  return {
    label: TOOL_LABELS.get_class_fitness_analysis,
    summary: `已分析 ${cls.name}（${batch.name}）`,
    card,
    resultJson: JSON.stringify({
      className: cls.name,
      batchName: batch.name,
      totalStudents: ins.totalStudents,
      tested: ins.tested,
      exempt: ins.exempt,
      avg: ins.avg != null ? Math.round(ins.avg * 10) / 10 : null,
      passRatePct: ins.passRate != null ? Math.round(ins.passRate * 1000) / 10 : null,
      excellentRatePct: ins.excellentRate != null ? Math.round(ins.excellentRate * 1000) / 10 : null,
      honorRatePct: ins.honorRate != null ? Math.round(ins.honorRate * 1000) / 10 : null,
      distribution: ins.distribution,
      weakItems: ins.weakItems,
      focusCount: ins.focus.length,
      focusTop: ins.focus.slice(0, 10).map((f) => ({ name: f.name, studentNo: f.studentNo, total: f.total, issues: f.issues })),
      nearHonorCount: ins.honorGap.length,
      nearHonorTop: ins.honorGap.slice(0, 8),
      prev: ins.prev,
      delta: ins.delta,
    }),
  };
}

async function runTeacherStudentCase(session: SessionPayload, args: unknown): Promise<ToolExecutionOutput> {
  const parsed = z.object({ keyword: z.string().trim().min(1).max(40) }).safeParse(args);
  if (!parsed.success) {
    return { label: TOOL_LABELS.get_student_case_detail, summary: "请提供姓名或学号", resultJson: "{}" };
  }
  const kw = parsed.data.keyword;
  const student = await prisma.student.findFirst({
    where: {
      class: classScope(session),
      OR: [{ name: { contains: kw } }, { studentNo: { contains: kw } }],
    },
    select: {
      id: true,
      studentNo: true,
      name: true,
      gender: true,
      grade: true,
      class: { select: { name: true } },
      results: {
        orderBy: { batch: { testDate: "desc" } },
        take: 4,
        select: {
          totalScore: true,
          standardScore: true,
          bonusScore: true,
          grade: true,
          itemScores: true,
          batch: { select: { name: true } },
        },
      },
      examAttempts: {
        where: { status: "SUBMITTED" },
        orderBy: { submittedAt: "desc" },
        take: 4,
        select: { score: true, totalPoints: true, exam: { select: { title: true } } },
      },
      aerobicSessions: {
        orderBy: { createdAt: "desc" },
        take: 4,
        select: { totalScore: true, routine: { select: { name: true } } },
      },
    },
  });
  if (!student) {
    return { label: TOOL_LABELS.get_student_case_detail, summary: "未在本班学生中找到匹配记录", resultJson: JSON.stringify({ found: false }) };
  }
  return {
    label: TOOL_LABELS.get_student_case_detail,
    summary: `已读取 ${student.name}（${student.class.name}）档案`,
    resultJson: JSON.stringify({
      found: true,
      name: student.name,
      studentNo: student.studentNo,
      gender: student.gender === "M" ? "男" : "女",
      grade: GRADE_LABEL[student.grade],
      className: student.class.name,
      fitnessResults: student.results.map((r) => ({
        batch: r.batch.name,
        totalScore: r.totalScore,
        grade: r.grade,
        items: ((r.itemScores as unknown as BreakdownRow[] | null) ?? []).map((x) => ({ name: x.name, raw: x.raw, score: x.score })),
      })),
      examAttempts: student.examAttempts.map((e) => ({ title: e.exam.title, score: e.score, totalPoints: e.totalPoints })),
      aerobicSessions: student.aerobicSessions.map((a) => ({ routine: a.routine.name, score: a.totalScore })),
    }),
  };
}

async function runTeacherExams(session: SessionPayload, args: unknown): Promise<ToolExecutionOutput> {
  const parsed = z.object({ classId: z.string().optional() }).safeParse(args);
  const classId = parsed.success ? parsed.data.classId : undefined;

  const exams = await prisma.exam.findMany({
    where: {
      class: classScope(session),
      ...(classId ? { classId } : {}),
      status: { not: "DRAFT" },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      id: true,
      title: true,
      status: true,
      totalPoints: true,
      class: { select: { name: true } },
      attempts: {
        where: { status: "SUBMITTED" },
        select: { score: true, report: { select: { weakPoints: true } } },
      },
    },
  });

  const rows = exams.map((e) => {
    const scores = e.attempts.map((a) => a.score ?? 0);
    const avg = scores.length ? Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 10) / 10 : null;
    const chapterWrong = new Map<string, { wrong: number; total: number }>();
    for (const a of e.attempts) {
      const wps = Array.isArray(a.report?.weakPoints)
        ? (a.report.weakPoints as Array<{ chapter?: string; wrongCount?: number; totalCount?: number }>)
        : [];
      for (const w of wps) {
        const key = w.chapter || "未分章";
        const cur = chapterWrong.get(key) ?? { wrong: 0, total: 0 };
        cur.wrong += w.wrongCount ?? 0;
        cur.total += w.totalCount ?? 0;
        chapterWrong.set(key, cur);
      }
    }
    const topWeakChapters = [...chapterWrong.entries()]
      .sort((a, b) => b[1].wrong - a[1].wrong)
      .slice(0, 4)
      .map(([chapter, c]) => ({ chapter, wrongCount: c.wrong, totalCount: c.total }));

    return {
      title: e.title,
      className: e.class.name,
      status: e.status,
      totalPoints: e.totalPoints,
      submittedCount: e.attempts.length,
      avgScore: avg,
      topWeakChapters,
    };
  });

  return {
    label: TOOL_LABELS.get_class_exam_diagnostics,
    summary: `汇总 ${rows.length} 场随堂考试`,
    resultJson: JSON.stringify({ exams: rows }),
  };
}

async function runTeacherAerobics(session: SessionPayload, args: unknown): Promise<ToolExecutionOutput> {
  const parsed = z.object({ classId: z.string().optional() }).safeParse(args);
  const classId = parsed.success ? parsed.data.classId : undefined;
  const classes = await prisma.classGroup.findMany({
    where: { ...classScope(session), status: "ACTIVE", ...(classId ? { id: classId } : {}) },
    select: { id: true, name: true },
  });
  const classIds = classes.map((c) => c.id);
  if (classIds.length === 0) {
    return { label: TOOL_LABELS.get_class_aerobics_summary, summary: "暂无班级", resultJson: "{}" };
  }
  const sessions = await prisma.aerobicSession.findMany({
    where: { classId: { in: classIds } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { classId: true, totalScore: true, routine: { select: { name: true } } },
  });
  const valid = sessions.filter((s) => s.totalScore != null);
  const avg = valid.length ? Math.round((valid.reduce((s, x) => s + x.totalScore!, 0) / valid.length) * 10) / 10 : null;
  return {
    label: TOOL_LABELS.get_class_aerobics_summary,
    summary: `近期共 ${sessions.length} 次训练记录`,
    resultJson: JSON.stringify({
      experimentalNote: "健美操训练为试验性客户端评分，不计入国标成绩。",
      sessionCount: sessions.length,
      avgTotalScore: avg,
    }),
  };
}

async function runAdminDashboard(): Promise<ToolExecutionOutput> {
  const [teacherCount, studentCount, classCount, classes] = await Promise.all([
    prisma.user.count({ where: { role: "TEACHER", status: "ACTIVE" } }),
    prisma.student.count({ where: { status: "ACTIVE" } }),
    prisma.classGroup.count({ where: { status: "ACTIVE" } }),
    prisma.classGroup.findMany({
      where: { status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        teacher: { select: { displayName: true } },
        _count: { select: { students: true } },
        batches: { where: { status: "ACTIVE" }, orderBy: { testDate: "desc" }, take: 1, select: { id: true, name: true } },
      },
    }),
  ]);
  const batchIds = classes.map((c) => c.batches[0]?.id).filter((x): x is string => !!x);
  const results = batchIds.length
    ? await prisma.batchResult.findMany({
        where: { batchId: { in: batchIds } },
        select: { batchId: true, grade: true, totalScore: true },
      })
    : [];

  const rows = classes.map((c) => {
    const b = c.batches[0];
    const rs = b ? results.filter((r) => r.batchId === b.id && r.grade && r.grade !== "免测" && r.totalScore != null) : [];
    const tested = rs.length;
    const avg = tested ? Math.round((rs.reduce((s, r) => s + (r.totalScore ?? 0), 0) / tested) * 10) / 10 : null;
    const passRatePct = tested ? Math.round((rs.filter((r) => r.grade !== "不及格").length / tested) * 1000) / 10 : null;
    return {
      className: c.name,
      teacher: c.teacher.displayName,
      studentCount: c._count.students,
      tested,
      avg,
      passRatePct,
      latestBatch: b?.name ?? null,
    };
  });

  const alerts = rows.filter((r) => r.passRatePct != null && r.passRatePct < 80);
  const barRows = rows
    .filter((r) => r.passRatePct != null)
    .slice(0, 12)
    .map((r) => ({ label: r.className, value: r.passRatePct!, sub: `${r.teacher} · 均分 ${r.avg ?? "—"}` }));

  return {
    label: TOOL_LABELS.get_school_fitness_dashboard,
    summary: `全校 ${classCount} 个班 / ${studentCount} 名学生`,
    card: barRows.length > 0 ? { kind: "bars", title: "各班体测达标率", unit: "%", rows: barRows } : undefined,
    resultJson: JSON.stringify({
      teacherCount,
      studentCount,
      classCount,
      alertClassesBelow80Pct: alerts,
      classes: rows,
    }),
  };
}

async function runAdminAudit(args: unknown): Promise<ToolExecutionOutput> {
  const parsed = z.object({ days: z.number().int().min(1).max(90).optional() }).safeParse(args);
  const days = parsed.success ? parsed.data.days ?? 14 : 14;
  const since = new Date(Date.now() - days * 86400_000);

  const [grouped, recent] = await Promise.all([
    prisma.auditLog.groupBy({
      by: ["action"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.auditLog.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { actorName: true, actorRole: true, action: true, summary: true, createdAt: true },
    }),
  ]);

  return {
    label: TOOL_LABELS.get_audit_summary,
    summary: `近 ${days} 天共 ${grouped.reduce((s, g) => s + g._count._all, 0)} 条审计记录`,
    resultJson: JSON.stringify({
      days,
      byAction: grouped.map((g) => ({ action: g.action, count: g._count._all })),
      recent: recent.map((r) => ({
        actor: `${r.actorName}(${r.actorRole})`,
        action: r.action,
        summary: r.summary,
        time: r.createdAt.toISOString(),
      })),
    }),
  };
}

async function runAdminExamOverview(): Promise<ToolExecutionOutput> {
  const exams = await prisma.exam.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      title: true,
      status: true,
      totalPoints: true,
      class: { select: { name: true, teacher: { select: { displayName: true } } } },
      _count: { select: { questions: true, attempts: true } },
    },
  });
  return {
    label: TOOL_LABELS.get_system_exam_overview,
    summary: `全校共 ${exams.length} 场近期考试`,
    resultJson: JSON.stringify({
      totalExams: exams.length,
      publishedCount: exams.filter((e) => e.status !== "DRAFT").length,
      totalAttempts: exams.reduce((s, e) => s + e._count.attempts, 0),
      exams: exams.map((e) => ({
        title: e.title,
        className: e.class.name,
        teacher: e.class.teacher.displayName,
        status: e.status,
        questions: e._count.questions,
        attempts: e._count.attempts,
      })),
    }),
  };
}

export async function executeAgentTool(
  session: SessionPayload,
  name: string,
  rawArgs: unknown
): Promise<ToolExecutionOutput> {
  const allowed = new Set(getToolsForRole(session.role).map((t) => t.function.name));
  if (!allowed.has(name)) {
    return {
      label: name,
      summary: "当前角色无权调用此工具",
      resultJson: JSON.stringify({ error: "无权调用此工具" }),
    };
  }

  switch (name) {
    case "search_knowledge":
      return runSearchKnowledge(session, rawArgs);
    case "get_my_fitness_profile":
      return runStudentProfile(session);
    case "simulate_score_target":
      return runSimulateScore(session, rawArgs);
    case "get_my_aerobics_summary":
      return runStudentAerobics(session);
    case "get_my_exam_summary":
      return runStudentExams(session);
    case "list_my_classes":
      return runTeacherListClasses(session);
    case "get_class_fitness_analysis":
      return runTeacherClassAnalysis(session, rawArgs);
    case "get_student_case_detail":
      return runTeacherStudentCase(session, rawArgs);
    case "get_class_exam_diagnostics":
      return runTeacherExams(session, rawArgs);
    case "get_class_aerobics_summary":
      return runTeacherAerobics(session, rawArgs);
    case "get_school_fitness_dashboard":
      return runAdminDashboard();
    case "get_audit_summary":
      return runAdminAudit(rawArgs);
    case "get_system_exam_overview":
      return runAdminExamOverview();
    default:
      return { label: name, summary: "未知工具", resultJson: JSON.stringify({ error: "未知工具" }) };
  }
}

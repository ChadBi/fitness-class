/**
 * 组卷与考试列表。
 *
 * 组卷只从 PUBLISHED 题目里抽题，并在发布的瞬间把题目深拷贝成
 * ExamQuestion.snapshot——之后改题库、删题目都不会污染历史成绩。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { requireExamTeacher } from "@/lib/exam/access";
import { questionSnapshotSchema } from "@/lib/exam/types";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  classId: z.string().min(1),
  bankId: z.string().min(1),
  title: z.string().trim().min(1, "请填写考试名称").max(100),
  count: z.number().int().min(1).max(50),
  /** 留空则逐题取 Question.points */
  points: z.number().min(0.5).max(100).optional(),
  /** 换一套卷时换个种子，同种子结果稳定 */
  seed: z.number().int().min(0).max(2_000_000_000).optional(),
  startAt: z.string().trim().min(1).optional(),
  endAt: z.string().trim().min(1).optional(),
});

function parseDate(s?: string): Date | null | undefined {
  if (s === undefined) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 洗牌后按章节轮询抽题：既随机，又避免整卷集中在同一知识点 */
function pickQuestions<T extends { chapter: string | null }>(all: T[], count: number, seed?: number): T[] {
  const shuffled = all.slice();
  let s = seed ?? Math.floor(Math.random() * 2_000_000_000);
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const a = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = a;
  }

  const groups = new Map<string, T[]>();
  for (const q of shuffled) {
    const key = q.chapter?.trim() || "__none__";
    const g = groups.get(key) ?? [];
    g.push(q);
    groups.set(key, g);
  }

  const keys = Array.from(groups.keys());
  const out: T[] = [];
  while (out.length < count) {
    let added = false;
    for (const key of keys) {
      const g = groups.get(key)!;
      if (g.length) {
        out.push(g.shift()!);
        added = true;
        if (out.length >= count) break;
      }
    }
    if (!added) break;
  }
  return out;
}

export async function POST(req: Request) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    const { classId, bankId, title, count, points, seed } = parsed.data;

    // 班级归属校验在这里完成；TEACHER 的题库边界仍是 teacherId，ADMIN 不限归属
    const session = await requireExamTeacher(classId);
    const bank = await prisma.questionBank.findFirst({
      where: {
        id: bankId,
        ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }),
      },
      select: { id: true, title: true },
    });
    if (!bank) return jsonBadRequest("题库不存在");

    const startAt = parseDate(parsed.data.startAt);
    const endAt = parseDate(parsed.data.endAt);
    if (startAt === null || endAt === null) return jsonBadRequest("考试时间格式不合法");
    if (startAt && endAt && startAt >= endAt) return jsonBadRequest("结束时间必须晚于开始时间");

    const all = await prisma.question.findMany({
      where: { bankId, status: "PUBLISHED" },
      take: 200,
      select: {
        id: true,
        type: true,
        stem: true,
        options: true,
        answer: true,
        analysis: true,
        difficulty: true,
        chapter: true,
        points: true,
      },
    });
    if (all.length === 0) return jsonBadRequest("该题库还没有已审核的题目，请先在题库页审核通过");
    if (all.length < count) {
      return jsonBadRequest(`已审核题目只有 ${all.length} 道，不足 ${count} 道`);
    }
    // 不再取最老的前 N 道：洗牌后按章节轮询，兼顾随机与知识点覆盖
    const questions = pickQuestions(all, count, seed);
    const perQuestionPoints = questions.map((q) => points ?? (Number(q.points) || 2));
    const totalPoints = perQuestionPoints.reduce((s, p) => s + p, 0);

    const snapshots = questions.map((q) =>
      questionSnapshotSchema.parse({
        type: q.type,
        stem: q.stem,
        options: Array.isArray(q.options) ? (q.options as unknown[]).map(String) : [],
        answer: q.answer,
        analysis: q.analysis ?? "",
        chapter: q.chapter,
        difficulty: q.difficulty,
      })
    );

    const exam = await prisma.$transaction(async (tx) => {
      const created = await tx.exam.create({
        data: {
          classId,
          bankId,
          createdById: session.uid,
          title,
          mode: "EXAM",
          status: "DRAFT",
          startAt: startAt ?? null,
          endAt: endAt ?? null,
          totalPoints,
        },
        select: { id: true },
      });
      await tx.examQuestion.createMany({
        data: snapshots.map((s, i) => ({
          examId: created.id,
          questionId: questions[i]!.id,
          snapshot: s as never,
          points: perQuestionPoints[i]!,
          orderNo: i,
        })),
      });
      return created;
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_CREATE",
      summary: `组卷：${title}（${questions.length} 题）`,
      classId,
      detail: { examId: exam.id, bankId, count: questions.length },
    });

    return NextResponse.json({ ok: true, examId: exam.id, questionCount: questions.length });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET() {
  try {
    const session = await requireExamTeacher();
    const exams = await prisma.exam.findMany({
      where: session.role === "ADMIN" ? {} : { class: { teacherId: session.uid } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        startAt: true,
        endAt: true,
        totalPoints: true,
        publishedAt: true,
        createdAt: true,
        class: { select: { id: true, name: true } },
        _count: { select: { attempts: true } },
      },
    });
    return NextResponse.json({ ok: true, exams });
  } catch (err) {
    return jsonError(err);
  }
}

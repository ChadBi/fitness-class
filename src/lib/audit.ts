import { prisma } from "@/lib/db";
import type { Role } from "@prisma/client";

/**
 * 操作审计
 *
 * 只记录「事后可能被追问」的操作：改分、动名单、动批次。
 * 不做全量埋点——日志没人看就等于没有，关键几条要能一眼说清。
 *
 * 写日志失败绝不能影响主流程，所以整段 try/catch 吞掉。
 */

export interface AuditInput {
  actorId: string;
  actorName: string;
  actorRole: Role | string;
  action: string;
  summary: string;
  classId?: string | null;
  batchId?: string | null;
  studentId?: string | null;
  detail?: unknown;
}

export async function logAudit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: input.actorId,
        actorName: input.actorName,
        actorRole: String(input.actorRole),
        action: input.action,
        summary: input.summary,
        classId: input.classId ?? null,
        batchId: input.batchId ?? null,
        studentId: input.studentId ?? null,
        detail: (input.detail ?? null) as never,
      },
    });
  } catch (e) {
    // 审计失败不能阻断业务，但要留下痕迹
    console.error("[audit] 写入失败：", e instanceof Error ? e.message : e);
  }
}

export const ACTION_LABEL: Record<string, string> = {
  SCORE_SAVE: "保存成绩",
  STUDENT_ADD: "添加学生",
  STUDENT_UPDATE: "修改学生",
  STUDENT_DELETE: "删除学生",
  STUDENT_TRANSFER: "学生转班",
  BATCH_CREATE: "新建批次",
  BATCH_RENAME: "批次改名",
  BATCH_DELETE: "删除批次",
  CLASS_CREATE: "新建班级",
  CLASS_RENAME: "班级改名",
  CLASS_DELETE: "删除班级",
  AEROBICS_RECORD: "录制健美操模板",
  AEROBICS_ARCHIVE: "停用健美操模板",
  AEROBICS_VIDEO: "健美操示范视频",
  EXAM_MATERIAL_UPLOAD: "上传考试资料",
  EXAM_MATERIAL_DELETE: "删除考试资料",
  EXAM_BANK_CREATE: "新建题库",
  EXAM_BANK_DELETE: "删除题库",
  EXAM_QUESTIONS_GENERATE: "AI 出题",
  EXAM_QUESTION_REVIEW: "审核题目",
  EXAM_QUESTION_DELETE: "删除题目",
  EXAM_CREATE: "组卷",
  EXAM_PUBLISH: "发布考试",
  EXAM_CLOSE: "结束考试",
};

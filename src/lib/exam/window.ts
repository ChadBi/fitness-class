/**
 * 考试开放窗口判定（服务端时间为准）。
 *
 * 决策：全部随堂测验、不允许补考、**单次考试不限答题时长**。
 * 因此这里只判断 startAt/endAt 开放窗口，没有 durationMin、没有倒计时、
 * 也不会因为「进入得久」而强制交卷。
 */
export type ExamWindow = "DRAFT" | "CLOSED" | "UPCOMING" | "ENDED" | "OPEN";

export interface ExamWindowInput {
  status: string;
  startAt: Date | null;
  endAt: Date | null;
}

export function examWindow(exam: ExamWindowInput, now: Date = new Date()): ExamWindow {
  if (exam.status === "DRAFT") return "DRAFT";
  if (exam.status === "CLOSED") return "CLOSED";
  if (exam.startAt && now < exam.startAt) return "UPCOMING";
  if (exam.endAt && now > exam.endAt) return "ENDED";
  return "OPEN";
}

/** 只有已发布且处在窗口内，才允许进入考试与保存答案 */
export function isExamOpen(exam: ExamWindowInput, now: Date = new Date()): boolean {
  return examWindow(exam, now) === "OPEN";
}

export const WINDOW_LABEL: Record<ExamWindow, string> = {
  DRAFT: "未发布",
  CLOSED: "已结束",
  UPCOMING: "未开始",
  ENDED: "已结束",
  OPEN: "进行中",
};

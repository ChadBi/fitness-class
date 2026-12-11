/**
 * 考试窗口到期后的惰性自动收卷。
 *
 * 不引入定时任务：教师打开工作台/考试列表时扫描该教师名下
 * status=PUBLISHED 且 endAt 已过的考试，按已保存答案自动交卷并置 CLOSED。
 * updateMany 带 status 条件，重复调用不会重复计分。
 */
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { autoSubmitPending } from "./submit";

async function closeMatching(where: Prisma.ExamWhereInput): Promise<number> {
  const expired = await prisma.exam.findMany({
    where: { status: "PUBLISHED", endAt: { lt: new Date() }, ...where },
    select: { id: true },
    take: 50,
  });

  let closed = 0;
  for (const exam of expired) {
    // 先原子关卷再收答卷：避免并发请求重复触发全班收卷，也阻止新答卷继续提交
    const res = await prisma.exam.updateMany({
      where: { id: exam.id, status: "PUBLISHED" },
      data: { status: "CLOSED" },
    });
    if (res.count > 0) {
      await autoSubmitPending(exam.id);
      closed += res.count;
    }
  }
  return closed;
}

/** 教师工作台：默认收本人班级到期考试；ADMIN 可扫描全校。 */
export async function autoCloseExpiredExams(teacherId: string, allClasses = false): Promise<number> {
  return closeMatching(allClasses ? {} : { class: { teacherId } });
}

/** 学生端：收本班到期考试，保证成绩与报告不会因为教师没上线而卡住 */
export async function autoCloseExpiredForClass(classId: string): Promise<number> {
  return closeMatching({ classId });
}

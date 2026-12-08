/**
 * 多角色智能体公共契约：引用溯源、结构化数据卡片、SSE 事件与角色快捷指令。
 */
import type { Role } from "@prisma/client";

export interface AgentCitation {
  index: number;
  documentId: string;
  fileName: string;
  scope: "PUBLIC" | "TEACHER_PRIVATE";
  section: string | null;
  excerpt: string;
  matchType: "hybrid" | "vector" | "keyword";
}

export type AgentCard =
  | {
      kind: "stats";
      title: string;
      items: Array<{ label: string; value: string; hint?: string }>;
    }
  | {
      kind: "bars";
      title: string;
      unit?: string;
      rows: Array<{ label: string; value: number; sub?: string }>;
    }
  | {
      kind: "table";
      title: string;
      columns: string[];
      rows: string[][];
    };

export interface AgentToolTrace {
  name: string;
  label: string;
  summary: string;
}

export type AgentStreamEvent =
  | { type: "meta"; conversationId: string }
  | { type: "tool_start"; name: string; label: string }
  | { type: "tool_end"; name: string; label: string; summary: string }
  | { type: "card"; card: AgentCard }
  | { type: "citations"; citations: AgentCitation[] }
  | { type: "delta"; text: string }
  | { type: "done"; messageId: string; model: string }
  | { type: "error"; message: string };

export interface StarterPrompt {
  title: string;
  prompt: string;
}

export const STARTER_PROMPTS: Record<Role, StarterPrompt[]> = {
  STUDENT: [
    { title: "分析我的短板", prompt: "请分析我最近一次体测的各项得分，指出最需要提升的项目并给出训练建议。" },
    { title: "提分模拟试算", prompt: "如果我把耐力跑提升 15 秒，总分和等级大约能提升多少？帮我算一下。" },
    { title: "考前重点复习", prompt: "结合老师授权的资料和我的错题薄弱章节，总结我接下来最该复习的内容。" },
    { title: "体测标准查询", prompt: "大学生体测的附加分是怎么加的？80 分评优线有什么要求？" },
  ],
  TEACHER: [
    { title: "班级体测诊断", prompt: "请汇总我所带各班最新体测的均分、达标率和主要薄弱项，并给出下节课训练重点。" },
    { title: "重点关注与提优", prompt: "分析我班级里接近 80 分评优线和不及格关注名单的整体情况。" },
    { title: "随堂考试复盘", prompt: "统计我名下随堂考试的得分情况与高频错题章节，给出讲评建议。" },
    { title: "知识库教研问答", prompt: "从我的教学资料和公共知识库中检索关键训练方法与评分要点。" },
  ],
  ADMIN: [
    { title: "全校体测大盘", prompt: "生成当前全校各班级的体测达标率汇总，并识别需要重点预警的班级。" },
    { title: "审计异动巡检", prompt: "汇总近期系统的操作审计日志，重点指出改分、删名单等高风险操作。" },
    { title: "考试开展概览", prompt: "统计当前全校随堂考试的发布数量和学生作答情况。" },
    { title: "制度与标准查询", prompt: "在公共知识库中检索国标评分细则或体测管理制度。" },
  ],
};

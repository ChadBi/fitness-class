/**
 * 健美操模块的服务端入参校验。
 *
 * 这是本仓库第一次真正使用 zod（它一直在依赖里但从未被 import），
 * 因为这里的输入是**浏览器算完再传上来的结构化数据**，
 * 手写校验容易漏字段，而漏掉的字段会直接进 JSON 列。
 *
 * 校验目标不是「防止恶意攻击」（浏览器端分数本来就不可信），
 * 而是防止脏数据把报表和类型搞崩：分数越界、维度缺失、段落时间为负。
 */

import { z } from "zod";
import { SCORING_VERSION } from "./config";

const finite = (min: number, max: number) =>
  z.number().finite().min(min).max(max);

/** 模板录制元信息 */
export const templateMetaSchema = z.object({
  videoW: z.number().int().min(1).max(10000),
  videoH: z.number().int().min(1).max(10000),
  aspect: finite(0.1, 10),
  model: z.enum(["lite", "full"]),
  delegate: z.enum(["GPU", "CPU"]),
  clampCount: z.number().int().min(0),
  device: z.string().max(120).default(""),
  appVersion: z.string().max(60).default(""),
});

export const segmentSchema = z.object({
  name: z.string().trim().min(1).max(40),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  auto: z.boolean(),
});

/** 创建套路模板 */
export const createRoutineSchema = z
  .object({
    name: z.string().trim().min(1, "请填写套路名称").max(60, "名称过长"),
    description: z.string().trim().max(300).optional(),
    level: z.string().trim().max(20).default("LEVEL_1"),
    sampleFps: finite(1, 30),
    // 15 分钟 × 30Hz = 27000 帧
    frameCount: z.number().int().min(10).max(30000),
    durationMs: z.number().int().min(2000).max(900000),
    meta: templateMetaSchema,
    segments: z.array(segmentSchema).max(60).default([]),
  })
  .refine((v) => v.frameCount / v.sampleFps >= (v.durationMs / 1000) * 0.5, {
    message: "帧数与时长不匹配，录制数据可能不完整",
    path: ["frameCount"],
  });

export type CreateRoutineInput = z.infer<typeof createRoutineSchema>;

/** 五维得分 */
const dimensionSchema = z.object({
  posture: finite(0, 100),
  amplitude: finite(0, 100),
  symmetry: finite(0, 100),
  completeness: finite(0, 100),
  rhythm: finite(0, 100),
});

const segmentScoreSchema = z.object({
  name: z.string().max(40),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  score: finite(0, 100),
  worstJoint: z.string().max(30).nullable(),
  worstJointDeviation: finite(0, 180),
});

const feedbackSchema = z.object({
  code: z.string().max(60),
  level: z.enum(["good", "info", "warn", "bad"]),
  text: z.string().max(200),
  metric: finite(-10000, 10000),
  metricUnit: z.string().max(8),
});

/** 提交一次训练结果 */
export const submitSessionSchema = z.object({
  routineId: z.string().min(1).max(40),
  totalScore: finite(0, 100).nullable(),
  dimensions: dimensionSchema,
  segmentScores: z.array(segmentScoreSchema).max(60).default([]),
  feedback: z.array(feedbackSchema).max(30).default([]),
  durationMs: z.number().int().min(1000).max(1800000),
  validFrameRatio: finite(0, 1),
  avgInferFps: finite(0, 120),
  sampleFps: finite(1, 60),
  templateVersion: z.number().int().min(0),
  scoringVersion: z.string().max(20).default(SCORING_VERSION),
  deviceInfo: z
    .object({
      ua: z.string().max(300).optional(),
      dpr: z.number().optional(),
      model: z.string().max(20).optional(),
      delegate: z.string().max(10).optional(),
    })
    .optional(),
});

export type SubmitSessionInput = z.infer<typeof submitSessionSchema>;

/** 把 zod 的错误压成一句人话，直接展示给前端 */
export function firstIssue(err: z.ZodError): string {
  const issue = err.issues[0];
  if (!issue) return "数据格式不正确";
  const path = issue.path.length > 0 ? `${issue.path.join(".")}：` : "";
  return `${path}${issue.message}`;
}

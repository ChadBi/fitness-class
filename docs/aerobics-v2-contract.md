# 健美操 v2 接口约定（已实现，2026-11-06）

本文件记录本次改动落地后的实际接口，后续改动请同步更新。

## 1. `src/lib/pose/draw.ts`

```ts
export type SkeletonStyle = "stick" | "skin";
export type JointHighlight = Partial<Record<JointName, "warn" | "bad">>;
export interface DrawOptions {
  width: number; height: number;   // 虚拟像素；调用方已 setTransform
  threshold?: number;              // 默认 0.5；0.35~threshold 渐隐
  lineWidth?: number; showFace?: boolean; showPoints?: boolean;
  style?: SkeletonStyle;           // 默认 skin
  highlight?: JointHighlight;
  time?: number;                   // 毫秒，脉冲相位；不传则静态环
  glow?: boolean;                  // 默认 true
}
export function drawSkeleton(ctx, lms, opts): void;
export function clearCanvas(ctx, width, height): void;
/** 调试：最近 30 次平均耗时、是否因超时自动关了泛光 */
export function skeletonDrawStats(): { avgMs: number; glowOff: boolean };
```

## 2. 视频接口

Prisma `AerobicRoutine` 字段：`videoPath` `videoMime` `videoBytes` `videoOffsetMs` `videoUploadedAt`（全部可空/有默认）。

| 方法 | 路径 | 说明 |
|---|---|---|
| PUT | `/api/aerobics/routines/[id]/video?offset=N` | 原始字节分片（≤8MB）。`{ok:true,received}`；偏移不符 409+`received`；累计 >400MB 413；磁盘 <1GB 507 |
| POST | `…/video?action=complete` | `{mime,size,offsetMs}`；mime 基础类型限 mp4/webm，且校验文件头；`{ok:true,video}` |
| DELETE | `…/video` | 创建者/管理员；删文件并清字段 |
| GET/HEAD | `…/video` | 登录可看；停用套路对学生 404；Range 206/416；`private, max-age=86400` |

前端 src：`/api/aerobics/routines/${id}/video?v=${videoUploadedAt.getTime()}`（换视频后缓存自动失效）。

## 3. 播放器与控制

见 `src/components/aerobics/reference-player.tsx`（`ReferencePlayer`、`ReferenceView`、`RoutineVideo`）与
`src/components/aerobics/reference-controls.tsx`（`useReferencePrefs`、`ReferenceViewToggle`）。

时间来源优先级：`timeMs` → `clock()` → 视频 `currentTime` → 内部时钟（`playing` / `rate` / `seek` / `loop`）。
`RoutineBrief` 增加 `video: RoutineVideo | null`。

## 4. 测试钩子

- `canvas[data-reference-canvas]`：参照播放器画布（帧率统计用）。
- `[data-pose-ready="true"]`：PoseStage 模型就绪（沉浸式页面关了 HUD，脚本用这个判断）。

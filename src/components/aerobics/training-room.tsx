"use client";

/**
 * 训练房间：跟练 → 实时提示 → 结束评分 → 保存记录。
 *
 * 画面布局模仿视频通话：
 *   - 主画面默认是**学生自己**（摄像头 + 蒙皮骨架）；
 *   - 右上角小窗是**教师录的标准动作**；
 *   - 点小窗（或主画面上的切换按钮）两者互换，主画面变成标准动作，小窗变成自己。
 *
 * 为什么两个图层都常驻、只换 CSS 位置：
 *   摄像头一旦卸载就会 stop track，切回来要重新申请权限、重新等模型。
 *   用绝对定位交换大小，视频流和推理循环全程不断。
 *
 * 时间轴对齐方式说明（页面上也要如实告诉学生）：
 *   「当前动作」是按**时间比例**推算的，不是识别出来的。
 *   系统没有动作分类器，硬说「识别到第 3 个八拍」就是编。
 *   真正的时间对齐发生在训练结束后，用 DTW 把整段动作和标准模板对一次。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { submitAerobicSession } from "@/app/me/aerobics/[routineId]/actions";
import { SCORE_SAMPLE_FPS, SCORING_VERSION } from "@/lib/pose/config";
import { extractFeatures } from "@/lib/pose/features";
import { compareFrame, frameAt, formatClock, segmentAt, type LiveHint } from "@/lib/pose/live";
import { buildFeatureSequence } from "@/lib/pose/pipeline";
import { scoreSession } from "@/lib/pose/score";
import { decodeTemplate, templateToNormFrames } from "@/lib/pose/template";
import type {
  FrameFeatures,
  RoutineSegment,
  RoutineTemplate,
  ScoreResult,
  TemplateMeta,
} from "@/lib/pose/types";
import type { NormFrame } from "@/lib/pose/resample";
import { LiveFeedback } from "./live-feedback";
import { PoseStage, type LiveFrame, type PoseStats } from "./pose-stage";
import { ReferencePlayer } from "./reference-player";
import { SessionReport } from "./session-report";
import { stageBtn, stageBtnGhost, stageBtnPrimary, useImmersive } from "./use-immersive";

export interface RoutineBrief {
  id: string;
  name: string;
  durationMs: number;
  sampleFps: number;
  frameCount: number;
  templateVersion: number;
  segments: RoutineSegment[];
  meta: TemplateMeta;
}

type Phase = "idle" | "loading" | "countdown" | "arming" | "running" | "scoring" | "done";

export interface TrainingRoomProps {
  routine: RoutineBrief;
  /** 历次总分，用于趋势对比 */
  history?: { label: string; value: number | null }[];
}

export function TrainingRoom({ routine, history = [] }: TrainingRoomProps) {
  const { immersive, ref, fullscreen, toggleFullscreen } = useImmersive(true);

  const [phase, setPhase] = useState<Phase>("idle");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [hints, setHints] = useState<LiveHint[]>([]);
  const [detected, setDetected] = useState(false);
  const [stats, setStats] = useState<PoseStats | null>(null);
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [template, setTemplate] = useState<RoutineTemplate | null>(null);
  /** 模板正在拉取。小窗占位文案要区分「还没开始」和「正在加载」 */
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateFeatures, setTemplateFeatures] = useState<FrameFeatures[] | null>(null);

  /** false = 主画面是学生自己；true = 主画面是标准动作 */
  const [showReferenceMain, setShowReferenceMain] = useState(false);

  const framesRef = useRef<NormFrame[]>([]);
  const runningRef = useRef(false);
  const startPendingRef = useRef(false);
  const startRef = useRef(0);
  const lastUiRef = useRef(0);
  const lastHintRef = useRef(0);
  const lastDetectRef = useRef(0);
  const currentRelRef = useRef(0);
  const templateFeaturesRef = useRef<FrameFeatures[] | null>(null);
  const autoStopRef = useRef(false);
  /** 保证同一次训练只评一次分：effect 依赖变化时不会重复落库 */
  const scoredRef = useRef(false);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const segments = useMemo(() => routine.segments ?? [], [routine.segments]);

  const progress = Math.min(1, elapsed / Math.max(1, routine.durationMs));
  const currentSegment = segmentAt(segments, elapsed);

  /* ─────────────────── 载入模板 ─────────────────── */

  const loadTemplate = useCallback(
    async (silent = false) => {
      if (template && templateFeatures) return true;
      // 静默预取不切 phase：一进页面就把按钮换成「正在加载模板」太突兀，
      // 学生此刻可能只是想先看看标准动作长什么样
      if (!silent) setPhase("loading");
      setError(null);
      setTemplateLoading(true);
      try {
        const res = await fetch(`/api/aerobics/routines/${routine.id}/frames`, {
          cache: "force-cache",
        });
        if (!res.ok) {
          const msg = await res
            .json()
            .then((j: { error?: string }) => j.error)
            .catch(() => null);
          throw new Error(msg ?? `模板加载失败（HTTP ${res.status}）`);
        }
        const buf = new Uint8Array(await res.arrayBuffer());
        const tpl = decodeTemplate(
          buf,
          routine.meta,
          segments,
          routine.sampleFps,
          routine.frameCount
        );
        const feats = buildFeatureSequence(templateToNormFrames(tpl), SCORE_SAMPLE_FPS);
        templateFeaturesRef.current = feats;
        setTemplate(tpl);
        setTemplateFeatures(feats);
        if (!silent) setPhase("idle");
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "模板加载失败");
        if (!silent) setPhase("idle");
        return false;
      } finally {
        setTemplateLoading(false);
      }
    },
    [routine, segments, template, templateFeatures]
  );

  /**
   * 进页面就预取模板。
   *
   * 不预取的话，右上角小窗在「开始训练」之前是空的（只有一行「开始训练后加载标准动作」），
   * 学生点了放大看到的也是占位文字——而这恰恰是学生最想先看一遍的东西。
   * 模板只有几十 KB，早拿早好。
   */
  useEffect(() => {
    void loadTemplate(true);
  }, [loadTemplate]);

  /* ─────────────────── 帧处理 ─────────────────── */

  const handleFrame = useCallback((f: LiveFrame) => {
    // 检测状态只用于提示文案，4Hz 足够，15Hz 会把整页重渲染 15 次/秒
    const now = performance.now();
    if (now - lastDetectRef.current >= 250) {
      lastDetectRef.current = now;
      setDetected(!!f.raw);
    }

    if (startPendingRef.current) {
      startPendingRef.current = false;
      runningRef.current = true;
      startRef.current = f.t;
      framesRef.current = [];
      lastUiRef.current = 0;
      lastHintRef.current = 0;
      currentRelRef.current = 0;
      autoStopRef.current = false;
      setElapsed(0);
      setHints([]);
      setPhase("running");
      return;
    }

    if (!runningRef.current) return;

    const rel = f.t - startRef.current;
    if (rel < 0) return;
    currentRelRef.current = rel;

    framesRef.current.push({ t: rel, pts: f.norm });

    // 实时提示 5Hz 足够，15Hz 会让人眼花
    if (rel - lastHintRef.current >= 200) {
      lastHintRef.current = rel;
      const feats = templateFeaturesRef.current;
      if (feats && f.norm) {
        const tplFrame = frameAt(feats, rel);
        if (tplFrame) {
          setHints(compareFrame(extractFeatures(f.norm, rel), tplFrame));
        }
      } else {
        setHints([]);
      }
    }

    if (rel - lastUiRef.current >= 250) {
      lastUiRef.current = rel;
      setElapsed(rel);
    }

    // 超出模板时长 2 秒自动收尾，避免学生做完还在空跑
    if (!autoStopRef.current && rel > routine.durationMs + 2000) {
      autoStopRef.current = true;
      runningRef.current = false;
      setPhase("scoring");
    }
  }, [routine.durationMs]);

  /* ─────────────────── 开始 / 结束 ─────────────────── */

  const beginCountdown = useCallback(async () => {
    const ok = await loadTemplate();
    if (!ok) return;

    setResult(null);
    setSaveState("idle");
    setSaveMessage(null);
    setHints([]);
    setPhase("countdown");
    setCountdown(3);

    let n = 3;
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        setCountdown(0);
        startPendingRef.current = true;
        setPhase("arming");
      } else {
        setCountdown(n);
      }
    }, 1000);
  }, [loadTemplate]);

  const submit = useCallback(
    async (r: ScoreResult) => {
      if (!r.scored) {
        setSaveState("idle");
        return;
      }
      setSaveState("saving");
      setSaveMessage(null);

      const res = await submitAerobicSession({
        routineId: routine.id,
        totalScore: r.totalScore,
        dimensions: r.dimensions,
        segmentScores: r.segments,
        feedback: r.feedback,
        durationMs: Math.round(currentRelRef.current),
        validFrameRatio: r.validFrameRatio,
        avgInferFps: stats?.fps ?? 0,
        sampleFps: SCORE_SAMPLE_FPS,
        templateVersion: routine.templateVersion,
        scoringVersion: SCORING_VERSION,
        deviceInfo: {
          ua: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 280) : undefined,
          dpr: typeof window !== "undefined" ? window.devicePixelRatio : undefined,
          model: routine.meta.model,
          delegate: routine.meta.delegate,
        },
      });

      if (res.ok) {
        setSaveState("saved");
      } else {
        setSaveState("failed");
        setSaveMessage(res.error);
      }
    },
    [routine, stats]
  );

  const finish = useCallback(
    (r: ScoreResult) => {
      setResult(r);
      setPhase("done");
      void submit(r);
    },
    [submit]
  );

  // phase 进入 scoring 后，先让「评分中」渲染出来再算，
  // 否则 3 分钟的动作会在主线程上一次性算完，界面像卡死。
  useEffect(() => {
    if (phase !== "scoring") return;

    const id = setTimeout(() => {
      if (scoredRef.current) return;
      scoredRef.current = true;

      const feats = templateFeaturesRef.current;
      if (!feats) {
        setError("模板未加载，无法评分");
        setPhase("done");
        return;
      }

      const studentSeq = buildFeatureSequence(framesRef.current, SCORE_SAMPLE_FPS);
      const studentDuration = Math.max(1, currentRelRef.current);

      const r = scoreSession({
        template: feats,
        student: studentSeq,
        templateDurationMs: routine.durationMs,
        studentDurationMs: studentDuration,
        segments,
      });

      finish(r);
    }, 40);

    return () => clearTimeout(id);
  }, [phase, routine.durationMs, segments, finish]);

  const stop = useCallback(() => {
    runningRef.current = false;
    setPhase("scoring");
  }, []);

  const reset = useCallback(() => {
    runningRef.current = false;
    startPendingRef.current = false;
    framesRef.current = [];
    currentRelRef.current = 0;
    // 「再练一次」必须同时清掉这两个标记，否则第二轮不会评分、也不会自动收尾
    scoredRef.current = false;
    autoStopRef.current = false;
    setElapsed(0);
    setHints([]);
    setResult(null);
    setSaveState("idle");
    setSaveMessage(null);
    setError(null);
    setPhase("idle");
  }, []);

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
  }, []);

  /* ─────────────────── 渲染 ─────────────────── */

  const running = phase === "running" || phase === "arming";

  if (phase === "done" && result) {
    return (
      <div className="space-y-3">
        <SessionReport
          result={result}
          history={history}
          saveState={saveState}
          saveMessage={saveMessage}
          onRetrySave={() => void submit(result)}
        />
        <div className="flex gap-2">
          <button type="button" className="btn-primary" onClick={reset}>
            再练一次
          </button>
          <a className="btn-ghost" href="/me/aerobics">
            返回列表
          </a>
        </div>
      </div>
    );
  }

  const shell = immersive
    ? "fixed inset-0 z-40 flex flex-col bg-black"
    : "relative flex aspect-video w-full flex-col overflow-hidden rounded-card border border-line bg-black";

  /**
   * 小窗位置：右上角，避开顶部条（顶栏按钮底边约 40px，这里再让出 24px）。
   *
   * 比例用 4:3 而不是 16:9：手机竖放和常见摄像头都是 4:3 上下，
   * 塞进 16:9 的框里左右会留两条黑边，全身人形被压成中间一小条，
   * 小窗就白开了。16:9 的摄像头放进 4:3 只是上下留一点边，影响小得多。
   */
  const pipCls =
    "absolute right-3 top-16 z-20 w-[26%] max-w-[240px] aspect-[4/3] cursor-pointer overflow-hidden rounded-card border border-white/20 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8),0_0_0_1px_rgb(var(--c-glow)/0.18)] ring-1 ring-inset ring-white/5 transition-[border-color,box-shadow] duration-300 hover:border-brand/60 hover:shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8),0_0_24px_-4px_rgb(var(--c-glow)/0.6)]";

  return (
    <div ref={ref} className={shell}>
      {/* ── 顶部条 ── */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex min-w-0 items-center gap-2">
          <a href="/me/aerobics" className={stageBtnGhost}>
            ← 返回
          </a>
          <span className="max-w-[46vw] truncate rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[12px] font-semibold text-white/90 backdrop-blur-md">
            {routine.name}
          </span>
        </div>
        <button
          type="button"
          className={`pointer-events-auto shrink-0 ${stageBtnGhost}`}
          onClick={toggleFullscreen}
        >
          {fullscreen ? "退出全屏" : "全屏"}
        </button>
      </div>

      {/* ── 两个图层：主画面 + 小窗，点击互换 ── */}
      <div className="relative min-h-0 flex-1">
        {/* 学生自己 */}
        <div
          className={showReferenceMain ? pipCls : "absolute inset-0 z-10"}
          onClick={showReferenceMain ? () => setShowReferenceMain(false) : undefined}
        >
          <PoseStage
            cameraOn={cameraOn}
            // 摄像头一开就推理：学生能先看清自己有没有全身入镜
            running={cameraReady}
            onFrame={handleFrame}
            onStats={setStats}
            onError={(m) => m && setError(m)}
            onCameraReady={() => setCameraReady(true)}
            drawStyle="skin"
            bare
            hud={false}
            className="h-full w-full"
            overlay={
              <>
                {phase === "countdown" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(closest-side,rgb(var(--c-glow)/0.22),rgb(0_0_0/0.5))]">
                    <span
                      key={countdown}
                      className="num text-[120px] leading-none text-white [text-shadow:0_0_40px_rgb(var(--c-glow)/0.8)] motion-safe:animate-[rise_0.45s_var(--ease-out)]"
                    >
                      {countdown}
                    </span>
                  </div>
                )}
                {phase === "arming" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                    <span className="rounded-full border border-white/15 bg-black/40 px-4 py-2 text-[15px] font-semibold text-white backdrop-blur-md">
                      站到画面中央，全身入镜
                    </span>
                  </div>
                )}
                {phase === "scoring" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 backdrop-blur-[2px]">
                    <span className="text-[15px] font-semibold text-white">正在分析整段动作…</span>
                    <span className="text-[11.5px] text-white/70">需要几秒，请勿关闭页面</span>
                  </div>
                )}
              </>
            }
          />
          {showReferenceMain && (
            <span className="pointer-events-none absolute bottom-1.5 left-2 rounded-full bg-black/60 px-2 py-[2px] text-[10px] font-bold text-white backdrop-blur-sm">
              你（点击放大）
            </span>
          )}
        </div>

        {/* 标准动作 */}
        <div
          className={showReferenceMain ? "absolute inset-0 z-10" : pipCls}
          onClick={!showReferenceMain ? () => setShowReferenceMain(true) : undefined}
        >
          {template ? (
            <ReferencePlayer
              template={template}
              timeMs={phase === "running" || phase === "scoring" ? elapsed : undefined}
              autoplay={phase === "idle"}
              drawStyle="skin"
              bare
              label={null}
              className="h-full w-full"
              background="rgba(9, 14, 26, 1)"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[rgb(9_14_26)] bg-[radial-gradient(closest-side,rgb(var(--c-glow)/0.12),transparent)]">
              <span className="px-2 text-center text-[11px] text-white/55">
                {templateLoading ? "正在加载标准动作…" : "标准动作还没加载出来"}
              </span>
            </div>
          )}
          {!showReferenceMain && (
            <span className="pointer-events-none absolute bottom-1.5 left-2 rounded-full bg-black/60 px-2 py-[2px] text-[10px] font-bold text-white backdrop-blur-sm">
              标准动作（点击放大）
            </span>
          )}
        </div>

        {/* 实时提示：主画面左下 */}
        {running && (
          <div className="pointer-events-none absolute bottom-24 left-3 z-20 w-[min(88%,320px)]">
            <LiveFeedback hints={hints} active={running} detected={detected} />
          </div>
        )}

        {error && (
          <div className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
            <p className="max-w-[560px] rounded-card border border-white/15 bg-grade-fail/90 px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_10px_30px_-8px_rgb(var(--c-fail)/0.7)] backdrop-blur-md">
              {error}
            </p>
          </div>
        )}
      </div>

      {/* ── 底部控制条 ── */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2 bg-gradient-to-t from-black/85 to-transparent p-4 pt-10">
        {running && (
          <div className="w-[min(94%,720px)] space-y-1.5">
            <div className="flex items-baseline justify-between text-[12px] text-white/85">
              <span>
                {currentSegment?.name ?? "—"}
                <span className="ml-1.5 text-[11px] text-white/50">（按时间推算）</span>
              </span>
              <span className="num text-[15px] text-white">
                {formatClock(elapsed)} / {formatClock(routine.durationMs)}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white/15 ring-1 ring-inset ring-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-dark to-brand shadow-[0_0_12px_rgb(var(--c-glow)/0.8)] transition-[width] duration-200"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            {stats && (
              <p className="text-[10.5px] text-white/45">
                推理 {stats.fps} fps · p95 {stats.p95Ms}ms · {stats.delegate} · 可见{" "}
                {stats.visiblePoints}/33 点
              </p>
            )}
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
          {!cameraOn ? (
            <button type="button" className={stageBtnPrimary} onClick={() => setCameraOn(true)}>
              打开摄像头
            </button>
          ) : phase === "idle" ? (
            <>
              <button
                type="button"
                className={stageBtnPrimary}
                onClick={() => void beginCountdown()}
                disabled={!cameraReady}
              >
                {cameraReady ? "开始训练" : "摄像头准备中…"}
              </button>
              <button
                type="button"
                className={stageBtn}
                onClick={() => {
                  setCameraOn(false);
                  setCameraReady(false);
                }}
              >
                关闭摄像头
              </button>
            </>
          ) : phase === "loading" ? (
            <span className="rounded-full border border-white/10 bg-black/50 px-4 py-2 text-[12.5px] text-white/80 backdrop-blur-md">
              正在加载标准动作模板…
            </span>
          ) : running ? (
            <button type="button" className={stageBtnPrimary} onClick={stop}>
              结束训练并评分
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

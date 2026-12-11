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
import Link from "next/link";
import { FlipHorizontal } from "@phosphor-icons/react/dist/csr/FlipHorizontal";
import { Pause } from "@phosphor-icons/react/dist/csr/Pause";
import { Play } from "@phosphor-icons/react/dist/csr/Play";
import { MusicNotes } from "@phosphor-icons/react/dist/csr/MusicNotes";
import { SpeakerHigh } from "@phosphor-icons/react/dist/csr/SpeakerHigh";
import { SpeakerSlash } from "@phosphor-icons/react/dist/csr/SpeakerSlash";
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
import { playCue, unlockCues } from "@/lib/pose/cue";
import type { JointHighlight } from "@/lib/pose/draw";
import { ReferenceViewToggle, useReferencePrefs } from "./reference-controls";
import { ReferencePlayer, type RoutineVideo } from "./reference-player";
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
  /** 老师示范视频；录制时未保存则为 null */
  video: RoutineVideo | null;
}

export type { RoutineVideo };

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

  /**
   * false = 主画面是学生自己；true = 主画面是标准动作。
   * 没开摄像头时学生画面是黑的，所以先让标准动作占主画面（预习）；开摄像头后切回学生。
   */
  const [showReferenceMain, setShowReferenceMain] = useState(true);
  const prefs = useReferencePrefs(!!routine.video);
  /** 预习：播放/暂停、当前时间（4Hz 回报）、跳转请求 */
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [previewTime, setPreviewTime] = useState(0);
  const [seekReq, setSeekReq] = useState<{ t: number; key: number } | undefined>(undefined);
  /** 训练时钟：开始帧的 performance.now()；评分阶段冻结在结束时刻 */
  const startPerfRef = useRef(0);
  const frozenRef = useRef<number | null>(null);
  const segIndexRef = useRef(-1);
  const soundRef = useRef(prefs.sound);
  soundRef.current = prefs.sound;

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
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;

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
      startPerfRef.current = performance.now();
      frozenRef.current = null;
      segIndexRef.current = 0;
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

    // 段落切换提示音（按时间推算的段落，和进度条同一口径）
    const segs = segmentsRef.current;
    if (segs.length > 1) {
      let idx = segs.findIndex((s) => rel >= s.startMs && rel < s.endMs);
      if (idx < 0) idx = segs.length - 1;
      if (idx !== segIndexRef.current) {
        segIndexRef.current = idx;
        if (soundRef.current && rel < routine.durationMs) playCue("segment");
      }
    }

    // 超出模板时长 2 秒自动收尾，避免学生做完还在空跑
    if (!autoStopRef.current && rel > routine.durationMs + 2000) {
      autoStopRef.current = true;
      runningRef.current = false;
      frozenRef.current = rel;
      if (soundRef.current) playCue("end");
      setPhase("scoring");
    }
  }, [routine.durationMs]);

  /* ─────────────────── 开始 / 结束 ─────────────────── */

  const beginCountdown = useCallback(async () => {
    // 必须在点击手势里解锁音频；声音关闭时不创建 AudioContext
    if (soundRef.current) unlockCues();
    const ok = await loadTemplate();
    if (!ok) return;

    setResult(null);
    setSaveState("idle");
    setSaveMessage(null);
    setHints([]);
    setPhase("countdown");
    setCountdown(3);
    if (soundRef.current) playCue("tick");

    let n = 3;
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        setCountdown(0);
        startPendingRef.current = true;
        if (soundRef.current) playCue("go");
        setPhase("arming");
      } else {
        setCountdown(n);
        if (soundRef.current) playCue("tick");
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
    frozenRef.current = currentRelRef.current;
    if (soundRef.current) playCue("end");
    setPhase("scoring");
  }, []);

  const reset = useCallback(() => {
    runningRef.current = false;
    startPendingRef.current = false;
    framesRef.current = [];
    currentRelRef.current = 0;
    frozenRef.current = null;
    startPerfRef.current = 0;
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

  /* ─────────────────── 时钟与标注 ─────────────────── */

  /**
   * 训练时钟，供标准动作播放器每帧读取。
   * 不能用 elapsed：它 4Hz 才更新一次，拿它驱动画面就只有 4 帧/秒。
   * 开始帧之前（倒计时）停在 0，评分阶段冻结在结束时刻。
   */
  const trainingClock = useCallback(() => {
    if (frozenRef.current !== null) return frozenRef.current;
    if (!runningRef.current || startPerfRef.current === 0) return 0;
    return performance.now() - startPerfRef.current;
  }, []);

  /** 实时提示 → 身体上的错误部位 */
  const highlight = useMemo<JointHighlight | undefined>(() => {
    if (hints.length === 0) return undefined;
    const h: JointHighlight = {};
    for (const x of hints) h[x.joint] = x.level;
    return h;
  }, [hints]);

  // 摄像头开了就让学生自己占主画面；关掉后回到预习（标准动作占主画面）
  useEffect(() => {
    setShowReferenceMain(!cameraReady);
  }, [cameraReady]);

  /* ─────────────────── 渲染 ─────────────────── */

  const running = phase === "running" || phase === "arming";
  const session = phase === "countdown" || phase === "arming" || phase === "running" || phase === "scoring";
  const previewing = !session && phase !== "done";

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
          <Link className="btn-ghost" href="/me/aerobics">
            返回列表
          </Link>
        </div>
      </div>
    );
  }

  const shell = immersive
    ? "fixed inset-0 z-40 flex flex-col bg-black"
    : "relative flex aspect-video w-full flex-col overflow-hidden rounded-card border border-line bg-black";

  /**
   * 小窗：右上角，避开顶部条。比例 4:3——手机竖放和常见摄像头都接近 4:3，
   * 塞进 16:9 的框里全身人形会被压成中间一小条。
   */
  const pipCls =
    "absolute right-3 top-16 z-20 w-[26%] max-w-[240px] aspect-[4/3] cursor-pointer overflow-hidden rounded-card border border-white/20 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8),0_0_0_1px_rgb(var(--c-glow)/0.18)] ring-1 ring-inset ring-white/5 transition-[border-color,box-shadow] duration-300 hover:border-brand/60 hover:shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8),0_0_24px_-4px_rgb(var(--c-glow)/0.6)]";

  const nextSegment = currentSegment ? segments[segments.indexOf(currentSegment) + 1] : undefined;
  const iconBtn = `${stageBtnGhost} !px-2.5`;

  return (
    <div ref={ref} className={shell}>
      {/* ── 顶部条 ── */}
      {/* 手机窄屏时控件换行到第二行，不挤压「返回」按钮 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5 bg-gradient-to-b from-black/55 to-transparent p-3 pb-6">
        <div className="pointer-events-auto flex min-w-0 shrink-0 items-center gap-2">
          <Link href="/me/aerobics" className={stageBtnGhost}>
            ← 返回
          </Link>
          <span className="hidden max-w-[32vw] truncate rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[12px] font-semibold text-white/90 backdrop-blur-md sm:inline-block">
            {routine.name}
          </span>
          {running && currentSegment && (
            <span className="hidden max-w-[24vw] truncate rounded-full border border-brand/40 bg-brand/20 px-3 py-1 text-[12px] font-semibold text-white backdrop-blur-md sm:inline">
              {currentSegment.name}
            </span>
          )}
        </div>
        <div className="pointer-events-auto ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          <ReferenceViewToggle value={prefs.view} onChange={prefs.setView} hasVideo={!!routine.video} />
          <button
            type="button"
            className={`${iconBtn} ${prefs.mirror ? "!border-brand/60 !bg-brand/25" : ""}`}
            onClick={() => prefs.setMirror(!prefs.mirror)}
            aria-pressed={prefs.mirror}
            aria-label="镜像标准动作"
            title="镜像标准动作：开启后老师的左手出现在画面左侧，和你照镜子的方向一致"
          >
            <FlipHorizontal size={16} weight="bold" />
          </button>
          <button
            type="button"
            className={iconBtn}
            onClick={() => prefs.setSound(!prefs.sound)}
            aria-pressed={prefs.sound}
            aria-label={prefs.sound ? "关闭训练提示音" : "开启训练提示音"}
            title={prefs.sound ? "训练提示音：开（倒计时、开始、段落切换）" : "训练提示音：关"}
          >
            {prefs.sound ? <SpeakerHigh size={16} weight="bold" /> : <SpeakerSlash size={16} weight="bold" />}
          </button>
          {routine.video && (
            <button
              type="button"
              className={`${iconBtn} ${prefs.videoSound ? "!border-brand/60 !bg-brand/25" : ""}`}
              onClick={() => prefs.setVideoSound(!prefs.videoSound)}
              aria-pressed={prefs.videoSound}
              aria-label={prefs.videoSound ? "关闭示范视频声音" : "开启示范视频声音"}
              title={prefs.videoSound ? "示范视频声音：开" : "示范视频声音：关（点一下播放示范视频原声）"}
            >
              <MusicNotes size={16} weight="bold" />
            </button>
          )}
          <button type="button" className={stageBtnGhost} onClick={toggleFullscreen}>
            {fullscreen ? "退出全屏" : "全屏"}
          </button>
        </div>
      </div>

      {/* ── 两个图层：主画面 + 小窗，点击互换 ── */}
      <div className="relative min-h-0 flex-1">
        {/* 学生自己：摄像头没开时整层隐藏（不挂载 PoseStage，不申请摄像头），
            但保留 DOM 位置，避免兄弟节点顺序变化把参照播放器重新挂载 */}
        <div
          className={`${showReferenceMain ? pipCls : "absolute inset-0 z-10"} ${cameraOn ? "" : "hidden"}`}
          onClick={showReferenceMain ? () => setShowReferenceMain(false) : undefined}
        >
          {cameraOn && (
          <PoseStage
            cameraOn={cameraOn}
            // 摄像头一开就推理：学生能先看清自己有没有全身入镜
            running={cameraReady}
            onFrame={handleFrame}
            onStats={setStats}
            onError={(m) => m && setError(m)}
            onCameraReady={() => setCameraReady(true)}
            drawStyle="skin"
            highlight={running ? highlight : undefined}
            bare
            hud={false}
            className="h-full w-full"
            overlay={
              <>
                {phase === "countdown" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(closest-side,rgb(var(--c-glow)/0.22),rgb(0_0_0/0.5))]">
                    <div className="relative flex h-[200px] w-[200px] items-center justify-center">
                      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden="true">
                        <circle cx="50" cy="50" r="46" fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="3" />
                        <circle
                          key={countdown}
                          cx="50"
                          cy="50"
                          r="46"
                          fill="none"
                          stroke="rgb(var(--c-brand))"
                          strokeWidth="3"
                          strokeLinecap="round"
                          pathLength={1}
                          strokeDasharray="1 1"
                          className="motion-safe:animate-[ring-drain_1s_linear_forwards] [filter:drop-shadow(0_0_6px_rgb(var(--c-glow)/0.9))]"
                        />
                      </svg>
                      <span
                        key={`n-${countdown}`}
                        className="num text-[120px] leading-none text-white [text-shadow:0_0_40px_rgb(var(--c-glow)/0.8)] motion-safe:animate-[rise_0.45s_var(--ease-out)]"
                      >
                        {countdown}
                      </span>
                    </div>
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
          )}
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
              clock={session ? trainingClock : undefined}
              autoplay
              playing={previewing ? previewPlaying : true}
              rate={previewing ? prefs.rate : 1}
              seek={seekReq}
              onTime={previewing ? setPreviewTime : undefined}
              video={routine.video}
              view={prefs.view}
              mirror={prefs.mirror}
              sound={prefs.videoSound}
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
          <div className="pointer-events-none absolute bottom-28 left-3 z-20 w-[min(88%,320px)]">
            <LiveFeedback hints={hints} active={running} detected={detected} />
          </div>
        )}

        {error && (
          <div className="absolute inset-x-0 bottom-28 z-20 flex justify-center px-4">
            <p className="max-w-[560px] rounded-card border border-white/15 bg-grade-fail/90 px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_10px_30px_-8px_rgb(var(--c-fail)/0.7)] backdrop-blur-md">
              {error}
            </p>
          </div>
        )}
      </div>

      {/* ── 底部控制条 ── */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2.5 bg-gradient-to-t from-black/85 via-black/55 to-transparent p-4 pt-12">
        {previewing && template && (
          <div className="pointer-events-auto w-[min(94%,760px)] space-y-2">
            <div className="flex items-center gap-2 text-[12px] text-white/85">
              <button
                type="button"
                className={iconBtn}
                onClick={() => setPreviewPlaying((v) => !v)}
                aria-label={previewPlaying ? "暂停预习" : "播放预习"}
              >
                {previewPlaying ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
              </button>
              <div className="inline-flex rounded-full border border-white/12 bg-black/45 p-[3px] backdrop-blur-md" role="radiogroup" aria-label="预习速度">
                {[0.5, 1].map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={prefs.rate === r}
                    onClick={() => prefs.setRate(r)}
                    className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors ${
                      prefs.rate === r ? "bg-white/15 text-white" : "text-white/60 hover:text-white"
                    }`}
                  >
                    {r === 0.5 ? "0.5×" : "1×"}
                  </button>
                ))}
              </div>
              <span className="text-white/55">预习</span>
              <span className="num ml-auto text-[14px] text-white">
                {formatClock(previewTime)} / {formatClock(routine.durationMs)}
              </span>
            </div>
            <SegmentTimeline
              segments={segments}
              durationMs={routine.durationMs}
              timeMs={previewTime}
              onSeek={(t) => {
                setSeekReq({ t, key: Date.now() });
                setPreviewTime(t);
              }}
            />
          </div>
        )}

        {running && (
          <div className="w-[min(94%,760px)] space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-[12px] text-white/85">
              <span className="min-w-0 truncate">
                {currentSegment?.name ?? "—"}
                {nextSegment && <span className="ml-2 text-[11px] text-white/50">下一段：{nextSegment.name}</span>}
                <span className="ml-1.5 text-[11px] text-white/40">（按时间推算）</span>
              </span>
              <span className="num shrink-0 text-[15px] text-white">
                {formatClock(elapsed)} / {formatClock(routine.durationMs)}
              </span>
            </div>
            <div className="relative h-1.5 rounded-full bg-white/15 ring-1 ring-inset ring-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-dark to-brand shadow-[0_0_12px_rgb(var(--c-glow)/0.8)] transition-[width] duration-200"
                style={{ width: `${progress * 100}%` }}
              />
              {segments.slice(1).map((s) => (
                <span
                  key={s.startMs}
                  className="absolute top-1/2 h-3 w-[2px] -translate-y-1/2 rounded-full bg-white/50"
                  style={{ left: `${(s.startMs / Math.max(1, routine.durationMs)) * 100}%` }}
                />
              ))}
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

/** 按段着色的可拖动时间轴；段名可点，直接跳到该段开头 */
function SegmentTimeline({
  segments,
  durationMs,
  timeMs,
  onSeek,
}: {
  segments: RoutineSegment[];
  durationMs: number;
  timeMs: number;
  onSeek: (t: number) => void;
}) {
  const total = Math.max(1, durationMs);
  const seekFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * total);
  };
  return (
    <div className="space-y-1.5">
      <div
        role="slider"
        aria-label="预习进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.round(timeMs / 1000)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") onSeek(Math.min(total, timeMs + 2000));
          if (e.key === "ArrowLeft") onSeek(Math.max(0, timeMs - 2000));
        }}
        className="relative h-7 w-full cursor-pointer touch-none overflow-hidden rounded-lg bg-white/10 ring-1 ring-inset ring-white/10"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seekFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) seekFromEvent(e);
        }}
      >
        {segments.map((s, i) => (
          <div
            key={`${s.startMs}-${i}`}
            className={`absolute inset-y-0 border-r border-black/30 ${i % 2 ? "bg-brand/30" : "bg-brand/[0.16]"}`}
            style={{ left: `${(s.startMs / total) * 100}%`, width: `${((s.endMs - s.startMs) / total) * 100}%` }}
          />
        ))}
        <div
          className="absolute inset-y-0 left-0 bg-white/10"
          style={{ width: `${(Math.min(timeMs, total) / total) * 100}%` }}
        />
        <div
          className="absolute inset-y-0 w-[2px] bg-white shadow-[0_0_10px_rgb(var(--c-glow)/0.9)]"
          style={{ left: `${(Math.min(timeMs, total) / total) * 100}%` }}
        />
      </div>
      {segments.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {segments.map((s, i) => {
            const on = timeMs >= s.startMs && timeMs < s.endMs;
            return (
              <button
                key={`chip-${s.startMs}-${i}`}
                type="button"
                onClick={() => onSeek(s.startMs)}
                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  on
                    ? "border-brand/60 bg-brand/25 text-white"
                    : "border-white/10 bg-black/35 text-white/65 hover:text-white"
                }`}
              >
                {s.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

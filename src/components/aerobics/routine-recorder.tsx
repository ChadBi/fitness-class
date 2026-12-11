"use client";

/**
 * 标准动作录制器（教师端）。
 *
 * 流程：打开摄像头 → 3-2-1 倒计时 → 录制（30Hz 抽帧 + 同步录示范视频）→ 回放 + 分段编辑 → 保存 → 分片上传视频。
 *
 * 几个设计取舍：
 *  1. **不做动作分类**。录下来的就是「这位教师这一遍的标准动作」，
 *     学生的动作与它做时序对齐后比较。没有分类器，也就不存在「认错动作」的问题。
 *  2. **分段在录完之后编辑**。边录边按空格标记会让人手忙脚乱——
 *     教师本来就得分心保持动作标准，再让他数拍子按按钮是不现实的。
 *     录完对着时间轴点几下，反而更准。
 *  3. **铺满视口**。录制时最需要的是看清自己，导航栏和卡片边框纯属占地方。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { POSE_RECORD_FPS } from "@/lib/pose/config";
import {
  mimeLabel,
  pickRecorderMime,
  startDemoRecording,
  uploadDemoVideo,
  type DemoRecording,
  type UploadProgress,
} from "@/lib/pose/demo-video";
import { getDelegate } from "@/lib/pose/runtime";
import {
  buildSegments,
  decodeTemplate,
  encodeTemplate,
  type SegmentBoundary,
} from "@/lib/pose/template";
import { calibrateVideoOffset } from "@/lib/pose/calibrate";
import { resampleToUniform } from "@/lib/pose/uniform";
import type {
  PoseFrame,
  PoseLandmarks,
  RoutineSegment,
  RoutineTemplate,
  TemplateMeta,
} from "@/lib/pose/types";
import { PoseStage, type LiveFrame, type PoseStats } from "./pose-stage";
import { ReferenceViewToggle } from "./reference-controls";
import { ReferencePlayer, type ReferenceView, type RoutineVideo } from "./reference-player";
import { SkeletonView } from "./skeleton-view";
import { stageBtn, stageBtnGhost, stageBtnPrimary, useImmersive } from "./use-immersive";

type Stage = "idle" | "ready" | "countdown" | "arming" | "recording" | "preview" | "saving";

interface Draft {
  data: Uint8Array;
  /** 原始采样帧（未裁剪），裁剪时按时间切片后重新编码 */
  frames: PoseFrame[];
  meta: TemplateMeta;
  /** 实测采样率（帧/秒），不是配置常量 */
  sampleFps: number;
  durationMs: number;
  frameCount: number;
  template: RoutineTemplate;
  clampCount: number;
  /** 同步录下的示范视频；浏览器不支持录制时为 null */
  video: { blob: Blob; mime: string; offsetMs: number; url: string } | null;
}

const SAMPLE_INTERVAL = 1000 / POSE_RECORD_FPS;


const LEVELS = [
  { value: "LEVEL_1", label: "大众健美操 一级" },
  { value: "LEVEL_2", label: "大众健美操 二级" },
  { value: "BASIC", label: "基础动作组合" },
  { value: "OTHER", label: "其他" },
];

function fmt(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}

export function RoutineRecorder() {
  const router = useRouter();
  const { immersive, ref, fullscreen, toggleFullscreen } = useImmersive(true);

  const [stage, setStage] = useState<Stage>("idle");
  const [cameraOn, setCameraOn] = useState(false);
  /** 摄像头真的出图了（权限通过）。不能用 cameraOn 代替，那只代表「点了按钮」 */
  const [cameraReady, setCameraReady] = useState(false);
  /** 模型加载完成。没就绪就开录会采不到帧，2 秒后判定「录制时间太短」 */
  const [modelReady, setModelReady] = useState(false);
  /** 强制重挂 PoseStage 用：权限被拒后 cameraOn 已经是 true，再点一次不会触发 effect */
  const [cameraKey, setCameraKey] = useState(0);

  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [stats, setStats] = useState<PoseStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  /** 右上角骨架小窗用的实时关键点 */
  const [liveLms, setLiveLms] = useState<PoseLandmarks | null>(null);
  const [videoAspect, setVideoAspect] = useState(4 / 3);

  /** 回放与分段编辑 */
  const [previewTime, setPreviewTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [cuts, setCuts] = useState<SegmentBoundary[]>([]);

  /** 裁剪区间（相对录制起点，毫秒）与骨架对齐微调（毫秒） */
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [alignMs, setAlignMs] = useState(0);
  /** 回放：跳转请求与视图 */
  const [seekReq, setSeekReq] = useState<{ t: number; key: number } | undefined>(undefined);
  const [previewView, setPreviewView] = useState<ReferenceView>("video");
  const [previewSound, setPreviewSound] = useState(true);
  /** 录制后自动校准骨架/视频对齐 */
  const [calibrating, setCalibrating] = useState(false);
  const [calibInfo, setCalibInfo] = useState<{ offsetMs: number; error: number } | null>(null);
  const aliveRef = useRef(true);
  const [keepVideo, setKeepVideo] = useState(true);
  const [recBytes, setRecBytes] = useState(0);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  /** 模板已保存、视频上传失败：保留 id 以便重试 */
  const [savedId, setSavedId] = useState<string | null>(null);
  const recorderMime = useMemo(() => pickRecorderMime(), []);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [level, setLevel] = useState("LEVEL_1");

  const framesRef = useRef<PoseFrame[]>([]);
  const recordingRef = useRef(false);
  const startPendingRef = useRef(false);
  const recordStartRef = useRef(0);
  const lastSampleRef = useRef(-1);
  const lastUiRef = useRef(0);
  const lastMiniRef = useRef(0);
  const currentRelRef = useRef(0);
  const videoSizeRef = useRef({ w: 1280, h: 720 });
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const demoRef = useRef<DemoRecording | null>(null);
  /** 模板 t=0 那一帧的 performance.now()，用来算视频偏移 */
  const t0PerfRef = useRef(0);

  /* ─────────────────────── 帧采集 ─────────────────────── */

  const handleFrame = useCallback((f: LiveFrame) => {
    // 右上角小窗：8Hz 足够，15Hz 会让整个页面白重渲染
    const now = performance.now();
    if (now - lastMiniRef.current >= 120) {
      lastMiniRef.current = now;
      setLiveLms(f.raw);
    }

    // 倒计时结束后的第一帧才作为录制起点：
    // 这样模板的 t=0 与骨骼动画的 0 点严格对齐，不留空档。
    if (startPendingRef.current) {
      startPendingRef.current = false;
      recordingRef.current = true;
      // 模板时间用画面时间（mediaMs），偏移用推理开始前的 perfMs：
      // 否则推理耗时会被算进模板，回放时骨架比人慢半拍
      recordStartRef.current = f.mediaMs ?? f.t;
      t0PerfRef.current = f.perfMs ?? performance.now();
      lastSampleRef.current = -1;
      lastUiRef.current = 0;
      currentRelRef.current = 0;
      framesRef.current = [];
      setElapsed(0);
      setStage("recording");
      return;
    }

    if (!recordingRef.current) return;

    const rel = (f.mediaMs ?? f.t) - recordStartRef.current;
    if (rel < 0) return;
    currentRelRef.current = rel;

    /**
     * 采样节拍。
     *
     * 不能写严格的 `rel - last >= 100`：推理本身只有 10 帧/秒左右，
     * 帧间隔在 95–105ms 之间抖，一旦某帧落在 99ms 就被整帧丢掉，
     * 结果和推理周期共振、只剩一半帧——实测 4.6 秒只采到 28 帧（5.9Hz），
     * 而元信息声明 10Hz，回放会先跑快再卡住。
     *
     * 放宽到目标间隔的 65%：推理 10Hz 时几乎每帧都留，推理 30Hz 时
     * 仍然按目标频率降采样。真实频率最后从时间戳反算，不靠常量假设。
     */
    if (rel - lastSampleRef.current < SAMPLE_INTERVAL * 0.65) return;
    lastSampleRef.current = rel;
    framesRef.current.push({ t: rel, landmarks: f.raw });

    // 计时器按 4Hz 刷新就够了，10Hz 会把整棵树重渲染 10 次/秒
    if (rel - lastUiRef.current >= 250) {
      lastUiRef.current = rel;
      setElapsed(rel);
      setRecBytes(demoRef.current?.bytes() ?? 0);
    }
  }, []);

  const handleStream = useCallback((s: MediaStream | null) => {
    streamRef.current = s;
  }, []);

  const handleVideoSize = useCallback((w: number, h: number) => {
    videoSizeRef.current = { w, h };
    if (h > 0) setVideoAspect(w / h);
  }, []);

  /**
   * 摄像头出图 → 进入「准备录制」。
   *
   * 之前这里缺了这一步，`stage` 永远停在 `idle`，
   * 于是右侧面板一直显示「打开摄像头」，看起来就是「没有按钮逻辑」。
   */
  const handleCameraReady = useCallback(() => {
    setCameraReady(true);
    setStage((s) => (s === "idle" ? "ready" : s));
  }, []);

  const handleModelReady = useCallback(() => {
    setModelReady(true);
  }, []);

  const closeCamera = useCallback(() => {
    setCameraOn(false);
    setCameraReady(false);
    setModelReady(false);
    setLiveLms(null);
    setStage("idle");
  }, []);

  /* ─────────────────────── 录制控制 ─────────────────────── */

  const startCountdown = useCallback(() => {
    // 双重保险：按钮已禁用，但键盘/自动化仍可能触发
    if (!cameraReady || !modelReady) {
      setError(!cameraReady ? "摄像头还没出画面，请稍候或重新打开。" : "姿态模型还在加载，请稍候。");
      return;
    }
    setError(null);
    setStage("countdown");
    setCountdown(3);
    // 视频录制器在倒计时开始就启动：保证它早于模板 t=0，偏移量恒为正
    demoRef.current?.cancel();
    demoRef.current = keepVideo && streamRef.current ? startDemoRecording(streamRef.current) : null;
    t0PerfRef.current = 0;
    setRecBytes(0);

    let n = 3;
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        setCountdown(0);
        startPendingRef.current = true;
        setStage("arming");
      } else {
        setCountdown(n);
      }
    }, 1000);
  }, [cameraReady, modelReady, keepVideo]);

  const stopRecording = useCallback(async () => {
    // 倒计时还没走完就点了「结束」= 取消，不该报「录制时间太短」
    if (!recordingRef.current) {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      startPendingRef.current = false;
      demoRef.current?.cancel();
      demoRef.current = null;
      setCountdown(0);
      setElapsed(0);
      setStage("ready");
      return;
    }

    recordingRef.current = false;
    const demo = demoRef.current;
    demoRef.current = null;

    const frames = framesRef.current;
    if (frames.length < POSE_RECORD_FPS * 2) {
      setError("录制时间太短（不足 2 秒），请重新录制。");
      demo?.cancel();
      framesRef.current = [];
      setStage("ready");
      return;
    }

    // 关键：先按真实时间重采样到等间隔网格，再编码。
    // 否则模板里「平均帧率」与实际间隔不符，回放时骨架会在部分段落抢跑/拖后。
    const uni = resampleToUniform(frames);
    if (uni.frames.length < 6) {
      setError("录制时间太短，请重新录制。");
      framesRef.current = [];
      setStage("ready");
      return;
    }
    const enc = encodeTemplate(uni.frames);
    const { w, h } = videoSizeRef.current;
    const meta: TemplateMeta = {
      videoW: w,
      videoH: h,
      aspect: h > 0 ? w / h : 1,
      model: "lite",
      delegate: getDelegate(),
      clampCount: enc.clampCount,
      device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 120) : "",
      appVersion: "1",
    };

    /**
     * 采样率用**实测值**，不用 `POSE_RECORD_FPS` 常量。
     *
     * 模板里每帧不带时间戳，回放靠 `帧序号 × 1000 / sampleFps` 定位。
     * 声明 10 而实际只有 5.9，学生端看到的参照动画会跑快 1.7 倍然后卡在半路。
     * 这里从首末帧时间戳反算，声明多少就真是多少。
     */
    // 重采样后 fps 由网格决定，不再反算
    const sampleFps = uni.fps;

    const template = decodeTemplate(enc.data, meta, [], sampleFps, enc.frameCount);

    const recorded = demo ? await demo.stop() : null;
    const video = recorded
      ? {
          ...recorded,
          offsetMs: Math.max(0, Math.round(t0PerfRef.current - demo!.startedAt())),
          url: URL.createObjectURL(recorded.blob),
        }
      : null;

    setDraft({
      data: enc.data,
      frames: uni.frames,
      meta,
      sampleFps,
      durationMs: enc.durationMs,
      frameCount: enc.frameCount,
      template,
      clampCount: enc.clampCount,
      video,
    });
    setTrimStart(0);
    setTrimEnd(enc.durationMs);
    setAlignMs(0);
    setPreviewView(video ? "video" : "skeleton");
    setCalibInfo(null);
    if (video) {
      // 用录好的视频反推真实偏移：MediaRecorder 起录预热无法从 API 拿到，只能实测
      setCalibrating(true);
      void calibrateVideoOffset({
        template,
        videoUrl: video.url,
        roughOffsetMs: video.offsetMs,
        onProgress: () => undefined,
      })
        .then((res) => {
          if (!aliveRef.current || !res) return;
          setCalibInfo({ offsetMs: res.offsetMs, error: res.error });
          // 只校正视频偏移；模板本身不受影响
          setDraft((d) => (d?.video ? { ...d, video: { ...d.video, offsetMs: res.offsetMs } } : d));
        })
        .finally(() => {
          if (aliveRef.current) setCalibrating(false);
        });
    }
    // 分段从零开始，由教师在时间轴上标
    setCuts([]);
    setPreviewTime(0);
    setPlaying(true);
    setError(null);
    setStage("preview");
  }, []);

  const resetAll = useCallback(() => {
    recordingRef.current = false;
    demoRef.current?.cancel();
    demoRef.current = null;
    setDraft((d) => {
      if (d?.video) URL.revokeObjectURL(d.video.url);
      return null;
    });
    setUpload(null);
    setSavedId(null);
    startPendingRef.current = false;
    framesRef.current = [];
    setCuts([]);
    setPreviewTime(0);
    setPlaying(true);
    setElapsed(0);
    setError(null);
    // 回放阶段 PoseStage 是卸载的，摄像头轨道已经停了；
    // 这里清掉就绪标记，等它重新挂载、重新出图后再放行「开始录制」
    setCameraReady(false);
    setStage("ready");
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      demoRef.current?.cancel();
    };
  }, []);

  /* ─────────────────────── 裁剪与分段 ─────────────────────── */

  /**
   * 裁剪后的模板与视频偏移。
   *
   * 裁剪只做「逻辑裁剪」：帧序列按区间切片并整体前移，视频文件不重编码，
   * 只把视频起始偏移往后挪 realStart —— 播放器按偏移取帧，被裁掉的片段永远不会出现。
   * 不需要服务端 ffmpeg，保存几乎瞬时；原始视频也保留，以后想改区间还能重来。
   *
   * 帧序列在录制结束时已经被重采样成等间隔网格，所以按索引切片与按时间切片等价，
   * 切出来的帧时间戳仍然严格等于「帧序号 / fps」。
   */
  const edited = useMemo(() => {
    if (!draft) return null;
    const step = 1000 / draft.sampleFps;
    const maxIdx = Math.max(0, draft.frames.length - 1);
    const startIdx = Math.max(0, Math.min(Math.round(trimStart / step), maxIdx - 4));
    const endIdx = Math.max(startIdx + 4, Math.min(Math.round((trimEnd || draft.durationMs) / step), maxIdx));
    const sliced = draft.frames
      .slice(startIdx, endIdx + 1)
      .map((f, i) => ({ t: i * step, landmarks: f.landmarks }));
    if (sliced.length < 5) return null;
    const enc = encodeTemplate(sliced);
    const template = decodeTemplate(enc.data, draft.meta, [], draft.sampleFps, enc.frameCount);
    const realStart = startIdx * step;
    const realEnd = endIdx * step;
    const videoOffsetMs = draft.video
      ? Math.max(0, Math.round(draft.video.offsetMs + realStart + alignMs))
      : 0;
    return {
      data: enc.data,
      meta: draft.meta,
      sampleFps: draft.sampleFps,
      durationMs: enc.durationMs,
      frameCount: enc.frameCount,
      template,
      clampCount: enc.clampCount,
      video: draft.video ? { ...draft.video, offsetMs: videoOffsetMs } : null,
      start: realStart,
      end: realEnd,
    };
  }, [draft, trimStart, trimEnd, alignMs]);

  /** 裁剪区间一变，分段的基准就变了：清掉让老师重标，避免半截分段 */
  const trimKeyRef = useRef("");
  useEffect(() => {
    if (!draft) return;
    const key = `${Math.round(trimStart)}-${Math.round(trimEnd)}`;
    if (trimKeyRef.current && trimKeyRef.current !== key) {
      setCuts([]);
      setPreviewTime(0);
      setSeekReq({ t: 0, key: Date.now() });
    }
    trimKeyRef.current = key;
  }, [draft, trimStart, trimEnd]);

  /** 裁剪把时长改短后，播放头不能停在区间外 */
  useEffect(() => {
    if (!edited) return;
    setPreviewTime((t) => Math.min(t, edited.durationMs));
  }, [edited]);

  /** 分段按裁剪后的时长生成 */
  const segments: RoutineSegment[] = useMemo(
    () => (edited ? buildSegments(cuts, edited.durationMs, 4) : []),
    [cuts, edited]
  );





  const addCutAtPlayhead = useCallback(() => {
    if (!draft || !edited) return;
    const t = Math.round(previewTime);
    if (t < 300 || t > edited.durationMs - 300) {
      setError("分界点太靠近开头或结尾，换一个位置再试。");
      return;
    }
    setError(null);
    setCuts((prev) => [...prev, { t }].sort((a, b) => a.t - b.t));
  }, [draft, edited, previewTime]);

  const removeCut = useCallback((t: number) => {
    setCuts((prev) => prev.filter((c) => c.t !== t));
  }, []);

  /* ─────────────────────── 保存 ─────────────────────── */

  const save = useCallback(async () => {
    if (!draft || !edited) return;
    if (!name.trim()) {
      setError("请填写套路名称");
      return;
    }

    setStage("saving");
    setError(null);

    try {
      const fd = new FormData();
      fd.set(
        "meta",
        JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          level,
          sampleFps: edited.sampleFps,
          frameCount: edited.frameCount,
          durationMs: edited.durationMs,
          meta: edited.meta,
          segments,
        })
      );
      // slice() 保证 Blob 拿到的是独立且大小精确的 buffer，
      // 直接传 .buffer 在视图有偏移时会把多余字节也带上
      const payload = edited.data.slice();
      fd.set(
        "frames",
        new Blob([payload.buffer as ArrayBuffer], { type: "application/octet-stream" }),
        "frames.bin"
      );

      const res = await fetch("/api/aerobics/routines", { method: "POST", body: fd });
      const json = (await res.json()) as
        | { ok: true; routine: { id: string } }
        | { ok: false; error: string };

      if (!res.ok || !json.ok) {
        setError("error" in json ? json.error : "保存失败");
        setStage("preview");
        return;
      }

      const id = json.routine.id;
      setSavedId(id);
      if (edited.video && keepVideo) {
        const up = await uploadDemoVideo(id, edited.video.blob, edited.video.mime, edited.video.offsetMs, setUpload);
        if (!up.ok) {
          // 模板（骨架）已经保存成功，视频可以重试或跳过
          setError(`骨架模板已保存，但示范视频上传失败：${up.error}`);
          setStage("preview");
          return;
        }
      }
      router.push(`/teacher/aerobics/${id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请检查网络");
      setStage("preview");
    }
  }, [draft, edited, name, description, level, segments, router, keepVideo]);

  const retryVideo = useCallback(async () => {
    if (!edited?.video || !savedId) return;
    setStage("saving");
    setError(null);
    const up = await uploadDemoVideo(savedId, edited.video.blob, edited.video.mime, edited.video.offsetMs, setUpload);
    if (!up.ok) {
      setError(`示范视频上传失败：${up.error}`);
      setStage("preview");
      return;
    }
    router.push(`/teacher/aerobics/${savedId}`);
    router.refresh();
  }, [edited, savedId, router]);

  const previewVideo: RoutineVideo | null = useMemo(
    () => (edited?.video ? { src: edited.video.url, mime: edited.video.mime, offsetMs: edited.video.offsetMs } : null),
    [edited]
  );

  /* ─────────────────────── 渲染 ─────────────────────── */

  const recording = stage === "recording";

  const shell = immersive
    ? "fixed inset-0 z-40 flex flex-col bg-black"
    : "relative flex aspect-video w-full flex-col overflow-hidden rounded-card border border-line bg-black";

  /**
   * 顶部悬浮条。
   *
   * **必须渲染在视频列内部**，不能放在 shell 上：回放阶段 shell 是「视频 + 右侧表单」
   * 的横向布局，顶栏若横跨整个 shell，右半截会直接压在表单的「确认并保存」标题行上。
   */
  const topBar = (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 p-3">
      <div className="pointer-events-auto flex min-w-0 items-center gap-2">
        <Link href="/teacher/aerobics" className={stageBtnGhost}>
          ← 返回
        </Link>
        <span className="truncate rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[12px] font-semibold text-white/90 backdrop-blur-md">
          录制标准动作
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
  );

  return (
    <div ref={ref} className={shell}>
      {(stage === "preview" || stage === "saving") && draft ? (
        /* ─────────────── 回放 + 分段编辑 ─────────────── */
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="relative min-h-0 flex-1">
            {topBar}

            <ReferencePlayer
              template={edited?.template ?? draft.template}
              playing={playing}
              seek={seekReq}
              onTime={setPreviewTime}
              video={previewVideo}
              view={previewView}
              sound={previewSound}
              drawStyle="skin"
              bare
              label={null}
              className="h-full w-full"
            />
            <div className="absolute right-3 top-14 z-30 flex items-center gap-1.5">
              <ReferenceViewToggle value={previewView} onChange={setPreviewView} hasVideo={!!previewVideo} />
              {previewVideo && (
                <button
                  type="button"
                  onClick={() => setPreviewSound((v) => !v)}
                  aria-pressed={previewSound}
                  aria-label={previewSound ? "关闭示范视频原声" : "开启示范视频原声"}
                  title={previewSound ? "原声：开" : "原声：关"}
                  className={`${stageBtnGhost} !px-2.5`}
                >
                  {previewSound ? "原声开" : "原声关"}
                </button>
              )}
            </div>

            <div className="absolute inset-x-0 bottom-0 z-20 space-y-2 bg-gradient-to-t from-black/90 via-black/70 to-transparent p-4 pt-10">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className={stageBtnGhost}
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? "暂停" : "播放"}
                </button>
                <span className="num text-[12px] text-white/80">
                  {fmt(previewTime)} / {fmt(edited?.durationMs ?? draft.durationMs)}
                </span>
                <span className="text-[11.5px] text-white/55">
                  共 {segments.length} 段
                  {segments[0]?.auto ? "（未分段，按时间均分）" : "（已手动分段）"}
                </span>
              </div>

              {/*
                时间轴按「原始录制时长」画：被裁掉的头部/尾部压暗，播放头在裁剪区间内移动。
                点哪跳哪，跳到区间外时自动夹到区间内。
              */}
              <div
                className="relative h-9 w-full cursor-pointer overflow-hidden rounded-lg bg-white/10"
                onPointerDown={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
                  const raw = ratio * draft.durationMs;
                  const start = edited?.start ?? 0;
                  const end = edited?.end ?? draft.durationMs;
                  const clamped = Math.min(end, Math.max(start, raw));
                  const t = clamped - start;
                  setPreviewTime(t);
                  setSeekReq({ t, key: Date.now() });
                  setPlaying(false);
                }}
              >
                {/* 裁剪区间 */}
                {edited && (
                  <>
                    <div
                      className="absolute inset-y-0 bg-brand/15"
                      style={{ left: `${(edited.start / draft.durationMs) * 100}%`, width: `${((edited.end - edited.start) / draft.durationMs) * 100}%` }}
                    />
                    <div className="absolute inset-y-0 left-0 bg-black/55" style={{ width: `${(edited.start / draft.durationMs) * 100}%` }} />
                    <div className="absolute inset-y-0 right-0 bg-black/55" style={{ width: `${((draft.durationMs - edited.end) / draft.durationMs) * 100}%` }} />
                  </>
                )}
                {segments.map((s, i) => (
                  <div
                    key={`${s.startMs}-${i}`}
                    className={`absolute inset-y-0 border-r border-black/30 ${i % 2 ? "bg-brand/25" : "bg-brand/10"}`}
                    style={{
                      left: `${(((edited?.start ?? 0) + s.startMs) / draft.durationMs) * 100}%`,
                      width: `${((s.endMs - s.startMs) / draft.durationMs) * 100}%`,
                    }}
                  />
                ))}
                {cuts.map((c) => (
                  <div
                    key={`cut-${c.t}`}
                    className="absolute inset-y-0 w-[2px] bg-white/90"
                    style={{ left: `${(((edited?.start ?? 0) + c.t) / draft.durationMs) * 100}%` }}
                  />
                ))}
                <div
                  className="absolute inset-y-0 w-[2px] bg-grade-fail"
                  style={{ left: `${(((edited?.start ?? 0) + previewTime) / draft.durationMs) * 100}%` }}
                />
              </div>

              {/* 裁剪：前后各拖一个把手，把按开始/结束按钮前后的多余片段去掉 */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-[11.5px] text-white/75">
                  <span className="w-10 shrink-0">起点</span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, draft.durationMs - 400)}
                    step={50}
                    value={trimStart}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setTrimStart(Math.min(v, trimEnd - 400));
                    }}
                    className="h-1.5 flex-1 cursor-pointer accent-brand"
                    aria-label="裁剪起点"
                  />
                  <span className="num w-12 shrink-0 text-right">{fmt(trimStart)}</span>
                </label>
                <label className="flex items-center gap-2 text-[11.5px] text-white/75">
                  <span className="w-10 shrink-0">终点</span>
                  <input
                    type="range"
                    min={400}
                    max={draft.durationMs}
                    step={50}
                    value={trimEnd}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setTrimEnd(Math.max(v, trimStart + 400));
                    }}
                    className="h-1.5 flex-1 cursor-pointer accent-brand"
                    aria-label="裁剪终点"
                  />
                  <span className="num w-12 shrink-0 text-right">{fmt(trimEnd)}</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={stageBtnGhost}
                  onClick={() => setTrimStart(Math.min(Math.round((edited?.start ?? 0) + previewTime), trimEnd - 400))}
                >
                  以当前位置为起点
                </button>
                <button
                  type="button"
                  className={stageBtnGhost}
                  onClick={() => setTrimEnd(Math.max(Math.round((edited?.start ?? 0) + previewTime), trimStart + 400))}
                >
                  以当前位置为终点
                </button>
                <button
                  type="button"
                  className={stageBtnGhost}
                  onClick={() => {
                    setTrimStart(0);
                    setTrimEnd(draft.durationMs);
                    setAlignMs(0);
                  }}
                >
                  重置裁剪
                </button>
                <span className="text-[11.5px] text-white/55">
                  裁剪后 {(Math.max(400, (edited?.end ?? 0) - (edited?.start ?? 0)) / 1000).toFixed(1)}s
                </span>
              </div>

              {/* 骨架对齐微调：叠加视图里边看边调，写进视频偏移 */}
              {previewVideo && (
                <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11.5px] text-white/75">
                  <span className="shrink-0">骨架对齐</span>
                  <input
                    type="range"
                    min={-500}
                    max={500}
                    step={25}
                    value={alignMs}
                    onChange={(e) => setAlignMs(Number(e.target.value))}
                    className="h-1.5 flex-1 cursor-pointer accent-brand"
                    aria-label="骨架对齐微调"
                  />
                  <span className="num w-16 shrink-0 text-right">{alignMs > 0 ? `+${alignMs}` : alignMs}ms</span>
                  <button
                    type="button"
                    onClick={() => setAlignMs(0)}
                    className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/85 hover:bg-white/20"
                  >
                    归零
                  </button>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={stageBtn} onClick={addCutAtPlayhead}>
                  ＋ 在 {fmt(previewTime)} 处分段
                </button>
                {cuts.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cuts.map((c, i) => (
                      <button
                        key={`tag-${c.t}`}
                        type="button"
                        onClick={() => removeCut(c.t)}
                        className="rounded-full bg-white/15 px-2 py-1 text-[11.5px] text-white/85 hover:bg-grade-fail/70"
                        title="点击删除这个分界点"
                      >
                        第 {i + 1} 段止于 {fmt(c.t)} ×
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[11.5px] text-white/55">
                    不分段也可以保存，系统会按时间均分成 4 段
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 右侧表单 */}
          <aside className="min-h-0 w-full shrink-0 overflow-auto border-t border-white/10 bg-card p-4 lg:w-[380px] lg:border-l lg:border-t-0">
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] font-semibold text-ink">确认并保存</span>
                <span className="num text-[12px] text-sub">
                  {((edited?.durationMs ?? draft.durationMs) / 1000).toFixed(1)}s · {edited?.frameCount ?? draft.frameCount} 帧 ·{" "}
                  {((edited?.data.byteLength ?? draft.data.byteLength) / 1024).toFixed(0)}KB
                </span>
              </div>

              <div>
                <label className="label" htmlFor="routine-name">
                  套路名称
                </label>
                <input
                  id="routine-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="如：大众健美操一级 A 组"
                  maxLength={60}
                />
              </div>

              <div>
                <label className="label" htmlFor="routine-level">
                  级别
                </label>
                <select
                  id="routine-level"
                  className="input"
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                >
                  {LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label" htmlFor="routine-desc">
                  说明（可选）
                </label>
                <textarea
                  id="routine-desc"
                  className="input min-h-[64px]"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={300}
                  placeholder="如：第 1–4 个八拍，重点在手臂上举幅度"
                />
              </div>

              <div className="rounded-btn border border-line bg-well px-3 py-2">
                <p className="text-[11.5px] leading-relaxed text-sub">
                  录制宽高比 {draft.meta.aspect.toFixed(2)}，实测 {draft.sampleFps} 帧/秒（已按真实时间重采样），
                  {draft.meta.delegate} 推理。
                  {draft.video
                    ? ` 示范视频 ${mimeLabel(draft.video.mime)}，${(draft.video.blob.size / 1024 / 1024).toFixed(1)}MB。`
                    : " 本次没有录到示范视频（浏览器不支持或已关闭），学生只能看骨架。"}
                  {calibrating && " 正在自动校准骨架与画面对齐…"}
                  {calibInfo && !calibrating && ` 已自动校准：偏移 ${calibInfo.offsetMs}ms，平均偏差 ${(calibInfo.error * 100).toFixed(1)}%。`}
                  {draft.clampCount > 0 &&
                    ` 有 ${draft.clampCount} 个坐标点超出范围已被截断。`}
                </p>
              </div>

              {draft.video && (
                <label className="flex cursor-pointer items-start gap-2 rounded-btn border border-line px-3 py-2 text-[12px] text-body">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-brand"
                    checked={keepVideo}
                    disabled={!!savedId}
                    onChange={(e) => setKeepVideo(e.target.checked)}
                  />
                  <span>
                    同时保存示范视频
                    <span className="block text-[11px] text-sub">学生可切换看你的真人示范；仅登录用户可见，可随时在套路详情页删除。</span>
                  </span>
                </label>
              )}

              {upload && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11.5px] text-sub">
                    <span>上传示范视频</span>
                    <span className="num">
                      {(upload.sent / 1024 / 1024).toFixed(1)} / {(upload.total / 1024 / 1024).toFixed(1)} MB
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-well">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-dark to-brand transition-[width] duration-300"
                      style={{ width: `${upload.total ? (upload.sent / upload.total) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              )}

              {error && (
                <p className="notice-err">
                  {error}
                </p>
              )}

              <div className="flex gap-2">
                {savedId ? (
                  <>
                    <button type="button" className="btn-primary flex-1" onClick={() => void retryVideo()} disabled={stage === "saving"}>
                      {stage === "saving" ? "正在上传…" : "重试上传视频"}
                    </button>
                    <a className="btn-ghost" href={`/teacher/aerobics/${savedId}`}>
                      跳过视频
                    </a>
                  </>
                ) : (
                <button type="button" className="btn-primary flex-1" onClick={save} disabled={stage === "saving"}>
                  {stage === "saving" ? (upload ? "正在上传视频…" : "正在保存…") : "保存模板"}
                </button>
                )}
                <button type="button" className="btn-ghost" onClick={resetAll}>
                  重录
                </button>
              </div>
            </div>
          </aside>
        </div>
      ) : (
        /* ─────────────── 摄像头 + 录制 ─────────────── */
        <div className="relative min-h-0 flex-1">
          {topBar}

          <PoseStage
            key={cameraKey}
            cameraOn={cameraOn}
            // 摄像头一开就推理：教师能看到自己的骨架，先调好站位再录
            running={cameraReady}
            onFrame={handleFrame}
            onStats={setStats}
            onError={(m) => m && setError(m)}
            onCameraReady={handleCameraReady}
            onModelReady={handleModelReady}
            onVideoSize={handleVideoSize}
            onStream={handleStream}
            inferFps={POSE_RECORD_FPS}
            drawStyle="skin"
            bare
            hud={false}
            className="h-full w-full"
            overlay={
              <>
                {stage === "countdown" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                    <span key={countdown} className="num text-[120px] leading-none text-white [text-shadow:0_0_40px_rgb(var(--c-glow)/0.8)] motion-safe:animate-[rise_0.45s_var(--ease-out)]">{countdown}</span>
                  </div>
                )}
                {stage === "arming" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                    <span className="text-[15px] font-semibold text-white">
                      请站到画面中央，全身入镜
                    </span>
                  </div>
                )}
                {recording && (
                  <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-3 py-1">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-grade-fail" />
                    <span className="num text-[13px] font-bold text-white">
                      {(elapsed / 1000).toFixed(1)}s
                    </span>
                    <span className="text-[11px] text-white/70">{framesRef.current.length} 帧</span>
                    {recBytes > 0 && (
                      <span className="text-[11px] text-white/60">
                        · 视频 {(recBytes / 1024 / 1024).toFixed(1)}MB
                      </span>
                    )}
                  </div>
                )}
              </>
            }
          />

          {/* 右上角骨架小窗：只看骨架，不受背景干扰 */}
          {cameraReady && (
            <div
              className="pointer-events-none absolute right-3 top-16 z-20 w-[26%] max-w-[190px] overflow-hidden rounded-card border border-white/15 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8),0_0_0_1px_rgb(var(--c-glow)/0.18)]"
              // 盒子比例跟着摄像头走。写死 16:9 时，4:3 的画面会在盒子里左右留黑边，
              // 人形被压到只剩一半高度，小窗就失去意义了
              style={{ aspectRatio: String(videoAspect), maxHeight: "32vh" }}
            >
              <SkeletonView
                landmarks={liveLms}
                aspect={videoAspect}
                drawStyle="skin"
                label="骨架"
                className="h-full w-full"
              />
            </div>
          )}

          {error && (
            <div className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
              <p className="max-w-[560px] rounded-card border border-white/15 bg-grade-fail/90 px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_10px_30px_-8px_rgb(var(--c-fail)/0.7)] backdrop-blur-md">
                {error}
              </p>
            </div>
          )}

          {/* 底部控制条 */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2 p-4">
            {stats && (recording || stage === "arming" || stage === "countdown") && (
              <p className="rounded-full bg-black/45 px-3 py-1 text-[11px] text-white/70 backdrop-blur-sm">
                推理 {stats.fps} fps · p95 {stats.p95Ms}ms · {stats.delegate} · 可见{" "}
                {stats.visiblePoints}/33 点
              </p>
            )}

            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
              {!cameraReady ? (
                <>
                  <button
                    type="button"
                    className={stageBtnPrimary}
                    onClick={() => {
                      if (cameraOn) {
                        // 已经点过一次但没出图（多半是权限被拒/设备被占用）：
                        // 重挂组件才能真正重新申请一次
                        setError(null);
                        setCameraKey((k) => k + 1);
                      } else {
                        setCameraOn(true);
                      }
                    }}
                  >
                    {cameraOn ? (error ? "重新打开摄像头" : "正在打开摄像头…") : "打开摄像头"}
                  </button>
                  <span className="rounded-full bg-black/45 px-3 py-1.5 text-[11.5px] text-white/70 backdrop-blur-sm">
                    全身入镜 · 距离 2.5–3 米 · 正面朝向镜头
                  </span>
                </>
              ) : stage === "ready" ? (
                <>
                  <button
                    type="button"
                    className={stageBtnPrimary}
                    onClick={startCountdown}
                    disabled={!modelReady}
                  >
                    {modelReady ? "开始录制" : "姿态模型加载中…"}
                  </button>
                  <button type="button" className={stageBtn} onClick={closeCamera}>
                    关闭摄像头
                  </button>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-[11.5px] text-white/80 backdrop-blur-md">
                    <input
                      type="checkbox"
                      className="accent-brand"
                      checked={keepVideo && !!recorderMime}
                      disabled={!recorderMime}
                      onChange={(e) => setKeepVideo(e.target.checked)}
                    />
                    {recorderMime ? `同时录示范视频（${mimeLabel(recorderMime)}）` : "此浏览器不支持录视频，只录骨架"}
                  </label>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={recording ? stageBtnPrimary : stageBtn}
                    onClick={() => void stopRecording()}
                  >
                    {recording ? "结束录制" : "取消"}
                  </button>
                  {recording && (
                    <span className="rounded-full bg-black/45 px-3 py-1.5 text-[11.5px] text-white/70 backdrop-blur-sm">
                      动作从头做到尾即可，分段等录完再标
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

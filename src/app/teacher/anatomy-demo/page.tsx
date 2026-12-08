"use client";
/**
 * 解剖模型 + 肌肉动作体感试用页（试验性）。
 *
 * 视觉：BodyParts3D 4.0 真实解剖模型（CC BY 4.0），目标肌红色高亮；
 * 判定：复用现有 PoseStage 摄像头推理 + 肌肉动作规则，全部在浏览器本地完成。
 * 本页不落库、不上传视频、不写任何国标成绩。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AnatomyScene from "@/components/anatomy/anatomy-scene";
import { PoseStage, type LiveFrame, type PoseStats } from "@/components/aerobics/pose-stage";
import { extractFeatures } from "@/lib/pose/features";
import {
  actionForKeyword,
  evaluateMuscleAction,
  type MuscleAction,
  type MuscleEvaluation,
} from "@/lib/pose/muscle-actions";
import {
  emptySession,
  pushSample,
  sessionSummary,
  type MuscleSessionState,
} from "@/lib/pose/muscle-session";
import { type Atlas, type SceneState, type SystemId, type View } from "@/lib/anatomy/types";
import "./demo.css";

const TARGETS: Array<{ label: string; keyword: string; supported: boolean }> = [
  { label: "三角肌", keyword: "deltoid", supported: true },
  { label: "肱二头肌", keyword: "biceps brachii", supported: true },
  { label: "胸大肌", keyword: "pectoralis major", supported: true },
  { label: "股四头肌", keyword: "quadriceps", supported: true },
  { label: "臀大肌", keyword: "gluteus maximus", supported: false },
  { label: "腓肠肌", keyword: "gastrocnemius", supported: false },
];

const INITIAL: SceneState = {
  explode: 0,
  visible: ["skeletal", "muscular"],
  selected: [],
  isolate: false,
  view: "three-quarter",
  rotate: false,
  reset: 0,
};

/** 用 Web Audio 生成短提示音，不引入音频文件 */
function beep(ctx: AudioContext | null, freq: number, durationMs = 90) {
  if (!ctx || ctx.state !== "running") return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.08, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + durationMs / 1000);
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function AnatomyDemoPage() {
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [state, setState] = useState<SceneState>(INITIAL);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  const [action, setAction] = useState<MuscleAction | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [running, setRunning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [stats, setStats] = useState<PoseStats | null>(null);
  const [live, setLive] = useState<MuscleEvaluation | null>(null);
  const [session, setSession] = useState<MuscleSessionState>(emptySession);
  const sessionRef = useRef(session);
  const [soundOn, setSoundOn] = useState(true);
  const [mirror, setMirror] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const rootRef = useRef<HTMLElement>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const prevStable = useRef(false);
  const startedAt = useRef(0);
  const lastEmit = useRef(0);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/anatomy/atlas.json", { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error("缺少解剖模型资产");
        return r.json() as Promise<Atlas>;
      })
      .then(setAtlas)
      .catch((e: unknown) => {
        if (e instanceof Error && e.name === "AbortError") return;
        setError("未找到解剖模型资产。请先运行 npm run anatomy:assets，再刷新本页。");
      });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!running) return;
    startedAt.current = Date.now();
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => () => { void audioRef.current?.close(); }, []);

  const parts = useMemo(() => new Map(atlas?.parts.map((p) => [p.id, p])), [atlas]);
  const results = useMemo(() => {
    if (!atlas || !query.trim()) return [];
    const q = query.trim().toLowerCase();
    return atlas.concepts
      .filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.length - b.name.length)
      .slice(0, 20);
  }, [atlas, query]);

  const selectMuscle = useCallback((elements: string[], name?: string) => {
    if (!elements.length) return;
    setState((s) => ({ ...s, selected: elements, isolate: false }));
    setAction(name ? actionForKeyword(name) : null);
    setLive(null);
    setSession(emptySession());
    sessionRef.current = emptySession();
    prevStable.current = false;
  }, []);

  const pickTarget = (keyword: string) => {
    if (!atlas) return;
    const names = atlas.concepts
      .filter((c) => c.name.toLowerCase().includes(keyword))
      .sort((a, b) => a.name.length - b.name.length)
      .slice(0, 4);
    selectMuscle(names.flatMap((c) => c.elements), names[0]?.name ?? keyword);
  };

  const handleFrame = useCallback(
    (frame: LiveFrame) => {
      if (!action || !frame.norm) return;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - lastEmit.current < 120) return; // 约 8Hz 刷新 UI，避免 React 每帧重渲染
      lastEmit.current = now;
      const result = evaluateMuscleAction(action, extractFeatures(frame.norm, frame.t));
      setLive(result);
      const next = pushSample(sessionRef.current, { score: result.score, hit: result.hit, t: now });
      sessionRef.current = next;
      setSession(next);
      if (next.stableHit && !prevStable.current && soundOn) {
        beep(audioRef.current, 880, 110);
      }
      prevStable.current = next.stableHit;
    },
    [action, soundOn]
  );

  const start = async () => {
    if (!action) return;
    if (!audioRef.current && typeof AudioContext !== "undefined") {
      audioRef.current = new AudioContext();
    }
    if (audioRef.current?.state === "suspended") void audioRef.current.resume();
    setCameraError(null);
    setElapsed(0);
    setSession(emptySession());
    sessionRef.current = emptySession();
    prevStable.current = false;
    setCameraOn(true);
    setRunning(true);
    beep(audioRef.current, 660, 70);
  };

  const stop = () => {
    setRunning(false);
    setCameraOn(false);
    setLive(null);
    if (soundOn) beep(audioRef.current, 440, 120);
  };

  const toggleFullscreen = async () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await el.requestFullscreen();
  };

  const toggleSystem = (id: SystemId) => {
    setState((s) => ({
      ...s,
      visible: s.visible.includes(id) ? s.visible.filter((x) => x !== id) : [...s.visible, id],
    }));
  };

  const selectedNames = state.selected
    .map((id) => parts.get(id)?.name)
    .filter((x): x is string => !!x);

  return (
    <main className="anatomy-demo" ref={rootRef}>
      <header className="anatomy-head">
        <div>
          <p className="anatomy-eyebrow">试验性 · 体感动作验证</p>
          <h1>3D 解剖模型 + 肌肉动作识别</h1>
          <p className="anatomy-sub">选肌肉 → 做动作 → 摄像头实时判定 → 红色高亮反馈；不落库、不写国标成绩。</p>
        </div>
        <div className="anatomy-head-actions">
          <span className="anatomy-badge">BodyParts3D 4.0 · CC BY 4.0</span>
          <button type="button" className="anatomy-fullscreen" onClick={toggleFullscreen}>
            {fullscreen ? "退出全屏" : "大屏模式"}
          </button>
        </div>
      </header>

      {error && <div className="anatomy-error">{error}</div>}

      <div className="anatomy-grid">
        <div className="anatomy-left">
          <section className="anatomy-stage">
            {atlas && !error ? (
              <AnatomyScene
                atlas={atlas}
                state={state}
                onSelect={(id) => selectMuscle([id], parts.get(id)?.name)}
                onProgress={setProgress}
                onError={setError}
              />
            ) : (
              <div className="anatomy-loading">正在准备模型… {progress}%</div>
            )}
            {progress > 0 && progress < 100 && !error && (
              <div className="anatomy-progress"><i style={{ width: `${progress}%` }} /></div>
            )}
            {session.stableHit && <div className="anatomy-hit">✓ 动作达标 · 连续 {session.streak} 帧</div>}
          </section>

          <section className="anatomy-camera">
            <div className="anatomy-camera-head">
              <div>
                <h2>摄像头判定</h2>
                <p>{action ? action.cue : "先在右侧选一块支持判定的肌肉"}</p>
              </div>
              <div className="anatomy-camera-actions">
                <label className="anatomy-toggle">
                  <input type="checkbox" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} />提示音
                </label>
                <label className="anatomy-toggle">
                  <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />镜像
                </label>
                <button type="button" onClick={start} disabled={!action || cameraOn}>
                  {cameraOn ? "已开启" : "开始跟练"}
                </button>
                <button type="button" onClick={stop} disabled={!cameraOn}>结束</button>
              </div>
            </div>
            <div className="anatomy-camera-body">
              <div className="anatomy-camera-view">
                <PoseStage
                  cameraOn={cameraOn}
                  running={running}
                  onFrame={handleFrame}
                  onStats={setStats}
                  onError={setCameraError}
                  highlight={live?.highlight}
                  mirror={mirror}
                  hud={false}
                />
              </div>
              <div className="anatomy-camera-score">
                <div className="anatomy-score-top">
                  <div className="anatomy-score-num">{session.avg || "—"}<small>/100</small></div>
                  <div className="anatomy-score-clock">{formatClock(elapsed)}</div>
                </div>
                <p className="anatomy-score-msg">{cameraError ?? live?.message ?? "等待摄像头画面…"}</p>
                {live && (
                  <ul className="anatomy-checks">
                    {live.checks.map((c) => (
                      <li key={c.key} className={c.ok ? "ok" : c.value == null ? "unknown" : "bad"}>
                        <span>{c.label}</span>
                        <b>{c.value == null ? "未识别" : `${c.value.toFixed(0)}${c.unit} / ${c.target}`}</b>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="anatomy-session">
                  <span>最高 {session.best}</span>
                  <span>达标 {session.hitCount} 次</span>
                  <span>最长连续 {session.longestStreak} 帧</span>
                </div>
                <p className="anatomy-stats">
                  {stats ? `${stats.delegate} · ${stats.fps} fps · ${stats.visiblePoints}/33 点` : sessionSummary(session)}
                </p>
              </div>
            </div>
          </section>
        </div>

        <aside className="anatomy-panel">
          <section>
            <h2>目标肌肉</h2>
            <div className="anatomy-targets">
              {TARGETS.map((t) => (
                <button
                  key={t.keyword}
                  type="button"
                  className={t.supported ? "" : "unsupported"}
                  title={t.supported ? "" : "仅展示，暂无判定规则"}
                  onClick={() => pickTarget(t.keyword)}
                >
                  {t.label}{t.supported ? "" : " *"}
                </button>
              ))}
            </div>
            <p className="anatomy-note">* 仅可在 3D 模型上高亮，暂不支持动作判定</p>
            <input
              className="anatomy-search"
              placeholder="搜索解剖结构（英文）"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {results.length > 0 && (
              <ul className="anatomy-results">
                {results.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => selectMuscle(c.elements, c.name)}>
                      {c.name} <span>{c.elements.length} 块</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2>当前动作</h2>
            <p className="anatomy-selected">
              {action ? action.label : "这块肌肉仅展示，暂无判定规则（带 * 的按钮）"}
            </p>
          </section>

          <section>
            <h2>显示层</h2>
            <div className="anatomy-layers">
              {(["muscular", "skeletal"] as SystemId[]).map((id) => (
                <label key={id}>
                  <input type="checkbox" checked={state.visible.includes(id)} onChange={() => toggleSystem(id)} />
                  {id === "muscular" ? "肌肉" : "骨骼"}
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={state.isolate}
                  onChange={(e) => setState((s) => ({ ...s, isolate: e.target.checked }))}
                />
                仅看选中
              </label>
            </div>
          </section>

          <section>
            <h2>视角</h2>
            <div className="anatomy-views">
              {(["front", "side", "back", "three-quarter"] as View[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  className={state.view === v ? "active" : ""}
                  onClick={() => setState((s) => ({ ...s, view: v, reset: s.reset + 1 }))}
                >
                  {{ front: "正面", side: "侧面", back: "背面", "three-quarter": "斜视" }[v]}
                </button>
              ))}
            </div>
          </section>

          <section>
            <h2>当前高亮</h2>
            <p className="anatomy-selected">
              {selectedNames.length ? selectedNames.slice(0, 8).join("、") + (selectedNames.length > 8 ? ` 等 ${selectedNames.length} 块` : "") : "尚未选择，点上方肌肉按钮试试"}
            </p>
          </section>

          <footer className="anatomy-credit">
            BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.
            渲染核心改编自 ashemag/human-atlas（MIT）。
          </footer>
        </aside>
      </div>
    </main>
  );
}

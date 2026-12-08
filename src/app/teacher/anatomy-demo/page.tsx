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
  type Atlas,
  type SceneState,
  type SystemId,
  type View,
} from "@/lib/anatomy/types";
import "./demo.css";

const TARGETS: Array<{ label: string; keyword: string }> = [
  { label: "三角肌", keyword: "deltoid" },
  { label: "肱二头肌", keyword: "biceps brachii" },
  { label: "胸大肌", keyword: "pectoralis major" },
  { label: "股四头肌", keyword: "quadriceps" },
  { label: "臀大肌", keyword: "gluteus maximus" },
  { label: "腓肠肌", keyword: "gastrocnemius" },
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
      setLive(evaluateMuscleAction(action, extractFeatures(frame.norm, frame.t)));
    },
    [action]
  );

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
    <main className="anatomy-demo">
      <header className="anatomy-head">
        <div>
          <p className="anatomy-eyebrow">试验性 · 体感动作验证</p>
          <h1>3D 解剖模型 + 肌肉动作识别</h1>
          <p className="anatomy-sub">选肌肉 → 做动作 → 摄像头实时判定 → 红色高亮反馈；不落库、不写国标成绩。</p>
        </div>
        <span className="anatomy-badge">BodyParts3D 4.0 · CC BY 4.0</span>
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
            {live?.hit && <div className="anatomy-hit">✓ 动作达标</div>}
          </section>

          <section className="anatomy-camera">
            <div className="anatomy-camera-head">
              <div>
                <h2>摄像头判定</h2>
                <p>{action ? action.cue : "先在右侧选一块目标肌肉"}</p>
              </div>
              <div className="anatomy-camera-actions">
                <button
                  type="button"
                  onClick={() => { setCameraOn(true); setRunning(true); setCameraError(null); }}
                  disabled={!action || cameraOn}
                >
                  {cameraOn ? "已开启" : "开始跟练"}
                </button>
                <button
                  type="button"
                  onClick={() => { setRunning(false); setCameraOn(false); setLive(null); }}
                  disabled={!cameraOn}
                >
                  结束
                </button>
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
                  mirror
                  hud={false}
                />
              </div>
              <div className="anatomy-camera-score">
                <div className="anatomy-score-num">{live ? live.score : "—"}<small>/100</small></div>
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
                {stats && (
                  <p className="anatomy-stats">
                    {stats.delegate} · {stats.fps} fps · {stats.visiblePoints}/33 点
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>

        <aside className="anatomy-panel">
          <section>
            <h2>目标肌肉</h2>
            <div className="anatomy-targets">
              {TARGETS.map((t) => (
                <button key={t.keyword} type="button" onClick={() => pickTarget(t.keyword)}>
                  {t.label}
                </button>
              ))}
            </div>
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
            <p className="anatomy-selected">{action ? action.label : "尚未选择支持判定的肌肉"}</p>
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

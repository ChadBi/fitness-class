"use client";
/**
 * 解剖模型资产试用页（试验性）。
 * 只验证「真实 3D 解剖模型 + 目标肌高亮」的视觉可行性，不接摄像头、不评分、不落库。
 * 数据来源：BodyParts3D 4.0（CC BY 4.0）；渲染核心改编自 ashemag/human-atlas（MIT）。
 */
import { useEffect, useMemo, useState } from "react";
import AnatomyScene from "@/components/anatomy/anatomy-scene";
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

  const pick = (elements: string[]) => {
    if (!elements.length) return;
    setState((s) => ({ ...s, selected: elements, isolate: false }));
  };

  const pickTarget = (keyword: string) => {
    if (!atlas) return;
    const names = atlas.concepts
      .filter((c) => c.name.toLowerCase().includes(keyword))
      .sort((a, b) => a.name.length - b.name.length)
      .slice(0, 4);
    pick(names.flatMap((c) => c.elements));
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
    <main className="anatomy-demo">
      <header className="anatomy-head">
        <div>
          <p className="anatomy-eyebrow">试验性 · 资产验证</p>
          <h1>3D 解剖模型试用</h1>
          <p className="anatomy-sub">真实解剖网格 + 目标肌肉红色高亮；本页不接摄像头、不评分、不写入任何成绩。</p>
        </div>
        <span className="anatomy-badge">BodyParts3D 4.0 · CC BY 4.0</span>
      </header>

      {error && <div className="anatomy-error">{error}</div>}

      <div className="anatomy-grid">
        <section className="anatomy-stage">
          {atlas && !error ? (
            <AnatomyScene
              atlas={atlas}
              state={state}
              onSelect={(id) => pick([id])}
              onProgress={setProgress}
              onError={setError}
            />
          ) : (
            <div className="anatomy-loading">正在准备模型… {progress}%</div>
          )}
          {progress > 0 && progress < 100 && !error && (
            <div className="anatomy-progress"><i style={{ width: `${progress}%` }} /></div>
          )}
        </section>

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
                    <button type="button" onClick={() => pick(c.elements)}>
                      {c.name} <span>{c.elements.length} 块</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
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

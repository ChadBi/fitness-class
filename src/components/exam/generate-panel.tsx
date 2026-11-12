"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  MAX_QUESTIONS_PER_GENERATION,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  type Difficulty,
  type QuestionType,
} from "@/lib/exam/types";

interface GeneratedQuestion {
  type: string;
  stem: string;
  options: string[];
  answer: string;
  analysis: string;
  difficulty: string;
  chapter: string | null;
}

const DEFAULT_COUNTS: Record<QuestionType, number> = {
  SINGLE_CHOICE: 5,
  MULTI_CHOICE: 3,
  TRUE_FALSE: 2,
  FILL_BLANK: 0,
};

export function GeneratePanel({
  bankId,
  materials,
  defaultMaterialId,
}: {
  bankId: string;
  materials: Array<{ id: string; fileName: string; charCount: number }>;
  defaultMaterialId?: string | null;
}) {
  const router = useRouter();
  const [materialId, setMaterialId] = useState(defaultMaterialId ?? materials[0]?.id ?? "");
  const [counts, setCounts] = useState<Record<QuestionType, number>>(DEFAULT_COUNTS);
  const [difficulty, setDifficulty] = useState<Difficulty>("MEDIUM");
  const [topic, setTopic] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const total = QUESTION_TYPES.reduce((s, t) => s + (counts[t] || 0), 0);

  async function generate() {
    if (!materialId) {
      setError("请先选择一份已解析的资料");
      return;
    }
    if (total < 1 || total > MAX_QUESTIONS_PER_GENERATION) {
      setError(`题目总数需在 1–${MAX_QUESTIONS_PER_GENERATION} 之间`);
      return;
    }
    setBusy(true);
    setError("");
    setResult("");
    const collected: GeneratedQuestion[] = [];
    let skipped = 0;

    try {
      // 服务端每次只生成一批，这里串行推进，天然有进度且不会撞 90s 超时
      let batchTotal = 1;
      for (let batchIndex = 0; batchIndex < batchTotal; batchIndex++) {
        setProgress(`正在生成第 ${batchIndex + 1} 批…`);
        const res = await fetch(`/api/exam/banks/${bankId}/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            materialId,
            batchIndex,
            typeCounts: counts,
            difficulty,
            ...(topic.trim() ? { topic: topic.trim() } : {}),
            ...(customPrompt.trim() ? { customPrompt: customPrompt.trim() } : {}),
          }),
        });
        const j = await res.json();
        if (!res.ok || !j.ok) throw new Error(j.error ?? `第 ${batchIndex + 1} 批生成失败`);
        batchTotal = Number(j.batchTotal) || 1;
        collected.push(...(Array.isArray(j.questions) ? (j.questions as GeneratedQuestion[]) : []));
        skipped += Number(j.skipped) || 0;
        setProgress(`第 ${batchIndex + 1}/${batchTotal} 批完成，累计可用题目 ${collected.length} 道`);
      }

      if (collected.length === 0) throw new Error("模型没有返回可用题目，请调整参数后重试");

      setProgress("正在校验并写入草稿题库…");
      const saveRes = await fetch(`/api/exam/banks/${bankId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: collected, materialId }),
      });
      const saved = await saveRes.json();
      if (!saveRes.ok || !saved.ok) throw new Error(saved.error ?? "保存失败");

      setResult(
        `新增 ${saved.created} 道草稿题；去重 ${saved.duplicates} 道、脏数据/简答题 ${Number(saved.skipped) + skipped} 道。请逐题审核后才能组卷。`
      );
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h2 className="display text-[14.5px] text-ink">AI 出题</h2>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-sub">
          只生成单选、多选、判断、填空四类客观题。大资料会自动分批生成；结果先存为草稿，教师审核后才能进试卷。
        </p>
      </div>
      <div className="space-y-4 px-5 py-4">
        <div>
          <label className="label" htmlFor="gen-material">
            出题资料
          </label>
          <select
            id="gen-material"
            className="input"
            value={materialId}
            onChange={(e) => setMaterialId(e.target.value)}
            disabled={busy}
          >
            {materials.length === 0 && <option value="">暂无已解析的资料</option>}
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fileName}（{m.charCount.toLocaleString()} 字）
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="label">题型数量（合计 {total} 道，上限 {MAX_QUESTIONS_PER_GENERATION}）</span>
          <div className="mt-1.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {QUESTION_TYPES.map((t) => (
              <div key={t}>
                <label className="text-[11px] text-sub" htmlFor={`count-${t}`}>
                  {QUESTION_TYPE_LABEL[t]}
                </label>
                <input
                  id={`count-${t}`}
                  type="number"
                  min={0}
                  max={MAX_QUESTIONS_PER_GENERATION}
                  className="input mt-1"
                  value={counts[t]}
                  onChange={(e) =>
                    setCounts({ ...counts, [t]: Math.max(0, Math.min(MAX_QUESTIONS_PER_GENERATION, Number(e.target.value) || 0)) })
                  }
                  disabled={busy}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="gen-difficulty">
              难度
            </label>
            <select
              id="gen-difficulty"
              className="input"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              disabled={busy}
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY_LABEL[d]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="gen-topic">
              主题 / 章节范围（可选）
            </label>
            <input
              id="gen-topic"
              className="input"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="如：第一章 心肺耐力"
              disabled={busy}
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="gen-custom">
            附加要求（可选）
          </label>
          <textarea
            id="gen-custom"
            className="input min-h-[68px]"
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            placeholder="如：不要考年份数字，重点考概念辨析"
            disabled={busy}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={generate} disabled={busy || materials.length === 0}>
            {busy ? "生成中…" : "生成题目"}
          </button>
          {progress && <span className="text-[11.5px] text-sub">{progress}</span>}
        </div>
        {result && <p className="text-[11.5px] leading-relaxed text-grade-excellent">{result}</p>}
        {error && <p className="text-[11.5px] leading-relaxed text-grade-fail">{error}</p>}
      </div>
    </div>
  );
}

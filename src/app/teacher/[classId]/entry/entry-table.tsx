"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { STANDARD, GRADE_LABEL } from "@/lib/standard";
import { scoreStudent } from "@/lib/scoring/engine.mjs";
import { gradeBadgeClass, gradeTextClass } from "@/lib/items";
import { saveScores } from "./actions";
import type { CellUpdate } from "@/lib/save-scores";
import type { Gender, Grade } from "@prisma/client";

/* ────────────────────────── 列定义 ────────────────────────── */

interface Col {
  key: string;
  label: string;
  unit: string;
  /** ALL = 男女都要测；M/F = 只有该性别有这一项 */
  gender: "ALL" | Gender;
  w: number;
  /** 时间格式列：支持 3'42" / 3:42 / 222 */
  time?: boolean;
}

const COLS: Col[] = [
  { key: "height", label: "身高", unit: "cm", gender: "ALL", w: 68 },
  { key: "weight", label: "体重", unit: "kg", gender: "ALL", w: 68 },
  { key: "vitalCapacity", label: "肺活量", unit: "ml", gender: "ALL", w: 78 },
  { key: "sprint50", label: "50 米", unit: "s", gender: "ALL", w: 68 },
  { key: "sitAndReach", label: "体前屈", unit: "cm", gender: "ALL", w: 74 },
  { key: "standingLongJump", label: "立定跳远", unit: "cm", gender: "ALL", w: 82 },
  { key: "pullUp", label: "引体向上", unit: "次", gender: "M", w: 78 },
  { key: "sitUp60", label: "仰卧起坐", unit: "次", gender: "F", w: 82 },
  { key: "run1000", label: "1000 米", unit: "", gender: "M", w: 80, time: true },
  { key: "run800", label: "800 米", unit: "", gender: "F", w: 76, time: true },
];

export interface RowStudent {
  id: string;
  studentNo: string;
  name: string;
  gender: Gender;
  grade: Grade;
}

export interface RowState {
  values: Record<string, string>;
  isExempt: boolean;
}

interface Props {
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  batches: Array<{ id: string; name: string }>;
  students: RowStudent[];
  initial: Record<string, RowState>;
}

/* ────────────────────────── 工具 ────────────────────────── */

const num = (v?: string) => {
  if (v == null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** 把 3'42" / 3:42 / 222 统一显示为 3'42" */
function fmtTime(v: string): string {
  const s = v.trim();
  if (!s) return "";
  const m = s.match(/^(\d+)\s*[':：]\s*(\d{1,2})\s*["”]?$/);
  if (m) return `${Number(m[1])}'${String(Number(m[2])).padStart(2, "0")}"`;
  const n = Number(s);
  if (Number.isFinite(n) && n > 0) {
    return `${Math.floor(n / 60)}'${String(Math.round(n % 60)).padStart(2, "0")}"`;
  }
  return s;
}

const cellKey = (sid: string, item: string) => `${sid}:${item}`;

/* ────────────────────────── 组件 ────────────────────────── */

export function EntryTable({
  classId,
  className,
  batchId,
  batchName,
  batches,
  students,
  initial,
}: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, RowState>>(() => {
    const out: Record<string, RowState> = {};
    for (const s of students) out[s.id] = initial[s.id] ?? { values: {}, isExempt: false };
    return out;
  });

  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [exemptDirty, setExemptDirty] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<"idle" | "dirty" | "saving" | "saved" | "error">("idle");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const tableRef = useRef<HTMLDivElement>(null);

  // 保存过程中用户可能继续输入，比对「发送时的值」和「当前值」判断该不该清脏标记
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  /* ── 客户端实时算分（与服务端同一个引擎，保证一致） ── */
  const computed = useMemo(() => {
    const out: Record<
      string,
      { total: number | null; grade: string; standard: number | null; bonus: number | null }
    > = {};
    for (const s of students) {
      const st = rows[s.id];
      if (!st) continue;
      const r = scoreStudent(STANDARD, {
        gender: s.gender,
        grade: GRADE_LABEL[s.grade],
        heightCm: num(st.values.height),
        weightKg: num(st.values.weight),
        items: st.values,
        isExempt: st.isExempt,
      });
      out[s.id] = {
        total: r.totalScore,
        grade: r.grade,
        standard: r.standardScore,
        bonus: r.bonusScore,
      };
    }
    return out;
  }, [rows, students]);

  /* ── 填写进度 ── */
  const progress = useMemo(() => {
    let need = 0;
    let filled = 0;
    for (const s of students) {
      const st = rows[s.id];
      if (!st || st.isExempt) continue;
      for (const c of COLS) {
        if (c.gender !== "ALL" && c.gender !== s.gender) continue;
        need++;
        if (st.values[c.key]?.trim()) filled++;
      }
    }
    return { need, filled };
  }, [rows, students]);

  /* ── 保存 ── */
  const flush = useCallback(async (): Promise<boolean> => {
    if (dirty.size === 0 && exemptDirty.size === 0) return true;

    // 记下这一批「发出去的值」，保存回来后据此判断哪些脏标记可以清
    const sentCells = new Map<string, string>();
    const updates: CellUpdate[] = [];
    for (const k of dirty) {
      const idx = k.indexOf(":");
      const studentId = k.slice(0, idx);
      const itemCode = k.slice(idx + 1);
      const rawValue = rows[studentId]?.values[itemCode] ?? "";
      updates.push({ studentId, itemCode, rawValue });
      sentCells.set(k, rawValue);
    }

    const sentExempt = new Map<string, boolean>();
    const exemptChanges = [...exemptDirty].map((studentId) => {
      const isExempt = !!rows[studentId]?.isExempt;
      sentExempt.set(studentId, isExempt);
      return { studentId, isExempt };
    });

    setStatus("saving");
    setErrMsg(null);
    try {
      const res = await saveScores({ batchId, classId, updates, exemptChanges });
      // 与服务端结果对账：不一致说明引擎或数据出了问题，立刻暴露
      for (const r of res.results) {
        const mine = computed[r.studentId]?.total;
        if (mine != null && r.totalScore != null && Math.abs(mine - r.totalScore) > 0.01) {
          console.warn("算分不一致", r.studentId, { client: mine, server: r.totalScore });
        }
      }

      /**
       * 只清掉「已落库且期间没被继续修改」的标记。
       * 原来是无条件清空，用户在保存过程中继续输入的内容会被误标为已保存而永久丢失。
       */
      setDirty((prev) => {
        const next = new Set(prev);
        for (const [k, sentVal] of sentCells) {
          const i = k.indexOf(":");
          const cur = rowsRef.current[k.slice(0, i)]?.values[k.slice(i + 1)] ?? "";
          if (cur === sentVal) next.delete(k);
        }
        return next;
      });
      setExemptDirty((prev) => {
        const next = new Set(prev);
        for (const [sid, sentVal] of sentExempt) {
          if (!!rowsRef.current[sid]?.isExempt === sentVal) next.delete(sid);
        }
        return next;
      });
      setStatus("saved");
      return true;
    } catch (e) {
      setStatus("error");
      setErrMsg(e instanceof Error ? e.message : "保存失败");
      return false;
    }
  }, [batchId, classId, dirty, exemptDirty, rows, computed]);

  // 停止输入 1.2 秒后自动保存
  useEffect(() => {
    if (dirty.size === 0 && exemptDirty.size === 0) return;
    setStatus("dirty");
    const t = setTimeout(() => {
      startTransition(() => {
        void flush();
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [dirty, exemptDirty, flush]);

  /* ── 离开页面时兜底保存 ── */
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const pending = dirty.size > 0 || exemptDirty.size > 0;

  // 关标签页 / 刷新：浏览器会弹确认，避免 1.2 秒窗口内的输入被静默丢掉
  useEffect(() => {
    if (!pending) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [pending]);

  // 切换页面导致卸载时，尽力把还没到防抖时间的修改发出去
  useEffect(() => {
    return () => {
      void flushRef.current();
    };
  }, []);

  /* ── 键盘导航：列优先（Enter 下移，到底换下一列顶部） ── */
  const order = useMemo(() => {
    const list: Array<{ row: number; col: number }> = [];
    for (let c = 0; c < COLS.length; c++) {
      const col = COLS[c];
      for (let r = 0; r < students.length; r++) {
        const s = students[r];
        if (rows[s.id]?.isExempt) continue;
        if (col.gender !== "ALL" && col.gender !== s.gender) continue;
        list.push({ row: r, col: c });
      }
    }
    return list;
  }, [students, rows]);

  const focusAt = useCallback((row: number, col: number) => {
    const el = tableRef.current?.querySelector<HTMLInputElement>(
      `input[data-r="${row}"][data-c="${col}"]`
    );
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const idx = order.findIndex((o) => o.row === row && o.col === col);
      if (idx < 0) return;
      const nextIdx = e.shiftKey ? idx - 1 : idx + 1;
      const target = order[nextIdx];
      if (target) focusAt(target.row, target.col);
      else if (!e.shiftKey) void flush();
    },
    [order, focusAt, flush]
  );

  /* ── 编辑 ── */
  const setValue = (sid: string, item: string, raw: string) => {
    setRows((prev) => ({
      ...prev,
      [sid]: { ...prev[sid], values: { ...prev[sid].values, [item]: raw } },
    }));
    setDirty((prev) => new Set(prev).add(cellKey(sid, item)));
  };

  const toggleExempt = (sid: string, next: boolean) => {
    setRows((prev) => ({ ...prev, [sid]: { ...prev[sid], isExempt: next } }));
    setExemptDirty((prev) => new Set(prev).add(sid));
  };

  const switchBatch = async (id: string) => {
    if (id === batchId) return;
    // 先把当前批次未保存的修改落库；失败就不切，避免数据丢了还不知道
    const ok = await flush();
    if (!ok) return;
    router.push(`/teacher/${classId}/entry?batch=${id}`);
  };

  const statusText =
    status === "saving"
      ? "保存中…"
      : status === "saved"
      ? "已保存"
      : status === "error"
      ? errMsg ?? "保存失败"
      : status === "dirty"
      ? "有未保存修改"
      : "已同步";

  return (
    <div>
      {/* 工具条 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={batchId}
            onChange={(e) => void switchBatch(e.target.value)}
            className="rounded-btn border border-line bg-card px-2.5 py-1.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-line-strong focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15"
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <span className="rounded-btn border border-line bg-card px-2.5 py-1.5 text-[12px] text-sub">
            已填 <b className="num text-[14px] font-normal text-ink">{progress.filled}</b>
            <span className="text-sub"> / {progress.need}</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`text-[11.5px] ${
              status === "error" ? "text-grade-fail" : status === "saved" ? "text-grade-excellent" : "text-sub"
            }`}
          >
            {statusText}
          </span>
          <button
            type="button"
            onClick={() => void flush()}
            disabled={dirty.size === 0 && exemptDirty.size === 0}
            className="btn-ghost py-1.5 text-[12px]"
          >
            立即保存
          </button>
        </div>
      </div>

      {/* 表格 */}
      <div
        ref={tableRef}
        className="card overflow-x-auto"
        style={{ maxHeight: "calc(100vh - 210px)" }}
      >
        <table className="w-full border-separate border-spacing-0">
          <thead className="sticky top-0 z-20">
            <tr>
              <th
                className="sticky left-0 z-30 border-b border-line bg-well px-3 py-2.5 text-left text-[11px] font-bold text-ink"
                style={{ minWidth: 88 }}
              >
                学号
              </th>
              <th
                className="sticky left-[88px] z-30 border-b border-line bg-well px-2 py-2.5 text-left text-[11px] font-bold text-ink"
                style={{ minWidth: 66 }}
              >
                姓名
              </th>
              {COLS.map((c) => (
                <th
                  key={c.key}
                  className="border-b border-l border-line bg-well px-1 py-2 text-center text-[10.5px] font-bold text-ink"
                  style={{ minWidth: c.w }}
                >
                  <div className="leading-tight">{c.label}</div>
                  <div className="text-[9.5px] font-normal text-sub">
                    {c.unit || (c.gender === "ALL" ? "" : c.gender === "M" ? "男" : "女")}
                  </div>
                </th>
              ))}
              <th className="border-b border-l border-line bg-well px-2 py-2.5 text-center text-[10.5px] font-bold text-ink" style={{ minWidth: 56 }}>
                总分
              </th>
              <th className="border-b border-line bg-well px-2 py-2.5 text-center text-[10.5px] font-bold text-ink" style={{ minWidth: 68 }}>
                等级
              </th>
              <th className="border-b border-line bg-well px-2 py-2.5 text-center text-[10.5px] font-bold text-ink" style={{ minWidth: 52 }}>
                免测
              </th>
            </tr>
          </thead>

          <tbody>
            {students.map((s, ri) => {
              const st = rows[s.id];
              const c = computed[s.id];
              const exempt = st?.isExempt;
              return (
                <tr key={s.id} className={`group ${exempt ? "bg-well/70" : "hover:bg-brand/[0.045]"}`}>
                  <td
                    className={`sticky left-0 z-10 border-t border-line px-3 py-1 text-[11.5px] tabular ${
                      exempt ? "bg-well text-sub/70" : "bg-card text-sub group-hover:bg-elev"
                    }`}
                  >
                    {s.studentNo}
                  </td>
                  <td
                    className={`sticky left-[88px] z-10 border-t border-line px-2 py-1 text-[12.5px] font-medium ${
                      exempt ? "bg-well text-sub/70" : "bg-card text-ink group-hover:bg-elev"
                    }`}
                  >
                    {s.name}
                    <span className="ml-1 text-[9.5px] text-sub">
                      {s.gender === "M" ? "男" : "女"}
                    </span>
                  </td>

                  {COLS.map((col, ci) => {
                    const enabled = col.gender === "ALL" || col.gender === s.gender;
                    if (!enabled) {
                      return (
                        <td
                          key={col.key}
                          className="border-l border-t border-line bg-well/50 px-1 py-1 text-center text-[11px] text-line-strong"
                        >
                          —
                        </td>
                      );
                    }
                    const v = st?.values[col.key] ?? "";
                    const key = cellKey(s.id, col.key);
                    // 时间列：聚焦时显示原始输入（否则每敲一个字符就被格式化，根本没法逐位输入），
                    // 失焦后再统一成 3'42" 的形式
                    const display = col.time && focusKey !== key ? fmtTime(v) : v;
                    return (
                      <td key={col.key} className="border-l border-t border-line px-1 py-0.5">
                        <input
                          data-r={ri}
                          data-c={ci}
                          value={display}
                          disabled={exempt}
                          onChange={(e) => setValue(s.id, col.key, e.target.value)}
                          onFocus={() => setFocusKey(key)}
                          onBlur={() => {
                            setFocusKey(null);
                            if (col.time && v) {
                              const f = fmtTime(v);
                              if (f !== v) setValue(s.id, col.key, f);
                            }
                          }}
                          onKeyDown={(e) => onKeyDown(e, ri, ci)}
                          inputMode={col.time ? "text" : "decimal"}
                          placeholder={col.time ? "3'42\"" : ""}
                          className="tabular w-full rounded-btn border border-transparent bg-transparent px-1.5 py-1
                                     text-center text-[12.5px] text-ink placeholder:text-sub/50 transition-colors
                                     hover:border-line focus:border-brand focus:bg-card focus:outline-none
                                     focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-transparent"
                        />
                      </td>
                    );
                  })}

                  <td className="border-l border-t border-line px-2 py-1 text-center">
                    <span
                      className={`num text-[14.5px] ${gradeTextClass(c?.grade)}`}
                    >
                      {exempt ? "—" : c?.total != null ? c.total.toFixed(1) : "—"}
                    </span>
                  </td>
                  <td className="border-t border-line px-1 py-1 text-center">
                    {exempt ? (
                      <span className="tag border-line bg-well text-sub">免测</span>
                    ) : c?.grade ? (
                      <span className={`tag ${gradeBadgeClass(c.grade)}`}>{c.grade}</span>
                    ) : (
                      <span className="text-[11px] text-sub">—</span>
                    )}
                  </td>
                  <td className="border-t border-line px-2 py-1 text-center">
                    <input
                      type="checkbox"
                      checked={!!exempt}
                      onChange={(e) => toggleExempt(s.id, e.target.checked)}
                      className="h-3.5 w-3.5 cursor-pointer accent-brand"
                      title="勾选后该生不计入均分"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-sub">
        <kbd className="rounded-[5px] border border-line-strong bg-well px-1 py-px font-sans text-[10.5px] font-semibold text-ink">Enter</kbd> 跳到下一行同一列，到列末自动换到下一列顶部（按项目纵向录最快）；
        <kbd className="rounded-[5px] border border-line-strong bg-well px-1 py-px font-sans text-[10.5px] font-semibold text-ink">Shift+Enter</kbd> 返回上一格。分数实时计算，停止输入 1.2 秒后自动保存。
        勾选「免测」的学生不计入班级均分。
      </p>
    </div>
  );
}

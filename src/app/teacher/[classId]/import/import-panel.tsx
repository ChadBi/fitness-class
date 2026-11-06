"use client";

import { useActionState, useEffect, useState } from "react";
import { importStudents, importScores } from "./actions";
import type { ImportReport } from "@/lib/excel/import";

interface Batch {
  id: string;
  name: string;
}

export function ImportPanel({
  classId,
  className,
  batches,
  studentCount,
}: {
  classId: string;
  className: string;
  batches: Batch[];
  studentCount: number;
}) {
  const [tab, setTab] = useState<"students" | "scores">(
    studentCount === 0 ? "students" : "scores"
  );
  const [batchId, setBatchId] = useState(batches[0]?.id ?? "");

  // 批次列表可能在别处（名单与批次页）被增删，选中项失效时回落到第一个
  useEffect(() => {
    if (!batches.some((b) => b.id === batchId)) {
      setBatchId(batches[0]?.id ?? "");
    }
  }, [batches, batchId]);

  const [sState, sAction, sPending] = useActionState(importStudents, null);
  const [cState, cAction, cPending] = useActionState(importScores, null);

  const report = tab === "students" ? sState : cState;

  return (
    <div className="max-w-3xl space-y-4">
      {/* 页签 */}
      <div className="inline-flex gap-1 rounded-btn border border-line bg-well p-1">
        <button
          type="button"
          onClick={() => setTab("students")}
          aria-pressed={tab === "students"}
          className={`rounded-[7px] px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
            tab === "students"
              ? "bg-card text-ink shadow-card ring-1 ring-brand-line"
              : "text-sub hover:text-ink"
          }`}
        >
          学生名单
        </button>
        <button
          type="button"
          onClick={() => setTab("scores")}
          aria-pressed={tab === "scores"}
          className={`rounded-[7px] px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
            tab === "scores"
              ? "bg-card text-ink shadow-card ring-1 ring-brand-line"
              : "text-sub hover:text-ink"
          }`}
        >
          成绩数据
        </button>
      </div>

      {/* 学生名单 */}
      {tab === "students" && (
        <div className="card overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="display text-[15px]">导入学生名单</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
              当前 {className} 共 {studentCount} 人。导入后系统自动创建登录账号，
              账号为学号，初始密码为学号后六位。
            </p>
          </div>

          <div className="space-y-4 px-5 py-4">
            <Step n={1} title="下载模板">
              <a
                href={`/api/teacher/${classId}/template?type=students`}
                className="btn-ghost py-1.5 text-[12px]"
              >
                下载学生名单模板.xlsx
              </a>
              <p className="mt-2 text-[11.5px] leading-relaxed text-sub">
                模板有四列：学号、姓名、性别、年级。示例两行删掉，填自己的数据即可。
              </p>
            </Step>

            <Step n={2} title="填好后上传">
              <form action={sAction} className="space-y-2.5">
                <input type="hidden" name="classId" value={classId} />
                <input
                  type="file"
                  name="file"
                  accept=".xlsx"
                  required
                  className="block w-full cursor-pointer rounded-btn border border-line bg-card px-3 py-2 text-[12.5px] text-body file:mr-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-[12px] file:font-semibold file:text-brand-dark"
                />
                <button type="submit" disabled={sPending} className="btn-primary py-1.5 text-[12px]">
                  {sPending ? "导入中…" : "开始导入"}
                </button>
              </form>
            </Step>
          </div>
        </div>
      )}

      {/* 成绩 */}
      {tab === "scores" && (
        <div className="card overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="display text-[15px]">导入成绩数据</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
              导入到选定批次。已存在的成绩会被覆盖，留空的单元格不会写入。
            </p>
          </div>

          <div className="space-y-4 px-5 py-4">
            {batches.length === 0 ? (
              <p className="notice-warn">
                还没有测试批次，请先到「成绩录入」页创建一个批次。
              </p>
            ) : (
              <>
                <div>
                  <label className="label" htmlFor="batchSel">
                    导入到批次
                  </label>
                  <select
                    id="batchSel"
                    value={batchId}
                    onChange={(e) => setBatchId(e.target.value)}
                    className="input max-w-xs"
                  >
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <Step n={1} title="下载模板">
                  <a
                    href={`/api/teacher/${classId}/template?type=scores&batch=${batchId}`}
                    className="btn-ghost py-1.5 text-[12px]"
                  >
                    下载成绩导入模板.xlsx
                  </a>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-sub">
                    模板已用本班真实学生做示例行：男生填引体向上和 1000 米，
                    女生填仰卧起坐和 800 米，另一列留空。时间写 <code>3&apos;42&quot;</code> 或{" "}
                    <code>222</code> 都可以。
                  </p>
                </Step>

                <Step n={2} title="填好后上传">
                  <form action={cAction} className="space-y-2.5">
                    <input type="hidden" name="classId" value={classId} />
                    <input type="hidden" name="batchId" value={batchId} />
                    <input
                      type="file"
                      name="file"
                      accept=".xlsx"
                      required
                      className="block w-full cursor-pointer rounded-btn border border-line bg-card px-3 py-2 text-[12.5px] text-body file:mr-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-[12px] file:font-semibold file:text-brand-dark"
                    />
                    <button type="submit" disabled={cPending} className="btn-primary py-1.5 text-[12px]">
                      {cPending ? "导入中…" : "开始导入"}
                    </button>
                  </form>
                </Step>
              </>
            )}
          </div>
        </div>
      )}

      {report && <ReportView report={report} />}
    </div>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-btn border border-line bg-well/70 px-3.5 py-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="num flex h-5 w-5 items-center justify-center rounded-full border border-brand-line bg-brand-soft text-[12px] text-brand">
          {n}
        </span>
        <span className="text-[12.5px] font-bold text-ink">{title}</span>
      </div>
      {children}
    </div>
  );
}

function ReportView({ report }: { report: ImportReport }) {
  if (report.fatal) {
    return (
      <div role="alert" className="notice-err rounded-card px-4 py-3">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" className="mt-[2px] shrink-0" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5v5.5M12 16.5v.01" />
        </svg>
        <div>
          <p className="text-[12.5px] font-bold text-grade-fail">导入失败</p>
          <p className="mt-1 text-[12px] font-normal text-body">{report.fatal}</p>
        </div>
      </div>
    );
  }

  const success = report.imported > 0;
  return (
    <div className="card overflow-hidden">
      <div
        className={`border-b px-5 py-3.5 ${
          success ? "border-grade-line-excellent bg-grade-soft-excellent" : "border-grade-line-pass bg-grade-soft-pass"
        }`}
      >
        <p className={`text-[13px] font-bold ${success ? "text-grade-excellent" : "text-grade-pass"}`}>
          {success ? "导入完成" : "没有导入任何数据"}
        </p>
        <p className="mt-1 text-[11.5px] text-body">
          共 {report.total} 行 · 成功 <b className="num text-[13px] font-normal text-ink">{report.imported}</b> 行 · 跳过{" "}
          <b className="num text-[13px] font-normal text-ink">{report.skipped}</b> 行
          {report.errors.length > 0 && ` · 有问题 ${report.errors.length} 行`}
        </p>
      </div>

      {report.warnings.length > 0 && (
        <div className="border-b border-line px-5 py-3">
          <p className="mb-1.5 text-[11.5px] font-bold text-ink">提示</p>
          <ul className="space-y-1">
            {report.warnings.map((w, i) => (
              <li key={i} className="text-[11.5px] leading-relaxed text-sub">
                · {w}
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.errors.length > 0 && (
        <div className="px-5 py-3">
          <p className="mb-1.5 text-[11.5px] font-bold text-grade-fail">未导入的行</p>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full">
              <tbody>
                {report.errors.slice(0, 100).map((e, i) => (
                  <tr key={i} className="border-t border-line first:border-t-0 even:bg-well/40">
                    <td className="w-16 py-1.5 text-[11px] tabular text-sub">第 {e.row} 行</td>
                    <td className="py-1.5 text-[11.5px] text-body">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.errors.length > 100 && (
            <p className="mt-1 text-[11px] text-sub">仅显示前 100 条，共 {report.errors.length} 条</p>
          )}
        </div>
      )}
    </div>
  );
}

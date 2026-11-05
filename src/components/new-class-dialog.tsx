"use client";

import { useEffect, useRef } from "react";

/**
 * 新建班级弹窗
 *
 * 用原生 <dialog>：自带焦点锁定、Esc 关闭、背景遮罩，不用自己写 z-index 和焦点管理。
 * 表单直接提交给服务端 action，成功后 action 内部 redirect，整页重新渲染，弹窗随之消失。
 */
export function NewClassDialog({
  action,
  error,
}: {
  action: (formData: FormData) => void | Promise<void>;
  /** 上次提交的错误（来自 ?e=xxx），有值时自动重新打开弹窗并显示 */
  error?: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  // 提交失败跳回来时，把弹窗重新打开，否则用户只看到页面顶部一条提示、输入内容也没了
  useEffect(() => {
    if (error) ref.current?.showModal();
  }, [error]);

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className="btn-primary py-1.5 text-[12px]"
      >
        新建班级
      </button>

      <dialog
        ref={ref}
        className="m-auto w-[420px] max-w-[92vw] rounded-card border border-line bg-card p-0 text-body
                   shadow-pop backdrop:bg-black/55 backdrop:backdrop-blur-[2px]
                   open:animate-none"
        onClick={(e) => {
          // 点遮罩关闭：dialog 自身的点击区域等于整个遮罩
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <form action={action} className="p-5">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-[14px] font-bold text-ink">新建班级</h2>
              <p className="mt-0.5 text-[11.5px] text-sub">创建后可在「名单与批次」里添加学生</p>
            </div>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              aria-label="关闭"
              className="-mr-1 -mt-1 flex h-7 w-7 items-center justify-center rounded-btn text-sub hover:bg-well hover:text-ink"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-btn border border-grade-line-fail bg-grade-soft-fail px-3 py-2 text-[12px] font-semibold text-grade-fail">
              {error}
            </div>
          )}

          <div className="mb-3">
            <label className="label" htmlFor="nc-name">班级名称</label>
            <input
              id="nc-name"
              name="name"
              className="input"
              maxLength={40}
              placeholder="如：计算机 2302 班"
              required
              autoFocus
            />
          </div>

          <div className="mb-5">
            <label className="label" htmlFor="nc-year">学年</label>
            <input
              id="nc-year"
              name="schoolYear"
              className="input"
              placeholder="2026-2027"
              pattern="\d{4}-\d{4}"
              title="格式如 2026-2027"
              required
            />
            <p className="mt-1 text-[10.5px] text-sub">格式：起始年-结束年，例如 2026-2027</p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="btn-ghost px-4 py-2 text-[12.5px]"
            >
              取消
            </button>
            <button type="submit" className="btn-primary px-4 py-2 text-[12.5px]">
              创建
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

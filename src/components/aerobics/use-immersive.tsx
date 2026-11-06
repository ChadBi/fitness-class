"use client";

/**
 * 铺满视口的舞台模式。
 *
 * 「全屏」有两种，这里都提供：
 *  1. **immersive**（默认开）：CSS 固定定位铺满视口，盖住 AppShell 的导航。
 *     不需要用户手势，进页面就是全屏——这是「直接全屏」要的效果。
 *  2. **native**：浏览器 Fullscreen API，连地址栏一起藏掉。
 *     必须由点击触发，所以只能挂在按钮上。
 *
 * 两者互不依赖：原生全屏被浏览器拒绝（iframe、权限策略）时，
 * immersive 依然在，画面不会突然缩回小卡片。
 *
 * **对外只暴露一个 `toggleFullscreen`**。曾经这里有两个按钮（「全屏」管原生、
 * 「退出全屏」管沉浸），用户根本分不清区别，还会出现「退出了原生、画面还是铺满」
 * 这种自相矛盾的状态。现在一个按钮同时进、同时退，文案跟着 `fullscreen` 走。
 */

import { useCallback, useEffect, useRef, useState } from "react";

export interface ImmersiveApi {
  immersive: boolean;
  setImmersive: (v: boolean) => void;
  /** 挂到最外层容器上，原生全屏时用它当目标元素 */
  ref: React.RefObject<HTMLDivElement | null>;
  /** 当前是否处于浏览器原生全屏 */
  native: boolean;
  /** 沉浸或原生，任一为真即视为「全屏中」，按钮文案只看它 */
  fullscreen: boolean;
  /** 一个按钮管两种全屏：进则都进，退则都退 */
  toggleFullscreen: () => void;
}

export function useImmersive(initial = true): ImmersiveApi {
  const [immersive, setImmersive] = useState(initial);
  const [native, setNative] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onFs = () => setNative(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    onFs();
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // 没有原生全屏时，ESC 用来退出铺满模式（有原生全屏时浏览器自己处理）
  useEffect(() => {
    if (!immersive || native) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setImmersive(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersive, native]);

  const toggleFullscreen = useCallback(() => {
    const el = ref.current;
    const out = immersive || !!document.fullscreenElement;

    if (out) {
      setImmersive(false);
      if (document.fullscreenElement) {
        // 退出原生全屏被拒（极少见）不该阻断沉浸状态的回退
        void document.exitFullscreen().catch(() => {});
      }
      return;
    }

    setImmersive(true);
    if (el && !document.fullscreenElement) {
      void el.requestFullscreen?.().catch(() => {
        // 浏览器拒绝：沉浸模式已经生效，不打扰用户
      });
    }
  }, [immersive]);

  return {
    immersive,
    setImmersive,
    ref,
    native,
    fullscreen: immersive || native,
    toggleFullscreen,
  };
}

/** 舞台上的深色悬浮按钮样式，避免和浅色主题的 btn-* 打架 */
export const stageBtn =
  "inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-white/10 px-4 py-2 text-[13px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] backdrop-blur-md transition duration-200 hover:border-white/25 hover:bg-white/20 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45";

export const stageBtnPrimary =
  "inline-flex select-none items-center justify-center gap-1.5 rounded-full bg-gradient-to-b from-brand to-brand-dark px-5 py-2.5 text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_8px_24px_-6px_rgb(var(--c-glow)/0.7)] transition duration-200 hover:brightness-110 hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_10px_32px_-6px_rgb(var(--c-glow)/0.85)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none";

export const stageBtnGhost =
  "inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/20 bg-black/30 px-3.5 py-1.5 text-[12px] font-medium text-white/85 backdrop-blur-md transition duration-200 hover:border-white/35 hover:bg-white/12 hover:text-white active:scale-[0.97]";

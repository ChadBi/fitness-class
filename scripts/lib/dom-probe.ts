/**
 * 页面探测代码（共享）。
 *
 * 为什么是一段**字符串**而不是函数：
 * tsx 用 esbuild 转译并开启 keepNames，每个函数体开头都会插入 `__name(...)`。
 * 函数被 `page.evaluate` 序列化进页面执行时，这句会抛
 * `ReferenceError: __name is not defined`。字符串没有这个问题。
 */

export interface CanvasProbe {
  i: number;
  w: number;
  h: number;
  /** 视口坐标下的显示尺寸 */
  x: number;
  y: number;
  cssW: number;
  cssH: number;
  /** 非透明像素抽样数：0 表示画布上什么都没画 */
  ink: number;
  /** 偏蓝像素抽样数：骨架/蒙皮的特征色，用来区分「画了骨架」和「只填了背景」 */
  blue: number;
  /** 抽样像素的廉价校验和：两次探测签名相同 = 画布内容没变（动画停了） */
  sig: number;
  /** 是否铺满视口（≥85% 宽高）——画中画互换时用它判断谁是主画面 */
  main: boolean;
}

export interface ProbeResult {
  canvases: CanvasProbe[];
  videos: Array<{ cssW: number; cssH: number; readyState: number; paused: boolean }>;
  overlaps: Array<{ a: string; b: string; dx: number; dy: number }>;
  viewport: { w: number; h: number };
  stageText: string;
}

export const DOM_PROBE_JS = `(() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const label = (el) => {
    const t = (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 14);
    return t || String(el.className).slice(0, 20);
  };

  /** 元素中心点上真正被命中的是不是它自己（或它的后代）——过滤掉被盖住的元素 */
  const onTop = (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };

  const canvases = Array.from(document.querySelectorAll("canvas")).map((c, i) => {
    const r = c.getBoundingClientRect();
    let ink = 0;
    let blue = 0;
    let sig = 0;
    try {
      const ctx = c.getContext("2d");
      if (ctx && c.width > 0 && c.height > 0) {
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        // 每 11 个像素抽一个，够判断「有没有画出东西」
        for (let p = 0; p < d.length; p += 4 * 11) {
          const a = d[p + 3];
          if (a > 12) ink += 1;
          // 蒙皮 rgba(91,141,239)、火柴人 #4C8DFF、关节点 #3DD6C4 都偏蓝/青
          if (a > 40 && d[p + 2] > d[p] + 25 && d[p + 2] > 80) blue += 1;
          sig = (sig + d[p] * 3 + d[p + 1] * 5 + d[p + 2] * 7 + a) % 1000003;
        }
      }
    } catch (e) {
      ink = -1;
    }
    return {
      i: i,
      w: c.width,
      h: c.height,
      x: Math.round(r.left),
      y: Math.round(r.top),
      cssW: Math.round(r.width),
      cssH: Math.round(r.height),
      ink: ink,
      blue: blue,
      sig: sig,
      main: r.width >= vw * 0.85 && r.height >= vh * 0.85,
    };
  });

  const videos = Array.from(document.querySelectorAll("video")).map((v) => {
    const r = v.getBoundingClientRect();
    return {
      cssW: Math.round(r.width),
      cssH: Math.round(r.height),
      readyState: v.readyState,
      paused: v.paused,
    };
  });

  // 顶部悬浮控件互相压住 = 视觉上叠字
  const tops = Array.from(document.querySelectorAll("button, a")).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.top < 90 && r.width > 0 && r.height > 0 && onTop(el);
  });
  const overlaps = [];
  for (let i = 0; i < tops.length; i += 1) {
    for (let j = i + 1; j < tops.length; j += 1) {
      const ra = tops[i].getBoundingClientRect();
      const rb = tops[j].getBoundingClientRect();
      const dx = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const dy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (dx > 2 && dy > 2) {
        overlaps.push({ a: label(tops[i]), b: label(tops[j]), dx: Math.round(dx), dy: Math.round(dy) });
      }
    }
  }

  return {
    canvases: canvases,
    videos: videos,
    overlaps: overlaps,
    viewport: { w: vw, h: vh },
    stageText: (document.body.innerText || "").replace(/\\n{2,}/g, "\\n").slice(0, 400),
  };
})()`;

/** 打印一份人眼可读的画布/控件状态 */
export function reportProbe(tag: string, p: ProbeResult): void {
  console.log(`\n── ${tag} ──  视口 ${p.viewport.w}×${p.viewport.h}`);
  if (!p.canvases.length) console.log("  画布：无");
  for (const c of p.canvases) {
    const samples = Math.round((c.w * c.h) / 11);
    const ink = c.ink < 0 || samples <= 0 ? -1 : (c.ink / samples) * 100;
    const blue = c.ink < 0 || samples <= 0 ? -1 : (c.blue / samples) * 100;
    console.log(
      `  画布#${c.i} ${c.w}×${c.h} @${c.x},${c.y} CSS ${c.cssW}×${c.cssH}` +
        `  ${c.main ? "[主画面]" : "[小窗]"}` +
        `  墨迹 ${ink < 0 ? "读取失败" : `${ink.toFixed(1)}%`}` +
        `  骨架色 ${blue < 0 ? "—" : `${blue.toFixed(1)}%`}` +
        `  sig ${c.sig}`
    );
  }
  for (const v of p.videos) {
    console.log(`  video CSS ${v.cssW}×${v.cssH}  readyState=${v.readyState} paused=${v.paused}`);
  }
  if (p.overlaps.length) {
    for (const o of p.overlaps) console.log(`  ⚠ 重叠：「${o.a}」×「${o.b}」 ${o.dx}×${o.dy}px`);
  } else {
    console.log("  顶部控件无重叠");
  }
}

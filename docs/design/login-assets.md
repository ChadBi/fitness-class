# 数字田径场登录页素材

设计依据：用户选择的第二张视觉稿，见 `login-reference.png`。实际标题、说明、表单、品牌和统计均为 HTML；背景不包含界面文字。

三份素材均使用内置 Image Gen，以选定视觉稿为构图参考生成。Sharp 仅用于尺寸与 WebP 编码，未用代码绘制或替代视觉素材。

后续动效更新：按用户明确要求，运行时光效已改为 `src/components/login-track-lights.tsx` 中的 SVG 路径与 GSAP 动画。六束光沿三条跑道交错运动，使用分层拖尾、辉光、跑道描亮、远景扩散波、上浮光粒和地面呼吸光；不再加载或平移 `track-trail.webp`。明暗两张体育场图片继续作为静态背景，原透明光轨保留为素材记录。SVG 坐标与图片保持相同的缩放裁切，粒子出生点仅在初始化时读取路径位置，逐帧更新不触发 React 渲染。

| 素材 | 项目路径 | 尺寸 | 编码 |
| --- | --- | --- | --- |
| 浅色体育场 | `public/images/login/track-light.webp` | 1600 × 1143 | WebP quality 88 |
| 深色体育场 | `public/images/login/track-dark.webp` | 1484 × 1060 | WebP quality 88 |
| 透明光轨 | `public/images/login/track-trail.webp` | 1484 × 1060 | WebP quality 84，alpha quality 90 |

## 浅色背景提示词

Use case: stylized-concept. Asset type: clean background artwork for the LEFT 60% of a premium university physical fitness testing login page. Input image role: visual reference only. Extract the visual spirit and composition of the blue athletic running-track background in the left panel; do not reproduce the page, text, logo, forms or controls. Primary request: a high-end cinematic 3D architectural illustration of a bright cold-white futuristic university athletics stadium, with banked sweeping electric blue running-track lanes curving from the broad bottom-left foreground into a distant middle-right vanishing point. Elegant pale white stadium grandstand rises at the far right. White lane markings and a subtle icy cyan light streak along the inside of one lane. Cool daylight, premium white ceramic architecture, refined realistic blue rubber track texture, pale airy atmosphere. Composition: landscape roughly 1400x1000. Top 45% and upper-left must be mostly clean off-white negative space, ready for real HTML headline overlay. Keep stadium grandstand at right edge from about 45% height downward. Running track occupies lower 45% with strong sweeping curve, leaving the very bottom edge softly fading back to near-white for future statistics overlay. Match the selected reference's restrained, airy white and electric blue aesthetic. Clean professional sports technology atmosphere. Constraints: artwork ONLY. No letters, numbers, text, logos, emblems, buttons, interface, borders, watermark, people or athletes. No dark background. No login form.

## 深色背景提示词

Use case: stylized-concept.
Asset type: production website login hero background, DARK mode.
Input image 1 is a composition reference only. Extract and recreate ONLY the stadium scene in the LEFT sixty percent of the reference; remove and omit ALL typography, logos, UI, numbers and page divisions. Make a standalone background asset 1400x1000 landscape.
Scene: premium architectural 3D render of a contemporary athletic stadium. Sweeping blue running-track lanes fill the lower half, curving broadly from bottom left around towards a vanishing point at middle-right. Keep original reference perspective: stadium grandstand architecture at middle-right edge; broad uninterrupted NEGATIVE SPACE in upper-left half for real HTML headline overlay.
Lighting and palette: sophisticated low-key DARK mode, deep navy #070f20 atmosphere and sky, shadowed navy stadium grandstand, rich blue track surface with subtle authentic rubber texture. Narrow understated electric blue / cyan luminous lane markings trace the curves with controlled soft bloom. A few elegant horizontal blue motion streaks across horizon. Architecture subdued but readable, calm technological sports atmosphere. No glaring white areas, no purple, no cyberpunk clutter. Top and left edges smoothly fade into uniform deep navy for seamless CSS background blend.
Constraints: absolutely NO text, letters, numbers, logos, watermark, UI controls, page layout elements, borders, people, mascots, floating objects. No form. Produce scene-only architectural background, preserving track sweep and stadium composition of reference.

## 透明光轨提示词

Use case: stylized-concept. Asset type: transparent cinematic light-trail overlay for the left stadium area of a university fitness login page. Input image is a composition/perspective reference only. Produce ONLY the luminous cyan/electric-blue light streaks, on a genuinely transparent alpha background. Horizontal canvas approximately 1400x1000. Sparse, thin, elegant luminous lines with restrained soft alpha glow, smoothly curved in a broad flattened C: sweeping from the bottom left foreground, bending across the lower half toward the middle-right horizon, with a subtle distant horizontal streak at 56% height. Keep the upper half almost entirely empty transparent negative space. Match the perspective of the running-track curves seen in the reference, but REMOVE all physical geometry, stadium, buildings, running track, ground, sky, white or black background. No text, typography, logo, UI, panels, physical objects, particles or lens flare starbursts. The final image must contain just 2-3 refined blue/cyan curved light streaks on actual transparency for compositing.

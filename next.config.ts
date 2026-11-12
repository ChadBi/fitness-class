import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 生产镜像用 standalone 输出，产物只带运行必需文件
  output: "standalone",
  // 容器内由 node server.js 启动，不依赖 next CLI
  poweredByHeader: false,
  // PDF/DOCX 解析走原生 Node 模块，不进 webpack bundle：
  // unpdf 内部用 import.meta.url 定位 pdfjs，被打包成 CJS 后会失效并告警。
  serverExternalPackages: ["unpdf", "mammoth"],
  // 开发时那个悬浮的 Next 角标会压在训练页右上角的「退出全屏」上，
  // 自动化截图里也一直碍事。关掉。
  devIndicators: false,

  async headers() {
    return [
      {
        // 姿态模型 + wasm 合计约 40MB，路径里带版本号，内容永不改变。
        // Next 默认给 public/ 下的静态文件发 `Cache-Control: public, max-age=0`，
        // 等于每次进训练页都重新拉 12MB 的 wasm，移动端基本没法用。
        //
        // 注意：这条规则只在**真正跑 standalone**（node server.js）时生效。
        // 用 `next start` 起 standalone 产物时 Next 会警告不兼容，且这条头不生效
        // （实测响应仍是 max-age=0），别拿 `next start` 的结果判断缓存是否配置成功。
        source: "/pose/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;

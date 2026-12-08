/**
 * 解剖模型资产自检（资产不进 git，未拉取时跳过而非失败）。
 * 校验 atlas.json 的结构、肌肉 mesh 数量与 gzip 分块是否齐全。
 */
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.cwd(), "public/anatomy");
const manifestPath = path.join(dir, "atlas.json");

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}${extra ? " — " + extra : ""}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? " — " + extra : ""}`);
  }
}

function main() {
  console.log("\n解剖模型资产自检\n");
  if (!fs.existsSync(manifestPath)) {
    console.log("  跳过：未找到 public/anatomy/atlas.json，先运行 npm run anatomy:assets\n");
    return;
  }

  const atlas = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    parts: Array<{ system: string }>;
    chunks: Array<{ gzip?: string; bytes: number }>;
    concepts: unknown[];
  };
  ok("mesh 数量完整", atlas.parts.length >= 2000, `${atlas.parts.length} 个`);
  ok("肌肉层存在", atlas.parts.filter((p) => p.system === "muscular").length >= 300, `${atlas.parts.filter((p) => p.system === "muscular").length} 块肌肉`);
  ok("概念索引存在", atlas.concepts.length >= 3000, `${atlas.concepts.length} 个概念`);
  ok("分块路径指向本地 /anatomy/", atlas.chunks.every((c) => c.gzip?.startsWith("/anatomy/")));

  const missing = atlas.chunks
    .map((c) => c.gzip?.replace(/^\/anatomy\//, ""))
    .filter((name): name is string => !!name && !fs.existsSync(path.join(dir, name)));
  ok("gzip 分块齐全", missing.length === 0, missing.length ? `缺 ${missing.join(", ")}` : `${atlas.chunks.length} 块`);

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项\n`);
  if (fail > 0) process.exitCode = 1;
}

main();

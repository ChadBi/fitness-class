/**
 * 拉取解剖模型资产（BodyParts3D 4.0 / CC BY 4.0，经 Human Atlas 打包成浏览器可用的二进制块）。
 *
 * 资产约 35MB（gzip），不进 git；与 public/pose/ 同样在部署时单独同步。
 * 国内网络可用 ANATOMY_SOURCE_DIR 指向本地克隆的 human-atlas 仓库离线复制：
 *   ANATOMY_SOURCE_DIR=/path/to/human-atlas npm run anatomy:assets
 */
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const RAW_BASE = "https://raw.githubusercontent.com/ashemag/human-atlas/main/public/models";
const OUT_DIR = path.resolve(process.cwd(), "public/anatomy");
const SOURCE_DIR = process.env.ANATOMY_SOURCE_DIR?.trim();

async function readAtlas() {
  const local = SOURCE_DIR ? path.join(SOURCE_DIR, "public/models/atlas.json") : null;
  if (local) return JSON.parse(await fs.readFile(local, "utf8"));
  const res = await fetch(`${RAW_BASE}/atlas.json`);
  if (!res.ok) throw new Error(`下载 atlas.json 失败：HTTP ${res.status}`);
  return res.json();
}

async function save(name, data) {
  const target = path.join(OUT_DIR, name);
  try {
    await fs.access(target);
    console.log(`  跳过（已存在）：${name}`);
    return;
  } catch {
    // not exists
  }
  await fs.writeFile(target, data);
  console.log(`  已写入：${name}（${(data.byteLength / 1024 / 1024).toFixed(2)} MB）`);
}

async function getBytes(name) {
  if (SOURCE_DIR) {
    return fs.readFile(path.join(SOURCE_DIR, "public/models", name));
  }
  const res = await fetch(`${RAW_BASE}/${name}`);
  if (!res.ok) throw new Error(`下载 ${name} 失败：HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const atlas = await readAtlas();

  // 把清单里的 URL 改指向本地 /anatomy/，前端就不必知道上游路径。
  const rewritten = {
    ...atlas,
    chunks: atlas.chunks.map((c) => {
      const gz = c.gzip?.split("/").pop() ?? null;
      const url = c.url?.split("/").pop() ?? null;
      return {
        ...c,
        ...(gz ? { gzip: `/anatomy/${gz}`, gzipBytes: c.gzipBytes } : {}),
        ...(url ? { url: `/anatomy/${url}` } : {}),
      };
    }),
  };
  await fs.writeFile(path.join(OUT_DIR, "atlas.json"), JSON.stringify(rewritten));
  console.log(`清单已就绪：${atlas.parts.length} 个 mesh / ${atlas.chunks.length} 个块`);

  for (const chunk of rewritten.chunks) {
    const gz = chunk.gzip?.split("/").pop();
    if (!gz) continue;
    const buf = await getBytes(gz);
    if (buf[0] !== 0x1f || buf[1] !== 0x8b) throw new Error(`${gz} 不是合法 gzip 文件`);
    await save(gz, buf);
  }

  console.log("\n完成。资产来源：BodyParts3D 4.0（CC BY 4.0），打包来自 ashemag/human-atlas（MIT）。");
  console.log("请在页面或文档中保留署名：BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.");
}

main().catch((e) => {
  console.error("[anatomy:assets] 失败：", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

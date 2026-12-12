/**
 * 将 docs/project/roadmap.json 导出为：
 * - docs/project/版本计划.xlsx（版本计划 / 事项清单 / 说明）
 * - docs/ROADMAP.md（可在 GitHub 直接阅读的生成视图）
 *
 * JSON 是唯一数据源；不要手工编辑生成的 Markdown 或 Excel。
 */
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";

type Status = "done" | "in_progress" | "planned" | "backlog" | "cancelled" | "pending";
type VersionStatus = "released" | "current" | "planned";

interface Version {
  version: string;
  title: string;
  status: VersionStatus | "backlog";
  date: string | null;
  tag: string | null;
  goal: string;
}
interface Item {
  id: string;
  version: string;
  status: Status;
  priority: "P0" | "P1" | "P2" | "P3";
  domain: string;
  title: string;
  description: string;
}
interface Roadmap {
  schemaVersion: number;
  updatedAt: string;
  project: {
    name: string;
    repository?: string;
    versionScheme: string;
    statusDefinitions: Record<string, string>;
    note: string;
  };
  versions: Version[];
  items: Item[];
}

const root = process.cwd();
const source = path.join(root, "docs/project/roadmap.json");
const data = JSON.parse(fs.readFileSync(source, "utf8")) as Roadmap;

const STATUS_LABEL: Record<string, string> = {
  done: "已完成",
  in_progress: "进行中",
  pending: "待开始",
  planned: "已规划",
  backlog: "待安排",
  cancelled: "已取消/不做",
  released: "已发布",
  current: "当前版本",
};

function versionOf(item: Item): Version | undefined {
  return data.versions.find((v) => v.version === item.version);
}

function validate() {
  const ids = new Set<string>();
  for (const item of data.items) {
    if (ids.has(item.id)) throw new Error(`事项 id 重复：${item.id}`);
    ids.add(item.id);
    if (!["backlog", "cancelled"].includes(item.version) && !versionOf(item)) {
      throw new Error(`${item.id} 指向不存在的版本：${item.version}`);
    }
  }
  for (const version of data.versions) {
    if (!data.items.some((i) => i.version === version.version)) {
      console.warn(`[roadmap] ${version.version} 尚无事项条目`);
    }
  }
}

function mdEscape(value: unknown): string {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}

function renderMarkdown(): string {
  const lines: string[] = [
    "# 版本计划",
    "",
    `> 本文件由 \`npm run roadmap\` 从 [\`docs/project/roadmap.json\`](project/roadmap.json) 自动生成，请勿手工编辑。`,
    `> 最近更新：${data.updatedAt} · Excel：[\`docs/project/版本计划.xlsx\`](project/版本计划.xlsx)`,
    "",
    "## 阅读方式",
    "",
    "- **当前版本**：本次正在交付的范围；",
    "- **planned**：已分配到未来版本，但不代表已经开始；",
    "- **backlog / 待安排**：认可但不是开发必需，等设备、时间、真实试用或外部条件成熟再做；",
    "- **cancelled**：明确不做或已被替代。",
    "",
    "## 版本总览",
    "",
    "| 版本 | 主题 | 状态 | 日期 | 目标 |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const v of data.versions) {
    lines.push(
      `| ${v.version} | ${mdEscape(v.title)} | ${STATUS_LABEL[v.status] ?? v.status} | ${v.date ?? "待定"} | ${mdEscape(v.goal)} |`
    );
  }

  const groups = [...data.versions.map((v) => v.version), "backlog", "cancelled"];
  for (const key of groups) {
    const items = data.items.filter((i) => i.version === key);
    if (items.length === 0) continue;
    const version = data.versions.find((v) => v.version === key);
    lines.push("", `## ${key}${version ? ` · ${version.title}` : key === "backlog" ? " · 待安排池" : " · 明确不做"}`, "");
    if (version?.goal) lines.push(version.goal, "");
    lines.push("| 状态 | 优先级 | 领域 | 事项 | 说明 |", "| --- | --- | --- | --- | --- |");
    for (const i of items) {
      lines.push(
        `| ${STATUS_LABEL[i.status] ?? i.status} | ${i.priority} | ${mdEscape(i.domain)} | ${mdEscape(i.title)} | ${mdEscape(i.description)} |`
      );
    }
  }

  lines.push(
    "",
    "## 维护规则",
    "",
    `- 版本号规则：${data.project.versionScheme}`,
    `${data.project.note}`,
    "",
    "相关规范：[AGENT.md](../AGENT.md) · [GIT_CONVENTIONS.md](../GIT_CONVENTIONS.md) · [AI 工作报告](../aiwork/README.md)",
    ""
  );
  return lines.join("\n");
}

const STATUS_COLORS: Record<string, string> = {
  done: "FFD9EAD3",
  released: "FFD9EAD3",
  in_progress: "FFCFE2F3",
  current: "FFCFE2F3",
  planned: "FFFCE5CD",
  pending: "FFFCE5CD",
  backlog: "FFEFEFEF",
  cancelled: "FFF4CCCC",
};

function styleHeader(row: ExcelJS.Row) {
  row.height = 26;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17324D" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FFB7C5D3" } } };
  });
}

function setWidths(sheet: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((width, index) => sheet.getColumn(index + 1).width = width);
}

async function renderExcel() {
  const wb = new ExcelJS.Workbook();
  wb.creator = "fitness-class";
  // 固定时间戳，避免内容未变也因 ZIP/文档属性时间产生二进制 diff。
  const generatedAt = new Date(`${data.updatedAt}T00:00:00.000Z`);
  wb.created = generatedAt;
  wb.modified = generatedAt;

  const versions = wb.addWorksheet("版本计划", { views: [{ state: "frozen", ySplit: 2 }] });
  versions.addRow(["版本", "主题", "状态", "日期", "标签", "目标", "事项数", "已完成"]);
  styleHeader(versions.getRow(1));
  versions.autoFilter = { from: "A1", to: "H1" };
  setWidths(versions, [12, 26, 12, 14, 20, 64, 10, 10]);
  for (const v of data.versions) {
    const items = data.items.filter((i) => i.version === v.version);
    const row = versions.addRow([
      v.version,
      v.title,
      STATUS_LABEL[v.status] ?? v.status,
      v.date ?? "待定",
      v.tag ?? "",
      v.goal,
      items.length,
      items.filter((i) => i.status === "done").length,
    ]);
    row.alignment = { vertical: "top", wrapText: true };
    const color = STATUS_COLORS[v.status];
    if (color) row.getCell(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
  }

  const list = wb.addWorksheet("事项清单", { views: [{ state: "frozen", ySplit: 2 }] });
  list.addRow(["ID", "归属版本", "状态", "优先级", "领域", "事项", "说明"]);
  styleHeader(list.getRow(1));
  list.autoFilter = { from: "A1", to: "G1" };
  setWidths(list, [26, 13, 12, 9, 13, 38, 80]);
  for (const i of data.items) {
    const row = list.addRow([
      i.id,
      i.version,
      STATUS_LABEL[i.status] ?? i.status,
      i.priority,
      i.domain,
      i.title,
      i.description,
    ]);
    row.alignment = { vertical: "top", wrapText: true };
    const color = STATUS_COLORS[i.status];
    if (color) row.getCell(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
    if (i.priority === "P0") {
      row.getCell(4).font = { bold: true, color: { argb: "FFCC0000" } };
    }
  }

  const notes = wb.addWorksheet("说明");
  setWidths(notes, [22, 110]);
  notes.addRow(["项目", data.project.name]);
  notes.addRow(["最近更新", data.updatedAt]);
  notes.addRow(["仓库", data.project.repository ?? ""]);
  notes.addRow(["版本规则", data.project.versionScheme]);
  notes.addRow(["维护方式", data.project.note]);
  notes.addRow(["待安排", "不是每个验证/试用/可选优化都必须进入某个版本；条件成熟时再从 backlog 调整到 planned。"]);
  notes.addRow(["生成命令", "npm run roadmap"]);
  notes.addRow(["源文件", "docs/project/roadmap.json"]);
  for (const [key, value] of Object.entries(data.project.statusDefinitions)) {
    notes.addRow([STATUS_LABEL[key] ?? key, value]);
  }
  notes.getColumn(1).font = { bold: true };
  notes.eachRow((row) => { row.alignment = { vertical: "top", wrapText: true }; });

  const out = path.join(root, "docs/project/版本计划.xlsx");
  const raw = await wb.xlsx.writeBuffer();

  // ExcelJS 生成的 ZIP 条目带当前时间。统一为固定时间，保证内容不变时字节也不变。
  const zip = await JSZip.loadAsync(raw);
  const fixedDate = new Date(`${data.updatedAt}T00:00:00.000Z`);
  for (const entry of Object.values(zip.files)) {
    entry.date = fixedDate;
  }
  const stable = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
    platform: "DOS",
  });
  try {
    fs.writeFileSync(out, stable);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EBUSY" || (e as NodeJS.ErrnoException).code === "EPERM") {
      throw new Error(`无法写入 ${out}：请先关闭正在占用该文件的 Excel/WPS，再运行 npm run roadmap。`);
    }
    throw e;
  }
  return out;
}

async function main() {
  validate();
  const md = renderMarkdown();
  fs.writeFileSync(path.join(root, "docs/ROADMAP.md"), md, "utf8");
  const xlsx = await renderExcel();
  console.log(`[roadmap] ${data.versions.length} 个版本，${data.items.length} 个事项`);
  console.log(`[roadmap] Markdown: docs/ROADMAP.md`);
  console.log(`[roadmap] Excel: ${path.relative(root, xlsx)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

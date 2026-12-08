/**
 * 共享知识库纯逻辑单元测试（无需数据库 / 外部密钥）：
 *  - 多格式解析（TXT / MD / CSV / XLSX + 魔数校验）
 *  - RAG 切片（标题 section 追踪、重叠、Excel/CSV 表头上下文保留）
 *  - 向量序列化与 RRF 混合融合
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { chunkForRag } from "../src/lib/kb/chunk";
import { toVectorLiteral } from "../src/lib/kb/embedding";
import { parseCsvText, parseKbFile, validateKbHead } from "../src/lib/kb/parse";
import { parseCsvRows, readXlsxPreview, sanitizeDocxHtml } from "../src/lib/kb/preview";
import { extractSearchTerms, rrfFuse } from "../src/lib/kb/search";
import { kbExtOf } from "../src/lib/kb/types";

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

async function main() {
  console.log("\n共享知识库（KB）单元测试\n");

  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kb-test-"));
  try {
    /* ── 1. 文件扩展名与文件头校验 ── */
    ok("识别 .csv 扩展名", kbExtOf("标准表.CSV") === "csv");
    ok("拒绝非法扩展名 .exe", kbExtOf("virus.exe") === null);
    ok("PDF 文件头校验", validateKbHead(new Uint8Array([0x25, 0x50, 0x44, 0x46]), "pdf"));
    ok("拦截伪造 PDF", !validateKbHead(new Uint8Array([0x4d, 0x5a, 0x00, 0x00]), "pdf"));
    ok("XLSX ZIP 头校验", validateKbHead(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), "xlsx"));

    /* ── 2. CSV 与 XLSX 解析 ── */
    const csvPath = path.join(tmp, "demo.csv");
    await fs.promises.writeFile(
      csvPath,
      '\uFEFF项目,及格线,满分线\n"肺活量,ml",3100,5040\n50米,"9.1","6.7"\n',
      "utf8"
    );
    const csvParsed = await parseKbFile(csvPath, "csv");
    ok("CSV 解析包含引号内逗号", csvParsed.text.includes("肺活量,ml\t3100\t5040"));

    const xlsxPath = path.join(tmp, "demo.xlsx");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("男生标准");
    ws.addRow(["项目", "80分", "100分"]);
    for (let i = 0; i < 40; i++) {
      ws.addRow([`测试项目${i}`, `${80 + i}`, `${100 + i}`]);
    }
    await wb.xlsx.writeFile(xlsxPath);
    const xlsxParsed = await parseKbFile(xlsxPath, "xlsx");
    ok("XLSX 解析保留 Sheet 标题", xlsxParsed.text.includes("## 男生标准"));

    /* ── 3. RAG 切片与表格表头继承 ── */
    const chunks = chunkForRag(xlsxParsed.text, { maxChars: 240, overlap: 40 });
    ok("长表格切出多个切片", chunks.length >= 2, `${chunks.length} 块`);
    ok("切片记录 section 标题", chunks.every((c) => c.section === "男生标准"));
    ok("后续表格切片自动附带表头上下文", chunks[1]!.content.includes("[表头] 项目\t80分\t100分"));

    const longProse = "# 第一章 体质健康标准\n" + "耐力跑练习需要循序渐进。\n".repeat(60);
    const proseChunks = chunkForRag(longProse, { maxChars: 300, overlap: 60 });
    ok("长段落按上限切分且保留重叠", proseChunks.length >= 2 && proseChunks.every((c) => c.charCount <= 300));
    ok("parseCsvText 空内容返回空串", parseCsvText("   \n ") === "");

    /* ── 4. 向量序列化、关键词提取与 RRF 融合 ── */
    const lit = toVectorLiteral([0.1, -0.2, 0.3], 3);
    ok("pgvector 字面量序列化", lit === "[0.1,-0.2,0.3]");
    let dimErr = false;
    try {
      toVectorLiteral([0.1, 0.2], 3);
    } catch {
      dimErr = true;
    }
    ok("维度不匹配时抛错拦截", dimErr);

    const terms = extractSearchTerms("大一男生肺活量评分标准80分");
    ok("中文查询提取双字词供关键词匹配", terms.length >= 2, terms.join(","));

    const docA = { chunkId: "c1", documentId: "d1", fileName: "标准.pdf", scope: "PUBLIC" as const, section: "肺活量", content: "A" };
    const docB = { chunkId: "c2", documentId: "d2", fileName: "教案.docx", scope: "TEACHER_PRIVATE" as const, section: null, content: "B" };
    const docC = { chunkId: "c3", documentId: "d1", fileName: "标准.pdf", scope: "PUBLIC" as const, section: "耐力", content: "C" };
    const fused = rrfFuse([docA, docB], [docC, docA], 3);
    ok("RRF 融合双路命中排第一", fused[0]?.chunkId === "c1" && fused[0]?.matchType === "hybrid");

    /* ── 5. 源文件预览（XLSX 表格 / CSV 矩阵 / DOCX HTML 清洗） ── */
    const sheets = await readXlsxPreview(xlsxPath);
    ok(
      "XLSX 源文件预览提取 Sheet 与二维表头",
      sheets.length === 1 && sheets[0]!.name === "男生标准" && sheets[0]!.rows[0]?.[0] === "项目" && sheets[0]!.totalRows === 41
    );

    const csvRows = parseCsvRows('\uFEFF姓名,成绩,备注\n"张三,一班",88,"含,逗号"\n李四,92,正常\n');
    ok(
      "CSV 预览矩阵保留引号内逗号与表头",
      csvRows.totalRows === 3 && csvRows.rows[1]?.[0] === "张三,一班" && csvRows.rows[1]?.[2] === "含,逗号"
    );

    const dirtyHtml =
      '<h1 onclick="alert(1)">标题</h1><script>alert(1)</script><iframe src="https://x"></iframe>' +
      '<p data-x="1">正文<strong>加粗</strong></p><table><tr><td colspan="2" onerror="evil()">格</td></tr></table>';
    const cleanHtml = sanitizeDocxHtml(dirtyHtml);
    ok(
      "DOCX HTML 清洗保留合法结构并剥离脚本与事件",
      cleanHtml.includes("<h1>标题</h1>") &&
        cleanHtml.includes("<strong>加粗</strong>") &&
        cleanHtml.includes('<td colspan="2">格</td>') &&
        !cleanHtml.includes("<script") &&
        !cleanHtml.includes("<iframe") &&
        !cleanHtml.includes("onclick") &&
        !cleanHtml.includes("onerror")
    );
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

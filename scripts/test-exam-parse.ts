/**
 * 考试资料解析自检：不连数据库、不启服务，直接验证解析层的主要路径。
 * 运行：npm run test:exam
 *
 * PDF 用现场生成的单页最小文件，避免把二进制测试素材提交进仓库。
 * 全文用 String.fromCharCode 拼换行，不写反斜杠转义，免得跨工具转义出错。
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { cleanText, parseMaterial, validateMaterialHead } from "../src/lib/exam/parse";

const NL = String.fromCharCode(10);
const CRLF = String.fromCharCode(13) + NL;

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

/** 生成单页最小 PDF，xref 偏移按实际字节数计算 */
function makePdf(): Buffer {
  const stream = "BT /F1 24 Tf 72 700 Td (Hello Exam) Tj ET" + NL;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + Buffer.byteLength(stream, "latin1") + " >>" + NL + "stream" + NL + stream + "endstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4" + NL;
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += (i + 1) + " 0 obj" + NL + o + NL + "endobj" + NL;
  });
  const xrefStart = Buffer.byteLength(body, "latin1");
  body += "xref" + NL + "0 " + (objects.length + 1) + NL + "0000000000 65535 f " + NL;
  for (const off of offsets) body += String(off).padStart(10, "0") + " 00000 n " + NL;
  body += "trailer" + NL + "<< /Size " + (objects.length + 1) + " /Root 1 0 R >>" + NL;
  body += "startxref" + NL + xrefStart + NL + "%%EOF" + NL;
  return Buffer.from(body, "latin1");
}

/** 用 jszip（exceljs 的间接依赖）现场生成最小 docx；缺失时返回 null 跳过该用例 */
async function makeDocx(): Promise<Buffer | null> {
  try {
    const mod = await import("jszip");
    const JSZip = (mod.default ?? mod) as unknown as {
      new (): {
        file(name: string, data: string): void;
        generateAsync(opts: { type: string }): Promise<Buffer>;
      };
    };
    const contentTypes =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      "</Types>";
    const rels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>";
    const documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:body><w:p><w:r><w:t>第一章 体测概论</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>肺活量权重 15%</w:t></w:r></w:p></w:body></w:document>";
    const zip = new JSZip();
    zip.file("[Content_Types].xml", contentTypes);
    zip.file("_rels/.rels", rels);
    zip.file("word/document.xml", documentXml);
    return await zip.generateAsync({ type: "nodebuffer" });
  } catch {
    return null;
  }
}

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "exam-parse-"));
  try {
    const messy = "a" + CRLF + CRLF + CRLF + "  b  " + NL;
    const cleaned = cleanText(messy);
    assert(!cleaned.includes(CRLF), "cleanText 统一换行");
    assert(!cleaned.includes(NL + NL + NL), "cleanText 压缩连续空行");
    assert(cleaned.startsWith("a") && cleaned.endsWith("b"), "cleanText 去首尾空白");

    const txtPath = path.join(dir, "note.txt");
    await fs.writeFile(txtPath, "第一章 体测概论" + NL + NL + "肺活量权重 15%。", "utf8");
    const txt = await parseMaterial(txtPath, "txt");
    assert(txt.text.includes("体测概论") && txt.charCount > 0, "TXT 解析");
    assert(validateMaterialHead(new Uint8Array(await fs.readFile(txtPath)), "txt"), "纯文本文件头");

    const xlsxPath = path.join(dir, "sheet.xlsx");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("第一章");
    ws.addRow(["项目", "权重"]);
    ws.addRow(["肺活量", 15]);
    await wb.xlsx.writeFile(xlsxPath);
    const xlsx = await parseMaterial(xlsxPath, "xlsx");
    assert(xlsx.text.includes("肺活量") && xlsx.text.includes("第一章"), "XLSX 解析");
    assert(validateMaterialHead(new Uint8Array(await fs.readFile(xlsxPath)), "xlsx"), "XLSX 文件头");

    const pdfPath = path.join(dir, "mini.pdf");
    const pdfBuf = makePdf();
    await fs.writeFile(pdfPath, pdfBuf);
    assert(validateMaterialHead(new Uint8Array(pdfBuf), "pdf"), "PDF 文件头");
    const pdf = await parseMaterial(pdfPath, "pdf");
    assert(pdf.text.includes("Hello"), "PDF 解析");

    let docxInfo = "跳过";
    const docxBuf = await makeDocx();
    if (docxBuf) {
      const docxPath = path.join(dir, "note.docx");
      await fs.writeFile(docxPath, docxBuf);
      assert(validateMaterialHead(new Uint8Array(docxBuf), "docx"), "DOCX 文件头");
      const docx = await parseMaterial(docxPath, "docx");
      assert(docx.text.includes("体测概论"), "DOCX 解析");
      docxInfo = docx.charCount + "字";
    }

    console.log(
      "PASS  txt=" + txt.charCount + "字  xlsx=" + xlsx.charCount + "字  pdf=" + pdf.charCount + "字  docx=" + docxInfo
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

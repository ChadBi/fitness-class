import ExcelJS from "exceljs";

/** 成绩表列定义（顺序即模板列顺序） */
export const SCORE_COLUMNS = [
  { key: "studentNo", header: "学号", width: 14, note: "必填，须与名单一致" },
  { key: "name", header: "姓名", width: 10, note: "仅作核对，以学号为准" },
  { key: "height", header: "身高(cm)", width: 10, note: "如 175 或 175.5" },
  { key: "weight", header: "体重(kg)", width: 10, note: "如 68 或 68.5" },
  { key: "vitalCapacity", header: "肺活量(ml)", width: 12, note: "整数，如 4300" },
  { key: "sprint50", header: "50米(s)", width: 10, note: "如 7.1" },
  { key: "sitAndReach", header: "坐位体前屈(cm)", width: 15, note: "可负，如 -2.5" },
  { key: "standingLongJump", header: "立定跳远(cm)", width: 13, note: "整数，如 248" },
  { key: "pullUp", header: "引体向上(次)", width: 13, note: "仅男生填" },
  { key: "sitUp60", header: "仰卧起坐(次)", width: 13, note: "仅女生填" },
  { key: "run1000", header: "1000米", width: 11, note: "男生，如 3'42\"" },
  { key: "run800", header: "800米", width: 11, note: "女生，如 3'42\"" },
] as const;

export const STUDENT_COLUMNS = [
  { key: "studentNo", header: "学号", width: 16, note: "必填，唯一" },
  { key: "name", header: "姓名", width: 12, note: "必填" },
  { key: "gender", header: "性别", width: 8, note: "男 / 女" },
  { key: "grade", header: "年级", width: 10, note: "大一 / 大二 / 大三 / 大四" },
] as const;

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF0F9FF" },
};

function styleHeader(ws: ExcelJS.Worksheet, cols: readonly { header: string; width: number }[]) {
  const row = ws.getRow(1);
  row.height = 26;
  cols.forEach((c, i) => {
    const cell = row.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFD5DEE8" } },
      right: { style: "thin", color: { argb: "FFE8EDF3" } },
    };
    ws.getColumn(i + 1).width = c.width;
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

/** 学生名单模板 */
export async function buildStudentTemplate(className: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "高校体测管理系统";

  const ws = wb.addWorksheet("学生名单");
  styleHeader(ws, STUDENT_COLUMNS);
  ws.addRow(["2023010001", "张三", "男", "大三"]);
  ws.addRow(["2023010002", "李四", "女", "大三"]);

  // 说明页
  const help = wb.addWorksheet("填写说明");
  help.getColumn(1).width = 100;
  const lines = [
    `班级：${className}`,
    "",
    "填写要求：",
    "1. 第 1 行表头不要修改，从第 2 行开始填数据。",
    "2. 学号必填且唯一，学生登录账号就是学号，初始密码是学号后六位。",
    "3. 性别填「男」或「女」。",
    "4. 年级填「大一」「大二」「大三」或「大四」。",
    "5. 示例两行请删除后再填自己的数据。",
    "",
    "导入后：已存在的学号会被跳过，不会覆盖原有信息。",
  ];
  lines.forEach((t, i) => {
    const c = help.getCell(i + 1, 1);
    c.value = t;
    if (i === 0) c.font = { bold: true, size: 13 };
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** 成绩表模板 */
export async function buildScoreTemplate(
  className: string,
  batchName: string,
  sample: Array<{ studentNo: string; name: string; gender: "M" | "F" }>
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "高校体测管理系统";

  const ws = wb.addWorksheet("成绩");
  styleHeader(ws, SCORE_COLUMNS);

  // 用班里的真实学生做示例行，男女生各一行，方便对照
  const male = sample.find((s) => s.gender === "M");
  const female = sample.find((s) => s.gender === "F");
  if (male) {
    ws.addRow([
      male.studentNo,
      male.name,
      175,
      68,
      4300,
      7.1,
      17.7,
      248,
      15,
      "",
      "3'42\"",
      "",
    ]);
  }
  if (female) {
    ws.addRow([
      female.studentNo,
      female.name,
      162,
      55,
      3050,
      8.2,
      19.5,
      182,
      "",
      47,
      "",
      "3'42\"",
    ]);
  }

  // 列说明页
  const help = wb.addWorksheet("填写说明");
  help.getColumn(1).width = 18;
  help.getColumn(2).width = 60;
  help.getCell("A1").value = "列名";
  help.getCell("B1").value = "填写说明";
  help.getCell("A1").font = { bold: true };
  help.getCell("B1").font = { bold: true };
  SCORE_COLUMNS.forEach((c, i) => {
    help.getCell(i + 2, 1).value = c.header;
    help.getCell(i + 2, 2).value = c.note;
  });

  const start = SCORE_COLUMNS.length + 3;
  const notes = [
    `导入到批次：${batchName}（班级：${className}）`,
    "",
    "填写要求：",
    "1. 第 1 行表头不要修改，从第 2 行开始填数据。",
    "2. 学号必须与班级名单一致，对不上的行会被跳过并在结果里列出。",
    "3. 男生填引体向上和 1000 米，女生填仰卧坐起和 800 米，另一列留空即可。",
    "4. 时间填 3'42\" 或 3:42 都可以，也可以直接填秒数 222。",
    "5. 留空的单元格不会写入，已存在的成绩会被覆盖。",
    "6. 示例两行是班里真实学生，可以直接改成自己的数据。",
  ];
  notes.forEach((t, i) => {
    const c = help.getCell(start + i, 1);
    c.value = t;
    if (i === 0) c.font = { bold: true, size: 12 };
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

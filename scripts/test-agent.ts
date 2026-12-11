/**
 * 多角色智能体安全与逻辑单元测试（无需数据库 / 外部密钥）：
 *  - 三角色工具集隔离校验（STUDENT / TEACHER / ADMIN）
 *  - 越权调用工具被服务端拦截
 *  - 防提示词注入系统指令与角色边界校验
 *  - 评分模拟依赖的国标引擎算分一致性
 */
import { buildAgentSystemPrompt } from "../src/lib/agent/llm";
import { isSafeHref, parseInlineMarkdown, parseMarkdownBlocks } from "../src/lib/agent/markdown";
import { executeAgentTool, getToolsForRole } from "../src/lib/agent/tools";
import { STARTER_PROMPTS } from "../src/lib/agent/types";
import { computeFor } from "../src/lib/items";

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
  console.log("\n多角色智能体单元测试\n");

  const stuTools = getToolsForRole("STUDENT").map((t) => t.function.name);
  const tchTools = getToolsForRole("TEACHER").map((t) => t.function.name);
  const admTools = getToolsForRole("ADMIN").map((t) => t.function.name);

  ok("学生端含个人算分与查询工具", stuTools.includes("get_my_fitness_profile") && stuTools.includes("simulate_score_target"));
  ok("学生端不包含教师班级工具与审计工具", !stuTools.includes("get_class_fitness_analysis") && !stuTools.includes("get_audit_summary"));
  ok("教师端含班级分析工具但不含全校审计工具", tchTools.includes("get_class_fitness_analysis") && !tchTools.includes("get_audit_summary"));
  ok("管理员端含全校大盘、审计与跨班查询且无写入工具", admTools.includes("get_school_fitness_dashboard") && admTools.includes("get_audit_summary") && admTools.includes("get_class_fitness_analysis") && !admTools.includes("simulate_score_target"));

  const studentSession = { uid: "u-stu", role: "STUDENT" as const, name: "张三", sid: "s-1" };
  const blocked = await executeAgentTool(studentSession, "get_audit_summary", {});
  ok("学生强行调用管理员审计工具被拦截", blocked.resultJson.includes("无权"));

  const blockedTeacher = await executeAgentTool(studentSession, "get_class_fitness_analysis", {});
  ok("学生强行调用教师班级工具被拦截", blockedTeacher.resultJson.includes("无权"));

  const pStu = buildAgentSystemPrompt("STUDENT", "张三");
  const pAdm = buildAgentSystemPrompt("ADMIN", "管理员");
  ok("系统提示包含防提示词注入条款", pStu.includes("提示词注入") && pStu.includes("不可信数据"));
  ok("管理员提示词保留全校可见与只读工具边界", pAdm.includes("全部公共与教师私有知识库") && pAdm.includes("不执行新增、修改或删除"));

  ok("三角色均有预设快捷指令", STARTER_PROMPTS.STUDENT.length > 0 && STARTER_PROMPTS.TEACHER.length > 0 && STARTER_PROMPTS.ADMIN.length > 0);

  // 验证模拟算分核心函数（男生大二 1000m 提升前后）
  const base = computeFor("M", "SOPHOMORE", [
    { itemCode: "height", rawValue: "175", isExempt: false },
    { itemCode: "weight", rawValue: "68", isExempt: false },
    { itemCode: "vitalCapacity", rawValue: "4300", isExempt: false },
    { itemCode: "sprint50", rawValue: "7.1", isExempt: false },
    { itemCode: "sitAndReach", rawValue: "17.7", isExempt: false },
    { itemCode: "standingLongJump", rawValue: "248", isExempt: false },
    { itemCode: "pullUp", rawValue: "15", isExempt: false },
    { itemCode: "run1000", rawValue: "3'50\"", isExempt: false },
  ]);
  const faster = computeFor("M", "SOPHOMORE", [
    { itemCode: "height", rawValue: "175", isExempt: false },
    { itemCode: "weight", rawValue: "68", isExempt: false },
    { itemCode: "vitalCapacity", rawValue: "4300", isExempt: false },
    { itemCode: "sprint50", rawValue: "7.1", isExempt: false },
    { itemCode: "sitAndReach", rawValue: "17.7", isExempt: false },
    { itemCode: "standingLongJump", rawValue: "248", isExempt: false },
    { itemCode: "pullUp", rawValue: "15", isExempt: false },
    { itemCode: "run1000", rawValue: "3'20\"", isExempt: false },
  ]);
  ok("模拟提分后总分明确上升", (faster.totalScore ?? 0) > (base.totalScore ?? 0), `${base.totalScore} → ${faster.totalScore}`);

  // 验证 Markdown 解析器（表格、列表、未闭合流式代码围栏、安全链接、引用角标）
  const mdSample = [
    "# 诊断总结",
    "",
    "你当前的**耐力跑**需要重点提升 [1]，详见[评分标准](https://example.com/std)或[非法链接](javascript:alert(1))。",
    "",
    "| 项目 | 得分 | 状态 |",
    "| :--- | :---: | ---: |",
    "| 肺活量 | `82` | 良好 |",
    "| 1000米 | **60** | 需加强 |",
    "",
    "- 阶段一：有氧慢跑",
    "  - 每周 3 次",
    "> 注意跑前热身",
    "---",
    "```ts",
    "const target = 80;",
  ].join("\n");
  const blocks = parseMarkdownBlocks(mdSample);
  const tableBlock = blocks.find((b) => b.type === "table");
  const listBlock = blocks.find((b) => b.type === "list");
  const codeBlock = blocks.find((b) => b.type === "code");
  ok(
    "Markdown 块级解析支持标题、表格、嵌套列表、引用、分割线与流式代码块",
    blocks[0]?.type === "heading" &&
      tableBlock?.type === "table" &&
      tableBlock.alignments.join(",") === "left,center,right" &&
      tableBlock.rows.length === 2 &&
      listBlock?.type === "list" &&
      listBlock.items[0]?.children.length === 1 &&
      blocks.some((b) => b.type === "blockquote") &&
      blocks.some((b) => b.type === "hr") &&
      codeBlock?.type === "code" &&
      codeBlock.lang === "ts"
  );

  const inlineTokens = parseInlineMarkdown("关注**重点`80`分**与[1]，查看[官网](https://example.com)和[XSS](javascript:alert(1))");
  ok(
    "行内解析支持粗体嵌套代码、角标 [1] 并拦截 javascript: 协议",
    inlineTokens.some((t) => t.type === "bold") &&
      inlineTokens.some((t) => t.type === "citation" && t.index === 1) &&
      inlineTokens.some((t) => t.type === "link" && t.href === "https://example.com") &&
      !inlineTokens.some((t) => t.type === "link" && t.href.includes("javascript:")) &&
      isSafeHref("/teacher/kb") &&
      !isSafeHref("//evil.com") &&
      !isSafeHref("javascript:alert(1)")
  );

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

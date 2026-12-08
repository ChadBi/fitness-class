/**
 * 考试资料解析入口：直接复用共享知识库解析器（src/lib/kb/parse.ts），保持既有导出签名兼容。
 */
export {
  cleanText,
  parseKbFile as parseMaterial,
  validateKbHead as validateMaterialHead,
  type ParsedKbDocument as ParsedMaterial,
} from "@/lib/kb/parse";

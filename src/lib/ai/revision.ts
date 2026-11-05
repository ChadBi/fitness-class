/**
 * 提示词版本
 *
 * 改了提示词模板（advice.ts / brief.ts 里的 prompt 构造）就把它 +1，
 * 旧的 AiArtifact 会自动失效并在下次访问时重新生成。
 *
 * 之前这个字段虽然存在，但查询里写死 revision: 1 且 brief 的缓存查询压根没带
 * revision 条件，等于形同虚设——换模型、改提示词之后旧内容仍然被返回。
 */
export const PROMPT_REVISION = 1;

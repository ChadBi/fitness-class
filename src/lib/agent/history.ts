/**
 * 智能体会话历史的纯函数工具：
 * 数据库按「最近优先」取回有限条后，必须反转成时间正序再交给 LLM。
 */
export function chronologicalHistory<T>(recentFirst: readonly T[]): T[] {
  return [...recentFirst].reverse();
}

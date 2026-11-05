/**
 * 极简内存限流器（单实例部署够用）
 *
 * 学生密码 = 学号后六位，属于可推导的弱口令，登录接口必须限流。
 * 但限流维度要分开：
 *   - 账号维度：严格（5 次 / 5 分钟）。锁的是「有人在这个账号上猜密码」。
 *   - IP  维度：宽松（40 次 / 5 分钟）。校园网、宿舍 NAT 下几百人共用一个出口 IP，
 *     若 IP 也用 5 次阈值，一个人输错就能锁掉整栋楼。IP 维度只用于拦住
 *     「同一出口对大量账号轮询」这种扫描行为，阈值必须远高于正常误输。
 *
 * 若日后多实例部署，把这里换成 Redis 实现即可，接口保持不变。
 */

interface Bucket {
  hits: number[];
}

const buckets = new Map<string, Bucket>();

export const ACCOUNT_LIMIT = { max: 5, windowMs: 5 * 60 * 1000 };
export const IP_LIMIT = { max: 40, windowMs: 5 * 60 * 1000 };

function prune(b: Bucket, windowMs: number) {
  const cutoff = Date.now() - windowMs;
  b.hits = b.hits.filter((t) => t > cutoff);
}

export function isLocked(key: string, limit: { max: number; windowMs: number }): boolean {
  const b = buckets.get(key);
  if (!b) return false;
  prune(b, limit.windowMs);
  return b.hits.length >= limit.max;
}

/** 剩余锁定秒数（未锁定返回 0） */
export function lockSeconds(key: string, limit: { max: number; windowMs: number }): number {
  const b = buckets.get(key);
  if (!b) return 0;
  prune(b, limit.windowMs);
  if (b.hits.length < limit.max) return 0;
  const oldest = Math.min(...b.hits);
  return Math.max(1, Math.ceil((oldest + limit.windowMs - Date.now()) / 1000));
}

export function recordFailure(key: string, windowMs: number): void {
  const b = buckets.get(key) ?? { hits: [] };
  prune(b, windowMs);
  b.hits.push(Date.now());
  buckets.set(key, b);
}

/** 登录成功后清空该账号的失败记录（不清 IP，避免被用来刷 IP 额度） */
export function clearAccount(accountKey: string): void {
  buckets.delete(accountKey);
}

/** 仅供测试/运维：清空全部计数 */
export function resetAll(): void {
  buckets.clear();
}

export const accountKey = (loginName: string) => `acct:${loginName}`;
export const ipKey = (ip: string) => `ip:${ip}`;

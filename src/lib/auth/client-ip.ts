/**
 * 从反向代理请求头里提取客户端 IP（纯函数，便于回归测试）。
 *
 * 约定：X-Real-IP 是 nginx 直接写入的客户端地址，优先级最高；
 * X-Forwarded-For 形如「客户端, 代理1, 代理2」，必须取第一段才是真实客户端。
 * 取最后一段会把所有用户归到同一个代理，导致 IP 限流互相误伤。
 */
export function pickClientIp(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[0]!;
  }

  return "unknown";
}

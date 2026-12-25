// サーバの API の場所。Web 版は、サーバ自身が /app/ で配るので、同じオリジンの /api/v1 を使う。
export const API_PREFIX = "/api/v1";

export function apiUrl(path: string): string {
  return API_PREFIX + (path.startsWith("/") ? path : "/" + path);
}

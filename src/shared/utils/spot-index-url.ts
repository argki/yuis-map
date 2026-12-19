/**
 * 事前コンパイル済みスポットインデックス JSON の取得 URL を組み立てる。
 * コンテンツハッシュをクエリパラメータへ付与することで、iPhone Safari 等の
 * 強いサブリソース HTTP キャッシュによる古いデータ残存を確実に防ぐ。
 */
export function buildSpotIndexUrl(baseUrl: string, contentHash?: string): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const trimmedHash = contentHash?.trim();
  const basePath = `${normalizedBase}generated/spots-index.json`;
  return trimmedHash ? `${basePath}?v=${encodeURIComponent(trimmedHash)}` : basePath;
}

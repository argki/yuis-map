/**
 * MapLibre GL JS のカメラパディング設定。
 */
export interface SafeCameraPadding {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/**
 * map.project() が返すスクリーン座標（px）。
 */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * 上部検索オーバーレイや下部ボトムシートを除いても最低限確保する可視領域の高さ（px）。
 */
const MIN_VISIBLE_HEIGHT_PX = 96;

/**
 * 極端に低い画面幅でも上下パディングが画面高さを超過しないよう、
 * 安全なカメラパディング（top / bottom / left / right）を計算する。
 *
 * @param mapHeightPx 地図キャンバスの実高さ（px）
 * @param desiredTopPx 上部検索バー等を避ける希望パディング（px）
 * @param desiredBottomPx ボトムシート等を避ける希望パディング（px）
 * @param horizontalPx 左右の余白（px）
 */
export function computeSafeCameraPadding(
  mapHeightPx: number,
  desiredTopPx: number,
  desiredBottomPx: number,
  horizontalPx = 16,
): SafeCameraPadding {
  if (!Number.isFinite(mapHeightPx) || mapHeightPx <= 0) {
    return {
      top: Math.max(0, Math.round(desiredTopPx)),
      bottom: Math.max(0, Math.round(desiredBottomPx)),
      left: horizontalPx,
      right: horizontalPx,
    };
  }

  // 上部パディングは画面高の 22% を上限にし、極端な低高さ画面で可視領域が潰れないようにする
  const top = Math.max(0, Math.min(Math.round(desiredTopPx), Math.round(mapHeightPx * 0.22)));
  const maxBottom = Math.max(0, Math.round(mapHeightPx - top - MIN_VISIBLE_HEIGHT_PX));
  const bottom = Math.max(0, Math.min(Math.round(desiredBottomPx), maxBottom));

  return {
    top,
    bottom,
    left: horizontalPx,
    right: horizontalPx,
  };
}

/**
 * 投影後のスクリーン座標が安全可視領域（上下左右パディング＋マージン内側）から
 * はみ出しているかどうかを判定する。
 * ボトムシート裏側や画面端ギリギリに出た場合に true を返す。
 */
export function isPointOutsideSafeViewport(
  point: ScreenPoint,
  viewportWidthPx: number,
  viewportHeightPx: number,
  padding: SafeCameraPadding,
  edgeMarginPx = 20,
): boolean {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    viewportWidthPx <= 0 ||
    viewportHeightPx <= 0
  ) {
    return false;
  }

  const minX = padding.left + edgeMarginPx;
  const maxX = viewportWidthPx - padding.right - edgeMarginPx;
  const minY = padding.top + edgeMarginPx;
  const maxY = viewportHeightPx - padding.bottom - edgeMarginPx;

  // 可視領域が極端に狭く min/max が逆転した場合は安全に中央へ戻す判定とする
  if (minX >= maxX || minY >= maxY) {
    return true;
  }

  return point.x < minX || point.x > maxX || point.y < minY || point.y > maxY;
}

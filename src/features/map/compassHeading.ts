/**
 * 地図の方位モード。
 * - north-up: 北を上固定（通常の地図表示）
 * - heading-up: スマホの方向基準（端末コンパスに合わせて地図を回転追従）
 */
export type CompassMode = 'north-up' | 'heading-up';

/**
 * コンパスボタン押下時に実行すべきアクション。
 */
export type CompassAction = 'reset-north' | 'enable-heading-up';

/**
 * DeviceOrientationEvent から方位計算に必要な最小プロパティを抽出した型。
 * iOS Safari 固有の webkitCompassHeading を安全に扱うために定義する。
 */
export interface DeviceOrientationLike {
  readonly webkitCompassHeading?: number | null | undefined;
  readonly alpha?: number | null | undefined;
  readonly absolute?: boolean | undefined;
}

/**
 * iOS 13+ Safari の DeviceOrientationEvent.requestPermission() 型定義。
 */
interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/**
 * 任意の角度（度）を [0, 360) の範囲へ正規化する。
 */
export function normalizeAngleDegrees(angle: number): number {
  const normalized = angle % 360;
  return normalized < 0 ? normalized + 360 : normalized === 0 ? 0 : normalized;
}

/**
 * 2つの角度（度）の最短回転差分を (-180, 180] の範囲で返す。
 * 359° ↔ 0° の境界をまたぐ際に反対方向へ大きく回らないようにする。
 */
export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  const from = normalizeAngleDegrees(fromDeg);
  const to = normalizeAngleDegrees(toDeg);
  let delta = to - from;
  if (delta > 180) {
    delta -= 360;
  } else if (delta <= -180) {
    delta += 360;
  }
  return delta === 0 ? 0 : delta;
}

/**
 * 電子コンパスの微振動（ジッター）を抑えるため、最短角差分に基づく指数移動平均で方位を平滑化する。
 * 微小な揺れ（deadbandDeg 未満）は前回値を維持して画面のちらつきを防ぐ。
 */
export function smoothHeadingDegrees(
  currentDeg: number | null,
  nextDeg: number,
  alpha = 0.25,
  deadbandDeg = 0.5,
): number {
  const target = normalizeAngleDegrees(nextDeg);
  if (currentDeg === null) {
    return target;
  }
  const delta = shortestAngleDelta(currentDeg, target);
  if (Math.abs(delta) < deadbandDeg) {
    return normalizeAngleDegrees(currentDeg);
  }
  return normalizeAngleDegrees(currentDeg + delta * alpha);
}

/**
 * DeviceOrientationEvent から真北/磁北基準の時計回り方位角（0〜360°、0=北, 90=東）を抽出する。
 * - iOS Safari: `webkitCompassHeading` を優先使用
 * - Android Chrome 等: `absolute === true` かつ `alpha` が有効な場合に `360 - alpha` へ換算
 * 横画面回転時にも画面上部と端末の向きが一致するよう `screenAngle` を補正加算する。
 */
export function extractCompassHeading(
  event: DeviceOrientationLike,
  screenAngle = 0,
): number | null {
  if (
    typeof event.webkitCompassHeading === 'number' &&
    Number.isFinite(event.webkitCompassHeading) &&
    event.webkitCompassHeading >= 0
  ) {
    return normalizeAngleDegrees(event.webkitCompassHeading + screenAngle);
  }

  if (event.absolute === true && typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
    return normalizeAngleDegrees(360 - event.alpha + screenAngle);
  }

  return null;
}

/**
 * 現在の地図方位（bearing）が北上から有意に傾いているかを判定する。
 */
export function isRotatedFromNorth(bearing: number, thresholdDeg = 1.5): boolean {
  return Math.abs(shortestAngleDelta(0, bearing)) >= thresholdDeg;
}

/**
 * 現在のコンパスモードと地図方位から、コンパスボタンタップ時の次アクションを決定する。
 * - スマホ方向追従中、または手動回転で北から傾いている場合: 北を上（0°）へ戻す
 * - 北上固定でほぼ0°の場合: スマホの方向基準（ヘディングアップ）へ切り替える
 */
export function getNextCompassAction(mode: CompassMode, bearing: number): CompassAction {
  if (mode === 'heading-up' || isRotatedFromNorth(bearing)) {
    return 'reset-north';
  }
  return 'enable-heading-up';
}

/**
 * 現在の状態に応じたコンパスボタンのツールチップ・aria-label 文言を返す。
 */
export function getCompassButtonLabel(mode: CompassMode, isRotated: boolean): string {
  if (mode === 'heading-up') {
    return '北を上固定に戻す（スマホ方向追従中）';
  }
  if (isRotated) {
    return '北を上に向ける';
  }
  return 'スマホの方向基準に切り替え';
}

/**
 * 現在の画面回転角度（0 / 90 / 180 / 270）を安全に取得する。
 */
export function getCurrentScreenOrientationAngle(): number {
  if (typeof window === 'undefined') {
    return 0;
  }
  if (typeof window.screen?.orientation?.angle === 'number') {
    return window.screen.orientation.angle;
  }
  return 0;
}

/**
 * 端末の方位センサー利用権限を要求する。
 * iOS 13+ Safari では必ずユーザー操作（クリック/タップハンドラ）内から直接呼び出す必要がある。
 */
export async function requestDeviceOrientationPermission(): Promise<
  'granted' | 'denied' | 'unsupported'
> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return 'unsupported';
  }

  const OrientationCtor =
    window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;

  if (typeof OrientationCtor.requestPermission === 'function') {
    try {
      const result = await OrientationCtor.requestPermission();
      return result === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  return 'granted';
}

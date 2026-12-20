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

/**
 * MapLibre GL JS の map.addImage() へ直接登録できる RGBA 画像データ形式。
 */
export interface HeadingConeImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/**
 * Google マップ風の「現在地から向いている方向へ広がる青い扇形ビーム」の RGBA 画像を生成する。
 * Canvas 2D に依存せず純粋計算で生成するため、Retina 端末でもエッジが滑らかで単体テストも容易。
 * - 画像中心が現在地ドットの中心と一致し、真上（-Y 方向）を 0°（北）として描画する
 * - MapLibre 側で icon-rotation-alignment: 'map' と icon-rotate: heading を指定して回転させる
 */
export function createHeadingConeImage(size = 128): HeadingConeImage {
  const data = new Uint8ClampedArray(size * size * 4);
  const center = (size - 1) / 2;
  const maxRadius = size * 0.49;
  const innerRadius = size * 0.05;
  // Google マップ同様にくっきり方角が分かるよう、ややシャープな 60° 幅（片側 30°）にする
  const halfAngleRad = (30 * Math.PI) / 180;
  const edgeSoftnessRad = (3.5 * Math.PI) / 180;

  // 明るい地図タイル上でも埋もれないよう、濃いめのブルー（#1565c0）＋高めの不透明度で描画する
  const rColor = 21;
  const gColor = 101;
  const bColor = 192;
  const maxOpacity = 0.85;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x - center;
      const dy = y - center;
      const dist = Math.hypot(dx, dy);
      if (dist < innerRadius || dist > maxRadius) {
        continue;
      }

      // 真上（-Y）を 0 rad とした角度差を算出する
      const absAngle = Math.abs(Math.atan2(dx, -dy));
      if (absAngle > halfAngleRad) {
        continue;
      }

      // 先端まで視認性を保ちつつ自然に薄くなる放射減衰
      const radialProgress = (dist - innerRadius) / (maxRadius - innerRadius);
      const radialFade = (1 - radialProgress) ** 1.05;

      // 扇形の左右端をわずかにぼかして輪郭を滑らかかつ明瞭に保つ
      const edgeFade =
        absAngle > halfAngleRad - edgeSoftnessRad
          ? Math.max(0, (halfAngleRad - absAngle) / edgeSoftnessRad)
          : 1;

      const alpha = Math.round(255 * maxOpacity * radialFade * edgeFade);
      if (alpha <= 0) {
        continue;
      }

      const offset = (y * size + x) * 4;
      data[offset] = rColor;
      data[offset + 1] = gColor;
      data[offset + 2] = bColor;
      data[offset + 3] = alpha;
    }
  }

  return { width: size, height: size, data };
}

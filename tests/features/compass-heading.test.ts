import { describe, expect, it } from 'vitest';
import {
  createHeadingConeImage,
  extractCompassHeading,
  getCompassButtonLabel,
  getNextCompassAction,
  isRotatedFromNorth,
  normalizeAngleDegrees,
  shortestAngleDelta,
  smoothHeadingDegrees,
} from '../../src/features/map/compassHeading.js';

describe('compassHeading 方位計算・コンパス制御ロジック', () => {
  it('角度を [0, 360) へ正規化し最短回転差分を算出する', () => {
    expect(normalizeAngleDegrees(-90)).toBe(270);
    expect(normalizeAngleDegrees(360)).toBe(0);
    expect(normalizeAngleDegrees(450)).toBe(90);

    // 359° → 1° は -358° ではなく +2° の最短差分になること
    expect(shortestAngleDelta(359, 1)).toBe(2);
    expect(shortestAngleDelta(1, 359)).toBe(-2);
    expect(shortestAngleDelta(0, 180)).toBe(180);
  });

  it('0°/360° 境界をまたいでも滑らかに平滑化し、微小な揺れは無視する', () => {
    expect(smoothHeadingDegrees(null, 120)).toBe(120);
    // 0.5° 未満の微小変化は前回値を維持（デッドバンド）
    expect(smoothHeadingDegrees(100, 100.3)).toBe(100);
    // 358° → 2°（差分 +4°）に alpha=0.25 を適用すると 359° になること
    expect(smoothHeadingDegrees(358, 2, 0.25, 0.5)).toBe(359);
  });

  it('iOS Safari の webkitCompassHeading と Android の absolute alpha を正しく抽出する', () => {
    // iOS Safari（縦画面・横画面補正あり）
    expect(extractCompassHeading({ webkitCompassHeading: 90 }, 0)).toBe(90);
    expect(extractCompassHeading({ webkitCompassHeading: 350 }, 90)).toBe(80);

    // Android Chrome（deviceorientationabsolute: alpha=90 は東の反対=270°）
    expect(extractCompassHeading({ alpha: 90, absolute: true }, 0)).toBe(270);
    // 非絶対方位（absolute: false）は誤方位を防ぐため null を返す
    expect(extractCompassHeading({ alpha: 90, absolute: false }, 0)).toBeNull();
    expect(extractCompassHeading({}, 0)).toBeNull();
  });

  it('現在のモードと傾きからコンパスボタン押下時の次アクションとラベルを決定する', () => {
    expect(isRotatedFromNorth(0)).toBe(false);
    expect(isRotatedFromNorth(1.2)).toBe(false);
    expect(isRotatedFromNorth(-15)).toBe(true);
    expect(isRotatedFromNorth(355)).toBe(true);

    // 北上固定かつほぼ 0° → スマホ方向基準へ切替
    expect(getNextCompassAction('north-up', 0)).toBe('enable-heading-up');
    expect(getCompassButtonLabel('north-up', false)).toBe('スマホの方向基準に切り替え');

    // 手動回転で傾いている → まず北を上へ戻す
    expect(getNextCompassAction('north-up', 42)).toBe('reset-north');
    expect(getCompassButtonLabel('north-up', true)).toBe('北を上に向ける');

    // スマホ方向基準追従中 → 北上固定へ戻す
    expect(getNextCompassAction('heading-up', 0)).toBe('reset-north');
    expect(getNextCompassAction('heading-up', 120)).toBe('reset-north');
    expect(getCompassButtonLabel('heading-up', true)).toBe('北を上固定に戻す（スマホ方向追従中）');
  });

  it('現在地の方向ビーム画像が上方向（0°）にのみ青い扇形として生成される', () => {
    const size = 128;
    const img = createHeadingConeImage(size);
    expect(img.width).toBe(size);
    expect(img.height).toBe(size);
    expect(img.data.length).toBe(size * size * 4);

    const alphaAt = (x: number, y: number) => img.data[(y * size + x) * 4 + 3] ?? 0;
    // 上方向（中心 x=64, y=32）は扇形内のため十分な不透明度で描画される
    expect(alphaAt(64, 32)).toBeGreaterThan(80);
    // 下方向（中心 x=64, y=96）および左右（x=24, y=64）は扇形外のため完全透明
    expect(alphaAt(64, 96)).toBe(0);
    expect(alphaAt(24, 64)).toBe(0);
    // 中心より遠い位置ほどフェードアウトしていること
    expect(alphaAt(64, 40)).toBeGreaterThan(alphaAt(64, 12));
  });
});

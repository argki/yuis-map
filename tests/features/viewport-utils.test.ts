import { describe, expect, it } from 'vitest';
import {
  computeSafeCameraPadding,
  isPointOutsideSafeViewport,
} from '../../src/features/map/viewportUtils.js';

describe('viewportUtils', () => {
  it('computeSafeCameraPadding は通常画面で実測ボトムシート高さをそのまま反映する', () => {
    const padding = computeSafeCameraPadding(844, 120, 480);
    expect(padding).toEqual({
      top: 120,
      bottom: 480,
      left: 16,
      right: 16,
    });
  });

  it('computeSafeCameraPadding は低高さ画面でも最低可視高さを確保するようクランプする', () => {
    const padding = computeSafeCameraPadding(400, 140, 350);
    // top は 400 * 0.22 = 88、bottom は 400 - 88 - 96 = 216
    expect(padding.top).toBe(88);
    expect(padding.bottom).toBe(216);
    expect(400 - padding.top - padding.bottom).toBe(96);
  });

  it('isPointOutsideSafeViewport は可視領域内を false、画面端・シート裏側を true と判定する', () => {
    const padding = { top: 120, bottom: 420, left: 16, right: 16 };
    // 画面 390 x 844 における安全領域: x=[36, 354], y=[140, 404]
    expect(isPointOutsideSafeViewport({ x: 195, y: 260 }, 390, 844, padding)).toBe(false);
    // ボトムシート裏側
    expect(isPointOutsideSafeViewport({ x: 195, y: 500 }, 390, 844, padding)).toBe(true);
    // 上部検索バー裏側
    expect(isPointOutsideSafeViewport({ x: 195, y: 80 }, 390, 844, padding)).toBe(true);
    // 左端・右端外
    expect(isPointOutsideSafeViewport({ x: 10, y: 260 }, 390, 844, padding)).toBe(true);
    expect(isPointOutsideSafeViewport({ x: 375, y: 260 }, 390, 844, padding)).toBe(true);
  });
});

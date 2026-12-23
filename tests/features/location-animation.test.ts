import { describe, expect, it } from 'vitest';
import {
  buildCurrentLocationGeoJson,
  computeTransitionDurationMs,
  DEFAULT_LOCATION_TRANSITION_MS,
  easeOutQuad,
  interpolateLocation,
  MAX_LOCATION_TRANSITION_MS,
  MIN_LOCATION_TRANSITION_MS,
  shouldSnapImmediately,
} from '../../src/features/map/locationAnimation.js';

describe('locationAnimation', () => {
  it('buildCurrentLocationGeoJson は [lng, lat] 順の単一 Point GeoJSON を返す', () => {
    const geoJson = buildCurrentLocationGeoJson({ lat: 35.6895, lng: 139.6917 });
    expect(geoJson.type).toBe('FeatureCollection');
    expect(geoJson.features).toHaveLength(1);
    expect(geoJson.features[0]?.geometry).toEqual({
      type: 'Point',
      coordinates: [139.6917, 35.6895],
    });
    expect(geoJson.features[0]?.properties).toEqual({ label: '現在地' });
  });

  it('easeOutQuad は境界値をクランプし、単調増加の減速カーブを返す', () => {
    expect(easeOutQuad(-0.5)).toBe(0);
    expect(easeOutQuad(0)).toBe(0);
    expect(easeOutQuad(0.5)).toBeCloseTo(0.75, 5);
    expect(easeOutQuad(1)).toBe(1);
    expect(easeOutQuad(1.5)).toBe(1);
  });

  it('interpolateLocation は 2点間を線形補間する', () => {
    const from = { lat: 35.68, lng: 139.7 };
    const to = { lat: 35.7, lng: 139.72 };
    expect(interpolateLocation(from, to, 0)).toEqual(from);
    const mid = interpolateLocation(from, to, 0.5);
    expect(mid.lat).toBeCloseTo(35.69, 10);
    expect(mid.lng).toBeCloseTo(139.71, 10);
    expect(interpolateLocation(from, to, 1)).toEqual(to);
  });

  it('computeTransitionDurationMs は経過時間を最小〜最大範囲へクランプする', () => {
    expect(computeTransitionDurationMs(null)).toBe(DEFAULT_LOCATION_TRANSITION_MS);
    expect(computeTransitionDurationMs(0)).toBe(DEFAULT_LOCATION_TRANSITION_MS);
    expect(computeTransitionDurationMs(150)).toBe(MIN_LOCATION_TRANSITION_MS);
    expect(computeTransitionDurationMs(850)).toBe(850);
    expect(computeTransitionDurationMs(5000)).toBe(MAX_LOCATION_TRANSITION_MS);
  });

  it('shouldSnapImmediately は通常移動を補間対象にし、極小変化・大ジャンプを即時スナップ判定にする', () => {
    const origin = { lat: 35.6895, lng: 139.6917 };
    // 約 15m 程度の移動（歩行・走行中の通常更新）→ 補間する
    const walking = { lat: 35.68963, lng: 139.6917 };
    expect(shouldSnapImmediately(origin, walking)).toBe(false);

    // 同一座標 → 即時スナップ（無駄なアニメーションを抑止）
    expect(shouldSnapImmediately(origin, origin)).toBe(true);

    // 約 1km 超の大ジャンプ（トンネル復帰等）→ 即時スナップ
    const farJump = { lat: 35.7, lng: 139.7 };
    expect(shouldSnapImmediately(origin, farJump)).toBe(true);
  });
});

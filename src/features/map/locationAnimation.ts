import type { FeatureCollection, Point } from 'geojson';
import { calculateDistanceMeters } from '../../shared/utils/search-normalize.js';

/**
 * 補間計算に用いる最小の緯度・経度座標。
 */
export interface LatLngPoint {
  readonly lat: number;
  readonly lng: number;
}

/**
 * アニメーション補間時間の最小・最大（ミリ秒）およびデフォルト値。
 * Geolocation watchPosition は通常 1Hz 前後で更新されるため、
 * 次回更新までの隙間を滑らかにつなぎつつ遅延感が出ない範囲に設定する。
 */
export const MIN_LOCATION_TRANSITION_MS = 400;
export const MAX_LOCATION_TRANSITION_MS = 1200;
export const DEFAULT_LOCATION_TRANSITION_MS = 900;

/**
 * 異常な座標ジャンプ（トンネル復帰・セル基地局測位切替等）で
 * 画面を長時間横切る不自然な移動を避け、即時スナップへ切り替える距離しきい値（メートル）。
 */
export const MAX_ANIMATE_DISTANCE_METERS = 500;

/**
 * 静止時の GPS 微揺らぎで無意味なアニメーションが走らないための最小移動しきい値（メートル）。
 */
export const MIN_ANIMATE_DISTANCE_METERS = 0.2;

/**
 * 現在地マーカー未取得時にソースへ渡す空の GeoJSON。
 * 毎回新しいオブジェクトを作らないようモジュール定数として共有する。
 */
export const EMPTY_LOCATION_GEOJSON: FeatureCollection<Point> = {
  type: 'FeatureCollection',
  features: [],
};

/**
 * 単一の現在地座標から MapLibre の GeoJSONSource 用 FeatureCollection を生成する。
 */
export function buildCurrentLocationGeoJson(point: LatLngPoint): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          label: '現在地',
        },
        geometry: {
          type: 'Point',
          coordinates: [point.lng, point.lat],
        },
      },
    ],
  };
}

/**
 * 0〜1 の進行度へ滑らかな減速イージング（easeOutQuad）を適用する。
 * 範囲外の値は安全に [0, 1] へクランプする。
 */
export function easeOutQuad(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return 1 - (1 - t) * (1 - t);
}

/**
 * 2点間の緯度・経度を進行度 t（0〜1）で線形補間する。
 */
export function interpolateLocation(from: LatLngPoint, to: LatLngPoint, t: number): LatLngPoint {
  const clamped = Math.min(1, Math.max(0, t));
  return {
    lat: from.lat + (to.lat - from.lat) * clamped,
    lng: from.lng + (to.lng - from.lng) * clamped,
  };
}

/**
 * 前回座標受信からの経過時間（ミリ秒）に応じて、適切な補間アニメーション時間を返す。
 * 初回や極端に間隔が空いた場合（null や非有限値）はデフォルト値を返す。
 */
export function computeTransitionDurationMs(elapsedSincePrevMs: number | null): number {
  if (
    elapsedSincePrevMs === null ||
    !Number.isFinite(elapsedSincePrevMs) ||
    elapsedSincePrevMs <= 0
  ) {
    return DEFAULT_LOCATION_TRANSITION_MS;
  }
  return Math.min(
    MAX_LOCATION_TRANSITION_MS,
    Math.max(MIN_LOCATION_TRANSITION_MS, Math.round(elapsedSincePrevMs)),
  );
}

/**
 * 補間アニメーションを行わずに即時スナップ移動すべきかを判定する。
 * - 前回位置から 500m 超の急激なジャンプ（トンネル復帰等）
 * - 0.2m 未満の極微小な揺らぎ
 */
export function shouldSnapImmediately(
  from: LatLngPoint,
  to: LatLngPoint,
  maxAnimateMeters = MAX_ANIMATE_DISTANCE_METERS,
  minAnimateMeters = MIN_ANIMATE_DISTANCE_METERS,
): boolean {
  const distance = calculateDistanceMeters(from.lat, from.lng, to.lat, to.lng);
  return distance > maxAnimateMeters || distance < minAnimateMeters;
}

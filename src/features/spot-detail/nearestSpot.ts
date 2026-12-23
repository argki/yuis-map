import type { CompiledSpot } from '../../shared/types/spot-index.js';
import { calculateDistanceMeters } from '../../shared/utils/search-normalize.js';
import type { FilteredSpotItem } from '../filter/filterSpots.js';

export interface NearestOtherSpotResult {
  readonly spot: CompiledSpot;
  readonly distanceMeters: number;
}

export interface SpotTourEntry {
  readonly spot: CompiledSpot;
  /** 起点スポットを 0 とする巡回インデックス（UI表示時は +1） */
  readonly index: number;
  /** 直前の巡回スポットからの直線距離（メートル）。先頭要素は null */
  readonly distanceFromPrevMeters: number | null;
}

export interface SpotTourNeighbor {
  readonly spot: CompiledSpot;
  readonly index: number;
  readonly distanceMeters: number;
}

export interface SpotTourNavigation {
  readonly originSpotId: string;
  readonly currentIndex: number;
  readonly totalCount: number;
  readonly prev: SpotTourNeighbor | null;
  readonly next: SpotTourNeighbor | null;
}

/**
 * 1,000件規模の最近傍探索を高速に行うための簡易距離2乗（緯度差とcos補正付き経度差）。
 * 同一ステップ内での相対比較専用であり、画面表示用の正確な距離には calculateDistanceMeters を使う。
 */
function approxDistanceSquared(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLatRad = ((lat1 + lat2) * 0.5 * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLng = (lng2 - lng1) * Math.cos(meanLatRad);
  return dLat * dLat + dLng * dLng;
}

/**
 * 現在選択中のスポットから、現在のフィルタ条件に一致している候補群の中で
 * 最も直線距離が近い別スポットを1件算出する。
 */
export function findNearestOtherSpot(
  currentSpot: CompiledSpot,
  candidates: readonly FilteredSpotItem[],
): NearestOtherSpotResult | null {
  let nearest: NearestOtherSpotResult | null = null;

  for (const item of candidates) {
    if (item.spot.id === currentSpot.id) {
      continue;
    }
    const dist = calculateDistanceMeters(
      currentSpot.lat,
      currentSpot.lng,
      item.spot.lat,
      item.spot.lng,
    );
    if (!nearest || dist < nearest.distanceMeters) {
      nearest = {
        spot: item.spot,
        distanceMeters: dist,
      };
    }
  }

  return nearest;
}

/**
 * 起点スポット（index 0）から未訪問の候補群の中で最も近いスポットを順次選択し、
 * 循環しない巡回順序リスト（Greedy Nearest Neighbor）を構築する。
 * 相互最近接ペア（A↔B）でも二度と戻らず、前後の順送りナビゲーションに使える。
 */
export function buildNearestSpotTour(
  originSpot: CompiledSpot,
  candidates: readonly FilteredSpotItem[],
): SpotTourEntry[] {
  const entries: SpotTourEntry[] = [
    {
      spot: originSpot,
      index: 0,
      distanceFromPrevMeters: null,
    },
  ];

  // 重複IDや起点自身を除外して未訪問プールを作成する
  const seenIds = new Set<string>([originSpot.id]);
  const unvisited: CompiledSpot[] = [];
  for (const item of candidates) {
    if (seenIds.has(item.spot.id)) {
      continue;
    }
    seenIds.add(item.spot.id);
    unvisited.push(item.spot);
  }

  let current = originSpot;

  while (unvisited.length > 0) {
    let bestIdx = 0;
    let bestDistSq = approxDistanceSquared(
      current.lat,
      current.lng,
      unvisited[0]?.lat ?? 0,
      unvisited[0]?.lng ?? 0,
    );

    for (let i = 1; i < unvisited.length; i += 1) {
      const candidate = unvisited[i];
      if (!candidate) {
        continue;
      }
      const distSq = approxDistanceSquared(current.lat, current.lng, candidate.lat, candidate.lng);
      const bestSpot = unvisited[bestIdx];
      // 完全同距離時は id 辞書順でタイブレークして結果の決定論性を保つ
      if (
        distSq < bestDistSq ||
        (distSq === bestDistSq && bestSpot && candidate.id < bestSpot.id)
      ) {
        bestDistSq = distSq;
        bestIdx = i;
      }
    }

    const nextSpot = unvisited[bestIdx];
    if (!nextSpot) {
      break;
    }

    // 末尾要素とのスワップ削除で splice より配列シフトコストを抑える
    const lastIdx = unvisited.length - 1;
    const lastSpot = unvisited[lastIdx];
    if (bestIdx !== lastIdx && lastSpot) {
      unvisited[bestIdx] = lastSpot;
    }
    unvisited.pop();

    const exactDist = calculateDistanceMeters(current.lat, current.lng, nextSpot.lat, nextSpot.lng);
    entries.push({
      spot: nextSpot,
      index: entries.length,
      distanceFromPrevMeters: exactDist,
    });
    current = nextSpot;
  }

  return entries;
}

/**
 * 巡回順序リストから、現在選択中スポットの前後ナビゲーション情報を解決する。
 * 候補が1件以下（移動先なし）または対象が見つからない場合は null を返す。
 */
export function resolveSpotTourNavigation(
  tour: readonly SpotTourEntry[],
  currentSpotId: string,
): SpotTourNavigation | null {
  if (tour.length < 2) {
    return null;
  }
  const currentIndex = tour.findIndex((entry) => entry.spot.id === currentSpotId);
  if (currentIndex === -1) {
    return null;
  }

  const originEntry = tour[0];
  const currentEntry = tour[currentIndex];
  if (!originEntry || !currentEntry) {
    return null;
  }

  const prevEntry = currentIndex > 0 ? tour[currentIndex - 1] : undefined;
  const nextEntry = currentIndex < tour.length - 1 ? tour[currentIndex + 1] : undefined;

  return {
    originSpotId: originEntry.spot.id,
    currentIndex,
    totalCount: tour.length,
    prev:
      prevEntry && currentEntry.distanceFromPrevMeters !== null
        ? {
            spot: prevEntry.spot,
            index: prevEntry.index,
            distanceMeters: currentEntry.distanceFromPrevMeters,
          }
        : null,
    next:
      nextEntry && nextEntry.distanceFromPrevMeters !== null
        ? {
            spot: nextEntry.spot,
            index: nextEntry.index,
            distanceMeters: nextEntry.distanceFromPrevMeters,
          }
        : null,
  };
}

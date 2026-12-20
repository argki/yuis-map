import type { CompiledSpot } from '../../shared/types/spot-index.js';
import { calculateDistanceMeters } from '../../shared/utils/search-normalize.js';
import type { FilteredSpotItem } from '../filter/filterSpots.js';

export interface NearestOtherSpotResult {
  readonly spot: CompiledSpot;
  readonly distanceMeters: number;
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

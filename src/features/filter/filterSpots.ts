import type { BusinessStatus, DecadeBucket } from '../../shared/schema/spot-schema.js';
import type { CompiledSpot } from '../../shared/types/spot-index.js';
import {
  calculateDistanceMeters,
  tokenizeSearchQuery,
} from '../../shared/utils/search-normalize.js';

/**
 * 現在地周辺または指定キーワード周辺の基準地点。
 */
export interface SpatialOrigin {
  readonly type: 'current' | 'place';
  readonly label: string;
  readonly lat: number;
  readonly lng: number;
  /** 現在地取得時の測位精度（メートル）。任意 */
  readonly accuracyMeters?: number | undefined;
}

/**
 * アプリ全体で管理する複合フィルタ状態。
 * すべての異カテゴリ条件は AND 結合、同カテゴリ複数選択は OR 結合とする。
 */
export interface FilterState {
  readonly keyword: string;
  readonly selectedWorkIds: readonly string[];
  readonly selectedDecades: readonly DecadeBucket[];
  readonly yearRange: readonly [number, number] | null;
  readonly selectedStatuses: readonly BusinessStatus[];
  /** true の場合は「閉店」「閉業」「解体・現存せず」を除外し訪問候補のみ表示 */
  readonly onlyVisitable: boolean;
  readonly origin: SpatialOrigin | null;
  /** 基準地点からの最大半径（メートル）。null の場合は距離制限なし（距離順ソートのみ適用） */
  readonly radiusMeters: number | null;
}

export interface FilteredSpotItem {
  readonly spot: CompiledSpot;
  /** origin が設定されている場合のみ計算される直線距離（メートル） */
  readonly distanceMeters: number | null;
}

const NON_VISITABLE_STATUSES: ReadonlySet<BusinessStatus> = new Set([
  '閉店',
  '閉業',
  '解体・現存せず',
]);

export const RADIUS_PRESET_METERS = [
  { label: '500m', value: 500 },
  { label: '1km', value: 1000 },
  { label: '3km', value: 3000 },
  { label: '5km', value: 5000 },
  { label: '10km', value: 10000 },
  { label: '全域', value: null },
] as const;

export function createInitialFilterState(): FilterState {
  return {
    keyword: '',
    selectedWorkIds: [],
    selectedDecades: [],
    yearRange: null,
    selectedStatuses: [],
    onlyVisitable: false,
    origin: null,
    radiusMeters: 3000,
  };
}

/**
 * スポット配列へ複合フィルタと距離計算・ソートを適用する純粋関数。
 * 1,000件規模でも数ミリ秒未満で完了するため、検索・チップ操作に即時追従できる。
 */
export function filterAndRankSpots(
  spots: readonly CompiledSpot[],
  filter: FilterState,
): FilteredSpotItem[] {
  const tokens = tokenizeSearchQuery(filter.keyword);
  const workIdSet = new Set(filter.selectedWorkIds);
  const decadeSet = new Set(filter.selectedDecades);
  const statusSet = new Set(filter.selectedStatuses);
  const results: FilteredSpotItem[] = [];

  for (const spot of spots) {
    // 1. フリーワード（説明文・スポット名・別名・作品タイトル・別名・タグ）の複数語 AND 検索
    if (tokens.length > 0) {
      let matchedAllTokens = true;
      for (const token of tokens) {
        if (!spot.searchText.includes(token)) {
          matchedAllTokens = false;
          break;
        }
      }
      if (!matchedAllTokens) {
        continue;
      }
    }

    // 2. 作品タイトル複数選択（OR 結合）
    if (workIdSet.size > 0 && !spot.workIds.some((id) => workIdSet.has(id))) {
      continue;
    }

    // 3. 年代プリセット複数選択（OR 結合）
    if (decadeSet.size > 0 && !spot.decades.some((decade) => decadeSet.has(decade))) {
      continue;
    }

    // 4. 開始年〜終了年範囲フィルタ
    if (filter.yearRange !== null) {
      const [minY, maxY] = filter.yearRange;
      const inRange = spot.years.some((year) => year >= minY && year <= maxY);
      if (!inRange) {
        continue;
      }
    }

    // 5. 営業状態フィルタ（明示選択または訪問候補ワンタップ）
    if (statusSet.size > 0 && !statusSet.has(spot.status)) {
      continue;
    }
    if (filter.onlyVisitable && NON_VISITABLE_STATUSES.has(spot.status)) {
      continue;
    }

    // 6. 現在地または指定キーワード地点からの距離計算・半径絞り込み
    let distanceMeters: number | null = null;
    if (filter.origin !== null) {
      distanceMeters = calculateDistanceMeters(
        filter.origin.lat,
        filter.origin.lng,
        spot.lat,
        spot.lng,
      );
      if (filter.radiusMeters !== null && distanceMeters > filter.radiusMeters) {
        continue;
      }
    }

    results.push({ spot, distanceMeters });
  }

  // 基準地点がある場合は近い順、ない場合は複数作品登場が多い順 → 名称順で安定表示
  results.sort((a, b) => {
    if (a.distanceMeters !== null && b.distanceMeters !== null) {
      const distDiff = a.distanceMeters - b.distanceMeters;
      if (Math.abs(distDiff) > 0.01) {
        return distDiff;
      }
    }
    const appDiff = b.spot.appearances.length - a.spot.appearances.length;
    if (appDiff !== 0) {
      return appDiff;
    }
    return a.spot.name.localeCompare(b.spot.name, 'ja');
  });

  return results;
}

/**
 * フィルタボタン上のバッジ表示用に、現在適用中の条件カテゴリ数を集計する。
 */
export function countActiveFilterGroups(filter: FilterState): number {
  let count = 0;
  if (filter.keyword.trim().length > 0) {
    count += 1;
  }
  if (filter.selectedWorkIds.length > 0) {
    count += 1;
  }
  if (filter.selectedDecades.length > 0 || filter.yearRange !== null) {
    count += 1;
  }
  if (filter.selectedStatuses.length > 0 || filter.onlyVisitable) {
    count += 1;
  }
  if (filter.origin !== null) {
    count += 1;
  }
  return count;
}

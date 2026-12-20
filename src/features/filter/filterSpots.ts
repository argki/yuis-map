import type {
  BusinessStatus,
  DecadeBucket,
  SpotCategory,
} from '../../shared/schema/spot-schema.js';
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
  readonly selectedCategories: readonly SpotCategory[];
  readonly selectedDecades: readonly DecadeBucket[];
  readonly yearRange: readonly [number, number] | null;
  readonly selectedStatuses: readonly BusinessStatus[];
  /**
   * false（初期値）のときは「閉業」「解体・現存せず」を非表示にし、訪問可能なスポットのみ表示する。
   * true にすると閉業・解体済みスポットも含めて表示する。
   */
  readonly includeClosedSpots: boolean;
  /**
   * false（初期値）のときは新垣結衣さん本人の出演シーン・訪問スポットのみ表示し、
   * 作品関連のみのスポット（他キャスト専用シーン・大河紀行等）を非表示にする。
   */
  readonly includeNonYuiSpots: boolean;
  /**
   * 車アクセス向けフィルタ。指定距離（メートル）以上最寄り駅から離れているスポット
   * または最寄り駅なし（5km超・離島・山間部等）のスポットのみに絞り込む。
   */
  readonly minStationDistanceMeters: number | null;
  /**
   * 交通機関（鉄道＋徒歩）アクセス向けフィルタ。最寄り鉄道駅が存在し、かつ指定距離（メートル）以内の
   * スポットのみに絞り込む（本数の少ない路線バス依存スポットを自動的に除外する）。
   */
  readonly maxStationDistanceMeters: number | null;
  readonly origin: SpatialOrigin | null;
  /** 基準地点からの最大半径（メートル）。null の場合は距離制限なし（距離順ソートのみ適用） */
  readonly radiusMeters: number | null;
}

export interface FilteredSpotItem {
  readonly spot: CompiledSpot;
  /** origin が設定されている場合のみ計算される直線距離（メートル） */
  readonly distanceMeters: number | null;
}

const NON_VISITABLE_STATUSES: ReadonlySet<BusinessStatus> = new Set(['閉業', '解体・現存せず']);

/** クイックチップ「車向け」タップ時に適用する標準閾値（最寄り駅から 2km 以上＝徒歩25分超、または駅なし） */
export const DEFAULT_CAR_ACCESS_DISTANCE_METERS = 2000;

/** クイックチップ「交通機関」タップ時に適用する標準閾値（最寄り鉄道駅から 1.2km 以内＝徒歩15分以内） */
export const DEFAULT_TRANSIT_ACCESS_DISTANCE_METERS = 1200;

/**
 * 交通機関（鉄道＋徒歩）で行きやすいスポットの絞り込みプリセット一覧。
 * バス本数の少ない路線依存を避けるため、最寄り鉄道駅からの徒歩圏距離で判定する。
 */
export const TRANSIT_ACCESS_PRESETS = [
  { label: '駅チカ (徒歩10分 / 〜800m)', shortLabel: '交通機関 (〜800m)', value: 800 },
  { label: '徒歩15分以内 (〜1.2km)', shortLabel: '交通機関 (〜1.2km)', value: 1200 },
  { label: '徒歩20分以内 (〜1.5km)', shortLabel: '交通機関 (〜1.5km)', value: 1500 },
] as const;

/**
 * 車でないと行きにくいスポットの絞り込みプリセット一覧。
 */
export const CAR_ACCESS_PRESETS = [
  { label: '指定なし', shortLabel: '車向け', value: null },
  { label: '徒歩20分超・駅なし (1.5km〜)', shortLabel: '車向け (1.5km〜)', value: 1500 },
  { label: '車推奨 (2km〜・駅なし)', shortLabel: '車向け (2km〜)', value: 2000 },
  { label: '車必須 (3km〜・駅なし)', shortLabel: '車必須 (3km〜)', value: 3000 },
] as const;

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
    selectedCategories: [],
    selectedDecades: [],
    yearRange: null,
    selectedStatuses: [],
    includeClosedSpots: false,
    includeNonYuiSpots: false,
    minStationDistanceMeters: null,
    maxStationDistanceMeters: null,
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
  const categorySet = new Set(filter.selectedCategories);
  const decadeSet = new Set(filter.selectedDecades);
  const statusSet = new Set(filter.selectedStatuses);
  const hasExplicitClosedStatus = filter.selectedStatuses.some((status) =>
    NON_VISITABLE_STATUSES.has(status),
  );
  const results: FilteredSpotItem[] = [];

  for (const spot of spots) {
    // 0. 本人出演シーン以外（作品関連のみ）のデフォルト非表示フィルタ
    if (!filter.includeNonYuiSpots && !spot.yuiAppeared) {
      continue;
    }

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

    // 2.5. 施設カテゴリ複数選択（OR 結合）
    if (categorySet.size > 0 && !categorySet.has(spot.category)) {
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

    // 5. 営業状態フィルタ（デフォルトでは閉業・解体を除外し、明示ONまたは閉業ステータス直接選択時のみ含める）
    if (statusSet.size > 0 && !statusSet.has(spot.status)) {
      continue;
    }
    if (
      !filter.includeClosedSpots &&
      !hasExplicitClosedStatus &&
      NON_VISITABLE_STATUSES.has(spot.status)
    ) {
      continue;
    }

    // 5.5. 車アクセス向けフィルタ（最寄り駅なし、または指定距離以上離れているスポットに限定）
    if (filter.minStationDistanceMeters !== null) {
      const isFarFromStation =
        spot.nearestStation === null ||
        spot.nearestStation.distanceMeters >= filter.minStationDistanceMeters;
      if (!isFarFromStation) {
        continue;
      }
    }

    // 5.6. 交通機関（鉄道＋徒歩）向けフィルタ（最寄り鉄道駅あり、かつ指定距離以内のスポットに限定）
    if (filter.maxStationDistanceMeters !== null) {
      const isTransitAccessible =
        spot.nearestStation !== null &&
        spot.nearestStation.distanceMeters <= filter.maxStationDistanceMeters;
      if (!isTransitAccessible) {
        continue;
      }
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
  if (filter.selectedCategories.length > 0) {
    count += 1;
  }
  if (filter.selectedDecades.length > 0 || filter.yearRange !== null) {
    count += 1;
  }
  if (filter.selectedStatuses.length > 0 || filter.includeClosedSpots) {
    count += 1;
  }
  if (filter.includeNonYuiSpots) {
    count += 1;
  }
  if (filter.minStationDistanceMeters !== null || filter.maxStationDistanceMeters !== null) {
    count += 1;
  }
  if (filter.origin !== null) {
    count += 1;
  }
  return count;
}

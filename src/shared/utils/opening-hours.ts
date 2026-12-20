import OpeningHours from 'opening_hours';
import { type BusinessStatus, getBusinessStatusLabel } from '../schema/spot-schema.js';
import type { CompiledOpeningHours } from '../types/spot-index.js';

export type SpotBadgeColor = 'success' | 'primary' | 'warning' | 'default' | 'error';

export interface SpotHoursBadgeInfo {
  /** チップに表示するテキスト（営業時間登録済みの現役店舗は営業時間を直接表示） */
  readonly label: string;
  /** 開店中（緑）・営業時間外（灰）・閉業（赤）・常設（青）等を識別する色 */
  readonly color: SpotBadgeColor;
  readonly variant: 'filled' | 'outlined';
  /** リアルタイム判定結果 */
  readonly liveState: 'open' | 'closed' | 'unknown-hours' | 'static';
  /** ツールチップ・スクリーンリーダー向けの分かりやすい状態説明 */
  readonly ariaLabel: string;
}

const DAY_MAP: Readonly<Record<string, string>> = {
  Mo: '月',
  Tu: '火',
  We: '水',
  Th: '木',
  Fr: '金',
  Sa: '土',
  Su: '日',
  PH: '祝',
};

/**
 * OSM opening_hours 文字列を画面チップで見やすい簡潔な日本語テキストへ整形する。
 */
export function formatOsmOpeningHoursToJapanese(rawOsm: string): string {
  const trimmed = rawOsm.trim();
  if (trimmed === '24/7') {
    return '24時間営業';
  }
  const normalized = trimmed
    .replace(/\bMo-Su\s*/g, '')
    .replace(/\bMo-Fr\b/g, '平日')
    .replace(/\bSa-Su\b/g, '土日')
    .replace(/\bSa,Su\b/g, '土日')
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (m) => DAY_MAP[m] ?? m)
    .replace(/\boff\b/gi, '休')
    .replace(/(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/g, '$1〜$2')
    .replace(/;\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();

  return normalized.length > 0 ? normalized : trimmed;
}

/**
 * OSM opening_hours 構文を評価し、指定時刻に営業中かどうかを返す。
 * パース不能な表記の場合は安全に null を返す。
 */
export function evaluateOsmOpeningHours(osmValue: string, now: Date = new Date()): boolean | null {
  try {
    const parser = new OpeningHours(osmValue, null);
    return parser.getState(now);
  } catch {
    return null;
  }
}

/**
 * スポットの存続ステータスおよび営業時間データから、
 * チップのラベル（営業時間表記）と色（現在開店中か営業時間外か）を決定する。
 * 「閉店」という紛らわしいラベルを使わず、営業時間ラベル＋色分けで直感的に判別できるようにする。
 */
export function resolveSpotHoursBadge(
  spot: {
    readonly status: BusinessStatus;
    readonly openingHours: CompiledOpeningHours | null;
  },
  now: Date = new Date(),
): SpotHoursBadgeInfo {
  if (spot.status === '閉業' || spot.status === '解体・現存せず') {
    const label = getBusinessStatusLabel(spot.status);
    return {
      label,
      color: 'error',
      variant: 'filled',
      liveState: 'static',
      ariaLabel: label,
    };
  }

  if (spot.status === '休業中') {
    return {
      label: '休業中',
      color: 'warning',
      variant: 'filled',
      liveState: 'static',
      ariaLabel: '休業中',
    };
  }

  if (spot.status === '常設施設・屋外') {
    return {
      label: '常設施設・屋外',
      color: 'primary',
      variant: 'filled',
      liveState: 'static',
      ariaLabel: '常設施設・屋外',
    };
  }

  if (spot.status === '不明') {
    return {
      label: '営業状況不明',
      color: 'default',
      variant: 'outlined',
      liveState: 'static',
      ariaLabel: '営業状況不明',
    };
  }

  // status === '営業中' の場合：営業時間データがあれば現在時刻でリアルタイム色判定する
  if (spot.openingHours) {
    const label = spot.openingHours.displayText;
    const isOpenNow = spot.openingHours.osm
      ? evaluateOsmOpeningHours(spot.openingHours.osm, now)
      : null;

    if (isOpenNow === true) {
      return {
        label,
        color: 'success',
        variant: 'filled',
        liveState: 'open',
        ariaLabel: `現在営業中（${label}）`,
      };
    }

    if (isOpenNow === false) {
      return {
        label,
        color: 'default',
        variant: 'filled',
        liveState: 'closed',
        ariaLabel: `現在は営業時間外（${label}）`,
      };
    }

    // 表示テキストのみあり・機械判定不可の場合は枠線緑で営業時間を表示
    return {
      label,
      color: 'success',
      variant: 'outlined',
      liveState: 'unknown-hours',
      ariaLabel: `営業中（${label}）`,
    };
  }

  // 存続確認済みだが営業時間データが未登録の店舗
  return {
    label: '営業中（時間未登録）',
    color: 'success',
    variant: 'outlined',
    liveState: 'unknown-hours',
    ariaLabel: '営業中（営業時間未登録）',
  };
}

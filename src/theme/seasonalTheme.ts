/**
 * 日本時間（JST）に基づく季節イベント・記念日判定ユーティリティ。
 * 閲覧者の端末タイムゾーンに依存せず、Asia/Tokyo 基準で各種イベントを自動判定する。
 *
 * 対応イベント（JST）:
 * - new-year: 1月1日〜1月3日（お正月）
 * - sakura: 3月25日〜4月10日（春・桜シーズン）
 * - yui-birthday: 6月11日（新垣結衣さん誕生日）
 * - tanabata: 7月7日（七夕）
 * - halloween: 10月29日〜10月31日（ハロウィン）
 * - christmas-eve: 12月24日（クリスマスイブ）
 * - christmas-day: 12月25日（クリスマス）
 */

export type SeasonalEvent =
  | 'none'
  | 'new-year'
  | 'sakura'
  | 'yui-birthday'
  | 'tanabata'
  | 'halloween'
  | 'christmas-eve'
  | 'christmas-day';

export type SeasonalThemeId = Exclude<SeasonalEvent, 'none'>;

export interface SeasonalMapPalette {
  readonly clusterSmall: string;
  readonly clusterMedium: string;
  readonly clusterLarge: string;
  readonly pinDefault: string;
  readonly pinPaused: string;
  readonly pinSelected: string;
  readonly pinClosed: string;
  readonly originFill: string;
  readonly placeOrigin: string;
}

export interface SeasonalVisualSpec {
  readonly id: SeasonalThemeId;
  readonly borderAccent: string;
  readonly garlandGradient: string;
  readonly greeting: string;
  readonly snackbarBg: string;
  readonly snackbarColor: string;
  readonly snackbarBorder: string;
  readonly mapPalette: SeasonalMapPalette;
}

/** イベントごとの配色・ガーランド・挨拶文・地図ピン配色を一元管理する */
export const SEASONAL_VISUAL_SPECS: Readonly<Record<SeasonalThemeId, SeasonalVisualSpec>> = {
  'new-year': {
    id: 'new-year',
    borderAccent: 'rgba(194, 155, 69, 0.58)',
    garlandGradient:
      'linear-gradient(90deg, rgba(158,42,43,0) 0%, #9e2a2b 20%, #f5efe0 50%, #c29b45 80%, rgba(194,155,69,0) 100%)',
    greeting: 'あけましておめでとうございます！本年も Yui’s Map をよろしくお願いします',
    snackbarBg: '#9e2a2b',
    snackbarColor: '#fcfaf4',
    snackbarBorder: 'rgba(218, 184, 102, 0.75)',
    mapPalette: {
      clusterSmall: '#2d3f54',
      clusterMedium: '#c29b45',
      clusterLarge: '#9e2a2b',
      pinDefault: '#9e2a2b',
      pinPaused: '#c29b45',
      pinSelected: '#2d3f54',
      pinClosed: '#7d756d',
      originFill: '#9e2a2b',
      placeOrigin: '#2d3f54',
    },
  },
  sakura: {
    id: 'sakura',
    borderAccent: 'rgba(212, 134, 156, 0.55)',
    garlandGradient:
      'linear-gradient(90deg, rgba(212,134,156,0) 0%, #e5a3b5 22%, #f8e4ea 50%, #7ea986 80%, rgba(126,169,134,0) 100%)',
    greeting: '春の桜シーズン仕様でお届けしています。お花見がてら聖地巡礼をどうぞ',
    snackbarBg: '#b85c77',
    snackbarColor: '#fffafd',
    snackbarBorder: 'rgba(247, 210, 222, 0.85)',
    mapPalette: {
      clusterSmall: '#568560',
      clusterMedium: '#c9a66b',
      clusterLarge: '#c46883',
      pinDefault: '#c46883',
      pinPaused: '#c9a66b',
      pinSelected: '#568560',
      pinClosed: '#8a7f83',
      originFill: '#c46883',
      placeOrigin: '#568560',
    },
  },
  'yui-birthday': {
    id: 'yui-birthday',
    borderAccent: 'rgba(201, 164, 76, 0.6)',
    garlandGradient:
      'linear-gradient(90deg, rgba(30,130,145,0) 0%, #1e8291 20%, #e6c675 50%, #de7467 80%, rgba(222,116,103,0) 100%)',
    greeting: 'Happy Birthday! 今日は新垣結衣さんのお誕生日です',
    snackbarBg: '#1e8291',
    snackbarColor: '#ffffff',
    snackbarBorder: 'rgba(230, 198, 117, 0.8)',
    mapPalette: {
      clusterSmall: '#1e8291',
      clusterMedium: '#c9a44c',
      clusterLarge: '#de7467',
      pinDefault: '#de7467',
      pinPaused: '#c9a44c',
      pinSelected: '#1e8291',
      pinClosed: '#788488',
      originFill: '#1e8291',
      placeOrigin: '#1e8291',
    },
  },
  tanabata: {
    id: 'tanabata',
    borderAccent: 'rgba(196, 163, 81, 0.55)',
    garlandGradient:
      'linear-gradient(90deg, rgba(42,72,117,0) 0%, #2a4875 20%, #dec47a 50%, #35755a 80%, rgba(53,117,90,0) 100%)',
    greeting: '七夕仕様でお届けしています。星に願いを込めて聖地巡礼をどうぞ',
    snackbarBg: '#2a4875',
    snackbarColor: '#f7f9fc',
    snackbarBorder: 'rgba(222, 196, 122, 0.72)',
    mapPalette: {
      clusterSmall: '#35755a',
      clusterMedium: '#c4a351',
      clusterLarge: '#2a4875',
      pinDefault: '#2a4875',
      pinPaused: '#c4a351',
      pinSelected: '#35755a',
      pinClosed: '#717882',
      originFill: '#2a4875',
      placeOrigin: '#35755a',
    },
  },
  halloween: {
    id: 'halloween',
    borderAccent: 'rgba(201, 106, 40, 0.55)',
    garlandGradient:
      'linear-gradient(90deg, rgba(93,62,120,0) 0%, #5d3e78 20%, #d4af5f 50%, #c96a28 80%, rgba(201,106,40,0) 100%)',
    greeting: 'Happy Halloween! 聖地巡礼マップもハロウィン仕様でお届けしています',
    snackbarBg: '#5d3e78',
    snackbarColor: '#fffaf5',
    snackbarBorder: 'rgba(224, 152, 86, 0.75)',
    mapPalette: {
      clusterSmall: '#5d3e78',
      clusterMedium: '#b89140',
      clusterLarge: '#c96a28',
      pinDefault: '#c96a28',
      pinPaused: '#b89140',
      pinSelected: '#5d3e78',
      pinClosed: '#756f7a',
      originFill: '#5d3e78',
      placeOrigin: '#5d3e78',
    },
  },
  'christmas-eve': {
    id: 'christmas-eve',
    borderAccent: 'rgba(212, 175, 95, 0.55)',
    garlandGradient:
      'linear-gradient(90deg, rgba(31,92,69,0) 0%, #1f5c45 18%, #d4af5f 50%, #a62c37 82%, rgba(166,44,55,0) 100%)',
    greeting: 'Merry Christmas Eve! 聖地巡礼マップもクリスマス仕様でお届けしています',
    snackbarBg: '#1f5c45',
    snackbarColor: '#fffdf9',
    snackbarBorder: 'rgba(212, 175, 95, 0.65)',
    mapPalette: {
      clusterSmall: '#1f5c45',
      clusterMedium: '#b88b3a',
      clusterLarge: '#a62c37',
      pinDefault: '#a62c37',
      pinPaused: '#b88b3a',
      pinSelected: '#1f5c45',
      pinClosed: '#78716c',
      originFill: '#1f5c45',
      placeOrigin: '#1f5c45',
    },
  },
  'christmas-day': {
    id: 'christmas-day',
    borderAccent: 'rgba(212, 175, 95, 0.55)',
    garlandGradient:
      'linear-gradient(90deg, rgba(31,92,69,0) 0%, #1f5c45 18%, #d4af5f 50%, #a62c37 82%, rgba(166,44,55,0) 100%)',
    greeting: 'Merry Christmas! 聖地巡礼マップもクリスマス仕様でお届けしています',
    snackbarBg: '#1f5c45',
    snackbarColor: '#fffdf9',
    snackbarBorder: 'rgba(212, 175, 95, 0.65)',
    mapPalette: {
      clusterSmall: '#1f5c45',
      clusterMedium: '#b88b3a',
      clusterLarge: '#a62c37',
      pinDefault: '#a62c37',
      pinPaused: '#b88b3a',
      pinSelected: '#1f5c45',
      pinClosed: '#78716c',
      originFill: '#1f5c45',
      placeOrigin: '#1f5c45',
    },
  },
};

const JST_MONTH_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

const JST_HOUR_MIN_SEC_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tokyo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// ブラウザの setTimeout 上限（約 24.8 日 = 32bit 符号付き整数 ms）を超えないよう安全上限を設ける
const MAX_TIMEOUT_MS = 2_000_000_000;

interface JstDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Date オブジェクトから日本時間（Asia/Tokyo）の年月日を取得する */
function getJstDateParts(date: Date): JstDateParts {
  const parts = JST_MONTH_DAY_FORMATTER.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? 0);
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? 0);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? 0);
  return { year, month, day };
}

/**
 * URL クエリパラメータ（?theme=...）による手動プレビュー指定を解釈する。
 * 期間外の動作確認や通常表示との見比べに利用し、未指定・不正値は null を返す。
 */
export function parseSeasonalThemeOverride(search: string): SeasonalEvent | null {
  const params = new URLSearchParams(search);
  const raw = params.get('theme')?.trim().toLowerCase();
  if (!raw) {
    return null;
  }
  switch (raw) {
    case 'new-year':
    case 'newyear':
    case 'oshogatsu':
      return 'new-year';
    case 'sakura':
    case 'spring':
    case 'hanami':
      return 'sakura';
    case 'yui-birthday':
    case 'birthday':
    case 'yui':
      return 'yui-birthday';
    case 'tanabata':
      return 'tanabata';
    case 'halloween':
      return 'halloween';
    case 'christmas-eve':
      return 'christmas-eve';
    case 'christmas':
    case 'christmas-day':
    case 'xmas':
      return 'christmas-day';
    case 'default':
    case 'normal':
    case 'off':
      return 'none';
    default:
      return null;
  }
}

/**
 * 指定日時およびクエリ文字列から、現在有効な季節イベントを返す。
 * クエリ指定がある場合はプレビューを優先し、なければ日本時間（JST）で自動判定する。
 */
export function resolveSeasonalEvent(now: Date = new Date(), search = ''): SeasonalEvent {
  const override = parseSeasonalThemeOverride(search);
  if (override !== null) {
    return override;
  }

  const { month, day } = getJstDateParts(now);
  if (month === 1 && day >= 1 && day <= 3) {
    return 'new-year';
  }
  if ((month === 3 && day >= 25) || (month === 4 && day <= 10)) {
    return 'sakura';
  }
  if (month === 6 && day === 11) {
    return 'yui-birthday';
  }
  if (month === 7 && day === 7) {
    return 'tanabata';
  }
  if (month === 10 && day >= 29 && day <= 31) {
    return 'halloween';
  }
  if (month === 12 && day === 24) {
    return 'christmas-eve';
  }
  if (month === 12 && day === 25) {
    return 'christmas-day';
  }
  return 'none';
}

/** 指定イベントがクリスマス仕様かどうかを判定する（互換維持用） */
export function isChristmasEvent(event: SeasonalEvent): boolean {
  return event === 'christmas-eve' || event === 'christmas-day';
}

/** イベントに対応するビジュアル定義を返す（通常時は null） */
export function getSeasonalVisualSpec(event: SeasonalEvent): SeasonalVisualSpec | null {
  if (event === 'none') {
    return null;
  }
  return SEASONAL_VISUAL_SPECS[event];
}

/** 季節イベント期間中の初回表示時に出す挨拶メッセージを返す（通常時は null） */
export function getSeasonalGreetingMessage(event: SeasonalEvent): string | null {
  return getSeasonalVisualSpec(event)?.greeting ?? null;
}

/** クリスマス期間中の初回表示時に出す挨拶メッセージを返す（互換維持用） */
export function getChristmasGreetingMessage(event: SeasonalEvent): string | null {
  return isChristmasEvent(event) ? getSeasonalGreetingMessage(event) : null;
}

/**
 * 次の日本時間 00:00:00（日付またぎ）までの待機ミリ秒を計算する。
 * アプリを開きっぱなしで日付を跨いだ際に自動でテーマを切り替えるために使う。
 */
export function getMsUntilNextJstMidnight(now: Date = new Date()): number {
  const { year, month, day } = getJstDateParts(now);
  const nextMidnightUtcMs = Date.UTC(year, month - 1, day + 1, 0, 0, 0) - JST_OFFSET_MS;
  const remaining = nextMidnightUtcMs - now.getTime();
  // 万一クロックずれ等で 0 以下になった場合でも無限ループしないよう最低 1 秒、上限は setTimeout 安全値に収める
  if (remaining <= 0) {
    const timeParts = JST_HOUR_MIN_SEC_FORMATTER.formatToParts(now);
    const hour = Number(timeParts.find((p) => p.type === 'hour')?.value ?? 0);
    const minute = Number(timeParts.find((p) => p.type === 'minute')?.value ?? 0);
    const second = Number(timeParts.find((p) => p.type === 'second')?.value ?? 0);
    const elapsedMs = (hour * 3600 + minute * 60 + second) * 1000;
    return Math.min(Math.max(DAY_MS - elapsedMs, 1000), MAX_TIMEOUT_MS);
  }
  return Math.min(remaining + 250, MAX_TIMEOUT_MS);
}

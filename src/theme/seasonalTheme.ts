/**
 * 日本時間（JST）に基づく季節イベント判定ユーティリティ。
 * 閲覧者の端末タイムゾーンに依存せず、毎年 12月24日 00:00 〜 12月25日 23:59（Asia/Tokyo）を
 * クリスマスイブ／クリスマスとして判定する。
 */

export type SeasonalEvent = 'none' | 'christmas-eve' | 'christmas-day';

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
  if (raw === 'christmas-eve') {
    return 'christmas-eve';
  }
  if (raw === 'christmas' || raw === 'christmas-day' || raw === 'xmas') {
    return 'christmas-day';
  }
  if (raw === 'default' || raw === 'normal' || raw === 'off') {
    return 'none';
  }
  return null;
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
  if (month === 12 && day === 24) {
    return 'christmas-eve';
  }
  if (month === 12 && day === 25) {
    return 'christmas-day';
  }
  return 'none';
}

/** 指定の季節イベントがクリスマス仕様かどうかを判定する */
export function isChristmasEvent(event: SeasonalEvent): boolean {
  return event === 'christmas-eve' || event === 'christmas-day';
}

/**
 * クリスマス期間中の初回表示時に出す控えめな挨拶メッセージを返す。
 * 非クリスマス期間では null を返す。
 */
export function getChristmasGreetingMessage(event: SeasonalEvent): string | null {
  if (event === 'christmas-eve') {
    return 'Merry Christmas Eve! ';
  }
  if (event === 'christmas-day') {
    return 'Merry Christmas! ';
  }
  return null;
}

/**
 * 次の日本時間 00:00:00（日付またぎ）までの待機ミリ秒を計算する。
 * アプリを開きっぱなしで 12/23→12/24 や 12/25→12/26 を跨いだ際に自動でテーマを切り替えるために使う。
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

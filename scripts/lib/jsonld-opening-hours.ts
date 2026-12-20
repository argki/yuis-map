import {
  evaluateOsmOpeningHours,
  formatOsmOpeningHoursToJapanese,
} from '../../src/shared/utils/opening-hours.js';

/**
 * 公式サイト由来の JSON-LD 抽出から除外する第三者プラットフォーム・SNS・まとめサイトのホスト一覧。
 * まとめページや記事一覧ページの JSON-LD を店舗営業時間と誤認するリスクを防ぐために使用する。
 */
const NON_OFFICIAL_HOST_PATTERNS: readonly RegExp[] = [
  /(^|\.)loca\.ash\.jp$/i,
  /(^|\.)wikipedia\.org$/i,
  /(^|\.)tabelog\.com$/i,
  /(^|\.)retty\.me$/i,
  /(^|\.)gnavi\.co\.jp$/i,
  /(^|\.)hotpepper\.jp$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)ameblo\.jp$/i,
  /(^|\.)note\.com$/i,
  /(^|\.)hatenablog\.(com|jp)$/i,
  /(^|\.)livedoor\.jp$/i,
  /(^|\.)rakuten\.co\.jp$/i,
  /(^|\.)jalan\.net$/i,
  /(^|\.)google\.(com|co\.jp)$/i,
];

const SCHEMA_DAY_TO_OSM: Readonly<Record<string, string>> = {
  monday: 'Mo',
  mon: 'Mo',
  mo: 'Mo',
  tuesday: 'Tu',
  tue: 'Tu',
  tu: 'Tu',
  wednesday: 'We',
  wed: 'We',
  we: 'We',
  thursday: 'Th',
  thu: 'Th',
  th: 'Th',
  friday: 'Fr',
  fri: 'Fr',
  fr: 'Fr',
  saturday: 'Sa',
  sat: 'Sa',
  sa: 'Sa',
  sunday: 'Su',
  sun: 'Su',
  su: 'Su',
  publicholidays: 'PH',
  publicholiday: 'PH',
  ph: 'PH',
};

const DAY_ORDER = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su', 'PH'] as const;

export interface ExtractedJsonLdOpeningHours {
  readonly osmHours: string;
  readonly displayText: string;
  readonly sourceType: 'openingHours' | 'openingHoursSpecification';
}

/**
 * 指定 URL が公式サイト JSON-LD 抽出の対象として適しているか判定する。
 */
export function isOfficialJsonLdCandidateUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return !NON_OFFICIAL_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname));
  } catch {
    return false;
  }
}

/**
 * 時刻表現（例: "9:00", "09:00:00", "21:30"）を OSM の HH:MM 形式へ正規化する。
 */
function normalizeTimeToHHMM(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) {
    return null;
  }
  const hour = Number.parseInt(match[1] ?? '', 10);
  const minute = Number.parseInt(match[2] ?? '', 10);
  if (
    Number.isNaN(hour) ||
    Number.isNaN(minute) ||
    hour < 0 ||
    hour > 29 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Schema.org の dayOfWeek 値（例: "https://schema.org/Monday", "Monday", ["Mo", "Tu"]）を OSM 曜日配列へ正規化する。
 */
function normalizeSchemaDays(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw : raw !== undefined && raw !== null ? [raw] : [];
  const days = new Set<string>();
  for (const item of items) {
    if (typeof item !== 'string') {
      continue;
    }
    const lastSegment = item.trim().split('/').pop() ?? item.trim();
    const cleaned = lastSegment.replace(/[^a-zA-Z]/g, '').toLowerCase();
    const mapped = SCHEMA_DAY_TO_OSM[cleaned];
    if (mapped) {
      days.add(mapped);
    }
  }
  return DAY_ORDER.filter((day) => days.has(day));
}

/**
 * 連続する曜日を簡潔な OSM 範囲表記（例: Mo,Tu,We,Th,Fr -> Mo-Fr）へ圧縮する。
 */
function compressOsmDayList(days: readonly string[]): string {
  const weekDays = days.filter((d) => d !== 'PH');
  const hasPh = days.includes('PH');
  const weekOrder = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const indices = weekDays
    .map((d) => weekOrder.indexOf(d))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);

  const tokens: string[] = [];
  let i = 0;
  while (i < indices.length) {
    const start = indices[i];
    if (start === undefined) {
      break;
    }
    let end = start;
    while (i + 1 < indices.length && indices[i + 1] === end + 1) {
      const nextVal = indices[i + 1];
      if (nextVal === undefined) {
        break;
      }
      end = nextVal;
      i += 1;
    }
    const startLabel = weekOrder[start];
    const endLabel = weekOrder[end];
    if (!startLabel || !endLabel) {
      i += 1;
      continue;
    }
    if (end - start >= 2) {
      tokens.push(`${startLabel}-${endLabel}`);
    } else if (end - start === 1) {
      tokens.push(`${startLabel},${endLabel}`);
    } else {
      tokens.push(startLabel);
    }
    i += 1;
  }

  if (hasPh) {
    tokens.push('PH');
  }
  return tokens.join(',');
}

/**
 * Schema.org の openingHoursSpecification 配列または単体オブジェクトから OSM 形式を組み立てる。
 */
function buildOsmFromSpecifications(rawSpec: unknown): string | null {
  const specs = Array.isArray(rawSpec)
    ? rawSpec
    : rawSpec && typeof rawSpec === 'object'
      ? [rawSpec]
      : [];
  if (specs.length === 0) {
    return null;
  }

  // 曜日ごとに時間帯リストを集約する（同一曜日のランチ・ディナー中休み等に対応）
  const dayRanges = new Map<string, Set<string>>();
  for (const spec of specs) {
    if (!spec || typeof spec !== 'object') {
      continue;
    }
    const obj = spec as Record<string, unknown>;
    const opens = normalizeTimeToHHMM(obj.opens);
    const closes = normalizeTimeToHHMM(obj.closes);
    if (!opens || !closes || opens === closes) {
      continue;
    }
    const days = normalizeSchemaDays(obj.dayOfWeek);
    const targetDays = days.length > 0 ? days : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const range = `${opens}-${closes}`;
    for (const day of targetDays) {
      const set = dayRanges.get(day) ?? new Set<string>();
      set.add(range);
      dayRanges.set(day, set);
    }
  }

  if (dayRanges.size === 0) {
    return null;
  }

  // 同じ営業時間帯を持つ曜日をグループ化する
  const rangesToDays = new Map<string, string[]>();
  for (const day of DAY_ORDER) {
    const set = dayRanges.get(day);
    if (!set || set.size === 0) {
      continue;
    }
    const key = Array.from(set).sort().join(',');
    const list = rangesToDays.get(key) ?? [];
    list.push(day);
    rangesToDays.set(key, list);
  }

  const parts: string[] = [];
  for (const [rangesKey, days] of rangesToDays.entries()) {
    const dayExpr = compressOsmDayList(days);
    parts.push(`${dayExpr} ${rangesKey}`);
  }

  // 24時間毎日営業の正規化
  if (
    parts.length === 1 &&
    (parts[0] === 'Mo-Su 00:00-23:59' || parts[0] === 'Mo-Su 00:00-24:00')
  ) {
    return '24/7';
  }

  const candidate = parts.join('; ');
  return evaluateOsmOpeningHours(candidate) !== null ? candidate : null;
}

/**
 * Schema.org の openingHours 文字列・配列（例: ["Mo-Fr 11:00-21:00", "Sa-Su 10:00-20:00"]）を OSM 形式へ正規化する。
 */
function buildOsmFromOpeningHoursField(raw: unknown): string | null {
  const entries = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const cleaned = entries
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim().replace(/\s+/g, ' '))
    .filter((v) => v.length > 0);
  if (cleaned.length === 0) {
    return null;
  }

  const joined = cleaned.join('; ');
  if (evaluateOsmOpeningHours(joined) !== null) {
    return joined;
  }

  // 曜日省略の "11:00-21:00" 形式なら "Mo-Su 11:00-21:00" として再検証する
  const single = cleaned[0];
  if (cleaned.length === 1 && single && /^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$/.test(single)) {
    const withDays = `Mo-Su ${single.replace(/\s+/g, '')}`;
    if (evaluateOsmOpeningHours(withDays) !== null) {
      return withDays;
    }
  }
  return null;
}

/**
 * JSON-LD のツリー（@graph やネスト含む）を再帰走査して営業時間候補を収集する。
 */
function collectJsonLdNodes(node: unknown, out: Record<string, unknown>[]): void {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonLdNodes(item, out);
    }
    return;
  }
  const record = node as Record<string, unknown>;
  out.push(record);
  if (Array.isArray(record['@graph'])) {
    collectJsonLdNodes(record['@graph'], out);
  }
  for (const key of ['mainEntity', 'department', 'location', 'subOrganization']) {
    if (record[key]) {
      collectJsonLdNodes(record[key], out);
    }
  }
}

/**
 * HTML 文字列から JSON-LD の構造化営業時間を抽出し、OSM 形式・日本語表示テキストを返す。
 * 構文パース（opening_hours）を通過しない曖昧な値は安全に null を返す。
 */
export function extractOpeningHoursFromHtmlJsonLd(
  html: string,
): ExtractedJsonLdOpeningHours | null {
  const scriptRegex =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const nodes: Record<string, unknown>[] = [];

  for (const match of html.matchAll(scriptRegex)) {
    const rawJson = match[1]?.trim();
    if (!rawJson) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(rawJson);
      collectJsonLdNodes(parsed, nodes);
    } catch {
      // 不正な JSON-LD ブロックは無視して後続ブロックを検査する
    }
  }

  // openingHoursSpecification は構造化精度が高いため優先し、無ければ openingHours を試す
  for (const node of nodes) {
    if (node.openingHoursSpecification) {
      const osmHours = buildOsmFromSpecifications(node.openingHoursSpecification);
      if (osmHours) {
        return {
          osmHours,
          displayText: formatOsmOpeningHoursToJapanese(osmHours),
          sourceType: 'openingHoursSpecification',
        };
      }
    }
  }

  for (const node of nodes) {
    if (node.openingHours) {
      const osmHours = buildOsmFromOpeningHoursField(node.openingHours);
      if (osmHours) {
        return {
          osmHours,
          displayText: formatOsmOpeningHoursToJapanese(osmHours),
          sourceType: 'openingHours',
        };
      }
    }
  }

  return null;
}

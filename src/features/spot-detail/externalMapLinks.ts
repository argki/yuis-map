import type { BusinessStatus, SpotCategory } from '../../shared/schema/spot-schema.js';
import type { CompiledNearestStation } from '../../shared/types/spot-index.js';

/**
 * スポット概要シートからスマホの標準地図アプリ（Google マップ / Apple マップ）へ
 * 確実に遷移するための Universal URL 生成ユーティリティ。
 */

/**
 * Google マップのプレイスカード（営業時間・口コミ・写真）を開くための最小スポット情報。
 */
export interface GoogleMapsSpotTarget {
  readonly name: string;
  readonly lat: number;
  readonly lng: number;
  readonly status: BusinessStatus;
  readonly category: SpotCategory;
  readonly prefecture: string | null;
  readonly city: string | null;
  readonly address: string | null;
  readonly nearestStation: CompiledNearestStation | null;
}

export interface GoogleMapsSpotLinkResult {
  /** メインの「Google マップ」ボタンで開く最適 URL */
  readonly url: string;
  /** 名称検索（プレイスカード表示優先）か、座標ピン表示（位置精度優先）か */
  readonly mode: 'place-search' | 'coordinates';
  /** 反対モードへの 1 タップフォールバック URL（別店舗ヒット時や閉店跡地の名称検索用） */
  readonly fallbackUrl: string;
}

const CLOSED_OR_GONE_STATUSES: ReadonlySet<BusinessStatus> = new Set(['閉業', '解体・現存せず']);

/**
 * Google マップにビジネスプロフィールが存在しにくい記述的な屋外撮影ポイント名称。
 * これらを名称検索すると別地点へズレるリスクが高いため座標ピンを優先する。
 */
const DESCRIPTIVE_OUTDOOR_NAME_PATTERN =
  /の道$|への道$|(?:北|南|東|西)側の|交差点$|歩道橋$|北詰$|南詰$|東詰$|西詰$|付近$|周辺$|沿い$|の川原|河川敷$|運河の|ガード下|踏切$|ロータリー$|階段$|の坂$|坂道$|の橋$/;

/**
 * Google マップ公式 Universal URL（座標ピン指定）。
 * Android / iOS で Google マップアプリが導入済みならネイティブ起動し、未導入時はブラウザ表示へフォールバックする。
 */
export function buildGoogleMapsSearchUrl(lat: number, lng: number): string {
  const query = encodeURIComponent(`${lat},${lng}`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/**
 * 検索精度を高めるため、スポット名から読み仮名や旧称の補足括弧を取り除いた検索語を生成する。
 */
function cleanSpotNameForSearch(rawName: string): string {
  const withoutParens = rawName
    .replace(/[（(][^）)]*(?:旧[：:]|劇中名|読み|[ぁ-んー]{3,})[^）)]*[）)]/g, '')
    .trim();
  return withoutParens.length >= 2 ? withoutParens : rawName.trim();
}

/**
 * 同名店舗・施設の曖昧さ回避のために付与する所在地ヒント文字列を優先順で選択する。
 * 名称にすでに地名が含まれている場合は重複付与を避ける。
 */
function pickLocationHint(spot: GoogleMapsSpotTarget, cleanedName: string): string | null {
  if (spot.address) {
    const cleanedAddress = spot.address.replace(/(?:付近|周辺)$/, '').trim();
    if (cleanedAddress.length > 0) {
      return cleanedAddress;
    }
  }
  const prefCity = `${spot.prefecture ?? ''}${spot.city ?? ''}`.trim();
  if (prefCity.length > 0) {
    return cleanedName.includes(prefCity) ? null : prefCity;
  }
  if (spot.nearestStation && spot.nearestStation.distanceMeters <= 3000) {
    const stationLabel = spot.nearestStation.name.endsWith('駅')
      ? spot.nearestStation.name
      : `${spot.nearestStation.name}駅`;
    return cleanedName.includes(spot.nearestStation.name) ? null : stationLabel;
  }
  return null;
}

/**
 * スポット名＋所在地ヒントによる Google マップ公式プレイス検索 URL を生成する。
 */
export function buildGoogleMapsPlaceSearchUrl(spot: GoogleMapsSpotTarget): string {
  const cleanedName = cleanSpotNameForSearch(spot.name);
  const locationHint = pickLocationHint(spot, cleanedName);
  const queryText = locationHint ? `${cleanedName} ${locationHint}` : cleanedName;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`;
}

/**
 * スポットの特性（営業状態・カテゴリ・名称・所在地ヒント）から、
 * 営業時間・口コミが表示される「名称検索 URL」と位置精度重視の「座標ピン URL」を自動選択する。
 */
export function buildGoogleMapsSpotLink(spot: GoogleMapsSpotTarget): GoogleMapsSpotLinkResult {
  const coordUrl = buildGoogleMapsSearchUrl(spot.lat, spot.lng);
  const placeUrl = buildGoogleMapsPlaceSearchUrl(spot);
  const cleanedName = cleanSpotNameForSearch(spot.name);
  const locationHint = pickLocationHint(spot, cleanedName);

  const shouldPreferCoordinates =
    CLOSED_OR_GONE_STATUSES.has(spot.status) ||
    spot.category === '街並み・道路' ||
    DESCRIPTIVE_OUTDOOR_NAME_PATTERN.test(spot.name) ||
    (locationHint === null && cleanedName.length <= 5);

  if (shouldPreferCoordinates) {
    return {
      url: coordUrl,
      mode: 'coordinates',
      fallbackUrl: placeUrl,
    };
  }

  return {
    url: placeUrl,
    mode: 'place-search',
    fallbackUrl: coordUrl,
  };
}

/**
 * Google マップ公式 Universal URL（ルート案内）。
 * 撮影地点・閉店跡地へ誤差なく到達させるため座標ベースを維持する。
 */
export function buildGoogleMapsDirectionsUrl(lat: number, lng: number): string {
  const destination = encodeURIComponent(`${lat},${lng}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

/**
 * Apple マップ公式 URL（iOS / iPadOS で標準の Apple マップアプリを直接起動）。
 */
export function buildAppleMapsUrl(lat: number, lng: number, spotName: string): string {
  const encodedName = encodeURIComponent(spotName);
  return `https://maps.apple.com/?ll=${lat},${lng}&q=${encodedName}`;
}

/**
 * 実行端末が iOS / iPadOS かどうかを判定する。
 * iPadOS 13 以降は UA に MacIntel を返すため maxTouchPoints も併せて判定する。
 */
export function isAppleMobileDevice(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) {
    return true;
  }
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

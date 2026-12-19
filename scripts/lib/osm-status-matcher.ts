import type { BusinessStatus, SpotCategory } from '../../src/shared/schema/spot-schema.js';

/**
 * Overpass API から取得した 1 地物（node / way / relation）の最小表現。
 */
export interface OsmCandidateElement {
  readonly type: 'node' | 'way' | 'relation';
  readonly id: number;
  readonly lat: number;
  readonly lng: number;
  readonly tags: Readonly<Record<string, string>>;
}

/**
 * スポットと OSM 地物の照合結果。
 */
export interface OsmStatusMatchResult {
  readonly status: BusinessStatus;
  readonly osmName: string;
  readonly osmId: string;
  readonly distanceMeters: number;
  readonly nameSimilarity: number;
  readonly matchedReason: string;
}

const CORPORATE_NOISE_PATTERN =
  /(?:株式会社|有限会社|合同会社|一般社団法人|公益財団法人|社会福祉法人|医療法人|学校法人)/g;
const PAREN_NOTE_PATTERN = /[（(][^）)]{1,20}[）)]/g;
const SYMBOL_SPACE_PATTERN = /[\s・･\-‐‑‒–—―ー'’"“”.,/\\:;!?！？&＆~〜_]/g;

/**
 * 名称比較用の正規化文字列を生成する（NFKC・小文字化・カッコ注記や記号除去）。
 */
export function normalizeNameForOsmMatch(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(CORPORATE_NOISE_PATTERN, '')
    .replace(PAREN_NOTE_PATTERN, '')
    .replace(SYMBOL_SPACE_PATTERN, '');
}

/**
 * カッコ内も含めた緩やかな正規化文字列（例: 「虎ノ門ツインビルディング（旧新日鉱ビル）」の照合用）。
 */
function normalizeNameKeepParenContent(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(CORPORATE_NOISE_PATTERN, '')
    .replace(/[（()）]/g, '')
    .replace(SYMBOL_SPACE_PATTERN, '');
}

/**
 * 2点間の直線距離（メートル）を Haversine 公式で算出する。
 */
export function computeDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const earthRadius = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 文字 bigram の Dice 係数を計算する（短い日本語・英語店舗名の表記揺れに強い）。
 */
function diceBigramSimilarity(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  if (a.length < 2 || b.length < 2) {
    return a.includes(b) || b.includes(a) ? 0.6 : 0;
  }
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const gram = a.slice(i, i + 2);
    bigramsA.set(gram, (bigramsA.get(gram) ?? 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const gram = b.slice(i, i + 2);
    const count = bigramsA.get(gram) ?? 0;
    if (count > 0) {
      intersection += 1;
      bigramsA.set(gram, count - 1);
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

/**
 * スポット名と OSM 地物名の類似度（0.0〜1.0）を計算する。
 */
export function calculateNameSimilarity(spotName: string, osmName: string): number {
  const normSpot = normalizeNameForOsmMatch(spotName);
  const normOsm = normalizeNameForOsmMatch(osmName);
  if (!normSpot || !normOsm) {
    return 0;
  }
  if (normSpot === normOsm) {
    return 1.0;
  }

  const normSpotFull = normalizeNameKeepParenContent(spotName);
  const normOsmFull = normalizeNameKeepParenContent(osmName);
  if (normSpotFull === normOsmFull) {
    return 0.98;
  }

  // 一方がもう一方を含む場合（例: 支店名付き vs 本体名、建物名付き vs 店舗名）
  const shorter = normSpot.length <= normOsm.length ? normSpot : normOsm;
  const longer = normSpot.length <= normOsm.length ? normOsm : normSpot;
  if (shorter.length >= 3 && longer.includes(shorter)) {
    const ratio = shorter.length / longer.length;
    return Number((0.75 + 0.2 * ratio).toFixed(3));
  }

  return Number(diceBigramSimilarity(normSpot, normOsm).toFixed(3));
}

const COMMERCIAL_AMENITIES = new Set([
  'restaurant',
  'cafe',
  'bar',
  'pub',
  'fast_food',
  'food_court',
  'biergarten',
  'ice_cream',
  'cinema',
  'nightclub',
  'karaoke_box',
  'bank',
  'pharmacy',
  'fuel',
  'car_rental',
  'car_wash',
  'clinic',
  'dentist',
  'veterinary',
  'marketplace',
  'gambling',
  'casino',
  'sauna',
  'public_bath',
  'love_hotel',
]);

const COMMERCIAL_TOURISM = new Set([
  'hotel',
  'motel',
  'guest_house',
  'hostel',
  'chalet',
  'apartment',
  'resort',
  'theme_park',
  'aquarium',
  'zoo',
]);

const COMMERCIAL_LEISURE = new Set([
  'bowling_alley',
  'amusement_arcade',
  'fitness_centre',
  'sports_centre',
  'golf_course',
  'water_park',
  'ice_rink',
  'escape_game',
  'adult_gaming_centre',
  'miniature_golf',
]);

const PERMANENT_AMENITIES = new Set([
  'hospital',
  'university',
  'college',
  'school',
  'kindergarten',
  'townhall',
  'courthouse',
  'police',
  'fire_station',
  'library',
  'community_centre',
  'arts_centre',
  'theatre',
  'public_building',
  'post_office',
  'place_of_worship',
  'grave_yard',
  'bus_station',
  'parking',
  'ferry_terminal',
  'social_facility',
  'research_institute',
  'events_venue',
  'conference_centre',
  'exhibition_centre',
  'studio',
  'planetarium',
  'prison',
  'embassy',
]);

const PERMANENT_LEISURE = new Set([
  'park',
  'garden',
  'stadium',
  'pitch',
  'track',
  'playground',
  'nature_reserve',
  'beach_resort',
  'marina',
  'slipway',
  'fishing',
  'common',
  'recreation_ground',
  'horse_riding',
  'raceway',
  'swimming_area',
]);

const PERMANENT_TOURISM = new Set([
  'museum',
  'gallery',
  'attraction',
  'viewpoint',
  'artwork',
  'picnic_site',
  'camp_site',
]);

/**
 * OSM タグとスポットカテゴリから、現存・営業状態ステータスを分類する。
 */
export function classifyOsmTagsToStatus(
  tags: Readonly<Record<string, string>>,
  spotCategory: SpotCategory,
): { readonly status: BusinessStatus; readonly reason: string } | null {
  const keys = Object.keys(tags);

  // 1. 明確な解体・現存せずライフサイクルプレフィックス
  if (
    keys.some(
      (k) => k.startsWith('demolished:') || k.startsWith('razed:') || k.startsWith('removed:'),
    ) ||
    tags.building === 'demolished' ||
    tags.building === 'ruins'
  ) {
    return { status: '解体・現存せず', reason: 'OSM解体タグ確認' };
  }

  // 2. 明確な閉店・閉業ライフサイクルプレフィックス
  if (
    keys.some((k) => k.startsWith('disused:') || k.startsWith('was:') || k.startsWith('abandoned:'))
  ) {
    const isShopLike =
      'disused:shop' in tags ||
      'was:shop' in tags ||
      'abandoned:shop' in tags ||
      spotCategory === '飲食店' ||
      COMMERCIAL_AMENITIES.has(tags['disused:amenity'] ?? '') ||
      COMMERCIAL_AMENITIES.has(tags['was:amenity'] ?? '');
    return {
      status: isShopLike ? '閉店' : '閉業',
      reason: 'OSM営業終了タグ確認',
    };
  }

  // 3. 商業店舗・飲食・宿泊施設などの現役稼働
  if (tags.shop && tags.shop !== 'vacant' && tags.shop !== 'no') {
    return { status: '開店中', reason: `OSM掲載(shop=${tags.shop})` };
  }
  if (tags.amenity && COMMERCIAL_AMENITIES.has(tags.amenity)) {
    return { status: '開店中', reason: `OSM掲載(amenity=${tags.amenity})` };
  }
  if (tags.tourism && COMMERCIAL_TOURISM.has(tags.tourism)) {
    return { status: '開店中', reason: `OSM掲載(tourism=${tags.tourism})` };
  }
  if (tags.leisure && COMMERCIAL_LEISURE.has(tags.leisure)) {
    return { status: '開店中', reason: `OSM掲載(leisure=${tags.leisure})` };
  }

  // 4. 公共・医療・教育・文化・屋外常設施設
  if (tags.amenity && PERMANENT_AMENITIES.has(tags.amenity)) {
    return { status: '常設施設・屋外', reason: `OSM掲載(amenity=${tags.amenity})` };
  }
  if (tags.leisure && PERMANENT_LEISURE.has(tags.leisure)) {
    return { status: '常設施設・屋外', reason: `OSM掲載(leisure=${tags.leisure})` };
  }
  if (tags.tourism && PERMANENT_TOURISM.has(tags.tourism)) {
    return { status: '常設施設・屋外', reason: `OSM掲載(tourism=${tags.tourism})` };
  }
  if (
    tags.historic ||
    tags.natural ||
    tags.highway ||
    tags.railway ||
    tags.public_transport ||
    tags.aeroway ||
    tags.man_made ||
    tags.waterway ||
    tags.place ||
    tags.landuse === 'recreation_ground' ||
    tags.landuse === 'cemetery' ||
    tags.landuse === 'military' ||
    tags.landuse === 'harbour' ||
    tags.landuse === 'industrial' ||
    tags.landuse === 'commercial' ||
    tags.landuse === 'retail'
  ) {
    if (tags.landuse === 'retail' || spotCategory === '商業施設') {
      return { status: '開店中', reason: 'OSM商業施設掲載' };
    }
    return { status: '常設施設・屋外', reason: 'OSM常設地物掲載' };
  }

  // 5. 建物・オフィス（名称が一致した現存ビル・マンション・商業ビル）
  if (tags.office || tags.building) {
    if (
      tags.building === 'commercial' ||
      tags.building === 'retail' ||
      tags.building === 'hotel' ||
      spotCategory === '飲食店' ||
      spotCategory === '商業施設' ||
      spotCategory === '宿泊施設'
    ) {
      return { status: '開店中', reason: `OSM建物掲載(building=${tags.building ?? 'office'})` };
    }
    return {
      status: '常設施設・屋外',
      reason: `OSM建物掲載(building=${tags.building ?? 'office'})`,
    };
  }

  // 6. その他何らかの現役名称付き地物として登録されている場合
  if (tags.name || tags['name:ja']) {
    if (spotCategory === '飲食店' || spotCategory === '商業施設' || spotCategory === '宿泊施設') {
      return { status: '開店中', reason: 'OSM名称一致確認' };
    }
    return { status: '常設施設・屋外', reason: 'OSM名称一致確認' };
  }

  return null;
}

/**
 * 1スポットに対して周辺 OSM 候補群から最も確度の高い一致地物を選択し、営業状態を判定する。
 * 誤マッチを防ぐため、距離と名称類似度の両方が基準を超えた場合のみ採用する。
 */
export function matchSpotAgainstOsmCandidates(params: {
  readonly spotName: string;
  readonly spotAliases: readonly string[];
  readonly spotLat: number;
  readonly spotLng: number;
  readonly spotCategory: SpotCategory;
  readonly candidates: readonly OsmCandidateElement[];
  readonly maxDistanceMeters?: number;
}): OsmStatusMatchResult | null {
  const maxDist = params.maxDistanceMeters ?? 160;
  const targetNames = [params.spotName, ...params.spotAliases];

  let bestMatch: (OsmStatusMatchResult & { readonly combinedScore: number }) | null = null;

  for (const candidate of params.candidates) {
    const distanceMeters = computeDistanceMeters(
      params.spotLat,
      params.spotLng,
      candidate.lat,
      candidate.lng,
    );
    if (distanceMeters > maxDist) {
      continue;
    }

    const osmNames = [
      candidate.tags['name:ja'],
      candidate.tags.name,
      candidate.tags.official_name,
      candidate.tags.alt_name,
      candidate.tags.short_name,
      candidate.tags['name:en'],
      candidate.tags.brand,
    ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

    if (osmNames.length === 0) {
      continue;
    }

    let bestSim = 0;
    let bestOsmName = osmNames[0] ?? '';

    for (const targetName of targetNames) {
      for (const osmName of osmNames) {
        const sim = calculateNameSimilarity(targetName, osmName);
        if (sim > bestSim) {
          bestSim = sim;
          bestOsmName = osmName;
        }
      }
    }

    // 距離に応じた最低類似度しきい値（近距離なら緩め、100m超は厳格に）
    const minSimilarity = distanceMeters <= 60 ? 0.58 : distanceMeters <= 120 ? 0.68 : 0.78;
    if (bestSim < minSimilarity) {
      continue;
    }

    const classified = classifyOsmTagsToStatus(candidate.tags, params.spotCategory);
    if (!classified) {
      continue;
    }

    // 距離が近く類似度が高いほど高スコア（さらに詳細タグ付きを優遇）
    const distanceFactor = Math.max(0, 1 - distanceMeters / (maxDist * 1.2));
    const tagBonus =
      candidate.tags.shop ||
      candidate.tags.amenity ||
      candidate.tags.tourism ||
      candidate.tags.leisure
        ? 0.08
        : 0;
    const combinedScore = bestSim * 0.8 + distanceFactor * 0.2 + tagBonus;

    if (!bestMatch || combinedScore > bestMatch.combinedScore) {
      bestMatch = {
        status: classified.status,
        osmName: bestOsmName,
        osmId: `${candidate.type}/${candidate.id}`,
        distanceMeters: Math.round(distanceMeters),
        nameSimilarity: bestSim,
        matchedReason: classified.reason,
        combinedScore,
      };
    }
  }

  if (!bestMatch) {
    return null;
  }

  return {
    status: bestMatch.status,
    osmName: bestMatch.osmName,
    osmId: bestMatch.osmId,
    distanceMeters: bestMatch.distanceMeters,
    nameSimilarity: bestMatch.nameSimilarity,
    matchedReason: bestMatch.matchedReason,
  };
}

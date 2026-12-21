/**
 * ドラマロケ地案内（location.la.coocan.jp）の静的 HTML テーブルを解析し、
 * ロケ地候補レコードへ構造化する純粋ユーティリティ群。
 */

export interface ParsedCoocanEntry {
  /** 劇中シーンの説明文（先頭行） */
  readonly scene: string;
  /** 抽出された施設名・場所名（住所プレフィックス除去後） */
  readonly spotName: string;
  /** 都道府県名（抽出できた場合） */
  readonly prefecture: string | null;
  /** 市区町村名（抽出できた場合） */
  readonly city: string | null;
  /** 抽出された住所文字列（ジオコーディング入力用） */
  readonly address: string | null;
  /** HTML内に「北緯,東経」が明記されていた場合の緯度 */
  readonly lat: number | null;
  /** HTML内に「北緯,東経」が明記されていた場合の経度 */
  readonly lng: number | null;
}

const PREF_PATTERN =
  /^(北海道|東京都|大阪府|京都府|(?:青森|岩手|宮城|秋田|山形|福島|茨城|栃木|群馬|埼玉|千葉|神奈川|新潟|富山|石川|福井|山梨|長野|岐阜|静岡|愛知|三重|滋賀|兵庫|奈良|和歌山|鳥取|島根|岡山|広島|山口|徳島|香川|愛媛|高知|福岡|佐賀|長崎|熊本|大分|宮崎|鹿児島|沖縄)県)/;

/**
 * 東京都23区の先頭表記（例: 「千代田区三崎町2丁目8番」「渋谷区千駄ヶ谷2丁目31番」）を検出する。
 * ドラマロケ地案内では「東京都」を省略して区名から書き始める行が多いため補完対象にする。
 */
const TOKYO_WARD_PATTERN =
  /^(千代田区|中央区|港区|新宿区|文京区|台東区|墨田区|江東区|品川区|目黒区|大田区|世田谷区|渋谷区|中野区|杉並区|豊島区|北区|荒川区|板橋区|練馬区|足立区|葛飾区|江戸川区)/;

const COORD_PATTERN = /北緯[、,]\s*東経[：:]\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)/;

/** HTML エンティティの基本的なデコードを行う */
function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/** 比較用に名称を正規化する（NFKC＋記号・空白除去＋小文字化） */
export function normalizeSpotNameForMatch(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\s・\-‐－()（）「」『』,、。．.!！?？　]/g, '')
    .toLowerCase();
}

/** 2地点間の直線距離（メートル）をハバーシン公式で算出する */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const earthRadiusMeters = 6371000;
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lng2 - lng1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 1行の所在地＋施設名テキスト（例: 「神奈川県川崎市宮前区鷺沼4丁目14番 ドレッセ鷺沼の杜」）を
 * 都道府県・市区町村・住所・施設名に分離する。
 */
export function splitAddressAndPlaceName(rawPlaceLine: string): {
  readonly prefecture: string | null;
  readonly city: string | null;
  readonly address: string | null;
  readonly spotName: string;
} {
  const trimmed = rawPlaceLine
    .replace(/^多分[、,\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 先頭が東京23区名で始まっている場合は「東京都」を補完する
  const normalizedLine =
    !PREF_PATTERN.test(trimmed) && TOKYO_WARD_PATTERN.test(trimmed) ? `東京都${trimmed}` : trimmed;

  const prefMatch = normalizedLine.match(PREF_PATTERN);
  if (!prefMatch?.[1]) {
    return {
      prefecture: null,
      city: null,
      address: null,
      spotName: trimmed,
    };
  }

  const prefecture = prefMatch[1];
  const restAfterPref = normalizedLine.slice(prefecture.length);

  // 最初の半角/全角スペースで「住所部分」と「施設名部分」を分離する
  const spaceIndex = restAfterPref.search(/[\s　]+/);
  const addressPart = spaceIndex >= 0 ? restAfterPref.slice(0, spaceIndex) : restAfterPref;
  const placePart = spaceIndex >= 0 ? restAfterPref.slice(spaceIndex).trim() : '';

  // 市区町村の抽出（政令指定都市の「○○市△△区」や「○○郡△△町」にも対応）
  const cityMatch = addressPart.match(
    /^([^\s]+?市[^\s]+?区|[^\s]+?郡[^\s]+?[町村]|[^\s]+?[市区町村])/,
  );
  const city = cityMatch?.[1] ?? null;

  const fullAddress = `${prefecture}${addressPart}`.replace(/付近$/, '').trim();

  // 施設名部分が空または「付近」「建物」「住宅」など汎用語のみの場合は住所ベースの表示名を生成
  const genericNames = new Set(['', '付近', '建物', '住宅', 'アパート', 'マンション', '道路']);
  const spotName =
    placePart.length > 0 && !genericNames.has(placePart)
      ? placePart
      : `${city ?? prefecture}${addressPart.slice((city ?? '').length)}付近`.replace(
          /付近付近$/,
          '付近',
        );

  return {
    prefecture,
    city,
    address: fullAddress,
    spotName,
  };
}

/**
 * ドラマロケ地案内の作品ページ HTML からロケ地候補をすべて抽出する。
 */
export function parseCoocanWorkHtml(html: string): ParsedCoocanEntry[] {
  const results: ParsedCoocanEntry[] = [];
  const trMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);

  for (const trMatch of trMatches) {
    const rawTr = trMatch[1] ?? '';
    const withNewlines = rawTr.replace(/<br\s*\/?>/gi, '\n');
    const plainText = decodeBasicHtmlEntities(withNewlines.replace(/<[^>]+>/g, ''));
    const lines = plainText
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line.length > 0);

    if (lines.length < 2) {
      continue;
    }

    const joined = lines.join(' ');
    // 未特定行・お知らせ行を除外する
    if (
      joined.includes('分かりません') ||
      joined.includes('情報をお持ちの方はお知らせください') ||
      joined.includes('このドラマのロケ地情報は')
    ) {
      continue;
    }

    const coordMatch = joined.match(COORD_PATTERN);
    const lat = coordMatch?.[1] ? Number.parseFloat(coordMatch[1]) : null;
    const lng = coordMatch?.[2] ? Number.parseFloat(coordMatch[2]) : null;

    // 住所を含む行（都道府県または東京23区で始まる行）を探す
    const addressLineIndex = lines.findIndex((line, idx) => {
      if (idx === 0) {
        return false;
      }
      const cleaned = line.replace(/^多分[、,\s]+/, '');
      return PREF_PATTERN.test(cleaned) || TOKYO_WARD_PATTERN.test(cleaned);
    });

    if (addressLineIndex < 0) {
      continue;
    }

    const addressLine = lines[addressLineIndex];
    if (!addressLine) {
      continue;
    }

    // 住所行より前の行はシーン説明として連結する（複数シーン併記に対応）
    const sceneLines = lines.slice(0, addressLineIndex);
    const scene = sceneLines.join(' / ');

    // 住所行の直後に「建物名・施設名」だけが別行で続くケースを補完
    const parsed = splitAddressAndPlaceName(addressLine);
    let spotName = parsed.spotName;
    const nextLine = lines[addressLineIndex + 1];
    if (
      nextLine &&
      !nextLine.startsWith('北緯') &&
      !nextLine.includes('情報を頂きました') &&
      !nextLine.includes('写真を') &&
      !nextLine.includes('外観はドラマ用に') &&
      (spotName.endsWith('付近') || spotName === parsed.address)
    ) {
      spotName = nextLine;
    }

    results.push({
      scene,
      spotName,
      prefecture: parsed.prefecture,
      city: parsed.city,
      address: parsed.address,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
    });
  }

  return results;
}

export interface ExistingSpotRef {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly lat: number;
  readonly lng: number;
}

/**
 * 候補スポットが既存スポット一覧（または既に採用済みの候補）と重複しているか判定する。
 * 座標半径 thresholdMeters 以内、または正規化名称の部分一致（4文字以上）で重複とみなす。
 */
export function findDuplicateSpot(
  candidate: { readonly spotName: string; readonly lat: number; readonly lng: number },
  existingList: readonly ExistingSpotRef[],
  thresholdMeters = 120,
): ExistingSpotRef | null {
  const normCandidate = normalizeSpotNameForMatch(candidate.spotName);

  for (const existing of existingList) {
    const dist = calculateDistanceMeters(candidate.lat, candidate.lng, existing.lat, existing.lng);
    if (dist <= thresholdMeters) {
      return existing;
    }

    if (normCandidate.length >= 4) {
      const existingNames = [existing.name, ...existing.aliases];
      for (const exName of existingNames) {
        const normEx = normalizeSpotNameForMatch(exName);
        if (
          normEx.length >= 4 &&
          (normEx.includes(normCandidate) || normCandidate.includes(normEx))
        ) {
          return existing;
        }
      }
    }
  }

  return null;
}

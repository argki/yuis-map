import type {
  BusinessStatus,
  DecadeBucket,
  OpeningHoursRecord,
  OverridesDocument,
  SpotAppearance,
  SpotCategory,
  SpotGourmetMemo,
  SpotRecord,
  SpotSource,
  SpotsDocument,
  WorkCategory,
  WorkMaster,
  WorksDocument,
} from '../../src/shared/schema/spot-schema.js';
import { SpotsDocumentSchema, WorksDocumentSchema } from '../../src/shared/schema/spot-schema.js';
import type { ImportedRawFeature } from '../adapters/import-types.js';
import {
  buildDeterministicSpotId,
  resolveDecadeBucket,
  stripHtmlToPlainText,
  uniqueNonEmptyStrings,
} from './text-normalize.js';
import { isYuiAppearedInScene } from './yui-appearance-classifier.js';

/**
 * 作品タイトルに対する検索補助用の既知略称・別名辞書。
 * ユーザーが「逃げ恥」「けもなれ」「リーガルハイ」等の通称で検索した際も確実にヒットさせる。
 */
const DEFAULT_WORK_ALIASES: Readonly<Record<string, readonly string[]>> = {
  d201610_nigehaji: ['逃げ恥', 'にげはじ'],
  e2021_nigehaji: ['逃げ恥SP', '逃げ恥新春スペシャル', 'にげはじ'],
  d201810_kemonare: ['けもなれ', 'ケモナレ'],
  d201204_legalhigh: ['リーガルハイ', 'リーハイ'],
  e2013_legalhigh: ['リーガルハイSP', 'リーガルハイ'],
  d201310_legalhigh: ['リーガル・ハイ2', 'リーガルハイ2'],
  e2014_legalhigh: ['リーガル・ハイSP', 'リーガルハイSP'],
  d201304_soratobu: ['そらとぶ', '空飛ぶ'],
  d201510_okitegami: ['今日子さん', '掟上今日子'],
  d200607_boss: ['マイボス', 'マイボスマイヒーロー'],
  d200707_papamusume: ['パパムス'],
  d200807_codeblue: ['コードブルー', 'コードブルー1'],
  e2009_codeblue: ['コードブルーSP'],
  d201001_codeblue: ['コードブルー2'],
  d201707_codeblue: ['コードブルー3'],
  e2018_codeblue: ['コードブルーSP'],
  m2018_codeblue: ['劇場版コード・ブルー', 'コードブルー映画'],
  d202008_oyabaka: ['オヤハル', '親バカ'],
  d202104_dragon: ['ドラゴン桜2'],
  t2022_kamakura: ['鎌倉殿'],
};

/**
 * 制作年表記（例: "2016年10月", "2022年"）および作品IDから時期情報を解析する。
 */
export function parseWorkPeriod(
  yearText: string | null,
  workId: string | null,
): {
  readonly startYear: number;
  readonly startMonth: number | null;
  readonly label: string;
  readonly decade: DecadeBucket;
} | null {
  if (yearText) {
    const ymMatch = yearText.match(/(\d{4})年\s*(\d{1,2})月/);
    if (ymMatch?.[1] && ymMatch[2]) {
      const startYear = Number.parseInt(ymMatch[1], 10);
      const startMonth = Number.parseInt(ymMatch[2], 10);
      return {
        startYear,
        startMonth,
        label: `${startYear}年${startMonth}月`,
        decade: resolveDecadeBucket(startYear),
      };
    }

    const yMatch = yearText.match(/(\d{4})/);
    if (yMatch?.[1]) {
      const startYear = Number.parseInt(yMatch[1], 10);
      return {
        startYear,
        startMonth: null,
        label: `${startYear}年`,
        decade: resolveDecadeBucket(startYear),
      };
    }
  }

  // 制作年テキストが無い場合は作品ID（例: d201610_nigehaji / m2018_codeblue）からフォールバック抽出
  if (workId) {
    const idYmMatch = workId.match(/^[a-z](\d{4})(\d{2})_/i);
    if (idYmMatch?.[1] && idYmMatch[2]) {
      const startYear = Number.parseInt(idYmMatch[1], 10);
      const startMonth = Number.parseInt(idYmMatch[2], 10);
      if (startMonth >= 1 && startMonth <= 12) {
        return {
          startYear,
          startMonth,
          label: `${startYear}年${startMonth}月`,
          decade: resolveDecadeBucket(startYear),
        };
      }
    }
    const idYMatch = workId.match(/^[a-z](\d{4})_/i);
    if (idYMatch?.[1]) {
      const startYear = Number.parseInt(idYMatch[1], 10);
      return {
        startYear,
        startMonth: null,
        label: `${startYear}年`,
        decade: resolveDecadeBucket(startYear),
      };
    }
  }

  return null;
}

/**
 * 作品IDに対応する既定の別名配列を返す。
 */
export function getDefaultWorkAliases(workId: string): string[] {
  const aliases = DEFAULT_WORK_ALIASES[workId];
  return aliases ? [...aliases] : [];
}

/**
 * 説明文（HTML 含む場合あり）から先頭の独自記号（◎/○/△/☆/？）と HTML をクレンジングし、
 * 本文と ※ 注釈セグメント一覧へ分解する。
 */
export function parseRawDescription(rawDescription: string): {
  readonly leadingSymbol: string | null;
  readonly cleanedText: string;
  readonly notes: readonly string[];
} {
  const plain = stripHtmlToPlainText(rawDescription);
  const symbolMatch = plain.match(/^([◎○△☆？?])\s*(.*)$/s);
  const leadingSymbol = symbolMatch?.[1] ?? null;
  const body = (symbolMatch?.[2] ?? plain).trim();

  // 全国ロケ地ガイドでは注釈・複数シーンが "※..." で区切られている
  const segments = body
    .split(/\s*※\s*/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  const notes = segments.slice(1);
  const cleanedText = body.length > 0 ? body : '説明なし';

  return {
    leadingSymbol,
    cleanedText,
    notes,
  };
}

/**
 * 営業状態の確度優先順位（同一スポットを複数作品で統合する際の優先基準）。
 * 解体・閉業・閉店などの確定的な営業終了シグナルを「不明」で上書きしないために用いる。
 */
const BUSINESS_STATUS_PRIORITY: Readonly<Record<BusinessStatus, number>> = {
  '解体・現存せず': 5,
  閉業: 4,
  休業中: 3,
  営業中: 2,
  '常設施設・屋外': 1,
  不明: 0,
};

const DEMOLISHED_PATTERN =
  /解体|取り壊|取壊|跡地|現存せず|建て替え|建替え|建替|撤去|消失|改築され|更地/;
const CLOSED_BUSINESS_PATTERN = /閉業|廃業|閉館|閉園|閉院|閉校|廃校|営業終了|サービス終了/;
const FORMER_SCHOOL_NAME_PATTERN = /^旧.+(?:高校|高等学校|中学校|小学校|学園|校舎)/;
const CLOSED_SHOP_PATTERN = /閉店(?!まで|後|時間|間際|前)/;
const SUSPENDED_PATTERN = /休業中|臨時休業|休館中|改修中/;
const STATUS_NOTE_PATTERN =
  /閉店|閉業|廃業|閉館|閉園|閉院|閉校|廃校|解体|取り壊|跡地|移転|建て替え|建替|改築|改修|休業|立入禁止|立ち入り/;
const OUTDOOR_OR_PERMANENT_PATTERN =
  /公園|緑地|広場|神社|八幡|稲荷|天満宮|神宮|大社|寺$|寺院|教会|駅$|空港|港$|埠頭|ふ頭|桟橋|海岸|海浜|海水浴場|砂浜|浜$|岬$|山$|峠$|丘$|渓谷|滝$|湖$|池$|川$|河川敷|河原$|川原$|河口(?:付近)?$|運河|橋$|橋梁$|歩道橋|歩道$|交差点|道路|通り|坂$|坂道$|の道$|沿いの道|並木|踏切|トンネル|城跡|城址|屋敷跡$|邸跡$|史跡|古墳|上陸地|祭場地$|の井戸|牧場|展望台|プロムナード|遊歩道|堤防|高台|ガード下|駅前|ロータリー|階段|駐車場|霊園|墓地|運動場|競技場|スタジアム|グラウンド$|マリーナ$|北詰$|南詰$|東詰$|西詰$|商店街$|横丁$|路地$|線路$|街道$|川テラス$|漁港|^表参道$/;

/**
 * スポット名称・説明文・注釈から初期の営業状態ステータスと補足メモを自動推定する。
 * 原本に閉店記載が無い一般店舗・商業施設は誤断定を避けるため「不明」とし、手動確認でオーバーライドする。
 */
export function inferBusinessStatus(
  spotName: string,
  cleanedDescription: string,
  notes: readonly string[],
): {
  readonly status: BusinessStatus;
  readonly statusMemo: string | null;
} {
  const combined = `${spotName} ${cleanedDescription}`;

  // 営業状態や立入制限に関する注釈ブロックを抽出
  const statusNotes = notes.filter((note) => STATUS_NOTE_PATTERN.test(note));
  const statusMemo = statusNotes.length > 0 ? statusNotes.join(' / ') : null;

  if (DEMOLISHED_PATTERN.test(combined)) {
    return { status: '解体・現存せず', statusMemo };
  }
  if (CLOSED_BUSINESS_PATTERN.test(combined) || FORMER_SCHOOL_NAME_PATTERN.test(spotName)) {
    return { status: '閉業', statusMemo };
  }
  if (CLOSED_SHOP_PATTERN.test(combined)) {
    return { status: '閉業', statusMemo };
  }
  if (SUSPENDED_PATTERN.test(combined)) {
    return { status: '休業中', statusMemo };
  }
  if (OUTDOOR_OR_PERMANENT_PATTERN.test(spotName)) {
    return { status: '常設施設・屋外', statusMemo };
  }
  return { status: '不明', statusMemo };
}

/**
 * スポット名称と説明文から施設カテゴリを自動分類する。
 */
export function inferSpotCategory(spotName: string, cleanedDescription: string): SpotCategory {
  const nameAndDesc = `${spotName} ${cleanedDescription}`;

  if (
    /カフェ|cafe|coffee|珈琲|喫茶|レストラン|食堂|居酒屋|バー|bar|寿司|鮨|ラーメン|蕎麦|そば|うどん|焼肉|焼鳥|中華|ベーカリー|パン|スイーツ|ケーキ|ダイニング|ビストロ|バル|パスタ|ピザ|酒場|料理|店$|wendy|スターバックス|マクドナルド/i.test(
      spotName,
    )
  ) {
    return '飲食店';
  }
  if (
    /駅$|空港|バスターミナル|港$|埠頭|ふ頭|桟橋|インターチェンジ|サービスエリア|パーキングエリア|踏切|モノレール/.test(
      spotName,
    )
  ) {
    return '駅・交通';
  }
  if (
    /公園|緑地|広場|海岸|海浜|砂浜|岬$|山$|峠$|丘$|湖$|池$|河川敷|牧場|庭園|植物園|動物園|森$|海岸/.test(
      spotName,
    )
  ) {
    return '公園・屋外';
  }
  if (/ホテル|旅館|宿$|リゾート|ペンション|ゲストハウス|イン$/i.test(spotName)) {
    return '宿泊施設';
  }
  if (
    /大学|高校|高等学校|中学|小学校|学園|学校|幼稚園|保育園|予備校|塾$|病院|クリニック|医院|医療センター/.test(
      spotName,
    )
  ) {
    return '学校・病院';
  }
  if (
    /神社|八幡|稲荷|神宮|大社|寺$|教会|市役所|区役所|町役場|庁舎|警察署|裁判所|図書館|博物館|美術館|科学館|資料館|記念館|ホール|会館|公会堂|劇場|競技場|スタジアム|体育館|スタジオ|放送|公民館|水族館|ミュージアム|文化センター|市民センター/.test(
      spotName,
    )
  ) {
    return '公共・文化施設';
  }
  if (
    /プラザ|モール|センター|スクエア|ビル$|タワー|百貨店|デパート|ショッピング|マーケット|スーパー|ストア|ショップ|商店街|アウトレット|ヒルズ|テラス|ガーデン|ゲート|アベニュー|パルコ|ルミネ|丸井|イオン|ららぽーと/.test(
      spotName,
    )
  ) {
    return '商業施設';
  }
  if (
    /通り|道路|交差点|橋$|歩道橋|坂$|階段|ガード下|トンネル|並木|遊歩道|堤防|高台|プロムナード|街並み|運河|路地/.test(
      spotName,
    )
  ) {
    return '街並み・道路';
  }
  if (/喫茶店|レストラン|居酒屋|カフェ|ラーメン|バー|飲食店/.test(nameAndDesc)) {
    return '飲食店';
  }
  return 'その他';
}

const PREFECTURES = [
  '北海道',
  '青森県',
  '岩手県',
  '宮城県',
  '秋田県',
  '山形県',
  '福島県',
  '茨城県',
  '栃木県',
  '群馬県',
  '埼玉県',
  '千葉県',
  '東京都',
  '神奈川県',
  '新潟県',
  '富山県',
  '石川県',
  '福井県',
  '山梨県',
  '長野県',
  '岐阜県',
  '静岡県',
  '愛知県',
  '三重県',
  '滋賀県',
  '京都府',
  '大阪府',
  '兵庫県',
  '奈良県',
  '和歌山県',
  '鳥取県',
  '島根県',
  '岡山県',
  '広島県',
  '山口県',
  '徳島県',
  '香川県',
  '愛媛県',
  '高知県',
  '福岡県',
  '佐賀県',
  '長崎県',
  '熊本県',
  '大分県',
  '宮崎県',
  '鹿児島県',
  '沖縄県',
] as const;

const PREF_CITY_REGEX = new RegExp(
  `(${PREFECTURES.join('|')})([^\\s、。・,()（）※]{1,10}?(?:市|区|町|村))?`,
);

/**
 * テキスト中から明確な都道府県・市区町村の記述を抽出する（確証が無い場合は null）。
 */
export function extractLocationHint(
  spotName: string,
  cleanedDescription: string,
): {
  readonly prefecture: string | null;
  readonly city: string | null;
  readonly address: string | null;
} {
  const combined = `${spotName} ${cleanedDescription}`;
  const match = combined.match(PREF_CITY_REGEX);
  if (!match?.[1]) {
    return { prefecture: null, city: null, address: null };
  }
  const prefecture = match[1];
  const city = match[2] ?? null;
  return { prefecture, city, address: null };
}

/**
 * 注釈や名称から検索に役立つ補助タグ（旧名称・立入制限・移転・解体情報など）を抽出する。
 */
function buildSearchTags(
  category: SpotCategory,
  status: BusinessStatus,
  notes: readonly string[],
): string[] {
  const tags: string[] = [category];
  if (status === '閉業' || status === '解体・現存せず') {
    tags.push(status);
  }
  const joinedNotes = notes.join(' ');
  if (/立入禁止|立ち入り/.test(joinedNotes)) {
    tags.push('立入注意');
  }
  if (/移転/.test(joinedNotes)) {
    tags.push('移転');
  }
  return uniqueNonEmptyStrings(tags);
}

/**
 * 複数の ImportedRawFeature と作品マスタ、および手動オーバーライドを統合・正規化し、
 * 検証済みの WorksDocument と SpotsDocument を生成する純粋関数。
 */
export function buildNormalizedDocuments(params: {
  readonly rawWorks: readonly WorkMaster[];
  readonly rawFeatures: readonly ImportedRawFeature[];
  readonly overrides: OverridesDocument;
}): {
  readonly worksDoc: WorksDocument;
  readonly spotsDoc: SpotsDocument;
  readonly mergedDuplicateCount: number;
} {
  // 1. 作品マスタの重複統合＋オーバーライド適用
  const workMap = new Map<string, WorkMaster>();
  for (const work of params.rawWorks) {
    const existing = workMap.get(work.作品ID);
    if (!existing) {
      workMap.set(work.作品ID, {
        ...work,
        別名一覧: uniqueNonEmptyStrings([...work.別名一覧, ...getDefaultWorkAliases(work.作品ID)]),
      });
    } else {
      workMap.set(work.作品ID, {
        ...existing,
        別名一覧: uniqueNonEmptyStrings([...existing.別名一覧, ...work.別名一覧]),
      });
    }
  }

  for (const workOverride of params.overrides.作品上書き一覧) {
    const target = workMap.get(workOverride.作品ID);
    if (!target) {
      continue;
    }
    workMap.set(workOverride.作品ID, {
      ...target,
      タイトル: workOverride.タイトル ?? target.タイトル,
      別名一覧: uniqueNonEmptyStrings([...target.別名一覧, ...(workOverride.別名追加 ?? [])]),
      役名: workOverride.役名 !== undefined ? workOverride.役名 : target.役名,
      時期: {
        ...target.時期,
        終了年: workOverride.終了年 !== undefined ? workOverride.終了年 : target.時期.終了年,
      },
    });
  }

  // 2. スポット統合用の中間アキュムレータ
  interface SpotAccumulator {
    spotId: string;
    name: string;
    aliases: string[];
    lat: number;
    lng: number;
    prefecture: string | null;
    city: string | null;
    address: string | null;
    status: BusinessStatus;
    statusMemos: string[];
    statusCheckedAt: string | null;
    openingHours: OpeningHoursRecord | null;
    yuiAppeared: boolean;
    category: SpotCategory;
    descriptions: string[];
    gourmetMemo: SpotGourmetMemo | null;
    appearances: SpotAppearance[];
    searchTags: string[];
    sources: SpotSource[];
  }

  /**
   * 複数の飲食メモ（メニュー一覧・エピソード一覧）を重複除去しつつ統合する。
   * メニュー・エピソードが共に空の場合は null を返す。
   */
  const mergeGourmetMemos = (
    current: SpotGourmetMemo | null,
    incoming: SpotGourmetMemo | null,
  ): SpotGourmetMemo | null => {
    const menus: SpotGourmetMemo['メニュー一覧'] = [];
    const seenMenuNames = new Set<string>();
    for (const item of [...(current?.メニュー一覧 ?? []), ...(incoming?.メニュー一覧 ?? [])]) {
      const normalized = item.メニュー名.trim();
      if (normalized.length === 0 || seenMenuNames.has(normalized)) {
        continue;
      }
      seenMenuNames.add(normalized);
      menus.push({
        メニュー名: normalized,
        補足: item.補足 ? item.補足.trim() : null,
      });
    }

    const episodes = uniqueNonEmptyStrings([
      ...(current?.エピソード一覧 ?? []),
      ...(incoming?.エピソード一覧 ?? []),
    ]);

    if (menus.length === 0 && episodes.length === 0) {
      return null;
    }
    return {
      メニュー一覧: menus,
      エピソード一覧: episodes,
    };
  };

  /**
   * 出典レコード一覧へ重複を避けつつ追加マージする。
   * 参照URLがある場合は同一URLの重複を排除し、URL未設定の場合はソースID・元ファイル名・ソース名で判定する。
   */
  const appendUniqueSources = (target: SpotSource[], incomingList: readonly SpotSource[]): void => {
    for (const incoming of incomingList) {
      const alreadyExists = target.some((item) => {
        if (incoming.参照URL && item.参照URL) {
          return item.参照URL === incoming.参照URL;
        }
        return (
          item.ソースID === incoming.ソースID &&
          item.元ファイル名 === incoming.元ファイル名 &&
          item.ソース名 === incoming.ソース名 &&
          item.参照URL === incoming.参照URL
        );
      });
      if (!alreadyExists) {
        target.push(incoming);
      }
    }
  };

  /**
   * 入力順序に依存しない冪等な文字列選択ヘルパー（より情報量の多い非空文字列を優先）。
   */
  const pickRicherString = (current: string | null, incoming: string | null): string | null => {
    if (!current) {
      return incoming;
    }
    if (!incoming) {
      return current;
    }
    if (incoming.length !== current.length) {
      return incoming.length > current.length ? incoming : current;
    }
    return incoming.localeCompare(current, 'ja') < 0 ? incoming : current;
  };

  /**
   * YYYY-MM-DD 形式の確認日からより新しい日付を選択する。
   */
  const pickLatestDate = (current: string | null, incoming: string | null): string | null => {
    if (!current) {
      return incoming;
    }
    if (!incoming) {
      return current;
    }
    return incoming > current ? incoming : current;
  };

  const spotMap = new Map<string, SpotAccumulator>();
  let mergedDuplicateCount = 0;

  for (const feature of params.rawFeatures) {
    const spotId = buildDeterministicSpotId(feature.spotName, feature.lat, feature.lng);
    const parsedDesc = parseRawDescription(feature.rawDescription);
    const inferredStatus = inferBusinessStatus(
      feature.spotName,
      parsedDesc.cleanedText,
      parsedDesc.notes,
    );
    const resolvedStatus: BusinessStatus = feature.explicitStatus ?? inferredStatus.status;
    const resolvedStatusMemo =
      feature.explicitStatusMemo !== undefined
        ? feature.explicitStatusMemo
        : inferredStatus.statusMemo;
    const resolvedStatusCheckedAt = feature.explicitStatusCheckedAt ?? null;

    const category =
      feature.explicitCategory ?? inferSpotCategory(feature.spotName, parsedDesc.cleanedText);
    const locationHint = extractLocationHint(feature.spotName, parsedDesc.cleanedText);
    const resolvedPrefecture = feature.prefecture ?? locationHint.prefecture;
    const resolvedCity = feature.city ?? locationHint.city;
    const resolvedAddress = feature.address ?? locationHint.address;

    const tags = uniqueNonEmptyStrings([
      ...buildSearchTags(category, resolvedStatus, parsedDesc.notes),
      ...(feature.extraTags ?? []),
    ]);

    const linkedWork = feature.workId ? workMap.get(feature.workId) : undefined;
    const appearanceYear = feature.workYear ?? linkedWork?.時期.開始年 ?? null;
    const appearanceLabel = feature.workPeriodLabel ?? linkedWork?.時期.時期表示ラベル ?? null;
    const appearanceDecade =
      appearanceYear !== null
        ? resolveDecadeBucket(appearanceYear)
        : (linkedWork?.時期.年代区分 ?? null);

    const appearance: SpotAppearance = {
      作品ID: feature.workId,
      作品タイトル: linkedWork?.タイトル ?? feature.workTitle,
      作品種別: (linkedWork?.作品種別 ?? feature.workCategory) as WorkCategory,
      時期年: appearanceYear,
      時期ラベル: appearanceLabel,
      年代区分: appearanceDecade,
      シーン概要: parsedDesc.cleanedText,
    };

    const source: SpotSource = {
      ソースID: feature.sourceId,
      ソース名: feature.sourceName,
      参照URL: feature.referenceUrl,
      元ファイル名: feature.sourceFileRelativePath,
      取得日: feature.fetchedDate,
    };

    const featureSources: SpotSource[] = [];
    appendUniqueSources(featureSources, [source, ...(feature.additionalSources ?? [])]);

    const featureYuiAppeared =
      feature.explicitYuiAppeared !== undefined
        ? feature.explicitYuiAppeared
        : isYuiAppearedInScene(appearance);
    const featureOpeningHours = feature.explicitOpeningHours ?? null;
    const featureGourmetMemo = mergeGourmetMemos(null, feature.explicitGourmetMemo ?? null);

    const existing = spotMap.get(spotId);
    if (!existing) {
      spotMap.set(spotId, {
        spotId,
        name: feature.spotName,
        aliases: [...(feature.aliases ?? [])],
        lat: Number(feature.lat.toFixed(6)),
        lng: Number(feature.lng.toFixed(6)),
        prefecture: resolvedPrefecture,
        city: resolvedCity,
        address: resolvedAddress,
        status: resolvedStatus,
        statusMemos: resolvedStatusMemo ? [resolvedStatusMemo] : [],
        statusCheckedAt: resolvedStatusCheckedAt,
        openingHours: featureOpeningHours,
        yuiAppeared: featureYuiAppeared,
        category,
        descriptions: [parsedDesc.cleanedText],
        gourmetMemo: featureGourmetMemo,
        appearances: [appearance],
        searchTags: tags,
        sources: featureSources,
      });
      continue;
    }

    mergedDuplicateCount += 1;

    // 同一スポットの表記揺れやキュレーション側の別名を別名一覧へ保持
    if (existing.name !== feature.spotName) {
      existing.aliases.push(feature.spotName);
    }
    if (feature.aliases && feature.aliases.length > 0) {
      existing.aliases.push(...feature.aliases);
    }

    // 所在地情報の補完（入力順に依存せず情報量が多い値を採用）
    existing.prefecture = pickRicherString(existing.prefecture, resolvedPrefecture);
    existing.city = pickRicherString(existing.city, resolvedCity);
    existing.address = pickRicherString(existing.address, resolvedAddress);

    // 営業状態は確度優先順位が高い方（解体・閉業・営業中等）を採用
    if (BUSINESS_STATUS_PRIORITY[resolvedStatus] > BUSINESS_STATUS_PRIORITY[existing.status]) {
      existing.status = resolvedStatus;
    }
    if (resolvedStatusMemo) {
      existing.statusMemos.push(resolvedStatusMemo);
    }
    existing.statusCheckedAt = pickLatestDate(existing.statusCheckedAt, resolvedStatusCheckedAt);

    // 営業時間情報（OSM形式ありを優先して決定論的に補完）
    if (
      featureOpeningHours &&
      (!existing.openingHours || (!existing.openingHours.OSM形式 && featureOpeningHours.OSM形式))
    ) {
      existing.openingHours = featureOpeningHours;
    }

    // いずれかの登場作品・訪問記録に本人が登場していれば本人登場スポットとする
    if (featureYuiAppeared) {
      existing.yuiAppeared = true;
    }

    // カテゴリが「その他」だった場合はより具体的な分類へ補完
    if (existing.category === 'その他' && category !== 'その他') {
      existing.category = category;
    }

    existing.descriptions.push(parsedDesc.cleanedText);
    existing.gourmetMemo = mergeGourmetMemos(existing.gourmetMemo, featureGourmetMemo);
    existing.searchTags.push(...tags);

    // 同一作品ID＋同一シーン概要の重複追加を避けて登場作品一覧へ追加
    const alreadyHasAppearance = existing.appearances.some(
      (item) =>
        item.作品ID === appearance.作品ID &&
        item.作品タイトル === appearance.作品タイトル &&
        item.シーン概要 === appearance.シーン概要,
    );
    if (!alreadyHasAppearance) {
      existing.appearances.push(appearance);
    }

    // 同一URLまたは同一ソース＋元ファイル名の重複追加を避けて出典一覧へ追加
    appendUniqueSources(existing.sources, featureSources);
  }

  // 3. SpotRecord 化 ＋ 手動オーバーライドの非破壊適用
  const spotOverrideById = new Map(
    params.overrides.スポット上書き一覧.map((entry) => [entry.スポットID, entry]),
  );

  const finalSpots: SpotRecord[] = Array.from(spotMap.values()).map((acc) => {
    // 登場作品一覧を時期年降順 → 作品ID昇順で安定ソート
    const sortedAppearances = [...acc.appearances].sort((a, b) => {
      const yearDiff = (b.時期年 ?? 0) - (a.時期年 ?? 0);
      if (yearDiff !== 0) {
        return yearDiff;
      }
      return (a.作品ID ?? a.作品タイトル).localeCompare(b.作品ID ?? b.作品タイトル, 'en');
    });

    // 複数作品がある場合は作品タイトル付きで要約説明を作成し、説明文検索でも網羅的にヒットさせる
    const uniqueDescriptions = uniqueNonEmptyStrings(acc.descriptions);
    const mergedDescription =
      sortedAppearances.length > 1
        ? sortedAppearances
            .map((app) => `【${app.作品タイトル}】${app.シーン概要 ?? ''}`)
            .join('\n')
        : (uniqueDescriptions[0] ?? '説明なし');

    const sortedSources = [...acc.sources].sort((a, b) =>
      `${a.ソースID}:${a.元ファイル名 ?? ''}:${a.参照URL ?? ''}:${a.ソース名}`.localeCompare(
        `${b.ソースID}:${b.元ファイル名 ?? ''}:${b.参照URL ?? ''}:${b.ソース名}`,
        'en',
      ),
    );

    const uniqueMemos = uniqueNonEmptyStrings(acc.statusMemos).sort((a, b) =>
      a.localeCompare(b, 'ja'),
    );
    const sortedAliases = uniqueNonEmptyStrings(acc.aliases).sort((a, b) =>
      a.localeCompare(b, 'ja'),
    );
    const sortedSearchTags = uniqueNonEmptyStrings(acc.searchTags).sort((a, b) =>
      a.localeCompare(b, 'ja'),
    );
    const baseRecord: SpotRecord = {
      スポットID: acc.spotId,
      名称: acc.name,
      別名一覧: sortedAliases,
      所在地: {
        都道府県: acc.prefecture,
        市区町村: acc.city,
        住所: acc.address,
      },
      座標: {
        緯度: acc.lat,
        経度: acc.lng,
      },
      最寄り駅: null,
      営業状態: {
        ステータス: acc.status,
        補足メモ: uniqueMemos.length > 0 ? uniqueMemos.join(' / ') : null,
        最終確認日: acc.statusCheckedAt,
      },
      営業時間: acc.openingHours,
      本人登場: acc.yuiAppeared,
      カテゴリ: acc.category,
      説明: mergedDescription,
      飲食メモ: acc.gourmetMemo,
      登場作品一覧: sortedAppearances,
      検索タグ: sortedSearchTags,
      出典一覧: sortedSources,
    };

    const override = spotOverrideById.get(baseRecord.スポットID);
    if (!override) {
      return baseRecord;
    }

    const mergedSources = [...baseRecord.出典一覧];
    if (override.出典追加 && override.出典追加.length > 0) {
      appendUniqueSources(mergedSources, override.出典追加);
      mergedSources.sort((a, b) =>
        `${a.ソースID}:${a.元ファイル名 ?? ''}:${a.参照URL ?? ''}:${a.ソース名}`.localeCompare(
          `${b.ソースID}:${b.元ファイル名 ?? ''}:${b.参照URL ?? ''}:${b.ソース名}`,
          'en',
        ),
      );
    }

    const resolvedGourmetMemo =
      override.飲食メモ !== undefined
        ? override.飲食メモ === null
          ? null
          : mergeGourmetMemos(baseRecord.飲食メモ, override.飲食メモ)
        : baseRecord.飲食メモ;

    return {
      ...baseRecord,
      名称: override.名称 ?? baseRecord.名称,
      別名一覧: uniqueNonEmptyStrings([...baseRecord.別名一覧, ...(override.別名追加 ?? [])]),
      所在地: {
        都道府県:
          override.所在地?.都道府県 !== undefined
            ? override.所在地.都道府県
            : baseRecord.所在地.都道府県,
        市区町村:
          override.所在地?.市区町村 !== undefined
            ? override.所在地.市区町村
            : baseRecord.所在地.市区町村,
        住所: override.所在地?.住所 !== undefined ? override.所在地.住所 : baseRecord.所在地.住所,
      },
      営業状態: {
        ステータス: override.営業状態?.ステータス ?? baseRecord.営業状態.ステータス,
        補足メモ:
          override.営業状態?.補足メモ !== undefined
            ? override.営業状態.補足メモ
            : baseRecord.営業状態.補足メモ,
        最終確認日:
          override.営業状態?.最終確認日 !== undefined
            ? override.営業状態.最終確認日
            : baseRecord.営業状態.最終確認日,
      },
      最寄り駅: override.最寄り駅 !== undefined ? override.最寄り駅 : baseRecord.最寄り駅,
      営業時間: override.営業時間 !== undefined ? override.営業時間 : baseRecord.営業時間,
      本人登場: override.本人登場 !== undefined ? override.本人登場 : baseRecord.本人登場,
      カテゴリ: override.カテゴリ ?? baseRecord.カテゴリ,
      説明: override.説明 ?? baseRecord.説明,
      飲食メモ: resolvedGourmetMemo,
      検索タグ: uniqueNonEmptyStrings([...baseRecord.検索タグ, ...(override.検索タグ追加 ?? [])]),
      出典一覧: mergedSources,
    };
  });

  // 決定論的ソートで冪等性と Git diff の可読性を保証する
  finalSpots.sort((a, b) => a.スポットID.localeCompare(b.スポットID, 'en'));

  const finalWorks = Array.from(workMap.values()).sort((a, b) => {
    const yearDiff = b.時期.開始年 - a.時期.開始年;
    if (yearDiff !== 0) {
      return yearDiff;
    }
    const monthDiff = (b.時期.開始月 ?? 0) - (a.時期.開始月 ?? 0);
    if (monthDiff !== 0) {
      return monthDiff;
    }
    return a.作品ID.localeCompare(b.作品ID, 'en');
  });

  return {
    worksDoc: WorksDocumentSchema.parse({ 作品一覧: finalWorks }),
    spotsDoc: SpotsDocumentSchema.parse({ スポット一覧: finalSpots }),
    mergedDuplicateCount,
  };
}

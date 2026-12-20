import type {
  BusinessStatus,
  DecadeBucket,
  SpotCategory,
  WorkCategory,
} from '../schema/spot-schema.js';

/**
 * フロントエンド配信用に事前コンパイルされた1作品登場レコード。
 */
export interface CompiledSpotAppearance {
  readonly workId: string | null;
  readonly workTitle: string;
  readonly workCategory: WorkCategory;
  readonly year: number | null;
  readonly periodLabel: string | null;
  readonly decade: DecadeBucket | null;
  readonly scene: string | null;
}

/**
 * フロントエンド配信用の出典レコード。
 */
export interface CompiledSpotSource {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly referenceUrl: string | null;
  readonly fetchedDate: string;
}

/**
 * フロントエンド配信用の最寄り駅情報。
 */
export interface CompiledNearestStation {
  readonly name: string;
  readonly line: string;
  readonly distanceMeters: number;
  readonly walkMinutes: number;
}

/**
 * フロントエンド配信用の営業時間情報。
 * osm が設定されている場合、現在時刻をもとにリアルタイムで営業中／営業時間外を色分け判定する。
 */
export interface CompiledOpeningHours {
  readonly osm: string | null;
  readonly displayText: string;
}

/**
 * フロントエンド配信用の飲食店メニュー情報。
 */
export interface CompiledSpotMenuItem {
  readonly name: string;
  readonly note: string | null;
}

/**
 * フロントエンド配信用の飲食店メニュー・店員談・訪問エピソード情報。
 */
export interface CompiledSpotGourmetMemo {
  readonly menus: readonly CompiledSpotMenuItem[];
  readonly episodes: readonly string[];
}

/**
 * ブラウザでのパース負荷とメモリ消費を最小化するため、
 * YAML からビルド時に変換・正規化済み検索テキストを付与したスポットレコード。
 */
export interface CompiledSpot {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly prefecture: string | null;
  readonly city: string | null;
  readonly address: string | null;
  readonly lat: number;
  readonly lng: number;
  readonly nearestStation: CompiledNearestStation | null;
  readonly status: BusinessStatus;
  readonly statusMemo: string | null;
  readonly statusCheckedAt: string | null;
  readonly openingHours: CompiledOpeningHours | null;
  /** 新垣結衣さん本人の出演シーン・訪問スポットか（false は作品関連のみ・初期非表示） */
  readonly yuiAppeared: boolean;
  readonly category: SpotCategory;
  readonly description: string;
  readonly gourmetMemo: CompiledSpotGourmetMemo | null;
  readonly appearances: readonly CompiledSpotAppearance[];
  readonly workIds: readonly string[];
  readonly years: readonly number[];
  readonly decades: readonly DecadeBucket[];
  readonly tags: readonly string[];
  readonly sources: readonly CompiledSpotSource[];
  /** NFKC 正規化・小文字化・カタカナ→ひらがな統一済みの全文検索用テキスト */
  readonly searchText: string;
}

/**
 * フィルタ UI の作品選択肢用に事前集計した作品ファセット。
 */
export interface CompiledWorkFacet {
  readonly id: string;
  readonly title: string;
  readonly aliases: readonly string[];
  readonly category: WorkCategory;
  readonly startYear: number;
  readonly startMonth: number | null;
  readonly periodLabel: string;
  readonly decade: DecadeBucket;
  readonly spotCount: number;
  readonly searchText: string;
}

/**
 * public/generated/spots-index.json 全体のルート型定義。
 */
export interface CompiledSpotIndex {
  readonly generatedAt: string;
  readonly totalSpots: number;
  readonly totalWorks: number;
  readonly minYear: number;
  readonly maxYear: number;
  readonly statusCounts: Readonly<Record<BusinessStatus, number>>;
  readonly categoryCounts: Readonly<Record<SpotCategory, number>>;
  readonly works: readonly CompiledWorkFacet[];
  readonly spots: readonly CompiledSpot[];
}

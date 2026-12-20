import { z } from 'zod';

/**
 * 作品種別の許可リスト。
 * 作品フィルタおよび UI バッジ表示の分類基準として Web アプリとスクリプト双方で共有する。
 */
export const WORK_CATEGORIES = [
  'ドラマ',
  '映画',
  'スペシャルドラマ',
  '大河ドラマ',
  '特撮・アニメ',
  'CM',
  'MV',
  'バラエティ',
  '雑誌・写真集',
  'その他',
] as const;

export const WorkCategorySchema = z.enum(WORK_CATEGORIES);
export type WorkCategory = z.infer<typeof WorkCategorySchema>;

/**
 * 時期フィルタの年代プリセット区分。
 */
export const DECADE_BUCKETS = ['1990年代', '2000年代', '2010年代', '2020年代', '2030年代'] as const;
export const DecadeBucketSchema = z.enum(DECADE_BUCKETS);
export type DecadeBucket = z.infer<typeof DecadeBucketSchema>;

/**
 * 施設・店舗の存続ステータス。
 * 「閉店」は「本日の営業時間外」と「永久閉業」で混同しやすいため廃止し、
 * 永久終了は「閉業」「解体・現存せず」へ統一する。現在時刻の営業内/外は営業時間データから色分け判定する。
 */
export const BUSINESS_STATUSES = [
  '営業中',
  '閉業',
  '休業中',
  '解体・現存せず',
  '常設施設・屋外',
  '不明',
] as const;

export const BusinessStatusSchema = z.enum(BUSINESS_STATUSES);
export type BusinessStatus = z.infer<typeof BusinessStatusSchema>;

/**
 * 営業状態ステータスの画面表示用ラベルを返す。
 * データ上の「不明」は単体表示だと何が不明か分かりにくいため「営業状況不明」として明示する。
 */
export function getBusinessStatusLabel(status: BusinessStatus): string {
  return status === '不明' ? '営業状況不明' : status;
}

/**
 * 店舗・施設の営業時間定義。
 * OSM形式（opening_hours構文）があればクライアント側で現在時刻からリアルタイム開店/営業時間外判定を行う。
 */
export const OpeningHoursSchema = z.object({
  OSM形式: z.string().min(1).nullable().default(null),
  表示テキスト: z.string().min(1),
});

export type OpeningHoursRecord = z.infer<typeof OpeningHoursSchema>;

/**
 * スポットの施設・ロケーション分類。
 */
export const SPOT_CATEGORIES = [
  '飲食店',
  '公園・屋外',
  '駅・交通',
  '商業施設',
  '宿泊施設',
  '学校・病院',
  '公共・文化施設',
  '街並み・道路',
  'その他',
] as const;

export const SpotCategorySchema = z.enum(SPOT_CATEGORIES);
export type SpotCategory = z.infer<typeof SpotCategorySchema>;

/**
 * スポットの最寄り駅情報（HeartRails Express API 等で事前計算・保持する）。
 */
export const NearestStationSchema = z.object({
  駅名: z.string().min(1),
  路線名: z.string().min(1),
  距離メートル: z.number().int().min(0),
  徒歩分数: z.number().int().min(1),
});

export type NearestStation = z.infer<typeof NearestStationSchema>;

/**
 * 距離（メートル）から標準的な徒歩所要時間（分、80m/分切り上げ・最低1分）を算出する。
 */
export function estimateWalkMinutes(distanceMeters: number): number {
  return Math.max(1, Math.ceil(distanceMeters / 80));
}

/**
 * 最寄り駅の表示用テキストを生成する。
 * 3,000m 超は現実的な徒歩圏外のため距離表記のみとする。
 */
export function formatNearestStationSummary(station: {
  readonly name: string;
  readonly line: string;
  readonly distanceMeters: number;
  readonly walkMinutes: number;
}): string {
  const stationName = station.name.endsWith('駅') ? station.name : `${station.name}駅`;
  if (station.distanceMeters <= 3000) {
    return `${station.line} ${stationName}（約${station.distanceMeters}m・徒歩約${station.walkMinutes}分）`;
  }
  return `${station.line} ${stationName}（約${(station.distanceMeters / 1000).toFixed(1)}km）`;
}

/**
 * 外部リンクの安全性を保つため http / https のみ許可する URL スキーマ。
 */
export const SafeHttpUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => value.startsWith('https://') || value.startsWith('http://'),
    'URL は http:// または https:// スキームのみ許可されます',
  );

/**
 * 作品マスタ（data/spots/works.yml）の1作品レコードスキーマ。
 */
export const WorkMasterSchema = z.object({
  作品ID: z.string().min(1),
  タイトル: z.string().min(1),
  別名一覧: z.array(z.string().min(1)).default([]),
  作品種別: WorkCategorySchema,
  時期: z.object({
    開始年: z.number().int().min(1980).max(2100),
    開始月: z.number().int().min(1).max(12).nullable(),
    終了年: z.number().int().min(1980).max(2100).nullable(),
    時期表示ラベル: z.string().min(1),
    年代区分: DecadeBucketSchema,
  }),
  役名: z.string().min(1).nullable().default(null),
  参照URL: SafeHttpUrlSchema.nullable().default(null),
});

export type WorkMaster = z.infer<typeof WorkMasterSchema>;

export const WorksDocumentSchema = z.object({
  作品一覧: z.array(WorkMasterSchema),
});

export type WorksDocument = z.infer<typeof WorksDocumentSchema>;

/**
 * 1スポットに紐づく作品登場レコード。
 * 同一ロケ地が複数作品に登場する場合も1スポット配下に集約管理する。
 */
export const SpotAppearanceSchema = z.object({
  作品ID: z.string().min(1).nullable(),
  作品タイトル: z.string().min(1),
  作品種別: WorkCategorySchema,
  時期年: z.number().int().min(1980).max(2100).nullable(),
  時期ラベル: z.string().min(1).nullable(),
  年代区分: DecadeBucketSchema.nullable(),
  シーン概要: z.string().min(1).nullable(),
});

export type SpotAppearance = z.infer<typeof SpotAppearanceSchema>;

/**
 * スポットの出典情報レコード（将来複数データソース統合時に複数出典を保持可能）。
 */
export const SpotSourceSchema = z.object({
  ソースID: z.string().min(1),
  ソース名: z.string().min(1),
  参照URL: SafeHttpUrlSchema.nullable(),
  元ファイル名: z.string().min(1).nullable(),
  取得日: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export type SpotSource = z.infer<typeof SpotSourceSchema>;

/**
 * 飲食店等で新垣結衣さん本人が食べた・注文した・紹介した可能性のあるメニュー情報。
 */
export const SpotMenuItemSchema = z.object({
  メニュー名: z.string().min(1),
  補足: z.string().min(1).nullable().default(null),
});

export type SpotMenuItem = z.infer<typeof SpotMenuItemSchema>;

/**
 * 飲食店・訪問店舗に関するメニューおよび店員談・座席・サイン等のエピソード情報。
 */
export const SpotGourmetMemoSchema = z.object({
  メニュー一覧: z.array(SpotMenuItemSchema).default([]),
  エピソード一覧: z.array(z.string().min(1)).default([]),
});

export type SpotGourmetMemo = z.infer<typeof SpotGourmetMemoSchema>;

/**
 * 正規化済みロケ地スポット（data/spots/spots.yml）の1レコードスキーマ。
 */
export const SpotRecordSchema = z.object({
  スポットID: z.string().min(1),
  名称: z.string().min(1),
  別名一覧: z.array(z.string().min(1)).default([]),
  所在地: z.object({
    都道府県: z.string().min(1).nullable(),
    市区町村: z.string().min(1).nullable(),
    住所: z.string().min(1).nullable(),
  }),
  座標: z.object({
    緯度: z.number().min(-90).max(90),
    経度: z.number().min(-180).max(180),
  }),
  最寄り駅: NearestStationSchema.nullable().default(null),
  営業状態: z.object({
    ステータス: BusinessStatusSchema,
    補足メモ: z.string().min(1).nullable(),
    最終確認日: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
  }),
  営業時間: OpeningHoursSchema.nullable().default(null),
  本人登場: z.boolean().default(true),
  カテゴリ: SpotCategorySchema,
  説明: z.string().min(1),
  飲食メモ: SpotGourmetMemoSchema.nullable().default(null),
  登場作品一覧: z.array(SpotAppearanceSchema).min(1),
  検索タグ: z.array(z.string().min(1)).default([]),
  出典一覧: z.array(SpotSourceSchema).min(1),
});

export type SpotRecord = z.infer<typeof SpotRecordSchema>;

export const SpotsDocumentSchema = z.object({
  スポット一覧: z.array(SpotRecordSchema),
});

export type SpotsDocument = z.infer<typeof SpotsDocumentSchema>;

/**
 * 手動補完オーバーライド（data/overrides/spot-overrides.yml）の1スポット分の上書き定義。
 * 再変換スクリプト実行時に自動抽出値へ優先マージされ、閉業確認や営業時間・住所追記が消失しないようにする。
 */
export const SpotOverrideEntrySchema = z.object({
  スポットID: z.string().min(1),
  名称: z.string().min(1).optional(),
  別名追加: z.array(z.string().min(1)).optional(),
  所在地: z
    .object({
      都道府県: z.string().min(1).nullable().optional(),
      市区町村: z.string().min(1).nullable().optional(),
      住所: z.string().min(1).nullable().optional(),
    })
    .optional(),
  営業状態: z
    .object({
      ステータス: BusinessStatusSchema.optional(),
      補足メモ: z.string().min(1).nullable().optional(),
      最終確認日: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .optional(),
    })
    .optional(),
  営業時間: OpeningHoursSchema.nullable().optional(),
  本人登場: z.boolean().optional(),
  最寄り駅: NearestStationSchema.nullable().optional(),
  カテゴリ: SpotCategorySchema.optional(),
  説明: z.string().min(1).optional(),
  飲食メモ: SpotGourmetMemoSchema.nullable().optional(),
  検索タグ追加: z.array(z.string().min(1)).optional(),
  出典追加: z.array(SpotSourceSchema).optional(),
});

export type SpotOverrideEntry = z.infer<typeof SpotOverrideEntrySchema>;

/**
 * 作品マスタに対する手動補完オーバーライド（別名追加・役名追記など）。
 */
export const WorkOverrideEntrySchema = z.object({
  作品ID: z.string().min(1),
  タイトル: z.string().min(1).optional(),
  別名追加: z.array(z.string().min(1)).optional(),
  役名: z.string().min(1).nullable().optional(),
  終了年: z.number().int().min(1980).max(2100).nullable().optional(),
});

export type WorkOverrideEntry = z.infer<typeof WorkOverrideEntrySchema>;

export const OverridesDocumentSchema = z.object({
  オーバーライド概要: z
    .object({
      目的: z.string(),
      運用ルール: z.array(z.string()),
    })
    .optional(),
  スポット上書き一覧: z.array(SpotOverrideEntrySchema).default([]),
  作品上書き一覧: z.array(WorkOverrideEntrySchema).default([]),
});

export type OverridesDocument = z.infer<typeof OverridesDocumentSchema>;

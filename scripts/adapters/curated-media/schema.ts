import { z } from 'zod';
import {
  BusinessStatusSchema,
  OpeningHoursSchema,
  SafeHttpUrlSchema,
  SpotCategorySchema,
  SpotGourmetMemoSchema,
  WorkMasterSchema,
} from '../../../src/shared/schema/spot-schema.js';

/**
 * キュレーション原本 YAML の出典エントリスキーマ。
 */
export const CuratedSourceEntrySchema = z.object({
  ソース名: z.string().min(1),
  参照URL: SafeHttpUrlSchema.nullable().default(null),
  取得日: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * 雑誌・テレビ番組・未収録映画・CM/MV・公式イベント等のキュレーション原本 YAML の
 * 1スポット分の入力スキーマ。
 */
export const CuratedSpotEntrySchema = z.object({
  名称: z.string().min(1),
  別名一覧: z.array(z.string().min(1)).default([]),
  所在地: z
    .object({
      都道府県: z.string().min(1).nullable().default(null),
      市区町村: z.string().min(1).nullable().default(null),
      住所: z.string().min(1).nullable().default(null),
    })
    .default({ 都道府県: null, 市区町村: null, 住所: null }),
  座標: z.object({
    緯度: z.number().min(-90).max(90),
    経度: z.number().min(-180).max(180),
  }),
  営業状態: z.object({
    ステータス: BusinessStatusSchema,
    補足メモ: z.string().min(1).nullable().default(null),
    最終確認日: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .default(null),
  }),
  営業時間: OpeningHoursSchema.nullable().optional(),
  本人登場: z.boolean().default(true),
  カテゴリ: SpotCategorySchema,
  説明: z.string().min(1),
  飲食メモ: SpotGourmetMemoSchema.nullable().optional(),
  作品ID: z.string().min(1),
  時期年: z.number().int().min(1980).max(2100).nullable().optional(),
  時期ラベル: z.string().min(1).nullable().optional(),
  検索タグ: z.array(z.string().min(1)).default([]),
  出典: CuratedSourceEntrySchema,
  追加出典一覧: z.array(CuratedSourceEntrySchema).default([]),
});

export type CuratedSpotEntry = z.infer<typeof CuratedSpotEntrySchema>;

/**
 * data/raw/curated-media/*.yml ファイル全体のスキーマ。
 * 日本語キーで人間・AI双方が保守しやすく、取り込み時に Zod で厳格検証する。
 */
export const CuratedMediaFileSchema = z.object({
  ソースID: z.literal('curated-media'),
  ソース名: z.string().min(1),
  更新日: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  概要: z.string().min(1).optional(),
  作品一覧: z.array(WorkMasterSchema).min(1),
  スポット一覧: z.array(CuratedSpotEntrySchema).min(1),
});

export type CuratedMediaFile = z.infer<typeof CuratedMediaFileSchema>;

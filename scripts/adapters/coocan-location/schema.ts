import { z } from 'zod';
import { SafeHttpUrlSchema, WorkMasterSchema } from '../../../src/shared/schema/spot-schema.js';

/**
 * data/raw/coocan-location/*.yml の1スポット分のスキーマ。
 * ドラマロケ地案内（location.la.coocan.jp）から抽出し、座標確定済みの未収録スポットを保持する。
 */
export const CoocanSpotEntrySchema = z.object({
  名称: z.string().min(1),
  別名一覧: z.array(z.string().min(1)).default([]),
  所在地: z.object({
    都道府県: z.string().min(1).nullable().default(null),
    市区町村: z.string().min(1).nullable().default(null),
    住所: z.string().min(1).nullable().default(null),
  }),
  座標: z.object({
    緯度: z.number().min(-90).max(90),
    経度: z.number().min(-180).max(180),
  }),
  座標ソース: z.enum(['site-explicit', 'gsi-geocoded']),
  説明: z.string().min(1),
  作品ID: z.string().min(1),
  参照URL: SafeHttpUrlSchema,
  取得日: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export type CoocanSpotEntry = z.infer<typeof CoocanSpotEntrySchema>;

/**
 * data/raw/coocan-location/coocan-locations.yml 全体のスキーマ。
 */
export const CoocanLocationFileSchema = z.object({
  ソースID: z.literal('coocan-location'),
  ソース名: z.string().min(1),
  更新日: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  概要: z.string().min(1).optional(),
  作品一覧: z.array(WorkMasterSchema).min(1),
  スポット一覧: z.array(CoocanSpotEntrySchema),
});

export type CoocanLocationFile = z.infer<typeof CoocanLocationFileSchema>;

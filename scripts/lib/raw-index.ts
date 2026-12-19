import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { z } from 'zod';

/**
 * 原本ファイル管理台帳（data/raw/index.yml）の1レコード分のスキーマ。
 * 複数ソース（loca-ash や将来追加する別サイト）の原本を統一形式・日本語キーで管理する。
 */
export const RawFileRecordSchema = z.object({
  ソースID: z.string().min(1),
  作品ID: z.string().min(1),
  作品タイトル: z.string().min(1),
  作品種別: z.string().min(1),
  制作年: z.string().nullable(),
  ファイルパス: z.string().min(1),
  形式: z.enum(['geojson', 'kml', 'gpx', 'kmz']),
  地点数: z.number().int().nonnegative().nullable(),
  ファイルサイズ: z.number().int().nonnegative(),
  SHA256: z.string().regex(/^[0-9a-f]{64}$/),
  取得元ページURL: z.string().url(),
  ロケ地マップURL: z.string().url(),
  取得日時: z.string().min(1),
  備考: z.string().nullable().optional(),
});

export type RawFileRecord = z.infer<typeof RawFileRecordSchema>;

/**
 * data/raw/index.yml 全体のスキーマ。
 * 概要ブロックを維持しつつ、保管ファイル一覧を厳格に検証する。
 */
export const RawIndexSchema = z.object({
  原本データアーカイブ概要: z
    .object({
      目的: z.string(),
      格納ルール: z.array(z.string()),
    })
    .optional(),
  保管ファイル一覧: z.array(RawFileRecordSchema).default([]),
});

export type RawIndexDocument = z.infer<typeof RawIndexSchema>;

const DEFAULT_HEADER: NonNullable<RawIndexDocument['原本データアーカイブ概要']> = {
  目的: 'エクスポート元の外部サーバー（loca.ash.jp 等）が将来サービス終了した場合にもロケ地データを永続的に保全・再変換できるよう、未加工のエクスポートファイル（GeoJSON / KML / GPX / KMZ 等）を保管する。',
  格納ルール: [
    '全国ロケ地ガイド（https://loca.ash.jp/cast/argkyuix.htm）由来のファイルは data/raw/loca-ash/ へ未加工のまま格納する。',
    '将来別の情報ソースを追加する場合は data/raw/<source-id>/ ディレクトリを新設してソース単位で分離する。',
    'ファイル追加・更新時は下記の「保管ファイル一覧」へ取得元URL・取得日時・ハッシュ・地点数を記録する。',
  ],
};

/**
 * バイナリまたは文字列の SHA-256 ハッシュ（小文字16進数64文字）を算出する。
 * 原本ファイルの改ざん検知および再取得時の差分判定に使用する。
 */
export function computeSha256(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * 既存の data/raw/index.yml を読み込み、Zod で検証済みのドキュメントを返す。
 * ファイルが存在しない場合は既定の概要ヘッダを持つ空台帳を返す。
 */
export async function loadRawIndex(indexPath: string): Promise<RawIndexDocument> {
  try {
    const rawText = await readFile(indexPath, 'utf-8');
    const parsed: unknown = parse(rawText);
    if (parsed === null || parsed === undefined) {
      return { 原本データアーカイブ概要: DEFAULT_HEADER, 保管ファイル一覧: [] };
    }
    return RawIndexSchema.parse(parsed);
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { 原本データアーカイブ概要: DEFAULT_HEADER, 保管ファイル一覧: [] };
    }
    throw new Error(
      `原本管理台帳の読み込みに失敗しました (${indexPath}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 既存台帳へ新規または更新レコードを非破壊マージし、決定論的ソート順で返す。
 * ファイルパスをキーに重複を排除するため、何度再実行しても冪等性が保たれる。
 */
export function upsertRawFileRecords(
  current: RawIndexDocument,
  incoming: readonly RawFileRecord[],
): RawIndexDocument {
  const byFilePath = new Map<string, RawFileRecord>();

  for (const record of current.保管ファイル一覧) {
    byFilePath.set(record.ファイルパス, record);
  }
  for (const record of incoming) {
    // 入力レコードも書き出し前にスキーマ検証し、不正値の混入を防ぐ
    const validated = RawFileRecordSchema.parse(record);
    byFilePath.set(validated.ファイルパス, validated);
  }

  // ソースID → ファイルパスの昇順で安定ソートし、Git diff のノイズを防ぐ
  const sortedRecords = Array.from(byFilePath.values()).sort((a, b) => {
    const bySource = a.ソースID.localeCompare(b.ソースID, 'en');
    if (bySource !== 0) {
      return bySource;
    }
    return a.ファイルパス.localeCompare(b.ファイルパス, 'en');
  });

  return {
    原本データアーカイブ概要: current.原本データアーカイブ概要 ?? DEFAULT_HEADER,
    保管ファイル一覧: sortedRecords,
  };
}

/**
 * 検証済みの原本管理台帳を整形済み YAML として保存する。
 */
export async function saveRawIndex(indexPath: string, doc: RawIndexDocument): Promise<void> {
  const validated = RawIndexSchema.parse(doc);
  await mkdir(path.dirname(indexPath), { recursive: true });
  const yamlText = stringify(validated, {
    lineWidth: 0,
    defaultStringType: 'PLAIN',
    defaultKeyType: 'PLAIN',
  });
  await writeFile(indexPath, yamlText, 'utf-8');
}

/**
 * リポジトリルート基準の POSIX 形式相対パスへ正規化する（OS 間のパス区切り差を吸収）。
 */
export function toRepoRelativePosixPath(repoRoot: string, absolutePath: string): string {
  const relativePath = path.relative(repoRoot, absolutePath);
  return relativePath.split(path.sep).join('/');
}

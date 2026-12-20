import type {
  BusinessStatus,
  OpeningHoursRecord,
  SpotCategory,
  SpotGourmetMemo,
  SpotSource,
  WorkCategory,
  WorkMaster,
} from '../../src/shared/schema/spot-schema.js';

/**
 * 各データソースのインポートアダプタが正規化前の中間形式として返す1地点分の生レコード。
 * GeoJSON / KML / KMZ / キュレーション YAML など異なるソース形式の差異をこの型で吸収する。
 */
export interface ImportedRawFeature {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly sourceFileRelativePath: string;
  readonly referenceUrl: string | null;
  readonly fetchedDate: string;
  readonly spotName: string;
  readonly rawDescription: string;
  readonly lat: number;
  readonly lng: number;
  readonly workId: string | null;
  readonly workTitle: string;
  readonly workCategory: WorkCategory;
  readonly workYear: number | null;
  readonly workPeriodLabel: string | null;
  /** キュレーション原本など構造化ソースが明示的に持つ任意メタデータ */
  readonly aliases?: readonly string[] | undefined;
  readonly prefecture?: string | null | undefined;
  readonly city?: string | null | undefined;
  readonly address?: string | null | undefined;
  readonly explicitStatus?: BusinessStatus | undefined;
  readonly explicitStatusMemo?: string | null | undefined;
  readonly explicitStatusCheckedAt?: string | null | undefined;
  readonly explicitOpeningHours?: OpeningHoursRecord | null | undefined;
  readonly explicitYuiAppeared?: boolean | undefined;
  readonly explicitCategory?: SpotCategory | undefined;
  readonly explicitGourmetMemo?: SpotGourmetMemo | null | undefined;
  readonly extraTags?: readonly string[] | undefined;
  readonly additionalSources?: readonly SpotSource[] | undefined;
}

export interface ImportAdapterContext {
  readonly inputPath: string;
  readonly rawIndexPath: string;
  readonly repoRoot: string;
}

export interface ImportAdapterResult {
  readonly sourceId: string;
  readonly sourceFilesProcessed: number;
  readonly works: readonly WorkMaster[];
  readonly features: readonly ImportedRawFeature[];
  readonly warnings: readonly string[];
}

export interface MapImportAdapter {
  readonly sourceId: string;
  readonly defaultInputSubPath: string;
  load(context: ImportAdapterContext): Promise<ImportAdapterResult>;
}

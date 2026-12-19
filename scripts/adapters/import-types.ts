import type { WorkCategory, WorkMaster } from '../../src/shared/schema/spot-schema.js';

/**
 * 各データソースのインポートアダプタが正規化前の中間形式として返す1地点分の生レコード。
 * GeoJSON / KML / KMZ / CSV など異なるソース形式の差異をこの型で吸収する。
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

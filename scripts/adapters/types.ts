/**
 * 外部データソースから原本ファイルを自動取得するアダプタの共通インターフェース定義。
 * 将来 loca.ash.jp 以外のサイトや形式を追加する際も、CLI 本体を変えずにアダプタ追加だけで拡張できる。
 */

export type ExportFormat = 'geojson' | 'kml' | 'gpx';
export type ExportStyleMode = 'with' | 'without';

export interface RawFetchOptions {
  /** 取得元の起点 URL（例: キャスト一覧ページ） */
  readonly sourceUrl: string;
  /** 原本ファイルの保存先ディレクトリ（絶対パス） */
  readonly outputDir: string;
  /** 原本管理台帳 YAML のパス（絶対パス） */
  readonly indexPath: string;
  /** リポジトリルートディレクトリ（台帳の相対パス計算用） */
  readonly repoRoot: string;
  /** 出力フォーマット */
  readonly format: ExportFormat;
  /** エクスポート時のスタイル付与有無 */
  readonly style: ExportStyleMode;
  /** リクエスト間の待機ミリ秒（サーバー負荷対策） */
  readonly delayMs: number;
  /** 取得上限件数（未指定時は全件） */
  readonly limit: number | undefined;
  /** 特定作品IDのみに絞り込む場合の ID 一覧 */
  readonly workIds: readonly string[];
  /** 既存ファイルが存在する場合も強制上書きするか */
  readonly force: boolean;
  /** true の場合は取得対象一覧の表示のみ行いファイル保存・台帳更新しない */
  readonly dryRun: boolean;
  /** true の場合はブラウザ画面を表示して実行する */
  readonly headed: boolean;
  /** Playwright で起動するブラウザチャネル（例: chrome） */
  readonly browserChannel: string | undefined;
}

export interface FetchFailureItem {
  readonly workId: string;
  readonly title: string;
  readonly reason: string;
}

export interface RawFetchSummary {
  readonly sourceId: string;
  readonly totalDiscovered: number;
  readonly targeted: number;
  readonly downloaded: number;
  readonly skipped: number;
  readonly failed: readonly FetchFailureItem[];
}

export interface RawFetchAdapter {
  readonly sourceId: string;
  readonly defaultSourceUrl: string;
  readonly defaultOutputSubDir: string;
  fetch(options: RawFetchOptions): Promise<RawFetchSummary>;
}

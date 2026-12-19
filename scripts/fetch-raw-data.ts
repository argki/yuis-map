import path from 'node:path';
import { parseArgs } from 'node:util';
import { locaAshFetchAdapter } from './adapters/loca-ash/fetcher.js';
import type {
  ExportFormat,
  ExportStyleMode,
  RawFetchAdapter,
  RawFetchOptions,
} from './adapters/types.js';
import { parsePositiveIntOption, parseStringListOption } from './lib/cli-args.js';

/**
 * 利用可能なデータソース別取得アダプタのレジストリ。
 * 将来 loca.ash.jp 以外のサイトを追加する場合はここへアダプタを登録するだけで CLI を再利用できる。
 */
const ADAPTERS: Readonly<Record<string, RawFetchAdapter>> = {
  [locaAshFetchAdapter.sourceId]: locaAshFetchAdapter,
};

const VALID_FORMATS: readonly ExportFormat[] = ['geojson', 'kml', 'gpx'];
const VALID_STYLES: readonly ExportStyleMode[] = ['with', 'without'];
const DEFAULT_DELAY_MS = 3500;
const MIN_DELAY_MS = 1000;

function printHelp(): void {
  const sourceList = Object.keys(ADAPTERS).join(', ');
  console.log(`使い方:
  npm run data:fetch -- [オプション]

説明:
  実ブラウザ（Playwright）で公式のロケ地マップ「エクスポート」UI を安全間隔で操作し、
  原本ファイルを data/raw/<source-id>/ へ保存したうえで data/raw/index.yml を自動更新します。

オプション:
  --source <id>              取得アダプタ種別（デフォルト: loca-ash / 利用可能: ${sourceList}）
  --url <url>                取得元の起点ページ URL（例: 別のキャスト一覧ページにも再利用可能）
  --output <dir>             原本ファイルの保存先ディレクトリ（デフォルト: data/raw/<source-id>）
  --index <path>             原本管理台帳 YAML のパス（デフォルト: data/raw/index.yml）
  --format <geojson|kml|gpx> エクスポート形式（デフォルト: geojson）
  --style <with|without>     エクスポートのスタイル有無（デフォルト: with）
  --delay-ms <ms>            作品間の待機ミリ秒（デフォルト: ${DEFAULT_DELAY_MS}, 最小: ${MIN_DELAY_MS}）
  --limit <n>                最大取得件数（動作確認の 1 件テスト等に使用）
  --work-id <id>             特定作品IDのみ取得（カンマ区切り・複数指定可）
  --force                    既存ファイルが存在しても再取得して上書きする
  --dry-run                  取得予定一覧の表示のみ行い、ファイル保存・台帳更新を行わない
  --headed                   ブラウザ画面を表示した状態で実行する
  --browser-channel <name>   Playwright のブラウザチャネル指定（例: chrome）
  --help, -h                 このヘルプを表示する

実行例:
  npm run data:fetch -- --dry-run
  npm run data:fetch -- --limit 1
  npm run data:fetch -- --work-id d201610_nigehaji --format geojson
  npm run data:fetch`);
}

function parseFormat(raw: string | undefined): ExportFormat {
  if (raw === undefined) {
    return 'geojson';
  }
  if ((VALID_FORMATS as readonly string[]).includes(raw)) {
    return raw as ExportFormat;
  }
  throw new Error(
    `オプション --format には ${VALID_FORMATS.join(' / ')} のいずれかを指定してください（指定値: ${raw}）`,
  );
}

function parseStyle(raw: string | undefined): ExportStyleMode {
  if (raw === undefined) {
    return 'with';
  }
  if ((VALID_STYLES as readonly string[]).includes(raw)) {
    return raw as ExportStyleMode;
  }
  throw new Error(
    `オプション --style には ${VALID_STYLES.join(' / ')} のいずれかを指定してください（指定値: ${raw}）`,
  );
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      url: { type: 'string' },
      output: { type: 'string' },
      index: { type: 'string' },
      format: { type: 'string' },
      style: { type: 'string' },
      'delay-ms': { type: 'string' },
      limit: { type: 'string' },
      'work-id': { type: 'string', multiple: true },
      force: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      headed: { type: 'boolean', default: false },
      'browser-channel': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return;
  }

  const sourceId = values.source ?? 'loca-ash';
  const adapter = ADAPTERS[sourceId];
  if (!adapter) {
    throw new Error(
      `未対応の --source が指定されました: ${sourceId}（利用可能: ${Object.keys(ADAPTERS).join(', ')}）`,
    );
  }

  const repoRoot = process.cwd();
  const delayMs = parsePositiveIntOption(
    values['delay-ms'],
    '--delay-ms',
    DEFAULT_DELAY_MS,
    MIN_DELAY_MS,
  );
  const limit =
    values.limit !== undefined ? parsePositiveIntOption(values.limit, '--limit', 1, 1) : undefined;
  const workIds = parseStringListOption(values['work-id']);

  const options: RawFetchOptions = {
    sourceUrl: values.url ?? adapter.defaultSourceUrl,
    outputDir: path.resolve(repoRoot, values.output ?? adapter.defaultOutputSubDir),
    indexPath: path.resolve(repoRoot, values.index ?? 'data/raw/index.yml'),
    repoRoot,
    format: parseFormat(values.format),
    style: parseStyle(values.style),
    delayMs,
    limit,
    workIds,
    force: values.force,
    dryRun: values['dry-run'],
    headed: values.headed,
    browserChannel: values['browser-channel'],
  };

  const summary = await adapter.fetch(options);

  console.log('\n=== 原本取得サマリー ===');
  console.log(`ソースID: ${summary.sourceId}`);
  console.log(`検出作品数: ${summary.totalDiscovered}件`);
  console.log(`処理対象数: ${summary.targeted}件`);
  console.log(`新規/更新保存: ${summary.downloaded}件`);
  console.log(`スキップ: ${summary.skipped}件`);
  console.log(`失敗: ${summary.failed.length}件`);

  if (summary.failed.length > 0) {
    console.error('\n失敗した作品一覧:');
    for (const item of summary.failed) {
      console.error(`  - ${item.workId} (${item.title}): ${item.reason}`);
    }
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

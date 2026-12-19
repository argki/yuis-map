import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type Browser, chromium, type Page } from 'playwright';
import { sleep } from '../../lib/cli-args.js';
import {
  computeSha256,
  loadRawIndex,
  type RawFileRecord,
  saveRawIndex,
  toRepoRelativePosixPath,
  upsertRawFileRecords,
} from '../../lib/raw-index.js';
import type {
  ExportFormat,
  ExportStyleMode,
  FetchFailureItem,
  RawFetchAdapter,
  RawFetchOptions,
  RawFetchSummary,
} from '../types.js';
import {
  type LocaAshWorkEntry,
  normalizeCastWorks,
  type RawCastWorkLink,
  validateExportedContent,
} from './parser.js';

const DEFAULT_CAST_URL = 'https://loca.ash.jp/cast/argkyuix.htm';
const DEFAULT_OUTPUT_SUBDIR = 'data/raw/loca-ash';
const MENU_BUTTON_SELECTOR = '#m-id-18-icon';
const EXPORT_MENU_SELECTOR = '#m-id-14';
const FORMAT_SELECT_SELECTOR = 'select[name="format"]';
const STYLE_RADIO_SELECTOR = 'input[name="outputStyle"]';
const NAVIGATION_TIMEOUT_MS = 30_000;
const EXPORT_TIMEOUT_MS = 20_000;

/**
 * ファイルの存在有無を確認するヘルパー。
 */
async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Playwright ブラウザを起動する。
 * 追加バイナリ導入を最小限に抑えるため、チャネル未指定時は導入済みのシステム Chrome を優先試行し、
 * 存在しない場合は Playwright 同梱 Chromium へフォールバックする。
 */
async function launchBrowser(
  headed: boolean,
  browserChannel: string | undefined,
): Promise<Browser> {
  if (browserChannel) {
    return chromium.launch({ headless: !headed, channel: browserChannel });
  }

  try {
    return await chromium.launch({ headless: !headed, channel: 'chrome' });
  } catch {
    try {
      return await chromium.launch({ headless: !headed });
    } catch (fallbackError: unknown) {
      const detail = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
      throw new Error(
        `Playwright でブラウザを起動できませんでした。Google Chrome が未導入の場合は "npx playwright install chromium" を実行してください。\n詳細: ${detail}`,
      );
    }
  }
}

/**
 * キャスト一覧ページを開き、作品テーブルから全作品エントリを抽出する。
 */
async function discoverWorks(page: Page, castUrl: string): Promise<LocaAshWorkEntry[]> {
  const response = await page.goto(castUrl, {
    waitUntil: 'domcontentloaded',
    timeout: NAVIGATION_TIMEOUT_MS,
  });
  if (!response || response.status() >= 400) {
    throw new Error(
      `出演作品一覧ページの読み込みに失敗しました (HTTP ${response?.status() ?? 'unknown'}): ${castUrl}`,
    );
  }

  const rawLinks = await page.evaluate((): RawCastWorkLink[] => {
    const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/info/"]'));
    return anchors.map((anchor) => {
      const row = anchor.closest('tr');
      // キャストページのテーブルは [作品名, 制作年, キャスト・スタッフ] の 3 列構成
      const cells = row ? Array.from(row.querySelectorAll('td')) : [];
      const yearCellText = cells.length >= 2 ? (cells[1]?.textContent ?? null) : null;
      return {
        href: anchor.getAttribute('href') ?? '',
        title: anchor.textContent ?? '',
        yearText: yearCellText,
      };
    });
  });

  const works = normalizeCastWorks(rawLinks, page.url());
  if (works.length === 0) {
    throw new Error(`対象ページから作品リンクを1件も抽出できませんでした: ${castUrl}`);
  }
  return works;
}

/**
 * ASH 地図（view.ash.jp/map/edit.htm）のエクスポートダイアログでスタイル有無ラジオボタンを選択する。
 */
async function selectExportStyle(page: Page, style: ExportStyleMode): Promise<void> {
  const radios = page.locator(STYLE_RADIO_SELECTOR);
  const count = await radios.count();
  if (count === 0) {
    return;
  }

  const targetLabelKeyword = style === 'with' ? 'スタイルあり' : 'スタイルなし';
  const matchedByLabel = page.locator('label', { hasText: targetLabelKeyword }).locator('input');
  if ((await matchedByLabel.count()) > 0) {
    await matchedByLabel.first().check();
    return;
  }

  // ラベル構造が異なる場合のフォールバック（0番目=スタイルあり、1番目=スタイルなし）
  const fallbackIndex = style === 'with' ? 0 : Math.min(1, count - 1);
  await radios.nth(fallbackIndex).check();
}

/**
 * 1作品分のロケ地マップを開き、公式「エクスポート」UI 経由でダウンロードした原本テキストを返す。
 */
async function exportSingleWorkViaOfficialUi(
  page: Page,
  work: LocaAshWorkEntry,
  format: ExportFormat,
  style: ExportStyleMode,
): Promise<Buffer> {
  const response = await page.goto(work.locaMapUrl, {
    waitUntil: 'networkidle',
    timeout: NAVIGATION_TIMEOUT_MS,
  });
  if (!response || response.status() >= 400) {
    throw new Error(
      `ロケ地マップの読み込みに失敗しました (HTTP ${response?.status() ?? 'unknown'})`,
    );
  }

  // ASH 地図（view.ash.jp）への遷移完了とメニュー描画を待機する
  const menuButton = page.locator(MENU_BUTTON_SELECTOR);
  await menuButton.waitFor({ state: 'visible', timeout: EXPORT_TIMEOUT_MS });
  await menuButton.click();

  const exportMenuItem = page.locator(EXPORT_MENU_SELECTOR);
  await exportMenuItem.waitFor({ state: 'visible', timeout: EXPORT_TIMEOUT_MS });
  await exportMenuItem.click();

  // 「ファイル出力(一括)」ダイアログ内で形式とスタイルを選択する
  const formatSelect = page.locator(FORMAT_SELECT_SELECTOR);
  await formatSelect.waitFor({ state: 'visible', timeout: EXPORT_TIMEOUT_MS });
  await formatSelect.selectOption(format);
  await selectExportStyle(page, style);

  // ダイアログ内の OK ボタンをクリックしてクライアント生成ダウンロードを受信する
  const dialogContainer = formatSelect.locator(
    'xpath=ancestor::*[.//button or .//input[@type="button"]][1]',
  );
  const okButton = dialogContainer
    .locator('button, input[type="button"], input[type="submit"]')
    .filter({ hasText: /^OK$/i })
    .first();

  const okButtonCount = await okButton.count();
  const triggerButton =
    okButtonCount > 0 ? okButton : page.getByRole('button', { name: /^OK$/i }).first();

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: EXPORT_TIMEOUT_MS }),
    triggerButton.click(),
  ]);

  const downloadedTempPath = await download.path();
  if (!downloadedTempPath) {
    const failureReason = await download.failure();
    throw new Error(`ダウンロード一時ファイルの取得に失敗しました (${failureReason ?? 'unknown'})`);
  }
  return readFile(downloadedTempPath);
}

/**
 * 全国ロケ地ガイド（loca.ash.jp）＋ ASH 地図（view.ash.jp）向けの原本取得アダプタ。
 * キャスト一覧 URL を引数で差し替えることで、他の俳優ページにもそのまま再利用できる。
 */
export const locaAshFetchAdapter: RawFetchAdapter = {
  sourceId: 'loca-ash',
  defaultSourceUrl: DEFAULT_CAST_URL,
  defaultOutputSubDir: DEFAULT_OUTPUT_SUBDIR,

  async fetch(options: RawFetchOptions): Promise<RawFetchSummary> {
    const browser = await launchBrowser(options.headed, options.browserChannel);
    const failures: FetchFailureItem[] = [];
    let downloadedCount = 0;
    let skippedCount = 0;

    try {
      const context = await browser.newContext({ acceptDownloads: true });
      const page = await context.newPage();

      console.log(`作品一覧を取得中: ${options.sourceUrl}`);
      const allWorks = await discoverWorks(page, options.sourceUrl);
      console.log(`検出した作品数: ${allWorks.length}件`);

      // --work-id による対象絞り込み
      const workIdSet = new Set(options.workIds);
      let targetWorks =
        workIdSet.size > 0 ? allWorks.filter((work) => workIdSet.has(work.workId)) : allWorks;

      if (workIdSet.size > 0) {
        const missingIds = options.workIds.filter(
          (id) => !allWorks.some((work) => work.workId === id),
        );
        if (missingIds.length > 0) {
          console.warn(`警告: ページ内に見つからない作品IDがありました: ${missingIds.join(', ')}`);
        }
      }

      // --limit による件数上限（1件テスト等の動作確認用）
      if (options.limit !== undefined) {
        targetWorks = targetWorks.slice(0, options.limit);
      }

      if (options.dryRun) {
        console.log(`\n[DRY-RUN] 対象 ${targetWorks.length}件（保存形式: ${options.format}）`);
        for (const work of targetWorks) {
          const targetFilePath = path.join(options.outputDir, `${work.workId}.${options.format}`);
          const exists = await fileExists(targetFilePath);
          const actionLabel = exists && !options.force ? 'スキップ予定（既存）' : '取得予定';
          console.log(
            `  - [${actionLabel}] ${work.workId} | ${work.title} (${work.year ?? '年不明'} / ${work.categoryLabel}) -> ${work.locaMapUrl}`,
          );
          if (exists && !options.force) {
            skippedCount += 1;
          }
        }
        return {
          sourceId: this.sourceId,
          totalDiscovered: allWorks.length,
          targeted: targetWorks.length,
          downloaded: 0,
          skipped: skippedCount,
          failed: [],
        };
      }

      await mkdir(options.outputDir, { recursive: true });
      let currentIndexDoc = await loadRawIndex(options.indexPath);

      for (let i = 0; i < targetWorks.length; i += 1) {
        const work = targetWorks[i];
        if (!work) {
          continue;
        }
        const outputFilePath = path.join(options.outputDir, `${work.workId}.${options.format}`);
        const exists = await fileExists(outputFilePath);

        if (exists && !options.force) {
          skippedCount += 1;
          console.log(
            `[${i + 1}/${targetWorks.length}] スキップ（既存）: ${work.workId} (${work.title})`,
          );
          continue;
        }

        console.log(
          `[${i + 1}/${targetWorks.length}] 取得中: ${work.workId} (${work.title}) -> ${work.locaMapUrl}`,
        );

        try {
          const fileBuffer = await exportSingleWorkViaOfficialUi(
            page,
            work,
            options.format,
            options.style,
          );
          const contentText = fileBuffer.toString('utf-8');
          const validation = validateExportedContent(contentText, options.format);
          if (!validation.valid) {
            throw new Error(validation.errorMessage ?? 'ダウンロード内容の検証に失敗しました。');
          }

          await writeFile(outputFilePath, fileBuffer);

          // 途中中断しても取得済みファイルが台帳から漏れないよう1作品ごとに冪等更新する
          const record: RawFileRecord = {
            ソースID: this.sourceId,
            作品ID: work.workId,
            作品タイトル: work.title,
            作品種別: work.categoryLabel,
            制作年: work.year,
            ファイルパス: toRepoRelativePosixPath(options.repoRoot, outputFilePath),
            形式: options.format,
            地点数: validation.spotCount,
            ファイルサイズ: fileBuffer.byteLength,
            SHA256: computeSha256(fileBuffer),
            取得元ページURL: work.workPageUrl,
            ロケ地マップURL: work.locaMapUrl,
            取得日時: new Date().toISOString(),
            備考: `ASH地図公式エクスポート（形式: ${options.format}, スタイル: ${options.style}）`,
          };
          currentIndexDoc = upsertRawFileRecords(currentIndexDoc, [record]);
          await saveRawIndex(options.indexPath, currentIndexDoc);

          downloadedCount += 1;
          console.log(
            `  -> 保存完了: ${record.ファイルパス}（地点数: ${record.地点数 ?? '不明'}, サイズ: ${record.ファイルサイズ} bytes）`,
          );
        } catch (error: unknown) {
          const reason = error instanceof Error ? error.message : String(error);
          failures.push({ workId: work.workId, title: work.title, reason });
          console.error(`  -> 取得失敗 (${work.workId}): ${reason}`);
        }

        // 最後の作品以外はサーバー負荷配慮のため一定間隔を空ける
        if (i < targetWorks.length - 1) {
          await sleep(options.delayMs);
        }
      }

      await context.close();
      return {
        sourceId: this.sourceId,
        totalDiscovered: allWorks.length,
        targeted: targetWorks.length,
        downloaded: downloadedCount,
        skipped: skippedCount,
        failed: failures,
      };
    } finally {
      await browser.close();
    }
  },
};

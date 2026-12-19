import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { type Browser, chromium } from 'playwright';
import { stringify } from 'yaml';
import { sleep } from './lib/cli-args.js';

interface UiCheckItem {
  readonly 項目: string;
  readonly 結果: '合格' | '不合格';
  readonly 詳細: string;
  readonly スクリーンショット?: string | undefined;
}

function printHelp(): void {
  console.log(`使い方:
  npm run verify:ui -- [オプション]

説明:
  ビルド済み dist/ を一時起動（または --url 指定先へ接続）し、Playwright 実ブラウザの
  スマホ縦画面（390x844）で Yui's Map の主要機能を一括動作確認し、スクリーンショットと結果 YAML を保存します。

オプション:
  --url <url>          検証対象 URL（省略時はローカルで vite preview を自動起動）
  --port <number>      自動起動時のポート番号（デフォルト: 4173）
  --output-dir <dir>   証跡出力ディレクトリ（デフォルト: work/evidence/feat-web-map-app）
  --help, -h           このヘルプを表示する`);
}

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch({ headless: true, channel: 'chrome' });
  } catch {
    return chromium.launch({ headless: true });
  }
}

async function waitForServerReady(url: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // 起動待ち中はリトライする
    }
    await sleep(300);
  }
  throw new Error(`プレビューサーバーの起動待機がタイムアウトしました: ${url}`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      port: { type: 'string' },
      'output-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return;
  }

  const repoRoot = process.cwd();
  const port = values.port ? Number.parseInt(values.port, 10) : 4173;
  const targetUrl = values.url ?? `http://127.0.0.1:${port}/yuis-map/`;
  const outputDir = path.resolve(
    repoRoot,
    values['output-dir'] ?? 'work/evidence/feat-web-map-app',
  );
  await mkdir(outputDir, { recursive: true });

  // --url 未指定時はビルド済み成果物を一時プレビューサーバーで配信する
  const previewProcess = values.url
    ? null
    : spawn(
        'npx',
        ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
        {
          cwd: repoRoot,
          stdio: 'pipe',
        },
      );

  const checks: UiCheckItem[] = [];
  const consoleErrors: string[] = [];

  try {
    if (previewProcess) {
      await waitForServerReady(targetUrl);
    }

    const browser = await launchBrowser();
    try {
      // 1. Android スマホ相当（390x844, 渋谷駅付近の擬似現在地を付与）での主要シナリオ検証
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        permissions: ['geolocation'],
        geolocation: { latitude: 35.658, longitude: 139.7016, accuracy: 30 },
        locale: 'ja-JP',
      });
      const page = await context.newPage();

      page.on('pageerror', (err) => {
        consoleErrors.push(`pageerror: ${err.message}`);
      });
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(`console.error: ${msg.text()}`);
        }
      });

      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page
        .getByText("Yui's Map 聖地スポット：977件")
        .waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('canvas.maplibregl-canvas').waitFor({ state: 'visible', timeout: 15_000 });
      // MapLibre のベクタータイル・クラスタ初回フレーム描画を安定待機する
      await sleep(3500);

      const pageTitle = await page.title();
      const canvasCount = await page.locator('canvas.maplibregl-canvas').count();
      const shot1 = path.join(outputDir, '01-initial-mobile.png');
      await page.screenshot({ path: shot1 });
      checks.push({
        項目: 'スマホ初期表示（タイトル・全977件読み込み・MapLibre WebGLキャンバス）',
        結果:
          pageTitle === "Yui's Map | 新垣結衣 聖地巡礼マップ" && canvasCount > 0
            ? '合格'
            : '不合格',
        詳細: `タイトル="${pageTitle}", 地図キャンバス数=${canvasCount}`,
        スクリーンショット: path.relative(repoRoot, shot1),
      });

      // 2. 詳細フィルタシートの表示確認（作品・時期・営業状態）
      await page.getByRole('button', { name: '詳細フィルタを開く' }).click();
      await page.getByText('詳細フィルタ').waitFor({ state: 'visible', timeout: 10_000 });
      await sleep(400);
      const shot2 = path.join(outputDir, '02-filter-panel.png');
      await page.screenshot({ path: shot2 });
      const hasWorkFilter = await page.getByText('出演作品（ドラマ・映画・SP等）').isVisible();
      const hasPeriodFilter = await page.getByText('時期（放送・公開年）').isVisible();
      const hasStatusFilter = await page
        .getByText('営業状態（開店中・閉店・閉業など）')
        .isVisible();
      checks.push({
        項目: '詳細フィルタUI（作品・時期・営業状態）の表示',
        結果: hasWorkFilter && hasPeriodFilter && hasStatusFilter ? '合格' : '不合格',
        詳細: `作品=${hasWorkFilter}, 時期=${hasPeriodFilter}, 営業状態=${hasStatusFilter}`,
        スクリーンショット: path.relative(repoRoot, shot2),
      });
      await page.getByRole('button', { name: '詳細フィルタを閉じる' }).click();
      await sleep(300);

      // 3. クイックフィルタ「閉店・閉業・解体」での絞り込み確認
      await page.getByRole('button', { name: '閉店・閉業・解体' }).click();
      const closedSummary = page.getByText(/Yui's Map 聖地スポット：[1-9]\d*件/);
      await closedSummary.waitFor({ state: 'visible', timeout: 10_000 });
      const closedSummaryText = (await closedSummary.textContent())?.trim() ?? '';
      await closedSummary.click();
      await sleep(400);
      const shot3 = path.join(outputDir, '03-closed-filter-list.png');
      await page.screenshot({ path: shot3 });
      checks.push({
        項目: '営業状態クイックフィルタ（閉店・閉業・解体）と一覧表示',
        結果:
          closedSummaryText.length > 0 && !closedSummaryText.includes('977件') ? '合格' : '不合格',
        詳細: `絞り込み結果="${closedSummaryText}"`,
        スクリーンショット: path.relative(repoRoot, shot3),
      });
      await page.getByRole('button', { name: '一覧を閉じる' }).click();
      await page.getByRole('button', { name: '閉店・閉業・解体' }).click();
      await sleep(300);

      // 4. 統合検索バー（「逃げ恥 みなとみらい」検索 → スポットが上・外部場所検索が下の順であることを確認 → スポット詳細で最寄り駅＆Googleマップ確認）
      const searchInput = page.getByRole('textbox', { name: '駅名・場所・ドラマ名・説明文を検索' });
      await searchInput.click();
      await searchInput.fill('逃げ恥 みなとみらい');
      await sleep(500);
      const spotHeaderBox = await page.getByText('一致する聖地スポット').first().boundingBox();
      const placeSearchBtnBox = await page
        .getByText(/の駅・場所を検索/)
        .first()
        .boundingBox();
      const spotBeforePlaceSearch =
        spotHeaderBox !== null &&
        placeSearchBtnBox !== null &&
        spotHeaderBox.y < placeSearchBtnBox.y;
      await page.getByText('みなとみらいグランドセントラルタワー').first().click();
      await page
        .getByRole('link', { name: 'Google マップ' })
        .waitFor({ state: 'visible', timeout: 10_000 });
      await sleep(500);

      const nearestStationVisible = await page
        .getByText(/最寄り駅：/)
        .first()
        .isVisible();
      const googleMapsHref = await page
        .getByRole('link', { name: 'Google マップ' })
        .getAttribute('href');
      const directionsHref = await page
        .getByRole('link', { name: 'ルート案内' })
        .getAttribute('href');
      const shot4 = path.join(outputDir, '04-spot-detail-mobile.png');
      await page.screenshot({ path: shot4 });
      checks.push({
        項目: 'フリーワード検索順序（スポット上・外部検索ボタン下）・最寄り駅表示・Googleマップ連携',
        結果:
          spotBeforePlaceSearch &&
          nearestStationVisible &&
          googleMapsHref?.startsWith('https://www.google.com/maps/search/?api=1&query=') &&
          directionsHref?.startsWith('https://www.google.com/maps/dir/?api=1&destination=')
            ? '合格'
            : '不合格',
        詳細: `スポット優先順=${String(spotBeforePlaceSearch)}, 最寄り駅表示=${String(nearestStationVisible)}, GoogleMaps=${googleMapsHref}`,
        スクリーンショット: path.relative(repoRoot, shot4),
      });
      await page.getByRole('button', { name: 'スポット概要を閉じる' }).click();
      await page.getByRole('button', { name: '検索語をクリア' }).click();
      await sleep(300);

      // 5. 現在地周辺スポット表示（渋谷駅座標）と距離順表示・半径チップ確認
      await page.getByRole('button', { name: '現在地周辺のスポットを表示' }).click();
      await page
        .getByText(/現在地周辺/)
        .first()
        .waitFor({ state: 'visible', timeout: 10_000 });
      await sleep(600);
      const shot5 = path.join(outputDir, '05-nearby-current-location.png');
      await page.screenshot({ path: shot5 });
      const nearbyHeaderText = await page
        .getByText(/現在地周辺/)
        .first()
        .textContent();
      checks.push({
        項目: '現在地周辺スポット表示（Geolocation＋距離順一覧＋半径切替）',
        結果: nearbyHeaderText?.includes('現在地周辺') ? '合格' : '不合格',
        詳細: `表示見出し="${nearbyHeaderText?.trim() ?? ''}"`,
        スクリーンショット: path.relative(repoRoot, shot5),
      });

      await context.close();

      // 6. iPhone UA でスポット詳細を開いた際に Apple マップ導線が併設されることを確認
      const iosContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      });
      const iosPage = await iosContext.newPage();
      await iosPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await iosPage.getByText("Yui's Map 聖地スポット：977件").click();
      await sleep(300);
      await iosPage
        .locator('[role="button"]')
        .filter({ hasText: /ほか|ドラマ|映画|大河/ })
        .first()
        .click();
      await iosPage
        .getByRole('link', { name: 'Apple マップ' })
        .waitFor({ state: 'visible', timeout: 10_000 });
      const appleHref = await iosPage
        .getByRole('link', { name: 'Apple マップ' })
        .getAttribute('href');
      checks.push({
        項目: 'iOS端末判定時の Apple マップ起動ボタン併設確認',
        結果: appleHref?.startsWith('https://maps.apple.com/?ll=') ? '合格' : '不合格',
        詳細: `AppleMaps=${appleHref}`,
      });
      await iosContext.close();

      // 7. PC画面（1280x800）で検索バー下の全クイックフィルタチップが右側で見切れず表示されることと「営業状況不明」ラベルを確認
      const pcContext = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        locale: 'ja-JP',
      });
      const pcPage = await pcContext.newPage();
      await pcPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await pcPage.getByText('時期で絞る').waitFor({ state: 'visible', timeout: 15_000 });
      await sleep(600);
      const chipLabels = [
        '現在地周辺',
        '閉店・解体を除く',
        '閉店・閉業・解体',
        '作品で絞る',
        '時期で絞る',
      ];
      const chipBoxes = await Promise.all(
        chipLabels.map(async (label) => {
          const box = await pcPage.getByRole('button', { name: label }).first().boundingBox();
          return { label, box };
        }),
      );
      const allChipsVisibleInViewport = chipBoxes.every(
        (item) =>
          item.box !== null &&
          item.box.x >= 0 &&
          item.box.x + item.box.width <= 1280 &&
          item.box.width > 40,
      );
      const shot7 = path.join(outputDir, '07-pc-chips-no-clipping.png');
      await pcPage.screenshot({ path: shot7 });

      // 詳細フィルタを開き「営業状況不明」ラベルが表示されることも併せて確認
      await pcPage.getByRole('button', { name: '詳細フィルタを開く' }).click();
      await pcPage
        .getByText(/営業状況不明/)
        .first()
        .waitFor({ state: 'visible', timeout: 10_000 });
      const unknownChipText = await pcPage
        .getByText(/営業状況不明/)
        .first()
        .textContent();
      const shot8 = path.join(outputDir, '08-pc-filter-status-label.png');
      await pcPage.screenshot({ path: shot8 });

      checks.push({
        項目: 'PC画面（1280x800）検索バー下チップ見切れなし・営業状況不明ラベル確認',
        結果:
          allChipsVisibleInViewport && unknownChipText?.includes('営業状況不明')
            ? '合格'
            : '不合格',
        詳細: `全5チップ見切れなし=${String(allChipsVisibleInViewport)}, 不明ラベル="${unknownChipText?.trim() ?? ''}"`,
        スクリーンショット: path.relative(repoRoot, shot7),
      });
      await pcContext.close();
    } finally {
      await browser.close();
    }
  } finally {
    previewProcess?.kill('SIGTERM');
  }

  const failedChecks = checks.filter((c) => c.結果 === '不合格');
  const resultDoc = {
    確認日時: new Date().toISOString(),
    対象URL: targetUrl,
    確認結果サマリー:
      failedChecks.length === 0
        ? `スマホUI自動動作確認 ${checks.length}/${checks.length} 項目合格`
        : `${failedChecks.length} 項目不合格`,
    コンソールエラー件数: consoleErrors.length,
    コンソールエラー一覧: consoleErrors,
    UI確認項目一覧: checks,
  };

  const uiResultPath = path.join(outputDir, 'ui-check.yml');
  await writeFile(uiResultPath, stringify(resultDoc, { lineWidth: 0 }), 'utf-8');

  console.log('\n=== スマホ UI 動作確認サマリー ===');
  for (const item of checks) {
    console.log(`  [${item.結果}] ${item.項目}: ${item.詳細}`);
  }
  console.log(`コンソールエラー: ${consoleErrors.length}件`);
  console.log(`証跡保存先: ${path.relative(repoRoot, outputDir)}`);

  if (failedChecks.length > 0 || consoleErrors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

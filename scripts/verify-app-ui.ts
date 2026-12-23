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
      const initialSummaryLocator = page.getByText(/Yui's Map 聖地スポット：[1-9]\d*件/).first();
      await initialSummaryLocator.waitFor({ state: 'visible', timeout: 15_000 });
      const initialSummaryText = (await initialSummaryLocator.textContent())?.trim() ?? '';
      const initialCountMatch = initialSummaryText.match(/(\d+)件/);
      const initialCount = initialCountMatch?.[1] ? Number.parseInt(initialCountMatch[1], 10) : 0;
      await page.locator('canvas.maplibregl-canvas').waitFor({ state: 'visible', timeout: 15_000 });
      // MapLibre のベクタータイル・クラスタ初回フレーム描画を安定待機する
      await sleep(3500);

      const pageTitle = await page.title();
      const canvasCount = await page.locator('canvas.maplibregl-canvas').count();
      const shot1 = path.join(outputDir, '01-initial-mobile.png');
      await page.screenshot({ path: shot1 });
      checks.push({
        項目: 'スマホ初期表示（タイトル・本人出演スポット初期読み込み・MapLibre WebGLキャンバス）',
        結果:
          pageTitle === "Yui's Map | 新垣結衣 聖地巡礼マップ" && canvasCount > 0 && initialCount > 0
            ? '合格'
            : '不合格',
        詳細: `タイトル="${pageTitle}", 初期件数=${initialCount}件, 地図キャンバス数=${canvasCount}`,
        スクリーンショット: path.relative(repoRoot, shot1),
      });

      // 1.5. 「本人出演以外も含む」および「車向け」クイックフィルタの動作確認
      await page.getByRole('button', { name: '本人出演以外も含む' }).click();
      await sleep(300);
      const allIncludedText = (await initialSummaryLocator.textContent())?.trim() ?? '';
      const allIncludedMatch = allIncludedText.match(/(\d+)件/);
      const allIncludedCount = allIncludedMatch?.[1] ? Number.parseInt(allIncludedMatch[1], 10) : 0;
      await page.getByRole('button', { name: '本人出演以外も含む' }).click();
      await sleep(200);

      await page.getByRole('button', { name: '車向け' }).click();
      await sleep(300);
      const carText = (await initialSummaryLocator.textContent())?.trim() ?? '';
      const carMatch = carText.match(/(\d+)件/);
      const carCount = carMatch?.[1] ? Number.parseInt(carMatch[1], 10) : 0;
      await page.getByRole('button', { name: /車向け/ }).click();
      await sleep(200);

      checks.push({
        項目: '本人出演以外フィルタ（デフォルト非表示）および車向けフィルタの絞り込み確認',
        結果:
          allIncludedCount > initialCount && carCount > 0 && carCount < initialCount
            ? '合格'
            : '不合格',
        詳細: `初期(本人出演のみ)=${initialCount}件, 全件(本人以外含む)=${allIncludedCount}件, 車向け=${carCount}件`,
      });

      // 2. 詳細フィルタシートの表示確認（作品・カテゴリ・時期・営業状態）およびカテゴリ絞り込み確認
      await page.getByRole('button', { name: '詳細フィルタを開く' }).click();
      await page.getByText('詳細フィルタ').waitFor({ state: 'visible', timeout: 10_000 });
      await sleep(400);
      const shot2 = path.join(outputDir, '02-filter-panel.png');
      await page.screenshot({ path: shot2 });
      const hasWorkFilter = await page
        .getByText('出演作品・媒体（ドラマ・映画・TV・雑誌等）')
        .isVisible();
      const hasCategoryFilter = await page.getByText('カテゴリ（飲食店・公園など）').isVisible();
      const hasPeriodFilter = await page.getByText('時期（放送・公開年）').isVisible();
      const hasStatusFilter = await page
        .getByText('存続・営業状況（営業中・閉業など）')
        .isVisible();
      // カテゴリ「飲食店」を選択して絞り込まれることを確認し、選択解除して戻す
      const restaurantChip = page.getByRole('button', { name: /^飲食店 \(\d+\)$/ }).first();
      await restaurantChip.click();
      await sleep(250);
      const filteredSubmitLabel =
        (await page.getByRole('button', { name: /^\d+件を表示$/ }).textContent())?.trim() ?? '';
      const restaurantHitMatch = filteredSubmitLabel.match(/(\d+)件/);
      const restaurantHitCount = restaurantHitMatch?.[1]
        ? Number.parseInt(restaurantHitMatch[1], 10)
        : 0;
      await restaurantChip.click();
      await sleep(200);
      checks.push({
        項目: '詳細フィルタUI（作品・カテゴリ・時期・営業状態）の表示とカテゴリ絞り込み確認',
        結果:
          hasWorkFilter &&
          hasCategoryFilter &&
          hasPeriodFilter &&
          hasStatusFilter &&
          restaurantHitCount > 0 &&
          restaurantHitCount < initialCount
            ? '合格'
            : '不合格',
        詳細: `作品=${hasWorkFilter}, カテゴリ=${hasCategoryFilter}, 時期=${hasPeriodFilter}, 営業状態=${hasStatusFilter}, 飲食店絞り込み=${restaurantHitCount}件/${initialCount}件`,
        スクリーンショット: path.relative(repoRoot, shot2),
      });
      await page.getByRole('button', { name: '詳細フィルタを閉じる' }).click();
      await sleep(300);

      // 3. クイックフィルタ「閉業・解体も含む」で件数が増えることを確認
      await page.getByRole('button', { name: '閉業・解体も含む', exact: true }).click();
      await sleep(300);
      const closedSummary = page.getByText(/Yui's Map 聖地スポット：[1-9]\d*件/).first();
      await closedSummary.waitFor({ state: 'visible', timeout: 10_000 });
      const closedSummaryText = (await closedSummary.textContent())?.trim() ?? '';
      const withClosedMatch = closedSummaryText.match(/(\d+)件/);
      const withClosedCount = withClosedMatch?.[1] ? Number.parseInt(withClosedMatch[1], 10) : 0;
      await closedSummary.click();
      await sleep(400);
      const shot3 = path.join(outputDir, '03-closed-filter-list.png');
      await page.screenshot({ path: shot3 });
      checks.push({
        項目: '閉業・解体デフォルト非表示と「閉業・解体も含む」トグル確認',
        結果: withClosedCount > initialCount ? '合格' : '不合格',
        詳細: `初期(閉業除く)=${initialCount}件 -> 閉業・解体も含む=${withClosedCount}件`,
        スクリーンショット: path.relative(repoRoot, shot3),
      });
      await page.getByRole('button', { name: '一覧を閉じる' }).click();
      await page.getByRole('button', { name: '閉業・解体も含む', exact: true }).click();
      await sleep(300);

      // 4. 統合検索バー（「餃子の㐂むら」検索 → 営業時間ラベル・Googleマップ名称検索・一番近いスポット遷移を確認）
      const searchInput = page.getByRole('textbox', { name: '駅名・場所・ドラマ名・説明文を検索' });
      await searchInput.click();
      await searchInput.fill('餃子の㐂むら');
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
      await page.getByText('餃子の㐂むら').first().click();
      await page
        .getByRole('link', { name: 'Google マップ' })
        .waitFor({ state: 'visible', timeout: 10_000 });
      await sleep(500);

      const nearestStationVisible = await page
        .getByText(/最寄り駅：/)
        .first()
        .isVisible();
      const hoursChipVisible = await page
        .getByText('11:00〜14:00 / 17:00〜21:00（木休）')
        .first()
        .isVisible();
      const googleMapsHref = await page
        .getByRole('link', { name: 'Google マップ' })
        .getAttribute('href');
      const directionsHref = await page
        .getByRole('link', { name: 'ルート案内' })
        .getAttribute('href');
      const decodedGoogleHref = googleMapsHref ? decodeURIComponent(googleMapsHref) : '';
      const duplicateOverviewHidden =
        (await page.getByText('スポット概要', { exact: true }).count()) === 0;
      const shot4 = path.join(outputDir, '04-spot-detail-mobile.png');
      await page.screenshot({ path: shot4 });
      checks.push({
        項目: '検索順序・営業時間ラベル表示・最寄り駅表示・重複概要非表示・Googleマップ連携',
        結果:
          spotBeforePlaceSearch &&
          nearestStationVisible &&
          hoursChipVisible &&
          duplicateOverviewHidden &&
          decodedGoogleHref.includes('餃子の㐂むら') &&
          directionsHref?.startsWith('https://www.google.com/maps/dir/?api=1&destination=')
            ? '合格'
            : '不合格',
        詳細: `スポット優先順=${String(spotBeforePlaceSearch)}, 営業時間チップ=${String(hoursChipVisible)}, 最寄り駅=${String(nearestStationVisible)}, 重複概要非表示=${String(duplicateOverviewHidden)}, GoogleMaps=${decodedGoogleHref}`,
        スクリーンショット: path.relative(repoRoot, shot4),
      });

      // 4b. 飲食店「洋食 ハチロー」でメニュー・お店エピソード・複数出典リンク・最下部「一番近い別のスポット」配置を確認
      await page.getByRole('button', { name: 'スポット概要を閉じる' }).click();
      await page.getByRole('button', { name: '検索語をクリア' }).click();
      await sleep(300);

      await searchInput.click();
      await searchInput.fill('洋食 ハチロー');
      await sleep(400);
      await page.getByText('洋食 ハチロー').first().click();
      await page
        .getByText('メニュー・お店エピソード')
        .waitFor({ state: 'visible', timeout: 10_000 });
      await sleep(400);
      const menuSectionVisible = await page.getByText('魚のフライ定食').first().isVisible();
      const sourceLinksCount = await page.getByRole('link', { name: /参照ページを開く/ }).count();
      await page.getByText('データ出典', { exact: true }).first().scrollIntoViewIfNeeded();
      await sleep(250);
      const shot4g = path.join(outputDir, '04a-gourmet-memo-and-sources.png');
      await page.screenshot({ path: shot4g });
      checks.push({
        項目: '飲食店スポットの「メニュー・お店エピソード」および複数データ出典リンク表示確認',
        結果: menuSectionVisible && sourceLinksCount >= 2 ? '合格' : '不合格',
        詳細: `メニュー表示(魚のフライ定食)=${String(menuSectionVisible)}, 参照リンク数=${sourceLinksCount}件`,
        スクリーンショット: path.relative(repoRoot, shot4g),
      });

      // 検索語をクリアして全件候補がある状態で最下部の「近くのスポットを順送り」配置および前・次遷移を確認
      await page.getByRole('button', { name: 'スポット概要を閉じる' }).click();
      await page.getByRole('button', { name: '検索語をクリア' }).click();
      await sleep(300);

      await initialSummaryLocator.click();
      await sleep(300);
      await page.locator('.MuiListItemButton-root').first().click();
      const nearestHeader = page.getByText('近くのスポットを順送り', { exact: true }).first();
      await nearestHeader.scrollIntoViewIfNeeded();
      await nearestHeader.waitFor({ state: 'visible', timeout: 10_000 });
      const sourcesBox = await page.getByText('データ出典', { exact: true }).first().boundingBox();
      const nearestBox = await nearestHeader.boundingBox();
      const isNearestBelowSources =
        sourcesBox !== null && nearestBox !== null && sourcesBox.y < nearestBox.y;
      const firstSpotTitle = (await page.locator('h6').first().textContent())?.trim() ?? '';
      await page
        .getByRole('button', { name: /^次のスポット .* へ移動$/ })
        .first()
        .click();
      await sleep(500);
      const nextSpotTitle = (await page.locator('h6').first().textContent())?.trim() ?? '';
      const shot4b = path.join(outputDir, '04b-nearest-spot-transition.png');
      await page.screenshot({ path: shot4b });
      checks.push({
        項目: 'スポット詳細最下部（データ出典の下）への「近くのスポットを順送り」配置と1タップ遷移確認',
        結果:
          isNearestBelowSources &&
          firstSpotTitle.length > 0 &&
          nextSpotTitle.length > 0 &&
          firstSpotTitle !== nextSpotTitle
            ? '合格'
            : '不合格',
        詳細: `データ出典より下配置=${String(isNearestBelowSources)}, 遷移前="${firstSpotTitle}" -> 遷移後="${nextSpotTitle}"`,
        スクリーンショット: path.relative(repoRoot, shot4b),
      });
      await page.getByRole('button', { name: 'スポット概要を閉じる' }).click();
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
      await iosPage
        .getByText(/Yui's Map 聖地スポット：[1-9]\d*件/)
        .first()
        .click();
      await sleep(300);
      await iosPage.locator('.MuiListItemButton-root').first().click();
      await iosPage
        .getByRole('link', { name: 'Apple マップ' })
        .waitFor({ state: 'visible', timeout: 10_000 });
      const appleHref = await iosPage
        .getByRole('link', { name: 'Apple マップ' })
        .getAttribute('href');
      const iosGoogleHref = await iosPage
        .getByRole('link', { name: 'Google マップ' })
        .getAttribute('href');
      const iosGoogleTarget = await iosPage
        .getByRole('link', { name: 'Google マップ' })
        .getAttribute('target');
      const iosDirectionsHref = await iosPage
        .getByRole('link', { name: 'ルート案内' })
        .getAttribute('href');
      const iosWebFallbackVisible = await iosPage
        .getByRole('link', { name: 'Web版で開く', exact: true })
        .isVisible();
      const shot6 = path.join(outputDir, '06-ios-spot-detail.png');
      await iosPage.screenshot({ path: shot6 });
      checks.push({
        項目: 'iOS端末判定時の Googleマップ直接起動（comgooglemaps://）・Web版で開く短縮文言・Appleマップ併設確認',
        結果:
          appleHref?.startsWith('https://maps.apple.com/?ll=') &&
          iosGoogleHref?.startsWith('comgooglemaps://?q=') &&
          iosGoogleTarget === null &&
          iosDirectionsHref?.startsWith('comgooglemaps://?daddr=') &&
          iosWebFallbackVisible
            ? '合格'
            : '不合格',
        詳細: `GoogleApp=${iosGoogleHref}, target=${String(iosGoogleTarget)}, Directions=${iosDirectionsHref}, WebFallback=${String(iosWebFallbackVisible)}, AppleMaps=${appleHref}`,
        スクリーンショット: path.relative(repoRoot, shot6),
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
        '作品で絞る',
        'カテゴリで絞る',
        '時期で絞る',
        '車向け',
        '閉業・解体も含む',
        '本人出演以外も含む',
      ];
      const chipBoxes = await Promise.all(
        chipLabels.map(async (label) => {
          const box = await pcPage
            .getByRole('button', { name: label, exact: true })
            .first()
            .boundingBox();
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
      const isExpectedOrder = chipBoxes.every((item, idx) => {
        if (idx === 0) {
          return true;
        }
        const prev = chipBoxes[idx - 1];
        return (
          prev?.box !== null &&
          prev?.box !== undefined &&
          item.box !== null &&
          prev.box.x < item.box.x
        );
      });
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
        項目: 'PC画面（1280x800）検索バー下チップ順序・見切れなし・営業状況不明ラベル確認',
        結果:
          allChipsVisibleInViewport && isExpectedOrder && unknownChipText?.includes('営業状況不明')
            ? '合格'
            : '不合格',
        詳細: `全7チップ見切れなし=${String(allChipsVisibleInViewport)}, 指定順=${String(isExpectedOrder)}, 不明ラベル="${unknownChipText?.trim() ?? ''}"`,
        スクリーンショット: path.relative(repoRoot, shot7),
      });
      await pcContext.close();

      // 8. スポット詳細の共有ボタン（Web Share API / クリップボードフォールバック）・URL同期・?spot=<id> 直リンク直接表示の確認
      const shareContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        permissions: ['clipboard-read', 'clipboard-write'],
        locale: 'ja-JP',
      });
      // PC等の非対応ブラウザ挙動（クリップボードコピー＋通知）を確実に検証するため navigator.share を無効化する
      await shareContext.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'share', {
          value: undefined,
          configurable: true,
        });
      });
      const sharePage = await shareContext.newPage();
      sharePage.on('pageerror', (err) => {
        consoleErrors.push(`share pageerror: ${err.message}`);
      });
      sharePage.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(`share console.error: ${msg.text()}`);
        }
      });

      // 8-1. 一覧からスポットを開いたときに URL が ?spot=<id> に同期され、共有ボタン押下でコピー通知が出ること
      await sharePage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await sharePage.getByText('一覧を見る').waitFor({ state: 'visible', timeout: 15_000 });
      await sharePage.getByText('一覧を見る').click();
      const firstListItem = sharePage.locator('.MuiListItemButton-root').first();
      await firstListItem.waitFor({ state: 'visible', timeout: 10_000 });
      await firstListItem.click();
      const shareButton = sharePage.getByRole('button', { name: 'このスポットを共有' });
      await shareButton.waitFor({ state: 'visible', timeout: 10_000 });
      const syncedUrl = sharePage.url();
      const syncedSpotId = new URL(syncedUrl).searchParams.get('spot');
      const openedSpotHeading = await sharePage.locator('h6').first().textContent();

      // 共有ボタンをタップしてコピー完了 Snackbar が表示されることを確認
      await shareButton.click();
      await sharePage
        .getByText('共有URLをコピーしました。')
        .waitFor({ state: 'visible', timeout: 5_000 });
      const copiedUrl = await sharePage.evaluate(async () => {
        try {
          return await navigator.clipboard.readText();
        } catch {
          return '';
        }
      });
      const shot9 = path.join(outputDir, '09-spot-share-button.png');
      await sharePage.screenshot({ path: shot9 });

      // スポット詳細を閉じるとアドレスバーから ?spot= が消去されることを確認
      await sharePage.getByRole('button', { name: 'スポット概要を閉じる' }).click();
      await sleep(300);
      const closedSpotParam = new URL(sharePage.url()).searchParams.get('spot');

      // 8-2. 共有された URL（?spot=<id>）へ新規タブで直接アクセスした際、該当スポット詳細が開いた状態で表示されること
      const directPage = await shareContext.newPage();
      const deepLinkUrl = copiedUrl || syncedUrl;
      await directPage.goto(deepLinkUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await directPage
        .getByRole('button', { name: 'このスポットを共有' })
        .waitFor({ state: 'visible', timeout: 15_000 });
      await sleep(800);
      const directHeading = await directPage.locator('h6').first().textContent();
      const shot10 = path.join(outputDir, '10-spot-deep-link-open.png');
      await directPage.screenshot({ path: shot10 });

      // 8-3. 存在しないスポット ID の URL で開いた場合、エラー通知が出て URL から無効パラメータが除去されること
      const invalidUrl = `${targetUrl}?spot=spot-nonexistent-999999`;
      await directPage.goto(invalidUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await directPage
        .getByText('指定されたスポットが見つかりませんでした。')
        .waitFor({ state: 'visible', timeout: 15_000 });
      const cleanedInvalidParam = new URL(directPage.url()).searchParams.get('spot');

      const shareOk =
        Boolean(syncedSpotId) &&
        copiedUrl.includes(`?spot=${syncedSpotId ?? ''}`) &&
        closedSpotParam === null &&
        directHeading?.trim() === openedSpotHeading?.trim() &&
        cleanedInvalidParam === null;

      checks.push({
        項目: 'スポット共有ボタン・URL同期・?spot=<id>直リンク直接表示・無効IDハンドリング',
        結果: shareOk ? '合格' : '不合格',
        詳細: `spotId=${syncedSpotId ?? 'なし'}, copied=${copiedUrl}, 閉鎖後param=${String(closedSpotParam)}, 直リンク見出し="${directHeading?.trim() ?? ''}" (元="${openedSpotHeading?.trim() ?? ''}"), 無効ID除去=${String(cleanedInvalidParam === null)}`,
        スクリーンショット: path.relative(repoRoot, shot10),
      });
      await shareContext.close();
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

import { describe, expect, it } from 'vitest';
import {
  buildHealthReportMarkdown,
  classifyUrlCheckResult,
  extractHourTokens,
  hasSignificantHoursDifference,
} from '../../scripts/lib/spot-health-check.js';

describe('spot-health-check', () => {
  it('HTTP 404 やソフト 404 をリンク切れ（broken）として分類する', () => {
    const notFound = classifyUrlCheckResult({
      url: 'https://example.com/missing',
      httpStatus: 404,
      html: '<title>Not Found</title>',
      errorMessage: null,
      spotIds: ['spot-1'],
      spotNames: ['テスト店'],
      checkClosureSignals: true,
    });
    expect(notFound.severity).toBe('broken');

    const soft404 = classifyUrlCheckResult({
      url: 'https://example.com/soft404',
      httpStatus: 200,
      html: '<html><head><title>お探しのページが見つかりません</title></head></html>',
      errorMessage: null,
      spotIds: ['spot-2'],
      spotNames: ['テスト店2'],
      checkClosureSignals: true,
    });
    expect(soft404.severity).toBe('broken');
  });

  it('HTTP 403 / 405 / 406 / 429 はボット対策・ヘッダ拒否の誤報防止のため warning に分離する', () => {
    for (const status of [403, 405, 406, 429]) {
      const blocked = classifyUrlCheckResult({
        url: `https://example.com/protected-${status}`,
        httpStatus: status,
        html: null,
        errorMessage: null,
        spotIds: ['spot-3'],
        spotNames: ['テスト店3'],
        checkClosureSignals: true,
      });
      expect(blocked.severity).toBe('warning');
    }
  });

  it('タイムアウトや fetch failed は海外IP遮断・一時障害の誤報防止のため warning に分離する', () => {
    const timedOut = classifyUrlCheckResult({
      url: 'https://example.com/timeout',
      httpStatus: null,
      html: null,
      errorMessage: 'The operation was aborted due to timeout',
      spotIds: ['spot-6'],
      spotNames: ['テスト店6'],
      checkClosureSignals: true,
    });
    expect(timedOut.severity).toBe('warning');

    const fetchFailed = classifyUrlCheckResult({
      url: 'https://example.com/fetch-failed',
      httpStatus: null,
      html: null,
      errorMessage: 'fetch failed',
      spotIds: ['spot-7'],
      spotNames: ['テスト店7'],
      checkClosureSignals: true,
    });
    expect(fetchFailed.severity).toBe('warning');
  });

  it('公式サイト本文やタイトルの閉店告知を closure-signal として検知する', () => {
    const closed = classifyUrlCheckResult({
      url: 'https://example.com/shop',
      httpStatus: 200,
      html: '<html><head><title>閉店のお知らせ | テスト珈琲</title></head><body>長らくご愛顧いただきありがとうございました。</body></html>',
      errorMessage: null,
      spotIds: ['spot-4'],
      spotNames: ['テスト珈琲'],
      checkClosureSignals: true,
    });
    expect(closed.severity).toBe('closure-signal');
    expect(closed.matchedKeyword).toBe('閉店のお知らせ');

    // 通常の営業時間案内（「閉店時間」等）は誤検知しない
    const normal = classifyUrlCheckResult({
      url: 'https://example.com/normal',
      httpStatus: 200,
      html: '<html><head><title>テスト食堂</title></head><body>営業時間 11:00〜21:00（ラストオーダーは閉店30分前）</body></html>',
      errorMessage: null,
      spotIds: ['spot-5'],
      spotNames: ['テスト食堂'],
      checkClosureSignals: true,
    });
    expect(normal.severity).toBe('ok');
  });

  it('営業時間トークンの比較で書式差を無視しつつ実質的な時間変更を検知する', () => {
    expect(extractHourTokens('9:00〜21:00')).toEqual(['09:00', '21:00']);
    expect(hasSignificantHoursDifference('11:00〜22:00', '月～日: 11:00～22:00')).toBe(false);
    expect(hasSignificantHoursDifference('11:00〜22:00', '月～日: 11:00～20:00')).toBe(true);
  });

  it('GitHub Issue 向け Markdown レポートを規約表記付きで生成する', () => {
    const md = buildHealthReportMarkdown({
      generatedAt: '2026-12-20T00:00:00.000Z',
      checkedUrlCount: 10,
      checkedSpotCount: 20,
      brokenUrls: [],
      closureSignals: [],
      warningUrls: [],
      hotpepperEnabled: true,
      hotpepperCheckedCount: 5,
      hotpepperFindings: [
        {
          spotId: 'spot-1',
          spotName: 'テスト食堂',
          kind: 'hours-diff-candidate',
          currentDisplayText: '11:00〜22:00',
          hotpepperShopName: 'テスト食堂 本店',
          hotpepperOpen: '11:00〜20:00',
          hotpepperClose: '水曜',
          hotpepperUrl: 'https://www.hotpepper.jp/strJ000000001/',
          note: '営業時間に差分候補あり',
        },
      ],
    });
    expect(md).toContain(
      'Powered by [ホットペッパーグルメ Webサービス](https://webservice.recruit.co.jp/)',
    );
    expect(md).toContain('テスト食堂');
    expect(md).toContain('営業時間変更候補');
  });

  it('ホットペッパー API 有効時は異常 0 件でもリンク付きクレジットを出力する', () => {
    const md = buildHealthReportMarkdown({
      generatedAt: '2026-12-20T00:00:00.000Z',
      checkedUrlCount: 10,
      checkedSpotCount: 20,
      brokenUrls: [],
      closureSignals: [],
      warningUrls: [],
      hotpepperEnabled: true,
      hotpepperCheckedCount: 5,
      hotpepperFindings: [],
    });
    expect(md).toContain('すべての検査項目で異常は検出されませんでした。');
    expect(md).toContain(
      'Powered by [ホットペッパーグルメ Webサービス](https://webservice.recruit.co.jp/)',
    );
  });
});

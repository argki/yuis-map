import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { curatedMediaImportAdapter } from '../../scripts/adapters/curated-media/importer.js';
import { buildNormalizedDocuments } from '../../scripts/lib/spot-transform.js';
import { OverridesDocumentSchema } from '../../src/shared/schema/spot-schema.js';

describe('キュレーション原本アダプタ（curated-media）とマルチソース統合', () => {
  it('雑誌・テレビ番組のキュレーション YAML を検証・読み込みし、既存スポットと冪等に統合できる', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'yuis-map-curated-'));
    try {
      const yamlPath = path.join(tempDir, 'sample-media.yml');
      await writeFile(
        yamlPath,
        `ソースID: curated-media
ソース名: 雑誌・テレビ番組テスト調査
更新日: "2026-12-20"
作品一覧:
  - 作品ID: tabiiro_202412
    タイトル: 月刊 旅色 2024年12月号（三重・ウェルネス旅）
    別名一覧:
      - 旅色
      - 旅色三重
    作品種別: 雑誌・写真集
    時期:
      開始年: 2024
      開始月: 12
      終了年: null
      時期表示ラベル: 2024年12月号
      年代区分: 2020年代
    役名: null
    参照URL: https://tabiiro.jp/book/monthly/202412/
  - 作品ID: tv_pittanko_kankan
    タイトル: ぴったんこカン・カン
    別名一覧:
      - ぴったんこ
    作品種別: バラエティ
    時期:
      開始年: 2010
      開始月: 8
      終了年: 2020
      時期表示ラベル: 2010年〜2020年
      年代区分: 2010年代
    役名: null
    参照URL: https://www.tbs.co.jp/kankan/
スポット一覧:
  - 名称: 牛銀本店
    別名一覧:
      - 松阪牛 牛銀本店
    所在地:
      都道府県: 三重県
      市区町村: 松阪市
      住所: 三重県松阪市魚町1618
    座標:
      緯度: 34.578678
      経度: 136.528687
    営業状態:
      ステータス: 営業中
      補足メモ: Web確認（松阪牛すき焼きの老舗・営業中）
      最終確認日: "2026-12-20"
    カテゴリ: 飲食店
    説明: 旅色2024年12月号で松阪牛すき焼きを堪能した老舗。
    作品ID: tabiiro_202412
    検索タグ:
      - 旅色
      - 松阪牛
    出典:
      ソース名: 月刊 旅色 2024年12月号
      参照URL: https://tabiiro.jp/book/monthly/202412/
      取得日: "2026-12-20"
  - 名称: テスト共通施設
    別名一覧:
      - 共通ビル
    所在地:
      都道府県: 東京都
      市区町村: 渋谷区
      住所: 東京都渋谷区宇田川町15-1
    座標:
      緯度: 35.662017
      経度: 139.698953
    営業状態:
      ステータス: 営業中
      補足メモ: Web確認（営業中）
      最終確認日: "2026-12-20"
    カテゴリ: 商業施設
    説明: 番組ロケで訪問。
    作品ID: tv_pittanko_kankan
    時期年: 2016
    時期ラベル: 2016年10月7日放送
    検索タグ:
      - ぴったんこカン・カン
    出典:
      ソース名: ぴったんこカン・カン（2016年10月7日放送）
      参照URL: https://www.tbs.co.jp/kankan/
      取得日: "2026-12-20"
`,
        'utf-8',
      );

      const loaded = await curatedMediaImportAdapter.load({
        inputPath: tempDir,
        rawIndexPath: path.join(tempDir, 'nonexistent.yml'),
        repoRoot: tempDir,
      });

      expect(loaded.sourceFilesProcessed).toBe(1);
      expect(loaded.works).toHaveLength(2);
      expect(loaded.features).toHaveLength(2);

      // loca-ash 側の既存スポットと同名・同座標のデータを混ぜて統合と冪等性を検証
      const locaAshFeature = {
        sourceId: 'loca-ash',
        sourceName: '全国ロケ地ガイド',
        sourceFileRelativePath: 'data/raw/loca-ash/d201610_nigehaji.geojson',
        referenceUrl: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
        fetchedDate: '2026-12-19',
        spotName: 'テスト共通施設',
        rawDescription: '○ドラマのロケ地',
        lat: 35.662017,
        lng: 139.698953,
        workId: 'd201610_nigehaji',
        workTitle: '逃げるは恥だが役に立つ',
        workCategory: 'ドラマ' as const,
        workYear: 2016,
        workPeriodLabel: '2016年10月',
      };

      const locaAshWork = {
        作品ID: 'd201610_nigehaji',
        タイトル: '逃げるは恥だが役に立つ',
        別名一覧: ['逃げ恥'],
        作品種別: 'ドラマ' as const,
        時期: {
          開始年: 2016,
          開始月: 10,
          終了年: null,
          時期表示ラベル: '2016年10月',
          年代区分: '2010年代' as const,
        },
        役名: null,
        参照URL: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
      };

      const overrides = OverridesDocumentSchema.parse({});
      const forward = buildNormalizedDocuments({
        rawWorks: [locaAshWork, ...loaded.works],
        rawFeatures: [locaAshFeature, ...loaded.features],
        overrides,
      });
      const reversed = buildNormalizedDocuments({
        rawWorks: [...loaded.works, locaAshWork],
        rawFeatures: [...loaded.features, locaAshFeature],
        overrides,
      });

      // 入力順を入れ替えても完全一致（冪等性保証）
      expect(forward.spotsDoc).toEqual(reversed.spotsDoc);
      expect(forward.worksDoc).toEqual(reversed.worksDoc);

      expect(forward.mergedDuplicateCount).toBe(1);
      expect(forward.spotsDoc.スポット一覧).toHaveLength(2);

      const merged = forward.spotsDoc.スポット一覧.find((s) => s.名称 === 'テスト共通施設');
      expect(merged?.登場作品一覧).toHaveLength(2);
      expect(merged?.出典一覧).toHaveLength(2);
      expect(merged?.所在地.住所).toBe('東京都渋谷区宇田川町15-1');
      expect(merged?.営業状態.ステータス).toBe('営業中');
      expect(merged?.営業状態.最終確認日).toBe('2026-12-20');

      const tvAppearance = merged?.登場作品一覧.find((a) => a.作品ID === 'tv_pittanko_kankan');
      expect(tvAppearance?.時期年).toBe(2016);
      expect(tvAppearance?.時期ラベル).toBe('2016年10月7日放送');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

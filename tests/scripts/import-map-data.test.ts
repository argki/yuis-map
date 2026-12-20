import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ImportedRawFeature } from '../../scripts/adapters/import-types.js';
import { locaAshImportAdapter } from '../../scripts/adapters/loca-ash/importer.js';
import {
  buildNormalizedDocuments,
  inferBusinessStatus,
  inferSpotCategory,
  parseRawDescription,
  parseWorkPeriod,
} from '../../scripts/lib/spot-transform.js';
import {
  buildDeterministicSpotId,
  calculateDistanceMeters,
  stripHtmlToPlainText,
} from '../../scripts/lib/text-normalize.js';
import { OverridesDocumentSchema } from '../../src/shared/schema/spot-schema.js';

describe('原本マップデータ変換パイプライン（GeoJSON / KML / KMZ → 構造化 YAML）', () => {
  it('HTML クレンジングと全国ロケ地ガイド独自記号・注釈の分解が正しく動作する', () => {
    expect(stripHtmlToPlainText('<b>テスト</b><br>2行目 &amp; リンク')).toBe(
      'テスト\n2行目 & リンク',
    );

    const parsed = parseRawDescription(
      '☆香坂よしのが友達と話をしていた喫茶店の店内(8) ※2011年3月13日閉店 ※補足メモ',
    );
    expect(parsed.leadingSymbol).toBe('☆');
    expect(parsed.cleanedText).toBe(
      '香坂よしのが友達と話をしていた喫茶店の店内(8) ※2011年3月13日閉店 ※補足メモ',
    );
    expect(parsed.notes).toEqual(['2011年3月13日閉店', '補足メモ']);
  });

  it('実データ表記に基づく営業状態・補足メモおよびカテゴリの推定が正しく動作する', () => {
    expect(
      inferBusinessStatus('昭和オイルシール', '桜木弁護士事務所 ※新虎通り開通により解体', [
        '新虎通り開通により解体',
      ]),
    ).toEqual({ status: '解体・現存せず', statusMemo: '新虎通り開通により解体' });

    expect(
      inferBusinessStatus('デザート王国渋谷', '喫茶店の店内 ※2011年3月13日閉店', [
        '2011年3月13日閉店',
      ]),
    ).toEqual({ status: '閉業', statusMemo: '2011年3月13日閉店' });

    expect(inferBusinessStatus('長崎市公会堂', 'ホール ※2015年3月閉館', ['2015年3月閉館'])).toEqual(
      { status: '閉業', statusMemo: '2015年3月閉館' },
    );

    expect(inferBusinessStatus('駒沢オリンピック公園', '取材を受けた公園', [])).toEqual({
      status: '常設施設・屋外',
      statusMemo: null,
    });

    expect(inferBusinessStatus('クア・アイナ渋谷宮益坂店', '喫茶店の店内', [])).toEqual({
      status: '不明',
      statusMemo: null,
    });

    // 病院・医院が寺院の「院」に誤マッチして常設施設・屋外にならないこと
    expect(inferBusinessStatus('日本鋼管病院', '病院の外観', [])).toEqual({
      status: '不明',
      statusMemo: null,
    });

    // シーン説明の「閉店まで話していた」で誤って閉店扱いにならないこと
    expect(
      inferBusinessStatus(
        'GOOD MORNING CAFE 錦町',
        '深海晶と花井京谷が送別会の後に閉店まで話していたカフェ(2)',
        [],
      ),
    ).toEqual({
      status: '不明',
      statusMemo: null,
    });

    expect(inferSpotCategory('クア・アイナ渋谷宮益坂店', 'カフェ')).toBe('飲食店');
    expect(inferSpotCategory('駒沢オリンピック公園', '公園')).toBe('公園・屋外');
    expect(inferSpotCategory('日本医科大学付属千葉北総病院', '病院')).toBe('学校・病院');
  });

  it('制作年表記および作品IDから時期・年代区分を正しく解析する', () => {
    expect(parseWorkPeriod('1995年4月', 'profile_schools')).toEqual({
      startYear: 1995,
      startMonth: 4,
      label: '1995年4月',
      decade: '1990年代',
    });
    expect(parseWorkPeriod('2016年10月', 'd201610_nigehaji')).toEqual({
      startYear: 2016,
      startMonth: 10,
      label: '2016年10月',
      decade: '2010年代',
    });
    expect(parseWorkPeriod(null, 'm2008_furefure')).toEqual({
      startYear: 2008,
      startMonth: null,
      label: '2008年',
      decade: '2000年代',
    });
  });

  it('同一スポットを複数作品で統合しつつ同座標別店舗は分離し、オーバーライドを非破壊適用する', () => {
    const baseFeature = {
      sourceId: 'loca-ash',
      sourceName: '全国ロケ地ガイド',
      sourceFileRelativePath: 'data/raw/loca-ash/d201204_legalhigh.geojson',
      referenceUrl: 'https://loca.ash.jp/info/2012/d201204_legalhigh.htm',
      fetchedDate: '2026-12-20',
      spotName: '国立科学博物館上野本館',
      rawDescription: '○法廷シーンの外観',
      lat: 35.71634,
      lng: 139.77643,
      workId: 'd201204_legalhigh',
      workTitle: 'リーガル・ハイ',
      workCategory: 'ドラマ' as const,
      workYear: 2012,
      workPeriodLabel: '2012年4月',
    };

    const sameSpotAnotherWork = {
      ...baseFeature,
      sourceFileRelativePath: 'data/raw/loca-ash/d201610_nigehaji.geojson',
      referenceUrl: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
      rawDescription: '◎散歩シーンで登場',
      workId: 'd201610_nigehaji',
      workTitle: '逃げるは恥だが役に立つ',
      workYear: 2016,
      workPeriodLabel: '2016年10月',
    };

    // 同一座標でも名称が違う別施設（同ビル別店舗）は別スポットとして維持される
    const differentShopSameCoord = {
      ...sameSpotAnotherWork,
      spotName: 'ミュージアムカフェ',
      rawDescription: '○店内 ※2020年閉店',
    };

    const targetSpotId = buildDeterministicSpotId('国立科学博物館上野本館', 35.71634, 139.77643);
    const overrides = OverridesDocumentSchema.parse({
      スポット上書き一覧: [
        {
          スポットID: targetSpotId,
          営業状態: {
            ステータス: '営業中',
            最終確認日: '2026-12-20',
          },
          検索タグ追加: ['上野駅'],
        },
      ],
      作品上書き一覧: [
        {
          作品ID: 'd201610_nigehaji',
          役名: '森山みくり',
        },
      ],
    });

    const rawWorks = [
      {
        作品ID: 'd201204_legalhigh',
        タイトル: 'リーガル・ハイ',
        別名一覧: [],
        作品種別: 'ドラマ' as const,
        時期: {
          開始年: 2012,
          開始月: 4,
          終了年: null,
          時期表示ラベル: '2012年4月',
          年代区分: '2010年代' as const,
        },
        役名: null,
        参照URL: 'https://loca.ash.jp/info/2012/d201204_legalhigh.htm',
      },
      {
        作品ID: 'd201610_nigehaji',
        タイトル: '逃げるは恥だが役に立つ',
        別名一覧: [],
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
      },
    ];

    const result1 = buildNormalizedDocuments({
      rawWorks,
      rawFeatures: [baseFeature, sameSpotAnotherWork, differentShopSameCoord],
      overrides,
    });
    const result2 = buildNormalizedDocuments({
      rawWorks,
      rawFeatures: [differentShopSameCoord, sameSpotAnotherWork, baseFeature],
      overrides,
    });

    // 入力順が変わっても完全に同一の結果を出力する（冪等性検証）
    expect(result1.spotsDoc).toEqual(result2.spotsDoc);
    expect(result1.worksDoc).toEqual(result2.worksDoc);

    expect(result1.mergedDuplicateCount).toBe(1);
    expect(result1.spotsDoc.スポット一覧).toHaveLength(2);

    const museum = result1.spotsDoc.スポット一覧.find((s) => s.スポットID === targetSpotId);
    expect(museum?.登場作品一覧).toHaveLength(2);
    expect(museum?.営業状態.ステータス).toBe('営業中');
    expect(museum?.営業状態.最終確認日).toBe('2026-12-20');
    expect(museum?.検索タグ).toContain('上野駅');

    const cafe = result1.spotsDoc.スポット一覧.find((s) => s.名称 === 'ミュージアムカフェ');
    expect(cafe?.営業状態.ステータス).toBe('閉業');

    const nigehaji = result1.worksDoc.作品一覧.find((w) => w.作品ID === 'd201610_nigehaji');
    expect(nigehaji?.役名).toBe('森山みくり');
    expect(nigehaji?.別名一覧).toContain('逃げ恥');
  });

  it('飲食メモおよび複数出典（追加出典・オーバーライド出典追加）を重複除去しつつマージする', () => {
    const spotId = buildDeterministicSpotId('テスト飲食店', 35.65, 139.7);
    const feature: ImportedRawFeature = {
      sourceId: 'curated-media',
      sourceName: '番組公式記録',
      sourceFileRelativePath: 'data/raw/curated-media/tv-and-variety.yml',
      referenceUrl: 'https://example.com/official',
      fetchedDate: '2026-12-20',
      spotName: 'テスト飲食店',
      rawDescription: '番組ロケで訪問',
      lat: 35.65,
      lng: 139.7,
      workId: 'tv_test',
      workTitle: 'テスト番組',
      workCategory: 'バラエティ',
      workYear: 2020,
      workPeriodLabel: '2020年',
      explicitCategory: '飲食店',
      explicitGourmetMemo: {
        メニュー一覧: [{ メニュー名: '特製定食', 補足: '番組実食' }],
        エピソード一覧: ['店員さんが撮影時の様子を紹介'],
      },
      additionalSources: [
        {
          ソースID: 'curated-media',
          ソース名: '番組公式記録（重複URL）',
          参照URL: 'https://example.com/official',
          元ファイル名: 'data/raw/curated-media/tv-and-variety.yml',
          取得日: '2026-12-20',
        },
        {
          ソースID: 'curated-media',
          ソース名: '個人ブログ訪問記',
          参照URL: 'https://example.com/blog',
          元ファイル名: 'data/raw/curated-media/tv-and-variety.yml',
          取得日: '2026-12-20',
        },
      ],
    };

    const overrides = OverridesDocumentSchema.parse({
      スポット上書き一覧: [
        {
          スポットID: spotId,
          飲食メモ: {
            メニュー一覧: [
              { メニュー名: '特製定食', 補足: '重複メニュー名' },
              { メニュー名: '名物プリン', 補足: '口コミ情報' },
            ],
            エピソード一覧: ['2階窓際席で撮影'],
          },
          出典追加: [
            {
              ソースID: 'gourmet-research',
              ソース名: '食べログ口コミ',
              参照URL: 'https://example.com/tabelog',
              元ファイル名: null,
              取得日: '2026-12-20',
            },
          ],
        },
      ],
      作品上書き一覧: [],
    });

    const result = buildNormalizedDocuments({
      rawWorks: [
        {
          作品ID: 'tv_test',
          タイトル: 'テスト番組',
          別名一覧: [],
          作品種別: 'バラエティ',
          時期: {
            開始年: 2020,
            開始月: 1,
            終了年: null,
            時期表示ラベル: '2020年1月',
            年代区分: '2020年代',
          },
          役名: null,
          参照URL: 'https://example.com/official',
        },
      ],
      rawFeatures: [feature],
      overrides,
    });

    const spot = result.spotsDoc.スポット一覧[0];
    expect(spot?.飲食メモ?.メニュー一覧).toHaveLength(2);
    expect(spot?.飲食メモ?.メニュー一覧.map((m) => m.メニュー名)).toEqual([
      '特製定食',
      '名物プリン',
    ]);
    expect(spot?.飲食メモ?.エピソード一覧).toEqual([
      '店員さんが撮影時の様子を紹介',
      '2階窓際席で撮影',
    ]);
    // 同一URL（https://example.com/official）は重複排除され、3件になること
    expect(spot?.出典一覧.map((s) => s.参照URL)).toEqual([
      'https://example.com/blog',
      'https://example.com/official',
      'https://example.com/tabelog',
    ]);
  });

  it('GeoJSON / KML / KMZ の各形式を locaAshImportAdapter で読み込める', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'yuis-map-import-'));
    try {
      const geojsonPath = path.join(tempDir, 'd201610_nigehaji.geojson');
      await writeFile(
        geojsonPath,
        JSON.stringify({
          type: 'FeatureCollection',
          metadata: { name: '逃げるは恥だが役に立つ ロケ地マップ' },
          features: [
            {
              type: 'Feature',
              properties: { name: 'テスト公園', description: '◎テストシーン' },
              geometry: { type: 'Point', coordinates: [139.629294, 35.458694] },
            },
          ],
        }),
        'utf-8',
      );

      const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Folder>
      <Placemark>
        <name>テストKMLスポット</name>
        <description><![CDATA[○KML説明 <a href="https://loca.ash.jp/info/2018/m2018_codeblue.htm">詳細</a>]]></description>
        <Point><coordinates>139.767125,35.681236,0</coordinates></Point>
      </Placemark>
    </Folder>
  </Document>
</kml>`;

      const kmlPath = path.join(tempDir, 'm2018_codeblue.kml');
      await writeFile(kmlPath, kmlContent, 'utf-8');

      const kmzPath = path.join(tempDir, 't2022_kamakura.kmz');
      const zipped = zipSync({ 'doc.kml': strToU8(kmlContent) });
      await writeFile(kmzPath, zipped);

      const loaded = await locaAshImportAdapter.load({
        inputPath: tempDir,
        rawIndexPath: path.join(tempDir, 'nonexistent-index.yml'),
        repoRoot: tempDir,
      });

      expect(loaded.sourceFilesProcessed).toBe(3);
      expect(loaded.features).toHaveLength(3);
      const kmlFeature = loaded.features.find((f) => f.spotName === 'テストKMLスポット');
      // KML の「経度,緯度」順が正しく「緯度,経度」へ変換されていること
      expect(kmlFeature?.lat).toBeCloseTo(35.681236, 5);
      expect(kmlFeature?.lng).toBeCloseTo(139.767125, 5);
      expect(kmlFeature?.referenceUrl).toBe('https://loca.ash.jp/info/2018/m2018_codeblue.htm');

      // 距離計算の sanity check（東京駅〜みなとみらい付近は約27km）
      const dist = calculateDistanceMeters(35.681236, 139.767125, 35.458694, 139.629294);
      expect(dist).toBeGreaterThan(25_000);
      expect(dist).toBeLessThan(30_000);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from 'vitest';
import { compileSpotIndex } from '../../scripts/build-spot-index.js';
import { SpotsDocumentSchema, WorksDocumentSchema } from '../../src/shared/schema/spot-schema.js';

describe('ビルド時インデックス生成（compileSpotIndex）', () => {
  it('作品別名をスポット検索文字列へ統合し、件数ファセットと年範囲を正確に集計する', () => {
    const worksDoc = WorksDocumentSchema.parse({
      作品一覧: [
        {
          作品ID: 'd201610_nigehaji',
          タイトル: '逃げるは恥だが役に立つ',
          別名一覧: ['逃げ恥', 'にげはじ'],
          作品種別: 'ドラマ',
          時期: {
            開始年: 2016,
            開始月: 10,
            終了年: null,
            時期表示ラベル: '2016年10月',
            年代区分: '2010年代',
          },
          役名: null,
          参照URL: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
        },
      ],
    });

    const spotsDoc = SpotsDocumentSchema.parse({
      スポット一覧: [
        {
          スポットID: 'spot-test-1',
          名称: 'みなとみらいグランドセントラルタワー',
          別名一覧: [],
          所在地: { 都道府県: '神奈川県', 市区町村: '横浜市西区', 住所: null },
          座標: { 緯度: 35.458694, 経度: 139.629294 },
          営業状態: { ステータス: '常設施設・屋外', 補足メモ: null, 最終確認日: null },
          カテゴリ: '商業施設',
          説明: '津崎平匡の会社が入るビル',
          登場作品一覧: [
            {
              作品ID: 'd201610_nigehaji',
              作品タイトル: '逃げるは恥だが役に立つ',
              作品種別: 'ドラマ',
              時期年: 2016,
              時期ラベル: '2016年10月',
              年代区分: '2010年代',
              シーン概要: 'エントランス前',
            },
          ],
          検索タグ: ['商業施設'],
          出典一覧: [
            {
              ソースID: 'loca-ash',
              ソース名: '全国ロケ地ガイド',
              参照URL: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
              元ファイル名: 'data/raw/loca-ash/d201610_nigehaji.geojson',
              取得日: '2026-12-19',
            },
          ],
        },
      ],
    });

    const compiled = compileSpotIndex(worksDoc, spotsDoc, '2026-12-20T00:00:00.000Z');
    expect(compiled.totalSpots).toBe(1);
    expect(compiled.totalWorks).toBe(1);
    expect(compiled.minYear).toBe(2016);
    expect(compiled.maxYear).toBe(2016);
    expect(compiled.statusCounts['常設施設・屋外']).toBe(1);
    expect(compiled.works[0]?.spotCount).toBe(1);
    // カタカナがひらがなへ正規化され、作品略称「逃げ恥」も含まれていること
    expect(compiled.spots[0]?.searchText).toContain('みなとみらいぐらんどせんとらるたわー');
    expect(compiled.spots[0]?.searchText).toContain('逃げ恥');
    expect(compiled.spots[0]?.gourmetMemo).toBeNull();
  });

  it('飲食メモのメニュー名・補足・エピソードを配信JSONと全文検索インデックスへ組み込む', () => {
    const worksDoc = WorksDocumentSchema.parse({
      作品一覧: [
        {
          作品ID: 'tv_kankan',
          タイトル: 'ぴったんこカン・カン',
          別名一覧: [],
          作品種別: 'バラエティ',
          時期: {
            開始年: 2016,
            開始月: 10,
            終了年: null,
            時期表示ラベル: '2016年10月',
            年代区分: '2010年代',
          },
          役名: null,
          参照URL: 'https://www.tbs.co.jp/kankan/',
        },
      ],
    });

    const spotsDoc = SpotsDocumentSchema.parse({
      スポット一覧: [
        {
          スポットID: 'spot-gourmet-test',
          名称: '洋食 ハチロー',
          別名一覧: [],
          所在地: { 都道府県: '東京都', 市区町村: '渋谷区', 住所: null },
          座標: { 緯度: 35.646, 経度: 139.713 },
          営業状態: { ステータス: '営業中', 補足メモ: null, 最終確認日: '2026-12-20' },
          カテゴリ: '飲食店',
          説明: '星野源さん行きつけのお座敷洋食店',
          飲食メモ: {
            メニュー一覧: [{ メニュー名: '魚のフライ定食', 補足: '番組で本人が実食' }],
            エピソード一覧: ['2階がお座敷になっている昭和レトロな洋食店'],
          },
          登場作品一覧: [
            {
              作品ID: 'tv_kankan',
              作品タイトル: 'ぴったんこカン・カン',
              作品種別: 'バラエティ',
              時期年: 2016,
              時期ラベル: '2016年10月',
              年代区分: '2010年代',
              シーン概要: '逃げ恥番宣ロケで訪問',
            },
          ],
          検索タグ: ['飲食店'],
          出典一覧: [
            {
              ソースID: 'curated-media',
              ソース名: 'TBS公式',
              参照URL: 'https://www.tbs.co.jp/kankan/',
              元ファイル名: 'data/raw/curated-media/tv-and-variety.yml',
              取得日: '2026-12-20',
            },
          ],
        },
      ],
    });

    const compiled = compileSpotIndex(worksDoc, spotsDoc, '2026-12-20T00:00:00.000Z');
    const spot = compiled.spots[0];
    expect(spot?.gourmetMemo).toEqual({
      menus: [{ name: '魚のフライ定食', note: '番組で本人が実食' }],
      episodes: ['2階がお座敷になっている昭和レトロな洋食店'],
    });
    expect(spot?.searchText).toContain('魚のふらい定食');
    expect(spot?.searchText).toContain('お座敷');
  });
});

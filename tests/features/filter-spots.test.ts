import { describe, expect, it } from 'vitest';
import {
  countActiveFilterGroups,
  createInitialFilterState,
  filterAndRankSpots,
} from '../../src/features/filter/filterSpots.js';
import type { CompiledSpot } from '../../src/shared/types/spot-index.js';
import {
  formatDistanceLabel,
  normalizeForSearch,
} from '../../src/shared/utils/search-normalize.js';

const sampleSpots: readonly CompiledSpot[] = [
  {
    id: 'spot-shibuya-closed',
    name: 'デザート王国渋谷',
    aliases: [],
    prefecture: '東京都',
    city: '渋谷区',
    address: null,
    lat: 35.6595,
    lng: 139.7004,
    nearestStation: null,
    status: '閉業',
    statusMemo: '2011年3月13日閉店',
    statusCheckedAt: null,
    openingHours: null,
    yuiAppeared: true,
    category: '飲食店',
    description: '香坂よしのが友達と話をしていた喫茶店の店内',
    gourmetMemo: null,
    appearances: [
      {
        workId: 'd200507_dragon',
        workTitle: 'ドラゴン桜(2005)',
        workCategory: 'ドラマ',
        year: 2005,
        periodLabel: '2005年7月',
        decade: '2000年代',
        scene: '喫茶店の店内',
      },
    ],
    workIds: ['d200507_dragon'],
    years: [2005],
    decades: ['2000年代'],
    tags: ['飲食店', '閉店'],
    sources: [],
    searchText: normalizeForSearch(
      'デザート王国渋谷 飲食店 閉店 香坂よしのが友達と話をしていた喫茶店の店内 ドラゴン桜(2005)',
    ),
  },
  {
    id: 'spot-yokohama-open',
    name: 'みなとみらいグランドセントラルタワー',
    aliases: [],
    prefecture: '神奈川県',
    city: '横浜市西区',
    address: null,
    lat: 35.4587,
    lng: 139.6293,
    nearestStation: null,
    status: '常設施設・屋外',
    statusMemo: null,
    statusCheckedAt: null,
    openingHours: null,
    yuiAppeared: true,
    category: '商業施設',
    description: '津崎平匡の会社が入るビル',
    gourmetMemo: null,
    appearances: [
      {
        workId: 'd201610_nigehaji',
        workTitle: '逃げるは恥だが役に立つ',
        workCategory: 'ドラマ',
        year: 2016,
        periodLabel: '2016年10月',
        decade: '2010年代',
        scene: 'ビルの外観',
      },
    ],
    workIds: ['d201610_nigehaji'],
    years: [2016],
    decades: ['2010年代'],
    tags: ['商業施設'],
    sources: [],
    searchText: normalizeForSearch(
      'みなとみらいグランドセントラルタワー 商業施設 津崎平匡の会社が入るビル 逃げるは恥だが役に立つ 逃げ恥',
    ),
  },
  {
    id: 'spot-shibuya-park',
    name: '代々木公園',
    aliases: [],
    prefecture: '東京都',
    city: '渋谷区',
    address: null,
    lat: 35.6717,
    lng: 139.6949,
    nearestStation: null,
    status: '常設施設・屋外',
    statusMemo: null,
    statusCheckedAt: null,
    openingHours: null,
    yuiAppeared: true,
    category: '公園・屋外',
    description: '散歩シーンの公園',
    gourmetMemo: null,
    appearances: [
      {
        workId: 'd201810_kemonare',
        workTitle: '獣になれない私たち',
        workCategory: 'ドラマ',
        year: 2018,
        periodLabel: '2018年10月',
        decade: '2010年代',
        scene: '散歩シーン',
      },
    ],
    workIds: ['d201810_kemonare'],
    years: [2018],
    decades: ['2010年代'],
    tags: ['公園・屋外'],
    sources: [],
    searchText: normalizeForSearch('代々木公園 散歩シーンの公園 獣になれない私たち けもなれ'),
  },
];

describe('複合フィルタ・検索・周辺距離ランキング（filterAndRankSpots）', () => {
  it('説明文・カタカナ/ひらがな揺れ・複数語 AND 検索が機能する', () => {
    const base = createInitialFilterState();
    // 閉業スポットは「閉業・解体も含む」ON の状態で検索ヒットすること
    const res = filterAndRankSpots(sampleSpots, {
      ...base,
      includeClosedSpots: true,
      keyword: 'でざーと　喫茶店',
    });
    expect(res.map((r) => r.spot.id)).toEqual(['spot-shibuya-closed']);

    // 略称「逃げ恥」で一致すること
    const resAlias = filterAndRankSpots(sampleSpots, { ...base, keyword: '逃げ恥' });
    expect(resAlias.map((r) => r.spot.id)).toEqual(['spot-yokohama-open']);
  });

  it('作品・時期・営業状態フィルタが正しく絞り込める（閉業・解体はデフォルト非表示）', () => {
    const base = createInitialFilterState();

    // デフォルトでは閉業を除外し訪問候補のみ表示される
    const defaultVisitable = filterAndRankSpots(sampleSpots, base);
    expect(defaultVisitable.map((r) => r.spot.id)).not.toContain('spot-shibuya-closed');
    expect(defaultVisitable).toHaveLength(2);

    // includeClosedSpots: true で閉業スポットも含まれる
    const withClosed = filterAndRankSpots(sampleSpots, { ...base, includeClosedSpots: true });
    expect(withClosed).toHaveLength(3);
    expect(countActiveFilterGroups({ ...base, includeClosedSpots: true })).toBe(1);

    // 閉業のみ明示指定した場合も正しく表示される
    const closedOnly = filterAndRankSpots(sampleSpots, { ...base, selectedStatuses: ['閉業'] });
    expect(closedOnly.map((r) => r.spot.id)).toEqual(['spot-shibuya-closed']);

    // 年代・年範囲指定
    const range2015To2017 = filterAndRankSpots(sampleSpots, { ...base, yearRange: [2015, 2017] });
    expect(range2015To2017.map((r) => r.spot.id)).toEqual(['spot-yokohama-open']);

    // 作品複数選択（OR・閉業含む）
    const multiWork = filterAndRankSpots(sampleSpots, {
      ...base,
      includeClosedSpots: true,
      selectedWorkIds: ['d200507_dragon', 'd201810_kemonare'],
    });
    expect(multiWork).toHaveLength(2);
  });

  it('指定地点（渋谷駅）周辺の半径絞り込みと距離昇順ソートが正しく動作する', () => {
    const base = createInitialFilterState();
    const shibuyaOrigin = {
      type: 'place' as const,
      label: '渋谷駅',
      lat: 35.658,
      lng: 139.7016,
    };

    // 半径 3km 以内（閉業含む）→ 渋谷の2件のみヒットし、より近いデザート王国渋谷が先頭
    const within3km = filterAndRankSpots(sampleSpots, {
      ...base,
      includeClosedSpots: true,
      origin: shibuyaOrigin,
      radiusMeters: 3000,
    });
    expect(within3km.map((r) => r.spot.id)).toEqual(['spot-shibuya-closed', 'spot-shibuya-park']);
    expect(within3km[0]?.distanceMeters).toBeLessThan(within3km[1]?.distanceMeters ?? 0);
    expect(countActiveFilterGroups({ ...base, origin: shibuyaOrigin })).toBe(1);

    expect(formatDistanceLabel(346)).toBe('約350m');
    expect(formatDistanceLabel(2430)).toBe('約2.4km');
    expect(formatDistanceLabel(15400)).toBe('約15km');
  });

  it('車アクセス向けフィルタが最寄り駅距離と駅なしスポットを正確に絞り込む', () => {
    const base = createInitialFilterState();
    const [firstSpot, secondSpot, thirdSpot] = sampleSpots;
    if (!firstSpot || !secondSpot || !thirdSpot) {
      throw new Error('テスト用のサンプルスポット定義が不足しています');
    }
    const spotsWithStations: readonly CompiledSpot[] = [
      {
        ...firstSpot,
        id: 'spot-near-station',
        nearestStation: { name: '渋谷', line: 'JR山手線', distanceMeters: 400, walkMinutes: 5 },
      },
      {
        ...secondSpot,
        id: 'spot-far-station',
        nearestStation: { name: '伊豆長岡', line: '駿豆線', distanceMeters: 2400, walkMinutes: 30 },
      },
      {
        ...thirdSpot,
        id: 'spot-no-station',
        nearestStation: null,
      },
    ];

    // 2km超・駅なし（車推奨・閉業含む）→ 2400m と null のみ残る
    const carRecommended = filterAndRankSpots(spotsWithStations, {
      ...base,
      includeClosedSpots: true,
      minStationDistanceMeters: 2000,
    });
    expect(carRecommended.map((r) => r.spot.id).sort()).toEqual([
      'spot-far-station',
      'spot-no-station',
    ]);
    expect(countActiveFilterGroups({ ...base, minStationDistanceMeters: 2000 })).toBe(1);

    // 3km超・駅なし（車必須）→ null のみ残る
    const carRequired = filterAndRankSpots(spotsWithStations, {
      ...base,
      includeClosedSpots: true,
      minStationDistanceMeters: 3000,
    });
    expect(carRequired.map((r) => r.spot.id)).toEqual(['spot-no-station']);

    // 交通機関（徒歩15分以内 / 〜1.2km）→ 400m のみ残り、2400m や駅なしは除外される
    const transitAccessible = filterAndRankSpots(spotsWithStations, {
      ...base,
      includeClosedSpots: true,
      maxStationDistanceMeters: 1200,
    });
    expect(transitAccessible.map((r) => r.spot.id)).toEqual(['spot-near-station']);
    expect(countActiveFilterGroups({ ...base, maxStationDistanceMeters: 1200 })).toBe(1);
  });

  it('本人出演シーン以外のスポットはデフォルト非表示で、スイッチON時のみ表示される', () => {
    const base = createInitialFilterState();
    const [firstSpot, secondSpot] = sampleSpots;
    if (!firstSpot || !secondSpot) {
      throw new Error('テスト用のサンプルスポット定義が不足しています');
    }
    const mixedSpots: readonly CompiledSpot[] = [
      { ...firstSpot, id: 'spot-yui', status: '営業中', yuiAppeared: true },
      { ...secondSpot, id: 'spot-other-cast', status: '営業中', yuiAppeared: false },
    ];

    // 初期状態では本人出演のみ表示
    expect(filterAndRankSpots(mixedSpots, base).map((r) => r.spot.id)).toEqual(['spot-yui']);

    // includeNonYuiSpots: true で作品関連のみも含まれる
    expect(
      filterAndRankSpots(mixedSpots, { ...base, includeNonYuiSpots: true }).map((r) => r.spot.id),
    ).toHaveLength(2);
  });

  it('施設カテゴリ複数選択（OR 結合）と他条件との AND 結合・フィルタ件数集計が正しく動作する', () => {
    const base = createInitialFilterState();

    // 単一カテゴリ（飲食店・閉業含む）
    const onlyRestaurant = filterAndRankSpots(sampleSpots, {
      ...base,
      includeClosedSpots: true,
      selectedCategories: ['飲食店'],
    });
    expect(onlyRestaurant.map((r) => r.spot.id)).toEqual(['spot-shibuya-closed']);

    // 複数カテゴリ（商業施設 OR 公園・屋外）
    const multiCategory = filterAndRankSpots(sampleSpots, {
      ...base,
      selectedCategories: ['商業施設', '公園・屋外'],
    });
    expect(multiCategory.map((r) => r.spot.id).sort()).toEqual([
      'spot-shibuya-park',
      'spot-yokohama-open',
    ]);

    // カテゴリと作品の AND 結合
    const andWithWork = filterAndRankSpots(sampleSpots, {
      ...base,
      selectedCategories: ['商業施設', '公園・屋外'],
      selectedWorkIds: ['d201610_nigehaji'],
    });
    expect(andWithWork.map((r) => r.spot.id)).toEqual(['spot-yokohama-open']);

    // countActiveFilterGroups にカテゴリ選択が 1 グループとして集計されること
    expect(countActiveFilterGroups({ ...base, selectedCategories: ['飲食店', '公園・屋外'] })).toBe(
      1,
    );
  });
});

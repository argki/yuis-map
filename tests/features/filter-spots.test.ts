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
    // 「でざーと 喫茶店」のようにひらがな＋説明文の複数語 AND で一致すること
    const res = filterAndRankSpots(sampleSpots, { ...base, keyword: 'でざーと　喫茶店' });
    expect(res.map((r) => r.spot.id)).toEqual(['spot-shibuya-closed']);

    // 略称「逃げ恥」で一致すること
    const resAlias = filterAndRankSpots(sampleSpots, { ...base, keyword: '逃げ恥' });
    expect(resAlias.map((r) => r.spot.id)).toEqual(['spot-yokohama-open']);
  });

  it('作品・時期・営業状態フィルタが正しく絞り込める', () => {
    const base = createInitialFilterState();

    // 訪問候補のみ（閉業を除外）
    const visitable = filterAndRankSpots(sampleSpots, { ...base, onlyVisitable: true });
    expect(visitable.map((r) => r.spot.id)).not.toContain('spot-shibuya-closed');
    expect(visitable).toHaveLength(2);

    // 閉業のみ指定
    const closedOnly = filterAndRankSpots(sampleSpots, { ...base, selectedStatuses: ['閉業'] });
    expect(closedOnly.map((r) => r.spot.id)).toEqual(['spot-shibuya-closed']);

    // 年代・年範囲指定
    const range2015To2017 = filterAndRankSpots(sampleSpots, { ...base, yearRange: [2015, 2017] });
    expect(range2015To2017.map((r) => r.spot.id)).toEqual(['spot-yokohama-open']);

    // 作品複数選択（OR）
    const multiWork = filterAndRankSpots(sampleSpots, {
      ...base,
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

    // 半径 3km 以内 → 渋谷の2件のみヒットし、より近いデザート王国渋谷が先頭
    const within3km = filterAndRankSpots(sampleSpots, {
      ...base,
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

    // 2km超・駅なし（車推奨）→ 2400m と null のみ残る
    const carRecommended = filterAndRankSpots(spotsWithStations, {
      ...base,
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
      minStationDistanceMeters: 3000,
    });
    expect(carRequired.map((r) => r.spot.id)).toEqual(['spot-no-station']);
  });

  it('本人出演シーン以外のスポットはデフォルト非表示で、スイッチON時のみ表示される', () => {
    const base = createInitialFilterState();
    const [firstSpot, secondSpot] = sampleSpots;
    if (!firstSpot || !secondSpot) {
      throw new Error('テスト用のサンプルスポット定義が不足しています');
    }
    const mixedSpots: readonly CompiledSpot[] = [
      { ...firstSpot, id: 'spot-yui', yuiAppeared: true },
      { ...secondSpot, id: 'spot-other-cast', yuiAppeared: false },
    ];

    // 初期状態では本人出演のみ表示
    expect(filterAndRankSpots(mixedSpots, base).map((r) => r.spot.id)).toEqual(['spot-yui']);

    // includeNonYuiSpots: true で作品関連のみも含まれる
    expect(
      filterAndRankSpots(mixedSpots, { ...base, includeNonYuiSpots: true }).map((r) => r.spot.id),
    ).toHaveLength(2);
  });
});

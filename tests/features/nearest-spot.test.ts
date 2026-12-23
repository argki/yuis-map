import { describe, expect, it } from 'vitest';
import {
  buildNearestSpotTour,
  findNearestOtherSpot,
  resolveSpotTourNavigation,
} from '../../src/features/spot-detail/nearestSpot.js';
import type { CompiledSpot } from '../../src/shared/types/spot-index.js';

function createSpot(id: string, name: string, lat: number, lng: number): CompiledSpot {
  return {
    id,
    name,
    aliases: [],
    prefecture: '東京都',
    city: '渋谷区',
    address: null,
    lat,
    lng,
    nearestStation: null,
    status: '営業中',
    statusMemo: null,
    statusCheckedAt: null,
    openingHours: null,
    yuiAppeared: true,
    category: '飲食店',
    description: 'テスト',
    gourmetMemo: null,
    appearances: [],
    workIds: [],
    years: [2020],
    decades: ['2020年代'],
    tags: [],
    sources: [],
    searchText: name,
  };
}

describe('最近接スポット算出（findNearestOtherSpot）', () => {
  it('選択中スポット自身を除外し、候補の中で最も近いスポットを返す', () => {
    const shibuya = createSpot('spot-a', '渋谷スポット', 35.6595, 139.7004);
    const harajuku = createSpot('spot-b', '原宿スポット', 35.6702, 139.7027);
    const yokohama = createSpot('spot-c', '横浜スポット', 35.4587, 139.6293);

    const nearest = findNearestOtherSpot(shibuya, [
      { spot: shibuya, distanceMeters: null },
      { spot: yokohama, distanceMeters: null },
      { spot: harajuku, distanceMeters: null },
    ]);

    expect(nearest?.spot.id).toBe('spot-b');
    expect(nearest?.distanceMeters).toBeGreaterThan(1000);
    expect(nearest?.distanceMeters).toBeLessThan(1500);

    // 自分自身しか候補にない場合は null を返す
    expect(findNearestOtherSpot(shibuya, [{ spot: shibuya, distanceMeters: null }])).toBeNull();
  });
});

describe('最近傍巡回インデックス順送り（buildNearestSpotTour / resolveSpotTourNavigation）', () => {
  it('相互最近接ペア（A↔B）でも循環せず、近い順に重複なくインデックスを付与する', () => {
    // A と B は互いに最も近いが、A 起点の巡回では A → B → C となり循環しない
    const spotA = createSpot('spot-a', 'スポットA', 35.6595, 139.7004);
    const spotB = createSpot('spot-b', 'スポットB', 35.6605, 139.7014);
    const spotC = createSpot('spot-c', 'スポットC', 35.6702, 139.7027);
    const candidates = [
      { spot: spotA, distanceMeters: null },
      { spot: spotC, distanceMeters: null },
      { spot: spotB, distanceMeters: null },
    ];

    const tour = buildNearestSpotTour(spotA, candidates);
    expect(tour.map((entry) => entry.spot.id)).toEqual(['spot-a', 'spot-b', 'spot-c']);
    expect(tour[0]?.index).toBe(0);
    expect(tour[0]?.distanceFromPrevMeters).toBeNull();
    expect(tour[1]?.distanceFromPrevMeters).toBeGreaterThan(0);
    expect(tour[2]?.distanceFromPrevMeters).toBeGreaterThan(0);

    // 先頭（index 0）: prev は null、next は B
    const navAtA = resolveSpotTourNavigation(tour, 'spot-a');
    expect(navAtA?.currentIndex).toBe(0);
    expect(navAtA?.totalCount).toBe(3);
    expect(navAtA?.prev).toBeNull();
    expect(navAtA?.next?.spot.id).toBe('spot-b');

    // 中間（index 1）: prev は A、next は C（Aに戻らない）
    const navAtB = resolveSpotTourNavigation(tour, 'spot-b');
    expect(navAtB?.currentIndex).toBe(1);
    expect(navAtB?.prev?.spot.id).toBe('spot-a');
    expect(navAtB?.next?.spot.id).toBe('spot-c');

    // 末尾（index 2）: prev は B、next は null
    const navAtC = resolveSpotTourNavigation(tour, 'spot-c');
    expect(navAtC?.currentIndex).toBe(2);
    expect(navAtC?.prev?.spot.id).toBe('spot-b');
    expect(navAtC?.next).toBeNull();
  });

  it('候補が自分自身のみの場合は null を返す', () => {
    const spotA = createSpot('spot-a', 'スポットA', 35.6595, 139.7004);
    const tour = buildNearestSpotTour(spotA, [{ spot: spotA, distanceMeters: null }]);
    expect(tour).toHaveLength(1);
    expect(resolveSpotTourNavigation(tour, 'spot-a')).toBeNull();
  });
});

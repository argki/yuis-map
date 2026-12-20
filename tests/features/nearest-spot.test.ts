import { describe, expect, it } from 'vitest';
import { findNearestOtherSpot } from '../../src/features/spot-detail/nearestSpot.js';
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

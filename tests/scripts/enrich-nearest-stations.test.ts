import { describe, expect, it } from 'vitest';
import { parseHeartRailsDistanceMeters } from '../../scripts/enrich-nearest-stations.js';
import {
  estimateWalkMinutes,
  formatNearestStationSummary,
} from '../../src/shared/schema/spot-schema.js';

describe('nearest station utilities', () => {
  it('HeartRails Expressの距離表記をメートル整数へパースできる', () => {
    expect(parseHeartRailsDistanceMeters('350m')).toBe(350);
    expect(parseHeartRailsDistanceMeters('1.2km')).toBe(1200);
    expect(parseHeartRailsDistanceMeters('0m')).toBe(0);
    expect(parseHeartRailsDistanceMeters(undefined)).toBeNull();
  });

  it('距離から80m/分基準の徒歩分数を算出して見やすく整形できる', () => {
    expect(estimateWalkMinutes(30)).toBe(1);
    expect(estimateWalkMinutes(400)).toBe(5);
    expect(estimateWalkMinutes(401)).toBe(6);

    expect(
      formatNearestStationSummary({
        name: '南大沢',
        line: '京王相模原線',
        distanceMeters: 350,
        walkMinutes: 5,
      }),
    ).toBe('京王相模原線 南大沢駅（約350m・徒歩約5分）');

    expect(
      formatNearestStationSummary({
        name: '富士急ハイランド',
        line: '富士急行線',
        distanceMeters: 3500,
        walkMinutes: 44,
      }),
    ).toBe('富士急行線 富士急ハイランド駅（約3.5km）');
  });
});

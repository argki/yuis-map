import { describe, expect, it } from 'vitest';
import {
  calculateNameSimilarity,
  classifyOsmTagsToStatus,
  matchSpotAgainstOsmCandidates,
  normalizeNameForOsmMatch,
  type OsmCandidateElement,
} from '../../scripts/lib/osm-status-matcher.js';

describe('osm-status-matcher', () => {
  it('法人格・カッコ注記・記号を正規化して比較できる', () => {
    expect(normalizeNameForOsmMatch('株式会社 中国飯店 市ヶ谷店（本館）')).toBe('中国飯店市ヶ谷店');
    expect(calculateNameSimilarity('MARUGO GRANDE', 'marugo-grande')).toBe(1);
    expect(calculateNameSimilarity('中国飯店市ヶ谷店', '中国飯店 市ヶ谷店')).toBe(1);
  });

  it('OSMタグから営業中・常設施設・閉店・解体を正しく分類できる', () => {
    expect(classifyOsmTagsToStatus({ amenity: 'restaurant', name: 'A' }, '飲食店')?.status).toBe(
      '開店中',
    );
    expect(classifyOsmTagsToStatus({ amenity: 'hospital', name: 'B' }, '学校・病院')?.status).toBe(
      '常設施設・屋外',
    );
    expect(classifyOsmTagsToStatus({ 'disused:shop': 'bakery', name: 'C' }, '飲食店')?.status).toBe(
      '閉店',
    );
    expect(
      classifyOsmTagsToStatus({ 'demolished:building': 'yes', name: 'D' }, '商業施設')?.status,
    ).toBe('解体・現存せず');
  });

  it('近接かつ名称一致度の高いOSM候補のみを採用する', () => {
    const candidates: OsmCandidateElement[] = [
      {
        type: 'node',
        id: 1001,
        lat: 35.68951,
        lng: 139.69171,
        tags: { name: '中国飯店 市ヶ谷店', amenity: 'restaurant' },
      },
      {
        type: 'node',
        id: 1002,
        lat: 35.68952,
        lng: 139.69172,
        tags: { name: '全く別の店舗', shop: 'convenience' },
      },
    ];

    const matched = matchSpotAgainstOsmCandidates({
      spotName: '中国飯店市ヶ谷店',
      spotAliases: [],
      spotLat: 35.6895,
      spotLng: 139.6917,
      spotCategory: '飲食店',
      candidates,
    });

    expect(matched).not.toBeNull();
    expect(matched?.status).toBe('開店中');
    expect(matched?.osmId).toBe('node/1001');

    const unmatched = matchSpotAgainstOsmCandidates({
      spotName: '存在しないカフェ',
      spotAliases: [],
      spotLat: 35.6895,
      spotLng: 139.6917,
      spotCategory: '飲食店',
      candidates,
    });
    expect(unmatched).toBeNull();
  });
});

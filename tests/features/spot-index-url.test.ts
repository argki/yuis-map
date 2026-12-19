import { describe, expect, it } from 'vitest';
import { buildSpotIndexUrl } from '../../src/shared/utils/spot-index-url.js';

describe('buildSpotIndexUrl', () => {
  it('コンテンツハッシュ付きのキャッシュバスティングURLを生成できる', () => {
    expect(buildSpotIndexUrl('/yuis-map/', 'a1b2c3d4e5f6')).toBe(
      '/yuis-map/generated/spots-index.json?v=a1b2c3d4e5f6',
    );
    expect(buildSpotIndexUrl('/yuis-map', 'a1b2c3d4e5f6')).toBe(
      '/yuis-map/generated/spots-index.json?v=a1b2c3d4e5f6',
    );
  });

  it('ハッシュが空の場合はクエリなしの正規化URLを返す', () => {
    expect(buildSpotIndexUrl('/', '')).toBe('/generated/spots-index.json');
    expect(buildSpotIndexUrl('/yuis-map/')).toBe('/yuis-map/generated/spots-index.json');
  });
});

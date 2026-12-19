import { describe, expect, it } from 'vitest';
import {
  buildAppleMapsUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  isAppleMobileDevice,
} from '../../src/features/spot-detail/externalMapLinks.js';

describe('スマホ標準地図アプリ遷移 URL 生成（externalMapLinks）', () => {
  it('Google マップ公式 Universal URL（場所表示・ルート案内）を生成する', () => {
    expect(buildGoogleMapsSearchUrl(35.458694, 139.629294)).toBe(
      'https://www.google.com/maps/search/?api=1&query=35.458694%2C139.629294',
    );
    expect(buildGoogleMapsDirectionsUrl(35.458694, 139.629294)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=35.458694%2C139.629294',
    );
  });

  it('Apple マップ URL（スポット名を安全に URL エンコード）を生成する', () => {
    const url = buildAppleMapsUrl(35.458694, 139.629294, 'みなとみらい ビル');
    expect(url).toBe(
      'https://maps.apple.com/?ll=35.458694,139.629294&q=%E3%81%BF%E3%81%AA%E3%81%A8%E3%81%BF%E3%82%89%E3%81%84%20%E3%83%93%E3%83%AB',
    );
  });

  it('iOS / iPadOS と Android / PC を正しく判定する', () => {
    expect(
      isAppleMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone', 5),
    ).toBe(true);
    expect(
      isAppleMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5),
    ).toBe(true);
    expect(isAppleMobileDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 'Linux armv8l', 5)).toBe(
      false,
    );
    expect(
      isAppleMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0),
    ).toBe(false);
  });
});

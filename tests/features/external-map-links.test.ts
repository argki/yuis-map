import { describe, expect, it } from 'vitest';
import {
  buildAppleMapsUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  buildGoogleMapsSpotLink,
  isAppleMobileDevice,
} from '../../src/features/spot-detail/externalMapLinks.js';

describe('スマホ標準地図アプリ遷移 URL 生成（externalMapLinks）', () => {
  it('Google マップ公式 Universal URL（座標場所表示・ルート案内）を生成する', () => {
    expect(buildGoogleMapsSearchUrl(35.458694, 139.629294)).toBe(
      'https://www.google.com/maps/search/?api=1&query=35.458694%2C139.629294',
    );
    expect(buildGoogleMapsDirectionsUrl(35.458694, 139.629294)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=35.458694%2C139.629294',
    );
  });

  it('現役の飲食店・施設は営業時間・口コミが表示される名称＋所在地検索 URL を優先生成する', () => {
    const withAddress = buildGoogleMapsSpotLink({
      name: '餃子の㐂むら',
      lat: 35.031,
      lng: 138.932,
      status: '営業中',
      category: '飲食店',
      prefecture: '静岡県',
      city: '伊豆の国市',
      address: '静岡県伊豆の国市長岡1033',
      nearestStation: {
        name: '伊豆長岡',
        line: '伊豆箱根鉄道駿豆線',
        distanceMeters: 1700,
        walkMinutes: 22,
      },
    });
    expect(withAddress.mode).toBe('place-search');
    expect(decodeURIComponent(withAddress.url)).toBe(
      'https://www.google.com/maps/search/?api=1&query=餃子の㐂むら 静岡県伊豆の国市長岡1033',
    );
    expect(withAddress.fallbackUrl).toBe(buildGoogleMapsSearchUrl(35.031, 138.932));

    // 住所が無くても都道府県・市区町村または最寄り駅で曖昧さ回避する
    const withStationOnly = buildGoogleMapsSpotLink({
      name: 'MARUGO GRANDE',
      lat: 35.690983,
      lng: 139.705778,
      status: '営業中',
      category: '飲食店',
      prefecture: null,
      city: null,
      address: null,
      nearestStation: {
        name: '新宿三丁目',
        line: '都営新宿線',
        distanceMeters: 60,
        walkMinutes: 1,
      },
    });
    expect(withStationOnly.mode).toBe('place-search');
    expect(decodeURIComponent(withStationOnly.url)).toBe(
      'https://www.google.com/maps/search/?api=1&query=MARUGO GRANDE 新宿三丁目駅',
    );
  });

  it('街並み・道路や記述的な屋外名称、閉店済みスポットは位置ズレ防止のため座標ピンを優先する', () => {
    const roadSpot = buildGoogleMapsSpotLink({
      name: '松島基地北側の道',
      lat: 38.416108,
      lng: 141.216219,
      status: '常設施設・屋外',
      category: 'その他',
      prefecture: '宮城県',
      city: '東松島市',
      address: null,
      nearestStation: null,
    });
    expect(roadSpot.mode).toBe('coordinates');
    expect(roadSpot.url).toBe(buildGoogleMapsSearchUrl(38.416108, 141.216219));

    const closedShop = buildGoogleMapsSpotLink({
      name: 'デザート王国渋谷',
      lat: 35.6595,
      lng: 139.7004,
      status: '閉業',
      category: '飲食店',
      prefecture: '東京都',
      city: '渋谷区',
      address: null,
      nearestStation: null,
    });
    expect(closedShop.mode).toBe('coordinates');
    expect(closedShop.url).toBe(buildGoogleMapsSearchUrl(35.6595, 139.7004));
    expect(decodeURIComponent(closedShop.fallbackUrl)).toContain('デザート王国渋谷 東京都渋谷区');
  });

  it('iOS / iPadOS では Web 版を挟まず comgooglemaps:// で直接アプリ起動し Web 版フォールバック URL も保持する', () => {
    const iosPlace = buildGoogleMapsSpotLink(
      {
        name: '港月堂',
        lat: 34.756256,
        lng: 138.98359,
        status: '営業中',
        category: '飲食店',
        prefecture: '静岡県',
        city: '賀茂郡河津町',
        address: '静岡県賀茂郡河津町峰495',
        nearestStation: null,
      },
      { isIos: true },
    );
    expect(iosPlace.mode).toBe('place-search');
    expect(iosPlace.opensDirectlyInApp).toBe(true);
    expect(decodeURIComponent(iosPlace.url)).toBe(
      'comgooglemaps://?q=港月堂 静岡県賀茂郡河津町峰495&center=34.756256,138.98359&zoom=16',
    );
    expect(decodeURIComponent(iosPlace.webUrl)).toBe(
      'https://www.google.com/maps/search/?api=1&query=港月堂 静岡県賀茂郡河津町峰495',
    );
    expect(decodeURIComponent(iosPlace.fallbackUrl)).toBe(
      'comgooglemaps://?q=34.756256,138.98359&center=34.756256,138.98359&zoom=16',
    );
    expect(buildGoogleMapsDirectionsUrl(34.756256, 138.98359, { isIos: true })).toBe(
      'comgooglemaps://?daddr=34.756256,138.98359',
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

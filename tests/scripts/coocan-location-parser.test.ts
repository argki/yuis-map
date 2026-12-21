import { describe, expect, it } from 'vitest';
import {
  calculateDistanceMeters,
  findDuplicateSpot,
  parseCoocanWorkHtml,
  splitAddressAndPlaceName,
} from '../../scripts/lib/coocan-location-parser.js';

describe('coocan-location-parser', () => {
  it('都道府県・市区町村・住所と施設名を正しく分離し東京23区の省略を補完できる', () => {
    const res1 = splitAddressAndPlaceName(
      '神奈川県川崎市宮前区鷺沼4丁目14番 ドレッセ鷺沼の杜プライムフォレスト',
    );
    expect(res1.prefecture).toBe('神奈川県');
    expect(res1.city).toBe('川崎市宮前区');
    expect(res1.address).toBe('神奈川県川崎市宮前区鷺沼4丁目14番');
    expect(res1.spotName).toBe('ドレッセ鷺沼の杜プライムフォレスト');

    const res2 = splitAddressAndPlaceName('千代田区三崎町2丁目8番 日本大学経済学部7号館の前');
    expect(res2.prefecture).toBe('東京都');
    expect(res2.city).toBe('千代田区');
    expect(res2.address).toBe('東京都千代田区三崎町2丁目8番');
    expect(res2.spotName).toBe('日本大学経済学部7号館の前');
  });

  it('HTMLテーブルから座標あり・座標なしのロケ地を抽出し不明行を除外する', () => {
    const html = `
      <table>
        <tr><td>みくりと平匡が住むマンションの外観<br>神奈川県川崎市宮前区鷺沼4丁目14番 ドレッセ鷺沼の杜プライムフォレスト<br>北緯,東経：35.582956, 139.567519</td></tr>
        <tr><td>みくりが働いているオフィスフロア<br>分かりません。情報をお持ちの方はお知らせください</td></tr>
        <tr><td>みくりが炊飯器を買いに行った店<br>神奈川県横浜市港南区日野8丁目2番 ノジマ 港南台店</td></tr>
      </table>
    `;
    const entries = parseCoocanWorkHtml(html);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      spotName: 'ドレッセ鷺沼の杜プライムフォレスト',
      prefecture: '神奈川県',
      city: '川崎市宮前区',
      lat: 35.582956,
      lng: 139.567519,
    });
    expect(entries[1]).toMatchObject({
      spotName: 'ノジマ 港南台店',
      prefecture: '神奈川県',
      city: '横浜市港南区',
      lat: null,
      lng: null,
    });
  });

  it('座標120m以内または正規化名称一致で既存スポットとの重複を検出する', () => {
    const existing = [
      {
        id: 'spot-1',
        name: 'ドレッセ鷺沼の杜プライムフォレスト',
        aliases: [],
        lat: 35.582956,
        lng: 139.567519,
      },
    ];
    expect(
      findDuplicateSpot({ spotName: '別名テスト', lat: 35.583, lng: 139.5676 }, existing, 120),
    ).not.toBeNull();
    expect(
      findDuplicateSpot(
        { spotName: 'ドレッセ鷺沼の杜プライムフォレスト外観', lat: 35.0, lng: 139.0 },
        existing,
        120,
      ),
    ).not.toBeNull();
    expect(
      findDuplicateSpot({ spotName: '全く別の場所', lat: 35.0, lng: 139.0 }, existing, 120),
    ).toBeNull();
    expect(calculateDistanceMeters(35.0, 139.0, 35.0, 139.0)).toBe(0);
  });
});

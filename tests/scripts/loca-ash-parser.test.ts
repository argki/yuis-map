import { describe, expect, it } from 'vitest';
import {
  buildLocaMapUrl,
  extractWorkIdFromHref,
  normalizeCastWorks,
  resolveCategoryFromWorkId,
  validateExportedContent,
} from '../../scripts/adapters/loca-ash/parser.js';

describe('loca-ash 作品一覧パーサおよびエクスポート内容検証', () => {
  const baseUrl = 'https://loca.ash.jp/cast/argkyuix.htm';

  it('個別作品ページの相対/絶対URLから作品IDを正しく抽出する', () => {
    expect(extractWorkIdFromHref('../info/2016/d201610_nigehaji.htm', baseUrl)).toEqual({
      workId: 'd201610_nigehaji',
      workPageUrl: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
    });

    expect(extractWorkIdFromHref('/info/2022/t2022_kamakura.htm', baseUrl)).toEqual({
      workId: 't2022_kamakura',
      workPageUrl: 'https://loca.ash.jp/info/2022/t2022_kamakura.htm',
    });

    // 作品ページ以外のリンクは対象外として null を返す
    expect(extractWorkIdFromHref('../index.htm', baseUrl)).toBeNull();
    expect(extractWorkIdFromHref('https://loca.ash.jp/cast/index.htm', baseUrl)).toBeNull();
  });

  it('作品IDのプレフィックスから作品種別ラベルを正しく判定する', () => {
    expect(resolveCategoryFromWorkId('d201610_nigehaji')).toEqual({
      prefix: 'd',
      label: 'ドラマ',
    });
    expect(resolveCategoryFromWorkId('e2021_nigehaji')).toEqual({
      prefix: 'e',
      label: 'スペシャルドラマ',
    });
    expect(resolveCategoryFromWorkId('m2018_codeblue')).toEqual({
      prefix: 'm',
      label: '映画',
    });
    expect(resolveCategoryFromWorkId('t2022_kamakura')).toEqual({
      prefix: 't',
      label: '大河ドラマ',
    });
    expect(resolveCategoryFromWorkId('s2006_digimon')).toEqual({
      prefix: 's',
      label: '特撮・アニメ',
    });
    expect(resolveCategoryFromWorkId('x2026_unknown')).toEqual({
      prefix: 'x',
      label: 'その他',
    });
  });

  it('重複リンクを排除しつつ正規化済み作品一覧とロケ地マップURLを生成する', () => {
    const works = normalizeCastWorks(
      [
        {
          href: '../info/2016/d201610_nigehaji.htm',
          title: '  逃げるは恥だが役に立つ ',
          yearText: ' 2016年 ',
        },
        {
          href: '../info/2016/d201610_nigehaji.htm',
          title: '逃げるは恥だが役に立つ（重複）',
          yearText: '2016年',
        },
        {
          href: '../info/2018/m2018_codeblue.htm',
          title: 'コード・ブルー(映画)',
          yearText: '2018年',
        },
        {
          href: '../cast/other.htm',
          title: '無関係なリンク',
          yearText: null,
        },
      ],
      baseUrl,
    );

    expect(works).toEqual([
      {
        workId: 'd201610_nigehaji',
        title: '逃げるは恥だが役に立つ',
        year: '2016年',
        categoryPrefix: 'd',
        categoryLabel: 'ドラマ',
        workPageUrl: 'https://loca.ash.jp/info/2016/d201610_nigehaji.htm',
        locaMapUrl: buildLocaMapUrl('d201610_nigehaji'),
      },
      {
        workId: 'm2018_codeblue',
        title: 'コード・ブルー(映画)',
        year: '2018年',
        categoryPrefix: 'm',
        categoryLabel: '映画',
        workPageUrl: 'https://loca.ash.jp/info/2018/m2018_codeblue.htm',
        locaMapUrl: 'https://loca.ash.jp/cgi/locamap.cgi?id=m2018_codeblue',
      },
    ]);
  });

  it('GeoJSON / KML / GPX の内容検証と地点数カウントが正しく動作する', () => {
    const validGeoJson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [139.62, 35.5] },
          properties: {},
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [139.76, 35.68] },
          properties: {},
        },
      ],
    });
    expect(validateExportedContent(validGeoJson, 'geojson')).toEqual({
      valid: true,
      spotCount: 2,
      errorMessage: null,
    });

    expect(validateExportedContent('<html>403 Forbidden</html>', 'geojson').valid).toBe(false);

    const validKml = `<?xml version="1.0" encoding="UTF-8"?><kml><Document><Placemark><name>A</name></Placemark></Document></kml>`;
    expect(validateExportedContent(validKml, 'kml')).toEqual({
      valid: true,
      spotCount: 1,
      errorMessage: null,
    });

    const validGpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1"><wpt lat="35.6" lon="139.7"></wpt><wpt lat="35.7" lon="139.8"></wpt></gpx>`;
    expect(validateExportedContent(validGpx, 'gpx')).toEqual({
      valid: true,
      spotCount: 2,
      errorMessage: null,
    });
  });
});

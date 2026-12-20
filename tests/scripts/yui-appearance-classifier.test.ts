import { describe, expect, it } from 'vitest';
import { isYuiAppearedInScene } from '../../scripts/lib/yui-appearance-classifier.js';

describe('本人出演シーン分類器（isYuiAppearedInScene）', () => {
  it('新垣結衣さんの役名が登場するシーンを本人登場と判定する', () => {
    expect(
      isYuiAppearedInScene({
        作品ID: 'd201610_nigehaji',
        作品タイトル: '逃げるは恥だが役に立つ',
        作品種別: 'ドラマ',
        時期年: 2016,
        時期ラベル: '2016年10月',
        年代区分: '2010年代',
        シーン概要: '森山みくりがもやもやしながら歩いていた千木通り商店街(終)',
      }),
    ).toBe(true);
  });

  it('役名が会話の話題として出ただけのシーンや他キャラ専用シーンは本人未登場と判定する', () => {
    // 話題のみの登場（MARUGO GRANDE の実ケース）
    expect(
      isYuiAppearedInScene({
        作品ID: 'd201610_nigehaji',
        作品タイトル: '逃げるは恥だが役に立つ',
        作品種別: 'ドラマ',
        時期年: 2016,
        時期ラベル: '2016年10月',
        年代区分: '2010年代',
        シーン概要: '風見涼太と土屋百合が森山みくりについて話をしたレストラン(8)',
      }),
    ).toBe(false);

    // 他キャラ専用シーン
    expect(
      isYuiAppearedInScene({
        作品ID: 't2022_kamakura',
        作品タイトル: '鎌倉殿の13人',
        作品種別: '大河ドラマ',
        時期年: 2022,
        時期ラベル: '2022年',
        年代区分: '2020年代',
        シーン概要: '源頼朝と北条政子が話をしていた林の中の石段(2)',
      }),
    ).toBe(false);
  });

  it('人物名省略でも主人公が繰り返し登場する主要拠点は本人登場と判定する', () => {
    expect(
      isYuiAppearedInScene({
        作品ID: 'd200807_codeblue',
        作品タイトル: 'コード・ブルー',
        作品種別: 'ドラマ',
        時期年: 2008,
        時期ラベル: '2008年7月',
        年代区分: '2000年代',
        シーン概要: '翔陽大学附属北部病院',
      }),
    ).toBe(true);
  });
});

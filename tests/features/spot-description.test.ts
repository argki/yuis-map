import { describe, expect, it } from 'vitest';
import { getStandaloneSpotDescription } from '../../src/features/spot-detail/spotDescription.js';

describe('スポット概要と登場作品シーン概要の重複判定（getStandaloneSpotDescription）', () => {
  it('単一作品で description と scene が一致する場合は重複表示しない（null）', () => {
    expect(
      getStandaloneSpotDescription({
        description:
          '2009年4月24日放送『はなまるマーケット』「はなまるカフェ」にて名物「チーズどら焼」を紹介。',
        appearances: [
          {
            workId: 'tv_hanamaru_omeza',
            workTitle: 'はなまるマーケット',
            workCategory: 'バラエティ',
            year: 2009,
            periodLabel: '2009年4月24日放送',
            decade: '2000年代',
            scene:
              '2009年4月24日放送『はなまるマーケット』「はなまるカフェ」にて名物「チーズどら焼」を紹介。',
          },
        ],
      }),
    ).toBeNull();
  });

  it('複数作品の自動連結サマリー（【作品名】シーン概要）も重複表示しない（null）', () => {
    expect(
      getStandaloneSpotDescription({
        description:
          '【掟上今日子の備忘録】隠館厄介が依頼を受けた喫茶店\n【リーガル・ハイ】黛真知子が話を聞いた喫茶店',
        appearances: [
          {
            workId: 'w1',
            workTitle: '掟上今日子の備忘録',
            workCategory: 'ドラマ',
            year: 2015,
            periodLabel: '2015年10月',
            decade: '2010年代',
            scene: '隠館厄介が依頼を受けた喫茶店',
          },
          {
            workId: 'w2',
            workTitle: 'リーガル・ハイ',
            workCategory: 'ドラマ',
            year: 2012,
            periodLabel: '2012年4月',
            decade: '2010年代',
            scene: '黛真知子が話を聞いた喫茶店',
          },
        ],
      }),
    ).toBeNull();
  });

  it('登場作品シーンとは独立したスポット概要がある場合はそのまま表示する', () => {
    expect(
      getStandaloneSpotDescription({
        description: '昭和20年創業の老舗和洋菓子店。看板商品はチーズどら焼。',
        appearances: [
          {
            workId: 'tv_hanamaru_omeza',
            workTitle: 'はなまるマーケット',
            workCategory: 'バラエティ',
            year: 2009,
            periodLabel: '2009年4月24日放送',
            decade: '2000年代',
            scene: 'おめざとしてチーズどら焼を紹介',
          },
        ],
      }),
    ).toBe('昭和20年創業の老舗和洋菓子店。看板商品はチーズどら焼。');
  });
});

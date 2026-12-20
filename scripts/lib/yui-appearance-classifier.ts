import type { SpotAppearance } from '../../src/shared/schema/spot-schema.js';

/**
 * 全国ロケ地ガイド（loca.ash.jp）収録33作品＋追加作品における新垣結衣さんの役名・通称辞書。
 * 登場シーン概要から本人出演シーンかどうかを自動判定するために使用する。
 */
const YUI_ROLE_KEYWORDS_BY_WORK: Readonly<Record<string, readonly string[]>> = {
  d202304_kyojo0: ['隼田聖子', '聖子'],
  t2022_kamakura: ['八重', '八重姫'],
  d202104_dragon: ['香坂よしの', 'よしの'],
  e2021_nigehaji: ['森山みくり', '津崎みくり', 'みくり'],
  d202008_oyabaka: ['小比賀幸子', '幸子'],
  d201810_kemonare: ['深海晶', '晶'],
  e2018_codeblue: ['白石恵', '白石'],
  m2018_codeblue: ['白石恵', '白石'],
  d201707_codeblue: ['白石恵', '白石'],
  e2017_kizuna: ['松下将子', '将子'],
  d201610_nigehaji: ['森山みくり', 'みくり'],
  d201510_okitegami: ['掟上今日子', '今日子'],
  m2015_kuchibiru: ['柏木ユリ', 'ユリ'],
  d201401_ssaigo: ['林イルマ', 'イルマ'],
  e2014_legalhigh: ['黛真知子', '黛'],
  d201310_legalhigh: ['黛真知子', '黛'],
  d201304_soratobu: ['稲葉リカ', 'リカ'],
  e2013_legalhigh: ['黛真知子', '黛'],
  d201204_legalhigh: ['黛真知子', '黛'],
  e2012_yukai: ['花園絵里香', '絵里香'],
  d201107_zenkaigirl: ['鮎川若葉', '若葉'],
  e2011_ranma: ['天道あかね', 'あかね'],
  d201001_codeblue: ['白石恵', '白石'],
  d200904_smile09: ['三島花', '花'],
  e2009_codeblue: ['白石恵', '白石'],
  d200807_codeblue: ['白石恵', '白石'],
  m2008_furefure: ['百山桃子', '桃子'],
  d200707_papamusume: ['川原小梅', '小梅'],
  m2007_koizora: ['田原美嘉', '美嘉'],
  d200607_boss: ['梅村ひかり', 'ひかり'],
  d200604_gal: ['ナギサ'],
  s2006_digimon: ['藤枝淑乃', '淑乃'],
  d200507_dragon: ['香坂よしの', 'よしの'],
};

/**
 * 人物名が省略されていても新垣結衣さん演じる役が繰り返し登場する主要拠点キーワード辞書。
 * 作品IDごとに厳密に定義し、大河紀行コーナーやカメオ出演作品の無関係施設を誤混入させない。
 */
const PROTAGONIST_HUB_PATTERNS_BY_WORK: Readonly<Record<string, readonly RegExp[]>> = {
  d200507_dragon: [
    /龍山高/,
    /桜木弁護士事務所/,
    /大学入試センター試験会場/,
    /東京大学/,
    /特別授業で訪れた駅/,
  ],
  d200604_gal: [/エンゼル・ハート/, /よく出てくる/],
  d200607_boss: [/セント・アグネス学園/, /通学路/, /よく出てくる公園/, /きもだめし/],
  d200707_papamusume: [/桜台北高校/, /川原家/, /美生化粧品/, /家の近くの階段/, /よく出てくる公園/],
  d200807_codeblue: [/翔陽大学附属北部病院/, /エンディングに出てくる/],
  e2009_codeblue: [/翔陽大学附属北部病院/],
  d201001_codeblue: [/翔陽大学附属北部病院/],
  d201707_codeblue: [/翔陽大学附属北部病院/, /エンディングに出てくる/],
  e2018_codeblue: [/翔陽大学附属北部病院/],
  m2018_codeblue: [/翔陽大学附属北部病院/],
  d200904_smile09: [/町村フーズ/, /早川ビトの誕生日をお祝い/],
  d201107_zenkaigirl: [
    /鮫島桜川法律事務所/,
    /三つ葉の森保育園/,
    /結婚式の会場\(終\)/,
    /マルハ工房存続の署名/,
  ],
  e2011_ranma: [/天道道場/],
  d201204_legalhigh: [/古美門家/, /南モンブラン市/, /徳松醤油/, /裁判所/],
  e2013_legalhigh: [/古美門家/, /勅使河原家/],
  d201310_legalhigh: [/古美門家/, /奥蟹頭/, /最高裁判所/],
  e2014_legalhigh: [/古美門家/],
  d201304_soratobu: [
    /帝都テレビ/,
    /航空自衛隊浜松基地/,
    /宮城県松島基地/,
    /防衛省/,
    /懇親会の後に歩いていた/,
  ],
  d201401_ssaigo: [/国家公安委員会・警察庁/, /合同訓練/],
  m2015_kuchibiru: [/中五島中学校/, /よく出てくるカーブ/],
  d201510_okitegami: [/サンドグラス/],
  d201610_nigehaji: [/津崎家/, /森山家/, /両家の顔合わせ/, /ぶどう狩りに行った「金桜園」/],
  e2021_nigehaji: [/クローバー産婦人科クリニック/, /安産祈願を行った神社/],
  d201810_kemonare: [/5tap/, /ツクモ・クリエイト/],
  e2017_kizuna: [/福島競馬場/],
  d202304_kyojo0: [/神奈川県警察本部/],
  m2007_koizora: [/ヒロから頼まれて現像に出した写真屋/, /辛い目に遭う花畑/],
  m2008_furefure: [/櫻木高等学校/, /よく出てくる緑地/, /銭湯/],
};

/**
 * 1つの登場作品シーン（全国ロケ地ガイド由来）に新垣結衣さん本人が登場しているか判定する。
 */
export function isYuiAppearedInScene(appearance: SpotAppearance): boolean {
  const scene = appearance.シーン概要 ?? '';
  if (scene.includes('新垣結衣') || scene.includes('ガッキー')) {
    return true;
  }

  const workId = appearance.作品ID;
  if (!workId) {
    return false;
  }

  // 1. 役名マッチ（ただし「〜について話をした」「〜のことを話した」等、会話の話題のみの登場は除外）
  const roleKeywords = YUI_ROLE_KEYWORDS_BY_WORK[workId] ?? [];
  for (const role of roleKeywords) {
    if (!scene.includes(role)) {
      continue;
    }
    const topicOnlyRegex = new RegExp(
      `${role}(?:について話|のことを話|の話をして|の噂|の行方|を探し|に似た)`,
    );
    if (!topicOnlyRegex.test(scene)) {
      return true;
    }
  }

  // 2. 主人公が繰り返し登場する主要拠点マッチ
  const hubPatterns = PROTAGONIST_HUB_PATTERNS_BY_WORK[workId] ?? [];
  for (const pattern of hubPatterns) {
    if (pattern.test(scene)) {
      return true;
    }
  }

  return false;
}

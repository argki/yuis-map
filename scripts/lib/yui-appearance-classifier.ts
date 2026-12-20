import type { SpotAppearance } from '../../src/shared/schema/spot-schema.js';

/**
 * 全国ロケ地ガイド（loca.ash.jp）収録33作品＋追加作品における新垣結衣さんの役名・通称辞書。
 * 登場シーン概要に本人役名が含まれるかを判定するために使用する。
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
 * 人物名が省略されていても、あるいは他キャラの名字・イベント名を含んでいても
 * 新垣結衣さん演じる役が繰り返し登場する主要拠点・家族拠点パターン。
 */
const PROTAGONIST_HUB_PATTERNS_BY_WORK: Readonly<Record<string, readonly RegExp[]>> = {
  d200507_dragon: [
    /龍山高/,
    /桜木弁護士事務所/,
    /大学入試センター試験会場/,
    /東京大学/,
    /特別授業で訪れた駅/,
  ],
  d200604_gal: [/エンゼル・?ハート/, /エンジェルハート/, /よく出てくる/],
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
  e2012_yukai: [/花園家/],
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
 * 大河ドラマ『鎌倉殿の13人』の番組末尾「鎌倉殿の13人紀行」（史跡・寺社紹介映像でキャスト不出演）を
 * 確実に識別するためのパターン。
 */
const KAMAKURA_KIKO_PATTERN =
  /ゆかりの|があった場所|と伝わる|を祭る|を祀る|を祀った|を見下ろす|が創建|が配流|が崇敬|が火葬|が拠点を置いた|をイメージした|の碑がある|鎌倉大仏|小町通り|鶴岡八幡宮二の鳥居|鎌倉駅|大仏切り通し|亀ケ谷坂|朝夷奈切通|を結ぶ古道|石橋山古戦場|上総介塔|北条政子産湯の井戸|山木の館の近く|平家軍が陣を敷いた|比企一族が深く帰依|佐竹氏の|木曽義仲が|後白河法皇の|千葉家の守護神|東京湾を渡るフェリー|安房に上陸した|隠れていた洞窟|安房に向けて船を出した|打倒平家|幕府を開いた|監視役を務めた|が生まれた|が出会った|屋敷があった場所|石橋山の戦いの時|命を落としたという|太刀についた|黄瀬川沿いにある八幡神社|佐竹氏が立てこもった|居城・太田城/;

/**
 * 『親バカ青春白書』で新垣結衣さん（小比賀幸子）は故人（回想・写真・夢のみ出演）であるため、
 * 現代軸の大学・学生イベント・出版社シーンを確実に除外するためのパターン。
 */
const OYABAKA_MODERN_CAMPUS_PATTERN =
  /立青大学|ミスコン会場|インカレのイベント会場|落研の新歓コンパ|想英社/;

/**
 * 2番目以降の `※` セグメントが「別の独立したシーン」ではなく、
 * 1番目のシーンに対する施設名・部屋名・閉店/移転/解体・立入制限・撮影メモ等の補足注釈かを判定する。
 */
function isSupplementaryNoteSegment(segment: string): boolean {
  // 閉店・解体・移転・立入注意・撮影時期・碑や像の補足など
  if (
    /(?:閉店|閉館|閉園|閉校|解体|取り壊|移転|改築|建て替え|放映時|放送時|撮影時|私有地のため|立ち入り|立入|合成|の碑|像がある|が紹介された|上空から|展望デッキ|オブジェ)/.test(
      segment,
    )
  ) {
    return true;
  }
  // 話数表記も動作（動詞・形容詞的述語）も人物も含まない短い場所名・部屋名補足（例: 「ザ・キャピトルスイート」「市民ホール」「1号館」「築池のウッドデッキの脇にある階段」）
  const hasActionOrEpisode =
    /\([0-9,・、終前中後]+\)/.test(segment) ||
    /(?:した|いた|った|れた|えた|めた|けた|せた|てた|出た|見た|来た|行った|話|歩|走|食|飲|買|会|待|撮|乗|降|住|働|通)/.test(
      segment,
    );
  if (!hasActionOrEpisode) {
    return true;
  }
  return false;
}

/**
 * 主語句が「本人も含まれ得るグループ・集合表現・事象・乗り物・施設」であるかを判定する。
 * これらに該当する場合は他キャラ専用シーンとはみなさず除外しない。
 */
const GROUP_OR_NON_PERSON_SUBJECT_PATTERN =
  /^(?:5人|全員|みんな|3A(?:の生徒)?|特進クラスの生徒たち|生徒たち|クラスメイト|エンゼル・?ハート(?:のメンバー)?|エンジェルハート(?:のメンバー)?|合唱部(?:の部員たち)?|応援団(?:のOB合宿会)?|ドクターヘリ|ヘリ|救急車|乗客|妊婦|落石事故|爆発事故|多重事故|荷崩れ事故|線路内の崩落事故|山車の横転事故|通り魔事件|事故|事件|練習試合|試合|大会|コンクール|相馬野馬追|野馬追|「.+」)$/;

/**
 * 特定の他キャラクター（個人名・固有役名・他組織/他役職）が動作主・所有者となっていることを判定するパターン。
 * 本人役名・本人名が含まれないセグメントにのみ適用する。
 */
const OTHER_CHARACTER_ACTION_PATTERNS: readonly RegExp[] = [
  // 「〇〇が〜」「〇〇と△△が〜」「〇〇、△△、□□が〜」の動作主表現
  /^([^。()（）「」]{1,36}?)(?:たち|ら)?(?:が|といた[^、。()（）「」]{1,18}?の)/,
  // 「〇〇を乗せた△△の〜」のような他キャラ同乗・運転表現
  /^([^、。()（）「」]{2,14}?)を乗せた/,
  // 「〇〇の(実家|家|部屋|自宅|住む|働く|務める|バイト先|行きつけ|運転する|乗った|店|喫茶店|マンション|告別式|妻|子供|婚約者|秘書|仲間|会社)」の個人所有表現
  /^([^、。()（）「」]{2,14}?)の(?:実家|家|部屋|自宅|住む|働く|務める|バイト先|行きつけ|運転する|乗った|店|喫茶店|マンション|告別式|妻|子供|婚約者|秘書|仲間|会社)/,
];

/**
 * 抽出された主語句が「特定の他キャラクター個人名または他キャラ専用役柄」かどうかを判定する。
 * 施設名・一般名詞・集合表現を誤って他キャラと誤認しないよう厳格に絞り込む。
 */
function isSpecificOtherCharacterSubject(rawSubject: string): boolean {
  const subject = rawSubject
    .trim()
    .replace(
      /^(?:かつて|冒頭に|オープニングで|半年前に|事件当日の\d+時に|石橋山の戦いの時、?|写真に写っていた以前、?|(?:\d+日目の)?[^、。]+ときに)/,
      '',
    )
    .trim();

  if (subject.length === 0) {
    return false;
  }

  // グループ・集合表現・事象・乗り物などは本人出演の可能性があるため絶対に除外しない
  if (GROUP_OR_NON_PERSON_SUBJECT_PATTERN.test(subject)) {
    return false;
  }

  // 2名以上の並列（「AとB」「A、B、C」形式）は、先頭の人物が特定他キャラ名なら他キャラ専用と判定する
  if (/[と、]/.test(subject)) {
    const parts = subject
      .split(/[と、]/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length >= 2 && parts.every((part) => isSpecificOtherCharacterSubject(part))) {
      return true;
    }
    // 「〇〇と△△の子供」のような場合も先頭が個人名なら他キャラ専用
    if (parts[0] && isSpecificOtherCharacterSubject(parts[0])) {
      return true;
    }
    return false;
  }

  const normalizedLead = subject.replace(/(?:たち|ら)(?:\d+人)?$/, '').trim();
  if (normalizedLead.length === 0 || GROUP_OR_NON_PERSON_SUBJECT_PATTERN.test(normalizedLead)) {
    return false;
  }

  // 施設・地名・組織名・一般イベント名詞・一般語は他キャラ個人ではない
  if (
    /(?:高校|高等学校|中学校|小学校|大学|学園|学校|病院|クリニック|公園|緑地|海岸|砂浜|橋|道|道路|通り|駅|港|空港|ビル|タワー|ホテル|旅館|店|食堂|レストラン|居酒屋|カフェ|バー|事務所|警察署|検察庁|裁判所|銀行|神社|寺|寺院|教会|ホール|会館|劇場|球場|グラウンド|競技場|スタジアム|スタジオ|基地|会社|製作所|エステート|センター|プラザ|モール|スーパー|商店街|駐車場|踏切|交差点|坂|階段|並木|遊歩道|河川敷|運河|トンネル|事故|事件|試合|大会|コンクール|合宿|野馬追|祭り|イベント|コンパ|説明会|発表会|結婚式|パーティー|風景|外観|看板|車|電車|タクシー|ヘリ|バイク|船|フェリー|ランドセル|花|木|雪|雨|風|光|音|声|文字|電話|メール|ニュース|番組|取材|撮影|検証|ロケ|工事|捜査|試験|模試|授業|訓練|練習|演奏|合唱|応援|住民|食品|建設|反対派|乗客|妊婦|子供|男性|女性|人)$/.test(
      normalizedLead,
    )
  ) {
    return false;
  }

  // 明確な他キャラ専用組織・役柄・2文字漢字名/1文字名
  if (
    /^(?:関東鋭牙会のメンバー|原告団の男|駐在警官|霊媒師|教頭|秘書|服部|近藤|優|雪絵|陽太|勝俣|堀田)$/.test(
      normalizedLead,
    )
  ) {
    return true;
  }

  // 日本人フルネーム（漢字・ノ等2〜3文字の姓＋漢字/ひらがな/カタカナ1〜4文字の名）
  if (/^[一-龥々][一-龥々ァ-ヶー]{1,2}[一-龥々ぁ-んァ-ヶー]{1,4}$/.test(normalizedLead)) {
    return true;
  }
  // カタカナ固有キャラ名（例: サキ, ユリカ, レミ, リリカ, カマンベール, ジェロニモ3世）
  if (/^[ァ-ヶー]{2,10}(?:\d世)?$/.test(normalizedLead)) {
    return true;
  }

  return false;
}

/**
 * 話数表記（例: `(1)`, `(3,4)`, `(終)`）をすべて抽出する。
 */
function extractEpisodeTokens(segment: string): string[] {
  const tokens: string[] = [];
  const matches = segment.matchAll(/\(([0-9,・、終前中後]+)\)/g);
  for (const match of matches) {
    if (!match[1]) {
      continue;
    }
    for (const part of match[1].split(/[,・、]/)) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        tokens.push(trimmed);
      }
    }
  }
  return tokens;
}

/**
 * シーン概要文字列を `※` で分割し、単なる補足注釈を除いた「シーン記述セグメント一覧」を返す。
 */
function extractSceneSegments(scene: string): string[] {
  const rawSegments = scene
    .split(/\s*※\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (rawSegments.length <= 1) {
    return rawSegments;
  }

  const result: string[] = [rawSegments[0] as string];
  for (const seg of rawSegments.slice(1)) {
    if (!isSupplementaryNoteSegment(seg)) {
      result.push(seg);
    }
  }
  return result;
}

/**
 * 単一のシーン記述セグメントが「本人出演の可能性がある（除外対象外）」かどうかを判定する。
 * 原則 true とし、「本人以外の役柄しか書かれていない場合」または
 * 「確実な情報ソースに基づき明らかに本人が出ていないシーン」に限って false を返す。
 */
function isYuiAppearedInSegment(segment: string, workId: string | null): boolean {
  // 1. 本人名の直接言及があれば即座に本人登場
  if (segment.includes('新垣結衣') || segment.includes('ガッキー')) {
    return true;
  }

  // 2. 確実な情報ソース: 大河ドラマ『鎌倉殿の13人』の番組末尾「紀行コーナー」はキャスト不出演
  if (workId === 't2022_kamakura' && KAMAKURA_KIKO_PATTERN.test(segment)) {
    return false;
  }

  // 3. 本人役名の照合（ただし会話の話題やメール・電話の発信元のみの言及は明確に本人未登場として除外）
  if (workId) {
    const roleKeywords = YUI_ROLE_KEYWORDS_BY_WORK[workId] ?? [];
    let matchedIndirectOnly = false;
    for (const role of roleKeywords) {
      if (!segment.includes(role)) {
        continue;
      }
      const indirectMentionRegex = new RegExp(
        `${role}(?:について話|のことを話|の話をして|の噂|の行方|を探し|に似た|から(?:助けを求めるメール|電話|連絡|メール|手紙)|宛の)`,
      );
      if (indirectMentionRegex.test(segment)) {
        matchedIndirectOnly = true;
      } else {
        return true;
      }
    }
    if (matchedIndirectOnly) {
      return false;
    }
  }

  // 4. 確実な情報ソースに基づく限定出演作品の非出演枠
  if (workId === 'd202104_dragon') {
    // ドラゴン桜2（2021）: 新垣結衣さん（香坂よしの）は最終話（第10話）のみサプライズ出演
    const episodes = extractEpisodeTokens(segment);
    if (episodes.length > 0 && !episodes.includes('終') && !episodes.includes('10')) {
      return false;
    }
  }
  if (workId === 'd202304_kyojo0') {
    // 風間公親－教場0－: 新垣結衣さん（隼田聖子）は第3話・第4話担当新人刑事
    const episodes = extractEpisodeTokens(segment);
    if (episodes.length > 0 && !episodes.includes('3') && !episodes.includes('4')) {
      return false;
    }
  }
  if (workId === 'd202008_oyabaka') {
    // 親バカ青春白書: 新垣結衣さん（小比賀幸子）は故人（回想・写真・夢のみ）のため現代軸大学シーンには不出演
    if (OYABAKA_MODERN_CAMPUS_PATTERN.test(segment)) {
      return false;
    }
  }

  // 5. 本人が繰り返し登場する主要拠点・家族拠点は他キャラ名を含んでいても除外しない
  if (workId) {
    const hubPatterns = PROTAGONIST_HUB_PATTERNS_BY_WORK[workId] ?? [];
    for (const pattern of hubPatterns) {
      if (pattern.test(segment)) {
        return true;
      }
    }
  }

  // 6. 本人以外の役柄（他キャラ個人名・他キャラ専用役柄）しか書かれていないシーンを除外
  for (const pattern of OTHER_CHARACTER_ACTION_PATTERNS) {
    const match = segment.match(pattern);
    if (match?.[1] && isSpecificOtherCharacterSubject(match[1])) {
      return false;
    }
  }

  // 7. 上記の明確な除外条件に該当しない場合（人物名省略の施設・イベント・集合シーン等）は本人出演ありとして表示する
  return true;
}

/**
 * 1つの登場作品シーン（全国ロケ地ガイド由来）に新垣結衣さん本人が登場しているか判定する。
 * 複数シーンが `※` 区切りで併記されている場合は、1つでも本人出演の可能性があるシーンを含めば true とする。
 */
export function isYuiAppearedInScene(appearance: SpotAppearance): boolean {
  const scene = (appearance.シーン概要 ?? '').trim();
  if (scene.length === 0) {
    return true;
  }

  const segments = extractSceneSegments(scene);
  if (segments.length === 0) {
    return true;
  }

  return segments.some((segment) => isYuiAppearedInSegment(segment, appearance.作品ID));
}

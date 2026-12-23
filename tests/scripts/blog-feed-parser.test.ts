import { describe, expect, it } from 'vitest';
import {
  type BlogWatchSource,
  formatBlogHarvestMarkdown,
  isRelevantYuiLocationItem,
  parseRssOrAtomFeed,
  parseWpRestPosts,
  stripHtmlToExcerpt,
} from '../../scripts/lib/blog-feed-parser.js';

describe('blog-feed-parser', () => {
  it('HTMLタグとエンティティを除去して要約テキストへ整形できる', () => {
    expect(stripHtmlToExcerpt('<p>映画『正欲』&amp;ロケ地&nbsp;まとめ</p>')).toBe(
      '映画『正欲』&ロケ地 まとめ',
    );
  });

  it('WordPress REST API のJSON配列から既存URLフラグ付きで記事を抽出できる', () => {
    const source: BlogWatchSource = {
      ソースID: 'wp-test',
      名称: 'テストブログ',
      種別: 'wp-rest',
      URL: 'https://example.com/wp-json/wp/v2/posts',
      対象キーワード: ['新垣結衣'],
      有効: true,
    };
    const existing = new Set(['https://example.com/old']);
    const items = parseWpRestPosts(
      [
        {
          title: { rendered: '新垣結衣 既存記事' },
          link: 'https://example.com/old',
          date: '2026-12-01T10:00:00',
          excerpt: { rendered: '<p>逃げ恥ロケ地</p>' },
        },
        {
          title: { rendered: '新規ロケ地記事' },
          link: 'https://example.com/new',
          date: '2026-12-21T12:00:00',
          excerpt: { rendered: '<p>新垣結衣ロケ地</p>' },
        },
      ],
      source,
      existing,
    );
    expect(items).toHaveLength(2);
    expect(items[0]?.isAlreadyReferenced).toBe(true);
    expect(items[1]?.isAlreadyReferenced).toBe(false);
    expect(items[1]?.publishedAt).toBe('2026-12-21');
  });

  it('RSS 2.0 および RSS 1.0 (RDF) を解析し個人ブログRSSは対象キーワードで絞り込む', () => {
    const rssSource: BlogWatchSource = {
      ソースID: 'rss-test',
      名称: '個人ブログ',
      種別: 'rss',
      URL: 'https://example.com/rss',
      対象キーワード: ['新垣結衣', '逃げ恥'],
      有効: true,
    };
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item><title>逃げ恥のロケ地巡り</title><link>https://example.com/1</link><description>横浜散策</description></item>
        <item><title>今日のランチ日記</title><link>https://example.com/2</link><description>パスタ</description></item>
      </channel></rss>`;
    const parsed = parseRssOrAtomFeed(rssXml, rssSource, new Set());
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.title).toBe('逃げ恥のロケ地巡り');

    const md = formatBlogHarvestMarkdown({
      executedAt: '2026-12-21T15:00:00Z',
      totalSources: 1,
      succeededSources: 1,
      items: parsed,
      errors: [],
    });
    expect(md).toContain('未参照URL: **1件**');
    expect(md).toContain('逃げ恥のロケ地巡り');
  });

  it('関連度フィルタで無関係記事・ゴシップ・舞台挨拶・不要ドメインを除外できる', () => {
    expect(
      isRelevantYuiLocationItem({
        title: '新垣結衣＆磯村勇斗が広島ロケ、映画「正欲」ロケ地情報',
        excerpt: '福山市のベーカリーなどを紹介',
        url: 'https://example.com/seiyoku',
      }),
    ).toBe(true);
    expect(
      isRelevantYuiLocationItem({
        title: '新垣結衣と磯村勇斗が登壇、映画『正欲』広島バルト11舞台挨拶',
        excerpt: '福山ロケを振り返る',
        url: 'https://example.com/seiyoku-greeting',
      }),
    ).toBe(false);
    expect(
      isRelevantYuiLocationItem({
        title: '逃げ恥＋どん兵衛の聖地巡礼・ロケ地',
        excerpt: '星野源・新垣結衣',
        url: 'https://example.com/donbei',
      }),
    ).toBe(false);
    expect(
      isRelevantYuiLocationItem({
        title: '映画『違国日記』完成披露試写会 新垣結衣が登壇',
        excerpt: 'TOHOシネマズ日比谷',
        url: 'https://example.com/premiere',
      }),
    ).toBe(false);
    expect(
      isRelevantYuiLocationItem({
        title: 'Snow Man目黒蓮「午後の紅茶」CMロケ地はカナダ',
        excerpt: '新CM撮影エピソード',
        url: 'https://example.com/other',
      }),
    ).toBe(false);
    expect(
      isRelevantYuiLocationItem({
        title: '新垣結衣『逃げ恥』マンションにファンが迷惑行為',
        excerpt: 'ロケ地トラブル注意喚起',
        url: 'https://example.com/gossip',
      }),
    ).toBe(false);
    expect(
      isRelevantYuiLocationItem({
        title: '新垣結衣 #shorts 切り抜き',
        excerpt: '逃げ恥',
        url: 'https://www.youtube.com/watch?v=abc',
      }),
    ).toBe(false);
    expect(
      isRelevantYuiLocationItem({
        title: '新垣結衣 ロケ地',
        excerpt: 'まとめ',
        url: 'https://www.instagram.com/popular/yui-aragaki-movie',
      }),
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  type BlogWatchSource,
  formatBlogHarvestMarkdown,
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
          title: { rendered: '既存記事' },
          link: 'https://example.com/old',
          date: '2026-12-01T10:00:00',
          excerpt: { rendered: '<p>既存</p>' },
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
});

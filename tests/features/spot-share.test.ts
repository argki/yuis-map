import { describe, expect, it, vi } from 'vitest';
import {
  buildSpotSharePayload,
  buildSpotShareUrl,
  buildUrlWithSpotParam,
  readSpotIdFromSearch,
  shareSpot,
} from '../../src/features/spot-detail/spotShare.js';
import type { CompiledSpot } from '../../src/shared/types/spot-index.js';

function createSampleSpot(overrides: Partial<CompiledSpot> = {}): CompiledSpot {
  return {
    id: 'spot-00191298fbf3',
    name: 'アゼチ岬',
    aliases: [],
    prefecture: '沖縄県',
    city: '南城市',
    address: '沖縄県南城市知念久高',
    lat: 26.1977,
    lng: 127.8266,
    nearestStation: null,
    status: '常設施設・屋外',
    statusMemo: null,
    statusCheckedAt: null,
    openingHours: null,
    yuiAppeared: true,
    category: '公園・屋外',
    description: '海を見渡せる岬',
    gourmetMemo: null,
    appearances: [
      {
        workId: 'work-hanamizuki',
        workTitle: 'ハナミズキ',
        workCategory: '映画',
        year: 2010,
        periodLabel: '2010年',
        decade: '2010年代',
        scene: 'ロケ地',
      },
    ],
    workIds: ['work-hanamizuki'],
    years: [2010],
    decades: ['2010年代'],
    tags: [],
    sources: [],
    searchText: 'アゼチ岬 ハナミズキ',
    ...overrides,
  };
}

describe('spotShare ユーティリティ', () => {
  it('buildSpotShareUrl はサブパスを維持しつつ不要なクエリ・ハッシュを除いて ?spot=<id> を生成する', () => {
    const shareUrl = buildSpotShareUrl(
      'spot-00191298fbf3',
      'https://example.github.io/yuis-map/?foo=bar#section',
    );
    expect(shareUrl).toBe('https://example.github.io/yuis-map/?spot=spot-00191298fbf3');
  });

  it('readSpotIdFromSearch は有効ID・未指定・空白文字を正しく読み取る', () => {
    expect(readSpotIdFromSearch('?spot=spot-00191298fbf3')).toBe('spot-00191298fbf3');
    expect(readSpotIdFromSearch('?other=1&spot=%20spot-abc%20')).toBe('spot-abc');
    expect(readSpotIdFromSearch('?spot=   ')).toBeNull();
    expect(readSpotIdFromSearch('')).toBeNull();
  });

  it('buildUrlWithSpotParam は他クエリを維持しつつ spot パラメータを追加・除去する', () => {
    expect(
      buildUrlWithSpotParam('https://example.github.io/yuis-map/?utm_source=x', 'spot-123'),
    ).toBe('/yuis-map/?utm_source=x&spot=spot-123');
    expect(
      buildUrlWithSpotParam('https://example.github.io/yuis-map/?utm_source=x&spot=spot-123', null),
    ).toBe('/yuis-map/?utm_source=x');
    expect(buildUrlWithSpotParam('https://example.github.io/yuis-map/?spot=spot-123', null)).toBe(
      '/yuis-map/',
    );
  });

  it('buildSpotSharePayload はスポット名と代表作品名を含む共有テキストを生成する', () => {
    const spot = createSampleSpot();
    const payload = buildSpotSharePayload(
      spot,
      'https://example.github.io/yuis-map/?spot=spot-00191298fbf3',
    );
    expect(payload).toEqual({
      title: "アゼチ岬 | Yui's Map",
      text: "アゼチ岬（ハナミズキ）- Yui's Map 聖地巡礼マップ",
      url: 'https://example.github.io/yuis-map/?spot=spot-00191298fbf3',
    });
  });

  it('shareSpot は Web Share API 成功時に shared を返す', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeClipboard = vi.fn();
    const result = await shareSpot(createSampleSpot(), 'https://example.github.io/yuis-map/', {
      share,
      writeClipboard,
    });
    expect(result).toBe('shared');
    expect(share).toHaveBeenCalledWith({
      title: "アゼチ岬 | Yui's Map",
      text: "アゼチ岬（ハナミズキ）- Yui's Map 聖地巡礼マップ",
      url: 'https://example.github.io/yuis-map/?spot=spot-00191298fbf3',
    });
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  it('shareSpot は共有シートキャンセル（AbortError）時にコピーへ落ちず cancelled を返す', async () => {
    const abortError = new DOMException('User cancelled', 'AbortError');
    const share = vi.fn().mockRejectedValue(abortError);
    const writeClipboard = vi.fn();
    const result = await shareSpot(createSampleSpot(), 'https://example.github.io/yuis-map/', {
      share,
      writeClipboard,
    });
    expect(result).toBe('cancelled');
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  it('shareSpot は Web Share API 非対応時にクリップボードへ URL をコピーして copied を返す', async () => {
    const writeClipboard = vi.fn().mockResolvedValue(undefined);
    const result = await shareSpot(createSampleSpot(), 'https://example.github.io/yuis-map/', {
      share: undefined,
      writeClipboard,
    });
    expect(result).toBe('copied');
    expect(writeClipboard).toHaveBeenCalledWith(
      'https://example.github.io/yuis-map/?spot=spot-00191298fbf3',
    );
  });

  it('shareSpot は Clipboard API も失敗した場合にフォールバックコピーを試行する', async () => {
    const writeClipboard = vi.fn().mockRejectedValue(new Error('Permission denied'));
    const fallbackCopy = vi.fn().mockReturnValue(true);
    const result = await shareSpot(createSampleSpot(), 'https://example.github.io/yuis-map/', {
      share: undefined,
      writeClipboard,
      fallbackCopy,
    });
    expect(result).toBe('copied');
    expect(fallbackCopy).toHaveBeenCalledWith(
      'https://example.github.io/yuis-map/?spot=spot-00191298fbf3',
    );
  });
});

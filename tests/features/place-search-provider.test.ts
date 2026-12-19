import { describe, expect, it, vi } from 'vitest';
import { createPlaceSearchProvider } from '../../src/features/search/placeSearchProvider.js';

describe('場所検索プロバイダ（Geoapify + 国土地理院フォールバック）', () => {
  it('Geoapify 正常応答時は候補を返し、同一クエリはメモリキャッシュを再利用する', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          features: [
            {
              properties: {
                place_id: 'geo-1',
                address_line1: '渋谷駅',
                address_line2: '東京都渋谷区',
                lat: 35.658,
                lon: 139.7016,
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const provider = createPlaceSearchProvider({
      geoapifyApiKey: 'test-free-key',
      fetchFn: mockFetch,
    });

    const first = await provider.search('渋谷駅');
    expect(first.provider).toBe('geoapify');
    expect(first.fallbackNotice).toBeNull();
    expect(first.suggestions[0]?.label).toBe('渋谷駅');

    const second = await provider.search('渋谷駅');
    expect(second).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('Geoapify が 429 上限応答を返した場合は国土地理院 API へ自動フォールバックする', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              geometry: { coordinates: [139.7016, 35.658] },
              properties: { title: '東京都渋谷区道玄坂' },
            },
          ]),
          { status: 200 },
        ),
      );

    const provider = createPlaceSearchProvider({
      geoapifyApiKey: 'test-free-key',
      fetchFn: mockFetch,
    });

    const result = await provider.search('渋谷');
    expect(result.provider).toBe('gsi');
    expect(result.fallbackNotice).toContain('日次上限');
    expect(result.suggestions[0]?.label).toBe('東京都渋谷区道玄坂');
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('API キー未設定時は最初から国土地理院 API で検索する', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            geometry: { coordinates: [139.6225, 35.4658] },
            properties: { title: '神奈川県横浜市西区' },
          },
        ]),
        { status: 200 },
      ),
    );

    const provider = createPlaceSearchProvider({
      geoapifyApiKey: '',
      fetchFn: mockFetch,
    });

    const result = await provider.search('横浜');
    expect(result.provider).toBe('gsi');
    expect(result.suggestions[0]?.lat).toBe(35.4658);
    expect(result.suggestions[0]?.lng).toBe(139.6225);
  });
});

/**
 * 指定キーワード（駅名・商業施設名・住所等）の位置解決を行う場所検索プロバイダ層。
 * メインに Geoapify Autocomplete API（クレカ不要・日次 3,000 回無料・超過時 429 停止）を使用し、
 * API キー未設定・429 上限到達・通信障害時は国土地理院住所検索 API へ自動フォールバックする。
 */

export type PlaceProviderKind = 'geoapify' | 'gsi';

export interface PlaceSuggestion {
  readonly id: string;
  readonly label: string;
  readonly subLabel: string | null;
  readonly lat: number;
  readonly lng: number;
  readonly provider: PlaceProviderKind;
}

export interface PlaceSearchResponse {
  readonly suggestions: readonly PlaceSuggestion[];
  readonly provider: PlaceProviderKind;
  readonly fallbackNotice: string | null;
}

export interface PlaceSearchProvider {
  search(query: string, signal?: AbortSignal): Promise<PlaceSearchResponse>;
}

interface GeoapifyFeature {
  readonly properties?: {
    readonly place_id?: string;
    readonly formatted?: string;
    readonly name?: string;
    readonly address_line1?: string;
    readonly address_line2?: string;
    readonly lat?: number;
    readonly lon?: number;
  };
  readonly geometry?: {
    readonly coordinates?: readonly [number, number];
  };
}

interface GeoapifyApiPayload {
  readonly features?: readonly GeoapifyFeature[];
}

interface GsiAddressFeature {
  readonly geometry?: {
    readonly coordinates?: readonly [number, number];
  };
  readonly properties?: {
    readonly title?: string;
  };
}

/**
 * Geoapify Autocomplete API 呼び出し。
 * `filter=countrycode:jp&lang=ja` で日本国内の駅名・施設名・住所を日本語優先で候補取得する。
 */
export async function searchWithGeoapify(
  query: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const url = new URL('https://api.geoapify.com/v1/geocode/autocomplete');
  url.searchParams.set('text', query);
  url.searchParams.set('lang', 'ja');
  url.searchParams.set('filter', 'countrycode:jp');
  url.searchParams.set('limit', '5');
  url.searchParams.set('apiKey', apiKey);

  const response = await fetchFn(url.toString(), signal ? { signal } : undefined);
  if (!response.ok) {
    const error = new Error(`Geoapify API error: HTTP ${response.status}`);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }

  const payload = (await response.json()) as GeoapifyApiPayload;
  const features = payload.features ?? [];
  const results: PlaceSuggestion[] = [];

  for (let i = 0; i < features.length; i += 1) {
    const feature = features[i];
    const props = feature?.properties;
    const coords = feature?.geometry?.coordinates;
    const lat = typeof props?.lat === 'number' ? props.lat : coords?.[1];
    const lng = typeof props?.lon === 'number' ? props.lon : coords?.[0];
    if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }

    const label = (props?.address_line1 || props?.name || props?.formatted || '').trim();
    if (label.length === 0) {
      continue;
    }
    const subLabel =
      props?.address_line2 && props.address_line2.trim() !== label
        ? props.address_line2.trim()
        : null;

    results.push({
      id: props?.place_id ?? `geoapify-${i}-${lat}-${lng}`,
      label,
      subLabel,
      lat,
      lng,
      provider: 'geoapify',
    });
  }

  return results;
}

/**
 * 国土地理院住所検索 API 呼び出し（フォールバック用・API キー不要）。
 */
export async function searchWithGsi(
  query: string,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const url = new URL('https://msearch.gsi.go.jp/address-search/AddressSearch');
  url.searchParams.set('q', query);

  const response = await fetchFn(url.toString(), signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error(`国土地理院 API error: HTTP ${response.status}`);
  }

  const payload = (await response.json()) as readonly GsiAddressFeature[];
  const results: PlaceSuggestion[] = [];

  for (let i = 0; i < Math.min(payload.length, 5); i += 1) {
    const item = payload[i];
    const coords = item?.geometry?.coordinates;
    const title = item?.properties?.title?.trim();
    if (!coords || coords.length < 2 || !title) {
      continue;
    }
    const lng = coords[0];
    const lat = coords[1];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }

    results.push({
      id: `gsi-${i}-${lat}-${lng}`,
      label: title,
      subLabel: '国土地理院 住所検索',
      lat,
      lng,
      provider: 'gsi',
    });
  }

  return results;
}

/**
 * キャッシュおよび自動フォールバックを備えた場所検索プロバイダ。
 * 無料枠消費を抑えるため、セッション内では同一クエリの結果をメモリキャッシュする。
 */
export function createPlaceSearchProvider(options?: {
  readonly geoapifyApiKey?: string | undefined;
  readonly fetchFn?: typeof fetch | undefined;
}): PlaceSearchProvider {
  const apiKey = options?.geoapifyApiKey?.trim() ?? '';
  const fetchFn = options?.fetchFn ?? fetch;
  const cache = new Map<string, PlaceSearchResponse>();

  return {
    async search(rawQuery: string, signal?: AbortSignal): Promise<PlaceSearchResponse> {
      const query = rawQuery.trim();
      if (query.length < 2) {
        return { suggestions: [], provider: apiKey ? 'geoapify' : 'gsi', fallbackNotice: null };
      }

      const cacheKey = query.toLowerCase();
      const cached = cache.get(cacheKey);
      if (cached) {
        return cached;
      }

      // Geoapify API キー設定時は優先呼び出しし、失敗（429含む）時のみ国土地理院へフォールバックする
      if (apiKey.length > 0) {
        try {
          const suggestions = await searchWithGeoapify(query, apiKey, fetchFn, signal);
          const response: PlaceSearchResponse = {
            suggestions,
            provider: 'geoapify',
            fallbackNotice: null,
          };
          cache.set(cacheKey, response);
          return response;
        } catch (error: unknown) {
          // ユーザー入力変更によるキャンセル時はフォールバックせずそのまま中断する
          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }
          if (signal?.aborted) {
            throw error;
          }
          const status =
            error instanceof Error && 'status' in error
              ? (error as Error & { status?: number }).status
              : undefined;
          const reason =
            status === 429
              ? '場所検索の日次上限に達したため、住所検索モード（国土地理院）で表示中です。'
              : '場所検索が一時的に利用できないため、住所検索モード（国土地理院）で表示中です。';
          const fallbackSuggestions = await searchWithGsi(query, fetchFn, signal);
          const fallbackResponse: PlaceSearchResponse = {
            suggestions: fallbackSuggestions,
            provider: 'gsi',
            fallbackNotice: reason,
          };
          cache.set(cacheKey, fallbackResponse);
          return fallbackResponse;
        }
      }

      // API キー未設定時は国土地理院住所検索モードで動作する
      const suggestions = await searchWithGsi(query, fetchFn, signal);
      const response: PlaceSearchResponse = {
        suggestions,
        provider: 'gsi',
        fallbackNotice: '住所検索モード（国土地理院）で表示中です。',
      };
      cache.set(cacheKey, response);
      return response;
    },
  };
}

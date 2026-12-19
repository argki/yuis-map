import type { StyleSpecification } from 'maplibre-gl';

const OPENFREEMAP_LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const FALLBACK_FONT_STACK = ['Noto Sans Regular'];

/**
 * OpenFreeMap が一時的に取得できない場合でも地図が真っ白にならないようにする
 * 国土地理院標準地図ラスタータイルのフォールバック StyleSpecification。
 * クラスタ件数テキスト描画のため glyphs も併せて定義する。
 */
export const GSI_FALLBACK_MAP_STYLE: StyleSpecification = {
  version: 8,
  glyphs: OPENFREEMAP_GLYPHS_URL,
  sources: {
    'gsi-std': {
      type: 'raster',
      tiles: ['https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution:
        '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">地理院タイル</a>',
    },
  },
  layers: [
    {
      id: 'gsi-std-layer',
      type: 'raster',
      source: 'gsi-std',
      minzoom: 2,
      maxzoom: 18,
    },
  ],
};

/**
 * スタイル定義内の既存 symbol レイヤーから実際に配信されているフォントスタックを抽出する。
 * グリフ 404 によるクラスタ件数・ラベルの非表示を確実に防ぐ。
 */
function extractAvailableFontStack(style: StyleSpecification): string[] {
  for (const layer of style.layers) {
    if (layer.type === 'symbol' && layer.layout && 'text-font' in layer.layout) {
      const font: unknown = layer.layout['text-font'];
      if (Array.isArray(font)) {
        const stringItems: string[] = [];
        for (const item of font) {
          if (typeof item === 'string') {
            stringItems.push(item);
          }
        }
        if (stringItems.length === font.length && stringItems.length > 0) {
          return stringItems;
        }
      }
    }
  }
  return FALLBACK_FONT_STACK;
}

/**
 * OpenFreeMap ベクタータイルスタイルの全テキストレイヤーを日本語ラベル優先
 * (`['coalesce', ['get', 'name:ja'], ['get', 'name']]`) へ変換する。
 */
export function localizeStyleToJapanese(style: StyleSpecification): StyleSpecification {
  const localizedLayers = style.layers.map((layer) => {
    if (layer.type !== 'symbol' || !layer.layout || !('text-field' in layer.layout)) {
      return layer;
    }
    const currentTextField = layer.layout['text-field'];
    const serialized = JSON.stringify(currentTextField);
    if (!serialized.includes('name')) {
      return layer;
    }
    return {
      ...layer,
      layout: {
        ...layer.layout,
        'text-field': ['coalesce', ['get', 'name:ja'], ['get', 'name']],
      },
    };
  }) as StyleSpecification['layers'];

  return {
    ...style,
    layers: localizedLayers,
  };
}

export interface LoadedMapStyle {
  readonly style: StyleSpecification;
  readonly fontStack: readonly string[];
  readonly isFallback: boolean;
}

/**
 * OpenFreeMap Liberty スタイルを取得して日本語優先化した StyleSpecification と利用可能フォントを返す。
 * 通信失敗時は自動的に国土地理院フォールバックスタイルを返す。
 */
export async function loadJapaneseMapStyle(signal?: AbortSignal): Promise<LoadedMapStyle> {
  try {
    const response = await fetch(OPENFREEMAP_LIBERTY_STYLE_URL, signal ? { signal } : undefined);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const rawStyle = (await response.json()) as StyleSpecification;
    const localized = localizeStyleToJapanese(rawStyle);
    return {
      style: localized,
      fontStack: extractAvailableFontStack(localized),
      isFallback: false,
    };
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return {
      style: GSI_FALLBACK_MAP_STYLE,
      fontStack: FALLBACK_FONT_STACK,
      isFallback: true,
    };
  }
}

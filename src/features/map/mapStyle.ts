import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

const OPENFREEMAP_LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const FALLBACK_FONT_STACK = ['Noto Sans Regular'];
const RAIL_STATION_LAYER_ID = 'yuis-rail-stations';

const SURFACE_MAJOR_RAIL_IDS = new Set(['road_major_rail', 'bridge_major_rail']);
const SURFACE_MAJOR_RAIL_HATCH_IDS = new Set([
  'road_major_rail_hatching',
  'bridge_major_rail_hatching',
]);
const SURFACE_TRANSIT_RAIL_IDS = new Set(['road_transit_rail', 'bridge_transit_rail']);
const SURFACE_TRANSIT_RAIL_HATCH_IDS = new Set([
  'road_transit_rail_hatching',
  'bridge_transit_rail_hatching',
]);
const TUNNEL_RAIL_IDS = new Set(['tunnel_major_rail', 'tunnel_transit_rail']);
const TUNNEL_RAIL_HATCH_IDS = new Set([
  'tunnel_major_rail_hatching',
  'tunnel_transit_rail_hatching',
]);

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
function extractAvailableFontStack(style: StyleSpecification, preferBold = false): string[] {
  const available = new Set<string>();
  let fallbackFromStyle: string[] | null = null;

  for (const layer of style.layers) {
    if (layer.type === 'symbol' && layer.layout && 'text-font' in layer.layout) {
      const font: unknown = layer.layout['text-font'];
      if (Array.isArray(font)) {
        const stringItems = font.filter((item): item is string => typeof item === 'string');
        for (const name of stringItems) {
          available.add(name);
        }
        if (!fallbackFromStyle && stringItems.length === font.length && stringItems.length > 0) {
          fallbackFromStyle = stringItems;
        }
      }
    }
  }

  if (preferBold && available.has('Noto Sans Bold')) {
    return ['Noto Sans Bold'];
  }
  if (available.has('Noto Sans Regular')) {
    return ['Noto Sans Regular'];
  }
  return fallbackFromStyle ?? FALLBACK_FONT_STACK;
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

/**
 * 日本の地図として線路と最寄り駅を一目で判別できるように OpenFreeMap Liberty スタイルを強調する。
 * - 地上・高架の鉄道路線: 濃いスレート線＋白破線（旗竿風）へ変更し低ズーム(z9〜)から視認可能にする
 * - 地下・トンネル路線: 半透明の破線で地下鉄等のルートも把握可能にする
 * - 鉄道駅ラベル: バス停と混在していた `poi_transit` から分離し、太字＋白フチ＋高優先度で前面表示する
 */
export function enhanceRailwayAndStationLayers(style: StyleSpecification): StyleSpecification {
  const hasOpenMapTiles = 'openmaptiles' in style.sources;
  const stationFontStack = extractAvailableFontStack(style, true);

  const enhancedLayers: LayerSpecification[] = [];
  let hasTransitSource = false;

  for (const layer of style.layers) {
    // 1. 地上・高架の主要鉄道線（JR・私鉄幹線など）
    if (layer.type === 'line' && SURFACE_MAJOR_RAIL_IDS.has(layer.id)) {
      enhancedLayers.push({
        ...layer,
        minzoom: 9,
        paint: {
          ...layer.paint,
          'line-color': '#334155',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 12, 2.4, 15, 3.6, 18, 4.8],
        },
      });
      continue;
    }

    // 2. 地上・高架の主要鉄道線 白破線ハッチング（日本の地図らしい白黒交互の線路表現）
    if (layer.type === 'line' && SURFACE_MAJOR_RAIL_HATCH_IDS.has(layer.id)) {
      enhancedLayers.push({
        ...layer,
        minzoom: 10,
        paint: {
          ...layer.paint,
          'line-color': '#ffffff',
          'line-dasharray': [3.5, 3.5],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.9, 12, 1.6, 15, 2.2, 18, 3.0],
        },
      });
      continue;
    }

    // 3. 地上・高架の都市鉄道・私鉄・モノレール・路面電車
    if (layer.type === 'line' && SURFACE_TRANSIT_RAIL_IDS.has(layer.id)) {
      enhancedLayers.push({
        ...layer,
        minzoom: 10,
        paint: {
          ...layer.paint,
          'line-color': '#3b556e',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.1, 12, 2.2, 15, 3.2, 18, 4.4],
        },
      });
      continue;
    }

    if (layer.type === 'line' && SURFACE_TRANSIT_RAIL_HATCH_IDS.has(layer.id)) {
      enhancedLayers.push({
        ...layer,
        minzoom: 11,
        paint: {
          ...layer.paint,
          'line-color': '#ffffff',
          'line-dasharray': [3, 3],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 13, 1.4, 15, 2.0, 18, 2.6],
        },
      });
      continue;
    }

    // 4. トンネル・地下鉄路線（半透明の破線で地上線と区別しつつ視認性を確保）
    if (layer.type === 'line' && TUNNEL_RAIL_IDS.has(layer.id)) {
      enhancedLayers.push({
        ...layer,
        minzoom: 11,
        paint: {
          ...layer.paint,
          'line-color': '#64748b',
          'line-opacity': 0.65,
          'line-dasharray': [4, 2.5],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 14, 2.2, 17, 3.0],
        },
      });
      continue;
    }

    // トンネル線の二重ハッチングは視認性を損ねるためスキップする
    if (layer.type === 'line' && TUNNEL_RAIL_HATCH_IDS.has(layer.id)) {
      continue;
    }

    // 5. 既存の poi_transit から鉄道駅('rail')を分離し、バス停と衝突しない専用レイヤーへ移譲する
    if (layer.type === 'symbol' && layer.id === 'poi_transit') {
      hasTransitSource = true;
      enhancedLayers.push({
        ...layer,
        filter: ['match', ['get', 'class'], ['airport', 'bus'], true, false],
      });
      continue;
    }

    enhancedLayers.push(layer);
  }

  // 6. 鉄道駅専用レイヤーをベースマップの都市ラベル直前（一般POI・バス停より前面）へ挿入する
  if (hasOpenMapTiles && hasTransitSource) {
    const stationLayer: LayerSpecification = {
      id: RAIL_STATION_LAYER_ID,
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'poi',
      minzoom: 11,
      filter: ['==', ['get', 'class'], 'rail'],
      layout: {
        'icon-image': 'rail',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.85, 14, 1.05],
        'text-field': ['coalesce', ['get', 'name:ja'], ['get', 'name']],
        'text-font': stationFontStack,
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11.5, 13, 13, 15, 14.5],
        'text-anchor': 'left',
        'text-offset': [0.85, 0],
        'text-max-width': 10,
        'symbol-sort-key': 1,
      },
      paint: {
        'text-color': '#0f3d7a',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2.2,
        'text-halo-blur': 0.4,
      },
    };

    const insertBeforeIndex = enhancedLayers.findIndex((layer) => layer.id === 'label_other');
    if (insertBeforeIndex >= 0) {
      enhancedLayers.splice(insertBeforeIndex, 0, stationLayer);
    } else {
      enhancedLayers.push(stationLayer);
    }
  }

  return {
    ...style,
    layers: enhancedLayers,
  };
}

export interface LoadedMapStyle {
  readonly style: StyleSpecification;
  readonly fontStack: readonly string[];
  readonly isFallback: boolean;
}

/**
 * OpenFreeMap Liberty スタイルを取得して日本語優先化＋鉄道・駅視認性強化を適用した
 * StyleSpecification と利用可能フォントを返す。通信失敗時は国土地理院フォールバックを返す。
 */
export async function loadJapaneseMapStyle(signal?: AbortSignal): Promise<LoadedMapStyle> {
  try {
    const response = await fetch(OPENFREEMAP_LIBERTY_STYLE_URL, signal ? { signal } : undefined);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const rawStyle = (await response.json()) as StyleSpecification;
    const localized = localizeStyleToJapanese(rawStyle);
    const enhanced = enhanceRailwayAndStationLayers(localized);
    return {
      style: enhanced,
      fontStack: extractAvailableFontStack(enhanced),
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

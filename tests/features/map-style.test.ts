import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import {
  enhanceRailwayAndStationLayers,
  localizeStyleToJapanese,
} from '../../src/features/map/mapStyle.js';

function createMockLibertyStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    },
    layers: [
      {
        id: 'road_major_rail',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#bbb', 'line-width': 0.4 },
      },
      {
        id: 'road_major_rail_hatching',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#bbb', 'line-dasharray': [0.2, 8] },
      },
      {
        id: 'tunnel_major_rail',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#bbb' },
      },
      {
        id: 'tunnel_major_rail_hatching',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#bbb' },
      },
      {
        id: 'poi_transit',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        filter: ['match', ['get', 'class'], ['airport', 'bus', 'rail'], true, false],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
        },
      },
      {
        id: 'label_other',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
        },
      },
    ],
  };
}

describe('mapStyle railway & station enhancement', () => {
  it('鉄道路線を視認性の高い濃色・白破線へ強化し、鉄道駅専用レイヤーを前面へ分離する', () => {
    const base = localizeStyleToJapanese(createMockLibertyStyle());
    const enhanced = enhanceRailwayAndStationLayers(base);

    const railLayer = enhanced.layers.find((l) => l.id === 'road_major_rail');
    expect(railLayer?.minzoom).toBe(9);
    expect(railLayer?.type === 'line' && railLayer.paint?.['line-color']).toBe('#334155');

    const hatchLayer = enhanced.layers.find((l) => l.id === 'road_major_rail_hatching');
    expect(hatchLayer?.type === 'line' && hatchLayer.paint?.['line-color']).toBe('#ffffff');

    // トンネル線の二重ハッチングは除去されていること
    expect(enhanced.layers.find((l) => l.id === 'tunnel_major_rail_hatching')).toBeUndefined();

    // poi_transit から rail が分離され、専用レイヤー yuis-rail-stations が label_other 直前に挿入されること
    const poiTransit = enhanced.layers.find((l) => l.id === 'poi_transit');
    expect(
      JSON.stringify(poiTransit && 'filter' in poiTransit ? poiTransit.filter : ''),
    ).not.toContain('"rail"');

    const stationIdx = enhanced.layers.findIndex((l) => l.id === 'yuis-rail-stations');
    const labelOtherIdx = enhanced.layers.findIndex((l) => l.id === 'label_other');
    expect(stationIdx).toBeGreaterThan(-1);
    expect(stationIdx).toBeLessThan(labelOtherIdx);
  });
});

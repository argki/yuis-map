import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';
import { type GeoJSONSource, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView, {
  AttributionControl,
  Layer,
  type MapLayerMouseEvent,
  type MapRef,
  Source,
  type ViewStateChangeEvent,
} from 'react-map-gl/maplibre';
import type { CompiledSpot } from '../../shared/types/spot-index.js';
import { getSeasonalVisualSpec, type SeasonalEvent } from '../../theme/seasonalTheme.js';
import type { SpatialOrigin } from '../filter/filterSpots.js';
import { createHeadingConeImage } from './compassHeading.js';
import {
  buildCurrentLocationGeoJson,
  computeTransitionDurationMs,
  EMPTY_LOCATION_GEOJSON,
  easeOutQuad,
  interpolateLocation,
  type LatLngPoint,
  shouldSnapImmediately,
} from './locationAnimation.js';
import { type LoadedMapStyle, loadJapaneseMapStyle } from './mapStyle.js';
import { computeSafeCameraPadding, isPointOutsideSafeViewport } from './viewportUtils.js';

// MapLibre GL JS v6 は別ファイルの ES Module Worker を動的ロードするため、
// Vite の ?url インポートで解決した配信 URL を明示設定して 404 を防ぐ。
setWorkerUrl(maplibreWorkerUrl);

export interface MapCameraTarget {
  readonly lat: number;
  readonly lng: number;
  readonly zoom?: number | undefined;
  readonly paddingBottom?: number | undefined;
  readonly timestamp: number;
}

/**
 * 地図上に表示するユーザーの現在地座標。
 * 現在地周辺フィルタ（filter.origin）とは独立して保持し、フィルタ解除後もアイコンを残す。
 */
export interface CurrentLocation {
  readonly lat: number;
  readonly lng: number;
  readonly accuracyMeters?: number | undefined;
}

/**
 * 親コンポーネントから地図の方位（bearing）を再レンダリングなしで制御するためのハンドル。
 */
export interface SpotMapControl {
  readonly resetNorth: (durationMs?: number) => void;
  readonly setHeadingBearing: (bearing: number) => void;
  readonly setUserHeading: (heading: number | null) => void;
  readonly getBearing: () => number;
}

interface SpotMapViewProps {
  readonly spots: readonly CompiledSpot[];
  readonly selectedSpotId: string | null;
  readonly origin: SpatialOrigin | null;
  readonly currentLocation: CurrentLocation | null;
  readonly radiusMeters: number | null;
  readonly cameraTarget: MapCameraTarget | null;
  readonly showGeoapifyAttribution: boolean;
  readonly seasonalEvent?: SeasonalEvent;
  readonly controlRef?: RefObject<SpotMapControl | null>;
  readonly autoPanCurrentLocation?: boolean;
  readonly bottomInsetPx?: number;
  readonly onBearingChange?: (bearing: number) => void;
  readonly onUserRotateStart?: () => void;
  readonly onUserMoveStart?: () => void;
  readonly onSelectSpot: (spotId: string) => void;
  readonly onSelectClusterLeaves: (spotIds: readonly string[]) => void;
  readonly onClearSelection: () => void;
}

const SPOTS_SOURCE_ID = 'yuis-spots-source';
const CLUSTER_CIRCLE_LAYER_ID = 'clusters-circle';
const CLUSTER_COUNT_LAYER_ID = 'clusters-count';
const UNCLUSTERED_POINT_LAYER_ID = 'unclustered-spot-point';
const SELECTED_SPOT_HALO_LAYER_ID = 'selected-spot-halo';
const SPOT_LABEL_LAYER_ID = 'unclustered-spot-label';
const ORIGIN_HEADING_CONE_IMAGE_ID = 'origin-heading-cone-img';
const ORIGIN_HEADING_CONE_LAYER_ID = 'origin-heading-cone';
const CURRENT_LOCATION_SOURCE_ID = 'current-location-source';

/**
 * 中心座標と半径（メートル）から地図表示用の概算円ポリゴン GeoJSON を生成する。
 */
function buildCirclePolygon(lat: number, lng: number, radiusMeters: number): Feature<Polygon> {
  const steps = 64;
  const coordinates: [number, number][] = [];
  const earthRadius = 6_371_000;
  const latRad = (lat * Math.PI) / 180;

  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * 2 * Math.PI;
    const dLat = (radiusMeters * Math.cos(angle)) / earthRadius;
    const dLng = (radiusMeters * Math.sin(angle)) / (earthRadius * Math.cos(latRad));
    coordinates.push([lng + (dLng * 180) / Math.PI, lat + (dLat * 180) / Math.PI]);
  }

  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [coordinates],
    },
  };
}

/**
 * MapLibre GL JS + OpenFreeMap による全縮尺クラスタリング対応・超軽量 WebGL 地図ビュー。
 * DOM マーカーを大量生成せずすべて WebGL レイヤーで描画するため、スマホでも 60fps で快適に動作する。
 */
export function SpotMapView({
  spots,
  selectedSpotId,
  origin,
  currentLocation,
  radiusMeters,
  cameraTarget,
  showGeoapifyAttribution,
  seasonalEvent = 'none',
  controlRef,
  autoPanCurrentLocation = false,
  bottomInsetPx = 0,
  onBearingChange,
  onUserRotateStart,
  onUserMoveStart,
  onSelectSpot,
  onSelectClusterLeaves,
  onClearSelection,
}: SpotMapViewProps) {
  const mapRef = useRef<MapRef | null>(null);
  const mapPalette = getSeasonalVisualSpec(seasonalEvent)?.mapPalette ?? null;
  const [loadedStyle, setLoadedStyle] = useState<LoadedMapStyle | null>(null);
  // URL 直リンク等で地図初期化前に cameraTarget がセットされた場合でも、ロード完了直後に確実へ追従するためのフラグ
  const [isMapLoaded, setIsMapLoaded] = useState(false);
  // マップロード前に届いた方位値も保持し、ロード直後に方向ビームへ即座に反映できるようにする
  const latestUserHeadingRef = useRef<number | null>(null);
  // 現在地アイコンの補間アニメーション用状態（毎フレームの React 再描画を回避するため Ref で管理）
  const displayedLocationRef = useRef<LatLngPoint | null>(null);
  const lastLocationUpdateTimeRef = useRef<number | null>(null);
  const locationAnimFrameRef = useRef<number | null>(null);

  // 現在地の方向ビームレイヤーへ方位角（または非表示）を React 再描画なしで直接適用する
  const applyHeadingConeToMap = useCallback((heading: number | null) => {
    const map = mapRef.current?.getMap();
    if (!map?.getLayer(ORIGIN_HEADING_CONE_LAYER_ID)) {
      return;
    }
    if (heading === null) {
      map.setLayoutProperty(ORIGIN_HEADING_CONE_LAYER_ID, 'visibility', 'none');
      return;
    }
    map.setLayoutProperty(ORIGIN_HEADING_CONE_LAYER_ID, 'visibility', 'visible');
    map.setLayoutProperty(ORIGIN_HEADING_CONE_LAYER_ID, 'icon-rotate', heading);
  }, []);

  // 親コンポーネントへ北上リセット・コンパス方位適用・現在地方向ビーム更新メソッドを公開する（毎フレームの React 再描画を回避）
  useEffect(() => {
    if (!controlRef) {
      return;
    }
    controlRef.current = {
      resetNorth: (durationMs = 400) => {
        mapRef.current?.getMap().resetNorth({ duration: durationMs });
      },
      setHeadingBearing: (bearing: number) => {
        mapRef.current?.getMap().setBearing(bearing);
      },
      setUserHeading: (heading: number | null) => {
        latestUserHeadingRef.current = heading;
        applyHeadingConeToMap(heading);
      },
      getBearing: () => mapRef.current?.getMap().getBearing() ?? 0,
    };
    return () => {
      controlRef.current = null;
    };
  }, [controlRef, applyHeadingConeToMap]);

  const handleMapLoad = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (map && !map.hasImage(ORIGIN_HEADING_CONE_IMAGE_ID)) {
      const coneImage = createHeadingConeImage(128);
      map.addImage(ORIGIN_HEADING_CONE_IMAGE_ID, coneImage, { pixelRatio: 2 });
    }
    setIsMapLoaded(true);
    applyHeadingConeToMap(latestUserHeadingRef.current);
  }, [applyHeadingConeToMap]);

  // 初回マウント時に OpenFreeMap スタイルを非同期取得し日本語ラベル優先化を適用する（確定後に1回だけ Map を初期化）
  useEffect(() => {
    const controller = new AbortController();
    loadJapaneseMapStyle(controller.signal)
      .then((result) => {
        setLoadedStyle(result);
      })
      .catch(() => {
        // AbortError 時は何もしない
      });
    return () => {
      controller.abort();
    };
  }, []);

  // 外部からのカメラ移動指示（現在地・キーワード検索・一覧選択・順送り・URL直リンク）に滑らかに追従する
  useEffect(() => {
    if (!cameraTarget || !isMapLoaded || !mapRef.current) {
      return;
    }
    const map = mapRef.current.getMap();
    const mapHeight = map.getContainer().clientHeight;
    const currentZoom = mapRef.current.getZoom();
    const safePadding = computeSafeCameraPadding(
      mapHeight,
      120,
      cameraTarget.paddingBottom ?? 0,
      16,
    );
    mapRef.current.easeTo({
      center: [cameraTarget.lng, cameraTarget.lat],
      zoom: cameraTarget.zoom ?? Math.max(currentZoom, 14.5),
      padding: safePadding,
      duration: 650,
    });
  }, [cameraTarget, isMapLoaded]);

  // 現在地オートパン有効時に、現在地マークが安全可視領域外へはみ出した場合のみ画面内へ収める
  useEffect(() => {
    if (!autoPanCurrentLocation || !currentLocation || !isMapLoaded || !mapRef.current) {
      return;
    }
    const map = mapRef.current.getMap();
    const container = map.getContainer();
    const width = container.clientWidth;
    const height = container.clientHeight;
    const desiredBottom = bottomInsetPx > 0 ? bottomInsetPx + 16 : 48;
    const safePadding = computeSafeCameraPadding(height, 110, desiredBottom, 16);
    const projected = map.project([currentLocation.lng, currentLocation.lat]);

    if (isPointOutsideSafeViewport(projected, width, height, safePadding, 20)) {
      map.easeTo({
        center: [currentLocation.lng, currentLocation.lat],
        padding: safePadding,
        duration: 500,
      });
    }
  }, [autoPanCurrentLocation, currentLocation, isMapLoaded, bottomInsetPx]);

  // フィルタ済みスポット一覧を WebGL クラスタリング用 GeoJSON へメモ化変換する
  const spotsGeoJson = useMemo<FeatureCollection<Point>>(() => {
    return {
      type: 'FeatureCollection',
      features: spots.map((spot) => ({
        type: 'Feature',
        properties: {
          id: spot.id,
          name: spot.name,
          status: spot.status,
          category: spot.category,
          isClosed: spot.status === '閉業' || spot.status === '解体・現存せず' ? 1 : 0,
          isSelected: spot.id === selectedSpotId ? 1 : 0,
        },
        geometry: {
          type: 'Point',
          coordinates: [spot.lng, spot.lat],
        },
      })),
    };
  }, [spots, selectedSpotId]);

  // キーワード・駅名検索の中心点 GeoJSON（現在地アイコンとは独立して描画する）
  const placeOriginGeoJson = useMemo<FeatureCollection<Point>>(() => {
    if (origin?.type !== 'place') {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            label: origin.label,
          },
          geometry: {
            type: 'Point',
            coordinates: [origin.lng, origin.lat],
          },
        },
      ],
    };
  }, [origin]);

  // 現在地座標の更新を GeoJSONSource へ直接流し込み、React 再描画なしで 60fps の滑らかな補間追従を行う
  useEffect(() => {
    if (!isMapLoaded) {
      return;
    }
    const map = mapRef.current?.getMap();
    const source = map?.getSource(CURRENT_LOCATION_SOURCE_ID) as GeoJSONSource | undefined;
    if (!source) {
      return;
    }

    if (locationAnimFrameRef.current !== null) {
      cancelAnimationFrame(locationAnimFrameRef.current);
      locationAnimFrameRef.current = null;
    }

    if (!currentLocation) {
      displayedLocationRef.current = null;
      lastLocationUpdateTimeRef.current = null;
      source.setData(EMPTY_LOCATION_GEOJSON);
      return;
    }

    const target: LatLngPoint = { lat: currentLocation.lat, lng: currentLocation.lng };
    const now = performance.now();
    const elapsedSincePrev =
      lastLocationUpdateTimeRef.current === null ? null : now - lastLocationUpdateTimeRef.current;
    lastLocationUpdateTimeRef.current = now;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

    const start = displayedLocationRef.current;
    if (!start || prefersReducedMotion || shouldSnapImmediately(start, target)) {
      displayedLocationRef.current = target;
      source.setData(buildCurrentLocationGeoJson(target));
      return;
    }

    const durationMs = computeTransitionDurationMs(elapsedSincePrev);
    const animStartTime = now;

    const step = (frameTime: number) => {
      const progress = Math.min(1, Math.max(0, (frameTime - animStartTime) / durationMs));
      const eased = easeOutQuad(progress);
      const interpolated = interpolateLocation(start, target, eased);
      displayedLocationRef.current = interpolated;
      source.setData(buildCurrentLocationGeoJson(interpolated));

      if (progress < 1) {
        locationAnimFrameRef.current = requestAnimationFrame(step);
      } else {
        locationAnimFrameRef.current = null;
      }
    };

    locationAnimFrameRef.current = requestAnimationFrame(step);

    return () => {
      if (locationAnimFrameRef.current !== null) {
        cancelAnimationFrame(locationAnimFrameRef.current);
        locationAnimFrameRef.current = null;
      }
    };
  }, [currentLocation, isMapLoaded]);

  // 検索半径サークル（または現在地精度円）のポリゴン GeoJSON
  const radiusPolygonGeoJson = useMemo<FeatureCollection<Polygon>>(() => {
    if (!origin) {
      return { type: 'FeatureCollection', features: [] };
    }
    const targetRadius = radiusMeters ?? origin.accuracyMeters ?? null;
    if (targetRadius === null || targetRadius <= 0) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [buildCirclePolygon(origin.lat, origin.lng, targetRadius)],
    };
  }, [origin, radiusMeters]);

  const handleMapClick = useCallback(
    (event: MapLayerMouseEvent) => {
      const map = mapRef.current?.getMap();
      if (!map) {
        return;
      }

      // 指先タップでも外さないようクリック点周囲 10px のヒット領域でレイヤー検索する
      const bbox: [[number, number], [number, number]] = [
        [event.point.x - 10, event.point.y - 10],
        [event.point.x + 10, event.point.y + 10],
      ];
      const hitFeatures = map.queryRenderedFeatures(bbox, {
        layers: [UNCLUSTERED_POINT_LAYER_ID, CLUSTER_CIRCLE_LAYER_ID],
      });

      const topFeature = hitFeatures[0];
      if (!topFeature) {
        onClearSelection();
        return;
      }

      // 個別スポットピンをタップした場合
      if (topFeature.layer.id === UNCLUSTERED_POINT_LAYER_ID) {
        const spotId = topFeature.properties?.id;
        if (typeof spotId === 'string') {
          onSelectSpot(spotId);
        }
        return;
      }

      // クラスタ円をタップした場合：拡大または同一座標重複時は内包スポット一覧を開く
      if (topFeature.layer.id === CLUSTER_CIRCLE_LAYER_ID) {
        const clusterId = topFeature.properties?.cluster_id;
        const pointCount = Number(topFeature.properties?.point_count ?? 0);
        const source = map.getSource(SPOTS_SOURCE_ID) as GeoJSONSource | undefined;
        if (!source || typeof clusterId !== 'number') {
          return;
        }

        const currentZoom = map.getZoom();
        void source
          .getClusterExpansionZoom(clusterId)
          .then(async (expansionZoom) => {
            // 既に高ズームかつ展開しても同一点に重なる場合はボトムシートへ内包スポット一覧を提示する
            if (currentZoom >= 14.5 || expansionZoom > 16.5) {
              const leaves = await source.getClusterLeaves(clusterId, Math.min(pointCount, 30), 0);
              const leafIds = leaves
                .map((leaf) => leaf.properties?.id)
                .filter((id): id is string => typeof id === 'string');
              if (leafIds.length > 0) {
                onSelectClusterLeaves(leafIds);
                return;
              }
            }
            if (topFeature.geometry.type === 'Point') {
              const [lng, lat] = topFeature.geometry.coordinates;
              if (typeof lng === 'number' && typeof lat === 'number') {
                map.easeTo({
                  center: [lng, lat],
                  zoom: Math.min(Math.max(expansionZoom, currentZoom + 1.5), 16),
                  duration: 500,
                });
              }
            }
          })
          .catch(() => {
            // ソース更新直後などで一時的にクラスタIDが失効した場合は無視する
          });
      }
    },
    [onClearSelection, onSelectClusterLeaves, onSelectSpot],
  );

  const handleRotateStart = useCallback(
    (event: ViewStateChangeEvent) => {
      // originalEvent が存在する場合のみユーザーの手動2本指回転とみなしてコンパス追従を解除する
      if (event.originalEvent) {
        onUserRotateStart?.();
      }
    },
    [onUserRotateStart],
  );

  const handleMoveStart = useCallback(
    (event: ViewStateChangeEvent) => {
      // プログラムからの easeTo では originalEvent が付かないため、ユーザー手動操作時のみ追従を解除する
      if (event.originalEvent) {
        onUserMoveStart?.();
      }
    },
    [onUserMoveStart],
  );

  const handleRotate = useCallback(
    (event: ViewStateChangeEvent) => {
      onBearingChange?.(event.viewState.bearing);
    },
    [onBearingChange],
  );

  const customAttribution = showGeoapifyAttribution
    ? 'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> | 駅データ: <a href="https://express.heartrails.com/" target="_blank" rel="noopener noreferrer">HeartRails Express</a> | データ出典: <a href="https://loca.ash.jp/" target="_blank" rel="noopener noreferrer">全国ロケ地ガイド</a>'
    : '駅データ: <a href="https://express.heartrails.com/" target="_blank" rel="noopener noreferrer">HeartRails Express</a> | データ出典: <a href="https://loca.ash.jp/" target="_blank" rel="noopener noreferrer">全国ロケ地ガイド</a>';

  if (!loadedStyle) {
    return null;
  }

  return (
    <MapView
      ref={mapRef}
      initialViewState={{
        // 初期表示は関東圏を中心に全国〜首都圏の分布が一望できる縮尺にする
        longitude: 139.6917,
        latitude: 35.6895,
        zoom: 9.2,
      }}
      mapStyle={loadedStyle.style}
      style={{ width: '100%', height: '100%' }}
      dragRotate={false}
      touchPitch={false}
      maxPitch={0}
      attributionControl={false}
      interactiveLayerIds={[CLUSTER_CIRCLE_LAYER_ID, UNCLUSTERED_POINT_LAYER_ID]}
      onLoad={handleMapLoad}
      onMoveStart={handleMoveStart}
      onRotateStart={handleRotateStart}
      onRotate={handleRotate}
      onRotateEnd={handleRotate}
      onClick={handleMapClick}
    >
      {/* 地図の必須帰属表記（OSM / OpenFreeMap / Geoapify / 全国ロケ地ガイド） */}
      <AttributionControl compact position="bottom-left" customAttribution={customAttribution} />

      {/* 検索半径または現在地精度の半透明サークル */}
      <Source id="origin-radius-source" type="geojson" data={radiusPolygonGeoJson}>
        <Layer
          id="origin-radius-fill"
          type="fill"
          paint={{
            'fill-color': mapPalette?.originFill ?? '#1a73e8',
            'fill-opacity': 0.1,
          }}
        />
        <Layer
          id="origin-radius-outline"
          type="line"
          paint={{
            'line-color': mapPalette?.originFill ?? '#1a73e8',
            'line-width': 1.5,
            'line-opacity': 0.55,
          }}
        />
      </Source>

      {/* 現在地マーカーはスポット・クラスタ円より背面（下）へ描画し、スポット数の丸を優先表示する。
          座標は React state の直接差し替えではなく GeoJSONSource.setData() の補間アニメーションで更新する */}
      <Source id={CURRENT_LOCATION_SOURCE_ID} type="geojson" data={EMPTY_LOCATION_GEOJSON}>
        <Layer
          id="current-location-halo"
          type="circle"
          paint={{
            'circle-radius': 15,
            'circle-color': '#1a73e8',
            'circle-opacity': 0.22,
          }}
        />
        {/* 現在地から端末の向いている方向へ広がる扇形ビーム（北上固定・ヘディングアップ両対応） */}
        <Layer
          id={ORIGIN_HEADING_CONE_LAYER_ID}
          type="symbol"
          layout={{
            visibility: 'none',
            'icon-image': ORIGIN_HEADING_CONE_IMAGE_ID,
            'icon-size': 1.65,
            'icon-anchor': 'center',
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }}
        />
        <Layer
          id="current-location-dot"
          type="circle"
          paint={{
            'circle-radius': 7,
            'circle-color': '#1a73e8',
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#ffffff',
          }}
        />
      </Source>

      {/* 全縮尺 WebGL クラスタリング付きスポットデータソース */}
      <Source
        id={SPOTS_SOURCE_ID}
        type="geojson"
        data={spotsGeoJson}
        cluster
        clusterMaxZoom={14}
        clusterRadius={48}
      >
        {/* 広域〜中域のクラスタ円（件数に応じてサイズ・色を3段階変化。背面の現在地マークをうっすら透かすため若干透明にする） */}
        <Layer
          id={CLUSTER_CIRCLE_LAYER_ID}
          type="circle"
          filter={['has', 'point_count']}
          paint={{
            'circle-color': [
              'step',
              ['get', 'point_count'],
              mapPalette?.clusterSmall ?? '#1a73e8',
              10,
              mapPalette?.clusterMedium ?? '#e37400',
              50,
              mapPalette?.clusterLarge ?? '#d93025',
            ],
            'circle-radius': ['step', ['get', 'point_count'], 18, 10, 23, 50, 28],
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#ffffff',
            'circle-opacity': 0.82,
          }}
        />

        {/* クラスタ中央の件数バッジテキスト */}
        <Layer
          id={CLUSTER_COUNT_LAYER_ID}
          type="symbol"
          filter={['has', 'point_count']}
          layout={{
            'text-field': ['get', 'point_count_abbreviated'],
            'text-size': 13,
            'text-font': [...loadedStyle.fontStack],
            'text-allow-overlap': true,
          }}
          paint={{
            'text-color': '#ffffff',
          }}
        />

        {/* 選択中スポットのハイライト外枠リング */}
        <Layer
          id={SELECTED_SPOT_HALO_LAYER_ID}
          type="circle"
          filter={['all', ['!', ['has', 'point_count']], ['==', ['get', 'isSelected'], 1]]}
          paint={{
            'circle-radius': 16,
            'circle-color': mapPalette?.pinSelected ?? '#1a73e8',
            'circle-opacity': 0.25,
            'circle-stroke-width': 2,
            'circle-stroke-color': mapPalette?.pinSelected ?? '#1a73e8',
          }}
        />

        {/* 展開済み個別スポットピン（営業状態で色分け） */}
        <Layer
          id={UNCLUSTERED_POINT_LAYER_ID}
          type="circle"
          filter={['!', ['has', 'point_count']]}
          paint={{
            'circle-color': [
              'case',
              ['==', ['get', 'isSelected'], 1],
              mapPalette?.pinSelected ?? '#1a73e8',
              ['==', ['get', 'isClosed'], 1],
              mapPalette?.pinClosed ?? '#70757a',
              ['==', ['get', 'status'], '休業中'],
              mapPalette?.pinPaused ?? '#e37400',
              mapPalette?.pinDefault ?? '#ea4335',
            ],
            'circle-radius': ['case', ['==', ['get', 'isSelected'], 1], 10, 7.5],
            'circle-stroke-width': 2.2,
            'circle-stroke-color': '#ffffff',
          }}
        />

        {/* 高ズーム（街区レベル）時のみ表示するスポット名称ラベル */}
        <Layer
          id={SPOT_LABEL_LAYER_ID}
          type="symbol"
          minzoom={14}
          filter={['!', ['has', 'point_count']]}
          layout={{
            'text-field': ['get', 'name'],
            'text-size': 12,
            'text-font': [...loadedStyle.fontStack],
            'text-offset': [0, 1.35],
            'text-anchor': 'top',
            'text-max-width': 10,
            'text-allow-overlap': false,
          }}
          paint={{
            'text-color': '#202124',
            'text-halo-color': '#ffffff',
            'text-halo-width': 1.5,
          }}
        />
      </Source>

      {/* 指定キーワード・駅名検索の中心点マーカー（緑色） */}
      <Source id="place-origin-source" type="geojson" data={placeOriginGeoJson}>
        <Layer
          id="place-origin-halo"
          type="circle"
          paint={{
            'circle-radius': 15,
            'circle-color': mapPalette?.placeOrigin ?? '#188038',
            'circle-opacity': 0.22,
          }}
        />
        <Layer
          id="place-origin-dot"
          type="circle"
          paint={{
            'circle-radius': 7,
            'circle-color': mapPalette?.placeOrigin ?? '#188038',
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#ffffff',
          }}
        />
      </Source>
    </MapView>
  );
}

import MyLocationIcon from '@mui/icons-material/MyLocation';
import NavigationIcon from '@mui/icons-material/Navigation';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { Alert, Box, CircularProgress, Fab, Snackbar, Stack, Tooltip } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  countActiveFilterGroups,
  createInitialFilterState,
  DEFAULT_CAR_ACCESS_DISTANCE_METERS,
  DEFAULT_TRANSIT_ACCESS_DISTANCE_METERS,
  type FilteredSpotItem,
  type FilterState,
  filterAndRankSpots,
} from './features/filter/filterSpots.js';
import {
  type CompassMode,
  type DeviceOrientationLike,
  extractCompassHeading,
  getCompassButtonLabel,
  getCurrentScreenOrientationAngle,
  getNextCompassAction,
  isRotatedFromNorth,
  requestDeviceOrientationPermission,
  smoothHeadingDegrees,
} from './features/map/compassHeading.js';
import {
  type CurrentLocation,
  type MapCameraTarget,
  type SpotMapControl,
  SpotMapView,
} from './features/map/SpotMapView.js';
import {
  createPlaceSearchProvider,
  type PlaceProviderKind,
  type PlaceSuggestion,
} from './features/search/placeSearchProvider.js';
import { SearchOverlay } from './features/search/SearchOverlay.js';
import {
  SeasonalAmbientOverlay,
  SeasonalMiniIcon,
} from './features/seasonal/SeasonalDecorations.js';
import {
  buildNearestSpotTour,
  resolveSpotTourNavigation,
} from './features/spot-detail/nearestSpot.js';
import { type SheetMode, SpotBottomSheet } from './features/spot-detail/SpotBottomSheet.js';
import {
  buildUrlWithSpotParam,
  readSpotIdFromSearch,
  shareSpot,
} from './features/spot-detail/spotShare.js';
import type { SpotCategory } from './shared/schema/spot-schema.js';
import type { CompiledSpot, CompiledSpotIndex } from './shared/types/spot-index.js';
import { calculateDistanceMeters } from './shared/utils/search-normalize.js';
import { buildSpotIndexUrl } from './shared/utils/spot-index-url.js';
import {
  getSeasonalGreetingMessage,
  getSeasonalVisualSpec,
  type SeasonalEvent,
} from './theme/seasonalTheme.js';

interface AppProps {
  readonly seasonalEvent?: SeasonalEvent;
}

const SEASONAL_GREETING_STORAGE_KEY = 'yuis-map:seasonal-greeting-shown';

/**
 * Yui's Map（新垣結衣 聖地巡礼マップ）ルートコンポーネント。
 * 事前コンパイル済み JSON（public/generated/spots-index.json）を非同期読み込みし、
 * フルスクリーン地図・検索オーバーレイ・ボトムシートを統合制御する。
 */
export function App({ seasonalEvent = 'none' }: AppProps) {
  const seasonalSpec = getSeasonalVisualSpec(seasonalEvent);
  const [spotIndex, setSpotIndex] = useState<CompiledSpotIndex | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterState>(() => createInitialFilterState());
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  // 近接スポット順送りの起点スポット ID（順送り中は維持し、循環を防ぐ）
  const [tourOriginSpotId, setTourOriginSpotId] = useState<string | null>(null);
  const [clusterSpotIds, setClusterSpotIds] = useState<readonly string[]>([]);
  const [sheetMode, setSheetMode] = useState<SheetMode>('closed');
  const [cameraTarget, setCameraTarget] = useState<MapCameraTarget | null>(null);
  // フィルタの基準点（filter.origin）とは独立して現在地を保持し、現在地周辺解除後もアイコンを残す
  const [currentLocation, setCurrentLocation] = useState<CurrentLocation | null>(null);
  // 現在地ボタンでオンにした後、ユーザーが手動でマップ移動するまで画面外オートパンを有効にする
  const [isLocationAutoPanEnabled, setIsLocationAutoPanEnabled] = useState(false);
  // ボトムシートの実測高さ（px）。順送り時・選択時の可視領域中心センタリングと現在地オートパンに利用する
  const [sheetHeightPx, setSheetHeightPx] = useState(0);
  const sheetHeightRef = useRef(0);
  const pendingRecenterSpotIdRef = useRef<string | null>(null);
  const lastCenteredHeightRef = useRef(0);
  const [isLocating, setIsLocating] = useState(false);
  const [compassMode, setCompassMode] = useState<CompassMode>('north-up');
  const [isMapRotated, setIsMapRotated] = useState(false);
  const [isOrientationAuthorized, setIsOrientationAuthorized] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [usedGeoapify, setUsedGeoapify] = useState(() =>
    Boolean(import.meta.env.VITE_GEOAPIFY_API_KEY?.trim()),
  );
  // 初回の URL クエリ（?spot=<id>）適用が完了したかを保持し、ロード完了前の誤った URL 消去を防ぐ
  const hasAppliedInitialUrlSpotRef = useRef(false);
  const mapControlRef = useRef<SpotMapControl | null>(null);
  // コンパス針の回転角は毎フレーム変わるため React state ではなく DOM style へ直接反映する
  const compassNeedleRef = useRef<HTMLSpanElement | null>(null);
  const currentBearingRef = useRef(0);
  const smoothedHeadingRef = useRef<number | null>(null);
  const orientationPermissionRef = useRef<'unknown' | 'granted' | 'denied' | 'unsupported'>(
    'unknown',
  );

  // 場所検索プロバイダ（Geoapify 優先 + 429/未設定時 国土地理院フォールバック）を 1 インスタンス保持する
  const placeSearchProvider = useMemo(
    () =>
      createPlaceSearchProvider({
        geoapifyApiKey: import.meta.env.VITE_GEOAPIFY_API_KEY,
      }),
    [],
  );

  // ビルド時事前コンパイル済みの最適化 JSON をハッシュ付き URL で非同期取得する（Safari 等の古いキャッシュ残存を防止）
  useEffect(() => {
    const controller = new AbortController();
    const indexUrl = buildSpotIndexUrl(import.meta.env.BASE_URL, __SPOT_INDEX_HASH__);
    fetch(indexUrl, { signal: controller.signal, cache: 'no-cache' })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as CompiledSpotIndex;
      })
      .then((data) => {
        setSpotIndex(data);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setLoadError('聖地スポットデータの読み込みに失敗しました。再読み込みをお試しください。');
      });
    return () => {
      controller.abort();
    };
  }, []);

  const allSpots = spotIndex?.spots ?? [];
  const works = spotIndex?.works ?? [];
  const categoryCounts = useMemo<Readonly<Record<SpotCategory, number>>>(
    () =>
      spotIndex?.categoryCounts ?? {
        飲食店: 0,
        '公園・屋外': 0,
        '駅・交通': 0,
        商業施設: 0,
        宿泊施設: 0,
        '学校・病院': 0,
        '公共・文化施設': 0,
        '街並み・道路': 0,
        その他: 0,
      },
    [spotIndex],
  );

  // 複合フィルタ＋距離計算・ランキングをクライアントメモリ上で高速実行する
  const filteredItems = useMemo(() => filterAndRankSpots(allSpots, filter), [allSpots, filter]);

  const filteredSpotsOnly = useMemo(() => filteredItems.map((item) => item.spot), [filteredItems]);

  const itemBySpotId = useMemo(() => {
    const map = new Map<string, FilteredSpotItem>();
    for (const item of filteredItems) {
      map.set(item.spot.id, item);
    }
    return map;
  }, [filteredItems]);

  const selectedSpotItem = useMemo<FilteredSpotItem | null>(() => {
    if (!selectedSpotId) {
      return null;
    }
    const foundInFiltered = itemBySpotId.get(selectedSpotId);
    if (foundInFiltered) {
      return foundInFiltered;
    }
    const fallbackSpot = allSpots.find((s) => s.id === selectedSpotId);
    return fallbackSpot ? { spot: fallbackSpot, distanceMeters: null } : null;
  }, [selectedSpotId, itemBySpotId, allSpots]);

  // 起点スポットを基準にした最近傍巡回ルートを構築し、順送り移動中の再計算を防ぐ
  const spotTour = useMemo(() => {
    if (!tourOriginSpotId) {
      return [];
    }
    const originSpot =
      itemBySpotId.get(tourOriginSpotId)?.spot ??
      allSpots.find((s) => s.id === tourOriginSpotId) ??
      null;
    if (!originSpot) {
      return [];
    }
    return buildNearestSpotTour(originSpot, filteredItems);
  }, [tourOriginSpotId, itemBySpotId, allSpots, filteredItems]);

  const spotTourNavigation = useMemo(() => {
    if (!selectedSpotId || spotTour.length < 2) {
      return null;
    }
    return resolveSpotTourNavigation(spotTour, selectedSpotId);
  }, [spotTour, selectedSpotId]);

  const clusterItems = useMemo<FilteredSpotItem[]>(() => {
    const result: FilteredSpotItem[] = [];
    for (const id of clusterSpotIds) {
      const item = itemBySpotId.get(id);
      if (item) {
        result.push(item);
      }
    }
    return result;
  }, [clusterSpotIds, itemBySpotId]);

  const activeFilterCount = countActiveFilterGroups(filter);

  const getInitialSpotPaddingBottom = useCallback(() => {
    if (sheetHeightRef.current > 0) {
      return sheetHeightRef.current;
    }
    if (typeof window !== 'undefined' && window.innerHeight > 0) {
      return Math.round(window.innerHeight * 0.55);
    }
    return 360;
  }, []);

  const handleSelectSpot = useCallback(
    (spotId: string) => {
      const target = allSpots.find((s) => s.id === spotId);
      setSelectedSpotId(spotId);
      setTourOriginSpotId(spotId);
      setSheetMode('spot');
      if (target) {
        const paddingBottom = getInitialSpotPaddingBottom();
        pendingRecenterSpotIdRef.current = target.id;
        lastCenteredHeightRef.current = paddingBottom;
        // ボトムシートの実高さ（未計測時は画面高の 55% 目安）を下部パディングにして上部可視エリアの中心へ寄せる
        setCameraTarget({
          lat: target.lat,
          lng: target.lng,
          zoom: 15,
          paddingBottom,
          timestamp: Date.now(),
        });
      }
    },
    [allSpots, getInitialSpotPaddingBottom],
  );

  // 順送りボタンでの移動時はツアー起点を維持したまま選択スポットとカメラのみを更新する
  const handleNavigateTourSpot = useCallback(
    (spotId: string) => {
      const target = allSpots.find((s) => s.id === spotId);
      setSelectedSpotId(spotId);
      setSheetMode('spot');
      if (target) {
        const paddingBottom = getInitialSpotPaddingBottom();
        pendingRecenterSpotIdRef.current = target.id;
        lastCenteredHeightRef.current = paddingBottom;
        setCameraTarget({
          lat: target.lat,
          lng: target.lng,
          zoom: 15,
          paddingBottom,
          timestamp: Date.now(),
        });
      }
    },
    [allSpots, getInitialSpotPaddingBottom],
  );

  // 詳細シートの実測高さが確定したとき、順送り・選択直後であれば最新高さで可視領域中心へ再センタリングする
  const handleSheetHeightChange = useCallback(
    (heightPx: number) => {
      const rounded = Math.max(0, Math.round(heightPx));
      sheetHeightRef.current = rounded;
      setSheetHeightPx((prev) => (prev === rounded ? prev : rounded));

      const recenterId = pendingRecenterSpotIdRef.current;
      if (
        !recenterId ||
        sheetMode !== 'spot' ||
        selectedSpotId !== recenterId ||
        rounded <= 0 ||
        Math.abs(rounded - lastCenteredHeightRef.current) < 12
      ) {
        return;
      }

      const target = allSpots.find((s) => s.id === recenterId);
      if (!target) {
        return;
      }

      lastCenteredHeightRef.current = rounded;
      setCameraTarget({
        lat: target.lat,
        lng: target.lng,
        zoom: 15,
        paddingBottom: rounded,
        timestamp: Date.now(),
      });
    },
    [allSpots, selectedSpotId, sheetMode],
  );

  // 共有 URL（?spot=<id>）経由の初回アクセス時に該当スポットの詳細シートと地図位置を自動表示する
  useEffect(() => {
    if (!spotIndex || hasAppliedInitialUrlSpotRef.current) {
      return;
    }
    hasAppliedInitialUrlSpotRef.current = true;
    if (typeof window === 'undefined') {
      return;
    }

    const initialSpotId = readSpotIdFromSearch(window.location.search);
    if (!initialSpotId) {
      return;
    }

    const target = spotIndex.spots.find((s) => s.id === initialSpotId);
    if (!target) {
      setSnackbarMessage('指定されたスポットが見つかりませんでした。');
      const cleanedUrl = buildUrlWithSpotParam(window.location.href, null);
      window.history.replaceState(null, '', cleanedUrl);
      return;
    }

    // 初期フィルタで非表示のスポット（閉業・解体済みや本人未出演）が共有された場合は地図上にもピンが出るよう自動調整する
    const needsClosed = target.status === '閉業' || target.status === '解体・現存せず';
    const needsNonYui = !target.yuiAppeared;
    if (needsClosed || needsNonYui) {
      setFilter((prev) => ({
        ...prev,
        includeClosedSpots: prev.includeClosedSpots || needsClosed,
        includeNonYuiSpots: prev.includeNonYuiSpots || needsNonYui,
      }));
    }

    setSelectedSpotId(target.id);
    setTourOriginSpotId(target.id);
    setSheetMode('spot');
    setCameraTarget({
      lat: target.lat,
      lng: target.lng,
      zoom: 15,
      paddingBottom: 280,
      timestamp: Date.now(),
    });
  }, [spotIndex]);

  // スポット詳細の開閉状態に合わせてブラウザアドレスバーの ?spot=<id> を同期し、ブラウザ標準の共有にも対応させる
  useEffect(() => {
    if (!hasAppliedInitialUrlSpotRef.current || typeof window === 'undefined') {
      return;
    }
    const urlSpotId = sheetMode === 'spot' ? selectedSpotId : null;
    const nextUrl = buildUrlWithSpotParam(window.location.href, urlSpotId);
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [selectedSpotId, sheetMode]);

  // ブラウザの戻る・進むで URL の spot パラメータが変わった場合にも表示状態を追従させる
  useEffect(() => {
    if (!spotIndex || typeof window === 'undefined') {
      return;
    }
    const handlePopState = () => {
      const spotIdFromUrl = readSpotIdFromSearch(window.location.search);
      if (!spotIdFromUrl) {
        setSelectedSpotId(null);
        setTourOriginSpotId(null);
        setSheetMode((prev) => (prev === 'spot' ? 'closed' : prev));
        return;
      }
      const target = spotIndex.spots.find((s) => s.id === spotIdFromUrl);
      if (target) {
        handleSelectSpot(target.id);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [spotIndex, handleSelectSpot]);

  const handleShareSpot = useCallback((spot: CompiledSpot) => {
    if (typeof window === 'undefined') {
      return;
    }
    void shareSpot(spot, window.location.href).then((result) => {
      if (result === 'copied') {
        setSnackbarMessage('共有URLをコピーしました。');
      } else if (result === 'failed') {
        setSnackbarMessage('共有URLのコピーに失敗しました。');
      }
    });
  }, []);

  const handleSelectSpotFromSearch = useCallback(
    (spot: CompiledSpot) => {
      handleSelectSpot(spot.id);
    },
    [handleSelectSpot],
  );

  const handleSelectClusterLeaves = useCallback((spotIds: readonly string[]) => {
    setClusterSpotIds(spotIds);
    setSelectedSpotId(null);
    setTourOriginSpotId(null);
    setSheetMode('cluster');
  }, []);

  const handleSelectPlace = useCallback((place: PlaceSuggestion) => {
    setFilter((prev) => ({
      ...prev,
      origin: {
        type: 'place',
        label: place.label,
        lat: place.lat,
        lng: place.lng,
      },
      radiusMeters: prev.radiusMeters ?? 3000,
    }));
    setSelectedSpotId(null);
    setTourOriginSpotId(null);
    setSheetMode('list');
    setCameraTarget({
      lat: place.lat,
      lng: place.lng,
      zoom: 13.5,
      paddingBottom: 220,
      timestamp: Date.now(),
    });
  }, []);

  // 位置情報権限が既に許可済みのブラウザでは、許可ダイアログを出さずに現在地アイコンのみ静かに表示する
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      !navigator.permissions?.query
    ) {
      return;
    }

    let cancelled = false;
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (cancelled || status.state !== 'granted') {
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (position) => {
            if (cancelled) {
              return;
            }
            const { latitude, longitude, accuracy } = position.coords;
            setCurrentLocation({
              lat: latitude,
              lng: longitude,
              accuracyMeters: accuracy,
            });
          },
          () => {
            // 初回のサイレント取得失敗時はエラー通知せず、ユーザーの明示操作に委ねる
          },
          {
            enableHighAccuracy: true,
            timeout: 10_000,
            maximumAge: 60_000,
          },
        );
      })
      .catch(() => {
        // Permissions API 未対応環境（一部 Safari 等）ではスキップする
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleRequestCurrentLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setSnackbarMessage('お使いのブラウザでは現在地取得に対応していません。');
      return;
    }

    // iOS Safari の制約を満たすため、現在地ボタンのタップ操作内で位置情報と並行して方位センサー許可も取得する
    if (orientationPermissionRef.current === 'unknown') {
      void requestDeviceOrientationPermission().then((permission) => {
        orientationPermissionRef.current = permission;
        if (permission === 'granted') {
          setIsOrientationAuthorized(true);
        }
      });
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        setIsLocating(false);
        setCurrentLocation({
          lat: latitude,
          lng: longitude,
          accuracyMeters: accuracy,
        });
        // 明示的に現在位置をオンにしたため、画面外へ出た際の自動位置調整を有効化する
        setIsLocationAutoPanEnabled(true);
        setFilter((prev) => ({
          ...prev,
          origin: {
            type: 'current',
            label: '現在地',
            lat: latitude,
            lng: longitude,
            accuracyMeters: accuracy,
          },
          radiusMeters: prev.radiusMeters ?? 3000,
        }));
        setSelectedSpotId(null);
        setTourOriginSpotId(null);
        setSheetMode('list');
        setCameraTarget({
          lat: latitude,
          lng: longitude,
          zoom: 13.5,
          paddingBottom: 220,
          timestamp: Date.now(),
        });
      },
      (error) => {
        setIsLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          setSnackbarMessage(
            '位置情報の利用が許可されませんでした。ブラウザ設定をご確認ください。',
          );
        } else if (error.code === error.TIMEOUT) {
          setSnackbarMessage('現在地の取得がタイムアウトしました。もう一度お試しください。');
        } else {
          setSnackbarMessage('現在地を取得できませんでした。通信・GPS状態をご確認ください。');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: 60_000,
      },
    );
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilter(createInitialFilterState());
    setSelectedSpotId(null);
    setTourOriginSpotId(null);
    setSnackbarMessage('フィルタ条件をリセットしました。');
  }, []);

  // 地図の回転イベントを受け取り、コンパス針を滑らかに同期する（しきい値跨ぎ時のみ state 更新）
  const handleMapBearingChange = useCallback((bearing: number) => {
    currentBearingRef.current = bearing;
    if (compassNeedleRef.current) {
      compassNeedleRef.current.style.transform = `rotate(${-bearing}deg)`;
    }
    const rotated = isRotatedFromNorth(bearing);
    setIsMapRotated((prev) => (prev === rotated ? prev : rotated));
  }, []);

  // ユーザーが2本指で手動回転を始めたらスマホ方向追従を自動解除する
  const handleUserRotateStart = useCallback(() => {
    setCompassMode((prev) => {
      if (prev === 'heading-up') {
        smoothedHeadingRef.current = null;
        return 'north-up';
      }
      return prev;
    });
  }, []);

  // ユーザーがマップ表示位置を手動でずらしたら、現在地の画面外オートパンと保留中の再センタリングを無効化する
  const handleUserMoveStart = useCallback(() => {
    setIsLocationAutoPanEnabled(false);
    pendingRecenterSpotIdRef.current = null;
  }, []);

  // 位置情報が一度取得できたら watchPosition で端末の移動を継続監視し、現在地アイコンをリアルタイム追従させる
  const hasCurrentLocation = currentLocation !== null;
  useEffect(() => {
    if (!hasCurrentLocation || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        setCurrentLocation({
          lat: latitude,
          lng: longitude,
          accuracyMeters: accuracy,
        });
        // 「現在地周辺」フィルタ中のみ、GPS 微揺らぎを避けるため 15m 以上移動したときだけ基準地点を更新する
        setFilter((prev) => {
          if (prev.origin?.type !== 'current') {
            return prev;
          }
          const movedMeters = calculateDistanceMeters(
            prev.origin.lat,
            prev.origin.lng,
            latitude,
            longitude,
          );
          if (movedMeters < 15) {
            return prev;
          }
          return {
            ...prev,
            origin: {
              ...prev.origin,
              lat: latitude,
              lng: longitude,
              accuracyMeters: accuracy,
            },
          };
        });
      },
      () => {
        // 一時的な測位ロスト（トンネル・屋内移動等）では既存の現在地アイコンを消さずに継続監視する
      },
      {
        enableHighAccuracy: true,
        timeout: 15_000,
        // 移動中の追従遅延を抑えるためキャッシュ有効期限を短く保つ
        maximumAge: 1_000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [hasCurrentLocation]);

  const compassModeRef = useRef<CompassMode>(compassMode);
  compassModeRef.current = compassMode;

  // 方位センサー許可済みかつ（現在地アイコン表示中またはスマホ方向基準有効中）に方位を購読し、
  // 現在地の方向ビームおよび（heading-up時のみ）地図の回転をリアルタイム追従させる
  const shouldListenOrientation =
    isOrientationAuthorized && (compassMode === 'heading-up' || hasCurrentLocation);

  useEffect(() => {
    if (!shouldListenOrientation || typeof window === 'undefined') {
      smoothedHeadingRef.current = null;
      mapControlRef.current?.setUserHeading(null);
      return;
    }

    let prefersAbsoluteEvent = false;

    const applyOrientation = (event: DeviceOrientationEvent, fromAbsoluteEvent: boolean) => {
      if (fromAbsoluteEvent) {
        prefersAbsoluteEvent = true;
      } else if (prefersAbsoluteEvent) {
        return;
      }

      const orientationLike: DeviceOrientationLike = {
        webkitCompassHeading: (event as DeviceOrientationEvent & { webkitCompassHeading?: number })
          .webkitCompassHeading,
        alpha: event.alpha,
        absolute: fromAbsoluteEvent ? true : event.absolute,
      };
      const rawHeading = extractCompassHeading(orientationLike, getCurrentScreenOrientationAngle());
      if (rawHeading === null) {
        return;
      }

      const smoothed = smoothHeadingDegrees(smoothedHeadingRef.current, rawHeading);
      smoothedHeadingRef.current = smoothed;

      // 北上固定中でも現在地の向きを示す青い扇形ビームを常に更新する
      mapControlRef.current?.setUserHeading(smoothed);
      if (compassModeRef.current === 'heading-up') {
        mapControlRef.current?.setHeadingBearing(smoothed);
      }
    };

    const handleAbsoluteOrientation = (event: Event) => {
      applyOrientation(event as DeviceOrientationEvent, true);
    };
    const handleStandardOrientation = (event: DeviceOrientationEvent) => {
      applyOrientation(event, false);
    };

    window.addEventListener('deviceorientationabsolute', handleAbsoluteOrientation);
    window.addEventListener('deviceorientation', handleStandardOrientation);

    return () => {
      window.removeEventListener('deviceorientationabsolute', handleAbsoluteOrientation);
      window.removeEventListener('deviceorientation', handleStandardOrientation);
    };
  }, [shouldListenOrientation]);

  // スマホ方向基準（heading-up）に切り替えたのに 2.5 秒間方位が届かない（PC等）場合は自動解除して案内する
  useEffect(() => {
    if (compassMode !== 'heading-up' || typeof window === 'undefined') {
      return;
    }
    const fallbackTimer = window.setTimeout(() => {
      if (smoothedHeadingRef.current === null) {
        setCompassMode('north-up');
        setSnackbarMessage('お使いの端末・ブラウザではコンパス方位を取得できませんでした。');
      }
    }, 2500);
    return () => {
      window.clearTimeout(fallbackTimer);
    };
  }, [compassMode]);

  // コンパスボタン押下: 回転中または追従中は北上リセット、北上固定中はスマホ方向基準へ切替
  const handleCompassButtonClick = useCallback(() => {
    const action = getNextCompassAction(compassMode, currentBearingRef.current);
    if (action === 'reset-north') {
      setCompassMode('north-up');
      mapControlRef.current?.resetNorth(400);
      return;
    }

    if (isOrientationAuthorized) {
      setCompassMode('heading-up');
      if (smoothedHeadingRef.current !== null) {
        mapControlRef.current?.setHeadingBearing(smoothedHeadingRef.current);
      }
      setSnackbarMessage('スマホの方向基準に切り替えました。');
      return;
    }

    // iOS 13+ Safari の制約に従い、ボタンクリックハンドラから直接権限を要求する
    void requestDeviceOrientationPermission().then((permission) => {
      orientationPermissionRef.current = permission;
      if (permission === 'unsupported') {
        setSnackbarMessage('お使いの端末・ブラウザではコンパス方位の取得に対応していません。');
        return;
      }
      if (permission === 'denied') {
        setSnackbarMessage(
          '方位センサーの利用が許可されませんでした。ブラウザの設定をご確認ください。',
        );
        return;
      }
      setIsOrientationAuthorized(true);
      setCompassMode('heading-up');
      setSnackbarMessage('スマホの方向基準に切り替えました。');
    });
  }, [compassMode, isOrientationAuthorized]);

  const compassButtonLabel = getCompassButtonLabel(compassMode, isMapRotated);

  const handlePlaceProviderChange = useCallback(
    (provider: PlaceProviderKind, notice: string | null) => {
      if (provider === 'geoapify') {
        setUsedGeoapify(true);
      }
      if (notice && provider === 'gsi' && import.meta.env.VITE_GEOAPIFY_API_KEY?.trim()) {
        setSnackbarMessage(notice);
      }
    },
    [],
  );

  // 季節イベント期間中の初回表示時に1セッション1回だけ控えめな挨拶を表示する
  useEffect(() => {
    const greeting = getSeasonalGreetingMessage(seasonalEvent);
    if (!greeting) {
      return;
    }
    try {
      const storageKey = `${SEASONAL_GREETING_STORAGE_KEY}:${seasonalEvent}`;
      if (window.sessionStorage.getItem(storageKey) === '1') {
        return;
      }
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // プライベートブラウジング等で sessionStorage が使えない場合でも表示自体は継続する
    }
    setSnackbarMessage(greeting);
  }, [seasonalEvent]);

  return (
    <Box sx={{ position: 'relative', width: '100%', height: '100dvh', overflow: 'hidden' }}>
      {/* フルスクリーン WebGL 聖地巡礼マップ */}
      <SpotMapView
        spots={filteredSpotsOnly}
        selectedSpotId={selectedSpotId}
        origin={filter.origin}
        currentLocation={currentLocation}
        radiusMeters={filter.radiusMeters}
        cameraTarget={cameraTarget}
        showGeoapifyAttribution={usedGeoapify}
        seasonalEvent={seasonalEvent}
        controlRef={mapControlRef}
        autoPanCurrentLocation={isLocationAutoPanEnabled}
        bottomInsetPx={sheetHeightPx}
        onBearingChange={handleMapBearingChange}
        onUserRotateStart={handleUserRotateStart}
        onUserMoveStart={handleUserMoveStart}
        onSelectSpot={handleSelectSpot}
        onSelectClusterLeaves={handleSelectClusterLeaves}
        onClearSelection={() => {
          setSelectedSpotId(null);
          setTourOriginSpotId(null);
          if (sheetMode === 'spot') {
            setSheetMode('closed');
          }
        }}
      />

      {/* 季節イベント・記念日限定で重ねるパーティクル・飛行モチーフ・左下イラスト */}
      <SeasonalAmbientOverlay event={seasonalEvent} />

      {/* 初回データ読み込みインジケータ */}
      {!spotIndex && !loadError && (
        <Box
          sx={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'rgba(255,255,255,0.65)',
            zIndex: 1300,
          }}
        >
          <CircularProgress aria-label="聖地スポットを読み込み中" />
        </Box>
      )}

      {/* データ読み込みエラー表示 */}
      {loadError && (
        <Alert
          severity="error"
          sx={{ position: 'fixed', top: 80, left: 16, right: 16, zIndex: 1300 }}
        >
          {loadError}
        </Alert>
      )}

      {/* 上部フローティング統合検索バー＋クイックフィルタチップ */}
      <SearchOverlay
        filter={filter}
        works={works}
        allSpots={allSpots}
        categoryCounts={categoryCounts}
        placeSearchProvider={placeSearchProvider}
        isLocating={isLocating}
        seasonalEvent={seasonalEvent}
        onChangeKeyword={(keyword) => setFilter((prev) => ({ ...prev, keyword }))}
        onSelectPlace={handleSelectPlace}
        onSelectSpotFromSearch={handleSelectSpotFromSearch}
        onToggleWorkQuick={(workId) => {
          setFilter((prev) => ({
            ...prev,
            selectedWorkIds: prev.selectedWorkIds.includes(workId)
              ? prev.selectedWorkIds
              : [...prev.selectedWorkIds, workId],
          }));
          setSheetMode('list');
        }}
        onToggleCategoryQuick={(category) => {
          setFilter((prev) => ({
            ...prev,
            selectedCategories: prev.selectedCategories.includes(category)
              ? prev.selectedCategories
              : [...prev.selectedCategories, category],
          }));
          setSheetMode('list');
        }}
        onRequestCurrentLocation={handleRequestCurrentLocation}
        onClearOrigin={() => setFilter((prev) => ({ ...prev, origin: null }))}
        onChangeRadius={(radiusMeters) => setFilter((prev) => ({ ...prev, radiusMeters }))}
        onToggleTransitOnly={() =>
          setFilter((prev) => ({
            ...prev,
            maxStationDistanceMeters:
              prev.maxStationDistanceMeters !== null
                ? null
                : DEFAULT_TRANSIT_ACCESS_DISTANCE_METERS,
            minStationDistanceMeters: null,
          }))
        }
        onToggleCarOnly={() =>
          setFilter((prev) => ({
            ...prev,
            minStationDistanceMeters:
              prev.minStationDistanceMeters !== null ? null : DEFAULT_CAR_ACCESS_DISTANCE_METERS,
            maxStationDistanceMeters: null,
          }))
        }
        onToggleIncludeClosed={() =>
          setFilter((prev) => {
            const nextInclude = !prev.includeClosedSpots;
            return {
              ...prev,
              includeClosedSpots: nextInclude,
              selectedStatuses: nextInclude
                ? prev.selectedStatuses
                : prev.selectedStatuses.filter((s) => s !== '閉業' && s !== '解体・現存せず'),
            };
          })
        }
        onToggleIncludeNonYui={() =>
          setFilter((prev) => ({
            ...prev,
            includeNonYuiSpots: !prev.includeNonYuiSpots,
          }))
        }
        onOpenFilterSheet={() => setSheetMode('filter')}
        onPlaceProviderChange={handlePlaceProviderChange}
      />

      {/* 右下フローティング操作ボタン群（条件リセット・コンパス方位切替・現在地） */}
      <Stack
        spacing={1.25}
        sx={{
          position: 'fixed',
          right: 16,
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)',
          alignItems: 'center',
          zIndex: 1040,
        }}
      >
        {activeFilterCount > 0 && (
          <Tooltip title="フィルタ条件をリセット" placement="left">
            <Fab
              size="small"
              color="default"
              aria-label="フィルタ条件をリセット"
              onClick={handleResetFilters}
            >
              <RestartAltIcon />
            </Fab>
          </Tooltip>
        )}
        <Tooltip title={compassButtonLabel} placement="left">
          <Fab
            size="small"
            color={compassMode === 'heading-up' ? 'primary' : 'default'}
            aria-label={compassButtonLabel}
            aria-pressed={compassMode === 'heading-up'}
            onClick={handleCompassButtonClick}
          >
            <Box
              component="span"
              ref={compassNeedleRef}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                willChange: 'transform',
              }}
            >
              <NavigationIcon
                fontSize="small"
                sx={{
                  color:
                    compassMode === 'heading-up'
                      ? 'inherit'
                      : isMapRotated
                        ? 'error.main'
                        : 'text.secondary',
                }}
              />
            </Box>
          </Fab>
        </Tooltip>
        <Tooltip title="現在地周辺のスポットを表示" placement="left">
          <Fab
            size="medium"
            color={filter.origin?.type === 'current' ? 'primary' : 'default'}
            aria-label="現在地周辺のスポットを表示"
            onClick={handleRequestCurrentLocation}
          >
            {isLocating ? <CircularProgress size={22} color="inherit" /> : <MyLocationIcon />}
          </Fab>
        </Tooltip>
      </Stack>

      {/* 下部ボトムシート（ピーキング件数バー / スポット概要 / 一覧 / 詳細フィルタ） */}
      {spotIndex && (
        <SpotBottomSheet
          mode={sheetMode}
          selectedSpotItem={selectedSpotItem}
          spotTourNavigation={spotTourNavigation}
          filteredItems={filteredItems}
          clusterItems={clusterItems}
          filter={filter}
          works={works}
          minYear={spotIndex.minYear}
          maxYear={spotIndex.maxYear}
          statusCounts={spotIndex.statusCounts}
          categoryCounts={categoryCounts}
          seasonalEvent={seasonalEvent}
          onChangeMode={(nextMode) => {
            setSheetMode(nextMode);
            if (nextMode === 'closed') {
              setSelectedSpotId(null);
              setTourOriginSpotId(null);
            }
          }}
          onSelectSpot={handleSelectSpot}
          onNavigateTourSpot={handleNavigateTourSpot}
          onShareSpot={handleShareSpot}
          onSelectWorkFilter={(workId) => {
            setFilter((prev) => ({
              ...prev,
              selectedWorkIds: [workId],
            }));
            setSheetMode('list');
          }}
          onSelectCategoryFilter={(category) => {
            setFilter((prev) => ({
              ...prev,
              selectedCategories: [category],
            }));
            setSheetMode('list');
          }}
          onUpdateFilter={setFilter}
          onResetFilters={handleResetFilters}
          onSheetHeightChange={handleSheetHeightChange}
        />
      )}

      {/* ユーザーへの簡潔な状態通知 Snackbar */}
      <Snackbar
        open={snackbarMessage !== null}
        autoHideDuration={4000}
        onClose={() => setSnackbarMessage(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ mb: { xs: 11, sm: 9 } }}
      >
        <Alert
          severity="info"
          variant="filled"
          icon={seasonalSpec ? <SeasonalMiniIcon event={seasonalEvent} size={18} /> : undefined}
          onClose={() => setSnackbarMessage(null)}
          sx={{
            width: '100%',
            bgcolor: seasonalSpec?.snackbarBg,
            color: seasonalSpec?.snackbarColor,
            border: seasonalSpec ? `1px solid ${seasonalSpec.snackbarBorder}` : undefined,
          }}
        >
          {snackbarMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
}

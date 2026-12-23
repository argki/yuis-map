import CategoryIcon from '@mui/icons-material/Category';
import ClearIcon from '@mui/icons-material/Clear';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import DirectionsTransitIcon from '@mui/icons-material/DirectionsTransit';
import FilterListIcon from '@mui/icons-material/FilterList';
import GroupsIcon from '@mui/icons-material/Groups';
import HistoryIcon from '@mui/icons-material/History';
import LocationOnIcon from '@mui/icons-material/LocationOn';
import MovieIcon from '@mui/icons-material/Movie';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import PlaceIcon from '@mui/icons-material/Place';
import SearchIcon from '@mui/icons-material/Search';
import StoreMallDirectoryIcon from '@mui/icons-material/StoreMallDirectory';
import {
  Badge,
  Box,
  Chip,
  CircularProgress,
  ClickAwayListener,
  Divider,
  IconButton,
  InputBase,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SPOT_CATEGORIES, type SpotCategory } from '../../shared/schema/spot-schema.js';
import type { CompiledSpot, CompiledWorkFacet } from '../../shared/types/spot-index.js';
import { resolveSpotHoursBadge } from '../../shared/utils/opening-hours.js';
import { normalizeForSearch, tokenizeSearchQuery } from '../../shared/utils/search-normalize.js';
import { getSeasonalVisualSpec, type SeasonalEvent } from '../../theme/seasonalTheme.js';
import {
  CAR_ACCESS_PRESETS,
  countActiveFilterGroups,
  type FilterState,
  RADIUS_PRESET_METERS,
  TRANSIT_ACCESS_PRESETS,
} from '../filter/filterSpots.js';
import { SeasonalSearchAccent } from '../seasonal/SeasonalDecorations.js';
import type {
  PlaceProviderKind,
  PlaceSearchProvider,
  PlaceSuggestion,
} from './placeSearchProvider.js';

interface SearchOverlayProps {
  readonly filter: FilterState;
  readonly works: readonly CompiledWorkFacet[];
  readonly allSpots: readonly CompiledSpot[];
  readonly categoryCounts: Readonly<Record<SpotCategory, number>>;
  readonly placeSearchProvider: PlaceSearchProvider;
  readonly isLocating: boolean;
  readonly seasonalEvent?: SeasonalEvent;
  readonly onChangeKeyword: (keyword: string) => void;
  readonly onSelectPlace: (place: PlaceSuggestion) => void;
  readonly onSelectSpotFromSearch: (spot: CompiledSpot) => void;
  readonly onToggleWorkQuick: (workId: string) => void;
  readonly onToggleCategoryQuick: (category: SpotCategory) => void;
  readonly onRequestCurrentLocation: () => void;
  readonly onClearOrigin: () => void;
  readonly onChangeRadius: (radiusMeters: number | null) => void;
  readonly onToggleTransitOnly: () => void;
  readonly onToggleCarOnly: () => void;
  readonly onToggleIncludeClosed: () => void;
  readonly onToggleIncludeNonYui: () => void;
  readonly onOpenFilterSheet: () => void;
  readonly onPlaceProviderChange: (provider: PlaceProviderKind, notice: string | null) => void;
}

/**
 * 画面上部フローティングの Google マップ風検索バーおよび横スクロールクイックフィルタチップ。
 * 入力中は「場所の周辺を探す（Geoapify / 国土地理院）」「出演作品」「登録ロケ地」を1つの検索体験へ統合する。
 */
export function SearchOverlay({
  filter,
  works,
  allSpots,
  categoryCounts,
  placeSearchProvider,
  isLocating,
  seasonalEvent = 'none',
  onChangeKeyword,
  onSelectPlace,
  onSelectSpotFromSearch,
  onToggleWorkQuick,
  onToggleCategoryQuick,
  onRequestCurrentLocation,
  onClearOrigin,
  onChangeRadius,
  onToggleTransitOnly,
  onToggleCarOnly,
  onToggleIncludeClosed,
  onToggleIncludeNonYui,
  onOpenFilterSheet,
  onPlaceProviderChange,
}: SearchOverlayProps) {
  const [inputText, setInputText] = useState(filter.keyword);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState<readonly PlaceSuggestion[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [hasSearchedPlaces, setHasSearchedPlaces] = useState(false);
  const [activeProvider, setActiveProvider] = useState<PlaceProviderKind>('geoapify');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const placeSearchAbortRef = useRef<AbortController | null>(null);

  /** 進行中の外部場所検索を中断し、未検索状態へリセットする */
  const resetPlaceSearchState = () => {
    placeSearchAbortRef.current?.abort();
    placeSearchAbortRef.current = null;
    setPlaceSuggestions([]);
    setIsSearchingPlaces(false);
    setHasSearchedPlaces(false);
  };

  // 外部（リセットボタン等）でフィルタの keyword が変わったとき入力欄と場所検索状態を同期する
  useEffect(() => {
    setInputText(filter.keyword);
    placeSearchAbortRef.current?.abort();
    placeSearchAbortRef.current = null;
    setPlaceSuggestions([]);
    setIsSearchingPlaces(false);
    setHasSearchedPlaces(false);
  }, [filter.keyword]);

  // 説明文・スポットフィルタ用キーワードは 200ms デバウンスで滑らかに反映する
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (inputText !== filter.keyword) {
        onChangeKeyword(inputText);
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
    };
  }, [inputText, filter.keyword, onChangeKeyword]);

  // アンマウント時に未完了の場所検索リクエストを確実に中断する
  useEffect(() => {
    return () => {
      placeSearchAbortRef.current?.abort();
    };
  }, []);

  /**
   * 外部場所検索 API（Geoapify / 国土地理院フォールバック）は API 回数を節約するため、
   * ユーザーが明示的に「駅・場所を検索する」操作を行ったときだけ 1 回実行する。
   */
  const handleTriggerPlaceSearch = () => {
    const trimmed = inputText.trim();
    if (trimmed.length < 2 || isSearchingPlaces) {
      return;
    }

    placeSearchAbortRef.current?.abort();
    const controller = new AbortController();
    placeSearchAbortRef.current = controller;

    setIsSearchingPlaces(true);
    setHasSearchedPlaces(true);

    placeSearchProvider
      .search(trimmed, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) {
          return;
        }
        setPlaceSuggestions(res.suggestions);
        setActiveProvider(res.provider);
        setFallbackNotice(res.fallbackNotice);
        onPlaceProviderChange(res.provider, res.fallbackNotice);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setPlaceSuggestions([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsSearchingPlaces(false);
        }
      });
  };

  // ローカル登録済みのカテゴリ・作品候補・スポット候補を複数語 AND 条件で即時抽出する
  const localMatches = useMemo(() => {
    const tokens = tokenizeSearchQuery(inputText);
    if (tokens.length === 0) {
      return {
        matchedCategories: [] as SpotCategory[],
        matchedWorks: [] as CompiledWorkFacet[],
        matchedSpots: [] as CompiledSpot[],
      };
    }
    const matchedCategories = SPOT_CATEGORIES.filter((category) => {
      const normalized = normalizeForSearch(category);
      return tokens.every((token) => normalized.includes(token));
    }).slice(0, 3);
    const matchedWorks = works
      .filter((w) => tokens.every((token) => w.searchText.includes(token)))
      .slice(0, 3);
    const matchedSpots = allSpots
      .filter((s) => tokens.every((token) => s.searchText.includes(token)))
      .slice(0, 5);
    return { matchedCategories, matchedWorks, matchedSpots };
  }, [inputText, works, allSpots]);

  const activeFilterCount = countActiveFilterGroups(filter);
  const isTransitOnlyActive = filter.maxStationDistanceMeters !== null;
  const activeTransitPreset = TRANSIT_ACCESS_PRESETS.find(
    (preset) => preset.value === filter.maxStationDistanceMeters,
  );
  const isCarOnlyActive = filter.minStationDistanceMeters !== null;
  const activeCarPreset = CAR_ACCESS_PRESETS.find(
    (preset) => preset.value === filter.minStationDistanceMeters,
  );

  const trimmedInput = inputText.trim();
  const canSearchPlaces = trimmedInput.length >= 2;
  const showDropdown =
    dropdownOpen &&
    trimmedInput.length > 0 &&
    (localMatches.matchedCategories.length > 0 ||
      localMatches.matchedSpots.length > 0 ||
      localMatches.matchedWorks.length > 0 ||
      canSearchPlaces);

  const seasonalSpec = getSeasonalVisualSpec(seasonalEvent);

  return (
    <ClickAwayListener onClickAway={() => setDropdownOpen(false)}>
      <Box
        sx={{
          position: 'fixed',
          top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          left: { xs: 12, sm: 16 },
          right: { xs: 12, sm: 16 },
          zIndex: 1100,
          pointerEvents: 'none',
        }}
      >
        {/* 1段目: Google マップ風の統合検索バー（PCでは左上にコンパクト幅 420px を維持） */}
        <Paper
          elevation={4}
          sx={{
            position: 'relative',
            overflow: 'visible',
            display: 'flex',
            alignItems: 'center',
            width: { xs: '100%', sm: 420 },
            maxWidth: '100%',
            px: 1,
            py: 0.5,
            borderRadius: 999,
            border: seasonalSpec ? `1px solid ${seasonalSpec.borderAccent}` : undefined,
            pointerEvents: 'auto',
          }}
        >
          {/* 季節イベント期間は検索バーの右上にワンポイント装飾を添える */}
          <SeasonalSearchAccent event={seasonalEvent} />
          <SearchIcon color="action" sx={{ mx: 1 }} />
          <InputBase
            fullWidth
            value={inputText}
            onFocus={() => setDropdownOpen(true)}
            onChange={(event) => {
              setInputText(event.target.value);
              resetPlaceSearchState();
              setDropdownOpen(true);
            }}
            placeholder="駅名・場所・ドラマ名・説明文を検索"
            inputProps={{ 'aria-label': '駅名・場所・ドラマ名・説明文を検索' }}
            // iPhone Safari は 16px 未満の入力欄へフォーカスするとページ全体を自動拡大するため 16px を維持する
            sx={{ fontSize: 16 }}
          />
          {inputText.length > 0 && (
            <IconButton
              size="small"
              aria-label="検索語をクリア"
              onClick={() => {
                setInputText('');
                onChangeKeyword('');
                resetPlaceSearchState();
              }}
            >
              <ClearIcon fontSize="small" />
            </IconButton>
          )}
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.75 }} />
          <IconButton
            size="small"
            color={activeFilterCount > 0 ? 'primary' : 'default'}
            aria-label="詳細フィルタを開く"
            onClick={() => {
              setDropdownOpen(false);
              onOpenFilterSheet();
            }}
          >
            <Badge badgeContent={activeFilterCount} color="primary" max={9}>
              <FilterListIcon />
            </Badge>
          </IconButton>
        </Paper>

        {/* 入力中のサジェストドロップダウン（上: 登録ロケ地スポット・作品 / 下: 意図的操作時のみ外部場所検索） */}
        {showDropdown && (
          <Paper
            elevation={6}
            sx={{
              mt: 1,
              width: { xs: '100%', sm: 420 },
              maxWidth: '100%',
              maxHeight: '52dvh',
              overflowY: 'auto',
              borderRadius: 3,
              pointerEvents: 'auto',
            }}
          >
            {/* セクション1（最優先・上段）: 登録ロケ地スポット候補 */}
            {localMatches.matchedSpots.length > 0 && (
              <>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ px: 2, pt: 1.25, pb: 0.5, display: 'block', fontWeight: 700 }}
                >
                  一致する聖地スポット
                </Typography>
                <List dense disablePadding>
                  {localMatches.matchedSpots.map((spot) => (
                    <ListItemButton
                      key={spot.id}
                      onClick={() => {
                        setDropdownOpen(false);
                        onSelectSpotFromSearch(spot);
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <LocationOnIcon color="secondary" fontSize="small" />
                      </ListItemIcon>
                      <ListItemText
                        primary={spot.name}
                        secondary={[
                          resolveSpotHoursBadge(spot).label,
                          spot.nearestStation
                            ? `${spot.nearestStation.name.endsWith('駅') ? spot.nearestStation.name : `${spot.nearestStation.name}駅`}${spot.nearestStation.distanceMeters <= 3000 ? ` 徒歩約${spot.nearestStation.walkMinutes}分` : ''}`
                            : null,
                          spot.appearances[0]?.workTitle ?? null,
                        ]
                          .filter((part): part is string => Boolean(part))
                          .join(' ・ ')}
                        slotProps={{
                          primary: { noWrap: true, sx: { fontSize: 14 } },
                          secondary: { noWrap: true, sx: { fontSize: 12 } },
                        }}
                      />
                    </ListItemButton>
                  ))}
                </List>
                {(localMatches.matchedCategories.length > 0 ||
                  localMatches.matchedWorks.length > 0 ||
                  canSearchPlaces) && <Divider />}
              </>
            )}

            {/* セクション1.5: カテゴリフィルタ候補 */}
            {localMatches.matchedCategories.length > 0 && (
              <>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ px: 2, pt: 1.25, pb: 0.5, display: 'block', fontWeight: 700 }}
                >
                  カテゴリで絞り込む
                </Typography>
                <List dense disablePadding>
                  {localMatches.matchedCategories.map((category) => (
                    <ListItemButton
                      key={category}
                      onClick={() => {
                        setDropdownOpen(false);
                        setInputText('');
                        onChangeKeyword('');
                        onToggleCategoryQuick(category);
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <CategoryIcon color="primary" fontSize="small" />
                      </ListItemIcon>
                      <ListItemText
                        primary={category}
                        secondary={`${categoryCounts[category] ?? 0}件`}
                        slotProps={{
                          primary: { noWrap: true, sx: { fontSize: 14 } },
                          secondary: { noWrap: true, sx: { fontSize: 12 } },
                        }}
                      />
                    </ListItemButton>
                  ))}
                </List>
                {(localMatches.matchedWorks.length > 0 || canSearchPlaces) && <Divider />}
              </>
            )}

            {/* セクション2（中段）: 作品フィルタ候補 */}
            {localMatches.matchedWorks.length > 0 && (
              <>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ px: 2, pt: 1.25, pb: 0.5, display: 'block', fontWeight: 700 }}
                >
                  作品で絞り込む
                </Typography>
                <List dense disablePadding>
                  {localMatches.matchedWorks.map((work) => (
                    <ListItemButton
                      key={work.id}
                      onClick={() => {
                        setDropdownOpen(false);
                        setInputText('');
                        onChangeKeyword('');
                        onToggleWorkQuick(work.id);
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <MovieIcon color="primary" fontSize="small" />
                      </ListItemIcon>
                      <ListItemText
                        primary={work.title}
                        secondary={`${work.periodLabel} ・ ${work.spotCount}件`}
                        slotProps={{
                          primary: { noWrap: true, sx: { fontSize: 14 } },
                          secondary: { noWrap: true, sx: { fontSize: 12 } },
                        }}
                      />
                    </ListItemButton>
                  ))}
                </List>
                {canSearchPlaces && <Divider />}
              </>
            )}

            {/* セクション3（下段）: 外部場所検索（API回数節約のため明示操作時のみ実行） */}
            {canSearchPlaces && (
              <>
                <Box
                  sx={{
                    px: 2,
                    pt: 1.25,
                    pb: 0.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                    駅名・場所から周辺スポットを探す
                  </Typography>
                  {isSearchingPlaces && <CircularProgress size={14} />}
                </Box>

                {!hasSearchedPlaces && (
                  <List dense disablePadding>
                    <ListItemButton onClick={handleTriggerPlaceSearch}>
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <PlaceIcon color="success" fontSize="small" />
                      </ListItemIcon>
                      <ListItemText
                        primary={`「${trimmedInput}」の駅・場所を検索`}
                        secondary="スポット以外の駅名・地名から周辺を探すときに選択"
                        slotProps={{
                          primary: { noWrap: true, sx: { fontSize: 14, fontWeight: 600 } },
                          secondary: { noWrap: true, sx: { fontSize: 12 } },
                        }}
                      />
                    </ListItemButton>
                  </List>
                )}

                {hasSearchedPlaces && isSearchingPlaces && (
                  <Box sx={{ px: 2, py: 1.25 }}>
                    <Typography variant="body2" color="text.secondary">
                      駅・場所を検索しています...
                    </Typography>
                  </Box>
                )}

                {hasSearchedPlaces && !isSearchingPlaces && placeSuggestions.length === 0 && (
                  <Box sx={{ px: 2, py: 1.25 }}>
                    <Typography variant="body2" color="text.secondary">
                      「{trimmedInput}」に一致する駅・場所が見つかりませんでした。
                    </Typography>
                  </Box>
                )}

                {hasSearchedPlaces && !isSearchingPlaces && placeSuggestions.length > 0 && (
                  <>
                    <List dense disablePadding>
                      {placeSuggestions.map((place) => (
                        <ListItemButton
                          key={place.id}
                          onClick={() => {
                            setDropdownOpen(false);
                            setInputText('');
                            onChangeKeyword('');
                            onSelectPlace(place);
                          }}
                        >
                          <ListItemIcon sx={{ minWidth: 36 }}>
                            <PlaceIcon color="success" fontSize="small" />
                          </ListItemIcon>
                          <ListItemText
                            primary={place.label}
                            secondary={place.subLabel}
                            slotProps={{
                              primary: { noWrap: true, sx: { fontSize: 14 } },
                              secondary: { noWrap: true, sx: { fontSize: 12 } },
                            }}
                          />
                        </ListItemButton>
                      ))}
                    </List>
                    <Box sx={{ px: 2, pb: 0.75 }}>
                      <Typography variant="caption" color="text.disabled">
                        {activeProvider === 'geoapify'
                          ? 'Powered by Geoapify / © OpenStreetMap contributors'
                          : (fallbackNotice ?? '住所検索モード（国土地理院）')}
                      </Typography>
                    </Box>
                  </>
                )}
              </>
            )}
          </Paper>
        )}

        {/* 2段目: クイックフィルタチップ（スマホは横スクロール、PCは幅制限を外し見切れなく表示） */}
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          className="hide-scrollbar"
          sx={{
            mt: 1,
            pb: 0.5,
            width: { xs: '100%', sm: 'fit-content' },
            maxWidth: '100%',
            flexWrap: { xs: 'nowrap', sm: 'wrap' },
            overflowX: { xs: 'auto', sm: 'visible' },
            pointerEvents: { xs: 'auto', sm: 'none' },
          }}
        >
          <Chip
            size="small"
            icon={isLocating ? <CircularProgress size={14} /> : <MyLocationIcon />}
            label={
              filter.origin?.type === 'current'
                ? '現在地周辺'
                : filter.origin?.type === 'place'
                  ? `${filter.origin.label}周辺`
                  : '現在地周辺'
            }
            color={filter.origin ? 'primary' : 'default'}
            variant={filter.origin ? 'filled' : 'outlined'}
            onClick={filter.origin ? onClearOrigin : onRequestCurrentLocation}
            onDelete={filter.origin ? onClearOrigin : undefined}
            sx={{
              bgcolor: filter.origin ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<MovieIcon />}
            label={
              filter.selectedWorkIds.length > 0
                ? `作品 (${filter.selectedWorkIds.length})`
                : '作品で絞る'
            }
            color={filter.selectedWorkIds.length > 0 ? 'primary' : 'default'}
            variant={filter.selectedWorkIds.length > 0 ? 'filled' : 'outlined'}
            onClick={onOpenFilterSheet}
            sx={{
              bgcolor: filter.selectedWorkIds.length > 0 ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<CategoryIcon />}
            label={
              filter.selectedCategories.length === 1
                ? (filter.selectedCategories[0] ?? 'カテゴリで絞る')
                : filter.selectedCategories.length > 1
                  ? `カテゴリ (${filter.selectedCategories.length})`
                  : 'カテゴリで絞る'
            }
            color={filter.selectedCategories.length > 0 ? 'primary' : 'default'}
            variant={filter.selectedCategories.length > 0 ? 'filled' : 'outlined'}
            onClick={onOpenFilterSheet}
            sx={{
              bgcolor: filter.selectedCategories.length > 0 ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<HistoryIcon />}
            label={
              filter.yearRange
                ? `${filter.yearRange[0]}〜${filter.yearRange[1]}`
                : filter.selectedDecades.length > 0
                  ? filter.selectedDecades.join('・')
                  : '時期で絞る'
            }
            color={filter.yearRange || filter.selectedDecades.length > 0 ? 'primary' : 'default'}
            variant={filter.yearRange || filter.selectedDecades.length > 0 ? 'filled' : 'outlined'}
            onClick={onOpenFilterSheet}
            sx={{
              bgcolor:
                filter.yearRange || filter.selectedDecades.length > 0
                  ? undefined
                  : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<DirectionsTransitIcon />}
            label={
              isTransitOnlyActive ? (activeTransitPreset?.shortLabel ?? '交通機関') : '交通機関'
            }
            color={isTransitOnlyActive ? 'primary' : 'default'}
            variant={isTransitOnlyActive ? 'filled' : 'outlined'}
            onClick={onToggleTransitOnly}
            sx={{
              bgcolor: isTransitOnlyActive ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<DirectionsCarIcon />}
            label={isCarOnlyActive ? (activeCarPreset?.shortLabel ?? '車向け') : '車向け'}
            color={isCarOnlyActive ? 'primary' : 'default'}
            variant={isCarOnlyActive ? 'filled' : 'outlined'}
            onClick={onToggleCarOnly}
            sx={{
              bgcolor: isCarOnlyActive ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<StoreMallDirectoryIcon />}
            label="閉業・解体も含む"
            color={filter.includeClosedSpots ? 'primary' : 'default'}
            variant={filter.includeClosedSpots ? 'filled' : 'outlined'}
            onClick={onToggleIncludeClosed}
            sx={{
              bgcolor: filter.includeClosedSpots ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
          <Chip
            size="small"
            icon={<GroupsIcon />}
            label="本人出演以外も含む"
            color={filter.includeNonYuiSpots ? 'primary' : 'default'}
            variant={filter.includeNonYuiSpots ? 'filled' : 'outlined'}
            onClick={onToggleIncludeNonYui}
            sx={{
              bgcolor: filter.includeNonYuiSpots ? undefined : 'background.paper',
              boxShadow: 1,
              pointerEvents: 'auto',
              flexShrink: 0,
            }}
          />
        </Stack>

        {/* 基準地点（現在地またはキーワード場所）設定時は検索半径をワンタップで変更可能にする */}
        {filter.origin && (
          <Stack
            direction="row"
            spacing={0.75}
            useFlexGap
            className="hide-scrollbar"
            sx={{
              mt: 0.75,
              pb: 0.25,
              width: { xs: '100%', sm: 'fit-content' },
              maxWidth: '100%',
              flexWrap: { xs: 'nowrap', sm: 'wrap' },
              overflowX: { xs: 'auto', sm: 'visible' },
              pointerEvents: { xs: 'auto', sm: 'none' },
            }}
          >
            {RADIUS_PRESET_METERS.map((preset) => {
              const selected = filter.radiusMeters === preset.value;

              return (
                <Chip
                  key={preset.label}
                  size="small"
                  label={preset.label}
                  color={selected ? 'secondary' : 'default'}
                  variant={selected ? 'filled' : 'outlined'}
                  onClick={() => onChangeRadius(preset.value)}
                  sx={{
                    bgcolor: selected ? undefined : 'background.paper',
                    boxShadow: 1,
                    pointerEvents: 'auto',
                    flexShrink: 0,
                  }}
                />
              );
            })}
          </Stack>
        )}
      </Box>
    </ClickAwayListener>
  );
}

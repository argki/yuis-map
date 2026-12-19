import ClearIcon from '@mui/icons-material/Clear';
import FilterListIcon from '@mui/icons-material/FilterList';
import HistoryIcon from '@mui/icons-material/History';
import LocationOnIcon from '@mui/icons-material/LocationOn';
import MovieIcon from '@mui/icons-material/Movie';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import PlaceIcon from '@mui/icons-material/Place';
import SearchIcon from '@mui/icons-material/Search';
import StorefrontIcon from '@mui/icons-material/Storefront';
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
import { useEffect, useMemo, useState } from 'react';
import type { CompiledSpot, CompiledWorkFacet } from '../../shared/types/spot-index.js';
import { tokenizeSearchQuery } from '../../shared/utils/search-normalize.js';
import {
  countActiveFilterGroups,
  type FilterState,
  RADIUS_PRESET_METERS,
} from '../filter/filterSpots.js';
import type {
  PlaceProviderKind,
  PlaceSearchProvider,
  PlaceSuggestion,
} from './placeSearchProvider.js';

interface SearchOverlayProps {
  readonly filter: FilterState;
  readonly works: readonly CompiledWorkFacet[];
  readonly allSpots: readonly CompiledSpot[];
  readonly placeSearchProvider: PlaceSearchProvider;
  readonly isLocating: boolean;
  readonly onChangeKeyword: (keyword: string) => void;
  readonly onSelectPlace: (place: PlaceSuggestion) => void;
  readonly onSelectSpotFromSearch: (spot: CompiledSpot) => void;
  readonly onToggleWorkQuick: (workId: string) => void;
  readonly onRequestCurrentLocation: () => void;
  readonly onClearOrigin: () => void;
  readonly onChangeRadius: (radiusMeters: number | null) => void;
  readonly onToggleOnlyVisitable: () => void;
  readonly onToggleClosedOnly: () => void;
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
  placeSearchProvider,
  isLocating,
  onChangeKeyword,
  onSelectPlace,
  onSelectSpotFromSearch,
  onToggleWorkQuick,
  onRequestCurrentLocation,
  onClearOrigin,
  onChangeRadius,
  onToggleOnlyVisitable,
  onToggleClosedOnly,
  onOpenFilterSheet,
  onPlaceProviderChange,
}: SearchOverlayProps) {
  const [inputText, setInputText] = useState(filter.keyword);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState<readonly PlaceSuggestion[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [activeProvider, setActiveProvider] = useState<PlaceProviderKind>('geoapify');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  // 外部（リセットボタン等）でフィルタの keyword が変わったとき入力欄へ同期する
  useEffect(() => {
    setInputText(filter.keyword);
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

  // 場所検索 API（Geoapify / 国土地理院フォールバック）は 350ms デバウンス＋AbortController で無駄な通信を抑止する
  useEffect(() => {
    const trimmed = inputText.trim();
    if (!dropdownOpen || trimmed.length < 2) {
      setPlaceSuggestions([]);
      setIsSearchingPlaces(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsSearchingPlaces(true);
      placeSearchProvider
        .search(trimmed, controller.signal)
        .then((res) => {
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
          setIsSearchingPlaces(false);
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [inputText, dropdownOpen, placeSearchProvider, onPlaceProviderChange]);

  // ローカル登録済みの作品候補・スポット候補を複数語 AND 条件で即時抽出する
  const localMatches = useMemo(() => {
    const tokens = tokenizeSearchQuery(inputText);
    if (tokens.length === 0) {
      return { matchedWorks: [] as CompiledWorkFacet[], matchedSpots: [] as CompiledSpot[] };
    }
    const matchedWorks = works
      .filter((w) => tokens.every((token) => w.searchText.includes(token)))
      .slice(0, 3);
    const matchedSpots = allSpots
      .filter((s) => tokens.every((token) => s.searchText.includes(token)))
      .slice(0, 5);
    return { matchedWorks, matchedSpots };
  }, [inputText, works, allSpots]);

  const activeFilterCount = countActiveFilterGroups(filter);
  const isClosedOnlyActive =
    filter.selectedStatuses.length === 3 &&
    filter.selectedStatuses.includes('閉店') &&
    filter.selectedStatuses.includes('閉業') &&
    filter.selectedStatuses.includes('解体・現存せず');

  const showDropdown =
    dropdownOpen &&
    inputText.trim().length > 0 &&
    (isSearchingPlaces ||
      placeSuggestions.length > 0 ||
      localMatches.matchedWorks.length > 0 ||
      localMatches.matchedSpots.length > 0);

  return (
    <ClickAwayListener onClickAway={() => setDropdownOpen(false)}>
      <Box
        sx={{
          position: 'fixed',
          top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          left: { xs: 12, sm: 16 },
          right: { xs: 12, sm: 'auto' },
          width: { sm: 420 },
          zIndex: 1100,
          pointerEvents: 'none',
        }}
      >
        {/* 1段目: Google マップ風の統合検索バー */}
        <Paper
          elevation={4}
          sx={{
            display: 'flex',
            alignItems: 'center',
            px: 1,
            py: 0.5,
            borderRadius: 999,
            pointerEvents: 'auto',
          }}
        >
          <SearchIcon color="action" sx={{ mx: 1 }} />
          <InputBase
            fullWidth
            value={inputText}
            onFocus={() => setDropdownOpen(true)}
            onChange={(event) => {
              setInputText(event.target.value);
              setDropdownOpen(true);
            }}
            placeholder="駅名・場所・ドラマ名・説明文を検索"
            inputProps={{ 'aria-label': '駅名・場所・ドラマ名・説明文を検索' }}
            sx={{ fontSize: 15 }}
          />
          {inputText.length > 0 && (
            <IconButton
              size="small"
              aria-label="検索語をクリア"
              onClick={() => {
                setInputText('');
                onChangeKeyword('');
                setPlaceSuggestions([]);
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

        {/* 入力中のサジェストドロップダウン（場所周辺検索・作品・ロケ地） */}
        {showDropdown && (
          <Paper
            elevation={6}
            sx={{
              mt: 1,
              maxHeight: '52dvh',
              overflowY: 'auto',
              borderRadius: 3,
              pointerEvents: 'auto',
            }}
          >
            {/* セクション1: 場所の周辺スポット検索 */}
            {(isSearchingPlaces || placeSuggestions.length > 0) && (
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
                    この場所の周辺スポットを表示
                  </Typography>
                  {isSearchingPlaces && <CircularProgress size={14} />}
                </Box>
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
                <Divider />
              </>
            )}

            {/* セクション2: 作品フィルタ候補 */}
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
                <Divider />
              </>
            )}

            {/* セクション3: 登録ロケ地スポット候補 */}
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
                        secondary={`${spot.status} ・ ${spot.appearances[0]?.workTitle ?? ''}`}
                        slotProps={{
                          primary: { noWrap: true, sx: { fontSize: 14 } },
                          secondary: { noWrap: true, sx: { fontSize: 12 } },
                        }}
                      />
                    </ListItemButton>
                  ))}
                </List>
              </>
            )}
          </Paper>
        )}

        {/* 2段目: 横スクロールクイックフィルタチップ（スマホ親指でワンタップ切替） */}
        <Stack
          direction="row"
          spacing={1}
          className="hide-scrollbar"
          sx={{
            mt: 1,
            overflowX: 'auto',
            pb: 0.5,
            pointerEvents: 'auto',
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
            sx={{ bgcolor: filter.origin ? undefined : 'background.paper', boxShadow: 1 }}
          />
          <Chip
            size="small"
            icon={<StorefrontIcon />}
            label="訪問候補のみ"
            color={filter.onlyVisitable ? 'primary' : 'default'}
            variant={filter.onlyVisitable ? 'filled' : 'outlined'}
            onClick={onToggleOnlyVisitable}
            sx={{ bgcolor: filter.onlyVisitable ? undefined : 'background.paper', boxShadow: 1 }}
          />
          <Chip
            size="small"
            icon={<StoreMallDirectoryIcon />}
            label="閉店・閉業・解体"
            color={isClosedOnlyActive ? 'primary' : 'default'}
            variant={isClosedOnlyActive ? 'filled' : 'outlined'}
            onClick={onToggleClosedOnly}
            sx={{ bgcolor: isClosedOnlyActive ? undefined : 'background.paper', boxShadow: 1 }}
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
            }}
          />
        </Stack>

        {/* 基準地点（現在地またはキーワード場所）設定時は検索半径をワンタップで変更可能にする */}
        {filter.origin && (
          <Stack
            direction="row"
            spacing={0.75}
            className="hide-scrollbar"
            sx={{
              mt: 0.75,
              overflowX: 'auto',
              pb: 0.25,
              pointerEvents: 'auto',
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
                  sx={{ bgcolor: selected ? undefined : 'background.paper', boxShadow: 1 }}
                />
              );
            })}
          </Stack>
        )}
      </Box>
    </ClickAwayListener>
  );
}

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseIcon from '@mui/icons-material/Close';
import DirectionsIcon from '@mui/icons-material/Directions';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import LaunchIcon from '@mui/icons-material/Launch';
import ListIcon from '@mui/icons-material/List';
import MapIcon from '@mui/icons-material/Map';
import MovieIcon from '@mui/icons-material/Movie';
import NearMeIcon from '@mui/icons-material/NearMe';
import PlaceIcon from '@mui/icons-material/Place';
import RestaurantIcon from '@mui/icons-material/Restaurant';
import ShareIcon from '@mui/icons-material/Share';
import TrainIcon from '@mui/icons-material/Train';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  Link,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  SwipeableDrawer,
  Tooltip,
  Typography,
} from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import {
  type BusinessStatus,
  formatNearestStationSummary,
  type SpotCategory,
} from '../../shared/schema/spot-schema.js';
import type { CompiledSpot, CompiledWorkFacet } from '../../shared/types/spot-index.js';
import { resolveSpotHoursBadge } from '../../shared/utils/opening-hours.js';
import { formatDistanceLabel } from '../../shared/utils/search-normalize.js';
import { getSeasonalVisualSpec, type SeasonalEvent } from '../../theme/seasonalTheme.js';
import { FilterPanel } from '../filter/FilterPanel.js';
import type { FilteredSpotItem, FilterState } from '../filter/filterSpots.js';
import { SeasonalGarlandBorder, SeasonalMiniIcon } from '../seasonal/SeasonalDecorations.js';
import {
  buildAppleMapsUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSpotLink,
  isAppleMobileDevice,
} from './externalMapLinks.js';
import type { SpotTourNavigation } from './nearestSpot.js';
import { getStandaloneSpotDescription } from './spotDescription.js';

export type SheetMode = 'closed' | 'spot' | 'list' | 'cluster' | 'filter';

interface SpotBottomSheetProps {
  readonly mode: SheetMode;
  readonly selectedSpotItem: FilteredSpotItem | null;
  readonly spotTourNavigation: SpotTourNavigation | null;
  readonly filteredItems: readonly FilteredSpotItem[];
  readonly clusterItems: readonly FilteredSpotItem[];
  readonly filter: FilterState;
  readonly works: readonly CompiledWorkFacet[];
  readonly minYear: number;
  readonly maxYear: number;
  readonly statusCounts: Readonly<Record<BusinessStatus, number>>;
  readonly categoryCounts: Readonly<Record<SpotCategory, number>>;
  readonly seasonalEvent?: SeasonalEvent;
  readonly onChangeMode: (mode: SheetMode) => void;
  readonly onSelectSpot: (spotId: string) => void;
  readonly onNavigateTourSpot: (spotId: string) => void;
  readonly onShareSpot: (spot: CompiledSpot) => void;
  readonly onSelectWorkFilter: (workId: string) => void;
  readonly onSelectCategoryFilter: (category: SpotCategory) => void;
  readonly onUpdateFilter: (updater: (prev: FilterState) => FilterState) => void;
  readonly onResetFilters: () => void;
  readonly onSheetHeightChange?: (heightPx: number) => void;
}

const LIST_PAGE_SIZE = 40;

/**
 * スマホ最優先の下部ボトムシート（MUI v9 SwipeableDrawer + 常設ピーキングバー）。
 * 閉じているときは地図全面を自由にドラッグ操作でき、スポット選択・一覧表示・詳細フィルタを
 * 片手スワイプで Google マップアプリのように切り替えられる。
 */
export function SpotBottomSheet({
  mode,
  selectedSpotItem,
  spotTourNavigation,
  filteredItems,
  clusterItems,
  filter,
  works,
  minYear,
  maxYear,
  statusCounts,
  categoryCounts,
  seasonalEvent = 'none',
  onChangeMode,
  onSelectSpot,
  onNavigateTourSpot,
  onShareSpot,
  onSelectWorkFilter,
  onSelectCategoryFilter,
  onUpdateFilter,
  onResetFilters,
  onSheetHeightChange,
}: SpotBottomSheetProps) {
  const sheetPaperRef = useRef<HTMLDivElement | null>(null);
  // リスト種別や件数が変わった際に自動でページネーションを初期化するキー付き状態
  const listScopeKey = `${mode}:${filteredItems.length}:${clusterItems.length}`;
  const [paginationState, setPaginationState] = useState<{
    readonly scopeKey: string;
    readonly count: number;
  }>({ scopeKey: listScopeKey, count: LIST_PAGE_SIZE });

  const visibleListCount =
    paginationState.scopeKey === listScopeKey ? paginationState.count : LIST_PAGE_SIZE;

  const isIosDevice = isAppleMobileDevice();
  const showAppleMapsButton = isIosDevice;
  const isOpen = mode !== 'closed';

  // ボトムシートの実測高さを地図側へ通知し、順送り時・選択時に可視領域の中心へピンを合わせられるようにする
  useEffect(() => {
    if (!onSheetHeightChange) {
      return;
    }
    if (!isOpen) {
      onSheetHeightChange(0);
      return;
    }

    const reportHeight = () => {
      const el = sheetPaperRef.current;
      if (!el) {
        return;
      }
      onSheetHeightChange(Math.round(el.getBoundingClientRect().height));
    };

    const frameId = requestAnimationFrame(reportHeight);
    const el = sheetPaperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => {
        cancelAnimationFrame(frameId);
      };
    }

    const observer = new ResizeObserver(reportHeight);
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, [isOpen, onSheetHeightChange]);
  const activeListItems = mode === 'cluster' ? clusterItems : filteredItems;
  const visibleItems = activeListItems.slice(0, visibleListCount);

  const summaryTitle = filter.origin
    ? `${filter.origin.label}周辺${filter.radiusMeters ? ` (${formatDistanceLabel(filter.radiusMeters)}以内)` : ''}：${filteredItems.length}件`
    : `Yui's Map 聖地スポット：${filteredItems.length}件`;

  const renderSpotDetail = (item: FilteredSpotItem) => {
    const { spot, distanceMeters } = item;
    const hoursBadge = resolveSpotHoursBadge(spot);
    const standaloneDescription = getStandaloneSpotDescription(spot);
    const googleMapsLink = buildGoogleMapsSpotLink(spot, { isIos: isIosDevice });
    const googleDirectionsUrl = buildGoogleMapsDirectionsUrl(spot.lat, spot.lng, {
      isIos: isIosDevice,
    });
    const appleMapsUrl = buildAppleMapsUrl(spot.lat, spot.lng, spot.name);
    const googleLinkProps = googleMapsLink.opensDirectlyInApp
      ? {}
      : { target: '_blank' as const, rel: 'noopener noreferrer' };

    return (
      <Stack spacing={2} sx={{ pb: 2 }}>
        {/* ヘッダ: スポット名・営業状態・カテゴリ・距離 */}
        <Box>
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
              {spot.name}
            </Typography>
            <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0, alignItems: 'center' }}>
              <Tooltip title="このスポットを共有">
                <IconButton
                  size="small"
                  aria-label="このスポットを共有"
                  onClick={() => onShareSpot(spot)}
                >
                  <ShareIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <IconButton
                size="small"
                aria-label="スポット概要を閉じる"
                onClick={() => onChangeMode('closed')}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>
          </Stack>

          <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap', mt: 1 }}>
            {/* 長い営業時間表記（曜日別・中休みあり等）が1行省略で見切れないよう複数行折り返しを許可する */}
            <Chip
              size="small"
              label={hoursBadge.label}
              color={hoursBadge.color}
              variant={hoursBadge.variant}
              title={hoursBadge.ariaLabel}
              aria-label={hoursBadge.ariaLabel}
              sx={{
                height: 'auto',
                minHeight: 24,
                maxWidth: '100%',
                '& .MuiChip-label': {
                  display: 'block',
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                  py: 0.375,
                  lineHeight: 1.35,
                },
              }}
            />
            <Chip
              size="small"
              label={spot.category}
              variant="outlined"
              onClick={() => onSelectCategoryFilter(spot.category)}
            />
            {!spot.yuiAppeared && (
              <Chip size="small" label="作品関連（本人未出演）" variant="outlined" />
            )}
            {distanceMeters !== null && (
              <Chip
                size="small"
                icon={<PlaceIcon />}
                label={`${filter.origin?.label ?? '基準地点'}から${formatDistanceLabel(distanceMeters)}`}
                color="primary"
                variant="outlined"
              />
            )}
          </Stack>

          {(spot.address || spot.prefecture) && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {spot.address ?? `${spot.prefecture ?? ''}${spot.city ?? ''}`}
            </Typography>
          )}

          {spot.nearestStation && (
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', mt: 0.75 }}>
              <TrainIcon fontSize="small" color="action" />
              <Typography variant="body2" color="text.secondary">
                最寄り駅：{formatNearestStationSummary(spot.nearestStation)}
              </Typography>
            </Stack>
          )}
        </Box>

        {/* 閉業・解体・立入注意等の補足メモがある場合は分かりやすく強調 */}
        {spot.statusMemo && (
          <Alert
            severity={
              spot.status === '閉業' || spot.status === '解体・現存せず' ? 'warning' : 'info'
            }
            sx={{ py: 0.5 }}
          >
            {spot.statusMemo}
          </Alert>
        )}

        {/* 営業状況が特定できていない場合は訪問前の事前確認を促す補足を明示する */}
        {spot.status === '不明' && (
          <Alert severity="info" sx={{ py: 0.5 }}>
            現在の営業状況は未確認です。訪問前に Google
            マップや公式サイト等で最新状況をご確認ください。
          </Alert>
        )}

        {/* スマホ標準地図アプリ連携ボタン群 */}
        <Box>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            <Button
              component="a"
              href={googleMapsLink.url}
              {...googleLinkProps}
              variant="contained"
              startIcon={<MapIcon />}
              sx={{ flex: '1 1 140px', whiteSpace: 'nowrap' }}
            >
              Google マップ
            </Button>
            <Button
              component="a"
              href={googleDirectionsUrl}
              {...googleLinkProps}
              variant="outlined"
              startIcon={<DirectionsIcon />}
              sx={{ flex: '1 1 120px', whiteSpace: 'nowrap' }}
            >
              ルート案内
            </Button>
            {showAppleMapsButton && (
              <Button
                component="a"
                href={appleMapsUrl}
                variant="outlined"
                color="inherit"
                startIcon={<LaunchIcon />}
                sx={{ flex: '1 1 140px', whiteSpace: 'nowrap' }}
              >
                Apple マップ
              </Button>
            )}
          </Stack>
          <Stack
            direction="row"
            spacing={1.5}
            useFlexGap
            sx={{ mt: 0.75, flexWrap: 'wrap', alignItems: 'center' }}
          >
            <Link
              href={googleMapsLink.fallbackUrl}
              {...googleLinkProps}
              variant="caption"
              color="text.secondary"
              underline="hover"
            >
              {googleMapsLink.mode === 'place-search'
                ? '場所がずれる場合は正確な座標ピンで開く'
                : 'スポット名で Google マップ検索（営業時間・口コミ等）'}
            </Link>
            {googleMapsLink.opensDirectlyInApp && (
              <Link
                href={googleMapsLink.webUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="caption"
                color="text.secondary"
                underline="hover"
              >
                Web版で開く
              </Link>
            )}
          </Stack>
        </Box>

        {/* 登場作品シーンとは独立した施設概要がある場合のみ「スポット概要」を表示し重複を防ぐ */}
        {standaloneDescription && (
          <>
            <Divider />
            <Box>
              <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 700 }}>
                スポット概要
              </Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>
                {standaloneDescription}
              </Typography>
            </Box>
          </>
        )}

        <Divider />

        {/* 登場作品一覧（タップで同作品フィルタへ即絞り込み） */}
        <Box>
          <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 700 }}>
            登場作品（{spot.appearances.length}件）
          </Typography>
          <Stack spacing={1}>
            {spot.appearances.map((app) => (
              <Paper
                key={`${app.workId ?? app.workTitle}:${app.scene ?? ''}`}
                variant="outlined"
                sx={{ p: 1.25, borderRadius: 2 }}
              >
                <Stack
                  direction="row"
                  spacing={0.75}
                  useFlexGap
                  sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <Chip
                    size="small"
                    icon={<MovieIcon />}
                    label={app.workTitle}
                    color="primary"
                    variant="outlined"
                    onClick={
                      app.workId
                        ? () => {
                            onSelectWorkFilter(app.workId ?? '');
                          }
                        : undefined
                    }
                  />
                  {app.periodLabel && (
                    <Typography variant="caption" color="text.secondary">
                      {app.periodLabel}
                    </Typography>
                  )}
                  <Typography variant="caption" color="text.secondary">
                    {app.workCategory}
                  </Typography>
                </Stack>
                {app.scene && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                    {app.scene}
                  </Typography>
                )}
              </Paper>
            ))}
          </Stack>
        </Box>

        {/* 飲食・訪問メモ（食べた可能性のあるメニュー・店員談・座席やサイン等のエピソード） */}
        {spot.gourmetMemo &&
          (spot.gourmetMemo.menus.length > 0 || spot.gourmetMemo.episodes.length > 0) && (
            <>
              <Divider />
              <Box>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 1 }}>
                  <RestaurantIcon fontSize="small" color="primary" />
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    メニュー・お店エピソード
                  </Typography>
                </Stack>
                <Stack spacing={1.25}>
                  {spot.gourmetMemo.menus.length > 0 && (
                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}
                      >
                        食べた可能性のあるメニュー
                      </Typography>
                      <Stack spacing={0.75}>
                        {spot.gourmetMemo.menus.map((menu) => (
                          <Paper
                            key={menu.name}
                            variant="outlined"
                            sx={{ px: 1.25, py: 0.75, borderRadius: 1.5 }}
                          >
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              {menu.name}
                            </Typography>
                            {menu.note && (
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                sx={{ display: 'block', mt: 0.25, lineHeight: 1.5 }}
                              >
                                {menu.note}
                              </Typography>
                            )}
                          </Paper>
                        ))}
                      </Stack>
                    </Box>
                  )}

                  {spot.gourmetMemo.episodes.length > 0 && (
                    <Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}
                      >
                        店員さん談・訪問エピソード
                      </Typography>
                      <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.25 }}>
                        {spot.gourmetMemo.episodes.map((episode) => (
                          <Typography
                            key={episode}
                            component="li"
                            variant="body2"
                            color="text.secondary"
                            sx={{ lineHeight: 1.6 }}
                          >
                            {episode}
                          </Typography>
                        ))}
                      </Stack>
                    </Box>
                  )}
                </Stack>
              </Box>
            </>
          )}

        {/* 出典情報 */}
        {spot.sources.length > 0 && (
          <>
            <Divider />
            <Box>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontWeight: 700, display: 'block' }}
              >
                データ出典
              </Typography>
              <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                {spot.sources.map((source) => (
                  <Box
                    key={`${source.sourceId}:${source.sourceName}:${source.referenceUrl ?? source.fetchedDate}`}
                  >
                    {source.referenceUrl ? (
                      <Link
                        href={source.referenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="caption"
                        underline="hover"
                      >
                        {source.sourceName}（参照ページを開く）
                      </Link>
                    ) : (
                      <Typography variant="caption" color="text.secondary">
                        {source.sourceName}
                      </Typography>
                    )}
                  </Box>
                ))}
              </Stack>
            </Box>
          </>
        )}
      </Stack>
    );
  };

  /** スポット詳細の下端に常時固定表示する近接スポット順送りナビゲーション */
  const renderSpotTourNavigationFooter = () => {
    if (!spotTourNavigation) {
      return null;
    }

    return (
      <Box
        sx={{
          flexShrink: 0,
          pt: 1,
          mt: 1,
          borderTop: 1,
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}
        >
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            <NearMeIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
              近くのスポットを順送り
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            {spotTourNavigation.currentIndex + 1} / {spotTourNavigation.totalCount}
          </Typography>
        </Stack>
        <Stack direction="row" spacing={1}>
          <Paper
            variant="outlined"
            sx={{
              flex: 1,
              minWidth: 0,
              borderRadius: 1.5,
              overflow: 'hidden',
              opacity: spotTourNavigation.prev ? 1 : 0.6,
            }}
          >
            <ListItemButton
              disabled={!spotTourNavigation.prev}
              onClick={() => {
                if (spotTourNavigation.prev) {
                  onNavigateTourSpot(spotTourNavigation.prev.spot.id);
                }
              }}
              aria-label={
                spotTourNavigation.prev
                  ? `前のスポット ${spotTourNavigation.prev.spot.name} へ移動`
                  : '前のスポットはありません'
              }
              sx={{ py: 0.75, px: 1, height: '100%' }}
            >
              <Stack direction="row" spacing={0.75} sx={{ width: '100%', alignItems: 'center' }}>
                <ArrowBackIcon color="action" fontSize="small" sx={{ flexShrink: 0 }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    noWrap
                    sx={{ display: 'block', lineHeight: 1.2 }}
                  >
                    {spotTourNavigation.prev
                      ? `前（${formatDistanceLabel(spotTourNavigation.prev.distanceMeters)}）`
                      : '前'}
                  </Typography>
                  <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                    {spotTourNavigation.prev ? spotTourNavigation.prev.spot.name : '先頭スポット'}
                  </Typography>
                </Box>
              </Stack>
            </ListItemButton>
          </Paper>
          <Paper
            variant="outlined"
            sx={{
              flex: 1,
              minWidth: 0,
              borderRadius: 1.5,
              overflow: 'hidden',
              opacity: spotTourNavigation.next ? 1 : 0.6,
            }}
          >
            <ListItemButton
              disabled={!spotTourNavigation.next}
              onClick={() => {
                if (spotTourNavigation.next) {
                  onNavigateTourSpot(spotTourNavigation.next.spot.id);
                }
              }}
              aria-label={
                spotTourNavigation.next
                  ? `次のスポット ${spotTourNavigation.next.spot.name} へ移動`
                  : '次のスポットはありません'
              }
              sx={{ py: 0.75, px: 1, height: '100%' }}
            >
              <Stack direction="row" spacing={0.75} sx={{ width: '100%', alignItems: 'center' }}>
                <Box sx={{ minWidth: 0, flex: 1, textAlign: 'right' }}>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    noWrap
                    sx={{ display: 'block', lineHeight: 1.2 }}
                  >
                    {spotTourNavigation.next
                      ? `次（${formatDistanceLabel(spotTourNavigation.next.distanceMeters)}）`
                      : '次'}
                  </Typography>
                  <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                    {spotTourNavigation.next ? spotTourNavigation.next.spot.name : '最終スポット'}
                  </Typography>
                </Box>
                <ArrowForwardIcon color="action" fontSize="small" sx={{ flexShrink: 0 }} />
              </Stack>
            </ListItemButton>
          </Paper>
        </Stack>
      </Box>
    );
  };

  const seasonalSpec = getSeasonalVisualSpec(seasonalEvent);

  return (
    <>
      {/* 画面下端の軽量ピーキングバー（閉じている間もヒット件数確認・ワンタップ展開が可能） */}
      {!isOpen && (
        <Paper
          elevation={6}
          onClick={() => onChangeMode('list')}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              onChangeMode('list');
            }
          }}
          sx={{
            position: 'fixed',
            bottom: 0,
            left: { xs: 0, sm: 16 },
            right: { xs: 0, sm: 'auto' },
            width: { sm: 420 },
            zIndex: 1050,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            px: 2,
            pt: 1,
            pb: 'calc(env(safe-area-inset-bottom, 0px) + 12px)',
            cursor: 'pointer',
            borderTop: seasonalSpec ? `1px solid ${seasonalSpec.borderAccent}` : undefined,
          }}
        >
          <SeasonalGarlandBorder event={seasonalEvent} />
          <Box
            sx={{
              width: 36,
              height: 4,
              bgcolor: 'divider',
              borderRadius: 999,
              mx: 'auto',
              mb: 1,
            }}
          />
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {seasonalSpec ? (
                <SeasonalMiniIcon event={seasonalEvent} size={22} />
              ) : (
                <ListIcon color="primary" fontSize="small" />
              )}
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {summaryTitle}
              </Typography>
            </Stack>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              <Typography variant="caption" color="primary" sx={{ fontWeight: 600 }}>
                一覧を見る
              </Typography>
              <ExpandLessIcon color="primary" fontSize="small" />
            </Stack>
          </Stack>
        </Paper>
      )}

      {/* スワイプ対応ボトムシート本体（スポット概要 / スポット一覧 / クラスタ一覧 / 詳細フィルタ） */}
      <SwipeableDrawer
        anchor="bottom"
        open={isOpen}
        onOpen={() => {
          if (mode === 'closed') {
            onChangeMode('list');
          }
        }}
        onClose={() => onChangeMode('closed')}
        disableSwipeToOpen
        slotProps={{
          paper: {
            ref: sheetPaperRef,
            sx: {
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              maxHeight: mode === 'spot' ? '68dvh' : '82dvh',
              maxWidth: { sm: 520 },
              mx: { sm: 'auto' },
              px: 2,
              pt: 1,
              pb: 'calc(env(safe-area-inset-bottom, 0px) + 12px)',
              borderTop: seasonalSpec ? `1px solid ${seasonalSpec.borderAccent}` : undefined,
            },
          },
        }}
      >
        <SeasonalGarlandBorder event={seasonalEvent} />
        {/* ドラッグハンドル */}
        <Box
          sx={{
            width: 40,
            height: 4,
            bgcolor: 'divider',
            borderRadius: 999,
            mx: 'auto',
            mb: 1.5,
            flexShrink: 0,
          }}
        />

        <Box sx={{ overflowY: 'auto', flex: 1, minHeight: 0, pb: mode === 'spot' ? 1 : 0 }}>
          {mode === 'spot' && selectedSpotItem && renderSpotDetail(selectedSpotItem)}

          {mode === 'filter' && (
            <>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}
              >
                <Typography variant="h6" sx={{ fontWeight: 700 }}>
                  詳細フィルタ
                </Typography>
                <IconButton
                  size="small"
                  aria-label="詳細フィルタを閉じる"
                  onClick={() => onChangeMode('closed')}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Stack>
              <FilterPanel
                filter={filter}
                works={works}
                minYear={minYear}
                maxYear={maxYear}
                statusCounts={statusCounts}
                categoryCounts={categoryCounts}
                hitCount={filteredItems.length}
                onUpdateFilter={onUpdateFilter}
                onResetFilters={onResetFilters}
                onApplyAndClose={() => onChangeMode('closed')}
              />
            </>
          )}

          {(mode === 'list' || mode === 'cluster') && (
            <>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                  {mode === 'cluster'
                    ? `この付近のスポット（${activeListItems.length}件）`
                    : summaryTitle}
                </Typography>
                <IconButton
                  size="small"
                  aria-label="一覧を閉じる"
                  onClick={() => onChangeMode('closed')}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Stack>

              {activeListItems.length === 0 ? (
                <Alert severity="info" sx={{ my: 2 }}>
                  条件に一致するスポットが見つかりませんでした。検索語やフィルタ条件を緩めてお試しください。
                </Alert>
              ) : (
                <>
                  <List dense disablePadding>
                    {visibleItems.map((item) => {
                      const itemBadge = resolveSpotHoursBadge(item.spot);

                      return (
                        <Box key={item.spot.id}>
                          <ListItemButton
                            onClick={() => onSelectSpot(item.spot.id)}
                            sx={{ px: 0.5, py: 1, borderRadius: 2 }}
                          >
                            <ListItemText
                              primary={
                                <Stack
                                  direction="row"
                                  spacing={1}
                                  sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                                >
                                  <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700 }}>
                                    {item.spot.name}
                                  </Typography>
                                  {item.distanceMeters !== null && (
                                    <Typography
                                      variant="caption"
                                      color="primary"
                                      sx={{ fontWeight: 700, flexShrink: 0 }}
                                    >
                                      {formatDistanceLabel(item.distanceMeters)}
                                    </Typography>
                                  )}
                                </Stack>
                              }
                              secondary={
                                <Stack spacing={0.5} sx={{ mt: 0.25 }}>
                                  <Stack
                                    direction="row"
                                    spacing={0.5}
                                    useFlexGap
                                    sx={{ flexWrap: 'wrap' }}
                                  >
                                    <Chip
                                      size="small"
                                      label={itemBadge.label}
                                      color={itemBadge.color}
                                      variant={itemBadge.variant}
                                      title={itemBadge.ariaLabel}
                                      sx={{
                                        height: 'auto',
                                        minHeight: 20,
                                        maxWidth: '100%',
                                        fontSize: 11,
                                        '& .MuiChip-label': {
                                          display: 'block',
                                          whiteSpace: 'normal',
                                          overflowWrap: 'anywhere',
                                          py: 0.25,
                                          lineHeight: 1.3,
                                        },
                                      }}
                                    />
                                    <Chip
                                      size="small"
                                      label={item.spot.appearances[0]?.workTitle ?? ''}
                                      variant="outlined"
                                      sx={{ height: 20, fontSize: 11 }}
                                    />
                                    {item.spot.appearances.length > 1 && (
                                      <Typography variant="caption" color="text.secondary">
                                        ほか{item.spot.appearances.length - 1}作品
                                      </Typography>
                                    )}
                                  </Stack>
                                  {item.spot.nearestStation && (
                                    <Stack
                                      direction="row"
                                      spacing={0.5}
                                      sx={{ alignItems: 'center' }}
                                    >
                                      <TrainIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
                                      <Typography variant="caption" color="text.secondary" noWrap>
                                        {formatNearestStationSummary(item.spot.nearestStation)}
                                      </Typography>
                                    </Stack>
                                  )}
                                  <Typography variant="caption" color="text.secondary" noWrap>
                                    {item.spot.description}
                                  </Typography>
                                </Stack>
                              }
                            />
                          </ListItemButton>
                          <Divider />
                        </Box>
                      );
                    })}
                  </List>

                  {/* 大量ヒット時も段階描画で DOM 数を抑えスマホでのスクロールを軽快に保つ */}
                  {visibleListCount < activeListItems.length && (
                    <Box sx={{ textAlign: 'center', py: 2 }}>
                      <Button
                        variant="outlined"
                        size="small"
                        onClick={() =>
                          setPaginationState({
                            scopeKey: listScopeKey,
                            count: visibleListCount + LIST_PAGE_SIZE,
                          })
                        }
                      >
                        さらに表示（残り {activeListItems.length - visibleListCount}件）
                      </Button>
                    </Box>
                  )}
                </>
              )}
            </>
          )}
        </Box>

        {/* スポット詳細表示中は順送りボタンをスクロールせず常に操作できるよう最下部に固定する */}
        {mode === 'spot' && selectedSpotItem && renderSpotTourNavigationFooter()}
      </SwipeableDrawer>
    </>
  );
}

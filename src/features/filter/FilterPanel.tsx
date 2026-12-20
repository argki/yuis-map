import RestartAltIcon from '@mui/icons-material/RestartAlt';
import {
  Autocomplete,
  Box,
  Button,
  Chip,
  Divider,
  Slider,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import {
  BUSINESS_STATUSES,
  type BusinessStatus,
  DECADE_BUCKETS,
  type DecadeBucket,
  getBusinessStatusLabel,
  SPOT_CATEGORIES,
  type SpotCategory,
} from '../../shared/schema/spot-schema.js';
import type { CompiledWorkFacet } from '../../shared/types/spot-index.js';
import {
  CAR_ACCESS_PRESETS,
  type FilterState,
  RADIUS_PRESET_METERS,
  TRANSIT_ACCESS_PRESETS,
} from './filterSpots.js';

interface FilterPanelProps {
  readonly filter: FilterState;
  readonly works: readonly CompiledWorkFacet[];
  readonly minYear: number;
  readonly maxYear: number;
  readonly statusCounts: Readonly<Record<BusinessStatus, number>>;
  readonly categoryCounts: Readonly<Record<SpotCategory, number>>;
  readonly hitCount: number;
  readonly onUpdateFilter: (updater: (prev: FilterState) => FilterState) => void;
  readonly onResetFilters: () => void;
  readonly onApplyAndClose: () => void;
}

/**
 * MUI v9 標準コンポーネントのみで構成した詳細フィルタパネル。
 * ドラマ・映画タイトル、時期（年代プリセット＋年範囲スライダー）、営業状態（開店中・閉店・閉業・解体等）、
 * 周辺検索半径をスマホ親指で直感的に組み合わせられる。
 */
export function FilterPanel({
  filter,
  works,
  minYear,
  maxYear,
  statusCounts,
  categoryCounts,
  hitCount,
  onUpdateFilter,
  onResetFilters,
  onApplyAndClose,
}: FilterPanelProps) {
  const selectedWorks = works.filter((work) => filter.selectedWorkIds.includes(work.id));
  const currentRange: [number, number] = filter.yearRange
    ? [filter.yearRange[0], filter.yearRange[1]]
    : [minYear, maxYear];

  const toggleCategory = (category: SpotCategory) => {
    onUpdateFilter((prev) => {
      const exists = prev.selectedCategories.includes(category);
      const nextCategories = exists
        ? prev.selectedCategories.filter((item) => item !== category)
        : [...prev.selectedCategories, category];
      return { ...prev, selectedCategories: nextCategories };
    });
  };

  const toggleDecade = (decade: DecadeBucket) => {
    onUpdateFilter((prev) => {
      const exists = prev.selectedDecades.includes(decade);
      const nextDecades = exists
        ? prev.selectedDecades.filter((item) => item !== decade)
        : [...prev.selectedDecades, decade];
      return { ...prev, selectedDecades: nextDecades };
    });
  };

  const toggleStatus = (status: BusinessStatus) => {
    onUpdateFilter((prev) => {
      const exists = prev.selectedStatuses.includes(status);
      const nextStatuses = exists
        ? prev.selectedStatuses.filter((item) => item !== status)
        : [...prev.selectedStatuses, status];
      const addingClosed = !exists && (status === '閉業' || status === '解体・現存せず');
      return {
        ...prev,
        selectedStatuses: nextStatuses,
        includeClosedSpots: addingClosed ? true : prev.includeClosedSpots,
      };
    });
  };

  return (
    <Stack spacing={2.5} sx={{ pb: 2 }}>
      {/* 1. 出演作品タイトル複数選択 */}
      <Box>
        <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 700 }}>
          出演作品・媒体（ドラマ・映画・TV・雑誌等）
        </Typography>
        <Autocomplete
          multiple
          size="small"
          options={works}
          value={selectedWorks}
          getOptionLabel={(option) =>
            `${option.title}（${option.periodLabel}・${option.spotCount}件）`
          }
          isOptionEqualToValue={(option, value) => option.id === value.id}
          onChange={(_event, newValue) => {
            onUpdateFilter((prev) => ({
              ...prev,
              selectedWorkIds: newValue.map((item) => item.id),
            }));
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              placeholder="作品名・番組名・雑誌名（例: 逃げ恥、旅色、ぴったんこ）で絞り込み"
            />
          )}
        />
      </Box>

      <Divider />

      {/* 1.5. 施設カテゴリフィルタ（飲食店・公園・商業施設など複数選択可能） */}
      <Box>
        <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 700 }}>
          カテゴリ（飲食店・公園など）
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {SPOT_CATEGORIES.map((category) => {
            const active = filter.selectedCategories.includes(category);
            const count = categoryCounts[category] ?? 0;
            return (
              <Chip
                key={category}
                size="small"
                label={`${category} (${count})`}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
                onClick={() => toggleCategory(category)}
              />
            );
          })}
        </Stack>
      </Box>

      <Divider />

      {/* 2. 時期フィルタ（年代プリセット + 年範囲スライダー） */}
      <Box>
        <Stack
          direction="row"
          sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            時期（放送・公開年）
          </Typography>
          <Typography variant="caption" color="primary" sx={{ fontWeight: 700 }}>
            {currentRange[0]}年 〜 {currentRange[1]}年
          </Typography>
        </Stack>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mb: 1.5 }}>
          {DECADE_BUCKETS.map((decade) => {
            const active = filter.selectedDecades.includes(decade);
            return (
              <Chip
                key={decade}
                size="small"
                label={decade}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
                onClick={() => toggleDecade(decade)}
              />
            );
          })}
        </Stack>
        <Box sx={{ px: 1 }}>
          <Slider
            size="small"
            min={minYear}
            max={maxYear}
            value={currentRange}
            valueLabelDisplay="auto"
            onChange={(_event, newValue) => {
              if (!Array.isArray(newValue) || newValue.length < 2) {
                return;
              }
              const nextMin = newValue[0] ?? minYear;
              const nextMax = newValue[1] ?? maxYear;
              const isFullRange = nextMin === minYear && nextMax === maxYear;
              onUpdateFilter((prev) => ({
                ...prev,
                yearRange: isFullRange ? null : [nextMin, nextMax],
              }));
            }}
          />
        </Box>
      </Box>

      <Divider />

      {/* 3. 存続・営業状況フィルタ（営業中・閉業・解体・常設施設等） */}
      <Box>
        <Stack
          direction="row"
          sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            存続・営業状況（営業中・閉業など）
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            <Typography variant="caption" color="text.secondary">
              閉業・解体も含む
            </Typography>
            <Switch
              size="small"
              checked={filter.includeClosedSpots}
              onChange={(_event, checked) => {
                onUpdateFilter((prev) => ({
                  ...prev,
                  includeClosedSpots: checked,
                  selectedStatuses: checked
                    ? prev.selectedStatuses
                    : prev.selectedStatuses.filter((s) => s !== '閉業' && s !== '解体・現存せず'),
                }));
              }}
            />
          </Stack>
        </Stack>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {BUSINESS_STATUSES.map((status) => {
            const active = filter.selectedStatuses.includes(status);
            const count = statusCounts[status] ?? 0;
            return (
              <Chip
                key={status}
                size="small"
                label={`${getBusinessStatusLabel(status)} (${count})`}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
                onClick={() => toggleStatus(status)}
              />
            );
          })}
        </Stack>
      </Box>

      <Divider />

      {/* 3.2. 本人出演シーン以外の表示切替（デフォルトは本人登場・訪問スポットのみ表示） */}
      <Box>
        <Stack
          direction="row"
          sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}
        >
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              本人出演シーン以外も含める
            </Typography>
            <Typography variant="caption" color="text.secondary">
              初期状態では新垣結衣さん本人の出演・訪問スポットのみ表示します。
            </Typography>
          </Box>
          <Switch
            size="small"
            checked={filter.includeNonYuiSpots}
            onChange={(_event, checked) => {
              onUpdateFilter((prev) => ({
                ...prev,
                includeNonYuiSpots: checked,
              }));
            }}
          />
        </Stack>
      </Box>

      <Divider />

      {/* 3.5. アクセスフィルタ（交通機関・車向け） */}
      <Box>
        <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 700 }}>
          アクセス（交通機関・車向け）
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          最寄り鉄道駅からの距離で絞り込みます（交通機関向けは駅徒歩圏のみを対象とし、本数の少ないバス依存スポットを除外します）。
        </Typography>
        <Stack spacing={1}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            <Chip
              size="small"
              label="指定なし"
              color={
                filter.minStationDistanceMeters === null && filter.maxStationDistanceMeters === null
                  ? 'primary'
                  : 'default'
              }
              variant={
                filter.minStationDistanceMeters === null && filter.maxStationDistanceMeters === null
                  ? 'filled'
                  : 'outlined'
              }
              onClick={() => {
                onUpdateFilter((prev) => ({
                  ...prev,
                  minStationDistanceMeters: null,
                  maxStationDistanceMeters: null,
                }));
              }}
            />
            {TRANSIT_ACCESS_PRESETS.map((preset) => {
              const active = filter.maxStationDistanceMeters === preset.value;
              return (
                <Chip
                  key={preset.label}
                  size="small"
                  label={preset.label}
                  color={active ? 'primary' : 'default'}
                  variant={active ? 'filled' : 'outlined'}
                  onClick={() => {
                    onUpdateFilter((prev) => ({
                      ...prev,
                      maxStationDistanceMeters: preset.value,
                      minStationDistanceMeters: null,
                    }));
                  }}
                />
              );
            })}
          </Stack>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {CAR_ACCESS_PRESETS.filter((preset) => preset.value !== null).map((preset) => {
              const active = filter.minStationDistanceMeters === preset.value;
              return (
                <Chip
                  key={preset.label}
                  size="small"
                  label={preset.label}
                  color={active ? 'primary' : 'default'}
                  variant={active ? 'filled' : 'outlined'}
                  onClick={() => {
                    onUpdateFilter((prev) => ({
                      ...prev,
                      minStationDistanceMeters: preset.value,
                      maxStationDistanceMeters: null,
                    }));
                  }}
                />
              );
            })}
          </Stack>
        </Stack>
      </Box>

      {/* 4. 周辺検索半径（現在地またはキーワード場所が選択されているとき） */}
      {filter.origin && (
        <>
          <Divider />
          <Box>
            <Typography variant="subtitle2" gutterBottom sx={{ fontWeight: 700 }}>
              {filter.origin.label} からの検索範囲
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {RADIUS_PRESET_METERS.map((preset) => {
                const selected = filter.radiusMeters === preset.value;
                return (
                  <Chip
                    key={preset.label}
                    size="small"
                    label={preset.label}
                    color={selected ? 'secondary' : 'default'}
                    variant={selected ? 'filled' : 'outlined'}
                    onClick={() => {
                      onUpdateFilter((prev) => ({
                        ...prev,
                        radiusMeters: preset.value,
                      }));
                    }}
                  />
                );
              })}
            </Stack>
          </Box>
        </>
      )}

      {/* アクションボタン */}
      <Stack direction="row" spacing={1.5} sx={{ pt: 1 }}>
        <Button
          variant="outlined"
          color="inherit"
          startIcon={<RestartAltIcon />}
          onClick={onResetFilters}
          fullWidth
        >
          条件をリセット
        </Button>
        <Button variant="contained" onClick={onApplyAndClose} fullWidth>
          {hitCount}件を表示
        </Button>
      </Stack>
    </Stack>
  );
}

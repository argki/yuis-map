import { describe, expect, it } from 'vitest';
import {
  formatOsmOpeningHoursToJapanese,
  resolveSpotHoursBadge,
} from '../../src/shared/utils/opening-hours.js';

describe('リアルタイム営業時間判定とチップ表示（opening-hours）', () => {
  it('OSM opening_hours を簡潔な日本語テキストへ整形できる', () => {
    expect(formatOsmOpeningHoursToJapanese('24/7')).toBe('24時間営業');
    expect(formatOsmOpeningHoursToJapanese('Mo-Su 11:00-21:00')).toBe('11:00〜21:00');
    expect(formatOsmOpeningHoursToJapanese('Mo-Fr 09:00-18:00; Sa,Su off')).toBe(
      '平日 09:00〜18:00 / 土日 休',
    );
  });

  it('営業時間内は緑（success・filled）、営業時間外はグレー（default・filled）で営業時間を表示する', () => {
    const spot = {
      status: '営業中' as const,
      openingHours: {
        osm: 'Mo-Su 11:00-21:00',
        displayText: '11:00〜21:00',
      },
    };

    // 12:30（営業時間内）→ ラベルは営業時間、色は緑
    const openBadge = resolveSpotHoursBadge(spot, new Date('2026-12-20T12:30:00'));
    expect(openBadge.label).toBe('11:00〜21:00');
    expect(openBadge.color).toBe('success');
    expect(openBadge.variant).toBe('filled');
    expect(openBadge.liveState).toBe('open');

    // 23:00（営業時間外）→ ラベルは営業時間、色はグレー（閉業の赤とは明確に区別）
    const closedBadge = resolveSpotHoursBadge(spot, new Date('2026-12-20T23:00:00'));
    expect(closedBadge.label).toBe('11:00〜21:00');
    expect(closedBadge.color).toBe('default');
    expect(closedBadge.variant).toBe('filled');
    expect(closedBadge.liveState).toBe('closed');
  });

  it('営業時間未登録の存続店舗および閉業・常設施設を分かりやすく表示する', () => {
    const unregistered = resolveSpotHoursBadge({ status: '営業中', openingHours: null });
    expect(unregistered.label).toBe('営業中（時間未登録）');
    expect(unregistered.color).toBe('success');
    expect(unregistered.variant).toBe('outlined');

    const permanentlyClosed = resolveSpotHoursBadge({ status: '閉業', openingHours: null });
    expect(permanentlyClosed.label).toBe('閉業');
    expect(permanentlyClosed.color).toBe('error');

    const permanent = resolveSpotHoursBadge({ status: '常設施設・屋外', openingHours: null });
    expect(permanent.label).toBe('常設施設・屋外');
    expect(permanent.color).toBe('primary');
  });
});

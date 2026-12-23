import { describe, expect, it } from 'vitest';
import {
  getChristmasGreetingMessage,
  getMsUntilNextJstMidnight,
  isChristmasEvent,
  parseSeasonalThemeOverride,
  resolveSeasonalEvent,
} from '../../src/theme/seasonalTheme.js';

describe('seasonalTheme（日本時間 JST 判定）', () => {
  it('12月23日 23:59:59 JST は通常表示になる', () => {
    const date = new Date('2026-12-23T14:59:59Z');
    expect(resolveSeasonalEvent(date)).toBe('none');
    expect(isChristmasEvent(resolveSeasonalEvent(date))).toBe(false);
  });

  it('12月24日 00:00:00 JST はクリスマスイブになる', () => {
    const date = new Date('2026-12-23T15:00:00Z');
    expect(resolveSeasonalEvent(date)).toBe('christmas-eve');
    expect(isChristmasEvent(resolveSeasonalEvent(date))).toBe(true);
    expect(getChristmasGreetingMessage('christmas-eve')).toContain('Christmas Eve');
  });

  it('12月24日 23:59:59 JST はクリスマスイブのままになる', () => {
    const date = new Date('2026-12-24T14:59:59Z');
    expect(resolveSeasonalEvent(date)).toBe('christmas-eve');
  });

  it('12月25日 00:00:00 JST はクリスマスになる', () => {
    const date = new Date('2026-12-24T15:00:00Z');
    expect(resolveSeasonalEvent(date)).toBe('christmas-day');
    expect(isChristmasEvent(resolveSeasonalEvent(date))).toBe(true);
    expect(getChristmasGreetingMessage('christmas-day')).toContain('Merry Christmas');
  });

  it('12月25日 23:59:59 JST はクリスマスのままになる', () => {
    const date = new Date('2026-12-25T14:59:59Z');
    expect(resolveSeasonalEvent(date)).toBe('christmas-day');
  });

  it('12月26日 00:00:00 JST は通常表示へ戻る', () => {
    const date = new Date('2026-12-25T15:00:00Z');
    expect(resolveSeasonalEvent(date)).toBe('none');
    expect(getChristmasGreetingMessage('none')).toBeNull();
  });

  it('クエリパラメータによるプレビュー指定を優先解釈する', () => {
    const normalDay = new Date('2026-06-01T00:00:00Z');
    const christmasDay = new Date('2026-12-25T03:00:00Z');

    expect(parseSeasonalThemeOverride('?theme=christmas')).toBe('christmas-day');
    expect(parseSeasonalThemeOverride('?theme=christmas-eve')).toBe('christmas-eve');
    expect(parseSeasonalThemeOverride('?theme=default')).toBe('none');
    expect(parseSeasonalThemeOverride('?theme=unknown')).toBeNull();

    expect(resolveSeasonalEvent(normalDay, '?theme=christmas')).toBe('christmas-day');
    expect(resolveSeasonalEvent(normalDay, '?theme=christmas-eve')).toBe('christmas-eve');
    expect(resolveSeasonalEvent(christmasDay, '?theme=default')).toBe('none');
    expect(resolveSeasonalEvent(christmasDay, '?theme=invalid')).toBe('christmas-day');
  });

  it('次の日本時間 00:00 までの待機ミリ秒を正しく算出する', () => {
    // 2026-12-23 23:59:00 JST -> 次の JST 00:00 まで約 60 秒（安全マージン +250ms）
    const date = new Date('2026-12-23T14:59:00Z');
    const waitMs = getMsUntilNextJstMidnight(date);
    expect(waitMs).toBe(60_250);
  });
});

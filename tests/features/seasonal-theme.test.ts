import { describe, expect, it } from 'vitest';
import {
  getChristmasGreetingMessage,
  getMsUntilNextJstMidnight,
  getSeasonalGreetingMessage,
  getSeasonalVisualSpec,
  isChristmasEvent,
  parseSeasonalThemeOverride,
  resolveSeasonalEvent,
} from '../../src/theme/seasonalTheme.js';

describe('seasonalTheme（日本時間 JST 判定）', () => {
  it('お正月（1/1〜1/3 JST）を判定する', () => {
    expect(resolveSeasonalEvent(new Date('2026-12-31T14:59:59Z'))).toBe('none');
    expect(resolveSeasonalEvent(new Date('2026-12-31T15:00:00Z'))).toBe('new-year');
    expect(resolveSeasonalEvent(new Date('2027-01-03T14:59:59Z'))).toBe('new-year');
    expect(resolveSeasonalEvent(new Date('2027-01-03T15:00:00Z'))).toBe('none');
    expect(getSeasonalGreetingMessage('new-year')).toContain('あけましておめでとう');
  });

  it('春・桜シーズン（3/25〜4/10 JST）を判定する', () => {
    expect(resolveSeasonalEvent(new Date('2026-03-24T14:59:59Z'))).toBe('none');
    expect(resolveSeasonalEvent(new Date('2026-03-24T15:00:00Z'))).toBe('sakura');
    expect(resolveSeasonalEvent(new Date('2026-04-10T14:59:59Z'))).toBe('sakura');
    expect(resolveSeasonalEvent(new Date('2026-04-10T15:00:00Z'))).toBe('none');
  });

  it('新垣結衣さん誕生日（6/11 JST）を判定する', () => {
    expect(resolveSeasonalEvent(new Date('2026-06-10T14:59:59Z'))).toBe('none');
    expect(resolveSeasonalEvent(new Date('2026-06-10T15:00:00Z'))).toBe('yui-birthday');
    expect(resolveSeasonalEvent(new Date('2026-06-11T14:59:59Z'))).toBe('yui-birthday');
    expect(resolveSeasonalEvent(new Date('2026-06-11T15:00:00Z'))).toBe('none');
    expect(getSeasonalGreetingMessage('yui-birthday')).toContain('Happy Birthday');
    expect(getSeasonalVisualSpec('yui-birthday')?.mapPalette.clusterSmall).toBe('#1e8291');
  });

  it('七夕（7/7 JST）を判定する', () => {
    expect(resolveSeasonalEvent(new Date('2026-07-06T14:59:59Z'))).toBe('none');
    expect(resolveSeasonalEvent(new Date('2026-07-06T15:00:00Z'))).toBe('tanabata');
    expect(resolveSeasonalEvent(new Date('2026-07-07T14:59:59Z'))).toBe('tanabata');
    expect(resolveSeasonalEvent(new Date('2026-07-07T15:00:00Z'))).toBe('none');
  });

  it('ハロウィン（10/29〜10/31 JST）を判定する', () => {
    expect(resolveSeasonalEvent(new Date('2026-10-28T14:59:59Z'))).toBe('none');
    expect(resolveSeasonalEvent(new Date('2026-10-28T15:00:00Z'))).toBe('halloween');
    expect(resolveSeasonalEvent(new Date('2026-10-31T14:59:59Z'))).toBe('halloween');
    expect(resolveSeasonalEvent(new Date('2026-10-31T15:00:00Z'))).toBe('none');
  });

  it('クリスマス期間（12/24〜12/25 JST）の境界時刻を正しく判定する', () => {
    expect(resolveSeasonalEvent(new Date('2026-12-23T14:59:59Z'))).toBe('none');
    expect(isChristmasEvent(resolveSeasonalEvent(new Date('2026-12-23T15:00:00Z')))).toBe(true);
    expect(resolveSeasonalEvent(new Date('2026-12-23T15:00:00Z'))).toBe('christmas-eve');
    expect(resolveSeasonalEvent(new Date('2026-12-24T14:59:59Z'))).toBe('christmas-eve');
    expect(getChristmasGreetingMessage('christmas-eve')).toContain('Christmas Eve');
    expect(resolveSeasonalEvent(new Date('2026-12-24T15:00:00Z'))).toBe('christmas-day');
    expect(resolveSeasonalEvent(new Date('2026-12-25T14:59:59Z'))).toBe('christmas-day');
    expect(getChristmasGreetingMessage('christmas-day')).toContain('Merry Christmas');
    expect(resolveSeasonalEvent(new Date('2026-12-25T15:00:00Z'))).toBe('none');
    expect(getChristmasGreetingMessage('none')).toBeNull();
  });

  it('クエリパラメータによるプレビュー指定を優先解釈する', () => {
    const normalDay = new Date('2026-08-01T00:00:00Z');
    const birthday = new Date('2026-06-11T03:00:00Z');

    expect(parseSeasonalThemeOverride('?theme=new-year')).toBe('new-year');
    expect(parseSeasonalThemeOverride('?theme=sakura')).toBe('sakura');
    expect(parseSeasonalThemeOverride('?theme=yui-birthday')).toBe('yui-birthday');
    expect(parseSeasonalThemeOverride('?theme=birthday')).toBe('yui-birthday');
    expect(parseSeasonalThemeOverride('?theme=tanabata')).toBe('tanabata');
    expect(parseSeasonalThemeOverride('?theme=halloween')).toBe('halloween');
    expect(parseSeasonalThemeOverride('?theme=christmas')).toBe('christmas-day');
    expect(parseSeasonalThemeOverride('?theme=christmas-eve')).toBe('christmas-eve');
    expect(parseSeasonalThemeOverride('?theme=default')).toBe('none');
    expect(parseSeasonalThemeOverride('?theme=unknown')).toBeNull();

    expect(resolveSeasonalEvent(normalDay, '?theme=new-year')).toBe('new-year');
    expect(resolveSeasonalEvent(normalDay, '?theme=yui-birthday')).toBe('yui-birthday');
    expect(resolveSeasonalEvent(birthday, '?theme=default')).toBe('none');
    expect(resolveSeasonalEvent(birthday, '?theme=invalid')).toBe('yui-birthday');
  });

  it('次の日本時間 00:00 までの待機ミリ秒を正しく算出する', () => {
    const date = new Date('2026-12-23T14:59:00Z');
    expect(getMsUntilNextJstMidnight(date)).toBe(60_250);
  });
});

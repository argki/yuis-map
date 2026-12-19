import { describe, expect, it } from 'vitest';
import { BUSINESS_STATUSES, getBusinessStatusLabel } from '../../src/shared/schema/spot-schema.js';

describe('getBusinessStatusLabel', () => {
  it('「不明」は画面上で意味が分かる「営業状況不明」に変換される', () => {
    expect(getBusinessStatusLabel('不明')).toBe('営業状況不明');
  });

  it('「不明」以外の営業状態はそのまま返却される', () => {
    for (const status of BUSINESS_STATUSES) {
      if (status === '不明') {
        continue;
      }
      expect(getBusinessStatusLabel(status)).toBe(status);
    }
  });
});

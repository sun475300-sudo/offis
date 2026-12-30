import { describe, expect, it } from 'vitest';
import { isPromo, promoReady, promoCount, promoShots } from '../video/Promo';
import { cut, timelineLength } from '../video/Storyboard';
import type { Source } from '../video/Recording';

describe('Offis local promo request', () => {
  it('requires a standalone explicit command, never an incidental mention', () => {
    for (const s of ['홍보영상', '홈페이지와 /홍보영상', '/홍보영상설명', '/홍보영상/추가', '@선우 /홍보영상']) expect(isPromo(s)).toBe(false);
    for (const s of [' /홍보영상 ', '/홍보영상\n요청', '/홍보영상 90초 홍보 영상']) expect(isPromo(s)).toBe(true);
  });
  it('uses an independent copy of approved captions, with no user content', () => {
    const a = promoShots(), b = promoShots();
    a[0].parts![0] = 'example';
    expect(b[0].parts![0]).not.toBe('example');
    expect(JSON.stringify(b)).not.toContain('/홍보영상');
  });
  it('preserves the requested chapter order and both timing profiles', () => {
    const a = promoShots();
    expect(a.map(s => s.id)).toEqual(['sc2','atc','lab','sky','drone','offis']);
    expect(a.map(s => s.seconds)).toEqual([12,12,12,12,12,20]);
    expect(timelineLength(a,true)).toBe(90);
    expect(timelineLength(cut(a,true),false)).toBe(15);
  });
  it('requires a movie for each of the five introductions, ignoring unrelated slots', () => {
    const items = new Map<number,{kind: Source}>();
    for (const i of [1,2,3,4,5]) items.set(i,{kind:'recording'});
    expect(promoReady(items)).toBe(false);
    items.set(0,{kind:'module'}); items.set(1,{kind:'demo'});
    expect(promoReady(items)).toBe(true);
    for (const kind of ['mock','still'] as const) {
      items.set(3,{kind});
      expect(promoCount(items)).toBe(4);
      expect(promoReady(items)).toBe(false);
    }
  });
});

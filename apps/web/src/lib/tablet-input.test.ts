import { describe, expect, test } from 'bun:test';
import {
  PALM_CONTACT_SIZE,
  PEN_TOUCH_GRACE_MS,
  PointerOwnership,
  coalescedPointerSamples,
  isPalmSizedContact,
  pointerKind,
  type PointerLike,
} from './tablet-input.ts';

function ptr(pointerId: number, pointerType: string, extra: Partial<PointerLike> = {}): PointerLike {
  return { pointerId, pointerType, width: 1, height: 1, ...extra };
}

const allow = { now: 1000, allowTouchInk: true };
const penOnly = { now: 1000, allowTouchInk: false };

describe('PointerOwnership — pen and palm', () => {
  test('a palm touch cannot join, move or end an active pen stroke', () => {
    const own = new PointerOwnership();
    const pen = ptr(1, 'pen');
    const palm = ptr(2, 'touch', { width: 120, height: 90 });

    expect(own.begin(pen, allow)).toBe('started');
    expect(own.owns(pen)).toBe(true);

    expect(own.canBegin(palm, allow)).toBe(false);
    expect(own.begin(palm, allow)).toBe(false);
    expect(own.owns(palm)).toBe(false);
    expect(own.end(palm)).toBe(false);
    expect(own.owns(pen)).toBe(true);
    expect(own.activePointerId).toBe(1);

    expect(own.end(pen)).toBe(true);
    expect(own.hasActive).toBe(false);
  });

  test('pen preempts an in-flight touch gesture', () => {
    const own = new PointerOwnership();
    const finger = ptr(10, 'touch');
    const pen = ptr(11, 'pen');

    expect(own.begin(finger, allow)).toBe('started');
    expect(own.begin(pen, allow)).toBe('replaced');
    expect(own.owns(finger)).toBe(false);
    expect(own.owns(pen)).toBe(true);
    expect(own.activePointerId).toBe(11);
  });

  test('touch is ignored while finger drawing is disabled', () => {
    const own = new PointerOwnership();
    expect(own.begin(ptr(1, 'touch'), penOnly)).toBe(false);
    expect(own.begin(ptr(2, 'mouse'), penOnly)).toBe('started');
  });

  test('pen-first grace window rejects touches shortly after any pen activity', () => {
    const own = new PointerOwnership();
    own.observe(ptr(1, 'pen'), 2000);
    const touch = ptr(2, 'touch');

    expect(own.begin(touch, { now: 2000 + PEN_TOUCH_GRACE_MS - 1, allowTouchInk: true })).toBe(false);
    expect(own.begin(touch, { now: 2000 + PEN_TOUCH_GRACE_MS, allowTouchInk: true })).toBe('started');
  });

  test('hover pen events keep the grace window alive', () => {
    const own = new PointerOwnership();
    own.observe(ptr(1, 'pen'), 100);
    own.observe(ptr(1, 'pen'), 500);
    expect(own.isPenRecent(1000)).toBe(true);
    expect(own.isPenRecent(500 + PEN_TOUCH_GRACE_MS)).toBe(false);
  });

  test('palm-sized touch contacts are rejected even when finger drawing is enabled', () => {
    const own = new PointerOwnership();
    const palmLike = ptr(3, 'touch', { width: PALM_CONTACT_SIZE, height: 10 });
    const normal = ptr(4, 'touch', { width: 18, height: 22 });

    expect(isPalmSizedContact(palmLike)).toBe(true);
    expect(isPalmSizedContact(normal)).toBe(false);
    expect(own.begin(palmLike, allow)).toBe(false);
    expect(own.begin(normal, allow)).toBe('started');
  });

  test('only one finger draws at a time and cancel clears ownership', () => {
    const own = new PointerOwnership();
    const a = ptr(1, 'touch');
    const b = ptr(2, 'touch');
    expect(own.begin(a, allow)).toBe('started');
    expect(own.begin(b, allow)).toBe(false);
    expect(own.end(b)).toBe(false);
    own.cancel();
    expect(own.hasActive).toBe(false);
    expect(own.begin(b, allow)).toBe('started');
  });

  test('pointerKind normalizes unknown pointer types to mouse', () => {
    expect(pointerKind('pen')).toBe('pen');
    expect(pointerKind('touch')).toBe('touch');
    expect(pointerKind('mouse')).toBe('mouse');
    expect(pointerKind(undefined)).toBe('mouse');
    expect(pointerKind('')).toBe('mouse');
  });
});

describe('coalescedPointerSamples', () => {
  test('returns coalesced samples when available', () => {
    const raw = ptr(1, 'pen');
    const samples = [ptr(1, 'pen', { clientX: 1 }), ptr(1, 'pen', { clientX: 2 }), ptr(1, 'pen', { clientX: 3 })];
    expect(coalescedPointerSamples(raw, () => samples)).toBe(samples);
  });

  test('falls back to the raw event when coalescing is missing or empty', () => {
    const raw = ptr(1, 'pen');
    expect(coalescedPointerSamples(raw)).toEqual([raw]);
    expect(coalescedPointerSamples(raw, () => [])).toEqual([raw]);
  });

  test('falls back to the raw event when the browser call throws', () => {
    const raw = ptr(1, 'pen');
    expect(coalescedPointerSamples(raw, () => {
      throw new Error('not trusted');
    })).toEqual([raw]);
  });
});

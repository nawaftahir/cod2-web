import { flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { parseEfx } from '@cod2-web/formats';
import {
  addOwnEffects,
  addStarterEffect,
  freeEffectId,
  ownEffects,
} from '../src/features/effects/ownEffects';

describe('own effects', () => {
  it('gives names the game allows and never takes one twice', () => {
    const taken = new Set(['fx/my_effects/big_boom.efx', 'fx/my_effects/big_boom_2.efx']);
    expect(freeEffectId('Big Boom!.efx', new Set())).toBe('my_effects/big_boom_');
    expect(freeEffectId('Big Boom.efx', taken)).toBe('my_effects/big_boom_3');
    expect(freeEffectId('.efx', new Set())).toBe('my_effects/effect');
  });

  it('starts from code the game reads without a message', () => {
    addStarterEffect();
    flush();
    const [[path, { text }]] = [...ownEffects()];
    const efx = parseEfx(text, path);
    expect(efx.failed).toBe(false);
    expect(efx.log).toEqual([]);
    expect(efx.elements.map((el) => el.type)).toEqual(['Particle', 'Light']);
  });

  it('gives files opened together their own names', () => {
    const opened = [1, 2].map(() => ({ name: 'smoke.efx', text: '' }));
    expect(addOwnEffects(opened)).toEqual(['my_effects/smoke', 'my_effects/smoke_2']);
  });
});

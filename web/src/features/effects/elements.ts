import type { EfxElement, EfxElementType } from '@cod2-web/formats';

/** Elements the preview can't play, and why. */
const NOT_PREVIEWED: Partial<Record<EfxElementType, string>> = {
  // FxHelper::CameraShake is empty in the 1.3 client: script earthquakes shake the camera instead
  CameraShake: 'The game reads this element but does nothing with it.',
  Cylinder: 'Not previewed: the viewer does not draw cylinders.',
  Flash: 'Not previewed: a flash over the whole screen of the game.',
};

export function previewNote(el: EfxElement): string | null {
  return NOT_PREVIEWED[el.type] ?? null;
}

export function isPreviewed(el: EfxElement): boolean {
  return !(el.type in NOT_PREVIEWED);
}

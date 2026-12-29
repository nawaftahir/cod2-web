import * as THREE from 'three';
import type { SceneUniforms } from '@cod2-web/renderer';
import type { LightingPreset, ShadingMode, SunSettings } from './types';

interface LightingConfig {
  readonly sunColor: readonly [number, number, number];
  readonly sunSpec: readonly [number, number, number];
  readonly probeRgb: readonly [number, number, number];
  readonly probeSun: number;
  readonly fullbright: boolean;
}

export const LIGHTING_CONFIGS: Record<LightingPreset, LightingConfig> = {
  studio: {
    sunColor: [1.15, 1.1, 1.02],
    sunSpec: [1.05, 1.0, 0.94],
    probeRgb: [0.46, 0.49, 0.54],
    probeSun: 1.0,
    fullbright: false,
  },
  sunlit: {
    sunColor: [1.38, 1.24, 1.04],
    sunSpec: [1.2, 1.12, 0.98],
    probeRgb: [0.36, 0.41, 0.49],
    probeSun: 1.0,
    fullbright: false,
  },
  neutral: {
    sunColor: [0.68, 0.68, 0.68],
    sunSpec: [0.5, 0.5, 0.5],
    probeRgb: [0.72, 0.72, 0.72],
    probeSun: 0.6,
    fullbright: false,
  },
  fullbright: {
    sunColor: [1, 1, 1],
    sunSpec: [0, 0, 0],
    probeRgb: [1, 1, 1],
    probeSun: 1.0,
    fullbright: true,
  },
};

export function applySun(uniforms: SceneUniforms, preset: LightingPreset, sun: SunSettings): void {
  const cfg = LIGHTING_CONFIGS[preset];
  const az = THREE.MathUtils.degToRad(sun.azimuth);
  const el = THREE.MathUtils.degToRad(sun.elevation);
  uniforms.sunDirection.value
    .set(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el))
    .normalize();
  uniforms.sunColor.value.set(...cfg.sunColor);
  uniforms.sunSpecular.value.set(...cfg.sunSpec);
  uniforms.specularColorScale.value = sun.specularScale;
  uniforms.fullbright.value = cfg.fullbright;
}

export function applyImageOverrides(
  uniforms: SceneUniforms,
  shading: ShadingMode,
  sun: SunSettings,
): void {
  uniforms.imageOverrides.value.set(
    shading === 'clay' ? 1 : sun.colorMapOverride,
    0,
    shading === 'flat-normals' ? 1 : sun.normalMapOverride,
    sun.specularMapOverride,
  );
}

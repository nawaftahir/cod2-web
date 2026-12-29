import * as THREE from 'three';
import {
  createLightmapWeights,
  GAME_TO_SCENE,
  MAX_DLIGHTS,
  type FxLight,
  type MarkWorld,
  type SceneUniforms,
} from '@cod2-web/renderer';
import type { ResourceTracker } from '../../lib/resourceTracker';
import { createRigMarkWorld, quadCorners, quadNormal, RIGS, type FxPose } from './rigs';
import type { EffectBackdrop, EffectRigPreset } from './types';

interface BackdropConfig {
  readonly clear: number;
  readonly surface: number;
  readonly ambient: number;
  readonly sun: readonly [number, number, number];
  /** Light on the decals, 0 to 255. */
  readonly marks: number;
}

const BACKDROPS: Record<EffectBackdrop, BackdropConfig> = {
  night: { clear: 0x0b0e14, surface: 0x343a45, ambient: 0.45, sun: [0.3, 0.32, 0.38], marks: 80 },
  studio: {
    clear: 0x3a3f48,
    surface: 0x767b84,
    ambient: 0.55,
    sun: [0.45, 0.45, 0.45],
    marks: 120,
  },
  day: { clear: 0x7f9bb8, surface: 0x8d8574, ambient: 0.55, sun: [0.75, 0.7, 0.58], marks: 150 },
};

const RIG_VERTEX = /* glsl */ `
varying vec3 vPos;
varying vec3 vNormalGame;
void main() {
  vPos = position;
  vNormalGame = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// The dynamic lights are the sum of light_point.hlsl, as the core's MATERIAL_FRAGMENT does it
const RIG_FRAGMENT = /* glsl */ `
#define MAX_DLIGHTS ${MAX_DLIGHTS}
uniform int dlightCount;
uniform vec4 dlightPositions[MAX_DLIGHTS];
uniform vec3 dlightColors[MAX_DLIGHTS];
uniform sampler2D dlightAttenuation;
uniform vec3 sunDirection;
uniform vec3 surfaceColor;
uniform vec3 clearColor;
uniform vec3 sunTint;
uniform float ambient;
uniform float gridAmount;
varying vec3 vPos;
varying vec3 vNormalGame;

float gridLine(vec2 p, float cell) {
  vec2 q = p / cell;
  vec2 d = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), vec2(1e-5));
  return 1.0 - min(min(d.x, d.y), 1.0);
}

void main() {
  vec3 N = normalize(vNormalGame);
  vec3 light = vec3(ambient) + sunTint * max(dot(N, sunDirection), 0.0);
  for (int i = 0; i < MAX_DLIGHTS; i++) {
    if (i >= dlightCount) break;
    vec3 delta = (dlightPositions[i].xyz - vPos) / dlightPositions[i].w;
    float dist = length(delta);
    vec3 falloff = texture2D(dlightAttenuation, vec2(clamp(dist, 0.0, 1.0), 0.5)).rgb;
    light += dlightColors[i] * max(0.0, dot(delta / max(dist, 1e-6), N)) * falloff;
  }
  vec3 a = abs(N);
  vec2 p = a.z > 0.5 ? vPos.xy : (a.x > 0.5 ? vPos.yz : vPos.xz);
  float grid = max(gridLine(p, 16.0) * 0.1, gridLine(p, 64.0) * 0.28) * gridAmount;
  vec3 color = surfaceColor * light + grid;
  gl_FragColor = vec4(mix(color, clearColor, smoothstep(420.0, 768.0, length(vPos.xy))), 1.0);
}`;

const HULL_COLOR = 0xf59e0b;
const MAX_LIGHT_SPHERES = 8;

function smallTexture(value: number, format: THREE.PixelFormat, channels: number) {
  const tex = new THREE.DataTexture(new Uint8Array(channels).fill(value), 1, 1, format);
  tex.needsUpdate = true;
  return tex;
}

/** The test surfaces and helpers around the effect. Everything in `group` is game space. */
export class RigStage {
  readonly group = new THREE.Group();
  markWorld: MarkWorld | null = null;

  private readonly surfaces = new THREE.Group();
  private readonly helpers = new THREE.Group();
  private readonly hull: THREE.LineSegments;
  private readonly axes = new THREE.AxesHelper(20);
  private readonly spheres: THREE.LineSegments<THREE.WireframeGeometry, THREE.LineBasicMaterial>[] =
    [];
  private readonly material: THREE.ShaderMaterial;
  private readonly markLight: THREE.DataTexture;
  private readonly lightmap: Record<string, THREE.IUniform>;
  private showLights = false;

  constructor(
    tracker: ResourceTracker,
    private readonly uniforms: SceneUniforms,
  ) {
    this.group.matrixAutoUpdate = false;
    this.group.matrix.copy(GAME_TO_SCENE);
    this.group.add(this.surfaces, this.helpers);

    this.material = tracker.track(
      new THREE.ShaderMaterial({
        vertexShader: RIG_VERTEX,
        fragmentShader: RIG_FRAGMENT,
        uniforms: {
          dlightCount: uniforms.dlightCount,
          dlightPositions: uniforms.dlightPositions,
          dlightColors: uniforms.dlightColors,
          dlightAttenuation: uniforms.dlightAttenuation,
          sunDirection: uniforms.sunDirection,
          surfaceColor: { value: new THREE.Color() },
          clearColor: { value: new THREE.Color() },
          sunTint: { value: new THREE.Vector3() },
          ambient: { value: 0 },
          gridAmount: { value: 1 },
        },
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      }),
    );

    // Decals are drawn lit by a lightmap: one flat texel each
    this.markLight = tracker.track(smallTexture(112, THREE.RGBAFormat, 4));
    const grey = this.markLight;
    this.lightmap = {
      lightmapR: { value: grey },
      lightmapG: { value: grey },
      lightmapB: { value: grey },
      lightmapSun: { value: tracker.track(smallTexture(255, THREE.RedFormat, 1)) },
      lightmapWeights: { value: tracker.track(createLightmapWeights()) },
    };

    // The standing player: 30 x 30 x 72
    const box = new THREE.BoxGeometry(30, 30, 72);
    this.hull = new THREE.LineSegments(
      tracker.track(new THREE.EdgesGeometry(box)),
      tracker.track(new THREE.LineBasicMaterial({ color: HULL_COLOR })),
    );
    box.dispose();
    this.hull.position.set(0, 72, 36);
    tracker.track(this.axes);

    const ball = new THREE.SphereGeometry(1, 16, 8);
    const wire = tracker.track(new THREE.WireframeGeometry(ball));
    ball.dispose();
    for (let i = 0; i < MAX_LIGHT_SPHERES; i++) {
      const material = tracker.track(
        new THREE.LineBasicMaterial({ transparent: true, opacity: 0.25, depthWrite: false }),
      );
      const sphere = new THREE.LineSegments(wire, material);
      sphere.visible = false;
      this.spheres.push(sphere);
    }
    this.helpers.add(this.hull, this.axes, ...this.spheres);
  }

  setRig(rig: EffectRigPreset): void {
    for (const mesh of this.surfaces.children) {
      if (mesh instanceof THREE.Mesh) mesh.geometry.dispose();
    }
    this.surfaces.clear();
    for (const quad of RIGS[rig].quads) {
      const n = quadNormal(quad).toArray();
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(quadCorners(quad), 3));
      geometry.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute([...n, ...n, ...n, ...n], 3),
      );
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      this.surfaces.add(new THREE.Mesh(geometry, this.material));
    }
    this.markWorld = createRigMarkWorld(RIGS[rig].quads, this.lightmap);
  }

  /** Returns the clear color. */
  setBackdrop(backdrop: EffectBackdrop): THREE.Color {
    const cfg = BACKDROPS[backdrop];
    const u = this.material.uniforms;
    // The game's shaders write display values, so these colors are not converted either
    u.surfaceColor.value.setHex(cfg.surface, THREE.LinearSRGBColorSpace);
    u.clearColor.value.setHex(cfg.clear, THREE.LinearSRGBColorSpace);
    u.sunTint.value.set(...cfg.sun);
    u.ambient.value = cfg.ambient;
    this.uniforms.sunColor.value.set(...cfg.sun);
    this.markLight.image.data?.fill(cfg.marks);
    this.markLight.needsUpdate = true;
    return u.clearColor.value;
  }

  setHelpers(show: { grid: boolean; player: boolean; lights: boolean }): void {
    this.material.uniforms.gridAmount.value = show.grid ? 1 : 0;
    this.hull.visible = show.player;
    this.showLights = show.lights;
  }

  setEmitter(pose: FxPose): void {
    const left = new THREE.Vector3().crossVectors(pose.up, pose.forward).normalize();
    const up = new THREE.Vector3().crossVectors(pose.forward, left);
    this.axes.position.copy(pose.origin);
    this.axes.setRotationFromMatrix(new THREE.Matrix4().makeBasis(pose.forward, left, up));
  }

  updateLights(lights: readonly FxLight[]): void {
    this.spheres.forEach((sphere, i) => {
      const light = lights[i];
      sphere.visible = this.showLights && light !== undefined && light.radius > 0;
      if (!sphere.visible) return;
      sphere.position.copy(light.position);
      sphere.scale.setScalar(light.radius);
      sphere.material.color.copy(light.color);
    });
  }

  /** The surface under a pointer ray, in game space. */
  pick(ray: THREE.Raycaster): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
    const hit = ray.intersectObjects(this.surfaces.children, false)[0];
    if (!hit?.face) return null;
    return { point: this.group.worldToLocal(hit.point.clone()), normal: hit.face.normal.clone() };
  }
}

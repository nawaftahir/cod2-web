import { createEffect, onSettled } from 'solid-js';
import * as THREE from 'three';
import { ResourceTracker } from '../../lib/resourceTracker';

export interface CubeFacesData {
  readonly width: number;
  readonly height: number;
  readonly faces: readonly Uint8Array[];
}

/**
 * Lazy-loaded Three.js 3D Sky Sphere / Cubemap viewer.
 * Renders on-demand (zero idle GPU usage) and disposes all GPU resources via ResourceTracker.
 */
export default function CubePreview3D(props: { data: CubeFacesData | null }) {
  let wrapEl: HTMLDivElement | undefined;
  let canvasEl: HTMLCanvasElement | undefined;

  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let cubeTex: THREE.CubeTexture | null = null;
  let yaw = 0;
  let pitch = 0;
  let fov = 72;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  const tracker = new ResourceTracker();

  const renderNow = () => {
    if (!renderer || !scene || !camera) return;
    const euler = new THREE.Euler(pitch, yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);
    renderer.render(scene, camera);
  };

  const applyFaces = (data: CubeFacesData | null) => {
    if (!scene) return;
    if (cubeTex) {
      tracker.untrack(cubeTex);
      cubeTex.dispose();
      cubeTex = null;
    }
    if (!data || data.faces.length !== 6) {
      scene.background = new THREE.Color(0x0b0d10);
      renderNow();
      return;
    }

    const faceTextures = data.faces.map((rgba) => {
      const tex = new THREE.DataTexture(rgba, data.width, data.height, THREE.RGBAFormat);
      tex.flipY = false;
      tex.needsUpdate = true;
      return tex;
    });
    const cube = new THREE.CubeTexture();
    // Three.js uploads DataTexture faces directly on CubeTexture; @types/three types images as HTMLImageElement[].
    cube.images = faceTextures;
    cube.format = THREE.RGBAFormat;
    cube.colorSpace = THREE.SRGBColorSpace;
    cube.minFilter = THREE.LinearFilter;
    cube.magFilter = THREE.LinearFilter;
    cube.generateMipmaps = false;
    cube.needsUpdate = true;

    cubeTex = tracker.track(cube);
    scene.background = cube;
    renderNow();
  };

  onSettled(() => {
    const wrap = wrapEl;
    const canvas = canvasEl;
    if (!wrap || !canvas) return undefined;

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0d10);
    camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);

    const resize = () => {
      if (!renderer || !camera) return;
      const w = Math.max(1, wrap.clientWidth);
      const h = Math.max(1, wrap.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderNow();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    applyFaces(props.data);

    return () => {
      ro.disconnect();
      tracker.dispose();
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer = null;
      scene = null;
      camera = null;
      cubeTex = null;
    };
  });

  createEffect(
    () => props.data,
    (data) => {
      applyFaces(data);
    },
    { defer: true },
  );

  return (
    <div
      ref={(el) => {
        wrapEl = el;
      }}
      onMouseDown={(e) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
      }}
      onMouseMove={(e) => {
        if (!dragging) return;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        yaw += dx * 0.0055;
        pitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, pitch + dy * 0.0055));
        renderNow();
      }}
      onMouseUp={() => {
        dragging = false;
      }}
      onMouseLeave={() => {
        dragging = false;
      }}
      onWheel={(e) => {
        e.preventDefault();
        fov = Math.max(30, Math.min(115, fov + (e.deltaY > 0 ? 4 : -4)));
        if (camera) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
          renderNow();
        }
      }}
      class="relative h-full w-full min-h-0 min-w-0 cursor-grab overflow-hidden active:cursor-grabbing"
    >
      <canvas
        ref={(el) => {
          canvasEl = el;
        }}
        class="block h-full w-full"
      />
      <div class="pointer-events-none absolute bottom-3 left-3 rounded bg-bg-0/80 px-2.5 py-1 text-[12px] text-text-1">
        Drag to look 360° · Wheel to change FOV
      </div>
    </div>
  );
}

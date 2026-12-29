import * as THREE from 'three';
import type { AnimatedModel } from '@cod2-web/renderer';
import type { ResourceTracker } from '../../lib/resourceTracker';
import type { ShadingMode } from './types';

/** Which surfaces of the model are drawn, and their wireframes. */
export class ModelSurfaces {
  private shading: ShadingMode = 'lit';
  private hidden: ReadonlySet<number> = new Set();
  private solo: number | null = null;

  private meshes: THREE.Mesh[] = [];
  /** By surface index of the body. Attachments are not in it, so solo and hide leave them alone. */
  private body: (THREE.Mesh | null)[] = [];
  private wires: { source: THREE.Mesh; overlay: THREE.Mesh }[] = [];

  /** Returns the detail textures that still load. */
  show(
    model: AnimatedModel,
    bodySurfaces: readonly boolean[],
    tracker: ResourceTracker,
  ): Promise<unknown>[] {
    const meshes: THREE.Mesh[] = [];
    const details = new Set<Promise<unknown>>();
    model.object.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      meshes.push(obj);
      if (obj.material instanceof THREE.Material) {
        const pending: unknown = obj.material.userData?.details;
        if (pending instanceof Promise) details.add(pending);
      }
    });
    this.meshes = meshes;

    let next = 0;
    this.body = bodySurfaces.map((drawn) => (drawn ? (meshes[next++] ?? null) : null));

    const wireMat = tracker.track(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        wireframe: true,
        transparent: true,
        opacity: 0.32,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    for (const mesh of meshes) {
      if (!(mesh instanceof THREE.SkinnedMesh)) continue;
      const overlay = new THREE.SkinnedMesh(mesh.geometry, wireMat);
      overlay.frustumCulled = false;
      overlay.renderOrder = mesh.renderOrder + 1;
      overlay.bind(mesh.skeleton, mesh.bindMatrix);
      model.object.add(overlay);
      this.wires.push({ source: mesh, overlay });
    }
    this.setShading(this.shading);
    this.setVisibility(this.hidden, this.solo);
    return [...details];
  }

  setShading(mode: ShadingMode): void {
    this.shading = mode;
    this.setWireframe(mode === 'wireframe');
    this.updateWires();
  }

  setVisibility(hidden: ReadonlySet<number>, solo: number | null): void {
    this.hidden = hidden;
    this.solo = solo;
    this.body.forEach((mesh, i) => {
      if (mesh) mesh.visible = solo !== null ? i === solo : !hidden.has(i);
    });
    this.updateWires();
  }

  /** The materials are shared, so they must not stay in wireframe. */
  clear(): void {
    this.setWireframe(false);
    this.meshes = [];
    this.body = [];
    this.wires = [];
  }

  private setWireframe(on: boolean): void {
    for (const { material } of this.meshes) {
      if (material instanceof THREE.ShaderMaterial) material.wireframe = on;
    }
  }

  private updateWires(): void {
    for (const { source, overlay } of this.wires) {
      overlay.visible = this.shading === 'lit-wire' && source.visible;
    }
  }
}

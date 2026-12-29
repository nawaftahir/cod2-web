import * as THREE from 'three';
import type { FxSystem } from '@cod2-web/renderer';

/** Draws a scene with its effects. Heat haze bends what is behind it, so it needs a picture of the rest first. */
export class HeatHazeRenderer {
  private copy: THREE.FramebufferTexture | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  render(scene: THREE.Scene, camera: THREE.Camera, sprites: FxSystem['sprites'] | undefined): void {
    if (!sprites?.distorted) {
      this.renderer.render(scene, camera);
      return;
    }
    sprites.mesh.visible = false;
    this.renderer.render(scene, camera);
    sprites.mesh.visible = true;
    sprites.drawFeathered(this.renderer, camera, null, this.copyFrame());
  }

  dispose(): void {
    this.copy?.dispose();
  }

  private copyFrame(): THREE.Texture {
    const { width, height } = this.renderer.domElement;
    if (this.copy?.image.width !== width || this.copy.image.height !== height) {
      this.copy?.dispose();
      this.copy = new THREE.FramebufferTexture(width, height);
      this.copy.minFilter = THREE.LinearFilter;
      this.copy.magFilter = THREE.LinearFilter;
    }
    this.renderer.copyFramebufferToTexture(this.copy);
    return this.copy;
  }
}

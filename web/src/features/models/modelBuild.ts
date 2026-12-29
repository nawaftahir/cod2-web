import {
  AlphaTest,
  BlendOp,
  CullFace,
  parseXAnim,
  type Material,
  type XAnim,
  type XModel,
} from '@cod2-web/formats';
import { AnimatedModel, type AssetManager, type ModelMaterials } from '@cod2-web/renderer';
import type { GameFileSystem } from '@cod2-web/vfs';
import type { AttachmentSpec } from './types';

export interface SurfaceDetail {
  readonly index: number;
  readonly materialName: string;
  readonly techniqueSet: string;
  readonly sortKey: number;
  readonly cullFace: string;
  readonly alphaTest: string;
  readonly blendOp: string;
  readonly depthWrite: boolean;
  readonly polygonOffset: number;
  readonly textures: readonly { readonly slot: string; readonly image: string }[];
}

/** A model ready to show, with what the panels say about it. */
export interface BuiltModel {
  readonly model: AnimatedModel;
  readonly xmodel: XModel;
  readonly surfaces: readonly SurfaceDetail[];
  /** Per material of the LOD: true when the body has a mesh for it. */
  readonly bodySurfaces: readonly boolean[];
  readonly bind: { readonly id: string; readonly anim: XAnim } | null;
}

const VIEWHANDS_DEFAULT_BINDS = [
  'viewmodel_kar98k_idle',
  'viewmodel_mp40_idle',
  'viewmodel_thompson_idle',
  'viewmodel_m1garand_idle',
  'viewmodel_colt45_idle',
];

function cullName(c: CullFace): string {
  if (c === CullFace.None) return 'Double-sided';
  if (c === CullFace.Front) return 'Front';
  return 'Back';
}

function alphaTestName(a: AlphaTest): string {
  if (a === AlphaTest.GreaterEqual128) return '>= 128';
  if (a === AlphaTest.Greater0) return '> 0';
  if (a === AlphaTest.Less128) return '< 128';
  return 'Off';
}

function blendOpName(op: BlendOp): string {
  switch (op) {
    case BlendOp.Disable:
      return 'Opaque';
    case BlendOp.Add:
      return 'Add / Blend';
    case BlendOp.Subtract:
      return 'Subtract';
    case BlendOp.RevSubtract:
      return 'RevSub';
    case BlendOp.Min:
      return 'Min';
    case BlendOp.Max:
      return 'Max';
    default:
      return 'Other';
  }
}

function describeSurface(m: Material | null, materialName: string, index: number): SurfaceDetail {
  return {
    index,
    materialName,
    techniqueSet: m?.techniqueSet || 'default',
    sortKey: m?.sortKey ?? 0,
    cullFace: m ? cullName(m.state.cullFace) : 'Back',
    alphaTest: m ? alphaTestName(m.state.alphaTest) : 'Off',
    blendOp: m ? blendOpName(m.state.blendOp) : 'Opaque',
    depthWrite: m ? m.state.depthWrite : true,
    polygonOffset: m ? m.state.polygonOffset : 0,
    textures: (m?.textures ?? [])
      .filter((t) => Boolean(t.image))
      .map((t) => ({ slot: t.name || 'map', image: t.image })),
  };
}

/** View hands have no pose of their own: all bones sit at zero until an animation places them. */
async function findViewhandsBind(fs: GameFileSystem): Promise<BuiltModel['bind']> {
  const files = await Promise.all(
    VIEWHANDS_DEFAULT_BINDS.map(async (id) => ({ id, raw: await fs.tryRead(`xanim/${id}`) })),
  );
  for (const { id, raw } of files) {
    if (!raw) continue;
    try {
      return { id, anim: parseXAnim(raw) };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/** Null when `stale` says that a newer load replaced this one. */
export async function buildModel(
  assets: AssetManager,
  materials: ModelMaterials,
  modelId: string,
  lodIndex: number,
  attachments: readonly AttachmentSpec[],
  stale: () => boolean,
): Promise<BuiltModel | null> {
  const xmodel = await assets.xmodel(modelId);
  if (stale()) return null;
  if (!xmodel) throw new Error(`Missing xmodel/${modelId}`);

  const bind = /viewhands|viewmodel_hands/i.test(modelId)
    ? await findViewhandsBind(assets.fs)
    : null;
  if (stale()) return null;

  const lod = Math.max(0, Math.min(lodIndex, Math.max(0, xmodel.lods.length - 1)));
  const model = await AnimatedModel.create(
    assets,
    modelId,
    attachments.map((a) => ({ model: a.model, tag: a.tag || undefined })),
    { materials, lod, bindAnimation: bind?.anim },
  );
  if (stale()) {
    model?.dispose();
    return null;
  }
  if (!model) throw new Error(`Could not build meshes for ${modelId} LOD ${lod}`);

  const lodMats = xmodel.lods[lod]?.materials ?? [];
  const [parsedMats, bodyLod, shaderMats] = await Promise.all([
    Promise.all(lodMats.map((m) => assets.material(m))),
    assets.xmodelLod(xmodel, lod),
    Promise.all(lodMats.map((m) => materials.get(m, 'lightprobe no fog'))),
  ]);
  if (stale()) {
    model.dispose();
    return null;
  }

  const surfaceCount = bodyLod ? bodyLod.surfaces.length : lodMats.length;
  return {
    model,
    xmodel,
    surfaces: lodMats.map((name, i) => describeSurface(parsedMats[i], name, i)),
    bodySurfaces: shaderMats.map((sm, i) => i < surfaceCount && sm !== null),
    bind,
  };
}

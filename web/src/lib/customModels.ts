import { createSignal } from 'solid-js';
import type { GameFileSystem } from '@cod2-web/vfs';
import { MODEL_CATEGORIES, THEMES, classifyModel } from './taxonomy';
import { isCustomOrigin } from './sources';
import type { ModelEntry, ModelLodInfo, XAnimIndexEntry } from '../features/models/types';

const [customModels, setCustomModels] = createSignal<readonly ModelEntry[]>([]);
const [customXAnims, setCustomXAnims] = createSignal<readonly XAnimIndexEntry[]>([]);
const [customModelIndexing, setCustomModelIndexing] = createSignal<boolean>(false);

export { customModelIndexing, customModels, customXAnims };

let modelIndexGen = 0;
let thumbsActive = false;

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function cancelPendingThumbnails(): Promise<void> {
  if (!thumbsActive) return;
  thumbsActive = false;
  const { cancelCustomModelThumbnails } = await import('./modelThumbRenderer');
  cancelCustomModelThumbnails();
}

export async function clearCustomModels(): Promise<void> {
  modelIndexGen++;
  setCustomModels([]);
  setCustomXAnims([]);
  setCustomModelIndexing(false);
  await cancelPendingThumbnails();
}

export async function indexCustomModelsFromVfs(
  fs: GameFileSystem | null,
  stockMap: ReadonlyMap<string, ModelEntry>,
): Promise<number> {
  const gen = ++modelIndexGen;
  if (!fs) {
    await clearCustomModels();
    return 0;
  }

  const modelCandidates: { path: string; id: string; sourceName: string }[] = [];
  for (const path of fs.list('xmodel/')) {
    if (path.indexOf('/', 7) !== -1 || path.length <= 7) continue;
    const origin = fs.origin(path);
    const id = path.slice(7);
    const idLow = id.toLowerCase();
    const isCustomSrc = isCustomOrigin(origin);
    if (!isCustomSrc && (stockMap.size === 0 || stockMap.has(idLow))) continue;
    const sourceName =
      origin?.kind === 'archive'
        ? (origin.archive.split('/').pop()?.replace(/#\d+$/, '') ?? origin.archive)
        : (origin?.source ?? 'mod');
    modelCandidates.push({ path, id, sourceName });
  }

  const animCandidates: { path: string; id: string }[] = [];
  for (const path of fs.list('xanim/')) {
    if (path.indexOf('/', 6) !== -1 || path.length <= 6) continue;
    if (!isCustomOrigin(fs.origin(path))) continue;
    animCandidates.push({ path, id: path.slice(6) });
  }

  if (modelCandidates.length === 0 && animCandidates.length === 0) {
    if (gen === modelIndexGen) {
      setCustomModels([]);
      setCustomXAnims([]);
      setCustomModelIndexing(false);
      await cancelPendingThumbnails();
    }
    return 0;
  }

  setCustomModelIndexing(true);
  const { parseMaterial, parseXAnim, parseXModel, parseXModelParts, parseXModelSurfs } =
    await import('@cod2-web/formats');
  if (gen !== modelIndexGen) return -1;

  const builtModels: ModelEntry[] = [];
  const batchSize = 10;

  const processModelBatch = async (offset: number): Promise<void> => {
    if (gen !== modelIndexGen || offset >= modelCandidates.length) return;
    const slice = modelCandidates.slice(offset, offset + batchSize);
    const batchOut = await Promise.all(
      slice.map(async (c): Promise<ModelEntry | null> => {
        try {
          const raw = await fs.tryRead(c.path);
          if (!raw || gen !== modelIndexGen) return null;
          const xm = parseXModel(raw);
          if (xm.lods.length === 0) return null;

          const lods: ModelLodInfo[] = [];
          let lod0Tris = 0;
          let lod0Verts = 0;
          let lod0Surfs = 0;
          let skinned = false;
          const boneNames: string[] = [];
          let tags = 0;
          const matSet = new Set<string>();
          const texSet = new Set<string>();

          const lodReads = await Promise.all(
            xm.lods.map(async (lod, idx) => {
              const [partsRaw, surfsRaw] = await Promise.all([
                fs.tryRead(`xmodelparts/${lod.name}`),
                fs.tryRead(`xmodelsurfs/${lod.name}`),
              ]);
              return { lod, idx, partsRaw, surfsRaw };
            }),
          );

          for (const { lod, idx, partsRaw, surfsRaw } of lodReads) {
            const parts = partsRaw ? parseXModelParts(partsRaw) : [];
            const surfs = surfsRaw ? parseXModelSurfs(surfsRaw) : [];
            let lTris = 0;
            let lVerts = 0;
            for (const s of surfs) {
              lVerts += s.vertexCount;
              lTris += Math.floor(s.indices.length / 3);
              if (idx === 0 && s.bone === -1) skinned = true;
            }
            lods.push({
              index: idx,
              distance: lod.distance,
              tris: lTris,
              verts: lVerts,
              surfs: surfs.length,
            });
            if (idx === 0) {
              lod0Tris = lTris;
              lod0Verts = lVerts;
              lod0Surfs = surfs.length;
              for (const b of parts) {
                const bn = b.name.toLowerCase();
                boneNames.push(bn);
                if (bn.startsWith('tag_')) tags++;
              }
            }
            for (const m of lod.materials) {
              if (m) matSet.add(m.toLowerCase());
            }
          }

          await Promise.all(
            [...matSet].slice(0, 16).map(async (matName) => {
              try {
                const mb = await fs.tryRead(`materials/${matName}`);
                if (!mb) return;
                const mat = parseMaterial(mb);
                for (const t of mat.textures) {
                  if (t.image) texSet.add(t.image.toLowerCase());
                }
              } catch {
                // Ignore custom material parse errors
              }
            }),
          );

          const rawDx = xm.maxs[0] - xm.mins[0];
          const rawDy = xm.maxs[1] - xm.mins[1];
          const rawDz = xm.maxs[2] - xm.mins[2];
          const dx = Number.isFinite(rawDx) ? Math.max(0, Math.round(rawDx * 10) / 10) : 0;
          const dy = Number.isFinite(rawDy) ? Math.max(0, Math.round(rawDy * 10) / 10) : 0;
          const dz = Number.isFinite(rawDz) ? Math.max(0, Math.round(rawDz * 10) / 10) : 0;
          const cls = classifyModel(c.id, boneNames.length, skinned);
          const categoryName = MODEL_CATEGORIES[cls.categoryIndex] ?? 'Props';
          const themeName = THEMES[cls.themeIndex] ?? '';
          const stock = stockMap.get(c.id.toLowerCase());
          const mats = [...matSet].toSorted();
          const texs = [...texSet].toSorted();

          return {
            id: c.id,
            idLower: c.id.toLowerCase(),
            pretty: cls.pretty,
            thumbUrl: stock?.thumbUrl ?? '',
            file: c.path,
            cat: cls.categoryIndex,
            categoryName,
            theme: cls.themeIndex,
            themeName,
            src: -1,
            sourceName: c.sourceName,
            tris: lod0Tris,
            verts: lod0Verts,
            surfs: lod0Surfs,
            bones: boneNames.length,
            tags,
            coll: xm.collSurfs.length,
            skinned,
            bounds: [dx, dy, dz],
            maxExtent: Math.max(dx, dy, dz),
            lods,
            matCount: mats.length,
            texCount: texs.length,
            fxCount: stock?.fxCount ?? 0,
            mapCount: stock?.mapCount ?? 0,
            searchBlob:
              `${c.id} ${cls.pretty} ${categoryName} ${themeName} ${c.sourceName} mod custom`.toLowerCase(),
            isCustom: true,
            overridesStock: Boolean(stock),
            customRefs: { mats, texs, bones: boneNames },
          };
        } catch {
          return null;
        }
      }),
    );

    if (gen !== modelIndexGen) return;
    for (const item of batchOut) {
      if (item) builtModels.push(item);
    }
    setCustomModels([...builtModels]);
    if (offset + batchSize < modelCandidates.length) {
      await yieldFrame();
      await processModelBatch(offset + batchSize);
    }
  };

  await processModelBatch(0);
  if (gen !== modelIndexGen) return -1;

  // Index custom XAnims
  const builtAnims: XAnimIndexEntry[] = [];
  const animChunk = await Promise.all(
    animCandidates.slice(0, 400).map(async (c): Promise<XAnimIndexEntry | null> => {
      try {
        const raw = await fs.tryRead(c.path);
        if (!raw) return null;
        const xa = parseXAnim(raw);
        const fps = xa.framerate > 0 ? xa.framerate : 30;
        const boneSet = new Set(xa.bones.map((b) => b.name.toLowerCase()));
        return {
          id: c.id,
          frames: xa.frameCount,
          fps,
          duration: xa.frameCount > 1 ? (xa.frameCount - 1) / fps : 0,
          looping: xa.looping,
          delta: Boolean(xa.delta),
          boneSet,
          boneCount: boneSet.size,
          isCustom: true,
        };
      } catch {
        return null;
      }
    }),
  );
  if (gen !== modelIndexGen) return -1;
  for (const a of animChunk) {
    if (a) builtAnims.push(a);
  }
  setCustomXAnims(builtAnims);
  setCustomModelIndexing(false);

  // Progressively render real CoD2-shaded WebGL thumbnails for custom models
  if (builtModels.length > 0) {
    thumbsActive = true;
    const { renderCustomModelThumbnails } = await import('./modelThumbRenderer');
    if (gen !== modelIndexGen) return -1;
    void renderCustomModelThumbnails(
      fs,
      builtModels.map((m) => m.id),
      (batch) => {
        if (gen !== modelIndexGen) return;
        setCustomModels((prev) =>
          prev.map((m) => {
            const url = batch.get(m.id);
            return url ? { ...m, thumbUrl: url } : m;
          }),
        );
      },
    ).finally(() => {
      if (gen === modelIndexGen) thumbsActive = false;
    });
  } else {
    await cancelPendingThumbnails();
  }
  return builtModels.length;
}

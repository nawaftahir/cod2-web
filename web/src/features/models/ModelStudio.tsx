import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { Portal } from '@solidjs/web';
import { parseXAnim, type XAnim } from '@cod2-web/formats';
import { animationFrame, animationLength, AssetManager } from '@cod2-web/renderer';
import { triggerDownload } from '../../lib/dds';
import { getActiveGameFs, initGameFiles, readGameFile } from '../../lib/sources';
import { isFeatureEnabled, navigateTo } from '../../app/registry';
import {
  IconCamera,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCopy,
  IconDownload,
  IconRefresh,
} from '../../components/Icons';
import { LoadFailed } from '../../components/LoadFailed';
import { AttachmentsPanel } from './AttachmentsPanel';
import { MaterialsPanel } from './MaterialsPanel';
import type { LoadedViewportModel, ModelViewportController } from './ModelViewport';
import { ModelViewportView } from './ModelViewportView';
import {
  allXAnims,
  ensureModelRefs,
  findCompatibleXAnims,
  loadXAnimsManifest,
  modelRefs,
  xanimsStatus,
} from './store';
import {
  DEFAULT_SUN_SETTINGS,
  type AttachmentSpec,
  type LightingPreset,
  type ModelEntry,
  type PlayerRefStance,
  type ShadingMode,
  type SunSettings,
} from './types';
import { XAnimBar } from './XAnimBar';

type SideTab = 'overview' | 'skeleton' | 'attach' | 'anims' | 'materials';

interface BoneTreeNode {
  readonly index: number;
  readonly name: string;
  readonly parent: number;
  readonly depth: number;
  readonly isTag: boolean;
}

function buildBoneTree(bones: readonly { name: string; parent: number }[]): BoneTreeNode[] {
  const children = new Map<number, number[]>();
  const roots: number[] = [];
  bones.forEach((b, i) => {
    if (b.parent >= 0 && b.parent < bones.length && b.parent !== i) {
      let arr = children.get(b.parent);
      if (!arr) {
        arr = [];
        children.set(b.parent, arr);
      }
      arr.push(i);
    } else {
      roots.push(i);
    }
  });

  const out: BoneTreeNode[] = [];
  const visited = new Set<number>();
  const walk = (idx: number, depth: number) => {
    if (visited.has(idx)) return;
    visited.add(idx);
    const b = bones[idx];
    const name = b.name || `bone_${idx}`;
    out.push({
      index: idx,
      name,
      parent: b.parent,
      depth,
      isTag: name.toLowerCase().startsWith('tag_'),
    });
    const kids = children.get(idx);
    if (kids) {
      for (const k of kids) walk(k, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  bones.forEach((_, i) => {
    if (!visited.has(i)) walk(i, 0);
  });
  return out;
}

function parseLighting(raw: string): LightingPreset {
  if (raw === 'sunlit' || raw === 'neutral' || raw === 'fullbright') return raw;
  return 'studio';
}

function parseStance(raw: string): PlayerRefStance {
  if (raw === 'stand' || raw === 'crouch' || raw === 'prone') return raw;
  return 'off';
}

function bindStudioKeys(handlers: {
  getDialogEl: () => HTMLDivElement | undefined;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSpace: () => void;
  onReset: () => void;
}): () => void {
  const onKey = (e: KeyboardEvent) => {
    const dialogEl = handlers.getDialogEl();
    if (dialogEl) {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs.length > 1 && dialogs[dialogs.length - 1] !== dialogEl) return;
    }
    const tag = document.activeElement?.tagName;
    if (e.key === 'Escape') {
      e.preventDefault();
      handlers.onClose();
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handlers.onPrev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      handlers.onNext();
    } else if (e.key === ' ') {
      e.preventDefault();
      handlers.onSpace();
    } else if (e.key.toLowerCase() === 'r') {
      handlers.onReset();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

const EMPTY_ATTACHMENTS: readonly AttachmentSpec[] = [];
const EMPTY_HIDDEN_SURFACES: ReadonlySet<number> = new Set<number>();

export default function ModelStudio(props: {
  entry: ModelEntry;
  filteredList: readonly ModelEntry[];
  onSelectId: (id: string | null) => void;
}) {
  // Per-model state uses Solid 2.0 writable derived signals so switching props.entry.id
  // resets every field synchronously in the same reactive frame with zero stale renders.
  const perModel = <T,>(initial: T) =>
    createSignal<T>(() => (props.entry.id.length >= 0 ? initial : initial));

  const [lodIndex, setLodIndex] = perModel<number>(0);
  const [lighting, setLighting] = createSignal<LightingPreset>('studio');
  const [sun, setSun] = createSignal<SunSettings>(DEFAULT_SUN_SETTINGS);
  const [showSunPanel, setShowSunPanel] = createSignal<boolean>(false);
  const [shading, setShading] = createSignal<ShadingMode>('lit');
  const [showSkeleton, setShowSkeleton] = createSignal<boolean>(false);
  const [showTags, setShowTags] = createSignal<boolean>(false);
  const [showCollision, setShowCollision] = createSignal<boolean>(false);
  const [showGrid, setShowGrid] = createSignal<boolean>(true);
  const [showBbox, setShowBbox] = createSignal<boolean>(false);
  const [playerStance, setPlayerStance] = createSignal<PlayerRefStance>('off');
  const [turntable, setTurntable] = createSignal<boolean>(false);
  const [selectedBoneIndex, setSelectedBoneIndex] = perModel<number>(-1);
  const [attachments, setAttachments] = perModel<readonly AttachmentSpec[]>(EMPTY_ATTACHMENTS);
  const [hiddenSurfaces, setHiddenSurfaces] = perModel<ReadonlySet<number>>(EMPTY_HIDDEN_SURFACES);
  const [soloSurface, setSoloSurface] = perModel<number | null>(null);

  const [viewportStatus, setViewportStatus] = perModel<'loading' | 'ready' | 'fallback'>('loading');
  const [viewportError, setViewportError] = perModel<string | null>(null);
  const [attempt, setAttempt] = createSignal(0);
  const [loadedInfo, setLoadedInfo] = perModel<LoadedViewportModel | null>(null);

  const [sideTab, setSideTab] = createSignal<SideTab>('overview');
  const [boneFilter, setBoneFilter] = perModel<string>('');
  const [tagsOnly, setTagsOnly] = perModel<boolean>(false);
  const [animFilter, setAnimFilter] = perModel<string>('');
  const [animScope, setAnimScope] = createSignal<'compatible' | 'all'>('compatible');

  const [activeAnimId, setActiveAnimId] = perModel<string | null>(null);
  const [activeAnim, setActiveAnim] = perModel<XAnim | null>(null);
  const [animLoading, setAnimLoading] = perModel<boolean>(false);
  const [animError, setAnimError] = perModel<string | null>(null);
  const [playing, setPlaying] = perModel<boolean>(true);
  const [playbackSpeed, setPlaybackSpeed] = createSignal<number>(1);
  const [rootMotion, setRootMotion] = createSignal<boolean>(false);
  const [animTime, setAnimTime] = perModel<number>(0);

  const [exportingGlb, setExportingGlb] = createSignal<boolean>(false);
  const [exportError, setExportError] = perModel<string | null>(null);
  const [scaleMeters, setScaleMeters] = createSignal<boolean>(true);
  const [includeAnimInGlb, setIncludeAnimInGlb] = createSignal<boolean>(true);
  const [copied, setCopied] = createSignal<string | null>(null);

  let controller: ModelViewportController | null = null;
  let dialogEl: HTMLDivElement | undefined;
  let attachSeq = 1;
  const effectsEnabled = isFeatureEnabled('effects');

  const currentIdx = createMemo(() => props.filteredList.findIndex((x) => x.id === props.entry.id));
  const prevItem = createMemo(() => {
    const idx = currentIdx();
    return idx > 0 ? props.filteredList[idx - 1] : null;
  });
  const nextItem = createMemo(() => {
    const idx = currentIdx();
    return idx >= 0 && idx + 1 < props.filteredList.length ? props.filteredList[idx + 1] : null;
  });

  onSettled(() => {
    void ensureModelRefs();
    return bindStudioKeys({
      getDialogEl: () => dialogEl,
      onClose: () => props.onSelectId(null),
      onPrev: () => {
        const p = prevItem();
        if (p) props.onSelectId(p.id);
      },
      onNext: () => {
        const n = nextItem();
        if (n) props.onSelectId(n.id);
      },
      onSpace: () => {
        if (activeAnim()) handleTogglePlay();
        else setTurntable((t) => !t);
      },
      onReset: () => controller?.resetCamera(),
    });
  });

  // Lazily fetch 1.25 MB xanims.json only when the user opens the Anims tab
  createEffect(
    () => sideTab() === 'anims',
    (isAnims) => {
      if (isAnims) void loadXAnimsManifest();
    },
  );

  // Load selected XAnim bytes
  let animLoadGen = 0;
  createEffect(
    () => activeAnimId(),
    (aid) => {
      const gen = ++animLoadGen;
      if (!aid) {
        setActiveAnim(null);
        setAnimError(null);
        setAnimLoading(false);
        setAnimTime(0);
        return;
      }
      setAnimLoading(true);
      setAnimError(null);
      void (async () => {
        try {
          const bytes = await readGameFile(`xanim/${aid}`);
          if (gen !== animLoadGen) return;
          if (!bytes) {
            setAnimError(`Missing xanim/${aid}`);
            setActiveAnim(null);
            return;
          }
          const parsed = parseXAnim(bytes);
          if (gen !== animLoadGen) return;
          setAnimTime(0);
          controller?.seekAnimation(0);
          setActiveAnim(parsed);
          setPlaying(true);
        } catch (err) {
          if (gen === animLoadGen) {
            setAnimError(err instanceof Error ? err.message : String(err));
            setActiveAnim(null);
          }
        } finally {
          if (gen === animLoadGen) setAnimLoading(false);
        }
      })();
    },
  );

  const entryRefs = createMemo(() => props.entry.customRefs ?? modelRefs()[props.entry.id]);

  const activeBoneNames = createMemo(() => {
    const info = loadedInfo();
    if (info && info.bones.length > 0) {
      return info.bones.map((b) => b.name).filter((n) => n.length > 0);
    }
    return entryRefs()?.bones ?? [];
  });

  const compatibleAnims = createMemo(() => {
    if (sideTab() !== 'anims') return [];
    // Depend on xanimsStatus so this recomputes when xanims.json finishes loading
    xanimsStatus();
    return findCompatibleXAnims(activeBoneNames(), props.entry.id, props.entry.cat);
  });

  const visibleAnims = createMemo(() => {
    if (sideTab() !== 'anims') return [];
    const q = animFilter().trim().toLowerCase();
    if (animScope() === 'compatible') {
      const list = q
        ? compatibleAnims().filter((c) => c.entry.id.toLowerCase().includes(q))
        : compatibleAnims();
      return list.slice(0, 180);
    }
    const all = allXAnims();
    const list = q ? all.filter((a) => a.id.toLowerCase().includes(q)) : all;
    return list.slice(0, 180).map((entry) => ({
      entry,
      matchedBones: 0,
      totalAnimBones: entry.boneCount,
      coverage: 0,
      score: 0,
    }));
  });

  const boneTree = createMemo<BoneTreeNode[]>(() => {
    const info = loadedInfo();
    if (info && info.bones.length > 0) return buildBoneTree(info.bones);
    return (entryRefs()?.bones ?? []).map((name, index) => ({
      index,
      name: name || `bone_${index}`,
      parent: -1,
      depth: 0,
      isTag: name.toLowerCase().startsWith('tag_'),
    }));
  });

  const filteredBones = createMemo(() => {
    const q = boneFilter().trim().toLowerCase();
    const onlyTags = tagsOnly();
    return boneTree().filter((b) => {
      if (onlyTags && !b.isTag) return false;
      if (q && !b.name.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  const selectedBone = createMemo(() => {
    const idx = selectedBoneIndex();
    const info = loadedInfo();
    return idx >= 0 && info && info.bones[idx] ? info.bones[idx] : null;
  });

  const hasBones = createMemo(() => (loadedInfo()?.bones.length ?? props.entry.bones) > 0);
  const hasTags = createMemo(() => {
    const info = loadedInfo();
    if (info) return info.bones.some((b) => b.name.toLowerCase().startsWith('tag_'));
    return props.entry.tags > 0;
  });

  const activeLodInfo = createMemo(
    () => props.entry.lods[lodIndex()] ?? props.entry.lods[0] ?? null,
  );

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied((cur) => (cur === text ? null : cur)), 1400);
  };

  const selectLod = (index: number) => {
    setLodIndex(index);
    setHiddenSurfaces(new Set<number>());
    setSoloSurface(null);
  };

  const handleToggleHideSurface = (idx: number) => {
    setSoloSurface(null);
    setHiddenSurfaces((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleToggleSoloSurface = (idx: number) => {
    setSoloSurface((cur) => (cur === idx ? null : idx));
  };

  const handleTogglePlay = () => {
    const anim = activeAnim();
    if (!anim) return;
    if (!playing()) {
      const duration = animationLength(anim);
      if (!anim.looping && duration > 0 && animTime() >= duration - 1e-4) {
        setAnimTime(0);
        controller?.seekAnimation(0);
      }
      setPlaying(true);
    } else {
      setPlaying(false);
    }
  };

  const handleStepFrame = (delta: number) => {
    const anim = activeAnim();
    if (!anim || anim.frameCount <= 1) return;
    setPlaying(false);
    const fps = anim.framerate > 0 ? anim.framerate : 30;
    const total = anim.frameCount - 1;
    const curFrame = Math.round(animationFrame(anim, animTime()));
    const nextFrame = anim.looping
      ? (((curFrame + delta) % total) + total) % total
      : Math.max(0, Math.min(total, curFrame + delta));
    const nextTime = nextFrame / fps;
    setAnimTime(nextTime);
    controller?.seekAnimation(nextTime);
  };

  const handleExportGlb = async () => {
    setExportingGlb(true);
    setExportError(null);
    try {
      const fs = getActiveGameFs() ?? (await initGameFiles());
      if (!fs) throw new Error('Game files are not available for GLB export.');
      const { exportXModelToGlb } = await import('../../lib/glbExport');
      const exportAssets = new AssetManager(fs);
      const anim = activeAnim();
      const aid = activeAnimId();
      const glb = await exportXModelToGlb({
        assets: exportAssets,
        modelId: props.entry.id,
        lodIndex: lodIndex(),
        attachments: attachments().map((a) => ({ model: a.model, tag: a.tag || undefined })),
        activeAnim: includeAnimInGlb() && anim && aid ? { id: aid, anim } : null,
        bindAnimation: controller?.getBindAnimation() ?? null,
        scaleToMeters: scaleMeters(),
      });
      const suffix = lodIndex() > 0 ? `_lod${lodIndex()}` : '';
      const animSuffix = includeAnimInGlb() && anim && aid ? `_${aid}` : '';
      triggerDownload(`${props.entry.id}${suffix}${animSuffix}.glb`, glb, 'model/gltf-binary');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingGlb(false);
    }
  };

  const handleScreenshot = async () => {
    if (!controller) return;
    const blob = await controller.captureTransparentPng();
    if (blob) triggerDownload(`${props.entry.id}_lod${lodIndex()}.png`, blob, 'image/png');
  };

  return (
    <Portal>
      <div
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onSelectId(null);
        }}
      >
        <div
          ref={(el) => {
            dialogEl = el;
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${props.entry.id}`}
          class="flex h-[94vh] w-full max-w-[1480px] flex-col overflow-hidden rounded-md border border-border-strong bg-bg-1 shadow-[0_24px_64px_rgba(0,0,0,0.82)]"
        >
          <header class="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-bg-1 px-4">
            <div class="flex min-w-0 items-baseline gap-3">
              <h2 class="truncate text-[15px] font-semibold text-text-0">{props.entry.pretty}</h2>
              <span class="hidden truncate font-mono text-[12px] text-text-2 sm:inline">
                {props.entry.id}
              </span>
              <span class="hidden text-[12px] text-text-1 md:inline">
                {props.entry.categoryName}
                {props.entry.skinned ? ' · Skinned' : ' · Rigid'}
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <Show when={currentIdx() >= 0}>
                <span class="tabular mr-1 text-[12px] text-text-2">
                  {currentIdx() + 1} / {props.filteredList.length}
                </span>
              </Show>
              <button
                type="button"
                disabled={!prevItem()}
                onClick={() => {
                  const p = prevItem();
                  if (p) props.onSelectId(p.id);
                }}
                title="Previous model (Left Arrow)"
                class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-bg-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
              >
                <IconChevronLeft />
              </button>
              <button
                type="button"
                disabled={!nextItem()}
                onClick={() => {
                  const n = nextItem();
                  if (n) props.onSelectId(n.id);
                }}
                title="Next model (Right Arrow)"
                class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-bg-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
              >
                <IconChevronRight />
              </button>
              <button
                type="button"
                onClick={() => props.onSelectId(null)}
                title="Close (Esc)"
                class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-bg-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
              >
                <IconClose />
              </button>
            </div>
          </header>

          <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div class="flex min-h-0 min-w-0 flex-1 flex-col">
              <div class="flex flex-wrap items-center gap-2 border-b border-border bg-bg-1 px-3 py-2 text-[12px]">
                <div
                  class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
                  role="group"
                  aria-label="LOD levels"
                >
                  <For each={props.entry.lods}>
                    {(lod) => (
                      <button
                        type="button"
                        onClick={() => selectLod(lod.index)}
                        title={`LOD ${lod.index}: ${lod.tris.toLocaleString()} tris, dist ${lod.distance || 'inf'}`}
                        class={`h-7 px-2 transition-[background-color,color] duration-150 ${
                          lodIndex() === lod.index
                            ? 'bg-bg-3 font-medium text-text-0'
                            : 'text-text-2 hover:text-text-0'
                        }`}
                      >
                        LOD {lod.index}
                      </button>
                    )}
                  </For>
                </div>

                <div
                  class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
                  role="group"
                  aria-label="Shading mode"
                >
                  <For
                    each={
                      [
                        ['lit', 'Lit', 'Textures and light, as in the game'],
                        ['lit-wire', 'Lit+Wire', 'Textures with the triangles drawn on top'],
                        ['wireframe', 'Wire', 'Only the triangles'],
                        ['clay', 'Clay', 'Plain grey, to judge the shape'],
                        ['flat-normals', 'Flat N', 'Light without the normal maps'],
                      ] as const
                    }
                  >
                    {([mode, label, title]) => (
                      <button
                        type="button"
                        title={title}
                        onClick={() => setShading(mode)}
                        class={`h-7 px-2 transition-[background-color,color] duration-150 ${
                          shading() === mode
                            ? 'bg-bg-3 font-medium text-text-0'
                            : 'text-text-2 hover:text-text-0'
                        }`}
                      >
                        {label}
                      </button>
                    )}
                  </For>
                </div>

                <select
                  aria-label="Lighting preset"
                  title="How the model is lit"
                  value={lighting()}
                  onChange={(e) => setLighting(parseLighting(e.currentTarget.value))}
                  class="h-7 rounded border border-border bg-bg-2 px-2 text-text-0"
                >
                  <option value="studio">Light: Studio</option>
                  <option value="sunlit">Light: Sunlit</option>
                  <option value="neutral">Light: Neutral</option>
                  <option value="fullbright">Light: Fullbright</option>
                </select>

                <button
                  type="button"
                  title="Move the sun and switch texture maps off"
                  onClick={() => setShowSunPanel((v) => !v)}
                  class={`h-7 rounded border px-2 transition-[border-color,background-color,color] duration-150 ${
                    showSunPanel()
                      ? 'border-accent bg-accent/15 text-accent'
                      : 'border-border bg-bg-2 text-text-1 hover:border-border-strong hover:text-text-0'
                  }`}
                >
                  Sun / Debug
                </button>

                <select
                  aria-label="Player scale reference"
                  title="Show a player next to the model, for size"
                  value={playerStance()}
                  onChange={(e) => setPlayerStance(parseStance(e.currentTarget.value))}
                  class="h-7 rounded border border-border bg-bg-2 px-2 text-text-0"
                >
                  <option value="off">Scale: Off</option>
                  <option value="stand">Player 72u</option>
                  <option value="crouch">Crouch 48u</option>
                  <option value="prone">Prone 16u</option>
                </select>

                <div class="flex items-center gap-2 border-l border-border pl-2 text-text-1">
                  <label
                    title="Show the skeleton"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={showSkeleton()}
                      disabled={!hasBones()}
                      onChange={(e) => setShowSkeleton(e.currentTarget.checked)}
                      class="accent-accent"
                    />
                    <span>Bones</span>
                  </label>
                  <label
                    title="Show the tags, the points where things attach"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={showTags()}
                      disabled={!hasTags()}
                      onChange={(e) => setShowTags(e.currentTarget.checked)}
                      class="accent-accent"
                    />
                    <span>Tags</span>
                  </label>
                  <Show when={props.entry.coll > 0}>
                    <label
                      title="Show the collision boxes"
                      class="inline-flex cursor-pointer items-center gap-1 select-none"
                    >
                      <input
                        type="checkbox"
                        checked={showCollision()}
                        onChange={(e) => setShowCollision(e.currentTarget.checked)}
                        class="accent-accent"
                      />
                      <span>Coll</span>
                    </label>
                  </Show>
                  <label
                    title="Floor grid, one square is 16 game units"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={showGrid()}
                      onChange={(e) => setShowGrid(e.currentTarget.checked)}
                      class="accent-accent"
                    />
                    <span>16u Grid</span>
                  </label>
                  <label
                    title="Show the box around the whole model"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={showBbox()}
                      onChange={(e) => setShowBbox(e.currentTarget.checked)}
                      class="accent-accent"
                    />
                    <span>BBox</span>
                  </label>
                  <label
                    title="Turn the model slowly"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={turntable()}
                      onChange={(e) => setTurntable(e.currentTarget.checked)}
                      class="accent-accent"
                    />
                    <span>Spin</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => controller?.resetCamera()}
                  title="Reset camera (R)"
                  class="ml-auto inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-bg-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
                >
                  <IconRefresh />
                </button>
              </div>

              <Show when={showSunPanel()}>
                <div class="flex flex-wrap items-center gap-4 border-b border-border bg-bg-0 px-3 py-2 text-[12px] text-text-1">
                  <label title="Sun direction" class="inline-flex items-center gap-1.5">
                    <span>Azimuth</span>
                    <input
                      type="range"
                      min="-180"
                      max="180"
                      value={String(sun().azimuth)}
                      onInput={(e) =>
                        setSun((s) => ({
                          ...s,
                          azimuth: Number.parseInt(e.currentTarget.value, 10),
                        }))
                      }
                      class="w-20 accent-accent"
                    />
                    <span class="tabular w-9 font-mono text-text-2">{sun().azimuth}°</span>
                  </label>

                  <label title="Sun height" class="inline-flex items-center gap-1.5">
                    <span>Elevation</span>
                    <input
                      type="range"
                      min="5"
                      max="90"
                      value={String(sun().elevation)}
                      onInput={(e) =>
                        setSun((s) => ({
                          ...s,
                          elevation: Number.parseInt(e.currentTarget.value, 10),
                        }))
                      }
                      class="w-20 accent-accent"
                    />
                    <span class="tabular w-8 font-mono text-text-2">{sun().elevation}°</span>
                  </label>

                  <label title="Strength of the shine" class="inline-flex items-center gap-1.5">
                    <span>Spec</span>
                    <input
                      type="range"
                      min="0"
                      max="2"
                      step="0.1"
                      value={String(sun().specularScale)}
                      onInput={(e) =>
                        setSun((s) => ({
                          ...s,
                          specularScale: Number.parseFloat(e.currentTarget.value),
                        }))
                      }
                      class="w-16 accent-accent"
                    />
                  </label>

                  <label title="Light in the shadows" class="inline-flex items-center gap-1.5">
                    <span>Ambient</span>
                    <input
                      type="range"
                      min="0.3"
                      max="1.6"
                      step="0.1"
                      value={String(sun().ambientBoost)}
                      onInput={(e) =>
                        setSun((s) => ({
                          ...s,
                          ambientBoost: Number.parseFloat(e.currentTarget.value),
                        }))
                      }
                      class="w-16 accent-accent"
                    />
                  </label>

                  <label
                    title="Leave the normal maps out"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={sun().normalMapOverride === 1}
                      onChange={(e) =>
                        setSun((s) => ({
                          ...s,
                          normalMapOverride: e.currentTarget.checked ? 1 : 0,
                        }))
                      }
                      class="accent-accent"
                    />
                    <span>Flat normal</span>
                  </label>

                  <label
                    title="Leave the shine maps out"
                    class="inline-flex cursor-pointer items-center gap-1 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={sun().specularMapOverride === 2}
                      onChange={(e) =>
                        setSun((s) => ({
                          ...s,
                          specularMapOverride: e.currentTarget.checked ? 2 : 0,
                        }))
                      }
                      class="accent-accent"
                    />
                    <span>No spec map</span>
                  </label>

                  <button
                    type="button"
                    title="Back to the normal light"
                    onClick={() => setSun(DEFAULT_SUN_SETTINGS)}
                    class="ml-auto text-accent hover:text-accent-bright"
                  >
                    Reset
                  </button>
                </div>
              </Show>

              <div class="relative flex min-h-0 flex-1">
                <ModelViewportView
                  modelId={props.entry.id}
                  lodIndex={lodIndex()}
                  attachments={attachments()}
                  attempt={attempt()}
                  lighting={lighting()}
                  sun={sun()}
                  shading={shading()}
                  showSkeleton={showSkeleton()}
                  showTags={showTags()}
                  showCollision={showCollision()}
                  showGrid={showGrid()}
                  showBbox={showBbox()}
                  playerStance={playerStance()}
                  turntable={turntable()}
                  selectedBoneIndex={selectedBoneIndex()}
                  hiddenSurfaces={hiddenSurfaces()}
                  soloSurface={soloSurface()}
                  activeAnim={activeAnim()}
                  playing={playing()}
                  playbackSpeed={playbackSpeed()}
                  rootMotion={rootMotion()}
                  onSelectBone={(bi) => setSelectedBoneIndex((cur) => (cur === bi ? -1 : bi))}
                  onStatusChange={(st, err) => {
                    setViewportStatus(st);
                    setViewportError(err ?? null);
                  }}
                  onModelLoaded={(info) => setLoadedInfo(info)}
                  onAnimTime={(t) => setAnimTime(t)}
                  onPlayingChange={(p) => setPlaying(p)}
                  onControllerReady={(c) => {
                    controller = c;
                  }}
                />

                <Show when={activeLodInfo()}>
                  {(lod) => (
                    <div class="tabular pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2 rounded bg-bg-0/80 px-2.5 py-1 font-mono text-[12px] text-text-1">
                      <span class="text-accent">LOD {lod().index}</span>
                      <span>{lod().tris.toLocaleString()} tris</span>
                      <span>{lod().verts.toLocaleString()} verts</span>
                      <span>{lod().surfs} surfs</span>
                      <Show when={loadedInfo()?.autoBindAnimId}>
                        {(bindId) => <span class="text-cyan">bind: {bindId()}</span>}
                      </Show>
                    </div>
                  )}
                </Show>

                <Show when={selectedBone()}>
                  {(bone) => (
                    <div class="tabular pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded border border-border-strong bg-bg-0/90 px-2.5 py-1 font-mono text-[12px] text-text-0">
                      <span class="text-green">
                        #{selectedBoneIndex()} {bone().name || `bone_${selectedBoneIndex()}`}
                      </span>
                      <span class="text-text-2">
                        ({bone().basePosition.x.toFixed(1)}, {bone().basePosition.y.toFixed(1)},{' '}
                        {bone().basePosition.z.toFixed(1)})
                      </span>
                    </div>
                  )}
                </Show>

                <Show when={viewportStatus() === 'loading'}>
                  <div class="pointer-events-none absolute inset-0 flex items-center justify-center bg-bg-0/65">
                    <span class="font-mono text-[13px] text-text-1">
                      Loading xmodel/{props.entry.id}...
                    </span>
                  </div>
                </Show>

                <Show when={viewportStatus() === 'fallback'}>
                  <div class="absolute inset-0 flex items-center justify-center bg-bg-0/90">
                    <LoadFailed
                      thumbUrl={props.entry.thumbUrl}
                      name={props.entry.pretty}
                      error={viewportError() ?? ''}
                      onRetry={() => setAttempt((n) => n + 1)}
                    />
                  </div>
                </Show>
              </div>

              <Show
                when={activeAnim() && activeAnimId()}
                fallback={
                  <div class="flex h-8 shrink-0 items-center justify-between gap-4 border-t border-border bg-bg-1 px-3 text-[12px] text-text-2">
                    <span class="truncate">
                      {animLoading()
                        ? `Loading xanim/${activeAnimId()}...`
                        : (animError() ??
                          'Bind pose · Select an XAnim in the right panel to animate')}
                    </span>
                    <span class="hidden shrink-0 sm:inline">
                      Drag orbit · Right-drag pan · Wheel zoom · R reset
                    </span>
                  </div>
                }
              >
                <XAnimBar
                  animId={activeAnimId()!}
                  anim={activeAnim()!}
                  time={animTime()}
                  playing={playing()}
                  speed={playbackSpeed()}
                  rootMotion={rootMotion()}
                  onTogglePlay={handleTogglePlay}
                  onStep={handleStepFrame}
                  onSeek={(t) => {
                    setPlaying(false);
                    setAnimTime(t);
                    controller?.seekAnimation(t);
                  }}
                  onSpeedChange={(s) => setPlaybackSpeed(s)}
                  onRootMotionChange={(r) => setRootMotion(r)}
                  onClearAnim={() => setActiveAnimId(null)}
                  onOpenInAnims={
                    isFeatureEnabled('anims')
                      ? () => {
                          const animId = activeAnimId();
                          const modelId = props.entry.id;
                          props.onSelectId(null);
                          navigateTo(
                            'anims',
                            `anim=${encodeURIComponent(animId ?? '')}&model=${encodeURIComponent(modelId)}`,
                          );
                        }
                      : undefined
                  }
                />
              </Show>
            </div>

            <aside class="flex w-full shrink-0 flex-col overflow-hidden border-t border-border bg-bg-1 lg:w-90 lg:border-t-0 lg:border-l">
              <div class="flex flex-col gap-2.5 border-b border-border p-4">
                <div class="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={exportingGlb() || viewportStatus() === 'fallback'}
                    title="Download the model for Blender and other 3D programs"
                    onClick={() => void handleExportGlb()}
                    class="inline-flex h-7 items-center gap-1.5 rounded bg-accent px-2.5 text-[12px] font-medium text-bg-0 transition-[background-color] duration-150 hover:bg-accent-bright"
                  >
                    <IconDownload />
                    <span>{exportingGlb() ? 'Exporting...' : 'Export .GLB'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={viewportStatus() !== 'ready'}
                    onClick={() => void handleScreenshot()}
                    title="Save transparent PNG snapshot"
                    class="inline-flex h-7 items-center gap-1.5 rounded border border-border-strong bg-bg-2 px-2.5 text-[12px] text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
                  >
                    <IconCamera />
                    <span>PNG</span>
                  </button>
                  <button
                    type="button"
                    title="Copy the model name"
                    onClick={() => copyText(props.entry.id)}
                    class="inline-flex h-7 items-center gap-1 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-1 hover:border-border-strong hover:text-text-0"
                  >
                    <Show when={copied() === props.entry.id} fallback={<IconCopy />}>
                      <IconCheck class="text-green" />
                    </Show>
                    <span>ID</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(`precacheModel("${props.entry.id}");`)}
                    title="Copy GSC precacheModel() snippet"
                    class="inline-flex h-7 items-center gap-1 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-1 hover:border-border-strong hover:text-text-0"
                  >
                    <span>GSC</span>
                  </button>
                </div>

                <div class="flex flex-wrap items-center gap-3 text-[12px] text-text-1">
                  <label
                    title="Export in meters, for Blender, instead of game units"
                    class="inline-flex cursor-pointer items-center gap-1.5 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={scaleMeters()}
                      onChange={(e) => setScaleMeters(e.currentTarget.checked)}
                      class="accent-accent"
                    />
                    <span>Scale to meters</span>
                  </label>
                  <Show when={activeAnim()}>
                    <label
                      title="Put the playing animation in the exported file"
                      class="inline-flex cursor-pointer items-center gap-1.5 select-none"
                    >
                      <input
                        type="checkbox"
                        checked={includeAnimInGlb()}
                        onChange={(e) => setIncludeAnimInGlb(e.currentTarget.checked)}
                        class="accent-accent"
                      />
                      <span>Bake XAnim</span>
                    </label>
                  </Show>
                </div>

                <Show when={exportError()}>
                  {(err) => <p class="text-[12px] text-red">{err()}</p>}
                </Show>
              </div>

              <div class="grid shrink-0 grid-cols-5 border-b border-border bg-bg-0 text-[12px]">
                <For
                  each={
                    [
                      ['overview', 'Info', 'Size, triangles, LODs and script lines'],
                      ['skeleton', `Bones`, 'Bones and tags, with script lines to copy'],
                      ['attach', `Attach`, 'Put other models on this one'],
                      ['anims', `Anims`, 'Play animations on this model'],
                      ['materials', `Mats`, 'Materials and textures it uses'],
                    ] as const
                  }
                >
                  {([tab, label, title]) => (
                    <button
                      type="button"
                      title={title}
                      onClick={() => setSideTab(tab)}
                      class={`h-9 border-b-2 transition-[color,border-color] duration-150 ${
                        sideTab() === tab
                          ? 'border-accent font-medium text-text-0'
                          : 'border-transparent text-text-2 hover:text-text-0'
                      }`}
                    >
                      {label}
                    </button>
                  )}
                </For>
              </div>

              <div class="min-h-0 flex-1 overflow-y-auto">
                <Show when={sideTab() === 'overview'}>
                  <div class="flex flex-col divide-y divide-border">
                    <section class="flex flex-col gap-2.5 p-4">
                      <h3 class="text-[13px] font-semibold text-text-0">XModel v20 metadata</h3>
                      <dl class="grid grid-cols-[92px_1fr] gap-x-3 gap-y-1.5 text-[12px]">
                        <dt class="text-text-2">Category</dt>
                        <dd class="text-text-0">
                          {props.entry.categoryName}
                          {props.entry.themeName ? ` / ${props.entry.themeName}` : ''}
                        </dd>
                        <dt class="text-text-2">Rig type</dt>
                        <dd class="text-text-0">{props.entry.skinned ? 'Skinned' : 'Rigid'}</dd>
                        <dt class="text-text-2">Bones / Tags</dt>
                        <dd class="tabular text-text-0">
                          {props.entry.bones} bones ({props.entry.tags} tags)
                        </dd>
                        <dt class="text-text-2">Bounds</dt>
                        <dd class="tabular font-mono text-text-0">
                          {props.entry.bounds[0].toFixed(1)} x {props.entry.bounds[1].toFixed(1)} x{' '}
                          {props.entry.bounds[2].toFixed(1)} u
                        </dd>
                        <dt class="text-text-2">Collision</dt>
                        <dd class="tabular text-text-0">
                          {props.entry.coll > 0 ? `${props.entry.coll} surf(s)` : 'None'}
                        </dd>
                        <dt class="text-text-2">Source</dt>
                        <dd class="truncate font-mono text-text-0">
                          {props.entry.sourceName || 'unknown'}
                        </dd>
                      </dl>
                    </section>

                    <section class="flex flex-col gap-2 p-4">
                      <h3 class="text-[13px] font-semibold text-text-0">
                        LOD levels ({props.entry.lods.length})
                      </h3>
                      <table class="tabular w-full text-left text-[12px]">
                        <thead>
                          <tr class="border-b border-border text-text-2">
                            <th class="py-1 font-normal">LOD</th>
                            <th class="py-1 font-normal">Dist</th>
                            <th class="py-1 font-normal">Tris</th>
                            <th class="py-1 font-normal">Verts</th>
                            <th class="py-1 font-normal">Surfs</th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-border">
                          <For each={props.entry.lods}>
                            {(l) => (
                              <tr
                                onClick={() => selectLod(l.index)}
                                class={`cursor-pointer transition-[background-color] duration-150 ${
                                  lodIndex() === l.index
                                    ? 'bg-bg-3 text-text-0'
                                    : 'text-text-1 hover:bg-bg-2'
                                }`}
                              >
                                <td class="py-1 font-mono">LOD {l.index}</td>
                                <td class="py-1">{l.distance > 0 ? `${l.distance}u` : '∞'}</td>
                                <td class="py-1">{l.tris.toLocaleString()}</td>
                                <td class="py-1">{l.verts.toLocaleString()}</td>
                                <td class="py-1">{l.surfs}</td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </section>

                    <section class="flex flex-col gap-2 p-4">
                      <h3 class="text-[13px] font-semibold text-text-0">Modder snippets</h3>
                      <div class="flex flex-wrap gap-1.5 text-[12px]">
                        <button
                          type="button"
                          title="Copy this model as a Radiant entity"
                          onClick={() =>
                            copyText(`{\n"classname" "misc_model"\n"model" "${props.entry.id}"\n}`)
                          }
                          class="rounded border border-border bg-bg-0 px-2 py-1 font-mono text-text-1 hover:border-border-strong hover:text-text-0"
                        >
                          Radiant misc_model
                        </button>
                        <button
                          type="button"
                          title="Copy the script line that sets this model"
                          onClick={() => copyText(`self setModel("${props.entry.id}");`)}
                          class="rounded border border-border bg-bg-0 px-2 py-1 font-mono text-text-1 hover:border-border-strong hover:text-text-0"
                        >
                          GSC setModel()
                        </button>
                      </div>
                    </section>

                    <Show when={(entryRefs()?.maps?.length ?? 0) > 0}>
                      <section class="flex flex-col gap-2 p-4">
                        <h3 class="text-[13px] font-semibold text-text-0">
                          Stock maps ({entryRefs()?.maps?.length ?? 0})
                        </h3>
                        <div class="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[12px] text-text-1">
                          <For each={entryRefs()?.maps ?? []}>{(m) => <span>{m}</span>}</For>
                        </div>
                      </section>
                    </Show>

                    <Show when={(entryRefs()?.fxs?.length ?? 0) > 0}>
                      <section class="flex flex-col gap-2 p-4">
                        <h3 class="text-[13px] font-semibold text-text-0">
                          Spawned by effects ({entryRefs()?.fxs?.length ?? 0})
                        </h3>
                        <div class="divide-y divide-border border-y border-border">
                          <For each={entryRefs()?.fxs ?? []}>
                            {(fx) => (
                              <button
                                type="button"
                                title={
                                  effectsEnabled
                                    ? 'Open this effect in Effects'
                                    : 'Copy the file name'
                                }
                                onClick={() => {
                                  if (effectsEnabled) {
                                    props.onSelectId(null);
                                    navigateTo('effects', `fx=${encodeURIComponent(fx)}`);
                                  } else {
                                    copyText(`fx/${fx}.efx`);
                                  }
                                }}
                                class="flex w-full items-center justify-between gap-2 py-1 text-left text-[12px] hover:text-accent"
                              >
                                <span class="truncate font-mono text-text-0">{fx}</span>
                                <span class="shrink-0 text-text-2">
                                  {effectsEnabled ? 'Open' : 'Copy'}
                                </span>
                              </button>
                            )}
                          </For>
                        </div>
                      </section>
                    </Show>
                  </div>
                </Show>

                <Show when={sideTab() === 'skeleton'}>
                  <section class="flex flex-col gap-2.5 p-4">
                    <div class="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Filter bones or tag_*..."
                        title="Show only the bones with this text in the name"
                        value={boneFilter()}
                        onInput={(e) => setBoneFilter(e.currentTarget.value)}
                        class="h-7 min-w-0 flex-1 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-0 placeholder:text-text-2"
                      />
                      <label
                        title="List only the tags"
                        class="inline-flex cursor-pointer items-center gap-1 text-[12px] text-text-1 select-none"
                      >
                        <input
                          type="checkbox"
                          checked={tagsOnly()}
                          onChange={(e) => setTagsOnly(e.currentTarget.checked)}
                          class="accent-accent"
                        />
                        <span>Tags</span>
                      </label>
                    </div>

                    <Show when={selectedBone()}>
                      {(bone) => (
                        <div class="flex flex-col gap-1.5 rounded border border-border bg-bg-0 p-2.5 font-mono text-[11.5px]">
                          <div class="flex items-center justify-between gap-2">
                            <span class="truncate text-accent">{bone().name}</span>
                            <button
                              type="button"
                              title="Copy the bone name"
                              onClick={() => copyText(bone().name)}
                              class="text-text-1 hover:text-text-0"
                            >
                              {copied() === bone().name ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <div class="text-text-2">
                            offset ({bone().basePosition.x.toFixed(2)},{' '}
                            {bone().basePosition.y.toFixed(2)}, {bone().basePosition.z.toFixed(2)})
                          </div>
                          <div class="flex flex-wrap gap-1.5 pt-1">
                            <button
                              type="button"
                              title="Copy the script line that plays an effect here"
                              onClick={() => copyText(`playFxOnTag(fx, self, "${bone().name}");`)}
                              class="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-1 hover:border-border-strong hover:text-text-0"
                            >
                              playFxOnTag
                            </button>
                            <button
                              type="button"
                              title="Copy the script line that attaches this model here"
                              onClick={() =>
                                copyText(`self attach("${props.entry.id}", "${bone().name}");`)
                              }
                              class="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-1 hover:border-border-strong hover:text-text-0"
                            >
                              attach()
                            </button>
                            <button
                              type="button"
                              title="Copy the script line that reads this position"
                              onClick={() => copyText(`self getTagOrigin("${bone().name}")`)}
                              class="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-1 hover:border-border-strong hover:text-text-0"
                            >
                              getTagOrigin
                            </button>
                          </div>
                        </div>
                      )}
                    </Show>

                    <div class="divide-y divide-border border-y border-border">
                      <For
                        each={filteredBones()}
                        keyed={(b) => `${b.index}:${b.name}`}
                        fallback={<p class="py-2 text-[12px] text-text-2">No matching bones</p>}
                      >
                        {(b) => (
                          <button
                            type="button"
                            title="Highlight this bone on the model"
                            onClick={() => {
                              const bone = b();
                              setSelectedBoneIndex((cur) => (cur === bone.index ? -1 : bone.index));
                              if (!showSkeleton() && !bone.isTag) setShowSkeleton(true);
                              if (!showTags() && bone.isTag) setShowTags(true);
                            }}
                            class={`flex w-full items-center justify-between gap-2 py-1 text-left font-mono text-[12px] transition-[background-color,color] duration-150 ${
                              selectedBoneIndex() === b().index
                                ? 'bg-bg-3 text-accent'
                                : 'text-text-0 hover:bg-bg-2'
                            }`}
                          >
                            <span
                              class="min-w-0 truncate"
                              style={{ 'padding-left': `${Math.min(b().depth, 10) * 10}px` }}
                            >
                              {b().depth > 0 ? '└ ' : ''}
                              {b().name}
                            </span>
                            <span class="tabular shrink-0 text-[11px] text-text-2">
                              {b().isTag ? 'TAG · ' : ''}#{b().index}
                            </span>
                          </button>
                        )}
                      </For>
                    </div>
                  </section>
                </Show>

                <Show when={sideTab() === 'attach'}>
                  <AttachmentsPanel
                    boneNames={activeBoneNames()}
                    attachments={attachments()}
                    onAdd={(model, tag) =>
                      setAttachments((prev) => [...prev, { id: `att_${attachSeq++}`, model, tag }])
                    }
                    onRemove={(id) =>
                      setAttachments((prev) => prev.filter((item) => item.id !== id))
                    }
                    onClear={() => setAttachments([])}
                  />
                </Show>

                <Show when={sideTab() === 'anims'}>
                  <section class="flex flex-col gap-2.5 p-4">
                    <div
                      class="grid grid-cols-2 overflow-hidden rounded border border-border bg-bg-0 text-[12px]"
                      role="group"
                    >
                      <button
                        type="button"
                        title="Only animations that fit this model's bones"
                        onClick={() => setAnimScope('compatible')}
                        class={`h-7 transition-[background-color,color] duration-150 ${
                          animScope() === 'compatible'
                            ? 'bg-bg-3 font-medium text-text-0'
                            : 'text-text-2 hover:text-text-0'
                        }`}
                      >
                        Compatible ({compatibleAnims().length})
                      </button>
                      <button
                        type="button"
                        title="Every animation, also ones that may not fit"
                        onClick={() => setAnimScope('all')}
                        class={`h-7 transition-[background-color,color] duration-150 ${
                          animScope() === 'all'
                            ? 'bg-bg-3 font-medium text-text-0'
                            : 'text-text-2 hover:text-text-0'
                        }`}
                      >
                        All ({allXAnims().length})
                      </button>
                    </div>

                    <input
                      type="text"
                      placeholder="Filter XAnims (e.g. stand, reload, walk)..."
                      title="Show only the animations with this text in the name"
                      value={animFilter()}
                      onInput={(e) => setAnimFilter(e.currentTarget.value)}
                      class="h-7 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-0 placeholder:text-text-2"
                    />

                    <Show
                      when={xanimsStatus() !== 'loading'}
                      fallback={<p class="text-[12px] text-text-2">Loading XAnim catalog...</p>}
                    >
                      <div class="divide-y divide-border border-y border-border">
                        <For
                          each={visibleAnims()}
                          keyed={(item) => item.entry.id}
                          fallback={
                            <p class="py-2 text-[12px] text-text-2">No matching animations</p>
                          }
                        >
                          {(item) => (
                            <button
                              type="button"
                              title="Play or stop this animation"
                              onClick={() => {
                                const id = item().entry.id;
                                setActiveAnimId((cur) => (cur === id ? null : id));
                              }}
                              class={`flex w-full flex-col gap-0.5 py-1.5 text-left transition-[background-color,color] duration-150 ${
                                activeAnimId() === item().entry.id
                                  ? 'bg-bg-3 px-2 text-accent'
                                  : 'text-text-0 hover:bg-bg-2'
                              }`}
                            >
                              <div class="flex items-center justify-between gap-2">
                                <span class="min-w-0 truncate font-mono text-[12px]">
                                  {item().entry.id}
                                </span>
                                <Show when={item().entry.looping}>
                                  <span class="shrink-0 text-[11px] text-cyan">Loop</span>
                                </Show>
                              </div>
                              <div class="tabular flex items-center gap-2 text-[11px] text-text-2">
                                <span>
                                  {item().entry.frames}f @ {item().entry.fps}fps
                                </span>
                                <span>{item().entry.duration.toFixed(2)}s</span>
                                <Show when={item().matchedBones > 0}>
                                  <span class="ml-auto text-green">
                                    {item().matchedBones}/{item().totalAnimBones} bones
                                  </span>
                                </Show>
                              </div>
                            </button>
                          )}
                        </For>
                      </div>
                    </Show>
                  </section>
                </Show>

                <Show when={sideTab() === 'materials'}>
                  <MaterialsPanel
                    lodIndex={lodIndex()}
                    surfaces={loadedInfo()?.surfaces ?? []}
                    fallbackMats={entryRefs()?.mats ?? []}
                    referencedTexs={entryRefs()?.texs ?? []}
                    hiddenSurfaces={hiddenSurfaces()}
                    soloSurface={soloSurface()}
                    onToggleHide={handleToggleHideSurface}
                    onToggleSolo={handleToggleSoloSurface}
                    onCopy={copyText}
                    copiedText={copied()}
                    onCloseStudio={() => props.onSelectId(null)}
                  />
                </Show>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </Portal>
  );
}

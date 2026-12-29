import { Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { Portal } from '@solidjs/web';
import { triggerDownload } from '../../lib/dds';
import { readGameFile, vfsError, vfsRevision } from '../../lib/sources';
import { IconChevronLeft, IconChevronRight, IconClose } from '../../components/Icons';
import { refsLoaded, textureRefs, texturesByMaterial } from './store';
import type { CubeFacesData } from './CubePreview3D';
import type {
  CubeLayoutMode,
  DecodeWorkerPayload,
  DecodeWorkerRequest,
  DecodeWorkerResponse,
  HistogramStats,
} from './iwiDecode.worker';
import { TextureMetaPanel, type MaterialPeer } from './TextureMetaPanel';
import {
  TextureStage,
  type ChannelMode,
  type CompareSurface,
  type DecodedSurface,
} from './TextureStage';
import type { BackdropMode, TextureEntry } from './types';

function defaultChannelFor(entry: TextureEntry): ChannelMode {
  if (entry.type === 1 || entry.idLower.includes('-gggr')) return 'normal';
  if (entry.type === 2) return 'rgb';
  return 'composite';
}

function bindInspectorKeys(
  getDialogEl: () => HTMLDivElement | undefined,
  onClose: () => void,
  onPrev: () => void,
  onNext: () => void,
): () => void {
  const onKey = (e: KeyboardEvent) => {
    const dialogEl = getDialogEl();
    if (dialogEl) {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs.length > 1 && dialogs[dialogs.length - 1] !== dialogEl) return;
    }
    const tag = document.activeElement?.tagName;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onPrev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onNext();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

export default function TextureInspector(props: {
  entry: TextureEntry;
  filteredList: readonly TextureEntry[];
  backdrop: BackdropMode;
  onBackdropChange: (b: BackdropMode) => void;
  onSelectId: (id: string | null) => void;
}) {
  const [loadState, setLoadState] = createSignal<'loading' | 'ready' | 'fallback'>('loading');
  const [loadError, setLoadError] = createSignal('');
  const [attempt, setAttempt] = createSignal(0);
  const [rawBytes, setRawBytes] = createSignal<Uint8Array | null>(null);
  const [mipSizes, setMipSizes] = createSignal<readonly { width: number; height: number }[]>([]);
  const [facesCount, setFacesCount] = createSignal<number>(1);
  const [mipLevel, setMipLevel] = createSignal<number>(0);
  const [cubeMode, setCubeMode] = createSignal<CubeLayoutMode | '3d'>('sheet');
  const [faceIndex, setFaceIndex] = createSignal<number>(0);
  const [channel, setChannel] = createSignal<ChannelMode>('composite');
  const [surface, setSurface] = createSignal<DecodedSurface | null>(null);
  const [histogram, setHistogram] = createSignal<HistogramStats | null>(null);
  const [cubeFaces3D, setCubeFaces3D] = createSignal<CubeFacesData | null>(null);
  const [compareSurface, setCompareSurface] = createSignal<CompareSurface | null>(null);
  const [compareId, setCompareId] = createSignal<string | null>(null);

  let viewCanvasEl: HTMLCanvasElement | null = null;
  let dialogEl: HTMLDivElement | undefined;
  let worker: Worker | null = null;
  let nextReqId = 1;
  const pending = new Map<
    number,
    { resolve: (res: DecodeWorkerResponse) => void; reject: (err: Error) => void }
  >();

  const ensureWorker = (): Worker => {
    if (worker) return worker;
    const w = new Worker(new URL('./iwiDecode.worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (e: MessageEvent<DecodeWorkerResponse>) => {
      const msg = e.data;
      const waiter = pending.get(msg.reqId);
      if (!waiter) return;
      pending.delete(msg.reqId);
      if (!msg.ok) waiter.reject(new Error(msg.error));
      else waiter.resolve(msg);
    });
    worker = w;
    return w;
  };

  const callWorker = (
    req: DecodeWorkerPayload,
    transfer: Transferable[] = [],
  ): Promise<DecodeWorkerResponse> => {
    const reqId = nextReqId++;
    const payload: DecodeWorkerRequest = { ...req, reqId };
    return new Promise((resolve, reject) => {
      pending.set(reqId, { resolve, reject });
      ensureWorker().postMessage(payload, transfer);
    });
  };

  const currentIndex = createMemo(() =>
    props.filteredList.findIndex((x) => x.id === props.entry.id),
  );
  const prevItem = createMemo(() => {
    const idx = currentIndex();
    return idx > 0 ? props.filteredList[idx - 1] : null;
  });
  const nextItem = createMemo(() => {
    const idx = currentIndex();
    return idx >= 0 && idx + 1 < props.filteredList.length ? props.filteredList[idx + 1] : null;
  });

  onSettled(() => {
    const unbind = bindInspectorKeys(
      () => dialogEl,
      () => props.onSelectId(null),
      () => {
        const p = prevItem();
        if (p) props.onSelectId(p.id);
      },
      () => {
        const n = nextItem();
        if (n) props.onSelectId(n.id);
      },
    );
    return () => {
      unbind();
      worker?.terminate();
      worker = null;
      for (const waiter of pending.values()) {
        waiter.reject(new Error('Inspector closed'));
      }
      pending.clear();
    };
  });

  createEffect(
    () => props.entry,
    (entry) => {
      setChannel(defaultChannelFor(entry));
      setMipLevel(0);
      setCubeMode('sheet');
      setFaceIndex(0);
      setCompareSurface(null);
      setCompareId(null);
      setCubeFaces3D(null);
    },
  );

  let loadGen = 0;
  createEffect(
    () => ({ file: props.entry.file, rev: vfsRevision(), attempt: attempt() }),
    ({ file }) => {
      const gen = ++loadGen;
      setLoadState('loading');
      setRawBytes(null);
      setSurface(null);
      setHistogram(null);
      setMipSizes([]);
      setFacesCount(1);
      setCubeFaces3D(null);

      void (async () => {
        try {
          const bytes = await readGameFile(file);
          if (gen !== loadGen) return;
          if (!bytes) {
            setLoadError(vfsError() ?? `${file} is not in the game files.`);
            setLoadState('fallback');
            return;
          }
          setRawBytes(bytes);
          const copy = bytes.slice();
          const res = await callWorker({ kind: 'load', slot: 'main', bytes: copy }, [copy.buffer]);
          if (gen !== loadGen || !res.ok || res.kind !== 'load') return;
          setMipSizes(res.mipSizes);
          setFacesCount(res.faces);
          setLoadState('ready');
        } catch (err) {
          if (gen !== loadGen) return;
          setLoadError(err instanceof Error ? err.message : String(err));
          setLoadState('fallback');
        }
      })();
    },
  );

  let surfGen = 0;
  createEffect(
    () => ({
      ready: loadState() === 'ready',
      mip: mipLevel(),
      mode: cubeMode(),
      face: faceIndex(),
      faces: facesCount(),
    }),
    (st) => {
      if (!st.ready) return;
      const gen = ++surfGen;
      void (async () => {
        try {
          if (st.mode === '3d' && st.faces === 6) {
            const res = await callWorker({ kind: 'faces', mip: st.mip });
            if (gen !== surfGen || !res.ok || res.kind !== 'faces') return;
            setCubeFaces3D({ width: res.width, height: res.height, faces: res.faces });
            return;
          }
          const layout: CubeLayoutMode = st.mode === '3d' ? 'sheet' : st.mode;
          const res = await callWorker({
            kind: 'surface',
            slot: 'main',
            mip: st.mip,
            face: st.face,
            layout,
          });
          if (gen !== surfGen || !res.ok || res.kind !== 'surface') return;
          setSurface({ width: res.width, height: res.height, rgba: res.rgba });
          setHistogram(res.histogram);
        } catch {
          // Keep last valid surface on transient cancellation
        }
      })();
    },
  );

  const entryRefs = createMemo(() => textureRefs()[props.entry.id]);

  const peers = createMemo<readonly MaterialPeer[]>(() => {
    const myMats = entryRefs()?.mats;
    if (!myMats || myMats.length === 0) return [];
    const byMat = texturesByMaterial();
    const found: MaterialPeer[] = [];
    const seenIds = new Set<string>([props.entry.id]);

    for (const [m] of myMats) {
      const candidates = byMat.get(m);
      if (!candidates) continue;
      for (const c of candidates) {
        if (seenIds.has(c.id)) continue;
        seenIds.add(c.id);
        found.push({ id: c.id, slot: c.slot, material: m });
        if (found.length >= 12) return found;
      }
    }
    return found;
  });

  const handleComparePeer = (peerId: string, label: string) => {
    if (compareId() === peerId) {
      setCompareId(null);
      setCompareSurface(null);
      return;
    }
    setCompareId(peerId);
    void (async () => {
      try {
        const bytes = await readGameFile(`images/${peerId}.iwi`);
        if (!bytes || compareId() !== peerId) return;
        const copy = bytes.slice();
        const loaded = await callWorker({ kind: 'load', slot: 'compare', bytes: copy }, [
          copy.buffer,
        ]);
        if (!loaded.ok || compareId() !== peerId) return;
        const surf = await callWorker({
          kind: 'surface',
          slot: 'compare',
          mip: 0,
          face: 0,
          layout: 'face',
        });
        if (!surf.ok || surf.kind !== 'surface' || compareId() !== peerId) return;
        setCompareSurface({
          label,
          width: surf.width,
          height: surf.height,
          rgba: surf.rgba,
          isNormal: peerId.toLowerCase().includes('-gggr') || label.startsWith('normalMap'),
        });
      } catch {
        setCompareId(null);
        setCompareSurface(null);
      }
    })();
  };

  const handleDownloadRawPng = () => {
    const surf = surface();
    if (!surf) return;
    const off = document.createElement('canvas');
    off.width = surf.width;
    off.height = surf.height;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    const pixels = new Uint8ClampedArray(new ArrayBuffer(surf.rgba.length));
    pixels.set(surf.rgba);
    ctx.putImageData(new ImageData(pixels, surf.width, surf.height), 0, 0);
    off.toBlob((blob) => {
      if (blob) triggerDownload(`${props.entry.id}.png`, blob, 'image/png');
    }, 'image/png');
  };

  const handleDownloadViewPng = () => {
    const canvas = viewCanvasEl;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) triggerDownload(`${props.entry.id}_view.png`, blob, 'image/png');
    }, 'image/png');
  };

  const handleDownloadDds = () => {
    void (async () => {
      const res = await callWorker({ kind: 'dds' });
      if (res.ok && res.kind === 'dds') {
        triggerDownload(`${props.entry.id}.dds`, res.bytes);
      }
    })();
  };

  const handleDownloadIwi = () => {
    const bytes = rawBytes();
    if (!bytes) return;
    triggerDownload(`${props.entry.id}.iwi`, bytes);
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
          class="flex h-[94vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-md border border-border-strong bg-bg-1 shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
        >
          <header class="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-bg-1 px-4">
            <div class="flex min-w-0 items-baseline gap-3">
              <h2 class="truncate text-[15px] font-semibold text-text-0">{props.entry.pretty}</h2>
              <span class="hidden truncate font-mono text-[12px] text-text-2 sm:inline">
                {props.entry.file}
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <Show when={currentIndex() >= 0}>
                <span class="tabular mr-1 text-[12px] text-text-2">
                  {currentIndex() + 1} / {props.filteredList.length}
                </span>
              </Show>
              <button
                type="button"
                disabled={!prevItem()}
                onClick={() => {
                  const p = prevItem();
                  if (p) props.onSelectId(p.id);
                }}
                title="Previous texture (Left Arrow)"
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
                title="Next texture (Right Arrow)"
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
            <TextureStage
              entry={props.entry}
              loadState={loadState()}
              loadError={loadError()}
              onRetry={() => setAttempt((n) => n + 1)}
              surface={surface()}
              mipSizes={mipSizes()}
              mipLevel={mipLevel()}
              onMipChange={(m) => setMipLevel(m)}
              facesCount={facesCount()}
              cubeMode={cubeMode()}
              faceIndex={faceIndex()}
              cubeFaces3D={cubeFaces3D()}
              onCubeViewChange={(mode, face) => {
                setCubeMode(mode);
                setFaceIndex(face);
              }}
              channel={channel()}
              onChannelChange={(c) => setChannel(c)}
              backdrop={props.backdrop}
              onBackdropChange={(b) => props.onBackdropChange(b)}
              compareSurface={compareSurface()}
              onClearCompare={() => {
                setCompareId(null);
                setCompareSurface(null);
              }}
              onCanvasRef={(el) => {
                viewCanvasEl = el;
              }}
            />

            <TextureMetaPanel
              entry={props.entry}
              refs={entryRefs()}
              refsReady={refsLoaded()}
              peers={peers()}
              histogram={histogram()}
              rawByteLength={rawBytes()?.byteLength ?? null}
              canExportDecoded={loadState() === 'ready' && Boolean(surface())}
              canExportRaw={loadState() === 'ready' && Boolean(rawBytes())}
              activeCompareId={compareId()}
              onDownloadRawPng={handleDownloadRawPng}
              onDownloadViewPng={handleDownloadViewPng}
              onDownloadDds={handleDownloadDds}
              onDownloadIwi={handleDownloadIwi}
              onSelectTexture={(id) => props.onSelectId(id)}
              onComparePeer={handleComparePeer}
              onCloseInspector={() => props.onSelectId(null)}
            />
          </div>
        </div>
      </div>
    </Portal>
  );
}

import { Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import type { MatchReport } from '@cod2-studio/analytics';
import { initGameFiles, vfsRevision } from '../../lib/sources';
import { BUTTON, Segmented, Toggle } from '../effects/parts';
import { time } from './clock';
import { HEAT_GRADIENT, drawHeat, heatPoints, type HeatMode } from './heat';
import { drawMap, type View } from './mapDraw';
import { drawWalked, loadMapImages, walkedArea, type MapArea, type MapImage } from './mapImage';
import { filteredKills, pickedPlayer, pickedRound, playerName, setPickedPlayer } from './store';

const MAX_ZOOM = 12;
const MARGIN = 12;
const CLICK_PX = 16;

const HEAT_MODES = [
  { id: 'off', label: 'Off', title: 'No heat map' },
  { id: 'deaths', label: 'Deaths', title: 'Where players died' },
  { id: 'kills', label: 'Kills', title: 'Where the killers stood' },
  { id: 'time', label: 'Time', title: 'Where players spent their time' },
] as const;

/** The map from above with everybody on it. Works without any game file. */
export function TacticalMap(props: { report: MatchReport }) {
  let canvas: HTMLCanvasElement | undefined;
  let players: ReturnType<typeof drawMap> = [];
  let drag: { x: number; y: number; moved: boolean } | null = null;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [zoom, setZoom] = createSignal({ scale: 1, x: 0, y: 0 });
  const [heatMode, setHeatMode] = createSignal<HeatMode>('off');
  const [names, setNames] = createSignal(true);
  const [trails, setTrails] = createSignal(true);
  const [kills, setKills] = createSignal(true);
  const [loadedImage, setLoadedImage] = createSignal<{ of: MapArea; image: MapImage } | null>(null);

  const partIndex = createMemo(() =>
    Math.max(
      0,
      props.report.maps.findLastIndex((m) => m.start <= time()),
    ),
  );
  const part = createMemo(() => props.report.maps[partIndex()]);
  const area = createMemo(() => walkedArea(props.report, part()));
  const walked = createMemo(() => drawWalked(props.report, part(), area()));
  const image = createMemo(() => {
    const loaded = loadedImage();
    return loaded?.of === area() ? loaded.image : walked();
  });

  const note = () => {
    const { kind, standIn } = image();
    if (kind === 'walked') {
      return `No picture of ${part().map}: this is the ground the players walked on.`;
    }
    return standIn ? `${part().map} is missing: this is ${standIn}.` : '';
  };

  const heat = createMemo(() => {
    const round = pickedRound();
    const times = (round === null ? null : props.report.rounds[round]) ?? part();
    const filter = {
      player: pickedPlayer(),
      start: Math.max(times.start, part().start),
      end: Math.min(times.end, part().end),
    };
    return drawHeat(heatPoints(props.report, filteredKills(), heatMode(), filter), image());
  });

  // The zoom is of the map before
  createEffect(area, () => void setZoom({ scale: 1, x: 0, y: 0 }));

  createEffect(
    () => ({ map: part().map, area: area(), files: vfsRevision() }),
    ({ map, area: shown }) => {
      let isOld = false;
      void (async () => {
        const fs = await initGameFiles();
        if (!fs) return;
        for await (const loaded of loadMapImages(fs, map, shown)) {
          if (isOld) return;
          setLoadedImage({ of: shown, image: loaded });
        }
      })().catch((err: unknown) => console.warn(`No picture of ${map} from above`, err));
      return () => {
        isOld = true;
      };
    },
  );

  const view = createMemo<View>(() => {
    const { width, height } = size();
    const { scale, x, y } = zoom();
    const fit = Math.max(1, Math.min(width, height) - MARGIN * 2);
    const side = fit * scale;
    return { x: width / 2 + x * fit - side / 2, y: height / 2 + y * fit - side / 2, size: side };
  });

  createEffect(
    () => ({
      size: size(),
      view: view(),
      scene: {
        report: props.report,
        time: time(),
        image: image(),
        heat: heat(),
        player: pickedPlayer(),
        names: names(),
        trails: trails(),
        kills: kills(),
      },
    }),
    ({ size: { width, height }, view: shown, scene }) => {
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !width) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      players = drawMap(ctx, scene, shown);
    },
  );

  const fitSize = () => Math.max(1, Math.min(size().width, size().height) - MARGIN * 2);

  const zoomAt = (px: number, py: number, factor: number) =>
    setZoom((z) => {
      const scale = Math.min(MAX_ZOOM, Math.max(1, z.scale * factor));
      if (scale === 1) return { scale, x: 0, y: 0 };
      // The point under the pointer stays there
      const [cx, cy] = [(px - size().width / 2) / fitSize(), (py - size().height / 2) / fitSize()];
      const f = scale / z.scale;
      return { scale, x: cx + (z.x - cx) * f, y: cy + (z.y - cy) * f };
    });

  onSettled(() => {
    if (!canvas) return undefined;
    const el = canvas;
    const ro = new ResizeObserver(() =>
      setSize({ width: el.clientWidth, height: el.clientHeight }),
    );
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  });

  const nearest = (x: number, y: number) =>
    players
      .map((p) => ({ player: p.player, far: Math.hypot(p.x - x, p.y - y) }))
      .filter((p) => p.far < CLICK_PX)
      .toSorted((a, b) => a.far - b.far)[0];

  return (
    <div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg-0">
      <canvas
        ref={(el) => {
          canvas = el;
        }}
        role="img"
        aria-label={`Map ${part().map} from above with the players`}
        class="min-h-0 w-full flex-1 cursor-grab touch-none active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
          if (!drag.moved && Math.hypot(dx, dy) < 4) return;
          drag = { x: e.clientX, y: e.clientY, moved: true };
          setZoom((z) => ({ ...z, x: z.x + dx / fitSize(), y: z.y + dy / fitSize() }));
        }}
        onPointerUp={(e) => {
          const wasDrag = drag?.moved;
          drag = null;
          if (wasDrag) return;
          const box = e.currentTarget.getBoundingClientRect();
          const hit = nearest(e.clientX - box.left, e.clientY - box.top);
          if (hit) setPickedPlayer((id) => (id === hit.player ? null : hit.player));
        }}
        onPointerCancel={() => {
          drag = null;
        }}
      />

      <div class="flex flex-wrap items-center gap-1.5 border-t border-border bg-bg-1 px-2 py-1.5 text-[11px] text-text-2">
        <span>Heat map</span>
        <Segmented
          label="Heat map"
          options={HEAT_MODES}
          value={heatMode()}
          onChange={setHeatMode}
        />
        <Show when={heatMode() !== 'off'}>
          <span class="flex items-center gap-1" title="From few to many">
            few
            <span class="h-2 w-14 rounded-sm" style={{ background: HEAT_GRADIENT }} />
            many
          </span>
          <span class="max-w-40 truncate">
            {pickedPlayer() === null
              ? 'all players'
              : playerName(props.report, pickedPlayer() ?? -1)}
            {pickedRound() === null
              ? ''
              : `, round ${props.report.rounds[pickedRound() ?? 0]?.number}`}
          </span>
        </Show>
        <span class="ml-auto flex flex-wrap gap-1.5">
          <Toggle label="Names" title="Show the names" value={names()} onChange={setNames} />
          <Toggle
            label="Trails"
            title="Show the way of the last 5 seconds"
            value={trails()}
            onChange={setTrails}
          />
          <Toggle
            label="Kill lines"
            title="Show who killed whom for 5 seconds"
            value={kills()}
            onChange={setKills}
          />
          <button
            type="button"
            title="Show the whole map again. Zoom with the wheel, drag to move"
            disabled={zoom().scale === 1 && zoom().x === 0 && zoom().y === 0}
            onClick={() => setZoom({ scale: 1, x: 0, y: 0 })}
            class={BUTTON}
          >
            Whole map
          </button>
        </span>
      </div>
      <Show when={note()}>
        <p class="pointer-events-none absolute top-2 left-2 m-0 max-w-64 text-[11px] text-text-2">
          {note()}
        </p>
      </Show>
    </div>
  );
}

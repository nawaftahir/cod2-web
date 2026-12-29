import {
  ItemType,
  Key,
  Localization,
  MenuSystem,
  UiAssets,
  WebGLQuadRenderer,
  type ItemDef,
  type MenuDef,
} from '@cod2-web/ui';
import type { GameFileSystem } from '@cod2-web/vfs';
import { isUiScript, keyLabel, parseScript, type ScriptCall } from './source';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Where an item is on the stage, in CSS pixels. */
export interface ItemBox {
  /** -1 for an item of another menu. */
  readonly index: number;
  readonly menu: string;
  readonly rect: Box;
  /** Its text, where it is drawn. */
  readonly text: Box | null;
  /** The game puts something here that a menu file does not have. */
  readonly isFilled: boolean;
  readonly isShown: boolean;
}

export interface DvarValue {
  readonly name: string;
  readonly value: string;
  readonly by: 'you' | 'menu';
}

export interface LogEntry {
  readonly id: number;
  /** What ran it: `action of "yes"`, `onOpen`. */
  readonly when: string;
  readonly calls: readonly ScriptCall[];
  readonly count: number;
}

export interface StageEvents {
  readonly onLoad: (state: { isLoading: boolean; failed: readonly string[] }) => void;
  readonly onBoxes: (boxes: readonly ItemBox[]) => void;
  readonly onPick: (item: number | null) => void;
  readonly onScript: (when: string, calls: ScriptCall[]) => void;
  /** What the game prints in its console while a script runs. */
  readonly onPrint: (text: string) => void;
  readonly onDvars: (values: ReadonlyMap<string, DvarValue>) => void;
  /** Null while the menu is open, else the name of the one that is on top now, '' for none. */
  readonly onLeft: (top: string | null) => void;
}

const MAX_PIXEL_RATIO = 1.5;
const OUTSIDE = -100;

const KEYS: Readonly<Record<string, number>> = {
  ArrowUp: Key.UPARROW,
  ArrowDown: Key.DOWNARROW,
  ArrowLeft: Key.LEFTARROW,
  ArrowRight: Key.RIGHTARROW,
  Enter: Key.ENTER,
  Escape: Key.ESCAPE,
  Backspace: Key.BACKSPACE,
  Insert: Key.INS,
  Delete: Key.DEL,
  Home: Key.HOME,
  End: Key.END,
  PageUp: Key.PGUP,
  PageDown: Key.PGDN,
};

/** The game's number of a browser key, null for the ones the stage leaves alone. */
export function gameKey(key: string): number | null {
  if (key.length === 1) {
    const code = key.toLowerCase().charCodeAt(0);
    return code >= 32 && code < 127 ? code : null;
  }
  return Object.hasOwn(KEYS, key) ? KEYS[key] : null;
}

function scriptName(menu: MenuDef, item: ItemDef | null, script: string, isFirst: boolean): string {
  const of = isFirst ? '' : ` of ${menu.name}`;
  const when = Object.entries((item ?? menu).scripts).find(([, s]) => s === script)?.[0];
  if (when && item) return `${when} of ${item.name ? `"${item.name}"` : 'an item'}`;
  if (when) return when + of;
  const key = [menu, ...menu.items].flatMap((w) => w.execKeys).find((k) => k.script === script);
  return (key ? `key ${keyLabel(key.key)}` : 'script') + of;
}

/** The game's menus, telling every script they run. */
class LoggedMenus extends MenuSystem {
  onScript: StageEvents['onScript'] | null = null;
  findMenu: ((name: string) => MenuDef | undefined) | null = null;

  /** Other menus are taken in when a script names them. */
  override menu(name: string): MenuDef | undefined {
    const def = super.menu(name) ? undefined : this.findMenu?.(name);
    if (def) this.takeClosed(def);
    return super.menu(name);
  }

  takeClosed(def: MenuDef): void {
    this.take({ ...def, visible: false });
  }

  override findUiMenu(name: string): MenuDef | undefined {
    return this.menu(name);
  }

  take(def: MenuDef): void {
    // A menu changes as it runs: this is a copy
    this.registerMaterials(this.register({ menus: [structuredClone(def)], lists: [] }));
  }

  override runScript(menu: MenuDef, item: ItemDef | null, script: string | undefined): void {
    if (script && this.onScript) {
      this.onScript(scriptName(menu, item, script, menu === this.uiMenus[0]), parseScript(script));
    }
    super.runScript(menu, item, script);
  }
}

/** UI_OwnerDrawVisible: the only two flags the game looks at. */
function flagsVisible(flags: number, netSource: number): boolean {
  return !((flags & 4 && netSource !== 2) || (flags & 0x1000 && netSource === 2));
}

/** Draws one menu on a canvas and gives it the mouse and the keys, like the game does. */
export class MenuStage {
  private readonly canvas = document.createElement('canvas');
  private readonly renderer: WebGLQuadRenderer;
  private readonly resizer: ResizeObserver;
  private readonly values = new Map<string, DvarValue>();
  private readonly failed = new Set<string>();
  private assets: UiAssets | null = null;
  private localization: Localization | null = null;
  private fs: GameFileSystem | null = null;
  private loadRun = 0;
  private isLoadingTexts = false;
  private ui: LoggedMenus | null = null;
  private menu: MenuDef | null = null;
  private def: MenuDef | null = null;
  private findMenu: LoggedMenus['findMenu'] = null;
  private under: MenuDef | null = null;
  private beside: readonly MenuDef[] = [];
  private aspect = 4 / 3;
  private isTrying = false;
  private showAll = false;
  private selected: number | null = null;
  private lastPick: { x: number; y: number } | null = null;
  private frame = 0;
  private loadKey = '';
  private boxKey = '';
  private left: string | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly on: StageEvents,
  ) {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl) throw new Error('This browser can not draw menus: it has no WebGL 2.');
    this.renderer = new WebGLQuadRenderer(gl);
    this.canvas.className = 'block';
    host.append(this.canvas);
    this.resizer = new ResizeObserver(() => this.resize());
    if (host.parentElement) this.resizer.observe(host.parentElement);

    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.renderer.restore();
      this.draw();
    });
    document.addEventListener('visibilitychange', this.draw);
    host.addEventListener('pointermove', this.onMove);
    host.addEventListener('pointerleave', this.onLeave);
    host.addEventListener('pointerdown', this.onButton);
    host.addEventListener('pointerup', this.onButton);
    host.addEventListener('contextmenu', this.onMenu);
    host.addEventListener('keydown', this.onKey);
    host.addEventListener('focus', this.draw);
  }

  dispose(): void {
    this.loadRun++;
    this.resizer.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    document.removeEventListener('visibilitychange', this.draw);
    this.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  /** The images, fonts and texts come from these files. Asked again, what failed is loaded again. */
  async setFiles(fs: GameFileSystem): Promise<void> {
    const run = ++this.loadRun;
    this.failed.clear();
    const watched = Object.create(fs, {
      tryRead: {
        value: async (path: string) => {
          try {
            return await fs.tryRead(path);
          } catch (err) {
            if (run === this.loadRun) this.failed.add(path);
            throw err;
          }
        },
      },
    }) as GameFileSystem;
    this.fs = watched;
    this.assets = new UiAssets(watched);
    this.isLoadingTexts = true;
    this.open(true);
    const texts = await Localization.load(fs);
    if (run !== this.loadRun) return;
    this.localization = texts;
    this.isLoadingTexts = false;
    if (texts.loadError) this.failed.add('localizedstrings');
    if (this.ui) this.ui.localization = texts;
    this.draw();
  }

  /** True when the game has a text for a reference, or while that is not known. */
  hasText(reference: string): boolean {
    return !this.localization || this.localization.get(reference) !== undefined;
  }

  /** The menu to show, and where the ones it opens come from. An edit of it is not told in the log. */
  setMenu(def: MenuDef | null, findMenu: (name: string) => MenuDef | undefined, isEdit = false) {
    this.def = def;
    this.findMenu = findMenu;
    this.lastPick = null;
    this.open(isEdit);
  }

  /** Other menus to show with it: one to open before it, and ones that are drawn as well. */
  setCompany(under: MenuDef | null, beside: readonly MenuDef[]): void {
    this.under = under;
    this.beside = beside;
  }

  /** Opens the menu as it is in its file. */
  open(isQuiet = false): void {
    if (!this.fs || !this.assets) return;
    const cursor = this.ui ? [this.ui.cursorX, this.ui.cursorY] : [OUTSIDE, OUTSIDE];
    const ui: LoggedMenus = new LoggedMenus(this.fs, this.renderer, {
      assets: this.assets,
      dvars: {
        get: (name) => this.values.get(name.toLowerCase())?.value,
        set: (name, value) => this.store(name, String(value), 'menu'),
      },
      onUiScript: (name) => isUiScript(name),
      onPrint: (text) => {
        if (ui.onScript) this.on.onPrint(text.trim());
      },
      ownerDrawVisible: (flags) =>
        flagsVisible(flags, Number(this.values.get('ui_netsource')?.value ?? 0)),
    });
    ui.localization = this.localization;
    ui.findMenu = this.findMenu;
    [ui.cursorX, ui.cursorY] = cursor;
    this.ui = ui;
    if (this.def) ui.take(this.def);
    this.menu = ui.uiMenus[0] ?? null;
    for (const def of this.beside) ui.take(def);
    if (!isQuiet) ui.onScript = this.on.onScript;
    const mine = [...this.values].filter(([, v]) => v.by === 'you');
    ui.catcher = true;
    if (this.under) {
      ui.takeClosed(this.under);
      ui.openMenu(this.under.name);
    }
    if (this.menu) ui.menusOpen(this.menu);
    for (const [key, value] of mine) this.values.set(key, value);
    this.on.onDvars(new Map(this.values));
    ui.onScript = this.on.onScript;
    this.draw();
  }

  private store(name: string, value: string, by: DvarValue['by']): void {
    this.values.set(name.toLowerCase(), { name, value, by });
    this.on.onDvars(new Map(this.values));
    this.draw();
  }

  /** A test value, null for a dvar that does not exist. */
  setDvar(name: string, value: string | null): void {
    if (value !== null) {
      this.store(name, value, 'you');
      return;
    }
    this.values.delete(name.toLowerCase());
    this.on.onDvars(new Map(this.values));
    this.draw();
  }

  clearDvars(): void {
    this.values.clear();
    this.on.onDvars(new Map());
    this.draw();
  }

  setView(isWide: boolean, isTrying: boolean, showAll: boolean, selected: number | null): void {
    this.isTrying = isTrying;
    this.showAll = showAll;
    this.selected = selected;
    if (this.ui && !isTrying) this.ui.cursorX = this.ui.cursorY = OUTSIDE;
    this.aspect = isWide ? 16 / 9 : 4 / 3;
    this.resize();
  }

  private resize(): void {
    const room = this.host.parentElement;
    if (!room) return;
    const width = Math.floor(Math.min(room.clientWidth, room.clientHeight * this.aspect));
    const height = Math.round(width / this.aspect);
    if (width < 1) return;
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio);
    this.host.style.width = this.canvas.style.width = `${width}px`;
    this.host.style.height = this.canvas.style.height = `${height}px`;
    const real = [Math.round(width * ratio), Math.round(height * ratio)];
    if (this.canvas.width !== real[0] || this.canvas.height !== real[1]) {
      [this.canvas.width, this.canvas.height] = real;
      // A new size clears the canvas: draw before it is shown
      this.render();
    }
    this.draw();
  }

  private readonly draw = (): void => {
    if (this.frame === 0 && !document.hidden) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.render();
      });
    }
  };

  private render(): void {
    const { ui, assets } = this;
    const { gl } = this.renderer;
    if (!ui || !assets || gl.isContextLost()) return;
    gl.clearColor(0.13, 0.14, 0.16, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.renderer.begin();
    ui.catcher = true;
    ui.paint(performance.now());
    this.renderer.end();
    this.tellLoad(assets);
    this.tellBoxes();
    const top = ui.stack.findLast((m) => m.visible)?.name ?? '';
    const left = !this.menu || this.menu.visible ? null : top;
    if (left !== this.left) this.on.onLeft((this.left = left));

    const isUsed = this.isTrying && this.host.matches(':hover, :focus');
    const isFading = ui.stack.some((m) => m.items.some((i) => i.fadingIn || i.fadingOut));
    if (assets.pending > 0 || isUsed || isFading) this.draw();
  }

  private tellLoad(assets: UiAssets): void {
    const isLoading = assets.pending > 0 || this.isLoadingTexts;
    const key = `${isLoading} ${this.failed.size}`;
    if (key === this.loadKey) return;
    this.loadKey = key;
    this.on.onLoad({ isLoading, failed: [...this.failed] });
  }

  private boxOf(index: number, menu = this.menu): ItemBox | null {
    const { ui } = this;
    const item = menu?.items[index];
    if (!ui || !menu || !item) return null;
    const scale = this.canvas.clientWidth / this.canvas.width;
    const css = (r: Box): Box => ({
      x: r.x * scale,
      y: r.y * scale,
      w: r.w * scale,
      h: r.h * scale,
    });
    const isFilled = item.type === ItemType.OwnerDraw || item.type === ItemType.ListBox;
    const rect = ui.painter.itemRect(menu, item);
    const t = item.textRect;
    return {
      index: menu === this.menu ? index : -1,
      menu: menu.name,
      isFilled,
      rect: css(ui.placement.place(rect, rect.horizontal, rect.vertical)),
      // The y of a text is its baseline
      text: t ? css(ui.placement.place({ ...t, y: t.y - t.h }, t.horizontal, t.vertical)) : null,
      isShown:
        menu.visible &&
        item.visible &&
        ui.painter.shownViaDvar(item) &&
        ui.ownerDrawVisible(item.ownerDrawFlag),
    };
  }

  private tellBoxes(): void {
    // Of the menus around it only what the page can not draw
    const others = (this.ui?.uiMenus ?? [])
      .filter((m) => m !== this.menu && m.visible)
      .flatMap((m) => m.items.map((_, i) => this.boxOf(i, m)))
      .filter((b) => b !== null)
      .filter((b) => b.isShown && b.isFilled && !this.isTrying);
    const own = (this.menu?.items ?? [])
      .map((_, i) => this.boxOf(i))
      .filter((b) => b !== null)
      .filter(
        (b) =>
          b.index === this.selected ||
          (b.isShown && (this.showAll || (b.isFilled && !this.isTrying))),
      );
    const boxes = [...others, ...own];
    const key = JSON.stringify(boxes);
    if (key === this.boxKey) return;
    this.boxKey = key;
    this.on.onBoxes(boxes);
  }

  /** The point of the mouse in CSS pixels of the stage. */
  private point(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private moveCursor(e: PointerEvent): void {
    const { x, y } = this.point(e);
    this.ui?.mouseMove((x / this.canvas.clientWidth) * 640, (y / this.canvas.clientHeight) * 480);
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.isTrying) return;
    this.moveCursor(e);
    this.draw();
  };

  private readonly onLeave = (): void => {
    if (this.ui) this.ui.cursorX = this.ui.cursorY = OUTSIDE;
    this.draw();
  };

  private readonly onMenu = (e: Event): void => {
    if (this.isTrying) e.preventDefault();
  };

  private readonly onButton = (e: PointerEvent): void => {
    if (this.isTrying) {
      const button = [Key.MOUSE1, Key.MOUSE3, Key.MOUSE2][e.button];
      if (button === undefined) return;
      this.moveCursor(e);
      this.ui?.keyEvent(button, e.type === 'pointerdown');
      this.draw();
    } else if (e.type === 'pointerdown' && e.button === 0) {
      this.pick(this.point(e));
    }
  };

  /** The item at a point. Again at the same point: the one below it. */
  private pick(p: { x: number; y: number }): void {
    const has = (b: Box | null) =>
      b !== null && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    const hits = (this.menu?.items ?? [])
      .map((_, i) => this.boxOf(i))
      .filter((b) => b !== null)
      .filter((b) => b.isShown && (has(b.rect) || has(b.text)))
      .map((b) => b.index)
      .toReversed();
    const last = this.lastPick;
    const isAgain = last !== null && Math.hypot(last.x - p.x, last.y - p.y) < 4;
    const at = isAgain && this.selected !== null ? hits.indexOf(this.selected) + 1 : 0;
    this.lastPick = p;
    this.on.onPick(hits[at] ?? hits[0] ?? null);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const key = gameKey(e.key);
    if (!this.isTrying || key === null || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    this.ui?.keyEvent(key, true);
    this.ui?.keyEvent(key, false);
    this.draw();
  };
}

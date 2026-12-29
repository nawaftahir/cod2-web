import type { UiAssets, UiFont, UiMaterial } from './assets.js';
import { ItemAlign, ItemType, WindowBorder, WindowStyle, type ItemDef, type MenuDef, type MenuRect, type WindowDef } from './menu.js';
import type { ScreenPlacement } from './placement.js';
import type { Color, QuadRenderer } from './renderer.js';
import { drawText, normalizedTextScale, textWidth, TextStyle } from './text.js';

/** What menus read from the game: dvars, localized strings, owner draws. */
export interface MenuContext {
    /** Value of a dvar as a string, undefined when it does not exist. */
    dvar(name: string): string | undefined;
    /** A localized string by its reference (`MENU_START` for `@MENU_START`); return the reference when unknown. */
    localize?(reference: string): string;
    /** Owner draw flags (`ownerdrawFlag`) the game shows now. */
    ownerDrawVisible?(flags: number): boolean;
    /**
     * Draws an owner draw item (HUD elements such as the compass, ammo, health). `rect` is the item rectangle in virtual
     * coordinates with its alignment.
     */
    ownerDraw?(item: ItemDef, rect: MenuRect, painter: MenuPainter): void;
    /** The part of the load done for `WINDOW_STYLE_LOADBAR` (`UI_DrawLoadBar`: `Hunk_Used() / com_expectedHunkUsage`), 0 .. 1. */
    loadBarFraction?(): number;
}

/** Item types that edit text when activated (`Item_IsEditFieldDef`). */
export const EDIT_FIELD_TYPES = new Set([ItemType.EditField, ItemType.NumericField, ItemType.ValidFileField, ItemType.DecimalField, ItemType.UpperEditField]);

/** The fonts the UI registers (`UI_AssetCache`). */
export interface UiFonts {
    big: UiFont;
    small: UiFont;
    console: UiFont;
    bold: UiFont;
    normal: UiFont;
    extraBig: UiFont;
}

/** The fonts of `UI_AssetCache`, registered. */
export function registerUiFonts(assets: UiAssets): UiFonts {
    return {
        big: assets.font('bigFont'), small: assets.font('smallFont'), console: assets.font('consoleFont'),
        bold: assets.font('boldFont'), normal: assets.font('normalFont'), extraBig: assets.font('extraBigFont'),
    };
}

/** The text sizes that switch fonts (`ui_smallFont`, `ui_bigFont`, `ui_extraBigFont`). */
export interface FontSizes {
    readonly smallFont: number;
    readonly bigFont: number;
    readonly extraBigFont: number;
}

/** The game's defaults of the text sizes that switch fonts (`UI_Init`'s registration). */
export const DEFAULT_FONT_SIZES: FontSizes = { smallFont: 0.25, bigFont: 0.4, extraBigFont: 0.55 };

/**
 * The font `UI_GetFontHandle` picks by the real text scale (the text scale times the screen's): the small font up to
 * `smallFont`; `bold` (`UI_FONT_BOLD`) the bold font from `bigFont`, else the big font from `bigFont` and the extra big
 * one from `extraBigFont`; the normal font between.
 */
export function scaledFont(fonts: UiFonts, sizes: FontSizes, real: number, bold: boolean): UiFont {
    if (real <= sizes.smallFont) {
        return fonts.small;
    }
    if (bold) {
        return real >= sizes.bigFont ? fonts.bold : fonts.normal;
    }
    if (real >= sizes.extraBigFont) {
        return fonts.extraBig;
    }
    return real < sizes.bigFont ? fonts.normal : fonts.big;
}

/**
 * Paints menus like `Menu_Paint` / `Item_Paint` / `Window_Paint` with virtual 640 x 480 coordinates. Also the drawing
 * helpers owner draws use (`drawPic`, `drawText`).
 */
export class MenuPainter {
    readonly fonts: UiFonts;
    readonly white: UiMaterial;
    /** Milliseconds, for blinking and pulsing. */
    time = 0;
    /** Text sizes that switch fonts (`ui_smallFont`, `ui_bigFont`, `ui_extraBigFont`: the client's dvars once set). */
    fontSizes: FontSizes = DEFAULT_FONT_SIZES;
    /**
     * The display context's blur radius (`displayContextDef_t::blurRadiusOut`): `Menu_PaintAll` sets it to 0, every menu
     * `Menu_Paint` draws adds its `blurWorld` to it (the root of the sum of their squares).
     */
    blurRadius = 0;

    constructor(readonly assets: UiAssets, readonly renderer: QuadRenderer, readonly placement: ScreenPlacement, readonly context: MenuContext) {
        this.fonts = registerUiFonts(assets);
        this.white = assets.material('white');
    }

    /** `UI_GetFontHandle`: the font for a `textfont` and text scale. */
    font(textFont: number, scale: number): UiFont {
        const f = this.fonts;
        if (textFont === 2) {
            return f.big;
        }
        if (textFont === 3) {
            return f.small;
        }
        if (textFont === 5) {
            return f.console;
        }
        return scaledFont(f, this.fontSizes, scale * this.placement.scaleY, textFont === 4);
    }

    /** `UI_TextWidth`: width of text in virtual units. */
    textWidth(text: string, font: UiFont, scale: number): number {
        return font.font ? textWidth(font.font, text) * normalizedTextScale(font.font, scale) : 0;
    }

    /** `UI_TextHeight`. */
    textHeight(font: UiFont, scale: number): number {
        return font.font ? font.font.pixelHeight * normalizedTextScale(font.font, scale) : 0;
    }

    /** `UI_DrawText`: text with its baseline at a virtual position. */
    drawText(text: string, font: UiFont, x: number, y: number, horizontal: number, vertical: number, scale: number, color: Color, style = TextStyle.Normal, maxChars = 0): void {
        if (!font.font) {
            return;
        }
        const s = normalizedTextScale(font.font, scale);
        const p = this.placement.place({ x, y, w: s, h: s }, horizontal, vertical);
        drawText(this.renderer, font, text, Math.floor(p.x + 0.5), Math.floor(p.y + 0.5), p.w, p.h, color, { style, maxChars, time: this.time });
    }

    /** A material handle, or the material of a name. */
    private material(material: UiMaterial | string): UiMaterial {
        return typeof material === 'string' ? this.assets.material(material) : material;
    }

    /** `UI_DrawHandlePic`: a material over a virtual rectangle (negative sizes mirror). */
    drawPic(material: UiMaterial | string, x: number, y: number, w: number, h: number, horizontal: number, vertical: number, color: Color | null = null): void {
        const m = this.material(material);
        let s0 = 0, s1 = 1, t0 = 0, t1 = 1;
        if (w < 0) {
            w = -w; s0 = 1; s1 = 0;
        }
        if (h < 0) {
            h = -h; t0 = 1; t1 = 0;
        }
        const p = this.placement.place({ x, y, w, h }, horizontal, vertical);
        this.renderer.drawStretchPic(m, p.x, p.y, p.w, p.h, s0, t0, s1, t1, color ?? [1, 1, 1, 1]);
    }

    /** `CG_DrawRotatedPic`: a material rotated clockwise around the center of a virtual rectangle. */
    drawRotatedPic(material: UiMaterial | string, x: number, y: number, w: number, h: number, horizontal: number, vertical: number, angle: number, color: Color | null = null): void {
        const m = this.material(material);
        const p = this.placement.place({ x, y, w, h }, horizontal, vertical);
        this.renderer.drawStretchPicRotate(m, p.x, p.y, p.w, p.h, 0, 0, 1, 1, angle, color ?? [1, 1, 1, 1]);
    }

    /** `CL_DrawStretchPic` with texture coordinates. */
    drawStretchPic(material: UiMaterial | string, x: number, y: number, w: number, h: number, horizontal: number, vertical: number,
        s0: number, t0: number, s1: number, t1: number, color: Color): void {
        const m = this.material(material);
        const p = this.placement.place({ x, y, w, h }, horizontal, vertical);
        this.renderer.drawStretchPic(m, p.x, p.y, p.w, p.h, s0, t0, s1, t1, color);
    }

    /** `UI_FillRect`. */
    fillRect(x: number, y: number, w: number, h: number, horizontal: number, vertical: number, color: Color): void {
        this.drawPic(this.white, x, y, w, h, horizontal, vertical, color);
    }

    /** `UI_DrawRect`: four edges of `size`. */
    drawRect(x: number, y: number, w: number, h: number, horizontal: number, vertical: number, size: number, color: Color): void {
        this.fillRect(x, y, w, size, horizontal, vertical, color);
        this.fillRect(x, y + h - size, w, size, horizontal, vertical, color);
        this.fillRect(x, y, size, h, horizontal, vertical, color);
        this.fillRect(x + w - size, y, size, h, horizontal, vertical, color);
    }

    /** `Menu_Paint`: a visible menu, its background when fullscreen, its window and its items. */
    paintMenu(menu: MenuDef, force = false): void {
        if (!menu.visible && !force) {
            return;
        }
        if (menu.ownerDrawFlag && this.context.ownerDrawVisible && !this.context.ownerDrawVisible(menu.ownerDrawFlag)) {
            return;
        }
        if (menu.blurWorld !== 0) {
            this.blurRadius = Math.hypot(this.blurRadius, menu.blurWorld);
        }
        const r = menu.rect;
        if (menu.fullscreen && menu.background) {
            this.drawPic(menu.background, 0, 0, 640, 480, r.horizontal, r.vertical);
        }
        this.paintWindow(menu, r, null);
        for (const item of menu.items) {
            this.paintItem(menu, item);
        }
    }

    /** Screen rectangle of an item (`Item_SetScreenCoords`): menu position (inside its border) plus the item rect. */
    itemRect(menu: MenuDef, item: ItemDef): MenuRect {
        const border = menu.border ? menu.borderSize : 0;
        const own = item.rect.horizontal || item.rect.vertical;
        return {
            x: menu.rect.x + border + item.rect.x + item.origin[0],
            y: menu.rect.y + border + item.rect.y + item.origin[1],
            w: item.rect.w,
            h: item.rect.h,
            horizontal: own ? item.rect.horizontal : menu.rect.horizontal,
            vertical: own ? item.rect.vertical : menu.rect.vertical,
        };
    }

    /** `Item_EnableShowViaDvar` for the show / hide lists: is the item shown? */
    shownViaDvar(item: ItemDef): boolean {
        if (!item.dvarTest) {
            return true;
        }
        if (item.showDvar) {
            return this.dvarTestIn(item.dvarTest, item.showDvar);
        }
        return item.hideDvar ? !this.dvarTestIn(item.dvarTest, item.hideDvar) : true;
    }

    /** Disabled through `enableDvar` / `disableDvar`. */
    disabledViaDvar(item: ItemDef): boolean {
        if (!item.dvarTest) {
            return false;
        }
        if (item.enableDvar) {
            return !this.dvarTestIn(item.dvarTest, item.enableDvar);
        }
        return item.disableDvar ? this.dvarTestIn(item.dvarTest, item.disableDvar) : false;
    }

    /** The value of an item's `dvarTest` is one of a list (case-insensitive; a missing dvar is empty). */
    private dvarTestIn(dvarTest: string, values: readonly string[]): boolean {
        const value = (this.context.dvar(dvarTest) ?? '').toLowerCase();
        return values.some((v) => v.toLowerCase() === value);
    }

    /** `Item_Paint`. */
    paintItem(menu: MenuDef, item: ItemDef): void {
        if (item.ownerDrawFlag && this.context.ownerDrawVisible && !this.context.ownerDrawVisible(item.ownerDrawFlag)) {
            return;
        }
        if (!item.visible || !this.shownViaDvar(item)) {
            return;
        }
        const rect = this.itemRect(menu, item);
        this.paintWindow(item, rect, item);
        switch (item.type) {
            case ItemType.OwnerDraw:
                this.context.ownerDraw?.(item, rect, this);
                break;
            case ItemType.ListBox:
                this.paintListBox(item, rect);
                break;
            case ItemType.Slider:
                this.paintSlider(menu, item, rect);
                break;
            case ItemType.Text:
            case ItemType.Button:
                this.paintItemText(menu, item, rect);
                break;
            default: {
                const value = this.itemValue(item);
                if (value !== null) {
                    this.paintSetting(menu, item, rect, value);
                }
            }
        }
    }

    /** `Window_Paint`: the style (fill, shader) inside the border, then the border. */
    paintWindow(w: WindowDef, rect: MenuRect, item: ItemDef | null): void {
        let { x, y, w: width, h } = rect;
        const { horizontal: ha, vertical: va } = rect;
        if (w.border) {
            x += w.borderSize;
            y += w.borderSize;
            width -= w.borderSize + 1;
            h -= w.borderSize + 1;
        }
        const tint = w.foreColorSet ? w.foreColor : null;
        switch (w.style) {
            case WindowStyle.Filled:
                if (w.background) {
                    this.drawPic(w.background, x, y, width, h, ha, va, w.backColor);
                } else {
                    this.fillRect(x, y, width, h, ha, va, w.backColor);
                }
                break;
            case WindowStyle.Shader:
                if (w.background) {
                    this.drawPic(w.background, x, y, width, h, ha, va, tint);
                }
                break;
            case WindowStyle.DvarShader: {
                const name = item?.dvar ? this.context.dvar(item.dvar) : undefined;
                if (name) {
                    this.drawPic(name, x, y, width, h, ha, va, tint);
                }
                break;
            }
            case WindowStyle.LoadBar: {
                // UI_DrawLoadBar: the done part of the width, the material cut to it
                const frac = Math.min(1, Math.max(0, this.context.loadBarFraction?.() ?? 0));
                if (w.background) {
                    this.drawStretchPic(w.background, x, y, width * frac, h, ha, va, 0, 0, frac, 1, tint ?? [1, 1, 1, 1]);
                }
                break;
            }
            default:
                break;
        }
        const r = rect;
        if (w.border === WindowBorder.Full) {
            const color: Color = w.style === WindowStyle.TeamColor ? [0.5, 0.5, 1, 1] : w.borderColor;
            this.drawRect(r.x, r.y, r.w, r.h, ha, va, w.borderSize, color);
        } else if (w.border === WindowBorder.Horizontal) {
            this.fillRect(r.x, r.y, r.w, w.borderSize, ha, va, w.borderColor);
            this.fillRect(r.x, r.y + r.h - w.borderSize, r.w, w.borderSize, ha, va, w.borderColor);
        } else if (w.border === WindowBorder.Vertical) {
            this.fillRect(r.x, r.y, w.borderSize, r.h, ha, va, w.borderColor);
            this.fillRect(r.x + r.w - w.borderSize, r.y, w.borderSize, r.h, ha, va, w.borderColor);
        }
    }

    /** The text of an item: its own text (or `@` reference) or the value of its dvar. */
    itemText(item: ItemDef): string {
        let text = item.text;
        if (text === null) {
            text = item.dvar ? this.context.dvar(item.dvar) ?? '' : '';
        }
        if (text.startsWith('@')) {
            const ref = text.slice(1);
            text = this.context.localize?.(ref) ?? ref;
        }
        return text;
    }

    /** The value of a setting item (yes / no, multi, edit fields, enum, bind), null for the other types. */
    private itemValue(item: ItemDef): string | null {
        const value = (item.dvar && this.context.dvar(item.dvar)) || '';
        const localized = (ref: string): string => this.context.localize?.(ref) ?? ref;
        switch (item.type) {
            case ItemType.YesNo:
                return localized(parseFloat(value) ? 'EXE_YES' : 'EXE_NO');
            case ItemType.Multi: {
                if (!item.multi) {
                    return '<dvarStrList or dvarFloatList not set>';
                }
                const entry = item.multi.find((m) => typeof m.value === 'number' ? m.value === (parseFloat(value) || 0) : m.value.toLowerCase() === value.toLowerCase());
                const label = entry?.label ?? '';
                return label.startsWith('@') ? localized(label.slice(1)) : label;
            }
            case ItemType.Bind:
                // The dvar of a bind item is its command: the context gives the name of its key
                return item.text === null ? 'FIXME' : value || localized('KEY_UNBOUND');
            case ItemType.DecimalField:
                return value && (parseFloat(value) || 0).toFixed(2);
            case ItemType.EditField: case ItemType.NumericField: case ItemType.UpperEditField:
            case ItemType.ValidFileField: case ItemType.DvarEnum:
                return value;
            default:
                return null;
        }
    }

    /** The color of a setting item's value: the menu's focus color, pulsing, with the focus (the label may be disabled). */
    private valueColor(menu: MenuDef, item: ItemDef): Color {
        return item.focused ? this.itemTextColor(menu, item) : item.foreColor;
    }

    /** `Item_YesNo_Paint`, `Item_List_Paint`, `Item_TextField_Paint`, `Item_Bind_Paint`: the label, the value 8 units after it. */
    private paintSetting(menu: MenuDef, item: ItemDef, rect: MenuRect, value: string): void {
        const field = EDIT_FIELD_TYPES.has(item.type);
        // A field without a label paints its value as the label too
        const label = item.text || field ? this.paintItemText(menu, item, rect) : null;
        const font = this.font(item.textFont, item.textScale);
        const again = field && (item.textAlign === ItemAlign.Center || item.textAlign === ItemAlign.Center2);
        const t = item.textRect = (again ? null : label) ?? this.textExtents(item, value, font, rect);
        this.drawText(value, font, t.x + (label || field ? t.w + (item.text ? 8 : 0) : 0), t.y, rect.horizontal, rect.vertical, item.textScale,
            this.valueColor(menu, item), item.textStyle, field || item.type === ItemType.Bind ? item.maxPaintChars : 0);
    }

    /** `Item_Slider_Paint` / `Item_Slider_ThumbPosition`: the label, the bar and the thumb at the dvar's place between its limits. */
    private paintSlider(menu: MenuDef, item: ItemDef, rect: MenuRect): void {
        const label = item.text ? this.paintItemText(menu, item, rect) : null;
        const x = label ? label.x + label.w + 8 : rect.x;
        const color = this.valueColor(menu, item);
        this.drawPic('ui/assets/slider2.tga', x, rect.y, 96, 16, rect.horizontal, rect.vertical, color);
        const { min, max } = item.dvarFloat ?? { min: 0, max: 1 };
        const value = Math.min(max, Math.max(min, parseFloat((item.dvar && this.context.dvar(item.dvar)) || '') || 0));
        this.drawPic('ui/assets/sliderbutt_1', x + 6 + (max > min ? (value - min) / (max - min) : 0) * 84 - 5, rect.y - 2, 10, 20, rect.horizontal, rect.vertical, color);
    }

    /** `Item_ListBox_Paint` of a list without entries (the game's feeders are not here): its scroll bar. */
    private paintListBox(item: ItemDef, r: MenuRect): void {
        const pic = (name: string, x: number, y: number, w: number, h: number): void =>
            this.drawPic(`ui/assets/scrollbar${name}.tga`, x, y, w, h, r.horizontal, r.vertical);
        if (item.extra.horizontalscroll) {
            const y = r.y + r.h - 17;
            pic('_arrow_left', r.x + 1, y, 16, 16);
            pic('', r.x + 16, y, r.w - 31, 16);
            pic('_arrow_right', r.x + r.w - 17, y, 16, 16);
            pic('_thumb', Math.min(r.x + 17, r.x + r.w - 34), y, 16, 16);
        } else if (!item.extra.noscrollbars) {
            const x = r.x + r.w - 17;
            pic('_arrow_up_a', x, r.y + 1, 16, 16);
            pic('', x, r.y + 16, 16, r.h - 31);
            pic('_arrow_dwn_a', x, r.y + r.h - 17, 16, 16);
            pic('_thumb', x, Math.min(r.y + 17, r.y + r.h - 34), 16, 16);
        }
    }

    /**
     * `Item_TextColor`: a fading item steps its alpha every `fadeCycle` ms (`fadeAmount` out until it is hidden,
     * `fadeInAmount` in up to `fadeClamp`); the focused item pulses between 80 % and all of the menu's focus color.
     */
    itemTextColor(menu: MenuDef, item: ItemDef): Color {
        if ((item.fadingIn || item.fadingOut) && this.time > item.nextFadeTime) {
            item.nextFadeTime = this.time + menu.fadeCycle;
            const c = item.foreColor;
            if (item.fadingOut) {
                c[3] -= menu.fadeAmount;
                if (!(c[3] > 0)) {
                    item.fadingOut = false;
                    item.visible = false;
                }
            } else {
                c[3] += menu.fadeInAmount;
                if (!(c[3] < menu.fadeClamp)) {
                    c[3] = menu.fadeClamp;
                    item.fadingIn = false;
                }
            }
        }
        if (!item.visible || !item.focused) {
            return item.foreColor;
        }
        const t = Math.sin(this.time / 75) * 0.5 + 0.5;
        const f = menu.focusColor;
        return f.map((v) => Math.min(1, Math.max(0, v * 0.8 + (v - v * 0.8) * t))) as Color;
    }

    /** `Item_SetTextExtents`: where the text of an item is (`y` its baseline) and its size. */
    private textExtents(item: ItemDef, text: string, font: UiFont, rect: MenuRect): MenuRect {
        const w = Math.trunc(this.textWidth(text, font, item.textScale));
        let x = item.textAlignX;
        if (item.textAlign === ItemAlign.Right) {
            x -= w;
        } else if (item.textAlign === ItemAlign.Center) {
            // An edit field is centered with its value
            const value = EDIT_FIELD_TYPES.has(item.type) && item.dvar ? this.context.dvar(item.dvar) ?? '' : '';
            x -= (w + Math.trunc(this.textWidth(value, font, item.textScale))) >> 1;
        } else if (item.textAlign === ItemAlign.Center2) {
            // The game counts the width twice
            x -= w;
        }
        const border = item.border ? item.borderSize : 0;
        return {
            x: rect.x + border + x, y: rect.y + border + item.textAlignY, w, h: Math.trunc(this.textHeight(font, item.textScale)),
            horizontal: rect.horizontal, vertical: rect.vertical,
        };
    }

    /** `Item_Text_Paint`: the text of an item, or the value of its dvar without one. Returns where it is, null for no text. */
    paintItemText(menu: MenuDef, item: ItemDef, rect: MenuRect): MenuRect | null {
        const text = this.itemText(item);
        if (!text) {
            return null;
        }
        const font = this.font(item.textFont, item.textScale);
        const color = this.itemTextColor(menu, item);
        const t = this.textExtents(item, text, font, rect);
        item.textRect = t;
        const shown = this.disabledViaDvar(item) ? menu.disableColor : color;
        const line = (s: string, x: number, y: number): void => this.drawText(s, font, x, y, rect.horizontal, rect.vertical, item.textScale, shown, item.textStyle);
        const width = (s: string): number => Math.trunc(this.textWidth(s, font, item.textScale));
        if (item.wrapped) {
            // Item_Text_Wrapped_Paint
            text.split('\r').forEach((s, i) => {
                const free = item.textAlign === ItemAlign.Center ? 0.5 : item.textAlign === ItemAlign.Right ? 1 : 0;
                line(s, t.x + (t.w - width(s)) * free, t.y + i * (t.h + 5));
            });
        } else if (item.autoWrapped) {
            // Item_Text_AutoWrapped_Paint
            const x = rect.x + (item.border ? item.borderSize : 0) + item.textAlignX;
            autoWrap(text, rect.w, width).forEach((l, i) => {
                const left = item.textAlign === ItemAlign.Center ? l.width >> 1 : item.textAlign === ItemAlign.Right ? l.width : 0;
                line(l.text, x - left, t.y + i * (t.h + (t.h < 16 ? 1 : 4)));
            });
        } else {
            line(text, t.x, t.y);
        }
        return t;
    }
}

/**
 * The lines of `Item_Text_AutoWrapped_Paint`: text wider than the item is cut at white space into lines of about the
 * same width; `\n` always breaks. `width` is the one the game aligns the line with (measured one character early).
 */
export function autoWrap(text: string, maxWidth: number, width: (text: string) => number): { text: string; width: number }[] {
    let current = width(text);
    const target = maxWidth !== 0 && current > maxWidth ? Math.trunc(current / Math.ceil(current / maxWidth)) : Math.trunc(maxWidth);
    const lines: { text: string; width: number }[] = [];
    let line = '';
    let cut = 0, cutWidth = 0, next = 0;
    for (let i = 0; ;) {
        const c = text[i] ?? '';
        const end = c === '';
        if (end || c === ' ' || c === '\t' || c === '\n') {
            cut = line.length;
            cutWidth = current;
            next = i + 1;
        }
        current = width(line);
        if (end || c === '\n' || (cut && current > maxWidth) || (c === ' ' && current > target)) {
            lines.push({ text: line.slice(0, cut), width: cutWidth });
            if (end) {
                return lines;
            }
            i = next;
            line = '';
            cut = cutWidth = 0;
            continue;
        }
        line += c === '\r' ? ' ' : c;
        i++;
    }
}

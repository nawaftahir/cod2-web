# CoD2 Studio (`cod2-web`)

Unified, local-first Call of Duty 2 web platform built with SolidJS 2, Vite 8, TypeScript 7, Tailwind CSS 4, Three.js, and MIT `@cod2-web/*`.

- **Textures (`/textures`, `/iwi-gallery`):** Complete IWI v5 gallery & technical inspector (all 13 formats including wavelet & cubemaps)
- **Models (`/models`, `/xmodel-gallery`):** XModel v20 catalog, CoD2 DX9-equivalent 3D Studio, attachments/viewhands composer, XAnim playback, and `.glb` export
- **Effects (`/effects`, `/fx`):** Real-time 3D `.efx` particle studio with multi-surface test rigs, curve plots, and live `.efx` hot-reload editing
- **Demo Viewer (`/demo`):** Local-first 2D tactical map, competitive match analytics, and deterministic 3D replay playback

Stock Call of Duty 2 files are served automatically via `VITE_GAME_FILES_URL` (default `/game` in local dev from `COD2_PATH`), while custom mod and map `.iwd` archives can be loaded directly in the browser session without uploading anything to a server.

## Development

```bash
pnpm install
pnpm core:build
pnpm dev
```

## Verification

```bash
pnpm typecheck
pnpm lint
pnpm fmt:check
pnpm test
pnpm build
```

## Credits

Built on the MIT-licensed [`CoD2-Web-Core`](https://github.com/callofduty2x/CoD2-Web-Core) engine packages (vendored in `packages/cod2-web-core/`).

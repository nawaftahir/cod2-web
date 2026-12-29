# CoD2 Studio (`cod2-web`)

Unified, local-first Call of Duty 2 web platform built with SolidJS 2, Vite 8, TypeScript 7, Tailwind CSS 4, Three.js, and MIT `@cod2-web/*`.

- **Textures (`/textures`, `/iwi-gallery`):** Complete IWI v5 gallery & technical inspector (all 13 formats including wavelet & cubemaps)
- **Models (`/models`, `/xmodel-gallery`):** XModel v20 catalog, CoD2 DX9-equivalent 3D Studio, attachments/viewhands composer, XAnim playback, and `.glb` export
- **Effects (`/effects`, `/fx`):** Real-time 3D `.efx` particle studio with multi-surface test rigs, curve plots, and live `.efx` hot-reload editing
- **Animations (`/anims`):** XAnim list with note search, playback on a model that fits, notes on the timeline, any `.efx` tried on a note, and script lines to copy
- **Sounds (`/sounds`):** Sound aliases and sound files with search, playback at any distance, falloff curves, the files an alias can pick on each map, and script lines to copy
- **Weapons (`/weapons`):** Every weapon file with damage by distance, fire rate, reload times and spread worked out as the engine does it, two weapons side by side, and an editor that leaves the rest of the file as it is
- **Menus (`/menus`):** Every `.menu` file drawn like in the game, items picked on the stage, test values for dvars, a source editor with live redraw, the errors the game prints in its console, menus shown with the ones around them, and script lines to copy
- **Demo Viewer (`/demo`, planned):** Local-first 2D tactical map, competitive match analytics, and deterministic 3D replay playback

The stock Call of Duty 2 files are hosted with the site, so everything opens with no setup. Mods and custom maps are `.iwd` files you add yourself. They are read in your browser and never uploaded.

## Development

You need Node 22.12 or newer, pnpm, and a Call of Duty 2 folder.

```bash
cp .env.example .env   # then set COD2_PATH
pnpm install
pnpm core:build
pnpm dev
```

`pnpm dev` serves the stock files from `COD2_PATH` at `/game/`. The lists and thumbnails come from `.assets-dist/`. To build them (needs CMake, Ninja and Clang 23):

```bash
export COD2_PATH=/path/to/cod2/main
pnpm export:build
pnpm export:all
```

## Verification

```bash
pnpm typecheck
pnpm lint
pnpm fmt:check
pnpm test
pnpm build
```

## Release

The site runs on Cloudflare Workers. The app, lists and thumbnails are static files. The stock game files are in the R2 bucket `cod2web`, and `worker/index.ts` serves them at `/game/`.

Stock files, lists and thumbnails, only when they change. This needs an rclone remote named `r2` and about 4 GB of disk:

```bash
export COD2_PATH=/path/to/cod2/main
pnpm core:build
pnpm extract:game        # unpacks the stock archives into .game-dist/
scripts/sync-r2.sh       # prints what it would do
scripts/sync-r2.sh --go  # uploads
```

Site, on every push to `main`: connect the GitHub repo to the `cod2-web` Worker in the Cloudflare dashboard (Settings > Build), leave the build command empty, set the deploy command to `pnpm deploy:ci`, and turn off builds for other branches. It takes the lists and thumbnails from the bucket.

Site, by hand:

```bash
pnpm deploy:build    # runs all checks and fills .deploy-dist/
pnpm deploy:preview  # runs it locally, with an empty local bucket
pnpm deploy:live     # builds again and deploys
```

## Credits

Built on the MIT-licensed [`CoD2-Web-Core`](https://github.com/callofduty2x/CoD2-Web-Core) engine packages (vendored in `packages/cod2-web-core/`).

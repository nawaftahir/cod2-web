import { Show, createEffect, createSignal } from 'solid-js';
import type { MatchKill } from '@cod2-studio/analytics';
import { initGameFiles, vfsRevision } from '../../lib/sources';
import { killPicture, type KillPicture } from './killIcons';

/**
 * The picture of a kill as in the game's kill messages, the words of `label` without game files.
 * Like there a headshot has its own picture and not that of the weapon.
 */
export function KillIcon(props: { kill: MatchKill; label: string }) {
  const [picture, setPicture] = createSignal<KillPicture | null>(null);
  createEffect(
    () => ({ way: props.kill.headshot ? 'headshot' : props.kill.weapon, files: vfsRevision() }),
    ({ way }) => {
      let isOld = false;
      void (async () => {
        const fs = await initGameFiles();
        const found = fs && (await killPicture(fs, way));
        if (!isOld) setPicture(found);
      })();
      return () => {
        isOld = true;
      };
    },
  );
  return (
    <Show when={picture()} fallback={props.label}>
      {(p) => (
        <img
          src={p().src}
          alt={props.label}
          class={`inline-block h-6 shrink-0 self-center ${p().wide ? 'w-12' : 'w-6'} ${p().flip ? '-scale-x-100' : ''}`}
        />
      )}
    </Show>
  );
}

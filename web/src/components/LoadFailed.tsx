/** Shown over a viewer whose game file could not be loaded: the thumbnail, the reason and a way to try again. */
export function LoadFailed(props: {
  thumbUrl: string;
  name: string;
  error: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      class="flex max-w-sm flex-col items-center gap-3 p-6 text-center text-[13px] text-text-1"
    >
      {props.thumbUrl && (
        <img
          src={props.thumbUrl}
          alt={props.name}
          class="max-h-60 max-w-72 border border-border object-contain"
        />
      )}
      <p>This is only the thumbnail. The game file could not be loaded.</p>
      <code class="max-w-full break-words text-red">{props.error}</code>
      <button
        type="button"
        title="Try to load the file again"
        onClick={() => props.onRetry()}
        class="inline-flex h-8 items-center rounded border border-border bg-bg-2 px-2.5 text-text-1 hover:text-text-0"
      >
        Retry
      </button>
    </div>
  );
}

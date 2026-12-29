export function App() {
  return (
    <div class="flex h-full flex-col bg-bg-0 text-text-0">
      <header class="flex h-12 shrink-0 items-center justify-between border-b border-border bg-bg-1 px-4">
        <div class="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" width="24" height="24" class="h-6 w-6" />
          <span class="text-[16px] font-semibold tracking-tight text-text-0">CoD2 Studio</span>
        </div>
        <span class="text-[13px] text-text-1">Foundation ready</span>
      </header>
      <main class="flex min-h-0 flex-1 items-center justify-center p-6">
        <div class="max-w-md border-l-2 border-accent pl-4">
          <h1 class="text-[18px] font-semibold tracking-tight text-text-0">
            Workspace scaffold initialized
          </h1>
          <p class="mt-1.5 text-[13px] text-text-1">
            SolidJS 2, Vite 8, TypeScript 7, Tailwind CSS 4, and pinned CoD2-Web-Core are ready for
            Module 0 wiring.
          </p>
        </div>
      </main>
    </div>
  );
}

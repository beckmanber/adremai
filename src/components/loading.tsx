import { Spinner, Wordmark } from "./ui";

export function PageLoading({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="border-b border-line">
        <div className="mx-auto flex h-14 max-w-7xl items-center px-4"><Wordmark /></div>
      </div>
      <p className="mx-auto mt-16 flex items-center gap-3 text-ink-soft">
        <Spinner label={label} /> {label}
      </p>
    </div>
  );
}

export default function Loading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-live="polite">
      <span className="flex items-center gap-3 text-muted">
        <span
          className="size-5 animate-spin rounded-full border-2 border-edge-bright border-t-gold"
          aria-hidden="true"
        />
        Loading…
      </span>
    </div>
  );
}

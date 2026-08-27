'use client';

import { useEffect } from 'react';

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    // Surfaced in the browser console for diagnosis; the message itself is
    // never rendered, because it can carry internals a player should not see.
    console.error('Unhandled UI error:', error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-4 py-28 text-center">
      <h1 className="font-display text-2xl text-danger">The forge went cold</h1>
      <p className="text-sm text-muted">
        Something failed while rendering this page. The error has been logged.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-2 rounded-lg border border-edge-bright px-5 py-2.5 text-sm text-parchment transition-colors hover:bg-slate-light"
      >
        Try again
      </button>
    </div>
  );
}

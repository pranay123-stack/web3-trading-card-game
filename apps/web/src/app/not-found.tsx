import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-4 py-28 text-center">
      <p className="font-display text-6xl text-gold">404</p>
      <h1 className="font-display text-2xl text-parchment">This path leads nowhere</h1>
      <p className="text-sm text-muted">The page you were looking for is not part of the Forge.</p>
      <Link
        href="/"
        className="mt-2 rounded-lg border border-edge-bright px-5 py-2.5 text-sm text-parchment transition-colors hover:bg-slate-light"
      >
        Return to the Forge
      </Link>
    </div>
  );
}

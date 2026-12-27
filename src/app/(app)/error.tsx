"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <div className="card py-10 text-center"><h1 className="text-lg font-semibold">This page could not be loaded</h1><p className="my-3 text-sm text-mute">Your saved records are safe. Check your internet and try again.</p><button className="btn btn-main" onClick={reset}>Try again</button></div>;
}

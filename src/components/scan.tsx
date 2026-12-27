"use client";
import { useEffect, useRef, useState } from "react";
import { ScanBarcode } from "lucide-react";

/** Reads one barcode with the phone or laptop camera. The picture is processed on the device and never sent anywhere. */
export function ScanButton({ onCode }: { onCode: (code: string) => void }) {
  const [open, setOpen] = useState(false), [err, setErr] = useState(""), video = useRef<HTMLVideoElement>(null), done = useRef(onCode);
  useEffect(() => { done.current = onCode; });
  useEffect(() => {
    if (!open) return;
    let live = true, stop = () => {};
    (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error("no camera");
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (!live || !video.current) return;
        const c = await new BrowserMultiFormatReader().decodeFromConstraints({ video: { facingMode: "environment", width: { ideal: 1280 } } }, video.current, (r, _e, ctl) => { if (r && live) { live = false; ctl.stop(); setOpen(false); done.current(r.getText()); } });
        stop = () => c.stop(); if (!live) stop();
      } catch { if (live) setErr("The camera could not be opened. Allow camera access for this site, or type the name instead."); }
    })();
    return () => { live = false; stop(); };
  }, [open]);
  return <><button type="button" className="btn" onClick={() => { setErr(""); setOpen(true); }}><ScanBarcode aria-hidden className="size-5" />Scan</button>
    {open && <div role="dialog" aria-modal="true" aria-label="Scan a barcode" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/80 p-4" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}><div className="w-full max-w-md rounded-xl bg-white p-4"><p className="mb-3 font-semibold">Point the camera at the barcode</p>{err ? <p role="alert" className="text-sm text-red-700">{err}</p> : <video ref={video} muted playsInline className="aspect-video w-full rounded-lg bg-slate-900 object-cover" />}<button type="button" autoFocus className="btn mt-3 w-full" onClick={() => setOpen(false)}>Close</button></div></div>}</>;
}
export function BarcodeField({ value }: { value?: string | null }) {
  const [v, set] = useState(value ?? "");
  return <div><label className="label" htmlFor="barcode">Barcode</label><div className="flex gap-2"><input id="barcode" className="input" name="barcode" value={v} onChange={(e) => set(e.target.value)} /><ScanButton onCode={set} /></div></div>;
}

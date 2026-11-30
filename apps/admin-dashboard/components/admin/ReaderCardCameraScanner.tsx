"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { IScannerControls } from "@zxing/browser";
import { Camera, LoaderCircle, X } from "lucide-react";
import { errorMessage } from "../../lib/supabase";

type Props = {
  title: string;
  instruction: string;
  onScan: (payload: string) => Promise<void>;
  onClose: () => void;
  onError: (message: string) => void;
  error?: string;
};

export function ReaderCardCameraScanner({ title, instruction, onScan, onClose, onError, error }: Props) {
  const titleId = useId();
  const videoRef = useRef<HTMLVideoElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  const onErrorRef = useRef(onError);
  const processingRef = useRef(false);
  const lastScanRef = useRef(0);
  const [processing, setProcessing] = useState(false);
  useEffect(() => {
    onScanRef.current = onScan;
    onCloseRef.current = onClose;
    onErrorRef.current = onError;
  }, [onScan, onClose, onError]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
      }
      if (event.key !== "Tab") return;
      // The close control is the only interactive element in the scanner.
      event.preventDefault();
      closeRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let controls: IScannerControls | null = null;
    const video = videoRef.current;
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera scanning is unavailable on this device.");
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (disposed || !video) return;
        const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 200, delayBetweenScanSuccess: 750 });
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false }, video,
          result => {
            if (disposed || !result || processingRef.current || Date.now() - lastScanRef.current < 1500) return;
            lastScanRef.current = Date.now();
            processingRef.current = true;
            setProcessing(true);
            void onScanRef.current(result.getText()).catch(cause => {
              if (!disposed) onErrorRef.current(errorMessage(cause));
            }).finally(() => {
              processingRef.current = false;
              if (!disposed) setProcessing(false);
            });
          },
        );
        if (disposed) controls.stop();
      } catch (cause) {
        if (!disposed) { onErrorRef.current(errorMessage(cause)); onCloseRef.current(); }
      }
    };
    void start();
    return () => {
      disposed = true;
      controls?.stop();
      if (video?.srcObject instanceof MediaStream) video.srcObject.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
    };
  }, []);

  return createPortal(<div className="terminal-modal-backdrop fixed inset-0 z-[120] grid place-items-center overflow-y-auto bg-[#2d190c]/70 p-2 backdrop-blur-sm sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby={titleId} data-reader-checkin-camera className="terminal-modal-panel w-full max-w-[460px] overflow-y-auto rounded-2xl border border-[#c4800c] bg-[#fffaf1] p-3 shadow-[0_25px_75px_rgba(35,19,9,.4)] sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-3 px-1"><h3 id={titleId} className="flex items-center gap-2 font-serif text-lg font-semibold text-[#543822]"><Camera size={17} className="text-[#c4800c]" aria-hidden="true" />{title}</h3><button ref={closeRef} type="button" onClick={onClose} aria-label="Close camera" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-[#d8c3ad] bg-white text-[#c4800c] hover:bg-[#fff0dc] focus-visible:outline-2 focus-visible:outline-[#c4800c]"><X size={17} /></button></div>
      <div className="relative overflow-hidden rounded-xl border border-[#c4800c] bg-[#211811] p-3 sm:p-4">
        <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full border border-[#ae8463]/40 bg-[#543822]/85 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.12em] text-white"><Camera size={11} className="text-[#f9d219]" aria-hidden="true" />Camera active</span>
        <div className="relative mx-auto mt-3 aspect-[4/3] w-full max-w-[360px] overflow-hidden rounded-xl bg-[#1b1b1b]"><video ref={videoRef} muted playsInline aria-label="Digital ID camera preview" className="absolute inset-0 h-full w-full object-cover" /><div className="pointer-events-none absolute inset-[7%] rounded-xl border-2 border-white/90" /><div className="reader-card-scanner-line pointer-events-none absolute left-[12%] right-[12%] h-0.5 bg-[#f9d219] shadow-[0_0_12px_#f9d219]" /></div>
        <p className="mt-3 text-center text-xs text-[#f8eddc]">{instruction}</p>
        {processing && <p role="status" className="mt-2 flex items-center justify-center gap-2 text-xs text-[#f9d219]"><LoaderCircle size={14} className="motion-safe:animate-spin" />Verifying reader...</p>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error} Try scanning again.</p>}
    </section>
  </div>, document.body);
}

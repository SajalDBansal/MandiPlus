"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Asks for the microphone and reports how loud the input is (0–1), so a new user can
 * check the mic works before talking to Munim. Stops by itself after `seconds`.
 */
export function useMicCheck(seconds = 8) {
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<() => void>(() => undefined);

  const stop = useCallback(() => stopRef.current(), []);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't use the microphone. Try Chrome on your phone or computer.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setError((e as DOMException).name === "NotAllowedError" ? "Microphone permission was denied. Allow it in the browser's site settings." : "No microphone found.");
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    let raf = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
      setLevel(peak);
      if (peak > 0.12) setHeard(true);
      raf = requestAnimationFrame(tick);
    };
    const timer = setTimeout(() => stopRef.current(), seconds * 1000);
    stopRef.current = () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      setListening(false);
      setLevel(0);
      stopRef.current = () => undefined;
    };
    setListening(true);
    tick();
  }, [seconds]);

  useEffect(() => () => stopRef.current(), []);

  return { listening, level, heard, error, start, stop };
}

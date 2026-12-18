import { useCallback, useEffect, useRef } from 'react';

export function useAudioFeedback() {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pulsoRef = useRef<number | null>(null);

  const obtenerContexto = useCallback(() => {
    if (!audioCtxRef.current && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtxRef.current = new AudioCtx();
      }
    }
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const vibrar = useCallback((patron: number | number[]) => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(patron);
    }
  }, []);

  const emitirTono = useCallback(
    (frecuencia: number, duracionSeg: number, volumen = 0.12, delaySeg = 0) => {
      try {
        const ctx = obtenerContexto();
        if (!ctx) return;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const inicio = ctx.currentTime + delaySeg;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(frecuencia, inicio);

        gain.gain.setValueAtTime(0.001, inicio);
        gain.gain.exponentialRampToValueAtTime(volumen, inicio + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, inicio + duracionSeg);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(inicio);
        osc.stop(inicio + duracionSeg + 0.02);
      } catch {
        // Ignorar si el navegador restringe el audio antes de interacción
      }
    },
    [obtenerContexto]
  );

  const detenerPulsoEspera = useCallback(() => {
    if (pulsoRef.current !== null) {
      window.clearInterval(pulsoRef.current);
      pulsoRef.current = null;
    }
  }, []);

  const iniciarPulsoEspera = useCallback(() => {
    detenerPulsoEspera();
    emitirTono(440, 0.12, 0.06);
    pulsoRef.current = window.setInterval(() => {
      emitirTono(440, 0.12, 0.06);
    }, 2200);
  }, [detenerPulsoEspera, emitirTono]);

  const feedbackCaptura = useCallback(() => {
    vibrar(60);
    emitirTono(880, 0.08, 0.15);
  }, [emitirTono, vibrar]);

  const feedbackExito = useCallback(() => {
    detenerPulsoEspera();
    vibrar([40, 60, 40]);
    emitirTono(523.25, 0.12, 0.14, 0);
    emitirTono(659.25, 0.18, 0.14, 0.12);
  }, [detenerPulsoEspera, emitirTono, vibrar]);

  const feedbackGrabando = useCallback(() => {
    vibrar(50);
    emitirTono(740, 0.1, 0.14);
  }, [emitirTono, vibrar]);

  const feedbackError = useCallback(() => {
    detenerPulsoEspera();
    vibrar(220);
    emitirTono(310, 0.18, 0.15, 0);
    emitirTono(220, 0.25, 0.15, 0.16);
  }, [detenerPulsoEspera, emitirTono, vibrar]);

  useEffect(() => {
    return () => detenerPulsoEspera();
  }, [detenerPulsoEspera]);

  return {
    iniciarPulsoEspera,
    detenerPulsoEspera,
    feedbackCaptura,
    feedbackExito,
    feedbackGrabando,
    feedbackError,
  };
}
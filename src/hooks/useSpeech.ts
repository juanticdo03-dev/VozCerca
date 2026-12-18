import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export function useSpeech() {
  const [hablando, setHablando] = useState(false);
  const [grabando, setGrabando] = useState(false);
  const [velocidad, setVelocidad] = useState<1 | 1.35>(1);
  const [usarVozPropia, setUsarVozPropia] = useState(true);

  const reconocimientoRef = useRef<SpeechRecognitionInstance | null>(null);
  const timerGrabacionRef = useRef<number | null>(null);
  const transcripcionRef = useRef('');

  const detenerLectura = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setHablando(false);
  }, []);

  const hablar = useCallback(
    (texto: string) => {
      if (!usarVozPropia || !texto.trim()) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(texto);
      utterance.lang = 'es-PE';
      utterance.rate = velocidad;

      utterance.onstart = () => setHablando(true);
      utterance.onend = () => setHablando(false);
      utterance.onerror = () => setHablando(false);

      window.speechSynthesis.speak(utterance);
    },
    [usarVozPropia, velocidad]
  );

  const alternarVelocidad = useCallback(() => {
    setVelocidad((prev) => {
      const nueva = prev === 1 ? 1.35 : 1;
      hablar(nueva === 1.35 ? 'Velocidad rápida activada' : 'Velocidad normal activada');
      return nueva;
    });
  }, [hablar]);

  const limpiarTimerGrabacion = useCallback(() => {
    if (timerGrabacionRef.current !== null) {
      window.clearTimeout(timerGrabacionRef.current);
      timerGrabacionRef.current = null;
    }
  }, []);

  const cancelarGrabacion = useCallback(() => {
    limpiarTimerGrabacion();
    transcripcionRef.current = '';
    if (reconocimientoRef.current) {
      try {
        reconocimientoRef.current.abort();
      } catch {
        // Ignorar si ya estaba detenido
      }
      reconocimientoRef.current = null;
    }
    setGrabando(false);
  }, [limpiarTimerGrabacion]);

  const iniciarGrabacion = useCallback(
    (alFinalizar: (textoReconocido: string) => void, alError: (mensaje: string) => void) => {
      detenerLectura();
      cancelarGrabacion();

      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechRec) {
        alError('Este navegador no soporta reconocimiento de voz.');
        return false;
      }

      const rec = new SpeechRec();
      rec.lang = 'es-PE';
      rec.continuous = true;
      rec.interimResults = true;
      transcripcionRef.current = '';

      rec.onresult = (event) => {
        let textoAcumulado = '';
        for (let i = 0; i < event.results.length; i++) {
          textoAcumulado += event.results[i][0].transcript;
        }
        transcripcionRef.current = textoAcumulado.trim();
      };

      rec.onerror = (event) => {
        limpiarTimerGrabacion();
        setGrabando(false);
        if (event.error !== 'aborted') {
          alError('No pude escuchar bien. Intenta acercarte al micrófono.');
        }
      };

      rec.onend = () => {
        limpiarTimerGrabacion();
        setGrabando(false);
        const textoFinal = transcripcionRef.current.trim();
        transcripcionRef.current = '';
        if (textoFinal) {
          alFinalizar(textoFinal);
        }
      };

      try {
        reconocimientoRef.current = rec;
        rec.start();
        setGrabando(true);
        timerGrabacionRef.current = window.setTimeout(() => {
          rec.stop();
        }, 15_000);
        return true;
      } catch {
        setGrabando(false);
        alError('No se pudo activar el micrófono.');
        return false;
      }
    },
    [cancelarGrabacion, detenerLectura, limpiarTimerGrabacion]
  );

  const detenerYEnviarGrabacion = useCallback(() => {
    limpiarTimerGrabacion();
    if (reconocimientoRef.current) {
      try {
        reconocimientoRef.current.stop();
      } catch {
        setGrabando(false);
      }
    }
  }, [limpiarTimerGrabacion]);

  useEffect(() => {
    return () => {
      detenerLectura();
      cancelarGrabacion();
    };
  }, [cancelarGrabacion, detenerLectura]);

  return {
    hablando,
    grabando,
    velocidad,
    usarVozPropia,
    setUsarVozPropia,
    hablar,
    detenerLectura,
    alternarVelocidad,
    iniciarGrabacion,
    detenerYEnviarGrabacion,
    cancelarGrabacion,
  };
}
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Mic, Square, Volume2, Gauge, FileUp, XCircle } from 'lucide-react';
import { iniciarSesionAnonima } from './services/firebase';
import { comprimirDesdeElemento } from './services/procesadorImagen';
import { procesarArchivoEntrada, type ArchivoProcesado } from './services/procesadorEntrada';
import { useAudioFeedback } from './hooks/useAudioFeedback';
import { useSpeech } from './hooks/useSpeech';

interface RespuestaDocumento {
  success: boolean;
  tipoDocumento: string;
  resumen: string;
  textoCompleto: string;
  advertencias: string[];
  requiereRevision: boolean;
  error?: string;
}

export function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const presionLargaRef = useRef(false);

  const [tokenUsuario, setTokenUsuario] = useState<string>('');
  const [camaraActiva, setCamaraActiva] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [mensajeEstado, setMensajeEstado] = useState('Iniciando VozCerca...');
  const [mensajeError, setMensajeError] = useState('');
  const [ultimoDocumento, setUltimoDocumento] = useState<RespuestaDocumento | null>(null);
  const [archivoActual, setArchivoActual] = useState<ArchivoProcesado | null>(null);

  const {
    iniciarPulsoEspera,
    detenerPulsoEspera,
    feedbackCaptura,
    feedbackExito,
    feedbackGrabando,
    feedbackError,
  } = useAudioFeedback();

  const {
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
  } = useSpeech();

  useEffect(() => {
    let streamActivo: MediaStream | null = null;

    async function inicializar() {
      try {
        const user = await iniciarSesionAnonima();
        const token = await user.getIdToken();
        setTokenUsuario(token);
      } catch {
        setMensajeError('No se pudo iniciar la sesión segura. Revisa tu conexión.');
      }

      try {
        if (navigator.mediaDevices?.getUserMedia) {
          streamActivo = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          if (videoRef.current) {
            videoRef.current.srcObject = streamActivo;
            setCamaraActiva(true);
          }
        }
      } catch {
        setCamaraActiva(false);
      }

      setMensajeEstado('Listo. Escanea arriba, importa un PDF o pregunta abajo.');
    }

    void inicializar();

    return () => {
      streamActivo?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const enviarAlServidor = useCallback(
    async (archivo: ArchivoProcesado, pregunta: string | null) => {
      if (!tokenUsuario) {
        setMensajeError('Espera un segundo mientras se conecta la sesión.');
        return;
      }

      setMensajeError('');
      setProcesando(true);
      const etiquetaTipo = archivo.mimeType === 'application/pdf' ? 'PDF' : 'imagen';
      setMensajeEstado(
        pregunta
          ? `Consultando sobre ${etiquetaTipo}: "${pregunta}"...`
          : `Analizando ${etiquetaTipo}, espera un momento...`
      );
      iniciarPulsoEspera();

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 18_000);

      try {
        const respuesta = await fetch('/api/analizar-documento', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenUsuario}`,
          },
          body: JSON.stringify({
            archivoBase64: archivo.base64,
            mimeType: archivo.mimeType,
            pregunta,
          }),
          signal: controller.signal,
        });

        const data = (await respuesta.json()) as RespuestaDocumento;

        if (!respuesta.ok || !data.success) {
          throw new Error(data.error || 'No se pudo interpretar el contenido.');
        }

        setUltimoDocumento(data);
        setArchivoActual(archivo);
        feedbackExito();

        const textoAviso =
          data.advertencias.length > 0 ? `Aviso importante: ${data.advertencias.join(' ')} ` : '';
        const lecturaFinal = `${textoAviso}${data.resumen}`;

        setMensajeEstado(lecturaFinal);
        hablar(lecturaFinal);
      } catch (error) {
        detenerPulsoEspera();
        if (error instanceof DOMException && error.name === 'AbortError') {
          setMensajeEstado('Operación cancelada o tiempo agotado.');
          return;
        }
        feedbackError();
        const textoError =
          error instanceof Error ? error.message : 'Hubo un problema al leer el archivo.';
        setMensajeError(textoError);
        hablar(textoError);
      } finally {
        window.clearTimeout(timeoutId);
        abortControllerRef.current = null;
        setProcesando(false);
      }
    },
    [
      detenerPulsoEspera,
      feedbackError,
      feedbackExito,
      hablar,
      iniciarPulsoEspera,
      tokenUsuario,
    ]
  );

  const manejarZonaSuperior = () => {
    if (hablando) {
      detenerLectura();
      setMensajeEstado('Lectura detenida.');
      return;
    }

    if (procesando) return;

    if (camaraActiva && videoRef.current && videoRef.current.videoWidth > 0) {
      feedbackCaptura();
      const captura = comprimirDesdeElemento(
        videoRef.current,
        videoRef.current.videoWidth,
        videoRef.current.videoHeight
      );
      void enviarAlServidor(captura, null);
    } else {
      fileInputRef.current?.click();
    }
  };

  const manejarArchivoSeleccionado = async (event: ChangeEvent<HTMLInputElement>) => {
    const archivo = event.target.files?.[0];
    event.target.value = '';
    if (!archivo) return;

    try {
      const procesado = await procesarArchivoEntrada(archivo);
      feedbackCaptura();
      void enviarAlServidor(procesado, null);
    } catch (error) {
      feedbackError();
      const mensaje =
        error instanceof Error ? error.message : 'No se pudo procesar el archivo seleccionado.';
      setMensajeError(mensaje);
      hablar(mensaje);
    }
  };

  const lanzarPreguntaPorVoz = () => {
    if (procesando) return;

    if (!archivoActual) {
      const aviso = 'Primero escanea con la cámara o importa una imagen o PDF arriba.';
      setMensajeError(aviso);
      hablar(aviso);
      return;
    }

    if (grabando) {
      detenerYEnviarGrabacion();
      return;
    }

    const inicioOk = iniciarGrabacion(
      (textoReconocido) => {
        void enviarAlServidor(archivoActual, textoReconocido);
      },
      (errorVoz) => {
        feedbackError();
        setMensajeError(errorVoz);
        hablar(errorVoz);
      }
    );

    if (inicioOk) {
      feedbackGrabando();
      setMensajeEstado('Escuchando pregunta... habla ahora.');
    }
  };

  const cancelarTodo = () => {
    abortControllerRef.current?.abort();
    cancelarGrabacion();
    detenerLectura();
    detenerPulsoEspera();
    setProcesando(false);
    setMensajeError('');
    setMensajeEstado('Operación cancelada.');
  };

  return (
    <main className="relative flex h-[100dvh] w-full flex-col bg-black text-white select-none">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf"
        onChange={(e) => void manejarArchivoSeleccionado(e)}
        aria-label="Seleccionar imagen o documento PDF"
        className="hidden"
      />

      {/* Barra superior accesible con objetivos táctiles >= 48px */}
      <header className="relative z-10 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b-2 border-white/30 bg-black/90 px-3 py-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={procesando || grabando}
          aria-label="Importar archivo PDF o imagen desde el dispositivo"
          className="flex min-h-12 min-w-12 items-center gap-2 rounded-xl border-2 border-amber-300 bg-zinc-900 px-3 text-sm font-bold text-amber-300 disabled:opacity-40"
        >
          <FileUp className="h-5 w-5" aria-hidden="true" />
          <span>Importar PDF/Foto</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (ultimoDocumento?.textoCompleto) {
              hablar(ultimoDocumento.textoCompleto);
            } else {
              hablar('Aún no hay ningún contenido escaneado o importado.');
            }
          }}
          disabled={!ultimoDocumento || procesando}
          aria-label="Leer texto completo extraído"
          className="flex min-h-12 min-w-12 items-center gap-2 rounded-xl border-2 border-white bg-zinc-900 px-3 text-sm font-bold text-white disabled:opacity-40"
        >
          <Volume2 className="h-5 w-5" aria-hidden="true" />
          <span>Leer todo</span>
        </button>

        <button
          type="button"
          onClick={alternarVelocidad}
          aria-label={`Cambiar velocidad de lectura. Actual: ${velocidad === 1 ? 'normal' : 'rápida'}`}
          className="flex min-h-12 min-w-12 items-center gap-1 rounded-xl border-2 border-white bg-zinc-900 px-3 text-sm font-bold text-white"
        >
          <Gauge className="h-5 w-5" aria-hidden="true" />
          <span>{velocidad}x</span>
        </button>

        <button
          type="button"
          onClick={() => {
            detenerLectura();
            setUsarVozPropia((prev) => !prev);
          }}
          aria-pressed={usarVozPropia}
          aria-label={
            usarVozPropia
              ? 'Voz de la aplicación activada. Toca para usar solo TalkBack'
              : 'Modo TalkBack activado. Toca para activar voz de la aplicación'
          }
          className="min-h-12 rounded-xl border-2 border-white bg-zinc-900 px-3 text-sm font-bold text-white"
        >
          {usarVozPropia ? 'Voz App' : 'TalkBack'}
        </button>

        {(procesando || hablando || grabando) && (
          <button
            type="button"
            onClick={cancelarTodo}
            aria-label="Cancelar operación en curso"
            className="flex min-h-12 min-w-12 items-center gap-1 rounded-xl border-2 border-red-400 bg-red-950 px-3 text-sm font-bold text-red-200"
          >
            <XCircle className="h-5 w-5" aria-hidden="true" />
            <span>Cancelar</span>
          </button>
        )}
      </header>

      {/* Regiones vivas diferenciadas para lectores de pantalla */}
      <section className="relative z-10 bg-black/95 px-4 py-2 text-center">
        <p aria-live="polite" aria-atomic="true" className="text-base font-semibold text-zinc-100">
          {mensajeEstado}
        </p>
        {mensajeError && (
          <p
            role="alert"
            aria-live="assertive"
            className="mt-1 text-base font-bold text-red-400"
          >
            {mensajeError}
          </p>
        )}
      </section>

      {/* ZONA 1: Escanear con cámara o elegir archivo */}
      <button
        type="button"
        onClick={manejarZonaSuperior}
        disabled={procesando || grabando}
        aria-busy={procesando}
        aria-label={
          hablando
            ? 'Detener lectura en voz alta'
            : camaraActiva
              ? 'Escanear con la cámara'
              : 'Seleccionar imagen o documento PDF para leer'
        }
        className="relative z-10 flex flex-1 flex-col items-center justify-center gap-3 border-b-4 border-white bg-[#FFD60A] px-6 text-black active:brightness-90 disabled:opacity-60"
      >
        {hablando ? (
          <>
            <Square className="h-14 w-14 fill-black" aria-hidden="true" />
            <span className="text-3xl font-extrabold tracking-tight">DETENER VOZ</span>
            <span className="text-lg font-bold">Toca para silenciar</span>
          </>
        ) : camaraActiva ? (
          <>
            <Camera className="h-14 w-14" aria-hidden="true" />
            <span className="text-3xl font-extrabold tracking-tight">
              {procesando ? 'ANALIZANDO...' : 'ESCANEAR'}
            </span>
            <span className="text-lg font-bold">Toca aquí para capturar con cámara</span>
          </>
        ) : (
          <>
            <FileUp className="h-14 w-14" aria-hidden="true" />
            <span className="text-3xl font-extrabold tracking-tight">
              {procesando ? 'ANALIZANDO...' : 'SUBIR PDF O FOTO'}
            </span>
            <span className="text-lg font-bold">Elige una imagen o documento PDF</span>
          </>
        )}
      </button>

      {/* ZONA 2: Preguntar por voz sobre la imagen o PDF activo */}
      <button
        type="button"
        disabled={procesando}
        onPointerDown={() => {
          if (grabando) return;
          presionLargaRef.current = true;
          lanzarPreguntaPorVoz();
        }}
        onPointerUp={() => {
          if (presionLargaRef.current && grabando) {
            presionLargaRef.current = false;
            detenerYEnviarGrabacion();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            lanzarPreguntaPorVoz();
          }
        }}
        aria-pressed={grabando}
        aria-label={
          grabando
            ? 'Grabando pregunta. Suelta o toca de nuevo para enviar'
            : 'Mantén presionado o toca para preguntar sobre la imagen o PDF'
        }
        className={`relative z-10 flex flex-[0.85] flex-col items-center justify-center gap-3 px-6 text-black transition-colors disabled:opacity-60 ${
          grabando ? 'bg-red-500 text-white' : 'bg-[#00B4D8]'
        }`}
      >
        <Mic className="h-14 w-14" aria-hidden="true" />
        <span className="text-3xl font-extrabold tracking-tight">
          {grabando ? 'ESCUCHANDO...' : 'PREGUNTAR'}
        </span>
        <span className="text-lg font-bold">
          {grabando ? 'Suelta o toca para enviar' : 'Mantén presionado o toca para hablar'}
        </span>
      </button>
    </main>
  );
}

export default App;
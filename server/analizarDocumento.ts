import { GoogleGenAI, Type } from '@google/genai';

export interface RespuestaDocumento {
  success: boolean;
  tipoDocumento: string;
  resumen: string;
  textoCompleto: string;
  advertencias: string[];
  requiereRevision: boolean;
}

const MIMES_PERMITIDOS = ['image/jpeg', 'image/webp', 'image/png', 'application/pdf'];
const MAX_BASE64_CHARS = 5_600_000; // ~4 MB binarios
const MAX_PAGINAS_PDF = 10;

const PROMPT_SISTEMA = `
Eres el motor de accesibilidad de VozCerca, una aplicación para personas ciegas o con baja visión.
Analiza la imagen o documento PDF enviado y responde SIEMPRE en español claro, directo y fácil de escuchar en voz alta.
Reglas obligatorias:
1. Si la imagen o página escaneada está muy borrosa, oscura o cortada, indica en "resumen" qué debe corregir el usuario y pon "requiereRevision": true.
2. Si el contenido es una receta médica, orden de examen o caja de medicamentos, lee fielmente el texto e incluye obligatoriamente en "advertencias": "Este contenido parece una receta o medicamento. La lectura es solo informativa y no reemplaza la indicación de un profesional de la salud." y pon "requiereRevision": true.
3. Si el usuario hace una pregunta específica, respóndela primero de forma directa en el campo "resumen".
4. En documentos PDF de varias páginas, organiza el "resumen" de forma clara mencionando los datos clave (montos, fechas, indicaciones o títulos principales).
`;

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function validarContenidoReal(base64: string, mimeType: string): void {
  const muestra = Buffer.from(base64.slice(0, 48), 'base64');

  if (mimeType === 'application/pdf') {
    if (muestra.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('El contenido del archivo no corresponde a un PDF auténtico.');
    }

    const bufferCompleto = Buffer.from(base64, 'base64');
    const textoCrudo = bufferCompleto.toString('latin1');
    const coincidenciasPaginas = textoCrudo.match(/\/Type\s*\/Page\b/g);
    const totalPaginas = coincidenciasPaginas ? coincidenciasPaginas.length : 0;

    if (totalPaginas > MAX_PAGINAS_PDF) {
      throw new Error(
        `El PDF tiene ${totalPaginas} páginas. El límite actual es de ${MAX_PAGINAS_PDF} páginas.`
      );
    }
    return;
  }

  if (mimeType === 'image/jpeg') {
    const esJpeg = muestra[0] === 0xff && muestra[1] === 0xd8 && muestra[2] === 0xff;
    if (!esJpeg) throw new Error('El contenido del archivo no corresponde a una imagen JPEG válida.');
    return;
  }

  if (mimeType === 'image/png') {
    const esPng =
      muestra[0] === 0x89 &&
      muestra[1] === 0x50 &&
      muestra[2] === 0x4e &&
      muestra[3] === 0x47;
    if (!esPng) throw new Error('El contenido del archivo no corresponde a una imagen PNG válida.');
    return;
  }

  if (mimeType === 'image/webp') {
    const esWebp =
      muestra.subarray(0, 4).toString('ascii') === 'RIFF' &&
      muestra.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!esWebp) throw new Error('El contenido del archivo no corresponde a una imagen WebP válida.');
  }
}

function formatearErrorAmigable(error: unknown): string {
  const texto = error instanceof Error ? error.message : '';

  if (texto.includes('503') || texto.includes('UNAVAILABLE') || texto.includes('high demand')) {
    return 'El servicio de lectura está muy ocupado en este momento. Espera unos segundos e intenta de nuevo.';
  }
  if (texto.includes('429') || texto.includes('RESOURCE_EXHAUSTED') || texto.includes('quota')) {
    return 'Se alcanzó el límite temporal de consultas gratuitas. Espera un minuto e intenta otra vez.';
  }
  if (texto.includes('API_KEY') || texto.includes('401') || texto.includes('403')) {
    return 'Error de configuración con la clave de acceso del servidor.';
  }
  if (texto && !texto.trim().startsWith('{')) {
    return texto;
  }
  return 'No se pudo analizar el archivo en este momento. Intenta de nuevo.';
}

export async function procesarArchivoConGemini(
  apiKey: string,
  modelo: string,
  archivoBase64: string,
  mimeType: string,
  pregunta: string | null
): Promise<RespuestaDocumento> {
  if (!apiKey) {
    throw new Error('Falta configurar GEMINI_API_KEY en el archivo .env');
  }

  if (!MIMES_PERMITIDOS.includes(mimeType)) {
    throw new Error('Formato no permitido. Envía una imagen JPG, PNG, WebP o un documento PDF.');
  }

  if (!archivoBase64 || archivoBase64.length < 100 || archivoBase64.length > MAX_BASE64_CHARS) {
    throw new Error('El archivo está vacío o supera el tamaño máximo permitido de 4 MB.');
  }

  validarContenidoReal(archivoBase64, mimeType);

  const ai = new GoogleGenAI({ apiKey });
  const esPdf = mimeType === 'application/pdf';

  const instruccionUsuario = pregunta
    ? `El usuario pregunta sobre este ${esPdf ? 'documento PDF' : 'elemento'}: "${pregunta}". Responde su pregunta con precisión basándote solo en el contenido enviado.`
    : esPdf
      ? 'Identifica qué tipo de documento PDF es, resume sus puntos, fechas o montos más importantes y extrae el texto completo legible.'
      : 'Describe qué tipo de documento, etiqueta u objeto se ve en la imagen, da un resumen breve de lo más importante y extrae el texto completo legible.';

  for (let intento = 1; intento <= 2; intento++) {
    try {
      const response = await ai.models.generateContent({
        model: modelo || 'gemini-3.5-flash-lite',
        contents: [
          {
            inlineData: {
              data: archivoBase64,
              mimeType,
            },
          },
          instruccionUsuario,
        ],
        config: {
          systemInstruction: PROMPT_SISTEMA,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              success: { type: Type.BOOLEAN },
              tipoDocumento: { type: Type.STRING },
              resumen: { type: Type.STRING },
              textoCompleto: { type: Type.STRING },
              advertencias: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              requiereRevision: { type: Type.BOOLEAN },
            },
            required: [
              'success',
              'tipoDocumento',
              'resumen',
              'textoCompleto',
              'advertencias',
              'requiereRevision',
            ],
          },
        },
      });

      if (!response.text) {
        throw new Error('El modelo no devolvió contenido legible.');
      }

      return JSON.parse(response.text) as RespuestaDocumento;
    } catch (error) {
      const mensajeCrudo = error instanceof Error ? error.message : '';
      const esSaturacion =
        mensajeCrudo.includes('503') ||
        mensajeCrudo.includes('UNAVAILABLE') ||
        mensajeCrudo.includes('high demand');

      if (intento === 1 && esSaturacion) {
        await esperar(1200);
        continue;
      }

      throw new Error(formatearErrorAmigable(error));
    }
  }

  throw new Error('No se pudo analizar el archivo en este momento. Intenta de nuevo.');
}
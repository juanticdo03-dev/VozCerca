import type { ArchivoProcesado } from './procesadorEntrada';

const MAX_BYTES_PDF = 4 * 1024 * 1024; // 4 MB límite en MVP

function arrayBufferABase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const tamanoBloque = 0x8000;
  let binario = '';

  for (let i = 0; i < bytes.length; i += tamanoBloque) {
    const subarreglo = bytes.subarray(i, i + tamanoBloque);
    binario += String.fromCharCode(...subarreglo);
  }

  return btoa(binario);
}

export async function procesarArchivoPdf(archivo: File): Promise<ArchivoProcesado> {
  if (archivo.type !== 'application/pdf' && !archivo.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('El archivo seleccionado no es un documento PDF válido.');
  }

  if (archivo.size === 0) {
    throw new Error('El archivo PDF está vacío.');
  }

  if (archivo.size > MAX_BYTES_PDF) {
    throw new Error('El PDF supera el límite de 4 MB permitido en esta versión.');
  }

  const buffer = await archivo.arrayBuffer();
  const cabecera = new Uint8Array(buffer.slice(0, 5));
  const firma = String.fromCharCode(...cabecera);

  if (firma !== '%PDF-') {
    throw new Error('El archivo no tiene una estructura PDF válida o está dañado.');
  }

  return {
    base64: arrayBufferABase64(buffer),
    mimeType: 'application/pdf',
    nombre: archivo.name,
  };
}
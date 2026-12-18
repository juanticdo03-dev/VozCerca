import { procesarArchivoImagen } from './procesadorImagen';
import { procesarArchivoPdf } from './procesadorPdf';

export interface ArchivoProcesado {
  base64: string;
  mimeType: 'image/jpeg' | 'application/pdf';
  nombre: string;
}

export async function procesarArchivoEntrada(archivo: File): Promise<ArchivoProcesado> {
  if (archivo.type === 'application/pdf' || archivo.name.toLowerCase().endsWith('.pdf')) {
    return procesarArchivoPdf(archivo);
  }

  if (archivo.type.startsWith('image/')) {
    return procesarArchivoImagen(archivo);
  }

  throw new Error('Formato no soportado. Selecciona una imagen (JPG, PNG, WebP) o un PDF.');
}
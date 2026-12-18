import type { ArchivoProcesado } from './procesadorEntrada';

const TIPOS_IMAGEN_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES_IMAGEN = 10 * 1024 * 1024; // 10 MB antes de comprimir

export function comprimirDesdeElemento(
  fuente: HTMLVideoElement | HTMLImageElement,
  anchoOriginal: number,
  altoOriginal: number,
  nombre = 'captura-camara.jpg'
): ArchivoProcesado {
  const maxAncho = 1024;
  const escala = anchoOriginal > maxAncho ? maxAncho / anchoOriginal : 1;
  const ancho = Math.round(anchoOriginal * escala);
  const alto = Math.round(altoOriginal * escala);

  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo preparar el lienzo para procesar la imagen.');
  }

  ctx.drawImage(fuente, 0, 0, ancho, alto);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const base64 = dataUrl.split(',')[1] ?? '';

  if (!base64) {
    throw new Error('No se pudo generar la imagen comprimida.');
  }

  return {
    base64,
    mimeType: 'image/jpeg',
    nombre,
  };
}

export function procesarArchivoImagen(archivo: File): Promise<ArchivoProcesado> {
  if (!TIPOS_IMAGEN_PERMITIDOS.includes(archivo.type)) {
    return Promise.reject(
      new Error('Formato de imagen no compatible. Usa JPG, PNG o WebP.')
    );
  }

  if (archivo.size > MAX_BYTES_IMAGEN) {
    return Promise.reject(
      new Error('La imagen pesa demasiado. Elige una foto menor a 10 MB.')
    );
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const urlTemporal = URL.createObjectURL(archivo);

    img.onload = () => {
      try {
        const resultado = comprimirDesdeElemento(
          img,
          img.naturalWidth,
          img.naturalHeight,
          archivo.name
        );
        URL.revokeObjectURL(urlTemporal);
        resolve(resultado);
      } catch (error) {
        URL.revokeObjectURL(urlTemporal);
        reject(error);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(urlTemporal);
      reject(new Error('No se pudo abrir la imagen seleccionada.'));
    };

    img.src = urlTemporal;
  });
}
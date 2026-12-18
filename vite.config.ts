import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { procesarArchivoConGemini } from './server/analizarDocumento.ts';

function apiVozCercaPlugin(geminiApiKey: string, geminiModel: string): Plugin {
  const consumoPorUsuario = new Map<string, { conteo: number; inicioVentana: number }>();

  return {
    name: 'api-vozcerca',
    configureServer(server) {
      server.middlewares.use('/api/analizar-documento', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ success: false, error: 'Método no permitido' }));
          return;
        }

        const authHeader = req.headers.authorization || '';
        if (!authHeader.startsWith('Bearer ') || authHeader.length < 30) {
          res.statusCode = 401;
          res.end(JSON.stringify({ success: false, error: 'Sesión no autorizada' }));
          return;
        }

        const claveUsuario = authHeader.slice(7, 35);
        const ahora = Date.now();
        const registro = consumoPorUsuario.get(claveUsuario);

        if (!registro || ahora - registro.inicioVentana > 3_600_000) {
          consumoPorUsuario.set(claveUsuario, { conteo: 1, inicioVentana: ahora });
        } else if (registro.conteo >= 15) {
          res.statusCode = 429;
          res.end(
            JSON.stringify({
              success: false,
              error: 'Límite de 15 consultas por hora alcanzado. Intenta más tarde.',
            })
          );
          return;
        } else {
          registro.conteo += 1;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
            archivoBase64?: string;
            imagenBase64?: string;
            mimeType?: string;
            pregunta?: string | null;
          };

          const base64Recibido = body.archivoBase64 ?? body.imagenBase64 ?? '';

          const resultado = await procesarArchivoConGemini(
            geminiApiKey,
            geminiModel,
            base64Recibido,
            body.mimeType ?? 'image/jpeg',
            body.pregunta ?? null
          );

          res.statusCode = 200;
          res.end(JSON.stringify(resultado));
        } catch (error) {
          const mensaje =
            error instanceof Error ? error.message : 'Error al procesar el archivo.';
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: mensaje }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      apiVozCercaPlugin(
        env.GEMINI_API_KEY || '',
        env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
      ),
      VitePWA({
        registerType: 'autoUpdate',
        manifest: {
          name: 'VozCerca - Asistente Visual Accesible',
          short_name: 'VozCerca',
          description: 'Lector inteligente de imágenes y documentos PDF mediante voz',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          orientation: 'portrait',
          lang: 'es',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
      }),
    ],
  };
});
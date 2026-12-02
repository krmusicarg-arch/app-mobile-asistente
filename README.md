# Asistente Familiar móvil

PWA React para Android/iOS. Para entrada de voz captura audio con
`getUserMedia()` y `MediaRecorder`; manda la grabación autenticada a
`POST /api/transcribe` y envía automáticamente el texto devuelto a
`POST /api/chat`. La síntesis de respuesta conserva el `SpeechSynthesis` actual,
incluido el paso de reproducción mediante toque que requiere iOS.

Si el navegador no dispone de grabación o falla la transcripción, la PWA
mantiene `SpeechRecognition` como alternativa. La clave de Groq solo vive en
el backend. El audio no se conserva en la aplicación.

## Desarrollo local

1. Inicia el backend siguiendo `../esp32-chat/README.md`.
2. Desde esta carpeta ejecuta `npm install` y `npm run dev`.
3. Vite envía `/api/*` al backend local en `http://localhost:8787`. Para otro
   destino local, define `ASSISTANT_DEV_BACKEND_URL` antes de iniciar Vite.
4. Abre la PWA en HTTPS (o `localhost` durante el desarrollo), concede permiso
   al micrófono y prueba el botón: una pulsación inicia y otra detiene la
   grabación. Para iPhone instalada, la primera reproducción de la respuesta
   puede requerir tocar el control de reproducción que muestra la app.

## Compilación y despliegue

1. Copia `.env.example` a `.env.production` y configura
   `VITE_ASSISTANT_BACKEND_URL` con el origen HTTPS del backend (sin `/api`).
2. Ejecuta `npm run build`; publica el contenido de `dist/` como sitio estático
   HTTPS. Configura ese origen exacto en `ASSISTANT_MOBILE_ORIGINS` del backend.
3. En Vercel, los valores `VITE_*` se incorporan al bundle y son públicos.
   No pongas allí el código familiar, el token de dispositivo ni claves API.

La primera vez se solicita el código familiar (de al menos 24 caracteres) y se
elige el integrante. El backend firma una sesión temporal de siete días
vinculada a esa persona. El código nunca se guarda en el navegador; al vencer la
sesión se vuelve a pedir.

## Compatibilidad y límites

La grabación selecciona dinámicamente WebM/Opus, MP4 o Ogg según el navegador.
Se limita cada toma a 120 segundos; el backend admite grabaciones hasta 4 MiB,
dejando margen bajo el límite de tamaño de solicitud de Vercel.
Safari iOS y Chrome Android requieren permiso del micrófono y un contexto
seguro. Si Whisper falla, la PWA intenta el reconocimiento anterior cuando el
navegador lo ofrece. La API key no forma parte del bundle `VITE_*`.

Para el formato del endpoint, la autenticación, la configuración de
`GROQ_API_KEY` y el protocolo de PCM para integrar el ESP32-S3, consulta
`../esp32-chat/README.md`, apartado «Transcripción de voz para la PWA y
ESP32-S3».

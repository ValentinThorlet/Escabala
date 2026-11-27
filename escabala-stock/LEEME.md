# Es Cábala · Stock — Guía de instalación

App para registrar ventas y controlar el stock desde el celular (iPhone y Android),
que funciona **sin internet** y comparte los datos entre los 3 dueños.

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
|---|---|
| `index.html`, `styles.css`, `app.js` | La app (pantallas y lógica) |
| `datos.js` | El stock real del 27/11 (se carga solo la primera vez) |
| `db-local.js` | Modo prueba: guarda los datos solo en el celular |
| `db-firebase.js` | Modo compartido: Firebase, offline y sincronización |
| `firebase-config.js` | **Acá pegás los datos de tu proyecto de Firebase** |
| `iconos.js` | Los íconos de la app (Lucide, licencia libre ISC) |
| `sw.js` | Hace que la app abra sin internet |
| `manifest.webmanifest`, `icons/` | Nombre e ícono al instalarla |
| `vendor/` | Librerías de Firebase (no tocar) |
| `firestore.rules` | Reglas de seguridad para pegar en Firebase |

---

## PASO 1 — Publicarla en GitHub Pages (gratis)

1. Entrá a github.com y creá un repositorio nuevo **público**, por ejemplo `escabala-stock`.
2. En el repositorio: **Add file → Upload files** y arrastrá **todo el contenido** de esta carpeta
   (incluidas las carpetas `icons` y `vendor`). Después tocá **Commit changes**.
3. Andá a **Settings → Pages**. En "Branch" elegí `main` y `/ (root)`, y guardá.
4. Esperá 1 o 2 minutos. Tu app va a quedar en:
   `https://TU-USUARIO.github.io/escabala-stock/`

En este punto ya la podés abrir y probar en **MODO PRUEBA** (los datos quedan solo en ese celular).

## PASO 2 — Crear Firebase (para compartir entre los 3)

1. Entrá a https://console.firebase.google.com con tu cuenta de Google → **Crear un proyecto**
   (nombre: `escabala`). Podés desactivar Google Analytics.
2. **Authentication** → Comenzar → pestaña "Método de acceso" → activá **Correo electrónico/contraseña**.
3. **Authentication → Usuarios → Agregar usuario**: creá los 3 usuarios (email y contraseña de cada dueño).
4. **Authentication → Configuración → Dominios autorizados** → agregá `TU-USUARIO.github.io`.
5. **Firestore Database** → Crear base de datos → modo producción → ubicación `southamerica-east1` (São Paulo).
6. En Firestore → pestaña **Reglas**: borrá lo que hay, pegá el contenido de `firestore.rules`,
   **cambiá los 3 emails por los de ustedes** y tocá **Publicar**.
7. Ruedita ⚙ **Configuración del proyecto** → abajo "Tus apps" → ícono **Web `</>`** → registrá la app
   (sin Hosting). Te muestra un bloque `firebaseConfig = { apiKey: ..., ... }`.
8. Copiá esos valores en `firebase-config.js` y subí ese archivo de nuevo a GitHub (reemplazándolo).
   *Estos datos no son secretos: la seguridad la dan las reglas y los usuarios.*

## PASO 3 — Primer uso

1. Abrí la app, entrá con tu usuario y poné tu nombre.
2. ⚙ Ajustes → **Cargar el stock inicial (27/11)**. **Lo hace uno solo de los 3, una sola vez.**
3. Los otros dos entran con su usuario y ya ven el mismo stock.

## PASO 4 — Instalarla en el celular

- **iPhone:** abrí el link en **Safari** → botón Compartir (cuadrado con flecha) → **Agregar a inicio**.
- **Android:** abrí el link en **Chrome** → menú ⋮ → **Instalar app** (o "Agregar a pantalla principal").

**Importante:** la primera vez abrila **con internet** y entrá con tu usuario. Después ya funciona sin señal.

---

## Cómo funciona sin internet

- Las ventas se guardan en el celular al instante. Arriba vas a ver **"Sin señal · por subir"**.
- Cuando vuelve la señal se suben solas y pasa a **"✓ Sincronizado"**. Para eso hay que abrir la app con internet.
- Si dos venden la **misma última unidad** sin señal, al sincronizar ese talle queda en negativo
  y la app muestra un aviso rojo en Stock para corregirlo. En ferias conviene que una sola persona maneje la venta.

## Cómo actualizar la app cuando hay una versión nueva

1. Descomprimí el zip nuevo en la PC.
2. En GitHub, entrá al repositorio → **Add file → Upload files**.
3. Arrastrá **todo el contenido** de la carpeta nueva (incluidas `icons` y `vendor`) y tocá **Commit changes**.
   GitHub reemplaza los archivos que tienen el mismo nombre.
   ⚠️ Si ya pegaste tus datos en `firebase-config.js`, **no subas el `firebase-config.js` vacío del zip nuevo**
   (sacalo de la selección antes de arrastrar), o volvé a pegarle tus datos.
4. Esperá 1–2 minutos. En el celular: abrí la app con internet, cerrala del todo y volvé a abrirla.
   Con eso toma la versión nueva. Si el ícono sigue siendo el viejo, borrá la app de la pantalla y volvé a instalarla.

## Si cambiás algo del código

Subí el número de `VERSION` en `sw.js` (por ejemplo `escabala-v2`) para que los celulares descarguen la versión nueva.

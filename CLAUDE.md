# ConqueRun — Contexto para Claude

## Qué es esto

App de running donde conquistar barrios corriendo. El usuario sale a correr, acumula puntos según distancia y ritmo, y conquista zonas geográficas. Hay rankings por ciudad, grupos y logros.

Stack: React Native + Expo SDK 54 · Firebase Auth + Firestore + Cloud Functions (gen2, europe-west1) · EAS Build + EAS Submit.

- Bundle ID: `com.conquerun.app` (iOS y Android)
- Firebase Project: `conquerrun-8d30e`
- Expo slug: `conqurun`

---

## Estado actual (noviembre 2026)

| Plataforma | Estado |
|---|---|
| iOS | ✅ Live en App Store (1.1.3). 1.1.4 (build 43) enviada a revisión el 28 nov |
| Android | ✅ Alpha: 1.1.3 aprobada, 1.1.4 (versionCode 31) subida el 25 nov. Acceso a producción aprobado el 26 nov. **1.1.4 enviada a producción el 28 nov** (100 %, 178 países), en revisión; se publica sola al aprobarse |
| Strava | ✅ Activo, Standard Tier (4-6 de 10 atletas). Desde el 2 dic cumple la API Policy: lo importado es privado, no conquista y se borra a los 7 días; webhook `stravaWebhook` activo. Falta el formulario de Extended Access tras publicar la 1.1.5; ver `privado/strava-extended-access.md` (fuera de git) |
| App Check | ⏳ `REQUIRE_APP_CHECK=false` — apps registradas, esperando >90% verificado en Firebase Console |
| Cumplimiento | 🟨 Auditoría RGPD/LSSI/DSA del 11 nov: código en git y desplegado, documentos legales publicados, datos públicos limpiados (15 nov). Quedan puntos abiertos |

**➡️ La lista viva de pendientes está en [`docs/pendientes.md`](docs/pendientes.md). Empezar por la sección "Próxima sesión".**

---

## Branches activas

- `main` — versión estable
- `fix/bugs-performance` — 1 commit pendiente de merge tras verificación en dispositivo real:
  - `App.js`: polling AsyncStorage 1s → 3s durante carrera activa
  - `CorrerScreen.js`: catch exterior en `pararCarrera` para errores inesperados
- Ya mergeadas en `main`, se pueden borrar: `docs/cumplimiento-legal`, `feature/decay-notifications` (desplegada), `feature/reactivar-strava`, `feature/resumen-carrera-bloqueo`, `fix/cumplimiento-auditoria`, `fix/modal-info-android`

**No mergear `fix/bugs-performance` sin verificar una carrera completa en dispositivo real.**

---

## Pendientes técnicos

### Inmediatos
1. **Merge `fix/bugs-performance` → `main`** — esperar verificación de carrera en dispositivo real
2. **Android producción** — 1.1.4 (31) enviada a revisión el 28 nov. Al publicarse: formulario de Strava Extended Access (urgente) y bio de Instagram con Android
3. **Build 1.1.4** — lanzada el 25 nov (branding oficial de Strava). En revisión en las dos tiendas desde el 28 nov

### Cuando las condiciones lo permitan
4. **App Check enforce** — cambiar `functions/.env.conquerrun-8d30e` a `REQUIRE_APP_CHECK=true` y `firebase deploy --only functions` cuando Firebase Console muestre >90% verificado
5. **Estado de operador en Play Console** — antes de feb 2027. Esperando a que el perfil de pagos cambie a Lope de Haro 23 (la dirección de los textos legales); declarar después, como operador, con `conquerunapp@gmail.com`

### Strava (activo)
7. **Límite de 10 atletas** — antes de que se acerquen los usuarios conectados, pedir Extended Access en strava.com/settings/api. Al llegar a 10, los nuevos no podrán conectar

---

## Comandos frecuentes

```bash
# Build Android producción y subida a Alpha (sube versionCode automáticamente)
eas build --platform android --profile production --auto-submit

# Build iOS producción
eas build --platform ios --profile production

# Deploy functions
firebase deploy --only functions

# Deploy Firestore rules
firebase deploy --only firestore:rules

# Merge fix branch (solo tras verificar en dispositivo)
git checkout main && git merge fix/bugs-performance
```

---

## Archivos clave

| Archivo | Qué hace |
|---|---|
| `screens/CorrerScreen.js` | Pantalla principal de carrera (~1100 líneas). `pararCarrera` en línea ~836, `arrancarSincronizacion` en ~495 |
| `App.js` | Polling AsyncStorage para badge de carrera activa. Línea ~234: intervalo 3s durante carrera |
| `utils/barrios.js` | `buildIndiceEspacial` (O(k)) y `calcularBarrio`. Índice espacial ya implementado |
| `utils/grupos.js` | `generarCodigo` usa `crypto.getRandomValues`, no `Math.random` |
| `utils/socialAuth.js` | Google Sign-In. `GOOGLE_WEB_CLIENT_ID = '743879769903-emv2olgja4o0nhu1b389ocdml6em79da'` |
| `functions/.env.conquerrun-8d30e` | `REQUIRE_APP_CHECK=false` — no cambiar hasta >90% verificado. También `GMAIL_USER` y `ADMIN_EMAIL`; `GMAIL_PASS` es secreto en Secret Manager |
| `google-play-service-account.json` | Clave de `eas-play-submit@…`, fuera de git. Solo puede publicar en canales de prueba, no en producción |
| `firebase-native/google-services.json` | Config Android. package: `com.conquerun.app` |
| `docs/roadmap.md` | Hoja de ruta completa con fases R1-R6 y E1-E4 |
| `docs/marketing.md` | Plan de marketing y guiones. El material vive en `~/Documents/ConqueRun-Marketing` (pendiente unificar) |
| `marketing/mapas/` | Scripts y vídeos del mapa para marketing. Fuera de git (repo público) |

---

## Decisiones de arquitectura importantes

- **App Check desactivado en producción intencionalmente** — hay muy pocos usuarios activos aún, activarlo ahora bloquearía a todos. No activar hasta >90% verificado.
- **Conquistas calculadas en cliente** — decisión temporal hasta Fase 2 (backend competitivo). Riesgo conocido de trampas, aceptado hasta que haya masa crítica de usuarios.
- **Strava activo en Standard Tier** — reactivado en la 1.1.0 aceptando el límite de 10 atletas mientras haya pocos usuarios. Ampliar el tier antes de que se llene.
- **`fix/bugs-performance` sin mergear** — los cambios son seguros pero Miguel necesita verificar en dispositivo real antes de mergear.
- **Polling 3s en App.js, 1s en CorrerScreen** — el tab bar no necesita refresh de 1s; la UI en vivo de la carrera sí.
- **Índices compuestos evitados** — preferencia explícita: queries de igualdad simples, ordenar/filtrar en cliente. No añadir índices compuestos sin consultarlo.

---

## Google Play — camino a producción

Nueva app: Google exige **12+ testers activos durante 14+ días en Prueba cerrada (Alpha)** antes de poder solicitar acceso a producción.

- Alpha creada: 4 jul 2026 (versionCode 22)
- Testers: plan de pago de Testers Community desde el 5 nov 2026 (15 testers). Requisitos cumplidos el 21 nov
- Build actual en Alpha: 29 (1.1.2), en revisión desde el 21 nov. La anterior era la 28 (1.1.1, 22 oct)
- Subida automática: `eas submit` con la cuenta de servicio `eas-play-submit`, canal `alpha` (`eas.json`)
- Tras aprobar producción: promocionar la versión de Alpha a Producción, sin build nueva

---

## URLs legales (ya publicadas)

- Privacidad: en GitHub Pages
- Términos: en GitHub Pages
- Normas de Comunidad: `normas-comunidad.html`, nueva el 11 nov — enlazada desde privacidad y términos
- Eliminación de cuenta: formulario externo

Versión corregida publicada y verificada el 15 nov (normas-comunidad 200, términos con edad mínima 14).

Ver memoria `project_legal_urls.md` para URLs exactas.

---

## Lo que NO hacer

- No activar `REQUIRE_APP_CHECK=true` hasta >90% verificado en Firebase Console
- No mergear `fix/bugs-performance` sin verificar carrera en dispositivo real
- No añadir índices compuestos en Firestore sin necesidad (preferencia del propietario: simplicidad)
- No hacer campañas ni abrir a volumen sin ampliar antes el tier de Strava (límite 10 atletas)
- No usar `Math.random()` para códigos de grupo (ya usa `crypto.getRandomValues`)
- No volver a escribir `genero`, `grupoEdad`, `segmentoGenero`, `segmentoEdad` ni `segmentoEtiqueta` en `usuariosPublicos` ni en `rankingsCiudad`: son colecciones que lee cualquier usuario autenticado e identificaban a los menores
- No bajar de 14 años la edad mínima en ningún documento ni en las reglas (LOPDGDD Art. 7)

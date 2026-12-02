// Politica de la API de Strava (1 jun 2026): las carreras importadas antes del
// cambio a "solo privado, 7 dias" se borran y se deshace todo lo que sumaron en
// datos publicos: puntos y carreras del ranking, marcas de territorio, top 10 de
// barrios, logros desbloqueados por ellas y totales del perfil.
//
// Uso:
//   node scripts/limpiarDatosStravaAntiguos.mjs           -> solo muestra lo que haria
//   node scripts/limpiarDatosStravaAntiguos.mjs --aplicar -> lo hace
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
initializeApp({ credential: cert(require('./serviceAccount.json')) });
const db = getFirestore();
const APLICAR = process.argv.includes('--aplicar');

async function main() {
  const snap = await db.collection('carreras').where('source', '==', 'strava').get();
  // Las importadas con el sistema nuevo (soloPrivada) no tocaron nada publico:
  // las borra limpiarCacheStrava cuando caducan.
  const antiguas = snap.docs.filter(d => d.data().soloPrivada !== true);
  console.log(`Carreras de Strava antiguas: ${antiguas.length} (de ${snap.size})`);

  const porUid = new Map();
  for (const d of antiguas) {
    const c = d.data();
    if (!porUid.has(c.uid)) porUid.set(c.uid, []);
    porUid.get(c.uid).push({ id: d.id, ref: d.ref, ...c });
  }

  for (const [uid, carreras] of porUid) {
    const usuarioRef = db.collection('usuarios').doc(uid);
    const usuario = (await usuarioRef.get()).data() ?? {};
    const ids = new Set(carreras.map(c => c.id));
    const puntos = carreras.reduce((s, c) => s + (c.puntosTotales ?? c.puntos ?? 0), 0);
    const metros = carreras.reduce((s, c) => s + (c.distancia ?? 0), 0);
    const segundos = carreras.reduce((s, c) => s + (c.duracion ?? 0), 0);
    const barrios = carreras.reduce((s, c) => s + (c.barriosConquistados ?? 0), 0);
    const logrosStrava = new Set(carreras.flatMap(c => c.nuevosLogros ?? []));

    console.log(`\n${usuario.nickname ?? uid}: ${carreras.length} carreras, -${puntos} pts, -${(metros / 1000).toFixed(1)} km, logros a quitar: ${[...logrosStrava].join(', ') || 'ninguno'}`);

    const ops = [];

    // 1. Perfil
    ops.push(['set', usuarioRef, {
      puntosTotales: Math.max(0, (usuario.puntosTotales ?? 0) - puntos),
      distanciaTotal: Math.max(0, (usuario.distanciaTotal ?? 0) - metros),
      duracionTotal: Math.max(0, (usuario.duracionTotal ?? 0) - segundos),
      carrerasTotal: Math.max(0, (usuario.carrerasTotal ?? 0) - carreras.length),
      barriosConquistadosHistorico: Math.max(0, (usuario.barriosConquistadosHistorico ?? 0) - barrios),
      ultimasCarreras: (usuario.ultimasCarreras ?? []).filter(c => !ids.has(c.id) && c.source !== 'strava'),
      logros: (usuario.logros ?? []).filter(l => !logrosStrava.has(l)),
      actualizadoEn: FieldValue.serverTimestamp(),
    }, { merge: true }]);

    // 2. Ranking de cada ciudad
    const porCiudad = new Map();
    for (const c of carreras) {
      const k = c.ciudadId ?? 'es-madrid';
      const acc = porCiudad.get(k) ?? { puntos: 0, carreras: 0, metros: 0 };
      acc.puntos += c.puntosTotales ?? c.puntos ?? 0;
      acc.carreras += 1;
      acc.metros += c.distancia ?? 0;
      porCiudad.set(k, acc);
    }
    for (const [ciudadId, acc] of porCiudad) {
      const ref = db.collection('rankingsCiudad').doc(`${ciudadId}_${uid}`);
      const r = (await ref.get()).data();
      if (!r) continue;
      ops.push(['set', ref, {
        puntos: Math.max(0, (r.puntos ?? 0) - acc.puntos),
        carreras: Math.max(0, (r.carreras ?? 0) - acc.carreras),
        totalMetros: Math.max(0, (r.totalMetros ?? 0) - acc.metros),
        stravaVerificadas: 0,
        topLogros: (usuario.logros ?? []).filter(l => !logrosStrava.has(l)).slice(0, 3),
      }, { merge: true }]);
      console.log(`  ranking ${ciudadId}: ${r.puntos} -> ${Math.max(0, (r.puntos ?? 0) - acc.puntos)} pts`);
    }

    // 3. Marcas de territorio
    const restasMarca = new Map();
    for (const c of carreras) {
      for (const b of c.territorioCarrera ?? []) {
        if (!b.barrioId || !c.segmentoCompetitivo) continue;
        const docId = `${b.barrioId}_${c.segmentoCompetitivo}`;
        const acc = restasMarca.get(docId) ?? { puntos: 0, carreras: 0, carreraIds: [], coleccion: b.coleccion, barrioId: b.barrioId, seg: c.segmentoCompetitivo };
        acc.puntos += (b.puntos ?? 0) + (b.puntosBonusLogros ?? 0);
        acc.carreras += 1;
        acc.carreraIds.push(c.id);
        restasMarca.set(docId, acc);
      }
    }
    const puntosMarcaFinal = new Map();
    for (const [docId, acc] of restasMarca) {
      const ref = usuarioRef.collection('marcasTerritoriales').doc(docId);
      const m = (await ref.get()).data();
      if (!m) continue;
      const aplicadas = (m.carrerasAplicadas ?? []).filter(id => acc.carreraIds.includes(id));
      if (aplicadas.length === 0) continue;
      const nuevos = Math.max(0, (m.puntos ?? 0) - acc.puntos);
      puntosMarcaFinal.set(`${acc.barrioId}|${acc.seg}`, { ...acc, nuevos });
      ops.push(['set', ref, {
        puntos: nuevos,
        carreras: Math.max(0, (m.carreras ?? 0) - aplicadas.length),
        carrerasAplicadas: FieldValue.arrayRemove(...aplicadas),
      }, { merge: true }]);
    }

    // 4. Barrios: top 10 y propiedad
    const segmentosTop = await db.collectionGroup('segmentos').where('top10Uids', 'array-contains', uid).get();
    for (const s of segmentosTop.docs) {
      const seg = s.id;
      const barrioId = s.ref.parent.parent.id;
      const info = puntosMarcaFinal.get(`${barrioId}|${seg}`);
      if (!info) continue;
      const top10 = (s.data().top10 ?? [])
        .map(e => e.uid === uid ? { ...e, puntos: info.nuevos } : e)
        .filter(e => e.puntos > 0)
        .sort((a, b) => b.puntos - a.puntos);
      ops.push(['set', s.ref, { top10, top10Uids: [...new Set(top10.map(e => e.uid))] }, { merge: true }]);
    }
    const segmentosDueno = await db.collectionGroup('segmentos').where('dueno', '==', uid).get();
    for (const s of segmentosDueno.docs) {
      const info = puntosMarcaFinal.get(`${s.ref.parent.parent.id}|${s.id}`);
      if (!info) continue;
      if (info.nuevos > 0) {
        console.log(`  es dueño de ${s.ref.path}: se queda con ${info.nuevos} pts sin Strava`);
        ops.push(['set', s.ref, { duenoPuntos: info.nuevos }, { merge: true }]);
      } else {
        console.log(`  es dueño de ${s.ref.path} solo por Strava: se libera el barrio`);
        ops.push(['set', s.ref, { dueno: null, duenoNombre: null, duenoPuntos: 0 }, { merge: true }]);
      }
    }

    // 5. Las carreras
    for (const c of carreras) ops.push(['delete', c.ref]);

    console.log(`  operaciones: ${ops.length}`);
    if (APLICAR) {
      for (let i = 0; i < ops.length; i += 400) {
        const batch = db.batch();
        for (const [tipo, ref, data, opts] of ops.slice(i, i + 400)) {
          if (tipo === 'delete') batch.delete(ref);
          else batch.set(ref, data, opts ?? {});
        }
        await batch.commit();
      }
      console.log('  ✓ aplicado');
    }
  }

  // 6. Ningun ranking publico muestra ya el contador de Strava
  const conContador = await db.collection('rankingsCiudad').where('stravaVerificadas', '>', 0).get();
  console.log(`\nRankings con contador de Strava: ${conContador.size}`);
  if (APLICAR && conContador.size > 0) {
    const batch = db.batch();
    conContador.docs.forEach(d => batch.set(d.ref, { stravaVerificadas: 0 }, { merge: true }));
    await batch.commit();
    console.log('  ✓ puestos a 0');
  }

  if (!APLICAR) console.log('\nModo prueba. Ejecuta con --aplicar para hacerlo.');
}

main().catch((e) => { console.error(e); process.exit(1); });

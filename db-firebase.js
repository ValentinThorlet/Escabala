// MODO COMPARTIDO: Firebase (Firestore) con caché offline.
// Las ventas se guardan en el celular al instante y se suben solas
// cuando vuelve internet. El stock se descuenta con "increment",
// así que si dos celulares venden sin señal, al sincronizar se
// restan las dos ventas correctamente (no se pisa una con la otra).

import { initializeApp } from "./vendor/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, writeBatch, updateDoc, setDoc, deleteDoc, increment, getDoc, arrayUnion, deleteField,
} from "./vendor/firebase-firestore.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from "./vendor/firebase-auth.js";
import { STOCK_INICIAL } from "./datos.js";

export function crearDbFirebase(config) {
  const app = initializeApp(config);
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  const auth = getAuth(app);
  const col = {
    productos: collection(db, "productos"),
    ventas: collection(db, "ventas"),
    equipos: collection(db, "equipos"),
    cierres: collection(db, "cierres"),
    pedidos: collection(db, "pedidos"),
    gastos: collection(db, "gastos"),
    config: collection(db, "config"),
    // Los costos van APARTE de los productos: los productos los puede leer la tienda web,
    // los costos solo los 3 dueños (reglas de Firestore).
    costos: collection(db, "costos"),
  };

  // Las escrituras NO se esperan (await): sin internet quedarían
  // "colgadas" hasta que vuelva la señal. Firestore las aplica
  // localmente al instante y las sube después.
  const enviar = (promesa) => promesa.catch((e) => {
    console.error(e);
    alert("No se pudo guardar el cambio: " + (e.code || e.message));
  });

  let desuscribir = [];

  return {
    modo: "firebase",
    auth,
    alCambiarUsuario: (cb) => onAuthStateChanged(auth, cb),
    ingresar: (email, clave) => signInWithEmailAndPassword(auth, email, clave),
    salir: () => { desuscribir.forEach((f) => f()); desuscribir = []; return signOut(auth); },

    async iniciar(cb) {
      const datos = {}, pend = {}, listo = {};
      const nombres = Object.keys(col);
      let migrado = false;
      const emitir = () => {
        if (!nombres.every((n) => listo[n])) return;
        const costos = new Map((datos.costos || []).map((c) => [c.id, c.costo]));
        const productos = (datos.productos || []).map((p) => ({ ...p, costo: costos.has(p.id) ? costos.get(p.id) : (p.costo || 0) }));
        cb({ ...datos, productos, pendientes: nombres.some((n) => pend[n]) });
        // Una sola vez: mueve los costos viejos (guardados en el producto) a la colección privada
        if (!migrado) {
          migrado = true;
          const viejos = (datos.productos || []).filter((p) => p.costo !== undefined);
          if (viejos.length) {
            const b = writeBatch(db);
            for (const p of viejos) {
              if (!costos.has(p.id) && p.costo > 0) b.set(doc(col.costos, p.id), { costo: p.costo });
              b.update(doc(col.productos, p.id), { costo: deleteField() });
            }
            enviar(b.commit());
          }
        }
      };
      for (const n of nombres) {
        desuscribir.push(onSnapshot(col[n], { includeMetadataChanges: true }, (snap) => {
          datos[n] = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
          pend[n] = snap.metadata.hasPendingWrites; listo[n] = true; emitir();
        }, (e) => console.error(n, e)));
      }
    },

    registrarPedido(items, meta = null) {
      const b = writeBatch(db);
      if (meta) { const { id, ...datos } = meta; b.set(doc(col.pedidos, id), datos); }
      for (const v of items) {
        const { id, ...datos } = v;
        b.set(doc(col.ventas, id), datos);
        b.update(doc(col.productos, v.productoId), { [`stock.${v.talle}`]: increment(-v.cantidad) });
      }
      enviar(b.commit());
    },
    anularVentas(items) {
      const b = writeBatch(db);
      for (const v of items) {
        b.delete(doc(col.ventas, v.id));
        b.update(doc(col.productos, v.productoId), { [`stock.${v.talle}`]: increment(v.cantidad) });
      }
      enviar(b.commit());
    },
    ajustarStock(id, cambios) {
      const upd = {};
      for (const [t, n] of Object.entries(cambios)) if (n) upd[`stock.${t}`] = increment(n);
      if (Object.keys(upd).length) enviar(updateDoc(doc(col.productos, id), upd));
    },
    editarProducto(id, datos) {
      const { costo, ...resto } = datos;
      const b = writeBatch(db);
      if (costo !== undefined) b.set(doc(col.costos, id), { costo });
      if (Object.keys(resto).length) b.update(doc(col.productos, id), resto);
      enviar(b.commit());
    },
    agregarProducto(p) {
      const { costo, ...resto } = p;
      const ref = doc(col.productos), b = writeBatch(db);
      b.set(ref, resto);
      if (costo) b.set(doc(col.costos, ref.id), { costo });
      enviar(b.commit());
    },
    eliminarProducto(id) {
      const b = writeBatch(db);
      b.delete(doc(col.productos, id)); b.delete(doc(col.costos, id)); b.delete(doc(db, "galeria", id));
      enviar(b.commit());
    },
    cargarInicial() {
      const b = writeBatch(db);
      for (const p of STOCK_INICIAL) { const { id, ...datos } = p; b.set(doc(col.productos, id), datos); }
      enviar(b.commit());
    },

    guardarEquipo(slug, datos) { enviar(setDoc(doc(col.equipos, slug), datos, { merge: true })); },
    renombrarEquipo(slugViejo, slugNuevo, nombreViejo, nombreNuevo, productosIds, meta) {
      const b = writeBatch(db);
      for (const id of productosIds) b.update(doc(col.productos, id), { equipo: nombreNuevo });
      if (meta && slugViejo !== slugNuevo) {
        const { id, ...datos } = meta;
        b.set(doc(col.equipos, slugNuevo), { ...datos, nombre: nombreNuevo }, { merge: true });
        b.delete(doc(col.equipos, slugViejo));
      } else if (meta) {
        b.set(doc(col.equipos, slugNuevo), { nombre: nombreNuevo }, { merge: true });
      }
      enviar(b.commit());
    },
    guardarOrden(ordenProductos, ordenEquipos) {
      const b = writeBatch(db);
      for (const { id, orden } of ordenProductos) b.update(doc(col.productos, id), { orden });
      for (const { slug, nombre, orden } of ordenEquipos) b.set(doc(col.equipos, slug), { nombre, orden }, { merge: true });
      enviar(b.commit());
    },
    guardarCierre(c) { enviar(setDoc(doc(col.cierres), c)); },

    actualizarPedido(id, datos) { enviar(setDoc(doc(col.pedidos, id), datos, { merge: true })); },
    // arrayUnion: si dos celulares registran pagos sin señal, se suman los dos
    agregarPago(id, pago) { enviar(setDoc(doc(col.pedidos, id), { pagos: arrayUnion(pago) }, { merge: true })); },
    borrarPedido(id) { enviar(deleteDoc(doc(col.pedidos, id))); },
    guardarGasto(g) { enviar(setDoc(doc(col.gastos), g)); },
    borrarGasto(id) { enviar(deleteDoc(doc(col.gastos, id))); },
    guardarConfig(datos) { enviar(setDoc(doc(col.config, "general"), datos, { merge: true })); },

    // Recibo hecho (ventas en efectivo): queda marcado en cada venta del pedido
    marcarRecibo(idsVentas) {
      const b = writeBatch(db);
      for (const id of idsVentas) b.update(doc(col.ventas, id), { recibo: true });
      enviar(b.commit());
    },
    // Galería de fotos para la web: colección aparte (fotos pesadas), se lee solo al abrir el modelo.
    // En el producto queda solo la cantidad (galeriaN), así la web sabe si tiene fotos extra sin descargarlas.
    guardarGaleria(id, fotos) {
      const b = writeBatch(db);
      if (fotos.length) b.set(doc(db, "galeria", id), { fotos, ts: Date.now() });
      else b.delete(doc(db, "galeria", id));
      b.update(doc(col.productos, id), { galeriaN: fotos.length });
      enviar(b.commit());
    },
    async leerGaleria(id) {
      try { const d = await getDoc(doc(db, "galeria", id)); return d.exists() ? (d.data().fotos || []) : []; }
      catch (e) { console.warn(e); return []; }
    },

    // Comprobantes: colección aparte, se descargan solo cuando alguien los abre
    guardarComprobante(compId, imagen, idsVentas, lista) {   // lista: ids de todas las fotos de la venta
      const b = writeBatch(db);
      b.set(doc(db, "comprobantes", compId), { imagen, ts: Date.now() });
      for (const id of idsVentas) b.update(doc(col.ventas, id), { comprobante: true, comprobantes: lista });
      enviar(b.commit());
    },
    async leerComprobante(compId) {
      try { const d = await getDoc(doc(db, "comprobantes", compId)); return d.exists() ? d.data().imagen : null; }
      catch (e) { console.warn(e); return null; }
    },
    borrarComprobante(compId, idsVentas, lista = []) {
      const b = writeBatch(db);
      b.delete(doc(db, "comprobantes", compId));
      for (const id of idsVentas) b.update(doc(col.ventas, id), { comprobante: lista.length > 0, comprobantes: lista });
      enviar(b.commit());
    },
  };
}

// MODO COMPARTIDO: Firebase (Firestore) con caché offline.
// Las ventas se guardan en el celular al instante y se suben solas
// cuando vuelve internet. El stock se descuenta con "increment",
// así que si dos celulares venden sin señal, al sincronizar se
// restan las dos ventas correctamente (no se pisa una con la otra).

import { initializeApp } from "./vendor/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, writeBatch, updateDoc, setDoc, deleteDoc, increment,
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
  const colProd = collection(db, "productos");
  const colVent = collection(db, "ventas");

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
      let productos = [], ventas = [], pendP = false, pendV = false, listoP = false, listoV = false;
      const emitir = () => {
        if (!listoP || !listoV) return;
        cb({ productos, ventas, pendientes: pendP || pendV });
      };
      desuscribir.push(onSnapshot(colProd, { includeMetadataChanges: true }, (snap) => {
        productos = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        pendP = snap.metadata.hasPendingWrites; listoP = true; emitir();
      }, (e) => console.error(e)));
      desuscribir.push(onSnapshot(colVent, { includeMetadataChanges: true }, (snap) => {
        ventas = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        pendV = snap.metadata.hasPendingWrites; listoV = true; emitir();
      }, (e) => console.error(e)));
    },

    registrarVenta(v) {
      const b = writeBatch(db);
      b.set(doc(colVent), v);
      b.update(doc(colProd, v.productoId), { [`stock.${v.talle}`]: increment(-v.cantidad) });
      enviar(b.commit());
    },
    anularVenta(v) {
      const b = writeBatch(db);
      b.delete(doc(colVent, v.id));
      b.update(doc(colProd, v.productoId), { [`stock.${v.talle}`]: increment(v.cantidad) });
      enviar(b.commit());
    },
    ajustarStock(id, cambios) {
      const upd = {};
      for (const [t, n] of Object.entries(cambios)) if (n) upd[`stock.${t}`] = increment(n);
      if (Object.keys(upd).length) enviar(updateDoc(doc(colProd, id), upd));
    },
    editarProducto(id, datos) { enviar(updateDoc(doc(colProd, id), datos)); },
    agregarProducto(p) { enviar(setDoc(doc(colProd), p)); },
    eliminarProducto(id) { enviar(deleteDoc(doc(colProd, id))); },
    cargarInicial() {
      const b = writeBatch(db);
      for (const p of STOCK_INICIAL) {
        const { id, ...datos } = p;
        b.set(doc(colProd, id), datos);
      }
      enviar(b.commit());
    },
  };
}

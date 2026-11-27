// MODO PRUEBA: guarda los datos solo en este dispositivo (localStorage).
import { STOCK_INICIAL } from "./datos.js";

const K_PROD = "escabala_productos";
const K_VENT = "escabala_ventas";

function leer(k, def) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; }
  catch { return def; }
}
function escribir(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function crearDbLocal() {
  let productos = leer(K_PROD, null);
  let ventas = leer(K_VENT, []);
  if (productos === null) {               // primera vez: carga el stock real
    productos = structuredClone(STOCK_INICIAL);
    escribir(K_PROD, productos);
  }
  let avisar = () => {};
  const emitir = () => {
    escribir(K_PROD, productos);
    escribir(K_VENT, ventas);
    avisar({ productos: structuredClone(productos), ventas: structuredClone(ventas), pendientes: false });
  };
  const prod = (id) => productos.find((p) => p.id === id);

  return {
    modo: "local",
    async iniciar(cb) { avisar = cb; emitir(); },
    registrarVenta(v) {
      const p = prod(v.productoId);
      if (p) p.stock[v.talle] = (p.stock[v.talle] || 0) - v.cantidad;
      ventas.push({ ...v, id: uid() });
      emitir();
    },
    anularVenta(v) {
      const p = prod(v.productoId);
      if (p) p.stock[v.talle] = (p.stock[v.talle] || 0) + v.cantidad;
      ventas = ventas.filter((x) => x.id !== v.id);
      emitir();
    },
    ajustarStock(id, cambios) {             // cambios: { M: +2, L: -1 }
      const p = prod(id); if (!p) return;
      for (const [t, n] of Object.entries(cambios)) p.stock[t] = (p.stock[t] || 0) + n;
      emitir();
    },
    editarProducto(id, datos) {
      const p = prod(id); if (!p) return;
      Object.assign(p, datos);
      emitir();
    },
    agregarProducto(p) {
      productos.push({ ...p, id: uid() });
      emitir();
    },
    eliminarProducto(id) {
      productos = productos.filter((p) => p.id !== id);
      emitir();
    },
    cargarInicial() {
      productos = structuredClone(STOCK_INICIAL);
      emitir();
    },
  };
}

// MODO PRUEBA: guarda los datos solo en este dispositivo (localStorage).
import { STOCK_INICIAL } from "./datos.js";

const K = {
  prod: "escabala_productos",
  vent: "escabala_ventas",
  equi: "escabala_equipos",
  cier: "escabala_cierres",
  comp: "escabala_comprobantes",
};

function leer(k, def) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; }
  catch { return def; }
}
function escribir(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); }
  catch (e) {
    console.warn(e);
    alert("No hay más espacio en este celular para guardar (probablemente por las fotos). Probá con fotos más chicas o pasá al modo compartido.");
  }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function crearDbLocal() {
  let productos = leer(K.prod, null);
  let ventas = leer(K.vent, []);
  let equipos = leer(K.equi, {});      // { slug: {nombre, orden, color1, color2, imagen} }
  let cierres = leer(K.cier, []);
  if (productos === null) productos = structuredClone(STOCK_INICIAL);

  let avisar = () => {};
  const emitir = () => {
    escribir(K.prod, productos); escribir(K.vent, ventas);
    escribir(K.equi, equipos); escribir(K.cier, cierres);
    avisar({
      productos: structuredClone(productos),
      ventas: structuredClone(ventas),
      equipos: Object.entries(equipos).map(([id, e]) => ({ ...e, id })),
      cierres: structuredClone(cierres),
      pendientes: false,
    });
  };
  const prod = (id) => productos.find((p) => p.id === id);
  const sumar = (id, talle, n) => { const p = prod(id); if (p) p.stock[talle] = (p.stock[talle] || 0) + n; };

  return {
    modo: "local",
    async iniciar(cb) { avisar = cb; emitir(); },

    registrarPedido(items) {
      for (const v of items) { sumar(v.productoId, v.talle, -v.cantidad); ventas.push(v); }
      emitir();
    },
    anularVentas(items) {
      const ids = new Set(items.map((v) => v.id));
      for (const v of ventas) if (ids.has(v.id)) sumar(v.productoId, v.talle, v.cantidad);
      ventas = ventas.filter((v) => !ids.has(v.id));
      emitir();
    },
    ajustarStock(id, cambios) {
      for (const [t, n] of Object.entries(cambios)) if (n) sumar(id, t, n);
      emitir();
    },
    editarProducto(id, datos) { const p = prod(id); if (p) Object.assign(p, datos); emitir(); },
    agregarProducto(p) { productos.push({ ...p, id: uid() }); emitir(); },
    eliminarProducto(id) { productos = productos.filter((p) => p.id !== id); emitir(); },
    cargarInicial() { productos = structuredClone(STOCK_INICIAL); emitir(); },

    guardarEquipo(slug, datos) { equipos[slug] = { ...(equipos[slug] || {}), ...datos }; emitir(); },
    renombrarEquipo(slugViejo, slugNuevo, nombreViejo, nombreNuevo) {
      for (const p of productos) if (p.equipo === nombreViejo) p.equipo = nombreNuevo;
      const meta = equipos[slugViejo];
      if (meta) { delete equipos[slugViejo]; equipos[slugNuevo] = { ...meta, ...(equipos[slugNuevo] || {}), nombre: nombreNuevo }; }
      emitir();
    },
    guardarOrden(ordenProductos, ordenEquipos) {
      for (const { id, orden } of ordenProductos) { const p = prod(id); if (p) p.orden = orden; }
      for (const { slug, nombre, orden } of ordenEquipos) equipos[slug] = { ...(equipos[slug] || {}), nombre, orden };
      emitir();
    },
    guardarCierre(c) { cierres.push({ ...c, id: uid() }); emitir(); },

    // Comprobantes: se guardan aparte (son fotos pesadas) y se leen solo al abrirlos
    guardarComprobante(pedidoId, imagen, idsVentas) {
      const comp = leer(K.comp, {}); comp[pedidoId] = { imagen, ts: Date.now() }; escribir(K.comp, comp);
      for (const v of ventas) if (idsVentas.includes(v.id)) v.comprobante = true;
      emitir();
    },
    async leerComprobante(pedidoId) { return leer(K.comp, {})[pedidoId]?.imagen || null; },
    borrarComprobante(pedidoId, idsVentas) {
      const comp = leer(K.comp, {}); delete comp[pedidoId]; escribir(K.comp, comp);
      for (const v of ventas) if (idsVentas.includes(v.id)) v.comprobante = false;
      emitir();
    },
  };
}

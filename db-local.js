// MODO PRUEBA: guarda los datos solo en este dispositivo (localStorage).
import { STOCK_INICIAL } from "./datos.js";

const K = {
  prod: "escabala_productos",
  vent: "escabala_ventas",
  equi: "escabala_equipos",
  cier: "escabala_cierres",
  comp: "escabala_comprobantes",
  pedi: "escabala_pedidos",
  gast: "escabala_gastos",
  conf: "escabala_config",
  gale: "escabala_galeria",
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
  let pedidos = leer(K.pedi, {});     // { pedidoId: {tipo, cliente, telefono, envio, pagos[]} }
  let gastos = leer(K.gast, []);
  let config = leer(K.conf, {});
  if (productos === null) productos = structuredClone(STOCK_INICIAL);

  let avisar = () => {};
  const emitir = () => {
    escribir(K.prod, productos); escribir(K.vent, ventas);
    escribir(K.equi, equipos); escribir(K.cier, cierres);
    escribir(K.pedi, pedidos); escribir(K.gast, gastos); escribir(K.conf, config);
    avisar({
      productos: structuredClone(productos),
      ventas: structuredClone(ventas),
      equipos: Object.entries(equipos).map(([id, e]) => ({ ...e, id })),
      cierres: structuredClone(cierres),
      pedidos: Object.entries(pedidos).map(([id, p]) => ({ ...structuredClone(p), id })),
      gastos: structuredClone(gastos),
      config: [{ ...config, id: "general" }],
      pendientes: false,
    });
  };
  const prod = (id) => productos.find((p) => p.id === id);
  const sumar = (id, talle, n) => { const p = prod(id); if (p) p.stock[talle] = (p.stock[talle] || 0) + n; };

  return {
    modo: "local",
    async iniciar(cb) { avisar = cb; emitir(); },

    registrarPedido(items, meta = null) {
      for (const v of items) { sumar(v.productoId, v.talle, -v.cantidad); ventas.push(v); }
      if (meta) { const { id, ...datos } = meta; pedidos[id] = datos; }
      emitir();
    },
    actualizarPedido(id, datos) { pedidos[id] = { ...(pedidos[id] || {}), ...datos }; emitir(); },
    agregarPago(id, pago) { const p = pedidos[id] || (pedidos[id] = {}); p.pagos = [...(p.pagos || []), pago]; emitir(); },
    borrarPedido(id) { delete pedidos[id]; emitir(); },
    guardarGasto(g) { gastos.push({ ...g, id: uid() }); emitir(); },
    borrarGasto(id) { gastos = gastos.filter((g) => g.id !== id); emitir(); },
    guardarConfig(datos) { config = { ...config, ...datos }; emitir(); },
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
    eliminarProducto(id) { productos = productos.filter((p) => p.id !== id); const g = leer(K.gale, {}); delete g[id]; escribir(K.gale, g); emitir(); },
    marcarRecibo(idsVentas) { for (const v of ventas) if (idsVentas.includes(v.id)) v.recibo = true; emitir(); },
    guardarGaleria(id, fotos) {
      const g = leer(K.gale, {}); if (fotos.length) g[id] = fotos; else delete g[id]; escribir(K.gale, g);
      const p = productos.find((x) => x.id === id); if (p) p.galeriaN = fotos.length;
      emitir();
    },
    async leerGaleria(id) { return leer(K.gale, {})[id] || []; },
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
    guardarComprobante(compId, imagen, idsVentas, lista) {
      const comp = leer(K.comp, {}); comp[compId] = { imagen, ts: Date.now() }; escribir(K.comp, comp);
      for (const v of ventas) if (idsVentas.includes(v.id)) { v.comprobante = true; v.comprobantes = lista; }
      emitir();
    },
    async leerComprobante(compId) { return leer(K.comp, {})[compId]?.imagen || null; },
    borrarComprobante(compId, idsVentas, lista = []) {
      const comp = leer(K.comp, {}); delete comp[compId]; escribir(K.comp, comp);
      for (const v of ventas) if (idsVentas.includes(v.id)) { v.comprobante = lista.length > 0; v.comprobantes = lista; }
      emitir();
    },
  };
}

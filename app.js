import { TALLES, MEDIOS_DE_PAGO } from "./datos.js";
import { firebaseConfig } from "./firebase-config.js";
import { crearDbLocal } from "./db-local.js";
import { icono } from "./iconos.js";

// ============================================================
//  ESTADO
// ============================================================
const E = {
  db: null,
  productos: [],
  ventas: [],
  equipos: [],          // datos extra de cada equipo: colores, imagen, orden
  cierres: [],
  pedidosMeta: [],      // datos de cada pedido: entrega, envío, pagos
  gastos: [],
  config: {},
  pendientes: false,
  cargado: false,
  tab: "inicio",
  venta: nuevaVenta(),  // la camiseta que se está eligiendo
  carrito: [],          // [{ key, productoId, talle, cantidad, precio }]
  cobrando: false,
  cobro: nuevoCobro(),
  filtroStock: "Todos",
  periodoVentas: "hoy",
  periodoReportes: "hoy",
  vendedor: leerLocal("escabala_vendedor") || "",
};

function nuevaVenta() { return { equipo: null, productoId: null, talle: null, cantidad: 1, precio: null }; }
function nuevoCobro() {
  return {
    medio: null, cliente: "", telefono: "", tipoDesc: "ninguno", valorDesc: "", descAuto: false, comprobante: null,
    entrega: "mano",                    // "mano" (feria / en persona) o "envio"
    pago: "total",                      // "total" o "sena" (reserva)
    sena: "",
    envio: { nombre: "", ciudad: "", direccion: "", empresa: "", costo: "", pagaCliente: true },
  };
}

// ============================================================
//  AYUDAS
// ============================================================
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plata = (n) => (n < 0 ? "-" : "") + "$" + Math.round(Math.abs(n || 0)).toLocaleString("es-AR");
const totalStock = (p) => TALLES.reduce((a, t) => a + (p.stock?.[t] || 0), 0);
const disponible = (p) => TALLES.reduce((a, t) => a + Math.max(0, p.stock?.[t] || 0), 0);
const tieneNegativo = (p) => TALLES.some((t) => (p.stock?.[t] || 0) < 0);
const prod = (id) => E.productos.find((p) => p.id === id);
const numero = (txt) => parseInt(String(txt).replace(/[^\d]/g, ""), 10);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, s, p = s + "s") => `${n} ${n === 1 ? s : p}`;

// Título automático, con el mismo formato de la lista: "Boca TITULAR G5 IMPORTADA"
const tituloAuto = (eq, mo, ve) => `${eq} ${(mo || "").toUpperCase()} ${(ve || "").toUpperCase()}`.replace(/\s+/g, " ").trim();
// Si le pusieron un título propio se usa ese; si no, el automático
const nombre = (p) => (p.titulo && p.titulo.trim()) || tituloAuto(p.equipo, p.modelo, p.version);

// ---- Costos y ganancia ----
const pctSobreCosto = (precio, costo) => (costo > 0 ? Math.round(((precio - costo) / costo) * 100) : null);
const fmtPct = (n) => `${n >= 0 ? "+" : ""}${n}%`;
const redondearMil = (n) => Math.ceil(n / 1000) * 1000;
// El costo que tenía al venderse. Si todavía no estaba cargado, se usa el que tiene ahora el modelo.
const costoDeVenta = (v) => (v.costoUnitario > 0 ? v.costoUnitario : prod(v.productoId)?.costo || 0);
// Precio ideal: el de lista cuando se vendió. Las ventas viejas no lo guardaban: usan el de lista de hoy.
const idealDeVenta = (v) => (v.precioLista || prod(v.productoId)?.precio || v.precioUnitario) * v.cantidad;
const gananciaVenta = (v) => { const c = costoDeVenta(v); return c > 0 ? v.total - c * v.cantidad : null; };
function textoGanancia(precio, costo) {
  if (!(costo > 0)) return "Sin costo cargado";
  if (!(precio > 0)) return "";
  const g = precio - costo, pct = pctSobreCosto(precio, costo);
  if (g < 0) return `<span style="color:var(--peligro)">Perdés ${plata(-g)} por camiseta (${pct}%)</span>`;
  return `Ganás <b style="color:var(--acento)">${plata(g)}</b> por camiseta · <b>+${pct}%</b> sobre el costo`;
}

function leerLocal(k) { try { return localStorage.getItem(k); } catch { return null; } }
function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch {} }

// ============================================================
//  EQUIPOS: orden, colores, insignias
// ============================================================
const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "equipo";
const metaEquipo = (nombreEq) => E.equipos.find((e) => e.id === slug(nombreEq)) || null;

// Imagen del equipo: Boca, River y Argentina usan las imágenes HD de la carpeta img/ (las mismas de la web);
// los demás equipos usan la que ustedes suban (Stock → tocar el nombre del equipo)
const EQUIPOS_HD = ["boca", "river", "argentina"];
const imagenEquipo = (nombreEq) => EQUIPOS_HD.includes(slug(nombreEq)) ? `img/equipo-${slug(nombreEq)}.jpg` : (metaEquipo(nombreEq)?.imagen || "");
function insignia(nombreEq, tam = 34) {
  const img = imagenEquipo(nombreEq);
  if (!img) return "";
  return `<img class="insignia" style="width:${tam}px;height:${tam}px" src="${img}" alt="">`;
}

function ordenEquipo(nombreEq) {
  const m = metaEquipo(nombreEq);
  if (m && Number.isFinite(m.orden)) return m.orden;
  const primeros = E.productos.filter((p) => p.equipo === nombreEq).map((p) => p.orden ?? 999);
  return 1000 + Math.min(999, ...primeros);
}
function ordenarProductos(lista) {
  return [...lista].sort((a, b) =>
    ordenEquipo(a.equipo) - ordenEquipo(b.equipo) || a.equipo.localeCompare(b.equipo) ||
    (a.orden ?? 999) - (b.orden ?? 999) || nombre(a).localeCompare(nombre(b)));
}
function equipos(lista = E.productos) {
  const r = [];
  for (const p of ordenarProductos(lista)) if (!r.includes(p.equipo)) r.push(p.equipo);
  return r;
}

// ============================================================
//  FECHAS
// ============================================================
function enPeriodo(v, periodo) {
  if (periodo === "todo") return true;
  const d = new Date(v.ts), h = new Date();
  if (periodo === "hoy") return d.toDateString() === h.toDateString();
  if (periodo === "mes") return d.getMonth() === h.getMonth() && d.getFullYear() === h.getFullYear();
  return true;
}
function fechaCorta(ts) {
  const d = new Date(ts);
  const hoy = new Date().toDateString() === d.toDateString();
  const hora = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return hoy ? `Hoy ${hora}` : `${d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })} ${hora}`;
}

// ============================================================
//  AVISOS (toast) Y VENTANAS (modal)
// ============================================================
let toastTimer;
function toast(msg, accion = null, ms = 2600) {
  const t = $("#toast");
  t.innerHTML = `<span>${msg}</span>${accion ? `<button id="toast-acc">${icono("undo-2", 16)} ${esc(accion.texto)}</button>` : ""}`;
  t.classList.remove("oculto");
  clearTimeout(toastTimer);
  if (accion) $("#toast-acc").onclick = () => { t.classList.add("oculto"); accion.fn(); };
  toastTimer = setTimeout(() => t.classList.add("oculto"), accion ? 8000 : ms);
}
const ok = (msg) => `${icono("circle-check", 18)} ${msg}`;

// Ventana que sube desde abajo. Se cierra con la X de arriba, deslizando hacia abajo,
// o con el botón de abajo. Tocar afuera NO la cierra (para no perder lo que se está cargando).
const TIENE_CIERRE = />Cerrar<\/button>|id="[^"]*(cancelar|cerrar)"|data-[a-z]+="(cerrar|cancelar)"|id="c-no"/;
function abrirModal(html, { sinCerrar = false } = {}) {
  const caja = $("#modal-caja");
  caja.onclick = caja.oninput = caja.onchange = caja.onkeydown = null;
  const arriba = sinCerrar ? "" : `<div class="modal-top"><span class="agarre"></span><button class="cerrar-x" aria-label="Cerrar">${icono("x", 20)}</button></div>`;
  const abajo = sinCerrar || TIENE_CIERRE.test(html) ? "" : `<button class="boton sec cerrar-abajo">Cerrar</button>`;
  caja.innerHTML = arriba + html + abajo;
  caja.style.transform = ""; caja.style.transition = "";
  $("#modal").dataset.sinCerrar = sinCerrar ? "1" : "";
  $("#modal").classList.remove("oculto");
  caja.scrollTop = 0;
}
function cerrarModal() {
  const caja = $("#modal-caja");
  $("#modal").classList.add("oculto"); caja.innerHTML = ""; caja.onclick = caja.oninput = caja.onchange = caja.onkeydown = null;
  caja.style.transform = ""; caja.style.transition = "";
}

// Deslizar hacia abajo para cerrar
(function () {
  const modal = document.getElementById("modal"), caja = document.getElementById("modal-caja");
  let y0 = null, dy = 0, tirando = false;
  caja.addEventListener("touchstart", (e) => {
    y0 = null;
    if (modal.dataset.sinCerrar) return;
    const t = e.target;
    if (t.closest(".ordenable, input, textarea, select")) return;
    if (caja.scrollTop > 2 && !t.closest(".modal-top")) return;
    y0 = e.touches[0].clientY; dy = 0; tirando = false;
  }, { passive: true });
  caja.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (!tirando && dy < 0) { y0 = null; return; }
    if (dy > 6) {
      tirando = true;
      e.preventDefault();
      caja.style.transition = "none";
      caja.style.transform = `translateY(${dy}px)`;
    }
  }, { passive: false });
  caja.addEventListener("touchend", () => {
    if (y0 === null) return;
    y0 = null;
    if (!tirando) return;
    caja.style.transition = "transform .2s ease";
    if (dy > 110) { caja.style.transform = "translateY(100%)"; setTimeout(cerrarModal, 180); }
    else caja.style.transform = "";
  });
})();

function confirmar(titulo, texto, textoBoton, peligro = false) {
  return new Promise((res) => {
    abrirModal(`
      <h2>${esc(titulo)}</h2>
      <p class="sub" style="margin:0 0 18px">${texto}</p>
      <button class="boton ${peligro ? "peligro" : ""}" id="c-si">${esc(textoBoton)}</button>
      <button class="boton sec" id="c-no">Cancelar</button>`);
    $("#c-si").onclick = () => { cerrarModal(); res(true); };
    $("#c-no").onclick = () => { cerrarModal(); res(false); };
  });
}

// ------------------------------------------------------------
//  FOTOS: elegir del celular y ACOMODAR (mover + zoom) antes de guardar
// ------------------------------------------------------------
// Abre la galería/cámara. Después muestra el recorte para que lo acomoden.
// El selector queda DENTRO de la página: en iPhone, si está afuera, a veces no avisa qué foto elegiste.
let selectorFotos = null;
function elegirImagen(cb, { salida = 600, redonda = false, soloCrear = false } = {}) {
  if (!selectorFotos) {
    selectorFotos = document.createElement("input");
    selectorFotos.type = "file";
    selectorFotos.accept = "image/*";
    selectorFotos.style.cssText = "position:fixed;left:-1000px;top:0;width:1px;height:1px;opacity:0";
    document.body.appendChild(selectorFotos);
  }
  if (soloCrear) return;
  selectorFotos.value = "";              // permite elegir la misma foto otra vez
  selectorFotos.onchange = async () => {
    const f = selectorFotos.files?.[0]; if (!f) return;
    toast("Abriendo foto…");
    const url = URL.createObjectURL(f);
    const res = await recortarImagen(url, { salida, redonda });
    URL.revokeObjectURL(url);
    if (res) cb(res);
  };
  selectorFotos.click();
}

// Pantalla de recorte. Devuelve la imagen recortada (JPEG chiquito) o null si cancelan.
function recortarImagen(src, { salida = 600, redonda = false } = {}) {
  return new Promise((resolver) => {
    const img = new Image();
    img.onerror = () => { toast("No se pudo abrir esa foto. Probá con otra, o sacale captura de pantalla y subí la captura."); resolver(null); };
    img.onload = () => {
      document.getElementById("toast").classList.add("oculto");
      const capa = document.createElement("div");
      capa.className = "recorte";
      capa.innerHTML = `
        <div class="rc-caja">
          <div class="rc-titulo">${icono("image", 20)} Acomodá la foto</div>
          <p class="meta" style="margin:0 0 12px">Arrastrá con el dedo para moverla. Para acercar, usá dos dedos o la barra.</p>
          <div class="rc-marco ${redonda ? "redondo" : ""}"><img alt="" draggable="false"></div>
          <div class="rc-zoom">${icono("minus", 18)}<input type="range" min="1" max="4" step="0.01" value="1" aria-label="Zoom">${icono("plus", 18)}</div>
          <div class="botones-fila">
            <button class="boton sec" data-r="cancelar">Cancelar</button>
            <button class="boton" data-r="listo">${icono("check", 20)} Listo</button>
          </div>
        </div>`;
      document.body.appendChild(capa);
      const marco = capa.querySelector(".rc-marco"), foto = capa.querySelector(".rc-marco img"), barra = capa.querySelector("input[type=range]");
      foto.src = src;
      const F = marco.clientWidth;                         // lado del marco en pantalla
      const base = Math.max(F / img.naturalWidth, F / img.naturalHeight);  // escala para cubrir el marco
      let zoom = 1, x = 0, y = 0;
      const escala = () => base * zoom;
      const limitar = () => {
        const w = img.naturalWidth * escala(), h = img.naturalHeight * escala();
        x = Math.min(0, Math.max(F - w, x)); y = Math.min(0, Math.max(F - h, y));
      };
      const dibujar = () => {
        limitar();
        foto.style.width = img.naturalWidth * escala() + "px";
        foto.style.height = img.naturalHeight * escala() + "px";
        foto.style.transform = `translate(${x}px, ${y}px)`;
      };
      const cambiarZoom = (nuevo, cx = F / 2, cy = F / 2) => {
        nuevo = Math.min(4, Math.max(1, nuevo));
        const px = (cx - x) / escala(), py = (cy - y) / escala();   // punto de la foto bajo el centro
        zoom = nuevo; x = cx - px * escala(); y = cy - py * escala();
        barra.value = zoom; dibujar();
      };
      // centrada al abrir
      x = (F - img.naturalWidth * escala()) / 2; y = (F - img.naturalHeight * escala()) / 2;
      dibujar();

      // mover con un dedo, zoom con dos
      const punteros = new Map();
      let distInicial = 0, zoomInicial = 1;
      marco.addEventListener("pointerdown", (e) => {
        marco.setPointerCapture(e.pointerId);
        punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (punteros.size === 2) {
          const [a, b] = [...punteros.values()];
          distInicial = Math.hypot(a.x - b.x, a.y - b.y); zoomInicial = zoom;
        }
      });
      marco.addEventListener("pointermove", (e) => {
        if (!punteros.has(e.pointerId)) return;
        const antes = punteros.get(e.pointerId);
        punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (punteros.size === 1) { x += e.clientX - antes.x; y += e.clientY - antes.y; dibujar(); }
        else if (punteros.size === 2 && distInicial) {
          const [a, b] = [...punteros.values()];
          const r = marco.getBoundingClientRect();
          cambiarZoom(zoomInicial * Math.hypot(a.x - b.x, a.y - b.y) / distInicial, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        }
      });
      const soltar = (e) => { punteros.delete(e.pointerId); if (punteros.size < 2) distInicial = 0; };
      marco.addEventListener("pointerup", soltar);
      marco.addEventListener("pointercancel", soltar);
      marco.addEventListener("wheel", (e) => { e.preventDefault(); cambiarZoom(zoom * (e.deltaY < 0 ? 1.08 : 0.92)); }, { passive: false });
      barra.addEventListener("input", () => cambiarZoom(Number(barra.value)));

      const terminar = (resultado) => { capa.remove(); resolver(resultado); };
      capa.querySelector('[data-r="cancelar"]').onclick = () => terminar(null);
      capa.querySelector('[data-r="listo"]').onclick = () => {
        const c = document.createElement("canvas");
        c.width = c.height = salida;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#132231"; ctx.fillRect(0, 0, salida, salida);
        const lado = F / escala();
        ctx.drawImage(img, -x / escala(), -y / escala(), lado, lado, 0, 0, salida, salida);
        terminar(c.toDataURL("image/jpeg", 0.78));
      };
    };
    img.src = src;
  });
}

// ------------------------------------------------------------
//  COMPROBANTES: foto del comprobante de pago (sin recortar)
// ------------------------------------------------------------
function comprimirComprobante(archivo, max = 1400, calidad = 0.72) {
  return new Promise((res) => {
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", calidad));
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast("No se pudo abrir esa imagen. Probá con una captura de pantalla."); res(null); };
    img.src = url;
  });
}
function elegirComprobante(cb) {
  if (!selectorFotos) elegirImagen(null, { soloCrear: true });   // crea el selector si no existe
  selectorFotos.value = "";
  selectorFotos.onchange = async () => {
    const f = selectorFotos.files?.[0]; if (!f) return;
    toast("Cargando comprobante…");
    const img = await comprimirComprobante(f);
    $("#toast").classList.add("oculto");
    if (img) cb(img);
  };
  selectorFotos.click();
}
// ------------------------------------------------------------
//  GALERÍA PARA LA WEB: varias fotos por modelo (se eligen de a muchas)
// ------------------------------------------------------------
const GAL_MAX = 6, GAL_LIMITE = 950000;   // hasta 6 fotos y ~950 KB en total (límite de Firestore: 1 MB por documento)
let selectorGaleria = null;
function elegirFotosGaleria(cb) {
  if (!selectorGaleria) {
    selectorGaleria = document.createElement("input");
    selectorGaleria.type = "file"; selectorGaleria.accept = "image/*"; selectorGaleria.multiple = true;
    selectorGaleria.style.cssText = "position:fixed;left:-1000px;top:0;width:1px;height:1px;opacity:0";
    document.body.appendChild(selectorGaleria);
  }
  selectorGaleria.value = "";
  selectorGaleria.onchange = async () => {
    const archivos = [...(selectorGaleria.files || [])]; if (!archivos.length) return;
    toast(`Preparando ${archivos.length === 1 ? "la foto" : archivos.length + " fotos"}…`);
    const fotos = [];
    for (const f of archivos) { const img = await comprimirComprobante(f, 820, 0.68); if (img) fotos.push(img); }
    $("#toast").classList.add("oculto");
    cb(fotos);
  };
  selectorGaleria.click();
}
const pesoFotos = (arr) => arr.reduce((a, f) => a + f.length, 0);

function verImagenGrande(src, titulo = "Comprobante") {
  const capa = document.createElement("div");
  capa.className = "visor";
  capa.innerHTML = `<div class="visor-top"><b>${esc(titulo)}</b>
      <a class="visor-btn" href="${src}" download="${esc(titulo.toLowerCase().replace(/\s+/g, "-"))}.jpg">${icono("download", 18)}</a>
      <button class="visor-btn" data-cerrar>${icono("x", 20)}</button></div>
    <div class="visor-img"><img src="${src}" alt=""></div>`;
  document.body.appendChild(capa);
  capa.addEventListener("click", (e) => { if (e.target.closest("[data-cerrar]") || e.target.classList.contains("visor-img")) capa.remove(); });
}
const necesitaComprobante = (v) => v.medioPago !== "Pendiente";          // todas las ventas cobradas llevan comprobante
const esEfectivo = (v) => v.medioPago === "Efectivo";
const tieneComprobante = (v) => !!(v.comprobante || (v.recibo && esEfectivo(v)));           // en efectivo cuenta el recibo hecho desde la app
// Una venta puede tener varios comprobantes (seña, resto…). Cada foto va en su documento.
// Las ventas viejas no tienen la lista: su única foto está guardada con el id del pedido.
const listaComprobantes = (v0, pedidoId) => !v0.comprobante ? [] : (v0.comprobantes?.length ? v0.comprobantes : [pedidoId]);
const marcaComprobante = (v0, pagado) => tieneComprobante(v0)
  ? `<span class="marca listo">${icono("file-check", 13)} ${!v0.comprobante ? "Recibo hecho" : v0.comprobantes?.length > 1 ? `${v0.comprobantes.length} comprobantes` : "Comprobante cargado"}</span>`
  : necesitaComprobante(v0) && pagado > 0 ? `<span class="marca falta">${icono("file-x", 13)} Falta comprobante</span>` : "";

// ============================================================
//  ESTADO DE CONEXIÓN
// ============================================================
function pintarEstado() {
  const [clase, html] =
    E.db?.modo === "local" ? ["estado", "Modo prueba"]
    : !navigator.onLine ? ["estado off", `${icono("wifi-off", 14)} ${E.pendientes ? "Sin señal · por subir" : "Sin señal"}`]
    : E.pendientes ? ["estado off", `${icono("refresh-cw", 14)} Subiendo…`]
    : ["estado ok", `${icono("cloud-check", 14)}<span class="est-txt">Sincronizado</span>`];
  document.querySelectorAll("#estado, #estado-lateral").forEach((el) => { el.className = clase; el.innerHTML = html; });
}
window.addEventListener("online", pintarEstado);
window.addEventListener("offline", pintarEstado);

// ============================================================
//  CARRITO
// ============================================================
const enCarrito = (id, talle) => E.carrito.filter((i) => i.productoId === id && i.talle === talle).reduce((a, i) => a + i.cantidad, 0);
const libre = (p, t) => Math.max(0, (p.stock?.[t] || 0) - enCarrito(p.id, t));
const libreTotal = (p) => TALLES.reduce((a, t) => a + libre(p, t), 0);
const subtotalCarrito = () => E.carrito.reduce((a, i) => a + i.precio * i.cantidad, 0);
const unidadesCarrito = () => E.carrito.reduce((a, i) => a + i.cantidad, 0);
function descuentoCarrito() {
  const C = E.cobro, sub = subtotalCarrito(), v = numero(C.valorDesc) || 0;
  if (C.tipoDesc === "monto") return Math.min(sub, v);
  if (C.tipoDesc === "pct") return Math.min(sub, Math.round((sub * Math.min(100, v)) / 100));
  return 0;
}

function pintarBarraCarrito() {
  const b = $("#barra-carrito");
  if (E.tab !== "vender" || E.cobrando || !E.carrito.length || !E.cargado) { b.classList.add("oculto"); document.body.classList.remove("con-carrito"); return; }
  b.classList.remove("oculto"); document.body.classList.add("con-carrito");
  b.innerHTML = `<div class="bc-info">${icono("shopping-cart", 20)} <b>${plural(unidadesCarrito(), "camiseta")}</b> · ${plata(subtotalCarrito())}</div>
    <button class="bc-cobrar" data-acc="ir-cobrar">Cobrar ${icono("chevron-right", 18)}</button>`;
}

// ============================================================
//  VISTA: VENDER
// ============================================================
function vistaVender() {
  if (E.cobrando) return vistaCobrar();
  const V = E.venta;
  if (!E.productos.length) return `<div class="vacio">No hay productos cargados.<br>Andá a Ajustes para cargar el stock inicial.</div>`;

  // Paso 1: equipo
  if (!V.equipo) {
    return `<h2>Nueva venta</h2><p class="sub">${E.carrito.length ? "Agregá otra camiseta o tocá Cobrar" : "¿De qué equipo es la camiseta?"}</p>
      <div class="grilla-equipos">
        ${equipos().map((eq) => {
          const n = E.productos.filter((p) => p.equipo === eq).reduce((a, p) => a + libreTotal(p), 0);
          const img = imagenEquipo(eq);
          return `<div class="tile-equipo ${n ? "" : "apagado"}" data-acc="${n ? "v-equipo" : "nada"}" data-v="${esc(eq)}" role="button">
            ${img ? `<img class="tile-img" src="${img}" alt="">`
              : `<span class="tile-img hueco" data-acc="v-img-equipo" data-v="${esc(eq)}" role="button">${icono("camera", 28)}<small>Agregar imagen</small></span>`}
            <div class="tile-pie"><b>${esc(eq)}</b><span class="meta">${n ? `${n} en stock` : "Sin stock"}</span></div>
          </div>`;
        }).join("")}
      </div>`;
  }

  // Paso 2: modelo
  if (!V.productoId) {
    const lista = ordenarProductos(E.productos.filter((p) => p.equipo === V.equipo));
    return `<button class="volver" data-acc="v-atras">${icono("chevron-left", 18)} Equipos</button>
      <div class="titulo-equipo" style="margin-bottom:16px">${insignia(V.equipo, 56)}<div><h2 style="margin:0">${esc(V.equipo)}</h2><div class="meta" style="margin-top:2px">Elegí el modelo</div></div></div>
      <div class="lista-prod">${lista.map((p) => tarjetaProducto(p, "v-producto", libreTotal(p) === 0, true)).join("")}</div>`;
  }

  // Paso 3: talle, cantidad y precio
  const p = prod(V.productoId);
  if (!p) { E.venta = nuevaVenta(); return vistaVender(); }
  const max = V.talle ? libre(p, V.talle) : 0;
  if (V.cantidad > max && max > 0) V.cantidad = max;
  const precio = V.precio ?? p.precio;
  const listo = V.talle && V.cantidad >= 1 && V.cantidad <= max && precio > 0;

  return `<button class="volver" data-acc="v-atras">${icono("chevron-left", 18)} Modelos de ${esc(p.equipo)}</button>
    <div class="dos-col">
    <div class="cabecera-prod">
      ${p.foto ? `<img class="foto-grande" src="${p.foto}" alt="">` : insignia(p.equipo, 52)}
      <div><h2 style="margin:0">${esc(p.titulo || p.modelo)}</h2>
        <div class="meta">${esc(p.titulo ? `${p.modelo} · ${p.version}` : `${p.equipo} · ${p.version}`)} · ${plata(p.precio)}</div></div>
    </div>
    <div class="col-datos">
    <div class="paso"><div class="paso-t">Talle</div>
      <div class="grilla">
        ${TALLES.map((t) => {
          const n = libre(p, t), c = enCarrito(p.id, t);
          return `<button class="opcion ${V.talle === t ? "activo" : ""}" data-acc="v-talle" data-v="${t}" ${n > 0 ? "" : "disabled"}>${t}<small>${n > 0 ? `quedan ${n}` : c ? "en carrito" : "—"}</small></button>`;
        }).join("")}
      </div></div>

    <div class="paso"><div class="paso-t">Cantidad</div>
      <div class="stepper">
        <button data-acc="v-menos" ${V.cantidad <= 1 ? "disabled" : ""}>${icono("minus", 20)}</button>
        <output>${V.cantidad}</output>
        <button data-acc="v-mas" ${!V.talle || V.cantidad >= max ? "disabled" : ""}>${icono("plus", 20)}</button>
      </div></div>

    <div class="paso"><div class="paso-t">Precio por unidad</div>
      <input class="campo" id="v-precio" inputmode="numeric" value="${precio}" aria-label="Precio por unidad">
    </div>

    <div class="resumen"><div class="meta">Subtotal</div><div class="grande" id="v-total">${plata(precio * V.cantidad)}</div></div>
    <button class="boton" data-acc="v-agregar-cobrar" ${listo ? "" : "disabled"}>${icono("shopping-cart", 20)} Agregar y cobrar</button>
    <button class="boton sec" data-acc="v-agregar-seguir" ${listo ? "" : "disabled"}>${icono("plus", 20)} Agregar y elegir otra</button>
    </div></div>`;
}

function tarjetaProducto(p, accion, apagado = false, usarLibre = false) {
  const tot = totalStock(p);
  return `<button class="tarjeta tarjeta-prod ${apagado ? "agotado" : ""}" data-acc="${accion}" data-v="${p.id}" ${apagado && accion === "v-producto" ? "disabled" : ""}>
    ${p.foto ? `<img class="miniatura" src="${p.foto}" alt="">` : ""}
    <div class="tp-cuerpo">
      <div class="fila"><div><div class="nombre">${esc(p.titulo || p.modelo)}</div><div class="version">${esc(p.titulo ? `${p.modelo} · ${p.version}` : p.version)}</div></div>
        <div class="precio">${plata(p.precio)}${accion === "s-editar" ? (p.costo > 0 ? `<small>Costo ${plata(p.costo)}</small>` : `<small class="falta">Falta costo</small>`) : ""}</div></div>
      <div class="talles">
        ${TALLES.map((t) => {
          const n = usarLibre ? libre(p, t) : p.stock?.[t] || 0;
          const real = p.stock?.[t] || 0;
          return `<span class="t ${n > 0 ? "hay" : ""} ${real < 0 ? "neg" : ""}">${t} <b>${n}</b></span>`;
        }).join("")}
      </div>
      <div class="total-mini">${tot > 0 ? `Stock: ${tot}` : tot < 0 ? `${icono("triangle-alert", 14)} Stock negativo, revisar` : "Sin stock"}</div>
    </div>
  </button>`;
}

function agregarAlCarrito() {
  const V = E.venta, p = prod(V.productoId);
  if (!p || !V.talle) return false;
  const precio = V.precio ?? p.precio;
  if (V.cantidad > libre(p, V.talle)) { toast("No hay tanto stock en ese talle"); return false; }
  const igual = E.carrito.find((i) => i.productoId === p.id && i.talle === V.talle && i.precio === precio);
  if (igual) igual.cantidad += V.cantidad;
  else E.carrito.push({ key: uid(), productoId: p.id, talle: V.talle, cantidad: V.cantidad, precio });
  E.venta = nuevaVenta();
  return true;
}

// ---------- Pantalla de cobro ----------
const ICONO_MEDIO = { "Transferencia": "landmark", "Mercado Pago": "smartphone", "Efectivo": "banknote" };
const EMPRESAS_ENVIO = ["Correo Argentino", "Andreani", "OCA", "Moto / Uber", "Encomienda"];
function pagoAhoraCobro() {
  const total = subtotalCarrito() - descuentoCarrito();
  return E.cobro.pago === "total" ? total : Math.min(total, numero(E.cobro.sena) || 0);
}
function nombresClientes() {
  const m = new Map();
  for (const pe of todosLosPedidos()) if (pe.cliente) { const k = claveCliente(pe.cliente); if (!m.has(k)) m.set(k, pe); }
  return [...m.values()];
}

function vistaCobrar() {
  if (!E.carrito.length) { E.cobrando = false; return vistaVender(); }
  const C = E.cobro, sub = subtotalCarrito(), desc = descuentoCarrito(), total = sub - desc;
  const c = cfg();
  const items = E.carrito.map((i) => {
    const p = prod(i.productoId);
    return `<div class="item-carrito">
      ${p?.foto ? `<img class="miniatura chica" src="${p.foto}" alt="">` : insignia(p?.equipo || "?", 34)}
      <div class="ic-cuerpo"><div class="nombre" style="font-size:15px">${esc(p ? nombre(p) : "Producto borrado")}</div>
        <div class="meta">Talle ${esc(i.talle)} · ${i.cantidad} × ${plata(i.precio)}</div></div>
      <b>${plata(i.precio * i.cantidad)}</b>
      <button class="icono-btn" data-acc="c-quitar" data-v="${i.key}" aria-label="Quitar">${icono("x", 18)}</button>
    </div>`;
  }).join("");
  const descMedio = (m) => (m === "Efectivo" ? c.descEfectivo : m === "Transferencia" ? c.descTransferencia : 0);
  const ahora = pagoAhoraCobro();
  const listo = ahora > 0 ? !!C.medio : true;

  return `<button class="volver" data-acc="c-volver">${icono("chevron-left", 18)} Seguir agregando</button>
    <h2>Cobrar</h2>
    <div class="cobro">
    <div class="caja-items">${items}</div>
    <div class="cobro-pasos">

    <div class="paso"><div class="paso-t">Entrega</div>
      <div class="grilla ancha">
        <button class="opcion ${C.entrega === "mano" ? "activo" : ""}" data-acc="c-entrega" data-v="mano">${icono("user", 18)} En mano</button>
        <button class="opcion ${C.entrega === "envio" ? "activo" : ""}" data-acc="c-entrega" data-v="envio">${icono("package", 18)} Envío</button>
      </div>
      ${C.entrega === "envio" ? `<div class="caja-envio">
        <label class="lbl">¿A nombre de quién?</label><input class="campo" data-cobro="envio.nombre" placeholder="Nombre y apellido" value="${esc(C.envio.nombre)}">
        <label class="lbl">Ciudad / provincia</label><input class="campo" data-cobro="envio.ciudad" placeholder="Ej: Corrientes" value="${esc(C.envio.ciudad)}">
        <label class="lbl">Dirección o sucursal (opcional)</label><input class="campo" data-cobro="envio.direccion" value="${esc(C.envio.direccion)}">
        <label class="lbl">¿Por dónde va? (opcional)</label>
        <input class="campo" data-cobro="envio.empresa" list="lista-empresas" placeholder="Correo, Andreani…" value="${esc(C.envio.empresa)}">
        <datalist id="lista-empresas">${EMPRESAS_ENVIO.map((e) => `<option value="${e}">`).join("")}</datalist>
        <label class="lbl">Costo del envío (opcional)</label><input class="campo" data-cobro="envio.costo" inputmode="numeric" placeholder="Ej: 6000" value="${esc(C.envio.costo)}">
        <div class="chips" style="margin-top:8px">
          <button class="chip ${C.envio.pagaCliente ? "activo" : ""}" data-acc="c-pagaenvio" data-v="1">Lo paga el cliente</button>
          <button class="chip ${!C.envio.pagaCliente ? "activo" : ""}" data-acc="c-pagaenvio" data-v="0">Lo pagamos nosotros</button>
        </div>
      </div>` : ""}
    </div>

    <div class="paso"><div class="paso-t">Descuento</div>
      <div class="chips" style="margin-bottom:8px">
        ${[["ninguno", "Sin descuento"], ["monto", "$ Monto"], ["pct", "% Porcentaje"]].map(([v, l]) =>
          `<button class="chip ${C.tipoDesc === v ? "activo" : ""}" data-acc="c-tipodesc" data-v="${v}">${l}</button>`).join("")}
      </div>
      ${C.tipoDesc !== "ninguno" ? `<input class="campo" id="c-desc" inputmode="numeric" placeholder="${C.tipoDesc === "pct" ? "Ej: 10" : "Ej: 5000"}" value="${esc(C.valorDesc)}">` : ""}
      ${C.descAuto ? `<p class="meta" style="margin:6px 0 0">${icono("info", 14)} Descuento automático por pago en ${esc(C.medio?.toLowerCase())}.</p>` : ""}
    </div>

    <div class="paso"><div class="paso-t">¿Cómo paga?</div>
      <div class="grilla ancha">
        <button class="opcion ${C.pago === "total" ? "activo" : ""}" data-acc="c-pago" data-v="total">${icono("check", 18)} Paga todo ahora</button>
        <button class="opcion ${C.pago === "sena" ? "activo" : ""}" data-acc="c-pago" data-v="sena">${icono("lock", 18)} Seña / reserva</button>
      </div>
      ${C.pago === "sena" ? `<label class="lbl">¿Cuánto deja de seña? (0 si solo la reserva)</label>
        <input class="campo" id="c-sena" inputmode="numeric" placeholder="Ej: 10000" value="${esc(C.sena)}">` : ""}
    </div>

    <div class="paso" id="c-paso-medio" style="${ahora > 0 ? "" : "display:none"}"><div class="paso-t">Medio de pago${C.pago === "sena" ? " de la seña" : ""}</div>
      <div class="grilla ancha">
        ${MEDIOS_DE_PAGO.map((m) => `<button class="opcion ${C.medio === m ? "activo" : ""}" data-acc="c-medio" data-v="${esc(m)}">${icono(ICONO_MEDIO[m] || "wallet", 18)} ${esc(m)}${descMedio(m) ? `<small>-${descMedio(m)}%</small>` : m === "Mercado Pago" && c.comisionMP ? `<small>comisión ${c.comisionMP}%</small>` : ""}</button>`).join("")}
      </div></div>

    <div class="paso"><div class="paso-t">Cliente${C.entrega === "envio" || C.pago === "sena" ? "" : " (opcional)"}</div>
      <input class="campo" id="c-cliente" list="lista-clientes" placeholder="Nombre o @instagram" value="${esc(C.cliente)}">
      <datalist id="lista-clientes">${nombresClientes().map((pe) => `<option value="${esc(pe.cliente)}">`).join("")}</datalist>
      <input class="campo" data-cobro="telefono" inputmode="tel" style="margin-top:8px" placeholder="Teléfono / WhatsApp (opcional)" value="${esc(C.telefono)}">
    </div>

    <div class="paso"><div class="paso-t">Comprobante (opcional)</div>
      ${C.comprobante
        ? `<div class="comp-mini"><img src="${C.comprobante}" alt="" data-acc="c-ver-comp"><span>Comprobante adjunto</span>
            <button class="icono-btn" data-acc="c-quitar-comp" aria-label="Quitar">${icono("x", 18)}</button></div>`
        : `<button class="boton sec" data-acc="c-comp">${icono("paperclip", 18)} Adjuntar comprobante</button>`}
    </div>
    </div>
    <div class="cobro-final">
    <div class="resumen">
      <div class="fila"><span class="meta">Subtotal</span><span id="c-sub">${plata(sub)}</span></div>
      <div class="fila" id="c-fila-desc" style="${desc ? "" : "display:none"}"><span class="meta">Descuento</span><span id="c-desc-monto">-${plata(desc)}</span></div>
      <div class="fila" style="margin-top:6px;align-items:center"><span class="meta">Total</span><span class="grande" id="c-total">${plata(total)}</span></div>
      <div id="c-fila-sena" style="${C.pago === "sena" ? "" : "display:none"}">
        <div class="fila"><span class="meta">Paga ahora</span><b id="c-ahora">${plata(ahora)}</b></div>
        <div class="fila"><span class="meta">Queda debiendo</span><b id="c-debe" style="color:var(--alerta)">${plata(total - ahora)}</b></div>
      </div>
    </div>
    <button class="boton" data-acc="c-confirmar" ${listo ? "" : "disabled"}>${icono("check", 20)} ${C.pago === "sena" ? "Confirmar reserva" : "Confirmar venta"}</button>
    <button class="boton sec" data-acc="c-vaciar">${icono("trash-2", 18)} Vaciar carrito</button>
    </div></div>`;
}

function actualizarTotalesCobro() {
  const sub = subtotalCarrito(), desc = descuentoCarrito(), total = sub - desc, ahora = pagoAhoraCobro();
  const f = $("#c-fila-desc"); if (f) f.style.display = desc ? "" : "none";
  const d = $("#c-desc-monto"); if (d) d.textContent = "-" + plata(desc);
  const t = $("#c-total"); if (t) t.textContent = plata(total);
  const a = $("#c-ahora"); if (a) a.textContent = plata(ahora);
  const db = $("#c-debe"); if (db) db.textContent = plata(total - ahora);
  const pm = $("#c-paso-medio"); if (pm) pm.style.display = ahora > 0 ? "" : "none";
  const btn = document.querySelector('[data-acc="c-confirmar"]'); if (btn) btn.disabled = ahora > 0 && !E.cobro.medio;
}

function confirmarCobro() {
  const C = E.cobro;
  if (!E.carrito.length) return;
  const ahora = pagoAhoraCobro();
  if (ahora > 0 && !C.medio) { toast("Elegí el medio de pago"); return; }
  for (const i of E.carrito) {
    const p = prod(i.productoId);
    if (!p || (p.stock?.[i.talle] || 0) < enCarrito(i.productoId, i.talle)) { toast("Cambió el stock de algo del carrito, revisalo"); render(); return; }
  }
  const sub = subtotalCarrito(), desc = descuentoCarrito(), total = sub - desc;
  const pedidoId = uid(), ts = Date.now(), fecha = new Date().toISOString();
  const quien = E.vendedor || "Sin nombre";
  const cliente = C.cliente.trim() || (C.entrega === "envio" ? C.envio.nombre.trim() : "");
  let repartido = 0;
  const items = E.carrito.map((i, idx) => {
    const p = prod(i.productoId), bruto = i.precio * i.cantidad;
    const d = idx === E.carrito.length - 1 ? desc - repartido : Math.round((desc * bruto) / sub);
    repartido += d;
    return {
      id: uid(), pedidoId, ts, fecha,
      productoId: p.id, producto: nombre(p), equipo: p.equipo, talle: i.talle,
      cantidad: i.cantidad, precioUnitario: i.precio, precioLista: p.precio || i.precio, descuento: d, total: bruto - d,
      costoUnitario: p.costo || 0,
      medioPago: ahora > 0 ? C.medio : "Pendiente", cliente, vendedor: quien,
    };
  });
  const meta = {
    id: pedidoId, ts, tipo: C.entrega, cliente, telefono: C.telefono.trim(),
    envio: C.entrega === "envio" ? {
      nombre: C.envio.nombre.trim() || cliente, ciudad: C.envio.ciudad.trim(), direccion: C.envio.direccion.trim(),
      empresa: C.envio.empresa.trim(), costo: numero(C.envio.costo) || 0, pagaCliente: C.envio.pagaCliente, estado: "por_enviar", seguimiento: "",
    } : null,
    pagos: ahora > 0 ? [{ monto: ahora, medio: C.medio, ts, quien, comision: comisionDe(ahora, C.medio) }] : [],
  };
  const comp = C.comprobante;
  if (comp) items.forEach((it) => (it.comprobante = true));
  E.db.registrarPedido(items, meta);
  if (comp) E.db.guardarComprobante(pedidoId, comp, items.map((i) => i.id), [pedidoId]);
  E.carrito = []; E.cobrando = false; E.cobro = nuevoCobro(); E.venta = nuevaVenta();
  render(); window.scrollTo(0, 0);
  const msg = ahora < total ? `Reserva registrada · debe ${plata(total - ahora)}` : `Venta registrada · ${plata(total)}`;
  // Si cobró en efectivo, se arma el recibo para mandarlo por WhatsApp
  if (ahora > 0 && C.medio === "Efectivo") {
    modalRecibo({ id: pedidoId, items, total, pagos: meta.pagos, pagado: ahora, saldo: Math.max(0, total - ahora), ts, cliente, telefono: meta.telefono });
  }
  toast(ok(msg), { texto: "Deshacer", fn: () => {
    E.db.anularVentas(items); E.db.borrarPedido(pedidoId);
    if (comp) E.db.borrarComprobante(pedidoId, []);
    toast("Venta deshecha, el stock volvió");
  } });
}

// ============================================================
//  RECIBO: imagen lista para mandar por WhatsApp
// ============================================================
let logoRecibo = null;
function cargarLogoRecibo() {
  if (logoRecibo) return Promise.resolve(logoRecibo);
  return new Promise((res) => { const im = new Image(); im.onload = () => res((logoRecibo = im)); im.onerror = () => res(null); im.src = "icons/logo.png"; });
}
async function crearRecibo(pe) {
  try { await Promise.all(['800 40px "Barlow Condensed"', '700 30px "Barlow Condensed"', '400 30px Barlow', '500 30px Barlow', '600 30px Barlow', '700 30px Barlow'].map((f) => document.fonts.load(f))); } catch (e) {}
  const logo = await cargarLogoRecibo();
  const fotosRecibo = {};
  await Promise.all(pe.items.map((it) => new Promise((ok) => {
    const p = prod(it.productoId), src = p?.foto; if (!src) return ok();
    const im = new Image(); im.onload = () => { fotosRecibo[it.productoId] = im; ok(); }; im.onerror = () => ok(); im.src = src;
  })));
  const W = 1080, M = 70, NAVY = "#0d1b2a", CEL = "#8cc4ec", GRIS = "#6b7a8c", LINEA = "#e3e8ef";
  const items = pe.items, filas = items.length;
  const H = 1040 + filas * 130 + (pe.items.some((i) => i.descuento) ? 50 : 0) + (pe.saldo > 0 ? 60 : 0);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const F = (peso, tam, fam = "Barlow") => (x.font = `${peso} ${tam}px "${fam}", Arial, sans-serif`);
  const txt = (t, px, py, col, al = "left") => { x.fillStyle = col; x.textAlign = al; x.fillText(t, px, py); };
  // papel
  x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
  // encabezado
  x.fillStyle = NAVY; x.fillRect(0, 0, W, 300);
  if (logo) { x.save(); x.beginPath(); x.arc(M + 85, 150, 85, 0, Math.PI * 2); x.closePath(); x.fillStyle = "#fff"; x.fill();
    x.beginPath(); x.arc(M + 85, 150, 80, 0, Math.PI * 2); x.clip(); x.drawImage(logo, M + 5, 70, 160, 160); x.restore(); }
  F(800, 74, "Barlow Condensed"); txt("ES CÁBALA", M + 205, 150, "#ffffff");
  F(500, 30); txt("Tienda de camisetas de fútbol · Resistencia, Chaco", M + 207, 198, CEL);
  // título y datos
  let y = 400;
  F(800, 64, "Barlow Condensed"); txt("RECIBO DE PAGO", M, y, NAVY);
  F(600, 30); txt("N° " + String(pe.id).slice(-6).toUpperCase(), W - M, y - 6, GRIS, "right");
  y += 60;
  const d = new Date(pe.ts);
  F(400, 30); txt(d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) + " · " + d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }) + " hs", M, y, GRIS);
  if (pe.cliente) { y += 46; F(400, 30); txt("Cliente:", M, y, GRIS); F(700, 30); txt(pe.cliente, M + 118, y, NAVY); }
  y += 50; x.fillStyle = LINEA; x.fillRect(M, y, W - 2 * M, 3);
  // tabla
  y += 56; F(700, 26); txt("PRODUCTO", M, y, GRIS); txt("CANT.", W - M - 290, y, GRIS, "right"); txt("IMPORTE", W - M, y, GRIS, "right");
  y += 20;
  for (const it of items) {
    // cuadrito con la foto de la camiseta
    const ft = fotosRecibo[it.productoId], T = 96, fy = y + 16;
    x.save(); x.beginPath(); x.roundRect ? x.roundRect(M, fy, T, T, 14) : x.rect(M, fy, T, T); x.clip();
    x.fillStyle = "#eef2f6"; x.fillRect(M, fy, T, T);
    if (ft) { const k = Math.max(T / ft.width, T / ft.height); x.drawImage(ft, M + (T - ft.width * k) / 2, fy + (T - ft.height * k) / 2, ft.width * k, ft.height * k); }
    x.restore();
    x.strokeStyle = LINEA; x.lineWidth = 2; x.beginPath(); x.roundRect ? x.roundRect(M, fy, T, T, 14) : x.rect(M, fy, T, T); x.stroke();
    const tx = M + T + 24;
    y += 62; F(700, 34, "Barlow Condensed");
    let nom = String(it.producto || "").toUpperCase();
    while (x.measureText(nom).width > W - tx - 340 && nom.length > 4) nom = nom.slice(0, -2);
    if (nom !== String(it.producto || "").toUpperCase()) nom = nom.trim() + "…";
    txt(nom, tx, y, NAVY);
    F(600, 32); txt(String(it.cantidad), W - M - 290, y, NAVY, "right"); txt(plata(it.precioUnitario * it.cantidad), W - M, y, NAVY, "right");
    F(400, 26); txt(`Talle ${it.talle} · ${plata(it.precioUnitario)} c/u`, tx, y + 34, GRIS);
    y += 70; x.fillStyle = LINEA; x.fillRect(M, y, W - 2 * M, 2);
  }
  // totales
  const desc = items.reduce((a, i) => a + (i.descuento || 0), 0);
  y += 60;
  if (desc) { F(500, 30); txt("Descuento", W - M - 300, y, GRIS, "right"); txt("-" + plata(desc), W - M, y, GRIS, "right"); y += 50; }
  F(800, 44, "Barlow Condensed"); txt("TOTAL", W - M - 300, y + 6, NAVY, "right"); F(800, 60, "Barlow Condensed"); txt(plata(pe.total), W - M, y + 10, NAVY, "right");
  y += 70;
  const medios = [...new Set(pe.pagos.map((p) => p.medio))].join(" + ") || "—";
  F(500, 30); txt("Forma de pago", W - M - 300, y, GRIS, "right"); F(700, 30); txt(medios, W - M, y, NAVY, "right");
  if (pe.saldo > 0) {
    y += 50; F(500, 30); txt("Pagó", W - M - 300, y, GRIS, "right"); F(700, 30); txt(plata(pe.pagado), W - M, y, NAVY, "right");
    y += 50; F(500, 30); txt("Resta pagar", W - M - 300, y, "#b45309", "right"); F(700, 30); txt(plata(pe.saldo), W - M, y, "#b45309", "right");
  }
  // sello
  const sello = pe.saldo > 0 ? "SEÑA" : "PAGADO", colS = pe.saldo > 0 ? "#b45309" : "#15803d";
  x.save(); x.translate(M + 170, y - 20); x.rotate(-0.16);
  x.strokeStyle = colS; x.lineWidth = 7; x.globalAlpha = 0.85;
  F(800, 70, "Barlow Condensed"); const sw = x.measureText(sello).width + 60;
  x.beginPath(); x.roundRect ? x.roundRect(-sw / 2, -58, sw, 92, 14) : x.rect(-sw / 2, -58, sw, 92); x.stroke();
  txt(sello, 0, 12, colS, "center"); x.restore();
  // pie
  y = H - 210; x.fillStyle = LINEA; x.fillRect(M, y, W - 2 * M, 3);
  F(800, 44, "Barlow Condensed"); txt("¡GRACIAS POR TU COMPRA!", W / 2, y + 70, NAVY, "center");
  F(600, 30); txt("@escabala.tienda  ·  escabala.github.io", W / 2, y + 118, "#2f6ea5", "center");
  F(400, 22); txt("Comprobante de pago interno · No válido como factura" + (pe.items[0]?.vendedor ? ` · Atendió: ${pe.items[0].vendedor}` : ""), W / 2, y + 162, GRIS, "center");
  x.fillStyle = CEL; x.fillRect(0, H - 14, W, 14);
  return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.92));
}
function marcarReciboHecho(pe) {
  const ids = (pe.items || []).map((i) => i.id).filter(Boolean);
  if (ids.length && !(pe.items || []).every((i) => i.recibo)) {
    try { E.db.marcarRecibo(ids); (pe.items || []).forEach((i) => (i.recibo = true)); }
    catch (e) { console.warn("No se pudo marcar el recibo", e); }   // nunca frena el compartir
  }
}
async function compartirRecibo(pe, blob) {
  marcarReciboHecho(pe);
  const nombreArch = `recibo-escabala-${String(pe.id).slice(-6).toLowerCase()}.jpg`;
  const file = new File([blob], nombreArch, { type: "image/jpeg" });
  const texto = `¡Gracias por tu compra${pe.cliente ? ", " + pe.cliente : ""}! Te dejamos el recibo de tu pago en Es Cábala. Total: ${plata(pe.total)}.`;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text: texto }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  // en compu o si el celu no deja compartir archivos: se descarga y se abre WhatsApp con el mensaje
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombreArch; document.body.appendChild(a); a.click(); a.remove();
  const wa = pe.telefono ? linkWhatsApp(pe.telefono) : "https://wa.me/";
  toast("Recibo descargado: adjuntalo en el chat de WhatsApp");
  window.open(`${wa}?text=${encodeURIComponent(texto)}`, "_blank");
}
async function modalRecibo(pe, alVolver = null) {
  abrirModal(`<h2>${icono("receipt", 22)} Recibo</h2><p class="meta">Armando el recibo…</p>`);
  const blob = await crearRecibo(pe);
  const url = URL.createObjectURL(blob);
  abrirModal(`
    ${alVolver ? `<button class="volver" id="r-volver">${icono("chevron-left", 18)} Volver</button>` : ""}
    <h2>${icono("receipt", 22)} Recibo listo</h2>
    <img class="recibo-vista" src="${url}" alt="Recibo">
    <button class="boton" id="r-compartir">${icono("share-2", 20)} Compartir por WhatsApp</button>
    <a class="boton sec" id="r-descargar" href="${url}" download="recibo-escabala-${String(pe.id).slice(-6).toLowerCase()}.jpg">${icono("download", 18)} Descargar</a>
    <button class="boton sec" id="r-cerrar">Cerrar</button>`);
  $("#r-compartir").onclick = () => compartirRecibo(pe, blob);
  $("#r-descargar").addEventListener("click", () => marcarReciboHecho(pe));
  $("#r-cerrar").onclick = () => (alVolver ? alVolver() : cerrarModal());
  if ($("#r-volver")) $("#r-volver").onclick = alVolver;
}

// ============================================================
//  VALOR DEL STOCK (por equipo y total)
// ============================================================
function valorPorEquipo() {
  const filas = equipos().map((eq) => {
    const ps = E.productos.filter((p) => p.equipo === eq);
    return {
      eq,
      unidades: ps.reduce((a, p) => a + disponible(p), 0),
      venta: ps.reduce((a, p) => a + disponible(p) * (p.precio || 0), 0),
      costo: ps.reduce((a, p) => a + disponible(p) * (p.costo || 0), 0),
      sinCosto: ps.some((p) => disponible(p) > 0 && !(p.costo > 0)),
    };
  });
  const total = filas.reduce((t, f) => ({ unidades: t.unidades + f.unidades, venta: t.venta + f.venta, costo: t.costo + f.costo, sinCosto: t.sinCosto || f.sinCosto }),
    { unidades: 0, venta: 0, costo: 0, sinCosto: false });
  return { filas, total };
}
function tablaValorStock() {
  const { filas, total } = valorPorEquipo();
  const hayCostos = total.costo > 0;
  const fila = (nom, f, img = "") => `<div class="vs-fila">
      <div class="vs-eq">${img}<span>${nom}</span></div>
      <div class="vs-num">${f.unidades}</div>
      <div class="vs-num"><b>${plata(f.venta)}</b>${hayCostos ? `<small>${f.costo ? `invertido ${plata(f.costo)}` : "sin costos"}</small>` : ""}</div>
    </div>`;
  return `<div class="valor-stock">
      <div class="vs-fila vs-cab"><div>Equipo</div><div class="vs-num">Camisetas</div><div class="vs-num">Valor de venta</div></div>
      ${filas.map((f) => fila(esc(f.eq), f, insignia(f.eq, 26))).join("")}
      <div class="vs-fila vs-total">${fila("TOTAL", total).replace(/^<div class="vs-fila">|<\/div>$/g, "")}</div>
      ${hayCostos ? `<div class="meta" style="margin-top:8px">Si venden todo, la ganancia sería <b style="color:var(--acento)">${plata(total.venta - total.costo)}</b>${total.sinCosto ? " (sin contar los modelos que no tienen costo cargado)" : ""}.</div>` : `<div class="meta" style="margin-top:8px">Cargá los costos en “Costos y ganancias” para ver también cuánto invirtieron.</div>`}
    </div>`;
}
function modalValorStock() {
  abrirModal(`<h2>${icono("chart-pie", 22)} Valor del stock</h2><p class="sub">Cuánto vale lo que tienen, equipo por equipo.</p>${tablaValorStock()}`);
}

// ============================================================
//  VISTA: STOCK
// ============================================================
function vistaStock() {
  const negativos = E.productos.filter(tieneNegativo);
  const lista = ordenarProductos(E.filtroStock === "Todos" ? E.productos : E.productos.filter((p) => p.equipo === E.filtroStock));
  const totalU = E.productos.reduce((a, p) => a + disponible(p), 0);
  const valor = E.productos.reduce((a, p) => a + disponible(p) * (p.precio || 0), 0);

  let html = `<div class="cab-vista"><div><h2>Stock</h2><p class="sub">${plural(totalU, "camiseta")} · valen ${plata(valor)} a precio de lista</p></div>
    <button class="boton" data-acc="s-ingreso">${icono("package", 20)} Ingresar mercadería</button></div>
    <div class="herramientas">
      <button data-acc="s-ordenar">${icono("arrow-up-down", 20)}<span>Ordenar</span></button>
      <button data-acc="s-costos">${icono("coins", 20)}<span>Costos</span></button>
      <button data-acc="s-nombres">${icono("pencil", 20)}<span>Nombres</span></button>
      <button data-acc="s-copiar">${icono("clipboard-copy", 20)}<span>Copiar lista</span></button>
    </div>`;
  html += `<details class="desplegable" ${E.verValor ? "open" : ""}><summary data-acc="s-valor">${icono("chart-pie", 18)} Valor del stock por equipo <span class="meta">${plata(valor)}</span></summary>${tablaValorStock()}</details>`;
  if (negativos.length) html += `<div class="aviso">${icono("triangle-alert", 18)} Stock negativo (se vendió algo que ya no estaba, seguramente sin señal): <b>${negativos.map((p) => esc(nombre(p))).join(", ")}</b>. Tocá el modelo para corregirlo.</div>`;
  html += `<div class="chips">${["Todos", ...equipos()].map((eq) =>
    `<button class="chip ${E.filtroStock === eq ? "activo" : ""}" data-acc="s-filtro" data-v="${esc(eq)}">${eq === "Todos" ? "" : insignia(eq, 20)}${esc(eq)}</button>`).join("")}</div>`;

  if (!lista.length) html += `<div class="vacio">No hay productos.</div>`;
  let eqActual = null;
  for (const p of lista) {
    if (p.equipo !== eqActual) {
      if (eqActual !== null) html += `</section>`;
      html += `<section class="grupo-equipo">`;
      eqActual = p.equipo;
      const ps = E.productos.filter((x) => x.equipo === eqActual);
      const u = ps.reduce((a, x) => a + disponible(x), 0), val = ps.reduce((a, x) => a + disponible(x) * (x.precio || 0), 0);
      html += `<button class="cabecera-equipo" data-acc="s-equipo" data-v="${esc(eqActual)}">${insignia(eqActual, 30)}<span class="ce-nombre">${esc(eqActual)}<small class="meta">${plural(u, "camiseta")} · ${plata(val)}</small></span>${icono("pencil", 16, "suave")}</button>`;
    }
    html += tarjetaProducto(p, "s-editar", totalStock(p) === 0);
  }
  if (eqActual !== null) html += `</section>`;
  return html;
}

// ---------- Editar un modelo ----------
function modalEditar(id, alVolver = null) {
  const p = prod(id); if (!p) return;
  const salir = () => (alVolver ? alVolver() : cerrarModal());
  const cambios = Object.fromEntries(TALLES.map((t) => [t, 0]));
  let foto = p.foto || "";
  let galeria = null, galCambio = false;            // fotos extra para la web (se cargan aparte)
  E.db.leerGaleria(p.id).then((f) => { if (galeria === null) { galeria = f; if ($("#gal-editor")) pintar(); } });
  const campos = ["e-precio", "e-costo", "e-pct", "e-titulo", "e-equipo", "e-modelo", "e-version"];
  const pintar = () => {
    const guardados = Object.fromEntries(campos.map((c) => [c, $("#" + c)?.value]));
    abrirModal(`
      ${alVolver ? `<button class="volver" id="e-volver">${icono("chevron-left", 18)} Volver a la lista</button>` : ""}
      <div class="titulo-equipo">${insignia(p.equipo, 32)}<h2>${esc(nombre(p))}</h2></div>
      <div class="foto-editor">
        ${foto ? `<img src="${foto}" alt="">` : `<div class="foto-vacia">${icono("image", 28)}<span>Sin foto</span></div>`}
        <div>
          <button class="boton sec chico" id="e-foto">${icono("camera", 18)} ${foto ? "Cambiar foto" : "Agregar foto"}</button>
          ${foto ? `<button class="boton sec chico" id="e-ajustar" style="margin-top:8px">${icono("arrow-up-down", 16)} Acomodar</button>
          <button class="boton peligro chico" id="e-sinfoto">${icono("trash-2", 16)} Quitar</button>` : ""}
        </div>
      </div>
      <div class="gal-editor" id="gal-editor">
        <div class="gal-cab"><b>${icono("image", 18)} Fotos para la web</b><span class="meta">${galeria ? `${galeria.length}/${GAL_MAX}` : ""}</span></div>
        <p class="meta" style="margin:4px 0 10px">La de arriba es la <b>principal</b> (la que se ve en el catálogo). Acá sumá las demás: escudo, logo, espalda, detalles… En la web aparecen en este orden.</p>
        ${galeria === null ? `<p class="meta">Cargando fotos…</p>` : `
        <div class="gal-grid">
          ${galeria.map((g, i) => `<div class="gal-item"><img src="${g}" alt=""><span class="gal-num">${i + 2}</span>
            <div class="gal-acc">
              <button data-gal="izq" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Mover antes">${icono("chevron-left", 18)}</button>
              <button data-gal="principal" data-i="${i}" aria-label="Usar como principal">${icono("check", 16)}</button>
              <button data-gal="der" data-i="${i}" ${i === galeria.length - 1 ? "disabled" : ""} aria-label="Mover después">${icono("chevron-right", 18)}</button>
              <button data-gal="borrar" data-i="${i}" aria-label="Quitar">${icono("trash-2", 16)}</button>
            </div></div>`).join("")}
          ${galeria.length < GAL_MAX ? `<button class="gal-agregar" id="gal-agregar">${icono("plus", 24)}<span>Agregar fotos</span></button>` : ""}
        </div>
        ${galeria.length ? `<p class="meta" style="margin-top:8px">${icono("chevron-left", 13)}${icono("chevron-right", 13)} cambian el orden · ${icono("check", 13)} la pasa a principal · ${icono("trash-2", 13)} la quita</p>` : ""}`}
      </div>
      <p class="sub" style="margin:14px 0 6px">Sumá lo que llegó o corregí el stock con − y +</p>
      ${TALLES.map((t) => {
        const actual = p.stock?.[t] || 0, nuevo = actual + cambios[t];
        return `<div class="ajuste-fila"><div><b>${t}</b> <span class="meta">${cambios[t] ? `${actual} → ` : ""}</span></div>
          <div class="stepper">
            <button data-t="${t}" data-d="-1" ${nuevo <= 0 ? "disabled" : ""}>${icono("minus", 18)}</button>
            <output style="${cambios[t] ? "color:var(--acento)" : ""}">${nuevo}</output>
            <button data-t="${t}" data-d="1">${icono("plus", 18)}</button>
          </div></div>`;
      }).join("")}
      <label class="lbl">Título (como aparece en la app y en la lista)</label><input class="campo" id="e-titulo" value="${esc(nombre(p))}">
      <label class="lbl">Precio de venta</label><input class="campo" id="e-precio" inputmode="numeric" value="${p.precio}">
      <label class="lbl">Costo (lo que pagan ustedes por cada una)</label><input class="campo" id="e-costo" inputmode="numeric" placeholder="Ej: 25000" value="${p.costo || ""}">
      <div class="meta" id="e-gan" style="margin-top:8px">${textoGanancia(p.precio, p.costo)}</div>
      <div class="fila" style="margin-top:10px;gap:8px;align-items:center">
        <span class="meta">¿Querés ganar</span>
        <input class="campo" id="e-pct" inputmode="numeric" style="width:76px;text-align:center;padding:10px" placeholder="50">
        <span class="meta">%?</span>
        <button class="chip" id="e-calc" style="flex:1;justify-content:center">${icono("calculator", 16)} Calcular</button>
      </div>
      <label class="lbl">Equipo</label><input class="campo" id="e-equipo" value="${esc(p.equipo)}">
      <label class="lbl">Modelo</label><input class="campo" id="e-modelo" value="${esc(p.modelo)}">
      <label class="lbl">Versión</label><input class="campo" id="e-version" value="${esc(p.version)}">
      <div style="height:16px"></div>
      <button class="boton" id="e-guardar">${icono("check", 20)} Guardar</button>
      <button class="boton sec" id="e-cancelar">Cancelar</button>
      <button class="boton peligro" id="e-borrar">${icono("trash-2", 18)} Eliminar este modelo</button>`);
    for (const c of campos) if (guardados[c] !== undefined && $("#" + c)) $("#" + c).value = guardados[c];
    actualizarGanEdit();

    document.querySelectorAll("#modal-caja .stepper button").forEach((b) => b.onclick = () => { cambios[b.dataset.t] += Number(b.dataset.d); pintar(); });
    $("#e-foto").onclick = () => elegirImagen((url) => { foto = url; pintar(); }, { salida: 600 });
    if ($("#e-ajustar")) $("#e-ajustar").onclick = async () => { const r = await recortarImagen(foto, { salida: 600 }); if (r) { foto = r; pintar(); } };
    if ($("#e-sinfoto")) $("#e-sinfoto").onclick = () => { foto = ""; pintar(); };
    if ($("#gal-agregar")) $("#gal-agregar").onclick = () => elegirFotosGaleria((nuevas) => {
      let sumadas = 0;
      for (const f of nuevas) {
        if (galeria.length >= GAL_MAX) { toast(`Máximo ${GAL_MAX} fotos por modelo`); break; }
        if (pesoFotos(galeria) + f.length > GAL_LIMITE) { toast("No entran más fotos: quitá alguna o usá fotos más simples"); break; }
        galeria.push(f); sumadas++;
      }
      if (sumadas) { galCambio = true; pintar(); toast(ok(sumadas === 1 ? "Foto agregada" : `${sumadas} fotos agregadas`)); }
    });
    document.querySelectorAll("#gal-editor [data-gal]").forEach((b) => b.onclick = async () => {
      const i = Number(b.dataset.i), acc = b.dataset.gal;
      if (acc === "izq" && i > 0) [galeria[i - 1], galeria[i]] = [galeria[i], galeria[i - 1]];
      else if (acc === "der" && i < galeria.length - 1) [galeria[i + 1], galeria[i]] = [galeria[i], galeria[i + 1]];
      else if (acc === "borrar") galeria.splice(i, 1);
      else if (acc === "principal") {
        const r = await recortarImagen(galeria[i], { salida: 600 }); if (!r) return;
        if (foto) galeria.splice(i, 1, foto); else galeria.splice(i, 1);   // la principal anterior pasa a la galería
        foto = r;
      } else return;
      galCambio = true; pintar();
    });
    $("#e-cancelar").onclick = salir;
    if ($("#e-volver")) $("#e-volver").onclick = salir;
    $("#e-calc").onclick = () => {
      const costo = numero($("#e-costo").value), pct = numero($("#e-pct").value);
      if (!costo) { toast("Primero poné el costo"); return; }
      if (!Number.isFinite(pct)) { toast("Poné el porcentaje que querés ganar"); return; }
      $("#e-precio").value = redondearMil(costo * (1 + pct / 100));
      actualizarGanEdit();
      toast("Precio calculado (redondeado a $1.000)");
    };
    $("#e-guardar").onclick = () => {
      const precio = numero($("#e-precio").value);
      const modelo = $("#e-modelo").value.trim(), version = $("#e-version").value.trim(), equipo = $("#e-equipo").value.trim();
      if (!precio || !modelo || !equipo) { toast("Revisá el precio, el equipo y el modelo"); return; }
      const datos = {};
      if (precio !== p.precio) datos.precio = precio;
      const costo = numero($("#e-costo").value) || 0;
      if (costo !== (p.costo || 0)) datos.costo = costo;
      if (modelo !== p.modelo) datos.modelo = modelo;
      if (version !== p.version) datos.version = version;
      if (equipo !== p.equipo) datos.equipo = equipo;
      const ti = $("#e-titulo").value.trim();
      const nuevoTitulo = ti && ti !== tituloAuto(equipo, modelo, version) && ti !== tituloAuto(p.equipo, p.modelo, p.version) ? ti : "";
      if (nuevoTitulo !== (p.titulo || "")) datos.titulo = nuevoTitulo;
      if (foto !== (p.foto || "")) datos.foto = foto;
      if (Object.keys(datos).length) E.db.editarProducto(p.id, datos);
      if (galCambio && galeria) E.db.guardarGaleria(p.id, galeria);
      if (Object.values(cambios).some(Boolean)) E.db.ajustarStock(p.id, cambios);
      toast(ok("Guardado")); salir();
    };
    $("#e-borrar").onclick = async () => {
      if (await confirmar("¿Eliminar modelo?", `Se borra <b>${esc(nombre(p))}</b> de la lista. Las ventas ya hechas no se borran.`, "Eliminar", true)) {
        E.db.eliminarProducto(p.id); toast("Modelo eliminado"); if (alVolver) setTimeout(alVolver, 60);
      }
    };
  };
  pintar();
}
function actualizarGanEdit() {
  const g = $("#e-gan"); if (g) g.innerHTML = textoGanancia(numero($("#e-precio").value), numero($("#e-costo").value));
}

// ---------- Editar un equipo (nombre e imagen) ----------
function modalEquipo(nombreEq) {
  const m = metaEquipo(nombreEq) || {};
  let imagen = m.imagen || "";
  const cantidad = E.productos.filter((p) => p.equipo === nombreEq).length;
  const pintar = () => {
    const nom = $("#q-nombre")?.value ?? nombreEq;
    abrirModal(`
      <h2>Equipo</h2>
      <div class="vista-insignia">
        ${imagen ? `<img class="insignia" style="width:140px;height:140px" src="${imagen}" alt="">`
          : `<div class="foto-vacia grande">${icono("image", 30)}<span>Sin imagen</span></div>`}
      </div>
      <div class="botones-fila">
        <button class="boton sec chico" id="q-img">${icono("camera", 18)} ${imagen ? "Cambiar imagen" : "Subir imagen"}</button>
        ${imagen ? `<button class="boton peligro chico" id="q-sinimg" style="margin-top:0">${icono("trash-2", 16)} Quitar</button>` : ""}
      </div>
      ${imagen ? `<button class="boton sec chico" id="q-ajustar" style="margin-top:10px">${icono("arrow-up-down", 16)} Acomodar imagen</button>` : ""}
      <p class="meta" style="margin-top:8px">Después de elegirla vas a poder moverla y hacer zoom para que quede bien en el cuadrado.</p>
      <label class="lbl">Nombre</label><input class="campo" id="q-nombre" value="${esc(nom)}">
      <p class="meta" style="margin-top:6px">Se cambia en ${plural(cantidad, "modelo")}.</p>
      <div style="height:18px"></div>
      <button class="boton" id="q-ok">${icono("check", 20)} Guardar</button>
      <button class="boton sec" id="q-cancelar">Cancelar</button>`);
    $("#q-img").onclick = () => elegirImagen((url) => { imagen = url; pintar(); }, { salida: 500 });
    if ($("#q-ajustar")) $("#q-ajustar").onclick = async () => { const r = await recortarImagen(imagen, { salida: 500 }); if (r) { imagen = r; pintar(); } };
    if ($("#q-sinimg")) $("#q-sinimg").onclick = () => { imagen = ""; pintar(); };
    $("#q-cancelar").onclick = cerrarModal;
    $("#q-ok").onclick = () => {
      const nuevo = $("#q-nombre").value.trim().replace(/\s+/g, " ");
      if (!nuevo) { toast("Poné un nombre"); return; }
      if (nuevo !== nombreEq) renombrarEquipo(nombreEq, nuevo);
      E.db.guardarEquipo(slug(nuevo), { nombre: nuevo, imagen });
      if (E.filtroStock === nombreEq) E.filtroStock = nuevo;
      cerrarModal(); toast(ok("Equipo guardado"));
    };
  };
  pintar();
}
function renombrarEquipo(viejo, nuevo) {
  const ids = E.productos.filter((p) => p.equipo === viejo).map((p) => p.id);
  E.db.renombrarEquipo(slug(viejo), slug(nuevo), viejo, nuevo, ids, metaEquipo(viejo));
}

// ---------- Ordenar (arrastrar) ----------
function modalOrdenar() {
  let eqs = equipos();
  const modelos = Object.fromEntries(eqs.map((eq) => [eq, ordenarProductos(E.productos.filter((p) => p.equipo === eq)).map((p) => p.id)]));
  const fila = (id, contenido) => `<li class="ord-item" data-id="${esc(id)}">${contenido}<span class="ord-mango" aria-label="Arrastrar">${icono("grip-vertical", 22)}</span></li>`;
  abrirModal(`
    <h2>${icono("arrow-up-down", 22)} Ordenar</h2>
    <p class="sub">Mantené apretada la manijita ⋮⋮ de la derecha y arrastrá.</p>
    <h3>Equipos</h3>
    <ul class="ordenable" id="ord-equipos">${eqs.map((eq) => fila(eq, `${insignia(eq, 28)}<span class="ord-texto">${esc(eq)}</span>`)).join("")}</ul>
    ${eqs.map((eq, i) => `<h3>${esc(eq)}</h3><ul class="ordenable" data-eq="${i}">
      ${modelos[eq].map((id) => { const p = prod(id); return fila(id, `${p.foto ? `<img class="miniatura chica" src="${p.foto}" alt="">` : ""}<span class="ord-texto">${esc(nombre(p))}</span>`); }).join("")}
    </ul>`).join("")}
    <div style="height:16px"></div>
    <button class="boton" id="o-ok">${icono("check", 20)} Guardar orden</button>
    <button class="boton sec" id="o-cancelar">Cancelar</button>`);
  hacerOrdenable($("#ord-equipos"), (ids) => { eqs = ids; });
  document.querySelectorAll("#modal-caja ul[data-eq]").forEach((ul) => {
    const eq = equipos()[Number(ul.dataset.eq)];
    hacerOrdenable(ul, (ids) => { modelos[eq] = ids; });
  });
  $("#o-cancelar").onclick = cerrarModal;
  $("#o-ok").onclick = () => {
    const ordenEquipos = eqs.map((eq, i) => ({ slug: slug(eq), nombre: eq, orden: i }));
    const ordenProductos = [];
    eqs.forEach((eq, i) => modelos[eq].forEach((id, j) => ordenProductos.push({ id, orden: i * 1000 + j })));
    E.db.guardarOrden(ordenProductos, ordenEquipos);
    cerrarModal(); toast(ok("Orden guardado"));
  };
}

// Lista que se reordena arrastrando la manijita (funciona con dedo y mouse)
function hacerOrdenable(ul, alCambiar) {
  ul.addEventListener("pointerdown", (ev) => {
    const mango = ev.target.closest(".ord-mango"); if (!mango) return;
    ev.preventDefault();
    const item = mango.closest(".ord-item");
    let inicioY = ev.clientY;
    item.classList.add("arrastrando");
    mango.setPointerCapture(ev.pointerId);
    if (navigator.vibrate) navigator.vibrate(15);
    const mover = (e) => {
      let dy = e.clientY - inicioY;
      const prev = item.previousElementSibling, next = item.nextElementSibling;
      if (next && dy > next.offsetHeight / 2) { ul.insertBefore(next, item); inicioY += next.offsetHeight; dy = e.clientY - inicioY; }
      else if (prev && dy < -prev.offsetHeight / 2) { ul.insertBefore(item, prev); inicioY -= prev.offsetHeight; dy = e.clientY - inicioY; }
      item.style.transform = `translateY(${dy}px)`;
      // si se arrastra cerca del borde, hace scroll solo
      const caja = $("#modal-caja"), r = caja.getBoundingClientRect();
      if (e.clientY < r.top + 60) caja.scrollTop -= 8; else if (e.clientY > r.bottom - 60) caja.scrollTop += 8;
    };
    const soltar = () => {
      item.classList.remove("arrastrando"); item.style.transform = "";
      mango.removeEventListener("pointermove", mover);
      mango.removeEventListener("pointerup", soltar);
      mango.removeEventListener("pointercancel", soltar);
      alCambiar([...ul.querySelectorAll(":scope > .ord-item")].map((li) => li.dataset.id));
    };
    mango.addEventListener("pointermove", mover);
    mango.addEventListener("pointerup", soltar);
    mango.addEventListener("pointercancel", soltar);
  });
}

// ------------------------------------------------------------
//  INGRESO DE MERCADERÍA (guiado, paso a paso)
// ------------------------------------------------------------
function modalIngreso() {
  const I = {
    paso: "tipo",          // tipo → equipo → modelo | datos → total → talles → confirmar
    nuevo: false,
    equipo: "", productoId: null,
    modelo: "", version: "", precio: "", titulo: "", costo: "",
    total: 0,
    talles: Object.fromEntries(TALLES.map((t) => [t, 0])),
  };
  const asignadas = () => TALLES.reduce((a, t) => a + I.talles[t], 0);
  const titulo = () => {
    if (I.productoId) { const p = prod(I.productoId); return p ? nombre(p) : ""; }
    return I.titulo.trim() || tituloAuto(I.equipo, I.modelo, I.version);
  };
  const cap = (s) => s.trim().replace(/\s+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  const atras = (destino) => `<button class="volver" data-i="atras" data-v="${destino}">${icono("chevron-left", 18)} Atrás</button>`;
  const pasos = { tipo: 1, equipo: 2, modelo: 3, datos: 3, total: 4, talles: 5, confirmar: 6 };
  const encabezado = (txt) => `<div class="meta" style="margin-bottom:6px">Paso ${pasos[I.paso]} de 6</div><h2>${txt}</h2>`;

  function pintar() {
    let h = "";
    if (I.paso === "tipo") {
      h = encabezado(`${icono("package", 22)} Ingresar mercadería`) + `<p class="sub">¿Qué llegó?</p>
        <button class="tarjeta" data-i="tipo" data-v="existente"><div class="nombre">Más unidades de un modelo que ya tengo</div><div class="version">Ej: llegaron más River Tricolor</div></button>
        <button class="tarjeta" data-i="tipo" data-v="nuevo"><div class="nombre">Un modelo nuevo</div><div class="version">Ej: Racing Titular, Argentina Retro…</div></button>
        <button class="boton sec" data-i="cerrar" style="margin-top:8px">Cancelar</button>`;
    }
    else if (I.paso === "equipo") {
      h = atras("tipo") + encabezado("¿De qué equipo?") + `
        <div class="lista-equipos">${equipos().map((e) => `<button class="fila-equipo" data-i="equipo" data-v="${esc(e)}">${insignia(e, 36)}<span class="fe-nombre">${esc(e)}</span>${icono("chevron-right", 18, "suave")}</button>`).join("")}</div>
        ${I.nuevo ? `<label class="lbl">¿Otro equipo?</label>
          <input class="campo" id="i-otro" placeholder="Ej: Racing, Independiente, Real Madrid…">
          <div style="height:10px"></div><button class="boton sec" data-i="otro">Seguir con este equipo</button>` : ""}`;
    }
    else if (I.paso === "modelo") {
      const lista = ordenarProductos(E.productos.filter((p) => p.equipo === I.equipo));
      h = atras("equipo") + encabezado(`¿Qué modelo de ${esc(I.equipo)}?`) +
        lista.map((p) => `<button class="tarjeta tarjeta-prod" data-i="modelo" data-v="${p.id}">
          ${p.foto ? `<img class="miniatura" src="${p.foto}" alt="">` : ""}
          <div class="tp-cuerpo"><div class="fila"><div><div class="nombre">${esc(p.titulo || p.modelo)}</div><div class="version">${esc(p.titulo ? `${p.modelo} · ${p.version}` : p.version)}</div></div><div class="precio">${plata(p.precio)}</div></div>
          <div class="total-mini">Hoy hay ${disponible(p)}</div></div></button>`).join("");
    }
    else if (I.paso === "datos") {
      const versiones = [...new Set(["G5 Importada", "C. Nacional", ...E.productos.map((p) => p.version).filter(Boolean)])].slice(0, 6);
      h = atras("equipo") + encabezado(`Modelo nuevo de ${esc(I.equipo)}`) + `
        <label class="lbl">Modelo</label><input class="campo" id="i-modelo" placeholder="Titular, Suplente, Retro…" value="${esc(I.modelo)}">
        <label class="lbl">Versión</label><input class="campo" id="i-version" placeholder="G5 Importada / C. Nacional" value="${esc(I.version)}">
        <div class="grilla ancha" style="margin-top:8px">
          ${versiones.map((v) => `<button class="opcion" data-i="version" data-v="${esc(v)}">${esc(v)}</button>`).join("")}
        </div>
        <label class="lbl">Precio de venta</label><input class="campo" id="i-precio" inputmode="numeric" placeholder="45000" value="${esc(I.precio)}">
        <label class="lbl">Costo (opcional: lo que pagaron por cada una)</label>
        <input class="campo" id="i-costo" inputmode="numeric" placeholder="Ej: 25000" value="${esc(I.costo)}">
        <div class="meta" id="i-gan" style="margin-top:8px">${textoGanancia(numero(I.precio), numero(I.costo))}</div>
        <label class="lbl">Título (opcional: como querés que aparezca)</label>
        <input class="campo" id="i-titulo" placeholder="${esc(tituloAuto(I.equipo, I.modelo || "Modelo", I.version || "Versión"))}" value="${esc(I.titulo)}">
        <div class="meta" style="margin-top:6px">Si lo dejás vacío, se arma solo con equipo, modelo y versión. La foto la podés agregar después tocando el modelo en Stock.</div>
        <div class="error" id="i-error"></div>
        <button class="boton" data-i="datos-ok">Siguiente</button>`;
    }
    else if (I.paso === "total") {
      h = atras(I.nuevo ? "datos" : "modelo") + encabezado("¿Cuántas llegaron en total?") + `
        <p class="sub">${esc(titulo())}</p>
        <div class="stepper" style="justify-content:center;margin:20px 0">
          <button data-i="tot" data-v="-1" ${I.total <= 1 ? "disabled" : ""}>${icono("minus", 20)}</button>
          <input class="campo" id="i-total" inputmode="numeric" style="width:100px;text-align:center;font-size:28px;font-weight:800" value="${I.total || ""}" placeholder="0">
          <button data-i="tot" data-v="1">${icono("plus", 20)}</button>
        </div>
        <div class="error" id="i-error"></div>
        <button class="boton" data-i="total-ok">Siguiente</button>`;
    }
    else if (I.paso === "talles") {
      const asig = asignadas(), falta = I.total - asig;
      const p = I.productoId ? prod(I.productoId) : null;
      h = atras("total") + encabezado("¿Cuántas de cada talle?") + `
        <p class="sub">${esc(titulo())}</p>
        <div class="resumen" style="margin:0 0 10px;text-align:center">
          <div class="grande" style="font-size:24px;${falta === 0 ? "" : "color:var(--alerta)"}">${asig} de ${I.total}</div>
          <div class="meta">${falta > 0 ? `Faltan repartir ${falta}` : falta < 0 ? `Te pasaste por ${-falta}` : "Están todas repartidas"}</div>
        </div>
        ${TALLES.map((t) => `<div class="ajuste-fila">
          <div><b>${t}</b>${p ? ` <span class="meta">(hay ${p.stock?.[t] || 0})</span>` : ""}</div>
          <div class="stepper">
            <button data-i="talle" data-t="${t}" data-v="-1" ${I.talles[t] <= 0 ? "disabled" : ""}>${icono("minus", 18)}</button>
            <output>${I.talles[t]}</output>
            <button data-i="talle" data-t="${t}" data-v="1" ${falta <= 0 ? "disabled" : ""}>${icono("plus", 18)}</button>
          </div></div>`).join("")}
        <div style="height:16px"></div>
        <button class="boton" data-i="talles-ok" ${falta === 0 ? "" : "disabled"}>Siguiente</button>`;
    }
    else if (I.paso === "hecho") {
      h = `<div class="hecho">${icono("circle-check", 56)}<h2>¡Cargado!</h2><p class="sub" style="margin:0">${esc(I.hecho)}</p></div>
        <button class="boton" data-i="otro-ingreso">${icono("package", 20)} Ingresar otro</button>
        <button class="boton sec" data-i="cerrar">Terminar</button>`;
    }
    else if (I.paso === "confirmar") {
      const p = I.productoId ? prod(I.productoId) : null;
      const filas = TALLES.filter((t) => I.talles[t] > 0).map((t) => {
        const antes = p ? (p.stock?.[t] || 0) : 0;
        return `<div class="fila"><span>Talle <b>${t}</b></span><span>+${I.talles[t]} ${p ? `<span class="meta">(${antes} → ${antes + I.talles[t]})</span>` : ""}</span></div>`;
      }).join("");
      h = atras("talles") + encabezado("Confirmá el ingreso") + `
        <div class="resumen">
          <div class="nombre" style="margin-bottom:4px">${esc(titulo())}</div>
          <div class="meta" style="margin-bottom:10px">${I.nuevo ? `Modelo nuevo · ${plata(numero(I.precio))}` : "Se suma al stock actual"}</div>
          ${filas}
          <div class="fila" style="margin-top:10px;border-top:1px solid var(--borde);padding-top:10px"><span>Total</span><b>${plural(I.total, "camiseta")}</b></div>
        </div>
        <button class="boton" data-i="guardar">${icono("check", 20)} Cargar al stock</button>`;
    }
    if (!/data-i="cerrar"/.test(h)) h += `<button class="boton sec" data-i="cerrar" style="margin-top:10px">Cancelar</button>`;
    abrirModal(h);
    $("#modal-caja").onclick = clic;
    const foco = $("#i-otro") || $("#i-modelo") || $("#i-total");
    if (foco && I.paso !== "equipo") foco.focus();
  }

  function clic(ev) {
    const b = ev.target.closest("[data-i]");
    if (!b || b.disabled) return;
    const v = b.dataset.v;
    const leerDatos = () => {
      if ($("#i-modelo")) I.modelo = $("#i-modelo").value;
      if ($("#i-version")) I.version = $("#i-version").value;
      if ($("#i-precio")) I.precio = $("#i-precio").value;
      if ($("#i-titulo")) I.titulo = $("#i-titulo").value;
      if ($("#i-costo")) I.costo = $("#i-costo").value;
    };
    const error = (m) => { const e = $("#i-error"); if (e) e.textContent = m; };
    switch (b.dataset.i) {
      case "cerrar": cerrarModal(); return;
      case "otro-ingreso": modalIngreso(); return;
      case "atras": leerDatos(); I.paso = v; break;
      case "tipo": I.nuevo = v === "nuevo"; I.productoId = null; I.paso = "equipo"; break;
      case "equipo": I.equipo = v; I.paso = I.nuevo ? "datos" : "modelo"; break;
      case "otro": {
        const eq = cap($("#i-otro").value);
        if (!eq) return;
        I.equipo = equipos().find((e) => slug(e) === slug(eq)) || eq; I.paso = "datos"; break;
      }
      case "modelo": I.productoId = v; I.paso = "total"; break;
      case "version": leerDatos(); I.version = v; break;
      case "datos-ok": {
        leerDatos();
        I.modelo = cap(I.modelo); I.version = I.version.trim();
        if (!I.modelo) return error("Escribí el modelo.");
        if (!numero(I.precio)) return error("Escribí el precio.");
        const repetido = E.productos.find((p) => p.equipo.toLowerCase() === I.equipo.toLowerCase() &&
          p.modelo.toLowerCase() === I.modelo.toLowerCase() && p.version.toLowerCase() === I.version.toLowerCase());
        if (repetido) return error("Ese modelo ya existe. Volvé atrás y elegí \"Más unidades de un modelo que ya tengo\".");
        I.paso = "total"; break;
      }
      case "tot": I.total = Math.max(1, (numero($("#i-total").value) || 0) + Number(v)); break;
      case "total-ok": {
        const n = numero($("#i-total").value);
        if (!n || n < 1) return error("Poné cuántas camisetas llegaron.");
        if (n !== I.total) TALLES.forEach((t) => (I.talles[t] = 0));
        I.total = n; I.paso = "talles"; break;
      }
      case "talle": I.talles[b.dataset.t] = Math.max(0, I.talles[b.dataset.t] + Number(v)); break;
      case "talles-ok": I.paso = "confirmar"; break;
      case "guardar": {
        const cambios = Object.fromEntries(TALLES.map((t) => [t, I.talles[t]]));
        if (I.nuevo) {
          const delEquipo = E.productos.filter((p) => p.equipo === I.equipo).map((p) => p.orden || 0);
          const orden = delEquipo.length ? Math.max(...delEquipo) + 1 : Math.max(0, ...E.productos.map((p) => p.orden || 0)) + 1000;
          E.db.agregarProducto({ equipo: I.equipo, modelo: I.modelo, version: I.version, titulo: I.titulo.trim(), precio: numero(I.precio), costo: numero(I.costo) || 0, stock: cambios, orden, creado: Date.now() });
        } else {
          E.db.ajustarStock(I.productoId, cambios);
        }
        I.hecho = `${plural(I.total, "camiseta")} de ${titulo()}`;
        I.paso = "hecho";
        break;
      }
      default: return;
    }
    pintar();
  }
  pintar();
}

// ------------------------------------------------------------
//  EDITAR NOMBRES (equipos, modelos, versiones y títulos)
// ------------------------------------------------------------
const CAMPOS = { equipo: "Equipos", modelo: "Modelos", version: "Versiones" };

function modalNombres() {
  let h = `<h2>${icono("pencil", 22)} Editar nombres</h2>
    <p class="sub">Tocá un nombre para cambiarlo en <b>todos</b> los modelos que lo usan.</p>`;
  for (const [campo, etiqueta] of Object.entries(CAMPOS)) {
    const cuenta = {};
    for (const p of ordenarProductos(E.productos)) { const v = p[campo] || ""; if (v) cuenta[v] = (cuenta[v] || 0) + 1; }
    h += `<h3>${etiqueta}</h3><div class="chips" style="flex-wrap:wrap">
      ${Object.entries(cuenta).map(([v, n]) =>
        `<button class="chip" data-n="renombrar" data-campo="${campo}" data-v="${esc(v)}">${campo === "equipo" ? insignia(v, 20) : ""}${esc(v)} <span class="meta">· ${n}</span></button>`).join("")}
    </div>`;
  }
  h += `<h3>Títulos, uno por uno</h3>
    <p class="meta" style="margin-top:-4px">Tocá un modelo para cambiarle el título, el equipo, el modelo, la versión, el precio o la foto.</p>
    ${ordenarProductos(E.productos).map((p) => `<button class="tarjeta" style="padding:11px 14px" data-n="uno" data-v="${p.id}">
        <div class="fila" style="align-items:center"><div class="nombre" style="font-size:15px">${esc(nombre(p))}</div>${icono("pencil", 16, "suave")}</div></button>`).join("")}
    <button class="boton sec" data-n="cerrar" style="margin-top:12px">Cerrar</button>`;
  abrirModal(h);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-n]"); if (!b) return;
    if (b.dataset.n === "cerrar") cerrarModal();
    else if (b.dataset.n === "uno") modalEditar(b.dataset.v, modalNombres);
    else if (b.dataset.n === "renombrar") modalRenombrar(b.dataset.campo, b.dataset.v);
  };
}

function modalRenombrar(campo, viejo) {
  const afectados = E.productos.filter((p) => p[campo] === viejo);
  const singular = { equipo: "equipo", modelo: "modelo", version: "versión" }[campo];
  const conTitulo = afectados.filter((p) => p.titulo).length;
  abrirModal(`
    <button class="volver" id="r-atras">${icono("chevron-left", 18)} Atrás</button>
    <h2>Cambiar ${singular}</h2>
    <p class="sub">"${esc(viejo)}" se usa en ${plural(afectados.length, "modelo")}.</p>
    <label class="lbl">Nuevo nombre</label>
    <input class="campo" id="r-nuevo" value="${esc(viejo)}">
    ${conTitulo ? `<p class="meta" style="margin-top:8px">${icono("info", 14)} ${conTitulo} de esos modelos tiene${conTitulo === 1 ? "" : "n"} un título escrito a mano. Ese título no cambia; si querés, lo editás después uno por uno.</p>` : ""}
    <div class="error" id="r-error"></div>
    <button class="boton" id="r-ok">Cambiar en todos</button>`);
  $("#r-atras").onclick = modalNombres;
  $("#r-ok").onclick = () => {
    const nuevo = $("#r-nuevo").value.trim().replace(/\s+/g, " ");
    if (!nuevo) { $("#r-error").textContent = "Escribí el nuevo nombre."; return; }
    if (nuevo !== viejo) {
      if (campo === "equipo") renombrarEquipo(viejo, nuevo);
      else for (const p of afectados) E.db.editarProducto(p.id, { [campo]: nuevo });
    }
    if (campo === "equipo" && E.filtroStock === viejo) E.filtroStock = nuevo;
    toast(ok(`Cambiado en ${plural(afectados.length, "modelo")}`));
    setTimeout(modalNombres, 50);
  };
  const inp = $("#r-nuevo"); inp.focus(); inp.select();
}

// ------------------------------------------------------------
//  COSTOS Y GANANCIA
// ------------------------------------------------------------
function modalCostos() {
  const caja = $("#modal-caja");
  const lista = ordenarProductos(E.productos);
  const resumen = () => {
    const ps = ordenarProductos(E.productos);
    const conCosto = ps.filter((p) => p.costo > 0);
    const inversion = ps.reduce((a, p) => a + disponible(p) * (p.costo || 0), 0);
    const ganPot = conCosto.reduce((a, p) => a + disponible(p) * (p.precio - p.costo), 0);
    const faltan = ps.length - conCosto.length;
    return `<div class="kpis" style="margin-bottom:6px">
        <div class="kpi"><div class="v" style="font-size:20px">${plata(inversion)}</div><div class="l">Invertido en el stock</div></div>
        <div class="kpi destacado"><div class="v" style="font-size:20px">${conCosto.length ? plata(ganPot) : "—"}</div><div class="l">Ganancia si venden todo</div></div>
      </div>
      <p class="meta">${faltan ? `Faltan cargar ${faltan} de ${ps.length} costos.` : "Todos los costos cargados."}</p>`;
  };
  let h = `<h2>${icono("coins", 22)} Cargar costos y precios</h2>
    <p class="sub">Escribí lo que pagaron por cada modelo y pasá al siguiente: se guarda solo. Podés cargar todos sin salir.</p>
    <div id="co-resumen">${resumen()}</div>`;
  let eq = null;
  for (const p of lista) {
    if (p.equipo !== eq) { eq = p.equipo; h += `<div class="titulo-equipo" style="margin:18px 0 8px">${insignia(eq, 26)}<b>${esc(eq)}</b></div>`; }
    h += `<div class="tarjeta costo-fila" data-id="${p.id}">
      <div class="fila" style="align-items:center"><div class="nombre" style="font-size:15px">${esc(nombre(p))}</div>
        <button class="icono-btn" data-c="editar" data-v="${p.id}" aria-label="Editar todo">${icono("pencil", 16)}</button></div>
      <div class="costo-campos">
        <label><span>Costo</span><input class="campo" inputmode="numeric" data-campo="costo" value="${p.costo || ""}" placeholder="—"></label>
        <label><span>Precio venta</span><input class="campo" inputmode="numeric" data-campo="precio" value="${p.precio || ""}"></label>
      </div>
      <div class="meta costo-gan">${textoGanancia(p.precio, p.costo)}</div>
    </div>`;
  }
  h += `<button class="boton" data-c="cerrar" style="margin-top:12px">${icono("check", 20)} Listo</button>`;
  const scroll = E.scrollCostos || 0;
  abrirModal(h);
  caja.scrollTop = scroll; E.scrollCostos = 0;
  caja.onclick = (ev) => {
    const b = ev.target.closest("[data-c]"); if (!b) return;
    if (b.dataset.c === "cerrar") { cerrarModal(); return; }
    if (b.dataset.c === "editar") { E.scrollCostos = caja.scrollTop; modalEditar(b.dataset.v, modalCostos); }
  };
  // ganancia en vivo mientras escriben
  caja.oninput = (ev) => {
    const fila = ev.target.closest(".costo-fila"); if (!fila) return;
    const costo = numero(fila.querySelector('[data-campo="costo"]').value);
    const precio = numero(fila.querySelector('[data-campo="precio"]').value);
    fila.querySelector(".costo-gan").innerHTML = textoGanancia(precio, costo);
  };
  // guarda al salir de cada campo (o al tocar "siguiente" en el teclado)
  caja.onchange = (ev) => {
    const inp = ev.target.closest("[data-campo]"); if (!inp) return;
    const fila = inp.closest(".costo-fila"), p = prod(fila.dataset.id); if (!p) return;
    const valor = numero(inp.value) || 0;
    if (inp.dataset.campo === "precio" && !valor) { inp.value = p.precio; return; }
    if (valor === (p[inp.dataset.campo] || 0)) return;
    E.db.editarProducto(p.id, { [inp.dataset.campo]: valor });
    inp.classList.add("guardado"); setTimeout(() => inp.classList.remove("guardado"), 900);
    setTimeout(() => { const r = $("#co-resumen"); if (r) r.innerHTML = resumen(); }, 50);
  };
  caja.onkeydown = (ev) => {
    if (ev.key !== "Enter") return;
    const ins = [...caja.querySelectorAll("[data-campo]")], i = ins.indexOf(ev.target);
    if (i >= 0) { ev.preventDefault(); ev.target.blur(); ins[i + 1]?.focus(); }
  };
}

function textoStock() {
  let txt = "";
  for (const eq of equipos()) {
    const lista = ordenarProductos(E.productos.filter((p) => p.equipo === eq && disponible(p) > 0));
    if (!lista.length) continue;
    txt += `----------STOCK DE ${eq.toUpperCase()}----------\n`;
    for (const p of lista) {
      txt += `${nombre(p)}\nStock: ${disponible(p)}\n`;
      for (const t of TALLES) if ((p.stock[t] || 0) > 0) txt += `${p.stock[t]} ${t}\n`;
      txt += `Precio: ${plata(p.precio)}\n\n`;
    }
  }
  return txt.trim();
}
async function copiarTexto(txt, msg) {
  try { await navigator.clipboard.writeText(txt); toast(ok(msg)); }
  catch {
    abrirModal(`<h2>Texto para copiar</h2><p class="sub">Mantené apretado para copiar</p>
      <textarea class="campo" style="height:50vh" readonly>${esc(txt)}</textarea>
      <div style="height:12px"></div><button class="boton sec" id="x">Cerrar</button>`);
    $("#x").onclick = cerrarModal;
  }
}

// ============================================================
//  VISTA: VENTAS
// ============================================================
function chipsPeriodo(acc, actual) {
  return `<div class="chips">${[["hoy", "Hoy"], ["mes", "Este mes"], ["todo", "Todo"]].map(([v, l]) =>
    `<button class="chip ${actual === v ? "activo" : ""}" data-acc="${acc}" data-v="${v}">${l}</button>`).join("")}</div>`;
}
// Agrupa las ventas en pedidos (una venta del carrito = un pedido)
// Agrupa ventas en pedidos y les suma los datos del pedido: entrega, envío, pagos, saldo
function armarPedido(id, items) {
  const v0 = items[0];
  const total = items.reduce((a, i) => a + i.total, 0);
  const meta = E.pedidosMeta.find((m) => m.id === id);
  // ventas viejas (sin datos de pedido): se toman como pagadas en el momento
  const pagos = meta ? (meta.pagos || []) : [{ monto: total, medio: v0.medioPago, ts: v0.ts, quien: v0.vendedor, comision: 0 }];
  const pagado = pagos.reduce((a, p) => a + (p.monto || 0), 0);
  return {
    id, items, v0, total, meta, pagos, pagado,
    saldo: Math.max(0, total - pagado),
    ts: Math.max(...items.map((i) => i.ts)),
    tipo: meta?.tipo || "mano",
    envio: meta?.envio || null,
    cliente: (meta?.cliente ?? v0.cliente ?? "").trim(),
    telefono: meta?.telefono || meta?.envio?.telefono || "",
  };
}
function agruparPedidos(lista) {
  const m = new Map();
  for (const v of lista) {
    const k = v.pedidoId || v.id;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(v);
  }
  return [...m.entries()].map(([id, items]) => armarPedido(id, items)).sort((a, b) => b.ts - a.ts);
}
const todosLosPedidos = () => agruparPedidos(E.ventas);
const pedidoPorId = (id) => { const items = E.ventas.filter((v) => (v.pedidoId || v.id) === id); return items.length ? armarPedido(id, items) : null; };
// Todos los pagos (de todos los pedidos), con el pedido al que pertenecen
const todosLosPagos = () => todosLosPedidos().flatMap((pe) => pe.pagos.map((p) => ({ ...p, pedido: pe })));

// Configuración general (Ajustes → Precios y comisiones)
const cfg = () => ({ comisionMP: 0, descEfectivo: 0, descTransferencia: 0, ...(E.config || {}) });
const comisionDe = (monto, medio) => (medio === "Mercado Pago" ? Math.round((monto * (cfg().comisionMP || 0)) / 100) : 0);
const ESTADOS_ENVIO = { por_enviar: "Por enviar", enviado: "Enviado", entregado: "Entregado" };
const claveCliente = (n) => String(n || "").trim().toLowerCase().replace(/^@/, "").replace(/\s+/g, " ");
function linkWhatsApp(tel) {
  let d = String(tel || "").replace(/\D/g, "");
  if (d.length < 8) return "";
  if (d.startsWith("0")) d = d.slice(1);
  if (!d.startsWith("54")) d = "549" + d;
  return `https://wa.me/${d}`;
}

function vistaVentas() {
  const lista = E.ventas.filter((v) => enPeriodo(v, E.periodoVentas));
  const pedidos = agruparPedidos(lista);
  const total = lista.reduce((a, v) => a + v.total, 0);
  const unidades = lista.reduce((a, v) => a + v.cantidad, 0);
  const L = pendientesListas(), nPend = L.cobrar.length + L.enviar.length;
  let html = `<div class="fila cab-ventas"><h2>Ventas</h2>
      <div class="cab-acciones">
        <button class="chip ${nPend ? "alerta" : ""}" data-acc="m-pendientes">${icono("list-checks", 16)} Pendientes${nPend ? ` (${nPend})` : ""}</button>
        <button class="chip" data-acc="ve-cierre">${icono("lock", 16)} Caja</button>
      </div></div>
    ${chipsPeriodo("ve-periodo", E.periodoVentas)}
    <div class="kpis dos"><div class="kpi destacado"><div class="l">Vendido</div><div class="v">${plata(total)}</div></div>
      <div class="kpi"><div class="l">Camisetas</div><div class="v">${unidades}</div></div></div>`;
  if (!pedidos.length) return html + `<div class="vacio">No hay ventas en este período.</div>`;
  html += `<div class="lista-ventas">`;
  for (const pe of pedidos) {
    const v0 = pe.items[0];
    const desc = pe.items.reduce((a, i) => a + (i.descuento || 0), 0);
    html += `<button class="tarjeta venta" data-acc="ve-ver" data-v="${esc(pe.id)}">
      <div class="fila"><div class="nombre">${pe.items.length === 1 ? esc(v0.producto) : `Pedido · ${plural(pe.items.reduce((a, i) => a + i.cantidad, 0), "camiseta")}`}</div><div class="precio">${plata(pe.total)}</div></div>
      ${pe.items.length > 1 ? pe.items.map((i) => `<div class="meta">• ${esc(i.producto)} (${esc(i.talle)})${i.cantidad > 1 ? ` ×${i.cantidad}` : ""}</div>`).join("") : `<div class="meta">${v0.cantidad} × talle ${esc(v0.talle)}</div>`}
      <div class="meta" style="margin-top:4px">${fechaCorta(pe.ts)} · ${esc(v0.medioPago)}${v0.cliente ? ` · ${esc(v0.cliente)}` : ""}${desc ? ` · desc. ${plata(desc)}` : ""} · ${esc(v0.vendedor)}</div>
      <div class="marcas">
      ${pe.saldo > 0 ? `<span class="marca falta">${icono("banknote", 13)} ${pe.pagado ? "Seña" : "Reserva"} · debe ${plata(pe.saldo)}</span>` : ""}
      ${pe.tipo === "envio" ? `<span class="marca ${pe.envio?.estado === "entregado" ? "ok" : "envio"}">${icono("truck", 13)} ${ESTADOS_ENVIO[pe.envio?.estado] || "Envío"}</span>` : ""}
      ${marcaComprobante(v0, pe.pagado)}
      </div>
    </button>`;
  }
  return html + `</div>`;
}

function textoEnvio(pe) {
  const e = pe.envio || {};
  return [`ENVÍO · ES CÁBALA`, `Nombre: ${e.nombre || pe.cliente || "-"}`, pe.telefono ? `Teléfono: ${pe.telefono}` : "",
    e.ciudad ? `Ciudad: ${e.ciudad}` : "", e.direccion ? `Dirección: ${e.direccion}` : "", e.empresa ? `Por: ${e.empresa}` : "",
    `\nContenido:`, ...pe.items.map((i) => `- ${i.cantidad} × ${i.producto} (talle ${i.talle})`),
    pe.saldo > 0 ? `\nFalta cobrar: ${plata(pe.saldo)}` : ""].filter(Boolean).join("\n");
}

function verPedido(pedidoId, alVolver = null) {
  const pe = pedidoPorId(pedidoId);
  if (!pe) { alVolver ? alVolver() : cerrarModal(); return; }
  const { items, v0, total } = pe;
  const desc = items.reduce((a, i) => a + (i.descuento || 0), 0);
  const gan = items.map(gananciaVenta);
  const ganTotal = gan.every((g) => g !== null) ? gan.reduce((a, g) => a + g, 0) : null;
  const comisiones = pe.pagos.reduce((a, p) => a + (p.comision || 0), 0);
  const e = pe.envio;
  const volver = () => verPedido(pedidoId, alVolver);
  const comps = listaComprobantes(v0, pedidoId);
  abrirModal(`
    ${alVolver ? `<button class="volver" data-p="volver">${icono("chevron-left", 18)} Volver a la lista</button>` : ""}
    <h2>${items.length === 1 ? esc(v0.producto) : "Pedido"}</h2>
    <p class="sub">${new Date(v0.ts).toLocaleString("es-AR")} · vendió ${esc(v0.vendedor)}</p>
    <div class="caja-items">
      ${items.map((i) => `<div class="item-carrito">
        ${insignia(i.equipo, 30)}
        <div class="ic-cuerpo"><div class="nombre" style="font-size:15px">${esc(i.producto)}</div>
          <div class="meta">Talle ${esc(i.talle)} · ${i.cantidad} × ${plata(i.precioUnitario)}${i.descuento ? ` · desc. ${plata(i.descuento)}` : ""}</div></div>
        <b>${plata(i.total)}</b>
        ${items.length > 1 ? `<button class="icono-btn" data-p="anular-uno" data-v="${i.id}" aria-label="Anular esta">${icono("x", 18)}</button>` : ""}
      </div>`).join("")}
    </div>

    <div class="resumen">
      <div class="fila"><span class="meta">Cliente</span><b>${esc(pe.cliente || "—")}</b></div>
      ${pe.telefono ? `<div class="fila"><span class="meta">Teléfono</span><b>${esc(pe.telefono)}</b></div>` : ""}
      <div class="fila"><span class="meta">Entrega</span><b>${pe.tipo === "envio" ? "Envío" : "En mano"}</b></div>
      ${desc ? `<div class="fila"><span class="meta">Descuento</span><b>-${plata(desc)}</b></div>` : ""}
      ${ganTotal !== null ? `<div class="fila"><span class="meta">Ganancia${comisiones ? " (sin comisión)" : ""}</span><b>${plata(ganTotal - comisiones)}</b></div>` : ""}
      <div class="fila" style="margin-top:8px;align-items:center"><span class="meta">Total</span><span class="grande" style="font-size:22px">${plata(total)}</span></div>
    </div>
    ${pe.telefono && linkWhatsApp(pe.telefono) ? `<a class="boton sec" href="${linkWhatsApp(pe.telefono)}" target="_blank" rel="noopener" style="margin-bottom:10px">${icono("smartphone", 18)} Escribirle por WhatsApp</a>` : ""}

    <div class="paso"><div class="paso-t">Pagos</div>
      ${pe.pagos.length ? pe.pagos.map((p) => `<div class="pago-fila"><span class="mi-ico chico">${icono(ICONO_MEDIO[p.medio] || "wallet", 18)}</span>
          <div class="pf-txt"><b>${esc(p.medio)}</b><small>${fechaCorta(p.ts)}${p.quien ? ` · ${esc(p.quien)}` : ""}</small></div>
          <div class="pf-monto"><b>${plata(p.monto)}</b>${p.comision ? `<small>comisión ${plata(p.comision)}</small>` : ""}</div></div>`).join("")
        : `<p class="meta" style="margin:0">Todavía no pagó nada.</p>`}
      ${pe.saldo > 0
        ? `<div class="aviso" style="margin-top:10px;background:var(--alerta-fondo);border-color:var(--alerta-borde);color:var(--alerta)">${icono("triangle-alert", 18)} Falta cobrar <b>&nbsp;${plata(pe.saldo)}</b></div>
           <button class="boton" data-p="pagar">${icono("banknote", 20)} Registrar pago</button>`
        : `<p class="meta" style="margin:8px 0 0;color:var(--acento)">${icono("circle-check", 14)} Pagado completo</p>`}
      ${pe.pagado > 0 && (!esEfectivo(v0) || v0.comprobante) ? `<button class="boton sec" data-p="recibo" style="margin-top:10px">${icono("receipt", 18)} Hacer recibo para WhatsApp</button>` : ""}
    </div>

    <div class="paso"><div class="paso-t">Envío</div>
      ${e ? `<div class="chips">${Object.entries(ESTADOS_ENVIO).map(([k, l]) => `<button class="chip ${e.estado === k ? "activo" : ""}" data-p="estado" data-v="${k}">${l}</button>`).join("")}</div>
        <div class="resumen" style="margin-top:4px">
          <div class="fila"><span class="meta">A nombre de</span><b>${esc(e.nombre || pe.cliente || "—")}</b></div>
          ${e.ciudad ? `<div class="fila"><span class="meta">Ciudad</span><b>${esc(e.ciudad)}</b></div>` : ""}
          ${e.direccion ? `<div class="fila"><span class="meta">Dirección</span><b>${esc(e.direccion)}</b></div>` : ""}
          ${e.empresa ? `<div class="fila"><span class="meta">Por</span><b>${esc(e.empresa)}</b></div>` : ""}
          ${e.seguimiento ? `<div class="fila"><span class="meta">Seguimiento</span><b>${esc(e.seguimiento)}</b></div>` : ""}
          ${e.costo ? `<div class="fila"><span class="meta">Costo</span><b>${plata(e.costo)} · ${e.pagaCliente ? "paga el cliente" : "lo pagamos nosotros"}</b></div>` : ""}
        </div>
        <div class="botones-fila"><button class="boton sec chico" data-p="editar-envio">${icono("pencil", 16)} Editar</button>
          <button class="boton sec chico" data-p="copiar-envio">${icono("clipboard-copy", 16)} Copiar datos</button></div>`
      : `<button class="boton sec" data-p="editar-envio">${icono("package", 18)} Agregar envío a este pedido</button>`}
    </div>

    <div class="paso"><div class="paso-t">Comprobante</div>
      ${v0.comprobante
        ? comps.map((c, n) => `${comps.length > 1 ? `<p class="meta" style="margin:0 0 6px">Comprobante ${n + 1}</p>` : ""}
           <div class="comp-mini" data-comp="${esc(c)}"><div class="comp-cargando">${icono("refresh-cw", 18)}</div><span>Cargando…</span></div>
           <div class="botones-fila" style="margin-bottom:14px"><button class="boton sec chico" data-p="comp-cambiar" data-v="${esc(c)}">${icono("paperclip", 16)} Cambiar</button>
           <button class="boton peligro chico" data-p="comp-quitar" data-v="${esc(c)}" style="margin-top:0">${icono("trash-2", 16)} Quitar</button></div>`).join("")
          + `<button class="boton sec" data-p="comp-agregar">${icono("plus", 18)} Agregar otro comprobante</button>`
        : v0.recibo && esEfectivo(v0)
          ? `<p class="meta" style="margin:0 0 8px;color:var(--exito)">${icono("file-check", 14)} Recibo hecho</p>
             <button class="boton sec" data-p="recibo">${icono("receipt", 18)} Volver a hacer el recibo</button>
             <button class="boton sec" data-p="comp-agregar">${icono("paperclip", 18)} Adjuntar foto de comprobante</button>`
          : `${necesitaComprobante(v0) && pe.pagado > 0 ? `<p class="meta" style="margin:0 0 8px;color:var(--alerta)">${icono("file-x", 14)} Falta el comprobante de esta venta</p>` : ""}
           ${esEfectivo(v0) ? `<button class="boton" data-p="recibo">${icono("receipt", 18)} Hacer recibo para WhatsApp</button>` : ""}
           <button class="boton sec" data-p="comp-agregar">${icono("paperclip", 18)} Adjuntar ${esEfectivo(v0) ? "foto de comprobante" : "comprobante"}</button>`}
    </div>
    <button class="boton sec" data-p="cerrar">Cerrar</button>
    <button class="boton peligro" data-p="anular-todo">${icono("undo-2", 18)} Anular ${items.length > 1 ? "pedido completo" : "venta"} (devuelve el stock)</button>`);
  for (const el of document.querySelectorAll("#modal-caja [data-comp]")) {
    E.db.leerComprobante(el.dataset.comp).then((img) => {
      if (!el.isConnected) return;
      el.innerHTML = img ? `<img src="${img}" alt="" data-p="comp-ver"><span>Tocá para verlo en grande</span>`
        : `<span class="meta">No se pudo cargar (¿sin internet?). Probá de nuevo con señal.</span>`;
    });
  }
  const ids = items.map((i) => i.id);
  $("#modal-caja").onclick = async (ev) => {
    const b = ev.target.closest("[data-p]"); if (!b) return;
    const acc = b.dataset.p;
    if (acc === "cerrar") { cerrarModal(); return; }
    if (acc === "volver") { alVolver(); return; }
    if (acc === "comp-ver") { verImagenGrande(b.src); return; }
    if (acc === "pagar") { modalRegistrarPago(pe, volver); return; }
    if (acc === "recibo") { modalRecibo(pe, volver); return; }
    if (acc === "estado") { E.db.actualizarPedido(pedidoId, { tipo: "envio", envio: { ...e, estado: b.dataset.v } }); toast(ok(ESTADOS_ENVIO[b.dataset.v])); setTimeout(volver, 60); return; }
    if (acc === "editar-envio") { modalEditarEnvio(pe, volver); return; }
    if (acc === "copiar-envio") { copiarTexto(textoEnvio(pe), "Datos del envío copiados"); return; }
    if (acc === "comp-agregar") {
      elegirComprobante((img) => {
        // El primero usa el id del pedido (como siempre); los demás, uno propio para no pisarlo.
        const nuevo = comps.length ? `${pedidoId}__${Date.now().toString(36)}` : pedidoId;
        E.db.guardarComprobante(nuevo, img, ids, [...comps, nuevo]);
        toast(ok(comps.length ? "Comprobante agregado" : "Comprobante guardado")); setTimeout(volver, 80);
      });
      return;
    }
    if (acc === "comp-cambiar") {
      const cual = b.dataset.v;
      elegirComprobante((img) => { E.db.guardarComprobante(cual, img, ids, comps); toast(ok("Comprobante guardado")); setTimeout(volver, 80); });
      return;
    }
    if (acc === "comp-quitar") {
      const cual = b.dataset.v;
      if (await confirmar("¿Quitar el comprobante?", `Se borra ${comps.length > 1 ? `el comprobante ${comps.indexOf(cual) + 1}. Los demás quedan` : "la foto del comprobante. La venta queda"} igual.`, "Quitar", true)) {
        E.db.borrarComprobante(cual, ids, comps.filter((c) => c !== cual)); toast("Comprobante quitado"); setTimeout(volver, 80);
      } else volver();
      return;
    }
    if (acc === "anular-todo") {
      if (await confirmar("¿Anular?", `Se borra${items.length > 1 ? " el pedido completo" : " la venta"}${pe.pagado ? " (con sus pagos)" : ""} y vuelve${unidades(items) === 1 ? "" : "n"} ${plural(unidades(items), "camiseta")} al stock.`, "Anular", true)) {
        E.db.anularVentas(items); E.db.borrarPedido(pedidoId);
        for (const c of comps) E.db.borrarComprobante(c, []);
        toast("Anulado, el stock volvió");
        if (alVolver) setTimeout(alVolver, 80);
      } else volver();
    }
    if (acc === "anular-uno") {
      const v = items.find((i) => i.id === b.dataset.v);
      if (v && await confirmar("¿Anular esta camiseta?", `${esc(v.producto)} talle ${esc(v.talle)} vuelve al stock. El resto del pedido queda igual.`, "Anular", true)) {
        E.db.anularVentas([v]); toast("Anulada, el stock volvió");
      }
      setTimeout(volver, 60);
    }
  };
}

function modalRegistrarPago(pe, volver) {
  let medio = null;
  const pintar = () => {
    abrirModal(`
      <button class="volver" id="rp-volver">${icono("chevron-left", 18)} Volver al pedido</button>
      <h2>Registrar pago</h2>
      <p class="sub">${esc(pe.cliente || "Pedido")} · falta cobrar ${plata(pe.saldo)}</p>
      <label class="lbl">¿Cuánto pagó?</label>
      <input class="campo" id="rp-monto" inputmode="numeric" value="${pe.saldo}">
      <div class="paso" style="margin-top:14px"><div class="paso-t">Medio de pago</div>
        <div class="grilla ancha">${MEDIOS_DE_PAGO.map((m) => `<button class="opcion ${medio === m ? "activo" : ""}" data-m="${esc(m)}">${icono(ICONO_MEDIO[m] || "wallet", 18)} ${esc(m)}</button>`).join("")}</div>
      </div>
      <button class="boton" id="rp-ok" ${medio ? "" : "disabled"}>${icono("check", 20)} Guardar pago</button>
      <button class="boton sec" id="rp-cancelar">Cancelar</button>`);
    const montoGuardado = pintar.monto; if (montoGuardado !== undefined) $("#rp-monto").value = montoGuardado;
    document.querySelectorAll("#modal-caja [data-m]").forEach((b) => b.onclick = () => { pintar.monto = $("#rp-monto").value; medio = b.dataset.m; pintar(); });
    $("#rp-volver").onclick = volver; $("#rp-cancelar").onclick = volver;
    $("#rp-ok").onclick = () => {
      const monto = Math.min(pe.saldo, numero($("#rp-monto").value) || 0);
      if (!monto) { toast("Poné cuánto pagó"); return; }
      E.db.agregarPago(pe.id, { monto, medio, ts: Date.now(), quien: E.vendedor || "Sin nombre", comision: comisionDe(monto, medio) });
      toast(ok(monto >= pe.saldo ? "¡Pagado completo!" : `Pago guardado · falta ${plata(pe.saldo - monto)}`));
      setTimeout(volver, 80);
    };
  };
  pintar();
}

function modalEditarEnvio(pe, volver) {
  const e = { nombre: pe.cliente, ciudad: "", direccion: "", empresa: "", costo: 0, pagaCliente: true, estado: "por_enviar", seguimiento: "", ...(pe.envio || {}) };
  abrirModal(`
    <button class="volver" id="ee-volver">${icono("chevron-left", 18)} Volver al pedido</button>
    <h2>Datos del envío</h2>
    <label class="lbl">A nombre de</label><input class="campo" id="ee-nombre" value="${esc(e.nombre)}">
    <label class="lbl">Teléfono / WhatsApp</label><input class="campo" id="ee-tel" inputmode="tel" value="${esc(pe.telefono)}">
    <label class="lbl">Ciudad / provincia</label><input class="campo" id="ee-ciudad" value="${esc(e.ciudad)}">
    <label class="lbl">Dirección o sucursal</label><input class="campo" id="ee-dir" value="${esc(e.direccion)}">
    <label class="lbl">¿Por dónde va?</label><input class="campo" id="ee-emp" list="lista-empresas2" value="${esc(e.empresa)}">
    <datalist id="lista-empresas2">${EMPRESAS_ENVIO.map((x) => `<option value="${x}">`).join("")}</datalist>
    <label class="lbl">Número de seguimiento (opcional)</label><input class="campo" id="ee-seg" value="${esc(e.seguimiento)}">
    <label class="lbl">Costo del envío</label><input class="campo" id="ee-costo" inputmode="numeric" value="${e.costo || ""}">
    <label class="lbl">¿Quién lo paga?</label>
    <div class="chips"><button class="chip ${e.pagaCliente ? "activo" : ""}" data-pc="1">El cliente</button><button class="chip ${!e.pagaCliente ? "activo" : ""}" data-pc="0">Nosotros</button></div>
    <button class="boton" id="ee-ok">${icono("check", 20)} Guardar</button>
    <button class="boton sec" id="ee-cancelar">Cancelar</button>`);
  let paga = e.pagaCliente;
  document.querySelectorAll("#modal-caja [data-pc]").forEach((b) => b.onclick = () => {
    paga = b.dataset.pc === "1";
    document.querySelectorAll("#modal-caja [data-pc]").forEach((x) => x.classList.toggle("activo", x === b));
  });
  $("#ee-volver").onclick = volver; $("#ee-cancelar").onclick = volver;
  $("#ee-ok").onclick = () => {
    E.db.actualizarPedido(pe.id, {
      tipo: "envio", telefono: $("#ee-tel").value.trim(),
      envio: { ...e, nombre: $("#ee-nombre").value.trim(), ciudad: $("#ee-ciudad").value.trim(), direccion: $("#ee-dir").value.trim(),
        empresa: $("#ee-emp").value.trim(), seguimiento: $("#ee-seg").value.trim(), costo: numero($("#ee-costo").value) || 0, pagaCliente: paga },
    });
    toast(ok("Envío guardado")); setTimeout(volver, 80);
  };
}

// ---------- Pendientes: lo que falta cobrar y lo que falta enviar ----------
function pendientesListas() {
  const ps = todosLosPedidos();
  return {
    cobrar: ps.filter((pe) => pe.saldo > 0),
    enviar: ps.filter((pe) => pe.tipo === "envio" && pe.envio?.estado === "por_enviar"),
    enviados: ps.filter((pe) => pe.tipo === "envio" && pe.envio?.estado === "enviado"),
  };
}
function modalPendientes(filtro = "cobrar") {
  const L = pendientesListas();
  const lista = L[filtro];
  const tarjeta = (pe) => `<div class="tarjeta">
      <button class="pend-cuerpo" data-k="ver" data-v="${esc(pe.id)}">
        <div class="fila"><div class="nombre" style="font-size:15px">${esc(pe.cliente || (pe.items.length === 1 ? pe.v0.producto : "Pedido"))}</div><b>${plata(pe.total)}</b></div>
        <div class="meta">${pe.items.map((i) => `${i.cantidad > 1 ? i.cantidad + " × " : ""}${esc(i.producto)} (${esc(i.talle)})`).join(" · ")}</div>
        <div class="meta" style="margin-top:3px">${fechaCorta(pe.ts)}${pe.envio?.ciudad ? ` · ${esc(pe.envio.ciudad)}` : ""}${pe.envio?.empresa ? ` · ${esc(pe.envio.empresa)}` : ""}</div>
        ${pe.saldo > 0 ? `<span class="marca falta">${icono("banknote", 13)} Debe ${plata(pe.saldo)}</span>` : ""}
      </button>
      ${filtro === "enviar" ? `<button class="boton sec chico" data-k="marcar" data-v="${esc(pe.id)}" data-e="enviado" style="margin-top:8px">${icono("package", 16)} Marcar como enviado</button>` : ""}
      ${filtro === "enviados" ? `<button class="boton sec chico" data-k="marcar" data-v="${esc(pe.id)}" data-e="entregado" style="margin-top:8px">${icono("circle-check", 16)} Marcar como entregado</button>` : ""}
      ${filtro === "cobrar" ? `<button class="boton sec chico" data-k="pagar" data-v="${esc(pe.id)}" style="margin-top:8px">${icono("banknote", 16)} Registrar pago</button>` : ""}
    </div>`;
  const deuda = L.cobrar.reduce((a, pe) => a + pe.saldo, 0);
  abrirModal(`<h2>${icono("list-checks", 22)} Pendientes</h2>
    <p class="sub">Reservas que faltan cobrar y envíos que falta mandar o entregar.</p>
    <div class="chips">
      <button class="chip ${filtro === "cobrar" ? "activo" : ""}" data-k="f" data-v="cobrar">Por cobrar (${L.cobrar.length})</button>
      <button class="chip ${filtro === "enviar" ? "activo" : ""}" data-k="f" data-v="enviar">Por enviar (${L.enviar.length})</button>
      <button class="chip ${filtro === "enviados" ? "activo" : ""}" data-k="f" data-v="enviados">En camino (${L.enviados.length})</button>
    </div>
    ${filtro === "cobrar" && deuda ? `<p class="meta">Total que les deben: <b style="color:var(--alerta)">${plata(deuda)}</b></p>` : ""}
    ${lista.length ? lista.map(tarjeta).join("") : `<div class="vacio">¡No hay nada pendiente acá!</div>`}
    <button class="boton sec" data-k="cerrar" style="margin-top:10px">Cerrar</button>`);
  const volver = () => modalPendientes(filtro);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-k]"); if (!b) return;
    const k = b.dataset.k, pe = b.dataset.v && pedidoPorId(b.dataset.v);
    if (k === "cerrar") cerrarModal();
    else if (k === "f") modalPendientes(b.dataset.v);
    else if (k === "ver") verPedido(b.dataset.v, volver);
    else if (k === "pagar" && pe) modalRegistrarPago(pe, volver);
    else if (k === "marcar" && pe) {
      E.db.actualizarPedido(pe.id, { envio: { ...pe.envio, estado: b.dataset.e } });
      toast(ok(ESTADOS_ENVIO[b.dataset.e])); setTimeout(volver, 60);
    }
  };
}

const unidades = (items) => items.reduce((a, i) => a + i.cantidad, 0);

// ---------- Cierre de caja ----------
function modalCierre() {
  const R0 = resumenPlata("hoy");
  const hoy = R0.ventas;
  const total = R0.vendido;
  const pedidos = R0.pedidos.length;
  const porMedio = R0.porMedio;            // lo que ENTRÓ hoy (incluye señas y saldos cobrados)
  const cobrado = R0.cobrado;
  const porVendedor = {};
  for (const v of hoy) porVendedor[v.vendedor] = (porVendedor[v.vendedor] || 0) + v.total;
  const vendidas = {};
  for (const v of hoy) { const k = `${v.producto} (${v.talle})`; vendidas[k] = (vendidas[k] || 0) + v.cantidad; }
  const gan = hoy.map(gananciaVenta).filter((g) => g !== null).reduce((a, g) => a + g, 0);
  const anteriores = [...E.cierres].sort((a, b) => b.ts - a.ts).slice(0, 8);
  let inicial = "", contado = "";

  const calc = () => {
    const ini = numero($("#k-inicial")?.value ?? inicial) || 0;
    const esperado = ini + porMedio["Efectivo"] - R0.gastosEfectivo;
    const cont = $("#k-contado")?.value ?? contado;
    const dif = cont === "" ? null : (numero(cont) || 0) - esperado;
    return { ini, esperado, cont: cont === "" ? null : numero(cont) || 0, dif };
  };
  const pintarDif = () => {
    const { esperado, dif } = calc();
    $("#k-esperado").textContent = plata(esperado);
    const d = $("#k-dif");
    if (dif === null) { d.innerHTML = ""; return; }
    d.innerHTML = dif === 0 ? `<span style="color:var(--acento)">${icono("circle-check", 16)} La caja cierra justo</span>`
      : `<span style="color:${dif > 0 ? "var(--alerta)" : "var(--peligro)"}">${icono("triangle-alert", 16)} ${dif > 0 ? "Sobran" : "Faltan"} ${plata(Math.abs(dif))}</span>`;
  };
  const resumenTexto = () => {
    const { ini, esperado, cont, dif } = calc();
    const f = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "2-digit" });
    let t = `CIERRE DE CAJA · ES CÁBALA\n${f}\n\n`;
    t += `Total vendido: ${plata(total)}\nCamisetas: ${unidades(hoy)} · Ventas: ${pedidos}\n`;
    if (gan) t += `Ganancia: ${plata(gan)}\n`;
    t += `Cobrado hoy: ${plata(cobrado)}\n`;
    t += `\nCOBRADO POR MEDIO DE PAGO\n` + MEDIOS_DE_PAGO.map((m) => `${m}: ${plata(porMedio[m])}`).join("\n");
    if (R0.comisiones) t += `\nComisión MP: -${plata(R0.comisiones)}`;
    if (R0.totalGastos) t += `\nGastos de hoy: -${plata(R0.totalGastos)}`;
    t += `\n\nEFECTIVO\nCambio inicial: ${plata(ini)}\n${R0.gastosEfectivo ? `Gastos pagados en efectivo: -${plata(R0.gastosEfectivo)}\n` : ""}Esperado en caja: ${plata(esperado)}`;
    if (cont !== null) t += `\nContado: ${plata(cont)}\nDiferencia: ${dif === 0 ? "cierra justo" : (dif > 0 ? "+" : "-") + plata(Math.abs(dif))}`;
    t += `\n\nPOR VENDEDOR\n` + Object.entries(porVendedor).map(([k, v]) => `${k}: ${plata(v)}`).join("\n");
    t += `\n\nVENDIDO\n` + Object.entries(vendidas).map(([k, n]) => `${n} × ${k}`).join("\n");
    return t;
  };

  abrirModal(`
    <h2>${icono("lock", 22)} Cierre de caja</h2>
    <p class="sub">Hoy, ${new Date().toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "2-digit" })}</p>
    <div class="kpis">
      <div class="kpi destacado"><div class="v">${plata(total)}</div><div class="l">Vendido hoy</div></div>
      <div class="kpi"><div class="v">${plata(cobrado)}</div><div class="l">Cobrado hoy · ${unidades(hoy)} camisetas</div></div>
    </div>
    ${cobrado !== total ? `<p class="meta" style="margin-top:8px">${icono("info", 14)} Lo cobrado incluye señas y saldos de reservas que pagaron hoy, por eso puede no coincidir con lo vendido.</p>` : ""}
    <h3>Cobrado por medio de pago</h3>
    ${MEDIOS_DE_PAGO.map((m) => `<div class="fila linea"><span>${icono(ICONO_MEDIO[m] || "wallet", 16)} ${esc(m)}</span><b>${plata(porMedio[m])}</b></div>`).join("")}
    ${R0.comisiones ? `<div class="fila linea"><span class="meta">Comisión Mercado Pago</span><b>-${plata(R0.comisiones)}</b></div>` : ""}
    ${R0.totalGastos ? `<div class="fila linea"><span class="meta">Gastos de hoy</span><b>-${plata(R0.totalGastos)}</b></div>` : ""}

    <h3>Efectivo en caja</h3>
    <label class="lbl">¿Con cuánto cambio arrancaron?</label>
    <input class="campo" id="k-inicial" inputmode="numeric" placeholder="Ej: 10000">
    ${R0.gastosEfectivo ? `<div class="fila linea" style="margin-top:10px"><span class="meta">Gastos pagados en efectivo</span><b>-${plata(R0.gastosEfectivo)}</b></div>` : ""}
    <div class="fila linea" style="margin-top:10px"><span>Tendría que haber</span><b id="k-esperado">${plata(porMedio["Efectivo"] - R0.gastosEfectivo)}</b></div>
    <label class="lbl">¿Cuánto efectivo contaron?</label>
    <input class="campo" id="k-contado" inputmode="numeric" placeholder="Contá la plata y ponelo acá">
    <div id="k-dif" style="margin-top:8px;font-weight:700"></div>

    ${Object.keys(porVendedor).length ? `<h3>Por vendedor</h3>${Object.entries(porVendedor).map(([k, v]) => `<div class="fila linea"><span>${icono("user", 16)} ${esc(k)}</span><b>${plata(v)}</b></div>`).join("")}` : ""}
    ${Object.keys(vendidas).length ? `<h3>Lo que se vendió</h3>${Object.entries(vendidas).map(([k, n]) => `<div class="meta" style="padding:3px 0">${n} × ${esc(k)}</div>`).join("")}` : ""}

    <div style="height:16px"></div>
    <button class="boton" id="k-guardar">${icono("check", 20)} Guardar cierre</button>
    <button class="boton sec" id="k-copiar">${icono("clipboard-copy", 18)} Copiar resumen para WhatsApp</button>
    <button class="boton sec" id="k-cerrar">Cerrar</button>

    ${anteriores.length ? `<h3>Cierres anteriores</h3>${anteriores.map((c) => `<div class="fila linea"><span>${new Date(c.ts).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })} · ${esc(c.quien)}</span>
      <span><b>${plata(c.total)}</b>${c.diferencia ? ` <span class="meta" style="color:${c.diferencia > 0 ? "var(--alerta)" : "var(--peligro)"}">(${c.diferencia > 0 ? "+" : "-"}${plata(Math.abs(c.diferencia))})</span>` : ""}</span></div>`).join("")}` : ""}
  `);
  $("#k-inicial").oninput = pintarDif;
  $("#k-contado").oninput = pintarDif;
  $("#k-cerrar").onclick = cerrarModal;
  $("#k-copiar").onclick = () => copiarTexto(resumenTexto(), "Resumen copiado");
  $("#k-guardar").onclick = () => {
    const { ini, esperado, cont, dif } = calc();
    E.db.guardarCierre({
      ts: Date.now(), fecha: new Date().toISOString(), quien: E.vendedor || "Sin nombre",
      total, cobrado, camisetas: unidades(hoy), ventas: pedidos, ganancia: gan, porMedio, comisiones: R0.comisiones, gastos: R0.totalGastos,
      efectivoInicial: ini, efectivoEsperado: esperado, efectivoContado: cont, diferencia: dif || 0,
    });
    cerrarModal(); toast(ok("Cierre guardado"));
  };
}

// ============================================================
//  VISTA: REPORTES
// ============================================================
// Todo lo que entra y sale en un período (hoy / mes / todo)
const CATEGORIAS_GASTO = ["Envíos", "Packaging / bolsas", "Publicidad", "Feria / puesto", "Transporte", "Otros"];
function resumenPlata(periodo) {
  const enP = (ts) => enPeriodo({ ts }, periodo);
  const ventas = E.ventas.filter((v) => enP(v.ts));
  const pedidos = agruparPedidos(ventas);
  const pagos = todosLosPagos().filter((p) => enP(p.ts));
  const gastos = E.gastos.filter((g) => enP(g.ts));
  const conCosto = ventas.filter((v) => costoDeVenta(v) > 0);
  const r = {
    ventas, pedidos, pagos, gastos,
    vendido: ventas.reduce((a, v) => a + v.total, 0),
    unidades: ventas.reduce((a, v) => a + v.cantidad, 0),
    descuentos: ventas.reduce((a, v) => a + (v.descuento || 0), 0),
    cobrado: pagos.reduce((a, p) => a + p.monto, 0),
    porMedio: Object.fromEntries(MEDIOS_DE_PAGO.map((m) => [m, pagos.filter((p) => p.medio === m).reduce((a, p) => a + p.monto, 0)])),
    comisiones: pagos.reduce((a, p) => a + (p.comision || 0), 0),
    totalGastos: gastos.reduce((a, g) => a + g.monto, 0),
    gastosEfectivo: gastos.filter((g) => g.medio === "Efectivo").reduce((a, g) => a + g.monto, 0),
    enviosNuestros: pedidos.filter((pe) => pe.envio && !pe.envio.pagaCliente).reduce((a, pe) => a + (pe.envio.costo || 0), 0),
    ganBruta: conCosto.reduce((a, v) => a + gananciaVenta(v), 0),
    costoVendido: conCosto.reduce((a, v) => a + costoDeVenta(v) * v.cantidad, 0),
    ventasSinCosto: ventas.length - conCosto.length,
    porCobrar: todosLosPedidos().reduce((a, pe) => a + pe.saldo, 0),
  };
  r.neta = r.ganBruta - r.comisiones - r.totalGastos - r.enviosNuestros;
  return r;
}

function barras(obj, formato = (n) => n) {
  const filas = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...filas.map((f) => f[1]));
  return filas.map(([k, n]) => `<div class="barra-fila">
      <div class="fila"><span>${esc(k)}</span><b>${formato(n)}</b></div>
      <div class="barra"><i style="width:${(n / max) * 100}%"></i></div></div>`).join("");
}
// Gráfico de columnas (talles), siempre en el mismo orden
function columnas(obj, claves, formato = (n) => n) {
  const max = Math.max(1, ...claves.map((k) => obj[k] || 0));
  return `<div class="columnas" style="grid-template-columns:repeat(${claves.length},1fr)">${claves.map((k) => `<div class="columna"><b>${formato(obj[k] || 0)}</b><i style="height:${((obj[k] || 0) / max) * 110}px"></i><span>${esc(k)}</span></div>`).join("")}</div>`;
}
function sumarPor(lista, clave, valor) {
  const r = {};
  for (const v of lista) r[v[clave]] = (r[v[clave]] || 0) + v[valor];
  return r;
}

function vistaReportes() {
  const r = resumenPlata(E.periodoReportes);
  const lista = r.ventas;
  const pctProm = r.costoVendido > 0 ? Math.round((r.ganBruta / r.costoVendido) * 100) : null;
  const valorStock = E.productos.reduce((a, p) => a + disponible(p) * (p.precio || 0), 0);
  const unidStock = E.productos.reduce((a, p) => a + disponible(p), 0);
  const agotados = ordenarProductos(E.productos.filter((p) => totalStock(p) <= 0));
  const linea = (txt, n, signo = "-", fuerte = false) => `<div class="fila linea"><span>${txt}</span><b style="${fuerte ? "color:var(--acento);font-size:18px" : ""}">${signo === "-" && n ? "-" : ""}${plata(n)}</b></div>`;

  let html = `<div class="cab-vista"><h2>Reportes</h2>${chipsPeriodo("r-periodo", E.periodoReportes)}</div>
    <div class="kpis">
      <div class="kpi destacado"><div class="l">Vendido</div><div class="v">${plata(r.vendido)}</div>${E.periodoReportes === "mes" ? textoComparacion() : ""}</div>
      <div class="kpi destacado"><div class="l">Ganancia neta</div><div class="v">${r.costoVendido ? plata(r.neta) : "—"}</div></div>
      <div class="kpi"><div class="l">Camisetas vendidas</div><div class="v">${r.unidades}</div></div>
      <div class="kpi ${r.porCobrar ? "alerta" : ""}"><div class="l">Les deben (reservas)</div><div class="v">${plata(r.porCobrar)}</div></div>
    </div>

    <div class="paneles">
    <section class="panel ancho"><h3>Cómo se calcula la ganancia</h3>
    <div class="cuenta">
      <div class="fila linea"><span>Ganancia de las camisetas${pctProm !== null ? ` <span class="meta">(${fmtPct(pctProm)} sobre el costo)</span>` : ""}</span><b>${plata(r.ganBruta)}</b></div>
      ${cfg().comisionMP || r.comisiones ? linea("Comisiones de Mercado Pago", r.comisiones) : ""}
      ${linea(`Gastos`, r.totalGastos)}
      ${linea("Envíos que pagamos nosotros", r.enviosNuestros)}
      <div class="fila" style="padding-top:10px"><b>Ganancia neta</b><b style="color:var(--acento);font-size:20px">${plata(r.neta)}</b></div>
    </div>
    ${r.ventasSinCosto ? `<p class="meta" style="margin-top:8px">${icono("info", 14)} ${plural(r.ventasSinCosto, "venta")} sin costo cargado no entra${r.ventasSinCosto === 1 ? "" : "n"} en la ganancia. Cargalos en “Costos y ganancias”.</p>` : ""}
    ${r.descuentos ? `<p class="meta" style="margin-top:6px">Descuentos hechos: <b>${plata(r.descuentos)}</b></p>` : ""}
    <p class="meta" style="margin-top:6px">En stock: ${unidStock} camisetas (${plata(valorStock)})</p></section>`;

  const dias = E.periodoReportes === "mes" ? new Date().getDate() : E.periodoReportes === "hoy" ? 7 : 30;
  html += `<section class="panel completo primero"><h3>${E.periodoReportes === "mes" ? "Ventas por día, este mes" : `Ventas por día, últimos ${dias} días`}</h3>${graficoDias(dias)}</section>`;
  if (E.periodoReportes !== "hoy" && lista.length) html += `<section class="panel"><h3>Qué día de la semana venden más</h3>${columnas(porDiaSemana(lista), DIAS_SEMANA, corto)}</section>`;
  if (r.pagos.length) html += `<section class="panel"><h3>Cobrado por medio de pago</h3>${barras(Object.fromEntries(Object.entries(r.porMedio).filter(([, n]) => n)), plata)}</section>`;
  if (lista.length) {
    html += `<section class="panel"><h3>Por vendedor</h3>${barras(sumarPor(lista, "vendedor", "total"), plata)}</section>`;
    html += `<section class="panel"><h3>Por equipo (unidades)</h3>${barras(sumarPor(lista, "equipo", "cantidad"))}</section>`;
    const top = Object.fromEntries(Object.entries(sumarPor(lista, "producto", "cantidad")).sort((a, b) => b[1] - a[1]).slice(0, 5));
    html += `<section class="panel"><h3>Más vendidos</h3>${barras(top)}</section>`;
    html += `<section class="panel"><h3>Talles más vendidos</h3>${columnas(sumarPor(lista, "talle", "cantidad"), TALLES)}</section>`;
  } else {
    html += `<section class="panel"><div class="vacio">No hay ventas en este período.</div></section>`;
  }
  if (r.gastos.length) html += `<section class="panel"><h3>Gastos por tipo</h3>${barras(sumarPor(r.gastos, "categoria", "monto"), plata)}</section>`;
  html += `<section class="panel"><h3>Sin stock (${agotados.length})</h3>`;
  html += agotados.length ? agotados.map((p) => `<div class="meta" style="padding:3px 0">• ${esc(nombre(p))}</div>`).join("") : `<div class="meta">Ninguno</div>`;
  return html + `</section></div>`;
}

// ============================================================
//  GASTOS
// ============================================================
function modalGastos(periodo = "mes") {
  const r = resumenPlata(periodo);
  const lista = [...r.gastos].sort((a, b) => b.ts - a.ts);
  abrirModal(`<h2>${icono("hand-coins", 22)} Gastos</h2>
    <p class="sub">Todo lo que sale de la caja que no son camisetas: envíos, bolsitas, publicidad, el puesto…</p>
    <button class="boton" data-g="nuevo">${icono("plus", 20)} Agregar gasto</button>
    <div class="chips" style="margin-top:12px">${[["hoy", "Hoy"], ["mes", "Este mes"], ["todo", "Todo"]].map(([v, l]) =>
      `<button class="chip ${periodo === v ? "activo" : ""}" data-g="periodo" data-v="${v}">${l}</button>`).join("")}</div>
    <div class="kpis"><div class="kpi"><div class="v">${plata(r.totalGastos)}</div><div class="l">Gastado</div></div>
      <div class="kpi destacado"><div class="v">${r.costoVendido ? plata(r.neta) : "—"}</div><div class="l">Ganancia neta</div></div></div>
    ${lista.length ? `<h3>Por tipo</h3>${barras(sumarPor(lista, "categoria", "monto"), plata)}<h3>Detalle</h3>` : ""}
    ${lista.length ? lista.map((g) => `<div class="tarjeta" style="padding:12px 14px">
        <div class="fila" style="align-items:center"><div><div class="nombre" style="font-size:15px">${esc(g.concepto || g.categoria)}</div>
          <div class="meta">${fechaCorta(g.ts)} · ${esc(g.categoria)} · ${esc(g.medio)} · ${esc(g.quien || "")}</div></div>
          <div style="display:flex;align-items:center;gap:8px"><b>${plata(g.monto)}</b>
          <button class="icono-btn" data-g="borrar" data-v="${g.id}" aria-label="Borrar">${icono("trash-2", 16)}</button></div></div>
      </div>`).join("") : `<div class="vacio">No hay gastos en este período.</div>`}
    <p class="meta" style="margin-top:10px">${icono("info", 14)} Las camisetas que compran <b>no</b> van acá: eso se carga en “Costos y ganancias”.</p>
    <button class="boton sec" data-g="cerrar" style="margin-top:10px">Cerrar</button>`);
  $("#modal-caja").onclick = async (ev) => {
    const b = ev.target.closest("[data-g]"); if (!b) return;
    const k = b.dataset.g;
    if (k === "cerrar") cerrarModal();
    else if (k === "periodo") modalGastos(b.dataset.v);
    else if (k === "nuevo") modalNuevoGasto(() => modalGastos(periodo));
    else if (k === "borrar") {
      const g = E.gastos.find((x) => x.id === b.dataset.v);
      if (g && await confirmar("¿Borrar gasto?", `${esc(g.concepto || g.categoria)} · ${plata(g.monto)}`, "Borrar", true)) { E.db.borrarGasto(g.id); toast("Gasto borrado"); }
      setTimeout(() => modalGastos(periodo), 60);
    }
  };
}
function modalNuevoGasto(volver) {
  let cat = CATEGORIAS_GASTO[0], medio = "Efectivo";
  const pintar = () => {
    const guard = { m: $("#g-monto")?.value, c: $("#g-concepto")?.value };
    abrirModal(`<button class="volver" id="g-volver">${icono("chevron-left", 18)} Volver</button>
      <h2>Nuevo gasto</h2>
      <label class="lbl">¿Cuánto?</label><input class="campo" id="g-monto" inputmode="numeric" placeholder="Ej: 5000">
      <label class="lbl">¿En qué? (opcional)</label><input class="campo" id="g-concepto" placeholder="Ej: 50 bolsitas con logo">
      <div class="paso" style="margin-top:14px"><div class="paso-t">Tipo</div>
        <div class="chips" style="flex-wrap:wrap">${CATEGORIAS_GASTO.map((c) => `<button class="chip ${cat === c ? "activo" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div></div>
      <div class="paso"><div class="paso-t">¿Cómo se pagó?</div>
        <div class="grilla ancha">${MEDIOS_DE_PAGO.map((m) => `<button class="opcion ${medio === m ? "activo" : ""}" data-med="${esc(m)}">${icono(ICONO_MEDIO[m] || "wallet", 18)} ${esc(m)}</button>`).join("")}</div>
        <p class="meta" style="margin:6px 0 0">Si se pagó en efectivo de la caja, se descuenta en el cierre de caja del día.</p></div>
      <button class="boton" id="g-ok">${icono("check", 20)} Guardar gasto</button>
      <button class="boton sec" id="g-cancelar">Cancelar</button>`);
    if (guard.m !== undefined) { $("#g-monto").value = guard.m; $("#g-concepto").value = guard.c; }
    document.querySelectorAll("#modal-caja [data-cat]").forEach((b) => b.onclick = () => { cat = b.dataset.cat; pintar(); });
    document.querySelectorAll("#modal-caja [data-med]").forEach((b) => b.onclick = () => { medio = b.dataset.med; pintar(); });
    $("#g-volver").onclick = volver; $("#g-cancelar").onclick = volver;
    $("#g-ok").onclick = () => {
      const monto = numero($("#g-monto").value);
      if (!monto) { toast("Poné el monto"); return; }
      E.db.guardarGasto({ ts: Date.now(), fecha: new Date().toISOString(), monto, concepto: $("#g-concepto").value.trim(), categoria: cat, medio, quien: E.vendedor || "Sin nombre" });
      toast(ok(`Gasto de ${plata(monto)} guardado`)); setTimeout(volver, 60);
    };
  };
  pintar();
}

// ============================================================
//  AJUSTES
// ============================================================
function modalAjustes() {
  const local = E.db?.modo === "local";
  abrirModal(`
    <h2>${icono("settings", 22)} Ajustes</h2>
    <label class="lbl">Tu nombre (aparece en las ventas que hagas desde este celular)</label>
    <input class="campo" id="a-nombre" value="${esc(E.vendedor)}" placeholder="Ej: Valentin">
    <div style="height:12px"></div>
    <button class="boton" id="a-guardar">Guardar nombre</button>

    <h3>Precios y comisiones</h3>
    <p class="meta" style="margin-top:-4px">Valen para los 3. Dejá en 0 lo que no usen.</p>
    <div class="ajustes-pct">
      <label><span>Comisión de Mercado Pago</span><span class="pct-campo"><input class="campo" id="a-com" inputmode="decimal" value="${cfg().comisionMP || ""}" placeholder="0"><b>%</b></span></label>
      <label><span>Descuento pagando en efectivo</span><span class="pct-campo"><input class="campo" id="a-def" inputmode="decimal" value="${cfg().descEfectivo || ""}" placeholder="0"><b>%</b></span></label>
      <label><span>Descuento por transferencia</span><span class="pct-campo"><input class="campo" id="a-dtr" inputmode="decimal" value="${cfg().descTransferencia || ""}" placeholder="0"><b>%</b></span></label>
    </div>
    <p class="meta">Comisión de Mercado Pago: dejala en 0 si cobran por transferencia a MP (sin posnet ni link de pago). Los descuentos se aplican solos al elegir el medio de pago (y los podés cambiar en el momento).</p>
    <button class="boton sec" id="a-pct">Guardar precios y comisiones</button>

    <h3>Datos</h3>
    <p class="meta">${local
      ? "Estás en <b>MODO PRUEBA</b>: los datos se guardan solo en este dispositivo. Para compartir el stock entre los 3, completá firebase-config.js."
      : `Estás en <b>MODO COMPARTIDO</b> como <b>${esc(E.db.auth.currentUser?.email || "")}</b>. Funciona sin internet y se sincroniza solo.`}</p>
    <button class="boton sec" id="a-backup">${icono("download", 18)} Descargar copia de seguridad</button>
    ${!E.productos.length ? `<button class="boton sec" id="a-inicial">Cargar el stock inicial (27/11)</button>` : ""}
    ${local ? `<button class="boton peligro" id="a-reset">${icono("trash-2", 18)} Borrar todo y volver al stock inicial</button>` : ""}
    ${!local ? `<button class="boton peligro" id="a-salir">Cerrar sesión</button>` : ""}
    <button class="boton sec" id="a-cerrar" style="margin-top:18px">Cerrar</button>`);

  $("#a-cerrar").onclick = cerrarModal;
  $("#a-guardar").onclick = () => {
    E.vendedor = $("#a-nombre").value.trim();
    guardarLocal("escabala_vendedor", E.vendedor);
    cerrarModal(); toast(ok("Nombre guardado"));
  };
  $("#a-pct").onclick = () => {
    const pct = (id) => Math.max(0, Math.min(100, parseFloat(String($(id).value).replace(",", ".")) || 0));
    E.db.guardarConfig({ comisionMP: pct("#a-com"), descEfectivo: pct("#a-def"), descTransferencia: pct("#a-dtr") });
    toast(ok("Guardado para los 3"));
  };
  $("#a-backup").onclick = () => {
    const datos = { fecha: new Date().toISOString(), productos: E.productos, ventas: E.ventas, equipos: E.equipos, cierres: E.cierres, pedidos: E.pedidosMeta, gastos: E.gastos, config: E.config };
    const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `escabala-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const ini = $("#a-inicial");
  if (ini) ini.onclick = () => { E.db.cargarInicial(); cerrarModal(); toast(ok("Stock inicial cargado")); };
  const reset = $("#a-reset");
  if (reset) reset.onclick = async () => {
    if (await confirmar("¿Borrar todo?", "Se borran las ventas, cierres, fotos y ajustes de prueba, y el stock vuelve al del 27/11.", "Borrar todo", true)) {
      ["escabala_ventas", "escabala_productos", "escabala_equipos", "escabala_cierres", "escabala_pedidos", "escabala_gastos", "escabala_config", "escabala_comprobantes"].forEach((k) => localStorage.removeItem(k));
      location.reload();
    }
  };
  const salir = $("#a-salir");
  if (salir) salir.onclick = async () => { cerrarModal(); await E.db.salir(); };
}

function pedirNombreSiFalta() {
  if (E.vendedor) return;
  abrirModal(`
    <h2>¡Hola!</h2>
    <p class="sub" style="margin:0 0 14px">¿Cómo te llamás? Así cada venta queda registrada con quién la hizo.</p>
    <input class="campo" id="pn" placeholder="Tu nombre">
    <div style="height:12px"></div>
    <button class="boton" id="pn-ok">Listo</button>`, { sinCerrar: true });
  $("#pn-ok").onclick = () => {
    const n = $("#pn").value.trim(); if (!n) return;
    E.vendedor = n; guardarLocal("escabala_vendedor", n); cerrarModal();
  };
}

// ============================================================
//  LOGIN (solo modo compartido)
// ============================================================
function vistaLogin() {
  $("#tabs").style.display = "none";
  document.body.classList.remove("con-menu", "menu-abierto");
  $("#barra-carrito").classList.add("oculto");
  $("#vista").innerHTML = `
    <div class="login">
      <img class="logo-grande" src="icons/logo.png" alt="Es Cábala">
      <p>Ingresá con tu usuario</p>
      <label class="lbl">Email</label><input class="campo" id="l-email" type="email" autocomplete="username">
      <label class="lbl">Contraseña</label><input class="campo" id="l-clave" type="password" autocomplete="current-password">
      <div class="error" id="l-error"></div>
      <button class="boton" id="l-ok">Entrar</button>
    </div>`;
  $("#l-ok").onclick = async () => {
    $("#l-error").textContent = "";
    try { await E.db.ingresar($("#l-email").value.trim(), $("#l-clave").value); }
    catch (e) {
      $("#l-error").textContent = !navigator.onLine
        ? "La primera vez necesitás internet para entrar."
        : "Email o contraseña incorrectos.";
    }
  };
}

// ============================================================
//  RENDER Y EVENTOS
// ============================================================
// ============================================================
//  VISTA: COSTOS Y GANANCIAS (todo lo cargado: lo vendido + lo que queda)
// ============================================================
function cuentasPorModelo() {
  const m = new Map();
  const nueva = (id, x) => ({ id, vendidas: 0, vendido: 0, costoVendidas: 0, vendidoConCosto: 0, ideal: 0, sinCosto: 0, quedan: 0, costoQuedan: 0, valeQuedan: 0, ventas: [], ...x });
  for (const p of ordenarProductos(E.productos)) {
    const n = disponible(p);
    m.set(p.id, nueva(p.id, { p, equipo: p.equipo, titulo: nombre(p), version: p.version, quedan: n, costoQuedan: n * (p.costo || 0), valeQuedan: n * (p.precio || 0), faltaCosto: n > 0 && !(p.costo > 0) }));
  }
  for (const v of E.ventas) {
    // Un modelo borrado sigue contando: la plata entró igual
    if (!m.has(v.productoId)) m.set(v.productoId, nueva(v.productoId, { equipo: v.equipo || "Otros", titulo: v.producto || "Modelo borrado", version: "Ya no está en el stock" }));
    const f = m.get(v.productoId), c = costoDeVenta(v);
    f.vendidas += v.cantidad; f.vendido += v.total; f.ideal += idealDeVenta(v); f.ventas.push(v);
    if (c > 0) { f.costoVendidas += c * v.cantidad; f.vendidoConCosto += v.total; } else f.sinCosto += v.cantidad;
  }
  for (const f of m.values()) {
    f.cargadas = f.vendidas + f.quedan; f.costo = f.costoVendidas + f.costoQuedan;
    f.ganancia = f.vendidoConCosto - f.costoVendidas; f.porGanar = f.faltaCosto ? 0 : f.valeQuedan - f.costoQuedan;
    f.incompleto = f.faltaCosto || f.sinCosto > 0;
  }
  return [...m.values()].filter((f) => f.cargadas > 0);
}
const sumaDe = (l, k) => l.reduce((a, x) => a + x[k], 0);

function vistaCostos() {
  const F = cuentasPorModelo(), r = resumenPlata("todo"), T = (k) => sumaDe(F, k);
  const costo = T("costo"), porGanar = T("porGanar"), incompletos = F.filter((f) => f.p && !(f.p.costo > 0)), borradas = sumaDe(F.filter((f) => !f.p), "sinCosto"), hayCosto = costo > 0;
  const pct = costo ? Math.round((r.cobrado / costo) * 100) : 0, falta = costo - r.cobrado;
  const cab = `<div class="cab-vista"><div><h2>Costos y ganancias</h2><p class="sub">Todo lo que cargaron en la app: lo que ya vendieron y lo que queda.</p></div>
      <button class="boton" data-acc="s-costos-cargar">${icono("pencil", 18)} Cargar costos y precios</button></div>`;
  if (!F.length) return cab + `<div class="vacio">Todavía no hay camisetas cargadas.</div>`;
  const linea = (t, n, resta = false) => `<div class="fila linea"><span>${t}</span><b>${resta && n ? "-" : ""}${plata(n)}</b></div>`;
  const idealTodo = T("ideal") + T("valeQuedan"), ganReal = T("vendidoConCosto") - T("costoVendidas"), dif = r.vendido - T("ideal");
  const cuadro = (q, t, n, det) => `<button class="kpi cuadro" data-acc="co-cuadro" data-v="${q}"><span class="l">${t}</span><span class="v">${n}</span><span class="pie">${det}</span><span class="ver">Ver detalle ${icono("chevron-right", 16)}</span></button>`;
  const res = (t, n, extra = "") => `<div class="cg-dif ${n < 0 ? "mal" : ""}">${t}: <b>${plata(n)}</b>${extra}</div>`;

  let h = cab + (incompletos.length ? `<button class="aviso-costo" data-acc="s-costos-cargar">${icono("info", 18)}<span><b>${incompletos.length === 1 ? "Falta el costo de 1 modelo" : `Faltan los costos de ${incompletos.length} modelos`}.</b> Los totales están incompletos hasta que los carguen.</span></button>` : "") + `
    <div class="paneles">
      <section class="panel completo"><h3>Todo lo cargado: ${plural(T("cargadas"), "camiseta")}</h3>
        <div class="cuadros">${cuadro("costo", "Precio de costo", hayCosto ? plata(costo) : "—", "Lo que pagaron por todas")}${cuadro("ideal", "Venta ideal", plata(idealTodo), "Al precio con el que las subieron")}
        ${hayCosto ? res("Ganancia ideal", sumaDe(F.filter((f) => !f.incompleto), "ideal") + sumaDe(F.filter((f) => !f.incompleto), "valeQuedan") - sumaDe(F.filter((f) => !f.incompleto), "costo")) : ""}</div>
      </section>
      <section class="panel completo"><h3>En stock ahora: ${plural(T("quedan"), "camiseta")}</h3>
        <div class="cuadros">${cuadro("costoS", "Precio de costo", T("quedan") && !T("costoQuedan") ? "—" : plata(T("costoQuedan")), "Lo que pagaron por las que quedan")}${cuadro("idealS", "Venta ideal", plata(T("valeQuedan")), "Si las venden al precio de lista")}
        ${T("costoQuedan") ? res("Ganancia si las venden así", porGanar) : T("quedan") ? "" : `<div class="cg-dif nada">No queda stock.</div>`}</div>
      </section>
      <section class="panel completo"><h3>Lo que ya vendieron: ${plural(T("vendidas"), "camiseta")}</h3>
        <div class="cuadros">${cuadro("costoV", "Precio de costo", T("vendidas") && !T("costoVendidas") ? "—" : plata(T("costoVendidas")), "Lo que pagaron por esas")}${cuadro("real", "Venta real", plata(r.vendido), "Con descuentos y pérdidas")}
        ${T("costoVendidas") ? res("Ganancia real", ganReal, dif < 0 ? `. Vendieron ${plata(-dif)} por debajo del ideal.` : dif > 0 ? `. Vendieron ${plata(dif)} por encima del ideal.` : ". Todo al precio ideal.") : ""}</div>
      </section>
      <section class="panel"><h3>Cuánto recuperaron</h3>
        ${hayCosto ? `<div class="meta-num">${pct}% <small>de ${plata(costo)}</small></div>
        <div class="barra gruesa ${falta <= 0 ? "lista" : ""}"><i style="width:${Math.min(100, Math.max(0, pct))}%"></i></div>
        <div class="meta">Ya cobraron <b>${plata(r.cobrado)}</b>. ${falta > 0 ? `Faltan <b>${plata(falta)}</b> para cubrir lo que costó toda la mercadería.` : `Ya cubrieron el costo de toda la mercadería${falta < 0 ? ` y les sobran <b>${plata(-falta)}</b>, sin contar gastos` : ""}.`}${r.porCobrar ? ` Además, les deben ${plata(r.porCobrar)}.` : ""}</div>` : `<div class="meta">Carguen los costos para ver cuánto recuperaron.</div>`}
      </section>
      <section class="panel"><h3>De dónde sale la ganancia</h3>
        ${linea("Ganancia de las camisetas vendidas", r.ganBruta)}
        ${r.comisiones ? linea("Comisiones de Mercado Pago", r.comisiones, true) : ""}
        ${linea("Gastos", r.totalGastos, true)}
        ${linea("Envíos que pagaron ustedes", r.enviosNuestros, true)}
        ${linea("<b>Ganancia neta hasta hoy</b>", r.neta)}
        ${linea("Falta ganar con el stock", porGanar)}
        <div class="fila" style="padding-top:10px"><b>Ganancia si venden todo</b><b style="color:var(--acento);font-size:20px">${plata(r.neta + porGanar)}</b></div>
      </section>
    </div>
    <h3>Por modelo</h3><p class="meta" style="margin:-6px 0 12px">Tocá un modelo para ver el detalle y sus ventas.</p>`;

  for (const eq of [...new Set(F.map((f) => f.equipo))]) {
    const L = F.filter((f) => f.equipo === eq);
    h += `<section class="grupo-equipo cg"><div class="cg-eq">${insignia(eq, 30)}<b>${esc(eq)}</b><span>Costó ${plata(sumaDe(L, "costo"))} · Ganancia ${plata(sumaDe(L, "ganancia"))}</span></div>
      <div class="cg-fila cab" aria-hidden="true"><span>Modelo</span><span class="n">Cargadas</span><span class="n">Vendidas</span><span class="n">Quedan</span><span class="n">Costo total</span><span class="n">Vendido</span><span class="n">Ganancia</span></div>
      ${L.map((f) => `<button class="tarjeta cg-fila" data-acc="co-ver" data-v="${esc(f.id)}"><span class="cg-mod">${f.p?.foto ? `<img class="miniatura chica" src="${f.p.foto}" alt="">` : insignia(eq, 38)}<span><b>${esc(f.titulo)}</b><small>${esc(f.version || "")}</small>${f.p?.costo > 0 ? `<small class="cu">Costo por camiseta: <b>${plata(f.p.costo)}</b></small>` : ""}</span></span>
        <span class="n" data-l="Cargadas">${f.cargadas}</span><span class="n" data-l="Vendidas">${f.vendidas}</span><span class="n" data-l="Quedan">${f.quedan}</span>
        <span class="n" data-l="Costo total">${f.costo ? plata(f.costo) : "—"}${f.incompleto ? `<small class="falta">Falta costo</small>` : ""}</span><span class="n" data-l="Vendido">${f.vendido ? plata(f.vendido) : "—"}</span>
        <span class="n ${!f.costoVendidas ? "" : f.ganancia < 0 ? "gan neg" : "gan"}" data-l="Ganancia">${f.costoVendidas ? plata(f.ganancia) : "—"}</span></button>`).join("")}</section>`;
  }
  return h + `<p class="meta">${icono("info", 14)} “Cargadas” son las vendidas más las que quedan. Si alguna vez bajaron stock a mano (una fallada o un regalo), esa no entra en la cuenta. El precio ideal de las ventas anteriores a esta actualización es el de lista de hoy, porque antes no se guardaba.${borradas ? ` Hay ${plural(borradas, "vendida")} de modelos borrados sin costo guardado: suman en lo vendido, pero no en la ganancia.` : ""}</p>`;
}

// Detalle de cada cuadro
const tallesTexto = (p) => TALLES.filter((t) => (p?.stock?.[t] || 0) > 0).map((t) => `${t}${p.stock[t] > 1 ? ` (${p.stock[t]})` : ""}`).join(", ");
function modalCuadro(q) {
  const F = cuentasPorModelo(), volver = () => modalCuadro(q);
  const lin = (t, v, cl = "") => `<div class="fila linea"><span>${t}</span><b ${cl ? `style="color:var(--${cl})"` : ""}>${v}</b></div>`;
  if (q === "real") return modalVentaReal();
  const D = {
    costo: ["Precio de costo", "Lo que pagaron por todas las camisetas que cargaron, vendidas o no.", "costo", (f) => `${plural(f.cargadas, "camiseta")}${f.p?.costo ? ` · hoy cuesta ${plata(f.p.costo)}` : ""}`,
      [["Costo de las vendidas", "costoVendidas"], ["Costo de las que quedan", "costoQuedan"]]],
    ideal: ["Venta ideal", "Si todas se vendieran al precio con el que las subieron, sin descuentos.", "idealTodo", (f) => `${plural(f.cargadas, "camiseta")}${f.p?.precio ? ` · precio ${plata(f.p.precio)}` : ""}`,
      [["Las que ya vendieron, a precio ideal", "ideal"], ["Las que quedan, a precio ideal", "valeQuedan"]]],
    costoS: ["Costo del stock", "Lo que pagaron por las camisetas que tienen ahora. Baja sola con cada venta.", "costoQuedan", (f) => `${plural(f.quedan, "camiseta")}${f.p?.costo ? ` × ${plata(f.p.costo)}` : ""} · ${tallesTexto(f.p)}`, []],
    idealS: ["Venta ideal del stock", "Si venden lo que tienen ahora al precio de lista. Baja sola con cada venta.", "valeQuedan", (f) => `${plural(f.quedan, "camiseta")} × ${plata(f.p?.precio || 0)} · ${tallesTexto(f.p)}`, []],
    costoV: ["Costo de lo vendido", "Lo que pagaron por las camisetas que ya vendieron.", "costoVendidas", (f) => `${plural(f.vendidas, "vendida")}`, []],
  }[q];
  for (const f of F) f.idealTodo = f.ideal + f.valeQuedan;
  const L = F.filter((f) => (q === "costoV" ? f.vendidas : q === "costoS" || q === "idealS" ? f.quedan : true)).sort((a, b) => b[D[2]] - a[D[2]]), falta = (f) => (q === "costo" ? f.incompleto : q === "costoV" ? f.sinCosto > 0 : q === "costoS" ? f.faltaCosto : false);
  abrirModal(`<h2>${D[0]}</h2><p class="sub">${D[1]}</p><div class="meta-num" style="margin-bottom:8px">${plata(sumaDe(L, D[2]))}</div>
    ${D[4].map(([t, k]) => lin(t, plata(sumaDe(F, k)))).join("")}
    <h3>Por modelo</h3>${L.map((f) => `<button class="renglon" data-cm="modelo" data-v="${esc(f.id)}">${f.p?.foto ? `<img class="miniatura chica" src="${f.p.foto}" alt="">` : insignia(f.equipo, 38)}<span class="rg-txt"><b>${esc(f.titulo)}</b><small>${esc(f.version || "")} · ${D[3](f)}</small></span><span class="rg-num ${falta(f) ? "falta" : ""}">${falta(f) ? (f[D[2]] ? plata(f[D[2]]) + "*" : "Falta costo") : plata(f[D[2]])}</span></button>`).join("") || `<div class="meta">${q === "costoV" ? "Todavía no hay ventas." : "No hay camisetas."}</div>`}
    ${L.some((f) => falta(f) && f[D[2]]) ? `<p class="meta" style="margin-top:8px">* Le falta el costo a algunas camisetas.</p>` : ""}
    ${q === "ideal" || q === "idealS" ? "" : `<button class="boton sec" data-cm="cargar" style="margin-top:14px">${icono("pencil", 18)} Cargar costos y precios</button>`}`);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-cm]"); if (!b) return;
    if (b.dataset.cm === "cargar") modalCostos(); else modalCuentaModelo(b.dataset.v, volver);
  };
}
// Cada venta: cuánto costó, a cuánto debía venderse, a cuánto se vendió y qué dejó
function modalVentaReal(f = "todas") {
  const L = [...E.ventas].sort((a, b) => b.ts - a.ts).map((v) => ({ v, g: gananciaVenta(v), dif: v.total - idealDeVenta(v) }));
  const per = L.filter((x) => x.g !== null && x.g < 0), gan = L.filter((x) => x.g > 0), bajo = L.filter((x) => x.dif < 0), sin = L.filter((x) => x.g === null).length;
  const lista = f === "perdida" ? per : f === "bajo" ? bajo : L, suma = (l, h) => l.reduce((a, x) => a + h(x), 0), dif = suma(L, (x) => x.dif);
  const lin = (t, v, cl = "") => `<div class="fila linea"><span>${t}</span><b ${cl ? `style="color:var(--${cl})"` : ""}>${v}</b></div>`;
  const chip = (k, t, n) => `<button class="chip ${f === k ? "activo" : ""}" data-cm="filtro" data-v="${k}">${t} (${n})</button>`;
  abrirModal(`<h2>Venta real</h2><p class="sub">Lo que cobraron de verdad por cada camiseta, sin contar gastos ni envíos.</p><div class="meta-num" style="margin-bottom:8px">${plata(suma(L, (x) => x.v.total))}</div>
    ${lin("Venta ideal de esas camisetas", plata(suma(L, (x) => x.v.total - x.dif)))}
    ${lin("Diferencia con el ideal", (dif > 0 ? "+" : "") + plata(dif), dif < 0 ? "alerta" : "")}
    ${lin(`Ventas con ganancia: ${gan.length}`, plata(suma(gan, (x) => x.g)), "exito")}
    ${lin(`Ventas con pérdida: ${per.length}`, plata(suma(per, (x) => x.g)), per.length ? "peligro" : "")}
    ${sin ? `<p class="meta" style="margin-top:8px">${icono("info", 14)} ${plural(sin, "venta")} sin costo cargado: no se sabe si dejó ganancia.</p>` : ""}
    <h3>Venta por venta</h3><div class="chips">${chip("todas", "Todas", L.length)}${chip("perdida", "Con pérdida", per.length)}${chip("bajo", "Bajo el ideal", bajo.length)}</div>
    ${lista.map(({ v, g, dif }) => `<button class="renglon" data-cm="venta" data-v="${esc(v.pedidoId || v.id)}"><span class="rg-txt"><b>${esc(v.producto)} · ${esc(v.talle)}${v.cantidad > 1 ? ` × ${v.cantidad}` : ""}</b><small>${fechaCorta(v.ts)}${v.cliente ? ` · ${esc(v.cliente)}` : ""} · vendió ${esc(v.vendedor || "—")}</small><small>Costo ${costoDeVenta(v) ? plata(costoDeVenta(v) * v.cantidad) : "sin cargar"} · Ideal ${plata(v.total - dif)}${dif ? ` (${dif > 0 ? "+" : ""}${plata(dif)})` : ""}</small></span>
      <span class="rg-num rg-res">${plata(v.total)}<small class="${g === null ? "falta" : g < 0 ? "neg" : "pos"}">${g === null ? "Falta costo" : g < 0 ? `Pérdida ${plata(-g)}` : g > 0 ? `Ganancia ${plata(g)}` : "Sin ganancia"}</small></span></button>`).join("") || `<div class="meta" style="padding:12px 0">${f === "perdida" ? "Ninguna venta dejó pérdida." : f === "bajo" ? "Ninguna venta quedó por debajo del ideal." : "Todavía no hay ventas."}</div>`}`);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-cm]"); if (!b) return;
    if (b.dataset.cm === "filtro") { const y = $("#modal-caja").scrollTop; modalVentaReal(b.dataset.v); $("#modal-caja").scrollTop = y; }
    else verPedido(b.dataset.v, () => modalVentaReal(f));
  };
}

function modalCuentaModelo(id, atras) {
  const f = cuentasPorModelo().find((x) => x.id === id); if (!f) { cerrarModal(); return; }
  const l = (t, v) => `<div class="fila linea"><span>${t}</span><b>${v}</b></div>`, volver = () => modalCuentaModelo(id, atras), c = f.p?.costo || 0;
  const vs = [...f.ventas].sort((a, b) => b.ts - a.ts);
  abrirModal(`${atras ? `<button class="volver" data-cm="atras">${icono("chevron-left", 20)} Volver</button>` : ""}<h2>${esc(f.titulo)}</h2><p class="sub">${esc(f.equipo)} · ${esc(f.version || "")}</p>
    ${f.p ? l("Costo por camiseta", c ? plata(c) : "Sin cargar") + l("Precio de lista", plata(f.p.precio)) + (c ? `<p class="meta" style="margin:8px 0">${textoGanancia(f.p.precio, c)}</p>` : "") : ""}
    <h3>Las ${f.cargadas} que cargaron</h3>
    ${l("Costo total", f.costo ? plata(f.costo) : "—")}
    ${f.vendidas ? l(`Vendidas: ${f.vendidas}, a precio ideal`, plata(f.ideal)) : ""}
    ${l(`Vendidas: ${f.vendidas}, a precio real`, plata(f.vendido))}
    ${l("Ganancia de las vendidas", f.costoVendidas ? plata(f.ganancia) : "—")}
    ${l(`Quedan: ${f.quedan}, a precio de lista`, plata(f.valeQuedan))}
    ${l("Falta ganar si las venden", f.faltaCosto ? "Falta el costo" : plata(f.porGanar))}
    ${f.sinCosto ? `<p class="meta" style="margin-top:8px">${icono("info", 14)} ${plural(f.sinCosto, "vendida")} sin costo: no entra${f.sinCosto === 1 ? "" : "n"} en la ganancia.</p>` : ""}
    ${f.p ? `<button class="boton" data-cm="editar" style="margin-top:14px">${icono("pencil", 18)} Cambiar costo o precio</button>` : ""}
    ${vs.length ? `<h3>Ventas</h3>` + vs.map((v) => { const g = gananciaVenta(v); return `<button class="renglon" data-cm="venta" data-v="${esc(v.pedidoId || v.id)}"><span class="rg-txt"><b>Talle ${esc(v.talle)}${v.cantidad > 1 ? ` × ${v.cantidad}` : ""}${v.cliente ? ` · ${esc(v.cliente)}` : ""}</b><small>${fechaCorta(v.ts)} · ${g === null ? "sin costo cargado" : g < 0 ? `perdieron ${plata(-g)}` : `ganaron ${plata(g)}`}</small></span><span class="rg-num">${plata(v.total)}</span></button>`; }).join("") : ""}`);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-cm]"); if (!b) return;
    if (b.dataset.cm === "atras") atras(); else if (b.dataset.cm === "editar") modalEditar(id, volver); else verPedido(b.dataset.v, volver);
  };
}

// ============================================================
//  CUENTAS POR DÍA, COMPARACIÓN Y META
// ============================================================
const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const corto = (n) => (!n ? "" : n >= 1e6 ? `$${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })}M` : n >= 1000 ? `$${Math.round(n / 1000)}k` : plata(n));
const nombreDia = (d) => DIAS_SEMANA[(d.getDay() + 6) % 7];
const diaMes = (ts) => { const d = new Date(ts); return `${d.getDate()}/${d.getMonth() + 1}`; };
const vendidoEntre = (desde, hasta) => E.ventas.filter((v) => v.ts >= desde && v.ts < hasta).reduce((a, v) => a + v.total, 0);
const primeraVenta = () => E.ventas.reduce((a, v) => Math.min(a, v.ts), Infinity);

function ventasPorDia(cuantos) {
  const h = new Date(), dias = [];
  for (let i = cuantos - 1; i >= 0; i--) {
    const d = new Date(h.getFullYear(), h.getMonth(), h.getDate() - i), fin = new Date(h.getFullYear(), h.getMonth(), h.getDate() - i + 1);
    dias.push({ d, hoy: i === 0, monto: vendidoEntre(d.getTime(), fin.getTime()) });
  }
  return dias;
}
function graficoDias(cuantos) {
  const dias = ventasPorDia(cuantos), max = Math.max(...dias.map((x) => x.monto));
  if (!max) return `<div class="meta">Todavía no hay ventas en estos días.</div>`;
  const muchos = cuantos > 10, mejor = dias.find((x) => x.monto === max);
  const etiqueta = (x, i) => (!muchos ? nombreDia(x.d) : cuantos <= 15 || (dias.length - 1 - i) % 5 === 0 ? x.d.getDate() : "");
  return `<div class="dias ${muchos ? "muchos" : ""}" style="grid-template-columns:repeat(${dias.length},minmax(0,1fr))">${dias.map((x, i) =>
    `<div class="dia ${x.hoy ? "hoy" : ""} ${x === mejor && muchos ? "mejor" : ""}" title="${nombreDia(x.d)} ${diaMes(x.d)}: ${plata(x.monto)}">${muchos ? "" : `<b>${corto(x.monto)}</b>`}<i style="height:${(x.monto / max) * 110}px"></i><span>${etiqueta(x, i)}</span></div>`).join("")}</div>
    <p class="nota-graf">Mejor día: <b>${nombreDia(mejor.d)} ${diaMes(mejor.d)}</b>, con ${plata(mejor.monto)}.</p>`;
}
function porDiaSemana(lista) {
  const r = {};
  for (const v of lista) { const k = nombreDia(new Date(v.ts)); r[k] = (r[k] || 0) + v.total; }
  return r;
}

// Compara este mes con el anterior HASTA EL MISMO DÍA (si no, a mitad de mes siempre daría "menos")
function textoComparacion() {
  const h = new Date(), y = h.getFullYear(), m = h.getMonth();
  const iniMes = new Date(y, m, 1).getTime(), iniAnt = new Date(y, m - 1, 1).getTime();
  const ultimoDiaAnt = new Date(y, m, 0).getDate(), nomAnt = MESES[(m + 11) % 12];
  const corte = Math.min(iniMes, new Date(y, m - 1, Math.min(h.getDate(), ultimoDiaAnt), h.getHours(), h.getMinutes()).getTime());
  const antTotal = vendidoEntre(iniAnt, iniMes), primera = primeraVenta();
  if (!antTotal) return `<div class="pie">Sin ventas cargadas en ${nomAnt} para comparar</div>`;
  if (primera >= iniAnt + 864e5) return `<div class="pie">En ${nomAnt}: ${plata(antTotal)} (cargado desde el ${diaMes(primera)})</div>`;
  const ant = vendidoEntre(iniAnt, corte), act = vendidoEntre(iniMes, Date.now() + 1);
  const ref = `al ${Math.min(h.getDate(), ultimoDiaAnt)} de ${nomAnt}`;
  if (!ant) return `<div class="pie">${ref[0].toUpperCase() + ref.slice(1)} todavía no habían vendido</div>`;
  const pct = Math.round(((act - ant) / ant) * 100);
  if (!pct) return `<div class="pie">Igual que ${ref}</div>`;
  return `<div class="pie"><span class="${pct > 0 ? "sube" : "baja"}">${icono(pct > 0 ? "trending-up" : "trending-down", 16)} ${Math.abs(pct)}% ${pct > 0 ? "más" : "menos"}</span> que ${ref} (${plata(ant)})</div>`;
}

function panelMeta(vendidoMes) {
  const meta = cfg().metaMes || 0, h = new Date();
  if (!meta) return `<section class="panel"><h3>Meta del mes</h3><p class="meta" style="margin:0 0 12px">Pongan cuánto quieren vender por mes y acá ven cómo vienen.</p>
      <button class="boton sec chico" data-acc="m-meta">${icono("target", 18)} Poner una meta</button></section>`;
  const pct = Math.round((vendidoMes / meta) * 100), falta = meta - vendidoMes;
  const quedan = new Date(h.getFullYear(), h.getMonth() + 1, 0).getDate() - h.getDate() + 1;
  return `<section class="panel"><div class="panel-cab"><h3>Meta de ${MESES[h.getMonth()]}</h3><button class="enlace" data-acc="m-meta">Cambiar</button></div>
    <div class="meta-num">${pct}% <small>de ${plata(meta)}</small></div>
    <div class="barra gruesa ${falta <= 0 ? "lista" : ""}"><i style="width:${Math.min(100, pct)}%"></i></div>
    <div class="meta">${falta <= 0 ? `Meta cumplida${falta < 0 ? `, la pasaron por ${plata(-falta)}` : ""}.` : `Faltan <b style="color:var(--texto)">${plata(falta)}</b>. ${quedan === 1 ? "Hoy es el último día." : `Son ${plata(Math.ceil(falta / quedan / 100) * 100)} por día, contando hoy.`}`}</div></section>`;
}
function modalMeta() {
  abrirModal(`<h2>${icono("target", 22)} Meta del mes</h2>
    <p class="sub">Cuánto quieren vender por mes entre los 3. Queda igual todos los meses hasta que la cambien.</p>
    <label class="lbl" for="mt-monto">Monto en pesos</label>
    <input class="campo" id="mt-monto" inputmode="numeric" placeholder="Ej: 500000" value="${cfg().metaMes || ""}">
    <div style="height:14px"></div>
    <button class="boton" id="mt-ok">${icono("check", 20)} Guardar meta</button>
    ${cfg().metaMes ? `<button class="boton sec" id="mt-quitar">Quitar la meta</button>` : ""}
    <button class="boton sec" id="mt-cancelar">Cancelar</button>`);
  const guardar = (n, msg) => { E.db.guardarConfig({ metaMes: n }); cerrarModal(); toast(ok(msg)); };
  $("#mt-cancelar").onclick = cerrarModal;
  $("#mt-ok").onclick = () => { const n = numero($("#mt-monto").value); if (!(n > 0)) { toast("Escribí un monto"); return; } guardar(n, "Meta guardada para los 3"); };
  if ($("#mt-quitar")) $("#mt-quitar").onclick = () => guardar(0, "Meta quitada");
}

// Talles que se venden y están agotados o con la última unidad
function tallesPorAgotarse() {
  const hace30 = Date.now() - 30 * 864e5, vend = {};
  for (const v of E.ventas) if (v.ts >= hace30) { const k = v.productoId + "|" + v.talle; vend[k] = (vend[k] || 0) + v.cantidad; }
  const filas = [];
  for (const p of E.productos) for (const t of TALLES) {
    const stock = p.stock?.[t] || 0, n = vend[p.id + "|" + t] || 0;
    if (n && stock <= 1) filas.push({ p, t, stock, n });
  }
  return filas.sort((a, b) => b.n - a.n || a.stock - b.stock);
}
// Modelos con stock que no se venden hace 30 días o más. Se cuenta desde la última venta,
// o desde que se cargó el modelo; si es de los primeros, desde la primera venta registrada en la app.
const DIAS_PARADO = 30;
function sinMovimiento() {
  const inicio = primeraVenta(), ultima = {};
  if (!Number.isFinite(inicio)) return [];
  for (const v of E.ventas) ultima[v.productoId] = Math.max(ultima[v.productoId] || 0, v.ts);
  return E.productos.filter((p) => disponible(p) > 0)
    .map((p) => ({ p, vendida: !!ultima[p.id], dias: Math.floor((Date.now() - (ultima[p.id] || p.creado || inicio)) / 864e5) }))
    .filter((x) => x.dias >= DIAS_PARADO).sort((a, b) => b.dias - a.dias);
}

// ============================================================
//  VISTA: INICIO
// ============================================================
function vistaInicio() {
  const hoy = resumenPlata("hoy"), mes = resumenPlata("mes"), L = pendientesListas();
  const faltan = agruparPedidos(E.ventas.filter((v) => necesitaComprobante(v) && !tieneComprobante(v))).length;
  const cerrada = E.cierres.some((c) => enPeriodo(c, "hoy"));
  const efectivo = (hoy.porMedio["Efectivo"] || 0) - hoy.gastosEfectivo;
  const agot = tallesPorAgotarse(), parados = sinMovimiento(), primera = primeraVenta();
  const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  const mini = (p) => (p.foto ? `<img class="miniatura chica" src="${p.foto}" alt="">` : insignia(p.equipo, 38));
  const pend = (acc, ic, txt, n, detalle) => `<button class="renglon" data-acc="${acc}"><span class="mi-ico chico">${icono(ic, 18)}</span><span class="rg-txt"><b>${txt}</b><small>${detalle}</small></span><span class="rg-num ${n ? "falta" : ""}">${n}</span></button>`;
  const debe = L.cobrar.reduce((a, pe) => a + pe.saldo, 0);
  const avisoDesde = Number.isFinite(primera) && Date.now() - primera < DIAS_PARADO * 864e5;

  return `<div class="cab-vista"><div><h2>Hola${E.vendedor ? `, ${esc(E.vendedor)}` : ""}</h2><p class="sub">${fecha[0].toUpperCase() + fecha.slice(1)}</p></div>
      <button class="boton" data-tab="vender">${icono("shopping-cart", 20)} Nueva venta</button></div>
    <div class="kpis">
      <div class="kpi destacado"><div class="l">Vendido hoy</div><div class="v">${plata(hoy.vendido)}</div><div class="pie">${hoy.unidades ? plural(hoy.unidades, "camiseta") : "Todavía sin ventas"}</div></div>
      <div class="kpi destacado"><div class="l">Vendido este mes</div><div class="v">${plata(mes.vendido)}</div>${textoComparacion()}</div>
      <button class="kpi" data-acc="ve-cierre"><div class="l">Efectivo de hoy</div><div class="v">${plata(efectivo)}</div><div class="pie">${cerrada ? "Caja cerrada" : "Caja sin cerrar"}</div></button>
      <button class="kpi ${debe ? "alerta" : ""}" data-acc="m-pendientes"><div class="l">Les deben</div><div class="v">${plata(debe)}</div><div class="pie">${L.cobrar.length ? plural(L.cobrar.length, "reserva") : "Nada por cobrar"}</div></button>
    </div>
    <div class="paneles">
      <section class="panel"><div class="panel-cab"><h3>Ventas de los últimos 7 días</h3><button class="enlace" data-tab="reportes">Ver reportes</button></div>${graficoDias(7)}</section>
      ${panelMeta(mes.vendido)}
      <section class="panel"><h3>Pendientes</h3>
        ${pend("m-pendientes", "banknote", "Por cobrar", L.cobrar.length, debe ? `Les deben ${plata(debe)}` : "Nadie les debe")}
        ${pend("m-enviar", "truck", "Por enviar", L.enviar.length, L.enviar.length ? "Pedidos sin despachar" : "Todo despachado")}
        ${pend("m-comprobantes", "paperclip", "Sin comprobante", faltan, faltan ? "Ventas sin comprobante ni recibo" : "Todos cargados")}
      </section>
      <section class="panel"><div class="panel-cab"><h3>Talles por agotarse</h3>${agot.length ? `<button class="enlace" data-acc="m-reposicion">Armar pedido</button>` : ""}</div>
        ${agot.length ? agot.slice(0, 4).map((x) => `<button class="renglon" data-acc="s-editar" data-v="${x.p.id}">${mini(x.p)}<span class="rg-txt"><b>${esc(nombre(x.p))}</b><small>${esc(x.p.version)} · talle ${x.t} · ${plural(x.n, "vendida")} en 30 días</small></span><span class="rg-num ${x.stock > 0 ? "falta" : "cero"}">${x.stock > 0 ? "Queda 1" : "Agotado"}</span></button>`).join("")
          + (agot.length > 4 ? `<p class="meta" style="margin:8px 0 0">Y ${agot.length - 4} más.</p>` : "") : `<div class="meta">${Number.isFinite(primera) ? "Los talles que se vendieron este último mes tienen stock." : "Cuando haya ventas, acá aparecen los talles que se están por terminar."}</div>`}
      </section>
      <section class="panel completo"><h3>Camisetas sin movimiento</h3>
        ${parados.length ? `<p class="meta" style="margin:-6px 0 6px">Hace ${DIAS_PARADO} días o más que no se venden. Pueden servir para una oferta.</p>` + parados.slice(0, 6).map((x) => `<button class="renglon" data-acc="s-editar" data-v="${x.p.id}">${mini(x.p)}<span class="rg-txt"><b>${esc(nombre(x.p))}</b><small>${esc(x.p.version)} · ${plural(disponible(x.p), "unidad", "unidades")} · ${plata(x.p.precio)}</small></span><span class="rg-num">${x.dias} días</span></button>`).join("")
            + (parados.length > 6 ? `<p class="meta" style="margin:8px 0 0">Y ${parados.length - 6} más.</p>` : "")
          : `<div class="meta">${!Number.isFinite(primera) ? "Cuando haya ventas cargadas, acá aparece lo que no se vende." : avisoDesde ? `Las ventas están cargadas desde el ${diaMes(primera)}. Los primeros avisos pueden aparecer a partir del ${diaMes(primera + DIAS_PARADO * 864e5)}.` : `Todo lo que tiene stock se movió en los últimos ${DIAS_PARADO} días.`}</div>`}
      </section>
    </div>`;
}

// ============================================================
//  BUSCADOR (camisetas, clientes y ventas)
// ============================================================
const paraBuscar = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function modalBuscar(texto = "") {
  abrirModal(`<h2>${icono("search", 22)} Buscar</h2>
    <input class="campo" id="b-texto" type="search" autocomplete="off" placeholder="Camiseta, cliente o venta" aria-label="Buscar" value="${esc(texto)}">
    <div id="b-res" aria-live="polite"></div>`);
  const volver = () => modalBuscar(texto);
  const pintar = () => {
    const palabras = paraBuscar(texto).replace(/@/g, "").split(/\s+/).filter(Boolean);
    if (!palabras.length) { $("#b-res").innerHTML = `<p class="meta" style="margin:14px 0">Por ejemplo: “river tricolor”, el nombre de un cliente o “boca efectivo”.</p>`; return; }
    const coincide = (...campos) => { const t = paraBuscar(campos.join(" ")); return palabras.every((w) => t.includes(w)); };
    const ps = ordenarProductos(E.productos.filter((p) => coincide(p.equipo, p.modelo, p.version, p.titulo)));
    const cs = listaClientes().filter((c) => coincide(c.nombre, c.telefono));
    const vs = todosLosPedidos().filter((pe) => coincide(pe.cliente, pe.v0.vendedor, pe.v0.medioPago, ...pe.items.map((i) => `${i.producto} ${i.equipo} ${i.talle}`)));
    const grupo = (tit, l, max, f) => (l.length ? `<div class="res-titulo">${tit} (${l.length})</div>${l.slice(0, max).map(f).join("")}${l.length > max ? `<p class="meta" style="margin:4px 0">Y ${l.length - max} más. Escribí algo más para achicar la lista.</p>` : ""}` : "");
    $("#b-res").innerHTML = grupo("Camisetas", ps, 8, (p) => `<div class="renglon"><button class="res-principal" data-b="prod" data-v="${p.id}">${p.foto ? `<img class="miniatura chica" src="${p.foto}" alt="">` : insignia(p.equipo, 38)}<span class="rg-txt"><b>${esc(nombre(p))}</b><small>${esc(p.version)} · ${plata(p.precio)} · ${disponible(p) ? TALLES.filter((t) => p.stock?.[t] > 0).map((t) => `${t} ${p.stock[t]}`).join(", ") : "sin stock"}</small></span></button>${libreTotal(p) > 0 ? `<button class="chico-btn" data-b="vender" data-v="${p.id}">Vender</button>` : ""}</div>`)
      + grupo("Clientes", cs, 6, (c) => `<button class="renglon" data-b="cliente" data-v="${esc(c.clave)}"><span class="mi-ico chico">${icono("user", 18)}</span><span class="rg-txt"><b>${esc(c.nombre)}</b><small>${plural(c.pedidos.length, "compra")}${c.debe ? ` · debe ${plata(c.debe)}` : ""}</small></span><span class="rg-num">${plata(c.total)}</span></button>`)
      + grupo("Ventas", vs, 8, (pe) => `<button class="renglon" data-b="venta" data-v="${esc(pe.id)}"><span class="mi-ico chico">${icono("receipt", 18)}</span><span class="rg-txt"><b>${esc(pe.items.map((i) => `${i.producto} (${i.talle})`).join(", "))}</b><small>${fechaCorta(pe.ts)} · ${esc(pe.v0.medioPago)}${pe.cliente ? ` · ${esc(pe.cliente)}` : ""}</small></span><span class="rg-num">${plata(pe.total)}</span></button>`)
      || `<div class="vacio">No encontré nada con “${esc(texto)}”.</div>`;
  };
  $("#modal-caja").oninput = (ev) => { if (ev.target.id === "b-texto") { texto = ev.target.value; pintar(); } };
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-b]"); if (!b) return;
    const v = b.dataset.v;
    if (b.dataset.b === "prod") modalEditar(v, volver);
    if (b.dataset.b === "cliente") modalCliente(v, volver);
    if (b.dataset.b === "venta") verPedido(v, volver);
    if (b.dataset.b === "vender") {
      const p = prod(v); if (!p) return;
      cerrarModal(); E.tab = "vender"; E.cobrando = false; E.venta = { ...nuevaVenta(), equipo: p.equipo, productoId: p.id };
      render(); window.scrollTo(0, 0);
    }
  };
  pintar();
  $("#b-texto").focus();
}

function modalComprobantes(filtro = "faltan") {
  const pedidos = agruparPedidos(E.ventas).filter((pe) => (necesitaComprobante(pe.items[0]) && pe.pagado > 0) || tieneComprobante(pe.items[0]));
  const faltan = pedidos.filter((pe) => !tieneComprobante(pe.items[0]));
  const tienen = pedidos.filter((pe) => tieneComprobante(pe.items[0]));
  const lista = filtro === "faltan" ? faltan : tienen;
  abrirModal(`<h2>${icono("paperclip", 22)} Comprobantes</h2>
    <p class="sub">Todas las ventas cobradas. En efectivo alcanza con hacer el recibo desde la app. Tocá una para resolverla.</p>
    <div class="chips">
      <button class="chip ${filtro === "faltan" ? "activo" : ""}" data-k="faltan">Faltan (${faltan.length})</button>
      <button class="chip ${filtro === "tienen" ? "activo" : ""}" data-k="tienen">Cargados (${tienen.length})</button>
    </div>
    ${lista.length ? lista.map((pe) => { const v0 = pe.items[0]; return `<button class="tarjeta" data-k="ver" data-v="${esc(pe.id)}">
        <div class="fila"><div class="nombre" style="font-size:15px">${pe.items.length === 1 ? esc(v0.producto) : `Pedido · ${plural(unidades(pe.items), "camiseta")}`}</div><b>${plata(pe.total)}</b></div>
        <div class="meta">${fechaCorta(pe.ts)} · ${esc(v0.medioPago)}${v0.cliente ? ` · ${esc(v0.cliente)}` : ""} · ${esc(v0.vendedor)}</div>
        <div class="marcas">${marcaComprobante(v0, pe.pagado)}</div>
      </button>`; }).join("") : `<div class="vacio">${filtro === "faltan" ? "¡No falta ningún comprobante!" : "Todavía no hay comprobantes cargados."}</div>`}
    <button class="boton sec" data-k="cerrar" style="margin-top:10px">Cerrar</button>`);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-k]"); if (!b) return;
    const k = b.dataset.k;
    if (k === "cerrar") cerrarModal();
    else if (k === "faltan" || k === "tienen") modalComprobantes(k);
    else if (k === "ver") verPedido(b.dataset.v, () => modalComprobantes(filtro));
  };
}

// ============================================================
//  CLIENTES
// ============================================================
function listaClientes() {
  const m = new Map();
  for (const pe of todosLosPedidos()) {
    if (!pe.cliente) continue;
    const k = claveCliente(pe.cliente);
    const c = m.get(k) || { clave: k, nombre: pe.cliente, pedidos: [], total: 0, camisetas: 0, debe: 0, telefono: "", ultima: 0 };
    c.pedidos.push(pe); c.total += pe.total; c.camisetas += unidades(pe.items); c.debe += pe.saldo;
    if (!c.telefono && pe.telefono) c.telefono = pe.telefono;
    if (pe.ts > c.ultima) { c.ultima = pe.ts; c.nombre = pe.cliente; }
    m.set(k, c);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
function modalClientes(busca = "") {
  const todos = listaClientes();
  const lista = busca ? todos.filter((c) => c.clave.includes(claveCliente(busca))) : todos;
  abrirModal(`<h2>${icono("users", 22)} Clientes</h2>
    <p class="sub">Ordenados por lo que compraron. Se arma solo con el nombre o @ que ponen al cobrar.</p>
    <input class="campo" id="cl-busca" placeholder="Buscar cliente…" value="${esc(busca)}" style="margin-bottom:12px">
    <div id="cl-lista">${lista.length ? lista.map((c, i) => `<button class="tarjeta" data-cl="${esc(c.clave)}">
        <div class="fila"><div class="nombre" style="font-size:15px">${!busca && i < 3 ? ["🥇", "🥈", "🥉"][i] + " " : ""}${esc(c.nombre)}</div><b>${plata(c.total)}</b></div>
        <div class="meta">${plural(c.pedidos.length, "compra")} · ${plural(c.camisetas, "camiseta")} · última ${fechaCorta(c.ultima)}</div>
        ${c.debe ? `<span class="marca falta">${icono("banknote", 13)} Debe ${plata(c.debe)}</span>` : ""}
      </button>`).join("") : `<div class="vacio">${todos.length ? "No encontré ese cliente." : "Todavía no hay clientes. Aparecen cuando ponen el nombre o @ al cobrar."}</div>`}</div>
    <button class="boton sec" data-cl-cerrar="1" style="margin-top:10px">Cerrar</button>`);
  const inp = $("#cl-busca");
  inp.oninput = () => { const pos = inp.value; modalClientes(pos); const n = $("#cl-busca"); n.focus(); n.setSelectionRange(pos.length, pos.length); };
  $("#modal-caja").onclick = (ev) => {
    if (ev.target.closest("[data-cl-cerrar]")) { cerrarModal(); return; }
    const b = ev.target.closest("[data-cl]"); if (b) modalCliente(b.dataset.cl, () => modalClientes(busca));
  };
}
function modalCliente(clave, volver) {
  const c = listaClientes().find((x) => x.clave === clave);
  if (!c) { volver(); return; }
  const wa = linkWhatsApp(c.telefono);
  const equiposFav = sumarPor(c.pedidos.flatMap((pe) => pe.items), "equipo", "cantidad");
  const tallesFav = sumarPor(c.pedidos.flatMap((pe) => pe.items), "talle", "cantidad");
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || "—";
  abrirModal(`<button class="volver" data-c2="volver">${icono("chevron-left", 18)} Clientes</button>
    <h2>${esc(c.nombre)}</h2>
    <div class="kpis">
      <div class="kpi destacado"><div class="v">${plata(c.total)}</div><div class="l">Compró en total</div></div>
      <div class="kpi"><div class="v">${c.camisetas}</div><div class="l">${plural(c.pedidos.length, "compra")}</div></div>
    </div>
    <div class="resumen">
      <div class="fila"><span class="meta">Equipo que más compra</span><b>${esc(top(equiposFav))}</b></div>
      <div class="fila"><span class="meta">Talle</span><b>${esc(top(tallesFav))}</b></div>
      ${c.telefono ? `<div class="fila"><span class="meta">Teléfono</span><b>${esc(c.telefono)}</b></div>` : ""}
      ${c.debe ? `<div class="fila"><span class="meta">Debe</span><b style="color:var(--alerta)">${plata(c.debe)}</b></div>` : ""}
    </div>
    ${wa ? `<a class="boton sec" href="${wa}" target="_blank" rel="noopener" style="margin-bottom:10px">${icono("smartphone", 18)} Escribirle por WhatsApp</a>` : ""}
    <h3>Compras</h3>
    ${c.pedidos.map((pe) => `<button class="tarjeta" data-c2="ver" data-v="${esc(pe.id)}">
        <div class="fila"><div class="meta">${fechaCorta(pe.ts)}</div><b>${plata(pe.total)}</b></div>
        ${pe.items.map((i) => `<div style="font-size:14px">${i.cantidad > 1 ? i.cantidad + " × " : ""}${esc(i.producto)} <span class="meta">(${esc(i.talle)})</span></div>`).join("")}
        ${pe.saldo ? `<span class="marca falta">Debe ${plata(pe.saldo)}</span>` : ""}
      </button>`).join("")}`);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-c2]"); if (!b) return;
    if (b.dataset.c2 === "volver") volver();
    else verPedido(b.dataset.v, () => modalCliente(clave, volver));
  };
}

// ============================================================
//  REPOSICIÓN: qué pedirle al proveedor
// ============================================================
function modalReposicion() {
  const hace30 = Date.now() - 30 * 864e5;
  const vendidas30 = {}, vendidasTodo = {};
  for (const v of E.ventas) {
    const k = v.productoId + "|" + v.talle;
    vendidasTodo[k] = (vendidasTodo[k] || 0) + v.cantidad;
    if (v.ts >= hace30) vendidas30[k] = (vendidas30[k] || 0) + v.cantidad;
  }
  const filas = [];
  for (const p of ordenarProductos(E.productos)) for (const t of TALLES) {
    const k = p.id + "|" + t, stock = p.stock?.[t] || 0, v30 = vendidas30[k] || 0, vt = vendidasTodo[k] || 0;
    if (stock <= 1 && (vt > 0 || stock === 1)) filas.push({ k, p, t, stock, v30, vt, sel: stock <= 0 || v30 > 0, cant: Math.max(1, v30) });
  }
  filas.sort((a, b) => a.stock - b.stock || b.v30 - a.v30);
  const estado = new Map(filas.map((f) => [f.k, f]));
  const pintar = () => {
    abrirModal(`<h2>${icono("truck", 22)} Reposición</h2>
      <p class="sub">Talles agotados o con 1 sola unidad. Tildá lo que quieren pedir, ajustá la cantidad y copiá el pedido para el proveedor.</p>
      ${filas.length ? filas.map((f) => `<div class="tarjeta repo-fila ${f.sel ? "sel" : ""}">
          <button class="repo-check" data-r="sel" data-v="${f.k}" aria-label="Elegir">${f.sel ? icono("check", 18) : ""}</button>
          <div class="repo-txt"><div class="nombre" style="font-size:14px">${esc(nombre(f.p))}</div>
            <div class="meta">Talle <b>${f.t}</b> · ${f.stock <= 0 ? `<span style="color:var(--peligro)">agotado</span>` : "queda 1"} · vendidas en 30 días: ${f.v30}</div></div>
          <div class="stepper chico"><button data-r="menos" data-v="${f.k}">${icono("minus", 16)}</button><output>${f.cant}</output><button data-r="mas" data-v="${f.k}">${icono("plus", 16)}</button></div>
        </div>`).join("") : `<div class="vacio">¡Está todo con stock! No hay talles agotados ni con 1 sola unidad.</div>`}
      ${filas.length ? `<button class="boton" data-r="copiar" style="margin-top:10px">${icono("clipboard-copy", 20)} Copiar pedido (${filas.filter((f) => f.sel).reduce((a, f) => a + f.cant, 0)} camisetas)</button>` : ""}
      <button class="boton sec" data-r="cerrar">Cerrar</button>`);
    $("#modal-caja").onclick = (ev) => {
      const b = ev.target.closest("[data-r]"); if (!b) return;
      const f = estado.get(b.dataset.v), sc = $("#modal-caja").scrollTop;
      if (b.dataset.r === "cerrar") { cerrarModal(); return; }
      if (b.dataset.r === "copiar") {
        const sel = filas.filter((x) => x.sel);
        if (!sel.length) { toast("Tildá al menos uno"); return; }
        const porProd = new Map();
        for (const x of sel) { if (!porProd.has(x.p.id)) porProd.set(x.p.id, { p: x.p, t: [] }); porProd.get(x.p.id).t.push(`${x.t}: ${x.cant}`); }
        const txt = `PEDIDO · ES CÁBALA\n${new Date().toLocaleDateString("es-AR")}\n\n` +
          [...porProd.values()].map((x) => `${nombre(x.p)}\n  ${x.t.join("  ·  ")}`).join("\n\n") +
          `\n\nTotal: ${sel.reduce((a, x) => a + x.cant, 0)} camisetas`;
        copiarTexto(txt, "Pedido copiado, pegalo en WhatsApp");
        return;
      }
      if (!f) return;
      if (b.dataset.r === "sel") f.sel = !f.sel;
      if (b.dataset.r === "mas") { f.cant++; f.sel = true; }
      if (b.dataset.r === "menos") f.cant = Math.max(1, f.cant - 1);
      pintar(); $("#modal-caja").scrollTop = sc;
    };
  };
  pintar();
}

// ============================================================
//  EXPORTAR A EXCEL
// ============================================================
function cargarXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((res, rej) => {
    const sc = document.createElement("script");
    sc.src = "vendor/xlsx.mini.min.js";
    sc.onload = () => res(window.XLSX); sc.onerror = () => rej(new Error("No se pudo cargar"));
    document.head.appendChild(sc);
  });
}
function modalExcel() {
  let periodo = "mes";
  const pintar = () => {
    abrirModal(`<h2>${icono("file-spreadsheet", 22)} Exportar a Excel</h2>
      <p class="sub">Descarga una planilla con todo: resumen, ventas, pagos, gastos y stock. Sirve de respaldo y para hacer cuentas.</p>
      <div class="chips">${[["mes", "Este mes"], ["anterior", "Mes anterior"], ["todo", "Todo"]].map(([v, l]) => `<button class="chip ${periodo === v ? "activo" : ""}" data-x="${v}">${l}</button>`).join("")}</div>
      <button class="boton" id="x-ok">${icono("download", 20)} Descargar Excel</button>
      <p class="meta" style="margin-top:10px">En el celular se abre el menú para guardarlo en Archivos / Drive o mandarlo por WhatsApp.</p>`);
    document.querySelectorAll("#modal-caja [data-x]").forEach((b) => b.onclick = () => { periodo = b.dataset.x; pintar(); });
    $("#x-ok").onclick = async () => {
      try { toast("Armando el Excel…"); await exportarExcel(periodo); }
      catch (e) { console.error(e); toast("No se pudo armar el Excel"); }
    };
  };
  pintar();
}
async function exportarExcel(periodo) {
  const XLSX = await cargarXLSX();
  const h = new Date();
  const ini = periodo === "mes" ? new Date(h.getFullYear(), h.getMonth(), 1).getTime()
    : periodo === "anterior" ? new Date(h.getFullYear(), h.getMonth() - 1, 1).getTime() : 0;
  const fin = periodo === "anterior" ? new Date(h.getFullYear(), h.getMonth(), 1).getTime() : Infinity;
  const enP = (ts) => ts >= ini && ts < fin;
  const nombreP = periodo === "todo" ? "todo" : new Date(ini).toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  const f = (ts) => new Date(ts).toLocaleDateString("es-AR");
  const hr = (ts) => new Date(ts).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });

  const ventas = E.ventas.filter((v) => enP(v.ts)).sort((a, b) => a.ts - b.ts);
  const pedidos = agruparPedidos(ventas);
  const pagos = todosLosPagos().filter((p) => enP(p.ts)).sort((a, b) => a.ts - b.ts);
  const gastos = E.gastos.filter((g) => enP(g.ts)).sort((a, b) => a.ts - b.ts);
  const conCosto = ventas.filter((v) => costoDeVenta(v) > 0);
  const ganBruta = conCosto.reduce((a, v) => a + gananciaVenta(v), 0);
  const comisiones = pagos.reduce((a, p) => a + (p.comision || 0), 0);
  const totGastos = gastos.reduce((a, g) => a + g.monto, 0);
  const envios = pedidos.filter((pe) => pe.envio && !pe.envio.pagaCliente).reduce((a, pe) => a + (pe.envio.costo || 0), 0);
  const pedidoDe = new Map(todosLosPedidos().map((pe) => [pe.id, pe]));

  const resumen = [
    ["ES CÁBALA · Resumen", ""], ["Período", nombreP], ["Exportado", h.toLocaleString("es-AR")], ["", ""],
    ["Vendido", ventas.reduce((a, v) => a + v.total, 0)], ["Camisetas vendidas", ventas.reduce((a, v) => a + v.cantidad, 0)],
    ["Cobrado", pagos.reduce((a, p) => a + p.monto, 0)],
    ...MEDIOS_DE_PAGO.map((m) => [`  ${m}`, pagos.filter((p) => p.medio === m).reduce((a, p) => a + p.monto, 0)]),
    ["", ""], ["Ganancia de las camisetas", ganBruta], ["Comisiones Mercado Pago", -comisiones], ["Gastos", -totGastos],
    ["Envíos a cargo nuestro", -envios], ["GANANCIA NETA", ganBruta - comisiones - totGastos - envios], ["", ""],
    ["Les deben (reservas, a hoy)", todosLosPedidos().reduce((a, pe) => a + pe.saldo, 0)],
    ...(ventas.length - conCosto.length ? [["Ventas sin costo cargado (no entran en la ganancia)", ventas.length - conCosto.length]] : []),
  ];
  const hojaVentas = ventas.map((v) => {
    const pe = pedidoDe.get(v.pedidoId || v.id);
    return {
      Fecha: f(v.ts), Hora: hr(v.ts), Pedido: v.pedidoId || v.id, Producto: v.producto, Equipo: v.equipo, Talle: v.talle,
      Cantidad: v.cantidad, "Precio ideal": idealDeVenta(v), "Precio unit.": v.precioUnitario, Descuento: v.descuento || 0, Total: v.total,
      "Costo unit.": costoDeVenta(v) || "", Ganancia: gananciaVenta(v) ?? "", "Medio de pago": v.medioPago,
      Cliente: v.cliente || "", Vendió: v.vendedor, Entrega: pe?.tipo === "envio" ? "Envío" : "En mano",
      "Estado envío": pe?.envio ? ESTADOS_ENVIO[pe.envio.estado] || "" : "", "Saldo del pedido": pe?.saldo || 0,
      Comprobante: !v.comprobante ? "" : v.comprobantes?.length > 1 ? `Sí (${v.comprobantes.length})` : "Sí",
    };
  });
  const hojaPagos = pagos.map((p) => ({ Fecha: f(p.ts), Hora: hr(p.ts), Pedido: p.pedido.id, Cliente: p.pedido.cliente, "Medio de pago": p.medio,
    Monto: p.monto, "Comisión MP": p.comision || 0, Cobró: p.quien || "" }));
  const hojaGastos = gastos.map((g) => ({ Fecha: f(g.ts), Concepto: g.concepto, Tipo: g.categoria, "Medio de pago": g.medio, Monto: g.monto, Cargó: g.quien || "" }));
  const hojaStock = ordenarProductos(E.productos).map((p) => ({
    Equipo: p.equipo, Modelo: p.modelo, Versión: p.version, Título: nombre(p), ...Object.fromEntries(TALLES.map((t) => [t, p.stock?.[t] || 0])),
    Total: totalStock(p), Precio: p.precio, Costo: p.costo || "", "Valor de venta": disponible(p) * (p.precio || 0), Invertido: disponible(p) * (p.costo || 0),
  }));
  const hojaEnvios = pedidos.filter((pe) => pe.envio).map((pe) => ({ Fecha: f(pe.ts), Cliente: pe.cliente, Nombre: pe.envio.nombre, Teléfono: pe.telefono,
    Ciudad: pe.envio.ciudad, Dirección: pe.envio.direccion, Por: pe.envio.empresa, Seguimiento: pe.envio.seguimiento || "", Estado: ESTADOS_ENVIO[pe.envio.estado] || "",
    "Costo envío": pe.envio.costo || 0, "Lo paga": pe.envio.pagaCliente ? "Cliente" : "Nosotros", Total: pe.total, Saldo: pe.saldo }));

  const wb = XLSX.utils.book_new();
  const agregar = (nombreHoja, ws, anchos) => { if (anchos) ws["!cols"] = anchos.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, nombreHoja); };
  const auto = (filas) => filas.length ? Object.keys(filas[0]).map((k) => Math.min(40, Math.max(k.length, ...filas.map((r) => String(r[k] ?? "").length)) + 2)) : [20];
  agregar("Resumen", XLSX.utils.aoa_to_sheet(resumen), [44, 18]);
  agregar("Ventas", XLSX.utils.json_to_sheet(hojaVentas.length ? hojaVentas : [{ Info: "Sin ventas en el período" }]), auto(hojaVentas));
  agregar("Pagos", XLSX.utils.json_to_sheet(hojaPagos.length ? hojaPagos : [{ Info: "Sin pagos en el período" }]), auto(hojaPagos));
  agregar("Gastos", XLSX.utils.json_to_sheet(hojaGastos.length ? hojaGastos : [{ Info: "Sin gastos en el período" }]), auto(hojaGastos));
  if (hojaEnvios.length) agregar("Envíos", XLSX.utils.json_to_sheet(hojaEnvios), auto(hojaEnvios));
  agregar("Stock (hoy)", XLSX.utils.json_to_sheet(hojaStock), auto(hojaStock));

  const datos = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const nombreArchivo = `es-cabala-${periodo === "todo" ? "completo" : nombreP.replace(/\s+/g, "-").replace(/[^\w-]/g, "")}.xlsx`;
  const archivo = new File([datos], nombreArchivo, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] }) && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [archivo], title: nombreArchivo }); toast(ok("Excel listo")); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(archivo); a.download = nombreArchivo;
  document.body.appendChild(a); a.click(); a.remove();
  toast(ok("Excel descargado"));
}

function pintarTabs() {
  const tabs = [["inicio", "house", "Inicio"], ["vender", "shopping-cart", "Vender"], ["stock", "shirt", "Stock"], ["ventas", "receipt", "Ventas"], ["reportes", "chart-column", "Reportes"]];
  $("#tabs").innerHTML = tabs.map(([id, ic, txt]) => `<button data-tab="${id}" class="${E.tab === id ? "activo" : ""}">
    ${icono(ic, 22)}${txt}${id === "vender" && E.carrito.length ? `<i class="punto">${unidadesCarrito()}</i>` : ""}</button>`).join("");
}

// Menú de la izquierda. En la computadora está fijo; en el celular se abre con el botón de arriba.
function abrirMenu(si) {
  document.body.classList.toggle("menu-abierto", si);
  $("#btn-menu").setAttribute("aria-expanded", si);
  if (si) $("#lateral-cerrar").focus();
}
function pintarLateral() {
  const L = pendientesListas(), nPend = L.cobrar.length + L.enviar.length;
  const faltan = agruparPedidos(E.ventas.filter((v) => necesitaComprobante(v) && !tieneComprobante(v))).length;
  const tab = (id, ic, txt, n = 0) => `<button data-tab="${id}" class="${E.tab === id ? "activo" : ""}" ${E.tab === id ? 'aria-current="page"' : ""}>${icono(ic, 19)}<span>${txt}</span>${n ? `<i>${n}</i>` : ""}</button>`;
  const acc = (id, ic, txt, n = 0) => `<button data-acc="${id}">${icono(ic, 19)}<span>${txt}</span>${n ? `<i class="falta">${n}</i>` : ""}</button>`;
  $("#lateral-menu").innerHTML = `
    ${tab("inicio", "house", "Inicio")}${tab("vender", "shopping-cart", "Vender", unidadesCarrito())}${tab("stock", "shirt", "Stock")}${tab("ventas", "receipt", "Ventas")}${tab("reportes", "chart-column", "Reportes")}
    <h4>Ventas y caja</h4>
    ${acc("m-pendientes", "list-checks", "Pendientes", nPend)}${acc("m-comprobantes", "paperclip", "Comprobantes", faltan)}${acc("ve-cierre", "lock", "Cierre de caja")}${acc("m-clientes", "users", "Clientes")}
    <h4>Plata</h4>
    ${acc("m-gastos", "hand-coins", "Gastos")}${tab("costos", "coins", "Costos y ganancias")}${acc("m-excel", "file-spreadsheet", "Exportar a Excel")}
    <h4>Mercadería</h4>
    ${acc("s-ingreso", "package", "Ingresar mercadería")}${acc("m-reposicion", "truck", "Reposición")}`;
  $("#lateral-pie").innerHTML = `<button data-acc="m-ajustes">${icono("settings", 19)}<span>Ajustes${E.vendedor ? `<small>${esc(E.vendedor)}</small>` : ""}</span></button>`;
}

function render() {
  document.body.classList.toggle("con-menu", E.cargado);
  if (!E.cargado) { $("#vista").innerHTML = `<div class="vacio">Cargando…</div>`; return; }
  $("#tabs").style.display = "";
  pintarTabs();
  pintarLateral();
  const vistas = { inicio: vistaInicio, vender: vistaVender, stock: vistaStock, ventas: vistaVentas, reportes: vistaReportes, costos: vistaCostos };
  $("#vista").innerHTML = vistas[E.tab]();
  pintarBarraCarrito();
  pintarEstado();
}

document.addEventListener("click", (ev) => {
  if (ev.target.closest("#btn-menu")) { abrirMenu(true); return; }
  if (ev.target.closest("#velo, #lateral-cerrar")) { abrirMenu(false); return; }
  if (ev.target.closest("#lateral button")) abrirMenu(false);
  const tab = ev.target.closest("[data-tab]");
  if (tab) { E.tab = tab.dataset.tab; if (E.tab !== "vender") E.cobrando = false; render(); window.scrollTo(0, 0); return; }

  const el = ev.target.closest("[data-acc]");
  if (!el || el.disabled) return;
  const v = el.dataset.v, V = E.venta;
  let arriba = false;
  switch (el.dataset.acc) {
    case "v-img-equipo":
      elegirImagen((url) => { E.db.guardarEquipo(slug(v), { nombre: v, imagen: url }); toast(ok("Imagen guardada")); }, { salida: 500 });
      return;
    case "v-equipo": V.equipo = v; arriba = true; break;
    case "v-producto": V.productoId = v; V.talle = null; V.cantidad = 1; V.precio = null; arriba = true; break;
    case "v-atras":
      if (V.productoId) { V.productoId = null; V.talle = null; V.precio = null; }
      else V.equipo = null;
      arriba = true; break;
    case "v-talle": V.talle = v; V.cantidad = 1; break;
    case "v-menos": V.cantidad = Math.max(1, V.cantidad - 1); break;
    case "v-mas": V.cantidad += 1; break;
    case "v-agregar-seguir":
      if (agregarAlCarrito()) toast(ok("Agregada al carrito"));
      arriba = true; break;
    case "v-agregar-cobrar":
      if (agregarAlCarrito()) E.cobrando = true;
      arriba = true; break;
    case "ir-cobrar": E.cobrando = true; arriba = true; break;
    case "c-volver": E.cobrando = false; arriba = true; break;
    case "c-quitar": E.carrito = E.carrito.filter((i) => i.key !== v); break;
    case "c-tipodesc": E.cobro.tipoDesc = v; E.cobro.valorDesc = ""; E.cobro.descAuto = false; break;
    case "c-medio": {
      const C = E.cobro, c = cfg();
      C.medio = v;
      const pct = v === "Efectivo" ? c.descEfectivo : v === "Transferencia" ? c.descTransferencia : 0;
      if (C.tipoDesc === "ninguno" || C.descAuto) {
        if (pct > 0) { C.tipoDesc = "pct"; C.valorDesc = String(pct); C.descAuto = true; }
        else if (C.descAuto) { C.tipoDesc = "ninguno"; C.valorDesc = ""; C.descAuto = false; }
      }
      break;
    }
    case "c-entrega": E.cobro.entrega = v; break;
    case "c-pago": E.cobro.pago = v; break;
    case "c-pagaenvio": E.cobro.envio.pagaCliente = v === "1"; break;
    case "c-comp": elegirComprobante((img) => { E.cobro.comprobante = img; render(); }); return;
    case "c-quitar-comp": E.cobro.comprobante = null; break;
    case "c-ver-comp": verImagenGrande(E.cobro.comprobante); return;
    case "s-valor": E.verValor = !E.verValor; break;
    case "m-comprobantes": modalComprobantes(); return;
    case "m-gastos": modalGastos(); return;
    case "m-clientes": modalClientes(); return;
    case "m-reposicion": modalReposicion(); return;
    case "m-excel": modalExcel(); return;
    case "m-pendientes": modalPendientes(pendientesListas().cobrar.length ? "cobrar" : "enviar"); return;
    case "m-valor": modalValorStock(); return;
    case "m-ajustes": modalAjustes(); return;
    case "m-buscar": modalBuscar(); return;
    case "m-meta": modalMeta(); return;
    case "m-enviar": modalPendientes("enviar"); return;
    case "c-confirmar": confirmarCobro(); return;
    case "c-vaciar": E.carrito = []; E.cobrando = false; E.cobro = nuevoCobro(); toast("Carrito vacío"); arriba = true; break;
    case "s-filtro": E.filtroStock = v; break;
    case "s-editar": modalEditar(v); return;
    case "s-equipo": modalEquipo(v); return;
    case "s-ingreso": modalIngreso(); return;
    case "s-ordenar": modalOrdenar(); return;
    case "s-nombres": modalNombres(); return;
    case "s-costos": E.tab = "costos"; render(); window.scrollTo(0, 0); return;
    case "s-costos-cargar": modalCostos(); return;
    case "co-ver": modalCuentaModelo(v); return;
    case "co-cuadro": modalCuadro(v); return;
    case "s-copiar": copiarTexto(textoStock(), "Lista copiada, pegala en WhatsApp"); return;
    case "ve-periodo": E.periodoVentas = v; break;
    case "ve-ver": verPedido(v); return;
    case "ve-cierre": modalCierre(); return;
    case "r-periodo": E.periodoReportes = v; break;
    default: return;
  }
  render();
  if (arriba) window.scrollTo(0, 0);
});

// Campos que se escriben (no repintan todo, para no perder el foco)
document.addEventListener("input", (ev) => {
  const id = ev.target.id;
  if (["e-precio", "e-costo"].includes(id)) actualizarGanEdit();
  if (["i-precio", "i-costo"].includes(id)) {
    const g = $("#i-gan"); if (g) g.innerHTML = textoGanancia(numero($("#i-precio").value), numero($("#i-costo").value));
  }
  if (id === "c-cliente") E.cobro.cliente = ev.target.value;
  if (id === "c-desc") { E.cobro.valorDesc = ev.target.value; E.cobro.descAuto = false; actualizarTotalesCobro(); }
  if (id === "c-sena") { E.cobro.sena = ev.target.value; actualizarTotalesCobro(); }
  if (ev.target.dataset?.cobro) {
    const [a, b] = ev.target.dataset.cobro.split(".");
    if (b) E.cobro[a][b] = ev.target.value; else E.cobro[a] = ev.target.value;
  }
  if (id === "c-cliente" && !E.cobro.telefono) {
    const pe = nombresClientes().find((x) => claveCliente(x.cliente) === claveCliente(ev.target.value));
    if (pe?.telefono) { E.cobro.telefono = pe.telefono; const t = document.querySelector('[data-cobro="telefono"]'); if (t) t.value = pe.telefono; }
  }
  if (id === "v-precio") {
    const V = E.venta, n = numero(ev.target.value);
    V.precio = Number.isFinite(n) ? n : 0;
    const t = $("#v-total"); if (t) t.textContent = plata(V.precio * V.cantidad);
    const p = prod(V.productoId);
    const ok2 = p && V.talle && V.precio > 0 && V.cantidad <= libre(p, V.talle);
    document.querySelectorAll('[data-acc="v-agregar-cobrar"],[data-acc="v-agregar-seguir"]').forEach((b) => (b.disabled = !ok2));
  }
});

$("#modal").addEventListener("click", (ev) => { if (ev.target.closest(".cerrar-x, .cerrar-abajo")) cerrarModal(); });
$("#btn-menu").innerHTML = icono("menu", 24);
$("#btn-buscar").innerHTML = icono("search", 22);
$("#lateral-cerrar").innerHTML = icono("x", 20);
$("#lateral-buscar").innerHTML = `${icono("search", 18)}<span>Buscar</span>`;
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") abrirMenu(false); });
// Deslizar el menú hacia la izquierda para cerrarlo
(function () {
  const m = $("#lateral"); let x0 = null, y0 = 0;
  m.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  m.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (dx < -60 && Math.abs(dx) > Math.abs(dy)) abrirMenu(false);
  });
})();

function recibirDatos({ productos, ventas, equipos: eqs, cierres, pedidos, gastos, config, pendientes }) {
  E.productos = productos || []; E.ventas = ventas || []; E.equipos = eqs || []; E.cierres = cierres || [];
  E.pedidosMeta = pedidos || []; E.gastos = gastos || [];
  E.config = (config || []).find((c) => c.id === "general") || {};
  E.pendientes = pendientes;
  // saca del carrito lo que ya no existe
  E.carrito = E.carrito.filter((i) => prod(i.productoId));
  const primera = !E.cargado;
  E.cargado = true;
  // Si estoy escribiendo en un campo de la pantalla, no repinto (para no perder lo escrito)
  const activo = document.activeElement;
  if (!primera && activo && (["v-precio", "c-cliente", "c-desc", "c-sena"].includes(activo.id) || activo.dataset?.cobro)) { pintarEstado(); return; }
  render();
  if (primera) pedirNombreSiFalta();
}

// ============================================================
//  ARRANQUE
// ============================================================
async function arrancar() {
  render();
  if (firebaseConfig.apiKey) {
    try {
      const { crearDbFirebase } = await import("./db-firebase.js");
      E.db = crearDbFirebase(firebaseConfig);
    } catch (e) {
      console.error(e);
      $("#vista").innerHTML = `<div class="vacio">No se pudo iniciar Firebase. Revisá firebase-config.js.<br><small>${esc(e.message)}</small></div>`;
      return;
    }
    E.db.alCambiarUsuario(async (usuario) => {
      if (!usuario) { E.cargado = false; vistaLogin(); pintarEstado(); return; }
      E.cargado = false; render();
      await E.db.iniciar(recibirDatos);
    });
  } else {
    E.db = crearDbLocal();
    await E.db.iniciar(recibirDatos);
  }
}
arrancar();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW:", e)));
}

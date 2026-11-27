import { TALLES, MEDIOS_DE_PAGO } from "./datos.js";
import { firebaseConfig } from "./firebase-config.js";
import { crearDbLocal } from "./db-local.js";

// ============================================================
//  ESTADO
// ============================================================
const E = {
  db: null,
  productos: [],
  ventas: [],
  pendientes: false,
  cargado: false,
  tab: "vender",
  venta: nuevaVenta(),
  filtroStock: "Todos",
  periodoVentas: "hoy",
  periodoReportes: "hoy",
  vendedor: leerLocal("escabala_vendedor") || "",
};

function nuevaVenta() {
  return { equipo: null, productoId: null, talle: null, cantidad: 1, precio: null, medio: null, cliente: "" };
}

// ============================================================
//  AYUDAS
// ============================================================
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plata = (n) => "$" + Math.round(n || 0).toLocaleString("es-AR");
const totalStock = (p) => TALLES.reduce((a, t) => a + (p.stock?.[t] || 0), 0);
const disponible = (p) => TALLES.reduce((a, t) => a + Math.max(0, p.stock?.[t] || 0), 0);
// Título automático, con el mismo formato de la lista: "Boca TITULAR G5 IMPORTADA"
const tituloAuto = (eq, mo, ve) => `${eq} ${(mo || "").toUpperCase()} ${(ve || "").toUpperCase()}`.replace(/\s+/g, " ").trim();
// Si le pusieron un título propio se usa ese; si no, el automático
const nombre = (p) => (p.titulo && p.titulo.trim()) || tituloAuto(p.equipo, p.modelo, p.version);
const tieneNegativo = (p) => TALLES.some((t) => (p.stock?.[t] || 0) < 0);
// ---- Costos y ganancia ----
const pctSobreCosto = (precio, costo) => (costo > 0 ? Math.round(((precio - costo) / costo) * 100) : null);
const fmtPct = (n) => `${n >= 0 ? "+" : ""}${n}%`;
const redondearMil = (n) => Math.ceil(n / 1000) * 1000;
function textoGanancia(precio, costo) {
  if (!(costo > 0)) return "Sin costo cargado";
  if (!(precio > 0)) return "";
  const g = precio - costo, pct = pctSobreCosto(precio, costo);
  if (g < 0) return `<span style="color:var(--peligro)">⚠ Perdés ${plata(-g)} por camiseta (${pct}%)</span>`;
  return `Ganás <b style="color:var(--acento)">${plata(g)}</b> por camiseta · <b>+${pct}%</b> sobre el costo`;
}
const prod = (id) => E.productos.find((p) => p.id === id);
const numero = (txt) => parseInt(String(txt).replace(/[^\d]/g, ""), 10);

function leerLocal(k) { try { return localStorage.getItem(k); } catch { return null; } }
function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch {} }

function ordenarProductos(lista) {
  const ordenEq = [];
  for (const p of lista) if (!ordenEq.includes(p.equipo)) ordenEq.push(p.equipo);
  return [...lista].sort((a, b) =>
    (a.orden ?? 999) - (b.orden ?? 999) || ordenEq.indexOf(a.equipo) - ordenEq.indexOf(b.equipo) ||
    nombre(a).localeCompare(nombre(b)));
}
function equipos(lista = E.productos) {
  const r = [];
  for (const p of ordenarProductos(lista)) if (!r.includes(p.equipo)) r.push(p.equipo);
  return r;
}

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
  const hora = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  return hoy ? `Hoy ${hora}` : `${d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })} ${hora}`;
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.remove("oculto");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("oculto"), 2600);
}

function abrirModal(html) {
  $("#modal-caja").innerHTML = html;
  $("#modal").classList.remove("oculto");
}
function cerrarModal() { $("#modal").classList.add("oculto"); $("#modal-caja").innerHTML = ""; $("#modal-caja").onclick = null; }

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

// ============================================================
//  ESTADO DE CONEXIÓN
// ============================================================
function pintarEstado() {
  const el = $("#estado");
  const online = navigator.onLine;
  if (E.db?.modo === "local") { el.className = "estado"; el.textContent = "Modo prueba"; return; }
  if (!online) { el.className = "estado off"; el.textContent = E.pendientes ? "Sin señal · por subir" : "Sin señal"; return; }
  if (E.pendientes) { el.className = "estado off"; el.textContent = "Subiendo…"; return; }
  el.className = "estado ok"; el.textContent = "✓ Sincronizado";
}
window.addEventListener("online", pintarEstado);
window.addEventListener("offline", pintarEstado);

// ============================================================
//  VISTA: VENDER
// ============================================================
function vistaVender() {
  const V = E.venta;
  if (!E.productos.length) return `<div class="vacio">No hay productos cargados.<br>Andá a ⚙ Ajustes para cargar el stock inicial.</div>`;

  // Paso 1: equipo
  if (!V.equipo) {
    return `<h2>Nueva venta</h2><p class="sub">¿De qué equipo es la camiseta?</p>
      <div class="grilla ancha">
        ${equipos().map((eq) => {
          const n = E.productos.filter((p) => p.equipo === eq).reduce((a, p) => a + disponible(p), 0);
          return `<button class="opcion" data-acc="v-equipo" data-v="${esc(eq)}" ${n ? "" : "disabled"}>${esc(eq)}<small>${n} en stock</small></button>`;
        }).join("")}
      </div>`;
  }

  // Paso 2: modelo
  if (!V.productoId) {
    const lista = ordenarProductos(E.productos.filter((p) => p.equipo === V.equipo));
    return `<button class="volver" data-acc="v-atras">‹ Equipos</button>
      <h2>${esc(V.equipo)}</h2><p class="sub">Elegí el modelo</p>
      ${lista.map((p) => tarjetaProducto(p, "v-producto", disponible(p) === 0)).join("")}`;
  }

  // Paso 3: talle, cantidad, precio, pago
  const p = prod(V.productoId);
  if (!p) { E.venta = nuevaVenta(); return vistaVender(); }
  const max = V.talle ? Math.max(0, p.stock[V.talle] || 0) : 0;
  if (V.cantidad > max && max > 0) V.cantidad = max;
  const precio = V.precio ?? p.precio;
  const total = precio * V.cantidad;
  const listo = V.talle && V.medio && V.cantidad >= 1 && V.cantidad <= max && precio > 0;

  return `<button class="volver" data-acc="v-atras">‹ Modelos de ${esc(p.equipo)}</button>
    <h2>${p.titulo ? esc(p.titulo) : `${esc(p.modelo)} <span class="version">${esc(p.version)}</span>`}</h2>
    <p class="sub">${esc(p.equipo)} · Precio de lista ${plata(p.precio)}</p>

    <div class="paso"><div class="paso-t">Talle</div>
      <div class="grilla">
        ${TALLES.map((t) => {
          const n = p.stock[t] || 0;
          return `<button class="opcion ${V.talle === t ? "activo" : ""}" data-acc="v-talle" data-v="${t}" ${n > 0 ? "" : "disabled"}>${t}<small>${n > 0 ? `quedan ${n}` : "—"}</small></button>`;
        }).join("")}
      </div></div>

    <div class="paso"><div class="paso-t">Cantidad</div>
      <div class="stepper">
        <button data-acc="v-menos" ${V.cantidad <= 1 ? "disabled" : ""}>−</button>
        <output>${V.cantidad}</output>
        <button data-acc="v-mas" ${!V.talle || V.cantidad >= max ? "disabled" : ""}>+</button>
      </div></div>

    <div class="paso"><div class="paso-t">Precio por unidad</div>
      <input class="campo" id="v-precio" inputmode="numeric" value="${precio}" aria-label="Precio por unidad">
    </div>

    <div class="paso"><div class="paso-t">Medio de pago</div>
      <div class="grilla ancha">
        ${MEDIOS_DE_PAGO.map((m) => `<button class="opcion ${V.medio === m ? "activo" : ""}" data-acc="v-medio" data-v="${esc(m)}">${esc(m)}</button>`).join("")}
      </div></div>

    <div class="paso"><div class="paso-t">Cliente (opcional)</div>
      <input class="campo" id="v-cliente" placeholder="Nombre o @instagram" value="${esc(V.cliente)}">
    </div>

    <div class="resumen">
      <div class="meta">Total a cobrar</div>
      <div class="grande" id="v-total">${plata(total)}</div>
    </div>
    <button class="boton" data-acc="v-confirmar" ${listo ? "" : "disabled"}>Confirmar venta</button>`;
}

function tarjetaProducto(p, accion, apagado = false) {
  const tot = totalStock(p);
  return `<button class="tarjeta ${apagado ? "agotado" : ""}" data-acc="${accion}" data-v="${p.id}" ${apagado && accion === "v-producto" ? "disabled" : ""}>
    <div class="fila"><div><div class="nombre">${esc(p.titulo || p.modelo)}</div><div class="version">${esc(p.titulo ? `${p.modelo} · ${p.version}` : p.version)}</div></div>
      <div class="precio">${plata(p.precio)}</div></div>
    <div class="talles">
      ${TALLES.map((t) => {
        const n = p.stock?.[t] || 0;
        return `<span class="t ${n > 0 ? "hay" : ""} ${n < 0 ? "neg" : ""}">${t} <b>${n}</b></span>`;
      }).join("")}
    </div>
    <div class="total-mini">${tot > 0 ? `Stock: ${tot}` : tot < 0 ? "⚠ Stock negativo, revisar" : "Sin stock"}</div>
  </button>`;
}

function confirmarVenta() {
  const V = E.venta, p = prod(V.productoId);
  if (!p || !V.talle || !V.medio) return;
  const precio = V.precio ?? p.precio;
  E.db.registrarVenta({
    ts: Date.now(),
    fecha: new Date().toISOString(),
    productoId: p.id,
    producto: nombre(p),
    equipo: p.equipo,
    talle: V.talle,
    cantidad: V.cantidad,
    precioUnitario: precio,
    costoUnitario: p.costo || 0,
    total: precio * V.cantidad,
    medioPago: V.medio,
    cliente: V.cliente.trim(),
    vendedor: E.vendedor || "Sin nombre",
  });
  toast(`✅ Venta registrada · ${plata(precio * V.cantidad)}`);
  E.venta = nuevaVenta();
  render();
}

// ============================================================
//  VISTA: STOCK
// ============================================================
function vistaStock() {
  const negativos = E.productos.filter(tieneNegativo);
  const lista = ordenarProductos(E.filtroStock === "Todos" ? E.productos : E.productos.filter((p) => p.equipo === E.filtroStock));
  const totalU = E.productos.reduce((a, p) => a + disponible(p), 0);
  const valor = E.productos.reduce((a, p) => a + disponible(p) * (p.precio || 0), 0);

  let html = `<h2>Stock</h2><p class="sub">${totalU} camisetas · valen ${plata(valor)} a precio de lista</p>
    <button class="boton" style="margin-bottom:16px" data-acc="s-ingreso">📦 Ingresar mercadería</button>`;
  if (negativos.length) html += `<div class="aviso">⚠ Stock negativo (se vendió algo que ya no estaba, seguramente sin señal): <b>${negativos.map((p) => esc(nombre(p))).join(", ")}</b>. Tocá el modelo para corregirlo.</div>`;
  html += `<div class="chips">${["Todos", ...equipos()].map((eq) =>
    `<button class="chip ${E.filtroStock === eq ? "activo" : ""}" data-acc="s-filtro" data-v="${esc(eq)}">${esc(eq)}</button>`).join("")}</div>`;

  if (!lista.length) html += `<div class="vacio">No hay productos.</div>`;
  let eqActual = null;
  for (const p of lista) {
    if (p.equipo !== eqActual) { eqActual = p.equipo; html += `<h3>${esc(eqActual)}</h3>`; }
    html += tarjetaProducto(p, "s-editar", totalStock(p) === 0);
  }
  html += `<div class="botones-fila" style="margin-top:18px">
      <button class="boton sec" data-acc="s-costos">💰 Costos y ganancia</button>
      <button class="boton sec" data-acc="s-nombres">✏️ Editar nombres</button>
    </div>
    <button class="boton sec" style="margin-top:10px" data-acc="s-copiar">📋 Copiar lista para WhatsApp</button>`;
  return html;
}

function modalEditar(id) {
  const p = prod(id); if (!p) return;
  const cambios = Object.fromEntries(TALLES.map((t) => [t, 0]));
  const pintar = () => {
    abrirModal(`
      <h2>${esc(nombre(p))}</h2>
      <p class="sub">Sumá lo que llegó o corregí el stock con − y +</p>
      ${TALLES.map((t) => {
        const actual = p.stock?.[t] || 0, nuevo = actual + cambios[t];
        return `<div class="ajuste-fila"><div><b>${t}</b> <span class="meta">${cambios[t] ? `${actual} → ` : ""}</span></div>
          <div class="stepper">
            <button data-t="${t}" data-d="-1" ${nuevo <= 0 ? "disabled" : ""}>−</button>
            <output style="${cambios[t] ? "color:var(--acento)" : ""}">${nuevo}</output>
            <button data-t="${t}" data-d="1">+</button>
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
        <button class="chip" id="e-calc" style="flex:1">Calcular precio</button>
      </div>
      <label class="lbl">Equipo</label><input class="campo" id="e-equipo" value="${esc(p.equipo)}">
      <label class="lbl">Modelo</label><input class="campo" id="e-modelo" value="${esc(p.modelo)}">
      <label class="lbl">Versión</label><input class="campo" id="e-version" value="${esc(p.version)}">
      <div style="height:16px"></div>
      <button class="boton" id="e-guardar">Guardar</button>
      <button class="boton sec" id="e-cancelar">Cancelar</button>
      <button class="boton peligro" id="e-borrar">Eliminar este modelo</button>`);
    document.querySelectorAll("#modal-caja .stepper button").forEach((b) => b.onclick = () => {
      // guardo lo escrito antes de repintar
      const pr = $("#e-precio").value, mo = $("#e-modelo").value, ve = $("#e-version").value, ti = $("#e-titulo").value, eq = $("#e-equipo").value, co = $("#e-costo").value, pc = $("#e-pct").value;
      cambios[b.dataset.t] += Number(b.dataset.d);
      pintar();
      $("#e-precio").value = pr; $("#e-modelo").value = mo; $("#e-version").value = ve; $("#e-titulo").value = ti; $("#e-equipo").value = eq; $("#e-costo").value = co; $("#e-pct").value = pc; actualizarGanEdit();
    });
    $("#e-cancelar").onclick = cerrarModal;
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
      if (!precio || !modelo) { toast("Revisá el precio y el modelo"); return; }
      const datos = {};
      if (precio !== p.precio) datos.precio = precio;
      const costo = numero($("#e-costo").value) || 0;
      if (costo !== (p.costo || 0)) datos.costo = costo;
      if (modelo !== p.modelo) datos.modelo = modelo;
      if (equipo && equipo !== p.equipo) datos.equipo = equipo;
      if (version !== p.version) datos.version = version;
      const ti = $("#e-titulo").value.trim();
      const nuevoTitulo = ti && ti !== tituloAuto(equipo || p.equipo, modelo, version) ? ti : "";
      if (nuevoTitulo !== (p.titulo || "")) datos.titulo = nuevoTitulo;
      if (Object.keys(datos).length) E.db.editarProducto(p.id, datos);
      if (Object.values(cambios).some(Boolean)) E.db.ajustarStock(p.id, cambios);
      cerrarModal(); toast("✅ Guardado");
    };
    $("#e-borrar").onclick = async () => {
      if (await confirmar("¿Eliminar modelo?", `Se borra <b>${esc(nombre(p))}</b> de la lista. Las ventas ya hechas no se borran.`, "Eliminar", true)) {
        E.db.eliminarProducto(p.id); toast("Modelo eliminado");
      }
    };
  };
  pintar();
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
    if (I.productoId) { const p = prod(I.productoId); return p ? `${p.equipo} ${p.modelo} ${p.version}` : ""; }
    return I.titulo.trim() || tituloAuto(I.equipo, I.modelo, I.version);
  };
  const cap = (s) => s.trim().replace(/\s+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  const atras = (destino) => `<button class="volver" data-i="atras" data-v="${destino}">‹ Atrás</button>`;
  const pasos = { tipo: 1, equipo: 2, modelo: 3, datos: 3, total: 4, talles: 5, confirmar: 6 };
  const encabezado = (txt) => `<div class="meta" style="margin-bottom:6px">Paso ${pasos[I.paso]} de 6</div><h2>${txt}</h2>`;

  function pintar() {
    let h = "";
    if (I.paso === "tipo") {
      h = encabezado("📦 Ingresar mercadería") + `<p class="sub">¿Qué llegó?</p>
        <button class="tarjeta" data-i="tipo" data-v="existente"><div class="nombre">Más unidades de un modelo que ya tengo</div><div class="version">Ej: llegaron más River Tricolor</div></button>
        <button class="tarjeta" data-i="tipo" data-v="nuevo"><div class="nombre">Un modelo nuevo</div><div class="version">Ej: Racing Titular, Argentina Retro…</div></button>
        <button class="boton sec" data-i="cerrar" style="margin-top:8px">Cancelar</button>`;
    }
    else if (I.paso === "equipo") {
      const eqs = equipos();
      h = atras("tipo") + encabezado("¿De qué equipo?") + `
        <div class="grilla ancha">${eqs.map((e) => `<button class="opcion" data-i="equipo" data-v="${esc(e)}">${esc(e)}</button>`).join("")}</div>
        ${I.nuevo ? `<label class="lbl">¿Otro equipo?</label>
          <input class="campo" id="i-otro" placeholder="Ej: Racing, Independiente, Real Madrid…">
          <div style="height:10px"></div><button class="boton sec" data-i="otro">Seguir con este equipo</button>` : ""}`;
    }
    else if (I.paso === "modelo") {
      const lista = ordenarProductos(E.productos.filter((p) => p.equipo === I.equipo));
      h = atras("equipo") + encabezado(`¿Qué modelo de ${esc(I.equipo)}?`) +
        lista.map((p) => `<button class="tarjeta" data-i="modelo" data-v="${p.id}">
          <div class="fila"><div><div class="nombre">${esc(p.titulo || p.modelo)}</div><div class="version">${esc(p.titulo ? `${p.modelo} · ${p.version}` : p.version)}</div></div><div class="precio">${plata(p.precio)}</div></div>
          <div class="total-mini">Hoy hay ${disponible(p)}</div></button>`).join("");
    }
    else if (I.paso === "datos") {
      h = atras("equipo") + encabezado(`Modelo nuevo de ${esc(I.equipo)}`) + `
        <label class="lbl">Modelo</label><input class="campo" id="i-modelo" placeholder="Titular, Suplente, Retro…" value="${esc(I.modelo)}">
        <label class="lbl">Versión</label><input class="campo" id="i-version" placeholder="G5 Importada / C. Nacional" value="${esc(I.version)}">
        <div class="grilla ancha" style="margin-top:8px">
          ${[...new Set(["G5 Importada", "C. Nacional", ...E.productos.map((p) => p.version).filter(Boolean)])].slice(0, 6).map((v) => `<button class="opcion" data-i="version" data-v="${esc(v)}">${esc(v)}</button>`).join("")}
        </div>
        <label class="lbl">Precio de venta</label><input class="campo" id="i-precio" inputmode="numeric" placeholder="45000" value="${esc(I.precio)}">
        <label class="lbl">Costo (opcional: lo que pagaron por cada una)</label>
        <input class="campo" id="i-costo" inputmode="numeric" placeholder="Ej: 25000" value="${esc(I.costo)}">
        <div class="meta" id="i-gan" style="margin-top:8px">${textoGanancia(numero(I.precio), numero(I.costo))}</div>
        <label class="lbl">Título (opcional: como querés que aparezca)</label>
        <input class="campo" id="i-titulo" placeholder="${esc(tituloAuto(I.equipo, I.modelo || "Modelo", I.version || "Versión"))}" value="${esc(I.titulo)}">
        <div class="meta" style="margin-top:6px">Si lo dejás vacío, se arma solo con equipo, modelo y versión.</div>
        <div class="error" id="i-error"></div>
        <button class="boton" data-i="datos-ok">Siguiente</button>`;
    }
    else if (I.paso === "total") {
      h = atras(I.nuevo ? "datos" : "modelo") + encabezado("¿Cuántas llegaron en total?") + `
        <p class="sub">${esc(titulo())}</p>
        <div class="stepper" style="justify-content:center;margin:20px 0">
          <button data-i="tot" data-v="-1" ${I.total <= 1 ? "disabled" : ""}>−</button>
          <input class="campo" id="i-total" inputmode="numeric" style="width:100px;text-align:center;font-size:28px;font-weight:800" value="${I.total || ""}" placeholder="0">
          <button data-i="tot" data-v="1">+</button>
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
          <div class="meta">${falta > 0 ? `Faltan repartir ${falta}` : falta < 0 ? `Te pasaste por ${-falta}` : "✓ Están todas repartidas"}</div>
        </div>
        ${TALLES.map((t) => `<div class="ajuste-fila">
          <div><b>${t}</b>${p ? ` <span class="meta">(hay ${p.stock?.[t] || 0})</span>` : ""}</div>
          <div class="stepper">
            <button data-i="talle" data-t="${t}" data-v="-1" ${I.talles[t] <= 0 ? "disabled" : ""}>−</button>
            <output>${I.talles[t]}</output>
            <button data-i="talle" data-t="${t}" data-v="1" ${falta <= 0 ? "disabled" : ""}>+</button>
          </div></div>`).join("")}
        <div style="height:16px"></div>
        <button class="boton" data-i="talles-ok" ${falta === 0 ? "" : "disabled"}>Siguiente</button>`;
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
          <div class="fila" style="margin-top:10px;border-top:1px solid var(--borde);padding-top:10px"><span>Total</span><b>${I.total} camisetas</b></div>
        </div>
        <button class="boton" data-i="guardar">✅ Cargar al stock</button>`;
    }
    abrirModal(h);
    const foco = $("#i-otro") || $("#i-modelo") || $("#i-total");
    if (foco && I.paso !== "equipo") foco.focus();
  }

  $("#modal-caja").onclick = (ev) => {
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
      case "atras": leerDatos(); I.paso = v; break;
      case "tipo": I.nuevo = v === "nuevo"; I.productoId = null; I.paso = "equipo"; break;
      case "equipo": I.equipo = v; I.paso = I.nuevo ? "datos" : "modelo"; break;
      case "otro": {
        const eq = cap($("#i-otro").value);
        if (!eq) return;
        I.equipo = eq; I.paso = "datos"; break;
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
        I.total = n;
        // Si llegó 1 sola, o el total ya está repartido, no hace falta reiniciar
        I.paso = "talles"; break;
      }
      case "talle": I.talles[b.dataset.t] = Math.max(0, I.talles[b.dataset.t] + Number(v)); break;
      case "talles-ok": I.paso = "confirmar"; break;
      case "guardar": {
        const cambios = Object.fromEntries(TALLES.map((t) => [t, I.talles[t]]));
        if (I.nuevo) {
          const orden = Math.max(0, ...E.productos.map((p) => p.orden || 0)) + 1;
          E.db.agregarProducto({ equipo: I.equipo, modelo: I.modelo, version: I.version, titulo: I.titulo.trim(), precio: numero(I.precio), costo: numero(I.costo) || 0, stock: cambios, orden });
        } else {
          E.db.ajustarStock(I.productoId, cambios);
        }
        cerrarModal();
        toast(`📦 ${I.total} camisetas cargadas`);
        return;
      }
      default: return;
    }
    pintar();
  };
  pintar();
}

// ------------------------------------------------------------
//  EDITAR NOMBRES (equipos, modelos, versiones y títulos)
// ------------------------------------------------------------
const CAMPOS = { equipo: "Equipos", modelo: "Modelos", version: "Versiones" };

function modalNombres() {
  let h = `<h2>✏️ Editar nombres</h2>
    <p class="sub">Tocá un nombre para cambiarlo en <b>todos</b> los modelos que lo usan.</p>`;
  for (const [campo, etiqueta] of Object.entries(CAMPOS)) {
    const cuenta = {};
    for (const p of ordenarProductos(E.productos)) {
      const v = p[campo] || "";
      if (v) cuenta[v] = (cuenta[v] || 0) + 1;
    }
    h += `<h3>${etiqueta}</h3><div class="chips" style="flex-wrap:wrap">
      ${Object.entries(cuenta).map(([v, n]) =>
        `<button class="chip" data-n="renombrar" data-campo="${campo}" data-v="${esc(v)}">${esc(v)} <span class="meta">· ${n}</span></button>`).join("")}
    </div>`;
  }
  h += `<h3>Títulos, uno por uno</h3>
    <p class="meta" style="margin-top:-4px">Tocá un modelo para cambiarle el título, el equipo, el modelo, la versión o el precio.</p>
    ${ordenarProductos(E.productos).map((p) => `<button class="tarjeta" style="padding:11px 14px" data-n="uno" data-v="${p.id}">
        <div class="fila"><div class="nombre" style="font-size:15px">${esc(nombre(p))}</div><span class="meta">✏️</span></div></button>`).join("")}
    <button class="boton sec" data-n="cerrar" style="margin-top:12px">Cerrar</button>`;
  abrirModal(h);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-n]"); if (!b) return;
    if (b.dataset.n === "cerrar") cerrarModal();
    else if (b.dataset.n === "uno") { $("#modal-caja").onclick = null; modalEditar(b.dataset.v); }
    else if (b.dataset.n === "renombrar") modalRenombrar(b.dataset.campo, b.dataset.v);
  };
}

function modalRenombrar(campo, viejo) {
  const afectados = E.productos.filter((p) => p[campo] === viejo);
  const singular = { equipo: "equipo", modelo: "modelo", version: "versión" }[campo];
  const conTitulo = afectados.filter((p) => p.titulo).length;
  abrirModal(`
    <button class="volver" id="r-atras">‹ Atrás</button>
    <h2>Cambiar ${singular}</h2>
    <p class="sub">"${esc(viejo)}" se usa en ${afectados.length} modelo${afectados.length === 1 ? "" : "s"}.</p>
    <label class="lbl">Nuevo nombre</label>
    <input class="campo" id="r-nuevo" value="${esc(viejo)}">
    ${conTitulo ? `<p class="meta" style="margin-top:8px">⚠ ${conTitulo} de esos modelos tiene${conTitulo === 1 ? "" : "n"} un título escrito a mano. Ese título no cambia; si querés, lo editás después uno por uno.</p>` : ""}
    <div class="error" id="r-error"></div>
    <button class="boton" id="r-ok">Cambiar en todos</button>`);
  $("#modal-caja").onclick = null;
  $("#r-atras").onclick = modalNombres;
  $("#r-ok").onclick = () => {
    const nuevo = $("#r-nuevo").value.trim().replace(/\s+/g, " ");
    if (!nuevo) { $("#r-error").textContent = "Escribí el nuevo nombre."; return; }
    if (nuevo !== viejo) for (const p of afectados) E.db.editarProducto(p.id, { [campo]: nuevo });
    if (campo === "equipo" && E.filtroStock === viejo) E.filtroStock = nuevo;
    toast(`✅ Cambiado en ${afectados.length} modelo${afectados.length === 1 ? "" : "s"}`);
    setTimeout(modalNombres, 50);
  };
  const inp = $("#r-nuevo"); inp.focus(); inp.select();
}

// ------------------------------------------------------------
//  COSTOS Y GANANCIA
// ------------------------------------------------------------
function modalCostos() {
  const lista = ordenarProductos(E.productos);
  const conCosto = lista.filter((p) => p.costo > 0);
  const inversion = lista.reduce((a, p) => a + disponible(p) * (p.costo || 0), 0);
  const ventaPot = conCosto.reduce((a, p) => a + disponible(p) * p.precio, 0);
  const invConCosto = conCosto.reduce((a, p) => a + disponible(p) * p.costo, 0);
  const faltan = lista.length - conCosto.length;
  let h = `<h2>💰 Costos y ganancia</h2>
    <p class="sub">Tocá un modelo para cargar lo que pagaron. Ahí también podés calcular el precio de venta con el % que quieran ganar.</p>
    <div class="kpis" style="margin-bottom:6px">
      <div class="kpi"><div class="v" style="font-size:20px">${plata(inversion)}</div><div class="l">Invertido en el stock</div></div>
      <div class="kpi destacado"><div class="v" style="font-size:20px">${conCosto.length ? plata(ventaPot - invConCosto) : "—"}</div><div class="l">Ganancia si venden todo</div></div>
    </div>
    ${faltan ? `<p class="meta">Faltan cargar ${faltan} de ${lista.length} costos.</p>` : `<p class="meta">✓ Todos los costos cargados.</p>`}`;
  let eq = null;
  for (const p of lista) {
    if (p.equipo !== eq) { eq = p.equipo; h += `<h3>${esc(eq)}</h3>`; }
    h += `<button class="tarjeta" style="padding:12px 14px" data-c="${p.id}">
      <div class="nombre" style="font-size:15px">${esc(nombre(p))}</div>
      <div class="fila meta" style="margin-top:4px"><span>Venta ${plata(p.precio)}</span><span>Costo ${p.costo > 0 ? plata(p.costo) : "—"}</span></div>
      <div class="meta" style="margin-top:4px">${textoGanancia(p.precio, p.costo)}</div>
    </button>`;
  }
  h += `<button class="boton sec" data-c="cerrar" style="margin-top:12px">Cerrar</button>`;
  abrirModal(h);
  $("#modal-caja").onclick = (ev) => {
    const b = ev.target.closest("[data-c]"); if (!b) return;
    if (b.dataset.c === "cerrar") { cerrarModal(); return; }
    $("#modal-caja").onclick = null;
    modalEditar(b.dataset.c);
    setTimeout(() => { const c = $("#e-costo"); if (c) { c.scrollIntoView({ block: "center" }); c.focus(); } }, 50);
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
async function copiarStock() {
  const txt = textoStock();
  try { await navigator.clipboard.writeText(txt); toast("📋 Lista copiada, pegala en WhatsApp"); }
  catch {
    abrirModal(`<h2>Lista de stock</h2><p class="sub">Mantené apretado para copiar</p>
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

function vistaVentas() {
  const lista = E.ventas.filter((v) => enPeriodo(v, E.periodoVentas)).sort((a, b) => b.ts - a.ts);
  const total = lista.reduce((a, v) => a + v.total, 0);
  const unidades = lista.reduce((a, v) => a + v.cantidad, 0);
  let html = `<h2>Ventas</h2>${chipsPeriodo("ve-periodo", E.periodoVentas)}
    <p class="sub" style="margin-top:0">${unidades} camisetas · ${plata(total)}</p>`;
  if (!lista.length) return html + `<div class="vacio">No hay ventas en este período.</div>`;
  for (const v of lista) {
    html += `<button class="tarjeta venta" data-acc="ve-ver" data-v="${v.id}">
      <div class="fila"><div class="nombre">${esc(v.producto)}</div><div class="precio">${plata(v.total)}</div></div>
      <div class="fila"><div class="meta">${v.cantidad} × talle ${esc(v.talle)} · ${esc(v.medioPago)}${v.cliente ? ` · ${esc(v.cliente)}` : ""}</div></div>
      <div class="fila"><div class="meta">${fechaCorta(v.ts)} · vendió ${esc(v.vendedor)}</div></div>
    </button>`;
  }
  return html;
}

async function verVenta(id) {
  const v = E.ventas.find((x) => x.id === id); if (!v) return;
  abrirModal(`
    <h2>${esc(v.producto)}</h2>
    <p class="sub">${new Date(v.ts).toLocaleString("es-AR")}</p>
    <div class="resumen">
      <div class="fila"><span class="meta">Talle</span><b>${esc(v.talle)}</b></div>
      <div class="fila"><span class="meta">Cantidad</span><b>${v.cantidad}</b></div>
      <div class="fila"><span class="meta">Precio c/u</span><b>${plata(v.precioUnitario)}</b></div>
      <div class="fila"><span class="meta">Medio de pago</span><b>${esc(v.medioPago)}</b></div>
      <div class="fila"><span class="meta">Cliente</span><b>${esc(v.cliente || "—")}</b></div>
      <div class="fila"><span class="meta">Vendió</span><b>${esc(v.vendedor)}</b></div>
      ${v.costoUnitario > 0 ? `<div class="fila"><span class="meta">Ganancia</span><b>${plata((v.precioUnitario - v.costoUnitario) * v.cantidad)} (${fmtPct(pctSobreCosto(v.precioUnitario, v.costoUnitario))})</b></div>` : ""}
      <div class="fila" style="margin-top:8px"><span class="meta">Total</span><span class="grande" style="font-size:22px">${plata(v.total)}</span></div>
    </div>
    <button class="boton sec" id="vv-cerrar">Cerrar</button>
    <button class="boton peligro" id="vv-anular">Anular venta (devuelve el stock)</button>`);
  $("#vv-cerrar").onclick = cerrarModal;
  $("#vv-anular").onclick = async () => {
    if (await confirmar("¿Anular esta venta?", `Se borra la venta y vuelve ${v.cantidad} talle ${esc(v.talle)} al stock.`, "Anular venta", true)) {
      E.db.anularVenta(v); toast("Venta anulada, stock devuelto");
    }
  };
}

// ============================================================
//  VISTA: REPORTES
// ============================================================
function barras(obj, formato = (n) => n) {
  const filas = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...filas.map((f) => f[1]));
  return filas.map(([k, n]) => `<div class="barra-fila">
      <div class="fila"><span>${esc(k)}</span><b>${formato(n)}</b></div>
      <div class="barra"><i style="width:${(n / max) * 100}%"></i></div></div>`).join("");
}
function sumarPor(lista, clave, valor) {
  const r = {};
  for (const v of lista) r[v[clave]] = (r[v[clave]] || 0) + v[valor];
  return r;
}

function vistaReportes() {
  const lista = E.ventas.filter((v) => enPeriodo(v, E.periodoReportes));
  const total = lista.reduce((a, v) => a + v.total, 0);
  const unidades = lista.reduce((a, v) => a + v.cantidad, 0);
  const conCosto = lista.filter((v) => v.costoUnitario > 0);
  const ganancia = conCosto.reduce((a, v) => a + (v.precioUnitario - v.costoUnitario) * v.cantidad, 0);
  const costoVendido = conCosto.reduce((a, v) => a + v.costoUnitario * v.cantidad, 0);
  const pctProm = costoVendido > 0 ? Math.round((ganancia / costoVendido) * 100) : null;
  const sinCosto = lista.length - conCosto.length;
  const inversion = E.productos.reduce((a, p) => a + disponible(p) * (p.costo || 0), 0);
  const valorStock = E.productos.reduce((a, p) => a + disponible(p) * (p.precio || 0), 0);
  const unidStock = E.productos.reduce((a, p) => a + disponible(p), 0);
  const agotados = ordenarProductos(E.productos.filter((p) => totalStock(p) <= 0));

  let html = `<h2>Reportes</h2>${chipsPeriodo("r-periodo", E.periodoReportes)}
    <div class="kpis">
      <div class="kpi destacado"><div class="v">${plata(total)}</div><div class="l">Facturado</div></div>
      <div class="kpi destacado"><div class="v">${conCosto.length ? plata(ganancia) : "—"}</div><div class="l">Ganancia${pctProm !== null ? ` (${fmtPct(pctProm)})` : ""}</div></div>
      <div class="kpi"><div class="v">${unidades}</div><div class="l">Camisetas vendidas</div></div>
      <div class="kpi"><div class="v">${unidStock}</div><div class="l">En stock (${plata(valorStock)})</div></div>
    </div>
    ${sinCosto ? `<p class="meta" style="margin-top:10px">ℹ ${sinCosto} venta${sinCosto === 1 ? "" : "s"} sin costo cargado no entra${sinCosto === 1 ? "" : "n"} en la ganancia. Cargá los costos en Stock → 💰 Costos y ganancia.</p>` : ""}
    ${inversion ? `<p class="meta" style="margin-top:6px">Plata invertida en el stock actual: <b>${plata(inversion)}</b></p>` : ""}`;

  if (lista.length) {
    html += `<h3>Por medio de pago</h3>${barras(sumarPor(lista, "medioPago", "total"), plata)}`;
    html += `<h3>Por vendedor</h3>${barras(sumarPor(lista, "vendedor", "total"), plata)}`;
    html += `<h3>Por equipo (unidades)</h3>${barras(sumarPor(lista, "equipo", "cantidad"))}`;
    const top = Object.fromEntries(Object.entries(sumarPor(lista, "producto", "cantidad")).sort((a, b) => b[1] - a[1]).slice(0, 5));
    html += `<h3>Más vendidos</h3>${barras(top)}`;
    html += `<h3>Talles más vendidos</h3>${barras(sumarPor(lista, "talle", "cantidad"))}`;
  } else {
    html += `<div class="vacio">No hay ventas en este período.</div>`;
  }

  html += `<h3>Sin stock (${agotados.length})</h3>`;
  html += agotados.length ? agotados.map((p) => `<div class="meta" style="padding:3px 0">• ${esc(nombre(p))}</div>`).join("") : `<div class="meta">Ninguno 🎉</div>`;
  return html;
}

// ============================================================
//  AJUSTES
// ============================================================
function modalAjustes() {
  const local = E.db?.modo === "local";
  abrirModal(`
    <h2>Ajustes</h2>
    <label class="lbl">Tu nombre (aparece en las ventas que hagas desde este celular)</label>
    <input class="campo" id="a-nombre" value="${esc(E.vendedor)}" placeholder="Ej: Valentin">
    <div style="height:12px"></div>
    <button class="boton" id="a-guardar">Guardar nombre</button>

    <h3>Datos</h3>
    <p class="meta">${local
      ? "Estás en <b>MODO PRUEBA</b>: los datos se guardan solo en este dispositivo. Para compartir el stock entre los 3, completá firebase-config.js."
      : `Estás en <b>MODO COMPARTIDO</b> como <b>${esc(E.db.auth.currentUser?.email || "")}</b>. Funciona sin internet y se sincroniza solo.`}</p>
    <button class="boton sec" id="a-backup">⬇ Descargar copia de seguridad</button>
    ${!E.productos.length ? `<button class="boton sec" id="a-inicial">Cargar el stock inicial (27/11)</button>` : ""}
    ${local ? `<button class="boton peligro" id="a-reset">Borrar todo y volver al stock inicial</button>` : ""}
    ${!local ? `<button class="boton peligro" id="a-salir">Cerrar sesión</button>` : ""}
    <button class="boton sec" id="a-cerrar" style="margin-top:18px">Cerrar</button>`);

  $("#a-cerrar").onclick = cerrarModal;
  $("#a-guardar").onclick = () => {
    E.vendedor = $("#a-nombre").value.trim();
    guardarLocal("escabala_vendedor", E.vendedor);
    cerrarModal(); toast("✅ Nombre guardado");
  };
  $("#a-backup").onclick = () => {
    const blob = new Blob([JSON.stringify({ fecha: new Date().toISOString(), productos: E.productos, ventas: E.ventas }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `escabala-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const ini = $("#a-inicial");
  if (ini) ini.onclick = () => { E.db.cargarInicial(); cerrarModal(); toast("✅ Stock inicial cargado"); };
  const reset = $("#a-reset");
  if (reset) reset.onclick = async () => {
    if (await confirmar("¿Borrar todo?", "Se borran las ventas de prueba y el stock vuelve al del 27/11.", "Borrar todo", true)) {
      localStorage.removeItem("escabala_ventas"); localStorage.removeItem("escabala_productos");
      location.reload();
    }
  };
  const salir = $("#a-salir");
  if (salir) salir.onclick = async () => { cerrarModal(); await E.db.salir(); };
}

function pedirNombreSiFalta() {
  if (E.vendedor) return;
  abrirModal(`
    <h2>¡Hola! 👋</h2>
    <p class="sub" style="margin:0 0 14px">¿Cómo te llamás? Así cada venta queda registrada con quién la hizo.</p>
    <input class="campo" id="pn" placeholder="Tu nombre">
    <div style="height:12px"></div>
    <button class="boton" id="pn-ok">Listo</button>`);
  $("#pn-ok").onclick = () => {
    const n = $("#pn").value.trim(); if (!n) return;
    E.vendedor = n; guardarLocal("escabala_vendedor", n); cerrarModal();
  };
}

// ============================================================
//  LOGIN (solo modo compartido)
// ============================================================
function vistaLogin() {
  document.body.classList.add("sin-tabs");
  $("#tabs").style.display = "none";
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
function render() {
  if (!E.cargado) { $("#vista").innerHTML = `<div class="vacio">Cargando…</div>`; return; }
  $("#tabs").style.display = "";
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("activo", b.dataset.tab === E.tab));
  const vistas = { vender: vistaVender, stock: vistaStock, ventas: vistaVentas, reportes: vistaReportes };
  $("#vista").innerHTML = vistas[E.tab]();
  pintarEstado();
}

document.addEventListener("click", (ev) => {
  const tab = ev.target.closest("#tabs button");
  if (tab) { E.tab = tab.dataset.tab; render(); window.scrollTo(0, 0); return; }

  const el = ev.target.closest("[data-acc]");
  if (!el || el.disabled) return;
  const v = el.dataset.v, V = E.venta;
  switch (el.dataset.acc) {
    case "v-equipo": V.equipo = v; break;
    case "v-producto": V.productoId = v; V.talle = null; V.cantidad = 1; V.precio = null; break;
    case "v-atras":
      if (V.productoId) { V.productoId = null; V.talle = null; V.precio = null; }
      else V.equipo = null;
      break;
    case "v-talle": V.talle = v; V.cantidad = 1; break;
    case "v-menos": V.cantidad = Math.max(1, V.cantidad - 1); break;
    case "v-mas": V.cantidad += 1; break;
    case "v-medio": V.medio = v; break;
    case "v-confirmar": confirmarVenta(); return;
    case "s-filtro": E.filtroStock = v; break;
    case "s-editar": modalEditar(v); return;
    case "s-ingreso": modalIngreso(); return;
    case "s-nombres": modalNombres(); return;
    case "s-costos": modalCostos(); return;
    case "s-copiar": copiarStock(); return;
    case "ve-periodo": E.periodoVentas = v; break;
    case "ve-ver": verVenta(v); return;
    case "r-periodo": E.periodoReportes = v; break;
    default: return;
  }
  render();
  if (["v-equipo", "v-producto", "v-atras"].includes(el.dataset.acc)) window.scrollTo(0, 0);
});

// Campos de la venta que se escriben (no repintan todo para no perder el foco)
function actualizarGanEdit() {
  const g = $("#e-gan"); if (g) g.innerHTML = textoGanancia(numero($("#e-precio").value), numero($("#e-costo").value));
}
document.addEventListener("input", (ev) => {
  if (["e-precio", "e-costo"].includes(ev.target.id)) actualizarGanEdit();
  if (["i-precio", "i-costo"].includes(ev.target.id)) {
    const g = $("#i-gan"); if (g) g.innerHTML = textoGanancia(numero($("#i-precio").value), numero($("#i-costo").value));
  }
  const V = E.venta;
  if (ev.target.id === "v-cliente") V.cliente = ev.target.value;
  if (ev.target.id === "v-precio") {
    const n = numero(ev.target.value);
    V.precio = Number.isFinite(n) ? n : 0;
    const t = $("#v-total"); if (t) t.textContent = plata(V.precio * V.cantidad);
    const btn = document.querySelector('[data-acc="v-confirmar"]');
    const p = prod(V.productoId);
    if (btn && p) btn.disabled = !(V.talle && V.medio && V.precio > 0 && V.cantidad <= (p.stock[V.talle] || 0));
  }
});

$("#modal").addEventListener("click", (ev) => { if (ev.target.id === "modal") cerrarModal(); });
$("#btn-ajustes").onclick = () => { if (E.cargado) modalAjustes(); };

function recibirDatos({ productos, ventas, pendientes }) {
  E.productos = productos; E.ventas = ventas; E.pendientes = pendientes;
  const primera = !E.cargado;
  E.cargado = true;
  // Si estoy escribiendo en un campo de la pantalla de venta, no repinto (para no perder lo escrito)
  const activo = document.activeElement;
  if (!primera && activo && ["v-precio", "v-cliente"].includes(activo.id)) { pintarEstado(); return; }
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
      if (!E.vendedor) { E.vendedor = ""; }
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

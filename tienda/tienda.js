// ============================================================
//  ES CÁBALA · Tienda web
//  Lee el MISMO stock de la app (Firebase) en tiempo real.
//  El pedido se arma acá y se manda por WhatsApp (o Instagram).
// ============================================================
import { TIENDA } from "./config-tienda.js";
import { firebaseConfig } from "../firebase-config.js";
import { icono } from "../iconos.js";
import { TALLES, STOCK_INICIAL } from "../datos.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plata = (n) => "$" + Math.round(n || 0).toLocaleString("es-AR");
const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "equipo";
const disponible = (p) => TALLES.reduce((a, t) => a + Math.max(0, p.stock?.[t] || 0), 0);
const tituloAuto = (p) => `${p.equipo} ${(p.modelo || "").toUpperCase()} ${(p.version || "").toUpperCase()}`.replace(/\s+/g, " ").trim();
const nombre = (p) => (p.titulo && p.titulo.trim()) || tituloAuto(p);
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// ------------------------------------------------------------
//  ESTADO
// ------------------------------------------------------------
const E = {
  productos: [], equipos: [], cargado: false, error: null,
  filtroEquipo: "todos", filtroTalle: "", filtroVersion: "", orden: "destacados", busca: "",
  carrito: leer("escabala_web_carrito", []),          // [{ id, talle, cant }]
  pedido: leer("escabala_web_pedido", { nombre: "", entrega: "retiro", ciudad: "", direccion: "", pago: "", nota: "" }),
  abierto: null,                                     // producto abierto en la ficha
  talleElegido: null,
};

// ------------------------------------------------------------
//  EQUIPOS: orden e imagen
// ------------------------------------------------------------
const metaEquipo = (eq) => E.equipos.find((e) => e.id === slug(eq)) || null;
const imagenEquipo = (eq) => metaEquipo(eq)?.imagen || (["boca", "river", "argentina"].includes(slug(eq)) ? `img/equipo-${slug(eq)}.jpg` : "");
function ordenEquipo(eq) {
  const m = metaEquipo(eq);
  if (m && Number.isFinite(m.orden)) return m.orden;
  return 1000 + Math.min(999, ...E.productos.filter((p) => p.equipo === eq).map((p) => p.orden ?? 999));
}
const ordenar = (lista) => [...lista].sort((a, b) => ordenEquipo(a.equipo) - ordenEquipo(b.equipo) || a.equipo.localeCompare(b.equipo) || (a.orden ?? 999) - (b.orden ?? 999));
function equipos() { const r = []; for (const p of ordenar(E.productos)) if (!r.includes(p.equipo)) r.push(p.equipo); return r; }
const visibles = () => E.productos.filter((p) => TIENDA.mostrarAgotados || disponible(p) > 0);

function fotoDe(p, clase = "") {
  if (p.foto) return `<img class="${clase}" src="${p.foto}" alt="${esc(nombre(p))}" loading="lazy">`;
  const img = imagenEquipo(p.equipo);
  if (img) return `<img class="${clase}" src="${img}" alt="${esc(nombre(p))}" loading="lazy">`;
  return `<div class="sin-foto" style="background:linear-gradient(135deg,#132231,#2f5d8a)">${icono("shirt", 48)}<span>${esc(p.equipo.toUpperCase())}</span></div>`;
}

// ------------------------------------------------------------
//  CABECERA, PORTADA, PIE
// ------------------------------------------------------------
function pintarFijos() {
  $("#ico-buscar").innerHTML = icono("search", 20);
  $("#ico-bolsa").innerHTML = icono("shopping-bag", 26);
  $("#ico-envio").innerHTML = icono("truck", 30);
  $("#ico-gratis").innerHTML = icono("map-pin", 30);
  $("#ico-pago").innerHTML = icono("wallet", 30);
  const P = TIENDA.portada;
  $("#portada-img").src = P.imagen; $("#portada-img").alt = P.titulo;
  if (P.imagenCelular) $("#portada-celu").srcset = P.imagenCelular;
  $("#portada-titulo").textContent = P.titulo;
  $("#portada-sub").textContent = P.subtitulo;
  $("#portada-boton").innerHTML = `${esc(P.boton)} ${icono("arrow-right", 22)}`;
  $("#txt-gratis").textContent = `ENVÍO GRATIS EN ${TIENDA.ciudadEnvioGratis.toUpperCase()}`;
  $("#txt-gratis-sub").textContent = "O retirá en persona, coordinando por mensaje";
  $("#txt-pagos").textContent = TIENDA.mediosDePago.join(", ").replace(/, ([^,]*)$/, " o $1");
  const links = [];
  if (TIENDA.whatsapp) links.push(`<a href="https://wa.me/${TIENDA.whatsapp}" target="_blank" rel="noopener">${icono("message-circle", 20)} WhatsApp</a>`);
  if (TIENDA.instagram) links.push(`<a href="https://instagram.com/${TIENDA.instagram}" target="_blank" rel="noopener">${icono("camera", 20)} @${esc(TIENDA.instagram)}</a>`);
  $("#pie-links").innerHTML = links.join("");
  $("#pie-copy").textContent = `© ${new Date().getFullYear()} Es Cábala · Resistencia, Chaco`;
  // barra de promos que rota
  let i = 0; const t = $("#promo-texto");
  const mostrar = () => { t.style.opacity = 0; setTimeout(() => { t.textContent = TIENDA.promos[i % TIENDA.promos.length]; t.style.opacity = 1; i++; }, 300); };
  mostrar(); setInterval(mostrar, 4500);
}

function pintarNav() {
  const eqs = equipos();
  const html = [`<a href="#equipo/todos" class="${E.filtroEquipo === "todos" ? "activo" : ""}">Todas</a>`,
    ...eqs.map((eq) => `<a href="#equipo/${slug(eq)}" class="${E.filtroEquipo === slug(eq) ? "activo" : ""}">${esc(eq)}</a>`)].join("");
  $("#nav").innerHTML = html; $("#nav-celu").innerHTML = html;
}

function pintarEquipos() {
  const eqs = equipos();
  $("#carrusel-equipos").innerHTML = eqs.map((eq) => {
    const ps = visibles().filter((p) => p.equipo === eq), img = imagenEquipo(eq);
    return `<a class="tarjeta-eq" href="#equipo/${slug(eq)}">
      ${img ? `<img src="${img}" alt="${esc(eq)}" loading="lazy">` : `<div class="sin-foto" style="background:linear-gradient(135deg,#132231,#2f5d8a)">${icono("shirt", 56)}</div>`}
      <span class="etiqueta"><b>${esc(eq.toUpperCase())}</b> ${ps.length} ${ps.length === 1 ? "modelo" : "modelos"} ${icono("arrow-up-right", 16)}</span>
    </a>`;
  }).join("");
}

// ------------------------------------------------------------
//  CATÁLOGO
// ------------------------------------------------------------
function filtrados() {
  const b = E.busca ? slug(E.busca).replace(/-/g, " ") : "";
  let l = visibles();
  if (E.filtroEquipo !== "todos") l = l.filter((p) => slug(p.equipo) === E.filtroEquipo);
  if (E.filtroTalle) l = l.filter((p) => (p.stock?.[E.filtroTalle] || 0) > 0);
  if (E.filtroVersion) l = l.filter((p) => p.version === E.filtroVersion);
  if (b) l = l.filter((p) => slug(`${nombre(p)} ${p.equipo} ${p.modelo} ${p.version}`).replace(/-/g, " ").includes(b));
  if (E.orden === "menor") l = [...l].sort((a, c) => a.precio - c.precio);
  else if (E.orden === "mayor") l = [...l].sort((a, c) => c.precio - a.precio);
  else l = ordenar(l);
  // los agotados siempre al final
  return [...l.filter((p) => disponible(p) > 0), ...l.filter((p) => disponible(p) <= 0)];
}

function pintarCatalogo() {
  pintarNav();
  const eqNombre = equipos().find((e) => slug(e) === E.filtroEquipo);
  $("#cat-titulo").textContent = E.busca ? `RESULTADOS PARA "${E.busca.toUpperCase()}"` : eqNombre ? `CAMISETAS DE ${eqNombre.toUpperCase()}` : "TODAS LAS CAMISETAS";
  const versiones = [...new Set(visibles().map((p) => p.version).filter(Boolean))];
  $("#filtros").innerHTML = `
    <button class="filtro ${E.filtroEquipo === "todos" ? "activo" : ""}" data-eq="todos">Todas</button>
    ${equipos().map((eq) => `<button class="filtro ${E.filtroEquipo === slug(eq) ? "activo" : ""}" data-eq="${slug(eq)}">${esc(eq)}</button>`).join("")}
    <span class="separador"></span>
    <select id="f-talle" aria-label="Talle"><option value="">Todos los talles</option>${TALLES.map((t) => `<option ${E.filtroTalle === t ? "selected" : ""}>${t}</option>`).join("")}</select>
    ${versiones.length > 1 ? `<select id="f-version" aria-label="Versión"><option value="">Todas las versiones</option>${versiones.map((v) => `<option ${E.filtroVersion === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>` : ""}
    <select id="f-orden" aria-label="Ordenar"><option value="destacados">Destacados</option><option value="menor" ${E.orden === "menor" ? "selected" : ""}>Menor precio</option><option value="mayor" ${E.orden === "mayor" ? "selected" : ""}>Mayor precio</option></select>`;
  if (E.error) { $("#grilla").innerHTML = `<div class="vacio">${E.error}</div>`; $("#cat-n").textContent = ""; return; }
  if (!E.cargado) return;
  const l = filtrados();
  $("#cat-n").textContent = `${l.length} ${l.length === 1 ? "modelo" : "modelos"}`;
  $("#grilla").innerHTML = l.length ? l.map(tarjeta).join("") : `<div class="vacio">No encontramos camisetas con esos filtros.<br><br><button class="boton-borde" data-limpiar>Ver todas</button></div>`;
}

function tarjeta(p) {
  const d = disponible(p);
  const tag = d <= 0 ? `<span class="prod-tag agotado">AGOTADO</span>` : d === 1 ? `<span class="prod-tag ultima">ÚLTIMA UNIDAD</span>` : "";
  return `<button class="prod ${d <= 0 ? "agotado" : ""}" data-prod="${p.id}">
    <div class="prod-img">${fotoDe(p)}${tag}<span class="prod-precio">${plata(p.precio)}</span></div>
    <div class="prod-info">
      <div class="prod-nombre">${esc(nombre(p))}</div>
      <div class="prod-version">${esc(p.equipo)} · ${esc(p.version || p.modelo)}</div>
      <div class="prod-talles">${TALLES.map((t) => (p.stock?.[t] || 0) > 0 ? t : `<s>${t}</s>`).join(" · ")}</div>
    </div>
  </button>`;
}

// ------------------------------------------------------------
//  FICHA DE PRODUCTO
// ------------------------------------------------------------
function abrirFicha(id) {
  const p = E.productos.find((x) => x.id === id);
  if (!p) return;
  E.abierto = id;
  if (!E.talleElegido || !((p.stock?.[E.talleElegido] || 0) > 0)) E.talleElegido = null;
  const d = disponible(p);
  $("#panel-producto").innerHTML = `
    <div class="panel-top"><h3>${esc(p.equipo.toUpperCase())}</h3><button class="cerrar" data-cerrar aria-label="Cerrar">${icono("x", 22)}</button></div>
    <div class="ficha">
      <div class="ficha-img">${fotoDe(p)}</div>
      <div class="ficha-datos">
        <div class="ficha-eq">${esc(p.equipo)} · ${esc(p.modelo)}</div>
        <h2>${esc(nombre(p).toUpperCase())}</h2>
        <div class="ficha-version">${esc(p.version)}</div>
        <div class="ficha-precio">${plata(p.precio)}</div>
        <div class="ficha-lbl">Elegí tu talle <small>${d <= 0 ? "Sin stock por ahora" : d === 1 ? "¡Queda 1!" : ""}</small></div>
        <div class="talles">${TALLES.map((t) => {
          const n = p.stock?.[t] || 0;
          return `<button class="talle ${E.talleElegido === t ? "activo" : ""}" data-talle="${t}" ${n > 0 ? "" : "disabled"} aria-label="Talle ${t}${n > 0 ? "" : " agotado"}">${t}</button>`;
        }).join("")}</div>
        <button class="boton-negro" data-agregar ${E.talleElegido ? "" : "disabled"}><span>${d <= 0 ? "AGOTADO" : E.talleElegido ? "AGREGAR AL CARRITO" : "ELEGÍ UN TALLE"}</span>${icono("arrow-right", 22)}</button>
        ${d <= 0 ? `<a class="boton-borde" style="width:100%;margin-top:12px" href="${contactoLink(`¡Hola! ¿Va a volver a entrar la ${nombre(p)}?`)}" target="_blank" rel="noopener">${icono("message-circle", 18)} Avisame cuando vuelva</a>` : ""}
        <ul class="ficha-info">
          <li>${icono("truck", 22)}<div><b>Envíos a todo el país</b><small>Te pasamos el costo según tu ciudad.</small></div></li>
          <li>${icono("map-pin", 22)}<div><b>Envío gratis en ${esc(TIENDA.ciudadEnvioGratis)}</b><small>O retirala en persona.</small></div></li>
          <li>${icono("wallet", 22)}<div><b>Pagá como quieras</b><small>${esc(TIENDA.mediosDePago.join(", "))}.</small></div></li>
        </ul>
        <button class="compartir" data-compartir>${icono("share-2", 16)} Compartir esta camiseta</button>
      </div>
    </div>`;
  $("#capa-producto").classList.remove("oculto");
  document.body.style.overflow = "hidden";
  if (location.hash !== `#producto/${id}`) history.replaceState(null, "", `#producto/${id}`);
}
function cerrarCapas() {
  $("#capa-producto").classList.add("oculto"); $("#capa-bolsa").classList.add("oculto");
  document.body.style.overflow = ""; E.abierto = null;
  if (location.hash.startsWith("#producto/")) history.replaceState(null, "", "#catalogo");
}

// ------------------------------------------------------------
//  CARRITO Y PEDIDO
// ------------------------------------------------------------
const guardarCarrito = () => { guardar("escabala_web_carrito", E.carrito); pintarContador(); };
function limpiarCarrito() {
  // respeta el stock real: si algo se agotó, lo ajusta
  E.carrito = E.carrito.map((i) => {
    const p = E.productos.find((x) => x.id === i.id);
    return p ? { ...i, cant: Math.min(i.cant, p.stock?.[i.talle] || 0) } : null;
  }).filter((i) => i && i.cant > 0);
}
function pintarContador() {
  const n = E.carrito.reduce((a, i) => a + i.cant, 0), b = $("#bolsa-n");
  b.textContent = n; b.classList.toggle("oculto", !n);
}
function agregar(id, talle) {
  const p = E.productos.find((x) => x.id === id); if (!p) return;
  const max = p.stock?.[talle] || 0, it = E.carrito.find((i) => i.id === id && i.talle === talle);
  if (it) { if (it.cant >= max) { aviso(`No hay más stock en talle ${talle}`); return; } it.cant++; }
  else E.carrito.push({ id, talle, cant: 1 });
  guardarCarrito();
  aviso(`${icono("shopping-bag", 18)} Agregada al carrito`);
  abrirBolsa();
}
const totalCarrito = () => E.carrito.reduce((a, i) => a + (E.productos.find((p) => p.id === i.id)?.precio || 0) * i.cant, 0);

function abrirBolsa() {
  if (E.cargado) limpiarCarrito();
  const P = E.pedido;
  const items = E.carrito.map((i) => {
    const p = E.productos.find((x) => x.id === i.id); if (!p) return "";
    return `<div class="item">
      <div class="item-img">${fotoDe(p)}</div>
      <div><div class="item-nombre">${esc(nombre(p))}</div><div class="item-sub">Talle ${esc(i.talle)} · ${plata(p.precio)}</div>
        <div class="cant"><button data-menos="${i.id}|${i.talle}" aria-label="Menos">${icono("minus", 16)}</button><span>${i.cant}</span><button data-mas="${i.id}|${i.talle}" aria-label="Más">${icono("plus", 16)}</button></div></div>
      <div class="item-der"><button class="quitar" data-quitar="${i.id}|${i.talle}" aria-label="Quitar">${icono("trash-2", 18)}</button><b>${plata(p.precio * i.cant)}</b></div>
    </div>`;
  }).join("");
  const n = E.carrito.reduce((a, i) => a + i.cant, 0);
  const op = (grupo, v, titulo, sub = "") => `<button class="opcion ${P[grupo] === v ? "activo" : ""}" data-op="${grupo}" data-v="${esc(v)}"><span class="punto"></span><span>${titulo}${sub ? `<small>${sub}</small>` : ""}</span></button>`;
  $("#panel-bolsa").innerHTML = `
    <div class="panel-top"><h3>TU CARRITO ${n ? `(${n})` : ""}</h3><button class="cerrar" data-cerrar aria-label="Cerrar">${icono("x", 22)}</button></div>
    <div class="bolsa-cuerpo">
    ${!n ? `<div class="bolsa-vacia">${icono("shopping-bag", 48)}<p>Tu carrito está vacío.</p><a class="boton-negro" href="#catalogo" data-cerrar><span>VER CAMISETAS</span>${icono("arrow-right", 20)}</a></div>` : `
      ${items}
      <div class="bolsa-total"><span>Total</span><b>${plata(totalCarrito())}</b></div>
      <div class="form-pedido">
        <h4>TUS DATOS</h4>
        <input class="campo" data-campo="nombre" placeholder="Tu nombre o @ de Instagram" value="${esc(P.nombre)}" autocomplete="name">
        <h4>ENTREGA</h4>
        <div class="opciones">
          ${op("entrega", "retiro", "Retiro en persona", `En ${esc(TIENDA.ciudadEnvioGratis)}, coordinamos por mensaje`)}
          ${op("entrega", "gratis", `Envío gratis en ${esc(TIENDA.ciudadEnvioGratis)}`, "Te lo llevamos")}
          ${op("entrega", "envio", "Envío a otra ciudad", "Te pasamos el costo del envío")}
        </div>
        ${P.entrega === "envio" ? `<input class="campo" data-campo="ciudad" placeholder="Ciudad y provincia" value="${esc(P.ciudad)}">` : ""}
        ${P.entrega !== "retiro" ? `<input class="campo" data-campo="direccion" placeholder="Dirección (opcional)" value="${esc(P.direccion)}">` : ""}
        <h4>PAGO</h4>
        <div class="opciones fila">${TIENDA.mediosDePago.map((m) => op("pago", m, esc(m))).join("")}</div>
        <textarea class="campo" data-campo="nota" rows="2" placeholder="¿Algo más? (opcional)">${esc(P.nota)}</textarea>
        <button class="boton-negro" data-enviar><span>${TIENDA.whatsapp ? "ENVIAR PEDIDO POR WHATSAPP" : "ENVIAR PEDIDO POR INSTAGRAM"}</span>${icono("arrow-right", 22)}</button>
        <p class="nota-pedido">${TIENDA.whatsapp
          ? "Se abre WhatsApp con tu pedido escrito. Te respondemos para confirmar el stock y pasarte los datos de pago."
          : "Copiamos tu pedido y abrimos nuestro Instagram: pegalo en el mensaje y te respondemos para confirmar."}</p>
      </div>`}
    </div>`;
  $("#capa-producto").classList.add("oculto");
  $("#capa-bolsa").classList.remove("oculto");
  document.body.style.overflow = "hidden";
}

function textoPedido() {
  const P = E.pedido;
  const lineas = E.carrito.map((i) => {
    const p = E.productos.find((x) => x.id === i.id);
    return p ? `• ${nombre(p)} · Talle ${i.talle} x${i.cant} · ${plata(p.precio * i.cant)}` : "";
  }).filter(Boolean);
  const entrega = P.entrega === "retiro" ? "Retiro en persona"
    : P.entrega === "gratis" ? `Envío en ${TIENDA.ciudadEnvioGratis}${P.direccion ? ` (${P.direccion})` : ""}`
    : `Envío a ${P.ciudad || "(ciudad)"}${P.direccion ? `, ${P.direccion}` : ""}`;
  return [`¡Hola Es Cábala! Quiero hacer este pedido:`, "", ...lineas, "", `Total: ${plata(totalCarrito())}`, "",
    `Nombre: ${P.nombre}`, `Entrega: ${entrega}`, `Pago: ${P.pago}`, P.nota ? `Nota: ${P.nota}` : ""].filter((l, i, a) => l || a[i - 1]).join("\n").trim();
}
function contactoLink(texto) {
  return TIENDA.whatsapp ? `https://wa.me/${TIENDA.whatsapp}?text=${encodeURIComponent(texto)}` : `https://ig.me/m/${TIENDA.instagram}`;
}
async function enviarPedido() {
  const P = E.pedido;
  if (!P.nombre.trim()) { aviso("Poné tu nombre o @ para que sepamos quién sos"); $('[data-campo="nombre"]')?.focus(); return; }
  if (P.entrega === "envio" && !P.ciudad.trim()) { aviso("Poné tu ciudad para calcular el envío"); $('[data-campo="ciudad"]')?.focus(); return; }
  if (!P.pago) { aviso("Elegí cómo vas a pagar"); return; }
  const txt = textoPedido();
  if (TIENDA.whatsapp) { window.open(contactoLink(txt), "_blank", "noopener"); return; }
  try { await navigator.clipboard.writeText(txt); aviso("Pedido copiado. Pegalo en el mensaje de Instagram"); }
  catch { prompt("Copiá tu pedido y pegalo en el mensaje:", txt); }
  setTimeout(() => window.open(contactoLink(txt), "_blank", "noopener"), 700);
}

let avisoT;
function aviso(html) {
  const a = $("#aviso"); a.innerHTML = html; a.classList.remove("oculto");
  clearTimeout(avisoT); avisoT = setTimeout(() => a.classList.add("oculto"), 2800);
}

// ------------------------------------------------------------
//  EVENTOS
// ------------------------------------------------------------
document.addEventListener("click", (ev) => {
  const t = ev.target;
  const prod = t.closest("[data-prod]"); if (prod) { abrirFicha(prod.dataset.prod); return; }
  if (t.closest("[data-cerrar]")) { cerrarCapas(); return; }
  if (t.classList.contains("capa")) { cerrarCapas(); return; }
  if (t.closest("#btn-bolsa")) { abrirBolsa(); return; }
  const eq = t.closest("[data-eq]"); if (eq) { E.filtroEquipo = eq.dataset.eq; pintarCatalogo(); return; }
  if (t.closest("[data-limpiar]")) { E.filtroEquipo = "todos"; E.filtroTalle = ""; E.filtroVersion = ""; E.busca = ""; $("#buscar").value = ""; pintarCatalogo(); return; }
  const ta = t.closest("[data-talle]"); if (ta && !ta.disabled) { E.talleElegido = ta.dataset.talle; abrirFicha(E.abierto); return; }
  if (t.closest("[data-agregar]") && E.talleElegido) { agregar(E.abierto, E.talleElegido); return; }
  if (t.closest("[data-compartir]")) {
    const url = `${location.origin}${location.pathname}#producto/${E.abierto}`;
    const p = E.productos.find((x) => x.id === E.abierto);
    if (navigator.share) navigator.share({ title: nombre(p), url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => aviso("Link copiado"));
    return;
  }
  const ope = (k) => t.closest(`[data-${k}]`)?.dataset[k];
  const cambiarCant = (clave, d) => {
    const [id, talle] = clave.split("|"), it = E.carrito.find((i) => i.id === id && i.talle === talle);
    const p = E.productos.find((x) => x.id === id);
    if (!it) return;
    it.cant += d;
    if (p && it.cant > (p.stock?.[talle] || 0)) { it.cant--; aviso(`No hay más stock en talle ${talle}`); }
    if (it.cant <= 0) E.carrito = E.carrito.filter((i) => i !== it);
    guardarCarrito(); abrirBolsa();
  };
  if (ope("mas")) { cambiarCant(ope("mas"), 1); return; }
  if (ope("menos")) { cambiarCant(ope("menos"), -1); return; }
  if (ope("quitar")) { const [id, talle] = ope("quitar").split("|"); E.carrito = E.carrito.filter((i) => !(i.id === id && i.talle === talle)); guardarCarrito(); abrirBolsa(); return; }
  const op = t.closest("[data-op]"); if (op) { E.pedido[op.dataset.op] = op.dataset.v; guardar("escabala_web_pedido", E.pedido); abrirBolsa(); return; }
  if (t.closest("[data-enviar]")) { enviarPedido(); return; }
});
document.addEventListener("input", (ev) => {
  const c = ev.target.dataset?.campo;
  if (c) { E.pedido[c] = ev.target.value; guardar("escabala_web_pedido", E.pedido); }
  if (ev.target.id === "buscar") { E.busca = ev.target.value.trim(); pintarCatalogo(); }
});
document.addEventListener("change", (ev) => {
  if (ev.target.id === "f-talle") { E.filtroTalle = ev.target.value; pintarCatalogo(); }
  if (ev.target.id === "f-version") { E.filtroVersion = ev.target.value; pintarCatalogo(); }
  if (ev.target.id === "f-orden") { E.orden = ev.target.value; pintarCatalogo(); }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") cerrarCapas();
  if (ev.key === "Enter" && ev.target.id === "buscar") $("#catalogo").scrollIntoView();
});

// Links: #equipo/boca · #producto/<id>
function seguirLink() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith("equipo/")) {
    E.filtroEquipo = h.slice(7) || "todos"; pintarCatalogo();
    $("#catalogo").scrollIntoView({ behavior: "smooth" });
  } else if (h.startsWith("producto/") && E.cargado) abrirFicha(h.slice(9));
}
window.addEventListener("hashchange", seguirLink);

// ------------------------------------------------------------
//  DATOS: Firebase en tiempo real (o demo con ?demo)
// ------------------------------------------------------------
function recibir() {
  E.cargado = true;
  if (E.carrito.length) { limpiarCarrito(); guardarCarrito(); }
  pintarEquipos(); pintarCatalogo(); pintarContador();
  if (E.abierto) abrirFicha(E.abierto);
  else if (location.hash.startsWith("#producto/")) seguirLink();
}

async function arrancar() {
  pintarFijos(); pintarNav(); pintarCatalogo(); pintarContador();
  if (new URLSearchParams(location.search).has("demo") || !firebaseConfig.apiKey) {
    // Vista de prueba: el stock inicial, con la imagen del equipo como foto
    E.productos = STOCK_INICIAL.map((p) => ({ ...p }));
    E.equipos = [];
    recibir();
    return;
  }
  try {
    const { initializeApp } = await import("../vendor/firebase-app.js");
    const { initializeFirestore, collection, onSnapshot } = await import("../vendor/firebase-firestore.js");
    const app = initializeApp(firebaseConfig, "tienda");
    const db = initializeFirestore(app, {});
    let listos = 0;
    const listo = () => { if (++listos === 2) recibir(); };   // espera productos y equipos
    let primeraP = true, primeraE = true;
    const falla = (e) => {
      console.error(e);
      E.error = "Estamos actualizando el catálogo. Volvé en un rato o escribinos por Instagram.";
      pintarCatalogo();
    };
    onSnapshot(collection(db, "productos"), (s) => { E.productos = s.docs.map((d) => ({ ...d.data(), id: d.id })); if (primeraP) { primeraP = false; listo(); } else recibir(); }, falla);
    onSnapshot(collection(db, "equipos"), (s) => { E.equipos = s.docs.map((d) => ({ ...d.data(), id: d.id })); if (primeraE) { primeraE = false; listo(); } else recibir(); }, falla);
  } catch (e) { console.error(e); E.error = "No pudimos cargar el catálogo. Probá recargar la página."; pintarCatalogo(); }
}
arrancar();

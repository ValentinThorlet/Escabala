// ============================================================
//  ES CÁBALA · Tienda web
//  Lee el MISMO stock de la app (Firebase) en tiempo real.
//  El pedido se arma acá y se manda por WhatsApp (o Instagram).
// ============================================================
import { TIENDA } from "./config-tienda.js";
import { firebaseConfig } from "./firebase-config.js";
import { icono } from "./iconos.js";
import { TALLES, STOCK_INICIAL } from "./datos.js";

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
// Boca, River y Argentina usan las imágenes HD de la carpeta img/; otros equipos, la que se cargó en la app
const imagenEquipo = (eq) => ["boca", "river", "argentina"].includes(slug(eq)) ? `img/equipo-${slug(eq)}.jpg` : (metaEquipo(eq)?.imagen || "");
function ordenEquipo(eq) {
  const m = metaEquipo(eq);
  if (m && Number.isFinite(m.orden)) return m.orden;
  return 1000 + Math.min(999, ...E.productos.filter((p) => p.equipo === eq).map((p) => p.orden ?? 999));
}
const ordenar = (lista) => [...lista].sort((a, b) => ordenEquipo(a.equipo) - ordenEquipo(b.equipo) || a.equipo.localeCompare(b.equipo) || (a.orden ?? 999) - (b.orden ?? 999));
function equipos() { const r = []; for (const p of ordenar(E.productos)) if (!r.includes(p.equipo)) r.push(p.equipo); return r; }
const visibles = () => E.productos.filter((p) => TIENDA.mostrarAgotados || disponible(p) > 0);

// Fotos propias de cada camiseta (carpeta img/productos/<equipo>-<modelo>[-importada|-nacional]/)
// El número es cuántas fotos hay: 1.jpg es la principal, mini.jpg es la versión chica para el catálogo.
const FOTOS = {
  "argentina-titular": 5, "argentina-suplente": 4, "argentina-pre-partido": 2,
  "boca-titular-importada": 3, "boca-titular-nacional": 3, "boca-suplente-importada": 3, "boca-suplente-nacional": 3, "boca-aniversario": 3,
  "river-titular-importada": 4, "river-titular-nacional": 3, "river-tricolor-importada": 3, "river-tricolor-nacional": 3,
};
// Para saber qué fotos van con cada camiseta se mira el equipo, el título/modelo (titular, suplente…) y la versión (importada/nacional)
const MODELOS = { titular: "titular", suplente: "suplente", tricolor: "tricolor", aniversario: "aniversario", "pre-partido": "pre-partido", calentamiento: "pre-partido" };
function carpetaFotos(p) {
  const v = slug(p.version || ""), tipo = v.includes("import") ? "importada" : v.includes("nacional") ? "nacional" : "";
  const texto = `-${slug(`${p.titulo || ""} ${p.modelo || ""}`)}-`;
  const clave = Object.keys(MODELOS).find((k) => texto.includes(`-${k}-`));
  if (!clave) return null;
  const base = `${slug(p.equipo)}-${MODELOS[clave]}`;
  if (tipo && FOTOS[`${base}-${tipo}`]) return `${base}-${tipo}`;
  return FOTOS[base] ? base : null;
}
// Galería de la ficha: primero la foto que cargaron en la app, después las fotos de la camiseta
// Galería: si cargaron fotos desde la app (colección "galeria"), se usan esas;
// si no, las de la carpeta img/productos. La foto principal (la de la app) siempre va primero.
const GAL = {};                 // fotos ya descargadas, por id de producto
let leerGaleriaRemota = null;   // se define al conectar con Firebase
function cargarGaleria(p) {
  if (!p?.galeriaN || GAL[p.id] || !leerGaleriaRemota) return Promise.resolve(GAL[p?.id]);
  if (!cargarGaleria.prom) cargarGaleria.prom = {};
  return (cargarGaleria.prom[p.id] ||= leerGaleriaRemota(p.id).then((f) => (GAL[p.id] = f || [])).catch(() => (GAL[p.id] = [])));
}
const galeriaDe = (p) => {
  let extra;
  if (p.galeriaN && GAL[p.id]?.length) extra = GAL[p.id];
  else { const c = carpetaFotos(p); extra = c ? Array.from({ length: FOTOS[c] }, (_, i) => `img/productos/${c}/${i + 1}.jpg`) : []; }
  return p.foto ? [p.foto, ...extra] : extra;
};
const cuantasFotos = (p) => (p.galeriaN ? (p.foto ? 1 : 0) + p.galeriaN : galeriaDe(p).length);

const ICONO_IG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor"/></svg>`;

// Panel de ayuda (cómo comprar, pagos, envíos, cambios, arrepentimiento)
function abrirAyuda(clave) {
  const a = TIENDA.ayuda?.[clave];
  if (!a) return;
  $("#panel-ayuda").innerHTML = `
    <div class="panel-top"><h3>${esc(a.titulo.toUpperCase())}</h3><button class="cerrar" data-cerrar aria-label="Cerrar">${icono("x", 22)}</button></div>
    <div class="ayuda-cuerpo">${a.texto.map((t) => `<p>${esc(t)}</p>`).join("")}
      ${a.boton ? `<a class="boton-negro" href="${contactoLink(a.mensaje || "")}" target="_blank" rel="noopener"><span>${esc(a.boton)}</span>${icono("arrow-right", 20)}</a>` : ""}
      <div class="ayuda-otras">${Object.entries(TIENDA.ayuda).filter(([k]) => k !== clave).map(([k, o]) => `<a href="#" data-ayuda="${k}">${esc(o.titulo)} ${icono("arrow-right", 16)}</a>`).join("")}</div>
    </div>`;
  $("#capa-ayuda").classList.remove("oculto");
  document.body.style.overflow = "hidden";
}

function fotoDe(p, clase = "") {
  if (p.foto) return `<img class="${clase}" src="${p.foto}" alt="${esc(nombre(p))}" loading="lazy">`;
  const img = imagenEquipo(p.equipo);
  const c = carpetaFotos(p);
  if (c) return `<img class="${clase}" src="img/productos/${c}/mini.jpg" alt="${esc(nombre(p))}" loading="lazy">`;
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
  pintarPortada();
  $("#txt-gratis").textContent = `ENVÍO GRATIS EN ${TIENDA.ciudadEnvioGratis.toUpperCase()}`;
  $("#txt-gratis-sub").textContent = "O retirá en persona, coordinando por mensaje";
  $("#txt-pagos").textContent = TIENDA.mediosDePago.join(", ").replace(/, ([^,]*)$/, " o $1") + (TIENDA.alias ? ` · Alias: ${TIENDA.alias}` : "");
  const links = [];
  if (TIENDA.whatsapp) links.push(`<a href="https://wa.me/${TIENDA.whatsapp}" target="_blank" rel="noopener">${icono("message-circle", 20)} WhatsApp</a>`);
  if (TIENDA.instagram) links.push(`<a href="https://instagram.com/${TIENDA.instagram}" target="_blank" rel="noopener">${ICONO_IG} @${esc(TIENDA.instagram)}</a>`);
  $("#pie-links").innerHTML = links.join("");
  $("#sobre-titulo").textContent = TIENDA.sobreTitulo || "";
  $("#sobre-texto").innerHTML = (TIENDA.sobre || []).map((t) => `<p>${esc(t)}</p>`).join("");
  if (!TIENDA.sobre?.length) $("#sobre").remove();
  if (TIENDA.dataFiscal?.link && TIENDA.dataFiscal?.imagen) {
    const f = $("#pie-fiscal"); f.href = TIENDA.dataFiscal.link; f.querySelector("img").src = TIENDA.dataFiscal.imagen; f.classList.remove("oculto");
  }
  $("#pie-copy").textContent = `© ${new Date().getFullYear()} Es Cábala · Resistencia, Chaco`;
  // barra de promos que rota
  let i = 0; const t = $("#promo-texto");
  const mostrar = () => { t.style.opacity = 0; setTimeout(() => { t.textContent = TIENDA.promos[i % TIENDA.promos.length]; t.style.opacity = 1; i++; }, 300); };
  mostrar(); setInterval(mostrar, 4500);
}

// Portada: imágenes grandes que van pasando solas
function pintarPortada() {
  const lista = TIENDA.portadas || [];
  if (!lista.length) { $("#portada").remove(); return; }
  $("#slides").innerHTML = lista.map((s, i) => `<div class="slide ${i ? "" : "activa"}" aria-roledescription="diapositiva" aria-label="${i + 1} de ${lista.length}">
      <picture>
        ${s.imagenCelular ? `<source media="(max-width: 700px)" srcset="${s.imagenCelular}">` : ""}
        <img src="${s.imagen}" alt="${esc(s.titulo)}" style="object-position:${s.posicion || "center"}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>
      </picture>
      <div class="portada-texto">
        <h1><span>${esc(s.titulo)}</span></h1>
        ${s.subtitulo ? `<p><span>${esc(s.subtitulo)}</span></p>` : ""}
        ${s.boton ? `<a class="boton-blanco" href="${esc(s.link || "#catalogo")}">${esc(s.boton)} ${icono("arrow-right", 22)}</a>` : ""}
      </div>
    </div>`).join("");
  const una = lista.length < 2;
  $("#flecha-izq").classList.toggle("oculto", una); $("#flecha-der").classList.toggle("oculto", una);
  $("#flecha-izq").innerHTML = icono("chevron-left", 24); $("#flecha-der").innerHTML = icono("chevron-right", 24);
  $("#puntos").innerHTML = una ? "" : lista.map((_, i) => `<button class="${i ? "" : "activo"}" data-slide="${i}" aria-label="Ver portada ${i + 1}"></button>`).join("");
  let actual = 0, timer;
  const ir = (n) => {
    actual = (n + lista.length) % lista.length;
    document.querySelectorAll(".slide").forEach((el, i) => el.classList.toggle("activa", i === actual));
    document.querySelectorAll("#puntos button").forEach((el, i) => el.classList.toggle("activo", i === actual));
    reiniciar();
  };
  const reiniciar = () => { clearInterval(timer); if (!una) timer = setInterval(() => ir(actual + 1), (TIENDA.segundosPorPortada || 6) * 1000); };
  $("#flecha-izq").onclick = () => ir(actual - 1);
  $("#flecha-der").onclick = () => ir(actual + 1);
  $("#puntos").onclick = (e) => { const b = e.target.closest("[data-slide]"); if (b) ir(Number(b.dataset.slide)); };
  // deslizar con el dedo
  let x0 = null;
  $("#portada").addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  $("#portada").addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 45) ir(actual + (dx < 0 ? 1 : -1));
  });
  reiniciar();
}

function pintarNav() {
  const eqs = equipos();
  const html = [`<a href="#equipo/todos" class="${E.filtroEquipo === "todos" ? "activo" : ""}">TODAS</a>`,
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
    <button class="filtro ${E.filtroEquipo === "todos" ? "activo" : ""}" data-eq="todos">TODAS</button>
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
    <div class="prod-img">${fotoDe(p)}${tag}<span class="prod-precio">${plata(p.precio)}</span>${(() => { const n = cuantasFotos(p); return n > 1 ? `<span class="prod-puntos">${Array.from({ length: n }, (_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</span>` : ""; })()}</div>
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
      <div class="ficha-galeria">${(() => {
        const g = galeriaDe(p);
        if (!g.length) return `<div class="ficha-img">${fotoDe(p)}</div>`;
        return `<div class="ficha-img" id="ficha-img"><img src="${g[0]}" alt="${esc(nombre(p))}">
            ${g.length > 1 ? `<button class="gal-flecha izq" data-gal="-1" aria-label="Foto anterior">${icono("chevron-left", 22)}</button><button class="gal-flecha der" data-gal="1" aria-label="Foto siguiente">${icono("chevron-right", 22)}</button><span class="gal-num" id="gal-num">1 / ${g.length}</span>` : ""}</div>
          ${g.length > 1 ? `<div class="gal-minis">${g.map((u, i) => `<button class="${i ? "" : "activa"}" data-gal-ir="${i}" aria-label="Ver foto ${i + 1}"><img src="${u}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}`;
      })()}</div>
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
  activarGaleria(galeriaDe(p));
  // si tiene fotos cargadas desde la app y todavía no se bajaron, se bajan y se actualiza la ficha
  if (p.galeriaN && !GAL[p.id]) cargarGaleria(p).then(() => { if (E.abierto === id && !$("#capa-producto").classList.contains("oculto")) abrirFicha(id); });
  $("#capa-producto").classList.remove("oculto");
  document.body.style.overflow = "hidden";
  if (location.hash !== `#producto/${id}`) history.replaceState(null, "", `#producto/${id}`);
}
// Galería de la ficha: flechas, miniaturas y deslizar con el dedo
function activarGaleria(g) {
  const caja = $("#ficha-img");
  if (!caja || g.length < 2) return;
  let n = 0;
  // precargar todas para que el cambio sea instantáneo
  g.forEach((u) => { const im = new Image(); im.src = u; });
  const ir = (i, auto = false) => {
    n = (i + g.length) % g.length;
    const img = caja.querySelector("img");
    img.classList.add("cambiando");
    setTimeout(() => { img.src = g[n]; img.classList.remove("cambiando"); }, 180);
    $("#gal-num").textContent = `${n + 1} / ${g.length}`;
    document.querySelectorAll(".gal-minis button").forEach((b, j) => b.classList.toggle("activa", j === n));
    if (!auto) reiniciar();
  };
  // pasan solas cada 4 segundos; si el cliente toca una flecha o miniatura, el contador vuelve a empezar
  const reiniciar = () => {
    clearInterval(E.galTimer);
    E.galTimer = setInterval(() => {
      if (!document.body.contains(caja)) { clearInterval(E.galTimer); return; }
      ir(n + 1, true);
    }, 4000);
  };
  reiniciar();
  caja.querySelectorAll("[data-gal]").forEach((b) => (b.onclick = () => ir(n + Number(b.dataset.gal))));
  document.querySelectorAll("[data-gal-ir]").forEach((b) => (b.onclick = () => ir(Number(b.dataset.galIr))));
  let x0 = null;
  caja.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  caja.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) ir(n + (dx < 0 ? 1 : -1));
  });
}
function cerrarCapas() {
  clearInterval(E.galTimer);
  $("#capa-producto").classList.add("oculto"); $("#capa-bolsa").classList.add("oculto"); $("#capa-ayuda").classList.add("oculto");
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
        ${TIENDA.alias && ["Transferencia", "Mercado Pago"].includes(P.pago) ? `<div class="pago-datos">
          <h5>DATOS PARA PAGAR</h5>
          <div class="alias"><div><small>Alias${P.pago === "Mercado Pago" ? " de Mercado Pago" : ""}</small><b>${esc(TIENDA.alias)}</b></div>
            <button class="copiar" data-copiar-alias>${icono("clipboard-copy", 16)} COPIAR</button></div>
          ${TIENDA.titular ? `<div class="pago-fila"><span>Titular</span><b>${esc(TIENDA.titular)}</b></div>` : ""}
          <div class="pago-fila"><span>Total a transferir</span><b>${plata(totalCarrito())}</b></div>
          ${P.entrega === "envio" ? `<div class="pago-fila"><span class="item-sub">El envío se paga aparte: te pasamos el costo.</span></div>` : ""}
          <ol class="pago-pasos"><li>Copiá el alias y transferí desde tu banco o Mercado Pago.</li><li>Tocá <b>Enviar pedido</b> y mandanos la captura del comprobante.</li></ol>
        </div>` : P.pago === "Efectivo" ? `<p class="nota-pedido" style="margin:0 0 10px">Pagás en efectivo al ${P.entrega === "retiro" ? "retirar" : "recibir"} la camiseta.</p>` : ""}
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
    `Nombre: ${P.nombre}`, `Entrega: ${entrega}`,
    `Pago: ${P.pago}${TIENDA.alias && ["Transferencia", "Mercado Pago"].includes(P.pago) ? ` al alias ${TIENDA.alias} (te mando el comprobante)` : ""}`, P.nota ? `Nota: ${P.nota}` : ""].filter((l, i, a) => l || a[i - 1]).join("\n").trim();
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
  const prod = t.closest("[data-prod]"); if (prod) { if (Date.now() - ultimoDeslizar < 500) return; abrirFicha(prod.dataset.prod); return; }
  if (t.closest("[data-cerrar]")) { cerrarCapas(); return; }
  const ay = t.closest("[data-ayuda]"); if (ay) { ev.preventDefault(); abrirAyuda(ay.dataset.ayuda); return; }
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
  if (t.closest("[data-copiar-alias]")) {
    navigator.clipboard?.writeText(TIENDA.alias).then(() => aviso(`${icono("circle-check", 18)} Alias copiado: ${esc(TIENDA.alias)}`))
      .catch(() => prompt("Copiá el alias:", TIENDA.alias));
    return;
  }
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
// Catálogo en el celular: deslizar la foto de una camiseta a la izquierda/derecha para ver las otras
let ultimoDeslizar = 0, toque = null;
document.addEventListener("touchstart", (ev) => {
  const caja = ev.target.closest?.(".prod .prod-img");
  toque = caja ? { caja, x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null;
  if (caja) cargarGaleria(E.productos.find((q) => q.id === caja.closest("[data-prod]")?.dataset.prod));
}, { passive: true });
document.addEventListener("touchend", (ev) => {
  if (!toque) return;
  const { caja, x, y } = toque; toque = null;
  const dx = ev.changedTouches[0].clientX - x, dy = ev.changedTouches[0].clientY - y;
  if (Math.abs(dx) < 35 || Math.abs(dx) < Math.abs(dy)) return;     // fue un toque o un scroll para abajo
  const card = caja.closest("[data-prod]"), p = E.productos.find((q) => q.id === card.dataset.prod);
  const g = p ? galeriaDe(p) : [], img = caja.querySelector("img");
  if (!img || g.length < 2) return;
  ultimoDeslizar = Date.now();
  if (!img.dataset.original) img.dataset.original = img.getAttribute("src");
  const n = Math.min(g.length - 1, Math.max(0, Number(card.dataset.n || 0) + (dx < 0 ? 1 : -1)));
  if (n === Number(card.dataset.n || 0)) return;
  card.dataset.n = n;
  img.src = n === 0 ? img.dataset.original : g[n];
  img.classList.remove("desliza-izq", "desliza-der"); void img.offsetWidth;
  img.classList.add(dx < 0 ? "desliza-izq" : "desliza-der");
  caja.querySelectorAll(".prod-puntos i").forEach((el, i) => el.classList.toggle("on", i === n));
  if (n + 1 < g.length) { const im = new Image(); im.src = g[n + 1]; }
});

// Catálogo: al pasar el mouse por una camiseta, sus fotos van cambiando (solo en compu)
let hoverTimer = null, hoverCard = null;
document.addEventListener("mouseover", (ev) => {
  const card = ev.target.closest?.(".prod[data-prod]");
  if (card === hoverCard) return;
  dejarCard();
  if (!card || !matchMedia("(hover: hover)").matches) return;
  const p = E.productos.find((x) => x.id === card.dataset.prod);
  const img = card.querySelector(".prod-img img");
  if (!p || !img || cuantasFotos(p) < 2) return;
  cargarGaleria(p).then(() => galeriaDe(p).forEach((u) => { const im = new Image(); im.src = u; }));
  hoverCard = card; img.dataset.original = img.src;
  let n = 0;
  const pasar = () => { const g = galeriaDe(p); if (g.length < 2) return; n = (n + 1) % g.length; img.src = g[n]; };
  pasar();
  hoverTimer = setInterval(pasar, 1200);
});
function dejarCard() {
  clearInterval(hoverTimer); hoverTimer = null;
  if (hoverCard) { const img = hoverCard.querySelector(".prod-img img"); if (img?.dataset.original) img.src = img.dataset.original; }
  hoverCard = null;
}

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
    const { initializeApp } = await import("./vendor/firebase-app.js");
    const { initializeFirestore, collection, onSnapshot, doc, getDoc } = await import("./vendor/firebase-firestore.js");
    const app = initializeApp(firebaseConfig, "tienda");
    const db = initializeFirestore(app, {});
    leerGaleriaRemota = async (id) => { const d = await getDoc(doc(db, "galeria", id)); return d.exists() ? d.data().fotos || [] : []; };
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

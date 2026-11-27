// Stock real de Es Cábala (cargado el 27/11/2026).
// Se usa una sola vez: cuando la base de datos está vacía.

export const TALLES = ["S", "M", "L", "XL", "XXL"];
export const MEDIOS_DE_PAGO = ["Transferencia", "Mercado Pago", "Efectivo"];

const st = (S, M, L, XL, XXL) => ({ S, M, L, XL, XXL });

export const STOCK_INICIAL = [
  // ---------- BOCA ----------
  { id: "p01", orden: 1,  equipo: "Boca", modelo: "Titular",     version: "G5 Importada", precio: 45000, stock: st(0, 1, 0, 0, 0) },
  { id: "p02", orden: 2,  equipo: "Boca", modelo: "Titular",     version: "C. Nacional",  precio: 30000, stock: st(0, 1, 1, 0, 0) },
  { id: "p03", orden: 3,  equipo: "Boca", modelo: "Aniversario", version: "Nacional",     precio: 30000, stock: st(0, 2, 1, 1, 0) },
  { id: "p04", orden: 4,  equipo: "Boca", modelo: "Suplente",    version: "G5 Importada", precio: 45000, stock: st(0, 1, 0, 0, 0) },
  { id: "p05", orden: 5,  equipo: "Boca", modelo: "Suplente",    version: "C. Nacional",  precio: 30000, stock: st(0, 1, 0, 0, 0) },
  // ---------- RIVER ----------
  { id: "p06", orden: 6,  equipo: "River", modelo: "Titular",     version: "G5 Importada", precio: 45000, stock: st(0, 0, 0, 1, 0) },
  { id: "p07", orden: 7,  equipo: "River", modelo: "Tricolor",    version: "G5 Importada", precio: 45000, stock: st(0, 1, 0, 1, 0) },
  { id: "p08", orden: 8,  equipo: "River", modelo: "Titular",     version: "C. Nacional",  precio: 30000, stock: st(0, 1, 0, 0, 0) },
  { id: "p09", orden: 9,  equipo: "River", modelo: "Tricolor",    version: "C. Nacional",  precio: 30000, stock: st(1, 1, 1, 1, 1) },
  { id: "p10", orden: 10, equipo: "River", modelo: "Aniversario", version: "C. Nacional",  precio: 20000, stock: st(0, 2, 2, 2, 0) },
  // ---------- ARGENTINA ----------
  { id: "p11", orden: 11, equipo: "Argentina", modelo: "Titular",     version: "G5 Importada", precio: 45000, stock: st(0, 1, 2, 0, 0) },
  { id: "p12", orden: 12, equipo: "Argentina", modelo: "Suplente",    version: "G5 Importada", precio: 45000, stock: st(0, 0, 1, 0, 0) },
  { id: "p13", orden: 13, equipo: "Argentina", modelo: "Pre Partido", version: "C. Nacional",  precio: 30000, stock: st(0, 0, 0, 0, 1) },
];

// ============================================================
//  CONFIGURACIÓN DE LA TIENDA WEB — editá estos textos cuando quieras
// ============================================================
export const TIENDA = {
  nombre: "Es Cábala",

  // Número de WhatsApp de la tienda, con código de país y sin espacios ni signos.
  // Ejemplo para un celular de Resistencia: "5493624123456"  (54 + 9 + 362 + número)
  // Si queda vacío, el pedido se copia y se abre el Instagram de la tienda.
  whatsapp: "",

  instagram: "escabala.tienda",

  // Mensajes de la barra de arriba (van rotando)
  promos: [
    "ENVÍOS A TODO EL PAÍS",
    "ENVÍO GRATIS EN RESISTENCIA",
    "PAGÁ CON TRANSFERENCIA, MERCADO PAGO O EFECTIVO",
  ],

  // Portada (la imagen grande de arriba). Podés cambiar la foto subiendo otra con el mismo nombre.
  portada: {
    imagen: "img/hero.jpg",
    imagenCelular: "img/hero-celu.jpg",
    titulo: "PASIÓN QUE NOS UNE",
    subtitulo: "Camisetas de Boca, River y la Selección. Envíos a todo el país.",
    boton: "COMPRAR AHORA",
  },

  ciudadEnvioGratis: "Resistencia",
  mediosDePago: ["Transferencia", "Mercado Pago", "Efectivo"],

  // true = muestra también los modelos sin stock (con el cartel "Agotado")
  mostrarAgotados: true,
};

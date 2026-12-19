import { altaDirigente, asignar, buscarDirigentes, clave, corregirRendicion, estadisticasCircuitos, ficha, folio, leerRespaldo, numeroDe, rendir } from "./gordo-model.js";

const el = (id) => document.getElementById(id);
const forms = Object.fromEntries([...document.forms].map((f) => [f.id, f]));
const nav = document.querySelector("nav");
const claveOperador = "gordo-operativo-operador";
let operador = sessionStorage.getItem(claveOperador) || "";
let revisionNumero = 0;
let entregaAutomatica = "";
let dirigentesEntrega = [];
let datosEstadisticas;
let historialPuesto = [];
const historialClave = () => "gordo-operativo-historial:" + operador.toLocaleLowerCase("es");
let trabajo = false;
let modoCarga = "rendido";
let correccion = null;
let solicitudCarga = "";
let timerAviso;

function mostrarModo() {
  const devolucion = correccion ? el("estado-edicion").value !== "rendido" : modoCarga === "devuelto";
  el("titulo-carga").textContent = correccion ? "Editar cupón " + folio(correccion.numero)
    : devolucion ? "Devoluciones rápidas" : "Cargar cupón";
  const campos = el("campos-receptor");
  campos.hidden = campos.disabled = devolucion;
  el("etiqueta-entrego").textContent = "Dirigente";
  buscador.closest(".selector-entrega").hidden = Boolean(correccion && devolucion);
  buscador.disabled = Boolean(correccion && devolucion);
  el("numero").readOnly = Boolean(correccion);
  el("campo-motivo").hidden = !correccion;
  el("campo-estado-edicion").hidden = !correccion;
  forms.talon.elements.motivo.disabled = !correccion;
  el("guardar-cupon").textContent = correccion ? (el("estado-edicion").value === "revertir" ? "Eliminar carga" : "Guardar corrección")
    : (devolucion ? "Registrar devolución" : "Guardar cupón");
  document.querySelectorAll("[data-modo-carga]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.modoCarga === modoCarga));
  });
}
el("estado-edicion").addEventListener("change", mostrarModo);

document.querySelectorAll("[data-modo-carga]").forEach((b) => b.addEventListener("click", () => {
  if (trabajo || correccion || b.dataset.modoCarga === modoCarga) return;
  if (modoCarga === "rendido" && ["nombre", "dni", "domicilio", "telefono"].some((k) => forms.talon.elements[k].value) &&
      !confirm("¿Cambiar de modo y descartar los datos del talón sin guardar?")) return;
  modoCarga = b.dataset.modoCarga;
  reiniciarCarga();
}));

function actualizarModoAsignacion() {
  const campos = forms.asignar.elements;
  const individual = campos.modo.value === "individual";
  el("etiqueta-desde").textContent = individual ? "Número de cupón" : "Desde";
  el("campo-hasta").hidden = individual;
  campos.hasta.disabled = individual;
  el("asignar-boton").textContent = individual ? "Asignar cupón" : "Asignar rango";
}

forms.asignar.elements.modo.addEventListener("change", actualizarModoAsignacion);

async function api(ruta, payload = {}) {
  let respuesta;
  try { respuesta = await fetch("/api/" + ruta, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, operador }),
  }); } catch { throw new Error("No hay conexión con la base. Los datos siguen en el formulario. Volvé a intentar."); }
  if (respuesta.status === 409) return null;
  if (respuesta.status === 401) {
    throw new Error("El sitio rechazó el acceso. Recargá la página e ingresá el usuario operativo y su contraseña.");
  }
  if (respuesta.status === 403) {
    throw new Error("El alojamiento bloqueó la solicitud (403). No cierres el formulario y volvé a intentar.");
  }
  if (!respuesta.headers.get("content-type")?.includes("application/json")) {
    throw new Error("El alojamiento devolvió una respuesta inesperada. No cierres el formulario y volvé a intentar.");
  }
  const resultado = await respuesta.json();
  if (!respuesta.ok) throw new Error(resultado.error);
  return resultado;
}

async function guardar(cambio) {
  for (let intento = 0; intento < 8; intento++) {
    const actual = await api("estado");
    const datos = cambio(actual.datos);
    if (await api("guardar", { version: actual.version, datos })) return datos;
  }
  throw new Error("Hay varias cargas en curso. Volvé a guardar.");
}

function avisar(texto, error = false) {
  clearTimeout(timerAviso);
  el("aviso").textContent = texto;
  el("aviso").className = error ? "error" : "";
  if (texto) timerAviso = setTimeout(() => { el("aviso").textContent = ""; }, error ? 4500 : 2500);
}

function reiniciarCarga() {
  revisionNumero++;
  entregaAutomatica = "";
  if (correccion) modoCarga = correccion.modoAnterior;
  correccion = null;
  solicitudCarga = "";
  forms.talon.reset();
  elegirEntrega(null);
  cerrarResultados();
  el("identidad").textContent = "";
  el("identidad").className = "";
  mostrarModo();
  el("numero").focus();
}

function mostrar(tab) {
  el("carga").hidden = tab !== "carga";
  el("dirigentes").hidden = tab !== "dirigentes";
  el("estadisticas").hidden = tab !== "estadisticas";
  nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  if (tab === "carga") el("numero").focus();
}

const buscador = el("buscar-entrego");
const resultados = el("resultados-entrego");
let coincidencias = [];
let activo = -1;

function actualizarDirigentes(datos) {
  dirigentesEntrega = [...datos.dirigentes].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  if (!resultados.hidden) mostrarResultados();
}

function cerrarResultados() {
  resultados.hidden = true;
  buscador.setAttribute("aria-expanded", "false");
  buscador.removeAttribute("aria-activedescendant");
}

function elegirEntrega(d) {
  forms.talon.elements.entrego.value = d?.id || "";
  buscador.value = d ? d.nombre + " · " + d.circuito : "";
  buscador.setCustomValidity("");
  cerrarResultados();
}

function mostrarResultados() {
  const elegido = dirigentesEntrega.some((d) => d.id === forms.talon.elements.entrego.value);
  const numero = Number(el("numero").value);
  const circuito = modoCarga === "devuelto" && !correccion && Number.isInteger(numero) && numero >= 1 && numero <= 7000
    ? ficha({ bonos: {} }, numero).circuito : null;
  coincidencias = buscarDirigentes(dirigentesEntrega, elegido ? "" : buscador.value)
    .filter((d) => !circuito || (d.circuito === circuito && !d.cierre));
  activo = -1;
  buscador.removeAttribute("aria-activedescendant");
  resultados.replaceChildren(...coincidencias.map((d, i) => {
    const opcion = document.createElement("div");
    opcion.id = "entrega-opcion-" + i;
    opcion.dataset.indice = i;
    opcion.setAttribute("role", "option");
    opcion.setAttribute("aria-selected", "false");
    opcion.textContent = d.nombre + " · " + d.circuito + (d.dni ? " · DNI " + d.dni : "");
    return opcion;
  }));
  if (!coincidencias.length) resultados.textContent = "Sin coincidencias";
  resultados.hidden = false;
  buscador.setAttribute("aria-expanded", "true");
}

buscador.addEventListener("focus", mostrarResultados);
buscador.addEventListener("click", () => { if (resultados.hidden) mostrarResultados(); });
buscador.addEventListener("input", () => {
  entregaAutomatica = "";
  forms.talon.elements.entrego.value = "";
  buscador.setCustomValidity(buscador.value.trim() ? "Elegí un dirigente de los resultados." : "");
  mostrarResultados();
});
buscador.addEventListener("blur", cerrarResultados);
resultados.addEventListener("pointerdown", (evento) => { if (evento.target.closest("[data-indice]")) evento.preventDefault(); });
resultados.addEventListener("click", (evento) => {
  const opcion = evento.target.closest("[data-indice]");
  if (!opcion) return;
  entregaAutomatica = "";
  elegirEntrega(coincidencias[Number(opcion.dataset.indice)]);
});
buscador.addEventListener("keydown", (evento) => {
  const { key } = evento;
  if (key === "Escape" && !resultados.hidden) {
    evento.stopPropagation();
    cerrarResultados();
  }
  if (key === "ArrowDown" || key === "ArrowUp") {
    evento.preventDefault();
    if (resultados.hidden) mostrarResultados();
    if (!coincidencias.length) return;
    activo = activo < 0 ? (key === "ArrowDown" ? 0 : coincidencias.length - 1)
      : (activo + (key === "ArrowDown" ? 1 : -1) + coincidencias.length) % coincidencias.length;
    [...resultados.children].forEach((opcion, i) => opcion.setAttribute("aria-selected", String(i === activo)));
    const opcion = resultados.children[activo];
    buscador.setAttribute("aria-activedescendant", opcion.id);
    opcion.scrollIntoView({ block: "nearest" });
  }
  if (key === "Enter" && !resultados.hidden) {
    evento.preventDefault();
    const d = coincidencias[activo] ?? (coincidencias.length === 1 ? coincidencias[0] : null);
    if (d) {
      entregaAutomatica = "";
      elegirEntrega(d);
    }
  }
});

for (const campo of document.querySelectorAll('input[inputmode="numeric"]')) {
  campo.addEventListener("beforeinput", (evento) => {
    if (!evento.isComposing && evento.inputType === "insertText" && /\D/.test(evento.data ?? "")) evento.preventDefault();
  });
  campo.addEventListener("paste", (evento) => {
    const pegado = evento.clipboardData?.getData("text");
    if (pegado == null || !/\D/.test(pegado)) return;
    evento.preventDefault();
    const espacio = campo.maxLength - (campo.value.length - (campo.selectionEnd - campo.selectionStart));
    campo.setRangeText(pegado.replace(/\D/g, "").slice(0, Math.max(0, espacio)), campo.selectionStart, campo.selectionEnd, "end");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  campo.addEventListener("input", () => {
    if (/\D/.test(campo.value)) campo.value = campo.value.replace(/\D/g, "");
  });
}

function tablaResumen(columnas, filas) {
  const contenedor = document.createElement("div");
  contenedor.className = "tabla-desplazable";
  const tabla = document.createElement("table");
  const encabezado = tabla.createTHead().insertRow();
  for (const titulo of columnas) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = titulo;
    encabezado.append(th);
  }
  const cuerpo = tabla.createTBody();
  for (const datos of filas) {
    const fila = cuerpo.insertRow();
    for (const dato of datos) {
      const celda = fila.insertCell();
      if (dato instanceof Node) celda.append(dato);
      else celda.textContent = dato;
    }
  }
  contenedor.append(tabla);
  return contenedor;
}

function mensajeVacio(texto) {
  const mensaje = document.createElement("p");
  mensaje.textContent = texto;
  return mensaje;
}

function mostrarHistorial(datos) {
  el("total-puesto").textContent = "· " + historialPuesto.length;
  const fechaHora = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "medium" });
  const dirigentes = new Map(datos.dirigentes.map((d) => [d.id, d.nombre]));
  const filas = historialPuesto.map((r) => {
    const bono = datos.bonos[r.numero];
    const eliminado = r.estado === "Revertido" || r.estado === "Eliminado";
    const receptor = bono?.estado === "rendido" && !eliminado ? bono.receptor : null;
    const editar = document.createElement("button");
    editar.type = "button";
    editar.className = "enlace-estadistica";
    editar.textContent = "Editar";
    editar.setAttribute("aria-label", "Editar cupón " + folio(r.numero));
    editar.addEventListener("click", async () => {
      if (trabajo) return;
      trabajo = true;
      try { await abrirEdicion(r.numero); } catch (error) { avisar(error.message, true); }
      finally { trabajo = false; }
    });
    return [fechaHora.format(new Date(r.fecha)), folio(r.numero), r.circuito, receptor?.nombre || "—",
      receptor?.dni || "—", receptor?.domicilio || "—", receptor?.telefono || "—",
      eliminado ? "—" : dirigentes.get(bono?.dirigenteId) || "Sin asignar",
      r.estado || "Cargado",
      eliminado ? "—" : editar];
  });
  el("historial-puesto").replaceChildren(filas.length ?
    tablaResumen(["Fecha y hora", "Cupón", "Circuito", "Nombre y apellido", "DNI", "Domicilio", "Teléfono",
      "Dirigente", "Estado", "Acción"], filas) : mensajeVacio("Todavía no guardaste cupones en este puesto."));
}

async function abrirEdicion(numero) {
    const { datos } = await api("estado");
    const bono = ficha(datos, numero);
    if (!["rendido", "devuelto"].includes(bono.estado)) throw new Error("El cupón " + folio(numero) + " todavía no tiene una carga para editar.");
    if (datos.dirigentes.find((d) => d.id === bono.dirigenteId)?.cierre) throw new Error("La rendición del dirigente está cerrada.");
    if ([...new FormData(forms.talon).values()].some(Boolean) &&
        !confirm("¿Abrir este cupón y descartar los datos del formulario actual?")) return;
    reiniciarCarga();
    correccion = { numero, snapshot: JSON.stringify(bono), modoAnterior: modoCarga };
    el("estado-edicion").value = bono.estado === "rendido" ? "rendido" : "revertir";
    el("numero").value = folio(bono.numero);
    if (bono.receptor) {
      for (const k of ["nombre", "dni", "domicilio", "telefono"]) forms.talon.elements[k].value = bono.receptor[k];
      actualizarDirigentes(datos);
      elegirEntrega(dirigentesEntrega.find((d) => d.id === bono.dirigenteId));
    }
    mostrarModo();
    el("identidad").textContent = "Corrección · " + bono.circuito;
    const campo = bono.receptor ? forms.talon.elements.nombre : forms.talon.elements.motivo;
    campo.focus();
}

function mostrarEstadisticas() {
  if (!datosEstadisticas) return;
  const circuito = el("estadisticas-circuito").value;
  const resumen = estadisticasCircuitos(datosEstadisticas).filter((c) => !circuito || c.nombre === circuito);
  const metrica = (asignados, cargados, pendientes, devueltos) =>
    [asignados, cargados, pendientes, devueltos, asignados ? Math.round(cargados * 100 / asignados) + "%" : "—"];
  const valoresCircuito = (c) => [c.primeraRetirada + c.reservaRetirada, c.rendidos, c.pendientes, c.devueltos];
  const sinAsignar = (c) => [c.rendidosSinAsignar, c.devueltosSinAsignar];
  const enlace = (n, etiqueta, filtros) => {
    if (!n) return n;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "enlace-estadistica";
    b.textContent = n;
    b.setAttribute("aria-label", etiqueta + " (" + n + ")");
    b.addEventListener("click", () => mostrarDetalleEstadisticas(etiqueta, filtros));
    return b;
  };
  const total = resumen.reduce((acum, c) => [...valoresCircuito(c), ...sinAsignar(c)].map((n, i) => n + acum[i]), [0, 0, 0, 0, 0, 0]);
  const filaCircuito = (nombre, circuito, valores) => {
    const [a, r, p, d, sinR, sinD] = valores;
    return [nombre, a, r, enlace(p, "Pendientes · " + nombre, { circuito, estado: "pendiente" }), d, metrica(a, r, p, d)[4],
      enlace(sinR, "Cargados sin asignar · " + nombre, { circuito, estado: "rendido", sinAsignar: true }),
      enlace(sinD, "Devueltos sin asignar · " + nombre, { circuito, estado: "devuelto", sinAsignar: true })];
  };
  const porCircuito = resumen.map((c) => filaCircuito(c.nombre, c.nombre, [...valoresCircuito(c), ...sinAsignar(c)]));
  const porDirigente = resumen.flatMap((c) => c.dirigentes.map((d) => {
    const valores = metrica(d.rendidos + d.pendientes.length + d.devueltos, d.rendidos, d.pendientes.length, d.devueltos);
    valores[2] = enlace(d.pendientes.length, "Pendientes · " + d.nombre, { dirigenteId: d.id, estado: "pendiente" });
    return [d.nombre, c.nombre, ...valores];
  }));
  const columnas = ["Asignados", "Cargados", "Pendientes", "Devueltos", "% cargado"];
  const titulo = (texto) => {
    const h = document.createElement("h2");
    h.textContent = texto;
    return h;
  };
  el("resumen-estadisticas").replaceChildren(
    titulo("Por circuito del cupón"), tablaResumen(["Circuito del cupón", ...columnas, "Cargados sin asignar", "Devueltos sin asignar"], [...porCircuito, filaCircuito("Total", circuito, total)]),
    titulo("Por dirigente"), porDirigente.length ? tablaResumen(["Dirigente", "Circuito del dirigente", ...columnas], porDirigente)
      : mensajeVacio("No hay dirigentes registrados para este circuito."),
  );
  el("detalle-estadisticas").hidden = true;
  buscarCuponesEstadisticas();
}

const nombreEstado = { rendido: "Cargado", devuelto: "Devuelto", pendiente: "Pendiente", disponible: "Disponible" };
const normalizarBusqueda = (texto) => String(texto ?? "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();

function fichaEstadisticas(bono, dirigente) {
  const panel = el("ficha-cupon-estadisticas");
  const titulo = document.createElement("h2");
  titulo.tabIndex = -1;
  titulo.textContent = "Cupón " + folio(bono.numero);
  const r = bono.receptor;
  const cupon = document.createElement("div");
  cupon.className = "cupon-visual";
  const talon = document.createElement("div");
  talon.className = "cupon-talon";
  const encabezado = document.createElement("div");
  encabezado.className = "cupon-encabezado";
  const marca = document.createElement("span");
  marca.textContent = "Gran Gordo de Navidad";
  const identificacion = document.createElement("div");
  identificacion.className = "cupon-identificacion";
  const circuito = document.createElement("strong");
  circuito.textContent = "Circuito " + bono.circuito;
  titulo.textContent = "N.º " + folio(bono.numero);
  identificacion.append(circuito, titulo);
  encabezado.append(marca, identificacion);
  const campos = document.createElement("dl");
  campos.className = "cupon-datos";
  for (const [etiqueta, valor] of [
    ["Nombre y apellido", r?.nombre], ["DNI", r?.dni], ["Domicilio", r?.domicilio],
    ["Teléfono de contacto", r?.telefono], ["Dirigente", dirigente?.nombre || "Sin asignar"],
  ]) {
    const fila = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = etiqueta;
    const dd = document.createElement("dd");
    dd.textContent = valor || "—";
    fila.append(dt, dd);
    campos.append(fila);
  }
  talon.append(encabezado, campos);
  const arte = document.createElement("img");
  arte.src = "/cupon-arte.webp";
  arte.alt = "Arte del cupón impreso del Gran Gordo de Navidad";
  arte.width = 991;
  arte.height = 1086;
  cupon.append(talon, arte);
  const estado = mensajeVacio([nombreEstado[bono.estado], bono.reserva ? "Reserva" : "Primera entrega",
    bono.operadorCarga ? "Cargó " + bono.operadorCarga : "",
    bono.fecha ? new Date(bono.fecha).toLocaleString("es-AR") : ""].filter(Boolean).join(" · "));
  estado.className = "cupon-estado";
  const movimientos = datosEstadisticas.movimientos.filter((m) => m.accion === "Entrega de bonos"
    ? bono.numero >= m.numeros[0] && bono.numero <= (m.numeros[1] ?? m.numeros[0])
    : m.numeros.includes(bono.numero));
  const h = document.createElement("h3");
  h.textContent = "Movimientos del cupón";
  panel.replaceChildren(cupon, estado, h,
    movimientos.length ? tablaResumen(["Fecha y hora", "Movimiento", "Dirigente", "Operador", "Detalle y motivo"],
      movimientos.map((m) => [new Date(m.fecha).toLocaleString("es-AR"), m.accion, m.dirigente, m.operador || "—",
        [m.detalle, m.motivo].filter(Boolean).join(" · ") || "—"])) : mensajeVacio("Todavía no hay movimientos."));
  panel.hidden = false;
  titulo.focus();
}

function buscarCuponesEstadisticas() {
  if (!datosEstadisticas) return;
  const consulta = normalizarBusqueda(el("buscar-cupon-estadisticas").value);
  const estado = el("estado-cupon-estadisticas").value;
  const circuito = el("estadisticas-circuito").value;
  const panel = el("resultados-cupon-estadisticas");
  el("ficha-cupon-estadisticas").hidden = true;
  if (!consulta && !estado) {
    panel.replaceChildren(mensajeVacio("Ingresá un número, un nombre o un DNI para buscar."));
    return;
  }
  const porId = new Map(datosEstadisticas.dirigentes.map((d) => [d.id, d]));
  const exacto = /^\d{1,4}$/.test(consulta) && +consulta >= 1 && +consulta <= 7000;
  const dni = consulta.replace(/[.\s]/g, "");
  const numeros = estado === "disponible" ? Array.from({ length: 7000 }, (_, i) => i + 1)
    : [...new Set([...Object.keys(datosEstadisticas.bonos).map(Number), ...(exacto ? [+consulta] : [])])];
  const encontrados = [];
  for (const n of numeros) {
    const bono = ficha(datosEstadisticas, n);
    if ((estado && bono.estado !== estado) || (circuito && bono.circuito !== circuito)) continue;
    const dirigente = porId.get(bono.dirigenteId);
    const r = bono.receptor;
    const coincide = !consulta || (exacto && n === +consulta) ||
      (!exacto && [r?.nombre, dirigente?.nombre].some((s) => normalizarBusqueda(s).includes(consulta))) ||
      (/^\d{7,8}$/.test(dni) && [r?.dni, dirigente?.dni].some((s) => String(s ?? "").replace(/[.\s]/g, "") === dni));
    if (coincide) encontrados.push({ bono, dirigente });
  }
  const filas = encontrados.slice(0, 50).map(({ bono, dirigente }) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "enlace-estadistica";
    b.textContent = folio(bono.numero);
    b.setAttribute("aria-label", "Ver cupón " + folio(bono.numero));
    b.addEventListener("click", () => fichaEstadisticas(bono, dirigente));
    return [b, bono.circuito, nombreEstado[bono.estado], bono.receptor?.nombre || "—", dirigente?.nombre || "Sin asignar"];
  });
  panel.replaceChildren(mensajeVacio(encontrados.length + " resultados" + (encontrados.length > 50 ? " · se muestran los primeros 50" : "")));
  if (filas.length) panel.append(tablaResumen(["Cupón", "Circuito", "Estado", "Receptor", "Dirigente"], filas));
}

el("buscar-cupon-estadisticas").addEventListener("input", buscarCuponesEstadisticas);
el("estado-cupon-estadisticas").addEventListener("change", buscarCuponesEstadisticas);

function mostrarDetalleEstadisticas(etiqueta, { circuito, dirigenteId, estado, sinAsignar }) {
  const panel = el("detalle-estadisticas");
  const tit = document.createElement("h2");
  tit.textContent = etiqueta;
  tit.tabIndex = -1;
  const nombres = new Map(datosEstadisticas.dirigentes.map((d) => [d.id, d.nombre]));
  const filas = Object.keys(datosEstadisticas.bonos).map((numero) => ficha(datosEstadisticas, Number(numero)))
    .filter((b) => b.estado === estado && (!circuito || b.circuito === circuito) &&
      (!dirigenteId || b.dirigenteId === dirigenteId) && (!sinAsignar || !b.dirigenteId))
    .map((b) => [folio(b.numero), b.circuito, nombres.get(b.dirigenteId) || "Sin asignar"]);
  panel.replaceChildren(tit, tablaResumen(["Cupón", "Circuito", "Dirigente"], filas));
  panel.hidden = false;
  tit.focus();
}

async function actualizarEstadisticas() {
  const boton = el("actualizar-estadisticas");
  if (boton.disabled) return;
  boton.disabled = true;
  try {
    datosEstadisticas = (await api("estado")).datos;
    mostrarEstadisticas();
    el("hora-estadisticas").textContent = "Actualizado " + new Date().toLocaleTimeString("es-AR");
  } catch (error) {
    avisar(error.message, true);
  } finally {
    boton.disabled = false;
  }
}

el("actualizar-estadisticas").addEventListener("click", actualizarEstadisticas);
el("estadisticas-circuito").addEventListener("change", mostrarEstadisticas);

function padron(datos) {
  actualizarDirigentes(datos);
  const selector = forms.asignar.elements.dirigente;
  const elegido = selector.value;
  selector.replaceChildren(new Option("Seleccionar dirigente", ""));
  const tabla = document.createElement("table");
  const encabezado = tabla.createTHead().insertRow();
  for (const titulo of ["Dirigente", "DNI", "Circuito", "Asignados", "Cargados", "Pendientes"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = titulo;
    encabezado.append(th);
  }
  const cuerpo = tabla.createTBody();
  for (const c of estadisticasCircuitos(datos)) {
    for (const d of c.dirigentes.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))) {
      selector.add(new Option(d.nombre + " · " + c.nombre, d.id));
      const fila = cuerpo.insertRow();
      for (const dato of [d.nombre, d.dni || "—", c.nombre, d.pendientes.length + d.rendidos + d.devueltos, d.rendidos, d.pendientes.length]) {
        fila.insertCell().textContent = dato;
      }
    }
  }
  if (elegido) selector.value = elegido;
  el("padron").replaceChildren(tabla);
}

async function conectar() {
  const { datos } = await api("estado");
  sessionStorage.setItem(claveOperador, operador);
  historialPuesto = [];
  try { historialPuesto = JSON.parse(sessionStorage.getItem(historialClave()) || "[]"); } catch {}
  forms.acceso.hidden = true;
  nav.hidden = false;
  el("conexion").textContent = operador;
  el("cambiar-operador").hidden = false;
  padron(datos);
  mostrarHistorial(datos);
  mostrar("carga");
}

el("cambiar-operador").addEventListener("click", () => {
  if (trabajo) return;
  if ([...new FormData(forms.talon).values()].some(Boolean) && !confirm("¿Cambiar de operador y descartar el cupón sin guardar?")) return;
  reiniciarCarga();
  operador = "";
  sessionStorage.removeItem(claveOperador);
  for (const tab of ["carga", "dirigentes", "estadisticas"]) el(tab).hidden = true;
  nav.hidden = true;
  el("cambiar-operador").hidden = true;
  el("conexion").textContent = "";
  forms.acceso.hidden = false;
  forms.acceso.elements.operador.focus();
  avisar("");
});

nav.addEventListener("click", async (evento) => {
  const tab = evento.target.closest("[data-tab]")?.dataset.tab;
  if (!tab || trabajo) return;
  mostrar(tab);
  if (tab === "dirigentes") {
    try { padron((await api("estado")).datos); } catch (error) { avisar(error.message, true); }
  }
  if (tab === "estadisticas") await actualizarEstadisticas();
});

function verificarCupon(datos, numero) {
  const bono = ficha(datos, numero);
  const id = folio(numero);
  const referencia = (bono.operadorCarga ? " Por " + bono.operadorCarga : "") +
    (bono.fecha && Number.isFinite(Date.parse(bono.fecha)) ? " · " + new Date(bono.fecha).toLocaleString("es-AR") : "");
  if (bono.estado === "rendido") throw new Error("El cupón " + id + " ya está cargado." + referencia);
  if (bono.estado === "disponible") return null;
  if (bono.estado !== "pendiente") throw new Error("El cupón " + id + " figura como devuelto." + referencia);
  const dirigente = datos.dirigentes.find((d) => d.id === bono.dirigenteId);
  if (!dirigente || dirigente.cierre) throw new Error("No se puede cargar un cupón sin un dirigente habilitado.");
  return dirigente;
}

const numeroInput = el("numero");
const identidad = el("identidad");
numeroInput.addEventListener("input", () => {
  solicitudCarga = "";
  revisionNumero++;
  identidad.textContent = "";
  identidad.className = "";
  const entrego = forms.talon.elements.entrego;
  if (entregaAutomatica && entrego.value === entregaAutomatica) elegirEntrega(null);
  entregaAutomatica = "";
});

numeroInput.addEventListener("blur", async () => {
  if (!numeroInput.value || !numeroInput.validity.valid || trabajo || correccion) return;
  const revision = ++revisionNumero;
  try {
    const numero = numeroDe(numeroInput.value);
    const { datos } = await api("estado");
    if (revision !== revisionNumero || trabajo) return;
    actualizarDirigentes(datos);
    const dirigente = verificarCupon(datos, numero);
    identidad.textContent = "Disponible para registrar · " + ficha(datos, numero).circuito + " · " + (dirigente?.nombre || "Sin asignar");
    identidad.className = "";
    if (dirigente && !forms.talon.elements.entrego.value && !buscador.value.trim()) {
      entregaAutomatica = dirigente.id;
      elegirEntrega(dirigente);
    }
  } catch (error) {
    if (revision !== revisionNumero || trabajo) return;
    identidad.textContent = error.message;
    identidad.className = "error";
  }
});
numeroInput.addEventListener("keydown", (evento) => {
  if (evento.key !== "Enter") return;
  evento.preventDefault();
  if (!numeroInput.reportValidity()) return;
  if (modoCarga === "devuelto" && !correccion) forms.talon.requestSubmit();
  else forms.talon.elements.nombre.focus();
});
el("cancelar").addEventListener("click", reiniciarCarga);
forms.talon.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && !trabajo) reiniciarCarga();
});

document.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (trabajo) return;
  const form = evento.target;
  const v = Object.fromEntries(new FormData(form));
  trabajo = true;
  const botones = [...form.querySelectorAll("button")];
  botones.forEach((b) => { b.disabled = true; });
  avisar("");
  try {
    switch (form.id) {
      case "buscar-edicion":
        await abrirEdicion(numeroDe(v.numero));
        break;
      case "acceso":
        operador = v.operador.trim().replace(/\s+/g, " ").normalize("NFC");
        await conectar();
        form.reset();
        break;
      case "talon": {
        const numero = numeroDe(v.numero);
        const edicion = correccion;
        const accion = edicion ? el("estado-edicion").value : modoCarga;
        const devolucion = accion === "devuelto";
        const revertir = accion === "revertir";
        if (revertir && !confirm("¿Eliminar la carga del cupón " + folio(numero) + "? El movimiento quedará registrado.")) break;
        const solicitud = solicitudCarga ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
        const guardado = await guardar((datos) => {
          const previo = ficha(datos, numero);
          if (previo.solicitudCarga === solicitud || datos.movimientos.some((m) => m.solicitudCarga === solicitud)) return datos;
          if (edicion) {
            if (JSON.stringify(previo) !== edicion.snapshot) throw new Error("La carga cambió en otro puesto. Volvé a abrir el cupón antes de editar.");
            const quien = v.entrego ? datos.dirigentes.find((d) => d.id === v.entrego) : null;
            if (v.entrego && !quien) throw new Error("Seleccioná un dirigente registrado.");
            const asignado = datos.dirigentes.find((d) => d.id === previo.dirigenteId);
            const siguiente = corregirRendicion(datos, numero,
              revertir ? "disponible" : accion,
              { ...v, entrego: quien?.nombre ?? previo.receptor?.entrego ?? asignado?.nombre }, operador, v.motivo,
              { eliminar: revertir, dirigenteEntregaId: quien?.id });
            siguiente.movimientos[0].solicitudCarga = solicitud;
            if (!revertir) Object.assign(siguiente.bonos[numero], {
              solicitudCarga: solicitud, operadorCarga: previo.operadorCarga,
            });
            return siguiente;
          }
          const dirigente = verificarCupon(datos, numero);
          const entrego = !devolucion && v.entrego ? datos.dirigentes.find((d) => d.id === v.entrego) : dirigente;
          if (!devolucion && v.entrego && !entrego) throw new Error("Seleccioná un dirigente registrado.");
          const siguiente = rendir(datos, numero, devolucion ? "devuelto" : "rendido",
            devolucion ? null : { ...v, entrego: entrego?.nombre || "" },
            { permiteSinAsignar: true, dirigenteDevolucionId: devolucion ? v.entrego : null, dirigenteEntregaId: entrego?.id });
          siguiente.bonos[numero].operadorCarga = operador;
          siguiente.bonos[numero].solicitudCarga = solicitud;
          siguiente.movimientos[0].operador = operador;
          siguiente.movimientos[0].solicitudCarga = solicitud;
          return siguiente;
        });
        const registro = ficha(guardado, numero);
        const entrada = { numero, fecha: revertir ? new Date().toISOString() : registro.fecha, circuito: registro.circuito,
          estado: revertir ? "Eliminado" : devolucion ? "Devuelto" : edicion ? "Corregido" : "Cargado", solicitud };
        if (edicion) historialPuesto = historialPuesto.filter((r) => r.numero !== numero);
        historialPuesto.unshift(entrada);
        try { sessionStorage.setItem(historialClave(), JSON.stringify(historialPuesto)); } catch {}
        mostrarHistorial(guardado);
        reiniciarCarga();
        avisar("Cupón " + folio(numero) + (edicion ? (revertir ? " · carga eliminada. Movimiento registrado." : " · corrección guardada.")
          : (devolucion ? " registrado como devuelto." : " guardado. Listo para el siguiente.")));
        break;
      }
      case "alta":
        padron(await guardar((datos) => altaDirigente(datos, v)));
        form.reset();
        avisar("Dirigente registrado.");
        break;
      case "asignar": {
        const individual = v.modo === "individual";
        padron(await guardar((datos) => asignar(datos, v.dirigente, v.desde, individual ? v.desde : v.hasta, Boolean(v.reserva))));
        form.elements.desde.value = "";
        form.elements.hasta.value = "";
        form.elements.desde.focus();
        avisar(individual ? "Cupón " + folio(numeroDe(v.desde)) + " asignado." : "Rango asignado.");
        break;
      }
      case "importar": {
        const texto = v.archivo?.size ? await v.archivo.text() : JSON.stringify({ version: 1, datos: JSON.parse(localStorage.getItem(clave) || "null") });
        const anterior = leerRespaldo(texto);
        if (!confirm("Importar " + anterior.dirigentes.length + " dirigentes y " + Object.keys(anterior.bonos).length + " cupones a la base compartida vacía?")) break;
        padron(await guardar((datos) => {
          if (datos.dirigentes.length || Object.keys(datos.bonos).length || datos.movimientos.length) throw new Error("La importación sólo está disponible en una base vacía.");
          return anterior;
        }));
        form.reset();
        avisar("Registros importados.");
        break;
      }
    }
  } catch (error) {
    avisar(error.message, true);
  } finally {
    trabajo = false;
    botones.forEach((b) => { b.disabled = false; });
  }
});

if (operador) conectar().catch(() => sessionStorage.removeItem(claveOperador));

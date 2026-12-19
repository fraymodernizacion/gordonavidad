export const circuitos = [
  { nombre: "Norte", inicio: 1, fin: 1500, reserva: 5501 },
  { nombre: "Centro", inicio: 1501, fin: 3500, reserva: 6001 },
  { nombre: "Sur", inicio: 3501, fin: 5500, reserva: 6501 },
];

export const folio = (numero) => String(numero).padStart(4, "0");
export const clave = "gran-gordo-navidad-2026:v1";
export const estados = {
  disponible: "Disponible", pendiente: "Pendiente",
  rendido: "Talón rendido", devuelto: "Devuelto sin entregar",
};
export const inicial = () => ({ dirigentes: [], bonos: {}, movimientos: [], responsables: {} });

const limpiarDni = (valor) => String(valor ?? "").replace(/[.\s]/g, "");
const normalizar = (valor) => valor.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

function validarNombre(valor, campo) {
  const texto = String(valor ?? "").trim();
  if (texto.length > 120 || !/^\p{L}[\p{L}\p{M} .’'-]*$/u.test(texto)) {
    throw new Error(campo + ": ingresá un nombre válido, sin números ni símbolos ajenos a un nombre.");
  }
  return texto;
}

function validarDni(valor) {
  const texto = String(valor ?? "").trim();
  const dni = limpiarDni(texto);
  if (!/^\d{7,8}$/.test(texto) && !/^\d{1,2}\.\d{3}\.\d{3}$/.test(texto)) {
    throw new Error("Ingresá un DNI de 7 u 8 dígitos, con o sin puntos.");
  }
  return dni;
}

function validarReceptor(receptor, permiteSinEntrega = false) {
  const nombre = validarNombre(receptor?.nombre, "Nombre y apellido");
  const dni = validarDni(receptor?.dni);
  const domicilio = String(receptor?.domicilio ?? "").trim();
  if (domicilio.length > 180 || !/[\p{L}\d]/u.test(domicilio) || /[\p{Cc}\p{Cf}]/u.test(domicilio)) {
    throw new Error("Ingresá un domicilio válido de hasta 180 caracteres.");
  }
  const telefono = String(receptor?.telefono ?? "").trim();
  if (telefono.length > 30 || !/^\+?[\d() -]+$/.test(telefono) || !/^\d{7,15}$/.test(telefono.replace(/\D/g, ""))) {
    throw new Error("Ingresá un teléfono de 7 a 15 dígitos. Podés usar +, espacios, guiones y paréntesis.");
  }
  const entrego = permiteSinEntrega && !receptor?.entrego ? "" : validarNombre(receptor?.entrego, "Entregó el número");
  return { nombre, dni, domicilio, telefono, entrego };
}

export function altaDirigente(datos, { nombre, dni, circuito }) {
  nombre = validarNombre(nombre, "Nombre y apellido del dirigente");
  dni = String(dni ?? "").trim();
  if (dni) dni = validarDni(dni);
  if (!circuitos.some((c) => c.nombre === circuito)) throw new Error("Seleccioná un circuito válido.");
  if (dni && datos.dirigentes.some((d) => d.circuito === circuito && limpiarDni(d.dni) === dni)) {
    throw new Error("Ese DNI ya está registrado en el circuito.");
  }
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { ...datos, dirigentes: [...datos.dirigentes, { id, nombre, dni, circuito }] };
}

export function guardarResponsables(datos, circuito, filas) {
  if (!circuitos.some((c) => c.nombre === circuito)) throw new Error("Seleccioná un circuito válido.");
  if (!Array.isArray(filas) || filas.length !== 3) throw new Error("Cada circuito tiene tres lugares para responsables.");
  const dnis = new Set();
  const responsables = filas.map(({ nombre, dni }, i) => {
    if (!nombre.trim() && !dni.trim()) return null;
    const persona = { nombre: validarNombre(nombre, "Responsable " + (i + 1)), dni: validarDni(dni) };
    if (dnis.has(persona.dni)) throw new Error("Un DNI no puede repetirse entre los responsables del circuito.");
    dnis.add(persona.dni);
    return persona;
  });
  return { ...datos, responsables: { ...datos.responsables, [circuito]: responsables } };
}

export function buscarDirigentes(dirigentes, consulta) {
  const texto = normalizar(consulta);
  const dni = limpiarDni(consulta);
  return dirigentes.filter((d) => normalizar(`${d.nombre} ${d.circuito}`).includes(texto) ||
    (/^\d+$/.test(dni) && limpiarDni(d.dni).includes(dni)));
}

export function receptoresConVariosBonos(datos) {
  const porDni = new Map();
  for (const [numero, bono] of Object.entries(datos.bonos)) {
    if (bono.estado !== "rendido") continue;
    const dni = limpiarDni(bono.receptor?.dni);
    if (!/^\d{7,9}$/.test(dni)) continue;
    if (!porDni.has(dni)) porDni.set(dni, { dni, nombres: new Set(), numeros: [] });
    const grupo = porDni.get(dni);
    if (bono.receptor.nombre) grupo.nombres.add(bono.receptor.nombre);
    grupo.numeros.push(Number(numero));
  }
  return [...porDni.values()]
    .filter((grupo) => grupo.numeros.length > 1)
    .map((grupo) => ({ ...grupo, nombres: [...grupo.nombres], numeros: grupo.numeros.sort((a, b) => a - b) }))
    .sort((a, b) => b.numeros.length - a.numeros.length || a.dni.localeCompare(b.dni));
}

export function estadisticasCircuitos(datos) {
  const porId = new Map(datos.dirigentes.map((d) => [d.id, { ...d, pendientes: [], rendidos: 0, devueltos: 0 }]));
  const resumen = circuitos.map((c) => ({
    ...c, primera: c.fin - c.inicio + 1, primeraRetirada: 0, reservaRetirada: 0,
    rendidos: 0, devueltos: 0, pendientes: 0, rendidosSinAsignar: 0, devueltosSinAsignar: 0, dirigentes: [],
  }));
  const porCircuito = new Map(resumen.map((c) => [c.nombre, c]));
  for (const d of porId.values()) porCircuito.get(d.circuito)?.dirigentes.push(d);
  for (const [numero, b] of Object.entries(datos.bonos)) {
    const d = porId.get(b.dirigenteId);
    const c = porCircuito.get(ficha(datos, +numero).circuito);
    if (!d) {
      if (b.estado === "rendido") c.rendidosSinAsignar++;
      if (b.estado === "devuelto") c.devueltosSinAsignar++;
      continue;
    }
    if (+numero > 5500) c.reservaRetirada++;
    else c.primeraRetirada++;
    if (b.estado === "pendiente") {
      c.pendientes++;
      d.pendientes.push(+numero);
    } else if (b.estado === "rendido") {
      c.rendidos++;
      d.rendidos++;
    } else if (b.estado === "devuelto") {
      c.devueltos++;
      d.devueltos++;
    }
  }
  return resumen;
}

export function numeroDe(valor) {
  const texto = String(valor).trim();
  if (!/^\d{1,4}$/.test(texto) || +texto < 1 || +texto > 7000) {
    throw new Error("Ingresá un número de bono entre 0001 y 7000.");
  }
  return +texto;
}

export function ficha(datos, numero) {
  const reserva = numero > 5500;
  const circuito = circuitos.find((c) => reserva
    ? numero >= c.reserva && numero < c.reserva + 500
    : numero >= c.inicio && numero <= c.fin);
  return { numero, reserva, circuito: circuito.nombre, estado: "disponible", ...datos.bonos[numero] };
}

function registrar(datos, bonos, accion, dirigente, numeros, extra = {}) {
  return {
    ...datos,
    bonos,
    movimientos: [{ fecha: new Date().toISOString(), accion, dirigente: dirigente.nombre, numeros, ...extra }, ...datos.movimientos],
  };
}

export function sugerirRango(datos, dirigenteId, cantidad, incluirReserva) {
  const dirigente = datos.dirigentes.find((d) => d.id === dirigenteId);
  if (!dirigente) throw new Error("Seleccioná un dirigente para sugerir un rango.");
  if (dirigente.cierre) throw new Error("La rendición del dirigente está cerrada.");
  const solicitado = String(cantidad).trim();
  const total = Number(solicitado);
  if (!/^\d{1,4}$/.test(solicitado) || total < 1 || total > 7000) {
    throw new Error("Ingresá una cantidad entera mayor que cero.");
  }
  const c = circuitos.find((item) => item.nombre === dirigente.circuito);
  const tramos = [[c.inicio, c.fin, false]];
  if (incluirReserva) tramos.push([c.reserva, c.reserva + 499, true]);
  let mayor = 0;
  for (const [inicio, fin, reserva] of tramos) {
    let libres = 0;
    for (let numero = inicio; numero <= fin; numero++) {
      libres = datos.bonos[numero] ? 0 : libres + 1;
      mayor = Math.max(mayor, libres);
      if (libres === total) return { desde: numero - total + 1, hasta: numero, reserva, circuito: c.nombre };
    }
  }
  throw new Error(`En ${c.nombre} no hay un rango libre de ${total} bonos consecutivos. El mayor bloque disponible es de ${mayor}.`);
}

export function asignar(datos, dirigenteId, desde, hasta, confirmaReserva) {
  const dirigente = datos.dirigentes.find((d) => d.id === dirigenteId);
  if (!dirigente) throw new Error("Seleccioná un dirigente.");
  if (dirigente.cierre) throw new Error("La rendición del dirigente está cerrada. Reabrila antes de asignar bonos.");
  const inicio = numeroDe(desde);
  const fin = numeroDe(hasta || desde);
  if (fin < inicio) throw new Error("Hasta debe ser igual o mayor que Desde.");
  const bonos = { ...datos.bonos };
  for (let numero = inicio; numero <= fin; numero++) {
    const bono = ficha(datos, numero);
    if (bono.estado !== "disponible") {
      const responsable = datos.dirigentes.find((d) => d.id === bono.dirigenteId);
      const destinatario = responsable ? `a ${responsable.nombre}` : "a un dirigente sin identificar";
      throw new Error(`El bono ${folio(numero)} ya se entregó ${destinatario} (circuito ${bono.circuito}). Estado: ${estados[bono.estado]}. No se registró la entrega.`);
    }
    if (bono.circuito !== dirigente.circuito) {
      throw new Error(`El bono ${folio(numero)} corresponde a ${bono.circuito}. No se asignó el rango.`);
    }
    if (bono.reserva && !confirmaReserva) throw new Error("Confirmá la entrega de bonos de reserva.");
    bonos[numero] = { estado: "pendiente", dirigenteId };
  }
  return registrar(datos, bonos, "Entrega de bonos", dirigente, [inicio, fin]);
}

function dirigenteDeCupon(datos, bono, id, mismoCircuito = true) {
  const dirigente = datos.dirigentes.find((d) => d.id === id);
  if (!dirigente) throw new Error("Seleccioná un dirigente registrado.");
  if (mismoCircuito && dirigente.circuito !== bono.circuito) throw new Error("Elegí un dirigente del circuito " + bono.circuito + ".");
  if (dirigente.cierre) throw new Error("La rendición del dirigente está cerrada.");
  return dirigente;
}

export function rendir(datos, numero, tipo, receptor, { permiteSinAsignar = false, dirigenteDevolucionId, dirigenteEntregaId } = {}) {
  numero = numeroDe(numero);
  if (tipo !== "rendido" && tipo !== "devuelto") throw new Error("Seleccioná un tipo de rendición válido.");
  const bono = ficha(datos, numero);
  const sinAsignar = permiteSinAsignar && bono.estado === "disponible";
  if (bono.estado !== "pendiente" && !sinAsignar) throw new Error(`El bono ${folio(numero)} no está pendiente de rendición.`);
  const idDevolucion = tipo === "devuelto" ? dirigenteDevolucionId : null;
  if (idDevolucion && bono.dirigenteId && bono.dirigenteId !== idDevolucion) {
    throw new Error("La devolución debe registrarse al dirigente asignado al cupón.");
  }
  const id = (tipo === "rendido" ? dirigenteEntregaId : idDevolucion) || bono.dirigenteId;
  const dirigente = id ? dirigenteDeCupon(datos, bono, id, tipo === "devuelto") : null;
  if (bono.dirigenteId && bono.dirigenteId !== id) dirigenteDeCupon(datos, bono, bono.dirigenteId);
  const registro = { dirigenteId: dirigente?.id ?? null, estado: tipo, fecha: new Date().toISOString() };
  if (dirigente && registro.dirigenteId !== bono.dirigenteId) registro.dirigentePrevio = bono.dirigenteId ?? null;
  if (tipo === "rendido") registro.receptor = validarReceptor(dirigente ? { ...receptor, entrego: dirigente.nombre } : receptor, sinAsignar);
  return registrar(datos, { ...datos.bonos, [numero]: registro }, estados[tipo], dirigente || { nombre: "Sin asignar" }, [numero]);
}

function identificacionOperador(operador, motivo) {
  const nombre = validarNombre(operador, "Operador");
  const detalle = String(motivo ?? "").trim();
  if (detalle.length < 3 || detalle.length > 240) throw new Error("Ingresá un motivo de 3 a 240 caracteres.");
  return { operador: nombre, motivo: detalle };
}

export function corregirRendicion(datos, numero, tipo, receptor, operador, motivo, { dirigenteEntregaId, eliminar = false } = {}) {
  numero = numeroDe(numero);
  const bono = ficha(datos, numero);
  if (!["rendido", "devuelto"].includes(bono.estado)) throw new Error("El bono todavía no tiene una rendición registrada.");
  if (!["pendiente", "rendido", "devuelto", "disponible"].includes(tipo)) throw new Error("Seleccioná un estado válido.");
  let dirigente = datos.dirigentes.find((d) => d.id === bono.dirigenteId);
  if (dirigente?.cierre) throw new Error("Reabrí la rendición del dirigente antes de corregir un bono.");
  const auditoria = identificacionOperador(operador, motivo);
  if (eliminar) {
    const previo = Object.hasOwn(bono, "dirigentePrevio") ? bono.dirigentePrevio
      : (bono.asignadoEnDevolucion ? null : bono.dirigenteId);
    const asignado = previo ? dirigenteDeCupon(datos, bono, previo) : null;
    const bonos = { ...datos.bonos };
    if (asignado) bonos[numero] = { dirigenteId: asignado.id, estado: "pendiente" };
    else delete bonos[numero];
    return registrar(datos, bonos, "Eliminación de carga", dirigente || { nombre: "Sin asignar" }, [numero], {
      ...auditoria, detalle: estados[bono.estado] + " → " + estados[asignado ? "pendiente" : "disponible"],
    });
  }
  if ((!dirigente && tipo === "pendiente") || (dirigente && tipo === "disponible" && !bono.asignadoEnDevolucion)) {
    throw new Error("El estado no coincide con la asignación del bono.");
  }
  if (tipo === "rendido" && dirigenteEntregaId) dirigente = dirigenteDeCupon(datos, bono, dirigenteEntregaId, false);
  const registro = { dirigenteId: dirigente?.id ?? null, estado: tipo, fecha: new Date().toISOString() };
  const cambioDirigente = registro.dirigenteId !== bono.dirigenteId;
  if (Object.hasOwn(bono, "dirigentePrevio")) registro.dirigentePrevio = bono.dirigentePrevio;
  else if (cambioDirigente) registro.dirigentePrevio = bono.asignadoEnDevolucion ? null : (bono.dirigenteId ?? null);
  if (bono.asignadoEnDevolucion) registro.asignadoEnDevolucion = true;
  if (tipo === "rendido") registro.receptor = validarReceptor(dirigente ? { ...receptor, entrego: dirigente.nombre } : receptor, !dirigente);
  const camposCambiados = Object.keys(registro.receptor || {}).filter((key) => registro.receptor[key] !== bono.receptor?.[key]);
  if (cambioDirigente) camposCambiados.push("dirigente");
  if (tipo === bono.estado && !camposCambiados.length) throw new Error("No hay cambios para guardar.");
  const etiquetas = { nombre: "nombre", dni: "DNI", domicilio: "domicilio", telefono: "teléfono", entrego: "dirigente", dirigente: "dirigente" };
  const cambio = tipo === bono.estado ? "Campos corregidos: " + camposCambiados.map((key) => etiquetas[key]).join(", ")
    : estados[bono.estado] + " → " + estados[tipo];
  const bonos = { ...datos.bonos, [numero]: registro };
  if (tipo === "disponible") delete bonos[numero];
  return registrar(datos, bonos, "Corrección de rendición", dirigente || { nombre: "Sin asignar" }, [numero], {
    ...auditoria, detalle: cambio,
  });
}

export function cambiarCierre(datos, id, cerrar, operador, motivo) {
  const dirigente = datos.dirigentes.find((d) => d.id === id);
  if (!dirigente || Boolean(dirigente.cierre) === cerrar) throw new Error("No se puede cambiar el cierre de este dirigente.");
  const audit = cerrar ? { operador: validarNombre(operador, "Operador") } : identificacionOperador(operador, motivo);
  const lote = Object.values(datos.bonos).filter((b) => b.dirigenteId === id);
  if (cerrar && (!lote.length || lote.some((b) => b.estado === "pendiente"))) {
    throw new Error("Para cerrar, el dirigente debe tener bonos asignados y ninguno pendiente.");
  }
  const cierre = cerrar ? {
    fecha: new Date().toISOString(), operador: audit.operador, retirados: lote.length,
    rendidos: lote.filter((b) => b.estado === "rendido").length,
    devueltos: lote.filter((b) => b.estado === "devuelto").length,
  } : null;
  const siguiente = { ...datos, dirigentes: datos.dirigentes.map((d) => d.id === id ? { ...d, cierre } : d) };
  return registrar(siguiente, datos.bonos, cerrar ? "Cierre de dirigente" : "Reapertura de dirigente", dirigente, [], audit);
}

export function leerRespaldo(texto) {
  const objeto = (valor) => valor && typeof valor === "object" && !Array.isArray(valor);
  const cadena = (valor) => typeof valor === "string";
  const fechaValida = (valor) => cadena(valor) && Number.isFinite(Date.parse(valor));
  const invalido = () => { throw new Error("El archivo no es un respaldo válido del Gordo de Navidad."); };
  let respaldo;
  try { respaldo = JSON.parse(texto); } catch { invalido(); }
  if (!objeto(respaldo)) invalido();
  const { version, datos } = respaldo;
  if (version !== 1 || !objeto(datos) || !Array.isArray(datos.dirigentes) ||
      !Array.isArray(datos.movimientos) || !objeto(datos.bonos)) invalido();
  if (datos.responsables !== undefined) {
    if (!objeto(datos.responsables)) invalido();
    for (const [circuito, filas] of Object.entries(datos.responsables)) {
      if (!circuitos.some((c) => c.nombre === circuito) || !Array.isArray(filas) || filas.length !== 3) invalido();
      const dnis = new Set();
      for (const persona of filas) {
        if (persona === null) continue;
        if (!objeto(persona) || !cadena(persona.nombre) || !persona.nombre.trim() ||
            !cadena(persona.dni) || !/^\d{7,8}$/.test(persona.dni) || dnis.has(persona.dni)) invalido();
        dnis.add(persona.dni);
      }
    }
  }
  const ids = new Map();
  for (const d of datos.dirigentes) {
    if (!objeto(d) || !cadena(d.id) || !d.id || ids.has(d.id) || !cadena(d.nombre) ||
        !circuitos.some((c) => c.nombre === d.circuito) || (d.dni != null && !cadena(d.dni))) invalido();
    if (d.cierre && (!objeto(d.cierre) || !fechaValida(d.cierre.fecha) || !cadena(d.cierre.operador) ||
        !["retirados", "rendidos", "devueltos"].every((k) => Number.isSafeInteger(d.cierre[k]) && d.cierre[k] >= 0))) invalido();
    ids.set(d.id, d);
  }
  for (const [numero, b] of Object.entries(datos.bonos)) {
    if (!/^[1-9]\d{0,3}$/.test(numero) || +numero > 7000 || !objeto(b) ||
        !["pendiente", "rendido", "devuelto"].includes(b.estado)) invalido();
    const sinAsignar = b.dirigenteId === null && b.estado !== "pendiente";
    if (!sinAsignar && !ids.has(b.dirigenteId)) invalido();
    if (b.estado === "pendiente" && ficha(inicial(), +numero).circuito !== ids.get(b.dirigenteId).circuito) invalido();
    if (b.estado === "rendido" && (!objeto(b.receptor) ||
        !["nombre", "dni", "domicilio", "telefono", "entrego"].every((k) => cadena(b.receptor[k])))) invalido();
  }
  for (const m of datos.movimientos) {
    if (!objeto(m) || !fechaValida(m.fecha) || !cadena(m.accion) || !cadena(m.dirigente) || !Array.isArray(m.numeros) ||
        m.numeros.length > 2 || !m.numeros.every((n) => Number.isInteger(n) && n >= 1 && n <= 7000) ||
        (m.accion === "Entrega de bonos" && (!m.numeros.length || (m.numeros[1] ?? m.numeros[0]) < m.numeros[0]))) invalido();
  }
  const porDirigente = new Map();
  for (const b of Object.values(datos.bonos)) {
    if (!porDirigente.has(b.dirigenteId)) porDirigente.set(b.dirigenteId, []);
    porDirigente.get(b.dirigenteId).push(b);
  }
  for (const d of datos.dirigentes) {
    if (!d.cierre) continue;
    const lote = porDirigente.get(d.id) || [];
    if (!lote.length || d.cierre.retirados !== lote.length ||
        d.cierre.rendidos !== lote.filter((b) => b.estado === "rendido").length ||
        d.cierre.devueltos !== lote.filter((b) => b.estado === "devuelto").length ||
        d.cierre.rendidos + d.cierre.devueltos !== lote.length) invalido();
  }
  return datos;
}

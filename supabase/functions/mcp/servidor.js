// Conector MCP de Mis Finanzas.
// Cada persona entra con su propia cuenta (servidor OAuth 2.1 de Supabase + página de consentimiento de la app,
// que exige la doble autenticación). Con ese token se leen y guardan sus datos: las reglas RLS de la base
// de datos siguen decidiendo qué ve cada uno. No se usa ninguna llave maestra.
// Los cálculos son los mismos de la app (../_shared/nucleo.js).
import '../_shared/nucleo.js';

const N = globalThis.FinNucleo;
const PROTOCOLOS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const VERSION = '1.0.0';
const MES = { type: 'string', pattern: '^\\d{4}-\\d{2}$', description: 'Mes en formato AAAA-MM. Por defecto, el mes actual.' };
const MONTO = { type: 'integer', minimum: 1, description: 'Monto en pesos chilenos, sin puntos ni decimales.' };
const FECHA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Fecha AAAA-MM-DD. Por defecto, hoy.' };

const INSTRUCCIONES = `Finanzas personales del usuario en la app Mis Finanzas (Chile). Todos los montos son pesos chilenos (CLP) enteros.
- "Te queda" = ingresos + lo que otras personas le deben de sus gastos del mes − gastos del mes − transferencias.
- Las compras con tarjeta de crédito cuentan en el mes en que se cobran (el de su estado de cuenta), no en el día de compra.
- Para registrar, usa primero datos_para_registrar para conocer sus tarjetas, personas y pagos fijos, y confirma con el usuario los datos antes de guardar.`;

const HERRAMIENTAS = [
  { name: 'resumen_mes', title: 'Resumen del mes', lectura: true,
    description: 'La cuenta del mes como la muestra Inicio: ingresos, lo que te deben, gastos, transferencias, cuánto te queda, cuánto falta pagar y los gastos por categoría.',
    inputSchema: { type: 'object', properties: { mes: MES } } },
  { name: 'por_pagar', title: 'Por pagar', lectura: true,
    description: 'Lo que falta pagar en el mes: cada tarjeta (con su vencimiento), los pagos fijos pendientes, lo que debes a otras personas y lo atrasado de meses anteriores.',
    inputSchema: { type: 'object', properties: { mes: MES } } },
  { name: 'movimientos_mes', title: 'Movimientos del mes', lectura: true,
    description: 'Todo lo que cuenta en el mes, como la pestaña Movimientos: lo registrado día a día, las cuotas y fijos de tarjetas, ajustes del estado de cuenta, fijos por pagar y lo que debes a otros. Se puede filtrar por medio de pago.',
    inputSchema: { type: 'object', properties: { mes: MES, medio: { type: 'string', enum: ['debito', 'credito', 'efectivo'], description: 'Solo los gastos con este medio de pago.' } } } },
  { name: 'me_deben', title: 'Me deben', lectura: true,
    description: 'Lo que cada persona te debe de tus gastos divididos: lo del mes, lo atrasado y los pagos que ya te hicieron.',
    inputSchema: { type: 'object', properties: { mes: MES } } },
  { name: 'yo_debo', title: 'Yo debo', lectura: true,
    description: 'Lo que le debes a cada persona por compras hechas con su tarjeta: lo del mes, lo atrasado y lo que ya le pagaste.',
    inputSchema: { type: 'object', properties: { mes: MES } } },
  { name: 'datos_para_registrar', title: 'Tarjetas, personas y pagos fijos', lectura: true,
    description: 'Las tarjetas, personas, categorías usadas y pagos fijos del usuario. Úsalo antes de registrar algo para usar los nombres correctos.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'registrar_gasto', title: 'Registrar un gasto',
    description: 'Registra una compra. Con tarjeta de crédito se puede indicar la tarjeta y las cuotas; la compra cuenta en el mes en que se cobra.',
    inputSchema: { type: 'object', required: ['monto'], properties: {
      monto: { ...MONTO, description: 'Monto total de la compra en pesos.' },
      descripcion: { type: 'string', maxLength: 120, description: 'Qué se compró, por ejemplo "Zapatillas".' },
      categoria: { type: 'string', maxLength: 40, description: 'Por ejemplo Comida, Supermercado, Bencina, Compras, Cuentas, Salud.' },
      medio: { type: 'string', enum: ['debito', 'credito', 'efectivo'], description: 'Cómo se pagó. Por defecto, débito.' },
      tarjeta: { type: 'string', description: 'Nombre de la tarjeta, si fue con crédito.' },
      cuotas: { type: 'integer', minimum: 1, maximum: 72, description: 'Número de cuotas, si fue con crédito. Por defecto, 1.' },
      valor_cuota: { type: 'integer', minimum: 1, description: 'Valor de cada cuota, si tiene interés. Si no se indica, se divide el total.' },
      fecha: FECHA,
      mes_cobro: { ...MES, description: 'Mes en que se cobra (crédito). Si no se indica, se estima con el cierre de la tarjeta.' } } } },
  { name: 'registrar_ingreso', title: 'Registrar un ingreso',
    description: 'Registra plata que le entró al usuario: sueldo, una venta, etc. Con mensual=true queda como ingreso fijo y cuenta solo todos los meses desde esa fecha.',
    inputSchema: { type: 'object', required: ['monto'], properties: { monto: MONTO, categoria: { type: 'string', maxLength: 40, description: 'Por ejemplo Sueldo.' }, descripcion: { type: 'string', maxLength: 120 }, fecha: FECHA, mensual: { type: 'boolean', description: 'Se repite todos los meses, como el sueldo. Por defecto, no.' } } } },
  { name: 'registrar_transferencia', title: 'Registrar una transferencia',
    description: 'Registra plata que el usuario le pasó a otra persona.',
    inputSchema: { type: 'object', required: ['monto', 'persona'], properties: { monto: MONTO, persona: { type: 'string', maxLength: 60 }, descripcion: { type: 'string', maxLength: 120 }, fecha: FECHA } } },
  { name: 'pagar', title: 'Marcar un pago como pagado',
    description: 'Registra el pago de una tarjeta, un pago fijo o una cuota en un mes. Al pagar el total de una tarjeta, sus cuotas del mes quedan pagadas.',
    inputSchema: { type: 'object', required: ['pago'], properties: { pago: { type: 'string', description: 'Nombre del pago (por ejemplo "Pago Bci", "Arriendo") o su id.' }, mes: MES, monto: { ...MONTO, description: 'Monto pagado. Por defecto, lo que falta pagar.' }, fecha: FECHA } } },
  { name: 'registrar_deuda', title: 'Agregar una deuda',
    description: 'Registra algo que el usuario le debe a una persona (aparece en Yo debo). Puede pagarse de una vez o en cuotas; cada cuota cuenta como gasto en su mes. Si la persona no existe, se crea.',
    inputSchema: { type: 'object', required: ['persona', 'descripcion', 'monto'], properties: {
      persona: { type: 'string', maxLength: 40, description: 'A quién le debe.' },
      descripcion: { type: 'string', maxLength: 60, description: 'Qué le debe, por ejemplo "Entradas del concierto".' },
      monto: { ...MONTO, description: 'Monto total de la deuda en pesos.' },
      cuotas: { type: 'integer', minimum: 1, maximum: 72, description: 'En cuántas cuotas se la paga. Por defecto, 1.' },
      mes: { ...MES, description: 'Mes en que se paga (la primera cuota). Por defecto, el mes actual.' } } } },
  { name: 'me_pagaron', title: 'Registrar que una persona te pagó',
    description: 'Registra un pago recibido de una persona que te debía (Me deben).',
    inputSchema: { type: 'object', required: ['persona'], properties: { persona: { type: 'string' }, monto: { ...MONTO, description: 'Por defecto, lo que te debe del mes.' }, mes: MES } } },
  { name: 'pagar_a_persona', title: 'Registrar que le pagaste a una persona',
    description: 'Registra un pago a una persona a la que le debes por su tarjeta (Yo debo). No se suma de nuevo a tus gastos.',
    inputSchema: { type: 'object', required: ['persona'], properties: { persona: { type: 'string' }, monto: { ...MONTO, description: 'Por defecto, lo que le debes del mes.' }, mes: MES } } },
];

class ErrorUsuario extends Error {}

export function crearServidor({ supabaseUrl, anonKey, zona = 'America/Santiago', fetchImpl = (...a) => fetch(...a) }) {
  const U = N.util;
  U.usarZona(zona);
  const sb = supabaseUrl.replace(/\/+$/, '');
  const recurso = `${sb}/functions/v1/mcp`;
  const metadatos = `${recurso}/.well-known/oauth-protected-resource`;
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id' };
  const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors, ...extra } });
  const sinPermiso = desc => json({ error: 'invalid_token', error_description: desc }, 401, { 'WWW-Authenticate': `Bearer resource_metadata="${metadatos}"` });
  const payload = t => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } };

  async function rest(token, path, opts = {}) {
    const r = await fetchImpl(`${sb}/rest/v1/${path}`, { ...opts, headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || `Error ${r.status} al leer tus datos`); }
    const txt = await r.text(); return txt ? JSON.parse(txt) : null;
  }
  // Los datos del usuario, con las mismas funciones de la app para calcular y guardar
  async function contexto(token) {
    const S = { items: new Map() };
    for (let off = 0; ; off += 1000) {
      const filas = await rest(token, `items?select=id,data,deleted&deleted=is.false&order=id&limit=1000&offset=${off}`);
      for (const f of filas) if (f.data?.kind) S.items.set(f.id, f.data);
      if (filas.length < 1000) break;
    }
    const guardar = fila => rest(token, 'items?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([fila]) });
    const saveRec = async obj => { obj.id = obj.id || U.uuid(); obj.mod = Date.now(); await guardar({ id: obj.id, data: obj, deleted: false }); S.items.set(obj.id, obj); return obj; };
    const delRec = async id => { await guardar({ id, data: {}, deleted: true }); S.items.delete(id); };
    return { S, F: N.crear(S, { saveRec, delRec }), saveRec };
  }

  // ---------- Ayudas para las herramientas
  const mesDe = a => {
    if (a.mes && !/^\d{4}-(0[1-9]|1[0-2])$/.test(a.mes)) throw new ErrorUsuario('El mes debe tener el formato AAAA-MM, por ejemplo 2026-11.');
    return a.mes || U.hoy().slice(0, 7);
  };
  const fechaDe = a => {
    if (a.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(a.fecha)) throw new ErrorUsuario('La fecha debe tener el formato AAAA-MM-DD.');
    return a.fecha || U.hoy();
  };
  const montoDe = (v, nombre = 'El monto') => { const n = Math.round(+v); if (!(n > 0)) throw new ErrorUsuario(`${nombre} debe ser un número mayor que cero, en pesos.`); return n; };
  const limpio = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));
  const fechaCorta = d => (d ? `${+d.slice(8, 10)}/${+d.slice(5, 7)}` : '');
  // Busca por nombre exacto, después parecido y después contenido
  function buscar(lista, texto, nombreDe, F) {
    const t = String(texto || '').trim();
    if (!t) return null;
    return lista.find(x => x.id === t) || lista.find(x => F.mismoNombre(nombreDe(x), t)) || lista.find(x => F.nombreParecido(nombreDe(x), t))
      || lista.find(x => nombreDe(x).toLowerCase().includes(t.toLowerCase())) || null;
  }
  const tarjetaDe = (F, nombre) => {
    const ts = F.tarjetas();
    if (!nombre) {
      if (ts.length === 1) return ts[0];
      throw new ErrorUsuario(ts.length ? `Indica con qué tarjeta: ${ts.map(t => t.nombre).join(', ')}.` : 'No hay tarjetas registradas. Agrégala primero en la app.');
    }
    const t = buscar(ts, nombre, x => x.nombre, F);
    if (!t) throw new ErrorUsuario(`No encontré la tarjeta "${nombre}". Las tarjetas son: ${ts.map(x => x.nombre).join(', ') || 'ninguna'}.`);
    return t;
  };
  const personaDe = (F, nombre) => {
    const ps = F.personas(), p = buscar(ps, nombre, x => x.nombre, F);
    if (!p) throw new ErrorUsuario(`No encontré a "${nombre}". Las personas son: ${ps.map(x => x.nombre).join(', ') || 'ninguna'}.`);
    return p;
  };

  // ---------- Herramientas: cada una devuelve un texto para leer y los datos completos
  const ejecutar = {
    resumen_mes(F, a) {
      const m = mesDe(a), r = F.resumenMes(m), pp = F.filasPorPagar(m);
      const datos = { mes: m, ingresos: r.I, ingresos_fijos_por_recibir: r.IP, te_deben: r.MD, te_deben_por_recibir: r.MDpend, gastos_del_mes: r.G, gastos_fijos_sin_marcar: r.GP, transferencias: r.T,
        te_queda: r.bal, te_queda_pagando_todo_lo_que_vence: r.queda, por_pagar: pp.pp.total, pagado: pp.pp.pagado, atrasado_meses_anteriores: pp.atrasado,
        gastos_por_categoria: U.group(r.gastos, x => x.categoria || 'Otros').map(([categoria, monto, cantidad]) => ({ categoria, monto, cantidad })) };
      const texto = [`${U.mesLabel(m)}`, `Ingresos ${U.clp(r.I)}${r.IP ? ` (falta recibir ${U.clp(r.IP)})` : ''}`, r.MD ? `Te deben + ${U.clp(r.MD)}${r.MDpend ? ` (por recibir ${U.clp(r.MDpend)})` : ''}` : '',
        `Gastos del mes − ${U.clp(r.G)}`, r.T ? `Transferencias − ${U.clp(r.T)}` : '', `Te queda ${U.clp(r.bal)}`,
        `Por pagar ${U.clp(pp.pp.total)} (pagado ${U.clp(pp.pp.pagado)})`, pp.atrasado ? `Atrasado de meses anteriores ${U.clp(pp.atrasado)}` : ''].filter(Boolean).join('\n');
      return { texto, datos };
    },
    por_pagar(F, a) {
      const m = mesDe(a), pp = F.filasPorPagar(m);
      const filas = pp.filas.map(f => limpio({ tipo: f.tipo, nombre: f.nombre, por_pagar: f.monto, estado: f.estado[1], vence: f.vence, pagado: f.pagado, detalle: f.detalle }));
      const atrasos = pp.atrasos.map(x => ({ nombre: x.p.nombre, mes: x.mes, falta: x.falta }));
      const texto = [`Por pagar en ${U.mesLabel(m)}: ${U.clp(pp.pp.total)} (pagado ${U.clp(pp.pp.pagado)} de ${U.clp(pp.total)})`,
        ...pp.filas.map(f => `- ${f.nombre}: ${f.monto ? U.clp(f.monto) : '$0'} · ${f.estado[1]}`),
        ...(atrasos.length ? [`Atrasado de meses anteriores (no sumado arriba): ${U.clp(pp.atrasado)}`, ...atrasos.map(x => `- ${x.nombre} (${U.mesLabel(x.mes)}): ${U.clp(x.falta)}`)] : [])].join('\n');
      return { texto, datos: { mes: m, por_pagar: pp.pp.total, pagado: pp.pp.pagado, total_del_mes: pp.total, filas, atrasado: pp.atrasado, atrasos } };
    },
    movimientos_mes(F, a) {
      const m = mesDe(a), L = F.lineasDelMes(m, a.medio || '');
      const datos = {
        mes: m, medio: a.medio || 'todos', totales: { gastos: L.G, ingresos: L.I, transferencias: L.T },
        registrados: L.registrados.map(x => limpio({ id: x.id, fecha: x.fecha, tipo: x.tipo, descripcion: x.nota, categoria: x.categoria, medio: x.medio, tarjeta: F.nombreTarjeta(x.tarjetaId),
          persona: x.persona || F.nombrePersona(x.personaId), monto: x.monto, se_cobra_en: x.tipo === 'gasto' && F.mesDeGasto(x) !== (x.fecha || '').slice(0, 7) ? F.mesDeGasto(x) : undefined,
          no_suma_a_gastos: x.tipo === 'pago_tarjeta' || x.pagoDeuda ? true : undefined })),
        cuotas_y_fijos_de_tarjetas: L.cuotas.map(p => limpio({ id: p.id, nombre: p.nombre, tarjeta: F.nombreTarjeta(p.tarjetaId), cuota: p.cuotasTotal ? `${F.cuotaDelMes(p, m)} de ${p.cuotasTotal}` : 'fijo', monto: L.montoCuota(p), pagada: !!F.pagoMov(p, m) })),
        ingresos_fijos_por_recibir: L.porRecibir,
        ajustes_estado_de_cuenta: L.ajustes.map(x => ({ tarjeta: F.nombreTarjeta(x.tarjetaId), monto: x.monto })),
        fijos_por_pagar: L.fijos.map(x => ({ id: x.p.id, nombre: x.p.nombre, tipo: x.p.tipo, monto: F.montoPago(x.p, m), vence: F.vencimiento(x.p, m) })),
        yo_debo: L.deudas.map(d => ({ id: d.id, nombre: d.nombre, persona: F.nombrePersona(d.personaId), monto: d.monto })),
      };
      const texto = `${U.mesLabel(m)}${a.medio ? ` (solo ${U.MEDIOS[a.medio].toLowerCase()})` : ''}: gastos ${U.clp(L.G)}, ingresos ${U.clp(L.I)}, transferencias ${U.clp(L.T)}. `
        + `${datos.registrados.length} registrados, ${datos.cuotas_y_fijos_de_tarjetas.length} cuotas y fijos de tarjetas, ${datos.fijos_por_pagar.length} fijos por pagar, ${datos.yo_debo.length} deudas.`;
      return { texto, datos };
    },
    me_deben(F, a) {
      const m = mesDe(a);
      const personas = F.cuentaPersonas(m).filter(c => c.delMes.length || c.abonosMes.length || c.atrasado).map(c => ({
        persona: c.t.nombre, este_mes: c.mes, atrasado: c.atrasado, total: c.total,
        detalle: c.delMes.map(d => limpio({ nombre: d.nombre, monto: d.monto, porcentaje: d.pct })), pagos_recibidos: c.abonosMes.map(x => ({ fecha: x.fecha, monto: x.monto })) }));
      const texto = personas.length ? personas.map(p => `- ${p.persona}: ${U.clp(p.este_mes)} este mes${p.atrasado ? `, ${U.clp(p.atrasado)} atrasado` : ''}`).join('\n') : `Nadie te debe en ${U.mesLabel(m)}.`;
      return { texto, datos: { mes: m, personas } };
    },
    yo_debo(F, a) {
      const m = mesDe(a);
      const personas = F.cuentaDeudas(m).filter(c => c.delMes.length || c.pagosMes.length || c.atrasado).map(c => ({
        persona: c.t.nombre, este_mes: c.mes, atrasado: c.atrasado, total: c.total,
        detalle: c.delMes.map(d => limpio({ id: d.id, nombre: d.nombre, monto: d.monto, cuota: d.cuotasTotal > 1 ? `${F.cuotaDelMes(d, m)} de ${d.cuotasTotal}` : undefined })),
        pagos: c.pagosMes.map(x => ({ fecha: x.fecha, monto: x.monto })) }));
      const texto = personas.length ? personas.map(p => `- ${p.persona}: ${U.clp(p.este_mes)} este mes${p.atrasado ? `, ${U.clp(p.atrasado)} atrasado` : ''}`).join('\n') : `No le debes a nadie en ${U.mesLabel(m)}.`;
      return { texto, datos: { mes: m, personas } };
    },
    datos_para_registrar(F) {
      const cats = {};
      for (const x of F.movs()) if (x.categoria) cats[x.categoria] = (cats[x.categoria] || 0) + 1;
      const datos = {
        tarjetas: F.tarjetas().map(t => ({ id: t.id, nombre: t.nombre })),
        personas: F.personas().map(p => ({ id: p.id, nombre: p.nombre })),
        categorias: [...new Set([...Object.keys(cats).sort((x, y) => cats[y] - cats[x]), ...U.CATEGORIAS])],
        ingresos_fijos: F.ingresosFijos().filter(g => !g.hasta).map(g => ({ id: g.id, nombre: g.nombre, monto: g.monto, dia: g.dia })),
        pagos_fijos: F.pagos().filter(p => !F.esCargoTarjeta(p) && !p.hasta).map(p => limpio({ id: p.id, nombre: p.nombre, tipo: p.tipo, monto: p.monto, dia: p.dia, tarjeta: F.nombreTarjeta(p.tarjetaId) })),
      };
      return { texto: `Tarjetas: ${datos.tarjetas.map(t => t.nombre).join(', ') || 'ninguna'}. Personas: ${datos.personas.map(p => p.nombre).join(', ') || 'ninguna'}. Pagos fijos: ${datos.pagos_fijos.map(p => p.nombre).join(', ') || 'ninguno'}.`, datos };
    },
    async registrar_gasto(F, a, { saveRec }) {
      const monto = montoDe(a.monto), fecha = fechaDe(a), medio = a.medio || 'debito';
      if (!U.MEDIOS[medio]) throw new ErrorUsuario('El medio debe ser debito, credito o efectivo.');
      const nota = (a.descripcion || '').trim().slice(0, 120), categoria = (a.categoria || '').trim().slice(0, 40);
      if (medio !== 'credito') {
        const rec = await saveRec(limpio({ kind: 'mov', fecha, tipo: 'gasto', monto, categoria: categoria || 'Otros', medio, nota }));
        return { texto: `Gasto registrado: ${U.clp(monto)}${nota ? ` en ${nota}` : ''} con ${U.MEDIOS[medio].toLowerCase()}, el ${fechaCorta(fecha)}.`, datos: { id: rec.id } };
      }
      const t = tarjetaDe(F, a.tarjeta);
      if (a.mes_cobro) mesDe({ mes: a.mes_cobro });
      const estimado = F.mesFacturacion(t.id, fecha)?.mes || fecha.slice(0, 7);
      // Con el estado de cuenta ya importado manda el total del banco: una compra nueva ahí no sumaría nada
      const factMes = a.mes_cobro || F.mesSinEstado(t.id, estimado);
      const nota2 = a.mes_cobro ? (F.mesSinEstado(t.id, factMes) !== factMes ? ` Ojo: el estado de cuenta de ${U.mesLabel(factMes).toLowerCase()} ya está importado, así que esta compra no cambia los gastos de ese mes.` : '')
        : factMes !== estimado ? ` El estado de cuenta de ${U.mesLabel(estimado).toLowerCase()} ya estaba importado; si la compra aparece ahí, no hay que registrarla.` : '';
      const cuotas = Math.round(+a.cuotas || 1);
      if (cuotas > 1) {
        const valor = a.valor_cuota ? montoDe(a.valor_cuota, 'El valor de la cuota') : Math.round(monto / cuotas);
        const p = await saveRec(limpio({ kind: 'pag', nombre: nota || categoria || 'Compra en cuotas', dia: F.pagoDeTarjeta(t.id)?.dia || +fecha.slice(8, 10), tipo: 'gasto', categoria: categoria || 'Compras',
          medio: 'credito', tarjetaId: t.id, monto: valor, cuotasTotal: cuotas, cuotasPrevias: 0, desde: factMes, compraFecha: fecha, compraTotal: monto, nota }));
        return { texto: `Compra en ${cuotas} cuotas de ${U.clp(valor)} con ${t.nombre}. La primera se cobra en ${U.mesLabel(factMes).toLowerCase()}.${nota2}`, datos: { id: p.id, mes_primera_cuota: factMes } };
      }
      const rec = await saveRec(limpio({ kind: 'mov', fecha, tipo: 'gasto', monto, categoria: categoria || 'Otros', medio: 'credito', tarjetaId: t.id, factMes, nota }));
      return { texto: `Compra registrada: ${U.clp(monto)}${nota ? ` en ${nota}` : ''} con ${t.nombre}. Se cobra en ${U.mesLabel(factMes).toLowerCase()}.${nota2}`, datos: { id: rec.id, se_cobra_en: factMes } };
    },
    async registrar_ingreso(F, a, { saveRec }) {
      const monto = montoDe(a.monto), fecha = fechaDe(a), mes = fecha.slice(0, 7);
      const nota = (a.descripcion || '').trim().slice(0, 120), categoria = (a.categoria || '').trim().slice(0, 40) || 'Ingreso';
      if (a.mensual) {
        const nombre = (nota || categoria).slice(0, 40);
        if (F.ingresosFijos().some(g => F.mismoNombre(g.nombre, nombre) && !g.hasta)) throw new ErrorUsuario(`Ya existe el ingreso fijo "${nombre}".`);
        const { g, enlazados } = await F.crearIngresoFijo({ nombre, categoria, monto, dia: +fecha.slice(8, 10), desde: mes });
        return { texto: `Ingreso fijo agregado: ${nombre}, ${U.clp(monto)} todos los meses desde ${U.mesLabel(mes).toLowerCase()}.${enlazados ? ` Se enlazaron ${enlazados} que ya estaban registrados.` : ''}`, datos: { id: g.id, enlazados } };
      }
      const rec = { kind: 'mov', fecha, tipo: 'ingreso', monto, categoria, nota }, fijo = F.ingresoFijoPara(rec);
      const { id } = await saveRec(limpio({ ...rec, ingresoId: fijo?.id, ingresoMes: fijo ? mes : undefined }));
      return { texto: `Ingreso registrado: ${U.clp(monto)} el ${fechaCorta(fecha)}.${fijo ? ` Corresponde al ingreso fijo ${fijo.nombre}, así que no se suma dos veces.` : ''}`, datos: { id } };
    },
    async registrar_transferencia(F, a, { saveRec }) {
      const monto = montoDe(a.monto), fecha = fechaDe(a), persona = String(a.persona || '').trim().slice(0, 60);
      if (!persona) throw new ErrorUsuario('Indica a quién le pasaste la plata.');
      const rec = await saveRec(limpio({ kind: 'mov', fecha, tipo: 'transferencia', monto, persona, nota: (a.descripcion || '').trim().slice(0, 120) }));
      return { texto: `Transferencia registrada: ${U.clp(monto)} a ${persona} el ${fechaCorta(fecha)}.`, datos: { id: rec.id } };
    },
    async pagar(F, a, { saveRec }) {
      const m = mesDe(a), visibles = F.pagos().filter(p => F.pagoVisible(p, m));
      const p = buscar(visibles, a.pago, x => x.nombre, F);
      if (!p) throw new ErrorUsuario(`No encontré "${a.pago}" entre los pagos de ${U.mesLabel(m).toLowerCase()}. Los pagos son: ${visibles.map(x => x.nombre).slice(0, 25).join(', ')}.`);
      const saldo = F.pagoMov(p, m) ? F.saldoTarjeta(p, m) : 0;
      if (F.pagoMov(p, m) && !saldo) throw new ErrorUsuario(`${p.nombre} ya está pagado en ${U.mesLabel(m).toLowerCase()}.`);
      // Un mes pasado queda con su vencimiento o, si este cae en otro mes, con su último día
      const venceEn = F.vencimiento(p, m);
      const fecha = a.fecha ? fechaDe(a) : m >= U.hoy().slice(0, 7) ? U.hoy() : venceEn.startsWith(m) ? venceEn : `${m}-${String(new Date(+m.slice(0, 4), +m.slice(5), 0).getDate())}`;
      if (p.tipo === 'pago_tarjeta' && F.nombreTarjeta(p.tarjetaId)) {
        const monto = a.monto ? montoDe(a.monto) : saldo || p.estados?.[m]?.total || F.porPagarMes(p, m) || p.monto;
        if (!monto) throw new ErrorUsuario(`Indica el monto pagado de ${p.nombre}.`);
        const r = await F.registrarPagoTarjeta({ kind: 'mov', tipo: 'pago_tarjeta', tarjetaId: p.tarjetaId, monto, nota: p.nota || p.nombre, pagoId: p.id, pagoMes: m, fecha });
        return { texto: `${p.nombre}: ${U.clp(monto)} pagado. ${F.mensajePagoTarjeta(r)}.`, datos: { id: r.mov.id, cuotas_marcadas: r.marcadas, cuotas_pendientes: r.pendientes } };
      }
      const monto = a.monto ? montoDe(a.monto) : F.montoPago(p, m);
      if (!monto) throw new ErrorUsuario(`${p.nombre} no tiene monto fijo: indica cuánto pagaste.`);
      const rec = await saveRec(limpio({ kind: 'mov', fecha, monto, tipo: p.tipo, categoria: p.categoria, medio: p.medio, persona: p.persona, tarjetaId: p.tarjetaId, nota: p.nota || p.nombre, pagoId: p.id, pagoMes: m }));
      return { texto: `${p.nombre}: ${U.clp(monto)} pagado (${U.mesLabel(m).toLowerCase()}).`, datos: { id: rec.id } };
    },
    async registrar_deuda(F, a, { saveRec }) {
      const m = mesDe(a), total = montoDe(a.monto), n = Math.round(+a.cuotas || 1), nombre = String(a.descripcion || '').trim().slice(0, 60), quien = String(a.persona || '').trim().slice(0, 40);
      if (!quien) throw new ErrorUsuario('Indica a quién le debes.');
      if (!nombre) throw new ErrorUsuario('Indica qué le debes.');
      if (!(n >= 1 && n <= 72)) throw new ErrorUsuario('Las cuotas deben ser entre 1 y 72.');
      const per = buscar(F.personas(), quien, x => x.nombre, F) || await saveRec({ kind: 'per', nombre: quien });
      const valor = Math.round(total / n);
      const d = await saveRec({ kind: 'deu', manual: true, personaId: per.id, nombre, fecha: U.hoy(), categoria: 'Deudas', monto: valor, compraTotal: total, cuotasTotal: n, cuotasPrevias: 0, desde: m });
      return { texto: `Deuda agregada: le debes ${U.clp(total)} a ${per.nombre} por ${nombre}${n > 1 ? `, en ${n} cuotas de ${U.clp(valor)} desde ${U.mesLabel(m).toLowerCase()}` : `, para ${U.mesLabel(m).toLowerCase()}`}.`, datos: { id: d.id } };
    },
    async me_pagaron(F, a, { saveRec }) {
      const m = mesDe(a), per = personaDe(F, a.persona), c = F.cuentaPersonas(m).find(x => x.t.id === per.id);
      const monto = a.monto ? montoDe(a.monto) : Math.max(0, c?.mes || 0);
      if (!monto) throw new ErrorUsuario(`${per.nombre} no te debe nada de ${U.mesLabel(m).toLowerCase()}. Si te pagó algo atrasado, indica el monto y el mes.`);
      const rec = await saveRec({ kind: 'mov', fecha: U.hoy(), tipo: 'ingreso', categoria: 'Reembolso', monto, personaId: per.id, reembolso: true, reembolsoMes: m, nota: 'Pago de ' + per.nombre });
      return { texto: `Registrado: ${per.nombre} te pagó ${U.clp(monto)} (${U.mesLabel(m).toLowerCase()}).`, datos: { id: rec.id } };
    },
    async pagar_a_persona(F, a, { saveRec }) {
      const m = mesDe(a), per = personaDe(F, a.persona), c = F.cuentaDeudas(m).find(x => x.t.id === per.id);
      const monto = a.monto ? montoDe(a.monto) : Math.max(0, c?.mes || 0);
      if (!monto) throw new ErrorUsuario(`No le debes nada a ${per.nombre} en ${U.mesLabel(m).toLowerCase()}. Si le pagaste algo atrasado, indica el monto y el mes.`);
      const rec = await saveRec({ kind: 'mov', fecha: U.hoy(), tipo: 'transferencia', persona: per.nombre, personaId: per.id, pagoDeuda: true, deudaMes: m, monto, nota: 'Pago de lo que le debo' });
      return { texto: `Registrado: le pagaste ${U.clp(monto)} a ${per.nombre} (${U.mesLabel(m).toLowerCase()}).`, datos: { id: rec.id } };
    },
  };

  // ---------- Protocolo MCP (HTTP con respuestas JSON, sin sesiones)
  async function llamarHerramienta(token, nombre, args) {
    if (!ejecutar[nombre]) return { isError: true, content: [{ type: 'text', text: `No existe la herramienta ${nombre}.` }] };
    try {
      const ctx = await contexto(token);
      const jwt = payload(token);
      // Las reglas de la base de datos exigen la doble autenticación (aal2). Si el token no la trae, no se ven datos.
      if (!ctx.S.items.size && jwt.aal !== 'aal2') {
        return { isError: true, content: [{ type: 'text', text: 'No se pudieron leer tus datos: la conexión no tiene la doble autenticación que exige la base de datos. El administrador debe ejecutar supabase/mcp.sql en Supabase (ver GUIA.md, sección Conector MCP).' }] };
      }
      const r = await ejecutar[nombre](ctx.F, args || {}, ctx);
      return { content: [{ type: 'text', text: r.texto }], structuredContent: r.datos };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e instanceof ErrorUsuario ? e.message : `No se pudo completar: ${e.message}` }] };
    }
  }
  async function responder(token, msg) {
    const { id, method, params = {} } = msg || {};
    const ok = result => ({ jsonrpc: '2.0', id, result });
    if (id === undefined || id === null) return null; // notificación: no lleva respuesta
    switch (method) {
      case 'initialize':
        return ok({ protocolVersion: PROTOCOLOS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLOS[0],
          capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'mis-finanzas', title: 'Mis Finanzas', version: VERSION }, instructions: INSTRUCCIONES });
      case 'ping': return ok({});
      case 'tools/list':
        return ok({ tools: HERRAMIENTAS.map(({ lectura, ...h }) => ({ ...h, annotations: { title: h.title, readOnlyHint: !!lectura, destructiveHint: false, idempotentHint: !!lectura, openWorldHint: false } })) });
      case 'tools/call': return ok(await llamarHerramienta(token, params.name, params.arguments));
      default: return { jsonrpc: '2.0', id, error: { code: -32601, message: `Método no soportado: ${method}` } };
    }
  }

  return async function manejar(req) {
    const url = new URL(req.url), ruta = url.pathname.replace(/\/+$/, '');
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    // Dónde iniciar sesión: el servidor OAuth de Supabase de este mismo proyecto (RFC 9728)
    if (req.method === 'GET' && /\/(\.well-known\/)?oauth-protected-resource$/.test(ruta)) {
      return json({ resource: recurso, authorization_servers: [`${sb}/auth/v1`], bearer_methods_supported: ['header'], resource_name: 'Mis Finanzas', scopes_supported: [] });
    }
    if (req.method !== 'POST') return json({ error: 'Usa POST para hablar con el conector MCP.' }, 405, { Allow: 'POST, OPTIONS' });
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return sinPermiso('Inicia sesión para usar Mis Finanzas.');
    const u = await fetchImpl(`${sb}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } }).catch(() => null);
    if (!u || !u.ok) return sinPermiso('La sesión no es válida o expiró.');
    let cuerpo;
    try { cuerpo = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }, 400); }
    if (Array.isArray(cuerpo)) {
      const res = (await Promise.all(cuerpo.map(m => responder(token, m)))).filter(Boolean);
      return res.length ? json(res) : new Response(null, { status: 202, headers: cors });
    }
    const res = await responder(token, cuerpo);
    return res ? json(res) : new Response(null, { status: 202, headers: cors });
  };
}

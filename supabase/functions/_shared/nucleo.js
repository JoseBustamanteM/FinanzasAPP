'use strict';
/* Cálculos de Mis Finanzas: los usan la app (navegador) y el conector MCP (Supabase Edge Function).
   No tocan la pantalla ni la red; reciben los datos y las funciones para guardar. */
globalThis.FinNucleo = (() => {
  const CATEGORIAS = ['Comida', 'Supermercado', 'Bencina', 'Transporte', 'Hogar', 'Cuentas', 'Salud',
    'Entretención', 'Compras', 'Mascotas', 'Educación', 'Sueldo', 'Otros'];
  const TIPOS = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia', pago_tarjeta: 'Pago tarjeta' };
  const MEDIOS = { debito: 'Débito', credito: 'Crédito', efectivo: 'Efectivo' };
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  // En el servidor la fecha de hoy se calcula en la zona del usuario, no en la del servidor
  let zona = '';
  const uuid = () => crypto.randomUUID();
  const fmtNum = n => Math.round(n || 0).toLocaleString('es-CL');
  const clp = n => (n < 0 ? '-$' : '$') + fmtNum(Math.abs(n || 0));
  const parseMonto = s => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
  const parseDec = s => parseFloat(String(s || '').replace(/\./g, '').replace(',', '.')) || 0;
  function hoy() {
    if (zona) return new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date());
    const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function mesLabel(m) { const [y, mo] = m.split('-').map(Number); return `${MESES[mo - 1]} ${y}`; }
  const difMes = (a, b) => { const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + mb - ma; };
  function shiftMes(m, d) { let [y, mo] = m.split('-').map(Number); mo += d; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return `${y}-${String(mo).padStart(2, '0')}`; }
  const isBencina = c => /bencina|combustible|nafta|gasolina/i.test(c || '');
  const sum = arr => arr.reduce((a, x) => a + (+x.monto || 0), 0);
  function group(arr, keyFn) {
    const m = new Map();
    for (const x of arr) { const k = keyFn(x); const g = m.get(k) || [k, 0, 0]; g[1] += +x.monto || 0; g[2]++; m.set(k, g); }
    return [...m.values()].sort((a, b) => b[1] - a[1]);
  }

  const util = { CATEGORIAS, TIPOS, MEDIOS, MESES, uuid, fmtNum, clp, parseMonto, parseDec, hoy, mesLabel, difMes, shiftMes, isBencina, sum, group, usarZona: z => { zona = z; } };

  // S.items: Map con todos los registros del usuario. saveRec/delRec: cómo guardar y borrar.
  function crear(S, { saveRec, delRec }) {
    const movs = () => [...S.items.values()].filter(x => x.kind === 'mov');
    const tpls = () => [...S.items.values()].filter(x => x.kind === 'tpl').sort((a, b) => (b.usos || 0) - (a.usos || 0) || a.nombre.localeCompare(b.nombre));
    const delMes = m => movs().filter(x => (x.fecha || '').startsWith(m));

    // ---------- Tarjetas de crédito de cada persona
    const tarjetas = () => [...S.items.values()].filter(x => x.kind === 'tar').sort((a, b) => a.nombre.localeCompare(b.nombre));
    const nombreTarjeta = id => { const t = id && S.items.get(id); return t && t.kind === 'tar' ? t.nombre : ''; };
    // Sin tarjeta, o con una que ya se eliminó, cuenta como "sin asignar" (clave '')
    const claveTarjeta = x => (nombreTarjeta(x.tarjetaId) ? x.tarjetaId : '');
    const esCredito = x => x.tipo === 'gasto' && x.medio === 'credito';
    // Sin argumento: deuda total. Con una clave: deuda de esa tarjeta.
    function deudaTarjeta(clave) {
      const de = x => clave === undefined || claveTarjeta(x) === clave, all = movs().filter(de);
      return sum(all.filter(esCredito)) - sum(all.filter(x => x.tipo === 'pago_tarjeta'));
    }
    function detalleTarjetas(m) {
      const ms = delMes(m);
      const fila = (clave, nombre) => {
        const de = ms.filter(x => claveTarjeta(x) === clave);
        return { nombre, compras: sum(gastosDelMes(m).filter(x => esCredito(x) && claveTarjeta(x) === clave)), pagado: sum(de.filter(x => x.tipo === 'pago_tarjeta')), deuda: clave ? faltaTarjeta(clave, m) : deudaTarjeta(clave) };
      };
      const out = tarjetas().map(t => fila(t.id, t.nombre));
      const sin = fila('', 'Sin tarjeta asignada');
      if (sin.compras || sin.pagado || sin.deuda) out.push(sin);
      return out;
    }
    async function resolverTarjeta(f, tipo) {
      const medio = f.querySelector('input[name=medio]:checked')?.value;
      if (tipo !== 'pago_tarjeta' && !(tipo === 'gasto' && medio === 'credito')) return undefined;
      const v = f.elements.tarjetaId?.value;
      if (v !== '__nueva') return v || undefined;
      const nombre = (f.elements.tarjetaNueva?.value || '').trim();
      if (!nombre) throw new Error('Escribe el nombre de la tarjeta');
      const igual = tarjetas().find(t => t.nombre.toLowerCase() === nombre.toLowerCase());
      return igual ? igual.id : (await saveRec({ kind: 'tar', nombre })).id;
    }

    // Mes en que se paga una compra con crédito, según el cierre del último estado de cuenta de esa tarjeta
    function mesFacturacion(tarjetaId, fecha) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return null;
      const mesCompra = fecha.slice(0, 7), dia = +fecha.slice(8, 10), q = nombreTarjeta(tarjetaId) && pagoDeTarjeta(tarjetaId);
      const cierreDe = k => q.estados[k].cierre || movs().filter(x => x.tarjetaId === tarjetaId && x.factMes === k && x.fecha).map(x => x.fecha).sort().pop();
      const k = q && Object.keys(q.estados || {}).sort().reverse().find(cierreDe);
      if (k) {
        const c = cierreDe(k), diaC = +c.slice(8, 10), salto = Math.max(0, difMes(c.slice(0, 7), k));
        return { mes: shiftMes(mesCompra, salto + (dia > diaC ? 1 : 0)), como: `Según tu último estado de cuenta: la tarjeta cierra cerca del día ${diaC}. Al importar el próximo se corrige solo.` };
      }
      return { mes: shiftMes(mesCompra, 1), como: 'Estimado: el mes siguiente a la compra. Al importar un estado de cuenta de esta tarjeta se calcula mejor.' };
    }
    const opcionesMes = (centro, sel) => [-2, -1, 0, 1, 2].map(d => shiftMes(centro, d)).map(v => `<option value="${v}" ${v === sel ? 'selected' : ''}>${mesLabel(v)}</option>`).join('');

    // ---------- Pagos mensuales: cada pago se marca por mes y genera un movimiento normal
    const pagos = () => [...S.items.values()].filter(x => x.kind === 'pag').sort((a, b) => a.dia - b.dia || a.nombre.localeCompare(b.nombre));
    const pagoMov = (p, m) => movs().find(x => x.pagoId === p.id && x.pagoMes === m);
    function vencimiento(p, m) {
      // Las cuotas vencen con su tarjeta, y el mes de vencimiento sigue el último estado de cuenta importado
      const q = p.tipo === 'pago_tarjeta' ? p : esCargoTarjeta(p) ? pagoDeTarjeta(p.tarjetaId) : null;
      if (q?.estados?.[m]?.vence) return q.estados[m].vence;
      const ultimo = Object.keys(q?.estados || {}).sort().pop();
      const mv = ultimo ? shiftMes(m, difMes(ultimo, q.estados[ultimo].vence.slice(0, 7))) : m;
      const [y, mo] = mv.split('-').map(Number);
      return `${mv}-${String(Math.min(p.dia, new Date(y, mo, 0).getDate())).padStart(2, '0')}`;
    }
    // La cuota avanza con el mes, como en la facturación del banco, aunque un mes anterior siga sin marcar
    const cuotaDelMes = (p, m) => Math.min(p.cuotasTotal, (p.cuotasPrevias || 0) + 1 + Math.max(0, difMes(p.desde, m)));
    const ultimoMesCuota = p => shiftMes(p.desde, p.cuotasTotal - (p.cuotasPrevias || 0) - 1);
    function textoCuota(p, m, pagada) {
      const n = cuotaDelMes(p, m), quedan = p.cuotasTotal - n + (pagada ? 0 : 1);
      return n === p.cuotasTotal ? `Última cuota · ${n} de ${n}` : `Cuota ${n} de ${p.cuotasTotal} · quedan ${quedan}`;
    }
    const pagoVisible = (p, m) => (p.desde || '') <= m && (!p.hasta || m <= p.hasta) && (!p.cuotasTotal || m <= ultimoMesCuota(p));
    // Un fijo puede cambiar de monto sin tocar los meses pasados: montosPrevios dice cuánto valía hasta cada mes
    const montoEn = (p, m) => {
      const previo = (p.montosPrevios || []).filter(x => x.hasta >= m).sort((a, b) => a.hasta.localeCompare(b.hasta))[0];
      return (previo ? previo.monto : p.monto) || 0;
    };
    function cambiarMonto(p, m, monto) {
      if (p.cuotasTotal || montoEn(p, m) === monto) return p.cuotasTotal ? { ...p, monto } : p;
      const { montosPrevios = [], ...resto } = p, antes = shiftMes(m, -1);
      const previos = (p.desde || '') < m ? [...montosPrevios.filter(x => x.hasta < antes), { hasta: antes, monto: montoEn(p, antes) }] : [];
      return { ...resto, monto, ...(previos.length ? { montosPrevios: previos } : {}) };
    }
    // Primer mes, desde m, cuyo estado de cuenta de esa tarjeta aún no se importa: ahí una compra nueva sí suma
    function mesSinEstado(tarjetaId, m) {
      const estados = pagoDeTarjeta(tarjetaId)?.estados || {};
      while (estados[m]?.total) m = shiftMes(m, 1);
      return m;
    }
    // ---------- Ingresos fijos (sueldo): cuentan todos los meses. Al registrar el de un mes, ese movimiento lo reemplaza.
    const ingresosFijos = () => [...S.items.values()].filter(x => x.kind === 'ing').sort((a, b) => a.dia - b.dia || a.nombre.localeCompare(b.nombre));
    const ingresoMov = (g, m) => movs().find(x => x.ingresoId === g.id && x.ingresoMes === m);
    const ingresosPorRecibir = m => ingresosFijos().filter(g => pagoVisible(g, m) && !ingresoMov(g, m)).map(g => ({ id: g.id, nombre: g.nombre, categoria: g.categoria, dia: g.dia, monto: montoEn(g, m) }));
    const mesDeIngreso = x => x.ingresoMes || (x.fecha || '').slice(0, 7);
    // El ingreso fijo que corresponde a un ingreso: misma categoría y monto parecido (hasta 20% de diferencia)
    const ingresoFijoPara = x => (x.reembolso ? null : ingresosPorRecibir((x.fecha || '').slice(0, 7)).find(g => mismoNombre(g.categoria, x.categoria) && Math.abs(g.monto - x.monto) <= g.monto * 0.2) || null);
    // Crea un ingreso fijo y enlaza los que ya se habían registrado a mano, para no sumarlos dos veces
    async function crearIngresoFijo(datos) {
      if (ingresosFijos().some(g => mismoNombre(g.nombre, datos.nombre) && !g.hasta)) throw new Error(`Ya tienes el ingreso fijo "${datos.nombre}"`);
      const g = await saveRec({ kind: 'ing', ...datos });
      let enlazados = 0;
      for (const x of movs().filter(x => x.tipo === 'ingreso' && !x.ingresoId && (x.fecha || '').slice(0, 7) >= g.desde)) {
        if (ingresoFijoPara(x)?.id === g.id) { await saveRec({ ...x, ingresoId: g.id, ingresoMes: x.fecha.slice(0, 7) }); enlazados++; }
      }
      return { g, enlazados };
    }
    // Sin estado de cuenta ni monto fijo, la tarjeta estima su pago con las cuotas pendientes del mes
    const montoPago = (p, m) => p.estados?.[m]?.total || montoEn(p, m) || (p.tipo === 'pago_tarjeta' && nombreTarjeta(p.tarjetaId) ? sum(cargosPendientes(p.tarjetaId, m)) + sum(comprasTarjeta(p.tarjetaId, m)) : 0);
    // Una compra se paga en el mes de su facturación, que puede no ser el de su fecha
    const mesDePagoCompra = x => x.factMes || (x.fecha || '').slice(0, 7);
    // Una compra con crédito cuenta en el mes en que se cobra; todo lo demás, en el mes en que ocurre
    const mesDeGasto = x => (esCredito(x) ? mesDePagoCompra(x) : (x.fecha || '').slice(0, 7));
    // Las marcas de cuotas y fijos de tarjeta no son un gasto aparte: el gasto es la cuota misma
    const esMarcaDeTarjeta = x => !!x.pagoId && esCargoTarjeta(S.items.get(x.pagoId) || {});
    const comprasTarjeta = (clave, m) => movs().filter(x => esCredito(x) && !x.pagoId && claveTarjeta(x) === clave && mesDePagoCompra(x) === m).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const esPagoTC = p => p.tipo === 'pago_tarjeta' || (p.tipo === 'gasto' && p.medio === 'credito');
    const mismoNombre = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    // Para reconocer la misma compra con el nombre que da la app del banco y el del estado de cuenta
    const palabras = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const GENERICAS = new Set(['compra', 'compras', 'cuota', 'cuotas', 'interes', 'pago', 'pagos', 'nacional', 'internacional', 'tienda', 'chile', 'santiago']);
    function nombreParecido(a, b) {
      const x = palabras(a), y = palabras(b);
      if (!x || !y) return false;
      if (x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)) return true;
      // Una palabra en común, aunque el banco la pegue a otra ("YOUTUBEPREMIUM")
      const util = t => t.split(' ').filter(w => w.length >= 5 && !GENERICAS.has(w)), wy = util(y);
      return util(x).some(w => wy.some(v => v === w || v.startsWith(w) || w.startsWith(v)));
    }
    // El nombre que muestra la app puede cambiarse: nombreBanco guarda el original y sigue sirviendo para reconocerlo
    const nombresDe = x => [x.nombre || x.nota, x.nombreBanco].filter(Boolean);
    const mismoRegistro = (x, desc) => nombresDe(x).some(n => mismoNombre(n, desc));
    const registroParecido = (x, desc) => nombresDe(x).some(n => mismoNombre(n, desc) || nombreParecido(n, desc));
    // Un pago fijo se reconoce por su nombre exacto o parecido ("YouTube" ↔ "GOOGLE *YOUTUBE PREMIUM").
    // Las plataformas de cobro no cuentan como coincidencia, y si hay varios parecidos gana el de monto más cercano.
    const PLATAFORMAS = new Set(['google', 'apple', 'amazon', 'paypal', 'mercadopago', 'dlocal', 'payu', 'stripe', 'flow', 'kushki']);
    function fijoIgual(desc, tarjetaId, monto, excluir, mes) {
      const fijos = pagos().filter(p => esCargoTarjeta(p) && !p.cuotasTotal && (!tarjetaId || p.tarjetaId === tarjetaId) && !excluir?.has(p.id) && !(p.hasta && mes && p.hasta < mes));
      const exacto = fijos.find(p => mismoRegistro(p, desc));
      if (exacto) return exacto;
      const sin = t => palabras(t).split(' ').filter(w => !PLATAFORMAS.has(w)).join(' ');
      const parecidos = fijos.filter(p => nombresDe(p).some(n => sin(n) && sin(desc) && nombreParecido(sin(n), sin(desc))));
      return parecidos.sort((a, b) => Math.abs((a.monto || 0) - (monto || 0)) - Math.abs((b.monto || 0) - (monto || 0)))[0];
    }
    // Personas y división de gastos. Lo que te deben no toca el balance hasta que llega el dinero.
    const personas = () => [...S.items.values()].filter(x => x.kind === 'per').sort((a, b) => a.nombre.localeCompare(b.nombre));
    const nombrePersona = id => { const t = id && S.items.get(id); return t && t.kind === 'per' ? t.nombre : ''; };
    const parteMonto = (parte, total) => (parte.pct ? Math.round(total * parte.pct / 100) : parte.monto || 0);
    function partesDe(p, m) {
      if (p.divMes && m in p.divMes) return p.divMes[m];
      const vigente = (p.divs || []).filter(d => d.desde <= m).sort((a, b) => a.desde.localeCompare(b.desde)).pop();
      return vigente ? vigente.partes : [];
    }
    const totalDivPago = (p, m) => pagoMov(p, m)?.monto || montoPago(p, m);
    const textoDiv = (partes, total) => partes.filter(x => nombrePersona(x.personaId)).map(x => `${nombrePersona(x.personaId)} te debe ${clp(parteMonto(x, total))}`).join(' · ');
    function cargosDivididos(hasta) {
      const out = [];
      for (const x of movs()) {
        const mes = mesDePagoCompra(x);
        if (x.div && mes <= hasta) for (const d of x.div) out.push({ personaId: d.personaId, mes, nombre: x.nota || x.categoria || 'Compra', monto: parteMonto(d, x.monto), pct: d.pct, id: x.id });
      }
      for (const p of pagos()) {
        const inicios = [...(p.divs || []).map(d => d.desde), ...Object.keys(p.divMes || {})].sort();
        if (!inicios.length) continue;
        const fin = [hasta, p.hasta, p.cuotasTotal && ultimoMesCuota(p)].filter(Boolean).sort()[0];
        for (let mes = inicios[0] > p.desde ? inicios[0] : p.desde; mes <= fin; mes = shiftMes(mes, 1)) {
          const total = totalDivPago(p, mes), nombre = p.cuotasTotal ? `${p.nombre} · Cuota ${cuotaDelMes(p, mes)} de ${p.cuotasTotal}` : p.nombre;
          for (const d of partesDe(p, mes)) out.push({ personaId: d.personaId, mes, nombre, monto: parteMonto(d, total), pct: d.pct, id: p.id });
        }
      }
      return out;
    }
    // Me deben, mes a mes: cada pago recibido queda asociado a un mes (el que se estaba viendo al registrarlo)
    const mesReembolso = x => x.reembolsoMes || (x.fecha || '').slice(0, 7);
    function cuentaPersonas(m) {
      const cargos = cargosDivididos(m), abonos = movs().filter(x => x.reembolso && x.personaId);
      return personas().map(t => {
        const suyos = cargos.filter(c => c.personaId === t.id), pagos = abonos.filter(a => a.personaId === t.id);
        const delMes = suyos.filter(c => c.mes === m), abonosMes = pagos.filter(a => mesReembolso(a) === m);
        const mes = sum(delMes) - sum(abonosMes);
        const meses = [...new Set([...suyos.map(c => c.mes), ...pagos.map(mesReembolso)])].filter(k => k < m).sort();
        const atrasos = meses.map(k => ({ mes: k, falta: sum(suyos.filter(c => c.mes === k)) - sum(pagos.filter(a => mesReembolso(a) === k)) })).filter(x => x.falta > 0);
        const atrasado = atrasos.reduce((a, x) => a + x.falta, 0);
        return { t, delMes, abonosMes, mes, atrasos, atrasado, total: Math.max(0, mes) + atrasado };
      });
    }
    // Un pago de varios meses atrasados se reparte desde el más antiguo: cada mes queda con su propio movimiento
    function repartirAtrasado(rec, atrasos, campo) {
      let resto = rec.monto; const partes = [];
      for (const x of atrasos) { if (resto <= 0) break; const a = Math.min(resto, x.falta); partes.push({ ...rec, monto: a, [campo]: x.mes }); resto -= a; }
      if (!partes.length) throw new Error('No hay nada atrasado');
      partes[partes.length - 1].monto += resto;
      return partes;
    }
    // El pago mensual de una tarjeta: nunca tiene cuotas, y si hubiera más de uno gana el que tiene estados de cuenta
    function pagoDeTarjeta(t) {
      const qs = pagos().filter(q => q.tipo === 'pago_tarjeta' && q.tarjetaId === t && !q.cuotasTotal);
      return qs.find(q => Object.keys(q.estados || {}).length) || qs[0];
    }
    const esCargoTarjeta = p => p.tipo === 'gasto' && p.medio === 'credito' && !!nombreTarjeta(p.tarjetaId);
    // Cuotas y cargos que se pagan junto con la tarjeta: no se suman aparte para no contarlos dos veces
    const enTarjeta = p => esCargoTarjeta(p) && !!pagoDeTarjeta(p.tarjetaId);
    const cargosPendientes = (t, m) => pagos().filter(p => esCargoTarjeta(p) && p.tarjetaId === t && pagoVisible(p, m) && !pagoMov(p, m)).map(p => ({ ...p, monto: montoEn(p, m) }));
    const pagadoEnMes = (p, m) => sum(movs().filter(x => x.pagoId === p.id && x.pagoMes === m));
    // Lo que falta de la tarjeta tras un pago parcial de ese mes
    function saldoTarjeta(p, m) {
      if (p.tipo !== 'pago_tarjeta' || !nombreTarjeta(p.tarjetaId)) return 0;
      const total = p.estados?.[m]?.total;
      if (total) return Math.max(0, total - pagadoEnMes(p, m));
      return porPagarMes(p, m);
    }
    // Lo que falta pagar de una tarjeta en ese mes: es la misma cifra en Inicio, Pagos y Ajustes
    const porPagarMes = (q, m) => Math.max(0, montoPago(q, m) - pagadoEnMes(q, m));
    function faltaTarjeta(t, m) {
      const q = pagoDeTarjeta(t);
      return q && pagoVisible(q, m) ? porPagarMes(q, m) : sum(cargosPendientes(t, m)) + sum(comprasTarjeta(t, m));
    }
    // Pagos de meses anteriores que siguen pendientes. No se suman al mes abierto.
    function atrasados(m) {
      const out = [];
      for (const p of pagos()) {
        if (enTarjeta(p)) continue;
        const inicio = shiftMes(m, -12);
        for (let k = p.desde > inicio ? p.desde : inicio; k < m; k = shiftMes(k, 1)) {
          if (!pagoVisible(p, k)) continue;
          const falta = pagoMov(p, k) ? saldoTarjeta(p, k) : montoPago(p, k);
          if (falta > 0) out.push({ p, mes: k, falta });
        }
      }
      return out;
    }
    // ---------- Yo debo: líneas de la tarjeta de otra persona que me corresponden.
    // Cada cuota cuenta como gasto mío en el mes que se cobra; lo que le pago solo baja la deuda.
    const deudas = () => [...S.items.values()].filter(x => x.kind === 'deu').sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || a.nombre.localeCompare(b.nombre));
    const deudasDelMes = m => deudas().filter(d => nombrePersona(d.personaId) && pagoVisible(d, m));
    const nombreDeuda = (d, m) => d.cuotasTotal > 1 ? `${d.nombre} · Cuota ${cuotaDelMes(d, m)} de ${d.cuotasTotal}` : d.nombre;
    // Cada pago queda asociado a un mes (el que se estaba viendo al pagar), igual que los pagos recurrentes
    const mesPagoDeuda = x => x.deudaMes || (x.fecha || '').slice(0, 7);
    const pagosDeuda = personaId => movs().filter(x => x.pagoDeuda && x.personaId === personaId);
    // Lo que falta pagarle a una persona en un mes: sus cuotas de ese mes menos lo pagado para ese mes
    const faltaDeudaMes = (personaId, k) => sum(deudas().filter(d => d.personaId === personaId && pagoVisible(d, k))) - sum(pagosDeuda(personaId).filter(x => mesPagoDeuda(x) === k));
    function atrasosDeuda(personaId, m) {
      const meses = [...deudas().filter(d => d.personaId === personaId).map(d => d.desde), ...pagosDeuda(personaId).map(mesPagoDeuda)].filter(Boolean).sort();
      const out = [];
      for (let k = meses[0]; k && k < m; k = shiftMes(k, 1)) { const falta = faltaDeudaMes(personaId, k); if (falta > 0) out.push({ mes: k, falta }); }
      return out;
    }
    function cuentaDeudas(m) {
      return personas().map(t => {
        const delMes = deudas().filter(d => d.personaId === t.id && pagoVisible(d, m)), pagosMes = pagosDeuda(t.id).filter(x => mesPagoDeuda(x) === m);
        const mes = sum(delMes) - sum(pagosMes), atrasos = atrasosDeuda(t.id, m), atrasado = atrasos.reduce((a, x) => a + x.falta, 0);
        return { t, delMes, pagosMes, mes, atrasos, atrasado, total: Math.max(0, mes) + atrasado };
      });
    }
    // Para la tarjeta "Atrasado de meses anteriores"
    const atrasadosDeuda = m => cuentaDeudas(m).flatMap(c => c.atrasos.map(x => ({ p: { nombre: `Deuda con ${c.t.nombre}` }, mes: x.mes, falta: x.falta })));
    // Las cuotas y pagos fijos de una tarjeta son gasto del mes en que se cobran, aunque aún no se marquen
    function gastosDelMes(m) {
      // Una compra con crédito es gasto del mes en que se cobra (el de su estado de cuenta), igual que sus cuotas
      // y que lo que otros te deben de ella. Lo demás, del mes en que ocurre.
      const propios = movs().filter(x => x.tipo === 'gasto' && mesDeGasto(x) === m && !esMarcaDeTarjeta(x));
      const cargos = pagos().filter(p => esCargoTarjeta(p) && pagoVisible(p, m)).map(p => ({ tipo: 'gasto', medio: 'credito', nombre: p.nombre, pagoRef: p.id, categoria: p.categoria, tarjetaId: p.tarjetaId, monto: pagoMov(p, m)?.monto || montoEn(p, m) }));
      const deben = deudasDelMes(m).map(d => ({ tipo: 'gasto', medio: 'deuda', nombre: d.nombre, deudaRef: d.id, categoria: d.categoria || 'Deudas', monto: d.monto }));
      // Con estado de cuenta importado, la tarjeta cuenta por su total facturado: la diferencia con sus compras y cuotas
      // (saldo que quedó de meses anteriores, intereses, abonos) entra como un ajuste
      const ajustes = tarjetas().map(t => {
        const total = pagoDeTarjeta(t.id)?.estados?.[m]?.total;
        if (!total) return null;
        const dif = total - sum([...propios, ...cargos].filter(x => esCredito(x) && x.tarjetaId === t.id));
        return dif ? { tipo: 'gasto', medio: 'credito', tarjetaId: t.id, categoria: 'Saldo anterior y ajustes', monto: dif, ajuste: true } : null;
      }).filter(Boolean);
      return [...propios, ...cargos, ...deben, ...ajustes];
    }
    function resumenPagos(m) {
      const lista = pagos().map(p => ({ p, mov: pagoMov(p, m) })).filter(x => x.mov || pagoVisible(x.p, m));
      const propios = lista.filter(x => !enTarjeta(x.p)), falta = x => (x.mov ? saldoTarjeta(x.p, m) : montoPago(x.p, m));
      const pend = propios.filter(x => !x.mov || saldoTarjeta(x.p, m) > 0);
      return { lista, pend, porPagar: pend.reduce((a, x) => a + falta(x), 0), variables: pend.filter(x => !falta(x)).length, pagado: propios.reduce((a, x) => a + pagadoEnMes(x.p, m), 0) };
    }
    // Todo lo que falta pagar en el mes: tarjetas, pagos recurrentes y lo que le debo a otras personas
    function porPagarDelMes(m) {
      const rp = resumenPagos(m), falta = x => (x.mov ? saldoTarjeta(x.p, m) : montoPago(x.p, m));
      // Las cuotas y cargos de una tarjeta ya van dentro de lo que falta pagar de esa tarjeta
      const rec = rp.pend.filter(x => !esCargoTarjeta(x.p) && (x.p.tipo !== 'pago_tarjeta' || !nombreTarjeta(x.p.tarjetaId))).reduce((a, x) => a + falta(x), 0);
      const tarj = detalleTarjetas(m).reduce((a, t) => a + Math.max(0, t.deuda), 0);
      const cuentas = cuentaDeudas(m), yo = cuentas.reduce((a, c) => a + Math.max(0, c.mes), 0);
      const pagado = rp.pagado + cuentas.reduce((a, c) => a + sum(c.pagosMes), 0);
      return { tarj, rec, yo, total: tarj + rec + yo, pagado, variables: rp.variables };
    }
    // Toda la plata que sale en el mes, pagada o por pagar: gastos sin tarjeta, transferencias, el total de cada
    // tarjeta (con lo que arrastra de meses anteriores) y lo que le debo a otras personas
    function salidasDelMes(m) {
      const pp = porPagarDelMes(m), ms = movs();
      const sinTarjeta = ms.filter(x => x.tipo === 'gasto' && !esCredito(x) && (x.fecha || '').slice(0, 7) === m);
      const transf = ms.filter(x => x.tipo === 'transferencia' && !x.pagoDeuda && (x.fecha || '').slice(0, 7) === m);
      const pagosTarjeta = ms.filter(x => x.tipo === 'pago_tarjeta' && (x.pagoMes || (x.fecha || '').slice(0, 7)) === m);
      const pagosDeudas = ms.filter(x => x.pagoDeuda && mesPagoDeuda(x) === m);
      return sum(sinTarjeta) + sum(transf) + sum(pagosTarjeta) + sum(pagosDeudas) + pp.total;
    }
    // Pagos recurrentes sin tarjeta que aún no se pagan: ya son gasto del mes, aunque falte marcarlos
    const pendientesRecurrentes = m => resumenPagos(m).pend.filter(x => x.p.tipo !== 'pago_tarjeta' && !esCargoTarjeta(x.p) && !x.mov && montoPago(x.p, m))
      .map(x => ({ tipo: x.p.tipo, nombre: x.p.nombre, pagoRef: x.p.id, categoria: x.p.categoria || (x.p.tipo === 'gasto' ? 'Cuentas' : ''), persona: x.p.persona, monto: montoPago(x.p, m), pendiente: true }));
    // Registra el pago de una tarjeta. Si cubre el total, deja pagadas todas sus cuotas de ese mes.
    async function registrarPagoTarjeta(rec) {
      const t = rec.tarjetaId;
      let m = rec.pagoMes || rec.fecha.slice(0, 7);
      if (!rec.pagoMes && !cargosPendientes(t, m).length && cargosPendientes(t, shiftMes(m, 1)).length) m = shiftMes(m, 1);
      const q = pagoDeTarjeta(t);
      if (q && !rec.pagoId) { rec.pagoId = q.id; rec.pagoMes = m; }
      const pend = cargosPendientes(t, m);
      const total = q?.estados?.[m]?.total;
      const requerido = q ? porPagarMes(q, m) : deudaTarjeta(t) + sum(pend);
      const completo = rec.monto >= requerido;
      const mov = await saveRec(rec);
      if (completo) for (const p of pend) {
        await saveRec({ kind: 'mov', fecha: rec.fecha, tipo: 'gasto', categoria: p.categoria || 'Compras', medio: 'credito', tarjetaId: t, monto: p.monto, nota: p.nota || p.nombre, pagoId: p.id, pagoMes: m, porPago: mov.id });
      }
      return { mov, marcadas: completo ? pend.length : 0, pendientes: completo ? 0 : pend.length };
    }
    const mensajePagoTarjeta = r => r.marcadas ? `Tarjeta pagada: ${r.marcadas} cuota${r.marcadas === 1 ? '' : 's'} marcada${r.marcadas === 1 ? '' : 's'}`
      : r.pendientes ? `Pago parcial: ${r.pendientes} cuota${r.pendientes === 1 ? ' sigue pendiente' : 's siguen pendientes'}` : 'Pago de tarjeta registrado';
    async function eliminarConCuotas(mov) {
      const hijas = movs().filter(x => x.porPago === mov.id);
      await delRec(mov.id); for (const h of hijas) await delRec(h.id);
      return [mov, ...hijas];
    }
    function estadoPago(p, m, mov) {
      const saldo = mov ? saldoTarjeta(p, m) : 0;
      if (saldo) return ['warn', `Pago parcial · faltan ${clp(saldo)}`];
      if (mov) return ['ok', `Pagado el ${+mov.fecha.slice(8, 10)}/${+mov.fecha.slice(5, 7)}`];
      const v = vencimiento(p, m), h = hoy(), dia = +v.slice(8, 10);
      if (v < h) return ['bad', `Atrasado · venció el ${dia}/${+v.slice(5, 7)}`];
      if (v === h) return ['warn', 'Vence hoy'];
      const n = Math.round((new Date(v + 'T12:00:00') - new Date(h + 'T12:00:00')) / 864e5);
      return n <= 3 ? ['warn', `Vence en ${n} día${n === 1 ? '' : 's'}`] : ['mut', `Vence el ${dia}/${+v.slice(5, 7)}`];
    }


    // ---------- Lo que muestran Inicio, Por pagar y Movimientos (la app y el conector usan lo mismo)
    // La cuenta del mes: ingresos + lo que te deben − gastos − transferencias
    function resumenMes(m) {
      const ms = delMes(m);
      const pendRec = pendientesRecurrentes(m), gPend = pendRec.filter(x => x.tipo === 'gasto'), tPend = pendRec.filter(x => x.tipo === 'transferencia');
      const gastos = [...gastosDelMes(m), ...gPend];
      const porRecibir = ingresosPorRecibir(m), ingresos = [...movs().filter(x => x.tipo === 'ingreso' && !x.reembolso && mesDeIngreso(x) === m), ...porRecibir], transf = [...ms.filter(x => x.tipo === 'transferencia' && !x.pagoDeuda), ...tPend];
      // Lo que te deben de los gastos del mes no es gasto tuyo: suma en ese mes, te lo hayan pagado o no
      const cp = cuentaPersonas(m), MD = cp.reduce((a, c) => a + sum(c.delMes), 0), MDpend = cp.reduce((a, c) => a + Math.max(0, c.mes), 0);
      const G = sum(gastos), I = sum(ingresos), T = sum(transf);
      return { gastos, ingresos, transf, G, I, IP: sum(porRecibir), T, GP: sum(gPend), TP: sum(tPend), MD, MDpend, bal: I + MD - G - T, queda: I + MD - salidasDelMes(m) };
    }
    // Por pagar, fila por fila: cada tarjeta, los fijos y lo que debes a otros
    function filasPorPagar(m) {
      const pp = porPagarDelMes(m), filas = [], h = hoy();
      const fecha = d => `${+d.slice(8, 10)}/${+d.slice(5, 7)}`;
      for (const t of [...tarjetas().map(t => ({ id: t.id, nombre: t.nombre })), { id: '', nombre: 'Sin tarjeta asignada' }]) {
        const q = t.id && pagoDeTarjeta(t.id), falta = t.id ? faltaTarjeta(t.id, m) : Math.max(0, deudaTarjeta('')), pagado = q ? pagadoEnMes(q, m) : 0;
        if (!falta && !pagado) continue;
        const vence = q && pagoVisible(q, m) ? vencimiento(q, m) : '';
        const estado = !falta ? ['ok', 'Pagada'] : vence && vence < h ? ['bad', `Venció el ${fecha(vence)}`] : vence ? ['mut', `Vence el ${fecha(vence)}`] : ['mut', 'Sin fecha de pago'];
        filas.push({ tipo: 'tarjeta', sub: 'tarjetas', tarjetaId: t.id, nombre: t.nombre, estado, monto: falta, pagado, vence });
      }
      const fijos = resumenPagos(m).lista.filter(x => !esPagoTC(x.p)), fijosPend = fijos.filter(x => !x.mov);
      if (fijos.length) filas.push({ tipo: 'fijos', sub: 'recurrentes', nombre: 'Fijos', estado: fijosPend.length ? ['mut', `${fijosPend.length} de ${fijos.length} por pagar`] : ['ok', 'Todos pagados'], monto: pp.rec,
        detalle: fijosPend.map(x => ({ id: x.p.id, nombre: x.p.nombre, monto: montoPago(x.p, m), vence: vencimiento(x.p, m) })) });
      const deudas = cuentaDeudas(m).filter(c => c.delMes.length || c.pagosMes.length);
      if (deudas.length) filas.push({ tipo: 'yodebo', sub: 'yodebo', nombre: 'Yo debo', estado: pp.yo ? ['mut', deudas.map(c => c.t.nombre.split(' ')[0]).join(', ')] : ['ok', 'Al día'], monto: pp.yo,
        detalle: deudas.map(c => ({ persona: c.t.nombre, monto: Math.max(0, c.mes) })) });
      const total = pp.pagado + pp.total, atrasos = [...atrasados(m), ...atrasadosDeuda(m)];
      return { filas, pp, total, pct: total ? Math.round(pp.pagado / total * 100) : 100, atrasos, atrasado: atrasos.reduce((a, x) => a + x.falta, 0) };
    }
    // Todo lo que cuenta en el mes, separado como en Movimientos. filtro: '', 'debito', 'credito' o 'efectivo'
    function lineasDelMes(m, filtro = '') {
      const conMedio = medio => !filtro || (medio || 'debito') === filtro;
      // Lo registrado que cuenta este mes. Las compras con crédito aparecen en el mes en que se cobran.
      const registrados = movs().filter(x => (x.tipo === 'gasto' ? mesDeGasto(x) : mesDeIngreso(x)) === m && !esMarcaDeTarjeta(x))
        .filter(x => !filtro || (x.tipo === 'gasto' && conMedio(x.medio)))
        .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.mod || 0) - (a.mod || 0));
      // Lo que suma a los gastos sin ser un movimiento registrado
      const tarjetaOk = !filtro || filtro === 'credito';
      const cuotas = tarjetaOk ? pagos().filter(p => esCargoTarjeta(p) && pagoVisible(p, m)) : [];
      const ajustes = tarjetaOk ? gastosDelMes(m).filter(x => x.ajuste) : [];
      const fijos = resumenPagos(m).pend.filter(x => x.p.tipo !== 'pago_tarjeta' && !esCargoTarjeta(x.p) && !x.mov && montoPago(x.p, m) && (x.p.tipo === 'gasto' ? conMedio(x.p.medio) : !filtro));
      const deudas = filtro ? [] : deudasDelMes(m);
      const montoCuota = p => pagoMov(p, m)?.monto || montoEn(p, m);
      const G = sum(registrados.filter(x => x.tipo === 'gasto')) + cuotas.reduce((a, p) => a + montoCuota(p), 0) + sum(ajustes)
        + fijos.filter(x => x.p.tipo === 'gasto').reduce((a, x) => a + montoPago(x.p, m), 0) + sum(deudas);
      const porRecibir = filtro ? [] : ingresosPorRecibir(m);
      const I = sum(registrados.filter(x => x.tipo === 'ingreso' && !x.reembolso)) + sum(porRecibir);
      const T = sum(registrados.filter(x => x.tipo === 'transferencia' && !x.pagoDeuda)) + fijos.filter(x => x.p.tipo === 'transferencia').reduce((a, x) => a + montoPago(x.p, m), 0);
      return { registrados, cuotas, ajustes, fijos, deudas, porRecibir, montoCuota, G, I, T };
    }

    return { mismoRegistro, registroParecido, montoEn, cambiarMonto, mesSinEstado, ingresosFijos, ingresoMov, ingresosPorRecibir, mesDeIngreso, ingresoFijoPara, crearIngresoFijo, resumenMes, filasPorPagar, lineasDelMes, movs, tpls, delMes, tarjetas, nombreTarjeta, claveTarjeta, esCredito, deudaTarjeta, detalleTarjetas, resolverTarjeta, mesFacturacion, opcionesMes, pagos, pagoMov, vencimiento, cuotaDelMes, ultimoMesCuota, textoCuota, pagoVisible, montoPago, mesDePagoCompra, mesDeGasto, esMarcaDeTarjeta, comprasTarjeta, esPagoTC, mismoNombre, palabras, GENERICAS, nombreParecido, PLATAFORMAS, fijoIgual, personas, nombrePersona, parteMonto, partesDe, totalDivPago, textoDiv, cargosDivididos, mesReembolso, cuentaPersonas, repartirAtrasado, pagoDeTarjeta, esCargoTarjeta, enTarjeta, cargosPendientes, pagadoEnMes, saldoTarjeta, porPagarMes, faltaTarjeta, atrasados, deudas, deudasDelMes, nombreDeuda, mesPagoDeuda, pagosDeuda, faltaDeudaMes, atrasosDeuda, cuentaDeudas, atrasadosDeuda, gastosDelMes, resumenPagos, porPagarDelMes, salidasDelMes, pendientesRecurrentes, registrarPagoTarjeta, mensajePagoTarjeta, eliminarConCuotas, estadoPago };
  }
  return { util, crear };
})();

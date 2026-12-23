'use strict';
/* Mis Finanzas — PWA multiusuario con Supabase.
   Seguridad: cuenta por persona (creada por el administrador), doble
   autenticación TOTP obligatoria y reglas RLS que exigen sesión con 2FA (aal2).
   Funciona sin internet: guarda una copia local y sincroniza al reconectar. */
(() => {
// Sin el archivo de cálculos la app no puede funcionar: se avisa en vez de quedar en blanco
if (!window.FinNucleo) {
  document.getElementById('app').innerHTML = '<div class="lock"><h1>No se pudo cargar la app</h1><p class="mut">Falta un archivo. Cierra la app, revisa tu conexión y vuelve a abrirla. Si sigue igual, avisa al administrador.</p></div>';
  return;
}
const CFG = window.FIN_CONFIG || {};
const SB = (CFG.supabaseUrl && CFG.supabaseKey && !/TU-PROYECTO|TU_CLAVE/.test(CFG.supabaseUrl + CFG.supabaseKey))
  ? { url: CFG.supabaseUrl.replace(/\/+$/, ''), key: CFG.supabaseKey } : null;

const { CATEGORIAS, TIPOS, MEDIOS, MESES, uuid, fmtNum, clp, parseMonto, parseDec, hoy, mesLabel, difMes, shiftMes, isBencina, sum, group } = FinNucleo.util;
// Íconos de línea: se ven igual en todos los celulares y toman el color del texto
const TRAZOS = {
  inicio: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6', lista: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  calendario: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10.5h16M8 3.5V8M16 3.5V8', ajustes: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  mas: 'M12 5v14M5 12h14', bolsa: 'M6 8h12l1 12H5L6 8zM9 8V7a3 3 0 0 1 6 0v1', ingreso: 'M12 4v12M7 11l5 5 5-5M5 20h14', transferencia: 'M7 17L17 7M9 7h8v8',
  tarjeta: 'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3 10.5h18M7 14.5h3', repetir: 'M5 11a7 7 0 0 1 12-4l2 2M19 4v5h-5M19 13a7 7 0 0 1-12 4l-2-2M5 20v-5h5',
  persona: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0', documento: 'M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20V4a.5.5 0 0 1 .5-.5zM14 3.5V8h4M9 12.5h6M9 16h6',
  camara: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4V8zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z', listo: 'M5 12.5l4.5 4.5L19 7.5', ajuste: 'M12 4v16M6 8h12M6 8l-2.5 6h5L6 8zM18 8l-2.5 6h5L18 8z', ir: 'M9 5l7 7-7 7'
};
const ico = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${TRAZOS[n]}"/></svg>`;
const ICON = { gasto: 'bolsa', ingreso: 'ingreso', transferencia: 'transferencia', pago_tarjeta: 'tarjeta' };
const TABS = { inicio: ['inicio', 'Inicio'], movimientos: ['lista', 'Movimientos'], pagos: ['calendario', 'Pagos'], ajustes: ['ajustes', 'Ajustes'] };
const TITULOS = { atajos: 'Atajos', ajustes: 'Ajustes' };

// ---------- utilidades
const $ = (s, el = document) => el.querySelector(s);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// Los bancos escriben "MERCADOPAGO*BETTERC" o "e Compra Google Play": se muestra "Betterc" o "Google Play".
// Solo cambia lo que se ve: el nombre guardado queda igual y con él se reconoce la compra al volver a importar.
function bonito(nombre) {
  const t = String(nombre || '').trim(), [base, ...resto] = t.split(' · ');
  if (resto.length) return [bonito(base), ...resto].join(' · ');
  const corto = t.replace(/^(e|\d{1,2}) compra\s+/i, '').replace(/^(mercado ?pago|merpago|google|paypal|dlocal|sumup|payu|apple)\s*\*\s*/i, '').trim() || t;
  if (corto.length <= 3 || corto !== corto.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(corto)) return corto;
  return corto.toLowerCase().replace(/(^|[\s*./&-])([a-záéíóúñü])/g, (_, a, b) => a + b.toUpperCase()).replace(/(\S\s)(De|Del|La|Las|El|Los|Y|En|A)(?=\s)/g, (_, a, b) => a + b.toLowerCase());
}
// Un gasto se distingue por la inicial de su comercio, siempre con el mismo color; lo demás, por su ícono
function sello(tipo, nombre) {
  const t = tipo === 'gasto' && bonito(nombre), letra = t && (t.match(/[\p{L}\p{N}]/u) || [])[0];
  if (!letra) return `<div class="ic">${ico(ICON[tipo] || tipo)}</div>`;
  return `<div class="ic letra l-${[...t.toLowerCase()].reduce((a, c) => a + c.charCodeAt(0), 0) % 6}" aria-hidden="true">${esc(letra.toUpperCase())}</div>`;
}
// Al editar: si no se tocó el nombre se conserva el guardado; si se cambió, el anterior queda como nombre original
function renombrar(prev, viejo, nuevo, campo) {
  const queda = !nuevo ? (campo === 'nombre' ? viejo : '') : nuevo === bonito(viejo) ? viejo : nuevo;
  const original = prev.nombreBanco || (queda !== viejo ? viejo : '');
  return { ...(queda ? { [campo]: queda } : {}), ...(original ? { nombreBanco: original } : {}) };
}
const notaOriginal = (r, visible) => (r.id && r.nombreBanco && r.nombreBanco !== visible ? `<p class="mut small">Nombre original: ${esc(r.nombreBanco)}. Puedes cambiar el de arriba: al importar se reconoce por el original.</p>` : '');
function diaLabel(f) { const d = new Date(f + 'T12:00:00'); return d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }); }
function jwtPayload(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } }

// ---------- IndexedDB (copia local para uso sin internet)
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('mis-finanzas-v2', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('meta'); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode); const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  get(s, k) { return this.tx(s, 'readonly', st => st.get(k)); },
  all(s) { return this.tx(s, 'readonly', st => st.getAll()); },
  put(s, v, k) { return this.tx(s, 'readwrite', st => k === undefined ? st.put(v) : st.put(v, k)); },
  del(s, k) { return this.tx(s, 'readwrite', st => st.delete(k)); },
  clear(s) { return this.tx(s, 'readwrite', st => st.clear()); },
};

// ---------- Estado
const S = { items: new Map(), screen: 'loading', view: 'inicio', mes: hoy().slice(0, 7), session: null, syncMsg: '', mfa: null };

async function loadItems() {
  S.items = new Map();
  for (const r of await DB.all('items')) if (!r.deleted && r.data) S.items.set(r.id, r.data);
}
async function saveRaw(obj) {
  await DB.put('items', { id: obj.id, data: obj, deleted: false, dirty: true });
  S.items.set(obj.id, obj);
}
async function saveRec(obj) { obj.id = obj.id || uuid(); obj.mod = Date.now(); await saveRaw(obj); scheduleSync(); return obj; }
async function delRec(id) {
  await DB.put('items', { id, data: null, deleted: true, dirty: true, mod: Date.now() });
  S.items.delete(id); scheduleSync();
}
// Cálculos compartidos con el conector MCP (supabase/functions/_shared/nucleo.js)
const {
  mismoRegistro, registroParecido, montoEn, cambiarMonto, mesSinEstado, ingresosFijos, ingresoMov, ingresosPorRecibir, mesDeIngreso, ingresoFijoPara, crearIngresoFijo, resumenMes, filasPorPagar, lineasDelMes, movs, tpls, delMes, tarjetas, nombreTarjeta, claveTarjeta, esCredito, deudaTarjeta, detalleTarjetas, resolverTarjeta, mesFacturacion, opcionesMes, pagos, pagoMov, vencimiento, cuotaDelMes, ultimoMesCuota, textoCuota, pagoVisible, montoPago, mesDePagoCompra, mesDeGasto, esMarcaDeTarjeta, comprasTarjeta, esPagoTC, mismoNombre, palabras, GENERICAS, nombreParecido, PLATAFORMAS, fijoIgual, personas, nombrePersona, parteMonto, partesDe, totalDivPago, textoDiv, cargosDivididos, mesReembolso, cuentaPersonas, repartirAtrasado, pagoDeTarjeta, esCargoTarjeta, enTarjeta, cargosPendientes, pagadoEnMes, saldoTarjeta, porPagarMes, faltaTarjeta, atrasados, deudas, deudasDelMes, nombreDeuda, mesPagoDeuda, pagosDeuda, faltaDeudaMes, atrasosDeuda, cuentaDeudas, atrasadosDeuda, gastosDelMes, resumenPagos, porPagarDelMes, salidasDelMes, pendientesRecurrentes, registrarPagoTarjeta, mensajePagoTarjeta, eliminarConCuotas, estadoPago,
} = FinNucleo.crear(S, { saveRec: o => saveRec(o), delRec: id => delRec(id) });

// ---------- Supabase Auth + REST (sin librerías externas)
class AuthError extends Error { constructor(m, status) { super(m); this.status = status; } }
const Cloud = {
  async auth(path, body, method = 'POST', token) {
    const h = { apikey: SB.key, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    const r = await fetch(SB.url + '/auth/v1/' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new AuthError(traducir(j.msg || j.error_description || j.message || ('Error ' + r.status)), r.status);
    return j;
  },
  async store(j) {
    const p = jwtPayload(j.access_token);
    S.session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000,
      email: j.user?.email || S.session?.email || p.email, uid: p.sub, aal: p.aal };
    await DB.put('meta', S.session, 'session');
  },
  async signIn(email, password) { await this.store(await this.auth('token?grant_type=password', { email, password })); },
  async token() {
    if (!S.session) throw new AuthError('Sin sesión', 401);
    if (Date.now() > S.session.expires_at - 60000) await this.store(await this.auth('token?grant_type=refresh_token', { refresh_token: S.session.refresh_token }));
    return S.session.access_token;
  },
  async user() { return this.auth('user', null, 'GET', await this.token()); },
  async enroll() {
    return this.auth('factors', { factor_type: 'totp', friendly_name: 'Mis Finanzas ' + new Date().toISOString().slice(0, 16), issuer: 'Mis Finanzas' }, 'POST', await this.token());
  },
  async verify(factorId, code) {
    const t = await this.token();
    const ch = await this.auth(`factors/${factorId}/challenge`, {}, 'POST', t);
    await this.store(await this.auth(`factors/${factorId}/verify`, { challenge_id: ch.id, code }, 'POST', t));
  },
  async setPassword(password) { await this.auth('user', { password }, 'PUT', await this.token()); },
  async rest(path, opts = {}) {
    const t = await this.token();
    const r = await fetch(SB.url + '/rest/v1/' + path, { ...opts, headers: { apikey: SB.key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new AuthError(j.message || ('Error ' + r.status), r.status); }
    const txt = await r.text(); return txt ? JSON.parse(txt) : null;
  },
  async signOut() { try { await fetch(SB.url + '/auth/v1/logout', { method: 'POST', headers: { apikey: SB.key, Authorization: 'Bearer ' + S.session.access_token } }); } catch (e) { } },
};
function traducir(m) {
  if (/invalid login/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(m)) return 'La cuenta no está confirmada. Pide al administrador que la confirme en Supabase.';
  if (/invalid totp|invalid code|code.*(invalid|expired)/i.test(m)) return 'Código incorrecto o vencido. Prueba con el código nuevo.';
  if (/password should be|weak password/i.test(m)) return 'La contraseña es muy débil (usa 10+ caracteres, con letras y números).';
  if (/same.*password|different from the old/i.test(m)) return 'La nueva contraseña debe ser distinta a la anterior.';
  if (/refresh token/i.test(m)) return 'Tu sesión expiró. Ingresa de nuevo.';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Sin conexión con el servidor.';
  return m;
}

// ---------- Sincronización
let syncing = false, syncTimer = null;
function setSync(msg) { S.syncMsg = msg; const el = $('#sync'); if (el) el.textContent = msg; }
function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1200); }
async function sync() {
  if (!S.session || S.session.aal !== 'aal2' || syncing) return;
  if (!navigator.onLine) { setSync('Sin conexión · se sincronizará después'); return; }
  syncing = true; setSync('Sincronizando…');
  try {
    const dirty = (await DB.all('items')).filter(x => x.dirty);
    for (let i = 0; i < dirty.length; i += 200) {
      const chunk = dirty.slice(i, i + 200).map(x => ({ id: x.id, data: x.data || {}, deleted: !!x.deleted }));
      await Cloud.rest('items?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(chunk) });
    }
    for (const x of dirty) {
      const cur = await DB.get('items', x.id);
      if (cur && cur.deleted === x.deleted && (cur.data?.mod || cur.mod) === (x.data?.mod || x.mod)) { cur.dirty = false; await DB.put('items', cur); }
    }
    const since = (await DB.get('meta', 'lastSync')) || '1970-01-01T00:00:00Z';
    const sinceQ = new Date(new Date(since).getTime() - 120000).toISOString(); // margen de 2 min
    const rows = []; let off = 0;
    for (;;) {
      const r = await Cloud.rest(`items?select=id,data,deleted,updated_at&updated_at=gte.${encodeURIComponent(sinceQ)}&order=updated_at.asc&limit=1000&offset=${off}`);
      rows.push(...r); if (r.length < 1000) break; off += 1000;
    }
    let max = since, changed = false;
    for (const row of rows) {
      if (new Date(row.updated_at) > new Date(max)) max = row.updated_at;
      const cur = await DB.get('items', row.id);
      if (cur && cur.dirty) continue;
      const curMod = cur ? (cur.data?.mod || cur.mod || 0) : -1;
      if (cur && cur.deleted === row.deleted && curMod === (row.data?.mod || 0)) continue;
      await DB.put('items', { id: row.id, data: row.deleted ? null : row.data, deleted: row.deleted, dirty: false, mod: row.data?.mod });
      changed = true;
      if (row.deleted || !row.data?.kind) S.items.delete(row.id); else S.items.set(row.id, row.data);
    }
    await DB.put('meta', max, 'lastSync');
    setSync('Sincronizado · ' + new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }));
    if (changed && S.screen === 'main' && !$('#modal').innerHTML && S.view !== 'revision' && S.view !== 'revdeuda') renderMain();
  } catch (e) {
    console.warn(e);
    if (e.status === 400 || e.status === 401 || e.status === 403) {
      if (/expir|sesión|jwt|refresh/i.test(e.message) || e.status === 401) { setSync('Tu sesión expiró'); await expirarSesion(); return; }
    }
    setSync('No se pudo sincronizar: ' + e.message);
  } finally { syncing = false; }
}

// ---------- Flujo de ingreso: contraseña → 2FA
async function ingresar(email, password) {
  await Cloud.signIn(email, password);
  // Si en este dispositivo había datos de otra persona, se borran antes de continuar
  const owner = await DB.get('meta', 'owner');
  if (owner && owner !== S.session.uid) { await DB.clear('items'); await DB.del('meta', 'lastSync'); }
  await DB.put('meta', S.session.uid, 'owner');
  await pasoMFA();
}
async function pasoMFA() {
  const u = await Cloud.user();
  const f = (u.factors || []).find(x => x.factor_type === 'totp' && x.status === 'verified');
  if (f) { S.mfa = { factorId: f.id }; S.screen = 'mfa'; }
  else { const e = await Cloud.enroll(); S.mfa = { factorId: e.id, qr: e.totp.qr_code, secret: e.totp.secret, uri: e.totp.uri, nuevo: true }; S.screen = 'enroll'; }
  render();
}
async function verificarCodigo(code) {
  await Cloud.verify(S.mfa.factorId, code.replace(/\D/g, ''));
  if (S.session.aal !== 'aal2') throw new Error('No se pudo completar la verificación');
  const nuevo = S.mfa.nuevo; S.mfa = null;
  await entrar();
  if (nuevo) toast('Doble autenticación activada ✔', null, 4000);
}
// Un pago de tarjeta no tiene cuotas: si alguno quedó así, es una compra en cuotas guardada con el tipo equivocado
async function repararDatos() {
  for (const p of pagos().filter(x => x.tipo === 'pago_tarjeta' && x.cuotasTotal > 0)) await saveRec({ ...p, tipo: 'gasto', medio: 'credito', categoria: p.categoria || 'Compras' });
}
async function entrar() {
  await loadItems();
  await repararDatos();
  if (!tpls().length && !(await DB.get('meta', 'lastSync'))) {
    await sync(); // trae datos existentes antes de crear atajos de ejemplo
    if (!tpls().length) {
      await saveRec({ kind: 'tpl', nombre: 'Bencina', tipo: 'gasto', categoria: 'Bencina', medio: 'debito', monto: 0 });
      await saveRec({ kind: 'tpl', nombre: 'Supermercado', tipo: 'gasto', categoria: 'Supermercado', medio: 'debito', monto: 0 });
    }
  }
  S.screen = 'main'; render(); sync();
  let volver = null;
  try { volver = sessionStorage.getItem('volver'); sessionStorage.removeItem('volver'); } catch (e) { }
  if (volver) location.replace(volver);
}
async function expirarSesion() {
  S.session = null; await DB.del('meta', 'session');
  closeSheet(); S.screen = 'login'; S.loginMsg = 'Tu sesión expiró. Ingresa de nuevo (tus cambios sin sincronizar se conservan).'; render();
}
async function cerrarSesion() {
  await sync();
  if ((await DB.all('items')).some(x => x.dirty)) { toast('No se pudo sincronizar todo. Conéctate a internet e inténtalo de nuevo.', null, 6000); return; }
  await Cloud.signOut();
  await DB.clear('items'); await DB.clear('meta');
  location.reload();
}

// ---------- Respaldo
async function exportar() {
  const items = [...S.items.values()];
  const payload = { app: 'mis-finanzas', v: 2, exported_at: new Date().toISOString(), items };
  const name = `finanzas-respaldo-${hoy()}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Respaldo Mis Finanzas' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Respaldo descargado');
}
async function importar(file) {
  let j; try { j = JSON.parse(await file.text()); } catch (e) { throw new Error('El archivo no es un respaldo válido'); }
  if (j.app !== 'mis-finanzas' || j.v !== 2 || !Array.isArray(j.items)) throw new Error('El archivo no es un respaldo válido');
  let n = 0;
  for (const o of j.items) {
    if (!o || !o.id || !['mov', 'tpl', 'pag', 'tar', 'per', 'deu', 'ing'].includes(o.kind)) continue;
    const cur = S.items.get(o.id);
    if (cur && (cur.mod || 0) >= (o.mod || 0)) continue;
    await saveRaw(o); n++;
  }
  toast(`${n} registro${n === 1 ? '' : 's'} importado${n === 1 ? '' : 's'}`); scheduleSync(); render();
}

// ---------- UI genérica
const app = $('#app');
function toast(msg, action, ms = 3500) {
  const t = document.createElement('div'); t.className = 't';
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { action.fn(); t.remove(); };
  $('#toast').replaceChildren(t); setTimeout(() => t.remove(), ms);
}
// Con una ventana abierta la página de atrás queda fija; al cerrarla vuelve al mismo punto
function fijarFondo(si) {
  const b = document.body; if (si === b.classList.contains('fija')) return;
  if (si) { S.scrollAntes = window.scrollY; b.style.top = `-${S.scrollAntes}px`; b.classList.add('fija'); }
  else { b.classList.remove('fija'); b.style.top = ''; window.scrollTo(0, S.scrollAntes || 0); }
}
function openSheet(html) {
  if (!$('#modal .sheet')) S.volverA = document.activeElement;
  $('#modal').innerHTML = `<div class="overlay" data-act="overlay"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="hoja-titulo" tabindex="-1">${html}</div></div>`;
  fijarFondo(true);
  const h = $('#modal h2:not([hidden] *)') || $('#modal h2'); if (h) h.id = 'hoja-titulo';
  ajustarMonto($('#modal form'));
  const f = $('#modal input:not([type=radio]):not([type=checkbox]):not([type=file])');
  if (f && f.offsetParent && !('ontouchstart' in window)) f.focus(); else $('#modal .sheet').focus();
}
function closeSheet() { $('#modal').innerHTML = ''; fijarFondo(false); if (S.volverA?.isConnected) S.volverA.focus({ preventScroll: true }); S.volverA = null; }
function confirmar(titulo, texto, si = 'Sí', peligro = false, no = 'Cancelar') {
  return new Promise(res => {
    openSheet(`<h2>${esc(titulo)}</h2><p class="mut">${esc(texto)}</p>
      <div class="acts"><button class="btn sec" data-act="cf-no">${esc(no)}</button><button class="btn ${peligro ? 'danger' : ''}" data-act="cf-si">${esc(si)}</button></div>`);
    S.cfRes = v => { S.cfRes = null; closeSheet(); res(v); };
  });
}

function qrSrc(qr) {
  // Supabase entrega el QR como SVG en un data: URI sin codificar (los "#" lo rompen en <img>).
  // Se convierte a un blob local, que el navegador muestra sin problemas.
  let svg = qr || '';
  if (svg.startsWith('data:')) {
    const i = svg.indexOf(','); const meta = svg.slice(0, i); svg = svg.slice(i + 1);
    if (/;base64/i.test(meta)) { try { svg = atob(svg); } catch (e) { } }
    else if (/%[0-9a-f]{2}/i.test(svg)) { try { svg = decodeURIComponent(svg); } catch (e) { } }
  }
  if (!svg.trim().startsWith('<')) return qr;
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
}

// ---------- Pantallas
function render() { if (S.screen === 'main') renderMain(); else renderAuth(); }

function renderAuth() {
  const logo = `<div class="logo">$</div>`;
  let html = '';
  const codeInput = `<label>Código de 6 dígitos<input name="code" class="big" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required placeholder="000000"></label>`;
  if (S.screen === 'loading') html = `<div class="lock">${logo}<p class="mut">Cargando…</p></div>`;
  else if (S.screen === 'noconfig') html = `<div class="lock">${logo}<h1>Falta configurar</h1>
    <p class="mut">Completa <b>config.js</b> con la URL y la publishable key de tu proyecto Supabase (ver GUIA.md, paso 1).</p></div>`;
  else if (S.screen === 'login') html = `<form class="lock" id="f-login">${logo}<h1>Mis Finanzas</h1>
    ${S.loginMsg ? `<p class="note">${esc(S.loginMsg)}</p>` : `<p class="mut small">Ingresa con la cuenta que te creó el administrador.</p>`}
    <label>Correo<input type="email" name="email" required autocomplete="username"></label>
    <label>Contraseña<input type="password" name="pw" required autocomplete="current-password"></label>
    <div class="err" id="err"></div>
    <button class="btn">Ingresar</button></form>`;
  else if (S.screen === 'mfa') html = `<form class="lock" id="f-mfa">${logo}<h1>Verificación</h1>
    <p class="mut small">Abre tu app de autenticación (Google Authenticator, Microsoft Authenticator…) y escribe el código de <b>Mis Finanzas</b>.</p>
    ${codeInput}<div class="err" id="err"></div>
    <button class="btn">Verificar</button>
    <button type="button" class="link" data-act="salir-login">Usar otra cuenta</button></form>`;
  else if (S.screen === 'enroll') html = `<form class="lock" id="f-mfa">${logo}<h1>Activa la doble autenticación</h1>
    <p class="mut small">Es obligatoria y se hace una sola vez. Necesitas una app de autenticación en tu celular: <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> o similar.</p>
    <div class="card" style="text-align:center">
      <p class="small"><b>Si estás en un computador:</b> escanea este código con la app.</p>
      <img src="${esc(S.mfa.qrUrl || (S.mfa.qrUrl = qrSrc(S.mfa.qr)))}" alt="Código QR" width="190" height="190" style="background:#fff;border-radius:12px;padding:8px">
      <p class="small" style="margin-top:12px"><b>Si estás en el mismo celular:</b></p>
      <a class="btn sec" href="${esc(S.mfa.uri)}">Abrir en mi app de autenticación</a>
      <p class="mut small">o copia esta clave y agrégala a mano:</p>
      <p style="font-family:monospace;font-size:15px;word-break:break-all;user-select:all">${esc(S.mfa.secret)}</p>
      <button type="button" class="link" data-act="copiar-secreto">Copiar clave</button>
    </div>
    <p class="mut small">Luego escribe el código de 6 dígitos que aparece en la app:</p>
    ${codeInput}<div class="err" id="err"></div>
    <button class="btn">Activar y entrar</button>
    <button type="button" class="link" data-act="salir-login">Cancelar</button></form>`;
  app.innerHTML = html;
}

function renderMain() {
  const conMes = S.view === 'inicio' || S.view === 'movimientos' || S.view === 'pagos', revisando = S.view === 'revision' || S.view === 'revdeuda';
  // Al redibujar, el foco del teclado vuelve al mismo botón
  const foco = app.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
  const pestana = ([k, [i, t]]) => { const on = S.view === k || (k === 'ajustes' && S.view === 'atajos'); return `<button data-act="tab" data-v="${k}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}>${ico(i)}${t}</button>`; };
  const tabs = Object.entries(TABS).map(pestana);
  if (!revisando) tabs.splice(2, 0, `<button class="fab" data-act="nuevo" aria-label="Agregar movimiento">${ico('mas')}</button>`);
  app.innerHTML = `
    ${conMes ? `<header class="top"><button class="icon" data-act="mes" data-d="-1" aria-label="Mes anterior">‹</button>
      <h1 class="mes" aria-live="polite">${mesLabel(S.mes)}</h1><button class="icon" data-act="mes" data-d="1" aria-label="Mes siguiente">›</button></header>`
      : `<header class="top"><h1 class="mes">${TITULOS[S.view] || 'Revisar estado de cuenta'}</h1><span></span></header>`}
    <div class="sync" id="sync">${esc(S.syncMsg)}</div>
    <main>${VIEWS[S.view]()}</main>
    <nav class="tabs" aria-label="Secciones">${tabs.join('')}</nav>`;
  if (foco?.act) [...app.querySelectorAll(`[data-act="${foco.act}"]`)].find(b => ['v', 'd', 'id'].every(k => b.dataset[k] === foco[k]))?.focus({ preventScroll: true });
}

function bars(rows, total) {
  return rows.map(([k, v, n]) => `<button class="bar" data-act="ver-categoria" data-v="${esc(k)}"><span class="bar-l"><span>${esc(k)} <span class="mut small">· ${n}</span></span><span>${clp(v)}${ico('ir')}</span></span>
    <span class="bar-t"><i style="width:${total ? Math.max(2, v / total * 100).toFixed(1) : 0}%"></i></span></button>`).join('');
}
function rendimientos() {
  const f = movs().filter(x => isBencina(x.categoria) && x.km > 0 && x.litros > 0).sort((a, b) => a.km - b.km);
  const out = [];
  for (let i = 1; i < f.length; i++) { const d = f[i].km - f[i - 1].km; if (d > 0) out.push(d / f[i].litros); }
  return out;
}

// Inicio: todo lo que se paga en el mes, con cuánto va pagado. Cada fila lleva a su pestaña de Pagos.
function seccionPorPagar(m) {
  const { filas: datos, pp, total, pct, atrasado } = filasPorPagar(m);
  const filas = datos.map(f => ({ ...f, color: f.tipo === 'tarjeta' ? colorTarjeta(f.tarjetaId) : '' }));
  if (!filas.length) return '';
  return `<section class="card porpagar" aria-label="Por pagar este mes">
    <div class="bar-l"><h3>Por pagar</h3><b class="${pp.total ? '' : 'ok'}">${pp.total ? clp(pp.total) : 'Todo pagado'}</b></div>
    <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Pagado"><div style="width:${pct}%"></div></div>
    <p class="mut small">Pagado ${clp(pp.pagado)} de ${clp(total)}${pp.variables ? `. ${pp.variables} sin monto fijo` : ''}</p>
    ${filas.map(f => `<button class="fila-pp ${f.color || ''}" data-act="ir-pagos" data-sub="${f.sub}">
      <i class="${f.color ? 'punto' : 'punto vacio'}" aria-hidden="true"></i>
      <span class="tx"><b>${esc(f.nombre)}</b><small class="${f.estado[0]}">${esc(f.estado[1])}</small></span>
      <span class="am">${f.monto ? clp(f.monto) : ''}</span></button>`).join('')}
    ${atrasado ? `<button class="fila-pp aviso" data-act="ir-pagos" data-sub="tarjetas"><span class="tx"><b>Atrasado de meses anteriores</b><small>No está sumado arriba</small></span><span class="am bad">${clp(atrasado)}</span></button>` : ''}
  </section>`;
}

const VIEWS = {
  inicio() {
    const m = S.mes, { gastos, G, I, IP, T, MD, MDpend, bal, queda } = resumenMes(m);
    const ben = gastos.filter(x => isBencina(x.categoria)), litros = ben.reduce((a, x) => a + (+x.litros || 0), 0), rend = rendimientos();
    const ts = tpls();
    const linea = (nombre, monto, signo, nota) => `<div class="linea"><span>${nombre}${nota ? `<small>${nota}</small>` : ''}</span><b>${signo}${clp(monto)}</b></div>`;
    const kmL = v => v.toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' km/l';
    return `
      <section class="card cuenta" aria-label="Cuenta del mes">
        ${linea('Ingresos', I, '', IP ? `Falta recibir ${clp(IP)}` : '')}
        ${MD ? linea('Te deben', MD, '+ ', MDpend === MD ? 'Aún no te pagan' : MDpend ? `Falta recibir ${clp(MDpend)}` : 'Ya te pagaron todo') : ''}
        ${linea('Gastos del mes', G, '− ')}
        ${T ? linea('Transferencias', T, '− ') : ''}
        <div class="linea total"><span>Te queda</span><b class="${bal < 0 ? 'bad' : 'ok'}">${clp(bal)}</b></div>
        ${queda !== bal ? `<p class="mut small">Pagando todo lo que vence este mes te quedan ${clp(queda)}.</p>` : ''}
        <details><summary>¿Qué cuenta aquí?</summary><ul>
          <li><b>Gastos del mes:</b> tus compras, las cuotas y cargos de cada tarjeta que se cobran este mes, tus fijos (aunque no los hayas marcado) y lo que debes a otras personas.</li>
          <li><b>Te deben:</b> la parte de otras personas en tus gastos de este mes. Cuenta aunque todavía no te paguen.</li>
          <li>Lo que pagas a la tarjeta no se vuelve a contar: sus compras ya están en Gastos.</li>
        </ul></details>
      </section>
      ${seccionPorPagar(m)}
      ${ts.length ? `<section class="card"><div class="form-cab"><h3>Atajos</h3><button class="link" data-act="tab" data-v="atajos">Editar</button></div><div class="atajos">${ts.slice(0, 9).map(t => `<button class="atajo" data-act="usar" data-id="${t.id}"><b>${esc(t.nombre)}</b><span>${t.monto ? clp(t.monto) : 'Ingresar monto'}</span></button>`).join('')}</div></section>` : ''}
      ${gastos.length ? `<section class="card"><h3>Gastos por categoría</h3>${bars(group(gastos, x => x.categoria || 'Otros'), G)}</section>` : ''}
      ${litros || rend.length ? `<section class="card"><h3>Bencina</h3><div class="kpis">
        <div class="kpi"><div class="mut small">Este mes</div><div class="v">${clp(sum(ben))}</div>${litros ? `<div class="mut small">${litros.toLocaleString('es-CL', { maximumFractionDigits: 1 })} litros</div>` : ''}</div>
        ${rend.length ? `<div class="kpi"><div class="mut small">Rendimiento</div><div class="v">${kmL(rend[rend.length - 1])}</div><div class="mut small">Promedio ${kmL(rend.reduce((a, b) => a + b, 0) / rend.length)}</div></div>` : ''}
      </div></section>` : ''}`;
  },
  movimientos() {
    const m = S.mes, filtro = S.filtroMedio || '';
    const { registrados, cuotas, ajustes, fijos, deudas, porRecibir, montoCuota, G, I, T } = lineasDelMes(m, filtro);
    let html = `<div class="vistas">${Object.entries({ '': 'Todos', ...MEDIOS }).map(([k, v]) => `<button class="vista ${k === filtro ? 'on' : ''}" aria-pressed="${k === filtro}" data-act="filtro-medio" data-v="${k}">${v}</button>`).join('')}</div>
      <section class="card tres">
        <div class="res"><small>${filtro ? `Gastos con ${MEDIOS[filtro].toLowerCase()}` : 'Gastos'}</small><b>${clp(G)}</b></div>
        ${filtro ? '' : `<div class="res"><small>Ingresos</small><b>${clp(I)}</b></div>`}
        ${filtro || !T ? '' : `<div class="res"><small>Transferencias</small><b>${clp(T)}</b></div>`}
      </section>`;
    const fila = (act, id, tipo, titulo, sub, monto, extra = '') => `<button class="row" data-act="${act}" ${id ? `data-id="${esc(id)}"` : ''} ${extra}>${sello(tipo, titulo)}
      <div class="tx"><b>${esc(bonito(titulo))}</b><span>${esc(sub)}</span></div><div class="am">-${clp(monto)}</div></button>`;
    const seccion = (titulo, cuerpo) => (cuerpo ? `<h3 class="sec-mov">${titulo}</h3>${cuerpo}` : '');
    let dia = '', dias = '';
    for (const x of registrados) {
      if (x.fecha !== dia) { dia = x.fecha; dias += `<div class="day">${esc(diaLabel(dia))}</div>`; }
      dias += rowHTML(x);
    }
    html += seccion('Ingresos fijos por recibir', porRecibir.map(g => `<button class="row" data-act="detalle-ingreso" data-id="${esc(g.id)}">${sello('ingreso')}
      <div class="tx"><b>${esc(g.nombre)}</b><span>Todos los meses · día ${g.dia}</span></div><div class="am ok">${clp(g.monto)}</div></button>`).join(''));
    html += seccion('Día a día', dias);
    html += seccion('Cuotas y fijos de tarjetas', cuotas.sort((a, b) => (nombreTarjeta(a.tarjetaId)).localeCompare(nombreTarjeta(b.tarjetaId)) || a.nombre.localeCompare(b.nombre))
      .map(p => fila('detalle-cargo', p.id, 'gasto', p.nombre, [nombreTarjeta(p.tarjetaId), p.cuotasTotal ? `cuota ${cuotaDelMes(p, m)} de ${p.cuotasTotal}` : 'fijo', pagoMov(p, m) && 'pagada'].filter(Boolean).join(' · '), montoCuota(p))).join(''));
    html += seccion('Ajustes del estado de cuenta', ajustes.map(x => fila('ir-pagos', '', 'ajuste', 'Saldo anterior y ajustes', `${nombreTarjeta(x.tarjetaId)} · diferencia con el total facturado`, x.monto, 'data-sub="tarjetas"')).join(''));
    html += seccion('Fijos por pagar', fijos.map(x => fila('detalle-cargo', x.p.id, x.p.tipo, x.p.nombre,
      `${x.p.tipo === 'transferencia' ? 'Transferencia · ' : ''}por pagar · vence el ${+vencimiento(x.p, m).slice(8, 10)}/${+vencimiento(x.p, m).slice(5, 7)}`, montoPago(x.p, m), 'data-sub="recurrentes"')).join(''));
    html += seccion('Lo que debes a otros', deudas.map(d => fila('detalle-deuda', d.id, 'gasto', d.nombre, `Yo debo a ${nombrePersona(d.personaId)}${d.cuotasTotal > 1 ? ` · cuota ${cuotaDelMes(d, m)} de ${d.cuotasTotal}` : ''}`, d.monto)).join(''));
    if (!registrados.length && !cuotas.length && !fijos.length && !deudas.length && !ajustes.length && !porRecibir.length)
      html += `<div class="empty">${filtro ? `No hay gastos con ${MEDIOS[filtro].toLowerCase()} en ${mesLabel(m).toLowerCase()}.` : `No hay nada en ${mesLabel(m).toLowerCase()}.<br>Toca + para agregar un movimiento.`}</div>`;
    return html;
  },
  pagos() {
    const r = resumenPagos(S.mes), atraso = [...atrasados(S.mes), ...atrasadosDeuda(S.mes)], vista = S.pagosVista || 'tarjetas', recurrentes = r.lista.filter(x => !esPagoTC(x.p)), pp = porPagarDelMes(S.mes);
    // Arriba, en corto: cuánto falta y lo atrasado plegado. El detalle por fila está en Inicio.
    const totalMes = pp.pagado + pp.total, pct = totalMes ? Math.round(pp.pagado / totalMes * 100) : 100, atrasado = atraso.reduce((a, x) => a + x.falta, 0);
    const falta = `<span class="res"><small>Por pagar${pp.variables ? ` · ${pp.variables} sin monto` : ''}</small><b class="${pp.total ? '' : 'ok'}">${pp.total ? clp(pp.total) : 'Todo pagado'}</b></span>`;
    return `<section class="card resumen" aria-label="Por pagar este mes">
        ${atraso.length ? `<details><summary>${falta}<span class="res der"><small>Atrasado de antes</small><b class="bad">${clp(atrasado)}</b></span></summary>
          ${atraso.map(a => `<div class="bar-l small"><span>${esc(bonito(a.p.nombre))} <span class="mut">${esc(mesLabel(a.mes))}</span></span><span>${clp(a.falta)}</span></div>`).join('')}</details>` : falta}
        <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Pagado del mes"><div style="width:${pct}%"></div></div>
      </section>
      <div class="vistas">${Object.entries({ tarjetas: 'Tarjetas', recurrentes: 'Fijos', medeben: 'Me deben', yodebo: 'Yo debo' }).map(([k, v]) => `<button class="vista ${k === vista ? 'on' : ''}" aria-pressed="${k === vista}" data-act="vista-pagos" data-v="${k}">${v}</button>`).join('')}</div>
      ${vista === 'tarjetas' ? `<label class="btn sec" style="color:var(--tx)">${ico('documento')} Importar estado de cuenta<input type="file" accept="application/pdf,.pdf" id="imp-eecc" hidden></label>
        ${vistaTarjetas(r.lista, S.mes)}`
      : vista === 'medeben' ? vistaMeDeben(S.mes) : vista === 'yodebo' ? vistaYoDebo(S.mes) : `<button class="btn" data-act="nuevo-pago">+ Agregar pago fijo</button>
        ${recurrentes.map(x => filaPago(x, S.mes)).join('') || '<div class="empty">Agrega lo que pagas todos los meses sin tarjeta de crédito: arriendo, luz, internet…</div>'}
        <h3 class="sec-mov">Ingresos fijos</h3>
        ${ingresosFijos().filter(g => ingresoMov(g, S.mes) || pagoVisible(g, S.mes)).map(g => filaIngreso(g, S.mes)).join('') || '<div class="empty">Agrega tu sueldo una vez y cuenta solo todos los meses.</div>'}
        <button class="btn sec" data-act="nuevo-ingreso">+ Agregar ingreso fijo</button>`}`;
  },
  revision() {
    const r = S.imp;
    return `<form id="f-import" autocomplete="off">
      <div class="card"><h3>${esc(r.nombre)}</h3><div class="kpis">
        <div class="kpi"><div class="mut small">Total a pagar</div><div class="v">${clp(r.total)}</div></div>
        <div class="kpi"><div class="mut small">Pagar hasta</div><div class="v">${esc(r.vence.split('-').reverse().join('/'))}</div></div>
      </div>${tarjetaCampo({ id: 'x' })}
      <label>Registrar en el mes<select name="mesPago">
        ${[...new Set([...[-2, -1, 0, 1].map(d => shiftMes(r.mes, d)), S.mes])].sort().map(m => `<option value="${m}" ${m === S.mes ? 'selected' : ''}>${mesLabel(m)}</option>`).join('')}
      </select></label>
      <p class="small warn" id="imp-mes" hidden></p>
      <div class="note" id="imp-res"></div></div>
      <p class="mut small">Revisa cada línea y corrige lo que haga falta. Nada se guarda hasta que confirmes.</p>
      <div class="imp-cab" aria-hidden="true"><span>Descripción</span><span>Fecha</span><span>Valor</span><span>Qué hacer</span><span>Cuota</span><span>De</span></div>
      ${r.lineas.map((l, i) => `<div class="imp" data-i="${i}" data-accion="${esc(l.accion)}">
        <input name="desc" maxlength="60" value="${esc(l.desc)}" aria-label="Descripción">
        <div class="two"><label><span class="lb">Fecha</span><input type="date" name="fecha" value="${esc(l.fecha)}"></label>
          <label><span class="lb">Valor</span><input name="monto" inputmode="numeric" value="${l.monto > 0 ? fmtNum(l.monto) : ''}"></label></div>
        <label><span class="lb">Qué hacer</span><select name="accion">
          ${Object.entries({ cuotas: 'Compra en cuotas', compra: 'Compra de una sola vez', fijo: 'Pago fijo', cargo: 'Cargo o interés', ignorar: 'No registrar' }).map(([k, v]) => `<option value="${k}" ${k === l.accion ? 'selected' : ''}>${v}</option>`).join('')}
        </select></label>
        <div class="two" data-cuotas><label><span class="lb">Cuota actual</span><input name="n" inputmode="numeric" value="${l.n}"></label><label><span class="lb">De un total de</span><input name="de" inputmode="numeric" value="${l.de}"></label></div>
        ${l.aviso ? `<p class="small warn">⚠️ ${esc(l.aviso)}</p>` : ''}
        <p class="small warn" data-desfase hidden></p>
      </div>`).join('')}
      <div class="err" id="err"></div>
      <div class="acts"><button type="button" class="btn sec" data-act="cancelar-import">Cancelar</button><button class="btn">Confirmar y guardar</button></div>
    </form>`;
  },
  revdeuda() {
    const r = S.impDeuda, ps = personas(), lineas = r.lineas.map((l, i) => [l, i]).filter(([l]) => !l.pago);
    return `<form id="f-deudas" autocomplete="off">
      <div class="card"><h3>Estado de cuenta de otra persona</h3>
        <p class="mut small">${esc(r.nombre)} · vence el ${esc(r.vence.split('-').reverse().join('/'))}. Solo se guardan las líneas que marques; el PDF no sale de tu dispositivo.</p>
        <label>¿De quién es?<select name="personaId">
          ${ps.map(t => `<option value="${esc(t.id)}" ${t.id === r.personaId ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}
          <option value="__nueva" ${ps.length ? '' : 'selected'}>+ Nueva persona…</option></select></label>
        <div data-persona-nueva><label>Nombre<input name="personaNueva" maxlength="40" placeholder="Ej: Ana"></label></div>
        <label>Cuenta como gasto en<select name="mes">${opcionesMes(r.mes, r.mes)}</select></label>
        <div class="note" id="deu-res"></div></div>
      <p class="mut small">Marca lo que es tuyo y elige cuánto te corresponde: completo, un porcentaje o un monto por cuota.</p>
      ${lineas.map(([l, i]) => filaDeuda(l, i)).join('') || '<div class="empty">No encontré compras en este estado de cuenta.</div>'}
      <div class="err" id="err"></div>
      <div class="acts"><button type="button" class="btn sec" data-act="cancelar-deuda">Cancelar</button><button class="btn">Guardar lo mío</button></div>
    </form>`;
  },
  atajos() {
    const ts = tpls();
    return `<button class="link" data-act="tab" data-v="ajustes">‹ Volver a Ajustes</button><p class="mut small">Un atajo guarda un movimiento que repites. Si tiene monto, se registra con un solo toque desde Inicio; si no, te pide solo el monto.</p>
      <button class="btn" data-act="nuevo-atajo">+ Nuevo atajo</button>
      ${ts.map(t => `<button class="row" data-act="editar-atajo" data-id="${t.id}">${sello(t.tipo, t.nombre)}
        <div class="tx"><b>${esc(t.nombre)}</b><span>${esc(TIPOS[t.tipo])}${t.categoria ? ' · ' + esc(t.categoria) : ''}${t.persona ? ' · ' + esc(t.persona) : ''}${t.medio ? ' · ' + MEDIOS[t.medio] : ''}${nombreTarjeta(t.tarjetaId) ? ' · ' + esc(nombreTarjeta(t.tarjetaId)) : ''}</span></div>
        <div class="am">${t.monto ? clp(t.monto) : '—'}</div></button>`).join('') || '<div class="empty">Aún no tienes atajos.</div>'}`;
  },
  ajustes() {
    return `
      <div class="card"><h3>Cuenta</h3>
        <p>Conectado como <b>${esc(S.session?.email || '')}</b></p>
        <p class="mut small">Doble autenticación activa · ${esc(S.syncMsg)}</p>
        <button class="btn sec" data-act="sync">Sincronizar ahora</button>
        <button class="btn sec" data-act="pw">Cambiar contraseña</button>
        <button class="btn danger" data-act="logout">Cerrar sesión</button>
        <p class="mut small">Al cerrar sesión se borran los datos de este dispositivo (siguen en tu cuenta). Úsalo si el dispositivo es compartido.</p></div>
      <div class="card"><h3>Mis tarjetas</h3>
        ${tarjetas().map(t => `<button class="row" data-act="editar-tarjeta" data-id="${esc(t.id)}">${sello('tarjeta')}<div class="tx"><b>${esc(t.nombre)}</b><span>Por pagar ${clp(faltaTarjeta(t.id, S.mes))}</span></div></button>`).join('') || '<p class="mut small">Agrega tus tarjetas de crédito para ver cuánto debes en cada una.</p>'}
        <button class="btn sec" data-act="nueva-tarjeta">+ Agregar tarjeta</button></div>
      <div class="card"><h3>Personas</h3>
        ${personas().map(t => `<button class="row" data-act="editar-persona" data-id="${esc(t.id)}">${sello('persona')}<div class="tx"><b>${esc(t.nombre)}</b></div></button>`).join('') || '<p class="mut small">Agrega a quienes comparten gastos contigo. Solo se guarda el nombre.</p>'}
        <button class="btn sec" data-act="nueva-persona">+ Agregar persona</button></div>
      <div class="card"><h3>Atajos</h3><p class="mut small">Movimientos que repites, a un toque desde Inicio.</p>
        <button class="btn sec" data-act="tab" data-v="atajos">${tpls().length ? `Ver mis atajos (${tpls().length})` : 'Crear un atajo'}</button></div>
      <div class="card"><h3>Respaldo</h3><p class="mut small">Descarga una copia de tus datos (archivo JSON sin cifrar: guárdalo en un lugar seguro).</p>
        <button class="btn sec" data-act="exportar">Exportar respaldo</button>
        <label class="btn sec" style="color:var(--tx)">Importar respaldo<input type="file" accept="application/json,.json" id="imp" hidden></label></div>
      <p class="mut small" style="text-align:center">${movs().length} movimientos · ${tpls().length} atajos · ${pagos().length} pagos fijos y de tarjeta</p>`;
  },
};
function filaCompra(x) {
  const div = x.div ? textoDiv(x.div, x.monto) : '';
  return `<button class="row" data-act="detalle-mov" data-id="${esc(x.id)}">${x.cargo ? sello('documento') : sello('gasto', x.nota || x.categoria)}
    <div class="tx"><b>${esc(bonito(x.nota || x.categoria || 'Compra'))}</b><span>${esc((x.fecha || '').split('-').reverse().join('/'))}</span>${div ? `<span class="ok">${esc(div)}</span>` : ''}</div>
    <div class="am">${clp(x.monto)}</div></button>`;
}
function vistaMeDeben(m) {
  const cuentas = cuentaPersonas(m), delMes = cuentas.reduce((a, c) => a + Math.max(0, c.mes), 0), atrasado = cuentas.reduce((a, c) => a + c.atrasado, 0);
  const conMovimiento = cuentas.filter(c => c.delMes.length || c.abonosMes.length || c.atrasado);
  return `<div class="card"><div class="kpis">
      <div class="kpi"><div class="mut small">Me deben este mes</div><div class="v ${delMes ? 'ok' : ''}">${clp(delMes)}</div></div>
      <div class="kpi"><div class="mut small">Total con meses anteriores</div><div class="v ${delMes + atrasado ? 'ok' : ''}">${clp(delMes + atrasado)}</div></div></div>
      <p class="mut small">Lo que te deben de los gastos de cada mes ya suma a tu balance de ese mes, aunque aún no te paguen. Para dividir algo, toca la compra, la cuota o el pago fijo y elige Dividir.</p></div>
    <button class="btn sec" data-act="nueva-persona">+ Agregar persona</button>
    ${conMovimiento.map(c => `<section class="bloque persona"><div class="bar-l"><b>${esc(c.t.nombre)}</b><b class="${c.mes > 0 ? 'ok' : ''}">${c.mes < 0 ? `A favor ${clp(-c.mes)}` : clp(c.mes)}</b></div>
      ${c.delMes.map(d => `<button class="bar-l small" data-act="detalle-parte" data-id="${esc(d.id)}" data-persona="${esc(c.t.id)}"><span>${esc(bonito(d.nombre))}${d.pct && d.pct !== 100 ? ` (${String(d.pct).replace('.', ',')}%)` : ''}</span><span>${clp(d.monto)}${ico('ir')}</span></button>`).join('')}
      ${c.abonosMes.map(a => `<button class="row" data-act="detalle-mov" data-id="${esc(a.id)}">${sello('ingreso')}<div class="tx"><b>Te pagó</b><span>${esc(a.fecha.split('-').reverse().join('/'))}</span></div><div class="am ok">-${clp(a.monto)}</div></button>`).join('')}
      ${c.mes > 0 ? `<button class="btn" data-act="registrar-reembolso" data-id="${esc(c.t.id)}" data-monto="${c.mes}" data-mes="${m}">Me pagó ${clp(c.mes)}</button>` : ''}
      ${c.atrasado ? `<div class="bar-l small" style="margin-top:12px"><span class="warn">Atrasado de meses anteriores</span><span class="warn">${clp(c.atrasado)}</span></div>
        <div class="mut small">${esc(c.atrasos.map(x => `${mesLabel(x.mes)}: ${clp(x.falta)}`).join(' · '))}</div>
        <button class="btn sec" data-act="registrar-reembolso" data-id="${esc(c.t.id)}" data-monto="${c.atrasado}" data-mes="antes:${m}">Me pagó lo atrasado</button>` : ''}</section>`).join('') || '<div class="empty">Nadie te debe en este mes.</div>'}`;
}
function vistaYoDebo(m) {
  const cuentas = cuentaDeudas(m), delMes = cuentas.reduce((a, c) => a + Math.max(0, c.mes), 0), atrasado = cuentas.reduce((a, c) => a + c.atrasado, 0);
  const conMovimiento = cuentas.filter(c => c.delMes.length || c.pagosMes.length || c.atrasado);
  return `<div class="card"><div class="kpis">
      <div class="kpi"><div class="mut small">Debo este mes</div><div class="v">${clp(delMes)}</div></div>
      <div class="kpi"><div class="mut small">Total con meses anteriores</div><div class="v ${atrasado ? 'bad' : ''}">${clp(delMes + atrasado)}</div></div></div>
      <p class="mut small">Lo que debes a otras personas (de su tarjeta o agregado a mano) cuenta como gasto en el mes que se paga. Lo que les pagas solo baja la deuda de ese mes.</p></div>
    <button class="btn" data-act="nueva-deuda">+ Nueva deuda</button>
    <label class="btn sec" style="color:var(--tx)">${ico('documento')} Subir estado de cuenta de otra persona<input type="file" accept="application/pdf,.pdf" id="imp-deuda" hidden></label>
    ${conMovimiento.map(c => `<section class="bloque persona"><div class="bar-l"><b>${esc(c.t.nombre)}</b><b>${c.mes < 0 ? `A favor ${clp(-c.mes)}` : clp(c.mes)}</b></div>
      ${c.delMes.map(d => `<button class="row" data-act="detalle-deuda" data-id="${esc(d.id)}">${sello('gasto', d.nombre)}<div class="tx"><b>${esc(nombreDeuda({ ...d, nombre: bonito(d.nombre) }, m))}</b><span>${d.manual ? (d.cuotasTotal > 1 ? `Total ${clp(d.compraTotal || d.monto * d.cuotasTotal)}` : 'Agregada a mano') : d.pct ? `Tu parte: ${String(d.pct).replace('.', ',')}% de ${clp(d.lineaMonto)}` : d.lineaMonto && d.lineaMonto !== d.monto ? `Tu parte de ${clp(d.lineaMonto)}` : 'Completo'}</span></div><div class="am">${clp(d.monto)}</div></button>`).join('')}
      ${c.pagosMes.map(a => `<button class="row" data-act="detalle-mov" data-id="${esc(a.id)}">${sello('listo')}<div class="tx"><b>Pagado</b><span>${esc(a.fecha.split('-').reverse().join('/'))}</span></div><div class="am ok">-${clp(a.monto)}</div></button>`).join('')}
      ${c.mes > 0 ? `<button class="btn" data-act="pagar-deuda" data-id="${esc(c.t.id)}" data-monto="${c.mes}" data-mes="${m}">Pagar ${clp(c.mes)}</button>` : ''}
      ${c.atrasado ? `<div class="bar-l small" style="margin-top:12px"><span class="bad">Atrasado de meses anteriores</span><span class="bad">${clp(c.atrasado)}</span></div>
        <div class="mut small">${esc(c.atrasos.map(x => `${mesLabel(x.mes)}: ${clp(x.falta)}`).join(' · '))}</div>
        <button class="btn sec" data-act="pagar-deuda" data-id="${esc(c.t.id)}" data-monto="${c.atrasado}" data-mes="antes:${m}">Pagar lo atrasado</button>` : ''}</section>`).join('') || '<div class="empty">No le debes a nadie en este mes.</div>'}`;
}
// Una línea del estado de cuenta ajeno que ya está registrada como deuda de esa persona
function deudaIgual(l, personaId, mes, usados) {
  return deudas().find(d => d.personaId === personaId && !usados.has(d.id) && (d.cuotasTotal || 1) === (l.de || 1) && Math.abs((d.lineaMonto || d.monto) - l.monto) <= 50
    && (d.fecha === l.fecha || registroParecido(d, l.desc)) && ultimoMesCuota(d) >= shiftMes(mes, -2));
}
function marcarDeudasExistentes(r, personaId) {
  const usados = new Set();
  for (const l of r.lineas) {
    const d = !l.pago && personaId && deudaIgual(l, personaId, r.mes, usados);
    l.deudaId = d ? d.id : ''; if (d) usados.add(d.id);
  }
}
function filaDeuda(l, i) {
  const cuota = l.de > 1 ? (l.n === 0 ? `${l.de} cuotas · parte en ${mesLabel(l.primerMes || shiftMes(S.impDeuda.mes, 1))}` : `Cuota ${l.n} de ${l.de}`) : 'Una cuota';
  return `<div class="imp deu" data-i="${i}">
    <label class="chk"><input type="checkbox" name="mio" ${l.deudaId ? 'disabled' : ''}> <b>${esc(l.desc)}</b></label>
    <div class="mut small">${esc(l.fecha.split('-').reverse().join('/'))} · ${esc(cuota)} · ${clp(l.monto)}${l.de > 1 ? ' por cuota' : ''}</div>
    ${l.deudaId ? '<p class="small ok">✓ Ya la tienes registrada.</p>' : `<div class="two" data-parte hidden><label><span class="lb">Te corresponde</span><select name="parte">
        <option value="todo">Completo</option><option value="pct">Porcentaje</option><option value="monto">Monto por cuota</option></select></label>
      <label><span class="lb" data-lb>Valor</span><input name="valor" inputmode="decimal" disabled></label></div>
      <p class="small" data-tuyo hidden></p>`}
  </div>`;
}
const parteDeuda = (l, el) => {
  const parte = el.querySelector('[name=parte]').value, v = el.querySelector('[name=valor]').value;
  if (parte === 'pct') { const pct = parseDec(v); return { monto: Math.round(l.monto * pct / 100), pct }; }
  if (parte === 'monto') return { monto: parseMonto(v) };
  return { monto: l.monto };
};
function actualizarRevDeuda(f) {
  const r = S.impDeuda; let total = 0, n = 0;
  f.querySelector('[data-persona-nueva]').hidden = f.elements.personaId.value !== '__nueva';
  f.querySelectorAll('.imp.deu').forEach(el => {
    const l = r.lineas[+el.dataset.i], mio = el.querySelector('[name=mio]'), box = el.querySelector('[data-parte]');
    if (!box) return;
    box.hidden = !mio.checked; el.querySelector('[data-tuyo]').hidden = !mio.checked;
    const parte = el.querySelector('[name=parte]').value, input = el.querySelector('[name=valor]');
    input.disabled = parte === 'todo'; el.querySelector('[data-lb]').textContent = parte === 'pct' ? '%' : parte === 'monto' ? 'Monto' : 'Valor';
    if (parte === 'todo') input.value = '';
    if (!mio.checked) return;
    const { monto } = parteDeuda(l, el); n++; total += l.de > 1 && l.n === 0 ? 0 : monto;
    el.querySelector('[data-tuyo]').textContent = `Te corresponde ${clp(monto)}${l.de > 1 ? ` en cada una de ${l.n > 0 ? `las ${l.de - l.n + 1} cuotas que quedan` : `las ${l.de} cuotas`}` : ''}.`;
  });
  $('#deu-res').textContent = n ? `${n} línea${n === 1 ? '' : 's'} tuya${n === 1 ? '' : 's'} · ${clp(total)} en ${mesLabel(f.elements.mes.value)}` : 'Marca las líneas que son tuyas.';
}
async function guardarDeudas(f) {
  const r = S.impDeuda, mes = f.elements.mes.value, salto = difMes(r.mes, mes);
  let personaId = f.elements.personaId.value;
  if (personaId === '__nueva') {
    const nombre = f.elements.personaNueva.value.trim();
    if (!nombre) throw new Error('Escribe el nombre de la persona');
    personaId = (personas().find(t => mismoNombre(t.nombre, nombre)) || await saveRec({ kind: 'per', nombre })).id;
  }
  if (!personaId) throw new Error('Elige de quién es este estado de cuenta');
  const elegidas = [...f.querySelectorAll('.imp.deu')].filter(el => el.querySelector('[name=mio]')?.checked);
  if (!elegidas.length) throw new Error('Marca al menos una línea que sea tuya');
  for (const el of elegidas) {
    const l = r.lineas[+el.dataset.i], { monto, pct } = parteDeuda(l, el);
    if (!(monto > 0)) throw new Error(`Revisa cuánto te corresponde de "${l.desc}"`);
    const enCuotas = l.de > 1;
    await saveRec({ kind: 'deu', personaId, nombre: l.desc, nombreBanco: l.desc, fecha: l.fecha, categoria: 'Deudas', monto, lineaMonto: l.monto, ...(pct ? { pct } : {}),
      cuotasTotal: enCuotas ? l.de : 1, cuotasPrevias: enCuotas && l.n > 0 ? l.n - 1 : 0,
      desde: enCuotas && l.n === 0 ? shiftMes(l.primerMes || shiftMes(r.mes, 1), salto) : mes });
  }
  for (const l of r.lineas.filter(x => x.deudaId)) { const d = S.items.get(l.deudaId); if (d && d.nombreBanco !== l.desc) await saveRec({ ...d, nombreBanco: l.desc }); }
  // Si el banco indica otra cuota para una deuda ya registrada, manda el banco
  for (const l of r.lineas.filter(x => x.deudaId && x.n > 0 && x.de > 1)) {
    const d = S.items.get(l.deudaId); if (!d) continue;
    const previas = l.n - 1 - difMes(d.desde, mes);
    if (cuotaDelMes(d, mes) !== l.n) await saveRec(previas >= 0 ? { ...d, cuotasPrevias: previas } : { ...d, desde: mes, cuotasPrevias: l.n - 1 });
  }
  S.impDeuda = null; S.mes = mes; S.view = 'pagos'; S.pagosVista = 'yodebo'; renderMain(); window.scrollTo(0, 0);
  toast(`${elegidas.length} línea${elegidas.length === 1 ? '' : 's'} guardada${elegidas.length === 1 ? '' : 's'} en Yo debo`);
}
// Una deuda que no viene de un estado de cuenta: a quién, qué, cuánto y cuándo se paga
function abrirNuevaDeuda(menu) {
  const ps = personas(), sola = ps.length === 1 ? ps[0].id : ps.length ? '' : '__nueva';
  const chip = (v, t) => `<label class="chip-radio"><input type="radio" name="personaId" value="${esc(v)}" ${v === sola ? 'checked' : ''}><span>${esc(t)}</span></label>`;
  openSheet(`<form id="f-nueva-deuda" class="reg" data-tono="deuda" autocomplete="off">
    ${cabecera('persona', 'Nueva deuda', menu ? 'nuevo' : '')}
    ${campoMonto('¿Cuánto debes en total?', 0, 'required')}
    <p class="lbl">¿A quién le debes?</p>
    <div class="chips">${ps.map(t => chip(t.id, t.nombre)).join('')}${chip('__nueva', ps.length ? 'Otra persona…' : 'Nueva persona')}</div>
    <div data-persona-nueva class="ficha entra" hidden>${fila2('Nombre', '<input name="personaNueva" maxlength="40" placeholder="Ej: Ana">')}</div>
    <div class="ficha">${fila2('Concepto', '<input name="nombre" required maxlength="60" placeholder="Ej: Entradas, préstamo">')}
      ${fila2('<span data-mes-lb>Mes de pago</span>', `<select name="mes">${opcionesMes(S.mes, S.mes)}</select>`)}</div>
    <p class="lbl">Cuotas</p>
    <div class="chips">${[[1, 'Sin cuotas'], [2, '2'], [3, '3'], [6, '6']].map(([n, t]) => `<button type="button" class="chip" data-act="chip-cuotas-deuda" data-n="${n}">${t}</button>`).join('')}
      <input name="cuotasOtra" class="chip-input" inputmode="numeric" placeholder="Otra" aria-label="Otro número de cuotas"><input type="hidden" name="cuotas" value="1"></div>
    <p class="mut small" data-info-deuda></p>
    ${pie()}</form>`);
  actualizarNuevaDeuda($('#f-nueva-deuda'));
}
function actualizarNuevaDeuda(f) {
  f.querySelector('[data-persona-nueva]').hidden = f.elements.personaId.value !== '__nueva';
  const n = +f.elements.cuotas.value || 1, otra = !!f.elements.cuotasOtra.value, total = parseMonto(f.elements.monto.value);
  f.querySelectorAll('[data-act=chip-cuotas-deuda]').forEach(b => b.classList.toggle('on', !otra && +b.dataset.n === n));
  f.elements.cuotasOtra.classList.toggle('on', otra);
  f.querySelector('[data-mes-lb]').textContent = n > 1 ? 'Primera cuota' : 'Mes de pago';
  f.querySelector('[data-info-deuda]').textContent = n > 1 && total
    ? `${n} cuotas de ${clp(Math.round(total / n))}. Cada cuota se registra como gasto de su mes y queda en Yo debo hasta que la pagues.`
    : 'Se registra como gasto del mes de pago y queda en Yo debo hasta que la pagues.';
}
async function guardarNuevaDeuda(f) {
  const total = parseMonto(f.elements.monto.value), nombre = f.elements.nombre.value.trim(), n = Math.max(1, +f.elements.cuotas.value || 1);
  if (!nombre) throw new Error('Escribe qué le debes');
  if (!(total > 0)) throw new Error('Ingresa el monto');
  if (n > 72) throw new Error('Revisa el número de cuotas');
  let personaId = f.elements.personaId.value;
  if (!personaId) throw new Error('Elige a quién le debes');
  if (personaId === '__nueva') {
    const nom = f.elements.personaNueva.value.trim();
    if (!nom) throw new Error('Escribe el nombre de la persona');
    personaId = (personas().find(t => mismoNombre(t.nombre, nom)) || await saveRec({ kind: 'per', nombre: nom })).id;
  }
  const mes = f.elements.mes.value;
  await saveRec({ kind: 'deu', manual: true, personaId, nombre, fecha: hoy(), categoria: 'Deudas', monto: Math.round(total / n), compraTotal: total, cuotasTotal: n, cuotasPrevias: 0, desde: mes });
  closeSheet(); S.mes = mes; S.view = 'pagos'; S.pagosVista = 'yodebo'; renderMain();
  toast(`Deuda con ${nombrePersona(personaId)} registrada`);
}
function abrirDeuda(d) {
  openSheet(`<form id="f-deuda" class="reg" data-tono="deuda" data-id="${esc(d.id)}" autocomplete="off">
    ${cabecera('persona', `Deuda con ${nombrePersona(d.personaId)}`)}
    ${campoMonto(d.cuotasTotal > 1 ? '¿Cuánto te corresponde por cuota?' : '¿Cuánto te corresponde?', d.monto, '', d.lineaMonto ? `<p class="ayuda">En su estado de cuenta son ${clp(d.lineaMonto)}${d.cuotasTotal > 1 ? ' por cuota' : ''}</p>` : '')}
    <div class="ficha">${fila2('Nombre', `<input name="nombre" required maxlength="60" value="${esc(bonito(d.nombre))}">`)}
      ${d.cuotasTotal > 1 ? fila2('Cuota de este mes', `<input name="cuotaProx" inputmode="numeric" value="${cuotaDelMes(d, S.mes)}">`) + fila2('Total de cuotas', `<input name="cuotaTotal" inputmode="numeric" value="${d.cuotasTotal}">`) : ''}</div>
    ${notaOriginal(d, d.nombre)}
    <button type="button" class="btn danger" data-act="borrar-deuda" data-id="${esc(d.id)}">Eliminar</button>
    ${pie()}</form>`);
}
async function guardarDeuda(f) {
  const d = S.items.get(f.dataset.id); if (!d) return;
  const monto = parseMonto(f.elements.monto.value);
  if (!(monto > 0)) throw new Error('Ingresa cuánto te corresponde');
  const rec = { ...d, ...renombrar(d, d.nombre, f.elements.nombre.value.trim(), 'nombre'), monto };
  if (monto !== d.monto) delete rec.pct;
  if (f.elements.cuotaTotal) {
    const total = parseMonto(f.elements.cuotaTotal.value), prox = parseMonto(f.elements.cuotaProx.value) || 1;
    if (!(total >= 1) || prox > total) throw new Error('Revisa las cuotas');
    const previas = prox - 1 - difMes(rec.desde, S.mes);
    Object.assign(rec, { cuotasTotal: total }, previas >= 0 ? { cuotasPrevias: previas } : { desde: S.mes, cuotasPrevias: prox - 1 });
  }
  await saveRec(rec); closeSheet(); renderMain(); toast('Deuda actualizada');
}
// ---------- Dividir un gasto
function filaDividir(parte, modo) {
  const ps = personas(), sel = parte?.personaId || (ps.length ? ps[0].id : '__nueva');
  const valor = !parte ? '' : modo === 'pct' ? String(parte.pct || '').replace('.', ',') : fmtNum(parte.monto);
  return `<div class="div-fila"><div class="two"><label>Persona<select name="persona">
      ${ps.map(t => `<option value="${esc(t.id)}" ${t.id === sel ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}
      <option value="__nueva" ${sel === '__nueva' ? 'selected' : ''}>+ Nueva persona…</option></select></label>
    <label>Le corresponde<input name="valor" inputmode="decimal" value="${esc(valor)}"></label></div>
    <div data-nueva><label>Nombre<input name="nombre" maxlength="40" placeholder="Ej: Ana"></label></div></div>`;
}
function abrirDividir(kind, id) {
  const r = S.items.get(id); if (!r) return;
  const m = S.mes, total = kind === 'mov' ? r.monto : totalDivPago(r, m), partes = kind === 'mov' ? r.div || [] : partesDe(r, m);
  const modo = partes.length && !partes[0].pct ? 'monto' : 'pct';
  const alcance = kind === 'mov' || !partes.length ? '' : (r.divMes && m in r.divMes ? 'mes' : 'todos');
  openSheet(`<form id="f-dividir" data-kind="${kind}" data-id="${esc(id)}" data-mes="${m}" data-total="${total}" autocomplete="off">
    <h2>Dividir ${esc(bonito(r.nota || r.nombre || r.categoria || 'gasto'))}</h2>
    <p class="mut small">Total: <b>${total ? clp(total) : 'monto variable'}</b>. A tu tarjeta le sigues debiendo el total; aquí solo anotas lo que te deben.</p>
    ${kind === 'pag' ? `<p class="small" style="margin-top:12px"><b>¿Qué quieres dividir?</b></p>
      <div class="seg"><label><input type="radio" name="alcance" value="todos" ${alcance === 'todos' ? 'checked' : ''}><span>Mes a mes, desde ${esc(mesLabel(m))}</span></label>
        <label><input type="radio" name="alcance" value="mes" ${alcance === 'mes' ? 'checked' : ''}><span>Solo ${esc(mesLabel(m))}</span></label></div>` : ''}
    <div class="seg"><label><input type="radio" name="modo" value="pct" ${modo === 'pct' ? 'checked' : ''}><span>Porcentaje</span></label>
      <label><input type="radio" name="modo" value="monto" ${modo === 'monto' ? 'checked' : ''}><span>Monto</span></label></div>
    <div id="div-filas">${(partes.length ? partes : [null]).map(x => filaDividir(x, modo)).join('')}</div>
    <button type="button" class="link" data-act="div-fila">+ Otra persona</button>
    <div class="note" id="div-res"></div>
    <div class="err" id="err"></div>
    <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cancelar</button><button class="btn">Guardar</button></div>
    ${partes.length ? '<button type="button" class="btn danger" data-act="div-quitar">Quitar división</button>' : ''}</form>`);
  actualizarDividir($('#f-dividir'));
}
function leerDividir(f) {
  const modo = f.querySelector('input[name=modo]:checked').value;
  return { modo, filas: [...f.querySelectorAll('.div-fila')].map(el => {
    const texto = el.querySelector('[name=valor]').value.trim();
    return { el, persona: el.querySelector('[name=persona]').value, nombre: el.querySelector('[name=nombre]').value.trim(), valor: modo === 'pct' ? parseDec(texto) || 0 : parseMonto(texto) };
  }) };
}
function actualizarDividir(f) {
  const { modo, filas } = leerDividir(f), total = +f.dataset.total;
  filas.forEach(x => {
    x.el.querySelector('[data-nueva]').hidden = x.persona !== '__nueva';
    x.el.querySelector('[name=valor]').placeholder = modo === 'pct' ? 'Ej: 50' : 'Ej: $20.000';
  });
  const deben = filas.reduce((a, x) => a + (modo === 'pct' ? Math.round(total * x.valor / 100) : x.valor), 0);
  $('#div-res').innerHTML = !total && modo === 'pct' ? 'Se calculará con el monto de cada mes.' : `Te deben <b>${clp(deben)}</b> · Tu parte <b>${clp(total - deben)}</b>`;
}
async function guardarDividir(f, quitar) {
  const kind = f.dataset.kind, r = S.items.get(f.dataset.id), m = f.dataset.mes, total = +f.dataset.total;
  const alcance = f.querySelector('input[name=alcance]:checked')?.value;
  if (kind === 'pag' && !alcance) throw new Error('Elige si quieres dividir mes a mes o solo este mes');
  const partes = [];
  if (!quitar) {
    const { modo, filas } = leerDividir(f), llenas = filas.filter(x => x.valor > 0);
    if (!llenas.length) throw new Error('Indica cuánto le corresponde a cada persona');
    if (modo === 'pct' && llenas.reduce((a, x) => a + x.valor, 0) > 100) throw new Error('Los porcentajes no pueden sumar más de 100');
    if (modo === 'monto' && total && llenas.reduce((a, x) => a + x.valor, 0) > total) throw new Error('Los montos no pueden sumar más que el total');
    if (llenas.some(x => x.persona === '__nueva' && !x.nombre)) throw new Error('Escribe el nombre de la persona');
    for (const x of llenas) {
      let personaId = x.persona;
      if (personaId === '__nueva') personaId = (personas().find(t => mismoNombre(t.nombre, x.nombre)) || await saveRec({ kind: 'per', nombre: x.nombre })).id;
      if (partes.some(c => c.personaId === personaId)) throw new Error(`${nombrePersona(personaId)} aparece dos veces`);
      partes.push(modo === 'pct' ? { personaId, pct: x.valor } : { personaId, monto: x.valor });
    }
  }
  if (kind === 'mov') {
    const rec = { ...r }; if (partes.length) rec.div = partes; else delete rec.div;
    await saveRec(rec);
  } else {
    const divMes = { ...(r.divMes || {}) };
    let divs = r.divs || [];
    if (alcance === 'mes') divMes[m] = partes;
    else { delete divMes[m]; divs = [...divs.filter(d => d.desde < m), { desde: m, partes }]; }
    await saveRec({ ...r, divs, divMes });
  }
  closeSheet(); renderMain(); toast(partes.length ? 'División guardada' : 'División quitada');
}
function abrirPersonaForm(r = {}) {
  openSheet(`<form id="f-persona" data-id="${esc(r.id || '')}" autocomplete="off"><h2>${r.id ? 'Editar persona' : 'Nueva persona'}</h2>
    <label>Nombre<input name="nombre" required maxlength="40" value="${esc(r.nombre || '')}" placeholder="Ej: Ana"></label>
    <div class="err" id="err"></div>
    <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cancelar</button><button class="btn">Guardar</button></div>
    ${r.id ? `<button type="button" class="btn danger" data-act="borrar-persona" data-id="${esc(r.id)}">Eliminar</button>` : ''}</form>`);
}
async function guardarPersona(f) {
  const nombre = f.elements.nombre.value.trim(), id = f.dataset.id || undefined;
  if (!nombre) throw new Error('Escribe el nombre');
  if (personas().some(t => t.id !== id && mismoNombre(t.nombre, nombre))) throw new Error('Ya tienes una persona con ese nombre');
  await saveRec({ id, kind: 'per', nombre }); closeSheet(); renderMain(); toast('Persona guardada');
}
// ---------- Pagos fijos de una tarjeta
const mesPagadoTarjeta = (t, m) => { const q = pagoDeTarjeta(t); return q && pagoMov(q, m) && !saldoTarjeta(q, m) ? pagoMov(q, m) : null; };
// Si ese mes ya se pagó entero, el pago fijo nuevo queda pagado con él
async function marcarFijoPagado(p, m, pagoTarjeta) {
  if (pagoTarjeta) await saveRec({ kind: 'mov', fecha: pagoTarjeta.fecha, tipo: 'gasto', categoria: p.categoria, medio: 'credito', tarjetaId: p.tarjetaId, monto: montoEn(p, m), nota: p.nombre, pagoId: p.id, pagoMes: m, porPago: pagoTarjeta.id });
}
// El monto que trae un estado de cuenta vale desde su mes. Si ya hay uno más nuevo, vale solo para ese mes.
function montoImportado(p, mes, monto) {
  if (!Object.keys(pagoDeTarjeta(p.tarjetaId)?.estados || {}).some(k => k > mes)) return cambiarMonto(p, mes, monto);
  if (montoEn(p, mes) === monto) return p;
  const antes = shiftMes(mes, -1), previos = (p.montosPrevios || []).filter(x => x.hasta !== mes && x.hasta !== antes);
  if (p.desde < mes) previos.push({ hasta: antes, monto: montoEn(p, antes) });
  return { ...p, montosPrevios: [...previos, { hasta: mes, monto }] };
}
async function convertirEnFijo(id) {
  const x = S.items.get(id); if (!x) return;
  if (!nombreTarjeta(x.tarjetaId)) throw new Error('Primero elige la tarjeta de esta compra');
  const m = mesDePagoCompra(x), nombre = x.nota || x.categoria || 'Pago fijo', pagado = mesPagadoTarjeta(x.tarjetaId, m);
  if (fijoIgual(nombre, x.tarjetaId, x.monto, null, m)) throw new Error('Ya tienes un pago fijo con ese nombre en esta tarjeta');
  const dia = pagoDeTarjeta(x.tarjetaId)?.dia || +x.fecha.slice(8, 10);
  const p = await saveRec({ kind: 'pag', nombre, ...(x.nombreBanco ? { nombreBanco: x.nombreBanco } : {}), dia, tipo: 'gasto', categoria: x.categoria || 'Cuentas', medio: 'credito', tarjetaId: x.tarjetaId, monto: x.monto, desde: m, ...(x.div ? { divs: [{ desde: m, partes: x.div }] } : {}) });
  await delRec(id); await marcarFijoPagado(p, m, pagado);
  closeSheet(); S.view = 'pagos'; S.pagosVista = 'tarjetas'; S.mes = m; renderMain(); toast('Convertido en pago fijo');
}
// Cada tarjeta conserva siempre el mismo color
const colorTarjeta = id => (id ? `tc-${[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 6}` : 'tc-g');
function bloqueTarjeta(titulo, clave, cabecera, sinPago, cargos, m) {
  const cuotas = cargos.filter(x => x.p.cuotasTotal), fijos = cargos.filter(x => !x.p.cuotasTotal);
  const cm = comprasTarjeta(clave, m), compras = cm.filter(x => !x.cargo), cobros = cm.filter(x => x.cargo);
  if (!cabecera.length && !cargos.length && !cm.length) return '';
  const seccion = (t, html) => (html ? `<div class="day">${t}</div>${html}` : '');
  const total = sum(cm) + cargos.filter(x => !x.mov).reduce((a, x) => a + montoPago(x.p, m), 0);
  return `<section class="bloque ${colorTarjeta(clave)}">${cabecera.length ? cabecera.map(x => filaPago(x, m)).join('') : `<div class="bar-l cab-simple"><b>${esc(titulo)}</b><b>${clp(total)}</b></div>${sinPago}`}
    ${seccion('Cuotas', cuotas.map(x => filaPago(x, m)).join(''))}
    ${seccion('Fijos', fijos.map(x => filaPago(x, m)).join(''))}
    ${seccion('Compras de una sola vez', compras.map(filaCompra).join(''))}
    ${seccion('Cargos e intereses', cobros.map(filaCompra).join(''))}</section>`;
}
function vistaTarjetas(lista, m) {
  const tc = lista.filter(x => esPagoTC(x.p));
  const principales = new Set(tarjetas().map(t => pagoDeTarjeta(t.id)).filter(Boolean));
  const html = tarjetas().map(t => {
    const q = pagoDeTarjeta(t.id), cabecera = tc.filter(x => x.p === q);
    const sinPago = q ? '' : `<button class="link" data-act="pago-de-tarjeta" data-id="${esc(t.id)}">+ Agregar el pago mensual de esta tarjeta</button>`;
    return bloqueTarjeta(t.nombre, t.id, cabecera, sinPago, tc.filter(x => esCargoTarjeta(x.p) && x.p.tarjetaId === t.id), m);
  }).join('');
  const resto = tc.filter(x => !principales.has(x.p) && !esCargoTarjeta(x.p));
  const sinTarjeta = bloqueTarjeta('Sin tarjeta asignada', '', [], '', resto, m);
  return html || sinTarjeta ? `<p class="mut small">Al pagar el total de una tarjeta, sus cuotas quedan pagadas solas.</p>${html}${sinTarjeta}`
    : '<div class="empty">Importa el estado de cuenta de una tarjeta o registra una compra con el + para ver en qué usaste cada tarjeta.</div>';
}
function filaPago({ p, mov }, m) {
  const [c, t] = estadoPago(p, m, mov), tar = nombreTarjeta(p.tarjetaId), saldo = mov ? saldoTarjeta(p, m) : 0, monto = saldo || (mov ? pagadoEnMes(p, m) : montoPago(p, m));
  // Lo que se cobra con la tarjeta se paga al pagar la tarjeta: la fila solo informa, y lo demás está al tocarla
  if (enTarjeta(p)) return `<button class="row" data-act="detalle-cargo" data-id="${esc(p.id)}">${sello(p.tipo, p.nombre)}
    <div class="tx"><b>${esc(bonito(p.nombre))}</b>${mov ? `<span class="${c}">${esc(t)}</span>` : ''}${p.cuotasTotal ? `<span>${textoCuota(p, m, !!mov)}</span>` : ''}
      ${partesDe(p, m).length ? `<span class="ok">${esc(textoDiv(partesDe(p, m), totalDivPago(p, m)))}</span>` : ''}</div>
    <div class="am">${monto ? clp(monto) : 'Variable'}</div></button>`;
  return `<div class="row pago ${p.tipo === 'pago_tarjeta' ? 'cab-tarjeta' : ''}">
    <button class="pago-info" data-act="${p.tipo === 'pago_tarjeta' ? 'editar-pago' : 'detalle-cargo'}" data-id="${esc(p.id)}">${sello(p.tipo, p.nombre)}
      <div class="tx"><b>${esc(bonito(p.nombre))}</b>${enTarjeta(p) && !mov ? '' : `<span class="${c}">${esc(t)}${tar && !enTarjeta(p) && !palabras(p.nombre).includes(palabras(tar)) ? ' · ' + esc(tar) : ''}</span>`}
      ${p.cuotasTotal ? `<span>${textoCuota(p, m, !!mov)}</span>` : ''}
      ${partesDe(p, m).length ? `<span class="ok">${esc(textoDiv(partesDe(p, m), totalDivPago(p, m)))}</span>` : ''}</div></button>
    <div class="pago-der"><div class="am">${monto ? clp(monto) : 'Variable'}</div>
      <div class="pago-acc">${mov && saldo ? `<button class="pago-btn sec" data-act="ver-pagado" data-id="${esc(p.id)}" data-mes="${m}" aria-label="Ver pagos" title="Ver pagos">✓</button>` : ''}
      ${mov && !saldo ? `<button class="pago-btn hecho" data-act="ver-pagado" data-id="${esc(p.id)}" data-mes="${m}">✓ Pagado</button>` : `<button class="pago-btn ${enTarjeta(p) ? 'sec' : ''}" data-act="pagar" data-id="${esc(p.id)}">Pagar</button>`}</div></div>
  </div>`;
}
// Los pagos registrados de un pago en un mes, con la opción de quitarle el estado de pagado
// ---------- Ventana de opciones: al tocar cualquier fila se ve primero qué es y después qué se puede hacer
const opcionHoja = (act, id, texto, clase = 'sec', extra = '') => `<button class="btn ${clase}" data-act="${act}" data-id="${esc(id)}" ${extra}>${esc(texto)}</button>`;
function abrirOpciones(titulo, detalle, botones, verde = '') {
  openSheet(`<h2>${esc(titulo)}</h2>
    <p class="mut small">${esc(detalle.filter(Boolean).join(' · '))}</p>
    ${verde ? `<p class="ok small">${esc(verde)}</p>` : ''}
    ${botones.filter(Boolean).join('')}
    <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cerrar</button></div>`);
}
// Una cuota o un pago fijo, con o sin tarjeta
function abrirCargo(id) {
  const p = S.items.get(id), m = S.mes; if (!p) return;
  const mov = pagoMov(p, m), partes = partesDe(p, m), monto = mov ? mov.monto : montoPago(p, m), conTarjeta = enTarjeta(p);
  abrirOpciones(bonito(p.nombre), [nombreTarjeta(p.tarjetaId), p.cuotasTotal ? textoCuota(p, m, !!mov) : 'Pago fijo', !conTarjeta && estadoPago(p, m, mov)[1], monto ? clp(monto) : 'Monto variable'], [
    !mov && !conTarjeta && opcionHoja('pagar', id, 'Pagar', ''),
    opcionHoja('dividir-pago', id, partes.length ? 'Cambiar división' : 'Dividir con otra persona'),
    opcionHoja('editar-pago', id, 'Editar'),
    mov && opcionHoja('ver-pagado', id, 'Ver el pago de este mes', 'sec', `data-mes="${m}"`),
    !mov && conTarjeta && opcionHoja('pagar', id, 'Marcar pagada solo esta') + '<p class="mut small">No hace falta si pagas el total de la tarjeta: se marca sola.</p>',
    botonTerminar(p)
  ], partes.length ? textoDiv(partes, totalDivPago(p, m)) : '');
}
// Un movimiento registrado: compra, ingreso, transferencia o pago
function abrirMov(id) {
  const x = S.items.get(id); if (!x) return;
  const gasto = x.tipo === 'gasto' && !x.pagoId, otroMes = x.tipo === 'gasto' && mesDeGasto(x) !== (x.fecha || '').slice(0, 7);
  const titulo = x.tipo === 'gasto' ? bonito(x.nota || x.categoria || 'Compra') : x.tipo === 'transferencia' ? x.persona || nombrePersona(x.personaId) || 'Transferencia' : x.tipo === 'pago_tarjeta' ? 'Pago tarjeta' : x.categoria || TIPOS[x.tipo];
  abrirOpciones(titulo, [clp(x.monto), diaLabel(x.fecha), x.tipo === 'gasto' && x.nota && x.categoria, x.tipo === 'gasto' && MEDIOS[x.medio], nombreTarjeta(x.tarjetaId), x.tipo !== 'gasto' && x.nota, otroMes && `se cobra en ${mesLabel(mesDeGasto(x)).toLowerCase()}`], [
    gasto && opcionHoja('dividir-mov', id, x.div?.length ? 'Cambiar división' : 'Dividir con otra persona'),
    opcionHoja('editar', id, 'Editar'),
    gasto && esCredito(x) && !x.cargo && opcionHoja('convertir-fijo', id, 'Convertir en pago fijo'),
    opcionHoja('borrar-mov', id, x.pagoId || x.pagoDeuda || x.reembolso ? 'Quitar pagado (eliminar este pago)' : 'Eliminar', 'danger')
  ], x.div?.length ? textoDiv(x.div, x.monto) : '');
}
// Algo que le debo a otra persona
function abrirDetalleDeuda(id) {
  const d = S.items.get(id), m = S.mes; if (!d) return;
  const n = cuotaDelMes(d, m), quedan = d.cuotasTotal - n + 1;
  abrirOpciones(bonito(d.nombre), [`Le debes a ${nombrePersona(d.personaId)}`, d.cuotasTotal > 1 ? `Cuota ${n} de ${d.cuotasTotal}` : '', clp(d.monto), quedan > 1 && `con las que quedan, ${clp(d.monto * quedan)}`], [
    opcionHoja('editar-deuda', id, 'Editar'),
    opcionHoja('borrar-deuda', id, 'Eliminar', 'danger'),
    `<p class="mut small">Se paga junto con lo demás que le debes en el mes, en Pagos, Yo debo.</p>`
  ]);
}
// La parte de otra persona en un gasto mío
function abrirParte(id, personaId) {
  const x = S.items.get(id), c = cuentaPersonas(S.mes).find(c => c.t.id === personaId), d = c?.delMes.find(d => d.id === id); if (!x || !d) return;
  const pag = x.kind === 'pag', total = pag ? totalDivPago(x, S.mes) : x.monto;
  abrirOpciones(bonito(d.nombre), [mesLabel(S.mes), `Total ${clp(total)}`], [
    opcionHoja(pag ? 'dividir-pago' : 'dividir-mov', id, 'Cambiar división'),
    opcionHoja(pag ? 'detalle-cargo' : 'detalle-mov', id, pag && !x.cuotasTotal ? 'Ver el pago fijo' : 'Ver la compra')
  ], `${c.t.nombre} te debe ${clp(d.monto)}${d.pct ? ` (${String(d.pct).replace('.', ',')}%)` : ''}`);
}
function abrirDetalleIngreso(id) {
  const g = S.items.get(id), m = S.mes; if (!g) return;
  const mov = ingresoMov(g, m);
  abrirOpciones(g.nombre, ['Ingreso fijo', mov ? `Recibido el ${+mov.fecha.slice(8, 10)}/${+mov.fecha.slice(5, 7)}` : `Por recibir, día ${g.dia}`, clp(mov ? mov.monto : montoEn(g, m))], [
    mov ? opcionHoja('editar', mov.id, 'Ver lo recibido este mes') : opcionHoja('recibir-ingreso', id, 'Recibir', ''),
    opcionHoja('editar-ingreso', id, 'Editar'), botonTerminar(g)
  ]);
}
// Los gastos de una categoría, para revisarlos y moverlos a la que corresponde
function abrirCategoria(cat) {
  const { gastos } = resumenMes(S.mes), lista = gastos.filter(x => (x.categoria || 'Otros') === cat).sort((a, b) => b.monto - a.monto);
  if (!lista.length) { closeSheet(); return; }
  const cats = [...new Set([...CATEGORIAS, ...movs().map(x => x.categoria).filter(Boolean), cat])];
  openSheet(`<h2>${esc(cat)}</h2><p class="mut small">${esc(mesLabel(S.mes))} · ${clp(sum(lista))}. Cambia la categoría de lo que no corresponda.</p>
    ${lista.map(x => {
      const id = x.kind === 'mov' ? x.id : x.pagoRef, nombre = x.ajuste ? `Diferencia con ${nombreTarjeta(x.tarjetaId)}` : bonito(x.nota || x.nombre || cat);
      return `<div class="fila-cat"><div class="bar-l"><b>${esc(nombre)}</b><b>${clp(x.monto)}</b></div>
        ${id ? `<select data-recat="${esc(id)}" data-cat="${esc(cat)}" aria-label="Categoría de ${esc(nombre)}">${cats.map(c => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`
          : `<p class="mut small">${x.ajuste ? 'Lo que el banco cobra además de tus compras y cuotas.' : 'Es una deuda con otra persona.'}</p>`}</div>`;
    }).join('')}
    <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cerrar</button></div>`);
}
function abrirPagado(id, m) {
  const p = S.items.get(id); if (!p) return;
  const ms = movs().filter(x => x.pagoId === id && x.pagoMes === m).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  const hijas = ms.reduce((a, x) => a + movs().filter(h => h.porPago === x.id).length, 0);
  openSheet(`<h2>${esc(bonito(p.nombre))}</h2><p class="mut small">${esc(mesLabel(m))}${p.cuotasTotal ? ` · Cuota ${cuotaDelMes(p, m)} de ${p.cuotasTotal}` : ''}</p>
    ${ms.map(x => `<button class="row" data-act="editar" data-id="${esc(x.id)}">${sello('listo')}<div class="tx"><b>Pagado el ${esc(x.fecha.split('-').reverse().join('/'))}</b>
      <span>${x.porPago ? 'Se marcó sola al pagar el total de la tarjeta' : 'Toca para editar el pago'}</span></div><div class="am">${clp(x.monto)}</div></button>`).join('')}
    <button class="btn danger" data-act="quitar-pagado" data-id="${esc(id)}" data-mes="${m}">Quitar pagado</button>
    <p class="mut small">${ms.length > 1 ? `Se eliminan los ${ms.length} pagos de este mes` : 'Se elimina el pago registrado'}${hijas === 1 ? ' y se desmarca 1 cuota que se marcó sola con él' : hijas ? ` y se desmarcan ${hijas} cuotas que se marcaron solas con él` : ''}. Vuelve a quedar pendiente y puedes deshacerlo.</p>
    <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cerrar</button></div>`);
}
async function quitarPagado(id, m) {
  const ms = movs().filter(x => x.pagoId === id && x.pagoMes === m), borrados = [];
  for (const x of ms) if (S.items.has(x.id)) borrados.push(...await eliminarConCuotas(x));
  closeSheet(); renderMain();
  toast(borrados.length > ms.length ? `Pago quitado y ${borrados.length - ms.length} cuota${borrados.length - ms.length === 1 ? '' : 's'} sin marcar` : 'Pago quitado: vuelve a quedar pendiente',
    { label: 'Deshacer', fn: async () => { for (const x of borrados) await saveRec(x); renderMain(); } }, 6000);
}
function rowHTML(m) {
  // En un gasto, lo que compraste dice más que la categoría: la categoría pasa al detalle
  const conNota = m.tipo === 'gasto' && m.nota;
  const titulo = m.tipo === 'transferencia' ? (m.persona || 'Transferencia') : m.tipo === 'pago_tarjeta' ? 'Pago tarjeta' : conNota ? bonito(m.nota) : (m.categoria || TIPOS[m.tipo]);
  const otroMes = m.tipo === 'gasto' && mesDeGasto(m) !== (m.fecha || '').slice(0, 7) && `se cobra en ${mesLabel(mesDeGasto(m)).toLowerCase()}`;
  const noSuma = (m.tipo === 'pago_tarjeta' || m.pagoDeuda) && 'no suma a gastos';
  const sub = [conNota && m.categoria, m.tipo === 'gasto' && MEDIOS[m.medio], nombreTarjeta(m.tarjetaId), nombrePersona(m.personaId), m.litros && `${String(m.litros).replace('.', ',')} L`, m.km && `${fmtNum(m.km)} km`, !conNota && m.nota, otroMes, noSuma].filter(Boolean).join(' · ');
  const signo = m.tipo === 'ingreso' ? '' : '-';
  return `<button class="row" data-act="detalle-mov" data-id="${esc(m.id)}">${sello(m.tipo, titulo)}
    <div class="tx"><b>${esc(titulo)}</b><span>${esc(sub || TIPOS[m.tipo])}</span></div>
    <div class="am ${m.tipo === 'ingreso' ? 'ok' : ''}">${signo}${clp(m.monto)}</div></button>`;
}

// ---------- Formulario de movimiento / atajo
// La tarjeta con más compras y cuotas: es la que se propone en una compra nueva
function tarjetaMasUsada() {
  const n = {};
  for (const x of S.items.values()) if ((x.kind === 'mov' || x.kind === 'pag') && x.medio === 'credito' && nombreTarjeta(x.tarjetaId)) n[x.tarjetaId] = (n[x.tarjetaId] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || tarjetas()[0]?.id || '';
}
// Las categorías más usadas de un tipo, para elegirlas con un toque
function categoriasFrecuentes(tipo) {
  const n = {};
  for (const x of S.items.values()) if ((x.kind === 'mov' || x.kind === 'pag') && x.tipo === tipo && x.categoria && !x.reembolso) n[x.categoria] = (n[x.categoria] || 0) + 1;
  const base = tipo === 'ingreso' ? ['Sueldo', 'Otros'] : ['Comida', 'Supermercado', 'Bencina', 'Compras', 'Cuentas', 'Salud'];
  return [...new Set([...Object.keys(n).sort((a, b) => n[b] - n[a]), ...base])].filter(c => c !== 'Saldo anterior y ajustes' && c !== 'Deudas').slice(0, 6);
}
// ---------- Piezas de los formularios de registro
// Cabecera con el ícono del tipo, el monto en su bloque de color, y los datos en fichas de filas
const cabecera = (icono, titulo, cambiar = '', extra = '') => `<div class="reg-cab"><span class="ic" data-cab-ic aria-hidden="true">${ico(icono)}</span><h2 ${extra}>${esc(titulo)}</h2>${cambiar ? `<button type="button" class="link" data-act="${cambiar}">Cambiar</button>` : ''}</div>`;
const campoMonto = (pregunta, monto, extra = '', debajo = '') => `<div class="heroe"><label><span data-pregunta>${esc(pregunta)}</span>
    <span class="cifra"><i aria-hidden="true">$</i><input name="monto" inputmode="numeric" value="${monto ? fmtNum(monto) : ''}" placeholder="0" ${extra}></span></label>${debajo}</div>`;
const fila2 = (texto, control) => `<label class="fila"><span>${texto}</span>${control}</label>`;
const interruptor = (nombre, texto, on = false, detalle = '') => `<label class="fila"><span>${texto}${detalle ? `<small>${detalle}</small>` : ''}</span><input type="checkbox" role="switch" class="sw" name="${nombre}" ${on ? 'checked' : ''}></label>`;
const pista = (nombre, opciones, sel, extra = '') => `<div class="seg pista" style="--n:${Object.keys(opciones).length}" ${extra}>${Object.entries(opciones).map(([k, v]) => `<label><input type="radio" name="${nombre}" value="${k}" ${k === sel ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>`;
const pie = (cancelar = 'Cancelar') => `<div class="pie"><div class="err" id="err" role="alert"></div><div class="acts"><button type="button" class="btn sec" data-act="cerrar">${cancelar}</button><button class="btn" data-guardar>Guardar</button></div></div>`;
// Categorías a un toque; "Otra" abre el campo para escribirla
function campoCategoria(tipos, actual, placeholder = 'Escribe o elige una') {
  const chips = t => { const lista = categoriasFrecuentes(t); if (actual && !lista.some(c => mismoNombre(c, actual))) lista.unshift(actual);
    return `<div class="chips" data-show="${t}">${lista.map(c => `<button type="button" class="chip" data-act="chip-cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}<button type="button" class="chip" data-act="chip-otra">+ Nueva</button></div>`; };
  return `<div data-show="${tipos.join(' ')}"><p class="lbl">Categoría</p>${tipos.map(chips).join('')}
    <div class="ficha" data-otra-cat hidden>${fila2('Otra categoría', `<input name="categoria" list="dl-cat" maxlength="40" value="${esc(actual || '')}" placeholder="${placeholder}">`)}</div></div>`;
}
// El campo del monto crece con la cifra, y Guardar dice cuánto se va a guardar
function ajustarMonto(f) {
  const i = f?.querySelector('.cifra input'); if (!i) return;
  const v = i.value || '0', puntos = (v.match(/\./g) || []).length;
  i.closest('.cifra').classList.toggle('larga', v.length > 9);
  i.style.width = `calc(${v.length - puntos}ch + ${puntos * 0.5}ch + 4px)`;
  const b = f.querySelector('[data-guardar]'); if (b) b.textContent = parseMonto(i.value) ? `Guardar ${clp(parseMonto(i.value))}` : 'Guardar';
}
function tarjetaCampo(r) {
  const ts = tarjetas();
  const sel = nombreTarjeta(r.tarjetaId) ? r.tarjetaId : (!r.id ? tarjetaMasUsada() : '');
  return `<div data-tarjeta class="ficha entra">${fila2('Tarjeta', `<select name="tarjetaId">
      <option value="">Sin especificar</option>
      ${ts.map(t => `<option value="${esc(t.id)}" ${t.id === sel ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}
      <option value="__nueva">+ Agregar tarjeta…</option>
    </select>`)}
    <div data-tarjeta-nueva>${fila2('Nombre', '<input name="tarjetaNueva" maxlength="40" placeholder="Ej: CMR Falabella">')}</div></div>`;
}
function formHTML(r, isTpl) {
  const tipo = r.tipo || 'gasto', medio = r.medio || 'debito';
  const cats = [...new Set([...CATEGORIAS, ...movs().map(x => x.categoria).filter(Boolean)])];
  const pers = [...new Set(movs().map(x => x.persona).filter(Boolean))];
  const mesFact = r.factMes || (r.id && r.fecha ? r.fecha.slice(0, 7) : S.mes);
  // Un "+" nuevo parte preguntando qué hiciste; editar, pagar o una compra con tarjeta van directo a los datos
  const nuevo = !isTpl && !r.id && !r.pagoId && !r.pagoDeuda && !r.personaId;
  const paso1 = nuevo && !r.tipo;
  const verTipo = isTpl || !!r.id;
  const titulo = isTpl ? (r.id ? 'Editar atajo' : 'Nuevo atajo') : r.id ? 'Editar movimiento' : r.pagoId || r.pagoDeuda ? 'Pagar' : r.reembolso || r.reembolsoMes ? 'Te pagó' : '';
  const opcion = (t, ic, b, sm) => `<button type="button" class="opcion" data-tono="${t}" data-act="elegir-tipo" data-tipo="${t}"><span class="ic" aria-hidden="true">${ico(ic)}</span><span><b>${b}</b><small>${sm}</small></span></button>`;
  return `<form id="f-mov" class="reg" data-tpl="${isTpl ? 1 : 0}" data-id="${esc(r.id || '')}" data-nuevo="${nuevo ? 1 : ''}" data-pago-id="${esc(r.pagoId || '')}" data-pago-mes="${esc(r.pagoMes || '')}" data-persona="${esc(r.personaId || '')}" data-deuda="${r.pagoDeuda ? 1 : ''}" data-deuda-mes="${esc(r.deudaMes || r.reembolsoMes || '')}" data-ingreso="${esc(r.ingresoId || '')}" data-ingreso-mes="${esc(r.ingresoMes || '')}" autocomplete="off">
    ${paso1 ? `<div data-paso1>
      <h2>¿Qué quieres registrar?</h2>
      ${opcion('gasto', 'bolsa', 'Compra', 'Con débito, crédito o efectivo')}
      ${opcion('ingreso', 'ingreso', 'Ingreso', 'Sueldo, venta o reembolso recibido')}
      ${opcion('transferencia', 'transferencia', 'Transferencia', 'Dinero enviado a otra persona')}
      <button type="button" class="opcion" data-tono="fijo" data-act="nuevo-pago" data-menu="1"><span class="ic" aria-hidden="true">${ico('repetir')}</span><span><b>Pago fijo</b><small>Arriendo, cuentas o suscripción mensual</small></span></button>
      <button type="button" class="opcion" data-tono="deuda" data-act="nueva-deuda" data-menu="1"><span class="ic" aria-hidden="true">${ico('persona')}</span><span><b>Deuda</b><small>Monto que debes a otra persona</small></span></button>
      <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cancelar</button></div>
    </div>` : ''}
    <div data-paso2 ${paso1 ? 'hidden' : ''}>
    ${cabecera(ICON[tipo], titulo || 'Nueva compra', paso1 ? 'cambiar-tipo' : '', `data-titulo data-fijo="${esc(titulo)}"`)}
    ${verTipo ? pista('tipo', Object.fromEntries(Object.entries({ ...TIPOS, gasto: 'Compra' }).filter(([k]) => k !== 'pago_tarjeta' || tipo === 'pago_tarjeta')), tipo)
      : `<div hidden>${Object.keys(TIPOS).filter(k => k !== 'pago_tarjeta' || tipo === 'pago_tarjeta').map(k => `<input type="radio" name="tipo" value="${k}" ${k === tipo ? 'checked' : ''}>`).join('')}</div>`}
    ${campoMonto('Monto', r.monto, isTpl ? '' : 'required', nuevo ? `<div data-show="gasto"><label class="foto-btn">${ico('camara')} Leer comprobante<input type="file" id="foto-mov" accept="image/*" hidden></label></div>` : '')}
    ${nuevo ? '<p class="mut small" id="foto-estado" role="status" hidden></p>' : ''}
    <div class="ficha">
      ${isTpl ? fila2('Nombre del atajo', `<input name="nombre" required maxlength="40" value="${esc(r.nombre || '')}" placeholder="Ej: Bencina">`) : ''}
      <div data-show="transferencia">${fila2('Para', `<input name="persona" list="dl-per" value="${esc(r.persona || '')}" placeholder="Nombre de la persona">`)}</div>
      ${fila2('Descripción', `<input name="nota" maxlength="120" value="${esc(bonito(r.nota))}" placeholder="Opcional">`)}
      ${isTpl ? '' : fila2('Fecha', `<input type="date" name="fecha" required value="${esc(r.fecha || hoy())}">`)}
    </div>
    ${notaOriginal(r, r.nota)}
    <div data-show="gasto"><p class="lbl">Medio de pago</p>${pista('medio', MEDIOS, medio)}</div>
    ${tarjetaCampo(r)}
    ${isTpl || r.pagoId || r.id ? '' : `<div data-cuotas-campo class="entra"><p class="lbl">Cuotas</p>
      <div class="chips">${[[1, 'Sin cuotas'], [3, '3'], [6, '6'], [12, '12']].map(([n, t]) => `<button type="button" class="chip" data-act="chip-cuotas" data-n="${n}">${t}</button>`).join('')}
        <input name="cuotasOtra" class="chip-input" inputmode="numeric" placeholder="Otra" aria-label="Otro número de cuotas"><input type="hidden" name="cuotas"></div>
      <div data-valor-cuota class="ficha entra" hidden>${fila2('Valor de cada cuota', '<input name="valorCuota" inputmode="numeric" placeholder="Automático">')}</div>
      <p class="mut small" data-cuotas-info hidden></p></div>`}
    ${isTpl || r.pagoId ? '' : `<div data-fact class="entra"><div class="ficha">${fila2('<span data-fact-lb>Se cobra en</span>', `<select name="factMes">${opcionesMes(mesFact, mesFact)}</select>`)}</div>
      ${r.id ? '' : '<p class="mut small" data-fact-info hidden></p>'}</div>`}
    ${campoCategoria(['gasto', 'ingreso'], r.categoria)}
    ${isTpl ? '' : `<div data-bencina class="ficha entra">${fila2('Litros', `<input name="litros" inputmode="decimal" value="${r.litros ? String(r.litros).replace('.', ',') : ''}" placeholder="Opcional">`)}
      ${fila2('Kilometraje', `<input name="km" inputmode="numeric" value="${r.km ? fmtNum(r.km) : ''}" placeholder="Opcional">`)}</div>`}
    ${nuevo ? `<div class="ficha">
      ${r.ingresoId ? '' : `<div data-show="ingreso">${interruptor('mensual', 'Se repite todos los meses', r.mensual, 'Cuenta solo, sin registrarlo de nuevo')}</div>`}
      ${interruptor('comoAtajo', 'Guardar como atajo')}
      <div data-atajo hidden>${fila2('Nombre del atajo', '<input name="nombreAtajo" maxlength="40" placeholder="Ej: Plata a Juan">')}</div></div>` : ''}
    ${!isTpl && r.id && r.tipo === 'gasto' && !r.pagoId ? `<button type="button" class="btn sec" data-act="dividir-mov" data-id="${esc(r.id)}">Dividir con otra persona</button>` : ''}
    ${!isTpl && r.id && esCredito(r) && !r.pagoId ? `<button type="button" class="btn sec" data-act="convertir-fijo" data-id="${esc(r.id)}">Convertir en pago fijo</button>` : ''}
    ${r.id ? `<button type="button" class="btn danger" data-act="${isTpl ? 'borrar-atajo' : 'borrar-mov'}" data-id="${esc(r.id)}">${!isTpl && (r.pagoId || r.pagoDeuda || r.reembolso) ? 'Quitar pagado (eliminar este pago)' : 'Eliminar'}</button>` : ''}
    ${pie()}
    </div>
    <datalist id="dl-cat">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <datalist id="dl-per">${pers.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
  </form>`;
}
// Pasa del "¿Qué quieres registrar?" a los datos del movimiento
function elegirTipo(f, tipo) {
  f.querySelector(`input[name=tipo][value=${tipo}]`).checked = true;
  f.querySelector('[data-paso1]').hidden = true; f.querySelector('[data-paso2]').hidden = false;
  actualizarForm(f);
}
function abrirTarjetaForm(r = {}) {
  openSheet(`<form id="f-tarjeta" data-id="${esc(r.id || '')}" autocomplete="off"><h2>${r.id ? 'Editar tarjeta' : 'Nueva tarjeta'}</h2>
    <label>Nombre<input name="nombre" required maxlength="40" value="${esc(r.nombre || '')}" placeholder="Ej: CMR Falabella, BCI"></label>
    <div class="err" id="err"></div>
    <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cancelar</button><button class="btn">Guardar</button></div>
    ${r.id ? `<button type="button" class="btn danger" data-act="borrar-tarjeta" data-id="${esc(r.id)}">Eliminar</button>` : ''}</form>`);
}
async function guardarTarjeta(f) {
  const nombre = f.elements.nombre.value.trim(), id = f.dataset.id || undefined;
  if (!nombre) throw new Error('Escribe el nombre de la tarjeta');
  if (tarjetas().some(t => t.id !== id && t.nombre.toLowerCase() === nombre.toLowerCase())) throw new Error('Ya tienes una tarjeta con ese nombre');
  await saveRec({ id, kind: 'tar', nombre }); closeSheet(); renderMain(); toast('Tarjeta guardada');
}
function pagoFormHTML(r) {
  const tipo = r.tipo || 'gasto', medio = r.medio || 'debito';
  // El pago mensual de una tarjeta se crea desde la tarjeta: aquí solo aparece al editarlo
  const tipos = { gasto: TIPOS.gasto, transferencia: TIPOS.transferencia, ...(tipo === 'pago_tarjeta' ? { pago_tarjeta: TIPOS.pago_tarjeta } : {}) };
  const cats = [...new Set([...CATEGORIAS, ...movs().map(x => x.categoria).filter(Boolean)])];
  const tarjeta = r.tipo === 'pago_tarjeta';
  return `<form id="f-pago" class="reg" data-tono="fijo" data-id="${esc(r.id || '')}" autocomplete="off">
    ${cabecera(tarjeta ? 'tarjeta' : 'repetir', tarjeta ? (r.id ? 'Editar pago de tarjeta' : 'Pago mensual de la tarjeta') : r.id ? 'Editar pago fijo' : 'Nuevo pago fijo', r.menu ? 'nuevo' : '')}
    ${campoMonto('¿Cuánto pagas al mes?', montoEn(r, S.mes), '', '<p class="ayuda">Déjalo en 0 si cambia cada mes</p>')}
    <div class="ficha">
      ${fila2('Nombre', `<input name="nombre" required maxlength="40" value="${esc(bonito(r.nombre))}" placeholder="Ej: Arriendo, luz">`)}
      ${fila2('Vence el día', `<input name="dia" type="number" min="1" max="31" step="1" inputmode="numeric" required value="${esc(r.dia || '')}" placeholder="1 a 31">`)}
      ${campoAplicar(r)}
    </div>
    ${notaOriginal(r, r.nombre)}
    <p class="lbl">Tipo de pago</p>${pista('tipo', tipos, tipo)}
    <div data-show="transferencia" class="ficha entra">${fila2('Para', `<input name="persona" value="${esc(r.persona || '')}" placeholder="Nombre de la persona">`)}</div>
    <div data-show="gasto"><p class="lbl">Medio de pago</p>${pista('medio', MEDIOS, medio)}</div>
    ${tarjetaCampo(r)}
    ${campoCategoria(['gasto'], r.categoria, 'Ej: Cuentas')}
    <div class="ficha">
      <div data-show="gasto transferencia">${interruptor('conCuotas', 'Termina después de unas cuotas', !!r.cuotasTotal, 'La cuota avanza sola cada mes')}
        <div data-cuotas-fijo>${fila2('Cuota de este mes', `<input name="cuotaProx" inputmode="numeric" value="${r.cuotasTotal ? cuotaDelMes(r, S.mes) : ''}" placeholder="1">`)}
          ${fila2('Total de cuotas', `<input name="cuotaTotal" inputmode="numeric" value="${r.cuotasTotal || ''}" placeholder="Ej: 12">`)}</div></div>
      ${fila2('Nota', `<input name="nota" maxlength="120" value="${esc(r.nota || '')}" placeholder="Opcional">`)}
    </div>
    ${r.id && !tarjeta ? `<button type="button" class="btn sec" data-act="dividir-pago" data-id="${esc(r.id)}">Dividir con otra persona</button>` : ''}
    ${botonTerminar(r)}
    ${r.id ? `<button type="button" class="btn danger" data-act="borrar-pago" data-id="${esc(r.id)}">${botonTerminar(r) ? 'Eliminar de todos los meses' : 'Eliminar'}</button>` : ''}
    ${pie()}
    <datalist id="dl-cat">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
  </form>`;
}
// Al editar un fijo que ya tiene meses pasados: desde cuándo vale el monto nuevo, y cómo dejar de tenerlo
const campoAplicar = r => (r.id && !r.cuotasTotal && r.tipo !== 'pago_tarjeta' && (r.desde || '') < S.mes
  ? fila2('El monto vale', `<select name="aplicar"><option value="mes">Desde ${mesLabel(S.mes).toLowerCase()}</option><option value="todos">En todos los meses</option></select>`) : '');
const botonTerminar = r => (r.id && !r.cuotasTotal && r.tipo !== 'pago_tarjeta' && (r.desde || '') < S.mes && !r.hasta
  ? `<button type="button" class="btn sec" data-act="terminar-fijo" data-id="${esc(r.id)}">Terminar desde ${mesLabel(S.mes).toLowerCase()}</button>` : '');
function conMontoDesde(prev, rec, monto, aplicar) {
  const { montosPrevios, ...limpio } = rec;
  if (aplicar === 'todos' && montoEn(prev, S.mes) !== monto) return { ...limpio, monto };
  const { monto: final, montosPrevios: previos } = cambiarMonto(prev, S.mes, monto);
  return { ...limpio, monto: final || 0, ...(previos ? { montosPrevios: previos } : {}) };
}
// Deja de aparecer desde el mes que se está viendo; los meses anteriores quedan igual
async function terminarFijo(id) {
  const x = S.items.get(id); if (!x) return;
  await saveRec({ ...x, hasta: shiftMes(S.mes, -1) }); closeSheet(); renderMain();
  toast(`${x.nombre} termina en ${mesLabel(shiftMes(S.mes, -1)).toLowerCase()}`, { label: 'Deshacer', fn: async () => { await saveRec(x); renderMain(); } }, 6000);
}
// ---------- Ingresos fijos
function filaIngreso(g, m) {
  const mov = ingresoMov(g, m);
  return `<div class="row pago"><button class="pago-info" data-act="detalle-ingreso" data-id="${esc(g.id)}">${sello('ingreso')}
    <div class="tx"><b>${esc(g.nombre)}</b><span class="${mov ? 'ok' : ''}">${mov ? `Recibido el ${+mov.fecha.slice(8, 10)}/${+mov.fecha.slice(5, 7)}` : `Por recibir · día ${g.dia}`}</span></div></button>
    <div class="pago-der"><div class="am ok">${clp(mov ? mov.monto : montoEn(g, m))}</div><div class="pago-acc">${mov ? `<button class="pago-btn hecho" data-act="editar" data-id="${esc(mov.id)}">✓ Recibido</button>`
      : `<button class="pago-btn" data-act="recibir-ingreso" data-id="${esc(g.id)}">Recibir</button>`}</div></div></div>`;
}
function abrirIngresoFijo(g) {
  openSheet(`<form id="f-ingreso" class="reg" data-tono="ingreso" data-id="${esc(g.id)}" autocomplete="off">
    ${cabecera('ingreso', 'Editar ingreso fijo')}
    ${campoMonto('¿Cuánto recibes al mes?', montoEn(g, S.mes), 'required')}
    <div class="ficha">${fila2('Nombre', `<input name="nombre" required maxlength="40" value="${esc(g.nombre)}">`)}
      ${fila2('Lo recibes el día', `<input name="dia" type="number" min="1" max="31" inputmode="numeric" required value="${esc(g.dia)}">`)}
      ${fila2('Categoría', `<input name="categoria" maxlength="40" value="${esc(g.categoria)}">`)}
      ${campoAplicar(g)}</div>
    ${botonTerminar(g)}
    <button type="button" class="btn danger" data-act="borrar-ingreso" data-id="${esc(g.id)}">Eliminar de todos los meses</button>
    ${pie()}</form>`);
}
async function guardarIngresoFijo(f) {
  const prev = S.items.get(f.dataset.id), v = k => (f.elements[k]?.value || '').trim(), monto = parseMonto(v('monto')), dia = parseInt(v('dia'), 10);
  if (!prev) return;
  if (!(monto > 0)) throw new Error('Ingresa un monto');
  if (!(dia >= 1 && dia <= 31)) throw new Error('El día debe estar entre 1 y 31');
  await saveRec(conMontoDesde(prev, { ...prev, nombre: v('nombre') || prev.nombre, categoria: v('categoria') || 'Ingreso', dia }, monto, v('aplicar')));
  closeSheet(); renderMain(); toast('Ingreso fijo guardado');
}
function abrirPagoForm(r = {}) { openSheet(pagoFormHTML(r)); actualizarForm($('#f-pago')); }
async function guardarPago(f) {
  const g = k => (f.elements[k]?.value ?? '').toString().trim();
  const id = f.dataset.id || undefined, prev = id ? S.items.get(id) : null;
  const dia = parseInt(g('dia'), 10);
  if (!(dia >= 1 && dia <= 31)) throw new Error('El día debe estar entre 1 y 31');
  const tipo = f.querySelector('input[name=tipo]:checked').value;
  const mesActual = hoy().slice(0, 7);
  // Se parte de lo guardado: lo que el formulario no muestra (fecha de compra, divisiones, estados de cuenta) se conserva
  const { categoria, medio, persona, nota, tarjetaId: tj, cuotasTotal, cuotasPrevias, montosPrevios, ...resto } = prev || {};
  const monto = parseMonto(g('monto'));
  let rec = { ...resto, id, kind: 'pag', ...(prev ? renombrar(prev, prev.nombre, g('nombre'), 'nombre') : { nombre: g('nombre') || 'Pago' }), dia, tipo, monto, desde: prev?.desde || (S.mes < mesActual ? S.mes : mesActual) };
  const conCuotas = f.elements.conCuotas.checked;
  if (conCuotas && tipo !== 'pago_tarjeta' && !(parseMonto(g('cuotaTotal')) > 0)) throw new Error('Escribe el total de cuotas, o apaga esa opción');
  const cTotal = tipo === 'pago_tarjeta' || !conCuotas ? 0 : parseMonto(g('cuotaTotal')), cProx = parseMonto(g('cuotaProx')) || 1;
  if (cTotal) {
    if (cProx > cTotal) throw new Error('La cuota de este mes no puede ser mayor que el total');
    const previas = cProx - 1 - difMes(rec.desde, S.mes);
    if (previas < 0) rec.desde = S.mes;
    rec.cuotasTotal = cTotal; rec.cuotasPrevias = previas < 0 ? cProx - 1 : previas;
  } else if (prev && !cuotasTotal) rec = conMontoDesde(prev, rec, monto, g('aplicar'));
  if (tipo === 'gasto') { rec.categoria = g('categoria') || 'Cuentas'; rec.medio = f.querySelector('input[name=medio]:checked')?.value || 'debito'; }
  if (tipo === 'transferencia') rec.persona = g('persona');
  if (g('nota')) rec.nota = g('nota');
  const tarjetaId = await resolverTarjeta(f, tipo);
  if (tarjetaId) rec.tarjetaId = tarjetaId;
  const otro = tipo === 'pago_tarjeta' && tarjetaId && pagoDeTarjeta(tarjetaId);
  if (otro && otro.id !== id) throw new Error(`Esta tarjeta ya tiene su pago mensual ("${otro.nombre}"). Si es una compra, elige Gasto.`);
  await saveRec(rec); S.pagosVista = esPagoTC(rec) ? 'tarjetas' : 'recurrentes'; closeSheet(); renderMain(); toast(rec.tipo === 'pago_tarjeta' ? 'Pago de tarjeta guardado' : 'Pago fijo guardado');
}
async function pagarPago(id) {
  const p = S.items.get(id); if (!p) return;
  const m = S.mes;
  const saldo = pagoMov(p, m) ? saldoTarjeta(p, m) : 0;
  if (pagoMov(p, m) && !saldo) { renderMain(); return; }
  const fijo = montoEn(p, m); // lo que valía en el mes que se está viendo
  if (p.tipo === 'pago_tarjeta' && fijo && !saldo && !p.estados?.[m]?.total && nombreTarjeta(p.tarjetaId)) {
    const rec = { kind: 'mov', tipo: p.tipo, tarjetaId: p.tarjetaId, monto: fijo, nota: p.nota || p.nombre, pagoId: p.id, pagoMes: m, fecha: m < hoy().slice(0, 7) ? vencimiento(p, m) : hoy() };
    const r = await registrarPagoTarjeta(rec); renderMain();
    toast(mensajePagoTarjeta(r), { label: 'Deshacer', fn: async () => { await eliminarConCuotas(r.mov); renderMain(); } }, 6000); return;
  }
  const base = { tipo: p.tipo, categoria: p.categoria, medio: p.medio, persona: p.persona, tarjetaId: p.tarjetaId, nota: p.nota || p.nombre, pagoId: p.id, pagoMes: m };
  Object.keys(base).forEach(k => base[k] === undefined && delete base[k]);
  // Un mes pasado queda con su vencimiento o, si este cae en otro mes, con su último día
  const venceEn = vencimiento(p, m);
  const fecha = m >= hoy().slice(0, 7) ? hoy() : venceEn.startsWith(m) ? venceEn : `${m}-${String(new Date(+m.slice(0, 4), +m.slice(5), 0).getDate())}`;
  if (!fijo || p.estados?.[m]?.total || saldo) {
    const conTarjeta = !!nombreTarjeta(p.tarjetaId);
    const deuda = p.tipo !== 'pago_tarjeta' ? 0 : saldo || p.estados?.[m]?.total || (conTarjeta ? porPagarMes(p, m) : deudaTarjeta());
    abrirForm({ ...base, fecha, monto: deuda > 0 ? deuda : 0 }); return;
  }
  const mov = await saveRec({ kind: 'mov', fecha, monto: fijo, ...base });
  renderMain();
  toast(`${bonito(p.nombre)}: ${clp(fijo)} registrado`, { label: 'Deshacer', fn: async () => { await delRec(mov.id); renderMain(); } }, 6000);
}
// ---------- Importar estado de cuenta
async function cargarEstado(file, password) {
  let filas;
  toast('Leyendo el estado de cuenta…');
  try {
    if (file) S.impDatos = await file.arrayBuffer(); // Se lee una vez: en Android, releer el archivo elegido puede fallar
    const limite = new Promise((_, no) => setTimeout(() => no(new Error('el navegador tardó demasiado en leerlo')), 60000));
    filas = await Promise.race([FinImport.leerFilas(S.impDatos, password), limite]);
  } catch (ex) {
    if (ex?.name !== 'PasswordException') { console.error(ex); throw new Error(`No se pudo leer el PDF. Revisa que sea el archivo original del banco. Detalle: ${ex?.message || ex}`); }
    openSheet(`<form id="f-clave"><h2>PDF con contraseña</h2><p class="mut small">La clave se usa solo para abrir el archivo en este dispositivo y no se guarda.</p>
      <label>Contraseña del PDF<input type="password" name="clave" required autocomplete="off"></label>
      <div class="err" id="err">${password ? 'Contraseña incorrecta.' : ''}</div>
      <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cancelar</button><button class="btn">Abrir</button></div></form>`);
    return;
  }
  const r = FinImport.analizar(filas);
  if (!r) throw new Error('No reconozco este formato. Por ahora se leen CMR Falabella y BCI; agrega tus pagos a mano.');
  if (S.impModo === 'deuda') {
    // Se propone la persona a la que ya le debías algo de esta tarjeta
    const conDeuda = personas().filter(t => deudas().some(d => d.personaId === t.id));
    r.personaId = (conDeuda.length === 1 ? conDeuda[0] : personas().length === 1 ? personas()[0] : conDeuda[0])?.id || '';
    marcarDeudasExistentes(r, r.personaId);
    S.impDatos = null; S.impModo = ''; closeSheet(); S.impDeuda = r; S.view = 'revdeuda'; renderMain(); window.scrollTo(0, 0);
    actualizarRevDeuda($('#f-deudas')); return;
  }
  // Reimportar: lo que ya existe queda sin registrar. Solo es igual si coincide en tarjeta y compra, y cada registro se usa una vez.
  const tjProbable = tarjetas().find(t => r.clave.test(t.nombre))?.id, usados = new Set();
  for (const l of r.lineas) {
    if (l.accion === 'cuotas') {
      const c = pagos().find(p => !usados.has(p.id) && p.cuotasTotal === l.de && Math.abs(p.monto - l.monto) <= 50 && (registroParecido(p, l.desc) || (p.compraFecha && p.compraFecha === l.fecha)) && (!tjProbable || p.tarjetaId === tjProbable) && ultimoMesCuota(p) >= shiftMes(r.mes, -2));
      if (c) { usados.add(c.id); l.cuotaId = c.id; l.accion = 'ignorar'; l.existe = true; l.aviso = 'Ya tienes esta compra en cuotas. Se dejó sin registrar para no duplicarla.'; }
    } else if (['compra', 'cargo', 'fijo'].includes(l.accion)) {
      const fijo = l.accion !== 'cargo' && fijoIgual(l.desc, tjProbable, l.monto, usados, r.mes);
      if (fijo) usados.add(fijo.id);
      const previo = movs().find(x => esCredito(x) && !x.pagoId && !usados.has(x.id) && x.fecha === l.fecha && x.monto === l.monto && (tjProbable ? !claveTarjeta(x) || claveTarjeta(x) === tjProbable : mismoRegistro(x, l.desc)));
      if (previo) { usados.add(previo.id); l.era = l.accion === 'cargo' ? 'cargo' : 'compra'; l.movPrevioId = previo.id; }
      if (fijo) { l.accion = 'ignorar'; l.existe = true; l.fijoId = fijo.id; l.aviso = montoEn(fijo, r.mes) === l.monto ? 'Ya está como pago fijo de la tarjeta.' : `Ya está como pago fijo. Su valor cambiará de ${clp(montoEn(fijo, r.mes))} a ${clp(l.monto)}; los meses anteriores no cambian.`; }
      else if (previo && l.accion === 'fijo') l.aviso = 'Se convertirá en pago fijo y reemplazará la compra ya registrada.';
      else if (previo) { l.accion = 'ignorar'; l.existe = true; l.aviso = 'Ya tienes un movimiento igual. Se dejó sin registrar para no duplicarlo.'; }
    }
  }
  S.impDatos = null; closeSheet(); S.imp = r; S.view = 'revision'; renderMain(); window.scrollTo(0, 0);
  const f = $('#f-import'), igual = tarjetas().find(t => r.clave.test(t.nombre));
  f.elements.tarjetaId.value = igual ? igual.id : '__nueva';
  if (!igual) f.elements.tarjetaNueva.value = r.nombre;
  actualizarImport(f);
}
// El mismo estado de cuenta ya importado en otro mes
function estadoEnOtroMes(tarjetaId, m) {
  const q = pagoDeTarjeta(tarjetaId), r = S.imp;
  return q && Object.keys(q.estados || {}).find(k => k !== m && q.estados[k].vence === r.vence && q.estados[k].total === r.total);
}
function leerLinea(el) {
  const v = k => el.querySelector(`[name=${k}]`).value.trim();
  return { desc: v('desc'), fecha: v('fecha'), monto: parseMonto(v('monto')), accion: v('accion'), n: parseMonto(v('n')), de: parseMonto(v('de')) };
}
// La cuota que la app espera en ese mes, para compararla con la que indica el banco
const cuotaEsperada = (p, m) => (p.cuotasPrevias || 0) + 1 + difMes(p.desde, m);
function actualizarImport(f) {
  const tj = f.querySelector('[data-tarjeta-nueva]'); if (tj) tj.hidden = f.elements.tarjetaId.value !== '__nueva';
  let suma = 0, cuantas = 0, yaEstan = 0, abonos = 0, desfases = 0;
  const mesImp = f.elements.mesPago.value, moverDesde = estadoEnOtroMes(f.elements.tarjetaId.value, mesImp);
  f.querySelectorAll('.imp').forEach(el => {
    const l = leerLinea(el);
    el.classList.toggle('off', l.accion === 'ignorar');
    el.dataset.accion = l.accion;
    el.querySelector('[data-cuotas]').hidden = l.accion !== 'cuotas';
    if (l.accion !== 'ignorar') { cuantas++; if (!(l.accion === 'cuotas' && l.n === 0)) suma += l.monto; }
    else if (S.imp.lineas[+el.dataset.i].existe) { yaEstan++; if (l.n !== 0) suma += l.monto; } // ya registradas: también cuentan para cuadrar con el banco
    else if (S.imp.lineas[+el.dataset.i].pago) abonos += l.monto;
    const orig = S.imp.lineas[+el.dataset.i], p = orig.cuotaId && S.items.get(orig.cuotaId), desf = el.querySelector('[data-desfase]');
    const esperada = p && !moverDesde && l.accion === 'ignorar' && l.n > 0 && cuotaEsperada(p, mesImp) !== l.n ? cuotaEsperada(p, mesImp) : 0;
    desf.hidden = !esperada;
    if (esperada) { desfases++; desf.textContent = `⚠️ La app tenía la cuota ${esperada} en ${mesLabel(mesImp)} y el banco indica la ${l.n}. Al confirmar quedará la ${l.n}.`; }
  });
  const dif = suma - S.imp.total, m = f.elements.mesPago.value, otro = estadoEnOtroMes(f.elements.tarjetaId.value, m), aviso = $('#imp-mes');
  aviso.textContent = otro ? `Este estado de cuenta ya está en ${mesLabel(otro)}. Al confirmar se moverá a ${mesLabel(m)}.`
    : m !== S.imp.mes ? `El banco indica que vence el ${S.imp.vence.split('-').reverse().join('/')}. Lo verás en ${mesLabel(m)} porque lo elegiste aquí.` : '';
  if (desfases) aviso.textContent += `${aviso.textContent ? ' ' : ''}${desfases} cuota${desfases === 1 ? ' no coincide' : 's no coinciden'} con este mes: revisa que el mes elegido sea el correcto.`;
  aviso.hidden = !aviso.textContent;
  $('#imp-res').innerHTML = `${cuantas} línea${cuantas === 1 ? '' : 's'} por registrar${yaEstan ? ` · ${yaEstan} ya registrada${yaEstan === 1 ? '' : 's'}` : ''} · suma <b>${clp(suma)}</b><br>${abonos ? `Pagos a la tarjeta leídos: ${clp(abonos)} (no se suman)<br>` : ''}${dif === 0 ? '<span class="ok">✓ Coincide con el total del banco</span>' : `<span class="warn">⚠️ Diferencia con el total del banco: ${clp(dif)}</span>`}`;
}
async function guardarImport(f) {
  const r = S.imp, lineas = [...f.querySelectorAll('.imp')].map(leerLinea);
  for (const l of lineas) {
    if (l.accion === 'ignorar') continue;
    if (l.monto <= 0) throw new Error(`Falta el valor de "${l.desc}"`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.fecha)) throw new Error(`Falta la fecha de "${l.desc}"`);
    if (l.accion === 'cuotas' && !(l.de >= 1 && l.n <= l.de)) throw new Error(`Revisa las cuotas de "${l.desc}"`);
  }
  const tarjetaId = await resolverTarjeta(f, 'pago_tarjeta');
  if (!tarjetaId) throw new Error('Elige a qué tarjeta corresponde este estado de cuenta');
  const dia = +r.vence.slice(8, 10), mes = f.elements.mesPago.value, salto = difMes(r.mes, mes);
  const q = pagoDeTarjeta(tarjetaId) || { kind: 'pag', nombre: 'Pago ' + nombreTarjeta(tarjetaId), dia, tipo: 'pago_tarjeta', tarjetaId, monto: 0, desde: mes };
  const estados = { ...(q.estados || {}) }, otro = estadoEnOtroMes(tarjetaId, mes);
  if (otro) {
    if (pagadoEnMes(q, otro)) throw new Error(`Este estado de cuenta ya tiene un pago en ${mesLabel(otro)}. Elimina ese pago antes de moverlo.`);
    delete estados[otro];
    // Lo ya importado se mueve con el estado de cuenta, para que no quede en el mes anterior
    for (const l of r.lineas.filter(x => x.cuotaId || x.fijoId)) {
      const p = S.items.get(l.cuotaId || l.fijoId);
      if (!p || p.tarjetaId !== tarjetaId || movs().some(x => x.pagoId === p.id) || (l.fijoId && p.desde !== otro)) continue;
      await saveRec({ ...p, desde: shiftMes(p.desde, difMes(otro, mes)) });
    }
  }
  const desde = otro && q.desde === otro ? mes : q.desde < mes ? q.desde : mes;
  await saveRec({ ...q, desde, estados: { ...estados, [mes]: { total: r.total, vence: r.vence, ...(r.cierre ? { cierre: r.cierre } : {}) } } });
  let n = 0;
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i], orig = r.lineas[i];
    // Lo ya registrado queda asociado al mes de este estado de cuenta, sin duplicarse
    if (l.accion === 'ignorar' && orig.movPrevioId && S.items.get(orig.movPrevioId)) {
      const x = S.items.get(orig.movPrevioId);
      await saveRec({ ...x, nombreBanco: orig.desc, factMes: mes, tarjetaId: claveTarjeta(x) || tarjetaId, ...(orig.era === 'cargo' ? { cargo: true } : {}) });
    }
    // Si la cuota no coincide con el banco, manda el banco
    if (l.accion === 'ignorar' && orig.cuotaId && !otro && l.n > 0 && S.items.get(orig.cuotaId)) {
      const p = S.items.get(orig.cuotaId), previas = l.n - 1 - difMes(p.desde, mes);
      if (cuotaEsperada(p, mes) !== l.n) await saveRec(previas >= 0 ? { ...p, cuotasPrevias: previas } : { ...p, desde: mes, cuotasPrevias: l.n - 1 });
    }
    if (l.accion === 'ignorar' && orig.fijoId) {
      const p = S.items.get(orig.fijoId);
      if (p && l.monto > 0 && montoEn(p, mes) !== l.monto) await saveRec(montoImportado(p, mes, l.monto));
    }
    const conocido = l.accion === 'ignorar' && S.items.get(orig.cuotaId || orig.fijoId);
    if (conocido && conocido.nombreBanco !== orig.desc) await saveRec({ ...conocido, nombreBanco: orig.desc });
    if (l.accion === 'ignorar') continue;
    if (l.accion === 'fijo') {
      const igual = fijoIgual(l.desc, tarjetaId, l.monto, null, mes), pagado = mesPagadoTarjeta(tarjetaId, mes);
      const p = await saveRec(igual ? montoImportado(igual, mes, l.monto) : { kind: 'pag', nombre: l.desc, nombreBanco: orig.desc, dia, tipo: 'gasto', categoria: 'Cuentas', medio: 'credito', tarjetaId, monto: l.monto, desde: mes });
      if (orig.movPrevioId) await delRec(orig.movPrevioId);
      if (!igual) await marcarFijoPagado(p, mes, pagado);
      n++; continue;
    }
    if (l.accion === 'cuotas') {
      await saveRec({ kind: 'pag', nombre: l.desc, nombreBanco: orig.desc, dia, tipo: 'gasto', categoria: 'Compras', medio: 'credito', tarjetaId, monto: l.monto, cuotasTotal: l.de, cuotasPrevias: Math.max(0, l.n - 1), desde: l.n === 0 ? shiftMes(r.lineas[i].primerMes || shiftMes(r.mes, 1), salto) : mes });
    } else {
      await saveRec({ kind: 'mov', tipo: 'gasto', categoria: l.accion === 'cargo' ? 'Cuentas' : 'Compras', medio: 'credito', tarjetaId, monto: l.monto, fecha: l.fecha, nota: l.desc, nombreBanco: orig.desc, factMes: mes, ...(l.accion === 'cargo' ? { cargo: true } : {}) });
    }
    n++;
  }
  S.mes = mes; S.imp = null; S.view = 'pagos'; renderMain(); window.scrollTo(0, 0);
  toast(`${n} línea${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'}`);
}
// Llena el formulario con la foto o captura del detalle de la compra en la app del banco
async function leerFoto(archivo, f) {
  const est = f.querySelector('#foto-estado'), btn = f.querySelector('.foto-btn');
  if (f.querySelector('[data-paso1]') && !f.querySelector('[data-paso1]').hidden) { f.querySelector('[data-paso1]').hidden = true; f.querySelector('[data-paso2]').hidden = false; }
  est.hidden = false; btn.classList.add('ocupado');
  est.textContent = 'Leyendo la foto en este dispositivo… La primera vez descarga el lector (unos 6 MB).';
  try {
    const r = await FinFoto.leer(archivo, p => { est.textContent = `Leyendo la foto… ${Math.round(p * 100)}%`; });
    if (!document.contains(f)) return;
    if (!r.monto && !r.comercio) { est.textContent = 'No encontré los datos de la compra en la foto. Prueba con una captura de pantalla del detalle del movimiento.'; return; }
    if (f.querySelector('[data-paso1]')) elegirTipo(f, 'gasto');
    f.querySelector('input[name=tipo][value=gasto]').checked = true;
    f.querySelector('input[name=medio][value=credito]').checked = true;
    if (r.monto) f.elements.monto.value = fmtNum(r.monto);
    if (r.fecha) f.elements.fecha.value = r.fecha;
    if (r.comercio) f.elements.nota.value = r.comercio;
    if (r.cuotas) { f.elements.cuotas.value = r.cuotas; f.elements.cuotasOtra.value = [3, 6, 12].includes(r.cuotas) ? '' : r.cuotas; }
    if (r.valorCuota) f.elements.valorCuota.value = fmtNum(r.valorCuota);
    else if (r.sinInteres) f.elements.valorCuota.value = '';
    actualizarForm(f);
    const leido = [r.monto && clp(r.monto), r.fecha && r.fecha.split('-').reverse().join('/'), r.cuotas && (r.cuotaActual ? `cuota ${r.cuotaActual} de ${r.cuotas}` : `${r.cuotas} cuotas`), r.valorCuota && `cuota de ${clp(r.valorCuota)}`].filter(Boolean).join(' · ');
    const falta = r.cuotas ? '' : r.sinInteres ? ' Es sin interés: elige en cuántas cuotas y el valor de cada una se calcula solo.' : ' Si la compraste en cuotas, elige cuántas.';
    est.textContent = `Leído: ${leido || 'solo el comercio'}.${falta} Revisa los datos y la tarjeta antes de guardar.`;
    if (!r.cuotas) f.querySelector('[data-cuotas-campo]')?.scrollIntoView({ block: 'center' });
  } catch (ex) { est.textContent = ex.message || 'No se pudo leer la foto.'; }
  finally { btn.classList.remove('ocupado'); }
}
function abrirForm(r = {}, isTpl = false) { openSheet(formHTML(r, isTpl)); actualizarForm($('#f-mov')); }
function actualizarForm(f) {
  if (!f) return;
  const tipo = f.querySelector('input[name=tipo]:checked')?.value || 'gasto';
  f.querySelectorAll('[data-show]').forEach(el => { el.hidden = !el.dataset.show.split(' ').includes(tipo); });
  const credito = tipo === 'gasto' && f.querySelector('input[name=medio]:checked')?.value === 'credito';
  const tit = f.querySelector('[data-titulo]');
  if (f.id === 'f-mov') {
    f.dataset.tono = tipo; f.querySelector('[data-cab-ic]').innerHTML = ico(ICON[tipo]);
    f.querySelector('[data-pregunta]').textContent = f.dataset.tpl === '1' ? 'Monto (déjalo en 0 si cambia cada vez)' : { gasto: '¿Cuánto gastaste?', ingreso: '¿Cuánto recibiste?', transferencia: '¿Cuánto enviaste?' }[tipo] || '¿Cuánto pagaste?';
  }
  ajustarMonto(f);
  if (tit && !tit.dataset.fijo) tit.textContent = { gasto: 'Nueva compra', ingreso: 'Nuevo ingreso', transferencia: 'Nueva transferencia' }[tipo] || 'Nuevo movimiento';
  const cc = f.querySelector('[data-cuotas-campo]'); if (cc) cc.hidden = !credito;
  if (f.elements.cuotas) {
    const n = parseMonto(f.elements.cuotas.value) || 1;
    const otra = !!f.elements.cuotasOtra.value;
    f.querySelectorAll('[data-act=chip-cuotas]').forEach(b => b.classList.toggle('on', !otra && +b.dataset.n === n));
    f.elements.cuotasOtra.classList.toggle('on', otra);
    f.querySelector('[data-valor-cuota]').hidden = n < 2;
  }
  const catV = (f.elements.categoria?.value || '').trim().toLowerCase();
  f.querySelectorAll('[data-act=chip-cat]').forEach(b => b.classList.toggle('on', b.dataset.v.toLowerCase() === catV));
  const otraCat = f.querySelector('[data-otra-cat]');
  if (otraCat) {
    const suelta = !!f.dataset.otraCat || (catV && ![...f.querySelectorAll('[data-act=chip-cat]')].some(b => !b.parentElement.hidden && b.classList.contains('on')));
    otraCat.hidden = !suelta; f.querySelectorAll('[data-act=chip-otra]').forEach(b => b.classList.toggle('on', suelta));
  }
  const cf = f.querySelector('[data-cuotas-fijo]'); if (cf) cf.hidden = !f.elements.conCuotas.checked;
  const b = f.querySelector('[data-bencina]'); if (b) b.hidden = !(tipo === 'gasto' && isBencina(f.categoria.value));
  const a = f.querySelector('[data-atajo]'); if (a) a.hidden = !f.comoAtajo.checked;
  const fc = f.querySelector('[data-fact]'); if (fc) fc.hidden = !(tipo === 'gasto' && f.querySelector('input[name=medio]:checked')?.value === 'credito');
  const fi = f.querySelector('[data-fact-info]');
  if (fi && !fc.hidden && !f.dataset.factManual) {
    const est = mesFacturacion(f.elements.tarjetaId.value, f.elements.fecha.value);
    if (est && f.elements.factMes.value !== est.mes) f.elements.factMes.innerHTML = opcionesMes(est.mes, est.mes);
    fi.textContent = est ? est.como : ''; fi.hidden = !est;
  } else if (fi) fi.hidden = true;
  if (f.elements.cuotas) {
    const n = parseMonto(f.elements.cuotas.value), monto = parseMonto(f.elements.monto.value), vc = parseMonto(f.elements.valorCuota.value);
    const info = f.querySelector('[data-cuotas-info]'), enCuotas = n > 1;
    f.elements.valorCuota.placeholder = enCuotas && monto ? fmtNum(Math.round(monto / n)) : 'Automático';
    f.querySelector('[data-fact-lb]').textContent = enCuotas ? 'Primera cuota en' : 'Se cobra en';
    info.hidden = !enCuotas;
    if (enCuotas) {
      const total = (vc || Math.round(monto / n)) * n, interes = vc && monto ? total - monto : 0;
      info.textContent = `${n} cuotas de ${clp(vc || Math.round(monto / n))}, total ${clp(total)}${interes > 0 ? ` (${clp(interes)} de interés)` : ''}. La cuota avanza sola cada mes.`;
    }
  }
  const tj = f.querySelector('[data-tarjeta]');
  if (tj) {
    tj.hidden = !(tipo === 'pago_tarjeta' || (tipo === 'gasto' && f.querySelector('input[name=medio]:checked')?.value === 'credito'));
    tj.querySelector('[data-tarjeta-nueva]').hidden = f.elements.tarjetaId.value !== '__nueva';
  }
}
async function guardarForm(f) {
  const g = k => (f.elements[k] ? (f.elements[k].value ?? '') : '').toString().trim();
  const isTpl = f.dataset.tpl === '1', id = f.dataset.id || undefined;
  const tipo = f.querySelector('input[name=tipo]:checked').value;
  const monto = parseMonto(g('monto'));
  if (!isTpl && monto <= 0) throw new Error('Ingresa un monto');
  const base = { tipo, monto };
  if (tipo === 'gasto' || tipo === 'ingreso') base.categoria = g('categoria') || (tipo === 'gasto' ? 'Otros' : 'Ingreso');
  if (tipo === 'gasto') base.medio = f.querySelector('input[name=medio]:checked')?.value || 'debito';
  if (tipo === 'transferencia') base.persona = g('persona');
  if (g('nota')) base.nota = g('nota');
  const tarjetaId = await resolverTarjeta(f, tipo);
  if (tarjetaId) base.tarjetaId = tarjetaId;
  if (isTpl) {
    const prev = id ? S.items.get(id) : null;
    await saveRec({ id, kind: 'tpl', nombre: g('nombre') || 'Atajo', usos: prev?.usos || 0, ...base });
    closeSheet(); toast('Atajo guardado'); renderMain(); return;
  }
  const rec = { id, kind: 'mov', fecha: g('fecha') || hoy(), ...base };
  const antes = id && S.items.get(id);
  if (antes?.nota && tipo === 'gasto') { delete rec.nota; Object.assign(rec, renombrar(antes, antes.nota, base.nota || '', 'nota')); }
  if (id && S.items.get(id)?.porPago) rec.porPago = S.items.get(id).porPago;
  let pagoMes = f.dataset.pagoMes;
  if (f.dataset.pagoId && pagoMes) { rec.pagoId = f.dataset.pagoId; rec.pagoMes = pagoMes; }
  if (tipo === 'gasto' && base.medio === 'credito' && f.elements.factMes) rec.factMes = g('factMes');
  if (id && S.items.get(id)?.cargo) rec.cargo = true;
  if (id && tipo === 'gasto' && S.items.get(id)?.div) rec.div = S.items.get(id).div;
  if (f.dataset.persona && tipo === 'ingreso') {
    rec.personaId = f.dataset.persona; rec.reembolso = true; pagoMes = S.mes;
    const dm = f.dataset.deudaMes || '';
    if (dm.startsWith('antes:') && !id) {
      const partes = repartirAtrasado(rec, cuentaPersonas(dm.slice(6)).find(c => c.t.id === rec.personaId)?.atrasos || [], 'reembolsoMes');
      for (const x of partes) await saveRec(x);
      closeSheet(); renderMain(); toast(`Pago recibido registrado en ${partes.length} mes${partes.length === 1 ? '' : 'es'} atrasado${partes.length === 1 ? '' : 's'}`); return;
    }
    rec.reembolsoMes = dm && !dm.startsWith('antes:') ? dm : S.mes;
  }
  // Ingreso fijo: se crea una vez, o este movimiento reemplaza al fijo de su mes para no sumarlo dos veces
  if (tipo === 'ingreso' && !rec.reembolso) {
    if (!id && f.elements.mensual?.checked) {
      const { g: fijo, enlazados } = await crearIngresoFijo({ nombre: base.nota || base.categoria, categoria: base.categoria, monto, dia: +rec.fecha.slice(8, 10), desde: rec.fecha.slice(0, 7) });
      closeSheet(); S.mes = fijo.desde; renderMain();
      toast(`${fijo.nombre}: ${clp(monto)} todos los meses${enlazados ? `. Enlacé ${enlazados} que ya tenías, para no sumarlo${enlazados === 1 ? '' : 's'} dos veces` : ''}`, null, 6000); return;
    }
    const fijo = !id && !f.dataset.ingreso ? ingresoFijoPara(rec) : null;
    if (f.dataset.ingreso) { rec.ingresoId = f.dataset.ingreso; rec.ingresoMes = f.dataset.ingresoMes; pagoMes = rec.ingresoMes; }
    else if (fijo) { rec.ingresoId = fijo.id; rec.ingresoMes = rec.fecha.slice(0, 7); }
  }
  // Un pago de lo que debo no es un gasto nuevo: esas cuotas ya contaron en su mes
  if (f.dataset.persona && f.dataset.deuda && tipo === 'transferencia') {
    rec.personaId = f.dataset.persona; rec.pagoDeuda = true; pagoMes = S.mes;
    const dm = f.dataset.deudaMes || '';
    if (dm.startsWith('antes:') && !id) {
      // Lo atrasado se reparte desde el mes más antiguo: cada mes queda con su propio pago
      const partes = repartirAtrasado(rec, atrasosDeuda(rec.personaId, dm.slice(6)), 'deudaMes');
      for (const x of partes) await saveRec(x);
      closeSheet(); renderMain(); toast(`Pago registrado en ${partes.length} mes${partes.length === 1 ? '' : 'es'} atrasado${partes.length === 1 ? '' : 's'}`); return;
    }
    rec.deudaMes = dm && !dm.startsWith('antes:') ? dm : S.mes;
  }
  const nCuotas = !id && !rec.pagoId && tipo === 'gasto' && base.medio === 'credito' ? parseMonto(g('cuotas')) : 0;
  if (nCuotas > 72) throw new Error('Revisa el número de cuotas');
  if (nCuotas > 1 && !nombreTarjeta(rec.tarjetaId)) throw new Error('Elige la tarjeta de esta compra en cuotas');
  // Con el estado de cuenta ya importado manda el total del banco: una compra nueva en ese mes no sumaría nada
  if (!id && !rec.pagoId && rec.factMes && rec.tarjetaId) {
    const libre = mesSinEstado(rec.tarjetaId, rec.factMes), este = mesLabel(rec.factMes).toLowerCase(), otro = mesLabel(libre).toLowerCase();
    if (libre !== rec.factMes && await confirmar(`¿Se cobra en ${otro}?`, `Ya importaste el estado de cuenta de ${este} de ${nombreTarjeta(rec.tarjetaId)}. Si esta compra no aparece ahí, se cobra en ${otro}. Si aparece, ya está sumada en el total de ${este}.`, `Cobrar en ${otro}`, false, `Dejar en ${este}`)) rec.factMes = libre;
  }
  if (nCuotas > 1) {
    const valor = parseMonto(g('valorCuota')) || Math.round(monto / nCuotas), desde = rec.factMes || rec.fecha.slice(0, 7);
    const pag = { kind: 'pag', nombre: base.nota || base.categoria || 'Compra en cuotas', dia: pagoDeTarjeta(rec.tarjetaId)?.dia || +rec.fecha.slice(8, 10), tipo: 'gasto', categoria: base.categoria || 'Compras', medio: 'credito', tarjetaId: rec.tarjetaId, monto: valor, cuotasTotal: nCuotas, cuotasPrevias: 0, desde, compraFecha: rec.fecha, compraTotal: monto };
    if (base.nota) pag.nota = base.nota;
    await saveRec(pag);
    if (f.comoAtajo?.checked) await saveRec({ kind: 'tpl', nombre: g('nombreAtajo') || base.categoria || TIPOS[tipo], ...base });
    closeSheet(); S.view = 'pagos'; S.pagosVista = 'tarjetas'; S.mes = desde; renderMain();
    toast(`Compra en ${nCuotas} cuotas de ${clp(valor)} guardada`); return;
  }
  if (tipo === 'gasto' && isBencina(base.categoria)) { const l = parseDec(g('litros')), km = parseMonto(g('km')); if (l) rec.litros = l; if (km) rec.km = km; }
  const pagoT = !id && tipo === 'pago_tarjeta' && rec.tarjetaId ? await registrarPagoTarjeta(rec) : null;
  if (pagoT) pagoMes = pagoT.mov.pagoMes || pagoMes; else await saveRec(rec);
  if (f.comoAtajo?.checked) {
    const t = { kind: 'tpl', nombre: g('nombreAtajo') || base.persona || base.categoria || TIPOS[tipo], ...base };
    if (isBencina(base.categoria)) t.monto = 0;
    await saveRec(t);
  }
  closeSheet(); S.mes = pagoMes || (S.view === 'pagos' && rec.factMes) || rec.fecha.slice(0, 7); renderMain();
  if (pagoT) toast(mensajePagoTarjeta(pagoT), { label: 'Deshacer', fn: async () => { await eliminarConCuotas(pagoT.mov); renderMain(); } }, 6000);
  else toast(id ? 'Movimiento actualizado' : 'Movimiento guardado');
}
async function usarAtajo(id) {
  const t = S.items.get(id); if (!t) return;
  t.usos = (t.usos || 0) + 1; await saveRec(t);
  const base = { tipo: t.tipo, categoria: t.categoria, medio: t.medio, persona: t.persona, tarjetaId: t.tarjetaId, nota: t.nota };
  Object.keys(base).forEach(k => base[k] === undefined && delete base[k]);
  if (!t.monto) { abrirForm({ ...base, fecha: hoy() }); return; }
  const rec = { kind: 'mov', fecha: hoy(), monto: t.monto, ...base };
  const pagoT = t.tipo === 'pago_tarjeta' && t.tarjetaId ? await registrarPagoTarjeta(rec) : null;
  if (pagoT) { S.mes = pagoT.mov.pagoMes || hoy().slice(0, 7); renderMain(); toast(mensajePagoTarjeta(pagoT), { label: 'Deshacer', fn: async () => { await eliminarConCuotas(pagoT.mov); renderMain(); } }, 6000); return; }
  const m = await saveRec(rec);
  S.mes = hoy().slice(0, 7); renderMain();
  toast(`${t.nombre}: ${clp(t.monto)} registrado`, { label: 'Deshacer', fn: async () => { await delRec(m.id); renderMain(); } }, 6000);
}


// ---------- Eventos
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act;
  if (act === 'overlay' && e.target !== el) return;
  try {
    switch (act) {
      case 'overlay': if (S.cfRes) S.cfRes(false); else closeSheet(); break;
      case 'cerrar': closeSheet(); break;
      case 'cf-no': S.cfRes && S.cfRes(false); break;
      case 'cf-si': S.cfRes && S.cfRes(true); break;
      case 'tab': S.view = el.dataset.v; renderMain(); window.scrollTo(0, 0); break;
      case 'elegir-tipo': { const f = el.closest('form'); elegirTipo(f, el.dataset.tipo); if (!('ontouchstart' in window)) f.elements.monto.focus(); break; }
      case 'cambiar-tipo': { const f = el.closest('form'); f.querySelector('[data-paso2]').hidden = true; f.querySelector('[data-paso1]').hidden = false; break; }
      case 'chip-cat': { const f = el.closest('form'); f.elements.categoria.value = el.dataset.v; delete f.dataset.otraCat; actualizarForm(f); break; }
      case 'chip-otra': { const f = el.closest('form'); f.dataset.otraCat = '1'; f.elements.categoria.value = ''; actualizarForm(f); f.elements.categoria.focus(); break; }
      case 'chip-cuotas': { const f = el.closest('form'); f.elements.cuotas.value = el.dataset.n === '1' ? '' : el.dataset.n; f.elements.cuotasOtra.value = ''; actualizarForm(f); break; }
      case 'ir-pagos': S.view = 'pagos'; S.pagosVista = el.dataset.sub; renderMain(); window.scrollTo(0, 0); break;
      case 'mes': S.mes = shiftMes(S.mes, +el.dataset.d); renderMain(); break;
      case 'nuevo': abrirForm(); break;
      case 'dividir-mov': abrirDividir('mov', el.dataset.id); break;
      case 'dividir-pago': abrirDividir('pag', el.dataset.id); break;
      case 'div-fila': { const f = $('#f-dividir'); $('#div-filas').insertAdjacentHTML('beforeend', filaDividir(null, leerDividir(f).modo)); actualizarDividir(f); break; }
      case 'div-quitar': { const f = $('#f-dividir'); try { await guardarDividir(f, true); } catch (ex) { f.querySelector('#err').textContent = ex.message; } break; }
      case 'nueva-persona': abrirPersonaForm(); break;
      case 'editar-persona': abrirPersonaForm(S.items.get(el.dataset.id)); break;
      case 'borrar-persona': {
        const saldo = cuentaPersonas(hoy().slice(0, 7)).find(c => c.t.id === el.dataset.id)?.total || 0;
        if (saldo) { $('#err').textContent = `Aún tiene un saldo de ${clp(saldo)}. Regístralo o quita sus divisiones antes de eliminarla.`; break; }
        if (deudas().some(d => d.personaId === el.dataset.id)) { $('#err').textContent = 'Tienes deudas registradas con esta persona en Yo debo. Elimínalas antes de eliminarla.'; break; }
        if (await confirmar('¿Eliminar persona?', 'Sus pagos recibidos se conservan como movimientos.', 'Eliminar', true)) { await delRec(el.dataset.id); closeSheet(); renderMain(); }
        break;
      }
      case 'registrar-reembolso': abrirForm({ tipo: 'ingreso', categoria: 'Reembolso', monto: +el.dataset.monto, personaId: el.dataset.id, reembolsoMes: el.dataset.mes, nota: 'Pago de ' + nombrePersona(el.dataset.id), fecha: hoy() }); break;
      case 'convertir-fijo': if (await confirmar('¿Convertir en pago fijo?', 'Dejará de ser una compra de una vez y aparecerá todos los meses en esta tarjeta.', 'Convertir')) await convertirEnFijo(el.dataset.id); break;
      case 'nueva-compra': abrirForm({ tipo: 'gasto', medio: 'credito' }); break;
      case 'vista-pagos': S.pagosVista = el.dataset.v; renderMain(); break;
      case 'filtro-medio': S.filtroMedio = el.dataset.v; renderMain(); break;
      case 'pago-de-tarjeta': abrirPagoForm({ tipo: 'pago_tarjeta', tarjetaId: el.dataset.id, nombre: 'Pago ' + nombreTarjeta(el.dataset.id) }); break;
      case 'nuevo-atajo': abrirForm({}, true); break;
      case 'editar': abrirForm(S.items.get(el.dataset.id)); break;
      case 'editar-atajo': abrirForm(S.items.get(el.dataset.id), true); break;
      case 'usar': await usarAtajo(el.dataset.id); break;
      case 'cancelar-import': S.imp = null; S.view = 'pagos'; renderMain(); break;
      case 'cancelar-deuda': S.impDeuda = null; S.view = 'pagos'; S.pagosVista = 'yodebo'; renderMain(); break;
      case 'nueva-deuda': abrirNuevaDeuda(el.dataset.menu); break;
      case 'chip-cuotas-deuda': { const f = el.closest('form'); f.elements.cuotas.value = el.dataset.n; f.elements.cuotasOtra.value = ''; actualizarNuevaDeuda(f); break; }
      case 'editar-deuda': { const d = S.items.get(el.dataset.id); if (d) abrirDeuda(d); break; }
      case 'borrar-deuda': {
        const d = S.items.get(el.dataset.id);
        if (d && await confirmar('¿Eliminar deuda?', 'Se quita de todos los meses. Los pagos que ya le hiciste se conservan.', 'Eliminar', true)) {
          await delRec(d.id); closeSheet(); renderMain();
          toast('Deuda eliminada', { label: 'Deshacer', fn: async () => { await saveRec(d); renderMain(); } }, 6000);
        }
        break;
      }
      case 'pagar-deuda': abrirForm({ tipo: 'transferencia', monto: +el.dataset.monto, persona: nombrePersona(el.dataset.id), personaId: el.dataset.id, pagoDeuda: true, deudaMes: el.dataset.mes, nota: el.dataset.mes.startsWith('antes:') ? 'Pago de lo atrasado que le debo' : 'Pago de lo que le debo', fecha: hoy() }); break;
      case 'nueva-tarjeta': abrirTarjetaForm(); break;
      case 'editar-tarjeta': abrirTarjetaForm(S.items.get(el.dataset.id)); break;
      case 'borrar-tarjeta': if (await confirmar('¿Eliminar tarjeta?', 'Sus compras y pagos se conservan, pero quedan como "Sin tarjeta asignada".', 'Eliminar', true)) { await delRec(el.dataset.id); renderMain(); } break;
      case 'nuevo-pago': abrirPagoForm({ menu: el.dataset.menu }); break;
      case 'terminar-fijo': await terminarFijo(el.dataset.id); break;
      case 'nuevo-ingreso': abrirForm({ tipo: 'ingreso', mensual: true }); break;
      case 'editar-ingreso': { const g = S.items.get(el.dataset.id); if (g) abrirIngresoFijo(g); break; }
      case 'recibir-ingreso': {
        const g = S.items.get(el.dataset.id), m = S.mes; if (!g) break;
        const dia = `${m}-${String(Math.min(g.dia, new Date(+m.slice(0, 4), +m.slice(5), 0).getDate())).padStart(2, '0')}`;
        abrirForm({ tipo: 'ingreso', categoria: g.categoria, nota: mismoNombre(g.nombre, g.categoria) ? '' : g.nombre, monto: montoEn(g, m), fecha: m === hoy().slice(0, 7) ? hoy() : dia, ingresoId: g.id, ingresoMes: m }); break;
      }
      case 'borrar-ingreso': if (await confirmar('¿Eliminar este ingreso fijo?', 'Se quita de todos los meses, también de los pasados. Los ingresos que ya registraste no se borran.', 'Eliminar', true)) { await delRec(el.dataset.id); renderMain(); } break;
      case 'editar-pago': abrirPagoForm(S.items.get(el.dataset.id)); break;
      case 'pagar': closeSheet(); await pagarPago(el.dataset.id); break;
      case 'detalle-cargo': abrirCargo(el.dataset.id); break;
      case 'detalle-mov': abrirMov(el.dataset.id); break;
      case 'detalle-deuda': abrirDetalleDeuda(el.dataset.id); break;
      case 'detalle-parte': abrirParte(el.dataset.id, el.dataset.persona); break;
      case 'detalle-ingreso': abrirDetalleIngreso(el.dataset.id); break;
      case 'ver-categoria': abrirCategoria(el.dataset.v); break;
      case 'ver-pagado': abrirPagado(el.dataset.id, el.dataset.mes); break;
      case 'quitar-pagado': await quitarPagado(el.dataset.id, el.dataset.mes); break;
      case 'borrar-pago': if (await confirmar('¿Eliminar este pago?', 'Se quita de todos los meses, también de los pasados. Los movimientos ya registrados no se borran.', 'Eliminar', true)) { await delRec(el.dataset.id); renderMain(); } break;
      case 'borrar-mov': {
        const m = S.items.get(el.dataset.id); closeSheet(); const borrados = await eliminarConCuotas(m); renderMain();
        toast(borrados.length > 1 ? `Pago eliminado y ${borrados.length - 1} cuota${borrados.length === 2 ? '' : 's'} sin marcar` : 'Movimiento eliminado', { label: 'Deshacer', fn: async () => { for (const x of borrados) await saveRec(x); renderMain(); } }, 6000); break;
      }
      case 'borrar-atajo': if (await confirmar('¿Eliminar atajo?', 'Los movimientos ya registrados no se borran.', 'Eliminar', true)) { await delRec(el.dataset.id); renderMain(); } break;
      case 'sync': await sync(); renderMain(); break;
      case 'exportar': await exportar(); break;
      case 'pw': openSheet(`<form id="f-pw"><h2>Cambiar contraseña</h2>
          <label>Nueva contraseña<input type="password" name="p1" required minlength="10" autocomplete="new-password"></label>
          <label>Repítela<input type="password" name="p2" required minlength="10" autocomplete="new-password"></label>
          <div class="err" id="err"></div>
          <div class="acts"><button type="button" class="btn sec" data-act="cerrar">Cancelar</button><button class="btn">Guardar</button></div></form>`); break;
      case 'logout':
        if (await confirmar('¿Cerrar sesión?', 'Se sincroniza todo y luego se borran los datos de este dispositivo. Siguen guardados en tu cuenta.', 'Cerrar sesión')) await cerrarSesion();
        break;
      case 'salir-login':
        S.session = null; S.mfa = null; await DB.del('meta', 'session'); S.screen = 'login'; render(); break;
      case 'copiar-secreto':
        try { await navigator.clipboard.writeText(S.mfa.secret); toast('Clave copiada'); } catch (_) { toast('Mantén presionada la clave para copiarla'); }
        break;
    }
  } catch (err) { console.error(err); toast(err.message || String(err)); }
});

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = f.querySelector('#err'), btn = f.querySelector('button:not([type=button])');
  const label = btn?.textContent;
  const setErr = m => { if (err) err.textContent = m; else toast(m); };
  setErr('');
  if (btn) btn.disabled = true;
  try {
    if (f.id === 'f-mov') await guardarForm(f);
    else if (f.id === 'f-pago') await guardarPago(f);
    else if (f.id === 'f-tarjeta') await guardarTarjeta(f);
    else if (f.id === 'f-import') await guardarImport(f);
    else if (f.id === 'f-dividir') await guardarDividir(f);
    else if (f.id === 'f-persona') await guardarPersona(f);
    else if (f.id === 'f-ingreso') await guardarIngresoFijo(f);
    else if (f.id === 'f-deudas') await guardarDeudas(f);
    else if (f.id === 'f-deuda') await guardarDeuda(f);
    else if (f.id === 'f-nueva-deuda') await guardarNuevaDeuda(f);
    else if (f.id === 'f-clave') await cargarEstado(null, f.clave.value);
    else if (f.id === 'f-login') { if (btn) btn.textContent = 'Ingresando…'; S.loginMsg = ''; await ingresar(f.email.value.trim(), f.pw.value); }
    else if (f.id === 'f-mfa') { if (btn) btn.textContent = 'Verificando…'; await verificarCodigo(f.code.value); }
    else if (f.id === 'f-pw') {
      if (f.p1.value !== f.p2.value) throw new Error('Las contraseñas no coinciden');
      await Cloud.setPassword(f.p1.value); closeSheet(); toast('Contraseña actualizada');
    }
  } catch (ex) {
    console.error(ex); setErr(ex.message || String(ex));
    if (f.id === 'f-mfa' && f.code) { f.code.value = ''; f.code.focus(); }
  }
  if (btn && document.contains(btn)) { btn.disabled = false; btn.textContent = label; }
});

document.addEventListener('change', async e => {
  if (e.target.dataset.recat) {
    const x = S.items.get(e.target.dataset.recat), de = e.target.dataset.cat, a = e.target.value; if (!x) return;
    await saveRec({ ...x, categoria: a }); renderMain(); abrirCategoria(de);
    toast(`${bonito(x.nota || x.nombre || de)} pasó a ${a}`, { label: 'Deshacer', fn: async () => { await saveRec(x); renderMain(); if ($('[data-recat]')) abrirCategoria(de); } }, 6000); return;
  }
  const fnd = e.target.closest('#f-nueva-deuda'); if (fnd) actualizarNuevaDeuda(fnd);
  if (e.target.name === 'factMes') e.target.form.dataset.factManual = '1';
  if (e.target.id === 'foto-mov' && e.target.files[0]) { const a = e.target.files[0], fm = e.target.form; e.target.value = ''; await leerFoto(a, fm); return; }
  const f = e.target.closest('#f-mov, #f-pago'); if (f) actualizarForm(f);
  const fi = e.target.closest('#f-import'); if (fi) actualizarImport(fi);
  const fd = e.target.closest('#f-dividir'); if (fd) actualizarDividir(fd);
  const fdeu = e.target.closest('#f-deudas');
  if (fdeu) {
    if (e.target.name === 'personaId') {
      // Al cambiar de persona se vuelve a revisar qué líneas ya estaban registradas
      const marcadas = [...fdeu.querySelectorAll('.imp.deu')].filter(el => el.querySelector('[name=mio]')?.checked).map(el => el.dataset.i);
      S.impDeuda.personaId = e.target.value === '__nueva' ? '' : e.target.value; marcarDeudasExistentes(S.impDeuda, S.impDeuda.personaId);
      const nuevo = fdeu.elements.personaNueva.value, mes = fdeu.elements.mes.value;
      renderMain(); const f2 = $('#f-deudas'); f2.elements.personaId.value = e.target.value; f2.elements.personaNueva.value = nuevo; f2.elements.mes.value = mes;
      marcadas.forEach(i => { const c = f2.querySelector(`.imp.deu[data-i="${i}"] [name=mio]`); if (c && !c.disabled) c.checked = true; });
      actualizarRevDeuda(f2);
    } else actualizarRevDeuda(fdeu);
  }
  if ((e.target.id === 'imp-eecc' || e.target.id === 'imp-deuda') && e.target.files[0]) { const a = e.target.files[0]; S.impModo = e.target.id === 'imp-deuda' ? 'deuda' : ''; e.target.value = ''; try { await cargarEstado(a); } catch (ex) { toast(ex.message, null, 6000); } }
  if (e.target.id === 'imp' && e.target.files[0]) { try { await importar(e.target.files[0]); } catch (ex) { toast(ex.message); } e.target.value = ''; }
});
document.addEventListener('input', e => {
  const fnd = e.target.closest('#f-nueva-deuda');
  if (fnd) {
    if (e.target.name === 'monto') { const v = parseMonto(e.target.value); e.target.value = v ? fmtNum(v) : ''; }
    if (e.target.name === 'cuotasOtra') { const v = parseMonto(e.target.value); e.target.value = v || ''; fnd.elements.cuotas.value = v > 1 ? v : 1; }
    actualizarNuevaDeuda(fnd); return;
  }
  if (e.target.closest('#f-ingreso') && e.target.name === 'monto') { const v = parseMonto(e.target.value); e.target.value = v ? fmtNum(v) : ''; }
  const fd = e.target.closest('#f-dividir'); if (fd) { actualizarDividir(fd); return; }
  const fdeu = e.target.closest('#f-deudas'); if (fdeu) { if (e.target.name === 'valor' && e.target.closest('.imp')?.querySelector('[name=parte]').value === 'monto') { const v = parseMonto(e.target.value); e.target.value = v ? fmtNum(v) : ''; } actualizarRevDeuda(fdeu); return; }
  if (e.target.closest('#f-deuda') && e.target.name === 'monto') { const v = parseMonto(e.target.value); e.target.value = v ? fmtNum(v) : ''; }
  const fi = e.target.closest('#f-import');
  if (fi) { if (e.target.name === 'monto') { const v = parseMonto(e.target.value); e.target.value = v ? fmtNum(v) : ''; } actualizarImport(fi); return; }
  const f = e.target.closest('#f-mov, #f-pago'); if (!f) return;
  if (['monto', 'km', 'valorCuota'].includes(e.target.name)) { const n = parseMonto(e.target.value); e.target.value = n ? fmtNum(n) : ''; }
  if (e.target.name === 'cuotasOtra') { const v = parseMonto(e.target.value); e.target.value = v || ''; f.elements.cuotas.value = v > 1 ? v : ''; }
  if (['categoria', 'monto', 'cuotas', 'cuotasOtra', 'valorCuota'].includes(e.target.name)) actualizarForm(f);
});

addEventListener('input', e => { if (e.target.closest?.('.cifra')) ajustarMonto(e.target.form); });

// ---------- Ventanas con teclado: Escape cierra y Tab no se sale de la ventana
document.addEventListener('keydown', e => {
  const hoja = $('#modal .sheet'); if (!hoja) return;
  if (e.key === 'Escape') { e.preventDefault(); if (S.cfRes) S.cfRes(false); else closeSheet(); return; }
  if (e.key !== 'Tab') return;
  const van = [...hoja.querySelectorAll('button,input,select,textarea,summary')].filter(x => !x.disabled && x.offsetParent), i = van.indexOf(document.activeElement);
  if (!van.length) return;
  if (e.shiftKey ? i <= 0 : i === van.length - 1 || i < 0) { e.preventDefault(); van[e.shiftKey ? van.length - 1 : 0].focus(); }
});

// ---------- Privacidad y sincronización periódica
document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('oculto', document.hidden);
  if (!document.hidden && S.screen === 'main') sync();
});
setInterval(() => { if (S.screen === 'main' && !document.hidden) sync(); }, 60000);
addEventListener('online', () => { if (S.screen === 'main') sync(); });

// ---------- Inicio
(async function boot() {
  // Si se llegó desde la página de consentimiento del conector MCP, se vuelve ahí después de entrar
  try {
    const volver = new URLSearchParams(location.search).get('volver'), base = location.pathname.replace(/[^/]*$/, '');
    if (volver && volver.startsWith(base + 'oauth/consent/')) sessionStorage.setItem('volver', volver);
  } catch (e) { }
  render();
  if (!SB) { S.screen = 'noconfig'; render(); return; }
  try {
    await DB.open();
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => { });
    S.session = (await DB.get('meta', 'session')) || null;
  } catch (e) {
    app.innerHTML = `<div class="lock"><h1>Error</h1><p class="mut">No se pudo abrir el almacenamiento del navegador. Si estás en modo incógnito, ábrela en una ventana normal.</p></div>`;
    return;
  }
  if (S.session && S.session.aal === 'aal2') await entrar();          // sesión completa: entra directo (funciona sin internet)
  else if (S.session) { try { await pasoMFA(); } catch (e) { await expirarSesion(); } } // faltó el código 2FA
  else { S.screen = 'login'; render(); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => { });
})();
})();

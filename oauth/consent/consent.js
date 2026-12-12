'use strict';
/* Página de consentimiento del conector MCP. Supabase (servidor OAuth 2.1) manda aquí a la persona con un
   authorization_id. Solo se puede aprobar con una sesión de Mis Finanzas que ya pasó la doble autenticación. */
(async () => {
  const app = document.getElementById('app');
  const CFG = window.FIN_CONFIG || {};
  const SB = (CFG.supabaseUrl || '').replace(/\/+$/, ''), KEY = CFG.supabaseKey;
  const id = new URLSearchParams(location.search).get('authorization_id');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pintar = html => { app.innerHTML = html; };
  const error = msg => pintar(`<div class="lock"><div class="logo">$</div><h1>No se pudo conectar</h1><p class="mut">${esc(msg)}</p></div>`);
  if (!SB || !KEY) return error('La app no tiene configurado Supabase.');
  if (!id) return error('Falta el código de la solicitud. Vuelve a conectar desde Claude.');

  // La sesión es la misma de la app (IndexedDB de este sitio)
  const db = await new Promise((ok, mal) => {
    const r = indexedDB.open('mis-finanzas-v2', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  }).catch(() => null);
  const meta = (modo, fn) => new Promise((ok, mal) => { const t = db.transaction('meta', modo), q = fn(t.objectStore('meta')); t.oncomplete = () => ok(q.result); t.onerror = () => mal(t.error); });
  let sesion = db ? await meta('readonly', st => st.get('session')).catch(() => null) : null;

  const pedirLogin = () => {
    const volver = location.pathname + location.search;
    pintar(`<div class="lock"><div class="logo">$</div><h1>Conectar con Mis Finanzas</h1>
      <p class="mut">Para conectar tu cuenta, primero inicia sesión en Mis Finanzas con tu contraseña y tu código de 6 dígitos.</p>
      <a class="btn" href="../../?volver=${encodeURIComponent(volver)}">Iniciar sesión</a></div>`);
  };
  if (!sesion || sesion.aal !== 'aal2') return pedirLogin();

  const auth = async (path, opts = {}) => {
    const r = await fetch(`${SB}/auth/v1/${path}`, { ...opts, headers: { apikey: KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.msg || j.error_description || j.message || `Error ${r.status}`); e.status = r.status; throw e; }
    return j;
  };
  // Si la sesión venció, se renueva y se guarda para que la app siga funcionando
  if (Date.now() > (sesion.expires_at || 0) - 60000) {
    try {
      const j = await auth('token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: sesion.refresh_token }) });
      const p = JSON.parse(atob(j.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      sesion = { ...sesion, access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, aal: p.aal };
      await meta('readwrite', st => st.put(sesion, 'session'));
      if (sesion.aal !== 'aal2') return pedirLogin();
    } catch (e) { return pedirLogin(); }
  }
  const conToken = { Authorization: `Bearer ${sesion.access_token}` };

  let det;
  try { det = await auth(`oauth/authorizations/${encodeURIComponent(id)}`, { headers: conToken }); }
  catch (e) { return error(e.status === 404 ? 'La solicitud ya no existe o venció. Vuelve a conectar desde Claude.' : e.message); }
  if (det.redirect_url && !det.client) return location.replace(det.redirect_url); // ya lo habías aprobado antes

  const cliente = det.client?.name || det.client?.client_name || 'Una aplicación';
  let destino = '';
  try { destino = new URL(det.redirect_uri || det.client?.redirect_uris?.[0] || '').host; } catch (e) { }
  pintar(`<div class="lock">
    <div class="logo">$</div>
    <h1>${esc(cliente)} quiere conectarse a tu cuenta</h1>
    <p class="mut">Entraste como <b>${esc(det.user?.email || sesion.email || '')}</b>.${destino ? ` Al permitir, volverás a <b>${esc(destino)}</b>.` : ''}</p>
    <div class="card"><h3>Podrá</h3>
      <ul class="permisos"><li>Ver tus resúmenes del mes, movimientos, pagos y deudas.</li>
      <li>Registrar gastos, ingresos, transferencias, pagos y deudas en tu nombre.</li></ul>
      <p class="mut small">No podrá borrar nada ni ver tu contraseña. Para quitarle el acceso, desconecta Mis Finanzas en la configuración de conectores de Claude.</p></div>
    <div class="err" id="err"></div>
    <div class="acts"><button class="btn sec" id="no">No permitir</button><button class="btn" id="si">Permitir</button></div>
  </div>`);
  const decidir = async accion => {
    document.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      const r = await auth(`oauth/authorizations/${encodeURIComponent(id)}/consent`, { method: 'POST', headers: conToken, body: JSON.stringify({ action: accion }) });
      if (r.redirect_url) location.assign(r.redirect_url); else pintar('<div class="lock"><h1>Listo</h1><p class="mut">Ya puedes volver a Claude.</p></div>');
    } catch (e) {
      document.getElementById('err').textContent = e.message;
      document.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
  };
  document.getElementById('si').onclick = () => decidir('approve');
  document.getElementById('no').onclick = () => decidir('deny');
})();

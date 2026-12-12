// Edge Function "mcp": el conector de Mis Finanzas para Claude (y Claude Duet).
// Se publica con la verificación de JWT desactivada (--no-verify-jwt): el servidor valida él mismo
// el token de cada usuario y responde 401 con la dirección del inicio de sesión cuando falta.
import { crearServidor } from './servidor.js';

const manejar = crearServidor({
  supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
  // La llave pública del proyecto (la misma de config.js). Si el proyecto ya no tiene la "anon" antigua,
  // guarda la publishable en el secreto MIS_FINANZAS_PUBLISHABLE_KEY.
  anonKey: Deno.env.get('MIS_FINANZAS_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '',
  zona: Deno.env.get('MIS_FINANZAS_ZONA') || 'America/Santiago',
});

Deno.serve(manejar);

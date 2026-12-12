-- Mis Finanzas: permiso para el conector MCP (Claude y Claude Duet).
-- Ejecútalo SOLO si Claude responde que "la conexión no tiene la doble autenticación".
-- Supabase → SQL Editor → New query → pega esto → Run.
--
-- Por qué es seguro: los tokens con "client_id" solo los entrega el servidor OAuth de Supabase después de que
-- la persona aprueba la conexión en la página de consentimiento de la app, y esa página exige haber entrado
-- con contraseña y el código de 6 dígitos. Cada persona sigue viendo solo lo suyo (user_id = auth.uid()).

drop policy if exists "solo lo propio y con 2FA" on public.items;

create policy "solo lo propio y con 2FA" on public.items for all to authenticated
  using (
    user_id = (select auth.uid())
    and ((select auth.jwt() ->> 'aal') = 'aal2' or (select auth.jwt() ->> 'client_id') is not null)
  )
  with check (
    user_id = (select auth.uid())
    and ((select auth.jwt() ->> 'aal') = 'aal2' or (select auth.jwt() ->> 'client_id') is not null)
  );

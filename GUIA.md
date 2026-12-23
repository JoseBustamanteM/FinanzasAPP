# Mis Finanzas: guía de instalación

Toma unos 20 minutos y es gratis. Conviene hacerlo desde un computador.

## Cómo funciona la seguridad

1. **Cuentas creadas solo por ti.** Nadie puede registrarse por su cuenta: tú creas a cada persona en Supabase.
2. **Doble autenticación obligatoria (2FA).** Además de la contraseña, se pide un código de 6 dígitos de una app de autenticación (Google Authenticator, Microsoft Authenticator, etc.). Se configura la primera vez que la persona entra.
3. **La base de datos exige el 2FA.** Las reglas de Supabase solo entregan datos a sesiones que pasaron el código. Aunque alguien robe una contraseña, sin el celular de esa persona no ve nada.
4. **Cada persona ve solo lo suyo.** Las reglas RLS separan los datos por usuario.
5. **Conexión cifrada** (HTTPS) y sin scripts de terceros: el navegador los bloquea. Las librerías (pdf.js para leer estados de cuenta y Tesseract para leer fotos) van alojadas junto a la app, y los PDF y las fotos se procesan en tu dispositivo sin enviarse a ningún servidor.
6. **Dispositivos compartidos.** "Cerrar sesión" borra los datos de ese dispositivo. Además, si entra otra persona, la app borra primero lo que había del usuario anterior.

> Nota: tú, como administrador del proyecto Supabase, podrías ver los datos desde el panel (no van cifrados con una clave personal). Cuida la contraseña de tu cuenta de Supabase y actívale también 2FA (en tu perfil de supabase.com).

---

## Paso 1: Crear la base de datos en Supabase

1. Entra a **supabase.com**, crea una cuenta y toca **New project**. Elige la región **South America (São Paulo)**.
2. Ve a **SQL Editor → New query**. Pega todo el contenido de `schema.sql` y toca **Run**. Debe aparecer "Success".
3. Ve a **Authentication → Sign In / Providers**:
   - Desactiva **Allow new users to sign up**.
   - En **Email**, desactiva **Confirm email**.
4. Ve a **Authentication → Multi-Factor** y revisa que **TOTP (App Authenticator)** esté habilitado. Viene activado por defecto.
5. Ve a **Project Settings → API Keys** y copia la **Project URL** y la **Publishable key** (`sb_publishable_…`). Pégalas en `config.js`.

## Paso 2: Publicar la app en GitHub Pages

1. Crea una cuenta en **github.com** y luego un repositorio **New repository**. Ponle un nombre (ej: `finanzas`) y márcalo **Public**. En el repositorio solo va el código, nunca los datos.
2. Toca **Add file → Upload files** y sube todos los archivos (con `config.js` ya editado).
3. Ve a **Settings → Pages**, elige Branch **main** y **/(root)**, y toca **Save**.
4. En 1 o 2 minutos, la app queda en `https://TU-USUARIO.github.io/finanzas/`

## Paso 3: Crear las cuentas

Para cada persona, incluido tú: en Supabase ve a **Authentication → Users → Add user → Create new user**. Pon su correo y una contraseña inicial, y marca **Auto Confirm User**.

Después le pasas el enlace de la app, su correo y su contraseña. Puede cambiar la contraseña dentro de la app, en Ajustes.

## Paso 4: Primer ingreso de cada persona

1. Instala en el celular **Google Authenticator** o **Microsoft Authenticator**.
2. Abre el enlace de la app e ingresa con el correo y la contraseña.
3. La app muestra la pantalla para activar la doble autenticación:
   - **Desde el computador:** escanea el código QR con la app de autenticación.
   - **Desde el mismo celular:** toca "Abrir en mi app de autenticación" o copia la clave y agrégala a mano.
4. Escribe el código de 6 dígitos y listo.

En los demás dispositivos, cada vez que la persona inicia sesión: correo, contraseña y el código de la app. La sesión queda abierta en ese dispositivo hasta que la cierre.

## Paso 5: Instalarla como app

- **Android (Chrome):** menú ⋮ → **Instalar app**.
- **iPhone (Safari):** Compartir → **Agregar a inicio**. Tiene que ser desde Safari.
- **Computador (Chrome o Edge):** ícono de instalar en la barra de direcciones, o simplemente guárdala en marcadores.

---

## Problemas comunes

- **Alguien cambió de celular y perdió la app de autenticación:** en Supabase, ve a Authentication → Users, abre a esa persona y elimina su factor MFA. La próxima vez que entre, la app le pide configurarlo de nuevo.
- **Olvidó la contraseña:** cámbiasela tú desde Authentication → Users.
- **Quitarle el acceso a alguien:** elimina su usuario en Authentication → Users. Eso borra también sus datos.

## Uso diario

- **+** registra un movimiento. Primero eliges qué quieres registrar: *Compra*, *Ingreso*, *Transferencia*, *Pago fijo* o *Deuda*. Después llenas los datos: en una compra, el *Medio de pago* y, si fue con tarjeta, las *Cuotas*. La tarjeta que más usas viene elegida. El pago de una tarjeta se registra con el botón *Pagar* de esa tarjeta, en *Pagos*.
- **Balance:** compara tus ingresos (más lo que te deben) con todo lo del mes. Si importaste el estado de cuenta de una tarjeta, esa tarjeta cuenta por su **total facturado**, igual que lo cobra el banco, incluido lo que quedó sin pagar de meses anteriores (aparece en la categoría *Saldo anterior y ajustes*). Si dejas algo sin pagar, vuelve a aparecer en el total del mes siguiente, porque el banco lo cobra de nuevo.
- **Movimientos:** muestra todo lo que cuenta en el mes y suma lo mismo que Inicio: lo que registraste día a día, las cuotas y fijos de tus tarjetas, los ajustes del estado de cuenta, los fijos que aún no pagas y lo que debes a otras personas. Las compras con crédito aparecen en el mes en que se cobran.
- **Registrar:** toca **+** y elige qué quieres anotar. Cada tipo tiene su color. Escribe el monto arriba, completa las filas y toca *Guardar*, que muestra el monto que se va a guardar. Para escribir una categoría que no aparece, toca *+ Nueva*. En un pago fijo que tiene fin, activa *Termina después de unas cuotas*.
- **Atajos:** se crean y editan en *Ajustes → Atajos*, y se usan desde Inicio. Lo que repites queda a un toque. Si el atajo tiene monto fijo, se registra al instante y se puede deshacer.
- **Pagos:** en *Tarjetas* ves cada tarjeta de crédito con sus cuotas, compras y cargos del mes; en *Fijos*, lo que pagas todos los meses sin tarjeta (arriendo, cuentas). Agrega cada pago fijo (en **+ → Pago fijo** o en *Pagos → Fijos*) con su día de vencimiento y, si tiene fin, sus cuotas. Las compras con débito siguen en *Movimientos*, donde puedes filtrar por medio de pago.
- **Ingreso fijo:** en **+ → Ingreso**, marca *Se repite todos los meses*. Tu sueldo cuenta solo desde ese mes, y los que ya habías registrado a mano se enlazan para no sumarlos dos veces. En *Pagos → Fijos* lo editas, o tocas *Recibir* cuando llega (por si un mes viene con otro monto).
- **Opciones de cada fila:** al tocar una compra, cuota, fijo, ingreso o deuda se abre una ventana con su detalle y lo que puedes hacer: dividir, editar, pagar, terminar o eliminar, según el caso.
- **Cambiar o terminar un fijo:** al editar un pago o ingreso fijo, el monto nuevo vale desde el mes que estás viendo; los meses pasados quedan igual. *Terminar desde…* lo saca de ese mes en adelante, y *Eliminar* lo quita de todos.
- **Compra en un mes ya importado:** si el estado de cuenta de ese mes ya está importado, manda el total del banco. La app te pregunta si la compra se cobra el mes siguiente.
- **Cambiar nombres:** la app muestra más cortos los nombres del banco (*MERCADOPAGO\*BETTERC* se ve *Betterc*). Puedes ponerle el que quieras a una compra, cuota o deuda: la app guarda el original y con ese la reconoce al importar, sin duplicarla.
- **Ordenar categorías:** en Inicio, toca una barra de *Gastos por categoría* para ver qué incluye y cambiar la categoría de cada gasto.
- **Compras en cuotas:** en **+ → Compra → Crédito** elige el número de cuotas (o escribe otro) y, si tiene interés, el valor de cada una. Queda en *Pagos → Tarjetas* y la cuota avanza sola cada mes.
- **Comprobante de la compra:** en **+ → Compra**, toca *Leer comprobante* y elige una captura del detalle del movimiento en la app del banco. La app lee el monto, la fecha y el comercio (y las cuotas, si el banco ya las muestra). La foto se lee en tu dispositivo y no se envía a ningún servidor. La primera vez descarga el lector (unos 6 MB). Usar el nombre del banco ayuda a que, al importar el estado de cuenta, la compra no se duplique.
- **Mes en que se paga:** en las compras con crédito, la app estima el mes según la fecha de facturación de tu último estado de cuenta importado. Puedes cambiarlo, y al importar el estado de cuenta se corrige.
- **Fijos de tarjeta:** suscripciones como YouTube pueden quedar como *Pago fijo* al importar, o con *Convertir en pago fijo* al abrir la compra.
- **Me deben:** toca una compra, cuota o pago fijo y elige *Dividir* para dividirlo con otra persona, por porcentaje o monto. En las cuotas y pagos eliges si es mes a mes o solo ese mes. Lo que te deben de los gastos de un mes suma a tu balance de ese mes, aunque aún no te paguen. Cuando te pague, toca *Me pagó*; ese pago no se vuelve a sumar. En cada mes ves qué está pendiente o atrasado; al tocar *Pagar* se crea el movimiento. Las cuotas avanzan solas cada mes, igual que en la facturación del banco. Para desmarcar algo pagado, toca *✓ Pagado* y luego *Quitar pagado*: vuelve a quedar pendiente. Si el pago de la tarjeta marcó cuotas solas, también se desmarcan.
- **Yo debo:** si le debes a alguien compras hechas con su tarjeta, en *Pagos → Yo debo* sube el PDF de su estado de cuenta (por ahora CMR Falabella o BCI), elige de quién es y marca tus líneas: completas, un porcentaje o un monto por cuota. Cada cuota cuenta como gasto tuyo en el mes en que se cobra, y avanza sola cada mes. Cuando le pagues, toca *Pagar*: ese pago baja la deuda y no se vuelve a contar como gasto. Si subes el estado de cuenta del mes siguiente, lo que ya registraste aparece marcado para no duplicarlo. Del PDF solo se guardan las líneas que marcas.
- **Agregar una deuda:** en **+ → Deuda**, o en *Pagos → Yo debo → + Nueva deuda*, eliges la persona, el concepto, el monto y, si quieres, en cuántas cuotas se lo pagas y desde qué mes. Aparece en *Yo debo* y cada cuota cuenta como gasto tuyo en su mes. Para corregirla o eliminarla, tócala.
- **Importar estado de cuenta:** en *Pagos → Tarjetas → Importar estado de cuenta*, sube el PDF de CMR Falabella o BCI, revisa cada línea y confirma. El estado de cuenta queda en el mes que elijas en la revisión; por defecto, el mes que tienes abierto. Al pagar el total de la tarjeta, sus cuotas del mes quedan pagadas; si pagas una parte, siguen pendientes. **No subas tus PDF al repositorio.**
- **Tarjeta de crédito:** agrega tus tarjetas en Ajustes (o al registrar una compra) y registra las compras con **+ → Compra → Crédito**, eligiendo la tarjeta. En Inicio ves cuánto debes en cada una. Las compras con crédito cuentan como gasto del mes en que se cobran (el de su estado de cuenta), no del día de compra. Cuando pagues el estado de cuenta, toca *Pagar* en esa tarjeta; ese pago no se cuenta dos veces. Cada fila de la tarjeta usa la misma palabra: *Pagar* mientras falta y *✓ Pagado* cuando ya está.
- **Bencina:** si anotas los litros y el kilometraje llenando el estanque completo, la app calcula el rendimiento en km/l.
- **Sin internet** también funciona: los cambios se sincronizan cuando vuelve la conexión.

## Actualizar la app

Si cambias algún archivo, súbelo de nuevo a GitHub y sube el número en `sw.js` (`finanzas-v3` → `finanzas-v4`). Así los dispositivos descargan la versión nueva.

---

## Conector MCP (Claude y Claude Duet)

Permite que Claude consulte y registre tus finanzas: "¿cuánto me queda este mes?", "¿qué me falta pagar?", "registra 12.990 en el supermercado con débito". Cada persona entra con su propia cuenta (contraseña y código de 6 dígitos) y solo ve lo suyo. Claude Duet usa los conectores de tu cuenta de Claude, así que al conectarlo en claude.ai también queda disponible ahí.

**Lo que puede hacer:** ver el resumen del mes, lo que falta pagar, los movimientos, lo que te deben y lo que debes; registrar gastos (con tarjeta y cuotas), ingresos, transferencias, pagos y deudas. No puede borrar nada.

### Una vez, el administrador

1. **Publica el conector en Supabase** (elige una forma):
   - **Desde GitHub (recomendado):** en Supabase, ve a tu perfil → **Access Tokens** y crea un token. En GitHub, en el repositorio, ve a **Settings → Secrets and variables → Actions**: agrega el secreto `SUPABASE_ACCESS_TOKEN` con ese token y la variable `SUPABASE_PROJECT_REF` con el código de tu proyecto (lo que va antes de `.supabase.co` en `config.js`). Luego ve a **Actions → Publicar conector MCP → Run workflow**. Desde ahí se vuelve a publicar solo cada vez que cambia.
   - **Desde tu computador:** en la carpeta del repositorio, ejecuta `npx supabase functions deploy mcp --project-ref TU-PROYECTO --no-verify-jwt`.
2. **Activa el inicio de sesión para conectores** en Supabase:
   - **Authentication → URL Configuration:** en *Site URL* pon `https://TU-USUARIO.github.io`.
   - **Authentication → OAuth Server:** actívalo, en *Authorization path* pon `/FinanzasAPP/oauth/consent/` (el nombre de tu repositorio) y activa **Allow Dynamic Client Registration**.
3. Si tu proyecto ya no tiene la llave "anon" antigua: en **Edge Functions → Secrets**, agrega `MIS_FINANZAS_PUBLISHABLE_KEY` con la llave `sb_publishable_…` de `config.js`.

### Cada persona

1. En **claude.ai → Configuración → Conectores → Agregar conector personalizado**, pon la dirección `https://TU-PROYECTO.supabase.co/functions/v1/mcp`.
2. Toca **Conectar**. Se abre Mis Finanzas: inicia sesión si te lo pide, revisa lo que Claude podrá hacer y toca **Permitir**.
3. Listo: pregúntale a Claude o a Claude Duet por tus finanzas. Antes de registrar algo, Claude te lo confirma.

Para quitar el acceso, desconecta Mis Finanzas en la configuración de conectores de Claude.

**Si Claude dice que "la conexión no tiene la doble autenticación":** el administrador ejecuta una vez `supabase/mcp.sql` en **Supabase → SQL Editor** (el archivo explica por qué es seguro).


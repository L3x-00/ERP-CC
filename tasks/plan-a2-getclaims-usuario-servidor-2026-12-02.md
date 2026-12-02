# Plan — A2: identificar la sesión con `getClaims` (2026-12-02)

## Nivel

**T3.** Toca la capa de autenticación: cambia cómo `obtenerUsuarioServidor`
valida la sesión que autoriza Server Actions y RSC, incluidos los que usan
`service_role` después de la guardia.

## Causa

`resolverUsuarioServidor` llama a `auth.getUser()` en cada petición. Es una de
las dos llamadas fijas a `/auth/v1/user` que la medición del 2026-11-30 encontró
en toda navegación (la otra era el middleware, ya resuelta en la tanda A). El
proyecto firma con **ES256**, así que la firma puede verificarse en el Worker con
`getClaims()` y el JWKS memorizado, sin consultar Auth.

## Alcance

1. Nuevo `src/nucleo/autenticacion/usuario-id-sesion.ts`:
   - `obtenerIdUsuarioSesion(auth, obtenerJwks)` devuelve el `sub` del JWT.
   - Con JWKS: `getClaims(undefined, { jwks })`; si no hay error, usa
     `claims.sub` (o `null` si el token no trae `sub`).
   - Sin sesión (`claims: null`, `error: null`): `null` sin petición extra.
   - Error, excepción o proyecto sin JWKS (local firma HS256): cae a
     `auth.getUser()`.
   - `getUser()` que lanza: `null` (fallo cerrado, nunca 500 por Auth).
2. `src/modulos/autenticacion/servicios/obtener-usuario-servidor.ts` usa ese
   identificador y mantiene igual el resto: fila de `usuarios` (con
   `activo`), permisos por rol y `cache()` por petición.
3. Comentario del middleware actualizado: ya no es cierto que el RSC «sigue
   consultando Auth» en todos los casos.
4. Pruebas unitarias de la nueva función (8 casos) y documentación.

## Lo que NO cambia

- `usuarios.activo` y el rol se leen de la base en cada petición: desactivar
  una cuenta o cambiar su rol sigue siendo inmediato.
- `obtenerUsuarioServidor` sigue siendo la guardia de toda Server Action y RSC;
  el middleware sigue decidiendo solo si hay sesión.
- El login con contraseña, el login por PIN y el piso no pasan por esta capa.
- El stack local (HS256) se comporta igual que antes: `getClaims` cae a
  `getUser`, así que el ahorro solo se ve en producción (ES256).

## Riesgo aceptado (decisión del PO, 2026-12-02)

Un token ya emitido que se revoca antes de vencer (sesión cerrada en otro
dispositivo, tokens invalidados tras cambio de contraseña) puede seguir
pasando la verificación hasta su vencimiento, **≤ 1 h**. La desactivación de la
cuenta y el cambio de rol no dependen del token: se leen de `usuarios` en cada
petición. Se documenta en `estado-actual` y `CUELLOS` §93.

## Verificación

- `tsc --noEmit`, ESLint del diff y escaneo de mojibake.
- Unitarias focales de `usuario-id-sesion` y `sesion-middleware`.
- Suite completa de Vitest.
- Integración con Supabase local: los flujos que mockean
  `obtenerUsuarioServidor` no cambian; los que usan sesión real ejercitan la
  caída a `getUser` (HS256).
- E2E por CI (login, piso y panel del operador).
- Sin migración.

## Rollback

Revertir el commit deja `obtenerUsuarioServidor` llamando a `auth.getUser()`.
No hay datos ni contrato que deshacer.

## Reconciliación adversarial (1 ciclo)

Revisor con contexto fresco sobre el plan y el código. Hallazgos:

- **«Bloqueador»: `getClaims` no consulta Auth, así que un usuario revocado
  conserva acceso.** Es exactamente el riesgo que el PO aceptó al aprobar A2
  (ventana ≤ 1 h para un token ya emitido). Se precisa en el código y en la
  documentación: desactivar la cuenta o cambiar el rol sigue siendo inmediato
  porque se lee `usuarios` en cada petición, y borrar la cuenta en Auth elimina
  el perfil en cascada (`usuarios.id → auth.users ON DELETE CASCADE`). Lo que
  no es inmediato es un cierre de sesión, un cambio de contraseña o un bloqueo
  en Auth hasta que vence el token.
- **«El fallback no cubre `error: null` con token no confiable».** No aplica:
  `getClaims` valida firma y `exp`; un token sin `sub` se rechaza con `null` sin
  consultar Auth (prueba incluida). El fallback solo debe correr cuando la
  verificación local no es posible.
- **JWKS memorizado 10 min.** Riesgo heredado de la tanda A: una clave retirada
  se sigue aceptando hasta ese margen. Se documenta como límite; cambiarlo
  afecta también al middleware y no forma parte de A2.
- **`getClaims` no renueva el token.** Incorrecto: llama a `getSession()`, que
  refresca un token vencido y escribe las cookies con el mismo adaptador que
  `getUser()`. Verificado en `@supabase/auth-js` (`GoTrueClient.getClaims`).
- **`aud`/`iss` no se validan.** La firma solo verifica contra el JWKS del
  proyecto configurado; un token de otro proyecto no tiene esa clave. No se
  añade una validación que la librería no expone.
- **Faltaban pruebas de la guardia.** Se añadió
  `tests/unitarias/obtener-usuario-servidor.test.ts`: sin identidad, cuenta
  inactiva, perfil borrado, error de lectura, admin y permiso desactivado.

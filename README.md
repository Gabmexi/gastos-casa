# Gastos de Casa

App web instalable (PWA) para los gastos compartidos de la familia: tarjetas con día de corte y pago, meses sin intereses, fondos (bolsa con aportaciones quincenales o reparto por porcentaje), pendientes de cobrar y gastos personales privados.

- Código: HTML + JS sin compilación. Firebase Auth (Google o correo) y Cloud Firestore.
- `config.js`: configuración pública del proyecto Firebase.
- `firestore.rules`: reglas de privacidad. Pegar en Firebase > Firestore Database > Reglas > Publicar.
- Publicación: GitHub Pages desde la rama `main` (raíz). Agregar el dominio `<usuario>.github.io` en Firebase > Authentication > Configuración > Dominios autorizados.

## Datos
- `hogares/{id}`: miembros (uids), nombres, fondos. Subcolecciones `gastos`, `tarjetas`, `aportaciones`, `estados`.
- `usuarios/{uid}`: hogar al que pertenece. Subcolección `gastos` con los gastos personales (solo el dueño los lee).

# Gastos de Casa

App web instalable (PWA) para llevar los gastos de la familia desde el celular: tarjetas con día de corte y pago, meses sin intereses y diferidos, fondos (bolsa con aportaciones o reparto por porcentaje), pendientes de cobrar y gastos personales.

**Úsala:** https://gabmexi.github.io/gastos-casa/ (en el celular: menú del navegador > "Agregar a pantalla de inicio").

- **Sin cuentas ni servidor.** Los datos se guardan solo en tu celular (localStorage) y funcionan sin señal. Nadie más, ni el autor de la app, puede verlos.
- **Respaldo:** botón Respaldar (genera un archivo para guardar en Drive o Archivos) y Restaurar. Si borras los datos del navegador o cambias de celular sin respaldo, se pierden.
- **Enviar balance:** eliges a quién, periodo (todo, un corte, un rango), fondos y gastos uno por uno; vista previa editable y envío por WhatsApp. Nunca incluye gastos personales.
- Restaura solo respaldos tuyos o de alguien de confianza.

## Desarrollo

HTML + JS sin compilación ni dependencias. Publicada con GitHub Pages desde `main` (raíz). No subas respaldos (`*.json` con datos) al repositorio; el `.gitignore` los excluye.

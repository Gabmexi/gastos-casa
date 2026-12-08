// Aviso "Instala la app": botón nativo (Chrome/Edge/Android), instrucciones en iPhone y aviso si se abrió dentro de otra app
const KEY = 'gastos-instalar-cerrado';
const DIAS = 7;
const ua = navigator.userAgent || '';
const instalada = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
const esIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const esAndroid = /Android/i.test(ua);
const dentroDeApp = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|WhatsApp|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|; wv\)/i.test(ua);
const cerrado = () => { const t = +localStorage.getItem(KEY) || 0; return Date.now() - t < DIAS * 864e5; };

const ICON_SHARE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/></svg>';

let promptEvt = null;
let box = null;

function quitar() { if (box) { box.remove(); box = null; } }

function mostrar(html, conBoton) {
  if (instalada() || cerrado()) return;
  quitar();
  box = document.createElement('div');
  box.className = 'install-banner';
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'Instalar la app');
  box.innerHTML =
    '<img src="icon-192.png" alt="" width="40" height="40">' +
    '<div class="ib-txt"><strong>Instala la app aquí</strong><div class="sub">' + html + '</div></div>' +
    '<div class="ib-act">' + (conBoton ? '<button type="button" class="primary small" data-ib="ok">Instalar</button>' : '') +
    '<button type="button" class="ib-x" data-ib="x" aria-label="Cerrar aviso">✕</button></div>';
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-ib]'); if (!b) return;
    if (b.dataset.ib === 'x') { localStorage.setItem(KEY, String(Date.now())); quitar(); return; }
    if (b.dataset.ib === 'copiar') {
      try { await navigator.clipboard.writeText(location.href); b.textContent = '¡Copiado!'; } catch (_) { b.textContent = location.href; }
      return;
    }
    if (b.dataset.ib === 'ok' && promptEvt) {
      promptEvt.prompt();
      const r = await promptEvt.userChoice.catch(() => null);
      promptEvt = null;
      if (r && r.outcome === 'accepted') quitar();
    }
  });
  const app = document.getElementById('app');
  app.insertBefore(box, app.firstChild);
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  promptEvt = e;
  mostrar('Ábrela desde tu pantalla de inicio como cualquier app, sin buscar el enlace.', true);
});
window.addEventListener('appinstalled', () => { promptEvt = null; quitar(); });

if (!instalada()) {
  if (dentroDeApp) {
    mostrar('Estás viendo la app dentro de otra aplicación (WhatsApp, Facebook…). Toca el menú <b>⋮</b> o <b>•••</b> y elige <b>Abrir en ' + (esIOS ? 'Safari' : 'Chrome') + '</b> (o "Abrir en el navegador"). Desde ahí podrás instalarla. ' +
      '<button type="button" class="small" data-ib="copiar" style="margin-top:6px">Copiar enlace</button>', false);
  } else if (esIOS) {
    mostrar('Toca el botón <b>Compartir</b> ' + ICON_SHARE + ' de ' + (/CriOS|FxiOS|EdgiOS/.test(ua) ? 'tu navegador' : 'Safari') + ' y luego <b>Agregar a inicio</b>.', false);
  } else if (esAndroid) {
    // Si el navegador no ofrece el botón directo en unos segundos, damos las instrucciones manuales
    setTimeout(() => {
      if (promptEvt || box) return;
      mostrar('Toca el menú <b>⋮</b> del navegador y elige <b>Instalar app</b> o <b>Agregar a la pantalla principal</b>. Si no aparece, abre este enlace en <b>Chrome</b>.', false);
    }, 4000);
  }
}

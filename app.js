import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, updateProfile } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, updateDoc, deleteDoc, getDoc,
  collection, onSnapshot, arrayUnion } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
auth.languageCode = 'es';
const fs = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

// ---------- utilidades ----------
const $ = (s,el=document)=>el.querySelector(s);
const fmt = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
const money = n => fmt.format(Math.round((n||0)*100)/100);
const esc = s => String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2,'0');
const ymd = d => d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse = s => { const [y,m,d]=String(s).split('-').map(Number); return new Date(y,(m||1)-1,d||1); };
const dim = (y,m) => new Date(y,m+1,0).getDate();
const mk = (y,m,day) => { const t=new Date(y,m,1); const yy=t.getFullYear(), mm=t.getMonth(); return new Date(yy,mm,Math.min(day,dim(yy,mm))); };
const hoy = () => { const d=new Date(); return new Date(d.getFullYear(),d.getMonth(),d.getDate()); };
const fd = (d,opt) => (typeof d==='string'?parse(d):d).toLocaleDateString('es-MX',opt||{day:'numeric',month:'short'});
const fdl = d => fd(d,{day:'numeric',month:'short',year:'numeric'});
const r2 = n => Math.round(n*100)/100;

// corte que le toca a una compra y fecha de pago de ese corte
function corteDe(fecha, t){ const d=parse(fecha); let c=mk(d.getFullYear(),d.getMonth(),+t.diaCorte); if(d>c) c=mk(d.getFullYear(),d.getMonth()+1,+t.diaCorte); return c; }
function pagoDe(corte, t){ let p=mk(corte.getFullYear(),corte.getMonth(),+t.diaPago); if(p<=corte) p=mk(corte.getFullYear(),corte.getMonth()+1,+t.diaPago); return p; }
// cargos de un gasto con tarjeta (1 o varias mensualidades MSI)
function cargos(g, t){
  if(!t || g.metodo!=='tarjeta') return [];
  const n=Math.max(1,+g.msi||1), c0=corteDe(g.fecha,t), base=Math.floor(g.monto/n*100)/100, out=[];
  for(let k=0;k<n;k++){
    const c=mk(c0.getFullYear(),c0.getMonth()+k,+t.diaCorte), p=pagoDe(c,t);
    const monto = k===n-1 ? r2(g.monto-base*(n-1)) : base;
    out.push({k:k+1,n,corte:c,pago:p,monto,gasto:g,tarjeta:t});
  }
  return out;
}

// ---------- estado ----------
const S = { hogar:null, hogarId:null, tarjetas:[], gastos:[], aport:[], estados:{}, priv:[], perfil:null, uid:null, yo:null, tab:'resumen', filtro:'todos', loaded:{}, visto:0 };

const DEFAULT_FONDOS = [
  {key:'casa',nombre:'Gasto de casa',tipo:'bolsa',quincenal:{},reparto:{}},
  {key:'ninos',nombre:'Niños',tipo:'bolsa',quincenal:{},reparto:{}},
  {key:'basquet',nombre:'Básquetbol',tipo:'reparto',quincenal:{},reparto:{}}
];
const cfg = () => { const h=S.hogar||{miembros:[],nombres:{},fondos:DEFAULT_FONDOS}; return { miembros:(h.miembros||[]).map(u=>({key:u,nombre:(h.nombres||{})[u]||'Sin nombre'})), fondos:h.fondos||[] }; };
// porcentaje de cada quien en un fondo de reparto; si falta alguien, se reparte lo que queda en partes iguales
function share(f,k){ const r=f.reparto||{}, ms=cfg().miembros.map(m=>m.key); if(r[k]!=null&&r[k]!=='') return +r[k]; const def=ms.filter(x=>r[x]!=null&&r[x]!==''); const rest=Math.max(0,100-def.reduce((s,x)=>s+(+r[x]||0),0)); const miss=ms.length-def.length; return miss?rest/miss:0; }
const miembro = k => (cfg().miembros.find(m=>m.key===k)||{nombre:'…'}).nombre;
const fondo = k => k==='personal' ? {key:'personal',nombre:'Personal',tipo:'personal'} : (cfg().fondos.find(f=>f.key===k)||{key:k,nombre:k||'Sin fondo',tipo:'reparto',reparto:{}});
const tarjeta = id => S.tarjetas.find(t=>t.id===id);
const todosGastos = () => S.gastos.concat(S.priv);

// ---------- cálculos ----------
// Qué se debe por cada gasto pendiente de cobrar
function deudasDe(g){
  if(g.fondo==='personal' || g.metodo==='fondo' || g.cobro!=='pendiente') return [];
  const f=fondo(g.fondo);
  if(f.tipo==='bolsa') return [{de:'fondo:'+f.key, a:g.pago, monto:+g.monto, g}];
  const out=[];
  cfg().miembros.forEach(m=>{ if(m.key!==g.pago){ const p=share(f,m.key); if(p>0) out.push({de:m.key,a:g.pago,monto:r2(g.monto*p/100),g}); }});
  return out;
}
function pendientes(){ return S.gastos.flatMap(deudasDe); }
function saldoFondo(f){
  const ap=S.aport.filter(a=>a.fondo===f.key).reduce((s,a)=>s+(+a.monto||0),0);
  const usados=S.gastos.filter(g=>g.fondo===f.key && (g.metodo==='fondo' || g.cobro==='cobrado')).reduce((s,g)=>s+(+g.monto||0),0);
  const pend=S.gastos.filter(g=>g.fondo===f.key && g.metodo!=='fondo' && g.cobro==='pendiente').reduce((s,g)=>s+(+g.monto||0),0);
  return {ap, usados, saldo:ap-usados, pend, libre:ap-usados-pend};
}
function todosCargos(){ return todosGastos().flatMap(g=>cargos(g,tarjeta(g.tarjeta))); }
const estKey = (tid,p) => tid+'_'+ymd(p);
function estadosCuenta(){
  const map={};
  todosCargos().forEach(c=>{ const k=estKey(c.tarjeta.id,c.pago); (map[k]=map[k]||{key:k,tarjeta:c.tarjeta,pago:c.pago,corte:c.corte,total:0,items:[]}); map[k].total=r2(map[k].total+c.monto); map[k].items.push(c); });
  return Object.values(map).sort((a,b)=>a.pago-b.pago);
}
const pagado = ec => !!(S.estados[ec.key] && S.estados[ec.key].pagado);
function deudaMSI(g){
  const t=tarjeta(g.tarjeta); if(!t||!(+g.msi>1)) return null;
  const cs=cargos(g,t); const rest=cs.filter(c=>!pagado({key:estKey(t.id,c.pago)}) && c.pago>=hoy());
  return {restante:r2(rest.reduce((s,c)=>s+c.monto,0)), faltan:rest.length, n:cs.length, mensual:cs[0].monto, prox:rest[0]};
}

// ---------- render ----------
const view = $('#view');
function render(){
  document.querySelectorAll('nav.tabs button').forEach(b=>b.setAttribute('aria-current', b.dataset.tab===S.tab?'page':'false'));
  $('#whoLine').textContent = 'Hola, '+miembro(S.yo)+(cfg().miembros.length<2?' · invita a tu pareja en Fondos':'');
  const nuevos=nuevosGastos().length; $('#newBadge').innerHTML = nuevos?'<span class="badge">'+nuevos+'</span>':'';
  let h='';
  if(!S.loaded.gastos){ h='<div class="notice n-info">Cargando tus datos…</div>'; }
  else if(S.tab==='resumen') h=vResumen();
  else if(S.tab==='gastos') h=vGastos();
  else if(S.tab==='tarjetas') h=vTarjetas();
  else h=vFondos();
  if(S.offline) h='<div class="notice n-warn">Sin conexión. Lo que ves puede no estar al día; los cambios se guardan al volver la señal.</div>'+h;
  view.innerHTML = '<div class="wrap" style="padding:0">'+h+'</div>';
  bindView();
}

function filaGasto(g){
  const f=fondo(g.fondo), t=tarjeta(g.tarjeta);
  let met = g.metodo==='tarjeta' ? (t?esc(t.nombre):'Tarjeta') : g.metodo==='fondo' ? 'Dinero del fondo' : 'Su dinero';
  if(+g.msi>1) met+=' · '+g.msi+' MSI';
  let estado='';
  if(g.fondo==='personal') estado='<span class="pill p-priv">Privado</span>';
  else if(g.cobro==='pendiente' && g.metodo!=='fondo') estado='<span class="pill p-warn">Por cobrar</span>';
  else if(g.cobro==='cobrado') estado='<span class="pill p-ok">Cobrado</span>';
  if(esNuevo(g)) estado+=' <span class="pill p-acc">Nuevo</span>';
  return '<div class="row" data-gasto="'+esc(g.id)+'" data-priv="'+(g._priv?1:0)+'" role="button" tabindex="0">'+
    '<div class="main"><div class="t">'+esc(g.concepto||'Gasto')+(g.lugar?' <span class="sub">· '+esc(g.lugar)+'</span>':'')+'</div>'+
    '<div class="m"><span>'+fd(g.fecha)+'</span><span>'+esc(f.nombre)+'</span><span>Pagó '+esc(miembro(g.pago))+'</span><span>'+met+'</span>'+estado+'</div></div>'+
    '<div class="amt">'+money(g.monto)+'</div></div>';
}

function resumenDeudas(){
  // agrupa: quién cobra a quién
  const agg={};
  pendientes().forEach(d=>{ const k=d.de+'>'+d.a; agg[k]=agg[k]||{de:d.de,a:d.a,monto:0,items:[]}; agg[k].monto=r2(agg[k].monto+d.monto); agg[k].items.push(d); });
  // neteo entre personas
  const ks=Object.keys(agg);
  ks.forEach(k=>{ const x=agg[k]; if(!x||x.de.startsWith('fondo:')) return; const inv=agg[x.a+'>'+x.de]; if(inv&&inv.monto>0&&x.monto>0){ const m=Math.min(inv.monto,x.monto); inv.monto=r2(inv.monto-m); x.monto=r2(x.monto-m); }});
  return Object.values(agg).filter(x=>x.monto>0.004);
}
const nomDe = de => de.startsWith('fondo:') ? 'fondo '+fondo(de.slice(6)).nombre : miembro(de);

function vResumen(){
  const today=hoy();
  const deu=resumenDeudas();
  const ecs=estadosCuenta().filter(e=>!pagado(e) && e.pago>=new Date(today.getFullYear(),today.getMonth(),today.getDate()-3));
  const prox=ecs.slice(0,6);
  const totalPend=deu.reduce((s,d)=>s+d.monto,0);
  const msi=todosGastos().map(g=>({g,d:deudaMSI(g)})).filter(x=>x.d&&x.d.restante>0);
  const totalMsi=msi.reduce((s,x)=>s+x.d.restante,0);
  const mes=today.getMonth(), anio=today.getFullYear();
  const delMes=S.gastos.filter(g=>{const d=parse(g.fecha);return d.getMonth()===mes&&d.getFullYear()===anio;});
  const porFondo={}; delMes.forEach(g=>porFondo[g.fondo]=(porFondo[g.fondo]||0)+(+g.monto||0));
  const totMes=delMes.reduce((s,g)=>s+(+g.monto||0),0);
  let h='';
  h+='<section class="section"><div class="sec-head"><h2>Pendiente de cobrar</h2><span class="sub num">'+money(totalPend)+'</span></div><div class="list">';
  if(!deu.length) h+='<div class="empty">Nadie le debe a nadie. Cuando alguien pague un gasto compartido con su dinero o su tarjeta, aparecerá aquí.</div>';
  deu.forEach(d=>{
    h+='<div class="row"><div class="main"><div class="t">'+esc(miembro(d.a))+' cobra a '+esc(nomDe(d.de))+'</div><div class="m">'+d.items.map(i=>esc(i.g.concepto)+' '+money(i.monto)).join(' · ')+'</div></div><div class="amt" style="color:var(--warn)">'+money(d.monto)+'</div></div>';
  });
  h+='</div>'+(deu.length?'<div class="sub">Abre un gasto en la pestaña Gastos y márcalo como cobrado cuando te paguen.</div>':'')+'</section>';

  h+='<section class="section"><div class="sec-head"><h2>Próximos pagos de tarjeta</h2></div><div class="list">';
  if(!prox.length) h+='<div class="empty">Sin pagos próximos. Registra una tarjeta y paga con ella para ver aquí cuánto y cuándo pagar.</div>';
  prox.forEach(e=>{
    const dias=Math.round((e.pago-today)/864e5);
    const pill = dias<0?'<span class="pill p-warn">Vencido hace '+(-dias)+' d</span>': dias<=5?'<span class="pill p-warn">En '+dias+' d</span>':'<span class="pill p-mute">En '+dias+' d</span>';
    h+='<div class="row"><div class="main"><div class="t">'+esc(e.tarjeta.nombre)+'</div><div class="m"><span>Paga '+fdl(e.pago)+'</span><span>corte '+fd(e.corte)+'</span>'+pill+'</div></div><div class="amt">'+money(e.total)+'</div></div>';
  });
  h+='</div></section>';

  h+='<section class="section"><div class="sec-head"><h2>Meses sin intereses</h2><span class="sub num">Deuda '+money(totalMsi)+'</span></div><div class="list">';
  if(!msi.length) h+='<div class="empty">No hay compras a MSI. Al registrar un gasto con tarjeta elige 3, 6, 9, 12 o 18 meses.</div>';
  msi.forEach(({g,d})=>{
    const pct=Math.round((d.n-d.faltan)/d.n*100);
    h+='<div class="row"><div class="main"><div class="t">'+esc(g.concepto)+(g._priv?' <span class="pill p-priv">Privado</span>':'')+'</div><div class="m"><span>'+money(d.mensual)+'/mes</span><span>faltan '+d.faltan+' de '+d.n+'</span>'+(d.prox?'<span>próx. '+fd(d.prox.pago)+'</span>':'')+'</div><div class="bar" style="margin-top:6px"><i style="width:'+pct+'%"></i></div></div><div class="amt">'+money(d.restante)+'</div></div>';
  });
  h+='</div></section>';

  h+='<section class="section"><div class="sec-head"><h2>Este mes</h2><span class="sub num">'+money(totMes)+'</span></div><div class="card">';
  const fks=Object.keys(porFondo);
  if(!fks.length) h+='<div class="sub">Sin gastos compartidos este mes.</div>';
  fks.sort((a,b)=>porFondo[b]-porFondo[a]).forEach(k=>{ h+='<div class="kv"><span>'+esc(fondo(k).nombre)+'</span><span>'+money(porFondo[k])+'</span></div>'; });
  const mis=S.priv.filter(g=>{const d=parse(g.fecha);return d.getMonth()===mes&&d.getFullYear()===anio;}).reduce((s,g)=>s+(+g.monto||0),0);
  if(S.priv.length) h+='<div class="kv" style="color:var(--priv)"><span>Mis gastos personales (solo tú los ves)</span><span>'+money(mis)+'</span></div>';
  h+='</div></section>';
  return h;
}

function vGastos(){
  const fl=S.filtro;
  let gs=todosGastos();
  if(fl==='cobrar') gs=gs.filter(g=>g.cobro==='pendiente'&&g.metodo!=='fondo'&&g.fondo!=='personal');
  else if(fl==='personal') gs=gs.filter(g=>g._priv);
  else if(fl!=='todos') gs=gs.filter(g=>g.fondo===fl);
  gs.sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||'')||(b.creado||0)-(a.creado||0));
  const opts=[['todos','Todos'],['cobrar','Por cobrar']].concat(cfg().fondos.map(f=>[f.key,f.nombre])).concat([['personal','Personal']]);
  let h='<section class="section"><div class="sec-head"><h2>Gastos</h2><span class="sub num">'+gs.length+' · '+money(gs.reduce((s,g)=>s+(+g.monto||0),0))+'</span></div>';
  h+='<div class="chips">'+opts.map(o=>'<button type="button" class="chip" data-filtro="'+esc(o[0])+'" aria-pressed="'+(fl===o[0])+'">'+esc(o[1])+'</button>').join('')+'</div>';
  h+='<div class="list">'+(gs.length?gs.map(filaGasto).join(''):'<div class="empty">No hay gastos aquí. Toca + para registrar el primero.</div>')+'</div>';
  h+='<div class="sub">Los gastos con fondo “Personal” se guardan aparte: solo los ve quien los registró.</div></section>';
  return h;
}

function vTarjetas(){
  const today=hoy();
  let h='<section class="section"><div class="sec-head"><h2>Tarjetas</h2><button type="button" class="small" id="addTarjeta">+ Tarjeta</button></div>';
  if(!S.tarjetas.length) h+='<div class="list"><div class="empty">Agrega tus tarjetas con su día de corte y de pago. Después, cada compra se asigna sola a su corte.</div></div>';
  const ecsAll=estadosCuenta();
  S.tarjetas.slice().sort((a,b)=>(a.nombre||'').localeCompare(b.nombre||'')).forEach(t=>{
    const c=corteDe(ymd(today),t), p=pagoDe(c,t);
    const ecs=ecsAll.filter(e=>e.tarjeta.id===t.id && (e.pago>=new Date(today.getFullYear(),today.getMonth()-1,1)));
    const msiRest=todosGastos().filter(g=>g.tarjeta===t.id).map(deudaMSI).filter(Boolean).reduce((s,d)=>s+d.restante,0);
    h+='<div class="card section" style="gap:8px"><div class="sec-head"><div><h2>'+esc(t.nombre)+'</h2><div class="sub">Titular '+esc(miembro(t.titular))+' · corta el '+t.diaCorte+' · paga el '+t.diaPago+'</div></div><button type="button" class="small" data-edit-tarjeta="'+esc(t.id)+'">Editar</button></div>';
    h+='<div class="hint">Lo que compres hoy entra al corte del <b>'+fd(c)+'</b> y se paga el <b>'+fdl(p)+'</b>.</div>';
    if(msiRest>0) h+='<div class="kv"><span>Deuda a MSI restante</span><span>'+money(msiRest)+'</span></div>';
    if(!ecs.length) h+='<div class="sub">Sin cargos registrados.</div>';
    ecs.slice(0,5).forEach(e=>{
      const pg=pagado(e);
      h+='<div class="row"><div class="main"><div class="t">Pago '+fdl(e.pago)+'</div><div class="m"><span>corte '+fd(e.corte)+'</span><span>'+e.items.length+' cargo'+(e.items.length>1?'s':'')+'</span>'+(pg?'<span class="pill p-ok">Pagado</span>':'')+'</div><div class="m">'+e.items.slice(0,4).map(i=>esc(i.gasto.concepto)+(i.n>1?' ('+i.k+'/'+i.n+')':'')).join(' · ')+(e.items.length>4?' …':'')+'</div></div><div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><div class="amt">'+money(e.total)+'</div><button type="button" class="small" data-pagar="'+esc(e.key)+'">'+(pg?'Desmarcar':'Marcar pagado')+'</button></div></div>';
    });
    h+='</div>';
  });
  h+='</section>';
  return h;
}

function vFondos(){
  let h='<section class="section"><div class="sec-head"><h2>Fondos</h2><button type="button" class="small" id="addFondo">+ Fondo</button></div>';
  cfg().fondos.forEach(f=>{
    h+='<div class="card section" style="gap:8px"><div class="sec-head"><div><h2>'+esc(f.nombre)+'</h2><div class="sub">'+(f.tipo==='bolsa'?'Bolsa con aportaciones':'Reparto: '+cfg().miembros.map(m=>esc(m.nombre)+' '+Math.round(share(f,m.key))+'%').join(' · '))+'</div></div><button type="button" class="small" data-edit-fondo="'+esc(f.key)+'">Editar</button></div>';
    if(f.tipo==='bolsa'){
      const s=saldoFondo(f);
      h+='<div class="big" style="color:'+(s.libre<0?'var(--bad)':'var(--ink)')+'">'+money(s.libre)+'</div><div class="sub">Disponible después de reembolsar lo pendiente</div>';
      h+='<div class="kv"><span>Aportado</span><span>'+money(s.ap)+'</span></div><div class="kv"><span>Gastado o reembolsado</span><span>'+money(s.usados)+'</span></div><div class="kv"><span>Por reembolsar</span><span style="color:var(--warn)">'+money(s.pend)+'</span></div>';
      const q=f.quincenal||{}; const qt=cfg().miembros.map(m=>esc(m.nombre)+' '+money(q[m.key]||0)).join(' · ');
      h+='<div class="sub">Quincena: '+qt+'</div><div class="chips"><button type="button" class="small primary" data-quincena="'+esc(f.key)+'">Registrar quincena</button><button type="button" class="small" data-aporte="'+esc(f.key)+'">Otra aportación</button></div>';
      const ap=S.aport.filter(a=>a.fondo===f.key).sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||'')).slice(0,4);
      if(ap.length) h+='<div class="sub">Últimas: '+ap.map(a=>fd(a.fecha)+' '+esc(miembro(a.miembro))+' '+money(a.monto)).join(' · ')+'</div>';
    } else {
      const mesG=S.gastos.filter(g=>g.fondo===f.key).reduce((s,g)=>s+(+g.monto||0),0);
      h+='<div class="kv"><span>Total registrado</span><span>'+money(mesG)+'</span></div>';
    }
    h+='</div>';
  });
  h+='<div class="card"><h2>Personal</h2><div class="sub">Gastos privados de cada quien. No entran al balance ni los ve la otra persona.</div></div>';
  h+='<div class="card section" style="gap:8px"><h2>Personas del hogar</h2>'+cfg().miembros.map(m=>'<div class="kv"><span>'+esc(m.nombre)+(m.key===S.uid?' (tú)':'')+'</span><button type="button" class="small" data-edit-miembro="'+esc(m.key)+'">Renombrar</button></div>').join('')+
    '<div class="sub">Para invitar a tu pareja, mándale este enlace. Entra con su cuenta de Google y queda unida a este hogar.</div><div class="chips"><button type="button" class="small primary" id="invCopy">Copiar invitación</button><a class="btn small" target="_blank" rel="noopener" href="https://wa.me/?text='+encodeURIComponent('Únete a nuestros Gastos de Casa: '+linkInvitacion())+'">Mandar por WhatsApp</a></div></div>';
  h+='<div class="card section" style="gap:8px"><h2>Tu cuenta</h2><div class="sub">'+esc(S.email||'')+'</div><div><button type="button" class="small" id="logout">Cerrar sesión</button></div></div>';
  h+='</section>';
  return h;
}

function bindView(){
  const ic=$('#invCopy',view); if(ic) ic.onclick=()=>{ const l=linkInvitacion(); navigator.clipboard.writeText(l).then(()=>toast('Invitación copiada')).catch(()=>toast(l)); };
  const lo=$('#logout',view); if(lo) lo.onclick=()=>signOut(auth).then(()=>location.reload());
  view.querySelectorAll('[data-filtro]').forEach(b=>b.onclick=()=>{S.filtro=b.dataset.filtro;render();});
  view.querySelectorAll('[data-gasto]').forEach(r=>{ const open=()=>{ const g=(r.dataset.priv==='1'?S.priv:S.gastos).find(x=>x.id===r.dataset.gasto); if(g) formGasto(g); }; r.onclick=open; r.onkeydown=e=>{if(e.key==='Enter')open();}; });
  const at=$('#addTarjeta',view); if(at) at.onclick=()=>formTarjeta();
  view.querySelectorAll('[data-edit-tarjeta]').forEach(b=>b.onclick=()=>formTarjeta(tarjeta(b.dataset.editTarjeta)));
  view.querySelectorAll('[data-pagar]').forEach(b=>b.onclick=()=>togglePagado(b.dataset.pagar));
  view.querySelectorAll('[data-quincena]').forEach(b=>b.onclick=()=>registrarQuincena(b.dataset.quincena));
  view.querySelectorAll('[data-aporte]').forEach(b=>b.onclick=()=>formAporte(b.dataset.aporte));
  view.querySelectorAll('[data-edit-fondo]').forEach(b=>b.onclick=()=>formFondo(cfg().fondos.find(f=>f.key===b.dataset.editFondo)));
  const af=$('#addFondo',view); if(af) af.onclick=()=>formFondo();
  view.querySelectorAll('[data-edit-miembro]').forEach(b=>b.onclick=()=>formMiembro(b.dataset.editMiembro));
}

// ---------- hojas (formularios) ----------
let sheetEl=null;
function openSheet(html, onMount){
  closeSheet();
  sheetEl=document.createElement('div'); sheetEl.className='sheet-bg';
  sheetEl.innerHTML='<div class="sheet" role="dialog" aria-modal="true">'+html+'</div>';
  sheetEl.addEventListener('click',e=>{ if(e.target===sheetEl) closeSheet(); });
  document.body.appendChild(sheetEl);
  onMount && onMount($('.sheet',sheetEl));
  const first=sheetEl.querySelector('input,select'); if(first) first.focus({preventScroll:true});
}
function closeSheet(){ if(sheetEl){ sheetEl.remove(); sheetEl=null; } }
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeSheet(); });
function toast(msg){ const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(),2200); }
const optM = sel => cfg().miembros.map(m=>'<option value="'+esc(m.key)+'"'+(m.key===sel?' selected':'')+'>'+esc(m.nombre)+'</option>').join('');

function formGasto(g){
  const nuevo=!g; g=g||{fecha:ymd(hoy()),monto:'',concepto:'',lugar:'',fondo:'casa',pago:S.yo||cfg().miembros[0].key,metodo:'efectivo',tarjeta:'',msi:1,cobro:'pendiente'};
  const fopts=cfg().fondos.map(f=>'<option value="'+esc(f.key)+'"'+(g.fondo===f.key?' selected':'')+'>'+esc(f.nombre)+'</option>').join('')+'<option value="personal"'+(g.fondo==='personal'?' selected':'')+'>Personal (privado)</option>';
  const topts='<option value="">Elige tarjeta</option>'+S.tarjetas.map(t=>'<option value="'+esc(t.id)+'"'+(g.tarjeta===t.id?' selected':'')+'>'+esc(t.nombre)+' ('+esc(miembro(t.titular))+')</option>').join('');
  openSheet(
    '<div class="sec-head"><h2>'+(nuevo?'Nuevo gasto':'Editar gasto')+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="grid2"><div class="field"><label for="g-monto">Monto (MXN)</label><input id="g-monto" type="number" inputmode="decimal" step="0.01" min="0" value="'+esc(g.monto)+'" placeholder="0.00"></div>'+
    '<div class="field"><label for="g-fecha">Fecha</label><input id="g-fecha" type="date" value="'+esc(g.fecha)+'"></div></div>'+
    '<div class="field"><label for="g-concepto">Concepto</label><input id="g-concepto" value="'+esc(g.concepto)+'" placeholder="Ej. despensa, gasolina, uniforme"></div>'+
    '<div class="field"><label for="g-lugar">Lugar (opcional)</label><input id="g-lugar" value="'+esc(g.lugar||'')+'" placeholder="Ej. Costco"></div>'+
    '<div class="grid2"><div class="field"><label for="g-fondo">¿De qué gasto es?</label><select id="g-fondo">'+fopts+'</select></div>'+
    '<div class="field"><label for="g-pago">¿Quién pagó?</label><select id="g-pago">'+optM(g.pago)+'</select></div></div>'+
    '<div class="field"><label for="g-metodo">¿Con qué pagó?</label><select id="g-metodo"><option value="efectivo">Su dinero (efectivo o débito)</option><option value="tarjeta">Tarjeta de crédito</option><option value="fondo">Dinero del fondo</option></select></div>'+
    '<div class="grid2" id="g-tbox"><div class="field"><label for="g-tarjeta">Tarjeta</label><select id="g-tarjeta">'+topts+'</select></div>'+
    '<div class="field"><label for="g-msi">Meses sin intereses</label><select id="g-msi">'+[1,3,6,9,12,18,24].map(n=>'<option value="'+n+'"'+(+g.msi===n?' selected':'')+'>'+(n===1?'Una sola exhibición':n+' MSI')+'</option>').join('')+'</select></div></div>'+
    '<div class="field" id="g-cbox"><label for="g-cobro">Cobro</label><select id="g-cobro"><option value="pendiente">Pendiente de cobrar</option><option value="cobrado">Ya se cobró</option><option value="na">No hay que cobrar</option></select></div>'+
    '<div class="hint" id="g-hint"></div>'+
    '<div class="chips" style="justify-content:space-between"><div class="chips">'+(nuevo?'':'<button type="button" class="danger" id="g-del">Borrar</button>')+'</div><button type="button" class="primary" id="g-save">Guardar</button></div>',
    sh=>{
      $('#g-metodo',sh).value=g.metodo||'efectivo'; $('#g-cobro',sh).value=g.cobro||'pendiente';
      const upd=()=>{
        const met=$('#g-metodo',sh).value, fk=$('#g-fondo',sh).value, tid=$('#g-tarjeta',sh).value;
        $('#g-tbox',sh).hidden = met!=='tarjeta';
        $('#g-cbox',sh).hidden = met==='fondo' || fk==='personal';
        const t=tarjeta(tid), m=+$('#g-monto',sh).value||0, fe=$('#g-fecha',sh).value, n=+$('#g-msi',sh).value||1;
        let txt='';
        if(fk==='personal') txt='Privado: solo lo verás tú y no entra al balance.';
        else { const f=fondo(fk), pg=$('#g-pago',sh).value;
          if(met==='fondo') txt='Se descuenta directo del fondo '+f.nombre+'. Nadie tiene que cobrar.';
          else if(f.tipo==='bolsa') txt=miembro(pg)+' cobra '+money(m)+' al fondo '+f.nombre+'.';
          else txt=cfg().miembros.filter(x=>x.key!==pg).map(x=>miembro(x.key)+' le debe '+money(m*((f.reparto||{})[x.key]||0)/100)+' a '+miembro(pg)).join(' · ')||'Sin reparto.';
        }
        if(met==='tarjeta' && t && fe){ const c=corteDe(fe,t), p=pagoDe(c,t); txt+=' Entra al corte del '+fd(c)+' y se paga el '+fdl(p)+(n>1?' · '+n+' pagos de '+money(m/n):'')+'.'; }
        else if(met==='tarjeta' && !S.tarjetas.length) txt+=' Primero agrega una tarjeta en la pestaña Tarjetas.';
        $('#g-hint',sh).textContent=txt;
      };
      sh.querySelectorAll('input,select').forEach(el=>el.addEventListener('input',upd)); upd();
      $('#x',sh).onclick=closeSheet;
      $('#g-save',sh).onclick=async()=>{
        const d={fecha:$('#g-fecha',sh).value, monto:r2(+$('#g-monto',sh).value||0), concepto:$('#g-concepto',sh).value.trim(), lugar:$('#g-lugar',sh).value.trim(),
          fondo:$('#g-fondo',sh).value, pago:$('#g-pago',sh).value, metodo:$('#g-metodo',sh).value, tarjeta:'', msi:1, cobro:$('#g-cobro',sh).value, creado:g.creado||Date.now()};
        if(d.metodo==='tarjeta'){ d.tarjeta=$('#g-tarjeta',sh).value; d.msi=+$('#g-msi',sh).value||1; if(!d.tarjeta) return toast('Elige la tarjeta'); }
        if(d.metodo==='fondo'||d.fondo==='personal') d.cobro='na';
        if(!(d.monto>0)) return toast('Escribe el monto'); if(!d.fecha) return toast('Elige la fecha'); if(!d.concepto) return toast('Escribe el concepto');
        await guardarGasto(g, d, nuevo);
      };
      const del=$('#g-del',sh); if(del){ let armed=false; del.onclick=async()=>{ if(!armed){armed=true; del.textContent='Toca otra vez para borrar'; return;} await borrarGasto(g); }; }
    });
}

function formTarjeta(t){
  const nuevo=!t; t=t||{nombre:'',titular:S.yo||cfg().miembros[0].key,diaCorte:27,diaPago:15};
  openSheet('<div class="sec-head"><h2>'+(nuevo?'Nueva tarjeta':'Editar tarjeta')+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="field"><label for="t-nombre">Nombre</label><input id="t-nombre" value="'+esc(t.nombre)+'" placeholder="Ej. BBVA Azul, Costco Citi"></div>'+
    '<div class="field"><label for="t-tit">Titular</label><select id="t-tit">'+optM(t.titular)+'</select></div>'+
    '<div class="grid2"><div class="field"><label for="t-corte">Día de corte</label><input id="t-corte" type="number" min="1" max="31" value="'+esc(t.diaCorte)+'"></div>'+
    '<div class="field"><label for="t-pago">Día límite de pago</label><input id="t-pago" type="number" min="1" max="31" value="'+esc(t.diaPago)+'"></div></div>'+
    '<div class="hint" id="t-hint"></div>'+
    '<div class="chips" style="justify-content:space-between"><div>'+(nuevo?'':'<button type="button" class="danger" id="t-del">Borrar</button>')+'</div><button type="button" class="primary" id="t-save">Guardar</button></div>',
  sh=>{
    const upd=()=>{ const tt={diaCorte:+$('#t-corte',sh).value||1,diaPago:+$('#t-pago',sh).value||1}; const c=corteDe(ymd(hoy()),tt); $('#t-hint',sh).textContent='Ejemplo: una compra de hoy corta el '+fd(c)+' y se paga el '+fdl(pagoDe(c,tt))+'.'; };
    sh.querySelectorAll('input').forEach(i=>i.addEventListener('input',upd)); upd();
    $('#x',sh).onclick=closeSheet;
    $('#t-save',sh).onclick=async()=>{
      const d={nombre:$('#t-nombre',sh).value.trim(),titular:$('#t-tit',sh).value,diaCorte:Math.min(31,Math.max(1,+$('#t-corte',sh).value||1)),diaPago:Math.min(31,Math.max(1,+$('#t-pago',sh).value||1))};
      if(!d.nombre) return toast('Ponle nombre a la tarjeta');
      write(()=>setDoc(hRef('tarjetas',t.id||nid()),d)).catch(()=>{}); closeSheet(); toast('Tarjeta guardada');
    };
    const del=$('#t-del',sh); if(del){ let armed=false; del.onclick=async()=>{ if(!armed){armed=true;del.textContent='Toca otra vez para borrar';return;} write(()=>deleteDoc(hRef('tarjetas',t.id))).catch(()=>{}); closeSheet(); toast('Tarjeta borrada'); }; }
  });
}

function formFondo(f){
  const nuevo=!f; f=f||{key:'f'+Date.now().toString(36),nombre:'',tipo:'reparto',reparto:{},quincenal:{}};
  const ms=cfg().miembros;
  openSheet('<div class="sec-head"><h2>'+(nuevo?'Nuevo fondo':'Editar fondo')+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="field"><label for="f-nombre">Nombre</label><input id="f-nombre" value="'+esc(f.nombre)+'" placeholder="Ej. Escuela, Mascotas"></div>'+
    '<div class="field"><label for="f-tipo">¿Cómo funciona?</label><select id="f-tipo"><option value="bolsa">Bolsa: cada quien aporta y de ahí se paga</option><option value="reparto">Reparto: se divide cada gasto por porcentaje</option></select></div>'+
    '<div id="f-bolsa" class="grid2">'+ms.map(m=>'<div class="field"><label for="fq-'+esc(m.key)+'">Aportación quincenal de '+esc(m.nombre)+'</label><input id="fq-'+esc(m.key)+'" type="number" min="0" step="0.01" value="'+esc((f.quincenal||{})[m.key]||0)+'"></div>').join('')+'</div>'+
    '<div id="f-rep" class="grid2">'+ms.map(m=>'<div class="field"><label for="fr-'+esc(m.key)+'">% que paga '+esc(m.nombre)+'</label><input id="fr-'+esc(m.key)+'" type="number" min="0" max="100" value="'+esc(Math.round(share(f,m.key)*100)/100)+'"></div>').join('')+'</div>'+
    '<div class="chips" style="justify-content:space-between"><div>'+(nuevo?'':'<button type="button" class="danger" id="f-del">Quitar fondo</button>')+'</div><button type="button" class="primary" id="f-save">Guardar</button></div>',
  sh=>{
    $('#f-tipo',sh).value=f.tipo; const upd=()=>{ const b=$('#f-tipo',sh).value==='bolsa'; $('#f-bolsa',sh).hidden=!b; $('#f-rep',sh).hidden=b; }; $('#f-tipo',sh).onchange=upd; upd();
    $('#x',sh).onclick=closeSheet;
    $('#f-save',sh).onclick=async()=>{
      const nf={key:f.key,nombre:$('#f-nombre',sh).value.trim(),tipo:$('#f-tipo',sh).value,quincenal:{},reparto:{}};
      if(!nf.nombre) return toast('Ponle nombre al fondo');
      ms.forEach(m=>{ nf.quincenal[m.key]=r2(+$('#fq-'+m.key,sh).value||0); nf.reparto[m.key]=+$('#fr-'+m.key,sh).value||0; });
      if(nf.tipo==='reparto'){ const s=Object.values(nf.reparto).reduce((a,b)=>a+b,0); if(Math.abs(s-100)>0.01) return toast('Los porcentajes deben sumar 100'); }
      const c=JSON.parse(JSON.stringify(cfg())); const i=c.fondos.findIndex(x=>x.key===f.key); if(i>=0) c.fondos[i]=nf; else c.fondos.push(nf);
      await guardarCfg(c); closeSheet(); toast('Fondo guardado');
    };
    const del=$('#f-del',sh); if(del){ let armed=false; del.onclick=async()=>{ if(!armed){armed=true;del.textContent='Toca otra vez';return;} const c=JSON.parse(JSON.stringify(cfg())); c.fondos=c.fondos.filter(x=>x.key!==f.key); await guardarCfg(c); closeSheet(); toast('Fondo quitado'); }; }
  });
}

function formMiembro(k){
  openSheet('<div class="sec-head"><h2>Renombrar</h2><button type="button" class="small" id="x">Cerrar</button></div><div class="field"><label for="m-n">Nombre</label><input id="m-n" value="'+esc(miembro(k))+'"></div><div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="m-s">Guardar</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#m-s',sh).onclick=async()=>{ const n=$('#m-n',sh).value.trim(); if(!n) return; try{ await write(()=>updateDoc(hRef(),{['nombres.'+k]:n})); }catch(e){} closeSheet(); }; });
}

function formAporte(fk){
  openSheet('<div class="sec-head"><h2>Aportación a '+esc(fondo(fk).nombre)+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="grid2"><div class="field"><label for="a-m">Quién aporta</label><select id="a-m">'+optM(S.yo)+'</select></div><div class="field"><label for="a-monto">Monto</label><input id="a-monto" type="number" min="0" step="0.01"></div></div>'+
    '<div class="field"><label for="a-f">Fecha</label><input id="a-f" type="date" value="'+ymd(hoy())+'"></div><div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="a-s">Guardar</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#a-s',sh).onclick=async()=>{ const m=r2(+$('#a-monto',sh).value||0); if(!(m>0)) return toast('Escribe el monto'); write(()=>setDoc(hRef('aportaciones',nid()),{fondo:fk,miembro:$('#a-m',sh).value,monto:m,fecha:$('#a-f',sh).value})).catch(()=>{}); closeSheet(); toast('Aportación registrada'); }; });
}

// ---------- escrituras ----------
// Firestore guarda primero en el teléfono y sincroniza después, así que no esperamos al servidor (funciona sin señal)
function write(fn){
  return Promise.resolve().then(fn).catch(e=>{ console.error(e); toast(e&&e.code==='permission-denied'?'No tienes permiso para guardar esto':'No se pudo guardar, intenta de nuevo'); throw e; });
}
const hRef = (...p) => doc(fs,'hogares',S.hogarId,...p);
const pRef = id => doc(fs,'usuarios',S.uid,'gastos',id);
const nid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
async function guardarGasto(old, d, nuevo){
  const wasPriv=!!old._priv, isPriv=d.fondo==='personal';
  const id = (!nuevo && wasPriv===isPriv) ? old.id : nid();
  const body=Object.assign({},d,{creadoPor: old.creadoPor||S.uid});
  write(()=> isPriv ? setDoc(pRef(id),body) : setDoc(hRef('gastos',id),body)).catch(()=>{});
  if(!nuevo && wasPriv!==isPriv) write(()=> wasPriv ? deleteDoc(pRef(old.id)) : deleteDoc(hRef('gastos',old.id))).catch(()=>{});
  closeSheet(); toast(isPriv?'Gasto privado guardado':'Gasto guardado');
}
async function borrarGasto(g){ write(()=> g._priv ? deleteDoc(pRef(g.id)) : deleteDoc(hRef('gastos',g.id))).catch(()=>{}); closeSheet(); toast('Gasto borrado'); }
async function guardarCfg(c){ try{ await write(()=>updateDoc(hRef(),{fondos:c.fondos})); }catch(e){} }
async function togglePagado(k){ const cur=!!(S.estados[k]&&S.estados[k].pagado); write(()=>setDoc(hRef('estados',k),{pagado:!cur,fecha:ymd(hoy())})).catch(()=>{}); }
async function registrarQuincena(fk){
  const f=fondo(fk), q=f.quincenal||{}; const ms=cfg().miembros.filter(m=>(+q[m.key]||0)>0);
  if(!ms.length){ toast('Primero define la aportación quincenal en Editar'); return formFondo(cfg().fondos.find(x=>x.key===fk)); }
  ms.forEach(m=>write(()=>setDoc(hRef('aportaciones',nid()),{fondo:fk,miembro:m.key,monto:+q[m.key],fecha:ymd(hoy()),quincena:true})).catch(()=>{}));
  toast('Quincena registrada');
}
// ---------- compartir balance ----------
function textoBalance(){
  const today=hoy(); const L=[];
  L.push('Balance de gastos de casa · '+fdl(today));
  const deu=resumenDeudas();
  L.push(''); L.push('Pendiente de cobrar:');
  if(!deu.length) L.push('• Nada pendiente');
  deu.forEach(d=>{ L.push('• '+miembro(d.a)+' cobra a '+nomDe(d.de)+': '+money(d.monto)); d.items.forEach(i=>L.push('   - '+i.g.concepto+' ('+fd(i.g.fecha)+') '+money(i.monto))); });
  const bolsas=cfg().fondos.filter(f=>f.tipo==='bolsa');
  if(bolsas.length){ L.push(''); L.push('Fondos:'); bolsas.forEach(f=>{ const s=saldoFondo(f); L.push('• '+f.nombre+': disponible '+money(s.libre)+(s.pend?' (por reembolsar '+money(s.pend)+')':'')); }); }
  const ecs=estadosCuenta().filter(e=>!pagado(e)&&e.pago>=today&&e.items.some(i=>!i.gasto._priv)).slice(0,5);
  if(ecs.length){ L.push(''); L.push('Próximos pagos de tarjeta (solo gastos compartidos):'); ecs.forEach(e=>{ const tot=r2(e.items.filter(i=>!i.gasto._priv).reduce((s,i)=>s+i.monto,0)); L.push('• '+e.tarjeta.nombre+' · '+fdl(e.pago)+': '+money(tot)); }); }
  const msi=S.gastos.map(g=>({g,d:deudaMSI(g)})).filter(x=>x.d&&x.d.restante>0);
  if(msi.length){ L.push(''); L.push('Meses sin intereses:'); msi.forEach(({g,d})=>L.push('• '+g.concepto+': restan '+money(d.restante)+' ('+d.faltan+' de '+d.n+' de '+money(d.mensual)+')')); }
  return L.join('\n');
}
$('#shareBtn').onclick=()=>{
  const txt=textoBalance();
  openSheet('<div class="sec-head"><h2>Enviar balance</h2><button type="button" class="small" id="x">Cerrar</button></div><div class="sub">No incluye gastos personales.</div><textarea id="b-t" readonly>'+esc(txt)+'</textarea><div class="chips" style="justify-content:flex-end"><a class="btn" id="b-wa" target="_blank" rel="noopener" href="https://wa.me/?text='+encodeURIComponent(txt)+'">Abrir en WhatsApp</a><button type="button" class="primary" id="b-c">Copiar</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#b-c',sh).onclick=()=>{ const ta=$('#b-t',sh); navigator.clipboard.writeText(txt).then(()=>toast('Balance copiado')).catch(()=>{ ta.focus(); ta.select(); toast('Selecciona y copia el texto'); }); }; });
};
$('#fab').onclick=()=>formGasto();
document.querySelectorAll('nav.tabs button').forEach(b=>b.onclick=()=>{ if(S.tab==='gastos'&&b.dataset.tab!=='gastos') marcarVisto(); S.tab=b.dataset.tab; render(); window.scrollTo(0,0);});

// ---------- novedades ----------
function esNuevo(g){ return !g._priv && g.creadoPor && g.creadoPor!==S.uid && (g.creado||0)>(S.visto||0); }
function nuevosGastos(){ return S.gastos.filter(esNuevo); }
function marcarVisto(){ if(!nuevosGastos().length) return; S.visto=Date.now(); setDoc(doc(fs,'usuarios',S.uid),{visto:S.visto},{merge:true}).catch(()=>{}); }
function linkInvitacion(){ return location.origin+location.pathname+'?unir='+encodeURIComponent(S.hogarId||''); }

// ---------- pantallas sin hogar ----------
function shell(on){ ['#fab','#tabs','#shareBtn'].forEach(s=>$(s).classList.toggle('hide',!on)); }
function pantallaLogin(msg){
  shell(false); $('#topbar').classList.add('hide');
  const unir=new URLSearchParams(location.search).get('unir');
  view.innerHTML='<div class="login"><h1>Gastos de Casa</h1><div class="sub">'+(unir?'Te invitaron a un hogar. Entra para unirte.':'Gastos compartidos de la familia: tarjetas, cortes, meses sin intereses y quién le debe a quién.')+'</div>'+
   (msg?'<div class="notice n-warn">'+esc(msg)+'</div>':'')+
   '<button type="button" class="primary" id="lg-google" style="justify-content:center">Entrar con Google</button>'+
   '<div class="sep">o con correo</div>'+
   '<div class="field"><label for="lg-mail">Correo</label><input id="lg-mail" type="email" autocomplete="email"></div>'+
   '<div class="field"><label for="lg-pass">Contraseña</label><input id="lg-pass" type="password" autocomplete="current-password"></div>'+
   '<div class="chips"><button type="button" id="lg-in">Entrar</button><button type="button" id="lg-new">Crear cuenta</button><button type="button" class="small" id="lg-reset">Olvidé mi contraseña</button></div></div>';
  const err=e=>{ console.error(e); const m={'auth/invalid-credential':'Correo o contraseña incorrectos.','auth/wrong-password':'Contraseña incorrecta.','auth/user-not-found':'No hay cuenta con ese correo; toca Crear cuenta.','auth/email-already-in-use':'Ya existe una cuenta con ese correo; toca Entrar.','auth/weak-password':'La contraseña debe tener al menos 6 caracteres.','auth/operation-not-allowed':'Este método de entrada no está activado en Firebase.','auth/unauthorized-domain':'Falta autorizar este dominio en Firebase (Authentication > Configuración > Dominios autorizados).'}; pantallaLogin(m[e.code]||('No se pudo entrar ('+(e.code||e.message)+').')); };
  $('#lg-google').onclick=async()=>{ const p=new GoogleAuthProvider(); try{ await signInWithPopup(auth,p); }catch(e){ if(e.code==='auth/popup-blocked'||e.code==='auth/operation-not-supported-in-this-environment') signInWithRedirect(auth,p); else if(e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request') err(e); } };
  const mail=()=>$('#lg-mail').value.trim(), pass=()=>$('#lg-pass').value;
  $('#lg-in').onclick=()=>signInWithEmailAndPassword(auth,mail(),pass()).catch(err);
  $('#lg-new').onclick=()=>createUserWithEmailAndPassword(auth,mail(),pass()).catch(err);
  $('#lg-reset').onclick=()=>{ if(!mail()) return toast('Escribe tu correo'); sendPasswordResetEmail(auth,mail()).then(()=>toast('Te mandamos un correo para cambiarla')).catch(err); };
}
function pantallaSinHogar(nombre){
  shell(false); $('#topbar').classList.remove('hide'); $('#whoLine').textContent='Hola, '+nombre;
  view.innerHTML='<div class="section"><div class="card section"><h2>Crea el hogar</h2><div class="sub">Lo hace una sola persona. Después invitas a tu pareja con un enlace.</div><div><button type="button" class="primary" id="mk">Crear hogar</button></div></div>'+
   '<div class="card section"><h2>¿Te invitaron?</h2><div class="sub">Pega aquí el enlace o el código que te mandaron.</div><input id="code" placeholder="https://…?unir=…"><div><button type="button" id="join">Unirme</button></div></div>'+
   '<div><button type="button" class="small" id="lo2">Cerrar sesión</button></div></div>';
  $('#mk').onclick=async()=>{ const ref=doc(collection(fs,'hogares')); try{ await setDoc(ref,{miembros:[S.uid],nombres:{[S.uid]:nombre},fondos:DEFAULT_FONDOS,creado:Date.now()}); await setDoc(doc(fs,'usuarios',S.uid),{hogar:ref.id},{merge:true}); entrarHogar(ref.id); }catch(e){ console.error(e); toast('No se pudo crear. Revisa las reglas de Firestore.'); } };
  $('#join').onclick=()=>{ let v=$('#code').value.trim(); const m=v.match(/unir=([A-Za-z0-9]+)/); if(m) v=m[1]; if(!/^[A-Za-z0-9]{10,}$/.test(v)) return toast('Ese enlace no se ve bien'); unirse(v,nombre); };
  $('#lo2').onclick=()=>signOut(auth).then(()=>location.reload());
}
async function unirse(hid,nombre){
  try{
    await updateDoc(doc(fs,'hogares',hid),{miembros:arrayUnion(S.uid),['nombres.'+S.uid]:nombre});
  }catch(e){
    // si ya era miembro, la actualización puede fallar por las reglas; probamos leer
    try{ const s=await getDoc(doc(fs,'hogares',hid)); if(!s.exists()) throw e; }catch(e2){ console.error(e); toast('No se pudo unir. Pide un enlace nuevo.'); return; }
  }
  await setDoc(doc(fs,'usuarios',S.uid),{hogar:hid},{merge:true}).catch(()=>{});
  history.replaceState(null,'',location.pathname);
  entrarHogar(hid);
}

// ---------- conexión ----------
let unsubs=[];
function entrarHogar(hid){
  unsubs.forEach(u=>u()); unsubs=[];
  S.hogarId=hid; S.loaded={}; shell(true); $('#topbar').classList.remove('hide'); render();
  const timer=setTimeout(()=>{ if(!S.loaded.gastos){ S.offline=true; S.loaded.gastos=true; render(); } },10000);
  const on=(ref,fn,k)=>unsubs.push(onSnapshot(ref,{includeMetadataChanges:false},s=>{ fn(s); S.loaded[k]=true; if(k==='gastos'){ clearTimeout(timer); S.offline=s.metadata.fromCache&&!navigator.onLine; } render(); },e=>{ console.error(k,e); S.loaded[k]=true; render(); }));
  on(doc(fs,'hogares',hid),s=>{ S.hogar=s.exists()?s.data():null; },'hogar');
  const col=(n,fn)=>on(collection(fs,'hogares',hid,n),fn,n);
  col('gastos',s=>{ S.gastos=s.docs.map(d=>Object.assign({id:d.id},d.data())); });
  col('tarjetas',s=>{ S.tarjetas=s.docs.map(d=>Object.assign({id:d.id},d.data())); });
  col('aportaciones',s=>{ S.aport=s.docs.map(d=>Object.assign({id:d.id},d.data())); });
  col('estados',s=>{ const m={}; s.docs.forEach(d=>m[d.id]=d.data()); S.estados=m; });
  on(collection(fs,'usuarios',S.uid,'gastos'),s=>{ S.priv=s.docs.map(d=>Object.assign({id:d.id,_priv:true},d.data())); },'priv');
}
window.addEventListener('online',()=>{ S.offline=false; if(S.hogarId) render(); });
window.addEventListener('offline',()=>{ S.offline=true; if(S.hogarId) render(); });

getRedirectResult(auth).catch(e=>console.error(e));
onAuthStateChanged(auth, async u=>{
  if(!u){ pantallaLogin(); return; }
  S.uid=u.uid; S.yo=u.uid; S.email=u.email||'';
  const nombre=(u.displayName||(u.email||'').split('@')[0]||'Yo').split(' ')[0];
  view.innerHTML='<div class="notice n-info">Entrando…</div>';
  let perfil={};
  try{ const p=await getDoc(doc(fs,'usuarios',u.uid)); perfil=p.exists()?p.data():{}; }catch(e){ console.error(e); }
  S.visto=perfil.visto||Date.now();
  if(!perfil.visto) setDoc(doc(fs,'usuarios',u.uid),{visto:S.visto},{merge:true}).catch(()=>{});
  const unir=new URLSearchParams(location.search).get('unir');
  if(unir && unir!==perfil.hogar) return unirse(unir,nombre);
  if(perfil.hogar) return entrarHogar(perfil.hogar);
  pantallaSinHogar(nombre);
});

if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});

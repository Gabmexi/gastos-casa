// Gastos de Casa · versión local: todos los datos viven en este celular (localStorage) y se respaldan a un archivo.
(function(){
"use strict";
const KEY='gastos-casa-datos';
let D=null; try{ D=JSON.parse(localStorage.getItem(KEY)||'null'); }catch(e){ D=null; }
function persist(){
  try{ localStorage.setItem(KEY, JSON.stringify(D,(k,v)=>k.startsWith('_')?undefined:v)); }
  catch(e){ toast('No se pudo guardar en el celular'); }
  sync();
}
function sync(){
  S.cfg={miembros:D.miembros,fondos:D.fondos}; S.yo=D.yo; S.tarjetas=D.tarjetas;
  S.gastos=D.gastos.filter(g=>g.fondo!=='personal');
  S.priv=D.gastos.filter(g=>g.fondo==='personal').map(g=>Object.assign({},g,{_priv:true}));
  S.aport=D.aportaciones; S.estados=D.estados; render();
}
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
const S = { cfg:null, tarjetas:[], gastos:[], aport:[], estados:{}, priv:[], yo:null, tab:'resumen', filtro:'todos', loaded:{gastos:true,cfg:true} };

const DEFAULT_CFG = {
  miembros:[{key:'gabriel',nombre:'Gabriel'},{key:'esposa',nombre:'Esposa'}],
  fondos:[
    {key:'casa',nombre:'Gasto de casa',tipo:'bolsa',quincenal:{gabriel:0,esposa:0}},
    {key:'ninos',nombre:'Niños',tipo:'bolsa',quincenal:{gabriel:0,esposa:0}},
    {key:'basquet',nombre:'Básquetbol',tipo:'reparto',reparto:{gabriel:50,esposa:50}}
  ]
};
const cfg = () => S.cfg || DEFAULT_CFG;
const miembro = k => (cfg().miembros.find(m=>m.key===k)||{nombre:k||'—'}).nombre;
const fondo = k => k==='personal' ? {key:'personal',nombre:'Personal',tipo:'personal'} : (cfg().fondos.find(f=>f.key===k)||{key:k,nombre:k||'Sin fondo',tipo:'reparto',reparto:{}});
const tarjeta = id => S.tarjetas.find(t=>t.id===id);
const todosGastos = () => S.gastos.concat(S.priv);

// ---------- cálculos ----------
// Qué se debe por cada gasto pendiente de cobrar
// Compras a meses: se cobra solo lo que ya tocó pagar (hasta el próximo pago de la tarjeta), no el total
function cuotasACobrar(g){
  const t=tarjeta(g.tarjeta); if(!t || g.metodo!=='tarjeta' || !(+g.msi>1)) return null;
  const cs=cargos(g,t), hechas=+g.cobradas||0;
  const prox=cs.find(c=>c.pago>=hoy()); const limite=prox?prox.pago:cs[cs.length-1].pago;
  const due=cs.filter((c,i)=>i>=hechas && c.pago<=limite);
  const rest=cs.filter((c,i)=>i>=hechas && c.pago>limite);
  return {due, n:cs.length, hasta: hechas+due.length, restante:r2(rest.reduce((s,c)=>s+c.monto,0))};
}
function notaCuotas(q){ if(!q||!q.due.length) return ''; const a=q.due[0].k, b=q.due[q.due.length-1].k; return (a===b?'mensualidad '+a:'mensualidades '+a+' a '+b)+' de '+q.n; }
function deudasDe(g){
  if(g.fondo==='personal' || g.metodo==='fondo' || g.cobro!=='pendiente') return [];
  const f=fondo(g.fondo);
  const q=cuotasACobrar(g); const base = q ? r2(q.due.reduce((s,c)=>s+c.monto,0)) : +g.monto;
  if(!(base>0)) return [];
  const extra={nota:notaCuotas(q), q};
  if(f.tipo==='bolsa') return [Object.assign({de:'fondo:'+f.key, a:g.pago, monto:base, g, pct:100, restante:q?q.restante:0},extra)];
  const rep=f.reparto||{}; const out=[];
  cfg().miembros.forEach(m=>{ if(m.key!==g.pago){ const p=+rep[m.key]||0; if(p>0) out.push(Object.assign({de:m.key,a:g.pago,monto:r2(base*p/100),g,pct:p,restante:q?r2(q.restante*p/100):0},extra)); }});
  return out;
}
function marcarCobrado(g){ const q=cuotasACobrar(g); if(q && q.hasta<q.n){ g.cobradas=q.hasta; } else { g.cobro='cobrado'; if(q) g.cobradas=q.n; } }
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
  const yoTxt = 'Celular de <b>'+esc(miembro(S.yo))+'</b> · <a href="#" id="cambiaYo" style="color:var(--accent)">cambiar</a>';
  $('#whoLine').innerHTML = yoTxt;
  const cy=$('#cambiaYo'); if(cy) cy.onclick=e=>{e.preventDefault(); elegirYo();};
  let h='';
  if(!S.loaded.cfg && !S.loaded.gastos){ h='<div class="notice n-info">Conectando con la base de datos…</div>'; }
  else if(S.tab==='resumen') h=vResumen();
  else if(S.tab==='gastos') h=vGastos();
  else if(S.tab==='tarjetas') h=vTarjetas();
  else h=vFondos();
  if(false) h='<div class="notice n-warn"><b>¿Quién eres?</b> Elige tu nombre una vez en este dispositivo para separar tus gastos personales.<div class="who" style="margin-top:8px">'+cfg().miembros.map(m=>'<button type="button" class="small" data-yo="'+esc(m.key)+'">'+esc(m.nombre)+'</button>').join('')+'</div></div>'+h;
  if(S.tab==='resumen' && D.gastos.length && (!D.respaldo || Date.now()-D.respaldo>7*864e5)) h='<div class="notice n-warn"><b>Haz un respaldo.</b> Tus datos solo viven en este celular. '+(D.respaldo?'El último fue hace '+Math.floor((Date.now()-D.respaldo)/864e5)+' días.':'Todavía no has hecho ninguno.')+' <button type="button" class="small" id="bkNow" style="margin-top:6px">Respaldar ahora</button></div>'+h;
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
  let h='<div class="chips"><button type="button" class="primary" id="qAdd">+ Agregar gasto</button><button type="button" id="qBk">Respaldar</button></div>';
  h+='<section class="section"><div class="sec-head"><h2>Pendiente de cobrar</h2><span class="sub num">'+money(totalPend)+'</span></div><div class="list">';
  if(!deu.length) h+='<div class="empty">Nadie le debe a nadie. Cuando alguien pague un gasto compartido con su dinero o su tarjeta, aparecerá aquí.</div>';
  deu.forEach(d=>{
    h+='<div class="row"><div class="main"><div class="t">'+esc(miembro(d.a))+' cobra a '+esc(nomDe(d.de))+'</div><div class="m">'+d.items.map(i=>esc(i.g.concepto)+(i.nota?' ('+esc(i.nota)+')':'')+' '+money(i.monto)).join(' · ')+'</div></div><div class="amt" style="color:var(--warn)">'+money(d.monto)+'</div></div>';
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
    h+='<div class="card section" style="gap:8px"><div class="sec-head"><div><h2>'+esc(f.nombre)+'</h2><div class="sub">'+(f.tipo==='bolsa'?'Bolsa con aportaciones':'Reparto: '+cfg().miembros.map(m=>esc(m.nombre)+' '+((f.reparto||{})[m.key]||0)+'%').join(' · '))+'</div></div><button type="button" class="small" data-edit-fondo="'+esc(f.key)+'">Editar</button></div>';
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
  h+='<div class="card section" style="gap:8px"><h2>Respaldo</h2><div class="sub">Tus datos se guardan solo en este celular. Respalda seguido y guarda el archivo en Drive o en Archivos. Si cambias de celular o se borra la app, lo recuperas con Restaurar.</div><div class="sub">'+(D.respaldo?'Último respaldo: '+fdl(new Date(D.respaldo)):'Aún no hay respaldo.')+'</div><div class="chips"><button type="button" class="small primary" id="bkSave">Respaldar</button><button type="button" class="small" id="bkLoad">Restaurar</button></div></div>';
  h+='<div class="card section" style="gap:8px"><h2>Personas</h2>'+cfg().miembros.map(m=>'<div class="kv"><span>'+esc(m.nombre)+'</span><button type="button" class="small" data-edit-miembro="'+esc(m.key)+'">Renombrar</button></div>').join('')+'</div>';
  h+='</section>';
  return h;
}

function bindView(){
  view.querySelectorAll('[data-yo]').forEach(b=>b.onclick=()=>guardarYo(b.dataset.yo));
  const bk=$('#bkNow',view); if(bk) bk.onclick=respaldar;
  const qa=$('#qAdd',view); if(qa) qa.onclick=()=>formGasto();
  const qb=$('#qBk',view); if(qb) qb.onclick=respaldar;
  const bk2=$('#bkSave',view); if(bk2) bk2.onclick=respaldar;
  const rs=$('#bkLoad',view); if(rs) rs.onclick=()=>pedirArchivo();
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
    '<div class="grid2" id="g-cbox"><div class="field"><label for="g-cobro">Cobro</label><select id="g-cobro"><option value="pendiente">Pendiente de cobrar</option><option value="cobrado">Ya se cobró todo</option><option value="na">No hay que cobrar</option></select></div><div class="field" id="g-cnbox"><label for="g-cn">Mensualidades ya cobradas</label><input id="g-cn" type="number" min="0" step="1" value="'+esc(+g.cobradas||0)+'"></div></div>'+
    '<div class="hint" id="g-hint"></div>'+
    '<div class="chips" style="justify-content:space-between"><div class="chips">'+(nuevo?'':'<button type="button" class="danger" id="g-del">Borrar</button>')+'</div><button type="button" class="primary" id="g-save">Guardar</button></div>',
    sh=>{
      $('#g-metodo',sh).value=g.metodo||'efectivo'; $('#g-cobro',sh).value=g.cobro||'pendiente';
      const upd=()=>{
        const met=$('#g-metodo',sh).value, fk=$('#g-fondo',sh).value, tid=$('#g-tarjeta',sh).value;
        $('#g-tbox',sh).hidden = met!=='tarjeta';
        $('#g-cbox',sh).hidden = met==='fondo' || fk==='personal';
        $('#g-cnbox',sh).hidden = !(met==='tarjeta' && (+$('#g-msi',sh).value||1)>1);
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
          fondo:$('#g-fondo',sh).value, pago:$('#g-pago',sh).value, metodo:$('#g-metodo',sh).value, tarjeta:'', msi:1, cobro:$('#g-cobro',sh).value, cobradas:Math.max(0,parseInt($('#g-cn',sh).value)||0), creado:g.creado||Date.now()};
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
      d.id=t.id||nid(); upsert('tarjetas',d); closeSheet(); toast('Tarjeta guardada');
    };
    const del=$('#t-del',sh); if(del){ let armed=false; del.onclick=async()=>{ if(!armed){armed=true;del.textContent='Toca otra vez para borrar';return;} remove('tarjetas',t.id); closeSheet(); toast('Tarjeta borrada'); }; }
  });
}

function formFondo(f){
  const nuevo=!f; f=f||{key:'f'+Date.now().toString(36),nombre:'',tipo:'reparto',reparto:{},quincenal:{}};
  const ms=cfg().miembros;
  openSheet('<div class="sec-head"><h2>'+(nuevo?'Nuevo fondo':'Editar fondo')+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="field"><label for="f-nombre">Nombre</label><input id="f-nombre" value="'+esc(f.nombre)+'" placeholder="Ej. Escuela, Mascotas"></div>'+
    '<div class="field"><label for="f-tipo">¿Cómo funciona?</label><select id="f-tipo"><option value="bolsa">Bolsa: cada quien aporta y de ahí se paga</option><option value="reparto">Reparto: se divide cada gasto por porcentaje</option></select></div>'+
    '<div id="f-bolsa" class="grid2">'+ms.map(m=>'<div class="field"><label for="fq-'+esc(m.key)+'">Aportación quincenal de '+esc(m.nombre)+'</label><input id="fq-'+esc(m.key)+'" type="number" min="0" step="0.01" value="'+esc((f.quincenal||{})[m.key]||0)+'"></div>').join('')+'</div>'+
    '<div id="f-rep" class="grid2">'+ms.map(m=>'<div class="field"><label for="fr-'+esc(m.key)+'">% que paga '+esc(m.nombre)+'</label><input id="fr-'+esc(m.key)+'" type="number" min="0" max="100" value="'+esc((f.reparto||{})[m.key]!=null?f.reparto[m.key]:Math.round(100/ms.length))+'"></div>').join('')+'</div>'+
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
  sh=>{ $('#x',sh).onclick=closeSheet; $('#m-s',sh).onclick=async()=>{ const n=$('#m-n',sh).value.trim(); if(!n) return; const c=JSON.parse(JSON.stringify(cfg())); c.miembros.forEach(m=>{if(m.key===k)m.nombre=n;}); await guardarCfg(c); closeSheet(); }; });
}

function formAporte(fk){
  openSheet('<div class="sec-head"><h2>Aportación a '+esc(fondo(fk).nombre)+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="grid2"><div class="field"><label for="a-m">Quién aporta</label><select id="a-m">'+optM(S.yo)+'</select></div><div class="field"><label for="a-monto">Monto</label><input id="a-monto" type="number" min="0" step="0.01"></div></div>'+
    '<div class="field"><label for="a-f">Fecha</label><input id="a-f" type="date" value="'+ymd(hoy())+'"></div><div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="a-s">Guardar</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#a-s',sh).onclick=async()=>{ const m=r2(+$('#a-monto',sh).value||0); if(!(m>0)) return toast('Escribe el monto'); D.aportaciones.push({id:nid(),fondo:fk,miembro:$('#a-m',sh).value,monto:m,fecha:$('#a-f',sh).value}); persist(); closeSheet(); toast('Aportación registrada'); }; });
}

function elegirYo(){
  openSheet('<div class="sec-head"><h2>¿Quién eres?</h2><button type="button" class="small" id="x">Cerrar</button></div><div class="sub">Se usa para tus gastos personales y como “quién pagó” por defecto.</div><div class="who">'+cfg().miembros.map(m=>'<button type="button" data-yo2="'+esc(m.key)+'">'+esc(m.nombre)+'</button>').join('')+'</div>',
  sh=>{ $('#x',sh).onclick=closeSheet; sh.querySelectorAll('[data-yo2]').forEach(b=>b.onclick=()=>{ guardarYo(b.dataset.yo2); closeSheet(); }); });
}

// ---------- escrituras (todo se guarda en este celular) ----------
const nid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function upsert(col, item){ const a=D[col]; const i=a.findIndex(x=>x.id===item.id); if(i>=0) a[i]=item; else a.push(item); persist(); }
function remove(col, id){ D[col]=D[col].filter(x=>x.id!==id); persist(); }
async function guardarGasto(old, d, nuevo){
  const body=Object.assign({}, d, {id: nuevo?nid():old.id});
  upsert('gastos', body); closeSheet(); toast(d.fondo==='personal'?'Gasto privado guardado':'Gasto guardado');
}
async function borrarGasto(g){ remove('gastos', g.id); closeSheet(); toast('Gasto borrado'); }
async function guardarCfg(c){ D.miembros=c.miembros; D.fondos=c.fondos; persist(); }
async function togglePagado(k){ const cur=!!(D.estados[k]&&D.estados[k].pagado); D.estados[k]={pagado:!cur,fecha:ymd(hoy())}; persist(); }
async function registrarQuincena(fk){
  const f=fondo(fk), q=f.quincenal||{}; const ms=cfg().miembros.filter(m=>(+q[m.key]||0)>0);
  if(!ms.length){ toast('Primero define la aportación quincenal en Editar'); return formFondo(cfg().fondos.find(x=>x.key===fk)); }
  ms.forEach(m=>D.aportaciones.push({id:nid(),fondo:fk,miembro:m.key,monto:+q[m.key],fecha:ymd(hoy()),quincena:true})); persist(); toast('Quincena registrada');
}
async function guardarYo(k){ D.yo=k; persist(); }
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
$('#fab').onclick=()=>formGasto();
document.querySelectorAll('nav.tabs button').forEach(b=>b.onclick=()=>{S.tab=b.dataset.tab; render(); window.scrollTo(0,0);});

// ---------- respaldo ----------
function textoRespaldo(){ return JSON.stringify({app:'gastos-casa',version:1,fecha:new Date().toISOString(),datos:D},(k,v)=>k.startsWith('_')?undefined:v); }
function marcarRespaldo(msg){ D.respaldo=Date.now(); persist(); toast(msg); }
// Respaldar: tres formas, cada una se ejecuta directo del toque (Android/iOS exigen el gesto del usuario)
function respaldar(){
  const json=textoRespaldo(), base='gastos-casa-respaldo-'+ymd(hoy());
  const puedeCompartir=(()=>{ try{ const f=new File([json],base+'.txt',{type:'text/plain'}); return !!(navigator.canShare&&navigator.canShare({files:[f]})); }catch(e){ return false; } })();
  openSheet('<div class="sec-head"><h2>Respaldar</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="sub">Elige cómo guardar tu respaldo ('+D.gastos.length+' gastos, '+D.tarjetas.length+' tarjetas). Guárdalo en Drive para no perderlo.</div>'+
    (puedeCompartir?'<button type="button" class="primary" id="r-share" style="justify-content:center">Guardar en Drive / compartir</button>':'')+
    '<button type="button" id="r-down" style="justify-content:center">Descargar archivo al celular</button>'+
    '<button type="button" id="r-copy" style="justify-content:center">Copiar como texto</button>'+
    '<div class="sub" id="r-hint">Si copias el texto, pégalo en una nota de Keep, en un correo para ti o en WhatsApp contigo mismo. Para restaurar, usa "Pegar texto" en Restaurar.</div>'+
    '<textarea id="r-txt" readonly hidden></textarea>',
  sh=>{
    $('#x',sh).onclick=closeSheet;
    const sb=$('#r-share',sh); if(sb) sb.onclick=()=>{
      const f=new File([json],base+'.txt',{type:'text/plain'});
      navigator.share({files:[f],title:'Respaldo Gastos de Casa'}).then(()=>{ closeSheet(); marcarRespaldo('Respaldo guardado'); }).catch(e=>{ if(!e||e.name!=='AbortError') toast('No se pudo compartir; usa Descargar o Copiar'); });
    };
    $('#r-down',sh).onclick=()=>{
      try{ const a=document.createElement('a'); a.href='data:text/plain;charset=utf-8,'+encodeURIComponent(json); a.download=base+'.txt'; a.rel='noopener'; document.body.appendChild(a); a.click(); setTimeout(()=>a.remove(),1000);
        closeSheet(); marcarRespaldo('Revisa tus Descargas: '+base+'.txt'); }
      catch(e){ toast('No se pudo descargar; usa Copiar como texto'); }
    };
    $('#r-copy',sh).onclick=()=>{
      const ta=$('#r-txt',sh); ta.hidden=false; ta.value=json; ta.focus(); ta.select();
      const ok=()=>marcarRespaldo('Respaldo copiado. Pégalo en una nota o correo');
      if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(json).then(ok).catch(()=>{ try{ if(document.execCommand('copy')) ok(); else toast('Mantén presionado el texto y copia'); }catch(e){ toast('Mantén presionado el texto y copia'); } });
      else { try{ document.execCommand('copy')?ok():toast('Mantén presionado el texto y copia'); }catch(e){ toast('Mantén presionado el texto y copia'); } }
    };
  });
}
function aplicarRespaldo(txt){
  let obj; try{ obj=JSON.parse(String(txt).trim()); }catch(e){ return toast('Ese texto o archivo no es un respaldo válido'); }
  const d=obj&&obj.datos; if(!d||!Array.isArray(d.gastos)||!Array.isArray(d.tarjetas)||!Array.isArray(d.fondos)) return toast('Ese archivo no es un respaldo de Gastos de Casa');
  const n=d.gastos.length;
  const aplicar=()=>{ D=Object.assign({aportaciones:[],estados:{}},d); D.respaldo=Date.now(); persist(); closeSheet(); toast('Datos restaurados: '+n+' gastos'); };
  if(!D || !D.gastos.length) return aplicar();
  openSheet('<div class="sec-head"><h2>Restaurar respaldo</h2><button type="button" class="small" id="x">Cancelar</button></div><div class="notice n-warn">Esto reemplaza lo que hay en este celular ('+D.gastos.length+' gastos) por el respaldo del '+esc(obj.fecha?fdl(new Date(obj.fecha)):'archivo')+' ('+n+' gastos).</div><div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="ok">Reemplazar</button></div>',
    sh=>{ $('#x',sh).onclick=closeSheet; $('#ok',sh).onclick=aplicar; });
}
function pedirArchivo(){
  openSheet('<div class="sec-head"><h2>Restaurar</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<label class="btn primary" for="rs-file" style="justify-content:center">Elegir archivo de respaldo</label><input id="rs-file" type="file" style="position:absolute;opacity:0;width:1px;height:1px">'+
    '<div class="sep">o</div><div class="field"><label for="rs-txt">Pega aquí el texto del respaldo</label><textarea id="rs-txt" placeholder="{&quot;app&quot;:&quot;gastos-casa&quot;…"></textarea></div><button type="button" id="rs-go" style="justify-content:center">Restaurar desde el texto</button>',
  sh=>{
    $('#x',sh).onclick=closeSheet;
    $('#rs-file',sh).onchange=e=>{ const f=e.target.files[0]; if(!f) return; const rd=new FileReader(); rd.onload=()=>aplicarRespaldo(rd.result); rd.onerror=()=>toast('No se pudo leer el archivo'); rd.readAsText(f); };
    $('#rs-go',sh).onclick=()=>aplicarRespaldo($('#rs-txt',sh).value);
  });
}

// ---------- enviar balance con selección ----------
const destinoNombre = de => de.startsWith('fondo:') ? fondo(de.slice(6)).nombre : miembro(de);
function abrirBalance(){
  const todas=pendientes();
  const destinos=[...new Set(todas.map(d=>d.de))];
  const ecs=estadosCuenta().filter(e=>e.pago>=new Date(hoy().getFullYear(),hoy().getMonth()-1,1)&&e.items.some(i=>!i.gasto._priv));
  const st={para:destinos.length===1?destinos[0]:'todos', periodo:'todo', ec:(ecs.find(e=>e.pago>=hoy())||ecs[0]||{}).key||'', desde:'', hasta:ymd(hoy()), fondos:null, quitar:new Set()};
  if(!todas.length){ return openSheet('<div class="sec-head"><h2>Enviar balance</h2><button type="button" class="small" id="x">Cerrar</button></div><div class="empty">No hay nada pendiente de cobrar.</div>',sh=>{$('#x',sh).onclick=closeSheet;}); }
  openSheet('<div class="sec-head"><h2>Enviar balance</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="field"><label>¿A quién?</label><div class="chips" id="b-para"></div></div>'+
    '<div class="field"><label for="b-per">¿Qué periodo?</label><select id="b-per"><option value="todo">Todo lo pendiente</option><option value="corte">Un corte de tarjeta</option><option value="rango">Rango de fechas</option></select></div>'+
    '<div class="field" id="b-ecbox"><label for="b-ec">Corte</label><select id="b-ec">'+ecs.map(e=>'<option value="'+esc(e.key)+'"'+(e.key===st.ec?' selected':'')+'>'+esc(e.tarjeta.nombre)+' · corte '+fd(e.corte)+' · paga '+fd(e.pago)+'</option>').join('')+'</select></div>'+
    '<div class="grid2" id="b-rbox"><div class="field"><label for="b-d">Desde</label><input id="b-d" type="date"></div><div class="field"><label for="b-h">Hasta</label><input id="b-h" type="date"></div></div>'+
    '<div class="field"><label>Fondos</label><div class="chips" id="b-fon"></div></div>'+
    '<div class="field"><label>Gastos (toca para quitar o poner)</label><div class="list" id="b-items"></div></div>'+
    '<div class="field"><label for="b-t">Vista previa (puedes editarla)</label><textarea id="b-t"></textarea></div>'+
    '<div class="chips" style="justify-content:space-between"><button type="button" class="small" id="b-cob">Marcar como cobrados</button><div class="chips"><button type="button" id="b-c">Copiar</button><a class="btn primary" id="b-wa" target="_blank" rel="noopener" href="#">Enviar por WhatsApp</a></div></div>',
  sh=>{
    $('#x',sh).onclick=closeSheet;
    $('#b-h',sh).value=st.hasta;
    const base=()=>{
      let ds=todas.filter(d=>st.para==='todos'||d.de===st.para);
      if(st.periodo==='corte'){ const e=ecs.find(x=>x.key===st.ec); const ids=new Set(e?e.items.map(i=>i.gasto.id):[]); ds=ds.filter(d=>ids.has(d.g.id)); }
      if(st.periodo==='rango'){ ds=ds.filter(d=>(!st.desde||d.g.fecha>=st.desde)&&(!st.hasta||d.g.fecha<=st.hasta)); }
      return ds;
    };
    const elegidos=()=>base().filter(d=>(!st.fondos||st.fondos.has(d.g.fondo)) && !st.quitar.has(d.g.id+'>'+d.de));
    let editado=false;
    const draw=()=>{
      $('#b-ecbox',sh).hidden=st.periodo!=='corte'; $('#b-rbox',sh).hidden=st.periodo!=='rango';
      $('#b-para',sh).innerHTML=['todos'].concat(destinos).map(k=>'<button type="button" class="chip" data-p="'+esc(k)+'" aria-pressed="'+(st.para===k)+'">'+esc(k==='todos'?'Todos':destinoNombre(k))+'</button>').join('');
      const bs=base(); const fks=[...new Set(bs.map(d=>d.g.fondo))];
      $('#b-fon',sh).innerHTML=fks.length?fks.map(k=>'<button type="button" class="chip" data-f="'+esc(k)+'" aria-pressed="'+(!st.fondos||st.fondos.has(k))+'">'+esc(fondo(k).nombre)+'</button>').join(''):'<span class="sub">Sin gastos en este periodo</span>';
      $('#b-items',sh).innerHTML=bs.length?bs.filter(d=>!st.fondos||st.fondos.has(d.g.fondo)).sort((a,b)=>a.g.fecha.localeCompare(b.g.fecha)).map(d=>{ const k=d.g.id+'>'+d.de, on=!st.quitar.has(k);
        return '<div class="row" data-k="'+esc(k)+'" role="button" tabindex="0" style="opacity:'+(on?1:.45)+'"><div class="main"><div class="t">'+(on?'✓ ':'')+esc(d.g.concepto)+(d.nota?' <span class="sub">· '+esc(d.nota)+'</span>':'')+'</div><div class="m"><span>'+fd(d.g.fecha)+'</span><span>'+esc(fondo(d.g.fondo).nombre)+'</span>'+(st.para==='todos'?'<span>'+esc(destinoNombre(d.de))+'</span>':'')+'</div></div><div class="amt">'+money(d.monto)+'</div></div>'; }).join(''):'<div class="empty">Nada pendiente con estos filtros.</div>';
      if(!editado) $('#b-t',sh).value=texto();
      $('#b-wa',sh).href='https://wa.me/?text='+encodeURIComponent($('#b-t',sh).value);
      sh.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{ st.para=b.dataset.p; st.fondos=null; st.quitar.clear(); editado=false; draw(); });
      sh.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{ const all=[...new Set(base().map(d=>d.g.fondo))]; if(!st.fondos) st.fondos=new Set(all); st.fondos.has(b.dataset.f)?st.fondos.delete(b.dataset.f):st.fondos.add(b.dataset.f); editado=false; draw(); });
      sh.querySelectorAll('[data-k]').forEach(r=>{ const t=()=>{ st.quitar.has(r.dataset.k)?st.quitar.delete(r.dataset.k):st.quitar.add(r.dataset.k); editado=false; draw(); }; r.onclick=t; r.onkeydown=e=>{if(e.key==='Enter')t();}; });
    };
    const texto=()=>{
      const ds=elegidos(); const L=[]; const yo=miembro(S.yo);
      const per = st.periodo==='corte' ? (()=>{const e=ecs.find(x=>x.key===st.ec); return e?' del corte '+fd(e.corte)+' de '+e.tarjeta.nombre:'';})() : st.periodo==='rango' ? (st.desde?' del '+fd(st.desde):'')+(st.hasta?' al '+fd(st.hasta):'') : '';
      const grupos={}; ds.forEach(d=>(grupos[d.de]=grupos[d.de]||[]).push(d));
      const ks=Object.keys(grupos);
      if(!ks.length) return 'No hay gastos seleccionados.';
      if(st.para!=='todos') L.push('Hola, te paso los gastos pendientes'+per+' ('+fdl(hoy())+'). Los pagó '+yo+':');
      else L.push('Gastos pendientes de cobrar'+per+' ('+fdl(hoy())+'), pagados por '+yo+':');
      ks.forEach(k=>{
        const g=grupos[k].sort((a,b)=>a.g.fecha.localeCompare(b.g.fecha));
        if(st.para==='todos'){ L.push(''); L.push('*'+destinoNombre(k)+'*'); } else L.push('');
        g.forEach(d=>{ const f=fondo(d.g.fondo); const parte = d.pct<100 ? ' (tu parte, '+d.pct+'%)' : ''; L.push('• '+fd(d.g.fecha)+' · '+d.g.concepto+(d.nota?' ('+d.nota+')':'')+': '+money(d.monto)+parte+(d.restante>0?' · restan '+money(d.restante):'')); });
        L.push('Total: '+money(g.reduce((s,d)=>s+d.monto,0)));
      });
      if(ks.length>1){ L.push(''); L.push('Total general: '+money(ds.reduce((s,d)=>s+d.monto,0))); }
      return L.join('\n');
    };
    $('#b-per',sh).onchange=e=>{ st.periodo=e.target.value; st.quitar.clear(); editado=false; draw(); };
    $('#b-ec',sh).onchange=e=>{ st.ec=e.target.value; editado=false; draw(); };
    $('#b-d',sh).oninput=e=>{ st.desde=e.target.value; editado=false; draw(); };
    $('#b-h',sh).oninput=e=>{ st.hasta=e.target.value; editado=false; draw(); };
    $('#b-t',sh).oninput=()=>{ editado=true; $('#b-wa',sh).href='https://wa.me/?text='+encodeURIComponent($('#b-t',sh).value); };
    $('#b-c',sh).onclick=()=>{ const t=$('#b-t',sh).value; (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>toast('Copiado')).catch(()=>{ $('#b-t',sh).select(); toast('Selecciona y copia el texto'); }); };
    let armed=false; $('#b-cob',sh).onclick=()=>{ const ds=elegidos(); if(!ds.length) return; if(!armed){ armed=true; $('#b-cob',sh).textContent='Toca otra vez: marcar '+ds.length+' como cobrados'; return; }
      const ids=new Set(ds.map(d=>d.g.id)); D.gastos.forEach(g=>{ if(ids.has(g.id)) marcarCobrado(g); }); persist(); closeSheet(); toast('Marcados como cobrados'); };
    draw();
  });
}
$('#shareBtn').onclick=abrirBalance;

// ---------- arranque ----------
function bienvenida(){
  $('#fab').hidden=true; document.querySelector('nav.tabs').hidden=true; $('#shareBtn').hidden=true;
  $('#whoLine').textContent='Tus datos se guardan solo en este celular';
  view.innerHTML='<div class="section"><div class="card section"><h2>¿Ya tienes un respaldo?</h2><div class="sub">Elige el archivo .json de tu respaldo (de Descargas, Drive o Archivos) para cargar tus tarjetas y gastos.</div><div><button type="button" class="primary" id="w-r">Restaurar respaldo</button></div></div>'+
    '<div class="card section"><h2>Empezar desde cero</h2><div class="sub">Con fondos de Casa, Niños y Básquetbol. Después agregas tus tarjetas.</div><div><button type="button" id="w-n">Empezar</button></div></div></div>';
  $('#w-r').onclick=pedirArchivo;
  $('#w-n').onclick=()=>{ D={version:1,yo:'gabriel',miembros:DEFAULT_CFG.miembros,fondos:DEFAULT_CFG.fondos,tarjetas:[],gastos:[],aportaciones:[],estados:{},respaldo:0}; persist(); };
}
const _persist=persist;
persist=function(){ $('#fab').hidden=false; document.querySelector('nav.tabs').hidden=false; $('#shareBtn').hidden=false; _persist(); };
if(D) sync(); else bienvenida();
try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();

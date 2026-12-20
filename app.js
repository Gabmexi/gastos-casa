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
// Limpia datos que vienen del celular o de un respaldo: tipos correctos y sin HTML en campos que se pintan sin escapar
const txt = (v,max=200) => String(v==null?'':v).slice(0,max);
const num = (v,min,max,def) => { const n=+v; return Number.isFinite(n)?Math.min(max,Math.max(min,n)):def; };
const COLOR_OK = /^#[0-9a-fA-F]{3,8}$/;
function sanear(d){
  ['miembros','fondos','tarjetas','gastos','aportaciones','abonosT','cobros'].forEach(k=>{ if(!Array.isArray(d[k])) d[k]=[]; });
  if(!d.estados || typeof d.estados!=='object' || Array.isArray(d.estados)) d.estados={};
  d.miembros=d.miembros.filter(m=>m&&typeof m==='object'); d.fondos=d.fondos.filter(f=>f&&typeof f==='object');
  d.tarjetas=d.tarjetas.filter(t=>t&&typeof t==='object'); d.gastos=d.gastos.filter(g=>g&&typeof g==='object');
  d.miembros.forEach(m=>{ m.key=txt(m.key,60); m.nombre=txt(m.nombre,60); });
  d.fondos.forEach(f=>{
    f.key=txt(f.key,60); f.nombre=txt(f.nombre,80);
    if(f.icono!=null) f.icono=txt(f.icono,8);
    if(f.color!=null && !COLOR_OK.test(String(f.color))) delete f.color;
    // Ícono de fondos creados antes de que el ícono se guardara en los datos
    if(!f.icono){ const nm=f.nombre.trim().toLowerCase(); f.icono = ICONOS[f.key] || (d.miembros.some(m=>m.nombre.trim().toLowerCase()===nm)?'👤':''); if(!f.icono) delete f.icono; }
  });
  d.tarjetas.forEach(t=>{ t.id=txt(t.id,60); t.nombre=txt(t.nombre,80); t.diaCorte=num(t.diaCorte,1,31,1); t.diaPago=num(t.diaPago,1,31,1); });
  d.gastos.forEach(g=>{ g.id=txt(g.id,60); g.concepto=txt(g.concepto,200); g.monto=num(g.monto,-1e9,1e9,0); g.msi=num(g.msi,1,48,1); if(g.cobradas!=null) g.cobradas=num(g.cobradas,0,48,0); });
  if(typeof d.yo!=='string') d.yo=(d.miembros[0]||{}).key||'';
  return d;
}
function sync(){
  sanear(D);
  S.cfg={miembros:D.miembros,fondos:D.fondos}; S.yo=D.yo; S.tarjetas=D.tarjetas;
  S.gastos=D.gastos.filter(g=>g.fondo!=='personal');
  S.priv=D.gastos.filter(g=>g.fondo==='personal').map(g=>Object.assign({},g,{_priv:true}));
  (D.fondos||[]).forEach(f=>{ if(f.key==='papa' && f.sinSaldo==null) f.sinSaldo=true; });
  D.abonosT=D.abonosT||[]; D.cobros=D.cobros||[]; D.aportaciones=D.aportaciones||[]; D.estados=D.estados||{};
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
  miembros:[{key:'p1',nombre:'Yo'},{key:'p2',nombre:'Mi pareja'}],
  fondos:[
    {key:'casa',nombre:'Gasto de casa',tipo:'bolsa',quincenal:{p1:0,p2:0}},
    {key:'ninos',nombre:'Hijos',tipo:'bolsa',quincenal:{p1:0,p2:0}},
    {key:'compartido',nombre:'Compartido',tipo:'reparto',reparto:{p1:50,p2:50}}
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
  const ab=g.abonos||{};
  if(f.tipo==='bolsa'){ const de='fondo:'+f.key, mo=r2(base-(+ab[de]||0)); return mo>0.004?[Object.assign({de, a:g.pago, monto:mo, g, pct:100, restante:q?q.restante:0},extra)]:[]; }
  const rep=f.reparto||{}; const out=[];
  cfg().miembros.forEach(m=>{ if(m.key!==g.pago){ const p=+rep[m.key]||0; const mo=r2(base*p/100-(+ab[m.key]||0)); if(p>0 && mo>0.004) out.push(Object.assign({de:m.key,a:g.pago,monto:mo,g,pct:p,restante:q?r2(q.restante*p/100):0},extra)); }});
  return out;
}
function marcarCobrado(g){ g.abonos={}; const q=cuotasACobrar(g); if(q && q.hasta<q.n){ g.cobradas=q.hasta; } else { g.cobro='cobrado'; if(q) g.cobradas=q.n; } }
function pendientes(){ return S.gastos.flatMap(deudasDe); }
function saldoFondo(f){
  const ap=S.aport.filter(a=>a.fondo===f.key).reduce((s,a)=>s+(+a.monto||0),0);
  const gs=S.gastos.filter(g=>g.fondo===f.key);
  const usados=r2(gs.reduce((s,g)=>s+(g.metodo==='fondo'?(+g.monto||0):reembolsado(g)),0));
  const pend=r2(gs.flatMap(deudasDe).filter(d=>d.de==='fondo:'+f.key).reduce((s,d)=>s+d.monto,0));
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

// ---------- íconos, colores y abonos ----------
const ICONOS=Object.assign(Object.create(null),{casa:'🏠',ninos:'👧',basquet:'🏀',pasteles:'🎂',papa:'👴',compartido:'🤝',personal:'🔒'});
const iconoFondo = k => { const f=fondo(k); return esc((f&&f.icono) || ICONOS[k] || '💰'); };
const PALETA=['#2A9D8F','#E9C46A','#E76F51','#5B7FDB','#9B5DE5','#F4A261','#43AA8B','#D65DB1','#8D99AE','#F94144'];
const colorFondo = k => { if(k==='personal') return '#8D99AE'; const i=cfg().fondos.findIndex(f=>f.key===k); const c=fondo(k).color; return (c&&COLOR_OK.test(c)?c:null)||PALETA[(i<0?9:i)%PALETA.length]; };
const PLASTICOS=[['#4B2A86','#8A4FD8'],['#0B5D51','#25A18E'],['#7A2E1C','#D9643A'],['#1F3B73','#4E7AD9'],['#3C3C3C','#7A7A7A'],['#7A5A00','#D4A017']];
const plastico = t => { const i=Math.max(0,S.tarjetas.findIndex(x=>x.id===t.id)); const p=PLASTICOS[i%PLASTICOS.length]; return 'linear-gradient(135deg,'+p[0]+','+p[1]+')'; };
const abonosDeEc = k => (D.abonosT||[]).filter(a=>a.key===k);
const abonadoEc = k => r2(abonosDeEc(k).reduce((s,a)=>s+(+a.monto||0),0));
const restanteEc = ec => Math.max(0, r2(ec.total-abonadoEc(ec.key)));
const ecPagado = ec => pagado(ec) || restanteEc(ec)<=0.004;
const enMes = (fecha,y,m) => { const d=parse(fecha); return d.getFullYear()===y && d.getMonth()===m; };
const MESES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];

// lo que ya te regresaron de un gasto (para el saldo de los fondos)
function reembolsado(g){
  if(g.metodo==='fondo') return 0;
  if(g.cobro==='cobrado') return +g.monto||0;
  let r=Object.values(g.abonos||{}).reduce((s,v)=>s+(+v||0),0);
  const t=tarjeta(g.tarjeta); if(t && g.metodo==='tarjeta' && +g.msi>1 && +g.cobradas>0){ r+=cargos(g,t).slice(0,+g.cobradas).reduce((s,c)=>s+c.monto,0); }
  return r2(r);
}
// cobro (abono) de alguien: se aplica a sus gastos pendientes del más viejo al más nuevo
function aplicarCobro(de, monto, fecha){
  let rest=r2(monto);
  const ds=pendientes().filter(d=>d.de===de).sort((a,b)=>a.g.fecha.localeCompare(b.g.fecha));
  const cubiertos=[];
  for(const d of ds){
    if(rest<=0.004) break;
    if(rest>=d.monto-0.004){ rest=r2(rest-d.monto); const g=d.g; g.abonos={}; marcarCobrado(g); cubiertos.push(g.concepto); }
    else { const g=d.g; g.abonos=Object.assign({},g.abonos); g.abonos[de]=r2((+g.abonos[de]||0)+rest); rest=0; }
  }
  (D.cobros=D.cobros||[]).push({id:nid(),de,monto:r2(monto),fecha,sobrante:rest});
  persist();
  return {rest,cubiertos};
}

// ---------- gráficas (SVG) ----------
function dona(items, total, centro){
  const R=54, C=2*Math.PI*R; let off=0;
  const arcs = total>0 ? items.map(it=>{ const len=C*it.v/total; const s='<circle r="'+R+'" cx="70" cy="70" fill="none" stroke="'+it.c+'" stroke-width="18" stroke-dasharray="'+Math.max(0,len-1.5)+' '+(C-len+1.5)+'" stroke-dashoffset="'+(-off)+'" transform="rotate(-90 70 70)"><title>'+esc(it.n)+'</title></circle>'; off+=len; return s; }).join('')
    : '<circle r="'+R+'" cx="70" cy="70" fill="none" stroke="var(--sunk)" stroke-width="18"/>';
  return '<svg viewBox="0 0 140 140" class="dona" role="img" aria-label="Gastos por fondo">'+arcs+'<text x="70" y="66" text-anchor="middle" class="dn-l">'+esc(centro[0])+'</text><text x="70" y="86" text-anchor="middle" class="dn-v">'+esc(centro[1])+'</text></svg>';
}
function barrasMeses(cols){ // cols: [{label, parts:[{v,c,n}]}]
  const W=320,H=150,top=18,bot=22, max=Math.max(1,...cols.map(c=>c.parts.reduce((s,p)=>s+p.v,0)));
  const bw=(W/cols.length)*0.56, gap=W/cols.length;
  let s='<svg viewBox="0 0 '+W+' '+H+'" class="chart" role="img" aria-label="Pagos de tarjeta por mes">';
  s+='<line x1="0" x2="'+W+'" y1="'+(H-bot)+'" y2="'+(H-bot)+'" stroke="var(--line)"/>';
  cols.forEach((c,i)=>{
    const x=i*gap+(gap-bw)/2; let y=H-bot; const tot=c.parts.reduce((a,p)=>a+p.v,0);
    c.parts.forEach(p=>{ const h=(H-top-bot)*p.v/max; y-=h; s+='<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,h).toFixed(1)+'" rx="3" fill="'+p.c+'"><title>'+esc(p.n)+' '+money(p.v)+'</title></rect>'; });
    if(tot>0) s+='<text x="'+(x+bw/2).toFixed(1)+'" y="'+(y-4).toFixed(1)+'" text-anchor="middle" class="ch-v">'+esc(corto(tot))+'</text>';
    s+='<text x="'+(x+bw/2).toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle" class="ch-l">'+esc(c.label)+'</text>';
  });
  return s+'</svg>';
}
function barrasDias(vals, labels, hoyIdx){
  const W=320,H=110,bot=18,top=8, max=Math.max(1,...vals), n=vals.length, gap=W/n, bw=Math.max(2,gap*0.62);
  let s='<svg viewBox="0 0 '+W+' '+H+'" class="chart" role="img" aria-label="Gasto por día">';
  s+='<line x1="0" x2="'+W+'" y1="'+(H-bot)+'" y2="'+(H-bot)+'" stroke="var(--line)"/>';
  vals.forEach((v,i)=>{ const h=(H-top-bot)*v/max; const x=i*gap+(gap-bw)/2; s+='<rect x="'+x.toFixed(1)+'" y="'+(H-bot-h).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+h.toFixed(1)+'" rx="1.5" fill="'+(i===hoyIdx?'var(--warn)':'var(--accent)')+'" opacity="'+(v>0?1:0)+'"><title>'+esc(labels[i])+' '+money(v)+'</title></rect>'; });
  [0,Math.floor(n/2),n-1].forEach(i=>{ s+='<text x="'+(i*gap+gap/2).toFixed(1)+'" y="'+(H-4)+'" text-anchor="middle" class="ch-l">'+esc(labels[i])+'</text>'; });
  return s+'</svg>';
}
const corto = v => v>=1000 ? '$'+(Math.round(v/100)/10)+'k' : '$'+Math.round(v);

// ---------- dashboard ----------
function vResumen(){
  const today=hoy(), y=today.getFullYear(), m=today.getMonth();
  const deu=resumenDeudas(); const totalPend=r2(deu.reduce((s,d)=>s+d.monto,0));
  const ecsAll=estadosCuenta();
  const proxEc=ecsAll.filter(e=>!ecPagado(e) && e.pago>=new Date(y,m,today.getDate()-3));
  const prox=proxEc[0];
  const msi=todosGastos().map(g=>({g,d:deudaMSI(g)})).filter(x=>x.d&&x.d.restante>0);
  const totalMsi=r2(msi.reduce((s,x)=>s+x.d.restante,0)), cuotas=msi.reduce((s,x)=>s+x.d.faltan,0);
  const gMes=D.gastos.filter(g=>enMes(g.fecha,y,m)), gAnt=D.gastos.filter(g=>enMes(g.fecha,m?y:y-1,m?m-1:11));
  const totMes=r2(gMes.reduce((s,g)=>s+(+g.monto||0),0)), totAnt=r2(gAnt.reduce((s,g)=>s+(+g.monto||0),0));
  let h='<div class="chips"><button type="button" class="primary" id="qAdd">+ Agregar gasto</button><button type="button" id="qBk">Respaldar</button></div>';

  // alertas de fondos
  const alertas=cfg().fondos.filter(f=>f.tipo==='bolsa'&&!f.sinSaldo).map(f=>({f,s:saldoFondo(f)})).filter(x=>x.s.ap>0 && x.s.libre<x.s.ap*0.2);
  if(alertas.length) h+='<div class="notice n-warn">'+alertas.map(x=>iconoFondo(x.f.key)+' <b>'+esc(x.f.nombre)+'</b> '+(x.s.libre<0?'está en negativo: ':'le queda poco: ')+money(x.s.libre)).join('<br>')+'</div>';

  // KPIs
  h+='<div class="kpis">';
  if(prox){ const dias=Math.round((prox.pago-today)/864e5); const cls=dias<=3?'k-bad':dias<=7?'k-warn':'';
    h+='<button type="button" class="kpi '+cls+'" data-tarjeta-det="'+esc(prox.tarjeta.id)+'"><span class="k-ic">💳</span><span class="k-t">Próximo pago</span><span class="k-v">'+money(restanteEc(prox))+'</span><span class="k-s">'+esc(prox.tarjeta.nombre)+' · '+fd(prox.pago)+' · '+(dias<0?'vencido':dias===0?'hoy':'en '+dias+' d')+'</span></button>'; }
  else h+='<div class="kpi"><span class="k-ic">💳</span><span class="k-t">Próximo pago</span><span class="k-v">$0</span><span class="k-s">Sin pagos pendientes</span></div>';
  const maxD=Math.max(1,...deu.map(d=>d.monto));
  h+='<div class="kpi"><span class="k-ic">🤝</span><span class="k-t">Te deben</span><span class="k-v">'+money(totalPend)+'</span><span class="k-bars">'+deu.slice().sort((a,b)=>b.monto-a.monto).slice(0,4).map(d=>'<span class="kb"><span class="kb-n">'+esc(d.de.startsWith('fondo:')?fondo(d.de.slice(6)).nombre:miembro(d.de))+'</span><span class="bar"><i style="width:'+Math.round(d.monto/maxD*100)+'%;background:'+(d.de.startsWith('fondo:')?colorFondo(d.de.slice(6)):'var(--warn)')+'"></i></span></span>').join('')+'</span></div>';
  h+='<div class="kpi"><span class="k-ic">📆</span><span class="k-t">Deuda a meses</span><span class="k-v">'+money(totalMsi)+'</span><span class="k-s">'+cuotas+' mensualidad'+(cuotas===1?'':'es')+' por pagar</span></div>';
  const dif=totAnt>0?Math.round((totMes-totAnt)/totAnt*100):null;
  h+='<div class="kpi"><span class="k-ic">🛒</span><span class="k-t">Gastado en '+MESES[m]+'</span><span class="k-v">'+money(totMes)+'</span><span class="k-s">'+(dif==null?'Sin datos del mes pasado':(dif>0?'▲ '+dif+'%':'▼ '+Math.abs(dif)+'%')+' vs '+MESES[m?m-1:11]+' ('+money(totAnt)+')')+'</span></div>';
  h+='</div>';

  // fondos tipo bolsa
  const bolsas=cfg().fondos.filter(f=>f.tipo==='bolsa'&&!f.sinSaldo);
  if(bolsas.length){
    h+='<section class="section"><div class="sec-head"><h2>Fondos</h2></div><div class="fgrid">';
    bolsas.forEach(f=>{ const s=saldoFondo(f); const usado=s.ap>0?Math.min(100,Math.max(0,Math.round((s.ap-s.libre)/s.ap*100))):(s.pend>0?100:0); const col=s.libre<0||usado>=90?'var(--bad)':usado>=70?'var(--warn)':'var(--ok)';
      h+='<div class="fcard" data-fondo-det="'+esc(f.key)+'" role="button" tabindex="0"><div class="fc-h"><span class="fc-ic" style="background:'+colorFondo(f.key)+'22">'+iconoFondo(f.key)+'</span><span class="fc-n">'+esc(f.nombre)+'</span></div><div class="fc-v" style="color:'+(s.libre<0?'var(--bad)':'var(--ink)')+'">'+money(s.libre)+'</div><div class="bar"><i style="width:'+usado+'%;background:'+col+'"></i></div><div class="sub">'+(s.ap>0?usado+'% usado de '+money(s.ap):'Sin depósitos')+(s.pend>0?' · te debe '+money(s.pend):'')+'</div><div class="chips"><button type="button" class="small primary" data-depositar="'+esc(f.key)+'">Depositar</button>'+(s.pend>0?'<button type="button" class="small" data-cobrar="fondo:'+esc(f.key)+'">Cobrar</button>':'')+'</div></div>'; });
    h+='</div></section>';
  }

  // dona por fondo (mes elegido)
  if(S.donaMes==null) S.donaMes = D.gastos.some(g=>enMes(g.fecha,y,m)) ? 0 : 1;
  const dm=S.donaMes; const dy=dm?(m?y:y-1):y, dmm=dm?(m?m-1:11):m;
  const gD=D.gastos.filter(g=>enMes(g.fecha,dy,dmm)); const pf={}; gD.forEach(g=>pf[g.fondo]=(pf[g.fondo]||0)+(+g.monto||0));
  const items=Object.keys(pf).sort((a,b)=>pf[b]-pf[a]).map(k=>({k,n:fondo(k).nombre,v:pf[k],c:colorFondo(k)})); const tD=items.reduce((s,i)=>s+i.v,0);
  h+='<section class="section"><div class="sec-head"><h2>¿En qué se va?</h2><div class="chips"><button type="button" class="chip small" data-dmes="0" aria-pressed="'+(!dm)+'">'+MESES[m]+'</button><button type="button" class="chip small" data-dmes="1" aria-pressed="'+(!!dm)+'">'+MESES[m?m-1:11]+'</button></div></div><div class="card dgrid">'+dona(items,tD,['Total',corto(tD)])+'<div class="legend">'+(items.length?items.map(i=>'<div class="lg"><span class="lg-d" style="background:'+i.c+'"></span><span class="lg-n">'+iconoFondo(i.k)+' '+esc(i.n)+'</span><span class="lg-v">'+money(i.v)+'</span><span class="lg-p">'+Math.round(i.v/tD*100)+'%</span></div>').join(''):'<div class="sub">Sin gastos en '+MESES[dmm]+'.</div>')+'</div></div></section>';

  // barras: pagos de tarjeta próximos 6 meses
  const cols=[]; for(let i=0;i<6;i++){ const mm=(m+i)%12, yy=y+Math.floor((m+i)/12); const parts=S.tarjetas.map(t=>{ const v=ecsAll.filter(e=>e.tarjeta.id===t.id && e.pago.getFullYear()===yy && e.pago.getMonth()===mm && !ecPagado(e)).reduce((s,e)=>s+restanteEc(e),0); return {v,c:PLASTICOS[S.tarjetas.indexOf(t)%PLASTICOS.length][1],n:t.nombre}; }).filter(p=>p.v>0); cols.push({label:MESES[mm],parts}); }
  h+='<section class="section"><div class="sec-head"><h2>Pagos de tarjeta</h2><span class="sub">próximos 6 meses</span></div><div class="card">'+barrasMeses(cols)+'<div class="legend row-l">'+S.tarjetas.map((t,i)=>'<span class="lg"><span class="lg-d" style="background:'+PLASTICOS[i%PLASTICOS.length][1]+'"></span><span class="lg-n">'+esc(t.nombre)+'</span></span>').join('')+'</div></div></section>';

  // barras por día (últimos 30 días)
  const vals=[],labs=[]; for(let i=29;i>=0;i--){ const d=new Date(y,m,today.getDate()-i); const k=ymd(d); vals.push(D.gastos.filter(g=>g.fecha===k).reduce((s,g)=>s+(+g.monto||0),0)); labs.push(d.getDate()+' '+MESES[d.getMonth()]); }
  h+='<section class="section"><div class="sec-head"><h2>Gasto por día</h2><span class="sub">últimos 30 días · '+money(vals.reduce((a,b)=>a+b,0))+'</span></div><div class="card">'+barrasDias(vals,labs,29)+'</div></section>';

  // pendientes de cobrar
  h+='<section class="section"><div class="sec-head"><h2>Pendiente de cobrar</h2><span class="sub num">'+money(totalPend)+'</span></div><div class="list">';
  if(!deu.length) h+='<div class="empty">Nadie te debe nada.</div>';
  deu.forEach(d=>{ const ic=d.de.startsWith('fondo:')?iconoFondo(d.de.slice(6)):'👤';
    h+='<div class="row"><span class="ric">'+ic+'</span><div class="main"><div class="t">'+esc(miembro(d.a))+' cobra a '+esc(nomDe(d.de))+'</div><div class="m">'+d.items.map(i=>esc(i.g.concepto)+(i.nota?' ('+esc(i.nota)+')':'')+' '+money(i.monto)).join(' · ')+'</div></div><div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><div class="amt" style="color:var(--warn)">'+money(d.monto)+'</div><button type="button" class="small" data-cobrar="'+esc(d.de)+'">Cobrar</button></div></div>'; });
  h+='</div></section>';

  // MSI
  h+='<section class="section"><div class="sec-head"><h2>Meses sin intereses</h2><span class="sub num">'+money(totalMsi)+'</span></div><div class="list">';
  if(!msi.length) h+='<div class="empty">No hay compras a meses.</div>';
  msi.forEach(({g,d})=>{ const pct=Math.round((d.n-d.faltan)/d.n*100);
    h+='<div class="row" data-gasto="'+esc(g.id)+'" data-priv="'+(g._priv?1:0)+'" role="button" tabindex="0"><span class="ric">'+iconoFondo(g.fondo)+'</span><div class="main"><div class="t">'+esc(g.concepto)+(g._priv?' <span class="pill p-priv">Privado</span>':'')+'</div><div class="m"><span>'+money(d.mensual)+'/mes</span><span>faltan '+d.faltan+' de '+d.n+'</span>'+(d.prox?'<span>próx. '+fd(d.prox.pago)+'</span>':'')+'</div><div class="bar" style="margin-top:6px"><i style="width:'+pct+'%"></i></div></div><div class="amt">'+money(d.restante)+'</div></div>'; });
  h+='</div></section>';
  return h;
}

function vTarjetas(){
  const today=hoy(); const ecsAll=estadosCuenta();
  let h='<section class="section"><div class="sec-head"><h2>Tarjetas</h2><button type="button" class="small" id="addTarjeta">+ Tarjeta</button></div>';
  if(!S.tarjetas.length) h+='<div class="list"><div class="empty">Agrega tus tarjetas con su día de corte y de pago.</div></div>';
  S.tarjetas.forEach(t=>{
    const c=corteDe(ymd(today),t), p=pagoDe(c,t);
    const deuda=r2(ecsAll.filter(e=>e.tarjeta.id===t.id && !ecPagado(e)).reduce((s,e)=>s+restanteEc(e),0));
    const prox=ecsAll.find(e=>e.tarjeta.id===t.id && !ecPagado(e) && e.pago>=new Date(today.getFullYear(),today.getMonth(),today.getDate()-3));
    h+='<div class="plastic" style="background:'+plastico(t)+'" data-tarjeta-det="'+esc(t.id)+'" role="button" tabindex="0"><div class="pl-top"><span class="pl-n">'+esc(t.nombre)+'</span><span class="pl-chip"></span></div>'+
      '<div class="pl-mid"><span class="pl-l">Próximo pago</span><span class="pl-v">'+(prox?money(restanteEc(prox)):'$0.00')+'</span><span class="pl-l">'+(prox?fdl(prox.pago):'sin pagos')+'</span></div>'+
      '<div class="pl-bot"><span>Corte '+(+t.diaCorte)+' · Pago '+(+t.diaPago)+'</span><span>Deuda '+money(deuda)+'</span></div></div>'+
      '<div class="sub" style="margin-top:-12px">Hoy compras → corte '+fd(c)+' → pagas '+fd(p)+'</div>';
  });
  return h+'</section>';
}

function vFondos(){
  let h='<section class="section"><div class="sec-head"><h2>Fondos</h2><button type="button" class="small" id="addFondo">+ Fondo</button></div><div class="list">';
  cfg().fondos.forEach(f=>{
    const s=f.tipo==='bolsa'?saldoFondo(f):null; if(s&&f.sinSaldo){ s.libre=-s.pend; }
    h+='<div class="row" data-fondo-det="'+esc(f.key)+'" role="button" tabindex="0"><span class="ric" style="background:'+colorFondo(f.key)+'22">'+iconoFondo(f.key)+'</span><div class="main"><div class="t">'+esc(f.nombre)+'</div><div class="m">'+(f.tipo==='bolsa'?(f.sinSaldo?'Te reembolsa lo que pagas por él':'Bolsa')+(s.pend>0?' · te debe '+money(s.pend):''):'Reparto: '+cfg().miembros.map(m=>esc(m.nombre)+' '+((f.reparto||{})[m.key]||0)+'%').join(' · '))+'</div></div><div class="amt" style="color:'+(s&&s.libre<0?'var(--bad)':'var(--ink)')+'">'+(s?money(s.libre):'')+'</div></div>';
  });
  h+='</div><div class="sub">Toca un fondo para ver sus movimientos, depositar o cobrarle.</div></section>';
  h+='<div class="card section" style="gap:8px"><h2>💾 Respaldo</h2><div class="sub">Tus datos se guardan solo en este celular. Respalda seguido y guarda el archivo en Drive.</div><div class="sub">'+(D.respaldo?'Último respaldo: '+fdl(new Date(D.respaldo)):'Aún no hay respaldo.')+'</div><div class="chips"><button type="button" class="small primary" id="bkSave">Respaldar</button><button type="button" class="small" id="bkLoad">Restaurar</button><button type="button" class="small" id="bkImp">Importar gastos</button></div></div>';
  h+='<div class="card section" style="gap:8px"><h2>👥 Personas</h2>'+cfg().miembros.map(m=>'<div class="kv"><span>'+esc(m.nombre)+'</span><button type="button" class="small" data-edit-miembro="'+esc(m.key)+'">Renombrar</button></div>').join('')+'</div>';
  return h;
}

// ---------- detalles ----------
function detalleTarjeta(id){
  const t=tarjeta(id); if(!t) return; const today=hoy();
  const ecs=estadosCuenta().filter(e=>e.tarjeta.id===id);
  const pend=ecs.filter(e=>!ecPagado(e)), hist=ecs.filter(e=>ecPagado(e)).slice(-3).reverse();
  const deuda=r2(pend.reduce((s,e)=>s+restanteEc(e),0));
  const msiRest=r2(todosGastos().filter(g=>g.tarjeta===id).map(deudaMSI).filter(Boolean).reduce((s,d)=>s+d.restante,0));
  const fila=e=>{ const ab=abonadoEc(e.key), rest=restanteEc(e), pg=ecPagado(e), dias=Math.round((e.pago-today)/864e5);
    return '<details class="ec"'+(e===pend[0]?' open':'')+'><summary><span class="main"><span class="t">Paga '+fdl(e.pago)+' '+(pg?'<span class="pill p-ok">Pagado</span>':dias<0?'<span class="pill p-warn">Vencido</span>':'<span class="pill p-mute">en '+dias+' d</span>')+'</span><span class="m">corte '+fd(e.corte)+' · '+e.items.length+' cargo'+(e.items.length>1?'s':'')+(ab>0?' · abonado '+money(ab):'')+'</span></span><span class="amt">'+money(pg?e.total:rest)+'</span></summary>'+
      e.items.map(i=>'<div class="kv sm" data-gasto="'+esc(i.gasto.id)+'" data-priv="'+(i.gasto._priv?1:0)+'" role="button" tabindex="0"><span>'+iconoFondo(i.gasto.fondo)+' '+esc(i.gasto.concepto)+(i.n>1?' <span class="sub">('+i.k+'/'+i.n+')</span>':'')+'</span><span>'+money(i.monto)+'</span></div>').join('')+
      (abonosDeEc(e.key).length?'<div class="sub">Abonos: '+abonosDeEc(e.key).map(a=>fd(a.fecha)+' '+money(a.monto)).join(' · ')+'</div>':'')+
      '<div class="chips" style="margin-top:8px">'+(pg?'':'<button type="button" class="small primary" data-abonar="'+esc(e.key)+'">Registrar pago</button>')+'<button type="button" class="small" data-pagar="'+esc(e.key)+'">'+(pagado(e)?'Desmarcar pagado':'Marcar pagado completo')+'</button></div></details>'; };
  openSheet('<div class="sec-head"><h2>Tarjeta</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="plastic" style="background:'+plastico(t)+'"><div class="pl-top"><span class="pl-n">'+esc(t.nombre)+'</span><span class="pl-chip"></span></div><div class="pl-mid"><span class="pl-l">Deuda total</span><span class="pl-v">'+money(deuda)+'</span><span class="pl-l">de ella a meses: '+money(msiRest)+'</span></div><div class="pl-bot"><span>Titular '+esc(miembro(t.titular))+'</span><span>Corte '+(+t.diaCorte)+' · Pago '+(+t.diaPago)+'</span></div></div>'+
    '<h2 style="margin-top:6px">Por pagar</h2>'+(pend.length?pend.map(fila).join(''):'<div class="sub">Todo pagado 🎉</div>')+
    (hist.length?'<h2 style="margin-top:6px">Pagados</h2>'+hist.map(fila).join(''):'')+
    '<div class="chips" style="justify-content:flex-end"><button type="button" class="small" id="t-edit">Editar tarjeta</button></div>',
  sh=>{
    $('#x',sh).onclick=closeSheet; $('#t-edit',sh).onclick=()=>formTarjeta(t);
    sh.querySelectorAll('[data-abonar]').forEach(b=>b.onclick=()=>formAbonoTarjeta(b.dataset.abonar));
    sh.querySelectorAll('[data-pagar]').forEach(b=>b.onclick=()=>{ togglePagado(b.dataset.pagar); detalleTarjeta(id); });
    sh.querySelectorAll('[data-gasto]').forEach(r=>r.onclick=()=>{ const g=todosGastos().find(x=>x.id===r.dataset.gasto); if(g) detalleGasto(g); });
  });
}
function formAbonoTarjeta(key){
  const ec=estadosCuenta().find(e=>e.key===key); if(!ec) return; const rest=restanteEc(ec);
  openSheet('<div class="sec-head"><h2>Pago a '+esc(ec.tarjeta.nombre)+'</h2><button type="button" class="small" id="x">Cancelar</button></div><div class="sub">Estado de cuenta que vence el '+fdl(ec.pago)+'. Falta pagar '+money(rest)+'.</div>'+
    '<div class="grid2"><div class="field"><label for="ab-m">Monto pagado</label><input id="ab-m" type="number" inputmode="decimal" step="0.01" min="0" value="'+rest+'"></div><div class="field"><label for="ab-f">Fecha</label><input id="ab-f" type="date" value="'+ymd(hoy())+'"></div></div>'+
    '<div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="ab-s">Guardar pago</button></div>',
  sh=>{ $('#x',sh).onclick=()=>detalleTarjeta(ec.tarjeta.id); $('#ab-s',sh).onclick=()=>{ const m=r2(+$('#ab-m',sh).value||0); if(!(m>0)) return toast('Escribe el monto'); (D.abonosT=D.abonosT||[]).push({id:nid(),key,tarjeta:ec.tarjeta.id,monto:m,fecha:$('#ab-f',sh).value}); persist(); toast(m>=rest-0.004?'Pago completo registrado':'Abono registrado. Faltan '+money(rest-m)); detalleTarjeta(ec.tarjeta.id); }; });
}
function detalleGasto(g){
  const f=fondo(g.fondo), t=tarjeta(g.tarjeta), cs=t?cargos(g,t):[]; const debe=deudasDe(g);
  let h='<div class="sec-head"><h2>'+iconoFondo(g.fondo)+' '+esc(g.concepto)+'</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="big">'+money(g.monto)+'</div>'+
    '<div class="card"><div class="kv"><span>Fecha</span><span>'+fdl(g.fecha)+'</span></div>'+(g.lugar?'<div class="kv"><span>Lugar</span><span>'+esc(g.lugar)+'</span></div>':'')+
    '<div class="kv"><span>Fondo</span><span>'+esc(f.nombre)+'</span></div><div class="kv"><span>Pagó</span><span>'+esc(miembro(g.pago))+'</span></div>'+
    '<div class="kv"><span>Con</span><span>'+(g.metodo==='tarjeta'?esc(t?t.nombre:'Tarjeta')+(+g.msi>1?' · '+(+g.msi)+' MSI':''):g.metodo==='fondo'?'Dinero del fondo':'Su dinero')+'</span></div>'+
    (cs.length===1?'<div class="kv"><span>Corte / pago</span><span>'+fd(cs[0].corte)+' → '+fd(cs[0].pago)+'</span></div>':'')+'</div>';
  if(cs.length>1){ const hechas=+g.cobradas||0; h+='<h2>Mensualidades</h2><div class="card">'+cs.map((c,i)=>{ const pagTar=ecPagado({key:estKey(t.id,c.pago),total:Infinity})||c.pago<hoy(); return '<div class="kv sm"><span>'+c.k+'/'+c.n+' · '+fd(c.pago)+' '+(pagTar?'<span class="pill p-ok">Pagada</span>':'')+(g.fondo!=='personal'&&g.cobro!=='na'&&g.metodo!=='fondo'?(i<hechas||g.cobro==='cobrado'?' <span class="pill p-acc">Cobrada</span>':''):'')+'</span><span>'+money(c.monto)+'</span></div>'; }).join('')+'</div>'; }
  if(g.fondo==='personal') h+='<div class="notice n-info">🔒 Gasto personal: no entra al balance ni se comparte.</div>';
  else if(g.cobro==='cobrado') h+='<div class="notice n-info">✅ Ya se cobró completo.</div>';
  else if(g.cobro==='na'||g.metodo==='fondo') h+='<div class="sub">No hay nada que cobrar.</div>';
  else h+='<h2>Por cobrar ahora</h2><div class="card">'+(debe.length?debe.map(d=>'<div class="kv"><span>'+esc(nomDe(d.de))+(d.nota?' <span class="sub">('+esc(d.nota)+')</span>':'')+'</span><span style="color:var(--warn)">'+money(d.monto)+'</span></div>'+((g.abonos||{})[d.de]?'<div class="sub">Ya abonó '+money(g.abonos[d.de])+'</div>':'')+(d.restante>0?'<div class="sub">Después restan '+money(d.restante)+'</div>':'')).join(''):'<div class="sub">Nada por ahora; las siguientes mensualidades se cobran cuando toque pagarlas.</div>')+'</div>';
  h+='<div class="chips" style="justify-content:space-between">'+(debe.length?'<button type="button" class="small" id="gd-cob">Marcar cobrado</button>':'<span></span>')+'<button type="button" class="primary" id="gd-ed">Editar</button></div>';
  openSheet(h, sh=>{ $('#x',sh).onclick=closeSheet; $('#gd-ed',sh).onclick=()=>formGasto(g);
    const cb=$('#gd-cob',sh); if(cb) cb.onclick=()=>{ const real=D.gastos.find(x=>x.id===g.id); if(real){ real.abonos={}; marcarCobrado(real); persist(); toast('Marcado como cobrado'); detalleGasto(D.gastos.find(x=>x.id===g.id)); } }; });
}
function detalleFondo(k){
  const f=cfg().fondos.find(x=>x.key===k); if(!f) return;
  const gs=S.gastos.filter(g=>g.fondo===k);
  let h='<div class="sec-head"><h2>'+iconoFondo(k)+' '+esc(f.nombre)+'</h2><button type="button" class="small" id="x">Cerrar</button></div>';
  if(f.tipo==='bolsa' && f.sinSaldo){
    const s=saldoFondo(f);
    h+='<div class="big" style="color:var(--warn)">'+money(s.pend)+'</div><div class="sub">Te debe por lo que has pagado por él</div><div class="chips">'+(s.pend>0?'<button type="button" class="primary" data-cobrar="fondo:'+esc(k)+'">Registrar cobro</button>':'')+'<button type="button" class="small" id="fd-ed">Editar fondo</button></div>';
    const pend=gs.filter(g=>deudasDe(g).length); h+='<h2>Pendiente</h2><div class="list">'+(pend.length?pend.map(filaGasto).join(''):'<div class="empty">No te debe nada.</div>')+'</div>';
    const cob=(D.cobros||[]).filter(x=>x.de==='fondo:'+k); if(cob.length) h+='<h2>Cobros</h2><div class="card">'+cob.slice().reverse().map(x=>'<div class="kv sm"><span>'+fd(x.fecha)+'</span><span>'+money(x.monto)+'</span></div>').join('')+'</div>';
  } else if(f.tipo==='bolsa'){
    const s=saldoFondo(f); const q=f.quincenal||{};
    h+='<div class="big" style="color:'+(s.libre<0?'var(--bad)':'var(--ink)')+'">'+money(s.libre)+'</div><div class="sub">Disponible después de reembolsarte lo pendiente</div>'+
      '<div class="card"><div class="kv"><span>Depositado</span><span>'+money(s.ap)+'</span></div><div class="kv"><span>Gastado / reembolsado</span><span>'+money(s.usados)+'</span></div><div class="kv"><span>Te debe</span><span style="color:var(--warn)">'+money(s.pend)+'</span></div><div class="kv"><span>Quincena</span><span>'+cfg().miembros.map(m=>esc(m.nombre)+' '+money(q[m.key]||0)).join(' · ')+'</span></div></div>'+
      '<div class="chips"><button type="button" class="primary" data-depositar="'+esc(k)+'">Depositar</button>'+(s.pend>0?'<button type="button" data-cobrar="fondo:'+esc(k)+'">Cobrar al fondo</button>':'')+'<button type="button" class="small" id="fd-ed">Editar fondo</button></div>';
    // estado de cuenta del fondo
    const mov=[];
    S.aport.filter(a=>a.fondo===k).forEach(a=>mov.push({f:a.fecha,t:'Depósito de '+miembro(a.miembro),v:+a.monto}));
    gs.forEach(g=>{ if(g.metodo==='fondo') mov.push({f:g.fecha,t:g.concepto,v:-g.monto}); else { const r=reembolsado(g); if(r>0) mov.push({f:g.fecha,t:'Reembolso: '+g.concepto,v:-r}); } });
    mov.sort((a,b)=>a.f.localeCompare(b.f)); let run=0; mov.forEach(x=>{ run=r2(run+x.v); x.s=run; });
    h+='<h2>Movimientos</h2><div class="card">'+(mov.length?mov.slice().reverse().map(x=>'<div class="kv sm"><span>'+fd(x.f)+' · '+esc(x.t)+'</span><span style="color:'+(x.v>=0?'var(--ok)':'var(--ink)')+'">'+(x.v>=0?'+':'')+money(x.v)+' <span class="sub">'+money(x.s)+'</span></span></div>').join(''):'<div class="sub">Sin movimientos. Registra un depósito.</div>')+'</div>';
    const pend=gs.filter(g=>deudasDe(g).length);
    if(pend.length) h+='<h2>Por reembolsarte</h2><div class="list">'+pend.map(filaGasto).join('')+'</div>';
  } else {
    h+='<div class="sub">Reparto: '+cfg().miembros.map(m=>esc(m.nombre)+' '+((f.reparto||{})[m.key]||0)+'%').join(' · ')+'</div><div class="chips"><button type="button" class="small" id="fd-ed">Editar fondo</button></div>';
    h+='<h2>Gastos</h2><div class="list">'+(gs.length?gs.slice().sort((a,b)=>b.fecha.localeCompare(a.fecha)).map(filaGasto).join(''):'<div class="empty">Sin gastos.</div>')+'</div>';
  }
  openSheet(h, sh=>{ $('#x',sh).onclick=closeSheet; const ed=$('#fd-ed',sh); if(ed) ed.onclick=()=>formFondo(f); bindComunes(sh); });
}
function formDeposito(k){
  const f=fondo(k), q=f.quincenal||{}, conQ=cfg().miembros.some(m=>+q[m.key]>0);
  openSheet('<div class="sec-head"><h2>'+iconoFondo(k)+' Depositar a '+esc(f.nombre)+'</h2><button type="button" class="small" id="x">Cancelar</button></div>'+
    (conQ?'<div class="sub">Ya trae la quincena de cada quien; cambia los montos si hace falta.</div>':'<div class="sub">Escribe cuánto mete cada quien (deja en 0 si no aplica).</div>')+
    '<div class="grid2">'+cfg().miembros.map(m=>'<div class="field"><label for="dp-'+esc(m.key)+'">'+esc(m.nombre)+'</label><input id="dp-'+esc(m.key)+'" type="number" inputmode="decimal" min="0" step="0.01" value="'+(+q[m.key]||'')+'" placeholder="0"></div>').join('')+'</div>'+
    '<div class="field"><label for="dp-f">Fecha</label><input id="dp-f" type="date" value="'+ymd(hoy())+'"></div><div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="dp-s">Guardar depósito</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#dp-s',sh).onclick=()=>{ let tot=0; cfg().miembros.forEach(m=>{ const v=r2(+$('#dp-'+m.key,sh).value||0); if(v>0){ D.aportaciones.push({id:nid(),fondo:k,miembro:m.key,monto:v,fecha:$('#dp-f',sh).value}); tot+=v; } }); if(!tot) return toast('Escribe al menos un monto'); persist(); toast('Depósito de '+money(tot)+' registrado'); detalleFondo(k); }; });
}
function formCobro(de){
  const ds=pendientes().filter(d=>d.de===de).sort((a,b)=>a.g.fecha.localeCompare(b.g.fecha)); const tot=r2(ds.reduce((s,d)=>s+d.monto,0));
  if(!ds.length) return toast('No hay nada por cobrar');
  const esF=de.startsWith('fondo:');
  openSheet('<div class="sec-head"><h2>'+(esF?iconoFondo(de.slice(6))+' Cobrar al fondo '+esc(fondo(de.slice(6)).nombre):'👤 Cobro a '+esc(miembro(de)))+'</h2><button type="button" class="small" id="x">Cancelar</button></div>'+
    '<div class="sub">'+(esF?'Te debe ':'Te debe ')+money(tot)+'. Si te pagan una parte, se aplica primero a lo más viejo.</div>'+
    '<div class="list">'+ds.map(d=>'<div class="kv sm"><span>'+fd(d.g.fecha)+' · '+esc(d.g.concepto)+(d.nota?' ('+esc(d.nota)+')':'')+'</span><span>'+money(d.monto)+'</span></div>').join('')+'</div>'+
    '<div class="grid2"><div class="field"><label for="cb-m">¿Cuánto '+(esF?'sacas del fondo':'te pagó')+'?</label><input id="cb-m" type="number" inputmode="decimal" step="0.01" min="0" value="'+tot+'"></div><div class="field"><label for="cb-f">Fecha</label><input id="cb-f" type="date" value="'+ymd(hoy())+'"></div></div>'+
    '<div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="cb-s">Registrar cobro</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#cb-s',sh).onclick=()=>{ const m=r2(+$('#cb-m',sh).value||0); if(!(m>0)) return toast('Escribe el monto'); const r=aplicarCobro(de,m,$('#cb-f',sh).value); closeSheet(); toast(r.rest>0?'Cobro registrado. Sobraron '+money(r.rest):m>=tot-0.004?'Cobrado completo':'Abono registrado. Falta '+money(tot-m)); }; });
}
function bindComunes(root){
  root.querySelectorAll('[data-depositar]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); formDeposito(b.dataset.depositar); });
  root.querySelectorAll('[data-cobrar]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); formCobro(b.dataset.cobrar); });
  root.querySelectorAll('[data-tarjeta-det]').forEach(b=>{ const go=()=>detalleTarjeta(b.dataset.tarjetaDet); b.onclick=go; b.onkeydown=e=>{ if(e.key==='Enter') go(); }; });
  root.querySelectorAll('[data-fondo-det]').forEach(b=>{ const go=()=>detalleFondo(b.dataset.fondoDet); b.onclick=go; b.onkeydown=e=>{ if(e.key==='Enter') go(); }; });
  root.querySelectorAll('[data-dmes]').forEach(b=>b.onclick=()=>{ S.donaMes=+b.dataset.dmes; render(); });
  root.querySelectorAll('[data-gasto]').forEach(r=>{ const open=()=>{ const g=todosGastos().find(x=>x.id===r.dataset.gasto); if(g) detalleGasto(g); }; r.onclick=open; r.onkeydown=e=>{ if(e.key==='Enter') open(); }; });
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
  if(+g.msi>1) met+=' · '+(+g.msi)+' MSI';
  let estado='';
  if(g.fondo==='personal') estado='<span class="pill p-priv">Privado</span>';
  else if(g.cobro==='pendiente' && g.metodo!=='fondo') estado='<span class="pill p-warn">Por cobrar</span>';
  else if(g.cobro==='cobrado') estado='<span class="pill p-ok">Cobrado</span>';

  return '<div class="row" data-gasto="'+esc(g.id)+'" data-priv="'+(g._priv?1:0)+'" role="button" tabindex="0"><span class="ric" style="background:'+colorFondo(g.fondo)+'22">'+iconoFondo(g.fondo)+'</span>'+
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

function bindView(){
  view.querySelectorAll('[data-yo]').forEach(b=>b.onclick=()=>guardarYo(b.dataset.yo));
  const bk=$('#bkNow',view); if(bk) bk.onclick=respaldar;
  const qa=$('#qAdd',view); if(qa) qa.onclick=()=>formGasto();
  const qb=$('#qBk',view); if(qb) qb.onclick=respaldar;
  const bk2=$('#bkSave',view); if(bk2) bk2.onclick=respaldar;
  const rs=$('#bkLoad',view); if(rs) rs.onclick=()=>pedirArchivo();
  const im=$('#bkImp',view); if(im) im.onclick=()=>pedirImport();
  view.querySelectorAll('[data-filtro]').forEach(b=>b.onclick=()=>{S.filtro=b.dataset.filtro;render();});
  bindComunes(view);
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
function toast(msg){ try{ if(document.activeElement&&document.activeElement.blur) document.activeElement.blur(); }catch(e){} const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(),3500); }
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
    '<div class="grid2"><div class="field"><label for="f-nombre">Nombre</label><input id="f-nombre" value="'+esc(f.nombre)+'" placeholder="Ej. Escuela, Mascotas"></div><div class="field"><label for="f-ic">Ícono (emoji)</label><input id="f-ic" value="'+esc(f.icono||ICONOS[f.key]||'')+'" placeholder="💰" maxlength="4"></div></div>'+
    '<div class="field"><label for="f-tipo">¿Cómo funciona?</label><select id="f-tipo"><option value="bolsa">Bolsa: cada quien aporta y de ahí se paga</option><option value="reparto">Reparto: se divide cada gasto por porcentaje</option></select></div>'+
    '<label id="f-ssbox" style="display:flex;gap:8px;align-items:center;font-size:.9rem"><input type="checkbox" id="f-ss" style="width:auto"'+(f.sinSaldo?' checked':'')+'> Es alguien que me reembolsa (sin saldo propio, p. ej. papá)</label>'+
    '<div id="f-bolsa" class="grid2">'+ms.map(m=>'<div class="field"><label for="fq-'+esc(m.key)+'">Aportación quincenal de '+esc(m.nombre)+'</label><input id="fq-'+esc(m.key)+'" type="number" min="0" step="0.01" value="'+esc((f.quincenal||{})[m.key]||0)+'"></div>').join('')+'</div>'+
    '<div id="f-rep" class="grid2">'+ms.map(m=>'<div class="field"><label for="fr-'+esc(m.key)+'">% que paga '+esc(m.nombre)+'</label><input id="fr-'+esc(m.key)+'" type="number" min="0" max="100" value="'+esc((f.reparto||{})[m.key]!=null?f.reparto[m.key]:Math.round(100/ms.length))+'"></div>').join('')+'</div>'+
    '<div class="chips" style="justify-content:space-between"><div>'+(nuevo?'':'<button type="button" class="danger" id="f-del">Quitar fondo</button>')+'</div><button type="button" class="primary" id="f-save">Guardar</button></div>',
  sh=>{
    $('#f-tipo',sh).value=f.tipo; const upd=()=>{ const b=$('#f-tipo',sh).value==='bolsa'; $('#f-bolsa',sh).hidden=!b||$('#f-ss',sh).checked; $('#f-ssbox',sh).hidden=!b; $('#f-rep',sh).hidden=b; }; $('#f-tipo',sh).onchange=upd; $('#f-ss',sh).onchange=upd; upd();
    $('#x',sh).onclick=closeSheet;
    $('#f-save',sh).onclick=async()=>{
      const nf={key:f.key,nombre:$('#f-nombre',sh).value.trim(),icono:$('#f-ic',sh).value.trim(),tipo:$('#f-tipo',sh).value,sinSaldo:$('#f-tipo',sh).value==='bolsa'&&$('#f-ss',sh).checked,quincenal:{},reparto:{}};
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
// Lee JSON pegado desde WhatsApp, notas o chats: comillas tipográficas, espacios raros y texto alrededor
function leerJSON(t){
  t=String(t==null?'':t).replace(/[\u201C\u201D\u201E\u201F\u2033\uFF02]/g,'"').replace(/[\u2018\u2019\u201A\u201B\u2032]/g,"'").replace(/[\u00A0\u2007\u202F]/g,' ').replace(/[\u200B-\u200D\u2060\uFEFF]/g,'');
  const a=t.indexOf('{'), b=t.lastIndexOf('}'); if(a<0||b<a) throw new Error('sin JSON');
  return JSON.parse(t.slice(a,b+1));
}
function aplicarRespaldo(txt){
  let obj; try{ obj=leerJSON(txt); }catch(e){ return toast('Ese texto o archivo no es un respaldo válido'); }
  if(obj&&obj.importar) return aplicarImport(obj);
  const d=obj&&obj.datos; if(!d||!Array.isArray(d.gastos)||!Array.isArray(d.tarjetas)||!Array.isArray(d.fondos)) return toast('Ese archivo no es un respaldo de Gastos de Casa');
  const n=d.gastos.length;
  const aplicar=()=>{ D=sanear(Object.assign({aportaciones:[],estados:{}},d)); D.respaldo=Date.now(); persist(); closeSheet(); toast('Datos restaurados: '+n+' gastos'); };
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

// ---------- importar gastos (de un texto que prepara Claude a partir de una foto) ----------
// Formato: {"app":"gastos-casa","importar":{"tarjetas":[{nombre,diaCorte,diaPago}],"gastos":[{fecha,monto,concepto,lugar,fondo,tarjeta,msi,cobradas,quien}]}}
// Suma a lo que ya hay: no borra nada y salta gastos repetidos (misma fecha, monto y concepto).
function prepararImport(obj){
  const imp=obj&&obj.importar; if(!imp||!Array.isArray(imp.gastos)) return null;
  const low=v=>String(v==null?'':v).trim().toLowerCase();
  const nuevasT=[], tarj=nombre=>{ const n=low(nombre); if(!n) return null;
    let t=D.tarjetas.concat(nuevasT).find(x=>low(x.nombre)===n); if(t) return t;
    const src=(Array.isArray(imp.tarjetas)?imp.tarjetas:[]).find(x=>low(x&&x.nombre)===n)||{};
    t={id:nid(),nombre:txt(nombre,80),titular:D.yo,diaCorte:num(src.diaCorte,1,31,1),diaPago:num(src.diaPago,1,31,1)}; nuevasT.push(t); return t; };
  const otro=(D.miembros.find(m=>m.key!==D.yo)||{}).key||D.yo;
  const fondoKey=v=>{ const n=low(v); if(n==='personal') return 'personal'; const f=D.fondos.find(x=>low(x.key)===n||low(x.nombre)===n); if(f) return f.key;
    return (D.fondos.find(x=>x.key==='compartido')||D.fondos[0]||{key:'personal'}).key; };
  const existe=new Set(D.gastos.map(g=>g.fecha+'|'+r2(+g.monto)+'|'+low(g.concepto)));
  const gastos=[]; let repetidos=0;
  imp.gastos.forEach(x=>{ if(!x||typeof x!=='object') return;
    const fecha=/^\d{4}-\d{2}-\d{2}$/.test(String(x.fecha))?String(x.fecha):'', monto=r2(num(x.monto,0,1e9,0)), concepto=txt(x.concepto,200).trim();
    if(!fecha||!(monto>0)||!concepto) return;
    const k=fecha+'|'+monto+'|'+low(concepto); if(existe.has(k)){ repetidos++; return; } existe.add(k);
    const t=tarj(x.tarjeta), fk=fondoKey(x.fondo);
    const g={id:nid(),fecha,monto,concepto,lugar:txt(x.lugar,200),fondo:fk,pago:low(x.quien)==='otro'?otro:D.yo,metodo:t?'tarjeta':'efectivo',tarjeta:t?t.id:'',
      msi:t?num(x.msi,1,48,1):1,cobradas:num(x.cobradas,0,48,0),cobro:fk==='personal'?'na':'pendiente',creado:Date.now()};
    gastos.push(g); });
  return {gastos,nuevasT,repetidos};
}
function aplicarImport(obj){
  const r=prepararImport(obj); if(!r) return toast('Ese texto no es una importación de gastos');
  if(!r.gastos.length) return toast(r.repetidos?'Esos '+r.repetidos+' gastos ya estaban cargados':'No hay gastos para importar');
  const tot=r2(r.gastos.reduce((s,g)=>s+g.monto,0));
  openSheet('<div class="sec-head"><h2>Importar gastos</h2><button type="button" class="small" id="x">Cancelar</button></div>'+
    '<div class="sub">Se agregan '+r.gastos.length+' gastos por '+money(tot)+'. No se borra nada de lo que ya tienes.'+(r.repetidos?' Se saltan '+r.repetidos+' que ya estaban.':'')+'</div>'+
    (r.nuevasT.length?'<div class="notice">Tarjeta nueva: '+r.nuevasT.map(t=>esc(t.nombre)+' (corte '+t.diaCorte+', pago '+t.diaPago+')').join(', ')+'</div>':'')+
    '<div class="list">'+r.gastos.map(g=>'<div class="row" style="display:flex;justify-content:space-between;gap:12px"><div><div>'+esc(g.concepto)+'</div><div class="sub">'+fd(g.fecha)+' · '+esc(fondo(g.fondo).nombre)+(g.msi>1?' · '+g.msi+' MSI':'')+'</div></div><div style="white-space:nowrap;font-weight:600">'+money(g.monto)+'</div></div>').join('')+'</div>'+
    '<div class="chips" style="justify-content:flex-end"><button type="button" class="primary" id="ok">Agregar '+r.gastos.length+' gastos</button></div>',
  sh=>{ $('#x',sh).onclick=closeSheet; $('#ok',sh).onclick=()=>{ D.tarjetas.push(...r.nuevasT); D.gastos.push(...r.gastos); persist(); closeSheet(); toast('Se agregaron '+r.gastos.length+' gastos'); }; });
}
function pedirImport(){
  openSheet('<div class="sec-head"><h2>Importar gastos</h2><button type="button" class="small" id="x">Cerrar</button></div>'+
    '<div class="sub">Pega el texto que te pasaron (por ejemplo, el que te da Claude a partir de la foto de un estado de cuenta). Se suman a tus gastos sin borrar nada.</div>'+
    '<div class="field"><label for="im-txt">Texto para importar</label><textarea id="im-txt" placeholder="{&quot;app&quot;:&quot;gastos-casa&quot;,&quot;importar&quot;…"></textarea></div>'+
    '<button type="button" class="primary" id="im-go" style="justify-content:center">Revisar e importar</button>',
  sh=>{ $('#x',sh).onclick=closeSheet;
    $('#im-go',sh).onclick=()=>{ let obj; try{ obj=leerJSON($('#im-txt',sh).value); }catch(e){ return toast('Ese texto no es válido; cópialo completo'); } aplicarImport(obj); }; });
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
    '<div class="card section"><h2>Empezar desde cero</h2><div class="sub">Empiezas con fondos de Casa, Hijos y Compartido (puedes cambiarlos). Después agregas tus tarjetas.</div>'+
    '<div class="grid2"><div class="field"><label for="w-yo">Tu nombre</label><input id="w-yo" maxlength="40" placeholder="Ej. Ana" autocomplete="given-name"></div><div class="field"><label for="w-otro">Con quién compartes gastos</label><input id="w-otro" maxlength="40" placeholder="Ej. Luis"></div></div>'+
    '<div><button type="button" id="w-n">Empezar</button></div></div></div>';
  $('#w-r').onclick=pedirArchivo;
  $('#w-n').onclick=()=>{
    const c=JSON.parse(JSON.stringify(DEFAULT_CFG)); const yo=$('#w-yo').value.trim(), otro=$('#w-otro').value.trim();
    if(yo) c.miembros[0].nombre=yo; if(otro) c.miembros[1].nombre=otro;
    D={version:1,yo:'p1',miembros:c.miembros,fondos:c.fondos,tarjetas:[],gastos:[],aportaciones:[],estados:{},respaldo:0}; persist(); };
}
const _persist=persist;
persist=function(){ $('#fab').hidden=false; document.querySelector('nav.tabs').hidden=false; $('#shareBtn').hidden=false; _persist(); };
if(D) sync(); else bienvenida();
try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();

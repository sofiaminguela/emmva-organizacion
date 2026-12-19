/* ===== Config & data ===== */
const SECTIONS = {
  '3anos':   { label:'3 años',            short:'3 años',   class:'3anos'   },
  '4y5anos': { label:'Formación básica',  short:'F. Básica',class:'4y5anos' },
  'fb34':    { label:'FB: 3-4',           short:'FB 3-4',   class:'fb34'    },
  'flauta':  { label:'Iniciación flauta', short:'Flauta',   class:'flauta'  },
  'piano':   { label:'Piano',             short:'Piano',    class:'piano',  activities:false }, // solo fichas de alumnos
};
const DOW = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom']; // vista semanal (lunes a lunes)
const CAL_DOW = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom']; // cabecera del calendario mensual
const MONTH_NAMES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const STORAGE_KEY = 'musicapp_v1';

/* Horario fijo semanal: qué secciones tienen clase cada día (getDay(): Dom0 Lun1 Mar2 Mié3 Jue4 Vie5 Sáb6).
   Varios grupos el mismo día/sección solo cuentan una vez: comparten la misma actividad. */
const SCHEDULE = {
  1: ['4y5anos','3anos','flauta'],   // Lunes: formación básica, 3 años, ini flauta
  2: ['piano', '4y5anos'],                    // Martes: 2 grupos formación básica
  3: ['4y5anos','flauta'],           // Miércoles: 2 grupos formación básica, ini flauta
  4: ['3anos','4y5anos'],            // Jueves: 2 grupos 3 años, 1 grupo formación básica
  5: ['fb34', '4y5anos'],                       // Viernes: 2 grupos FB 3-4
};
const GROUP_COUNTS = { // nº de grupos por día+sección, solo informativo en la UI
  '1-4y5anos':1, '1-3anos':1, '1-flauta':1,
  '2-piano': 1, '2-4y5anos':2,
  '3-4y5anos':2, '3-flauta':1,
  '4-3anos':2, '4-4y5anos':1,
  '5-fb34':2, '5-4y5yanos':1,
};

/* Determine current school year (Sep -> Jun) */
function computeSchoolYearStart(){
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(); // 0=Jan
  if(m >= 8) return y;        // Sep-Dec
  if(m <= 5) return y - 1;    // Jan-Jun
  return y;                   // Jul/Aug -> upcoming course
}
const SY_START = computeSchoolYearStart();
const SCHOOL_MONTHS = [8,9,10,11,0,1,2,3,4,5].map((m,i)=>({
  m, y: m>=8 ? SY_START : SY_START+1, name: MONTH_NAMES[m]
}));

/* ===== State ===== */
let STATE = loadState();
function normalizeState(s){
  if(!s || typeof s!=='object') s = {};
  if(!Array.isArray(s.activities)) s.activities = [];
  if(!Array.isArray(s.students) || !s.students.length){
    s.students = [1,2,3,4,5,6].map(n=>({ id:'st'+n, name:'Alumno '+n }));
  }
  if(!Array.isArray(s.flautaRecords)) s.flautaRecords = []; // fichas de canciones (flauta y piano)
  s.students.forEach(st=>{ if(!st.instrument) st.instrument = 'flauta'; });
  if(!s.students.some(st=>st.instrument==='piano')){
    [1,2,3,4].forEach(n=>s.students.push({ id:'pi'+n, name:'Alumno '+n, instrument:'piano' }));
  }
  if(!Array.isArray(s.classes)) s.classes = []; // clases (listas de niños)
  if(!Array.isArray(s.kids)) s.kids = [];       // niños con sus estrellas
  if(!s.deleted || typeof s.deleted!=='object' || Array.isArray(s.deleted)) s.deleted = {}; // ids borrados (para que la fusión no los resucite)
  if(typeof s.updatedAt!=='number') s.updatedAt = 0;
  return s;
}
function loadState(){
  let s = null;
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw) s = JSON.parse(raw);
  }catch(e){}
  return normalizeState(s);
}
function saveState(){
  STATE.updatedAt = Date.now();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE));
  window.dispatchEvent(new Event('app-state-saved')); // sync.js lo escucha para subir a la nube
}

/* ===== Fusión de datos entre dispositivos (nunca pierde datos) ===== */
function mergeStates(local, remote){
  local = normalizeState(JSON.parse(JSON.stringify(local)));
  remote = normalizeState(JSON.parse(JSON.stringify(remote)));
  const newer = remote.updatedAt > local.updatedAt ? remote : local;
  const older = newer===remote ? local : remote;
  const deleted = { ...older.deleted };
  Object.keys(newer.deleted).forEach(k=>{ deleted[k] = Math.max(deleted[k]||0, newer.deleted[k]); });
  const union = key=>{
    const m = new Map();
    older[key].forEach(it=>m.set(it.id,it));
    newer[key].forEach(it=>{ // en conflicto gana la versión más reciente (o la de sello propio 'u' más alto)
      const o = m.get(it.id);
      m.set(it.id, (o && (o.u||0) > (it.u||0)) ? o : it);
    });
    return [...m.values()].filter(it=>!deleted[it.id]);
  };
  return normalizeState({
    activities: union('activities'),
    flautaRecords: union('flautaRecords'),
    students: union('students'),
    classes: union('classes'),
    kids: union('kids'),
    deleted,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt)
  });
}
function canonState(s){
  const by = (a,b)=> a.id<b.id ? -1 : 1;
  return JSON.stringify([
    [...s.activities].sort(by), [...s.flautaRecords].sort(by), [...s.students].sort(by),
    [...s.classes].sort(by), [...s.kids].sort(by),
    Object.keys(s.deleted).sort().map(k=>[k,s.deleted[k]])
  ]);
}

/* Copias automáticas locales (por si algo sale mal) */
const BACKUP_KEY = 'musicapp_backups';
function readBackups(){ try{ return JSON.parse(localStorage.getItem(BACKUP_KEY)||'[]'); }catch(e){ return []; } }
function backupLocal(reason){
  try{
    if(!STATE.activities.length && !STATE.flautaRecords.length && !STATE.kids.length) return; // no machacar copias buenas con vacío
    const list = readBackups();
    list.unshift({ at: Date.now(), reason, state: JSON.parse(JSON.stringify(STATE)) });
    localStorage.setItem(BACKUP_KEY, JSON.stringify(list.slice(0,8)));
  }catch(e){}
}
(function dailyBackup(){
  const last = readBackups()[0];
  if(!last || Date.now()-last.at > 24*3600*1000) backupLocal('diaria');
})();

/* Puente con sync.js (sincronización entre dispositivos) */
window.AppSync = {
  getState: ()=>STATE,
  mergePure: (remote)=>{ const m = mergeStates(STATE, remote); m.updatedAt = Date.now(); return m; },
  mergeRemote: (remote)=>{
    const remoteN = normalizeState(JSON.parse(JSON.stringify(remote)));
    const merged = mergeStates(STATE, remoteN);
    const mc = canonState(merged);
    const changedLocal = mc !== canonState(STATE);
    const needsPush = mc !== canonState(remoteN);
    if(changedLocal) backupLocal('antes de sincronizar');
    if(changedLocal || needsPush) merged.updatedAt = Date.now();
    STATE = merged;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE));
    if(changedLocal) render();
    return { changedLocal, needsPush };
  }
};
function deleteWhere(key, pred){
  STATE[key] = STATE[key].filter(it=>{ if(pred(it)){ STATE.deleted[it.id] = Date.now(); return false; } return true; });
}
function deleteActivities(pred){
  STATE.activities = STATE.activities.filter(a=>{ if(pred(a)){ STATE.deleted[a.id] = Date.now(); return false; } return true; });
}
function deleteRecords(pred){
  STATE.flautaRecords = STATE.flautaRecords.filter(r=>{ if(pred(r)){ STATE.deleted[r.id] = Date.now(); return false; } return true; });
}
function uid(p='a'){ return p+Date.now().toString(36)+Math.random().toString(36).slice(2,7); }

/* ===== Nav / router state ===== */
let currentView = 'calendario';
let flautaSubView = 'clases'; // 'clases' | 'alumnos'
let selectedStudentId = null;
let calMonthIdx = SCHOOL_MONTHS.findIndex(sm=>{
  const now=new Date();
  return sm.m===now.getMonth() && sm.y===now.getFullYear();
});
if(calMonthIdx<0) calMonthIdx = 0;
let weekAnchor = wedOf(new Date());

document.getElementById('cursoLabel').textContent = `${SY_START}–${SY_START+1}`;

/* ===== Helpers ===== */
function pad(n){ return n<10 ? '0'+n : ''+n; }
function toISO(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function addDays(d,n){ const x=new Date(d); x.setDate(x.getDate()+n); return x; }
function wedOf(d){
  const x = new Date(d);
  const diff = (x.getDay() - 1 + 7) % 7; // 1 = lunes
  x.setDate(x.getDate()-diff);
  x.setHours(0,0,0,0);
  return x;
}
function weekSessionDates(section, iso){
  const start = wedOf(new Date(iso+'T00:00:00'));
  const dates = [];
  for(let i=0;i<7;i++){
    const d = addDays(start,i);
    if((SCHEDULE[d.getDay()]||[]).includes(section)) dates.push(toISO(d));
  }
  return dates;
}
function fmtHuman(iso){
  const [y,m,d] = iso.split('-').map(Number);
  const dt = new Date(y,m-1,d);
  return `${dt.getDate()} de ${MONTH_NAMES[dt.getMonth()].toLowerCase()}`;
}
function actsForDate(iso){ return STATE.activities.filter(a=>a.date===iso); }
function recordsForDate(iso){ return STATE.flautaRecords.filter(r=>r.date===iso); }
function sortByDate(arr){ return [...arr].sort((a,b)=> a.date.localeCompare(b.date)); }
function sortByDateDesc(arr){ return [...arr].sort((a,b)=> b.date.localeCompare(a.date)); }
function studentName(id){ const s = STATE.students.find(x=>x.id===id); return s ? s.name : 'Alumno'; }
function studentInst(id){ const s = STATE.students.find(x=>x.id===id); return s ? (s.instrument||'flauta') : 'flauta'; }
function studentsOf(inst){ return STATE.students.filter(s=>(s.instrument||'flauta')===inst); }
function sectionsForDate(iso){
  const set = new Set(actsForDate(iso).map(a=>a.section));
  recordsForDate(iso).forEach(r=>set.add(studentInst(r.studentId)));
  return [...set];
}

/* ===== Tabs / navigation ===== */
function setView(view){
  currentView = view;
  document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active', b.dataset.view===view));
  render();
}
document.getElementById('tabs').addEventListener('click', e=>{
  const b = e.target.closest('.tab'); if(!b) return; setView(b.dataset.view);
});

/* ===== Render dispatcher ===== */
function render(){
  const app = document.getElementById('app');
  if(currentView==='calendario') app.innerHTML = renderCalendarView();
  else if(currentView==='semana') app.innerHTML = renderWeekView();
  else if(currentView==='flauta') app.innerHTML = renderFlautaView();
  else if(currentView==='piano') app.innerHTML = renderPianoView();
  else if(currentView==='ninos') app.innerHTML = renderKidsView();
  else app.innerHTML = renderSectionView(currentView);
  bindDynamicHandlers();
}

/* ===== Calendar (month grid) ===== */
function renderCalendarView(){
  const sm = SCHOOL_MONTHS[calMonthIdx];
  const first = new Date(sm.y, sm.m, 1);
  const firstDow = (first.getDay()+6)%7; // 0=Mon
  const start = addDays(first, -firstDow);
  const todayISO = toISO(new Date());

  let cells = '';
  for(let i=0;i<42;i++){
    const d = addDays(start,i);
    const iso = toISO(d);
    const outside = d.getMonth()!==sm.m;
    const secs = sectionsForDate(iso);
    const dots = secs.map(s=>`<span class="dot dot-${s}"></span>`).join('');
    cells += `<div class="daycell ${outside?'outside':''} ${iso===todayISO?'today':''} ${secs.length?'hasitems':''}" data-date="${iso}" data-action="open-day">
      <span class="daynum">${d.getDate()}</span>
      <div class="daydots">${dots}</div>
    </div>`;
  }

  return `
  <div class="view-head">
    <div>
      <h2>Calendario común</h2>
    </div>
    <button class="btn btn-primary" data-action="new-activity"><span>＋</span> Añadir actividad</button>
  </div>
  <div class="monthnav" style="margin-bottom:12px">
    <button class="btn btn-icon btn-ghost" data-action="prev-month" ${calMonthIdx===0?'disabled style="opacity:.35"':''}>‹</button>
    <span class="label">${sm.name} ${sm.y}</span>
    <button class="btn btn-icon btn-ghost" data-action="next-month" ${calMonthIdx===9?'disabled style="opacity:.35"':''}>›</button>
  </div>
  <div class="calwrap">
    <div class="weekdays">${CAL_DOW.map(d=>`<span>${d}</span>`).join('')}</div>
    <div class="calgrid">${cells}</div>
  </div>
  <div style="display:flex;gap:14px;margin-top:14px;flex-wrap:wrap">
    ${Object.entries(SECTIONS).map(([k,m])=>`<span class="pill pill-${k}">● ${m.label}</span>`).join('')}
  </div>`;
}

/* ===== Week view ===== */
function renderWeekView(){
  const days = [...Array(7)].map((_,i)=>addDays(weekAnchor,i));
  const todayISO = toISO(new Date());
  const weekLabel = `${days[0].getDate()} ${MONTH_NAMES[days[0].getMonth()].slice(0,3)} – ${days[6].getDate()} ${MONTH_NAMES[days[6].getMonth()].slice(0,3)} ${days[6].getFullYear()}`;

  const cols = days.map((d,i)=>{
    const iso = toISO(d);
    const acts = sortByDate(actsForDate(iso));
    const recs = recordsForDate(iso);
    const body = (acts.length || recs.length)
      ? acts.map(a=>miniCard(a,'view')).join('') + recs.map(r=>miniCardRecord(r)).join('')
      : `<div class="weekday-empty">Sin actividades</div>`;
    return `<div class="weekday-col ${iso===todayISO?'today':''}">
      <div class="weekday-head"><span class="wd">${DOW[i]}</span><span class="wn">${d.getDate()}</span></div>
      ${body}
    </div>`;
  }).join('');

  return `
  <div class="view-head">
    <div>
      <h2>Vista semanal</h2>
    </div>
    <button class="btn btn-primary" data-action="new-activity"><span>＋</span> Añadir actividad</button>
  </div>
  <div class="monthnav" style="margin-bottom:14px">
    <button class="btn btn-icon btn-ghost" data-action="prev-week">‹</button>
    <span class="label">${weekLabel}</span>
    <button class="btn btn-icon btn-ghost" data-action="next-week">›</button>
  </div>
  <div class="weekgrid">${cols}</div>`;
}

function miniCard(a, mode='edit'){
  const s = SECTIONS[a.section];
  const action = mode==='view' ? 'view-activity' : 'edit-activity';
  return `<div class="mini-card sec-${a.section}-soft" data-action="${action}" data-id="${a.id}">
    ${s.short} · ${a.title || 'Actividad'}${a.planId ? ' 🔁' : ''}
  </div>`;
}
function miniCardRecord(r){
  const inst = studentInst(r.studentId);
  return `<div class="mini-card sec-${inst}-soft" data-action="edit-record" data-id="${r.id}">
    ${SECTIONS[inst].short} · ${escapeHtml(studentName(r.studentId))}
    <small>${escapeHtml(r.song||'—')}</small>
  </div>`;
}

/* ===== Section view ===== */
function renderSectionView(section){
  const meta = SECTIONS[section];
  const acts = sortByDateDesc(STATE.activities.filter(a=>a.section===section));

  let listHtml;
  if(!acts.length){
    listHtml = `<div class="empty-state"><span class="emoji">🎶</span>Todavía no hay actividades en ${meta.label}.<br>Añade la primera para empezar el curso.</div>`;
  }else{
    const groups = {};
    acts.forEach(a=>{
      const [y,m] = a.date.split('-');
      const key = `${MONTH_NAMES[Number(m)-1]} ${y}`;
      (groups[key] = groups[key]||[]).push(a);
    });
    listHtml = Object.entries(groups).map(([label,items])=>`
      <div class="monthgroup-title">${label}</div>
      <div class="actlist">${items.map(a=>activityCard(a)).join('')}</div>
    `).join('');
  }

  return `
  <div class="view-head">
    <div>
      <h2>${meta.label}</h2>
      <div class="view-sub">${acts.length} actividad${acts.length===1?'':'es'} programada${acts.length===1?'':'s'}</div>
    </div>
    <button class="btn btn-primary" data-action="new-activity" data-section="${section}"><span>＋</span> Añadir actividad</button>
  </div>
  ${listHtml}`;
}

function activityCard(a){
  const meta = SECTIONS[a.section];
  const ytId = extractYoutubeId(a.youtube);
  const chips = (a.instruments||[]).map(i=>`<span class="chip">${escapeHtml(i)}</span>`).join('');

  return `<div class="act-card border-${a.section}">
    <div class="act-top">
      <div>
        <div class="act-date">${fmtHuman(a.date)}</div>
        <div class="act-title">${escapeHtml(a.title||'Actividad')}${a.planId ? ' <span title="Se repite toda la semana">🔁</span>' : ''}</div>
      </div>
      <span class="pill pill-${a.section}">${meta.short}</span>
    </div>
    ${a.description ? `<div class="act-desc">${escapeHtml(a.description)}</div>` : ''}
    ${chips ? `<div class="chips">${chips}</div>` : ''}
    ${ytId ? `<a class="yt-link" href="https://youtu.be/${ytId}" target="_blank" rel="noopener">Ver en YouTube</a><br>` : ''}
    ${a.spotify ? `<a class="sp-link" href="${escapeHtml(a.spotify)}" target="_blank" rel="noopener">Escuchar en Spotify</a><br>` : ''}
    <div class="act-actions">
      <button class="btn btn-soft btn-sm" data-action="edit-activity" data-id="${a.id}">Editar</button>
      <button class="btn btn-danger btn-sm" data-action="delete-activity" data-id="${a.id}">Borrar</button>
    </div>
  </div>`;
}

/* ===== Flauta view: clases generales + fichas por alumno ===== */
function renderFlautaView(){
  const meta = SECTIONS.flauta;
  const head = `
  <div class="view-head">
    <div>
      <h2>${meta.label}</h2>
    </div>
    ${flautaSubView==='clases' ? `<button class="btn btn-primary" data-action="new-activity" data-section="flauta"><span>＋</span> Añadir actividad</button>` : ''}
  </div>
  <div class="subtabs">
    <button class="subtab ${flautaSubView==='clases'?'active':''}" data-action="flauta-sub" data-sub="clases">Clases generales</button>
    <button class="subtab ${flautaSubView==='alumnos'?'active':''}" data-action="flauta-sub" data-sub="alumnos">Alumnos</button>
  </div>`;

  if(flautaSubView==='alumnos') return head + renderAlumnosView('flauta');

  const acts = sortByDateDesc(STATE.activities.filter(a=>a.section==='flauta'));
  if(!acts.length) return head + `<div class="empty-state"><span class="emoji">🪈</span>Todavía no hay clases generales de flauta.<br>Añade la primera actividad del grupo.</div>`;
  const groups = {};
  acts.forEach(a=>{
    const [y,m] = a.date.split('-');
    const key = `${MONTH_NAMES[Number(m)-1]} ${y}`;
    (groups[key] = groups[key]||[]).push(a);
  });
  const listHtml = Object.entries(groups).map(([label,items])=>`
    <div class="monthgroup-title">${label}</div>
    <div class="actlist">${items.map(a=>activityCard(a)).join('')}</div>
  `).join('');
  return head + listHtml;
}

function renderPianoView(){
  return `
  <div class="view-head">
    <div><h2>${SECTIONS.piano.label}</h2></div>
  </div>` + renderAlumnosView('piano');
}

function renderAlumnosView(inst='flauta'){
  const list = studentsOf(inst);
  if(!selectedStudentId || !list.find(s=>s.id===selectedStudentId)){
    selectedStudentId = list[0].id;
  }
  const chips = list.map(s=>
    `<button class="student-chip ${s.id===selectedStudentId?'active':''}" data-action="select-student" data-id="${s.id}">${escapeHtml(s.name)}</button>`
  ).join('');

  const student = STATE.students.find(s=>s.id===selectedStudentId);
  const recs = sortByDateDesc(STATE.flautaRecords.filter(r=>r.studentId===selectedStudentId));
  const recsHtml = recs.length ? recs.map(r=>`
    <div class="record-row">
      <div>
        <div class="record-date">${fmtHuman(r.date)}</div>
        <div class="record-song">${escapeHtml(r.song||'—')}</div>
        ${r.note ? `<div class="record-note">${escapeHtml(r.note)}</div>` : ''}
      </div>
      <div class="record-actions">
        <button class="btn btn-soft btn-sm" data-action="edit-record" data-id="${r.id}">Editar</button>
        <button class="btn btn-danger btn-sm" data-action="delete-record" data-id="${r.id}">Borrar</button>
      </div>
    </div>`).join('')
    : `<div class="weekday-empty" style="padding:10px 0">Sin canciones registradas todavía.</div>`;

  return `
  <div class="alumnos inst-${inst}">
  <div class="student-row">${chips}</div>
  <div class="student-card">
    <div class="student-card-head">
      <div class="student-name">${escapeHtml(student.name)}<button class="editnamebtn" data-action="rename-student" data-id="${student.id}">✎</button></div>
      <button class="btn btn-primary btn-sm" data-action="new-record" data-studentid="${student.id}">＋ Añadir canción</button>
    </div>
    ${recsHtml}
  </div>
  </div>`;
}

function extractYoutubeId(url){
  if(!url) return null;
  const m = url.match(/(?:youtu\.be\/|v=|embed\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* ===== Event delegation for dynamic content ===== */
function bindDynamicHandlers(){
  document.getElementById('app').onclick = (e)=>{
    const el = e.target.closest('[data-action]');
    if(!el) return;
    const action = el.dataset.action;
    if(action==='open-day') openDayPanel(el.dataset.date);
    else if(action==='new-activity') openActivityForm({ section: el.dataset.section || null });
    else if(action==='edit-activity') openActivityForm({ id: el.dataset.id });
    else if(action==='view-activity') openActivityView(el.dataset.id);
    else if(action==='delete-activity') openConfirmDelete(el.dataset.id);
    else if(action==='prev-month'){ if(calMonthIdx>0){calMonthIdx--; render();} }
    else if(action==='next-month'){ if(calMonthIdx<9){calMonthIdx++; render();} }
    else if(action==='prev-week'){ weekAnchor = addDays(weekAnchor,-7); render(); }
    else if(action==='next-week'){ weekAnchor = addDays(weekAnchor,7); render(); }
    else if(action==='flauta-sub'){ flautaSubView = el.dataset.sub; render(); }
    else if(action==='select-student'){ selectedStudentId = el.dataset.id; render(); }
    else if(action==='rename-student') openRenameStudent(el.dataset.id);
    else if(action==='new-record') openRecordForm({ studentId: el.dataset.studentid });
    else if(action==='edit-record') openRecordForm({ id: el.dataset.id });
    else if(action==='delete-record') openConfirmDeleteRecord(el.dataset.id);
    else if(action==='toggle-class'){ setClassOpen(el.dataset.id, !isClassOpen(el.dataset.id)); render(); }
    else if(action==='toggle-all'){ const cl = sortedClasses(); const any = cl.some(c=>isClassOpen(c.id)); cl.forEach(c=>setClassOpen(c.id, !any)); render(); }
    else if(action==='new-class') openClassForm({});
    else if(action==='edit-class') openClassForm({ id: el.dataset.id });
    else if(action==='add-kids') openAddKids(el.dataset.id);
    else if(action==='edit-kid') openKidForm(el.dataset.id);
    else if(action==='star-up') stepStars(el.dataset.id, 1);
    else if(action==='star-down') stepStars(el.dataset.id, -1);
    else if(action==='seed-classes') seedClasses();
  };
}

/* ===== Modal system ===== */
function closeModal(){ document.getElementById('modalRoot').innerHTML=''; }
function openModal(html){
  document.getElementById('modalRoot').innerHTML = `<div class="overlay" data-action="overlay-close">${html}</div>`;
  document.querySelector('.overlay').addEventListener('click', e=>{
    if(e.target.dataset.action==='overlay-close') closeModal();
  });
}

/* --- Day panel --- */
function openDayPanel(iso){
  const acts = sortByDate(actsForDate(iso));
  const recs = recordsForDate(iso);
  const listHtml = (acts.length || recs.length)
    ? `<div class="daylist">${acts.map(a=>miniCard(a)).join('')}${recs.map(r=>miniCardRecord(r)).join('')}</div>`
    : `<div class="weekday-empty" style="margin-bottom:14px">No hay actividades este día.</div>`;

  openModal(`
    <div class="sheet">
      <div class="sheet-head">
        <h3>${fmtHuman(iso)}</h3>
        <button class="closebtn" data-action="overlay-close">✕</button>
      </div>
      ${listHtml}
      <div class="daypanel-actions">
        <button class="btn btn-ghost" id="btnSeeWeek">Ver semana completa</button>
        <button class="btn btn-primary" id="btnAddFromDay">＋ Añadir actividad</button>
      </div>
    </div>`);

  document.getElementById('btnSeeWeek').onclick = ()=>{
    weekAnchor = wedOf(new Date(iso+'T00:00:00'));
    closeModal(); setView('semana');
  };
  document.getElementById('btnAddFromDay').onclick = ()=>{ closeModal(); openActivityForm({ date: iso }); };
  document.querySelectorAll('.sheet .mini-card').forEach(c=>{
    c.addEventListener('click', ()=>{
      const isRecord = c.dataset.action==='edit-record';
      closeModal();
      if(isRecord) openRecordForm({ id: c.dataset.id });
      else openActivityForm({ id: c.dataset.id });
    });
  });
}

/* --- Activity detail (view only, from vista semanal) --- */
function openActivityView(id){
  const a = STATE.activities.find(x=>x.id===id);
  if(!a) return;
  const meta = SECTIONS[a.section];
  const ytId = extractYoutubeId(a.youtube);
  const chips = (a.instruments||[]).map(i=>`<span class="chip">${escapeHtml(i)}</span>`).join('');

  openModal(`
    <div class="sheet">
      <div class="sheet-head">
        <h3>${meta.short}${a.planId ? ' 🔁' : ''}</h3>
        <button class="closebtn" data-action="overlay-close">✕</button>
      </div>
      <div class="act-date">${fmtHuman(a.date)}</div>
      <div class="act-title" style="margin:4px 0 10px">${escapeHtml(a.title||'Actividad')}</div>
      ${a.description ? `<div class="act-desc">${escapeHtml(a.description)}</div>` : ''}
      ${chips ? `<div class="chips">${chips}</div>` : ''}
      ${ytId ? `<a class="yt-link" href="https://youtu.be/${ytId}" target="_blank" rel="noopener">Ver en YouTube</a><br>` : ''}
      ${a.spotify ? `<a class="sp-link" href="${escapeHtml(a.spotify)}" target="_blank" rel="noopener">Escuchar en Spotify</a><br>` : ''}
      <div class="sheet-actions">
        <button class="btn btn-danger" id="btnViewDelete">Borrar</button>
        <button class="btn btn-primary" id="btnViewEdit">Editar</button>
      </div>
    </div>`);

  document.getElementById('btnViewEdit').onclick = ()=>{ closeModal(); openActivityForm({ id }); };
  document.getElementById('btnViewDelete').onclick = ()=>{ closeModal(); openConfirmDelete(id); };
}

/* --- Confirm delete --- */
function openConfirmDelete(id){
  const a = STATE.activities.find(x=>x.id===id);
  if(!a) return;
  if(a.planId){
    openScopeChoice({
      title:'Borrar actividad',
      text:`«${escapeHtml(a.title||'esta actividad')}» se repite toda la semana. ¿Borrar solo este día o todos los días de esta semana?`,
      onThis: ()=>{ deleteActivities(x=>x.id===id); saveState(); closeModal(); render(); },
      onAll: ()=>{ deleteActivities(x=>x.planId===a.planId); saveState(); closeModal(); render(); }
    });
    return;
  }
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Borrar actividad</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <p class="confirm-text">¿Seguro que quieres borrar «${escapeHtml(a.title||'esta actividad')}»? Esta acción no se puede deshacer.</p>
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-danger" id="btnConfirmDel">Borrar</button>
      </div>
    </div>`);
  document.getElementById('btnConfirmDel').onclick = ()=>{
    deleteActivities(x=>x.id===id);
    saveState(); closeModal(); render();
  };
}

/* --- Activity form (create / edit) --- */
let formDraft = null; // working copy while modal open

function openActivityForm({ id=null, section=null, date=null }={}){
  const existing = id ? STATE.activities.find(a=>a.id===id) : null;
  formDraft = existing ? JSON.parse(JSON.stringify(existing)) : {
    id: uid(),
    section: section || ((currentView in SECTIONS && SECTIONS[currentView].activities!==false) ? currentView : '3anos'),
    date: date || toISO(new Date()),
    title:'', youtube:'', spotify:'', description:'', instruments:[], planId:null
  };
  renderActivityForm(!!existing);
}

function renderActivityForm(isEdit){
  const d = formDraft;
  const secButtons = Object.entries(SECTIONS).filter(([k,m])=>m.activities!==false).map(([key,m])=>
    `<button type="button" class="sec-choice-btn ${d.section===key?'sel-'+key:''}" data-secpick="${key}">${m.label}</button>`
  ).join('');

  openModal(`
    <div class="sheet">
      <div class="sheet-head">
        <h3>${isEdit?'Editar actividad':'Nueva actividad'}</h3>
        <button class="closebtn" data-action="overlay-close">✕</button>
      </div>
      <div class="field">
        <label>Sección</label>
        <div class="section-choice">${secButtons}</div>
      </div>
      <div class="field">
        <label>Fecha</label>
        <input type="date" id="fDate" value="${d.date}">
      </div>
      <div class="field">
        <label>Título</label>
        <input type="text" id="fTitle" placeholder="Ej. Ritmo con claves" value="${escapeHtml(d.title)}">
      </div>
      <div class="field">
        <label>Descripción</label>
        <textarea id="fDesc" placeholder="Breve descripción de la actividad">${escapeHtml(d.description)}</textarea>
      </div>
      <div class="field">
        <label>Enlace de YouTube</label>
        <input type="url" id="fYoutube" placeholder="https://youtu.be/..." value="${escapeHtml(d.youtube)}">
      </div>
      <div class="field">
        <label>Enlace de Spotify</label>
        <input type="url" id="fSpotify" placeholder="https://open.spotify.com/..." value="${escapeHtml(d.spotify||'')}">
      </div>
      <div class="field">
        <label>Instrumentos</label>
        <div class="addrow">
          <input type="text" id="fInstrInput" placeholder="Ej. Panderetas">
          <button type="button" class="btn btn-soft btn-sm" id="btnAddInstr">Añadir</button>
        </div>
        <div class="instr-tags" id="instrTags"></div>
      </div>
      ${!isEdit ? `
      <div class="field">
        <label class="checkbox-label"><input type="checkbox" id="fRepeatWeek"> Repetir en todos los días de clase de esta sección esta semana</label>
        <div class="view-sub" id="repeatPreview" style="margin-top:6px;font-size:15px"></div>
      </div>` : `
      ${d.planId ? `<div class="view-sub" style="margin-bottom:4px">🔁 Esta actividad se repite toda la semana</div>` : ''}
      `}
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-primary" id="btnSaveActivity">${isEdit?'Guardar cambios':'Crear actividad'}</button>
      </div>
    </div>`);

  wireActivityForm(isEdit);
}

function wireActivityForm(isEdit){
  const d = formDraft;

  function updatePreview(){
    const box = document.getElementById('repeatPreview');
    if(!box) return;
    const chk = document.getElementById('fRepeatWeek');
    if(!chk || !chk.checked){ box.textContent=''; return; }
    const dates = weekSessionDates(d.section, document.getElementById('fDate').value || d.date);
    if(!dates.length){ box.textContent = 'Esta sección no tiene días fijos esta semana'; return; }
    const parts = dates.map(dt=>{
      const wd = new Date(dt+'T00:00:00').getDay();
      const n = GROUP_COUNTS[`${wd}-${d.section}`] || 1;
      return fmtHuman(dt) + (n>1 ? ` (${n} grupos)` : '');
    });
    box.textContent = 'Se creará el ' + parts.join(', ');
  }

  document.querySelectorAll('.sec-choice-btn').forEach(b=>{
    b.onclick = ()=>{
      d.section = b.dataset.secpick;
      document.querySelectorAll('.sec-choice-btn').forEach(x=>{
        x.className = 'sec-choice-btn' + (x.dataset.secpick===d.section ? ' sel-'+d.section : '');
      });
      updatePreview();
    };
  });
  const dateInput = document.getElementById('fDate');
  dateInput.addEventListener('input', updatePreview);
  const repeatChk = document.getElementById('fRepeatWeek');
  if(repeatChk) repeatChk.addEventListener('change', updatePreview);

  function renderInstrTags(){
    document.getElementById('instrTags').innerHTML = d.instruments.map((ins,i)=>
      `<span class="instr-tag">${escapeHtml(ins)} <button type="button" data-rmi="${i}">✕</button></span>`
    ).join('');
    document.querySelectorAll('[data-rmi]').forEach(b=>{
      b.onclick = ()=>{ d.instruments.splice(Number(b.dataset.rmi),1); renderInstrTags(); };
    });
  }
  renderInstrTags();
  document.getElementById('btnAddInstr').onclick = ()=>{
    const inp = document.getElementById('fInstrInput');
    const v = inp.value.trim();
    if(v){ d.instruments.push(v); inp.value=''; renderInstrTags(); }
  };
  document.getElementById('fInstrInput').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('btnAddInstr').click(); }
  });

  document.getElementById('btnSaveActivity').onclick = ()=>{
    d.date = document.getElementById('fDate').value || toISO(new Date());
    d.title = document.getElementById('fTitle').value.trim();
    d.description = document.getElementById('fDesc').value.trim();
    d.youtube = document.getElementById('fYoutube').value.trim();
    d.spotify = document.getElementById('fSpotify').value.trim();
    if(!d.title){ document.getElementById('fTitle').style.borderColor = '#C4302B'; return; }

    if(!isEdit && repeatChk && repeatChk.checked){
      const dates = weekSessionDates(d.section, d.date);
      if(dates.length){
        const planId = uid('plan');
        dates.forEach(dt=>{
          STATE.activities.push({ ...d, instruments:[...d.instruments], id: uid(), date: dt, planId });
        });
        saveState(); closeModal(); render();
        return;
      }
    }

    if(isEdit && d.planId){
      openScopeChoice({
        title:'Guardar cambios',
        text:'Esta actividad se repite toda la semana. ¿Aplicar el cambio solo a este día o a todos los días de esta semana?',
        onThis: ()=>{ saveActivitySingle({...d, planId:null}); },
        onAll: ()=>{
          STATE.activities = STATE.activities.map(a=> a.planId===d.planId
            ? { ...a, title:d.title, description:d.description, youtube:d.youtube, spotify:d.spotify, instruments:d.instruments, section:d.section }
            : a);
          saveState(); closeModal(); render();
        }
      });
      return;
    }

    saveActivitySingle(d);
  };
}

function saveActivitySingle(d){
  const idx = STATE.activities.findIndex(a=>a.id===d.id);
  if(idx>=0) STATE.activities[idx] = d; else STATE.activities.push(d);
  saveState(); closeModal(); render();
}

/* --- Scope choice (día vs. toda la semana) --- */
function openScopeChoice({ title, text, onThis, onAll }){
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>${title}</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <p class="confirm-text">${text}</p>
      <div class="sheet-actions" style="justify-content:stretch; flex-direction:column">
        <button class="btn btn-ghost" id="btnScopeThis" style="justify-content:center">Solo este día</button>
        <button class="btn btn-primary" id="btnScopeAll" style="justify-content:center">Toda la semana</button>
      </div>
    </div>`);
  document.getElementById('btnScopeThis').onclick = onThis;
  document.getElementById('btnScopeAll').onclick = onAll;
}

/* --- Rename student --- */
function openRenameStudent(id){
  const s = STATE.students.find(x=>x.id===id);
  if(!s) return;
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Nombre del alumno</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <div class="field"><label>Nombre</label><input type="text" id="fStudentName" value="${escapeHtml(s.name)}"></div>
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-primary" id="btnSaveStudent">Guardar</button>
      </div>
    </div>`);
  document.getElementById('btnSaveStudent').onclick = ()=>{
    const v = document.getElementById('fStudentName').value.trim();
    if(v) s.name = v;
    saveState(); closeModal(); render();
  };
}

/* --- Flute song record form (add/edit) --- */
let recordDraft = null;
function openRecordForm({ id=null, studentId=null }={}){
  const existing = id ? STATE.flautaRecords.find(r=>r.id===id) : null;
  recordDraft = existing ? {...existing} : {
    id: uid('r'),
    studentId: studentId || selectedStudentId || STATE.students[0].id,
    date: toISO(new Date()),
    song:'', note:''
  };
  const d = recordDraft;
  const studentOptions = studentsOf(studentInst(d.studentId)).map(s=>`<option value="${s.id}" ${s.id===d.studentId?'selected':''}>${escapeHtml(s.name)}</option>`).join('');

  openModal(`
    <div class="sheet">
      <div class="sheet-head">
        <h3>${existing?'Editar canción':'Nueva canción'}</h3>
        <button class="closebtn" data-action="overlay-close">✕</button>
      </div>
      <div class="field"><label>Alumno</label><select id="fStudent">${studentOptions}</select></div>
      <div class="field"><label>Fecha</label><input type="date" id="fRecDate" value="${d.date}"></div>
      <div class="field"><label>Canción</label><input type="text" id="fSong" placeholder="Ej. Estrellita" value="${escapeHtml(d.song)}"></div>
      <div class="field"><label>Nota (opcional)</label><textarea id="fNote" placeholder="Cómo le fue, qué repasar...">${escapeHtml(d.note)}</textarea></div>
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-primary" id="btnSaveRecord">${existing?'Guardar cambios':'Añadir'}</button>
      </div>
    </div>`);

  document.getElementById('btnSaveRecord').onclick = ()=>{
    d.studentId = document.getElementById('fStudent').value;
    d.date = document.getElementById('fRecDate').value || toISO(new Date());
    d.song = document.getElementById('fSong').value.trim();
    d.note = document.getElementById('fNote').value.trim();
    if(!d.song){ document.getElementById('fSong').style.borderColor = '#C4302B'; return; }
    const idx = STATE.flautaRecords.findIndex(r=>r.id===d.id);
    if(idx>=0) STATE.flautaRecords[idx] = d; else STATE.flautaRecords.push(d);
    selectedStudentId = d.studentId;
    saveState(); closeModal(); render();
  };
}

/* --- Confirm delete record --- */
function openConfirmDeleteRecord(id){
  const r = STATE.flautaRecords.find(x=>x.id===id);
  if(!r) return;
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Borrar canción</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <p class="confirm-text">¿Borrar «${escapeHtml(r.song||'esta canción')}» de ${escapeHtml(studentName(r.studentId))}?</p>
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-danger" id="btnConfirmDelRec">Borrar</button>
      </div>
    </div>`);
  document.getElementById('btnConfirmDelRec').onclick = ()=>{
    deleteRecords(x=>x.id===id);
    saveState(); closeModal(); render();
  };
}

/* ===== Niños: listas por clase con estrellas ===== */
const UI_KEY = 'musicapp_ui'; // preferencias de este dispositivo (qué clases están desplegadas)
const DAY_NAMES = { 1:'Lunes', 2:'Martes', 3:'Miércoles', 4:'Jueves', 5:'Viernes' };
const MAX_STARS = 5, START_STARS = 5;
function readUI(){ try{ return JSON.parse(localStorage.getItem(UI_KEY)||'{}'); }catch(e){ return {}; } }
function isClassOpen(id){ return !!(readUI().open||{})[id]; }
function setClassOpen(id, v){
  const u = readUI(); u.open = u.open || {};
  if(v) u.open[id] = 1; else delete u.open[id];
  try{ localStorage.setItem(UI_KEY, JSON.stringify(u)); }catch(e){}
}
function sortedClasses(){ return [...STATE.classes].sort((a,b)=> (a.order||0)-(b.order||0) || a.name.localeCompare(b.name,'es')); }
function kidsOf(classId){ return STATE.kids.filter(k=>k.classId===classId).sort((a,b)=>a.name.localeCompare(b.name,'es')); }
function starsHtml(n){
  let h = '';
  for(let i=1;i<=MAX_STARS;i++) h += i<=n ? '★' : '<span class="off">★</span>';
  return h;
}
function kidRow(k){
  const n = k.stars||0;
  return `<div class="kidrow">
    <button class="kidname" data-action="edit-kid" data-id="${k.id}">${escapeHtml(k.name)}</button>
    <div class="stars-ctl">
      <button class="star-step" data-action="star-down" data-id="${k.id}" ${n<=0?'disabled':''} aria-label="Quitar una estrella">−</button>
      <span class="stars" role="img" aria-label="${n} de ${MAX_STARS} estrellas">${starsHtml(n)}</span>
      <button class="star-step" data-action="star-up" data-id="${k.id}" ${n>=MAX_STARS?'disabled':''} aria-label="Dar una estrella">＋</button>
    </div>
  </div>`;
}
function renderKidsView(){
  const classes = sortedClasses();
  const anyOpen = classes.some(c=>isClassOpen(c.id));
  const head = `
  <div class="view-head">
    <div><h2>Niños</h2></div>
    <div class="head-actions">
      ${classes.length ? `<button class="btn btn-ghost btn-sm" data-action="toggle-all">${anyOpen?'Ocultar todas':'Desplegar todas'}</button>` : ''}
      <button class="btn btn-primary" data-action="new-class"><span>＋</span> Añadir clase</button>
    </div>
  </div>`;
  if(!classes.length){
    return head + `<div class="empty-state"><span class="emoji">⭐</span>Todavía no hay clases.<br>Crea una o genera las de tu horario.
      <div style="margin-top:16px"><button class="btn btn-primary" data-action="seed-classes">Crear clases desde mi horario</button></div></div>`;
  }
  return head + classes.map(c=>{
    const sec = SECTIONS[c.section] ? c.section : '3anos';
    const kids = kidsOf(c.id);
    const open = isClassOpen(c.id);
    return `<div class="class-card cls-${sec}">
      <div class="class-head" data-action="toggle-class" data-id="${c.id}">
        <span class="chev ${open?'open':''}">›</span>
        <div class="class-title"><span class="class-name">${escapeHtml(c.name)}</span><span class="pill pill-${sec}">${SECTIONS[sec].short}</span></div>
        <span class="class-meta">${kids.length} ${kids.length===1?'niño':'niños'}</span>
        <button class="editnamebtn" data-action="edit-class" data-id="${c.id}" aria-label="Editar clase">✎</button>
      </div>
      ${open ? `<div class="class-body">
        ${kids.length ? kids.map(kidRow).join('') : `<div class="weekday-empty">Sin niños todavía.</div>`}
        <div style="padding-top:10px"><button class="btn btn-soft btn-sm" data-action="add-kids" data-id="${c.id}">＋ Añadir niños</button></div>
      </div>` : ''}
    </div>`;
  }).join('');
}

function stepStars(id, delta){
  const k = STATE.kids.find(x=>x.id===id);
  if(!k) return;
  const n = Math.max(0, Math.min(MAX_STARS, (k.stars||0) + delta));
  if(n===k.stars) return;
  k.stars = n; k.u = Date.now();
  saveState();
  const y = window.scrollY; render(); window.scrollTo(0, y);
}

function seedClasses(){
  let order = Math.max(0, ...STATE.classes.map(c=>c.order||0));
  [1,2,3,4,5].forEach(day=>{
    Object.keys(SECTIONS).forEach(sec=>{
      if(!(SCHEDULE[day]||[]).includes(sec)) return;
      const n = GROUP_COUNTS[`${day}-${sec}`] || 1;
      for(let g=1; g<=n; g++){
        STATE.classes.push({
          id: uid('c'), section: sec, order: ++order, u: Date.now(),
          name: `${DAY_NAMES[day]} · ${SECTIONS[sec].label}` + (n>1 ? ` (grupo ${g})` : '')
        });
      }
    });
  });
  saveState(); render();
}

function openClassForm({ id=null }={}){
  const ex = id ? STATE.classes.find(c=>c.id===id) : null;
  const d = ex ? { ...ex } : { id: uid('c'), name:'', section:'3anos', order: Math.max(0, ...STATE.classes.map(c=>c.order||0)) + 1 };
  const secBtns = Object.entries(SECTIONS).map(([k,m])=>
    `<button type="button" class="sec-choice-btn ${d.section===k?'sel-'+k:''}" data-secpick="${k}">${m.label}</button>`).join('');
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>${ex?'Editar clase':'Nueva clase'}</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <div class="field"><label>Nombre</label><input type="text" id="fClassName" placeholder="Ej. Lunes · 3 años" value="${escapeHtml(d.name)}"></div>
      <div class="field"><label>Sección (color)</label><div class="section-choice">${secBtns}</div></div>
      <div class="sheet-actions">
        ${ex ? `<button class="btn btn-danger" id="btnDelClass" style="margin-right:auto">Borrar</button>` : ''}
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-primary" id="btnSaveClass">Guardar</button>
      </div>
    </div>`);
  document.querySelectorAll('.sheet .sec-choice-btn').forEach(b=>{
    b.onclick = ()=>{
      d.section = b.dataset.secpick;
      document.querySelectorAll('.sheet .sec-choice-btn').forEach(x=>{
        x.className = 'sec-choice-btn' + (x.dataset.secpick===d.section ? ' sel-'+d.section : '');
      });
    };
  });
  document.getElementById('btnSaveClass').onclick = ()=>{
    d.name = document.getElementById('fClassName').value.trim();
    if(!d.name){ document.getElementById('fClassName').style.borderColor = '#C4302B'; return; }
    d.u = Date.now();
    const i = STATE.classes.findIndex(c=>c.id===d.id);
    if(i>=0) STATE.classes[i] = d; else { STATE.classes.push(d); setClassOpen(d.id, true); }
    saveState(); closeModal(); render();
  };
  if(ex) document.getElementById('btnDelClass').onclick = ()=> openConfirmDeleteClass(ex.id);
}
function openConfirmDeleteClass(id){
  const c = STATE.classes.find(x=>x.id===id); if(!c) return;
  const n = kidsOf(id).length;
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Borrar clase</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <p class="confirm-text">¿Borrar «${escapeHtml(c.name)}»${n ? ` y sus ${n} ${n===1?'niño':'niños'}` : ''}? Esta acción no se puede deshacer.</p>
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-danger" id="btnConfirmDelClass">Borrar</button>
      </div>
    </div>`);
  document.getElementById('btnConfirmDelClass').onclick = ()=>{
    deleteWhere('kids', k=>k.classId===id);
    deleteWhere('classes', x=>x.id===id);
    saveState(); closeModal(); render();
  };
}

function openAddKids(classId){
  const c = STATE.classes.find(x=>x.id===classId); if(!c) return;
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Añadir niños</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <p class="confirm-text">${escapeHtml(c.name)} · escribe un nombre por línea. Empiezan con ${START_STARS} estrellas.</p>
      <div class="field"><textarea id="fKidNames" placeholder="Lucía&#10;Mateo&#10;Sofía" style="min-height:130px"></textarea></div>
      <div class="sheet-actions">
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-primary" id="btnSaveKids">Añadir</button>
      </div>
    </div>`);
  document.getElementById('btnSaveKids').onclick = ()=>{
    const names = document.getElementById('fKidNames').value.split('\n').map(x=>x.trim()).filter(Boolean);
    if(!names.length){ document.getElementById('fKidNames').style.borderColor = '#C4302B'; return; }
    names.forEach(name=> STATE.kids.push({ id: uid('k'), classId, name, stars: START_STARS, u: Date.now() }));
    setClassOpen(classId, true);
    saveState(); closeModal(); render();
  };
}

function openKidForm(id){
  const k = STATE.kids.find(x=>x.id===id); if(!k) return;
  const opts = sortedClasses().map(c=>`<option value="${c.id}" ${c.id===k.classId?'selected':''}>${escapeHtml(c.name)}</option>`).join('');
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Editar niño</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <div class="field"><label>Nombre</label><input type="text" id="fKidName" value="${escapeHtml(k.name)}"></div>
      <div class="field"><label>Clase</label><select id="fKidClass">${opts}</select></div>
      <div class="sheet-actions">
        <button class="btn btn-danger" id="btnDelKid" style="margin-right:auto">Borrar</button>
        <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
        <button class="btn btn-primary" id="btnSaveKid">Guardar</button>
      </div>
    </div>`);
  document.getElementById('btnSaveKid').onclick = ()=>{
    const name = document.getElementById('fKidName').value.trim();
    if(!name){ document.getElementById('fKidName').style.borderColor = '#C4302B'; return; }
    k.name = name; k.classId = document.getElementById('fKidClass').value; k.u = Date.now();
    saveState(); closeModal(); render();
  };
  document.getElementById('btnDelKid').onclick = ()=>{
    openModal(`
      <div class="sheet">
        <div class="sheet-head"><h3>Borrar niño</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
        <p class="confirm-text">¿Borrar a «${escapeHtml(k.name)}»? Esta acción no se puede deshacer.</p>
        <div class="sheet-actions">
          <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
          <button class="btn btn-danger" id="btnConfirmDelKid">Borrar</button>
        </div>
      </div>`);
    document.getElementById('btnConfirmDelKid').onclick = ()=>{
      deleteWhere('kids', x=>x.id===id);
      saveState(); closeModal(); render();
    };
  };
}

/* --- Copias de seguridad (descargar / restaurar) --- */
function restoreFrom(imported){
  imported = normalizeState(imported);
  backupLocal('antes de restaurar');
  [...imported.activities, ...imported.flautaRecords, ...imported.classes, ...imported.kids].forEach(it=>{ delete STATE.deleted[it.id]; });
  const merged = mergeStates(STATE, { ...imported, deleted:{}, updatedAt: Date.now() });
  STATE = merged;
  saveState(); closeModal(); render();
}
function openBackupModal(){
  const backups = readBackups();
  const list = backups.length ? backups.map((b,i)=>`
    <div class="record-row">
      <div>
        <div class="record-date">${new Date(b.at).toLocaleString('es-ES')}</div>
        <div class="record-note">${escapeHtml(b.reason||'')} · ${b.state.activities.length} actividades · ${b.state.flautaRecords.length} canciones</div>
      </div>
      <button class="btn btn-soft btn-sm" data-restore="${i}">Restaurar</button>
    </div>`).join('') : `<div class="weekday-empty">Aún no hay copias automáticas.</div>`;
  openModal(`
    <div class="sheet">
      <div class="sheet-head"><h3>Copias de seguridad</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
      <p class="confirm-text">Descarga una copia de tus datos o recupera una anterior. Restaurar añade los datos de la copia sin borrar lo que ya tienes.</p>
      <div class="daypanel-actions" style="margin-bottom:16px">
        <button class="btn btn-primary" id="btnDownload">Descargar copia</button>
        <label class="btn btn-ghost" for="fileRestore" style="cursor:pointer">Restaurar desde archivo</label>
        <input type="file" id="fileRestore" accept="application/json,.json" style="display:none">
      </div>
      <div class="monthgroup-title" style="margin-top:0">Copias automáticas de este dispositivo</div>
      ${list}
    </div>`);
  document.getElementById('btnDownload').onclick = ()=>{
    const blob = new Blob([JSON.stringify(STATE,null,2)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'emmva-copia-'+toISO(new Date())+'.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 1000);
  };
  document.getElementById('fileRestore').onchange = (e)=>{
    const f = e.target.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = ()=>{ try{ restoreFrom(JSON.parse(r.result)); }catch(err){ alert('El archivo no es una copia válida'); } };
    r.readAsText(f);
  };
  document.querySelectorAll('[data-restore]').forEach(b=>{
    b.onclick = ()=>{ restoreFrom(readBackups()[Number(b.dataset.restore)].state); };
  });
}
(function addBackupButton(){
  const brand = document.querySelector('.brand');
  if(!brand) return;
  const bb = document.createElement('button');
  bb.className = 'syncbtn'; bb.textContent = '💾'; bb.title = 'Copias de seguridad';
  bb.setAttribute('aria-label','Copias de seguridad');
  bb.onclick = openBackupModal;
  brand.appendChild(bb);
})();

/* ===== Init ===== */
render();

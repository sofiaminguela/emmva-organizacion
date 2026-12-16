import { firebaseConfig } from './firebase-config.js';

const V = '10.14.1';
const DOC_PATH = ['emmva', 'data'];

if (firebaseConfig.apiKey) init().catch(e => console.error('Sync no disponible', e));

async function init() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const ref = F.doc(db, ...DOC_PATH);

  /* --- Botón de estado en la cabecera --- */
  const btn = document.createElement('button');
  btn.className = 'syncbtn';
  document.querySelector('.brand').appendChild(btn);
  const LABELS = {
    out: '☁ Iniciar sesión', syncing: '☁ Sincronizando…', ok: '☁ Sincronizado', err: '☁ Sin conexión'
  };
  let status = 'out';
  const setStatus = s => { status = s; btn.textContent = LABELS[s]; btn.dataset.state = s; };
  setStatus('out');
  btn.onclick = () => auth.currentUser ? openAccount() : openLogin();

  /* --- Subir cambios locales: siempre FUSIONA con lo que hay en la nube (nunca pisa) --- */
  let timer = null;
  async function push() {
    setStatus('syncing');
    try {
      const merged = await F.runTransaction(db, async tx => {
        const snap = await tx.get(ref);
        const m = snap.exists() ? window.AppSync.mergePure(JSON.parse(snap.data().json)) : window.AppSync.getState();
        tx.set(ref, { json: JSON.stringify(m), updatedAt: m.updatedAt || Date.now() });
        return m;
      });
      window.AppSync.mergeRemote(merged);
      setStatus('ok');
    } catch (e) { console.error(e); setStatus('err'); }
  }
  window.addEventListener('app-state-saved', () => {
    if (!auth.currentUser) return;
    setStatus('syncing');
    clearTimeout(timer);
    timer = setTimeout(push, 500);
  });
  window.addEventListener('offline', () => auth.currentUser && setStatus('err'));
  window.addEventListener('online', () => auth.currentUser && push());

  /* --- Recibir cambios de otros dispositivos (fusionando) --- */
  let unsub = null;
  A.onAuthStateChanged(auth, user => {
    if (unsub) { unsub(); unsub = null; }
    if (!user) { setStatus('out'); return; }
    setStatus('syncing');
    unsub = F.onSnapshot(ref, snap => {
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) { push(); return; }
      const r = window.AppSync.mergeRemote(JSON.parse(snap.data().json));
      if (r.needsPush) { push(); return; }
      setStatus('ok');
    }, err => { console.error(err); setStatus('err'); });
  });

  /* --- Modales --- */
  function openLogin() {
    openModal(`
      <div class="sheet">
        <div class="sheet-head"><h3>Iniciar sesión</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
        <p class="confirm-text">Entra con tu cuenta para sincronizar los datos entre dispositivos.</p>
        <div class="field"><label>Email</label><input type="text" id="syncEmail" autocomplete="username" inputmode="email"></div>
        <div class="field"><label>Contraseña</label><input type="password" id="syncPass" autocomplete="current-password" style="width:100%;border:1.5px solid var(--line);border-radius:var(--radius-sm);padding:10px 12px;font-size:14px;background:var(--cream);color:var(--ink)"></div>
        <div class="confirm-text" id="syncErr" style="color:#9C3B3B;min-height:18px"></div>
        <div class="sheet-actions">
          <button class="btn btn-ghost" data-action="overlay-close">Cancelar</button>
          <button class="btn btn-primary" id="syncGo">Entrar</button>
        </div>
      </div>`);
    const go = async () => {
      const email = document.getElementById('syncEmail').value.trim();
      const pass = document.getElementById('syncPass').value;
      try {
        await A.signInWithEmailAndPassword(auth, email, pass);
        closeModal();
      } catch (e) {
        document.getElementById('syncErr').textContent =
          (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' || e.code === 'auth/user-not-found')
            ? 'Email o contraseña incorrectos' : 'No se pudo iniciar sesión (' + (e.code || 'error') + ')';
      }
    };
    document.getElementById('syncGo').onclick = go;
    document.getElementById('syncPass').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  }

  function openAccount() {
    openModal(`
      <div class="sheet">
        <div class="sheet-head"><h3>Sincronización</h3><button class="closebtn" data-action="overlay-close">✕</button></div>
        <p class="confirm-text">Conectado como <b>${escapeHtml(auth.currentUser.email || '')}</b>. Los cambios se guardan en la nube y aparecen en tus otros dispositivos.</p>
        <div class="sheet-actions">
          <button class="btn btn-ghost" data-action="overlay-close">Cerrar</button>
          <button class="btn btn-danger" id="syncOut">Cerrar sesión</button>
        </div>
      </div>`);
    document.getElementById('syncOut').onclick = async () => { await A.signOut(auth); closeModal(); };
  }
}

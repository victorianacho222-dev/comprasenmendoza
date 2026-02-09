// Compras EN Mendoza — front demo (sin backend todavía)
// Objetivo de este archivo: que categorías, filtros, menú, publicar, favoritos y “mis publicaciones” funcionen de verdad.

// ====== LocalStorage ======
const LS = {
  listings: "cem_listings",
  favorites: "cem_favorites",
  user: "cem_user",
};

function loadJSON(key, fallback){
  try{
    const raw = localStorage.getItem(key);
    if(!raw) return fallback;
    return JSON.parse(raw);
  }catch{
    return fallback;
  }
}
function saveJSON(key, value){
  localStorage.setItem(key, JSON.stringify(value));
}

// ====== Publicaciones reales (opcional): modo público con Firebase Firestore ======
// 1) Creá un proyecto Firebase + Firestore
// 2) Pegá acá tu config WEB (apiKey, projectId, etc.)
// 3) (Importante) Ajustá las reglas de Firestore antes de hacerlo público.
//
// Si FIREBASE_CONFIG es null, el sitio sigue funcionando con localStorage (modo local).
const FIREBASE_CONFIG = {
  "apiKey": "AIzaSyCyCMGlYEcnTqHrrmjgXi0sfnxSBh4EuFs",
  "authDomain": "comprasenmendoza-d51e7.firebaseapp.com",
  "projectId": "comprasenmendoza-d51e7",
  "storageBucket": "comprasenmendoza-d51e7.firebasestorage.app",
  "messagingSenderId": "353225657426",
  "appId": "1:353225657426:web:99bda7cda37ab96eeb638b",
  "measurementId": "G-T3NJB1X621"
};

// Cloudinary (plan gratis) para fotos (reemplaza Firebase Storage en Spark)
// Crear un "Unsigned Upload Preset" en Cloudinary y pegar acá cloudName + uploadPreset.
// folder es opcional.
const CLOUDINARY_CONFIG = {
  "cloudName": "dwoyfwmco",
  "uploadPreset": "Compras en Mendoza",
  "folder": "Compras en Mendoza"
};

const REMOTE = {
  enabled: false,
  firestore: null,
  cache: [],
  ownerKey: null,
  ready: false,
};


// ====== Toast mínimo (feedback visible sin romper UI) ======
function cemToast(msg, ms=3200){
  try{
    let el = document.getElementById("cemToast");
    if(!el){
      el = document.createElement("div");
      el.id = "cemToast";
      el.setAttribute("role","status");
      el.style.position = "fixed";
      el.style.left = "50%";
      el.style.bottom = "18px";
      el.style.transform = "translateX(-50%)";
      el.style.zIndex = "9999";
      el.style.maxWidth = "92vw";
      el.style.padding = "10px 14px";
      el.style.borderRadius = "12px";
      el.style.background = "rgba(20,20,20,.92)";
      el.style.color = "#fff";
      el.style.fontSize = "14px";
      el.style.boxShadow = "0 10px 30px rgba(0,0,0,.25)";
      el.style.opacity = "0";
      el.style.transition = "opacity .18s ease";
      document.body.appendChild(el);
    }
    el.textContent = String(msg || "");
    el.style.opacity = "1";
    clearTimeout(cemToast._t);
    cemToast._t = setTimeout(()=>{ try{ el.style.opacity="0"; }catch{} }, ms);
  }catch{}
}

// ====== Helpers de errores Firebase ======
function isPermissionDeniedError(err){
  try{
    const code = String(err?.code || "").toLowerCase();
    const msg = String(err?.message || "").toLowerCase();
    return (
      code.includes("permission") ||
      code.includes("permission-denied") ||
      msg.includes("permission") ||
      msg.includes("insufficient permissions") ||
      msg.includes("missing or insufficient permissions")
    );
  }catch{
    return false;
  }
}

function firebaseErrCode(err){
  try{ return String(err?.code || ""); }catch{ return ""; }
}

// ====== Auth (opcional): Login real con Firebase Auth ======
const AUTH = {
  enabled: false,
  auth: null,
  user: null,
  ready: false,
};
// ====== Admin (panel de moderación) ======
// Seguridad real depende de las reglas de Firestore.
// En el cliente, el panel se habilita si tu email/UID está en la lista (guardada en localStorage).
const ADMIN_CFG = {
  emailsKey: "cem_admin_emails",
  uidsKey: "cem_admin_uids",
  // Si querés hardcodearlo, podés poner emails acá:
  defaultEmails: [],
  defaultUids: [],
};

// Estado de admin remoto (Firestore). Si existe /admins/<uid>, consideramos admin.
// Esto permite compartir el rol entre dispositivos y validarlo con Rules usando exists().
const ADMIN_REMOTE = {
  ok: false,
  checked: false,
  pending: false,
  error: null,
  unsub: null,
};


function normalizeEmail(x){
  return String(x || "").trim().toLowerCase();
}

function getAdminEmails(){
  const arr = loadJSON(ADMIN_CFG.emailsKey, ADMIN_CFG.defaultEmails);
  return Array.isArray(arr) ? arr.map(normalizeEmail).filter(Boolean) : [];
}
function getAdminUids(){
  const arr = loadJSON(ADMIN_CFG.uidsKey, ADMIN_CFG.defaultUids);
  return Array.isArray(arr) ? arr.map(x => String(x||"").trim()).filter(Boolean) : [];
}

async function adminCheckRemoteRole(force=false){
  try{
    // Evitar llamadas si no hay backend o no hay auth real
    if(!REMOTE.enabled || !REMOTE.firestore){
      ADMIN_REMOTE.ok = false;
      ADMIN_REMOTE.checked = false;
      ADMIN_REMOTE.pending = false;
      ADMIN_REMOTE.error = null;
      return false;
    }

    const u = AUTH?.user;
    if(!u || u.isAnonymous){
      ADMIN_REMOTE.ok = false;
      ADMIN_REMOTE.checked = true;
      ADMIN_REMOTE.pending = false;
      ADMIN_REMOTE.error = null;
      return false;
    }

    const uid = u?.uid ? String(u.uid) : "";
    if(!uid){
      ADMIN_REMOTE.ok = false;
      ADMIN_REMOTE.checked = true;
      ADMIN_REMOTE.pending = false;
      ADMIN_REMOTE.error = "NO_UID";
      return false;
    }

    // No spamear get()
    if(!force && ADMIN_REMOTE.checked && !ADMIN_REMOTE.pending) return ADMIN_REMOTE.ok;

    ADMIN_REMOTE.pending = true;
    ADMIN_REMOTE.error = null;

    // Preferimos un get() simple (no deja listeners colgados)
    const snap = await REMOTE.firestore.collection("admins").doc(uid).get();
    ADMIN_REMOTE.ok = Boolean(snap && snap.exists);
    ADMIN_REMOTE.checked = true;
    ADMIN_REMOTE.pending = false;

    // Actualizar UI
    try{ updateAdminLinkVisibility(); }catch{}
    try{
      if(getRoute && getRoute() === "/admin"){
        // Re-render si estamos en /admin
        renderAdmin();
      }
    }catch{}
    return ADMIN_REMOTE.ok;
  }catch(err){
    ADMIN_REMOTE.ok = false;
    ADMIN_REMOTE.checked = true;
    ADMIN_REMOTE.pending = false;
    ADMIN_REMOTE.error = firebaseErrCode(err) || (err?.message ? String(err.message) : "ERROR");
    return false;
  }
}

function isAdminUser(){
  try{
    const u = AUTH?.user;
    const uid = u?.uid ? String(u.uid) : "";
    const email = normalizeEmail(u?.email);

    const emails = getAdminEmails();
    const uids = getAdminUids();

    const localOk = (uid && uids.includes(uid)) || (email && emails.includes(email));
    return localOk || (ADMIN_REMOTE && ADMIN_REMOTE.ok === true);
  }catch{
    return false;
  }
}

function updateAdminLinkVisibility(){
  const adminOk = isAdminUser();
  const u = AUTH?.user;
  const canSeeGate = Boolean(u && !u.isAnonymous);
  const show = adminOk || canSeeGate;
  if(adminNavLink) adminNavLink.hidden = !show;
  if(adminFooterLink) adminFooterLink.hidden = !show;
}


// ====== Storage (opcional): imágenes reales con Firebase Storage ======
const CLOUDINARY = {
  enabled: false,
  cloudName: "",
  uploadPreset: "",
  folder: "cem/listings",
};

function currentUserUid(){
  try{
    const uid = AUTH?.user?.uid
      || (typeof firebase !== "undefined" && firebase.auth && firebase.auth().currentUser && firebase.auth().currentUser.uid)
      || null;
    return uid ? String(uid) : null;
  }catch{
    return null;
  }
}

// Identidad “local” por dispositivo (fallback si no hay login)
function currentOwnerKey(){
  try{ return String(getOwnerKey()); }catch{ return "local"; }
}

// Para claves de localStorage por usuario
function userScopedKey(base){
  const uid = currentUserUid();
  return uid ? `${base}_${uid}` : base;
}

// Para rate limit por usuario/dispositivo
function identityKey(){
  const uid = currentUserUid();
  return uid ? `uid_${uid}` : `ok_${currentOwnerKey()}`;
}


const OWNER_KEY_STORAGE = "cem_owner_key";

function getOwnerKey(){
  try{
    let k = localStorage.getItem(OWNER_KEY_STORAGE);
    if(!k){
      k = (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(16).slice(2)}`);
      localStorage.setItem(OWNER_KEY_STORAGE, k);
    }
    return k;
  }catch{
    return "local";
  }
}

function createdAtMs(item){
  const ms = Number(item?.createdAtMs);
  if(Number.isFinite(ms) && ms > 0) return ms;
  const t = Date.parse(item?.createdAt || "");
  return Number.isFinite(t) ? t : 0;
}

function mergeUniqueById(primary, secondary){
  const m = new Map();
  for(const x of (primary || [])){
    if(!x) continue;
    m.set(String(x.id), x);
  }
  for(const x of (secondary || [])){
    if(!x) continue;
    const id = String(x.id);
    if(!m.has(id)) m.set(id, x);
  }
  return Array.from(m.values());
}

async function initRemote(){
  try{
    REMOTE.ownerKey = getOwnerKey();

    if(!FIREBASE_CONFIG) return false;
    if(typeof firebase === "undefined" || !firebase.initializeApp || !firebase.firestore) return false;

    if(!firebase.apps || !firebase.apps.length){
      firebase.initializeApp(FIREBASE_CONFIG);
    }
    REMOTE.firestore = firebase.firestore();
    REMOTE.enabled = true;
    REMOTE.ready = false;

    try{
      const k = userScopedKey('cem_remote_connected_v1');
      if(!loadJSON(k,false)){
        saveJSON(k,true);
        cemToast('✅ Backend online: Firestore conectado.');
      }
    }catch{}

    // Realtime: todo el mundo ve las mismas publicaciones
    REMOTE.firestore
      .collection("listings")
      .orderBy("createdAtMs", "desc")
      .limit(300)
      .onSnapshot((snap) => {
        const arr = [];
        snap.forEach((doc) => arr.push(doc.data()));
        REMOTE.cache = arr;
        REMOTE.ready = true;
        // refrescar vistas
        applyAll();
        renderMyListings();
        renderFavorites();
        try{ notifProcessViews(); }catch{}
        try{ if(typeof tryOpenPendingDetail === 'function') tryOpenPendingDetail(); }catch{}
      }, (err) => {
        console.warn("[Firestore] onSnapshot error:", err);
        // Si falla, no nos quedamos colgados en "cargando"
        REMOTE.ready = true;
        REMOTE.enabled = false;
        cemToast("⚠️ Error leyendo publicaciones (Firestore). Revisá reglas / conexión.");
        try{ applyAll(); renderMyListings(); renderFavorites(); }catch{}
      });

    return true;
  }catch(err){
    console.warn("[Remote] deshabilitado:", err);
    REMOTE.enabled = false;
    REMOTE.ready = false;
    return false;
  }
}


function updateAuthUI(){
  if(!authStatusEl) return;

  const uid = currentUserUid();
  const isAnon = Boolean(AUTH?.user?.isAnonymous);
  const label = (AUTH?.user?.displayName || AUTH?.user?.email || "").trim();

  // reset default hidden states
  if(prefillFromGoogleBtn) prefillFromGoogleBtn.hidden = true;
  if(copyUidBtn) copyUidBtn.hidden = true;
  if(authDetailsEl) authDetailsEl.hidden = true;

  if(!FIREBASE_CONFIG){
    authStatusEl.textContent = "Modo invitado";
    if(googleLoginBtn) { googleLoginBtn.hidden = true; googleLoginBtn.disabled = true; }
    if(logoutBtn) logoutBtn.hidden = false;
    return;
  }
  if(!AUTH.enabled){
    authStatusEl.textContent = "Inicio de sesión no disponible";
    if(googleLoginBtn) { googleLoginBtn.hidden = true; googleLoginBtn.disabled = true; }
    if(logoutBtn) logoutBtn.hidden = false;
    return;
  }

  if(uid){
    if(isAnon){
      authStatusEl.textContent = "Sesión anónima (solo este dispositivo)";
      // permitir conectar Google
      if(googleLoginBtn) { googleLoginBtn.hidden = false; googleLoginBtn.disabled = false; }
      if(logoutBtn) logoutBtn.hidden = false;

      if(copyUidBtn) copyUidBtn.hidden = false;
      if(authDetailsEl){
        authDetailsEl.hidden = false;
        authDetailsEl.textContent = `UID: ${uid}`;
      }
    }else{
      authStatusEl.textContent = `Conectado como ${label || "Cuenta"}`;
      if(googleLoginBtn) googleLoginBtn.hidden = true;
      if(logoutBtn) logoutBtn.hidden = false;

      if(prefillFromGoogleBtn) prefillFromGoogleBtn.hidden = false;
      if(copyUidBtn) copyUidBtn.hidden = false;
      if(authDetailsEl){
        const mail = String(AUTH?.user?.email || "").trim();
        authDetailsEl.hidden = false;
        authDetailsEl.textContent = `UID: ${uid}${mail ? ` · ${mail}` : ""}`;
      }
    }
  }else{
    authStatusEl.textContent = "No conectado";
    if(googleLoginBtn) { googleLoginBtn.hidden = false; googleLoginBtn.disabled = false; }
    if(logoutBtn) logoutBtn.hidden = false;
  }

  try{ updateAdminLinkVisibility(); }catch{}
  try{ updateAccountDashboard(); }catch{}
}

function setAuthMsg(text, isError=false){
  if(!authMsgEl) return;
  authMsgEl.textContent = text;
  authMsgEl.classList.toggle("error", Boolean(isError));
}

async function initAuth(){
  try{
    if(!FIREBASE_CONFIG){
      AUTH.enabled = false;
      AUTH.ready = true;
      updateAuthUI();
      return false;
    }
    if(typeof firebase === "undefined" || !firebase.auth){
      AUTH.enabled = false;
      AUTH.ready = true;
      updateAuthUI();
      return false;
    }
    AUTH.auth = firebase.auth();
    AUTH.enabled = true;

    AUTH.auth.onAuthStateChanged((u) => {
      // Auto-login anónimo (para que cualquiera pueda publicar sin cuenta)
      if(!u && !AUTH._anonTried && AUTH.auth && typeof AUTH.auth.signInAnonymously === "function"){
        AUTH._anonTried = true;
        AUTH.auth.signInAnonymously().catch((e)=>console.warn("[Auth] anon failed:", e));
      }

      AUTH.user = u || null;
      AUTH.ready = true;

      // Chequear rol admin remoto (si existe colección /admins)
      try{ adminCheckRemoteRole(true).catch(()=>{}); }catch{}

      // Migración: si el usuario inicia sesión, “reclamar” publicaciones del dispositivo
      try{
        const uid = currentUserUid();
        if(uid){
          migrateFavoritesToUid(uid);
          claimDeviceListingsToUser(uid);
        }
      }catch{}

      updateAuthUI();
      try{ notifStartListener(); }catch{}
      updateUserUI();
      try{ maybeShowGooglePrompt(); }catch{}
      try{ maybeSyncProfileFromRemote().catch(()=>{}); }catch{}
      try{ maybeSyncFavoritesFromRemote().catch(()=>{}); }catch{}
      try{ maybeSyncHistoryFromRemote().catch(()=>{}); }catch{}
      try{ updateAccountDashboard(); }catch{}
      applyAll();
      renderMyListings();
      renderFavorites();
      // Intentar sincronizar publicaciones locales al backend (una vez)
      syncLocalListingsToRemoteOnce().catch(()=>{});
    });

    updateAuthUI();
    return true;
  }catch(err){
    console.warn("[Auth] deshabilitado:", err);
    AUTH.enabled = false;
    AUTH.ready = true;
    updateAuthUI();
    return false;
  }
}


function initCloudinary(){
  try{
    const c = CLOUDINARY_CONFIG;
    if(!c || !c.cloudName || !c.uploadPreset){
      CLOUDINARY.enabled = false;
      return false;
    }
    CLOUDINARY.cloudName = String(c.cloudName||"").trim();
    CLOUDINARY.uploadPreset = String(c.uploadPreset||"").trim();
    CLOUDINARY.folder = String(c.folder || "cem/listings").trim() || "cem/listings";
    CLOUDINARY.enabled = Boolean(CLOUDINARY.cloudName && CLOUDINARY.uploadPreset);
    return CLOUDINARY.enabled;
  }catch(err){
    console.warn("[Cloudinary] deshabilitado:", err);
    CLOUDINARY.enabled = false;
    return false;
  }
}

function migrateFavoritesToUid(uid){
  try{
    const u = String(uid||"");
    if(!u) return;
    const targetKey = `${LS.favorites}_${u}`;
    const existing = loadJSON(targetKey, null);
    if(existing) return; // ya tiene
    const legacy = loadJSON(LS.favorites, []);
    if(Array.isArray(legacy) && legacy.length){
      saveJSON(targetKey, legacy);
    }
  }catch{}
}

function claimDeviceListingsToUser(uid){
  try{
    const u = String(uid||"");
    if(!u) return;
    const ok = currentOwnerKey();
    const mine = loadUserListings();
    let changed = false;
    for(let i=0;i<mine.length;i++){
      const it = mine[i];
      if(!it) continue;
      if(it.ownerUid) continue;
      if(String(it.ownerKey || "") !== String(ok)) continue;
      mine[i] = { ...it, ownerUid: u, updatedAt: new Date().toISOString(), updatedAtMs: Date.now() };
      changed = true;
      remoteUpsertListing(mine[i]).catch(()=>{});
    }
    if(changed) saveUserListings(mine);
  }catch{}
}

async function remoteUpsertListing(listing){
  if(!REMOTE.enabled || !REMOTE.firestore) return;
  const id = String(listing?.id || "");
  if(!id) return;
  await REMOTE.firestore.collection("listings").doc(id).set(listing, { merge: true });
}

async function remoteEnsureListingCounters(id){
  try{
    if(!REMOTE.enabled || !REMOTE.firestore) return;
    if(typeof firebase === "undefined" || !firebase.firestore || !firebase.firestore.FieldValue) return;
    const sid = String(id||"");
    if(!sid) return;
    await REMOTE.firestore.collection("listings").doc(sid).set({
      views: firebase.firestore.FieldValue.increment(0),
      contactClicks: firebase.firestore.FieldValue.increment(0),
      popularity: firebase.firestore.FieldValue.increment(0),
    }, { merge: true });
  }catch{}
}


// ====== Sync: empujar tus publicaciones locales al backend (una vez) ======
async function syncLocalListingsToRemoteOnce(){
  try{
    if(!REMOTE.enabled || !REMOTE.firestore) return;
    const mine = loadUserListings();
    if(!mine || !mine.length) return;

    const flagKey = userScopedKey("cem_remote_sync_done_v1");
    if(loadJSON(flagKey, false)) return;

    let ok = 0, fail = 0;
    for(const it of mine){
      try{ await remoteUpsertListing(it); ok++; }
      catch(e){ fail++; }
    }
    if(fail === 0){
      saveJSON(flagKey, true);
      cemToast(`✅ Sincronizadas ${ok} publicaciones al servidor.`);
    }else{
      cemToast(`⚠️ No se pudieron sincronizar ${fail} publicaciones. Revisá reglas de Firestore / login.`);
    }
  }catch(e){
    cemToast("⚠️ No se pudo sincronizar con Firestore. Revisá la consola.");
  }
}

async function remoteDeleteListing(id){
  if(!REMOTE.enabled || !REMOTE.firestore) return;
  const sid = String(id || "");
  if(!sid) return;
  await REMOTE.firestore.collection("listings").doc(sid).delete();
}



// ====== Reportes (Firestore): guardar reportes en colección "reports" ======
async function remoteCreateReport(report){
  try{
    if(!REMOTE.enabled || !REMOTE.firestore) return false;
    const rid = String(report?.id || "");
    if(!rid) return false;
    await REMOTE.firestore.collection("reports").doc(rid).set(report, { merge: false });
    return true;
  }catch(err){
    console.warn("[Reportes] no se pudo registrar online:", err);
    return false;
  }
}

// ====== Vistas (Firestore): contador simple por publicación ======
const VIEW_COOLDOWN_MS = 10 * 60 * 1000; // 10 min por usuario/dispositivo

function viewKeyForListing(listingId){
  return `cem_viewed_v1_${identityKey()}_${String(listingId || "")}`;
}
function canCountView(listingId){
  try{
    const sid = String(listingId || "");
    if(!sid) return false;
    const k = viewKeyForListing(sid);
    const last = Number(localStorage.getItem(k) || "0");
    const now = Date.now();
    if(Number.isFinite(last) && last > 0 && (now - last) < VIEW_COOLDOWN_MS) return false;
    localStorage.setItem(k, String(now));
    return true;
  }catch{
    return true; // si falla localStorage, igual intentamos una vez
  }
}

async function remoteIncrementListingViews(listingId){
  try{
    if(!REMOTE.enabled || !REMOTE.firestore) return false;
    if(REMOTE._viewsBlocked) return false;

    const sid = String(listingId || "");
    if(!sid) return false;
    if(!canCountView(sid)) return false;

    if(typeof firebase === "undefined" || !firebase.firestore || !firebase.firestore.FieldValue) return false;

    await remoteEnsureListingCounters(sid);

    try{
      await REMOTE.firestore.collection("listings").doc(sid).update({
        views: firebase.firestore.FieldValue.increment(1),
        popularity: firebase.firestore.FieldValue.increment(1), // 1 vista = +1 popularidad
      });
    }catch(err){
      // Fallback: reglas viejas que solo permiten "views"
      await REMOTE.firestore.collection("listings").doc(sid).update({
        views: firebase.firestore.FieldValue.increment(1),
      });
    }
    return true;
  }catch(err){
    const code = String(err?.code || "").toLowerCase();
    const msg = String(err?.message || "").toLowerCase();
    const perm = code.includes("permission") || msg.includes("permission") || msg.includes("insufficient permissions");
    if(perm){
      if(!REMOTE._viewsBlocked){
        REMOTE._viewsBlocked = true;
        console.warn("[Views] deshabilitado por reglas (permission-denied).");
      }
      return false;
    }
    console.warn("[Views] no se pudo incrementar:", err);
    return false;
  }
}

function maybeCountView(listingOrId){
  try{
    if(REMOTE._viewsBlocked) return;

    const uid = currentUserUid();
    let id = listingOrId;
    let ownerUid = null;

    if(listingOrId && typeof listingOrId === "object"){
      id = listingOrId.id;
      ownerUid = listingOrId.ownerUid || null;
    }else{
      const found = (REMOTE.cache || []).find(x => String(x?.id) === String(listingOrId));
      ownerUid = found?.ownerUid || null;
    }

    // No contar tus propias vistas (evita inflar el contador y evita “autonotifs”)
    if(uid && ownerUid && String(ownerUid) === String(uid)) return;

    remoteIncrementListingViews(id).catch(()=>{});
  }catch{}
}


// ====== Contactos (Firestore): clicks en WhatsApp del anuncio ======
const CONTACT_COOLDOWN_MS = 2 * 60 * 1000; // 2 min por usuario/dispositivo

function contactKeyForListing(listingId){
  return `cem_contact_v1_${identityKey()}_${String(listingId || "")}`;
}

function isContactClickCooldownActive(listingId){
  try{
    const sid = String(listingId || "");
    if(!sid) return false;
    const k = contactKeyForListing(sid);
    const last = Number(localStorage.getItem(k) || "0");
    const now = Date.now();
    return (Number.isFinite(last) && last > 0 && (now - last) < CONTACT_COOLDOWN_MS);
  }catch{
    return false; // si falla localStorage, no bloqueamos
  }
}

function markContactClickCounted(listingId){
  try{
    const sid = String(listingId || "");
    if(!sid) return;
    const k = contactKeyForListing(sid);
    localStorage.setItem(k, String(Date.now()));
  }catch{}
}

// Asegura que haya un usuario autenticado (anon o Google) antes de escribir métricas.
// Evita que el click "Contactar" se pierda si Auth todavía está inicializando.
async function ensureSignedIn(timeoutMs=6000){
  try{
    if(!FIREBASE_CONFIG) return null;
    if(typeof firebase === "undefined" || !firebase.auth) return null;

    const auth = AUTH?.auth || firebase.auth();
    if(!auth) return null;

    // Ya hay usuario
    let u = auth.currentUser || AUTH?.user || null;
    if(u) return u;

    // Intentar login anónimo (solo si está habilitado)
    if(typeof auth.signInAnonymously === "function"){
      if(!AUTH._anonInFlight){
        AUTH._anonInFlight = auth.signInAnonymously()
          .then(()=>true)
          .catch((e)=>{ console.warn("[Auth] anon failed:", e); return false; })
          .finally(()=>{ AUTH._anonInFlight = null; });
      }
      await AUTH._anonInFlight;
    }

    const start = Date.now();
    while(Date.now() - start < timeoutMs){
      u = auth.currentUser || AUTH?.user || null;
      if(u) return u;
      await new Promise(r=>setTimeout(r,150));
    }
    return null;
  }catch{
    return null;
  }
}

async function remoteIncrementListingContactClicks(listingId){
  try{
    if(!REMOTE.enabled || !REMOTE.firestore) return false;
    if(REMOTE._contactBlocked) return false;

    const sid = String(listingId || "");
    if(!sid) return false;
    if(isContactClickCooldownActive(sid)) return false;
    // Asegurar sesión (anon/google) antes de escribir
    const _u = await ensureSignedIn(6000);
    if(!_u) return false;

    if(typeof firebase === "undefined" || !firebase.firestore || !firebase.firestore.FieldValue) return false;

    await remoteEnsureListingCounters(sid);

    try{
      await REMOTE.firestore.collection("listings").doc(sid).update({
        contactClicks: firebase.firestore.FieldValue.increment(1),
        popularity: firebase.firestore.FieldValue.increment(10), // 1 contacto = +10 popularidad
      });
    }catch(err){
      // Fallback: reglas viejas que solo permiten "contactClicks"
      await REMOTE.firestore.collection("listings").doc(sid).update({
        contactClicks: firebase.firestore.FieldValue.increment(1),
      });
    }
    markContactClickCounted(sid);
    return true;
  }catch(err){
    const code = String(err?.code || "").toLowerCase();
    const msg = String(err?.message || "");
    const perm = code.includes("permission-denied") || msg.includes("Missing or insufficient permissions") || msg.includes("insufficient permissions");
    if(perm){
      // Si todavía no hay sesión (Auth aún cargando), no bloqueamos permanentemente.
      if(currentUserUid() || (AUTH?.auth && AUTH.auth.currentUser)){
        REMOTE._contactBlocked = true;
        console.warn("[ContactClicks] deshabilitado por reglas (permission-denied). Revisá rules para permitir solo contactClicks +1.");
      }else{
        console.warn("[ContactClicks] permission-denied pero todavía sin sesión; no deshabilitamos. Probá de nuevo en 1 segundo.");
      }
      return false;
    }
    console.warn("[ContactClicks] no se pudo incrementar:", err);
    return false;
  }
}

function maybeCountContactClick(listingOrId){
  try{
    if(REMOTE._contactBlocked) return;

    const uid = currentUserUid();
    let id = listingOrId;
    let ownerUid = null;

    if(listingOrId && typeof listingOrId === "object"){
      id = listingOrId.id;
      ownerUid = listingOrId.ownerUid || null;
    }else{
      const found = (REMOTE.cache || []).find(x => String(x?.id) === String(listingOrId));
      ownerUid = found?.ownerUid || null;
    }

    // No contar tus propios clicks de contacto (evita inflar)
    if(uid && ownerUid && String(ownerUid) === String(uid)) return;

    remoteIncrementListingContactClicks(id).catch(()=>{});
  }catch{}
}

// ====== Clics / Vistas para el dueño (UI) ======

// ====== Notificaciones (vistas tipo Marketplace) ======
// Objetivo: que el dueño reciba avisos tipo “7 personas vieron tu anuncio”.
// Se genera desde el cliente comparando el campo "views" remoto (Firestore) vs el último valor visto.
// Para que no sea spam, se agrupa (batch) por publicación.

// ====== Notificaciones (vistas tipo Marketplace) ======
// Objetivo: que el dueño reciba avisos tipo “7 personas vieron tu anuncio”.
// ✅ Ahora se guardan en Firestore (multi-dispositivo) en:
//   /users/{uid}/notifications/{notifId}
// y un estado interno en:
//   /users/{uid}/meta/notif_state
//
// Importante: estas notificaciones se generan desde el cliente del dueño cuando la web está abierta.
// Si querés “push” aunque no abras la web, eso requiere Cloud Functions (backend).

const NOTIF = {
  // feed de notificaciones
  maxKeep: 120,

  // agrupación: generar notificación cuando junta >= flushCount vistas nuevas,
  // o cuando pasan flushMs desde la primera vista pendiente.
  flushCount: 1,
  flushMs: 2 * 60 * 1000,

  // contactos (WhatsApp): notificar al toque
  flushCountContacts: 1,
  flushMsContacts: 30 * 1000,

  // throttle para no procesar en cada snapshot
  processMinMs: 3 * 1000,

  // runtime
  _uid: null,
  _cache: [],
  _ready: false,
  _unsub: null,
  _processing: false,
  _lastProcessMs: 0,

  // fallback local (por seguridad)
  listBaseKey: "cem_notifications_v1",
  stateBaseKey: "cem_notif_state_v1",
};

function notifUseFirestore(){
  return Boolean(REMOTE?.enabled && REMOTE?.firestore && currentUserUid());
}

function notifRefs(){
  const uid = currentUserUid();
  if(!uid || !REMOTE?.firestore) return null;
  const userDoc = REMOTE.firestore.collection("users").doc(String(uid));
  return {
    uid: String(uid),
    notifCol: userDoc.collection("notifications"),
    stateRef: userDoc.collection("meta").doc("notif_state"),
  };
}

// ====== Local fallback (solo si no hay Firestore) ======
function notifListKey(){ return userScopedKey(NOTIF.listBaseKey); }
function notifStateKey(){ return userScopedKey(NOTIF.stateBaseKey); }

function loadLocalNotifs(){
  try{
    const arr = loadJSON(notifListKey(), []);
    return Array.isArray(arr) ? arr : [];
  }catch{ return []; }
}
function saveLocalNotifs(arr){
  try{
    const clean = (Array.isArray(arr) ? arr : []).slice(0, NOTIF.maxKeep);
    saveJSON(notifListKey(), clean);
  }catch{}
}
function loadLocalNotifState(){
  try{
    const s = loadJSON(notifStateKey(), null);
    if(!s || typeof s !== "object") return { last: {}, pending: {} };
    return {
      last: (s.last && typeof s.last === "object") ? s.last : {},
      pending: (s.pending && typeof s.pending === "object") ? s.pending : {},
    };
  }catch{ return { last: {}, pending: {} }; }
}
function saveLocalNotifState(state){
  try{ saveJSON(notifStateKey(), state); }catch{}
}

// ====== Cache + badge ======
function loadNotifs(){
  if(notifUseFirestore()){
    return Array.isArray(NOTIF._cache) ? NOTIF._cache : [];
  }
  return loadLocalNotifs();
}

function notifUnreadCount(){
  const arr = loadNotifs();
  return arr.filter(n => n && !n.read).length;
}

function updateNotifBadge(){
  try{
    const n = notifUnreadCount();
    if(notifBadge){
      notifBadge.textContent = String(n);
      notifBadge.hidden = n <= 0;
    }
  }catch{}
}

// ====== Listener Firestore (multi-dispositivo) ======
function notifStopListener(){
  try{
    if(typeof NOTIF._unsub === "function") NOTIF._unsub();
  }catch{}
  NOTIF._unsub = null;
  NOTIF._uid = null;
  NOTIF._cache = [];
  NOTIF._ready = false;
}

function notifStartListener(){
  try{
    if(!notifUseFirestore()){
      notifStopListener();
      updateNotifBadge();
      return;
    }
    const refs = notifRefs();
    if(!refs) return;

    if(NOTIF._uid === refs.uid && NOTIF._unsub) return; // ya está

    // reset por cambio de usuario
    notifStopListener();
    NOTIF._uid = refs.uid;

    NOTIF._unsub = refs.notifCol
      .orderBy("ts", "desc")
      .limit(NOTIF.maxKeep)
      .onSnapshot((snap) => {
        const arr = [];
        snap.forEach((doc) => {
          const d = doc.data() || {};
          arr.push({ id: doc.id, ...d });
        });
        NOTIF._cache = arr;
        NOTIF._ready = true;
        updateNotifBadge();
        try{
          const raw = (location.hash || "").replace(/^#/, "");
          if(raw === "/notificaciones" || raw === "#/notificaciones") renderNotifications();
        }catch{}
      }, (err) => {
        console.warn("[Notifs] onSnapshot error:", err);
        NOTIF._ready = true;
        updateNotifBadge();
      });

    updateNotifBadge();
  }catch(err){
    console.warn("[Notifs] start error:", err);
  }
}

function notifHuman(count){
  const c = Number(count) || 0;
  if(c === 1) return "1 persona vio";
  return `${c} personas vieron`;
}

function notifHumanContact(count){
  const c = Number(count) || 0;
  if(c === 1) return "1 persona te contactó";
  return `${c} personas te contactaron`;
}

function notifBuildViewData(uid, listingId, title, delta, totalViews, ts){
  const safeTitle = String(title || "tu anuncio");
  const safeDelta = Math.max(1, Number(delta) || 1);
  const safeTotal = Math.max(0, Number(totalViews) || 0);
  const when = Number(ts) || Date.now();

  return {
    ownerUid: String(uid),
    type: "views",
    listingId: String(listingId),
    title: safeTitle,
    delta: safeDelta,
    total: safeTotal,
    ts: when,
    read: false,
  };
}

function notifBuildContactData(uid, listingId, title, delta, totalContacts, ts){
  const safeTitle = String(title || "tu anuncio");
  const safeDelta = Math.max(1, Number(delta) || 1);
  const safeTotal = Math.max(0, Number(totalContacts) || 0);
  const when = Number(ts) || Date.now();

  return {
    ownerUid: String(uid),
    type: "contacts",
    listingId: String(listingId),
    title: safeTitle,
    delta: safeDelta,
    total: safeTotal,
    ts: when,
    read: false,
  };
}



// ====== Generación (comparar views vs estado) ======
function notifProcessViews(){
  try{
    // Asegurar listener siempre que podamos (badge + multi dispositivo)
    try{ notifStartListener(); }catch{}

    if(!notifUseFirestore()){
      // fallback local: mantenemos comportamiento anterior (sin multi-dispositivo)
      try{ notifProcessViewsLocal(); }catch{}
      updateNotifBadge();
      return;
    }

    const now = Date.now();
    if(now - (NOTIF._lastProcessMs || 0) < NOTIF.processMinMs) return;
    NOTIF._lastProcessMs = now;

    if(NOTIF._processing) return;
    NOTIF._processing = true;

    notifProcessViewsRemote().catch((err)=>console.warn("[Notifs] process remote error:", err))
      .finally(()=>{ NOTIF._processing = false; });
  }catch{}
}

async function notifProcessViewsRemote(){
  const refs = notifRefs();
  if(!refs) return;
  if(!REMOTE.enabled || !REMOTE.ready) return;

  const uid = refs.uid;
  const now = Date.now();

  // Tus publicaciones remotas (desde cache en tiempo real)
  const mine = (REMOTE.cache || []).filter(x => x && String(x.ownerUid || "") === String(uid));
  if(!mine.length){
    updateNotifBadge();
    return;
  }

  let flushedTotal = 0;
  let flushedViews = 0;
  let flushedContacts = 0;
  let oneDelta = 0;
  let oneType = "views";

  await REMOTE.firestore.runTransaction(async (tx) => {
    const snap = await tx.get(refs.stateRef);
    const stateRaw = snap.exists ? (snap.data() || {}) : {};
    const state = {
      // views
      last: (stateRaw.last && typeof stateRaw.last === "object") ? { ...stateRaw.last } : {},
      pending: (stateRaw.pending && typeof stateRaw.pending === "object") ? { ...stateRaw.pending } : {},

      // contactos
      lastC: (stateRaw.lastC && typeof stateRaw.lastC === "object") ? { ...stateRaw.lastC } : {},
      pendingC: (stateRaw.pendingC && typeof stateRaw.pendingC === "object") ? { ...stateRaw.pendingC } : {},
    };

    let stateChanged = false;

    // Paso 1: detectar incrementos y acumular en pending (views + contactos)
    for(const item of mine){
      const id = String(item.id || "");
      if(!id) continue;

      // ----- views -----
      const curV = Number(item.views);
      const curViews = Number.isFinite(curV) ? curV : 0;

      if(!(id in state.last)){
        // primera vez: no generamos notificación (evita spam al entrar)
        state.last[id] = curViews;
        stateChanged = true;
      }else{
        const lastViews = Number(state.last[id] || 0);
        if(curViews > lastViews){
          const delta = curViews - lastViews;
          state.last[id] = curViews;
          stateChanged = true;

          const p = state.pending[id] || { delta: 0, since: now, title: item.title || "tu anuncio", total: curViews };
          p.delta = (Number(p.delta) || 0) + delta;
          if(!p.since) p.since = now;
          p.title = item.title || p.title;
          p.total = curViews;
          state.pending[id] = p;
        }else if(curViews < lastViews){
          // si por alguna razón bajó (reset), nos re-sync
          state.last[id] = curViews;
          stateChanged = true;
        }
      }

      // ----- contactos (WhatsApp clicks) -----
      const curC0 = Number(item.contactClicks);
      const curContacts = Number.isFinite(curC0) ? curC0 : 0;

      if(!(id in state.lastC)){
        // primera vez: no generamos notificación (evita spam al entrar)
        state.lastC[id] = curContacts;
        stateChanged = true;
      }else{
        const lastContacts = Number(state.lastC[id] || 0);
        if(curContacts > lastContacts){
          const delta = curContacts - lastContacts;
          state.lastC[id] = curContacts;
          stateChanged = true;

          const p = state.pendingC[id] || { delta: 0, since: now, title: item.title || "tu anuncio", total: curContacts };
          p.delta = (Number(p.delta) || 0) + delta;
          if(!p.since) p.since = now;
          p.title = item.title || p.title;
          p.total = curContacts;
          state.pendingC[id] = p;
        }else if(curContacts < lastContacts){
          // reset / re-sync
          state.lastC[id] = curContacts;
          stateChanged = true;
        }
      }
    }

    // Paso 2: flush de pendientes (agrupación)
    const toFlushViews = [];
    for(const [id, p0] of Object.entries(state.pending || {})){
      const p = p0 || {};
      const delta = Number(p.delta) || 0;
      const since = Number(p.since) || now;
      if(delta <= 0){
        delete state.pending[id];
        stateChanged = true;
        continue;
      }
      const enough = delta >= (NOTIF.flushCount || 1);
      const old = (now - since) >= (NOTIF.flushMs || 0);
      if(enough || old){
        toFlushViews.push({ id, ...p });
        delete state.pending[id];
        stateChanged = true;
      }
    }

    const toFlushContacts = [];
    for(const [id, p0] of Object.entries(state.pendingC || {})){
      const p = p0 || {};
      const delta = Number(p.delta) || 0;
      const since = Number(p.since) || now;
      if(delta <= 0){
        delete state.pendingC[id];
        stateChanged = true;
        continue;
      }
      const enough = delta >= (NOTIF.flushCountContacts || 1);
      const old = (now - since) >= (NOTIF.flushMsContacts || 0);
      if(enough || old){
        toFlushContacts.push({ id, ...p });
        delete state.pendingC[id];
        stateChanged = true;
      }
    }

    if(!stateChanged && !toFlushViews.length && !toFlushContacts.length){
      return;
    }

    // Crear notificaciones de views
    for(const x of toFlushViews){
      const live = (REMOTE.cache || []).find(z => String(z?.id) === String(x.id));
      const title = live?.title || x.title || "tu anuncio";
      const total = Number.isFinite(Number(live?.views)) ? Number(live.views) : Number(x.total || 0);
      const delta = Math.max(1, Number(x.delta) || 1);

      tx.set(refs.notifCol.doc(), notifBuildViewData(uid, x.id, title, delta, total, now));
      flushedTotal += 1;
      flushedViews += 1;
      if(flushedTotal === 1){ oneDelta = delta; oneType = "views"; }
    }

    // Crear notificaciones de contactos
    for(const x of toFlushContacts){
      const live = (REMOTE.cache || []).find(z => String(z?.id) === String(x.id));
      const title = live?.title || x.title || "tu anuncio";
      const total = Number.isFinite(Number(live?.contactClicks)) ? Number(live.contactClicks) : Number(x.total || 0);
      const delta = Math.max(1, Number(x.delta) || 1);

      tx.set(refs.notifCol.doc(), notifBuildContactData(uid, x.id, title, delta, total, now));
      flushedTotal += 1;
      flushedContacts += 1;
      if(flushedTotal === 1){ oneDelta = delta; oneType = "contacts"; }
    }

    // Guardar estado
    tx.set(refs.stateRef, { ...state, updatedAtMs: now }, { merge: true });
  });

  // Feedback suave (fuera de la transacción)
  if(flushedTotal === 1){
    if(oneType === "contacts"){
      cemToast(`💬 ${notifHumanContact(oneDelta)}`);
    }else{
      cemToast(`👀 ${notifHuman(oneDelta)} tu anuncio`);
    }
  }else if(flushedTotal > 1){
    cemToast(`🔔 Tenés ${flushedTotal} nuevas notificaciones`);
  }

  updateNotifBadge();
}


// ====== Local fallback (viejo) ======
function notifBuildViewItemLocal(listingId, title, delta, totalViews, ts){
  const safeTitle = String(title || "tu anuncio");
  const safeDelta = Math.max(1, Number(delta) || 1);
  const safeTotal = Math.max(0, Number(totalViews) || 0);
  const when = Number(ts) || Date.now();
  return {
    id: `views_${String(listingId)}_${when}`,
    type: "views",
    listingId: String(listingId),
    title: safeTitle,
    delta: safeDelta,
    total: safeTotal,
    ts: when,
    read: false,
  };
}
function notifProcessViewsLocal(){
  // comportamiento anterior en localStorage
  const uid = currentUserUid();
  if(!uid) return;
  if(!REMOTE.enabled || !REMOTE.ready) return;

  const state = loadLocalNotifState();
  const now = Date.now();
  const mine = (REMOTE.cache || []).filter(x => x && String(x.ownerUid || "") === String(uid));
  if(!mine.length){ updateNotifBadge(); return; }

  for(const item of mine){
    const id = String(item.id || "");
    if(!id) continue;
    const cur = Number(item.views);
    const curViews = Number.isFinite(cur) ? cur : 0;

    if(!(id in state.last)){
      state.last[id] = curViews;
      continue;
    }
    const lastViews = Number(state.last[id] || 0);
    if(curViews > lastViews){
      const delta = curViews - lastViews;
      state.last[id] = curViews;

      const p = state.pending[id] || { delta: 0, since: now, title: item.title || "tu anuncio", total: curViews };
      p.delta = (Number(p.delta) || 0) + delta;
      if(!p.since) p.since = now;
      p.title = item.title || p.title;
      p.total = curViews;
      state.pending[id] = p;
    }else if(curViews < lastViews){
      state.last[id] = curViews;
    }
  }

  const toFlush = [];
  for(const [id, p0] of Object.entries(state.pending || {})){
    const p = p0 || {};
    const delta = Number(p.delta) || 0;
    const since = Number(p.since) || now;
    if(delta <= 0){
      delete state.pending[id];
      continue;
    }
    const enough = delta >= NOTIF.flushCount;
    const old = (now - since) >= NOTIF.flushMs;
    if(enough || old){
      toFlush.push({ id, ...p });
      delete state.pending[id];
    }
  }

  if(toFlush.length){
    const notifs = loadLocalNotifs();
    for(const x of toFlush){
      const live = (REMOTE.cache || []).find(z => String(z?.id) === String(x.id));
      const title = live?.title || x.title || "tu anuncio";
      const total = Number.isFinite(Number(live?.views)) ? Number(live.views) : Number(x.total || 0);
      const delta = Math.max(1, Number(x.delta) || 1);
      notifs.unshift(notifBuildViewItemLocal(x.id, title, delta, total, now));
    }
    saveLocalNotifs(notifs);
  }

  saveLocalNotifState(state);
  updateNotifBadge();
}

// ====== UI (render + acciones) ======
function renderNotifications(){
  try{
    if(!notifList || !notifEmpty) return;

    const arr = loadNotifs().filter(Boolean).sort((a,b) => (Number(b.ts||0) - Number(a.ts||0)));
    notifList.innerHTML = "";

    if(!arr.length){
      notifEmpty.hidden = false;
      updateNotifBadge();
      return;
    }
    notifEmpty.hidden = true;

    for(const n of arr){
      const id = String(n.id || "");
      const listingId = String(n.listingId || "");
      const title = String(n.title || "tu anuncio");
      const delta = Number(n.delta) || 0;
      const total = Number(n.total) || 0;
      const whenIso = new Date(Number(n.ts)||Date.now()).toISOString();
      const when = timeAgo(whenIso);

      const type = String(n.type || "views");
      const isContact = (type === "contacts" || type === "contact");
      const icon = isContact ? "💬" : "👀";
      const headline = isContact ? `${icon} ${notifHumanContact(delta)} por WhatsApp` : `${icon} ${notifHuman(delta)} tu anuncio`;
      const totalLabel = isContact ? "Contactos" : "Vistas";

      const wrap = document.createElement("div");
      wrap.className = "adminReport notifItem" + (n.read ? "" : " unread");

      wrap.innerHTML = `
        <div class="adminReportTop">
          <div>
            <div class="notifTitle">${headline}</div>
            <div class="muted" style="margin-top:4px;">“${escapeHTML(title)}”</div>
            <div class="notifMeta">
              <span class="badgeTiny">${escapeHTML(totalLabel)}: ${escapeHTML(String(total))}</span>
              <span class="badgeTiny">${escapeHTML(when)}</span>
            </div>
          </div>
          <div class="muted" style="font-weight:900;">${n.read ? "" : "●"}</div>
        </div>

        <div class="notifActions">
          <button class="btn btnGhost" type="button" data-act="open" data-id="${escapeHTML(listingId)}">Ver</button>
          <button class="btn btnGhost" type="button" data-act="read" data-nid="${escapeHTML(id)}">${n.read ? "Leída" : "Marcar leída"}</button>
          <button class="btn btnGhost" type="button" data-act="del" data-nid="${escapeHTML(id)}">Borrar</button>
        </div>
      `;

      wrap.addEventListener("click", (e) => {
        const btn = e.target?.closest?.("button");
        if(!btn) return;
        const act = btn.getAttribute("data-act");
        const nid = btn.getAttribute("data-nid");
        const lid = btn.getAttribute("data-id");

        if(act === "open" && lid){
          // marca como leída al abrir
          markNotifRead(nid || id);
          location.hash = `#/p/${encodeURIComponent(String(lid))}`;
          return;
        }
        if(act === "read" && nid){
          markNotifRead(nid);
          renderNotifications();
          updateNotifBadge();
          return;
        }
        if(act === "del" && nid){
          deleteNotif(nid);
          renderNotifications();
          updateNotifBadge();
          return;
        }
      });

      notifList.appendChild(wrap);
    }

    updateNotifBadge();
  }catch(err){
    console.warn("[Notifs] render error:", err);
  }
}

function markNotifRead(notifId){
  try{
    const id = String(notifId || "");
    if(!id) return;

    if(notifUseFirestore()){
      const refs = notifRefs();
      if(!refs) return;

      // Optimista
      try{
        for(const n of (NOTIF._cache || [])){
          if(n && String(n.id) === id){ n.read = true; }
        }
      }catch{}
      updateNotifBadge();

      refs.notifCol.doc(id).set({ read: true, readAtMs: Date.now() }, { merge: true })
        .catch((e)=>console.warn("[Notifs] mark read failed:", e));
      return;
    }

    // fallback local
    const arr = loadLocalNotifs();
    let changed = false;
    for(const n of arr){
      if(n && String(n.id) === id && !n.read){
        n.read = true;
        changed = true;
      }
    }
    if(changed) saveLocalNotifs(arr);
  }catch{}
}

function markAllNotifsRead(){
  try{
    if(notifUseFirestore()){
      const refs = notifRefs();
      if(!refs) return;

      const unread = (NOTIF._cache || []).filter(n => n && !n.read);
      if(!unread.length) return;

      // Optimista
      for(const n of unread){ n.read = true; }
      updateNotifBadge();

      const batch = REMOTE.firestore.batch();
      for(const n of unread){
        const docId = String(n.id || "");
        if(!docId) continue;
        batch.set(refs.notifCol.doc(docId), { read: true, readAtMs: Date.now() }, { merge: true });
      }
      batch.commit().catch((e)=>console.warn("[Notifs] mark all failed:", e));
      return;
    }

    const arr = loadLocalNotifs();
    let changed = false;
    for(const n of arr){
      if(n && !n.read){ n.read = true; changed = true; }
    }
    if(changed) saveLocalNotifs(arr);
  }catch{}
}

function deleteNotif(notifId){
  try{
    const id = String(notifId || "");
    if(!id) return;

    if(notifUseFirestore()){
      const refs = notifRefs();
      if(!refs) return;

      // Optimista
      NOTIF._cache = (NOTIF._cache || []).filter(n => n && String(n.id) !== id);
      updateNotifBadge();

      refs.notifCol.doc(id).delete().catch((e)=>console.warn("[Notifs] delete failed:", e));
      return;
    }

    const arr = loadLocalNotifs().filter(n => n && String(n.id) !== id);
    saveLocalNotifs(arr);
  }catch{}
}

function clearNotifs(){
  try{
    if(notifUseFirestore()){
      const refs = notifRefs();
      if(!refs) return;

      const cur = (NOTIF._cache || []).slice();
      if(!cur.length) return;

      // Optimista
      NOTIF._cache = [];
      updateNotifBadge();

      const batch = REMOTE.firestore.batch();
      for(const n of cur){
        const docId = String(n.id || "");
        if(!docId) continue;
        batch.delete(refs.notifCol.doc(docId));
      }
      batch.commit().catch((e)=>console.warn("[Notifs] clear failed:", e));
      return;
    }

    saveLocalNotifs([]);
  }catch{}
}


// Nota: el contador ya existe como campo "views" y se incrementa al abrir el detalle.
// En "Mis publicaciones" lo mostramos como "clics" (vistas) para que el usuario lo vea.


// ====== Demo data (después lo conectamos a backend) ======
const quick = ["Vehículos", "Inmuebles", "Servicios", "Tecnología", "Empleo"];

const categories = [
  { icon:"🚗", name:"Vehículos" },
  { icon:"🏠", name:"Inmuebles" },
  { icon:"🛠️", name:"Servicios" },
  { icon:"🛒", name:"Artículos" },
  { icon:"💼", name:"Empleo" },
  { icon:"🐾", name:"Mascotas" },
  { icon:"🎮", name:"Tecnología" },
  { icon:"🍇", name:"Regional" },
];

// Departamentos de Mendoza (para selector de ubicación)
const MENDOZA_DEPARTMENTS = [
  "Capital",
  "Godoy Cruz",
  "Guaymallén",
  "Las Heras",
  "Lavalle",
  "La Paz",
  "Luján de Cuyo",
  "Maipú",
  "San Martín",
  "Rivadavia",
  "Junín",
  "Santa Rosa",
  "San Carlos",
  "Tunuyán",
  "Tupungato",
  "San Rafael",
  "General Alvear",
  "Malargüe",
];


function minutesAgo(min){
  return new Date(Date.now() - min*60*1000).toISOString();
}

// Publicaciones demo (ahora con createdAt + imágenes placeholder coherentes)
const demoLatest = [
  { id:1,title:"Impresora Brother T720dw (WiFi) — impecable", price:"$ 590.000", time:"hace 10 min", tag:"Tecnología", category:"Tecnología", description:"Impresora multifunción con WiFi. Incluye sistema de tinta, cables y está lista para imprimir. Se puede probar en el momento.", createdAt: minutesAgo(10) },
  { id:2,title:"Llaveros / Dijes de porcelana fría personalizados", price:"Consultar", time:"hace 3 min", tag:"Artículos",category:"Artículos", description:"Llaveros y dijes hechos a mano. Personalizables con nombres, colores y temática. Entrega en Mendoza y envíos a coordinar.", createdAt: minutesAgo(3) },
  { id:3,title:"Asesoría monotributo — altas y recategorización", price:"Consultar", time:"hace 11 min", tag:"Servicios",category:"Servicios", description:"Asesoría para altas, recategorización, facturación y dudas de AFIP. Atención por WhatsApp o videollamada. Turnos en el día.", createdAt: minutesAgo(11) },
  { id:4,title:"Bicicleta MTB rodado 29 — lista para usar", price:"$ 180.000", time:"hace 22 min", tag:"Vehículos",category:"Vehículos", description:"MTB rodado 29, cambios funcionando, frenos OK. Ideal para ciudad y ripio liviano. Se entrega con luces y soporte para caramañola.", createdAt: minutesAgo(22) },
  { id:5,title:"Alquiler temporario en Godoy Cruz — 2 amb", price:"Consultar", time:"hace 35 min", tag:"Inmuebles",category:"Inmuebles", description:"Departamento 2 ambientes, amoblado. Zona Godoy Cruz, cerca de comercios. Disponible por noche/semana. Check-in flexible.", createdAt: minutesAgo(35) },
  { id:6,title:"Vendo iPhone 12 Pro — batería 86%", price:"$ 420.000", time:"hace 55 min", tag:"Tecnología", category:"Tecnología", description:"iPhone 12 Pro 128GB, batería 86%. Siempre con funda/vidrio. Incluye caja y cable. Se puede ver y probar en persona.", createdAt: minutesAgo(55) },
];

const featured = [
  { title:"Honda XR250 — muy cuidada", price:"U$S 3.500", meta:"Vehículos" },
  { title:"Juego de comedor 6 sillas", price:"$ 210.000", meta:"Artículos" },
  { title:"Terreno en Maipú — oportunidad", price:"U$S 12.000", meta:"Inmuebles" },
  { title:"Servicio técnico notebooks", price:"Consultar", meta:"Servicios" },
];

// ====== Placeholders de imágenes (evita las “demo raras”) ======
function catIcon(cat){
  const found = categories.find(c => c.name.toLowerCase() === String(cat||"").toLowerCase());
  return found?.icon || "🛍️";
}

function makePlaceholder(title, category){
  const icon = catIcon(category);
  const t = String(title || "Publicación").slice(0, 48);
  const c = String(category || "Compras").slice(0, 24);

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="600">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#7B1E3B"/>
        <stop offset="100%" stop-color="#A22C55"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="760" cy="120" r="140" fill="rgba(255,255,255,.10)"/>
    <circle cx="140" cy="520" r="180" fill="rgba(255,255,255,.08)"/>
    <text x="50" y="110" font-size="80">${icon}</text>
    <text x="50" y="185" font-size="44" font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial" font-weight="900" fill="#fff">${escapeXML(c)}</text>
    <text x="50" y="250" font-size="34" font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial" font-weight="800" fill="rgba(255,255,255,.92)">${escapeXML(t)}</text>
    <text x="50" y="545" font-size="22" font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial" font-weight="800" fill="rgba(255,255,255,.80)">compras-en-mendoza</text>
  </svg>`.trim();

  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function escapeXML(str){
  return String(str)
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&apos;");
}

// Setear placeholders
demoLatest.forEach(it => { it.img = makePlaceholder(it.title, it.category || it.tag); });
featured.forEach(it => { it.img = makePlaceholder(it.title, it.meta); });

// ====== Estado global ======
const state = {
  q: "",
  category: "Todas",
  jobSide: "",     // filtro para Empleo (employer/seeker)
  jobClass: "",    // filtro para clasificación de Empleo
  min: null,
  max: null,
  dept: "",       // filtro por departamento
  locality: "",   // filtro por localidad/zona
  order: "recent", // recent | relevance | price_asc | price_desc
  onlyPrice: false,   // solo con precio (numérico)
  onlyPhotos: false,  // solo con fotos reales (no placeholder)
  condition: "",      // filtro por condición (nuevo/usado)
};

// ====== DOM refs ======
const quickRow = document.getElementById("quickRow");
const categoryChips = document.getElementById("categoryChips");
const latestGrid = document.getElementById("latestGrid");
const featuredRail = document.getElementById("featuredRail");
const resultCountEl = document.getElementById("resultCount");

const homeEmpty = document.getElementById("homeEmpty");
const emptyTryCategoryBtn = document.getElementById("emptyTryCategory");
const emptyClearFiltersBtn = document.getElementById("emptyClearFilters");

const searchForm = document.getElementById("searchForm");
const qEl = document.getElementById("q");
const searchCategoryEl = document.getElementById("searchCategory");
const viewAllCategories = document.getElementById("viewAllCategories");
const openOrder = document.getElementById("openOrder");

// Views
const views = {
  "/": document.getElementById("view-home"),
  "/publicar": document.getElementById("view-publicar"),
  "/favoritos": document.getElementById("view-favoritos"),
  "/mis-publicaciones": document.getElementById("view-mis"),
  "/notificaciones": document.getElementById("view-notificaciones"),
  "/seguridad": document.getElementById("view-seguridad"),
  "/terminos": document.getElementById("view-terminos"),
  "/privacidad": document.getElementById("view-privacidad"),
  "/contacto": document.getElementById("view-contacto"),
  "/cuenta": document.getElementById("view-cuenta"),
  "/admin": document.getElementById("view-admin"),
};

// Admin view
const adminNavLink = document.getElementById("adminNavLink");
const adminFooterLink = document.getElementById("adminFooterLink");
const adminGate = document.getElementById("adminGate");
const adminGateMsg = document.getElementById("adminGateMsg");
const adminUidLabel = document.getElementById("adminUidLabel");
const adminEmailLabel = document.getElementById("adminEmailLabel");
const adminCopyUidBtn = document.getElementById("adminCopyUidBtn");
const adminCopyEmailBtn = document.getElementById("adminCopyEmailBtn");
const adminEnrollBtn = document.getElementById("adminEnrollBtn");
const adminPanel = document.getElementById("adminPanel");
const adminTabListings = document.getElementById("adminTabListings");
const adminTabReports = document.getElementById("adminTabReports");
const adminRefreshBtn = document.getElementById("adminRefreshBtn");
const adminListingsPane = document.getElementById("adminListingsPane");
const adminReportsPane = document.getElementById("adminReportsPane");
const adminSearchEl = document.getElementById("adminSearch");
const adminModerationEl = document.getElementById("adminModeration");
const adminListingsGrid = document.getElementById("adminListingsGrid");
const adminListingsEmpty = document.getElementById("adminListingsEmpty");
const adminReportsList = document.getElementById("adminReportsList");
const adminReportsEmpty = document.getElementById("adminReportsEmpty");

// Favorites & my listings views
const favoritesGrid = document.getElementById("favoritesGrid");
const favoritesEmpty = document.getElementById("favoritesEmpty");
const myGrid = document.getElementById("myGrid");
const myEmpty = document.getElementById("myEmpty");

// Notifications
const notifNavLink = document.getElementById("notifNavLink");
const notifBadge = document.getElementById("notifBadge");
const notifList = document.getElementById("notifList");
const notifEmpty = document.getElementById("notifEmpty");
const notifMarkAllReadBtn = document.getElementById("notifMarkAllReadBtn");
const notifClearBtn = document.getElementById("notifClearBtn");
const notifRefreshBtn = document.getElementById("notifRefreshBtn");

// Publish form
const publishBtn = document.getElementById("publishBtn");
const publishForm = document.getElementById("publishForm");
const pubTitle = document.getElementById("pubTitle");
const pubPrice = document.getElementById("pubPrice");
const pubCategory = document.getElementById("pubCategory");
const pubConsult = document.getElementById("pubConsult");
const pubDesc = document.getElementById("pubDesc");
const pubImg = document.getElementById("pubImg");
const pubImg2 = document.getElementById("pubImg2");
const pubImg3 = document.getElementById("pubImg3");
const pubFiles = document.getElementById("pubFiles");
const pubFilePreview = document.getElementById("pubFilePreview");



// ====== Borrador de publicación (autosave local) ======
const PUBLISH_DRAFT_KEY = "cem_publish_draft_v1";
let pubDraftTimer = null;
let pubDraftRestoring = false;

function publishDraftKey(){
  return userScopedKey(PUBLISH_DRAFT_KEY);
}
function isEditMode(){
  try{ return Boolean(pubId && String(pubId.value || "").trim()); }catch{ return false; }
}
function collectPublishDraft(){
  return {
    v: 1,
    updatedAtMs: Date.now(),

    // básicos
    title: String(pubTitle?.value || ""),
    category: String(pubCategory?.value || ""),
    price: String(pubPrice?.value || ""),
    consult: Boolean(pubConsult?.checked),
    description: String(pubDesc?.value || ""),

    // producto
    condition: String(pubCondition?.value || ""),
    delivery: String(pubDelivery?.value || ""),
    brand: String(pubBrand?.value || ""),
    model: String(pubModel?.value || ""),

    // ubicación
    dept: String(pubDept?.value || ""),
    locality: String(pubLocality?.value || ""),
    zone: String(pubZone?.value || ""),

    // fotos (URLs)
    img: String(pubImg?.value || ""),
    img2: String(pubImg2?.value || ""),
    img3: String(pubImg3?.value || ""),

    // servicios
    service: {
      type: String(svcType?.value || ""),
      coverage: String(svcCoverage?.value || ""),
      modality: String(svcMode?.value || ""),
      availability: String(svcAvailability?.value || ""),
      eta: String(svcEta?.value || ""),
      includes: String(svcIncludes?.value || ""),
      warranty: String(svcWarranty?.value || ""),
      experience: String(svcExperience?.value || ""),
      priceMode: String(svcPriceMode?.value || ""),
    },

    // empleo
    job: {
      side: String(jobSide?.value || "employer"),
      role: String(jobRole?.value || ""),
      classification: String(jobClass?.value || ""),
      classificationOther: String(jobClassOther?.value || ""),
      company: String(jobCompany?.value || ""),
      applyVia: String(jobApplyVia?.value || ""),
      applyUrl: String(jobApplyUrl?.value || ""),
      requirements: String(jobRequirements?.value || ""),
      cvUrl: String(jobCvUrl?.value || ""),

      type: String(jobType?.value || ""),
      modality: String(jobMode?.value || ""),
      availability: String(jobAvailability?.value || ""),
      experience: String(jobExperience?.value || ""),
      salaryMode: String(jobSalaryMode?.value || ""),
    },

    // inmuebles
    realEstate: {
      type: String(reType?.value || ""),
      operation: String(reOperation?.value || ""),
      rooms: String(reRooms?.value || ""),
      bedrooms: String(reBedrooms?.value || ""),
      bathrooms: String(reBathrooms?.value || ""),
      garage: String(reGarage?.value || ""),
      coveredM2: String(reCoveredM2?.value || ""),
      totalM2: String(reTotalM2?.value || ""),
      furnished: String(reFurnished?.value || ""),
      expenses: String(reExpenses?.value || ""),
      credit: String(reCredit?.value || ""),
      ageYears: String(reAgeYears?.value || ""),
    },

    // mascotas
    pet: {
      species: String(petSpecies?.value || ""),
      dealMode: String(petDealMode?.value || ""),
      breed: String(petBreed?.value || ""),
      age: String(petAge?.value || ""),
      sex: String(petSex?.value || ""),
      size: String(petSize?.value || ""),
      vaccinated: String(petVaccinated?.value || ""),
      neutered: String(petNeutered?.value || ""),
      dewormed: String(petDewormed?.value || ""),
      color: String(petColor?.value || ""),
    },

    // regional
    regional: {
      type: String(regType?.value || ""),
      origin: String(regOrigin?.value || ""),
      presentation: String(regPresentation?.value || ""),
      process: String(regProcess?.value || ""),
      storage: String(regStorage?.value || ""),
      expiry: String(regExpiry?.value || ""),
    },
  };
}

function hasDraftContent(d){
  if(!d) return false;
  const simple = ["title","price","description","brand","model","img","img2","img3","dept","locality","zone"];
  if(simple.some(k => String(d[k] || "").trim())) return true;
  if(String(d.category || "").trim()) return true;

  const blocks = [d.service, d.job, d.realEstate, d.pet, d.regional];
  for(const b of blocks){
    if(!b) continue;
    for(const v of Object.values(b)){
      if(String(v || "").trim()) return true;
    }
  }
  return false;
}

function savePublishDraftNow(){
  try{
    if(!publishForm) return;
    if(pubDraftRestoring) return;
    if(isEditMode()) return; // no pisar modo edición
    const d = collectPublishDraft();
    if(!hasDraftContent(d)){
      try{ localStorage.removeItem(publishDraftKey()); }catch{}
      return;
    }
    saveJSON(publishDraftKey(), d);
  }catch{}
}

function savePublishDraftDebounced(){
  if(pubDraftTimer) clearTimeout(pubDraftTimer);
  pubDraftTimer = setTimeout(() => {
    pubDraftTimer = null;
    savePublishDraftNow();
  }, 420);
}

function clearPublishDraft(){
  try{ localStorage.removeItem(publishDraftKey()); }catch{}
}

function publishFormLooksEmpty(){
  try{
    const fields = [pubTitle, pubPrice, pubDesc, pubImg, pubImg2, pubImg3, pubBrand, pubModel];
    return fields.every(el => !el || !String(el.value || "").trim());
  }catch{
    return true;
  }
}

function applyPublishDraft(d){
  if(!d) return;

  pubDraftRestoring = true;
  try{
    if(pubTitle) pubTitle.value = String(d.title || "");
    if(pubCategory) pubCategory.value = String(d.category || "");
    if(pubPrice) pubPrice.value = String(d.price || "");
    if(pubConsult) pubConsult.checked = Boolean(d.consult);
    if(pubDesc) pubDesc.value = String(d.description || "");

    if(pubCondition) pubCondition.value = String(d.condition || "");
    if(pubDelivery) pubDelivery.value = String(d.delivery || "");
    if(pubBrand) pubBrand.value = String(d.brand || "");
    if(pubModel) pubModel.value = String(d.model || "");

    if(pubDept) pubDept.value = String(d.dept || "");
    if(pubLocality) pubLocality.value = String(d.locality || "");
    if(pubZone) pubZone.value = String(d.zone || "");

    if(pubImg) pubImg.value = String(d.img || "");
    if(pubImg2) pubImg2.value = String(d.img2 || "");
    if(pubImg3) pubImg3.value = String(d.img3 || "");

    const svc = d.service || {};
    if(svcType) svcType.value = String(svc.type || "");
    if(svcCoverage) svcCoverage.value = String(svc.coverage || "");
    if(svcMode) svcMode.value = String(svc.modality || "");
    if(svcAvailability) svcAvailability.value = String(svc.availability || "");
    if(svcEta) svcEta.value = String(svc.eta || "");
    if(svcIncludes) svcIncludes.value = String(svc.includes || "");
    if(svcWarranty) svcWarranty.value = String(svc.warranty || "");
    if(svcExperience) svcExperience.value = String(svc.experience || "");
    if(svcPriceMode) svcPriceMode.value = String(svc.priceMode || "");

    const job = d.job || {};
    if(jobSide) jobSide.value = String(job.side || "employer");
    if(jobRole) jobRole.value = String(job.role || "");
    if(jobClass) jobClass.value = String(job.classification || "");
    if(jobClassOther) jobClassOther.value = String(job.classificationOther || "");
    if(jobCompany) jobCompany.value = String(job.company || "");
    if(jobApplyVia) jobApplyVia.value = String(job.applyVia || "");
    if(jobApplyUrl) jobApplyUrl.value = String(job.applyUrl || "");
    if(jobRequirements) jobRequirements.value = String(job.requirements || "");
    if(jobCvUrl) jobCvUrl.value = String(job.cvUrl || "");

    syncJobSideUI();
    syncJobClassUI();
    if(jobType) jobType.value = String(job.type || "");
    if(jobMode) jobMode.value = String(job.modality || "");
    if(jobAvailability) jobAvailability.value = String(job.availability || "");
    if(jobExperience) jobExperience.value = String(job.experience || "");
    if(jobSalaryMode) jobSalaryMode.value = String(job.salaryMode || "");

    const re = d.realEstate || {};
    if(reType) reType.value = String(re.type || "");
    if(reOperation) reOperation.value = String(re.operation || "");
    if(reRooms) reRooms.value = String(re.rooms || "");
    if(reBedrooms) reBedrooms.value = String(re.bedrooms || "");
    if(reBathrooms) reBathrooms.value = String(re.bathrooms || "");
    if(reGarage) reGarage.value = String(re.garage || "");
    if(reCoveredM2) reCoveredM2.value = String(re.coveredM2 || "");
    if(reTotalM2) reTotalM2.value = String(re.totalM2 || "");
    if(reFurnished) reFurnished.value = String(re.furnished || "");
    if(reExpenses) reExpenses.value = String(re.expenses || "");
    if(reCredit) reCredit.value = String(re.credit || "");
    if(reAgeYears) reAgeYears.value = String(re.ageYears || "");

    const p = d.pet || {};
    if(petSpecies) petSpecies.value = String(p.species || "");
    if(petDealMode) petDealMode.value = String(p.dealMode || "");
    if(petBreed) petBreed.value = String(p.breed || "");
    if(petAge) petAge.value = String(p.age || "");
    if(petSex) petSex.value = String(p.sex || "");
    if(petSize) petSize.value = String(p.size || "");
    if(petVaccinated) petVaccinated.value = String(p.vaccinated || "");
    if(petNeutered) petNeutered.value = String(p.neutered || "");
    if(petDewormed) petDewormed.value = String(p.dewormed || "");
    if(petColor) petColor.value = String(p.color || "");

    const reg = d.regional || {};
    if(regType) regType.value = String(reg.type || "");
    if(regOrigin) regOrigin.value = String(reg.origin || "");
    if(regPresentation) regPresentation.value = String(reg.presentation || "");
    if(regProcess) regProcess.value = String(reg.process || "");
    if(regStorage) regStorage.value = String(reg.storage || "");
    if(regExpiry) regExpiry.value = String(reg.expiry || "");
  }finally{
    pubDraftRestoring = false;
  }

  try{ updatePubBrandModelUI(); }catch{}
  try{ syncPriceUIForCategory(); }catch{}
}

function restorePublishDraftIfAny(){
  try{
    if(!publishForm) return false;
    if(isEditMode()) return false;

    const d = loadJSON(publishDraftKey(), null);
    if(!d || !hasDraftContent(d)) return false;

    // No pisar si ya empezaste a escribir algo
    if(!publishFormLooksEmpty()) return false;

    applyPublishDraft(d);
    if(publishMsg) setMsg(publishMsg, "📝 Borrador restaurado automáticamente.", false);
    return true;
  }catch{
    return false;
  }
}

function attachPublishDraftAutosave(){
  if(!publishForm) return;

  const els = [
    pubTitle, pubCategory, pubPrice, pubConsult, pubDesc,
    pubCondition, pubDelivery, pubBrand, pubModel,
    pubDept, pubLocality, pubZone,
    pubImg, pubImg2, pubImg3,

    svcType, svcCoverage, svcMode, svcAvailability, svcEta, svcIncludes, svcWarranty, svcExperience, svcPriceMode,
    jobSide, jobRole, jobClass, jobClassOther, jobCompany, jobApplyVia, jobApplyUrl, jobRequirements, jobCvUrl, jobType, jobMode, jobAvailability, jobExperience, jobSalaryMode,
    reType, reOperation, reRooms, reBedrooms, reBathrooms, reGarage, reCoveredM2, reTotalM2, reFurnished, reExpenses, reCredit, reAgeYears,
    petSpecies, petDealMode, petBreed, petAge, petSex, petSize, petVaccinated, petNeutered, petDewormed, petColor,
    regType, regOrigin, regPresentation, regProcess, regStorage, regExpiry,
  ].filter(Boolean);

  for(const el of els){
    try{
      el.addEventListener("input", savePublishDraftDebounced);
      el.addEventListener("change", savePublishDraftDebounced);
    }catch{}
  }
}

const pubCondition = document.getElementById("pubCondition");
const pubDelivery = document.getElementById("pubDelivery");
const pubBrand = document.getElementById("pubBrand");
const pubModel = document.getElementById("pubModel");
const pubBrandModelRow = document.getElementById("pubBrandModelRow");
const pubId = document.getElementById("pubId");
const pubDept = document.getElementById("pubDept");
const pubLocality = document.getElementById("pubLocality");
const pubZone = document.getElementById("pubZone");
const publishMsg = document.getElementById("publishMsg");
const pubReset = document.getElementById("pubReset");
const pubPriceLabel = document.getElementById("pubPriceLabel");
const pubCondDeliveryRow = document.getElementById("pubCondDeliveryRow");
const pubConsultRow = document.getElementById("pubConsultRow");

// Bloques por categoría (Servicios / Empleo)
const pubServiceBlock = document.getElementById("pubServiceBlock");
const svcType = document.getElementById("svcType");
const svcCoverage = document.getElementById("svcCoverage");
const svcMode = document.getElementById("svcMode");
const svcAvailability = document.getElementById("svcAvailability");
const svcPriceMode = document.getElementById("svcPriceMode");
const svcEta = document.getElementById("svcEta");
const svcIncludes = document.getElementById("svcIncludes");
const svcWarranty = document.getElementById("svcWarranty");
const svcExperience = document.getElementById("svcExperience");

const pubJobBlock = document.getElementById("pubJobBlock");
const jobSide = document.getElementById("jobSide");
const jobRole = document.getElementById("jobRole");
const jobClass = document.getElementById("jobClass");
const jobClassOtherWrap = document.getElementById("jobClassOtherWrap");
const jobClassOther = document.getElementById("jobClassOther");
const jobEmployerFields = document.getElementById("jobEmployerFields");
const jobSeekerFields = document.getElementById("jobSeekerFields");
const jobCompany = document.getElementById("jobCompany");
const jobApplyVia = document.getElementById("jobApplyVia");
const jobApplyUrlWrap = document.getElementById("jobApplyUrlWrap");
const jobApplyUrl = document.getElementById("jobApplyUrl");
const jobRequirements = document.getElementById("jobRequirements");
const jobCvUrl = document.getElementById("jobCvUrl");
const jobType = document.getElementById("jobType");
const jobMode = document.getElementById("jobMode");
const jobAvailability = document.getElementById("jobAvailability");
const jobExperience = document.getElementById("jobExperience");
const jobSalaryMode = document.getElementById("jobSalaryMode");



const JOB_CLASS_LABELS = {};
function initJobClassLabels(){
  try{
    const sels = [jobClass, document.getElementById("filterJobClass")];
    for(const sel of sels){
      if(!sel) continue;
      for(const opt of Array.from(sel.options || [])){
        const v = String(opt.value || "").trim();
        if(v) JOB_CLASS_LABELS[v] = String(opt.textContent || "").trim();
      }
    }
  }catch{}
}
function jobClassLabel(key){
  const k = String(key || "").trim();
  return JOB_CLASS_LABELS[k] || "";
}

// inicializar mapeo (sirve para detalle y búsqueda)
initJobClassLabels();

// Bloques por categoría (Inmuebles / Mascotas)
const pubRealEstateBlock = document.getElementById("pubRealEstateBlock");
const reType = document.getElementById("reType");
const reOperation = document.getElementById("reOperation");
const reRooms = document.getElementById("reRooms");
const reBedrooms = document.getElementById("reBedrooms");
const reBathrooms = document.getElementById("reBathrooms");
const reGarage = document.getElementById("reGarage");
const reCoveredM2 = document.getElementById("reCoveredM2");
const reTotalM2 = document.getElementById("reTotalM2");
const reFurnished = document.getElementById("reFurnished");
const reExpenses = document.getElementById("reExpenses");
const reCredit = document.getElementById("reCredit");
const reAgeYears = document.getElementById("reAgeYears");

const pubPetsBlock = document.getElementById("pubPetsBlock");
const petSpecies = document.getElementById("petSpecies");
const petDealMode = document.getElementById("petDealMode");
const petBreed = document.getElementById("petBreed");
const petAge = document.getElementById("petAge");
const petSex = document.getElementById("petSex");
const petSize = document.getElementById("petSize");
const petVaccinated = document.getElementById("petVaccinated");
const petNeutered = document.getElementById("petNeutered");
const petDewormed = document.getElementById("petDewormed");
const petColor = document.getElementById("petColor");

// Bloque por categoría (Regional)
const pubRegionalBlock = document.getElementById("pubRegionalBlock");
const regType = document.getElementById("regType");
const regOrigin = document.getElementById("regOrigin");
const regPresentation = document.getElementById("regPresentation");
const regProcess = document.getElementById("regProcess");
const regStorage = document.getElementById("regStorage");
const regExpiry = document.getElementById("regExpiry");

let __draftAutosaveBound = false;
function attachPublishDraftAutosaveOnce(){
  if(__draftAutosaveBound) return;
  __draftAutosaveBound = true;
  attachPublishDraftAutosave();
}

// ====== Anti-spam: honeypot (campo trampa para bots) ======
let __publishHoneypotReady = false;
function ensurePublishHoneypotOnce(){
  try{
    if(__publishHoneypotReady) return;
    if(!publishForm) return;
    // Ya existe
    if(document.getElementById("pubWebsite")) { __publishHoneypotReady = true; return; }

    const wrap = document.createElement("div");
    // Oculto fuera de pantalla (muchos bots rellenan igual)
    wrap.style.position = "absolute";
    wrap.style.left = "-10000px";
    wrap.style.top = "auto";
    wrap.style.width = "1px";
    wrap.style.height = "1px";
    wrap.style.overflow = "hidden";

    wrap.innerHTML = `
      <label class="field">
        <span>Website</span>
        <input id="pubWebsite" name="website" type="text" autocomplete="off" tabindex="-1" />
      </label>
    `;
    publishForm.prepend(wrap);
    __publishHoneypotReady = true;
  }catch{}
}
function publishHoneypotValue(){
  try{ return String(document.getElementById("pubWebsite")?.value || "").trim(); }catch{ return ""; }
}

// Login demo
const loginForm = document.getElementById("loginForm");
const userName = document.getElementById("userName");
const userContact = document.getElementById("userContact");
const userHours = document.getElementById("userHours");
const userDept = document.getElementById("userDept");
const userLocality = document.getElementById("userLocality");
const userZone = document.getElementById("userZone");
const userPhoto = document.getElementById("userPhoto");
const userPhotoFile = document.getElementById("userPhotoFile");
const clearUserPhotoBtn = document.getElementById("clearUserPhotoBtn");
const accAvatar = document.getElementById("accAvatar");
const accAvatarFallback = document.getElementById("accAvatarFallback");
const accountHistoryList = document.getElementById("accountHistoryList");
const accountHistoryEmpty = document.getElementById("accountHistoryEmpty");
const histSyncBadge = document.getElementById("histSyncBadge");

const clearHistoryBtn = document.getElementById("clearHistoryBtn");
const clearFavoritesBtn = document.getElementById("clearFavoritesBtn");
const clearDraftBtn = document.getElementById("clearDraftBtn");
const accountToolsMsg = document.getElementById("accountToolsMsg");

// Mi cuenta: accesos rápidos
const accMyCount = document.getElementById("accMyCount");
const accFavCount = document.getElementById("accFavCount");
const accNotifCount = document.getElementById("accNotifCount");
const accAdminLink = document.getElementById("accAdminLink");
const loginMsg = document.getElementById("loginMsg");
const logoutBtn = document.getElementById("logoutBtn");
const sheetSub = document.getElementById("sheetSub");

// Auth UI (login real)
const googleLoginBtn = document.getElementById("googleLoginBtn");
const prefillFromGoogleBtn = document.getElementById("prefillFromGoogleBtn");
const copyUidBtn = document.getElementById("copyUidBtn");
const authDetailsEl = document.getElementById("authDetails");
const authStatusEl = document.getElementById("authStatus");
const authMsgEl = document.getElementById("authMsg");

// Ads
const adLink = document.getElementById("adLink");
const adImg = document.getElementById("adImg");
const adFallback = document.getElementById("adFallback");

// ====== Helpers: listings / favoritos ======
function loadUserListings(){
  const arr = loadJSON(LS.listings, []);
  return Array.isArray(arr) ? arr : [];
}
function saveUserListings(arr){
  saveJSON(LS.listings, arr);
}
function loadFavorites(){
  const key = userScopedKey(LS.favorites);
  const arr = loadJSON(key, []);
  const safe = Array.isArray(arr) ? arr : [];
  return new Set(safe.map(String));
}
function saveFavorites(set){
  const key = userScopedKey(LS.favorites);
  saveJSON(key, Array.from(set));
  setFavUpdatedAtMs(Date.now());
  scheduleFavoritesRemoteSave();
}

// ====== Historial (por usuario) ======
const HISTORY_KEY = "cem_history";
const HISTORY_TS_KEY = "cem_hist_ts";

function histTsKey(){ return userScopedKey(HISTORY_TS_KEY); }
function getHistUpdatedAtMs(){ return Number(localStorage.getItem(histTsKey())||0) || 0; }
function setHistUpdatedAtMs(ms){
  try{ localStorage.setItem(histTsKey(), String(Number(ms)||0)); }catch{}
}

function loadHistory(){
  const key = userScopedKey(HISTORY_KEY);
  const arr = loadJSON(key, []);
  return Array.isArray(arr) ? arr : [];
}
function saveHistory(arr){
  const key = userScopedKey(HISTORY_KEY);
  saveJSON(key, arr);
  setHistUpdatedAtMs(Date.now());
  scheduleHistoryRemoteSave();
}
function addToHistory(listingId){
  const id = String(listingId || "");
  if(!id) return;
  const now = Date.now();
  const prev = loadHistory().filter(x => x && String(x.id) !== id);
  prev.unshift({ id, ts: now });
  saveHistory(prev.slice(0, 80));
}

// ====== Sync favoritos/historial (Firestore) — opcional ======
const FAVORITES_META_DOC = "favorites";
const HISTORY_META_DOC = "history";
const FAVORITES_TS_KEY = "cem_fav_ts";

function favTsKey(){ return userScopedKey(FAVORITES_TS_KEY); }
function getFavUpdatedAtMs(){ return Number(localStorage.getItem(favTsKey())||0) || 0; }
function setFavUpdatedAtMs(ms){
  try{ localStorage.setItem(favTsKey(), String(Number(ms)||0)); }catch{}
}

function favoritesUseFirestore(){
  return Boolean(REMOTE?.enabled && REMOTE?.firestore && currentUserUid() && !(AUTH?.user?.isAnonymous));
}
function favoritesRef(){
  const uid = currentUserUid();
  if(!uid || !REMOTE?.firestore) return null;
  return REMOTE.firestore.collection("users").doc(String(uid)).collection("meta").doc(FAVORITES_META_DOC);
}
async function favoritesLoadRemote(){
  try{
    // Solo si hay Google (no anónimo)
    if(!favoritesUseFirestore()) return null;
    const ref = favoritesRef();
    if(!ref) return null;
    const snap = await ref.get();
    if(!snap.exists) return null;
    const d = snap.data() || {};
    const ids = Array.isArray(d.ids) ? d.ids.map(String) : [];
    const updatedAtMs = Number(d.updatedAtMs || 0) || 0;
    return { ids, updatedAtMs };
  }catch(err){
    console.warn("[Favoritos] no se pudo leer (Firestore):", err);
    return null;
  }
}
async function favoritesSaveRemote(setOrArr, updatedAtMs = Date.now()){
  try{
    if(!favoritesUseFirestore()) return false;
    const ref = favoritesRef();
    if(!ref) return false;
    const ids = Array.isArray(setOrArr) ? setOrArr.map(String) : Array.from(setOrArr || []).map(String);
    await ref.set({ ids, updatedAtMs: Number(updatedAtMs || Date.now()) }, { merge: true });
    return true;
  }catch(err){
    console.warn("[Favoritos] no se pudo guardar (Firestore):", err);
    return false;
  }
}

function historyUseFirestore(){
  return Boolean(REMOTE?.enabled && REMOTE?.firestore && currentUserUid() && !(AUTH?.user?.isAnonymous));
}
function historyRef(){
  const uid = currentUserUid();
  if(!uid || !REMOTE?.firestore) return null;
  return REMOTE.firestore.collection("users").doc(String(uid)).collection("meta").doc(HISTORY_META_DOC);
}
async function historyLoadRemote(){
  try{
    if(!historyUseFirestore()) return null;
    const ref = historyRef();
    if(!ref) return null;
    const snap = await ref.get();
    if(!snap.exists) return null;
    const d = snap.data() || {};
    const items = Array.isArray(d.items) ? d.items : [];
    const clean = items
      .map(x => x && typeof x === "object" ? ({ id: String(x.id||""), ts: Number(x.ts||0) }) : null)
      .filter(x => x && x.id && Number.isFinite(x.ts) && x.ts > 0);
    const updatedAtMs = Number(d.updatedAtMs || 0) || 0;
    return { items: clean.slice(0, 120), updatedAtMs };
  }catch(err){
    console.warn("[Historial] no se pudo leer (Firestore):", err);
    return null;
  }
}
async function historySaveRemote(items, updatedAtMs = Date.now()){
  try{
    if(!historyUseFirestore()) return false;
    const ref = historyRef();
    if(!ref) return false;
    const arr = Array.isArray(items) ? items : [];
    const clean = arr
      .map(x => x && typeof x === "object" ? ({ id: String(x.id||""), ts: Number(x.ts||0) }) : null)
      .filter(x => x && x.id && Number.isFinite(x.ts) && x.ts > 0)
      .slice(0, 80);
    await ref.set({ items: clean, updatedAtMs: Number(updatedAtMs || Date.now()) }, { merge: true });
    return true;
  }catch(err){
    console.warn("[Historial] no se pudo guardar (Firestore):", err);
    return false;
  }
}

let __favRemoteTimer = null;
function scheduleFavoritesRemoteSave(){
  try{
    if(!favoritesUseFirestore()) return;
    clearTimeout(__favRemoteTimer);
    __favRemoteTimer = setTimeout(() => {
      try{
        const ms = getFavUpdatedAtMs();
        favoritesSaveRemote(loadFavorites(), ms || Date.now()).catch(()=>{});
      }catch{}
    }, 650);
  }catch{}
}
let __histRemoteTimer = null;
function scheduleHistoryRemoteSave(){
  try{
    if(!historyUseFirestore()) return;
    clearTimeout(__histRemoteTimer);
    __histRemoteTimer = setTimeout(() => {
      try{
        const ms = getHistUpdatedAtMs();
        historySaveRemote(loadHistory(), ms || Date.now()).catch(()=>{});
      }catch{}
    }, 750);
  }catch{}
}

async function maybeSyncFavoritesFromRemote(){
  try{
    if(!favoritesUseFirestore()) return false;

    const remote = await favoritesLoadRemote();
    const localMs = getFavUpdatedAtMs();
    const localSet = loadFavorites();

    if(!remote){
      // si no existe remoto pero local tiene cosas, empujar
      if(localSet.size) favoritesSaveRemote(localSet, localMs || Date.now()).catch(()=>{});
      return false;
    }

    const remoteMs = Number(remote.updatedAtMs || 0) || 0;
    if(remoteMs > localMs){
      const set = new Set((remote.ids || []).map(String));
      const key = userScopedKey(LS.favorites);
      saveJSON(key, Array.from(set));
      setFavUpdatedAtMs(remoteMs);
      try{ updateAccountDashboard(); renderFavorites(); }catch{}
      return true;
    }

    // local gana → empujar remoto
    if(localSet.size) favoritesSaveRemote(localSet, localMs || Date.now()).catch(()=>{});
    return false;
  }catch{
    return false;
  }
}

async function maybeSyncHistoryFromRemote(){
  try{
    if(!historyUseFirestore()) return false;

    const remote = await historyLoadRemote();
    const localMs = getHistUpdatedAtMs();
    const localArr = loadHistory();

    if(!remote){
      if(localArr.length) historySaveRemote(localArr, localMs || Date.now()).catch(()=>{});
      return false;
    }

    const remoteMs = Number(remote.updatedAtMs || 0) || 0;
    if(remoteMs > localMs){
      const arr = (remote.items || []).slice(0, 80);
      const key = userScopedKey(HISTORY_KEY);
      saveJSON(key, arr);
      setHistUpdatedAtMs(remoteMs);
      try{ renderAccountHistory(); updateAccountDashboard(); }catch{}
      return true;
    }

    if(localArr.length) historySaveRemote(localArr, localMs || Date.now()).catch(()=>{});
    return false;
  }catch{
    return false;
  }
}
function formatARS(value){
  const n = Number(value);
  if(!Number.isFinite(n)) return String(value);
  const fmt = new Intl.NumberFormat("es-AR");
  return "$ " + fmt.format(Math.round(n));
}

function timeAgo(iso){
  if(!iso) return "";
  const t = new Date(iso).getTime();
  if(!Number.isFinite(t)) return "";
  const diffMin = Math.max(0, Math.round((Date.now() - t) / 60000));
  if(diffMin < 1) return "recién";
  if(diffMin < 60) return `hace ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if(diffH < 24) return `hace ${diffH} h`;
  const diffD = Math.round(diffH / 24);
  return `hace ${diffD} d`;
}

// Convierte "$ 590.000" / "U$S 3.500" / "Consultar" a número (o null)

// ====== Anti-spam: límite simple de publicaciones ======
const PUBLISH_RATE_KEY = "cem_publish_rate";
// Anti-spam: maximo 1 publicacion nueva cada 60 segundos
const MAX_PUB_PER_MIN = 1;

function checkPublishRateLimit(){
  const key = `${PUBLISH_RATE_KEY}_${identityKey()}`;
  const now = Date.now();
  let arr = loadJSON(key, []);
  arr = Array.isArray(arr) ? arr : [];
  // mantener solo últimos 60s
  arr = arr.filter(t => Number.isFinite(Number(t)) && (now - Number(t) < 60_000));
  if(arr.length >= MAX_PUB_PER_MIN){
    const oldest = Number(arr[0] || now);
    const waitMs = Math.max(0, 60_000 - (now - oldest));
    const waitSec = Math.max(1, Math.ceil(waitMs / 1000));
    saveJSON(key, arr);
    return { ok: false, waitSec };
  }
  arr.push(now);
  saveJSON(key, arr);
  return { ok: true, waitSec: 0 };
}

// Anti-spam extra: máximo X publicaciones por hora (por usuario/dispositivo)
const PUBLISH_RATE_HOUR_KEY = "cem_publish_rate_hour";
const MAX_PUB_PER_HOUR = 8;

function checkPublishHourlyLimit(){
  const key = `${PUBLISH_RATE_HOUR_KEY}_${identityKey()}`;
  const now = Date.now();
  let arr = loadJSON(key, []);
  arr = Array.isArray(arr) ? arr : [];
  // mantener solo últimos 60 min
  arr = arr.filter(t => Number.isFinite(Number(t)) && (now - Number(t) < 60 * 60_000));
  if(arr.length >= MAX_PUB_PER_HOUR){
    const oldest = Number(arr[0] || now);
    const waitMs = Math.max(0, (60 * 60_000) - (now - oldest));
    const waitMin = Math.max(1, Math.ceil(waitMs / 60000));
    saveJSON(key, arr);
    return { ok: false, waitMin };
  }
  arr.push(now);
  saveJSON(key, arr);
  return { ok: true, waitMin: 0 };
}

// Anti-spam extra: evitar duplicados inmediatos (mismo título+cat+precio)
const PUBLISH_DUP_KEY = "cem_publish_dup";
const DUP_WINDOW_MS = 10 * 60_000; // 10 min

function publishFingerprint(title, category, price){
  const t = normalizeText(title || "");
  const c = normalizeText(category || "");
  const p = (Number.isFinite(Number(price)) ? String(Number(price)) : "");
  return `${t}|${c}|${p}`.slice(0, 320);
}

function checkPublishDuplicate(title, category, price){
  try{
    const key = `${PUBLISH_DUP_KEY}_${identityKey()}`;
    const now = Date.now();
    const fp = publishFingerprint(title, category, price);
    let arr = loadJSON(key, []);
    arr = Array.isArray(arr) ? arr : [];
    arr = arr.filter(x => x && Number.isFinite(Number(x.ts)) && (now - Number(x.ts) < DUP_WINDOW_MS));
    if(arr.some(x => String(x.fp) === fp)){
      saveJSON(key, arr);
      return { ok: false };
    }
    arr.unshift({ fp, ts: now });
    saveJSON(key, arr.slice(0, 30));
    return { ok: true };
  }catch{
    return { ok: true };
  }
}

function parsePrice(value){
  if(!value) return null;
  const s = String(value).toLowerCase().trim();
  if(s.includes("gratis")) return 0;
  if(s.includes("a convenir")) return null;
  if(s.includes("consultar")) return null;

  // sacar símbolos y dejar números
  const digits = s.replace(/[^\d]/g, "");
  if(!digits) return null;

  return Number(digits);
}

function parseMoneyInput(value){
  // Acepta: 500000 | 500.000 | $ 500.000 | 500,000
  if(value === undefined || value === null) return null;
  const s = String(value).trim();
  if(!s) return null;
  const digits = s.replace(/[^\d]/g, "");
  return digits ? Number(digits) : null;
}

function normalizeText(input){
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}



// ====== Búsqueda: normalización extra (frases) ======
// Algunas búsquedas vienen como frases o abreviaciones con símbolos (ej: "a/c").
// normalizeText() transforma "a/c" en "a c"; acá lo convertimos a tokens útiles.
// Nota: para evitar “ruido”, soportamos aliases por categoría (además de los globales).

const SEARCH_PHRASE_ALIASES_GLOBAL = [
  ["a c", "aireacondicionado"],
  ["aire acondicionado", "aireacondicionado"],
  ["play station", "playstation"],
  ["smart tv", "smarttv"],
  ["pick up", "pickup"],
];

// Frases por categoría (categoryKeyForSearch)
// Mantenerlo acotado: aporta precisión sin meter ruido en categorías no relacionadas.
const SEARCH_PHRASE_ALIASES_BY_CATEGORY = {
  tecnologia: [
    ["tarjeta grafica", "gpu"],
    ["tarjeta de video", "gpu"],
    ["placa de video", "gpu"],
    ["placa video", "gpu"],
    ["disco solido", "ssd"],
    ["disco de estado solido", "ssd"],
    ["unidad de estado solido", "ssd"],
    ["disco duro", "hdd"],
    ["memoria ram", "ram"],
    ["fuente de poder", "fuente"],
    ["fuente poder", "fuente"],
  ],
  inmuebles: [
    ["2 ambientes", "2amb"],
    ["dos ambientes", "2amb"],
    ["3 ambientes", "3amb"],
    ["tres ambientes", "3amb"],
    ["4 ambientes", "4amb"],
    ["cuatro ambientes", "4amb"],
    ["1 ambiente", "1amb"],
    ["un ambiente", "1amb"],
    ["monoambiente", "1amb"],
  ],
  vehiculos: [
    ["0 km", "0km"],
    ["cero km", "0km"],
    ["doble traccion", "4x4"],
    ["traccion integral", "4x4"],
    ["caja automatica", "automatico"],
    ["caja manual", "manual"],
  ],
  articulos: [
    ["maquina de cortar pasto", "cortacesped"],
    ["corta cesped", "cortacesped"],
    ["cortar pasto", "cortacesped"],
    ["micro ondas", "microondas"],
  ],
  empleo: [
    ["maestro mayor de obra", "mmo"],
    ["medio tiempo", "parttime"],
    ["part time", "parttime"],
    ["tiempo completo", "fulltime"],
    ["full time", "fulltime"],
  ],
  servicios: [
    ["maestro mayor de obra", "mmo"],
    ["medio tiempo", "parttime"],
    ["part time", "parttime"],
    ["tiempo completo", "fulltime"],
    ["full time", "fulltime"],
  ],
};

function applyPhraseAliases(norm, cat){
  let s = ` ${String(norm || "").trim()} `;
  const catKey = categoryKeyForSearch(cat);
  const list = [
    ...SEARCH_PHRASE_ALIASES_GLOBAL,
    ...((SEARCH_PHRASE_ALIASES_BY_CATEGORY[catKey] || []))
  ];

  for(const [from, to] of list){
    const f = String(from || "").trim();
    const t = String(to || "").trim();
    if(!f || !t) continue;
    // reemplazo simple con padding de espacios para evitar falsos positivos por subcadenas
    s = s.replaceAll(` ${f} `, ` ${t} `);
  }
  return s.trim().replace(/\s+/g, " ");
}

function normalizeSearchText(input, cat){
  return applyPhraseAliases(normalizeText(input), cat);
}


// ====== Búsqueda inteligente: abreviaciones / sinónimos ======
// Idea: permitir que el usuario busque "bici" y matchee "bicicleta", "celu" -> "celular", etc.
// Mantenerlo simple: expansions por palabra (AND) + sin tildes y sin mayúsculas.
// ====== Búsqueda inteligente: abreviaciones / sinónimos ======
// Queremos dos cosas a la vez:
// 1) que el buscador sea “amigable” (bici ↔ bicicleta, celu ↔ celular, etc.)
// 2) que NO meta ruido (sinónimos muy “de vehículos” no deberían afectar anuncios de otras categorías).
//
// Solución: sinónimos por categoría.
// - Siempre se mantiene la palabra original.
// - Luego se expanden abreviaciones “globales” (muy seguras).
// - Y además se agregan sinónimos específicos según la categoría del anuncio.

const SEARCH_ALIASES_GLOBAL = {
  // Abreviaturas muy comunes (bastante seguras en cualquier categoría)
  bici: ["bicicleta", "bike"],
  bicicleta: ["bici", "bike"],

  celu: ["celular", "telefono", "movil", "smartphone"],
  cel: ["celular", "telefono", "movil", "smartphone"],
  celular: ["celu", "telefono", "movil", "smartphone"],

  compu: ["computadora", "pc", "ordenador"],
  computadora: ["compu", "pc", "ordenador"],
  pc: ["computadora"],

  note: ["notebook", "laptop", "portatil"],
  notebook: ["note", "laptop", "portatil"],
  laptop: ["notebook", "portatil"],

  tele: ["televisor", "tv"],
  tv: ["televisor", "smarttv"],
  televisor: ["tele", "tv", "smarttv"],
  smarttv: ["tv", "televisor"],

  ps: ["playstation"],
  playstation: ["ps"],

  auris: ["auriculares", "audifonos", "headphones"],
  auriculares: ["auris", "audifonos", "headphones"],

  zapas: ["zapatillas", "zapatilla"],
  zapatillas: ["zapas", "zapatilla"],
  zapatilla: ["zapatillas", "zapas"],

  remera: ["camiseta", "playera"],
  camiseta: ["remera"],

  depto: ["departamento", "dpto"],
  dpto: ["depto", "departamento"],

  cv: ["curriculum"],
  curriculum: ["cv"],
};

// Sinónimos específicos por categoría (clave: normalizeText(category))
const SEARCH_ALIASES_BY_CATEGORY = {
  // ===== Vehículos =====
  vehiculos: {
    auto: ["automovil", "coche", "carro", "vehiculo"],
    automovil: ["auto", "coche", "vehiculo"],
    coche: ["auto", "automovil", "vehiculo"],
    vehiculo: ["auto", "automovil", "coche"],

    moto: ["motocicleta"],
    motocicleta: ["moto"],

    camioneta: ["pickup", "pick up", "4x4"],
    pickup: ["camioneta", "4x4"],
  },

  // ===== Tecnología =====
  tecnologia: {
    parlante: ["altavoz", "speaker"],
    altavoz: ["parlante", "speaker"],
    joystick: ["control", "mando"],
    control: ["joystick", "mando"],
    mando: ["control", "joystick"],
    impresora: ["printer"],
    printer: ["impresora"],

    // Hardware / términos frecuentes
    gpu: ["tarjeta", "grafica", "placa", "video", "vga"],
    ssd: ["disco", "solido", "estado"],
    hdd: ["disco", "duro"],
    ram: ["memoria", "memoriaram"],
    memoriaram: ["ram"],
  },

  // ===== Inmuebles =====
  inmuebles: {
    alquiler: ["renta", "arriendo"],
    renta: ["alquiler"],
    terreno: ["lote"],
    lote: ["terreno"],
    amoblado: ["amueblado"],
    amueblado: ["amoblado"],
  },

  // ===== Artículos =====
  articulos: {
    heladera: ["refrigerador", "nevera"],
    refrigerador: ["heladera", "nevera"],

    lavarropas: ["lavadora"],
    lavadora: ["lavarropas"],

    micro: ["microondas"],
    microondas: ["micro"],

    aireacondicionado: ["ac"],
    ac: ["aireacondicionado"],

    sillon: ["sofa"],
    sofa: ["sillon"],
  },

  // ===== Empleo =====
  empleo: {
    laburo: ["trabajo", "empleo"],
    trabajo: ["laburo", "empleo"],

    // Oficios / roles
    albanil: ["albanileria", "construccion", "obra"],
    construccion: ["albanil", "obra"],
    jardinero: ["jardineria", "paisajismo"],
    jardineria: ["jardinero"],
    plomero: ["plomeria", "fontanero", "sanitario"],
    plomeria: ["plomero", "fontanero"],
    gasista: ["gas", "instalador"],
    electricista: ["electricidad", "electrico"],
    electricidad: ["electricista", "electrico"],
    pintor: ["pintura"],
    pintura: ["pintor"],
    mecanico: ["mecanica", "taller"],
    mecanica: ["mecanico"],
    programador: ["desarrollador", "developer", "software", "it"],
    desarrollador: ["programador", "developer", "software", "it"],
    delivery: ["repartidor", "cadete"],
    repartidor: ["delivery", "cadete"],
    mozo: ["camarero", "mesero"],
    camarero: ["mozo"],
    niñera: ["nenera", "cuidado"],
  },

  // ===== Servicios =====
  // En servicios suele haber los mismos oficios que en empleo (plomero/electricista/etc).
  servicios: {
    albanil: ["albanileria", "construccion", "obra"],
    construccion: ["albanil", "obra"],
    jardinero: ["jardineria", "paisajismo"],
    jardineria: ["jardinero"],
    plomero: ["plomeria", "fontanero", "sanitario"],
    plomeria: ["plomero", "fontanero"],
    gasista: ["gas", "instalador"],
    electricista: ["electricidad", "electrico"],
    electricidad: ["electricista", "electrico"],
    pintor: ["pintura"],
    pintura: ["pintor"],
    mecanico: ["mecanica", "taller"],
    mecanica: ["mecanico"],
    tecnico: ["tecnica", "service", "servicio"],
    service: ["tecnico"],
  },

  // ===== Mascotas =====
  mascotas: {
    perro: ["perrito", "cachorro", "can"],
    perrito: ["perro", "cachorro"],
    cachorro: ["perro", "perrito"],
    gato: ["gatito", "michi"],
    gatito: ["gato", "michi"],
    michi: ["gato", "gatito"],
  },

  // Regional (dejamos vacío por ahora para evitar ruido)
  regional: {},
};


// Merge de diccionarios alias (mantiene arrays y evita duplicados)
function mergeAliasDict(base, extra){
  const out = Object.create(null);

  const addEntry = (kRaw, arrRaw) => {
    const k = normalizeText(kRaw);
    if(!k) return;
    const cur = new Set(Array.isArray(out[k]) ? out[k] : []);
    const list = Array.isArray(arrRaw) ? arrRaw : [arrRaw];
    for(const x of list){
      const nx = normalizeText(x);
      if(nx) cur.add(nx);
    }
    out[k] = Array.from(cur);
  };

  for(const [k, v] of Object.entries(base || {})) addEntry(k, v);
  for(const [k, v] of Object.entries(extra || {})) addEntry(k, v);

  return out;
}

// Construye un mapa term -> Set(terminos equivalentes)
function buildSynonymsMap(aliases){
  const map = Object.create(null);

  const addGroup = (terms) => {
    const norm = (terms || []).map(normalizeText).filter(Boolean);
    for(const t of norm){
      if(!map[t]) map[t] = new Set();
      for(const x of norm) map[t].add(x);
    }
  };

  for(const [k, arr] of Object.entries(aliases || {})){
    addGroup([k, ...(Array.isArray(arr) ? arr : [])]);
  }

  return map;
}

function categoryKeyForSearch(cat){
  const k = normalizeText(cat);
  if(!k) return "global";
  if(k === "vehiculos") return "vehiculos";
  if(k === "tecnologia") return "tecnologia";
  if(k === "inmuebles") return "inmuebles";
  if(k === "articulos") return "articulos";
  if(k === "empleo") return "empleo";
  if(k === "servicios") return "servicios";
  if(k === "mascotas") return "mascotas";
  if(k === "regional") return "regional";
  return "global";
}

// Cache: mapa de sinónimos por categoría (unión: global + categoría)
const SEARCH_SYNONYMS_CACHE = (() => {
  const cache = Object.create(null);
  cache.global = buildSynonymsMap(SEARCH_ALIASES_GLOBAL);

  for(const [catKey, dict] of Object.entries(SEARCH_ALIASES_BY_CATEGORY)){
    cache[catKey] = buildSynonymsMap(mergeAliasDict(SEARCH_ALIASES_GLOBAL, dict));
  }

  return cache;
})();

function getSynonymsForCategory(cat){
  const key = categoryKeyForSearch(cat);
  return SEARCH_SYNONYMS_CACHE[key] || SEARCH_SYNONYMS_CACHE.global;
}



const SEARCH_STOPWORDS = new Set([
  "de","del","la","las","el","los","y","o","u",
  "un","una","unos","unas",
  "a","al","en","por","para","con","sin","sobre",
  "que","se","su","sus","mi","mis","tu","tus","ya",
  "como","muy","mas","menos"
]);

function tokenizeQueryNorm(text, cat){
  const toks = tokenizeNorm(text, cat);
  return toks.filter(t => t && !SEARCH_STOPWORDS.has(t));
}

function tokenizeNorm(text, cat){
  const t = normalizeSearchText(text, cat);
  if(!t) return [];
  return t.split(" ").filter(Boolean);
}

function singularizeToken(tok){
  const t = String(tok || "").trim();
  if(!t || t.length <= 2) return t;

  // Plurales comunes:
  // camiones -> camion, televisiones -> television
  if(t.endsWith("iones") && t.length > 6) return t.slice(0, -2);

  // Irregulares frecuentes: luces -> luz, peces -> pez, voces -> voz, lapices -> lapiz
  if(t.endsWith("ces") && t.length > 4) return t.slice(0, -3) + "z";

  // papeles -> papel, colores -> color (ojo: no aplica a palabras cortas)
  if(t.endsWith("es") && t.length > 4) return t.slice(0, -2);

  // zapatillas -> zapatilla, bicis -> bici
  if(t.endsWith("s") && t.length > 3) return t.slice(0, -1);

  return t;
}

function expandToken(tok, cat){
  const base = normalizeText(tok);
  if(!base) return [];
  const out = new Set();
  const add = (x) => { const n = normalizeText(x); if(n) out.add(n); };

  add(base);
  const sing = singularizeToken(base);
  if(sing && sing !== base) add(sing);

  // Expandir por sinónimos/abreviaciones (dependen de la categoría del anuncio)
  const syn = getSynonymsForCategory(cat);
  const group = syn?.[base] || syn?.[sing];
  if(group) group.forEach(add);

  return Array.from(out);
}

function matchesQuerySmart(hayNorm, rawQuery, cat){
  const tokens = tokenizeQueryNorm(rawQuery, cat);
  if(!tokens.length) return true;

  // AND: cada palabra del query debe aparecer (o alguna variante) en el texto del anuncio
  return tokens.every((t) => {
    const vars = expandToken(t, cat);
    return vars.some((v) => v && hayNorm.includes(v));
  });
}
function escapeRegExp(str){
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Si el usuario escribe “tecnologia”, “inmuebles”, etc. en el input de búsqueda,
// tomamos eso como categoría (tolerante a tildes) sin exigir usar el selector.
function detectCategoryFromQuery(rawQ){
  const qn = normalizeText(rawQ);
  if(!qn) return null;

  for(const c of categories){
    const cn = normalizeText(c.name);
    if(!cn) continue;

    // match por palabra completa (evita falsos positivos por subcadenas)
    const rx = new RegExp(`(^|\\s)${escapeRegExp(cn)}(\\s|$)`);
    if(rx.test(qn)) return c.name;
  }
  return null;
}

function stripCategoryFromQuery(rawQ, catName){
  if(!rawQ) return "";
  const want = normalizeText(catName);
  const parts = String(rawQ).split(/\s+/).filter(w => normalizeText(w) !== want);
  return parts.join(" ").trim();
}

// ====== Sugerencias / autocompletar (búsqueda) ======
const LS_SEARCH_HISTORY = "cem_search_history_v1";
const BUILTIN_SEARCHES = [
  "alquiler",
  "iphone",
  "moto",
  "bicicleta",
  "notebook",
  "heladera",
  "sofa",
  "playstation",
  "ps5",
  "empleo",
  "servicio técnico",
  "temporario"
];

let suggestEl = null;

function loadSearchHistory(){
  const raw = loadJSON(LS_SEARCH_HISTORY, {});
  if(!raw || typeof raw !== "object") return {};
  return raw;
}
function saveSearchHistory(obj){
  saveJSON(LS_SEARCH_HISTORY, obj || {});
}
function bumpSearchHistory(q){
  const term = String(q || "").trim();
  if(!term) return;
  const key = normalizeText(term);
  if(!key) return;
  const hist = loadSearchHistory();
  hist[key] = (hist[key] || 0) + 1;
  // límite simple
  const entries = Object.entries(hist).sort((a,b) => (b[1]||0) - (a[1]||0));
  const cut = entries.slice(0, 40);
  const next = {};
  for(const [k,v] of cut) next[k] = v;
  saveSearchHistory(next);
}

function ensureSuggestEl(){
  if(suggestEl) return;
  suggestEl = document.createElement("div");
  suggestEl.id = "suggestBox";
  suggestEl.className = "suggestBox";
  suggestEl.hidden = true;
  document.body.appendChild(suggestEl);

  // cerrar al click fuera
  document.addEventListener("click", (e) => {
    if(!suggestEl || suggestEl.hidden) return;
    const t = e.target;
    if(t === qEl || qEl?.contains?.(t)) return;
    if(suggestEl.contains(t)) return;
    hideSuggestions();
  });
  window.addEventListener("resize", () => {
    if(!suggestEl.hidden) positionSuggestions();
  });
  window.addEventListener("scroll", () => {
    if(!suggestEl.hidden) positionSuggestions();
  }, true);

  suggestEl.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("[data-sug-type]");
    if(!btn) return;
    e.preventDefault();
    const type = btn.dataset.sugType;
    const val = decodeURIComponent(btn.dataset.sugValue || "");
    applySuggestion({ type, value: val, label: val });
  });
}

function positionSuggestions(){
  if(!suggestEl || !qEl) return;
  const r = qEl.getBoundingClientRect();
  const pad = 6;
  suggestEl.style.left = `${Math.max(10, r.left)}px`;
  suggestEl.style.top = `${r.bottom + pad}px`;
  suggestEl.style.width = `${Math.max(260, r.width)}px`;
}

function hideSuggestions(){
  if(!suggestEl) return;
  suggestEl.hidden = true;
  suggestEl.innerHTML = "";
}

function buildSuggestions(input){
  const qn = normalizeText(input);
  const out = [];

  // categorías
  for(const c of categories){
    const name = String(c?.name || "").trim();
    if(!name) continue;
    if(!qn) continue;
    const cn = normalizeText(name);
    if(cn.includes(qn)){
      out.push({ type: "cat", value: name, label: name, meta: "Categoría" });
    }
  }

  // búsquedas frecuentes (historial + built-in)
  const hist = loadSearchHistory();
  const histTop = Object.entries(hist)
    .sort((a,b) => (b[1]||0) - (a[1]||0))
    .map(([k]) => k)
    .slice(0, 12);

  const merged = [...histTop, ...BUILTIN_SEARCHES.map(normalizeText)];
  const seen = new Set();
  for(const k of merged){
    if(!k) continue;
    if(seen.has(k)) continue;
    seen.add(k);
    if(!qn){
      continue;
    }
    if(k.includes(qn)){
      out.push({ type: "q", value: k, label: k, meta: "Búsqueda" });
    }
  }

  // si no hay matches y el input es largo, sugerimos buscar tal cual
  if(qn && out.length === 0){
    out.push({ type: "q", value: input, label: input, meta: "Buscar" });
  }

  return out.slice(0, 8);
}

function applySuggestion(sug){
  if(!sug) return;
  if(sug.type === "cat"){
    if(searchCategoryEl) searchCategoryEl.value = sug.value;
    // limpiamos el input si es exactamente la categoría
    if(qEl){
      const raw = (qEl.value || "");
      const detected = detectCategoryFromQuery(raw);
      if(detected){
        qEl.value = stripCategoryFromQuery(raw, detected);
      }
    }
  }else{
    if(qEl) qEl.value = sug.value;
  }
  hideSuggestions();
  // ejecutamos búsqueda
  if(searchForm){
    searchForm.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  }else{
    state.q = (qEl?.value || "").trim();
    state.category = (searchCategoryEl?.value || "Todas").trim() || "Todas";
    applyAll();
  }
}

function showSuggestions(){
  ensureSuggestEl();
  if(!suggestEl || !qEl) return;
  const raw = (qEl.value || "").trim();
  if(!raw){
    hideSuggestions();
    return;
  }
  const list = buildSuggestions(raw);
  if(!list.length){
    hideSuggestions();
    return;
  }
  suggestEl.innerHTML = list.map((s) => `
    <button class="suggestItem" type="button" data-sug-type="${s.type}" data-sug-value="${encodeURIComponent(String(s.value))}">
      <span class="suggestMain">${escapeHTML(String(s.label))}</span>
      <span class="suggestMeta">${escapeHTML(String(s.meta || ""))}</span>
    </button>
  `).join("");
  suggestEl.hidden = false;
  positionSuggestions();
}




function enrichHayNorm(hayNorm){
  const base = String(hayNorm || "").trim();
  if(!base) return "";
  const toks = base.split(" ").filter(Boolean);
  const extra = new Set();
  for(const tok of toks){
    const sing = singularizeToken(tok);
    if(sing && sing !== tok) extra.add(sing);
  }
  if(extra.size === 0) return base;
  return base + " " + Array.from(extra).join(" ");
}

function tokenMatch(hayNorm, token){
  const h = String(hayNorm || "").trim();
  const t = String(token || "").trim();
  if(!h || !t) return false;

  // match por palabra completa (con padding)
  const padded = ` ${h} `;
  if(padded.includes(` ${t} `)) return true;

  // fallback: subcadena (útil para compuestos tipo "playstation", "ps5", "iphone13")
  // evitamos tokens muy cortos para reducir falsos positivos
  if(t.length >= 3) return h.includes(t);

  return false;
}

// ====== Búsqueda: tolerancia a errores de tipeo (fuzzy) ======
function isFuzzyEligibleToken(tok){
  const t = String(tok || "").trim();
  if(!t) return false;
  if(t.length < 4) return false;        // muy corto => demasiados falsos positivos
  if(t.length > 24) return false;       // tokens larguísimos suelen ser URLs/códigos
  if(/\d/.test(t)) return false;        // números: mejor match exacto/substring
  return true;
}

function fuzzyMaxDist(tok){
  const n = String(tok || "").length;
  // más largo => permitimos 2 ediciones; si no, 1
  return n >= 8 ? 2 : 1;
}

// Levenshtein con corte temprano: devuelve true si la distancia <= maxDist
function levenshteinWithin(a, b, maxDist){
  let s = String(a || "");
  let t = String(b || "");
  if(s === t) return true;
  if(!s || !t) return false;

  const la = s.length, lb = t.length;
  if(Math.abs(la - lb) > maxDist) return false;

  // forzamos que s sea el más corto
  if(la > lb){ const tmp = s; s = t; t = tmp; }

  const m = s.length;
  const n = t.length;

  const prev = new Array(m + 1);
  const cur = new Array(m + 1);

  for(let i=0; i<=m; i++) prev[i] = i;

  for(let j=1; j<=n; j++){
    cur[0] = j;
    let rowMin = cur[0];
    const tj = t.charCodeAt(j-1);

    for(let i=1; i<=m; i++){
      const cost = (s.charCodeAt(i-1) === tj) ? 0 : 1;
      const v = Math.min(
        prev[i] + 1,      // borrar
        cur[i-1] + 1,     // insertar
        prev[i-1] + cost  // sustituir
      );
      cur[i] = v;
      if(v < rowMin) rowMin = v;
    }

    if(rowMin > maxDist) return false;

    // swap
    for(let i=0; i<=m; i++) prev[i] = cur[i];
  }

  return prev[m] <= maxDist;
}

function fuzzyWordMatch(hayWords, token){
  const t = String(token || "").trim();
  if(!isFuzzyEligibleToken(t)) return false;
  const max = fuzzyMaxDist(t);

  const t0 = t.charCodeAt(0);
  const tLast = t.charCodeAt(t.length - 1);

  for(const w0 of (hayWords || [])){
    const w = String(w0 || "").trim();
    if(!w) continue;
    if(w === t) return true;
    if(Math.abs(w.length - t.length) > max) continue;

    // micro filtro: si no comparte ni primera ni última letra, suele ser ruido
    const w0c = w.charCodeAt(0);
    const wLc = w.charCodeAt(w.length - 1);
    if(w0c !== t0 && wLc !== tLast) continue;

    if(levenshteinWithin(w, t, max)) return true;
  }
  return false;
}

function anyExactMatch(hayNorm, vars){
  for(const v of (vars || [])){
    if(v && tokenMatch(hayNorm, v)) return true;
  }
  return false;
}
function anyFuzzyMatch(hayWords, vars){
  for(const v of (vars || [])){
    if(v && fuzzyWordMatch(hayWords, v)) return true;
  }
  return false;
}

function computeSearchScore(item, rawQuery){
  const catName = (item?.category || item?.tag || "");

  const qn = normalizeSearchText(rawQuery, catName);
  if(!qn) return 1;

  const qTokens = tokenizeQueryNorm(rawQuery, catName);
  if(!qTokens.length) return 1;

  const titleNorm = enrichHayNorm(normalizeSearchText(item?.title || "", catName));
  const catNorm = normalizeSearchText(item?.category || item?.tag || "");
  const descNorm = enrichHayNorm(normalizeSearchText(item?.description || "", catName));

  const metaNorm = enrichHayNorm(normalizeSearchText(
    (item?.tag || "") + " " +
    (item?.brand || "") + " " +
    (item?.model || "") + " " +
    (item?.locationLocality || "") + " " +
    (item?.locationDept || "") + " " +
    (item?.locationZone || "") + " " +
    (item?.job?.role || "") + " " +
    (item?.job?.company || "") + " " +
    (item?.job?.requirements || "") + " " +
    (item?.job?.classification || "") + " " + jobClassLabel(item?.job?.classification || "") + " " +
    (item?.job?.classificationOther || "") + " " +
    (item?.job?.side || "")
  , catName));

  const fullNorm = (titleNorm + " " + catNorm + " " + descNorm + " " + metaNorm).trim();

  // pre-tokenizamos para fuzzy
  const titleWords = titleNorm ? titleNorm.split(" ").filter(Boolean) : [];
  const catWords = catNorm ? catNorm.split(" ").filter(Boolean) : [];
  const metaWords = metaNorm ? metaNorm.split(" ").filter(Boolean) : [];
  const descWords = descNorm ? descNorm.split(" ").filter(Boolean) : [];

  let score = 0;

  // bonus por frase completa
  if(qn && titleNorm.includes(qn)) score += 60;
  else if(qn && fullNorm.includes(qn)) score += 30;

  // AND: cada token del query debe aparecer (o alguna variante/sinónimo)
  //     + tolerancia a errores de tipeo (fuzzy) como fallback
  for(const tok of qTokens){
    const vars = expandToken(tok, catName);
    let best = 0;

    // Preferimos match en campos "fuertes"
    if(anyExactMatch(titleNorm, vars)) best = 14;
    else if(anyFuzzyMatch(titleWords, vars)) best = 9;

    else if(anyExactMatch(catNorm, vars)) best = 10;
    else if(anyFuzzyMatch(catWords, vars)) best = 6;

    else if(anyExactMatch(metaNorm, vars)) best = 9;
    else if(anyFuzzyMatch(metaWords, vars)) best = 5;

    else if(anyExactMatch(descNorm, vars)) best = 5;
    else if(anyFuzzyMatch(descWords, vars)) best = 3;

    else return 0; // no matchea este token => no es resultado

    // bonus si matchea el token exacto (sin expansión) en título
    if(tokenMatch(titleNorm, normalizeText(tok))) best += 2;

    score += best;
  }

  // tiny boost: si el item tiene fotos reales, suele ser mejor resultado
  if(hasRealPhoto(item)) score += 1;

  // Boost extra (Empleo): si el query matchea la clasificación del puesto,
  // subimos relevancia aunque no esté en el título.
  if(isJobCategory(catName)){
    const clsNorm = enrichHayNorm(normalizeSearchText(
      (item?.job?.classification || "") + " " +
      jobClassLabel(item?.job?.classification || "") + " " +
      (item?.job?.classificationOther || ""),
      catName
    ));

    if(clsNorm){
      const clsWords = clsNorm.split(" ").filter(Boolean);
      let hit = false;
      for(const tok of qTokens){
        const vars = expandToken(tok, catName);
        if(anyExactMatch(clsNorm, vars) || anyFuzzyMatch(clsWords, vars)){
          hit = true;
          break;
        }
      }
      if(hit) score += 10;
    }
  }

  return score;
}




function matchesText(item, q){
  const s = computeSearchScore(item, q);
  // guardar score para ordenar por "Relevancia"
  try{ item.__score = s; }catch{}
  return s > 0;
}


function matchesCategory(item, cat){
  if(!cat || cat === "Todas") return true;
  const itCat = normalizeText(item.category || item.tag || "");
  const want = normalizeText(cat);
  return itCat === want;
}


function matchesJobSide(item, side){
  const want = String(side || "").trim();
  if(!want) return true;

  const cat = String(item?.category || item?.tag || "").trim();
  if(!isJobCategory(cat)) return true;

  // compat: si no existe, asumimos "Ofrezco empleo"
  const got = String(item?.job?.side || "").trim() || "employer";

  return got === want;
}

function matchesJobClass(item, jobClass){
  const want = String(jobClass || "").trim();
  if(!want) return true;

  const cat = String(item?.category || item?.tag || "").trim();
  if(!isJobCategory(cat)) return true;

  const got = String(item?.job?.classification || "").trim();
  return got === want;
}

function matchesPrice(item, min, max){
  const p = parsePrice(item.price);
  const hasFilter = (min !== null) || (max !== null);

  // Si el precio es “Consultar”, no lo excluimos: no se puede comparar, pero evitamos que “desaparezca” al filtrar.
  if(p === null) return true;

  if(min !== null && p < min) return false;
  if(max !== null && p > max) return false;
  return true;
}


function matchesLocation(item, dept, locality){
  const wantDept = normalizeText(dept);
  const wantLoc = normalizeText(locality);

  if(!wantDept && !wantLoc) return true;

  const itDept = normalizeText(item?.locationDept || "");
  const itLoc = normalizeText(item?.locationLocality || "");
  const itZone = normalizeText(item?.locationZone || "");

  if(wantDept && itDept !== wantDept) return false;

  if(wantLoc){
    const hay = (itLoc + " " + itZone).trim();
    if(!hay) return false;
    if(!hay.includes(wantLoc)) return false;
  }

  return true;
}

function matchesCondition(item, cond){
  const want = String(cond || "").trim().toLowerCase();
  if(!want) return true;
  const got = String(item?.condition || "").trim().toLowerCase();
  return got === want;
}

function hasRealPhoto(item){
  const list = Array.isArray(item?.images) ? item.images : [item?.img];
  for(const raw of list){
    const src = String(raw || "").trim();
    if(!src) continue;
    // placeholder SVG no cuenta, pero dataURLs de fotos (jpeg/png/webp) sí
    if(isPlaceholderDataUrl(src)) continue;
    if(isRealDataUrl(src)) return true;
    if(/^https?:\/\//i.test(src)) return true;
  }
  return false;
}

function matchesOnlyPrice(item, flag){
  if(!flag) return true;
  const p = parsePrice(item?.price);
  return Number.isFinite(p);
}

function matchesOnlyPhotos(item, flag){
  if(!flag) return true;
  return hasRealPhoto(item);
}


function sortItems(items, order){
  const copy = [...items];

  if(order === "relevance"){
    // Ordenar por relevancia (requiere __score, asignado en matchesText/computeSearchScore)
    return copy.sort((a,b) => {
      const sa = Number(a?.__score || 0);
      const sb = Number(b?.__score || 0);
      if(sb !== sa) return sb - sa;
      return createdAtMs(b) - createdAtMs(a);
    });
  }

  if(order === "recent"){
    return copy.sort((a,b) => {
      const ta = new Date(a.createdAt || 0).getTime() || 0;
      const tb = new Date(b.createdAt || 0).getTime() || 0;
      return tb - ta;
    });
  }

  return copy.sort((a,b) => {
    const pa = parsePrice(a.price) ?? Infinity;
    const pb = parsePrice(b.price) ?? Infinity;
    if(order === "price_asc") return pa - pb;
    if(order === "price_desc") return pb - pa;
    return 0;
  });
}

function allListings(){
  // Siempre mantenemos tus publicaciones locales (para "Mis publicaciones")
  const localMine = loadUserListings();

  // Si hay Firebase configurado, NO mostramos demos en el Home (evita el "flash" de anuncios viejos).
  const remoteConfigured = !!FIREBASE_CONFIG;

  // Si está activado Firestore, usamos las publicaciones públicas + tus locales
  if(REMOTE.enabled){
    // Importante: preferimos la versión remota cuando existe (por ejemplo para mostrar "clics/views" y estados actualizados).
    // Tus publicaciones locales siguen apareciendo si todavía no existen en Firestore (borradores/offline).
    const merged = mergeUniqueById(REMOTE.cache, localMine);
    return merged.sort((a,b) => createdAtMs(b) - createdAtMs(a));
  }

  // Si hay Firebase configurado pero todavía no conectó, mostramos solo lo tuyo (sin demos)
  if(remoteConfigured){
    return localMine.slice().sort((a,b) => createdAtMs(b) - createdAtMs(a));
  }

  // Modo local puro (localStorage): tus publicaciones + demos
  const user = localMine.slice().sort((a,b) => createdAtMs(b) - createdAtMs(a));
  return [...user, ...demoLatest];
}

// ====== Render: quick pills ======
function renderQuick(){
  if(!quickRow) return;
  quickRow.innerHTML = quick.map(q => `<button class="pill" type="button" data-cat="${q}">${q}</button>`).join("");
}

// ====== Render: category chips ======
function renderCategoryChips(){
  if(!categoryChips) return;
  categoryChips.innerHTML = categories.map(c => `
    <button class="chip" type="button" data-cat="${c.name}" aria-label="${c.name}">
      <span>${c.icon}</span> ${c.name}
    </button>
  `).join("");
}

// ====== Render: featured rail ======
function featuredMiniHTML(item){
  try{
    const cat = String(item?.category || item?.tag || "").trim();
    return `
      <article class="mini" role="article" data-open-id="${escapeHTML(item.id)}">
        <div class="miniMedia"><img src="${escapeHTML(item.img)}" alt="${escapeHTML(item.title)}"></div>
        <div class="miniBody">
          <div class="miniTitle">${escapeHTML(item.title)}</div>
          <div class="miniRow">
            <span>${escapeHTML(cat)}</span>
            <span class="miniPrice">${escapeHTML(item.price)}</span>
          </div>
        </div>
      </article>
    `;
  }catch{
    return "";
  }
}

// ====== Render: featured rail ======
function renderFeatured(items){
  if(!featuredRail) return;

  // Recomendados = los mismos anuncios que aparecen arriba (filtrados/ordenados en Home)
  const list = Array.isArray(items)
    ? items
    : (Array.isArray(homeAllFiltered) ? homeAllFiltered : []);

  const pick = list.slice(0, 10);

  if(pick.length === 0){
    featuredRail.innerHTML = `<div class="muted">Todavía no hay anuncios para mostrar acá.</div>`;
    return;
  }

  featuredRail.innerHTML = pick.map(featuredMiniHTML).join("");
}

function escapeHTML(str){
  return String(str)
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}


// ====== Búsqueda: resaltado de coincidencias (título/descr.) ======
let _hlCacheRaw = null;
let _hlCacheCat = null;
let _hlCacheSet = null;

function getHighlightSet(rawQuery, cat){
  const q = String(rawQuery || "").trim();
  if(!q) return null;

  const catKey = categoryKeyForSearch(cat);

  if(_hlCacheRaw === q && _hlCacheCat === catKey && _hlCacheSet) return _hlCacheSet;

  const toks = tokenizeQueryNorm(q, cat);
  const set = new Set();
  for(const t of toks){
    const vars = expandToken(t, cat);
    for(const v of vars) set.add(String(v || "").trim());
  }

  _hlCacheRaw = q;
  _hlCacheCat = catKey;
  _hlCacheSet = set;
  return set;
}

function highlightHTML(text, rawQuery, cat){
  const s = String(text ?? "");
  const set = getHighlightSet(rawQuery, cat);
  if(!set || set.size === 0) return escapeHTML(s);

  // match por "palabras" conservando separadores (y escapando todo)
  const re = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g;
  let out = "";
  let last = 0;
  let m;

  while((m = re.exec(s))){
    const idx = m.index;
    const word = m[0] || "";

    out += escapeHTML(s.slice(last, idx));

    const wn = normalizeSearchText(word, cat);
    const ws = singularizeToken(wn);
    const hit = (set.has(wn) || set.has(ws));

    if(hit){
      out += `<mark class="hl">${escapeHTML(word)}</mark>`;
    }else{
      out += escapeHTML(word);
    }

    last = idx + word.length;
  }

  out += escapeHTML(s.slice(last));
  return out;
}


// ====== Apply: filtros + render listado ======
let homeLoaderTimer = null;
function showHomeSkeleton(){
  if(!latestGrid) return;
  if(homeEmpty) homeEmpty.hidden = true;
  const sk = `
      <article class="card card--skeleton" aria-hidden="true">
        <div class="cardMedia sk"></div>
        <div class="cardBody">
          <div class="sk skLine w80"></div>
          <div class="sk skLine small w60"></div>
        </div>
      </article>
  `;
  latestGrid.innerHTML = new Array(6).fill(sk).join("");
  if(resultCountEl) resultCountEl.textContent = "Buscando…";
}
function applyAllWithSkeleton(delayMs=220){
  if(homeLoaderTimer) clearTimeout(homeLoaderTimer);
  showHomeSkeleton();
  homeLoaderTimer = setTimeout(() => {
    homeLoaderTimer = null;
    applyAll();
  }, Math.max(0, Number(delayMs)||0));
}

// ====== Home: infinite scroll + volver arriba ======
const HOME_PAGE_SIZE = 18;
let homeAllFiltered = [];
let homeVisibleCount = 0;
let homeFavSet = new Set();
let homeMoreWrap = null;
let homeMoreBtn = null;
let homeSentinel = null;
let homeObserver = null;
let homeLoadingMore = false;

function ensureHomePaginationUI(){
  if(!latestGrid) return;
  if(!homeMoreWrap){
    homeMoreWrap = document.createElement("div");
    homeMoreWrap.className = "homeMoreWrap";
    homeMoreWrap.innerHTML = `
      <button class="btn btnGhost" id="homeLoadMore" type="button">Cargar más</button>
      <div id="homeSentinel" class="homeSentinel" aria-hidden="true"></div>
    `;
    latestGrid.insertAdjacentElement("afterend", homeMoreWrap);
    homeMoreBtn = homeMoreWrap.querySelector("#homeLoadMore");
    homeSentinel = homeMoreWrap.querySelector("#homeSentinel");
    homeMoreBtn?.addEventListener("click", (e) => {
      e.preventDefault();
      renderHomeNextPage(false);
    });
  }

  // Observer (si está disponible)
  if(!homeObserver && typeof IntersectionObserver !== "undefined"){
    homeObserver = new IntersectionObserver((entries) => {
      const anyVisible = entries.some(en => en.isIntersecting);
      if(anyVisible) renderHomeNextPage(false);
    }, { root: null, rootMargin: "320px" });
  }

  if(homeObserver && homeSentinel){
    try{ homeObserver.disconnect(); }catch{}
    try{ homeObserver.observe(homeSentinel); }catch{}
  }
}

const JOB_CLASS_EMOJI = {
  albanil: "🧱",
  jardinero: "🌿",
  programador: "💻",
  disenador_grafico: "🎨",
  community_manager: "📣",
  administracion: "📋",
  ventas: "🛍️",
  repartidor: "🛵",
  chofer: "🚗",
  cocinero: "👨‍🍳",
  mozo: "🍽️",
  limpieza: "🧽",
  cuidado_ninos: "🧸",
  cuidado_adultos: "🫶",
  mecanico: "🔧",
  electricista: "💡",
  plomero: "🚰",
  gasista: "🔥",
  pintor: "🖌️",
  carpintero: "🪚",
  herrero: "⚒️",
  tecnico_reparaciones: "🛠️",
  it_soporte: "🖥️",
  contabilidad: "🧾",
  docencia: "📚",
  salud: "🩺",
  seguridad: "🛡️",
  logistica: "📦",
  operario: "🏭",
  estetica: "💇",
  otros: "🧰",
};

function jobClassEmoji(key){
  const k = String(key || "").trim();
  return JOB_CLASS_EMOJI[k] || "💼";
}

function jobClassDisplay(job){
  const j = job || {};
  const k = String(j.classification || "").trim();
  const other = String(j.classificationOther || "").trim();
  if(k === "otros" && other) return other;
  return jobClassLabel(k) || "";
}

function jobMiniTagHTML(item){
  const cat = String(item?.category || item?.tag || "").trim();
  if(!isJobCategory(cat)) return "";
  const lbl = jobClassDisplay(item?.job || {});
  if(!lbl) return "";
  const em = jobClassEmoji(item?.job?.classification || "");
  return `<div class="jobMiniTag">${escapeHTML(em)} ${escapeHTML(lbl)}</div>`;
}

function homeCardHTML(item){
  const isFav = homeFavSet.has(String(item.id));
  const favClass = isFav ? "favBtn active" : "favBtn";
  const favLabel = isFav ? "♥ Guardado" : "♡ Guardar";
  const time = item.time || timeAgo(item.createdAt);

  const jobTag = jobMiniTagHTML(item);

  return `
    <article class="card" role="article" data-open-id="${escapeHTML(item.id)}">
      <div class="cardMedia">
        <img src="${escapeHTML(item.img)}" alt="${escapeHTML(item.title)}">
        ${getStatus(item) !== "active" ? `<div class="badgeStatus badgeStatus--${escapeHTML(getStatus(item))}">${escapeHTML(statusLabel(getStatus(item)))}</div>` : ""}
        <div class="badgePrice">${escapeHTML(item.price)}</div>
        <div class="badgeTag">${escapeHTML(item.category || item.tag || "")}</div>
      </div>
      <div class="cardBody">
        ${jobTag}
        <div class="cardTitle">${highlightHTML(item.title, state.q, item.category || item.tag)}</div>
        <div class="cardMeta">
          <span>${escapeHTML(time)}</span>
          <button class="${favClass}" type="button" data-id="${escapeHTML(item.id)}" aria-label="Favorito">${favLabel}</button>
        </div>
      </div>
    </article>
  `;
}

function updateHomeMoreVisibility(){
  const hasMore = homeVisibleCount < homeAllFiltered.length;
  if(homeMoreWrap) homeMoreWrap.hidden = !hasMore;
}

function renderHomeNextPage(reset){
  if(!latestGrid) return;
  ensureHomePaginationUI();

  if(reset){
    homeVisibleCount = 0;
    latestGrid.innerHTML = "";
  }

  if(homeLoadingMore) return;
  if(homeVisibleCount >= homeAllFiltered.length){
    updateHomeMoreVisibility();
    return;
  }

  homeLoadingMore = true;
  const next = homeAllFiltered.slice(homeVisibleCount, homeVisibleCount + HOME_PAGE_SIZE);
  const html = next.map(homeCardHTML).join("");

  if(homeVisibleCount === 0) latestGrid.innerHTML = html;
  else latestGrid.insertAdjacentHTML("beforeend", html);

  homeVisibleCount += next.length;
  updateHomeMoreVisibility();
  homeLoadingMore = false;
}

function ensureBackToTop(){
  if(document.getElementById("backToTop")) return;
  const btn = document.createElement("button");
  btn.id = "backToTop";
  btn.className = "backToTop";
  btn.type = "button";
  btn.setAttribute("aria-label", "Volver arriba");
  btn.hidden = true;
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" class="icon" aria-hidden="true">
      <path d="M12 5l-7 7h4v7h6v-7h4z" fill="currentColor"/>
    </svg>
  `;
  document.body.appendChild(btn);

  const update = () => {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    btn.hidden = y < 600;
  };
  window.addEventListener("scroll", update, { passive: true });
  update();

  btn.addEventListener("click", (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function applyAll(){

  if(!latestGrid) return;

  // Evitar el "flash" de demos / vacío mientras Firestore todavía está conectando
  if(REMOTE.enabled && !REMOTE.ready){
    showHomeSkeleton();
    return;
  }

  const favs = loadFavorites();

  // filtrar
  let filtered = allListings()
    // Home: mostramos solo publicaciones ACTIVAS ("reservado", "vendido" y "pausado" no aparecen acá)
    .filter(it => getStatus(it) === "active")
    .filter(it => (isPublished(it) || isOwnedByMe(it)))
    .filter(it => matchesText(it, state.q))
    .filter(it => matchesCategory(it, state.category))
    .filter(it => matchesJobSide(it, state.jobSide))
    .filter(it => matchesJobClass(it, state.jobClass))
    .filter(it => matchesCondition(it, state.condition))
    .filter(it => matchesPrice(it, state.min, state.max))
    .filter(it => matchesLocation(it, state.dept, state.locality))
    .filter(it => matchesOnlyPrice(it, state.onlyPrice))
    .filter(it => matchesOnlyPhotos(it, state.onlyPhotos));

  // búsqueda cross-categoría: si no hay resultados, probamos otras categorías automáticamente
  const qTrim = String(state.q || "").trim();
  if(filtered.length === 0 && qTrim && String(state.category || "").trim() !== "Todas"){
    const base = allListings()
      .filter(it => getStatus(it) === "active")
      .filter(it => (isPublished(it) || isOwnedByMe(it)))
      .filter(it => matchesText(it, state.q))
      .filter(it => matchesJobSide(it, state.jobSide))
      .filter(it => matchesJobClass(it, state.jobClass))
      .filter(it => matchesCondition(it, state.condition))
      .filter(it => matchesPrice(it, state.min, state.max))
      .filter(it => matchesLocation(it, state.dept, state.locality))
      .filter(it => matchesOnlyPrice(it, state.onlyPrice))
      .filter(it => matchesOnlyPhotos(it, state.onlyPhotos));

    const counts = {};
    for(const it of base){
      const c = String(it?.category || it?.tag || "").trim();
      if(!c || c === "Todas") continue;
      if(c === String(state.category || "").trim()) continue;
      counts[c] = (counts[c] || 0) + 1;
    }

    const best = Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]?.[0];
    if(best){
      state.category = best;
      if(searchCategoryEl) searchCategoryEl.value = best;
      filtered = base.filter(it => matchesCategory(it, best));
    }
  }

  // ordenar
  filtered = sortItems(filtered, state.order);

  // contador
  if(resultCountEl){
    resultCountEl.textContent = `${filtered.length} resultado${filtered.length === 1 ? "" : "s"}`;
  }

  // renderizar (infinite scroll)
  homeFavSet = favs;
  homeAllFiltered = filtered;

  if(filtered.length === 0){
    latestGrid.innerHTML = "";
    if(homeEmpty) homeEmpty.hidden = false;
    ensureHomePaginationUI();
    updateHomeMoreVisibility();
  } else {
    if(homeEmpty) homeEmpty.hidden = true;
    renderHomeNextPage(true);
  }

  // Recomendados (abajo) ahora usan anuncios reales de arriba
  try{ renderFeatured(homeAllFiltered); }catch{}

  syncCategoryUI();
  updateFilterBtnState();
}

// ====== Category selects: home search + publicar ======
function populateCategorySelects(){
  const opts = [`<option value="Todas">Todas</option>`]
    .concat(categories.map(c => `<option value="${c.name}">${c.name}</option>`))
    .join("");

  if(searchCategoryEl){
    searchCategoryEl.innerHTML = opts;
    searchCategoryEl.value = state.category;
  }


  if(filterCategoryEl){
    filterCategoryEl.innerHTML = opts;
    filterCategoryEl.value = state.category;
  }

  if(pubCategory){
    pubCategory.innerHTML = `<option value="" disabled selected>Elegí una</option>` +
      categories.map(c => `<option value="${c.name}">${c.icon} ${c.name}</option>`).join("");
  }
}


function populateDepartmentSelects(){
  const deptOpts = MENDOZA_DEPARTMENTS.map(d => `<option value="${d}">${d}</option>`).join("");

  if(pubDept){
    // Mantener primer option (placeholder)
    pubDept.innerHTML = `<option value="">Elegí un departamento</option>` + deptOpts;
  }

  if(userDept){
    userDept.innerHTML = `<option value="">—</option>` + deptOpts;
  }


  if(filterDeptEl){
    filterDeptEl.innerHTML = `<option value="">Cualquiera</option>` + deptOpts;
    // sync con estado actual
    filterDeptEl.value = state.dept || "";
  }
}

function syncCategoryUI(){
  // Sync select
  if(searchCategoryEl && searchCategoryEl.value !== state.category){
    searchCategoryEl.value = state.category;
  }

  // Active classes
  if(quickRow){
    quickRow.querySelectorAll(".pill").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.cat === state.category);
    });
  }
  if(categoryChips){
    categoryChips.querySelectorAll(".chip").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.cat === state.category);
    });
  }
}

// ====== Filtros (modal) ======
const filterBtn = document.getElementById("filterBtn");
const modal = document.getElementById("filterModal");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalClose = document.getElementById("modalClose");

const applyFiltersBtn = document.getElementById("applyFilters");
const clearFiltersBtn = document.getElementById("clearFilters");
const minEl = document.getElementById("minPrice");
const maxEl = document.getElementById("maxPrice");
const orderEl = document.getElementById("orderSelect");
const filterDeptEl = document.getElementById("filterDept");
const filterLocalityEl = document.getElementById("filterLocality");
const filterCategoryEl = document.getElementById("filterCategory");
const filterConditionEl = document.getElementById("filterCondition");
const filterJobSideWrap = document.getElementById("filterJobSideWrap");
const filterJobSideEl = document.getElementById("filterJobSide");
const filterJobClassWrap = document.getElementById("filterJobClassWrap");
const filterJobClassEl = document.getElementById("filterJobClass");
const onlyPriceEl = document.getElementById("onlyWithPrice");
const onlyPhotosEl = document.getElementById("onlyWithPhotos");


function syncFilterCategoryDependentUI(){
  const cat = String(filterCategoryEl?.value || "Todas").trim();
  const isJob = isJobCategory(cat);

  if(filterJobSideWrap) filterJobSideWrap.hidden = !isJob;
  if(filterJobClassWrap) filterJobClassWrap.hidden = !isJob;

  if(!isJob){
    if(filterJobSideEl) filterJobSideEl.value = "";
    if(filterJobClassEl) filterJobClassEl.value = "";
  }else{
    if(filterJobSideEl && !String(filterJobSideEl.value || "").trim()){
      filterJobSideEl.value = String(state.jobSide || "");
    }
    if(filterJobClassEl && !String(filterJobClassEl.value || "").trim()){
      filterJobClassEl.value = String(state.jobClass || "");
    }
  }
}



function openModal(){
  if(!modal || !modalBackdrop) return;

  // Pre-cargar valores actuales
  if(minEl) minEl.value = (state.min !== null && Number.isFinite(state.min)) ? String(state.min) : "";
  if(maxEl) maxEl.value = (state.max !== null && Number.isFinite(state.max)) ? String(state.max) : "";
  if(filterDeptEl) filterDeptEl.value = state.dept || "";
  if(filterLocalityEl) filterLocalityEl.value = state.locality || "";

  if(filterCategoryEl) filterCategoryEl.value = state.category || "Todas";
  if(filterConditionEl) filterConditionEl.value = state.condition || "";
  if(filterJobSideEl) filterJobSideEl.value = String(state.jobSide || "");
  if(filterJobClassEl) filterJobClassEl.value = String(state.jobClass || "");

  syncFilterCategoryDependentUI();
  if(onlyPriceEl) onlyPriceEl.checked = Boolean(state.onlyPrice);
  if(onlyPhotosEl) onlyPhotosEl.checked = Boolean(state.onlyPhotos);

  if(orderEl){
    if(state.order === "relevance") orderEl.value = "Relevancia";
    else if(state.order === "price_asc") orderEl.value = "Menor precio";
    else if(state.order === "price_desc") orderEl.value = "Mayor precio";
    else orderEl.value = "Más recientes";
  }

  modal.hidden = false;
  modalBackdrop.hidden = false;
  modal.setAttribute("aria-hidden","false");
}

function closeModal(){
  if(!modal || !modalBackdrop) return;
  modal.hidden = true;
  modalBackdrop.hidden = true;
  modal.setAttribute("aria-hidden","true");
}

function updateFilterBtnState(){
  if(!filterBtn) return;
  const active = (state.min !== null) || (state.max !== null) || (state.order !== "recent") || Boolean(state.dept) || Boolean(state.locality) || (state.category && state.category !== "Todas") || Boolean(state.onlyPrice) || Boolean(state.onlyPhotos) || Boolean(state.condition) || Boolean(state.jobSide) || Boolean(state.jobClass);
  filterBtn.classList.toggle("btnPrimary", active);
  filterBtn.classList.toggle("btnGhost", !active);
  filterBtn.textContent = active ? "Filtros (activos)" : "Filtros";
}

if (filterBtn) {
  filterBtn.addEventListener("click", (e) => {
    e.preventDefault();
    openModal();
  });
}
if (modalBackdrop) modalBackdrop.addEventListener("click", closeModal);
if (modalClose) modalClose.addEventListener("click", closeModal);

if(filterCategoryEl){
  filterCategoryEl.addEventListener("change", () => {
    // si el usuario cambia a Empleo, mostrar el filtro extra
    syncFilterCategoryDependentUI();
  });
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeModal();
    closeDetail();
    closeSheet();
    try{ closeAuthPrompt(false); }catch{}
  }
});


// ====== Prompt: iniciar con Google (opcional) ======
const authPromptModal = document.getElementById("authPromptModal");
const authPromptBackdrop = document.getElementById("authPromptBackdrop");
const authPromptClose = document.getElementById("authPromptClose");
const authPromptGoogleBtn = document.getElementById("authPromptGoogle");
const authPromptGuestBtn = document.getElementById("authPromptGuest");
const authPromptDontShowEl = document.getElementById("authPromptDontShow");

let _authPromptShown = false;

function authPromptDismissKey(){ return "cem_google_prompt_dismissed_v1"; }

function authPromptIsDismissed(){
  try{
    const raw = localStorage.getItem(authPromptDismissKey());
    const ts = Number(raw || 0);
    if(!ts) return false;
    // 30 días
    return (Date.now() - ts) < (1000*60*60*24*30);
  }catch{
    return false;
  }
}
function authPromptMarkDismissed(){
  try{ localStorage.setItem(authPromptDismissKey(), String(Date.now())); }catch{}
}

function openAuthPrompt(){
  if(!authPromptModal || !authPromptBackdrop) return;
  authPromptModal.hidden = false;
  authPromptBackdrop.hidden = false;
  authPromptModal.setAttribute("aria-hidden","false");
  if(authPromptDontShowEl) authPromptDontShowEl.checked = false;
}
function closeAuthPrompt(markDismiss=false){
  const dontShow = Boolean(authPromptDontShowEl?.checked);
  const shouldMark = Boolean(markDismiss || dontShow);
  if(shouldMark) authPromptMarkDismissed();
  if(!authPromptModal || !authPromptBackdrop) return;
  authPromptModal.hidden = true;
  authPromptBackdrop.hidden = true;
  authPromptModal.setAttribute("aria-hidden","true");
}

function isHomeRouteNow(){
  try{
    const h = (location.hash || "").trim();
    return (!h || h === "#/" || h === "#");
  }catch{
    return true;
  }
}

// Mostrar prompt solo si el usuario está en sesión anónima (no Google)
// y no lo rechazó recientemente.
function maybeShowGooglePrompt(){
  try{
    if(_authPromptShown) return;
    if(!isHomeRouteNow()) return;
    if(authPromptIsDismissed()) return;

    const u = AUTH?.user;
    const isAnon = Boolean(u && u.isAnonymous);
    if(!isAnon) return;

    _authPromptShown = true;

    // pequeña espera para que cargue todo
    setTimeout(() => {
      try{
        const u2 = AUTH?.user;
        if(!u2 || !u2.isAnonymous) return;
        if(authPromptIsDismissed()) return;
        openAuthPrompt();
      }catch{}
    }, 450);
  }catch{}
}

if(authPromptBackdrop) authPromptBackdrop.addEventListener("click", () => closeAuthPrompt(true));
if(authPromptClose) authPromptClose.addEventListener("click", () => closeAuthPrompt(true));
if(authPromptGuestBtn) authPromptGuestBtn.addEventListener("click", () => closeAuthPrompt(true));
if(authPromptGoogleBtn) authPromptGoogleBtn.addEventListener("click", () => {
  closeAuthPrompt(true);
  try{
    const btn = document.getElementById("googleLoginBtn");
    if(btn) btn.click();
    else cemToast("Abrí Mi cuenta para iniciar con Google.");
  }catch{}
});


// Empty state actions (home)
if(emptyTryCategoryBtn){
  emptyTryCategoryBtn.addEventListener("click", (e) => {
    e.preventDefault();
    state.category = "Todas";
    if(searchCategoryEl) searchCategoryEl.value = "Todas";
    applyAllWithSkeleton(200);
    categoryChips?.scrollIntoView?.({behavior:"smooth", block:"start"});
  });
}
if(emptyClearFiltersBtn){
  emptyClearFiltersBtn.addEventListener("click", (e) => {
    e.preventDefault();
    state.min = null;
    state.max = null;
    state.dept = "";
    state.locality = "";
    state.order = "recent";
    state.category = "Todas";
    state.onlyPrice = false;
    state.onlyPhotos = false;
    state.condition = "";
    state.jobSide = "";

    state.jobClass = "";

    if (minEl) minEl.value = "";
    if (maxEl) maxEl.value = "";
    if (orderEl) orderEl.selectedIndex = 0;
    if (filterDeptEl) filterDeptEl.value = "";
    if (filterLocalityEl) filterLocalityEl.value = "";
    if (filterCategoryEl) filterCategoryEl.value = "Todas";
    if (filterConditionEl) filterConditionEl.value = "";
    if (filterJobSideEl) filterJobSideEl.value = "";
    if (filterJobClassEl) filterJobClassEl.value = "";
    if (onlyPriceEl) onlyPriceEl.checked = false;
    if (onlyPhotosEl) onlyPhotosEl.checked = false;
    if (searchCategoryEl) searchCategoryEl.value = "Todas";

    applyAllWithSkeleton(220);
  });
}

// Botón APLICAR
if (applyFiltersBtn) {
  applyFiltersBtn.addEventListener("click", () => {
    const min = parseMoneyInput(minEl?.value);
    const max = parseMoneyInput(maxEl?.value);
    const ordVal = orderEl?.value || "Más recientes";

    state.min = Number.isFinite(min) ? min : null;
    state.max = Number.isFinite(max) ? max : null;

    // ubicación
    state.dept = String(filterDeptEl?.value || "").trim();
    state.locality = String(filterLocalityEl?.value || "").trim();

    // categoría + extras
    state.category = String(filterCategoryEl?.value || "Todas").trim() || "Todas";
    state.onlyPrice = Boolean(onlyPriceEl?.checked);
    state.onlyPhotos = Boolean(onlyPhotosEl?.checked);
    state.condition = String(filterConditionEl?.value || "").trim().toLowerCase();
    state.jobSide = String(filterJobSideEl?.value || "").trim();
    state.jobClass = String(filterJobClassEl?.value || "").trim();

    if(ordVal.includes("Relev")) state.order = "relevance";
    else if(ordVal.includes("Menor")) state.order = "price_asc";
    else if(ordVal.includes("Mayor")) state.order = "price_desc";
    else state.order = "recent";

    closeModal();
    applyAllWithSkeleton(220);
  });
}

// Botón LIMPIAR
if (clearFiltersBtn) {
  clearFiltersBtn.addEventListener("click", () => {
    state.min = null;
    state.max = null;
    state.dept = "";
    state.locality = "";
    state.order = "recent";
    state.category = "Todas";
    state.onlyPrice = false;
    state.onlyPhotos = false;
    state.condition = "";
    state.jobSide = "";

    state.jobClass = "";

    if (minEl) minEl.value = "";
    if (maxEl) maxEl.value = "";
    if (orderEl) orderEl.selectedIndex = 0;

    if (filterDeptEl) filterDeptEl.value = "";
    if (filterLocalityEl) filterLocalityEl.value = "";

    if (filterCategoryEl) filterCategoryEl.value = "Todas";
    if (filterConditionEl) filterConditionEl.value = "";
    if (filterJobSideEl) filterJobSideEl.value = "";
    if (filterJobClassEl) filterJobClassEl.value = "";
    if (onlyPriceEl) onlyPriceEl.checked = false;
    if (onlyPhotosEl) onlyPhotosEl.checked = false;
    if (searchCategoryEl) searchCategoryEl.value = "Todas";

    applyAll();
  });
}

// “Ordenar” link abre modal
if(openOrder){
  openOrder.addEventListener("click", (e) => {
    e.preventDefault();
    openModal();
    setTimeout(() => orderEl?.focus(), 0);
  });
}

// ====== Hooks: buscar y categorías ======
if(searchForm){
  searchForm.addEventListener("submit", (e) => {
    e.preventDefault();

    // texto libre
    let rawQ = (qEl?.value || "").trim();

    // categoría elegida (si el usuario no tocó el selector queda “Todas”)
    let cat = searchCategoryEl?.value || state.category || "Todas";

    // Permitir que la categoría salga del texto (ej: “tecnologia”, “inmuebles”), tolerante a tildes.
    // Si el usuario escribe una categoría en el input, priorizamos esa categoría (aunque el selector tuviera otra).
    const detected = detectCategoryFromQuery(rawQ);
    if(detected){
      cat = detected;
      // sacamos la palabra de categoría del texto para que “tecnologia iphone” funcione mejor
      rawQ = stripCategoryFromQuery(rawQ, detected);
      // sincronizar selector e input visualmente
      if(searchCategoryEl) searchCategoryEl.value = detected;
      if(qEl) qEl.value = rawQ;
    }

    state.q = rawQ;
    state.category = cat;

    hideSuggestions();
    bumpSearchHistory(state.q);

    applyAll();
  });
}

// Autocompletar al escribir
if(qEl){
  qEl.addEventListener("input", () => {
    showSuggestions();
  });
  qEl.addEventListener("focus", () => {
    showSuggestions();
  });
  qEl.addEventListener("keydown", (e) => {
    if(e.key === "Escape") hideSuggestions();
  });
}

if(searchCategoryEl){
  searchCategoryEl.addEventListener("change", () => {
    state.category = searchCategoryEl.value;
    applyAll();
  });
}

// quick pills
if(quickRow) {
  quickRow.addEventListener("click", (e) => {
    const btn = e.target.closest(".pill");
    if(!btn) return;
    state.category = btn.dataset.cat || "Todas";
    if(qEl) qEl.value = "";
    state.q = "";
    applyAll();
  });
}

// category chips
if(categoryChips) {
  categoryChips.addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if(!btn) return;
    state.category = btn.dataset.cat || "Todas";
    applyAll();
  });
}

// ver todas
if(viewAllCategories){
  viewAllCategories.addEventListener("click", (e) => {
    e.preventDefault();
    state.category = "Todas";
    applyAll();
  });
}

// ====== Favoritos ======
function toggleFavorite(id){
  const favs = loadFavorites();
  const key = String(id);
  if(favs.has(key)) favs.delete(key);
  else favs.add(key);
  saveFavorites(favs);
}

function renderFavorites(){
  if(!favoritesGrid || !favoritesEmpty) return;

  const favs = loadFavorites();
  const items = allListings()
    .filter(it => getStatus(it) !== "paused")
    .filter(it => isVisibleToUser(it))
    .filter(it => favs.has(String(it.id)));

  favoritesGrid.innerHTML = items.map(item => {
    const time = item.time || timeAgo(item.createdAt);
    return `
      <article class="card" role="article" data-open-id="${item.id}">
        <div class="cardMedia">
          <img src="${item.img}" alt="${escapeHTML(item.title)}">
          ${getStatus(item) !== "active" ? `<div class="badgeStatus badgeStatus--${getStatus(item)}">${escapeHTML(statusLabel(getStatus(item)))}</div>` : ""}
          <div class="badgePrice">${escapeHTML(item.price)}</div>
          <div class="badgeTag">${escapeHTML(item.category || item.tag || "")}</div>
        </div>
        <div class="cardBody">
          <div class="cardTitle">${highlightHTML(item.title, state.q, item.category || item.tag)}</div>
          <div class="cardMeta">
            <span>${escapeHTML(time)}</span>
            <button class="favBtn active" type="button" data-id="${item.id}">♥ Guardado</button>
          </div>
        </div>
      </article>
    `;
  }).join("");

  favoritesEmpty.hidden = items.length !== 0;
}


// ====== Compartir por WhatsApp (detalle) ======
let currentDetailItem = null;

// Para que el link sea compartible “de verdad”: cuando abrimos un detalle,
// actualizamos la URL a #/p/<id> (sin recargar) y al cerrar volvemos al hash anterior.
let detailPrevHash = null;

function setDetailUrl(id){
  try{
    if(detailPrevHash == null) detailPrevHash = (location.hash || "#/");
    history.replaceState(null, "", getShareUrlFor(id));
  }catch{}
}

function restorePrevUrl(){
  try{
    const base = getBaseUrl();
    const prev = detailPrevHash;
    detailPrevHash = null;
    if(!prev) return;

    const raw = String(prev).replace(/^#/, "");
    // Si venías desde un link compartido, volvemos a Home
    if(raw.startsWith("/p/")){
      history.replaceState(null, "", `${base}#/`);
      return;
    }
    // Restaurar el hash anterior (ej: #/favoritos)
    const hash = String(prev).startsWith("#") ? String(prev) : ("#" + String(prev));
    history.replaceState(null, "", `${base}${hash}`);
  }catch{}
}

function getBaseUrl(){
  const origin = String(location.origin || "");
  // En hosting normal (Netlify/Vercel) esto produce un link “real” (https://tu-dominio/...)
  if(origin && origin !== "null"){
    return origin + location.pathname + location.search;
  }
  // Fallback (file:// o entornos raros)
  const href = String(location.href || "");
  const i = href.indexOf("#");
  return i >= 0 ? href.slice(0, i) : href;
}

function getShareUrlFor(id){
  const base = getBaseUrl();
  const safeId = encodeURIComponent(String(id || ""));
  return `${base}#/p/${safeId}`;
}

function buildWhatsAppShareText(item){
  if(!item) return "Mirá este anuncio en Compras EN Mendoza";
  const title = item.title ? `🛒 ${item.title}` : "🛒 Anuncio";
  const price = item.price ? `\n💰 ${item.price}` : "";
  const cat = (item.category || item.tag) ? `\n🏷️ ${item.category || item.tag}` : "";
  const loc = formatLocation(item) ? `\n📍 ${formatLocation(item)}` : "";

  let desc = "";
  if(item.description){
    const clean = String(item.description).replace(/\s+/g, " ").trim();
    const short = clean.slice(0, 180);
    desc = short ? `\n\n📝 ${short}${clean.length > short.length ? "…" : ""}` : "";
  }

  const url = item.id ? `\n\n${getShareUrlFor(item.id)}` : "";
  return `${title}${price}${cat}${loc}${desc}${url}`;
}

// ====== Contactar al vendedor (WhatsApp directo) ======
function getSellerContact(item){
  // Si es tu publicación y actualizaste tu contacto en “Mi cuenta”, usamos el valor más nuevo.
  try{
    if(item && typeof isOwnedByMe === "function" && isOwnedByMe(item)){
      const fresh = loadUser?.()?.contact;
      if(fresh) return String(fresh).trim();
    }
  }catch{}
  const raw = item?.seller?.contact || item?.sellerContact || "";
  return String(raw || "").trim();
}

function toWhatsAppNumber(raw){
  let digits = String(raw || "").replace(/\D+/g, "");
  if(!digits) return "";

  // Quitar prefijos típicos
  if(digits.startsWith("00")) digits = digits.slice(2);
  while(digits.startsWith("0")) digits = digits.slice(1);

  // Si ya tiene código de país (54...) o parece internacional, respetarlo
  if(digits.startsWith("54")) return digits;

  // Heurística Argentina (pensado para Mendoza/AR):
  // - Muchos escriben: 261 15 1234567  -> 261151234567
  // - WhatsApp espera: 5492611234567
  const m = digits.match(/^(\d{2,4})15(\d{6,8})$/);
  if(m) return "549" + m[1] + m[2];

  // Si parece número local (10-12 dígitos), prefijar 54
  if(digits.length >= 10 && digits.length <= 12){
    if(digits.startsWith("9")) return "54" + digits; // ya trae 9 de móvil
    return "54" + digits;
  }

  // Fallback: devolver lo que haya (puede ser internacional)
  return digits;
}

function buildWhatsAppContactText(item){
  if(!item) return "Hola!";
  const title = item.title ? `Hola! Me interesa: ${item.title}` : "Hola! Me interesa tu anuncio";
  const price = item.price ? `\n💰 ${item.price}` : "";
  const loc = formatLocation(item) ? `\n📍 ${formatLocation(item)}` : "";
  const link = item.id ? `\n🔗 ${getShareUrlFor(item.id)}` : "";
  return `${title}${price}${loc}${link}\n\n¿Sigue disponible?`;
}

function buildWhatsAppContactUrl(item){
  const num = toWhatsAppNumber(getSellerContact(item));
  if(!num) return "";
  const text = buildWhatsAppContactText(item);
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
}

function shareDetailOnWhatsApp(){
  const text = buildWhatsAppShareText(currentDetailItem);
  const wa = `https://wa.me/?text=${encodeURIComponent(text)}`;
  const w = window.open(wa, "_blank", "noopener");
  if(!w) location.href = wa;
}

function updateDetailLinks(item){
  const url = item?.id ? getShareUrlFor(item.id) : `${getBaseUrl()}#/`;
  const waText = buildWhatsAppShareText(item);
  const waUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`;

  // Contactar vendedor (WhatsApp al número del anuncio / cuenta)
  const contactUrl = buildWhatsAppContactUrl(item);
  const contactEl = document.getElementById("detailSellerContact");
  if(contactEl && contactEl.tagName?.toLowerCase() === "a"){
    if(contactUrl){
      contactEl.hidden = false;
      contactEl.href = contactUrl;

      // Contar “contactos” antes de abrir WhatsApp (evita que la navegación corte el request)
      contactEl.onclick = (ev) => {
        try{ ev.preventDefault(); }catch{}
        try{ maybeCountContactClick(item); }catch{}
        const w = window.open(contactUrl, "_blank", "noopener");
        if(!w) location.href = contactUrl;
      };
    }else{
      contactEl.hidden = true;
      contactEl.removeAttribute("href");
      contactEl.onclick = null;
    }
  }

  const shareEl = document.getElementById("detailContact");
  if(shareEl && shareEl.tagName?.toLowerCase() === "a"){
    shareEl.href = waUrl;
  }
}


// ====== ESTADOS / EDICIÓN (tus publicaciones) ======
function getStatus(item){
  const s = String(item?.status || "active").toLowerCase();
  if(["active","reserved","sold","paused"].includes(s)) return s;
  return "active";
}
function statusLabel(s){
  const st = String(s||"active").toLowerCase();
  if(st === "reserved") return "Reservado";
  if(st === "sold") return "Vendido";
  if(st === "paused") return "Pausado";
  return "";
}

// ====== Moderación básica ======
// Por defecto, si no existe el campo, lo consideramos “publicada” para no romper publicaciones viejas.
function getModeration(item){
  const raw = String(item?.moderationStatus ?? item?.moderation ?? "").trim().toLowerCase();
  if(raw === "pending" || raw === "pendiente") return "pending";
  if(raw === "published" || raw === "publicada" || raw === "publicado") return "published";
  return "published";
}
function moderationLabel(m){
  return (m === "pending") ? "Pendiente de revisión" : "Publicada";
}
function isPublished(item){
  return getModeration(item) === "published";
}
function isVisibleToPublic(item){
  // Home / búsquedas públicas: solo activas y publicadas
  return getStatus(item) === "active" && isPublished(item);
}
function isVisibleToUser(item){
  // Favoritos/detalle: si está publicada o es del dueño
  return isPublished(item) || isOwnedByMe(item);
}

function formatLocation(item){
  const dept = (item?.locationDept || "").trim();
  const loc = (item?.locationLocality || "").trim();
  const zone = (item?.locationZone || "").trim();
  const parts = [];
  if(loc) parts.push(loc);
  if(dept) parts.push(dept);
  if(zone) parts.push(zone);
  return parts.join(" · ");
}

// Ubicación “aproximada” para mostrar en cards/detalle sin revelar zona/dirección.
// (Se usa en el detalle: evitamos que rompa si hay publicaciones viejas sin campos de ubicación.)
function locationString(item){
  const dept = (item?.locationDept || "").trim();
  const loc = (item?.locationLocality || "").trim();
  const parts = [];
  if(loc) parts.push(loc);
  if(dept) parts.push(dept);
  return parts.join(" · ");
}
function normalizeContactForCompare(raw){
  const s = String(raw || "").trim().toLowerCase();
  if(!s) return "";
  // si es email, comparamos tal cual (lowercase)
  if(s.includes("@")) return s;
  // si es teléfono, comparamos solo dígitos
  return s.replace(/[^0-9]/g, "");
}

function isOwnedByMe(item){
  try{
    const uid = currentUserUid();
    if(uid && item?.ownerUid) return String(item.ownerUid) === String(uid);
  }catch{}

  try{
    const ok = currentOwnerKey?.() || currentOwnerKey() || "";
    if(item?.ownerKey && ok) return String(item.ownerKey) === String(ok);
  }catch{}

  // fallback: si está en tus publicaciones locales
  const mine = loadUserListings?.() || [];
  if(mine.some(x => String(x.id) === String(item?.id))) return true;

  // fallback extra: comparar contacto del vendedor con tu “Mi cuenta”
  try{
    const me = loadUser?.();
    const meC = normalizeContactForCompare(me?.contact || "");
    if(meC){
      const itC = normalizeContactForCompare(item?.seller?.contact || item?.sellerContact || "");
      if(itC && itC === meC) return true;
    }
  }catch{}
  return false;
}


function ensureLocalCopyForOwned(id){
  try{
    const sid = String(id || "");
    if(!sid) return null;
    const mine = loadUserListings();
    const existing = mine.find(x => String(x.id) === sid);
    if(existing) return existing;

    const maybe = allListings().find(x => String(x.id) === sid);
    if(maybe && isOwnedByMe(maybe)){
      const next = mine.filter(x => String(x.id) !== sid);
      next.unshift({ ...maybe });
      saveUserListings(next);
      return next.find(x => String(x.id) === sid) || null;
    }
  }catch{}
  return null;
}

function updateMyListing(id, patch){
  const mine = loadUserListings();
  const idx = mine.findIndex(x => String(x.id) === String(id));
  if(idx === -1) return null;

  const updated = {
    ...mine[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedAtMs: Date.now(),
  };

  mine[idx] = updated;
  saveUserListings(mine);

  // Sync público (si Firestore está configurado)
  remoteUpsertListing(updated).catch((e) => { console.warn("[Firestore] upsert error:", e); cemToast("⚠️ No se pudo guardar online. Revisá Firestore (rules/login)."); });

  return updated;
}

let editingId = null;

function setPublishMode(isEdit){
  const viewTitle = document.querySelector("#view-publicar .viewHead h2");
  const submitBtn = publishForm?.querySelector('button[type="submit"]');
  if(viewTitle){
    viewTitle.textContent = isEdit ? "Editar anuncio" : "Publicar anuncio";
  }
  if(submitBtn){
    submitBtn.textContent = isEdit ? "Guardar cambios" : "Publicar";
  }
}

function clearEditMode(){
  editingId = null;
  if(pubId) pubId.value = "";
  setPublishMode(false);
}

function startEditListing(id){
  let mine = loadUserListings();
  let item = mine.find(x => String(x.id) === String(id));

  // Si el anuncio es público (Firestore) pero todavía no existe en tu localStorage,
  // lo “importamos” para poder editarlo desde el detalle.
  if(!item){
    const maybe = allListings().find(x => String(x.id) === String(id));
    if(maybe && isOwnedByMe(maybe)){
      mine = mine.filter(x => String(x.id) !== String(id));
      mine.unshift({ ...maybe });
      saveUserListings(mine);
      item = mine.find(x => String(x.id) === String(id));
    }
  }

  if(!item){
    setMsg(publishMsg, "No se encontró esta publicación en “Mis publicaciones”.", true);
    return;
  }

  // En modo edición no precargamos archivos (por seguridad del navegador)
  try{ clearPubFilePreview(); }catch{}

  editingId = String(item.id);
  if(pubId) pubId.value = editingId;

  if(pubTitle) pubTitle.value = item.title || "";
  if(pubCategory) pubCategory.value = item.category || item.tag || "";

  const cat = String(pubCategory?.value || item.category || item.tag || "").trim();
  const priceStrLow = String(item.price || "").toLowerCase();

  // Prefill Servicios
  if(svcType) svcType.value = String(item?.service?.type || "");
  if(svcCoverage) svcCoverage.value = String(item?.service?.coverage || "");
  if(svcMode) svcMode.value = String(item?.service?.modality || "");
  if(svcAvailability) svcAvailability.value = String(item?.service?.availability || "");
  if(svcEta) svcEta.value = String(item?.service?.eta || "");
  if(svcIncludes) svcIncludes.value = String(item?.service?.includes || "");
  if(svcWarranty) svcWarranty.value = String(item?.service?.warranty || "");
  if(svcExperience) svcExperience.value = String(item?.service?.experience || "");

  // Prefill Empleo
  if(jobSide) jobSide.value = String(item?.job?.side || "employer");
  if(jobRole) jobRole.value = String(item?.job?.role || "");
  if(jobClass) jobClass.value = String(item?.job?.classification || "");
  if(jobClassOther) jobClassOther.value = String(item?.job?.classificationOther || "");
  if(jobCompany) jobCompany.value = String(item?.job?.company || "");
  if(jobApplyVia) jobApplyVia.value = String(item?.job?.applyVia || "");
  if(jobApplyUrl) jobApplyUrl.value = String(item?.job?.applyUrl || "");
  if(jobRequirements) jobRequirements.value = String(item?.job?.requirements || "");
  if(jobCvUrl) jobCvUrl.value = String(item?.job?.cvUrl || "");
  syncJobSideUI();
  syncJobClassUI();
  if(jobType) jobType.value = String(item?.job?.type || "");
  if(jobMode) jobMode.value = String(item?.job?.modality || "");
  if(jobAvailability) jobAvailability.value = String(item?.job?.availability || "");
  if(jobExperience) jobExperience.value = String(item?.job?.experience || "");

  // Prefill Inmuebles
  if(reType) reType.value = String(item?.realEstate?.type || "");
  if(reOperation) reOperation.value = String(item?.realEstate?.operation || "");
  if(reRooms) reRooms.value = (item?.realEstate?.rooms != null) ? String(item.realEstate.rooms) : "";
  if(reBedrooms) reBedrooms.value = (item?.realEstate?.bedrooms != null) ? String(item.realEstate.bedrooms) : "";
  if(reBathrooms) reBathrooms.value = (item?.realEstate?.bathrooms != null) ? String(item.realEstate.bathrooms) : "";
  if(reGarage) reGarage.value = String(item?.realEstate?.garage || "");
  if(reCoveredM2) reCoveredM2.value = (item?.realEstate?.coveredM2 != null) ? String(item.realEstate.coveredM2) : "";
  if(reTotalM2) reTotalM2.value = (item?.realEstate?.totalM2 != null) ? String(item.realEstate.totalM2) : "";
  if(reFurnished) reFurnished.value = String(item?.realEstate?.furnished || "");
  if(reExpenses) reExpenses.value = (item?.realEstate?.expenses != null) ? String(item.realEstate.expenses) : "";
  if(reCredit) reCredit.value = String(item?.realEstate?.credit || "");
  if(reAgeYears) reAgeYears.value = (item?.realEstate?.ageYears != null) ? String(item.realEstate.ageYears) : "";

  // Prefill Mascotas
  if(petSpecies) petSpecies.value = String(item?.pet?.species || "");
  if(petBreed) petBreed.value = String(item?.pet?.breed || "");
  if(petAge) petAge.value = String(item?.pet?.age || "");
  if(petSex) petSex.value = String(item?.pet?.sex || "");
  if(petSize) petSize.value = String(item?.pet?.size || "");
  if(petVaccinated) petVaccinated.value = String(item?.pet?.vaccinated || "");
  if(petNeutered) petNeutered.value = String(item?.pet?.neutered || "");
  if(petDewormed) petDewormed.value = String(item?.pet?.dewormed || "");
  if(petColor) petColor.value = String(item?.pet?.color || "");

  // Regional
  if(regType) regType.value = String(item?.regional?.type || "");
  if(regOrigin) regOrigin.value = String(item?.regional?.origin || "");
  if(regPresentation) regPresentation.value = String(item?.regional?.presentation || "");
  if(regProcess) regProcess.value = String(item?.regional?.process || "");
  if(regStorage) regStorage.value = String(item?.regional?.storage || "");
  if(regExpiry) regExpiry.value = String(item?.regional?.expiry || "");

  // Infer modo de precio/salario si no está guardado
  if(isServiceCategory(cat)){
    const pm = String(item?.service?.priceMode || "").trim() ||
      (priceStrLow.includes("/ trabajo") || priceStrLow.includes("por trabajo") ? "por_trabajo" :
       priceStrLow.includes("hora") ? "por_hora" :
       priceStrLow.startsWith("desde") ? "desde" :
       (priceStrLow.includes("convenir") || priceStrLow.includes("consultar")) ? "a_convenir" : "a_convenir");
    if(svcPriceMode) svcPriceMode.value = pm;
  }else if(isJobCategory(cat)){
    const sm = String(item?.job?.salaryMode || "").trim() ||
      (priceStrLow.includes("/ mes") || priceStrLow.includes("mes") ? "mensual" :
       priceStrLow.includes("hora") ? "por_hora" :
       (priceStrLow.includes("convenir") || priceStrLow.includes("consultar")) ? "a_convenir" : "a_convenir");
    if(jobSalaryMode) jobSalaryMode.value = sm;
  }
  else if(isPetsCategory(cat)){
    const dm = String(item?.pet?.dealMode || "").trim() ||
      (priceStrLow.includes("gratis") ? "adopcion" :
       (priceStrLow.includes("convenir") || priceStrLow.includes("consultar")) ? "a_convenir" : "venta");
    if(petDealMode) petDealMode.value = dm;
  }

  // Precio / salario (monto)
  if(pubPrice){
    const num = String(item.price || "").replace(/[^0-9]/g, "");
    pubPrice.value = num || "";
  }

  // Consultar: solo para productos; para servicios/empleo lo definimos por el select
  if(pubConsult){
    if(isServiceCategory(cat)){
      pubConsult.checked = String(svcPriceMode?.value || "a_convenir") === "a_convenir";
    }else if(isJobCategory(cat)){
      pubConsult.checked = String(jobSalaryMode?.value || "a_convenir") === "a_convenir";
    }else if(isPetsCategory(cat)){
      // en Mascotas el precio lo define el selector (Adopción/Venta/A convenir)
      pubConsult.checked = false;
    }else{
      pubConsult.checked = priceStrLow.includes("consultar");
    }
  }

  // Sincronizar UI (bloques + disable de precio)
  syncPriceUIForCategory();
  if(pubDesc) pubDesc.value = item.description || "";
  // Fotos (mostrar URLs reales y también dataURLs de fotos; evitar placeholders SVG)
  const imgRaw = [];
  const main = String(item?.img || "").trim();
  if(main && !isPlaceholderDataUrl(main)) imgRaw.push(main);
  if(Array.isArray(item?.images)){
    for(const v of item.images){
      const s = String(v || "").trim();
      if(s && !isPlaceholderDataUrl(s)) imgRaw.push(s);
    }
  }
  const seen = new Set();
  const imgs = imgRaw.filter((u) => {
    if(seen.has(u)) return false;
    seen.add(u);
    return true;
  }).slice(0,3);
  if(pubImg) pubImg.value = imgs[0] || "";
  if(pubImg2) pubImg2.value = imgs[1] || "";
  if(pubImg3) pubImg3.value = imgs[2] || "";

  if(pubCondition) pubCondition.value = String(item?.condition || "").toLowerCase();
  if(pubDelivery) pubDelivery.value = String(item?.delivery || "").toLowerCase();
  if(pubBrand) pubBrand.value = item?.brand || "";
  if(pubModel) pubModel.value = item?.model || "";

  if(isRealEstateCategory(cat) || isPetsCategory(cat) || isServiceCategory(cat) || isJobCategory(cat)){
    if(pubCondition) pubCondition.value = "";
    if(pubDelivery) pubDelivery.value = "";
    if(pubBrand) pubBrand.value = "";
    if(pubModel) pubModel.value = "";
  }

  if(pubDept) pubDept.value = item.locationDept || "";
  if(pubLocality) pubLocality.value = item.locationLocality || "";
  if(pubZone) pubZone.value = item.locationZone || "";

  setPublishMode(true);
  updatePubBrandModelUI();
  setMsg(publishMsg, "✏️ Estás editando esta publicación. Guardá para aplicar cambios.", false);
}


function setListingModeration(id, nextModeration){
  const current = (loadUserListings().find(x => String(x.id) === String(id)) || ensureLocalCopyForOwned(id) || null);
  if(!current) return null;

  const m = String(nextModeration || "published").toLowerCase();
  const updated = updateMyListing(id, { moderationStatus: (m === "pending" ? "pending" : "published") });

  // Re-render UI
  applyAll();
  renderMyListings();
  renderFavorites();

  // refrescar detalle si está abierto
  const dModal = document.getElementById("detailModal");
  const dBackdrop = document.getElementById("detailBackdrop");
  const detailIsOpen = Boolean(dModal && dBackdrop && !dModal.hidden && !dBackdrop.hidden && dModal.getAttribute("aria-hidden") === "false");
  if(detailIsOpen && currentDetailItem && String(currentDetailItem.id) === String(id)){
    openDetail(id);
  }
  return updated;
}

function setListingStatus(id, nextStatus){
  const current = (loadUserListings().find(x => String(x.id) === String(id)) || ensureLocalCopyForOwned(id) || null);
  if(!current) return null;

  const s = String(nextStatus||"active").toLowerCase();
  const updated = updateMyListing(id, { status: s });

  // Re-render UI
  applyAll();
  renderMyListings();
  renderFavorites();

  // Si el detalle está ABIERTO para este ítem, refrescamos contenido.
  // (Evita que al tocar Pausar/Reservar/Vendido desde la grilla se vuelva a abrir el detalle.)
  const dModal = document.getElementById("detailModal");
  const dBackdrop = document.getElementById("detailBackdrop");
  const detailIsOpen = Boolean(dModal && dBackdrop && !dModal.hidden && !dBackdrop.hidden && dModal.getAttribute("aria-hidden") === "false");
  if(detailIsOpen && currentDetailItem && String(currentDetailItem.id) === String(id)){
    openDetail(id);
  }
  return updated;
}

function handleDetailOwnerAction(action){
  const item = currentDetailItem;
  if(!item || !isOwnedByMe(item)) return;

  const id = item.id;
  const st = getStatus(item);

  if(action === "edit"){
    // Ir a publicar y precargar.
    // Ojo: closeDetail() restaura el hash previo (para links #/p/<id>),
    // eso puede pisar #/publicar y hacer que parezca que ‘no edita’.
    // Cerramos el modal SIN restaurar la URL previa.
    try{ detailPrevHash = null; }catch{}
    try{ showDetail(false); }catch{ try{ closeDetail(); }catch{} }

    location.hash = "#/publicar";
    // Precargamos el formulario de edición (incluye import desde remoto si aplica).
    startEditListing(id);
    return;
  }

  if(action === "publish"){
    setListingModeration(id, "published");
    return;
  }

  if(action === "togglePause"){
    const next = (st === "paused") ? "active" : "paused";
    setListingStatus(id, next);
    if(next === "paused") closeDetail();
    return;
  }

  if(action === "toggleReserve"){
    const next = (st === "reserved") ? "active" : "reserved";
    setListingStatus(id, next);
    return;
  }

  if(action === "toggleSold"){
    const next = (st === "sold") ? "active" : "sold";
    setListingStatus(id, next);
    return;
  }
}

// ====== Galería (2-3 fotos) + Zoom simple (detalle) ======
let detailGallery = { images: [], index: 0 };
let imgViewerMounted = false;

function getListingImages(item){
  const out = [];
  const main = String(item?.img || "").trim();
  if(main) out.push(main);
  if(Array.isArray(item?.images)){
    for(const v of item.images){
      const s = String(v || "").trim();
      if(s) out.push(s);
    }
  }
  // dedupe preservando orden
  const seen = new Set();
  const dedup = [];
  for(const s of out){
    if(seen.has(s)) continue;
    seen.add(s);
    dedup.push(s);
  }
  if(dedup.length === 0){
    dedup.push(makePlaceholder(item?.title, item?.category || item?.tag));
  }
  return dedup.slice(0, 3);
}

function ensureImgViewer(){
  if(imgViewerMounted) return;
  imgViewerMounted = true;

  const backdrop = document.createElement("div");
  backdrop.id = "imgViewerBackdrop";
  backdrop.className = "imgViewerBackdrop";
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <div class="imgViewer" role="dialog" aria-modal="true" aria-label="Imagen">
      <button class="iconBtn imgViewerClose" id="imgViewerClose" type="button" aria-label="Cerrar">✕</button>
      <img id="imgViewerImg" alt="">
    </div>
  `;
  document.body.appendChild(backdrop);

  const close = () => {
    backdrop.hidden = true;
    const img = backdrop.querySelector("#imgViewerImg");
    if(img){ img.src = ""; img.alt = ""; }
  };

  backdrop.addEventListener("click", (e) => {
    if(e.target === backdrop) close();
  });
  backdrop.querySelector("#imgViewerClose")?.addEventListener("click", close);
  window.addEventListener("keydown", (e) => {
    if(e.key === "Escape" && !backdrop.hidden) close();
  });
}

function openImgViewer(src, alt){
  ensureImgViewer();
  const backdrop = document.getElementById("imgViewerBackdrop");
  const img = document.getElementById("imgViewerImg");
  if(!backdrop || !img) return;
  img.src = src;
  img.alt = alt || "Imagen";
  backdrop.hidden = false;
}

function renderDetailGallery(item){
  detailGallery.images = getListingImages(item);
  detailGallery.index = 0;

  const img = document.getElementById("detailImg");
  if(img){
    img.src = detailGallery.images[0];
    img.alt = item.title || "Publicación";
  }

  const thumbs = document.getElementById("detailThumbs");
  if(thumbs){
    if(detailGallery.images.length > 1){
      thumbs.hidden = false;
      thumbs.innerHTML = detailGallery.images.map((src, i) => `
        <button class="detailThumb ${i===0 ? "active" : ""}" type="button" data-idx="${i}" aria-label="Foto ${i+1}">
          <img src="${src}" alt="">
        </button>
      `).join("");
    }else{
      thumbs.hidden = true;
      thumbs.innerHTML = "";
    }
  }
}

function setDetailGalleryIndex(i){
  const idx = Number(i);
  if(!Number.isFinite(idx)) return;
  if(idx < 0 || idx >= detailGallery.images.length) return;
  detailGallery.index = idx;

  const img = document.getElementById("detailImg");
  if(img) img.src = detailGallery.images[idx];

  const thumbs = document.getElementById("detailThumbs");
  if(thumbs){
    thumbs.querySelectorAll(".detailThumb").forEach((b) => b.classList.remove("active"));
    thumbs.querySelector(`.detailThumb[data-idx="${idx}"]`)?.classList.add("active");
  }
}

function bindDetailGalleryUI(modal){
  if(!modal) return;
  if(modal.dataset.galleryBound === "1") return;
  modal.dataset.galleryBound = "1";

  const thumbs = modal.querySelector("#detailThumbs");
  if(thumbs){
    thumbs.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("[data-idx]");
      if(!btn) return;
      e.preventDefault();
      setDetailGalleryIndex(btn.dataset.idx);
    });
  }

  const zoomBtn = modal.querySelector("#detailZoomBtn");
  const img = modal.querySelector("#detailImg");
  const doZoom = () => {
    const src = detailGallery.images?.[detailGallery.index] || img?.src;
    if(!src) return;
    openImgViewer(src, currentDetailItem?.title || "Imagen");
  };
  zoomBtn?.addEventListener("click", (e) => { e.preventDefault(); doZoom(); });
  img?.addEventListener("click", (e) => { e.preventDefault(); doZoom(); });
}

// ====== DETALLE DE PUBLICACIÓN (modal) ======
let detailMounted = false;

function ensureDetailModal(){
  if(detailMounted) return;
  detailMounted = true;

  // Si ya existe en HTML, no lo duplicamos, pero sí conectamos eventos.
  const existingModal = document.getElementById("detailModal");
  const existingBackdrop = document.getElementById("detailBackdrop");
  if(existingModal && existingBackdrop){
    existingBackdrop.addEventListener("click", closeDetail);
    existingModal.querySelector("#detailClose")?.addEventListener("click", closeDetail);

    // Acciones del dueño (editar / estado)
    existingModal.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("[data-detail-action]");
      if(!btn) return;
      e.preventDefault();
      e.stopPropagation();
      handleDetailOwnerAction(btn.dataset.detailAction);
    });

    // Si el botón es <button>, dejamos un fallback por JS. Si es <a>, se maneja por href.
    const shareEl = existingModal.querySelector("#detailContact");
    if(shareEl && shareEl.tagName?.toLowerCase() !== "a"){
      shareEl.addEventListener("click", (e) => {
        e?.preventDefault?.();
        shareDetailOnWhatsApp();
      });
    }

    // Reportar publicación
    bindDetailReportUI(existingModal);

    // Galería + zoom
    bindDetailGalleryUI(existingModal);

    return;
  }

  const backdrop = document.createElement("div");
  backdrop.className = "modalBackdrop";
  backdrop.id = "detailBackdrop";
  backdrop.hidden = true;

  const modal = document.createElement("div");
  modal.className = "modal detailModal";
  modal.id = "detailModal";
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = `
    <button class="iconBtn detailClose" id="detailClose" type="button" aria-label="Cerrar">✕</button>
    <div class="detailSkeleton" id="detailSkeleton" hidden aria-hidden="true">
      <div class="sk skHero"></div>
      <div class="skRow">
        <div class="sk skPill"></div>
        <div class="sk skPill"></div>
      </div>
      <div class="sk skTitle w90"></div>
      <div class="sk skTitle w70"></div>
      <div class="sk skBlock"></div>
      <div class="skBtns">
        <div class="sk skBtn"></div>
        <div class="sk skBtn"></div>
      </div>
    </div>
    <div class="detailHero" id="detailHero">
      <img id="detailImg" alt="">
      <button class="iconBtn detailZoomBtn" id="detailZoomBtn" type="button" aria-label="Ver imagen grande">⤢</button>
    </div>
    <div class="detailThumbs" id="detailThumbs" hidden></div>
    <div class="detailBody">
      <div class="detailTop">
        <span class="detailCategory" id="detailCategory"></span>
        <span class="detailTime" id="detailTime"></span>
      </div>
      <h3 class="detailTitle" id="detailTitle"></h3>
      <div class="detailPrice" id="detailPrice"></div>
      <div class="detailMetaRow">
        <span class="detailStatusPill" id="detailStatus" hidden></span>
        <span class="detailStatusPill detailModPill" id="detailModeration" hidden></span>
        <span class="detailLoc" id="detailLoc" hidden></span>
      </div>
      <div class="detailSpecGrid" id="detailSpecGrid" hidden>
        <div class="detailSpec" id="detailSpecCondition" hidden><span class="specK">Condición</span><span class="specV" id="detailCondition"></span></div>
        <div class="detailSpec" id="detailSpecDelivery" hidden><span class="specK">Entrega</span><span class="specV" id="detailDelivery"></span></div>
        <div class="detailSpec" id="detailSpecBrand" hidden><span class="specK">Marca</span><span class="specV" id="detailBrand"></span></div>
        <div class="detailSpec" id="detailSpecModel" hidden><span class="specK">Modelo</span><span class="specV" id="detailModel"></span></div>
        <div class="detailSpec" id="detailSpecRegType" hidden><span class="specK">Producto</span><span class="specV" id="detailRegType"></span></div>
        <div class="detailSpec" id="detailSpecRegOrigin" hidden><span class="specK">Origen</span><span class="specV" id="detailRegOrigin"></span></div>
        <div class="detailSpec" id="detailSpecRegPresentation" hidden><span class="specK">Presentación</span><span class="specV" id="detailRegPresentation"></span></div>
        <div class="detailSpec" id="detailSpecRegProcess" hidden><span class="specK">Elaboración</span><span class="specV" id="detailRegProcess"></span></div>
        <div class="detailSpec" id="detailSpecRegStorage" hidden><span class="specK">Conservación</span><span class="specV" id="detailRegStorage"></span></div>
        <div class="detailSpec" id="detailSpecRegExpiry" hidden><span class="specK">Vencimiento</span><span class="specV" id="detailRegExpiry"></span></div>
        <div class="detailSpec" id="detailSpecSalary" hidden><span class="specK">Salario</span><span class="specV" id="detailSalary"></span></div>

        <div class="detailSpec" id="detailSpecSvcType" hidden><span class="specK">Servicio</span><span class="specV" id="detailSvcType"></span></div>
        <div class="detailSpec" id="detailSpecSvcMode" hidden><span class="specK">Modalidad</span><span class="specV" id="detailSvcMode"></span></div>
        <div class="detailSpec" id="detailSpecSvcCoverage" hidden><span class="specK">Cobertura</span><span class="specV" id="detailSvcCoverage"></span></div>
        <div class="detailSpec" id="detailSpecSvcAvail" hidden><span class="specK">Disponibilidad</span><span class="specV" id="detailSvcAvail"></span></div>
        <div class="detailSpec" id="detailSpecSvcEta" hidden><span class="specK">Tiempo</span><span class="specV" id="detailSvcEta"></span></div>
        <div class="detailSpec" id="detailSpecSvcWarranty" hidden><span class="specK">Garantía</span><span class="specV" id="detailSvcWarranty"></span></div>
        <div class="detailSpec" id="detailSpecSvcExp" hidden><span class="specK">Experiencia</span><span class="specV" id="detailSvcExp"></span></div>
        <div class="detailSpec" id="detailSpecSvcIncludes" hidden><span class="specK">Incluye</span><span class="specV" id="detailSvcIncludes"></span></div>        <div class="detailSpec" id="detailSpecJobSide" hidden><span class="specK">Publicación</span><span class="specV" id="detailJobSide"></span></div>
        <div class="detailSpec" id="detailSpecJobRole" hidden><span class="specK">Puesto</span><span class="specV" id="detailJobRole"></span></div>
        <div class="detailSpec" id="detailSpecJobClass" hidden><span class="specK">Clasificación</span><span class="specV" id="detailJobClass"></span></div>
        <div class="detailSpec" id="detailSpecJobCompany" hidden><span class="specK">Empresa</span><span class="specV" id="detailJobCompany"></span></div>
        <div class="detailSpec" id="detailSpecJobApply" hidden><span class="specK">Postulación</span><span class="specV" id="detailJobApply"></span></div>
        <div class="detailSpec" id="detailSpecJobCv" hidden><span class="specK">CV</span><span class="specV" id="detailJobCv"></span></div>

        <div class="detailSpec" id="detailSpecJobType" hidden><span class="specK">Tipo</span><span class="specV" id="detailJobType"></span></div>
        <div class="detailSpec" id="detailSpecJobMode" hidden><span class="specK">Modalidad</span><span class="specV" id="detailJobMode"></span></div>
        <div class="detailSpec" id="detailSpecJobAvail" hidden><span class="specK">Disponibilidad</span><span class="specV" id="detailJobAvail"></span></div>
        <div class="detailSpec" id="detailSpecJobExp" hidden><span class="specK">Experiencia</span><span class="specV" id="detailJobExp"></span></div>

        <div class="detailSpec" id="detailSpecReType" hidden><span class="specK">Propiedad</span><span class="specV" id="detailReType"></span></div>
        <div class="detailSpec" id="detailSpecReOperation" hidden><span class="specK">Operación</span><span class="specV" id="detailReOperation"></span></div>
        <div class="detailSpec" id="detailSpecReRooms" hidden><span class="specK">Ambientes</span><span class="specV" id="detailReRooms"></span></div>
        <div class="detailSpec" id="detailSpecReBedrooms" hidden><span class="specK">Dormitorios</span><span class="specV" id="detailReBedrooms"></span></div>
        <div class="detailSpec" id="detailSpecReBathrooms" hidden><span class="specK">Baños</span><span class="specV" id="detailReBathrooms"></span></div>
        <div class="detailSpec" id="detailSpecReArea" hidden><span class="specK">m²</span><span class="specV" id="detailReArea"></span></div>
        <div class="detailSpec" id="detailSpecReGarage" hidden><span class="specK">Cochera</span><span class="specV" id="detailReGarage"></span></div>
        <div class="detailSpec" id="detailSpecReFurnished" hidden><span class="specK">Amueblado</span><span class="specV" id="detailReFurnished"></span></div>
        <div class="detailSpec" id="detailSpecReExpenses" hidden><span class="specK">Expensas</span><span class="specV" id="detailReExpenses"></span></div>

        <div class="detailSpec" id="detailSpecPetSpecies" hidden><span class="specK">Mascota</span><span class="specV" id="detailPetSpecies"></span></div>
        <div class="detailSpec" id="detailSpecPetDeal" hidden><span class="specK">Publicación</span><span class="specV" id="detailPetDeal"></span></div>
        <div class="detailSpec" id="detailSpecPetBreed" hidden><span class="specK">Raza</span><span class="specV" id="detailPetBreed"></span></div>
        <div class="detailSpec" id="detailSpecPetAge" hidden><span class="specK">Edad</span><span class="specV" id="detailPetAge"></span></div>
        <div class="detailSpec" id="detailSpecPetSex" hidden><span class="specK">Sexo</span><span class="specV" id="detailPetSex"></span></div>
        <div class="detailSpec" id="detailSpecPetSize" hidden><span class="specK">Tamaño</span><span class="specV" id="detailPetSize"></span></div>
        <div class="detailSpec" id="detailSpecPetVaccinated" hidden><span class="specK">Vacunado</span><span class="specV" id="detailPetVaccinated"></span></div>
        <div class="detailSpec" id="detailSpecPetNeutered" hidden><span class="specK">Castrado</span><span class="specV" id="detailPetNeutered"></span></div>
      </div>
      <div class="detailSellerCard" id="detailSellerCard">
        <div class="detailSellerTop">
          <div class="detailSellerName" id="detailSellerName"></div>
          <span class="detailSellerHours" id="detailSellerHours"></span>
        </div>
        <div class="detailSellerMeta" id="detailSellerMeta"></div>
      </div>
      <div class="detailDesc" id="detailDesc"></div>
      <div class="detailActions">
        <a class="btn btnPrimary" id="detailSellerContact" href="#" target="_blank" rel="noopener" hidden>Contactar vendedor</a>
        <a class="btn btnGhost" id="detailContact" href="#" target="_blank" rel="noopener">Compartir por WhatsApp</a>
        <button class="btn btnGhost" type="button" id="detailEdit" data-detail-action="edit">Editar</button>
              <button class="btn btnGhost" type="button" id="detailReportBtn">Reportar publicación</button>
      </div>
      <div class="detailReportWrap">
        <div class="detailReportBox" id="detailReportBox" hidden>
          <label class="field">
            <span>Motivo</span>
            <select id="reportReason">
              <option value="" selected disabled>Elegí un motivo</option>
              <option value="estafa">Estafa / engaño</option>
              <option value="inapropiado">Contenido inapropiado</option>
              <option value="prohibido">Producto/servicio prohibido</option>
              <option value="spam">Spam / repetido</option>
              <option value="otro">Otro</option>
            </select>
          </label>

          <label class="field">
            <span>Detalle (opcional)</span>
            <textarea id="reportNotes" rows="3" placeholder="Contanos qué pasó..."></textarea>
          </label>

          <div class="modalActions">
            <button class="btn btnGhost" type="button" id="reportCancel">Cancelar</button>
            <button class="btn btnPrimary" type="button" id="reportSend">Enviar reporte</button>
          </div>

          <div class="msg" id="reportMsg" role="status" aria-live="polite"></div>
        </div>
      </div>
      <div class="detailOwnerTools" id="detailOwnerTools">
        <button class="btn btnGhost" type="button" id="detailPublish" data-detail-action="publish">Publicar</button>
        <button class="btn btnGhost" type="button" id="detailTogglePause" data-detail-action="togglePause">Pausar</button>
        <button class="btn btnGhost" type="button" id="detailReserve" data-detail-action="toggleReserve">Reservar</button>
        <button class="btn btnGhost" type="button" id="detailSold" data-detail-action="toggleSold">Vendido</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);

  backdrop.addEventListener("click", closeDetail);
  modal.querySelector("#detailClose")?.addEventListener("click", closeDetail);

  modal.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("[data-detail-action]");
    if(!btn) return;
    e.preventDefault();
    e.stopPropagation();
    handleDetailOwnerAction(btn.dataset.detailAction);
  });

  // Reportar publicación
  bindDetailReportUI(modal);

  // Galería + zoom
  bindDetailGalleryUI(modal);
}


// ====== Reportes (sin backend: se guardan en localStorage) ======
const REPORTS_KEY = "cem_reports";

function loadReports(){
  return loadJSON(REPORTS_KEY, []);
}
function saveReports(list){
  saveJSON(REPORTS_KEY, list);
}

function bindDetailReportUI(modal){
  if(!modal) return;
  if(modal.dataset.reportBound === "1") return;
  modal.dataset.reportBound = "1";

  // Delegación: más robusto (no se rompe si el contenido del detalle se re-renderiza)
  modal.addEventListener("click", (e) => {
    const t = e.target;
    if(!t) return;

    const reportBtn = t.closest?.("#detailReportBtn");
    const cancelBtn = t.closest?.("#reportCancel");
    const sendBtn = t.closest?.("#reportSend");
    if(!reportBtn && !cancelBtn && !sendBtn) return;

    e.preventDefault();

    const box = modal.querySelector("#detailReportBox");
    const reason = modal.querySelector("#reportReason");
    const notes = modal.querySelector("#reportNotes");
    const msg = modal.querySelector("#reportMsg");

    function reset(){
      if(reason) reason.value = "";
      if(notes) notes.value = "";
      if(msg) msg.textContent = "";
      if(msg) msg.classList.remove("error");
    }

    function openBox(){
      if(!box) return;
      box.hidden = false;
      setTimeout(() => reason?.focus?.(), 0);
    }

    function closeBox(){
      if(!box) return;
      box.hidden = true;
      reset();
    }

    if(reportBtn){
      if(!box) return;
      if(box.hidden){
        reset();
        openBox();
      }else{
        closeBox();
      }
      return;
    }

    if(cancelBtn){
      closeBox();
      return;
    }

if(sendBtn){
  const item = currentDetailItem;
  if(!item || !item.id){
    if(msg){
      msg.textContent = "No se pudo identificar la publicación.";
      msg.classList.add("error");
    }
    return;
  }

  const r = String(reason?.value || "").trim();
  const n = String(notes?.value || "").trim();

  if(!r){
    if(msg){
      msg.textContent = "Elegí un motivo para poder reportar.";
      msg.classList.add("error");
    }
    return;
  }

  // Generar ID seguro
  const reportId = (typeof crypto !== "undefined" && crypto?.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(16).slice(2)}`;

  const payload = {
    id: reportId,
    listingId: String(item.id),
    listingTitle: String(item.title || ""),
    listingOwnerUid: String(item.ownerUid || ""),
    reason: r,
    notes: n,
    createdAt: new Date().toISOString(),
    createdAtMs: Date.now(),
    // metadatos del reporter
    reporterUid: currentUserUid(),
    reporterKey: currentOwnerKey(),
    pageUrl: String(location?.href || ""),
    userAgent: String(navigator?.userAgent || ""),
  };

  // Guardar un histórico en el dispositivo (por si no hay conexión o reglas)
  let localOk = true;
  try{
    const list = loadReports();
    list.unshift(payload);
    saveReports(list.slice(0, 200)); // límite simple para no crecer infinito
  }catch(err){
    localOk = false;
    console.warn("[Reportes] no se pudo guardar local:", err);
  }

  if(msg){
    msg.textContent = "Enviando reporte…";
    msg.classList.remove("error");
  }
  try{ sendBtn?.setAttribute?.("disabled","disabled"); }catch{}

  (async () => {
    let onlineOk = true;
    if(REMOTE.enabled && REMOTE.firestore){
      onlineOk = await remoteCreateReport(payload);
    }

    // Feedback
    if(msg){
      if(onlineOk){
        msg.textContent = "✅ Reporte enviado. Gracias por ayudarnos a mantener el marketplace seguro.";
        msg.classList.remove("error");
      }else if(localOk){
        msg.textContent = "✅ Reporte enviado (guardado en tu dispositivo). ⚠️ No se pudo registrar online; intentá más tarde.";
        msg.classList.remove("error");
      }else{
        msg.textContent = "⚠️ No se pudo enviar el reporte. Probá de nuevo.";
        msg.classList.add("error");
      }
    }

    try{ sendBtn?.removeAttribute?.("disabled"); }catch{}

    // Reset inputs (dejamos el mensaje visible un rato)
    if(onlineOk || localOk){
      if(reason) reason.value = "";
      if(notes) notes.value = "";

      try{ msg?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); }catch{}
      setTimeout(() => closeBox(), 3200);
    }
  })();

  return;
}
  });
}


function showDetail(show){
  const modal = document.getElementById("detailModal");
  const backdrop = document.getElementById("detailBackdrop");
  if(!modal || !backdrop) return;

  modal.hidden = !show;
  backdrop.hidden = !show;
  modal.setAttribute("aria-hidden", show ? "false" : "true");
}

let detailOpenTimer = null;
let detailLoadToken = 0;
function setDetailLoading(isLoading){
  const modal = document.getElementById("detailModal");
  if(!modal) return;
  modal.classList.toggle("isLoading", Boolean(isLoading));
  const sk = modal.querySelector("#detailSkeleton");
  if(sk) sk.hidden = !isLoading;
}

function openDetail(id){
  const item = allListings().find(it => String(it.id) === String(id));
  if(!item) return false;

  if(!isVisibleToUser(item)){
    alert('Esta publicación está pendiente de revisión.');
    return false;
  }

  currentDetailItem = item;
  try{ addToHistory(item.id); }catch{}
  ensureDetailModal();
  setDetailUrl(item.id);
  updateDetailLinks(item);

  // micro feedback (loader/skeleton)
  showDetail(true);
  closeSheet();
  setDetailLoading(true);
  try{ maybeCountView(item); }catch{}

  if(detailOpenTimer) clearTimeout(detailOpenTimer);
  const loadToken = ++detailLoadToken;

  detailOpenTimer = setTimeout(() => {
    if(loadToken !== detailLoadToken) return;

    try{
      if(!currentDetailItem || String(currentDetailItem.id) !== String(item.id)) return;

        const img = document.getElementById("detailImg");
      const cat = document.getElementById("detailCategory");
      const time = document.getElementById("detailTime");
      const title = document.getElementById("detailTitle");
      const price = document.getElementById("detailPrice");
      const desc = document.getElementById("detailDesc");

      // Galería (1-3 fotos)
      renderDetailGallery(item);
      if(cat) cat.textContent = item.category || item.tag || "";
      if(time){

        const baseTime = timeAgo(item.createdAt);

        const vv = Number(item?.views);

        time.textContent = (Number.isFinite(vv) && vv > 0) ? `${baseTime} · 👁 ${vv}` : baseTime;

      }
      if(title) title.innerHTML = highlightHTML(item.title || "", state.q, item.category || item.tag);
      if(price) price.textContent = item.price || "";
      if(desc){
        const d = item.description || "Sin descripción.";
        desc.innerHTML = highlightHTML(d, state.q, item.category || item.tag).replace(/\n/g, "<br>");
        const _cat = String(item?.category || item?.tag || "").trim();
        if(isJobCategory(_cat)){
          const req = String(item?.job?.requirements || "").trim();
          if(req){
            desc.innerHTML += "<br><br><strong>Requisitos:</strong><br>" + highlightHTML(req, state.q, item.category || item.tag).replace(/\n/g, "<br>");
          }
        }
      }

      // status + moderación + ubicación
      const statusEl = document.getElementById("detailStatus");
      const modEl = document.getElementById("detailModeration");
      const locEl = document.getElementById("detailLoc");

      const st = getStatus(item);
      const label = statusLabel(st);
      if(statusEl){
        if(label){
          statusEl.hidden = false;
          statusEl.textContent = label;
          statusEl.classList.remove("reserved","sold","paused");
          if(st !== "active") statusEl.classList.add(st);
        }else{
          statusEl.hidden = true;
          statusEl.textContent = "";
          statusEl.classList.remove("reserved","sold","paused");
        }
      }

      if(modEl){
        const mod = getModeration(item);
        if(mod === "pending"){
          modEl.hidden = false;
          modEl.textContent = "⏳ " + moderationLabel(mod);
        }else{
          modEl.hidden = true;
          modEl.textContent = "";
        }
      }

      if(locEl){
        const loc = locationString(item);
        if(loc){
          locEl.hidden = false;
          locEl.textContent = "📍 " + loc;
        }else{
          locEl.hidden = true;
          locEl.textContent = "";
        }
      }

    // Specs tipo marketplace (condición / entrega / marca / modelo)
      const specGrid = document.getElementById("detailSpecGrid");
      const specConditionWrap = document.getElementById("detailSpecCondition");
      const specDeliveryWrap = document.getElementById("detailSpecDelivery");
      const specBrandWrap = document.getElementById("detailSpecBrand");
      const specModelWrap = document.getElementById("detailSpecModel");

      const conditionEl = document.getElementById("detailCondition");
      const deliveryEl = document.getElementById("detailDelivery");
      const brandEl = document.getElementById("detailBrand");
      const modelEl = document.getElementById("detailModel");

      const condRaw = String(item?.condition || "").trim().toLowerCase();
      const delRaw = String(item?.delivery || "").trim().toLowerCase();
      const brandRaw = String(item?.brand || "").trim();
      const modelRaw = String(item?.model || "").trim();

      const condLabel = (condRaw === "nuevo") ? "Nuevo" : (condRaw === "usado") ? "Usado" : "";
      const delLabel = (delRaw === "retiro") ? "Retiro en persona" : (delRaw === "envio") ? "Envío a domicilio" : (delRaw === "punto") ? "Punto de encuentro" : "";

      let anySpec = Boolean(condLabel || delLabel || brandRaw || modelRaw);

      if(conditionEl) conditionEl.textContent = condLabel;
      if(specConditionWrap) specConditionWrap.hidden = !condLabel;

      if(deliveryEl) deliveryEl.textContent = delLabel;
      if(specDeliveryWrap) specDeliveryWrap.hidden = !delLabel;

      if(brandEl) brandEl.textContent = brandRaw;
      if(specBrandWrap) specBrandWrap.hidden = !brandRaw;

      if(modelEl) modelEl.textContent = modelRaw;
      if(specModelWrap) specModelWrap.hidden = !modelRaw;

      // Specs para Servicios / Empleo
      const catName = String(item?.category || item?.tag || "").trim();
      const isSvc = isServiceCategory(catName);
      const isJob = isJobCategory(catName);
      const isRe = isRealEstateCategory(catName);
      const isPet = isPetsCategory(catName);
      const isReg = isRegionalCategory(catName);

      // Elementos de specs adicionales
      const specSalaryWrap = document.getElementById("detailSpecSalary");
      const salaryEl = document.getElementById("detailSalary");

      const specSvcTypeWrap = document.getElementById("detailSpecSvcType");
      const specSvcModeWrap = document.getElementById("detailSpecSvcMode");
      const specSvcCoverageWrap = document.getElementById("detailSpecSvcCoverage");
      const specSvcAvailWrap = document.getElementById("detailSpecSvcAvail");
      const specSvcEtaWrap = document.getElementById("detailSpecSvcEta");
      const specSvcWarrantyWrap = document.getElementById("detailSpecSvcWarranty");
      const specSvcExpWrap = document.getElementById("detailSpecSvcExp");
      const specSvcIncludesWrap = document.getElementById("detailSpecSvcIncludes");

      const svcTypeEl = document.getElementById("detailSvcType");
      const svcModeEl = document.getElementById("detailSvcMode");
      const svcCoverageEl = document.getElementById("detailSvcCoverage");
      const svcAvailEl = document.getElementById("detailSvcAvail");
      const svcEtaEl = document.getElementById("detailSvcEta");
      const svcWarrantyEl = document.getElementById("detailSvcWarranty");
      const svcExpEl = document.getElementById("detailSvcExp");
      const svcIncludesEl = document.getElementById("detailSvcIncludes");

      const specJobSideWrap = document.getElementById("detailSpecJobSide");
      const specJobRoleWrap = document.getElementById("detailSpecJobRole");
      const specJobClassWrap = document.getElementById("detailSpecJobClass");
      const specJobCompanyWrap = document.getElementById("detailSpecJobCompany");
      const specJobApplyWrap = document.getElementById("detailSpecJobApply");
      const specJobCvWrap = document.getElementById("detailSpecJobCv");

      const jobSideEl = document.getElementById("detailJobSide");
      const jobRoleEl = document.getElementById("detailJobRole");
      const jobClassEl = document.getElementById("detailJobClass");
      const jobCompanyEl = document.getElementById("detailJobCompany");
      const jobApplyEl = document.getElementById("detailJobApply");
      const jobCvEl = document.getElementById("detailJobCv");

      const specJobTypeWrap = document.getElementById("detailSpecJobType");
      const specJobModeWrap = document.getElementById("detailSpecJobMode");
      const specJobAvailWrap = document.getElementById("detailSpecJobAvail");
      const specJobExpWrap = document.getElementById("detailSpecJobExp");

      const jobTypeEl = document.getElementById("detailJobType");
      const jobModeEl = document.getElementById("detailJobMode");
      const jobAvailEl = document.getElementById("detailJobAvail");
      const jobExpEl = document.getElementById("detailJobExp");

      // Specs Inmuebles
      const specReTypeWrap = document.getElementById("detailSpecReType");
      const specReOperationWrap = document.getElementById("detailSpecReOperation");
      const specReRoomsWrap = document.getElementById("detailSpecReRooms");
      const specReBedroomsWrap = document.getElementById("detailSpecReBedrooms");
      const specReBathroomsWrap = document.getElementById("detailSpecReBathrooms");
      const specReAreaWrap = document.getElementById("detailSpecReArea");
      const specReGarageWrap = document.getElementById("detailSpecReGarage");
      const specReFurnishedWrap = document.getElementById("detailSpecReFurnished");
      const specReExpensesWrap = document.getElementById("detailSpecReExpenses");

      const reTypeEl = document.getElementById("detailReType");
      const reOperationEl = document.getElementById("detailReOperation");
      const reRoomsEl = document.getElementById("detailReRooms");
      const reBedroomsEl = document.getElementById("detailReBedrooms");
      const reBathroomsEl = document.getElementById("detailReBathrooms");
      const reAreaEl = document.getElementById("detailReArea");
      const reGarageEl = document.getElementById("detailReGarage");
      const reFurnishedEl = document.getElementById("detailReFurnished");
      const reExpensesEl = document.getElementById("detailReExpenses");

      // Specs Mascotas
      const specPetSpeciesWrap = document.getElementById("detailSpecPetSpecies");
      const specPetDealWrap = document.getElementById("detailSpecPetDeal");
      const specPetBreedWrap = document.getElementById("detailSpecPetBreed");
      const specPetAgeWrap = document.getElementById("detailSpecPetAge");
      const specPetSexWrap = document.getElementById("detailSpecPetSex");
      const specPetSizeWrap = document.getElementById("detailSpecPetSize");
      const specPetVaccinatedWrap = document.getElementById("detailSpecPetVaccinated");
      const specPetNeuteredWrap = document.getElementById("detailSpecPetNeutered");

      const petSpeciesEl = document.getElementById("detailPetSpecies");
      const petDealEl = document.getElementById("detailPetDeal");
      const petBreedEl = document.getElementById("detailPetBreed");
      const petAgeEl = document.getElementById("detailPetAge");
      const petSexEl = document.getElementById("detailPetSex");
      const petSizeEl = document.getElementById("detailPetSize");
      const petVaccinatedEl = document.getElementById("detailPetVaccinated");
      const petNeuteredEl = document.getElementById("detailPetNeutered");

      // Specs Regional
      const specRegTypeWrap = document.getElementById("detailSpecRegType");
      const specRegOriginWrap = document.getElementById("detailSpecRegOrigin");
      const specRegPresentationWrap = document.getElementById("detailSpecRegPresentation");
      const specRegProcessWrap = document.getElementById("detailSpecRegProcess");
      const specRegStorageWrap = document.getElementById("detailSpecRegStorage");
      const specRegExpiryWrap = document.getElementById("detailSpecRegExpiry");

      const regTypeEl = document.getElementById("detailRegType");
      const regOriginEl = document.getElementById("detailRegOrigin");
      const regPresentationEl = document.getElementById("detailRegPresentation");
      const regProcessEl = document.getElementById("detailRegProcess");
      const regStorageEl = document.getElementById("detailRegStorage");
      const regExpiryEl = document.getElementById("detailRegExpiry");

      // Por defecto, ocultar todo lo que no corresponda
      const hideSvc = !isSvc;
      const hideJob = !isJob;

      if(specSalaryWrap) specSalaryWrap.hidden = true;
      if(specSvcTypeWrap) specSvcTypeWrap.hidden = true;
      if(specSvcModeWrap) specSvcModeWrap.hidden = true;
      if(specSvcCoverageWrap) specSvcCoverageWrap.hidden = true;
      if(specSvcAvailWrap) specSvcAvailWrap.hidden = true;
      if(specSvcEtaWrap) specSvcEtaWrap.hidden = true;
      if(specSvcWarrantyWrap) specSvcWarrantyWrap.hidden = true;
      if(specSvcExpWrap) specSvcExpWrap.hidden = true;
      if(specSvcIncludesWrap) specSvcIncludesWrap.hidden = true;


      if(specJobSideWrap) specJobSideWrap.hidden = true;
      if(specJobRoleWrap) specJobRoleWrap.hidden = true;
      if(specJobClassWrap) specJobClassWrap.hidden = true;
      if(specJobCompanyWrap) specJobCompanyWrap.hidden = true;
      if(specJobApplyWrap) specJobApplyWrap.hidden = true;
      if(specJobCvWrap) specJobCvWrap.hidden = true;

      if(specJobTypeWrap) specJobTypeWrap.hidden = true;
      if(specJobModeWrap) specJobModeWrap.hidden = true;
      if(specJobAvailWrap) specJobAvailWrap.hidden = true;
      if(specJobExpWrap) specJobExpWrap.hidden = true;

      if(specReTypeWrap) specReTypeWrap.hidden = true;
      if(specReOperationWrap) specReOperationWrap.hidden = true;
      if(specReRoomsWrap) specReRoomsWrap.hidden = true;
      if(specReBedroomsWrap) specReBedroomsWrap.hidden = true;
      if(specReBathroomsWrap) specReBathroomsWrap.hidden = true;
      if(specReAreaWrap) specReAreaWrap.hidden = true;
      if(specReGarageWrap) specReGarageWrap.hidden = true;
      if(specReFurnishedWrap) specReFurnishedWrap.hidden = true;
      if(specReExpensesWrap) specReExpensesWrap.hidden = true;

      if(specPetSpeciesWrap) specPetSpeciesWrap.hidden = true;
      if(specPetDealWrap) specPetDealWrap.hidden = true;
      if(specPetBreedWrap) specPetBreedWrap.hidden = true;
      if(specPetAgeWrap) specPetAgeWrap.hidden = true;
      if(specPetSexWrap) specPetSexWrap.hidden = true;
      if(specPetSizeWrap) specPetSizeWrap.hidden = true;
      if(specPetVaccinatedWrap) specPetVaccinatedWrap.hidden = true;
      if(specPetNeuteredWrap) specPetNeuteredWrap.hidden = true;

      if(specRegTypeWrap) specRegTypeWrap.hidden = true;
      if(specRegOriginWrap) specRegOriginWrap.hidden = true;
      if(specRegPresentationWrap) specRegPresentationWrap.hidden = true;
      if(specRegProcessWrap) specRegProcessWrap.hidden = true;
      if(specRegStorageWrap) specRegStorageWrap.hidden = true;
      if(specRegExpiryWrap) specRegExpiryWrap.hidden = true;

      if(isSvc){
        // Ocultar specs de producto aunque tengan valores viejos
        if(specConditionWrap) specConditionWrap.hidden = true;
        if(specDeliveryWrap) specDeliveryWrap.hidden = true;
        if(specBrandWrap) specBrandWrap.hidden = true;
        if(specModelWrap) specModelWrap.hidden = true;

        const s = item.service || {};
        const t = String(s.type || "").trim();
        const cov = String(s.coverage || "").trim();
        const modeRaw = String(s.modality || "").trim();
        const availRaw = String(s.availability || "").trim();
        const eta = String(s.eta || "").trim();
        const warrRaw = String(s.warranty || "").trim();
        const exp = String(s.experience || "").trim();
        const inc = String(s.includes || "").trim();

        const modeLbl = (modeRaw === "a_domicilio") ? "A domicilio" : (modeRaw === "en_local") ? "En local" : (modeRaw === "online") ? "Online" : "";
        const availLbl = (availRaw === "lun_vie") ? "Lun–Vie" : (availRaw === "finde") ? "Fines de semana" : (availRaw === "24hs") ? "24 hs" : (availRaw === "coordinar") ? "Coordinar" : "";
        const warrLbl = (warrRaw === "si") ? "Sí" : (warrRaw === "no") ? "No" : (warrRaw === "depende") ? "Depende" : "";

        if(svcTypeEl) svcTypeEl.textContent = t;
        if(specSvcTypeWrap) specSvcTypeWrap.hidden = !t;

        if(svcModeEl) svcModeEl.textContent = modeLbl;
        if(specSvcModeWrap) specSvcModeWrap.hidden = !modeLbl;

        if(svcCoverageEl) svcCoverageEl.textContent = cov;
        if(specSvcCoverageWrap) specSvcCoverageWrap.hidden = !cov;

        if(svcAvailEl) svcAvailEl.textContent = availLbl;
        if(specSvcAvailWrap) specSvcAvailWrap.hidden = !availLbl;

        if(svcEtaEl) svcEtaEl.textContent = eta;
        if(specSvcEtaWrap) specSvcEtaWrap.hidden = !eta;

        if(svcWarrantyEl) svcWarrantyEl.textContent = warrLbl;
        if(specSvcWarrantyWrap) specSvcWarrantyWrap.hidden = !warrLbl;

        if(svcExpEl) svcExpEl.textContent = exp;
        if(specSvcExpWrap) specSvcExpWrap.hidden = !exp;

        if(svcIncludesEl) svcIncludesEl.textContent = inc;
        if(specSvcIncludesWrap) specSvcIncludesWrap.hidden = !inc;

        anySpec = anySpec || Boolean(t || modeLbl || cov || availLbl || eta || warrLbl || exp || inc);
      }

      if(isJob){
        // Ocultar specs de producto aunque tengan valores viejos
        if(specConditionWrap) specConditionWrap.hidden = true;
        if(specDeliveryWrap) specDeliveryWrap.hidden = true;
        if(specBrandWrap) specBrandWrap.hidden = true;
        if(specModelWrap) specModelWrap.hidden = true;

        const j = item.job || {};
        const side = String(j.side || "").trim() || "employer";
        const sideLbl = (side === "seeker") ? "👤 Busco empleo" : "🏢 Ofrezco empleo";
        const role = String(j.role || "").trim();
        const company = String(j.company || "").trim();
        const applyVia = String(j.applyVia || "").trim();
        const applyUrl = String(j.applyUrl || "").trim();
        const cv = String(j.cvUrl || "").trim();

        // Side / rol / empresa / postulación / CV
        if(jobSideEl) jobSideEl.textContent = sideLbl;
        if(specJobSideWrap) specJobSideWrap.hidden = !sideLbl;

        if(jobRoleEl) jobRoleEl.textContent = role;
        if(specJobRoleWrap) specJobRoleWrap.hidden = !role;

        const clsKey = String(j.classification || "").trim();
        const clsOther = String(j.classificationOther || "").trim();
        const clsLbl = (clsKey === "otros" && clsOther) ? clsOther : (jobClassLabel(clsKey) || "");
        if(jobClassEl) jobClassEl.textContent = clsLbl;
        if(specJobClassWrap) specJobClassWrap.hidden = !clsLbl;

        if(jobCompanyEl) jobCompanyEl.textContent = company;
        if(specJobCompanyWrap) specJobCompanyWrap.hidden = !(side === "employer" && company);

        let applyLbl = "";
        if(side === "employer"){
          if(applyVia === "whatsapp") applyLbl = "WhatsApp";
          else if(applyVia === "llamada") applyLbl = "Llamada";
          else if(applyVia === "link") applyLbl = applyUrl ? ("Link: " + applyUrl) : "Link externo";
        }
        if(jobApplyEl) jobApplyEl.textContent = applyLbl;
        if(specJobApplyWrap) specJobApplyWrap.hidden = !applyLbl;

        if(jobCvEl) jobCvEl.textContent = cv;
        if(specJobCvWrap) specJobCvWrap.hidden = !(side === "seeker" && cv);

        const typeRaw = String(j.type || "").trim();
        const modeRaw = String(j.modality || "").trim();
        const availRaw = String(j.availability || "").trim();

        const exp = String(j.experience || "").trim();

        const typeLbl = (typeRaw === "full_time") ? "Full-time" : (typeRaw === "part_time") ? "Part-time" : (typeRaw === "temporal") ? "Temporal" : (typeRaw === "freelance") ? "Freelance" : "";
        const modeLbl = (modeRaw === "presencial") ? "Presencial" : (modeRaw === "remoto") ? "Remoto" : (modeRaw === "hibrido") ? "Híbrido" : "";
        const availLbl = (availRaw === "lun_vie") ? "Lun–Vie" : (availRaw === "finde") ? "Fines de semana" : (availRaw === "rotativos") ? "Turnos rotativos" : (availRaw === "coordinar") ? "Coordinar" : "";

        const sm = String(j.salaryMode || "").trim();
        const amt = (j.salaryAmount != null) ? Number(j.salaryAmount) : parseMoneyInput(item.price);
        const salaryLbl = formatJobSalaryString(sm || (String(item.price || "").toLowerCase().includes("mes") ? "mensual" : (String(item.price || "").toLowerCase().includes("hora") ? "por_hora" : "a_convenir")), amt);

        if(salaryEl) salaryEl.textContent = salaryLbl;
        if(specSalaryWrap) specSalaryWrap.hidden = !salaryLbl;

        if(jobTypeEl) jobTypeEl.textContent = typeLbl;
        if(specJobTypeWrap) specJobTypeWrap.hidden = !typeLbl;

        if(jobModeEl) jobModeEl.textContent = modeLbl;
        if(specJobModeWrap) specJobModeWrap.hidden = !modeLbl;

        if(jobAvailEl) jobAvailEl.textContent = availLbl;
        if(specJobAvailWrap) specJobAvailWrap.hidden = !availLbl;

        if(jobExpEl) jobExpEl.textContent = exp;
        if(specJobExpWrap) specJobExpWrap.hidden = !exp;

        // mostrar salario como spec (lo que pediste)
        if(specSalaryWrap) specSalaryWrap.hidden = false;

        anySpec = anySpec || Boolean(salaryLbl || typeLbl || modeLbl || availLbl || exp || role || clsLbl || company || applyLbl || cv || sideLbl);
      }

      if(isRe){
        // Ocultar specs de producto aunque tengan valores viejos
        if(specConditionWrap) specConditionWrap.hidden = true;
        if(specDeliveryWrap) specDeliveryWrap.hidden = true;
        if(specBrandWrap) specBrandWrap.hidden = true;
        if(specModelWrap) specModelWrap.hidden = true;

        // este tipo de anuncio no muestra specs de producto
        anySpec = false;

        const r = item.realEstate || {};
        const typeRaw = String(r.type || "").trim();
        const opRaw = String(r.operation || "").trim();
        const garageRaw = String(r.garage || "").trim();
        const furnRaw = String(r.furnished || "").trim();

        const typeLbl =
          (typeRaw === "depto") ? "Departamento" :
          (typeRaw === "casa") ? "Casa" :
          (typeRaw === "ph") ? "PH" :
          (typeRaw === "duplex") ? "Dúplex" :
          (typeRaw === "local") ? "Local" :
          (typeRaw === "oficina") ? "Oficina" :
          (typeRaw === "terreno") ? "Terreno" :
          (typeRaw === "galpon") ? "Galpón" :
          (typeRaw === "finca") ? "Finca" :
          (typeRaw === "otro") ? "Otro" : "";

        const opLbl =
          (opRaw === "venta") ? "Venta" :
          (opRaw === "alquiler") ? "Alquiler" :
          (opRaw === "temporario") ? "Temporario" : "";

        const roomsLbl = (r.rooms != null && Number(r.rooms) > 0) ? String(r.rooms) : "";
        const bedsLbl = (r.bedrooms != null && Number(r.bedrooms) > 0) ? String(r.bedrooms) : "";
        const bathsLbl = (r.bathrooms != null && Number(r.bathrooms) > 0) ? String(r.bathrooms) : "";

        const areaParts = [];
        if(r.coveredM2 != null && Number(r.coveredM2) > 0) areaParts.push(`${Number(r.coveredM2)} cub`);
        if(r.totalM2 != null && Number(r.totalM2) > 0) areaParts.push(`${Number(r.totalM2)} tot`);
        const areaLbl = areaParts.join(" / ");

        const garageLbl = (garageRaw === "si") ? "Sí" : (garageRaw === "no") ? "No" : "";
        const furnLbl = (furnRaw === "si") ? "Sí" : (furnRaw === "no") ? "No" : "";
        const expLbl = (r.expenses != null && Number(r.expenses) > 0) ? formatARS(Number(r.expenses)) : "";

        if(reTypeEl) reTypeEl.textContent = typeLbl;
        if(specReTypeWrap) specReTypeWrap.hidden = !typeLbl;

        if(reOperationEl) reOperationEl.textContent = opLbl;
        if(specReOperationWrap) specReOperationWrap.hidden = !opLbl;

        if(reRoomsEl) reRoomsEl.textContent = roomsLbl;
        if(specReRoomsWrap) specReRoomsWrap.hidden = !roomsLbl;

        if(reBedroomsEl) reBedroomsEl.textContent = bedsLbl;
        if(specReBedroomsWrap) specReBedroomsWrap.hidden = !bedsLbl;

        if(reBathroomsEl) reBathroomsEl.textContent = bathsLbl;
        if(specReBathroomsWrap) specReBathroomsWrap.hidden = !bathsLbl;

        if(reAreaEl) reAreaEl.textContent = areaLbl;
        if(specReAreaWrap) specReAreaWrap.hidden = !areaLbl;

        if(reGarageEl) reGarageEl.textContent = garageLbl;
        if(specReGarageWrap) specReGarageWrap.hidden = !garageLbl;

        if(reFurnishedEl) reFurnishedEl.textContent = furnLbl;
        if(specReFurnishedWrap) specReFurnishedWrap.hidden = !furnLbl;

        if(reExpensesEl) reExpensesEl.textContent = expLbl;
        if(specReExpensesWrap) specReExpensesWrap.hidden = !expLbl;

        anySpec = anySpec || Boolean(typeLbl || opLbl || roomsLbl || bedsLbl || bathsLbl || areaLbl || garageLbl || furnLbl || expLbl);
      }

      if(isPet){
        // Ocultar specs de producto aunque tengan valores viejos
        if(specConditionWrap) specConditionWrap.hidden = true;
        if(specDeliveryWrap) specDeliveryWrap.hidden = true;
        if(specBrandWrap) specBrandWrap.hidden = true;
        if(specModelWrap) specModelWrap.hidden = true;

        // este tipo de anuncio no muestra specs de producto
        anySpec = false;

        const p = item.pet || {};
        const spRaw = String(p.species || "").trim();
        const dmRaw = String(p.dealMode || "").trim() ||
          (String(item.price || "").toLowerCase().includes("gratis") ? "adopcion" :
           (String(item.price || "").toLowerCase().includes("convenir") ? "a_convenir" : "venta"));

        const spLbl =
          (spRaw === "perro") ? "Perro" :
          (spRaw === "gato") ? "Gato" :
          (spRaw === "ave") ? "Ave" :
          (spRaw === "conejo") ? "Conejo" :
          (spRaw === "roedor") ? "Roedor" :
          (spRaw === "pez") ? "Pez" :
          (spRaw === "reptil") ? "Reptil" :
          (spRaw === "otro") ? "Otro" : "";

        const dmLbl =
          (dmRaw === "adopcion") ? "Adopción (Gratis)" :
          (dmRaw === "a_convenir") ? "A convenir" :
          (dmRaw === "venta") ? "Venta" : "";

        const breedLbl = String(p.breed || "").trim();
        const ageLbl = String(p.age || "").trim();

        const sexRaw = String(p.sex || "").trim();
        const sexLbl = (sexRaw === "macho") ? "Macho" : (sexRaw === "hembra") ? "Hembra" : "";

        const sizeRaw = String(p.size || "").trim();
        const sizeLbl = (sizeRaw === "chico") ? "Chico" : (sizeRaw === "mediano") ? "Mediano" : (sizeRaw === "grande") ? "Grande" : "";

        const vacRaw = String(p.vaccinated || "").trim();
        const vacLbl = (vacRaw === "si") ? "Sí" : (vacRaw === "no") ? "No" : "";

        const neuRaw = String(p.neutered || "").trim();
        const neuLbl = (neuRaw === "si") ? "Sí" : (neuRaw === "no") ? "No" : "";

        if(petSpeciesEl) petSpeciesEl.textContent = spLbl;
        if(specPetSpeciesWrap) specPetSpeciesWrap.hidden = !spLbl;

        if(petDealEl) petDealEl.textContent = dmLbl;
        if(specPetDealWrap) specPetDealWrap.hidden = !dmLbl;

        if(petBreedEl) petBreedEl.textContent = breedLbl;
        if(specPetBreedWrap) specPetBreedWrap.hidden = !breedLbl;

        if(petAgeEl) petAgeEl.textContent = ageLbl;
        if(specPetAgeWrap) specPetAgeWrap.hidden = !ageLbl;

        if(petSexEl) petSexEl.textContent = sexLbl;
        if(specPetSexWrap) specPetSexWrap.hidden = !sexLbl;

        if(petSizeEl) petSizeEl.textContent = sizeLbl;
        if(specPetSizeWrap) specPetSizeWrap.hidden = !sizeLbl;

        if(petVaccinatedEl) petVaccinatedEl.textContent = vacLbl;
        if(specPetVaccinatedWrap) specPetVaccinatedWrap.hidden = !vacLbl;

        if(petNeuteredEl) petNeuteredEl.textContent = neuLbl;
        if(specPetNeuteredWrap) specPetNeuteredWrap.hidden = !neuLbl;

        anySpec = anySpec || Boolean(spLbl || dmLbl || breedLbl || ageLbl || sexLbl || sizeLbl || vacLbl || neuLbl);
      }

      if(isReg){
        const r = item.regional || {};
        const typeRaw = String(r.type || "").trim();
        const originRaw = String(r.origin || "").trim();
        const pres = String(r.presentation || "").trim();
        const processRaw = String(r.process || "").trim();
        const storageRaw = String(r.storage || "").trim();
        const expiryRaw = String(r.expiry || "").trim();

        const typeLbl =
          (typeRaw === "vino") ? "Vino" :
          (typeRaw === "aceite") ? "Aceite de oliva" :
          (typeRaw === "dulces") ? "Dulces / mermeladas" :
          (typeRaw === "conservas") ? "Conservas" :
          (typeRaw === "frutos_secos") ? "Frutos secos" :
          (typeRaw === "quesos_embutidos") ? "Quesos / embutidos" :
          (typeRaw === "cerveza") ? "Cerveza artesanal" :
          (typeRaw === "artesanias") ? "Artesanías" :
          (typeRaw === "otro") ? "Otro" : "";

        const originLbl =
          (originRaw === "gran_mendoza") ? "Gran Mendoza" :
          (originRaw === "valle_uco") ? "Valle de Uco" :
          (originRaw === "zona_este") ? "Zona Este" :
          (originRaw === "zona_sur") ? "Zona Sur" :
          (originRaw === "lavalle") ? "Lavalle" :
          (originRaw === "alta_montana") ? "Alta montaña" :
          (originRaw === "otro") ? "Otro" : "";

        const procLbl =
          (processRaw === "artesanal") ? "Artesanal" :
          (processRaw === "casero") ? "Casero" :
          (processRaw === "industrial") ? "Industrial" :
          (processRaw === "organico") ? "Orgánico" : "";

        const storLbl =
          (storageRaw === "sin_frio") ? "No requiere frío" :
          (storageRaw === "requiere_frio") ? "Requiere frío" : "";

        let expiryLbl = "";
        if(expiryRaw && /^\d{4}-\d{2}-\d{2}$/.test(expiryRaw)){
          const [y,m,d] = expiryRaw.split("-");
          expiryLbl = `${d}/${m}/${y}`;
        }else{
          expiryLbl = expiryRaw;
        }

        if(regTypeEl) regTypeEl.textContent = typeLbl;
        if(specRegTypeWrap) specRegTypeWrap.hidden = !typeLbl;

        if(regOriginEl) regOriginEl.textContent = originLbl;
        if(specRegOriginWrap) specRegOriginWrap.hidden = !originLbl;

        if(regPresentationEl) regPresentationEl.textContent = pres;
        if(specRegPresentationWrap) specRegPresentationWrap.hidden = !pres;

        if(regProcessEl) regProcessEl.textContent = procLbl;
        if(specRegProcessWrap) specRegProcessWrap.hidden = !procLbl;

        if(regStorageEl) regStorageEl.textContent = storLbl;
        if(specRegStorageWrap) specRegStorageWrap.hidden = !storLbl;

        if(regExpiryEl) regExpiryEl.textContent = expiryLbl;
        if(specRegExpiryWrap) specRegExpiryWrap.hidden = !expiryLbl;

        anySpec = anySpec || Boolean(typeLbl || originLbl || pres || procLbl || storLbl || expiryLbl);
      }

      if(specGrid) specGrid.hidden = !anySpec;


      // vendedor + horarios (datos básicos)
      const sellerNameEl = document.getElementById("detailSellerName");
      const sellerMetaEl = document.getElementById("detailSellerMeta");
      const sellerHoursEl = document.getElementById("detailSellerHours");

      const ownedSeller = isOwnedByMe(item);
      const me = loadUser?.() || null;

      const seller = item.seller || {};
      const fallbackName = (String(seller?.name || item?.sellerName || "Vendedor").trim() || "Vendedor");
      const sName = (ownedSeller && me?.name) ? (String(me.name).trim() || fallbackName) : fallbackName;

      const approxParts = [];
      const loc2 = (item?.locationLocality || "").trim();
      const dept2 = (item?.locationDept || "").trim();
      if(loc2) approxParts.push(loc2);
      if(dept2) approxParts.push(dept2);
      const approx = approxParts.join(" · ");

      const hoursRaw = (ownedSeller && me && typeof me.hours === "string") ? me.hours : (seller?.hours || item?.sellerHours || "");
      const hours = (String(hoursRaw || "").trim() || "A coordinar");

      if(sellerNameEl) sellerNameEl.textContent = "👤 " + sName;
      if(sellerMetaEl) sellerMetaEl.textContent = approx ? ("📍 " + approx) : "📍 Ubicación aproximada: a coordinar";
      if(sellerHoursEl){
        sellerHoursEl.hidden = false;
        sellerHoursEl.textContent = "🕒 " + hours;
      }

      // reset UI reporte
      const reportBox = document.getElementById("detailReportBox");
      const reportReason = document.getElementById("reportReason");
      const reportNotes = document.getElementById("reportNotes");
      const reportMsg = document.getElementById("reportMsg");
      if(reportBox) reportBox.hidden = true;
      if(reportReason) reportReason.value = "";
      if(reportNotes) reportNotes.value = "";
      if(reportMsg){
        reportMsg.textContent = "";
        reportMsg.classList.remove("error");
      }

    // Mostrar/ocultar acciones del dueño y ajustar textos
      const owned = isOwnedByMe(item);
      const editBtn = document.getElementById("detailEdit");
      const publishBtn2 = document.getElementById("detailPublish");
      const pauseBtn = document.getElementById("detailTogglePause");
      const reserveBtn = document.getElementById("detailReserve");
      const soldBtn = document.getElementById("detailSold");
      const ownerTools = document.getElementById("detailOwnerTools");

      [editBtn, publishBtn2, pauseBtn, reserveBtn, soldBtn].forEach(b => { if(b) b.hidden = !owned; });
      if(ownerTools) ownerTools.hidden = !owned;
      if(owned){
        const mod = getModeration(item);
        if(publishBtn2){
          publishBtn2.hidden = (mod !== "pending");
          publishBtn2.textContent = "Publicar";
        }
        if(pauseBtn) pauseBtn.textContent = (st === "paused") ? "Activar" : "Pausar";
        if(reserveBtn) reserveBtn.textContent = (st === "reserved") ? "Quitar reserva" : "Reservar";
        if(soldBtn) soldBtn.textContent = (st === "sold") ? "Reactivar" : "Vendido";
      }
    }catch(err){
      console.error("Detalle: error al renderizar", err);
    }finally{
      if(loadToken === detailLoadToken) setDetailLoading(false);
    }
  }, 220);
  return true;
}


function closeDetail(){
  if(detailOpenTimer) { clearTimeout(detailOpenTimer); detailOpenTimer = null; }
  setDetailLoading(false);
  showDetail(false);
  restorePrevUrl();
}

// Delegación: click favorito / abrir detalle en home
if(latestGrid){
  latestGrid.addEventListener("click", (e) => {
    const favBtn = e.target.closest(".favBtn");
    if(favBtn){
      const id = favBtn.dataset.id;
      if(!id) return;
      toggleFavorite(id);
      applyAll();
      return;
    }

    const card = e.target.closest("[data-open-id]");
    if(!card) return;
    const id = card.dataset.openId;
    if(!id) return;
    openDetail(id);
  });
}

// Delegación: abrir detalle en Recomendados
if(featuredRail){
  featuredRail.addEventListener("click", (e) => {
    const card = e.target.closest("[data-open-id]");
    if(!card) return;
    const id = card.dataset.openId;
    if(!id) return;
    openDetail(id);
  });
}

// Delegación: click favorito en favoritos
if(favoritesGrid){
  favoritesGrid.addEventListener("click", (e) => {
    const favBtn = e.target.closest(".favBtn");
    if(favBtn){
      const id = favBtn.dataset.id;
      if(!id) return;
      toggleFavorite(id);
      renderFavorites();
      applyAll();
      return;
    }

    const card = e.target.closest("[data-open-id]");
    if(!card) return;
    const id = card.dataset.openId;
    if(!id) return;
    openDetail(id);
  });
}

// ====== Publicar / Mis publicaciones ======
function renderMyListings(){
  if(!myGrid || !myEmpty) return;

  const mine = allListings()
    .filter(it => isOwnedByMe(it))
    .slice()
    .sort((a,b) => createdAtMs(b) - createdAtMs(a));

  myGrid.innerHTML = mine.map(item => {
    const time = timeAgo(item.createdAt);
    const mod = getModeration(item);
    const modBadge = (mod === "pending") ? `<span class="badgeMod badgeMod--pending">⏳ ${escapeHTML(moderationLabel(mod))}</span>` : ``;

    // "views" = vistas del detalle (se incrementa cuando alguien abre la publicación)
    const vv = Number(item?.views);
    const clicks = (Number.isFinite(vv) && vv > 0) ? Math.floor(vv) : 0;

    // "contactClicks" = clicks en Contactar vendedor (WhatsApp)
    const cc = Number(item?.contactClicks);
    const contacts = (Number.isFinite(cc) && cc > 0) ? Math.floor(cc) : 0;

    const ctr = (clicks > 0) ? Math.round((contacts / clicks) * 100) : 0;
    const ctrLabel = (clicks > 0) ? ` · 📈 ${ctr}%` : "";

    // Popularidad (si no existe, fallback: views + contactos*10)
    const pp = Number(item?.popularity);
    const popularity = (Number.isFinite(pp) && pp >= 0) ? Math.floor(pp) : (clicks + contacts * 10);
    const popLabel = ` · 🔥 ${popularity}`;

    return `
      <article class="card" role="article" data-open-id="${item.id}">
        <div class="cardMedia">
          <img src="${item.img}" alt="${escapeHTML(item.title)}">
          ${getStatus(item) !== "active" ? `<div class="badgeStatus badgeStatus--${getStatus(item)}">${escapeHTML(statusLabel(getStatus(item)))}</div>` : ""}
          <div class="badgePrice">${escapeHTML(item.price)}</div>
          <div class="badgeTag">${escapeHTML(item.category || item.tag || "")}</div>
        </div>
        <div class="cardBody">
          <div class="cardTitle">${highlightHTML(item.title, state.q, item.category || item.tag)}</div>
          <div class="cardMeta">
            <span>${escapeHTML(time)}</span>
            <span style="color:var(--brand);font-weight:1000;">Mi publicación</span>
          </div>
          <div class="myClicks" title="Métricas de tu publicación">👁 ${clicks} vistas · 💬 ${contacts} contactos${ctrLabel}${popLabel}</div>
          ${modBadge}
          <div class="cardActions">
            <button class="miniBtn primary" type="button" data-edit-id="${item.id}">Editar</button>
            ${mod === "pending" ? `<button class="miniBtn" type="button" data-publish-id="${item.id}">Publicar</button>` : ``}
            <button class="miniBtn" type="button" data-toggle-pause="${item.id}">${getStatus(item) === "paused" ? "Activar" : "Pausar"}</button>
            <button class="miniBtn" type="button" data-toggle-reserve="${item.id}">${getStatus(item) === "reserved" ? "Quitar reserva" : "Reservar"}</button>
            <button class="miniBtn" type="button" data-toggle-sold="${item.id}">${getStatus(item) === "sold" ? "Reactivar" : "Vendido"}</button>
            <button class="dangerBtn" type="button" data-del-id="${item.id}">Eliminar</button>
          </div>
        </div>
      </article>
    `;
  }).join("");

  myEmpty.hidden = mine.length !== 0;
}

if(myGrid){
  myGrid.addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-id]");
    if(editBtn){
      e.stopPropagation();
      const id = String(editBtn.dataset.editId || "");
      if(id){
        location.hash = "#/publicar";
        startEditListing(id);
      }
      return;
    }

    const publishBtn = e.target.closest("[data-publish-id]");
    if(publishBtn){
      e.stopPropagation();
      const id = String(publishBtn.dataset.publishId || "");
      if(id){
        setListingModeration(id, "published");
      }
      return;
    }

    const pauseBtn = e.target.closest("[data-toggle-pause]");
    if(pauseBtn){
      e.stopPropagation();
      const id = String(pauseBtn.dataset.togglePause || "");
      if(id){
        const mine = loadUserListings();
        const item = mine.find(x => String(x.id) === String(id));
        if(item){
          const st = getStatus(item);
          setListingStatus(id, st === "paused" ? "active" : "paused");
        }
      }
      return;
    }

    const reserveBtn = e.target.closest("[data-toggle-reserve]");
    if(reserveBtn){
      e.stopPropagation();
      const id = String(reserveBtn.dataset.toggleReserve || "");
      if(id){
        const mine = loadUserListings();
        const item = mine.find(x => String(x.id) === String(id));
        if(item){
          const st = getStatus(item);
          setListingStatus(id, st === "reserved" ? "active" : "reserved");
        }
      }
      return;
    }

    const soldBtn = e.target.closest("[data-toggle-sold]");
    if(soldBtn){
      e.stopPropagation();
      const id = String(soldBtn.dataset.toggleSold || "");
      if(id){
        const mine = loadUserListings();
        const item = mine.find(x => String(x.id) === String(id));
        if(item){
          const st = getStatus(item);
          setListingStatus(id, st === "sold" ? "active" : "sold");
        }
      }
      return;
    }

    const delBtn = e.target.closest("[data-del-id]");
    if(delBtn){
      const id = String(delBtn.dataset.delId || "");
      if(!id) return;

      const ok = confirm("¿Eliminar esta publicación? (No se puede deshacer)");
      if(!ok) return;

      const mine = loadUserListings();
      const next = mine.filter((x) => String(x.id) !== String(id));
      saveUserListings(next);

      

      // Borrar también en el modo público (si Firestore está configurado)
      remoteDeleteListing(id).catch((e) => { console.warn("[Firestore] delete error:", e); if(isPermissionDeniedError(e)){ cemToast("⛔ Permiso denegado al borrar online. Revisá Firestore Rules (owner/admin)."); } else { cemToast("⚠️ No se pudo borrar online. Revisá Firestore (rules/login)."); } });
// limpiar favoritos huérfanos
      const favs = loadFavorites();
      if(favs.has(String(id))){
        favs.delete(String(id));
        saveFavorites(favs);
      }

      renderMyListings();
      renderFavorites();
      applyAll();
      return;
    }

    const card = e.target.closest("[data-open-id]");
    if(!card) return;
    const id = card.dataset.openId;
    if(!id) return;
    openDetail(id);
  });
}



function setMsg(el, text, isError=false){
  if(!el) return;
  el.textContent = text;
  el.classList.toggle("error", Boolean(isError));
}

if(publishBtn){
  publishBtn.addEventListener("click", () => {
    clearEditMode();
    location.hash = "#/publicar";
  });
}

if(pubConsult && pubPrice){
  pubConsult.addEventListener("change", () => {
    pubPrice.disabled = pubConsult.checked;
    if(pubConsult.checked) pubPrice.value = "";
  });
}

if(svcPriceMode){
  svcPriceMode.addEventListener("change", syncPriceUIForCategory);
}
if(jobSalaryMode){
  jobSalaryMode.addEventListener("change", syncPriceUIForCategory);
}

if(jobSide){
  jobSide.addEventListener("change", syncJobSideUI);
}
if(jobClass){
  jobClass.addEventListener("change", syncJobClassUI);
}
if(jobApplyVia){
  jobApplyVia.addEventListener("change", syncJobSideUI);
}
if(petDealMode){
  petDealMode.addEventListener("change", syncPriceUIForCategory);
}

// Campos "ML" (marca/modelo según categoría)
// Nota: en "Regional" la marca/modelo suelen ser "productor/bodega" y "variedad".
const BRAND_MODEL_CATS = new Set(["Tecnología","Vehículos","Artículos","Regional"]);
const SERVICE_CAT = "Servicios";
const JOB_CAT = "Empleo";
const REAL_ESTATE_CAT = "Inmuebles";
const PETS_CAT = "Mascotas";
const REGIONAL_CAT = "Regional";

function isServiceCategory(cat){
  return String(cat || "").trim() === SERVICE_CAT;
}
function isJobCategory(cat){
  return String(cat || "").trim() === JOB_CAT;
}
function isRealEstateCategory(cat){
  return String(cat || "").trim() === REAL_ESTATE_CAT;
}
function isPetsCategory(cat){
  return String(cat || "").trim() === PETS_CAT;
}
function isRegionalCategory(cat){
  return String(cat || "").trim() === REGIONAL_CAT;
}
function isSpecialCategory(cat){
  // categorías con bloque propio y sin "condición/entrega" ni "marca/modelo"
  return isServiceCategory(cat) || isJobCategory(cat) || isRealEstateCategory(cat) || isPetsCategory(cat);
}

function formatServicePriceString(mode, amountNum){
  const m = String(mode || "a_convenir");
  if(m === "a_convenir") return "A convenir";
  const has = Number.isFinite(amountNum) && amountNum > 0;
  const money = has ? formatARS(amountNum) : "";
  if(m === "desde") return has ? `Desde ${money}` : "Desde $...";
  if(m === "por_hora") return has ? `${money} / hora` : "$... / hora";
  if(m === "por_trabajo") return has ? `${money} / trabajo` : "$... / trabajo";
  return has ? money : "A convenir";
}

function formatJobSalaryString(mode, amountNum){
  const m = String(mode || "a_convenir");
  if(m === "a_convenir") return "A convenir";
  const has = Number.isFinite(amountNum) && amountNum > 0;
  const money = has ? formatARS(amountNum) : "";
  if(m === "mensual") return has ? `${money} / mes` : "$... / mes";
  if(m === "por_hora") return has ? `${money} / hora` : "$... / hora";
  return has ? money : "A convenir";
}

function syncJobSideUI(){
  // Default: "Ofrezco empleo"
  const side = (String(jobSide?.value || "employer").trim() || "employer");
  const isEmployer = (side === "employer");
  const isSeeker = (side === "seeker");

  if(jobEmployerFields) jobEmployerFields.hidden = !isEmployer;
  if(jobSeekerFields) jobSeekerFields.hidden = !isSeeker;

  // Link externo sólo si es empleador + eligió "Link externo"
  const via = String(jobApplyVia?.value || "").trim();
  const showUrl = isEmployer && via === "link";
  if(jobApplyUrlWrap) jobApplyUrlWrap.hidden = !showUrl;
}

function syncJobClassUI(){
  const cls = String(jobClass?.value || "").trim();
  const isOther = (cls === "otros");

  if(jobClassOtherWrap) jobClassOtherWrap.hidden = !isOther;
  if(jobClassOther){
    jobClassOther.required = isOther;
    if(!isOther) jobClassOther.value = "";
  }
}



function syncPriceUIForCategory(){
  const cat = String(pubCategory?.value || "").trim();
  const isSvc = isServiceCategory(cat);
  const isJob = isJobCategory(cat);
  const isRe = isRealEstateCategory(cat);
  const isPet = isPetsCategory(cat);
  const isReg = isRegionalCategory(cat);

  // label del campo precio
  if(pubPriceLabel){
    if(isJob){
      pubPriceLabel.textContent = "Salario";
    }else if(isSvc){
      pubPriceLabel.textContent = "Precio / presupuesto";
    }else if(isPet){
      const pm = String(petDealMode?.value || "adopcion");
      pubPriceLabel.textContent = (pm === "adopcion") ? "Gratis" : "Precio";
    }else{
      pubPriceLabel.textContent = "Precio";
    }
  }

  // consult checkbox: no aplica a servicios/empleo/mascotas (usamos selects)
  if(pubConsultRow) pubConsultRow.hidden = (isSvc || isJob || isPet);

  // condición/entrega: no aplica a servicios/empleo/inmuebles/mascotas
  if(pubCondDeliveryRow) pubCondDeliveryRow.hidden = (isSvc || isJob || isRe || isPet);

  // marca/modelo: no aplica a servicios/empleo/inmuebles/mascotas (aunque haya datos viejos)
  if(pubBrandModelRow){
    if(isSvc || isJob || isRe || isPet){
      pubBrandModelRow.hidden = true;
    }else{
      // dejamos la lógica original por categoría (se re-evalúa en updatePubBrandModelUI)
    }
  }

  // bloques específicos
  if(pubServiceBlock) pubServiceBlock.hidden = !isSvc;
  if(pubJobBlock) pubJobBlock.hidden = !isJob;
  if(isJob) syncJobSideUI();
  if(isJob) syncJobClassUI();
  if(pubRealEstateBlock) pubRealEstateBlock.hidden = !isRe;
  if(pubPetsBlock) pubPetsBlock.hidden = !isPet;
  if(pubRegionalBlock) pubRegionalBlock.hidden = !isReg;

  // comportamiento precio (default)
  if(pubPrice){
    pubPrice.disabled = false;
    pubPrice.placeholder = isJob ? "Ej: 500000" : "Ej: 180000";
  }

  if(isSvc){
    const mode = String(svcPriceMode?.value || "a_convenir");
    const conv = (mode === "a_convenir");
    if(pubPrice){
      pubPrice.disabled = conv;
      if(conv) pubPrice.value = "";
      pubPrice.placeholder = conv ? "No aplica (A convenir)" : "Monto (ARS)";
    }
    if(pubConsult) pubConsult.checked = conv; // mantener consistencia interna
  }else if(isJob){
    const mode = String(jobSalaryMode?.value || "a_convenir");
    const conv = (mode === "a_convenir");
    if(pubPrice){
      pubPrice.disabled = conv;
      if(conv) pubPrice.value = "";
      pubPrice.placeholder = conv ? "No aplica (A convenir)" : "Monto (ARS)";
    }
    if(pubConsult) pubConsult.checked = conv;
  }else if(isPet){
    const pm = String(petDealMode?.value || "adopcion");
    // evitar estados raros heredados de otras categorías
    if(pubConsult) pubConsult.checked = false;

    if(pubPrice){
      if(pm === "adopcion"){
        pubPrice.disabled = true;
        pubPrice.value = "";
        pubPrice.placeholder = "Gratis";
      }else if(pm === "a_convenir"){
        pubPrice.disabled = true;
        pubPrice.value = "";
        pubPrice.placeholder = "A convenir";
      }else{
        // venta
        pubPrice.disabled = false;
        pubPrice.placeholder = "Monto (ARS)";
      }
    }
  }else{
    // producto / inmueble
    if(pubConsult && pubPrice){
      pubPrice.disabled = Boolean(pubConsult.checked);
      if(pubConsult.checked) pubPrice.value = "";
      pubPrice.placeholder = "Ej: 180000";
    }
  }
}

function updatePubBrandModelUI(){
  if(!pubBrandModelRow) return;
  const cat = String(pubCategory?.value || "").trim();
  if(isSpecialCategory(cat)){
    pubBrandModelRow.hidden = true;
    return;
  }
  const hasAny = Boolean(String(pubBrand?.value||"").trim() || String(pubModel?.value||"").trim());
  const show = BRAND_MODEL_CATS.has(cat) || hasAny;
  pubBrandModelRow.hidden = !show;

  if(!show) return;

  // placeholders por categoría
  if(cat === "Vehículos"){
    if(pubBrand) pubBrand.placeholder = "Ej: Honda, Yamaha, Ford";
    if(pubModel) pubModel.placeholder = "Ej: XR 250, FZ, Fiesta";
  }else if(cat === "Tecnología"){
    if(pubBrand) pubBrand.placeholder = "Ej: Apple, Samsung, Lenovo";
    if(pubModel) pubModel.placeholder = "Ej: iPhone 12, A52, ThinkPad";
  }else if(cat === "Regional"){
    if(pubBrand) pubBrand.placeholder = "Ej: Bodega / productor / marca";
    if(pubModel) pubModel.placeholder = "Ej: Variedad / sabor / varietal";
  }else{
    if(pubBrand) pubBrand.placeholder = "Ej: Marca";
    if(pubModel) pubModel.placeholder = "Ej: Modelo";
  }
}

if(pubCategory){
  pubCategory.addEventListener("change", () => {
    updatePubBrandModelUI();
    syncPriceUIForCategory();
  });
}
if(pubBrand){
  pubBrand.addEventListener("input", updatePubBrandModelUI);
}
if(pubModel){
  pubModel.addEventListener("input", updatePubBrandModelUI);
}


// ====== Fotos reales: preview + upload ======
function clearPubFilePreview(){
  if(pubFilePreview){
    pubFilePreview.innerHTML = "";
    pubFilePreview.hidden = true;
  }
  if(pubFiles){
    try{ pubFiles.value = ""; }catch{}
  }
}

function renderPubFilePreview(){
  if(!pubFiles || !pubFilePreview) return;
  const files = Array.from(pubFiles.files || []).slice(0, 3);
  pubFilePreview.innerHTML = "";
  if(!files.length){
    pubFilePreview.hidden = true;
    return;
  }
  for(const f of files){
    const img = document.createElement("img");
    img.alt = "Foto";
    img.loading = "lazy";
    const url = URL.createObjectURL(f);
    img.src = url;
    img.addEventListener("load", () => {
      try{ URL.revokeObjectURL(url); }catch{}
    }, { once:true });
    pubFilePreview.appendChild(img);
  }
  pubFilePreview.hidden = false;
}

if(pubFiles){
  pubFiles.addEventListener("change", () => {
    renderPubFilePreview();
  });
}

function isPlaceholderDataUrl(u){
  const s = String(u||"");
  // nuestros placeholders son SVG generados por makePlaceholder() e incluyen el texto "compras-en-mendoza"
  return s.startsWith("data:image/svg+xml") && s.includes("compras-en-mendoza");
}

function isRealDataUrl(u){
  const s = String(u||"");
  return s.startsWith("data:image/jpeg") || s.startsWith("data:image/png") || s.startsWith("data:image/webp");
}

function fileToOptimizedBlob(file, maxSide=1280, quality=0.82){
  return new Promise((resolve, reject) => {
    try{
      const f = file;
      const img = new Image();
      const url = URL.createObjectURL(f);
      img.onload = () => {
        try{ URL.revokeObjectURL(url); }catch{}
        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        if(!w || !h){
          reject(new Error("Imagen inválida"));
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, cw, ch);
        canvas.toBlob((blob) => {
          if(!blob){
            reject(new Error("No se pudo procesar la imagen"));
            return;
          }
          resolve(blob);
        }, "image/jpeg", quality);
      };
      img.onerror = () => {
        try{ URL.revokeObjectURL(url); }catch{}
        reject(new Error("No se pudo leer la imagen"));
      };
      img.src = url;
    }catch(err){
      reject(err);
    }
  });
}

function blobToDataUrl(blob){
  return new Promise((resolve, reject) => {
    try{
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ""));
      r.onerror = () => reject(new Error("No se pudo leer blob"));
      r.readAsDataURL(blob);
    }catch(err){
      reject(err);
    }
  });
}

// ====== Foto de perfil: upload (Cloudinary) o DataURL (fallback) ======
async function uploadProfilePhoto(file){
  const f = file;
  if(!f) return "";

  // Avatar: más chico que las fotos de publicaciones
  const blob = await fileToOptimizedBlob(f, 512, 0.82);
  const canCloud = Boolean(CLOUDINARY.enabled && CLOUDINARY.cloudName && CLOUDINARY.uploadPreset);

  if(canCloud){
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY.cloudName)}/image/upload`;
    const fd = new FormData();
    fd.append("file", blob, `cem_avatar_${Date.now()}.jpg`);
    fd.append("upload_preset", CLOUDINARY.uploadPreset);

    // Subcarpeta para avatares (no rompe si ya usás folder)
    const baseFolder = String(CLOUDINARY.folder || "").trim();
    const folder = baseFolder ? `${baseFolder}/avatars` : "avatars";
    fd.append("folder", folder);

    const res = await fetch(endpoint, { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if(!res.ok){
      const msg = (data && data.error && data.error.message) ? data.error.message : "Error subiendo la foto.";
      throw new Error(msg);
    }
    return String(data.secure_url || data.url || "").trim();
  }

  // Fallback: DataURL (funciona en modo local y también en Firestore si es liviana)
  return await blobToDataUrl(blob);
}

function previewProfilePhotoFromFile(file){
  try{
    if(!accAvatar || !accAvatarFallback) return;
    if(!file){
      // Reset a estado actual (si ya hay URL en input)
      const url = String(userPhoto?.value || "").trim();
      if(url){
        accAvatar.src = url;
        accAvatar.hidden = false;
        accAvatarFallback.hidden = true;
      }else{
        accAvatar.hidden = true;
        accAvatarFallback.hidden = false;
      }
      return;
    }
    const objUrl = URL.createObjectURL(file);
    accAvatar.src = objUrl;
    accAvatar.hidden = false;
    accAvatarFallback.hidden = true;
    accAvatar.onload = () => { try{ URL.revokeObjectURL(objUrl); }catch{} };
  }catch{}
}

async function uploadListingImages(listingId, files){
  const id = String(listingId || "");
  const fs = Array.from(files || []).slice(0,3);
  if(!fs.length) return [];

  const canCloud = Boolean(CLOUDINARY.enabled && CLOUDINARY.cloudName && CLOUDINARY.uploadPreset);
  const out = [];

  // En modo remoto (Firestore), evitamos dataURLs (son enormes y Firestore las rechaza / se rompe el performance)
  const allowDataUrl = !REMOTE.enabled;

  for(let i=0;i<fs.length;i++){
    const f = fs[i];
    const blob = await fileToOptimizedBlob(f, 1280, 0.82);

    if(canCloud){
      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY.cloudName)}/image/upload`;
      const fd = new FormData();
      fd.append("file", blob, `cem_${id}_${i+1}.jpg`);
      fd.append("upload_preset", CLOUDINARY.uploadPreset);
      if(CLOUDINARY.folder) fd.append("folder", CLOUDINARY.folder);

      // public_id opcional (si lo seteás, Cloudinary lo guarda con nombre estable)
      // const publicId = `${id}_img_${i+1}_${Date.now()}`;
      // fd.append("public_id", publicId);

      const res = await fetch(endpoint, { method: "POST", body: fd });
      const data = await res.json().catch(()=> ({}));
      if(!res.ok){
        const msg = (data && data.error && data.error.message) ? data.error.message : "Error subiendo imágenes.";
        throw new Error(msg);
      }
      const url = data.secure_url || data.url;
      if(url) out.push(url);
    }else if(allowDataUrl){
      // fallback local: DataURL (solo modo localStorage)
      const dataUrl = await blobToDataUrl(blob);
      out.push(dataUrl);
    }else{
      // remoto sin Cloudinary: publicamos sin fotos
      // (mostramos aviso una sola vez)
      if(i===0){
        setMsg(publishMsg, "⚠️ Fotos: Cloudinary no está configurado. Se publicará sin fotos (configurá cloudName y uploadPreset).", false);
      }
      break;
    }
  }
  return out.slice(0,3);
}


if(pubReset){
  pubReset.addEventListener("click", () => {
    clearEditMode();
    try{ clearPublishDraft(); }catch{}
    try{ clearPubFilePreview(); }catch{}
    updatePubBrandModelUI();
    syncPriceUIForCategory();
  });
}

if(publishForm){
  publishForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const title = (pubTitle?.value || "").trim();
    const category = (pubCategory?.value || "").trim();
    const isSvc = isServiceCategory(category);
    const isJob = isJobCategory(category);
    const isRe = isRealEstateCategory(category);
    const isPet = isPetsCategory(category);
    const isReg = isRegionalCategory(category);

    // monto (ARS) si aplica
    const amountNum = parseMoneyInput(pubPrice?.value);

    // Precio / salario final (string)
    let consult = Boolean(pubConsult?.checked);
    let price = "";

    if(isSvc){
      const mode = String(svcPriceMode?.value || "a_convenir");
      consult = (mode === "a_convenir");
      price = formatServicePriceString(mode, amountNum);
    }else if(isJob){
      const mode = String(jobSalaryMode?.value || "a_convenir");
      consult = (mode === "a_convenir");
      price = formatJobSalaryString(mode, amountNum);
    }else if(isPet){
      const pm = String(petDealMode?.value || "adopcion");
      if(pm === "adopcion"){
        consult = false;
        price = "Gratis";
      }else if(pm === "a_convenir"){
        consult = true;
        price = "A convenir";
      }else{
        // venta
        consult = false;
        price = (Number.isFinite(amountNum) ? formatARS(amountNum) : "");
      }
    }else{
      consult = Boolean(pubConsult?.checked);
      price = consult ? "Consultar" : (Number.isFinite(amountNum) ? formatARS(amountNum) : "");
    }

    const desc = (pubDesc?.value || "").trim();

    // 1-3 fotos: URLs + archivos (se priorizan archivos)
    const img1 = (pubImg?.value || "").trim();
    const img2 = (pubImg2?.value || "").trim();
    const img3 = (pubImg3?.value || "").trim();
    const urlListRaw = [img1, img2, img3].filter(Boolean);
    const urlSeen = new Set();
    const urlImages = urlListRaw.filter((u) => {
      if(urlSeen.has(u)) return false;
      urlSeen.add(u);
      return true;
    }).slice(0,3);

    const fileList = Array.from(pubFiles?.files || []).slice(0,3);

    // Campos tipo marketplace
    let condition = String(pubCondition?.value || "").trim().toLowerCase();
    let delivery = String(pubDelivery?.value || "").trim().toLowerCase();
    let brand = String(pubBrand?.value || "").trim();
    let model = String(pubModel?.value || "").trim();

    // estas categorías no usan condición/entrega ni marca/modelo
    if(isSvc || isJob || isRe || isPet){
      condition = "";
      delivery = "";
      brand = "";
      model = "";
    }

    const svcModeVal = String(svcPriceMode?.value || "a_convenir");
    const jobModeVal = String(jobSalaryMode?.value || "a_convenir");
    const petModeVal = String(petDealMode?.value || "adopcion");
    const needsAmount = (isSvc && svcModeVal !== "a_convenir") || (isJob && jobModeVal !== "a_convenir") || (isPet && petModeVal === "venta") || (!isSvc && !isJob && !isPet && !consult);

    if(!title || !category || (needsAmount && !Number.isFinite(amountNum))){
      setMsg(publishMsg, "Completá título, categoría y precio/salario (o elegí “A convenir”).", true);
      return;
    }

    const dept = (pubDept?.value || "").trim();
    const locality = (pubLocality?.value || "").trim();
    const zone = (pubZone?.value || "").trim();

    // Campos específicos según categoría
    const service = isSvc ? {
      type: String(svcType?.value || "").trim(),
      coverage: String(svcCoverage?.value || "").trim(),
      modality: String(svcMode?.value || "").trim(),
      availability: String(svcAvailability?.value || "").trim(),
      priceMode: String(svcModeVal || "a_convenir"),
      budgetAmount: Number.isFinite(amountNum) ? amountNum : null,
      eta: String(svcEta?.value || "").trim(),
      includes: String(svcIncludes?.value || "").trim(),
      warranty: String(svcWarranty?.value || "").trim(),
      experience: String(svcExperience?.value || "").trim(),
    } : null;

    const job = isJob ? {
      side: (String(jobSide?.value || "employer").trim() || "employer"),
      role: String(jobRole?.value || "").trim(),
      classification: String(jobClass?.value || "").trim(),
      classificationOther: (String(jobClass?.value || "").trim() === "otros") ? String(jobClassOther?.value || "").trim() : "",

      company: ((String(jobSide?.value || "employer").trim() || "employer") === "employer") ? String(jobCompany?.value || "").trim() : "",
      applyVia: ((String(jobSide?.value || "employer").trim() || "employer") === "employer") ? String(jobApplyVia?.value || "").trim() : "",
      applyUrl: (((String(jobSide?.value || "employer").trim() || "employer") === "employer") && (String(jobApplyVia?.value || "").trim() === "link")) ? String(jobApplyUrl?.value || "").trim() : "",
      requirements: ((String(jobSide?.value || "employer").trim() || "employer") === "employer") ? String(jobRequirements?.value || "").trim() : "",
      cvUrl: ((String(jobSide?.value || "employer").trim() || "employer") === "seeker") ? String(jobCvUrl?.value || "").trim() : "",

      type: String(jobType?.value || "").trim(),
      modality: String(jobMode?.value || "").trim(),
      availability: String(jobAvailability?.value || "").trim(),
      experience: String(jobExperience?.value || "").trim(),
      salaryMode: String(jobModeVal || "a_convenir"),
      salaryAmount: Number.isFinite(amountNum) ? amountNum : null,
    } : null;

    const realEstate = isRe ? {
      type: String(reType?.value || "").trim(),
      operation: String(reOperation?.value || "").trim(),
      rooms: (reRooms?.value != null && String(reRooms.value).trim() !== "") ? Number(reRooms.value) : null,
      bedrooms: (reBedrooms?.value != null && String(reBedrooms.value).trim() !== "") ? Number(reBedrooms.value) : null,
      bathrooms: (reBathrooms?.value != null && String(reBathrooms.value).trim() !== "") ? Number(reBathrooms.value) : null,
      garage: String(reGarage?.value || "").trim(),
      coveredM2: (reCoveredM2?.value != null && String(reCoveredM2.value).trim() !== "") ? Number(reCoveredM2.value) : null,
      totalM2: (reTotalM2?.value != null && String(reTotalM2.value).trim() !== "") ? Number(reTotalM2.value) : null,
      furnished: String(reFurnished?.value || "").trim(),
      expenses: (reExpenses?.value != null && String(reExpenses.value).trim() !== "") ? Number(reExpenses.value) : null,
      credit: String(reCredit?.value || "").trim(),
      ageYears: (reAgeYears?.value != null && String(reAgeYears.value).trim() !== "") ? Number(reAgeYears.value) : null,
    } : null;

    const pet = isPet ? {
      species: String(petSpecies?.value || "").trim(),
      dealMode: String(petDealMode?.value || "adopcion").trim(),
      breed: String(petBreed?.value || "").trim(),
      age: String(petAge?.value || "").trim(),
      sex: String(petSex?.value || "").trim(),
      size: String(petSize?.value || "").trim(),
      vaccinated: String(petVaccinated?.value || "").trim(),
      neutered: String(petNeutered?.value || "").trim(),
      dewormed: String(petDewormed?.value || "").trim(),
      color: String(petColor?.value || "").trim(),
    } : null;

    const regional = isReg ? {
      type: String(regType?.value || "").trim(),
      origin: String(regOrigin?.value || "").trim(),
      presentation: String(regPresentation?.value || "").trim(),
      process: String(regProcess?.value || "").trim(),
      storage: String(regStorage?.value || "").trim(),
      expiry: String(regExpiry?.value || "").trim(),
    } : null;

    const editId = (pubId?.value || "").trim();

    let uploadedImages = [];
    try{
      if(fileList.length){
        // En modo backend + login, se suben a Firebase Storage. Si no, se guardan local como DataURL.
        const targetId = editId || (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(16).slice(2)}`);
        // guardamos este id temporal para usarlo más adelante si es creación
        var __pendingNewId = editId ? null : targetId;
        uploadedImages = await uploadListingImages(targetId, fileList);
      }
    }catch(err){
      console.warn("[Fotos] upload error:", err);
      setMsg(publishMsg, "No se pudieron procesar las fotos. Probá con imágenes más livianas.", true);
      return;
    }

    // === Editar existente ===
    if(editId){
      const mineNow = loadUserListings();
      const existing = mineNow.find(x => String(x.id) === String(editId));
      if(!existing){
        setMsg(publishMsg, "No se encontró esta publicación para editar.", true);
        return;
      }

      // Si no se cargan fotos nuevas, mantenemos las previas
      const prevRaw = [];
      const exImg = String(existing?.img || "").trim();
      if(exImg && !isPlaceholderDataUrl(exImg)) prevRaw.push(exImg);
      if(Array.isArray(existing?.images)){
        for(const v of existing.images){
          const s = String(v || "").trim();
          if(s && !isPlaceholderDataUrl(s)) prevRaw.push(s);
        }
      }
      const prevSeen = new Set();
      const prevImages = prevRaw.filter((u) => {
        if(prevSeen.has(u)) return false;
        prevSeen.add(u);
        return true;
      }).slice(0,3);

      const provided = (uploadedImages.length || urlImages.length);
      const candidate = provided ? [...uploadedImages, ...urlImages] : [];
      const nextImages = candidate.length ? candidate.slice(0,3) : prevImages;
      const cover = nextImages[0] || existing.img || makePlaceholder(title, category);

      const updated = updateMyListing(editId, {
        title,
        category,
        tag: category,
        price,
        description: desc,
        img: cover,
        images: nextImages,
        condition,
        delivery,
        brand,
        model,
        locationDept: dept,
        locationLocality: locality,
        locationZone: zone,
        service,
        job,
        realEstate,
        pet,
        regional,
      });

      clearEditMode();

      // Reset UI
      try{ clearPublishDraft(); }catch{}

      publishForm.reset();
      try{ clearPubFilePreview(); }catch{}
      if(pubPrice) pubPrice.disabled = false;
      updatePubBrandModelUI();

      setMsg(publishMsg, "✅ Cambios guardados.", false);

      // Refrescar
      applyAll();
      renderMyListings();
      renderFavorites();

      // Ir a mis publicaciones
      location.hash = "#/mis-publicaciones";
      return;
    }

    // === Crear nuevo ===
    // Honeypot (si está lleno, probablemente es bot)
    const hp = publishHoneypotValue();
    if(hp){
      setMsg(publishMsg, "No se pudo publicar.", true);
      return;
    }

    // Anti-spam extra: límite por hora
    const hr = checkPublishHourlyLimit();
    if(!hr.ok){
      setMsg(publishMsg, `Límite anti-spam: demasiadas publicaciones por hora. Esperá ${hr.waitMin} min y probá de nuevo.`, true);
      return;
    }

    // Anti-spam: 1 publicación nueva por minuto
    const rl = checkPublishRateLimit();
    if(!rl.ok){
      setMsg(publishMsg, `Limite anti-spam: solo 1 publicacion por minuto. Espera ${rl.waitSec}s y proba de nuevo.`, true);
      return;
    }

    const dup = checkPublishDuplicate(title, category, amountNum);
    if(!dup.ok){
      setMsg(publishMsg, "Parece que ya publicaste algo igual hace unos minutos. Esperá un poco y volvé a intentar.", true);
      return;
    }

    const combined = [...uploadedImages, ...urlImages].slice(0,3);
    const cover = combined[0] || makePlaceholder(title, category);
    const item = {
      id: (__pendingNewId || (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(16).slice(2)}`)),
      title,
      category,
      tag: category,
      price,
      description: desc,
      img: cover,
      images: combined,
      condition,
      delivery,
      brand,
      model,
      createdAt: new Date().toISOString(),
      createdAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
      updatedAtMs: Date.now(),
      status: "active",
      moderationStatus: "pending",
      locationDept: dept,
      locationLocality: locality,
      locationZone: zone,
      service,
      job,
      realEstate,
      pet,
      regional,
      ownerKey: REMOTE.ownerKey || getOwnerKey(),
      ownerUid: currentUserUid(),
      seller: loadUser() || null,
    };

    const mine = loadUserListings();
    mine.unshift(item);
    saveUserListings(mine);

    // Sync público (si Firestore está configurado)
    remoteUpsertListing(item).catch((e) => { console.warn("[Firestore] upsert error:", e); cemToast("⚠️ No se pudo publicar online. Revisá Firestore (rules/login)."); });

    // Reset UI
    try{ clearPublishDraft(); }catch{}

    publishForm.reset();
    try{ clearPubFilePreview(); }catch{}
    clearEditMode();
    if(pubPrice) pubPrice.disabled = false;
    updatePubBrandModelUI();
    setMsg(publishMsg, "✅ Publicación creada (pendiente de revisión). Podés publicarla desde “Mis publicaciones”.", false);

    // Refrescar
    applyAll();
    renderMyListings();

    // Ir a mis publicaciones
    location.hash = "#/mis-publicaciones";
  });
}

// ====== Login demo ======
function loadUser(){
  const key = userScopedKey(LS.user);
  return loadJSON(key, null);
}
function saveUser(user){
  const key = userScopedKey(LS.user);
  saveJSON(key, user);
}
function clearUser(){
  const key = userScopedKey(LS.user);
  localStorage.removeItem(key);
}


// ====== Perfil (Mi cuenta) — local + Firestore (multi-dispositivo) ======
const PROFILE_META_DOC = "profile";

function normalizeProfile(p){
  try{
    if(!p || typeof p !== "object") return null;
    const out = {
      name: String(p.name || "").trim(),
      contact: String(p.contact || "").trim(),
      hours: String(p.hours || "").trim(),
      dept: String(p.dept || "").trim(),
      locality: String(p.locality || "").trim(),
      zone: String(p.zone || "").trim(),
      photoUrl: String(p.photoUrl || "").trim(),
      updatedAt: String(p.updatedAt || ""),
      updatedAtMs: Number(p.updatedAtMs || 0),
    };
    // normalizar: si no hay datos, devolver null
    if(!out.name && !out.contact && !out.hours && !out.dept && !out.locality && !out.zone && !out.photoUrl) return null;
    if(!Number.isFinite(out.updatedAtMs)) out.updatedAtMs = 0;
    return out;
  }catch{
    return null;
  }
}

function profileUseFirestore(){
  return Boolean(REMOTE?.enabled && REMOTE?.firestore && currentUserUid());
}

function profileRef(){
  const uid = currentUserUid();
  if(!uid || !REMOTE?.firestore) return null;
  return REMOTE.firestore.collection("users").doc(String(uid)).collection("meta").doc(PROFILE_META_DOC);
}

async function profileLoadRemote(){
  try{
    if(!profileUseFirestore()) return null;
    const ref = profileRef();
    if(!ref) return null;
    const snap = await ref.get();
    if(!snap.exists) return null;
    const d = snap.data() || {};
    return normalizeProfile(d);
  }catch(err){
    console.warn("[Perfil] no se pudo leer (Firestore):", err);
    return null;
  }
}

async function profileSaveRemote(profile){
  try{
    if(!profileUseFirestore()) return false;
    const ref = profileRef();
    if(!ref) return false;
    const clean = normalizeProfile(profile) || { ...profile };
    await ref.set(clean, { merge: true });
    return true;
  }catch(err){
    console.warn("[Perfil] no se pudo guardar (Firestore):", err);
    return false;
  }
}

// Traer perfil remoto cuando estás logueado (no anónimo) y refrescar UI
async function maybeSyncProfileFromRemote(){
  try{
    if(!profileUseFirestore()) return false;

    // Si es anónimo, igual puede usar perfil local; no forzamos.
    if(AUTH?.user?.isAnonymous) return false;

    const remote = await profileLoadRemote();
    if(!remote) return false;

    const local = normalizeProfile(loadUser()) || { updatedAtMs: 0 };
    const localMs = Number(local.updatedAtMs || 0);
    const remoteMs = Number(remote.updatedAtMs || 0);

    // Remoto gana si es más nuevo, o si local está vacío
    const takeRemote = (!local || !normalizeProfile(local)) || (remoteMs >= localMs);
    if(takeRemote){
      saveUser(remote);
      updateUserUI();
    }
    return true;
  }catch{
    return false;
  }
}

function updateAccountDashboard(){
  try{
    if(accMyCount){
      const mine = allListings().filter(it => isOwnedByMe(it));
      accMyCount.textContent = String(mine.length);
    }
    if(accFavCount){
      accFavCount.textContent = String(loadFavorites().size);
    }
    if(accNotifCount){
      accNotifCount.textContent = String(notifUnreadCount());
    }
    if(accAdminLink){
      const u = AUTH?.user;
      const canSeeGate = Boolean(u && !u.isAnonymous);
      const show = isAdminUser() || canSeeGate;
      accAdminLink.hidden = !show;
    }
  }catch{}
}


function renderAccountHistory(){
  try{
    if(!accountHistoryList || !accountHistoryEmpty) return;

    const hist = loadHistory();
    if(!hist || hist.length === 0){
      accountHistoryList.innerHTML = "";
      accountHistoryEmpty.hidden = false;
      return;
    }

    accountHistoryEmpty.hidden = true;

    const limit = 25;
    const slice = hist.slice(0, limit);

    const all = allListings();
    const map = new Map(all.map(it => [String(it.id), it]));

    accountHistoryList.innerHTML = slice.map(h => {
      const id = String(h?.id || "");
      const it = map.get(id) || null;

      const title = escapeHTML(it?.title || "Publicación");
      const cat = String(it?.category || "").trim();
      const price = String(it?.price || "").trim();
      const ago = (h?.ts && Number.isFinite(Number(h.ts))) ? timeAgo(new Date(Number(h.ts)).toISOString()) : "";

      const bits = [cat, price, ago].filter(Boolean).join(" · ");

      return `
        <div class="histItem">
          <a class="histTitle" href="#/p/${encodeURIComponent(id)}">${title}</a>
          <div class="muted histMeta">${escapeHTML(bits)}</div>
        </div>
      `;
    }).join("");
  }catch(err){
    console.warn("[Cuenta] renderAccountHistory error:", err);
  }
}



function applyPublishDefaultsFromUser(){
  try{
    if(isEditMode()) return;
    const u = normalizeProfile(loadUser());
    if(!u) return;

    if(pubDept && !String(pubDept.value || "").trim() && u.dept) pubDept.value = u.dept;
    if(pubLocality && !String(pubLocality.value || "").trim() && u.locality) pubLocality.value = u.locality;
    if(pubZone && !String(pubZone.value || "").trim() && u.zone) pubZone.value = u.zone;
  }catch{}
}

// Cuando actualizás “Mi cuenta”, reflejamos esos datos en tus publicaciones (seller),
// así el detalle muestra los horarios/nombre actualizados.
function syncSellerDataAcrossMyListings(user){
  try{
    if(!user || (!user.name && !user.contact && !user.hours)) return;
    const mine = loadUserListings();
    if(!Array.isArray(mine) || mine.length === 0) return;

    let changed = false;
    for(let i=0;i<mine.length;i++){
      const it = mine[i];
      if(!it) continue;

      const prev = it.seller || {};
      const nextSeller = {
        ...prev,
        name: user.name ?? prev.name,
        contact: user.contact ?? prev.contact,
        hours: user.hours ?? prev.hours,
        photoUrl: user.photoUrl ?? prev.photoUrl,
      };

      // evitar writes si no cambia nada
      if(prev.name === nextSeller.name && prev.contact === nextSeller.contact && prev.hours === nextSeller.hours && prev.photoUrl === nextSeller.photoUrl) continue;

      mine[i] = {
        ...it,
        seller: nextSeller,
        sellerName: nextSeller.name || it.sellerName,
        sellerContact: nextSeller.contact || it.sellerContact,
        sellerHours: nextSeller.hours || it.sellerHours,
        sellerPhoto: nextSeller.photoUrl || it.sellerPhoto,
        updatedAt: new Date().toISOString(),
        updatedAtMs: Date.now(),
      };
      changed = true;

      // Sync público (si está habilitado)
      remoteUpsertListing(mine[i]).catch(() => {});
    }

    if(changed) saveUserListings(mine);
  }catch{}
}

function updateUserUI(){

  const uRaw = loadUser();
  const u = (normalizeProfile(uRaw) || (uRaw && typeof uRaw === "object" ? uRaw : null)) || {};
  const authLabel = (AUTH?.user?.displayName || AUTH?.user?.email || "").trim();

  if(sheetSub){
    sheetSub.textContent = u?.name ? `Hola, ${u.name}` : (authLabel ? `Hola, ${authLabel}` : "Accesos rápidos");
  }

  if(userName) userName.value = String(u?.name || "");
  if(userContact) userContact.value = String(u?.contact || "");
  if(userHours) userHours.value = String(u?.hours || "");

  if(userDept) userDept.value = String(u?.dept || "");
  if(userLocality) userLocality.value = String(u?.locality || "");
  if(userZone) userZone.value = String(u?.zone || "");
  if(userPhoto) userPhoto.value = String(u?.photoUrl || "");
  if(userPhotoFile){ try{ userPhotoFile.value = ""; }catch{} }

  // Avatar (foto): usa la del perfil o la de Google si está conectada
  try{
    const authPhoto = (!AUTH?.user?.isAnonymous) ? String(AUTH?.user?.photoURL || "").trim() : "";
    const photo = String(u?.photoUrl || "").trim() || authPhoto;
    if(accAvatar){
      if(photo){
        accAvatar.src = photo;
        accAvatar.hidden = false;
        if(accAvatarFallback) accAvatarFallback.hidden = true;
      }else{
        accAvatar.hidden = true;
        if(accAvatarFallback) accAvatarFallback.hidden = false;
      }
    }
  }catch{}

  try{ if(histSyncBadge) histSyncBadge.hidden = !historyUseFirestore(); }catch{}

  try{ updateNotifBadge(); }catch{}
  try{ updateAccountDashboard(); }catch{}

}

// Mi cuenta: foto de perfil desde archivo
if(userPhotoFile){
  userPhotoFile.addEventListener("change", () => {
    try{
      const f = userPhotoFile.files && userPhotoFile.files[0] ? userPhotoFile.files[0] : null;
      previewProfilePhotoFromFile(f);
    }catch{}
  });
}

if(clearUserPhotoBtn){
  clearUserPhotoBtn.addEventListener("click", () => {
    try{
      if(userPhotoFile){ try{ userPhotoFile.value = ""; }catch{} }
      if(userPhoto) userPhoto.value = "";
      previewProfilePhotoFromFile(null);
      setMsg(loginMsg, "✅ Foto quitada. Guardá para aplicar.", false);
    }catch{}
  });
}


if(googleLoginBtn){
  googleLoginBtn.addEventListener("click", async () => {
    try{
      if(!FIREBASE_CONFIG){
        setAuthMsg("Inicio de sesión con Google no disponible en este momento.", true);
        return;
      }
      if(!AUTH.enabled || !AUTH.auth){
        setAuthMsg("Inicio de sesión con Google no disponible.", true);
        return;
      }
      const provider = new firebase.auth.GoogleAuthProvider();
      await AUTH.auth.signInWithPopup(provider);
      setAuthMsg("✅ Sesión iniciada.", false);
    }catch(err){
      console.warn("[Auth] login error:", err);
      const code = firebaseErrCode(err);
      if(code === "auth/unauthorized-domain"){
        setAuthMsg("No se pudo iniciar sesión en este sitio. Probá de nuevo más tarde.", true);
      }else if(code === "auth/popup-blocked"){
        setAuthMsg("⚠️ El navegador bloqueó el popup. Permití popups para este sitio y reintentá.", true);
      }else if(code === "auth/popup-closed-by-user"){
        setAuthMsg("⚠️ Cerraste la ventana de Google antes de terminar. Reintentá.", true);
      }else{
        setAuthMsg("No se pudo iniciar sesión. Probá de nuevo.", true);
      }
    }
  });
}

// Mi cuenta: helpers de botones (Google / UID)
if(prefillFromGoogleBtn){
  prefillFromGoogleBtn.addEventListener("click", () => {
    try{
      const u = AUTH?.user;
      if(!u || u.isAnonymous){
        cemToast("Conectá Google para usar esta opción.");
        return;
      }
      const dn = String(u.displayName || "").trim();
      const mail = String(u.email || "").trim();

      if(userName && !String(userName.value||"").trim() && dn) userName.value = dn;
      if(userContact && !String(userContact.value||"").trim() && mail) userContact.value = mail;
      const ph = String(u.photoURL || "").trim();
      if(userPhoto && !String(userPhoto.value||"").trim() && ph) userPhoto.value = ph;

      cemToast("✅ Datos cargados (no se guarda hasta que aprietes Guardar).");
    }catch{}
  });
}

if(copyUidBtn){
  copyUidBtn.addEventListener("click", () => {
    try{
      const uid = currentUserUid();
      if(!uid){ cemToast("No hay UID."); return; }
      copyToClipboard(uid);
    }catch{}
  });
}

if(loginForm){
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = (userName?.value || "").trim();
    const contact = (userContact?.value || "").trim();
    const hours = (userHours?.value || "").trim();

    const dept = (userDept?.value || "").trim();
    const locality = (userLocality?.value || "").trim();
    const zone = (userZone?.value || "").trim();
    let photoUrl = (userPhoto?.value || "").trim();

    if(!name || !contact){
      setMsg(loginMsg, "Completá nombre y contacto.", true);
      return;
    }

    // Si eligió un archivo, subimos/optimizamos y reemplazamos photoUrl
    try{
      const f = (userPhotoFile && userPhotoFile.files && userPhotoFile.files[0]) ? userPhotoFile.files[0] : null;
      if(f){
        setMsg(loginMsg, "⏳ Procesando foto...", false);
        const up = await uploadProfilePhoto(f);
        if(up){
          photoUrl = up;
          if(userPhoto) userPhoto.value = up;
        }
        try{ userPhotoFile.value = ""; }catch{}
      }
    }catch(err){
      console.warn("[Perfil] foto upload error:", err);
      // No bloqueamos el guardado del resto del perfil
      cemToast("⚠️ No se pudo subir la foto. Se guardó el resto del perfil.");
      try{ userPhotoFile.value = ""; }catch{}
    }

    const u = {
      name, contact, hours,
      dept, locality, zone,
      photoUrl,
      updatedAt: new Date().toISOString(),
      updatedAtMs: Date.now(),
    };

    saveUser(u);
    syncSellerDataAcrossMyListings(u);

    // Si estás logueado con Google, guardamos también en Firestore (multi-dispositivo)
    try{
      if(profileUseFirestore() && !(AUTH?.user?.isAnonymous)){
        profileSaveRemote(u).then((ok) => {
          if(ok) cemToast("✅ Perfil sincronizado.");
        }).catch(()=>{});
      }
    }catch{}

    setMsg(loginMsg, "✅ Guardado.", false);
    updateUserUI();
  });
}
if(logoutBtn){
  logoutBtn.addEventListener("click", async () => {
    // Si hay login real, cerramos sesión. Si no, limpiamos el perfil local.
    try{
      if(AUTH?.enabled && AUTH?.auth && currentUserUid()){
        await AUTH.auth.signOut();
      }
    }catch{}
    clearUser();
    if(userName) userName.value = "";
    if(userContact) userContact.value = "";
    if(userHours) userHours.value = "";
    if(userDept) userDept.value = "";
    if(userLocality) userLocality.value = "";
    if(userZone) userZone.value = "";
    if(userPhoto) userPhoto.value = "";
    if(userPhotoFile){ try{ userPhotoFile.value = ""; }catch{} }
    setMsg(loginMsg, "Sesión cerrada.", false);
    updateUserUI();
  });
}


// Mi cuenta: opciones (limpieza)
function setAccountToolsMsg(text, isError=false){
  if(!accountToolsMsg) return;
  accountToolsMsg.textContent = String(text || "");
  accountToolsMsg.classList.toggle("error", Boolean(isError));
}

if(clearHistoryBtn){
  clearHistoryBtn.addEventListener("click", () => {
    try{
      if(!confirm("¿Borrar tu historial de vistos?")) return;
      saveHistory([]);
      setAccountToolsMsg("✅ Historial borrado.", false);
      updateAccountDashboard();
      try{ renderAccountHistory(); }catch{}
    }catch{
      setAccountToolsMsg("⚠️ No se pudo borrar el historial.", true);
    }
  });
}
if(clearFavoritesBtn){
  clearFavoritesBtn.addEventListener("click", () => {
    try{
      if(!confirm("¿Vaciar favoritos?")) return;
      saveFavorites(new Set());
      setAccountToolsMsg("✅ Favoritos vaciados.", false);
      updateAccountDashboard();
      try{ renderFavorites(); }catch{}
    }catch{
      setAccountToolsMsg("⚠️ No se pudieron vaciar los favoritos.", true);
    }
  });
}
if(clearDraftBtn){
  clearDraftBtn.addEventListener("click", () => {
    try{
      if(!confirm("¿Borrar el borrador de publicación?")) return;
      localStorage.removeItem(publishDraftKey());
      setAccountToolsMsg("✅ Borrador borrado.", false);
    }catch{
      setAccountToolsMsg("⚠️ No se pudo borrar el borrador.", true);
    }
  });
}

// ====== Ads ======
function renderAd(){
  if(!adLink || !adImg || !adFallback) return;

  // Config simple (cambialo cuando tengas sponsor real)
  const ad = {
    href: "#/cuenta",
    img: "", // si querés una imagen real: poné URL acá
    text: "Tu negocio acá — escribinos para pautar",
  };

  adLink.href = ad.href || "#/";
  if(ad.img){
    adImg.src = ad.img;
    adImg.hidden = false;
    adFallback.hidden = true;
  }else{
    adImg.hidden = true;
    adFallback.hidden = false;
    adFallback.textContent = ad.text || "Tu banner acá";
  }
}

// ====== Router (menú funciona) ======
const menuBtn = document.getElementById("menuBtn");
const sheet = document.getElementById("sheet");
const sheetBackdrop = document.getElementById("sheetBackdrop");
const sheetClose = document.getElementById("sheetClose");
const sheetNav = document.getElementById("sheetNav");

function openSheet(){
  if(!sheet || !sheetBackdrop) return;
  sheet.classList.add("open");
  sheet.setAttribute("aria-hidden","false");
  sheetBackdrop.hidden = false;
}
function closeSheet(){
  if(!sheet || !sheetBackdrop) return;
  sheet.classList.remove("open");
  sheet.setAttribute("aria-hidden","true");
  sheetBackdrop.hidden = true;
}

if(menuBtn) menuBtn.addEventListener("click", openSheet);
if(sheetClose) sheetClose.addEventListener("click", closeSheet);
if(sheetBackdrop) sheetBackdrop.addEventListener("click", closeSheet);
if(sheetNav) sheetNav.addEventListener("click", (e) => {
  try{
    const a = e.target && e.target.closest ? e.target.closest("a") : null;
    if(a) closeSheet();
  }catch{}
});

// Notificaciones: acciones
if(notifMarkAllReadBtn){
  notifMarkAllReadBtn.addEventListener("click", () => {
    markAllNotifsRead();
    updateNotifBadge();
    renderNotifications();
    cemToast("✅ Notificaciones marcadas como leídas");
  });
}
if(notifClearBtn){
  notifClearBtn.addEventListener("click", () => {
    if(confirm("¿Borrar todas las notificaciones?")){
      clearNotifs();
      updateNotifBadge();
      renderNotifications();
      cemToast("🗑️ Notificaciones borradas");
    }
  });
}
if(notifRefreshBtn){
  notifRefreshBtn.addEventListener("click", () => {
    try{ notifProcessViews(); }catch{}
    renderNotifications();
    cemToast("↻ Actualizado");
  });
}

// Mostrar vista por hash
let pendingOpenId = null;
let pendingDeepLinkId = null;

function getRoute(){
  pendingOpenId = null;
  const raw = (location.hash || "").replace(/^#/, "");

  // Soporte extra: también aceptar ?p=<id> (por si alguna app recorta el hash)
  try{
    const params = new URLSearchParams(location.search || "");
    const pid = params.get("p") || params.get("id");
    if(pid && !raw){
      pendingOpenId = String(pid);
      pendingDeepLinkId = String(pid);
      return "/";
    }
  }catch{}


  // Ruta compartible: #/p/<id> abre el detalle
  if(raw.startsWith("/p/")){
    const id = raw.slice(3);
    pendingOpenId = id ? decodeURIComponent(id) : null;
    pendingDeepLinkId = pendingOpenId;
    return "/";
  }

  if(!raw || raw === "/") return "/";
  if(raw.startsWith("/")) return raw;
  if(raw.startsWith("#/")) return raw.slice(1);
  return "/";
}

function showRoute(route){
  try{ closeSheet(); }catch{}
  try{ closeAuthPrompt(false); }catch{}
  // fallback
  if(!views[route]) route = "/";

  Object.values(views).forEach(v => v?.classList.remove("active"));
  views[route]?.classList.add("active");

  // cerrar overlays
  closeSheet();
  closeModal();

  // vistas con renders específicos
  if(route === "/") applyAll();
  if(route === "/favoritos") renderFavorites();
  if(route === "/mis-publicaciones") renderMyListings();
  if(route === "/notificaciones") { try{ notifProcessViews(); }catch{} renderNotifications(); }
  if(route === "/cuenta") { updateUserUI(); try{ updateAuthUI(); }catch{} try{ maybeSyncProfileFromRemote().catch(()=>{}); }catch{} try{ maybeSyncFavoritesFromRemote().catch(()=>{}); }catch{} try{ maybeSyncHistoryFromRemote().catch(()=>{}); }catch{} try{ updateAccountDashboard(); }catch{} try{ renderAccountHistory(); }catch{} }
  if(route === "/admin") { try{ renderAdmin(); }catch{} }
  if(route === "/publicar") { try{ updatePubBrandModelUI(); }catch{} try{ syncPriceUIForCategory(); }catch{} try{ ensurePublishHoneypotOnce(); }catch{} try{ attachPublishDraftAutosaveOnce(); }catch{} try{ restorePublishDraftIfAny(); }catch{} try{ applyPublishDefaultsFromUser(); }catch{} }


  window.scrollTo({ top: 0, behavior: "auto" });

  if(pendingOpenId){
    pendingDeepLinkId = pendingOpenId;
    pendingOpenId = null;
    setTimeout(() => { tryOpenPendingDetail(); }, 0);
  }
}



function tryOpenPendingDetail(){
  if(!pendingDeepLinkId) return false;

  // Si ya está abierto, no lo re-abras
  if(currentDetailItem && String(currentDetailItem.id) === String(pendingDeepLinkId)){
    pendingDeepLinkId = null;
    return true;
  }

  const ok = openDetail(pendingDeepLinkId);
  if(ok) pendingDeepLinkId = null;
  return ok;
}
// ====== Admin panel logic ======
const ADMIN_STATE = {
  tab: "listings",
  listings: [],
  reports: [],
  loading: false,
  unsubListings: null,
  unsubReports: null,
};

function adminSetMsg(text, isError=false){
  if(!adminGateMsg) return;
  adminGateMsg.textContent = String(text||"");
  adminGateMsg.classList.toggle("error", Boolean(isError));
}

async function copyToClipboard(text){
  try{
    await navigator.clipboard.writeText(String(text||""));
    cemToast("✅ Copiado");
    return true;
  }catch{
    try{
      const ta = document.createElement("textarea");
      ta.value = String(text||"");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      cemToast("✅ Copiado");
      return true;
    }catch{
      cemToast("⚠️ No se pudo copiar");
      return false;
    }
  }
}

function adminEnrollThisDevice(){
  const u = AUTH?.user;
  if(!u){
    adminSetMsg("Primero iniciá sesión con Google en Mi cuenta.", true);
    return;
  }
  const uid = u?.uid ? String(u.uid) : "";
  const email = normalizeEmail(u?.email);
  if(!uid && !email){
    adminSetMsg("No se pudo leer tu UID/email. Probá iniciar sesión con Google (no anónimo).", true);
    return;
  }
  const uids = getAdminUids();
  const emails = getAdminEmails();
  if(uid && !uids.includes(uid)) uids.push(uid);
  if(email && !emails.includes(email)) emails.push(email);
  saveJSON(ADMIN_CFG.uidsKey, uids);
  saveJSON(ADMIN_CFG.emailsKey, emails);
  adminSetMsg("✅ Listo: este usuario quedó como admin EN ESTE DISPOSITIVO. (Acordate: la seguridad real la dan las reglas de Firestore).", false);
  updateAdminLinkVisibility();
  renderAdmin();
}

function adminUpdateIdentityLabels(){
  try{
    const u = AUTH?.user;
    const uid = u?.uid ? String(u.uid) : "-";
    const email = normalizeEmail(u?.email) || "-";
    if(adminUidLabel) adminUidLabel.textContent = uid;
    if(adminEmailLabel) adminEmailLabel.textContent = email;
  }catch{}
}

function adminStopStreams(){
  try{ ADMIN_STATE.unsubListings?.(); }catch{}
  try{ ADMIN_STATE.unsubReports?.(); }catch{}
  ADMIN_STATE.unsubListings = null;
  ADMIN_STATE.unsubReports = null;
}

function adminStartStreams(){
  if(!isAdminUser()) return;
  if(!REMOTE.enabled || !REMOTE.firestore) return;

  // Listings: usamos snapshot para que se vea en vivo
  if(!ADMIN_STATE.unsubListings){
    try{
      ADMIN_STATE.unsubListings = REMOTE.firestore
        .collection("listings")
        .orderBy("createdAtMs","desc")
        .limit(250)
        .onSnapshot((snap)=>{
          const arr=[];
          snap.forEach(d=>arr.push(d.data()));
          ADMIN_STATE.listings = arr;
          renderAdminListings();
        }, (err)=>{
          console.warn("[Admin] listings snapshot error:", err);
          cemToast("⚠️ Admin: no se pudieron leer publicaciones (revisá reglas).");
        });
    }catch(err){ console.warn(err); }
  }

  // Reports: solo si existe colección y reglas lo permiten
  if(!ADMIN_STATE.unsubReports){
    try{
      ADMIN_STATE.unsubReports = REMOTE.firestore
        .collection("reports")
        .orderBy("createdAtMs","desc")
        .limit(250)
        .onSnapshot((snap)=>{
          const arr=[];
          snap.forEach(d=>arr.push(d.data()));
          ADMIN_STATE.reports = arr;
          renderAdminReports();
        }, (err)=>{
          console.warn("[Admin] reports snapshot error:", err);
          // No spamear: solo un toast suave
          cemToast("ℹ️ Admin: reports no disponibles (revisá reglas de /reports).");
        });
    }catch(err){ console.warn(err); }
  }
}

function adminSetTab(tab){
  ADMIN_STATE.tab = (tab === "reports") ? "reports" : "listings";
  if(adminTabListings) adminTabListings.classList.toggle("active", ADMIN_STATE.tab === "listings");
  if(adminTabReports) adminTabReports.classList.toggle("active", ADMIN_STATE.tab === "reports");
  if(adminListingsPane) adminListingsPane.hidden = ADMIN_STATE.tab !== "listings";
  if(adminReportsPane) adminReportsPane.hidden = ADMIN_STATE.tab !== "reports";
}

function adminFilterListings(list){
  const q = String(adminSearchEl?.value || "").trim().toLowerCase();
  const mod = String(adminModerationEl?.value || "all");
  return (list || []).filter(it=>{
    if(!it) return false;
    const m = getModeration(it);
    if(mod !== "all" && m !== mod) return false;

    if(!q) return true;
    const hay = [
      String(it.id||""),
      String(it.title||""),
      String(it.category||it.tag||""),
      String(it.ownerUid||""),
      String(it.locationDept||""),
      String(it.locationLocality||""),
    ].join(" ").toLowerCase();
    return hay.includes(q);
  });
}

function adminBuildListingCard(item){
  const time = timeAgo(item.createdAt);
  const mod = getModeration(item);
  const st = getStatus(item);
  const modBadge = (mod === "pending")
    ? `<span class="badgeTiny badgeTiny--pending">⏳ Pendiente</span>`
    : `<span class="badgeTiny badgeTiny--published">✅ Publicada</span>`;
  const stBadge = (st && st !== "active")
    ? `<span class="badgeTiny badgeTiny--${escapeHTML(st)}">${escapeHTML(statusLabel(st))}</span>`
    : ``;

  return `
    <article class="card" role="article" data-open-id="${escapeHTML(item.id)}">
      <div class="cardMedia">
        <img src="${item.img}" alt="${escapeHTML(item.title)}" loading="lazy" decoding="async">
        ${st !== "active" ? `<div class="badgeStatus badgeStatus--${escapeHTML(st)}">${escapeHTML(statusLabel(st))}</div>` : ""}
        <div class="badgePrice">${escapeHTML(item.price || "Consultar")}</div>
        <div class="badgeTag">${escapeHTML(item.category || item.tag || "")}</div>
      </div>
      <div class="cardBody">
        <div class="cardTitle">${highlightHTML(item.title, state.q, item.category || item.tag)}</div>
        <div class="cardMeta">
          <span>${escapeHTML(time)}</span>
          <span class="muted">ID: ${escapeHTML(String(item.id).slice(0,8))}…</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          ${modBadge} ${stBadge}
        </div>
        <div class="cardActions" style="margin-top:10px;">
          ${mod === "pending" ? `<button class="miniBtn" type="button" data-admin-action="publish" data-id="${escapeHTML(item.id)}">Publicar</button>` : ""}
          <button class="miniBtn" type="button" data-admin-action="pause" data-id="${escapeHTML(item.id)}">${st === "paused" ? "Activar" : "Pausar"}</button>
          <button class="miniBtn" type="button" data-admin-action="sold" data-id="${escapeHTML(item.id)}">${st === "sold" ? "Reactivar" : "Vendido"}</button>
          <button class="dangerBtn" type="button" data-admin-action="delete" data-id="${escapeHTML(item.id)}">Eliminar</button>
        </div>
      </div>
    </article>
  `;
}

function renderAdminListings(){
  if(!adminListingsGrid || !adminListingsEmpty) return;
  if(!isAdminUser()){
    adminListingsGrid.innerHTML = "";
    adminListingsEmpty.hidden = true;
    return;
  }
  const src = ADMIN_STATE.listings && ADMIN_STATE.listings.length ? ADMIN_STATE.listings : (REMOTE.cache || []);
  const filtered = adminFilterListings(src);
  adminListingsGrid.innerHTML = filtered.map(adminBuildListingCard).join("");
  adminListingsEmpty.hidden = filtered.length !== 0;
}

function adminBuildReportItem(r){
  const reason = String(r?.reason || "otro");
  const title = String(r?.listingTitle || "Publicación");
  const notes = String(r?.notes || "");
  const when = r?.createdAt ? timeAgo(r.createdAt) : "";
  const resolved = Boolean(r?.resolvedAtMs);
  const statusBadge = resolved
    ? `<span class="badgeTiny badgeTiny--published">✅ Resuelto</span>`
    : `<span class="badgeTiny badgeTiny--pending">🚩 Nuevo</span>`;

  const listingId = String(r?.listingId || "");
  const reportId = String(r?.id || "");

  return `
    <div class="adminReport" data-report-id="${escapeHTML(reportId)}">
      <div class="adminReportTop">
        <div>
          <div class="adminReportTitle">${escapeHTML(reason.toUpperCase())} — ${escapeHTML(title)}</div>
          <div class="adminReportMeta">
            <span>${escapeHTML(when)}</span>
            <span>Listing: <code>${escapeHTML(listingId)}</code></span>
            <span>Reporter: <code>${escapeHTML(String(r?.reporterUid || "-"))}</code></span>
            ${statusBadge}
          </div>
          ${notes ? `<div style="margin-top:8px;">${escapeHTML(notes)}</div>` : ""}
        </div>
      </div>
      <div class="adminReportActions">
        ${listingId ? `<button class="miniBtn" type="button" data-admin-open="${escapeHTML(listingId)}">Abrir</button>` : ""}
        ${listingId ? `<button class="miniBtn" type="button" data-admin-action="pause" data-id="${escapeHTML(listingId)}">Pausar</button>` : ""}
        ${listingId ? `<button class="dangerBtn" type="button" data-admin-action="delete" data-id="${escapeHTML(listingId)}">Eliminar publicación</button>` : ""}
        ${reportId && !resolved ? `<button class="miniBtn primary" type="button" data-admin-resolve="${escapeHTML(reportId)}">Marcar resuelto</button>` : ""}
        ${reportId ? `<button class="miniBtn" type="button" data-admin-del-report="${escapeHTML(reportId)}">Borrar reporte</button>` : ""}
      </div>
    </div>
  `;
}

function renderAdminReports(){
  if(!adminReportsList || !adminReportsEmpty) return;
  if(!isAdminUser()){
    adminReportsList.innerHTML = "";
    adminReportsEmpty.hidden = true;
    return;
  }
  const arr = Array.isArray(ADMIN_STATE.reports) ? ADMIN_STATE.reports : [];
  adminReportsList.innerHTML = arr.map(adminBuildReportItem).join("");
  adminReportsEmpty.hidden = arr.length !== 0;
}

async function adminPatchListing(id, patch){
  if(!REMOTE.enabled || !REMOTE.firestore) throw new Error("REMOTE_DISABLED");
  const docId = String(id||"");
  if(!docId) return;
  const payload = {
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedAtMs: Date.now(),
  };
  await REMOTE.firestore.collection("listings").doc(docId).set(payload, { merge: true });
}

async function adminDeleteListing(id){
  if(!REMOTE.enabled || !REMOTE.firestore) throw new Error("REMOTE_DISABLED");
  const docId = String(id||"");
  if(!docId) return;
  await REMOTE.firestore.collection("listings").doc(docId).delete();
}

async function adminResolveReport(reportId){
  if(!REMOTE.enabled || !REMOTE.firestore) throw new Error("REMOTE_DISABLED");
  const rid = String(reportId||"");
  if(!rid) return;
  await REMOTE.firestore.collection("reports").doc(rid).set({
    resolvedAt: new Date().toISOString(),
    resolvedAtMs: Date.now(),
    resolvedByUid: currentUserUid(),
  }, { merge: true });
}

async function adminDeleteReport(reportId){
  if(!REMOTE.enabled || !REMOTE.firestore) throw new Error("REMOTE_DISABLED");
  const rid = String(reportId||"");
  if(!rid) return;
  await REMOTE.firestore.collection("reports").doc(rid).delete();
}

async function adminHandleAction(action, id){
  const docId = String(id||"");
  if(!docId) return;

  try{
    if(action === "publish"){
      await adminPatchListing(docId, { moderationStatus: "published" });
      cemToast("✅ Publicado");
    }else if(action === "pause"){
      // toggle pause
      const it = (ADMIN_STATE.listings || []).find(x => String(x?.id) === docId) || (REMOTE.cache || []).find(x => String(x?.id) === docId);
      const st = it ? getStatus(it) : "active";
      await adminPatchListing(docId, { status: (st === "paused" ? "active" : "paused") });
      cemToast(st === "paused" ? "✅ Activado" : "⏸️ Pausado");
    }else if(action === "sold"){
      const it = (ADMIN_STATE.listings || []).find(x => String(x?.id) === docId) || (REMOTE.cache || []).find(x => String(x?.id) === docId);
      const st = it ? getStatus(it) : "active";
      await adminPatchListing(docId, { status: (st === "sold" ? "active" : "sold") });
      cemToast(st === "sold" ? "✅ Reactivado" : "🏷️ Marcado vendido");
    }else if(action === "delete"){
      const ok = confirm("¿Eliminar esta publicación? (No se puede deshacer)");
      if(!ok) return;
      await adminDeleteListing(docId);
      cemToast("🗑️ Eliminada");
    }
  }catch(err){
    console.warn("[Admin] action error:", err);
    if(isPermissionDeniedError(err)){
      cemToast("⛔ Permiso denegado: Firestore Rules están bloqueando la acción admin. Ver BACKEND_SETUP.md (sección Reglas admin).");
    }else{
      cemToast("⚠️ No se pudo hacer la acción. Revisá la consola para más detalles.");
    }
  }
}

function bindAdminEventsOnce(){
  if(!adminPanel || adminPanel.dataset.bound === "1") return;
  adminPanel.dataset.bound = "1";

  if(adminTabListings) adminTabListings.addEventListener("click", ()=>{ adminSetTab("listings"); renderAdminListings(); });
  if(adminTabReports) adminTabReports.addEventListener("click", ()=>{ adminSetTab("reports"); renderAdminReports(); });

  if(adminRefreshBtn) adminRefreshBtn.addEventListener("click", ()=>{ renderAdminListings(); renderAdminReports(); cemToast("↻ Actualizado"); });

  if(adminSearchEl) adminSearchEl.addEventListener("input", ()=> renderAdminListings());
  if(adminModerationEl) adminModerationEl.addEventListener("change", ()=> renderAdminListings());

  // Delegación de acciones
  adminPanel.addEventListener("click", (e)=>{
    const btn = e.target?.closest?.("[data-admin-action]");
    if(btn){
      e.stopPropagation();
      const action = btn.dataset.adminAction;
      const id = btn.dataset.id;
      adminHandleAction(action, id);
      return;
    }
    const openBtn = e.target?.closest?.("[data-admin-open]");
    if(openBtn){
      e.stopPropagation();
      const id = openBtn.dataset.adminOpen;
      if(id) openDetail(id);
      return;
    }
    const resolveBtn = e.target?.closest?.("[data-admin-resolve]");
    if(resolveBtn){
      e.stopPropagation();
      const rid = resolveBtn.dataset.adminResolve;
      adminResolveReport(rid).then(()=>cemToast("✅ Reporte resuelto")).catch(()=>cemToast("⚠️ No se pudo resolver"));
      return;
    }
    const delReportBtn = e.target?.closest?.("[data-admin-del-report]");
    if(delReportBtn){
      e.stopPropagation();
      const rid = delReportBtn.dataset.adminDelReport;
      const ok = confirm("¿Borrar este reporte?");
      if(!ok) return;
      adminDeleteReport(rid).then(()=>cemToast("🗑️ Reporte borrado")).catch(()=>cemToast("⚠️ No se pudo borrar"));
      return;
    }
  });
}

function bindAdminGateOnce(){
  if(!adminGate || adminGate.dataset.bound === "1") return;
  adminGate.dataset.bound = "1";

  if(adminCopyUidBtn) adminCopyUidBtn.addEventListener("click", ()=> copyToClipboard(adminUidLabel?.textContent || ""));
  if(adminCopyEmailBtn) adminCopyEmailBtn.addEventListener("click", ()=> copyToClipboard(adminEmailLabel?.textContent || ""));
  if(adminEnrollBtn) adminEnrollBtn.addEventListener("click", adminEnrollThisDevice);
}

function renderAdmin(){
  adminUpdateIdentityLabels();
  bindAdminGateOnce();

  const ok = isAdminUser();

  if(adminGate) adminGate.hidden = ok;
  if(adminPanel) adminPanel.hidden = !ok;

  updateAdminLinkVisibility();

  if(!ok){
    {
    const u = AUTH?.user;
    if(!u){
      adminSetMsg("Primero iniciá sesión con Google en “Mi cuenta”.", true);
    }else if(u.isAnonymous){
      adminSetMsg("Estás en modo anónimo. Para usar admin, iniciá sesión con Google en “Mi cuenta”.", true);
    }else{
      // Tip: admin por dispositivo (localStorage) + (recomendado) admin por Firestore (/admins/<uid>)
      adminSetMsg("Para habilitar admin: 1) iniciá sesión con Google, 2) tocá “Habilitar admin en este dispositivo”, y 3) (RECOMENDADO) creá en Firestore el doc /admins/<TU_UID> y aplicá las Rules admin (ver BACKEND_SETUP.md). Sin eso, borrar/moderar puede dar “permission denied”.", false);
      // Intentar chequear rol remoto (sin bloquear)
      try{ adminCheckRemoteRole(false).catch(()=>{}); }catch{}
    }
  }
    return;
  }

  bindAdminEventsOnce();
  adminSetTab(ADMIN_STATE.tab);
  adminStartStreams();
  renderAdminListings();
  renderAdminReports();
}

window.addEventListener("hashchange", () => {
  showRoute(getRoute());
});

// ====== Init ======
function init(){
  renderQuick();
  try{ updateAdminLinkVisibility(); }catch{}
  renderCategoryChips();
  renderFeatured();
  populateCategorySelects();
  populateDepartmentSelects();
  renderAd();
  ensureBackToTop();
  updateUserUI();
  try{ updateAuthUI(); }catch{}

  // First render
  if(FIREBASE_CONFIG){
    showHomeSkeleton();
    // Fallback: si Firebase no llega a inicializar, mostramos al menos tus publicaciones locales
    setTimeout(() => {
      try{
        if(!REMOTE.enabled && !REMOTE.ready){
          applyAll();
        }
      }catch{}
    }, 2500);
  }else{
    applyAll();
  }
  showRoute(getRoute());
}

init();

// Intentar activar modo público (si configuraste FIREBASE_CONFIG) + Auth
async function initFirebase(){
  try{ await initRemote(); }catch{}
  try{ initCloudinary(); }catch{}
  try{ await initAuth(); }catch{}
}
initFirebase().then(()=>{ setTimeout(()=>{ syncLocalListingsToRemoteOnce().catch(()=>{}); }, 800); });

// ====== Year ======
const yearEl = document.getElementById("year");
if(yearEl) yearEl.textContent = new Date().getFullYear();



/* =========================
   PWA Install (Netlify/Chrome)
   - Shows "📲 Instalar app" inside the menu when Chrome emits beforeinstallprompt
   - Keeps it hidden otherwise (iOS uses manual "Add to Home Screen")
========================= */
(() => {
  let deferredPrompt = null;

  function $(id){ return document.getElementById(id); }

  function showInstallBtn(){
    const btn = $('installAppBtn');
    if(btn){ btn.hidden = false; }
  }
  function hideInstallBtn(){
    const btn = $('installAppBtn');
    if(btn){ btn.hidden = true; }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    // Prevent the mini-infobar, we will trigger it from our button
    e.preventDefault();
    deferredPrompt = e;
    showInstallBtn();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    hideInstallBtn();
  });

  document.addEventListener('click', async (ev) => {
    const t = ev.target;
    if(!(t instanceof Element)) return;
    if(t && t.id === 'installAppBtn'){
      ev.preventDefault();
      if(!deferredPrompt){
        // Either already installed, not eligible yet, or iOS. Give a helpful hint.
        alert('Para instalar: abrí el menú de Chrome (⋮) y tocá "Instalar app" o "Agregar a pantalla principal". En iPhone: Safari → Compartir → "Add to Home Screen".');
        return;
      }
      try{
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      }catch(_){}
      deferredPrompt = null;
      hideInstallBtn();
    }
  });

  // If already running as installed app, keep button hidden.
  try{
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
      hideInstallBtn();
    }
  }catch(_){}
})();


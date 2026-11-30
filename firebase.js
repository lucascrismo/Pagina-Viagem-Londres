// Firebase: login com Google e dados na nuvem (Firestore).
// Esta configuração NÃO é segredo (identifica o projeto). Quem protege os dados são o login e as regras do Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDocs, onSnapshot, query, where, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDPh4X1UGobBm2dsuUJqtdlPWZIS_5LeVk",
  authDomain: "viagem-lucas.firebaseapp.com",
  projectId: "viagem-lucas",
  storageBucket: "viagem-lucas.firebasestorage.app",
  messagingSenderId: "1010740215251",
  appId: "1:1010740215251:web:97d8f5981cd341beb50326"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Banco com cache no aparelho (funciona offline e sincroniza quando a internet volta)
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

const SECOES = ["gastos", "roteiro", "aportes", "cambio"];
const existentes = new Map();   // id da viagem -> ids das despesas que já estão na nuvem
const pendentes = new Map();    // viagens com alteração ainda não enviada
let timer = null;
let gravando = 0;               // gravações em andamento
const ultimo = new Map();       // id da viagem -> última versão (em texto) vinda da nuvem
let unsubs = [];                // escutas em tempo real da viagem aberta

// ---- Estado exposto ao app.js ----
// estado: iniciando | sem-login | carregando | ok | erro
window.fb = { app, auth, db, usuario: null, estado: "iniciando", erro: "", loja: { viagens: [] }, salvar, excluir, observar, parar, recarregar, entrar: entrarGoogle };
const avisar = () => document.dispatchEvent(new CustomEvent("fb-estado"));

// ---- Barra de conta (topo da página) ----
const caixa = document.getElementById("conta");
const sync = document.createElement("span");
sync.className = "vazio";
const TXT = { salvando: "Salvando…", ok: "Salvo ✓", offline: "Sem internet: salvo no aparelho, será enviado quando voltar" };
function status(t, extra) { sync.textContent = t === "erro" ? "Erro ao salvar: " + extra : (TXT[t] || ""); }

window.addEventListener("offline", () => { sync.textContent = "Sem internet: as alterações ficam salvas no aparelho"; });
window.addEventListener("online", () => { sync.textContent = "Reconectado ✓"; });

async function entrarGoogle() {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
      alert("Não foi possível entrar. Código do erro: " + e.code);
    }
  }
}

function desenhar(user) {
  caixa.textContent = "";
  if (user) {
    const nome = document.createElement("span");
    nome.className = "vazio";
    nome.textContent = "Olá, " + (user.displayName || user.email);
    const sair = document.createElement("button");
    sair.className = "btn sec";
    sair.textContent = "Sair";
    sair.onclick = async () => { await gravarPendentes(); signOut(auth); };
    caixa.append(sync, nome, sair);
  } else {
    sync.textContent = "";
    const entrar = document.createElement("button");
    entrar.className = "btn";
    entrar.textContent = "Entrar com Google";
    entrar.onclick = entrarGoogle;
    caixa.append(entrar);
  }
}

// ---- Utilitário: Firestore não aceita "undefined" nem lista dentro de lista ----
function limpar(x, caminho) {
  caminho = caminho || "dados";
  if (Array.isArray(x)) {
    return x.map((v, i) => {
      if (Array.isArray(v)) throw new Error("lista dentro de lista em " + caminho + "[" + i + "]");
      return limpar(v, caminho + "[" + i + "]");
    });
  }
  if (x && typeof x === "object") {
    const o = {};
    for (const k of Object.keys(x)) if (x[k] !== undefined) o[k] = limpar(x[k], caminho + "." + k);
    return o;
  }
  return x;
}

// ---- Monta o objeto de viagem que o app.js usa a partir dos documentos da nuvem ----
function montarViagem(id, b, s, despDocs) {
  const basico = Object.assign({}, b);
  ["config", "dono", "membrosEmails", "atualizadoEm"].forEach(k => delete basico[k]);
  const despesas = despDocs.map(x => x.data())
    .sort((a, c) => (a._ordem || 0) - (c._ordem || 0))
    .map(x => { const o = Object.assign({}, x); delete o._ordem; return o; });
  basico.id = id;
  basico.dados = {
    config: b.config || {},
    categorias: (s.gastos || {}).categorias || [],
    roteiro: s.roteiro || {},
    aportes: (s.aportes || {}).aportes || [],
    conversoes: (s.cambio || {}).conversoes || [],
    carteiras: (s.cambio || {}).carteiras || [],
    despesas
  };
  return basico;
}

// ---- Ler da nuvem ----
async function carregarLoja(user) {
  const snap = await getDocs(query(collection(db, "viagens"), where("membrosEmails", "array-contains", user.email)));
  existentes.clear();
  const viagens = [];
  for (const d of snap.docs) {
    const id = d.id;
    const [sec, desp] = await Promise.all([
      getDocs(collection(db, "viagens", id, "secoes")),
      getDocs(collection(db, "viagens", id, "despesas"))
    ]);
    const s = {};
    sec.forEach(x => { s[x.id] = x.data(); });
    const v = montarViagem(id, d.data(), s, desp.docs);
    existentes.set(id, new Set(desp.docs.map(x => x.id)));
    ultimo.set(id, JSON.stringify(v));
    viagens.push(v);
  }
  viagens.sort((a, c) => String(a.saida).localeCompare(String(c.saida)));
  return { viagens };
}

// Ao voltar para a lista: grava o que faltar e relê a nuvem (novas viagens de outros aparelhos)
async function recarregar() {
  const user = auth.currentUser;
  if (!user || window.fb.estado !== "ok") return;
  await gravarPendentes();
  try {
    window.fb.loja = await carregarLoja(user);
    document.dispatchEvent(new CustomEvent("fb-lista"));
  } catch (e) { /* mantém a lista que já estava na tela */ }
}

// ---- Tempo real: escuta a viagem aberta ----
function parar() { unsubs.forEach(f => f()); unsubs = []; }

function observar(v) {
  parar();
  const id = String(v.id);
  const est = {};
  let espera = null;
  const tentar = () => {
    clearTimeout(espera);
    if (!est.base || !est.sec || !est.desp || !est.base.exists()) return;
    // há alteração local ainda não enviada: espera terminar para não sobrescrevê-la
    if (pendentes.has(id) || gravando > 0) { espera = setTimeout(tentar, 1000); return; }
    const s = {};
    est.sec.forEach(x => { s[x.id] = x.data(); });
    const nv = montarViagem(id, est.base.data(), s, est.desp.docs);
    const j = JSON.stringify(nv);
    if (j === ultimo.get(id)) return;
    const det = { viagem: nv, tratado: false };
    document.dispatchEvent(new CustomEvent("fb-remoto", { detail: det }));
    if (det.tratado) {
      ultimo.set(id, j);
      existentes.set(id, new Set(est.desp.docs.map(x => x.id)));
    } else {
      espera = setTimeout(tentar, 1500);   // o app estava ocupado (você digitando): tenta de novo
    }
  };
  const ouvir = (ref, chave) => onSnapshot(ref, snap => {
    est[chave] = snap;
    if (!snap.metadata.hasPendingWrites) tentar();   // ignora o "eco" das gravações feitas aqui
  }, () => {});
  unsubs.push(
    ouvir(doc(db, "viagens", id), "base"),
    ouvir(collection(db, "viagens", id, "secoes"), "sec"),
    ouvir(collection(db, "viagens", id, "despesas"), "desp")
  );
  unsubs.push(() => clearTimeout(espera));
}

// ---- Gravar na nuvem (com pequena espera para juntar várias alterações) ----
function salvar(v, agora) {
  if (!window.fb.usuario || window.fb.estado !== "ok" || !v) return;
  pendentes.set(v.id, v);
  status("salvando");
  clearTimeout(timer);
  if (agora) gravarPendentes(); else timer = setTimeout(gravarPendentes, 800);
}

async function gravarPendentes() {
  clearTimeout(timer);
  const lista = [...pendentes.values()];
  pendentes.clear();
  for (const v of lista) {
    try { await gravarViagem(v); status("ok"); }
    catch (e) { status("erro", e.code || e.message); }
  }
}

async function gravarViagem(v) {
  gravando++;
  try { await gravarViagemInterno(v); } finally { gravando--; }
}

async function gravarViagemInterno(v) {
  const user = auth.currentUser;
  if (!user) throw new Error("sem login");
  const id = String(v.id);
  const dados = v.dados || {};
  const basico = Object.assign({}, v); delete basico.dados;
  const nova = !existentes.has(id);
  const principal = limpar(basico, "viagem");
  if (JSON.stringify(principal).length > 900000) throw new Error("imagem grande demais");
  principal.config = limpar(dados.config || {}, "config");
  principal.atualizadoEm = serverTimestamp();

  const b = writeBatch(db);
  if (nova) {
    principal.dono = user.uid;
    principal.membrosEmails = [user.email];
    b.set(doc(db, "viagens", id), principal);
  } else {
    b.update(doc(db, "viagens", id), principal);   // não mexe em dono nem em membrosEmails
  }
  b.set(doc(db, "viagens", id, "secoes", "gastos"),  limpar({ categorias: dados.categorias || [] }, "gastos"));
  b.set(doc(db, "viagens", id, "secoes", "roteiro"), limpar(dados.roteiro || {}, "roteiro"));
  b.set(doc(db, "viagens", id, "secoes", "aportes"), limpar({ aportes: dados.aportes || [] }, "aportes"));
  b.set(doc(db, "viagens", id, "secoes", "cambio"),  limpar({ conversoes: dados.conversoes || [], carteiras: dados.carteiras || [] }, "cambio"));

  const novosIds = new Set();
  (dados.despesas || []).forEach((d, i) => {
    const did = String(d.id !== undefined ? d.id : "d" + i).replace(/\//g, "_");
    novosIds.add(did);
    b.set(doc(db, "viagens", id, "despesas", did), Object.assign(limpar(d, "despesas[" + i + "]"), { _ordem: i }));
  });
  (existentes.get(id) || new Set()).forEach(did => { if (!novosIds.has(did)) b.delete(doc(db, "viagens", id, "despesas", did)); });
  if (novosIds.size > 450) throw new Error("despesas demais para gravar de uma vez");

  const p = b.commit().then(() => { existentes.set(id, novosIds); });
  if (!navigator.onLine) { status("offline"); p.then(() => status("ok")).catch(e => status("erro", e.code || e.message)); return; }
  await p;
}

async function excluir(v) {
  if (!window.fb.usuario || !v) return;
  const id = String(v.id);
  pendentes.delete(id);
  parar();
  const b = writeBatch(db);
  SECOES.forEach(s => b.delete(doc(db, "viagens", id, "secoes", s)));
  const ids = new Set(existentes.get(id) || []);
  ((v.dados || {}).despesas || []).forEach((d, i) => ids.add(String(d.id !== undefined ? d.id : "d" + i).replace(/\//g, "_")));
  ids.forEach(did => b.delete(doc(db, "viagens", id, "despesas", did)));
  b.delete(doc(db, "viagens", id));
  try { await b.commit(); existentes.delete(id); status("ok"); }
  catch (e) { status("erro", e.code || e.message); }
}

// ---- Reage ao login / logout ----
onAuthStateChanged(auth, async user => {
  window.fb.usuario = user;
  desenhar(user);
  parar();
  if (!user) {
    window.fb.estado = "sem-login"; window.fb.loja = { viagens: [] }; window.fb.erro = "";
    avisar();
    return;
  }
  window.fb.estado = "carregando"; avisar();
  try {
    window.fb.loja = await carregarLoja(user);
    window.fb.estado = "ok"; window.fb.erro = "";
  } catch (e) {
    window.fb.loja = { viagens: [] };
    window.fb.estado = "erro"; window.fb.erro = e.code || e.message;
  }
  avisar();
});

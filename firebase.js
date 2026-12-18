// Firebase: login com Google e dados na nuvem (Firestore).
// Esta configuração NÃO é segredo (identifica o projeto). Quem protege os dados são o login e as regras do Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocs, onSnapshot, query, where, writeBatch, serverTimestamp, arrayUnion, arrayRemove } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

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

const SECOES = ["gastos", "roteiro", "aportes", "cambio"];                         // documentos em viagens/{id}/secoes
const PERMS = ["resumo", "gastos", "roteiro", "aportes", "cambio", "despesas"];    // o que se pode liberar por pessoa
const NIVEIS = ["nenhum", "ver", "editar"];

const salvos = new Map();       // id da viagem -> como cada pedaço está na nuvem (para gravar só o que mudou)
const pendentes = new Map();    // viagens com alteração ainda não enviada
let timer = null;
let gravando = 0;               // gravações em andamento
const ultimo = new Map();       // id da viagem -> última versão (em texto) vinda da nuvem
let unsubs = [];                // escutas em tempo real da viagem aberta

// ---- Estado exposto ao app.js ----
// estado: iniciando | sem-login | carregando | ok | erro
window.fb = {
  app, auth, db, usuario: null, estado: "iniciando", erro: "", loja: { viagens: [] },
  salvar, excluir, observar, parar, recarregar, entrar: entrarGoogle,
  listarMembros, salvarMembro, removerMembro
};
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

// ---- Utilitários ----
const emailLc = () => ((auth.currentUser && auth.currentUser.email) || "").toLowerCase();
const todos = n => { const o = {}; PERMS.forEach(p => { o[p] = n; }); return o; };
function acessoDe(perm) {
  const a = todos("nenhum");
  if (perm) PERMS.forEach(p => { if (NIVEIS.includes(perm[p])) a[p] = perm[p]; });
  return a;
}
const algumEditar = a => PERMS.some(p => a[p] === "editar");
const idDesp = (d, i) => String(d.id !== undefined ? d.id : "d" + i).replace(/\//g, "_");
const meuUid = () => (auth.currentUser && auth.currentUser.uid) || "";

// Itens secretos ficam em documentos à parte (viagens/{id}/secretos), legíveis só por quem os criou.
// Na memória do app eles aparecem dentro do dia (Roteiro) ou da categoria (Gastos), com secreto: true.
function mesclarSecretos(dados, lista) {
  lista.forEach(s => {
    const it = Object.assign({}, s.item, { secreto: true });
    if (s.secao === "roteiro") {
      const d = ((dados.roteiro || {}).dias || []).find(x => x.id === s.pai);
      if (d) { d.itens = d.itens || []; d.itens.push(it); }
    } else if (s.secao === "gastos") {
      const c = (dados.categorias || []).find(x => x.id === s.pai);
      if (c) { c.itens = c.itens || []; c.itens.push(it); }
    }
  });
}
const semSegredo = itens => (itens || []).filter(i => !i.secreto);

// Firestore não aceita "undefined" nem lista dentro de lista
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
// _dono e _acesso só existem na memória (não são gravados)
function montarViagem(id, b, s, despDocs, acesso, dono, segredos) {
  const basico = Object.assign({}, b);
  ["config", "dono", "membrosEmails", "atualizadoEm"].forEach(k => delete basico[k]);
  const despesas = despDocs.map(x => x.data())
    .sort((a, c) => (a._ordem || 0) - (c._ordem || 0))
    .map(x => { const o = Object.assign({}, x); delete o._ordem; return o; });
  basico.id = id;
  basico._dono = dono;
  basico._acesso = acesso;
  basico.dados = {
    config: b.config || {},
    categorias: (s.gastos || {}).categorias || [],
    // A lista de compras fica no mesmo documento/permissão de Gastos: viagens antigas sem o campo abrem normalmente e nenhuma regra nova é necessária.
    compras: Array.isArray((s.gastos || {}).compras) ? s.gastos.compras : undefined,
    comprasSemeadas: !!(s.gastos || {}).comprasSemeadas,
    roteiro: s.roteiro || {},
    aportes: (s.aportes || {}).aportes || [],
    conversoes: (s.cambio || {}).conversoes || [],
    carteiras: (s.cambio || {}).carteiras || [],
    despesas
  };
  mesclarSecretos(basico.dados, segredos || []);
  return basico;
}

// Cada pedaço da viagem em texto, para comparar com o que já está na nuvem
function pecas(v) {
  const d = v.dados || {};
  const basico = {};
  Object.keys(v).forEach(k => { if (k !== "dados" && k[0] !== "_") basico[k] = v[k]; });
  const desp = new Map();
  (d.despesas || []).forEach((x, i) => desp.set(idDesp(x, i), JSON.stringify(limpar(Object.assign({}, x, { _ordem: i }), "despesas[" + i + "]"))));
  // o que vai para os documentos compartilhados NUNCA contém itens secretos
  const categorias = (d.categorias || []).map(c => Object.assign({}, c, { itens: semSegredo(c.itens) }));
  const roteiro = Array.isArray((d.roteiro || {}).dias)
    ? Object.assign({}, d.roteiro, { dias: d.roteiro.dias.map(x => Object.assign({}, x, { itens: semSegredo(x.itens) })) })
    : (d.roteiro || {});
  const secretos = new Map();
  const guardar = (secao, pai, i) => {
    const it = Object.assign({}, i); delete it.secreto;
    secretos.set(secao + "_" + String(i.id).replace(/\//g, "_"), JSON.stringify(limpar({ criador: meuUid(), secao, pai, item: it }, "secreto")));
  };
  ((d.roteiro || {}).dias || []).forEach(x => (x.itens || []).forEach(i => { if (i.secreto) guardar("roteiro", x.id, i); }));
  (d.categorias || []).forEach(c => (c.itens || []).forEach(i => { if (i.secreto) guardar("gastos", c.id, i); }));
  return {
    base: JSON.stringify(limpar(basico, "viagem")),
    config: JSON.stringify(limpar(d.config || {}, "config")),
    gastos: JSON.stringify(limpar({ categorias, compras: d.compras || [], comprasSemeadas: !!d.comprasSemeadas }, "gastos")),
    roteiro: JSON.stringify(limpar(roteiro, "roteiro")),
    secretos,
    aportes: JSON.stringify(limpar({ aportes: d.aportes || [] }, "aportes")),
    cambio: JSON.stringify(limpar({ conversoes: d.conversoes || [], carteiras: d.carteiras || [] }, "cambio")),
    desp
  };
}

// ---- Ler da nuvem ----
async function carregarLoja(user) {
  const eu = user.email.toLowerCase();
  const snap = await getDocs(query(collection(db, "viagens"), where("membrosEmails", "array-contains", eu)));
  salvos.clear();
  const viagens = [];
  for (const d of snap.docs) {
    const id = d.id;
    const b = d.data();
    const dono = b.dono === user.uid;
    let acesso;
    if (dono) acesso = todos("editar");
    else {
      let m = null;
      try { m = await getDoc(doc(db, "viagens", id, "membros", eu)); } catch (e) { /* sem permissão */ }
      acesso = acessoDe(m && m.exists() ? m.data().permissoes : null);
    }
    const s = {};
    for (const nome of SECOES) {
      if (acesso[nome] === "nenhum") continue;
      try { const x = await getDoc(doc(db, "viagens", id, "secoes", nome)); if (x.exists()) s[nome] = x.data(); }
      catch (e) { acesso[nome] = "nenhum"; }
    }
    let despDocs = [];
    if (acesso.despesas !== "nenhum") {
      try { despDocs = (await getDocs(collection(db, "viagens", id, "despesas"))).docs; }
      catch (e) { acesso.despesas = "nenhum"; }
    }
    let segredos = [];
    try { segredos = (await getDocs(query(collection(db, "viagens", id, "secretos"), where("criador", "==", user.uid)))).docs.map(x => x.data()); } catch (e) { /* sem permissão ainda */ }
    const v = montarViagem(id, b, s, despDocs, acesso, dono, segredos);
    salvos.set(id, pecas(v));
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
  const dono = v._dono !== false;
  const acesso = dono ? todos("editar") : acessoDe(v._acesso);
  const acessoTxt = JSON.stringify(acesso);
  const secs = SECOES.filter(s => acesso[s] !== "nenhum");
  const comDesp = acesso.despesas !== "nenhum";
  const est = { sec: {} };
  let espera = null, avisouAcesso = false, parado = false;

  const acessoMudou = () => {
    if (avisouAcesso || parado) return;
    avisouAcesso = true;
    document.dispatchEvent(new CustomEvent("fb-acesso", { detail: { id } }));
  };

  const tentar = () => {
    clearTimeout(espera);
    if (parado) return;
    if (!est.base || !est.base.exists()) return;
    if (secs.some(s => !est.sec[s]) || (comDesp && !est.desp) || !est.segredos) return;
    // há alteração local ainda não enviada: espera terminar para não sobrescrevê-la
    if (pendentes.has(id) || gravando > 0) { espera = setTimeout(tentar, 1000); return; }
    const s = {};
    secs.forEach(k => { s[k] = est.sec[k].exists() ? est.sec[k].data() : {}; });
    const segredos = est.segredos.docs ? est.segredos.docs.map(x => x.data()) : [];
    const nv = montarViagem(id, est.base.data(), s, comDesp ? est.desp.docs : [], acesso, dono, segredos);
    const j = JSON.stringify(nv);
    if (j === ultimo.get(id)) return;
    const det = { viagem: nv, tratado: false };
    document.dispatchEvent(new CustomEvent("fb-remoto", { detail: det }));
    if (det.tratado) {
      ultimo.set(id, j);
      salvos.set(id, pecas(nv));
    } else {
      espera = setTimeout(tentar, 1500);   // o app estava ocupado (você digitando): tenta de novo
    }
  };

  const ouvir = (ref, guardar) => onSnapshot(ref, snap => {
    guardar(snap);
    if (!snap.metadata.hasPendingWrites) tentar();   // ignora o "eco" das gravações feitas aqui
  }, acessoMudou);

  unsubs.push(ouvir(doc(db, "viagens", id), snap => { est.base = snap; }));
  secs.forEach(nome => unsubs.push(ouvir(doc(db, "viagens", id, "secoes", nome), snap => { est.sec[nome] = snap; })));
  if (comDesp) unsubs.push(ouvir(collection(db, "viagens", id, "despesas"), snap => { est.desp = snap; }));
  unsubs.push(onSnapshot(query(collection(db, "viagens", id, "secretos"), where("criador", "==", meuUid())), snap => {
    est.segredos = snap;
    if (!snap.metadata.hasPendingWrites) tentar();
  }, () => { est.segredos = { docs: [] }; tentar(); }));
  if (!dono) {
    // se o dono mudar ou retirar as permissões desta pessoa, o app é avisado
    unsubs.push(onSnapshot(doc(db, "viagens", id, "membros", emailLc()), snap => {
      if (snap.metadata.hasPendingWrites) return;
      const novo = snap.exists() ? JSON.stringify(acessoDe(snap.data().permissoes)) : "revogado";
      if (novo !== acessoTxt) acessoMudou();
    }, acessoMudou));
  }
  unsubs.push(() => { parado = true; clearTimeout(espera); });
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

// Grava só os pedaços que mudaram e que esta pessoa pode editar
async function gravarViagemInterno(v) {
  const user = auth.currentUser;
  if (!user) throw new Error("sem login");
  const id = String(v.id);
  const base = salvos.get(id);
  const nova = !base;
  const dono = nova || v._dono !== false;
  const acesso = dono ? todos("editar") : acessoDe(v._acesso);
  const pc = pecas(v);
  const antes = base || { base: null, config: null, gastos: null, roteiro: null, aportes: null, cambio: null, desp: new Map(), secretos: new Map() };
  const b = writeBatch(db);
  let ops = 0;

  if (nova) {
    if (pc.base.length > 900000) throw new Error("imagem grande demais");
    const principal = JSON.parse(pc.base);
    principal.config = JSON.parse(pc.config);
    principal.atualizadoEm = serverTimestamp();
    principal.dono = user.uid;
    principal.membrosEmails = [emailLc()];
    b.set(doc(db, "viagens", id), principal); ops++;
  } else if (dono) {
    if (pc.base.length > 900000) throw new Error("imagem grande demais");
    const campos = {};
    if (pc.base !== antes.base) Object.assign(campos, JSON.parse(pc.base));
    if (pc.config !== antes.config) campos.config = JSON.parse(pc.config);
    if (Object.keys(campos).length) { campos.atualizadoEm = serverTimestamp(); b.update(doc(db, "viagens", id), campos); ops++; }
  } else if (pc.config !== antes.config && algumEditar(acesso)) {
    b.update(doc(db, "viagens", id), { config: JSON.parse(pc.config), atualizadoEm: serverTimestamp() }); ops++;
  }

  const gravouSec = {};
  SECOES.forEach(s => {
    if (nova || (acesso[s] === "editar" && pc[s] !== antes[s])) {
      b.set(doc(db, "viagens", id, "secoes", s), JSON.parse(pc[s])); ops++; gravouSec[s] = true;
    }
  });

  const editaDesp = nova || acesso.despesas === "editar";
  if (editaDesp) {
    pc.desp.forEach((json, did) => {
      if (nova || antes.desp.get(did) !== json) { b.set(doc(db, "viagens", id, "despesas", did), JSON.parse(json)); ops++; }
    });
    antes.desp.forEach((_, did) => {
      if (!pc.desp.has(did)) { b.delete(doc(db, "viagens", id, "despesas", did)); ops++; }
    });
  }

  // itens secretos: cada pessoa grava só os seus
  pc.secretos.forEach((json, sid) => {
    if (nova || antes.secretos.get(sid) !== json) { b.set(doc(db, "viagens", id, "secretos", sid), Object.assign(JSON.parse(json), { atualizadoEm: serverTimestamp() })); ops++; }
  });
  antes.secretos.forEach((_, sid) => {
    if (!pc.secretos.has(sid)) { b.delete(doc(db, "viagens", id, "secretos", sid)); ops++; }
  });

  if (!ops) return;
  if (ops > 450) throw new Error("alterações demais de uma vez");

  const novo = {
    base: (nova || dono) ? pc.base : antes.base,
    config: (nova || dono || algumEditar(acesso)) ? pc.config : antes.config,
    desp: editaDesp ? pc.desp : antes.desp,
    secretos: pc.secretos
  };
  SECOES.forEach(s => { novo[s] = gravouSec[s] ? pc[s] : antes[s]; });

  const p = b.commit().then(() => { salvos.set(id, novo); });
  if (!navigator.onLine) { status("offline"); p.then(() => status("ok")).catch(e => status("erro", e.code || e.message)); return; }
  await p;
}

async function excluir(v) {
  if (!window.fb.usuario || !v) return;
  const id = String(v.id);
  pendentes.delete(id);
  parar();
  let membros = [];
  try { membros = (await getDocs(collection(db, "viagens", id, "membros"))).docs.map(x => x.id); } catch (e) { /* segue sem eles */ }
  const b = writeBatch(db);
  SECOES.forEach(s => b.delete(doc(db, "viagens", id, "secoes", s)));
  const ids = new Set((salvos.get(id) || { desp: new Map() }).desp.keys());
  ((v.dados || {}).despesas || []).forEach((d, i) => ids.add(idDesp(d, i)));
  ids.forEach(did => b.delete(doc(db, "viagens", id, "despesas", did)));
  membros.forEach(m => b.delete(doc(db, "viagens", id, "membros", m)));
  ((salvos.get(id) || {}).secretos || new Map()).forEach((_, sid) => b.delete(doc(db, "viagens", id, "secretos", sid)));
  b.delete(doc(db, "viagens", id));
  try { await b.commit(); salvos.delete(id); status("ok"); }
  catch (e) { status("erro", e.code || e.message); }
}

// ---- Compartilhar (só o dono) ----
async function listarMembros(v) {
  const snap = await getDocs(collection(db, "viagens", String(v.id), "membros"));
  return snap.docs.map(x => ({ email: x.id, permissoes: acessoDe(x.data().permissoes) }))
    .sort((a, c) => a.email.localeCompare(c.email));
}

async function salvarMembro(v, email, permissoes) {
  if (!navigator.onLine) throw new Error("sem internet");
  email = String(email).trim().toLowerCase();
  const id = String(v.id);
  const perm = {};
  PERMS.forEach(p => { perm[p] = NIVEIS.includes(permissoes[p]) ? permissoes[p] : "nenhum"; });
  const b = writeBatch(db);
  b.set(doc(db, "viagens", id, "membros", email), { email, permissoes: perm, atualizadoEm: serverTimestamp() });
  b.update(doc(db, "viagens", id), { membrosEmails: arrayUnion(email), atualizadoEm: serverTimestamp() });
  await b.commit();
}

async function removerMembro(v, email) {
  if (!navigator.onLine) throw new Error("sem internet");
  email = String(email).trim().toLowerCase();
  const id = String(v.id);
  const b = writeBatch(db);
  b.delete(doc(db, "viagens", id, "membros", email));
  b.update(doc(db, "viagens", id), { membrosEmails: arrayRemove(email), atualizadoEm: serverTimestamp() });
  await b.commit();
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

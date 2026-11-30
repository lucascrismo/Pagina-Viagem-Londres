// Firebase: login com Google e conexão com o Firestore.
// Esta configuração NÃO é segredo (identifica o projeto). Quem protege os dados são o login e as regras do Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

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

// Disponibiliza para o app.js
window.fb = { app, auth, db, usuario: null };

// ---- Migração única: copia as viagens do navegador para o Firestore ----
// Não apaga nada do navegador. Pode ser repetida: sobrescreve os mesmos documentos.
function limpar(x, caminho) {
  // Firestore não aceita "undefined" nem lista dentro de lista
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

async function migrar() {
  const user = auth.currentUser;
  if (!user) { alert("Entre com Google primeiro."); return; }
  let loja = null;
  try { loja = JSON.parse(localStorage.getItem("viagens-v2")); } catch (e) {}
  if (!loja || !loja.viagens || !loja.viagens.length) { alert("Não encontrei viagens neste navegador."); return; }
  if (!confirm("Enviar " + loja.viagens.length + " viagem(ns) deste navegador para a nuvem? Nada será apagado daqui.")) return;

  const conhecidas = ["categorias", "config", "aportes", "conversoes", "carteiras", "despesas", "roteiro"];
  const avisos = [];
  let enviadas = 0;
  try {
    for (const v of loja.viagens) {
      const dados = v.dados || {};
      const basico = Object.assign({}, v); delete basico.dados;
      const principal = limpar(basico, "viagem");
      if (JSON.stringify(principal).length > 900000) throw new Error("a viagem \"" + v.nome + "\" tem imagem grande demais");
      const id = String(v.id);
      const b = writeBatch(db);
      b.set(doc(db, "viagens", id), Object.assign(principal, {
        config: limpar(dados.config || {}, "config"),
        dono: user.uid,
        membrosEmails: [user.email],
        atualizadoEm: serverTimestamp()
      }));
      b.set(doc(db, "viagens", id, "secoes", "gastos"),  limpar({ categorias: dados.categorias || [] }, "gastos"));
      b.set(doc(db, "viagens", id, "secoes", "roteiro"), limpar(dados.roteiro || {}, "roteiro"));
      b.set(doc(db, "viagens", id, "secoes", "aportes"), limpar({ aportes: dados.aportes || [] }, "aportes"));
      b.set(doc(db, "viagens", id, "secoes", "cambio"),  limpar({ conversoes: dados.conversoes || [], carteiras: dados.carteiras || [] }, "cambio"));
      (dados.despesas || []).forEach((d, i) => {
        const did = String(d.id !== undefined ? d.id : "d" + i).replace(/\//g, "_");
        b.set(doc(db, "viagens", id, "despesas", did), limpar(d, "despesas[" + i + "]"));
      });
      await b.commit();
      enviadas++;
      Object.keys(dados).filter(k => !conhecidas.includes(k)).forEach(k => avisos.push(v.nome + ": campo \"" + k + "\" não foi enviado"));
    }
    alert("Pronto! " + enviadas + " viagem(ns) enviada(s) para a nuvem." + (avisos.length ? "\n\nAvisos:\n" + avisos.join("\n") : ""));
  } catch (e) {
    alert("Erro ao enviar (" + enviadas + " enviada(s) antes do erro): " + (e.code || e.message));
  }
}

// ---- Barra de conta (topo da página) ----
const caixa = document.getElementById("conta");

function desenhar(user) {
  caixa.textContent = "";
  if (user) {
    const nome = document.createElement("span");
    nome.className = "vazio";
    nome.textContent = "Olá, " + (user.displayName || user.email);
    const sair = document.createElement("button");
    sair.className = "btn sec";
    sair.textContent = "Sair";
    sair.onclick = () => signOut(auth);
    const nuvem = document.createElement("button");
    nuvem.className = "btn sec";
    nuvem.textContent = "Enviar para a nuvem";
    nuvem.onclick = migrar;
    caixa.append(nome, nuvem, sair);
  } else {
    const entrar = document.createElement("button");
    entrar.className = "btn";
    entrar.textContent = "Entrar com Google";
    entrar.onclick = async () => {
      try {
        await signInWithPopup(auth, new GoogleAuthProvider());
      } catch (e) {
        if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
          alert("Não foi possível entrar. Código do erro: " + e.code);
        }
      }
    };
    caixa.append(entrar);
  }
}

onAuthStateChanged(auth, user => {
  window.fb.usuario = user;
  desenhar(user);
  document.dispatchEvent(new CustomEvent("fb-usuario", { detail: user }));
});

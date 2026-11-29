// Firebase: login com Google e conexão com o Firestore.
// Esta configuração NÃO é segredo (identifica o projeto). Quem protege os dados são o login e as regras do Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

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
    caixa.append(nome, sair);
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

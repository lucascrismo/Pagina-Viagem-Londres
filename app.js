const $ = id => document.getElementById(id);
const CHAVE = "viagem-londres-v1";
const NOMES = ["✈️ Passagem principal","🚌 Trecho Curitiba ⇄ São Paulo","🏨 Hospedagem","🎫 Atrações","🍽️ Alimentação","🚇 Transporte local","🛡️ Seguro viagem","📦 Outros gastos"];
const vazio = () => ({categorias: NOMES.map((n,i) => ({id:"c"+i, nome:n, itens:[]})), compras:[], comprasSemeadas:false});

function carregar(){
  try { const t = localStorage.getItem(CHAVE); if (t) return JSON.parse(t); } catch(e) {}
  return vazio();
}
// Várias viagens: cada uma guarda seus próprios dados em "dados"
const CHAVE2 = "viagens-v2";
function lerLoja(){
  try { const t = localStorage.getItem(CHAVE2); if (t) return JSON.parse(t); } catch(e) {}
  // Migração: os dados antigos viram a viagem Londres 2027
  return {viagens:[{id:"v1", nome:"Londres 2027", destino:"Londres", saida:"2027-02-06", moeda:"GBP", forma:"roundel", cor1:"#dc241f", cor2:"#0019a8", dados:carregar()}]};
}
let loja = {viagens: []}, viagem = null;   // as viagens vêm da nuvem (firebase.js)
const nuvemSalvar = (v, agora) => { if (window.fb && window.fb.salvar && v) window.fb.salvar(v, !!agora); };
function salvar(agora){ if (viagem) { viagem.dados = estado; nuvemSalvar(viagem, agora); } }

// ---- Permissões por seção (vêm da nuvem: viagem._acesso e viagem._dono) ----
const SECS_UI = ["resumo","roteiro","gastos","compras","despesas","aportes","cambio","ingressos"];
const secDe = s => s === "ingressos" ? "roteiro" : (s === "compras" ? "gastos" : s);   // Cofre usa Roteiro; Lista de compras usa Gastos
const nivelSecao = s => (viagem && viagem._acesso && viagem._acesso[secDe(s)]) || "editar";   // nenhum | ver | editar
const ehDono = () => !viagem || viagem._dono !== false;
function aplicarAcesso(){
  SECS_UI.forEach(s => document.querySelectorAll(`[data-aba="${s}"]`).forEach(b => { b.hidden = nivelSecao(s) === "nenhum"; }));
  document.querySelectorAll('[data-aba="dados"]').forEach(b => { b.hidden = !ehDono(); });
  const m = document.querySelector("[data-mais]");
  if (m) m.hidden = !(ehDono() || nivelSecao("compras") !== "nenhum" || nivelSecao("aportes") !== "nenhum" || nivelSecao("cambio") !== "nenhum");
  document.querySelectorAll("[data-ev],[data-comp]").forEach(b => { b.hidden = !ehDono(); });
  SECS_UI.forEach(s => {
    const c = $(s), ro = nivelSecao(s) !== "editar";
    c.classList.toggle("ro", ro);
    if (ro) c.querySelectorAll("input,select,textarea").forEach(i => { if (!i.closest("#conv") && !i.closest("[data-livre]")) i.disabled = true; });
  });
}

let estado = vazio(), edit = null;
// Configurações da meta: pessoas, meses restantes e saldo em caixa
const MESES = [["Até Jul/2026",0],["Ago/2026",0],["Set/2026",0],["Out/2026",0],["Nov/2026",0],["Dez/2026",1],["Jan/2027",1],["Fev/2027",1]];
// ---- Aportes por mês (AAAA-MM) ----
const MN = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const ehMes = m => /^\d{4}-\d{2}$/.test(m);
const rotuloMes = iso => MN[+iso.split("-")[1]-1] + "/" + iso.split("-")[0];
const rm = a => a.rotulo || (ehMes(a.mes) ? rotuloMes(a.mes) : a.mes);
const mesAtual = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0"); };
function mesesEntre(ini, fim){
  const out = []; let [a,m] = ini.split("-").map(Number); const [fa,fm] = fim.split("-").map(Number);
  while ((a < fa || (a === fa && m <= fm)) && out.length <= 120) { out.push(a + "-" + String(m).padStart(2,"0")); m++; if (m > 12) { m = 1; a++; } }
  return out;
}
function isoDeRotulo(s){
  const r = /(Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez)\/(\d{4})/.exec(String(s));
  return r ? r[2] + "-" + String(MN.indexOf(r[1])+1).padStart(2,"0") : null;
}
// Cria uma linha para cada mês do período; meses fora do período só saem se estiverem vazios
function ajustarAportes(){
  const g = estado.config, alvo = mesesEntre(g.inicio, g.fim), por = new Map(estado.aportes.map(a => [a.mes, a]));
  const novos = alvo.map(m => por.get(m) || {id:"a"+m, mes:m, v:Array(g.pessoas).fill(0)});
  estado.aportes.forEach(a => { if (!alvo.includes(a.mes) && totA(a) > 0) novos.push(a); });
  estado.aportes = novos.sort((x,y) => x.mes.localeCompare(y.mes));
}
function periodo(k, val){
  const g = estado.config;
  if (k === "inicio" || k === "fim") {
    if (!ehMes(val)) return;
    const n = Object.assign({}, g, {[k]: val});
    if (n.inicio > n.fim) { alert("O último mês não pode ser anterior ao primeiro."); aportes(); return; }
    if (mesesEntre(n.inicio, n.fim).length > 120) { alert("Período muito longo (máximo de 120 meses)."); aportes(); return; }
  }
  g[k] = val; ajustarAportes(); tudo();
}

const rotuloW = w => {
  const nome = String((w && w.nome) || "—").trim() || "—";
  const provedor = String((w && w.provedor) || "").trim();
  return provedor ? nome + " · " + provedor : nome;
};
const nomeW = id => rotuloW(estado.carteiras.find(w => w.id === id));
const saldoW = (w, comDesp) => (+w.usd||0) + estado.conversoes.filter(v => !v.base && v.carteira === w.id).reduce((x,v) => x+v.usd, 0) - (comDesp ? estado.despesas.filter(d => d.carteira === w.id).reduce((x,d) => x+d.usd, 0) : 0);
const totA = a => a.v.reduce((x,y) => x+(+y||0), 0);
function norm(){
  const g = estado.config = Object.assign({pessoas:2, cotacao:0, cotacaoLibra:7.3, ajuste:0}, estado.config || {});
  delete g.caixa; delete g.meses;
  if (!Array.isArray(estado.conversoes)) estado.conversoes = [];
  if (!Array.isArray(estado.despesas)) estado.despesas = [];
  normCompras();
  if (!estado.roteiro || typeof estado.roteiro !== "object") estado.roteiro = {};
  if (!Array.isArray(estado.roteiro.dias)) estado.roteiro.dias = [];
  if (!Array.isArray(estado.roteiro.passes)) estado.roteiro.passes = [];
  if (!Array.isArray(estado.roteiro.docs)) estado.roteiro.docs = [];
  if (typeof estado.roteiro.mapa !== "string") estado.roteiro.mapa = "";
  if (typeof estado.roteiro.passeEscolhido !== "string") estado.roteiro.passeEscolhido = "";
  estado.roteiro.dias.forEach(d => { if (!Array.isArray(d.itens)) d.itens = []; });
  if (!Array.isArray(estado.aportes)) estado.aportes = [];
  g.pessoas = Math.max(1, Math.min(10, Math.round(+g.pessoas) || 2));
  if (!Array.isArray(g.nomes)) g.nomes = [];
  if (g.nome1) g.nomes[0] = g.nome1;
  if (g.nome2) g.nomes[1] = g.nome2;
  delete g.nome1; delete g.nome2;
  for (let i = 0; i < g.pessoas; i++) if (!g.nomes[i]) g.nomes[i] = "Pessoa " + (i+1);
  g.nomes.length = g.pessoas;
  if (!Array.isArray(estado.carteiras)) estado.carteiras = [];
  if (g.usd !== undefined) { if (!estado.carteiras.length) estado.carteiras.push({id:"w1", nome:g.nomes[0] || "Carteira 1", usd:+g.usd || 0}); delete g.usd; }
  if (!estado.carteiras.length) estado.carteiras.push({id:"w1", nome:"Carteira 1", usd:0});
  estado.carteiras.forEach(w => {
    if (typeof w.provedor !== "string" || !w.provedor.trim()) delete w.provedor;
    else w.provedor = w.provedor.trim();
  });
  const w0 = estado.carteiras[0].id;
  [...estado.conversoes, ...estado.despesas].forEach(x => { if (!estado.carteiras.some(w => w.id === x.carteira)) x.carteira = w0; });
  estado.aportes.forEach(a => {
    if (!ehMes(a.mes)) { const iso = isoDeRotulo(a.mes); if (iso) { if (/^Até/i.test(a.mes)) a.rotulo = a.mes; a.mes = iso; } }
    delete a.futuro;
    if (!Array.isArray(a.v)) { a.v = [a.lucas || 0, a.emily || 0]; delete a.lucas; delete a.emily; }
    for (let i = 0; i < g.pessoas; i++) a.v[i] = +a.v[i] || 0;
    a.v.length = g.pessoas;
  });
  const ms = estado.aportes.map(a => a.mes).filter(ehMes).sort();
  if (!ehMes(g.inicio)) g.inicio = ms[0] || mesAtual();
  if (!ehMes(g.fim)) g.fim = ms.length ? ms[ms.length-1] : (viagem ? viagem.saida.slice(0,7) : g.inicio);
  if (g.fim < g.inicio) g.fim = g.inicio;
  ajustarAportes();
}
function definirPessoas(n){
  const g = estado.config; n = Math.max(1, Math.min(10, Math.round(n) || 1));
  if (n < g.pessoas && estado.aportes.some(a => a.v.slice(n).some(x => x > 0)) && !confirm("Reduzir o número de pessoas apaga os aportes das pessoas removidas. Continuar?")) { tudo(); return; }
  g.pessoas = n; norm(); tudo();
}
const zeroLimpo = v => Math.abs(+v||0) < 0.005 ? 0 : +v;
const U = v => zeroLimpo(v).toLocaleString("pt-BR",{style:"currency",currency:"USD"});
norm();

const R = v => zeroLimpo(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const esc = s => String(s==null?"":s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
// Total de um item: quantidade x valor x pessoas (ou o total fixo, se existir)
const total = i => (i.totalFixo!=null && i.totalFixo!=="") ? Number(i.totalFixo) : (+i.qtd||0)*(+i.valor||0)*(+i.pax||1);
const soma = (c,p) => c.itens.filter(i => p===undefined || !!i.pago===p).reduce((s,i) => s+total(i), 0);
const todos = p => estado.categorias.reduce((s,c) => s+soma(c,p), 0);
// Situação do item: pend (sem dinheiro separado), res (meta reservada),
// parcial (só parte da meta já foi separada) ou pago. Sem "valorReservado"
// no item, a parcialidade é derivada do fundo disponível (caso atual de
// Outros gastos); com o campo, ela é explícita e reutilizável em qualquer
// categoria de uma viagem futura, sem hardcode de nomes.
const ehParcial = i => !i.pago && !!(i.res && i.res.valorReservado != null);
const sit = i => i.pago ? "pago" : (ehParcial(i) ? "parcial" : (i.res ? "res" : "pend"));
const somaSit = (c,s) => c.itens.filter(i => sit(i) === s).reduce((x,i) => x+total(i), 0);
const valorReservado = i => {
  if (i.pago || !i.res) return 0;
  const t = total(i);
  if (i.res.valorReservado == null) return t;
  const v = numeroBR(i.res.valorReservado);
  return Math.min(t, Math.max(0, Number.isFinite(v) ? v : 0));
};
const faltaParcialItem = i => ehParcial(i) ? Math.max(0, total(i)-valorReservado(i)) : 0;
const somaReservado = c => c.itens.reduce((x,i) => x+valorReservado(i), 0);
const somaFaltaParcial = c => c.itens.reduce((x,i) => x+faltaParcialItem(i), 0);
const n2 = v => zeroLimpo(v).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const pct2 = v => String(Math.round((+v||0)*100)/100).replace(".", ",");
const descRes = i => {
  const r = i && i.res; if (!r) return "";
  const fonte = r.f === "reais" ? "Caixa em reais" : "Dólar · " + (r.c||[]).map(x => nomeW(x.w) + " " + pct2(x.p) + "%").join(" + ");
  return ehParcial(i) ? fonte + " · já reservado " + R(valorReservado(i)) + " de " + R(total(i)) + " · falta " + R(faltaParcialItem(i)) : fonte;
};

function calc(){
  const T=todos(), P=todos(true), g=estado.config, cot=+g.cotacao||0;
  // reservas: dinheiro separado para itens ainda não pagos
  let Rr=0, Rorf=0; const RvW={}, detalheW={};
  estado.categorias.forEach(c => c.itens.forEach(i => {
    if (!i.res || i.pago) return;
    const t = valorReservado(i);
    if (i.res.f === "reais") { Rr += t; return; }
    const cs = (i.res.c||[]).filter(x => +x.p > 0), sp = cs.reduce((x,k) => x+(+k.p), 0);
    if (!cs.length || !sp) { Rorf += t; return; }
    cs.forEach(x => {
      const v = t*(+x.p)/sp;
      if (!estado.carteiras.some(w => w.id === x.w)) { Rorf += v; return; }
      RvW[x.w] = (RvW[x.w]||0)+v;
      // Detalhamento da meta por categoria (sem nomes de itens, para não
      // expor item secreto): é a mesma parte que entra em RvW acima.
      const lista = detalheW[x.w] || (detalheW[x.w] = []);
      let linha = lista.find(z => z.id === c.id);
      if (!linha) { linha = {id:c.id, nome:c.nome, brl:0}; lista.push(linha); }
      linha.brl += v;
    });
  }));
  const Rd = Object.keys(RvW).reduce((x,k) => x+RvW[k], 0) + Rorf;
  const Cd = cot > 0 ? Rd : 0;            // sem cotação, a reserva em dólar não pode ser convertida e continua como pendente
  const C = Rr + Cd, D = T-P-C;           // D = pendente + falta de parcial explícito
  const ar = estado.aportes.reduce((x,a) => x+totA(a), 0);
  const nv = estado.conversoes.filter(v => !v.base);
  const usdTot = estado.carteiras.reduce((x,w) => x + (+w.usd||0), 0) + nv.reduce((x,v) => x+v.usd, 0);
  const deb = nv.filter(v => v.caixa).reduce((x,v) => x+v.usd*v.cotacao, 0);
  const uso=P+g.ajuste+deb, caixa=ar-uso, conv=usdTot*cot, disp=caixa+conv;
  // dólar por carteira: o gasto real (aba Despesas) consome primeiro a reserva da mesma carteira
  const carts = estado.carteiras.map(w => {
    const B = saldoW(w,false), S = estado.despesas.filter(d => d.carteira === w.id).reduce((x,d) => x+d.usd, 0);
    const RvU = cot > 0 ? (RvW[w.id]||0)/cot : 0, rem = Math.max(0, RvU-S), cur = B-S;
    const coberto = Math.min(Math.max(cur,0), rem);
    const gastoReserva = Math.min(Math.max(S,0), RvU);
    // Detalhamento da falta por categoria, na ordem de prioridade das
    // categorias: primeiro o gasto já feito consome a reserva, depois o
    // saldo atual cobre integralmente categoria por categoria. Assim a
    // falta fica concentrada onde o saldo não alcança, sem proporcional.
    let gastoRestante = gastoReserva, saldoRestante = Math.max(cur,0);
    const ordemCategoria = id => {
      const ix = estado.categorias.findIndex(c => c.id === id);
      return ix < 0 ? estado.categorias.length : ix;
    };
    const detalhe = (detalheW[w.id] || [])
      .slice()
      .sort((a,b) => ordemCategoria(a.id)-ordemCategoria(b.id))
      .map(z => {
        const usd = cot > 0 ? z.brl/cot : 0;
        const gastoUsd = Math.min(usd, gastoRestante);
        gastoRestante = Math.max(0, gastoRestante-gastoUsd);
        const metaUsd = Math.max(0, usd-gastoUsd);
        const cobertoUsd = Math.min(metaUsd, saldoRestante);
        saldoRestante = Math.max(0, saldoRestante-cobertoUsd);
        const faltaUsd = Math.max(0, metaUsd-cobertoUsd);
        return {id:z.id, nome:z.nome, brl:z.brl, usd, gastoUsd, metaUsd,
          cobertoUsd, faltaUsd,
          metaBrl:metaUsd*cot, cobertoBrl:cobertoUsd*cot, faltaBrl:faltaUsd*cot};
      });
    return {w, B, S, RvU, rem, cur, coberto, falta: Math.max(rem-Math.max(cur,0),0),
      free: Math.max(cur-rem,0), cot, gastoReserva, detalhe};
  });
  const usdAtual = carts.reduce((x,k) => x+k.cur, 0), convAtual = usdAtual*cot;
  const reservaDolar = carts.reduce((x,k) => x+k.rem, 0)*cot + (cot > 0 ? Rorf : 0);
  // Livre nunca é negativo na apresentação: insuficiência vira "falta".
  const livreReais = Math.max(caixa-Rr,0), faltaReais = Math.max(Rr-Math.max(caixa,0),0);
  const livreDolar = Math.max(convAtual-reservaDolar,0), faltaDolar = Math.max(reservaDolar-convAtual,0);
  const dispLivre = Math.max(caixa+convAtual-Rr-reservaDolar,0);
  // Cobertura das categorias por prioridade: o fundo disponível
  // (caixa em reais + dólar nas carteiras) cobre integralmente as metas
  // reservadas na ordem em que as categorias aparecem no Resumo/Gastos.
  // A falta fica concentrada na primeira meta que o fundo não alcança e,
  // se o fundo cair mais, nas metas seguintes dessa mesma ordem. Reordenar
  // as categorias muda essa prioridade. "disp" usa o dólar antes das
  // despesas porque a parte da reserva já gasta continua coberta; assim a
  // soma das faltas das categorias reconcilia com o "falta juntar".
  const coberturaIncerta = cot <= 0 && Rd > 0;
  let fundoReservas = Math.max(0, disp);
  const cobertura = estado.categorias.map(c => {
    const reservado = somaReservado(c), faltaParcial = somaFaltaParcial(c), meta = reservado+faltaParcial;
    const coberto = coberturaIncerta ? reservado : Math.min(reservado, fundoReservas);
    if (!coberturaIncerta) fundoReservas = Math.max(0, fundoReservas-coberto);
    const faltaReservar = Math.max(0,reservado-coberto);
    // faltaExibicao é a falta total da meta da categoria. No parcial
    // explícito ela soma a parte ainda não separada; no derivado, é só a
    // parte da meta que o fundo ainda não alcançou. Sem dupla contagem:
    // faltaReservarTotal usa só faltaReservar e o restante cai no pendente.
    return {id:c.id, reservado, meta, faltaParcial, coberto, faltaReservar, faltaExibicao: Math.max(0,meta-coberto)};
  });
  const faltaReservarTotal = cobertura.reduce((x,k) => x + k.faltaReservar, 0);
  const falta = coberturaIncerta ? Math.max(D-dispLivre,0)
    : Math.max(Rr+reservaDolar+D-(caixa+convAtual),0);
  const pendenteSemCobertura = Math.max(falta-faltaReservarTotal,0);
  const mA = mesAtual(), meses = estado.aportes.filter(a => ehMes(a.mes) && a.mes >= mA && a.mes <= g.fim && !totA(a)).length;
  const pm = meses ? falta/meses : 0, pp = g.pessoas ? pm/g.pessoas : 0;
  return {T,P,C,D,g,ar,uso,caixa,conv,disp,falta,meses,pm,pp,usdTot,Rr,Rd,Cd,carts,usdAtual,convAtual,reservaDolar,livreReais,livreDolar,dispLivre,RdAtivo:Cd>0,cotZero:cot<=0,temDolarRes:Rd>0,cobertura,faltaReservarTotal,faltaReais,faltaDolar,pendenteSemCobertura,coberturaIncerta};
}

const anel = pc => `<svg viewBox="0 0 80 80" class="anel" role="img" aria-label="${pc}% pago"><circle cx="40" cy="40" r="34" fill="none" stroke="var(--borda)" stroke-width="9"/><circle cx="40" cy="40" r="34" fill="none" stroke="var(--verde)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(2*Math.PI*34*pc/100).toFixed(1)} 999" transform="rotate(-90 40 40)"/><text x="40" y="46" text-anchor="middle" font-size="18" font-weight="800" fill="var(--texto)">${pc}%</text></svg>`;
const pctDe = (a,b) => b ? Math.min(100, Math.max(0, Math.round(a/b*10000)/100)) : 0;
const barra = (a,b,r,f) => `<div class="trilho" role="img" aria-label="Pago ${R(a)}${r ? ", reservado coberto " + R(r) : ""}${f ? ", falta reservar " + R(f) : ""}"><i style="width:${pctDe(a,b)}%"></i>${r ? `<i class="r" style="width:${pctDe(r,b)}%"></i>` : ""}${f ? `<i class="falta-reserva" style="width:${pctDe(f,b)}%"></i>` : ""}</div>`;
const coberturaDe = (c,k) => (c.cobertura || []).find(x => x.id === k.id) || {reservado:somaReservado(k), meta:somaReservado(k)+somaFaltaParcial(k), faltaParcial:somaFaltaParcial(k), coberto:somaReservado(k), faltaReservar:0, faltaExibicao:somaFaltaParcial(k)};
const seloParcial = cov => cov.faltaExibicao > 0.005 ? ` <span class="selo-parcial">Reserva parcial</span>` : "";
const textoCategoria = (k,cov) => {
  const p = soma(k,true), pend = somaSit(k,"pend");
  return cov.faltaExibicao > 0.005
    ? `Pago ${R(p)} · Reservado ${R(cov.coberto)} de ${R(cov.meta)} · Falta reservar ${R(cov.faltaExibicao)} · Pendente ${R(pend)}`
    : `Pago ${R(p)}${cov.meta ? " · Reservado " + R(cov.meta) : ""} · Pendente ${R(pend)}`;
};
const barraCategoria = (k,cov) => barra(soma(k,true), soma(k), cov.coberto, cov.faltaExibicao);

function resumo(){
  const ok = s => nivelSecao(s) !== "nenhum";
  if (SECS_UI.every(s => !ok(s))) {
    $("resumo").innerHTML = `<div class="card"><h2>Sem acesso</h2><p class="vazio">O dono ainda não liberou nenhuma seção desta viagem para você.</p></div>`;
    return;
  }
  const caixa = ok("gastos") && ok("aportes") && ok("cambio");
  const nSecretos = (estado.categorias || []).reduce((n, k) => n + (k.itens || []).filter(i => i.secreto).length, 0);
  const avisoSecreto = ok("gastos") && nSecretos ? `<p class="vazio" style="margin:0 0 12px">🔒 Os totais incluem ${nSecretos} ${nSecretos === 1 ? "item secreto" : "itens secretos"} que só você vê. Para as outras pessoas, os valores não incluem.</p>` : "";
  const c=calc(), g=c.g, pc=c.T?Math.round(c.P/c.T*100):0;
  const mm = v => c.meses ? R(v) : "—", dd = viagem ? contagem(viagem.saida) : 0;
  const avisos = [];
  if (c.cotZero && c.temDolarRes) avisos.push("Defina a cotação do dólar para converter as reservas em dólar.");
  if (c.faltaReais > 0.005) avisos.push("Falta reservar " + R(c.faltaReais) + " em reais para cobrir essa reserva.");
  const avisoRes = avisos.length ? `<p class="vazio" style="color:var(--vermelho)">⚠️ ${avisos.join(" ")}</p>` : "";
  const gruposCarteiras = [];
  const indiceGruposCarteiras = new Map();
  c.carts.forEach(k => {
    const nome = String((k.w && k.w.nome) || "—").trim() || "—";
    const chave = nome.toLocaleLowerCase("pt-BR");
    let grupo = indiceGruposCarteiras.get(chave);
    if (!grupo) {
      grupo = {nome, carts:[]};
      indiceGruposCarteiras.set(chave, grupo);
      gruposCarteiras.push(grupo);
    }
    grupo.carts.push(k);
  });
  const metricasCarteira = k => `<div class="carteira-nums"><span class="carteira-metrica"><small>Saldo atual</small><b>${U(k.cur)}</b></span><button type="button" class="carteira-metrica carteira-meta" data-carteira-detalhe="${esc(k.w.id)}" aria-haspopup="dialog" aria-label="Ver para onde vai a meta das reservas de ${esc(rotuloW(k.w))}: ${U(k.rem)}"><small>Meta das reservas</small><b>${U(k.rem)}</b><em>ver detalhes</em></button><span class="carteira-metrica"><small>Já coberto pelo saldo</small><b>${U(k.coberto)}</b></span>${k.falta > 0.005 ? `<button type="button" class="carteira-metrica carteira-meta carteira-falta" data-carteira-falta="${esc(k.w.id)}" aria-haspopup="dialog" aria-label="Ver onde falta juntar na carteira de ${esc(rotuloW(k.w))}: ${U(k.falta)}"><small>Falta juntar</small><b class="falta-num">${U(k.falta)}</b><em>ver detalhes</em></button>` : `<span class="carteira-metrica"><small>Falta juntar</small><b>${U(k.falta)}</b></span>`}<span class="carteira-metrica"><small>Livre para gastar</small><b>${U(k.free)}</b></span></div>`;
  const sublinhaCarteira = k => {
    const provedor = String((k.w && k.w.provedor) || "").trim() || "Carteira";
    return `<div class="carteira-sublinha"><div class="carteira-provedor">${esc(provedor)}</div>${metricasCarteira(k)}</div>`;
  };
  const carteirasCard = (c.RdAtivo && c.carts.length) ? `<div class="card"><h2>👛 Dólar por carteira</h2><p class="vazio" style="margin:6px 0 0">Meta das reservas é quanto esta carteira precisa ter separado para os gastos já reservados. Toque na meta para ver para onde vai, ou em “Falta juntar” para ver onde está faltando.</p><div class="carteiras-lista">${gruposCarteiras.map(grupo => `<section class="carteira-grupo"><h3 class="carteira-pessoa">${esc(grupo.nome)}</h3><div class="carteira-sublinhas">${grupo.carts.map(sublinhaCarteira).join("")}</div></section>`).join("")}</div></div>` : "";
  $("resumo").innerHTML =
   `<div class="hero"><div><small>${esc(viagem ? viagem.nome : "")}</small><b>${dd > 0 ? dd : "✈"}</b><span>${dd > 1 ? "Dias para a saída" : dd === 1 ? "Dia para a saída" : "Boa viagem!"}</span></div>${ok("gastos") ? anel(pc) : ""}</div>
    ${avisoSecreto}
    ${ok("gastos") ? `<div class="cards">
      <div class="card"><small>Total estimado</small><b>${R(c.T)}</b></div>
      <div class="card k-ok"><small>Já pago</small><b>${R(c.P)}</b></div>
      <div class="card k-res"><small>Reservado</small><b>${R(c.C)}</b></div>
      <div class="card k-pend"><small>Pendente</small><b>${R(c.D)}</b></div>
    </div>` : ""}
    ${caixa ? `<div class="card"><h2>Saldo disponível em caixa</h2>
      <div class="cfg">
        <label>Cotação do dólar hoje (R$)<input type="text" inputmode="decimal" autocomplete="off" data-cfg="cotacao" value="${String(g.cotacao).replace(".", ",")}"></label>
      </div>
      <table>
        <tr><td>Total arrecadado (aportes)</td><td>${R(c.ar)}</td></tr>
        <tr><td>(−) Já utilizado (pagos e compras de dólar)</td><td>${R(c.uso)}</td></tr>
        <tr><td>Caixa em reais</td><td><b>${R(c.caixa)}</b></td></tr>
        ${c.Rr ? `<tr><td>Meta reservada em reais</td><td>${R(c.Rr)}</td></tr>${c.faltaReais > 0.005 ? `<tr><td>Falta reservar em reais</td><td><b>${R(c.faltaReais)}</b></td></tr>` : ""}<tr><td>Caixa livre (R$)</td><td><b>${R(c.livreReais)}</b></td></tr>` : ""}
        <tr><td>Dólar nas carteiras (${U(c.usdAtual)}) em R$</td><td>${R(c.convAtual)}</td></tr>
        ${c.Rd && c.RdAtivo ? `<tr><td>Meta reservada em dólar</td><td>${R(c.reservaDolar)}</td></tr>${c.faltaDolar > 0.005 ? `<tr><td>Falta reservar em dólar</td><td><b>${R(c.faltaDolar)}</b></td></tr>` : ""}<tr><td>Dólar livre</td><td><b>${R(c.livreDolar)}</b></td></tr>` : ""}
        <tr><td>Saldo livre total</td><td><b>${R(c.dispLivre)}</b></td></tr>
      </table>${c.faltaReservarTotal > 0.005 ? `<p class="vazio">Depois de abater o caixa livre, faltam ${R(c.faltaReservarTotal)} para as reservas ficarem totalmente cobertas.</p>` : ""}${avisoRes}</div>
    ${carteirasCard}
    <div class="card"><h2>Quanto falta juntar</h2>
      <div class="cfg"><label>Pessoas<input type="number" min="1" step="1" inputmode="numeric" data-cfg="pessoas" value="${g.pessoas}"></label></div>
      <table>
        <tr><td>Falta reservar</td><td>${R(c.faltaReservarTotal)}</td></tr>
        <tr><td>${Math.abs(c.pendenteSemCobertura-c.D) > 0.005 ? "Pendente ainda sem cobertura" : "Pendente sem reserva"}</td><td>${R(c.pendenteSemCobertura)}</td></tr>
        <tr><td>Falta juntar</td><td><b>${R(c.falta)}</b></td></tr>
        <tr><td>Meses restantes (sem aporte)</td><td>${c.meses}</td></tr>
        <tr><td>Por mês (total)</td><td>${mm(c.pm)}</td></tr>
        <tr><td>Por pessoa, por mês</td><td><b>${mm(c.pp)}</b></td></tr>
        <tr><td>Por pessoa, até o fim</td><td>${R(g.pessoas?c.falta/g.pessoas:0)}</td></tr>
      </table></div>` : ""}
    ${ok("gastos") ? `<div class="card"><h2>Por categoria</h2>${estado.categorias.map(k => { const cov = coberturaDe(c,k); return `<div style="margin-top:14px"><div class="topo"><span>${esc(k.nome)}${seloParcial(cov)}</span><b>${R(soma(k))}</b></div>${barraCategoria(k,cov)}<small class="vazio">${textoCategoria(k,cov)}</small></div>`; }).join("")}</div>` : ""}`;
}

// Quadradinho da meta: mostra, por categoria, para onde vai a reserva da
// carteira. Só lê os dados (calc) — não altera nada. Agrupar por categoria
// evita expor nome de item secreto.
function abrirDetalheCarteira(id){
  const k = calc().carts.find(x => x.w.id === id);
  const dlg = $("dcarteira");
  if (!k || !dlg) return;
  const linhas = (k.detalhe || []).filter(z => Math.abs(z.brl) > 0.005);
  const somaExibida = linhas.reduce((x,z) => x + Math.round(z.usd*100), 0)
    - Math.round((k.gastoReserva || 0)*100);
  const notaArredondamento = somaExibida !== Math.round(k.rem*100)
    ? `<p class="vazio">Somando as linhas já arredondadas pode dar 1 centavo de diferença; o total é o valor exato da meta.</p>` : "";
  $("dcarteira_t").textContent = "Para onde vai a reserva de " + rotuloW(k.w);
  $("dcarteira_corpo").innerHTML = linhas.length
    ? `<p class="vazio">Meta das reservas: <b>${U(k.rem)}</b> (${R(k.rem*k.cot)}), usando a cotação de ${R(k.cot)} por US$ 1.</p>
       <div class="dcarteira-lista">${linhas.map(z => `<div class="dcarteira-linha"><span>${esc(z.nome)}</span><b>${U(z.usd)} <small>(${R(z.brl)})</small></b></div>`).join("")}
       ${k.gastoReserva > 0.005 ? `<div class="dcarteira-linha"><span>Já gasto nesta carteira</span><b>−${U(k.gastoReserva)} <small>(−${R(k.gastoReserva*k.cot)})</small></b></div>` : ""}
       <div class="dcarteira-linha dcarteira-total"><span>Total da meta</span><b>${U(k.rem)} <small>(${R(k.rem*k.cot)})</small></b></div></div>${notaArredondamento}`
    : `<p class="vazio">Nenhuma reserva em dólar nesta carteira por enquanto. Meta das reservas: <b>${U(k.rem)}</b>.</p>`;
  if (!dlg.open) dlg.showModal();
  $("dcarteira_x").focus();
}

// Quadradinho da falta: mostra, por categoria e na ordem de prioridade,
// quanto da meta desta carteira o saldo atual já cobre e onde ainda falta.
// Só lê os dados (calc) — não altera nada.
function abrirFaltaCarteira(id){
  const k = calc().carts.find(x => x.w.id === id);
  const dlg = $("dcarteira");
  if (!k || !dlg) return;
  const linhas = (k.detalhe || []).filter(z => Math.abs(z.metaUsd) > 0.005 || Math.abs(z.faltaUsd) > 0.005);
  const comFalta = linhas.filter(z => z.faltaUsd > 0.005);
  const nomesFalta = comFalta.map(z => z.nome);
  const listaNomes = nomesFalta.length > 1
    ? nomesFalta.slice(0,-1).join(", ") + " e " + nomesFalta[nomesFalta.length-1]
    : (nomesFalta[0] || "");
  const resumo = !comFalta.length
    ? "Nada faltando nesta carteira: o saldo cobre todas as reservas."
    : comFalta.length === 1
      ? `Toda a falta está em ${listaNomes}.`
      : `A falta está em ${listaNomes}.`;
  const somaFaltaExibida = linhas.reduce((x,z) => x + Math.round(z.faltaUsd*100), 0);
  const somaCobertoExibida = linhas.reduce((x,z) => x + Math.round(z.cobertoUsd*100), 0);
  const notaArredondamento = (somaFaltaExibida !== Math.round(k.falta*100) || somaCobertoExibida !== Math.round(k.coberto*100))
    ? `<p class="vazio">Somando as linhas já arredondadas pode dar 1 centavo de diferença; os totais são os valores exatos.</p>` : "";
  $("dcarteira_t").textContent = "Onde falta juntar — " + rotuloW(k.w);
  $("dcarteira_corpo").innerHTML = linhas.length
    ? `<p class="vazio"><b>${esc(resumo)}</b> Falta juntar <b>${U(k.falta)}</b> (${R(k.falta*k.cot)}), usando a cotação de ${R(k.cot)} por US$ 1. O saldo atual cobre as categorias nesta ordem.</p>
       <div class="dcarteira-lista">${linhas.map(z => `<div class="dcarteira-falta-linha">
         <div class="dcarteira-linha"><span>${esc(z.nome)}</span><b class="${z.faltaUsd > 0.005 ? "falta-num" : ""}">${z.faltaUsd > 0.005 ? "Falta " + U(z.faltaUsd) : "Coberto"}</b></div>
         <small class="vazio">Meta ${U(z.metaUsd)} (${R(z.metaBrl)}) · Coberto pelo saldo ${U(z.cobertoUsd)} (${R(z.cobertoBrl)}) · Falta ${U(z.faltaUsd)} (${R(z.faltaBrl)})</small>
       </div>`).join("")}
       <div class="dcarteira-total-resumo"><span><small>Total da meta</small><b>${U(k.rem)}</b></span><span><small>Coberto</small><b>${U(k.coberto)}</b></span><span><small>Falta</small><b class="falta-num">${U(k.falta)}</b></span></div></div>${notaArredondamento}`
    : `<p class="vazio">Nenhuma reserva em dólar nesta carteira por enquanto. Falta juntar: <b>${U(k.falta)}</b>.</p>`;
  if (!dlg.open) dlg.showModal();
  $("dcarteira_x").focus();
}
$("dcarteira_x").onclick = () => $("dcarteira").close();
$("dcarteira_fechar").onclick = () => $("dcarteira").close();
$("dcarteira").addEventListener("click", e => { if (e.target === $("dcarteira")) $("dcarteira").close(); });

function aportes(){
  const g = estado.config, mA = mesAtual(), c = calc();
  const ar = estado.aportes.reduce((x,a) => x+totA(a), 0), meta = c.T, pc = meta ? Math.min(100, Math.round(ar/meta*100)) : 0;
  const mes = a => {
    const st = a.mes === mA ? "atual" : (ehMes(a.mes) && a.mes < mA ? "passado" : "futuro");
    const chip = st === "atual" ? `<span class="chip ok">Mês atual</span>` : (st === "futuro" && !totA(a) ? `<span class="chip">A juntar</span>` : "");
    return `<div class="mes ${st}"><div class="topo"><span class="tit"><b>${esc(rm(a))}</b>${chip}</span><b class="mtot" id="at_${a.id}">${R(totA(a))}</b></div>
      <div class="cfg">${g.nomes.map((n,i) => `<label>${esc(n)}<input type="number" step="any" inputmode="decimal" data-ap="${a.id}|${i}" value="${a.v[i] || ""}" placeholder="0"></label>`).join("")}</div></div>`;
  };
  $("aportes").innerHTML =
   `<div class="hero md"><div><small>💰 Total arrecadado</small><b id="tt">${R(ar)}</b><small id="ap_pct">${meta ? pc + "% do custo estimado de " + R(meta) : "Soma dos aportes de todas as pessoas"}</small></div><span id="ap_anel">${meta ? anel(pc) : ""}</span></div>
    <div class="cards">${g.nomes.map((n,i) => `<div class="card"><small>${esc(n)}</small><b id="tc_${i}"></b></div>`).join("")}</div>
    <div class="card"><h2>📅 Aportes mensais</h2>
      <p class="vazio">Informe quanto cada pessoa depositou em cada mês. Editar um mês não altera os outros. Meses a partir do mês atual, ainda sem valor, contam como meses restantes.</p>
      ${estado.aportes.map(mes).join("")}</div>
    <details class="card"><summary><b>⚙️ Período e pessoas</b></summary>
      <div class="cfg">
        <label>Primeiro mês<input type="month" data-cp="inicio" value="${g.inicio}"></label>
        <label>Último mês<input type="month" data-cp="fim" value="${g.fim}"></label>
        <label>Número de pessoas<input type="number" min="1" max="10" step="1" inputmode="numeric" data-cfg="pessoas" value="${g.pessoas}"></label>
      </div>
      <div class="cfg">${g.nomes.map((n,i) => `<label>Nome da pessoa ${i+1}<input data-nome="${i}" value="${esc(n)}"></label>`).join("")}</div>
      <p class="vazio">Cada mês do período vira um cartão e cada pessoa vira um campo. Se você encurtar o período, meses que já têm valor não são apagados.</p></details>`;
  aportesTotais();
}
function aportesTotais(){
  estado.config.nomes.forEach((n,i) => { const e = $("tc_"+i); if (e) e.textContent = R(estado.aportes.reduce((x,a) => x+(+a.v[i]||0), 0)); });
  const ar = estado.aportes.reduce((x,a) => x+totA(a), 0), meta = calc().T, pc = meta ? Math.min(100, Math.round(ar/meta*100)) : 0;
  if ($("tt")) $("tt").textContent = R(ar);
  if ($("ap_pct")) $("ap_pct").textContent = meta ? pc + "% do custo estimado de " + R(meta) : "Soma dos aportes de todas as pessoas";
  if ($("ap_anel")) $("ap_anel").innerHTML = meta ? anel(pc) : "";
}

const fmt = d => d ? d.split("-").reverse().join("/") : "—";

function grafico(cv){
  const L = [...cv].sort((a,b) => (a.data||"").localeCompare(b.data||""));
  if (L.length < 2) return `<p class="vazio">Registre ao menos 2 compras para ver o gráfico.</p>`;
  const vals = L.map(x => x.cotacao), mn = Math.min(...vals), mx = Math.max(...vals), pad = (mx-mn)||1;
  const W=600, H=220, m=36, X = i => m+i*(W-2*m)/(L.length-1), Y = v => H-m-8-(v-mn)/pad*(H-2*m-24);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Cotação de cada compra de dólar">
    <line x1="${m}" y1="${H-m}" x2="${W-m}" y2="${H-m}" stroke="var(--borda)"/>
    <polyline points="${L.map((x,i) => X(i).toFixed(1)+","+Y(x.cotacao).toFixed(1)).join(" ")}" fill="none" stroke="var(--azul)" stroke-width="2"/>
    ${L.map((x,i) => `<circle cx="${X(i)}" cy="${Y(x.cotacao)}" r="4" fill="var(--azul)"/><text x="${X(i)}" y="${Y(x.cotacao)-10}" font-size="12" text-anchor="middle" fill="var(--texto)">${x.cotacao.toFixed(2)}</text><text x="${X(i)}" y="${H-12}" font-size="11" text-anchor="middle" fill="var(--suave)">${x.data ? fmt(x.data).slice(0,5) : i+1}</text>`).join("")}
  </svg>`;
}

function dolar(){
  const g=estado.config, cv=estado.conversoes, c=calc();
  const optsW = estado.carteiras.map(w => `<option value="${w.id}">${esc(rotuloW(w))}</option>`).join("");
  const totU = cv.reduce((x,v) => x+v.usd, 0), totR = cv.reduce((x,v) => x+v.usd*v.cotacao, 0), med = totU ? totR/totU : 0;
  const hoje = new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const ini = n => esc(String(n || "?").trim().charAt(0).toUpperCase());
  $("dolar_a").innerHTML =
   `<div class="hero md"><div><small>💵 Saldo em dólar</small><b>${U(c.usdTot)}</b><small>${g.cotacao > 0 ? "≈ " + R(c.usdTot*g.cotacao) + " na cotação de " + R(g.cotacao) : "Defina a cotação no Resumo"}</small></div><div class="lado"><small>Cotação média</small><b>${R(med)}</b><small>${cv.length} ${cv.length === 1 ? "compra" : "compras"}</small></div></div>
    <div class="cards"><div class="card"><small>Total comprado</small><b>${U(totU)}</b></div><div class="card k-ok"><small>Total em reais</small><b>${R(totR)}</b></div></div>`;
  $("dolar").innerHTML =
   `<div class="card"><h2>👛 Carteiras em dólar</h2>
      <p class="vazio">Cada carteira é um saldo em um banco, conta ou provedor que você preencher. A mesma pessoa pode ter mais de uma carteira; ao registrar compra, despesa ou reserva, escolha exatamente em qual saldo o dinheiro está.</p>
      ${estado.carteiras.map(w => `<div class="cart wal"><div class="av">${ini(w.nome)}</div><div class="wal-c"><div class="cfg cfg-alinhada">
        <label>Pessoa / nome da carteira<input data-cw="${w.id}|nome" value="${esc(w.nome)}"></label>
        <label>Onde está o saldo? (banco/conta/provedor)<input data-cw="${w.id}|provedor" placeholder="Ex.: nome do banco/conta" value="${esc(w.provedor || "")}"></label>
        <label>Saldo base (US$)<input type="number" step="any" inputmode="decimal" data-cw="${w.id}|usd" value="${w.usd}"></label></div>
        <div class="topo" style="margin-top:8px"><span class="vazio">Saldo com compras em ${esc(rotuloW(w))}</span><b>${U(saldoW(w))}</b></div>
        <button class="st" data-wdel="${w.id}" style="margin-top:8px">Excluir carteira</button></div></div>`).join("")}
      <button class="add" data-wadd="1">+ Adicionar carteira</button>
      <p class="vazio">O saldo base já inclui as compras marcadas como "no saldo". Só as compras novas alteram o dólar e o caixa em reais.</p>
      <details><summary class="vazio">Avançado: ajuste de conciliação</summary>
        <div class="cfg"><label>Ajuste (R$)<input type="number" step="any" inputmode="decimal" data-cfg="ajuste" value="${g.ajuste}"></label></div>
        <p class="vazio">Pequena diferença entre o dólar que saiu do caixa e o que foi pago no cartão em dólar. Serve só para o saldo em caixa bater com a planilha antiga. Pode ficar como está.</p></details></div>
    <div class="card"><h2>🛒 Registrar compra de dólar</h2>
      <div class="cfg cfg-alinhada">
        <label>Data<input type="date" id="cv_data" value="${hoje}"></label>
        <label>Quantidade (US$)<input type="number" step="any" inputmode="decimal" id="cv_usd"></label>
        <label>Cotação do dia (R$)<input type="number" step="any" inputmode="decimal" id="cv_cot"></label>
        <label>Em qual carteira está entrando esse dólar?<select id="cv_cart" required><option value="" disabled selected>Escolha a carteira…</option>${optsW}</select></label>
      </div>
      <label class="chk"><input type="checkbox" id="cv_caixa" checked> Pago com o saldo em reais (desconta do caixa)</label>
      <div class="acoes"><button class="btn" id="cv_add">Registrar compra</button></div></div>
    <div class="card"><h2>🧾 Compras registradas</h2>
      ${cv.length ? `<div class="lista-c">${cv.map(x => `<div class="compra"><div><b>${U(x.usd)}</b> <small class="vazio">a ${R(x.cotacao)}</small>
          <small class="vazio" style="display:block">${x.base ? "No saldo inicial" : fmt(x.data)} · ${esc(nomeW(x.carteira))}</small></div>
          <div class="dir"><b>${R(x.usd*x.cotacao)}</b><button class="st" data-dc="${x.id}" aria-label="Excluir compra">✕</button></div></div>`).join("")}</div>`
        : `<p class="vazio">Nenhuma compra registrada.</p>`}</div>
    <div class="card"><h2>📈 Cotação de cada compra</h2>${grafico(cv)}</div>`;
}

function addCv(){
  const u = +$("cv_usd").value, c = +$("cv_cot").value, carteira = $("cv_cart").value;
  if (!(u>0 && c>0)) { alert("Informe a quantidade em dólar e a cotação."); return; }
  if (!estado.carteiras.some(w => w.id === carteira)) { alert("Escolha em qual carteira está entrando esse dólar."); return; }
  estado.conversoes.push({id:"v"+Date.now(), data:$("cv_data").value, usd:u, cotacao:c, caixa:$("cv_caixa").checked, carteira, base:false});
  tudo();
}

// ---- Conversor de moedas (cotações de referência da API Frankfurter) ----
const MOEDAS = ["USD","BRL","GBP","EUR","CAD","AUD","CHF","JPY","ARS","MXN"];
const CK = "viagem-londres-cambio";
const cb = {de:"GBP", para:"USD", valor:1, taxa:0, info:"", manual:""};
const lerCache = () => { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch(e) { return {}; } };

function conversor(){
  const op = v => MOEDAS.map(m => `<option ${m===v?"selected":""}>${m}</option>`).join("");
  $("conv").innerHTML =
   `<div class="card"><h2>💱 Conversor de moedas</h2>
      <div class="cfg">
        <label>Valor<input type="number" step="any" inputmode="decimal" id="cb_val" value="${cb.valor}"></label>
        <label>De<select id="cb_de">${op(cb.de)}</select></label>
        <label>Para<select id="cb_para">${op(cb.para)}</select></label>
      </div>
      <div class="acoes"><button class="btn sec" id="cb_troca">⇄ Inverter</button><button class="btn sec" id="cb_atu">Atualizar cotação</button></div>
      <div class="resbox"><p id="cb_res" style="font-size:1.4rem;margin:0 0 4px"></p>
      <p id="cb_info" class="vazio" style="margin:0"></p></div>
      <label style="display:block;margin-top:12px;font-size:.85rem;color:var(--suave)">Cotação manual (opcional, ex.: a do seu banco/conta)<input class="man" type="number" step="any" inputmode="decimal" id="cb_man" value="${cb.manual}"></label>
    </div>`;
  conversorRes();
}

function conversorRes(){
  const man = +cb.manual > 0, t = man ? +cb.manual : cb.taxa;
  const f = (v,d) => v.toLocaleString("pt-BR",{minimumFractionDigits:d,maximumFractionDigits:d});
  $("cb_res").innerHTML = t ? `<b>${cb.valor.toLocaleString("pt-BR")} ${cb.de} = ${f(cb.valor*t,2)} ${cb.para}</b>` : "—";
  $("cb_info").textContent = (t ? `1 ${cb.de} = ${t.toLocaleString("pt-BR",{maximumFractionDigits:6})} ${cb.para}. ` : "") + (man ? "Usando a cotação manual." : cb.info);
}

async function buscar(){
  const par = cb.de+"-"+cb.para;
  if (cb.de === cb.para) { cb.taxa = 1; cb.info = ""; conversorRes(); return; }
  cb.info = "Buscando cotação…"; conversorRes();
  try {
    const r = await fetch(`https://api.frankfurter.dev/v2/rate/${cb.de.toLowerCase()}/${cb.para.toLowerCase()}`);
    if (!r.ok) throw 0;
    const d = await r.json();
    if (!(d.rate > 0)) throw 0;
    cb.taxa = d.rate; cb.info = `Cotação de referência de ${fmt(d.date)} (Frankfurter). Não é cotação ao vivo.`;
    const c = lerCache(); c[par] = {rate:d.rate, date:d.date};
    try { localStorage.setItem(CK, JSON.stringify(c)); } catch(e) {}
  } catch(e) {
    const c = lerCache()[par];
    if (c) { cb.taxa = c.rate; cb.info = `Sem conexão: usando a última cotação salva (${fmt(c.date)}).`; }
    else { cb.taxa = 0; cb.info = "Sem conexão e sem cotação salva. Digite a cotação manual."; }
  }
  conversorRes();
}

$("conv").addEventListener("change", e => {
  if (e.target.id==="cb_de" || e.target.id==="cb_para") { cb.de = $("cb_de").value; cb.para = $("cb_para").value; buscar(); }
});
$("conv").addEventListener("input", e => {
  if (e.target.id==="cb_val") { cb.valor = +e.target.value || 0; conversorRes(); }
  if (e.target.id==="cb_man") { cb.manual = e.target.value; conversorRes(); }
});
$("conv").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id==="cb_troca") { [cb.de, cb.para] = [cb.para, cb.de]; conversor(); buscar(); }
  if (b.id==="cb_atu") buscar();
});

// ---- Despesas ao vivo na viagem ----
const DCATS = ["Alimentação","Transporte","Compras em geral"];
const dp = {moeda:"GBP", tu:0, tb:0, man:false, infoU:"", infoB:""};
const M = (v,m) => Number(v).toLocaleString("pt-BR",{style:"currency",currency:m});

async function obterTaxa(de, para){
  if (de === para) return {rate:1, date:""};
  const par = de+"-"+para;
  try {
    const r = await fetch(`https://api.frankfurter.dev/v2/rate/${de.toLowerCase()}/${para.toLowerCase()}`);
    if (!r.ok) throw 0;
    const d = await r.json(); if (!(d.rate > 0)) throw 0;
    const c = lerCache(); c[par] = {rate:d.rate, date:d.date};
    try { localStorage.setItem(CK, JSON.stringify(c)); } catch(e) {}
    return {rate:d.rate, date:d.date};
  } catch(e) { const c = lerCache()[par]; return c ? {rate:c.rate, date:c.date, cache:true} : null; }
}

function despForm(){
  const hoje = new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  $("dp_form").innerHTML =
   `<div class="card"><h2>➕ Registrar despesa</h2>
      <div class="cfg">
        <label>Data<input type="date" id="dp_data" value="${hoje}"></label>
        <label>Categoria<select id="dp_cat">${DCATS.map(k => `<option>${k}</option>`).join("")}</select></label>
        <label>Moeda<select id="dp_moeda">${MOEDAS.map(m => `<option ${m===dp.moeda?"selected":""}>${m}</option>`).join("")}</select></label>
        <label>Carteira<select id="dp_cart">${estado.carteiras.map(w => `<option value="${w.id}">${esc(rotuloW(w))}</option>`).join("")}</select></label>
      </div>
      <label style="display:block;margin-top:10px;font-size:.85rem;color:var(--suave)">Descrição (opcional)<input class="man" id="dp_desc" placeholder="Ex.: café da manhã"></label>
      <div class="cfg">
        <label>Valor<input type="number" step="any" inputmode="decimal" id="dp_val"></label>
        <label>Cotação → US$<input type="number" step="any" inputmode="decimal" id="dp_tu"></label>
        <label>Cotação US$ → R$<input type="number" step="any" inputmode="decimal" id="dp_tb"></label>
      </div>
      <p id="dp_info" class="vazio"></p>
      <div class="resbox"><p id="dp_prev" style="font-size:1.2rem;margin:0"></p></div>
      <div class="acoes"><button class="btn" id="dp_add">Registrar despesa</button><button class="btn sec" id="dp_auto">Usar cotações automáticas</button></div>
    </div>`;
}

function despPrev(){
  const v = +$("dp_val").value || 0, tu = +$("dp_tu").value || 0, tb = +$("dp_tb").value || 0, usd = v*tu;
  $("dp_prev").textContent = v && tu ? `≈ ${U(usd)}` + (tb ? ` ≈ ${R(usd*tb)}` : "") : "—";
}

function despCampos(){
  $("dp_tu").value = dp.tu || ""; $("dp_tb").value = dp.tb || "";
  $("dp_info").textContent = `Cotação → US$: ${dp.infoU}. US$ → R$: ${dp.infoB}.`;
  despPrev();
}

async function despAuto(forcar){
  dp.man = false;
  const a = await obterTaxa(dp.moeda, "USD");
  if (a) { dp.tu = a.rate; dp.infoU = a.cache ? `última salva (${fmt(a.date)})` : (a.date ? `automática (${fmt(a.date)})` : "1 para 1"); }
  else { dp.tu = 0; dp.infoU = "Indisponível, digite manualmente"; }
  if (!forcar && estado.config.cotacao > 0) { dp.tb = estado.config.cotacao; dp.infoB = "Cotação do dólar do Resumo"; }
  else {
    const b = await obterTaxa("USD", "BRL");
    if (b) { dp.tb = b.rate; dp.infoB = b.cache ? `última salva (${fmt(b.date)})` : `automática (${fmt(b.date)})`; }
    else { dp.tb = 0; dp.infoB = "Indisponível, digite manualmente"; }
  }
  despCampos();
}

function addDesp(){
  const v = +$("dp_val").value, tu = +$("dp_tu").value, tb = +$("dp_tb").value;
  if (!(v>0 && tu>0 && tb>0)) { alert("Informe o valor e as duas cotações."); return; }
  const usd = v*tu;
  estado.despesas.push({id:"d"+Date.now(), data:$("dp_data").value, desc:$("dp_desc").value.trim(), cat:$("dp_cat").value, moeda:$("dp_moeda").value, valor:v, taxaUsd:tu, taxaBrl:tb, usd, brl:usd*tb, carteira:$("dp_cart").value, manual:dp.man});
  $("dp_val").value = ""; $("dp_desc").value = ""; despPrev(); tudo();
}

const EMO_D = {"Alimentação":"🍽️","Transporte":"🚌","Compras em geral":"🛍️"};
function despesas(){
  const sc = $("dp_cart");
  if (sc) { const v = sc.value; sc.innerHTML = estado.carteiras.map(w => `<option value="${w.id}">${esc(rotuloW(w))}</option>`).join(""); sc.value = estado.carteiras.some(w => w.id === v) ? v : estado.carteiras[0].id; }
  const dsp = estado.despesas, c = calc(), cot = estado.config.cotacao;
  const soma2 = (l,k) => l.reduce((x,d) => x+d[k], 0);
  const totU = soma2(dsp,"usd"), totB = soma2(dsp,"brl"), rest = c.usdTot - totU;
  const ord = [...dsp].sort((a,b) => (b.data||"").localeCompare(a.data||"") || b.id.localeCompare(a.id));
  const grupos = [];
  ord.forEach(d => { const k = d.data || ""; let g = grupos.find(x => x.k === k); if (!g) { g = {k, l: []}; grupos.push(g); } g.l.push(d); });
  $("dp_topo").innerHTML =
   `<div class="hero md"><div><small>💵 Dólar restante</small><b>${U(rest)}</b><small>${cot > 0 ? "≈ " + R(rest*cot) : "Defina a cotação no Resumo"}</small></div><div class="lado"><small>Gasto na viagem</small><b>${R(totB)}</b><small>${U(totU)}</small></div></div>
    ${estado.carteiras.length > 1 ? `<div class="cards">${estado.carteiras.map(w => `<div class="card"><small>Carteira ${esc(rotuloW(w))}</small><b>${U(saldoW(w,true))}</b>${cot > 0 ? `<small>≈ ${R(saldoW(w,true)*cot)}</small>` : ""}${(c.carts.find(k => k.w.id === w.id) || {rem:0}).rem > 0.005 ? `<small>🔖 reservado ${U(c.carts.find(k => k.w.id === w.id).rem)}</small>` : ""}</div>`).join("")}</div>` : ""}`;
  $("dp_lista").innerHTML =
   `<div class="card"><h2>🗂️ Por categoria</h2>
      ${DCATS.map(k => { const l = dsp.filter(d => d.cat===k), t = soma2(l,"usd"); return `<div class="cat"><div class="topo"><span>${EMO_D[k] || ""} ${k}</span><b>${R(soma2(l,"brl"))}</b></div>${barra(t, totU)}<small class="vazio">${U(t)}</small></div>`; }).join("")}
    </div>
    <div class="card"><h2>🧾 Despesas lançadas</h2>
      ${grupos.length ? grupos.map(g => `<div class="dia-h"><span>${g.k ? fmt(g.k) : "Sem data"}</span><span>${R(soma2(g.l,"brl"))}</span></div><div class="lista-c">${g.l.map(d => `<div class="compra"><div>${EMO_D[d.cat] || ""} ${esc(d.desc || d.cat)}
          <small class="vazio" style="display:block">${esc(d.cat)}${estado.carteiras.length > 1 ? " · " + esc(nomeW(d.carteira)) : ""}${d.manual ? " · cotação manual" : ""}</small>
          <small class="vazio" style="display:block">${M(d.valor,d.moeda)} → ${U(d.usd)}</small></div>
          <div class="dir"><b>${R(d.brl)}</b><button class="st" data-dd="${d.id}" aria-label="Excluir despesa">✕</button></div></div>`).join("")}</div>`).join("") : `<p class="vazio">Nenhuma despesa lançada.</p>`}
    </div>`;
}

$("dp_form").addEventListener("change", e => {
  if (e.target.id === "dp_moeda") { dp.moeda = e.target.value; despAuto(false); }
});
$("dp_form").addEventListener("input", e => {
  if (e.target.id === "dp_tu" || e.target.id === "dp_tb") dp.man = true;
  if (["dp_val","dp_tu","dp_tb"].includes(e.target.id)) despPrev();
});

// ---- Roteiro ----
const RES = {pend:"Falta reservar", passe:"Reservar no passe", ok:"Reservado"};
let rfiltro = "", rfp = "", rpAberto = false, rpCard = false, rdiaSel = "";
const DSEM = ["DOM","SEG","TER","QUA","QUI","SEX","SÁB"];
// só links https (nada de javascript: ou outros esquemas)
const linkOk = v => { try { return new URL(String(v).trim()).protocol === "https:"; } catch (e) { return false; } };
const lk = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, u => `<a href="${u}" target="_blank" rel="noopener">link</a>`);
const chaveHora = i => { const m = /(\d{1,2}):(\d{2})/.exec(i.hora || ""); return m ? m[1].padStart(2,"0") + ":" + m[2] : "99:99"; };
const rotuloDia = d => { const [a,m,x] = d.data.split("-").map(Number); return DSEM[new Date(a,m-1,x).getDay()] + " " + String(x).padStart(2,"0") + "/" + String(m).padStart(2,"0"); };

function roteiro(){
  const r = estado.roteiro, n = estado.config.pessoas, mo = viagem ? viagem.moeda : "GBP";
  const L = v => M(v, mo), tot = i => (+i.preco||0) * n, soma = l => l.reduce((x,i) => x+tot(i), 0);
  const dias = [...r.dias].sort((a,b) => a.data.localeCompare(b.data));
  const pagos = dias.flatMap(d => d.itens).filter(i => +i.preco > 0);
  const inc = (i,p) => !!(i.pass && i.pass[p.id]);
  const pe = r.passes.find(p => p.id === r.passeEscolhido) || null;
  const chipsDe = i => pe ? (inc(i,pe) ? [pe] : []) : r.passes.filter(p => +i.preco > 0 || (i.pass && p.id in i.pass));
  const totalAv = soma(pagos), foraPe = pe ? soma(pagos.filter(i => !inc(i,pe))) : 0;
  const mel = r.passes.map(p => ({p, dif: soma(pagos.filter(i => inc(i,p))) - p.preco})).sort((a,b) => b.dif - a.dif)[0];
  const its = dias.flatMap(d => d.itens), cont = k => its.filter(i => i.res === k).length;
  if (rfp && !r.passes.some(p => p.id === rfp)) rfp = "";
  const filt = rfiltro || rfp, pfs = pe ? [pe] : r.passes, passeF = r.passes.find(p => p.id === rfp);
  const okF = i => (!rfiltro || i.res === rfiltro) && (!passeF || inc(i, passeF));
  const hj = new Date(Date.now() - new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const todosDias = !!filt || rdiaSel === "todos";
  const sel = dias.find(d => d.id === rdiaSel) || dias.find(d => d.data >= hj) || dias[dias.length-1];
  const mostrar = todosDias ? dias.filter(d => !filt || d.itens.some(okF)) : (sel ? [sel] : []);
  const curto = d => { const t = rotuloDia(d); return t.charAt(0) + t.slice(1,3).toLowerCase() + " " + t.slice(4,6); };
  const blocoDia = d => {
    const ord = [...d.itens].filter(okF).sort((a,b) => chaveHora(a).localeCompare(chaveHora(b)));
    const nPass = pe ? d.itens.filter(i => inc(i,pe)).length : 0, aParte = soma(pe ? d.itens.filter(i => !inc(i,pe)) : d.itens);
    return `<section class="dia">
      <div class="topo"><h2>${rotuloDia(d)}${d.titulo ? " – " + esc(d.titulo) : ""}</h2><button class="st" data-rdia="${d.id}" aria-label="Editar dia">✎</button></div>
      <div class="resdia"><span class="pill">📍 ${d.itens.length} ${d.itens.length === 1 ? "parada" : "paradas"}</span>${pe ? `<span class="pill">🎟 ${nPass} No passe</span>` : ""}<span class="pill">💷 ${L(aParte)}${pe ? " À parte" : ""}</span></div>
      ${ord.length ? ord.map((i,k) => `<div class="par"><div class="trilha"><div class="pin ${i.res ? "r-" + i.res : "r-0"}">${k+1}</div>${k < ord.length-1 ? `<div class="linha"></div>` : ""}</div>
        <div class="pcard"><div>
          <button class="nome" data-ritem="${d.id}|${i.id}"><span class="hora">${esc(i.hora||"")}</span>${i.secreto ? "🔒 " : ""}${esc(i.nome)}</button>
          <div class="chips">${i.res ? `<span class="chip rs-${i.res}">${RES[i.res]}</span>` : ""}${i.ing ? (linkOk(i.ing.link) ? `<a class="chip ok" href="${esc(i.ing.link.trim())}" target="_blank" rel="noopener noreferrer">🎫 Ingresso</a>` : `<span class="chip">🎫 Sem link</span>`) : ""}${chipsDe(i).map(p => `<button class="chip ${inc(i,p) ? "ok" : ""}" data-pc="${d.id}|${i.id}|${p.id}">${esc(p.nome)} ${inc(i,p) ? "☑" : "☐"}</button>`).join("")}</div>
          ${i.duracao || i.obs ? `<small class="vazio" style="display:block;margin-top:4px">${esc(i.duracao||"")}${i.duracao && i.obs ? " · " : ""}${lk(i.obs||"")}</small>` : ""}</div>
          <span class="preco">${+i.preco <= 0 ? "Gratuito" : pe && inc(i,pe) ? "No passe" : L(tot(i))}</span></div></div>`).join("") : `<p class="vazio">Nenhuma parada neste dia.</p>`}
      <button class="st" data-radd="${d.id}">+ Item</button>
    </section>`;
  };
  const mm = (r.mapa || "").match(/google\.[a-z.]+\/maps\/d\/.*[?&]mid=([^&]+)/);
  const urlMapa = (r.mapa || "").trim(), earth = /^https:\/\/earth\.google\.com\//.test(urlMapa);
  const mapa = !r.mapa ? `<p class="vazio">Nenhum mapa vinculado.</p>`
    : !linkOk(urlMapa) ? `<p class="vazio">O link do mapa precisa começar com https://. Use "Trocar link".</p>`
    : mm ? `<iframe class="mapa" loading="lazy" allowfullscreen src="https://www.google.com/maps/d/embed?mid=${encodeURIComponent(mm[1])}"></iframe>`
    : earth ? `<div class="acoes" style="margin-top:6px"><button class="btn" data-mapaver="1">🌍 Ver mapa aqui</button><a class="btn sec" href="${esc(urlMapa)}" target="_blank" rel="noopener noreferrer">Abrir no Google Earth ↗</a></div><p class="vazio" style="margin:8px 0 0">O mapa é criado e editado no próprio Google Earth. O que você alterar lá aparece aqui na próxima vez que abrir.</p>`
    : `<a class="btn" href="${esc(urlMapa)}" target="_blank" rel="noopener noreferrer">Abrir mapa do roteiro</a>`;
  $("roteiro").innerHTML =
   `<div class="card"><div class="topo"><h2>Filtrar roteiro</h2>${filt ? `<button class="st" data-rf="">Mostrar todos</button>` : ""}</div>
      <div class="chips" style="margin-top:8px">${Object.keys(RES).map(k => `<button class="chip rs-${k} ${rfiltro === k ? "sel" : ""}" data-rf="${k}">${RES[k]}: ${cont(k)}</button>`).join("")}${pfs.map(p => `<button class="chip rs-pass ${rfp === p.id ? "sel" : ""}" data-rfp="${p.id}">No ${esc(p.nome)}: ${its.filter(i => inc(i,p)).length}</button>`).join("")}</div>
      <p class="vazio" style="margin:8px 0 0">Toque para filtrar. Você pode combinar um status de reserva com um passe.</p></div>
    <div class="card"><div class="topo"><h2>Mapa</h2><button class="st" data-rmapa="1">${r.mapa ? "Trocar link" : "Vincular mapa"}</button></div>${mapa}</div>
    <div class="dias">${dias.map(d => `<button class="chip ${!todosDias && sel && d.id === sel.id ? "on" : ""}" data-rds="${d.id}">${curto(d)}</button>`).join("")}<button class="chip ${todosDias ? "on" : ""}" data-rds="todos">Todos</button></div>
    ${mostrar.map(blocoDia).join("")}
    <button class="add" data-rnd="1" style="margin-bottom:12px">+ Adicionar dia</button>
    <details class="card" id="rp_card" ${rpCard ? "open" : ""}><summary><b>🎟 Ingressos e passes</b></summary>
      ${pe ? `<table>
        <tr><td>Passe escolhido: <b>${esc(pe.nome)}</b> <button class="st" data-rptroca="1">Trocar</button></td><td>${L(pe.preco)}</td></tr>
        <tr><td>Atrações fora do passe</td><td>${L(foraPe)}</td></tr>
        <tr><td><b>Custo total estimado</b></td><td><b>${L(pe.preco + foraPe)}</b></td></tr>
        <tr><td>Se tudo fosse avulso</td><td>${L(totalAv)}</td></tr>
        <tr><td>Economia com o passe</td><td><b>${L(totalAv - pe.preco - foraPe)}</b></td></tr>
      </table>` : `<p style="margin:8px 0">${mel ? `Melhor opção hoje: <b>${esc(mel.p.nome)}</b> (${mel.dif > 0 ? "economiza " + L(mel.dif) + " frente ao avulso" : "o avulso compensa mais"}).` : "Adicione um passe para comparar com os ingressos avulsos."}</p>`}
      <details id="rp_det" ${rpAberto || !pe ? "open" : ""}><summary class="vazio">Comparar passes</summary>
        ${r.passes.length ? `<div style="overflow-x:auto"><table><tr><th>Passe</th><th>Elegíveis</th><th>Preço</th><th>Resultado</th><th></th></tr>
          ${r.passes.map(p => { const el = soma(pagos.filter(i => inc(i,p))), dif = el - p.preco, esco = r.passeEscolhido === p.id;
            return `<tr><td><button class="nome" data-rpe="${p.id}">${esc(p.nome)}</button></td><td>${L(el)}</td><td>${L(p.preco)}</td><td>${dif > 0 ? "Passe economiza " + L(dif) : "Avulso compensa " + L(-dif)}</td><td><button class="st ${esco ? "pago" : ""}" data-rpx="${p.id}">${esco ? "Escolhido" : "Escolher"}</button></td></tr>`; }).join("")}
        </table></div>` : ""}
        <button class="add" data-rpa="1">+ Adicionar passe</button>
        <p class="vazio">O preço do passe é para o grupo todo, nos dias necessários. Toque no nome do passe para editar ou excluir. Toque em "Escolhido" para desfazer a escolha.</p>
      </details></details>`;
}

// ---- Cofre de ingressos: itens do Roteiro que precisam de ingresso + documentos avulsos ----
function ingressos(){
  const r = estado.roteiro, q = ($("ing_busca").value || "").trim().toLowerCase(), f = $("ing_filtro").value;
  const dias = [...r.dias].sort((a,b) => a.data.localeCompare(b.data));
  const comLink = x => linkOk(x.link);
  const passa = (txt, x) => (!q || txt.toLowerCase().includes(q)) && (!f || (f === "com") === comLink(x));
  const linha = (titulo, sub, x, acao) => `<div class="ing"><div class="ing-t"><b>${titulo}</b>${sub ? `<small class="vazio" style="display:block">${sub}</small>` : ""}${x.nota ? `<small class="vazio" style="display:block">${esc(x.nota)}</small>` : ""}</div>
      <div class="dir">${comLink(x) ? `<a class="btn" href="${esc(x.link.trim())}" target="_blank" rel="noopener noreferrer">Abrir</a>` : `<span class="chip">Sem link</span>`}${acao}</div></div>`;
  const porDia = dias.map(d => {
    const its = d.itens.filter(i => i.ing && passa([i.nome, d.titulo || "", rotuloDia(d), i.ing.nota || ""].join(" "), i.ing)).sort((a,b) => chaveHora(a).localeCompare(chaveHora(b)));
    return its.length ? `<div class="dia-h"><span>${rotuloDia(d)}${d.titulo ? " – " + esc(d.titulo) : ""}</span><span>${its.length}</span></div>
      <div class="card lista-c">${its.map(i => linha((i.secreto ? "🔒 " : "") + esc(i.nome), esc(i.hora || ""), i.ing, `<button class="st" data-ritem="${d.id}|${i.id}" aria-label="Editar item">✎</button>`)).join("")}</div>` : "";
  }).join("");
  const docs = r.docs.filter(x => passa([x.nome, x.nota || ""].join(" "), x));
  const nIt = dias.reduce((n,d) => n + d.itens.filter(i => i.ing).length, 0);
  $("ing_lista").innerHTML =
    (porDia || (nIt ? `<p class="vazio">Nenhum ingresso encontrado com esse filtro.</p>` : `<div class="card"><p class="vazio">Nenhuma atração do Roteiro precisa de ingresso ainda. Ao criar ou editar uma atração, marque <b>🎫 Precisa de ingresso</b> e, se quiser, cole o link do PDF.</p></div>`)) +
    `<div class="dia-h"><span>📎 Outros documentos</span><span>${docs.length}</span></div>
     <div class="card">${docs.length ? `<div class="lista-c">${docs.map(x => linha(esc(x.nome), "", x, `<button class="st" data-dged="${x.id}" aria-label="Editar documento">✎</button>`)).join("")}</div>` : `<p class="vazio">Passagens, voucher do hotel, seguro e outros documentos ficam aqui.</p>`}
     <button class="add" data-dgadd="1">+ Adicionar documento</button></div>`;
}
let dgEd = null;
function abrirDoc(id){
  const x = id ? estado.roteiro.docs.find(d => d.id === id) : null;
  dgEd = x;
  $("dg_t").textContent = x ? "Editar documento" : "Novo documento";
  $("dg_nome").value = x ? x.nome : ""; $("dg_link").value = x ? (x.link || "") : ""; $("dg_nota").value = x ? (x.nota || "") : "";
  $("dg_exc").hidden = !x; $("dg").showModal();
}
$("dg_sal").onclick = () => {
  const nome = $("dg_nome").value.trim(), link = $("dg_link").value.trim();
  if (!nome) { $("dg_nome").focus(); return; }
  if (link && !linkOk(link)) { alert("O link precisa começar com https://"); $("dg_link").focus(); return; }
  const x = dgEd || {id: "g" + Date.now()};
  Object.assign(x, {nome, link, nota: $("dg_nota").value.trim()});
  if (!dgEd) estado.roteiro.docs.push(x);
  $("dg").close(); tudo();
};
$("dg_can").onclick = () => $("dg").close();
$("dg_exc").onclick = () => { if (!confirm("Excluir este documento do cofre?")) return; estado.roteiro.docs = estado.roteiro.docs.filter(x => x !== dgEd); $("dg").close(); tudo(); };
$("ing_busca").addEventListener("input", ingressos);
$("ing_filtro").addEventListener("change", ingressos);
document.addEventListener("change", e => { if (e.target.id === "di_ing") $("di_ing_box").hidden = !e.target.checked; });

let ri = null, rdSel = null;
function abrirItem(did, iid){
  const d = estado.roteiro.dias.find(x => x.id === did), it = iid ? d.itens.find(x => x.id === iid) : null;
  ri = {d, it};
  $("di_t").textContent = it ? "Editar item" : "Novo item em " + rotuloDia(d);
  $("di_hora").value = it ? (it.hora||"") : ""; $("di_nome").value = it ? it.nome : ""; $("di_dur").value = it ? (it.duracao||"") : "";
  $("di_preco").value = it && it.preco ? it.preco : ""; $("di_obs").value = it ? (it.obs||"") : "";
  $("di_passes").innerHTML = estado.roteiro.passes.length
    ? `<p class="vazio" style="margin:12px 0 0">Passes turísticos</p>` + estado.roteiro.passes.map(p => {
        const v = it && it.pass && p.id in it.pass ? (it.pass[p.id] ? "1" : "0") : "";
        return `<label>${esc(p.nome)}<select data-pid="${p.id}"><option value="">Não se aplica</option><option value="1" ${v === "1" ? "selected" : ""}>Incluso no passe</option><option value="0" ${v === "0" ? "selected" : ""}>Não incluso</option></select></label>`; }).join("")
    : `<p class="vazio">Cadastre um passe no quadro de passes para marcar a inclusão.</p>`;
  $("di_res").value = it ? (it.res || "") : "";
  $("di_ing").checked = !!(it && it.ing);
  $("di_ing_link").value = it && it.ing ? (it.ing.link || "") : "";
  $("di_ing_nota").value = it && it.ing ? (it.ing.nota || "") : "";
  $("di_ing_box").hidden = !$("di_ing").checked;
  $("di_secreto").checked = !!(it && it.secreto);
  $("di_secreto_box").hidden = false;
  $("di_exc").hidden = !it; $("di").showModal();
}
$("di_sal").onclick = () => {
  const nome = $("di_nome").value.trim(); if (!nome) { $("di_nome").focus(); return; }
  if (!confirmaSegredo(ri.it, $("di_secreto").checked)) return;
  let ing = null;
  if ($("di_ing").checked) {
    const link = $("di_ing_link").value.trim();
    if (link && !linkOk(link)) { alert("O link do ingresso precisa começar com https://"); $("di_ing_link").focus(); return; }
    ing = {link, nota: $("di_ing_nota").value.trim()};
  }
  const it = ri.it || {id:"r" + Date.now()}, pass = {};
  $("di_passes").querySelectorAll("select").forEach(c => { if (c.value !== "") pass[c.dataset.pid] = c.value === "1"; });
  Object.assign(it, {hora:$("di_hora").value.trim(), nome, duracao:$("di_dur").value.trim(), preco:+$("di_preco").value || 0, obs:$("di_obs").value.trim(), pass, res:$("di_res").value});
  if (ing) it.ing = ing; else delete it.ing;
  if ($("di_secreto").checked) it.secreto = true; else delete it.secreto;
  if (!ri.it) ri.d.itens.push(it);
  $("di").close(); tudo();
};
$("di_can").onclick = () => $("di").close();
$("di_exc").onclick = () => { if (confirm("Excluir este item?")) { ri.d.itens = ri.d.itens.filter(x => x !== ri.it); $("di").close(); tudo(); } };

function abrirDia(id){
  rdSel = id ? estado.roteiro.dias.find(x => x.id === id) : null;
  let data = rdSel ? rdSel.data : (viagem ? viagem.saida : "");
  const ult = estado.roteiro.dias.map(d => d.data).sort().pop();
  if (!rdSel && ult) { const [a,m,x] = ult.split("-").map(Number), t = new Date(a,m-1,x+1); data = t.getFullYear() + "-" + String(t.getMonth()+1).padStart(2,"0") + "-" + String(t.getDate()).padStart(2,"0"); }
  $("dy_t").textContent = rdSel ? "Editar dia" : "Novo dia";
  $("dy_data").value = data; $("dy_tit").value = rdSel ? (rdSel.titulo||"") : ""; $("dy_exc").hidden = !rdSel; $("dy").showModal();
}
$("dy_sal").onclick = () => {
  const data = $("dy_data").value, titulo = $("dy_tit").value.trim();
  if (!data) { alert("Informe a data do dia."); return; }
  if (rdSel) Object.assign(rdSel, {data, titulo}); else estado.roteiro.dias.push({id:"y" + Date.now(), data, titulo, itens:[]});
  $("dy").close(); tudo();
};
$("dy_can").onclick = () => $("dy").close();
$("dy_exc").onclick = () => { if (confirm("Excluir este dia e todos os itens dele?")) { estado.roteiro.dias = estado.roteiro.dias.filter(x => x !== rdSel); $("dy").close(); tudo(); } };

$("roteiro").addEventListener("toggle", e => { if (e.target.id === "rp_det") rpAberto = e.target.open; if (e.target.id === "rp_card") rpCard = e.target.open; }, true);

function editarMapa(){
  const u = prompt("Cole o link do mapa (Google Earth, Meu Mapas ou outro):", estado.roteiro.mapa || "");
  if (u === null) return;
  const v = u.trim();
  if (v && !linkOk(v)) { alert("O link do mapa precisa começar com https://"); return; }
  estado.roteiro.mapa = v; tudo();
}
// Janela com o mapa do Google Earth dentro do site (se o Google bloquear, há o botão para abrir em nova aba)
function abrirMapa(){
  const u = (estado.roteiro.mapa || "").trim();
  if (!linkOk(u)) return;
  $("dm_ext").href = u; $("dm_f").src = u; $("dmapa").showModal();
}
$("dm_x").onclick = () => $("dmapa").close();
$("dmapa").addEventListener("close", () => { $("dm_f").src = "about:blank"; });
function novoPasse(){
  const nome = prompt("Nome do passe (ex.: London Pass):"); if (!nome || !nome.trim()) return;
  const preco = parseFloat((prompt("Preço do passe para o grupo, na moeda local:") || "").replace(",", ".")) || 0;
  estado.roteiro.passes.push({id:"p" + Date.now(), nome:nome.trim(), preco}); tudo();
}
function editarPasse(id){
  const p = estado.roteiro.passes.find(x => x.id === id);
  const v = prompt(`Preço de ${p.nome} para o grupo. Digite "excluir" para remover o passe.`, p.preco);
  if (v === null) return;
  if (v.trim().toLowerCase() === "excluir") estado.roteiro.passes = estado.roteiro.passes.filter(x => x !== p);
  else p.preco = parseFloat(v.replace(",", ".")) || 0;
  tudo();
}

// ---- Lista de compras ----
// Fica em estado.compras e é gravada no documento/permissão de Gastos (ver firebase.js).
// Assim, viagens antigas sem o campo abrem normalmente e não é preciso criar regra nova no Firestore.
const COMPRA_STATUS = {pesquisar:"Pesquisar", quero:"Quero comprar", comprado:"Comprado", desistiu:"Desistiu"};
const COMPRA_PRIORIDADE = {obrigatorio:"Obrigatório", quero:"Quero muito", "se-sobrar":"Se sobrar dinheiro"};
let compraEd = null, compraFiltro = "";

function numeroBR(v){
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = String(v).trim().replace(/[£\s]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
const compraQtd = i => { const q = numeroBR(i && i.qtd); return q != null && q > 0 ? q : 1; };
const compraValor = (i, campo) => { const v = numeroBR(i && i[campo]); return v != null && v >= 0 ? v : null; };
function compraTotais(lista){
  const itens = Array.isArray(lista) ? lista : [];
  let estimadoAtivos = 0, comprado = 0, restante = 0;
  itens.forEach(i => {
    if (!i || i.status === "desistiu") return;
    const q = compraQtd(i), est = compraValor(i, "estimado"), pago = compraValor(i, "pago");
    if (i.status === "comprado") {
      comprado += q * (pago != null ? pago : (est || 0));
      estimadoAtivos += q * (est != null ? est : (pago || 0));
    } else {
      restante += q * (est || 0);
      estimadoAtivos += q * (est || 0);
    }
  });
  return {estimadoAtivos, comprado, restante, projetado: comprado + restante};
}
function itensSugeridosCompras(){
  const base = [
    ["Blusa do Harry Potter","p0","Loja Harry Potter (Studio Tour, Plataforma 9¾ ou Oxford Street)","2027-02-09","quero",1,45,55,"Estimativa de planejamento: moletom oficial em torno de £45. Escolher conforme modelo e preço."],
    ["Camiseta do Harry Potter","p0","Loja Harry Potter (Studio Tour, Plataforma 9¾ ou Oxford Street)","2027-02-09","quero",1,25,30,"Estimativa de planejamento: camiseta oficial em torno de £25. Escolher conforme modelo e preço."],
    ["Camiseta da M&M's","p0","M&M's World, Leicester Square","2027-02-08","quero",1,21,25,"Estimativa de planejamento: camisetas da loja em torno de £19 a £21."],
    ["Lego temático de Londres","p0","LEGO Store, Leicester Square","2027-02-08","quero",1,35,40,"Estimativa pelo LEGO Architecture London (21034), £34,99. Conferir o tamanho para a mala de mão; há opções menores mais baratas."],
    ["Ímãs e chaveiros de Londres","casal","Lojas de souvenirs","2027-02-12","quero",6,4,5,"Estimativa de planejamento: 6 itens a £4 cada. Ajustar a quantidade durante a viagem."],
    ["Óculos Meta Ray-Ban Gen 3 (sem tela)","p0","Sunglass Hut, Oxford Street","2027-02-08","quero",1,409,null,"Gen 3 sem tela, a partir de £409 no Reino Unido. O modelo com tela é o Meta Ray-Ban Display, outro produto. Comparar armação, cor e tipo de lente na loja."],
    ["Perfume Creed Himalaya","p0","Creed, Mayfair","2027-02-08","quero",1,220,310,"Preço estimado do frasco de 50 ml; máximo corresponde ao de 100 ml. Conferir o limite de líquidos da mala de mão."],
    ["Flat cap de tweed","p0","Loja de chapéus em Londres","2027-02-11","quero",2,35,40,"Provavelmente 2, talvez 3 conforme o preço; um deles é para o tio."],
    ["Globo de neve pequeno","casal","Loja de souvenirs","2027-02-12","quero",1,12,15,"Estimativa de planejamento para modelo pequeno. Só comprar se o volume impresso na caixa for de até 100 ml, por causa da mala de mão."],
    ["Bule e canequinha da Disney","casal","Disney Store, Oxford Street","2027-02-11","quero",1,60,65,"Estimativa de planejamento: bule Madame Samovar em torno de £41 + caneca Zip em torno de £16 a £19, se encontrar."],
    ["Pijama de inverno","p0","Primark, Oxford Street","2027-02-11","quero",1,15,15,"Estimativa de planejamento: conjuntos longos/fleece da Primark UK em torno de £13 a £15. Procurar um parecido com o trazido dos Estados Unidos."],
    ["Brinquedo ou lembrancinha da Hamleys","casal","Hamleys, Regent Street","2027-02-11","se-sobrar",1,15,20,"Estimativa de planejamento para lembrancinha. Escolher na loja, conforme o dinheiro restante."],
    ["Tênis Nike","p0","Nike, Oxford Circus","2027-02-11","se-sobrar",1,80,100,"Estimativa de planejamento para modelo em promoção. Só se o preço compensar."],
    ["Jogo de tabuleiro","casal","Orcs Nest ou Waterstones","2027-02-12","se-sobrar",1,30,40,"Estimativa de planejamento para jogo pequeno/médio. Item de oportunidade, conforme o dinheiro restante e o espaço na mala de mão."]
  ];
  return base.map((x, i) => ({id:"sugerido-" + (i + 1), nome:x[0], para:x[1], loja:x[2], dia:x[3], prioridade:x[4], qtd:x[5], estimado:x[6], maximo:x[7], status:"pesquisar", pago:null, link:"", obs:x[8], sugerido:true}));
}
function normCompras(){
  const tinhaLista = Array.isArray(estado.compras);
  if (!tinhaLista) {
    const nomeViagem = viagem ? String(viagem.nome || "") + " " + String(viagem.destino || "") : "";
    if (!estado.comprasSemeadas && /londres/i.test(nomeViagem)) {
      estado.compras = itensSugeridosCompras();
      estado.comprasSemeadas = true;
    } else estado.compras = [];
  } else if (estado.compras.length) estado.comprasSemeadas = true;
  const ids = new Set();
  estado.compras = estado.compras.filter(i => i && typeof i === "object").map((i, idx) => {
    if (i.id === "sugerido-6" && i.nome === "Óculos Meta" && numeroBR(i.estimado) === 409 && String(i.obs || "") === "Comparar modelo, cor e tipo de lente na loja.") {
      i = Object.assign({}, i, {nome:"Óculos Meta Ray-Ban Gen 3 (sem tela)", obs:"Gen 3 sem tela, a partir de £409 no Reino Unido. O modelo com tela é o Meta Ray-Ban Display, outro produto. Comparar armação, cor e tipo de lente na loja."});
    }
    let id = String(i.id || ("compra-" + (idx + 1)));
    while (ids.has(id)) id += "-" + (idx + 1);
    ids.add(id);
    const limpo = v => v == null ? null : (numeroBR(v) >= 0 ? numeroBR(v) : null);
    return {
      id,
      nome: String(i.nome || "Item sem nome"),
      para: String(i.para || "p0"),
      loja: String(i.loja || ""),
      dia: /^\d{4}-\d{2}-\d{2}$/.test(i.dia || "") ? i.dia : "",
      prioridade: ["obrigatorio","quero","se-sobrar"].includes(i.prioridade) ? i.prioridade : "quero",
      qtd: (() => { const q = numeroBR(i.qtd); return q != null && q > 0 ? q : 1; })(),
      estimado: limpo(i.estimado),
      maximo: limpo(i.maximo),
      status: ["pesquisar","quero","comprado","desistiu"].includes(i.status) ? i.status : "pesquisar",
      pago: limpo(i.pago),
      link: String(i.link || ""),
      obs: String(i.obs || ""),
      sugerido: !!i.sugerido
    };
  });
}
const nomeParaCompra = para => {
  if (para === "casal") return "Casal";
  if (para === "presente") return "Presente";
  const m = /^p(\d+)$/.exec(para || "");
  return m ? (estado.config.nomes[+m[1]] || ("Pessoa " + (+m[1] + 1))) : "Não definido";
};
const libra = v => v == null ? "—" : M(v, "GBP");
function cotacoesCompras(){
  const libraR = numeroBR(estado.config && estado.config.cotacaoLibra);
  const dolarR = numeroBR(estado.config && estado.config.cotacao);
  return {
    libra: libraR != null && Number.isFinite(libraR) && libraR > 0 ? libraR : null,
    dolar: dolarR != null && Number.isFinite(dolarR) && dolarR > 0 ? dolarR : null
  };
}
function conversaoLibra(valorGBP, classe){
  const v = numeroBR(valorGBP), c = cotacoesCompras();
  if (v == null || !Number.isFinite(v) || v < 0 || !c.libra || !c.dolar) return "";
  const reais = v * c.libra, dolares = reais / c.dolar;
  if (!Number.isFinite(reais) || !Number.isFinite(dolares)) return "";
  return `<small class="conv${classe ? " " + classe : ""}">≈ ${U(dolares)} · ≈ ${R(reais)}</small>`;
}
function compras(){
  const el = $("compras");
  if (!el) return;
  const lista = estado.compras || [], t = compraTotais(lista);
  const ordemStatus = {pesquisar:0, quero:1, comprado:2, desistiu:3};
  const ordemPrioridade = {obrigatorio:0, quero:1, "se-sobrar":2};
  const visiveis = lista.filter(i => !compraFiltro || (compraFiltro === "ativos" ? i.status !== "desistiu" : i.status === compraFiltro))
    .sort((a,b) => (ordemStatus[a.status] - ordemStatus[b.status]) || String(a.dia || "9999").localeCompare(String(b.dia || "9999")) || (ordemPrioridade[a.prioridade] - ordemPrioridade[b.prioridade]) || a.nome.localeCompare(b.nome, "pt-BR"));
  const faltamSugeridos = itensSugeridosCompras().some(s => !lista.some(i => i.id === s.id));
  const linha = i => {
    const q = compraQtd(i), est = compraValor(i, "estimado"), pago = compraValor(i, "pago");
    const principal = i.status === "comprado" ? (pago != null ? pago : est) : est;
    return `<div class="compra-item ${i.status}">
      <div>
        <button class="nome" data-compra-nome="${esc(i.id)}">${esc(i.nome)}</button>
        <div class="compra-meta">
          <span class="chip s-${i.status}">${COMPRA_STATUS[i.status]}</span>
          <span class="chip p-${i.prioridade}">${COMPRA_PRIORIDADE[i.prioridade]}</span>
          <span class="chip">Para: ${esc(nomeParaCompra(i.para))}</span>
          ${q !== 1 ? `<span class="chip">Qtd.: ${q.toLocaleString("pt-BR")}</span>` : ""}
          ${i.dia ? `<span class="chip">Dia: ${fmt(i.dia)}</span>` : ""}
          ${i.loja ? `<span class="chip">${esc(i.loja)}</span>` : ""}
        </div>
        ${i.obs ? `<small class="vazio" style="display:block;margin-top:6px">${esc(i.obs)}</small>` : ""}
        <div class="compra-acoes">
          <button class="st" data-compra-editar="${esc(i.id)}">Editar</button>
          ${i.status !== "comprado" && i.status !== "desistiu" ? `<button class="st" data-compra-status="${esc(i.id)}">Marcar comprado</button>` : ""}
          ${i.status === "comprado" ? `<button class="st" data-compra-status="${esc(i.id)}">Voltar para quero comprar</button>` : ""}
          ${linkOk(i.link) ? `<a class="st" href="${esc(i.link.trim())}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">Abrir link</a>` : ""}
        </div>
      </div>
      <div class="compra-precos">
        <b>${principal == null ? "Sem preço" : libra(q * principal)}</b>
        ${principal == null ? "" : conversaoLibra(q * principal)}
        ${q !== 1 && principal != null ? `<small>${libra(principal)} cada</small>` : ""}
        ${i.status === "comprado" && pago != null && est != null ? `<small>Estimado: ${libra(q * est)}</small>` : ""}
        ${compraValor(i, "maximo") != null ? `<small>Máximo: ${libra(q * compraValor(i, "maximo"))}</small>` : ""}
      </div>
    </div>`;
  };
  const cot = cotacoesCompras();
  const avisoCotacao = cot.libra && cot.dolar ? "" : `<p class="vazio" style="margin:0">Informe cotações válidas da libra e do dólar para ver as conversões.</p>`;
  el.innerHTML =
   `<div class="hero md"><div><small>🛍️ Lista de compras</small><b>${libra(t.projetado)}</b>${conversaoLibra(t.projetado, "conv-hero")}<small>Total projetado em libras</small></div><div class="lado"><small>Restante estimado</small><b>${libra(t.restante)}</b>${conversaoLibra(t.restante, "conv-hero")}</div></div>
    <div class="card compra-cotacoes">
      <div class="cfg">
        <label>Cotação da libra hoje (R$)<input type="text" inputmode="decimal" autocomplete="off" data-cfg="cotacaoLibra" value="${textoNumero(estado.config.cotacaoLibra)}" placeholder="Ex.: 7,30"></label>
        <label>Cotação do dólar hoje (R$)<input type="text" inputmode="decimal" autocomplete="off" data-cfg="cotacao" value="${textoNumero(estado.config.cotacao)}" placeholder="Ex.: 5,88"></label>
      </div>
      <p class="vazio" style="margin:0">Conversões apenas para referência: £ × cotação da libra = R$; depois R$ ÷ cotação do dólar = US$. A cotação do dólar é a mesma do Resumo.</p>
      ${avisoCotacao}
    </div>
    <div class="cards">
      <div class="card"><small>Estimado dos itens ativos</small><b>${libra(t.estimadoAtivos)}</b>${conversaoLibra(t.estimadoAtivos)}</div>
      <div class="card k-ok"><small>Já comprado</small><b>${libra(t.comprado)}</b>${conversaoLibra(t.comprado)}</div>
      <div class="card k-pend"><small>Restante estimado</small><b>${libra(t.restante)}</b>${conversaoLibra(t.restante)}</div>
    </div>
    <div class="card">
      <div class="topo"><h2>Itens</h2><span class="vazio">${lista.length} ${lista.length === 1 ? "item" : "itens"}</span></div>
      <div class="cfg"><label>Mostrar<select id="compra_filtro">
        <option value="">Todos</option><option value="ativos">Ativos</option>
        ${Object.keys(COMPRA_STATUS).map(k => `<option value="${k}"${compraFiltro === k ? " selected" : ""}>${COMPRA_STATUS[k]}</option>`).join("")}
      </select></label></div>
      ${visiveis.length ? visiveis.map(linha).join("") : `<p class="vazio">Nenhum item neste filtro.</p>`}
      <button class="add" data-compra-add="1">+ Adicionar item</button>
      ${faltamSugeridos ? `<button class="add" data-compra-sugeridos="1">Adicionar itens sugeridos que faltam</button>` : ""}
      <p class="vazio">Itens marcados como “Desistiu” não entram nos totais. Marcar como comprado não lança gasto automaticamente; o primeiro lançamento em Gastos continua sendo revisado separadamente.</p>
    </div>`;
  const filtro = $("compra_filtro");
  filtro.value = compraFiltro;
  filtro.addEventListener("change", () => { compraFiltro = filtro.value; compras(); aplicarAcesso(); });
}
function opcoesParaCompra(selecionado){
  const pessoas = estado.config.nomes.map((n, i) => ["p" + i, n]);
  return [["", "Não definido"], ...pessoas, ["casal", "Casal"], ["presente", "Presente"]]
    .map(([v, t]) => `<option value="${v}"${v === selecionado ? " selected" : ""}>${esc(t)}</option>`).join("");
}
const textoNumero = v => v == null ? "" : String(v).replace(".", ",");
function abrirCompra(id){
  compraEd = id ? estado.compras.find(i => i.id === id) : null;
  const i = compraEd || {nome:"", para:"p0", loja:"", dia:"", prioridade:"quero", qtd:1, estimado:null, maximo:null, status:"pesquisar", pago:null, link:"", obs:""};
  $("dc_titulo").textContent = compraEd ? "Editar item da lista" : "Novo item da lista";
  $("dc_nome").value = i.nome || "";
  $("dc_para").innerHTML = opcoesParaCompra(i.para || "p0");
  $("dc_qtd").value = textoNumero(compraQtd(i));
  $("dc_loja").value = i.loja || "";
  $("dc_dia").value = i.dia || "";
  $("dc_prioridade").value = i.prioridade || "quero";
  $("dc_estimado").value = textoNumero(compraValor(i, "estimado"));
  $("dc_maximo").value = textoNumero(compraValor(i, "maximo"));
  $("dc_status").value = i.status || "pesquisar";
  $("dc_pago").value = textoNumero(compraValor(i, "pago"));
  $("dc_link").value = i.link || "";
  $("dc_obs").value = i.obs || "";
  $("dc_excluir").hidden = !compraEd;
  $("dcompra").showModal();
}
function lerPrecoCompra(id, rotulo){
  const v = numeroBR($(id).value);
  if (Number.isNaN(v) || (v != null && v < 0)) { alert("Informe um valor válido para " + rotulo + ". Use vírgula para os centavos, por exemplo 39,90."); $(id).focus(); return undefined; }
  return v;
}
$("dc_salvar").onclick = () => {
  const nome = $("dc_nome").value.trim();
  if (!nome) { $("dc_nome").focus(); return; }
  const qtd = numeroBR($("dc_qtd").value);
  if (qtd == null || Number.isNaN(qtd) || qtd <= 0) { alert("Informe uma quantidade maior que zero."); $("dc_qtd").focus(); return; }
  const estimado = lerPrecoCompra("dc_estimado", "o preço estimado"); if (estimado === undefined) return;
  const maximo = lerPrecoCompra("dc_maximo", "o preço máximo"); if (maximo === undefined) return;
  const pago = lerPrecoCompra("dc_pago", "o preço pago"); if (pago === undefined) return;
  const link = $("dc_link").value.trim();
  if (link && !linkOk(link)) { alert("O link precisa começar com https://"); $("dc_link").focus(); return; }
  const item = compraEd || {id:"compra-" + Date.now()};
  Object.assign(item, {
    nome, para:$("dc_para").value, qtd, loja:$("dc_loja").value.trim(), dia:$("dc_dia").value,
    prioridade:$("dc_prioridade").value, estimado, maximo, status:$("dc_status").value, pago,
    link, obs:$("dc_obs").value.trim()
  });
  if (!compraEd) estado.compras.push(item);
  $("dcompra").close(); tudo();
};
$("dc_cancelar").onclick = () => $("dcompra").close();
$("dc_excluir").onclick = () => {
  if (!compraEd || !confirm("Excluir este item da lista de compras?")) return;
  estado.compras = estado.compras.filter(i => i !== compraEd);
  $("dcompra").close(); tudo();
};
function alternarCompra(id){
  const i = estado.compras.find(x => x.id === id);
  if (!i) return;
  i.status = i.status === "comprado" ? "quero" : "comprado";
  tudo();
}
function adicionarSugeridos(){
  const existentes = new Set(estado.compras.map(i => i.id));
  const novos = itensSugeridosCompras().filter(i => !existentes.has(i.id));
  if (!novos.length) { alert("Os itens sugeridos já estão na lista."); return; }
  estado.compras.push(...novos);
  estado.comprasSemeadas = true;
  tudo();
}

function gastos(){
  const c = calc();
  $("gastos").innerHTML = estado.categorias.map(cat => { const cov = coberturaDe(c,cat); return `<section class="card">
      <div class="topo"><h2>${esc(cat.nome)}${seloParcial(cov)}</h2><b>${R(soma(cat))}</b></div>${barraCategoria(cat,cov)}<small class="vazio" style="display:block;margin-top:4px">${textoCategoria(cat,cov)}</small>
      ${cat.itens.length ? cat.itens.map(i =>
        `<div class="item">
          <button class="nome" data-ed="${cat.id}|${i.id}">${i.secreto ? "🔒 " : ""}${esc(i.nome)}<small>${esc(i.obs)}</small>${i.res && !i.pago ? `<small>🔖 ${esc(descRes(i))}</small>` : ""}</button>
          <span>${R(total(i))}</span>
          <button class="st ${sit(i) === "pago" ? "pago" : (sit(i) === "res" || sit(i) === "parcial") ? "res" : ""}" data-st="${cat.id}|${i.id}">${{pago:"Pago", res:"Reservado", parcial:"Reservado parcial", pend:"Pendente"}[sit(i)]}</button>
        </div>`).join("") : `<p class="vazio">Nenhum item ainda.</p>`}
      <button class="add" data-add="${cat.id}">+ Adicionar item</button>
    </section>`; }).join("");
}

function redesenhar(){ resumo(); gastos(); compras(); roteiro(); aportes(); dolar(); despesas(); ingressos(); aplicarAcesso(); }
function tudo(){ salvar(); redesenhar(); }

function abas(a){
  if (a === "dados" && !ehDono()) return;
  if (a !== "dados" && nivelSecao(a) === "nenhum" && SECS_UI.some(s => nivelSecao(s) !== "nenhum")) return;
  ["resumo","gastos","compras","roteiro","aportes","cambio","despesas","ingressos","dados"].forEach(x => { $(x).hidden = x!==a; });
  document.querySelectorAll("#abas button, #mais button").forEach(b => b.classList.toggle("on", b.dataset.aba===a || (!!b.dataset.mais && ["compras","aportes","cambio","dados"].includes(a))));
  $("mais").hidden = true; window.scrollTo(0, 0);
}

function abrir(cid, iid){
  const c = estado.categorias.find(x => x.id===cid);
  const it = iid ? c.itens.find(x => x.id===iid) : null;
  edit = {c, it};
  $("dt").textContent = it ? "Editar item" : "Novo item em " + c.nome;
  $("f_nome").value = it ? it.nome : "";
  $("f_qtd").value = it ? it.qtd : 1;
  $("f_valor").value = it ? it.valor : "";
  $("f_pax").value = it ? it.pax : 2;
  $("f_fixo").value = it && it.totalFixo!=null ? it.totalFixo : "";
  $("f_obs").value = it ? (it.obs||"") : "";
  $("f_pago").value = it ? sit(it) : "pend";
  $("f_res_slot").innerHTML = resHTML(it && it.res);
  $("f_res_slot").hidden = !["res","parcial"].includes($("f_pago").value);
  if (!$("f_res_slot").hidden) avisoRes($("f_res_slot"));
  $("f_secreto").checked = !!(it && it.secreto);
  $("f_secreto_box").hidden = false;   // pode marcar ou desmarcar a qualquer momento
  $("exc").hidden = !it;
  $("dlg").showModal();
}

document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.aba) abas(d.aba);
  else if (d.carteiraDetalhe) abrirDetalheCarteira(d.carteiraDetalhe);
  else if (d.carteiraFalta) abrirFaltaCarteira(d.carteiraFalta);
  else if (d.st) abrirSituacao(...d.st.split("|"));
  else if (d.ed) abrir(...d.ed.split("|"));
  else if (d.add) abrir(d.add);
  else if (d.compraAdd) abrirCompra(null);
  else if (d.compraEditar || d.compraNome) abrirCompra(d.compraEditar || d.compraNome);
  else if (d.compraStatus) alternarCompra(d.compraStatus);
  else if (d.compraSugeridos) adicionarSugeridos();
  else if (b.id === "cv_add") addCv();
  else if (b.id === "dp_add") addDesp();
  else if (b.id === "dp_auto") despAuto(true);
  else if (d.v) abrirViagem(d.v);
  else if (d.rmapa) editarMapa();
  else if (d.mapaver) abrirMapa();
  else if (d.rdia) abrirDia(d.rdia);
  else if (d.rnd) abrirDia(null);
  else if (d.ritem) abrirItem(...d.ritem.split("|"));
  else if (d.dgadd) abrirDoc();
  else if (d.dged) abrirDoc(d.dged);
  else if (d.radd) abrirItem(d.radd);
  else if (d.rpa) novoPasse();
  else if (d.rpe) editarPasse(d.rpe);
  else if (d.rds) { rdiaSel = d.rds; if (d.rds !== "todos") { rfiltro = ""; rfp = ""; } roteiro(); }
  else if (d.mais) $("mais").hidden = !$("mais").hidden;
  else if (d.wadd) { estado.carteiras.push({id:"w" + Date.now(), nome:"Nova carteira", usd:0}); tudo(); }
  else if (d.wdel) {
    const em = [...estado.conversoes, ...estado.despesas].some(x => x.carteira === d.wdel);
    const emReserva = estado.categorias.some(c => c.itens.some(i => i.res && i.res.f === "dolar" && (i.res.c || []).some(x => x.w === d.wdel)));
    if (estado.carteiras.length < 2) alert("É preciso manter ao menos uma carteira.");
    else if (emReserva) alert("Esta carteira está usada em uma reserva em dólar. Altere a reserva para outra carteira antes de excluir.");
    else if (em) alert("Esta carteira tem compras ou despesas registradas. Exclua esses lançamentos antes.");
    else if (confirm("Excluir esta carteira?")) { estado.carteiras = estado.carteiras.filter(w => w.id !== d.wdel); tudo(); }
  }
  else if (d.rpx !== undefined) { estado.roteiro.passeEscolhido = estado.roteiro.passeEscolhido === d.rpx ? "" : d.rpx; tudo(); }
  else if (d.rptroca) { rpAberto = true; roteiro(); }
  else if (d.rf !== undefined) { if (d.rf === "") { rfiltro = ""; rfp = ""; } else rfiltro = d.rf === rfiltro ? "" : d.rf; roteiro(); }
  else if (d.rfp !== undefined) { rfp = d.rfp === rfp ? "" : d.rfp; roteiro(); }
  else if (d.pc) {
    const [di,ii,pi] = d.pc.split("|"), it = estado.roteiro.dias.find(x => x.id === di).itens.find(x => x.id === ii);
    it.pass = it.pass || {}; it.pass[pi] = !it.pass[pi]; tudo();
  }
  else if (d.nv) editarViagem(null);
  else if (d.volta) home();
  else if (d.comp) abrirCompartilhar();
  else if (d.ev) editarViagem(viagem.id);
  else if (d.dd) { estado.despesas = estado.despesas.filter(x => x.id !== d.dd); tudo(); }
  else if (d.dc) { estado.conversoes = estado.conversoes.filter(x => x.id !== d.dc); tudo(); }
});

$("sal").onclick = () => {
  const n = $("f_nome").value.trim();
  if (!n) { $("f_nome").focus(); return; }
  const st = lerSituacao($("f_pago").value, $("f_res_slot"));
  if (st.erro) { alert(st.erro); return; }
  if (!confirmaSegredo(edit.it, $("f_secreto").checked)) return;
  const it = edit.it || {id:"i"+Date.now()};
  Object.assign(it, {nome:n, qtd:+$("f_qtd").value||0, valor:+$("f_valor").value||0, pax:+$("f_pax").value||1, obs:$("f_obs").value.trim()});
  gravarSituacao(it, st);
  const f = $("f_fixo").value;
  if (f!=="") it.totalFixo = +f; else delete it.totalFixo;
  if ($("f_secreto").checked) it.secreto = true; else delete it.secreto;
  if (!edit.it) edit.c.itens.push(it);
  $("dlg").close(); tudo();
};
$("can").onclick = () => $("dlg").close();
$("exc").onclick = () => {
  if (confirm("Excluir este item?")) { edit.c.itens = edit.c.itens.filter(x => x!==edit.it); $("dlg").close(); tudo(); }
};

$("exp").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(estado,null,1)], {type:"application/json"}));
  a.download = "dados-" + viagem.nome.toLowerCase().replace(/[^a-z0-9]+/g,"-") + ".json"; a.click();
};
$("imp").onclick = () => $("arq").click();
$("arq").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try { const d = JSON.parse(r.result); if (Array.isArray(d.categorias)) estado = d;
      else if (d.aportes || d.conversoes || d.roteiro || Array.isArray(d.compras)) {
        if (d.roteiro) estado.roteiro = d.roteiro;
        if (d.aportes) estado.aportes = d.aportes;
        if (d.conversoes) estado.conversoes = d.conversoes;
        if (Array.isArray(d.compras)) { estado.compras = d.compras; estado.comprasSemeadas = !!d.comprasSemeadas; }
        estado.config = Object.assign(estado.config, d.config || {});
      }
      else throw 0;
      norm(); tudo(); abas("resumo"); }
    catch(x) { alert("Arquivo inválido. Use um backup exportado por esta página."); }
  };
  r.readAsText(f); e.target.value = "";
};
$("lim").onclick = () => { if (confirm("Apagar todos os dados desta viagem?")) { estado = vazio(); norm(); tudo(); } };

document.addEventListener("change", e => {
  const k = e.target.dataset.cfg, ap = e.target.dataset.ap;
  const bruto = k && ["cotacao", "cotacaoLibra", "ajuste"].includes(k) ? numeroBR(e.target.value) : +e.target.value;
  const v = bruto != null && Number.isFinite(bruto) ? bruto : 0;
  if (k === "pessoas") definirPessoas(v);
  else if (k) { estado.config[k] = k==="ajuste" ? v : Math.max(v,0); tudo(); }
  else if (e.target.dataset.cp) periodo(e.target.dataset.cp, e.target.value);
  else if (e.target.dataset.cw) {
    const [id,campo] = e.target.dataset.cw.split("|"), w = estado.carteiras.find(x => x.id === id);
    if (!w) return;
    if (campo === "nome") w.nome = e.target.value.trim() || w.nome;
    else if (campo === "provedor") { const provedor = e.target.value.trim(); if (provedor) w.provedor = provedor; else delete w.provedor; }
    else w.usd = +e.target.value || 0;
    tudo();
  }
  else if (e.target.dataset.nome !== undefined) { const i = +e.target.dataset.nome; estado.config.nomes[i] = e.target.value.trim() || "Pessoa " + (i+1); tudo(); }
  else if (ap) {
    const [id,idx] = ap.split("|");
    const a = estado.aportes.find(x => x.id===id);
    a.v[+idx] = Math.max(v,0);
    $("at_"+id).textContent = R(totA(a));
    aportesTotais(); salvar(); resumo();
  }
});

// ---- Minhas viagens ----
const PRE = {londres:["roundel","#dc241f","#0019a8"], paris:["circulo","#ffce00","#14213d"], novayork:["circulo","#0039a6","#ffffff"], orlando:["anel","#ff7a00","#0b5ed7"]};

function contagem(saida){
  const h = new Date(); h.setHours(0,0,0,0);
  const [a,m,d] = saida.split("-").map(Number);
  return Math.round((new Date(a,m-1,d) - h) / 864e5);
}
const txtDias = n => n>1 ? n+" Dias para a saída" : n===1 ? "1 Dia para a saída" : "Boa viagem!";

const uid = () => "g" + Math.random().toString(36).slice(2,8);
function emblemaImg(v, n){
  const i = v.img, S = 220, k = Math.max(S/i.w, S/i.h) * (v.zoom || 1), W = i.w*k, H = i.h*k;
  const x = (S-W) * ((v.ox ?? 50)/100), y = (S-H) * ((v.oy ?? 50)/100);
  const id = uid(), circ = v.forma === "imagem";
  const forma = circ ? `<circle cx="110" cy="110" r="100"/>` : `<rect x="10" y="10" width="200" height="200" rx="30"/>`;
  const borda = circ ? `<circle cx="110" cy="110" r="100" fill="none" stroke="${v.cor1}" stroke-width="8"/>` : `<rect x="10" y="10" width="200" height="200" rx="30" fill="none" stroke="${v.cor1}" stroke-width="8"/>`;
  return `<svg viewBox="0 0 220 220" role="img" aria-label="${txtDias(n)}"><defs><clipPath id="${id}">${forma}</clipPath><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".78"/></linearGradient></defs>
    <g clip-path="url(#${id})"><image href="${i.src}" x="${x}" y="${y}" width="${W}" height="${H}"/><rect x="0" y="95" width="220" height="125" fill="url(#${id}g)"/></g>${borda}
    <text x="110" y="162" text-anchor="middle" font-size="46" font-weight="800" fill="#fff">${n>0 ? n : "✈"}</text>
    <text x="110" y="188" text-anchor="middle" font-size="16" font-weight="700" fill="#fff">${n>1 ? "Dias para a saída" : n===1 ? "Dia para a saída" : "Boa viagem!"}</text></svg>`;
}

function emblema(v, n){
  if (v.forma && v.forma.startsWith("imagem") && v.img) return emblemaImg(v, n);
  const num = n>0 ? n : "✈", c1 = v.cor1, c2 = v.cor2, leg = n>1 ? "Dias" : n===1 ? "Dia" : "";
  let f;
  if (v.forma === "roundel") f = `<circle cx="110" cy="110" r="92" fill="none" stroke="${c1}" stroke-width="20"/><text x="110" y="98" text-anchor="middle" font-size="58" font-weight="800" fill="var(--texto)">${num}</text><rect x="4" y="106" width="212" height="36" fill="${c2}"/><text x="110" y="131" text-anchor="middle" font-size="19" font-weight="700" fill="#fff">${n>1 ? "Dias para a saída" : n===1 ? "Dia para a saída" : "Boa viagem!"}</text>`;
  else if (v.forma === "circulo") f = `<circle cx="110" cy="110" r="100" fill="${c1}"/><text x="110" y="125" text-anchor="middle" font-size="78" font-weight="800" fill="${c2}">${num}</text><text x="110" y="160" text-anchor="middle" font-size="22" font-weight="700" fill="${c2}">${leg}</text>`;
  else f = `<circle cx="110" cy="110" r="92" fill="none" stroke="${c1}" stroke-width="18"/><text x="110" y="125" text-anchor="middle" font-size="70" font-weight="800" fill="var(--texto)">${num}</text><text x="110" y="156" text-anchor="middle" font-size="22" font-weight="700" fill="${c2}">${leg}</text>`;
  return `<svg viewBox="0 0 220 220" role="img" aria-label="${txtDias(n)}">${f}</svg>`;
}

// Tela inicial: a capa fica ao fundo (CSS) e os cartões das viagens ficam sobre ela
const capa = (titulo, sub) => `<div class="home-topo"></div><header class="hero-home"><h1>${titulo}</h1><p>${sub}</p></header>`;

function home(){
  const veioDeViagem = !!viagem;
  salvar(true); viagem = null;
  if (window.fb && window.fb.parar) window.fb.parar();
  $("viagem").hidden = true; $("home").hidden = false; document.title = "Minhas viagens"; document.body.classList.add("tela-home");
  const st = window.fb ? window.fb.estado : "iniciando";
  if (st !== "ok") {
    const msg = {
      iniciando: "Carregando…",
      carregando: "Carregando suas viagens…",
      "sem-login": "Entre com sua conta Google (botão no canto superior direito) para ver suas viagens.",
      erro: "Não foi possível carregar as viagens (" + esc(window.fb ? window.fb.erro : "") + "). Verifique se esta conta Google tem acesso."
    }[st] || "";
    $("home").innerHTML = capa("Minhas viagens", msg);
    return;
  }
  $("home").innerHTML =
   `${capa("Minhas viagens", "Escolha uma viagem para ver o planejamento.")}
    <div class="viagens">
      ${loja.viagens.map(v => `<button class="vcard" data-v="${v.id}">${emblema(v, contagem(v.saida))}<b>${esc(v.nome)}</b><small>${esc(v.destino)} · ${fmt(v.saida)}</small></button>`).join("")}
      <button class="vcard novo" data-nv="1"><span style="font-size:3rem">＋</span><b>Nova viagem</b></button>
    </div>`;
  if (veioDeViagem && window.fb && window.fb.recarregar) window.fb.recarregar();
}

function abrirViagem(id){
  viagem = loja.viagens.find(x => x.id === id); estado = viagem.dados; norm();
  dp.moeda = viagem.moeda; cb.de = viagem.moeda; cb.para = viagem.moeda === "USD" ? "BRL" : "USD"; cb.manual = "";
  $("home").hidden = true; $("viagem").hidden = false; document.title = viagem.nome; document.body.classList.remove("tela-home");
  $("h1").textContent = viagem.nome; $("sub").textContent = txtDias(contagem(viagem.saida));
  abas(SECS_UI.find(s => nivelSecao(s) !== "nenhum") || "resumo"); tudo(); conversor(); buscar(); despForm(); despAuto(false);
  aplicarAcesso();
  if (window.fb && window.fb.observar) window.fb.observar(viagem);
}

let editV = null, dvImg = null;
function editarViagem(id){
  editV = id ? loja.viagens.find(x => x.id === id) : null;
  const v = editV || {nome:"", destino:"", saida:"", moeda:"USD", forma:"circulo", cor1:"#0039a6", cor2:"#ffffff"};
  $("dv_t").textContent = editV ? "Editar viagem" : "Nova viagem";
  $("dv_nome").value = v.nome; $("dv_dest").value = v.destino; $("dv_saida").value = v.saida; $("dv_moeda").value = v.moeda;
  $("dv_forma").value = v.forma; $("dv_c1").value = v.cor1; $("dv_c2").value = v.cor2;
  dvImg = v.img || null; $("dv_zoom").value = v.zoom || 1; $("dv_ox").value = v.ox ?? 50; $("dv_oy").value = v.oy ?? 50; $("dv_img").value = "";
  $("dv_exc").hidden = !editV; dvPrev(); $("dv").showModal();
}
const dvLer = () => ({nome:$("dv_nome").value.trim(), destino:$("dv_dest").value.trim(), saida:$("dv_saida").value, moeda:$("dv_moeda").value, forma:$("dv_forma").value, cor1:$("dv_c1").value, cor2:$("dv_c2").value, img:dvImg, zoom:+$("dv_zoom").value, ox:+$("dv_ox").value, oy:+$("dv_oy").value});
function dvPrev(){ const v = dvLer(); $("dv_img_box").hidden = !v.forma.startsWith("imagem"); $("dv_prev").innerHTML = emblema(v, v.saida ? contagem(v.saida) : 0); }

$("dv_moeda").innerHTML = MOEDAS.map(m => `<option>${m}</option>`).join("");
$("dv").addEventListener("input", dvPrev);
$("dv_img").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 480/Math.max(im.width, im.height)), w = Math.round(im.width*k), h = Math.round(im.height*k);
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      c.getContext("2d").drawImage(im, 0, 0, w, h);
      dvImg = {src:c.toDataURL("image/webp", 0.85), w, h}; dvPrev();
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
};
$("dv").addEventListener("click", e => {
  const p = PRE[e.target.dataset.pre]; if (!p) return;
  $("dv_forma").value = p[0]; $("dv_c1").value = p[1]; $("dv_c2").value = p[2]; dvPrev();
});
$("dv_can").onclick = () => $("dv").close();
$("dv_sal").onclick = () => {
  const v = dvLer();
  if (!v.nome || !v.saida) { alert("Informe o nome e a data de saída."); return; }
  if (v.forma.startsWith("imagem") && !v.img) { alert("Escolha uma imagem ou outra forma de emblema."); return; }
  const dentro = viagem && editV && viagem.id === editV.id;
  let alvo = editV;
  if (editV) Object.assign(editV, v); else { alvo = {id:"v"+Date.now(), ...v, dados:vazio()}; loja.viagens.push(alvo); }
  salvar(); nuvemSalvar(alvo, true); $("dv").close();
  if (dentro) abrirViagem(editV.id); else home();
};
$("dv_exc").onclick = () => {
  if (!confirm("Excluir esta viagem e todos os dados dela? Isso não pode ser desfeito.")) return;
  const del = editV;
  loja.viagens = loja.viagens.filter(x => x !== del); viagem = null;
  if (window.fb && window.fb.excluir) window.fb.excluir(del);
  $("dv").close(); home();
};

// Mudar um item existente entre "secreto" e "compartilhado" muda quem o enxerga: pede confirmação
function confirmaSegredo(it, quer){
  if (!it || !!it.secreto === quer) return true;
  return confirm(quer
    ? "Tornar este item secreto? Ele vai sumir para as outras pessoas com acesso a esta viagem e só você vai vê-lo (junto com o link do ingresso, se houver)."
    : "Tornar este item visível? Todas as pessoas com acesso a esta seção vão passar a vê-lo (e o link do ingresso, se houver).");
}

// ---- Situação do item: pendente, reservado ou pago ----
function resHTML(r){
  const wal = estado.carteiras, f = r ? r.f : "reais", sel = {}, parcial = !!(r && r.valorReservado != null);
  if (r && r.f === "dolar") (r.c || []).forEach(x => { sel[x.w] = x.p; });
  return `<div class="resblk">
    <div data-parcial="1"${parcial ? "" : " hidden"}>
      <label>Valor já reservado (R$)<input type="text" inputmode="decimal" autocomplete="off" data-valor-reservado="1" value="${parcial ? esc(String(r.valorReservado).replace(".", ",")) : ""}" placeholder="Ex.: 600,00"></label>
      <p class="vazio aviso-parcial"></p>
    </div>
    <label>De onde sai o dinheiro<select data-fonte="1"><option value="reais"${f==="reais"?" selected":""}>Caixa em reais</option>${wal.length ? `<option value="dolar"${f==="dolar"?" selected":""}>Dólar (carteiras)</option>` : ""}</select></label>
    <div data-wals="1"${f==="dolar" ? "" : " hidden"}>
      ${wal.map(w => `<div class="wrow"><label class="chk"><input type="checkbox" data-wk="${w.id}"${sel[w.id]!==undefined?" checked":""}> ${esc(rotuloW(w))}</label><span><input type="number" class="pct" step="any" min="0" max="100" inputmode="decimal" data-wp="${w.id}" value="${sel[w.id]!==undefined ? sel[w.id] : ""}"> %</span></div>`).join("")}
    </div>
    <p class="vazio aviso"></p></div>`;
}
function redistribuir(blk){
  const ck = [...blk.querySelectorAll("[data-wk]")].filter(i => i.checked), n = ck.length;
  blk.querySelectorAll("[data-wp]").forEach(i => { i.value = ""; });
  const parte = Math.round(10000/n)/100;
  ck.forEach((i,k) => { blk.querySelector(`[data-wp="${i.dataset.wk}"]`).value = k < n-1 ? parte : Math.round((100-parte*(n-1))*100)/100; });
}
function lerRes(blk, parcial, totalItem){
  let valorReservado;
  if (parcial) {
    valorReservado = numeroBR(blk.querySelector("[data-valor-reservado]").value);
    if (!Number.isFinite(valorReservado) || valorReservado < 0 || valorReservado > totalItem + 0.005)
      return {erro:"Informe o valor já reservado entre R$ 0,00 e " + R(totalItem) + "."};
    valorReservado = Math.round(valorReservado*100)/100;
  }
  const base = parcial ? {valorReservado} : {};
  if (blk.querySelector("[data-fonte]").value === "reais") return {f:"reais", ...base};
  const cs = [...blk.querySelectorAll("[data-wk]")].filter(i => i.checked).map(i => ({w:i.dataset.wk, p:+blk.querySelector(`[data-wp="${i.dataset.wk}"]`).value || 0}));
  if (!cs.length) return {erro:"Marque ao menos uma carteira."};
  const sp = cs.reduce((x,c) => x+c.p, 0);
  if (Math.abs(sp-100) > 0.01) return {erro:"Os percentuais precisam somar 100% (agora somam " + pct2(sp) + "%)."};
  return {f:"dolar", c:cs, ...base};
}
const lerSituacao = (s, slot) => {
  if (s !== "res" && s !== "parcial") return {s};
  const r = lerRes(slot.querySelector(".resblk"), s === "parcial", totalSlot(slot));
  return r.erro ? r : {s, r};
};
function gravarSituacao(it, st){ if (st.s === "res" || st.s === "parcial") { it.res = st.r; it.pago = false; } else { delete it.res; it.pago = st.s === "pago"; } }
function totalSlot(slot){
  if (slot.id === "f_res_slot") { const f = $("f_fixo").value; return total({totalFixo: f === "" ? null : f, qtd: +$("f_qtd").value||0, valor: +$("f_valor").value||0, pax: +$("f_pax").value||1}); }
  return +slot.dataset.total || 0;
}
function avisoRes(slot){
  const blk = slot.querySelector(".resblk"); if (!blk) return;
  const totalItem = totalSlot(slot), cot = +estado.config.cotacao || 0, av = blk.querySelector(".aviso");
  const boxParcial = blk.querySelector("[data-parcial]"), parcial = boxParcial && !boxParcial.hidden;
  let t = totalItem;
  if (parcial) {
    const v = numeroBR(blk.querySelector("[data-valor-reservado]").value), ap = blk.querySelector(".aviso-parcial");
    if (Number.isFinite(v) && v >= 0 && v <= totalItem + 0.005) {
      t = Math.min(totalItem, v);
      ap.textContent = "Já reservado " + R(t) + " de " + R(totalItem) + " · falta reservar " + R(Math.max(0,totalItem-t)) + ".";
    } else {
      t = 0;
      ap.textContent = "Informe um valor entre R$ 0,00 e " + R(totalItem) + ".";
    }
  }
  if (blk.querySelector("[data-fonte]").value === "reais") { av.textContent = t ? "Separa " + R(t) + " do caixa em reais." : ""; return; }
  const cs = [...blk.querySelectorAll("[data-wk]")].filter(i => i.checked).map(i => ({nome: i.parentElement.textContent.trim(), p: +blk.querySelector(`[data-wp="${i.dataset.wk}"]`).value || 0}));
  av.textContent = (cot > 0 ? "" : "Defina a cotação do dólar no Resumo para converter. ") + cs.map(c => c.nome + ": " + R(t*c.p/100) + (cot > 0 ? " ≈ " + U(t*c.p/100/cot) : "")).join(" · ");
}
let sitEdit = null;
function abrirSituacao(cid, iid){
  const it = estado.categorias.find(x => x.id === cid).itens.find(x => x.id === iid);
  sitEdit = it;
  $("ds_t").textContent = it.nome;
  $("ds_sit").value = sit(it);
  $("ds_res_slot").dataset.total = total(it);
  $("ds_res_slot").innerHTML = resHTML(it.res);
  $("ds_res_slot").hidden = !["res","parcial"].includes($("ds_sit").value);
  if (!$("ds_res_slot").hidden) avisoRes($("ds_res_slot"));
  $("dsit").showModal();
}
$("ds_sal").onclick = () => {
  const st = lerSituacao($("ds_sit").value, $("ds_res_slot"));
  if (st.erro) { alert(st.erro); return; }
  gravarSituacao(sitEdit, st); $("dsit").close(); tudo();
};
$("ds_can").onclick = () => $("dsit").close();
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "f_pago" || t.id === "ds_sit") {
    const slot = $(t.id === "f_pago" ? "f_res_slot" : "ds_res_slot");
    slot.hidden = !["res","parcial"].includes(t.value);
    const boxParcial = slot.querySelector("[data-parcial]");
    if (boxParcial) boxParcial.hidden = t.value !== "parcial";
    if (!slot.hidden) avisoRes(slot);
    return;
  }
  const blk = t.closest && t.closest(".resblk"); if (!blk) return;
  if (t.dataset.fonte) {
    blk.querySelector("[data-wals]").hidden = t.value !== "dolar";
    if (t.value === "dolar" && !blk.querySelector("[data-wk]:checked")) { blk.querySelectorAll("[data-wk]").forEach(i => { i.checked = true; }); redistribuir(blk); }
  }
  if (t.dataset.wk) redistribuir(blk);
  avisoRes(blk.parentElement);
});
document.addEventListener("input", e => {
  const t = e.target, blk = t.closest && t.closest(".resblk");
  if (blk && (t.dataset.wp !== undefined || t.dataset.valorReservado !== undefined)) avisoRes(blk.parentElement);
  if (["f_qtd","f_valor","f_pax","f_fixo"].includes(t.id) && !$("f_res_slot").hidden) avisoRes($("f_res_slot"));
});

// ---- Guardas: sem permissão de edição, as ações que alteram dados são ignoradas ----
function secaoDoClique(b){
  const d = b.dataset;
  if (d.st || d.ed || d.add || d.compraAdd || d.compraEditar || d.compraNome || d.compraStatus || d.compraSugeridos) return "compras";
  if (b.id === "cv_add" || d.dc || d.wadd || d.wdel) return "cambio";
  if (b.id === "dp_add" || d.dd) return "despesas";
  if (d.rmapa || d.rdia || d.rnd || d.ritem || d.radd || d.rpa || d.rpe || d.rpx !== undefined || d.pc || d.dgadd || d.dged) return "roteiro";
  return null;
}
document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || !viagem) return;
  if ((b.dataset.ev || b.dataset.comp) && !ehDono()) { e.stopPropagation(); e.preventDefault(); return; }
  const s = secaoDoClique(b);
  if (s && nivelSecao(s) !== "editar") { e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener("change", e => {
  if (!viagem) return;
  const t = e.target, d = t.dataset;
  let s = null;
  if (d.ap !== undefined || d.cp !== undefined || d.nome !== undefined) s = "aportes";
  else if (d.cw !== undefined) s = "cambio";
  else if (d.cfg !== undefined) { const c = t.closest("#resumo,#aportes,#gastos,#compras,#cambio,#despesas"); s = c ? c.id : "resumo"; }
  if (s && nivelSecao(s) !== "editar") { e.stopPropagation(); redesenhar(); }
}, true);

// ---- Compartilhar (só o dono): convidar por e-mail e escolher o que cada pessoa vê ou edita ----
const NOMES_PERM = [["resumo","Resumo"],["gastos","Gastos e lista de compras"],["roteiro","Roteiro"],["aportes","Aportes"],["cambio","Câmbio"],["despesas","Despesas"]];
let dcLista = [];
const selNivel = (valor, attrs) => `<select ${attrs}>${[["nenhum","Sem acesso"],["ver","Só ver"],["editar","Editar"]].map(([v,t]) => `<option value="${v}"${v===valor?" selected":""}>${t}</option>`).join("")}</select>`;
function dcRender(){
  $("dc_lista").innerHTML = dcLista.length
    ? dcLista.map(m => `<div class="cart"><div class="topo"><b>${esc(m.email)}</b><button class="st" data-dcrm="${esc(m.email)}">Remover</button></div><div class="cfg">${NOMES_PERM.map(([k,n]) => `<label>${n}${selNivel(m.permissoes[k], `data-dcp="${esc(m.email)}|${k}"`)}</label>`).join("")}</div></div>`).join("")
    : `<p class="vazio">Ninguém foi convidado ainda.</p>`;
}
async function abrirCompartilhar(){
  if (!viagem || !ehDono()) return;
  $("dc_msg").textContent = ""; $("dc_email").value = "";
  $("dc_lista").innerHTML = `<p class="vazio">Carregando…</p>`;
  $("dc").showModal();
  try { dcLista = await window.fb.listarMembros(viagem); dcRender(); }
  catch (e) { $("dc_lista").innerHTML = `<p class="vazio">Não foi possível carregar os convidados (${esc(e.code || e.message)}).</p>`; }
}
$("dc_add").onclick = async () => {
  const email = $("dc_email").value.trim().toLowerCase(), msg = t => { $("dc_msg").textContent = t; };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return msg("Digite um e-mail válido.");
  if (window.fb.usuario && email === window.fb.usuario.email.toLowerCase()) return msg("Esse é o seu e-mail: você já é o dono.");
  if (dcLista.some(m => m.email === email)) return msg("Essa pessoa já foi convidada. Ajuste as permissões abaixo.");
  const p = {}; NOMES_PERM.forEach(([k]) => { p[k] = $("dc_pre").value; });
  try {
    await window.fb.salvarMembro(viagem, email, p);
    dcLista.push({email, permissoes: p}); dcLista.sort((a,b) => a.email.localeCompare(b.email)); dcRender();
    $("dc_email").value = "";
    msg("Convite criado. A pessoa deve entrar no site com esse e-mail Google para ver a viagem.");
  } catch (e) { msg("Não foi possível convidar (" + (e.code || e.message) + ")."); }
};
$("dc_lista").addEventListener("change", async e => {
  const x = e.target.dataset.dcp; if (!x) return;
  const [email, k] = x.split("|"), m = dcLista.find(i => i.email === email); if (!m) return;
  const antes = m.permissoes[k]; m.permissoes[k] = e.target.value;
  try { await window.fb.salvarMembro(viagem, email, m.permissoes); $("dc_msg").textContent = "Permissão salva."; }
  catch (err) { m.permissoes[k] = antes; dcRender(); $("dc_msg").textContent = "Não foi possível salvar (" + (err.code || err.message) + ")."; }
});
$("dc_lista").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || !b.dataset.dcrm) return;
  const email = b.dataset.dcrm;
  if (!confirm("Remover o acesso de " + email + " a esta viagem?")) return;
  try { await window.fb.removerMembro(viagem, email); dcLista = dcLista.filter(i => i.email !== email); dcRender(); $("dc_msg").textContent = "Acesso removido."; }
  catch (err) { $("dc_msg").textContent = "Não foi possível remover (" + (err.code || err.message) + ")."; }
});
$("dc_fechar").onclick = () => $("dc").close();

// O dono mudou ou retirou o acesso desta pessoa enquanto a viagem estava aberta
document.addEventListener("fb-acesso", () => {
  if (!viagem) return;
  if ($("dc").open) $("dc").close();
  alert("O acesso a esta viagem foi alterado pelo dono. Voltando para a lista.");
  home();
});

// Mudança feita em outro aparelho na viagem aberta: aplica sem atrapalhar quem está digitando
document.addEventListener("fb-remoto", e => {
  const nv = e.detail.viagem;
  if (!viagem || viagem.id !== nv.id) { e.detail.tratado = true; return; }
  const ae = document.activeElement;
  const ocupado = ["dv","di","dy","dlg","dcompra","dcarteira"].some(i => $(i).open) ||
    (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && $("viagem").contains(ae));
  if (ocupado) return;   // o firebase.js tenta de novo em instantes
  Object.assign(viagem, nv); estado = viagem.dados; norm();
  $("h1").textContent = viagem.nome; $("sub").textContent = txtDias(contagem(viagem.saida));
  redesenhar();
  e.detail.tratado = true;
});
// Lista de viagens atualizada ao voltar para a tela inicial
document.addEventListener("fb-lista", () => { if (viagem || $("dv").open) return; loja = window.fb.loja; home(); });
document.addEventListener("fb-estado", () => { loja = (window.fb && window.fb.loja) || {viagens: []}; viagem = null; home(); });
home();

// ==============================================================================
// ENCONTRO DE CONTAS e STATUS (colunas Q, R, S, T do Controle) — função pura, sem planilha.
//
// Reproduz as fórmulas da aba "Controle - DETRAF E DEROAM" (regra oficial, conferida em 08/12/2026):
//   Q (linha)  = SE(E="B&K"; K+L; I+J) + SE(N="Sim"; M; 0) + SE(P="Sim"; O; 0)
//   R (grupo)  = SOMA(Q) das linhas do grupo do encontro de contas (EC_GRUPOS, na 1ª linha do grupo)
//   S (Detraf) = PENDENTE | ENVIADO (só I) | RECEBIDO (só J) | ENVIADO E RECEBIDO
//   T (B&K)    = NÃO POSSUI (E="-" e K=L=0) | mesma lógica de S sobre K/L quando E="B&K"
// M = contestação da brisanet (positivo) e O = da relacionada (negativo); N/P = retenção.
// Contestação sem retenção ("Não") não entra no encontro: é só alerta para reanalisar.
// O sistema NÃO grava Q:T (são fórmulas da planilha); calcula para mostrar e conferir.
// ==============================================================================

var EC_COL = { E: 4, I: 8, J: 9, K: 10, L: 11, M: 12, N: 13, O: 14, P: 15, Q: 16, R: 17, S: 18, T: 19 };   // 0-based

/** Número de uma célula do Controle (número, "R$ 1.234,56", vazio). */
function EC_num(v) {
  if (typeof v === 'number') return v;
  var n = Modelo_numeroBR(String(v === null || v === undefined ? '' : v).replace(/R\$/g, ''));
  return isNaN(n) ? 0 : n;
}

/** Comparação de texto como o "=" do Sheets (sem diferença de maiúsculas). */
function EC_igual(v, txt) { return String(v === null || v === undefined ? '' : v).trim().toUpperCase() === txt.toUpperCase(); }

function EC_r2(x) { return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }

function EC_status(a, b) {
  if (a === 0 && b === 0) return 'PENDENTE';
  if (a !== 0 && b === 0) return 'ENVIADO';
  if (a === 0 && b !== 0) return 'RECEBIDO';
  return 'ENVIADO E RECEBIDO';
}

/** Q, S e T de uma linha (valores A:T, 0-based). */
function EC_linha(r) {
  var i = EC_num(r[EC_COL.I]), j = EC_num(r[EC_COL.J]), k = EC_num(r[EC_COL.K]), l = EC_num(r[EC_COL.L]);
  var m = EC_num(r[EC_COL.M]), o = EC_num(r[EC_COL.O]), bk = EC_igual(r[EC_COL.E], 'B&K');
  var q = (bk ? k + l : i + j) + (EC_igual(r[EC_COL.N], 'Sim') ? m : 0) + (EC_igual(r[EC_COL.P], 'Sim') ? o : 0);
  var t = '';
  if (k === 0 && l === 0 && EC_igual(r[EC_COL.E], '-')) t = 'NÃO POSSUI';
  else if (bk) t = EC_status(k, l);
  return { q: EC_r2(q), s: EC_status(i, j), t: t, bk: bk,
           detraf: EC_r2(i + j), bkSaldo: EC_r2(k + l), m: m, n: String(r[EC_COL.N] || ''), o: o, p: String(r[EC_COL.P] || '') };
}

/** Chave do grupo de uma linha. grupos = { OPERADORA: [["SMP×STFC", ...], ...] }; operadora sem lista = um grupo só. */
function EC_chaveGrupo(grupos, op, tb, tp) {
  var lista = (grupos || {})[op];
  if (!lista) return op;
  var par = tb + '×' + tp;
  for (var g = 0; g < lista.length; g++) if (lista[g].indexOf(par) !== -1) return op + '#' + g;
  return op + '#' + par;                                   // par fora da configuração: grupo próprio
}

/**
 * Encontro de contas de um mês. linhas = [{ idx, operadora, tipoBrisa, tipoParceiro, v:[A..T] }] (só linhas de operadora).
 * Devolve { linhas:[{..., q, s, t, grupo, r (só na 1ª do grupo), qPlanilha, rPlanilha, difere}], grupos:[{chave, operadora, linhas, r}], totais }.
 */
function EC_mes(linhas, grupos) {
  var porGrupo = {}, ordem = [];
  var out = linhas.map(function (x) {
    var c = EC_linha(x.v), g = EC_chaveGrupo(grupos, x.operadora, x.tipoBrisa, x.tipoParceiro);
    if (!porGrupo[g]) { porGrupo[g] = { chave: g, operadora: x.operadora, linhas: [], r: 0 }; ordem.push(g); }
    porGrupo[g].linhas.push(x.idx); porGrupo[g].r += c.q;
    var o = { idx: x.idx, operadora: x.operadora, tipoBrisa: x.tipoBrisa, tipoParceiro: x.tipoParceiro, grupo: g };
    Object.keys(c).forEach(function (k) { o[k] = c[k]; });
    var qp = x.v[EC_COL.Q], rp = x.v[EC_COL.R];
    o.qPlanilha = qp === '' || qp === null || qp === undefined ? null : EC_r2(EC_num(qp));
    o.rPlanilha = rp === '' || rp === null || rp === undefined ? null : EC_r2(EC_num(rp));
    o.sPlanilha = String(x.v[EC_COL.S] || ''); o.tPlanilha = String(x.v[EC_COL.T] || '');
    return o;
  });
  var gs = ordem.map(function (k) { porGrupo[k].r = EC_r2(porGrupo[k].r); return porGrupo[k]; });
  var primeira = {};
  gs.forEach(function (g) { primeira[g.linhas[0]] = g.r; });
  out.forEach(function (o) {
    o.r = primeira.hasOwnProperty(o.idx) ? primeira[o.idx] : null;
    o.difere = (o.qPlanilha !== null && Math.abs(o.qPlanilha - o.q) >= 0.005) ||
               (o.r !== null && o.rPlanilha !== null && Math.abs(o.rPlanilha - o.r) >= 0.005) ||
               (o.sPlanilha !== '' && o.sPlanilha !== o.s) || (o.tPlanilha !== '' && o.tPlanilha !== o.t);
  });
  var tot = { detraf: 0, bk: 0, m: 0, o: 0, q: 0 };
  out.forEach(function (o) { tot.detraf += o.detraf; tot.bk += o.bkSaldo; tot.m += o.m; tot.o += o.o; tot.q += o.q; });
  Object.keys(tot).forEach(function (k) { tot[k] = EC_r2(tot[k]); });
  return { linhas: out, grupos: gs, totais: tot };
}

/** Linhas A:T de toda a aba → { 'AAAAMM': [linhas do mês] } (usa Rel_periodoControle para G/H). */
function EC_porPeriodo(valores, primeiraLinha) {
  var out = {};
  valores.forEach(function (r, i) {
    var op = Controle_norm(r[2]);
    if (!op || op === 'RELACIONADA') return;
    var p = Rel_periodoControle(r[6], r[7]);
    if (!p) return;
    (out[p] = out[p] || []).push({ idx: i, linha: (primeiraLinha || 1) + i, operadora: op, tipoBrisa: Controle_norm(r[1]), tipoParceiro: Controle_norm(r[3]), v: r });
  });
  return out;
}

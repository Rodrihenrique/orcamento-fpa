// ==============================================================================
// CONTROLE (planilha ORIGINAL "Controle de DETRAF BRISANET", aba "Controle - DETRAF E DEROAM")
//
// Modelo da aba (conferido na planilha real):
//  - linhas 1–2: cabeçalho; a cada mês há um BLOCO de 21 linhas: 1 linha de totais (G = período,
//    colunas I.. com SUM) + 20 linhas fixas de operadora (A=BRISANET, B tipo brisanet, C operadora,
//    D tipo da relacionada, G=AAAAMM, H=nome do mês).
//  - I = Detraf Brisanet (a receber, positivo)  ·  J = Detraf Relacionada (a pagar, NEGATIVO).
//  - K = Bill & Keep Brisanet (positivo) · L = Bill & Keep Relacionada (negativo), só na linha SMP × SMP
//    de VIVO, TIM e CLARO, calculados por BillKeep.gs quando os dois lados do mês estão no sistema.
//  - F = Data: o sistema grava a data da aprovação nas linhas em que escreveu I/J/K/L.
//  - Todo o resto (E, Q, R, S, T… fórmulas e status) é da planilha: o sistema NUNCA escreve lá.
//
// Regras:
//  - o sistema só escreve em I/J de linhas que JÁ existem;
//  - mês sem bloco (mês novo): a conferência avisa ("li e aceito") e, SÓ NA APROVAÇÃO, o sistema cria o bloco
//    copiando o último mês anterior (fórmulas, formatação e mesclas), com G/H do mês novo, F e I:L vazios,
//    M/O = 0 e N/P = "Não" (Controle_criarBloco, idempotente). Virada de ano: copia também a linha do ano;
//  - linha ausente no bloco (ou no mês usado de modelo) = ERRO na conferência (nada é gravado);
//  - célula com valor diferente do que o sistema gravou antes (digitado à mão) = AVISO de
//    sobrescrita, que exige "li e aceito";
//  - fórmula do usuário é preservada quando o valor já é o mesmo.
// ==============================================================================

var CTRL_PRIM = 3;         // primeira linha lida (1-based)
var CTRL_COL_I = 9, CTRL_COL_J = 10, CTRL_COL_K = 11, CTRL_COL_L = 12;
var CTRL_COL_ULT_FORMULA = 20;   // T: última coluna do bloco de fórmulas (Q–T); daqui para a direita, só fórmula é copiada no mês novo
var CTRL_COL_F = 6;        // "Data" (grupo Informação): data da aprovação nas linhas que o sistema gravar

function Controle_norm(s) {
  return Modelo_removerAcentos(String(s === null || s === undefined ? '' : s).toUpperCase()).replace(/\s+/g, ' ').trim();
}

function Controle_a1(linha, col) { return String.fromCharCode(64 + col) + linha; }

/** Lê A:L do Controle (valores) e as fórmulas de I:L e de F, de uma vez. */
function Controle_ler() { return Memo_obter('CONTROLE', Controle_lerSemMemo); }
function Controle_lerSemMemo() {
  var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
  if (!aba) throw new Error("Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle.");
  var n = Math.max(aba.getLastRow() - CTRL_PRIM + 1, 1);
  return { aba: aba, n: n, v: aba.getRange(CTRL_PRIM, 1, n, 12).getValues(), f: aba.getRange(CTRL_PRIM, CTRL_COL_I, n, 4).getFormulas(),
           fF: aba.getRange(CTRL_PRIM, CTRL_COL_F, n, 1).getFormulas() };
}

/**
 * Acha a linha do item (período + tipo brisanet + operadora + tipo da relacionada).
 * Devolve { idx, bloco:true|false, periodoDigitado:'2026011'|'' }. idx = -1 se não achou.
 * Tolera erro de digitação na coluna G (ex.: "2026011") quando ano e nome do mês (H) batem.
 */
function Controle_acharLinha(d, item) {
  var op = Controle_norm(Calculo_nomeOperadora(item.holding)), tb = Controle_norm(item.tipoBrisa), tp = Controle_norm(item.tipoParceiro);
  var mes = Controle_norm(Persist_nomeMes(item.periodo)), ano = String(item.periodo).substring(0, 4);
  var bloco = false, exato = -1, parcial = -1, digitado = '';
  for (var i = 0; i < d.n; i++) {
    var r = d.v[i], g = String(r[6]).trim();
    var doPeriodo = g === String(item.periodo) || (g.length > 6 && g.indexOf(ano) === 0 && Controle_norm(r[7]) === mes);
    if (!doPeriodo || Controle_norm(r[2]) === '') continue;      // só linhas de operadora do período
    bloco = true;
    if (Controle_norm(r[2]) !== op || Controle_norm(r[1]) !== tb) continue;
    var tr = Controle_norm(r[3]);
    if (tr === tp) { exato = i; digitado = g === String(item.periodo) ? '' : g; break; }
    if (parcial === -1 && tr && (tr.indexOf(tp) !== -1 || tp.indexOf(tr) !== -1)) { parcial = i; digitado = g === String(item.periodo) ? '' : g; }
  }
  var idx = exato !== -1 ? exato : parcial;
  return { idx: idx, bloco: bloco, periodoDigitado: idx === -1 ? '' : digitado };
}

/** Soma por célula (idx|col) o valor assinado de uma lista de itens. Itens sem linha são devolvidos em perdidos. */
function Controle_somarCelulas(d, itens) {
  var cel = {}, perdidos = [];
  itens.forEach(function (it) {
    var a = Controle_acharLinha(d, it);
    if (a.idx === -1) { perdidos.push({ item: it, bloco: a.bloco }); return; }
    var col = it.direcao === 'EMISSAO' ? CTRL_COL_I : CTRL_COL_J, k = a.idx + '|' + col;
    var c = cel[k] || (cel[k] = { idx: a.idx, col: col, valor: 0, periodoDigitado: a.periodoDigitado, itens: [] });
    c.valor += (col === CTRL_COL_I ? 1 : -1) * Math.abs(it.valor);
    c.itens.push(it);
  });
  Object.keys(cel).forEach(function (k) { cel[k].valor = Math.round(cel[k].valor * 100) / 100; });
  return { celulas: cel, perdidos: perdidos };
}

function Controle_rotulo(d, c) {
  var r = d.v[c.idx];
  return Controle_a1(CTRL_PRIM + c.idx, c.col) + ' (' + r[2] + ' ' + r[1] + '→' + r[3] + ')';
}

/**
 * Plano de gravação no Controle. NÃO grava. grupos = grupos novos do lote; ativos = itens ATIVOS
 * atuais (Persist_itemAtivo). Devolve { dados, operacoes, erros, avisos }.
 * Cada operação: { idx, col, atual, esperado, novo, acao: 'IGUAL'|'ESCREVER'|'SOBRESCREVER', rotulo }.
 */
function Controle_planejar(grupos, ativos) {
  var d = Controle_ler(), erros = [], avisos = [];
  var novos = grupos.map(function (g) {
    return { chave: g.chave, periodo: g.periodo, tipoBrisa: g.tipoBrisa, tipoParceiro: g.tipoParceiro, holding: g.holding,
      direcao: g.direcao, valor: Modelo_centavosParaReais(g.totalCentavos) };
  });
  var chavesNovas = {}; novos.forEach(function (n) { chavesNovas[n.chave] = true; });
  var periodos = {}; novos.forEach(function (n) { periodos[n.periodo] = true; });
  var anteriores = (ativos || []).filter(function (a) { return periodos[a.periodo]; });
  var efetivos = anteriores.filter(function (a) { return !chavesNovas[a.chave]; }).concat(novos);

  var antes = Controle_somarCelulas(d, anteriores).celulas;
  var depois = Controle_somarCelulas(d, efetivos);

  var periodosSemBloco = {}, criarBlocos = [], blocos = Controle_blocos(d);
  depois.perdidos.forEach(function (p) {
    if (!chavesNovas[p.item.chave]) return;                      // só importa o que este lote vai gravar
    if (!p.bloco) {
      var per = p.item.periodo, modelo = Controle_modeloBloco(blocos, per);
      if (!modelo) {
        if (periodosSemBloco[per]) return; periodosSemBloco[per] = true;
        erros.push({ codigo: 'CONTROLE_BLOCO_AUSENTE', detalhe: null, mensagem: 'O Controle não tem o bloco de ' + Persist_nomeMes(per) +
          ' (' + per + ') nem um mês anterior para copiar. Crie o bloco à mão e confira de novo. Nada foi gravado.' });
        return;
      }
      // A linha precisa existir no mês usado de modelo (o bloco novo é cópia dele).
      if (Controle_acharLinha(d, Object.assign({}, p.item, { periodo: modelo.periodo })).idx === -1) {
        erros.push({ codigo: 'CONTROLE_LINHA_AUSENTE', detalhe: null, mensagem: 'O mês ' + per + ' ainda não existe no Controle e o modelo (' + modelo.periodo +
          ') não tem a linha ' + Calculo_nomeOperadora(p.item.holding) + ' · ' + p.item.tipoBrisa + ' → ' + p.item.tipoParceiro + '. Adicione a linha e confira de novo.' });
      }
      if (periodosSemBloco[per]) return; periodosSemBloco[per] = true;
      criarBlocos.push(per);
      avisos.push({ id: 'CONTROLE_CRIAR_BLOCO:' + per, detalhe: null, mensagem: 'O Controle ainda não tem o mês ' + Persist_nomeMes(per) + ' (' + per + '). Ao aprovar, ' +
        'o sistema cria as ' + (modelo.fim - (modelo.total !== -1 ? modelo.total : modelo.ini) + 1) + ' linhas do mês logo depois de ' + modelo.periodo +
        ', copiando esse bloco (fórmulas e formatação), com as colunas F e I a L vazias e as contestações zeradas' +
        (per.substring(0, 4) !== modelo.periodo.substring(0, 4) ? ', mais a linha do ano ' + per.substring(0, 4) : '') + '. Depois grava os valores deste lote.' });
    } else {
      erros.push({ codigo: 'CONTROLE_LINHA_AUSENTE', detalhe: null, mensagem: 'O bloco ' + p.item.periodo + ' do Controle não tem a linha ' +
        Calculo_nomeOperadora(p.item.holding) + ' · ' + p.item.tipoBrisa + ' → ' + p.item.tipoParceiro + '. Adicione a linha e confira de novo.' });
    }
  });

  var operacoes = [];
  Object.keys(depois.celulas).forEach(function (k) {
    var c = depois.celulas[k];
    if (!c.itens.some(function (it) { return chavesNovas[it.chave]; })) return;   // célula sem grupo novo: não mexe
    var f = d.f[c.idx][c.col - CTRL_COL_I], bruto = d.v[c.idx][c.col - 1];
    var atual = bruto === '' || bruto === null ? 0 : Number(bruto);
    var esperado = antes[k] ? antes[k].valor : 0;
    var op = { idx: c.idx, col: c.col, atual: atual, esperado: esperado, novo: c.valor, rotulo: Controle_rotulo(d, c), formula: f || '' };
    if (!isNaN(atual) && Math.abs(atual - c.valor) < 0.005) op.acao = 'IGUAL';
    else if (!isNaN(atual) && (Math.abs(atual) < 0.005 || Math.abs(atual - esperado) < 0.005)) op.acao = 'ESCREVER';
    else {
      op.acao = 'SOBRESCREVER';
      avisos.push({ id: 'CONTROLE_SOBRESCREVE:' + Controle_a1(CTRL_PRIM + c.idx, c.col), detalhe: null,
        mensagem: 'Controle ' + op.rotulo + ' já tem ' + (isNaN(atual) ? '"' + bruto + '"' : 'R$ ' + atual.toFixed(2)) + (f ? ' (fórmula ' + f + ')' : '') +
          ', que não veio deste sistema. Aprovar vai trocar por R$ ' + c.valor.toFixed(2) + '.' });
    }
    if (c.periodoDigitado) avisos.push({ id: 'CONTROLE_PERIODO_DIGITADO:' + (CTRL_PRIM + c.idx), detalhe: null,
      mensagem: 'A linha ' + (CTRL_PRIM + c.idx) + ' do Controle tem período "' + c.periodoDigitado + '" na coluna G (esperado ' + c.itens[0].periodo +
        '). Reconheci pelo mês e ano; corrija a coluna G quando puder.' });
    operacoes.push(op);
  });
  // Um aviso de período digitado por linha (várias células da mesma linha geram repetidos).
  var vistos = {}; avisos = avisos.filter(function (a) { if (vistos[a.id]) return false; vistos[a.id] = true; return true; });
  return { dados: d, operacoes: operacoes, erros: erros, avisos: avisos, criarBlocos: criarBlocos };
}

// ---- Mês novo: bloco copiado do último mês anterior -------------------------------

/**
 * Blocos do Controle na ordem da aba: [{ periodo, total (idx da linha de total ou -1), ini, fim (idx das linhas de operadora) }].
 * Período de cada linha pela coluna G, ou ano de G + mês de H quando G foi digitado errado.
 */
function Controle_blocos(d) {
  var out = [], atual = null;
  for (var i = 0; i < d.n; i++) {
    var r = d.v[i], op = Controle_norm(r[2]), p = Rel_periodoControle(r[6], r[7]);
    if (!op || !p) { atual = null; continue; }
    if (atual && atual.periodo === p && atual.fim === i - 1) { atual.fim = i; continue; }
    var ant = i > 0 ? d.v[i - 1] : null;
    var total = ant && !Controle_norm(ant[2]) && Rel_periodoControle(ant[6], ant[7]) === p ? i - 1 : -1;
    atual = { periodo: p, total: total, ini: i, fim: i }; out.push(atual);
  }
  return out;
}

/** Bloco que serve de modelo para o mês novo: o maior período anterior a ele. null se não houver. */
function Controle_modeloBloco(blocos, periodo) {
  var m = null;
  blocos.forEach(function (b) { if (b.periodo < String(periodo) && (!m || b.periodo >= m.periodo)) m = b; });
  return m;
}

/**
 * Cria o bloco do mês (só na aprovação, sob o lock da aprovação). Idempotente: se o bloco já existe, não faz nada.
 * Insere as linhas logo depois do bloco modelo, copia o modelo inteiro (fórmulas relativas, formatação, mesclas)
 * e ajusta as linhas de operadora: G/H do mês novo, F e I:L vazios, M/O = 0, N/P = "Não". Devolve texto de log.
 */
function Controle_criarBloco(periodo) {
  periodo = String(periodo);
  var d = Controle_lerSemMemo(), blocos = Controle_blocos(d);
  if (blocos.some(function (b) { return b.periodo === periodo; })) return 'Controle: o mês ' + periodo + ' já existe (nada criado).';
  var m = Controle_modeloBloco(blocos, periodo);
  if (!m) throw new Error('Controle sem mês anterior a ' + periodo + ' para copiar.');
  var aba = d.aba, nCol = aba.getLastColumn();
  var iniModelo = m.total !== -1 ? m.total : m.ini, n = m.fim - iniModelo + 1, nOps = m.fim - m.ini + 1;
  var anoNovo = periodo.substring(0, 4), linhaAno = -1;
  if (anoNovo !== m.periodo.substring(0, 4)) {                        // virada de ano: copia a linha do ano (G = AAAA, sem operadora)
    for (var i = 0; i < d.n; i++) { var r = d.v[i]; if (!Controle_norm(r[2]) && String(r[6]).replace(/\.0+$/, '').trim() === m.periodo.substring(0, 4)) { linhaAno = CTRL_PRIM + i; break; } }
  }
  var extra = linhaAno !== -1 ? 1 : 0, depoisDe = CTRL_PRIM + m.fim, destino = depoisDe + 1;
  aba.insertRowsAfter(depoisDe, n + extra);                           // linhas novas ficam abaixo do modelo: o modelo não se desloca
  if (extra) {
    aba.getRange(linhaAno, 1, 1, nCol).copyTo(aba.getRange(destino, 1, 1, nCol));
    aba.getRange(destino, 7).setValue(Number(anoNovo));
    destino++;
  }
  aba.getRange(CTRL_PRIM + iniModelo, 1, n, nCol).copyTo(aba.getRange(destino, 1, n, nCol));
  var ops = destino + (m.ini - iniModelo), rep = function (linha) { var o = []; for (var k = 0; k < nOps; k++) o.push(linha.slice()); return o; };
  aba.getRange(ops, 7, nOps, 2).setValues(rep([Number(periodo), Persist_nomeMes(periodo)]));
  if (m.total !== -1) {                                                // linha de total: G/H do mês novo quando não são fórmula (=G<linha>)
    var tg = aba.getRange(destino, 7, 1, 2), fg = tg.getFormulas()[0], vg = tg.getValues()[0];
    tg.setValues([[fg[0] || Number(periodo), fg[1] || (vg[1] === '' ? '' : Persist_nomeMes(periodo))]]);
  }
  aba.getRange(ops, CTRL_COL_F, nOps, 1).clearContent();
  aba.getRange(ops, CTRL_COL_I, nOps, 4).clearContent();
  aba.getRange(ops, 13, nOps, 4).setValues(rep([0, 'Não', 0, 'Não']));
  // Colunas depois de T (U em diante: tickets, NFs etc.): só as fórmulas vêm do mês anterior; o que foi digitado fica em branco.
  if (nCol > CTRL_COL_ULT_FORMULA) {
    var faixa = aba.getRange(destino, CTRL_COL_ULT_FORMULA + 1, n, nCol - CTRL_COL_ULT_FORMULA);
    faixa.setValues(faixa.getFormulas());
  }
  // Agrupamento: as linhas inseridas logo abaixo do grupo do mês anterior entram nele. Cada linha nova recebe
  // a profundidade da linha equivalente do modelo, e assim o mês novo fica com o seu próprio grupo.
  var alvoDepth = [];
  if (extra) alvoDepth.push(aba.getRowGroupDepth(linhaAno));
  for (var q = 0; q < n; q++) alvoDepth.push(aba.getRowGroupDepth(CTRL_PRIM + iniModelo + q));
  alvoDepth.forEach(function (dep, k) {
    var linhaNova = depoisDe + 1 + k, delta = dep - aba.getRowGroupDepth(linhaNova);
    if (delta) aba.getRange(linhaNova, 1).shiftRowGroupDepth(delta);
  });
  return 'Controle: mês ' + periodo + ' criado nas linhas ' + (depoisDe + 1) + ' a ' + (destino + n - 1) + ' (cópia de ' + m.periodo + (extra ? ', com a linha do ano ' + anoNovo : '') + ').';
}

/** Conteúdo atual de I:L para regravar: fórmula quando houver, senão o valor. */
function Controle_saidaIL(d) {
  return d.v.map(function (r, i) { return [0, 1, 2, 3].map(function (j) { return d.f[i][j] || r[CTRL_COL_I - 1 + j]; }); });
}

/**
 * Grava o plano: I:L em uma escrita (preservando fórmulas que não mudaram) e, nas linhas alteradas,
 * a data da aprovação em F (outra escrita; demais células de F mantêm valor/fórmula). Devolve linhas de log.
 */
function Controle_aplicar(plano, dataAprovacao) {
  var d = plano.dados, mudar = plano.operacoes.filter(function (o) { return o.acao !== 'IGUAL'; });
  if (!mudar.length) return ['Controle: nada a alterar (valores já iguais).'];
  var saida = Controle_saidaIL(d);
  var logs = [];
  mudar.forEach(function (o) {
    saida[o.idx][o.col - CTRL_COL_I] = o.novo;
    logs.push('Controle ' + o.rotulo + ': ' + o.atual.toFixed(2) + ' → ' + o.novo.toFixed(2) + (o.acao === 'SOBRESCREVER' ? ' (valor anterior era manual)' : ''));
  });
  d.aba.getRange(CTRL_PRIM, CTRL_COL_I, d.n, 4).setValues(saida);
  var data = dataAprovacao || new Date(), linhas = {};
  mudar.forEach(function (o) { linhas[o.idx] = true; });
  var colF = d.v.map(function (r, i) { return [linhas[i] ? data : ((d.fF && d.fF[i][0]) || r[CTRL_COL_F - 1])]; });
  d.aba.getRange(CTRL_PRIM, CTRL_COL_F, d.n, 1).setValues(colF);
  logs.push('Controle: data da aprovação gravada na coluna F de ' + Object.keys(linhas).length + ' linha(s).');
  return logs;
}

/**
 * Estorno: cada célula volta à soma dos lançamentos que continuam ATIVOS, mas só se ela ainda
 * valer o que o sistema gravou (alguém pode ter mexido depois). itens = lançamentos estornados.
 */
function Controle_desfazer(itens, antes, depois) {
  var d = Controle_lerSemMemo(), periodos = {};
  itens.forEach(function (i) { periodos[i.periodo] = true; });
  var daqui = function (lista) { return lista.filter(function (a) { return periodos[a.periodo]; }); };
  var A = Controle_somarCelulas(d, daqui(antes)).celulas, D = Controle_somarCelulas(d, daqui(depois)).celulas;
  var saida = Controle_saidaIL(d);
  var logs = [], mudou = false;
  Object.keys(A).forEach(function (k) {
    var c = A[k], alvo = D[k] ? D[k].valor : 0;
    if (!c.itens.some(function (it) { return it.lote === itens[0].lote; })) return;    // célula não pertence ao lote estornado
    var rot = Controle_rotulo(d, c), atual = Number(d.v[c.idx][c.col - 1]) || 0;
    if (Math.abs(atual - alvo) < 0.005) { logs.push('Controle ' + rot + ': já vale ' + alvo.toFixed(2) + '.'); return; }
    if (Math.abs(atual - c.valor) < 0.005) { saida[c.idx][c.col - CTRL_COL_I] = alvo; mudou = true; logs.push('Controle ' + rot + ': ' + atual.toFixed(2) + ' → ' + alvo.toFixed(2) + '.'); }
    else logs.push('Controle ' + rot + ' mudou depois da carga: não alterada.');
  });
  if (mudou) d.aba.getRange(CTRL_PRIM, CTRL_COL_I, d.n, 4).setValues(saida);
  return logs;
}

// ---- Bill & Keep (K/L) ---------------------------------------------------------

/** Item de Controle da linha SMP × SMP de uma operadora com B&K. */
function Controle_itemBK(periodo, op) {
  return { periodo: periodo, holding: BK_holdingDaOperadora(op), tipoBrisa: 'SMP', tipoParceiro: 'SMP' };
}

/**
 * Plano de K/L (NÃO grava). bks = [{ periodo, operadora, status:'CALCULADO', calc:{k,l} }];
 * anteriores = { 'AAAAMM|OP': {k,l} } do último B&K ATIVO gravado pelo sistema (o "esperado").
 * Mesmas travas de I/J: linha ausente = erro; valor diferente do que o sistema gravou = aviso de sobrescrita.
 */
function Controle_planejarBK(d, bks, anteriores, criarBlocos) {
  var operacoes = [], erros = [], avisos = [];
  (bks || []).forEach(function (b) {
    if (b.status !== 'CALCULADO') return;
    var a = Controle_acharLinha(d, Controle_itemBK(b.periodo, b.operadora));
    if (a.idx === -1 && (criarBlocos || []).indexOf(String(b.periodo)) !== -1) return;   // mês novo: K/L entram depois de criar o bloco
    if (a.idx === -1) {
      erros.push({ codigo: 'CONTROLE_LINHA_BK_AUSENTE', detalhe: null, mensagem: 'O Controle não tem a linha ' + b.operadora +
        ' SMP → SMP do período ' + b.periodo + ' para gravar o Bill & Keep (K/L). Adicione a linha e confira de novo.' });
      return;
    }
    var ant = (anteriores || {})[b.periodo + '|' + b.operadora] || { k: 0, l: 0 };
    [[CTRL_COL_K, b.calc.k, ant.k], [CTRL_COL_L, b.calc.l, ant.l]].forEach(function (x) {
      var col = x[0], novo = x[1], esperado = Number(x[2]) || 0;
      var bruto = d.v[a.idx][col - 1], atual = bruto === '' || bruto === null ? 0 : Number(bruto), f = d.f[a.idx][col - CTRL_COL_I];
      var rot = Controle_a1(CTRL_PRIM + a.idx, col) + ' (B&K ' + b.operadora + ' SMP→SMP)';
      var op = { idx: a.idx, col: col, atual: atual, esperado: esperado, novo: novo, rotulo: rot, formula: f || '' };
      if (!isNaN(atual) && Math.abs(atual - novo) < 0.005) op.acao = 'IGUAL';
      else if (!isNaN(atual) && (Math.abs(atual) < 0.005 || Math.abs(atual - esperado) < 0.005)) op.acao = 'ESCREVER';
      else {
        op.acao = 'SOBRESCREVER';
        avisos.push({ id: 'CONTROLE_SOBRESCREVE:' + Controle_a1(CTRL_PRIM + a.idx, col), detalhe: null,
          mensagem: 'Controle ' + rot + ' já tem ' + (isNaN(atual) ? '"' + bruto + '"' : 'R$ ' + atual.toFixed(2)) + (f ? ' (fórmula ' + f + ')' : '') +
            ', que não veio deste sistema. Aprovar vai trocar pelo B&K calculado: R$ ' + novo.toFixed(2) + '.' });
      }
      operacoes.push(op);
    });
  });
  return { operacoes: operacoes, erros: erros, avisos: avisos };
}

/**
 * Estorno: K/L de uma operadora passam de `antes` ({k,l} gravado pelo sistema) para `depois` ({k,l};
 * zero se o B&K deixou de ter os dois lados). Só altera a célula que ainda vale o que o sistema gravou.
 */
function Controle_ajustarBK(periodo, op, antes, depois) {
  var d = Controle_lerSemMemo(), a = Controle_acharLinha(d, Controle_itemBK(periodo, op)), logs = [];
  if (a.idx === -1) return ['Controle: linha ' + op + ' SMP→SMP de ' + periodo + ' não encontrada; K/L não ajustados.'];
  var saida = Controle_saidaIL(d), mudou = false;
  [[CTRL_COL_K, antes.k, depois.k], [CTRL_COL_L, antes.l, depois.l]].forEach(function (x) {
    var col = x[0], atual = Number(d.v[a.idx][col - 1]) || 0, rot = Controle_a1(CTRL_PRIM + a.idx, col) + ' (B&K ' + op + ')';
    if (Math.abs(atual - x[2]) < 0.005) { logs.push('Controle ' + rot + ': já vale ' + x[2].toFixed(2) + '.'); return; }
    if (Math.abs(atual - x[1]) < 0.005) { saida[a.idx][col - CTRL_COL_I] = x[2]; mudou = true; logs.push('Controle ' + rot + ': ' + atual.toFixed(2) + ' → ' + x[2].toFixed(2) + '.'); }
    else logs.push('Controle ' + rot + ' mudou depois da carga: não alterada.');
  });
  if (mudou) d.aba.getRange(CTRL_PRIM, CTRL_COL_I, d.n, 4).setValues(saida);
  return logs;
}

// ==============================================================================
// CONTESTAÇÕES — cadastro, conferência e gravação (Controle M:P e aba "BAs de Contestação").
//
// Regra (Rodrigo, 08/12/2026):
//  - M = contestação da brisanet contra a relacionada (positivo); N = retenção.
//  - O = contestação da relacionada contra a brisanet (negativo); P = retenção.
//  - Retenção "Sim": o valor é descontado no encontro de contas (Q). "Não": só alerta para reanalisar.
//  - Uma linha do Controle tem um valor e uma retenção por lado. Com várias contestações na mesma linha e lado:
//      alguma com retenção Sim → célula = soma das COM retenção, retenção "Sim" (as sem retenção viram aviso);
//      nenhuma com retenção    → célula = soma de todas, retenção "Não";
//      contestação CANCELADA não conta.
//  - A aba "BAs de Contestação" (planilha de Controle) recebe uma linha por protocolo da BRISANET
//    (as contestações da relacionada ficam só no registro do sistema e em O/P).
//
// Mesmas travas de I/J: nada é gravado sem conferência; célula com valor que não veio do sistema = aviso
// "li e aceito"; gravação em lote; registro versionado na aba "Contestacoes" da planilha do sistema (nada apagado).
// ==============================================================================

var CT_CAB = ['id', 'versao', 'status', 'protocolo', 'lado', 'data_inicio', 'operadora', 'tipo_brisanet', 'tipo_parceiro',
              'periodo', 'valor', 'retencao', 'cdr_solicitado', 'cdr_recebido', 'cdr', 'situacao', 'data_final', 'obs',
              'usuario', 'data'];
var CT_COL = {}; CT_CAB.forEach(function (n, i) { CT_COL[n] = i; });
var CT_SITUACOES = ['EM ESPERA', 'VÁLIDA', 'CANCELADA'];
var CTRL_COL_M = 13, CTRL_COL_N = 14, CTRL_COL_O = 15, CTRL_COL_P = 16;
// "BAs de Contestação": cabeçalho na linha 2, dados a partir da 3, colunas A:M (layout conferido em 08/12/2026).
var BAS_PRIM = 3, BAS_NCOL = 13;

// ---- Regras puras -------------------------------------------------------------

/** Contestação válida para entrar na soma (não cancelada). */
function Contest_conta(c) { return Controle_norm(c.situacao) !== 'CANCELADA' && Controle_norm(c.situacao) !== 'CANCELADO'; }

/** Chave da linha do Controle + lado. */
function Contest_chave(c) {
  return [c.periodo, Controle_norm(c.operadora), Controle_norm(c.tipoBrisa), Controle_norm(c.tipoParceiro), c.lado].join('|');
}

/**
 * Valor e retenção de uma linha+lado a partir das contestações ATIVAS dela.
 * Devolve { valor (assinado: M positivo, O negativo), retencao:'Sim'|'Não', semRetencaoFora:[...], n }.
 */
function Contest_agregar(lista, lado) {
  var vale = (lista || []).filter(Contest_conta);
  var com = vale.filter(function (c) { return Controle_norm(c.retencao) === 'SIM'; });
  var usadas = com.length ? com : vale, soma = 0;
  usadas.forEach(function (c) { soma += Math.abs(Number(c.valor) || 0); });
  soma = Math.round(soma * 100) / 100;
  return { valor: lado === 'RELACIONADA' ? -soma : soma, retencao: com.length ? 'Sim' : 'Não',
           semRetencaoFora: com.length ? vale.filter(function (c) { return com.indexOf(c) === -1; }) : [], n: vale.length };
}

/** Confere os campos de uma contestação. Devolve lista de mensagens de erro. */
function Contest_validar(c) {
  var e = [];
  if (!String(c.protocolo || '').trim()) e.push('Informe o protocolo.');
  if (c.lado !== 'BRISANET' && c.lado !== 'RELACIONADA') e.push('Informe quem contesta (brisanet ou relacionada).');
  if (!/^\d{6}$/.test(String(c.periodo || ''))) e.push('Período inválido (use AAAAMM).');
  if (!c.operadora || !c.tipoBrisa || !c.tipoParceiro) e.push('Escolha a linha do Controle (operadora e tipos).');
  if (!(Number(c.valor) > 0)) e.push('Valor contestado deve ser maior que zero (o sinal é dado pelo lado).');
  if (['SIM', 'NAO'].indexOf(Controle_norm(c.retencao)) === -1) e.push('Retenção deve ser Sim ou Não.');
  if (CT_SITUACOES.map(Controle_norm).indexOf(Controle_norm(c.situacao)) === -1) e.push('Situação deve ser EM ESPERA, VÁLIDA ou CANCELADA.');
  return e;
}

/** Linha da aba "BAs de Contestação" (A:M) para uma contestação da brisanet. */
function Contest_linhaBAs(c) {
  var p = String(c.periodo);
  var sit = Controle_norm(c.situacao) === 'CANCELADA' ? 'CANCELADO' : c.situacao;
  return [c.dataInicio || '', c.protocolo, c.operadora, c.tipoParceiro, p.substring(4, 6) + '/' + p.substring(0, 4), Math.abs(Number(c.valor) || 0),
          Controle_norm(c.retencao) === 'SIM' ? 'COM RETENÇÃO' : 'SEM RETENÇÃO', c.cdrSolicitado || '', c.cdrRecebido || '', c.cdr || '',
          sit, c.dataFinal || '', c.obs || ''];
}

// ---- Registro (planilha do sistema) ---------------------------------------------

function Contest_daLinha(r) {
  var s = function (k) { var v = r[CT_COL[k]]; return v instanceof Date ? Utilities.formatDate(v, 'America/Sao_Paulo', 'dd/MM/yyyy') : String(v === null || v === undefined ? '' : v); };
  return { id: s('id'), versao: Number(r[CT_COL.versao]) || 1, status: s('status'), protocolo: s('protocolo'), lado: s('lado'),
    dataInicio: s('data_inicio'), operadora: s('operadora'), tipoBrisa: s('tipo_brisanet'), tipoParceiro: s('tipo_parceiro'),
    periodo: s('periodo').replace(/\.0+$/, ''), valor: Number(r[CT_COL.valor]) || 0, retencao: s('retencao'), cdrSolicitado: s('cdr_solicitado'),
    cdrRecebido: s('cdr_recebido'), cdr: s('cdr'), situacao: s('situacao'), dataFinal: s('data_final'), obs: s('obs'),
    usuario: s('usuario'), data: r[CT_COL.data] instanceof Date ? Utilities.formatDate(r[CT_COL.data], 'America/Sao_Paulo', 'yyyy-MM-dd HH:mm') : s('data') };
}

function Contest_paraLinha(c, email) {
  return [c.id, c.versao, c.status, c.protocolo, c.lado, c.dataInicio || '', c.operadora, c.tipoBrisa, c.tipoParceiro, String(c.periodo),
          Math.abs(Number(c.valor) || 0), c.retencao, c.cdrSolicitado || '', c.cdrRecebido || '', c.cdr || '', c.situacao,
          c.dataFinal || '', c.obs || '', email || '', new Date()];
}

/** Todas as versões gravadas: { aba, dados:[linhas brutas], lista:[objetos] }. */
function Contest_ler() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_CONTESTACOES'));
  if (!aba || aba.getLastRow() < 2) return { aba: aba, dados: [], lista: [] };
  var dados = aba.getRange(2, 1, aba.getLastRow() - 1, CT_CAB.length).getValues();
  return { aba: aba, dados: dados, lista: dados.map(Contest_daLinha) };
}

/**
 * Protocolo interno para contestação cadastrada sem protocolo (a tela não pede mais o protocolo, 08/12/2026):
 * SIS-AAAAMM-NNNN, sequência por mês contando os ids já registrados. Determinístico entre conferir e gravar.
 */
function Contest_protocoloInterno(lista, periodo) {
  var pref = 'SIS-' + periodo + '-', ids = {};
  (lista || []).forEach(function (c) { if (String(c.protocolo || '').indexOf(pref) === 0) ids[c.id] = 1; });
  return pref + ('0000' + (Object.keys(ids).length + 1)).slice(-4);
}

/** Na edição, campo que a tela não manda (protocolo, datas, CDR) fica com o valor da versão anterior. */
function Contest_mesclar(anterior, dados) {
  var x = JSON.parse(JSON.stringify(anterior));
  Object.keys(dados || {}).forEach(function (k) { if (k !== 'id' && k !== 'motivo' && dados[k] !== undefined && dados[k] !== null) x[k] = dados[k]; });
  return x;
}

function Contest_ativas(lista) { return lista.filter(function (c) { return c.status === 'ATIVO'; }); }

// ---- Plano (NÃO grava) ----------------------------------------------------------

/** Lê A:T do Controle e as fórmulas de M:P. */
function Contest_lerControle() {
  var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
  if (!aba) throw new Error("Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle.");
  var n = Math.max(aba.getLastRow() - CTRL_PRIM + 1, 1);
  return { aba: aba, n: n, v: aba.getRange(CTRL_PRIM, 1, n, 20).getValues(), fMP: aba.getRange(CTRL_PRIM, CTRL_COL_M, n, 4).getFormulas() };
}

/**
 * Monta o resultado de uma ação sem gravar nada.
 * acao: 'REGISTRAR' (dados = contestação nova) | 'ATUALIZAR' (dados com id) | 'CANCELAR' ({ id, motivo }).
 * Devolve { erros, avisos, nova, anterior, celulas:[{rotulo, col, idx, atual, novo, acao, formula}], bas, encontro:{antes, depois} }.
 */
function Contest_planejar(acao, dados, d, lidos, basVals) {
  var erros = [], avisos = [], ativas = Contest_ativas(lidos.lista), anterior = null, nova;
  if (acao === 'REGISTRAR') {
    nova = Contest_normalizar(dados);
    if (!nova.protocolo && /^\d{6}$/.test(nova.periodo)) nova.protocolo = Contest_protocoloInterno(lidos.lista, nova.periodo);
    if (!nova.dataInicio) nova.dataInicio = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy');
    nova.id = 'CT-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMddHHmmss') + '-' + ('00000' + Math.floor(Math.random() * 1e6)).slice(-6); nova.versao = 1;
    if (ativas.some(function (c) { return Controle_norm(c.protocolo) === Controle_norm(nova.protocolo) && c.lado === nova.lado; }))
      erros.push({ codigo: 'CONTEST_DUPLICADA', mensagem: 'O protocolo ' + nova.protocolo + ' já está cadastrado. Use "Editar" nele.' });
  } else {
    anterior = ativas.filter(function (c) { return c.id === String(dados.id); })[0];
    if (!anterior) return { erros: [{ codigo: 'CONTEST_INEXISTENTE', mensagem: 'Contestação ' + dados.id + ' não encontrada (ou já substituída).' }], avisos: [], celulas: [] };
    nova = acao === 'CANCELAR' ? JSON.parse(JSON.stringify(anterior)) : Contest_normalizar(Contest_mesclar(anterior, dados));
    nova.id = anterior.id; nova.versao = anterior.versao + 1;
    if (acao === 'CANCELAR') { nova.situacao = 'CANCELADA'; nova.obs = (anterior.obs ? anterior.obs + ' | ' : '') + 'Cancelada: ' + (dados.motivo || ''); }
    if (acao === 'CANCELAR' && !String(dados.motivo || '').trim()) erros.push({ codigo: 'CONTEST_SEM_MOTIVO', mensagem: 'Informe o motivo do cancelamento.' });
  }
  nova.status = 'ATIVO';
  Contest_validar(nova).forEach(function (m) { erros.push({ codigo: 'CONTEST_CAMPO', mensagem: m }); });
  if (erros.length) return { erros: erros, avisos: avisos, celulas: [], nova: nova, anterior: anterior };

  var depois = ativas.filter(function (c) { return !anterior || c.id !== anterior.id; }).concat([nova]);
  var alvos = {};                                           // linhas+lados afetados (antes e depois, se mudou de linha)
  [anterior, nova].forEach(function (c) { if (c) alvos[Contest_chave(c)] = c; });
  var celulas = [], linhasMexidas = {};
  Object.keys(alvos).forEach(function (k) {
    var c = alvos[k], a = Controle_acharLinha(d, { periodo: c.periodo, holding: c.operadora, tipoBrisa: c.tipoBrisa, tipoParceiro: c.tipoParceiro });
    var rot = c.operadora + ' ' + c.tipoBrisa + '→' + c.tipoParceiro + ' ' + c.periodo;
    if (a.idx === -1) { erros.push({ codigo: 'CONTROLE_LINHA_AUSENTE', mensagem: 'O Controle não tem a linha ' + rot + '. Adicione a linha e confira de novo.' }); return; }
    var mesmo = function (x) { return Contest_chave(x) === k; };
    var aggAntes = Contest_agregar(ativas.filter(mesmo), c.lado), aggDepois = Contest_agregar(depois.filter(mesmo), c.lado);
    aggDepois.semRetencaoFora.forEach(function (x) {
      avisos.push({ id: 'CONTEST_SEM_RET:' + x.protocolo, mensagem: 'Linha ' + rot + ': a contestação ' + x.protocolo + ' (R$ ' + Number(x.valor).toFixed(2) +
        ', sem retenção) não entra na célula, porque há contestação com retenção na mesma linha. Ela fica registrada no sistema' + (c.lado === 'BRISANET' ? ' e na aba BAs' : '') + '.' });
    });
    var colV = c.lado === 'BRISANET' ? CTRL_COL_M : CTRL_COL_O, colR = colV + 1;
    [[colV, aggDepois.valor, aggAntes.n ? aggAntes.valor : null], [colR, aggDepois.retencao, aggAntes.n ? aggAntes.retencao : null]].forEach(function (x) {
      var col = x[0], novo = x[1], esperado = x[2], bruto = d.v[a.idx][col - 1], f = d.fMP[a.idx][col - CTRL_COL_M];
      var numerico = col === colV, atual = numerico ? EC_num(bruto) : String(bruto || '');
      var igual = numerico ? Math.abs(atual - novo) < 0.005 : Controle_norm(atual) === Controle_norm(novo);
      var cel = { idx: a.idx, col: col, atual: atual, novo: novo, formula: f || '',
                  rotulo: Controle_a1(CTRL_PRIM + a.idx, col) + ' (' + rot + ', ' + (c.lado === 'BRISANET' ? 'contestação brisanet' : 'contestação relacionada') + (numerico ? '' : ' · retenção') + ')' };
      var vazio = numerico ? Math.abs(atual) < 0.005 : (atual === '' || Controle_norm(atual) === 'NAO');
      var bateEsperado = esperado !== null && (numerico ? Math.abs(atual - esperado) < 0.005 : Controle_norm(atual) === Controle_norm(esperado));
      if (igual) cel.acao = 'IGUAL';
      else if (!f && (vazio || bateEsperado)) cel.acao = 'ESCREVER';
      else {
        cel.acao = 'SOBRESCREVER';
        avisos.push({ id: 'CONTROLE_SOBRESCREVE:' + Controle_a1(CTRL_PRIM + a.idx, col), mensagem: 'Controle ' + cel.rotulo + ' já tem ' +
          (numerico ? 'R$ ' + atual.toFixed(2) : '"' + atual + '"') + (f ? ' (fórmula ' + f + ')' : '') + ', que não veio do cadastro de contestações. Gravar troca por ' +
          (numerico ? 'R$ ' + Number(novo).toFixed(2) : '"' + novo + '"') + '.' });
      }
      celulas.push(cel); linhasMexidas[a.idx] = true;
    });
  });

  // BAs de Contestação: só protocolos da brisanet.
  var bas = null;
  if (nova.lado === 'BRISANET' || (anterior && anterior.lado === 'BRISANET')) {
    var achou = -1;
    (basVals || []).forEach(function (r, i) { if (achou === -1 && Controle_norm(r[1]) === Controle_norm((anterior || nova).protocolo)) achou = i; });
    if (nova.lado === 'BRISANET') bas = { acao: achou === -1 ? 'INCLUIR' : 'ATUALIZAR', linha: achou === -1 ? null : BAS_PRIM + achou, valores: Contest_linhaBAs(nova) };
    else bas = achou === -1 ? null : { acao: 'ATUALIZAR', linha: BAS_PRIM + achou, valores: Contest_linhaBAs(Object.assign({}, anterior, { situacao: 'CANCELADA', obs: 'Passou para contestação da relacionada' })) };
    if (acao === 'REGISTRAR' && achou !== -1) avisos.push({ id: 'BAS_JA_EXISTE:' + nova.protocolo, mensagem: 'A aba BAs de Contestação já tem o protocolo ' + nova.protocolo +
      ' (linha ' + (BAS_PRIM + achou) + ', digitado à mão). Gravar atualiza essa linha em vez de criar outra.' });
  }

  // Encontro de contas do mês da linha: antes × depois (simulado, a planilha recalcula sozinha).
  var encontro = Contest_simularEncontro(d, celulas, nova.periodo, nova.operadora);
  return { erros: erros, avisos: avisos, celulas: celulas, bas: bas, nova: nova, anterior: anterior, encontro: encontro };
}

function Contest_normalizar(x) {
  var t = function (v) { return String(v === null || v === undefined ? '' : v).trim(); };
  var ret = Controle_norm(x.retencao) === 'SIM' ? 'Sim' : (Controle_norm(x.retencao) === 'NAO' ? 'Não' : t(x.retencao));
  var sit = CT_SITUACOES.filter(function (s) { return Controle_norm(s) === Controle_norm(x.situacao); })[0] || t(x.situacao) || 'EM ESPERA';
  return { protocolo: t(x.protocolo), lado: t(x.lado).toUpperCase(), dataInicio: t(x.dataInicio), operadora: Controle_norm(x.operadora),
    tipoBrisa: Controle_norm(x.tipoBrisa), tipoParceiro: Controle_norm(x.tipoParceiro), periodo: t(x.periodo),
    valor: Math.round((Number(String(x.valor).replace(',', '.')) || 0) * 100) / 100, retencao: ret,
    cdrSolicitado: t(x.cdrSolicitado), cdrRecebido: t(x.cdrRecebido), cdr: t(x.cdr), situacao: sit, dataFinal: t(x.dataFinal), obs: t(x.obs) };
}

/** Encontro de contas do grupo da operadora no mês, antes e depois das células planejadas. */
function Contest_simularEncontro(d, celulas, periodo, operadora) {
  var grupos = JSON.parse(Config_obter('EC_GRUPOS'));
  var antes = EC_porPeriodo(d.v, CTRL_PRIM)[periodo] || [];
  var copia = d.v.map(function (r) { return r.slice(); });
  celulas.forEach(function (c) { copia[c.idx][c.col - 1] = c.novo; });
  var depois = EC_porPeriodo(copia, CTRL_PRIM)[periodo] || [];
  var resumo = function (linhas) {
    var m = EC_mes(linhas, grupos);
    return m.grupos.filter(function (g) { return g.operadora === Controle_norm(operadora); }).map(function (g) { return { chave: g.chave, r: g.r }; });
  };
  return { antes: resumo(antes), depois: resumo(depois) };
}

// ---- Gravação (só depois da conferência, dentro do lock) -------------------------

/** Grava registro (versão), células M:P do Controle e a aba BAs. Devolve linhas de log. */
function Contest_aplicar(plano, lidos, d, email) {
  var logs = [];
  // 1) Registro versionado: anterior vira SUBSTITUIDO, nova versão ATIVO.
  var aba = Persist_aba(Config_obter('ABA_CONTESTACOES'), CT_CAB);
  if (plano.anterior) {
    var dados = lidos.dados, mudou = false;
    dados.forEach(function (r) { if (String(r[CT_COL.id]) === plano.anterior.id && r[CT_COL.status] === 'ATIVO') { r[CT_COL.status] = 'SUBSTITUIDO'; mudou = true; } });
    if (mudou) aba.getRange(2, 1, dados.length, CT_CAB.length).setValues(dados);
  }
  aba.getRange(aba.getLastRow() + 1, 1, 1, CT_CAB.length).setValues([Contest_paraLinha(plano.nova, email)]);
  logs.push('Contestação ' + plano.nova.protocolo + ' registrada (versão ' + plano.nova.versao + ', ' + plano.nova.situacao + ').');

  // 2) Controle: uma escrita por linha (M:N ou O:P juntas).
  var porLinha = {};
  plano.celulas.filter(function (c) { return c.acao !== 'IGUAL'; }).forEach(function (c) {
    var k = c.idx + '|' + (c.col <= CTRL_COL_N ? 'MN' : 'OP');
    (porLinha[k] = porLinha[k] || { idx: c.idx, col: c.col <= CTRL_COL_N ? CTRL_COL_M : CTRL_COL_O, cel: {} }).cel[c.col] = c;
  });
  Object.keys(porLinha).forEach(function (k) {
    var p = porLinha[k], v0 = d.v[p.idx][p.col - 1], v1 = d.v[p.idx][p.col];
    var f0 = d.fMP[p.idx][p.col - CTRL_COL_M], f1 = d.fMP[p.idx][p.col - CTRL_COL_M + 1];
    var a = p.cel[p.col] ? p.cel[p.col].novo : (f0 || v0), b = p.cel[p.col + 1] ? p.cel[p.col + 1].novo : (f1 || v1);
    d.aba.getRange(CTRL_PRIM + p.idx, p.col, 1, 2).setValues([[a, b]]);
    Object.keys(p.cel).forEach(function (c) { var x = p.cel[c]; logs.push('Controle ' + x.rotulo + ': ' + (typeof x.atual === 'number' ? x.atual.toFixed(2) : '"' + x.atual + '"') + ' → ' + (typeof x.novo === 'number' ? x.novo.toFixed(2) : '"' + x.novo + '"') + '.'); });
  });
  if (!Object.keys(porLinha).length) logs.push('Controle: nada a alterar (valores já iguais).');

  // 3) BAs de Contestação.
  if (plano.bas) {
    var bas = Persist_controle().getSheetByName(Config_obter('ABA_BAS'));
    if (!bas) logs.push('Aba "' + Config_obter('ABA_BAS') + '" não existe no Controle: protocolo não lançado lá.');
    else {
      var linha = plano.bas.linha || Math.max(Contest_ultimaLinhaBAs(bas) + 1, BAS_PRIM);
      bas.getRange(linha, 1, 1, BAS_NCOL).setValues([plano.bas.valores]);
      logs.push('BAs de Contestação: linha ' + linha + (plano.bas.acao === 'INCLUIR' ? ' incluída' : ' atualizada') + ' (' + plano.bas.valores[1] + ').');
    }
  }
  return logs;
}

/** Última linha com protocolo (coluna B) na aba BAs (a aba tem formatação até a linha 1000). */
function Contest_ultimaLinhaBAs(bas) {
  var n = bas.getLastRow();
  if (n < BAS_PRIM) return BAS_PRIM - 1;
  var col = bas.getRange(BAS_PRIM, 2, n - BAS_PRIM + 1, 1).getValues();
  for (var i = col.length - 1; i >= 0; i--) if (String(col[i][0]).trim() !== '') return BAS_PRIM + i;
  return BAS_PRIM - 1;
}

function Contest_lerBAs() {
  var bas = Persist_controle().getSheetByName(Config_obter('ABA_BAS'));
  if (!bas) return [];
  var ult = Contest_ultimaLinhaBAs(bas);
  return ult < BAS_PRIM ? [] : bas.getRange(BAS_PRIM, 1, ult - BAS_PRIM + 1, BAS_NCOL).getValues();
}

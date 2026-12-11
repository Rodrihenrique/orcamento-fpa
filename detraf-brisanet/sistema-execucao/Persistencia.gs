// ==============================================================================
// CAMADA DE PERSISTÊNCIA — única que toca planilha e Drive.
// Só é chamada pela aprovação (nunca na leitura/conferência).
//
// Destinos:
//  1) Controle › Lancamentos  : histórico versionado (ATIVO / SUBSTITUIDO / ESTORNADO)
//  2) Controle (original) › "Controle - DETRAF E DEROAM": colunas I/J das linhas já existentes (Controle.gs)
//  3) Sistema › AAAAMM        : registro completo das linhas (bloco/lote/versão/status) — fonte da verdade
//  4) DETRAF Devedor (original) › AAAAMM: projeção das versões vigentes no modelo da planilha (Devedor.gs)
//  5) Drive › Originais/<PROVEDOR>/AAAAMM: arquivo original intacto
//  6) Sistema › BillKeep       : B&K por período × operadora (ATIVO / SUBSTITUIDO / ESTORNADO); K/L no Controle
// Nunca apagamos linha. Gravação sempre em lote (setValues por faixa).
// ==============================================================================

var LANC_CAB = ['id', 'lote', 'versao', 'status', 'periodo', 'tipo_brisanet', 'tipo_parceiro',
  'holding', 'direcao', 'chamadas', 'minutos', 'valor', 'hash_arquivos', 'arquivos',
  'linhas', 'usuario', 'data', 'chave', 'parser', 'obs'];
var LANC_COL = {}; LANC_CAB.forEach(function (n, i) { LANC_COL[n] = i; });

// Detalhe mensal: 16 colunas padrão (A–P) + controle (Q–U)
var DET_CAB = ['EOT Credora', 'EOT Devedora', 'P. Referência', 'P. de Tráfego', 'POI', 'Tipo Relatório',
  'Descritor de CDR', 'Grupo Horário', 'Chamadas', 'Duração em Minutos', 'Tarifa Aplicável', 'Valor Líquido',
  'Valor COFINS e PIS/PASEP', 'Valor ICMS', 'Valor Bruto', 'CN', 'Bloco', 'Lote', 'Versão', 'Status', 'Arquivo de origem'];
var DET_COL = { BLOCO: 16, LOTE: 17, VERSAO: 18, STATUS: 19 };   // índices 0-based
var DET_LOTE_LINHAS = 5000;                                      // linhas por escrita

var MESES_PT = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];

/** Planilha ORIGINAL de Controle (só a aba de controle é tocada; nunca criamos abas nela). */
// ---- Memória da execução ----------------------------------------------------------
// A busca do e-mail confere vários arquivos numa execução só. Com a memória ligada, Anexo 5, Controle,
// Lançamentos, detalhe do B&K e abas do Devedor são lidos uma vez. Desligar SEMPRE antes de gravar.
var EXEC_MEMO = null;
function Memo_ligar() { EXEC_MEMO = {}; }
function Memo_desligar() { EXEC_MEMO = null; }
function Memo_obter(chave, fn) {
  if (!EXEC_MEMO) return fn();
  if (!Object.prototype.hasOwnProperty.call(EXEC_MEMO, chave)) EXEC_MEMO[chave] = fn();
  return EXEC_MEMO[chave];
}

function Persist_controle() { return SpreadsheetApp.openById(Config_obter('ID_PLANILHA_CONTROLE')); }
/** Planilha do sistema: abas Lancamentos, Log e AAAAMM. Sem ID próprio, usa a do detalhe. */
function Persist_sistema() { return SpreadsheetApp.openById(Config_obter('ID_PLANILHA_SISTEMA') || Config_obter('ID_PLANILHA_DETALHE')); }
function Persist_detalhe() { return Persist_sistema(); }

/** Nome do mês em português ('202610' → 'OUTUBRO'). */
function Persist_nomeMes(aaaamm) { return MESES_PT[parseInt(String(aaaamm).substring(4, 6), 10) - 1] || ''; }

function Persist_aba(nome, cabecalho) {
  var ss = Persist_sistema();
  var aba = ss.getSheetByName(nome);
  if (!aba) {
    aba = ss.insertSheet(nome);
    aba.getRange(1, 1, 1, cabecalho.length).setValues([cabecalho]).setFontWeight('bold')
      .setBackground('#FF5022').setFontColor('#FFFFFF');
    aba.setFrozenRows(1);
  }
  return aba;
}

function Persist_periodoAnterior(aaaamm) {
  var a = parseInt(aaaamm.substring(0, 4), 10), m = parseInt(aaaamm.substring(4, 6), 10) - 1;
  if (m === 0) { m = 12; a -= 1; }
  return a + (m < 10 ? '0' : '') + m;
}

function Persist_lerLancamentos() { return Memo_obter('LANC', Persist_lerLancamentosSemMemo); }
function Persist_lerLancamentosSemMemo() {
  var aba = Persist_aba(Config_obter('ABA_LANCAMENTOS'), LANC_CAB);
  return { aba: aba, dados: aba.getLastRow() > 1 ? aba.getRange(2, 1, aba.getLastRow() - 1, LANC_CAB.length).getValues() : [] };
}

/** Linha de Lancamentos → item enxuto usado por Controle.gs e Devedor.gs (valor em reais). */
function Persist_itemAtivo(r) {
  return { chave: r[LANC_COL.chave], lote: r[LANC_COL.lote], periodo: String(r[LANC_COL.periodo]), tipoBrisa: r[LANC_COL.tipo_brisanet],
    tipoParceiro: r[LANC_COL.tipo_parceiro], holding: r[LANC_COL.holding], direcao: r[LANC_COL.direcao], valor: Number(r[LANC_COL.valor]) };
}

/** Lê Lancamentos uma vez e monta o contexto da validação. */
function Persist_contextoValidacao(periodo) {
  var dados = Persist_lerLancamentos().dados;
  var ctx = {
    periodoEsperado: '', hashesAprovados: {}, ativosPorChave: {}, anteriorPorSerie: {}, ativos: [],
    limiteVariacaoPct: Config_obter('LIMITE_VARIACAO_PCT'),
    toleranciaTotalCentavos: Config_obter('TOLERANCIA_TOTAL_CENTAVOS')
  };
  var anterior = periodo ? Persist_periodoAnterior(periodo) : '';
  dados.forEach(function (r) {
    if (r[LANC_COL.status] !== 'ATIVO') return;
    var centavos = Math.round(Number(r[LANC_COL.valor]) * 100);
    ctx.ativosPorChave[r[LANC_COL.chave]] = { valorCentavos: centavos, hash: r[LANC_COL.hash_arquivos], lote: r[LANC_COL.lote] };
    ctx.ativos.push(Persist_itemAtivo(r));
    String(r[LANC_COL.hash_arquivos]).split(',').forEach(function (h) {
      if (h) ctx.hashesAprovados[h] = { lote: r[LANC_COL.lote], data: Utilities.formatDate(new Date(r[LANC_COL.data]), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') };
    });
    if (anterior && String(r[LANC_COL.periodo]) === anterior) {
      var serie = [r[LANC_COL.tipo_brisanet], r[LANC_COL.tipo_parceiro], r[LANC_COL.holding], r[LANC_COL.direcao]].join('|');
      ctx.anteriorPorSerie[serie] = centavos;
    }
  });
  return ctx;
}

// ---- Drive: originais ---------------------------------------------------------

/**
 * Guarda o arquivo original, intacto, com o nome no padrão GFX (upload.nomeDrive; ver Rel_nomeOriginalDrive), em Originais/<PROVEDOR>/<Detraf Credor|Detraf Devedor>/<AAAAMM>.
 * O hash SHA-256 vai na descrição do arquivo no Drive ("sha256:<hash>"): é ele que garante a idempotência
 * (mesmo arquivo de novo = reaproveita) e que a Consulta usa para achar o original.
 * Nome igual com conteúdo diferente na mesma pasta: o novo ganha " (2)", " (3)"… antes da extensão.
 * upload.provedor vem de Api_analisar (ex.: CLARO, TIM, "CLARO+TIM"; SEM_PROVEDOR se não houve linha válida).
 */
function Persist_guardarOriginal(periodo, upload) {
  var raiz = DriveApp.getFolderById(Config_obter('ID_PASTA_ORIGINAIS'));
  var prov = Persist_pasta(raiz, upload.provedor || 'SEM_PROVEDOR');
  var pasta = Persist_pasta(upload.subpasta ? Persist_pasta(prov, upload.subpasta) : prov, periodo);
  var base = upload.nomeDrive || upload.nome;
  // Idempotência pelo hash, em qualquer nome: o mesmo arquivo aprovado de novo reaproveita o que já está na pasta.
  var marca = 'sha256:' + upload.hash, nome = base, n = 1;
  var todos = pasta.getFiles();   // pasta do mês: poucos arquivos
  while (todos.hasNext()) { var g = todos.next(); if (g.getDescription() === marca) return g.getUrl(); }
  while (true) {
    var it = pasta.getFilesByName(nome), ocupado = false;
    while (it.hasNext()) {
      var f = it.next();
      if (f.getDescription() === marca) return f.getUrl();      // mesmo arquivo já guardado
      ocupado = true;
    }
    if (!ocupado) break;
    n++; nome = Persist_nomeComSufixo(base, n);
  }
  var blob = Utilities.newBlob(Utilities.base64Decode(upload.base64), 'application/octet-stream', nome);
  var arq = pasta.createFile(blob);
  arq.setDescription(marca);
  return arq.getUrl();
}

/** "a.csv", 2 → "a (2).csv". */
function Persist_nomeComSufixo(nome, n) {
  var i = nome.lastIndexOf('.');
  return i > 0 ? nome.substring(0, i) + ' (' + n + ')' + nome.substring(i) : nome + ' (' + n + ')';
}

function Persist_pasta(pai, nome) {
  var it = pai.getFoldersByName(nome);
  return it.hasNext() ? it.next() : pai.createFolder(nome);
}

// ---- Lancamentos --------------------------------------------------------------

/**
 * Grava o lote em Lancamentos. Chamar SOMENTE dentro do lock.
 * 1) marca versões ATIVAS anteriores das mesmas chaves como SUBSTITUIDO (1 escrita)
 * 2) acrescenta as novas linhas (1 escrita)
 * Devolve { n, versaoPorChave:{chave:versão}, loteAnteriorPorChave:{chave:lote} }.
 */
function Persist_gravarLote(loteId, grupos, hashes, nomesArquivos, parserId, usuario) {
  var l = Persist_lerLancamentosSemMemo(), aba = l.aba, existentes = l.dados, agora = new Date();

  var versaoPorChave = {}, loteAnteriorPorChave = {};
  existentes.forEach(function (r) {
    var k = r[LANC_COL.chave], v = Number(r[LANC_COL.versao]) || 1;
    if (!versaoPorChave[k] || v > versaoPorChave[k]) versaoPorChave[k] = v;
  });
  var chavesNovas = {}; grupos.forEach(function (g) { chavesNovas[g.chave] = true; });
  var mudou = false;
  existentes.forEach(function (r) {
    if (r[LANC_COL.status] === 'ATIVO' && chavesNovas[r[LANC_COL.chave]]) {
      r[LANC_COL.status] = 'SUBSTITUIDO'; loteAnteriorPorChave[r[LANC_COL.chave]] = r[LANC_COL.lote]; mudou = true;
    }
  });
  if (mudou) aba.getRange(2, 1, existentes.length, LANC_CAB.length).setValues(existentes);

  var novaVersao = {};
  var novas = grupos.map(function (g, i) {
    var versao = (versaoPorChave[g.chave] || 0) + 1; novaVersao[g.chave] = versao;
    return [loteId + '-' + (i + 1), loteId, versao, 'ATIVO', g.periodo, g.tipoBrisa, g.tipoParceiro,
      g.holding, g.direcao, g.chamadas, Math.round(g.minutos * 10) / 10, Modelo_centavosParaReais(g.totalCentavos),
      hashes.join(','), nomesArquivos.join(' | '), g.linhas, usuario, agora, g.chave, parserId, ''];
  });
  if (novas.length) aba.getRange(aba.getLastRow() + 1, 1, novas.length, LANC_CAB.length).setValues(novas);
  return { n: novas.length, versaoPorChave: novaVersao, loteAnteriorPorChave: loteAnteriorPorChave };
}

// ---- Detalhe mensal -----------------------------------------------------------

/** Aba AAAAMM; criada copiando o Modelo (mantém formatação e cabeçalho). */
function Persist_abaDetalhe(periodo) {
  var ss = Persist_detalhe(), aba = ss.getSheetByName(periodo);
  if (aba) return aba;
  var modelo = ss.getSheetByName(Config_obter('ABA_MODELO_DETALHE'));
  if (modelo) {
    aba = modelo.copyTo(ss).setName(periodo);
    aba.getRange(2, 1, Math.max(aba.getMaxRows() - 1, 1), DET_CAB.length).clearContent();
    ss.setActiveSheet(aba); ss.moveActiveSheet(ss.getNumSheets());
  } else {   // sem aba Modelo: cria em branco com o cabeçalho padrão
    aba = ss.insertSheet(periodo);
    aba.getRange(1, 1, 1, DET_CAB.length).setValues([DET_CAB]).setFontWeight('bold');
    aba.setFrozenRows(1);
  }
  return aba;
}

/**
 * Grava as linhas dos grupos no detalhe do período. Chamar dentro do lock.
 * Versões anteriores da mesma chave (lote anterior + bloco) viram SUBSTITUIDO.
 */
function Persist_gravarDetalhe(periodo, grupos, loteId, versaoPorChave, loteAnteriorPorChave) {
  var aba = Persist_abaDetalhe(periodo);

  var ultima = aba.getLastRow();
  if (ultima > 1 && Object.keys(loteAnteriorPorChave).length) {
    var rSt = aba.getRange(2, DET_COL.BLOCO + 1, ultima - 1, 4);          // Q:T
    var vals = rSt.getValues(), mudou = false;
    grupos.forEach(function (g) {
      var antigo = loteAnteriorPorChave[g.chave], bloco = Calculo_tituloBloco(g);
      if (!antigo) return;
      vals.forEach(function (v) {
        if (v[1] === antigo && v[0] === bloco && v[3] === 'ATIVO') { v[3] = 'SUBSTITUIDO'; mudou = true; }
      });
    });
    if (mudou) rSt.setValues(vals);
  }

  var linhas = [];
  grupos.forEach(function (g) {
    var bloco = Calculo_tituloBloco(g);
    g.registros.forEach(function (r) {
      var c = r.colunas, d = r.detalhe;
      linhas.push([c[0], c[1], c[2], d.periodoTrafego, d.poi, c[5], d.descritor, c[7], r.chamadas, r.minutos,
        d.tarifa, d.liquido, d.piscofins, d.icms, Modelo_centavosParaReais(r.valorCentavos), d.cn,
        bloco, loteId, versaoPorChave[g.chave], 'ATIVO', r.arquivo]);
    });
  });
  var inicio = Math.max(aba.getLastRow(), 1) + 1;
  if (inicio + linhas.length > aba.getMaxRows()) aba.insertRowsAfter(aba.getMaxRows(), inicio + linhas.length - aba.getMaxRows());
  for (var i = 0; i < linhas.length; i += DET_LOTE_LINHAS) {
    var fatia = linhas.slice(i, i + DET_LOTE_LINHAS);
    aba.getRange(inicio + i, 1, fatia.length, DET_CAB.length).setValues(fatia);
  }
  return linhas.length;
}

/**
 * Marca as linhas do lote como ESTORNADO no detalhe do período e devolve à situação ATIVO as linhas
 * das versões anteriores reativadas (reativar = [{ lote, bloco }]). Uma leitura e uma escrita.
 */
function Persist_estornarDetalhe(periodo, loteId, reativar) {
  var aba = Persist_detalhe().getSheetByName(periodo);
  if (!aba || aba.getLastRow() < 2) return { estornadas: 0, reativadas: 0 };
  var r = aba.getRange(2, DET_COL.BLOCO + 1, aba.getLastRow() - 1, 4), v = r.getValues(), n = 0, m = 0;
  var volta = {}; (reativar || []).forEach(function (x) { volta[x.lote + '|' + x.bloco] = true; });
  v.forEach(function (x) {
    if (x[1] === loteId && x[3] === 'ATIVO') { x[3] = 'ESTORNADO'; n++; }
    else if (x[3] === 'SUBSTITUIDO' && volta[x[1] + '|' + x[0]]) { x[3] = 'ATIVO'; m++; }
  });
  if (n || m) r.setValues(v);
  return { estornadas: n, reativadas: m };
}

/**
 * Versão anterior de cada lançamento estornado: a SUBSTITUIDO de maior versão abaixo da estornada,
 * na mesma chave. Volta a ATIVO, com observação. Altera `dados` no lugar; devolve as linhas reativadas.
 */
function Persist_reativarAnteriores(dados, afetadas, loteId) {
  var reativadas = [];
  afetadas.forEach(function (a) {
    var chave = a[LANC_COL.chave], v = Number(a[LANC_COL.versao]) || 1, melhor = null;
    dados.forEach(function (r) {
      if (r[LANC_COL.chave] !== chave || r[LANC_COL.status] !== 'SUBSTITUIDO') return;
      var vr = Number(r[LANC_COL.versao]) || 1;
      if (vr < v && (!melhor || vr > (Number(melhor[LANC_COL.versao]) || 1))) melhor = r;
    });
    if (!melhor) return;
    melhor[LANC_COL.status] = 'ATIVO';
    melhor[LANC_COL.obs] = (melhor[LANC_COL.obs] ? melhor[LANC_COL.obs] + ' | ' : '') + 'Reativado pelo estorno do lote ' + loteId;
    reativadas.push(melhor.slice());
  });
  return reativadas;
}

/**
 * Estorna um lote: Lancamentos + detalhe + Controle + Devedor. Não apaga histórico.
 * A versão anterior de cada chave estornada volta a valer (ATIVO), e Controle/Devedor passam a refletir ela.
 */
function Persist_estornarLote(loteId, motivo) {
  var l = Persist_lerLancamentosSemMemo(), dados = l.dados, afetadas = [];
  var antes = dados.filter(function (r) { return r[LANC_COL.status] === 'ATIVO'; }).map(Persist_itemAtivo);
  dados.forEach(function (r) {
    if (r[LANC_COL.lote] === loteId && r[LANC_COL.status] === 'ATIVO') {
      r[LANC_COL.status] = 'ESTORNADO'; r[LANC_COL.obs] = motivo; afetadas.push(r.slice());
    }
  });
  if (!afetadas.length) return { n: 0 };
  var reativadas = Persist_reativarAnteriores(dados, afetadas, loteId);
  l.aba.getRange(2, 1, dados.length, LANC_CAB.length).setValues(dados);

  var periodos = {};
  afetadas.forEach(function (r) { periodos[String(r[LANC_COL.periodo])] = periodos[String(r[LANC_COL.periodo])] || []; });
  reativadas.forEach(function (r) {
    var it = Persist_itemAtivo(r);
    (periodos[it.periodo] = periodos[it.periodo] || []).push({ lote: it.lote, bloco: Calculo_tituloBloco(it) });
  });
  var linhasDetalhe = 0, linhasReativadas = 0;
  Object.keys(periodos).forEach(function (p) {
    var d = Persist_estornarDetalhe(p, loteId, periodos[p]);
    linhasDetalhe += d.estornadas; linhasReativadas += d.reativadas;
  });
  var depois = dados.filter(function (r) { return r[LANC_COL.status] === 'ATIVO'; }).map(Persist_itemAtivo);
  var itens = afetadas.map(Persist_itemAtivo), controle, devedor;
  try { controle = Controle_desfazer(itens, antes, depois); } catch (e) { controle = ['Controle não ajustado: ' + e.message]; }
  try { devedor = Devedor_republicar(itens); } catch (e) { devedor = ['Devedor não ajustado: ' + e.message]; }
  var bk;
  try { bk = Persist_bkAposEstorno(itens, loteId, motivo); } catch (e) { bk = ['Bill & Keep não ajustado: ' + e.message]; }
  var reativ = reativadas.map(function (r) {
    return 'Versão ' + r[LANC_COL.versao] + ' (lote ' + r[LANC_COL.lote] + ') reativada: ' + r[LANC_COL.chave] + ' = R$ ' + Number(r[LANC_COL.valor]).toFixed(2) + '.';
  });
  return { n: afetadas.length, linhasDetalhe: linhasDetalhe, linhasReativadas: linhasReativadas, reativadas: reativ,
           controle: controle.concat(bk), devedor: devedor };
}

// ---- Bill & Keep ----------------------------------------------------------------

var BK_CAB = ['periodo', 'operadora', 'k', 'l', 'total', 'lote', 'data', 'status', 'resumo', 'obs'];
var BK_COL = {}; BK_CAB.forEach(function (n, i) { BK_COL[n] = i; });

function Persist_lerBK() {
  var ss = Persist_sistema(), aba = ss.getSheetByName(Config_obter('ABA_BK'));
  if (!aba || aba.getLastRow() < 2) return { aba: aba, dados: [] };
  return { aba: aba, dados: aba.getRange(2, 1, aba.getLastRow() - 1, BK_CAB.length).getValues() };
}

/** { 'AAAAMM|OP': {k, l} } dos B&K ATIVOS (o que o sistema gravou por último em K/L). */
function Persist_bkAtivos() { return Memo_obter('BK_ATIVOS', Persist_bkAtivosSemMemo); }
function Persist_bkAtivosSemMemo() {
  var out = {};
  Persist_lerBK().dados.forEach(function (r) {
    if (r[BK_COL.status] === 'ATIVO') out[String(r[BK_COL.periodo]) + '|' + r[BK_COL.operadora]] = { k: Number(r[BK_COL.k]) || 0, l: Number(r[BK_COL.l]) || 0 };
  });
  return out;
}

/** Registra um B&K calculado (o ATIVO anterior do mesmo período × operadora vira SUBSTITUIDO). Chamar no lock. */
function Persist_gravarBK(periodo, op, calc, loteId, obs) {
  var aba = Persist_aba(Config_obter('ABA_BK'), BK_CAB), l = Persist_lerBK(), mudou = false;
  l.dados.forEach(function (r) {
    if (String(r[BK_COL.periodo]) === String(periodo) && r[BK_COL.operadora] === op && r[BK_COL.status] === 'ATIVO') { r[BK_COL.status] = 'SUBSTITUIDO'; mudou = true; }
  });
  if (mudou) aba.getRange(2, 1, l.dados.length, BK_CAB.length).setValues(l.dados);
  var resumo = calc.resumo.map(function (x) { return x.credora + '>' + x.devedora + ' ' + x.valor.toFixed(2); }).join('; ');
  aba.getRange(aba.getLastRow() + 1, 1, 1, BK_CAB.length).setValues([[String(periodo), op, calc.k, calc.l, calc.total, loteId, new Date(), 'ATIVO',
    resumo.substring(0, 45000), obs || '']]);
}

/** Marca o B&K ATIVO do período × operadora como ESTORNADO. Devolve o {k,l} que estava valendo (ou zeros). */
function Persist_estornarBK(periodo, op, motivo) {
  var l = Persist_lerBK(), antes = { k: 0, l: 0 }, mudou = false;
  l.dados.forEach(function (r) {
    if (String(r[BK_COL.periodo]) === String(periodo) && r[BK_COL.operadora] === op && r[BK_COL.status] === 'ATIVO') {
      antes = { k: Number(r[BK_COL.k]) || 0, l: Number(r[BK_COL.l]) || 0 };
      r[BK_COL.status] = 'ESTORNADO'; r[BK_COL.obs] = motivo; mudou = true;
    }
  });
  if (mudou) l.aba.getRange(2, 1, l.dados.length, BK_CAB.length).setValues(l.dados);
  return antes;
}

/** Linha do detalhe/registro → linha do B&K. */
function Persist_linhaBK(credora, devedora, cn, tarifa, minutos) {
  return { credora: Modelo_normalizarEot(credora), devedora: Modelo_normalizarEot(devedora), cn: String(cn || '').trim(),
           tarifa: Modelo_numeroBR(tarifa) || 0, minutos: Modelo_numeroBR(minutos) || 0 };
}

/** Linhas ATIVAS do detalhe do período, por título de bloco (só os títulos pedidos). Uma leitura. */
function Persist_linhasDetalheBK(periodo, titulos) {
  var out = {}, quer = {}; (titulos || []).forEach(function (t) { quer[t] = true; out[t] = []; });
  var vals = Memo_obter('DET_BK:' + periodo, function () {
    var aba = Persist_detalhe().getSheetByName(String(periodo));
    return !aba || aba.getLastRow() < 2 ? [] : aba.getRange(2, 1, aba.getLastRow() - 1, DET_CAB.length).getValues();
  });
  vals.forEach(function (r) {
    if (r[DET_COL.STATUS] === 'ATIVO' && quer[r[DET_COL.BLOCO]]) out[r[DET_COL.BLOCO]].push(Persist_linhaBK(r[0], r[1], r[15], r[10], r[9]));
  });
  return out;
}

/** Alíquotas de ICMS por EOT Brisanet: aba ICMS_BK se existir; senão a semente da configuração. */
function Persist_aliquotasIcms() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_ICMS_BK')), out = {};
  if (aba && aba.getLastRow() > 1) {
    aba.getRange(2, 1, aba.getLastRow() - 1, 3).getValues().forEach(function (r) {
      var eot = Modelo_normalizarEot(r[0]); if (!eot) return;
      var a = typeof r[2] === 'number' ? r[2] : Modelo_numeroBR(String(r[2]).replace('%', ''));
      if (a > 1) a = a / 100;
      out[eot] = a;
    });
    return out;
  }
  JSON.parse(Config_obter('BK_ALIQUOTAS_PADRAO')).forEach(function (x) { out[x[0]] = x[2]; });
  return out;
}

/** Cria a aba ICMS_BK com a semente, se não existir (só na aprovação). */
function Persist_garantirAbaIcms() {
  var ss = Persist_sistema(), nome = Config_obter('ABA_ICMS_BK');
  if (ss.getSheetByName(nome)) return;
  var aba = Persist_aba(nome, ['EOT Brisanet', 'UF', 'Alíquota ICMS praticada']);
  var linhas = JSON.parse(Config_obter('BK_ALIQUOTAS_PADRAO'));
  aba.getRange(2, 1, linhas.length, 3).setValues(linhas);
}

/** Parâmetros do cálculo (fator, PIS/COFINS, alíquotas). */
function Persist_paramsBK() {
  var uf = Persist_aliquotasIcmsUF();
  return { fator: Number(Config_obter('BK_FATOR')), pisCofins: Number(Config_obter('BK_PIS_COFINS')), aliquotas: Persist_aliquotasIcms(),
           aliquotasUF: uf.aliquotasUF, eotUF: uf.eotUF };
}

/** Da mesma aba ICMS_BK (ou da semente): { aliquotasUF: {UF: a}, eotUF: {EOT: UF} }. Usado pela regra por LAC (CLARO). */
function Persist_aliquotasIcmsUF() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_ICMS_BK')), linhas;
  if (aba && aba.getLastRow() > 1) linhas = aba.getRange(2, 1, aba.getLastRow() - 1, 3).getValues();
  else linhas = JSON.parse(Config_obter('BK_ALIQUOTAS_PADRAO'));
  var out = { aliquotasUF: {}, eotUF: {} };
  linhas.forEach(function (r) {
    var eot = Modelo_normalizarEot(r[0]), uf = String(r[1] || '').trim().toUpperCase();
    if (!uf) return;
    var a = typeof r[2] === 'number' ? r[2] : Modelo_numeroBR(String(r[2]).replace('%', ''));
    if (a > 1) a = a / 100;
    if (eot) out.eotUF[eot] = uf;
    out.aliquotasUF[uf] = a;
  });
  return out;
}

/**
 * Depois de um estorno: recalcula o B&K das operadoras afetadas a partir do detalhe ATIVO.
 * Dois lados presentes → novo B&K ATIVO e K/L ajustados; senão → B&K ESTORNADO e K/L voltam a zero.
 * K/L só mudam se ainda valem o que o sistema gravou. Devolve linhas de log.
 */
function Persist_bkAposEstorno(itens, loteId, motivo) {
  var regras = Config_regrasBK(), alvos = {};
  (itens || []).forEach(function (i) {
    var op = BK_operadoraDaHolding(i.holding);
    if (op && regras[op] && i.tipoBrisa === 'SMP' && i.tipoParceiro === 'SMP') alvos[i.periodo + '|' + op] = { periodo: i.periodo, op: op };
  });
  var chaves = Object.keys(alvos);
  if (!chaves.length) return [];
  var logs = [], params = Persist_paramsBK(), cache = {};
  chaves.forEach(function (k) {
    var a = alvos[k], bl = BK_blocos(a.op);
    var det = Persist_linhasDetalheBK(a.periodo, [bl.brisa, bl.op]);
    var antes = Persist_estornarBK(a.periodo, a.op, 'Estorno do lote ' + loteId + ': ' + motivo), depois = { k: 0, l: 0 };
    var brisa = det[bl.brisa], origem = '';
    // Lado brisanet que entrou só pela busca da coluna I: o CSV do Drive continua valendo depois do estorno.
    if (!brisa.length && det[bl.op].length) {
      try { var fora = BKM_ladoBrisaFora(a.periodo, a.op, null, cache); if (fora.linhas.length) { brisa = fora.linhas; origem = ' Lado brisanet: ' + fora.rotulo + '.'; } }
      catch (e) { logs.push('B&K ' + a.op + ' ' + a.periodo + ': CSV do Drive não lido (' + e.message + ').'); }
    }
    if (brisa.length && det[bl.op].length) {
      var calc = BK_calcular(brisa, det[bl.op], regras[a.op], params);
      Persist_gravarBK(a.periodo, a.op, calc, 'ESTORNO:' + loteId, 'Recalculado após estorno do lote ' + loteId + '.' + origem);
      depois = { k: calc.k, l: calc.l };
      logs.push('B&K ' + a.op + ' ' + a.periodo + ' recalculado: K ' + calc.k.toFixed(2) + ' / L ' + calc.l.toFixed(2) + '.');
    } else logs.push('B&K ' + a.op + ' ' + a.periodo + ': sem os dois lados após o estorno; K/L voltam a zero.');
    logs = logs.concat(Controle_ajustarBK(a.periodo, a.op, antes, depois));
  });
  return logs;
}

// ---- Mapa EOT (Anexo 5) -------------------------------------------------------
// Mesmas colunas lidas pelo Auditor: A=EOT, B=operadora, E=tipo, G=área, M=UF.
function Eot_carregarMapa() { return Memo_obter('EOT', Eot_carregarMapaSemMemo); }
function Eot_carregarMapaSemMemo() {
  var cache = CacheService.getScriptCache();
  var salvo = cache.get('MAPA_EOT');
  if (salvo) return JSON.parse(salvo);
  var ss = SpreadsheetApp.openById(Config_obter('ID_PLANILHA_EOT')), aba = null;
  var gid = Config_obter('GID_ABA_EOT');           // opcional: aba específica (gid do link da planilha)
  if (gid) ss.getSheets().forEach(function (s) { if (String(s.getSheetId()) === String(gid)) aba = s; });
  if (!aba) aba = ss.getSheets()[0];
  var dados = aba.getDataRange().getValues();
  var mapa = {}, n = 0;
  for (var i = 1; i < dados.length; i++) {
    var eot = Modelo_normalizarEot(dados[i][0]);
    if (!eot) continue;
    var uf = String(dados[i][12]).trim().toUpperCase();
    var area = String(dados[i][6]).trim().toUpperCase();
    if (!uf || uf === '-') uf = area.indexOf('NACIONAL') !== -1 ? 'NACIONAL/INTERNACIONAL' : area;
    mapa[eot] = { operadora: Calculo_operadoraDoMapa(dados[i][1]), uf: uf, tipo: String(dados[i][4]).trim().toUpperCase(), mapeada: true };
    n++;
  }
  // Guarda de layout: o Anexo 5 tem milhares de EOTs; poucas significa aba/colunas erradas.
  if (n < 50) throw new Error("Anexo 5: só " + n + " EOT(s) lidas na aba '" + aba.getName() + "'. Confira GID_ABA_EOT e as colunas (A=EOT, B=operadora, E=tipo, G=área, M=UF).");
  try { cache.put('MAPA_EOT', JSON.stringify(mapa), 3600); } catch (e) { /* mapa grande demais para o cache: segue sem */ }
  return mapa;
}

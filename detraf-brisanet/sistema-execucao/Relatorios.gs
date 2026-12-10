// ==============================================================================
// CAMADA DE RELATÓRIOS — só leitura. Alimenta o Dashboard e a Consulta.
// Fonte única: aba Lancamentos (histórico versionado). Não lê a aba Controle,
// porque ela mistura valores do sistema com digitação manual.
//  - Dashboard: soma só linhas ATIVO (a versão vigente de cada projeção).
//  - Consulta : lista tudo (ATIVO, SUBSTITUIDO, ESTORNADO) para auditoria.
// Funções Rel_* sem acesso a planilha são puras e têm teste em tests/relatorios.cjs.
// ==============================================================================

var REL_LIMITE_LINHAS_CONSULTA = 3000;   // teto de lançamentos devolvidos à tela (mais recentes primeiro)

/** Converte uma linha da aba Lancamentos em objeto simples (sem Date: google.script.run não leva Date). */
function Rel_linha(r, fmtData) {
  var valor = Math.abs(Number(r[LANC_COL.valor]) || 0);
  var d = r[LANC_COL.data];
  return {
    id: String(r[LANC_COL.id]), lote: String(r[LANC_COL.lote]), versao: Number(r[LANC_COL.versao]) || 1,
    status: String(r[LANC_COL.status]), periodo: String(r[LANC_COL.periodo]),
    tipoBrisa: String(r[LANC_COL.tipo_brisanet]), tipoParceiro: String(r[LANC_COL.tipo_parceiro]),
    holding: String(r[LANC_COL.holding]), operadora: Calculo_nomeOperadora(r[LANC_COL.holding]),
    direcao: String(r[LANC_COL.direcao]),
    chamadas: Number(r[LANC_COL.chamadas]) || 0, minutos: Number(r[LANC_COL.minutos]) || 0, valor: valor,
    arquivos: String(r[LANC_COL.arquivos]), hashes: String(r[LANC_COL.hash_arquivos]),
    linhas: Number(r[LANC_COL.linhas]) || 0, usuario: String(r[LANC_COL.usuario]),
    data: d instanceof Date ? (fmtData ? fmtData(d) : d.toISOString()) : String(d || ''),
    chave: String(r[LANC_COL.chave]), parser: String(r[LANC_COL.parser]), obs: String(r[LANC_COL.obs] || '')
  };
}

function Rel_soma(a, b) { return Math.round((a + b) * 100) / 100; }

/**
 * Base do dashboard: só ATIVO. emissao = brisanet credora (a receber);
 * recebimento = brisanet devedora (a pagar). Valores em reais, positivos.
 * { meses: { AAAAMM: { emissao, recebimento, chamadas, minutos,
 *                      ops:{OP:{emissao,recebimento}}, tipos:{TIPO:{emissao,recebimento}} } } }
 */
function Rel_baseDashboard(lancs) {
  var meses = {};
  lancs.forEach(function (l) {
    if (l.status !== 'ATIVO') return;
    var m = meses[l.periodo];
    if (!m) m = meses[l.periodo] = { emissao: 0, recebimento: 0, chamadas: 0, minutos: 0, ops: {}, tipos: {} };
    var campo = l.direcao === 'EMISSAO' ? 'emissao' : 'recebimento';
    m[campo] = Rel_soma(m[campo], l.valor);
    m.chamadas += l.chamadas; m.minutos = Math.round((m.minutos + l.minutos) * 10) / 10;
    [['ops', l.operadora], ['tipos', l.tipoBrisa]].forEach(function (par) {
      var mapa = m[par[0]], k = par[1] || '—';
      if (!mapa[k]) mapa[k] = { emissao: 0, recebimento: 0 };
      mapa[k][campo] = Rel_soma(mapa[k][campo], l.valor);
    });
  });
  return { meses: meses };
}

/** Lista para a Consulta: mais recentes primeiro (data, depois id), com teto. */
function Rel_listaConsulta(lancs) {
  var lista = lancs.slice().sort(function (a, b) {
    return a.data < b.data ? 1 : a.data > b.data ? -1 : (a.id < b.id ? 1 : -1);
  });
  var total = lista.length;
  return { linhas: lista.slice(0, REL_LIMITE_LINHAS_CONSULTA), total: total, cortado: total > REL_LIMITE_LINHAS_CONSULTA };
}

/** Versões da mesma projeção (mesma chave), da mais nova para a mais antiga. */
function Rel_historicoChave(lancs, chave) {
  return lancs.filter(function (l) { return l.chave === chave; })
    .sort(function (a, b) { return b.versao - a.versao; });
}

/**
 * Soma por EOT das linhas do detalhe mensal de UM lançamento.
 * linhasDet: linhas da aba AAAAMM (ver DET_CAB). Filtra por lote + bloco.
 * Devolve { credoras, devedoras, linhas } no mesmo formato da conferência.
 */
function Rel_resumoDetalhe(linhasDet, lote, bloco, mapa) {
  var registros = [];
  linhasDet.forEach(function (c) {
    if (String(c[DET_COL.LOTE]) !== lote || String(c[DET_COL.BLOCO]) !== bloco) return;
    registros.push({
      eotBilhetagem: String(c[0]), eotRelacionada: String(c[1]),
      chamadas: Number(c[8]) || 0, minutos: Number(c[9]) || 0,
      valorCentavos: Math.round((Number(c[14]) || 0) * 100), tipoServico: ''
    });
  });
  var base = Calculo_operadoraBase(registros, mapa);
  return {
    linhas: registros.length,
    credoras: Calculo_resumoEots(registros, 'eotBilhetagem', mapa, base).map(Api_linhaEot),
    devedoras: Calculo_resumoEots(registros, 'eotRelacionada', mapa, base).map(Api_linhaEot)
  };
}

// ---- Acesso a planilha/Drive (fino, sem regra) ---------------------------------

function Rel_lerTodos() {
  var fmt = function (d) { return Utilities.formatDate(d, 'America/Sao_Paulo', 'yyyy-MM-dd HH:mm'); };
  return Persist_lerLancamentos().dados.map(function (r) { return Rel_linha(r, fmt); });
}

/**
 * Links dos arquivos originais do lançamento. Reconhece o arquivo pelo hash na descrição
 * ("sha256:<hash>", padrão atual, nome original) ou pelo prefixo <hash8>_ no nome (cargas antigas).
 * Procura em Originais/<PROVEDOR>/<subpasta>/AAAAMM (atual), Originais/<PROVEDOR>/AAAAMM e Originais/AAAAMM (legado).
 */
function Rel_linksOriginais(periodo, hashes) {
  var out = [], faltam = String(hashes).split(',').filter(Boolean);
  try {
    var pai = DriveApp.getFolderById(Config_obter('ID_PASTA_ORIGINAIS')), pastas = [];
    var it = pai.getFolders();
    while (it.hasNext()) {
      var f = it.next();
      if (f.getName() === String(periodo)) { pastas.push(f); continue; }          // legado
      var sub = f.getFoldersByName(String(periodo));
      if (sub.hasNext()) pastas.push(sub.next());                                 // legado
      var dirs = f.getFolders();                                                  // Detraf Credor / Detraf Devedor
      while (dirs.hasNext()) {
        var d = dirs.next();
        if (d.getName() === String(periodo)) continue;
        var m = d.getFoldersByName(String(periodo));
        if (m.hasNext()) pastas.push(m.next());
      }
    }
    pastas.forEach(function (pasta) {
      var arqs = pasta.getFiles();
      while (arqs.hasNext() && faltam.length) {
        var a = arqs.next(), nome = a.getName(), desc = String(a.getDescription() || '');
        var i = -1;
        faltam.forEach(function (h, j) {
          if (i === -1 && (desc === 'sha256:' + h || nome.substring(0, 9) === h.substring(0, 8) + '_')) i = j;
        });
        if (i === -1) continue;
        var legado = nome.substring(0, 9) === faltam[i].substring(0, 8) + '_';
        out.push({ nome: legado ? nome.substring(9) : nome, url: a.getUrl() });
        faltam.splice(i, 1);
      }
    });
  } catch (e) { /* sem acesso ao Drive: a tela mostra só o que tem */ }
  return out;
}

/** Detalhe de um lançamento: histórico de versões + soma por EOT + originais. */
function Rel_detalheLancamento(id) {
  var todos = Rel_lerTodos();
  var alvo = todos.filter(function (l) { return l.id === id; })[0];
  if (!alvo) throw new Error('Lançamento não encontrado: ' + id);
  var bloco = Calculo_tituloBloco({ holding: alvo.holding, direcao: alvo.direcao, tipoBrisa: alvo.tipoBrisa, tipoParceiro: alvo.tipoParceiro });
  var eots = { credoras: [], devedoras: [], linhas: 0, aviso: '' };
  var aba = Persist_detalhe().getSheetByName(alvo.periodo);
  if (!aba || aba.getLastRow() < 2) {
    eots.aviso = 'A aba ' + alvo.periodo + ' do detalhe mensal não tem linhas.';
  } else {
    var det = aba.getRange(2, 1, aba.getLastRow() - 1, DET_CAB.length).getValues();
    eots = Rel_resumoDetalhe(det, alvo.lote, bloco, Eot_carregarMapa());
    eots.aviso = eots.linhas ? '' : 'Nenhuma linha deste lote no detalhe mensal.';
  }
  return { lancamento: alvo, bloco: bloco, historico: Rel_historicoChave(todos, alvo.chave), eots: eots,
           originais: Rel_linksOriginais(alvo.periodo, alvo.hashes) };
}

// ---- Exportação GFX --------------------------------------------------------------
// Layout do arquivo aceito pelo GFX (amostra CLARO_FIXA_202611_C_ITX_...): CSV ";" sem cabeçalho,
// 15 colunas (as 15 primeiras do DETRAF, sem CN), decimal com vírgula, sem separador de milhar, CRLF.
// Nome: <HOLDING>_<AAAAMM>_C_<SERVIÇO>_<AAAAMMDDHHMMSS> (hora da geração, fuso de São Paulo).

/** Serviço no nome do GFX pelo par tipo brisanet × tipo relacionada. */
function Rel_servicoGfx(tipoBrisa, tipoParceiro) {
  var b = String(tipoBrisa).toUpperCase(), p = String(tipoParceiro).toUpperCase();
  if (b === 'ROAMING' || p === 'ROAMING') return '';
  if (b === 'SMP' && p === 'SMS') return 'SMS';
  if (b === 'SMP' && p === 'SMP') return 'ITX_SME';
  return 'ITX';
}

function Rel_nomeGfx(l, carimbo) {
  var serv = Rel_servicoGfx(l.tipoBrisa, l.tipoParceiro);
  if (!serv) throw new Error('Roaming não tem arquivo GFX.');
  return l.holding + '_' + l.periodo + '_C_' + serv + '_' + carimbo + '.csv';
}

/**
 * Nome do ORIGINAL no Drive no padrão GFX: <HOLDING>_<AAAAMM>_C_<SERVIÇO>, sem carimbo nem extensão
 * (o carimbo é a hora da aprovação e a extensão é a do arquivo original; ver Rel_nomeOriginalDrive).
 * Arquivo com mais de um serviço da mesma holding e mês: serviços juntos com "+" (ex.: ITX+SMS).
 * Sem grupo, só Roaming, ou mais de uma holding/mês no mesmo arquivo: '' (fica o nome original).
 */
function Rel_baseGfxOriginal(nomesLogicos, grupos) {
  var quer = {}, hold = {}, per = {}, serv = {};
  (nomesLogicos || []).forEach(function (n) { quer[n] = true; });
  (grupos || []).forEach(function (g) {
    if (!g.registros.some(function (r) { return quer[r.arquivo]; })) return;
    var sv = Rel_servicoGfx(g.tipoBrisa, g.tipoParceiro);
    if (!sv) return;
    hold[g.holding] = 1; per[g.periodo] = 1; serv[sv] = 1;
  });
  var h = Object.keys(hold), p = Object.keys(per), sv = ['ITX', 'ITX_SME', 'SMS'].filter(function (x) { return serv[x]; });
  if (h.length !== 1 || p.length !== 1 || !sv.length) return '';
  return h[0] + '_' + p[0] + '_C_' + sv.join('+');
}

/** Nome final no Drive: base GFX + "_" + carimbo AAAAMMDDHHMMSS + extensão do original; sem base, o nome original. */
function Rel_nomeOriginalDrive(nomeOriginal, base, carimbo) {
  if (!base) return nomeOriginal;
  var i = String(nomeOriginal).lastIndexOf('.');
  return base + '_' + carimbo + (i > 0 ? String(nomeOriginal).substring(i).toLowerCase() : '');
}

/** Valor de célula → texto do GFX: número com vírgula decimal, sem milhar; texto fica como está. */
function Rel_celGfx(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    var t = String(Math.round(v * 1e8) / 1e8);
    if (/e/i.test(t)) t = v.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
    return t.replace('.', ',');
  }
  return String(v).replace(/[;\r\n]/g, ' ').trim();
}

/** Linhas do detalhe do lançamento (lote + bloco) → { conteudo, linhas, total }. Função pura. */
function Rel_csvGfx(linhasDet, lote, bloco) {
  var out = [], total = 0;
  linhasDet.forEach(function (c) {
    if (String(c[DET_COL.LOTE]) !== lote || String(c[DET_COL.BLOCO]) !== bloco) return;
    out.push(c.slice(0, 15).map(Rel_celGfx).join(';'));
    total += Modelo_numeroBR(c[14]) || 0;
  });
  return { conteudo: out.join('\r\n') + (out.length ? '\r\n' : ''), linhas: out.length, total: Math.round(total * 100) / 100 };
}

/** CSV GFX de um lançamento (acesso à planilha). */
function Rel_gfxLancamento(id) {
  var alvo = Rel_lerTodos().filter(function (l) { return l.id === id; })[0];
  if (!alvo) throw new Error('Lançamento não encontrado: ' + id);
  var bloco = Calculo_tituloBloco({ holding: alvo.holding, direcao: alvo.direcao, tipoBrisa: alvo.tipoBrisa, tipoParceiro: alvo.tipoParceiro });
  var nome = Rel_nomeGfx(alvo, Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMddHHmmss'));
  var aba = Persist_detalhe().getSheetByName(alvo.periodo);
  if (!aba || aba.getLastRow() < 2) throw new Error('A aba ' + alvo.periodo + ' do detalhe mensal não tem linhas.');
  var r = Rel_csvGfx(aba.getRange(2, 1, aba.getLastRow() - 1, DET_CAB.length).getValues(), alvo.lote, bloco);
  if (!r.linhas) throw new Error('Nenhuma linha deste lote no detalhe mensal.');
  return { nome: nome, conteudo: r.conteudo, linhas: r.linhas, total: r.total, valorLancamento: alvo.valor, lote: alvo.lote };
}

// ---- Painel, Bill & Keep e Log (somente leitura) ----------------------------------

var REL_LIMITE_LOG = 500;          // linhas do Log devolvidas à tela (mais recentes primeiro)
var REL_PERIODOS_PENDENCIA = 3;    // pendências de B&K olham só os últimos N períodos com lançamento

/** Registros da aba BillKeep para a tela. resumo "J71>23 123.45; ..." vira [{credora, devedora, valor}]. */
function Rel_bkRegistros(dados, fmtData) {
  return dados.map(function (r) {
    var d = r[BK_COL.data];
    var pares = String(r[BK_COL.resumo] || '').split(';').map(function (s) {
      var m = /^\s*([^>\s]+)>(\S+)\s+(-?[\d.]+)\s*$/.exec(s);
      return m ? { credora: m[1], devedora: m[2], valor: Number(m[3]) } : null;
    }).filter(Boolean);
    return { periodo: String(r[BK_COL.periodo]), operadora: String(r[BK_COL.operadora]),
      k: Number(r[BK_COL.k]) || 0, l: Number(r[BK_COL.l]) || 0, total: Number(r[BK_COL.total]) || 0,
      lote: String(r[BK_COL.lote]), status: String(r[BK_COL.status]), obs: String(r[BK_COL.obs] || ''),
      data: d instanceof Date ? (fmtData ? fmtData(d) : d.toISOString()) : String(d || ''), pares: pares };
  }).sort(function (a, b) { return a.periodo < b.periodo ? 1 : a.periodo > b.periodo ? -1 : (a.data < b.data ? 1 : -1); });
}

/**
 * B&K pendentes: período × operadora (VIVO/TIM/CLARO) com só um dos lados SMP→SMP ATIVO.
 * EMISSAO = DETRAF da brisanet; RECEBIMENTO = DETRAF da operadora. Só os últimos N períodos.
 */
function Rel_bkPendentes(lancs, nPeriodos) {
  var lados = {}, periodos = {};
  lancs.forEach(function (l) {
    if (l.status !== 'ATIVO') return;
    periodos[l.periodo] = 1;
    if (l.tipoBrisa !== 'SMP' || l.tipoParceiro !== 'SMP') return;
    var op = BK_operadoraDaHolding(l.holding);
    if (!op) return;
    var k = l.periodo + '|' + op;
    (lados[k] = lados[k] || { periodo: l.periodo, operadora: op })[l.direcao] = true;
  });
  var recentes = Object.keys(periodos).sort().reverse().slice(0, nPeriodos || REL_PERIODOS_PENDENCIA);
  return Object.keys(lados).map(function (k) { return lados[k]; })
    .filter(function (x) { return recentes.indexOf(x.periodo) !== -1 && (!x.EMISSAO || !x.RECEBIMENTO); })
    .map(function (x) { return { periodo: x.periodo, operadora: x.operadora, falta: x.EMISSAO ? 'o DETRAF da ' + x.operadora : 'o DETRAF da brisanet' }; })
    .sort(function (a, b) { return a.periodo < b.periodo ? 1 : a.periodo > b.periodo ? -1 : (a.operadora < b.operadora ? -1 : 1); });
}

/**
 * Projeções que tinham versão ATIVA no período anterior ao último aprovado e ainda não têm no último.
 * Ex.: OI SMP→SMP recebimento aprovado em 202610 e nada em 202611 → "ainda não recebido".
 */
function Rel_faltantes(lancs) {
  var ativos = lancs.filter(function (l) { return l.status === 'ATIVO'; });
  if (!ativos.length) return { periodo: '', itens: [] };
  var ultimo = ativos.map(function (l) { return l.periodo; }).sort().pop(), anterior = Persist_periodoAnterior(ultimo);
  var proj = function (l) { return [l.tipoBrisa, l.tipoParceiro, l.holding, l.direcao].join('|'); };
  var noUltimo = {};
  ativos.forEach(function (l) { if (l.periodo === ultimo) noUltimo[proj(l)] = 1; });
  var vistos = {}, itens = [];
  ativos.forEach(function (l) {
    var k = proj(l);
    if (l.periodo !== anterior || noUltimo[k] || vistos[k]) return;
    vistos[k] = 1;
    itens.push({ periodo: ultimo, operadora: l.operadora, tipoBrisa: l.tipoBrisa, tipoParceiro: l.tipoParceiro, direcao: l.direcao });
  });
  return { periodo: ultimo, itens: itens };
}

/** Linhas da aba Log (na ordem de LOG_CAB) → objetos, mais recentes primeiro. */
/** Versão gravada no Log. Linhas antigas: o Sheets leu "0.8.1" como data (01/08/2000) → volta para "0.8.1". */
function Rel_versaoLog(v) {
  if (v instanceof Date) return (v.getFullYear() - 2000) + '.' + (v.getMonth() + 1) + '.' + v.getDate();
  return String(v === null || v === undefined ? '' : v);
}

function Rel_linhasLog(dados, fmtData) {
  return dados.filter(function (r) { return r[0] !== '' && r[0] !== null; }).map(function (r) {
    var d = r[0];
    return { data: d instanceof Date ? (fmtData ? fmtData(d) : d.toISOString()) : String(d || ''),
      usuario: String(r[1] || ''), acao: String(r[2] || ''), lote: String(r[3] || ''), arquivos: String(r[4] || ''),
      hashes: String(r[5] || ''), resultado: String(r[6] || ''), detalhe: String(r[7] || ''), versao: Rel_versaoLog(r[8]) };
  }).reverse();
}

// ---- Acesso a planilha (fino, sem regra) ----

function Rel_fmtData() { return function (d) { return Utilities.formatDate(d, 'America/Sao_Paulo', 'yyyy-MM-dd HH:mm'); }; }

function Rel_lerLog(limite) {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_LOG'));   // só lê: não cria a aba
  if (!aba || aba.getLastRow() < 2) return { linhas: [], total: 0 };
  var total = aba.getLastRow() - 1, n = Math.min(total, limite), ini = aba.getLastRow() - n + 1;
  return { linhas: Rel_linhasLog(aba.getRange(ini, 1, n, LOG_CAB.length).getValues(), Rel_fmtData()), total: total };
}

// ---- Histórico do Painel (aba Controle, somente leitura) ---------------------------
// Fonte dos gráficos do Painel: a aba "Controle - DETRAF E DEROAM" (tem os meses anteriores ao sistema).
// I = Detraf brisanet (a receber) · J = Detraf relacionada (a pagar, negativo)
// K = Bill & Keep brisanet (a receber) · L = Bill & Keep relacionada (a pagar, negativo).
// Uma linha por período × operadora × tipo; linhas de total do mês (C vazio) ficam de fora.

/** Período AAAAMM da linha: G quando tem 6 dígitos; senão ano de G + mês por extenso de H (ex.: G "2026011"). */
function Rel_periodoControle(g, h) {
  var s = String(g === null || g === undefined ? '' : g).replace(/\.0+$/, '').trim();
  if (/^\d{6}$/.test(s)) return s;
  var ano = s.substring(0, 4), mes = MESES_PT.map(Controle_norm).indexOf(Controle_norm(h)) + 1;
  if (!/^\d{4}$/.test(ano) || mes < 1) return '';
  return ano + (mes < 10 ? '0' : '') + mes;
}

function Rel_valorControle(v) {
  var n = Modelo_numeroBR(String(v).replace(/R\$/g, ''));
  return isNaN(n) ? 0 : Math.round(n * 100) / 100;     // 1e-06 da planilha vira 0
}

function Rel_textoControle(v) { return v === null || v === undefined ? '' : String(v).trim(); }

/** Linhas A:P do Controle → [{periodo, operadora, tipoBrisa, tipoParceiro, receber, pagar, bkReceber, bkPagar (positivos),
 *  contBrisa, retBrisa, contRel, retRel (colunas M–P), encontro (Q calculado)}, linha (1-based), ehBk (E = "B&K"), bkVazio (K e L em branco)]. */
function Rel_historicoControle(valores) {
  var out = [];
  valores.forEach(function (r, idx) {
    var op = Controle_norm(r[2]);
    if (!op || op === 'RELACIONADA') return;
    var p = Rel_periodoControle(r[6], r[7]);
    if (!p) return;
    out.push({ periodo: p, linha: CTRL_PRIM + idx, operadora: op, ehBk: Controle_norm(r[4]) === 'B&K',
      bkVazio: Rel_textoControle(r[10]) === '' && Rel_textoControle(r[11]) === '', tipoBrisa: Controle_norm(r[1]), tipoParceiro: Controle_norm(r[3]),
      receber: Math.abs(Rel_valorControle(r[8])), pagar: Math.abs(Rel_valorControle(r[9])),
      // célula em branco = DETRAF ainda não lançado (zero digitado é valor real); usado nas Pendências do Painel
      receberVazio: Rel_textoControle(r[8]) === '', pagarVazio: Rel_textoControle(r[9]) === '',
      bkReceber: Math.abs(Rel_valorControle(r[10])), bkPagar: Math.abs(Rel_valorControle(r[11])),
      // M–P: contestação brisanet (+) e da relacionada (−), com retenção Sim/Não (mesmo sinal da planilha)
      contBrisa: Rel_valorControle(r[12]), retBrisa: Rel_textoControle(r[13]), contRel: Rel_valorControle(r[14]), retRel: Rel_textoControle(r[15]),
      // Q (encontro de contas da linha) pela regra oficial da planilha: EC_linha (EncontroContas.gs), com sinal (+ a favor da brisanet)
      encontro: EC_linha(r).q });
  });
  return out;
}

function Rel_lerHistoricoControle() {
  var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
  if (!aba) throw new Error("Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle.");
  if (aba.getLastRow() < CTRL_PRIM) return [];
  return Rel_historicoControle(aba.getRange(CTRL_PRIM, 1, aba.getLastRow() - CTRL_PRIM + 1, 16).getValues());
}

// ---- Histórico do Devedor (planilha "DETRAF Devedor - AAAA", somente leitura) --------
// Uma aba por mês (AAAAMM) com blocos: título "OPERADORA TIPO - BRISANET TIPO", cabeçalho de 16 colunas
// (EOT Credora … Valor Bruto, CN), linhas de dados e linha de total. Ver Devedor_blocos (Devedor.gs).
// A tela não recebe as linhas brutas: cada bloco vem somado por CN × Tarifa Aplicável.
// Colunas (0-based): 8 Chamadas · 9 Duração em Minutos · 10 Tarifa Aplicável · 11 Valor Líquido ·
// 12 Valor COFINS e PIS/PASEP · 13 Valor ICMS · 14 Valor Bruto · 15 CN.

var REL_DEV_CAMPOS = ['chamadas', 'minutos', 'liquido', 'pisCofins', 'icms', 'bruto'];
var REL_DEV_COLS = { chamadas: 8, minutos: 9, liquido: 11, pisCofins: 12, icms: 13, bruto: 14 };

/** Valores A:P de uma aba do Devedor → { provedores: [{ nome, blocos: [{ titulo, tipoParceiro, tipoBrisa, linhas, total, planilha, porCn }] }] }. */
function Rel_devedorResumo(v) {
  var r4 = function (x) { return Math.round(x * 10000) / 10000; };
  var provs = {}, ordem = [];
  Devedor_blocos(v).forEach(function (b) {
    var p = Devedor_parseTitulo(v[b.titulo - 1][0]);
    var grupos = {}, ordemG = [], total = { chamadas: 0, minutos: 0, liquido: 0, pisCofins: 0, icms: 0, bruto: 0 }, n = 0;
    for (var i = b.ini - 1; i < b.total - 1 && i < v.length; i++) {
      var r = v[i];
      var cn = String(r[15] === null || r[15] === undefined ? '' : r[15]).trim(), tarifa = Devedor_num(r[10]);
      var k = cn + '|' + tarifa;
      if (!grupos[k]) { grupos[k] = { cn: cn, tarifa: tarifa, chamadas: 0, minutos: 0, liquido: 0, pisCofins: 0, icms: 0, bruto: 0 }; ordemG.push(k); }
      REL_DEV_CAMPOS.forEach(function (c) { var x = Devedor_num(r[REL_DEV_COLS[c]]); grupos[k][c] += x; total[c] += x; });
      n++;
    }
    var porCn = ordemG.map(function (k) { var g = grupos[k]; REL_DEV_CAMPOS.forEach(function (c) { g[c] = r4(g[c]); }); return g; })
      .sort(function (a, b) { return a.cn === b.cn ? a.tarifa - b.tarifa : (Number(a.cn) || 0) - (Number(b.cn) || 0) || (a.cn < b.cn ? -1 : 1); });
    REL_DEV_CAMPOS.forEach(function (c) { total[c] = r4(total[c]); });
    // Linha de total da própria planilha (coluna A vazia logo após os dados), para a tela conferir a soma.
    var tr = v[b.total - 1], planilha = null;
    if (tr && String(tr[0] === null || tr[0] === undefined ? '' : tr[0]).trim() === '' && String(tr[14]).trim() !== '') {
      planilha = {}; REL_DEV_CAMPOS.forEach(function (c) { planilha[c] = r4(Devedor_num(tr[REL_DEV_COLS[c]])); });
    }
    if (!provs[p.op]) { provs[p.op] = { nome: p.op, blocos: [] }; ordem.push(p.op); }
    provs[p.op].blocos.push({ titulo: String(v[b.titulo - 1][0]).trim(), tipoParceiro: p.tp, tipoBrisa: p.tb, linhas: n, total: total, planilha: planilha, porCn: porCn });
  });
  return { provedores: ordem.map(function (k) { return provs[k]; }) };
}

/** Abas mensais (AAAAMM) da planilha do Devedor, mais recente primeiro. */
function Rel_devedorPeriodos() {
  return Devedor_planilha().getSheets().map(function (s) { return s.getName(); })
    .filter(function (n) { return /^\d{6}$/.test(n); }).sort().reverse();
}

function Rel_lerDevedor(periodo) {
  var aba = Devedor_planilha().getSheetByName(String(periodo));
  if (!aba) throw new Error('A planilha do Devedor não tem a aba ' + periodo + '.');
  if (aba.getLastRow() < 3) return { provedores: [] };
  return Rel_devedorResumo(aba.getRange(1, 1, aba.getLastRow(), DEV_COLS).getValues());
}

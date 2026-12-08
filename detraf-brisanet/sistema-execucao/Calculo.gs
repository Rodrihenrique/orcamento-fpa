// ==============================================================================
// CAMADA DE REGRA DE NEGÓCIO — classifica linhas e agrupa em projeções.
// Função pura: recebe registros + mapa EOT, não toca em planilha nem Drive.
// Lógica portada de auditor-web-app/Codigo.gs → auditarLote / obterDadosEot.
//
// Diferença proposital: a direção (EMISSAO/RECEBIMENTO) é decidida POR GRUPO
// e vai junto na chave única; o Auditor atual usa uma direção só para o lote.
// ==============================================================================

/**
 * Primeira palavra do nome, sem acento e em maiúsculas ("Oi S.A" → "OI", "Claro SMP - SP1" → "CLARO").
 * Regra por palavra inteira: evita que "Goiás", "Voicecorp", "Ótima" ou "WGO" virem OI/TIM.
 */
function Calculo_primeiraPalavra(txt) {
  var s = Modelo_removerAcentos(String(txt || '').toUpperCase()).trim();
  return s.split(/[^A-Z0-9]+/).filter(Boolean)[0] || '';
}

/** Operadoras principais pela primeira palavra do Nome Fantasia (Anexo 5, coluna B). */
var CALC_OPERADORAS = { CLARO: 'CLARO', VIVO: 'VIVO', TELEFONICA: 'VIVO', TIM: 'TIM', OI: 'OI',
  BRISANET: 'BRISANET', ALGAR: 'ALGAR', SURF: 'SURF' };

function Calculo_operadoraDoMapa(txt) {
  var p = Calculo_primeiraPalavra(txt);
  if (CALC_OPERADORAS.hasOwnProperty(p)) return CALC_OPERADORAS[p];
  return String(txt || '').toUpperCase().trim();
}

/** Dados de uma EOT: do mapa, ou fallback quando não mapeada. */
function Calculo_dadosEot(eot, mapa, operadoraBase, tipoServico) {
  var m = mapa[Modelo_normalizarEot(eot)];
  if (m) return m;
  var op = operadoraBase || 'DESCONHECIDA';
  var tipo = 'SMP';
  if (tipoServico === 'FIXA' || op.indexOf('FIXA') !== -1 || op.indexOf('STFC') !== -1) tipo = 'STFC';
  else if (tipoServico === 'SMS') tipo = 'SMS';
  return { operadora: op, uf: 'Auto', tipo: tipo, mapeada: false };
}

/** Operadora parceira "base" do lote (a que não é brisanet), como no Auditor. */
function Calculo_operadoraBase(registros, mapa) {
  var achadas = {};
  registros.forEach(function (r) {
    [r.eotBilhetagem, r.eotRelacionada].forEach(function (e) {
      if (mapa[e]) achadas[mapa[e].operadora] = true;
    });
  });
  var lista = Object.keys(achadas).filter(function (o) { return o !== 'BRISANET'; });
  return lista.length ? lista[0].replace(' FIXA', '') : '';
}

function Calculo_holding(operadora, tipoParceiro) {
  var op = String(operadora || '').toUpperCase().replace(' FIXA', '').replace(' MOVEL', '').trim();
  switch (Calculo_operadoraDoMapa(op)) {
    case 'CLARO': return tipoParceiro === 'STFC' ? 'CLARO_FIXA' : 'CLARO';
    case 'VIVO': return tipoParceiro === 'STFC' ? 'TELEFONICA_FIXA' : 'TELEFONICA_MOVEL';
    case 'TIM': return 'TIM_SA';
    case 'SURF': return 'SURF_TELECOM';
    case 'OI': return 'OI_SA';
    default: return op;
  }
}

/** Nome curto da operadora como aparece na planilha Controle (coluna C). */
function Calculo_nomeOperadora(holding) {
  return String(holding || '').replace('_FIXA', '').replace('_MOVEL', '').replace('_SA', '')
    .replace('TELEFONICA', 'VIVO').replace('SURF_TELECOM', 'SURF').trim();
}

/**
 * Provedor (nome curto, ex.: CLARO) de cada arquivo lógico, a partir dos grupos calculados.
 * Devolve { nomeDoArquivo: ['CLARO', ...] } em ordem alfabética. Usado para a pasta do original no Drive.
 */
function Calculo_provedoresPorArquivo(grupos) {
  var por = {};
  (grupos || []).forEach(function (g) {
    var op = Calculo_nomeOperadora(g.holding);
    g.registros.forEach(function (r) { (por[r.arquivo] = por[r.arquivo] || {})[op] = true; });
  });
  var out = {};
  Object.keys(por).forEach(function (a) { out[a] = Object.keys(por[a]).sort(); });
  return out;
}

/** Nome da pasta do provedor de um upload (todos os arquivos lógicos dele). Vários provedores: "CLARO+TIM". */
function Calculo_pastaProvedor(nomesLogicos, provedoresPorArquivo) {
  var ops = {};
  (nomesLogicos || []).forEach(function (n) { (provedoresPorArquivo[n] || []).forEach(function (o) { ops[o] = true; }); });
  var lista = Object.keys(ops).sort();
  return lista.length ? lista.join('+') : 'SEM_PROVEDOR';
}

/**
 * Subpasta do original dentro da pasta da operadora, pela direção dos grupos de cada arquivo:
 * EMISSAO (brisanet credora) → "Detraf Credor"; RECEBIMENTO (brisanet devedora) → "Detraf Devedor";
 * arquivo com as duas → "Detraf Credor e Devedor"; sem linha válida → "Sem direcao".
 */
function Calculo_pastaDirecao(nomesLogicos, grupos) {
  var quer = {}, dirs = {};
  (nomesLogicos || []).forEach(function (n) { quer[n] = true; });
  (grupos || []).forEach(function (g) {
    if (g.registros.some(function (r) { return quer[r.arquivo]; })) dirs[g.direcao] = true;
  });
  if (dirs.EMISSAO && dirs.RECEBIMENTO) return 'Detraf Credor e Devedor';
  if (dirs.EMISSAO) return 'Detraf Credor';
  if (dirs.RECEBIMENTO) return 'Detraf Devedor';
  return 'Sem direcao';
}

/** Título do bloco no detalhe mensal: credora primeiro (EMISSAO = brisanet credora). */
function Calculo_tituloBloco(g) {
  var op = Calculo_nomeOperadora(g.holding);
  return g.direcao === 'EMISSAO'
    ? 'brisanet ' + g.tipoBrisa + ' - ' + op + ' ' + g.tipoParceiro
    : op + ' ' + g.tipoParceiro + ' - brisanet ' + g.tipoBrisa;
}

/**
 * Agrupa registros em projeções. Cada grupo tem chave única:
 *   AAAAMM|tipoBrisa|tipoParceiro|holding|direcao
 * Devolve { grupos:[...], eotsNaoMapeadas:[...], totalCentavos }
 */
function Calculo_agrupar(registros, mapa) {
  var base = Calculo_operadoraBase(registros, mapa);
  var grupos = {}, naoMapeadas = {}, total = 0;

  registros.forEach(function (r) {
    total += r.valorCentavos;
    var iB = Calculo_dadosEot(r.eotBilhetagem, mapa, base, r.tipoServico);
    var iR = Calculo_dadosEot(r.eotRelacionada, mapa, base, r.tipoServico);
    if (!mapa[r.eotBilhetagem] && r.eotBilhetagem) naoMapeadas[r.eotBilhetagem] = true;
    if (!mapa[r.eotRelacionada] && r.eotRelacionada) naoMapeadas[r.eotRelacionada] = true;

    var bBrisa = iB.operadora === 'BRISANET', rBrisa = iR.operadora === 'BRISANET';

    var opParceira = base;
    if (bBrisa && !rBrisa && iR.operadora !== 'DESCONHECIDA') opParceira = iR.operadora;
    else if (!bBrisa && rBrisa && iB.operadora !== 'DESCONHECIDA') opParceira = iB.operadora;
    else if (!bBrisa && !rBrisa) {
      if (iB.operadora !== 'DESCONHECIDA' && iB.operadora !== 'BRISANET') opParceira = iB.operadora;
      else if (iR.operadora !== 'DESCONHECIDA' && iR.operadora !== 'BRISANET') opParceira = iR.operadora;
    }

    var tBrisa = 'SMP', tParceiro = 'SMP';
    if (r.tipoServico === 'SMS') { tBrisa = 'SMP'; tParceiro = 'SMS'; }
    else if (bBrisa) { tBrisa = iB.tipo || 'SMP'; tParceiro = iR.tipo || 'SMP'; }
    else if (rBrisa) { tBrisa = iR.tipo || 'SMP'; tParceiro = iB.tipo || 'SMP'; }
    else { tBrisa = tParceiro = (r.tipoServico === 'FIXA') ? 'STFC' : 'SMP'; }

    var holding = Calculo_holding(opParceira, tParceiro);
    var direcao = bBrisa ? 'EMISSAO' : 'RECEBIMENTO';
    var chave = [r.periodo, tBrisa, tParceiro, holding, direcao].join('|');

    var g = grupos[chave];
    if (!g) {
      g = grupos[chave] = {
        chave: chave, periodo: r.periodo, tipoBrisa: tBrisa, tipoParceiro: tParceiro,
        holding: holding, direcao: direcao,
        totalCentavos: 0, chamadas: 0, minutos: 0, linhas: 0, registros: []
      };
    }
    g.totalCentavos += r.valorCentavos;
    g.chamadas += r.chamadas;
    g.minutos += r.minutos;
    g.linhas += 1;
    g.registros.push(r);
  });

  var lista = Object.keys(grupos).map(function (k) { return grupos[k]; });
  lista.forEach(function (g) {
    g.credoras = Calculo_resumoEots(g.registros, 'eotBilhetagem', mapa, base);
    g.devedoras = Calculo_resumoEots(g.registros, 'eotRelacionada', mapa, base);
  });

  return {
    grupos: lista,
    eotsNaoMapeadas: Object.keys(naoMapeadas),
    totalCentavos: total
  };
}

/**
 * Soma por EOT de um lado do relacionamento (campoEot: 'eotBilhetagem' = credora,
 * 'eotRelacionada' = devedora). Devolve [{eot, operadora, uf, tipo, mapeada, chamadas,
 * minutos, valorCentavos}] em ordem de EOT. Usado só para a tela de conferência.
 */
function Calculo_resumoEots(registros, campoEot, mapa, base) {
  var por = {};
  registros.forEach(function (r) {
    var eot = r[campoEot], e = por[eot];
    if (!e) {
      var d = Calculo_dadosEot(eot, mapa, base, r.tipoServico);
      e = por[eot] = { eot: eot, operadora: d.operadora, uf: d.uf, tipo: d.tipo, mapeada: d.mapeada !== false,
                       chamadas: 0, minutos: 0, valorCentavos: 0 };
    }
    e.chamadas += r.chamadas;
    e.minutos += r.minutos;
    e.valorCentavos += r.valorCentavos;
  });
  return Object.keys(por).sort(function (a, b) { return a.localeCompare(b); }).map(function (k) {
    por[k].minutos = Math.round(por[k].minutos * 10) / 10;
    return por[k];
  });
}

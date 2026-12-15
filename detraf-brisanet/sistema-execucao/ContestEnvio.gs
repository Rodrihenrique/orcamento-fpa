// ==============================================================================
// ENVIO DAS CONTESTAÇÕES DA BRISANET ÀS OPERADORAS (página Contestações).
//
// Pedido do Rodrigo (15/12/2026, esboço v34):
//  - Um e-mail por operadora com os protocolos da brisanet do mês (não cancelados). Botão por operadora (pendentes)
//    e por protocolo (reenvio de um só, se precisar).
//  - Destinatários DIFERENTES por operadora, com opção de salvar como padrão daquela operadora (cadastro versionado).
//  - Anexos = CDRs ou planilhas, escolhidos no computador na hora (upload no modal).
//  - Envio direto pelo Gmail de quem usa o sistema. Registro na aba de envios, Log e selo "Enviada"; reenvio pede confirmação.
//  - Depois do envio, a data entra na aba "BAs de Contestação" do Controle (coluna configurável BAS_COL_ENVIO).
//  - Só a CLARO recebe por e-mail (Rodrigo, 15/12/2026: as outras operadoras recebem a contestação pelo GFX) → CE_OPERADORAS.
//  - Texto e assunto = modelo oficial (e-mail de 08/12/2026, "Contestação – CLARO STFC x BRISANET SMP – NOVEMBRO 2026 - PIS, COFINS e ICMS"):
//    abertura com o valor por extenso, quadro Valor contestado / com retenção / sem retenção, justificativa, "Atenciosamente,".
//
// Reaproveita de Pagamento.gs: Pag_lerDestinatarios, Pag_emailValido, Pag_esc, Pag_par, Pag_brl, Pag_r2, Pag_dataBR.
// O servidor relê o cadastro de contestações na hora de enviar: protocolos e valores não vêm da tela.
// ==============================================================================

var CE_CAB = ['id', 'data', 'usuario', 'periodo', 'operadora', 'protocolos', 'ids', 'valor', 'para', 'cc', 'assunto', 'anexos', 'resultado', 'detalhe'];
var CE_DEST_CAB = ['versao', 'operadora', 'campo', 'nome', 'email', 'usuario', 'data'];

var CE_TEXTOS_PADRAO = {   // modelo oficial (e-mail de 08/12/2026). Marcadores: {VALOR}, {VALOR_EXTENSO}, {OPERADORA}, {MES}, {ANO}, {PERIODO}
  motivo: 'PIS, COFINS e ICMS',
  abertura: 'Prezado(a),\n\nIdentificamos divergências nos cálculos tributários o qual nos levam a apresentar a contestação de {VALOR} ({VALOR_EXTENSO}).',
  aposTabela: 'Para que possamos dar início ao processo da validação e apuração dos montantes, solicitamos que a parte contestada reveja e corrija a cobrança referente ao PIS e COFINS, seguindo as normas tributárias vigentes no país.\n\n' +
    'PARECER SEI Nº 14483/2021/ME\nRecurso Extraordinário nº 574.706/PR. Julgamento do Tema nº 69 de Repercussão Geral, com fixação da tese: "O ICMS não compõe a base de cálculo para fins de incidência do PIS e da COFINS".\n\n' +
    'INTEGRAÇÃO NO ATO COTEPE nº 79/22 nos estados do Ceará (CE) e Rio grande do Norte (RN).',
  fecho: 'Atenciosamente,'
};
var CE_OPERADORAS = ['CLARO'];   // só estas recebem a nossa contestação por e-mail; as demais vão pelo GFX

/** Operadora que recebe por e-mail (as outras recebem pelo GFX). */
function CE_operadoraPorEmail(op) { return CE_OPERADORAS.indexOf(Controle_norm(op)) !== -1; }

/** Valor por extenso em reais: 2174.70 → "dois mil cento e setenta e quatro reais e setenta centavos". */
function CE_extenso(v) {
  var U = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  var D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  var C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  var ate999 = function (n) {
    if (n === 100) return 'cem';
    var c = Math.floor(n / 100), r = n % 100, p = [];
    if (c) p.push(C[c]);
    if (r) p.push(r < 20 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' e ' + U[r % 10] : ''));
    return p.join(' e ');
  };
  var inteiro = function (n) {
    if (!n) return '';
    var grupos = [], nomes = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões']], i = 0;
    while (n > 0) { grupos.push(n % 1000); n = Math.floor(n / 1000); }
    var partes = [];
    for (i = grupos.length - 1; i >= 0; i--) {
      var g = grupos[i]; if (!g) continue;
      var t = (i === 1 && g === 1) ? 'mil' : ate999(g) + (i ? ' ' + nomes[i][g === 1 ? 0 : 1] : '');
      partes.push(t);
    }
    var ult = grupos[0];   // "dois mil e quinhentos" / "dois mil cento e ..." (regra usual: "e" antes da última centena redonda ou < 100)
    if (partes.length > 1 && ult && (ult < 100 || ult % 100 === 0)) return partes.slice(0, -1).join(' ') + ' e ' + partes[partes.length - 1];
    return partes.join(' ');
  };
  var cent = Math.round(Math.abs(Number(v) || 0) * 100), r = Math.floor(cent / 100), c = cent % 100, out = [];
  if (r) out.push(inteiro(r) + (r >= 1000000 && r % 1000000 === 0 ? ' de' : '') + (r === 1 ? ' real' : ' reais'));
  if (c) out.push(ate999(c) + (c === 1 ? ' centavo' : ' centavos'));
  return out.length ? out.join(' e ') : 'zero reais';
}

/** Assunto do modelo: "Contestação – CLARO STFC x BRISANET SMP – NOVEMBRO 2026 - PIS, COFINS e ICMS". */
function CE_assunto(operadora, itens, periodo, motivo) {
  var u = function (a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); };
  var tp = u(itens.map(function (c) { return c.tipoParceiro; })).join(' - '), tb = u(itens.map(function (c) { return c.tipoBrisa; })).join(' - ');
  return 'Contestação – ' + operadora + ' ' + tp + ' x BRISANET ' + tb + ' – ' + Persist_nomeMes(periodo) + ' ' + String(periodo).substring(0, 4) +
    (String(motivo || '').trim() ? ' - ' + String(motivo).trim() : '');
}

/** Totais do quadro: contestado, com retenção, sem retenção. */
function CE_totais(itens) {
  var com = 0, sem = 0;
  itens.forEach(function (c) { var v = Math.abs(Number(c.valor) || 0); if (Controle_norm(c.retencao) === 'SIM') com += v; else sem += v; });
  return { total: Pag_r2(com + sem), com: Pag_r2(com), sem: Pag_r2(sem) };
}

// ---- Regras puras (testadas em tests/contestEnvio.cjs) ------------------------------------------------------

/** Contestações da brisanet que podem ir no e-mail: lado BRISANET, ativas, não canceladas, do mês e da operadora. */
function CE_elegiveis(ativas, periodo, operadora) {
  return (ativas || []).filter(function (c) {
    return c.lado === 'BRISANET' && Contest_conta(c) && String(c.periodo) === String(periodo) && Controle_norm(c.operadora) === Controle_norm(operadora);
  });
}

/** Ids já enviados com sucesso no mês (mapa id → [{data, usuario}]). */
function CE_enviados(envios, periodo) {
  var out = {};
  (envios || []).forEach(function (e) {
    if (String(e.periodo) !== String(periodo) || e.resultado !== 'ENVIADO') return;
    String(e.ids || '').split('|').forEach(function (id) { if (id) (out[id] = out[id] || []).push({ data: e.data, usuario: e.usuario }); });
  });
  return out;
}

/**
 * Escolhe as contestações do e-mail. ids vazio = todas as pendentes (não enviadas) da operadora no mês.
 * Devolve { erros:[], itens:[...], total, jaEnviados:[{protocolo, data, usuario}] }.
 */
function CE_escolher(ativas, envios, periodo, operadora, ids) {
  var eleg = CE_elegiveis(ativas, periodo, operadora), env = CE_enviados(envios, periodo), erros = [], itens;
  if (!eleg.length) return { erros: ['Não há contestação da brisanet para ' + operadora + ' em ' + periodo + '.'], itens: [], total: 0, jaEnviados: [] };
  if (!ids || !ids.length) {
    itens = eleg.filter(function (c) { return !env[c.id]; });
    if (!itens.length) erros.push('Todas as contestações da ' + operadora + ' neste mês já foram enviadas. Para reenviar, use o botão do protocolo.');
  } else {
    itens = [];
    ids.forEach(function (id) {
      var c = eleg.filter(function (x) { return x.id === String(id); })[0];
      if (!c) erros.push('Contestação ' + id + ' não está mais disponível para envio (cancelada, alterada ou de outra operadora). Atualize a página.');
      else itens.push(c);
    });
  }
  var ja = [];
  itens.forEach(function (c) { (env[c.id] || []).forEach(function (e) { ja.push({ protocolo: c.protocolo, data: e.data, usuario: e.usuario }); }); });
  var total = Pag_r2(itens.reduce(function (s, c) { return s + Math.abs(Number(c.valor) || 0); }, 0));
  return { erros: erros, itens: itens, total: total, jaEnviados: ja };
}

/** Troca {OPERADORA}, {MES}, {ANO}, {PERIODO}, {VALOR}, {VALOR_EXTENSO} nos textos do modelo. */
function CE_preencher(txt, operadora, periodo, total) {
  var p = String(periodo);
  return String(txt || '').replace(/\{VALOR\}/g, Pag_brl(total || 0)).replace(/\{VALOR_EXTENSO\}/g, CE_extenso(total || 0)).replace(/\{OPERADORA\}/g, operadora).replace(/\{MES\}/g, p.substring(4, 6)).replace(/\{ANO\}/g, p.substring(0, 4))
    .replace(/\{PERIODO\}/g, p.substring(4, 6) + '/' + p.substring(0, 4));
}

/** Quadro do modelo: Valor Contestado | Valor com Retenção | Valor sem Retenção. */
function CE_tabelaHtml(itens) {
  var t = CE_totais(itens), cel = 'border:1px solid #000;padding:4px 12px;text-align:center;width:180px';
  return '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px;margin:6px 0 14px">' +
    '<tr><td style="' + cel + '">Valor Contestado</td><td style="' + cel + '">Valor com Retenção</td><td style="' + cel + '">Valor sem Retenção</td></tr>' +
    '<tr><td style="' + cel + '">' + Pag_brl(t.total) + '</td><td style="' + cel + '">' + Pag_brl(t.com) + '</td><td style="' + cel + '">' + Pag_brl(t.sem) + '</td></tr></table>';
}

/** Parágrafos com o valor em negrito, como no modelo ("R$ 2.174,70 (dois mil ... centavos)"). */
function CE_parValor(txt, total) {
  var h = Pag_par(txt), alvo = Pag_esc(Pag_brl(total) + ' (' + CE_extenso(total) + ')');
  return h.indexOf(alvo) !== -1 ? h.replace(alvo, '<b>' + alvo + '</b>') : h;
}

function CE_corpoHtml(textos, itens, total) {
  return '<div style="font-family:Arial,sans-serif;font-size:13px;color:#222">' + CE_parValor(textos.abertura, total) + CE_tabelaHtml(itens) +
    Pag_par(textos.aposTabela) + Pag_par(textos.fecho) + '</div>';   // assinatura = a do Gmail de quem envia
}

function CE_corpoTexto(textos, itens, total) {
  var t = CE_totais(itens);
  return [textos.abertura, 'Valor Contestado: ' + Pag_brl(t.total) + ' · Valor com Retenção: ' + Pag_brl(t.com) + ' · Valor sem Retenção: ' + Pag_brl(t.sem),
    textos.aposTabela, textos.fecho].filter(Boolean).join('\n\n');
}

// ---- Leitura e gravação (planilha do sistema) ----------------------------------------------------------------

function CE_lerEnvios() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_CONTEST_ENVIOS'));
  if (!aba || aba.getLastRow() < 2) return [];
  return aba.getRange(2, 1, aba.getLastRow() - 1, CE_CAB.length).getValues().map(function (r) {
    var o = {}; CE_CAB.forEach(function (c, i) {   // nunca devolver Date para a tela (lição da v0.19.4)
      var v = r[i];
      o[c] = v instanceof Date ? Utilities.formatDate(v, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') : (typeof v === 'number' ? v : String(v === null || v === undefined ? '' : v));
    });
    o.periodo = String(o.periodo).replace(/\.0+$/, '');
    return o;
  });
}

/** Destinatários padrão por operadora = última versão salva de cada uma. { OI: {para:[], cc:[], versao}, ... } */
function CE_lerDestinatarios() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_CONTEST_DESTINATARIOS')), out = {};
  if (!aba || aba.getLastRow() < 2) return out;
  var v = aba.getRange(2, 1, aba.getLastRow() - 1, CE_DEST_CAB.length).getValues(), ult = {};
  v.forEach(function (r) { var op = Controle_norm(r[1]); if (op && String(r[0]) > (ult[op] || '')) ult[op] = String(r[0]); });
  v.forEach(function (r) {
    var op = Controle_norm(r[1]); if (!op || String(r[0]) !== ult[op] || !r[4]) return;
    out[op] = out[op] || { para: [], cc: [], versao: ult[op] };
    (Controle_norm(r[2]) === 'CC' ? out[op].cc : out[op].para).push({ nome: String(r[3] || r[4]), email: String(r[4]) });
  });
  return out;
}

function CE_gravarDestinatarios(op, para, cc, email) {
  var aba = Persist_aba(Config_obter('ABA_CONTEST_DESTINATARIOS'), CE_DEST_CAB), agora = new Date();
  var versao = Utilities.formatDate(agora, 'America/Sao_Paulo', 'yyyyMMdd-HHmmss');
  var linhas = para.map(function (x) { return [versao, op, 'PARA', x.nome || x.email, String(x.email).toLowerCase(), email, agora]; })
    .concat(cc.map(function (x) { return [versao, op, 'CC', x.nome || x.email, String(x.email).toLowerCase(), email, agora]; }));
  aba.getRange(aba.getLastRow() + 1, 1, linhas.length, CE_DEST_CAB.length).setValues(linhas);
  return versao;
}

/** Grava a data do envio na aba BAs, na linha de cada protocolo. Devolve { gravados, faltaram:[protocolos] }. */
function CE_marcarBAs(protocolos, dataTxt) {
  var bas = Persist_controle().getSheetByName(Config_obter('ABA_BAS')), col = Number(Config_obter('BAS_COL_ENVIO')) || 0;
  if (!col) return { gravados: 0, faltaram: [] };
  if (!bas) return { gravados: 0, faltaram: protocolos.slice() };
  var cab = bas.getRange(BAS_PRIM - 1, col);
  if (!String(cab.getValue()).trim()) cab.setValue(Config_obter('BAS_CAB_ENVIO'));
  var ult = Contest_ultimaLinhaBAs(bas);
  if (ult < BAS_PRIM) return { gravados: 0, faltaram: protocolos.slice() };
  var prot = bas.getRange(BAS_PRIM, 2, ult - BAS_PRIM + 1, 1).getValues(), alvo = bas.getRange(BAS_PRIM, col, ult - BAS_PRIM + 1, 1);
  var vals = alvo.getValues(), achados = {}, n = 0;
  prot.forEach(function (r, i) {
    var k = Controle_norm(r[0]);
    if (protocolos.some(function (p) { return Controle_norm(p) === k; })) { vals[i][0] = dataTxt; achados[k] = 1; n++; }
  });
  if (n) alvo.setValues(vals);   // em lote; só a coluna de envio muda
  return { gravados: n, faltaram: protocolos.filter(function (p) { return !achados[Controle_norm(p)]; }) };
}

// ---- API (chamadas pela tela) ---------------------------------------------------------------------------------

/** Dados do modal e dos selos: destinatários por operadora, envios do mês, textos padrão. Só lê. */
function api_contestEnvioDados(periodo) {
  try {
    Api_exigirAutorizado();
    var env = CE_lerEnvios().filter(function (e) { return e.periodo === String(periodo || ''); });
    var t = {}; Object.keys(CE_TEXTOS_PADRAO).forEach(function (k) { t[k] = CE_TEXTOS_PADRAO[k]; });
    return { ok: true, destinatarios: CE_lerDestinatarios(), envios: env, enviados: CE_enviados(env, periodo), textos: t, operadoras: CE_OPERADORAS.slice(),
             limiteMb: Number(Config_obter('PAG_LIMITE_ANEXOS_MB')) || 20 };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/**
 * Envia o e-mail das contestações de uma operadora.
 * p = { periodo, operadora, ids:[] (vazio = pendentes), para:[{nome,email}], cc:[...], assunto, textos:{abertura, aposTabela, fecho},
 *       anexos:[{nome, tipo, base64}], salvarDestinatarios, confirmarReenvio, totalTela }
 * Reenvio sem confirmação devolve { ok:false, jaEnviados:[...] } sem enviar.
 */
function api_contestEnviar(p) {
  var lock = LockService.getScriptLock(), temLock = false, id = '', base = {};
  try {
    var email = Api_exigirAutorizado();
    p = p || {};
    var periodo = String(p.periodo || ''), op = Controle_norm(p.operadora);
    base = { periodo: periodo, operadora: op };
    if (!/^\d{6}$/.test(periodo) || !op) return { ok: false, erro: 'Mês ou operadora inválidos.' };
    if (!CE_operadoraPorEmail(op)) return { ok: false, erro: 'A contestação da ' + op + ' é enviada pelo GFX, não por e-mail.' };
    var para = (p.para || []).filter(function (x) { return x && Pag_emailValido(x.email); }), cc = (p.cc || []).filter(function (x) { return x && Pag_emailValido(x.email); });
    if (!para.length) return { ok: false, erro: 'Inclua pelo menos um destinatário da ' + op + ' no Para.' };
    var invalidos = (p.para || []).concat(p.cc || []).filter(function (x) { return !x || !Pag_emailValido(x.email); });
    if (invalidos.length) return { ok: false, erro: 'E-mail inválido: ' + invalidos.map(function (x) { return x ? x.email : '?'; }).join(', ') };
    var limite = (Number(Config_obter('PAG_LIMITE_ANEXOS_MB')) || 20) * 1024 * 1024;
    var blobs = (p.anexos || []).map(function (a) { return Utilities.newBlob(Utilities.base64Decode(a.base64), a.tipo || 'application/octet-stream', a.nome); });
    var bytes = blobs.reduce(function (s, x) { return s + x.getBytes().length; }, 0);
    if (bytes > limite) return { ok: false, erro: 'Anexos somam ' + (bytes / 1048576).toFixed(1) + ' MB; o limite é ' + (limite / 1048576) + ' MB.' };

    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var esc = CE_escolher(Contest_ativas(Contest_ler().lista), CE_lerEnvios(), periodo, op, p.ids || []);
    if (esc.erros.length) return { ok: false, erro: esc.erros.join(' ') };
    if (esc.jaEnviados.length && !p.confirmarReenvio) return { ok: false, jaEnviados: esc.jaEnviados };
    if (p.totalTela !== undefined && Math.abs(Pag_r2(Number(p.totalTela)) - esc.total) >= 0.005)
      return { ok: false, erro: 'As contestações mudaram desde que a página foi aberta (tela ' + Pag_brl(p.totalTela) + ', agora ' + Pag_brl(esc.total) + '). Atualize e confira.' };

    var t = p.textos || {}, textos = {};
    Object.keys(CE_TEXTOS_PADRAO).forEach(function (k) { textos[k] = CE_preencher(t[k] !== undefined ? t[k] : CE_TEXTOS_PADRAO[k], op, periodo, esc.total); });
    var assunto = CE_preencher(String(p.assunto || '').trim(), op, periodo, esc.total) || CE_assunto(op, esc.itens, periodo, textos.motivo);
    var fmt = function (l) { return l.map(function (x) { return x.nome && x.nome !== x.email ? '"' + x.nome.replace(/"/g, '') + '" <' + x.email + '>' : x.email; }).join(','); };
    var opcoes = { htmlBody: CE_corpoHtml(textos, esc.itens, esc.total) };
    if (cc.length) opcoes.cc = fmt(cc);
    if (blobs.length) opcoes.attachments = blobs;
    var agora = new Date();
    id = 'CTE-' + Utilities.formatDate(agora, 'America/Sao_Paulo', 'yyyyMMdd-HHmmss');
    var protocolos = esc.itens.map(function (c) { return c.protocolo; });

    GmailApp.sendEmail(fmt(para), assunto, CE_corpoTexto(textos, esc.itens, esc.total), opcoes);

    // Depois do envio: registro, BAs e destinatários. Falha aqui não desfaz o envio, só avisa.
    var avisos = [];
    try {
      Persist_aba(Config_obter('ABA_CONTEST_ENVIOS'), CE_CAB).appendRow([id, agora, email, "'" + periodo, op, protocolos.join(' | '), esc.itens.map(function (c) { return c.id; }).join('|'),
        esc.total, para.map(function (x) { return x.email; }).join(', '), cc.map(function (x) { return x.email; }).join(', '), assunto,
        blobs.map(function (x) { return x.getName(); }).join(' | '), 'ENVIADO', esc.jaEnviados.length ? 'reenvio confirmado' : '']);
    } catch (e1) { avisos.push('E-mail enviado, mas não consegui registrar na aba de envios: ' + e1.message); }
    try {
      var m = CE_marcarBAs(protocolos, "'" + Utilities.formatDate(agora, 'America/Sao_Paulo', 'dd/MM/yyyy'));
      if (m.faltaram.length) avisos.push('Protocolo(s) sem linha na aba BAs de Contestação (data do envio não gravada): ' + m.faltaram.join(', '));
    } catch (e2) { avisos.push('E-mail enviado, mas a data não foi gravada na aba BAs de Contestação: ' + e2.message); }
    if (p.salvarDestinatarios) {
      try {
        var ant = CE_lerDestinatarios()[op] || { para: [], cc: [] }, chave = function (l) { return l.map(function (x) { return String(x.email).toLowerCase(); }).sort().join(','); };
        if (chave(ant.para) !== chave(para) || chave(ant.cc) !== chave(cc)) CE_gravarDestinatarios(op, para, cc, email);
      } catch (e3) { avisos.push('E-mail enviado, mas os destinatários da ' + op + ' não foram salvos: ' + e3.message); }
    }
    Log_registrar('CONTESTACAO_ENVIADA', id, blobs.map(function (x) { return x.getName(); }), [], 'ENVIADO',
      periodo + ' ' + op + ' · ' + protocolos.join(', ') + ' · ' + Pag_brl(esc.total) + ' · para ' + para.length + ', cc ' + cc.length + (esc.jaEnviados.length ? ' · REENVIO confirmado' : ''));
    return { ok: true, id: id, total: esc.total, assunto: assunto, protocolos: protocolos, avisos: avisos };
  } catch (e) {
    Log_registrar('CONTESTACAO_ENVIADA', id, [], [], 'ERRO', (base.periodo || '') + ' ' + (base.operadora || '') + ': ' + e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

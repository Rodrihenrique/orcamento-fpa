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
//  - Texto do e-mail e assunto: virão do modelo que o Rodrigo vai mandar. Até lá, CE_TEXTOS_PADRAO tem só marcadores.
//
// Reaproveita de Pagamento.gs: Pag_lerDestinatarios, Pag_emailValido, Pag_esc, Pag_par, Pag_brl, Pag_r2, Pag_dataBR.
// O servidor relê o cadastro de contestações na hora de enviar: protocolos e valores não vêm da tela.
// ==============================================================================

var CE_CAB = ['id', 'data', 'usuario', 'periodo', 'operadora', 'protocolos', 'ids', 'valor', 'para', 'cc', 'assunto', 'anexos', 'resultado', 'detalhe'];
var CE_DEST_CAB = ['versao', 'operadora', 'campo', 'nome', 'email', 'usuario', 'data'];

var CE_TEXTOS_PADRAO = {   // provisório: substituir pelo modelo do Rodrigo
  assunto: '[CONTESTAÇÃO] DETRAF: BRISANET X {OPERADORA} - {MES}/{ANO}',
  abertura: 'Prezados,\n\n[texto de abertura do modelo]',
  aposTabela: '[texto depois da tabela: anexos, prazo de resposta]',
  fecho: '[fecho do modelo]'
};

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

/** Troca {OPERADORA}, {MES}, {ANO}, {PERIODO} nos textos do modelo. */
function CE_preencher(txt, operadora, periodo) {
  var p = String(periodo);
  return String(txt || '').replace(/\{OPERADORA\}/g, operadora).replace(/\{MES\}/g, p.substring(4, 6)).replace(/\{ANO\}/g, p.substring(0, 4))
    .replace(/\{PERIODO\}/g, p.substring(4, 6) + '/' + p.substring(0, 4));
}

/** Tabela do e-mail: protocolo, linha, período, valor, retenção, observação + total. */
function CE_tabelaHtml(itens, total) {
  var th = function (t, al) { return '<th style="background:#0B316D;color:#fff;padding:6px 10px;font-weight:bold;text-align:' + (al || 'left') + '">' + t + '</th>'; };
  var td = function (t, al) { return '<td style="padding:6px 10px;border-bottom:1px solid #e0e0e0;text-align:' + (al || 'left') + '">' + t + '</td>'; };
  var h = '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:12px">' +
    '<tr>' + th('Protocolo') + th('Brisanet') + th('Relacionada') + th('Período') + th('Valor contestado', 'right') + th('Retenção') + th('Observação') + '</tr>';
  itens.forEach(function (c) {
    var p = String(c.periodo);
    h += '<tr>' + td(Pag_esc(c.protocolo)) + td(Pag_esc(c.tipoBrisa)) + td(Pag_esc(c.operadora + ' ' + c.tipoParceiro)) + td(p.substring(4, 6) + '/' + p.substring(0, 4)) +
      td(Pag_brl(Math.abs(Number(c.valor) || 0)), 'right') + td(Controle_norm(c.retencao) === 'SIM' ? 'Sim' : 'Não') + td(Pag_esc(c.obs)) + '</tr>';
  });
  return h + '<tr><td colspan="4" style="padding:6px 10px;font-weight:bold;background:#f3f3f3">Total contestado</td>' +
    '<td style="padding:6px 10px;font-weight:bold;background:#f3f3f3;text-align:right">' + Pag_brl(total) + '</td><td colspan="2" style="background:#f3f3f3"></td></tr></table>';
}

function CE_corpoHtml(textos, itens, total) {
  return '<div style="font-family:Arial,sans-serif;font-size:13px;color:#222">' + Pag_par(textos.abertura) + CE_tabelaHtml(itens, total) +
    '<div style="height:10px"></div>' + Pag_par(textos.aposTabela) + Pag_par(textos.fecho) + '</div>';   // assinatura = a do Gmail de quem envia
}

function CE_corpoTexto(textos, itens, total) {
  return [textos.abertura, itens.map(function (c) { return c.protocolo + ' · ' + c.tipoBrisa + ' x ' + c.operadora + ' ' + c.tipoParceiro + ': ' + Pag_brl(Math.abs(Number(c.valor) || 0)); }).join('\n') +
    '\nTotal contestado: ' + Pag_brl(total), textos.aposTabela, textos.fecho].filter(Boolean).join('\n\n');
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
    return { ok: true, destinatarios: CE_lerDestinatarios(), envios: env, enviados: CE_enviados(env, periodo), textos: t,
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
    Object.keys(CE_TEXTOS_PADRAO).forEach(function (k) { textos[k] = CE_preencher(t[k] !== undefined ? t[k] : CE_TEXTOS_PADRAO[k], op, periodo); });
    var assunto = CE_preencher(String(p.assunto || '').trim() || CE_TEXTOS_PADRAO.assunto, op, periodo);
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

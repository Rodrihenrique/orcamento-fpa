// ==============================================================================
// AUTOMAÇÃO DA COLUNA I (Detraf Brisanet) PELO E-MAIL
// Mesma lógica de detraf-brisanet/automacao-planilha/ValorCredor.gs (atualizarDetrafPlanilha),
// trazida para o sistema com PRÉVIA: a busca não grava nada; a coluna I só é escrita depois da
// aprovação do usuário (api_autoGravar), sob lock e com Log.
// Diferenças em relação à automação da planilha (decididas com o Rodrigo em 09/12/2026):
//  - só preenche célula em BRANCO (R$ 0,00 digitado é valor real); linha já preenchida vira aviso;
//  - roda para UM período (não varre a planilha inteira);
//  - os anexos só vão para as pastas do Drive na gravação (a prévia lê em memória);
//  - IDs das pastas vêm das Propriedades (AUTO_PASTA_CSV, AUTO_PASTA_XLS, AUTO_PASTA_RTF).
// Escopo: GmailApp (https://mail.google.com/). Lê a caixa de quem usa o sistema.
// ==============================================================================

// Assunto do e-mail por linha do Controle (tipo brisanet × operadora × tipo relacionada). Igual ao MAPA_OPERADORAS.
var AUTO_REGRAS = [
  { assunto: 'DETRAF BRISANET - CLARO FIXA_ITX',          tipoBrisa: 'STFC', operadora: 'CLARO', tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET - CLARO_ITX',               tipoBrisa: 'STFC', operadora: 'CLARO', tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET - OI S.A._ITX',             tipoBrisa: 'STFC', operadora: 'OI',    tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET - SURF_TELECOM_ITX',        tipoBrisa: 'STFC', operadora: 'SURF',  tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET - SURF_TELECOM_ITX',        tipoBrisa: 'STFC', operadora: 'SURF',  tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET - TIM SA_ITX',              tipoBrisa: 'STFC', operadora: 'TIM',   tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET - TIM SA_ITX',              tipoBrisa: 'STFC', operadora: 'TIM',   tipoRel: 'SMP/STFC' },
  { assunto: 'DETRAF BRISANET - TELEFONICA MOVEL_ITX',    tipoBrisa: 'STFC', operadora: 'VIVO',  tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET - TELEFONICA FIXA_ITX',     tipoBrisa: 'STFC', operadora: 'VIVO',  tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET_MOVEL - CLARO_SMS',         tipoBrisa: 'SMP',  operadora: 'CLARO', tipoRel: 'SMS' },
  { assunto: 'DETRAF BRISANET_MOVEL - CLARO FIXA_ITX',    tipoBrisa: 'SMP',  operadora: 'CLARO', tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET_MOVEL - OI S.A._ITX',       tipoBrisa: 'SMP',  operadora: 'OI',    tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET_MOVEL - SURF_TELECOM_ITX',  tipoBrisa: 'SMP',  operadora: 'SURF',  tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET_MOVEL - SURF_TELECOM_ITX',  tipoBrisa: 'SMP',  operadora: 'SURF',  tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET_MOVEL - SURF_TELECOM_SMS',  tipoBrisa: 'SMP',  operadora: 'SURF',  tipoRel: 'SMS' },
  { assunto: 'DETRAF BRISANET_MOVEL - TIM SA_SMS',        tipoBrisa: 'SMP',  operadora: 'TIM',   tipoRel: 'SMS' },
  { assunto: 'DETRAF BRISANET_MOVEL - TIM SA_ITX',        tipoBrisa: 'SMP',  operadora: 'TIM',   tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET_MOVEL - TELEFONICA MOVEL_SMS', tipoBrisa: 'SMP', operadora: 'VIVO', tipoRel: 'SMS' },
  { assunto: 'DETRAF BRISANET_MOVEL - TELEFONICA FIXA_ITX',  tipoBrisa: 'SMP', operadora: 'VIVO', tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET MÓVEL - VIVO LOCAL',        tipoBrisa: 'SMP',  operadora: 'VIVO',  tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET MÓVEL - CLARO SA LOCAL',    tipoBrisa: 'SMP',  operadora: 'CLARO', tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET MÓVEL - TIM SA LOCAL',      tipoBrisa: 'SMP',  operadora: 'TIM',   tipoRel: 'SMP' },
  { assunto: 'DETRAF BRISANET MÓVEL - VIVO LOCAL',        tipoBrisa: 'SMP',  operadora: 'VIVO',  tipoRel: 'LOCAL' },
  { assunto: 'DETRAF BRISANET MÓVEL - CLARO SA LOCAL',    tipoBrisa: 'SMP',  operadora: 'CLARO', tipoRel: 'LOCAL' },
  { assunto: 'DETRAF BRISANET MÓVEL - TIM SA LOCAL',      tipoBrisa: 'SMP',  operadora: 'TIM',   tipoRel: 'LOCAL' }
];
var AUTO_MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// ---- funções puras (testadas em tests/automacao.cjs) -----------------------------

function Auto_regra(tipoBrisa, operadora, tipoRel) {
  for (var i = 0; i < AUTO_REGRAS.length; i++) {
    var r = AUTO_REGRAS[i];
    if (r.tipoBrisa === tipoBrisa && r.operadora === operadora && r.tipoRel === tipoRel) return r;
  }
  return null;
}
function Auto_exigeSME(tipoBrisa, operadora, tipoRel) {
  return (tipoBrisa === 'SMP' && tipoRel === 'SMP' && operadora !== 'SURF') || tipoRel === 'LOCAL';
}
function Auto_limpar(t) { return String(t).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s\-\/\_\.]/g, ''); }

function Auto_queryGmail(assunto, mesCod) {
  var s = String(mesCod || '').replace(/[^0-9]/g, '');
  if (!assunto || s.length < 6) return '';
  var nomeMes = AUTO_MESES[parseInt(s.substring(4, 6), 10) - 1];
  var palavras = String(assunto).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]/g, ' ').split(/\s+/);
  var q = '';
  palavras.forEach(function (p) { if (p.length > 1 || p.toUpperCase() === 'OI') q += 'subject:(' + p + ') '; });
  return q + 'subject:(' + nomeMes + ') ' + s.substring(0, 4) + ' has:attachment';
}

function Auto_testarMes(nome, mesCod) {
  nome = String(nome).toUpperCase();
  return nome.indexOf('_' + mesCod + '_') !== -1 || nome.indexOf('_' + mesCod + '.') !== -1;
}

/** O arquivo serve para a linha? (mesma regra de validarArquivoParaRegra) */
function Auto_validarArquivo(nomeArq, regra, exigeSME) {
  var nome = String(nomeArq).toUpperCase().replace(/[-_\s\.]/g, '');
  var ass = regra.assunto.toUpperCase().replace(/[-_\s\.]/g, '');
  var op = regra.operadora.toUpperCase().replace(/[-_\s\.]/g, '');
  var ehSME = nome.indexOf('SME') !== -1 || nome.indexOf('HOME') !== -1 || nome.indexOf('LOCAL') !== -1;
  if (exigeSME) {
    if (!ehSME) return false;
    if (op === 'VIVO' && nome.indexOf('VIVO') === -1 && nome.indexOf('TELEFONICA') === -1) return false;
    if (op === 'CLARO' && nome.indexOf('CLARO') === -1) return false;
    if (op === 'TIM' && nome.indexOf('TIM') === -1) return false;
    return true;
  }
  if (ehSME) return false;
  if ((ass.indexOf('BRISANETMOVEL') !== -1) !== (nome.indexOf('BRISANETMOVEL') !== -1)) return false;
  if ((ass.indexOf('FIXA') !== -1) !== (nome.indexOf('FIXA') !== -1)) return false;
  if ((ass.indexOf('SMS') !== -1) !== (nome.indexOf('SMS') !== -1)) return false;
  var partes = regra.assunto.split('-');
  var parceiro = partes.length > 1 ? partes[1].toUpperCase().replace(/[-_\s\.]/g, '') : op;
  return nome.indexOf(parceiro) !== -1;
}

/** 1234.5 → "R$ 1.234,50" (mensagens da prévia). */
function Auto_brl(v) { var p = Number(v).toFixed(2).split('.'); return 'R$ ' + (Number(v) < 0 ? '-' : '') + p[0].replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1]; }

function Auto_numero(txt) { var n = parseFloat(String(txt || '0').replace(/['"]/g, '').trim().replace(/\./g, '').replace(',', '.')); return isNaN(n) ? NaN : n; }

/** Soma do CSV: linhas com tipo de relatório "0"/"00" (col. 6), senão registros 10/20/30 (col. 1); valor na col. 15. */
function Auto_somaCsv(texto) {
  var linhas = String(texto || '').split(/\r?\n/), soma = 0, achou = false;
  linhas.forEach(function (l) {
    var c = l.trim().split(';'); if (c.length < 15) return;
    var tipo = String(c[5] || '').replace(/['"]/g, '').trim().split(/[A-Za-z\s]+/)[0];
    if (tipo === '0' || tipo === '00') { var v = Auto_numero(c[14]); if (!isNaN(v)) { soma += v; achou = true; } }
  });
  if (!achou || soma === 0) {
    soma = 0;
    linhas.forEach(function (l) {
      var c = l.trim().split(';'); if (c.length < 15) return;
      var reg = String(c[0]).replace(/['"]/g, '').trim();
      if (reg === '10' || reg === '20' || reg === '30') { var v = Auto_numero(c[14]); if (!isNaN(v)) soma += v; }
    });
  }
  return Math.round(soma * 100) / 100;
}

/** Valor do resumo RTF: primeiro "R$ 1.234,56" do texto, ou null. */
function Auto_valorRtf(texto) {
  var m = String(texto || '').match(/R\$\s*([\d\.]+,[\d]{2})/);
  if (!m) return null;
  var v = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  return isNaN(v) ? null : v;
}

/** Tira o ponto de milhar da coluna 15 (valor) quando o CSV vem com "1.234,56". */
function Auto_higienizarCsv(texto) {
  var alterou = false;
  var out = String(texto).split(/\r?\n/).map(function (l) {
    if (l.trim() === '') return l;
    var c = l.split(';');
    if (c.length >= 15) { var v = String(c[14]).trim(); if (v.indexOf('.') !== -1 && v.indexOf(',') !== -1) { c[14] = v.replace(/\./g, ''); alterou = true; return c.join(';'); } }
    return l;
  });
  return { texto: out.join('\r\n'), alterou: alterou };
}

/** Célula vazia = em branco. Zero digitado NÃO é vazio (diferente da automação da planilha). */
function Auto_vazia(v) { return v === null || v === undefined || String(v).trim() === ''; }

/** Arquivos (em memória e do Drive, já filtrados pelo mês) → { valor, fonte, arquivos } para uma linha. */
function Auto_valorDaLinha(regra, exigeSME, arquivos) {
  var serve = arquivos.filter(function (a) { return Auto_validarArquivo(a.nome, regra, exigeSME); });
  var csv = serve.filter(function (a) { return a.tipo === 'CSV'; });
  if (!csv.length) csv = serve.filter(function (a) { return a.tipo === 'XLS'; });   // como na planilha: XLS só se não houver CSV
  var soma = 0;
  csv.forEach(function (a) { if (a.texto) soma += Auto_somaCsv(a.texto); });
  soma = Math.round(soma * 100) / 100;
  if (csv.length && soma !== 0) return { valor: soma, fonte: 'CSV', arquivos: csv.map(function (a) { return a.nome; }) };
  var rtf = serve.filter(function (a) { return a.tipo === 'RTF'; });
  for (var i = 0; i < rtf.length; i++) {
    var v = Auto_valorRtf(rtf[i].texto);
    if (v !== null) return { valor: v, fonte: 'RTF', arquivos: [rtf[i].nome] };
  }
  if (csv.length) return { valor: 0, fonte: 'CSV', arquivos: csv.map(function (a) { return a.nome; }) };
  return null;
}

function Auto_tipoArquivo(nome) {
  var n = String(nome).toUpperCase();
  return /\.RTF$/.test(n) ? 'RTF' : /\.CSV$/.test(n) ? 'CSV' : /\.XLSX?$/.test(n) ? 'XLS' : '';
}

// ---- Gmail e Drive ----------------------------------------------------------------

function Auto_decodificar(blob) {
  try {
    var b = blob.getBytes();
    if (b.length > 1 && b[0] === -1 && b[1] === -2) return blob.getDataAsString('UTF-16LE');
    if (b.length > 1 && b[0] === -2 && b[1] === -1) return blob.getDataAsString('UTF-16BE');
    var t = blob.getDataAsString('UTF-8');
    return t && t.indexOf(';') !== -1 ? t : blob.getDataAsString('ISO-8859-1');
  } catch (e) { return ''; }
}

function Auto_pastas() {
  var ids = ['AUTO_PASTA_CSV', 'AUTO_PASTA_XLS', 'AUTO_PASTA_RTF'], faltam = ids.filter(function (k) { return !Config_obter(k); });
  if (faltam.length) throw new Error('Configure nas Propriedades do Script as pastas da automação: ' + faltam.join(', ') + '.');
  return { CSV: DriveApp.getFolderById(Config_obter('AUTO_PASTA_CSV')), XLS: DriveApp.getFolderById(Config_obter('AUTO_PASTA_XLS')),
           RTF: DriveApp.getFolderById(Config_obter('AUTO_PASTA_RTF')) };
}

/** Arquivos do mês que já estão nas 3 pastas (lidos uma vez por busca). */
function Auto_arquivosDrive(pastas, mesCod) {
  var out = [];
  ['CSV', 'XLS', 'RTF'].forEach(function (t) {
    var it = pastas[t].getFiles();
    while (it.hasNext()) {
      var f = it.next(), nome = f.getName();
      if (f.isTrashed() || !Auto_testarMes(nome, mesCod) || Auto_tipoArquivo(nome) !== t) continue;
      out.push({ nome: nome, tipo: t, origem: 'Drive', texto: t === 'XLS' ? '' : Auto_decodificar(f.getBlob()) });
    }
  });
  return out;
}

/** Anexos do 1º e-mail cujo assunto bate com a regra (sem NF e PDF; ZIP descompactado; CSV higienizado). Só lê. */
function Auto_anexosEmail(regra, mesCod) {
  var q = Auto_queryGmail(regra.assunto, mesCod), alvo = Auto_limpar(regra.assunto);
  if (!q) return { email: null, arquivos: [] };
  var threads = GmailApp.search(q, 0, 15);
  for (var t = 0; t < threads.length; t++) {
    var msgs = threads[t].getMessages();
    for (var m = 0; m < msgs.length; m++) {
      if (Auto_limpar(msgs[m].getSubject()).indexOf(alvo) === -1) continue;
      var arqs = [];
      msgs[m].getAttachments().forEach(function (an) {
        var nome = an.getName().toUpperCase();
        if (nome.indexOf('NF') === 0 || /\.PDF$/.test(nome)) return;
        var blobs = /\.ZIP$/.test(nome) ? Utilities.unzip(an) : [an.copyBlob()];
        blobs.forEach(function (b) {
          var tipo = Auto_tipoArquivo(b.getName()); if (!tipo) return;
          var texto = tipo === 'XLS' ? '' : Auto_decodificar(b);
          if (tipo === 'CSV') { var h = Auto_higienizarCsv(texto); if (h.alterou) { texto = h.texto; b = Utilities.newBlob(texto, 'text/csv', b.getName()); } }
          arqs.push({ nome: b.getName(), tipo: tipo, origem: 'E-mail', texto: texto, blob: b });
        });
      });
      return { email: { assunto: msgs[m].getSubject(), data: Utilities.formatDate(msgs[m].getDate(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') }, arquivos: arqs };
    }
  }
  return { email: null, arquivos: [] };
}

/**
 * Prévia de um período: para cada linha do Controle (sem Roaming), procura o e-mail e calcula o valor.
 * soLinhas (opcional): {numeroDaLinha:true} para refazer só algumas (usado na gravação).
 * Status: PREENCHER (vazia e achou), JA_PREENCHIDA (aviso, não grava), NAO_ACHOU, SEM_REGRA, ERRO.
 */
function Auto_simular(periodo, soLinhas, guardarBlobs) {
  var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
  if (!aba) throw new Error("Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle.");
  var n = aba.getLastRow() - CTRL_PRIM + 1;
  var v = n > 0 ? aba.getRange(CTRL_PRIM, 1, n, CTRL_COL_I).getValues() : [];
  var pastas = Auto_pastas(), noDrive = Auto_arquivosDrive(pastas, periodo), linhas = [];
  v.forEach(function (r, i) {
    var linha = CTRL_PRIM + i;
    if (soLinhas && !soLinhas[linha]) return;
    var op = Controle_norm(r[2]), tb = Controle_norm(r[1]), tr = Controle_norm(r[3]);
    if (!op || op === 'RELACIONADA' || Rel_periodoControle(r[6], r[7]) !== periodo) return;
    if (tb === 'ROAMING' || tr === 'ROAMING') return;
    var item = { linha: linha, operadora: op, tipoBrisa: tb, tipoRel: tr, vazia: Auto_vazia(r[8]), atual: Auto_vazia(r[8]) ? null : Rel_valorControle(r[8]) };
    var regra = Auto_regra(tb, op, tr);
    if (!regra) { item.status = 'SEM_REGRA'; item.motivo = 'Sem assunto de e-mail mapeado para esta linha.'; linhas.push(item); return; }
    try {
      var em = Auto_anexosEmail(regra, periodo);
      var nomesEmail = {}; em.arquivos.forEach(function (a) { nomesEmail[a.nome] = true; });
      var todos = em.arquivos.concat(noDrive.filter(function (a) { return !nomesEmail[a.nome]; }));
      var achado = Auto_valorDaLinha(regra, Auto_exigeSME(tb, op, tr), todos);
      item.email = em.email; item.assunto = regra.assunto;
      if (!achado) { item.status = 'NAO_ACHOU'; item.motivo = em.email ? 'E-mail achado, mas nenhum arquivo do mês serve para esta linha.' : 'Nenhum e-mail nem arquivo no Drive para este mês.'; }
      else {
        item.valor = achado.valor; item.fonte = achado.fonte; item.arquivos = achado.arquivos;
        item.status = item.vazia ? 'PREENCHER' : 'JA_PREENCHIDA';
        if (!item.vazia) item.motivo = 'A célula já estava preenchida com ' + Auto_brl(item.atual) + (Math.abs(item.atual - achado.valor) < 0.005 ? ' (igual ao e-mail).' : '. O e-mail traz ' + Auto_brl(achado.valor) + '. Não será alterada.');
        if (guardarBlobs) item._novos = em.arquivos.filter(function (a) { return achado.arquivos.indexOf(a.nome) !== -1 || a.tipo === 'RTF'; });
      }
    } catch (e) { item.status = 'ERRO'; item.motivo = e.message; }
    linhas.push(item);
  });
  return linhas;
}

function api_autoBuscar(periodo) {
  try {
    Api_exigirAutorizado();
    periodo = String(periodo || '').trim();
    if (!/^\d{6}$/.test(periodo)) return { ok: false, erro: 'Informe o período no formato AAAAMM.' };
    var linhas = Auto_simular(periodo);
    var cont = {}; linhas.forEach(function (l) { cont[l.status] = (cont[l.status] || 0) + 1; });
    Log_registrar('AUTO_BUSCAR', '', [], [], 'OK', periodo + ': ' + JSON.stringify(cont));
    return { ok: true, periodo: periodo, linhas: linhas };
  } catch (e) {
    Log_registrar('AUTO_BUSCAR', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  }
}

/**
 * Grava na coluna I as linhas aprovadas: [{linha, valor}] (valor da prévia).
 * Refaz a busca dessas linhas; só grava se a célula continua em branco e o valor é o mesmo da prévia.
 * Os anexos usados vão para as pastas do Drive (sem duplicar pelo nome), como na automação da planilha.
 */
function api_autoGravar(periodo, aprovadas) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var quer = {}, prev = {};
    (aprovadas || []).forEach(function (a) { quer[a.linha] = true; prev[a.linha] = Number(a.valor); });
    if (!Object.keys(quer).length) return { ok: false, erro: 'Nenhuma linha marcada.' };
    var linhas = Auto_simular(String(periodo), quer, true), aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
    var pastas = Auto_pastas(), gravadas = [], puladas = [], arquivos = [];
    linhas.forEach(function (l) {
      var rot = l.operadora + ' ' + l.tipoBrisa + ' → ' + l.tipoRel + ' (linha ' + l.linha + ')';
      if (l.status !== 'PREENCHER') { puladas.push(rot + ': ' + (l.motivo || l.status)); return; }
      if (Math.abs(l.valor - prev[l.linha]) >= 0.005) { puladas.push(rot + ': o valor mudou desde a prévia (' + prev[l.linha].toFixed(2) + ' → ' + l.valor.toFixed(2) + '). Busque de novo.'); return; }
      (l._novos || []).forEach(function (a) {
        var pasta = pastas[a.tipo], it = pasta.getFilesByName(a.nome), existe = false;
        while (it.hasNext()) if (!it.next().isTrashed()) { existe = true; break; }
        if (!existe) { pasta.createFile(a.blob); arquivos.push(a.nome); }
      });
      aba.getRange(l.linha, CTRL_COL_I).setValue(l.valor);   // poucas células e não contíguas (a linha de total tem fórmula)
      gravadas.push(rot + ': ' + l.valor.toFixed(2) + ' (' + l.fonte + ')');
    });
    SpreadsheetApp.flush();
    Log_registrar('AUTO_PREENCHER', '', arquivos, [], gravadas.length ? 'GRAVADO' : 'NADA_GRAVADO', periodo + ' · ' + gravadas.concat(puladas.map(function (p) { return 'pulada ' + p; })).join(' | '));
    return { ok: true, gravadas: gravadas, puladas: puladas, arquivosNovos: arquivos };
  } catch (e) {
    Log_registrar('AUTO_PREENCHER', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) lock.releaseLock();
  }
}

// ==============================================================================
// AUTOMAÇÃO DA COLUNA I (Detraf Brisanet) PELO E-MAIL
// Mesma busca de detraf-brisanet/automacao-planilha/ValorCredor.gs (atualizarDetrafPlanilha),
// trazida para o sistema com PRÉVIA: a busca não grava nada.
// v0.11.0 (10/12/2026): cada arquivo CSV achado passa pela mesma conferência do upload (Api_analisar) e,
// aprovado (api_autoAprovar), é gravado como na Nova conferência (Api_gravarAnalise): um lote por arquivo,
// lançamento + detalhe + Controle I/F + Devedor + B&K + original no Drive + Log. Linha que só tem resumo RTF
// grava só a coluna I (e F), depois do "li e aceito".
// Diferenças em relação à automação da planilha (decididas com o Rodrigo em 09/12/2026):
//  - só preenche célula em BRANCO (R$ 0,00 digitado é valor real); linha já preenchida vira aviso;
//  - roda para UM período (não varre a planilha inteira);
//  - os anexos só vão para as pastas do Drive na gravação (a prévia lê em memória);
//  - IDs das pastas vêm das Propriedades (AUTO_PASTA_CSV, AUTO_PASTA_XLS, AUTO_PASTA_RTF).
// Escopo: GmailApp (https://mail.google.com/). Lê a caixa de quem usa o sistema.
// ==============================================================================

/** Palavras do assunto dos DETRAF SMP → SMP (LOCAL) para uma operadora ("A|B" = A ou B). */
function AUTO_CHAVES_LOCAL(op) { return ['DETRAF', 'BRISANET', 'MOVEL', op, 'LOCAL|SME|HOME']; }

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
  // SURF SMP → SMS: sem e-mail de exemplo (10/12/2026). Padrão tolerante: assunto com DETRAF, BRISANET, MOVEL, SURF e SMS
  // em qualquer ordem; arquivo só precisa ter SURF (além de BRISANET MOVEL e SMS, checados em Auto_validarArquivo).
  { assunto: 'DETRAF BRISANET_MOVEL - SURF_TELECOM_SMS',  tipoBrisa: 'SMP',  operadora: 'SURF',  tipoRel: 'SMS',
    chaves: ['DETRAF', 'BRISANET', 'MOVEL', 'SURF', 'SMS'], parceiroArquivo: 'SURF' },
  { assunto: 'DETRAF BRISANET_MOVEL - TIM SA_SMS',        tipoBrisa: 'SMP',  operadora: 'TIM',   tipoRel: 'SMS' },
  { assunto: 'DETRAF BRISANET_MOVEL - TIM SA_ITX',        tipoBrisa: 'SMP',  operadora: 'TIM',   tipoRel: 'STFC' },
  { assunto: 'DETRAF BRISANET_MOVEL - TELEFONICA MOVEL_SMS', tipoBrisa: 'SMP', operadora: 'VIVO', tipoRel: 'SMS' },
  { assunto: 'DETRAF BRISANET_MOVEL - TELEFONICA FIXA_ITX',  tipoBrisa: 'SMP', operadora: 'VIVO', tipoRel: 'STFC' },
  // SMP → SMP (LOCAL): assunto real "DETRAF BRISANET MOVEL - CLARO LOCAL - NOVEMBRO/ 2026" (sem o "SA" que vem no nome do CSV).
  // chaves = palavras que precisam aparecer no assunto, em qualquer ordem e separador; "A|B" = A ou B (10/12/2026).
  { assunto: 'DETRAF BRISANET MOVEL - VIVO LOCAL',  tipoBrisa: 'SMP', operadora: 'VIVO',  tipoRel: 'SMP',   chaves: AUTO_CHAVES_LOCAL('VIVO|TELEFONICA') },
  { assunto: 'DETRAF BRISANET MOVEL - CLARO LOCAL', tipoBrisa: 'SMP', operadora: 'CLARO', tipoRel: 'SMP',   chaves: AUTO_CHAVES_LOCAL('CLARO') },
  { assunto: 'DETRAF BRISANET MOVEL - TIM LOCAL',   tipoBrisa: 'SMP', operadora: 'TIM',   tipoRel: 'SMP',   chaves: AUTO_CHAVES_LOCAL('TIM') },
  { assunto: 'DETRAF BRISANET MOVEL - VIVO LOCAL',  tipoBrisa: 'SMP', operadora: 'VIVO',  tipoRel: 'LOCAL', chaves: AUTO_CHAVES_LOCAL('VIVO|TELEFONICA') },
  { assunto: 'DETRAF BRISANET MOVEL - CLARO LOCAL', tipoBrisa: 'SMP', operadora: 'CLARO', tipoRel: 'LOCAL', chaves: AUTO_CHAVES_LOCAL('CLARO') },
  { assunto: 'DETRAF BRISANET MOVEL - TIM LOCAL',   tipoBrisa: 'SMP', operadora: 'TIM',   tipoRel: 'LOCAL', chaves: AUTO_CHAVES_LOCAL('TIM') }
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
function Auto_limpar(t) { return String(t).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-\/\_\.]/g, ''); }

/** Consulta do Gmail. Aceita a regra (usa regra.chaves se houver) ou só o texto do assunto. */
function Auto_queryGmail(regraOuAssunto, mesCod) {
  var regra = regraOuAssunto && typeof regraOuAssunto === 'object' ? regraOuAssunto : { assunto: regraOuAssunto };
  var s = String(mesCod || '').replace(/[^0-9]/g, '');
  if (!regra.assunto || s.length < 6) return '';
  var nomeMes = AUTO_MESES[parseInt(s.substring(4, 6), 10) - 1];
  var q = '';
  if (regra.chaves && regra.chaves.length) {
    regra.chaves.forEach(function (k) { q += 'subject:(' + String(k).split('|').join(' OR ') + ') '; });
  } else {
    var palavras = String(regra.assunto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, ' ').split(/\s+/);
    palavras.forEach(function (p) { if (p.length > 1 || p.toUpperCase() === 'OI') q += 'subject:(' + p + ') '; });
  }
  return q + 'subject:(' + nomeMes + ') ' + s.substring(0, 4) + ' has:attachment';
}

/** O assunto do e-mail é desta regra? Com chaves: todas aparecem (qualquer ordem). Sem chaves: o assunto do mapa aparece inteiro. */
function Auto_assuntoBate(assuntoEmail, regra) {
  var a = Auto_limpar(assuntoEmail);
  if (regra.chaves && regra.chaves.length)
    return regra.chaves.every(function (k) { return String(k).split('|').some(function (x) { return a.indexOf(Auto_limpar(x)) !== -1; }); });
  return a.indexOf(Auto_limpar(regra.assunto)) !== -1;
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
  var parceiro = regra.parceiroArquivo ? regra.parceiroArquivo.toUpperCase().replace(/[-_\s\.]/g, '')
    : partes.length > 1 ? partes[1].toUpperCase().replace(/[-_\s\.]/g, '') : op;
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
      out.push({ nome: nome, tipo: t, origem: 'Drive', id: f.getId(), texto: t === 'XLS' ? '' : Auto_decodificar(f.getBlob()) });
    }
  });
  return out;
}

/** Anexos do 1º e-mail cujo assunto bate com a regra (sem NF e PDF; ZIP descompactado; CSV higienizado). Só lê.
 *  busca: diagnóstico (consulta, nº de conversas devolvidas, assuntos vistos) para explicar o "não encontrado". */
function Auto_anexosEmail(regra, mesCod, cache) {
  var q = Auto_queryGmail(regra, mesCod), alvo = Auto_limpar(regra.assunto) + '|' + (regra.chaves || []).join(',');
  if (!q) return { email: null, arquivos: [], busca: { consulta: '', conversas: 0, assuntos: [] } };
  if (cache && cache[q + '|' + alvo]) return cache[q + '|' + alvo];
  var threads = GmailApp.search(q, 0, 15), vistos = [], res = null;
  for (var t = 0; t < threads.length && !res; t++) {
    var msgs = threads[t].getMessages();
    for (var m = 0; m < msgs.length; m++) {
      var assunto = msgs[m].getSubject();
      if (vistos.length < 3 && vistos.indexOf(assunto) === -1) vistos.push(assunto);
      if (!Auto_assuntoBate(assunto, regra)) continue;
      var arqs = [];
      msgs[m].getAttachments().forEach(function (an) {
        var nome = an.getName().toUpperCase();
        if (nome.indexOf('NF') === 0 || /\.PDF$/.test(nome)) return;
        // upload = o anexo como chegou (ZIP inteiro, ou o CSV antes de tirar o milhar): é o que a conferência lê e o que vai para o Drive.
        var upload = { nome: an.getName(), blob: an.copyBlob(), msgId: msgs[m].getId() };
        var blobs = /\.ZIP$/.test(nome) ? Utilities.unzip(an) : [an.copyBlob()];
        blobs.forEach(function (b) {
          var tipo = Auto_tipoArquivo(b.getName()); if (!tipo) return;
          var texto = tipo === 'XLS' ? '' : Auto_decodificar(b);
          if (tipo === 'CSV') { var h = Auto_higienizarCsv(texto); if (h.alterou) { texto = h.texto; b = Utilities.newBlob(texto, 'text/csv', b.getName()); } }
          arqs.push({ nome: b.getName(), tipo: tipo, origem: 'E-mail', texto: texto, blob: b, upload: upload });
        });
      });
      res = { email: { assunto: assunto, data: Utilities.formatDate(msgs[m].getDate(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') }, arquivos: arqs };
      break;
    }
  }
  res = res || { email: null, arquivos: [] };
  res.busca = { consulta: q, conversas: threads.length, assuntos: vistos };
  if (cache) cache[q + '|' + alvo] = res;
  return res;
}

/** Conta cuja caixa o GmailApp lê (quem está executando). */
function Auto_conta() {
  try { return Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; }
}

/**
 * Prévia de um período: para cada linha do Controle (sem Roaming; o Roaming é tratado em Roam_previaBusca), procura o e-mail e calcula o valor.
 * soLinhas (opcional): {numeroDaLinha:true} para refazer só algumas (usado na gravação).
 * Status: PREENCHER (vazia e achou), JA_PREENCHIDA (aviso, não grava), NAO_ACHOU, SEM_REGRA, ERRO.
 * Como na planilha (que salva todos os anexos no Drive antes de ler), os anexos de TODOS os e-mails
 * achados no mês servem para qualquer linha: 1ª passada busca os e-mails, 2ª calcula os valores.
 */
function Auto_simular(periodo, soLinhas, guardarBlobs) {
  var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
  if (!aba) throw new Error("Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle.");
  var n = aba.getLastRow() - CTRL_PRIM + 1;
  var v = n > 0 ? aba.getRange(CTRL_PRIM, 1, n, CTRL_COL_I).getValues() : [];
  var pastas = Auto_pastas(), noDrive = Auto_arquivosDrive(pastas, periodo), linhas = [], cache = {}, pool = [], noPool = {};
  // 1ª passada: e-mails
  v.forEach(function (r, i) {
    var linha = CTRL_PRIM + i;
    var op = Controle_norm(r[2]), tb = Controle_norm(r[1]), tr = Controle_norm(r[3]);
    if (!op || op === 'RELACIONADA' || Rel_periodoControle(r[6], r[7]) !== periodo) return;
    if (tb === 'ROAMING' || tr === 'ROAMING') return;
    var item = { linha: linha, operadora: op, tipoBrisa: tb, tipoRel: tr, vazia: Auto_vazia(r[8]), atual: Auto_vazia(r[8]) ? null : Rel_valorControle(r[8]) };
    item._regra = Auto_regra(tb, op, tr);
    if (!item._regra) { item.status = 'SEM_REGRA'; item.motivo = 'Sem assunto de e-mail mapeado para esta linha.'; }
    else {
      try {
        var em = Auto_anexosEmail(item._regra, periodo, cache);
        item.email = em.email; item.assunto = item._regra.assunto; item.busca = em.busca;
        em.arquivos.forEach(function (a) { if (!noPool[a.nome]) { noPool[a.nome] = true; pool.push(a); } });
      } catch (e) { item.status = 'ERRO'; item.motivo = 'Falha no Gmail: ' + e.message; }
    }
    item._quer = !soLinhas || soLinhas[linha];
    linhas.push(item);
  });
  var todos = pool.concat(noDrive.filter(function (a) { return !noPool[a.nome]; }));
  // 2ª passada: valores
  linhas.forEach(function (item) {
    if (item.status) return;
    try {
      var achado = Auto_valorDaLinha(item._regra, Auto_exigeSME(item.tipoBrisa, item.operadora, item.tipoRel), todos);
      if (!achado) {
        item.status = 'NAO_ACHOU';
        var b = item.busca || {};
        item.motivo = item.email ? 'E-mail achado (' + item.email.assunto + '), mas nenhum arquivo do mês serve para esta linha.'
          : 'Gmail de ' + (Auto_conta() || 'quem está usando') + ' devolveu ' + (b.conversas || 0) + ' conversa(s) para a busca' +
            (b.assuntos && b.assuntos.length ? ', nenhuma com o assunto "' + item._regra.assunto + '" (vistas: ' + b.assuntos.join(' | ') + ')' : '') +
            '. Nenhum arquivo do mês no Drive serve para esta linha.';
      } else {
        item.valor = achado.valor; item.fonte = achado.fonte; item.arquivos = achado.arquivos;
        item.status = item.vazia ? 'PREENCHER' : 'JA_PREENCHIDA';
        if (!item.vazia) item.motivo = 'A célula já estava preenchida com ' + Auto_brl(item.atual) + (Math.abs(item.atual - achado.valor) < 0.005 ? ' (igual ao e-mail).' : '. O e-mail traz ' + Auto_brl(achado.valor) + '. Não será alterada.');
        if (guardarBlobs) item._novos = pool.filter(function (a) { return achado.arquivos.indexOf(a.nome) !== -1 || a.tipo === 'RTF'; });
        if (achado.fonte === 'CSV') item._ups = Auto_uploadsDaLinha(achado.arquivos, todos);
      }
    } catch (e) { item.status = 'ERRO'; item.motivo = e.message; }
  });
  return linhas.filter(function (l) { return l._quer; }).map(function (l) { delete l._regra; delete l._quer; return l; });
}

/** Arquivos originais (upload) de uma linha: o anexo do e-mail (ZIP inteiro quando veio em ZIP) ou o arquivo da pasta do Drive. */
function Auto_uploadsDaLinha(nomes, todos) {
  var out = [], vistos = {};
  (nomes || []).forEach(function (nome) {
    var a = todos.filter(function (x) { return x.nome === nome; })[0];
    if (!a) return;
    var up = a.upload || (a.id ? { nome: a.nome, id: a.id } : null);
    if (!up || vistos[up.nome]) return;
    vistos[up.nome] = true; out.push(up);
  });
  return out;
}

// ---- Conferência de cada arquivo (mesma da Nova conferência) -------------------------

var AUTO_LIMITE_MS = 180000;   // 3 min de conferência na aprovação; o resto do tempo (até os 6 min do Apps Script) fica para gravar

/** Agrupa as linhas por arquivo (lote). Linha sem CSV que ia ser preenchida vira SO_COLUNA_I. Devolve { grupos: {chave: {chave, ups, linhas}}, ordem }. */
function Auto_gruposLote(linhas) {
  var grupos = {}, ordem = [];
  linhas.forEach(function (l) {
    if (l.status !== 'PREENCHER' && l.status !== 'JA_PREENCHIDA') return;
    if (l.fonte === 'CSV' && l._ups && l._ups.length) {
      var k = l._ups.map(function (u) { return u.nome; }).sort().join(' + ');
      l.lote = k;
      if (!grupos[k]) { grupos[k] = { chave: k, ups: l._ups, linhas: [] }; ordem.push(k); }
      grupos[k].linhas.push(l.linha);
    } else if (l.status === 'PREENCHER') {
      l.status = 'SO_COLUNA_I';
      l.motivo = l.fonte === 'RTF' ? 'Só o resumo (RTF), sem linhas: não dá para conferir por EOT nem virar lançamento. Grava só as colunas I e F, depois do "li e aceito".'
        : 'Arquivo sem linhas legíveis no servidor (' + l.fonte + '). Grava só as colunas I e F, depois do "li e aceito".';
    }
  });
  return { grupos: grupos, ordem: ordem };
}

/** Lê o original de um upload (anexo em memória ou arquivo do Drive). */
function Auto_blobUpload(up) { return up.blob || DriveApp.getFileById(up.id).getBlob(); }

/** Roda a conferência do upload (Api_analisar). Devolve { tela, r }: tela = resumo para a prévia; r = análise para gravar. */
function Auto_analisarLote(periodo, g) {
  var tela = { chave: g.chave, arquivos: g.ups.map(function (u) { return u.nome; }), linhas: g.linhas,
    refs: g.ups.map(function (u) { return { nome: u.nome, msgId: u.msgId || '', id: u.id || '' }; }) };
  var r = null;
  try {
    r = Api_analisar({ periodoEsperado: periodo, arquivos: g.ups.map(function (u) {
      return { nome: u.nome, base64: Utilities.base64Encode(Auto_blobUpload(u).getBytes()) };
    }) });
    tela.hash = r.uploads.map(function (u) { return u.hash; }).join(',');
    Auto_resumoLote(tela, r);
  } catch (e) { tela.status = 'ERRO'; tela.erros = ['Falha na conferência: ' + e.message]; tela.avisos = []; }
  return { tela: tela, r: r };
}

/** Resumo da conferência e status do lote: PRONTO, AVISO, JA_NO_SISTEMA, JA_PREENCHIDA (a busca não troca coluna I preenchida) ou ERRO. */
function Auto_resumoLote(tela, r) {
  var soma = 0, n = 0, rej = 0, decl = null;
  r.leituras.forEach(function (l) {
    (l.registros || []).forEach(function (x) { soma += x.valorCentavos; n++; });
    rej += (l.rejeitadas || []).length;
    if (r.leituras.length === 1 && typeof l.totalDeclaradoCentavos === 'number' && isFinite(l.totalDeclaradoCentavos)) decl = Modelo_centavosParaReais(l.totalDeclaradoCentavos);
  });
  tela.linhasArquivo = n; tela.rejeitadas = rej; tela.total = Modelo_centavosParaReais(soma); tela.totalDeclarado = decl;
  tela.grupos = r.agrupado.grupos.map(function (g) { return { bloco: Calculo_tituloBloco(g), total: Modelo_centavosParaReais(g.totalCentavos) }; });
  tela.bk = (r.bk || []).map(function (b) { return { operadora: b.operadora, status: b.status, falta: b.falta || '', k: b.calc ? b.calc.k : null, l: b.calc ? b.calc.l : null }; });
  var erros = r.validacao.erros, ja = erros.filter(function (e) { return e.codigo === 'ARQUIVO_JA_APROVADO'; });
  var ops = r.plano ? r.plano.operacoes : [];
  tela.grava = ops.filter(function (o) { return o.acao !== 'IGUAL'; }).map(function (o) { return o.rotulo + ': ' + Auto_brl(o.atual) + ' → ' + Auto_brl(o.novo); });
  tela.iguais = ops.filter(function (o) { return o.acao === 'IGUAL'; }).map(function (o) { return o.rotulo; });
  var trocaI = ops.filter(function (o) { return o.acao === 'SOBRESCREVER' && o.col === CTRL_COL_I; });
  tela.avisos = []; tela.erros = [];
  if (ja.length) { tela.status = 'JA_NO_SISTEMA'; tela.motivo = ja[0].mensagem; return; }
  if (erros.length) { tela.status = 'ERRO'; tela.erros = erros.map(function (e) { return e.mensagem; }); return; }
  if (trocaI.length) {
    tela.status = 'JA_PREENCHIDA';
    tela.motivo = trocaI.map(function (o) { return 'Controle ' + o.rotulo + ' já tem ' + Auto_brl(o.atual) + '; o arquivo traz ' + Auto_brl(o.novo) + '.'; }).join(' ') +
      ' A busca não troca valor já preenchido. Para trocar, suba o arquivo na Nova conferência.';
    return;
  }
  tela.avisos = r.validacao.avisos.map(function (a) { return { id: a.id, mensagem: a.mensagem }; });
  tela.status = tela.avisos.length ? 'AVISO' : 'PRONTO';
}

/** Prévia completa: linhas + um lote por arquivo, com a conferência. As linhas ganham o status do lote. Não grava. */
function Auto_previa(periodo) {
  var linhas = Auto_simular(periodo), gl = Auto_gruposLote(linhas), lotes = [], porChave = {};
  Memo_ligar();   // Controle, Lançamentos, Anexo 5 e detalhe do B&K lidos uma vez para todos os arquivos
  try { gl.ordem.forEach(function (k) { var a = Auto_analisarLote(periodo, gl.grupos[k]); lotes.push(a.tela); porChave[k] = a.tela; }); }
  finally { Memo_desligar(); }
  linhas.forEach(function (l) {
    delete l._ups; delete l._novos;
    if (!l.lote) return;
    var t = porChave[l.lote];
    l.status = t.status === 'PRONTO' || t.status === 'AVISO' ? 'APROVAR' : t.status;
    if (t.status === 'ERRO') l.motivo = t.erros.join(' | ');
    else if (t.motivo) l.motivo = t.motivo;
    else if (l.status === 'APROVAR') delete l.motivo;
  });
  var roaming = null, contest = null;
  try { roaming = Roam_previaBusca(periodo); } catch (e) { roaming = { periodo: String(periodo), status: 'ERRO', erros: ['Roaming: ' + e.message], avisos: [] }; }
  try { contest = CR_previaBusca(periodo); } catch (e) { contest = { periodo: String(periodo), itens: [], erro: 'Contestações recebidas: falha no Gmail: ' + e.message }; }
  return { linhas: linhas, lotes: lotes, roaming: roaming, contest: contest };
}

/**
 * Para rodar no editor do projeto (Executar → Auto_diagnosticoEditor), e comparar com a planilha.
 * Mostra no registro de execução: a conta, e para cada regra a consulta do Gmail e o que voltou.
 */
function Auto_diagnosticoEditor(periodo) {
  periodo = periodo || Utilities.formatDate(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1), 'America/Sao_Paulo', 'yyyyMM');
  Logger.log('Conta: ' + Auto_conta() + ' | período ' + periodo);
  AUTO_REGRAS.forEach(function (r) {
    var em = Auto_anexosEmail(r, periodo);
    Logger.log(r.operadora + ' ' + r.tipoBrisa + '→' + r.tipoRel + ' | ' + em.busca.consulta + ' | conversas: ' + em.busca.conversas +
      ' | e-mail: ' + (em.email ? em.email.assunto : 'NENHUM') + ' | anexos: ' + em.arquivos.map(function (a) { return a.nome; }).join(', ') +
      (em.email ? '' : ' | vistos: ' + em.busca.assuntos.join(' | ')));
  });
  var pastas = Auto_pastas();
  Logger.log('Arquivos do mês no Drive: ' + Auto_arquivosDrive(pastas, periodo).map(function (a) { return a.tipo + ':' + a.nome; }).join(', '));
}

function api_autoBuscar(periodo) {
  try {
    Api_exigirAutorizado();
    periodo = String(periodo || '').trim();
    if (!/^\d{6}$/.test(periodo)) return { ok: false, erro: 'Informe o período no formato AAAAMM.' };
    var mesNovo = Auto_mesNovo(periodo);
    if (mesNovo) return { ok: true, periodo: periodo, conta: Auto_conta(), linhas: [], mesNovo: mesNovo };
    var pv = Auto_previa(periodo);
    var cont = {}; pv.linhas.forEach(function (l) { cont[l.status] = (cont[l.status] || 0) + 1; });
    Log_registrar('AUTO_BUSCAR', '', pv.lotes.map(function (t) { return t.chave; }), [], 'OK', periodo + ': ' + JSON.stringify(cont) + ' · ' + pv.lotes.length + ' arquivo(s) conferido(s)' +
      (pv.roaming ? ' · Roaming: ' + pv.roaming.status + (pv.roaming.etapa ? ' ' + pv.roaming.etapa : '') : '') +
      ' · contestações recebidas: ' + (pv.contest.erro ? 'ERRO' : pv.contest.itens.length + ' e-mail(s)'));
    return { ok: true, periodo: periodo, conta: Auto_conta(), linhas: pv.linhas, lotes: pv.lotes, roaming: pv.roaming, contest: pv.contest };
  } catch (e) {
    Log_registrar('AUTO_BUSCAR', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  }
}

// ---- Mês que ainda não existe no Controle ------------------------------------------

/** AAAAMM de hoje (America/Sao_Paulo). */
function Auto_mesAtual() { return Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMM'); }

/**
 * Se o período não tem bloco no Controle, descreve o que a criação faria (sem gravar):
 * { modelo, linhasOperadora, comTotal, anoNovo, podeCriar, motivo }. null se o mês já existe.
 */
function Auto_mesNovo(periodo) {
  var d = Controle_ler(), blocos = Controle_blocos(d);
  if (blocos.some(function (b) { return b.periodo === periodo; })) return null;
  var m = Controle_modeloBloco(blocos, periodo), ultimo = blocos.reduce(function (a, b) { return !a || b.periodo > a ? b.periodo : a; }, '');
  var info = { periodo: periodo, modelo: m ? m.periodo : '', linhasOperadora: m ? m.fim - m.ini + 1 : 0, comTotal: !!(m && m.total !== -1),
    anoNovo: !!(m && m.periodo.substring(0, 4) !== periodo.substring(0, 4)), ultimo: ultimo, podeCriar: true, motivo: '' };
  if (!m) { info.podeCriar = false; info.motivo = 'Não há mês anterior a ' + periodo + ' no Controle para servir de modelo.'; }
  else if (periodo > Auto_mesAtual()) { info.podeCriar = false; info.motivo = 'O período ' + periodo + ' está no futuro (hoje é ' + Auto_mesAtual() + '). Confira se digitou certo.'; }
  return info;
}

/** Cria o bloco do mês no Controle (mesma função da aprovação de mês novo), sob lock e com Log. */
function api_autoCriarMes(periodo) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    Api_exigirAutorizado();
    periodo = String(periodo || '').trim();
    if (!/^\d{6}$/.test(periodo)) return { ok: false, erro: 'Informe o período no formato AAAAMM.' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var info = Auto_mesNovo(periodo);
    if (!info) return { ok: true, criado: false, mensagem: 'O mês ' + periodo + ' já existe no Controle (nada criado).' };
    if (!info.podeCriar) return { ok: false, erro: info.motivo };
    var msg = Controle_criarBloco(periodo);
    SpreadsheetApp.flush();
    Log_registrar('CONTROLE_CRIAR_BLOCO', '', [], [], 'GRAVADO', msg);
    return { ok: true, criado: true, mensagem: msg };
  } catch (e) {
    Log_registrar('CONTROLE_CRIAR_BLOCO', '', [], [], 'ERRO', periodo + ': ' + e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) lock.releaseLock();
  }
}

/** Original de uma referência da prévia: anexo pela mensagem do Gmail (sem nova busca) ou arquivo da pasta do Drive. */
function Auto_blobRef(ref, cacheMsg) {
  if (ref.id) return DriveApp.getFileById(ref.id).getBlob();
  if (!ref.msgId) throw new Error('Referência sem mensagem nem arquivo: ' + ref.nome + '.');
  var anexos = cacheMsg[ref.msgId] || (cacheMsg[ref.msgId] = GmailApp.getMessageById(ref.msgId).getAttachments());
  var a = anexos.filter(function (x) { return x.getName() === ref.nome; })[0];
  if (!a) throw new Error('O anexo ' + ref.nome + ' não está mais no e-mail. Busque de novo.');
  return a.copyBlob();
}

/**
 * Aprova o que foi marcado na prévia. lotes = [{chave, total, hash, refs, aceito}] (um lote por arquivo; refs = de onde veio o original);
 * colunaI = [{linha, valor, aceito}] (linhas só com RTF).
 * Pega os anexos direto pela mensagem achada na busca (sem nova busca no Gmail), confere cada arquivo de novo (com a memória da execução:
 * Controle, Lançamentos e Anexo 5 lidos uma vez) e só aprova se nada mudou (mesmo hash e total, sem erro, coluna I não seria trocada)
 * e se os avisos foram aceitos. Grava todos de uma vez (Api_gravarAnalises): um lote por arquivo, Controle e Devedor uma vez só.
 * Se a conferência passar de AUTO_LIMITE_MS, grava o que já conferiu e devolve o resto em `restantes` (a tela oferece "Continuar").
 */
function api_autoAprovar(periodo, lotes, colunaI, roaming, contest) {
  var lock = LockService.getScriptLock(), temLock = false, inicio = Date.now();
  try {
    var email = Api_exigirAutorizado();
    periodo = String(periodo || '');
    lotes = lotes || []; colunaI = colunaI || []; contest = contest || [];
    if (!lotes.length && !colunaI.length && !roaming && !contest.length) return { ok: false, erro: 'Nada marcado.' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var gravadas = [], puladas = [], restantes = [], arquivos = [], bkPendentes = {}, total = 0, totalContest = 0;

    // 1) Linhas só com RTF: colunas I e F (F = data da aprovação), depois do "li e aceito". Precisa da busca (o valor vem do RTF).
    if (colunaI.length) {
      var linhas = Auto_simular(periodo, null, true); Auto_gruposLote(linhas);
      var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE')), pastas = Auto_pastas();
      colunaI.forEach(function (c) {
        var l = linhas.filter(function (x) { return x.linha === c.linha; })[0];
        var rot = l ? l.operadora + ' ' + l.tipoBrisa + ' → ' + l.tipoRel : 'linha ' + c.linha;
        if (!l || l.status !== 'SO_COLUNA_I') { puladas.push(rot + ': ' + (l ? l.motivo || l.status : 'não está mais na busca')); return; }
        if (!c.aceito) { puladas.push(rot + ': sem "li e aceito".'); return; }
        if (Math.abs(l.valor - Number(c.valor)) >= 0.005) { puladas.push(rot + ': o valor mudou desde a prévia. Busque de novo.'); return; }
        (l._novos || []).forEach(function (a) {
          var pasta = pastas[a.tipo], it = pasta.getFilesByName(a.nome), existe = false;
          while (it.hasNext()) if (!it.next().isTrashed()) { existe = true; break; }
          if (!existe) { pasta.createFile(a.blob); arquivos.push(a.nome); }
        });
        aba.getRange(l.linha, CTRL_COL_I).setValue(l.valor);   // poucas células e não contíguas
        aba.getRange(l.linha, CTRL_COL_F).setValue(new Date());
        gravadas.push(rot + ' · I' + l.linha + ' = ' + Auto_brl(l.valor).replace('R$ ', '') + ' · só coluna I (' + l.fonte + ')');
        total += l.valor;
      });
      SpreadsheetApp.flush();
    }

    // 2) Arquivos: confere cada um de novo (memória ligada) e grava todos juntos.
    var itens = [], telas = [], cacheMsg = {};
    Memo_ligar();
    try {
      lotes.forEach(function (e) {
        if (Date.now() - inicio > AUTO_LIMITE_MS) { restantes.push(e); return; }
        var ups;
        try { ups = (e.refs || []).map(function (ref) { return { nome: ref.nome, blob: Auto_blobRef(ref, cacheMsg) }; }); }
        catch (x) { puladas.push(e.chave + ': ' + x.message); return; }
        if (!ups.length) { puladas.push(e.chave + ': sem arquivo. Busque de novo.'); return; }
        var a = Auto_analisarLote(periodo, { chave: e.chave, ups: ups, linhas: [] }), t = a.tela;
        if (t.status !== 'PRONTO' && t.status !== 'AVISO') { puladas.push(e.chave + ': ' + (t.motivo || (t.erros || []).join(' | ') || t.status)); return; }
        if (e.hash && t.hash !== e.hash) { puladas.push(e.chave + ': o arquivo mudou desde a prévia. Busque de novo.'); return; }
        if (Math.abs(t.total - Number(e.total)) >= 0.005) { puladas.push(e.chave + ': o total mudou desde a prévia. Busque de novo.'); return; }
        if (t.avisos.length && !e.aceito) { puladas.push(e.chave + ': ' + t.avisos.length + ' aviso(s) sem "li e aceito".'); return; }
        itens.push({ r: a.r, aceites: a.r.validacao.avisos.map(function (x) { return x.id; }) }); telas.push(t);
      });
    } finally { Memo_desligar(); }

    if (itens.length) {
      var res = Api_gravarAnalises(itens, email, 'AUTO_APROVAR');
      if (!res.ok) puladas.push('Nenhum arquivo gravado: ' + res.erro);
      else res.itens.forEach(function (it, i) {
        gravadas.push(it.blocos.join(', ') + ' = ' + Auto_brl(it.total).replace('R$ ', '') + ' · lote ' + it.lote);
        total += it.total;
        (telas[i].bk || []).forEach(function (b) { if (b.status !== 'CALCULADO') bkPendentes[b.operadora] = true; });
      });
    }
    // 3) Roaming TIM (linha J): estimativa (txt) ou valor final (Excel), conferido de novo antes de gravar.
    if (roaming) {
      try {
        var rr = Roam_aprovarBusca(periodo, roaming, email, cacheMsg);
        if (rr.gravada) gravadas.push(rr.gravada); else puladas.push(rr.pulada);
      } catch (x) { puladas.push('Roaming TIM: ' + x.message); }
    }
    // 4) Contestações recebidas (colunas O/P): conferidas de novo, na ordem, antes de gravar (ContestRecebida.gs).
    if (contest.length) {
      try {
        var cr = CR_aprovarBusca(periodo, contest, email, {});
        cr.gravadas.forEach(function (g) { gravadas.push('Contestação recebida ' + g); });
        totalContest = cr.total;
        cr.puladas.forEach(function (p) { puladas.push('Contestação recebida ' + p); });
      } catch (x) { puladas.push('Contestações recebidas: ' + x.message); }
    }
    Log_registrar('AUTO_PREENCHER', '', arquivos, [], gravadas.length ? 'GRAVADO' : 'NADA_GRAVADO', periodo + ' · ' + gravadas.concat(
      puladas.map(function (p) { return 'pulada ' + p; }), restantes.map(function (r) { return 'falta ' + r.chave; })).join(' | '));
    return { ok: true, gravadas: gravadas, puladas: puladas, restantes: restantes, total: Math.round(total * 100) / 100, totalContest: totalContest,
      bkPendentes: Object.keys(bkPendentes), arquivosNovos: arquivos };
  } catch (e) {
    Log_registrar('AUTO_PREENCHER', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    Memo_desligar();
    if (temLock) lock.releaseLock();
  }
}

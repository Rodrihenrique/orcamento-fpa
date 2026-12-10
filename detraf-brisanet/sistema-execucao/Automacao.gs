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
      out.push({ nome: nome, tipo: t, origem: 'Drive', texto: t === 'XLS' ? '' : Auto_decodificar(f.getBlob()) });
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
        var blobs = /\.ZIP$/.test(nome) ? Utilities.unzip(an) : [an.copyBlob()];
        blobs.forEach(function (b) {
          var tipo = Auto_tipoArquivo(b.getName()); if (!tipo) return;
          var texto = tipo === 'XLS' ? '' : Auto_decodificar(b);
          if (tipo === 'CSV') { var h = Auto_higienizarCsv(texto); if (h.alterou) { texto = h.texto; b = Utilities.newBlob(texto, 'text/csv', b.getName()); } }
          arqs.push({ nome: b.getName(), tipo: tipo, origem: 'E-mail', texto: texto, blob: b });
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
 * Prévia de um período: para cada linha do Controle (sem Roaming), procura o e-mail e calcula o valor.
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
        // SMP → SMP de operadora com B&K: guarda os CSVs (em memória) para a prévia do B&K. Sai antes de ir para a tela.
        if (item.tipoBrisa === 'SMP' && item.tipoRel === 'SMP' && Config_regrasBK()[item.operadora] && achado.fonte === 'CSV')
          item._csv = todos.filter(function (a) { return a.tipo === 'CSV' && achado.arquivos.indexOf(a.nome) !== -1; })
            .map(function (a) { return { nome: a.nome, texto: a.texto, hash: a.blob ? Entrada_hash(a.blob.getBytes()) : '' }; });
      }
    } catch (e) { item.status = 'ERRO'; item.motivo = e.message; }
  });
  return linhas.filter(function (l) { return l._quer; }).map(function (l) { delete l._regra; delete l._quer; return l; });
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
    var linhas = Auto_simular(periodo);
    var bk = [], csvBK = Auto_extrairCsvBK(linhas);
    try { bk = Auto_bkPrevia(periodo, csvBK, linhas); }
    catch (e) { bk = [{ erroGeral: 'Bill & Keep não calculado: ' + e.message }]; }
    var cont = {}; linhas.forEach(function (l) { cont[l.status] = (cont[l.status] || 0) + 1; });
    Log_registrar('AUTO_BUSCAR', '', [], [], 'OK', periodo + ': ' + JSON.stringify(cont) + (bk.length ? ' · B&K: ' + bk.map(function (b) { return b.operadora + ' ' + (b.status || 'erro'); }).join(', ') : ''));
    return { ok: true, periodo: periodo, conta: Auto_conta(), linhas: linhas, bk: bk };
  } catch (e) {
    Log_registrar('AUTO_BUSCAR', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  }
}

// ---- Bill & Keep junto da busca ------------------------------------------------------

/** Tira os CSVs das linhas (não vão para a tela) e devolve { OP: arquivos, ... } e a linha do Controle de cada OP. */
function Auto_extrairCsvBK(linhas) {
  var extras = {}, linhaPorOp = {};
  linhas.forEach(function (l) {
    if (l._csv) { extras[l.operadora] = l._csv; linhaPorOp[l.operadora] = l.linha; }
    delete l._csv;
  });
  return { extras: extras, linhaPorOp: linhaPorOp };
}

/** Prévia do B&K das operadoras cuja linha SMP → SMP foi achada na busca (preenchida agora ou já preenchida). x = Auto_extrairCsvBK. Não grava. */
function Auto_bkPrevia(periodo, x, linhas) {
  var ops = Object.keys(x.extras);
  if (!ops.length) return [];
  var bks = BKM_calcular(periodo, ops, x.extras), plano = BKM_plano(bks), porLinha = {};
  (linhas || []).forEach(function (l) { porLinha[l.linha] = l; });
  return bks.map(function (b) {
    var t = BKM_tela(b, plano.porOp[b.operadora]), li = porLinha[x.linhaPorOp[b.operadora]];
    t.linha = x.linhaPorOp[b.operadora]; delete t.linhas;
    // Coluna I ainda em branco, mas esta mesma busca vai preenchê-la com a soma do arquivo: não é aviso agora.
    // Na gravação o aviso é refeito depois da coluna I; se ela não tiver sido gravada, o B&K para pedindo o "li e aceito".
    if (t.avisos && li && li.status === 'PREENCHER' && b.totalArquivoBrisa !== null && Math.abs(li.valor - b.totalArquivoBrisa) < 0.005)
      t.avisos = t.avisos.filter(function (a) { return a.id.indexOf('BK_COLUNA_I:') !== 0; });
    return t;
  });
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

/**
 * Grava na coluna I as linhas aprovadas: [{linha, valor}] (valor da prévia).
 * Refaz a busca dessas linhas; só grava se a célula continua em branco e o valor é o mesmo da prévia.
 * Os anexos usados vão para as pastas do Drive (sem duplicar pelo nome), como na automação da planilha.
 */
function api_autoGravar(periodo, aprovadas, bkEscolhas, bkAceites) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var quer = {}, prev = {};
    (aprovadas || []).forEach(function (a) { quer[a.linha] = true; prev[a.linha] = Number(a.valor); });
    (bkEscolhas || []).forEach(function (b) { if (b.linha) quer[b.linha] = true; });   // a linha SMP → SMP traz os CSVs do B&K
    if (!Object.keys(quer).length) return { ok: false, erro: 'Nenhuma linha marcada.' };
    var linhas = Auto_simular(String(periodo), quer, true), aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
    var csvBK = Auto_extrairCsvBK(linhas);
    var pastas = Auto_pastas(), gravadas = [], puladas = [], arquivos = [];
    linhas.forEach(function (l) {
      var rot = l.operadora + ' ' + l.tipoBrisa + ' → ' + l.tipoRel + ' (linha ' + l.linha + ')';
      if (!prev.hasOwnProperty(l.linha)) return;   // linha só veio pelo B&K: a coluna I dela não foi marcada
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
    // B&K depois da coluna I (o aviso "soma do arquivo × coluna I" já enxerga o valor gravado agora).
    var bkLogs = [];
    if ((bkEscolhas || []).length) {
      try {
        var rb = Api_bkGravarEscolhas(String(periodo), bkEscolhas, bkAceites, csvBK.extras, 'BK-AUTO-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd-HHmmss'));
        gravadas = gravadas.concat(rb.gravadas); puladas = puladas.concat(rb.puladas); bkLogs = rb.logs;
      } catch (e) { puladas.push('Bill & Keep NÃO gravado: ' + e.message); }
    }
    Log_registrar('AUTO_PREENCHER', '', arquivos, [], gravadas.length ? 'GRAVADO' : 'NADA_GRAVADO', periodo + ' · ' + gravadas.concat(puladas.map(function (p) { return 'pulada ' + p; }), bkLogs).join(' | '));
    return { ok: true, gravadas: gravadas, puladas: puladas, arquivosNovos: arquivos, bkLogs: bkLogs };
  } catch (e) {
    Log_registrar('AUTO_PREENCHER', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) lock.releaseLock();
  }
}

// ==============================================================================
// SOLICITAÇÃO DE PAGAMENTO (página Contestações) — e-mail ao setor responsável para abrir o chamado de pagamento.
//
// Pedido do Rodrigo (14/12/2026, esboço v32 aprovado):
//  - Botão em cada "Encontro do grupo" = só aquele grupo (o uso normal; grupos de EC_GRUPOS). Grupo com saldo ≥ 0 não tem o que pagar.
//  - Botão no cabeçalho da operadora = "tudo" = valor LÍQUIDO da operadora (todos os grupos, inclusive os a favor da brisanet),
//    para exceções (Rodrigo, 14/12/2026). Só existe se o líquido for a pagar.
//  - Vencimento digitado; dados bancários num cadastro por operadora (memória para os meses seguintes);
//    anexos escolhidos no computador; destinatários padrão iguais para todas as operadoras (cadastro, editável).
//  - Envia direto pelo Gmail de quem está usando o sistema (sem rascunho). Cada envio vai para a aba de
//    solicitações e para o Log; pedir de novo o mesmo grupo no mesmo mês exige confirmação.
//
// O servidor refaz o encontro de contas a partir do Controle na hora de enviar: valor e tabela não vêm da tela.
// E-mails e dados bancários ficam em abas da planilha do sistema, nunca no código.
// ==============================================================================

var PAG_CAB = ['id', 'data', 'usuario', 'periodo', 'operadora', 'grupos', 'tipos', 'valor', 'vencimento', 'para', 'cc', 'assunto', 'anexos', 'resultado', 'detalhe',
               // acompanhamento (v0.21.0): conversa do Gmail e retorno do chamado de pagamento (CAP-nnnnnn)
               'thread_id', 'chamado', 'chamado_link', 'chamado_valor', 'chamado_data', 'chamado_por', 'respostas', 'ultima_resposta', 'busca_data'];
var PAG_COL = {}; PAG_CAB.forEach(function (n, i) { PAG_COL[n] = i; });
var PAG_RE_CHAMADO = /\bCAP-\d{3,}\b/i;   // código do chamado (Rodrigo, 15/12/2026: sempre "CAP-"); o próprio código é o link
var PAG_BANCO_CAB = ['operadora', 'banco', 'agencia', 'conta', 'cnpj', 'usuario', 'data'];
var PAG_DEST_CAB = ['versao', 'campo', 'nome', 'email', 'usuario', 'data'];

var PAG_TEXTOS_PADRAO = {
  abertura: 'Prezados, boa tarde!\n\nPor gentileza, solicito o pagamento referente ao DETRAF (Documento de Declaração de Tráfego e de Prestação de Serviços) entre a BRISANET e a {OPERADORA}.',
  aposTabela: 'Em anexo, foram enviados o Encontro de Contas e a Nota Fiscal da operadora para pagamento.',
  obs: 'Obs.: Por gentileza, realizar o pagamento sem as nossas notas fiscais, pois o sistema SOVOS rejeitou os documentos e ainda não temos previsão de quando serão emitidos. Ressaltamos que, caso o pagamento não seja realizado, a operadora poderá cobrar juros.\n\nAssim que as notas fiscais forem emitidas, encaminharemos por este e-mail.',
  fecho: 'Por gentileza, informe o ticket de pagamento.'
};

// ---- Regras puras (testadas em tests/pagamento.cjs) -----------------------------------------------------------

function Pag_r2(x) { return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }

/** "Nome <email>, Outro <e@x>, solto@x.com" → [{nome, email}] sem repetir e-mail. Aceita vírgula, ponto e vírgula ou quebra de linha. */
function Pag_lerDestinatarios(texto) {
  var out = [], vistos = {};
  String(texto || '').replace(/\r/g, '').split(/[;\n]|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).forEach(function (parte) {
    var p = parte.replace(/^\s*\d+\.\s*/, '').trim();          // aceita a lista numerada que o Rodrigo colou ("1. Nome <e>")
    if (!p) return;
    var m = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(p), nome, email;
    if (m) { nome = m[1].replace(/^[\s"']+|[\s"']+$/g, ''); email = m[2]; }
    else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p)) { nome = ''; email = p; }
    else return;
    email = email.toLowerCase();
    if (!Pag_emailValido(email) || vistos[email]) return;
    vistos[email] = 1; out.push({ nome: nome || email, email: email });
  });
  return out;
}

function Pag_emailValido(e) { return /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(String(e || '')); }

/**
 * Grupos de uma operadora no encontro de contas do mês.
 * ec = EC_mes(...), linhasMes = EC_porPeriodo(...)[periodo]. Devolve [{chave, r, aPagar, linhas:[{idx, tipoBrisa, tipoParceiro}]}].
 */
function Pag_gruposOperadora(ec, operadora) {
  return (ec.grupos || []).filter(function (g) { return g.operadora === operadora; })
    .map(function (g) { return { chave: g.chave, r: Pag_r2(g.r), aPagar: g.r < -0.004, linhas: g.linhas }; });
}

/**
 * Escolhe os grupos do e-mail. chaves vazio/null = "tudo" da operadora = LÍQUIDO (todos os grupos, a favor e a pagar).
 * Devolve { erros:[], grupos:[...], valor (negativo), foraAFavor:[] (mantido por compatibilidade; sempre vazio no líquido) }.
 */
function Pag_escolher(gruposOp, chaves) {
  var erros = [], escolhidos, fora = [];
  if (!gruposOp.length) return { erros: ['A operadora não tem linhas no Controle neste mês.'], grupos: [], valor: 0, foraAFavor: [] };
  if (!chaves || !chaves.length) {
    escolhidos = gruposOp.slice();
  } else {
    escolhidos = [];
    chaves.forEach(function (k) {
      var g = gruposOp.filter(function (x) { return x.chave === k; })[0];
      if (!g) erros.push('Grupo de encontro não encontrado no Controle: ' + k + '. Atualize a página.');
      else if (!g.aPagar) erros.push('Esse grupo tem saldo a favor da brisanet (' + g.r + '): não há o que pagar.');
      else escolhidos.push(g);
    });
  }
  var valor = Pag_r2(escolhidos.reduce(function (s, g) { return s + g.r; }, 0));
  if (!erros.length && !(valor < -0.004)) erros.push('O saldo líquido da operadora é a favor da brisanet (' + valor + '): não há o que pagar.');
  return { erros: erros, grupos: escolhidos, valor: valor, foraAFavor: fora };
}

/** Lista sem repetição mantendo a ordem. */
function Pag_unicos(lista) { var v = {}, o = []; lista.forEach(function (x) { if (!v[x]) { v[x] = 1; o.push(x); } }); return o; }

/** "[PAGAMENTO] dd/mm/aaaa - DETRAF: BRISANET STFC - SMP X OI STFC - 10/2026" (padrão dos e-mails enviados hoje). */
function Pag_assunto(operadora, linhas, vencBR, periodo) {
  var tb = Pag_unicos(linhas.map(function (l) { return l.tipoBrisa; })), tp = Pag_unicos(linhas.map(function (l) { return l.tipoParceiro; }));
  return '[PAGAMENTO] ' + (vencBR || 'dd/mm/aaaa') + ' - DETRAF: BRISANET ' + tb.join(' - ') + ' X ' + operadora + ' ' + tp.join(' - ') +
    ' - ' + String(periodo).substring(4, 6) + '/' + String(periodo).substring(0, 4);
}

/** Chave de duplicidade: mesmo mês, operadora e grupo já pedido. */
function Pag_jaPedidos(solicitacoes, periodo, operadora, chaves) {
  return (solicitacoes || []).filter(function (s) {
    if (String(s.periodo) !== String(periodo) || s.operadora !== operadora || s.resultado !== 'ENVIADO') return false;
    return String(s.grupos || '').split('|').some(function (k) { return chaves.indexOf(k) !== -1; });
  });
}

function Pag_esc(s) { return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function Pag_par(txt) {
  return String(txt || '').replace(/\r/g, '').split(/\n{2,}/).filter(function (p) { return p.trim(); })
    .map(function (p) { return '<p style="margin:0 0 12px">' + Pag_esc(p).replace(/\n/g, '<br>') + '</p>'; }).join('');
}
function Pag_brl(v) {
  var n = Math.abs(Pag_r2(v)), s = n.toFixed(2).split('.'), i = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < -0.004 ? '-' : '') + 'R$ ' + i + ',' + s[1];
}

/**
 * Tabela no padrão do e-mail atual (cores da aba Controle). linhas = [{owner, tipoBrisa, operadora, tipoParceiro, bk, data, trafego, mes,
 * i, j, k, l, m, n, o, p, q}] na ordem do Controle; o "Encontro de Contas" (soma dos grupos escolhidos) vai mesclado na última coluna.
 */
function Pag_tabelaHtml(linhas, valor) {
  var th = function (t, bg, cor, cs) { return '<th' + (cs ? ' colspan="' + cs + '"' : '') + ' style="background:' + bg + ';color:' + cor + ';padding:4px 9px;border:1px solid #fff;font-weight:bold">' + t + '</th>'; };
  var td = function (t, est) { return '<td style="padding:4px 9px;border-bottom:1px solid #d9d9d9;' + (est || '') + '">' + t + '</td>'; };
  var h = '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:12px;white-space:nowrap;text-align:center">' +
    '<tr>' + th('Operadora', '#0B316D', '#fff', 4) + th('Informação', '#1F4E9E', '#fff', 2) + th('Período', '#BDD7EE', '#000', 2) + th('Detraf', '#000000', '#fff', 2) +
    th('Bill &amp; Keep', '#7A7A7A', '#fff', 2) + th('Contestação', '#F1C232', '#000', 4) + th('Encontro de Contas', '#38761D', '#fff', 2) + '</tr><tr>';
  [['Owner', '#DDEBF7'], ['Tipo', '#DDEBF7'], ['Relacionada', '#DDEBF7'], ['Tipo', '#DDEBF7'], ['B&amp;K', '#DDEBF7'], ['Data', '#DDEBF7'], ['Tráfego', '#DDEBF7'], ['Mês', '#DDEBF7'],
   ['Brisanet', '#A6A6A6'], ['Relacionada', '#A6A6A6'], ['Brisanet', '#D9D9D9'], ['Relacionada', '#D9D9D9'], ['Brisanet', '#FFF2CC'], ['Retenção', '#FFF2CC'],
   ['Relacionada', '#FFF2CC'], ['Retenção', '#FFF2CC'], ['Total', '#D9EAD3'], ['Encontro de Contas', '#D9EAD3']]
    .forEach(function (x) { h += th(x[0], x[1], '#000'); });
  h += '</tr>';
  var lar = 'background:#F4801F;color:#fff;font-weight:bold', ver = 'background:#6AA84F;color:#fff;font-weight:bold', r = 'text-align:right;';
  linhas.forEach(function (l, i) {
    h += '<tr>' + td(Pag_esc(l.owner || 'BRISANET'), lar) + td(Pag_esc(l.tipoBrisa), lar) + td(Pag_esc(l.operadora), ver) + td(Pag_esc(l.tipoParceiro), ver) +
      td(Pag_esc(l.bk || '-')) + td(Pag_esc(l.data), 'font-weight:bold') + td(Pag_esc(l.trafego), 'background:#DDEBF7') + td(Pag_esc(l.mes), 'background:#DDEBF7') +
      td(Pag_brl(l.i), r + 'background:#F3F3F3') + td(Pag_brl(l.j), r + 'background:#F3F3F3') + td(Pag_brl(l.k), r + 'background:#F3F3F3') + td(Pag_brl(l.l), r + 'background:#F3F3F3') +
      td(Pag_brl(l.m), r + 'background:#FFF8E1') + td(Pag_esc(l.n || 'Não'), 'background:#FFF8E1') + td(Pag_brl(l.o), r + 'background:#FFF8E1') + td(Pag_esc(l.p || 'Não'), 'background:#FFF8E1') +
      td(Pag_brl(l.q), r + 'background:#EEF6EA') +
      (i === 0 ? '<td rowspan="' + linhas.length + '" style="padding:4px 12px;background:#F4CCCC;font-weight:bold;border-bottom:1px solid #d9d9d9">' + Pag_brl(valor) + '</td>' : '') + '</tr>';
  });
  return h + '</table>';
}

/** Corpo do e-mail (HTML) a partir dos textos editados na tela e dos dados recalculados no servidor. */
function Pag_corpoHtml(d) {
  var b = d.banco || {};
  var lin = function (r, v) { return '<tr><td style="padding:1px 14px 1px 0;color:#666">' + r + '</td><td style="padding:1px 0"><b>' + Pag_esc(v) + '</b></td></tr>'; };
  var banco = '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 12px;background:#FAFAF9;border-left:3px solid #D9D9D9;font-family:Arial,sans-serif;font-size:13px"><tr><td style="padding:10px 14px">' +
    '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td colspan="2" style="padding:0 0 2px"><b>Dado Bancário</b></td></tr>' +
    lin('Banco', b.banco) + lin('Ag.', b.agencia) + lin('Conta corrente', b.conta) + lin('CNPJ', b.cnpj) + '</table></td></tr></table>';
  return '<div style="font-family:Arial,sans-serif;font-size:13px;color:#222">' +
    Pag_par(d.textos.abertura) +
    // quadro de resumo (esboço v33, 15/12/2026) em tabela, que é o que os clientes de e-mail respeitam
    '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 14px;background:#FAFAF9;border:1px solid #E4E4E2;font-family:Arial,sans-serif"><tr>' +
    '<td style="padding:10px 24px 10px 14px;font-size:12px;color:#666">Valor do depósito<br><b style="font-size:15px;color:#111">' + Pag_brl(Math.abs(d.valor)) + '</b></td>' +
    '<td style="padding:10px 14px 10px 0;font-size:12px;color:#666">Data de vencimento<br><b style="font-size:15px;color:#111">' + Pag_esc(d.vencBR) + '</b></td></tr></table>' +
    Pag_tabelaHtml(d.linhas, d.valor) + '<div style="height:10px"></div>' +
    Pag_par(d.textos.aposTabela) + (d.comObs ? '<div style="background:#FFF8E1;border-left:3px solid #F1C232;padding:8px 12px;margin:0 0 12px">' + Pag_par(d.textos.obs) + '</div>' : '') + banco + Pag_par(d.textos.fecho) + '</div>';   // assinatura = a do Gmail de quem envia (Rodrigo, 14/12)
}

/** Versão em texto simples (clientes de e-mail sem HTML). */
function Pag_corpoTexto(d) {
  var b = d.banco || {};
  return [d.textos.abertura, 'Valor do depósito: ' + Pag_brl(Math.abs(d.valor)) + '\nData de vencimento: ' + d.vencBR,
    d.linhas.map(function (l) { return l.tipoBrisa + ' x ' + l.operadora + ' ' + l.tipoParceiro + ': ' + Pag_brl(l.q); }).join('\n') + '\nEncontro de Contas: ' + Pag_brl(d.valor),
    d.textos.aposTabela, d.comObs ? d.textos.obs : '', 'Dado Bancário:\nBanco: ' + (b.banco || '') + '\nAg.: ' + (b.agencia || '') + '\nConta corrente: ' + (b.conta || '') + '\nCNPJ: ' + (b.cnpj || ''),
    d.textos.fecho].filter(Boolean).join('\n\n');
}

/** "2026-12-07" → "07/12/2026" (data digitada na tela, sem fuso). */
function Pag_dataBR(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }

/** Parte nova de uma resposta (sem o histórico citado: Gmail "gmail_quote", Outlook "divRplyFwdMsg"/"From:", blockquote). */
function Pag_semCitacao(html) {
  var h = String(html || ''), cortes = [/<div[^>]*class="?[^">]*gmail_quote/i, /<blockquote/i, /<div[^>]*id="?divRplyFwdMsg/i, /<hr[^>]*>\s*(<[^>]+>\s*)*(<b>)?\s*(De|From):/i, /(^|\n)\s*Em .{5,120} escreveu:/i];
  cortes.forEach(function (re) { var m = re.exec(h); if (m && m.index > 0) h = h.substring(0, m.index); });
  return h;
}
/** HTML → texto corrido (para valor e resumo). */
function Pag_texto(html) {
  return String(html || '').replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|td)>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}
/**
 * Chamado numa resposta (formato do print de 14/12/2026: tabela "R$ 169,09 | CAP-183218", com o código como link).
 * Devolve { codigo, link, valor (número ou null) } ou null quando a resposta não traz CAP- (ex.: pedido de correção).
 */
function Pag_extrairChamado(html) {
  var h = Pag_semCitacao(html), t = Pag_texto(h), m = PAG_RE_CHAMADO.exec(t);
  if (!m) return null;
  var codigo = m[0].toUpperCase(), link = '';
  var re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, a;
  while ((a = re.exec(h))) { if (Pag_texto(a[2]).toUpperCase().indexOf(codigo) !== -1 || a[1].toUpperCase().indexOf(codigo) !== -1) { link = a[1].replace(/&amp;/g, '&'); break; } }
  var v = /R\$\s*(-?[\d.]+,\d{2})/.exec(t), valor = null;
  if (v) valor = Number(v[1].replace(/\./g, '').replace(',', '.'));
  return { codigo: codigo, link: link, valor: valor };
}
/** Resumo de uma resposta para a coluna "Última resposta" (sem histórico citado e sem assinatura longa). */
function Pag_resumoResposta(html, max) {
  var t = Pag_texto(Pag_semCitacao(html));
  max = max || 220;
  return t.length > max ? t.substring(0, max - 1) + '…' : t;
}
/**
 * Junta as respostas de uma conversa (já sem o 1º e-mail, o nosso). msgs = [{ de, data:'dd/MM/yyyy HH:mm', html }] em ordem.
 * O chamado é o último CAP- encontrado (uma correção pode gerar outro). Devolve { chamado|null, respostas, ultima }.
 */
function Pag_analisarRespostas(msgs) {
  var cham = null, ultima = '';
  (msgs || []).forEach(function (m) {
    var c = Pag_extrairChamado(m.html);
    if (c) { c.data = m.data; c.por = m.de; cham = c; }
    var r = Pag_resumoResposta(m.html);
    ultima = (m.de ? m.de + ' · ' : '') + m.data + (r ? ': ' + r : '');
  });
  return { chamado: cham, respostas: (msgs || []).length, ultima: ultima };
}

// ---- Leitura e gravação (planilha do sistema) ------------------------------------------------------------------

/** Aba de solicitações com o cabeçalho completo (abas criadas antes da v0.21.0 ganham as colunas novas no fim). */
function Pag_abaSolicitacoes() {
  var aba = Persist_aba(Config_obter('ABA_PAG_SOLICITACOES'), PAG_CAB);
  var n = aba.getLastColumn();
  if (n < PAG_CAB.length) {
    if (aba.getMaxColumns() < PAG_CAB.length) aba.insertColumnsAfter(aba.getMaxColumns(), PAG_CAB.length - aba.getMaxColumns());
    aba.getRange(1, n + 1, 1, PAG_CAB.length - n).setValues([PAG_CAB.slice(n)]).setFontWeight('bold').setBackground('#FF5022').setFontColor('#FFFFFF');
  }
  return aba;
}

function Pag_lerSolicitacoes() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_PAG_SOLICITACOES'));
  if (!aba || aba.getLastRow() < 2) return [];
  var ncol = Math.min(PAG_CAB.length, aba.getMaxColumns());
  return aba.getRange(2, 1, aba.getLastRow() - 1, ncol).getValues().map(function (r, idx) {
    // Nenhuma data pode voltar como Date: o google.script.run entrega null para a tela inteira se a resposta tiver um Date
    // (bug v0.19.3: o Sheets converteu o vencimento "07/12/2026" em data e os botões pararam de abrir).
    var o = {}; PAG_CAB.forEach(function (c, i) {
      var v = r[i];
      o[c] = v instanceof Date ? Utilities.formatDate(v, 'America/Sao_Paulo', c === 'data' || c === 'chamado_data' || c === 'busca_data' ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy') : (typeof v === 'number' ? v : String(v === null || v === undefined ? '' : v));
    });
    o.linha = idx + 2;
    return o;
  });
}

/** Último cadastro de cada operadora (as linhas antigas ficam como histórico). */
function Pag_lerBancos() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_PAG_BANCOS')), out = {};
  if (!aba || aba.getLastRow() < 2) return out;
  aba.getRange(2, 1, aba.getLastRow() - 1, PAG_BANCO_CAB.length).getValues().forEach(function (r) {
    var op = Controle_norm(r[0]); if (!op) return;
    out[op] = { banco: String(r[1] || ''), agencia: String(r[2] || ''), conta: String(r[3] || ''), cnpj: String(r[4] || ''), usuario: String(r[5] || ''),
                data: r[6] instanceof Date ? Utilities.formatDate(r[6], 'America/Sao_Paulo', 'dd/MM/yyyy') : String(r[6] || '') };
  });
  return out;
}

/** Destinatários padrão = última versão salva. */
function Pag_lerDestinatariosPadrao() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_PAG_DESTINATARIOS'));
  if (!aba || aba.getLastRow() < 2) return { para: [], cc: [], versao: '' };
  var v = aba.getRange(2, 1, aba.getLastRow() - 1, PAG_DEST_CAB.length).getValues(), ult = '';
  v.forEach(function (r) { if (String(r[0]) > ult) ult = String(r[0]); });
  var out = { para: [], cc: [], versao: ult };
  v.forEach(function (r) { if (String(r[0]) === ult && r[3]) (Controle_norm(r[1]) === 'CC' ? out.cc : out.para).push({ nome: String(r[2] || r[3]), email: String(r[3]) }); });
  return out;
}

/** Linhas do e-mail a partir das linhas do Controle dos grupos escolhidos (ordem da planilha). */
function Pag_linhasEmail(linhasMes, ec, grupos, periodo) {
  var idx = {}; grupos.forEach(function (g) { g.linhas.forEach(function (i) { idx[i] = 1; }); });
  var calc = {}; ec.linhas.forEach(function (l) { calc[l.idx] = l; });
  return linhasMes.filter(function (x) { return idx[x.idx]; }).map(function (x) {
    var r = x.v, c = calc[x.idx], f = r[5];
    return { owner: String(r[0] || 'BRISANET'), tipoBrisa: x.tipoBrisa, operadora: x.operadora, tipoParceiro: x.tipoParceiro, bk: String(r[4] || '-'),
      data: f instanceof Date ? Utilities.formatDate(f, 'America/Sao_Paulo', 'dd/MM/yyyy') : String(f || ''),
      trafego: String(periodo), mes: Persist_nomeMes(periodo),
      i: EC_num(r[8]), j: EC_num(r[9]), k: EC_num(r[10]), l: EC_num(r[11]), m: c.m, n: c.n || 'Não', o: c.o, p: c.p || 'Não', q: c.q };
  });
}

/** Encontro do mês lido do Controle (mesma conta da página). */
function Pag_encontro(periodo) {
  var d = Contest_lerControle(), porPer = EC_porPeriodo(d.v, CTRL_PRIM), linhasMes = porPer[periodo] || [];
  return { linhasMes: linhasMes, ec: EC_mes(linhasMes, JSON.parse(Config_obter('EC_GRUPOS'))) };
}

// ---- API (chamadas pela tela) ------------------------------------------------------------------------------------

/** Dados do modal e dos selos: destinatários padrão, cadastro bancário, solicitações do mês e textos padrão. Só lê. */
function api_pagamentoDados(periodo) {
  try {
    var email = Api_exigirAutorizado();
    var sol = Pag_lerSolicitacoes().filter(function (s) { return s.periodo === String(periodo || ''); });
    var t = {}; Object.keys(PAG_TEXTOS_PADRAO).forEach(function (k) { t[k] = PAG_TEXTOS_PADRAO[k]; });
    return { ok: true, destinatarios: Pag_lerDestinatariosPadrao(), bancos: Pag_lerBancos(), solicitacoes: sol, textos: t,
             limiteMb: Number(Config_obter('PAG_LIMITE_ANEXOS_MB')) || 20 };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Salva uma nova versão da lista padrão de destinatários (a anterior fica como histórico). */
function api_pagamentoSalvarDestinatarios(para, cc) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado();
    var lp = (para || []).filter(function (x) { return Pag_emailValido(x.email); }), lc = (cc || []).filter(function (x) { return Pag_emailValido(x.email); });
    if (!lp.length) return { ok: false, erro: 'A lista padrão precisa de pelo menos um destinatário no Para.' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var aba = Persist_aba(Config_obter('ABA_PAG_DESTINATARIOS'), PAG_DEST_CAB), agora = new Date();
    var versao = Utilities.formatDate(agora, 'America/Sao_Paulo', 'yyyyMMdd-HHmmss');
    var linhas = lp.map(function (x) { return [versao, 'PARA', x.nome || x.email, String(x.email).toLowerCase(), email, agora]; })
      .concat(lc.map(function (x) { return [versao, 'CC', x.nome || x.email, String(x.email).toLowerCase(), email, agora]; }));
    aba.getRange(aba.getLastRow() + 1, 1, linhas.length, PAG_DEST_CAB.length).setValues(linhas);
    Log_registrar('PAGAMENTO_DESTINATARIOS', versao, [], [], 'GRAVADO', lp.length + ' no Para, ' + lc.length + ' no Cc');
    return { ok: true, destinatarios: Pag_lerDestinatariosPadrao() };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

/**
 * Envia o e-mail de solicitação de pagamento.
 * p = { periodo, operadora, chaves:[] (vazio = tudo a pagar), vencimento:'aaaa-mm-dd', para:[{nome,email}], cc:[...], assunto,
 *       textos:{abertura, aposTabela, obs, fecho}, comObs, banco:{banco, agencia, conta, cnpj}, salvarBanco,
 *       anexos:[{nome, tipo, base64}], confirmarDuplicado }
 * Duplicidade sem confirmação devolve { ok:false, duplicado:[...] } sem enviar.
 */
function api_pagamentoEnviar(p) {
  var lock = LockService.getScriptLock(), temLock = false, id = '', base = {};
  try {
    var email = Api_exigirAutorizado();
    p = p || {};
    var periodo = String(p.periodo || ''), op = Controle_norm(p.operadora);
    base = { periodo: periodo, operadora: op };
    if (!/^\d{6}$/.test(periodo) || !op) return { ok: false, erro: 'Mês ou operadora inválidos.' };
    var vencBR = Pag_dataBR(p.vencimento);
    if (!vencBR) return { ok: false, erro: 'Informe a data de vencimento.' };
    var para = (p.para || []).filter(function (x) { return x && Pag_emailValido(x.email); }), cc = (p.cc || []).filter(function (x) { return x && Pag_emailValido(x.email); });
    if (!para.length) return { ok: false, erro: 'Inclua pelo menos um destinatário no Para.' };
    var invalidos = (p.para || []).concat(p.cc || []).filter(function (x) { return !x || !Pag_emailValido(x.email); });
    if (invalidos.length) return { ok: false, erro: 'E-mail inválido: ' + invalidos.map(function (x) { return x ? x.email : '?'; }).join(', ') };
    var b = p.banco || {};
    if (!String(b.banco || '').trim() || !String(b.conta || '').trim() || !String(b.cnpj || '').trim()) return { ok: false, erro: 'Preencha os dados bancários (banco, conta e CNPJ).' };
    var limite = (Number(Config_obter('PAG_LIMITE_ANEXOS_MB')) || 20) * 1024 * 1024;
    var blobs = (p.anexos || []).map(function (a) { return Utilities.newBlob(Utilities.base64Decode(a.base64), a.tipo || 'application/octet-stream', a.nome); });
    var bytes = blobs.reduce(function (s, x) { return s + x.getBytes().length; }, 0);
    if (bytes > limite) return { ok: false, erro: 'Anexos somam ' + (bytes / 1048576).toFixed(1) + ' MB; o limite é ' + (limite / 1048576) + ' MB.' };

    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    // Recalcula tudo a partir do Controle (não confia no valor que a tela mostrou).
    var enc = Pag_encontro(periodo), esc = Pag_escolher(Pag_gruposOperadora(enc.ec, op), p.chaves || []);
    if (esc.erros.length) return { ok: false, erro: esc.erros.join(' ') };
    var chaves = esc.grupos.map(function (g) { return g.chave; });
    var dup = Pag_jaPedidos(Pag_lerSolicitacoes(), periodo, op, chaves);
    if (dup.length && !p.confirmarDuplicado) return { ok: false, duplicado: dup.map(function (s) { return { data: s.data, usuario: s.usuario, valor: s.valor, tipos: s.tipos }; }) };
    if (p.valorTela !== undefined && Math.abs(Pag_r2(Number(p.valorTela)) - esc.valor) >= 0.005)
      return { ok: false, erro: 'O valor mudou no Controle desde que a página foi aberta (tela ' + Pag_brl(p.valorTela) + ', agora ' + Pag_brl(esc.valor) + '). Atualize e confira.' };

    var linhas = Pag_linhasEmail(enc.linhasMes, enc.ec, esc.grupos, periodo);
    var t = p.textos || {}, textos = {};
    Object.keys(PAG_TEXTOS_PADRAO).forEach(function (k) { textos[k] = String(t[k] !== undefined ? t[k] : (PAG_TEXTOS_PADRAO[k] || '')).replace(/\{OPERADORA\}/g, op); });
    var banco = { banco: String(b.banco).trim(), agencia: String(b.agencia || '').trim(), conta: String(b.conta).trim(), cnpj: String(b.cnpj).trim() };
    var d = { textos: textos, comObs: !!p.comObs, valor: esc.valor, vencBR: vencBR, linhas: linhas, banco: banco };
    var assunto = String(p.assunto || '').trim() || Pag_assunto(op, linhas, vencBR, periodo);
    var fmt = function (l) { return l.map(function (x) { return x.nome && x.nome !== x.email ? '"' + x.nome.replace(/"/g, '') + '" <' + x.email + '>' : x.email; }).join(','); };
    var opcoes = { htmlBody: Pag_corpoHtml(d) };
    if (cc.length) opcoes.cc = fmt(cc);
    if (blobs.length) opcoes.attachments = blobs;
    id = 'PAG-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd-HHmmss');
    var tipos = linhas.map(function (l) { return l.tipoBrisa + '×' + l.tipoParceiro; }).join(' + ');

    GmailApp.sendEmail(fmt(para), assunto, Pag_corpoTexto(d), opcoes);
    var threadId = '';
    try { threadId = Pag_acharConversa(assunto, ''); } catch (eT) { /* a busca de respostas tenta de novo depois */ }

    // Depois do envio: registro e cadastro bancário (só se mudou). Falha aqui não desfaz o envio, só avisa.
    var avisos = [];
    try {
      var aba = Pag_abaSolicitacoes();
      aba.appendRow([id, new Date(), email, "'" + periodo, op, chaves.join('|'), tipos, esc.valor, "'" + vencBR, para.map(function (x) { return x.email; }).join(', '),
        cc.map(function (x) { return x.email; }).join(', '), assunto, blobs.map(function (x) { return x.getName(); }).join(' | '), 'ENVIADO', dup.length ? 'reenvio confirmado' : '',
        threadId, '', '', '', '', '', 0, '', '']);
    } catch (e1) { avisos.push('E-mail enviado, mas não consegui registrar na aba de solicitações: ' + e1.message); }
    if (p.salvarBanco) {
      try {
        var ant = Pag_lerBancos()[op] || {};
        if (ant.banco !== banco.banco || ant.agencia !== banco.agencia || ant.conta !== banco.conta || ant.cnpj !== banco.cnpj)
          Persist_aba(Config_obter('ABA_PAG_BANCOS'), PAG_BANCO_CAB).appendRow([op, banco.banco, "'" + banco.agencia, "'" + banco.conta, banco.cnpj, email, new Date()]);
      } catch (e2) { avisos.push('E-mail enviado, mas o cadastro bancário não foi salvo: ' + e2.message); }
    }
    Log_registrar('PAGAMENTO_SOLICITADO', id, blobs.map(function (x) { return x.getName(); }), [], 'ENVIADO',
      periodo + ' ' + op + ' (' + tipos + ') ' + Pag_brl(esc.valor) + ' · venc. ' + vencBR + ' · para ' + para.length + ', cc ' + cc.length + (dup.length ? ' · REENVIO confirmado' : ''));
    return { ok: true, id: id, valor: esc.valor, assunto: assunto, avisos: avisos };
  } catch (e) {
    Log_registrar('PAGAMENTO_SOLICITADO', id, [], [], 'ERRO', (base.periodo || '') + ' ' + (base.operadora || '') + ': ' + e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

// ---- Acompanhamento: respostas com o chamado (v0.21.0, esboço v34) ----------------------------------------------

/**
 * Conversa do e-mail enviado: pelo id guardado ou, sem ele (envios antigos ou Gmail ainda indexando), pelo assunto exato
 * nos enviados. Só enxerga a caixa de quem usa o sistema (quem enviou ou está na conversa).
 */
function Pag_acharConversa(assunto, threadId) {
  if (threadId) { try { var t = GmailApp.getThreadById(threadId); if (t) return t.getId(); } catch (e) { /* id antigo: procura pelo assunto */ } }
  if (!assunto) return '';
  var q = 'in:sent subject:"' + String(assunto).replace(/"/g, '') + '"', ts = GmailApp.search(q, 0, 10);
  for (var i = 0; i < ts.length; i++) {
    var ms = ts[i].getMessages();
    if (ms.length && String(ms[0].getSubject()).trim() === String(assunto).trim()) return ts[i].getId();
  }
  return '';
}

/**
 * Lê as respostas das conversas das solicitações dadas (com .linha) e grava thread_id..busca_data na aba Pagamentos,
 * uma linha por solicitação. Usado pela página Contestações (v0.21.0) e pela página Pagamentos (v0.22.0).
 * Devolve { semAcesso, novos, agora }.
 */
function Pag_atualizarRespostas(sol) {
  var aba = Pag_abaSolicitacoes(), agora = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'), semAcesso = 0, novos = 0, fmt = function (d) { return Utilities.formatDate(d, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'); };
  sol.forEach(function (s) {
    var tid = Pag_acharConversa(s.assunto, s.thread_id);
    if (!tid) { semAcesso++; return; }
    var ms = GmailApp.getThreadById(tid).getMessages().slice(1).map(function (m) {
      var de = String(m.getFrom() || ''), nome = (/^\s*"?([^"<]+?)"?\s*</.exec(de) || [])[1] || de;
      return { de: nome.trim(), data: fmt(m.getDate()), html: m.getBody() };
    });
    var a = Pag_analisarRespostas(ms), c = a.chamado || {};
    var novo = [tid, c.codigo || '', c.link || '', c.valor === null || c.valor === undefined ? '' : c.valor, c.data ? "'" + c.data : '', c.por || '', a.respostas, a.ultima, "'" + agora];
    if (c.codigo && c.codigo !== s.chamado) novos++;
    aba.getRange(s.linha, PAG_COL.thread_id + 1, 1, novo.length).setValues([novo]);
  });
  SpreadsheetApp.flush();
  return { semAcesso: semAcesso, novos: novos, agora: agora };
}

/**
 * Lê as respostas das conversas dos pagamentos do mês e grava chamado / última resposta na aba (uma linha por vez,
 * só as que mudaram). Nada no Controle. Devolve as solicitações atualizadas do mês.
 */
function api_pagamentoRespostas(periodo) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado();
    periodo = String(periodo || '');
    if (!/^\d{6}$/.test(periodo)) return { ok: false, erro: 'Mês inválido.' };
    var sol = Pag_lerSolicitacoes().filter(function (s) { return s.periodo === periodo && s.resultado === 'ENVIADO'; });
    if (!sol.length) return { ok: true, solicitacoes: [], semAcesso: 0 };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var a = Pag_atualizarRespostas(sol);
    if (a.novos) Log_registrar('PAGAMENTO_CHAMADO', '', [], [], 'GRAVADO', periodo + ': ' + a.novos + ' chamado(s) novo(s) lido(s) das respostas');
    var semAcesso = a.semAcesso, agora = a.agora;
    return { ok: true, solicitacoes: Pag_lerSolicitacoes().filter(function (s) { return s.periodo === periodo; }), semAcesso: semAcesso, busca: agora };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

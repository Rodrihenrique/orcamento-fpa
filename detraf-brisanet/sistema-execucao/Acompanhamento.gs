// ==============================================================================
// PÁGINA PAGAMENTOS (v0.22.0, esboço v35) — acompanhamento do que a brisanet paga e do que as operadoras devem pagar.
//
// Pedido do Rodrigo (15/12/2026):
//  - Página exclusiva com duas abas: "A pagar" (solicitações recentes com etapas + histórico) e "A receber"
//    (encontros a favor da brisanet ainda não pagos pela operadora + histórico). Histórico a partir de 05/2026.
//  - Dias em aberto contam do dia de abertura do chamado (CAP no a pagar, FAT no a receber).
//  - Chamados FAT: MESMAS regras do automacao-planilha/NF_Ticket.gs (assunto "FAT-…", status pelo texto da conversa),
//    com as correções: FAT na coluna W (com link) e status na X; só a aba do Controle; só e-mails a partir do mês
//    mais antigo em aberto; FAT já preenchido nunca é trocado por outro; status só avança.
//  - Chamados CAP: o código vem da resposta ao e-mail de pagamento (Pagamento.gs, v0.21.0) ou da coluna AC. A conversa
//    do chamado (assunto com o CAP) traz "Organizado para pagamento no dia dd/mm/aaaa." Não há aviso de pago: pagam na data.
//    Etapas: Pedido enviado → Chamado aberto → Programado → Pago (quando a data chega, "pela programação").
//  - Grava no Controle (FAT, status do FAT, CAP, data e status do pagamento) só depois da prévia confirmada pelo usuário (lock + Log). Leitura de e-mail
//    alimenta a aba "Chamados" da planilha do sistema (datas de abertura e programação; é só cache do Gmail).
//
// "Recebido" no a receber = coluna AB = FINALIZADO (leitura adotada em 15/12/2026, a confirmar com o Rodrigo).
// Colunas U em diante vêm de CTRL_COLS_ACOMP (Config). Layout da original (15/12/2026, Rodrigo apagou a coluna Y extra da TESTE):
//   U NF brisanet · V Data · W Nº Jira (FAT) · X Status · Y NF relacionada · Z Status do E.C. · AA Status do pagamento ·
//   AB Nº Jira (CAP ou "Baixa Manual") · AC Data · AD Observações. O cabeçalho (linha 2) é conferido antes de ler/gravar.
// Nomes internos (legado da v0.22.0): u, w, x = NF/FAT/status; z = NF relacionada; aa = E.C.; ab = status do pagamento;
//   ac = CAP; ad = data do pagamento; ae = observação. Nas mudanças, col = FAT | FAT_ST | CAP | PAG_DATA | PAG_ST.
// ==============================================================================

var ACP_CAMPOS = ['NF_BRISA', 'FAT', 'FAT_ST', 'NF_REL', 'EC_ST', 'PAG_ST', 'CAP', 'PAG_DATA', 'OBS'];
// Texto esperado na linha 2 de cada coluna (conferência de layout; sem acento e maiúsculas).
var ACP_CAB_ESPERADO = { FAT: 'N° JIRA', FAT_ST: 'STATUS', NF_REL: 'RELACIONADA', EC_ST: 'STATUS', PAG_ST: 'STATUS', CAP: 'N° JIRA', PAG_DATA: 'DATA', OBS: 'OBSERVACOES' };
/** Letra → índice 0-based ('A' = 0, 'AB' = 27). */
function Acp_colIdx(letra) { var n = 0; String(letra).toUpperCase().split('').forEach(function (c) { n = n * 26 + (c.charCodeAt(0) - 64); }); return n - 1; }
/** Índices 0-based das colunas do acompanhamento, pela Config. Campos internos: U/W/X/Z/AA/AB/AC/AD/AE (nomes legados). */
function Acp_cols() {
  var c = JSON.parse(Config_obter('CTRL_COLS_ACOMP')), o = {};
  ACP_CAMPOS.forEach(function (k) { if (!c[k]) throw new Error('CTRL_COLS_ACOMP sem a coluna ' + k + '.'); o[k] = Acp_colIdx(c[k]); });
  return { U: o.NF_BRISA, W: o.FAT, X: o.FAT_ST, Z: o.NF_REL, AA: o.EC_ST, AB: o.PAG_ST, AC: o.CAP, AD: o.PAG_DATA, AE: o.OBS, porCampo: o, letras: c,
           n: Math.max.apply(null, ACP_CAMPOS.map(function (k) { return o[k]; })) + 1 };
}
var ACP_COL = Acp_cols();
var ACP_CAB_CHAMADOS = ['ticket', 'tipo', 'thread_id', 'assunto', 'abertura', 'status', 'programado', 'ultima_msg', 'mensagens', 'atualizado'];
var ACP_RANK_FAT = { 'ATENTOS': 1, 'PENDENTE': 2, 'EM ANDAMENTO': 2, 'SOLICITACAO CONCLUIDA': 3 };
var ACP_RE_PROG = /organizado\s+para\s+pagamento\s+(?:no\s+dia|em|para)\s+(\d{2}\/\d{2}\/\d{4})/gi;
var ACP_LIMITE_MS = 270000;                                                         // 4,5 min: para antes do limite de 6 min

function Acp_txt(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function Acp_vazio(v) { var t = Acp_txt(v); return t === '' || t === '-' || t === '--'; }
/** 'dd/mm/aaaa' (ou Date) → 'aaaa-mm-dd'; '' se não for data. */
function Acp_iso(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Sao_Paulo', 'yyyy-MM-dd');
  var m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(Acp_txt(v));
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(Acp_txt(v));
  return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
}
function Acp_br(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
function Acp_dias(isoIni, isoFim) {
  if (!isoIni || !isoFim) return null;
  var a = isoIni.split('-').map(Number), b = isoFim.split('-').map(Number);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}
/** Primeiro dia do mês AAAAMM → 'aaaa/mm/01' (formato do after: do Gmail). */
function Acp_inicioMes(p) { return String(p).substring(0, 4) + '/' + String(p).substring(4, 6) + '/01'; }

// ---- Regras do NF_Ticket.gs (portadas; mesmas palavras-chave) --------------------------------------------------

/** NF_Ticket.eAssuntoValidoFAT: tem "FAT-" + palavra de faturamento e não é cancelamento/solicitação/sinistro/suporte. */
function Acp_assuntoValidoFAT(assunto) {
  var t = String(assunto || '').toUpperCase();
  var sinal = t.indexOf('FAT-') !== -1 && ['DETRAF', 'DEROAM', 'BROKER', 'NF', 'MOVEL', 'MÓVEL', 'SMP', 'STFC'].some(function (k) { return t.indexOf(k) !== -1; });
  var lixo = ['CANCELAMENTO', 'SOLICITAÇÃO', 'SOLICITACAO', 'SINISTRO', 'SUPORTE'].some(function (k) { return t.indexOf(k) !== -1; });
  return sinal && !lixo;
}

/** NF_Ticket.extrairParametrosExatos: FAT, mês (nome + ano → AAAAMM), operadora e serviços pelo assunto. */
function Acp_paramsFAT(assunto) {
  var t = String(assunto || '').toUpperCase().replace(/\s+/g, ' ').replace(/_/g, ' ').replace(/\./g, '').trim();
  var mt = /FAT-\d+/i.exec(t), ticket = mt ? mt[0].toUpperCase() : '';
  var meses = { 'JANEIRO': '01', 'FEVEREIRO': '02', 'MARCO': '03', 'MARÇO': '03', 'ABRIL': '04', 'MAIO': '05', 'JUNHO': '06', 'JULHO': '07',
                'AGOSTO': '08', 'SETEMBRO': '09', 'OUTUBRO': '10', 'NOVEMBRO': '11', 'DEZEMBRO': '12' }, mesCod = '';
  Object.keys(meses).some(function (m) {
    if (t.indexOf(m) === -1) return false;
    var a = /20\d{2}/.exec(t); if (a) { mesCod = a[0] + meses[m]; return true; } return false;
  });
  var broker = t.indexOf('BROKER') !== -1, op = '';
  if (broker) op = t.indexOf('SINCH') !== -1 ? 'SINCH' : t.indexOf('INFOBIP') !== -1 ? 'INFOBIP' : t.indexOf('ZENVIA') !== -1 ? 'ZENVIA' : '';
  else if (t.indexOf('SURF') !== -1) op = 'SURF';
  else if (t.indexOf('VIVO') !== -1 || t.indexOf('TELEFONICA') !== -1) op = 'VIVO';
  else if (t.indexOf('CLARO') !== -1 || t.indexOf('EMBRATEL') !== -1) op = 'CLARO';
  else if (t.indexOf('TIM') !== -1) op = 'TIM';
  else if (t.indexOf('OI') !== -1) op = 'OI';
  var sb = '';
  if (t.indexOf('BRISANET STFC') !== -1 || t.indexOf('BRISANET FIXA') !== -1) sb = 'STFC';
  else if (t.indexOf('BRISANET SMP') !== -1 || t.indexOf('BRISANET MOVEL') !== -1 || t.indexOf('BRISANET MÓVEL') !== -1) sb = 'SMP';
  else if (t.indexOf('BRISANET ROAMING') !== -1) sb = 'ROAMING';
  var trecho = op && t.indexOf(op) !== -1 ? t.substring(t.indexOf(op)) : t, sr = '';
  if (/STFC|FIXA|ITX/.test(trecho)) sr = 'STFC';
  else if (/SMP|MOVEL|MÓVEL/.test(trecho)) sr = 'SMP';
  else if (trecho.indexOf('SMS') !== -1 || broker) sr = 'SMS';
  else if (t.indexOf('STFC') !== -1) sr = 'STFC';
  else if (t.indexOf('SMP') !== -1) sr = 'SMP';
  return { ticket: ticket, mesCod: mesCod, operadora: op, servicoBrisa: sb, servicoRel: sr, broker: broker };
}

/** NF_Ticket.extrairUltimoStatusCorpo: status de uma mensagem (null se não tem). */
function Acp_statusFAT(texto) {
  var t = String(texto || '').replace(/\s+/g, ' ');
  if (/Solicitação concluída|Concluído|CLOSED|RESOLVED/i.test(t)) return 'SOLICITAÇÃO CONCLUÍDA';
  if (/Em andamento|IN PROGRESS/i.test(t)) return 'EM ANDAMENTO';
  if (/Pendente|PENDING/i.test(t)) return 'PENDENTE';
  if (/Atentos|recebemos o seu pedido/i.test(t)) return 'ATENTOS';
  return null;
}
/** Status da conversa = o último encontrado, de mensagem em mensagem; sem nenhum, "ATENTOS" (como no script). */
function Acp_statusConversaFAT(textos) {
  var st = 'ATENTOS';
  (textos || []).forEach(function (x) { var s = Acp_statusFAT(x); if (s) st = s; });
  return st;
}

/** NF_Ticket.checarServicoRelacionado. */
function Acp_relOk(relPlanilha, relEmail) {
  if (relEmail === '') return true;
  if (relPlanilha === relEmail || relPlanilha.indexOf(relEmail) !== -1) return true;
  return relPlanilha === 'SMP/STFC' && (relEmail === 'SMP' || relEmail === 'STFC');
}
function Acp_linhaBateFAT(l, f) {
  var op = l.operadora, sb = l.tipoBrisa;
  var opOk = op !== '' && (op === f.operadora || op.indexOf(f.operadora) !== -1 || f.operadora.indexOf(op) !== -1);
  var sbOk = f.servicoBrisa === '' || sb.indexOf(f.servicoBrisa) !== -1 || f.servicoBrisa.indexOf(sb) !== -1;
  return l.periodo === f.mesCod && opOk && sbOk && Acp_relOk(l.tipoParceiro, f.servicoRel);
}

// ---- Programação do pagamento (conversa do CAP) ------------------------------------------------------------------

/** Última data "Organizado para pagamento no dia dd/mm/aaaa" de um texto ('' se não tem). */
function Acp_programado(texto) {
  var t = String(texto || '').replace(/\s+/g, ' '), m, ult = '';
  ACP_RE_PROG.lastIndex = 0;
  while ((m = ACP_RE_PROG.exec(t))) ult = m[1];
  return ult;
}
/** Último "mudou o status para X" de um texto ('' se não tem). */
function Acp_statusJira(texto) {
  var t = String(texto || '').replace(/\s+/g, ' '), re = /mudou o status para\s+(.+?)(?:\.\s|\.$|$)/gi, m, ult = '';
  while ((m = re.exec(t))) ult = m[1].trim();
  return ult;
}
/** Conversa do CAP: msgs = [{ data:'aaaa-mm-dd', texto }] em ordem → { abertura, programado, status, mensagens }. */
function Acp_analisarCAP(msgs) {
  var out = { abertura: '', programado: '', status: '', mensagens: (msgs || []).length };
  (msgs || []).forEach(function (m, i) {
    if (i === 0) out.abertura = m.data;
    var p = Acp_programado(m.texto); if (p) out.programado = p;
    var s = Acp_statusJira(m.texto); if (s) out.status = s;
  });
  return out;
}

// ---- Itens da página (um por grupo do encontro de contas) --------------------------------------------------------

/** Situação agregada de uma coluna nas linhas do grupo: PENDENTE vence; senão a primeira preenchida. */
function Acp_agregar(vals) {
  var n = vals.map(function (v) { return Controle_norm(v); }).filter(function (v) { return v && v !== '-' && v !== '--'; });
  if (n.indexOf('PENDENTE') !== -1) return 'PENDENTE';
  return n[0] || '';
}

/**
 * Monta os itens a partir das linhas A:AE do Controle.
 *  valores = linhas (a partir de CTRL_PRIM); links = { 'linha:W'|'linha:AC': url }; grupos = EC_GRUPOS;
 *  solicitacoes = aba Pagamentos (Pag_lerSolicitacoes); chamados = { TICKET: {abertura, programado, status, ...} } (aba Chamados).
 * Devolve [{ id, periodo, operadora, chave, tipos, valor, roaming, lado, situacao, etapa, ... }] (grupos com saldo ≠ 0).
 */
function Acp_itens(valores, links, prim, grupos, inicio, solicitacoes, chamados, hojeISO) {
  var porPer = EC_porPeriodo(valores, prim), out = [];
  links = links || {}; chamados = chamados || {};
  var sols = (solicitacoes || []).filter(function (s) { return s.resultado === 'ENVIADO'; });
  Object.keys(porPer).sort().forEach(function (p) {
    if (p < inicio) return;
    var ec = EC_mes(porPer[p], grupos), porIdx = {};
    porPer[p].forEach(function (x) { porIdx[x.idx] = x; });
    var qPorIdx = {}; ec.linhas.forEach(function (l) { qPorIdx[l.idx] = l.q; });
    ec.grupos.forEach(function (g) {
      if (Math.abs(g.r) < 0.005) return;
      var ls = g.linhas.map(function (i) {
        var x = porIdx[i], v = x.v, ln = x.linha;
        return { linha: ln, tipoBrisa: x.tipoBrisa, tipoParceiro: x.tipoParceiro, q: qPorIdx[i],
          u: Acp_txt(v[ACP_COL.U]), z: Acp_txt(v[ACP_COL.Z]), w: Acp_txt(v[ACP_COL.W]).toUpperCase(), wLink: links[ln + ':W'] || '', x: Acp_txt(v[ACP_COL.X]),
          aa: Acp_txt(v[ACP_COL.AA]), ab: Acp_txt(v[ACP_COL.AB]), ac: Acp_txt(v[ACP_COL.AC]), acLink: links[ln + ':AC'] || '',
          ad: v[ACP_COL.AD] instanceof Date ? Utilities.formatDate(v[ACP_COL.AD], 'America/Sao_Paulo', 'dd/MM/yyyy') : Acp_txt(v[ACP_COL.AD]), ae: Acp_txt(v[ACP_COL.AE]) };
      });
      var tipos = ls.map(function (l) { return l.tipoBrisa + '×' + l.tipoParceiro; });
      var roaming = EC_r2(ls.filter(function (l) { return l.tipoBrisa === 'ROAMING'; }).reduce(function (s, l) { return s + l.q; }, 0));
      var ab = Acp_agregar(ls.map(function (l) { return l.ab; })), aa = Acp_agregar(ls.map(function (l) { return l.aa; }));
      var capPl = ls.map(function (l) { return (/CAP-\d+/i.exec(l.ac) || [''])[0].toUpperCase(); }).filter(String)[0] || '';
      var capLink = (ls.filter(function (l) { return l.acLink && l.ac.toUpperCase().indexOf(capPl) !== -1; })[0] || {}).acLink || '';
      var baixa = ls.some(function (l) { return /BAIXA MANUAL/i.test(l.ac); });
      var ad = (ls.filter(function (l) { return !Acp_vazio(l.ad); })[0] || {}).ad || '';
      var obs = (ls.filter(function (l) { return l.ae; })[0] || {}).ae || '';
      var fats = [], visto = {};
      ls.forEach(function (l) { var f = (/FAT-\d+/.exec(l.w) || [''])[0]; if (f && !visto[f]) { visto[f] = 1; fats.push({ codigo: f, link: l.wLink, status: l.x }); } });
      var sol = sols.filter(function (s) { return s.periodo === p && String(s.grupos).split('|').indexOf(g.chave) !== -1; }).pop() || null;
      var adISO = Acp_iso(ad);
      // Alerta de nota (Rodrigo, 15/12/2026): a pagar = NF da operadora (Z) pendente; a receber = NF da brisanet (U) pendente/solicitada.
      var alertaNF = ls.filter(function (l) { var t = Controle_norm(g.r < 0 ? l.z : l.u); return g.r < 0 ? t === 'PENDENTE' : (t === 'PENDENTE' || t === 'SOLICITADA'); })
                       .map(function (l) { return l.tipoBrisa + '×' + l.tipoParceiro; });
      var lado = g.r < 0 ? 'PAGAR' : 'RECEBER', it = {
        id: p + '|' + g.chave, periodo: p, operadora: g.operadora, chave: g.chave, tipos: tipos, linhas: ls.map(function (l) { return l.linha; }),
        pares: ls.map(function (l) { return { par: l.tipoBrisa + '×' + l.tipoParceiro, q: l.q, fat: (/FAT-\d+/.exec(l.w) || [''])[0], fatLink: l.wLink, fatStatus: l.x,
                                              cap: (/CAP-\d+/i.exec(l.ac) || [''])[0].toUpperCase() || (/BAIXA MANUAL/i.test(l.ac) ? 'Baixa manual' : ''), ab: l.ab, ad: l.ad }; }),
        valor: EC_r2(Math.abs(g.r)), roaming: Math.abs(roaming), lado: lado, aa: aa, ab: ab, ad: ad, obs: obs, baixaManual: baixa, fats: fats,
        naoPossui: ab === 'NAO POSSUI', alertaNF: alertaNF
      };
      if (lado === 'PAGAR') {
        var cap = (sol && sol.chamado) || capPl, info = cap ? (chamados[cap] || {}) : {};
        it.cap = cap; it.capLink = (sol && sol.chamado === cap && sol.chamado_link) || capLink || info.link || '';
        // Data no Controle (AD) vale como programação de pagamento quando o e-mail não trouxe uma (casos antigos, e-mails manuais).
        it.programado = info.programado || (adISO ? Acp_br(adISO) : '');
        it.dataDoControle = !info.programado && !!adISO;
        it.capStatus = info.status || '';
        it.solicitacao = sol ? { data: sol.data, usuario: sol.usuario, vencimento: sol.vencimento, valor: Math.abs(Number(sol.valor) || 0), ultima: sol.ultima_resposta || '',
                                 respostas: Number(sol.respostas) || 0, buscado: !!sol.busca_data, chamadoData: sol.chamado_data || '' } : null;
        it.abertura = Acp_iso(info.abertura) || Acp_iso(sol && sol.chamado === cap ? sol.chamado_data : '') || '';
        var progISO = Acp_iso(it.programado), finalizado = ab === 'FINALIZADO';
        it.pagoPelaProgramacao = !finalizado && !!progISO && progISO <= hojeISO;
        it.etapa = finalizado || it.pagoPelaProgramacao ? 'PAGO' : progISO ? 'PROGRAMADO' : cap ? 'CHAMADO' : sol ? 'PEDIDO' : 'PENDENTE';
        it.aberto = !(finalizado || it.pagoPelaProgramacao || it.naoPossui);
        it.dataPagamento = finalizado ? ad : it.pagoPelaProgramacao ? it.programado : '';
      } else {
        var abFats = fats.map(function (f) { return Acp_iso((chamados[f.codigo] || {}).abertura); }).filter(String).sort();
        it.abertura = abFats[0] || '';
        var recebido = ab === 'FINALIZADO', fatura = fats.length > 0 || /ENVIADA/i.test(ls.map(function (l) { return l.u; }).join(' '));
        var ecOk = /ENVIADO|RECEBIDO/.test(aa);
        it.recebidoPelaData = !recebido && !!adISO && adISO <= hojeISO;
        recebido = recebido || it.recebidoPelaData;
        it.etapa = recebido ? 'RECEBIDO' : ecOk ? 'EC' : fatura ? 'FATURA' : 'PENDENTE';
        it.aberto = !(recebido || it.naoPossui);
        it.dataPagamento = recebido ? ad : '';
        it.ab = ab;
      }
      it.dias = it.aberto && it.abertura ? Acp_dias(it.abertura, hojeISO) : null;
      it.abertura = Acp_br(it.abertura);
      out.push(it);
    });
  });
  return out;
}

// ---- Planos de gravação (puros) ----------------------------------------------------------------------------------

/**
 * FAT: e-mails → mudanças em W (FAT com link) e X (status). linhas = [{ linha, periodo, operadora, tipoBrisa, tipoParceiro, w, x }].
 * Regras: o FAT que já está em alguma W só atualiza o status daquela linha; senão vai para a 1ª linha que bate (mês, operadora,
 * serviços) com W vazia; linha que já tem outro FAT nunca é trocada (vira aviso). Status só avança.
 */
function Acp_planejarFAT(emails, linhas, urlBase) {
  var mud = [], avisos = [], usada = {}, porTicket = {};
  linhas.forEach(function (l) { var f = (/FAT-\d+/.exec(l.w) || [''])[0]; if (f && !porTicket[f]) porTicket[f] = l; });
  (emails || []).slice().sort(function (a, b) { return a.abertura < b.abertura ? -1 : a.abertura > b.abertura ? 1 : 0; }).forEach(function (f) {
    if (f.broker || !f.ticket || !f.operadora || !f.mesCod) return;
    var alvo = porTicket[f.ticket] || null, novoW = false;
    if (!alvo) {
      var cands = linhas.filter(function (l) { return Acp_linhaBateFAT(l, f); });
      alvo = cands.filter(function (l) { return Acp_vazio(l.w) && !usada[l.linha]; })[0] || null;
      if (!alvo) {
        if (cands.length) avisos.push({ codigo: 'FAT_SEM_LINHA_LIVRE', ticket: f.ticket, mensagem: f.ticket + ' (' + f.operadora + ' ' + Acp_mesCurto(f.mesCod) + ') bate com linha(s) que já têm outro FAT: nada foi trocado.' });
        return;
      }
      novoW = true;
    }
    usada[alvo.linha] = true;
    var base = { linha: alvo.linha, periodo: alvo.periodo, operadora: alvo.operadora, par: alvo.tipoBrisa + '×' + alvo.tipoParceiro, ticket: f.ticket, tipo: 'FAT' };
    if (novoW) mud.push(Acp_mud(base, 'FAT', alvo.w, f.ticket, 'FAT novo', urlBase ? urlBase + f.ticket : ''));
    var atual = Controle_norm(alvo.x), rA = ACP_RANK_FAT[atual] || 0, rN = ACP_RANK_FAT[Controle_norm(f.status)] || 0;
    if (f.status && rN > rA) mud.push(Acp_mud(base, 'FAT_ST', alvo.x, f.status, atual ? 'status avançou' : 'status do chamado'));
  });
  return { mudancas: mud, avisos: avisos };
}
function Acp_mesCurto(p) { return String(p).substring(4, 6) + '/' + String(p).substring(0, 4); }
function Acp_mud(base, col, atual, novo, motivo, link) {
  var o = {}; Object.keys(base).forEach(function (k) { o[k] = base[k]; });
  o.col = col; o.letra = ACP_COL.letras[col] || col; o.atual = Acp_txt(atual); o.novo = novo; o.motivo = motivo; o.link = link || ''; o.chave = o.linha + ':' + col;
  return o;
}

/**
 * CAP: itens a pagar com chamado → mudanças em AC (CAP com link), AD (data programada) e AB (FINALIZADO quando a data chega),
 * em todas as linhas do grupo. linhasPorNum = { linha: {ac, ad, ab} }. AC com outro CAP ou "Baixa Manual" = aviso, linha intocada.
 */
function Acp_planejarCAP(itens, linhasPorNum, urlBase, hojeISO) {
  var mud = [], avisos = [];
  (itens || []).forEach(function (it) {
    if (it.lado !== 'PAGAR' || !it.cap || it.ab === 'FINALIZADO' || it.naoPossui) return;
    var progISO = it.dataDoControle ? '' : Acp_iso(it.programado);   // data que já veio do Controle não gera gravação
    it.linhas.forEach(function (n) {
      var l = linhasPorNum[n]; if (!l) return;
      var base = { linha: n, periodo: it.periodo, operadora: it.operadora, par: l.par, ticket: it.cap, tipo: 'CAP' };
      var acCap = (/CAP-\d+/i.exec(l.ac) || [''])[0].toUpperCase();
      if (!Acp_vazio(l.ac) && acCap !== it.cap) {
        avisos.push({ codigo: 'CAP_OUTRO', ticket: it.cap, mensagem: it.operadora + ' ' + Acp_mesCurto(it.periodo) + ' (' + l.par + '): a linha já tem "' + l.ac + '"; o ' + it.cap + ' não foi gravado nela.' });
        return;
      }
      if (Acp_vazio(l.ac)) mud.push(Acp_mud(base, 'CAP', l.ac, it.cap, 'chamado de pagamento', it.capLink || (urlBase ? urlBase + it.cap : '')));
      if (progISO && Acp_iso(l.ad) !== progISO) mud.push(Acp_mud(base, 'PAG_DATA', l.ad, it.programado, Acp_vazio(l.ad) ? 'programado para pagamento' : 'reprogramado'));
      if (progISO && progISO <= hojeISO && Controle_norm(l.ab) !== 'FINALIZADO') mud.push(Acp_mud(base, 'PAG_ST', l.ab, 'FINALIZADO', 'data programada chegou'));
    });
  });
  return { mudancas: mud, avisos: avisos };
}

// ---- Leitura (planilhas) -----------------------------------------------------------------------------------------

/** Confere a linha 2 do Controle contra ACP_CAB_ESPERADO. Devolve '' ou a mensagem de erro (layout mudou: nada é lido/gravado). */
function Acp_conferirCabecalho(cab) {
  var ruins = [];
  Object.keys(ACP_CAB_ESPERADO).forEach(function (k) {
    var i = ACP_COL.porCampo[k], t = Controle_norm(cab[i]);
    if (t.replace(/º|°/g, '°') !== ACP_CAB_ESPERADO[k]) ruins.push(ACP_COL.letras[k] + ' (esperado "' + ACP_CAB_ESPERADO[k] + '", está "' + (cab[i] || '') + '")');
  });
  return ruins.length ? 'As colunas do Controle não estão onde o sistema espera: ' + ruins.join('; ') + '. Ajuste CTRL_COLS_ACOMP nas Propriedades ou o cabeçalho da linha 2.' : '';
}
/** Controle A até a última coluna do acompanhamento + links do FAT e do CAP. */
function Acp_lerControle() {
  var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
  if (!aba) throw new Error("Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle.");
  ACP_COL = Acp_cols();
  var n = Math.max(aba.getLastRow() - CTRL_PRIM + 1, 1), ncol = Math.min(ACP_COL.n, aba.getMaxColumns());
  var cab = aba.getRange(CTRL_PRIM - 1, 1, 1, ncol).getValues()[0], erro = Acp_conferirCabecalho(cab);
  if (erro) throw new Error(erro);
  var v = aba.getRange(CTRL_PRIM, 1, n, ncol).getValues();
  if (ncol < ACP_COL.n) v = v.map(function (r) { while (r.length < ACP_COL.n) r.push(''); return r; });
  var links = {};
  [['W', ACP_COL.W], ['AC', ACP_COL.AC]].forEach(function (c) {   // links do FAT e do CAP
    if (c[1] >= ncol) return;
    aba.getRange(CTRL_PRIM, c[1] + 1, n, 1).getRichTextValues().forEach(function (r, i) {
      var u = r[0] && r[0].getLinkUrl ? r[0].getLinkUrl() : null;
      if (!u && r[0] && r[0].getRuns) r[0].getRuns().some(function (run) { u = run.getLinkUrl(); return !!u; });
      if (u) links[(CTRL_PRIM + i) + ':' + c[0]] = u;
    });
  });
  return { aba: aba, n: n, v: v, links: links };
}

function Acp_abaChamados() { return Persist_aba(Config_obter('ABA_CHAMADOS'), ACP_CAB_CHAMADOS); }
function Acp_lerChamados() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_CHAMADOS')), out = {};
  if (!aba || aba.getLastRow() < 2) return out;
  aba.getRange(2, 1, aba.getLastRow() - 1, ACP_CAB_CHAMADOS.length).getValues().forEach(function (r, i) {
    var o = { linha: i + 2 };
    ACP_CAB_CHAMADOS.forEach(function (c, k) { var v = r[k]; o[c] = v instanceof Date ? Utilities.formatDate(v, 'America/Sao_Paulo', 'dd/MM/yyyy') : (typeof v === 'number' ? v : Acp_txt(v)); });
    if (o.ticket) out[String(o.ticket).toUpperCase()] = o;
  });
  return out;
}
/** Grava/atualiza os chamados lidos (uma escrita para as linhas novas; atualizações linha a linha só no que mudou). */
function Acp_salvarChamados(lista) {
  if (!lista.length) return;
  var aba = Acp_abaChamados(), atuais = Acp_lerChamados(), novos = [], agora = "'" + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
  lista.forEach(function (c) {
    var row = ACP_CAB_CHAMADOS.map(function (k) {
      if (k === 'atualizado') return agora;
      var v = c[k] === undefined || c[k] === null ? '' : c[k];
      return (k === 'abertura' || k === 'programado') && v ? "'" + v : v;   // apóstrofo: o Sheets não vira Date
    });
    var a = atuais[c.ticket];
    if (!a) { novos.push(row); return; }
    var igual = ['status', 'programado', 'mensagens', 'abertura', 'thread_id'].every(function (k) { return String(a[k]) === String(c[k] === undefined ? '' : c[k]); });
    if (!igual) aba.getRange(a.linha, 1, 1, row.length).setValues([row]);
  });
  if (novos.length) aba.getRange(aba.getLastRow() + 1, 1, novos.length, novos[0].length).setValues(novos);
}

/** Linhas do Controle para os planos: { lista (com período), porNum }. */
function Acp_linhasPlano(v, itens) {
  var porPer = EC_porPeriodo(v, CTRL_PRIM), lista = [], porNum = {};
  Object.keys(porPer).forEach(function (p) {
    porPer[p].forEach(function (x) {
      var r = x.v, l = { linha: x.linha, periodo: p, operadora: x.operadora, tipoBrisa: x.tipoBrisa, tipoParceiro: x.tipoParceiro, par: x.tipoBrisa + '×' + x.tipoParceiro,
        w: Acp_txt(r[ACP_COL.W]), x: Acp_txt(r[ACP_COL.X]), ac: Acp_txt(r[ACP_COL.AC]), ab: Acp_txt(r[ACP_COL.AB]),
        ad: r[ACP_COL.AD] instanceof Date ? Utilities.formatDate(r[ACP_COL.AD], 'America/Sao_Paulo', 'dd/MM/yyyy') : Acp_txt(r[ACP_COL.AD]) };
      lista.push(l); porNum[l.linha] = l;
    });
  });
  return { lista: lista, porNum: porNum };
}

function Acp_hoje() { return Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd'); }
function Acp_montar(ctrl, sols, chamados) {
  return Acp_itens(ctrl.v, ctrl.links, CTRL_PRIM, JSON.parse(Config_obter('EC_GRUPOS')), Config_obter('PAG_HIST_INICIO') || '202605', sols, chamados, Acp_hoje());
}

// ---- Gmail -------------------------------------------------------------------------------------------------------

/** Conversas FAT desde o 1º dia de `desde` (AAAAMM). Mesma busca do script + after:. Para em ACP_LIMITE_MS. */
function Acp_buscarFAT(desde, t0) {
  var q = 'subject:FAT- (subject:DETRAF OR subject:DEROAM OR subject:MOVEL OR subject:SMP OR subject:STFC) after:' + Acp_inicioMes(desde);
  var out = [], conversas = 0, cortado = false;
  for (var ini = 0; ini < 500; ini += 100) {
    var ts = GmailApp.search(q, ini, 100);
    for (var i = 0; i < ts.length; i++) {
      if (Date.now() - t0 > ACP_LIMITE_MS) { cortado = true; break; }
      conversas++;
      var ms = ts[i].getMessages(); if (!ms.length) continue;
      var assunto = String(ms[0].getSubject() || '').trim();
      if (!Acp_assuntoValidoFAT(assunto)) continue;
      var p = Acp_paramsFAT(assunto);
      if (!p.ticket || !p.operadora || !p.mesCod || p.broker) continue;
      p.status = Acp_statusConversaFAT(ms.map(function (m) { var t = ''; try { t = m.getPlainBody() || ''; } catch (e) {} try { t += ' ' + (m.getBody() || ''); } catch (e) {} return t; }));
      p.abertura = Utilities.formatDate(ms[0].getDate(), 'America/Sao_Paulo', 'yyyy-MM-dd');
      p.thread_id = ts[i].getId(); p.assunto = assunto; p.mensagens = ms.length;
      out.push(p);
    }
    if (cortado || ts.length < 100) break;
  }
  return { emails: out, conversas: conversas, cortado: cortado };
}

/** Conversa(s) com o código do CAP no assunto (notificações do chamado). */
function Acp_lerCAP(codigo) {
  var ts = GmailApp.search('subject:"' + codigo + '"', 0, 10), msgs = [], tid = '', assunto = '';
  ts.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (String(m.getSubject() || '').toUpperCase().indexOf(codigo) === -1) return;
      if (!tid) { tid = t.getId(); assunto = String(m.getSubject() || ''); }
      msgs.push({ quando: m.getDate().getTime(), data: Utilities.formatDate(m.getDate(), 'America/Sao_Paulo', 'yyyy-MM-dd'), texto: Pag_texto(m.getBody()) });
    });
  });
  msgs.sort(function (a, b) { return a.quando - b.quando; });
  var a = Acp_analisarCAP(msgs);
  a.thread_id = tid; a.assunto = assunto;
  return a;
}

// ---- API (chamadas pela tela) ------------------------------------------------------------------------------------

/** Dados da página: itens (a pagar e a receber) + solicitações recentes. Só lê. */
function api_acompDados() {
  try {
    Api_exigirAutorizado();
    var ctrl = Acp_lerControle(), sols = Pag_lerSolicitacoes(), cham = Acp_lerChamados();
    return { ok: true, itens: Acp_montar(ctrl, sols, cham), inicio: Config_obter('PAG_HIST_INICIO') || '202605', hoje: Acp_br(Acp_hoje()),
             ultimaBusca: PropertiesService.getScriptProperties().getProperty('ACP_ULTIMA_BUSCA') || '' };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/**
 * Busca atualizações nos e-mails (não grava no Controle): respostas dos pedidos de pagamento (código CAP), conversas FAT e
 * conversas dos CAP em aberto. Atualiza as abas Pagamentos e Chamados (cache do Gmail) e devolve a prévia das mudanças.
 */
function api_acompBuscar() {
  var lock = LockService.getScriptLock(), temLock = false, t0 = Date.now();
  try {
    Api_exigirAutorizado();
    var inicio = Config_obter('PAG_HIST_INICIO') || '202605', urlBase = Config_obter('JIRA_URL_BASE') || '';
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var ctrl = Acp_lerControle(), itens = Acp_montar(ctrl, Pag_lerSolicitacoes(), Acp_lerChamados());

    // 1) respostas dos e-mails de pagamento ainda sem chamado (mesma leitura da v0.21.0)
    var semCham = Pag_lerSolicitacoes().filter(function (s) { return s.resultado === 'ENVIADO' && !s.chamado && s.periodo >= inicio; });
    var resp = semCham.length ? Pag_atualizarRespostas(semCham) : { semAcesso: 0, novos: 0 };
    if (resp.novos) Log_registrar('PAGAMENTO_CHAMADO', '', [], [], 'GRAVADO', 'Página Pagamentos: ' + resp.novos + ' chamado(s) novo(s) lido(s) das respostas');

    // 2) FAT: a partir do mês mais antigo ainda em aberto do lado a receber (ou o mês atual menos 2)
    var abertosRec = itens.filter(function (i) { return i.lado === 'RECEBER' && i.aberto; }).map(function (i) { return i.periodo; }).sort();
    var desde = abertosRec[0] || inicio, fat = Acp_buscarFAT(desde, t0);

    // 3) CAP dos itens a pagar em aberto
    var sols = Pag_lerSolicitacoes(), itens2 = Acp_montar(ctrl, sols, Acp_lerChamados()), caps = {}, lidos = [], semCap = 0;
    itens2.forEach(function (i) { if (i.lado === 'PAGAR' && i.aberto && i.cap) caps[i.cap] = 1; });
    Object.keys(caps).forEach(function (c) {
      if (Date.now() - t0 > ACP_LIMITE_MS) return;
      var a = Acp_lerCAP(c);
      if (!a.mensagens) { semCap++; return; }
      lidos.push({ ticket: c, tipo: 'CAP', thread_id: a.thread_id, assunto: a.assunto, abertura: Acp_br(a.abertura), status: a.status, programado: a.programado,
                   ultima_msg: '', mensagens: a.mensagens });
    });
    fat.emails.forEach(function (f) {
      lidos.push({ ticket: f.ticket, tipo: 'FAT', thread_id: f.thread_id, assunto: f.assunto, abertura: Acp_br(f.abertura), status: f.status, programado: '', ultima_msg: '', mensagens: f.mensagens });
    });
    Acp_salvarChamados(lidos);
    SpreadsheetApp.flush();
    var agora = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
    PropertiesService.getScriptProperties().setProperty('ACP_ULTIMA_BUSCA', agora);

    // 4) prévia
    var cham = Acp_lerChamados(), itensF = Acp_montar(ctrl, sols, cham), hoje = Acp_hoje();
    var lp = Acp_linhasPlano(ctrl.v, itensF);
    var pf = Acp_planejarFAT(fat.emails, lp.lista, urlBase), pc = Acp_planejarCAP(itensF, lp.porNum, urlBase, hoje);
    return { ok: true, itens: itensF, mudancas: pf.mudancas.concat(pc.mudancas), avisos: pf.avisos.concat(pc.avisos), ultimaBusca: agora, hoje: Acp_br(hoje),
             resumo: { conversasFat: fat.conversas, fatLidos: fat.emails.length, desde: desde, caps: Object.keys(caps).length, capsSemConversa: semCap,
                       respostas: semCham.length, chamadosNovos: resp.novos, semAcesso: resp.semAcesso, cortado: fat.cortado || Date.now() - t0 > ACP_LIMITE_MS } };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

/**
 * Grava no Controle as mudanças escolhidas na prévia. Confere de novo cada célula: se mudou desde a prévia, pula.
 * mudancas = [{ linha, col: 'FAT'|'FAT_ST'|'CAP'|'PAG_DATA'|'PAG_ST', atual, novo, link }].
 */
function api_acompGravar(mudancas) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado();
    var ctrl = Acp_lerControle();      // confere o cabeçalho e atualiza ACP_COL antes de qualquer gravação
    var cols = { FAT: ACP_COL.W, FAT_ST: ACP_COL.X, PAG_ST: ACP_COL.AB, CAP: ACP_COL.AC, PAG_DATA: ACP_COL.AD };
    var lista = (mudancas || []).filter(function (m) { return cols.hasOwnProperty(m.col) && Number(m.linha) >= CTRL_PRIM; });
    if (!lista.length) return { ok: false, erro: 'Nada escolhido para gravar.' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    ctrl = Acp_lerControle(); var aba = ctrl.aba, gravadas = [], puladas = [];
    lista.forEach(function (m) {
      var r = ctrl.v[Number(m.linha) - CTRL_PRIM]; if (!r) { puladas.push(m.linha + ':' + m.col + ' (linha não existe)'); return; }
      var cel = r[cols[m.col]], atual = cel instanceof Date ? Utilities.formatDate(cel, 'America/Sao_Paulo', 'dd/MM/yyyy') : Acp_txt(cel);
      if (atual !== Acp_txt(m.atual)) { puladas.push(m.linha + ':' + m.col + ' (mudou desde a prévia)'); return; }
      var rg = aba.getRange(Number(m.linha), cols[m.col] + 1);
      if ((m.col === 'FAT' || m.col === 'CAP') && m.link) rg.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(String(m.novo)).setLinkUrl(String(m.link)).build());
      else if (m.col === 'PAG_DATA') { var iso = Acp_iso(m.novo).split('-').map(Number); rg.setValue(new Date(iso[0], iso[1] - 1, iso[2])); }
      else rg.setValue(String(m.novo));
      gravadas.push(m);
    });
    SpreadsheetApp.flush();
    var det = gravadas.map(function (m) { return (ACP_COL.letras[m.col] || m.col) + m.linha + '=' + m.novo; }).join('; ');
    Log_registrar('ACOMP_GRAVAR', '', [], [], puladas.length ? 'PARCIAL' : 'GRAVADO', gravadas.length + ' célula(s) do Controle por ' + email + (det ? ': ' + det : '') + (puladas.length ? ' | puladas: ' + puladas.join('; ') : ''));
    var ctrl2 = Acp_lerControle();
    return { ok: true, gravadas: gravadas.length, puladas: puladas, itens: Acp_montar(ctrl2, Pag_lerSolicitacoes(), Acp_lerChamados()) };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

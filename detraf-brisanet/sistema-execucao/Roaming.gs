// ==============================================================================
// ROAMING TIM (v0.13.1, pela busca no e-mail) — valor a pagar à TIM pelo roaming nacional (col. J da linha BRISANET / ROAMING / TIM).
//
// Fluxo em versões, por período (aba ABA_ROAMING da planilha do sistema):
//   1) ESTIMADO (até o dia 05): txt "TRAFFIC OVERVIEW LAST MONTH" → Total MB ÷ ROAMING_DIVISOR_MB × ROAMING_TARIFA_GB.
//   2) FINAL (~dia 10): Excel "AAAAMM_DECLARACAO ROAMING - BRABR_BRISANET" → Grand Total R$ do Resumo.
//      Também cria a aba "Roaming AAAAMM" no Devedor (TAP files + quadro por UF), no layout das anteriores.
//   3) MANUAL: correção digitada (motivo obrigatório), inclusive depois do final.
// Cada gravação vira versão nova ATIVA; a anterior fica SUBSTITUIDO. Estorno: a versão vira ESTORNADO e a
// anterior volta a ATIVO. "Estimado" fica marcado só no sistema (a planilha recebe só o valor).
//
// Layouts (arquivos reais de 202611):
//   txt  : UTF-16 LE, ";" , números no padrão americano (vírgula = milhar, ponto = decimal). Linha "Direction: Own Subscribers",
//          cabeçalho "Partner TAP Code;Partner Name;Combined Service;…;Volume Total MB;…;Settlement NetCharge - RPC;…",
//          1 linha por TAP code × serviço e a linha "Total". Não traz o período.
//   Excel: abas "Resumo" (linha "Grand Total": registros, SDR, R$), "Detalhamento por TAP" (cabeçalho com
//          "Sequencia TAP File"; 1 linha por TAP file) e "Detalhamento por UF" (linha TOTAL). Período em "NOVEMBRO 2026".
//          O cabeçalho de câmbio é texto livre ("7,45123 / 7,91615"): não é usado.
// Funções Roam_* sem Apps Script são puras (testadas em tests/roaming.cjs).
// ==============================================================================

var ROAM_CAB = ['id', 'periodo', 'versao', 'etapa', 'status', 'valor', 'mb', 'gb', 'tarifa', 'sdr', 'registros',
  'arquivo', 'hash', 'url', 'usuario', 'data', 'motivo', 'obs'];
var ROAM_COL = {}; ROAM_CAB.forEach(function (n, i) { ROAM_COL[n] = i; });
var ROAM_TAPS = ['BRACS', 'BRARN', 'BRASP'];   // TAP codes da TIM vistos até 202611
var ROAM_ITEM = { holding: 'TIM', tipoBrisa: 'ROAMING', tipoParceiro: 'ROAMING' };
var ROAM_ETAPA_NOME = { ESTIMADO: 'estimativa', FINAL: 'valor final', MANUAL: 'correção manual' };

// ---- Leitura (pura) ------------------------------------------------------------

/** "1,276,427.53" → 1276427.53 (padrão americano). Número já numérico passa direto. NaN se inválido. */
function Roam_numeroUS(v) {
  if (typeof v === 'number') return v;
  var s = String(v === null || v === undefined ? '' : v).replace(/["'\s]/g, '');
  if (s === '') return 0;
  return /^-?[\d,]*\.?\d*$/.test(s) ? parseFloat(s.replace(/,/g, '')) : NaN;
}

function Roam_r2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

/** Texto do txt (já decodificado) → { direcao, linhas:[{tap, nome, servico, cdrs, mb, sdr, rpc, taxa}], total, erros }. */
function Roam_lerTxt(texto) {
  var linhas = String(texto || '').replace(/^﻿/, '').split(/\r?\n/), erros = [], cab = null, out = [], total = null, direcao = '';
  linhas.forEach(function (l, i) {
    var t = l.trim();
    if (!t) return;
    var dm = /^Direction:\s*(.+)$/i.exec(t); if (dm) { direcao = dm[1].trim(); return; }
    var c = t.split(';').map(function (x) { return x.trim(); });
    if (!cab) { if (/^Partner TAP Code$/i.test(c[0])) cab = c; return; }
    var idx = function (nome) { return cab.indexOf(nome); };
    var get = function (nome) { var k = idx(nome); return k === -1 ? '' : c[k]; };
    var reg = { tap: c[0], nome: get('Partner Name'), servico: get('Combined Service'), linhaOrigem: i + 1,
      cdrs: Roam_numeroUS(get('Number of CallEventDetails')), mb: Roam_numeroUS(get('Volume Total MB')),
      sdr: Roam_numeroUS(get('Settlement NetCharge')), rpc: Roam_numeroUS(get('Settlement NetCharge - RPC')),
      taxa: Roam_numeroUS(get('Settlement Tax')) + Roam_numeroUS(get('Settlement Tax - RPC')) };
    if (['cdrs', 'mb', 'sdr', 'rpc', 'taxa'].some(function (k) { return isNaN(reg[k]); })) { erros.push('Linha ' + (i + 1) + ' com número inválido: ' + t.substring(0, 120)); return; }
    if (/^Total$/i.test(c[0])) total = reg; else out.push(reg);
  });
  if (!cab) erros.push('Cabeçalho "Partner TAP Code;…" não encontrado. Não parece o TRAFFIC OVERVIEW.');
  else ['Volume Total MB', 'Settlement NetCharge - RPC'].forEach(function (n) { if (cab.indexOf(n) === -1) erros.push('Coluna "' + n + '" não encontrada no cabeçalho.'); });
  if (cab && !total) erros.push('Linha "Total" não encontrada no arquivo.');
  return { direcao: direcao, linhas: out, total: total, erros: erros };
}

/** Estimativa = MB ÷ divisor × tarifa (valor positivo, a pagar). */
function Roam_estimativa(mb, divisor, tarifa) {
  var gb = Number(mb) / Number(divisor);
  return { gb: Math.round(gb * 100) / 100, valor: Roam_r2(gb * Number(tarifa)) };
}

/** "NOVEMBRO 2026" → "202611". '' se não reconhecer. */
function Roam_periodoTexto(s) {
  var t = Controle_norm(s), m = /([A-Z]+)\s*(?:DE\s*)?\/?\s*(\d{4})/.exec(t);
  if (!m) return '';
  var i = MESES_PT.map(Controle_norm).indexOf(m[1]);
  return i === -1 ? '' : m[2] + (i < 9 ? '0' : '') + (i + 1);
}

/** Acha a aba pelo começo do nome (sem acento/caixa). */
function Roam_aba(abas, prefixo) {
  var p = Controle_norm(prefixo), nome = Object.keys(abas || {}).filter(function (n) { return Controle_norm(n).indexOf(p) === 0; })[0];
  return nome ? { nome: nome, linhas: abas[nome] } : null;
}

/**
 * Excel (abas → linhas de células, como o SheetJS entrega com header:1/raw) → leitura do valor final.
 * { periodo, porTap:{TAP:{files, registros, sdr, rs}}, somaLinhas:{files, registros, sdr, rs}, grandTotal:{registros, sdr, rs}|null,
 *   totalUf, abaTap:{nome, linhas}, abaUf:{nome, linhas}|null, erros }
 */
function Roam_lerExcel(abas) {
  var erros = [], resumo = Roam_aba(abas, 'Resumo'), det = Roam_aba(abas, 'Detalhamento por TAP'), uf = Roam_aba(abas, 'Detalhamento por UF');
  if (!det) {   // nome diferente: aba que tem o cabeçalho "Sequencia TAP File"
    Object.keys(abas || {}).forEach(function (n) { if (!det && (abas[n] || []).some(function (l) { return (l || []).some(function (x) { return /Sequencia TAP File/i.test(String(x)); }); })) det = { nome: n, linhas: abas[n] }; });
  }
  var periodo = '';
  [resumo, det].forEach(function (a) {
    (a ? a.linhas : []).slice(0, 10).forEach(function (l) {
      if (periodo || !(l || []).some(function (x) { return /REFER[EÊ]NCIA/i.test(String(x)); })) return;
      l.forEach(function (x) { if (!periodo && typeof x === 'string') periodo = Roam_periodoTexto(x); });
    });
  });
  if (!periodo) erros.push('Período de referência ("NOVEMBRO 2026") não encontrado no Excel.');

  var porTap = {}, soma = { files: 0, registros: 0, sdr: 0, rs: 0 };
  if (!det) erros.push('Aba "Detalhamento por TAP" não encontrada.');
  else {
    var hdr = -1;
    det.linhas.forEach(function (l, i) { if (hdr === -1 && (l || []).some(function (x) { return /Sequencia TAP File/i.test(String(x)); })) hdr = i; });
    if (hdr === -1) erros.push('Cabeçalho "Sequencia TAP File" não encontrado na aba ' + det.nome + '.');
    else det.linhas.slice(hdr + 1).forEach(function (l, k) {
      var seq = String((l || [])[3] || '').trim();
      if (!/^CD/i.test(seq)) return;
      var tap = String(l[1] || '').trim().toUpperCase(), reg = Roam_numeroUS(l[7]), sdr = Roam_numeroUS(l[8]), rs = Roam_numeroUS(l[9]);
      if ([reg, sdr, rs].some(isNaN)) { erros.push('Aba ' + det.nome + ', linha ' + (hdr + k + 2) + ': número inválido.'); return; }
      var t = porTap[tap] || (porTap[tap] = { files: 0, registros: 0, sdr: 0, rs: 0 });
      t.files++; t.registros += reg; t.sdr += sdr; t.rs += rs;
      soma.files++; soma.registros += reg; soma.sdr += sdr; soma.rs += rs;
    });
  }
  Object.keys(porTap).forEach(function (k) { porTap[k].rs = Roam_r2(porTap[k].rs); porTap[k].sdr = Math.round(porTap[k].sdr * 100000) / 100000; });
  soma.rs = Roam_r2(soma.rs); soma.sdr = Math.round(soma.sdr * 100000) / 100000;

  var grand = null;
  (resumo ? resumo.linhas : []).forEach(function (l) {
    if (grand || !(l || []).some(function (x) { return /^Grand Total$/i.test(String(x).trim()); })) return;
    var nums = l.filter(function (x) { return typeof x === 'number' || (/^[\d.,-]+$/.test(String(x).trim()) && String(x).trim() !== ''); }).map(Roam_numeroUS);
    if (nums.length >= 3) grand = { registros: nums[nums.length - 3], sdr: nums[nums.length - 2], rs: Roam_r2(nums[nums.length - 1]) };
  });
  if (!resumo) erros.push('Aba "Resumo" não encontrada.');
  else if (!grand) erros.push('Linha "Grand Total" não encontrada na aba ' + resumo.nome + '.');

  var totalUf = null;
  (uf ? uf.linhas : []).forEach(function (l) {
    var k = (l || []).map(function (x) { return String(x).trim().toUpperCase(); }).indexOf('TOTAL');
    if (totalUf !== null || k === -1) return;
    var resto = l.slice(k + 1).map(Roam_numeroUS).filter(function (x) { return !isNaN(x) && x !== 0; });
    if (resto.length) totalUf = Roam_r2(resto.reduce(function (a, b) { return Math.abs(b) > Math.abs(a) ? b : a; }, 0));   // maior número da linha = total
  });
  return { periodo: periodo, porTap: porTap, somaLinhas: soma, grandTotal: grand, totalUf: totalUf,
    abaTap: det, abaUf: uf, erros: erros };
}

// ---- Versões (puro) ---------------------------------------------------------------

/** Linhas da aba Roaming → objetos. */
function Roam_registros(dados) {
  return (dados || []).map(function (r, i) {
    var o = { linha: i + 2 }; ROAM_CAB.forEach(function (n) { o[n] = r[ROAM_COL[n]]; });
    o.periodo = String(o.periodo); o.versao = Number(o.versao) || 0; o.valor = Number(o.valor) || 0;
    return o;
  });
}

function Roam_doPeriodo(regs, periodo) { return regs.filter(function (r) { return r.periodo === String(periodo); }).sort(function (a, b) { return a.versao - b.versao; }); }
function Roam_ativo(regs, periodo) { return Roam_doPeriodo(regs, periodo).filter(function (r) { return r.status === 'ATIVO'; }).pop() || null; }

/**
 * Validação de uma nova versão. novo = { etapa, periodo, valor (positivo), hash?, leitura? };
 * ctx = { regs, anterior (valor do mês anterior, positivo, ou null), limitePct, tolerancia }.
 * Devolve { erros:[{codigo, mensagem}], avisos:[{id, mensagem}] }.
 */
function Roam_validar(novo, ctx) {
  var erros = [], avisos = [], ativo = Roam_ativo(ctx.regs || [], novo.periodo), L = novo.leitura || {};
  var fmt = function (n) { return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  if (!/^\d{6}$/.test(String(novo.periodo || ''))) erros.push({ codigo: 'ROAM_PERIODO', mensagem: 'Período inválido. Use AAAAMM.' });
  if (!(novo.valor > 0)) erros.push({ codigo: 'ROAM_VALOR', mensagem: 'Valor a pagar precisa ser maior que zero.' });
  if (novo.hash && (ctx.regs || []).some(function (r) { return r.hash === novo.hash && r.status !== 'ESTORNADO' && r.periodo === String(novo.periodo); })) {
    erros.push({ codigo: 'ROAM_DUPLICADO', mensagem: 'Este arquivo (mesmo conteúdo) já foi aprovado para ' + novo.periodo + '. Nada a gravar.' });
  }
  if (novo.etapa === 'ESTIMADO') {
    (L.erros || []).forEach(function (m) { erros.push({ codigo: 'ROAM_TXT', mensagem: m }); });
    if (L.total) {
      var mb = L.linhas.reduce(function (s, x) { return s + x.mb; }, 0), rpc = L.linhas.reduce(function (s, x) { return s + x.rpc; }, 0);
      if (Math.abs(mb - L.total.mb) > L.linhas.length) erros.push({ codigo: 'ROAM_SOMA_MB', mensagem: 'Soma do Volume Total MB das linhas (' + mb + ') não bate com a linha Total (' + L.total.mb + ').' });
      if (Math.abs(rpc - L.total.rpc) > 0.01 * Math.max(L.linhas.length, 1)) erros.push({ codigo: 'ROAM_SOMA_RPC', mensagem: 'Soma do RPC das linhas (' + fmt(rpc) + ') não bate com a linha Total (' + fmt(L.total.rpc) + ').' });
      if (L.total.taxa) avisos.push({ id: 'ROAM_TAXA', mensagem: 'O arquivo traz Settlement Tax diferente de zero. A estimativa usa só o volume (MB).' });
    }
    if (L.direcao && !/own subscribers/i.test(L.direcao)) avisos.push({ id: 'ROAM_DIRECAO', mensagem: 'Direção do arquivo é "' + L.direcao + '" (esperado "Own Subscribers", clientes brisanet na rede TIM).' });
    if (ativo && ativo.etapa !== 'ESTIMADO') erros.push({ codigo: 'ROAM_JA_FINAL', mensagem: 'O período ' + novo.periodo + ' já tem ' + ROAM_ETAPA_NOME[ativo.etapa] + ' vigente (R$ ' + fmt(ativo.valor) + '). Para mudar, use a correção manual.' });
  }
  if (novo.etapa === 'FINAL') {
    (L.erros || []).forEach(function (m) { erros.push({ codigo: 'ROAM_EXCEL', mensagem: m }); });
    if (L.grandTotal && Math.abs(L.somaLinhas.rs - L.grandTotal.rs) > (ctx.tolerancia || 0.05)) {
      erros.push({ codigo: 'ROAM_SOMA_TAP', mensagem: 'Soma dos ' + L.somaLinhas.files + ' TAP files (R$ ' + fmt(L.somaLinhas.rs) + ') não bate com o Grand Total do Resumo (R$ ' + fmt(L.grandTotal.rs) + ').' });
    }
    if (L.grandTotal && L.totalUf !== null && L.totalUf !== undefined && Math.abs(L.totalUf - L.grandTotal.rs) > (ctx.tolerancia || 0.05)) {
      erros.push({ codigo: 'ROAM_SOMA_UF', mensagem: 'Total da aba por UF (R$ ' + fmt(L.totalUf) + ') não bate com o Grand Total (R$ ' + fmt(L.grandTotal.rs) + ').' });
    }
    if (L.grandTotal && (L.totalUf === null || L.totalUf === undefined)) avisos.push({ id: 'ROAM_SEM_UF', mensagem: 'Aba "Detalhamento por UF" sem linha TOTAL: o quadro por UF não foi conferido.' });
    if (novo.periodoInformado && novo.periodoInformado !== novo.periodo) avisos.push({ id: 'ROAM_PERIODO_ARQ', mensagem: 'O Excel é de ' + novo.periodo + ' (período escolhido na tela: ' + novo.periodoInformado + '). Vale o do arquivo.' });
  }
  if (novo.etapa === 'MANUAL' && String(novo.motivo || '').trim().length < 5) erros.push({ codigo: 'ROAM_MOTIVO', mensagem: 'Informe o motivo da correção (mínimo 5 caracteres).' });
  var taps = Object.keys((L.porTap) || {}).concat((L.linhas || []).map(function (x) { return x.tap; }));
  var novos = taps.filter(function (t, i) { return taps.indexOf(t) === i && ROAM_TAPS.indexOf(t) === -1; });
  if (novos.length) avisos.push({ id: 'ROAM_TAP_NOVO', mensagem: 'TAP code fora do padrão (' + ROAM_TAPS.join(', ') + '): ' + novos.join(', ') + '. Confira se é mesmo da TIM.' });

  if (ativo) {
    var dif = Roam_r2(novo.valor - ativo.valor);
    if (novo.etapa === 'FINAL' && ativo.etapa === 'ESTIMADO') avisos.push({ id: 'ROAM_SUBSTITUI', mensagem: 'Substitui a estimativa vigente de ' + novo.periodo + ' (R$ ' + fmt(ativo.valor) + '). Diferença: ' + (dif > 0 ? '+' : '') + fmt(dif) + ' (' + (ativo.valor ? fmt(dif / ativo.valor * 100) : '0,00') + '%). A estimativa fica no histórico.' });
    else if (!(novo.etapa === 'ESTIMADO' && ativo.etapa !== 'ESTIMADO')) avisos.push({ id: 'ROAM_SUBSTITUI', mensagem: 'Substitui a versão vigente de ' + novo.periodo + ' (versão ' + ativo.versao + ', ' + ROAM_ETAPA_NOME[ativo.etapa] + ', R$ ' + fmt(ativo.valor) + '). Diferença: ' + (dif > 0 ? '+' : '') + fmt(dif) + '. A versão anterior fica no histórico.' });
  }
  if (ctx.anterior && novo.valor > 0) {
    var pct = (novo.valor - ctx.anterior) / ctx.anterior * 100;
    if (Math.abs(pct) > Number(ctx.limitePct || 30)) avisos.push({ id: 'ROAM_VARIACAO', mensagem: 'Variação de ' + fmt(pct) + '% contra o mês anterior (R$ ' + fmt(ctx.anterior) + ').' });
  }
  return { erros: erros, avisos: avisos };
}

/** Nova versão e o que muda nas outras do período. Puro. Devolve { nova, substituidas:[linhas] }. */
function Roam_novaVersao(regs, periodo, dados) {
  var doPer = Roam_doPeriodo(regs, periodo), versao = doPer.reduce(function (m, r) { return Math.max(m, r.versao); }, 0) + 1;
  return { nova: Object.assign({ id: 'ROAM-' + periodo + '-v' + versao, periodo: String(periodo), versao: versao, status: 'ATIVO' }, dados),
    substituidas: doPer.filter(function (r) { return r.status === 'ATIVO'; }).map(function (r) { return r.linha; }) };
}

/** Estorno: a versão vira ESTORNADO e a última não estornada anterior volta a ATIVO (null se não houver). Puro. */
function Roam_planoEstorno(regs, id) {
  var alvo = regs.filter(function (r) { return r.id === id; })[0];
  if (!alvo) return { erro: 'Versão ' + id + ' não encontrada.' };
  if (alvo.status !== 'ATIVO') return { erro: 'Só a versão vigente pode ser estornada (' + id + ' está ' + alvo.status + ').' };
  var volta = Roam_doPeriodo(regs, alvo.periodo).filter(function (r) { return r.versao < alvo.versao && r.status === 'SUBSTITUIDO'; }).pop() || null;
  return { alvo: alvo, volta: volta };
}

/** Histórico mensal: linhas ROAMING/TIM do Controle (v = A:L) + versões do sistema. */
function Roam_historico(v, regs) {
  var out = {};
  (v || []).forEach(function (r) {
    if (Controle_norm(r[1]) !== 'ROAMING' || Controle_norm(r[2]) !== 'TIM') return;
    var p = Rel_periodoControle(r[6], r[7]); if (!p) return;
    out[p] = { periodo: p, controle: Rel_textoControle(r[9]) === '' ? null : Math.abs(Rel_valorControle(r[9])) };
  });
  Object.keys(out).forEach(function (p) {
    var per = Roam_doPeriodo(regs, p), ativo = per.filter(function (x) { return x.status === 'ATIVO'; }).pop();
    var est = per.filter(function (x) { return x.etapa === 'ESTIMADO' && x.status !== 'ESTORNADO'; }).pop();
    var fin = per.filter(function (x) { return x.etapa === 'FINAL' && x.status !== 'ESTORNADO'; }).pop();
    out[p].etapa = ativo ? ativo.etapa : null;
    out[p].estimado = est ? est.valor : null;
    out[p].final = fin ? fin.valor : null;
  });
  return Object.keys(out).sort().reverse().map(function (p) { return out[p]; });
}

/** Linhas do Excel (TAP e UF, lidas a partir de A1) → grade da aba "Roaming AAAAMM" do Devedor: TAP em A:L desde a linha 1; UF (colunas B:G) em O:T a partir da linha 3, como nas abas anteriores. */
function Roam_gradeDevedor(abaTap, abaUf) {
  var tap = (abaTap ? abaTap.linhas : []).map(function (l) { var o = (l || []).slice(0, 12); while (o.length < 12) o.push(''); return o; });
  while (tap.length && tap[tap.length - 1].every(function (x) { return x === '' || x === null; })) tap.pop();
  var uf = [];
  (abaUf ? abaUf.linhas : []).forEach(function (l) {
    var o = (l || []).slice(1, 7); while (o.length < 6) o.push('');
    if (o.some(function (x) { return x !== '' && x !== null; }) || uf.length) uf.push(o);   // linhas em branco do topo ficam fora
  });
  while (uf.length && uf[uf.length - 1].every(function (x) { return x === '' || x === null; })) uf.pop();
  return { tap: tap, uf: uf };
}

// ---- Apps Script: leitura e gravação ------------------------------------------------

function Roam_lerAba() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_ROAMING'));
  if (!aba || aba.getLastRow() < 2) return { aba: aba, regs: [] };
  return { aba: aba, regs: Roam_registros(aba.getRange(2, 1, aba.getLastRow() - 1, ROAM_CAB.length).getValues()) };
}

/** Bytes do txt → texto. UTF-16 LE (com BOM FF FE) é o formato da TIM; outros caem em UTF-8. */
function Roam_textoDeBytes(bytes) {
  var b0 = bytes[0] & 0xFF, b1 = bytes[1] & 0xFF, blob = Utilities.newBlob(bytes);
  if (b0 === 0xFF && b1 === 0xFE) return blob.getDataAsString('UTF-16LE').replace(/^﻿/, '');
  if (b0 === 0xFE && b1 === 0xFF) return blob.getDataAsString('UTF-16BE').replace(/^﻿/, '');
  return blob.getDataAsString('UTF-8');
}

/** Linha da Roaming/TIM no Controle e o plano para a coluna J. Não grava. */
function Roam_planoControle(periodo, valor, esperado) {
  var d = Controle_lerSemMemo(), item = Object.assign({ periodo: String(periodo) }, ROAM_ITEM), a = Controle_acharLinha(d, item), avisos = [], erros = [];
  var fmt = function (n) { return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  if (a.idx === -1) {
    if (a.bloco) { erros.push({ codigo: 'CONTROLE_LINHA_AUSENTE', mensagem: 'O bloco ' + periodo + ' do Controle não tem a linha BRISANET · ROAMING · TIM. Adicione a linha e confira de novo.' }); return { erros: erros, avisos: avisos }; }
    var m = Controle_modeloBloco(Controle_blocos(d), periodo);
    if (!m) { erros.push({ codigo: 'CONTROLE_BLOCO_AUSENTE', mensagem: 'O Controle não tem o mês ' + periodo + ' nem um mês anterior para copiar.' }); return { erros: erros, avisos: avisos }; }
    if (Controle_acharLinha(d, Object.assign({}, item, { periodo: m.periodo })).idx === -1) erros.push({ codigo: 'CONTROLE_LINHA_AUSENTE', mensagem: 'O mês modelo ' + m.periodo + ' não tem a linha ROAMING · TIM.' });
    avisos.push({ id: 'CONTROLE_CRIAR_BLOCO:' + periodo, mensagem: 'O Controle ainda não tem o mês ' + Persist_nomeMes(periodo) + ' (' + periodo + '). Ao aprovar, o sistema cria o bloco copiando ' + m.periodo + ' e depois grava a coluna J.' });
    return { erros: erros, avisos: avisos, criarBloco: true, rotulo: 'J (linha nova de ' + periodo + ')', atual: 0, novo: -valor };
  }
  var linha = CTRL_PRIM + a.idx, bruto = d.v[a.idx][CTRL_COL_J - 1], atual = Rel_textoControle(bruto) === '' ? 0 : Math.abs(Rel_valorControle(bruto));
  var rot = Controle_a1(linha, CTRL_COL_J) + ' (BRISANET ROAMING → TIM)';
  if (Math.abs(atual) >= 0.005 && Math.abs(atual - valor) >= 0.005 && Math.abs(atual - (esperado || 0)) >= 0.005) {
    avisos.push({ id: 'CONTROLE_SOBRESCREVE:' + Controle_a1(linha, CTRL_COL_J), mensagem: 'Controle ' + rot + ' já tem R$ ' + fmt(-atual) + ', que não veio deste sistema. Aprovar troca por R$ ' + fmt(-valor) + '.' });
  }
  return { erros: erros, avisos: avisos, linha: linha, rotulo: rot, atual: -atual, novo: -valor };
}

/** Grava J (negativo) e F da linha Roaming/TIM do período. Cria o bloco do mês se faltar. Chamar no lock. */
function Roam_gravarControle(periodo, valor, criarBloco) {
  var logs = [];
  if (criarBloco) logs.push(Controle_criarBloco(String(periodo)));
  var d = Controle_lerSemMemo(), a = Controle_acharLinha(d, Object.assign({ periodo: String(periodo) }, ROAM_ITEM));
  if (a.idx === -1) throw new Error('Linha BRISANET · ROAMING · TIM de ' + periodo + ' não encontrada no Controle.');
  var linha = CTRL_PRIM + a.idx, antes = d.v[a.idx][CTRL_COL_J - 1];
  d.aba.getRange(linha, CTRL_COL_J).setValue(valor === null ? '' : -Math.abs(valor));
  d.aba.getRange(linha, CTRL_COL_F).setValue(new Date());
  logs.push('Controle ' + Controle_a1(linha, CTRL_COL_J) + ': ' + (antes === '' ? '(vazio)' : antes) + ' → ' + (valor === null ? '(vazio)' : (-Math.abs(valor)).toFixed(2)) + '; F = data de hoje.');
  return logs;
}

/** Grava a versão nova (anteriores ATIVAS → SUBSTITUIDO). Chamar no lock. */
function Roam_gravarVersao(periodo, dados) {
  var aba = Persist_aba(Config_obter('ABA_ROAMING'), ROAM_CAB), l = Roam_lerAba(), p = Roam_novaVersao(l.regs, periodo, dados);
  p.substituidas.forEach(function (linha) { aba.getRange(linha, ROAM_COL.status + 1).setValue('SUBSTITUIDO'); });
  var n = p.nova, linhaNova = ROAM_CAB.map(function (c) { return n[c] === undefined ? '' : n[c]; });
  aba.getRange(aba.getLastRow() + 1, 1, 1, ROAM_CAB.length).setValues([linhaNova]);
  return n;
}

/**
 * Cria a aba "Roaming AAAAMM" no Devedor a partir do Excel final. Usa a última aba "Roaming AAAAMM" anterior como modelo
 * (formatação), limpa o conteúdo e grava os valores. Se a aba já existe, ela é renomeada (nada é apagado). Chamar no lock.
 */
function Roam_gravarDevedor(periodo, leitura) {
  var ss = Devedor_planilha(), nome = 'Roaming ' + periodo, logs = [], g = Roam_gradeDevedor(leitura.abaTap, leitura.abaUf);
  var velha = ss.getSheetByName(nome);
  if (velha) {
    var novoNome = nome + ' (substituída ' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd-MM HH:mm') + ')';
    velha.setName(novoNome); logs.push('Devedor: aba "' + nome + '" já existia e foi renomeada para "' + novoNome + '".');
  }
  var modelo = '';
  ss.getSheets().forEach(function (s) { var m = /^Roaming (\d{6})$/.exec(s.getName()); if (m && m[1] < String(periodo) && m[1] > modelo) modelo = m[1]; });
  var aba;
  if (modelo) {
    var src = ss.getSheetByName('Roaming ' + modelo);
    aba = ss.insertSheet(nome, src.getIndex(), { template: src });
    aba.getDataRange().clearContent();
  } else aba = ss.insertSheet(nome);
  if (g.tap.length) aba.getRange(1, 1, g.tap.length, 12).setValues(g.tap);
  if (g.uf.length) aba.getRange(3, 15, g.uf.length, 6).setValues(g.uf);
  var hdr = g.tap.map(function (l) { return l.some(function (x) { return /Sequencia TAP File/i.test(String(x)); }); }).indexOf(true);
  if (hdr !== -1 && g.tap.length > hdr + 1) aba.getRange(hdr + 2, 5, g.tap.length - hdr - 1, 3).setNumberFormat('dd/mm/yyyy hh:mm:ss');   // datas vêm como número de série
  logs.push('Devedor: aba "' + nome + '" criada' + (modelo ? ' no layout de "Roaming ' + modelo + '"' : ' em branco (sem aba Roaming anterior)') + ': ' + g.tap.length + ' linhas de TAP e ' + g.uf.length + ' do quadro por UF.');
  return logs;
}

// ---- Busca no e-mail (v0.13.1) ---------------------------------------------------------
// O Roaming entra como mais uma linha da busca da Nova conferência (Automacao.gs). Dois e-mails:
//   final      : assunto "DECLARAÇÃO ROAMING NACIONAL GSM BRISANET - NOVEMBRO/2026", anexo .xlsx
//   estimativa : assunto "(Fwd:) TRAFFIC OVERVIEW LAST MONTH", anexo .txt; o assunto não tem o mês, então vale o
//                e-mail recebido no mês seguinte ao período (o mais recente).
// Achou a declaração → valor final. Só o txt → estimativa. O Excel é lido no navegador (SheetJS), como no upload:
// a prévia manda o anexo para a tela, que devolve as abas em api_autoRoaming.

/** AAAAMM + n meses. */
function Roam_somarMes(p, n) {
  var a = parseInt(String(p).substring(0, 4), 10), m = parseInt(String(p).substring(4, 6), 10) - 1 + n;
  a += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
  return a + (m < 10 ? '0' : '') + m;
}

/** Consultas do Gmail para o período. */
function Roam_consultas(periodo) {
  var mes = AUTO_MESES[parseInt(String(periodo).substring(4, 6), 10) - 1], semAc = mes.normalize('NFD').replace(/[̀-ͯ]/g, '');
  var d = function (p) { return p.substring(0, 4) + '/' + p.substring(4, 6) + '/01'; };
  return {
    final: 'subject:(DECLARACAO OR DECLARAÇÃO) subject:(ROAMING) subject:(NACIONAL) subject:(BRISANET) subject:(' + (mes === semAc ? mes : mes + ' OR ' + semAc) + ') ' +
      String(periodo).substring(0, 4) + ' has:attachment',
    txt: 'subject:(TRAFFIC OVERVIEW) has:attachment after:' + d(Roam_somarMes(periodo, 1)) + ' before:' + d(Roam_somarMes(periodo, 2))
  };
}

/** O assunto é da declaração deste período? / é o TRAFFIC OVERVIEW? */
function Roam_assuntoFinal(assunto, periodo) {
  var a = Auto_limpar(assunto), mes = Auto_limpar(AUTO_MESES[parseInt(String(periodo).substring(4, 6), 10) - 1]);
  return a.indexOf('DECLARACAOROAMINGNACIONAL') !== -1 && a.indexOf('BRISANET') !== -1 && a.indexOf(mes + String(periodo).substring(0, 4)) !== -1;
}
function Roam_assuntoTxt(assunto) { return Auto_limpar(assunto).indexOf('TRAFFICOVERVIEWLASTMONTH') !== -1; }

/** E-mail mais recente que bate com o assunto e tem anexo com a extensão. { msgId, assunto, data, nome, blob } ou null. */
function Roam_buscarEmail(consulta, bate, ext) {
  var threads = GmailApp.search(consulta, 0, 10), achado = null;
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (!bate(m.getSubject())) return;
      var an = m.getAttachments().filter(function (x) { return ext.test(x.getName()); })[0];
      if (!an || (achado && achado._quando >= m.getDate().getTime())) return;
      achado = { msgId: m.getId(), assunto: m.getSubject(), data: Utilities.formatDate(m.getDate(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'),
        nome: an.getName(), blob: an.copyBlob(), _quando: m.getDate().getTime() };
    });
  });
  if (achado) delete achado._quando;
  return achado;
}

/** Linha do Roaming na tela da busca a partir da análise (Api_roamAnalisar). */
function Roam_telaBusca(base, a) {
  var t = Object.assign({}, base, { etapa: a.etapa, valor: a.valor, arquivo: a.arquivo, hash: a.hash, resumo: a.resumo, grava: a.grava,
    erros: a.erros.map(function (e) { return e.mensagem; }), avisos: a.avisos.map(function (x) { return { id: x.id, mensagem: x.mensagem }; }) });
  var cod = a.erros.map(function (e) { return e.codigo; });
  if (a.etapa === 'FINAL' && a.periodo !== base.periodo) { t.status = 'ERRO'; t.erros = ['O Excel é de ' + a.periodo + ', não de ' + base.periodo + '.']; }
  else if (cod.indexOf('ROAM_DUPLICADO') !== -1) { t.status = 'JA_NO_SISTEMA'; t.motivo = 'Este ' + (a.etapa === 'FINAL' ? 'valor final' : 'txt') + ' já está no sistema.'; }
  else if (cod.indexOf('ROAM_JA_FINAL') !== -1) { t.status = 'JA_NO_SISTEMA'; t.motivo = 'O valor final (ou correção) já está gravado; o txt não substitui. Para mudar, use Corrigir.'; }
  else if (a.erros.length) t.status = 'ERRO';
  else t.status = 'APROVAR';
  return t;
}

/**
 * Linha do Roaming na prévia da busca. null quando o Controle não tem a linha ROAMING / TIM no período.
 * Final achado: devolve lerExcel (base64) para a tela ler e chamar api_autoRoaming. Só txt: já devolve a conferência.
 */
function Roam_previaBusca(periodo) {
  var d = Controle_ler(), ach = Controle_acharLinha(d, Object.assign({ periodo: String(periodo) }, ROAM_ITEM));
  if (ach.idx === -1) return null;
  var bruto = d.v[ach.idx][CTRL_COL_J - 1], vazia = Rel_textoControle(bruto) === '', regs = Roam_lerAba().regs, ativo = Roam_ativo(regs, periodo);
  var base = { periodo: String(periodo), linha: CTRL_PRIM + ach.idx, atual: vazia ? null : Math.abs(Rel_valorControle(bruto)),
    vigente: ativo ? { etapa: ativo.etapa, valor: ativo.valor, versao: ativo.versao, id: ativo.id } : null };
  var q = Roam_consultas(periodo), fin = null, txt = null;
  try {
    fin = Roam_buscarEmail(q.final, function (s) { return Roam_assuntoFinal(s, periodo); }, /\.xlsx?$/i);
    if (!fin) txt = Roam_buscarEmail(q.txt, Roam_assuntoTxt, /\.txt$/i);
  } catch (e) { return Object.assign(base, { status: 'ERRO', erros: ['Falha no Gmail: ' + e.message], avisos: [] }); }
  var em = fin || txt;
  if (!em) return Object.assign(base, { status: 'NAO_ACHOU', erros: [], avisos: [],
    motivo: 'Nem a declaração da TIM ("DECLARAÇÃO ROAMING NACIONAL GSM BRISANET - ' + AUTO_MESES[parseInt(String(periodo).substring(4, 6), 10) - 1].toUpperCase() + '/' +
      String(periodo).substring(0, 4) + '") nem o "TRAFFIC OVERVIEW LAST MONTH" recebido em ' + Roam_somarMes(periodo, 1) + ' foram achados no Gmail de ' + (Auto_conta() || 'quem está usando') + '.' });
  base.email = { assunto: em.assunto, data: em.data }; base.ref = { nome: em.nome, msgId: em.msgId };
  if (fin) return Object.assign(base, { status: 'LER_EXCEL', etapa: 'FINAL', lerExcel: Utilities.base64Encode(fin.blob.getBytes()) });
  return Roam_telaBusca(base, Api_roamAnalisar({ etapa: 'ESTIMADO', periodo: periodo, arquivo: { nome: em.nome, base64: Utilities.base64Encode(em.blob.getBytes()) } }));
}

/** Conferência do Excel final, com as abas lidas no navegador. dados = { ref, planilha, base }. Não grava. */
function api_autoRoaming(periodo, dados) {
  try {
    Api_exigirAutorizado();
    var blob = Auto_blobRef(dados.ref, {});
    var a = Api_roamAnalisar({ etapa: 'FINAL', periodo: periodo, arquivo: { nome: dados.ref.nome, base64: Utilities.base64Encode(blob.getBytes()), planilha: dados.planilha } });
    return { ok: true, roaming: Roam_telaBusca(dados.base, a) };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Correção manual pela linha do Roaming na busca. aceites = null: só confere. Com aceites: grava (lock). */
function api_autoRoamingCorrigir(periodo, valor, motivo, aceites) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado(), payload = { etapa: 'MANUAL', periodo: String(periodo), valor: valor, motivo: motivo };
    if (aceites) { if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' }; temLock = true; }
    var a = Api_roamAnalisar(payload);
    var r = { ok: true, valor: a.valor, erros: a.erros.map(function (e) { return e.mensagem; }), avisos: a.avisos.map(function (x) { return { id: x.id, mensagem: x.mensagem }; }), grava: a.grava };
    if (!aceites) return r;
    if (a.erros.length) return { ok: false, erro: r.erros.join(' ') };
    if (a.avisos.some(function (x) { return aceites.indexOf(x.id) === -1; })) return { ok: false, erro: 'Falta o "li e aceito". Confira de novo.' };
    var g = Api_roamGravar(a, email, motivo);
    return { ok: true, gravado: true, id: g.id, logs: g.logs, valor: a.valor };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally { if (temLock) lock.releaseLock(); }
}

/**
 * Grava o Roaming marcado na busca (chamado por api_autoAprovar, dentro do lock). rm = { etapa, ref, planilha?, hash, valor, aceito }.
 * Refaz a conferência com o anexo da mensagem achada e só grava se o arquivo e o valor são os da prévia. Devolve { gravada } ou { pulada }.
 */
function Roam_aprovarBusca(periodo, rm, email, cacheMsg) {
  var blob = Auto_blobRef(rm.ref, cacheMsg);
  var a = Api_roamAnalisar({ etapa: rm.etapa, periodo: periodo, arquivo: { nome: rm.ref.nome, base64: Utilities.base64Encode(blob.getBytes()), planilha: rm.planilha } });
  var t = Roam_telaBusca({ periodo: String(periodo) }, a);
  if (t.status !== 'APROVAR') return { pulada: 'Roaming TIM: ' + (t.motivo || t.erros.join(' | ') || t.status) };
  if (rm.hash && a.hash !== rm.hash) return { pulada: 'Roaming TIM: o arquivo mudou desde a prévia. Busque de novo.' };
  if (Math.abs(a.valor - Number(rm.valor)) >= 0.005) return { pulada: 'Roaming TIM: o valor mudou desde a prévia. Busque de novo.' };
  if (a.avisos.length && !rm.aceito) return { pulada: 'Roaming TIM: ' + a.avisos.length + ' aviso(s) sem "li e aceito".' };
  var g = Api_roamGravar(a, email, '');
  return { gravada: 'TIM ROAMING (' + (a.etapa === 'FINAL' ? 'valor final' : 'estimativa') + ') · J = ' + Auto_brl(-a.valor).replace('R$ ', '') + ' · ' + g.id, logs: g.logs };
}

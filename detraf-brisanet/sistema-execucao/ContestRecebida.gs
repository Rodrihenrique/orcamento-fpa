// ==============================================================================
// CONTESTAÇÕES RECEBIDAS pela busca no e-mail (v0.14.0, esboço v24).
//
// A operadora contesta o DETRAF da brisanet (lado RELACIONADA, colunas O = valor negativo e P = retenção do Controle).
// Entram na mesma busca no e-mail da Nova conferência, como o Roaming, e gravam pelo cadastro de contestações
// que já existe (Contestacao.gs: aba Contestacoes versionada + O/P do Controle). Nada grava sem o Aprovar.
//
// E-mails conhecidos (11/12/2026):
//   TIM : "CONTESTAÇÃO - TIM S.A E BRISANET - LOCAL TU_RL - CICLO [112026]" (ciclo = período), ZIP com o xlsx do formulário
//         (aba FORMULÁRIO: CARTA REFERÊNCIA, CICLO, TIPO DE SERVIÇO, linhas por EOT, TOTAL CONTESTADO) e a carta PDF.
//         Corpo: "no valor total de R$ 4.363,27 (...), não serão retidos financeiramente no Encontro de Contas".
//   SURF: "Contestação_Surf_DETRAF_SMP_BRISANET_122026" (mês do ENVIO = período + 1), xlsx com as abas Contestação,
//         Expectativa e Detraf Brisanet. As fórmulas vêm SEM valor salvo: o sistema recalcula a conta da Surf
//         (por par credora × devedora: MAX(0, Faturado Brisanet − soma da Expectativa Surf)).
//         Corpo: tabela "Valor Contestado | Valor com Retenção | Valor sem Retenção".
//   VIVO: "CONTESTAÇÃO TBRA X BRISANET - 10.2026" (MM.AAAA = período). Corpo sem valor nem retenção. Anexos: carta CT em .docx
//         (número da CT e "contestamos SEM RETENÇÃO"; o quadro de valores é IMAGEM, não dá para ler) e a base .xlsx
//         (aba Contest: A2 = período; bloco "VU-M" por EOT: TBRA Minutos/VB × BRISANET Minutos/VB × Diferença; linha TOTAL).
//         Valor = soma da Diferença VB de todas as EOTs (negativa desconta) — Rodrigo, 14/12/2026.
//   CLARO: "DETRAF BRISANET MOVEL - CLARO LOCAL - SETEMBRO/ 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO" (B&K) e
//         "DETRAF BRISANET_MOVEL - CLARO_SMS - setembro / 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO" (SMS). Mês do assunto = período
//         (o corpo da carta cita o mês do tráfego, um antes: ignorado — Rodrigo, 14/12/2026). Só a carta CT em PDF (texto, sem OCR),
//         lida no navegador com pdf.js: nº "CT-GNI-7460/ 2026", "Assunto: Contestação DETRAF Claro X BRISANET SMP/B&K - setembro/ 2026",
//         "Valor para Contestação Com|Sem Retenção: R$ 9.292,00 (extenso)". Uma carta por tipo, nunca com e sem retenção juntos.
//   OI  : "Contestação OI_SA x BRISANET - STFC/TU-RL - Outubro/2026" e "Contestação OI_SA x BRISANET_MOVEL - SMP LD/VUM - Outubro/2026"
//         (mês = período). ZIP com o xls "CO-BRISANET…-AAAA-NNNNN" (aba CONTESTACAO: "Mês de Tráfego: AAAAMM", linhas por UF com
//         Categoria/Remuneração e Valor Contestado / Com Retenção / Sem Retenção, linha "Total Geral"), a carta CT .rtf
//         (protocolo "CT/OI/GRFO/03766/2026") e às vezes o CSV da expectativa. Corpo: tabela Valor Contestado | Com | Sem Retenção.
// Regras (Rodrigo, 11/12/2026): retenção vem do corpo do e-mail; valor do corpo tem que bater com o arquivo (senão erro);
// situação inicial EM ESPERA; linha do Controle pelo tipo de serviço (CR_LINHAS no Config.gs).
// O Excel é lido no navegador (SheetJS), como no upload e no Roaming: a prévia manda o xlsx para a tela, que devolve as abas.
// ==============================================================================

var CR_MESES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];

// ---- Funções puras ----------------------------------------------------------------

/** "202611" → "112026" (como vem no assunto). */
function CR_mmaaaa(p) { p = String(p); return p.substring(4, 6) + p.substring(0, 4); }

/** AAAAMM + n meses. */
function CR_somarMes(p, n) {
  var a = parseInt(String(p).substring(0, 4), 10), m = parseInt(String(p).substring(4, 6), 10) - 1 + n;
  a += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
  return a + (m < 10 ? '0' : '') + m;
}

/** Texto sem acento, maiúsculo, sem espaço nem separador (mesma limpeza da busca dos DETRAF). */
function CR_limpar(t) { return String(t === null || t === undefined ? '' : t).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s\-\/\_\.]/g, ''); }
function CR_norm(t) { return String(t === null || t === undefined ? '' : t).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }

/** Operadora do assunto, se for e-mail de contestação recebida do período. 'TIM' | 'VIVO' | 'OI' | 'CLARO' | 'SURF' | ''. */
function CR_operadoraDoAssunto(assunto, periodo) {
  var a = CR_limpar(assunto);
  if (a.indexOf('CONTESTACAO') === -1 || a.indexOf('BRISANET') === -1) return '';
  if (a.indexOf('TIM') !== -1 && a.indexOf('CICLO') !== -1 && a.indexOf(CR_mmaaaa(periodo)) !== -1) return 'TIM';
  // VIVO: "CONTESTAÇÃO TBRA X BRISANET - 10.2026" (o ponto some na limpeza: 102026).
  if ((a.indexOf('TBRA') !== -1 || a.indexOf('VIVO') !== -1 || a.indexOf('TELEFONICA') !== -1) && a.indexOf(CR_mmaaaa(periodo)) !== -1) return 'VIVO';
  // OI: "Contestação OI_SA x BRISANET[_MOVEL] - <tipo> - Outubro/2026" (mês por extenso = período).
  if (a.indexOf('OISA') !== -1 && a.indexOf(CR_MESES[Number(String(periodo).substring(4, 6)) - 1] + String(periodo).substring(0, 4)) !== -1) return 'OI';
  // CLARO: "... CLARO LOCAL|CLARO_SMS - SETEMBRO/ 2026 - CARTA CONTESTAÇÃO ..." (mês por extenso = período).
  if (a.indexOf('CLARO') !== -1 && a.indexOf('CARTA') !== -1 && a.indexOf(CR_MESES[Number(String(periodo).substring(4, 6)) - 1] + String(periodo).substring(0, 4)) !== -1) return 'CLARO';
  // SURF: o assunto traz o mês do envio (período + 1); aceita também o próprio período. O período real vem do arquivo.
  if (a.indexOf('SURF') !== -1 && a.indexOf('DETRAF') !== -1 &&
      (a.indexOf(CR_mmaaaa(CR_somarMes(periodo, 1))) !== -1 || a.indexOf(CR_mmaaaa(periodo)) !== -1)) return 'SURF';
  return '';
}

/** Número de célula ou texto ("R$ 3.038,18", "3038.18", 3038.18). NaN se não for número. */
function CR_num(v) {
  if (typeof v === 'number') return v;
  var s = String(v === null || v === undefined ? '' : v).replace(/R\$/i, '').replace(/\s/g, '');
  if (!s) return NaN;
  if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
}
function CR_cent(v) { var n = CR_num(v); return isNaN(n) ? NaN : Math.round(n * 100); }
function CR_r2(c) { return Math.round(c) / 100; }
/** 1234.5 → "1.234,50" (padrão das mensagens). */
function CR_fmt(v) { var n = Number(v), p = Math.abs(n).toFixed(2).split('.'); return (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1]; }

/**
 * Divergência que pode ser erro de digitação (Rodrigo, 14/12/2026): não trava; o usuário escolhe qual valor/retenção vale e
 * aceita, ou reprova. tipo: 'VALOR' (opções em reais), 'RETENCAO' (opções 'Sim'/'Não') ou 'CONFERENCIA' (só aceitar).
 * opcoes = [{ valor, origem }].
 */
function CR_div(l, tipo, mensagem, opcoes) { (l.divs = l.divs || []).push({ tipo: tipo, mensagem: mensagem, opcoes: opcoes || [] }); }

/** Junta as divergências em decisões: uma por tipo, opções sem repetir (mesmo valor junta as origens). */
function CR_decisoes(divs) {
  var ordem = ['VALOR', 'RETENCAO', 'CONFERENCIA'], por = {};
  (divs || []).forEach(function (d) {
    var x = por[d.tipo] || (por[d.tipo] = { id: d.tipo, mensagens: [], opcoes: [] });
    if (x.mensagens.indexOf(d.mensagem) === -1) x.mensagens.push(d.mensagem);
    d.opcoes.forEach(function (o) {
      if (o.valor === null || o.valor === undefined || o.valor === '') return;
      var ja = x.opcoes.filter(function (y) { return CR_mesmaOpcao(d.tipo, y.valor, o.valor); })[0];
      if (ja) { if (ja.origem.indexOf(o.origem) === -1) ja.origem += ' · ' + o.origem; } else x.opcoes.push({ valor: o.valor, origem: o.origem });
    });
  });
  return ordem.filter(function (k) { return por[k]; }).map(function (k) { return por[k]; });
}
function CR_mesmaOpcao(tipo, a, b) { return tipo === 'VALOR' ? Math.round(Number(a) * 100) === Math.round(Number(b) * 100) : String(a) === String(b); }

/** Aba pelo início do nome normalizado ("FORMULARIO", "CONTESTACAO", "EXPECTATIVA"). */
function CR_aba(abas, prefixo) {
  var nomes = Object.keys(abas || {});
  for (var i = 0; i < nomes.length; i++) if (CR_norm(nomes[i]).indexOf(prefixo) === 0) return abas[nomes[i]];
  return null;
}

/** Primeiro valor não vazio à direita de uma célula com o rótulo (linha inteira). */
function CR_aDireita(linhas, rotulo) {
  for (var i = 0; i < linhas.length; i++) {
    var r = linhas[i] || [];
    for (var j = 0; j < r.length; j++) {
      if (CR_norm(r[j]).replace(/:$/, '') !== rotulo) continue;
      for (var k = j + 1; k < r.length; k++) if (String(r[k] === null || r[k] === undefined ? '' : r[k]).trim() !== '') return { valor: r[k], linha: i, col: k };
    }
  }
  return null;
}

/** "11/2026" → "202611". */
function CR_cicloParaPeriodo(c) { var m = String(c || '').match(/(\d{1,2})\s*\/\s*(\d{4})/); return m ? m[2] + ('0' + m[1]).slice(-2) : ''; }

/**
 * Formulário de contestação da TIM (aba FORMULÁRIO). abas = { nome: [[células]] } (SheetJS, a partir de A1).
 * Devolve { protocolo, carta, periodo, tipoServico, contestado, linhas:[{eot, eotContestada, valor}], somaLinhas, total, erros }.
 */
function CR_lerTim(abas) {
  var out = { operadora: 'TIM', protocolo: '', carta: '', periodo: '', tipoServico: '', contestado: '', linhas: [], somaLinhas: 0, total: null, erros: [] };
  var f = CR_aba(abas, 'FORMULARIO');
  if (!f) { out.erros.push('O xlsx da TIM não tem a aba FORMULÁRIO.'); return out; }
  var carta = CR_aDireita(f, 'CARTA REFERENCIA'), ciclo = CR_aDireita(f, 'CICLO'), tipo = CR_aDireita(f, 'TIPO DE SERVICO');
  var grupo = CR_aDireita(f, 'GRUPO CONTESTADO'), total = CR_aDireita(f, 'TOTAL CONTESTADO');
  out.carta = carta ? String(carta.valor).trim() : '';
  out.protocolo = out.carta.split('_')[0];
  out.periodo = ciclo ? CR_cicloParaPeriodo(ciclo.valor) : '';
  out.tipoServico = tipo ? CR_norm(tipo.valor) : '';
  out.contestado = grupo ? CR_norm(grupo.valor) : '';
  if (!out.protocolo) out.erros.push('FORMULÁRIO sem CARTA REFERÊNCIA (número da CT).');
  if (!/^\d{6}$/.test(out.periodo)) out.erros.push('FORMULÁRIO sem CICLO no formato MM/AAAA.');
  if (!out.tipoServico) out.erros.push('FORMULÁRIO sem TIPO DE SERVIÇO.');
  // Linhas por EOT: cabeçalho com "DIFERENÇA VALOR"; dados até a linha "Totais".
  var hdr = -1, cDif = -1, cEot = -1, cCont = -1;
  for (var i = 0; i < f.length && hdr === -1; i++) (f[i] || []).forEach(function (x, j) {
    var n = CR_norm(x);
    if (n === 'DIFERENCA VALOR') { hdr = i; cDif = j; }
    if (n.indexOf('EOT ') === 0 && n !== 'EOT CONTESTADA' && cEot === -1) cEot = j;
    if (n === 'EOT CONTESTADA') cCont = j;
  });
  var soma = 0;
  if (hdr === -1) out.erros.push('FORMULÁRIO sem a coluna DIFERENÇA VALOR.');
  else for (var k = hdr + 1; k < f.length; k++) {
    var r = f[k] || [], prim = (r.filter(function (x) { return String(x === null || x === undefined ? '' : x).trim() !== ''; })[0]);
    if (prim === undefined) continue;
    if (/^TOTAIS?$/.test(CR_norm(prim)) || /TOTAL CONTESTADO/.test(CR_norm(r.join(' ')))) break;
    var c = CR_cent(r[cDif]);
    if (isNaN(c)) { out.erros.push('FORMULÁRIO linha ' + (k + 1) + ': DIFERENÇA VALOR não é número (' + r[cDif] + ').'); continue; }
    soma += c;
    out.linhas.push({ eot: cEot === -1 ? '' : String(r[cEot]), eotContestada: cCont === -1 ? '' : String(r[cCont]), valor: CR_r2(c) });
  }
  out.somaLinhas = CR_r2(soma);
  var t = total ? CR_cent(total.valor) : NaN;
  if (isNaN(t)) out.erros.push('FORMULÁRIO sem TOTAL CONTESTADO.');
  else {
    out.total = CR_r2(t);
    if (hdr !== -1 && Math.abs(t - soma) > 0) CR_div(out, 'VALOR', 'Soma das EOTs (' + CR_fmt(out.somaLinhas) + ') diferente do TOTAL CONTESTADO (' + CR_fmt(out.total) + ').',
      [{ valor: out.total, origem: 'TOTAL CONTESTADO do formulário' }, { valor: out.somaLinhas, origem: 'soma das EOTs (DIFERENÇA VALOR)' }]);
  }
  return out;
}

/**
 * Planilha de contestação da SURF (abas Contestação e Expectativa). Recalcula: por par credora × devedora da aba Contestação,
 * contestado = MAX(0, Faturado Brisanet (Valor) − Σ Expectativa (VL_LIQUIDO + VL_COFINS_PIS + VL_ICMS) do par).
 * Devolve { protocolo, periodo, tipoServico, pares:[{credora, devedora, brisanet, surf, contestado}], total, totalArquivo, erros }.
 */
function CR_lerSurf(abas) {
  var out = { operadora: 'SURF', protocolo: '', carta: '', periodo: '', tipoServico: 'SMP', pares: [], total: null, totalArquivo: null, faturado: 0, expectativa: 0, erros: [] };
  var c = CR_aba(abas, 'CONTESTACAO'), e = CR_aba(abas, 'EXPECTATIVA');
  if (!c || !e) { out.erros.push('O xlsx da SURF precisa das abas Contestação e Expectativa.'); return out; }
  // Expectativa: cabeçalho na 1ª linha com nomes de coluna.
  var he = (e[0] || []).map(CR_norm), ix = function (n) { return he.indexOf(n); };
  var eC = ix('CD_EOT_CREDORA'), eD = ix('CD_EOT_DEVEDORA'), eRef = ix('DT_REF'), eL = ix('VL_LIQUIDO'), eP = ix('VL_COFINS_PIS'), eI = ix('VL_ICMS');
  if ([eC, eD, eL, eP, eI].indexOf(-1) !== -1) { out.erros.push('Aba Expectativa sem as colunas CD_EOT_CREDORA, CD_EOT_DEVEDORA, VL_LIQUIDO, VL_COFINS_PIS e VL_ICMS.'); return out; }
  var exp = {}, refs = {};
  for (var i = 1; i < e.length; i++) {
    var r = e[i] || [], k = CR_norm(r[eC]) + '|' + CR_norm(r[eD]);
    if (!CR_norm(r[eC])) continue;
    var v = [eL, eP, eI].reduce(function (s, j) { var x = CR_cent(r[j]); return s + (isNaN(x) ? 0 : x); }, 0);
    exp[k] = (exp[k] || 0) + v;
    if (eRef !== -1 && String(r[eRef]).trim()) refs[String(r[eRef]).trim().replace(/\.0+$/, '')] = 1;
  }
  // Período: DT_REF da Expectativa (único); senão o texto "Referência novembro/2026" da aba Contestação.
  var rs = Object.keys(refs).filter(function (x) { return /^\d{6}$/.test(x); });
  if (rs.length === 1) out.periodo = rs[0];
  else {
    var txt = CR_norm(c.map(function (l) { return (l || []).join(' '); }).join(' ')), m = txt.match(/REFERENCIA ([A-Z]+)\s*\/\s*(\d{4})/);
    if (m && CR_MESES.indexOf(m[1]) !== -1) out.periodo = m[2] + ('0' + (CR_MESES.indexOf(m[1]) + 1)).slice(-2);
  }
  if (!/^\d{6}$/.test(out.periodo)) out.erros.push('Não achei o período na planilha da SURF (DT_REF da Expectativa ou "Referência mês/ano").');
  // Contestação: linha de cabeçalho com Credora | Devedora | ... | Valor (1º = Faturado Brisanet) ... | Valor contestado.
  var h = -1, cVal = -1, cCont = -1;
  for (var a = 0; a < c.length && h === -1; a++) {
    var hr = (c[a] || []).map(CR_norm);
    if (hr[0] === 'CREDORA' && hr[1] === 'DEVEDORA') { h = a; cVal = hr.indexOf('VALOR'); cCont = hr.indexOf('VALOR CONTESTADO'); }
  }
  if (h === -1 || cVal === -1) { out.erros.push('Aba Contestação sem o cabeçalho Credora | Devedora | … | Valor.'); return out; }
  var total = 0, fat = 0, ex = 0;
  for (var b = h + 1; b < c.length; b++) {
    var l = c[b] || [], cr = CR_norm(l[0]);
    if (!cr) continue;
    if (cr === 'TOTAL') { var ta = CR_cent(l[cCont]); if (cCont !== -1 && !isNaN(ta)) out.totalArquivo = CR_r2(ta); break; }
    var br = CR_cent(l[cVal]);
    if (isNaN(br)) { out.erros.push('Aba Contestação linha ' + (b + 1) + ': valor faturado brisanet não é número (' + l[cVal] + ').'); continue; }
    var su = exp[cr + '|' + CR_norm(l[1])] || 0, ct = Math.max(0, br - su);
    fat += br; ex += su; total += ct;
    out.pares.push({ credora: cr, devedora: CR_norm(l[1]), brisanet: CR_r2(br), surf: CR_r2(su), contestado: CR_r2(ct) });
  }
  out.total = CR_r2(total); out.faturado = CR_r2(fat); out.expectativa = CR_r2(ex);
  if (out.totalArquivo !== null && Math.abs(out.totalArquivo - out.total) >= 0.005)
    CR_div(out, 'VALOR', 'Total contestado salvo no arquivo (' + CR_fmt(out.totalArquivo) + ') diferente do recálculo (' + CR_fmt(out.total) + ').',
      [{ valor: out.total, origem: 'recálculo da planilha (por par)' }, { valor: out.totalArquivo, origem: 'total salvo no arquivo' }]);
  out.protocolo = 'SURF-' + out.periodo + '-' + out.tipoServico;   // a SURF não manda número: protocolo fixo por mês e tipo (não duplica)
  return out;
}

/**
 * Base de contestação da VIVO (aba Contest). abas = { nome: [[células]] } (SheetJS, a partir de A1).
 * Bloco "VU-M": linha de grupos (TBRA | BRISANET | Diferença), linha EOT | Minutos | VB | …, dados por EOT até TOTAL.
 * Diferença VB por EOT = coluna Diferença VB (conferida com BRISANET VB − TBRA VB; recalculada se vier sem valor salvo).
 * Valor contestado = soma das diferenças (negativa desconta). Confere com TOTAL BRISANET VB − TOTAL TBRA VB.
 * Outro bloco além de VU-M = erro (layout novo, não previsto).
 */
function CR_lerVivo(abas) {
  var out = { operadora: 'VIVO', protocolo: '', carta: '', periodo: '', tipoServico: '', linhas: [], somaLinhas: 0, total: null, totalBrisanet: null, totalTbra: null,
    valorSoNoArquivo: true, erros: [] };
  var c = CR_aba(abas, 'CONTEST');
  if (!c) { out.erros.push('A base da VIVO não tem a aba Contest.'); return out; }
  var mes = CR_aDireita(c, 'MES TRAFEGO');
  for (var a = 0; a < c.length && !out.periodo; a++) if (CR_norm((c[a] || [])[0]) === 'MES TRAFEGO') {
    for (var b = a + 1; b < c.length; b++) { var v = String((c[b] || [])[0] === undefined ? '' : c[b][0]).trim().replace(/\.0+$/, ''); if (v) { out.periodo = v; break; } }
  }
  if (!out.periodo && mes) out.periodo = String(mes.valor).trim().replace(/\.0+$/, '');
  if (!/^\d{6}$/.test(out.periodo)) out.erros.push('Aba Contest sem o período (célula abaixo de "Mês Tráfego").');
  // Cabeçalhos "EOT": cada um é um bloco; o título do bloco é o texto da coluna A logo acima (ex.: VU-M).
  var blocos = [];
  for (var i = 0; i < c.length; i++) if (CR_norm((c[i] || [])[0]) === 'EOT') {
    var titulo = '';
    for (var k = i - 1; k >= 0 && k >= i - 4; k--) { var t = CR_norm((c[k] || [])[0]); if (t && t !== 'MES TRAFEGO' && !/^\d+$/.test(t)) { titulo = t; break; } }
    blocos.push({ hdr: i, grupos: i - 1, titulo: titulo });
  }
  if (!blocos.length) { out.erros.push('Aba Contest sem o cabeçalho EOT | Minutos | VB.'); return out; }
  var outros = blocos.filter(function (x) { return x.titulo !== 'VU-M'; });
  if (outros.length) out.erros.push('Bloco não previsto na base da VIVO: ' + outros.map(function (x) { return x.titulo || '(sem título)'; }).join(', ') + '. Só o VU-M está configurado.');
  var bl = blocos.filter(function (x) { return x.titulo === 'VU-M'; })[0];
  if (!bl) return out;
  out.tipoServico = 'VU-M';
  var g = (c[bl.grupos] || []).map(CR_norm), h = (c[bl.hdr] || []).map(CR_norm);
  var col = function (grupo) { var j = g.indexOf(grupo); if (j === -1) return -1; for (var x = j; x < h.length; x++) if (h[x] === 'VB') return x; return -1; };
  var cT = col('TBRA'), cB = col('BRISANET'), cD = col('DIFERENCA');
  if (cT === -1 || cB === -1) { out.erros.push('Bloco VU-M sem as colunas VB de TBRA e BRISANET.'); return out; }
  var soma = 0, somaCalc = 0, difEot = [];
  for (var r = bl.hdr + 1; r < c.length; r++) {
    var l = c[r] || [], eot = String(l[0] === undefined ? '' : l[0]).trim();
    if (!eot) continue;
    if (CR_norm(eot) === 'TOTAL') { var tb = CR_cent(l[cB]), tt = CR_cent(l[cT]); out.totalBrisanet = isNaN(tb) ? null : CR_r2(tb); out.totalTbra = isNaN(tt) ? null : CR_r2(tt); break; }
    var vB = CR_cent(l[cB]), vT = CR_cent(l[cT]);
    if (isNaN(vB) || isNaN(vT)) { out.erros.push('Base VIVO linha ' + (r + 1) + ' (EOT ' + eot + '): VB não é número.'); continue; }
    var calc = vB - vT, dif = cD === -1 ? NaN : CR_cent(l[cD]);
    if (isNaN(dif)) dif = calc;
    else if (dif !== calc) difEot.push('EOT ' + eot + ': Diferença VB ' + CR_fmt(CR_r2(dif)) + ' ≠ BRISANET ' + CR_fmt(CR_r2(vB)) + ' − TBRA ' + CR_fmt(CR_r2(vT)) + '.');
    soma += dif; somaCalc += calc;
    out.linhas.push({ eot: eot, tbra: CR_r2(vT), brisanet: CR_r2(vB), valor: CR_r2(dif) });
  }
  out.somaLinhas = CR_r2(soma); out.total = out.somaLinhas;
  if (difEot.length) CR_div(out, 'VALOR', difEot.join(' '), [{ valor: out.somaLinhas, origem: 'soma da coluna Diferença VB' }, { valor: CR_r2(somaCalc), origem: 'soma de BRISANET − TBRA por EOT' }]);
  if (out.totalBrisanet === null) out.erros.push('Bloco VU-M sem a linha TOTAL com o VB da BRISANET.');
  else if (Math.round(out.totalBrisanet * 100) - Math.round((out.totalTbra || 0) * 100) !== soma)
    CR_div(out, 'VALOR', 'Soma das diferenças (' + CR_fmt(out.somaLinhas) + ') ≠ TOTAL BRISANET VB (' + CR_fmt(out.totalBrisanet) + ') − TOTAL TBRA VB (' + CR_fmt(out.totalTbra || 0) + ').',
      [{ valor: out.somaLinhas, origem: 'soma da coluna Diferença VB' }, { valor: CR_r2(Math.round(out.totalBrisanet * 100) - Math.round((out.totalTbra || 0) * 100)), origem: 'TOTAL BRISANET VB − TOTAL TBRA VB' }]);
  return out;
}

/**
 * Carta CT da VIVO (.docx, texto do word/document.xml). Devolve { protocolo, retencao: 'Sim'|'Não'|'CONFLITO'|'', periodos:[AAAAMM] }.
 * "contestamos SEM RETENÇÃO" = Não; "COM RETENÇÃO" = Sim; as duas = CONFLITO. O valor da carta é imagem: não é lido.
 */
function CR_lerCartaDocx(xml) {
  var txt = String(xml || '').replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[ \u00a0]+/g, ' ');
  var out = { protocolo: '', retencao: '', periodos: [], texto: txt };
  var m = txt.match(/CT\s*-?\s*(\d+)\s*-\s*(\d{4})/i);
  if (m) out.protocolo = 'CT-' + m[1] + '-' + m[2];
  var sem = /sem\s+reten[çc][ãa]o/i.test(txt), com = /com\s+reten[çc][ãa]o/i.test(txt);
  out.retencao = sem && com ? 'CONFLITO' : sem ? 'Não' : com ? 'Sim' : '';
  (txt.match(/\b20\d{2}(0[1-9]|1[0-2])\b/g) || []).forEach(function (p) { if (out.periodos.indexOf(p) === -1) out.periodos.push(p); });
  return out;
}

/**
 * Valor por extenso → centavos ("NOVEMILEDUZENTOSENOVENTAEDOISREAIS" → 929200). Aceita o texto com ou sem espaços
 * (o pdf.js quebra palavras: "r eais"). null se não reconhecer.
 */
function CR_extenso(t) {
  var s = CR_norm(t).replace(/[^A-Z]/g, '');
  var V = { UM: 1, UMA: 1, DOIS: 2, DUAS: 2, TRES: 3, QUATRO: 4, CINCO: 5, SEIS: 6, SETE: 7, OITO: 8, NOVE: 9, DEZ: 10, ONZE: 11, DOZE: 12, TREZE: 13,
    QUATORZE: 14, CATORZE: 14, QUINZE: 15, DEZESSEIS: 16, DEZESSETE: 17, DEZOITO: 18, DEZENOVE: 19, VINTE: 20, TRINTA: 30, QUARENTA: 40, CINQUENTA: 50,
    SESSENTA: 60, SETENTA: 70, OITENTA: 80, NOVENTA: 90, CEM: 100, CENTO: 100, DUZENTOS: 200, DUZENTAS: 200, TREZENTOS: 300, QUATROCENTOS: 400,
    QUINHENTOS: 500, SEISCENTOS: 600, SETECENTOS: 700, OITOCENTOS: 800, NOVECENTOS: 900 };
  var palavras = Object.keys(V).concat(['E', 'DE', 'MIL', 'MILHAO', 'MILHOES', 'REAL', 'REAIS', 'CENTAVO', 'CENTAVOS']);
  var quebrar = function (i) {   // separa em palavras conhecidas (com volta atrás)
    if (i === s.length) return [];
    var cands = palavras.filter(function (w) { return s.substr(i, w.length) === w; }).sort(function (a, b) { return b.length - a.length; });
    for (var k = 0; k < cands.length; k++) { var r = quebrar(i + cands[k].length); if (r) return [cands[k]].concat(r); }
    return null;
  };
  var ws = quebrar(0);
  if (!ws || !ws.length) return null;
  var reais = 0, total = 0, grupo = 0, temReais = false, temCent = false, n = 0;
  for (var j = 0; j < ws.length; j++) {
    var w = ws[j];
    if (V[w] !== undefined) { grupo += V[w]; n++; }
    else if (w === 'MIL') { n++; total += (grupo || 1) * 1000; grupo = 0; }
    else if (w === 'MILHAO' || w === 'MILHOES') { n++; total += (grupo || 1) * 1000000; grupo = 0; }
    else if (w === 'REAL' || w === 'REAIS') { reais = total + grupo; total = 0; grupo = 0; temReais = true; }
    else if (w === 'CENTAVO' || w === 'CENTAVOS') { if (temCent) return null; temCent = true; var cent = total + grupo; total = 0; grupo = 0; if (cent > 99) return null; reais = reais * 100 + cent; }
  }
  if (!n || (total + grupo) !== 0) return null;   // sobrou número sem "reais"/"centavos"
  if (!temReais && !temCent) return null;
  return temCent ? reais : reais * 100;
}

/**
 * Carta CT da CLARO (texto do PDF, extraído no navegador). Devolve o mesmo modelo dos outros leitores:
 * { operadora, protocolo, periodo, tipoServico ('SMP/B&K' | 'SMP/SMS'), total, retencao ('Sim'|'Não'), extenso (centavos|null), erros }.
 */
function CR_lerClaro(texto) {
  var out = { operadora: 'CLARO', protocolo: '', periodo: '', tipoServico: '', linhas: [], somaLinhas: 0, total: null, retencao: '', extenso: null,
    valorSoNoArquivo: true, erros: [], avisosLeitura: [] };
  var c = CR_norm(texto).replace(/\s+/g, '');   // o pdf.js separa letras e dígitos com espaços: compara sem nenhum
  if (!c) { out.erros.push('Não consegui ler o texto da carta (PDF sem texto: precisaria de OCR).'); return out; }
  var m = c.match(/CT-([A-Z]+)-(\d+)\/(\d{4})/);
  if (m) out.protocolo = 'CT-' + m[1] + '-' + m[2] + '/' + m[3]; else out.erros.push('Não achei o número da carta (CT-XXX-NNNN/AAAA).');
  var a = c.match(/ASSUNTO:(.*?)-?(JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\/(\d{4})/);
  if (!a) out.erros.push('Não achei o "Assunto: Contestação DETRAF Claro X BRISANET ... - mês/ano" na carta.');
  else {
    var mes = CR_MESES.indexOf(a[2]) + 1;
    out.periodo = a[3] + (mes < 10 ? '0' : '') + mes;
    var i = a[1].lastIndexOf('BRISANET');
    out.tipoServico = i === -1 ? '' : a[1].substring(i + 8).replace(/-+$/, '');
    // 11/2026: o assunto da carta de SMS veio só "BRISANET SMP"; o serviço está no texto ("... BRISANET SMP referente ao tráfego ... para o serviço SMS").
    var sv = out.tipoServico === 'SMP' ? c.match(/PARAOSERVICO(SMS|B&K)/) : null;
    if (sv) { out.tipoServico = 'SMP/' + sv[1]; out.tipoFonte = 'texto da carta: "para o serviço ' + sv[1] + '"'; }
    if (!out.tipoServico) out.erros.push('Não achei o tipo (SMP/B&K, SMP/SMS) no assunto da carta.');
  }
  var re = /VALORPARACONTESTACAO(COM|SEM)RETENCAO:?R\$([\d.]+,\d{2})(\(([^)]*)\))?/g, x, achados = [];
  while ((x = re.exec(c))) achados.push(x);
  if (!achados.length) out.erros.push('Não achei "Valor para Contestação Com/Sem Retenção: R$ ..." na carta.');
  else if (achados.length > 1) out.erros.push('A carta tem ' + achados.length + ' valores (' + achados.map(function (y) { return y[1] + ' ' + y[2]; }).join(' · ') +
    '). Até hoje a CLARO manda um valor por carta: cadastre pela tela Contestações.');
  else {
    var v = CR_cent(achados[0][2]);
    out.total = CR_r2(v); out.somaLinhas = out.total; out.retencao = achados[0][1] === 'COM' ? 'Sim' : 'Não';
    out.extenso = achados[0][4] ? CR_extenso(achados[0][4]) : null;
    if (out.extenso === null) out.avisosLeitura.push('Não consegui conferir o valor por extenso da carta; vale o número (' + CR_fmt(out.total) + ').');
    else if (out.extenso !== v) CR_div(out, 'VALOR', 'Valor da carta R$ ' + CR_fmt(out.total) + ' ≠ valor por extenso (' + CR_fmt(CR_r2(out.extenso)) + ').',
      [{ valor: out.total, origem: 'número da carta' }, { valor: CR_r2(out.extenso), origem: 'valor por extenso da carta' }]);
  }
  return out;
}

/**
 * Planilha da OI (aba CONTESTACAO). Valor = "Total Geral" da coluna Valor Contestado, conferido com a soma das UFs;
 * com/sem retenção pelas colunas próprias. Tipo = Categoria/Remuneração (ex.: STFC/TU-RL, SMP LD/VUM), um só por arquivo.
 */
function CR_lerOi(abas) {
  var out = { operadora: 'OI', protocolo: '', documento: '', periodo: '', tipoServico: '', linhas: [], somaLinhas: 0, total: null, com: null, sem: null, retencao: '', erros: [] };
  var c = CR_aba(abas, 'CONTESTACAO');
  if (!c) { out.erros.push('A planilha da OI não tem a aba CONTESTACAO.'); return out; }
  var h = -1;
  for (var i = 0; i < c.length; i++) {
    var lin = CR_norm((c[i] || []).join(' | '));
    var mp = lin.match(/TRAFEGO:\s*(\d{6})/); if (mp && !out.periodo) out.periodo = mp[1];
    var md = lin.match(/DOCUMENTO NO\.?:\s*([A-Z0-9_\-]+)/); if (md && !out.documento) out.documento = md[1];
    if (h === -1 && (c[i] || []).map(CR_norm).indexOf('VALOR CONTESTADO') !== -1) h = i;
  }
  if (!out.periodo) out.erros.push('Aba CONTESTACAO sem "Mês de Tráfego: AAAAMM".');
  if (h === -1) { out.erros.push('Aba CONTESTACAO sem o cabeçalho "Valor Contestado".'); return out; }
  var hd = c[h].map(CR_norm), j = function (n) { return hd.indexOf(n); };
  var jCat = j('CATEGORIA'), jRem = j('REMUNERACAO'), jV = j('VALOR CONTESTADO'), jC = j('VALOR CONTESTADO COM RETENCAO'), jS = j('VALOR CONTESTADO SEM RETENCAO'), jUf = 0;
  if (jCat === -1 || jRem === -1 || jC === -1 || jS === -1) { out.erros.push('Aba CONTESTACAO sem as colunas Categoria, Remuneração, Valor Contestado Com/Sem Retenção.'); return out; }
  var sV = 0, sC = 0, sS = 0, tipos = {}, tot = null;
  for (var r = h + 1; r < c.length; r++) {
    var l = c[r] || [], uf = String(l[jUf] === undefined ? '' : l[jUf]).trim();
    if (!uf && !String(l[jV] || '').trim()) continue;
    if (CR_norm(uf) === 'TOTAL GERAL') { tot = l; break; }
    var v = CR_cent(l[jV]), cc = CR_cent(l[jC]), ss = CR_cent(l[jS]);
    if (isNaN(v) || isNaN(cc) || isNaN(ss)) { out.erros.push('Planilha OI linha ' + (r + 1) + ' (' + uf + '): valor não é número.'); continue; }
    if (cc + ss !== v) CR_div(out, 'CONFERENCIA', uf + ': com retenção ' + CR_fmt(CR_r2(cc)) + ' + sem ' + CR_fmt(CR_r2(ss)) + ' ≠ contestado ' + CR_fmt(CR_r2(v)) + '.');
    tipos[CR_norm(l[jCat]) + '/' + CR_norm(l[jRem])] = 1;
    sV += v; sC += cc; sS += ss;
    out.linhas.push({ uf: uf, valor: CR_r2(v), com: CR_r2(cc), sem: CR_r2(ss) });
  }
  var ts = Object.keys(tipos);
  if (ts.length === 1) out.tipoServico = ts[0];
  else if (ts.length > 1) out.erros.push('A planilha mistura tipos (' + ts.join(', ') + '). Cadastre pela tela Contestações.');
  out.somaLinhas = CR_r2(sV);
  if (!tot) { out.erros.push('Aba CONTESTACAO sem a linha "Total Geral".'); return out; }
  var tV = CR_cent(tot[jV]), tC = CR_cent(tot[jC]), tS = CR_cent(tot[jS]);
  if (isNaN(tV)) { out.erros.push('Linha "Total Geral" sem o Valor Contestado.'); return out; }
  out.total = CR_r2(tV); out.com = isNaN(tC) ? null : CR_r2(tC); out.sem = isNaN(tS) ? null : CR_r2(tS);
  if (tV !== sV) CR_div(out, 'VALOR', 'Soma das UFs (' + CR_fmt(CR_r2(sV)) + ') ≠ Total Geral (' + CR_fmt(out.total) + ').',
    [{ valor: out.total, origem: 'Total Geral da planilha' }, { valor: CR_r2(sV), origem: 'soma das UFs' }]);
  if (tC !== sC || tS !== sS) CR_div(out, 'CONFERENCIA', 'Total Geral com/sem retenção (' + CR_fmt(out.com) + ' / ' + CR_fmt(out.sem) + ') ≠ soma das UFs (' + CR_fmt(CR_r2(sC)) + ' / ' + CR_fmt(CR_r2(sS)) + ').');
  out.retencao = sC > 0 && sS > 0 ? 'MISTA' : sC > 0 ? 'Sim' : sS > 0 ? 'Não' : '';
  return out;
}

/** Protocolo da carta CT da OI no .rtf (texto cru): "CT/OI/GRFO/03766/2026". */
function CR_protocoloRtf(rtf) {
  var m = String(rtf || '').match(/CT\/OI\/[A-Z]+\/\d+\/\d{4}/);
  return m ? m[0] : '';
}

/** HTML do e-mail → texto com quebras de linha e células separadas por TAB. */
function CR_textoHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(td|th)>/gi, '\t').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
    .replace(/&ccedil;/gi, 'ç').replace(/&atilde;/gi, 'ã').replace(/&otilde;/gi, 'õ').replace(/&aacute;/gi, 'á').replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í').replace(/&oacute;/gi, 'ó').replace(/&uacute;/gi, 'ú').replace(/&ecirc;/gi, 'ê').replace(/&ocirc;/gi, 'ô')
    .replace(/[  ]+/g, ' ');
}

/** Células de cada linha das tabelas do HTML (<tr>/<td>), em texto, sem depender de quebras dentro da célula. */
function CR_tabelasHtml(html) {
  var limpa = function (x) { return CR_textoHtml(x).replace(/\s+/g, ' ').trim(); }, linhas = [];
  (String(html || '').match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach(function (tr) {
    linhas.push((tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(function (td) { return limpa(td.replace(/^<t[dh][^>]*>|<\/t[dh]>$/gi, '')); }));
  });
  return linhas;
}

/**
 * Valor e retenção do corpo do e-mail. Devolve { valor, com, sem, retencao: 'Sim'|'Não'|'MISTA'|'CONFLITO'|'', fonte }.
 *  - Tabela "Valor Contestado | Valor com Retenção | Valor sem Retenção" (SURF): valores na linha de baixo, mesma coluna.
 *    Lida pelas tags <tr>/<td> (v0.14.2: na v0.14.1 a célula com <p>/<div> dentro quebrava a linha e a tabela não era achada).
 *  - Frase da TIM: "no valor total de R$ X ..., não serão retidos" / "serão retidos".
 *  - Frase da SURF: "contestação de R$ X (...) com retenção" / "sem retenção" — só a frase do valor; o cabeçalho da tabela
 *    ("Valor sem Retenção") não conta (era o que fazia a v0.14.1 cair em "Não").
 *  - Tabela e frase dizendo coisas diferentes = CONFLITO (erro na prévia).
 */
function CR_lerCorpo(html) {
  var txt = CR_textoHtml(html), out = { valor: null, com: null, sem: null, retencao: '', fonte: '' };
  var dinheiro = function (s) { var m = String(s).match(/R\$\s*(-?[\d\.]*\d(,\d{1,2})?)/); return m ? CR_num(m[1]) : NaN; };
  var porTags = CR_tabelasHtml(html), porTexto = txt.split('\n').map(function (l) { return l.split('\t').map(function (x) { return x.trim(); }); });
  [porTags, porTexto].some(function (linhas) {
    for (var i = 0; i < linhas.length; i++) {
      var hdr = linhas[i].map(CR_norm), jV = hdr.indexOf('VALOR CONTESTADO'), jC = hdr.indexOf('VALOR COM RETENCAO'), jS = hdr.indexOf('VALOR SEM RETENCAO');
      if (jV === -1 || (jC === -1 && jS === -1)) continue;
      for (var k = i + 1; k < linhas.length; k++) {
        if (!linhas[k].some(function (x) { return x !== ''; })) continue;
        var v = dinheiro(linhas[k][jV] || ''), c = jC === -1 ? NaN : dinheiro(linhas[k][jC] || ''), s = jS === -1 ? NaN : dinheiro(linhas[k][jS] || '');
        if (!isNaN(v)) out.valor = v; if (!isNaN(c)) out.com = c; if (!isNaN(s)) out.sem = s;
        break;
      }
      if (out.valor !== null) { out.fonte = 'tabela'; return true; }
    }
    return false;
  });
  var plano = txt.replace(/\s+/g, ' ');
  var mS = plano.match(/contesta[çc][ãa]o (?:no valor )?de R\$\s*([\d\.]*\d,\d{2})\s*(?:\([^)]*\))?\s*,?\s*(com|sem)\s+reten[çc][ãa]o/i);
  var mT = plano.match(/valor total de R\$\s*([\d\.]*\d,\d{2})/i);
  if (out.valor === null && (mS || mT)) { out.valor = CR_num((mS || mT)[1]); out.fonte = 'frase'; }
  var daTabela = '', daFrase = '';
  if (out.com !== null || out.sem !== null) {
    var com = out.com || 0, sem = out.sem || 0;
    daTabela = com > 0 && sem > 0 ? 'MISTA' : com > 0 ? 'Sim' : sem > 0 ? 'Não' : '';
  }
  if (mS) daFrase = /^com$/i.test(mS[2]) ? 'Sim' : 'Não';
  else if (/n[ãa]o\s+ser[ãa]o\s+retid/i.test(plano)) daFrase = 'Não';
  else if (/ser[ãa]o\s+retid/i.test(plano)) daFrase = 'Sim';
  out.retencao = daTabela && daFrase && daTabela !== 'MISTA' && daTabela !== daFrase ? 'CONFLITO' : (daTabela || daFrase);
  if (out.retencao === 'CONFLITO') out.conflito = { tabela: daTabela, frase: daFrase };
  return out;
}

/** Linha do Controle pelo tipo de serviço. mapa = JSON de CR_LINHAS. Devolve { tipoBrisa, tipoParceiro } ou null. */
function CR_linhaControle(mapa, operadora, tipoServico) {
  var k = CR_norm(operadora) + '|' + CR_norm(tipoServico), achou = null;
  Object.keys(mapa || {}).forEach(function (x) { if (CR_norm(x) === k) achou = mapa[x]; });
  return achou ? { tipoBrisa: achou[0], tipoParceiro: achou[1] } : null;
}

/**
 * Confere leitura × e-mail × período. Devolve { erros:[texto], avisos:[{id, mensagem}], linha, retencao, valor }.
 * retencaoEscolhida: a que o usuário marcou na prévia (só vale quando o e-mail não diz).
 */
function CR_conferir(leitura, corpo, periodo, mapa, retencaoEscolhida) {
  var erros = leitura.erros.slice(), avisos = [], valor = leitura.total, div = { divs: (leitura.divs || []).slice() };
  if (leitura.periodo && leitura.periodo !== String(periodo)) erros.push('O arquivo é de ' + leitura.periodo + ', não de ' + periodo + '.');
  var linha = CR_linhaControle(mapa, leitura.operadora, leitura.tipoServico);
  if (!linha && leitura.tipoServico) erros.push('Tipo de serviço "' + leitura.tipoServico + '" da ' + leitura.operadora + ' sem linha do Controle configurada (CR_LINHAS no Config.gs).');
  if (valor !== null && !(valor > 0)) erros.push('Valor contestado zerado no arquivo: nada a lançar.');
  if (corpo.valor === null && leitura.valorSoNoArquivo) { /* VIVO: valor só na base (na carta é imagem) */ }
  else if (corpo.valor === null) avisos.push({ id: 'CR_SEM_VALOR_CORPO:' + leitura.protocolo, mensagem: 'Não achei o valor no corpo do e-mail; vale o do arquivo (' + (valor === null ? '—' : CR_fmt(valor)) + ').' });
  else if (valor !== null && Math.abs(corpo.valor - valor) >= 0.005) CR_div(div, 'VALOR', 'Corpo do e-mail diz R$ ' + CR_fmt(corpo.valor) + ' e o arquivo ' + CR_fmt(valor) + '.',
    [{ valor: valor, origem: 'arquivo' }, { valor: corpo.valor, origem: 'corpo do e-mail' }]);
  if (corpo.com !== null && corpo.sem !== null && valor !== null && Math.abs(corpo.com + corpo.sem - valor) >= 0.005)
    CR_div(div, 'CONFERENCIA', 'Com retenção (' + CR_fmt(corpo.com) + ') + sem retenção (' + CR_fmt(corpo.sem) + ') não fecha com o valor contestado (' + CR_fmt(valor) + ').');
  if (corpo.retencao === 'CONFLITO') {
    if (corpo.fonte === 'carta') CR_div(div, 'RETENCAO', 'A carta CT fala em "sem retenção" e em "com retenção".', [{ valor: 'Sim', origem: 'carta: "com retenção"' }, { valor: 'Não', origem: 'carta: "sem retenção"' }]);
    else CR_div(div, 'RETENCAO', 'O corpo do e-mail se contradiz sobre a retenção (tabela × frase).',
      [{ valor: (corpo.conflito || {}).tabela, origem: 'tabela do corpo do e-mail' }, { valor: (corpo.conflito || {}).frase, origem: 'frase do corpo do e-mail' }]);
  }
  if (corpo.retencao === 'MISTA') erros.push('O e-mail tem parte com retenção (' + CR_fmt(corpo.com) + ') e parte sem (' + CR_fmt(corpo.sem) + '). Cadastre pela tela Contestações.');
  var ret = corpo.retencao === 'Sim' || corpo.retencao === 'Não' ? corpo.retencao : (retencaoEscolhida === 'Sim' || retencaoEscolhida === 'Não' ? retencaoEscolhida : '');
  return { erros: erros, avisos: avisos, linha: linha, retencao: ret, valor: valor, retencaoDoEmail: corpo.retencao === 'Sim' || corpo.retencao === 'Não', divs: div.divs };
}

/** Texto da conferência para a tela. */
function CR_textoConferencia(l, corpo) {
  var c = corpo.valor === null ? ' · valor não achado no corpo do e-mail' : ' · corpo do e-mail R$ ' + CR_fmt(corpo.valor);
  if (l.operadora === 'VIVO') return 'Base VU-M: ' + l.linhas.length + ' EOT(s), soma da Diferença VB ' + CR_fmt(l.somaLinhas) + ' = TOTAL BRISANET ' +
    (l.totalBrisanet === null ? '—' : CR_fmt(l.totalBrisanet)) + ' − TOTAL TBRA ' + CR_fmt(l.totalTbra || 0) + ' (' + l.linhas.map(function (x) { return 'EOT ' + x.eot + ' ' + CR_fmt(x.valor); }).join(' · ') +
    ') · retenção pela carta CT (o valor da carta é imagem)';
  if (l.operadora === 'CLARO') return 'Carta ' + (l.protocolo || '—') + ' · ' + (l.tipoServico || '—') + (l.tipoFonte ? ' (pelo ' + l.tipoFonte + ')' : '') + ' · R$ ' + (l.total === null ? '—' : CR_fmt(l.total)) +
    (l.extenso === null ? ' (extenso não conferido)' : ' = extenso ' + CR_fmt(CR_r2(l.extenso))) + ' · retenção pela carta (' + (l.retencao || '—') + ')';
  if (l.operadora === 'OI') return (l.documento || 'Planilha') + ': ' + l.linhas.length + ' UF(s) ' + (l.tipoServico || '') + ', soma ' + CR_fmt(l.somaLinhas) + ' = Total Geral ' +
    (l.total === null ? '—' : CR_fmt(l.total)) + ' (com retenção ' + CR_fmt(l.com || 0) + ' · sem ' + CR_fmt(l.sem || 0) + ')' + c;
  if (l.operadora === 'TIM') return 'FORMULÁRIO: ' + l.linhas.length + ' EOT(s), soma da DIFERENÇA VALOR ' + CR_fmt(l.somaLinhas) + ' = TOTAL CONTESTADO ' + (l.total === null ? '—' : CR_fmt(l.total)) + c;
  var pos = l.pares.filter(function (p) { return p.contestado > 0; });
  return 'Recalculado (o arquivo veio sem valores salvos): faturado brisanet ' + CR_fmt(l.faturado) + ' × expectativa Surf ' + CR_fmt(l.expectativa) +
    '; por par, MAX(0, brisanet − Surf) = ' + (l.total === null ? '—' : CR_fmt(l.total)) + ' (' + pos.map(function (p) { return p.credora + '/' + p.devedora + ' ' + CR_fmt(p.contestado); }).join(' · ') + ')' + c;
}

// ---- Gmail (só lê) ------------------------------------------------------------------

/**
 * Consultas do Gmail (contestações chegam no mês seguinte ao período, até 2 meses depois). O assunto é conferido no código
 * (CR_operadoraDoAssunto), então a consulta só precisa trazer o e-mail:
 *  - TIM: assunto com palavras separadas ("CONTESTAÇÃO - TIM S.A E BRISANET ...").
 *  - SURF: o assunto vem todo emendado por "_" ("Contestação_Surf_DETRAF_SMP_BRISANET_122026") e o Gmail não separa palavras
 *    no "_", então subject:(BRISANET) não acha (v0.14.0 não achava a SURF). Busca por "Surf" em qualquer parte + anexo xlsx.
 */
function CR_consultas(periodo) {
  var d = function (p) { return p.substring(0, 4) + '/' + p.substring(4, 6) + '/01'; };
  var datas = ' has:attachment after:' + d(CR_somarMes(periodo, 1)) + ' before:' + d(CR_somarMes(periodo, 3));
  // VIVO: o assunto já traz o período (MM.AAAA), então a janela de datas pode ser maior (até 3 meses depois).
  // CLARO idem (mês por extenso no assunto); sem palavra "CLARO" na consulta porque o assunto do SMS vem emendado por "_" ("CLARO_SMS").
  var datasVivo = ' has:attachment after:' + d(CR_somarMes(periodo, 1)) + ' before:' + d(CR_somarMes(periodo, 4));
  return ['subject:(CONTESTACAO OR CONTESTAÇÃO) subject:(BRISANET) subject:(TIM)' + datas, 'Surf filename:(xlsx OR xls)' + datas,
          'subject:(CONTESTACAO OR CONTESTAÇÃO) subject:(BRISANET) subject:(TBRA OR VIVO OR TELEFONICA)' + datasVivo,
          'subject:(CARTA) subject:(CONTESTACAO OR CONTESTAÇÃO) filename:pdf' + datasVivo,
          // OI: "OI_SA" e "BRISANET_MOVEL" vêm emendados por "_" (o Gmail não separa): consulta só por CONTESTAÇÃO + zip.
          'subject:(CONTESTACAO OR CONTESTAÇÃO) filename:zip' + datasVivo];
}
function CR_consulta(periodo) { return CR_consultas(periodo).join(' | '); }

/** xlsx do anexo: o próprio anexo (SURF) ou o xlsx dentro do ZIP (TIM). { blob, interno } ou null. */
function CR_xlsxDoAnexo(an) {
  var nome = an.getName();
  if (/\.xlsx?$/i.test(nome)) return { blob: an.copyBlob(), interno: '' };
  if (!/\.zip$/i.test(nome)) return null;
  var x = Utilities.unzip(an.copyBlob()).filter(function (b) { return /\.xlsx?$/i.test(b.getName()); })[0];
  return x ? { blob: x, interno: x.getName() } : null;
}

/** Mensagens de contestação recebida do período: [{ operadora, ref:{msgId, nome, interno}, email, hash, lerExcel }]. */
function CR_buscarEmails(periodo) {
  var out = [], hashes = {}, vistas = {}, threads = [];
  CR_consultas(periodo).forEach(function (q) { threads = threads.concat(GmailApp.search(q, 0, 30)); });
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (vistas[m.getId()]) return;
      vistas[m.getId()] = 1;
      var op = CR_operadoraDoAssunto(m.getSubject(), periodo);
      if (!op) return;
      m.getAttachments().forEach(function (an) {
        if (/^NF/i.test(an.getName())) return;
        var x = op === 'CLARO' ? (/\.pdf$/i.test(an.getName()) ? { blob: an.copyBlob(), interno: '', pdf: true } : null) : CR_xlsxDoAnexo(an);
        if (!x) return;
        var hash = Entrada_hash(an.copyBlob().getBytes());
        if (hashes[hash]) return;          // mesmo anexo encaminhado de novo
        hashes[hash] = 1;
        out.push({ operadora: op, ref: { msgId: m.getId(), nome: an.getName(), interno: x.interno }, hash: hash,
          email: { assunto: m.getSubject(), data: Utilities.formatDate(m.getDate(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') },
          lerExcel: x.pdf ? '' : Utilities.base64Encode(x.blob.getBytes()), lerPdf: x.pdf ? Utilities.base64Encode(x.blob.getBytes()) : '' });
      });
    });
  });
  return out.sort(function (a, b) { return a.operadora < b.operadora ? -1 : a.operadora > b.operadora ? 1 : a.ref.nome < b.ref.nome ? -1 : 1; });
}

/** Anexo, corpo e dados da mensagem (pela referência da prévia, sem nova busca). */
function CR_carregar(ref, cache) {
  var m = cache[ref.msgId] || (cache[ref.msgId] = GmailApp.getMessageById(ref.msgId));
  var an = m.getAttachments().filter(function (x) { return x.getName() === ref.nome; })[0];
  if (!an) throw new Error('O anexo ' + ref.nome + ' não está mais no e-mail. Busque de novo.');
  var blob = an.copyBlob(), docx = null;
  // Carta CT em .docx (VIVO): texto do word/document.xml, lido no servidor.
  var dx = m.getAttachments().filter(function (x) { return /\.docx$/i.test(x.getName()); })[0];
  if (dx) {
    // .docx é um zip, mas o Gmail marca o tipo do Word e o unzip recusa: troca o tipo só na cópia.
    var xml = Utilities.unzip(dx.copyBlob().setContentType('application/zip')).filter(function (b) { return b.getName() === 'word/document.xml'; })[0];
    docx = { nome: dx.getName(), blob: dx.copyBlob(), hash: Entrada_hash(dx.copyBlob().getBytes()), xml: xml ? xml.getDataAsString('UTF-8') : '' };
  }
  return { blob: blob, docx: docx, hash: Entrada_hash(blob.getBytes()), html: m.getBody(), assunto: m.getSubject(),
    data: Utilities.formatDate(m.getDate(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'), dataInicio: Utilities.formatDate(m.getDate(), 'America/Sao_Paulo', 'dd/MM/yyyy') };
}

// ---- Conferência (não grava) --------------------------------------------------------

/** OI: texto cru da carta CT .rtf dentro do ZIP (só para o protocolo). '' se não tiver. */
function CR_rtfDoZip(blob) {
  var r = Utilities.unzip(blob.copyBlob().setContentType('application/zip')).filter(function (b) { return /\.rtf$/i.test(b.getName()); })[0];
  return r ? r.getDataAsString('ISO-8859-1') : '';
}

/** Prévia da busca: lista dos e-mails achados com o xlsx para a tela ler (status LER_EXCEL). */
function CR_previaBusca(periodo) {
  return { periodo: String(periodo), consulta: CR_consulta(periodo), conta: Auto_conta(), itens: CR_buscarEmails(periodo).map(function (x) { x.status = 'LER_EXCEL'; return x; }) };
}

/**
 * Confere todos os itens na ordem, simulando um depois do outro (duas CT na mesma linha somam).
 * itens = [{ operadora, ref, planilha:{abas}, retencao? }]. d = Contest_lerControle(); lidos = Contest_ler().
 * gravar(plano, item, src) opcional: chamado para cada item pronto, na hora (aprovação).
 * Devolve telas [{ ...status, erros, avisos, plano }].
 */
function CR_analisar(periodo, itens, d, lidos, cacheMsg, gravar) {
  var mapa = JSON.parse(Config_obter('CR_LINHAS')), telas = [];
  var sim = { aba: lidos.aba, dados: lidos.dados, lista: lidos.lista.slice() };
  itens.forEach(function (it) {
    var t = { operadora: it.operadora, ref: it.ref, status: 'ERRO', erros: [], avisos: [] };
    try {
      var src = CR_carregar(it.ref, cacheMsg);
      t.hash = src.hash; t.email = { assunto: src.assunto, data: src.data };
      var rp = (lidos.reprovadas || {})[src.hash];
      if (rp) {   // o mesmo arquivo já foi reprovado: não confere de novo até chegar outro (ou desfazer)
        t.status = 'REPROVADA'; t.protocolo = rp.protocolo; t.reprovacao = rp;
        t.motivo = 'Reprovado em ' + rp.data + ' por ' + rp.usuario + ': ' + rp.motivo; telas.push(t); return;
      }
      var abas = (it.planilha || {}).abas, l = it.operadora === 'TIM' ? CR_lerTim(abas) : it.operadora === 'VIVO' ? CR_lerVivo(abas) :
        it.operadora === 'CLARO' ? CR_lerClaro((it.planilha || {}).texto) : it.operadora === 'OI' ? CR_lerOi(abas) : CR_lerSurf(abas);
      var corpo = CR_lerCorpo(src.html);
      if (it.operadora === 'VIVO') {   // retenção e nº da CT vêm da carta .docx; o corpo do e-mail não traz nada
        if (!src.docx) l.erros.push('E-mail da VIVO sem a carta CT (.docx): é dela que vem a retenção.');
        else {
          var ct = CR_lerCartaDocx(src.docx.xml);
          if (!ct.protocolo) l.erros.push('Não achei o número da CT na carta ' + src.docx.nome + '.');
          if (ct.periodos.length && ct.periodos.indexOf(String(periodo)) === -1) l.erros.push('A carta CT fala de ' + ct.periodos.join(', ') + ', não de ' + periodo + '.');
          l.protocolo = ct.protocolo; l.carta = src.docx.nome;
          corpo = { valor: null, com: null, sem: null, retencao: ct.retencao, fonte: 'carta' };
          if (!ct.retencao) l.erros.push('A carta CT não diz "com retenção" nem "sem retenção".');
        }
      }
      if (it.operadora === 'CLARO') {   // valor e retenção vêm da carta; o assunto tem que concordar com ela
        corpo = { valor: null, com: null, sem: null, retencao: l.retencao, fonte: 'carta' };
        var as = CR_limpar(src.assunto), sms = as.indexOf('CLAROSMS') !== -1 || /\bSMS\b/.test(CR_norm(src.assunto));
        if (l.tipoServico === 'SMP') {   // carta só com "SMP" e sem "para o serviço …": o tipo vem do assunto do e-mail
          l.tipoServico = sms ? 'SMP/SMS' : 'SMP/B&K'; l.tipoFonte = 'assunto do e-mail: ' + (sms ? 'CLARO_SMS' : 'sem SMS');
          l.avisosLeitura.push('A carta não diz o serviço (só "SMP"); pelo assunto do e-mail, ' + l.tipoServico + '.');
        }
        if (l.tipoServico && sms !== /SMS$/.test(l.tipoServico)) CR_div(l, 'CONFERENCIA', 'O assunto do e-mail ' + (sms ? 'é de SMS' : 'não é de SMS') + ', mas a carta é ' + l.tipoServico + ' (vale a carta).');
        var aRet = as.indexOf('SEMRETENCAO') !== -1 ? 'Não' : as.indexOf('COMRETENCAO') !== -1 ? 'Sim' : '';
        if (aRet && l.retencao && aRet !== l.retencao) CR_div(l, 'RETENCAO', 'O assunto do e-mail diz ' + (aRet === 'Sim' ? 'COM' : 'SEM') + ' retenção e a carta diz ' + (l.retencao === 'Sim' ? 'Com' : 'Sem') + '.',
          [{ valor: l.retencao, origem: 'carta CT' }, { valor: aRet, origem: 'assunto do e-mail' }]);
      }
      if (it.operadora === 'OI') {   // protocolo da carta .rtf; retenção do corpo, conferida com a planilha
        l.protocolo = /\.zip$/i.test(it.ref.nome) ? CR_protocoloRtf(CR_rtfDoZip(src.blob)) : '';
        if (!l.protocolo) l.erros.push('Não achei o número da carta (CT/OI/…/AAAA) no .rtf do ZIP.');
        if (l.tipoServico && CR_limpar(src.assunto).indexOf(CR_limpar(l.tipoServico)) === -1) CR_div(l, 'CONFERENCIA', 'O assunto do e-mail não cita o tipo da planilha (' + l.tipoServico + '; vale a planilha).');
        if (l.retencao === 'MISTA') l.erros.push('A planilha tem parte com retenção (' + CR_fmt(l.com) + ') e parte sem (' + CR_fmt(l.sem) + '). Cadastre pela tela Contestações.');
        else if (corpo.retencao && corpo.retencao !== 'CONFLITO' && corpo.retencao !== 'MISTA' && l.retencao && corpo.retencao !== l.retencao)
          CR_div(l, 'RETENCAO', 'O corpo do e-mail diz retenção ' + corpo.retencao + ' e a planilha ' + l.retencao + '.',
            [{ valor: corpo.retencao, origem: 'tabela do corpo do e-mail (com ' + CR_fmt(corpo.com || 0) + ' · sem ' + CR_fmt(corpo.sem || 0) + ')' },
             { valor: l.retencao, origem: 'planilha ' + (l.documento || '') + ' (com ' + CR_fmt(l.com || 0) + ' · sem ' + CR_fmt(l.sem || 0) + ')' }]);
        if (corpo.com !== null && l.com !== null && Math.abs(corpo.com - l.com) >= 0.005) CR_div(l, 'CONFERENCIA', 'Com retenção: corpo R$ ' + CR_fmt(corpo.com) + ' × planilha ' + CR_fmt(l.com) + '.');
        if (corpo.sem !== null && l.sem !== null && Math.abs(corpo.sem - l.sem) >= 0.005) CR_div(l, 'CONFERENCIA', 'Sem retenção: corpo R$ ' + CR_fmt(corpo.sem) + ' × planilha ' + CR_fmt(l.sem) + '.');
      }
      var cf = CR_conferir(l, corpo, periodo, mapa, it.retencao);
      // Divergências (possível erro de digitação): o usuário escolhe o que vale e aceita, ou reprova.
      var decisoes = CR_decisoes(cf.divs), esc = it.escolhas || {}, resumoDiv = [];
      decisoes.forEach(function (dc) {
        dc.escolhido = null;
        if (dc.opcoes.length && esc[dc.id] !== undefined && dc.opcoes.some(function (o) { return CR_mesmaOpcao(dc.id, o.valor, esc[dc.id]); }))
          dc.escolhido = dc.id === 'VALOR' ? Number(esc[dc.id]) : String(esc[dc.id]);
        if (dc.id === 'VALOR') cf.valor = dc.escolhido;
        if (dc.id === 'RETENCAO') { cf.retencao = dc.escolhido || ''; cf.retencaoDoEmail = true; }
        resumoDiv.push(dc.mensagens.join(' ') + (dc.escolhido !== null ? ' Escolhido: ' + (dc.id === 'VALOR' ? CR_fmt(dc.escolhido) : dc.escolhido) + '.' : ''));
      });
      var decidido = decisoes.every(function (dc) { return !dc.opcoes.length || dc.escolhido !== null; }) && it.aceitoDiv === true;
      if (l.avisosLeitura) l.avisosLeitura.forEach(function (msg, n) { cf.avisos.push({ id: 'CR_LEITURA:' + l.protocolo + ':' + n, mensagem: msg }); });
      t.protocolo = l.protocolo; t.tipoServico = l.tipoServico; t.valor = cf.valor; t.retencao = cf.retencao; t.retencaoDoEmail = cf.retencaoDoEmail; t.retencaoFonte = corpo.fonte === 'carta' ? 'carta CT' : 'corpo do e-mail';
      t.conferencia = CR_textoConferencia(l, corpo);
      if (cf.linha) { t.tipoBrisa = cf.linha.tipoBrisa; t.tipoParceiro = cf.linha.tipoParceiro; }
      t.avisos = cf.avisos; t.decisoes = decisoes;
      if (cf.erros.length) { t.erros = cf.erros; telas.push(t); return; }
      // Sem decisão ainda: a prévia usa a 1ª opção só para mostrar o que gravaria (e os avisos); não simula nem grava.
      var pendente = decisoes.length > 0 && !decidido;
      if (pendente) decisoes.forEach(function (dc) {
        if (dc.id === 'VALOR' && dc.escolhido === null) cf.valor = dc.opcoes.length ? Number(dc.opcoes[0].valor) : l.total;
        if (dc.id === 'RETENCAO' && dc.escolhido === null) cf.retencao = dc.opcoes.length ? String(dc.opcoes[0].valor) : '';
      });
      var dados = { lado: 'RELACIONADA', protocolo: l.protocolo, dataInicio: src.dataInicio, operadora: it.operadora, tipoBrisa: cf.linha.tipoBrisa,
        tipoParceiro: cf.linha.tipoParceiro, periodo: String(periodo), valor: cf.valor, retencao: cf.retencao || 'Não', situacao: 'EM ESPERA',
        obs: 'E-mail "' + src.assunto + '" de ' + src.data + ' · ' + it.ref.nome + (l.carta ? ' + ' + l.carta : '') + ' · ' + l.tipoServico + ' · sha256:' + src.hash.substring(0, 12) +
          (decisoes.length ? ' · DIVERGÊNCIA ACEITA: ' + resumoDiv.join(' | ') : '') };
      var p = Contest_planejar('REGISTRAR', dados, d, sim, []);
      if (p.erros.some(function (e) { return e.codigo === 'CONTEST_DUPLICADA'; })) {
        t.status = 'JA_NO_SISTEMA'; t.motivo = 'O protocolo ' + l.protocolo + ' já está cadastrado. Para mudar, use a tela Contestações.'; telas.push(t); return;
      }
      if (p.erros.length) { t.erros = p.erros.map(function (e) { return e.mensagem; }); telas.push(t); return; }
      t.avisos = t.avisos.concat(p.avisos.map(function (a) { return { id: a.id, mensagem: a.mensagem }; }));
      var cel = p.celulas.filter(function (c) { return c.col === CTRL_COL_O; })[0];
      t.linha = cel ? CTRL_PRIM + cel.idx : null; t.atual = cel ? cel.atual : null; t.novo = cel ? cel.novo : null;
      t.grava = ['sistema: contestação da relacionada ' + l.protocolo + ', EM ESPERA'].concat(p.celulas.map(function (c) {
        return 'Controle ' + c.rotulo.split(' ')[0] + ' = ' + (typeof c.novo === 'number' ? CR_fmt(c.novo) : c.novo) + (c.acao === 'IGUAL' ? ' (já está)' : ''); }),
        ['Drive: Originais/' + it.operadora + '/Contestação/' + periodo + ' · ' + it.ref.nome, 'Log: CONTEST_RECEBIDA']);
      t.encontro = p.encontro; t.divergenciaAceita = decisoes.length ? resumoDiv.join(' | ') : '';
      t.status = cf.retencao ? 'APROVAR' : 'ESCOLHER';
      if (pendente) {
        t.status = 'DIVERGENCIA'; t.valorArquivo = l.total; t.valor = null; t.novo = null;
        if (decisoes.some(function (dc) { return dc.id === 'RETENCAO'; })) t.retencao = '';
        t.grava = ['(prévia com a 1ª opção; muda com a sua escolha)'].concat(t.grava);
        t.motivo = 'Divergência: escolha o que vale e marque "li e aceito", ou reprove.'; telas.push(t); return;
      }
      if (gravar) {   // aprovação: grava na hora; o que não gravou não entra na simulação dos próximos
        if (t.status !== 'APROVAR') { telas.push(t); return; }
        if (!gravar(p, it, src, l)) { t.status = 'PULADA'; telas.push(t); return; }
      }
      // Simula para os próximos itens: a contestação passa a existir e a célula fica com o valor novo.
      sim.lista.push(Object.assign({}, p.nova, { status: 'ATIVO' }));
      p.celulas.forEach(function (c) { d.v[c.idx][c.col - 1] = c.novo; });
    } catch (e) { t.status = 'ERRO'; t.erros = [e.message]; }
    telas.push(t);
  });
  return telas;
}

/** Tela sem o plano interno. */
function CR_semPlano(t) { var o = {}; Object.keys(t).forEach(function (k) { if (k !== '_plano') o[k] = t[k]; }); return o; }

/** Conferência das contestações recebidas, com as planilhas lidas no navegador. itens = [{operadora, ref, planilha, retencao?}]. Não grava. */
function api_autoContestRecebidas(periodo, itens) {
  try {
    Api_exigirAutorizado();
    var lidos = Contest_ler(); lidos.reprovadas = CR_lerReprovadas();
    var telas = CR_analisar(String(periodo), itens || [], Contest_lerControle(), lidos, {});
    return { ok: true, itens: telas.map(CR_semPlano) };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

// ---- Gravação (dentro do lock do api_autoAprovar) -----------------------------------

/**
 * Grava as contestações recebidas marcadas na prévia. marcadas = [{operadora, ref, planilha, hash, valor, retencao, aceito}].
 * Refaz a conferência na ordem; cada item só grava se o arquivo (hash), o valor e a retenção são os da prévia e os avisos foram aceitos.
 * Devolve { gravadas:[texto], puladas:[texto], total (soma dos valores gravados, positivo) }.
 */
function CR_aprovarBusca(periodo, marcadas, email, cacheMsg) {
  var gravadas = [], puladas = [], soma = 0, d = Contest_lerControle(), lidos = Contest_ler();
  lidos.reprovadas = CR_lerReprovadas();
  var porRef = {}; marcadas.forEach(function (m) { porRef[m.ref.msgId + '|' + m.ref.nome] = m; });
  CR_analisar(String(periodo), marcadas, d, lidos, cacheMsg, function (p, it, src, l) {
    var m = porRef[it.ref.msgId + '|' + it.ref.nome], rot = it.operadora + ' ' + l.protocolo;
    if (m.hash && src.hash !== m.hash) { puladas.push(rot + ': o arquivo mudou desde a prévia. Busque de novo.'); return false; }
    if (Math.abs(Number(m.valor) - p.nova.valor) >= 0.005) { puladas.push(rot + ': o valor mudou desde a prévia. Busque de novo.'); return false; }
    if (p.avisos.length && !m.aceito) { puladas.push(rot + ': ' + p.avisos.length + ' aviso(s) sem "li e aceito".'); return false; }
    var logs = Contest_aplicar(p, lidos, d, email);
    var url = Persist_guardarOriginal(String(periodo), { provedor: it.operadora, subpasta: 'Contestação', nome: it.ref.nome, hash: src.hash,
      base64: Utilities.base64Encode(src.blob.getBytes()) });
    logs.push('Drive: ' + url);
    if (src.docx) logs.push('Drive (carta): ' + Persist_guardarOriginal(String(periodo), { provedor: it.operadora, subpasta: 'Contestação', nome: src.docx.nome, hash: src.docx.hash,
      base64: Utilities.base64Encode(src.docx.blob.getBytes()) }));
    var dv = (p.nova.obs || '').split(' · DIVERGÊNCIA ACEITA: ')[1];
    Log_registrar('CONTEST_RECEBIDA', p.nova.id, [it.ref.nome], [src.hash], 'GRAVADO', periodo + ' · ' + src.assunto + ' · ' + logs.join(' | ') + (dv ? ' · DIVERGÊNCIA ACEITA: ' + dv : ''));
    var cel = p.celulas.filter(function (c) { return c.col === CTRL_COL_O; })[0];
    soma += p.nova.valor;
    gravadas.push(rot + ' (' + l.tipoServico + ') · ' + (cel ? Controle_a1(CTRL_PRIM + cel.idx, CTRL_COL_O) + ' = ' + Auto_brl(cel.novo).replace('R$ ', '') : '') + ' · retenção ' + p.nova.retencao);
    return true;
  }).forEach(function (t) {
    if (t.status === 'APROVAR' || t.status === 'PULADA') return;   // gravada ou pulada no callback
    puladas.push(t.operadora + ' ' + (t.protocolo || t.ref.nome) + ': ' + (t.status === 'DIVERGENCIA' ? 'divergência sem escolha ou sem "li e aceito".' :
      t.motivo || (t.erros || []).join(' | ') || (t.status === 'ESCOLHER' ? 'escolha a retenção.' : t.status)));
  });
  return { gravadas: gravadas, puladas: puladas, total: Math.round(soma * 100) / 100 };
}

// ---- Reprovação (divergência que não aceita: pede novo envio à operadora) ------------

var CR_REP_CAB = ['Data', 'Usuário', 'Período', 'Operadora', 'Protocolo', 'Arquivo', 'Hash', 'Motivo', 'Rascunho', 'Situação', 'Desfeita em'];

/** Reprovações ativas por hash do arquivo: { hash: { data, usuario, periodo, operadora, protocolo, motivo, rascunho, linha } }. */
function CR_lerReprovadas() {
  var aba = Persist_sistema().getSheetByName(Config_obter('ABA_CONTEST_REPROVADAS')), out = {};
  if (!aba || aba.getLastRow() < 2) return out;
  aba.getRange(2, 1, aba.getLastRow() - 1, CR_REP_CAB.length).getValues().forEach(function (r, i) {
    if (String(r[9]) !== 'REPROVADA') return;
    out[String(r[6])] = { data: r[0] instanceof Date ? Utilities.formatDate(r[0], 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') : String(r[0]), usuario: String(r[1]),
      periodo: String(r[2]), operadora: String(r[3]), protocolo: String(r[4]), arquivo: String(r[5]), motivo: String(r[7]), rascunho: String(r[8]), linha: i + 2 };
  });
  return out;
}

/** Texto padrão do e-mail de reprovação (a tela deixa editar). */
function CR_textoReprovacao(protocolo, periodo, motivo) {
  return 'Prezados,\n\nRecebemos a contestação ' + (protocolo || '') + ', referente ao período ' + String(periodo).substring(4, 6) + '/' + String(periodo).substring(0, 4) +
    ', porém identificamos divergência nos dados enviados: ' + motivo + '\n\nPor gentileza, verifiquem e nos reenviem a contestação corrigida. ' +
    'Até o reenvio, ela não será registrada no Encontro de Contas.\n\nAtenciosamente,';
}

/**
 * Reprova uma contestação recebida: nada vai para o Controle. Registra na aba ContestReprovadas (por hash) e no Log, e cria um
 * RASCUNHO de resposta a todos na conversa da operadora (não envia). item = { operadora, ref, hash, protocolo }.
 */
function api_contestReprovar(periodo, item, motivo, texto) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado();
    motivo = String(motivo || '').trim(); texto = String(texto || '').trim();
    if (!motivo) return { ok: false, erro: 'Escreva o motivo da reprovação.' };
    if (!texto) return { ok: false, erro: 'O texto do e-mail está vazio.' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var ja = CR_lerReprovadas()[item.hash];
    if (ja) return { ok: true, jaEstava: true, reprovacao: ja };
    var msg = GmailApp.getMessageById(item.ref.msgId), src = CR_carregar(item.ref, {});
    if (src.hash !== item.hash) return { ok: false, erro: 'O arquivo mudou desde a busca. Busque de novo.' };
    var rasc = msg.createDraftReplyAll(texto), link = 'https://mail.google.com/mail/u/0/#drafts?compose=' + rasc.getMessage().getId();
    var aba = Persist_aba(Config_obter('ABA_CONTEST_REPROVADAS'), CR_REP_CAB), agora = new Date();
    aba.appendRow([agora, email, "'" + periodo, item.operadora, item.protocolo || '', item.ref.nome, item.hash, motivo, link, 'REPROVADA', '']);
    Log_registrar('CONTEST_REPROVADA', item.protocolo || '', [item.ref.nome], [item.hash], 'REPROVADO', periodo + ' · ' + src.assunto + ' · ' + motivo + ' · rascunho no Gmail');
    return { ok: true, reprovacao: { data: Utilities.formatDate(agora, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'), usuario: email, periodo: String(periodo), operadora: item.operadora,
      protocolo: item.protocolo || '', arquivo: item.ref.nome, motivo: motivo, rascunho: link } };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally { if (temLock) lock.releaseLock(); }
}

/** Desfaz a reprovação (o arquivo volta a ser conferido na próxima busca). A linha fica, com a data em que foi desfeita. */
function api_contestDesfazerReprovacao(hash) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var rp = CR_lerReprovadas()[hash];
    if (!rp) return { ok: false, erro: 'Reprovação não encontrada (já foi desfeita?).' };
    var aba = Persist_sistema().getSheetByName(Config_obter('ABA_CONTEST_REPROVADAS'));
    aba.getRange(rp.linha, 10, 1, 2).setValues([['DESFEITA', new Date()]]);
    Log_registrar('CONTEST_REPROVACAO_DESFEITA', rp.protocolo, [rp.arquivo], [hash], 'DESFEITO', rp.periodo + ' · por ' + email + ' · motivo era: ' + rp.motivo);
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally { if (temLock) lock.releaseLock(); }
}

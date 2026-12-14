// Testes de ContestRecebida.gs (contestações recebidas pela busca no e-mail) sem Apps Script. Uso: node tests/contestRecebida.cjs
// Planilhas no formato que o SheetJS devolve (header:1, a partir de A1; fórmula sem valor salvo vira ''). Dados sintéticos,
// no layout real dos arquivos de 11/2026 (formulário da TIM e planilha da SURF). Os valores reais (5.174,30 · 1.037,57 ·
// 4.363,27 · 3.038,18) foram conferidos fora do repositório com os arquivos que o Rodrigo mandou.
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) } });
['Config.gs', 'Modelo.gs', 'Calculo.gs', 'Persistencia.gs', 'Controle.gs', 'Relatorios.gs', 'EncontroContas.gs', 'Contestacao.gs', 'Automacao.gs', 'ContestRecebida.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = c => vm.runInContext(c, ctx);
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };
const divs = expr => run('JSON.stringify(' + expr + '.divs || [])');            // divergências de um leitor (texto JSON)
const msgsDiv = x => (x.decisoes || []).map(d => d.mensagens.join(' ')).join(' | ');   // mensagens das decisões de uma tela

// ---- planilhas ----
const formTim = (carta, tipo, grupo, linhas) => {
  const v = [['', '', 'FORMULÁRIO DE CONTESTAÇÃO DO DETRAF ', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['', '', 'GRUPO CONTESTADO:', '', grupo, '', 'GRUPO CONTESTANTE:', '', 'TIM S.A.', '', 'CICLO:', '', '11/2026', '', '', ''],
    ['', '', '', '', '', '', '', '', '', '', 'PERÍODO:', '', '11/2026', '', '', ''],
    ['', '', 'CARTA REFERÊNCIA', '', carta, '', '', '', '', '', 'TIPO DE SERVIÇO', '', tipo, '', '', ''],
    [' ', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['', '', 'CICLO DE REFERÊNCIA', 'PERÍODO DA CHAMADA', 'EOT TIM', 'EOT CONTESTADA', 'REMUNERAÇÃO', 'CHAMADAS TIM', 'CHAMADAS RELACIONADA', 'DIFERENÇA CHAMADAS', 'MINUTOS TIM', 'MINUTOS RELACIONADA', 'DIFERENÇA MINUTOS', 'VALORES TIM', 'VALORES RELACIONADA', 'DIFERENÇA VALOR']];
  let s = 0;
  linhas.forEach(([eot, cont, dif]) => { s += dif; v.push(['', '', '11/2026', '11/2026', eot, cont, 'TU_RL', 1, 2, 1, 1, 2, 1, 1, 1 + dif, dif]); });
  s = Math.round(s * 100) / 100;
  v.push(['', '', 'Totais', '', '', '', '', 0, 0, 0, 0, 0, 0, 0, 0, s], [' '], ['', '', '', '', '', '', '', '', '', '', '', '', 'TOTAL CONTESTADO', '', '', s]);
  return { abas: { 'FORMULÁRIO': v, EXPECTATIVA: [['Holding']] } };
};
ctx.TIM_A = formTim('CT-0001-WFMS-UNW-GGFC-2026_TIM_SA_Brisanet_CONTESTACAO_LOCAL_TU_RL_202611', 'LOCAL TU_RL', 'BRISANET', [['072', 'F79', 100.10], ['088', '536', 200.20]]);
ctx.TIM_B = formTim('CT-0002-WFMS-UNW-GGFC-2026_TIM_SA_Brisanet_CONTESTACAO_LONGA_TU_RL_202611', 'LONGA TU_RL', 'BRISANET', [['401', '500', 50]]);
ctx.TIM_X = formTim('CT-0003-WFMS-UNW-GGFC-2026_TIM_SA_Brisanet_CONTESTACAO_LOCAL_VU_M_202611', 'LOCAL VU_M', 'BRISANET SMP', [['401', 'J71', 10]]);
const surf = (totalSalvo) => ({ abas: {
  'Contestação': [['Contestação de Interconexão — Surf Telecom x Brisanet (SMP)'], ['Referência novembro/2026 — Detraf VU-M Brisanet Móvel'], [],
    ['Área', '', 'Faturado Brisanet', '', '', 'Apuração Surf', '', '', 'Diferença (Brisanet − Surf)', '', '', 'Contestação', ''],
    ['Credora', 'Devedora', 'Chamadas', 'Minutos', 'Valor', 'Chamadas', 'Minutos', 'Valor', 'Chamadas', 'Minutos', 'Valor', 'Valor reconhecido', 'Valor contestado'],
    ['J71', 'A03', 0, 0, 0, '', '', '', '', '', '', '', ''],
    ['J71', 'A58', 10, 20, 100.00, '', '', '', '', '', '', '', ''],    // expectativa 60,50 → contesta 39,50
    ['J74', 'A55', 10, 20, 30.00, '', '', '', '', '', '', '', ''],     // expectativa 45,00 → 0
    ['TOTAL', '', '', '', '', '', '', '', '', '', '', '', totalSalvo]],
  Expectativa: [['CD_EOT_CREDORA', 'CD_EOT_DEVEDORA', 'DT_REF', 'DT_TRAFEGO', 'POI', 0, 'descritor', 'GRUPO_HORARIO', 'QT_CHAMADAS', 'QT_MINUTOS', 'VL_TARIFA', 'VL_LIQUIDO', 'VL_COFINS_PIS', 'VL_ICMS', 'VL_BRUTO', 'CN'],
    ['J71', 'A03', '202611', '202611', 'x', 0, 'LSNV', 'N', 1, 1, 0.01499, 0.64, 0.03, 0.29, '', '84'],
    ['J71', 'A58', '202611', '202610', 'x', 0, 'LSNV', 'N', 1, 1, 0.01499, 50.00, 0.50, 10.00, '', '11'],
    ['J74', 'A55', '202611', '202611', 'x', 0, 'LSNV', 'N', 1, 1, 0.01499, 40.00, 1.00, 4.00, '', '81']] } });
ctx.SURF = surf(''); ctx.SURF_SALVO_ERRADO = surf(99);

// VIVO: aba Contest no layout real de 10/2026 (A2 período, bloco VU-M, VB por EOT; Diferença = E − C).
const vivo = (per, eots, extra) => { const c = [['Mês Tráfego'], [Number(per)], [], [], ['VU-M'], [], ['', 'TBRA', '', 'BRISANET', '', 'Diferença', '', 'Variação Perc.', ''],
  ['EOT', 'Minutos', 'VB', 'Minutos', 'VB', 'Minutos', 'VB', 'Minutos', 'VB']]; let tb = 0, tt = 0;
  eots.forEach(([eot, t, b, g]) => { tb += b; tt += t; c.push([eot, 0, t, 100, b, 100, g === undefined ? Math.round((b - t) * 100) / 100 : g, 1, 1]); });
  c.push(['TOTAL', 0, Math.round(tt * 100) / 100, 100, Math.round(tb * 100) / 100, '', '', '', '']);
  if (extra) c.push([], [extra], [], ['', 'TBRA', '', 'BRISANET', '', 'Diferença', '', '', ''], ['EOT', 'Minutos', 'VB', 'Minutos', 'VB', 'Minutos', 'VB'], [1, 0, 0, 1, 1, 1, 1], ['TOTAL', 0, 0, 1, 1]);
  return { abas: { Contest: c } }; };
ctx.VIVO_REAL = vivo('202610', [[39, 0, 2.93], [70, 0, 22.55], [78, 0, 4.82], [452, 0, 554.92]]);
ctx.VIVO_11 = vivo('202611', [[39, 0, 2.93], [70, 0, 22.55], [78, 0, 4.82], [452, 0, 554.92]]);
const cartaVivo = (ret, per) => '<w:document><w:body><w:p><w:r><w:t>CT- 374-2026</w:t></w:r></w:p><w:p><w:r><w:t>ASSUNTO: CONTESTAÇÃO DETRAF TBRA X BRISANET – ' + per +
  '</w:t></w:r></w:p><w:p><w:r><w:t>Em função de divergências ... no mês de ' + per + ', contestamos </w:t></w:r><w:r><w:t>' + ret + ' RETENÇÃO</w:t></w:r><w:r><w:t> os valores conforme abaixo.</w:t></w:r></w:p></w:body></w:document>';

// CLARO: texto como o pdf.js devolve a carta real (letras e dígitos quebrados por espaços).
const cartaClaro = (n, tipo, mes, ret, valor, ext) => 'CT - GNI - ' + n.split('').join(' ') + ' /   2026   -   GFX \n São Paulo, 1 5   de   dezembro   de 2026 . \n BRISANET SMP \n' +
  ' Assunto: Contestação DETRAF Claro X BRISANET ' + tipo + '   - \n ' + mes + ' /   2026 . \n Analisando   o   demonstrativo   enviado   pela   BRISANET   SMP /SMS   referente   ao \n' +
  ' tráfego do mês de   outubro /   2026   foram identificadas divergências superiores a \n 1,00 %   cujo   montante ... \n' +
  (Array.isArray(ret) ? ret : [[ret, valor, ext]]).map(([r, v, e]) => ' Valor para Contestação   ' + r + '   Retenção : \n R$   ' + v + '   ( ' + e + ' ). \n').join('') +
  ' Favor providenciar a substituição das Notas Fiscais, caso tenha sido realizada com retenção de valores. \n';
ctx.CLARO_BK = { texto: cartaClaro('7460', 'SMP / B&K', 'novembro', 'Com', '9 . 292 ,00', 'Nove mil e duzentos e noventa e dois   r eais') };
ctx.CLARO_SMS = { texto: cartaClaro('7459', 'SMP / SMS', 'novembro', 'Sem', '706 ,38', 'Setecentos e seis reais e trinta e oito centavos') };

// OI: aba CONTESTACAO no layout real de 10/2026 (cabeçalho na linha 7, "Total Geral" no fim).
const oi = (doc, cat, rem, ufs, tot) => { const c = [['Relatório Contestação'], ['Empresa(s) Contestada(s): BRISANET'], ['Empresa Contestadora: OI S.A.'],
  ['M\ufffds de Tráfego: 202611', '', '', '', '', '', '', '', '', '', 'Data Contestação: 13/12/2026'], ['Documento NO.: ' + doc], [],
  ['Uf Externa / Interna', 'Filial', 'Filial Contestada', 'Categoria', 'Remuneração', 'M\ufffds/Ano de Referência', 'Chamadas', 'Minutos', 'Valor', 'Chamadas Operadora', 'Minutos Operadora',
   'Valor Operadora', 'Diferença de Chamadas', 'Diferença de Minutos', 'Diferença de Valores', '% da Diferença de Chamadas', '% da Diferença de Minutos', '% da Diferença de Valores',
   'Valor Contestado', 'Valor Contestado Com Retenção', 'Valor Contestado Sem Retenção']]; let sv = 0, sc = 0, ss = 0;
  ufs.forEach(([uf, v, com, sem, cat2]) => { sv += v; sc += com; ss += sem; c.push([uf, '-', '-', cat2 || cat, rem, '202611', 1, 1, 0, 2, 2, v, 1, 1, v, 100, 100, 100, v, com, sem]); });
  const r = x => Math.round(x * 100) / 100; c.push([]);
  c.push(['Total Geral', '', '', '', '', '', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].concat(tot || [r(sv), r(sc), r(ss)]));
  return { abas: { CONTESTACAO: c } }; };
ctx.OI_STFC = oi('CO-BRISANET-2026-03766', 'STFC', 'TU-RL', [['AL - AL', 8.95, 8.95, 0], ['CE - CE', 45.18, 45.18, 0]]);   // 54,13
ctx.OI_SMP = oi('CO-BRISANET_MOVEL-2026-03768', 'SMP LD', 'VUM', [['CE - RJ', 896.44, 896.44, 0], ['SE - RJ', 0.49, 0.49, 0]]);   // 896,93
const corpoOi = (v, com, sem) => `<p>apresentar a contestação de R$ ${v} (...).</p><table><tr><td>Valor Contestado</td><td>Valor Com Retenção</td><td>Valor Sem Retenção</td></tr>` +
  `<tr><td>R$ ${v}</td><td>R$ ${com}</td><td>R$ ${sem}</td></tr></table>`;
const rtfOi = n => '{\\rtf1\\ansi {\\b CT/OI/GRFO/' + n + '/2026}\\par Rio de Janeiro}';

const corpoTim = v => `<p>... relativo a Contesta&ccedil;&atilde;o Ciclo - Tráfego Inicial LOCAL TU_RL, referente ao ciclo 11/2026, no valor total de <b>R$ ${v} (cem reais), não serão retidos financeiramente no Encontro de Contas</b>.</p>`;
const corpoSurf = (v, com, sem) => `<div>identificamos divergências que nos levam a apresentar a contestação de R$ ${v} (...) ${com === '0' ? 'sem' : 'com'} retenção.</div>` +
  `<table><tr><td>Valor Contestado</td><td></td><td>Valor com Retenção</td><td></td><td>Valor sem Retenção</td><td></td></tr>` +
  `<tr><td>R$ ${v}</td><td></td><td>R$ ${com}</td><td></td><td>R$ ${sem}</td><td></td></tr></table>`;

t('v0.14.2: tabela com <p> dentro das células (e-mail real da SURF) = retenção Sim; cabeçalho "Valor sem Retenção" não vira Não', () => {
  ctx.H = '<p>apresentar a contestação de R$ 3.038,18 (Três mil e trinta e oito reais e dezoito centavos) com retenção. O tráfego</p><table><tbody>' +
    '<tr><td><p class="MsoNormal"><span>Valor Contestado</span></p></td><td><p>&nbsp;</p></td><td><p>Valor com Retenção</p></td><td><p>&nbsp;</p></td><td><p>Valor sem Retenção</p></td><td></td></tr>' +
    '<tr><td><p>R$ 3.038,18</p></td><td><p>&nbsp;</p></td><td><p>R$ 3.038,18</p></td><td></td><td><p>R$ 0</p></td><td></td></tr></tbody></table>';
  assert.deepStrictEqual(JSON.parse(run('JSON.stringify(CR_lerCorpo(H))')), { valor: 3038.18, com: 3038.18, sem: 0, retencao: 'Sim', fonte: 'tabela' });
  ctx.H = '<div>Valor Contestado</div><div>Valor com Retenção</div><div>Valor sem Retenção</div>';   // só cabeçalho, sem valores nem frase
  assert.strictEqual(run('CR_lerCorpo(H).retencao'), '');
  ctx.H = '<p>a contestação de R$ 10,00 (dez reais) sem retenção.</p><table><tr><td>Valor Contestado</td><td>Valor com Retenção</td><td>Valor sem Retenção</td></tr><tr><td>R$ 10,00</td><td>R$ 10,00</td><td>R$ 0</td></tr></table>';
  assert.strictEqual(run('CR_lerCorpo(H).retencao'), 'CONFLITO');
});
t('assunto: TIM pelo ciclo; SURF pelo mês do envio (período + 1)', () => {
  assert.strictEqual(run("CR_operadoraDoAssunto('CONTESTAÇÃO - TIM S.A E BRISANET - LOCAL TU_RL - CICLO [112026]', '202611')"), 'TIM');
  assert.strictEqual(run("CR_operadoraDoAssunto('CONTESTAÇÃO - TIM S.A E BRISANET SMP - LONGA VU_M - CICLO [102026]', '202611')"), '');
  assert.strictEqual(run("CR_operadoraDoAssunto('Contestação_Surf_DETRAF_SMP_BRISANET_122026', '202611')"), 'SURF');
  assert.strictEqual(run("CR_operadoraDoAssunto('Contestação_Surf_DETRAF_SMP_BRISANET_122026', '202612')"), 'SURF');   // o arquivo diz o período (aí dá erro)
  assert.strictEqual(run("CR_operadoraDoAssunto('DETRAF BRISANET - TIM SA_ITX novembro 2026', '202611')"), '');
  // v0.14.1: assunto da SURF emendado por "_" não casa com subject:(BRISANET) no Gmail → consulta própria, sem palavra de assunto
  const q = run("CR_consultas('202611')");
  assert.ok(/subject:\(TIM\)/.test(q[0]) && !/subject:/.test(q[1]) && /^Surf filename:\(xlsx OR xls\)/.test(q[1]) && /after:2026\/12\/01 before:2027\/02\/01/.test(q[1]), q.join(' | '));
});
t('TIM: protocolo da carta, ciclo, tipo de serviço, soma das EOTs = TOTAL CONTESTADO', () => {
  const r = run('CR_lerTim(TIM_A.abas)');
  assert.deepStrictEqual([r.protocolo, r.periodo, r.tipoServico, r.contestado, r.linhas.length, r.somaLinhas, r.total, r.erros.length],
    ['CT-0001-WFMS-UNW-GGFC-2026', '202611', 'LOCAL TU_RL', 'BRISANET', 2, 300.3, 300.3, 0]);
  ctx.ERR = JSON.parse(JSON.stringify(ctx.TIM_A)); ctx.ERR.abas['FORMULÁRIO'][6][15] = 100.11;
  assert.ok(/diferente do TOTAL CONTESTADO/.test(divs('CR_lerTim(ERR.abas)')) && run('CR_lerTim(ERR.abas).erros.length') === 0);
  assert.ok(/FORMULÁRIO/.test(run('CR_lerTim({}).erros.join()')));
});
t('SURF: recalcula sem valor salvo (MAX(0, brisanet − expectativa) por par) e confere com o salvo quando há', () => {
  const r = run('CR_lerSurf(SURF.abas)');
  assert.deepStrictEqual([r.protocolo, r.periodo, r.total, r.faturado, r.expectativa, r.totalArquivo, r.erros.length], ['SURF-202611-SMP', '202611', 39.5, 130, 106.46, null, 0]);
  assert.ok(/diferente do recálculo/.test(divs('CR_lerSurf(SURF_SALVO_ERRADO.abas)')));
});
t('corpo: tabela com/sem retenção (SURF) e frase "não serão retidos" (TIM)', () => {
  ctx.H = corpoSurf('3.038,18', '3.038,18', '0'); assert.deepStrictEqual(JSON.parse(run('JSON.stringify(CR_lerCorpo(H))')), { valor: 3038.18, com: 3038.18, sem: 0, retencao: 'Sim', fonte: 'tabela' });
  ctx.H = corpoSurf('100,00', '0', '100,00'); assert.strictEqual(run('CR_lerCorpo(H).retencao'), 'Não');
  ctx.H = corpoSurf('100,00', '60,00', '40,00'); assert.strictEqual(run('CR_lerCorpo(H).retencao'), 'MISTA');
  ctx.H = corpoTim('4.363,27'); assert.deepStrictEqual(JSON.parse(run('JSON.stringify(CR_lerCorpo(H))')), { valor: 4363.27, com: null, sem: null, retencao: 'Não', fonte: 'frase' });
  ctx.H = '<p>no valor total de R$ 10,00, serão retidos no Encontro de Contas</p>'; assert.strictEqual(run('CR_lerCorpo(H).retencao'), 'Sim');
  ctx.H = '<p>segue anexo</p>'; assert.deepStrictEqual(JSON.parse(run('JSON.stringify(CR_lerCorpo(H))')), { valor: null, com: null, sem: null, retencao: '', fonte: '' });
});

// ---- conferência e gravação com Controle e Gmail simulados ----
const linhaCtrl = (tb, op, tp, o, p) => ['BRISANET', tb, op, tp, '-', '', '202611', 'NOVEMBRO', 0, 0, 0, 0, 0, 'Não', o, p, '', '', '', ''];
const controle = (o1 = 0) => ({ aba: {}, n: 8, v: [linhaCtrl('STFC', 'TIM', 'SMP/STFC', o1, 'Não'), linhaCtrl('SMP', 'TIM', 'STFC', 0, 'Não'), linhaCtrl('SMP', 'SURF', 'SMP', 0, 'Não'),
  linhaCtrl('SMP', 'VIVO', 'STFC', 0, 'Não'), linhaCtrl('SMP', 'CLARO', 'SMP', 0, 'Não'), linhaCtrl('SMP', 'CLARO', 'SMS', 0, 'Não'),
  linhaCtrl('STFC', 'OI', 'STFC', 0, 'Não'), linhaCtrl('SMP', 'OI', 'STFC', 0, 'Não')],
  fMP: [['', '', '', ''], ['', '', '', ''], ['', '', '', ''], ['', '', '', ''], ['', '', '', ''], ['', '', '', ''], ['', '', '', ''], ['', '', '', '']] });
const msgs = {
  mA: { assunto: 'CONTESTAÇÃO - TIM S.A E BRISANET - LOCAL TU_RL - CICLO [112026]', corpo: corpoTim('300,30'), anexo: 'A.zip' },
  mB: { assunto: 'CONTESTAÇÃO - TIM S.A E BRISANET - LONGA TU_RL - CICLO [112026]', corpo: corpoTim('50,00'), anexo: 'B.zip' },
  mS: { assunto: 'Contestação_Surf_DETRAF_SMP_BRISANET_122026', corpo: corpoSurf('39,50', '39,50', '0'), anexo: 'S.xlsx' },
  mX: { assunto: 'CONTESTAÇÃO - TIM S.A E BRISANET - LOCAL VU_M - CICLO [112026]', corpo: corpoTim('10,00'), anexo: 'X.zip' },
  mD: { assunto: 'CONTESTAÇÃO - TIM S.A E BRISANET - LONGA TU_RL - CICLO [112026]', corpo: corpoTim('51,00'), anexo: 'D.zip' },
  mN: { assunto: 'Contestação_Surf_DETRAF_SMP_BRISANET_122026', corpo: '<p>segue</p>', anexo: 'N.xlsx' },
  mV: { assunto: 'CONTESTAÇÃO TBRA X BRISANET - 11.2026', corpo: '<p>Prezados, segue contestação.</p>', anexo: 'V.xlsx', docx: 'CT-0374-2026.docx', xml: cartaVivo('SEM', '202611') },
  mW: { assunto: 'CONTESTAÇÃO TBRA X BRISANET - 11.2026', corpo: '<p>segue</p>', anexo: 'W.xlsx' },
  mC: { assunto: 'RES: DETRAF BRISANET MOVEL - CLARO LOCAL - NOVEMBRO/ 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO', corpo: '<p>Segue em anexo, carta contestação</p>', anexo: 'CT-GRO-7460-202611-GFX.doc.pdf' },
  mM: { assunto: 'DETRAF BRISANET_MOVEL - CLARO_SMS - novembro / 2026 - CARTA CONTESTAÇÃO SEM RETENÇÃO', corpo: '<p>no valor de R$ 706,38 (...)</p>', anexo: 'CT-GRO-7459-202611-GFX.doc.pdf' },
  mO: { assunto: 'Contestação OI_SA x BRISANET - STFC/TU-RL - Novembro/2026', corpo: corpoOi('54,13', '54,13', '0,00'), anexo: '612_BRISANET_1.zip', rtf: rtfOi('03766') },
  mP: { assunto: 'Contestação OI_SA x BRISANET_MOVEL - SMP LD/VUM - Novembro/2026', corpo: corpoOi('896,93', '896,93', '0,00'), anexo: '641_BRISANET_MOVEL_1.zip', rtf: rtfOi('03768') },
  mQ: { assunto: 'Contestação OI_SA x BRISANET - STFC/TU-RL - Novembro/2026', corpo: corpoOi('54,13', '0,00', '54,13'), anexo: '612_BRISANET_2.zip', rtf: rtfOi('03769') },
  mR: { assunto: 'Contestação OI_SA x BRISANET - STFC/TU-RL - Novembro/2026', corpo: corpoOi('54,13', '54,13', '0,00'), anexo: '612_BRISANET_3.zip' },
  mZ: { assunto: 'DETRAF BRISANET_MOVEL - CLARO_SMS - novembro / 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO', corpo: '<p>segue</p>', anexo: 'Z.pdf' }
};
let seq = 0;
const unzipMock = b => { if (b.tipo && b.tipo !== 'application/zip') throw new Error('Argumento inválido: ContentType. Este argumento deveria ser do tipo: application/zip');
  if (b.zipOi) return b.rtf ? [{ getName: () => 'CT_1.rtf', getDataAsString: () => b.rtf }, { getName: () => 'CO.xls', getDataAsString: () => '' }] : [{ getName: () => 'CO.xls', getDataAsString: () => '' }];
  return [{ getName: () => 'word/document.xml', getDataAsString: () => b.xml }]; };
Object.assign(ctx, {
  Utilities: { formatDate: (d, tz, f) => f === 'dd/MM/yyyy' ? '10/12/2026' : f === 'yyyyMMddHHmmss' ? '20261211' + String(++seq).padStart(6, '0') : '10/12/2026 15:19',
    base64Encode: () => 'b64', unzip: unzipMock },
  Entrada_hash: b => 'hash-' + b,
  GmailApp: { getMessageById: id => ({ createDraftReplyAll: txt => { ctx.RASC = txt; return { getMessage: () => ({ getId: () => 'r-' + id }) }; }, getSubject: () => msgs[id].assunto, getBody: () => msgs[id].corpo, getDate: () => new Date(2026, 11, 10),
    getAttachments: () => [{ getName: () => msgs[id].anexo, copyBlob: () => { const b = { nome: msgs[id].anexo, getBytes: () => msgs[id].anexo, zipOi: true, rtf: msgs[id].rtf };
      b.copyBlob = () => Object.assign({}, b, { setContentType: function () { return this; } }); return b; } }].concat(msgs[id].docx ?
      [{ getName: () => msgs[id].docx, copyBlob: () => { const b = { nome: msgs[id].docx, xml: msgs[id].xml, getBytes: () => msgs[id].docx, tipo: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }; b.setContentType = t => { b.tipo = t; return b; }; return b; } }] : []) }) }
});
const item = (op, id, planilha, retencao) => ({ operadora: op, ref: { msgId: id, nome: msgs[id].anexo, interno: '' }, planilha, retencao });
const analisar = (itens, o1, lista) => { ctx.ITENS = itens; ctx.D = controle(o1); ctx.L = { aba: null, dados: [], lista: lista || [] }; return JSON.parse(JSON.stringify(run("CR_analisar('202611', ITENS, D, L, {})").map(CR_x => CR_x))); };

t('prévia: duas CT na mesma linha somam em O; SURF com retenção Sim; nada grava', () => {
  const r = analisar([item('TIM', 'mA', ctx.TIM_A), item('TIM', 'mB', ctx.TIM_B), item('SURF', 'mS', ctx.SURF)]);
  assert.deepStrictEqual(r.map(x => [x.status, x.linha, x.atual, x.novo, x.retencao, x.retencaoDoEmail]),
    [['APROVAR', 3, 0, -300.3, 'Não', true], ['APROVAR', 3, -300.3, -350.3, 'Não', true], ['APROVAR', 5, 0, -39.5, 'Sim', true]]);
  assert.ok(/O3 = -350,30/.test(r[1].grava.join()), r[1].grava.join());
  assert.ok(/Originais\/SURF\/Contestação\/202611/.test(r[2].grava.join()));
  assert.ok(r.every(x => x.avisos.length === 0), JSON.stringify(r.map(x => x.avisos)));
});
t('idempotência: protocolo já cadastrado = Já no sistema; a outra CT da linha soma com a que já está', () => {
  const ja = { id: 'CT-x', versao: 1, status: 'ATIVO', protocolo: 'CT-0001-WFMS-UNW-GGFC-2026', lado: 'RELACIONADA', operadora: 'TIM', tipoBrisa: 'STFC', tipoParceiro: 'SMP/STFC',
    periodo: '202611', valor: 300.3, retencao: 'Não', situacao: 'EM ESPERA' };
  const r = analisar([item('TIM', 'mA', ctx.TIM_A), item('TIM', 'mB', ctx.TIM_B)], -300.3, [ja]);
  assert.deepStrictEqual(r.map(x => [x.status, x.novo === undefined ? null : x.novo]), [['JA_NO_SISTEMA', null], ['APROVAR', -350.3]]);
});
t('erros: valor do corpo ≠ arquivo; tipo de serviço sem linha; período errado', () => {
  const r = analisar([item('TIM', 'mD', ctx.TIM_B), item('TIM', 'mX', ctx.TIM_X)]);
  assert.strictEqual(r[0].status, 'DIVERGENCIA'); assert.ok(/Corpo do e-mail diz R\$ 51,00/.test(msgsDiv(r[0])), msgsDiv(r[0]));
  assert.strictEqual(r[1].status, 'ERRO'); assert.ok(/LOCAL VU_M.*CR_LINHAS/.test(r[1].erros.join()), r[1].erros.join());
  ctx.ITENS = [item('TIM', 'mA', ctx.TIM_A)]; ctx.D = controle(); ctx.L = { dados: [], lista: [] };
  assert.ok(/não de 202612/.test(run("CR_analisar('202612', ITENS, D, L, {})[0].erros.join()")));
});
t('retenção fora do e-mail: fica para escolher; escolhida, vira Pronto', () => {
  assert.deepStrictEqual(analisar([item('SURF', 'mN', ctx.SURF)]).map(x => [x.status, x.retencao]), [['ESCOLHER', '']]);
  const r = analisar([item('SURF', 'mN', ctx.SURF, 'Sim')]);
  assert.deepStrictEqual([r[0].status, r[0].retencao, r[0].avisos.length], ['APROVAR', 'Sim', 1]);   // aviso: valor não achado no corpo
});
t('aprovação: confere de novo; o que muda desde a prévia é pulado e não entra na soma da linha', () => {
  const gravou = [];
  Object.assign(ctx, { Contest_aplicar: (p) => { gravou.push([p.nova.protocolo, p.celulas.map(c => c.col + ':' + c.novo).join(',')]); return ['ok']; },
    Persist_guardarOriginal: () => 'url', Log_registrar: () => {} });
  ctx.D0 = controle(); ctx.L0 = { dados: [], lista: [] };
  ctx.Contest_lerControle = () => ctx.D0; ctx.Contest_ler = () => ctx.L0; ctx.CR_lerReprovadas = () => ({});
  ctx.MARC = [Object.assign(item('TIM', 'mA', ctx.TIM_A), { hash: 'outro', valor: 300.3, aceito: true }),
    Object.assign(item('TIM', 'mB', ctx.TIM_B), { hash: 'hash-B.zip', valor: 50, aceito: true }),
    Object.assign(item('SURF', 'mS', ctx.SURF), { hash: 'hash-S.xlsx', valor: 39.5, aceito: true })];
  const r = run("CR_aprovarBusca('202611', MARC, 'rodrigo@x', {})");
  assert.deepStrictEqual(gravou, [['CT-0002-WFMS-UNW-GGFC-2026', '15:-50,16:Não'], ['SURF-202611-SMP', '15:-39.5,16:Sim']]);
  assert.strictEqual(r.gravadas.length, 2); assert.ok(/O3 = -50,00 · retenção Não/.test(r.gravadas[0]), r.gravadas[0]);
  assert.deepStrictEqual(Array.from(r.puladas), ['TIM CT-0001-WFMS-UNW-GGFC-2026: o arquivo mudou desde a prévia. Busque de novo.']);
});
t('VIVO: assunto "CONTESTAÇÃO TBRA X BRISANET - MM.AAAA" = período; consulta própria', () => {
  assert.strictEqual(run("CR_operadoraDoAssunto('CONTESTAÇÃO TBRA X BRISANET - 10.2026', '202610')"), 'VIVO');
  assert.strictEqual(run("CR_operadoraDoAssunto('CONTESTAÇÃO TBRA X BRISANET - 10.2026', '202611')"), '');
  assert.strictEqual(run("CR_operadoraDoAssunto('RES: CONTESTAÇÃO TBRA X BRISANET - 10.2026', '202610')"), 'VIVO');
  const q = run("CR_consultas('202610')");
  assert.ok(/subject:\(TBRA OR VIVO OR TELEFONICA\)/.test(q[2]) && /after:2026\/11\/01 before:2027\/02\/01/.test(q[2]), q[2]);
});
t('VIVO: base 10/2026 real = 585,22 (Σ Diferença VB, confere com TOTAL BRISANET − TBRA)', () => {
  const r = run('CR_lerVivo(VIVO_REAL.abas)');
  assert.deepStrictEqual([r.periodo, r.tipoServico, r.linhas.length, r.total, r.totalBrisanet, r.totalTbra, r.erros.length], ['202610', 'VU-M', 4, 585.22, 585.22, 0, 0]);
});
t('VIVO: diferença negativa desconta; G ≠ E − C é erro; bloco além do VU-M é erro; sem período é erro', () => {
  ctx.V = vivo('202611', [[39, 10, 25.5], [70, 30, 20]]);   // +15,50 e −10,00 = 5,50
  assert.deepStrictEqual([run('CR_lerVivo(V.abas).total'), run('CR_lerVivo(V.abas).erros.length')], [5.5, 0]);
  ctx.V = vivo('202611', [[39, 0, 10, 9.99]]);
  assert.ok(/Diferença VB 9,99 ≠ BRISANET 10,00 − TBRA 0,00/.test(divs('CR_lerVivo(V.abas)')));
  ctx.V = vivo('202611', [[39, 0, 10]], 'TU-RL');
  assert.ok(/Bloco não previsto.*TU-RL/.test(run('CR_lerVivo(V.abas).erros.join()')), run('CR_lerVivo(V.abas).erros.join()'));
  ctx.V = vivo('202611', [[39, 0, 10]]); ctx.V.abas.Contest[1] = [''];
  assert.ok(/sem o período/.test(run('CR_lerVivo(V.abas).erros.join()')));
  assert.ok(/aba Contest/.test(run('CR_lerVivo({}).erros.join()')));
});
t('VIVO: carta CT .docx dá protocolo e retenção (SEM → Não, COM → Sim, as duas → CONFLITO)', () => {
  ctx.X = cartaVivo('SEM', '202610'); assert.deepStrictEqual(JSON.parse(run('JSON.stringify((function(r){return [r.protocolo,r.retencao,r.periodos]})(CR_lerCartaDocx(X)))')), ['CT-374-2026', 'Não', ['202610']]);
  ctx.X = cartaVivo('COM', '202610'); assert.strictEqual(run('CR_lerCartaDocx(X).retencao'), 'Sim');
  ctx.X = cartaVivo('SEM', '202610') + 'com retenção'; assert.strictEqual(run('CR_lerCartaDocx(X).retencao'), 'CONFLITO');
  ctx.X = '<w:p><w:t>segue</w:t></w:p>'; assert.deepStrictEqual([run('CR_lerCartaDocx(X).protocolo'), run('CR_lerCartaDocx(X).retencao')], ['', '']);
});
t('VIVO: prévia grava O (−585,22) e P = Não na linha SMP/VIVO/STFC; sem docx é erro; carta de outro mês é erro', () => {
  const r = analisar([item('VIVO', 'mV', ctx.VIVO_11)]);
  assert.deepStrictEqual([r[0].status, r[0].protocolo, r[0].linha, r[0].novo, r[0].retencao, r[0].retencaoDoEmail, r[0].retencaoFonte, r[0].tipoParceiro],
    ['APROVAR', 'CT-374-2026', 6, -585.22, 'Não', true, 'carta CT', 'STFC'], JSON.stringify(r[0]));
  assert.deepStrictEqual(r[0].avisos, []);   // corpo sem valor não gera aviso para a VIVO
  const w = analisar([item('VIVO', 'mW', ctx.VIVO_11)]);
  assert.strictEqual(w[0].status, 'ERRO'); assert.ok(/sem a carta CT/.test(w[0].erros.join()), w[0].erros.join());
  msgs.mV.xml = cartaVivo('SEM', '202610');
  const o = analisar([item('VIVO', 'mV', ctx.VIVO_11)]); msgs.mV.xml = cartaVivo('SEM', '202611');
  assert.strictEqual(o[0].status, 'ERRO'); assert.ok(/carta CT fala de 202610/.test(o[0].erros.join()), o[0].erros.join());
});
t('CLARO: valor por extenso (com palavras quebradas pelo pdf.js)', () => {
  const e = x => run('CR_extenso(' + JSON.stringify(x) + ')');
  assert.deepStrictEqual([e('Nove mil e duzentos e noventa e dois   r eais'), e('Setecentos e seis reais e trinta e oito centavos'), e('um milhão e duzentos mil reais'),
    e('cento e um reais e um centavo'), e('Dezesseis mil, quatrocentos e treze reais e noventa centavos'), e('trinta e oito centavos'), e('mil reais'), e('segue anexo'), e('nove mil')],
    [929200, 70638, 120000000, 10101, 1641390, 38, 100000, null, null]);
});
t('CLARO: assunto com mês por extenso = período; "CARTA" obrigatório; consulta própria sem a palavra CLARO', () => {
  assert.strictEqual(run("CR_operadoraDoAssunto('DETRAF BRISANET MOVEL - CLARO LOCAL - SETEMBRO/ 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO', '202609')"), 'CLARO');
  assert.strictEqual(run("CR_operadoraDoAssunto('DETRAF BRISANET_MOVEL - CLARO_SMS - setembro / 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO', '202609')"), 'CLARO');
  assert.strictEqual(run("CR_operadoraDoAssunto('DETRAF BRISANET_MOVEL - CLARO_SMS - setembro / 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO', '202610')"), '');
  assert.strictEqual(run("CR_operadoraDoAssunto('DETRAF BRISANET MOVEL - CLARO LOCAL - SETEMBRO/ 2026', '202609')"), '');   // nosso DETRAF, não é contestação
  const q = run("CR_consultas('202609')");
  assert.ok(/^subject:\(CARTA\) subject:\(CONTESTACAO OR CONTESTAÇÃO\) filename:pdf has:attachment after:2026\/10\/01 before:2027\/01\/01$/.test(q[3]), q[3]);
});
t('CLARO: carta (texto do pdf.js) → protocolo, período do assunto da carta, tipo, valor = extenso, retenção', () => {
  const r = JSON.parse(run('JSON.stringify(CR_lerClaro(CLARO_BK.texto))'));
  assert.deepStrictEqual([r.protocolo, r.periodo, r.tipoServico, r.total, r.extenso, r.retencao, r.erros], ['CT-GNI-7460/2026', '202611', 'SMP/B&K', 9292, 929200, 'Sim', []]);
  const m = JSON.parse(run('JSON.stringify(CR_lerClaro(CLARO_SMS.texto))'));
  assert.deepStrictEqual([m.protocolo, m.tipoServico, m.total, m.retencao, m.erros], ['CT-GNI-7459/2026', 'SMP/SMS', 706.38, 'Não', []]);
  ctx.X = cartaClaro('1', 'SMP / B&K', 'novembro', 'Com', '9 . 292 ,00', 'Nove mil e duzentos e noventa e três reais');
  assert.ok(/≠ valor por extenso \(9\.293,00\)/.test(divs('CR_lerClaro(X)')), divs('CR_lerClaro(X)'));
  ctx.X = cartaClaro('1', 'SMP / B&K', 'novembro', [['Com', '10,00', 'dez reais'], ['Sem', '5,00', 'cinco reais']]);
  assert.ok(/tem 2 valores/.test(run('CR_lerClaro(X).erros.join()')));
  ctx.X = cartaClaro('1', 'SMP / B&K', 'novembro', 'Com', '10,00', 'xpto');
  assert.deepStrictEqual([run('CR_lerClaro(X).erros.length'), run('CR_lerClaro(X).avisosLeitura.length')], [0, 1]);   // extenso ilegível = aviso
  assert.ok(/OCR/.test(run("CR_lerClaro('   ').erros.join()")));
});
t('CLARO: prévia (B&K → linha SMP/CLARO/SMP, SMS → SMP/CLARO/SMS); assunto contra a carta', () => {
  const r = analisar([item('CLARO', 'mC', ctx.CLARO_BK), item('CLARO', 'mM', ctx.CLARO_SMS)]);
  assert.deepStrictEqual(r.map(x => [x.status, x.protocolo, x.linha, x.novo, x.retencao, x.retencaoFonte, x.tipoParceiro, x.avisos.length]),
    [['APROVAR', 'CT-GNI-7460/2026', 7, -9292, 'Sim', 'carta CT', 'SMP', 0], ['APROVAR', 'CT-GNI-7459/2026', 8, -706.38, 'Não', 'carta CT', 'SMS', 0]], JSON.stringify(r));
  const z = analisar([item('CLARO', 'mZ', ctx.CLARO_BK)]);   // assunto SMS + COM, carta B&K + Com
  assert.strictEqual(z[0].status, 'DIVERGENCIA'); assert.ok(/assunto do e-mail é de SMS, mas a carta é SMP\/B&K/.test(msgsDiv(z[0])), msgsDiv(z[0]));
  const w = analisar([item('CLARO', 'mC', ctx.CLARO_SMS)]);  // assunto LOCAL + COM, carta SMS + Sem
  assert.ok(/não é de SMS/.test(msgsDiv(w[0])) && /diz COM retenção e a carta diz Sem/.test(msgsDiv(w[0])), msgsDiv(w[0]));
  ctx.ITENS = [item('CLARO', 'mC', ctx.CLARO_BK)]; ctx.D = controle(); ctx.L = { dados: [], lista: [] };
  assert.ok(/não de 202610/.test(run("CR_analisar('202610', ITENS, D, L, {})[0].erros.join()")));
});
t('OI: assunto (OI_SA, mês por extenso = período) e consulta por zip', () => {
  assert.strictEqual(run("CR_operadoraDoAssunto('Contestação OI_SA x BRISANET - STFC/TU-RL - Outubro/2026', '202610')"), 'OI');
  assert.strictEqual(run("CR_operadoraDoAssunto('Contestação OI_SA x BRISANET_MOVEL - SMP LD/VUM - Outubro/2026', '202610')"), 'OI');
  assert.strictEqual(run("CR_operadoraDoAssunto('Contestação OI_SA x BRISANET - STFC/TU-RL - Outubro/2026', '202611')"), '');
  assert.strictEqual(run("CR_operadoraDoAssunto('DETRAF ITX - Brisanet x OI_SA - outubro / 2026', '202610')"), '');   // nosso DETRAF
  assert.ok(/^subject:\(CONTESTACAO OR CONTESTAÇÃO\) filename:zip has:attachment/.test(run("CR_consultas('202610')")[4]));
});
t('OI: planilha → Total Geral = soma das UFs, tipo Categoria/Remuneração, com/sem retenção', () => {
  const r = JSON.parse(run('JSON.stringify(CR_lerOi(OI_STFC.abas))'));
  assert.deepStrictEqual([r.documento, r.periodo, r.tipoServico, r.linhas.length, r.total, r.com, r.sem, r.retencao, r.erros], ['CO-BRISANET-2026-03766', '202611', 'STFC/TU-RL', 2, 54.13, 54.13, 0, 'Sim', []]);
  ctx.X = oi('d', 'STFC', 'TU-RL', [['AL', 10, 10, 0]], [10.01, 10, 0]); assert.ok(/Soma das UFs \(10,00\) ≠ Total Geral \(10,01\)/.test(divs('CR_lerOi(X.abas)')));
  ctx.X = oi('d', 'STFC', 'TU-RL', [['AL', 10, 6, 3]]); assert.ok(/com retenção 6,00 \+ sem 3,00 ≠ contestado 10,00/.test(divs('CR_lerOi(X.abas)')));
  ctx.X = oi('d', 'STFC', 'TU-RL', [['AL', 10, 10, 0], ['CE', 5, 5, 0, 'SMP LD']]); assert.ok(/mistura tipos/.test(run('CR_lerOi(X.abas).erros.join()')));
  ctx.X = oi('d', 'STFC', 'TU-RL', [['AL', 10, 10, 0], ['CE', 5, 0, 5]]); assert.strictEqual(run('CR_lerOi(X.abas).retencao'), 'MISTA');
  assert.strictEqual(run("CR_protocoloRtf('{\\\\b CT/OI/GRFO/03766/2026}')"), 'CT/OI/GRFO/03766/2026');
});
t('OI: prévia (TU-RL → STFC/OI/STFC, VUM → SMP/OI/STFC); corpo × planilha; sem carta = erro', () => {
  const r = analisar([item('OI', 'mO', ctx.OI_STFC), item('OI', 'mP', ctx.OI_SMP)]);
  assert.deepStrictEqual(r.map(x => [x.status, x.protocolo, x.linha, x.novo, x.retencao, x.retencaoFonte, x.tipoBrisa, x.avisos.length]),
    [['APROVAR', 'CT/OI/GRFO/03766/2026', 9, -54.13, 'Sim', 'corpo do e-mail', 'STFC', 0], ['APROVAR', 'CT/OI/GRFO/03768/2026', 10, -896.93, 'Sim', 'corpo do e-mail', 'SMP', 0]], JSON.stringify(r));
  const q = analisar([item('OI', 'mQ', ctx.OI_STFC)]);   // corpo diz sem retenção, planilha com
  assert.strictEqual(q[0].status, 'DIVERGENCIA'); assert.ok(/corpo do e-mail diz retenção Não e a planilha Sim/.test(msgsDiv(q[0])), msgsDiv(q[0]));
  const s = analisar([item('OI', 'mR', ctx.OI_STFC)]);
  assert.ok(/Não achei o número da carta/.test(s[0].erros.join()), s[0].erros.join());
  const t2 = analisar([item('OI', 'mP', ctx.OI_STFC)]);   // assunto SMP LD/VUM, planilha STFC/TU-RL
  assert.ok(/não cita o tipo da planilha \(STFC\/TU-RL/.test(msgsDiv(t2[0])), msgsDiv(t2[0]));
});
t('divergência: escolha + "li e aceito" libera; escolha fora das opções ou sem aceite continua Divergência', () => {
  // TIM com corpo R$ 51,00 e arquivo 50,00: opções 50,00 (arquivo) e 51,00 (corpo)
  let r = analisar([item('TIM', 'mD', ctx.TIM_B)]);
  assert.deepStrictEqual(r[0].decisoes.map(d => [d.id, d.opcoes.map(o => o.valor + ' ' + o.origem)]), [['VALOR', ['50 arquivo', '51 corpo do e-mail']]]);
  r = analisar([Object.assign(item('TIM', 'mD', ctx.TIM_B), { escolhas: { VALOR: 51 } })]);   // sem aceite
  assert.strictEqual(r[0].status, 'DIVERGENCIA');
  r = analisar([Object.assign(item('TIM', 'mD', ctx.TIM_B), { escolhas: { VALOR: 52 }, aceitoDiv: true })]);   // fora das opções
  assert.strictEqual(r[0].status, 'DIVERGENCIA');
  r = analisar([Object.assign(item('TIM', 'mD', ctx.TIM_B), { escolhas: { VALOR: 51 }, aceitoDiv: true })]);
  assert.deepStrictEqual([r[0].status, r[0].valor, r[0].novo], ['APROVAR', 51, -51]);
  assert.ok(/Corpo do e-mail diz R\$ 51,00 e o arquivo 50,00\. Escolhido: 51,00/.test(r[0].divergenciaAceita), r[0].divergenciaAceita);
  // OI: retenção corpo (Não) × planilha (Sim) → escolhe Sim
  r = analisar([Object.assign(item('OI', 'mQ', ctx.OI_STFC), { escolhas: { RETENCAO: 'Sim' }, aceitoDiv: true })]);
  assert.deepStrictEqual([r[0].status, r[0].retencao, r[0].novo], ['APROVAR', 'Sim', -54.13]);
  // só CONFERENCIA (sem opções): basta o aceite
  r = analisar([Object.assign(item('CLARO', 'mZ', ctx.CLARO_BK), { aceitoDiv: true })]);
  assert.deepStrictEqual([r[0].status, r[0].retencao, r[0].novo], ['APROVAR', 'Sim', -9292]);
});
t('divergência que continua travando: mês diferente do período é erro mesmo com aceite', () => {
  ctx.ITENS = [Object.assign(item('CLARO', 'mZ', ctx.CLARO_BK), { aceitoDiv: true })]; ctx.D = controle(); ctx.L = { dados: [], lista: [] };
  const r = run("CR_analisar('202610', ITENS, D, L, {})")[0];
  assert.strictEqual(r.status, 'ERRO'); assert.ok(/não de 202610/.test(r.erros.join()));
});
t('reprovada: o mesmo arquivo aparece como Reprovada (não confere de novo)', () => {
  ctx.ITENS = [item('OI', 'mQ', ctx.OI_STFC)]; ctx.D = controle();
  ctx.L = { dados: [], lista: [], reprovadas: { 'hash-612_BRISANET_2.zip': { data: '14/12/2026 15:02', usuario: 'rodrigo@x', protocolo: 'CT/OI/GRFO/03769/2026', motivo: 'retenção diverge', rascunho: 'https://x' } } };
  const r = run("CR_analisar('202611', ITENS, D, L, {})")[0];
  assert.deepStrictEqual([r.status, r.protocolo], ['REPROVADA', 'CT/OI/GRFO/03769/2026']); assert.ok(/Reprovado em 14\/12\/2026 15:02 por rodrigo@x/.test(r.motivo));
});
t('aprovação com divergência: grava o valor escolhido; sem aceite fica de fora', () => {
  const gravou = [], logs = [];
  Object.assign(ctx, { Contest_aplicar: (p) => { gravou.push([p.nova.protocolo, p.celulas.map(c => c.col + ':' + c.novo).join(','), p.nova.obs]); return ['ok']; },
    Log_registrar: (a, id, arq, h, res, det) => logs.push(det) });
  ctx.D0 = controle(); ctx.L0 = { dados: [], lista: [] };
  ctx.MARC = [Object.assign(item('TIM', 'mD', ctx.TIM_B), { hash: 'hash-D.zip', valor: 51, aceito: true, escolhas: { VALOR: 51 }, aceitoDiv: true }),
    Object.assign(item('OI', 'mQ', ctx.OI_STFC), { hash: 'hash-612_BRISANET_2.zip', valor: 54.13, aceito: true, escolhas: { RETENCAO: 'Sim' } })];
  const r = run("CR_aprovarBusca('202611', MARC, 'rodrigo@x', {})");
  assert.deepStrictEqual(gravou.map(g => g.slice(0, 2)), [['CT-0002-WFMS-UNW-GGFC-2026', '15:-51,16:Não']]);
  assert.ok(/DIVERGÊNCIA ACEITA: Corpo do e-mail diz R\$ 51,00/.test(gravou[0][2]) && /DIVERGÊNCIA ACEITA/.test(logs[0]), logs[0]);
  assert.ok(/divergência sem escolha ou sem "li e aceito"/.test(r.puladas.join()), r.puladas.join());
});
t('reprovar: registra por hash, cria rascunho de resposta (não envia) e é idempotente', () => {
  const linhas = [];
  Object.assign(ctx, { Api_exigirAutorizado: () => 'rodrigo@x', LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Persist_aba: () => ({ appendRow: r => linhas.push(r) }), Log_registrar: () => {}, CR_lerReprovadas: () => ({}) });
  ctx.IT = { operadora: 'OI', ref: { msgId: 'mQ', nome: '612_BRISANET_2.zip' }, hash: 'hash-612_BRISANET_2.zip', protocolo: 'CT/OI/GRFO/03769/2026' };
  ctx.TXT = run("CR_textoReprovacao('CT/OI/GRFO/03769/2026', '202611', 'a retenção do corpo não confere com a planilha.')");
  assert.ok(/período 11\/2026, porém identificamos divergência nos dados enviados: a retenção/.test(ctx.TXT));
  const r = run("api_contestReprovar('202611', IT, 'retenção diverge', TXT)");
  assert.strictEqual(r.ok, true, r.erro); assert.strictEqual(ctx.RASC, ctx.TXT);
  assert.ok(/#drafts\?compose=r-mQ$/.test(r.reprovacao.rascunho));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(linhas[0].slice(1, 10))), ['rodrigo@x', "'202611", 'OI', 'CT/OI/GRFO/03769/2026', '612_BRISANET_2.zip', 'hash-612_BRISANET_2.zip', 'retenção diverge', r.reprovacao.rascunho, 'REPROVADA']);
  ctx.IT.hash = 'outro'; assert.ok(/mudou desde a busca/.test(run("api_contestReprovar('202611', IT, 'x', 'y')").erro));
  ctx.CR_lerReprovadas = () => ({ outro: { motivo: 'x' } }); assert.strictEqual(run("api_contestReprovar('202611', IT, 'x', 'y')").jaEstava, true);
  assert.strictEqual(run("api_contestReprovar('202611', IT, '', 'y')").ok, false);
});
t('CLARO 11/2026: assunto da carta só "SMP"; serviço pelo texto ("para o serviço SMS") ou, sem ele, pelo assunto do e-mail', () => {
  const carta = (corpo) => 'CT - GNI - 7490 /   2026   -   GFX \n Assunto: Contestação DETRAF Claro   SMP   X BRISANET SMP   - \n novembro /   2026 . \n' +
    ' Analisando o demonstrativo enviado pela   BRISANET SMP   referente ao tráfego \n do   mês   de   novembro /   2026   ' + corpo + ',   foram   identificadas \n' +
    ' Valor para Contestação   Com   Retenção : \n R$ 886,41 (oitocentos e oitenta e seis reais e quarenta e um \n centavos). \n';
  ctx.X = carta('para   o   serviço   SMS');
  assert.deepStrictEqual([run('CR_lerClaro(X).tipoServico'), run('CR_lerClaro(X).total'), run('CR_lerClaro(X).protocolo'), run('CR_lerClaro(X).erros.length')], ['SMP/SMS', 886.41, 'CT-GNI-7490/2026', 0]);
  ctx.CLARO_SO_SMP = { texto: carta('') };
  assert.strictEqual(run('CR_lerClaro(CLARO_SO_SMP.texto).tipoServico'), 'SMP');
  const r = analisar([item('CLARO', 'mM', ctx.CLARO_SO_SMP)]);   // assunto CLARO_SMS ... SEM RETENÇÃO × carta Com → divergência de retenção
  assert.deepStrictEqual([r[0].tipoServico, r[0].tipoParceiro, r[0].avisos.some(a => /pelo assunto do e-mail, SMP\/SMS/.test(a.mensagem))], ['SMP/SMS', 'SMS', true], JSON.stringify(r[0]));
});
console.log('\n' + ok + ' testes ok');

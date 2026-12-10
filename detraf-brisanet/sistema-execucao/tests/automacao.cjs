// Testes da automação da coluna I: paridade com a automação da planilha (automacao-planilha/ValorCredor.gs)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  - ' + n); };
const novo = vm.createContext({ console }); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Automacao.gs'), 'utf8'), novo);
const velho = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'automacao-planilha', 'ValorCredor.gs'), 'utf8'), velho);
const N = s => vm.runInContext(s, novo), V = s => vm.runInContext(s, velho);

t('mesmo mapa de assuntos da planilha', () => {
  assert.deepStrictEqual(JSON.parse(N('JSON.stringify(AUTO_REGRAS)')), JSON.parse(V('JSON.stringify(MAPA_OPERADORAS)')));
});
t('mesma query do Gmail para todas as regras', () => {
  const n = N('AUTO_REGRAS.length');
  for (let i = 0; i < n; i++) for (const m of ['202601', '202611', '202612'])
    assert.strictEqual(N(`Auto_queryGmail(AUTO_REGRAS[${i}], '${m}')`), V(`gerarQueryGmail(MAPA_OPERADORAS[${i}], '${m}')`));
});
t('mesmo filtro de arquivo por regra (nomes reais de DETRAF)', () => {
  const nomes = ['DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1.CSV', 'DETRAF_202611_BRISANET_MOVEL_TIM SA_SMS.CSV', 'DETRAF_202611_BRISANET_MOVEL_TIM SA_ITX.CSV',
    'DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1.CSV', 'RESUMO_DETRAF_BRISANET_OI S.A._ITX_202611.RTF', 'DETRAF_BRISANET_TELEFONICA FIXA_ITX_202611.CSV',
    'DETRAF_BRISANET_MOVEL_HOME_CLARO_202611.CSV', 'DETRAF_BRISANET_SURF_TELECOM_ITX_202611.XLSX', 'DETRAF_BRISANET_CLARO_ITX_202611.CSV',
    'DETRAF_BRISANET_MOVEL_TIM_SA_LOCAL_202611_20261203123522.CSV', 'DETRAF_BRISANET_MOVEL_VIVO_LOCAL_202611_20261203124251.CSV',
    'DETRAF_BRISANET_MOVEL_CLARO_SA_LOCAL_202611_20261203124603.CSV', 'DETRAF_BRISANET_MOVEL_SURF_SMS_202611_1.CSV', 'DETRAF_BRISANET_MOVEL_SURF_TELECOM_ITX_202611.CSV'];
  const n = N('AUTO_REGRAS.length');
  for (let i = 0; i < n; i++) for (const nome of nomes) for (const sme of [true, false])
    assert.strictEqual(N(`Auto_validarArquivo(${JSON.stringify(nome)}, AUTO_REGRAS[${i}], ${sme})`), V(`validarArquivoParaRegra(${JSON.stringify(nome)}, MAPA_OPERADORAS[${i}], ${sme})`), nome + ' regra ' + i);
});
t('assunto do e-mail × regra: mesmo resultado na planilha e no sistema', () => {
  const assuntos = ['DETRAF BRISANET MOVEL - CLARO LOCAL - NOVEMBRO/ 2026', 'DETRAF BRISANET MOVEL - VIVO LOCAL - NOVEMBRO/ 2026',
    'DETRAF BRISANET MOVEL - TIM LOCAL - NOVEMBRO/ 2026', 'DETRAF BRISANET MÓVEL - TIM SA LOCAL - novembro 2026', 'DETRAF BRISANET - CLARO FIXA_ITX novembro 2026',
    'DETRAF BRISANET_MOVEL - TIM SA_SMS novembro 2026', 'DETRAF BRISANET MOVEL - SURF SMS - NOVEMBRO/ 2026', 'DETRAF ITX - Brisanet Movel x TIM SA - novembro / 2026'];
  const n = N('AUTO_REGRAS.length');
  for (let i = 0; i < n; i++) for (const a of assuntos)
    assert.strictEqual(N(`Auto_assuntoBate(${JSON.stringify(a)}, AUTO_REGRAS[${i}])`), V(`assuntoBateComRegra(${JSON.stringify(a)}, MAPA_OPERADORAS[${i}])`), a + ' regra ' + i);
});
t('SMP → SMP LOCAL (10/12): assunto real acha a regra certa e só ela', () => {
  const quem = a => JSON.parse(N(`JSON.stringify(AUTO_REGRAS.filter(r => Auto_assuntoBate(${JSON.stringify(a)}, r)).map(r => r.operadora + ' ' + r.tipoBrisa + '>' + r.tipoRel))`));
  assert.deepStrictEqual(quem('DETRAF BRISANET MOVEL - CLARO LOCAL - NOVEMBRO/ 2026'), ['CLARO SMP>SMP', 'CLARO SMP>LOCAL']);
  assert.deepStrictEqual(quem('DETRAF BRISANET MOVEL - TIM LOCAL - NOVEMBRO/ 2026'), ['TIM SMP>SMP', 'TIM SMP>LOCAL']);
  assert.deepStrictEqual(quem('DETRAF BRISANET MOVEL - VIVO LOCAL - NOVEMBRO/ 2026'), ['VIVO SMP>SMP', 'VIVO SMP>LOCAL']);
  assert.deepStrictEqual(quem('DETRAF BRISANET MÓVEL - CLARO SA LOCAL - NOVEMBRO/ 2026'), ['CLARO SMP>SMP', 'CLARO SMP>LOCAL']);   // se voltar com "SA"
  assert.deepStrictEqual(quem('DETRAF BRISANET MOVEL - SURF SMS - NOVEMBRO/ 2026'), ['SURF SMP>SMS']);
  assert.deepStrictEqual(quem('DETRAF BRISANET_MOVEL - SURF_TELECOM_SMS novembro 2026'), ['SURF SMP>SMS']);
  assert.strictEqual(N("Auto_queryGmail(Auto_regra('SMP','CLARO','SMP'), '202611')"),
    'subject:(DETRAF) subject:(BRISANET) subject:(MOVEL) subject:(CLARO) subject:(LOCAL OR SME OR HOME) subject:(novembro) 2026 has:attachment');
  // CSV real de cada operadora serve só para a linha SMP → SMP dela
  const ok = (nome, op) => N(`Auto_validarArquivo(${JSON.stringify(nome)}, Auto_regra('SMP','${op}','SMP'), Auto_exigeSME('SMP','${op}','SMP'))`);
  for (const [nome, dono] of [['DETRAF_BRISANET_MOVEL_TIM_SA_LOCAL_202611_20261203123522.csv', 'TIM'], ['DETRAF_BRISANET_MOVEL_VIVO_LOCAL_202611_20261203124251.csv', 'VIVO'],
    ['DETRAF_BRISANET_MOVEL_CLARO_SA_LOCAL_202611_20261203124603.csv', 'CLARO']]) for (const op of ['TIM', 'VIVO', 'CLARO']) assert.strictEqual(ok(nome, op), op === dono, nome + ' ' + op);
  // SURF SMS: arquivo com SURF + SMS + BRISANET MOVEL; não pega o ITX nem o SME
  const surf = nome => N(`Auto_validarArquivo(${JSON.stringify(nome)}, Auto_regra('SMP','SURF','SMS'), false)`);
  assert.strictEqual(surf('DETRAF_BRISANET_MOVEL_SURF_SMS_202611_1.CSV'), true);
  assert.strictEqual(surf('DETRAF_BRISANET_MOVEL_SURF_TELECOM_SMS_202611.CSV'), true);
  assert.strictEqual(surf('DETRAF_BRISANET_MOVEL_SURF_TELECOM_ITX_202611.CSV'), false);
  assert.strictEqual(surf('DETRAF_BRISANET_SURF_TELECOM_SMS_202611.CSV'), false);
});
t('mesma soma do CSV (tipo 0/00 e fallback 10/20/30) e mesmo mês no nome', () => {
  const l = (c0, c5, v) => [c0, '', '', '', '', c5, '', '', '', '', '', '', '', '', v].join(';');
  const csvs = [[l('1', '0', '10,50'), l('1', '00', '1.234,56'), l('1', '1', '99,00')].join('\r\n'), [l('10', 'X', '5,00'), l('20', 'X', '7,25'), l('90', 'X', '1,00')].join('\n'), 'nada'];
  for (const c of csvs) assert.strictEqual(N(`Auto_somaCsv(${JSON.stringify(c)})`), Math.round(V(`calcularSomaArquivo(${JSON.stringify(c)})`) * 100) / 100);
  for (const nome of ['A_202611_B.CSV', 'A_202611.CSV', 'A202611.CSV', 'A_2026111_B.CSV']) assert.strictEqual(N(`Auto_testarMes('${nome}', '202611')`), V(`testarMes('${nome}', '202611')`));
});
t('regra nova: zero digitado não é célula vazia (a planilha tratava como vazia)', () => {
  assert.strictEqual(N("Auto_vazia('')"), true); assert.strictEqual(N('Auto_vazia(null)'), true);
  assert.strictEqual(N('Auto_vazia(0)'), false); assert.strictEqual(V('celulaEstaVazia(0)'), true);
});
t('valor da linha: CSV do e-mail; sem CSV cai no RTF; higienização do milhar', () => {
  const l = v => ['1', '', '', '', '', '0', '', '', '', '', '', '', '', '', v].join(';');
  novo.arqs = [{ nome: 'DETRAF_BRISANET_CLARO FIXA_ITX_202611.CSV', tipo: 'CSV', texto: l('100,10') + '\n' + l('0,90') },
    { nome: 'RESUMO_BRISANET_OI S.A._ITX_202611.RTF', tipo: 'RTF', texto: 'Total R$ 1.500,25 bla' }];
  assert.deepStrictEqual(JSON.parse(N("JSON.stringify(Auto_valorDaLinha(Auto_regra('STFC','CLARO','STFC'), false, arqs))")), { valor: 101, fonte: 'CSV', arquivos: ['DETRAF_BRISANET_CLARO FIXA_ITX_202611.CSV'] });
  assert.strictEqual(N("Auto_valorDaLinha(Auto_regra('STFC','OI','STFC'), false, arqs).valor"), 1500.25);
  assert.strictEqual(N("Auto_valorDaLinha(Auto_regra('STFC','TIM','STFC'), false, arqs)"), null);
  assert.strictEqual(N(`Auto_higienizarCsv(${JSON.stringify(l('1.234,56'))}).texto.split(';')[14]`), '1234,56');
});
t('formato de moeda das mensagens', () => { assert.strictEqual(N('Auto_brl(23331.23)'), 'R$ 23.331,23'); assert.strictEqual(N('Auto_brl(-5)'), 'R$ -5,00'); });
t('prévia: anexo de um e-mail serve para outra linha (como a planilha, que salva tudo no Drive) e explica o não encontrado', () => {
  const l = v => ['1', '', '', '', '', '0', '', '', '', '', '', '', '', '', v].join(';');
  const blob = (nome, texto) => ({ getName: () => nome, getBytes: () => [65], getDataAsString: () => texto, copyBlob() { return this; } });
  const msg = (assunto, anexos) => ({ getId: () => 'm1', getSubject: () => assunto, getDate: () => new Date(2026, 11, 3), getAttachments: () => anexos });
  const ctx = vm.createContext({ console, Logger: { log() {} } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Automacao.gs'), 'utf8'), ctx);
  Object.assign(ctx, {
    CTRL_PRIM: 3, CTRL_COL_I: 9,
    Config_obter: k => k, Controle_norm: s => String(s || '').toUpperCase().trim(),
    Rel_periodoControle: g => String(g), Rel_valorControle: v => Number(v),
    Session: { getEffectiveUser: () => ({ getEmail: () => 'detraf@empresa' }), getActiveUser: () => ({ getEmail: () => '' }) },
    Utilities: { formatDate: () => '03/12/2026 10:00', unzip: () => [], newBlob: (t, m, n) => blob(n, t) },
    DriveApp: { getFolderById: () => ({ getFiles: () => ({ hasNext: () => false }) }) },
    GmailApp: { search: q => /CLARO\) subject:\(FIXA/.test(q) ? [{ getMessages: () => [msg('DETRAF BRISANET - CLARO FIXA_ITX novembro 2026', [
      blob('DETRAF_BRISANET_CLARO FIXA_ITX_202611.CSV', l('100,00')), blob('DETRAF_BRISANET_CLARO_ITX_202611.CSV', l('50,00'))])] }]
      : /OI\)/.test(q) ? [{ getMessages: () => [msg('Outro assunto', [])] }] : [] },
    Persist_controle: () => ({ getSheetByName: () => ({ getLastRow: () => 5, getRange: () => ({ getValues: () => [
      ['', 'STFC', 'CLARO', 'STFC', '', '', '202611', '', ''], ['', 'STFC', 'CLARO', 'SMP', '', '', '202611', '', ''], ['', 'STFC', 'OI', 'STFC', '', '', '202611', '', '']] }) }) })
  });
  const r = JSON.parse(JSON.stringify(vm.runInContext("Auto_simular('202611')", ctx).map(x => Object.assign({}, x, { _novos: undefined }))));
  assert.deepStrictEqual(r.map(x => [x.linha, x.status, x.valor === undefined ? null : x.valor]), [[3, "PREENCHER", 100], [4, "PREENCHER", 50], [5, "NAO_ACHOU", null]]);
  assert.ok(/detraf@empresa devolveu 1 conversa/.test(r[2].motivo) && /Outro assunto/.test(r[2].motivo), r[2].motivo);
  assert.deepStrictEqual(vm.runInContext("Auto_simular('202611', {4:true}, true)", ctx).map(x => [x.linha, x.valor, x._novos.length]).join(), "4,50,1");
});
t('v0.11.0: um lote por arquivo; RTF vira só coluna I; status do lote vem da conferência', () => {
  const ctx = vm.createContext({ console }); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Automacao.gs'), 'utf8'), ctx);
  ctx.CTRL_COL_I = 9; ctx.Modelo_centavosParaReais = c => c / 100; ctx.Calculo_tituloBloco = g => g.chave;
  const up = n => ({ nome: n, blob: {} });
  ctx.linhas = [
    { linha: 10, status: 'PREENCHER', fonte: 'CSV', _ups: [up('A.csv')] }, { linha: 11, status: 'PREENCHER', fonte: 'CSV', _ups: [up('A.csv')] },
    { linha: 12, status: 'JA_PREENCHIDA', fonte: 'CSV', _ups: [up('B.zip')] }, { linha: 13, status: 'PREENCHER', fonte: 'RTF' },
    { linha: 14, status: 'JA_PREENCHIDA', fonte: 'RTF' }, { linha: 15, status: 'NAO_ACHOU' }];
  const gl = vm.runInContext('Auto_gruposLote(linhas)', ctx);
  assert.deepStrictEqual(Array.from(gl.ordem), ['A.csv', 'B.zip']);
  assert.deepStrictEqual(Array.from(gl.grupos['A.csv'].linhas), [10, 11]);
  assert.deepStrictEqual(ctx.linhas.map(l => l.status), ['PREENCHER', 'PREENCHER', 'JA_PREENCHIDA', 'SO_COLUNA_I', 'JA_PREENCHIDA', 'NAO_ACHOU']);
  const r = (o) => Object.assign({ leituras: [{ registros: [{ valorCentavos: 1000 }, { valorCentavos: 550 }], rejeitadas: [], totalDeclaradoCentavos: null }],
    agrupado: { grupos: [{ chave: 'G', totalCentavos: 1550 }] }, bk: [], validacao: { erros: [], avisos: [] }, plano: { operacoes: [] } }, o);
  const res = rr => { const tela = {}; ctx.rr = rr; ctx.tela = tela; vm.runInContext('Auto_resumoLote(tela, rr)', ctx); return tela; };
  let t1 = res(r({ plano: { operacoes: [{ col: 9, acao: 'ESCREVER', atual: 0, novo: 15.5, rotulo: 'I10' }] } }));
  assert.strictEqual(t1.status, 'PRONTO'); assert.strictEqual(t1.total, 15.5); assert.strictEqual(t1.linhasArquivo, 2); assert.strictEqual(t1.grava.length, 1);
  assert.strictEqual(res(r({ validacao: { erros: [], avisos: [{ id: 'SEM_TOTAL_DECLARADO', mensagem: 'x' }] } })).status, 'AVISO');
  assert.strictEqual(res(r({ validacao: { erros: [{ codigo: 'ARQUIVO_JA_APROVADO', mensagem: 'já' }], avisos: [] } })).status, 'JA_NO_SISTEMA');
  assert.strictEqual(res(r({ validacao: { erros: [{ codigo: 'TOTAL_DIVERGENTE', mensagem: 'dif' }], avisos: [] } })).status, 'ERRO');
  // coluna I preenchida com valor diferente: a busca não troca (regra de 09/12)
  const t4 = res(r({ plano: { operacoes: [{ col: 9, acao: 'SOBRESCREVER', atual: 700, novo: 15.5, rotulo: 'I12' }] } }));
  assert.strictEqual(t4.status, 'JA_PREENCHIDA'); assert.ok(/não troca/.test(t4.motivo));
  // coluna I igual: cria o lançamento sem mexer na planilha (decisão de 10/12)
  const t5 = res(r({ plano: { operacoes: [{ col: 9, acao: 'IGUAL', atual: 15.5, novo: 15.5, rotulo: 'I12' }] } }));
  assert.strictEqual(t5.status, 'PRONTO'); assert.strictEqual(t5.grava.length, 0); assert.deepStrictEqual(Array.from(t5.iguais), ['I12']);
});
t('v0.11.1: Api_gravarAnalises grava vários arquivos com 1 plano do Controle e 1 Devedor; aviso sem aceite não grava nada', () => {
  const ctx = vm.createContext({ console }); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Api.gs'), 'utf8'), ctx);
  const calls = { lote: [], det: [], plano: 0, aplicar: 0, dev: 0, orig: 0, log: [] };
  Object.assign(ctx, {
    Memo_desligar() {}, Utilities: { formatDate: () => '20261210-120000' }, Modelo_centavosParaReais: c => c / 100, Calculo_tituloBloco: g => g.chave,
    Persist_gravarLote: (id, g) => { calls.lote.push(id); return { n: g.length, versaoPorChave: {}, loteAnteriorPorChave: {} }; },
    Persist_gravarDetalhe: (p, g, id) => { calls.det.push(id); return 2; },
    Api_planoControle: (agr) => { calls.plano++; calls.grupos = agr.grupos.map(g => g.chave); return { erros: [], avisos: [], criarBlocos: [], operacoes: [] }; },
    Controle_aplicar: () => { calls.aplicar++; return ['ok']; }, Api_periodosDoLote: () => ['202611'],
    Devedor_garantirAba: () => ({ log: null }), Devedor_planilha: () => ({}), Devedor_republicar: () => { calls.dev++; return []; },
    Rel_nomeOriginalDrive: n => n, Persist_guardarOriginal: () => { calls.orig++; }, Log_registrar: (a, id, n, h, res) => calls.log.push(res)
  });
  const r = (k, avisos) => ({ uploads: [{ nome: k + '.csv', hash: 'h' + k }], validacao: { podeAprovar: true, avisos: avisos || [], erros: [] },
    leituras: [{ registros: [{ valorCentavos: 150 }], parserId: 'detraf-csv' }], agrupado: { grupos: [{ chave: k, totalCentavos: 150, periodo: '202611' }] },
    contexto: { ativos: [] }, plano: null, bk: [], periodo: '202611' });
  ctx.itens = [{ r: r('A') }, { r: r('B', [{ id: 'SEM_TOTAL_DECLARADO', mensagem: 'x' }]), aceites: ['SEM_TOTAL_DECLARADO'] }];
  const res = vm.runInContext('Api_gravarAnalises(itens, "u@x", "AUTO_APROVAR")', ctx);
  assert.ok(res.ok, res.erro);
  assert.deepStrictEqual(calls.lote, ['20261210-120000-01', '20261210-120000-02']); assert.deepStrictEqual(calls.det, calls.lote);
  assert.strictEqual(calls.plano, 1); assert.deepStrictEqual(Array.from(calls.grupos), ['A', 'B']); assert.strictEqual(calls.aplicar, 1); assert.strictEqual(calls.dev, 1);
  assert.strictEqual(calls.orig, 2); assert.deepStrictEqual(calls.log, ['GRAVADO', 'GRAVADO']); assert.strictEqual(res.itens[1].total, 1.5);
  // aviso sem aceite: nada gravado
  calls.lote = []; ctx.itens = [{ r: r('C') }, { r: r('D', [{ id: 'VARIACAO:D', mensagem: 'y' }]) }];
  const res2 = vm.runInContext('Api_gravarAnalises(itens, "u@x", "AUTO_APROVAR")', ctx);
  assert.strictEqual(res2.ok, false); assert.ok(/D\.csv: 1 aviso/.test(res2.erro), res2.erro); assert.strictEqual(calls.lote.length, 0);
});
console.log(`\n${ok} testes da automação passaram`);

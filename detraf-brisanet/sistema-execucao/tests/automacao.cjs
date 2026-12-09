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
    assert.strictEqual(N(`Auto_queryGmail(AUTO_REGRAS[${i}].assunto, '${m}')`), V(`gerarQueryGmail(MAPA_OPERADORAS[${i}].assunto, '${m}')`));
});
t('mesmo filtro de arquivo por regra (nomes reais de DETRAF)', () => {
  const nomes = ['DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1.CSV', 'DETRAF_202611_BRISANET_MOVEL_TIM SA_SMS.CSV', 'DETRAF_202611_BRISANET_MOVEL_TIM SA_ITX.CSV',
    'DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1.CSV', 'RESUMO_DETRAF_BRISANET_OI S.A._ITX_202611.RTF', 'DETRAF_BRISANET_TELEFONICA FIXA_ITX_202611.CSV',
    'DETRAF_BRISANET_MOVEL_HOME_CLARO_202611.CSV', 'DETRAF_BRISANET_SURF_TELECOM_ITX_202611.XLSX', 'DETRAF_BRISANET_CLARO_ITX_202611.CSV'];
  const n = N('AUTO_REGRAS.length');
  for (let i = 0; i < n; i++) for (const nome of nomes) for (const sme of [true, false])
    assert.strictEqual(N(`Auto_validarArquivo(${JSON.stringify(nome)}, AUTO_REGRAS[${i}], ${sme})`), V(`validarArquivoParaRegra(${JSON.stringify(nome)}, MAPA_OPERADORAS[${i}], ${sme})`), nome + ' regra ' + i);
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
console.log(`\n${ok} testes da automação passaram`);

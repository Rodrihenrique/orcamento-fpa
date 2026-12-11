// Testes das camadas puras (Modelo, Parsers, Calculo, Validacao) sem Apps Script.
// Uso: node tests/run.cjs   (a partir de detraf-brisanet/sistema-execucao)
// Os dados abaixo são sintéticos; layout das colunas segue o Auditor (0,1,2,5,7,8,9,14).
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console });
['Modelo.gs', 'CtTotal.gs', 'Parsers.gs', 'Calculo.gs', 'Validacao.gs', 'BillKeep.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = code => vm.runInContext(code, ctx);

// col: 0 eotB;1 eotR;2 mes;3;4;5 tipoRel;6;7 grupo;8 qtde;9 min;10-13;14 valor;15
const linha = (b, r, mes, tipo, qtde, min, valor) =>
  [b, r, mes, '', '', tipo, '', 'N', qtde, min, '0', '0', '0', '0', valor, ''].join(';');

let ok = 0;
const t = (nome, fn) => { fn(); ok++; console.log('ok  -', nome); };

t('moeda: milhar+vírgula, só vírgula, só ponto, aspas', () => {
  assert.strictEqual(run('Modelo_moedaParaCentavos("1.333,42")'), 133342);
  assert.strictEqual(run('Modelo_moedaParaCentavos("12,5")'), 1250);
  assert.strictEqual(run('Modelo_moedaParaCentavos("12.50")'), 1250);
  assert.strictEqual(run('Modelo_moedaParaCentavos("\\"1.000,00\\"")'), 100000);
  assert.ok(Number.isNaN(run('Modelo_moedaParaCentavos("abc")')));
});

const mapa = {
  '001': { operadora: 'BRISANET', uf: 'CE', tipo: 'STFC', mapeada: true },
  '100': { operadora: 'CLARO', uf: 'SP', tipo: 'STFC', mapeada: true }
};
ctx.mapa = mapa;

const csv = [
  'cabecalho;qualquer;coisa;a;b;tipo;x',                 // rejeitada (<6 colunas válidas / tipo != 0)
  linha('1', '100', '202610', '0', '10', '5,0', '1.000,50'),
  linha('1', '100', '202610', '0', '2', '1,0', '99,50'),
  linha('1', '100', '202610', '1', '0', '0', '5.000,00'),   // subtotal (tipo 1) → rejeitada
  linha('1', '100', '202610', '0', '1', '1,0', 'xx')         // valor inválido → rejeitada com motivo
].join('\n');

ctx.arq = { nome: 'CLARO_202610_C_ITX.csv', texto: csv, hash: 'h1' };

t('parser CSV: separa válidas e rejeitadas, soma em centavos', () => {
  const r = run('Parsers_ler(arq)');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.registros.length, 2);
  assert.strictEqual(r.rejeitadas.length, 3);
  // 1.000,50 + 99,50 = 1.100,00 → 110000 centavos
  assert.strictEqual(r.registros.reduce((s, x) => s + x.valorCentavos, 0), 110000);
  assert.strictEqual(r.registros[0].eotBilhetagem, '001'); // normalizou EOT
  assert.strictEqual(r.registros[0].colunas.length, 16);
});

t('agrupar: direção EMISSAO quando brisanet é a bilhetagem; chave única', () => {
  ctx.leit = run('Parsers_ler(arq)');
  const ag = run('Calculo_agrupar(leit.registros, mapa)');
  assert.strictEqual(ag.grupos.length, 1);
  assert.strictEqual(ag.grupos[0].direcao, 'EMISSAO');
  assert.strictEqual(ag.grupos[0].chave, '202610|STFC|STFC|CLARO_FIXA|EMISSAO');
  assert.strictEqual(ag.totalCentavos, 110000);
  assert.strictEqual(ag.eotsNaoMapeadas.length, 0);
});

const ctxVal = (extra = {}) => Object.assign({
  periodoEsperado: '', hashesAprovados: {}, ativosPorChave: {}, anteriorPorSerie: {},
  limiteVariacaoPct: 30, toleranciaTotalCentavos: 1
}, extra);

t('validação: erro por valor não numérico bloqueia', () => {
  ctx.ag = run('Calculo_agrupar(leit.registros, mapa)');
  ctx.cv = ctxVal();
  const v = run('Validacao_executar([leit], ag, cv)');
  assert.ok(v.erros.some(e => e.codigo === 'VALOR_NAO_NUMERICO'));
  assert.strictEqual(v.podeAprovar, false);
});

t('validação: hash já aprovado bloqueia (idempotência)', () => {
  ctx.cv = ctxVal({ hashesAprovados: { h1: { lote: 'L1', data: '01/10/2026' } } });
  const v = run('Validacao_executar([leit], ag, cv)');
  assert.ok(v.erros.some(e => e.codigo === 'ARQUIVO_JA_APROVADO'));
});

// arquivo limpo
ctx.arq2 = { nome: 'CLARO_202610_C_ITX.csv', texto: linha('1', '100', '202610', '0', '10', '5,0', '1.000,00'), hash: 'h2' };
ctx.leit2 = run('Parsers_ler(arq2)');
ctx.ag2 = run('Calculo_agrupar(leit2.registros, mapa)');

t('validação: arquivo limpo aprova; avisa que não confere total declarado', () => {
  ctx.cv = ctxVal();
  const v = run('Validacao_executar([leit2], ag2, cv)');
  assert.strictEqual(v.podeAprovar, true);
  assert.ok(v.avisos.some(a => a.id === 'SEM_TOTAL_DECLARADO'));
});

t('validação: variação > limite e substituição de valor validado viram aviso', () => {
  ctx.cv = ctxVal({
    anteriorPorSerie: { 'STFC|STFC|CLARO_FIXA|EMISSAO': 50000 },
    ativosPorChave: { '202610|STFC|STFC|CLARO_FIXA|EMISSAO': { valorCentavos: 90000, hash: 'x', lote: 'L0' } }
  });
  const v = run('Validacao_executar([leit2], ag2, cv)');
  assert.ok(v.avisos.some(a => a.id.startsWith('VARIACAO:')));
  assert.ok(v.avisos.some(a => a.id.startsWith('SUBSTITUI_VALIDADO:')));
  assert.strictEqual(v.podeAprovar, true);
});

t('validação: dois períodos no lote bloqueia', () => {
  ctx.arq3 = { nome: 'X.csv', texto: linha('1', '100', '202610', '0', '1', '1,0', '1,00') + '\n' + linha('1', '100', '202611', '0', '1', '1,0', '1,00'), hash: 'h3' };
  ctx.leit3 = run('Parsers_ler(arq3)');
  ctx.ag3 = run('Calculo_agrupar(leit3.registros, mapa)');
  ctx.cv = ctxVal();
  const v = run('Validacao_executar([leit3], ag3, cv)');
  assert.ok(v.erros.some(e => e.codigo === 'MULTIPLOS_PERIODOS'));
});

t('parser: formato não reconhecido não derruba (erro isolado)', () => {
  ctx.arq4 = { nome: 'nota.pdf', texto: '%PDF-1.4 ...', hash: 'h4' };
  const r = run('Parsers_ler(arq4)');
  assert.strictEqual(r.ok, false);
  assert.ok(/não reconhecido/.test(r.erro));
});

// ---- formatos reais (layouts vistos em out/2026, dados sintéticos) ----------------
t('CT: texto de PDF e RTF → centavos', () => {
  ctx.ct1 = 'Estamos encaminhando ... com a BRISANET SMP, no valor de R$ 2.238,30 (dois mil duzentos)';
  assert.strictEqual(run('CtTotal_extrairDeTexto(ct1)'), 223830);
  ctx.rtf = '{\\rtf1 Estamos encaminhando, no valor de R$ 1.480,45 (um mil quatrocentos e oitenta)\\par }';
  assert.strictEqual(run('CtTotal_extrairDeRtf(rtf)'), 148045);
  assert.strictEqual(run('CtTotal_extrairDeTexto("sem valor")'), null);
});

t('CSV Vivo (21 colunas, cabeçalho, linha 01 = total) → total declarado do próprio arquivo', () => {
  const cab = 'Credora;Devedora;Referencia;Trafego;POI;Rel;DESC;GH;Chamadas;Minutos;Tarifa;R$_Liq;PIS_Cofins;ICMS;R$_Bruto;CN;CBS;IBS_M;IBS_E;EOT_Ponta;Corredor';
  const d = (b) => ['454', 'J71', '202610', '202608', 'BRI012I', '00', 'LENV', 'N', '000000000569', '000000000588,6', '0,01499', '0', '0', '0', b, '84', '', '', '', '', ''].join(';');
  const tot = 'VIVO;BRISANET;202610;;;01;;;000000000569;000000000588,6;;0;0;0;0000000000018,00;;;;;;';
  ctx.v = { nome: 'VIVO.csv', texto: [cab, d('0000000000009,15'), d('0000000000008,85'), tot].join('\n'), hash: 'v' };
  const r = run('Parsers_ler(v)');
  assert.strictEqual(r.registros.length, 2);
  assert.strictEqual(r.totalDeclaradoCentavos, 1800);
  assert.strictEqual(r.fonteTotal, 'arquivo');
  assert.strictEqual(r.registros.reduce((s, x) => s + x.valorCentavos, 0), 1800);
});

t('CSV SURF: subtotais por EOT + linha final sem EOT → usa a final', () => {
  const l = ['A47;J72;202610;202610;SMS;00; LENS;N;155;0,0;0,05000;7,75000;0,00000;0,00000;7,75000',
    'A47;;;;;01;;;155;0,0;;7,75000;0,00000;0,00000;7,75000', 'A58;;;;;01;;;167;0,0;;8,35000;0,00000;0,00000;8,35000',
    ';;;;;01;;;322;0,0;;16,10000;0,00000;0,00000;16,10000'];
  ctx.s = { nome: 'RELAM_SMS_SURF.csv', texto: l.join('\n'), hash: 's' };
  const r = run('Parsers_ler(s)');
  assert.strictEqual(r.totalDeclaradoCentavos, 1610);
  assert.strictEqual(r.registros[0].tipoServico, 'SMS');
});

t('CSV OI sem cabeçalho: primeira linha não se perde; total vem da carta CT', () => {
  ctx.o = { nome: 'OI.csv', texto: '084;J71;202609;202609;RNTIE46B;0;LENC;R;1108;2602,4;0,00211;5,49;0,21;0;5,7;84;\n085;J72;202609;202609;CETII494;0;LENP;N;36;235,4;0,01577;0,57;0,02;0;0,59;80;',
    hash: 'o', totalDeclaradoCentavos: 629, fonteTotal: 'carta CT (rtf)' };
  const r = run('Parsers_ler(o)');
  assert.strictEqual(r.registros.length, 2);
  assert.strictEqual(r.registros[0].valorCentavos, 570);
  assert.strictEqual(r.totalDeclaradoCentavos, 629);
  assert.strictEqual(r.fonteTotal, 'carta CT (rtf)');
});

t('XLS Claro (aba DETRAF + RESUMO › Total Geral) → mesmo modelo padrão', () => {
  const cab = ['EOT Credora', 'EOT Devedora', 'Período de Referência', 'Período de Tráfego', 'Ponto de Interconexão', 'Tipo Relatório', 'Descritor de CDR', 'Grupo Horário', 'Chamadas', 'Duração em Minutos', 'Tarifa Aplicável', 'Valor Líquido', 'Valor COFINS e PIS', 'Valor ICMS', 'Valor Bruto'];
  const l1 = ['001', 'J71', '202610', '202609', 'HRCB7024', '00', 'LENI', 'D', 3453, 4194.2, 0.00715, 29.99, 1.43, 7.86, 39.28];
  const l2 = ['001', 'J71', '202610', '202609', 'HRCB7024', '00', 'LENI', 'SR', 132, 121.7, 0.00715, 0.87, 0.04, 0.23, 1.14];
  ctx.x = { nome: 'DETRAF CLARO STFC LD X BRISANET SMP 202610.xls', hash: 'x', planilha: { abas: {
    RESUMO: [[], ['Valores'], ['EOT Credora', 'EOT Devedora', 'Soma de Chamadas', 'Soma de Duração', 'Soma de Valor Bruto'], ['001', 'J71', 3585, 4315.9, 40.42], ['Total Geral', '', 3585, 4315.9, 40.42]],
    DETRAF: [cab, l1, l2] } } };
  const r = run('Parsers_ler(x)');
  assert.strictEqual(r.parserId, 'detraf-planilha');
  assert.strictEqual(r.registros.length, 2);
  assert.strictEqual(r.registros[1].grupoHorario, 'S');          // SR → S
  assert.strictEqual(r.registros[0].colunas.length, 16);
  assert.strictEqual(r.totalDeclaradoCentavos, 4042);
  assert.strictEqual(r.registros.reduce((s, x) => s + x.valorCentavos, 0), 4042);
});

t('título de bloco: credora primeiro', () => {
  ctx.gg = { direcao: 'RECEBIMENTO', tipoBrisa: 'STFC', tipoParceiro: 'STFC', holding: 'TIM_SA' };
  assert.strictEqual(run('Calculo_tituloBloco(gg)'), 'TIM STFC - brisanet STFC');
  ctx.gg = { direcao: 'EMISSAO', tipoBrisa: 'SMP', tipoParceiro: 'SMS', holding: 'TELEFONICA_MOVEL' };
  assert.strictEqual(run('Calculo_tituloBloco(gg)'), 'brisanet SMP - VIVO SMS');
});

t('detalhe por EOT: credoras e devedoras somam o grupo, com operadora/UF/tipo do mapa', () => {
  const g = run('Calculo_agrupar(leit.registros, mapa)').grupos[0];
  const soma = l => l.reduce((s, e) => s + e.valorCentavos, 0);
  assert.strictEqual(soma(g.credoras), g.totalCentavos);
  assert.strictEqual(soma(g.devedoras), g.totalCentavos);
  assert.strictEqual(g.credoras.length, 1);
  assert.strictEqual(g.credoras[0].eot, '001');
  assert.strictEqual(g.credoras[0].operadora, 'BRISANET');
  assert.strictEqual(g.credoras[0].uf, 'CE');
  assert.strictEqual(g.devedoras[0].eot, '100');
  assert.strictEqual(g.devedoras[0].operadora, 'CLARO');
  assert.strictEqual(g.credoras[0].chamadas, g.chamadas);
});

t('detalhe por EOT: EOT fora do mapa aparece marcada como não mapeada', () => {
  ctx.regs = [{ eotBilhetagem: '999', eotRelacionada: '001', chamadas: 3, minutos: 1.25, valorCentavos: 500, tipoServico: 'FIXA' },
              { eotBilhetagem: '999', eotRelacionada: '001', chamadas: 2, minutos: 0.5, valorCentavos: 250, tipoServico: 'FIXA' }];
  const l = run("Calculo_resumoEots(regs, 'eotBilhetagem', mapa, 'CLARO')");
  assert.strictEqual(l.length, 1);
  assert.strictEqual(l[0].mapeada, false);
  assert.strictEqual(l[0].chamadas, 5);
  assert.strictEqual(l[0].minutos, 1.8);   // 1,75 arredondado a 1 casa
  assert.strictEqual(l[0].valorCentavos, 750);
});

t('operadora do Anexo 5 por palavra inteira (bug OI/TIM): pequenas operadoras não viram OI/TIM', () => {
  const op = n => run('Calculo_operadoraDoMapa(' + JSON.stringify(n) + ')');
  assert.strictEqual(op('Oi S.A'), 'OI');
  assert.strictEqual(op('Tim'), 'TIM');
  assert.strictEqual(op('Claro SMP - SP1'), 'CLARO');
  assert.strictEqual(op('Claro NXT'), 'CLARO');
  assert.strictEqual(op('Telefônica'), 'VIVO');
  assert.strictEqual(op('Vivo'), 'VIVO');
  assert.strictEqual(op('Surf Telecom'), 'SURF');
  assert.strictEqual(op('Brisanet'), 'BRISANET');
  ['Goiás Telecom', 'Voicecorp Telecom', 'Fiber Voice ', 'MAISVOIP', 'Ótima Telecomunicações', 'WGO Multimidia',
   'OTIMI TECNOLOGIA LTDA', 'Oni Engenharia', 'OAI ', 'Vivas Telecomunicações LTDA', 'T1 Telecom'].forEach(n => {
    const o = op(n);
    assert.ok(['OI', 'TIM', 'VIVO', 'CLARO'].indexOf(o) === -1, n + ' virou ' + o);
    const h = run('Calculo_holding(' + JSON.stringify(o) + ', "STFC")');
    assert.ok(['OI_SA', 'TIM_SA', 'CLARO_FIXA', 'TELEFONICA_FIXA'].indexOf(h) === -1, n + ' caiu na holding ' + h);
  });
  assert.strictEqual(run('Calculo_holding("OI", "STFC")'), 'OI_SA');
  assert.strictEqual(run('Calculo_holding("CLARO", "STFC")'), 'CLARO_FIXA');
  assert.strictEqual(run('Calculo_holding("VIVO", "SMP")'), 'TELEFONICA_MOVEL');
  assert.strictEqual(run('Calculo_holding("SURF", "SMP")'), 'SURF_TELECOM');
});

t('pasta do original: provedor por arquivo (Originais/<PROVEDOR>/AAAAMM)', () => {
  const grupos = [
    { holding: 'CLARO_FIXA', registros: [{ arquivo: 'claro.xls' }] },
    { holding: 'CLARO', registros: [{ arquivo: 'claro.xls' }] },
    { holding: 'TIM_SA', registros: [{ arquivo: 'tim.csv' }, { arquivo: 'misto.csv' }] },
    { holding: 'OI_SA', registros: [{ arquivo: 'misto.csv' }] }
  ];
  ctx.gr = grupos;
  run('var pp = Calculo_provedoresPorArquivo(gr)');
  assert.strictEqual(run('Calculo_pastaProvedor(["claro.xls"], pp)'), 'CLARO');
  assert.strictEqual(run('Calculo_pastaProvedor(["tim.csv"], pp)'), 'TIM');
  assert.strictEqual(run('Calculo_pastaProvedor(["misto.csv"], pp)'), 'OI+TIM');
  assert.strictEqual(run('Calculo_pastaProvedor(["vazio.csv"], pp)'), 'SEM_PROVEDOR');
});

t('pasta do original: Detraf Credor (EMISSAO) / Detraf Devedor (RECEBIMENTO) por arquivo', () => {
  ctx.gd = [
    { direcao: 'EMISSAO', registros: [{ arquivo: 'brisa.csv' }, { arquivo: 'misto.csv' }] },
    { direcao: 'RECEBIMENTO', registros: [{ arquivo: 'claro.csv' }, { arquivo: 'misto.csv' }] }
  ];
  assert.strictEqual(run('Calculo_pastaDirecao(["brisa.csv"], gd)'), 'Detraf Credor');
  assert.strictEqual(run('Calculo_pastaDirecao(["claro.csv"], gd)'), 'Detraf Devedor');
  assert.strictEqual(run('Calculo_pastaDirecao(["misto.csv"], gd)'), 'Detraf Credor e Devedor');
  assert.strictEqual(run('Calculo_pastaDirecao(["nada.csv"], gd)'), 'Sem direcao');
});

t('entrada com erro vira erro do arquivo, não derruba os demais', () => {
  ctx.e = { nome: 'x.zip', hash: 'e', erroEntrada: 'ZIP sem CSV de bilhetagem.' };
  const r = run('Parsers_ler(e)');
  assert.strictEqual(r.ok, false);
  assert.ok(/ZIP sem CSV/.test(r.erro));
});

// ---- Bill & Keep (dados sintéticos; a conferência com as planilhas reais é feita fora do repositório)
const bkB = [ { credora: '001', devedora: 'V01', cn: '85', tarifa: 0.01, minutos: 100 },
              { credora: '001', devedora: 'V01', cn: '85', tarifa: 0.02, minutos: 10 } ];
const bkO = [ { credora: 'V01', devedora: '001', cn: '85', tarifa: 0.01, minutos: 40 },
              { credora: 'V01', devedora: '001', cn: '85', tarifa: 0.02, minutos: 50 } ];
const bkP = { fator: 0.5, pisCofins: 0.0365, aliquotas: { J72: 0.2 } };
ctx.bkB = bkB; ctx.bkO = bkO; ctx.bkP = bkP;
// linha 1: I = (100-40)/2 = 30 → N = 0,30 → O = 0,30/0,9635 − 0,30 → Q ≈ 0,3114
// linha 2: I = (10-50)/2 = −20 → N = −0,40 → Q ≈ −0,4152
const q1 = 0.30 / (1 - 0.0365), q2 = -0.40 / (1 - 0.0365);

t('B&K PAR com arredondamento (VIVO): soma o par e decide o sinal', () => {
  const r = run('BK_calcular(bkB, bkO, { agrupar: "PAR", icms: "NENHUM", arredondarLinha: true }, bkP)');
  assert.strictEqual(r.linhas.length, 2);
  assert.strictEqual(r.linhas[0].total, 0.31); assert.strictEqual(r.linhas[1].total, -0.42);
  assert.strictEqual(r.resumo.length, 1);
  assert.strictEqual(r.resumo[0].credora, 'V01'); assert.strictEqual(r.resumo[0].lado, 'Relacionada');
  assert.strictEqual(r.k, 0); assert.strictEqual(r.l, -0.11);
});

t('B&K PAR_SINAL (TIM): positivos e negativos do mesmo par ficam separados', () => {
  const r = run('BK_calcular(bkB, bkO, { agrupar: "PAR_SINAL", icms: "NENHUM" }, bkP)');
  assert.strictEqual(r.resumo.length, 2);
  assert.ok(Math.abs(r.linhas[0].total - q1) < 1e-9);
  assert.strictEqual(r.k, Math.round(q1 * 100) / 100); assert.strictEqual(r.l, Math.round(q2 * 100) / 100);
});

t('B&K ICMS CLARO: só N<0, EOT isenta fica sem ICMS, EOT sem alíquota usa 0 e é avisada', () => {
  const regra = '{ agrupar: "PAR", icms: "CLARO", icmsIsentas: ["J71"] }';
  const comEot = e => JSON.stringify(bkB.map(x => Object.assign({}, x, { credora: e }))) + ',' + JSON.stringify(bkO.map(x => Object.assign({}, x, { devedora: e })));
  const a = run('BK_calcular(' + comEot('J72') + ',' + regra + ', bkP)');
  assert.strictEqual(a.linhas[0].icms, 0);                             // N > 0: sem ICMS
  assert.ok(Math.abs(a.linhas[1].icms - (q2 / 0.8 + 0.40)) < 1e-9);     // (N+O)/(1−20%) − N
  assert.strictEqual(a.eotsSemAliquota.length, 0);
  const b = run('BK_calcular(' + comEot('J71') + ',' + regra + ', bkP)');
  assert.strictEqual(b.linhas[1].icms, 0);                             // J71 isenta
  const c = run('BK_calcular(' + comEot('X99') + ',' + regra + ', bkP)');
  assert.ok(Math.abs(c.linhas[1].icms - (q2 + 0.40)) < 1e-9);           // alíquota 0 → ICMS = O
  assert.deepStrictEqual(Array.from(c.eotsSemAliquota), ['X99']);
});

t('B&K: só um lado com minutos vira linha 100%/0% sem quebrar; chave usa a tarifa sem ruído', () => {
  ctx.bkS = [{ credora: '001', devedora: 'V01', cn: '85', tarifa: 0.1 + 0.2, minutos: 10 }, { credora: '001', devedora: 'V01', cn: '85', tarifa: 0.3, minutos: 10 }];
  const r = run('BK_calcular(bkS, [], { agrupar: "PAR", icms: "NENHUM" }, bkP)');
  assert.strictEqual(r.linhas.length, 1); assert.strictEqual(r.linhas[0].minBrisa, 20);
  assert.ok(Math.abs(r.linhas[0].liquido - 3) < 1e-9);                 // I = 20 × (1 − 0,5) = 10 → 10 × 0,30
});

// ---- B&K com o lado brisanet vindo de arquivo (CSV que a busca da coluna I usou)
const lBK = (b, r, min, tarifa, valor, cn) => [b, r, '202611', '202610', 'P', '00', 'LENV', 'N', '1', min, tarifa, '0', '0', '0', valor, cn].join(';');
ctx.mapaBK = { 'J71': { operadora: 'BRISANET', uf: 'CE', tipo: 'SMP', mapeada: true }, '454': { operadora: 'VIVO', uf: 'CE', tipo: 'SMP', mapeada: true },
               '455': { operadora: 'VIVO', uf: 'PE', tipo: 'SMP', mapeada: true }, '100': { operadora: 'CLARO', uf: 'SP', tipo: 'SMP', mapeada: true } };
const csvBrisaVivo = ['Credora;Devedora;Referencia;Trafego;POI;Rel;DESC;GH;Chamadas;Minutos;Tarifa;Liq;PIS;ICMS;Bruto;CN',
  lBK('J71', '454', '100,0', '0,01499', '1,50', '85'), lBK('J71', '455', '10,5', '0,01499', '0,16', '81'),
  lBK('J71', '100', '5,0', '0,01499', '0,08', '85'),          // brisanet → CLARO: não entra no B&K da VIVO
  lBK('454', 'J71', '7,0', '0,01499', '0,10', '85')            // VIVO credora no mesmo arquivo: lado da operadora, não entra
].join('\n');

t('B&K lado brisanet do arquivo: só EMISSAO SMP×SMP da operadora; arquivo repetido conta 1 vez', () => {
  ctx.arqsBK = [{ nome: 'DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1.CSV', texto: csvBrisaVivo, hash: 'h1' },
                { nome: 'DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1 (2).CSV', texto: csvBrisaVivo, hash: 'h1' }];
  const l = run('BK_ladoBrisaDeArquivos(arqsBK, "VIVO", mapaBK)');
  assert.strictEqual(l.linhas.length, 2); assert.strictEqual(l.totalCentavos, 166); assert.strictEqual(l.arquivos.length, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(l.linhas[0])), { credora: 'J71', devedora: '454', cn: '85', tarifa: 0.01499, minutos: 100,
    bruto: 1.5, liquido: 0, pisCofins: 0, icms: 0 });
  const o = run('BK_ladoBrisaDeArquivos(arqsBK, "TIM", mapaBK)');
  assert.strictEqual(o.linhas.length, 0); assert.ok(/nenhuma linha brisanet SMP → TIM/.test(o.erros[0]));
});

t('B&K TIM: lado da relacionada pelo método do arquivo da TIM (truncamento) — 202611 L = −1.903,15; K não muda', () => {
  // minutos reais de 202611 (arquivo DETRAF_TIM_SMP_X_BRISANET_SMP_SMP_SMP_LOC_112026_V00 e planilha Desbalanceamento)
  ctx.tB = [{ credora: 'J73', devedora: '073', cn: '81', tarifa: 0.01499, minutos: 64704.1 }, { credora: 'J74', devedora: '080', cn: '81', tarifa: 0.01499, minutos: 24389.9 },
            { credora: 'J71', devedora: '089', cn: '81', tarifa: 0.01499, minutos: 756439.6 }];
  ctx.tO = [{ credora: '073', devedora: 'J73', cn: '81', tarifa: 0.01499, minutos: 265276.8 }, { credora: '074', devedora: 'J75', cn: '71', tarifa: 0.01499, minutos: 7531.1 },
            { credora: '080', devedora: 'J74', cn: '81', tarifa: 0.01499, minutos: 60964.3 }, { credora: '089', devedora: 'J71', cn: '81', tarifa: 0.01499, minutos: 403196.8 }];
  const p = '{ fator: 0.5, pisCofins: 0.0365, aliquotas: {} }';
  const r = run('BK_calcular(tB, tO, { agrupar: "PAR_SINAL", icms: "NENHUM", relacionadaTrunca: true }, ' + p + ')');
  const porPar = Object.fromEntries(Array.from(r.resumo).map(x => [x.credora + '>' + x.devedora, Math.round(x.valor * 100) / 100]));
  assert.strictEqual(porPar['073>J73'], -1560.15); assert.strictEqual(porPar['080>J74'], -284.43); assert.strictEqual(porPar['074>J75'], -58.57);
  assert.strictEqual(r.l, -1903.15);
  const sem = run('BK_calcular(tB, tO, { agrupar: "PAR_SINAL", icms: "NENHUM" }, ' + p + ')');
  assert.strictEqual(sem.l, -1903.33);                      // regra antiga (planilha Desbalanceamento)
  assert.strictEqual(r.k, sem.k);                           // lado brisanet igual
});

t('B&K CLARO por LAC (arquivo da Claro 202611): valor total do lado maior × (M − m) / 2M, bate os 15 LACs no centavo', () => {
  // Somas por LAC do detalhe ATIVO 202611 (sistema TESTE, aba 202611): blocos "brisanet SMP - CLARO SMP" e "CLARO SMP - brisanet SMP".
  // [cn, [min, valor total, líquido, PIS/COFINS, ICMS] brisanet, [...] Claro]
  const L = [
    ['71', [0, 0, 0, 0, 0], [2.2, 0.04, 0.03, 0.0, 0.01]],
    ['74', [476.4, 7.43, 7.13, 0.3, 0.0], [420.1, 8.31, 6.3, 0.3, 1.7]],
    ['75', [3230.1, 50.27, 48.38, 1.89, 0.0], [4.2, 0.07, 0.06, 0.0, 0.01]],
    ['79', [1049.8, 16.39, 15.75, 0.64, 0.0], [0, 0, 0, 0, 0]],
    ['81', [547245.6, 8514.03, 8203.08, 310.95, 0.0], [70212.4, 1387.58, 1052.48, 50.66, 284.45]],
    ['82', [17878.3, 278.24, 268.07, 10.17, 0.0], [41.2, 0.81, 0.61, 0.03, 0.17]],
    ['83', [129400.3, 2013.16, 1939.71, 73.45, 0.0], [197360.7, 3979.05, 2958.42, 145.25, 875.41]],
    ['84', [127362.3, 1981.52, 1909.09, 72.43, 0.0], [218071.9, 3392.71, 3268.89, 123.82, 0.0]],
    ['85', [377056.3, 5866.16, 5652.1, 214.06, 0.0], [328692.9, 5113.76, 4927.12, 186.64, 0.0]],
    ['86', [16010.2, 249.02, 239.97, 9.05, 0.0], [21468.0, 435.76, 321.81, 15.91, 98.04]],
    ['87', [29925.3, 465.56, 448.53, 17.03, 0.0], [43036.0, 850.54, 645.13, 31.05, 174.36]],
    ['88', [126765.5, 1972.21, 1900.23, 71.98, 0.0], [192985.1, 3002.43, 2892.85, 109.58, 0.0]],
    ['89', [114.9, 1.86, 1.77, 0.09, 0.0], [16653.5, 338.02, 249.63, 12.33, 76.05]],
    ['98', [529.5, 8.26, 7.95, 0.31, 0.0], [598.1, 12.22, 8.97, 0.45, 2.8]],
    ['99', [0, 0, 0, 0, 0], [3294.7, 67.34, 49.4, 2.46, 15.49]]
  ];
  // divide cada LAC em dois pares de EOT, para provar que o saldo é por CN e não por par
  ctx.cB = []; ctx.cO = [];
  const parte = (v, f) => ({ minutos: v[0] * f, bruto: v[1] * f, liquido: v[2] * f, pisCofins: v[3] * f, icms: v[4] * f });
  L.forEach(([cn, b, c]) => {
    ctx.cB.push(Object.assign({ credora: 'J72', devedora: '28', cn, tarifa: 0.01499 }, parte(b, 0.7)), Object.assign({ credora: 'J73', devedora: '24', cn, tarifa: 0.01499 }, parte(b, 0.3)));
    ctx.cO.push(Object.assign({ credora: '28', devedora: 'J72', cn, tarifa: 0.01499 }, parte(c, 0.2)), Object.assign({ credora: '24', devedora: 'J73', cn, tarifa: 0.01499 }, parte(c, 0.8)));
  });
  ctx.cP = { fator: 0.5, pisCofins: 0.0365, aliquotas: {} };
  const r = run('BK_calcular(cB, cO, { agrupar: "LAC", icms: "CLARO", icmsIsentas: ["J71", "J72"] }, cP)');
  const porCn = Object.fromEntries(Array.from(r.linhas).map(x => [x.cn, x.total]));
  // aba billKeep do arquivo da Claro (sinal da Claro invertido: + = brisanet recebe)
  const claro = { 71: -0.02, 74: 0.44, 75: 25.10, 79: 8.20, 81: 3710.83, 82: 138.80, 83: -685.09, 84: -705.62, 85: 376.21, 86: -55.39, 87: -129.56,
    88: -515.12, 89: -167.84, 98: -0.70, 99: -33.67 };
  Object.entries(claro).forEach(([cn, v]) => assert.strictEqual(porCn[cn], v, 'CN ' + cn));
  assert.strictEqual(r.k, 4259.58);                       // arquivo da Claro: 4.259,58
  assert.strictEqual(r.l, -2293.01);                      // arquivo da Claro: −2.293,01
  assert.strictEqual(r.resumo.length, 15);
  assert.strictEqual(r.lacsSemValor.length, 0);
});

t('B&K VIVO (arquivo da VIVO 202611): linha = par EOT × tarifa sem abrir por CN → K 1.296,87 / L −242,53', () => {
  // Minutos por [ladoOperadora?, credora, devedora, CN, tarifa] das abas "DETRAF TBRA" e "DETRAF BRISA" do arquivo
  // "DESBALANCEAMENTO_TBRA SMP x BRISANET - 202611.xlsx" (somados por CN).
  const R = [[0, "J71", "454", "81", 0.01049, 40466.5], [0, "J71", "454", "81", 0.01499, 138938.4], [0, "J71", "454", "84", 0.01049, 23952.1], [0, "J71", "454", "84", 0.01499, 56400.9], [0, "J72", "455", "81", 0.01049, 39615.7], [0, "J72", "455", "81", 0.01499, 98054.6], [0, "J72", "455", "85", 0.01049, 59362.5], [0, "J72", "455", "85", 0.01499, 153369.2], [0, "J72", "455", "88", 0.01049, 25334.8], [0, "J72", "455", "88", 0.01499, 51821.0], [0, "J73", "453", "81", 0.01049, 5916.1], [0, "J73", "453", "81", 0.01499, 43357.4], [0, "J73", "453", "83", 0.01049, 55072.7], [0, "J73", "453", "83", 0.01499, 121865.5], [0, "J74", "457", "81", 0.01049, 23763.1], [0, "J74", "457", "81", 0.01499, 38946.6], [0, "J74", "457", "87", 0.01049, 4621.1], [0, "J74", "457", "87", 0.01499, 10097.0], [0, "J75", "70", "75", 0.01049, 109.7], [0, "J75", "70", "75", 0.01499, 2177.2], [0, "J76", "452", "81", 0.01049, 117.9], [0, "J76", "452", "81", 0.01499, 4005.3], [0, "J76", "452", "82", 0.01049, 3199.2], [0, "J76", "452", "82", 0.01499, 8527.8], [0, "J77", "39", "98", 0.01049, 15.3], [0, "J77", "39", "98", 0.01499, 371.2], [0, "J78", "78", "79", 0.01049, 27.5], [0, "J78", "78", "79", 0.01499, 472.9], [0, "J79", "456", "81", 0.01049, 37867.8], [0, "J79", "456", "81", 0.01499, 38835.1], [0, "J79", "456", "86", 0.01049, 2160.5], [0, "J79", "456", "86", 0.01499, 5317.5], [0, "J79", "456", "89", 0.01049, 7.1], [0, "J79", "456", "89", 0.01499, 16.0], [1, "453", "J73", "83", 0.01499, 239080.6], [1, "454", "J71", "84", 0.01499, 187246.3], [1, "455", "J72", "85", 0.01499, 261807.6], [1, "455", "J72", "88", 0.01499, 127479.9], [1, "456", "J79", "86", 0.01499, 10551.6], [1, "457", "J74", "81", 0.01499, 18707.1], [1, "457", "J74", "87", 0.01499, 17224.2]];
  ctx.vB = R.filter(r => !r[0]).map(r => ({ credora: r[1], devedora: r[2], cn: r[3], tarifa: r[4], minutos: r[5] }));
  ctx.vO = R.filter(r => r[0]).map(r => ({ credora: r[1], devedora: r[2], cn: r[3], tarifa: r[4], minutos: r[5] }));
  const p = '{ fator: 0.5, pisCofins: 0.0365, aliquotas: {} }';
  const r = run('BK_calcular(vB, vO, { agrupar: "PAR", icms: "NENHUM", arredondarLinha: true, linhaSemCn: true }, ' + p + ')');
  assert.strictEqual(r.k, 1296.87);                        // arquivo da VIVO: 1.296,87
  assert.strictEqual(r.l, -242.53);
  const porCn = run('BK_calcular(vB, vO, { agrupar: "PAR", icms: "NENHUM", arredondarLinha: true }, ' + p + ')');
  assert.strictEqual(porCn.k, 1296.89);                    // regra antiga (abre por CN, como a planilha Desbalanceamento)
  assert.strictEqual(porCn.l, -242.53);
});

console.log('\n' + ok + ' testes passaram');

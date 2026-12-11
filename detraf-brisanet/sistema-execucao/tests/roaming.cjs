// Testes de Roaming.gs (parte pura) sem Apps Script. Uso: node tests/roaming.cjs
// Dados sintéticos no layout real: txt TRAFFIC OVERVIEW (UTF-16 já decodificado) e Excel da declaração da TIM, reduzidos.
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console });
['Modelo.gs', 'Calculo.gs', 'BillKeep.gs', 'Persistencia.gs', 'Controle.gs', 'Relatorios.gs', 'Automacao.gs', 'Roaming.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = c => vm.runInContext(c, ctx);
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };

ctx.TXT = ['Page by: ', 'Direction: Own Subscribers', '', '',
  'Partner TAP Code;Partner Name;Combined Service;Metrics;Number of CallEventDetails;Volume Total KB;Volume Total MB;Chargeable Minutes;Charged Minutes;Settlement NetCharge;Settlement Tax;Settlement NetCharge - RPC;Settlement Tax - RPC',
  'BRACS;TIM S.A. (BRACS);GPRS;;1,000;1,024,000,000;1,000,000;10,000;0;13.40;0.00;100.10;0.00',
  'BRARN;TIM S.A. (BRARN);GPRS;;2,000;2,048,000,000;2,000,000;20,000;0;26.80;0.00;200.20;0.00',
  'BRARN;TIM S.A. (BRARN);Voice MO;;10;0;0;60;60;0.04;0.00;0.30;0.00',
  'BRASP;TIM S.A. (BRASP);GPRS;;500;512,000,000;500,000;5,000;0;6.75;0.00;50.40;0.00',
  'Total;;;;3,510;3,584,000,000;3,500,000;35,000;60;46.99;0.00;351.00;0.00', ''].join('\r\n');

t('número americano: vírgula de milhar, ponto decimal', () => {
  assert.strictEqual(run('Roam_numeroUS("1,276,427.53")'), 1276427.53);
  assert.strictEqual(run('Roam_numeroUS("729")'), 729);
  assert.ok(Number.isNaN(run('Roam_numeroUS("1.276.427,53")')));   // padrão BR é recusado, não vira número errado
});
t('txt: 4 linhas + Total, direção, MB e RPC', () => {
  const L = run('Roam_lerTxt(TXT)');
  assert.strictEqual(L.erros.length, 0, L.erros.join(" "));
  assert.strictEqual(L.direcao, 'Own Subscribers');
  assert.strictEqual(L.linhas.length, 4);
  assert.strictEqual(L.total.mb, 3500000);
  assert.strictEqual(L.total.rpc, 351);
});
t('estimativa: MB ÷ 1.024 × 2,00 (conta de 202611 conferida com o Rodrigo)', () => {
  const e = run('Roam_estimativa(769182469, 1024, 2)');
  assert.strictEqual(e.valor, 1502309.51);
  assert.strictEqual(e.gb, 751154.75);
});
t('txt sem cabeçalho ou sem Total = erro', () => {
  assert.ok(run('Roam_lerTxt("a;b;c").erros.length') > 0);
  ctx.SEM_TOTAL = ctx.TXT.split('\r\n').filter(l => !/^Total/.test(l)).join('\r\n');
  assert.ok(run('Roam_lerTxt(SEM_TOTAL).erros.join(" ")').indexOf('Total') !== -1);
});
t('validar estimativa: soma do MB diferente do Total = erro', () => {
  ctx.ERRADO = ctx.TXT.replace(';1,000,000;', ';1,100,000;');
  const v = run('Roam_validar({ etapa: "ESTIMADO", periodo: "202611", valor: 1, leitura: Roam_lerTxt(ERRADO) }, { regs: [] })');
  assert.ok(v.erros.some(e => e.codigo === 'ROAM_SOMA_MB'));
});

// Excel reduzido: 2 TAP files BRACS + 1 BRARN
const row = (tap, seq, reg, sdr, rs) => ['BRISANET TELECOMUNICAÇÕES S.A', tap, 'BRABR', seq, 46322, 46324.5, 46326.9, reg, sdr, rs];
ctx.AB = {
  'Resumo': [['', 'TIM BRASIL'], ['DOCUMENTO DE DECLARAÇÃO DE TRÁFEGO DE ROAMING GSM'], ['PERIODO DE REFERENCIA:', ' NOVEMBRO 2026'],
    ['Roaming Partner', 'VPLMN Op. Credora', 'HPLMN Op. Credora', 'Sum of Nº Regsitros', 'Sum of Amount SDR', 'Sum of Amount R$'],
    ['BRISANET TELECOMUNICAÇÕES S.A', 'BRACS', 'BRABR', 300, 30.5, 250.1], ['', 'BRARN', 'BRABR', 1000, 100, 800.2], ['Grand Total', '', '', 1300, 130.5, 1050.3]],
  'Detalhamento por TAP': [['DECLARAÇÃO DE TRÁFEGO - ROAMING GSM'], ['EMPRESA EMISSORA:', '', 'TIM CELULAR'], ['MÊS DE REFERENCIA:', '', ' NOVEMBRO 2026'],
    ['', '', '', '', '', '', '', '', '', '7,45123 / 7,91615'], [], ['', '', '', '', '', '', '', 1300, 130.5, 1050.3],
    ['Roaming Partner', 'VPLMN Op. Credora', 'HPLMN Op. Credora', 'Sequencia TAP File', 'First Call', 'TAP File Last Call Timestamp', 'Cutoff Data', 'Nº Regsitros', 'Amount SDR', 'Amount R$'],
    row('BRACS', 'CDBRACSBRABR01239', 100, 10.25, 100.05), row('BRACS', 'CDBRACSBRABR01241', 200, 20.25, 150.05), row('BRARN', 'CDBRARNBRABR07275', 1000, 100, 800.2)],
  'Detalhamento por UF': [['', 'DETALHAMENTO ROAMING NACIONAL -  BRABR- UF'], [], ['', 'OPERADORA TIM', 'BRACS', 'BRARN', 'BRASP', 'TOTAL'],
    ['', 'TIM - CE', '', 800.2, '', 800.2, 0.76], ['', 'TIM - DF', 250.1, '', '', 250.1, 0.24], ['', 'TOTAL', 250.1, 800.2, '', 1050.3, 1]]
};
t('Excel: período, soma por TAP, Grand Total e total por UF', () => {
  const L = run('Roam_lerExcel(AB)');
  assert.strictEqual(L.erros.length, 0, L.erros.join(" "));
  assert.strictEqual(L.periodo, '202611');
  assert.strictEqual(L.porTap.BRACS.files, 2);
  assert.strictEqual(L.porTap.BRACS.rs, 250.1);
  assert.strictEqual(L.somaLinhas.rs, 1050.3);
  assert.strictEqual(L.grandTotal.rs, 1050.3);
  assert.strictEqual(L.totalUf, 1050.3);
});
t('Excel: TAP file somando diferente do Grand Total = erro', () => {
  ctx.AB2 = JSON.parse(JSON.stringify(ctx.AB)); ctx.AB2['Detalhamento por TAP'][9][9] = 900;
  const v = run('Roam_validar({ etapa: "FINAL", periodo: "202611", valor: 1050.3, leitura: Roam_lerExcel(AB2) }, { regs: [] })');
  assert.ok(v.erros.some(e => e.codigo === 'ROAM_SOMA_TAP'));
});
t('período por texto', () => {
  assert.strictEqual(run('Roam_periodoTexto("NOVEMBRO/2026")'), '202611');
  assert.strictEqual(run('Roam_periodoTexto("março 2027")'), '202703');
  assert.strictEqual(run('Roam_periodoTexto("sem data")'), '');
});

// Versões
const reg = (id, per, v, etapa, status, valor, hash) => ({ id, periodo: per, versao: v, etapa, status, valor, hash: hash || '', linha: v + 1 });
ctx.REGS = [reg('ROAM-202611-v1', '202611', 1, 'ESTIMADO', 'SUBSTITUIDO', 1502309.51, 'h1'), reg('ROAM-202611-v2', '202611', 2, 'FINAL', 'ATIVO', 1464805.26, 'h2')];
t('final substitui estimativa com aviso; estimativa depois do final = erro', () => {
  ctx.EST = [reg('ROAM-202611-v1', '202611', 1, 'ESTIMADO', 'ATIVO', 1502309.51, 'h1')];
  const v = run('Roam_validar({ etapa: "FINAL", periodo: "202611", valor: 1464805.26, hash: "h2", leitura: Roam_lerExcel(AB) }, { regs: EST })');
  assert.ok(v.avisos.some(a => a.id === 'ROAM_SUBSTITUI' && /-37\.504,25/.test(a.mensagem)));
  const v2 = run('Roam_validar({ etapa: "ESTIMADO", periodo: "202611", valor: 1500000, hash: "h9", leitura: Roam_lerTxt(TXT) }, { regs: REGS })');
  assert.ok(v2.erros.some(e => e.codigo === 'ROAM_JA_FINAL'));
});
t('mesmo arquivo de novo = erro de duplicidade', () => {
  const v = run('Roam_validar({ etapa: "FINAL", periodo: "202611", valor: 1050.3, hash: "h2", leitura: Roam_lerExcel(AB) }, { regs: REGS })');
  assert.ok(v.erros.some(e => e.codigo === 'ROAM_DUPLICADO'));
});
t('correção manual exige motivo e substitui o final com aviso', () => {
  const v = run('Roam_validar({ etapa: "MANUAL", periodo: "202611", valor: 1461230.10, motivo: "" }, { regs: REGS })');
  assert.ok(v.erros.some(e => e.codigo === 'ROAM_MOTIVO'));
  const v2 = run('Roam_validar({ etapa: "MANUAL", periodo: "202611", valor: 1461230.10, motivo: "TIM reenviou BRARN" }, { regs: REGS })');
  assert.strictEqual(v2.erros.length, 0);
  assert.ok(v2.avisos.some(a => a.id === 'ROAM_SUBSTITUI'));
});
t('variação acima do limite = aviso', () => {
  const v = run('Roam_validar({ etapa: "MANUAL", periodo: "202612", valor: 2000000, motivo: "teste x" }, { regs: [], anterior: 1464805.26, limitePct: 30 })');
  assert.ok(v.avisos.some(a => a.id === 'ROAM_VARIACAO'));
});
t('nova versão: numeração e substituição da ativa', () => {
  const p = run('Roam_novaVersao(REGS, "202611", { etapa: "MANUAL", valor: 1 })');
  assert.strictEqual(p.nova.versao, 3);
  assert.strictEqual(p.nova.id, 'ROAM-202611-v3');
  assert.strictEqual(JSON.stringify(p.substituidas), "[3]");
});
t('estorno: só a vigente; a anterior volta', () => {
  const p = run('Roam_planoEstorno(REGS, "ROAM-202611-v2")');
  assert.strictEqual(p.volta.id, 'ROAM-202611-v1');
  assert.ok(run('Roam_planoEstorno(REGS, "ROAM-202611-v1").erro'));
});
t('histórico: col. J do Controle + etapa vigente', () => {
  ctx.V = [['BRISANET', 'ROAMING', 'TIM', 'ROAMING', '-', '', 202610, 'OUTUBRO', 0, -1515360.69, 0, 0],
           ['BRISANET', 'ROAMING', 'TIM', 'ROAMING', '-', '', 2026011, 'NOVEMBRO', '', -1464805.26, 0, 0],
           ['BRISANET', 'SMP', 'TIM', 'SMP', 'B&K', '', 202611, 'NOVEMBRO', 10, -5, 0, 0]];
  const h = run('Roam_historico(V, REGS)');
  assert.strictEqual(h.length, 2);
  assert.strictEqual(h[0].periodo, '202611');
  assert.strictEqual(h[0].etapa, 'FINAL');
  assert.strictEqual(h[0].estimado, 1502309.51);
  assert.strictEqual(h[1].controle, 1515360.69);
});
t('grade do Devedor: TAP em A:L, UF a partir da linha 3 sem a coluna A', () => {
  const g = run('Roam_gradeDevedor({ linhas: AB["Detalhamento por TAP"] }, { linhas: AB["Detalhamento por UF"] })');
  assert.strictEqual(g.tap.length, 10);
  assert.strictEqual(g.tap[0].length, 12);
  assert.strictEqual(g.uf[0][0], 'DETALHAMENTO ROAMING NACIONAL -  BRABR- UF');
  assert.strictEqual(g.uf[2][0], 'OPERADORA TIM');
  assert.strictEqual(g.uf[5][4], 1050.3);
});

t('busca no e-mail: assuntos e consultas', () => {
  assert.strictEqual(run('Roam_assuntoFinal("DECLARAÇÃO ROAMING NACIONAL GSM BRISANET - NOVEMBRO/2026", "202611")'), true);
  assert.strictEqual(run('Roam_assuntoFinal("DECLARAÇÃO ROAMING NACIONAL GSM BRISANET - OUTUBRO/2026", "202611")'), false);
  assert.strictEqual(run('Roam_assuntoTxt("Fwd: TRAFFIC OVERVIEW LAST MONTH")'), true);
  assert.strictEqual(run('Roam_somarMes("202612", 1)'), '202701');
  assert.strictEqual(run('Roam_somarMes("202611", 2)'), '202701');
  const q = run('Roam_consultas("202611")');
  assert.ok(/after:2026\/12\/01 before:2027\/01\/01/.test(q.txt));
  assert.ok(/novembro\) 2026/.test(q.final));
  assert.ok(/março OR marco/.test(run('Roam_consultas("202603").final')));
});

console.log('\n' + ok + ' teste(s) ok');

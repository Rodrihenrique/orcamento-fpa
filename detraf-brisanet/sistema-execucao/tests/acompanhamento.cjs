// Testes de Acompanhamento.gs (página Pagamentos) sem Apps Script. Uso: node tests/acompanhamento.cjs
// Valores de R (encontro do grupo) e status U–AE = cópia do Controle no projeto (knowledge, lida em 15/12/2026):
// OI 10/2026 −1.904,87 (−322,98 −1.581,89); VIVO 09/2026 +6.793,98 PENDENTE; SURF 09/2026 +4.389,07 "A FAVOR";
// CLARO 05/2026 STFC×STFC −503,06 FINALIZADO CAP-76587. Texto do CAP = print do Rodrigo de 15/12/2026 (nome trocado).
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
  Utilities: { formatDate: d => d.toISOString().substring(8, 10) + '/' + d.toISOString().substring(5, 7) + '/' + d.toISOString().substring(0, 4) } });
['Config.gs', 'Modelo.gs', 'Calculo.gs', 'Persistencia.gs', 'Controle.gs', 'Relatorios.gs', 'EncontroContas.gs', 'Contestacao.gs', 'Pagamento.gs', 'Acompanhamento.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = c => vm.runInContext(c, ctx);
const J = c => JSON.parse(run('JSON.stringify(' + c + ')'));
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };

// A..AD (layout da original, 15/12/2026): A owner, B tipo, C op, D tipo, E B&K, F, G tráfego, H mês, I..P, Q..T, U..AD
const L = (per, tb, op, tp, i, j, u, w, x, aa, ab, ac, ad, ae) => ['BRISANET', tb, op, tp, '-', '', per, '', i, j, 0, 0, 0, 'Não', 0, 'Não', '', '', '', '',
  u, '', w, x, '', aa, ab, ac, ad, ae];   // U V W X Y(NF relacionada) Z(E.C.) AA(pagamento) AB(CAP) AC(data) AD(obs)
ctx.V = [
  L('202605', 'STFC', 'CLARO', 'STFC', 100, -5929.95, 'ENVIADA', 'FAT-14386', '', 'RECEBIDO', 'FINALIZADO', 'CAP-76587', '06/05/2026', ''),
  L('202605', 'SMP', 'CLARO', 'STFC', 5326.89, 0, 'ENVIADA', 'FAT-15969', 'SOLICITAÇÃO CONCLUÍDA', 'RECEBIDO', 'FINALIZADO', 'CAP-76587', '06/05/2026', ''),
  L('202609', 'STFC', 'VIVO', 'STFC', 0, -2816.76, 'NÃO POSSUI', '', '', 'ENVIADO', 'PENDENTE', '', '', 'Pendente, pois a Vivo ainda não enviou o restante das notas fiscais.'),
  L('202609', 'STFC', 'VIVO', 'SMP', 0, -1560.37, 'ENVIADA', 'FAT-17588', 'SOLICITAÇÃO CONCLUÍDA', 'ENVIADO', 'PENDENTE', '', '', ''),
  L('202609', 'SMP', 'VIVO', 'SMS', 794.90, 0, 'ENVIADA', 'FAT-17589', 'SOLICITAÇÃO CONCLUÍDA', 'ENVIADO', 'PENDENTE', '', '', ''),
  L('202609', 'SMP', 'VIVO', 'SMP', 4954.06, 0, 'NÃO POSSUI', 'FAT-18051', 'SOLICITAÇÃO CONCLUÍDA', 'ENVIADO', 'PENDENTE', '', '', ''),
  L('202609', 'SMP', 'VIVO', 'STFC', 5422.15, 0, 'ENVIADA', 'FAT-17590', 'SOLICITAÇÃO CONCLUÍDA', 'ENVIADO', 'PENDENTE', '', '', ''),
  L('202609', 'STFC', 'SURF', 'STFC', 51.18, 0, 'ENVIADA', 'FAT-17592', 'SOLICITAÇÃO CONCLUÍDA', 'ENVIADO', 'A FAVOR', '', '', 'Valor a favor da Brisanet'),
  L('202609', 'SMP', 'SURF', 'SMP', 4337.89, 0, 'ENVIADA', 'FAT-17593', 'SOLICITAÇÃO CONCLUÍDA', 'ENVIADO', 'A FAVOR', '', '', ''),
  L('202610', 'STFC', 'OI', 'STFC', 0, -322.98, 'SOLICITADA', 'FAT-18319', 'ATENTOS', 'PENDENTE', 'PENDENTE', '', '', ''),
  L('202610', 'SMP', 'OI', 'STFC', 0, -1581.89, 'SOLICITADA', '', '', 'PENDENTE', 'PENDENTE', '', '', ''),
  L('202610', 'STFC', 'SURF', 'STFC', 45.93, 0, 'SOLICITADA', '', '', 'PENDENTE', 'PENDENTE', '', '', ''),
  L('202610', 'SMP', 'SURF', 'SMP', 4071.27, 0, 'SOLICITADA', 'FAT-99999', '', 'PENDENTE', 'PENDENTE', 'Baixa Manual', '', ''),
  L('202604', 'STFC', 'OI', 'STFC', 0, -50, '', '', '', '', 'PENDENTE', '', '', '')      // antes do início do histórico: fica fora
];
ctx.SOL = [{ periodo: '202610', operadora: 'OI', grupos: 'OI', resultado: 'ENVIADO', chamado: 'CAP-183300', chamado_link: 'https://exemplo/CAP-183300', chamado_data: '20/11/2026 10:00',
             data: '18/11/2026 09:00', usuario: 'pessoa@exemplo.com.br', vencimento: '07/12/2026', valor: -1904.87, respostas: 1, busca_data: '15/12/2026' }];
ctx.CH = { 'CAP-183300': { abertura: '20/11/2026', programado: '26/11/2026', status: 'Concluído' }, 'FAT-17588': { abertura: '02/10/2026' }, 'FAT-17592': { abertura: '05/10/2026' } };
run(`var GR = JSON.parse(Config_obter('EC_GRUPOS')); var IT = Acp_itens(V, {}, CTRL_PRIM, GR, '202605', SOL, CH, '2026-12-15');`);
const it = id => J(`IT.filter(function (i) { return i.id === '${id}'; })[0]`);

t('assunto FAT: mesmas regras do NF_Ticket (mês, operadora, serviços; descarta cancelamento)', () => {
  const p = J(`Acp_paramsFAT('[FAT-18325] NF DETRAF BRISANET STFC X VIVO STFC - OUTUBRO/2026')`);
  assert.deepStrictEqual([p.ticket, p.mesCod, p.operadora, p.servicoBrisa, p.servicoRel], ['FAT-18325', '202610', 'VIVO', 'STFC', 'STFC']);
  const q = J(`Acp_paramsFAT('FAT-18470 DETRAF Brisanet Movel x TIM SMP novembro 2026')`);
  assert.deepStrictEqual([q.mesCod, q.operadora, q.servicoBrisa, q.servicoRel], ['202611', 'TIM', 'SMP', 'SMP']);
  assert.strictEqual(run(`Acp_assuntoValidoFAT('FAT-1 DETRAF SMP CLARO')`), true);
  assert.strictEqual(run(`Acp_assuntoValidoFAT('FAT-1 CANCELAMENTO DETRAF SMP')`), false);
});

t('status da conversa FAT = o último que aparece (sem nenhum = ATENTOS)', () => {
  assert.strictEqual(run(`Acp_statusConversaFAT(['Olá, recebemos o seu pedido', 'mudou o status para Em andamento', 'mudou o status para Solicitação concluída'])`), 'SOLICITAÇÃO CONCLUÍDA');
  assert.strictEqual(run(`Acp_statusConversaFAT(['texto qualquer'])`), 'ATENTOS');
});

t('conversa do CAP: "Organizado para pagamento no dia 26/11/2026" e último status (print de 15/12)', () => {
  const a = J(`Acp_analisarCAP([{ data: '2026-11-20', texto: 'Recebemos o seu pedido CAP-172553' },
    { data: '2026-11-26', texto: 'Olá Fulano. pessoa comentou\\\\: Bom dia! Organizado para pagamento no dia 26/11/2026. pessoa mudou o status para Aprovado Tesouraria. pessoa resolveu isso como Itens concluídos. pessoa mudou o status para Concluído. Visualizar Solicitação' }])`);
  assert.deepStrictEqual([a.abertura, a.programado, a.status, a.mensagens], ['2026-11-20', '26/11/2026', 'Concluído', 2]);
  assert.strictEqual(run(`Acp_programado('sem data')`), '');
});

t('itens: lado pelo sinal do encontro, histórico desde 05/2026', () => {
  assert.ok(!J(`IT.map(function (i) { return i.periodo; })`).some(p => p < '202605'));
  const oi = it('202610|OI');
  assert.deepStrictEqual([oi.lado, oi.valor, oi.linhas], ['PAGAR', 1904.87, [12, 13]]);
  const vivo = it('202609|VIVO');
  assert.deepStrictEqual([vivo.lado, vivo.valor, vivo.etapa, vivo.aberto], ['RECEBER', 6793.98, 'EC', true]);
  assert.strictEqual(vivo.abertura, '02/10/2026'); assert.strictEqual(vivo.dias, 74);   // 02/10 → 15/12
  assert.strictEqual(vivo.fats.length, 4);
  const surf = it('202609|SURF');
  assert.deepStrictEqual([surf.valor, surf.ab, surf.aberto], [4389.07, 'A FAVOR', true]);
});

t('a pagar: CAP programado e data passada = Pago pela programação; finalizado no Controle = Pago', () => {
  const oi = it('202610|OI');
  assert.deepStrictEqual([oi.cap, oi.programado, oi.etapa, oi.pagoPelaProgramacao, oi.aberto, oi.abertura], ['CAP-183300', '26/11/2026', 'PAGO', true, false, '20/11/2026']);
  const cl = it('202605|CLARO#0');
  assert.deepStrictEqual([cl.lado, cl.valor, cl.etapa, cl.cap, cl.dataPagamento], ['PAGAR', 503.06, 'PAGO', 'CAP-76587', '06/05/2026']);
  run(`var IT2 = Acp_itens(V, {}, CTRL_PRIM, GR, '202605', SOL, {}, '2026-12-15');`);
  const oi2 = J(`IT2.filter(function (i) { return i.id === '202610|OI'; })[0]`);
  assert.deepStrictEqual([oi2.etapa, oi2.aberto], ['CHAMADO', true]);
  const oi3 = J(`Acp_itens(V, {}, CTRL_PRIM, GR, '202605', [], {}, '2026-12-15').filter(function (i) { return i.id === '202610|OI'; })[0]`);
  assert.deepStrictEqual([oi3.etapa, oi3.cap], ['PENDENTE', '']);
});

t('FAT: grava W/X na linha livre que bate; FAT conhecido só avança status; linha com outro FAT vira aviso', () => {
  run(`var LP = Acp_linhasPlano(V, IT);`);
  const p = J(`Acp_planejarFAT([
    { ticket: 'FAT-18321', mesCod: '202610', operadora: 'OI', servicoBrisa: 'SMP', servicoRel: 'STFC', status: 'ATENTOS', abertura: '2026-11-03' },
    { ticket: 'FAT-18319', mesCod: '202610', operadora: 'OI', servicoBrisa: 'STFC', servicoRel: 'STFC', status: 'SOLICITAÇÃO CONCLUÍDA', abertura: '2026-11-02' },
    { ticket: 'FAT-17590', mesCod: '202609', operadora: 'VIVO', servicoBrisa: 'SMP', servicoRel: 'STFC', status: 'ATENTOS', abertura: '2026-10-02' },
    { ticket: 'FAT-55555', mesCod: '202609', operadora: 'VIVO', servicoBrisa: 'SMP', servicoRel: 'STFC', status: 'ATENTOS', abertura: '2026-10-09' }
  ], LP.lista, 'https://jira/browse/')`);
  const m = p.mudancas.map(x => [x.linha, x.col, x.atual, x.novo]);
  assert.deepStrictEqual(m, [[12, 'FAT_ST', 'ATENTOS', 'SOLICITAÇÃO CONCLUÍDA'], [13, 'FAT', '', 'FAT-18321'], [13, 'FAT_ST', '', 'ATENTOS']]);
  assert.strictEqual(p.mudancas[1].link, 'https://jira/browse/FAT-18321');
  assert.strictEqual(p.avisos.length, 1); assert.match(p.avisos[0].mensagem, /FAT-55555.*já têm outro FAT/);
});

t('CAP: AC/AD/AB em todas as linhas do grupo; "Baixa Manual" na linha = aviso', () => {
  run(`var LP = Acp_linhasPlano(V, IT);`);
  const p = J(`Acp_planejarCAP(IT, LP.porNum, 'https://jira/browse/', '2026-12-15')`);
  const m = p.mudancas.filter(x => x.operadora === 'OI').map(x => [x.linha, x.col, x.novo]);
  assert.deepStrictEqual(m, [[12, 'CAP', 'CAP-183300'], [12, 'PAG_DATA', '26/11/2026'], [12, 'PAG_ST', 'FINALIZADO'], [13, 'CAP', 'CAP-183300'], [13, 'PAG_DATA', '26/11/2026'], [13, 'PAG_ST', 'FINALIZADO']]);
  assert.strictEqual(p.mudancas[0].link, 'https://exemplo/CAP-183300');
  // programado no futuro: AC e AD, sem FINALIZADO
  const f = J(`Acp_planejarCAP(IT, LP.porNum, '', '2026-11-25')`).mudancas.filter(x => x.operadora === 'OI').map(x => x.col);
  assert.deepStrictEqual(f, ['CAP', 'PAG_DATA', 'CAP', 'PAG_DATA']);
  // linha com "Baixa Manual" e chamado diferente
  ctx.IT3 = J(`IT`); ctx.IT3.push({ lado: 'PAGAR', cap: 'CAP-1', ab: 'PENDENTE', periodo: '202610', operadora: 'SURF', linhas: [15], programado: '' });
  const b = J(`Acp_planejarCAP(IT3, LP.porNum, '', '2026-12-15')`);
  assert.ok(b.avisos.some(a => /Baixa Manual/.test(a.mensagem)));
});

t('casos antigos: data do pagamento no Controle = pago, com alerta de NF pendente (Rodrigo 15/12)', () => {
  ctx.V2 = [
    L('202609', 'STFC', 'OI', 'STFC', 0, -390.44, 'ENVIADA', 'FAT-1', '', 'PENDENTE', 'SOLICITADO', 'CAP-179235', '29/10/2026', 'Pendente, aguardando nota'),
    L('202609', 'SMP', 'OI', 'STFC', 0, -1480.20, 'ENVIADA', 'FAT-2', '', 'PENDENTE', 'SOLICITADO', 'CAP-179235', '29/10/2026', ''),
    L('202610', 'STFC', 'OI', 'STFC', 0, -100, 'ENVIADA', '', '', 'RECEBIDA', 'PENDENTE', 'CAP-200000', '20/12/2026', ''),
    L('202609', 'STFC', 'SURF', 'STFC', 500, 0, 'SOLICITADA', 'FAT-3', '', 'ENVIADO', 'PENDENTE', 'Baixa Manual', '10/12/2026', '')];
  ctx.V2.forEach(r => { r[24] = r[25]; });          // Y (NF da relacionada) = valor passado em "aa" neste teste
  const I = J(`Acp_itens(V2, {}, CTRL_PRIM, GR, '202605', [], {}, '2026-12-15')`), g = id => I.filter(i => i.id === id)[0];
  const oi = g('202609|OI');
  assert.deepStrictEqual([oi.etapa, oi.aberto, oi.pagoPelaProgramacao, oi.dataDoControle, oi.dataPagamento, oi.cap], ['PAGO', false, true, true, '29/10/2026', 'CAP-179235']);
  assert.deepStrictEqual(oi.alertaNF, ['STFC×STFC', 'SMP×STFC']);
  const fut = g('202610|OI');
  assert.deepStrictEqual([fut.etapa, fut.programado, fut.aberto, fut.alertaNF.length], ['PROGRAMADO', '20/12/2026', true, 0]);
  const surf = g('202609|SURF');
  assert.deepStrictEqual([surf.etapa, surf.aberto, surf.recebidoPelaData, surf.alertaNF], ['RECEBIDO', false, true, ['STFC×STFC']]);
  // data vinda do Controle não vira gravação
  const lp = J(`Acp_planejarCAP(Acp_itens(V2, {}, CTRL_PRIM, GR, '202605', [], {}, '2026-12-15'), Acp_linhasPlano(V2).porNum, '', '2026-12-15')`);
  assert.strictEqual(lp.mudancas.length, 0);
});

t('layout: colunas pela Config e conferência do cabeçalho da linha 2', () => {
  assert.deepStrictEqual(J(`[ACP_COL.W, ACP_COL.X, ACP_COL.Z, ACP_COL.AA, ACP_COL.AB, ACP_COL.AC, ACP_COL.AD, ACP_COL.AE, ACP_COL.n]`), [22, 23, 24, 25, 26, 27, 28, 29, 30]);
  const cab = ['Owner','Tipo','Relacionada','Tipo','B&K','Data','Tráfego','Mês','Brisanet','Relacionada','Brisanet','Relacionada','Brisanet','Retenção','Relacionada','Retenção','Total','Encontro de Contas','Status','Status','Brisanet','Data','N° Jira','Status','Relacionada','Status','Status','N° Jira','Data','Observações'];
  ctx.CAB = cab; assert.strictEqual(run(`Acp_conferirCabecalho(CAB)`), '');
  ctx.CAB2 = cab.slice(0, 24).concat([''], cab.slice(24));   // TESTE antiga, com a coluna Y vazia
  assert.match(run(`Acp_conferirCabecalho(CAB2)`), /não estão onde o sistema espera/);
});

console.log('\n' + ok + ' testes OK');

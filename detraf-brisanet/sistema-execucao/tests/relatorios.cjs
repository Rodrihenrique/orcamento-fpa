// Testes de Relatorios.gs (parte pura) sem Apps Script. Uso: node tests/relatorios.cjs
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console });
['Modelo.gs', 'Calculo.gs', 'BillKeep.gs', 'Persistencia.gs', 'Controle.gs', 'Devedor.gs', 'EncontroContas.gs', 'Relatorios.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
// Api_linhaEot vive em Api.gs; carrega só a função.
vm.runInContext(`function Api_linhaEot(e) { return { eot: e.eot, operadora: e.operadora, uf: e.uf, tipo: e.tipo, mapeada: e.mapeada,
  chamadas: e.chamadas, minutos: e.minutos, valor: Modelo_centavosParaReais(e.valorCentavos) }; }`, ctx);
const run = c => vm.runInContext(c, ctx);
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };

// Linha da aba Lancamentos na ordem de LANC_CAB
const lanc = (o) => { const r = Array(20).fill(''); const set = (k, v) => { r[run(`LANC_COL.${k}`)] = v; };
  Object.keys(o).forEach(k => set(k, o[k])); return r; };
const base = { chamadas: 10, minutos: 5, linhas: 1, usuario: 'u', data: '2026-11-19 10:00', hash_arquivos: 'h1', arquivos: 'a.csv', parser: 'p' };
ctx.L = [
  lanc({ ...base, id: 'L1-1', lote: 'L1', versao: 1, status: 'SUBSTITUIDO', periodo: '202610', tipo_brisanet: 'STFC', tipo_parceiro: 'STFC', holding: 'CLARO_FIXA', direcao: 'EMISSAO', valor: 100, chave: 'k1' }),
  lanc({ ...base, id: 'L2-1', lote: 'L2', versao: 2, status: 'ATIVO', periodo: '202610', tipo_brisanet: 'STFC', tipo_parceiro: 'STFC', holding: 'CLARO_FIXA', direcao: 'EMISSAO', valor: 150.5, chave: 'k1', data: '2026-11-20 09:00' }),
  lanc({ ...base, id: 'L2-2', lote: 'L2', versao: 1, status: 'ATIVO', periodo: '202610', tipo_brisanet: 'SMP', tipo_parceiro: 'SMP', holding: 'TIM_SA', direcao: 'RECEBIMENTO', valor: -40.25, chave: 'k2', data: '2026-11-20 09:00', chamadas: 3, minutos: 1.25 }),
  lanc({ ...base, id: 'L3-1', lote: 'L3', versao: 1, status: 'ESTORNADO', periodo: '202611', tipo_brisanet: 'SMP', tipo_parceiro: 'SMP', holding: 'TIM_SA', direcao: 'EMISSAO', valor: 999, chave: 'k3' })
];
ctx.lancs = run('L.map(function (r) { return Rel_linha(r); })');

t('linha: valor sempre positivo e operadora curta', () => {
  assert.strictEqual(run('lancs[2].valor'), 40.25);
  assert.strictEqual(run('lancs[1].operadora'), 'CLARO');
  assert.strictEqual(run('lancs[2].operadora'), 'TIM');
});
t('dashboard: só ATIVO entra; estornado e substituído ficam de fora', () => {
  const b = run('JSON.stringify(Rel_baseDashboard(lancs))');
  const m = JSON.parse(b).meses;
  assert.deepStrictEqual(Object.keys(m), ['202610']);          // 202611 só tem ESTORNADO
  assert.strictEqual(m['202610'].emissao, 150.5);               // a v1 (100) não conta
  assert.strictEqual(m['202610'].recebimento, 40.25);
  assert.strictEqual(m['202610'].chamadas, 13);
  assert.strictEqual(m['202610'].minutos, 6.3);                  // 5 + 1,25 arredondado a 1 casa
  assert.strictEqual(m['202610'].ops.CLARO.emissao, 150.5);
  assert.strictEqual(m['202610'].tipos.SMP.recebimento, 40.25);
});
t('dashboard: somas em reais não acumulam erro de ponto flutuante', () => {
  const r = run(`(function(){ var a=[]; for (var i=0;i<10;i++) a.push({status:'ATIVO',periodo:'202601',direcao:'EMISSAO',valor:0.1,chamadas:0,minutos:0,operadora:'X',tipoBrisa:'SMP'});
    return Rel_baseDashboard(a).meses['202601'].emissao; })()`);
  assert.strictEqual(r, 1);
});
t('consulta: mais recente primeiro e traz todos os status', () => {
  const c = JSON.parse(run('JSON.stringify(Rel_listaConsulta(lancs))'));
  assert.strictEqual(c.total, 4); assert.strictEqual(c.cortado, false);
  assert.strictEqual(c.linhas[0].data, '2026-11-20 09:00');
  assert.ok(c.linhas.some(l => l.status === 'ESTORNADO') && c.linhas.some(l => l.status === 'SUBSTITUIDO'));
});
t('histórico da chave: versões da mais nova para a mais antiga', () => {
  const h = JSON.parse(run(`JSON.stringify(Rel_historicoChave(lancs, 'k1'))`));
  assert.deepStrictEqual(h.map(x => x.versao), [2, 1]);
});
t('detalhe: soma por EOT só do lote+bloco pedidos', () => {
  ctx.mapa = { '001': { operadora: 'BRISANET', uf: 'CE', tipo: 'STFC', mapeada: true }, '100': { operadora: 'CLARO', uf: 'SP', tipo: 'STFC', mapeada: true } };
  const det = (b, r, ch, min, val, bloco, lote) => { const x = Array(21).fill(''); x[0] = b; x[1] = r; x[8] = ch; x[9] = min; x[14] = val; x[16] = bloco; x[17] = lote; x[19] = 'ATIVO'; return x; };
  ctx.det = [det('001', '100', 5, 2.5, 10.1, 'B1', 'L2'), det('001', '100', 3, 1, 0.2, 'B1', 'L2'), det('001', '100', 9, 9, 99, 'B1', 'L1'), det('001', '100', 9, 9, 99, 'B2', 'L2')];
  const r = JSON.parse(run(`JSON.stringify(Rel_resumoDetalhe(det, 'L2', 'B1', mapa))`));
  assert.strictEqual(r.linhas, 2);
  assert.strictEqual(r.credoras.length, 1); assert.strictEqual(r.credoras[0].eot, '001');
  assert.strictEqual(r.credoras[0].chamadas, 8); assert.strictEqual(r.credoras[0].minutos, 3.5);
  assert.strictEqual(r.credoras[0].valor, 10.3); assert.strictEqual(r.devedoras[0].operadora, 'CLARO');
});

t('GFX: nome por tipo (SMP×SMP = ITX_SME, SMP×SMS = SMS, demais ITX); roaming recusado', () => {
  const n = (tb, tp, h) => run('Rel_nomeGfx({ holding: "' + h + '", periodo: "202611", tipoBrisa: "' + tb + '", tipoParceiro: "' + tp + '" }, "20261207153103")');
  assert.strictEqual(n('STFC', 'STFC', 'CLARO_FIXA'), 'CLARO_FIXA_202611_C_ITX_20261207153103.csv');
  assert.strictEqual(n('SMP', 'STFC', 'CLARO_FIXA'), 'CLARO_FIXA_202611_C_ITX_20261207153103.csv');
  assert.strictEqual(n('STFC', 'SMP', 'TELEFONICA_MOVEL'), 'TELEFONICA_MOVEL_202611_C_ITX_20261207153103.csv');
  assert.strictEqual(n('SMP', 'SMP', 'CLARO'), 'CLARO_202611_C_ITX_SME_20261207153103.csv');
  assert.strictEqual(n('SMP', 'SMS', 'OI_SA'), 'OI_SA_202611_C_SMS_20261207153103.csv');
  assert.throws(() => n('ROAMING', 'ROAMING', 'TIM_SA'), /Roaming/);
});

t('GFX: 15 colunas sem CN, ";" , vírgula decimal, sem milhar, CRLF, só lote+bloco pedidos', () => {
  const det = (lote, bloco, cham, min, bruto) => [1, 500, 202611, 202611, 'HRCB8585', 0, 'NSEI', 'D', cham, min, 0.00715, 225.52, 8.54, 0, bruto, 81, bloco, lote, 1, 'ATIVO', 'x.csv'];
  ctx.dg = [det('L1', 'CLARO STFC - brisanet STFC', 4599, 31541.3, 234.06), det('L1', 'CLARO STFC - brisanet STFC', 2, 0.7, 0.1 + 0.2),
            det('L1', 'outro bloco', 1, 1, 99), det('L0', 'CLARO STFC - brisanet STFC', 1, 1, 99)];
  const r = run('Rel_csvGfx(dg, "L1", "CLARO STFC - brisanet STFC")');
  assert.strictEqual(r.linhas, 2); assert.strictEqual(r.total, 234.36);
  assert.strictEqual(r.conteudo, '1;500;202611;202611;HRCB8585;0;NSEI;D;4599;31541,3;0,00715;225,52;8,54;0;234,06\r\n' +
                                 '1;500;202611;202611;HRCB8585;0;NSEI;D;2;0,7;0,00715;225,52;8,54;0;0,3\r\n');
});

t('B&K pendente: só um lado SMP→SMP ativo no período; dois lados = sem pendência', () => {
  const l = (periodo, holding, direcao, status, tb, tp) => ({ periodo, holding, direcao, status: status || 'ATIVO', tipoBrisa: tb || 'SMP', tipoParceiro: tp || 'SMP' });
  ctx.pl = [l('202610', 'TELEFONICA_MOVEL', 'EMISSAO'), l('202610', 'TELEFONICA_MOVEL', 'RECEBIMENTO'),
            l('202610', 'TIM_SA', 'RECEBIMENTO'), l('202610', 'CLARO', 'EMISSAO'),
            l('202610', 'CLARO', 'RECEBIMENTO', 'ESTORNADO'), l('202610', 'OI_SA', 'EMISSAO'),
            l('202610', 'CLARO_FIXA', 'EMISSAO', 'ATIVO', 'STFC', 'SMP')];
  const p = JSON.parse(run('JSON.stringify(Rel_bkPendentes(pl))'));
  assert.deepStrictEqual(p.map(x => x.operadora + ':' + x.falta), ['CLARO:o DETRAF da CLARO', 'TIM:o DETRAF da brisanet']);
});
t('B&K pendente: períodos antigos ficam de fora', () => {
  const l = (periodo) => ({ periodo, holding: 'TIM_SA', direcao: 'RECEBIMENTO', status: 'ATIVO', tipoBrisa: 'SMP', tipoParceiro: 'SMP' });
  ctx.pl2 = ['202606', '202607', '202608', '202609'].map(l);
  const p = JSON.parse(run('JSON.stringify(Rel_bkPendentes(pl2, 3))'));
  assert.deepStrictEqual(p.map(x => x.periodo), ['202609', '202608', '202607']);
});
t('faltantes: projeção ativa no mês anterior e ausente no último', () => {
  const l = (periodo, holding, direcao, status) => ({ periodo, holding, direcao, status: status || 'ATIVO', tipoBrisa: 'SMP', tipoParceiro: 'SMP', operadora: run('Calculo_nomeOperadora("' + holding + '")') });
  ctx.fl = [l('202610', 'OI_SA', 'RECEBIMENTO'), l('202610', 'TIM_SA', 'RECEBIMENTO'), l('202611', 'TIM_SA', 'RECEBIMENTO'),
            l('202611', 'OI_SA', 'RECEBIMENTO', 'ESTORNADO'), l('202609', 'SURF_TELECOM', 'RECEBIMENTO')];
  const f = JSON.parse(run('JSON.stringify(Rel_faltantes(fl))'));
  assert.strictEqual(f.periodo, '202611');
  assert.deepStrictEqual(f.itens.map(x => x.operadora), ['OI']);   // SURF é de 202609, não conta
  assert.deepStrictEqual(JSON.parse(run('JSON.stringify(Rel_faltantes([]))')), { periodo: '', itens: [] });
});
t('B&K registros: resumo vira pares; mais recente primeiro', () => {
  const r = (periodo, op, data, status, resumo) => { const x = Array(10).fill(''); x[0] = periodo; x[1] = op; x[2] = 10; x[3] = -2; x[4] = 8; x[5] = 'L'; x[6] = data; x[7] = status; x[8] = resumo; return x; };
  ctx.bkd = [r('202609', 'VIVO', '2026-11-01 10:00', 'ATIVO', ''), r('202610', 'TIM', '2026-12-01 10:00', 'SUBSTITUIDO', 'J71>23 12.50; 23>J72 -2.00'),
             r('202610', 'TIM', '2026-12-02 10:00', 'ATIVO', 'J71>23 10.00')];
  const b = JSON.parse(run('JSON.stringify(Rel_bkRegistros(bkd))'));
  assert.deepStrictEqual(b.map(x => x.periodo + x.status), ['202610ATIVO', '202610SUBSTITUIDO', '202609ATIVO']);
  assert.deepStrictEqual(b[1].pares, [{ credora: 'J71', devedora: '23', valor: 12.5 }, { credora: '23', devedora: 'J72', valor: -2 }]);
});
t('log: ignora linhas vazias e devolve a mais recente primeiro', () => {
  ctx.lg = [['2026-12-01 10:00', 'a@x', 'CONFERIR', '', 'f.csv', 'h', 'OK', '', '0.5.0'], ['', '', '', '', '', '', '', '', ''],
            ['2026-12-02 10:00', 'a@x', 'APROVAR', 'L1', 'f.csv', 'h', 'GRAVADO', '', '0.6.0']];
  const g = JSON.parse(run('JSON.stringify(Rel_linhasLog(lg))'));
  assert.deepStrictEqual(g.map(x => x.acao), ['APROVAR', 'CONFERIR']);
  // Sheets converteu "0.8.3" em 03/08/2000 nas linhas antigas: volta para a versão.
  assert.strictEqual(run('Rel_versaoLog(new Date(2000, 7, 3))'), '0.8.3'); assert.strictEqual(run('Rel_versaoLog("0.7.0")'), '0.7.0');
});

t('histórico do Controle: ignora total do mês, corrige G "2026011" pelo mês de H, valores positivos', () => {
  ctx.hc = [
    [null, null, null, null, null, null, 202605, 'MAIO', 244586.77, -1630456.33, 23321.79, -4451.83],
    ['BRISANET', 'SMP', 'CLARO', 'SMP', 'B&K', '', 202605, 'MAIO', 34794.35, -21945.89, 8964.28, -1785.33, 0, 'Não', -1995.79, 'Sim'],
    ['BRISANET', 'SMP', 'TIM', 'SMS', '-', '', '2026011', 'NOVEMBRO', 736.54, 1e-06, 'R$ 0,00', 0],
    ['BRISANET', 'STFC', 'OI', 'STFC', '-', '', 'xx', 'MÊS?', 1, -1, 0, 0]
  ];
  const h = JSON.parse(run('JSON.stringify(Rel_historicoControle(hc))'));
  assert.strictEqual(h.length, 2);
  assert.deepStrictEqual(h[0], { periodo: '202605', linha: 4, operadora: 'CLARO', ehBk: true, bkVazio: false, tipoBrisa: 'SMP', tipoParceiro: 'SMP', receber: 34794.35, pagar: 21945.89, bkReceber: 8964.28, bkPagar: 1785.33, receberVazio: false, pagarVazio: false,
    contBrisa: 0, retBrisa: 'Não', contRel: -1995.79, retRel: 'Sim', encontro: 5183.16 });
  assert.strictEqual(h[1].retBrisa, ''); assert.strictEqual(h[0].receberVazio, false); assert.strictEqual(h[1].pagarVazio, false); assert.strictEqual(h[1].contRel, 0);
  ctx.hc2 = [['BRISANET', 'SMP', 'TIM', 'STFC', '-', '', 202611, 'NOVEMBRO', 0, '', 0, 0]];
  const h2 = JSON.parse(run('JSON.stringify(Rel_historicoControle(hc2))'));
  assert.strictEqual(h2[0].ehBk, false); assert.strictEqual(h2[0].bkVazio, false);
  assert.strictEqual(h2[0].receberVazio, false, 'zero digitado não é vazio'); assert.strictEqual(h2[0].pagarVazio, true);
  assert.strictEqual(h[1].periodo, '202611'); assert.strictEqual(h[1].pagar, 0); assert.strictEqual(h[1].bkReceber, 0);
});

t('histórico do Controle: encontro (Q) igual à coluna Q da planilha (Controle TESTE, 202605/202609)', () => {
  // [linha do Controle, valores A:P, Q da planilha]
  ctx.hq = [
    ['BRISANET', 'SMP', 'CLARO', 'STFC', '-', '', 202605, 'MAIO', 'R$ 19.877,65', '-R$ 16.041,09', 'R$ 0,00', 'R$ 0,00', 'R$ 1.490,33', 'Sim', 'R$ 0,00', 'Não'],
    ['BRISANET', 'SMP', 'CLARO', 'SMP', 'B&K', '', 202605, 'MAIO', 'R$ 34.794,35', '-R$ 21.945,89', 'R$ 8.964,28', '-R$ 1.785,33', 'R$ 182,14', 'Sim', 'R$ 0,00', 'Não'],
    ['BRISANET', 'STFC', 'TIM', 'SMP/STFC', '-', '', 202605, 'MAIO', 'R$ 18.168,64', '-R$ 2.846,72', 'R$ 0,00', 'R$ 0,00', 'R$ 0,00', 'Não', '-R$ 12.085,00', 'Não'],
    ['BRISANET', 'SMP', 'CLARO', 'SMP', 'B&K', '', 202609, 'SETEMBRO', 'R$ 38.556,08', '-R$ 26.487,05', 'R$ 12.004,90', '-R$ 5.395,05', 'R$ 0,00', 'Não', '-R$ 9.292,00', 'Sim'],
    ['BRISANET', 'SMP', 'SURF', 'SMP', '-', '', 202609, 'SETEMBRO', 'R$ 17.441,68', '-R$ 123,04', 'R$ 0,00', 'R$ 0,00', 'R$ 0,00', 'Não', '-R$ 12.980,75', 'Sim']
  ];
  const h = JSON.parse(run('JSON.stringify(Rel_historicoControle(hq))'));
  assert.deepStrictEqual(h.map(x => x.encontro), [5326.89, 7361.09, 15321.92, -2682.15, 4337.89]);   // Q5/Q8/Q11 e Q104/Q108 da planilha
});

t('Devedor: blocos por provedor, somados por CN × tarifa, total do bloco', () => {
  const cab = ['EOT Credora', 'EOT Devedora', 'P. Referência', 'P. de Tráfego', 'POI', 'Tipo Relatório', 'Descritor de CDR', 'Grupo Horário', 'Chamadas', 'Duração em Minutos', 'Tarifa Aplicável', 'Valor Líquido', 'Valor COFINS e PIS/PASEP', 'Valor ICMS', 'Valor Bruto', 'CN'];
  const d = (cn, tar, ch, min, liq, pis, icms, bruto) => ['72', 'F79', 202609, 202609, 'X', 0, 'L', 'N', ch, min, tar, liq, pis, icms, bruto, cn];
  const vazio = Array(16).fill('');
  ctx.dv = [['', '', '', '', '', '', '', '', 'TIM'], ['TIM SA - BRISANET STFC'], cab,
    d(81, 0.01499, 146, 156.9, 2.35, 0.08, 0, 2.43), d(81, 0.01499, 4, 3.1, 0.05, 0, 0, 0.05), d(81, 0.01049, 3, 15.1, 0.15, 0, 0, 0.15), d(85, 0.01499, 1, 12.3, 0.18, 0, 0.04, 0.22),
    ['', '', '', '', '', '', 'Total', '', 154, 187.4, '', 2.73, 0.08, 0.04, 2.85, '--'], vazio,
    ['VIVO SMP- BRISANET STFC '], cab, d(11, 0.02, 10, 5, 1, 0.1, 0.2, 1.3), vazio];
  const r = JSON.parse(run('JSON.stringify(Rel_devedorResumo(dv))'));
  assert.deepStrictEqual(r.provedores.map(p => p.nome), ['TIM', 'VIVO']);
  const b = r.provedores[0].blocos[0];
  assert.strictEqual(b.titulo, 'TIM SA - BRISANET STFC'); assert.strictEqual(b.linhas, 4); assert.strictEqual(b.tipoBrisa, 'STFC');
  assert.deepStrictEqual(b.porCn.map(x => x.cn + '@' + x.tarifa), ['81@0.01049', '81@0.01499', '85@0.01499']);
  assert.strictEqual(b.porCn[1].chamadas, 150); assert.strictEqual(b.porCn[1].bruto, 2.48);
  assert.strictEqual(b.total.bruto, 2.85); assert.strictEqual(b.total.chamadas, 154);
  assert.strictEqual(b.planilha.bruto, 2.85); assert.strictEqual(b.planilha.chamadas, 154);
  assert.strictEqual(r.provedores[1].blocos[0].planilha, null);   // bloco sem linha de total
  assert.strictEqual(r.provedores[1].blocos[0].tipoBrisa, 'STFC'); assert.strictEqual(r.provedores[1].blocos[0].tipoParceiro, 'SMP');
});

t('Drive: nome do original no padrão GFX (um serviço, vários serviços, Roaming, duas holdings)', () => {
  const g = (holding, tb, tp, arq, periodo) => ({ holding, tipoBrisa: tb, tipoParceiro: tp, periodo: periodo || '202611', registros: [{ arquivo: arq }] });
  ctx.gr = [g('CLARO_FIXA', 'STFC', 'STFC', 'a.csv'), g('CLARO', 'SMP', 'SMP', 'b.xlsx'), g('CLARO', 'SMP', 'SMS', 'b.xlsx'),
    g('TIM_SA', 'ROAMING', 'ROAMING', 'r.csv'), g('TIM_SA', 'SMP', 'STFC', 'm.csv'), g('OI_SA', 'STFC', 'STFC', 'm.csv')];
  assert.strictEqual(run('Rel_baseGfxOriginal(["a.csv"], gr)'), 'CLARO_FIXA_202611_C_ITX');
  assert.strictEqual(run('Rel_baseGfxOriginal(["b.xlsx"], gr)'), 'CLARO_202611_C_ITX_SME+SMS');
  assert.strictEqual(run('Rel_baseGfxOriginal(["r.csv"], gr)'), '');
  assert.strictEqual(run('Rel_baseGfxOriginal(["m.csv"], gr)'), '');
  assert.strictEqual(run('Rel_nomeOriginalDrive("X.CSV", "CLARO_FIXA_202611_C_ITX", "20261209143000")'), 'CLARO_FIXA_202611_C_ITX_20261209143000.csv');
  assert.strictEqual(run('Rel_nomeOriginalDrive("orig.zip", "", "20261209143000")'), 'orig.zip');
});

t('Pendências: validação manual só zera célula em branco da linha do período (I, J ou K+L do B&K)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'Api.gs'), 'utf8');
  vm.runInContext(src.substring(src.indexOf('function Pend_planoZerar')), ctx);
  ctx.pv = [
    ['BRISANET', 'ROAMING', 'TIM', 'ROAMING', '-', '', 202611, 'NOVEMBRO', '', '', '', ''],
    ['BRISANET', 'SMP', 'CLARO', 'SMP', 'B&K', '', 202611, 'NOVEMBRO', 21424.11, '', '', ''],
    ['BRISANET', 'SMP', 'VIVO', 'SMP', 'B&K', '', 202611, 'NOVEMBRO', 1, -1, 5, ''],
    ['BRISANET', 'SMP', 'OI', 'STFC', '-', '', 202610, 'OUTUBRO', '', '', '', '']
  ];
  ctx.pf = ctx.pv.map(() => ['', '', '', '']); ctx.pf[0][1] = '=X1';
  const r = run(`Pend_planoZerar('202611', [{linha:10,campo:'I'},{linha:10,campo:'I'},{linha:10,campo:'J'},{linha:11,campo:'BK'},{linha:12,campo:'BK'},{linha:13,campo:'I'},{linha:10,campo:'BK'},{linha:11,campo:'I'}], pv, pf, 10)`);
  assert.deepStrictEqual(Array.from(r.a1), ['I10', 'K11', 'L11']);
  assert.strictEqual(r.puladas.length, 5);   // J10 tem fórmula · L12 preenchida (VIVO) · linha 13 de outro mês · BK em linha sem B&K · I11 preenchida
  assert.ok(/K11\/L11 = R\$ 0,00/.test(r.gravadas[1]));
});

console.log(`\n${ok} testes de relatórios passaram`);

// Testes de ContestEnvio.gs (envio das contestações da brisanet às operadoras) sem Apps Script. Uso: node tests/contestEnvio.cjs
// Dados sintéticos (protocolos SIS-202611-000N, valores do esboço v34).
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) } });
['Config.gs', 'Modelo.gs', 'Calculo.gs', 'Persistencia.gs', 'Controle.gs', 'Relatorios.gs', 'EncontroContas.gs', 'Contestacao.gs', 'Pagamento.gs', 'ContestEnvio.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = c => vm.runInContext(c, ctx), J = c => JSON.parse(run('JSON.stringify(' + c + ')'));
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };

const C = (id, prot, lado, op, tb, tp, per, valor, ret, sit, obs) => ({ id, protocolo: prot, lado, operadora: op, tipoBrisa: tb, tipoParceiro: tp, periodo: per, valor, retencao: ret, situacao: sit, obs, status: 'ATIVO' });
ctx.ATIVAS = [
  C('c1', 'SIS-202611-0001', 'BRISANET', 'OI', 'STFC', 'STFC', '202611', 1240.55, 'Sim', 'EM ESPERA', 'tráfego fora do período'),
  C('c2', 'SIS-202611-0002', 'BRISANET', 'OI', 'SMP', 'STFC', '202611', 318.90, 'Não', 'EM ESPERA', ''),
  C('c3', 'SIS-202611-0003', 'BRISANET', 'TIM', 'SMP', 'SMP', '202611', 2905.10, 'Sim', 'EM ESPERA', ''),
  C('c4', 'CT-TIM-88123', 'RELACIONADA', 'OI', 'SMP', 'STFC', '202611', 411.38, 'Sim', 'EM ESPERA', ''),
  C('c5', 'SIS-202611-0005', 'BRISANET', 'OI', 'STFC', 'STFC', '202611', 50, 'Sim', 'CANCELADA', ''),
  C('c6', 'SIS-202610-0001', 'BRISANET', 'OI', 'STFC', 'STFC', '202610', 99, 'Sim', 'VÁLIDA', '')
];

t('elegíveis: só brisanet, do mês e da operadora, sem canceladas', () => {
  assert.deepStrictEqual(J(`CE_elegiveis(ATIVAS, '202611', 'OI')`).map(c => c.id), ['c1', 'c2']);
});

t('pendentes da OI = c1 + c2, total 1.559,45', () => {
  const e = J(`CE_escolher(ATIVAS, [], '202611', 'OI', [])`);
  assert.deepStrictEqual(e.erros, []); assert.deepStrictEqual(e.itens.map(c => c.id), ['c1', 'c2']); assert.strictEqual(e.total, 1559.45);
  assert.deepStrictEqual(e.jaEnviados, []);
});

ctx.ENV = [{ periodo: '202611', ids: 'c1', resultado: 'ENVIADO', data: '15/12/2026 09:42', usuario: 'r@x' }, { periodo: '202611', ids: 'c2', resultado: 'ERRO' }];
t('depois de enviar c1: pendentes = só c2; envio com erro não conta', () => {
  const e = J(`CE_escolher(ATIVAS, ENV, '202611', 'OI', [])`);
  assert.deepStrictEqual(e.itens.map(c => c.id), ['c2']); assert.strictEqual(e.total, 318.9);
});

t('reenvio de c1 pelo botão do protocolo: avisa quem e quando enviou', () => {
  const e = J(`CE_escolher(ATIVAS, ENV, '202611', 'OI', ['c1'])`);
  assert.deepStrictEqual(e.erros, []); assert.deepStrictEqual(e.jaEnviados, [{ protocolo: 'SIS-202611-0001', data: '15/12/2026 09:42', usuario: 'r@x' }]);
});

t('tudo enviado: sem pendentes vira erro; contestação da relacionada ou de outra operadora é recusada', () => {
  const env = ctx.ENV.concat([{ periodo: '202611', ids: 'c2', resultado: 'ENVIADO' }]);
  ctx.ENV2 = env;
  assert.strictEqual(J(`CE_escolher(ATIVAS, ENV2, '202611', 'OI', [])`).erros.length, 1);
  assert.strictEqual(J(`CE_escolher(ATIVAS, [], '202611', 'OI', ['c4'])`).erros.length, 1);
  assert.strictEqual(J(`CE_escolher(ATIVAS, [], '202611', 'OI', ['c3'])`).erros.length, 1);
  assert.strictEqual(J(`CE_escolher(ATIVAS, [], '202611', 'VIVO', [])`).erros.length, 1);
});

t('marcadores do modelo e tabela do e-mail', () => {
  assert.strictEqual(run(`CE_preencher(CE_TEXTOS_PADRAO.assunto, 'OI', '202611')`), '[CONTESTAÇÃO] DETRAF: BRISANET X OI - 11/2026');
  const h = run(`CE_tabelaHtml(CE_escolher(ATIVAS, [], '202611', 'OI', []).itens, 1559.45)`);
  assert.ok(h.includes('SIS-202611-0001') && h.includes('R$ 1.240,55') && h.includes('R$ 1.559,45') && h.includes('tráfego fora do período'));
  assert.ok(!h.includes('CT-TIM-88123'));
});

console.log('\n' + ok + ' testes ok');

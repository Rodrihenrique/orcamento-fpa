// Testes de Pagamento.gs (solicitação de pagamento) sem Apps Script. Uso: node tests/pagamento.cjs
// OI 10/2026 = valores do e-mail real de 01/12/2026 (depósito R$ 1.904,87). CLARO = totais do print da página Contestações
// de 14/12/2026 (grupos −10.429,30 · 1.529,46 · 1.966,62 = −6.933,22); a divisão I/J de cada linha da CLARO é sintética.
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ctx = vm.createContext({ console, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
  Utilities: { formatDate: d => d.toISOString().substring(8, 10) + '/' + d.toISOString().substring(5, 7) + '/' + d.toISOString().substring(0, 4) } });
['Config.gs', 'Modelo.gs', 'Calculo.gs', 'Persistencia.gs', 'Controle.gs', 'Relatorios.gs', 'EncontroContas.gs', 'Contestacao.gs', 'Pagamento.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = c => vm.runInContext(c, ctx);
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };

// Linhas A:T do Controle: A owner, B tipo, C relacionada, D tipo, E B&K, F data, G tráfego, H mês, I..P, Q..T (vazios)
const L = (tb, op, tp, bk, i, j, k, l, m, n, o, p) => ['BRISANET', tb, op, tp, bk, run("new Date('2026-11-05T12:00:00Z')"), '202610', 'OUTUBRO', i, j, k, l, m, n, o, p, '', '', '', ''];
ctx.V = [
  L('STFC', 'CLARO', 'STFC', '-', 512.30, -8054.36, 0, 0, 0, 'Não', 0, 'Não'),
  L('SMP', 'CLARO', 'STFC', '-', 401.18, -3288.42, 0, 0, 0, 'Não', 0, 'Não'),
  L('STFC', 'CLARO', 'SMP', '-', 1529.46, 0, 0, 0, 0, 'Não', 0, 'Não'),
  L('SMP', 'CLARO', 'SMS', '-', 886.46, 0, 0, 0, 0, 'Não', -886.41, 'Sim'),
  L('SMP', 'CLARO', 'SMP', 'B&K', 4120.00, -1284.53, 3251.10, -1284.53, 0, 'Não', 0, 'Não'),
  L('STFC', 'OI', 'STFC', '-', 175.69, -367.78, 0, 0, 0, 'Não', -130.89, 'Sim'),
  L('SMP', 'OI', 'STFC', '-', 931.44, -1582.00, 0, 0, 0, 'Não', -931.33, 'Sim')
];
run(`var POR = EC_porPeriodo(V, CTRL_PRIM), MES = POR['202610'], EC = EC_mes(MES, JSON.parse(Config_obter('EC_GRUPOS')));`);
const J = c => JSON.parse(run('JSON.stringify(' + c + ')'));

t('OI: tudo = um grupo, depósito R$ 1.904,87 (igual ao e-mail de 01/12)', () => {
  const e = J(`Pag_escolher(Pag_gruposOperadora(EC, 'OI'), [])`);
  assert.deepStrictEqual(e.erros, []);
  assert.strictEqual(e.valor, -1904.87);
  assert.strictEqual(e.grupos.length, 1);
  const ls = J(`Pag_linhasEmail(MES, EC, Pag_escolher(Pag_gruposOperadora(EC, 'OI'), []).grupos, '202610')`);
  assert.deepStrictEqual(ls.map(l => l.q), [-322.98, -1581.89]);
  assert.strictEqual(ls[0].data, '05/11/2026'); assert.strictEqual(ls[0].mes, 'OUTUBRO'); assert.strictEqual(ls[0].p, 'Sim');
});

t('CLARO: grupos do print e "tudo" = líquido da operadora (−6.933,22)', () => {
  const g = J(`Pag_gruposOperadora(EC, 'CLARO')`);
  assert.deepStrictEqual(g.map(x => x.r), [-10429.30, 1529.46, 1966.62]);
  assert.strictEqual(Math.round(g.reduce((s, x) => s + x.r, 0) * 100) / 100, -6933.22);
  const e = J(`Pag_escolher(Pag_gruposOperadora(EC, 'CLARO'), [])`);
  assert.strictEqual(e.valor, -6933.22);
  assert.strictEqual(e.grupos.length, 3);
});

t('grupo a favor da brisanet não pode ser pedido; chave inexistente vira erro', () => {
  const g = J(`Pag_gruposOperadora(EC, 'CLARO')`);
  assert.match(J(`Pag_escolher(Pag_gruposOperadora(EC, 'CLARO'), ['${g[1].chave}'])`).erros[0], /a favor da brisanet/);
  assert.match(J(`Pag_escolher(Pag_gruposOperadora(EC, 'CLARO'), ['CLARO#9'])`).erros[0], /não encontrado/);
  assert.strictEqual(J(`Pag_escolher(Pag_gruposOperadora(EC, 'CLARO'), ['${g[0].chave}'])`).valor, -10429.30);
});

t('assunto no padrão atual', () => {
  const s = run(`Pag_assunto('OI', Pag_linhasEmail(MES, EC, Pag_escolher(Pag_gruposOperadora(EC, 'OI'), []).grupos, '202610'), '07/12/2026', '202610')`);
  assert.strictEqual(s, '[PAGAMENTO] 07/12/2026 - DETRAF: BRISANET STFC - SMP X OI STFC - 10/2026');
});

t('duplicidade: mesmo mês, operadora e grupo já enviado', () => {
  ctx.SOL = [{ periodo: '202610', operadora: 'OI', grupos: 'OI', resultado: 'ENVIADO' }, { periodo: '202610', operadora: 'CLARO', grupos: 'CLARO#2', resultado: 'ENVIADO' }];
  assert.strictEqual(J(`Pag_jaPedidos(SOL, '202610', 'OI', ['OI'])`).length, 1);
  assert.strictEqual(J(`Pag_jaPedidos(SOL, '202610', 'CLARO', ['CLARO#0'])`).length, 0);
  assert.strictEqual(J(`Pag_jaPedidos(SOL, '202611', 'OI', ['OI'])`).length, 0);
});

t('lista colada no formato do Gmail (numerada, nome entre aspas) vira 15 destinatários', () => {
  ctx.TXT = `1. Pessoa 1 <pessoa1@exemplo.com.br>,
2. "Setor Exemplo (NF)" <pessoa2@exemplo.com.br>,
3. Pessoa 3 <pessoa3@exemplo.com.br>,
4. Pessoa 4 <pessoa4@exemplo.com.br>,
5. Pessoa 5 <pessoa5@exemplo.com.br>,
6. Pessoa 6 <pessoa6@exemplo.com.br>,
7. Pessoa 7 <pessoa7@exemplo.com.br>,
8. Pessoa 8 <pessoa8@exemplo.com.br>,
9. Pessoa 9 <pessoa9@exemplo.com.br>,
10. Pessoa 10 <pessoa10@exemplo.com.br>,
11. Pessoa 11 <pessoa11@exemplo.com.br>,
12. Pessoa 12 <pessoa12@exemplo.com.br>,
13. Pessoa 13 <pessoa13@exemplo.com.br>,
14. Pessoa 14 <pessoa14@exemplo.com.br>,
15. Pessoa 15 <pessoa15@exemplo.com.br>`;
  const d = J('Pag_lerDestinatarios(TXT)');
  assert.strictEqual(d.length, 15);
  assert.deepStrictEqual(d[1], { nome: 'Setor Exemplo (NF)', email: 'pessoa2@exemplo.com.br' });
  assert.strictEqual(d[14].nome, 'Pessoa 15');
  assert.strictEqual(J(`Pag_lerDestinatarios('a@x.com; A@X.com, lixo, b@y.com.br')`).length, 2);
});

t('corpo HTML: valor positivo no depósito, tabela com o encontro mesclado e texto escapado', () => {
  ctx.D = { textos: { abertura: 'Prezados, <b>oi</b>', aposTabela: 'Anexos', obs: 'Obs', fecho: 'Ticket' },
    comObs: false, valor: -1904.87, vencBR: '07/12/2026', banco: { banco: 'BANCO X', agencia: '0000', conta: '00000-0', cnpj: '00.000.000/0000-00' } };
  run(`D.linhas = Pag_linhasEmail(MES, EC, Pag_escolher(Pag_gruposOperadora(EC, 'OI'), []).grupos, '202610')`);
  const h = run('Pag_corpoHtml(D)');
  assert.ok(h.includes('Valor do depósito<br><b style="font-size:15px;color:#111">R$ 1.904,87</b>'));
  assert.ok(h.includes('rowspan="2"') && h.includes('-R$ 1.904,87'));
  assert.ok(h.includes('-R$ 322,98') && h.includes('-R$ 1.581,89'));
  assert.ok(h.includes('&lt;b&gt;oi&lt;/b&gt;') && !h.includes('#FFF8E1;border-left'));
  assert.ok(h.includes('<b>00000-0</b>'));
  assert.ok(!h.includes('Atenciosamente'));   // assinatura vem do Gmail de quem envia
});

t('resposta com o chamado (formato do print de 14/12): código, link e valor; histórico citado ignorado', () => {
  ctx.H = '<div dir="ltr"><table><tr><td>R$ 169,09</td><td><a href="https://exemplo.atlassian.net/browse/CAP-183218">CAP-183218</a></td></tr></table>' +
    '<div>Danila Queiroz</div></div><div class="gmail_quote">Em seg., 14 de dez. escreveu: <blockquote>Valor do depósito R$ 1.578,24 CAP-999999</blockquote></div>';
  assert.deepStrictEqual(J('Pag_extrairChamado(H)'), { codigo: 'CAP-183218', link: 'https://exemplo.atlassian.net/browse/CAP-183218', valor: 169.09 });
  assert.strictEqual(J(`Pag_extrairChamado('<p>Rodrigo, falta a NF em anexo.</p><div class="gmail_quote"><blockquote>CAP-1234</blockquote></div>')`), null);
});

t('várias respostas: vale o último CAP-; última resposta resumida', () => {
  ctx.MS = [{ de: 'Katiane', data: '15/12/2026 09:40', html: '<p>Falta a NF da operadora. Pode reenviar?</p>' },
            { de: 'Danila', data: '15/12/2026 11:02', html: ctx.H }];
  const a = J('Pag_analisarRespostas(MS)');
  assert.strictEqual(a.respostas, 2);
  assert.strictEqual(a.chamado.codigo, 'CAP-183218'); assert.strictEqual(a.chamado.por, 'Danila');
  assert.ok(a.ultima.startsWith('Danila · 15/12/2026 11:02: R$ 169,09 CAP-183218'));
  const b = J('Pag_analisarRespostas(MS.slice(0, 1))');
  assert.strictEqual(b.chamado, null); assert.match(b.ultima, /Falta a NF/);
});

console.log(`\n${ok} testes ok`);

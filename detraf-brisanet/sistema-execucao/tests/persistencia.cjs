// Testa Persistencia.gs + Controle.gs + Devedor.gs com planilhas simuladas em memória (sem Apps Script).
// Uso: node tests/persistencia.cjs
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');

class Aba {
  constructor(nome, linhas = 1, colunas = 40) { this.nome = nome; this.cols = colunas; this.g = []; this.f = []; this.merges = []; this.dep = []; for (let i = 0; i < linhas; i++) this._nova(this.g.length); }
  _nova(pos) { this.g.splice(pos, 0, Array(this.cols).fill('')); this.f.splice(pos, 0, Array(this.cols).fill('')); this.dep.splice(pos, 0, pos > 0 ? (this.dep[pos - 1] || 0) : 0); }
  getRowGroupDepth(r) { return this.dep[r - 1] || 0; }
  getName() { return this.nome; } setName(n) { this.nome = n; return this; }
  getMaxRows() { return this.g.length; }
  getLastRow() { let u = 0; this.g.forEach((l, i) => { if (l.some(x => x !== '')) u = i + 1; }); return u; }
  insertRowsAfter(r, n) { for (let i = 0; i < n; i++) this._nova(r); }
  deleteRows(r, n) { this.g.splice(r - 1, n); this.f.splice(r - 1, n); this.dep.splice(r - 1, n); }
  setFrozenRows() {} setTabColor() {}
  getLastColumn() { return this.cols; } getIndex() { return 1; }
  getRange(r, c, nr = 1, nc = 1) {
    const s = this, self = {
      getValues: () => { while (s.g.length < r - 1 + nr) s._nova(s.g.length); return s.g.slice(r - 1, r - 1 + nr).map(l => l.slice(c - 1, c - 1 + nc)); },
      getFormulas: () => s.f.slice(r - 1, r - 1 + nr).map(l => l.slice(c - 1, c - 1 + nc)),
      setValues: (v) => { if (v.length !== nr || v.some(l => l.length !== nc)) throw new Error('Os dados têm ' + v[0].length + ' colunas, mas o intervalo tem ' + nc + ' (' + s.nome + ' ' + r + ',' + c + ').'); v.forEach((l, i) => l.forEach((x, j) => { while (s.g.length < r + i) s._nova(s.g.length);
        if (typeof x === 'string' && x[0] === '=') { s.f[r - 1 + i][c - 1 + j] = x; s.g[r - 1 + i][c - 1 + j] = 0; } else { s.g[r - 1 + i][c - 1 + j] = x; s.f[r - 1 + i][c - 1 + j] = ''; } })); return self; },
      setValue: (x) => self.setValues([[x]]), getValue: () => s.g[r - 1][c - 1],
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) s.g[r - 1 + i][c - 1 + j] = ''; return self; },
      merge: () => { s.merges.push([r, c, nr, nc]); return self; },
      shiftRowGroupDepth: (d) => { for (let i = 0; i < nr; i++) s.dep[r - 1 + i] = Math.max(0, (s.dep[r - 1 + i] || 0) + d); return self; },
      _s: s, _r: r, _c: c,
      copyTo: (dst) => { for (let i = 0; i < nr; i++) { while (dst._s.g.length < dst._r + i) dst._s._nova(dst._s.g.length);
        for (let j = 0; j < nc; j++) { dst._s.g[dst._r - 1 + i][dst._c - 1 + j] = s.g[r - 1 + i][c - 1 + j]; dst._s.f[dst._r - 1 + i][dst._c - 1 + j] = s.f[r - 1 + i][c - 1 + j]; } } },
      setFontWeight: () => self, setBackground: () => self, setFontColor: () => self
    };
    return self;
  }
  copyTo(ss) { const n = new Aba('Cópia de ' + this.nome, 0, this.cols); n.g = this.g.map(l => l.slice()); n.f = this.f.map(l => l.slice()); ss.abas.push(n); return n; }
}
class Plan { constructor(abas) { this.abas = abas; } getSheetByName(n) { return this.abas.find(a => a.nome === n) || null; }
  getSheets() { return this.abas; }
  insertSheet(n, idx, op) { const a = new Aba(n, 1, op && op.template ? op.template.cols : 40); if (op && op.template) { a.g = op.template.g.map(l => l.slice()); a.f = op.template.f.map(l => l.slice()); } this.abas.push(a); return a; }
  setActiveSheet() {} moveActiveSheet() {} getNumSheets() { return this.abas.length; } }

const controle = new Plan([new Aba('Controle - DETRAF E DEROAM', 8, 31)]);
const sistema = new Plan([new Aba('Lancamentos', 1, 20), new Aba('Log', 1, 9)]);
const devedor = new Plan([]);
sistema.getSheetByName('Lancamentos').g[0] = Array(20).fill('h');

const C = controle.getSheetByName('Controle - DETRAF E DEROAM');
const linhaC = (i, b, op, tp, per = 202610, mes = 'OUTUBRO') => { C.g[i][0] = 'BRISANET'; C.g[i][1] = b; C.g[i][2] = op; C.g[i][3] = tp; C.g[i][6] = per; C.g[i][7] = mes; };
C.g[2][6] = 202610;                                      // linha 3 = totais do bloco (sem operadora)
linhaC(3, 'STFC', 'CLARO', 'STFC'); C.g[3][9] = 0; C.f[3][9] = '=-100-5';   // J com fórmula do usuário (somente leitura do valor)
linhaC(4, 'STFC', 'TIM', 'SMP');
linhaC(5, 'STFC', 'VIVO', 'STFC', '2026010');           // erro de digitação real na coluna G
const header = ['EOT Credora', 'EOT Devedora', 'P. Referência', 'P. de Tráfego', 'POI', 'Tipo Relatório', 'Descritor de CDR', 'Grupo Horário', 'Chamadas', 'Duração em Minutos', 'Tarifa Aplicável', 'Valor Líquido', 'Valor COFINS e PIS/PASEP', 'Valor ICMS', 'Valor Bruto', 'CN'];
const D = new Aba('202610', 1, 16); devedor.abas.push(D);
D.g = []; D.f = [];
const add = (arr) => { const l = Array(16).fill(''); arr.forEach((x, i) => l[i] = x); D.g.push(l); D.f.push(Array(16).fill('')); };
add([]); add(['TIM SA - BRISANET STFC']); add(header); add([72, 'F79', 202610, 202609, 'P', 0, 'LENV', 'N', 1, 1, 0.01, 9, 9, 9, 9, 81]); add([73, 'A94', 202610, 202609, 'P', 0, 'LENV', 'N', 1, 1, 0.01, 9, 9, 9, 9, 81]);
add(['', '', '', '', '', '', 'BRISANET STFC - TIM SA', '', 2]);                 // linha 6 = total
add([]); add(['CLARO STFC - BRISANET SMP']); add(header); add([80, 'C30', 202610, 202609, 'P', 0, 'LENV', 'N', 5, 5, 0.01, 5, 5, 5, 5, 81]); add(['', '', '', '', '', '', 'BRISANET SMP - CLARO STFC']);

const props = { ID_PLANILHA_CONTROLE: 'c', ID_PLANILHA_DETALHE: 's', ID_PLANILHA_DEVEDOR: 'd' };
const ctx = vm.createContext({ console, Utilities: { formatDate: () => 'x' },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null }) },
  SpreadsheetApp: { openById: id => id === 'c' ? controle : id === 'd' ? devedor : sistema } });
['Modelo.gs', 'Config.gs', 'Calculo.gs', 'Persistencia.gs', 'Controle.gs', 'Devedor.gs', 'BillKeep.gs', 'Relatorios.gs', 'EncontroContas.gs', 'Contestacao.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
const run = c => vm.runInContext(c, ctx);

const reg = (v) => ({ colunas: ['001', 'J71', '202610', '202609', 'P', '00', 'LENV', 'N', '10', '5,0', '0,01', '1,00', '0,10', '0,20', '1,30', '81'],
  chamadas: 10, minutos: 5, valorCentavos: v, arquivo: 'a.csv', detalhe: { periodoTrafego: '202609', poi: 'P', descritor: 'LENV', tarifa: 0.01, liquido: 1, piscofins: 0.1, icms: 0.2, cn: '81' } });
const grupo = (chave, dir, tb, tp, hold, v) => ({ chave, periodo: '202610', tipoBrisa: tb, tipoParceiro: tp, holding: hold, direcao: dir, totalCentavos: v, chamadas: 10, minutos: 5, linhas: 1, registros: [reg(v)] });
const K_CLARO = '202610|STFC|STFC|CLARO_FIXA|EMISSAO', K_TIM = '202610|STFC|SMP|TIM_SA|RECEBIMENTO';
ctx.gs1 = [grupo(K_CLARO, 'EMISSAO', 'STFC', 'STFC', 'CLARO_FIXA', 190672), grupo(K_TIM, 'RECEBIMENTO', 'STFC', 'SMP', 'TIM_SA', 28467)];
let ok = 0; const t = (n, f) => { f(); ok++; console.log('ok  -', n); };
const ativos = () => run('Persist_lerLancamentos().dados.filter(function (r) { return r[LANC_COL.status] === "ATIVO"; }).map(Persist_itemAtivo)');

t('plano da 1ª carga: sem erros; CLARO escreve em I, TIM em J; fórmula do usuário em J do CLARO não conflita', () => {
  ctx.gx = ctx.gs1;
  const p = run('Controle_planejar(gx, [])');
  assert.strictEqual(p.erros.length, 0);
  const porCel = Object.fromEntries(p.operacoes.map(o => [o.rotulo.split(' ')[0], o]));
  assert.strictEqual(porCel['I4'].novo, 1906.72); assert.strictEqual(porCel['I4'].acao, 'ESCREVER');
  assert.strictEqual(porCel['J5'].novo, -284.67);
  assert.strictEqual(C.g[3][8], '');                                   // planejar NÃO grava
});

t('aprovação completa: Lancamentos v1, detalhe, Controle (I/J) e Devedor (bloco reescrito, outro bloco intacto)', () => {
  C.f[5][5] = '=HOJE()';                                               // fórmula do usuário em F de outra linha
  ctx.gx = ctx.gs1; ctx.plano = run('Controle_planejar(gx, [])');
  const l = run('Persist_gravarLote("L1", gx, ["h1"], ["a.csv"], "detraf-csv", "u@x")');
  assert.strictEqual(l.n, 2);
  run('Persist_gravarDetalhe("202610", gx, "L1", { "' + K_CLARO + '": 1, "' + K_TIM + '": 1 }, {})');
  const lc = run('Controle_aplicar(plano, "07/12/2026")');
  assert.strictEqual(lc.length, 3);
  assert.strictEqual(C.g[3][5], '07/12/2026'); assert.strictEqual(C.g[4][5], '07/12/2026');   // F (Data) nas linhas gravadas
  assert.strictEqual(C.f[5][5], '=HOJE()');                             // F de linha não gravada: fórmula preservada
  assert.strictEqual(C.g[2][5], '');                                    // linha de totais: F intocada
  assert.strictEqual(C.g[3][8], 1906.72); assert.strictEqual(C.g[3][9], 0); assert.strictEqual(C.f[3][9], '=-100-5');   // J do CLARO intocado
  assert.strictEqual(C.g[4][9], -284.67);
  assert.strictEqual(C.g[2][8], '');                                    // linha de totais do bloco não é tocada
  const ld = run('Devedor_republicar(gs1.map(function (g) { return { chave: g.chave, periodo: g.periodo, tipoBrisa: g.tipoBrisa, tipoParceiro: g.tipoParceiro, holding: g.holding, direcao: g.direcao }; }))');
  assert.ok(ld.some(x => /TIM SA - BRISANET STFC.*1 linha/.test(x)), ld.join('|'));
  // bloco TIM tinha 2 linhas de dados, agora 1 (linhas 4..) e total logo abaixo com SUM
  assert.strictEqual(D.g[3][14], 284.67); assert.strictEqual(D.g[3][0], '001');
  assert.strictEqual(D.f[4][8], '=SUM(I4:I4)'); assert.strictEqual(D.g[4][6], 'BRISANET STFC - TIM SA'); assert.strictEqual(D.g[4][15], '--');
  const claro = D.g.findIndex(l => l[0] === 'CLARO STFC - BRISANET SMP');
  assert.strictEqual(D.g[claro + 2][0], 80);                           // bloco CLARO preservado
  assert.strictEqual(ld.filter(x => /CLARO/.test(x)).length, 0);       // EMISSAO nunca vai ao Devedor
});

t('mês novo sem bloco: AVISO de criação (cópia do mês anterior); sem mês anterior = ERRO; linha ausente = ERRO', () => {
  ctx.gx = [grupo('202611|STFC|STFC|CLARO_FIXA|EMISSAO', 'EMISSAO', 'STFC', 'STFC', 'CLARO_FIXA', 100)]; ctx.gx[0].periodo = '202611';
  const p = run('Controle_planejar(gx, [])');
  assert.strictEqual(p.erros.length, 0, JSON.stringify(p.erros)); assert.strictEqual(p.operacoes.length, 0);
  assert.deepStrictEqual(Array.from(p.criarBlocos), ['202611']); assert.ok(p.avisos.some(a => a.id === 'CONTROLE_CRIAR_BLOCO:202611'));
  ctx.gx[0].periodo = '202609';
  const p0 = run('Controle_planejar(gx, [])');
  assert.strictEqual(p0.erros.length, 1); assert.strictEqual(p0.erros[0].codigo, 'CONTROLE_BLOCO_AUSENTE');
  ctx.gx = [grupo('202611|SMP|SMP|OI_SA|EMISSAO', 'EMISSAO', 'SMP', 'SMP', 'OI_SA', 100)]; ctx.gx[0].periodo = '202611';
  assert.strictEqual(run('Controle_planejar(gx, [])').erros[0].codigo, 'CONTROLE_LINHA_AUSENTE');
  ctx.gx = [grupo('202610|SMP|SMP|OI_SA|EMISSAO', 'EMISSAO', 'SMP', 'SMP', 'OI_SA', 100)];
  const q = run('Controle_planejar(gx, [])'); assert.strictEqual(q.erros[0].codigo, 'CONTROLE_LINHA_AUSENTE');
});

t('valor digitado à mão no Controle: AVISO de sobrescrita; período com erro de digitação é reconhecido (aviso)', () => {
  C.g[5][8] = 777;                                                      // alguém digitou na linha VIVO (G = "2026010")
  ctx.gx = [grupo('202610|STFC|STFC|TELEFONICA_FIXA|EMISSAO', 'EMISSAO', 'STFC', 'STFC', 'TELEFONICA_FIXA', 5000)];
  const p = run('Controle_planejar(gx, [])');
  assert.strictEqual(p.erros.length, 0);
  assert.ok(p.avisos.some(a => /^CONTROLE_SOBRESCREVE:I6/.test(a.id)));
  assert.ok(p.avisos.some(a => /^CONTROLE_PERIODO_DIGITADO/.test(a.id)));
  assert.strictEqual(p.operacoes[0].acao, 'SOBRESCREVER'); assert.strictEqual(C.g[5][8], 777);
  C.g[5][8] = '';
});

t('reaprovação de valor diferente: v2, v1 SUBSTITUIDO; Controle muda de 1906,72 para 2000,00 sem aviso', () => {
  ctx.gs2 = [grupo(K_CLARO, 'EMISSAO', 'STFC', 'STFC', 'CLARO_FIXA', 200000)];
  ctx.at = ativos();
  const plano = run('Controle_planejar(gs2, at)');
  assert.strictEqual(plano.avisos.length, 0); assert.strictEqual(plano.operacoes[0].acao, 'ESCREVER');
  const l = run('Persist_gravarLote("L2", gs2, ["h2"], ["b.csv"], "detraf-csv", "u@x")');
  assert.strictEqual(l.versaoPorChave[K_CLARO], 2); assert.strictEqual(l.loteAnteriorPorChave[K_CLARO], 'L1');
  ctx.versoes = l.versaoPorChave; ctx.ant = l.loteAnteriorPorChave;
  run('Persist_gravarDetalhe("202610", gs2, "L2", versoes, ant)');
  ctx.p2 = plano; run('Controle_aplicar(p2)');
  assert.strictEqual(C.g[3][8], 2000);
  const lanc = sistema.getSheetByName('Lancamentos');
  assert.deepStrictEqual([lanc.g[1][3], lanc.g[2][3], lanc.g[3][3]], ['SUBSTITUIDO', 'ATIVO', 'ATIVO']);
});

t('estorno do L2: a v1 (L1) volta a valer em Lancamentos, detalhe e Controle (1906,72); L2 fica ESTORNADO', () => {
  const r = run('Persist_estornarLote("L2", "carga aprovada por engano")');
  assert.strictEqual(r.n, 1); assert.strictEqual(r.linhasDetalhe, 1); assert.strictEqual(r.linhasReativadas, 1);
  assert.strictEqual(r.reativadas.length, 1); assert.ok(/Versão 1 \(lote L1\) reativada/.test(r.reativadas[0]), r.reativadas[0]);
  assert.strictEqual(C.g[3][8], 1906.72);                               // Controle volta ao valor da v1
  const lanc = sistema.getSheetByName('Lancamentos');
  assert.deepStrictEqual([lanc.g[1][3], lanc.g[2][3], lanc.g[3][3]], ['ATIVO', 'ATIVO', 'ESTORNADO']);
  assert.ok(/Reativado pelo estorno do lote L2/.test(lanc.g[1][19]));
  assert.strictEqual(lanc.g[3][19], 'carga aprovada por engano');
  const det = sistema.getSheetByName('202610');
  const st = det.g.slice(1).filter(l => l[0] !== '').map(l => l[17] + ':' + l[19]);
  assert.ok(st.includes('L2:ESTORNADO') && st.filter(x => x === 'L1:ATIVO').length === 2, st.join(','));
  assert.strictEqual(run('Persist_estornarLote("L2", "de novo")').n, 0);
});

t('estorno sem versão anterior: nada é reativado e o Controle zera', () => {
  ctx.gs9 = [grupo('202610|STFC|SMP|TIM_SA|EMISSAO', 'EMISSAO', 'STFC', 'SMP', 'TIM_SA', 5000)];
  ctx.at9 = ativos(); ctx.p9 = run('Controle_planejar(gs9, at9)');
  const l = run('Persist_gravarLote("L9X", gs9, ["h9"], ["z.csv"], "detraf-csv", "u@x")');
  run('Persist_gravarDetalhe("202610", gs9, "L9X", { "202610|STFC|SMP|TIM_SA|EMISSAO": 1 }, {})');
  run('Controle_aplicar(p9)'); assert.strictEqual(C.g[4][8], 50);
  const r = run('Persist_estornarLote("L9X", "teste sem anterior")');
  assert.strictEqual(r.reativadas.length, 0); assert.strictEqual(C.g[4][8], 0);
});

t('estorno do L1 (TIM): Devedor fica com bloco vazio (1 linha em branco), SUM não aponta para o total', () => {
  const r = run('Persist_estornarLote("L1", "teste")');
  assert.ok(r.devedor.some(x => /TIM SA - BRISANET STFC.*0 linha/.test(x)), r.devedor.join('|'));
  assert.strictEqual(D.g[3][0], ''); assert.strictEqual(D.f[4][8], '=SUM(I4:I4)');
});

t('estorno não mexe no Controle se alguém alterou o valor depois da carga', () => {
  ctx.gs3 = [grupo(K_TIM, 'RECEBIMENTO', 'STFC', 'SMP', 'TIM_SA', 10000)];
  ctx.at3 = ativos(); const plano = run('Controle_planejar(gs3, at3)');
  const l = run('Persist_gravarLote("L3", gs3, ["h3"], ["c.csv"], "detraf-csv", "u@x")');
  ctx.p3 = plano; run('Controle_aplicar(p3)'); assert.strictEqual(C.g[4][9], -100);
  C.g[4][9] = -999;                                                    // usuário mexeu no J do TIM
  const r = run('Persist_estornarLote("L3", "teste")');
  assert.strictEqual(C.g[4][9], -999); assert.ok(r.controle.some(x => /mudou depois da carga/.test(x)), r.controle.join('|'));
});

t('Devedor: bloco inexistente é criado no fim da aba; aba do mês inexistente é criada', () => {
  const itens = [{ periodo: '202610', tipoBrisa: 'SMP', tipoParceiro: 'SMP', holding: 'OI_SA', direcao: 'RECEBIMENTO' }];
  ctx.itensOi = itens;
  const det = sistema.getSheetByName('202610'); const n = det.getLastRow();
  det.g[n] = ['9', 'X1', '202610', '202609', 'P', '0', 'LENV', 'N', '3', '2,5', '0,01', '1,5', '0,1', '0,2', '1,8', '81', 'OI SMP - brisanet SMP', 'L9', 1, 'ATIVO', 'a.csv'];
  const ld = run('Devedor_republicar(itensOi)');
  assert.ok(ld.some(x => /bloco NOVO "OI SMP - BRISANET SMP"/.test(x)), ld.join('|'));
  const i = D.g.findIndex(l => l[0] === 'OI SMP - BRISANET SMP');
  assert.ok(i > 0); assert.strictEqual(D.g[i + 2][14], 1.8); assert.strictEqual(D.g[i + 3][6], 'BRISANET SMP - OI SMP');
  run('Devedor_republicar([{ periodo: "202611", tipoBrisa: "SMP", tipoParceiro: "SMP", holding: "OI_SA", direcao: "RECEBIMENTO" }])');
  assert.ok(devedor.getSheetByName('202611'));
});

t('Devedor: títulos digitados à mão são reconhecidos (variações de espaço, SA, SMS)', () => {
  const p = x => run('JSON.stringify(Devedor_parseTitulo(' + JSON.stringify(x) + '))');
  assert.strictEqual(p(' OI STFC - BRISANET STFC '), '{"op":"OI","tp":"STFC","tb":"STFC"}');
  assert.strictEqual(p('TIM SA - SMS - BRISANET SMP'), '{"op":"TIM","tp":"SMS","tb":"SMP"}');
  assert.strictEqual(p('TIM SA - BRISANET SMP '), '{"op":"TIM","tp":"","tb":"SMP"}');
  assert.strictEqual(p('CLARO SMP -  BRISANET SMP'), '{"op":"CLARO","tp":"SMP","tb":"SMP"}');
  assert.strictEqual(p('EOT Credora'), 'null');
});

// ---- Bill & Keep (K/L) — dados sintéticos
const regBK = (cred, dev, min, tarifa) => ({ colunas: [cred, dev, '202610', '202609', 'P', '00', 'LENV', 'N', '1', String(min), String(tarifa), '0', '0', '0', '0', '85'],
  eotBilhetagem: cred, eotRelacionada: dev, chamadas: 1, minutos: min, valorCentavos: 100, arquivo: 'bk.csv',
  detalhe: { periodoTrafego: '202609', poi: 'P', descritor: 'LENV', tarifa: tarifa, liquido: 1, piscofins: 0, icms: 0, cn: '85' } });
const K_VB = '202610|SMP|SMP|TELEFONICA_MOVEL|EMISSAO', K_VO = '202610|SMP|SMP|TELEFONICA_MOVEL|RECEBIMENTO';
const grupoBK = (chave, dir, regs) => ({ chave, periodo: '202610', tipoBrisa: 'SMP', tipoParceiro: 'SMP', holding: 'TELEFONICA_MOVEL', direcao: dir,
  totalCentavos: 100 * regs.length, chamadas: regs.length, minutos: 1, linhas: regs.length, registros: regs });
const calcularBK = () => run('(function () { var b = BK_blocos("VIVO"), d = Persist_linhasDetalheBK("202610", [b.brisa, b.op]);' +
  ' return BK_calcular(d[b.brisa], d[b.op], Config_regrasBK().VIVO, Persist_paramsBK()); })()');
const aprovarBK = (lote, grupos) => {
  ctx.gbk = grupos; ctx.atbk = ativos();
  const l = run('Persist_gravarLote("' + lote + '", gbk, ["h' + lote + '"], ["' + lote + '.csv"], "detraf-csv", "u@x")');
  ctx.vbk = l.versaoPorChave; ctx.abk = l.loteAnteriorPorChave;
  run('Persist_gravarDetalhe("202610", gbk, "' + lote + '", vbk, abk)');
  ctx.calcbk = calcularBK();
  ctx.pbk = run('(function () { var p = Controle_planejar(gbk, atbk), q = Controle_planejarBK(p.dados, [{ periodo: "202610", operadora: "VIVO", status: "CALCULADO", calc: calcbk }], Persist_bkAtivos());' +
    ' p.operacoes = p.operacoes.concat(q.operacoes); p.erros = p.erros.concat(q.erros); p.avisos = p.avisos.concat(q.avisos); return p; })()');
  run('Controle_aplicar(pbk, "07/12/2026")');
  run('Persist_garantirAbaIcms(); Persist_gravarBK("202610", "VIVO", calcbk, "' + lote + '", "")');
  return ctx.pbk;
};
linhaC(6, 'SMP', 'VIVO', 'SMP');

t('B&K: linha SMP→SMP ausente no Controle vira ERRO', () => {
  ctx.bkx = [{ periodo: '202611', operadora: 'VIVO', status: 'CALCULADO', calc: { k: 1, l: -1 } }];
  const p = run('Controle_planejarBK(Controle_ler(), bkx, {})');
  assert.strictEqual(p.erros[0].codigo, 'CONTROLE_LINHA_BK_AUSENTE'); assert.strictEqual(p.operacoes.length, 0);
});

t('B&K: com os dois lados aprovados, K/L vão para o Controle e o registro fica ATIVO; aba ICMS_BK é criada', () => {
  // lado brisanet (EMISSAO) e lado VIVO (RECEBIMENTO) no mesmo lote, como quando os dois DETRAFs sobem juntos
  aprovarBK('LB1', [grupoBK(K_VB, 'EMISSAO', [regBK('001', 'V01', 100, 0.01), regBK('001', 'V02', 10, 0.02)]),
                    grupoBK(K_VO, 'RECEBIMENTO', [regBK('V01', '001', 40, 0.01), regBK('V02', '001', 50, 0.02)])]);
  // par 001×V01: 0,30/0,9635 = 0,31 (K); par 001×V02: −0,40/0,9635 = −0,42 (L)
  assert.strictEqual(ctx.calcbk.k, 0.31); assert.strictEqual(ctx.calcbk.l, -0.42);
  assert.strictEqual(C.g[6][10], 0.31); assert.strictEqual(C.g[6][11], -0.42);
  assert.strictEqual(C.g[6][5], '07/12/2026');
  const bk = sistema.getSheetByName('BillKeep');
  assert.deepStrictEqual([bk.g[1][0], bk.g[1][1], bk.g[1][2], bk.g[1][3], bk.g[1][7]], ['202610', 'VIVO', 0.31, -0.42, 'ATIVO']);
  assert.ok(sistema.getSheetByName('ICMS_BK').g.length > 5);
});

t('B&K: K digitado à mão vira AVISO de sobrescrita; recálculo igual não gera aviso', () => {
  ctx.bk1 = [{ periodo: '202610', operadora: 'VIVO', status: 'CALCULADO', calc: { k: 0.31, l: -0.42 } }];
  let p = run('Controle_planejarBK(Controle_ler(), bk1, Persist_bkAtivos())');
  assert.strictEqual(p.avisos.length, 0); assert.ok(p.operacoes.every(o => o.acao === 'IGUAL'));
  C.g[6][10] = 50;
  p = run('Controle_planejarBK(Controle_ler(), bk1, Persist_bkAtivos())');
  assert.ok(p.avisos.some(a => /^CONTROLE_SOBRESCREVE:K7/.test(a.id)), JSON.stringify(p.avisos));
  C.g[6][10] = 0.31;
});

t('B&K: estorno do lote com os dois lados → registro ESTORNADO e K/L voltam a zero', () => {
  const r = run('Persist_estornarLote("LB1", "teste B&K")');
  assert.ok(r.controle.some(x => /B&K VIVO 202610: sem os dois lados/.test(x)), r.controle.join('|'));
  assert.strictEqual(C.g[6][10], 0); assert.strictEqual(C.g[6][11], 0);
  const bk = sistema.getSheetByName('BillKeep');
  assert.strictEqual(bk.g[1][7], 'ESTORNADO');
});

t('B&K: estorno de uma 2ª versão recalcula pela versão que volta a valer', () => {
  aprovarBK('LB2', [grupoBK(K_VB, 'EMISSAO', [regBK('001', 'V01', 100, 0.01)]), grupoBK(K_VO, 'RECEBIMENTO', [regBK('V01', '001', 40, 0.01)])]);
  assert.strictEqual(C.g[6][10], 0.31); assert.strictEqual(C.g[6][11], 0);
  aprovarBK('LB3', [grupoBK(K_VO, 'RECEBIMENTO', [regBK('V01', '001', 80, 0.01)])]);     // VIVO reenviou: I = (100−80)/2 = 10
  assert.strictEqual(C.g[6][10], 0.1);                                  // 0,10/0,9635 = 0,1038 → 0,10
  const r = run('Persist_estornarLote("LB3", "reenvio errado")');
  assert.ok(r.controle.some(x => /B&K VIVO 202610 recalculado: K 0\.31/.test(x)), r.controle.join('|'));
  assert.strictEqual(C.g[6][10], 0.31);
  const st = sistema.getSheetByName('BillKeep').g.slice(1).filter(l => l[0] !== '').map(l => l[5] + ':' + l[7]);
  assert.deepStrictEqual(st, ['LB1:ESTORNADO', 'LB2:SUBSTITUIDO', 'LB3:ESTORNADO', 'ESTORNO:LB3:ATIVO']);
});

t('Drive: original guardado com o nome original; mesmo arquivo não duplica; nome igual e conteúdo diferente ganha (2); Consulta acha os dois', () => {
  class Arq { constructor(n, d) { this.n = n; this.d = ''; } getName() { return this.n; } getUrl() { return 'url:' + this.n; } getDescription() { return this.d; } setDescription(d) { this.d = d; return this; } }
  const iter = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  class Pasta { constructor(n) { this.n = n; this.p = []; this.a = []; } getName() { return this.n; }
    getFoldersByName(n) { return iter(this.p.filter(x => x.n === n)); } getFolders() { return iter(this.p); }
    createFolder(n) { const f = new Pasta(n); this.p.push(f); return f; }
    getFilesByName(n) { return iter(this.a.filter(x => x.n === n)); } getFiles() { return iter(this.a); }
    createFile(b) { const f = new Arq(b.nome); this.a.push(f); return f; } }
  const raiz = new Pasta('Originais'); const velha = raiz.createFolder('202609').createFile({ nome: 'abcdef12_antigo.csv' });
  props.ID_PASTA_ORIGINAIS = 'o';
  ctx.DriveApp = { getFolderById: () => raiz };
  ctx.Utilities.base64Decode = x => x; ctx.Utilities.newBlob = (d, m, nome) => ({ nome });
  const up = h => ({ nome: 'DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1.csv', hash: h, base64: 'x', provedor: 'CLARO', subpasta: 'Detraf Credor' });
  ctx.u1 = up('a'.repeat(64)); ctx.u2 = up('b'.repeat(64));
  assert.strictEqual(run('Persist_guardarOriginal("202611", u1)'), 'url:DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1.csv');
  run('Persist_guardarOriginal("202611", u1)');
  assert.strictEqual(run('Persist_guardarOriginal("202611", u2)'), 'url:DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1 (2).csv');
  const mes = raiz.p.find(x => x.n === 'CLARO').p.find(x => x.n === 'Detraf Credor').p[0];
  assert.strictEqual(mes.n, '202611');
  assert.strictEqual(mes.a.length, 2); assert.strictEqual(mes.a[0].d, 'sha256:' + 'a'.repeat(64));
  // padrão GFX (v0.9.2): nome vem de nomeDrive; mesmo hash com outro carimbo não duplica
  ctx.u3 = Object.assign(up('c'.repeat(64)), { nomeDrive: 'CLARO_FIXA_202611_C_ITX_20261209140000.csv' });
  assert.strictEqual(run('Persist_guardarOriginal("202611", u3)'), 'url:CLARO_FIXA_202611_C_ITX_20261209140000.csv');
  ctx.u4 = Object.assign(up('c'.repeat(64)), { nomeDrive: 'CLARO_FIXA_202611_C_ITX_20261209150000.csv' });
  assert.strictEqual(run('Persist_guardarOriginal("202611", u4)'), 'url:CLARO_FIXA_202611_C_ITX_20261209140000.csv');
  assert.strictEqual(mes.a.length, 3);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Relatorios.gs'), 'utf8'), ctx, { filename: 'Relatorios.gs' });
  const l = run('Rel_linksOriginais("202611", "' + 'b'.repeat(64) + ',' + 'a'.repeat(64) + '")');
  assert.deepStrictEqual(Array.from(l).map(x => x.nome).sort(), ['DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1 (2).csv', 'DETRAF_FINAL_202611_BRISANET_CLARO FIXA_ITX_C_1.csv']);
  assert.deepStrictEqual(Array.from(run('Rel_linksOriginais("202609", "abcdef12' + '0'.repeat(56) + '")')).map(x => x.nome), ['antigo.csv']);
  assert.ok(velha);
});

// ---- Contestação e Encontro de Contas (dados sintéticos)
t('Encontro de contas: Q, R por grupo (CLARO separado), S e T iguais às fórmulas', () => {
  const lin = (op, tb, tp, e, i, j, k, l, m, n, o, p) => { const r = Array(20).fill(''); Object.assign(r, { 0: 'BRISANET', 1: tb, 2: op, 3: tp, 4: e, 6: 202612, 7: 'DEZEMBRO', 8: i, 9: j, 10: k, 11: l, 12: m, 13: n, 14: o, 15: p }); return r; };
  ctx.ecv = [lin('CLARO', 'STFC', 'STFC', '-', 100, -50, 0, 0, 0, 'Não', 0, 'Não'), lin('CLARO', 'SMP', 'STFC', '-', 10, -20, 0, 0, 5, 'Sim', -3, 'Não'),
             lin('CLARO', 'STFC', 'SMP', '-', 7, 0, 0, 0, 0, 'Não', 0, 'Não'), lin('CLARO', 'SMP', 'SMP', 'B&K', 999, -999, 30, -10, 0, 'Não', -4, 'sim'),
             lin('OI', 'STFC', 'STFC', '-', 0, 0, 0, 0, 0, 'Não', 0, 'Não'), lin('OI', 'SMP', 'STFC', '-', 0, -8, 0, 0, 0, 'Não', 0, 'Não')];
  const m = run('EC_mes(EC_porPeriodo(ecv, 3)["202612"], JSON.parse(Config_obter("EC_GRUPOS")))');
  const q = Array.from(m.linhas).map(x => x.q);
  assert.deepStrictEqual(q, [50, -5, 7, 16, 0, -8]);                 // B&K: K+L (ignora I/J) + O com retenção "sim" (sem diferença de maiúsculas)
  const r = Array.from(m.linhas).map(x => x.r);
  assert.deepStrictEqual(r, [45, null, 7, 16, -8, null]);            // CLARO [STFC×STFC+SMP×STFC] [STFC×SMP] [SMP×SMP]; OI inteira
  assert.deepStrictEqual(Array.from(m.linhas).map(x => x.s), ['ENVIADO E RECEBIDO', 'ENVIADO E RECEBIDO', 'ENVIADO', 'ENVIADO E RECEBIDO', 'PENDENTE', 'RECEBIDO']);
  assert.deepStrictEqual(Array.from(m.linhas).map(x => x.t), ['NÃO POSSUI', 'NÃO POSSUI', 'NÃO POSSUI', 'ENVIADO E RECEBIDO', 'NÃO POSSUI', 'NÃO POSSUI']);
  assert.strictEqual(m.totais.q, 60);
});

t('Contestação: agregação por linha (com retenção manda; sem retenção só se não houver nenhuma com; cancelada não conta)', () => {
  const a = (lista, lado) => run('Contest_agregar(' + JSON.stringify(lista) + ', "' + lado + '")');
  let r = a([{ valor: 10, retencao: 'Sim', situacao: 'EM ESPERA' }, { valor: 4, retencao: 'Não', situacao: 'VÁLIDA' }], 'BRISANET');
  assert.strictEqual(r.valor, 10); assert.strictEqual(r.retencao, 'Sim'); assert.strictEqual(r.semRetencaoFora.length, 1);
  r = a([{ valor: 10, retencao: 'Não', situacao: 'EM ESPERA' }, { valor: 4, retencao: 'Não', situacao: 'EM ESPERA' }], 'RELACIONADA');
  assert.strictEqual(r.valor, -14); assert.strictEqual(r.retencao, 'Não');
  r = a([{ valor: 10, retencao: 'Sim', situacao: 'CANCELADA' }], 'BRISANET');
  assert.strictEqual(r.valor, 0); assert.strictEqual(r.retencao, 'Não'); assert.strictEqual(r.n, 0);
});

const B = new Aba('BAs de Contestação', 3, 13); controle.abas.push(B);
B.g[0][0] = 'BAs DE CONTESTAÇÃO'; B.g[1] = ['DATA DE INICIO', 'PROTOCOLO', 'OPERADORA', 'TIPO', 'PERÍODO', 'VALOR CONTESTADO', 'Retenção', 'CDR SOLICITADO', 'CDR RECEBIDO', ' CDR', 'CONTESTAÇÃO', 'DATA FINAL', 'OBS'];
B.g[2] = ['09/08/2022', 'CT-ANTIGO', 'OI', 'STFC', '07/2022', 100, 'COM RETENÇÃO', 'SIM', 'SIM', 'NÃO', 'VÁLIDA', '', ''];
const ct = (o) => Object.assign({ lado: 'BRISANET', protocolo: 'CT/BRISANET/0001/2026', dataInicio: '08/12/2026', operadora: 'CLARO', tipoBrisa: 'STFC', tipoParceiro: 'STFC',
  periodo: '202610', valor: 1995.79, retencao: 'Sim', situacao: 'EM ESPERA' }, o);
const conferir = (acao, dados) => run('Contest_planejar("' + acao + '", ' + JSON.stringify(dados) + ', Contest_lerControle(), Contest_ler(), Contest_lerBAs())');
const gravar = (acao, dados, aceitarTudo) => {
  ctx.pl = conferir(acao, dados);
  assert.strictEqual(ctx.pl.erros.length, 0, JSON.stringify(ctx.pl.erros));
  if (!aceitarTudo) assert.strictEqual(ctx.pl.avisos.length, 0, JSON.stringify(ctx.pl.avisos));
  return run('Contest_aplicar(pl, Contest_ler(), Contest_lerControle(), "u@x")');
};

t('Contestação brisanet com retenção: conferência não grava; gravação escreve M/N, registro ATIVO e linha nova na aba BAs', () => {
  const p = conferir('REGISTRAR', ct());
  assert.strictEqual(p.erros.length, 0); assert.strictEqual(C.g[3][12], '');                       // conferir não grava
  assert.deepStrictEqual(Array.from(p.celulas).map(c => c.rotulo.split(' ')[0] + ':' + c.acao), ['M4:ESCREVER', 'N4:ESCREVER']);
  assert.strictEqual(p.bas.acao, 'INCLUIR');
  const logs = gravar('REGISTRAR', ct());
  assert.strictEqual(C.g[3][12], 1995.79); assert.strictEqual(C.g[3][13], 'Sim');
  assert.deepStrictEqual(B.g[3].slice(0, 7), ['08/12/2026', 'CT/BRISANET/0001/2026', 'CLARO', 'STFC', '10/2026', 1995.79, 'COM RETENÇÃO']);
  assert.strictEqual(B.g[2][1], 'CT-ANTIGO');                                                    // linha digitada antes, intacta
  const reg = sistema.getSheetByName('Contestacoes'); assert.strictEqual(reg.g[1][2], 'ATIVO');
  assert.ok(logs.some(x => /BAs de Contestação: linha 4 incluída/.test(x)), logs.join('|'));
});

t('Contestação: protocolo repetido é ERRO; sem retenção na mesma linha vira AVISO e não muda M', () => {
  assert.strictEqual(conferir('REGISTRAR', ct()).erros[0].codigo, 'CONTEST_DUPLICADA');
  gravar('REGISTRAR', ct({ protocolo: 'CT/BRISANET/0002/2026', valor: 500, retencao: 'Não' }), true);
  assert.ok(ctx.pl.avisos.some(a => /^CONTEST_SEM_RET:CT\/BRISANET\/0002/.test(a.id)));
  assert.strictEqual(C.g[3][12], 1995.79); assert.strictEqual(B.g[4][6], 'SEM RETENÇÃO');
});

t('Contestação: cancelar a com retenção → M passa a somar as sem retenção e N vira "Não"; BAs marca CANCELADO; histórico preservado', () => {
  const id = sistema.getSheetByName('Contestacoes').g[1][0];
  assert.strictEqual(conferir('CANCELAR', { id }).erros[0].codigo, 'CONTEST_SEM_MOTIVO');
  gravar('CANCELAR', { id, motivo: 'operadora aceitou' });
  assert.strictEqual(C.g[3][12], 500); assert.strictEqual(C.g[3][13], 'Não');
  assert.strictEqual(B.g[3][10], 'CANCELADO');
  const st = sistema.getSheetByName('Contestacoes').g.slice(1).filter(l => l[0] !== '').map(l => l[3] + ':' + l[2] + ':' + l[15]);
  assert.deepStrictEqual(st, ['CT/BRISANET/0001/2026:SUBSTITUIDO:EM ESPERA', 'CT/BRISANET/0002/2026:ATIVO:EM ESPERA', 'CT/BRISANET/0001/2026:ATIVO:CANCELADA']);
});

t('Contestação da relacionada: O negativo e P; valor digitado à mão no Controle vira AVISO; não vai para a aba BAs', () => {
  C.g[4][14] = -77;                                                                           // TIM STFC→SMP, O digitado à mão
  const dados = ct({ lado: 'RELACIONADA', protocolo: 'TIM-123', operadora: 'TIM', tipoBrisa: 'STFC', tipoParceiro: 'SMP', valor: 300, retencao: 'Sim' });
  const p = conferir('REGISTRAR', dados);
  assert.ok(p.avisos.some(a => /^CONTROLE_SOBRESCREVE:O5/.test(a.id)), JSON.stringify(p.avisos)); assert.strictEqual(p.bas, null);
  gravar('REGISTRAR', dados, true);
  assert.strictEqual(C.g[4][14], -300); assert.strictEqual(C.g[4][15], 'Sim');
  assert.strictEqual(B.g.filter(l => l[1] === 'TIM-123').length, 0);
  assert.ok(Array.from(ctx.pl.encontro.depois).length > 0);
});

t('Contestação sem protocolo (tela nova): gera SIS-AAAAMM-NNNN e data de início; edição mantém protocolo, data e CDR', () => {
  const dados = ct({ protocolo: undefined, dataInicio: undefined, operadora: 'TIM', tipoBrisa: 'STFC', tipoParceiro: 'SMP', valor: 40, retencao: 'Não' });
  delete dados.protocolo; delete dados.dataInicio;
  const p1 = conferir('REGISTRAR', dados), p2 = conferir('REGISTRAR', dados);
  assert.strictEqual(p1.nova.protocolo, 'SIS-202610-0001'); assert.strictEqual(p2.nova.protocolo, p1.nova.protocolo);   // conferir e gravar geram o mesmo
  assert.ok(p1.nova.dataInicio);                                                    // data de hoje (Utilities é simulado no teste)
  gravar('REGISTRAR', dados, true);
  assert.strictEqual(B.g.filter(l => l[1] === 'SIS-202610-0001').length, 1);                  // vai para a aba BAs com o protocolo interno
  assert.strictEqual(conferir('REGISTRAR', dados).nova.protocolo, 'SIS-202610-0002');
  const reg = sistema.getSheetByName('Contestacoes').g.slice(1).filter(l => l[3] === 'SIS-202610-0001' && l[2] === 'ATIVO')[0];
  const pe = conferir('ATUALIZAR', { id: reg[0], lado: 'BRISANET', operadora: 'TIM', tipoBrisa: 'STFC', tipoParceiro: 'SMP', periodo: '202610', valor: 55, retencao: 'Não', situacao: 'VÁLIDA', obs: 'x' });
  assert.strictEqual(pe.erros.length, 0, JSON.stringify(pe.erros));
  assert.strictEqual(pe.nova.protocolo, 'SIS-202610-0001'); assert.strictEqual(pe.nova.dataInicio, reg[5]); assert.strictEqual(pe.nova.valor, 55);
});

t('mês novo: Controle_criarBloco copia o último mês (G/H novos, F e I:L vazios, M/O 0, N/P "Não"), é idempotente e o plano passa a achar as linhas', () => {
  const blocos = run('JSON.stringify(Controle_blocos(Controle_ler()))');
  const b10 = JSON.parse(blocos).filter(b => b.periodo === '202610')[0];
  assert.ok(b10 && b10.total === 0, blocos);                                         // linha 3 = total, linhas 4.. = operadoras
  const antes = C.g.length;
  for (let i = b10.ini; i <= b10.fim; i++) { C.dep[2 + i] = 1; C.g[2 + i][20] = 'TICKET-' + i; C.f[2 + i][21] = '=U' + (3 + i); }   // grupo nas operadoras; U digitado, V fórmula
  const log = run('Controle_criarBloco("202611")');
  assert.ok(/mês 202611 criado/.test(log), log);
  const nb = JSON.parse(run('JSON.stringify(Controle_blocos(Controle_ler()))')).filter(b => b.periodo === '202611')[0];
  const nOps = b10.fim - b10.ini + 1;
  assert.ok(nb && nb.total !== -1 && nb.fim - nb.ini + 1 === nOps, JSON.stringify(nb));
  assert.strictEqual(C.g.length, antes + nOps + 1);
  const l = C.g[2 + nb.ini];
  assert.strictEqual(l[6], 202611); assert.strictEqual(l[7], 'NOVEMBRO'); assert.strictEqual(l[5], ''); assert.strictEqual(l[8], ''); assert.strictEqual(l[9], '');
  assert.deepStrictEqual(l.slice(12, 16), [0, 'Não', 0, 'Não']);
  assert.strictEqual(l[20], ''); assert.ok(C.f[2 + nb.ini][21].startsWith('='));                      // U em branco, V mantém a fórmula
  assert.strictEqual(C.dep[2 + nb.total], 0, 'linha do mês fora do grupo');                         // separa do grupo de cima
  for (let i = nb.ini; i <= nb.fim; i++) assert.strictEqual(C.dep[2 + i], 1, 'operadora no grupo do mês');
  for (let i = b10.ini; i <= b10.fim; i++) assert.strictEqual(C.g[2 + i][20], 'TICKET-' + i);         // mês anterior intacto
  assert.ok(/já existe/.test(run('Controle_criarBloco("202611")'))); assert.strictEqual(C.g.length, antes + nOps + 1);   // idempotente
  ctx.gx = [grupo('202611|STFC|STFC|CLARO_FIXA|EMISSAO', 'EMISSAO', 'STFC', 'STFC', 'CLARO_FIXA', 100)]; ctx.gx[0].periodo = '202611';
  const p = run('Controle_planejar(gx, [])');
  assert.strictEqual(p.criarBlocos.length, 0); assert.strictEqual(p.operacoes.length, 1); assert.strictEqual(p.operacoes[0].acao, 'ESCREVER');
});

t('mês novo: Devedor_garantirAba copia a aba do mês anterior e esvazia os blocos; idempotente', () => {
  assert.strictEqual(run('Devedor_abaModelo(["Modelo", "202609", "Roaming 202610", "202610", "202612"], "202611")'), '202610');
  const g = run('Devedor_garantirAba(Devedor_planilha(), "202612")');
  assert.ok(/copiando a aba 202611/.test(g.log), g.log);                     // 202611 foi criada antes (aprovação) copiando a 202610
  const N = devedor.getSheetByName('202612');
  const bl = JSON.parse(run('JSON.stringify(Devedor_blocos(Devedor_planilha().getSheetByName("202612").getRange(1, 1, Devedor_planilha().getSheetByName("202612").getLastRow(), 16).getValues()))'));
  assert.ok(bl.length >= 1);
  bl.forEach(b => { assert.strictEqual(b.total, b.ini); assert.strictEqual(N.g[b.total - 1][8], 0); });   // sem dados, total zerado
  // 1ª gravação no mês novo: o bloco ganha as linhas e o total volta a ser SUM, sem linha sobrando.
  const b0 = bl[0]; run('Devedor_escreverBloco(Devedor_planilha().getSheetByName("202612"), ' + JSON.stringify(b0) + ', [Array(16).fill(1), Array(16).fill(2)], null)');
  assert.strictEqual(N.g[b0.ini - 1][0], 1); assert.strictEqual(N.g[b0.ini][0], 2); assert.ok(/^=SUM\(I/.test(N.f[b0.ini + 1][8]), N.f[b0.ini + 1][8]);
  assert.strictEqual(run('Devedor_garantirAba(Devedor_planilha(), "202612")').log, null);
});

// ---- B&K do mês com o lado brisanet vindo do CSV da busca da coluna I (Drive)
t('B&K 202611: lado VIVO aprovado + CSV brisanet no Drive → calcula, avisa se a coluna I não bate, grava K/L, idempotente; estorno usa o Drive', () => {
  ['CtTotal.gs', 'Parsers.gs', 'Entrada.gs', 'Automacao.gs', 'BkMensal.gs', 'Api.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f }));
  ctx.mapaBK = { 'J71': { operadora: 'BRISANET', uf: 'CE', tipo: 'SMP', mapeada: true }, '454': { operadora: 'VIVO', uf: 'CE', tipo: 'SMP', mapeada: true } };
  run('Eot_carregarMapa = function () { return mapaBK; }');
  ctx.Utilities.computeDigest = (alg, bytes) => Array.from(require('crypto').createHash('sha256').update(Buffer.from(bytes)).digest()).map(b => b > 127 ? b - 256 : b);
  ctx.Utilities.DigestAlgorithm = { SHA_256: 1 };
  const lBK = (b, r, min, valor) => [b, r, '202611', '202610', 'P', '00', 'LENV', 'N', '1', min, '0,01', '0', '0', '0', valor, '85'].join(';');
  const texto = [lBK('J71', '454', '100,0', '1,00'), lBK('J71', '454', '20,0', '0,20')].join('\n');
  const arq = (nome, txt) => ({ getName: () => nome, isTrashed: () => false, getBlob: () => ({ getBytes: () => Array.from(Buffer.from(txt)), getDataAsString: () => txt }) });
  const it = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const arquivos = [arq('DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1.CSV', texto), arq('DETRAF_BRISANET_MOVEL_SME_VIVO_202610_1.CSV', texto), arq('DETRAF_BRISANET_MOVEL_SME_TIM_202611_1.CSV', texto)];
  props.AUTO_PASTA_CSV = 'csv';
  ctx.DriveApp = { getFolderById: () => ({ getFiles: () => it(arquivos) }) };

  // Sem o lado da VIVO no sistema: pendente, mesmo com o CSV da brisanet no Drive.
  let b = run('BKM_calcular("202611", ["VIVO"], null)')[0];
  assert.strictEqual(b.status, 'PENDENTE'); assert.ok(/DETRAF da VIVO/.test(b.falta), b.falta);
  assert.strictEqual(b.origem.brisa, 'CSV no Drive: DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1.CSV');

  // Lado da VIVO aprovado pela conferência (só RECEBIMENTO).
  const K = '202611|SMP|SMP|TELEFONICA_MOVEL|RECEBIMENTO';
  ctx.gv = [{ chave: K, periodo: '202611', tipoBrisa: 'SMP', tipoParceiro: 'SMP', holding: 'TELEFONICA_MOVEL', direcao: 'RECEBIMENTO', totalCentavos: 100, chamadas: 1, minutos: 40, linhas: 1,
    registros: [Object.assign(regBK('454', 'J71', 40, 0.01), {})] }];
  ctx.gv[0].registros[0].colunas[2] = '202611';
  const l = run('Persist_gravarLote("LV11", gv, ["hv"], ["vivo.csv"], "detraf-csv", "u@x")'); ctx.vv = l.versaoPorChave; ctx.av = l.loteAnteriorPorChave;
  run('Persist_gravarDetalhe("202611", gv, "LV11", vv, av)');

  b = run('BKM_calcular("202611", ["VIVO"], null)')[0];
  assert.strictEqual(b.status, 'CALCULADO'); assert.strictEqual(b.totalArquivoBrisa, 1.2); assert.strictEqual(b.arquivosBrisa.length, 1);
  assert.strictEqual(b.arquivosBrisa[0].hash.length, 64);
  // I = (120 − 40)/2 = 40 min × 0,01 = 0,40 → /0,9635 = 0,4152 → 0,42 (VIVO arredonda por linha)
  assert.strictEqual(b.calc.k, 0.42); assert.strictEqual(b.calc.l, 0);
  // Mesmo valor que a conferência daria com o arquivo da brisanet no lote (Persist_linhaBK sobre os registros).
  ctx.regsB = run('Parsers_ler({ nome: "DETRAF_BRISANET_MOVEL_SME_VIVO_202611_1.CSV", texto: ' + JSON.stringify(texto) + ', hash: "x" }).registros');
  const viaLote = run('BK_calcular(regsB.map(function (r) { return Persist_linhaBK(r.eotBilhetagem, r.eotRelacionada, r.detalhe.cn, r.detalhe.tarifa, r.minutos); }),' +
    ' Persist_linhasDetalheBK("202611", [BK_blocos("VIVO").op])[BK_blocos("VIVO").op], Config_regrasBK().VIVO, Persist_paramsBK())');
  assert.strictEqual(viaLote.k, b.calc.k); assert.strictEqual(viaLote.l, b.calc.l);

  // Coluna I em branco → aviso; com o valor do arquivo → sem aviso.
  ctx.bkm = [b];
  const linhaVivo = run('Controle_acharLinha(Controle_ler(), Controle_itemBK("202611", "VIVO")).idx');
  assert.ok(linhaVivo >= 0);
  let p = run('BKM_plano(bkm)').porOp.VIVO;
  assert.ok(p.avisos.some(a => /^BK_COLUNA_I:VIVO/.test(a.id)), JSON.stringify(p.avisos));
  C.g[2 + linhaVivo][8] = 1.2;
  p = run('BKM_plano(bkm)').porOp.VIVO;
  assert.strictEqual(p.avisos.length, 0, JSON.stringify(p.avisos)); assert.strictEqual(p.erros.length, 0);

  // Valor diferente da prévia: não grava.
  let r = run('Api_bkGravarEscolhas("202611", [{ operadora: "VIVO", k: 9, l: 0 }], [], null, "BK-T0")');
  assert.strictEqual(r.gravadas.length, 0); assert.ok(/mudou desde a prévia/.test(r.puladas[0]));
  // Grava: K/L no Controle e registro ATIVO com a origem.
  r = run('Api_bkGravarEscolhas("202611", [{ operadora: "VIVO", k: 0.42, l: 0 }], [], null, "BK-T1")');
  assert.strictEqual(r.gravadas.length, 1, JSON.stringify(r));
  assert.strictEqual(C.g[2 + linhaVivo][10], 0.42); assert.strictEqual(Number(C.g[2 + linhaVivo][11]), 0);
  const bkAba = sistema.getSheetByName('BillKeep'), ult = () => bkAba.g.filter(x => x[0] === '202611');
  assert.strictEqual(ult().length, 1); assert.strictEqual(ult()[0][7], 'ATIVO'); assert.ok(/CSV no Drive/.test(ult()[0][9]), ult()[0][9]);
  // De novo: igual, não cria registro.
  r = run('Api_bkGravarEscolhas("202611", [{ operadora: "VIVO", k: 0.42, l: 0 }], [], null, "BK-T2")');
  assert.ok(r.logs.some(x => /igual ao já registrado/.test(x)), r.logs.join('|')); assert.strictEqual(ult().length, 1);

  // Conferência da VIVO (só RECEBIMENTO no lote): agora calcula com o CSV do Drive.
  ctx.agv = { grupos: ctx.gv };
  const c = run('Api_calcularBK(agv, "202611")')[0];
  assert.strictEqual(c.status, 'CALCULADO'); assert.strictEqual(c.calc.k, 0.42); assert.ok(/^CSV no Drive/.test(c.origem.brisa));

  // Estorno do lote da VIVO: sem o lado da operadora, K/L voltam a zero.
  const e = run('Persist_estornarLote("LV11", "teste")');
  assert.ok(e.controle.some(x => /B&K VIVO 202611: sem os dois lados/.test(x)), e.controle.join('|'));
  assert.strictEqual(C.g[2 + linhaVivo][10], 0);
});

console.log('\n' + ok + ' testes de persistência passaram');

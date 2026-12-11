// ==============================================================================
// B&K DO MÊS — junta os dois lados SMP → SMP de cada operadora (VIVO, TIM, CLARO), monta o plano de
// K/L do Controle e grava depois da aprovação. Usado por:
//   - conferência (Api_calcularBK): lado que falta no sistema vem do CSV do Drive;
//   - busca da coluna I (Automacao.gs): prévia do B&K junto da prévia da coluna I;
//   - botão "Calcular B&K do mês" (api_bkPrevia / api_bkGravar);
//   - estorno (Persist_bkAposEstorno).
// De onde vem cada lado:
//   lado brisanet  : detalhe ATIVO do sistema → arquivos da busca da coluna I (em memória) →
//                    CSV já salvo na pasta da automação no Drive (AUTO_PASTA_CSV, mesma regra de nome da busca);
//   lado operadora : só o detalhe ATIVO (entra pela Nova conferência).
// Nada aqui grava, exceto BKM_gravar, que só é chamado depois do "Gravar" do usuário, dentro do lock.
// ==============================================================================

/** CSVs do lado brisanet SMP → SMP da operadora no Drive (pasta AUTO_PASTA_CSV). Só lê. */
function BKM_arquivosDrive(periodo, op) {
  var id = Config_obter('AUTO_PASTA_CSV');
  if (!id) return { arquivos: [], motivo: 'pasta da automação (AUTO_PASTA_CSV) não configurada' };
  var regra = Auto_regra('SMP', op, 'SMP');
  if (!regra) return { arquivos: [], motivo: 'sem regra de arquivo para ' + op + ' SMP → SMP' };
  var it = DriveApp.getFolderById(id).getFiles(), out = [];
  while (it.hasNext()) {
    var f = it.next(), nome = f.getName();
    if (f.isTrashed() || Auto_tipoArquivo(nome) !== 'CSV' || !Auto_testarMes(nome, periodo) || !Auto_validarArquivo(nome, regra, true)) continue;
    var b = f.getBlob();
    out.push({ nome: nome, texto: Auto_decodificar(b), hash: Entrada_hash(b.getBytes()) });
  }
  return { arquivos: out, motivo: out.length ? '' : 'nenhum CSV de ' + op + ' SMP → SMP de ' + periodo + ' na pasta da automação' };
}

/**
 * Lado brisanet que NÃO está no sistema: arquivos da busca (extras) ou, sem eles, o CSV do Drive.
 * cache: { mapa } (Anexo 5 lido uma vez). Devolve null se não achou nada utilizável.
 */
function BKM_ladoBrisaFora(periodo, op, extras, cache) {
  var fonte = extras && extras.length ? { arquivos: extras, rotulo: 'busca da coluna I' } : null;
  if (!fonte) { var dr = BKM_arquivosDrive(periodo, op); fonte = { arquivos: dr.arquivos, rotulo: 'CSV no Drive', motivo: dr.motivo }; }
  if (!fonte.arquivos.length) return { linhas: [], motivo: fonte.motivo || '' };
  cache = cache || {};
  if (!cache.mapa) cache.mapa = Eot_carregarMapa();
  var l = BK_ladoBrisaDeArquivos(fonte.arquivos, op, cache.mapa);
  l.rotulo = fonte.rotulo + ': ' + l.arquivos.map(function (a) { return a.nome; }).join(', ');
  l.motivo = l.linhas.length ? '' : (l.erros.join(' | ') || 'arquivos sem linhas SMP → SMP');
  return l;
}

/**
 * B&K de um período para as operadoras pedidas, sem gravar.
 * extrasPorOp (opcional): { OP: [{nome, texto}] } arquivos da busca da coluna I.
 * Devolve [{ periodo, operadora, status:'CALCULADO'|'PENDENTE', falta, calc, origem:{brisa,operadora},
 *            arquivosBrisa:[{nome,hash}], totalArquivoBrisa (reais|null) }].
 */
function BKM_calcular(periodo, ops, extrasPorOp) {
  var regras = Config_regrasBK(), titulos = [], cache = {};
  ops = (ops || []).filter(function (op) { return regras[op]; });
  ops.forEach(function (op) { var b = BK_blocos(op); titulos.push(b.brisa, b.op); });
  if (!ops.length) return [];
  var det = Persist_linhasDetalheBK(periodo, titulos), params = Persist_paramsBK();
  return ops.map(function (op) {
    var b = BK_blocos(op), brisa = det[b.brisa] || [], outro = det[b.op] || [];
    var r = { periodo: String(periodo), operadora: op, status: 'PENDENTE', falta: '', calc: null,
              origem: { brisa: 'já aprovado', operadora: 'já aprovado' }, arquivosBrisa: [], totalArquivoBrisa: null };
    if (!brisa.length) {
      var fora = BKM_ladoBrisaFora(periodo, op, (extrasPorOp || {})[op], cache);
      if (fora.linhas.length) {
        brisa = fora.linhas; r.origem.brisa = fora.rotulo; r.arquivosBrisa = fora.arquivos;
        r.totalArquivoBrisa = Modelo_centavosParaReais(fora.totalCentavos);
      } else r.motivoBrisa = fora.motivo;
    }
    if (!brisa.length) { r.falta = 'o DETRAF da brisanet (' + b.brisa + ')' + (r.motivoBrisa ? ' — ' + r.motivoBrisa : ''); return r; }
    if (!outro.length) { r.falta = 'o DETRAF da ' + op + ' (' + b.op + '), que entra pela Nova conferência'; return r; }
    r.status = 'CALCULADO';
    r.calc = BK_calcular(brisa, outro, regras[op], params);
    return r;
  });
}

/** Aviso quando o lado brisanet veio de arquivo e a soma dele não bate com a coluna I do Controle. */
function BKM_avisoColunaI(d, b) {
  if (b.totalArquivoBrisa === null || b.totalArquivoBrisa === undefined) return null;
  var a = Controle_acharLinha(d, Controle_itemBK(b.periodo, b.operadora));
  if (a.idx === -1) return null;
  var bruto = d.v[a.idx][CTRL_COL_I - 1], vI = bruto === '' || bruto === null ? null : Number(bruto);
  if (vI !== null && !isNaN(vI) && Math.abs(vI - b.totalArquivoBrisa) < 0.005) return null;
  return { id: 'BK_COLUNA_I:' + b.operadora + ':' + b.periodo, detalhe: null,
    mensagem: 'B&K ' + b.operadora + ': o lado brisanet veio de ' + b.origem.brisa + ' (total R$ ' + b.totalArquivoBrisa.toFixed(2) +
      '), mas a coluna I do Controle (' + Controle_a1(CTRL_PRIM + a.idx, CTRL_COL_I) + ') tem ' +
      (vI === null ? 'célula em branco' : isNaN(vI) ? '"' + bruto + '"' : 'R$ ' + vI.toFixed(2)) + '. Confira se é o arquivo certo.' };
}

/**
 * Plano de K/L por operadora (NÃO grava). Lê o Controle uma vez.
 * Devolve { dados, porOp: { OP: { operacoes, erros, avisos } } }.
 */
function BKM_plano(bks) {
  var d = Controle_ler(), ativos = Persist_bkAtivos(), porOp = {};
  (bks || []).forEach(function (b) {
    var p = { operacoes: [], erros: [], avisos: [] };
    if (b.status === 'CALCULADO') {
      p = Controle_planejarBK(d, [b], ativos, []);
      var av = BKM_avisoColunaI(d, b);
      if (av) p.avisos.push(av);
      if (b.calc.eotsSemAliquota.length) p.avisos.push({ id: 'BK_SEM_ALIQUOTA:' + b.operadora, detalhe: null,
        mensagem: 'B&K ' + b.operadora + ': EOT(s) ' + b.calc.eotsSemAliquota.join(', ') + ' sem alíquota de ICMS na aba ' + Config_obter('ABA_ICMS_BK') +
          '. O ICMS dessas linhas foi calculado com alíquota 0, como faz a planilha.' });
      if ((b.calc.lacsSemValor || []).length) p.avisos.push({ id: 'BK_SEM_VALOR:' + b.operadora, detalhe: null,
        mensagem: 'B&K ' + b.operadora + ': ' + b.calc.lacsSemValor.join(', ') + ' sem valor total nas linhas do DETRAF. Esses LACs ficaram com R$ 0,00; confira antes de aceitar.' });
    }
    porOp[b.operadora] = p;
  });
  return { dados: d, porOp: porOp };
}

/** Situação do K/L no Controle para a tela: valores atuais e se a gravação muda algo. */
function BKM_situacao(p) {
  var k = p.operacoes.filter(function (o) { return o.col === CTRL_COL_K; })[0], l = p.operacoes.filter(function (o) { return o.col === CTRL_COL_L; })[0];
  return { atualK: k ? k.atual : null, atualL: l ? l.atual : null, celulas: p.operacoes.map(function (o) { return o.rotulo.split(' ')[0]; }).join(', '),
           igual: p.operacoes.length > 0 && p.operacoes.every(function (o) { return o.acao === 'IGUAL'; }) };
}

/**
 * Grava (chamar dentro do lock, depois do "Gravar"): registro na aba BillKeep e K/L no Controle.
 * bks: só os escolhidos, todos CALCULADO e sem erro; plano: BKM_plano dos mesmos bks. Devolve linhas de log.
 * Mesmo K/L do registro ATIVO → não cria registro novo (idempotente).
 */
function BKM_gravar(bks, plano, loteId) {
  var logs = [], operacoes = [], ativos = Persist_bkAtivos();
  bks.forEach(function (b) {
    var ant = ativos[b.periodo + '|' + b.operadora];
    Persist_garantirAbaIcms();
    if (ant && Math.abs(ant.k - b.calc.k) < 0.005 && Math.abs(ant.l - b.calc.l) < 0.005) logs.push('B&K ' + b.operadora + ' ' + b.periodo + ': igual ao já registrado (aba ' + Config_obter('ABA_BK') + ' não mudou).');
    else {
      var obs = 'Lado brisanet: ' + b.origem.brisa + (b.arquivosBrisa.length ? ' [sha256 ' + b.arquivosBrisa.map(function (a) { return a.hash ? a.hash.substring(0, 12) : '-'; }).join(', ') + ']' : '') +
                ' · lado ' + b.operadora + ': ' + b.origem.operadora;
      Persist_gravarBK(b.periodo, b.operadora, b.calc, loteId, obs);
      logs.push('B&K ' + b.operadora + ' ' + b.periodo + ': K ' + b.calc.k.toFixed(2) + ' / L ' + b.calc.l.toFixed(2) + ' registrado.');
    }
    operacoes = operacoes.concat(plano.porOp[b.operadora].operacoes);
  });
  if (operacoes.length) logs = logs.concat(Controle_aplicar({ dados: plano.dados, operacoes: operacoes }));
  return logs;
}

/** B&K para a tela (Api_bkTela) + origem dos arquivos, situação no Controle, erros e avisos da operadora. */
function BKM_tela(b, p) {
  var t = Api_bkTela(b);
  t.periodo = b.periodo; t.origem = b.origem; t.arquivosBrisa = b.arquivosBrisa; t.totalArquivoBrisa = b.totalArquivoBrisa;
  if (p) { t.erros = p.erros; t.avisos = p.avisos; t.situacao = BKM_situacao(p); }
  return t;
}

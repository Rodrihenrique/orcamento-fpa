// ==============================================================================
// CAMADA DE INTERFACE (servidor) — entrada do Web App e funções chamadas pela tela.
// Fluxo: api_conferir (só lê e valida) → api_aprovar (grava) → api_estornar.
// Toda função devolve { ok:true, ... } ou { ok:false, erro:'mensagem clara' }.
// O servidor reprocessa tudo na aprovação: não confia no que a tela já calculou.
// ==============================================================================

function doGet() {
  var email = Session.getActiveUser().getEmail();
  if (!Config_usuarioAutorizado(email)) {
    return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Acesso não autorizado para ' +
      (email || 'este usuário') + '. Peça liberação ao responsável.</p>').setTitle('DETRAF');
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Execução DETRAF')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function Api_exigirAutorizado() {
  var faltando = Config_faltando();
  if (faltando.length) throw new Error('Configuração incompleta: ' + faltando.join(', ') + '. Rode configurarInicial().');
  var email = Session.getActiveUser().getEmail();
  if (!Config_usuarioAutorizado(email)) throw new Error('Usuário não autorizado: ' + email);
  return email;
}

/** Roda entrada + leitura + cálculo + validação. Não grava nada. */
function Api_analisar(payload) {
  var expandidos = (payload.arquivos || []).map(Entrada_expandir);
  var uploads = expandidos.map(function (e) { return e.upload; });
  var logicos = [];
  expandidos.forEach(function (e) { logicos = logicos.concat(e.logicos); });
  var leituras = logicos.map(Parsers_ler);

  var registros = [];
  leituras.forEach(function (l) { if (l.ok) registros = registros.concat(l.registros); });

  var agrupado = Calculo_agrupar(registros, Eot_carregarMapa());
  // Pasta do original no Drive: Originais/<PROVEDOR>/<Detraf Credor|Detraf Devedor>/<AAAAMM>.
  var provPorArquivo = Calculo_provedoresPorArquivo(agrupado.grupos);
  expandidos.forEach(function (e) {
    var nomes = e.logicos.map(function (x) { return x.nome; });
    e.upload.provedor = Calculo_pastaProvedor(nomes, provPorArquivo);
    e.upload.subpasta = Calculo_pastaDirecao(nomes, agrupado.grupos);
    e.upload.baseGfx = Rel_baseGfxOriginal(nomes, agrupado.grupos);   // nome no Drive no padrão GFX
  });
  var periodo = registros.length ? registros[0].periodo : '';
  var contexto = Persist_contextoValidacao(periodo);
  contexto.periodoEsperado = payload.periodoEsperado || '';
  var validacao = Validacao_executar(leituras, agrupado, contexto);

  // Destinos originais: simula a gravação no Controle (sem gravar) e confere acesso ao Devedor.
  var plano = null;
  if (agrupado.grupos.length) {
    var bk = [];
    try { bk = Api_calcularBK(agrupado, periodo); }
    catch (e) { validacao.avisos.push({ id: 'BK_FALHA', detalhe: null, mensagem: 'Bill & Keep não calculado: ' + e.message + '. K/L do Controle não serão alterados.' }); }
    try { plano = Api_planoControle(agrupado, contexto.ativos, bk); }
    catch (e) { validacao.erros.push({ codigo: 'CONTROLE_ILEGIVEL', detalhe: null, mensagem: 'Não consegui ler o Controle: ' + e.message }); }
    bk.forEach(function (b) {
      if (b.calc && b.calc.eotsSemAliquota.length) validacao.avisos.push({ id: 'BK_SEM_ALIQUOTA:' + b.operadora, detalhe: null,
        mensagem: 'B&K ' + b.operadora + ': EOT(s) ' + b.calc.eotsSemAliquota.join(', ') + ' sem alíquota de ICMS na aba ' + Config_obter('ABA_ICMS_BK') +
          '. O ICMS dessas linhas foi calculado com alíquota 0, como faz a planilha.' });
    });
    if (plano) {
      bk.forEach(function (b) { var av = b.status === 'CALCULADO' ? BKM_avisoColunaI(plano.dados, b) : null; if (av) validacao.avisos.push(av); });
      plano.erros.forEach(function (x) { validacao.erros.push(x); });
      plano.avisos.forEach(function (x) { validacao.avisos.push(x); });
    }
    if (agrupado.grupos.some(function (g) { return g.direcao === 'RECEBIMENTO'; })) {
      var falhaDevedor = Devedor_verificar();
      if (falhaDevedor) validacao.erros.push({ codigo: 'DEVEDOR_INACESSIVEL', detalhe: null, mensagem: falhaDevedor });
    }
    // Mês novo no Devedor: a aba é criada na aprovação, copiando a do mês anterior.
    try {
      var nomesDev = Memo_obter('DEV_NOMES', function () { return Devedor_planilha().getSheets().map(function (s) { return s.getName(); }); });
      Api_periodosDoLote(agrupado).forEach(function (p) {
        if (nomesDev.indexOf(p) !== -1) return;
        var mod = Devedor_abaModelo(nomesDev, p);
        validacao.avisos.push({ id: 'DEVEDOR_CRIAR_ABA:' + p, detalhe: null, mensagem: 'A planilha DETRAF Devedor ainda não tem a aba ' + p + '. Ao aprovar, o sistema cria a aba ' +
          (mod ? 'copiando a aba ' + mod + ' (mesmos blocos e formatação, sem os dados)' : 'em branco (não há mês anterior para copiar)') + '.' });
      });
    } catch (e) { /* sem acesso ao Devedor: o erro já aparece acima quando o lote tem RECEBIMENTO */ }
    validacao.podeAprovar = validacao.erros.length === 0;
  }
  return { uploads: uploads, leituras: leituras, agrupado: agrupado, validacao: validacao, periodo: periodo, plano: plano, bk: bk || [], contexto: contexto };
}

/** Períodos dos grupos do lote (sem repetir). */
function Api_periodosDoLote(agrupado) {
  var p = {}; agrupado.grupos.forEach(function (g) { if (g.periodo) p[String(g.periodo)] = 1; });
  return Object.keys(p).sort();
}

/** Plano do Controle (I/J + K/L do B&K). Não grava. Usado na conferência e de novo na aprovação, depois de criar o mês. */
function Api_planoControle(agrupado, ativos, bk) {
  var plano = Controle_planejar(agrupado.grupos, ativos);
  if (bk && bk.length) {
    var pbk = Controle_planejarBK(plano.dados, bk, Persist_bkAtivos(), plano.criarBlocos);
    plano.operacoes = plano.operacoes.concat(pbk.operacoes);
    plano.erros = plano.erros.concat(pbk.erros);
    plano.avisos = plano.avisos.concat(pbk.avisos);
  }
  return plano;
}

/**
 * Bill & Keep das operadoras com par SMP × SMP neste lote. Cada lado vem do lote (se o lote o traz)
 * ou do detalhe ATIVO do sistema. Sem os dois lados → PENDENTE (K/L não mudam). Não grava nada.
 * Devolve [{ periodo, operadora, status:'CALCULADO'|'PENDENTE', falta, calc }].
 */
function Api_calcularBK(agrupado, periodo) {
  var regras = Config_regrasBK(), porOp = {};
  agrupado.grupos.forEach(function (g) {
    if (g.tipoBrisa !== 'SMP' || g.tipoParceiro !== 'SMP') return;
    var op = BK_operadoraDaHolding(g.holding);
    if (op && regras[op]) (porOp[op] = porOp[op] || {})[g.direcao] = g;
  });
  var ops = Object.keys(porOp);
  if (!ops.length) return [];
  var titulos = [];
  ops.forEach(function (op) { var b = BK_blocos(op); titulos.push(b.brisa, b.op); });
  var det = Persist_linhasDetalheBK(periodo, titulos), params = Persist_paramsBK();
  var doLote = function (g) {
    return g.registros.map(function (r) { return Persist_linhaBK(r.eotBilhetagem, r.eotRelacionada, r.detalhe.cn, r.detalhe.tarifa, r.minutos); });
  };
  var cache = {};
  return ops.map(function (op) {
    var b = BK_blocos(op), gs = porOp[op];
    var brisa = gs.EMISSAO ? doLote(gs.EMISSAO) : det[b.brisa];
    var outro = gs.RECEBIMENTO ? doLote(gs.RECEBIMENTO) : det[b.op];
    var origemBrisa = gs.EMISSAO ? 'este lote' : 'já aprovado', fora = null;
    // Lado brisanet que entrou só pela busca da coluna I: usa o CSV que a busca deixou no Drive.
    if (!brisa.length) {
      fora = BKM_ladoBrisaFora(periodo, op, null, cache);
      if (fora.linhas.length) { brisa = fora.linhas; origemBrisa = fora.rotulo; }
    }
    if (!brisa.length || !outro.length) {
      return { periodo: periodo, operadora: op, status: 'PENDENTE', calc: null,
        falta: !brisa.length ? 'o DETRAF da brisanet (' + b.brisa + ')' + (fora && fora.motivo ? ' — ' + fora.motivo : '') : 'o DETRAF da ' + op + ' (' + b.op + ')' };
    }
    return { periodo: periodo, operadora: op, status: 'CALCULADO', falta: '', calc: BK_calcular(brisa, outro, regras[op], params),
      origem: { brisa: origemBrisa, operadora: gs.RECEBIMENTO ? 'este lote' : 'já aprovado' },
      arquivosBrisa: fora && fora.linhas.length ? fora.arquivos : [],
      totalArquivoBrisa: fora && fora.linhas.length ? Modelo_centavosParaReais(fora.totalCentavos) : null };
  });
}

/** B&K para a tela (números arredondados, memória linha a linha). */
function Api_bkTela(b) {
  var r2 = function (x) { return Math.round(x * 100) / 100; };
  if (!b.calc) return { operadora: b.operadora, status: b.status, falta: b.falta };
  return { operadora: b.operadora, status: b.status, origem: b.origem, k: b.calc.k, l: b.calc.l, total: b.calc.total,
    resumo: b.calc.resumo.map(function (x) { return { credora: x.credora, devedora: x.devedora, valor: r2(x.valor), lado: x.lado }; }),
    linhas: b.calc.linhas.map(function (x) {
      return { cn: x.cn, eotBrisa: x.eotBrisa, eotOp: x.eotOp, tarifa: x.tarifa, minBrisa: x.minBrisa, minOp: x.minOp,
        pctBrisa: Math.round(x.pctBrisa * 100) / 100, minBalanceados: Math.round(x.minBalanceados * 100) / 100,
        liquido: r2(x.liquido), pisCofins: r2(x.pisCofins), icms: r2(x.icms), total: r2(x.total) };
    }) };
}

/** Linha de EOT para a tela (valor em reais). */
function Api_linhaEot(e) {
  return { eot: e.eot, operadora: e.operadora, uf: e.uf, tipo: e.tipo, mapeada: e.mapeada,
           chamadas: e.chamadas, minutos: e.minutos, valor: Modelo_centavosParaReais(e.valorCentavos) };
}

function api_conferir(payload) {
  try {
    var email = Api_exigirAutorizado();
    var r = Api_analisar(payload);
    Log_registrar('CONFERIR', '', r.uploads.map(function (a) { return a.nome; }), r.uploads.map(function (a) { return a.hash; }),
      r.validacao.podeAprovar ? 'OK' : 'COM_ERROS', r.validacao.erros.length + ' erro(s), ' + r.validacao.avisos.length + ' aviso(s)');
    // Resposta enxuta: sem as linhas brutas (peso), só o que a tela mostra.
    return {
      ok: true, usuario: email, periodo: r.periodo,
      arquivos: r.leituras.map(function (l) {
        return { nome: l.arquivo, origem: l.origem || l.arquivo, ok: l.ok, erro: l.erro || null, hash: l.hash || null, parser: l.parserId || null,
          linhas: l.ok ? l.registros.length : 0, rejeitadas: l.ok ? l.rejeitadas.slice(0, 100) : [],
          totalRejeitadas: l.ok ? l.rejeitadas.length : 0,
          somaLinhas: l.ok ? Modelo_centavosParaReais(l.registros.reduce(function (s, x) { return s + x.valorCentavos; }, 0)) : null,
          totalDeclarado: l.ok && l.totalDeclaradoCentavos !== null && l.totalDeclaradoCentavos !== undefined ? Modelo_centavosParaReais(l.totalDeclaradoCentavos) : null,
          fonteTotal: l.fonteTotal || null };
      }),
      grupos: r.agrupado.grupos.map(function (g) {
        return { chave: g.chave, tipoBrisa: g.tipoBrisa, tipoParceiro: g.tipoParceiro, holding: g.holding, direcao: g.direcao,
          bloco: Calculo_tituloBloco(g),
          linhas: g.linhas, chamadas: g.chamadas, minutos: Math.round(g.minutos * 10) / 10, total: Modelo_centavosParaReais(g.totalCentavos),
          credoras: g.credoras.map(Api_linhaEot), devedoras: g.devedoras.map(Api_linhaEot) };
      }),
      chamadasGeral: r.agrupado.grupos.reduce(function (s, g) { return s + g.chamadas; }, 0),
      minutosGeral: Math.round(r.agrupado.grupos.reduce(function (s, g) { return s + g.minutos; }, 0) * 10) / 10,
      totalGeral: Modelo_centavosParaReais(r.agrupado.totalCentavos),
      eotsNaoMapeadas: r.agrupado.eotsNaoMapeadas,
      bk: (r.bk || []).map(Api_bkTela),
      erros: r.validacao.erros, avisos: r.validacao.avisos, podeAprovar: r.validacao.podeAprovar
    };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** payload = { arquivos:[{nome,base64,extras}], aceites:[idsAviso], periodoEsperado } */
function api_aprovar(payload) {
  var lock = LockService.getScriptLock();
  var temLock = false;
  try {
    var email = Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra aprovação está em andamento. Tente de novo em instantes.' };
    temLock = true;

    var r = Api_analisar(payload);
    return Api_gravarAnalise(r, payload.aceites || [], email, 'APROVAR');
  } catch (e) {
    Log_registrar('APROVAR', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

/**
 * Grava uma análise já feita (Api_analisar). Quem chama segura o lock. Usado pela Nova conferência.
 * Mesmo resultado de antes: { ok, lote, lancamentos, linhasDetalhe, total, controle, devedor } ou { ok:false, erro }.
 */
function Api_gravarAnalise(r, aceites, email, acaoLog, opcoes) {
  var res = Api_gravarAnalises([{ r: r, aceites: aceites, loteId: opcoes && opcoes.loteId }], email, acaoLog);
  if (!res.ok) return res;
  var it = res.itens[0];
  return { ok: true, lote: it.lote, lancamentos: it.lancamentos, linhasDetalhe: it.linhasDetalhe, total: it.total, controle: res.controle, devedor: res.devedor };
}

/**
 * Grava várias análises (um lote por análise) de uma vez, na ordem da aprovação:
 * Lancamentos → detalhe (por lote) → Controle (uma leitura e uma gravação para todos) → Devedor (uma vez) → B&K → originais no Drive → Log (por lote).
 * itens = [{ r, aceites, loteId? }]. Quem chama segura o lock. Se algum item tiver erro ou aviso sem aceite, nada é gravado.
 * Devolve { ok, itens: [{lote, lancamentos, linhasDetalhe, total, nomes, blocos}], controle, devedor } ou { ok:false, erro }.
 */
function Api_gravarAnalises(itens, email, acaoLog) {
  Memo_desligar();   // daqui em diante tudo é lido de novo, do jeito que está agora
  var carimbo = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd-HHmmss'), aceitesTodos = [];
  for (var i = 0; i < itens.length; i++) {
    var it = itens[i], r = it.r;
    it.nomes = r.uploads.map(function (a) { return a.nome; });
    it.hashes = r.uploads.map(function (a) { return a.hash; });
    if (!r.validacao.podeAprovar) {
      Log_registrar(acaoLog, '', it.nomes, it.hashes, 'RECUSADO', 'Erros bloqueantes');
      return { ok: false, erro: (itens.length > 1 ? it.nomes.join(', ') + ': ' : '') + 'Há erros bloqueantes. Corrija e confira de novo.' };
    }
    var aceites = it.aceites || [];
    var pendentes = r.validacao.avisos.filter(function (a) { return aceites.indexOf(a.id) === -1; });
    if (pendentes.length) return { ok: false, erro: (itens.length > 1 ? it.nomes.join(', ') + ': ' : '') + pendentes.length + ' aviso(s) sem "li e aceito".' };
    // Última conferência: soma dos grupos = soma das linhas.
    var somaLinhas = 0; r.leituras.forEach(function (l) { l.registros.forEach(function (x) { somaLinhas += x.valorCentavos; }); });
    it.somaGrupos = r.agrupado.grupos.reduce(function (s, g) { return s + g.totalCentavos; }, 0);
    if (somaLinhas !== it.somaGrupos) throw new Error(it.nomes.join(', ') + ': soma dos grupos difere da soma das linhas. Nada foi gravado.');
    it.loteId = it.loteId || (itens.length > 1 ? carimbo + '-' + ('0' + (i + 1)).slice(-2) : carimbo);
    it.parserId = r.leituras.map(function (l) { return l.parserId; }).filter(function (v, j, a) { return v && a.indexOf(v) === j; }).join('+');
    aceitesTodos = aceitesTodos.concat(aceites);
  }

  // Plano do Controle com os grupos de todos os itens (um só item: o plano da própria análise, como sempre foi).
  var grupos = [], bks = [];
  itens.forEach(function (it) { grupos = grupos.concat(it.r.agrupado.grupos); bks = bks.concat(it.r.bk || []); });
  var agr = { grupos: grupos }, ativos = itens[0].r.contexto.ativos;
  var plano = itens.length === 1 ? itens[0].r.plano : Api_planoControle(agr, ativos, bks);
  var checarPlano = function (p, prefixo) {
    if (p.erros.length) throw new Error(prefixo + 'O plano do Controle deu erro: ' + p.erros.map(function (x) { return x.mensagem; }).join(' | ') + ' Nenhum lançamento foi gravado.');
    var novos = p.avisos.filter(function (a) { return aceitesTodos.indexOf(a.id) === -1; });
    if (novos.length) throw new Error(prefixo + 'Apareceu aviso novo no Controle: ' + novos.map(function (x) { return x.mensagem; }).join(' | ') + ' Confira de novo. Nenhum lançamento foi gravado.');
  };
  if (itens.length > 1 && plano) checarPlano(plano, '');
  // Mês novo: cria o bloco no Controle (cópia do mês anterior) e refaz o plano com as linhas novas.
  var logsCriacao = [];
  if (plano && plano.criarBlocos && plano.criarBlocos.length) {
    plano.criarBlocos.forEach(function (p) { logsCriacao.push(Controle_criarBloco(p)); });
    plano = Api_planoControle(agr, ativos, bks);
    checarPlano(plano, logsCriacao.join(' ') + ' Mas: ');
  }

  itens.forEach(function (it) {
    var g = it.r.agrupado.grupos;
    it.lanc = Persist_gravarLote(it.loteId, g, it.hashes, it.nomes, it.parserId, email);
    it.nDet = Persist_gravarDetalhe(it.r.periodo, g, it.loteId, it.lanc.versaoPorChave, it.lanc.loteAnteriorPorChave);
  });
  var logsControle, logsDevedor;
  try { logsControle = logsCriacao.concat(Controle_aplicar(plano)); } catch (e) { logsControle = logsCriacao.concat(['Controle NÃO atualizado: ' + e.message + ' (lançamentos já gravados; corrija e use o estorno do lote se precisar refazer).']); }
  // Devedor: aba do mês (cópia do mês anterior) mesmo quando o lote só tem EMISSAO.
  var logsAbaDev = [], periodos = {};
  itens.forEach(function (it) { Api_periodosDoLote(it.r.agrupado).forEach(function (p) { periodos[p] = true; }); });
  Object.keys(periodos).forEach(function (p) {
    try { var ga = Devedor_garantirAba(Devedor_planilha(), p); if (ga.log) logsAbaDev.push(ga.log); }
    catch (e) { logsAbaDev.push('Devedor: aba ' + p + ' NÃO criada: ' + e.message); }
  });
  try {
    logsDevedor = Devedor_republicar(grupos.map(function (g) { return { chave: g.chave, periodo: g.periodo, tipoBrisa: g.tipoBrisa, tipoParceiro: g.tipoParceiro, holding: g.holding, direcao: g.direcao }; }));
  } catch (e) { logsDevedor = ['Devedor NÃO atualizado: ' + e.message]; }
  var logsBK = [], carimboDrive = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMddHHmmss');
  itens.forEach(function (it) {
    (it.r.bk || []).forEach(function (b) {
      if (b.status !== 'CALCULADO') { logsBK.push('B&K ' + b.operadora + ' pendente: falta ' + b.falta + '.'); return; }
      try {
        Persist_garantirAbaIcms();
        Persist_gravarBK(b.periodo, b.operadora, b.calc, it.loteId, b.arquivosBrisa && b.arquivosBrisa.length ? 'Lado brisanet: ' + b.origem.brisa : '');
        logsBK.push('B&K ' + b.operadora + ' ' + b.periodo + ': K ' + b.calc.k.toFixed(2) + ' / L ' + b.calc.l.toFixed(2) + '.');
      } catch (e) { logsBK.push('B&K ' + b.operadora + ' NÃO registrado: ' + e.message); }
    });
    it.r.uploads.forEach(function (u) { u.nomeDrive = Rel_nomeOriginalDrive(u.nome, u.baseGfx, carimboDrive); Persist_guardarOriginal(it.r.periodo, u); });
    Log_registrar(acaoLog, it.loteId, it.nomes, it.hashes, 'GRAVADO',
      it.lanc.n + ' lançamento(s), ' + it.nDet + ' linha(s) de detalhe, total ' + Modelo_centavosParaReais(it.somaGrupos).toFixed(2));
  });
  return { ok: true, controle: logsControle.concat(logsBK), devedor: logsAbaDev.concat(logsDevedor),
    itens: itens.map(function (it) { return { lote: it.loteId, lancamentos: it.lanc.n, linhasDetalhe: it.nDet, total: Modelo_centavosParaReais(it.somaGrupos), nomes: it.nomes,
      blocos: it.r.agrupado.grupos.map(function (g) { return Calculo_tituloBloco(g); }) }; }) };
}

function api_estornar(loteId, motivo) {
  var lock = LockService.getScriptLock();
  var temLock = false;
  try {
    Api_exigirAutorizado();
    if (!loteId || !motivo || String(motivo).trim().length < 5) return { ok: false, erro: 'Informe o lote e o motivo (mínimo 5 caracteres).' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra operação em andamento. Tente de novo.' };
    temLock = true;
    var res = Persist_estornarLote(String(loteId).trim(), String(motivo).trim());
    Log_registrar('ESTORNAR', loteId, [], [], res.n ? 'ESTORNADO' : 'NADA_A_ESTORNAR',
      res.n ? res.n + ' lançamento(s); ' + (res.reativadas || []).concat(res.controle, res.devedor || []).join(' ') : String(motivo));
    return res.n ? { ok: true, estornados: res.n, linhasDetalhe: res.linhasDetalhe, reativadas: res.reativadas || [],
                     controle: res.controle, devedor: res.devedor }
                 : { ok: false, erro: 'Nenhum lançamento ATIVO no lote ' + loteId + '.' };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* ignora */ } }
  }
}

// ---- B&K do mês (botão "Calcular B&K do mês") ----------------------------------

/** Prévia do B&K de um período para VIVO, TIM e CLARO. Não grava nada. */
function api_bkPrevia(periodo) {
  try {
    Api_exigirAutorizado();
    periodo = String(periodo || '').trim();
    if (!/^\d{6}$/.test(periodo)) return { ok: false, erro: 'Informe o período no formato AAAAMM.' };
    var bks = BKM_calcular(periodo, Object.keys(Config_regrasBK()), null), plano = BKM_plano(bks);
    Log_registrar('BK_PREVIA', '', [], [], 'OK', periodo + ': ' + bks.map(function (b) {
      return b.operadora + ' ' + (b.calc ? 'K ' + b.calc.k.toFixed(2) + ' / L ' + b.calc.l.toFixed(2) : 'pendente') + ' (' + b.origem.brisa + ')';
    }).join(' | '));
    return { ok: true, periodo: periodo, bk: bks.map(function (b) { return BKM_tela(b, plano.porOp[b.operadora]); }) };
  } catch (e) {
    Log_registrar('BK_PREVIA', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  }
}

/**
 * Grava o B&K das operadoras escolhidas: escolhas = [{operadora, k, l}] (valores da prévia); aceites = ids dos avisos.
 * Refaz o cálculo no servidor; só grava se o valor é o mesmo da prévia, sem erro e com todos os avisos aceitos.
 */
function api_bkGravar(periodo, escolhas, aceites) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var r = Api_bkGravarEscolhas(String(periodo), escolhas, aceites, null, 'BK-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd-HHmmss'));
    Log_registrar('BK_GRAVAR', r.lote, r.arquivos, r.hashes, r.gravadas.length ? 'GRAVADO' : 'NADA_GRAVADO', periodo + ' · ' + r.logs.concat(r.puladas.map(function (p) { return 'pulada ' + p; })).join(' | '));
    return { ok: true, gravadas: r.gravadas, puladas: r.puladas, logs: r.logs };
  } catch (e) {
    Log_registrar('BK_GRAVAR', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

/** Núcleo da gravação do B&K (botão e busca da coluna I). Chamar no lock. */
function Api_bkGravarEscolhas(periodo, escolhas, aceites, extrasPorOp, loteId) {
  var quer = {}; (escolhas || []).forEach(function (e) { quer[e.operadora] = e; });
  var ops = Object.keys(quer), out = { lote: loteId, gravadas: [], puladas: [], logs: [], arquivos: [], hashes: [] };
  if (!ops.length) return out;
  aceites = aceites || [];
  var bks = BKM_calcular(periodo, ops, extrasPorOp), plano = BKM_plano(bks), ok = [];
  bks.forEach(function (b) {
    var e = quer[b.operadora], p = plano.porOp[b.operadora], rot = 'B&K ' + b.operadora + ' ' + periodo;
    if (b.status !== 'CALCULADO') { out.puladas.push(rot + ': falta ' + b.falta + '.'); return; }
    if (Math.abs(b.calc.k - Number(e.k)) >= 0.005 || Math.abs(b.calc.l - Number(e.l)) >= 0.005) {
      out.puladas.push(rot + ': o valor mudou desde a prévia (K ' + Number(e.k).toFixed(2) + ' → ' + b.calc.k.toFixed(2) + ', L ' + Number(e.l).toFixed(2) + ' → ' + b.calc.l.toFixed(2) + '). Calcule de novo.'); return;
    }
    if (p.erros.length) { out.puladas.push(rot + ': ' + p.erros.map(function (x) { return x.mensagem; }).join(' ')); return; }
    var semAceite = p.avisos.filter(function (a) { return aceites.indexOf(a.id) === -1; });
    if (semAceite.length) { out.puladas.push(rot + ': ' + semAceite.length + ' aviso(s) sem "li e aceito".'); return; }
    ok.push(b);
    b.arquivosBrisa.forEach(function (a) { out.arquivos.push(a.nome); out.hashes.push(a.hash || ''); });
  });
  if (ok.length) {
    out.logs = BKM_gravar(ok, plano, loteId);
    out.gravadas = ok.map(function (b) { return 'B&K ' + b.operadora + ' ' + periodo + ': K ' + b.calc.k.toFixed(2) + ' / L ' + b.calc.l.toFixed(2); });
  }
  return out;
}

// ---- Relatórios (somente leitura) ---------------------------------------------

/** Dashboard: base mensal das versões ATIVAS. Filtros e totais são calculados na tela. */
function api_dashboard() {
  try {
    Api_exigirAutorizado();
    var base = Rel_baseDashboard(Rel_lerTodos());
    return { ok: true, meses: base.meses, geradoEm: Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Consulta: todos os lançamentos (ATIVO, SUBSTITUIDO, ESTORNADO), mais recentes primeiro. */
function api_consulta() {
  try {
    Api_exigirAutorizado();
    var l = Rel_listaConsulta(Rel_lerTodos());
    return { ok: true, linhas: l.linhas, total: l.total, cortado: l.cortado };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** CSV do lançamento no layout aceito pelo GFX (nome padrão GFX). Só lê. */
function api_gfx(id) {
  try {
    Api_exigirAutorizado();
    var r = Rel_gfxLancamento(String(id));
    Log_registrar('GFX', r.lote, [r.nome], [], 'OK', r.linhas + ' linha(s), total ' + r.total.toFixed(2));
    return { ok: true, nome: r.nome, conteudo: r.conteudo, linhas: r.linhas, total: r.total, valorLancamento: r.valorLancamento };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Detalhe de um lançamento: versões, soma por EOT e arquivos originais. */
function api_detalheLancamento(id) {
  try {
    Api_exigirAutorizado();
    var d = Rel_detalheLancamento(String(id));
    return { ok: true, lancamento: d.lancamento, bloco: d.bloco, historico: d.historico, eots: d.eots, originais: d.originais };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Painel: pendências, últimos lançamentos, versão e usuário. Só lê. */
function api_painel() {
  try {
    var email = Api_exigirAutorizado();
    var lancs = Rel_lerTodos(), falt = Rel_faltantes(lancs);
    return { ok: true, usuario: email, versao: Config_obter('VERSAO_SISTEMA'), ultimoPeriodo: falt.periodo,
      faltantes: falt.itens, bkPendentes: Rel_bkPendentes(lancs), ultimos: Rel_listaConsulta(lancs).linhas.slice(0, 6) };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Bill & Keep: todos os registros da aba BillKeep (ATIVO, SUBSTITUIDO, ESTORNADO) + pendentes. Só lê. */
function api_bk() {
  try {
    Api_exigirAutorizado();
    var controle = [];
    try {   // histórico das colunas Bill & Keep do Controle (meses anteriores ao sistema)
      controle = Rel_lerHistoricoControle().filter(function (l) {   // linhas SMP → SMP com B&K ou contestação (M/O)
        return l.bkReceber || l.bkPagar || (l.tipoBrisa === 'SMP' && l.tipoParceiro === 'SMP' && (l.contBrisa || l.contRel));
      });
    } catch (x) { /* sem acesso ao Controle: a tela mostra só a aba BillKeep */ }
    return { ok: true, registros: Rel_bkRegistros(Persist_lerBK().dados, Rel_fmtData()), pendentes: Rel_bkPendentes(Rel_lerTodos()), controle: controle };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Log de auditoria: as últimas REL_LIMITE_LOG linhas, mais recentes primeiro. Só lê. */
function api_log() {
  try {
    Api_exigirAutorizado();
    var r = Rel_lerLog(REL_LIMITE_LOG);
    return { ok: true, linhas: r.linhas, total: r.total, cortado: r.total > r.linhas.length };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Painel: histórico mensal da aba Controle (I, J, K, L), inclusive meses anteriores ao sistema. Só lê. */
function api_historico() {
  try {
    Api_exigirAutorizado();
    return { ok: true, linhas: Rel_lerHistoricoControle(), geradoEm: Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Relatórios › Histórico do Devedor: abas mensais disponíveis e, se pedido, o resumo de uma delas. Só lê. */
function api_devedor(periodo) {
  try {
    Api_exigirAutorizado();
    var periodos = Rel_devedorPeriodos();
    var alvo = periodo && periodos.indexOf(String(periodo)) !== -1 ? String(periodo) : periodos[0];
    return { ok: true, periodos: periodos, periodo: alvo || '', resumo: alvo ? Rel_lerDevedor(alvo) : { provedores: [] } };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

// ======================= Contestações e Encontro de Contas =======================

/** Tela de contestações: meses do Controle, linhas e encontro de contas do mês, contestações cadastradas. Só lê. */
function api_contestacoes(periodo) {
  try {
    Api_exigirAutorizado();
    var d = Contest_lerControle(), porPer = EC_porPeriodo(d.v, CTRL_PRIM);
    var periodos = Object.keys(porPer).sort().reverse();
    var p = periodo && porPer[periodo] ? String(periodo) : (periodos[0] || '');
    var ec = p ? EC_mes(porPer[p], JSON.parse(Config_obter('EC_GRUPOS'))) : { linhas: [], grupos: [], totais: {} };
    var linhasDe = function (per) { return (porPer[per] || []).map(function (x) { return { operadora: x.operadora, tipoBrisa: x.tipoBrisa, tipoParceiro: x.tipoParceiro, linha: x.linha }; }); };
    var linhas = linhasDe(p), linhasPorPeriodo = {};
    periodos.forEach(function (per) { linhasPorPeriodo[per] = linhasDe(per); });   // o formulário escolhe o mês do lançamento
    var lidos = Contest_ler(), ativas = Contest_ativas(lidos.lista);
    return { ok: true, periodos: periodos, periodo: p, linhas: linhas, linhasPorPeriodo: linhasPorPeriodo,
             encontro: { linhas: ec.linhas.map(function (l) { var o = {}; Object.keys(l).forEach(function (k) { if (k !== 'v') o[k] = l[k]; }); o.linha = CTRL_PRIM + l.idx; return o; }), grupos: ec.grupos, totais: ec.totais },
             contestacoes: ativas.filter(function (c) { return c.periodo === p; }),
             outrasAbertas: ativas.filter(function (c) { return c.periodo !== p && Contest_conta(c) && Controle_norm(c.situacao) !== 'VALIDA'; }).length };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

/** Conferência de uma ação de contestação (REGISTRAR | ATUALIZAR | CANCELAR). Não grava. */
function api_contestacaoConferir(acao, dados) {
  try {
    Api_exigirAutorizado();
    var p = Contest_planejar(String(acao), dados || {}, Contest_lerControle(), Contest_ler(), Contest_lerBAs());
    return { ok: true, erros: p.erros, avisos: p.avisos, celulas: (p.celulas || []).map(Api_celContest), bas: p.bas || null,
             encontro: p.encontro || null, nova: p.nova || null, podeGravar: !p.erros.length };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

function Api_celContest(c) { return { rotulo: c.rotulo, atual: c.atual, novo: c.novo, acao: c.acao, formula: c.formula }; }

/** Grava a ação conferida. Refaz o plano dentro do lock; avisos precisam de "li e aceito". */
function api_contestacaoGravar(acao, dados, aceites) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    var email = Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var d = Contest_lerControle(), lidos = Contest_ler();
    var p = Contest_planejar(String(acao), dados || {}, d, lidos, Contest_lerBAs());
    if (p.erros.length) { Log_registrar('CONTESTACAO', '', [], [], 'RECUSADO', p.erros.map(function (e) { return e.mensagem; }).join(' | ')); return { ok: false, erro: p.erros[0].mensagem }; }
    var pend = p.avisos.filter(function (a) { return (aceites || []).indexOf(a.id) === -1; });
    if (pend.length) return { ok: false, erro: pend.length + ' aviso(s) sem "li e aceito". Confira de novo.' };
    var logs = Contest_aplicar(p, lidos, d, email);
    Log_registrar('CONTESTACAO', p.nova.id, [p.nova.protocolo], [], 'GRAVADO', String(acao) + ' · ' + logs.join(' | '));
    return { ok: true, logs: logs };
  } catch (e) {
    Log_registrar('CONTESTACAO', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

// ======================= Pendências: validação manual (v0.11.3) =======================

/**
 * Pendências › "Validar sem DETRAF": grava R$ 0,00 nas células do Controle que ficaram em branco porque aquele DETRAF não existe
 * no mês (ex.: Roaming que a brisanet não envia para a TIM). celulas = [{ linha, campo: 'I' | 'J' | 'BK' }]; BK = K e L juntas.
 * Só grava célula que continua em branco (sem valor e sem fórmula) e da linha do período informado. Coluna F não muda.
 * Validação humana = o próprio clique, depois da confirmação na tela. Grava tudo de uma vez (RangeList) e registra no Log.
 */
function api_pendenciaZerar(periodo, celulas) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    Api_exigirAutorizado();
    periodo = String(periodo || ''); celulas = celulas || [];
    if (!/^\d{6}$/.test(periodo) || !celulas.length) return { ok: false, erro: 'Nada marcado.' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var aba = Persist_controle().getSheetByName(Config_obter('ABA_CONTROLE'));
    if (!aba) return { ok: false, erro: "Aba '" + Config_obter('ABA_CONTROLE') + "' não existe na planilha de Controle." };
    var n = aba.getLastRow() - CTRL_PRIM + 1;
    if (n < 1) return { ok: false, erro: 'Controle vazio.' };
    var v = aba.getRange(CTRL_PRIM, 1, n, 12).getValues(), f = aba.getRange(CTRL_PRIM, CTRL_COL_I, n, 4).getFormulas();
    var r = Pend_planoZerar(periodo, celulas, v, f, CTRL_PRIM);
    if (r.a1.length) {
      aba.getRangeList(r.a1).setValue(0);
      SpreadsheetApp.flush();
      Log_registrar('PENDENCIA_ZERO', '', [], [], 'GRAVADO', periodo + ': ' + r.a1.join(', ') + ' = R$ 0,00 (validação manual, sem DETRAF no mês). ' + r.gravadas.join(' | '));
    }
    return { ok: true, gravadas: r.gravadas, puladas: r.puladas };
  } catch (e) {
    return { ok: false, erro: e.message };
  } finally { if (temLock) lock.releaseLock(); }
}

/** Regra pura (testável): quais células podem receber R$ 0,00. v = A:L a partir da linha prim; f = fórmulas de I:L. */
function Pend_planoZerar(periodo, celulas, v, f, prim) {
  var a1 = [], gravadas = [], puladas = [], vistos = {};
  var vazia = function (i, col) { var x = v[i][col - 1], fx = f[i][col - CTRL_COL_I]; return Rel_textoControle(x) === '' && !fx; };
  celulas.forEach(function (c) {
    var linha = Number(c.linha), i = linha - prim, campo = String(c.campo || '');
    var chave = linha + '|' + campo; if (vistos[chave]) return; vistos[chave] = true;
    var r = v[i], rot = 'linha ' + linha + ' ' + campo;
    if (!r || !Controle_norm(r[2]) || Rel_periodoControle(r[6], r[7]) !== periodo) { puladas.push(rot + ': não é uma linha de ' + periodo + '.'); return; }
    rot = Controle_norm(r[2]) + ' ' + Controle_norm(r[1]) + ' → ' + Controle_norm(r[3]);
    var cols = campo === 'I' ? [CTRL_COL_I] : campo === 'J' ? [CTRL_COL_J] : campo === 'BK' ? [CTRL_COL_K, CTRL_COL_L] : null;
    if (!cols) { puladas.push(rot + ': campo inválido.'); return; }
    if (campo === 'BK' && Controle_norm(r[4]) !== 'B&K') { puladas.push(rot + ': linha não é B&K.'); return; }
    if (!cols.every(function (col) { return vazia(i, col); })) { puladas.push(rot + ' (' + campo + '): célula já preenchida, nada gravado.'); return; }
    cols.forEach(function (col) { a1.push(String.fromCharCode(64 + col) + linha); });
    gravadas.push(rot + ' · ' + (campo === 'BK' ? 'K' + linha + '/L' + linha : campo + linha) + ' = R$ 0,00');
  });
  return { a1: a1, gravadas: gravadas, puladas: puladas };
}

// ======================= Roaming TIM (v0.13.0) =======================
// Estimativa (txt) → valor final (Excel) → correção manual, em versões (Roaming.gs). Conferir não grava nada;
// aprovar refaz a análise no servidor e só grava sem erro e com todos os avisos aceitos.

/** Dados da página: versões do período, histórico mensal (Controle + versões) e parâmetros da estimativa. */
function api_roaming(periodo) {
  try {
    Api_exigirAutorizado();
    var regs = Roam_lerAba().regs, hist = Roam_historico(Controle_lerSemMemo().v, regs);
    var periodos = hist.map(function (h) { return h.periodo; });
    regs.forEach(function (r) { if (periodos.indexOf(r.periodo) === -1) periodos.push(r.periodo); });
    periodos.sort().reverse();
    periodo = /^\d{6}$/.test(String(periodo || '')) ? String(periodo) : (periodos[0] || '');
    return { ok: true, periodo: periodo, periodos: periodos, historico: hist,
      versoes: Roam_doPeriodo(regs, periodo).map(Api_roamTela),
      tarifa: Number(Config_obter('ROAMING_TARIFA_GB')), divisor: Number(Config_obter('ROAMING_DIVISOR_MB')) };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

function Api_roamTela(r) {
  var dt = r.data instanceof Date ? Utilities.formatDate(r.data, 'America/Sao_Paulo', 'yyyy-MM-dd HH:mm') : String(r.data || '');
  return { id: r.id, periodo: r.periodo, versao: r.versao, etapa: r.etapa, status: r.status, valor: r.valor, mb: r.mb, gb: r.gb, tarifa: r.tarifa,
    sdr: r.sdr, registros: r.registros, arquivo: r.arquivo, url: r.url, usuario: r.usuario, data: dt, motivo: r.motivo, obs: r.obs };
}

/**
 * Lê e confere uma versão nova. payload = { etapa: 'ESTIMADO'|'FINAL'|'MANUAL', periodo, arquivo?:{nome, base64, planilha?},
 * valor?, motivo?, anexo?:{nome, base64} }. Não grava. Devolve a análise com erros, avisos e o que será gravado.
 */
function Api_roamAnalisar(payload) {
  var etapa = String(payload.etapa || ''), periodoInf = String(payload.periodo || '').trim(), regs = Roam_lerAba().regs;
  var tarifa = Number(Config_obter('ROAMING_TARIFA_GB')), divisor = Number(Config_obter('ROAMING_DIVISOR_MB'));
  var a = { etapa: etapa, periodo: periodoInf, valor: 0, leitura: null, hash: '', arquivo: '', resumo: {}, upload: null };
  var arq = payload.arquivo || (etapa === 'MANUAL' ? payload.anexo : null);
  if (arq && arq.base64) {
    var bytes = Utilities.base64Decode(arq.base64);
    a.hash = Entrada_hash(bytes); a.arquivo = arq.nome;
    a.upload = { nome: arq.nome, base64: arq.base64, hash: a.hash, provedor: 'TIM', subpasta: 'Detraf Devedor' };
    if (etapa === 'ESTIMADO') a.leitura = Roam_lerTxt(Roam_textoDeBytes(bytes));
  }
  if (etapa === 'ESTIMADO') {
    if (!a.leitura) a.leitura = { linhas: [], total: null, erros: ['Envie o arquivo .txt (TRAFFIC OVERVIEW).'] };
    var t = a.leitura.total, est = Roam_estimativa(t ? t.mb : 0, divisor, tarifa);
    a.valor = est.valor;
    a.resumo = { mb: t ? t.mb : 0, gb: est.gb, tarifa: tarifa, divisor: divisor, rpcArquivo: t ? t.rpc : null, sdr: t ? t.sdr : null, registros: t ? t.cdrs : null,
      direcao: a.leitura.direcao, linhas: a.leitura.linhas.map(function (x) { return { tap: x.tap, servico: x.servico, cdrs: x.cdrs, mb: x.mb, sdr: x.sdr, rpc: x.rpc }; }) };
  } else if (etapa === 'FINAL') {
    if (!arq || !arq.planilha) a.leitura = { erros: ['Envie o Excel da declaração da TIM (.xlsx).'], porTap: {}, somaLinhas: { files: 0, registros: 0, sdr: 0, rs: 0 } };
    else a.leitura = Roam_lerExcel(arq.planilha.abas);
    a.periodo = a.leitura.periodo || periodoInf;
    a.valor = a.leitura.grandTotal ? a.leitura.grandTotal.rs : 0;
    a.resumo = { porTap: a.leitura.porTap, somaLinhas: a.leitura.somaLinhas, grandTotal: a.leitura.grandTotal, totalUf: a.leitura.totalUf };
  } else if (etapa === 'MANUAL') {
    var v = Modelo_numeroBR(String(payload.valor || '').replace(/R\$/g, ''));
    a.valor = isNaN(v) ? 0 : Roam_r2(Math.abs(v));
  } else throw new Error('Etapa inválida: ' + etapa);

  var hist = Roam_historico(Controle_lerSemMemo().v, regs), antP = /^\d{6}$/.test(a.periodo) ? Persist_periodoAnterior(a.periodo) : '';
  var ant = hist.filter(function (h) { return h.periodo === antP; })[0];
  var val = Roam_validar({ etapa: etapa, periodo: a.periodo, periodoInformado: periodoInf, valor: a.valor, hash: etapa === 'MANUAL' ? '' : a.hash,
    motivo: payload.motivo, leitura: a.leitura }, { regs: regs, anterior: ant && ant.controle ? ant.controle : null, limitePct: Config_obter('LIMITE_VARIACAO_PCT') });
  var ativo = Roam_ativo(regs, a.periodo), ctrl = { erros: [], avisos: [] };
  if (!val.erros.length) ctrl = Roam_planoControle(a.periodo, a.valor, ativo ? ativo.valor : 0);
  a.erros = val.erros.concat(ctrl.erros); a.avisos = val.avisos.concat(ctrl.avisos);
  a.controle = ctrl; a.ativo = ativo ? Api_roamTela(ativo) : null; a.anterior = ant && ant.controle ? { periodo: antP, valor: ant.controle } : null;
  a.devedorExiste = false;
  if (etapa === 'FINAL' && !a.erros.length) {
    a.devedorExiste = !!Devedor_planilha().getSheetByName('Roaming ' + a.periodo);
    if (a.devedorExiste) a.avisos.push({ id: 'ROAM_DEVEDOR_EXISTE', mensagem: 'O Devedor já tem a aba "Roaming ' + a.periodo + '". Ela será renomeada (fica guardada) e uma nova será criada com este Excel.' });
  }
  a.grava = [
    'Controle · ' + (ctrl.rotulo || 'linha BRISANET / ROAMING / TIM de ' + a.periodo) + ': J = ' + (-a.valor).toFixed(2) + ' · F = data da aprovação' + (ctrl.criarBloco ? ' (cria o bloco do mês antes)' : ''),
    'Sistema · aba ' + Config_obter('ABA_ROAMING') + ': versão nova ' + etapa + ' ATIVA' + (ativo ? '; versão ' + ativo.versao + ' (' + ativo.etapa + ') → SUBSTITUIDO' : '')
  ];
  if (etapa === 'FINAL') a.grava.push('DETRAF Devedor: aba "Roaming ' + a.periodo + '" com os TAP files e o quadro por UF');
  if (a.upload) a.grava.push('Drive: Originais/TIM/Detraf Devedor/' + a.periodo + ' · arquivo intacto');
  a.grava.push('Log: ROAMING_' + etapa);
  return a;
}

function Api_roamResposta(a) {
  return { ok: true, etapa: a.etapa, periodo: a.periodo, valor: a.valor, arquivo: a.arquivo, resumo: a.resumo, erros: a.erros, avisos: a.avisos,
    ativo: a.ativo, anterior: a.anterior, grava: a.grava, podeAprovar: !a.erros.length };
}

function api_roamingConferir(payload) {
  try {
    Api_exigirAutorizado();
    var a = Api_roamAnalisar(payload || {});
    Log_registrar('ROAMING_CONFERIR', '', a.arquivo ? [a.arquivo] : [], a.hash ? [a.hash] : [], a.erros.length ? 'COM_ERROS' : 'OK',
      a.etapa + ' ' + a.periodo + ' R$ ' + a.valor.toFixed(2) + ' · ' + a.erros.length + ' erro(s), ' + a.avisos.length + ' aviso(s)');
    return Api_roamResposta(a);
  } catch (e) {
    Log_registrar('ROAMING_CONFERIR', '', [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  }
}

/** Grava a versão conferida. aceites = ids dos avisos marcados "li e aceito". */
function api_roamingAprovar(payload, aceites) {
  var lock = LockService.getScriptLock(), temLock = false, feito = [];
  try {
    var email = Api_exigirAutorizado();
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    Memo_desligar();
    var a = Api_roamAnalisar(payload || {});
    if (a.erros.length) return { ok: false, erro: a.erros.map(function (e) { return e.mensagem; }).join(' ') };
    var pend = a.avisos.filter(function (x) { return (aceites || []).indexOf(x.id) === -1; });
    if (pend.length) return { ok: false, erro: pend.length + ' aviso(s) sem "li e aceito". Confira de novo.' };
    var url = a.upload ? Persist_guardarOriginal(a.periodo, a.upload) : '';
    if (url) feito.push('Drive: original guardado.');
    var r = a.resumo || {};
    var v = Roam_gravarVersao(a.periodo, { etapa: a.etapa, valor: a.valor, mb: r.mb || '', gb: r.gb || '', tarifa: a.etapa === 'ESTIMADO' ? r.tarifa : '',
      sdr: a.etapa === 'FINAL' && r.grandTotal ? r.grandTotal.sdr : (r.sdr || ''), registros: a.etapa === 'FINAL' && r.grandTotal ? r.grandTotal.registros : (r.registros || ''),
      arquivo: a.arquivo, hash: a.hash, url: url, usuario: email, data: new Date(), motivo: String(payload.motivo || '').trim(),
      obs: a.etapa === 'ESTIMADO' ? 'MB ' + r.mb + ' ÷ ' + r.divisor + ' × ' + r.tarifa + (r.rpcArquivo !== null ? ' · RPC do arquivo ' + r.rpcArquivo : '') :
           a.etapa === 'FINAL' ? Object.keys(r.porTap || {}).map(function (k) { return k + ' ' + r.porTap[k].rs.toFixed(2); }).join('; ') : '' });
    feito.push('Sistema: ' + v.id + ' ATIVA.');
    feito = feito.concat(Roam_gravarControle(a.periodo, a.valor, !!a.controle.criarBloco));
    if (a.etapa === 'FINAL') feito = feito.concat(Roam_gravarDevedor(a.periodo, a.leitura));
    Log_registrar('ROAMING_' + a.etapa, v.id, a.arquivo ? [a.arquivo] : [], a.hash ? [a.hash] : [], 'GRAVADO',
      a.periodo + ' R$ ' + a.valor.toFixed(2) + (a.ativo ? ' (antes ' + a.ativo.etapa + ' R$ ' + Number(a.ativo.valor).toFixed(2) + ')' : '') +
      (payload.motivo ? ' · motivo: ' + payload.motivo : '') + ' · ' + feito.join(' | '));
    return { ok: true, id: v.id, periodo: a.periodo, valor: a.valor, logs: feito };
  } catch (e) {
    Log_registrar('ROAMING_APROVAR', '', [], [], 'ERRO', e.message + (feito.length ? ' · já feito: ' + feito.join(' | ') : ''));
    return { ok: false, erro: e.message + (feito.length ? ' Já gravado antes do erro: ' + feito.join(' ') : '') };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

/** Estorna a versão vigente: ela vira ESTORNADO, a anterior volta a ATIVO e a J do Controle volta (se ainda valer o que o sistema gravou). */
function api_roamingEstornar(id, motivo) {
  var lock = LockService.getScriptLock(), temLock = false;
  try {
    Api_exigirAutorizado();
    if (!id || String(motivo || '').trim().length < 5) return { ok: false, erro: 'Informe o motivo (mínimo 5 caracteres).' };
    if (!lock.tryLock(30000)) return { ok: false, erro: 'Outra gravação está em andamento. Tente de novo em instantes.' };
    temLock = true;
    var l = Roam_lerAba(), p = Roam_planoEstorno(l.regs, String(id));
    if (p.erro) return { ok: false, erro: p.erro };
    l.aba.getRange(p.alvo.linha, ROAM_COL.status + 1).setValue('ESTORNADO');
    l.aba.getRange(p.alvo.linha, ROAM_COL.obs + 1).setValue(('Estorno: ' + String(motivo).trim() + ' · ' + (p.alvo.obs || '')).substring(0, 45000));
    if (p.volta) l.aba.getRange(p.volta.linha, ROAM_COL.status + 1).setValue('ATIVO');
    var logs = [p.alvo.id + ' → ESTORNADO' + (p.volta ? '; ' + p.volta.id + ' → ATIVO' : '; nenhuma versão anterior')];
    var d = Controle_lerSemMemo(), ach = Controle_acharLinha(d, Object.assign({ periodo: p.alvo.periodo }, ROAM_ITEM));
    if (ach.idx !== -1 && Math.abs(Math.abs(Rel_valorControle(d.v[ach.idx][CTRL_COL_J - 1])) - p.alvo.valor) < 0.005) logs = logs.concat(Roam_gravarControle(p.alvo.periodo, p.volta ? p.volta.valor : null, false));
    else logs.push('Controle: J da linha Roaming de ' + p.alvo.periodo + ' mudou depois da gravação (ou não existe): não alterada.');
    if (p.alvo.etapa === 'FINAL') logs.push('Devedor: a aba "Roaming ' + p.alvo.periodo + '" não foi alterada; ajuste à mão se precisar.');
    Log_registrar('ROAMING_ESTORNAR', p.alvo.id, [], [], 'ESTORNADO', String(motivo).trim() + ' · ' + logs.join(' | '));
    return { ok: true, logs: logs };
  } catch (e) {
    Log_registrar('ROAMING_ESTORNAR', String(id || ''), [], [], 'ERRO', e.message);
    return { ok: false, erro: e.message };
  } finally {
    if (temLock) { try { lock.releaseLock(); } catch (x) { /* já liberado */ } }
  }
}

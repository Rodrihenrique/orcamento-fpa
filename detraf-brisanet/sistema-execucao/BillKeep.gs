// ==============================================================================
// BILL & KEEP (desbalanceamento SMP × SMP) — função pura, sem planilha nem Drive.
//
// Reproduz a aba "Desbalanceamento" das planilhas por operadora (VIVO, TIM, CLARO),
// cujas fórmulas são a regra oficial:
//   chave  = CN + EOT Brisanet + EOT da operadora + tarifa
//   F      = minutos do DETRAF da Brisanet (Brisanet credora → operadora devedora)
//   G      = minutos do DETRAF da operadora (operadora credora → Brisanet devedora)
//   I      = H × (F/H − fator)            (H = F + G; fator = 0,5 → I = (F − G) / 2)
//   N      = I × tarifa                    (valor líquido)
//   O      = N / (1 − PIS/COFINS) − N      (gross-up 3,65%)
//   P      = ICMS conforme a regra da operadora (ver BK_icms)
//   Q      = N + O + P                     (arredonda por linha só se a regra mandar)
// Resumo (colunas T:W): por par EOT Brisanet × EOT operadora.
//   'PAR'       → soma o par e decide o sinal (VIVO, CLARO)
//   'PAR_SINAL' → separa positivos e negativos dentro do par (TIM, QUERY ... GROUP BY)
//   'LAC'       → saldo por CN sobre o valor total das linhas do DETRAF (CLARO, arquivo da Claro; ver BK_calcularPorLac)
// regra.linhaSemCn (VIVO): a linha é o par EOT × tarifa, sem abrir por CN (arquivo da VIVO "DESBALANCEAMENTO_TBRA SMP x BRISANET",
//   aba Desbalanceamento: valor bruto = ARRED(líquido / 0,9635; 2) por par × tarifa; conferido em 202611: K 1.296,87 / L −242,53).
// regra.relacionadaTrunca (TIM): linhas em que a operadora é credora seguem o método do arquivo da TIM
//   (truncamento em cada etapa, BK_linhaRelacionadaTrunca), para L bater com o que a TIM cobra.
// K (Bill & Keep Brisanet) = soma dos positivos; L (Relacionada) = soma dos negativos.
// ==============================================================================

function BK_round2(x) { return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }

/** Trunca x ≥ 0 em `casas` decimais (corta, sem arredondar), com folga para ruído de ponto flutuante. */
function BK_trunc(x, casas) { var f = Math.pow(10, casas); return Math.floor(x * f + 1e-7) / f; }
function BK_round(x, casas) { var f = Math.pow(10, casas); return Math.round((x + 1e-12) * f) / f; }

/**
 * Linha em que a OPERADORA é credora, pelo método do arquivo de B&K da TIM (DETRAF_TIM_..._LOC_AAAAMM):
 *   % crédito arredondado em 5 casas; % desbalanceamento = % crédito − fator, truncado em 4 casas;
 *   minutos balanceados = total × % desbalanceamento, truncado em 1 casa;
 *   líquido = minutos × tarifa e PIS/COFINS = líquido / (1 − PIS/COFINS) − líquido, ambos truncados em 2 casas.
 * Conferido com o arquivo da TIM de 202611 (L = −1.903,15). Devolve valores com sinal negativo (a pagar).
 */
function BK_linhaRelacionadaTrunca(g, h, tarifa, fator, pis) {
  var des = BK_trunc(BK_round(g / h, 5) - fator, 4);
  var mb = BK_trunc(h * des, 1), n = BK_trunc(mb * tarifa, 2), o = BK_trunc(n / (1 - pis) - n, 2);
  return { i: -mb, n: -n, o: -o };
}

/** Chave da tarifa sem ruído de ponto flutuante (0,01499 → "14990"). */
function BK_chaveTarifa(t) { return String(Math.round(Number(t) * 1e6)); }

/**
 * ICMS da linha. regra.icms:
 *  'NENHUM' → 0 (VIVO; TIM: "A TIM não cobra o ICMS em nenhum estado da brisanet")
 *  'CLARO'  → se N < 0 e a EOT Brisanet não está em regra.icmsIsentas:
 *             (N + O) / (1 − alíquota da EOT Brisanet) − N; EOT sem alíquota usa 0 (como o XLOOKUP).
 */
function BK_icms(regra, n, o, eotBrisa, aliquotas) {
  if (regra.icms !== 'CLARO') return 0;
  if (!(n < 0) || (regra.icmsIsentas || []).indexOf(eotBrisa) !== -1) return 0;
  var a = aliquotas && aliquotas.hasOwnProperty(eotBrisa) ? Number(aliquotas[eotBrisa]) : 0;
  return (n + o) / (1 - a) - n;
}

/**
 * Calcula o B&K de uma operadora num período.
 *  brisa / op : [{ credora, devedora, cn, tarifa, minutos }] (linhas dos dois DETRAFs)
 *  regra      : { agrupar:'PAR'|'PAR_SINAL'|'LAC', icms:'NENHUM'|'CLARO', arredondarLinha:bool, icmsIsentas:[...], relacionadaTrunca:bool, linhaSemCn:bool }
 *  params     : { fator:0.5, pisCofins:0.0365, aliquotas:{EOT: 0.2} }
 * Devolve { linhas:[...], resumo:[...], k, l, total, eotsSemAliquota:[...] }.
 */
function BK_calcular(brisa, op, regra, params) {
  var fator = Number(params.fator), pis = Number(params.pisCofins), aliq = params.aliquotas || {};
  var chaves = {}, ordem = [];
  var addChave = function (cn, eB, eO, t) {
    cn = String(cn || '').trim(); eB = String(eB || '').trim(); eO = String(eO || '').trim();
    if (!cn || !eB || !eO) return null;
    if (regra.linhaSemCn) cn = 'todos';                             // VIVO: linha = par EOT × tarifa, todos os CNs juntos
    var k = [cn, eB, eO, BK_chaveTarifa(t)].join('|');
    if (!chaves[k]) { chaves[k] = { cn: cn, eotBrisa: eB, eotOp: eO, tarifa: Number(t), f: 0, g: 0, vf: [0, 0, 0, 0], vg: [0, 0, 0, 0] }; ordem.push(k); }
    return chaves[k];
  };
  // vf / vg = [valor total, líquido, PIS/COFINS, ICMS] das linhas do DETRAF (só a regra por LAC usa)
  var somaV = function (v, r) { v[0] += Number(r.bruto) || 0; v[1] += Number(r.liquido) || 0; v[2] += Number(r.pisCofins) || 0; v[3] += Number(r.icms) || 0; };
  (brisa || []).forEach(function (r) { var c = addChave(r.cn, r.credora, r.devedora, r.tarifa); if (c) { c.f += Number(r.minutos) || 0; somaV(c.vf, r); } });
  (op || []).forEach(function (r) { var c = addChave(r.cn, r.devedora, r.credora, r.tarifa); if (c) { c.g += Number(r.minutos) || 0; somaV(c.vg, r); } });

  if (regra.agrupar === 'LAC') return BK_calcularPorLac(ordem.map(function (k) { return chaves[k]; }), regra, params);
  var semAliquota = {};
  var linhas = ordem.map(function (k) {
    var c = chaves[k], h = c.f + c.g;
    var i = h ? h * (c.f / h - fator) : 0;
    var n = i * c.tarifa, o = n / (1 - pis) - n;
    if (regra.relacionadaTrunca && i < 0) { var t = BK_linhaRelacionadaTrunca(c.g, h, c.tarifa, fator, pis); i = t.i; n = t.n; o = t.o; }
    if (regra.icms === 'CLARO' && n < 0 && (regra.icmsIsentas || []).indexOf(c.eotBrisa) === -1 && !aliq.hasOwnProperty(c.eotBrisa)) semAliquota[c.eotBrisa] = true;
    var p = BK_icms(regra, n, o, c.eotBrisa, aliq), q = n + o + p;
    if (regra.arredondarLinha) q = BK_round2(q);
    return { cn: c.cn, eotBrisa: c.eotBrisa, eotOp: c.eotOp, tarifa: c.tarifa,
      minBrisa: Math.round(c.f * 10) / 10, minOp: Math.round(c.g * 10) / 10, minTotal: Math.round(h * 10) / 10,
      minBalanceados: i, pctBrisa: h ? c.f / h * 100 : 0, liquido: n, pisCofins: o, icms: p, total: q };
  }).sort(function (a, b) { return a.eotBrisa === b.eotBrisa ? 0 : (a.eotBrisa < b.eotBrisa ? -1 : 1); });

  var grupos = {}, ordemG = [];
  linhas.forEach(function (l) {
    var sinal = regra.agrupar === 'PAR_SINAL' ? (l.total < 0 ? '-' : '+') : '';
    var k = l.eotBrisa + '|' + l.eotOp + '|' + sinal;
    if (!grupos[k]) { grupos[k] = { eotBrisa: l.eotBrisa, eotOp: l.eotOp, valor: 0 }; ordemG.push(k); }
    grupos[k].valor += l.total;
  });
  var resumo = ordemG.map(function (k) {
    var g = grupos[k], v = regra.arredondarLinha ? BK_round2(g.valor) : g.valor;
    return { credora: v < 0 ? g.eotOp : g.eotBrisa, devedora: v < 0 ? g.eotBrisa : g.eotOp, valor: v,
             lado: v < 0 ? 'Relacionada' : 'Brisanet' };
  });
  var k = 0, l = 0;
  resumo.forEach(function (r) { if (r.valor < 0) l += r.valor; else k += r.valor; });
  return { linhas: linhas, resumo: resumo, k: BK_round2(k), l: BK_round2(l), total: BK_round2(k + l),
           eotsSemAliquota: Object.keys(semAliquota) };
}

// ---- Regra por LAC (CLARO) ------------------------------------------------------
// Método do arquivo "Desbalanceamento Brisanet SMP x Claro AAAAMM" (aba billKeep), conferido em 202611
// (os 15 LACs batem no centavo: K 4.259,58 / L −2.293,01):
//   por LAC (CN), juntando todos os pares de EOT: M = minutos do lado com MAIS minutos, m = do outro lado;
//   valor = valor total (bruto) das linhas do DETRAF desse lado no LAC × (1 − fator × (M + m) / M),
//   arredondado em 2 casas por LAC. Com fator 0,5: valor total × (M − m) / (2 × M).
//   O valor total já traz PIS/COFINS e ICMS como cada operadora cobrou linha a linha no DETRAF,
//   então não há alíquota de ICMS a aplicar aqui. Brisanet com mais minutos → K; operadora → L.

/** UF do código de área (DDD). Só para o rótulo da linha. */
var BK_DDD_UF = { 11: 'SP', 12: 'SP', 13: 'SP', 14: 'SP', 15: 'SP', 16: 'SP', 17: 'SP', 18: 'SP', 19: 'SP', 21: 'RJ', 22: 'RJ', 24: 'RJ', 27: 'ES', 28: 'ES',
  31: 'MG', 32: 'MG', 33: 'MG', 34: 'MG', 35: 'MG', 37: 'MG', 38: 'MG', 41: 'PR', 42: 'PR', 43: 'PR', 44: 'PR', 45: 'PR', 46: 'PR', 47: 'SC', 48: 'SC', 49: 'SC',
  51: 'RS', 53: 'RS', 54: 'RS', 55: 'RS', 61: 'DF', 62: 'GO', 64: 'GO', 63: 'TO', 65: 'MT', 66: 'MT', 67: 'MS', 68: 'AC', 69: 'RO', 71: 'BA', 73: 'BA', 74: 'BA',
  75: 'BA', 77: 'BA', 79: 'SE', 81: 'PE', 87: 'PE', 82: 'AL', 83: 'PB', 84: 'RN', 85: 'CE', 88: 'CE', 86: 'PI', 89: 'PI', 91: 'PA', 93: 'PA', 94: 'PA',
  92: 'AM', 97: 'AM', 95: 'RR', 96: 'AP', 98: 'MA', 99: 'MA' };
function BK_ufDoCn(cn) { return BK_DDD_UF[parseInt(String(cn || '').replace(/\D/g, ''), 10)] || ''; }

/** Resultado por LAC (ver comentário acima). linhasPar: linhas já somadas por CN+EOTs+tarifa (f, g, vf, vg). */
function BK_calcularPorLac(linhasPar, regra, params) {
  var fator = Number(params.fator);
  var lacs = {}, ordem = [], semValor = {};
  linhasPar.forEach(function (c) {
    var l = lacs[c.cn];
    if (!l) { l = lacs[c.cn] = { cn: c.cn, f: 0, g: 0, vf: [0, 0, 0, 0], vg: [0, 0, 0, 0], tarifas: {} }; ordem.push(c.cn); }
    l.f += c.f; l.g += c.g; l.tarifas[c.tarifa] = true;
    for (var x = 0; x < 4; x++) { l.vf[x] += (c.vf || [])[x] || 0; l.vg[x] += (c.vg || [])[x] || 0; }
  });
  ordem.sort(function (a, b) { return Number(a) - Number(b); });
  var linhas = ordem.map(function (cn) {
    var l = lacs[cn], h = l.f + l.g, uf = BK_ufDoCn(cn);
    var brisaMaior = l.f > l.g, M = brisaMaior ? l.f : l.g, v = brisaMaior ? l.vf : l.vg, s = brisaMaior ? 1 : -1;
    var prop = M > 0 && l.f !== l.g ? 1 - fator * h / M : 0;        // parte do valor do lado maior que vira desbalanceamento
    if (prop && !v[0]) semValor['CN ' + cn] = true;                  // linhas sem valor total (detalhe antigo?) → avisa
    var q = s * BK_round2(v[0] * prop), ts = Object.keys(l.tarifas);
    return { cn: cn, eotBrisa: 'CN ' + cn + (uf ? ' (' + uf + ')' : ''), eotOp: 'todas', tarifa: ts.length === 1 ? Number(ts[0]) : 0,
      minBrisa: Math.round(l.f * 10) / 10, minOp: Math.round(l.g * 10) / 10, minTotal: Math.round(h * 10) / 10,
      minBalanceados: h ? h * (l.f / h - fator) : 0, pctBrisa: h ? l.f / h * 100 : 0,
      liquido: s * v[1] * prop, pisCofins: s * v[2] * prop, icms: s * v[3] * prop, total: q, valorLadoMaior: v[0] };
  });
  var resumo = linhas.map(function (x) {
    var rot = 'CN ' + x.cn;
    return { credora: x.total < 0 ? 'operadora · ' + rot : 'brisanet · ' + rot, devedora: x.total < 0 ? 'brisanet' : 'operadora', valor: x.total,
             lado: x.total < 0 ? 'Relacionada' : 'Brisanet' };
  });
  var k = 0, lv = 0;
  linhas.forEach(function (x) { if (x.total < 0) lv += x.total; else k += x.total; });
  return { linhas: linhas, resumo: resumo, k: BK_round2(k), l: BK_round2(lv), total: BK_round2(k + lv), eotsSemAliquota: [],
           lacsSemValor: Object.keys(semValor) };
}

/** Holding (como em Calculo_holding) do par SMP × SMP de cada operadora com B&K. */
function BK_holdingDaOperadora(op) {
  return { VIVO: 'TELEFONICA_MOVEL', TIM: 'TIM_SA', CLARO: 'CLARO' }[op] || '';
}

/** Operadora com B&K a partir da holding (ou '' se não tem B&K). */
function BK_operadoraDaHolding(holding) {
  var n = Calculo_nomeOperadora(holding);
  return (holding === BK_holdingDaOperadora(n)) ? n : '';
}

/** Títulos de bloco (detalhe do sistema) dos dois lados do B&K de uma operadora. */
function BK_blocos(op) {
  var h = BK_holdingDaOperadora(op);
  return {
    brisa: Calculo_tituloBloco({ holding: h, direcao: 'EMISSAO', tipoBrisa: 'SMP', tipoParceiro: 'SMP' }),
    op: Calculo_tituloBloco({ holding: h, direcao: 'RECEBIMENTO', tipoBrisa: 'SMP', tipoParceiro: 'SMP' })
  };
}

/** Registro do parser (Parsers_registroDeColunas) → linha do B&K. */
function BK_linhaDeRegistro(r) {
  var d = r.detalhe || {};
  return { credora: Modelo_normalizarEot(r.eotBilhetagem), devedora: Modelo_normalizarEot(r.eotRelacionada),
           cn: String(d.cn || '').trim(), tarifa: Number(d.tarifa) || 0, minutos: Number(r.minutos) || 0,
           bruto: (Number(r.valorCentavos) || 0) / 100, liquido: Number(d.liquido) || 0, pisCofins: Number(d.piscofins) || 0, icms: Number(d.icms) || 0 };
}

/**
 * Lado brisanet (SMP → SMP, brisanet credora) de uma operadora a partir de arquivos CSV que NÃO passaram
 * pela conferência (ex.: o CSV que a busca da coluna I usou). Mesmo parser e mesmo agrupamento da conferência;
 * só entram as linhas do grupo EMISSAO SMP × SMP da holding da operadora. Arquivo repetido (mesmo hash ou nome) conta uma vez.
 *  arquivos: [{ nome, texto, hash? }]   mapa: Anexo 5 (Eot_carregarMapa)
 * Devolve { linhas, totalCentavos, arquivos:[{nome,hash}], erros:[...] }.
 */
function BK_ladoBrisaDeArquivos(arquivos, op, mapa) {
  var h = BK_holdingDaOperadora(op), linhas = [], total = 0, usados = [], erros = [], vistos = {};
  (arquivos || []).forEach(function (a) {
    var chave = a.hash || a.nome;
    if (vistos[chave]) return;
    vistos[chave] = true;
    var l = Parsers_ler({ nome: a.nome, texto: a.texto, hash: a.hash || '' });
    if (!l.ok) { erros.push(a.nome + ': ' + l.erro); return; }
    var achou = false;
    Calculo_agrupar(l.registros, mapa).grupos.forEach(function (g) {
      if (g.direcao !== 'EMISSAO' || g.tipoBrisa !== 'SMP' || g.tipoParceiro !== 'SMP' || g.holding !== h) return;
      achou = true; total += g.totalCentavos;
      g.registros.forEach(function (r) { linhas.push(BK_linhaDeRegistro(r)); });
    });
    if (achou) usados.push({ nome: a.nome, hash: a.hash || '' });
    else erros.push(a.nome + ': nenhuma linha brisanet SMP → ' + op + ' SMP no arquivo.');
  });
  return { linhas: linhas, totalCentavos: total, arquivos: usados, erros: erros };
}

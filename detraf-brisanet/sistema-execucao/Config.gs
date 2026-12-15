// ==============================================================================
// CONFIGURAÇÃO — único lugar com IDs, nomes de abas e limites.
// Os valores ficam em Propriedades do Script (nunca no código do repositório).
// Preencha uma vez com configurarInicial() (ver README).
// ==============================================================================

var CONFIG_PADRAO = {
  // Nomes de abas (convenção documentada no README)
  ABA_CONTROLE: 'Controle - DETRAF E DEROAM',   // aba da planilha ORIGINAL de Controle (colunas I/J)
  ABA_LANCAMENTOS: 'Lancamentos',
  ABA_LOG: 'Log',
  ABA_MODELO_DETALHE: 'Modelo',   // aba de onde cada AAAAMM do detalhe mensal é copiada
  // Regras de validação
  LIMITE_VARIACAO_PCT: '30',   // aviso se o valor variar mais que isso contra o mês anterior
  TOLERANCIA_TOTAL_CENTAVOS: '1',
  // Bill & Keep (desbalanceamento SMP × SMP) — regra das abas "Desbalanceamento" por operadora
  ABA_BK: 'BillKeep',              // planilha do sistema: um registro por período × operadora (versionado)
  ABA_ICMS_BK: 'ICMS_BK',          // planilha do sistema: alíquota de ICMS por EOT Brisanet (criada na 1ª aprovação)
  BK_FATOR: '0.5',                 // nu_fator_desb
  BK_PIS_COFINS: '0.0365',         // gross-up de PIS/COFINS
  // agrupar: 'PAR' = soma o par de EOTs e decide o sinal; 'PAR_SINAL' = separa + e − dentro do par;
  //   'LAC' = saldo por CN com ICMS por dentro pela UF do CN (regra do arquivo da Claro, 11/12/2026).
  // icms: 'NENHUM' | 'CLARO' (ver BK_icms). arredondarLinha: ROUND(…; 2) por linha e por par.
  BK_REGRAS: JSON.stringify({
    VIVO:  { agrupar: 'PAR',       icms: 'NENHUM', arredondarLinha: true, linhaSemCn: true },
    TIM:   { agrupar: 'PAR_SINAL', icms: 'NENHUM', arredondarLinha: false, relacionadaTrunca: true },
    CLARO: { agrupar: 'LAC',       icms: 'CLARO',  arredondarLinha: false, icmsIsentas: ['J71', 'J72'] }
  }),
  // Semente da aba ICMS_BK ("Praticada Brisanet" da aba ICMS Telecom da planilha da Claro). A aba manda.
  BK_ALIQUOTAS_PADRAO: JSON.stringify([
    ['J76', 'AL', 0.215], ['J75', 'BA', 0.205], ['J72', 'CE', 0.20], ['K12', 'GO', 0.19], ['J77', 'MA', 0.23],
    ['R59', 'MT', 0.19], ['Q39', 'MS', 0.17], ['J73', 'PB', 0.22], ['J74', 'PE', 0.205], ['J79', 'PI', 0.225],
    ['J71', 'RN', 0.20], ['J78', 'SE', 0.19], ['K13', 'DF', 0.20]
  ]),
  // Encontro de contas (coluna R do Controle): pares "tipoBrisanet×tipoRelacionada" somados juntos.
  // Operadora fora da lista = todas as linhas do mês num grupo só (OI, TIM, VIVO, SURF).
  // CLARO: STFC×SMP fica sozinho (a Claro não faz o B&K do DETRAF da brisanet; nós fazemos o dela).
  EC_GRUPOS: JSON.stringify({ CLARO: [['STFC×STFC', 'SMP×STFC'], ['STFC×SMP'], ['SMP×SMS', 'SMP×SMP']] }),
  // Contestações: registro do sistema (planilha do sistema) e aba de protocolos no Controle.
  ABA_CONTESTACOES: 'Contestacoes',
  ABA_CONTEST_REPROVADAS: 'ContestReprovadas',   // contestações recebidas reprovadas na busca (por hash do arquivo)
  ABA_BAS: 'BAs de Contestação',
  // Roaming TIM (Roaming.gs): versões na planilha do sistema; estimativa = MB ÷ divisor × tarifa por GB (até chegar o valor final)
  ABA_ROAMING: 'Roaming',
  ROAMING_DIVISOR_MB: '1024',
  ROAMING_TARIFA_GB: '2.00',
  // Contestações recebidas pela busca no e-mail (ContestRecebida.gs): "OPERADORA|TIPO DE SERVIÇO" → [tipo brisanet, tipo relacionada]
  // da linha do Controle. Tipo novo = erro na prévia até entrar aqui (ou nas Propriedades do Script, mesma chave).
  CR_LINHAS: JSON.stringify({
    'TIM|LOCAL TU_RL': ['STFC', 'SMP/STFC'], 'TIM|LONGA TU_RL': ['STFC', 'SMP/STFC'], 'TIM|LONGA VU_M': ['SMP', 'STFC'],
    'SURF|SMP': ['SMP', 'SMP'], 'VIVO|VU-M': ['SMP', 'STFC'],
    'CLARO|SMP/B&K': ['SMP', 'SMP'], 'CLARO|SMP/SMS': ['SMP', 'SMS'],
    'OI|STFC/TU-RL': ['STFC', 'STFC'], 'OI|SMP LD/VUM': ['SMP', 'STFC']
  }),
  // Solicitação de pagamento (Pagamento.gs): abas na planilha do sistema e limite dos anexos do e-mail
  ABA_PAG_SOLICITACOES: 'Pagamentos',          // um registro por e-mail enviado (duplicidade e selo "solicitado")
  ABA_PAG_BANCOS: 'PagBancos',                 // dados bancários por operadora (a última linha de cada uma vale)
  ABA_PAG_DESTINATARIOS: 'PagDestinatarios',   // destinatários padrão, versionados (a última versão vale)
  PAG_LIMITE_ANEXOS_MB: '20',
  // Envio das contestações da brisanet às operadoras (ContestEnvio.gs); anexos usam o mesmo limite de PAG_LIMITE_ANEXOS_MB
  ABA_CONTEST_ENVIOS: 'ContestEnvios',               // um registro por e-mail enviado (selo "Enviada" e reenvio)
  ABA_CONTEST_DESTINATARIOS: 'ContestDestinatarios', // destinatários por operadora, versionados (a última versão de cada uma vale)
  BAS_COL_ENVIO: '14',                               // coluna da aba BAs de Contestação que recebe a data do envio (14 = N; '0' desliga)
  BAS_CAB_ENVIO: 'ENVIADO À OPERADORA',              // cabeçalho escrito na linha 2 se a coluna estiver sem título
  // Página Pagamentos (Acompanhamento.gs): histórico a partir deste mês, cache dos chamados lidos do Gmail e link do Jira
  PAG_HIST_INICIO: '202605',                         // 1º mês com status de pagamento preenchido no Controle (Rodrigo, 15/12/2026)
  ABA_CHAMADOS: 'Chamados',                          // um registro por chamado FAT/CAP lido do Gmail (abertura, status, programação)
  // Colunas do acompanhamento no Controle (letras). Layout da original conferido em 15/12/2026 (sem a coluna Y extra da TESTE).
  CTRL_COLS_ACOMP: JSON.stringify({ NF_BRISA: 'U', FAT: 'W', FAT_ST: 'X', NF_REL: 'Y', EC_ST: 'Z', PAG_ST: 'AA', CAP: 'AB', PAG_DATA: 'AC', OBS: 'AD' }),
  JIRA_URL_BASE: 'https://assets-brisanet.atlassian.net/browse/',   // mesmo endereço do NF_Ticket.gs; link = base + código
  // Versão registrada no log
  VERSAO_SISTEMA: '0.22.3'
};

var CONFIG_OBRIGATORIAS = [
  'ID_PLANILHA_CONTROLE',  // ORIGINAL "Controle de DETRAF BRISANET 3.0" (só colunas I/J são escritas)
  'ID_PLANILHA_DEVEDOR',   // ORIGINAL "DETRAF Devedor - AAAA" (blocos de RECEBIMENTO por mês)
  'ID_PLANILHA_DETALHE',   // planilha do SISTEMA: abas Lancamentos, Log e AAAAMM (fonte da verdade)
  'ID_PLANILHA_EOT',       // Anexo 5 (mapa EOT → operadora/UF/tipo). Opcional: GID_ABA_EOT
  'ID_PASTA_ORIGINAIS',    // pasta "Originais" no Drive (subpastas <PROVEDOR>/<AAAAMM>)
  'USUARIOS_AUTORIZADOS'   // e-mails separados por vírgula
];

function Config_obter(chave) {
  var v = PropertiesService.getScriptProperties().getProperty(chave);
  if (v !== null && v !== '') return v;
  return CONFIG_PADRAO.hasOwnProperty(chave) ? CONFIG_PADRAO[chave] : '';
}

function Config_faltando() {
  return CONFIG_OBRIGATORIAS.filter(function (k) { return !Config_obter(k); });
}

/**
 * Grava as propriedades. Chame passando os valores no console do editor:
 *   configurarInicial({ID_PLANILHA_CONTROLE:'...', ...})
 * Sem argumento, só confere o que falta. Nunca commite IDs no repositório.
 */
function configurarInicial(valores) {
  if (valores) PropertiesService.getScriptProperties().setProperties(valores, false);
  var faltando = Config_faltando();
  if (faltando.length) throw new Error('Faltam configurações: ' + faltando.join(', '));
  return 'Configuração completa.';
}

function Config_usuarioAutorizado(email) {
  if (!email) return false;
  var lista = Config_obter('USUARIOS_AUTORIZADOS').toLowerCase().split(',')
    .map(function (s) { return s.trim(); }).filter(Boolean);
  return lista.indexOf(String(email).toLowerCase()) !== -1;
}

/** Regras do Bill & Keep por operadora ({VIVO:{...}, TIM:{...}, CLARO:{...}}). */
function Config_regrasBK() {
  try { return JSON.parse(Config_obter('BK_REGRAS')); } catch (e) { throw new Error('BK_REGRAS inválido nas Propriedades do Script: ' + e.message); }
}

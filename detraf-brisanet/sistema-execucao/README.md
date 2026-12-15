# Sistema de execução DETRAF (v0.21.2)

Núcleo em camadas que evolui o Auditor (`../auditor-web-app/`) sem alterá-lo.
Regras de padronização, mapa de EOT, agrupamento e direção foram portadas do `Codigo.gs` do Auditor.

```
Upload → entrada (CSV / ZIP / XLS) → parser → regras/cálculo → conferência
       → aprovação → Lancamentos + detalhe mensal + Controle + original no Drive → Log
```

| Camada | Arquivo | Toca em planilha/Drive? |
|---|---|---|
| Configuração | `Config.gs` | só Propriedades do Script |
| Modelo padrão | `Modelo.gs` | não |
| Entrada (abre ZIP, lê carta RTF) | `Entrada.gs` | não |
| Total da carta CT | `CtTotal.gs` | não |
| Leitura (um parser por formato) | `Parsers.gs` | não |
| Regra de negócio | `Calculo.gs` | não |
| Bill & Keep (K/L) | `BillKeep.gs` | não |
| Validação (erro × aviso) | `Validacao.gs` | não |
| Persistência | `Persistencia.gs` | **sim, só na aprovação** |
| Auditoria | `Log.gs` | aba `Log` |
| Interface | `Api.gs`, `Index.html` | via funções acima |

Telas (menu lateral): Painel (`api_historico`: colunas I/J/K/L da aba Controle, com filtro de ano e Roaming opcional; `api_painel`: pendências e últimos lançamentos), Nova conferência, Relatórios (`api_consulta`, gaveta com GFX; aba "Histórico do Devedor" com `api_devedor`: abas AAAAMM da planilha do Devedor, por provedor e bloco, somado por CN × Tarifa Aplicável e conferido com a linha de total da planilha), Bill & Keep (`api_bk`: aba BillKeep + colunas Bill & Keep do Controle para meses sem registro no sistema), Estornos e Log de auditoria (`api_log`, últimas 500 linhas). Painel, Relatórios, B&K e Log só leem. O Painel diz no card se o valor está com ou sem Roaming.

## Formatos suportados (layouts vistos em arquivos reais, set–out/2026)
| Formato | Como entra | Onde está o total declarado |
|---|---|---|
| CSV TIM/SURF (dentro de ZIP) | servidor abre o ZIP | TIM: carta `_CT.pdf` (texto lido no navegador com pdf.js). SURF: linha `tipo_relatorio = 01` do CSV |
| CSV OI (ZIP, sem cabeçalho, 17 col.) | servidor abre o ZIP | carta `CT_ENVIO_*.rtf` (lida no servidor) |
| CSV Vivo (21 col.) | direto | linha `tipo_relatorio = 01` do CSV |
| XLS Claro (abas `DETRAF` + `RESUMO`) | navegador converte com SheetJS | `RESUMO › Total Geral` |

Valor usado em todos: coluna 14 (valor bruto / total). Total declarado conferido contra a soma das linhas.
PDF de detalhamento não tem parser: só apareceram cartas e logs em PDF, e o texto delas é extraído no navegador. PDF escaneado exigiria OCR.

## Planilhas e pastas
Três planilhas + Drive. O sistema **se adapta ao modelo das originais** (sem identidade visual brisanet nelas).
- **Controle de DETRAF BRISANET 3.0** (original): só a aba `Controle - DETRAF E DEROAM`, só colunas `I` (Detraf brisanet, a receber, positivo), `J` (Detraf relacionada, a pagar, negativo), `K`/`L` (Bill & Keep brisanet / relacionada, só nas linhas VIVO, TIM e CLARO SMP→SMP) e `F` (Data = data da aprovação, só nas linhas gravadas), só em linhas que já existem ou no bloco do mês criado pelo sistema (ver "Mês novo"); E, Q, S, T e demais colunas não são tocadas. O estorno não altera a coluna F.
- **DETRAF Devedor - AAAA** (original): aba `AAAAMM`, blocos de RECEBIMENTO (`OPERADORA TIPO - BRISANET TIPO`). Cada bloco é reescrito a partir do detalhe ativo do sistema (linhas de dados + `=SUM` no total). Bloco que o sistema não toca fica intacto. Bloco inexistente é criado no fim da aba (cores observadas da planilha); aba do mês inexistente é criada copiando a aba do mês anterior, com os blocos esvaziados. Roaming fora do escopo.
- **Planilha do sistema** (`ID_PLANILHA_DETALHE`; crie uma vazia): abas `Lancamentos` (histórico versionado), `Log`, `BillKeep` (um registro por período × operadora, versionado), `ICMS_BK` (alíquota de ICMS por EOT brisanet, criada na 1ª aprovação com a semente da aba ICMS Telecom da planilha da Claro; **a aba manda**, edite lá) e `AAAAMM` (detalhe completo com Bloco, Lote, Versão, Status = fonte da verdade, também do que não tem destino original, como EMISSAO).
- **Drive**: `Originais/<OPERADORA>/<Detraf Credor | Detraf Devedor>/<AAAAMM>/<nome original>` (Credor = brisanet cobra, EMISSAO; Devedor = operadora cobra, RECEBIMENTO; arquivo com as duas direções vai para `Detraf Credor e Devedor`) com o arquivo intacto; o SHA-256 fica na descrição do arquivo (`sha256:<hash>`), o que garante a idempotência e a busca da Consulta. Nome repetido com conteúdo diferente ganha ` (2)`. Cargas antigas (com prefixo `<hash8>_` ou sem a subpasta Credor/Devedor) continuam sendo achadas. PROVEDOR = nome curto da operadora dos grupos do arquivo (CLARO, VIVO, TIM, OI, SURF…); arquivo com mais de uma: `CLARO+TIM`; sem linha válida: `SEM_PROVEDOR`. A Consulta também acha originais antigos em `Originais/AAAAMM`.

## Convenções
- `Lancamentos`: uma linha por grupo aprovado. Status `ATIVO` → `SUBSTITUIDO` (nova versão) ou `ESTORNADO`. Nunca apaga linha.
- Chave única: `AAAAMM|tipoBrisanet|tipoParceiro|holding|direcao`. Idempotência: SHA-256 do arquivo original.
- Controle: a conferência **simula** a gravação (`Controle_planejar`). Bloco do mês ausente = aviso ("li e aceito") e o bloco é criado na aprovação; linha ausente no mês-modelo, ou nenhum mês anterior = erro (bloqueia). Célula com valor que não veio do sistema (digitado à mão) = aviso "li e aceito" antes de sobrescrever. Período digitado errado na coluna G (ex.: `2026011`) é reconhecido por ano + nome do mês, com aviso. Fórmula do usuário é preservada se o valor não muda.
- Devedor: bloco reconhecido por operadora + tipo da relacionada (quando o título tem) + tipo brisanet; "TIM SA - BRISANET SMP" (sem tipo) aceita qualquer tipo exceto SMS.
- Estorno: marca `ESTORNADO` em Lancamentos e detalhe e **reativa a versão anterior** de cada chave (a `SUBSTITUIDO` de maior versão abaixo da estornada volta a `ATIVO`, com observação "Reativado pelo estorno do lote X"). Controle volta à soma dos lançamentos ATIVOS (incluindo a reativada) só se a célula ainda vale o que o sistema gravou; blocos do Devedor são reescritos a partir do detalhe ATIVO.
- Operadora (Anexo 5, coluna B): decidida pela **primeira palavra** do Nome Fantasia (`Oi S.A` → OI, `Tim` → TIM, `Claro SMP - SP1` → CLARO, `Telefônica`/`Vivo` → VIVO, `Surf Telecom` → SURF). Nomes como "Goiás Telecom", "Voicecorp", "Ótima" ou "WGO" ficam com o próprio nome (antes caíam em OI/TIM por busca de trecho).
- Dinheiro em centavos inteiros no cálculo; fuso `America/Sao_Paulo`.

## Painel (v0.9.0)
- Filtros: Ano, Operadora, Serviço (SMP, STFC, SMS, Roaming; Roaming desligado por padrão) e meses. Serviço da linha do Controle: Roaming; SMS quando a relacionada é SMS (SMP → SMS); senão o tipo brisanet. Com uma operadora escolhida, o gráfico "por operadora" mostra os tipos de DETRAF dela.
- Pendências: mês mais recente do Controle. Um DETRAF (A receber = I, A pagar = J, B&K = K/L nas linhas SMP → SMP de VIVO/TIM/CLARO) é esperado se tinha valor no mês anterior e fica concluído quando a célula do mês tem valor. Respeita os filtros.
- Bill & Keep: cada operadora mostra a contestação das colunas M–P da linha SMP → SMP e o saldo após contestação (retenção "Sim" entra, como na coluna Q). "Registrar" abre o formulário de Contestações já no mês e na linha.
- Relatórios › Histórico do Devedor: tarifa(s) aplicável(is) no cabeçalho de cada bloco.

## v0.22.3 — Pagamentos: colunas do Controle sem a coluna Y extra
- Rodrigo apagou a coluna Y da TESTE (não existe na original). Layout agora: U NF brisanet · V Data · W FAT · X Status · Y NF relacionada ·
  Z Status do E.C. · AA Status do pagamento · AB CAP · AC Data · AD Observações.
- As letras ficam em `CTRL_COLS_ACOMP` (Config/Propriedades), não mais fixas no código. Antes de ler ou gravar, o sistema confere o cabeçalho
  da linha 2; se não bater, para com mensagem (nada é gravado em coluna errada).

## v0.22.2 — Pagamentos: data do Controle vale como pago + alerta de NF
- Casos antigos (e-mail manual): se a data do pagamento no Controle (AD) já passou, o encontro conta como pago/recebido mesmo com o status (AB) sem FINALIZADO.
  Data futura = "Programado". Essa data não gera gravação na prévia.
- Alerta "NF pendente" nos já pagos: a pagar = nota da operadora (Z) PENDENTE; a receber = nota da brisanet (U) PENDENTE/SOLICITADA. Contador no histórico.

## v0.22.1 — Pagamentos: expandir e recolher
- Histórico: linha do mês abre e fecha; botões Expandir todos / Recolher todos.
- Encontro único com 3+ pares: a linha da operadora abre os pares (valor do par, status, FAT ou CAP e data). Vale também em Solicitações recentes e Pendentes.

## v0.22.0 — Página Pagamentos (a pagar e a receber, esboço v35)
- Menu novo **Pagamentos** (`Acompanhamento.gs`). Abas **A pagar** e **A receber**, um item por encontro do grupo (sinal do encontro de contas), desde `PAG_HIST_INICIO` (202605).
- A pagar: solicitações recentes com etapas Pedido enviado → Chamado aberto → Programado → Pago, e histórico (CAP, data, observação do Controle).
  "Pago" = AB FINALIZADO ou data de "Organizado para pagamento no dia dd/mm/aaaa" já chegou (conversa do CAP no Gmail).
- A receber: pendentes (Fatura → E.C. enviado → Recebido), FATs e dias em aberto desde a abertura do chamado FAT. "Recebido" = AB FINALIZADO (a confirmar).
- **Buscar atualizações** (roda sozinha na 1ª abertura): respostas dos e-mails de pagamento, conversas FAT (regras do `automacao-planilha/NF_Ticket.gs`
  corrigidas: W/X, só aba do Controle, `after:` do mês mais antigo em aberto, FAT preenchido nunca trocado, status só avança) e conversas dos CAP em aberto.
  Mostra a **prévia**; o Controle (W, X, AC, AD, AB) só muda em **Gravar**, com lock, conferência célula a célula e Log `ACOMP_GRAVAR`.
- Aba nova `Chamados` na planilha do sistema (cache do Gmail: abertura, status, programação). Config: `PAG_HIST_INICIO`, `ABA_CHAMADOS`, `JIRA_URL_BASE`.
- O card "Pagamentos do mês" saiu de Contestações (o botão Solicitar pagamento e o selo continuam lá).

## v0.21.2 — "só alerta" vira "sem retenção"
- Textos da tela trocados a pedido do Rodrigo: formulário de contestação ("Não (sem retenção)"), cartões do B&K e Relatórios (selo "sem retenção") e detalhe das contestações recebidas ("sem retenção: não muda o encontro de contas"). Só texto; a regra não muda.

## v0.21.1 — Relatórios e Log com paginação (esboço v34-paginacao)
- Paginação nas duas telas: 10, 25, 50 ou 100 por página (escolha salva no navegador); filtro novo volta para a página 1.
- Cartão único com filtros, faixa de resumo (totais do filtro), tabela e rodapé de páginas; botão Limpar filtros.
- Baixar CSV continua exportando tudo o que está filtrado.

## v0.21.0 — Pagamentos do mês: retorno do chamado (esboço v34)
- Card "Pagamentos do mês" na página Contestações: um e-mail de pagamento por linha, etapas E-mail enviado → Chamado aberto → Pago (Pago fica para depois), chamado CAP-nnnnnn com link, valor do chamado (aviso "valor difere" se ≠ solicitado) e última resposta da conversa (pedidos de correção).
- Busca automática das respostas ao abrir o mês (uma vez) e botão "Buscar respostas" (`api_pagamentoRespostas`). A conversa é guardada no envio (`thread_id`); envios antigos são achados pelo assunto nos enviados. Lê só a caixa de quem usa o sistema.
- Aba `Pagamentos` ganha colunas no fim: thread_id, chamado, chamado_link, chamado_valor, chamado_data, chamado_por, respostas, ultima_resposta, busca_data (abas antigas recebem o cabeçalho sozinhas). Log `PAGAMENTO_CHAMADO` quando um chamado novo é lido. Nada vai para o Controle.

## v0.20.2 — Contestação por e-mail: modelo oficial e só CLARO
- Só a CLARO recebe a nossa contestação por e-mail (`CE_OPERADORAS`); as outras operadoras aparecem como "via GFX" e não têm botão.
- Texto = modelo oficial (e-mail de 08/12/2026): abertura com o valor e o valor por extenso em negrito, quadro Valor Contestado / com Retenção / sem Retenção, justificativa (PIS/COFINS, Parecer SEI 14483/2021/ME, Ato COTEPE 79/22), "Atenciosamente,".
- Assunto: "Contestação – CLARO STFC x BRISANET SMP – NOVEMBRO 2026 - PIS, COFINS e ICMS"; o motivo do fim é um campo do modal.

## v0.20.1 — Envio das nossas contestações à operadora
- Página Contestações: botão "Enviar contestações (n)" no card de cada operadora (um e-mail com os protocolos da brisanet do mês ainda não enviados) e coluna "Envio à operadora" na lista (botão por protocolo; depois do envio vira o selo "✓ Enviada dd/mm", que reabre para reenvio com confirmação).
- Modal na casca .mail-*: destinatários POR OPERADORA (salvar como padrão da operadora), protocolos do e-mail, anexos (CDRs/planilhas), prévia com tabela protocolo/linha/período/valor/retenção/observação e total.
- Servidor `ContestEnvio.gs`: relê o cadastro na hora de enviar, envia pelo Gmail de quem usa, registra em `ContestEnvios`, destinatários em `ContestDestinatarios` (versionados por operadora), Log `CONTESTACAO_ENVIADA` e grava a data na coluna N ("ENVIADO À OPERADORA") da aba BAs de Contestação.
- Texto e assunto do e-mail ainda PROVISÓRIOS (`CE_TEXTOS_PADRAO`): trocar pelo modelo oficial.

## v0.20.0 — Modal de e-mail novo (esboço v33), casca genérica .mail-*
- Duas colunas: à esquerda as etapas numeradas (Destinatários, Pagamento, Dados bancários, Anexos) com ✓ quando completas; à direita a prévia do e-mail como sai (De/Para, assunto editável, textos editáveis no próprio corpo). Destinatários recolhidos ("+N"), anexos por arrastar ou escolher, valor em destaque no cabeçalho, checks no rodapé.
- Casca reutilizável no Index.html: `mailAbrir`, `mailFechar`, `mailRedesenhar`, `mailMsg`, `mailChecks`, `mailSecao`, `mailCampo`, `mailInput`, `mailSwitch`, `mailDestinatarios`, `mailLerLista`, `mailTexto`, `mailAnexos`, `mailPrevia`, `mailParaTexto` (DOM `#mailModal`). O Solicitar pagamento usa essa casca; o envio de contestação vai usar a mesma.
- Corpo do e-mail: valor e vencimento num quadro de resumo; dados bancários e observação em blocos.

## v0.19.4 — botões de Solicitar pagamento não abriam
- Depois do 1º envio, o Sheets converteu o vencimento ("07/12/2026") da aba `Pagamentos` em data; resposta com Date chega como null pelo google.script.run, o cadastro não carregava e o clique não fazia nada. Agora toda data da aba volta como texto, o vencimento é gravado como texto e, se o cadastro não carregar, o clique tenta de novo e mostra o erro no topo da página.

## v0.19.3 — modal de pagamento com botão de expandir
- Ícone ao lado de "Fechar" amplia o modal para quase a tela toda; clicar de novo volta ao tamanho normal.

## v0.19.2 — e-mail de pagamento sem assinatura no corpo
- 1º envio real OK (Rodrigo, 14/12). O campo de assinatura saiu do modal e do corpo: cada usuário envia do próprio Gmail.

## v0.19.1 — "Solicitar pagamento do líquido"
- Decisão do Rodrigo (14/12): o botão do cabeçalho da operadora pede o **líquido** (soma de todos os grupos, inclusive os a favor da brisanet) num e-mail só. É exceção; o normal é pedir cada grupo pelo botão do "Encontro do grupo". Desativado se o líquido for ≥ 0. Duplicidade: conflita com qualquer grupo já pedido no mês.

## v0.19.0 — Solicitar pagamento (página Contestações, esboço v32)
- Botão **Solicitar pagamento** no cabeçalho de cada operadora (todos os grupos de encontro de contas a pagar dela num e-mail; grupo com saldo a favor da brisanet fica fora e aparece no aviso) e em cada linha "Encontro do grupo" (só aquele grupo). Saldo ≥ 0 = botão desativado.
- O modal monta o e-mail no padrão usado hoje: assunto `[PAGAMENTO] <vencimento> - DETRAF: BRISANET <tipos> X <OPERADORA> <tipos> - MM/AAAA`, textos editáveis, valor do depósito, tabela com as colunas do Controle (Owner até Encontro de Contas, cores da planilha), observação opcional (sem NF), dados bancários, anexos escolhidos no computador (até `PAG_LIMITE_ANEXOS_MB`, padrão 20 MB).
- **Envia direto** pelo Gmail de quem usa o sistema (`GmailApp.sendEmail`, escopo `mail.google.com` que já existia). O servidor refaz o encontro a partir do Controle e recusa se o valor mudou desde que a página abriu.
- Planilha do sistema: `Pagamentos` (um registro por envio; duplicidade = mesmo mês + operadora + grupo já ENVIADO → pede confirmação, e a tela mostra o selo "solicitado dd/mm"), `PagBancos` (cadastro bancário por operadora; nova linha só quando muda, a última vale), `PagDestinatarios` (lista padrão versionada; "Salvar estes como padrão" no modal; o campo aceita colar "Nome <email>, …"). E-mails e dados bancários não ficam no código. Log: `PAGAMENTO_SOLICITADO`, `PAGAMENTO_DESTINATARIOS`.
- Testes: `node tests/pagamento.cjs` (OI 10/2026 = R$ 1.904,87 do e-mail real; CLARO −10.429,30 / 1.529,46 / 1.966,62).

## v0.18.1 — CLARO: carta de SMS com assunto só "SMP"
- A carta CT-GNI-7490/2026 (SMS, 11/2026) traz no "Assunto:" só "Claro SMP X BRISANET SMP"; o serviço está no texto ("... para o serviço SMS"). Agora: assunto da carta só "SMP" → tipo pelo texto ("para o serviço SMS/B&K"); sem isso, pelo assunto do e-mail (CLARO_SMS → SMP/SMS, senão SMP/B&K, com aviso). A palavra "SMS" solta no corpo não é usada (a carta do B&K também tem "BRISANET SMP/SMS").

## v0.18.0 — Divergência nas contestações recebidas: aceitar ou reprovar (esboço v29)
- Dados que não batem e podem ser erro de digitação deixam de travar: o item fica **Divergência** (laranja) e mostra as opções com a origem de cada uma. VALOR: corpo × arquivo, total × soma das linhas (EOT/UF), número × extenso (CLARO), salvo × recálculo (SURF), Diferença VB × BRISANET − TBRA (VIVO). RETENÇÃO: corpo × planilha (OI), assunto × carta (CLARO), tabela × frase, carta com "com" e "sem". CONFERÊNCIA (só aceitar): assunto × tipo do arquivo, com + sem ≠ contestado.
- O usuário escolhe o que vale e marca "li e aceito" (cobre também os avisos do item). A escolha vai para a observação da contestação e para o Log ("DIVERGÊNCIA ACEITA"). Na aprovação o servidor confere de novo: escolha fora das opções ou sem aceite = não grava.
- **Reprovar e pedir novo envio** (em divergência e em erro): nada vai para o Controle; registra na aba `ContestReprovadas` da planilha do sistema (por hash do arquivo) e no Log (`CONTEST_REPROVADA`), e cria um **rascunho** de resposta a todos na conversa da operadora (não envia). Nas próximas buscas o mesmo arquivo aparece como "Aguardando novo envio"; arquivo novo entra normal. "Desfazer reprovação" marca a linha como DESFEITA (Log `CONTEST_REPROVACAO_DESFEITA`).
- Continuam travando: mês diferente do período, protocolo/aba/total não achados, linha sem configuração, valor zerado, parte com e parte sem retenção, contestação já cadastrada.
- Config: `ABA_CONTEST_REPROVADAS`.

## v0.17.0 — Contestação recebida da OI pela busca no e-mail
- E-mails "Contestação OI_SA x BRISANET - STFC/TU-RL - Outubro/2026" e "Contestação OI_SA x BRISANET_MOVEL - SMP LD/VUM - Outubro/2026" (mês = período). Consulta: CONTESTAÇÃO no assunto + anexo zip ("OI_SA" e "BRISANET_MOVEL" vêm emendados por "_" e o Gmail não separa).
- ZIP: xls "CO-BRISANET…" (aba CONTESTACAO) + carta CT .rtf (+ CSV da expectativa, não usado). Valor = linha "Total Geral" da coluna Valor Contestado, conferida com a soma das UFs; cada UF tem que fechar com + sem retenção = contestado. Tipo = Categoria/Remuneração (um só por planilha) e tem que aparecer no assunto. Protocolo = nº da carta no .rtf (ex.: CT/OI/GRFO/03766/2026).
- Retenção: tabela do corpo do e-mail, conferida com as colunas Com/Sem Retenção da planilha (diferença = erro). Parte com e parte sem = erro (cadastrar pela tela Contestações).
- Linhas: STFC/TU-RL → STFC / OI / STFC; SMP LD/VUM → SMP / OI / STFC. 10/2026 (referência): 130,89 Sim (O115) e 931,33 Sim (O116).

## v0.16.0 — Contestação recebida da CLARO pela busca no e-mail
- E-mails "DETRAF BRISANET MOVEL - CLARO LOCAL - SETEMBRO/ 2026 - CARTA CONTESTAÇÃO COM RETENÇÃO" (B&K) e "DETRAF BRISANET_MOVEL - CLARO_SMS - setembro / 2026 - CARTA CONTESTAÇÃO …" (SMS). O mês do assunto é o período (o corpo da carta cita o mês do tráfego, um antes, e é ignorado). Consulta própria: assunto com CARTA + CONTESTAÇÃO e anexo PDF (sem a palavra CLARO, porque "CLARO_SMS" vem emendado por "_").
- Só vem a carta CT em PDF, com texto (sem OCR). O texto sai no navegador (pdf.js, que quebra letras e dígitos com espaços) e é lido no servidor sem espaços: protocolo "CT-GNI-7460/2026", tipo e mês pelo "Assunto:" da carta, "Valor para Contestação Com|Sem Retenção: R$ X (extenso)". O valor tem que bater com o extenso (extenso ilegível = aviso). Mais de um valor na carta = erro.
- O assunto do e-mail tem que concordar com a carta (SMS × B&K; COM × SEM retenção).
- Linhas: SMP/B&K → SMP / CLARO / SMP; SMP/SMS → SMP / CLARO / SMS (`CR_LINHAS`). 09/2026 (referência): CT-GNI-7460/2026 9.292,00 Sim (O93) e CT-GNI-7459/2026 706,38 Sim (O92).

## v0.15.1 — carta da VIVO: "Argumento inválido: ContentType"
- O Gmail entrega o .docx com o tipo do Word e o `Utilities.unzip` só aceita `application/zip`. A cópia do anexo agora é marcada como zip antes de abrir (o original salvo no Drive não muda). O teste simula essa recusa.

## v0.15.0 — Contestação recebida da VIVO pela busca no e-mail
- E-mail "CONTESTAÇÃO TBRA X BRISANET - MM.AAAA" (MM.AAAA = período). Consulta própria no Gmail (assunto com TBRA/VIVO/TELEFONICA), recebidos do mês seguinte ao período até 3 meses depois; o período é conferido no assunto, na base e na carta.
- Valor: aba **Contest** da base xlsx, bloco **VU-M**: soma da coluna **Diferença VB** por EOT (negativa desconta), conferida linha a linha com BRISANET VB − TBRA VB e no total com TOTAL BRISANET VB − TOTAL TBRA VB. Bloco além do VU-M = erro (ainda não configurado). 10/2026 (referência): 585,22 = EOT 39 2,93 + 70 22,55 + 78 4,82 + 452 554,92.
- Retenção e protocolo: da **carta CT (.docx)** — "SEM RETENÇÃO" = Não, "COM RETENÇÃO" = Sim, as duas = erro; protocolo = nº da CT (ex.: CT-374-2026). O valor da carta é imagem e não é lido. E-mail sem .docx = erro. O corpo do e-mail não traz valor nem retenção (sem aviso por isso).
- Linha do Controle: SMP / VIVO / STFC (`CR_LINHAS` 'VIVO|VU-M'). A carta também vai para o Drive (`Originais/VIVO/Contestação/AAAAMM`).

## v0.14.4 — operadoras com cor, subtítulos e botão de informação (esboços v26–v28)
- Operadora com ponto na cor (e faixa colorida em Pendências, Contestações e cartões do B&K), como em "Valores por operadora".
- Subtítulos das páginas e cartões reescritos para o usuário, sem citar colunas da planilha (as notas "Fonte" continuam).
- Botão (i) no canto superior direito dos cartões sem subtexto, com a explicação ao passar o mouse.

## v0.14.3 — carregamento do Painel (esboço v25)
- 1ª leitura: esqueleto (filtros, indicadores, tabela) no lugar do "Carregando…"; Pendências e filtros só aparecem com conteúdo; topo com esqueleto do usuário.
- Atualizar: conteúdo fica esmaecido e o ícone do botão gira (sem "Lendo a aba Controle…").
- Falha na 1ª leitura: cartão "Não consegui ler a aba Controle." com o motivo e "Tentar de novo".

## v0.14.2 — retenção da SURF lida errado (gravou "Não")
- No e-mail real, cada célula da tabela "Valor Contestado | Valor com Retenção | Valor sem Retenção" tem `<p>`/`<span>` dentro; a v0.14.1 lia o corpo por linhas de texto, a célula quebrava a linha e a tabela não era achada. Aí caía na frase, e a busca genérica por "sem retenção" achava o **cabeçalho** "Valor sem Retenção" antes de "com retenção" → "Não".
- Agora a tabela é lida pelas tags `<tr>`/`<td>`; a frase só vale na forma "contestação de R$ X (...) com/sem retenção" (TIM: "não serão retidos"/"serão retidos"). Tabela e frase divergentes = erro na prévia.
- Registro já gravado com "Não" (SURF-202611-SMP): corrigir pela tela Contestações → Editar → Retenção Sim (versão 2; a 1 fica SUBSTITUIDO; P150 → Sim; Log).

## v0.14.1 — SURF não era achada na busca
- O assunto da SURF vem emendado por "_" ("Contestação_Surf_DETRAF_SMP_BRISANET_122026") e o Gmail não separa palavras no "_": `subject:(BRISANET)` não casava. A SURF tem consulta própria ("Surf" + anexo xlsx + datas); o assunto continua conferido no código.
- Fim da aprovação: o total separa DETRAF (I/J) e contestações recebidas (O). Antes mostrava "R$ 0,00" quando só havia contestações.

## v0.14.0 — Contestações recebidas pela busca no e-mail (esboço v24)
- A busca no e-mail da Nova conferência ganha o bloco **Contestações recebidas** (lado relacionada: coluna O = valor negativo, P = retenção). Grava no **Aprovar** pelo cadastro de contestações que já existe (`Contestacao.gs`): aba `Contestacoes` (versão, EM ESPERA), O/P do Controle, original no Drive (`Originais/<OP>/Contestação/AAAAMM`) e Log `CONTEST_RECEBIDA`. Código em `ContestRecebida.gs`.
- E-mails: TIM "CONTESTAÇÃO - TIM S.A E BRISANET … - CICLO [MMAAAA]" (ciclo = período; ZIP com o xlsx do formulário + carta PDF). SURF "Contestação_Surf_DETRAF_SMP_BRISANET_MMAAAA" (mês do envio = período + 1). Busca: recebidos entre o mês seguinte ao período e 2 meses depois; o período é confirmado dentro do arquivo.
- Valor: TIM = TOTAL CONTESTADO da aba FORMULÁRIO, conferido com a soma da DIFERENÇA VALOR por EOT. SURF = recálculo da planilha (as fórmulas vêm sem valor salvo): por par credora × devedora, MAX(0, faturado brisanet − Σ expectativa Surf (líquido + PIS/COFINS + ICMS)). Nos dois, o valor do corpo do e-mail tem que bater (senão erro).
- Retenção: do corpo do e-mail (TIM: "não serão retidos" = Não; SURF: tabela com/sem retenção). Se o e-mail não disser, a prévia pede a escolha. Parte com e parte sem retenção = erro (cadastrar na tela Contestações).
- Linha do Controle pelo tipo de serviço (`CR_LINHAS` no Config): TIM LOCAL/LONGA TU_RL → STFC / TIM / SMP/STFC (as duas somam); TIM LONGA VU_M → SMP / TIM / STFC; SURF → SMP / SURF / SMP. Tipo novo = erro até entrar no mapa.
- Idempotência: protocolo = número da CT (TIM) ou `SURF-AAAAMM-SMP`; protocolo já cadastrado aparece como Já no sistema. Na aprovação, cada item é conferido de novo (hash do anexo e valor iguais aos da prévia); o que for pulado não entra na soma da linha.
- 202611 (arquivos reais): CT-8265 5.174,30 + CT-8266 1.037,57 → O = −6.211,87 (Não); CT-8267 4.363,27 → O = −4.363,27 (Não); SURF 3.038,18 → O = −3.038,18 (Sim). Testes: `node tests/contestRecebida.cjs`.

## v0.13.5 — B&K VIVO exato (linha por par EOT × tarifa)
- Arquivo da VIVO "DESBALANCEAMENTO_TBRA SMP x BRISANET - 202611" (aba Desbalanceamento): a linha é o par EOT × tarifa, sem abrir por CN; bruto = ARRED(líquido / 0,9635; 2) por linha; soma por par.
- A planilha Desbalanceamento abria por CN e arredondava cada pedaço: K 1.296,89. Agora `BK_REGRAS.VIVO.linhaSemCn = true` → K 1.296,87 / L −242,53, igual à VIVO. TIM e CLARO não mudam. Se `BK_REGRAS` estiver nas Propriedades do Script, incluir a chave lá também.

## v0.13.4 — B&K CLARO exato (valor total do DETRAF)
- A Claro não usa minutos × tarifa: por LAC (CN), o lado com mais minutos (M) é credor e o valor = Σ **valor total** das linhas do DETRAF desse lado no LAC × (M − m) / (2 × M), arredondado em 2 casas por LAC. O ICMS já vem embutido no valor total do DETRAF da Claro (a alíquota por UF deixa de ser usada).
- Conferido com o arquivo da Claro 202611 (aba billKeep): os 15 LACs batem no centavo; K 4.259,58 / L −2.293,01 (v0.13.3 dava K 4.259,48).
- Linhas do B&K passam a levar valor total, líquido, PIS/COFINS e ICMS (`Persist_linhaBK`, `BK_linhaDeRegistro`). LAC sem valor total → aviso `BK_SEM_VALOR`.

## v0.13.3 — B&K CLARO pela regra do arquivo da Claro
- Arquivo "Desbalanceamento Brisanet SMP x Claro 202611" (aba billKeep): saldo **por LAC (CN)**, juntando todos os pares de EOT; total = líquido / (1 − 3,65% − ICMS), "por dentro"; ICMS só nos LACs em que a Claro recebe, pela UF do CN; CE/RN (UFs de J72/J71) isentos. LAC positivo → K, negativo → L.
- Conferido com os minutos do arquivo: L 2.293,01 (igual); K 4.259,48 × 4.259,58 da Claro (a Claro arredonda linhas internas que o arquivo não mostra; LACs 74/75/79/82).
- `BK_REGRAS.CLARO.agrupar = 'LAC'` (BK_calcularPorLac; UF pelo DDD em BK_DDD_UF; alíquota por UF da aba ICMS_BK). Semente PB passa a 22% (a aba ICMS_BK manda: trocar lá se já existir). Decisão do Rodrigo em 11/12: K e L pela regra da Claro.

## v0.13.2 — B&K TIM: L pelo método do arquivo da TIM
- A TIM trunca em cada etapa (% crédito arredondado em 5 casas; % desbalanceamento truncado em 4; minutos balanceados truncados em 1; líquido e PIS/COFINS truncados em 2). Conferido com `DETRAF_TIM_SMP_X_BRISANET_SMP_SMP_SMP_LOC_112026_V00.xlsx`: L 202611 = −1.903,15 (antes −1.903,33, igual à planilha Desbalanceamento).
- Só as linhas em que a TIM é credora (coluna L). K continua pela planilha (decisão do Rodrigo em 11/12). Regra `relacionadaTrunca: true` em `BK_REGRAS.TIM`; se `BK_REGRAS` estiver nas Propriedades do Script, incluir a chave lá também.

## v0.13.1 — Roaming TIM pela busca no e-mail (esboço v23)
- Sem página própria (a página "Roaming TIM" da v0.13.0 saiu a pedido do Rodrigo). O Roaming é mais uma linha na tabela da **busca no e-mail** da Nova conferência e grava junto no **Aprovar**: coluna J (negativo) e F da linha BRISANET / ROAMING / TIM do Controle, versão na aba `Roaming` do sistema, original no Drive (Originais/TIM/Detraf Devedor/AAAAMM) e Log.
- E-mails: **valor final** = assunto "DECLARAÇÃO ROAMING NACIONAL GSM BRISANET - MÊS/AAAA" com o Excel "AAAAMM_DECLARACAO ROAMING - BRABR_BRISANET" (Grand Total R$ do Resumo; confere soma dos TAP files e total por UF; cria a aba "Roaming AAAAMM" no Devedor). **Estimativa** = "(Fwd:) TRAFFIC OVERVIEW LAST MONTH" com o .txt (UTF-16, número americano), recebido no mês seguinte ao período (o assunto não tem o mês): Total MB ÷ `ROAMING_DIVISOR_MB` (1024) × `ROAMING_TARIFA_GB` (2,00). Achou a declaração → final; só o txt → estimativa.
- O Excel é lido no navegador (SheetJS, todas as abas a partir de A1) e conferido no servidor (`api_autoRoaming`); o Aprovar pega o anexo pela mensagem achada e confere hash e valor de novo.
- Versões: ESTIMADO / FINAL / MANUAL × ATIVO / SUBSTITUIDO / ESTORNADO. Final troca a estimativa com "li e aceito" (mostra a diferença). Arquivo já aprovado = "Já no sistema". txt depois do final = "Já no sistema" (não substitui).
- **Corrigir** (detalhe da linha Roaming): valor + motivo → versão MANUAL, inclusive depois do final (`api_autoRoamingCorrigir`).
- **Estorno**: tela Estornos com o código da versão (ex.: ROAM-202611-v2). A versão anterior volta e a J volta se ainda valer o que o sistema gravou; a aba Roaming do Devedor não é mexida.
- Avisos: substitui versão vigente, J digitada à mão, variação acima de `LIMITE_VARIACAO_PCT`, TAP code fora de BRACS/BRARN/BRASP, aba Roaming já existente no Devedor (é renomeada, nunca apagada).

## v0.12.0 — Painel: valores por operadora (mês e acumulado do ano)
- Cartão "Valores por operadora" no Painel, abaixo dos indicadores: uma linha por operadora com o mês escolhido e, embaixo, o acumulado do ano até esse mês; clique na operadora para ver mês a mês. Total no rodapé.
- Colunas do Controle: Detraf a receber (I) e a pagar (J), Bill & Keep a receber (K) e a pagar (L), contestação brisanet (M) e relacionada (O), encontro de contas (Q). A pagar aparece negativo, como na planilha.
- Q é calculado no servidor (`Rel_historicoControle` → `EC_linha`, mesma regra da planilha: B&K usa K+L, demais I+J, mais contestação com retenção "Sim"). Contestação sem retenção aparece com "*" e não entra no encontro. "pendente" = célula em branco no Controle.
- Segue os filtros de Ano, Operadora e Serviço do Painel (Roaming fora no padrão). Só lê. Esboços: esboco-visual/detraf-esboco-v19-valores-operadora.html e v20-valores-roaming.html.
- v0.12.2 (esboço v21): visual mais leve — fonte 12px, valores sem "R$" (subtítulo diz "Valores em R$"), zero como traço, cor de cada operadora como na planilha, encontro do mês em pílula verde/vermelha. Nota "De onde vem cada número" removida na v0.12.1 (origem fica no título das colunas).
- Com o Serviço só em Roaming, cada mês (linha do mês, mês a mês e Total) mostra a variação % contra o mês anterior (em módulo; ▲ = valor maior). Mês sem valor (célula em branco) não compara.

## v0.11.3 — Pendências por lado e validação manual "sem DETRAF"

- Pendência = célula em branco no Controle, por lado: Envio (I), Recebimento (J) e Bill & Keep (K/L, só linhas com E = "B&K"). R$ 0,00 digitado = resolvido. Acabou a regra "esperado = preenchido no mês anterior".
- Roaming sempre aparece nas Pendências, mesmo com o filtro padrão do Painel.
- "sem DETRAF": o usuário marca as pendências que não existem no mês e grava R$ 0,00 (`api_pendenciaZerar`, regra em `Pend_planoZerar`). Só grava célula ainda em branco (sem fórmula) da linha do período; B&K = K e L; coluna F não muda; Log `PENDENCIA_ZERO`.

## v0.11.2 — Devedor: linha de total e mensagem de conclusão enxuta
- Bug (1º lote real com RECEBIMENTO, 10/12, lote 20261210-142004): "os dados têm 8 colunas, mas o intervalo tem 7" ao gravar a linha de total do bloco no Devedor (somas I–O + "--" em P). As linhas de dados eram gravadas; só a linha de total falhava. Não foi regressão da v0.11.1: o erro existia desde a 1ª versão e o simulador dos testes não conferia o tamanho. Corrigido (intervalo de 8 colunas) e o simulador agora recusa dados com tamanho diferente do intervalo.
- `Devedor_refazerPeriodo('AAAAMM')` (rodar no editor; sem parâmetro = mês anterior): reescreve os blocos do Devedor do período a partir dos lançamentos ATIVOS do sistema. Usar para consertar 202611.
- Nova conferência: conclusão em uma linha (células do Controle, blocos do Devedor, B&K), problemas em destaque e o log completo em "Ver o que foi gravado".

## v0.11.1 — Busca do e-mail: visual limpo e mais rápida (esboço v16)
- Teste do Rodrigo na v0.11.0 (202611): busca 76 s, aprovar 219 s; visual poluído; mensagem final grande; "total do arquivo NaN".
- Tela: 1 linha por DETRAF (conferência em uma linha, detalhe ao clicar); avisos que se repetem nos CSVs (sem total declarado, linhas idênticas) aceitos numa faixa só; resultado em 2 linhas com "Ver o que foi gravado" recolhido.
- Velocidade: memória da execução (`Memo_ligar`/`Memo_obter` em Persistencia.gs) lê Anexo 5, Controle, Lançamentos, detalhe do B&K e abas do Devedor uma vez na prévia e na conferência da aprovação; gravações usam leitura nova (`*SemMemo`). Aprovar pega o anexo pela mensagem achada (`Auto_blobRef`, sem nova busca no Gmail) e confere hash e total da prévia. `Api_gravarAnalises` grava todos os arquivos de uma vez (um lote por arquivo; Controle e Devedor uma vez só); `Api_gravarAnalise` (Nova conferência) passa por ela com 1 item.
- Corrigido: total declarado NaN.
- SURF: o Rodrigo corrigiu a célula D148 do Controle TESTE para SMP (Brisanet STFC × SURF SMP). Fazer o mesmo no Controle original na migração.

## v0.11.0 — Busca do e-mail grava no sistema (igual à Nova conferência)
- Objetivo (Rodrigo, 10/12): usar só o sistema para as buscas; a automação da planilha (`automacao-planilha/ValorCredor.gs`) deixa de ser usada. Esboço v15.
- Prévia (`api_autoBuscar` → `Auto_previa`): cada arquivo CSV achado (o anexo como chegou: ZIP inteiro ou CSV antes de tirar o milhar; ou o arquivo da pasta `AUTO_PASTA_CSV`) passa por `Api_analisar`, a mesma conferência do upload. Status por linha: Pronto para aprovar, Só coluna I, Já no sistema (hash já aprovado), Já preenchida, Não encontrado, Erro.
- Aprovar (`api_autoAprovar`): refaz a busca e a conferência; grava **um lote por arquivo** com `Api_gravarAnalise` (extraída de `api_aprovar`, mesma ordem: lançamento → detalhe → Controle I/F → Devedor → B&K → original no Drive → Log `AUTO_APROVAR`). Lote `AUTO-AAAAMMDD-HHMMSS-NN`, estorno normal.
- Coluna I já com o mesmo valor do arquivo: cria o lançamento sem mexer na planilha. Valor diferente: não troca (Já preenchida); para trocar, Nova conferência.
- Linha só com resumo RTF: grava só colunas I e F, depois do "li e aceito" (decidido 10/12).
- Avisos da conferência pedem "li e aceito" por arquivo (botão "Li e aceito todos os avisos"). Erros bloqueiam.
- Tempo: para entre um arquivo e outro aos 4,5 min e a tela mostra "Continuar"; reaprovar não duplica (hash).
- B&K: sai da conferência de cada arquivo SMP → SMP (lado brisanet = o próprio arquivo). O bloco separado "B&K junto" da v0.10.0 saiu da busca; o botão "Calcular B&K do mês" continua.
- Removidos: `api_autoGravar`, `Auto_bkPrevia`, `Auto_extrairCsvBK`.

## v0.10.1 — Busca dos DETRAF SMP → SMP (LOCAL) e SURF SMS
- Causa: o mapa de assuntos tinha "CLARO SA LOCAL" e "TIM SA LOCAL" (como no nome do CSV), mas o assunto real é "DETRAF BRISANET MOVEL - CLARO LOCAL - NOVEMBRO/ 2026", sem "SA". A consulta `subject:(SA)` e a comparação do assunto falhavam. VIVO funcionava porque o nome não tem "SA".
- Regra pode ter `chaves`: palavras que precisam aparecer no assunto, em qualquer ordem e separador (`A|B` = A ou B). SMP → SMP: DETRAF, BRISANET, MOVEL, operadora (VIVO|TELEFONICA, CLARO, TIM), LOCAL|SME|HOME. Funciona com ou sem "SA".
- SURF SMP → SMS (sem e-mail de exemplo): chaves DETRAF, BRISANET, MOVEL, SURF, SMS; arquivo precisa ter BRISANET MOVEL, SMS e SURF (`parceiroArquivo`).
- Regras sem `chaves` seguem exatamente como antes. Mesma mudança em `automacao-planilha/ValorCredor.gs` (paridade testada).

## v0.10.0 — B&K automático
- Problema: quando o DETRAF da brisanet SMP → SMP entra só pela busca da coluna I, o sistema não tinha as linhas (CN, EOT, tarifa, minutos) e o B&K ficava "Pendente" na conferência da operadora (caso VIVO 202611).
- `BkMensal.gs` (novo): lado brisanet = detalhe ATIVO → CSV da busca (em memória) → CSV da pasta `AUTO_PASTA_CSV` (mesmo filtro de nome da busca), lido com o mesmo parser da conferência (`BK_ladoBrisaDeArquivos` em BillKeep.gs). Lado da operadora: só detalhe ATIVO (Nova conferência).
- Conferência: o cartão do B&K usa o CSV do Drive quando o lado brisanet não está no sistema. Aviso `BK_COLUNA_I` quando a soma do arquivo não bate com a coluna I.
- Busca da coluna I: bloco "Bill & Keep junto" na prévia; um só Gravar faz a coluna I e depois K/L + aba BillKeep (Log `AUTO_PREENCHER`).
- Tela Bill & Keep: botão "Calcular B&K do mês" (`api_bkPrevia` só lê; `api_bkGravar` grava as operadoras marcadas, sob lock, refazendo o cálculo; Log `BK_PREVIA`/`BK_GRAVAR`). K/L iguais ao registro ATIVO não criam registro novo.
- Estorno: o recálculo também usa o CSV do Drive para o lado brisanet (decidido com o Rodrigo em 10/12).

## v0.9.3
- Busca da coluna I: os anexos de **todos** os e-mails achados no mês servem para qualquer linha (a planilha fazia isso indiretamente, salvando tudo no Drive antes de ler). Antes, cada linha só via os anexos do próprio e-mail.
- Diagnóstico no "Não encontrado": conta cuja caixa foi lida, quantas conversas o Gmail devolveu e os assuntos vistos. O resumo da prévia mostra a caixa consultada.
- `Auto_diagnosticoEditor('AAAAMM')`: rodar no editor para ver, por regra, a consulta do Gmail, o e-mail achado e os anexos.
- Criar o mês no Controle pela busca da coluna I: período sem bloco no Controle mostra o que será criado e o botão "Criar MM/AAAA no Controle" (`api_autoCriarMes`, reusa `Controle_criarBloco`, sob lock e com Log `CONTROLE_CRIAR_BLOCO`). Recusa período futuro ou sem mês anterior. Depois de criar, a busca roda sozinha.
- Regex de acentos com `\u0300-\u036f` (antes eram caracteres invisíveis no código, que podem se perder ao colar no editor).

## v0.9.2
- Pendências: só célula em BRANCO é pendente (R$ 0,00 digitado conta como lançado); esperado = célula preenchida no mês anterior. B&K: K/L já vêm com 0, então só valor ≠ 0 conclui. Seletor de período e Expandir/Recolher todos.
- Drive: original salvo com o nome no padrão GFX `<HOLDING>_<AAAAMM>_C_<ITX|ITX_SME|SMS>_<AAAAMMDDHHMMSS>.<ext>` (hora da aprovação). Roaming ou arquivo com mais de uma holding/mês: nome original. Vários serviços no mesmo arquivo: `ITX+SMS`. Idempotência continua pelo sha256 na descrição.
- Nova conferência › "Preencher a coluna Detraf Brisanet pelo e-mail" (Automacao.gs): mesma lógica de `automacao-planilha/ValorCredor.gs` (testes de paridade em tests/automacao.cjs), com prévia; grava a coluna I só em célula em branco, depois da aprovação, sob lock e com Log (AUTO_BUSCAR / AUTO_PREENCHER). Linha já preenchida = aviso, nunca alterada. Propriedades: `AUTO_PASTA_CSV`, `AUTO_PASTA_XLS`, `AUTO_PASTA_RTF`. Escopo novo: `https://mail.google.com/` (só leitura na prática). Lê a caixa de quem usa o sistema.

## Mês novo (v0.8.4)
- Só na aprovação, depois do "li e aceito" dos avisos `CONTROLE_CRIAR_BLOCO:AAAAMM` / `DEVEDOR_CRIAR_ABA:AAAAMM`, e sob o mesmo lock da gravação.
- Controle: copia o bloco do último mês anterior (total + 20 linhas), logo abaixo dele; G/H = mês novo; F, I:L zerados; M/O = 0, N/P = "Não"; fórmulas (E, Q:T, total) vêm da cópia. Virada de ano insere a linha do ano. Idempotente: se o bloco já existe, não faz nada.
- Devedor: cria a aba `AAAAMM` copiando a aba do mês anterior; apaga as linhas de dados e zera os totais; os blocos tratados são preenchidos em seguida.
- Se a gravação falhar depois da criação, o bloco/aba fica criado (vazio) e a próxima aprovação reaproveita.

## Exportação para o GFX (Consultar relatórios › lançamento › "Baixar CSV para o GFX" ou ícone no fim da linha)
- Um arquivo por lançamento (operadora × tipo × mês × direção; vários arquivos do mesmo tipo já viram um lançamento só), com as linhas do detalhe daquele lote. Vale para Credor e Devedor; Roaming não tem.
- Layout da amostra aceita pelo GFX: CSV `;`, sem cabeçalho, 15 colunas (as do DETRAF sem CN), decimal com vírgula, **sem separador de milhar**, quebra CRLF.
- Nome: `<OPERADORA>_<AAAAMM>_C_<SERVIÇO>_<AAAAMMDDHHMMSS>.csv` (hora da geração). OPERADORA = holding (`CLARO_FIXA`, `CLARO`, `SURF_TELECOM`, `OI_SA`, `TELEFONICA_MOVEL`, `TELEFONICA_FIXA`, `TIM_SA`). SERVIÇO: SMP×SMP = `ITX_SME`; SMP×SMS = `SMS`; SMP×STFC, STFC×SMP, STFC×STFC = `ITX`.
- A tela mostra linhas e total do arquivo e avisa se não bater com o valor do lançamento. Cada download vai para o Log (ação GFX).

## Bill & Keep (K/L do Controle)
Reproduz as fórmulas da aba `Desbalanceamento` das planilhas de cada operadora (regra oficial). Conferido contra as 3 planilhas de 202610: VIVO K 1.296,89 / L −242,53; TIM K 5.893,92 / L −1.903,33; CLARO K 5.252,09 / L −176,64 (iguais às planilhas).
- Entradas: detalhe SMP→SMP dos dois lados do mês (DETRAF da brisanet = EMISSAO; DETRAF da operadora = RECEBIMENTO). Cada lado vem do lote em conferência ou do detalhe ATIVO já aprovado. **Faltou um lado = PENDENTE**, K/L não mudam.
- Chave: CN + EOT brisanet + EOT operadora + tarifa. `I = (min brisanet − min operadora) × 0,5`; `N = I × tarifa`; `O = N/(1−3,65%) − N`; `Q = N + O + P`.
- ICMS (`P`): VIVO e TIM = 0. CLARO: só se N < 0 e a EOT brisanet não é J71/J72: `(N+O)/(1−alíquota) − N` (EOT sem alíquota usa 0, com aviso).
- Resumo por par de EOT: VIVO e CLARO somam o par e depois olham o sinal; TIM separa positivos e negativos dentro do par. VIVO arredonda cada linha e cada par em 2 casas; TIM e CLARO só no total. K = soma dos positivos; L = soma dos negativos.
- Parâmetros em `Config.gs` (`BK_FATOR`, `BK_PIS_COFINS`, `BK_REGRAS`). Conferência mostra K/L, saldo, pares e a memória linha a linha.
- Mesmas travas de I/J: linha SMP→SMP ausente = erro; valor em K/L que não veio do sistema = aviso "li e aceito". Estorno recalcula o B&K a partir do detalhe ATIVO (ou zera K/L se ficou sem um lado), só alterando a célula que ainda vale o que o sistema gravou.
- Histórico não é recalculado: meses já lançados no Controle ficam como estão (ex.: CLARO 202610 tem 7.762,74 / −2.685,89 lançado à mão, diferente do que a fórmula atual dá).

## Contestações e Encontro de Contas (M–T do Controle) — tela "Contestações"
Reproduz as fórmulas do Controle (conferido contra 140 linhas reais de 202605–202611: Q, R, S, T e totais iguais).
- `Q = (E = "B&K" ? K+L : I+J) + (N = "Sim" ? M : 0) + (P = "Sim" ? O : 0)`. Contestação com retenção "Não" não desconta: só alerta.
- `R` = soma de Q por grupo: CLARO em 3 grupos (`EC_GRUPOS` no Config: [STFC×STFC + SMP×STFC], [STFC×SMP] sozinho porque a Claro não faz o B&K do nosso DETRAF, [SMP×SMS + SMP×SMP]); demais operadoras = 1 grupo cada.
- `S` = status por I/J (PENDENTE / ENVIADO / RECEBIDO / ENVIADO E RECEBIDO); `T` = idem por K/L, "NÃO POSSUI" quando E = "-".
- O sistema **não grava Q–T** (são fórmulas da planilha); só calcula para conferência e mostra a diferença se a planilha divergir.
- Cadastro: cada contestação vira registro versionado na aba `Contestacoes` (planilha do sistema). Lado BRISANET grava M (positivo) e N; lado RELACIONADA grava O (negativo) e P. Valor da célula = soma das contestações com retenção "Sim" da linha; se nenhuma tem, soma de todas com N/P = "Não". Mistura gera aviso. CANCELADA sai da soma (histórico fica).
- A aba `BAs de Contestação` do Controle recebe/atualiza a linha do protocolo (só lado BRISANET).
- Formulário (08/12/2026): Período (mês do Controle onde a contestação é lançada), quem contesta, linha, valor, retenção, situação e observação. Protocolo opcional (pedido do Rodrigo, 08/12/2026); sem datas e CDR na tela. Protocolo vazio: o cadastro gera o protocolo interno `SIS-AAAAMM-NNNN` (sequência do mês) e a data de início = dia do cadastro; a edição mantém protocolo, datas e CDR da versão anterior.
- Travas: protocolo repetido = erro; linha do mês ausente no Controle = erro; valor digitado à mão em M–P que vai ser trocado = aviso "li e aceito"; protocolo já existente na aba BAs = aviso.

## Testes
- `node tests/run.cjs` — Modelo, Parsers (CSV, Vivo, SURF, OI, XLS), CT, Cálculo, Validação, Bill & Keep.
- `node tests/persistencia.cjs` — Persistência, Controle (I/J/K/L), Devedor, B&K (gravação e estorno) e Contestações/Encontro de Contas contra planilhas simuladas em memória.
- `node tests/relatorios.cjs` — Dashboard e Consulta.
- `node tests/acompanhamento.cjs` — Página Pagamentos (assunto/status FAT, programação do CAP, itens a pagar/receber, prévia W/X e AC/AD/AB).
- `node tests/pagamento.cjs` — Solicitação de pagamento (grupos, valor, assunto, duplicidade, lista de destinatários, corpo do e-mail).
- `node tests/roaming.cjs` — Roaming: txt, Excel, estimativa, versões, estorno e grade do Devedor.
Dados de teste são sintéticos (nenhum arquivo de operadora é versionado).
**Não testado ainda:** Apps Script de verdade (SpreadsheetApp/DriveApp), pdf.js dentro do HtmlService, limite de upload, tela no navegador.

## Limites conhecidos desta versão
- Anexo 5: layout não verificado por falta de acesso na época; há trava (<50 EOTs lidas = erro) e `GID_ABA_EOT`.
- Controle: o bloco do mês precisa existir no Controle (inclusive a linha SMP→SMP para o B&K).
- Devedor: formatação de blocos novos reproduz o observado, ainda não testada na planilha real; rótulos de operadora (linha da coluna I) não são criados.

## O que ainda falta (e depende de decisão)
- Processamento em blocos (limite de ~6 min) e limite real de upload: testar com o OI de ~5,5 mil linhas e o XLS de 2 MB.
- Integração com NF/Jira, DADOS PARA FATURAMENTO, Provisão e Pendências do Controle 3.0.

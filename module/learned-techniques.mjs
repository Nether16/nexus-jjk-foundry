/**
 * Técnicas aprendidas: texto canônico do compêndio, sem aplicação automática de bônus.
 * Fontes: 04-tecnicas.json e Estilo das Sombras em 02-personagem.json.
 * Conteúdo estático para funcionar também sem acesso ao compêndio ou à rede.
 */
const catalog = [
  {
    "key": "battojutsu",
    "name": "Battojutsu",
    "group": "Técnicas Base",
    "description": "<p>O Estilo das Sombras é uma escola de técnicas treináveis, criada para permitir que feiticeiros sem Técnica Inata enfrentem adversários mais poderosos com disciplina, precisão e domínio da Energia Amaldiçoada.</p><p>É exclusivo para personagens <strong>Sem Inata</strong> e exige dedicação ao aperfeiçoamento do combate puro. Um <strong>Voto Vinculativo</strong> impede o usuário de transmitir ou ensinar o estilo a qualquer outra pessoa, independentemente de sua evolução.</p><p>Seus praticantes usam técnicas derivadas do <strong>Domínio Simples</strong> para fortalecer ataques, reações e outras capacidades de combate, em vez de recorrer a habilidades sobrenaturais complexas.</p><p>Manifesta-se como uma técnica de barreira, mas não produz os efeitos de barreira de um domínio convencional. Protege contra o acerto garantido de outros domínios e reforça as capacidades físicas e marciais do usuário.</p><p>Seu raio equivale à <strong>Proficiência Ocultista (JJT + FDV + INT) dividida por 3</strong>.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Battojutsu",
        "content": "<p>O Battojutsu, ou Batto, é o primeiro movimento do estilo, disponível desde a criação do personagem. O usuário assume uma postura de concentração, canaliza EA em sua arma e manifesta um Domínio Simples.</p><ul><li><strong>Ativação:</strong> Ação Principal e 50 EA (+20 por nível), permitindo atacar imediatamente um alvo dentro do alcance.</li><li><strong>Manutenção:</strong> 20 EA (+10 por nível) e uma Ação Bônus a cada rodada para manter o Domínio Simples.</li><li><strong>Bônus de acerto:</strong> (JJT + FDV + INT/3).</li><li>O golpe é automaticamente reforçado, sem gasto adicional de Energia Amaldiçoada.</li></ul><p>Após realizar o ataque, o Domínio Simples é imediatamente desfeito.</p><p><img src=\"systems/nexus-jjk/assets/journal/estilo-sombras-battojutsu.gif\" style=\"max-width:100%;height:auto;width:318.400024414063px\" alt></p>"
      }
    ]
  },
  {
    "key": "naturalmente_reverso",
    "name": "Naturalmente Reverso",
    "group": "Técnicas Base",
    "description": "<p>A Energia Reversa é natural para o indivíduo, permitindo usar <strong>Energia Amaldiçoada Reversa</strong> desde o início de sua jornada.</p><p><img src=\"systems/nexus-jjk/assets/journal/ear-yuta.gif\" style=\"max-width:100%;height:auto;width:531px\" alt></p>",
    "levels": [
      {
        "value": 1,
        "title": "Uso e conversão de EAR",
        "content": "<h2>Uso interno</h2><p>Aplicado sobre o próprio corpo, consome uma <strong>Ação Suplementar</strong>.</p><h2>Uso externo ofensivo</h2><p>Com uma <strong>Ação Principal</strong>, o usuário tenta tocar o alvo usando seu acerto de <strong>DES</strong>. Se acertar, libera a EAR Externa e aplica o respectivo custo e dano.</p><p><strong>Exemplo:</strong> Tuyo tenta tocar uma maldição, mas erra. Sua EA não é consumida, pois a Energia Reversa não chegou a ser aplicada.</p><h2>Curando em combate</h2><p>O usuário gasta uma <strong>Ação Principal</strong> para curar um aliado escolhido. A proporção é de <strong>3 HP para cada EAR</strong>; contra maldições, o dano segue a mesma proporção.</p><p>Um aliado <strong>Caído</strong> que recebe essa cura é automaticamente <strong>estabilizado</strong> e pode agir normalmente em seu próximo turno, conforme as regras da condição.</p><h2>Limitação de uso</h2><ul><li><strong>Nível 0–5:</strong> 25 EAR.</li><li><strong>Nível 5–10:</strong> 40 EAR.</li><li><strong>Nível 10–15:</strong> 60 EAR.</li><li><strong>Nível 15+:</strong> 80 EAR.</li></ul><p><strong>Exemplo:</strong> Tuyo usa sua Ação Principal para aplicar <strong>25 EAR</strong> em um aliado, curando <strong>75 HP</strong> e consumindo <strong>75 EA</strong>.</p><h2>Tabela 01 — Uso interno</h2><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Interno\"><table class=\"nexus-rule-table\"><caption>Interno</caption><thead><tr><th scope=\"col\">Grau</th><th scope=\"col\">Custo</th><th scope=\"col\">EAR</th></tr></thead><tbody><tr><th scope=\"row\">Grau IV</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau III</th><td>2 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau II</th><td>2 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau I</th><td>2 EA</td><td>1 EAR</td></tr></tbody></table></div><h2>Tabela 02 — Uso externo</h2><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Externo\"><table class=\"nexus-rule-table\"><caption>Externo</caption><thead><tr><th scope=\"col\">Grau</th><th scope=\"col\">Custo</th><th scope=\"col\">EAR</th></tr></thead><tbody><tr><th scope=\"row\">Grau IV</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau III</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau II</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau I</th><td>3 EA</td><td>1 EAR</td></tr></tbody></table></div>"
      }
    ]
  },
  {
    "key": "reforco",
    "name": "Reforço Amaldiçoado",
    "group": "Técnicas Treináveis",
    "description": "<img src=\"systems/nexus-jjk/assets/journal/reforco-amaldicoado.gif\" alt><p>O Reforço Amaldiçoado é uma das bases do jujutsu, ensinado por clãs, escolas e mestres. Ele reveste o corpo com Energia Amaldiçoada para aumentar as capacidades físicas, fortalecer os golpes e reduzir o impacto de ataques recebidos.</p><p>O Reforço Amaldiçoado possui duas aplicações:</p><ul><li><strong>Ofensiva:</strong> amplifica o poder destrutivo de ataques físicos e técnicas de combate corpo a corpo.</li><li><strong>Defensiva:</strong> reforça o corpo, reduzindo o dano sofrido por ataques físicos e amaldiçoados.</li></ul><p>Apesar de ser considerado um conhecimento básico entre os feiticeiros, seu verdadeiro potencial depende diretamente do controle e da quantidade de Energia Amaldiçoada que o usuário é capaz de manipular.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Reforço Amaldiçoado I",
        "content": "<h2>Tabela de Reforço Ofensivo</h2><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Reforço Ofensivo\"><table class=\"nexus-rule-table\"><caption>Reforço Ofensivo</caption><thead><tr><th scope=\"col\">Requisito</th><th scope=\"col\">Amplificação</th><th scope=\"col\">Custo</th></tr></thead><tbody><tr><th scope=\"row\">3 Jujutsu</th><td>10% + JJTx2</td><td>20</td></tr><tr><th scope=\"row\">7 Jujutsu</th><td>25% + JJTx2</td><td>50</td></tr><tr><th scope=\"row\">12 Jujutsu, 1 Marco</th><td>40% + JJTx2</td><td>80</td></tr><tr><th scope=\"row\">20 Jujutsu, 2 Marcos</th><td>70% + JJTx2</td><td>140</td></tr><tr><th scope=\"row\">28 Jujutsu, 3 Marcos</th><td>100% + JJTx2</td><td>200</td></tr></tbody></table></div><h2>Tabela de Reforço Defensivo</h2><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Reforço Defensivo\"><table class=\"nexus-rule-table\"><caption>Reforço Defensivo</caption><thead><tr><th scope=\"col\">Requisito</th><th scope=\"col\">Amplificação</th><th scope=\"col\">Custo</th></tr></thead><tbody><tr><th scope=\"row\">3 Jujutsu</th><td>10% + JJTx2</td><td>20</td></tr><tr><th scope=\"row\">7 Jujutsu</th><td>25% + JJTx2</td><td>50</td></tr><tr><th scope=\"row\">12 Jujutsu, 1 Marco</th><td>35% + JJTx2</td><td>80</td></tr><tr><th scope=\"row\">20 Jujutsu, 2 Marcos</th><td>40% + JJTx2</td><td>140</td></tr><tr><th scope=\"row\">28 Jujutsu, 3 Marcos</th><td>50% + JJTx2</td><td>200</td></tr></tbody></table></div>"
      },
      {
        "value": 2,
        "title": "Reforço Amaldiçoado II",
        "content": "<video src=\"systems/nexus-jjk/assets/journal/firecast-046-tec-treinaveis.mp4\" autoplay controls muted loop playsinline></video><p>No segundo patamar, o indivíduo desenvolve uma característica peculiar em sua Energia Amaldiçoada, chamada \"Energia Única\". Sua construção é feita com o Mestre Sistematizador. Abra uma solicitação no canal de Habilidades, seguindo o padrão de solicitações.</p><p>Descreva a característica da energia e os efeitos esperados. A aprovação e o balanceamento ficam a critério da equipe de sistematização.</p>"
      }
    ]
  },
  {
    "key": "leitura",
    "name": "Leitura Amaldiçoada",
    "group": "Técnicas Treináveis",
    "description": "<img src=\"systems/nexus-jjk/assets/journal/leitura-amaldicoada.gif\" alt><p>A Leitura Amaldiçoada é uma das Técnicas Aprendidas mais utilizadas no mundo jujutsu. Diferentemente da maioria das técnicas, seu foco está na percepção e interpretação da Energia Amaldiçoada, permitindo ao usuário compreender fenômenos ocultos e antecipar ações de seus adversários. Por sua elevada complexidade, a técnica utiliza um atributo exclusivo denominado Percepção Ocultista.</p><p>Percepção Ocultista: Sempre que realizar um teste relacionado à Leitura Amaldiçoada, o personagem utilizará um teste de Percepção Ocultista, calculada da seguinte forma: Percepção Ocultista = (JJT + PER) ÷ 2. Ou, alternativamente, cada ponto investido em Jujutsu e Percepção, concede 1 ponto de Percepção Ocultista.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Primeiro Patamar",
        "content": "<p>Ao dominar o primeiro estágio da técnica, o usuário torna-se capaz de perceber rastros residuais de Energia Amaldiçoada deixados inconscientemente por feiticeiros, maldições e objetos amaldiçoados.</p><p>Essa habilidade permite:</p><ul><li>Rastrear indivíduos por meio de seus vestígios de Energia Amaldiçoada.</li><li>Detectar a presença de Espíritos Amaldiçoados ocultos.</li><li>Identificar manifestações recentes de Energia Amaldiçoada.</li><li>Reconhecer sinais de combate ou utilização de técnicas no ambiente.</li></ul><p>Consulte a tabela correspondente.</p><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Primeiro Patamar\"><table class=\"nexus-rule-table\"><caption>Primeiro Patamar</caption><thead><tr><th scope=\"col\">Níveis</th><th scope=\"col\">Custo</th></tr></thead><tbody><tr><th scope=\"row\">01 a 04</th><td>20 EA</td></tr><tr><th scope=\"row\">05 a 09</th><td>40 EA</td></tr><tr><th scope=\"row\">10 a 14</th><td>70 EA</td></tr><tr><th scope=\"row\">15 a 20</th><td>100 EA</td></tr></tbody></table></div>"
      },
      {
        "value": 2,
        "title": "Segundo Patamar",
        "content": "<p>No segundo estágio, a Leitura Amaldiçoada passa a ser utilizada diretamente durante confrontos. Sempre que um inimigo canalizar Energia Amaldiçoada para realizar um ataque, o usuário poderá gastar uma <strong>Ação Reativa</strong> para analisar essa concentração de energia, antecipando parcialmente seus movimentos. Ao fazê-lo, recebe um bônus em testes de Esquiva igual à metade de sua Percepção Ocultista.</p><p>Consulte a tabela correspondente.</p><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Segundo Patamar\"><table class=\"nexus-rule-table\"><caption>Segundo Patamar</caption><thead><tr><th scope=\"col\">Níveis</th><th scope=\"col\">Custo</th></tr></thead><tbody><tr><th scope=\"row\">01 a 04</th><td>40 EA</td></tr><tr><th scope=\"row\">05 a 09</th><td>80 EA</td></tr><tr><th scope=\"row\">10 a 14</th><td>140 EA</td></tr><tr><th scope=\"row\">15 a 20</th><td>200 EA</td></tr></tbody></table></div>"
      }
    ]
  },
  {
    "key": "cortina",
    "name": "Cortina",
    "group": "Barreiras",
    "description": "<p>As Técnicas de Barreira manipulam o espaço com Energia Amaldiçoada. Elas permitem isolar áreas, ocultar ambientes, restringir passagens, fortalecer técnicas e estabelecer condições para o combate. Sua eficiência depende da habilidade do usuário em estruturá-las e mantê-las.</p><h2>Perícia Ocultista</h2><p>Todas as Técnicas de Barreira utilizam a Perícia Ocultista como base:</p><p>(INT + JJT + FDV) × 10</p><p>Esse valor determina o poder estrutural e a resistência da barreira, orienta disputas entre barreiras e expansões de domínio e serve de referência para os demais testes dessas técnicas.</p><p>Talentos, Aptidões, Votos Vinculativos e outros efeitos podem aumentar a Perícia Ocultista.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Cortina",
        "content": "<img src=\"systems/nexus-jjk/assets/journal/barreira-cortina.gif\" alt><p>A Cortina é uma Técnica Aprendida de Barreira utilizada para isolar uma área do mundo exterior, ocultando completamente tudo o que acontece em seu interior. Para conjurá-la, o personagem deve gastar 50 EA e utilizar uma <strong>Ação Principal</strong>, recitando seu encantamento durante a ativação.</p><p>Por padrão, a Cortina possui um raio de 20 metros. Esse alcance pode ser ampliado no momento da conjuração, consumindo Energia Amaldiçoada adicional. A cada 20 metros extras adicionados ao raio, o custo de criação é duplicado em relação ao custo anterior.</p><p>Além de ocultar o ambiente interno, uma Cortina pode ter suas propriedades modificadas por meio de Votos Vinculativos, permitindo efeitos como restringir ou permitir a entrada de indivíduos, impedir a saída de alvos específicos, bloquear a passagem de Energia Amaldiçoada ou adicionar outras condições, desde que compatíveis com as limitações impostas pelo voto.</p>"
      }
    ]
  },
  {
    "key": "expansao_dominio",
    "name": "Expansão de Domínio",
    "group": "Barreiras",
    "description": "<p>As Técnicas de Barreira manipulam o espaço com Energia Amaldiçoada. Elas permitem isolar áreas, ocultar ambientes, restringir passagens, fortalecer técnicas e estabelecer condições para o combate. Sua eficiência depende da habilidade do usuário em estruturá-las e mantê-las.</p><h2>Perícia Ocultista</h2><p>Todas as Técnicas de Barreira utilizam a Perícia Ocultista como base:</p><p>(INT + JJT + FDV) × 10</p><p>Esse valor determina o poder estrutural e a resistência da barreira, orienta disputas entre barreiras e expansões de domínio e serve de referência para os demais testes dessas técnicas.</p><p>Talentos, Aptidões, Votos Vinculativos e outros efeitos podem aumentar a Perícia Ocultista.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Expansão de Domínio",
        "content": "<img src=\"systems/nexus-jjk/assets/journal/barreira-expansao-dominio.gif\" alt><p>A Expansão de Domínio é o ápice da feitiçaria Jujutsu: a manifestação completa da Técnica Inata. Ao erguer uma barreira, o feiticeiro materializa um espaço moldado pela própria técnica, cujas regras favorecem exclusivamente seu criador.</p><p>Por padrão, a expansão possui um raio de 20 metros, que pode ser alterado por Votos Vinculativos. Dentro dela, a Técnica Amaldiçoada atinge seu máximo potencial e tem seus efeitos ampliados. Dependendo das propriedades do domínio, também recebe Acerto Garantido.</p><h2>Disputa de Domínio</h2><p>Ao utilizar sua <strong>Ação Principal</strong> para expandir um domínio, o usuário define seus valores com base em sua Perícia Ocultista. Todos os personagens que estiverem dentro da área da expansão podem utilizar uma <strong>Ação Reativa</strong> para ativar sua própria Expansão de Domínio, iniciando uma Disputa de Domínio.</p><p>Durante a disputa, os domínios entram em equilíbrio até que um deles prevaleça. O vencedor é determinado pelo Refino do Domínio, tendo como principal referência a Perícia Ocultista, além de quaisquer bônus provenientes de Talentos, Aptidões, Votos Vinculativos ou outros efeitos.</p><h2>Sobrecarga Cerebral</h2><p>A ativação de uma Expansão de Domínio exige uma quantidade extrema de Energia Amaldiçoada e um controle excepcional da Técnica Inata. Como consequência, após o término da expansão, o cérebro do usuário entra em Sobrecarga, impedindo o uso de sua Técnica Inata por 3 rodadas.</p><p>A única exceção é quando uma habilidade ou efeito permitir a recuperação dessa exaustão, como técnicas de Energia Amaldiçoada Reversa (EAR). Após encerrar a Expansão de Domínio, o usuário pode realizar um Teste de JJT contra a CD definida pela técnica. Caso obtenha sucesso, recupera-se da sobrecarga cerebral.</p><p>Em caso de falha, além de permanecer impossibilitado de utilizar sua Técnica Inata pelo período normal, sofre as condições Paralisado e Sangramento II.</p>"
      }
    ]
  },
  {
    "key": "dominio_simples",
    "name": "Domínio Simples",
    "group": "Anti-Domínios",
    "description": "<p>O Estilo das Sombras é uma escola de técnicas treináveis, criada para permitir que feiticeiros sem Técnica Inata enfrentem adversários mais poderosos com disciplina, precisão e domínio da Energia Amaldiçoada.</p><p>É exclusivo para personagens <strong>Sem Inata</strong> e exige dedicação ao aperfeiçoamento do combate puro. Um <strong>Voto Vinculativo</strong> impede o usuário de transmitir ou ensinar o estilo a qualquer outra pessoa, independentemente de sua evolução.</p><p>Seus praticantes usam técnicas derivadas do <strong>Domínio Simples</strong> para fortalecer ataques, reações e outras capacidades de combate, em vez de recorrer a habilidades sobrenaturais complexas.</p><p>Manifesta-se como uma técnica de barreira, mas não produz os efeitos de barreira de um domínio convencional. Protege contra o acerto garantido de outros domínios e reforça as capacidades físicas e marciais do usuário.</p><p>Seu raio equivale à <strong>Proficiência Ocultista (JJT + FDV + INT) dividida por 3</strong>.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Battojutsu",
        "content": "<p>O Battojutsu, ou Batto, é o primeiro movimento do estilo, disponível desde a criação do personagem. O usuário assume uma postura de concentração, canaliza EA em sua arma e manifesta um Domínio Simples.</p><ul><li><strong>Ativação:</strong> Ação Principal e 50 EA (+20 por nível), permitindo atacar imediatamente um alvo dentro do alcance.</li><li><strong>Manutenção:</strong> 20 EA (+10 por nível) e uma Ação Bônus a cada rodada para manter o Domínio Simples.</li><li><strong>Bônus de acerto:</strong> (JJT + FDV + INT/3).</li><li>O golpe é automaticamente reforçado, sem gasto adicional de Energia Amaldiçoada.</li></ul><p>Após realizar o ataque, o Domínio Simples é imediatamente desfeito.</p><p><img src=\"systems/nexus-jjk/assets/journal/estilo-sombras-battojutsu.gif\" style=\"max-width:100%;height:auto;width:318.400024414063px\" alt></p>"
      },
      {
        "value": 2,
        "title": "Domínio Simples Completo",
        "content": "<p>簡易領域</p><p>No <strong>nível 5</strong>, o personagem usa sua <strong>Extensão de Técnica</strong> para adquirir esse conhecimento e dominar o Domínio Simples em um nível superior.</p><p>Após realizar o Battojutsu, enquanto o Domínio Simples estiver ativo, o usuário pode reagir a ataques inimigos dentro de sua área com um <strong>Teste Oposto de Destreza + bônus de acerto do Battojutsu</strong>.</p><p>Se vencer, bloqueia o ataque instantaneamente.</p><p><img src=\"systems/nexus-jjk/assets/journal/estilo-sombras-dominio-simples.gif\" style=\"max-width:100%;height:auto;width:324px\" alt></p>"
      },
      {
        "value": 3,
        "title": "Caminho da Nova Sombra",
        "content": "<p>No <strong>nível 10</strong>, o usuário pode gastar sua <strong>Extensão de Técnica</strong> para desenvolver uma ramificação própria do Estilo das Sombras.</p>"
      }
    ]
  },
  {
    "key": "cesta_vime",
    "name": "Cesta de Vime Oca",
    "group": "Anti-Domínios",
    "description": "<p>As Técnicas Anti-Domínio permitem enfraquecer, neutralizar ou resistir aos efeitos de uma Expansão de Domínio. Elas podem ajudar o usuário a sobreviver, criar brechas na barreira inimiga ou reduzir a vantagem do adversário, mas não superam um domínio completo por si só.</p><p>Domínio Simples, Cesta de Vime Oca e Emoção da Pétala Caída usam métodos distintos para enfrentar esses efeitos.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Cesta de Vime Oca",
        "content": "<img src=\"systems/nexus-jjk/assets/journal/anti-dominio-cesta-de-vime-oca.gif\" alt=\"Cesta de Vime Oca\"><p>A Cesta de Vime Oca é uma Técnica Anti-Domínio tradicional que envolve o corpo do usuário em um fluxo contínuo de Energia Amaldiçoada, moldada em um padrão ritualístico. Ao custo de 50 EA (+10 por nível), a técnica pode ser ativada por meio de uma <strong>Ação Reativa</strong> quando o usuário for alvo de uma Expansão de Domínio, anulando temporariamente os efeitos de acerto garantido e outras ofensivas direcionadas exclusivamente contra o seu portador. Diferentemente do Domínio Simples, a Cesta de Vime Oca não cria uma área própria, concentrando toda a sua defesa em seu próprio corpo.</p><p>Entretanto, manter a técnica exige concentração constante, impedindo o usuário de utilizar selos de mão enquanto ela permanecer ativa.</p><p>Para sustentá-la, é necessário gastar uma <strong>Ação Bônus</strong> juntamente de uma <strong>Ação Livre</strong> (para manter o selo de mão), pagando um custo equivalente à metade do valor de sua ativação.</p>"
      }
    ]
  },
  {
    "key": "petala_caida",
    "name": "Emoção da Pétala Caída",
    "group": "Anti-Domínios",
    "description": "<p>As Técnicas Anti-Domínio permitem enfraquecer, neutralizar ou resistir aos efeitos de uma Expansão de Domínio. Elas podem ajudar o usuário a sobreviver, criar brechas na barreira inimiga ou reduzir a vantagem do adversário, mas não superam um domínio completo por si só.</p><p>Domínio Simples, Cesta de Vime Oca e Emoção da Pétala Caída usam métodos distintos para enfrentar esses efeitos.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Emoção da Pétala Caída",
        "content": "<img src=\"systems/nexus-jjk/assets/journal/anti-dominio-emocao-da-petala-caida.gif\" alt=\"Emoção da Pétala Caída\"><p>A Emoção da Pétala Caída é uma Técnica Anti-Domínio secreta desenvolvida pelos Três Grandes Clãs, criada para transformar a defesa do usuário em um reflexo instintivo. Em vez de neutralizar diretamente o acerto garantido de uma Expansão de Domínio, a técnica faz com que a Energia Amaldiçoada circule continuamente ao redor do corpo do usuário. Ao custo de 60 EA (+10 por nível), ela pode ser ativada como uma <strong>Ação Reativa</strong>, permitindo que qualquer ataque inevitável que ultrapasse sua guarda seja respondido automaticamente.</p><p>Sempre que um golpe de acerto garantido atingir o usuário, sua Energia Amaldiçoada reage de maneira instantânea, desviando ou anulando a ofensiva sem a necessidade de qualquer ação consciente. Apesar de ser extremamente eficiente contra ataques físicos provenientes de uma Expansão de Domínio, essa técnica exige um controle excepcional da Energia Amaldiçoada e impede o usuário de se movimentar enquanto permanecer ativa.</p><p>Por sua complexidade, seu aprendizado é restrito àqueles que possuem forte ligação com um dos Três Grandes Clãs, sendo necessário possuir filiação significativa com um deles e, além disso, 10 de JJT para dominá-la.</p>"
      }
    ]
  },
  {
    "key": "ear",
    "name": "Energia Amaldiçoada Reversa (EAR)",
    "group": "Energia Reversa",
    "description": "<img src=\"systems/nexus-jjk/assets/journal/ear-yuta.gif\" alt><p>A Energia Amaldiçoada Reversa (EAR) é uma das formas mais avançadas de manipulação da Energia Amaldiçoada. Ela é criada pela multiplicação de energia negativa por energia negativa, gerando energia positiva, capaz de restaurar tecidos, regenerar ferimentos e neutralizar danos sofridos pelo corpo. Além de seu poder restaurador, a Energia Amaldiçoada Reversa é extremamente nociva para maldições e shikigamis, uma vez que são constituídos de Energia Amaldiçoada. Sempre que utilizada contra esses alvos, o dano causado será igual à quantidade de EAR empregada multiplicada por 2.</p><p>A EAR é uma técnica de altíssimo nível, dominada por poucos feiticeiros. Um Talento Inato pode permitir seu uso desde a criação da ficha. Com a evolução, o personagem pode aprimorar seu domínio e reduzir os custos de utilização.</p><p>Algumas Técnicas Inatas recebem EAR como parte de seu balanceamento por dependerem dela. É o caso da técnica de Iori Hazenoki, que utiliza regeneração constante.</p>",
    "levels": [
      {
        "value": 1,
        "title": "Utilização e conversão",
        "content": "<h2>Utilização</h2><p>A criação de Energia Amaldiçoada Reversa consome Energia Amaldiçoada comum, sendo a quantidade convertida definida pelo próprio usuário, respeitando os valores estabelecidos na tabela de conversão.</p><p>A técnica pode ser empregada de duas formas:</p><ul><li><strong>Uso Interno:</strong> aplicado ao próprio corpo, consome uma <strong>Ação Suplementar</strong>.</li><li><strong>Uso Externo:</strong> aplicado em outro alvo, consome uma <strong>Ação Principal</strong>. Pode curar humanos ou atacar maldições.</li></ul><p><strong>Ação Ofensiva:</strong> o usuário gasta sua <strong>Ação Principal</strong> e faz um teste com seu acerto de DES para tocar o alvo. Se acertar, libera a EAR Externa e aplica seu custo e dano.</p><p><strong>Ação Curativa:</strong> o usuário gasta sua <strong>Ação Principal</strong> para aplicar a EAR em um aliado escolhido.</p><p>A Energia Reversa cura 3HP por EAR. O dano causado a maldições segue a mesma proporção.</p><h2>Exemplos de Uso</h2><p>Tuyo tentou imbuir sua EAR Externa em uma maldição. Porém ao tentar tocá-la, não obteve sucesso no acerto.</p><p>Dessa forma, sua EA não será consumida, uma vez que a aplicação de Energia Reversa não chegou a ser realizada.</p><p>Se um aliado Caído receber cura por Energia Amaldiçoada Reversa, ele é automaticamente Estabilizado e pode agir normalmente no próximo turno, conforme as regras da condição.</p><h2>Tabela O1 - Uso Interno</h2><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Interno\"><table class=\"nexus-rule-table\"><caption>Interno</caption><thead><tr><th scope=\"col\">Grau</th><th scope=\"col\">Custo</th><th scope=\"col\">EAR</th></tr></thead><tbody><tr><th scope=\"row\">Grau IV</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau III</th><td>2 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau II</th><td>2 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau I</th><td>2 EA</td><td>1 EAR</td></tr></tbody></table></div><h2>Tabela O2 - Uso Externo</h2><div class=\"nexus-table-wrap\" tabindex=\"0\" role=\"region\" aria-label=\"Externo\"><table class=\"nexus-rule-table\"><caption>Externo</caption><thead><tr><th scope=\"col\">Grau</th><th scope=\"col\">Custo</th><th scope=\"col\">EAR</th></tr></thead><tbody><tr><th scope=\"row\">Grau IV</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau III</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau II</th><td>3 EA</td><td>1 EAR</td></tr><tr><th scope=\"row\">Grau I</th><td>3 EA</td><td>1 EAR</td></tr></tbody></table></div><h2>Limitação de Uso</h2><ul><li>Nível 0-5: 25 EAR</li><li>Nível 5-15: 40 EAR</li><li>Nível 15+: 60 EAR</li></ul>"
      }
    ]
  }
];

export const NEXUS_LEARNED_TECHNIQUES = Object.freeze(catalog.map(entry => Object.freeze({
  ...entry,
  levels: Object.freeze(entry.levels.map(level => Object.freeze(level)))
})));

const techniquesByKey = new Map(NEXUS_LEARNED_TECHNIQUES.map(entry => [entry.key, entry]));

function normalizedLevel(entry, value = 1) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(Math.max(Math.floor(number), 0), entry.levels.length) : 1;
}

/** Um item legado sem a flag continua sendo uma técnica customizada. */
export function getLearnedTechnique(item) {
  if (!item || (item.type && item.type !== "technique")) return null;
  const saved = (typeof item.getFlag === "function"
    ? item.getFlag("nexus-jjk", "learnedTechnique") : undefined) ??
    item.flags?.["nexus-jjk"]?.learnedTechnique;
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  const entry = techniquesByKey.get(saved.key);
  if (!entry) return null;
  return { entry, key: entry.key, level: normalizedLevel(entry, saved.level) };
}

export function getLearnedTechniqueView(item) {
  const learned = getLearnedTechnique(item);
  if (!learned) return null;
  const { entry, key, level } = learned;
  return {
    isLearned: true,
    learnedKey: key,
    learnedLevel: level,
    learnedDescription: entry.description,
    learnedLevels: entry.levels.map(({ value, title }) => ({ value, title, selected: value === level })),
    visibleLearnedLevels: entry.levels.filter(stage => stage.value <= level),
    hasLearnedLevels: entry.levels.length > 1
  };
}

/** Guarda uma descrição legível para exportações e clientes sem este catálogo. */
export function learnedTechniqueData(key, level = 1) {
  const entry = techniquesByKey.get(key);
  if (!entry) throw new Error("Escolha uma técnica aprendida válida.");
  const selectedLevel = normalizedLevel(entry, level);
  const description = entry.description + entry.levels.filter(stage => stage.value <= selectedLevel)
    .map(stage => `<section><h3>${stage.title}</h3>${stage.content}</section>`).join("");
  return {
    name: entry.name,
    type: "technique",
    img: "systems/nexus-jjk/assets/icons/tabs/tecnicas.png",
    system: { description },
    flags: { "nexus-jjk": { learnedTechnique: { key: entry.key, level: selectedLevel } } }
  };
}

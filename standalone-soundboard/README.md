# Galact's Soundboard

Módulo para Foundry VTT 14. Funciona com qualquer sistema de jogo.

## Instalar

1. Na tela inicial do Foundry, abra **Módulos → Instalar módulo**.
2. Cole este endereço no campo **URL do manifesto** e clique em **Instalar**:

   ```text
   https://raw.githubusercontent.com/Nether16/nexus-jjk-foundry/main/standalone-soundboard/module.json
   ```

3. Entre no mundo como mestre, abra **Configurações → Gerenciar módulos** e ative **Galact's Soundboard**.
4. Na barra lateral direita, clique no ícone de controles deslizantes ao lado de **Listas de Reprodução**. O Soundboard abre em uma janela separada. Se o navegador bloquear o pop-up, ele abre dentro da mesa.

As próximas versões podem ser instaladas pelo botão de atualização de módulos do próprio Foundry. O módulo funciona com qualquer sistema no Foundry 14; Soundscape Adventure e Gambit’s FXMaster são integrações opcionais.

Para instalação manual, baixe `galact-soundboard-1.13.2.zip` na [página da versão](https://github.com/Nether16/nexus-jjk-foundry/releases/tag/soundboard-v1.13.2) e extraia seu conteúdo em `Data/modules/galact-soundboard`. O arquivo `module.json` deve ficar diretamente nessa pasta.

Em mundos que usavam a instalação `nexus-soundboard`, desative a versão antiga e ative **Galact's Soundboard** com o ID `galact-soundboard`. O módulo traz os painéis, sons e configurações da versão anterior na primeira abertura.

## Configurar os sons

### Levar um painel para outro mundo

Selecione o painel e clique em **Exportar painel**. Envie o arquivo `.galacts` ao mestre da outra mesa. Com esta versão do módulo habilitada naquele mundo, ele pode clicar em **Importar painel** e selecionar o arquivo. A importação cria um painel novo com a grade, os atalhos, os volumes, os ambientes, os efeitos e os arquivos locais de áudio.

Faixas com endereço na internet continuam como links. Para rodar efeitos visuais, o mundo de destino precisa do Gambit’s FXMaster. Efeitos que dependiam de macros ou regiões do mundo original precisam ser configurados no destino.

### Criar um pad com várias faixas

1. No Soundpad, clique em **Novo mix**. Arraste um áudio da biblioteca para uma trilha. Clicar no áudio insere o clipe na posição do cursor. Use **Arquivos** para inserir direto do seletor do Foundry.
2. Arraste os clipes entre trilhas ou ao longo da régua em segundos. Arraste pelas pontas para recortar. Use **Encaixe** para colocar clipes em intervalos regulares e o zoom para acertar trechos curtos.
3. Selecione um clipe para ajustar cortes, fades, volume e reverb. Use **Após a anterior** para encaixar o clipe logo depois do anterior. Clipes no mesmo trecho tocam juntos. A **Cauda do reverb** define quanto tempo o efeito continua.
4. Clique na régua e use **Ouvir** para testar localmente a partir do cursor. Com a linha do tempo em foco, a barra de espaço toca ou interrompe a prévia. **Salvar como pad** cria o pad com o áudio mixado. O ícone de onda reabre a edição. Na engrenagem ficam o atalho e as demais configurações do pad.

O mix aceita até 32 faixas e 120 segundos, contando a cauda do reverb. Cada mix é salvo em WAV. Para importar um painel com mixes editáveis, use a versão 1.6.0 ou mais recente na mesa de destino. O pacote leva o WAV e os arquivos locais usados como fonte.

### Pads e camadas

O módulo começa com um painel vazio. No Soundpad, **Importar áudios** aceita vários arquivos do computador e cria um pad para cada um. O nome vem do arquivo, sem a extensão. Em **Novo pad → Procurar arquivo no Foundry**, escolha um áudio que já está armazenado na mesa e salve o pad. Os áudios adicionados direto ficam disponíveis na biblioteca para montar mixes e camadas. Você também pode usar as faixas das playlists do mundo.

Na edição de um pad, camada ou som-base do grupo, ajuste o volume entre 0% e 200%. Acima de 100%, o módulo amplifica a faixa durante a reprodução.

Na engrenagem do pad, clique no campo **Atalho** e aperte a combinação. O campo mostra as teclas enquanto você grava. Se você segurar **Ctrl**, apertar **A** e depois **B**, o campo passa de **Ctrl + A** para **Ctrl + B**. Clique em **Salvar** para aplicar a última combinação. Em **Escolher teclas do atalho**, você também pode configurar manualmente, inclusive teclas do teclado numérico como **Num 1**.

Na mesma tela, escolha **Modo do atalho**. **Tocar / parar** alterna entre reprodução e parada. **Reiniciar a cada toque** volta ao início mesmo em pads em loop. Em **Reiniciar / dois toques pausam**, um toque inicia, retoma ou reinicia, conforme o estado do pad. Dois toques rápidos pausam no ponto atual. **Padrão do pad** mantém o comportamento anterior e alterna os loops e reinicia os efeitos avulsos.

Os atalhos do painel selecionado funcionam na janela principal do Foundry mesmo com o Soundpad fechado. Os campos de texto continuam disponíveis para digitação.

Para excluir um painel, selecione-o e abra **Editar painel → Excluir painel**. A exclusão remove os pads e moods daquele painel. Ao excluir o último, o módulo cria um painel vazio.

- **Soundscape Adventure** é opcional e habilita a importação de ambientes e a seleção de faixas da biblioteca do módulo.
- **Gambit’s FXMaster** é opcional e habilita efeitos visuais nos pads e nas camadas de ambiente.

Escolha uma partícula ou um filtro e abra **Configurar no Gambit’s FXMaster** para acessar os controles nativos do efeito. A opção **Copiar da cena atual** carrega os parâmetros de um efeito configurado na cena para o pad ou a camada.

## Grupos de ambientes

Crie um grupo na seção **Ambientes** e escolha esse grupo no editor de cada mood que deve usá-lo.

Na engrenagem do ambiente ou do grupo, escolha **Ao ativar → Tocar junto com os outros** para somá-lo aos ambientes ativos. Use **Substituir ambientes ativos** para desligar os anteriores ao ligar esse ambiente. A configuração padrão mantém o comportamento de substituir. Clique de novo em um ambiente ativo para desligá-lo sozinho ou use **Parar ambientes** para desligar todos. As camadas e os efeitos de um grupo são compartilhados pelos ambientes ativos desse grupo.

Na edição de uma camada ou do som-base do grupo, use a biblioteca ou clique em **Procurar arquivo no Foundry**. Nas camadas de sons aleatórios, pode escolher arquivos um por vez e manter a seleção das faixas anteriores. Os arquivos usados ficam disponíveis na biblioteca do Soundboard depois de salvar.

Se uma faixa já estiver tocando no Soundboard, as camadas aleatórias sorteiam outra faixa disponível ou pulam aquele disparo. Disparar um pad tem prioridade sobre uma ocorrência aleatória do mesmo arquivo.

Na engrenagem de um ambiente, use **Duplicar ambiente** para copiar as camadas, os volumes e os efeitos. A cópia fica no mesmo grupo e pode ser renomeada antes de salvar.

- **Camadas compartilhadas** ficam disponíveis em todos os moods do grupo. Desmarque a opção de ativação inicial para deixar a camada pronta para ligar durante a sessão. O estado dela acompanha a troca entre moods do mesmo grupo.
- Com **Adicionar efeito**, configure quantos VFX quiser no grupo e em cada mood. O grupo mantém seus efeitos ao trocar de mood. Quando você inicia um mood, os efeitos dele entram junto com os do grupo. Você também pode iniciar o grupo sozinho.
- Em **Som-base dos novos ambientes**, escolha uma faixa e um volume. Ao criar um mood no grupo, a faixa entra como uma camada local em loop. Você pode desmarcar **Adicionar som-base ao ambiente** na criação ou remover essa camada do mood depois.

## Organizar a grade do Soundpad

1. Abra o painel e clique em **Organizar**. Escolha de 1 a 10 colunas.
2. Arraste a alça ao lado do nome para mover um pad. Solte sobre outro pad para trocar de lugar se os dois couberem nas novas posições. Arraste o canto inferior para mudar a largura e a altura. Com uma alça em foco, você também pode usar as setas.
3. Clique em **Novo grupo** e escolha o nome e a cor do contorno. A engrenagem do grupo permite mudar a cor depois. Coloque pads dentro do grupo ou mova o contorno para abranger pads inteiros. Ao mover o grupo, os pads que já estão dentro acompanham o contorno.
4. Clique em **Salvar layout** para guardar a grade daquele painel. Use **Cancelar** para descartar as mudanças.

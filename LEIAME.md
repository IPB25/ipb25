# App IPB 25 de Agosto — versão 1

Web app (PWA) da Igreja Presbiteriana 25 de Agosto.

## Como abrir no VS Code

1. Instale o **VS Code**: https://code.visualstudio.com
2. No VS Code, abra a aba de Extensões (ícone de quadradinhos na lateral), procure **Live Server** (de Ritwick Dey) e instale.
3. Descompacte esta pasta e abra pelo menu **Arquivo → Abrir Pasta…**.
4. Clique com o botão direito em `index.html` → **Open with Live Server**.
   O app abre no navegador e se atualiza sozinho a cada vez que você salva um arquivo.

> Não abra o `index.html` com dois cliques: o navegador bloqueia a leitura dos arquivos de dados assim. Use sempre o Live Server.

Para ver como fica no celular: no navegador, aperte **F12** e clique no ícone de celular (modo dispositivo).

## O que é cada arquivo

| Arquivo | Para que serve |
|---|---|
| `index.html` | Estrutura do app: cabeçalho, telas e barra de abas |
| `css/estilo.css` | Visual: cores, fontes, espaçamentos |
| `js/app.js` | Lógica: lê os dados e monta cada tela |
| `js/conta.js` e `js/config.js` | Login e conexão com o Supabase |
| `supabase/` | Comandos SQL para colar no Supabase |
| `dados/igreja.json` | Informações fixas: endereço, Pix, programação, conselho |
| `dados/boletim.json` | **O boletim da semana** — é o arquivo que muda todo domingo |
| `manifest.json` | Nome, ícone e cores usados quando o app é instalado |
| `sw.js` | Service worker: permite instalar e abrir sem internet |
| `icons/` | Ícones gerados a partir da logo |

## Atualizar o boletim da semana

Edite `dados/boletim.json`: data, título, versículo, texto pastoral, avisos, agenda, liturgia, catecismo e escala.
Cuidado com as vírgulas e aspas: o VS Code sublinha em vermelho se algo ficar errado.

Na próxima etapa isso vai ser feito por uma tela de administrador, sem mexer em código.

## Cores da identidade

- Verde da logo: `#1E5631`
- Papel (fundo): `#F3ECDE`
- Dourado: `#8C6A35`
- Texto: `#2D3527`
- Fontes: **Marcellus** (títulos) e **Figtree** (textos)

## Próximas etapas

1. Publicar grátis (GitHub Pages ou Netlify) para testar no celular
2. Login de membros e administradores (Supabase)
3. Fotos com envio pelos membros e aprovação pelos admins (Google Drive)
4. Bíblia, hinário, sociedades internas, aniversariantes, escalas

## Login (Supabase)

- `js/config.js`: endereço do projeto e chave **publishable** (pública).
- `js/conta.js`: funções que falam com o Supabase (entrar, cadastrar, aprovar…).
- `supabase/01-login-e-membros.sql`: cria a tabela de membros, as regras de segurança e a escala restrita. Rode uma vez no **SQL Editor** do Supabase.
- `supabase/02-primeiro-admin.sql`: transforma a sua conta na primeira administradora (rode depois de se cadastrar pelo app).

Fluxo: a pessoa cria conta → fica "aguardando aprovação" → um admin aprova em **Mais → Administração** → ela passa a ver as áreas de membros (por enquanto, a escala no Boletim).

## Privacidade e uso de imagem (LGPD)

- `dados/privacidade.json`: texto da Política de Privacidade (baseado na cartilha de LGPD da IPB). Ao mudar o texto de forma importante, troque o campo `versao`: todos os membros verão o pop-up de novo para confirmar.
- `supabase/03-consentimento-imagem.sql`: cria as colunas de autorização, o histórico de consentimentos e a função que registra as escolhas.
- No cadastro: aceite obrigatório da Política + duas autorizações opcionais (fotos no app / redes sociais).
- Quem já tinha conta vê um pop-up no próximo acesso.
- Admins veem em **Mais → Administração → Autorizações de imagem** quem não autorizou.
- Imagens de crianças e adolescentes: usar termo em papel assinado pelos responsáveis (Anexo II da cartilha da IPB).

## Galeria de fotos (Google Drive)

- `js/fotos.js`: tela de Fotos (álbuns, envio, aprovação, visualizador).
- `js/config-fotos.js`: endereço da "ponte" do Google Apps Script (termina em `/exec`).
- `google-apps-script/Codigo.gs` (fora da pasta do app): código da ponte, colado em script.google.com. Fica na conta Google da mídia e guarda as fotos na pasta **App IPB25 - Fotos** do Drive.
- Fluxo: admin cria o álbum → membros enviam (o app reduz as fotos para no máximo 1600 px e remove dados de localização) → admin aprova ou recusa em **Fotos → Para aprovar** → as aprovadas aparecem no álbum, com opção de baixar.
- Ao mudar o `Codigo.gs`, publique de novo em **Implantar → Gerenciar implantações → editar (lápis) → Versão: Nova versão**.

## Publicar o boletim pelo app

- `supabase/04-boletins.sql`: cria a tabela de boletins (publicados são públicos; rascunhos, só admins) e já inclui o boletim de 29/11/2026.
- `js/editor-boletim.js`: tela **Mais → Administração → Editar boletim**.
- Toda semana: **Novo boletim (copiar o mais recente)** → ajuste data, tema, texto, avisos, agenda, liturgia, catecismo e motivos → **Publicar**. O app de todos atualiza sozinho, sem GitHub.
- A liturgia e o catecismo podem ser colados direto do boletim do Word.
- O arquivo `dados/boletim.json` continua só como reserva (caso o Supabase esteja fora do ar).

## PDF do boletim

- `supabase/05-pdf-boletins.sql`: cria a "gaveta" de arquivos `boletins` no Supabase Storage (privada: só membros aprovados baixam, porque o PDF traz telefones e escala) e a coluna `pdf_path`.
- `js/ler-pdf-boletim.js`: lê o PDF feito no Word (usa a biblioteca pdf.js) e preenche o editor.
- Editor → **Importar o PDF do boletim** → confira os campos → **Publicar**. O PDF é guardado junto.
- Aba Boletim: escolher boletins anteriores, **Baixar PDF** (membros) e **Imprimir ou salvar em PDF** (todos).
- A escala de pregadores e diáconos não é importada do PDF (fica na área de membros).

## Ícones das redes sociais

O app mostra os ícones oficiais se estes arquivos existirem na pasta `icons/`:
`instagram.png`, `youtube.png`, `facebook.png` (quadrados, de preferência 96×96 px ou maiores).
Baixe-os das páginas oficiais de marca de cada rede (Meta Brand Resources para Instagram e Facebook; YouTube Brand Resources).
Sem os arquivos, aparecem os nomes das redes.

## Aba Escalas

- `supabase/07-escalas-em-abas.sql`: escalas em abas (Pregadores e diáconos, EBD, Som e mídia, Ministério Vida); passa novembro para o formato novo.
- `js/escalas.js`: aba **Escalas**, visível só para membros aprovados. Admins clicam em **Editar a escala do mês** → **Incluir todos os domingos do mês** → preenchem → **Salvar**.
- Cada aba tem suas funções (ex.: EBD: classes; Som e mídia: Manhã e Noite), que podem ser mudadas por mês.
- Ao importar o PDF do boletim, pregadores e diáconos do mês entram sozinhos na escala (sem apagar som e mídia).
- O membro vê em destaque os dias em que o nome dele aparece.

## Impressão do boletim

O botão **Imprimir** gera uma versão própria para papel: cabeçalho e rodapé verdes com a logo, a sarça como marca d'água, o texto pastoral e, no fim, as programações e o endereço.

## Texto pastoral com formatação

- `js/texto-rico.js`: negrito, itálico, sublinhado e cores da paleta (verde, dourado, vinho, azul, cinza).
- No editor do boletim, selecione o trecho e use a barra. Ao colar do Word, negrito e itálico são mantidos; o resto é limpo por segurança.
- O texto formatado aparece no app e na impressão.

## Vídeos nos álbuns

- Vídeos ficam no YouTube como "Não listado" e tocam dentro do álbum. Opcional: link do Google Drive para baixar o arquivo.
- Cada álbum pode ter um link de pasta do Google Drive (ou álbum compartilhado do Google Fotos) para os membros enviarem vídeos.
- Admin: dentro do álbum → **Editar vídeos**. Os dados ficam no Supabase (conteudo_restrito, chave `videos-<id do álbum>`), visíveis só para membros.

## Vídeos recentes do canal (Início)

- A ponte (`Codigo.gs`) lê a lista pública dos últimos vídeos do canal e o app mostra os 6 mais recentes no Início, para todos.
- Para ativar: no Apps Script, preencha `const YOUTUBE_CANAL = 'UC...';` com o ID do canal e publique uma nova versão. Enquanto estiver vazio, a faixa fica escondida.
- Shorts ficam de fora (`IGNORAR_SHORTS = true`). A lista é atualizada a cada 30 minutos.

## Capa dos álbuns

- Admin: abra uma foto do álbum → **Usar como capa**. A escolha fica no Supabase (conteudo_restrito, chave `capas-albuns`).
- Sem escolha (ou se a foto escolhida for excluída), a capa volta a ser a primeira foto do álbum.

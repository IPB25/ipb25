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

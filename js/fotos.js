/*
  fotos.js — galeria de fotos (álbuns no Google Drive).
  Conversa com a "ponte" do Google Apps Script (js/config-fotos.js).

  - Membros aprovados: veem os álbuns, ampliam e baixam fotos, enviam fotos.
  - Admins: criam álbuns, aprovam ou recusam fotos enviadas, excluem fotos.
*/
{
  const URL_PONTE = (window.CONFIG_FOTOS || {}).url || '';
  const ponteConfigurada = /^https:\/\/script\.google\.com\//.test(URL_PONTE);
  const MAX_FOTOS_POR_ENVIO = 30;
  const LADO_MAXIMO = 1600;      // px — boa qualidade no celular, arquivo leve
  const QUALIDADE_JPEG = 0.82;

  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const miniatura = (id, largura) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${largura}`;
  const linkBaixar = (id) => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  const dataBR = (iso) => (iso || '').split('-').reverse().join('/');

  let temporizador;
  function avisar(msg) {
    const el = document.getElementById('aviso-rapido');
    el.textContent = msg; el.classList.add('visivel');
    clearTimeout(temporizador); temporizador = setTimeout(() => el.classList.remove('visivel'), 2600);
  }

  // ---------- Comunicação com a ponte ----------
  async function api(acao, dados = {}) {
    const token = await Conta.token();
    // Corpo como texto simples: evita bloqueios de navegador (CORS) com o Google
    const resposta = await fetch(URL_PONTE, { method: 'POST', body: JSON.stringify({ acao, token, ...dados }) });
    const json = await resposta.json();
    if (!json.ok) throw new Error(json.erro || 'Algo deu errado.');
    return json.dados;
  }

  // ---------- Compressão da foto antes de enviar ----------
  async function comprimir(arquivo) {
    const url = URL.createObjectURL(arquivo);
    try {
      const img = await new Promise((ok, falha) => {
        const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = url;
      });
      const escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * escala);
      canvas.height = Math.round(img.naturalHeight * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      // Redesenhar também remove os dados escondidos da foto (localização do GPS etc.)
      const dataUrl = canvas.toDataURL('image/jpeg', QUALIDADE_JPEG);
      return dataUrl.split(',')[1];
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------- Estado da tela ----------
  let estado = { usuario: null, membro: null };
  let albuns = null;          // lista carregada da ponte
  let albumAberto = null;     // { id, nome, data, fotos: [...] }
  let pendentes = null;       // só admins
  let painel = null;          // 'enviar' | 'novo-album' | null
  let carregando = false;
  let erroGeral = '';
  let selecionando = false;          // modo de seleção no álbum
  let selecionadas = new Set();      // ids das fotos marcadas
  let prontasParaSalvar = null;      // arquivos baixados, esperando o toque em "Salvar"
  const MAX_SELECAO = 50;

  // ---------- Capas escolhidas pelos admins ----------
  // Guardadas no Supabase (conteudo_restrito, chave "capas-albuns"): { idDoAlbum: idDaFoto }
  let capas = (() => { try { return JSON.parse(localStorage.getItem('ipb25-capas') || '{}'); } catch { return {}; } })();
  const capaDe = (a) => capas[a.id] || a.capa;
  async function carregarCapas() {
    try {
      capas = (await Conta.restrito('capas-albuns')) || {};
      try { localStorage.setItem('ipb25-capas', JSON.stringify(capas)); } catch { /* sem espaço */ }
    } catch { /* fica a cópia guardada */ }
  }
  async function salvarCapa(albumId, fotoId) {
    const atuais = (await Conta.restrito('capas-albuns')) || {};   // lê de novo para não apagar escolhas de outro admin
    if (fotoId) atuais[albumId] = fotoId; else delete atuais[albumId];
    await Conta.salvarRestrito('capas-albuns', atuais);
    capas = atuais;
    try { localStorage.setItem('ipb25-capas', JSON.stringify(capas)); } catch { /* sem espaço */ }
  }
  let editandoVideos = false;        // painel de vídeos aberto (admins)

  // ---------- Vídeos do álbum (YouTube) ----------
  // Guardados no Supabase (conteudo_restrito, chave "videos-<id do álbum>"):
  // { videos: [{ titulo, url, baixar }], envio: "link da pasta para os membros enviarem vídeos" }
  const idDoYoutube = (url) => {
    const m = String(url || '').match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})/);
    return m ? m[1] : null;
  };
  // Links aceitos para baixar e para enviar: só Google Drive e Google Fotos
  const linkGoogle = (url) => /^https:\/\/(drive\.google\.com|photos\.google\.com|photos\.app\.goo\.gl)\//.test(String(url || '').trim());

  function htmlVideos() {
    const v = albumAberto.videos;
    if (v === null) return '';
    if (editandoVideos) return htmlEditarVideos();
    const lista = v.videos || [];
    if (!lista.length && !v.envio && !ehAdmin()) return '';
    return `<div class="bloco videos-album">
      <h2>Vídeos</h2>
      ${lista.length ? `<div class="grade-videos">${lista.map((x) => {
        const id = idDoYoutube(x.url);
        return id ? `<div class="video-item">
          <button class="video-capa" type="button" data-f="tocar-video" data-video="${esc(id)}" aria-label="Assistir: ${esc(x.titulo || 'vídeo')}">
            <img src="https://i.ytimg.com/vi/${esc(id)}/hqdefault.jpg" alt="" loading="lazy">
            <span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
          </button>
          <div class="video-legenda">
            <strong>${esc(x.titulo || 'Vídeo')}</strong>
            ${linkGoogle(x.baixar) ? `<a class="link" href="${esc(x.baixar)}" target="_blank" rel="noopener">Baixar vídeo</a>` : ''}
          </div>
        </div>` : '';
      }).join('')}</div>` : '<p class="nota">Nenhum vídeo neste álbum ainda.</p>'}
      <div class="linha-botoes">
        ${linkGoogle(v.envio) ? `<a class="botao claro" href="${esc(v.envio)}" target="_blank" rel="noopener">Enviar vídeos deste evento</a>` : ''}
        ${ehAdmin() ? '<button class="botao claro" type="button" data-f="editar-videos">Editar vídeos</button>' : ''}
      </div>
      ${linkGoogle(v.envio) ? '<p class="nota">O envio abre a pasta do evento no Google. A equipe de mídia escolhe o que vai para o álbum.</p>' : ''}
    </div>`;
  }

  const linhaVideo = (x = {}) => `<div class="cartao linha-video" data-linha-video>
      <label class="campo"><span>Título</span><input type="text" name="titulo" value="${esc(x.titulo)}" placeholder="Ex.: Coral no Culto de Natal"></label>
      <label class="campo"><span>Link do YouTube <em class="nota">(publique como “Não listado”)</em></span><input type="url" name="url" value="${esc(x.url)}" placeholder="https://youtu.be/..."></label>
      <label class="campo"><span>Link para baixar <em class="nota">(opcional: arquivo no Google Drive)</em></span><input type="url" name="baixar" value="${esc(x.baixar)}" placeholder="https://drive.google.com/..."></label>
      <button class="link remover" type="button" data-f="remover-video">Remover vídeo</button>
    </div>`;

  function htmlEditarVideos() {
    const v = albumAberto.videos;
    return `<form class="bloco editor-videos" data-form-fotos="videos" novalidate>
      <h2>Editar vídeos</h2>
      <div data-lista-videos>${(v.videos || []).map(linhaVideo).join('')}</div>
      <button class="botao claro" type="button" data-f="adicionar-video">+ Adicionar vídeo</button>
      <div class="cartao">
        <label class="campo"><span>Link para os membros enviarem vídeos <em class="nota">(pasta do Google Drive ou álbum compartilhado do Google Fotos)</em></span>
          <input type="url" name="envio" value="${esc(v.envio)}" placeholder="https://drive.google.com/drive/folders/..."></label>
      </div>
      <p class="mensagem" role="status"></p>
      <div class="linha-botoes">
        <button class="botao" type="submit">Salvar vídeos</button>
        <button class="botao claro" type="button" data-f="cancelar-videos">Cancelar</button>
      </div>
    </form>`;
  }

  async function salvarVideos(form) {
    const msg = form.querySelector('.mensagem');
    const videos = [...form.querySelectorAll('[data-linha-video]')].map((l) => ({
      titulo: l.querySelector('[name=titulo]').value.trim(),
      url: l.querySelector('[name=url]').value.trim(),
      baixar: l.querySelector('[name=baixar]').value.trim()
    })).filter((x) => x.url || x.titulo);
    const envio = form.envio.value.trim();
    const ruim = videos.find((x) => !idDoYoutube(x.url));
    if (ruim) { msg.className = 'mensagem erro'; msg.textContent = `O link de “${ruim.titulo || 'um vídeo'}” não é do YouTube.`; return; }
    const baixarRuim = videos.find((x) => x.baixar && !linkGoogle(x.baixar));
    if (baixarRuim) { msg.className = 'mensagem erro'; msg.textContent = 'O link para baixar precisa ser do Google Drive.'; return; }
    if (envio && !linkGoogle(envio)) { msg.className = 'mensagem erro'; msg.textContent = 'O link de envio precisa ser do Google Drive ou do Google Fotos.'; return; }
    form.querySelector('[type=submit]').disabled = true;
    try {
      const dados = { videos, envio };
      await Conta.salvarRestrito('videos-' + albumAberto.id, dados);
      albumAberto.videos = dados; editandoVideos = false; render(); avisar('Vídeos salvos');
    } catch (e) { msg.className = 'mensagem erro'; msg.textContent = e.message; form.querySelector('[type=submit]').disabled = false; }
  }

  const aprovado = () => estado.membro && estado.membro.status === 'aprovado';
  const ehAdmin = () => aprovado() && estado.membro.papel === 'admin';
  const tela = () => document.getElementById('fotos');
  const telaAtiva = () => location.hash.slice(1) === 'fotos';

  function render() {
    const el = tela();
    if (!el) return;

    if (!Conta.configurado || !estado.usuario) {
      el.innerHTML = `<h1>Fotos</h1>
        <div class="bloco cartao convite"><p>As fotos dos eventos são só para membros. Entre ou crie sua conta.</p>
          <div class="linha-botoes">
            <button class="botao" type="button" data-abrir-conta="entrar">Entrar</button>
            <button class="botao claro" type="button" data-abrir-conta="cadastro">Criar conta</button>
          </div></div>`;
      return;
    }
    if (!aprovado()) {
      el.innerHTML = `<h1>Fotos</h1><div class="bloco cartao"><p>As fotos aparecem aqui assim que seu cadastro for aprovado.</p></div>`;
      return;
    }
    if (!ponteConfigurada) {
      el.innerHTML = `<h1>Fotos</h1><div class="bloco cartao"><p>A galeria ainda não foi configurada. Cole o endereço do Apps Script em <code>js/config-fotos.js</code>.</p></div>`;
      return;
    }

    el.innerHTML = albumAberto ? htmlAlbum() : htmlInicioFotos();
  }

  function htmlBarra() {
    return `<div class="linha-botoes barra-fotos">
      <button class="botao" type="button" data-f="abrir-enviar">Enviar fotos</button>
      ${ehAdmin() ? '<button class="botao claro" type="button" data-f="abrir-novo-album">Novo álbum</button>' : ''}
    </div>
    ${painel === 'enviar' ? htmlPainelEnviar() : ''}
    ${painel === 'novo-album' ? htmlPainelNovoAlbum() : ''}`;
  }

  function htmlPainelEnviar() {
    if (!albuns || !albuns.length) {
      return `<div class="cartao painel"><p>Ainda não há álbuns. ${ehAdmin() ? 'Crie um álbum primeiro.' : 'Peça a um administrador para criar o álbum do evento.'}</p></div>`;
    }
    const escolhido = albumAberto ? albumAberto.id : '';
    return `<form class="cartao painel" data-form-fotos="enviar">
      <h3>Enviar fotos</h3>
      <p class="nota">As fotos passam pela aprovação da liderança antes de aparecer no álbum. Envie até ${MAX_FOTOS_POR_ENVIO} por vez.</p>
      <label class="campo"><span>Álbum do evento</span>
        <select name="album" required>
          ${albuns.map((a) => `<option value="${esc(a.id)}" ${a.id === escolhido ? 'selected' : ''}>${esc(a.nome)} · ${esc(dataBR(a.data))}</option>`).join('')}
        </select></label>
      <label class="campo"><span>Fotos</span><input type="file" name="arquivos" accept="image/*" multiple required></label>
      <p class="mensagem" role="status"></p>
      <div class="linha-botoes">
        <button class="botao" type="submit">Enviar</button>
        <button class="botao claro" type="button" data-f="fechar-painel">Cancelar</button>
      </div>
    </form>`;
  }

  function htmlPainelNovoAlbum() {
    const hoje = new Date();
    const iso = new Date(hoje.getTime() - hoje.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    return `<form class="cartao painel" data-form-fotos="novo-album">
      <h3>Novo álbum</h3>
      <label class="campo"><span>Nome do evento</span><input name="nome" type="text" maxlength="80" required placeholder="Ex.: Culto de Natal"></label>
      <label class="campo"><span>Data do evento</span><input name="data" type="date" value="${iso}" required></label>
      <p class="mensagem" role="status"></p>
      <div class="linha-botoes">
        <button class="botao" type="submit">Criar álbum</button>
        <button class="botao claro" type="button" data-f="fechar-painel">Cancelar</button>
      </div>
    </form>`;
  }

  function htmlModeracao() {
    if (!ehAdmin() || erroGeral) return '';
    if (pendentes === null) return `<div class="bloco"><h2>Para aprovar</h2><p class="nota">Carregando…</p></div>`;
    if (!pendentes.length) return `<div class="bloco"><h2>Para aprovar</h2><p class="nota">Nenhuma foto aguardando aprovação.</p></div>`;
    return `<div class="bloco moderacao">
      <h2>Para aprovar (${pendentes.length})</h2>
      <p class="nota">Antes de aprovar, confira em Mais → Administração quem não autorizou o uso de imagem. Toque na foto para ampliar.</p>
      <div class="linha-botoes">
        <button class="botao" type="button" data-f="moderar" data-decisao="aprovar">Aprovar selecionadas</button>
        <button class="botao claro" type="button" data-f="moderar" data-decisao="recusar">Recusar selecionadas</button>
        <button class="link" type="button" data-f="selecionar-todas">Selecionar todas</button>
      </div>
      <ul class="grade-fotos">
        ${pendentes.map((p) => `<li class="foto-pendente">
          <button type="button" class="foto" data-f="ver-pendente" data-id="${esc(p.id)}" aria-label="Ampliar foto">
            ${p.miniatura ? `<img src="${esc(p.miniatura)}" alt="">` : '<span class="sem-mini">Foto</span>'}
          </button>
          <label class="marcar"><input type="checkbox" value="${esc(p.id)}"> <span>${esc(p.album.split(' · ').slice(1).join(' · ') || p.album)}</span></label>
          <small>por ${esc(p.enviadoPor)}</small>
        </li>`).join('')}
      </ul>
    </div>`;
  }

  function htmlInicioFotos() {
    let lista;
    if (erroGeral) lista = `<div class="cartao"><p>${esc(erroGeral)}</p><button class="botao claro" type="button" data-f="recarregar">Tentar de novo</button></div>`;
    else if (albuns === null) lista = '<p class="nota">Carregando álbuns…</p>';
    else if (!albuns.length) lista = `<div class="cartao"><p>Nenhum álbum ainda.</p></div>`;
    else lista = `<ul class="grade-albuns">${albuns.map((a) => `
      <li><button type="button" class="album" data-f="abrir-album" data-id="${esc(a.id)}">
        <span class="capa">${capaDe(a) ? `<img src="${esc(miniatura(capaDe(a), 500))}" alt="" loading="lazy"
          ${a.capa && capaDe(a) !== a.capa ? `data-reserva="${esc(miniatura(a.capa, 500))}" onerror="this.onerror=null;this.src=this.dataset.reserva"` : ''}>` : ''}</span>
        <strong>${esc(a.nome)}</strong>
        <small>${esc(dataBR(a.data))} · ${a.total} ${a.total === 1 ? 'foto' : 'fotos'}</small>
      </button></li>`).join('')}</ul>`;
    return `<h1>Fotos</h1>${htmlBarra()}${htmlModeracao()}<div class="bloco"><h2>Álbuns</h2>${lista}</div>`;
  }

  function htmlAlbum() {
    const a = albumAberto;
    const fotos = a.fotos;
    return `<button class="link" type="button" data-f="voltar">← Todos os álbuns</button>
      <div class="sobre">${esc(dataBR(a.data))}</div>
      <h1>${esc(a.nome)}</h1>
      ${selecionando ? '' : htmlBarra()}
      ${selecionando ? '' : htmlVideos()}
      ${fotos && fotos.length ? `<h2 class="titulo-fotos">Fotos</h2>
        ${ehAdmin() && !selecionando ? '<p class="nota">Para escolher a capa do álbum, abra uma foto e toque em “Usar como capa”.</p>' : ''}
        ${htmlBarraSelecao()}` : ''}
      <div class="bloco">
        ${fotos === null ? '<p class="nota">Carregando fotos…</p>'
          : !fotos.length ? '<div class="cartao"><p>Este álbum ainda não tem fotos aprovadas.</p></div>'
          : `<ul class="grade-fotos ${selecionando ? 'selecionando' : ''}">${fotos.map((f, i) => `<li>
              <button type="button" class="foto ${selecionadas.has(f.id) ? 'marcada' : ''}" data-f="${selecionando ? 'marcar' : 'ver-foto'}" data-i="${i}"
                aria-label="${selecionando ? (selecionadas.has(f.id) ? 'Desmarcar' : 'Marcar') : 'Ampliar'} foto ${i + 1}" ${selecionando ? `aria-pressed="${selecionadas.has(f.id)}"` : ''}>
                <img src="${esc(miniatura(f.id, 400))}" alt="" loading="lazy">
                ${selecionando ? '<span class="marcador" aria-hidden="true"></span>' : ''}
                ${!selecionando && capas[a.id] === f.id ? '<span class="selo-capa">Capa</span>' : ''}
              </button></li>`).join('')}</ul>`}
      </div>`;
  }

  // Barra de seleção: escolher fotos e baixar todas de uma vez
  function htmlBarraSelecao() {
    if (!selecionando) {
      return `<div class="linha-botoes barra-selecao-inicio">
        <button class="botao claro" type="button" data-f="selecionar">Selecionar fotos para baixar</button>
      </div>`;
    }
    const n = selecionadas.size;
    return `<div class="barra-selecao" role="toolbar" aria-label="Fotos selecionadas">
      <strong>${n} ${n === 1 ? 'selecionada' : 'selecionadas'}</strong>
      <div class="linha-botoes">
        ${prontasParaSalvar
          ? `<button class="botao" type="button" data-f="salvar-celular">Salvar ${prontasParaSalvar.length} no celular</button>`
          : `<button class="botao" type="button" data-f="baixar-selecionadas" ${n ? '' : 'disabled'}>Baixar</button>`}
        <button class="botao claro" type="button" data-f="marcar-todas">${n === albumAberto.fotos.length ? 'Desmarcar todas' : 'Marcar todas'}</button>
        <button class="botao claro" type="button" data-f="cancelar-selecao">Cancelar</button>
      </div>
      <p class="mensagem" id="msg-download" role="status"></p>
    </div>`;
  }

  // ---------- Visualizador (ampliar, baixar, navegar) ----------
  let visor, fotoAtual = 0;
  function montarVisor() {
    visor = document.createElement('div');
    visor.className = 'visor';
    visor.setAttribute('role', 'dialog');
    visor.setAttribute('aria-modal', 'true');
    document.body.appendChild(visor);
    visor.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) { if (e.target === visor) fecharVisor(); return; }
      const acao = b.dataset.v;
      if (acao === 'fechar') fecharVisor();
      if (acao === 'anterior') mostrarFoto(fotoAtual - 1);
      if (acao === 'proxima') mostrarFoto(fotoAtual + 1);
      if (acao === 'excluir') excluirAtual(b);
      if (acao === 'capa') definirCapa(b);
    });
    document.addEventListener('keydown', (e) => {
      if (!visor.classList.contains('aberto')) return;
      if (e.key === 'Escape') fecharVisor();
      if (e.key === 'ArrowLeft' && albumAberto) mostrarFoto(fotoAtual - 1);
      if (e.key === 'ArrowRight' && albumAberto) mostrarFoto(fotoAtual + 1);
    });
  }
  const fecharVisor = () => visor.classList.remove('aberto');

  function mostrarFoto(i) {
    const fotos = albumAberto.fotos;
    fotoAtual = (i + fotos.length) % fotos.length;
    const f = fotos[fotoAtual];
    visor.innerHTML = `
      <img src="${esc(miniatura(f.id, 1600))}" alt="Foto ${fotoAtual + 1} de ${fotos.length}">
      <div class="visor-barra">
        <button type="button" data-v="anterior" aria-label="Anterior">‹</button>
        <span>${fotoAtual + 1} / ${fotos.length}</span>
        <button type="button" data-v="proxima" aria-label="Próxima">›</button>
        <a href="${esc(linkBaixar(f.id))}" target="_blank" rel="noopener">Baixar</a>
        ${ehAdmin() ? (capas[albumAberto.id] === f.id
          ? '<button type="button" data-v="capa" disabled>✓ É a capa</button>'
          : '<button type="button" data-v="capa">Usar como capa</button>') : ''}
        ${ehAdmin() ? '<button type="button" data-v="excluir">Excluir</button>' : ''}
        <button type="button" data-v="fechar">Fechar</button>
      </div>`;
    visor.classList.add('aberto');
  }

  async function definirCapa(botao) {
    const f = albumAberto.fotos[fotoAtual];
    botao.disabled = true; botao.textContent = 'Salvando…';
    try {
      await salvarCapa(albumAberto.id, f.id);
      avisar('Capa do álbum atualizada');
      mostrarFoto(fotoAtual);   // atualiza o botão
      render();                 // atualiza o selo "Capa" na grade
    } catch (e) { avisar(e.message); botao.disabled = false; botao.textContent = 'Usar como capa'; }
  }

  async function excluirAtual(botao) {
    if (botao.dataset.confirmar !== 'sim') {   // pede um segundo toque para confirmar
      botao.dataset.confirmar = 'sim'; botao.textContent = 'Confirmar exclusão'; return;
    }
    const f = albumAberto.fotos[fotoAtual];
    botao.disabled = true;
    try {
      await api('excluir', { id: f.id });
      if (capas[albumAberto.id] === f.id) await salvarCapa(albumAberto.id, null).catch(() => {});
      albumAberto.fotos.splice(fotoAtual, 1);
      fecharVisor(); avisar('Foto excluída'); albuns = null; render(); carregarAlbuns();
    } catch (e) { avisar(e.message); botao.disabled = false; }
  }

  async function verPendente(id) {
    visor.innerHTML = '<p class="nota">Carregando…</p>';
    visor.classList.add('aberto');
    try {
      const src = await api('verPendente', { id });
      visor.innerHTML = `<img src="${esc(src)}" alt="Foto aguardando aprovação">
        <div class="visor-barra"><button type="button" data-v="fechar">Fechar</button></div>`;
    } catch (e) { fecharVisor(); avisar(e.message); }
  }

  // ---------- Carregamentos ----------
  // Cópia da lista de álbuns no aparelho: a tela abre na hora e atualiza em seguida
  const lerAlbunsGuardados = () => { try { return JSON.parse(localStorage.getItem('ipb25-albuns') || 'null'); } catch { return null; } };
  const guardarAlbuns = (l) => { try { localStorage.setItem('ipb25-albuns', JSON.stringify(l)); } catch { /* sem espaço: tudo bem */ } };

  async function carregarAlbuns() {
    if (carregando) return;
    carregando = true; erroGeral = '';
    if (albuns === null) { const guardados = lerAlbunsGuardados(); if (guardados) { albuns = guardados; render(); } }
    // Álbuns primeiro; as fotos para aprovar (admins) chegam logo depois, sem segurar a tela
    const pedidoPendentes = ehAdmin() ? api('pendentes').then((p) => { pendentes = p; render(); }).catch(() => { pendentes = []; render(); }) : null;
    try {
      [albuns] = await Promise.all([api('albuns'), carregarCapas()]);
      guardarAlbuns(albuns);
    } catch (e) {
      if (!albuns) erroGeral = e.message.includes('fetch') ? 'Sem conexão com a galeria. Verifique a internet.' : e.message;
    }
    carregando = false;
    render();
    await pedidoPendentes;
  }

  async function abrirAlbum(id) {
    const a = albuns.find((x) => x.id === id);
    albumAberto = { ...a, fotos: null, videos: null };
    painel = null; editandoVideos = false; render(); window.scrollTo(0, 0);
    const pedidoVideos = Conta.restrito('videos-' + id)
      .then((v) => { albumAberto.videos = v || { videos: [], envio: '' }; })
      .catch(() => { albumAberto.videos = { videos: [], envio: '' }; });
    try { albumAberto.fotos = await api('fotos', { album: id }); }
    catch (e) { avisar(e.message); albumAberto.fotos = []; }
    await pedidoVideos;
    render();
  }

  // ---------- Download de várias fotos ----------
  const ehIphone = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ehAndroid = () => /Android/i.test(navigator.userAgent);

  function base64ParaArquivo(item) {
    const binario = atob(item.base64);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return new File([bytes], item.nome, { type: item.tipo || 'image/jpeg' });
  }

  function baixarArquivo(blob, nome) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function carregarJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return new Promise((ok, falha) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
      sc.onload = () => ok(window.JSZip); sc.onerror = () => falha(new Error('Não foi possível preparar o arquivo .zip'));
      document.head.appendChild(sc);
    });
  }

  function atualizarBarraSelecao() {
    const barra = tela().querySelector('.barra-selecao');
    if (barra) barra.outerHTML = htmlBarraSelecao();
  }
  const msgDownload = (t, erro) => { const m = tela().querySelector('#msg-download'); if (m) { m.className = 'mensagem' + (erro ? ' erro' : ''); m.textContent = t; } };

  async function baixarSelecionadas(botao) {
    const ids = albumAberto.fotos.map((f) => f.id).filter((id) => selecionadas.has(id));
    if (!ids.length) return;
    botao.disabled = true;
    const arquivos = [];
    try {
      for (let i = 0; i < ids.length; i += 10) {   // a ponte entrega em partes de até 10
        msgDownload(`Preparando ${Math.min(i + 10, ids.length)} de ${ids.length}…`);
        const parte = await api('arquivos', { ids: ids.slice(i, i + 10) });
        parte.forEach((item) => arquivos.push(base64ParaArquivo(item)));
      }
    } catch (e) { botao.disabled = false; msgDownload(e.message, true); return; }

    if (ehIphone() || ehAndroid()) {
      // No celular, salvar precisa de um toque novo (regra dos navegadores)
      prontasParaSalvar = arquivos;
      atualizarBarraSelecao();
      msgDownload('Pronto! Toque em “Salvar no celular”.');
      return;
    }
    // Computador: 1 foto baixa direto; várias vêm num arquivo .zip
    try {
      if (arquivos.length === 1) baixarArquivo(arquivos[0], arquivos[0].name);
      else {
        msgDownload('Montando o arquivo .zip…');
        const JSZip = await carregarJSZip();
        const zip = new JSZip();
        arquivos.forEach((f) => zip.file(f.name, f));
        baixarArquivo(await zip.generateAsync({ type: 'blob' }), `Fotos - ${albumAberto.nome}.zip`);
      }
      avisar(`${arquivos.length} ${arquivos.length === 1 ? 'foto baixada' : 'fotos baixadas'}`);
      sairDaSelecao();
    } catch (e) { botao.disabled = false; msgDownload(e.message, true); }
  }

  async function salvarNoCelular() {
    const arquivos = prontasParaSalvar;
    // iPhone (e Android quando aceitar): menu de compartilhar → "Salvar imagens"
    if (ehIphone() && navigator.canShare && navigator.canShare({ files: arquivos })) {
      try { await navigator.share({ files: arquivos }); sairDaSelecao(); avisar('Fotos prontas'); }
      catch (e) { if (e.name !== 'AbortError') msgDownload('Não deu para salvar. Tente com menos fotos.', true); }
      return;
    }
    // Android: cada foto vai para a pasta Downloads (aparece na Galeria)
    for (const f of arquivos) { baixarArquivo(f, f.name); await new Promise((r) => setTimeout(r, 400)); }
    avisar(`${arquivos.length} ${arquivos.length === 1 ? 'foto salva' : 'fotos salvas'} em Downloads`);
    sairDaSelecao();
  }

  function sairDaSelecao() { selecionando = false; selecionadas = new Set(); prontasParaSalvar = null; render(); }

  // ---------- Ações ----------
  async function enviarFotos(form) {
    const msg = form.querySelector('.mensagem');
    const arquivos = [...form.arquivos.files];
    if (!arquivos.length) { msg.className = 'mensagem erro'; msg.textContent = 'Escolha pelo menos uma foto.'; return; }
    if (arquivos.length > MAX_FOTOS_POR_ENVIO) { msg.className = 'mensagem erro'; msg.textContent = `Envie no máximo ${MAX_FOTOS_POR_ENVIO} fotos por vez.`; return; }
    const botao = form.querySelector('[type=submit]');
    botao.disabled = true;
    let ok = 0, falhas = 0;
    const album = form.album.value;
    const fila = [...arquivos];
    const mostrar = () => { msg.className = 'mensagem'; msg.textContent = `Enviando… ${ok + falhas} de ${arquivos.length} prontas`; };
    mostrar();
    // 3 envios em paralelo: bem mais rápido que um por vez
    const trabalhador = async () => {
      while (fila.length) {
        const arq = fila.shift();
        try {
          const base64 = await comprimir(arq);
          await api('enviar', { album, tipo: 'image/jpeg', base64 });
          ok++;
        } catch { falhas++; }
        mostrar();
      }
    };
    await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
    msg.className = falhas ? 'mensagem erro' : 'mensagem ok';
    msg.textContent = `${ok} ${ok === 1 ? 'foto enviada' : 'fotos enviadas'} para aprovação.` + (falhas ? ` ${falhas} não puderam ser enviadas.` : '');
    botao.disabled = false;
    form.arquivos.value = '';
    if (ehAdmin()) { pendentes = await api('pendentes').catch(() => pendentes); painel = null; render(); avisar(msg.textContent); }
  }

  async function criarAlbum(form) {
    const msg = form.querySelector('.mensagem');
    const botao = form.querySelector('[type=submit]');
    if (!form.nome.value.trim()) { msg.className = 'mensagem erro'; msg.textContent = 'Dê um nome ao álbum.'; return; }
    botao.disabled = true;
    try {
      await api('criarAlbum', { nome: form.nome.value, data: form.data.value });
      painel = null; albuns = null; render(); avisar('Álbum criado'); carregarAlbuns();
    } catch (e) { msg.className = 'mensagem erro'; msg.textContent = e.message; botao.disabled = false; }
  }

  async function moderar(decisao, botao) {
    const ids = [...tela().querySelectorAll('.foto-pendente input:checked')].map((c) => c.value);
    if (!ids.length) { avisar('Selecione ao menos uma foto'); return; }
    botao.disabled = true;
    try {
      const r = await api('moderar', { ids, decisao });
      avisar(`${r.feitas} ${r.feitas === 1 ? 'foto' : 'fotos'} ${decisao === 'aprovar' ? 'aprovada(s)' : 'recusada(s)'}`);
      pendentes = null; albuns = null; render(); carregarAlbuns();
    } catch (e) { avisar(e.message); botao.disabled = false; }
  }

  function ligarEventos() {
    const el = tela();
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      const f = b.dataset.f;
      if (f === 'abrir-enviar') { painel = painel === 'enviar' ? null : 'enviar'; render(); }
      if (f === 'abrir-novo-album') { painel = painel === 'novo-album' ? null : 'novo-album'; render(); }
      if (f === 'fechar-painel') { painel = null; render(); }
      if (f === 'abrir-album') abrirAlbum(b.dataset.id);
      if (f === 'voltar') { albumAberto = null; editandoVideos = false; selecionando = false; selecionadas = new Set(); prontasParaSalvar = null; render(); }
      if (f === 'selecionar') { selecionando = true; painel = null; render(); }
      if (f === 'cancelar-selecao') sairDaSelecao();
      if (f === 'marcar') {
        const id = albumAberto.fotos[Number(b.dataset.i)].id;
        if (selecionadas.has(id)) selecionadas.delete(id);
        else if (selecionadas.size >= MAX_SELECAO) { avisar(`Selecione no máximo ${MAX_SELECAO} fotos por vez`); return; }
        else selecionadas.add(id);
        prontasParaSalvar = null;
        b.classList.toggle('marcada', selecionadas.has(id));
        b.setAttribute('aria-pressed', selecionadas.has(id));
        atualizarBarraSelecao();
      }
      if (f === 'marcar-todas') {
        const todas = albumAberto.fotos.map((x) => x.id);
        selecionadas = selecionadas.size === todas.length ? new Set() : new Set(todas.slice(0, MAX_SELECAO));
        if (todas.length > MAX_SELECAO && selecionadas.size) avisar(`Marcadas as primeiras ${MAX_SELECAO} fotos`);
        prontasParaSalvar = null; render();
      }
      if (f === 'baixar-selecionadas') baixarSelecionadas(b);
      if (f === 'editar-videos') { editandoVideos = true; render(); }
      if (f === 'cancelar-videos') { editandoVideos = false; render(); }
      if (f === 'adicionar-video') { el.querySelector('[data-lista-videos]').insertAdjacentHTML('beforeend', linhaVideo()); el.querySelector('[data-lista-videos]').lastElementChild.querySelector('input').focus(); }
      if (f === 'remover-video') b.closest('[data-linha-video]').remove();
      if (f === 'tocar-video') {
        const quadro = document.createElement('div');
        quadro.className = 'video';
        quadro.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(b.dataset.video)}?autoplay=1&playsinline=1&rel=0"
          title="Vídeo do álbum" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
        b.replaceWith(quadro);
      }
      if (f === 'salvar-celular') salvarNoCelular();
      if (f === 'ver-foto') mostrarFoto(Number(b.dataset.i));
      if (f === 'ver-pendente') verPendente(b.dataset.id);
      if (f === 'moderar') moderar(b.dataset.decisao, b);
      if (f === 'selecionar-todas') el.querySelectorAll('.foto-pendente input').forEach((c) => (c.checked = true));
      if (f === 'recarregar') { albuns = null; render(); carregarAlbuns(); }
    });
    el.addEventListener('submit', (e) => {
      const form = e.target.closest('[data-form-fotos]');
      if (!form) return;
      e.preventDefault();
      if (form.dataset.formFotos === 'enviar') enviarFotos(form);
      if (form.dataset.formFotos === 'novo-album') criarAlbum(form);
      if (form.dataset.formFotos === 'videos') salvarVideos(form);
    });
  }

  // Carrega só quando a aba Fotos é aberta (economiza internet)
  function talvezCarregar() {
    if (telaAtiva() && aprovado() && ponteConfigurada && albuns === null && !carregando) carregarAlbuns();
  }

  window.Fotos = {
    iniciar() { montarVisor(); ligarEventos(); window.addEventListener('hashchange', talvezCarregar); },
    atualizar(novo) {
      const mudouPessoa = (novo.usuario && novo.usuario.id) !== (estado.usuario && estado.usuario.id);
      estado = novo;
      if (mudouPessoa) { albuns = null; pendentes = null; albumAberto = null; painel = null; }
      render(); talvezCarregar();
    }
  };
}

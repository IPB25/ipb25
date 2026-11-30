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
        <span class="capa">${a.capa ? `<img src="${esc(miniatura(a.capa, 500))}" alt="" loading="lazy">` : ''}</span>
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
      ${htmlBarra()}
      <div class="bloco">
        ${fotos === null ? '<p class="nota">Carregando fotos…</p>'
          : !fotos.length ? '<div class="cartao"><p>Este álbum ainda não tem fotos aprovadas.</p></div>'
          : `<ul class="grade-fotos">${fotos.map((f, i) => `<li><button type="button" class="foto" data-f="ver-foto" data-i="${i}" aria-label="Ampliar foto ${i + 1}">
              <img src="${esc(miniatura(f.id, 400))}" alt="" loading="lazy"></button></li>`).join('')}</ul>`}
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
        ${ehAdmin() ? '<button type="button" data-v="excluir">Excluir</button>' : ''}
        <button type="button" data-v="fechar">Fechar</button>
      </div>`;
    visor.classList.add('aberto');
  }

  async function excluirAtual(botao) {
    if (botao.dataset.confirmar !== 'sim') {   // pede um segundo toque para confirmar
      botao.dataset.confirmar = 'sim'; botao.textContent = 'Confirmar exclusão'; return;
    }
    const f = albumAberto.fotos[fotoAtual];
    botao.disabled = true;
    try {
      await api('excluir', { id: f.id });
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
  async function carregarAlbuns() {
    if (carregando) return;
    carregando = true; erroGeral = '';
    try {
      const [lista, pend] = await Promise.all([api('albuns'), ehAdmin() ? api('pendentes') : Promise.resolve(null)]);
      albuns = lista; pendentes = pend;
    } catch (e) { erroGeral = e.message.includes('fetch') ? 'Sem conexão com a galeria. Verifique a internet.' : e.message; }
    carregando = false;
    render();
  }

  async function abrirAlbum(id) {
    const a = albuns.find((x) => x.id === id);
    albumAberto = { ...a, fotos: null };
    painel = null; render(); window.scrollTo(0, 0);
    try { albumAberto.fotos = await api('fotos', { album: id }); }
    catch (e) { avisar(e.message); albumAberto.fotos = []; }
    render();
  }

  // ---------- Ações ----------
  async function enviarFotos(form) {
    const msg = form.querySelector('.mensagem');
    const arquivos = [...form.arquivos.files];
    if (!arquivos.length) { msg.className = 'mensagem erro'; msg.textContent = 'Escolha pelo menos uma foto.'; return; }
    if (arquivos.length > MAX_FOTOS_POR_ENVIO) { msg.className = 'mensagem erro'; msg.textContent = `Envie no máximo ${MAX_FOTOS_POR_ENVIO} fotos por vez.`; return; }
    const botao = form.querySelector('[type=submit]');
    botao.disabled = true;
    let ok = 0, falhas = 0;
    for (const [i, arq] of arquivos.entries()) {
      msg.className = 'mensagem'; msg.textContent = `Enviando ${i + 1} de ${arquivos.length}…`;
      try {
        const base64 = await comprimir(arq);
        await api('enviar', { album: form.album.value, tipo: 'image/jpeg', base64 });
        ok++;
      } catch { falhas++; }
    }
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
      if (f === 'voltar') { albumAberto = null; render(); }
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

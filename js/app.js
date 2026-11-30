/*
  App da IPB 25 de Agosto — versão 1 (só leitura, sem login ainda)

  Como funciona:
  1. Carrega dois arquivos de dados: dados/igreja.json (informações fixas)
     e dados/boletim.json (muda toda semana).
  2. Monta cada tela (Início, Agenda, Boletim, Fotos, Mais) a partir desses dados.
  3. Mostra a tela que está no endereço (#inicio, #agenda...).

  Para atualizar o boletim da semana, basta editar dados/boletim.json.
*/
{
  // ---------- Utilitários ----------

  // Protege o texto antes de colocá-lo no HTML (evita que um "<" quebre a página)
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  // "2026-12-05" -> objeto Date (meia-noite, horário local)
  const paraData = (iso, hora = '00:00') => {
    const [a, m, d] = iso.split('-').map(Number);
    const [h, min] = hora.split(':').map(Number);
    return new Date(a, m - 1, d, h, min);
  };
  const ddmm = (d) => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
  const mesmoDia = (a, b) => a.toDateString() === b.toDateString();

  function quandoTexto(d) {
    const hoje = new Date();
    const amanha = new Date(); amanha.setDate(hoje.getDate() + 1);
    const hora = d.toTimeString().slice(0, 5);
    if (mesmoDia(d, hoje)) return `Hoje às ${hora}`;
    if (mesmoDia(d, amanha)) return `Amanhã às ${hora}`;
    const dia = DIAS[d.getDay()];
    return `${dia[0].toUpperCase() + dia.slice(1)}, ${ddmm(d)} às ${hora}`;
  }

  let temporizador;
  function avisar(msg) {
    const el = document.getElementById('aviso-rapido');
    el.textContent = msg;
    el.classList.add('visivel');
    clearTimeout(temporizador);
    temporizador = setTimeout(() => el.classList.remove('visivel'), 2200);
  }

  async function copiar(texto, msg) {
    try { await navigator.clipboard.writeText(texto); avisar(msg); }
    catch { avisar('Não deu para copiar. Toque e segure no texto.'); }
  }

  // ---------- Dados ----------

  async function carregarDados() {
    // Na prévia publicada os dados já vêm embutidos; no projeto, lemos os arquivos .json
    if (window.DADOS_EMBUTIDOS) return window.DADOS_EMBUTIDOS;
    const [igreja, boletim] = await Promise.all([
      fetch('dados/igreja.json').then((r) => r.json()),
      fetch('dados/boletim.json').then((r) => r.json())
    ]);
    return { igreja, boletim };
  }

  // Calcula a próxima data de um item da programação semanal
  function proximaOcorrencia(item, agora) {
    for (let i = 0; i < 40; i++) {
      const d = new Date(agora);
      d.setDate(agora.getDate() + i);
      const [h, m] = item.hora.split(':').map(Number);
      d.setHours(h, m, 0, 0);
      if (d.getDay() !== item.dia) continue;
      if (item.primeiroDoMes && d.getDate() > 7) continue;
      if (d > agora) return d;
    }
    return null;
  }

  function proximoCompromisso(igreja, boletim) {
    const agora = new Date();
    const opcoes = igreja.programacao
      .map((p) => ({ nome: p.nome, data: proximaOcorrencia(p, agora) }))
      .concat(boletim.agenda.filter((e) => e.hora).map((e) => ({ nome: e.nome, data: paraData(e.data, e.hora) })))
      .filter((o) => o.data && o.data > agora)
      .sort((a, b) => a.data - b.data);
    return opcoes[0];
  }

  // ---------- Telas ----------

  function telaInicio({ igreja, boletim }) {
    const prox = proximoCompromisso(igreja, boletim);
    const dataBoletim = paraData(boletim.data);
    return `
      <div class="destaque">
        <div class="sobre">Próximo encontro</div>
        <h1>${esc(prox ? prox.nome : 'Culto Matinal')}</h1>
        <div class="destaque-quando">${esc(prox ? quandoTexto(prox.data) : 'Domingo às 09:00')}</div>
        <img class="destaque-arvore" src="icons/arvore.png" alt="">
      </div>

      <div class="bloco tema">
        <div class="sobre">Boletim de ${dataBoletim.getDate()} de ${MESES_LONGOS[dataBoletim.getMonth()]}</div>
        <h2>${esc(boletim.titulo)}</h2>
        <blockquote>“${esc(boletim.versiculo.texto)}”</blockquote>
        <cite>${esc(boletim.versiculo.referencia)}</cite>
        <div class="linha-botoes"><a class="botao" href="#boletim">Ler o boletim</a></div>
      </div>

      <div class="bloco">
        <h2>Avisos</h2>
        ${boletim.avisos.map((a) => `
          <div class="cartao aviso"><h3>${esc(a.titulo)}</h3><p>${esc(a.texto)}</p></div>`).join('')}
      </div>

      <div class="bloco">
        <div class="cartao">
          <div class="sobre">Dízimos e ofertas · Pix (${esc(igreja.pix.tipo)})</div>
          <div class="pix-chave">${esc(igreja.pix.chave)}</div>
          <p class="nota">${esc(igreja.pix.favorecido)} · ${esc(igreja.pix.banco)}</p>
          <div class="linha-botoes"><button class="botao" type="button" data-copiar-pix>Copiar chave Pix</button></div>
        </div>
      </div>`;
  }

  function telaAgenda({ igreja, boletim }) {
    // Agrupa a programação fixa por dia
    const grupos = {};
    igreja.programacao.forEach((p) => (grupos[p.rotulo] ||= []).push(p));
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    return `
      <h1>Agenda</h1>
      <div class="bloco">
        <h2>Próximas datas</h2>
        <div class="cartao">
          <ul class="eventos">
            ${boletim.agenda.map((e) => {
              const d = paraData(e.data);
              return `<li class="${d < hoje ? 'passado' : ''}">
                <div class="selo"><b>${d.getDate()}</b><span>${MESES[d.getMonth()]}</span></div>
                <div><strong>${esc(e.nome)}</strong>
                  <div class="nota">${esc(DIAS[d.getDay()])}${e.hora ? ' · ' + esc(e.hora.replace(':00', 'h').replace(':', 'h')) : ''}</div></div>
              </li>`;
            }).join('')}
          </ul>
        </div>
      </div>
      <div class="bloco">
        <h2>Nossas programações</h2>
        <div class="cartao">
          ${Object.entries(grupos).map(([dia, itens]) => `
            <div class="dia-rotulo">${esc(dia)}</div>
            <ul class="horarios">
              ${itens.map((i) => `<li><time>${esc(i.hora)}</time><span>${esc(i.nome)}</span></li>`).join('')}
            </ul>`).join('')}
        </div>
      </div>`;
  }

  function telaBoletim({ boletim }) {
    const d = paraData(boletim.data);
    const cultos = Object.keys(boletim.liturgia);
    const hojeISO = new Date().toISOString().slice(0, 10);
    const posturas = { '*': 'Sentada', '**': 'De pé', '***': 'De joelhos' };
    const itemLiturgia = (t) => {
      const m = t.match(/^(\*{1,3})\s*(.*)$/);
      return m
        ? `<li><span class="postura" title="Igreja ${posturas[m[1]]}">${m[1]}</span><span>${esc(m[2])}</span></li>`
        : `<li><span class="postura"></span><span>${esc(t)}</span></li>`;
    };
    return `
      <div class="sobre">Boletim Informativo · ${d.getDate()} de ${MESES_LONGOS[d.getMonth()]} de ${d.getFullYear()}</div>
      <h1>${esc(boletim.titulo)}</h1>

      <div class="bloco pastoral recolhido" id="pastoral">
        <p class="assinatura">“${esc(boletim.versiculo.texto)}” ${esc(boletim.versiculo.referencia)}</p>
        ${boletim.pastoral.map((p) => `<p>${esc(p)}</p>`).join('')}
        <p class="assinatura">${esc(boletim.autor)}</p>
        <button class="botao claro" type="button" id="btn-pastoral" aria-expanded="false">Ler texto completo</button>
      </div>

      <div class="bloco">
        <h2>Ordem litúrgica</h2>
        <div class="seletor" role="tablist">
          ${cultos.map((c, i) => `<button type="button" role="tab" aria-selected="${i === 0}" data-culto="${i}">${esc(c)}</button>`).join('')}
        </div>
        ${cultos.map((c, i) => `
          <div class="cartao liturgia" data-painel="${i}" ${i ? 'hidden' : ''}>
            ${boletim.liturgia[c].map(([ato, ...itens]) => `<h3>${esc(ato)}</h3><ul>${itens.map(itemLiturgia).join('')}</ul>`).join('')}
          </div>`).join('')}
        <p class="nota">* Igreja sentada · ** Igreja de pé · *** Igreja de joelhos</p>
      </div>

      <div class="bloco">
        <h2>${esc(boletim.catecismo.titulo)}</h2>
        ${boletim.catecismo.perguntas.map((q) => `
          <details><summary>Pergunta ${q.n}. ${esc(q.p)}</summary><p>${esc(q.r)}</p></details>`).join('')}
      </div>

      <div class="bloco">
        <h2>Motivos de oração</h2>
        <ul class="etiquetas">${boletim.oracao.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
      </div>

      ${boletim.escala ? `<div class="bloco">
        <h2>${esc(boletim.escala.titulo)}</h2>
        <table class="escala">
          <thead><tr><th>Domingo</th><th>Manhã</th><th>Noite</th><th>Diáconos</th></tr></thead>
          <tbody>
            ${boletim.escala.domingos.map((s) => `
              <tr class="${s.data === hojeISO ? 'hoje' : ''}">
                <td data-l="Domingo">${ddmm(paraData(s.data))}</td>
                <td data-l="Manhã">${esc(s.manha)}</td>
                <td data-l="Noite">${esc(s.noite)}</td>
                <td data-l="Diáconos">${s.diaconos.map(esc).join('<br>')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>` : ''}`;
  }

  function telaFotos() {
    return `
      <h1>Fotos</h1>
      <div class="bloco cartao vazio">
        <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/></svg>
        <h2>Galeria em construção</h2>
        <p>Na próxima etapa, as fotos dos eventos aparecem aqui, só para membros com login.</p>
        <ol class="passos">
          <li>Qualquer membro envia fotos de um evento.</li>
          <li>As fotos ficam aguardando aprovação.</li>
          <li>Os administradores aprovam ou descartam.</li>
          <li>As aprovadas aparecem no álbum, com opção de baixar.</li>
        </ol>
      </div>`;
  }

  function telaMais({ igreja }) {
    return `
      <h1>Nossa igreja</h1>
      <div class="bloco cartao">
        <div class="sobre">Endereço</div>
        <p>${esc(igreja.endereco)}</p>
        <div class="linha-botoes">
          <a class="botao" href="${esc(igreja.mapa)}" target="_blank" rel="noopener">Como chegar</a>
          <button class="botao claro" type="button" data-copiar="${esc(igreja.endereco)}">Copiar endereço</button>
        </div>
      </div>
      <div class="bloco cartao">
        <div class="sobre">E-mail</div>
        <p><a href="mailto:${esc(igreja.email)}">${esc(igreja.email)}</a></p>
        <p class="nota">${esc(igreja.vinculo)}</p>
      </div>
      <div class="bloco">
        <h2>Conselho</h2>
        <ul class="lista-simples cartao">${igreja.conselho.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      </div>
      <div class="bloco">
        <h2>Junta Diaconal</h2>
        <ul class="lista-simples cartao">${igreja.juntaDiaconal.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      </div>
      <div class="bloco">
        <h2>Em breve</h2>
        <ul class="etiquetas">
          <li>Bíblia</li><li>Hinário</li><li>Sociedades internas</li><li>Aniversariantes</li><li>Escalas de EBD, mídia e som</li><li>Pedidos de oração</li>
        </ul>
      </div>
      <div class="bloco cartao">
        <div class="sobre">Instale no seu celular</div>
        <p><strong>iPhone:</strong> abra no Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.</p>
        <p><strong>Android:</strong> abra no Chrome, toque nos três pontinhos e depois em “Instalar app”.</p>
      </div>`;
  }

  // ---------- Navegação ----------

  const TELAS = ['inicio', 'agenda', 'boletim', 'fotos', 'mais'];
  function mostrarTela() {
    const atual = TELAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
    TELAS.forEach((id) => document.getElementById(id).classList.toggle('ativa', id === atual));
    document.querySelectorAll('.abas a').forEach((a) =>
      a.dataset.aba === atual ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    window.scrollTo(0, 0);
  }

  // ---------- Janela de login (demonstração) ----------

  function montarLogin() {
    const janela = document.createElement('div');
    janela.className = 'janela';
    janela.innerHTML = `
      <form class="cartao" id="form-login">
        <h2>Entrar</h2>
        <p class="nota">Demonstração: o login de membros e administradores chega na próxima etapa.</p>
        <label class="campo"><span>E-mail</span><input type="email" autocomplete="email" required></label>
        <label class="campo"><span>Senha</span><input type="password" autocomplete="current-password" required></label>
        <div class="linha-botoes">
          <button class="botao" type="submit">Entrar</button>
          <button class="botao claro" type="button" id="fechar-login">Fechar</button>
        </div>
      </form>`;
    document.body.appendChild(janela);
    const fechar = () => janela.classList.remove('aberta');
    document.getElementById('btn-entrar').addEventListener('click', () => janela.classList.add('aberta'));
    janela.querySelector('#fechar-login').addEventListener('click', fechar);
    janela.addEventListener('click', (e) => { if (e.target === janela) fechar(); });
    janela.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault(); fechar(); avisar('Login disponível na próxima versão');
    });
  }

  // ---------- Início ----------

  async function iniciar() {
    let dados;
    try {
      dados = await carregarDados();
    } catch {
      document.getElementById('inicio').innerHTML =
        '<div class="cartao"><h2>Não foi possível carregar</h2><p>Abra o app pelo Live Server (não clicando duas vezes no arquivo) e confira sua conexão.</p></div>';
      document.getElementById('inicio').classList.add('ativa');
      return;
    }

    document.getElementById('inicio').innerHTML = telaInicio(dados);
    document.getElementById('agenda').innerHTML = telaAgenda(dados);
    document.getElementById('boletim').innerHTML = telaBoletim(dados);
    document.getElementById('fotos').innerHTML = telaFotos();
    document.getElementById('mais').innerHTML = telaMais(dados);

    // Botões de copiar
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-copiar-pix]')) copiar(dados.igreja.pix.chave, 'Chave Pix copiada');
      const c = e.target.closest('[data-copiar]');
      if (c) copiar(c.dataset.copiar, 'Endereço copiado');
    });

    // Ler texto pastoral completo
    const btnPastoral = document.getElementById('btn-pastoral');
    btnPastoral.addEventListener('click', () => {
      const bloco = document.getElementById('pastoral');
      const aberto = bloco.classList.toggle('recolhido') === false;
      btnPastoral.textContent = aberto ? 'Recolher texto' : 'Ler texto completo';
      btnPastoral.setAttribute('aria-expanded', aberto);
    });

    // Alternar entre Culto Matutino e Vespertino
    document.querySelectorAll('[data-culto]').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('[data-culto]').forEach((x) => x.setAttribute('aria-selected', x === b));
      document.querySelectorAll('[data-painel]').forEach((p) => (p.hidden = p.dataset.painel !== b.dataset.culto));
    }));

    montarLogin();
    mostrarTela();
    window.addEventListener('hashchange', mostrarTela);
  }

  iniciar();

  // Registra o service worker (permite instalar e usar offline)
  if ('serviceWorker' in navigator && !window.DADOS_EMBUTIDOS) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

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
  // Número da versão (aparece no fim da tela Mais). Aumente a cada atualização enviada ao GitHub.
  const VERSAO_APP = '19';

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
    const [igreja, boletim, privacidade] = await Promise.all([
      fetch('dados/igreja.json').then((r) => r.json()),
      fetch('dados/boletim.json').then((r) => r.json()),
      fetch('dados/privacidade.json').then((r) => r.json())
    ]);
    // Se já vimos um boletim publicado pelo app, ele é mais novo que o arquivo
    const guardado = lerCacheBoletim();
    const maisNovo = guardado && guardado.data >= boletim.data ? guardado : boletim;
    return { igreja, boletim: maisNovo, privacidade };
  }


  // Redes sociais lado a lado. Se o ícone oficial existir em icons/ (ver LEIAME), ele aparece;
  // senão, aparece o nome da rede.
  const htmlRedes = (igreja) => `<div class="redes">${(igreja.redes || []).map((r) => `
    <a class="rede" href="${esc(r.url)}" target="_blank" rel="noopener" aria-label="${esc(r.nome)}: ${esc(r.usuario)}" title="${esc(r.nome)}">
      ${r.icone ? `<img src="${esc(r.icone)}" alt="" onerror="this.remove()">` : ''}<span>${esc(r.nome)}</span>
    </a>`).join('')}</div>`;

  // Cultos ao vivo no YouTube: horários vêm da programação; o botão abre a live atual do canal
  function htmlAoVivo(igreja) {
    const canal = (igreja.redes || []).find((r) => r.nome === 'YouTube');
    if (!canal) return '';
    const cultos = igreja.programacao.filter((p) => p.dia === 0 && /culto/i.test(p.nome));
    if (!cultos.length) return '';
    const agora = new Date();
    const minutos = agora.getHours() * 60 + agora.getMinutes();
    const acontecendo = agora.getDay() === 0 && cultos.find((c) => {
      const [h, m] = c.hora.split(':').map(Number);
      return minutos >= h * 60 + m - 10 && minutos <= h * 60 + m + 120;
    });
    const horas = cultos.map((c) => c.hora.replace(/^0/, '').replace(':00', 'h').replace(':', 'h')).join(' e às ');
    return `
      <a class="ao-vivo ${acontecendo ? 'agora' : ''}" href="${esc(canal.url.replace(/\/$/, ''))}/live" target="_blank" rel="noopener">
        <span class="ponto" aria-hidden="true"></span>
        <span class="ao-vivo-texto">
          <strong>${acontecendo ? `Agora: ${esc(acontecendo.nome)}` : 'Cultos ao vivo no YouTube'}</strong>
          <small>Domingos às ${esc(horas)}</small>
        </span>
        <span class="botao">Assistir</span>
      </a>`;
  }

  // Cópia do último boletim no aparelho (para abrir rápido e funcionar sem internet)
  function lerCacheBoletim() {
    try { return JSON.parse(localStorage.getItem('ipb25-boletim') || 'null'); } catch { return null; }
  }
  function guardarCacheBoletim(b) {
    try { localStorage.setItem('ipb25-boletim', JSON.stringify(b)); } catch { /* sem espaço ou bloqueado: tudo bem */ }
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
      <div id="area-conta"></div>
      <div class="duas-col topo-inicio">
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
      </div>

      ${htmlAoVivo(igreja)}
      <div id="videos-canal"></div>
      <div class="duas-col alinhada">
        <div class="bloco">
          <h2>Avisos</h2>
          ${boletim.avisos.map((a) => `
            <div class="cartao aviso"><h3>${esc(a.titulo)}</h3><p>${esc(a.texto)}</p></div>`).join('')}
        </div>
        <div class="bloco">
          <h2>Nossas programações</h2>
          <div class="cartao programacao-compacta">${htmlProgramacao(igreja)}</div>
        </div>
      </div>
      <div class="duas-col alinhada">
        ${(boletim.oracao || []).length ? `<div class="bloco">
          <h2>Ore conosco</h2>
          <div class="cartao">
            <p class="nota">Motivos de oração desta semana</p>
            <ul class="etiquetas">${boletim.oracao.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          </div>
        </div>` : ''}
        <div class="bloco">
          <h2>Onde estamos</h2>
          <div class="cartao">
            <p>${esc(igreja.endereco)}</p>
            <div class="linha-botoes">
              <a class="botao" href="${esc(igreja.mapa)}" target="_blank" rel="noopener">Como chegar</a>
              <button class="botao claro" type="button" data-copiar="${esc(igreja.endereco)}">Copiar endereço</button>
            </div>
            <p class="nota contato">E-mail: <a href="mailto:${esc(igreja.email)}">${esc(igreja.email)}</a><br>${esc(igreja.vinculo)}</p>
          </div>
        </div>
      </div>
      <div class="duas-col alinhada">
        <div class="bloco">
          <h2>Dízimos e ofertas</h2>
          <div class="cartao">
            <div class="sobre">Pix (${esc(igreja.pix.tipo)})</div>
            <div class="pix-chave">${esc(igreja.pix.chave)}</div>
            <p class="nota">${esc(igreja.pix.favorecido)} · ${esc(igreja.pix.banco)}</p>
            <div class="linha-botoes"><button class="botao" type="button" data-copiar-pix>Copiar chave Pix</button></div>
          </div>
        </div>
        <div class="bloco">
          <h2>Siga a igreja</h2>
          ${htmlRedes(igreja)}
        </div>
      </div>
      <p class="rodape-inicio"><a href="#privacidade">Política de Privacidade</a></p>`;
  }

  // Programação semanal agrupada por dia (usada no Início e na Agenda)
  function htmlProgramacao(igreja) {
    const grupos = {};
    igreja.programacao.forEach((p) => (grupos[p.rotulo] ||= []).push(p));
    return Object.entries(grupos).map(([dia, itens]) => `
      <div class="dia-rotulo">${esc(dia)}</div>
      <ul class="horarios">
        ${itens.map((i) => `<li><time>${esc(i.hora)}</time><span>${esc(i.nome)}</span></li>`).join('')}
      </ul>`).join('');
  }

  // Procura uma data dentro do texto do aviso ("05/12", "06/12 às 19h30", "08 de janeiro de 2027")
  function dataDoAviso(texto, boletim) {
    const base = paraData(boletim.data);
    let dia, mes, ano;
    let m = texto.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (m) { dia = +m[1]; mes = +m[2]; ano = m[3] ? +(m[3].length === 2 ? '20' + m[3] : m[3]) : null; }
    else {
      m = texto.match(/\b(\d{1,2})\s+de\s+(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\s+de\s+(\d{4}))?/i);
      if (!m) return null;
      dia = +m[1]; mes = MESES_LONGOS.indexOf(m[2].toLowerCase()) + 1; ano = m[3] ? +m[3] : null;
    }
    if (!dia || !mes || mes > 12) return null;
    if (!ano) ano = mes < base.getMonth() ? base.getFullYear() + 1 : base.getFullYear();
    const h = texto.match(/(\d{1,2})h(\d{2})?/);
    return {
      data: `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`,
      hora: h ? `${h[1].padStart(2, '0')}:${h[2] || '00'}` : ''
    };
  }

  // Tira do começo do aviso o que já aparece no item da agenda (dia da semana, data, horário, nome)
  function limparDetalhe(texto, nome) {
    let t = texto.trim();
    const inicio = [
      /^(domingo|segunda|terça|terca|quarta|quinta|sexta|sábado|sabado)(-feira)?\b/i,
      /^(próxim[oa]|neste|nesta|no|na|dia)\b/i,
      /^\d{1,2}\/\d{1,2}(\/\d{2,4})?/,
      /^\d{1,2}\s+de\s+[a-zç]+(\s+de\s+\d{4})?/i,
      /^(às|as|a partir das)\s+\d{1,2}h(\d{2})?/i,
      /^\d{1,2}h(\d{2})?/,
      /^[\s,.:;–—-]+/
    ];
    for (let mudou = true; mudou;) {
      mudou = false;
      for (const r of inicio) { const n = t.replace(r, '').trimStart(); if (n !== t) { t = n; mudou = true; } }
      // trecho que repete o fim do nome do evento ("após o Culto Vespertino")
      const palavras = nome.split(/\s+/);
      for (let k = 0; k < palavras.length - 1; k++) {
        const pedaco = palavras.slice(k).join(' ');
        if (pedaco.split(' ').length >= 2 && t.toLowerCase().startsWith(pedaco.toLowerCase())) { t = t.slice(pedaco.length).trimStart(); mudou = true; break; }
      }
    }
    return t.length > 3 ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  }

  // Agenda = datas especiais + avisos que têm data (o aviso vira o detalhe do dia)
  function agendaCompleta(boletim) {
    const lista = (boletim.agenda || []).map((e) => ({ ...e }));
    const palavras = (t) => t.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    (boletim.avisos || []).forEach((a) => {
      const d = dataDoAviso(a.texto, boletim);
      if (!d) return;
      const igual = lista.find((e) => e.data === d.data &&
        (palavras(e.nome).some((w) => palavras(a.titulo + ' ' + a.texto).includes(w))));
      if (igual) { if (!igual.hora) igual.hora = d.hora; igual.detalhe = limparDetalhe(a.texto, igual.nome); }
      else lista.push({ data: d.data, hora: d.hora, nome: a.titulo, detalhe: limparDetalhe(a.texto, a.titulo) });
    });
    return lista.sort((x, y) => (x.data + x.hora > y.data + y.hora ? 1 : -1));
  }

  function telaAgenda({ igreja, boletim }) {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    return `
      <h1>Agenda</h1>
      <div class="agenda-coluna">
      <div class="bloco">
        <h2>Próximas datas</h2>
        <div class="cartao">
          <ul class="eventos">
            ${agendaCompleta(boletim).map((e) => {
              const d = paraData(e.data);
              return `<li class="${d < hoje ? 'passado' : ''}">
                <div class="selo"><b>${d.getDate()}</b><span>${MESES[d.getMonth()]}</span></div>
                <div><strong>${esc(e.nome)}</strong>
                  <div class="nota">${esc(DIAS[d.getDay()])}${e.hora ? ' · ' + esc(e.hora.replace(':00', 'h').replace(':', 'h')) : ''}</div>
                  ${e.detalhe ? `<p class="detalhe">${esc(e.detalhe)}</p>` : ''}</div>
              </li>`;
            }).join('')}
          </ul>
        </div>
      </div>
      </div>`;
  }

  function telaBoletim({ boletim }) {
    const d = paraData(boletim.data);
    const cultos = Object.keys(boletim.liturgia);
    const posturas = { '*': 'Sentada', '**': 'De pé', '***': 'De joelhos' };
    const itemLiturgia = (t) => {
      const m = t.match(/^(\*{1,3})\s*(.*)$/);
      return m
        ? `<li><span class="postura" title="Igreja ${posturas[m[1]]}">${m[1]}</span><span>${esc(m[2])}</span></li>`
        : `<li><span class="postura"></span><span>${esc(t)}</span></li>`;
    };
    return `
      <div class="barra-boletim" id="barra-boletim"></div>
      <div class="sobre">Boletim Informativo · ${d.getDate()} de ${MESES_LONGOS[d.getMonth()]} de ${d.getFullYear()}</div>
      <h1>${esc(boletim.titulo)}</h1>

      <div class="bloco pastoral recolhido" id="pastoral">
        <p class="assinatura">“${esc(boletim.versiculo.texto)}” ${esc(boletim.versiculo.referencia)}</p>
        ${TextoRico.htmlDoBoletim(boletim)}
        <p class="assinatura">${esc(boletim.autor)}</p>
        <button class="botao claro" type="button" id="btn-pastoral" aria-expanded="false">Ler texto completo</button>
      </div>

      <div class="bloco">
        <h2>Ordem litúrgica</h2>
        <div class="seletor" role="tablist">
          ${cultos.map((c, i) => `<button type="button" role="tab" aria-selected="${i === 0}" data-culto="${i}">${esc(c)}</button>`).join('')}
        </div>
        <div class="paineis-liturgia">${cultos.map((c, i) => `
          <div class="cartao liturgia" data-painel="${i}" ${i ? 'hidden' : ''}>
            <h3 class="culto-titulo">${esc(c)}</h3>
            ${boletim.liturgia[c].map(([ato, ...itens]) => `<h3>${esc(ato)}</h3><ul>${itens.map(itemLiturgia).join('')}</ul>`).join('')}
          </div>`).join('')}</div>
        <p class="nota">* Igreja sentada · ** Igreja de pé · *** Igreja de joelhos</p>
      </div>`;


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
      <div id="area-admin"></div>
      <div id="mais-membros" hidden>
        <h1>Nossa igreja</h1>
        <div class="grade-cartoes">
          <div class="bloco">
            <h2>Conselho</h2>
            <ul class="lista-simples cartao">${igreja.conselho.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
          </div>
          <div class="bloco">
            <h2>Junta Diaconal</h2>
            <ul class="lista-simples cartao">${igreja.juntaDiaconal.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
          </div>
          <div class="bloco cartao">
            <div class="sobre">Seus dados</div>
            <p>Saiba como a igreja cuida dos seus dados e das suas fotos.</p>
            <div class="linha-botoes"><a class="botao claro" href="#privacidade">Política de Privacidade</a></div>
          </div>
        </div>
        <p class="nota versao-app">Versão do app: ${VERSAO_APP}</p>
      </div>
      <div id="mais-convite">
        <h1>Nossa igreja</h1>
        <div class="cartao convite"><p>Esta área é só para membros. Entre na sua conta para ver.</p>
          <div class="linha-botoes"><button class="botao" type="button" data-abrir-conta="entrar">Entrar</button></div></div>
      </div>`;
  }

  function telaPrivacidade(p) {
    const lista = (itens) => itens ? `<ul>${itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
    return `
      <div class="sobre">Versão de ${esc(p.atualizada)}</div>
      <h1>Política de Privacidade e uso de imagem</h1>
      ${p.aviso ? `<p class="nota">${esc(p.aviso)}</p>` : ''}
      <div class="bloco cartao resumo">
        <h3>Em resumo</h3>${lista(p.resumo)}
      </div>
      <div class="politica">
        ${p.secoes.map((sec) => `
          <h2>${esc(sec.titulo)}</h2>
          ${sec.lista ? lista(sec.lista) : ''}
          ${(sec.texto || []).map((t) => `<p>${esc(t)}</p>`).join('')}`).join('')}
      </div>
      <div class="linha-botoes"><a class="botao claro" href="#inicio">Voltar ao início</a></div>`;
  }

  // ---------- Navegação ----------

  const TELAS = ['inicio', 'agenda', 'boletim', 'escalas', 'fotos', 'mais', 'privacidade', 'editor'];
  function mostrarTela() {
    const atual = TELAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
    TELAS.forEach((id) => document.getElementById(id).classList.toggle('ativa', id === atual));
    document.querySelectorAll('.abas a').forEach((a) =>
      a.dataset.aba === (['privacidade', 'editor'].includes(atual) ? 'mais' : atual) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    window.scrollTo(0, 0);
    if (atual === 'editor') EditorBoletim.abrir();
    if (atual === 'escalas') Escalas.abrir();
    // Quem ainda não respondeu ao termo volta a ver o pop-up ao sair da Política
    if (atual !== 'privacidade' && precisaConsentimento()) abrirJanela('consentimento');
  }

  // ---------- Conta: login, cadastro e áreas restritas ----------

  let estado = { usuario: null, membro: null };
  let VERSAO_TERMO = '';
  const precisaConsentimento = () => estado.usuario && estado.membro && estado.membro.termo_versao !== VERSAO_TERMO;

  // Caixas de autorização (usadas no cadastro, no pop-up e em "Minha conta")
  const caixasConsentimento = (app, redes, pedirPolitica) => `
    <fieldset class="consentimento">
      ${pedirPolitica ? `<label class="caixa obrigatoria"><input type="checkbox" name="privacidade" required>
        <span>Li e aceito a <a href="#privacidade" data-ver-politica>Política de Privacidade</a> <em>(obrigatório)</em></span></label>` : ''}
      <label class="caixa"><input type="checkbox" name="imagem_app" ${app ? 'checked' : ''}>
        <span><strong>Fotos no app:</strong> autorizo o uso da minha imagem nas fotos internas do app, visíveis só para membros <em>(opcional)</em></span></label>
      <label class="caixa"><input type="checkbox" name="imagem_redes" ${redes ? 'checked' : ''}>
        <span><strong>Redes sociais:</strong> autorizo o uso da minha imagem nas redes sociais e na divulgação da igreja <em>(opcional)</em></span></label>
      <p class="nota">Você pode mudar essas escolhas quando quiser em “Minha conta”.</p>
    </fieldset>`;
  const aprovado = () => estado.membro && estado.membro.status === 'aprovado';
  const ehAdmin = () => aprovado() && estado.membro.papel === 'admin';
  const primeiroNome = () => ((estado.membro && estado.membro.nome) || (estado.usuario && estado.usuario.email) || '').split(/[ @]/)[0];

  function htmlEscala(escala) {
    const hojeISO = new Date().toISOString().slice(0, 10);
    return `
      <h2>${esc(escala.titulo)}</h2>
      <table class="escala">
        <thead><tr><th>Domingo</th><th>Manhã</th><th>Noite</th><th>Diáconos</th></tr></thead>
        <tbody>
          ${escala.domingos.map((s) => `
            <tr class="${s.data === hojeISO ? 'hoje' : ''}">
              <td data-l="Domingo">${ddmm(paraData(s.data))}</td>
              <td data-l="Manhã">${esc(s.manha)}</td>
              <td data-l="Noite">${esc(s.noite)}</td>
              <td data-l="Diáconos">${(s.diaconos || []).map(esc).join('<br>')}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const convite = (texto) => `
    <div class="cartao convite">
      <p>${texto}</p>
      <div class="linha-botoes">
        <button class="botao" type="button" data-abrir-conta="entrar">Entrar</button>
        <button class="botao claro" type="button" data-abrir-conta="cadastro">Criar conta</button>
      </div>
    </div>`;

  function renderAreaConta() {
    const el = document.getElementById('area-conta');
    if (!Conta.configurado) { el.innerHTML = ''; return; }
    if (!estado.usuario) {
      el.innerHTML = convite('É membro da igreja? Entre ou crie sua conta para ver fotos, escalas e muito mais.');
    } else if (!estado.membro || estado.membro.status === 'pendente') {
      el.innerHTML = `<div class="cartao convite"><div class="sobre">Olá, ${esc(primeiroNome())}!</div>
        <p>Seu cadastro foi recebido e está aguardando a aprovação da liderança. Assim que for aprovado, as áreas de membros aparecem aqui.</p></div>`;
    } else if (estado.membro.status === 'recusado') {
      el.innerHTML = `<div class="cartao convite"><p>Seu cadastro não foi aprovado. Se achar que houve engano, fale com a secretaria da igreja.</p></div>`;
    } else {
      el.innerHTML = '';
    }
  }


  async function renderAdmin() {
    const el = document.getElementById('area-admin');
    if (!ehAdmin()) { el.innerHTML = ''; return; }
    el.innerHTML = '<p class="nota">Carregando cadastros…</p>';
    let membros;
    try { membros = await Conta.listarMembros(); }
    catch (e) { el.innerHTML = `<p class="nota">${esc(e.message)}</p>`; return; }

    const linha = (m, botoes) => `
      <li class="membro-linha">
        <div><strong>${esc(m.nome || '(sem nome)')}</strong>
          ${m.papel === 'admin' ? '<span class="selo-papel">admin</span>' : ''}
          <div class="nota">${esc(m.email)}</div></div>
        <div class="linha-botoes">${botoes}</div>
      </li>`;
    const btn = (acao, id, texto, claro) =>
      `<button class="botao ${claro ? 'claro' : ''}" type="button" data-acao="${acao}" data-id="${esc(id)}">${texto}</button>`;

    const pendentes = membros.filter((m) => m.status === 'pendente');
    const aprovados = membros.filter((m) => m.status === 'aprovado');
    const recusados = membros.filter((m) => m.status === 'recusado');

    el.innerHTML = `
      <h1>Administração</h1>
      <div class="linha-botoes"><a class="botao" href="#editor">Editar boletim</a><a class="botao claro" href="#escalas">Editar escalas</a></div>
      <div class="bloco">
        <h2>Aguardando aprovação (${pendentes.length})</h2>
        ${pendentes.length ? `<ul class="lista-simples cartao">${pendentes.map((m) =>
          linha(m, btn('aprovar', m.id, 'Aprovar') + btn('recusar', m.id, 'Recusar', true))).join('')}</ul>`
          : '<p class="nota">Nenhum cadastro novo.</p>'}
      </div>
      <div class="bloco">
        <h2>Membros (${aprovados.length})</h2>
        <ul class="lista-simples cartao">${aprovados.map((m) => linha(m,
          m.id === estado.usuario.id ? '<span class="nota">você</span>'
          : m.papel === 'admin' ? btn('tirar-admin', m.id, 'Remover admin', true)
          : btn('dar-admin', m.id, 'Tornar admin', true))).join('')}</ul>
      </div>
      <div class="bloco">
        <h2>Autorizações de imagem</h2>
        <p class="nota">Antes de aprovar ou publicar fotos, confira quem <strong>não</strong> autorizou.</p>
        ${[['imagem_redes', 'Não autorizaram redes sociais'], ['imagem_app', 'Não autorizaram fotos no app']].map(([campo, titulo]) => {
          const lista = aprovados.filter((m) => !m[campo]);
          return `<details><summary>${titulo} (${lista.length})</summary>
            ${lista.length ? `<ul class="lista-simples">${lista.map((m) => `<li>${esc(m.nome || m.email)}${m.termo_versao ? '' : ' <span class="nota">· ainda não respondeu</span>'}</li>`).join('')}</ul>` : '<p>Todos autorizaram.</p>'}
          </details>`;
        }).join('')}
      </div>
      ${recusados.length ? `<div class="bloco"><h2>Recusados (${recusados.length})</h2>
        <ul class="lista-simples cartao">${recusados.map((m) => linha(m, btn('aprovar', m.id, 'Aprovar', true))).join('')}</ul></div>` : ''}`;
  }

  async function acaoAdmin(e) {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const mudancas = {
      'aprovar': { status: 'aprovado' },
      'recusar': { status: 'recusado' },
      'dar-admin': { papel: 'admin' },
      'tirar-admin': { papel: 'membro' }
    }[b.dataset.acao];
    b.disabled = true;
    try {
      await Conta.alterarMembro(b.dataset.id, mudancas);
      avisar('Cadastro atualizado');
      renderAdmin();
    } catch (erro) { b.disabled = false; avisar(erro.message); }
  }

  async function aoMudarConta(novo) {
    estado = novo;
    const btn = document.getElementById('btn-entrar');
    btn.textContent = estado.usuario ? primeiroNome() || 'Conta' : 'Entrar';
    if (novo.recuperandoSenha) abrirJanela('nova-senha');
    else if (precisaConsentimento()) abrirJanela('consentimento');
    renderAreaConta();
    renderAdmin();
    Fotos.atualizar(estado);
    renderBarraBoletim();
    // A aba Escalas só aparece para membros aprovados
    document.querySelector('.abas [data-aba=escalas]').hidden = !aprovado();
    document.querySelector('.abas [data-aba=mais]').hidden = !aprovado();
    document.getElementById('mais-membros').hidden = !aprovado();
    document.getElementById('mais-convite').hidden = aprovado();
    if (location.hash === '#escalas') Escalas.abrir();
    if (location.hash === '#editor') EditorBoletim.abrir();
  }

  // ----- Janela de conta (entrar, criar conta, esqueci a senha...) -----

  const FORMULARIOS = {
    'entrar': {
      titulo: 'Entrar',
      campos: [['email', 'E-mail', 'email', 'email'], ['senha', 'Senha', 'password', 'current-password']],
      botao: 'Entrar',
      rodape: `<button class="link" type="button" data-modo="esqueci">Esqueci a senha</button>
               <button class="link" type="button" data-modo="cadastro">Ainda não tenho conta</button>`,
      async enviar(d) { await Conta.entrar(d.email, d.senha); return { fechar: true, msg: 'Bem-vindo(a)!' }; }
    },
    'cadastro': {
      titulo: 'Criar conta',
      texto: 'Depois do cadastro, a liderança aprova seu acesso às áreas de membros.',
      campos: [['nome', 'Nome completo', 'text', 'name'], ['email', 'E-mail', 'email', 'email'], ['senha', 'Senha (mínimo 6 caracteres)', 'password', 'new-password']],
      botao: 'Criar conta',
      extra: () => caixasConsentimento(false, false, true),
      rodape: `<button class="link" type="button" data-modo="entrar">Já tenho conta</button>`,
      async enviar(d) {
        const r = await Conta.cadastrar(d.nome.trim(), d.email, d.senha,
          { imagem_app: Boolean(d.imagem_app), imagem_redes: Boolean(d.imagem_redes), termo_versao: VERSAO_TERMO });
        return r.precisaConfirmar
          ? { texto: 'Quase lá! Enviamos um link para o seu e-mail. Confirme por ele e depois entre no app.' }
          : { fechar: true, msg: 'Cadastro enviado para aprovação' };
      }
    },
    'esqueci': {
      titulo: 'Esqueci a senha',
      texto: 'Informe seu e-mail e enviaremos um link para criar uma nova senha.',
      campos: [['email', 'E-mail', 'email', 'email']],
      botao: 'Enviar link',
      rodape: `<button class="link" type="button" data-modo="entrar">Voltar</button>`,
      async enviar(d) { await Conta.esqueciSenha(d.email); return { texto: 'Pronto! Confira seu e-mail (e a caixa de spam) e abra o link.' }; }
    },
    'consentimento': {
      titulo: 'Privacidade e uso de imagem',
      texto: 'Para proteger seus dados conforme a LGPD, confirme a Política de Privacidade e escolha se autoriza o uso da sua imagem.',
      campos: [],
      extra: () => caixasConsentimento(estado.membro && estado.membro.imagem_app, estado.membro && estado.membro.imagem_redes,
        precisaConsentimento()),
      botao: 'Salvar escolhas',
      async enviar(d) {
        estado.membro = await Conta.registrarConsentimento(Boolean(d.imagem_app), Boolean(d.imagem_redes), VERSAO_TERMO);
        renderAdmin();
        return { fechar: true, msg: 'Escolhas salvas' };
      }
    },
    'nova-senha': {
      titulo: 'Criar nova senha',
      campos: [['senha', 'Nova senha (mínimo 6 caracteres)', 'password', 'new-password']],
      botao: 'Salvar senha',
      async enviar(d) { await Conta.definirNovaSenha(d.senha); return { fechar: true, msg: 'Senha alterada' }; }
    }
  };

  let janela;
  let obrigatoria = false;   // o pop-up de consentimento não pode ser fechado sem responder
  function abrirJanela(modo) {
    const caixa = janela.querySelector('.cartao');
    obrigatoria = modo === 'consentimento' && precisaConsentimento();
    if (!Conta.configurado) {
      caixa.innerHTML = `<h2>Login</h2><p>O login ainda não foi configurado. Cole a chave do Supabase no arquivo <code>js/config.js</code>.</p>
        <div class="linha-botoes"><button class="botao claro" type="button" data-fechar>Fechar</button></div>`;
    } else if (modo === 'conta') {
      const m = estado.membro || {};
      const situacao = { pendente: 'Aguardando aprovação', aprovado: 'Aprovado', recusado: 'Não aprovado' }[m.status] || 'Aguardando aprovação';
      caixa.innerHTML = `<h2>${esc(m.nome || 'Minha conta')}</h2>
        <p class="nota">${esc(estado.usuario.email)}</p>
        <p>Situação: <strong>${situacao}</strong>${m.papel === 'admin' ? ' · Administrador(a)' : ''}</p>
        <div class="cartao autorizacoes">
          <div class="sobre">Uso da minha imagem</div>
          <p>Fotos no app: <strong>${m.imagem_app ? 'autorizado' : 'não autorizado'}</strong><br>
             Redes sociais: <strong>${m.imagem_redes ? 'autorizado' : 'não autorizado'}</strong></p>
          <button class="botao claro" type="button" data-modo="consentimento">Alterar autorizações</button>
        </div>
        <div class="linha-botoes">
          <button class="botao" type="button" data-sair>Sair</button>
          <button class="botao claro" type="button" data-modo="nova-senha">Trocar senha</button>
          <button class="botao claro" type="button" data-fechar>Fechar</button>
        </div>`;
    } else {
      const f = FORMULARIOS[modo];
      caixa.innerHTML = `<form data-form="${modo}" novalidate>
        <h2>${f.titulo}</h2>
        ${f.texto ? `<p class="nota">${f.texto}</p>` : ''}
        ${f.campos.map(([nome, rotulo, tipo, auto]) => `
          <label class="campo"><span>${rotulo}</span>
            <input name="${nome}" type="${tipo}" autocomplete="${auto}" required ${tipo === 'password' ? 'minlength="6"' : ''}></label>`).join('')}
        ${f.extra ? f.extra() : ''}
        <p class="mensagem" role="alert"></p>
        <div class="linha-botoes">
          <button class="botao" type="submit">${f.botao}</button>
          ${obrigatoria ? '<button class="botao claro" type="button" data-sair>Sair da conta</button>'
            : '<button class="botao claro" type="button" data-fechar>Fechar</button>'}
        </div>
        ${f.rodape ? `<div class="rodape-form">${f.rodape}</div>` : ''}
      </form>`;
    }
    janela.classList.add('aberta');
    const primeiro = caixa.querySelector('input');
    if (primeiro) primeiro.focus();
  }
  const fecharJanela = (forcar) => { if (!obrigatoria || forcar === true) janela.classList.remove('aberta'); };

  function montarJanelaConta() {
    janela = document.createElement('div');
    janela.className = 'janela';
    janela.innerHTML = '<div class="cartao" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(janela);

    document.getElementById('btn-entrar').addEventListener('click', () => abrirJanela(estado.usuario ? 'conta' : 'entrar'));
    document.addEventListener('click', (e) => {
      const abrir = e.target.closest('[data-abrir-conta]');
      if (abrir) abrirJanela(abrir.dataset.abrirConta);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharJanela(); });
    document.getElementById('area-admin').addEventListener('click', acaoAdmin);

    janela.addEventListener('click', async (e) => {
      if (e.target === janela || e.target.closest('[data-fechar]')) return fecharJanela();
      const modo = e.target.closest('[data-modo]');
      if (modo) return abrirJanela(modo.dataset.modo);
      if (e.target.closest('[data-ver-politica]')) { obrigatoria = false; fecharJanela(true); return; }
      if (e.target.closest('[data-sair]')) { await Conta.sair(); obrigatoria = false; fecharJanela(true); avisar('Você saiu da conta'); }
    });

    janela.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const msg = form.querySelector('.mensagem');
      const botao = form.querySelector('[type=submit]');
      const d = Object.fromEntries(new FormData(form));
      // Validação simples antes de enviar
      const vazio = [...form.querySelectorAll('input:not([type=checkbox])')].find((i) => !i.value.trim());
      if (vazio) { msg.className = 'mensagem erro'; msg.textContent = 'Preencha todos os campos.'; vazio.focus(); return; }
      const politica = form.querySelector('input[name=privacidade]');
      if (politica && !politica.checked) { msg.className = 'mensagem erro'; msg.textContent = 'Para continuar, é preciso aceitar a Política de Privacidade.'; politica.focus(); return; }
      if (d.senha !== undefined && d.senha.length < 6) { msg.className = 'mensagem erro'; msg.textContent = 'A senha precisa ter pelo menos 6 caracteres.'; return; }

      botao.disabled = true; botao.textContent = 'Aguarde…'; msg.textContent = '';
      try {
        const r = await FORMULARIOS[form.dataset.form].enviar(d);
        if (r.fechar) { obrigatoria = false; fecharJanela(true); if (r.msg) avisar(r.msg); }
        else { msg.className = 'mensagem ok'; msg.textContent = r.texto; botao.remove(); }
      } catch (erro) {
        msg.className = 'mensagem erro'; msg.textContent = erro.message;
        botao.disabled = false; botao.textContent = FORMULARIOS[form.dataset.form].botao;
      }
    });
  }

  // ---------- Início ----------

  let DADOS;
  let PUBLICADOS = [];       // lista de boletins publicados (data, título, PDF)
  let boletimVisto = null;   // boletim anterior escolhido na aba Boletim (null = o mais recente)

  // ---------- Vídeos recentes do canal (via ponte do Google; só aparece se o ID do canal estiver configurado) ----------
  let VIDEOS_CANAL = (() => { try { return JSON.parse(localStorage.getItem('ipb25-videos-canal') || '[]'); } catch { return []; } })();

  function renderVideosCanal() {
    const el = document.getElementById('videos-canal');
    if (!el) return;
    const lista = VIDEOS_CANAL.slice(0, 6);
    if (!lista.length) { el.innerHTML = ''; return; }
    const canal = (DADOS.igreja.redes || []).find((r) => r.nome === 'YouTube');
    const dataCurta = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', ''); };
    el.innerHTML = `<div class="bloco videos-canal">
      <div class="cabeca-faixa">
        <h2>Cultos e mensagens recentes</h2>
        ${canal ? `<a class="link" href="${esc(canal.url.replace(/\/$/, ''))}/videos" target="_blank" rel="noopener">Ver todos no canal</a>` : ''}
      </div>
      <ul class="faixa-videos">
        ${lista.map((v) => `<li><button type="button" class="cartao-video" data-tocar-canal="${esc(v.id)}" data-titulo="${esc(v.titulo)}">
          <span class="capa-video"><img src="https://i.ytimg.com/vi/${esc(v.id)}/mqdefault.jpg" alt="" loading="lazy">
            <span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span></span>
          <strong>${esc(v.titulo)}</strong>
          <small>${esc(dataCurta(v.publicado))}</small>
        </button></li>`).join('')}
      </ul>
    </div>`;
  }

  async function carregarVideosCanal() {
    const ponte = (window.CONFIG_FOTOS || {}).url || '';
    if (!/^https:\/\/script\.google\.com\//.test(ponte)) return;
    try {
      const r = await (await fetch(ponte + '?acao=videosCanal')).json();
      if (!r.ok || !Array.isArray(r.dados)) return;
      VIDEOS_CANAL = r.dados;
      try { localStorage.setItem('ipb25-videos-canal', JSON.stringify(VIDEOS_CANAL)); } catch { /* sem espaço */ }
      renderVideosCanal();
    } catch { /* sem internet: fica o que já estava guardado */ }
  }

  // Player em tela cheia (abre por cima do app)
  function tocarVideo(id, titulo) {
    let el = document.getElementById('player-video');
    if (!el) {
      el = document.createElement('div');
      el.id = 'player-video'; el.className = 'player-video';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
      document.body.appendChild(el);
      el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-fechar-video]')) fecharVideo(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.classList.contains('aberto')) fecharVideo(); });
    }
    el.innerHTML = `<div class="player-caixa">
        <div class="player-quadro"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0"
          title="${esc(titulo || 'Vídeo')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
        <div class="player-barra">
          <strong>${esc(titulo || '')}</strong>
          <div class="linha-botoes">
            <a class="botao claro" href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener">Abrir no YouTube</a>
            <button class="botao" type="button" data-fechar-video>Fechar</button>
          </div>
        </div>
      </div>`;
    el.classList.add('aberto');
  }
  function fecharVideo() {
    const el = document.getElementById('player-video');
    el.classList.remove('aberto'); el.innerHTML = '';   // tira o iframe para o vídeo parar
  }

  function renderPublico() {
    document.getElementById('inicio').innerHTML = telaInicio(DADOS);
    renderVideosCanal();
    document.getElementById('agenda').innerHTML = telaAgenda(DADOS);
    renderAbaBoletim();
  }

  function renderAbaBoletim() {
    document.getElementById('boletim').innerHTML = telaBoletim({ boletim: boletimVisto || DADOS.boletim });
    renderBarraBoletim();
  }

  // Barra do topo da aba Boletim: baixar/imprimir + arquivo de boletins anteriores
  let arquivoAberto = false;
  let filtroArquivo = '';

  function renderBarraBoletim() {
    const el = document.getElementById('barra-boletim');
    if (!el) return;
    const atual = (boletimVisto || DADOS.boletim).data;
    const item = PUBLICADOS.find((b) => b.data === atual);
    const dataBR = (iso) => iso.split('-').reverse().join('/');
    let pdf = '';
    if (item && item.pdf_path) {
      pdf = aprovado()
        ? `<button class="botao" type="button" data-baixar-pdf="${esc(item.pdf_path)}" data-data="${esc(item.data)}">Baixar PDF</button>`
        : `<button class="botao claro" type="button" data-abrir-conta="entrar">Entre para baixar o PDF</button>`;
    }
    el.innerHTML = `
      <div class="linha-botoes">
        ${pdf}
        <button class="botao claro" type="button" data-imprimir>Imprimir</button>
        ${PUBLICADOS.length > 1 ? `<button class="botao claro" type="button" data-arquivo aria-expanded="${arquivoAberto}">
          ${arquivoAberto ? 'Fechar arquivo' : `Boletins anteriores (${PUBLICADOS.length})`}</button>` : ''}
      </div>
      ${boletimVisto ? `<p class="nota lendo-antigo">Você está lendo o boletim de ${dataBR(atual)}. <button class="link" type="button" data-ver-boletim="${esc(DADOS.boletim.data)}">Voltar ao mais recente</button></p>` : ''}
      ${arquivoAberto ? `<div class="cartao arquivo">
        <label class="campo"><span>Buscar por tema ou data</span>
          <input type="search" data-filtro-arquivo value="${esc(filtroArquivo)}" placeholder="Ex.: Advento, 11/2026"></label>
        <div id="lista-arquivo">${htmlListaArquivo(atual)}</div>
      </div>` : ''}`;
  }

  // Lista agrupada por mês; o mês mais recente vem aberto
  function htmlListaArquivo(atual) {
    const dataBR = (iso) => iso.split('-').reverse().join('/');
    const f = filtroArquivo.trim().toLowerCase();
    const itens = PUBLICADOS.filter((b) => !f || (b.titulo || '').toLowerCase().includes(f) || dataBR(b.data).includes(f) || b.data.includes(f));
    if (!itens.length) return '<p class="nota">Nenhum boletim encontrado.</p>';
    const meses = {};
    itens.forEach((b) => (meses[b.data.slice(0, 7)] ||= []).push(b));
    return Object.entries(meses).map(([chave, lista], i) => {
      const [ano, mes] = chave.split('-');
      return `<details ${i === 0 || f ? 'open' : ''}>
        <summary>${MESES_LONGOS[+mes - 1].replace(/^./, (c) => c.toUpperCase())} de ${ano} <span class="nota">(${lista.length})</span></summary>
        <ul class="lista-arquivo">${lista.map((b) => `
          <li class="${b.data === atual ? 'atual' : ''}">
            <button class="item-arquivo" type="button" data-ver-boletim="${esc(b.data)}">
              <span class="data-arquivo">${dataBR(b.data).slice(0, 5)}</span>
              <span>${esc(b.titulo || 'Boletim')}</span>
            </button>
            ${b.pdf_path ? '<span class="selo-pdf" title="Tem PDF">PDF</span>' : ''}
          </li>`).join('')}</ul>
      </details>`;
    }).join('');
  }

  async function verBoletim(data) {
    try {
      boletimVisto = data === DADOS.boletim.data ? null : await Conta.boletimDaData(data);
      arquivoAberto = false;
      renderAbaBoletim();
      window.scrollTo(0, 0);
    } catch { avisar('Não foi possível abrir esse boletim'); }
  }

  // ---------- Versão para imprimir o boletim ----------
  // Cabeçalho e rodapé verdes que se repetem em cada página, a sarça como marca d'água,
  // o texto do boletim e, no fim, as programações e o endereço.
  function htmlImpressao(boletim, igreja) {
    const d = paraData(boletim.data);
    const grupos = {};
    igreja.programacao.forEach((p) => (grupos[p.rotulo] ||= []).push(p));
    return `
      <div class="imp-cabecalho">
        <img src="icons/arvore-branca.png" alt="">
        <div>
          <strong>Igreja Presbiteriana 25 de Agosto</strong>
          <span>Boletim Informativo · ${d.getDate()} de ${MESES_LONGOS[d.getMonth()]} de ${d.getFullYear()}</span>
        </div>
      </div>
      <img class="imp-marca" src="icons/arvore.png" alt="">
      <div class="imp-rodape">
        <span>${esc(igreja.endereco)}</span>
        <span>${esc(igreja.email)} · ${esc(igreja.vinculo)}</span>
      </div>
      <table class="imp-pagina">
        <thead><tr><td><div class="imp-espaco-topo"></div></td></tr></thead>
        <tfoot><tr><td><div class="imp-espaco-base"></div></td></tr></tfoot>
        <tbody><tr><td>
          <h1>${esc(boletim.titulo)}</h1>
          <p class="imp-versiculo">“${esc(boletim.versiculo.texto)}” <b>${esc(boletim.versiculo.referencia)}</b></p>
          <div class="imp-texto">${TextoRico.htmlDoBoletim(boletim)}</div>
          <p class="imp-autor">${esc(boletim.autor)}</p>
          <div class="imp-final">
            <section>
              <h2>Nossas programações</h2>
              <div class="imp-programacao">
                ${Object.entries(grupos).map(([dia, itens]) => `<div><h3>${esc(dia)}</h3>
                  ${itens.map((i) => `<p><b>${esc(i.hora)}</b> ${esc(i.nome)}</p>`).join('')}</div>`).join('')}
              </div>
            </section>
            <section>
              <h2>Onde estamos</h2>
              <p>${esc(igreja.endereco)}</p>
              <p>E-mail: ${esc(igreja.email)}</p>
            </section>
          </div>
        </td></tr></tbody>
      </table>`;
  }

  async function imprimirBoletim() {
    let el = document.getElementById('impressao');
    if (!el) { el = document.createElement('div'); el.id = 'impressao'; document.body.appendChild(el); }
    el.innerHTML = htmlImpressao(boletimVisto || DADOS.boletim, DADOS.igreja);
    // espera as imagens (logo e marca d'água) carregarem antes de abrir a impressão
    await Promise.all([...el.querySelectorAll('img')].map((img) => img.complete ? null : new Promise((ok) => { img.onload = img.onerror = ok; })));
    window.print();
  }

  async function carregarPublicados() {
    try { PUBLICADOS = await Conta.listarPublicados(); } catch { PUBLICADOS = []; }
    renderBarraBoletim();
  }

  // Busca o boletim publicado pelo app; se for diferente do que está na tela, atualiza
  async function buscarBoletimPublicado() {
    try {
      const novo = await Conta.boletimPublicado();
      if (!novo || JSON.stringify(novo) === JSON.stringify(DADOS.boletim)) return;
      DADOS.boletim = novo;
      boletimVisto = null;
      guardarCacheBoletim(novo);
      renderPublico();
      renderAreaConta();
    } catch { /* sem internet: fica o que já está na tela */ }
  }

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

    DADOS = dados;
    renderPublico();
    document.getElementById('fotos').innerHTML = telaFotos();
    document.getElementById('mais').innerHTML = telaMais(dados);
    document.getElementById('privacidade').innerHTML = telaPrivacidade(dados.privacidade);
    VERSAO_TERMO = dados.privacidade.versao;

    // Botões de copiar
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-copiar-pix]')) copiar(dados.igreja.pix.chave, 'Chave Pix copiada');
      const c = e.target.closest('[data-copiar]');
      if (c) copiar(c.dataset.copiar, 'Endereço copiado');
    });

    // Ler texto pastoral completo / alternar liturgia (funciona mesmo após atualizar o boletim)
    document.addEventListener('click', (e) => {
      const btnPastoral = e.target.closest('#btn-pastoral');
      if (btnPastoral) {
        const aberto = document.getElementById('pastoral').classList.toggle('recolhido') === false;
        btnPastoral.textContent = aberto ? 'Recolher texto' : 'Ler texto completo';
        btnPastoral.setAttribute('aria-expanded', aberto);
      }
      const b = e.target.closest('[data-culto]');
      if (b) {
        document.querySelectorAll('[data-culto]').forEach((x) => x.setAttribute('aria-selected', x === b));
        document.querySelectorAll('[data-painel]').forEach((p) => (p.hidden = p.dataset.painel !== b.dataset.culto));
      }
    });

    montarJanelaConta();
    Fotos.iniciar();
    Escalas.iniciar({ avisar, estado: () => estado });
    EditorBoletim.iniciar({
      avisar,
      ehAdmin: () => ehAdmin(),
      boletimAtual: () => DADOS.boletim,
      aoPublicar: () => { buscarBoletimPublicado(); carregarPublicados(); }
    });
    buscarBoletimPublicado();
    carregarPublicados();
    carregarVideosCanal();
    document.addEventListener('click', (e) => {
      const v = e.target.closest('[data-tocar-canal]');
      if (v) tocarVideo(v.dataset.tocarCanal, v.dataset.titulo);
    });

    // Aba Boletim: arquivo, busca, baixar PDF, imprimir
    document.addEventListener('input', (e) => {
      if (!e.target.matches('[data-filtro-arquivo]')) return;
      filtroArquivo = e.target.value;
      document.getElementById('lista-arquivo').innerHTML = htmlListaArquivo((boletimVisto || DADOS.boletim).data);
    });
    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-arquivo]')) {
        arquivoAberto = !arquivoAberto; renderBarraBoletim();
        if (arquivoAberto) document.querySelector('[data-filtro-arquivo]').focus();
        return;
      }
      const ver = e.target.closest('[data-ver-boletim]');
      if (ver) { verBoletim(ver.dataset.verBoletim); return; }
      if (e.target.closest('[data-imprimir]')) { imprimirBoletim(); return; }
      const b = e.target.closest('[data-baixar-pdf]');
      if (!b) return;
      b.disabled = true; b.textContent = 'Preparando…';
      try { location.href = await Conta.linkPdf(b.dataset.baixarPdf, b.dataset.data); }
      catch (erro) { avisar(erro.message); }
      b.disabled = false; b.textContent = 'Baixar PDF';
    });
    Conta.iniciar(aoMudarConta);
    mostrarTela();
    window.addEventListener('hashchange', mostrarTela);
  }

  iniciar();

  // Registra o service worker (permite instalar e usar offline)
  if ('serviceWorker' in navigator && !window.DADOS_EMBUTIDOS) {
    const tinhaVersaoAnterior = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // Procura versão nova sempre que o app volta para a tela
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // Quando a versão nova assume, recarrega uma vez para já mostrar as novidades
    let recarregou = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!tinhaVersaoAnterior || recarregou) return;
      recarregou = true;
      location.reload();
    });
  }
}

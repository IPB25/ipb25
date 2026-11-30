/*
  editor-boletim.js — tela para os administradores publicarem o boletim
  da semana pelo próprio app (sem editar arquivos nem usar o GitHub).

  Dica: a liturgia, o catecismo e o texto pastoral podem ser colados
  direto do boletim do Word — o editor entende o formato.
*/
{
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dataBR = (iso) => (iso || '').split('-').reverse().join('/');
  const PEQUENAS = ['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'ao', 'à', 'pelo', 'pela'];

  // "ATO DE INVOCAÇÃO" → "Ato de Invocação"
  const tituloBonito = (t) => t.toLowerCase().split(/\s+/)
    .map((p, i) => (i > 0 && PEQUENAS.includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(' ');
  const ehTitulo = (linha) => /[A-ZÀ-Ý]/.test(linha) && !/[a-zà-ÿ]/.test(linha.replace(/^\*+\s*/, ''));

  // ---------- Conversões entre o boletim (dados) e o texto dos campos ----------
  const liturgiaParaTexto = (grupos) => (grupos || [])
    .map(([ato, ...itens]) => [ato.toUpperCase(), ...itens].join('\n')).join('\n\n');

  function textoParaLiturgia(texto) {
    const grupos = [];
    texto.split('\n').map((l) => l.trim()).filter(Boolean).forEach((linha) => {
      if (ehTitulo(linha) && !/^\*/.test(linha)) grupos.push([tituloBonito(linha)]);
      else if (grupos.length) grupos[grupos.length - 1].push(linha.replace(/^(\*{1,3})\s*/, '$1 '));
      else grupos.push(['', linha]);
    });
    return grupos;
  }

  const catecismoParaTexto = (perguntas) => (perguntas || [])
    .map((q) => `Pergunta ${q.n}. ${q.p}\nR. ${q.r}`).join('\n\n');

  function textoParaCatecismo(texto) {
    const partes = texto.split(/Pergunta\s+(\d+)\s*[.:)\-–]?\s*/i);
    const perguntas = [];
    for (let i = 1; i < partes.length; i += 2) {
      const [p, ...r] = partes[i + 1].split(/\n\s*R\s*[.:)\-–]\s*/);
      perguntas.push({ n: Number(partes[i]), p: p.replace(/\s+/g, ' ').trim(), r: r.join(' ').replace(/\s+/g, ' ').trim() });
    }
    return perguntas;
  }

  // Parágrafos separados por linha em branco; quebras simples viram espaço
  const textoParaParagrafos = (t) => t.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const linhas = (t) => t.split('\n').map((l) => l.trim()).filter(Boolean);

  // Próximo domingo (a partir de hoje)
  function proximoDomingo() {
    const d = new Date();
    d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  // ---------- Estado ----------
  let ctx;               // { avisar, boletimAtual(), aoSalvar(conteudo, publicado) }
  let lista = null;      // boletins do Supabase
  let editando = null;   // conteúdo em edição
  let erro = '';
  let pdfPendente = null;   // PDF escolhido, enviado junto ao salvar
  let escalaImportada = null;   // escala lida do PDF (vai para a aba Escalas, nunca para o boletim público)

  const tela = () => document.getElementById('editor');

  // ---------- HTML ----------
  const linhaAviso = (a = {}) => `
    <div class="repetidor-linha" data-linha="aviso">
      <input name="aviso-titulo" type="text" placeholder="Título do aviso" value="${esc(a.titulo)}">
      <textarea name="aviso-texto" rows="2" placeholder="Texto do aviso">${esc(a.texto)}</textarea>
      <button class="link remover" type="button" data-e="remover">Remover</button>
    </div>`;

  const linhaAgenda = (e = {}) => `
    <div class="repetidor-linha agenda-linha" data-linha="agenda">
      <input name="agenda-data" type="date" value="${esc(e.data)}" aria-label="Data">
      <input name="agenda-hora" type="time" value="${esc(e.hora)}" aria-label="Horário (opcional)">
      <input name="agenda-nome" type="text" placeholder="Evento" value="${esc(e.nome)}" aria-label="Evento">
      <button class="link remover" type="button" data-e="remover">Remover</button>
    </div>`;

  function htmlFormulario(b) {
    const cultos = Object.keys(b.liturgia || {});
    const nomesCultos = cultos.length ? cultos : ['Culto Matutino', 'Culto Vespertino'];
    const jaPublicado = lista && lista.some((x) => x.data === b.data && x.publicado);
    return `
      <form id="form-boletim" class="editor" novalidate>
        <div class="cartao">
          <h2>Capa</h2>
          <div class="campos-2">
            <label class="campo"><span>Data do boletim</span><input name="data" type="date" required value="${esc(b.data)}"></label>
            <label class="campo"><span>Autor do texto pastoral</span><input name="autor" type="text" value="${esc(b.autor)}"></label>
          </div>
          <label class="campo"><span>Título (tema da semana)</span><input name="titulo" type="text" required value="${esc(b.titulo)}"></label>
          <label class="campo"><span>Versículo</span><textarea name="versiculo" rows="2">${esc(b.versiculo && b.versiculo.texto)}</textarea></label>
          <label class="campo"><span>Referência</span><input name="referencia" type="text" placeholder="Ex.: Mt 1.21" value="${esc(b.versiculo && b.versiculo.referencia)}"></label>
        </div>

        <div class="cartao">
          <h2>Texto pastoral</h2>
          <p class="nota">Selecione um trecho e use os botões para formatar. Ao colar do Word, o negrito e o itálico são mantidos.</p>
          <div class="barra-formatacao" role="toolbar" aria-label="Formatação do texto">
            <button type="button" data-fmt="bold" title="Negrito (Ctrl+B)" aria-label="Negrito"><strong>N</strong></button>
            <button type="button" data-fmt="italic" title="Itálico (Ctrl+I)" aria-label="Itálico"><em>I</em></button>
            <button type="button" data-fmt="underline" title="Sublinhado (Ctrl+U)" aria-label="Sublinhado"><u>S</u></button>
            <span class="separador" aria-hidden="true"></span>
            ${Object.entries(TextoRico.CORES).map(([nome, cor]) => `<button type="button" class="amostra" data-cor="${cor}" title="Cor: ${nome}" aria-label="Cor ${nome}" style="--cor:${cor}"></button>`).join('')}
            <button type="button" class="amostra padrao" data-cor="#2d3527" title="Cor normal" aria-label="Cor normal"></button>
            <span class="separador" aria-hidden="true"></span>
            <button type="button" data-fmt="removeFormat" title="Tirar toda a formatação do trecho">Limpar</button>
          </div>
          <div class="editor-rico" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Texto pastoral" data-pastoral>${TextoRico.htmlDoBoletim(b)}</div>
        </div>

        <div class="cartao">
          <h2>Avisos</h2>
          <div data-repetidor="aviso">${(b.avisos || []).map(linhaAviso).join('')}</div>
          <button class="botao claro" type="button" data-e="adicionar" data-tipo="aviso">+ Adicionar aviso</button>
        </div>

        <div class="cartao">
          <h2>Agenda</h2>
          <p class="nota">Datas especiais (a programação semanal fixa não precisa entrar aqui). O horário é opcional.</p>
          <div data-repetidor="agenda">${(b.agenda || []).map(linhaAgenda).join('')}</div>
          <button class="botao claro" type="button" data-e="adicionar" data-tipo="agenda">+ Adicionar data</button>
        </div>

        <div class="cartao">
          <h2>Ordem litúrgica</h2>
          <p class="nota">Cole do boletim: linhas em MAIÚSCULAS viram os títulos (ATO DE INVOCAÇÃO); use *, ** ou *** no início para sentada, de pé ou de joelhos.</p>
          <div class="campos-2">
            ${nomesCultos.map((c, i) => `
              <label class="campo"><span>${esc(c)}</span>
                <textarea name="liturgia-${i}" data-culto-nome="${esc(c)}" rows="16" class="mono">${esc(liturgiaParaTexto((b.liturgia || {})[c]))}</textarea></label>`).join('')}
          </div>
        </div>

        <div class="cartao">
          <h2>Catecismo</h2>
          <label class="campo"><span>Título</span><input name="catecismo-titulo" type="text" value="${esc((b.catecismo && b.catecismo.titulo) || 'Breve Catecismo de Westminster')}"></label>
          <p class="nota">Cole as perguntas no formato “Pergunta 63. …” e, na linha seguinte, “R. …”.</p>
          <textarea name="catecismo" rows="8">${esc(catecismoParaTexto(b.catecismo && b.catecismo.perguntas))}</textarea>
        </div>

        <div class="cartao">
          <h2>Motivos de oração</h2>
          <p class="nota">Um por linha. Não inclua nomes de enfermos nem detalhes de saúde (orientação da cartilha de LGPD da IPB).</p>
          <textarea name="oracao" rows="8">${esc((b.oracao || []).join('\n'))}</textarea>
        </div>

        <p class="mensagem" role="status"></p>
        <div class="linha-botoes barra-salvar">
          <button class="botao" type="submit" data-publicar="sim">${jaPublicado ? 'Salvar e manter publicado' : 'Publicar'}</button>
          <button class="botao claro" type="submit" data-publicar="nao">Salvar como rascunho</button>
          <a class="botao claro" href="#mais">Cancelar</a>
        </div>
        ${lista && lista.some((x) => x.data === b.data) ? `
        <div class="zona-excluir">
          <button class="link excluir" type="button" data-e="excluir">Excluir o boletim de ${dataBR(b.data)}</button>
        </div>` : ''}
      </form>`;
  }

  function render() {
    const el = tela();
    if (!ctx.ehAdmin()) {
      el.innerHTML = '<h1>Editar boletim</h1><div class="cartao"><p>Só administradores podem editar o boletim.</p></div>';
      return;
    }
    if (erro) { el.innerHTML = `<h1>Editar boletim</h1><div class="cartao"><p>${esc(erro)}</p></div>`; return; }
    if (!lista) { el.innerHTML = '<h1>Editar boletim</h1><p class="nota">Carregando…</p>'; return; }

    el.innerHTML = `
      <a class="link" href="#mais">← Voltar</a>
      <h1>Editar boletim</h1>
      <div class="cartao escolher-boletim">
        <label class="campo"><span>Boletim</span>
          <select data-e="escolher">
            ${lista.map((x) => `<option value="${esc(x.data)}" ${editando && x.data === editando.data ? 'selected' : ''}>${dataBR(x.data)} · ${esc(x.conteudo.titulo || 'sem título')} ${x.publicado ? '(publicado)' : '(rascunho)'}</option>`).join('')}
            ${editando && !lista.some((x) => x.data === editando.data) ? `<option selected>${dataBR(editando.data)} · novo (ainda não salvo)</option>` : ''}
          </select></label>
        <div class="linha-botoes">
          <button class="botao claro" type="button" data-e="novo">Novo boletim (copiar o mais recente)</button>
        </div>
      </div>
      <div class="cartao importar-pdf">
        <h2>Importar o PDF do boletim</h2>
        <p class="nota">Escolha o PDF enviado pelos pastores. O app lê o conteúdo e preenche os campos abaixo. Confira tudo antes de publicar. O PDF também fica guardado para os membros baixarem.</p>
        <label class="campo"><span>Arquivo PDF</span><input type="file" accept="application/pdf" data-e="pdf"></label>
        <label class="caixa"><input type="checkbox" data-e="preencher" checked>
          <span>Preencher os campos com o conteúdo do PDF <em>(desmarque para só anexar o arquivo ao boletim que está aberto)</em></span></label>
        <p class="mensagem" id="msg-pdf" role="status">${pdfPendente ? `PDF pronto para enviar: <strong>${esc(pdfPendente.name)}</strong> (vai junto quando você salvar).` : ''}</p>
      </div>
      ${editando ? htmlFormulario(editando) : '<p class="nota">Nenhum boletim ainda. Clique em “Novo boletim”.</p>'}`;
  }

  // ---------- Ler o formulário ----------
  function lerFormulario(form) {
    const v = (n) => (form.elements[n] ? form.elements[n].value.trim() : '');
    const liturgia = {};
    form.querySelectorAll('[data-culto-nome]').forEach((t) => { liturgia[t.dataset.cultoNome] = textoParaLiturgia(t.value); });
    return {
      data: v('data'),
      titulo: v('titulo'),
      versiculo: { texto: v('versiculo').replace(/^[“"]|[”"]$/g, ''), referencia: v('referencia') },
      autor: v('autor'),
      ...(() => {
        const html = TextoRico.limpar(form.querySelector('[data-pastoral]').innerHTML);
        return { pastoralHtml: html, pastoral: TextoRico.paraParagrafos(html) };
      })(),
      avisos: [...form.querySelectorAll('[data-linha=aviso]')]
        .map((l) => ({ titulo: l.querySelector('[name=aviso-titulo]').value.trim(), texto: l.querySelector('[name=aviso-texto]').value.trim() }))
        .filter((a) => a.titulo || a.texto),
      agenda: [...form.querySelectorAll('[data-linha=agenda]')]
        .map((l) => ({ data: l.querySelector('[name=agenda-data]').value, hora: l.querySelector('[name=agenda-hora]').value, nome: l.querySelector('[name=agenda-nome]').value.trim() }))
        .filter((e) => e.data && e.nome)
        .sort((a, b) => (a.data + a.hora > b.data + b.hora ? 1 : -1)),
      liturgia,
      catecismo: { titulo: v('catecismo-titulo'), perguntas: textoParaCatecismo(form.elements.catecismo.value) },
      oracao: linhas(form.elements.oracao.value)
    };
  }

  async function salvar(form, publicar) {
    const msg = form.querySelector('.mensagem');
    const conteudo = lerFormulario(form);
    if (!conteudo.data || !conteudo.titulo) {
      msg.className = 'mensagem erro'; msg.textContent = 'Preencha pelo menos a data e o título.'; return;
    }
    const botoes = form.querySelectorAll('.barra-salvar button');
    botoes.forEach((b) => (b.disabled = true));
    msg.className = 'mensagem'; msg.textContent = 'Salvando…';
    try {
      let caminho = null;
      if (pdfPendente) { msg.textContent = 'Enviando o PDF…'; caminho = await Conta.enviarPdf(conteudo.data, pdfPendente); }
      await Conta.salvarBoletim(conteudo, publicar, caminho);
      pdfPendente = null;
      if (escalaImportada) {
        msg.textContent = 'Atualizando a escala…';
        await Escalas.mesclarDoBoletim(escalaImportada);
        escalaImportada = null;
        ctx.avisar('Escala de pregadores e diáconos atualizada na aba Escalas');
      }
      lista = await Conta.listarBoletins();
      editando = conteudo;
      ctx.avisar(publicar ? 'Boletim publicado' : 'Rascunho salvo');
      if (publicar) ctx.aoPublicar();
      render();
    } catch (e) {
      msg.className = 'mensagem erro'; msg.textContent = e.message;
      botoes.forEach((b) => (b.disabled = false));
    }
  }

  async function excluir(botao) {
    // Segundo toque confirma (evita exclusão por engano)
    if (botao.dataset.confirmar !== 'sim') {
      botao.dataset.confirmar = 'sim';
      botao.textContent = `Tocar de novo para confirmar: excluir ${dataBR(editando.data)} definitivamente`;
      return;
    }
    botao.disabled = true;
    try {
      const item = lista.find((x) => x.data === editando.data);
      await Conta.excluirBoletim(editando.data, item && item.pdf_path);
      lista = await Conta.listarBoletins();
      editando = lista.length ? lista[0].conteudo : null;
      pdfPendente = null;
      ctx.avisar('Boletim excluído');
      ctx.aoPublicar();
      render();
    } catch (e) { botao.disabled = false; ctx.avisar(e.message); }
  }

  async function carregar() {
    erro = ''; lista = null; render();
    try {
      lista = await Conta.listarBoletins();
      editando = lista.length ? lista[0].conteudo : null;
    } catch (e) { erro = e.message; }
    render();
  }

  function ligarEventos() {
    const el = tela();
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-e]');
      if (!b) return;
      if (b.dataset.e === 'adicionar') {
        const alvo = el.querySelector(`[data-repetidor=${b.dataset.tipo}]`);
        alvo.insertAdjacentHTML('beforeend', b.dataset.tipo === 'aviso' ? linhaAviso() : linhaAgenda());
        alvo.lastElementChild.querySelector('input').focus();
      }
      if (b.dataset.e === 'remover') b.closest('.repetidor-linha').remove();
      if (b.dataset.e === 'excluir') excluir(b);
      if (b.dataset.e === 'novo') {
        const base = (lista[0] && lista[0].conteudo) || ctx.boletimAtual();
        // Copia tudo do mais recente (liturgia, motivos...) e troca a data
        editando = { ...JSON.parse(JSON.stringify(base)), data: proximoDomingo() };
        // Datas da agenda que já passaram não entram na cópia
        const hoje = new Date().toISOString().slice(0, 10);
        editando.agenda = (editando.agenda || []).filter((e) => e.data >= hoje);
        render();
        ctx.avisar('Cópia criada: ajuste os textos e publique');
      }
    });
    el.addEventListener('change', async (e) => {
      if (e.target.matches('[data-e=pdf]') && e.target.files[0]) {
        const arquivo = e.target.files[0];
        const msg = el.querySelector('#msg-pdf');
        if (arquivo.size > 20 * 1024 * 1024) { msg.className = 'mensagem erro'; msg.textContent = 'O PDF passa de 20 MB.'; return; }
        pdfPendente = arquivo;
        if (!el.querySelector('[data-e=preencher]').checked) {
          if (!editando) editando = { ...JSON.parse(JSON.stringify(ctx.boletimAtual())), data: proximoDomingo() };
          render(); ctx.avisar('PDF anexado: salve para enviar'); return;
        }
        msg.className = 'mensagem'; msg.textContent = 'Lendo o PDF…';
        try {
          const lido = await LerPdfBoletim.ler(arquivo);
          if (!lido.data) throw new Error('Não encontrei a data do boletim. Confira se é o PDF certo.');
          escalaImportada = lido._escala || null;
          delete lido._escala;
          editando = lido;
          render();
          ctx.avisar('Campos preenchidos pelo PDF: confira e publique');
        } catch (erroPdf) {
          msg.className = 'mensagem erro';
          msg.textContent = 'Não consegui ler este PDF (' + erroPdf.message + '). Você pode preencher os campos à mão; o arquivo será anexado ao salvar.';
        }
        return;
      }
      if (e.target.matches('[data-e=escolher]')) {
        const x = lista.find((b) => b.data === e.target.value);
        if (x) { editando = x.conteudo; render(); }
      }
    });
    // Barra de formatação: mousedown evita perder o trecho selecionado
    el.addEventListener('mousedown', (e) => { if (e.target.closest('.barra-formatacao button')) e.preventDefault(); });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('.barra-formatacao button');
      if (!b) return;
      el.querySelector('[data-pastoral]').focus();
      document.execCommand('styleWithCSS', false, true);
      if (b.dataset.cor) document.execCommand('foreColor', false, b.dataset.cor);
      else document.execCommand(b.dataset.fmt, false, null);
    });
    el.addEventListener('focusin', (e) => {
      if (e.target.matches('[data-pastoral]')) document.execCommand('defaultParagraphSeparator', false, 'p');
    });
    // Colar: mantém negrito/itálico/cores da paleta e descarta o resto
    el.addEventListener('paste', (e) => {
      if (!e.target.closest('[data-pastoral]')) return;
      e.preventDefault();
      const html = e.clipboardData.getData('text/html');
      const texto = e.clipboardData.getData('text/plain');
      const limpo = html ? TextoRico.limpar(html)
        : TextoRico.deParagrafos((/\n\s*\n/.test(texto) ? texto.split(/\n\s*\n/) : texto.split('\n')).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean));
      document.execCommand('insertHTML', false, limpo);
    });
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      const publicar = (e.submitter && e.submitter.dataset.publicar) !== 'nao';
      salvar(e.target, publicar);
    });
  }

  window.EditorBoletimTexto = { textoParaLiturgia, textoParaCatecismo };

  window.EditorBoletim = {
    iniciar(contexto) { ctx = contexto; ligarEventos(); },
    abrir() { carregar(); }
  };
}

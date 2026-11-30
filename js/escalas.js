/*
  escalas.js — aba Escalas (só para membros aprovados; só admins editam).

  Três abas (tipos de escala). Cada aba/mês é guardada no Supabase
  (tabela conteudo_restrito, chave "escala-<tipo>-AAAA-MM"):
  { mes: "2026-12", funcoes: ["Pregação (manhã)", ...], linhas: [{ data, valores: { função: "nomes" } }] }
*/
{
  const TIPOS = [
    { id: 'pregacao', nome: 'Diáconos, Dirigentes e Pregadores', curto: 'Pregadores e diáconos',
      funcoes: ['Mensageiro Manhã', 'Mensageiro Noite', 'Liturgia Noite', 'Diáconos'] },
    { id: 'ebd', nome: 'Professores da EBD', curto: 'EBD',
      funcoes: ['Crianças até 5 anos', 'Crianças de 6 a 10 anos', 'Adolescentes', 'Jovens', 'Mulheres', 'Homens', 'Catecúmenos'] },
    { id: 'sommidia', nome: 'Som e Mídia', curto: 'Som e mídia', funcoes: ['Manhã', 'Noite'] },
    { id: 'vida', nome: 'Ministério Vida', curto: 'Ministério Vida', funcoes: ['Manhã', 'Noite'] }
  ];
  let tipo = TIPOS[0];
  const chave = (mes, t = tipo) => `escala-${t.id}-${mes}`;
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const nomeMes = (m) => { const [a, n] = m.split('-'); return `${MESES[+n - 1].replace(/^./, (c) => c.toUpperCase())} de ${a}`; };
  const somarMes = (m, k) => { const [a, n] = m.split('-').map(Number); const d = new Date(a, n - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const dataObj = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };

  // Todos os domingos de um mês ("2026-12" → ["2026-12-06", ...])
  function domingosDoMes(m) {
    const [a, n] = m.split('-').map(Number);
    const lista = [];
    for (let d = new Date(a, n - 1, 1); d.getMonth() === n - 1; d.setDate(d.getDate() + 1)) {
      if (d.getDay() === 0) lista.push(`${a}-${String(n).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    }
    return lista;
  }

  let ctx;                 // { avisar, estado() }
  let meses = null;        // meses com escala salva (da aba aberta)
  let mesAtual = hojeISO().slice(0, 7);
  let escala = null;       // escala do mês aberto
  let editando = false;
  let carregando = false;

  const tela = () => document.getElementById('escalas');
  const membro = () => ctx.estado().membro;
  const aprovado = () => membro() && membro().status === 'aprovado';
  const ehAdmin = () => aprovado() && membro().papel === 'admin';
  const vazia = (m, t = tipo) => ({ mes: m, funcoes: [...t.funcoes], linhas: [] });

  // Destaca onde o nome do membro aparece (nome e sobrenome)
  function mencionaMembro(texto) {
    const partes = ((membro() && membro().nome) || '').trim().split(/\s+/);
    if (partes.length < 2) return false;
    const alvo = `${partes[0]} ${partes[partes.length - 1]}`.toLowerCase();
    return (texto || '').toLowerCase().includes(alvo);
  }

  // ---------- Visualização ----------
  function htmlVer() {
    const e = escala;
    if (!e.linhas.length) {
      return `<div class="cartao"><p>Ainda não há escala para ${nomeMes(e.mes).toLowerCase()}.</p>
        ${ehAdmin() ? '<button class="botao" type="button" data-s="editar">Montar a escala do mês</button>' : ''}</div>`;
    }
    const hoje = hojeISO();
    const proxima = e.linhas.map((l) => l.data).filter((d) => d >= hoje).sort()[0];
    return `<ul class="lista-escala">
      ${[...e.linhas].sort((a, b) => (a.data > b.data ? 1 : -1)).map((l) => {
        const d = dataObj(l.data);
        const eu = e.funcoes.filter((f) => mencionaMembro(l.valores[f]));
        return `<li class="cartao dia-escala ${l.data < hoje ? 'passado' : ''} ${l.data === proxima ? 'proxima' : ''}">
          <div class="cabeca-escala">
            <div class="selo"><b>${d.getDate()}</b><span>${MESES[d.getMonth()].slice(0, 3)}</span></div>
            <div><strong>${DIAS[d.getDay()].replace(/^./, (c) => c.toUpperCase())}</strong>
              ${l.data === proxima ? '<span class="etiqueta-proxima">Próxima</span>' : ''}
              ${eu.length ? `<span class="etiqueta-voce">Você: ${esc(eu.join(', '))}</span>` : ''}</div>
          </div>
          <dl class="funcoes">
            ${e.funcoes.filter((f) => (l.valores[f] || '').trim()).map((f) => `
              <div class="${mencionaMembro(l.valores[f]) ? 'minha' : ''}"><dt>${esc(f)}</dt><dd>${esc(l.valores[f])}</dd></div>`).join('')}
          </dl>
        </li>`;
      }).join('')}
    </ul>
    ${ehAdmin() ? '<div class="linha-botoes"><button class="botao claro" type="button" data-s="editar">Editar a escala do mês</button></div>' : ''}`;
  }

  // ---------- Edição (admins) ----------
  const linhaEdicao = (l, funcoes) => `
    <div class="cartao linha-escala" data-linha-escala>
      <div class="cabeca-edicao">
        <label class="campo"><span>Data</span><input type="date" name="data" value="${esc(l.data)}"></label>
        <button class="link remover" type="button" data-s="remover-linha">Remover</button>
      </div>
      <div class="campos-escala">
        ${funcoes.map((f) => `<label class="campo"><span>${esc(f)}</span>
          <input type="text" data-funcao="${esc(f)}" value="${esc(l.valores[f])}" placeholder="Nomes separados por vírgula"></label>`).join('')}
      </div>
    </div>`;

  function htmlEditar() {
    const e = escala;
    return `<form class="editor-escala" novalidate>
      <div class="cartao">
        <label class="campo"><span>Funções desta escala</span>
          <input type="text" name="funcoes" value="${esc(e.funcoes.join(', '))}"></label>
        <p class="nota">Separe por vírgula. Para incluir uma função nova (ex.: Recepção), escreva aqui e clique em “Atualizar funções”.</p>
        <div class="linha-botoes">
          <button class="botao claro" type="button" data-s="atualizar-funcoes">Atualizar funções</button>
          <button class="botao claro" type="button" data-s="domingos">Incluir todos os domingos do mês</button>
        </div>
      </div>
      <div data-linhas>${[...e.linhas].sort((a, b) => (a.data > b.data ? 1 : -1)).map((l) => linhaEdicao(l, e.funcoes)).join('')}</div>
      <button class="botao claro" type="button" data-s="adicionar-linha">+ Adicionar data</button>
      <p class="mensagem" role="status"></p>
      <div class="linha-botoes barra-salvar">
        <button class="botao" type="submit">Salvar escala</button>
        <button class="botao claro" type="button" data-s="cancelar">Cancelar</button>
      </div>
    </form>`;
  }

  // Lê o formulário para o objeto escala (sem salvar)
  function lerFormulario(form) {
    const funcoes = form.funcoes.value.split(',').map((f) => f.trim()).filter(Boolean);
    const linhas = [...form.querySelectorAll('[data-linha-escala]')].map((div) => {
      const valores = {};
      div.querySelectorAll('[data-funcao]').forEach((i) => { valores[i.dataset.funcao] = i.value.trim(); });
      return { data: div.querySelector('[name=data]').value, valores };
    }).filter((l) => l.data);
    return { mes: escala.mes, funcoes: funcoes.length ? funcoes : [...tipo.funcoes], linhas };
  }

  // ---------- Tela ----------
  function render() {
    const el = tela();
    if (!el) return;
    if (!aprovado()) {
      el.innerHTML = '<h1>Escalas</h1><div class="cartao"><p>As escalas são visíveis só para membros aprovados.</p></div>';
      return;
    }
    const temAnterior = meses && meses.some((m) => m < mesAtual);
    const temProximo = ehAdmin() || (meses && meses.some((m) => m > mesAtual));
    el.innerHTML = `
      <h1>Escalas</h1>
      <div class="sub-abas" role="tablist">
        ${TIPOS.map((t) => `<button type="button" role="tab" data-tipo="${t.id}" aria-selected="${t.id === tipo.id}">${esc(t.curto)}</button>`).join('')}
      </div>
      <h2 class="titulo-tipo">${esc(tipo.nome)}</h2>
      <div class="navegar-mes">
        <button class="botao claro" type="button" data-s="anterior" aria-label="Mês anterior" ${temAnterior || ehAdmin() ? '' : 'disabled'}>‹</button>
        <h2>${nomeMes(mesAtual)}</h2>
        <button class="botao claro" type="button" data-s="proximo" aria-label="Próximo mês" ${temProximo ? '' : 'disabled'}>›</button>
      </div>
      ${carregando || !escala ? '<p class="nota">Carregando…</p>' : editando ? htmlEditar() : htmlVer()}`;
  }

  async function carregarMes() {
    carregando = true; editando = false; render();
    try {
      if (!meses) meses = await Conta.mesesDeEscala(tipo.id);
      escala = (await Conta.restrito(chave(mesAtual))) || vazia(mesAtual);
      escala.funcoes = escala.funcoes || [...tipo.funcoes];
    } catch (e) { escala = vazia(mesAtual); ctx.avisar(e.message); }
    carregando = false; render();
  }

  async function salvar(form) {
    const msg = form.querySelector('.mensagem');
    const dados = lerFormulario(form);
    const fora = dados.linhas.find((l) => l.data.slice(0, 7) !== dados.mes);
    if (fora) { msg.className = 'mensagem erro'; msg.textContent = `A data ${fora.data.split('-').reverse().join('/')} não é deste mês.`; return; }
    form.querySelector('[type=submit]').disabled = true;
    try {
      await Conta.salvarRestrito(chave(dados.mes), dados);
      escala = dados; editando = false;
      if (meses && !meses.includes(dados.mes)) meses = [...meses, dados.mes].sort();
      ctx.avisar('Escala salva'); render();
    } catch (e) { msg.className = 'mensagem erro'; msg.textContent = e.message; form.querySelector('[type=submit]').disabled = false; }
  }

  function ligarEventos() {
    const el = tela();
    el.addEventListener('click', (e) => {
      const aba = e.target.closest('[data-tipo]');
      if (aba) { tipo = TIPOS.find((t) => t.id === aba.dataset.tipo); meses = null; carregarMes(); return; }
      const b = e.target.closest('[data-s]');
      if (!b) return;
      const form = el.querySelector('.editor-escala');
      switch (b.dataset.s) {
        case 'anterior': mesAtual = somarMes(mesAtual, -1); carregarMes(); break;
        case 'proximo': mesAtual = somarMes(mesAtual, 1); carregarMes(); break;
        case 'editar': editando = true; render(); break;
        case 'cancelar': editando = false; render(); break;
        case 'remover-linha': b.closest('[data-linha-escala]').remove(); break;
        case 'adicionar-linha':
          el.querySelector('[data-linhas]').insertAdjacentHTML('beforeend', linhaEdicao({ data: '', valores: {} }, lerFormulario(form).funcoes));
          break;
        case 'atualizar-funcoes': escala = lerFormulario(form); render(); break;
        case 'domingos': {
          escala = lerFormulario(form);
          const existentes = escala.linhas.map((l) => l.data);
          domingosDoMes(escala.mes).filter((d) => !existentes.includes(d)).forEach((d) => escala.linhas.push({ data: d, valores: {} }));
          render(); break;
        }
      }
    });
    el.addEventListener('submit', (e) => { e.preventDefault(); salvar(e.target); });
  }

  window.Escalas = {
    iniciar(contexto) { ctx = contexto; ligarEventos(); },
    abrir() { if (aprovado()) carregarMes(); else render(); },
    // Usado pela importação do PDF: junta pregadores e diáconos sem apagar som e mídia
    async mesclarDoBoletim(importada) {
      const t = TIPOS[0];
      const atual = (await Conta.restrito(chave(importada.mes, t))) || vazia(importada.mes, t);
      atual.funcoes = atual.funcoes || [...t.funcoes];
      importada.linhas.forEach((nova) => {
        let l = atual.linhas.find((x) => x.data === nova.data);
        if (!l) { l = { data: nova.data, valores: {} }; atual.linhas.push(l); }
        Object.entries(nova.valores).forEach(([f, v]) => {
          if (!v) return;
          if (!atual.funcoes.includes(f)) atual.funcoes.push(f);
          l.valores[f] = v;
        });
      });
      await Conta.salvarRestrito(chave(importada.mes, t), atual);
      if (tipo.id === t.id && meses && !meses.includes(importada.mes)) meses = [...meses, importada.mes].sort();
    }
  };
}

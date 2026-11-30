/*
  texto-rico.js — formatação do texto pastoral (negrito, itálico, sublinhado e cores).

  Por segurança, todo texto formatado passa por "limpar" antes de ser salvo e
  antes de aparecer na tela: só ficam parágrafos, quebras de linha, negrito,
  itálico, sublinhado e as cores da paleta abaixo. Qualquer outra coisa
  (scripts, links, estilos colados do Word) é descartada.
*/
{
  // Paleta permitida (nome → cor). As cores seguem a identidade visual da igreja.
  const CORES = {
    'Verde': '#1E5631',
    'Dourado': '#8C6A35',
    'Vinho': '#8B2E2E',
    'Azul': '#2B4C7E',
    'Cinza': '#5F6656'
  };
  const PERMITIDAS = Object.values(CORES).map((c) => c.toLowerCase());

  // "rgb(30, 86, 49)" → "#1e5631"
  function paraHex(cor) {
    const m = String(cor).match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    return String(cor).trim().toLowerCase();
  }

  const ETIQUETAS = { P: 'p', DIV: 'p', BR: 'br', B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', U: 'u' };

  function limparNo(no, saida) {
    no.childNodes.forEach((filho) => {
      if (filho.nodeType === Node.TEXT_NODE) { saida.appendChild(document.createTextNode(filho.textContent)); return; }
      if (filho.nodeType !== Node.ELEMENT_NODE) return;
      const tag = filho.tagName;
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'META', 'LINK', 'TITLE'].includes(tag)) return;

      // Cor: <span style="color:..."> ou <font color="...">, só se for da paleta
      const corBruta = (filho.style && filho.style.color) || filho.getAttribute('color');
      const cor = corBruta ? paraHex(corBruta) : '';
      let destino = saida;
      if (cor && PERMITIDAS.includes(cor)) {
        const span = document.createElement('span');
        span.style.color = cor;
        destino.appendChild(span);
        destino = span;
      }
      // Negrito/itálico vindos de estilo (comum ao colar do Word)
      const st = filho.style || {};
      if (!ETIQUETAS[tag] && (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600)) { const b = document.createElement('strong'); destino.appendChild(b); destino = b; }
      if (!ETIQUETAS[tag] && st.fontStyle === 'italic') { const i = document.createElement('em'); destino.appendChild(i); destino = i; }

      const nova = ETIQUETAS[tag];
      if (nova === 'br') { destino.appendChild(document.createElement('br')); return; }
      if (nova) { const el = document.createElement(nova); destino.appendChild(el); limparNo(filho, el); }
      else limparNo(filho, destino);   // etiqueta não permitida: fica só o conteúdo
    });
  }

  function limpar(html) {
    const modelo = document.createElement('template');
    modelo.innerHTML = String(html || '');
    const saida = document.createElement('div');
    limparNo(modelo.content, saida);
    // Texto solto fora de parágrafo vira parágrafo
    const final = document.createElement('div');
    let atual = null;
    [...saida.childNodes].forEach((n) => {
      if (n.nodeName === 'P') { atual = null; if (n.textContent.trim()) final.appendChild(n); return; }
      if (!atual) { atual = document.createElement('p'); final.appendChild(atual); }
      atual.appendChild(n);
    });
    [...final.querySelectorAll('p')].forEach((p) => { if (!p.textContent.trim()) p.remove(); });
    return final.innerHTML;
  }

  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.TextoRico = {
    CORES,
    limpar,
    // Lista de parágrafos (texto simples) → HTML
    deParagrafos: (lista) => (lista || []).map((p) => `<p>${esc(p)}</p>`).join(''),
    // HTML → lista de parágrafos em texto simples (para busca e reserva)
    paraParagrafos(html) {
      const d = document.createElement('div');
      d.innerHTML = limpar(html);
      return [...d.querySelectorAll('p')].map((p) => p.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    },
    // O que mostrar no app e na impressão
    htmlDoBoletim: (b) => (b.pastoralHtml ? limpar(b.pastoralHtml) : window.TextoRico.deParagrafos(b.pastoral))
  };
}

/*
  ler-pdf-boletim.js — lê o PDF do boletim (feito no Word pelos pastores)
  e transforma no formato do app: data, tema, versículo, texto pastoral,
  avisos, agenda, catecismo, motivos de oração e liturgia.

  O resultado vai para o formulário do editor para o admin CONFERIR antes
  de publicar — se o modelo do boletim mudar, basta corrigir os campos.

  Usa a biblioteca pdf.js (Mozilla), carregada só quando um admin importa um PDF.
*/
{
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/';
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  // ---------- 1. Extrair os textos do PDF com posição e tamanho ----------
  async function carregarPdfjs() {
    const pdfjs = await import(PDFJS + 'pdf.min.mjs');
    if (!pdfjs.GlobalWorkerOptions.workerPort && !pdfjs.GlobalWorkerOptions.workerSrc) {
      try {
        // O "worker" vem de outro site; este truque permite carregá-lo
        const ponte = URL.createObjectURL(new Blob([`import '${PDFJS}pdf.worker.min.mjs';`], { type: 'text/javascript' }));
        pdfjs.GlobalWorkerOptions.workerPort = new Worker(ponte, { type: 'module' });
      } catch {
        pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
      }
    }
    return pdfjs;
  }

  async function extrairItens(arquivo) {
    const pdfjs = await carregarPdfjs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
    const itens = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pagina = await doc.getPage(n);
      const altura = pagina.getViewport({ scale: 1 }).height;
      const conteudo = await pagina.getTextContent();
      conteudo.items.forEach((it) => {
        if (!it.str || !it.str.trim()) return;
        itens.push({ p: n, x: Math.round(it.transform[4]), y: Math.round(altura - it.transform[5]), h: Math.round(it.height), s: it.str });
      });
    }
    return itens;
  }

  // ---------- 2. Montar as linhas (itens na mesma altura da página) ----------
  const limpar = (t) => t
    .replace(/[-]/g, '')            // símbolos de marcador do Word
    .replace(/\s+/g, ' ')
    .replace(/\s+([”.,;:!?)])/g, '$1')
    .replace(/([“(])\s+/g, '$1')
    .trim();

  function montarLinhas(itens) {
    const linhas = [];
    itens.forEach((i) => {
      let l = linhas.find((x) => x.p === i.p && Math.abs(x.y - i.y) <= 3);
      if (!l) { l = { p: i.p, y: i.y, partes: [] }; linhas.push(l); }
      l.partes.push(i);
    });
    linhas.forEach((l) => {
      l.partes.sort((a, b) => a.x - b.x);
      l.x = l.partes[0].x;
      l.h = Math.max(...l.partes.map((p) => p.h));
      l.texto = limpar(l.partes.map((p) => p.s).join(' '));
    });
    return linhas.filter((l) => l.texto).sort((a, b) => a.p - b.p || a.y - b.y);
  }

  const textoDas = (partes) => limpar(partes.map((p) => p.s).join(' '));

  // "Mt. 1: 21" → "Mt 1.21"
  const referencia = (r) => limpar(r).replace(/^(\d?\s?[A-Za-zÀ-ú]+)\.?\s*(\d+)\s*:\s*/, '$1 $2.').replace(/\s*–\s*/g, '-').replace(/\s*-\s*/g, '-');

  // "05/12 – 8h – Orai Sem Cessar" → { data, hora, nome }
  function linhaDeAgenda(texto, ano, mesBoletim) {
    const m = texto.match(/^(\d{1,2})\/(\d{1,2})\s*[–-]\s*(?:(\d{1,2})h(\d{2})?\s*[–-]\s*)?(.+)$/);
    if (!m) return null;
    const mes = Number(m[2]);
    const a = mes < mesBoletim - 1 ? ano + 1 : ano;   // dezembro → janeiro do ano seguinte
    return {
      data: `${a}-${String(mes).padStart(2, '0')}-${m[1].padStart(2, '0')}`,
      hora: m[3] ? `${m[3].padStart(2, '0')}:${m[4] || '00'}` : '',
      nome: m[5].trim()
    };
  }

  // ---------- 3. Interpretar o boletim ----------
  function montarBoletim(itens) {
    const linhas = montarLinhas(itens);
    const tamanhos = linhas.map((l) => l.h).sort((a, b) => a - b);
    const corpo = tamanhos[Math.floor(tamanhos.length / 2)] || 13;
    const ehTitulo = (l) => l.h >= corpo * 1.25 && l.partes.length <= 3 && l.texto.length < 80;

    const b = { data: '', titulo: '', versiculo: { texto: '', referencia: '' }, autor: '', pastoral: [], avisos: [], agenda: [], liturgia: {}, catecismo: { titulo: 'Breve Catecismo de Westminster', perguntas: [] }, oracao: [] };

    // Capa: "Boletim Informativo – 29 de Novembro de 2026"
    const iCapa = linhas.findIndex((l) => /Boletim Informativo/i.test(l.texto));
    let ano = new Date().getFullYear(), mes = new Date().getMonth() + 1;
    if (iCapa >= 0) {
      const m = linhas[iCapa].texto.match(/(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})/i);
      if (m) {
        mes = MESES.indexOf(m[2].toLowerCase()) + 1; ano = Number(m[3]);
        b.data = `${ano}-${String(mes).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      }
      b.titulo = linhas[iCapa + 1] ? linhas[iCapa + 1].texto : '';
    }

    // Versículo (até o primeiro parágrafo, que começa com recuo) e texto pastoral
    const recuo = (l) => l.x >= 50 && l.x <= 90;
    let i = iCapa + 2;
    const versiculo = [];
    while (i < linhas.length && linhas[i].p === linhas[iCapa].p && !recuo(linhas[i])) versiculo.push(linhas[i++].texto);
    const v = versiculo.join(' ').match(/[“"](.+?)[”"]\s*(.*)$/);
    if (v) { b.versiculo.texto = v[1].trim(); b.versiculo.referencia = referencia(v[2]); }
    else b.versiculo.texto = versiculo.join(' ');

    let paragrafo = [];
    const fecharParagrafo = () => { if (paragrafo.length) b.pastoral.push(limpar(paragrafo.join(' '))); paragrafo = []; };
    for (; i < linhas.length; i++) {
      const l = linhas[i];
      if (l.x > 200 && /(Rev\.|Presb\.|Pastor)/.test(l.texto) && l.texto.length < 90) { b.autor = l.texto.replace(/\s+-\s+/, ' – '); i++; break; }
      if (ehTitulo(l)) break;
      if (recuo(l)) fecharParagrafo();
      paragrafo.push(l.texto);
    }
    fecharParagrafo();

    // Demais seções: cada título grande abre uma seção
    const secoes = [];
    for (; i < linhas.length; i++) {
      const l = linhas[i];
      if (ehTitulo(l)) secoes.push({ titulo: l.texto, linhas: [] });
      else if (secoes.length) secoes[secoes.length - 1].linhas.push(l);
    }

    secoes.forEach((s) => {
      const t = s.titulo.toLowerCase();

      // Escala de pregadores e diáconos → vai para a aba Escalas (área de membros), nunca para o boletim público
      if (t.startsWith('escala')) {
        const linhasEscala = [];
        let atual = null;
        s.linhas.forEach((l) => {
          const esquerda = textoDas(l.partes.filter((p) => p.x < 400));
          const direita = textoDas(l.partes.filter((p) => p.x >= 400));
          const d = esquerda.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
          if (d) { atual = { data: `${d[3]}-${d[2]}-${d[1]}`, manha: '', noite: '', liturgia: '', diaconos: [] }; linhasEscala.push(atual); }
          if (!atual) return;
          if (/^Manh[ãa](\s|$)/i.test(esquerda)) atual.manha = esquerda.replace(/^Manh[ãa]\s*/i, '');
          else if (/Mensageiro/i.test(esquerda)) atual.noite = esquerda.replace(/^.*Mensageiro\s*/i, '');
          else if (/Liturgista/i.test(esquerda)) atual.liturgia = esquerda.replace(/^.*Liturgista\s*/i, '');
          if (/^Di[áa]c/i.test(direita)) atual.diaconos.push(direita);
        });
        if (linhasEscala.length) {
          b._escala = {
            mes: linhasEscala[0].data.slice(0, 7),
            linhas: linhasEscala.map((x) => ({
              data: x.data,
              valores: { 'Mensageiro Manhã': x.manha, 'Mensageiro Noite': x.noite, 'Liturgia Noite': x.liturgia, 'Diáconos': x.diaconos.join(', ') }
            }))
          };
        }
        return;
      }
      if (t.includes('dízimo') || t.includes('dizimo')) return;  // Pix e conta já estão no app

      if (t.includes('catecismo')) {
        b.catecismo.titulo = s.titulo;
        const texto = s.linhas.map((l) => l.texto).join('\n');
        const partes = texto.split(/Pergunta\s+(\d+)\s*[.:)\-–]?\s*/i);
        for (let k = 1; k < partes.length; k += 2) {
          const [p, ...r] = partes[k + 1].split(/\n\s*R\s*[.:)\-–]\s*/);
          b.catecismo.perguntas.push({ n: Number(partes[k]), p: limpar(p), r: limpar(r.join(' ')) });
        }
        return;
      }

      if (t.includes('motivos de ora')) {
        s.linhas.forEach((l) => {
          const esquerda = l.partes.filter((p) => p.x < 300);
          if (!esquerda.length || !/^[-•✓▪-]/.test(esquerda[0].s.trim())) return;   // só linhas com marcador
          const item = textoDas(esquerda).replace(/[;.]$/, '');
          if (item && item.length < 60) b.oracao.push(item);
        });
        return;
      }

      if (t.includes('ordem lit')) {
        const iCab = s.linhas.findIndex((l) => /Culto/i.test(l.texto) && l.partes.length >= 2);
        if (iCab < 0) return;
        const cab = s.linhas[iCab].partes;
        const corte = cab[cab.length - 1].x - 10;
        const colunas = [cab.filter((p) => p.x < corte), cab.filter((p) => p.x >= corte)];
        const nomes = colunas.map((c) => textoDas(c));
        const linhasColuna = [[], []];
        for (const l of s.linhas.slice(iCab + 1)) {
          if (/^Legenda/i.test(l.texto)) break;
          [0, 1].forEach((c) => {
            const partes = l.partes.filter((p) => (c === 0 ? p.x < corte : p.x >= corte));
            if (partes.length) linhasColuna[c].push(textoDas(partes).replace(/^(\*{1,3})\s*/, '$1 '));
          });
        }
        nomes.forEach((nome, c) => { b.liturgia[nome] = window.EditorBoletimTexto.textoParaLiturgia(linhasColuna[c].join('\n')); });
        return;
      }

      // Linhas de agenda ("05/12 – 8h – ...") viram datas da agenda
      const datas = s.linhas
        .map((l) => linhaDeAgenda(textoDas(l.partes.filter((p) => p.x < 440)), ano, mes))
        .filter(Boolean);
      if (datas.length >= 2 || t.includes('agenda')) { b.agenda.push(...datas); return; }

      // O resto vira aviso (título + texto)
      const texto = limpar(s.linhas.map((l) => l.texto).join(' '));
      if (texto) b.avisos.push({ titulo: s.titulo, texto });
    });

    b.agenda.sort((a, c) => (a.data + a.hora > c.data + c.hora ? 1 : -1));
    return b;
  }

  window.LerPdfBoletim = {
    async ler(arquivo) { return montarBoletim(await extrairItens(arquivo)); },
    montarBoletim   // exposto para testes
  };
}

/*
  Service worker: é o que permite instalar o app e abri-lo sem internet.
  Estratégia: tenta buscar a versão mais nova na internet; se não conseguir,
  usa a cópia guardada (cache). Assim o boletim novo aparece assim que
  houver conexão, e o antigo continua disponível offline.

  Ao mudar arquivos do app, aumente o número da VERSAO abaixo.
*/
const VERSAO = 'ipb25-v21';
const ARQUIVOS = [
  './',
  './index.html',
  './css/estilo.css',
  './js/config.js',
  './js/texto-rico.js',
  './js/conta.js',
  './js/config-fotos.js',
  './js/fotos.js',
  './js/escalas.js',
  './js/editor-boletim.js',
  './js/ler-pdf-boletim.js',
  './js/app.js',
  './dados/igreja.json',
  './dados/boletim.json',
  './dados/privacidade.json',
  './manifest.json',
  './icons/arvore.png',
  './icons/arvore-branca.png',
  './icons/icone-192.png',
  './icons/icone-512.png'
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(caches.open(VERSAO).then((cache) => cache.addAll(ARQUIVOS)));
  self.skipWaiting();
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys().then((nomes) =>
      Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (evento) => {
  if (evento.request.method !== 'GET') return;
  // Só guarda arquivos do próprio app; login e dados do Supabase sempre vêm da internet
  if (new URL(evento.request.url).origin !== location.origin) return;
  // "no-cache": sempre confere no servidor se há versão nova (evita o celular ficar com arquivo antigo)
  const pedido = evento.request.mode === 'navigate' ? evento.request.url : evento.request;
  evento.respondWith(
    fetch(pedido, { cache: 'no-cache' })
      .then((resposta) => {
        const copia = resposta.clone();
        caches.open(VERSAO).then((cache) => cache.put(evento.request, copia));
        return resposta;
      })
      .catch(() => caches.match(evento.request))
  );
});

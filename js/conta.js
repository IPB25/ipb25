/*
  conta.js — tudo o que conversa com o Supabase (login e dados restritos).
  O app.js usa estas funções através de window.Conta.
*/
{
  const cfg = window.CONFIG_SUPABASE || {};
  const configurado = Boolean(window.supabase && cfg.url && cfg.chave && !cfg.chave.startsWith('COLE_AQUI'));
  const sb = configurado ? window.supabase.createClient(cfg.url, cfg.chave) : null;

  // Endereço para onde o link de "esqueci a senha" deve voltar
  const enderecoDoApp = location.origin + location.pathname;

  // Traduz as mensagens de erro mais comuns do Supabase
  function traduzir(erro) {
    const m = (erro && erro.message) || String(erro);
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
    if (/already registered|already exists/i.test(m)) return 'Este e-mail já tem cadastro. Tente entrar ou use “Esqueci a senha”.';
    if (/Password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.';
    if (/valid email|invalid.*email/i.test(m)) return 'Confira o e-mail digitado.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com a internet.';
    return m;
  }
  const exigir = (r) => { if (r.error) throw new Error(traduzir(r.error)); return r.data; };

  window.Conta = {
    configurado,

    // Avisa o app sempre que a pessoa entra, sai ou abre um link de nova senha
    iniciar(aoMudar) {
      if (!sb) { aoMudar({ usuario: null, membro: null }); return; }
      sb.auth.onAuthStateChange((evento, sessao) => {
        // Pequeno atraso recomendado pelo Supabase antes de fazer outras consultas
        setTimeout(async () => {
          const usuario = sessao ? sessao.user : null;
          this._idAtual = usuario ? usuario.id : null;
          const membro = usuario ? await this.meuCadastro(usuario.id) : null;
          aoMudar({ usuario, membro, recuperandoSenha: evento === 'PASSWORD_RECOVERY' });
        }, 0);
      });
    },

    async meuCadastro(id) {
      const { data } = await sb.from('membros').select('*').eq('id', id).maybeSingle();
      return data;
    },

    async entrar(email, senha) {
      exigir(await sb.auth.signInWithPassword({ email, password: senha }));
    },

    // consentimento = { imagem_app, imagem_redes, termo_versao } (aceite da Política já confirmado na tela)
    async cadastrar(nome, email, senha, consentimento) {
      const dados = exigir(await sb.auth.signUp({
        email, password: senha,
        options: { data: { nome, aceite_privacidade: true, ...consentimento }, emailRedirectTo: enderecoDoApp }
      }));
      // Se a confirmação de e-mail estiver ligada, ainda não há sessão
      return { precisaConfirmar: !dados.session };
    },

    async esqueciSenha(email) {
      exigir(await sb.auth.resetPasswordForEmail(email, { redirectTo: enderecoDoApp }));
    },

    async definirNovaSenha(senha) {
      exigir(await sb.auth.updateUser({ password: senha }));
    },

    async sair() { await sb.auth.signOut(); },

    // "Crachá" de login enviado à ponte de fotos do Google
    async token() {
      const { data } = await sb.auth.getSession();
      return data.session ? data.session.access_token : null;
    },

    // Registra (ou muda) as autorizações de imagem da própria pessoa
    async registrarConsentimento(imagemApp, imagemRedes, versao) {
      exigir(await sb.rpc('registrar_consentimento', { p_imagem_app: imagemApp, p_imagem_redes: imagemRedes, p_versao: versao }));
      if (this._idAtual) return this.meuCadastro(this._idAtual);
    },

    // Conteúdo só para membros aprovados (escala, aniversários...)
    async restrito(chave) {
      const { data } = await sb.from('conteudo_restrito').select('dados').eq('chave', chave).maybeSingle();
      return data ? data.dados : null;
    },

    // Boletim mais recente publicado (público, não precisa de login)
    async boletimPublicado() {
      if (!sb) return null;
      const { data, error } = await sb.from('boletins').select('conteudo')
        .eq('publicado', true).order('data', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data ? data.conteudo : null;
    },

    // Todos os boletins publicados (para a busca de boletins anteriores)
    async listarPublicados() {
      if (!sb) return [];
      return exigir(await sb.from('boletins').select('data, titulo:conteudo->>titulo, pdf_path')
        .eq('publicado', true).order('data', { ascending: false }));
    },

    async boletimDaData(data) {
      const { data: linha } = await sb.from('boletins').select('conteudo').eq('data', data).maybeSingle();
      return linha ? linha.conteudo : null;
    },

    // PDF original: envio (admins) e link temporário de download (membros)
    async enviarPdf(data, arquivo) {
      const caminho = `${data}.pdf`;
      exigir(await sb.storage.from('boletins').upload(caminho, arquivo, { upsert: true, contentType: 'application/pdf' }));
      return caminho;
    },

    async linkPdf(caminho, data) {
      const r = exigir(await sb.storage.from('boletins').createSignedUrl(caminho, 600, { download: `Boletim IPB 25 de Agosto ${data}.pdf` }));
      return r.signedUrl;
    },

    // Admins: lista dos últimos boletins (publicados e rascunhos)
    async listarBoletins() {
      return exigir(await sb.from('boletins').select('data, publicado, conteudo, atualizado_em, pdf_path')
        .order('data', { ascending: false }).limit(20));
    },

    async salvarBoletim(conteudo, publicado, pdfPath) {
      exigir(await sb.from('boletins').upsert({
        data: conteudo.data, conteudo, publicado,
        ...(pdfPath ? { pdf_path: pdfPath } : {}),
        atualizado_em: new Date().toISOString(), atualizado_por: this._idAtual
      }, { onConflict: 'data' }));
    },

    async excluirBoletim(data, pdfPath) {
      if (pdfPath) await sb.storage.from('boletins').remove([pdfPath]);
      exigir(await sb.from('boletins').delete().eq('data', data));
    },

    // Escalas (uma por mês: chave "escala-AAAA-MM")
    async mesesDeEscala(tipo) {
      const prefixo = `escala-${tipo}-`;
      const linhas = exigir(await sb.from('conteudo_restrito').select('chave').like('chave', prefixo + '%'));
      return linhas.map((l) => l.chave.slice(prefixo.length)).sort();
    },

    async salvarRestrito(chave, dados) {
      exigir(await sb.from('conteudo_restrito').upsert({ chave, dados, atualizado_em: new Date().toISOString() }, { onConflict: 'chave' }));
    },

    // Funções de administrador
    async listarMembros() {
      return exigir(await sb.from('membros').select('*').order('criado_em', { ascending: false }));
    },

    async alterarMembro(id, mudancas) {
      exigir(await sb.from('membros').update(mudancas).eq('id', id));
    }
  };
}

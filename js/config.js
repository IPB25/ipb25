/*
  Conexão com o Supabase.
  Estas duas informações são PÚBLICAS: podem ficar no código sem problema.
  Quem protege os dados são as regras (RLS) criadas no arquivo SQL.

  NUNCA coloque aqui a "secret key" (sb_secret_...).
*/
window.CONFIG_SUPABASE = {
  url: 'https://kkflaxhuuxdairgdslgc.supabase.co',
  chave: 'sb_publishable_x2rGrH9rbFVPBv48iu7Tqg_ZLLsqubc'   // começa com sb_publishable_
};

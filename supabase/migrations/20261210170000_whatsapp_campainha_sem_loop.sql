-- Corrige loop da campainha: "after update of <coluna>" dispara sempre que a coluna aparece no UPDATE, mesmo sem mudar.
-- O sinal do conector conectado grava pareamento_telefone = null a cada chamada -> gatilho -> campainha -> novo sinal -> ...
-- Agora só toca quando algum desses campos muda de verdade.
drop trigger if exists trg_whatsapp_avisar_sinal on public.whatsapp_web_conexao;
create trigger trg_whatsapp_avisar_sinal
  after update of comando, pausado, pareamento_telefone, modo_gravacao on public.whatsapp_web_conexao
  for each row
  when (old.comando is distinct from new.comando
     or old.pausado is distinct from new.pausado
     or old.pareamento_telefone is distinct from new.pareamento_telefone
     or old.modo_gravacao is distinct from new.modo_gravacao)
  execute function public.whatsapp_avisar_sinal();

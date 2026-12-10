# Conector do WhatsApp — subir na VPS

Liga o WhatsApp da loja ao CRM (página **Conversas**). Roda 24 h numa VPS Linux. O conector só conhece o segredo
`WHATSAPP_SYNC_SECRET`; ele não tem chave do banco.

## Como as mensagens ficam instantâneas (e baratas)
- **Recebidas:** vão ao CRM em ~0,2 s, só quando chega mensagem (nenhuma chamada em repouso).
- **Enviadas pelo CRM:** o banco toca uma "campainha" (Supabase Realtime) assim que o atendente clica em enviar; o conector
  busca o item na hora. Se a campainha cair, ele volta sozinho a consultar a fila (mais chamadas, mas nada para).
- **Em repouso:** 1 sinal de vida a cada 30 s + 1 consulta de segurança por minuto ≈ **130 mil chamadas/mês** à função
  (antes: ≈ 390 mil). Desconectado há mais de 10 min, o sinal espaça para 20 s.

## 1. Supabase (uma vez, do seu computador)
Aplicar as migrações (nesta ordem) e implantar a função:
```
supabase db query --linked -f supabase/migrations/20261209120000_whatsapp_conversas.sql
supabase db query --linked -f supabase/migrations/20261209130000_whatsapp_midia.sql
supabase db query --linked -f supabase/migrations/20261209140000_whatsapp_envio_instantaneo.sql
supabase db query --linked -f supabase/migrations/20261209150000_whatsapp_foto.sql
supabase db query --linked -f supabase/migrations/20261209160000_whatsapp_campainha.sql
supabase secrets set WHATSAPP_SYNC_SECRET=<uma senha longa e aleatória>
supabase functions deploy whatsapp-sync --no-verify-jwt
```
(Se o seu projeto já tem as três primeiras aplicadas, rode só as novas.)

## 2. VPS — opção A: Docker (recomendada)
Uma VPS Ubuntu 22/24 com 1 GB de RAM basta. Instale o Docker (`curl -fsSL https://get.docker.com | sh`) e:
```
git clone https://github.com/ivanmneto92-sys/mesbelle.git /opt/mesbelle && cd /opt/mesbelle/whatsapp-conector
cp .env.example .env && nano .env        # preencher SYNC_SECRET (a mesma senha do passo 1)
mkdir -p data && chown 1000:1000 data   # o container roda sem root
docker compose up -d --build
docker compose logs -f                    # deve aparecer "campainha em tempo real ligada"
```
Reinicia sozinho (erro ou reboot da VPS), o log é rotacionado (50 MB no máximo) e o Docker marca "healthy"
enquanto o conector dá sinal de vida. Atualizar: `git pull && docker compose up -d --build`.

## 2. VPS — opção B: sem Docker (systemd)
```
git clone https://github.com/ivanmneto92-sys/mesbelle.git /opt/mesbelle && cd /opt/mesbelle/whatsapp-conector
sudo bash deploy/instalar-vps.sh          # 1ª vez: cria o .env; edite SYNC_SECRET e rode de novo
journalctl -u mesbelle-whatsapp -f
```
Atualizar: `git pull && sudo -u mesbelle npm ci --include=dev && sudo systemctl restart mesbelle-whatsapp`.

## 3. Conectar o WhatsApp na VPS
Escolha **uma**:
- **Parear de novo (mais simples):** com o conector do seu PC **parado**, abra o CRM → Conversas → **Conectar WhatsApp**
  (admin), leia o QR com o celular (Aparelhos conectados → Conectar aparelho).
- **Levar a sessão atual do PC:** pare o conector do PC, copie `data/sessao` para a VPS (`scp -r data/sessao
  usuario@vps:/opt/mesbelle/whatsapp-conector/data/`; no systemd, `chown -R mesbelle: data`) e suba o serviço.
  **Nunca deixe os dois ligados ao mesmo tempo:** o WhatsApp derruba o mais antigo e os dois ficam brigando.

## Segurança e rotina
- **Firewall:** o conector só faz conexões de saída (para o WhatsApp e o Supabase); não abre porta nenhuma.
  `ufw default deny incoming && ufw allow OpenSSH && ufw enable`. Use login SSH por chave e desative senha.
- **A pasta `data/sessao` é a chave do WhatsApp da loja:** fora do git, permissão restrita, com backup
  (`bash deploy/backup-sessao.sh`; cron diário: `0 4 * * * /opt/mesbelle/whatsapp-conector/deploy/backup-sessao.sh`).
  Guarde os backups em outro lugar, não só na própria VPS.
- **Senha `SYNC_SECRET`:** trocou? `supabase secrets set WHATSAPP_SYNC_SECRET=...` e a mesma no `.env` da VPS.
- **Não usar `Todos` antes de testar:** o padrão é "Só números liberados" (o conector descarta conversa de número fora da lista).

## Cuidados com o WhatsApp
- **O número precisa estar no WhatsApp/WhatsApp Business normal.** Número na Cloud API (Meta) não conecta aparelho:
  migre-o antes. (O antigo webhook `whatsapp-webhook` da Cloud API foi removido em 10/12/2026.)
- Conexão não oficial (Baileys): sem envio em massa nem disparos. O CRM só envia o que um atendente manda
  (limite diário 80, no máximo 3 na fila, pausas aleatórias). Não conectar conta verificada.
- IP de datacenter é mais visado: se desconectar com frequência (código 403 no log), abra o app no celular e veja se há aviso.
- Sem uso por muito tempo? Pare o serviço (`docker compose stop` ou `systemctl stop mesbelle-whatsapp`) para não gastar chamadas.

## Problemas comuns
| Sintoma | O que fazer |
|---|---|
| "Esta sessão foi aberta em outro lugar" | Há outra cópia do conector ligada (o PC?). Pare uma. |
| "O WhatsApp encerrou a sessão" | Desconectado pelo celular: reconecte pelo CRM (passo 3). |
| Log sem "campainha em tempo real ligada" | Envios ainda saem, mas via consulta; confira se a migração `…160000_whatsapp_campainha` foi aplicada e a função reimplantada. |
| `docker compose ps` mostra "unhealthy" | O conector travou; `docker compose restart`. |

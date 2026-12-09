# Conector do WhatsApp (Més Belle). Imagem pequena, roda sem root; a sessão fica no volume /dados.
FROM node:22-slim
ENV NODE_ENV=production DATA_DIR=/dados TZ=America/Sao_Paulo
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund   # tsx (que roda o TypeScript) fica entre as dependências de desenvolvimento
COPY tsconfig.json ./
COPY src ./src
RUN mkdir -p /dados && chown -R node:node /dados /app
USER node
VOLUME ["/dados"]
# Saudável = o conector gravou o sinal de vida nos últimos 2 minutos
HEALTHCHECK --interval=60s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "const f=require('fs').readFileSync('/dados/saude.txt','utf8').split(' ');process.exit(Date.now()-Number(f[0])<120000?0:1)"
CMD ["npx", "tsx", "src/index.ts"]

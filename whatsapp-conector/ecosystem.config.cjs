// pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [{
    name: "mesbelle-whatsapp",
    script: "node_modules/.bin/tsx",
    args: "src/index.ts",
    cwd: __dirname,
    autorestart: true,
    max_restarts: 50,
    restart_delay: 5000,
  }],
};

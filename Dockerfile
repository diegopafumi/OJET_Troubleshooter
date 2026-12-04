# OJET Dashboard — container image.
# Requires a pre-built frontend (frontend/dist). The release zip already contains it;
# from a source checkout run: cd frontend && npm install && npm run build
#
# No Oracle client is bundled. By default oracledb runs in Thin mode. If you need Thick
# mode, mount your own Instant Client and set ORACLE_CLIENT_LIB_DIR (see README).
FROM node:20-bookworm-slim

# libaio1 is required by Oracle Instant Client when it is mounted for Thick mode.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libaio1 tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev --no-audit --no-fund

COPY backend/server.js backend/metrics.js ./backend/
COPY frontend/dist ./frontend/dist
COPY scripts ./scripts
COPY README.md ./
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# /data holds config.json, .key (and optionally .env settings via environment variables)
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /data /app/logs \
 && chown -R node:node /app /data

ENV NODE_ENV=production \
    PORT=3002 \
    DATA_DIR=/data \
    FLEET_MODE=true
VOLUME ["/data"]
EXPOSE 3002 3443
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3002)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "server.js"]

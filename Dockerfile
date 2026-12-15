# Imagen de la API de la barbería. Se construye en dos etapas:
#   1) build:   instala TODO (incluido TypeScript y esbuild) y compila src/ a un solo dist/server.js
#   2) runtime: parte de cero, copia solo dist/ y las dependencias de producción.
# Así la imagen final no lleva TypeScript, Jest ni el código fuente: es más pequeña y más segura.

# ---------- Etapa 1: build ----------
FROM node:22-alpine AS build
WORKDIR /app

# Primero solo package*.json: si no cambian, Docker reutiliza la capa de npm ci (caché) y el build es rápido.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---------- Etapa 2: runtime ----------
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# De la etapa build solo nos traemos el resultado.
COPY --from=build /app/dist ./dist

# Fuentes y fotos para la tarjeta "CITA AGENDADA" (A6). card.ts las busca en ./assets/card.
COPY assets ./assets

# No correr como root dentro del contenedor (la imagen de node ya trae el usuario "node").
USER node

# 3000 en local; Render asigna su propio puerto en PORT (server.ts lo lee).
EXPOSE 3000

# Docker marca el contenedor "healthy" solo si /health responde (o sea, si Postgres contesta).
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]

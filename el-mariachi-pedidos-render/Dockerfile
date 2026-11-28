# El Mariachi Pedidos — imagen para Render (Bun 1.3).
# El build compila el cliente (Bun.build + Tailwind) y el arranque
# corre el servidor (Bun.serve: estáticos + POST /actions + /files/*
# + POST /webhooks/stripe). La BD y los archivos viven en el disco
# persistente (/data), no en la imagen.
FROM oven/bun:1.3
WORKDIR /app
COPY package.json bun.lock ./
# Instalación completa (sin --production): el build del cliente usa
# tailwindcss, que es dependencia de desarrollo.
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build:client
EXPOSE 3000
CMD ["bun", "run", "server/src/server.ts"]

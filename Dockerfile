# The relay for online play (server/), for Fly.io: fly.toml. The site itself goes to Vercel.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# tsx runs the relay and is a development dependency; the script "prepare" is for a git checkout only.
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY tsconfig.json ./
COPY server ./server
COPY src ./src
USER node
# Not through npm: then a stop reaches the relay itself.
# The heap has its own limit, below the machine's memory (fly.toml): server/__checks__/process.ts adds them up.
CMD ["node", "--max-old-space-size=320", "--import", "tsx", "server/index.ts"]

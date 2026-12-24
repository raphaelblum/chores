# The frontend is built and then thrown away; only the result moves on.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.json ./
COPY shared ./shared
COPY web ./web
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
# Only the Home Assistant ingress proxy may talk to the app; it handles the login.
ENV CHORES_TRUSTED_PROXY=172.30.32.2

# No npm install: the server uses Node built-ins only (node:http, node:sqlite).
# React and Vite are needed by the build above and nowhere else.
COPY config.yaml ./config.yaml
COPY shared ./shared
COPY server ./server
COPY --from=build /app/web/dist ./web/dist

# Node 24 runs TypeScript directly, so there is no compile step.
CMD ["node", "server/index.ts"]

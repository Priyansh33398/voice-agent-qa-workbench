FROM node:22-bookworm
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir data && chown node:node data
COPY src ./src
COPY public ./public
COPY fixtures ./fixtures
USER node
ENV HOST=0.0.0.0 PORT=7860 TRUST_PROXY=1 NODE_ENV=production
EXPOSE 7860
CMD ["node", "src/server.js"]

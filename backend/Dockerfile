# The API image. Build from a host that has run `npm ci --omit=dev` and
# `npm run build`, push it, and pass its digest as HERMES_API_IMAGE at deploy.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY node_modules ./node_modules
COPY dist ./dist
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node", "--max-old-space-size=700", "dist/index.js"]

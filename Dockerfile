FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    MANDUCK_DATA_DIR=/var/data

# Install Playwright's matching Chromium build and all required Linux libraries.
WORKDIR /app
COPY package.json ./
RUN npm install --include=dev --no-audit --no-fund
RUN npx playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright

COPY . .
RUN npm run build && mkdir -p /var/data \
    && chown -R node:node /app /var/data

USER node
EXPOSE 10000
CMD ["npm", "start"]

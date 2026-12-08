
FROM node:22-bookworm

WORKDIR /app

# Store Playwright browser binaries in a known location
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Install Node dependencies
COPY package*.json ./
RUN npm ci

# Install Chromium and its Linux dependencies
RUN npx playwright install --with-deps chromium

# Copy application source
COPY . .

# Build application
RUN npm run build

ENV NODE_ENV=production

EXPOSE 3000

CMD ["npm", "start"]

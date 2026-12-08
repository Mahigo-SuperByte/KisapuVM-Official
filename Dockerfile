
FROM node:22-bookworm

WORKDIR /app

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV NODE_ENV=production

# Install dependencies
COPY package*.json ./
RUN npm ci

# Install Playwright Chromium and system dependencies
RUN npx playwright install --with-deps chromium

# Verify Chromium installation
RUN npx playwright install --list

# Ensure runtime access
RUN chmod -R a+rX /ms-playwright

# Copy application
COPY . .

# Build frontend and backend
RUN npm run build

EXPOSE 3000

CMD ["npm", "start"]

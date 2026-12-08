FROM node:22-bookworm

WORKDIR /app

# Keep Playwright's browser binaries in a predictable location.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Install the exact Node dependencies from the lockfile.
COPY package*.json ./
RUN npm ci

# Install Chromium and all required Linux libraries for this Playwright version.
RUN npx playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright \
    && node -e "const fs=require('fs'); const {chromium}=require('playwright'); const p=chromium.executablePath(); if (!fs.existsSync(p)) { console.error('Playwright Chromium was not installed:', p); process.exit(1); } console.log('Playwright Chromium installed:', p);"

# Copy the application only after dependencies/browser installation.
COPY . .

# Build the application.
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]

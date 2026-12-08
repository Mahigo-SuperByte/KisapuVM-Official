# Kisapu VM — MosambiOS & Segmential Clementios (Render)

## Deploy

1. Push this project folder to a GitHub/GitLab repository.
2. In Render, choose **New → Blueprint** and connect the repository (recommended), or create a **Web Service** and select **Docker** as the runtime.
3. If creating the service manually, set the Dockerfile path to `./Dockerfile` and health check path to `/api/health`.
4. Deploy. The container installs Chromium and its Linux runtime libraries, builds the Vite frontend, and starts the Express API + frontend on Render's assigned port.

`render.yaml` configures a Singapore Web Service with a 1 GB persistent disk mounted at `/var/data`. The disk-backed service requires a paid Render plan. If using a free plan, remove the `disk` section and understand that Manduck Cloud snapshots will be lost whenever the service is replaced or restarted.

## Runtime notes

- The server binds to `0.0.0.0` and reads `PORT` from Render.
- `/api/health` is the health check endpoint.
- Chromium is installed at `/usr/bin/chromium`; Playwright uses `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.
- Manduck snapshot JSON and browser upload/download working files are stored under `MANDUCK_DATA_DIR`.
- `GEMINI_API_KEY` is optional unless you use a feature that calls Gemini. Add it under Render → Environment as a secret; never commit it.
- The browser is headless in hosted environments. Websites that block automation, require interactive CAPTCHA, or deny embedding/navigation may not work as expected.

## Local Docker test

```sh
docker build -t kisapu-vm .
docker run --rm -p 10000:10000 -e PORT=10000 -v "$PWD/data:/var/data" kisapu-vm
```

Open `http://localhost:10000` and check `http://localhost:10000/api/health`.


### Playwright Chromium

The Docker image installs the Chromium revision matched to the project's Playwright package with `npx playwright install --with-deps chromium`. Browser binaries are stored in `/ms-playwright` and shared with the unprivileged `node` runtime user. The server also checks `chromium.executablePath()` as a fallback when no explicit executable path is configured.

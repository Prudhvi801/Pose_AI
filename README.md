# PoseAI

PoseAI is a React app with an Express API and a private Python/MediaPipe analysis service. The existing pose comparison and physical-test evaluation algorithms are kept in `vision_service.py` and `eval_script.py`.

## Project layout

```text
client/                         React frontend
server/index.js                 Node API, account auth, and temporary download proxy
server/models/                  MongoDB user and assessment schemas
server/scripts/                 One-time SQLite account migration
vision_service.py               Python pose and video analysis API
eval_script.py                  Physical-test evaluation logic
static/images/                  Yoga reference images served by the API
static/ideal_poses/             Pose landmark arrays used by Python
Dockerfile.api                  Independently deployed Node API
Dockerfile.vision               Independently deployed Python service
render.yaml                     Free-tier frontend, API, and Python service blueprint
docker-compose.yml              Local development services
```

## Free deployment

The included `render.yaml` deploys three separate Render services: a static React frontend, a Node API, and the Python analysis service. MongoDB is hosted separately on MongoDB Atlas. The app is designed for a small demo; free services can sleep when idle and have limited CPU and memory. Video analysis may be slow or exceed free compute limits for large or long recordings. The Python service runs one heavy analysis at a time to preserve memory and keep health checks responsive; simultaneous analysis requests receive a retryable busy response.

1. Create an Atlas M0 cluster and database user. Copy its connection string for `MONGO_URI`.
2. Push this repository to a Git provider and create a Render Blueprint from it. Render reads `render.yaml` and builds the three services.
3. When prompted, enter the Atlas connection string for `MONGO_URI`.
4. Enter one long random value for `VISION_SERVICE_TOKEN` in both the API and vision service prompts. They must match. Render generates `SECRET_KEY` for the API.
5. Wait for the services to deploy. The blueprint sets the frontend API URL and allowed frontend origin to the service names in `render.yaml`. If you rename a service or add a custom domain, update `VITE_API_BASE_URL` on the frontend and `CLIENT_ORIGINS` on the API to the exact deployed URLs, then redeploy.

The frontend and API use a bearer token so they can run on separate origins without cross-site session cookies. Set `CLIENT_ORIGINS` to the exact frontend origin, including `https://`, with no trailing slash. Keep the Python service URL and service token private to the backend configuration.

The video service keeps each evaluated file in temporary storage for 15 minutes. The API proxies a download only to the account that submitted the evaluation. After a successful download, sign out, or expiry, the Python service deletes the file. A service restart also clears temporary videos. MongoDB stores assessment text and a temporary video identifier, never the video itself.

## Run locally

Use Node.js 22.12 or newer and Python 3.11. Copy `.env.example` to `.env`, replace `SECRET_KEY` with at least 32 random characters, and make sure the `VISION_SERVICE_TOKEN` value matches the local default used by both services.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
npm install
```

Start MongoDB locally or use a MongoDB Atlas connection string in `.env`, then run:

```powershell
npm run dev
```

The Vite frontend runs at `http://localhost:5173`, Node API at port 3000, and Python service at port 5001. Vite proxies API requests locally. Browser camera access requires localhost or HTTPS.

## Migrate existing SQLite accounts

Existing SQLite account rows remain in `users.db`. To copy usernames and bcrypt password hashes into the configured MongoDB database, run:

```powershell
npm run migrate:users
```

The migration can be rerun and does not remove the SQLite database. Back up `users.db` until you confirm that migrated users can sign in.

## Local Docker Compose

Create a local `.env`, set `MONGO_URI` and a private `SECRET_KEY`, then run:

```powershell
docker compose up --build
```

Compose is for local use and retains the one-origin app setup. For separate public deployments, use `render.yaml` so the frontend and backend services get independent URLs.

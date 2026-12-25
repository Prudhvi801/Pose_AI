# PoseAI

PoseAI is a movement practice app for live yoga pose feedback and recorded physical-test review. It uses a React frontend, a Node.js/Express API, MongoDB for accounts and assessment summaries, and a Python service for MediaPipe and OpenCV analysis.

## Features

- Live camera pose comparison with a match score and alignment feedback
- Yoga reference poses and browser camera preview
- Physical-test recording or video upload for squats, push-ups, vertical jumps, and hexagon agility
- Download of an evaluated video while its temporary copy is available
- User accounts and saved assessment results
- Separate frontend, API, and Python service deployments

## Architecture

```text
Browser
  └── React frontend (Vite)
        └── HTTPS API requests with a signed bearer token
              └── Node.js / Express API
                    ├── MongoDB Atlas: users, sessions, assessment summaries
                    └── Python / Flask vision service
                          ├── MediaPipe pose comparison
                          └── OpenCV physical-video evaluation
```

The browser talks to the Node API. The Node API proxies analysis requests to the Python service, which is protected by a service token. The frontend and API can be deployed at separate URLs.

## Project structure

```text
client/                         React app and Vite configuration
server/index.js                 Express API, authentication, and video download proxy
server/models/                  Mongoose user and assessment models
server/scripts/                 Optional SQLite account migration
vision_service.py               Python pose and video analysis service
eval_script.py                  Physical-test evaluation logic
static/images/                  Yoga reference images served by the API
static/ideal_poses/             Pose landmark data used by the vision service
Dockerfile.api                  Node API container
Dockerfile.vision               Python analysis container
Dockerfile.web                  Combined local web container
docker-compose.yml              Local MongoDB, API, and vision services
render.yaml                     Render free-tier deployment blueprint
```

## Run locally

### Requirements

- Node.js 22.12 or newer
- Python 3.11
- MongoDB, running locally or hosted by MongoDB Atlas

### Install and configure

From the project root, create a local environment file:

```powershell
Copy-Item .env.example .env
```

Edit .env and set MONGO_URI to your MongoDB connection string. Replace SECRET_KEY with a random value of at least 32 characters. Keep .env private and out of Git.

Install the Python and Node dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
npm install
```

Start all three development processes:

```powershell
npm run dev
```

The frontend is at http://localhost:5173, the API at http://localhost:3000, and the vision service at http://localhost:5001. Vite proxies local API and image requests to Express. Camera access works on localhost or an HTTPS site.

To start only MongoDB in Docker for local development, use:

```powershell
docker compose up -d mongo
```

To run the whole local stack with Docker Compose instead:

```powershell
docker compose up --build
```

## Environment variables

| Variable | Used by | Purpose |
| --- | --- | --- |
| MONGO_URI | API | MongoDB connection string |
| SECRET_KEY | API | Signs login tokens; use at least 32 random characters |
| VISION_SERVICE_URL | API | Base URL for the Python service |
| VISION_SERVICE_TOKEN | API and vision service | Shared secret protecting internal analysis routes |
| CLIENT_ORIGINS | API | Comma-separated, exact frontend origins allowed by CORS |
| VITE_API_BASE_URL | Frontend build | Public base URL of the Node API; blank for local Vite proxying |
| PORT | API / Render | HTTP port provided by the host |
| VIDEO_TTL_SECONDS | Vision service | Temporary evaluated-video lifetime; defaults to 900 seconds |

For separate deployments, CLIENT_ORIGINS must match the frontend origin exactly, including https:// and without a trailing slash. Keep VISION_SERVICE_TOKEN secret and set the same value on both backend services.

## Deploy for free with Render and MongoDB Atlas

The repository includes a Render Blueprint that defines three deployments:

1. Static React frontend
2. Node.js API
3. Python analysis service

MongoDB runs separately on an Atlas free M0 cluster.

1. Create an Atlas M0 cluster and database user. Copy the cluster URI for MONGO_URI.
2. Push the repository to GitHub.
3. In Render, choose **New → Blueprint**, connect the repository, select the branch, and deploy the root render.yaml file.
4. Enter the Atlas URI for MONGO_URI when prompted.
5. Enter one long random VISION_SERVICE_TOKEN value for both the API and Python service. They must match. Render generates the API SECRET_KEY.
6. In Atlas **Network Access**, allow the Node API’s outbound IP ranges. In Render, these are listed on the API service under **Connect → Outbound**.
7. Confirm that the service URLs match VITE_API_BASE_URL, CLIENT_ORIGINS, and VISION_SERVICE_URL in the Blueprint. Update those values if you renamed a service or added a custom domain, then redeploy.
8. Check the API health endpoint at https://<api-url>/api/health. A healthy response reports "status":"ok", "database":true, and "vision":"ok".

Free services can sleep while idle, have limited CPU and memory, and may take time to wake. The Python service handles one heavy analysis at a time to limit memory use and keep health checks responsive. Simultaneous analysis requests can receive a retryable busy response. Long or high-resolution videos may exceed free compute limits. Review the current [Render free-tier limits](https://render.com/docs/free).

## Temporary evaluated videos

The Python service writes an evaluated video to temporary storage. The API only allows the account that submitted the test to download it. A successful download triggers deletion; signing out requests deletion as well, with a 15-minute expiry cleanup as backup. A service restart also removes temporary files.

MongoDB stores the result text and a temporary video identifier, not the video file. The download may expire if the service restarts or the 15-minute window passes.

## Existing SQLite accounts

If you have a local users.db from an older version and want to preserve those accounts, migrate them into MongoDB before deploying:

1. Set MONGO_URI in your local .env to the target MongoDB database.
2. Make sure the local Python environment and Node dependencies are installed.
3. Run:

```powershell
npm run migrate:users
```

The migration copies usernames and bcrypt password hashes and can be rerun safely. It does not delete the local SQLite file. Keep that file out of Git and back it up until sign-in is confirmed.

## Health checks and troubleshooting

- Vision service: https://<vision-url>/health
- API process: https://<api-url>/api/health/live
- API, database, and vision status: https://<api-url>/api/health

If Render reports a health-check timeout, inspect the service **Logs** and **Metrics** pages for CPU or memory pressure. For 401 responses from the Python service, confirm both VISION_SERVICE_TOKEN values match. For CORS errors, set CLIENT_ORIGINS to the exact frontend URL.

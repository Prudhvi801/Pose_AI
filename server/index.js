require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const axios = require('axios');
const FormData = require('form-data');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const User = require('./models/User');
const Assessment = require('./models/Assessment');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const MONGO_URI = process.env.MONGO_URI;
const SECRET_KEY = process.env.SECRET_KEY;
const VISION_URL = (process.env.VISION_SERVICE_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');
const VISION_SERVICE_TOKEN = process.env.VISION_SERVICE_TOKEN || (process.env.NODE_ENV === 'production' ? '' : 'local-development-vision-token-1234');
const CLIENT_ORIGINS = new Set((process.env.CLIENT_ORIGINS || 'http://localhost:5173').split(',').map(value => value.trim()).filter(Boolean));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const STATIC_ROOT = path.join(PROJECT_ROOT, 'static');
const CLIENT_DIST = path.join(PROJECT_ROOT, 'client', 'dist');
const TESTS = new Set(['squats', 'pushups', 'jumps', 'hexagon']);
const POSES = [
  { key: 'tree', name: 'Tree Pose', image: '/media/images/tree.png' },
  { key: 'ardhachandrasana', name: 'Ardha Chandrasana', image: '/media/images/ardhachandrasana.png' },
  { key: 'baddhakonasana', name: 'Baddha Konasana', image: '/media/images/baddhakonasana.png' },
  { key: 'triangle', name: 'Triangle Pose', image: '/media/images/triangle.png' },
  { key: 'utkatasana', name: 'Utkata Konasana', image: '/media/images/utkatasana.png' },
  { key: 'veerabhadrasana', name: 'Veerabhadrasana', image: '/media/images/veerabhadrasana.png' },
];

const upload = multer({
  dest: path.join(os.tmpdir(), 'poseai-uploads'),
  limits: { fileSize: 200 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, done) => {
    if (file.mimetype && file.mimetype.startsWith('video/')) return done(null, true);
    done(new Error('Upload a supported video file.'));
  },
});
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });

app.disable('x-powered-by');
app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false);
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && !CLIENT_ORIGINS.has(origin)) return res.status(403).json({ message: 'This frontend origin is not allowed.' });
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(express.json({ limit: '32kb' }));

function requireAuth(req, res, next) {
  const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
  const token = match?.[1];
  if (!token || !SECRET_KEY) return res.status(401).json({ message: 'Please sign in to continue.' });
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  const expected = crypto.createHmac('sha256', SECRET_KEY).update(payload).digest();
  let actual;
  try { actual = Buffer.from(signature, 'base64url'); } catch { return res.status(401).json({ message: 'Your session has expired. Please sign in again.' }); }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
  try {
    const sessionUser = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!sessionUser.sub || !sessionUser.username || sessionUser.exp < Date.now()) throw new Error('expired');
    req.authUser = { id: sessionUser.sub, username: sessionUser.username };
    next();
  } catch { res.status(401).json({ message: 'Your session has expired. Please sign in again.' }); }
}

function cleanUsername(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function issueSession(user) {
  const sessionUser = { id: user.id, username: user.username };
  const payload = Buffer.from(JSON.stringify({ sub: user.id, username: user.username, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })).toString('base64url');
  const signature = crypto.createHmac('sha256', SECRET_KEY).update(payload).digest('base64url');
  return { user: sessionUser, token: `${payload}.${signature}` };
}

function visionHeaders() { return { 'X-Service-Token': VISION_SERVICE_TOKEN }; }

app.get('/api/health', async (_req, res) => {
  try {
    await axios.get(`${VISION_URL}/health`, { timeout: 2500 });
    res.json({ status: 'ok', database: mongoose.connection.readyState === 1, vision: 'ok' });
  } catch {
    res.status(503).json({ status: 'degraded', database: mongoose.connection.readyState === 1, vision: 'unavailable' });
  }
});
app.get('/api/health/live', (_req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/signup', authLimiter, async (req, res, next) => {
  try {
    const username = cleanUsername(req.body?.username);
    const password = req.body?.password;
    if (username.length < 3 || username.length > 40 || !/^[\p{L}\p{N}_.-]+$/u.test(username)) {
      return res.status(400).json({ message: 'Username must be 3–40 characters and use letters, numbers, dots, dashes, or underscores.' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: 'Password must be at least 8 characters.' });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ username, passwordHash });
    res.status(201).json(issueSession(user));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'That username is already registered.' });
    next(error);
  }
});

app.post('/api/auth/login', authLimiter, async (req, res, next) => {
  try {
    const username = cleanUsername(req.body?.username);
    const password = req.body?.password;
    if (!username || typeof password !== 'string') return res.status(400).json({ message: 'Enter your username and password.' });
    const user = await User.findOne({ username }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'Username or password is incorrect.' });
    }
    res.json(issueSession(user));
  } catch (error) { next(error); }
});

app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: req.authUser }));
app.post('/api/auth/logout', requireAuth, async (req, res, next) => {
  try {
    const assessments = await Assessment.find({ user: req.authUser.id, videoId: { $ne: null } }).select('_id videoId');
    await Promise.all(assessments.map(async assessment => {
      try {
        await axios.delete(`${VISION_URL}/videos/${encodeURIComponent(assessment.videoId)}`, { headers: visionHeaders(), timeout: 5000 });
      } catch {}
      await Assessment.updateOne({ _id: assessment._id }, { $set: { videoId: null } });
    }));
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get('/api/poses', requireAuth, (_req, res) => res.json({ poses: POSES }));
app.post('/api/pose/:pose/compare', requireAuth, imageUpload.single('frame'), async (req, res, next) => {
  try {
    if (!POSES.some(pose => pose.key === req.params.pose)) return res.status(404).json({ message: 'Pose not found.' });
    if (!req.file) return res.status(400).json({ message: 'No camera frame received.' });
    const form = new FormData();
    form.append('frame', req.file.buffer, { filename: 'frame.jpg', contentType: req.file.mimetype || 'image/jpeg' });
    const response = await axios.post(`${VISION_URL}/compare_pose/${encodeURIComponent(req.params.pose)}`, form, {
      headers: { ...form.getHeaders(), ...visionHeaders() }, maxBodyLength: 6 * 1024 * 1024, timeout: 15000,
    });
    res.json(response.data);
  } catch (error) { next(error); }
});

app.post('/api/physical/:testType', requireAuth, upload.single('video'), async (req, res, next) => {
  const tempPath = req.file?.path;
  try {
    const testType = String(req.params.testType || '').toLowerCase();
    if (!TESTS.has(testType)) return res.status(404).json({ message: 'Unknown physical test.' });
    if (!req.file) return res.status(400).json({ message: 'Choose a video to analyze.' });
    const form = new FormData();
    form.append('video', fs.createReadStream(req.file.path), {
      filename: req.file.originalname || `attempt.${req.file.mimetype.split('/')[1] || 'mp4'}`,
      contentType: req.file.mimetype,
    });
    const response = await axios.post(`${VISION_URL}/evaluate/${testType}`, form, {
      headers: { ...form.getHeaders(), ...visionHeaders() }, maxBodyLength: Infinity, timeout: 900000,
    });
    const assessment = await Assessment.create({
      user: req.authUser.id,
      testType,
      result: response.data.result,
      videoId: response.data.videoId,
    });
    res.status(201).json({ assessment: {
      id: assessment.id,
      testType: assessment.testType,
      result: assessment.result,
      videoAvailable: Boolean(assessment.videoId),
      downloadUrl: assessment.videoId ? `/api/assessments/${assessment.id}/video` : null,
      createdAt: assessment.createdAt,
    } });
  } catch (error) { next(error); }
  finally { if (tempPath) fs.promises.unlink(tempPath).catch(() => {}); }
});

app.get('/api/assessments/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Assessment not found.' });
    const assessment = await Assessment.findOne({ _id: req.params.id, user: req.authUser.id });
    if (!assessment) return res.status(404).json({ message: 'Assessment not found.' });
    res.json({ assessment: {
      id: assessment.id,
      testType: assessment.testType,
      result: assessment.result,
      videoAvailable: Boolean(assessment.videoId),
      downloadUrl: assessment.videoId ? `/api/assessments/${assessment.id}/video` : null,
      createdAt: assessment.createdAt,
    } });
  } catch (error) { next(error); }
});

app.get('/api/assessments/:id/video', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Video not found.' });
    const assessment = await Assessment.findOne({ _id: req.params.id, user: req.authUser.id });
    if (!assessment?.videoId) return res.status(410).json({ message: 'This temporary video has expired or was already downloaded.' });
    const response = await axios.get(`${VISION_URL}/download/${encodeURIComponent(assessment.videoId)}`, {
      headers: visionHeaders(), responseType: 'stream', timeout: 900000,
    });
    res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="poseai-${assessment.testType}.mp4"`);
    res.setHeader('Cache-Control', 'no-store');
    res.on('finish', () => {
      if (res.statusCode < 400) Assessment.updateOne({ _id: assessment._id, videoId: assessment.videoId }, { $set: { videoId: null } }).catch(() => {});
    });
    response.data.on('error', error => { if (!res.headersSent) next(error); else res.destroy(error); });
    response.data.pipe(res);
  } catch (error) {
    if (error.response?.status === 404 || error.response?.status === 410) {
      await Assessment.updateOne({ _id: req.params.id, user: req.authUser.id }, { $set: { videoId: null } });
      return res.status(410).json({ message: 'This temporary video has expired or was already downloaded.' });
    }
    next(error);
  }
});

app.use('/media/images', express.static(path.join(STATIC_ROOT, 'images'), { fallthrough: false, maxAge: '1d' }));

if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'Video exceeds the 200 MB upload limit.' });
  }
  const status = error.response?.status || error.status || 500;
  const message = error.response?.data?.message || error.message || 'Request failed.';
  if (status >= 500) console.error(error.stack || error.message);
  res.status(status).json({ message: status >= 500 ? 'The analysis service is unavailable. Please try again.' : message });
});

async function start() {
  if (!MONGO_URI) throw new Error('MONGO_URI is required. Copy .env.example and set your MongoDB connection string.');
  if (!SECRET_KEY || SECRET_KEY.length < 32) throw new Error('SECRET_KEY must contain at least 32 characters.');
  if (process.env.NODE_ENV === 'production' && VISION_SERVICE_TOKEN.length < 32) throw new Error('VISION_SERVICE_TOKEN must contain at least 32 characters in production.');
  await fs.promises.mkdir(path.join(os.tmpdir(), 'poseai-uploads'), { recursive: true });
  await mongoose.connect(MONGO_URI);
  app.listen(PORT, () => console.log(`PoseAI API listening on port ${PORT}`));
}

if (require.main === module) start().catch(error => { console.error(error.message); process.exit(1); });
module.exports = app;

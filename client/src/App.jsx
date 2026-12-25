import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Activity, ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, Dumbbell, Eye, EyeOff, LogOut, Menu, Play, Sparkles, Timer, Upload, Video, X, Zap } from 'lucide-react';
import { api, apiUrl, downloadFile, jsonBody, setSessionToken } from './api.js';

const tests = [
  { key: 'jumps', name: 'Vertical jump', category: 'Explosive power', icon: Zap, description: 'Review jump movement and record your best of three wall-reach attempts.', instructions: 'Measure standing reach and jump touch beside a wall. Record three attempts and keep the best. Video alone cannot provide calibrated centimetres.' },
  { key: 'squats', name: 'Squat endurance', category: 'Lower body', icon: Activity, description: 'Count complete squat repetitions in a 60-second attempt.', instructions: 'Start standing, reach about 90° knee bend, then return fully upright. Only complete repetitions count.' },
  { key: 'pushups', name: 'Push-up endurance', category: 'Upper body', icon: Dumbbell, description: 'Count full repetitions while checking elbow range and body alignment.', instructions: 'Use a side view. Lower until the elbow is near 90°, keep shoulders, hips and ankles in line, and press to full extension.' },
  { key: 'hexagon', name: 'Hexagon agility', category: 'Change of direction', icon: CircleHelp, description: 'Record your course attempt and review the movement with a manual time.', instructions: 'Tape a 60.5 cm-per-side hexagon on the floor. Use a fixed view that shows the course, time three circuits, and log faults manually.' },
];

function useAuth() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    if (!sessionStorage.getItem('poseai.session-token')) { setChecking(false); return; }
    api('/auth/me').then(data => setUser(current => current || data.user)).catch(error => {
      if (error.status === 401) setSessionToken(null);
    }).finally(() => setChecking(false));
  }, []);
  return { user, setUser, checking };
}

export function App() {
  const auth = useAuth();
  return <BrowserRouter><Routes>
    <Route path="/login" element={auth.user ? <Navigate to="/dashboard" replace /> : <AuthPage mode="login" setUser={auth.setUser} />} />
    <Route path="/signup" element={auth.user ? <Navigate to="/dashboard" replace /> : <AuthPage mode="signup" setUser={auth.setUser} />} />
    <Route element={auth.checking ? <LoadingScreen /> : auth.user ? <AppShell user={auth.user} clearUser={() => auth.setUser(null)} /> : <Navigate to="/login" replace />}>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="dashboard" element={<Dashboard user={auth.user} />} />
      <Route path="physical" element={<Physical />} />
      <Route path="physical_test/:testType" element={<PhysicalTest />} />
      <Route path="result/:id" element={<ResultPage />} />
      <Route path="yoga" element={<YogaSelect />} />
      <Route path="pose/:poseName" element={<YogaPractice />} />
    </Route>
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </Routes></BrowserRouter>;
}

function LoadingScreen() {
  return <main className="loading-page"><div className="spinner" /><span>Opening your practice space…</span></main>;
}

function AppShell({ user, clearUser }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); }
    finally { setSessionToken(null); clearUser(); navigate('/login'); }
  }
  return <div className="app-frame">
    <header className="topbar">
      <Link to="/dashboard" className="brand"><span className="brand-mark"><Activity size={20} /></span><span>PoseAI</span></Link>
      <button className="mobile-menu icon-button" onClick={() => setMobileOpen(!mobileOpen)} aria-label="Toggle navigation">{mobileOpen ? <X /> : <Menu />}</button>
      <nav className={`main-nav ${mobileOpen ? 'open' : ''}`}>
        <Link to="/dashboard" onClick={() => setMobileOpen(false)}>Overview</Link>
        <Link to="/physical" onClick={() => setMobileOpen(false)}>Physical tests</Link>
        <Link to="/yoga" onClick={() => setMobileOpen(false)}>Yoga practice</Link>
        <span className="nav-divider" />
        <span className="user-name">{user.username}</span>
        <button className="nav-logout" onClick={logout}><LogOut size={16} /> Sign out</button>
      </nav>
    </header>
    <Outlet />
    <footer className="site-footer"><span>PoseAI</span><span>Movement feedback for your practice</span></footer>
  </div>;
}

function AuthPage({ mode, setUser }) {
  const isSignup = mode === 'signup';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const data = await api(`/auth/${mode}`, { method: 'POST', body: jsonBody({ username, password }) });
      setSessionToken(data.token);
      setUser(data.user); navigate('/dashboard');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className="auth-page">
    <section className="auth-card">
      <aside className="auth-visual">
        <div className="auth-orbit orbit-one" /><div className="auth-orbit orbit-two" />
        <div className="auth-visual-content"><div className="auth-symbol"><Activity size={34} /></div><p className="eyebrow light">A steadier way to train</p><h2>Move with<br />more awareness.</h2><p className="auth-intro">Practice yoga with live cues and review movement tests with video analysis.</p><div className="auth-proof"><span><Check size={15} /> Live pose feedback</span><span><Check size={15} /> Private account session</span></div></div>
        <span className="visual-caption">POSEAI · MOVEMENT PRACTICE</span>
      </aside>
      <section className="auth-form-side">
        <Link to="/login" className="brand auth-brand"><span className="brand-mark"><Activity size={20} /></span><span>PoseAI</span></Link>
        <div className="auth-form-heading"><p className="eyebrow">YOUR PRACTICE, YOUR PACE</p><h1>{isSignup ? 'Create your account' : 'Welcome back'}</h1><p>{isSignup ? 'Set up your account to begin.' : 'Sign in to pick up where you left off.'}</p></div>
        <form onSubmit={submit} className="form-stack">
          <label className="field-label" htmlFor="username">Username<input id="username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} minLength={3} maxLength={40} required placeholder="Your username" /></label>
          <label className="field-label" htmlFor="password">Password<div className="password-input"><input id="password" type={showPassword ? 'text' : 'password'} autoComplete={isSignup ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} minLength={isSignup ? 8 : undefined} required placeholder={isSignup ? 'At least 8 characters' : 'Your password'} /><button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button disabled={busy} className="button button-primary auth-submit">{busy ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></button>
        </form>
        <p className="auth-switch">{isSignup ? 'Already have an account?' : 'New to PoseAI?'} <Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign in' : 'Create an account'}</Link></p>
      </section>
    </section>
  </main>;
}

function PageIntro({ eyebrow, title, text, action }) {
  return <div className="page-intro"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="intro-copy">{text}</p></div>{action}</div>;
}

function Dashboard({ user }) {
  return <main className="page-shell">
    <section className="welcome-banner"><div><p className="eyebrow light">YOUR MOVEMENT SPACE</p><h1>Good to see you, {user.username}.</h1><p>Choose what you’d like to work on today.</p><div className="welcome-actions"><Link className="button button-white" to="/physical">Explore physical tests <ArrowRight size={16} /></Link><Link className="button button-glass" to="/yoga">Practice yoga</Link></div></div><div className="welcome-art"><span className="art-ring ring-a" /><span className="art-ring ring-b" /><Activity size={72} strokeWidth={1.1} /></div></section>
    <section className="dashboard-section"><div className="section-heading"><div><p className="eyebrow">CHOOSE A PRACTICE</p><h2>Two ways to check in</h2></div><span className="subtle-label">Camera guided</span></div><div className="feature-grid">
      <FeatureCard icon={Dumbbell} tone="mint" title="Physical assessments" copy="Count complete repetitions and review movement clips for squat, push-up, jump and agility tests." to="/physical" link="Choose a test" />
      <FeatureCard icon={Activity} tone="peach" title="Yoga alignment" copy="Match your pose against a reference, see a steady score, and get focused alignment cues." to="/yoga" link="Choose a pose" />
    </div></section>
    <section className="note-strip"><span className="note-icon"><CircleHelp size={18} /></span><p>For more useful feedback, set your camera at about hip height, use even lighting, and keep the joints used by the exercise in view.</p></section>
  </main>;
}

function FeatureCard({ icon: Icon, tone, title, copy, to, link }) {
  return <Link to={to} className="feature-card"><div className={`feature-icon ${tone}`}><Icon size={22} /></div><div className="feature-content"><h3>{title}</h3><p>{copy}</p><span className="card-link">{link}<ChevronRight size={16} /></span></div></Link>;
}

function Physical() {
  return <main className="page-shell"><PageIntro eyebrow="PHYSICAL ASSESSMENT" title="Pick your test" text="Record an attempt or upload a clip. Squat and push-up tests count complete reps during a 60-second attempt." />
    <div className="test-grid">{tests.map((test, index) => <Link key={test.key} to={`/physical_test/${test.key}`} className="test-card"><div className={`test-card-top palette-${index}`}><span className="test-icon"><test.icon size={23} /></span><span className="test-category">{test.category}</span></div><div className="test-card-body"><h2>{test.name}</h2><p>{test.description}</p><span className="card-link">Open test <ArrowRight size={16} /></span></div></Link>)}</div>
    <div className="note-strip"><span className="note-icon"><CircleHelp size={18} /></span><p>Use these results to track your own practice. Camera-based estimates are not medical or laboratory measurements.</p></div>
  </main>;
}

function PhysicalTest() {
  const { testType } = useParams();
  const test = tests.find(item => item.key === testType);
  const [file, setFile] = useState(null);
  const [stream, setStream] = useState(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const videoRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => () => {
    stream?.getTracks().forEach(track => track.stop());
    if (timerRef.current) clearTimeout(timerRef.current);
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
  }, [stream, previewUrl]);

  async function enableCamera() {
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access needs localhost or an HTTPS page.');
      if (stream) stream.getTracks().forEach(track => track.stop());
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(''); setFile(null);
      const nextStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      setStream(nextStream);
      if (videoRef.current) { videoRef.current.srcObject = nextStream; await videoRef.current.play(); }
    } catch (err) { setError(err.message || 'Camera access was denied. Check the browser permission and try again.'); }
  }

  function startRecording() {
    if (!stream) return;
    if (!window.MediaRecorder) { setError('This browser does not support camera recording. Upload a video file instead.'); return; }
    const mimeType = ['video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorderRef.current = recorder; chunksRef.current = [];
    recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' });
      const nextUrl = URL.createObjectURL(blob);
      setFile(new File([blob], `recording.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`, { type: blob.type }));
      setPreviewUrl(nextUrl);
      if (videoRef.current) { videoRef.current.srcObject = null; videoRef.current.src = nextUrl; }
      setRecording(false);
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    };
    recorder.start(); setRecording(true); setStatus('Recording — maximum 60 seconds.');
    timerRef.current = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 60000);
  }

  function stopRecording() {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  async function analyze() {
    if (!file) { setError('Choose or record a video first.'); return; }
    setBusy(true); setError(''); setStatus('Uploading and analyzing your video. This may take a few minutes.');
    try {
      const body = new FormData(); body.append('video', file, file.name);
      const data = await api(`/physical/${testType}`, { method: 'POST', body });
      navigate(`/result/${data.assessment.id}`, { state: { assessment: data.assessment } });
    } catch (err) { setError(err.message); setStatus(''); }
    finally { setBusy(false); }
  }

  if (!test) return <main className="page-shell"><Notice title="Test not found" text="Return to the assessment list and choose one of the available tests." action={<Link to="/physical" className="button button-primary">Back to tests</Link>} /></main>;
  return <main className="page-shell"><Link to="/physical" className="back-link"><ArrowLeft size={16} /> All tests</Link><PageIntro eyebrow="ASSESSMENT SETUP" title={test.name} text={test.description} />
    <section className="instruction-panel"><div className="instruction-icon"><CircleHelp size={20} /></div><div><strong>Before you record</strong><p>{test.instructions}</p></div></section>
    <div className="capture-grid">
      <section className="capture-card"><div className="capture-heading"><span className="capture-icon blue"><Upload size={19} /></span><div><h2>Upload a video</h2><p>MP4 or WebM · up to 200 MB</p></div></div><label className="dropzone"><input type="file" accept="video/*" onChange={event => { const selected = event.target.files?.[0]; if (selected) { stream?.getTracks().forEach(track => track.stop()); setStream(null); if (videoRef.current) videoRef.current.srcObject = null; if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl); setFile(selected); setPreviewUrl(URL.createObjectURL(selected)); setError(''); } }} /><Upload size={24} /><strong>{file?.name || 'Choose a video file'}</strong><span>Pick a recording from your device</span></label></section>
      <section className="capture-card"><div className="capture-heading"><span className="capture-icon rose"><Video size={19} /></span><div><h2>Record with camera</h2><p>Record directly in your browser</p></div></div><div className="capture-preview"><video ref={videoRef} src={previewUrl || undefined} className={stream || previewUrl ? '' : 'is-hidden'} autoPlay={Boolean(stream)} muted={Boolean(stream)} playsInline controls={Boolean(previewUrl)} /><div className={`preview-placeholder ${stream || previewUrl ? 'is-hidden' : ''}`}><Video size={31} /><span>Camera preview</span></div>{recording && <span className="recording-pill"><i /> Recording</span>}</div><div className="button-row"><button className="button button-secondary" onClick={enableCamera} disabled={Boolean(stream) || recording}>Enable camera</button>{recording ? <button className="button button-danger" onClick={stopRecording}>Stop recording</button> : <button className="button button-primary" onClick={startRecording} disabled={!stream}>Record</button>}</div></section>
    </div>
    {file && <div className="selected-file"><Check size={17} /><span>Ready: <strong>{file.name}</strong></span><button onClick={() => { setFile(null); if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl); setPreviewUrl(''); }}>Remove</button></div>}
    {error && <p className="form-error page-error" role="alert">{error}</p>}
    {status && <p className="processing-note"><span className={busy ? 'spinner tiny' : 'status-dot'} />{status}</p>}
    <div className="submit-row"><button className="button button-primary button-large" onClick={analyze} disabled={busy || !file}>{busy ? 'Analyzing…' : 'Analyze attempt'} <ArrowRight size={17} /></button><span>Analysis runs on your submitted recording.</span></div>
  </main>;
}

function ResultPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [assessment, setAssessment] = useState(location.state?.assessment || null);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    if (assessment) return;
    api(`/assessments/${id}`).then(data => setAssessment(data.assessment)).catch(err => setError(err.message));
  }, [assessment, id]);
  if (error) return <main className="page-shell"><Notice title="Result unavailable" text={error} action={<Link to="/physical" className="button button-primary">Choose another test</Link>} /></main>;
  if (!assessment) return <LoadingScreen />;
  const test = tests.find(item => item.key === assessment.testType);
  async function download() {
    if (!assessment.downloadUrl || downloading) return;
    setDownloading(true); setDownloadError('');
    try {
      await downloadFile(assessment.downloadUrl, `poseai-${assessment.testType}-evaluation.mp4`);
      setAssessment(current => ({ ...current, videoAvailable: false, downloadUrl: null }));
    } catch (err) { setDownloadError(err.message); }
    finally { setDownloading(false); }
  }
  return <main className="page-shell"><Link to="/physical" className="back-link"><ArrowLeft size={16} /> Physical tests</Link><PageIntro eyebrow="YOUR VIDEO REVIEW" title="Assessment complete" text={`Here is the ${test?.name || 'movement'} analysis from your recording.`} />
    <section className="result-card"><div className="result-video"><div className="video-missing">Your evaluated video is ready as a temporary download.</div></div><div className="result-summary"><span className="result-check"><Check size={20} /></span><div><p className="eyebrow">PERFORMANCE NOTES</p><h2>{test?.name || 'Assessment'}</h2><p className="result-text">{assessment.result}</p></div></div>{downloadError && <p className="form-error page-error" role="alert">{downloadError}</p>}<p className="processing-note">The video expires after 15 minutes. Signing out also requests deletion.</p><div className="result-actions"><button className="button button-secondary" onClick={download} disabled={!assessment.videoAvailable || downloading}>{downloading ? 'Preparing download…' : assessment.videoAvailable ? <><Upload size={16} /> Download video</> : 'Video no longer available'}</button><button className="button button-primary" onClick={() => navigate('/physical')}>Take another test <ArrowRight size={16} /></button></div></section>
  </main>;
}

function YogaSelect() {
  const [poses, setPoses] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { api('/poses').then(data => setPoses(data.poses)).catch(err => setError(err.message)); }, []);
  return <main className="page-shell"><PageIntro eyebrow="YOGA PRACTICE" title="Choose a pose" text="Stand where your full body is visible. PoseAI compares visible landmarks with each reference and offers a focused alignment cue." />
    {error && <p className="form-error page-error">{error}</p>}<div className="pose-grid">{poses.map(pose => <Link key={pose.key} className="pose-card" to={`/pose/${pose.key}`}><div className="pose-card-image"><img src={apiUrl(pose.image)} alt={pose.name} loading="lazy" /></div><div className="pose-card-copy"><div><h2>{pose.name}</h2><p>Live alignment and match feedback</p></div><span className="round-arrow"><ArrowRight size={17} /></span></div></Link>)}</div>
  </main>;
}

function YogaPractice() {
  const { poseName } = useParams();
  const [poses, setPoses] = useState([]);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('Start the camera or choose a video to begin.');
  const [score, setScore] = useState(null);
  const [best, setBest] = useState(0);
  const [active, setActive] = useState(false);
  const [sourceFile, setSourceFile] = useState(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const runningRef = useRef(false);
  const objectUrlRef = useRef(null);
  const fileModeRef = useRef(false);
  const pendingFeedback = useRef({ value: '', count: 0 });
  const pose = poses.find(item => item.key === poseName);

  useEffect(() => { api('/poses').then(data => setPoses(data.poses)).catch(err => setError(err.message)); }, []);
  const stop = useCallback(() => {
    runningRef.current = false; setActive(false);
    streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null;
    if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; }
    setFeedback('Session stopped.');
  }, []);
  useEffect(() => () => {
    runningRef.current = false;
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
  }, []);

  async function startCamera() {
    setError('');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      fileModeRef.current = false;
      streamRef.current = media;
      videoRef.current.srcObject = media;
      await videoRef.current.play();
      setActive(true); runningRef.current = true; setFeedback('Camera ready. Move into view.');
      processFrames();
    } catch (err) { setError(err.message || 'Camera access was denied. Check browser permissions and try again.'); }
  }

  async function processFrames() {
    while (runningRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (fileModeRef.current && video?.ended) {
        runningRef.current = false; setActive(false); setFeedback('Video analysis complete. Choose another clip or start the camera.');
        break;
      }
      if (!video || video.readyState < 2 || !canvas) { await new Promise(resolve => setTimeout(resolve, 120)); continue; }
      const width = 640; const height = 480;
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d');
      context.drawImage(video, 0, 0, width, height);
      const frame = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
      if (!frame || !runningRef.current) break;
      const body = new FormData(); body.append('frame', frame, 'frame.jpg');
      try {
        const result = await api(`/pose/${poseName}/compare`, { method: 'POST', body });
        context.drawImage(video, 0, 0, width, height);
        drawSkeleton(context, result.user_keypoints, result.matches, width, height);
        setScore(previous => previous === null ? result.accuracy : Math.round(previous * 0.68 + result.accuracy * 0.32));
        setBest(previous => Math.max(previous, result.accuracy));
        if (result.feedback === pendingFeedback.current.value) pendingFeedback.current.count += 1;
        else pendingFeedback.current = { value: result.feedback, count: 1 };
        if (pendingFeedback.current.count >= 2 || result.feedback.includes('visible')) setFeedback(result.feedback);
      } catch (err) { setError(err.message); }
      await new Promise(resolve => setTimeout(resolve, 220));
    }
  }

  function drawSkeleton(context, points, matches, width, height) {
    if (!points?.length) return;
    const links = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[24,26],[25,27],[26,28],[27,29],[28,30],[29,31],[30,32],[27,31],[28,32]];
    context.lineWidth = 3; context.strokeStyle = 'rgba(255,255,255,.88)';
    links.forEach(([a, b]) => { context.beginPath(); context.moveTo(points[a][0] * width, points[a][1] * height); context.lineTo(points[b][0] * width, points[b][1] * height); context.stroke(); });
    points.forEach((point, index) => { context.fillStyle = matches?.[index] ? '#39d98a' : '#ff6b64'; context.beginPath(); context.arc(point[0] * width, point[1] * height, 4.5, 0, Math.PI * 2); context.fill(); });
  }

  async function analyzeFile(file) {
    if (!file) return;
    stop(); setError(''); setSourceFile(file); setScore(null);
    fileModeRef.current = true;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = URL.createObjectURL(file);
    const video = videoRef.current; video.srcObject = null; video.src = objectUrlRef.current;
    video.loop = false; video.muted = true;
    try {
      await video.play(); runningRef.current = true; setActive(true); setFeedback('Analyzing the selected video…'); processFrames();
    } catch (err) { setError(err.message || 'This video could not be played in the browser.'); }
  }

  if (poses.length && !pose) return <main className="page-shell"><Notice title="Pose not found" text="Choose a pose from the practice list." action={<Link to="/yoga" className="button button-primary">Choose a pose</Link>} /></main>;
  return <main className="page-shell"><Link to="/yoga" className="back-link"><ArrowLeft size={16} /> All poses</Link><PageIntro eyebrow="LIVE PRACTICE" title={pose?.name || 'Loading pose…'} text="Keep the full pose visible and make small adjustments in response to the live cue." />
    <div className="practice-layout"><aside className="reference-card"><div className="card-kicker"><span className="eyebrow">REFERENCE</span><span className="reference-tag">Pose guide</span></div><img src={pose ? apiUrl(pose.image) : undefined} alt={pose?.name || 'Reference pose'} /><div className="reference-tip"><Sparkles size={17} /><p>Place the camera far enough away to keep your head, hands and feet in frame.</p></div></aside><section className="practice-card"><div className="practice-stats"><div><span className="eyebrow">CURRENT MATCH</span><strong>{score === null ? '—' : `${score}%`}</strong></div><span className="stat-divider" /><div><span className="eyebrow">BEST THIS SESSION</span><strong className="best-score">{best ? `${best}%` : '—'}</strong></div><span className={`live-status ${active ? 'active' : ''}`}><i />{active ? 'Live' : 'Ready'}</span></div><div className="practice-view"><video ref={videoRef} className="practice-source" playsInline muted /><canvas ref={canvasRef} /><div className="feedback-pill">{feedback}</div></div><div className="practice-controls"><div><p className="eyebrow">PRACTICE INPUT</p><div className="button-row"><button className="button button-primary" onClick={startCamera} disabled={active}>Start camera</button><button className="button button-secondary" onClick={stop} disabled={!active}>Stop</button></div></div><div><p className="eyebrow">ANALYZE A RECORDING</p><label className="button button-secondary file-button"><Upload size={16} />{sourceFile ? 'Choose another video' : 'Choose video'}<input type="file" accept="video/*" onChange={event => analyzeFile(event.target.files?.[0])} /></label></div></div>{error && <p className="form-error practice-error">{error}</p>}</section></div>
  </main>;
}

function Notice({ title, text, action }) {
  return <section className="notice-card"><span className="notice-icon"><CircleHelp size={24} /></span><h2>{title}</h2><p>{text}</p>{action}</section>;
}

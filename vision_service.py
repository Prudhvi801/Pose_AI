"""Private HTTP adapter for the existing MediaPipe/OpenCV evaluation pipeline."""
import json
import hmac
import os
import shutil
import subprocess
import sys
import threading
import tempfile
import time
import uuid
from functools import wraps

import cv2
import mediapipe as mp
import numpy as np
from flask import Flask, jsonify, request, send_file

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
SERVICE_TOKEN = os.environ.get("VISION_SERVICE_TOKEN") or ("" if os.environ.get("NODE_ENV") == "production" else "local-development-vision-token-1234")
if os.environ.get("NODE_ENV") == "production" and len(SERVICE_TOKEN) < 32:
    raise RuntimeError("VISION_SERVICE_TOKEN must contain at least 32 characters in production.")
VIDEO_TTL_SECONDS = int(os.environ.get("VIDEO_TTL_SECONDS", "900"))
TEMP_ROOT = os.environ.get("POSEAI_TEMP_DIR", tempfile.gettempdir())
os.makedirs(TEMP_ROOT, exist_ok=True)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024
POSE_KEYS = {
    "tree", "ardhachandrasana", "baddhakonasana",
    "triangle", "utkatasana", "veerabhadrasana",
}
POSE_LANDMARK_GROUPS = {
    "arms": (11, 12, 13, 14, 15, 16),
    "torso": (11, 12, 23, 24),
    "hips": (23, 24),
    "left leg": (23, 25, 27, 29, 31),
    "right leg": (24, 26, 28, 30, 32),
}
POSE_MODEL = None
POSE_MODEL_LOCK = threading.Lock()
ANALYSIS_LOCK = threading.Lock()
ALLOWED_TESTS = {"squats", "pushups", "jumps", "hexagon"}
TEMP_VIDEOS = {}
TEMP_VIDEOS_LOCK = threading.Lock()


def require_service_token(handler):
    @wraps(handler)
    def wrapped(*args, **kwargs):
        supplied = request.headers.get("X-Service-Token", "")
        if not hmac.compare_digest(supplied, SERVICE_TOKEN):
            return jsonify({"message": "Not authorized."}), 401
        return handler(*args, **kwargs)
    return wrapped


def serialize_analysis(handler):
    @wraps(handler)
    def wrapped(*args, **kwargs):
        if not ANALYSIS_LOCK.acquire(blocking=False):
            return jsonify({"message": "The analysis service is busy. Please retry shortly."}), 503
        try:
            return handler(*args, **kwargs)
        finally:
            ANALYSIS_LOCK.release()
    return wrapped


def remove_video(video_id):
    with TEMP_VIDEOS_LOCK:
        item = TEMP_VIDEOS.pop(video_id, None)
    if item:
        shutil.rmtree(item["directory"], ignore_errors=True)
        return True
    return False


def cleanup_expired_videos():
    now = time.time()
    with TEMP_VIDEOS_LOCK:
        expired = [video_id for video_id, item in TEMP_VIDEOS.items() if item["expires_at"] <= now]
    for video_id in expired:
        remove_video(video_id)


def cleanup_worker():
    while True:
        time.sleep(60)
        cleanup_expired_videos()


threading.Thread(target=cleanup_worker, name="temporary-video-cleanup", daemon=True).start()


def normalize_pose(points):
    points = np.asarray(points, dtype=np.float32)
    shoulders = points[[11, 12]].mean(axis=0)
    hips = points[[23, 24]].mean(axis=0)
    center = (shoulders + hips) / 2.0
    scale = float(np.linalg.norm(shoulders - hips))
    if not np.isfinite(scale) or scale < 1e-4:
        return None
    return (points - center) / scale


def convert_to_h264(input_path, output_path):
    if shutil.which("ffmpeg") is None:
        return False
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", input_path, "-vcodec", "libx264", "-acodec", "aac", "-movflags", "faststart", output_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=600,
        )
        return True
    except (OSError, subprocess.SubprocessError):
        return False


@app.get("/health")
def health():
    return jsonify({"status": "ok", "service": "poseai-vision"})


@app.post("/compare_pose/<pose_name>")
@require_service_token
@serialize_analysis
def compare_pose(pose_name):
    try:
        if pose_name not in POSE_KEYS:
            return jsonify({"feedback": "Unknown pose.", "matches": [], "user_keypoints": [], "accuracy": 0, "tips": []}), 404
        if "frame" not in request.files:
            return jsonify({"feedback": "No camera frame received.", "matches": [], "user_keypoints": [], "accuracy": 0, "tips": []}), 400

        data = np.frombuffer(request.files["frame"].read(), np.uint8)
        frame = cv2.imdecode(data, cv2.IMREAD_COLOR)
        if frame is None:
            return jsonify({"feedback": "Could not read the camera frame.", "matches": [], "user_keypoints": [], "accuracy": 0, "tips": []}), 400

        global POSE_MODEL
        with POSE_MODEL_LOCK:
            if POSE_MODEL is None:
                POSE_MODEL = mp.solutions.pose.Pose(static_image_mode=True, model_complexity=1, min_detection_confidence=0.55)
            results = POSE_MODEL.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))

        feedback, matches, user_keypoints, accuracy, tips = "No pose detected", [], [], 0, []
        if results.pose_landmarks:
            landmarks = results.pose_landmarks.landmark
            user_keypoints = np.asarray([[landmark.x, landmark.y] for landmark in landmarks], dtype=np.float32)
            visibility = np.asarray([landmark.visibility for landmark in landmarks], dtype=np.float32)
            ideal_path = os.path.join(STATIC_DIR, "ideal_poses", f"{pose_name}.npy")
            if not os.path.exists(ideal_path):
                return jsonify({"feedback": "Ideal pose keypoints not found.", "matches": [], "user_keypoints": user_keypoints.tolist(), "accuracy": 0, "tips": []}), 404

            ideal_keypoints = np.load(ideal_path).astype(np.float32)
            if user_keypoints.shape != ideal_keypoints.shape:
                return jsonify({"feedback": "Pose reference data has an unexpected shape.", "matches": [], "user_keypoints": user_keypoints.tolist(), "accuracy": 0, "tips": []}), 500

            usable = (visibility >= 0.45) & np.isfinite(user_keypoints).all(axis=1)
            required = np.asarray([11, 12, 23, 24])
            if not usable[required].all():
                feedback = "Step back so your shoulders and hips are clearly visible."
            else:
                user_normalized = normalize_pose(user_keypoints)
                ideal_normalized = normalize_pose(ideal_keypoints)
                if user_normalized is None or ideal_normalized is None:
                    feedback = "Move into view and keep your upper body visible."
                else:
                    errors = np.linalg.norm(user_normalized - ideal_normalized, axis=1)
                    weights = np.clip(visibility, 0.0, 1.0) * usable
                    joint_scores = np.exp(-np.square(errors / 0.28))
                    score = float(np.sum(joint_scores * weights) / max(float(weights.sum()), 1e-6))
                    accuracy = int(round(score * 100))
                    matches = ((errors <= 0.24) & usable).tolist()

                    region_errors = []
                    for region, indices in POSE_LANDMARK_GROUPS.items():
                        visible_indices = [index for index in indices if usable[index]]
                        if visible_indices:
                            region_errors.append((float(np.mean(errors[visible_indices])), region))
                    region_errors.sort(reverse=True)
                    if accuracy >= 88:
                        feedback = "Strong alignment. Hold steady and breathe."
                    elif region_errors:
                        tips = [
                            f"Adjust your {region} to bring it closer to the reference."
                            for error, region in region_errors[:2]
                            if error > 0.2
                        ]
                        feedback = tips[0] if tips else "Make a small adjustment and hold the pose."
                    else:
                        feedback = "Make a small adjustment and hold the pose."

        return jsonify({
            "feedback": feedback,
            "matches": matches,
            "user_keypoints": user_keypoints.tolist() if len(user_keypoints) else [],
            "accuracy": accuracy,
            "tips": tips,
        })
    except Exception:
        app.logger.exception("Pose comparison failed")
        return jsonify({"feedback": "Pose analysis is temporarily unavailable. Please try again.", "matches": [], "user_keypoints": [], "accuracy": 0, "tips": []}), 500


@app.post("/evaluate/<test_type>")
@require_service_token
@serialize_analysis
def evaluate_video(test_type):
    global POSE_MODEL
    cleanup_expired_videos()
    test_type = test_type.lower()
    if test_type not in ALLOWED_TESTS:
        return jsonify({"message": "Unknown physical test."}), 404
    video = request.files.get("video")
    if video is None:
        return jsonify({"message": "Choose a video to analyze."}), 400

    work_dir = tempfile.mkdtemp(prefix="poseai-eval-", dir=TEMP_ROOT)
    uploads_dir = os.path.join(work_dir, "static", "uploads")
    eval_dir = os.path.join(work_dir, "static", "evaluated_videos")
    os.makedirs(uploads_dir, exist_ok=True)
    os.makedirs(eval_dir, exist_ok=True)
    extension = ".webm" if video.mimetype == "video/webm" else ".mp4"
    source_name = f"{test_type}_{uuid.uuid4().hex}{extension}"
    source_path = os.path.join(uploads_dir, source_name)
    video.save(source_path)
    keep_video = False

    try:
        with POSE_MODEL_LOCK:
            if POSE_MODEL is not None:
                POSE_MODEL.close()
                POSE_MODEL = None
        completed = subprocess.run(
            [sys.executable, os.path.join(BASE_DIR, "eval_script.py"), test_type, source_path],
            cwd=work_dir,
            capture_output=True,
            text=True,
            timeout=900,
        )
        parsed = None
        for line in reversed(completed.stdout.splitlines()):
            try:
                parsed = json.loads(line)
                break
            except json.JSONDecodeError:
                continue
        if completed.returncode != 0 or not parsed:
            app.logger.error("Video evaluation failed: %s", completed.stderr[-4000:])
            return jsonify({"message": "Video analysis failed. Check the recording and try again."}), 500

        relative_video = parsed.get("video", "").replace("\\", "/")
        filename = os.path.basename(relative_video)
        source_output = os.path.join(eval_dir, filename)
        if not filename or not os.path.isfile(source_output):
            return jsonify({"message": "Analysis finished without producing a playable result video."}), 500

        web_filename = f"web_{filename}"
        web_output = os.path.join(eval_dir, web_filename)
        if convert_to_h264(source_output, web_output):
            os.remove(source_output)
            final_output = web_output
        else:
            final_output = source_output
        video_id = uuid.uuid4().hex
        with TEMP_VIDEOS_LOCK:
            TEMP_VIDEOS[video_id] = {"path": final_output, "directory": work_dir, "expires_at": time.time() + VIDEO_TTL_SECONDS}
        keep_video = True
        return jsonify({"result": parsed.get("result", "Analysis complete."), "videoId": video_id})
    except subprocess.TimeoutExpired:
        shutil.rmtree(work_dir, ignore_errors=True)
        return jsonify({"message": "Video analysis took too long. Try a shorter recording."}), 504
    except Exception:
        shutil.rmtree(work_dir, ignore_errors=True)
        app.logger.exception("Video evaluation request failed")
        return jsonify({"message": "Video analysis is temporarily unavailable."}), 500
    finally:
        try:
            os.remove(source_path)
        except OSError:
            pass
        if not keep_video:
            shutil.rmtree(work_dir, ignore_errors=True)


@app.get("/download/<video_id>")
@require_service_token
def download_video(video_id):
    cleanup_expired_videos()
    with TEMP_VIDEOS_LOCK:
        item = TEMP_VIDEOS.get(video_id)
    if not item or not os.path.isfile(item["path"]):
        remove_video(video_id)
        return jsonify({"message": "Temporary video expired or was already downloaded."}), 410
    response = send_file(item["path"], mimetype="video/mp4", as_attachment=True, download_name="poseai-evaluation.mp4", conditional=False)
    response.headers["Cache-Control"] = "no-store"
    response.call_on_close(lambda: remove_video(video_id))
    return response


@app.delete("/videos/<video_id>")
@require_service_token
def delete_video(video_id):
    remove_video(video_id)
    return "", 204


if __name__ == "__main__":
    host = os.environ.get("VISION_SERVICE_HOST", "127.0.0.1")
    port = int(os.environ.get("VISION_SERVICE_PORT", "5001"))
    app.run(host=host, port=port, debug=False, threaded=True)

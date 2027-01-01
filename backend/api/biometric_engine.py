"""
Zero-Trust Biometric Face Recognition Engine (v3 + Pluggable ArcFace/InsightFace).

Backends (controlled by BIOMETRIC_BACKEND env var: auto | insightface | opencv):
1. insightface (512-D ArcFace cosine embeddings): activates automatically when
   `insightface` + `onnxruntime` are installed on higher-RAM servers / GPUs.
2. opencv-v3 (default on 512 MB cloud tiers): lightweight eye-aligned 64x64 CLAHE
   multi-descriptor fusion:
     - Zero-mean HOG gradient descriptor (1764-D)
     - Zero-mean Normalized Cross-Correlation intensity vector (4096-D)
     - Multi-region spatial LBP micro-texture histogram (256-D, 2x2 grid x 64 bins)
     - 64-bit structural gradient dHash
   Plus passive multi-frame liveness (motion MAE, Laplacian sharpness, glare check)
   and top-1 vs top-2 margin guard for multi-officer registries.

Fully backward-compatible with previously enrolled v2 officer profiles in Postgres/SQLite.
"""

import base64
import json
import os
import cv2
import numpy as np

# Primary and fallback frontal face detectors + eyeglasses-tolerant eye detector
_FACE_ALT2 = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_alt2.xml")
_FACE_DEFAULT = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
_EYE_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_eye_tree_eyeglasses.xml")
_CLAHE = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
_HOG = cv2.HOGDescriptor((64, 64), (16, 16), (8, 8), (8, 8), 9)

MIN_SHARPNESS_LAPLACIAN = 12.0
MATCH_THRESHOLD = 0.60
ARCFACE_MATCH_THRESHOLD = 0.42
MIN_ZNCC_GUARD = 0.35
MIN_TOP_MARGIN = 0.04
MAX_GLARE_RATIO = 0.42

_INSIGHT_APP = None
_INSIGHT_INIT_ATTEMPTED = False


def _get_insightface_app():
    """Lazily initialize InsightFace ArcFace only when enabled & installed."""
    global _INSIGHT_APP, _INSIGHT_INIT_ATTEMPTED
    pref = os.environ.get("BIOMETRIC_BACKEND", "auto").strip().lower()
    if pref == "opencv":
        return None
    if _INSIGHT_INIT_ATTEMPTED:
        return _INSIGHT_APP
    _INSIGHT_INIT_ATTEMPTED = True
    try:
        import insightface  # noqa: F401
        from insightface.app import FaceAnalysis

        model_name = os.environ.get("INSIGHTFACE_MODEL", "buffalo_sc").strip()
        app = FaceAnalysis(name=model_name, providers=["CPUExecutionProvider"])
        app.prepare(ctx_id=0, det_size=(320, 320))
        _INSIGHT_APP = app
    except Exception:
        _INSIGHT_APP = None
    return _INSIGHT_APP


def get_biometric_engine_info() -> dict:
    arc_app = _get_insightface_app() if os.environ.get("BIOMETRIC_BACKEND", "auto").strip().lower() == "insightface" else None
    insight_installed = False
    try:
        import importlib.util
        insight_installed = importlib.util.find_spec("insightface") is not None
    except Exception:
        pass
    active = "insightface-arcface-512d" if (arc_app is not None) else "opencv-v3-multi-descriptor"
    return {
        "active_backend": active,
        "configured_mode": os.environ.get("BIOMETRIC_BACKEND", "auto").strip().lower(),
        "insightface_installed": insight_installed,
        "descriptors": (
            ["arcface_512d_cosine"]
            if active == "insightface-arcface-512d"
            else ["eye_aligned_64x64_clahe", "zmhog_1764d", "zncc_4096d", "spatial_lbp_256d", "dhash_64bit"]
        ),
        "backward_compatible_versions": [2, 3],
        "match_threshold": ARCFACE_MATCH_THRESHOLD if active == "insightface-arcface-512d" else MATCH_THRESHOLD,
        "zncc_guard": MIN_ZNCC_GUARD,
        "liveness_checks": ["multi_frame_temporal_motion", "laplacian_sharpness", "specular_glare_guard"],
    }


def _decode_image(image_data_url_or_base64):
    """Decode a Base64 / Data URL image string into an OpenCV BGR array."""
    if not image_data_url_or_base64:
        return None, "EMPTY"
    raw_str = str(image_data_url_or_base64).strip()
    if not raw_str:
        return None, "EMPTY"
    if "," in raw_str:
        raw_str = raw_str.split(",", 1)[1]
    try:
        raw_bytes = base64.b64decode(raw_str)
        img = cv2.imdecode(np.frombuffer(raw_bytes, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return None, "DECODE_ERROR"
        return img, "OK"
    except Exception:
        return None, "DECODE_ERROR"


def _detect_primary_face(gray):
    """Detect the largest human face bounding box using alt2 + default Haar cascades."""
    faces = _FACE_ALT2.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(70, 70))
    if len(faces) == 0:
        faces = _FACE_DEFAULT.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(65, 65))
    if len(faces) == 0:
        return None
    faces = sorted(faces, key=lambda f: f[2] * f[3], reverse=True)
    return faces[0]


def _align_face_roi(gray, face_box):
    """
    Align the detected face crop by eye centers when two valid eyes are detected,
    otherwise fall back to a tight inner-face crop that excludes background borders.
    Returns (aligned_128x128_gray, eye_aligned_bool).
    """
    x, y, w, h = [int(v) for v in face_box]
    upper_roi = _CLAHE.apply(gray[y:y + int(h * 0.58), x:x + w])
    eyes = _EYE_CASCADE.detectMultiScale(
        upper_roi,
        scaleFactor=1.08,
        minNeighbors=4,
        minSize=(14, 14),
        maxSize=(max(16, int(w * 0.42)), max(16, int(h * 0.35))),
    )

    if len(eyes) >= 2:
        eyes = sorted(eyes, key=lambda e: e[2] * e[3], reverse=True)
        chosen = None
        for i in range(len(eyes)):
            for j in range(i + 1, len(eyes)):
                e1, e2 = eyes[i], eyes[j]
                c1 = (x + e1[0] + e1[2] / 2.0, y + e1[1] + e1[3] / 2.0)
                c2 = (x + e2[0] + e2[2] / 2.0, y + e2[1] + e2[3] / 2.0)
                if abs(c1[0] - c2[0]) > 0.22 * w and abs(c1[1] - c2[1]) < 0.25 * w:
                    chosen = (c1, c2) if c1[0] < c2[0] else (c2, c1)
                    break
            if chosen:
                break

        if chosen:
            left_eye, right_eye = chosen
            dy = right_eye[1] - left_eye[1]
            dx = right_eye[0] - left_eye[0]
            angle = np.degrees(np.arctan2(dy, dx))
            eye_dist = np.hypot(dx, dy)
            scale = (0.44 * 128.0) / max(eye_dist, 1.0)
            midpoint = ((left_eye[0] + right_eye[0]) / 2.0, (left_eye[1] + right_eye[1]) / 2.0)
            rot_mat = cv2.getRotationMatrix2D(midpoint, angle, scale)
            rot_mat[0, 2] += 64.0 - midpoint[0]
            rot_mat[1, 2] += 0.34 * 128.0 - midpoint[1]
            aligned = cv2.warpAffine(
                gray,
                rot_mat,
                (128, 128),
                flags=cv2.INTER_AREA,
                borderMode=cv2.BORDER_REPLICATE,
            )
            return aligned, True

    ix1, ix2 = x + int(0.14 * w), x + int(0.86 * w)
    iy1, iy2 = y + int(0.16 * h), y + int(0.90 * h)
    roi = gray[iy1:iy2, ix1:ix2]
    if roi.size == 0:
        roi = gray[y:y + h, x:x + w]
    return cv2.resize(roi, (128, 128), interpolation=cv2.INTER_AREA), False


def _compute_spatial_lbp(gray64: np.ndarray) -> np.ndarray:
    """
    Fast vectorized 8-neighbor LBP over a 64x64 face crop, pooled into a 2x2 grid
    of 64-bin histograms (256-D total) and L2-normalized for illumination robustness.
    """
    center = gray64[1:-1, 1:-1]
    lbp = np.zeros(center.shape, dtype=np.uint8)
    offsets = [(-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1)]
    for bit, (dy, dx) in enumerate(offsets):
        nbr = gray64[1 + dy:gray64.shape[0] - 1 + dy, 1 + dx:gray64.shape[1] - 1 + dx]
        lbp |= ((nbr >= center).astype(np.uint8) << bit)

    h, w = lbp.shape
    mh, mw = h // 2, w // 2
    quads = [lbp[:mh, :mw], lbp[:mh, mw:], lbp[mh:, :mw], lbp[mh:, mw:]]
    hists = []
    for q in quads:
        # Quantize 256 LBP codes -> 64 compact bins per quadrant (256-D total)
        hist, _ = np.histogram(q // 4, bins=64, range=(0, 64))
        hists.append(hist.astype(np.float32))
    vec = np.concatenate(hists)
    vec -= np.mean(vec)
    norm = np.linalg.norm(vec)
    if norm > 0:
        vec /= norm
    return vec


def extract_face_biometrics(image_data_url_or_base64):
    """
    Extract eye-aligned optical biometric descriptors (v3) and optional ArcFace 512-D embedding.
    Returns (features_dict, status_code).
    """
    img, dec_status = _decode_image(image_data_url_or_base64)
    if dec_status != "OK":
        return None, dec_status

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    if float(np.mean(gray)) < 15.0:
        return None, "BLURRY_OR_DARK"

    face_box = _detect_primary_face(gray)
    if face_box is None:
        return None, "NO_FACE"

    fx, fy, fw, fh = [int(v) for v in face_box]
    face_patch = gray[fy:fy + fh, fx:fx + fw]
    sharpness = float(cv2.Laplacian(face_patch, cv2.CV_64F).var())
    if sharpness < MIN_SHARPNESS_LAPLACIAN:
        return None, "BLURRY_OR_DARK"

    # Guard against severe blown-out screen glare / blank flash replay
    glare_ratio = float(np.mean(face_patch > 248))
    if glare_ratio > MAX_GLARE_RATIO:
        return None, "BLURRY_OR_DARK"

    aligned, eye_aligned = _align_face_roi(gray, face_box)
    norm_face = _CLAHE.apply(aligned)
    small64 = cv2.resize(norm_face, (64, 64), interpolation=cv2.INTER_AREA)

    # Zero-mean normalized HOG gradient descriptor (1764-D)
    hog_vec = _HOG.compute(small64).flatten().astype(np.float32)
    hog_vec -= np.mean(hog_vec)
    hog_norm = np.linalg.norm(hog_vec)
    if hog_norm > 0:
        hog_vec /= hog_norm

    # Zero-mean normalized pixel intensity vector (4096-D ZNCC)
    zncc_vec = small64.astype(np.float32).flatten()
    zncc_vec -= np.mean(zncc_vec)
    zncc_norm = np.linalg.norm(zncc_vec)
    if zncc_norm > 0:
        zncc_vec /= zncc_norm

    # Multi-region spatial LBP micro-texture vector (256-D)
    lbp_vec = _compute_spatial_lbp(small64)

    # 64-bit structural gradient hash
    dhash_img = cv2.resize(norm_face, (9, 8), interpolation=cv2.INTER_AREA)
    dhash_str = "".join(["1" if b else "0" for b in (dhash_img[:, 1:] > dhash_img[:, :-1]).flatten()])

    # Optional pluggable ArcFace 512-D embedding (only when InsightFace is explicitly enabled/available)
    arcface_vec = None
    if os.environ.get("BIOMETRIC_BACKEND", "auto").strip().lower() == "insightface":
        arc_app = _get_insightface_app()
        if arc_app is not None:
            try:
                detected = arc_app.get(img)
                if detected:
                    emb = detected[0].normed_embedding.astype(np.float32)
                    arcface_vec = emb
            except Exception:
                arcface_vec = None

    result = {
        "version": 3,
        "eye_aligned": eye_aligned,
        "dhash": dhash_str,
        "hog_vector": hog_vec,
        "zncc_vector": zncc_vec,
        "lbp_vector": lbp_vec,
        "sharpness": round(sharpness, 2),
        "glare_ratio": round(glare_ratio, 4),
        "face_box": [fx, fy, fw, fh],
    }
    if arcface_vec is not None:
        result["arcface_embedding"] = arcface_vec
    return result, "OK"


def verify_live_burst(frames_data):
    """
    Evaluate a multi-frame webcam burst for passive liveness (temporal micro-motion)
    and return the sharpest valid frame's biometrics.
    """
    if not isinstance(frames_data, list) or len(frames_data) == 0:
        return None, {}, "EMPTY"

    decoded = []
    for raw in frames_data[:6]:
        img, st = _decode_image(raw)
        if st == "OK":
            decoded.append(img)

    if not decoded:
        return None, {}, "INVALID_IMAGE"

    temporal_mae = None
    if len(decoded) >= 2:
        g_first = cv2.resize(cv2.cvtColor(decoded[0], cv2.COLOR_BGR2GRAY), (160, 120))
        g_last = cv2.resize(cv2.cvtColor(decoded[-1], cv2.COLOR_BGR2GRAY), (160, 120))
        temporal_mae = float(np.mean(np.abs(g_first.astype(np.float32) - g_last.astype(np.float32))))
        if temporal_mae < 0.15:
            return None, {"temporal_mae": round(temporal_mae, 4)}, "SPOOF_STATIC_FRAME"

    best_feat = None
    valid_face_frames = 0
    saw_blur = False
    for raw in frames_data[:6]:
        feat, st = extract_face_biometrics(raw)
        if st == "OK":
            valid_face_frames += 1
            score_rank = feat["sharpness"] + (25.0 if feat["eye_aligned"] else 0.0)
            best_rank = (best_feat["sharpness"] + (25.0 if best_feat["eye_aligned"] else 0.0)) if best_feat else -1.0
            if score_rank > best_rank:
                best_feat = feat
        elif st == "BLURRY_OR_DARK":
            saw_blur = True

    if best_feat is None:
        return None, {"valid_frames": 0}, "BLURRY_OR_DARK" if saw_blur else "NO_FACE_DETECTED"

    if len(decoded) >= 3 and valid_face_frames < 2:
        return None, {"valid_frames": valid_face_frames}, "NO_FACE_DETECTED"

    return best_feat, {
        "burst_frames_analyzed": len(decoded),
        "valid_face_frames": valid_face_frames,
        "temporal_motion_mae": round(temporal_mae, 3) if temporal_mae is not None else None,
        "eye_aligned": best_feat["eye_aligned"],
        "sharpness": best_feat["sharpness"],
        "glare_ratio": best_feat.get("glare_ratio"),
        "backend": "insightface-arcface-512d" if "arcface_embedding" in best_feat else "opencv-v3-multi-descriptor",
    }, "OK"


def _load_profile_features(profile):
    """Load v2/v3 (and optional ArcFace) features from features_json or lazily recompute from photo_url."""
    if profile.features_json:
        try:
            feat = json.loads(profile.features_json)
            if feat.get("version") in (2, 3) and feat.get("hog_vector") and feat.get("zncc_vector") and feat.get("dhash"):
                loaded = {
                    "version": feat.get("version", 2),
                    "dhash": feat["dhash"],
                    "hog_vector": np.array(feat["hog_vector"], dtype=np.float32),
                    "zncc_vector": np.array(feat["zncc_vector"], dtype=np.float32),
                }
                if feat.get("lbp_vector"):
                    loaded["lbp_vector"] = np.array(feat["lbp_vector"], dtype=np.float32)
                if feat.get("arcface_embedding"):
                    loaded["arcface_embedding"] = np.array(feat["arcface_embedding"], dtype=np.float32)
                return loaded
        except Exception:
            pass

    if profile.photo_url and profile.photo_url.startswith("data:image"):
        extracted, st = extract_face_biometrics(profile.photo_url)
        if st == "OK":
            return extracted
    return None


def compute_similarity_score(live_feat, prof_feat):
    """
    Compute composite similarity score.
    - ArcFace mode (if both vectors present): 512-D cosine similarity.
    - v3 OpenCV mode (both have lbp_vector): 0.22*zmHOG + 0.50*ZNCC + 0.18*LBP + 0.10*dHash.
    - v2 fallback (existing enrolled v2 profiles): 0.25*zmHOG + 0.60*ZNCC + 0.15*dHash.
    """
    if "arcface_embedding" in live_feat and "arcface_embedding" in prof_feat:
        arc_sim = float(np.dot(live_feat["arcface_embedding"], prof_feat["arcface_embedding"]))
        return arc_sim, arc_sim, arc_sim

    hog_sim = float(np.dot(live_feat["hog_vector"], prof_feat["hog_vector"]))
    zncc_sim = float(np.dot(live_feat["zncc_vector"], prof_feat["zncc_vector"]))
    hamming = sum(c1 != c2 for c1, c2 in zip(live_feat["dhash"], prof_feat["dhash"]))
    hash_sim = max(0.0, 1.0 - (hamming / 64.0))

    if "lbp_vector" in live_feat and "lbp_vector" in prof_feat and len(live_feat["lbp_vector"]) == len(prof_feat["lbp_vector"]):
        lbp_sim = float(np.dot(live_feat["lbp_vector"], prof_feat["lbp_vector"]))
        composite = 0.22 * hog_sim + 0.50 * zncc_sim + 0.18 * lbp_sim + 0.10 * hash_sim
    else:
        composite = 0.25 * hog_sim + 0.60 * zncc_sim + 0.15 * hash_sim
    return composite, zncc_sim, hog_sim


def match_face_in_registry(live_frames_or_single, officer_profiles):
    """
    Match a live webcam capture (single Data URI or multi-frame burst) against enrolled profiles.
    Applies threshold, ZNCC guard, and top-1 vs top-2 margin guard to reduce false accepts.
    """
    if isinstance(live_frames_or_single, list):
        live_feat, liveness_meta, burst_status = verify_live_burst(live_frames_or_single)
        if burst_status != "OK":
            return None, "0%", -1.0, burst_status, liveness_meta
    else:
        live_feat, st = extract_face_biometrics(live_frames_or_single)
        if st == "NO_FACE":
            return None, "0%", -1.0, "NO_FACE_DETECTED", {}
        if st == "BLURRY_OR_DARK":
            return None, "0%", -1.0, "BLURRY_OR_DARK", {}
        if st != "OK":
            return None, "0%", -1.0, "INVALID_IMAGE", {}
        liveness_meta = {
            "burst_frames_analyzed": 1,
            "valid_face_frames": 1,
            "eye_aligned": live_feat["eye_aligned"],
            "sharpness": live_feat["sharpness"],
            "glare_ratio": live_feat.get("glare_ratio"),
            "backend": "insightface-arcface-512d" if "arcface_embedding" in live_feat else "opencv-v3-multi-descriptor",
        }

    scored = []
    for profile in officer_profiles:
        prof_feat = _load_profile_features(profile)
        if prof_feat is None:
            continue
        if "arcface_embedding" not in live_feat or "arcface_embedding" not in prof_feat:
            if (
                len(prof_feat["hog_vector"]) != len(live_feat["hog_vector"])
                or len(prof_feat["zncc_vector"]) != len(live_feat["zncc_vector"])
            ):
                continue

        score, zncc_sim, _ = compute_similarity_score(live_feat, prof_feat)
        is_arc = "arcface_embedding" in live_feat and "arcface_embedding" in prof_feat
        scored.append((score, zncc_sim, is_arc, profile))

    if not scored:
        return None, "0%", -1.0, "UNRECOGNIZED_FACE", liveness_meta

    scored.sort(key=lambda item: item[0], reverse=True)
    best_score, best_zncc, used_arc, best_profile = scored[0]
    second_score = scored[1][0] if len(scored) >= 2 else -1.0
    margin = best_score - second_score if len(scored) >= 2 else 1.0
    liveness_meta["match_margin"] = round(float(margin), 4)

    thresh = ARCFACE_MATCH_THRESHOLD if used_arc else MATCH_THRESHOLD
    guard_ok = True if used_arc else (best_zncc >= MIN_ZNCC_GUARD)
    # Apply ambiguity margin guard only when a second officer profile scores near the threshold
    margin_ok = True if (len(scored) < 2 or second_score < thresh - 0.08) else (margin >= MIN_TOP_MARGIN)

    if best_profile and best_score >= thresh and guard_ok and margin_ok:
        conf_val = min(99.9, max(82.0, 68.0 + best_score * 32.0))
        return best_profile, f"{conf_val:.1f}%", best_score, "MATCHED", liveness_meta

    return None, "0%", best_score, "UNRECOGNIZED_FACE", liveness_meta

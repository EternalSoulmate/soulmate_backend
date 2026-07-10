import warnings
import numpy as np
import cv2
import os
import onnxruntime
from PIL import Image
from typing import List, Dict, Tuple, Optional
import threading
# SCRFD 모듈을 직접 임포트합니다.
from scrfd import SCRFD as ExternalSCRFD, Threshold

warnings.filterwarnings('ignore')

# --- 전역 상수 설정 ---
SHAPE_X = 64
SHAPE_Y = 64
EMOTION_LABELS = ['Anger', 'Anxiety', 'Happiness', 'Neutral', 'Panic', 'Sadness', 'Wound']
NUM_CLASSES = len(EMOTION_LABELS)

# --- 모델 설정 ---
SCRFD_CONF_THRESHOLD = 0.5
SCRFD_INPUT_SIZE = (640, 640)

# --- ONNX 정규화 값 (모델 학습 시 사용된 값) ---
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


class EmotionInferenceProcessor:

    # 클래스 전역 변수를 ONNX 세션 및 탐지기로 대체
    _emotion_session: Optional[onnxruntime.InferenceSession] = None
    _emotion_input_name: Optional[str] = None
    _scrfd_detector: Optional[ExternalSCRFD] = None
    _scrfd_threshold: Optional[Threshold] = None
    _lock = threading.Lock()  # 스레드 안전성을 위한 락
    
    def __init__(self, emotion_model_path: str, scrfd_model_path: str, conf_thres: float = 0.5):
        self.emotion_model_path = emotion_model_path
        self.scrfd_model_path = scrfd_model_path

        # "None이면 초기화" 체크와 실제 초기화 사이에 락이 없으면, 같은 컨테이너에서
        # 두 요청이 거의 동시에 들어올 경우(warm container 재사용 시) 모델을 두 번
        # 로드하는 경쟁 상태가 생길 수 있다. 락으로 체크-후-초기화를 원자적으로 만든다.
        with EmotionInferenceProcessor._lock:
            if EmotionInferenceProcessor._emotion_session is None:
                self._initialize_models(conf_thres)

    def _load_emotion_model(self):
        """ResEmoteNet (ONNX) 모델을 로드합니다."""
        try:
            if not os.path.exists(self.emotion_model_path):
                 raise FileNotFoundError(f"Emotion model not found at: {self.emotion_model_path}")
                 
            session = onnxruntime.InferenceSession(
                self.emotion_model_path,
                providers=["CPUExecutionProvider"] # Lambda 환경 CPU 전용
            )
            input_name = session.get_inputs()[0].name
            
            EmotionInferenceProcessor._emotion_session = session
            EmotionInferenceProcessor._emotion_input_name = input_name
            print(f"✅ Emotion Model ({os.path.basename(self.emotion_model_path)}) loaded.")
            
        except Exception as e:
            print(f"❌ ERROR: Emotion ONNX Model Load Failed: {e}")
            raise e

    def _initialize_models(self, conf_thres: float):
        """탐지기 및 추론 모델을 초기화하고 클래스 전역 변수에 저장합니다."""
        print("Initializing all ONNX models...")
        
        # 1. SCRFD 탐지 모델 초기화 (ONNX)
        try:
            detector = ExternalSCRFD.from_path(self.scrfd_model_path)
            EmotionInferenceProcessor._scrfd_detector = detector
            EmotionInferenceProcessor._scrfd_threshold = Threshold(probability=conf_thres)
            print(f"✅ SCRFD Detector ({os.path.basename(self.scrfd_model_path)}) initialized.")
        except Exception as e:
            print(f"❌ SCRFD Initialization Failed: {e}")
            raise e
            
        # 2. 감정 추론 모델 초기화 (ONNX)
        self._load_emotion_model()
        
    def _detect_face_and_extract(self, frame: np.ndarray) -> List[Tuple[np.ndarray, List[int]]]:
        """SCRFD를 사용하여 얼굴을 감지하고, 감정 추론에 필요한 추출된 얼굴과 좌표를 반환합니다."""
        if self._scrfd_detector is None or self._scrfd_threshold is None:
            print("❌ SCRFD detector or threshold is not initialized.")
            return []

        # 1. BGR (OpenCV) -> RGB (NumPy) 변환 및 PIL 객체로 변환 (SCRFD 모듈 요구 사항)
        frame_rgb_np = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        frame_pil = Image.fromarray(frame_rgb_np)
        
        # 2. 탐지 수행
        faces = self._scrfd_detector.detect(frame_pil, threshold=self._scrfd_threshold)
        
        extracted_results: List[Tuple[np.ndarray, List[int]]] = []

        for face in faces:
            # Bbox 객체에서 좌표 추출 (upper_left/lower_right 방식 사용)
            try:
                x1 = int(face.bbox.upper_left.x)
                y1 = int(face.bbox.upper_left.y)
                x2 = int(face.bbox.lower_right.x)
                y2 = int(face.bbox.lower_right.y)
            except AttributeError:
                print("⚠️ Face bbox attributes not found, skipping face.")
                continue

            x, y = x1, y1
            w = x2 - x1
            h = y2 - y1

            # 50픽셀 미만의 작은 얼굴 필터링
            if w < 50:
                print(f"⚠️ Detected face is too small ({w} pixels), skipping.")
                continue

            # --- 얼굴 영역 추출 및 전처리 ---
            offset_coefficients = (0.075, 0.05)
            horizontal_offset = int(np.floor(offset_coefficients[0] * w))
            vertical_offset = int(np.floor(offset_coefficients[1] * h))
            
            # 원본 BGR 프레임에서 얼굴 영역 추출
            extracted_face = frame[y + vertical_offset:y + h, x + horizontal_offset:x + w - horizontal_offset]

            if extracted_face.size == 0: 
                print("⚠️ Extracted face area is empty, skipping.")
                continue
                
            # 얼굴 크기 조정 및 BGR -> RGB 변환
            face_img = cv2.resize(extracted_face, (SHAPE_X, SHAPE_Y))
            face_img_rgb = cv2.cvtColor(face_img, cv2.COLOR_BGR2RGB)
            
            extracted_results.append((
                face_img_rgb,
                [x1, y1, w, h] # 바운딩 박스 [x, y, w, h]
            ))

        return extracted_results

    def _get_top_emotions(self, probabilities: np.ndarray) -> Tuple[str, List[Dict[str, float]]]:
        """Softmax 확률 중 가장 높은 3가지 감정을 EmotionScore[] 형태로 반환합니다."""
        
        probabilities = probabilities[0] 
        sorted_indices = np.argsort(probabilities)[::-1]
        emotions_list: List[Dict[str, float]] = []

        for i in sorted_indices[:3]:
            emotion_name = EMOTION_LABELS[i]
            probability = float(probabilities[i])
            emotions_list.append({
                'type': emotion_name.lower(),
                'score': round(probability, 3)
            })

        dominant_emotion = EMOTION_LABELS[sorted_indices[0]].lower()
        
        return dominant_emotion, emotions_list
        

    def process_frame(self, frame: np.ndarray) -> Tuple[str, List[Dict[str, float]]]:
        """단일 프레임 추론 후 (가장 우세한 감정, 감정 목록) 튜플을 반환합니다."""
        
        if self._emotion_session is None or self._emotion_input_name is None or self._scrfd_detector is None:
            print("❌ Emotion session, input name, or SCRFD detector is not initialized in process_frame.")
            return 'error', [{'type': 'model_error', 'score': 1.0}]

        # 얼굴 감지 및 추출 [(RGB image, [x, y, w, h]), ...]
        extracted_results = self._detect_face_and_extract(frame)
        
        if not extracted_results:
            print("⚠️ No face detected in frame, returning neutral.")
            # 얼굴이 감지되지 않으면 기본값 반환
            return 'neutral', [{'type': 'neutral', 'score': 1.0}]

        # 첫 번째 얼굴만 추론
        face_img_rgb, bbox = extracted_results[0]
        
        # --- ONNX 입력 전처리 ---
        img_normalized = face_img_rgb.astype(np.float32) / 255.0
        img_normalized = (img_normalized - MEAN) / STD
        input_array = img_normalized.transpose(2, 0, 1)
        input_tensor = np.expand_dims(input_array.astype(np.float32), axis=0)
        
        # --- 추론 실행 ---
        try:
            output = self._emotion_session.run(None, {self._emotion_input_name: input_tensor})[0]
        except Exception as e:
            print(f"ONNX Runtime Error during inference: {e}")
            return 'error', [{'type': 'onnx_runtime_fail', 'score': 1.0}]
            
        # Softmax 확률 계산 (NumPy)
        probabilities = np.exp(output) / np.sum(np.exp(output))
        
        return self._get_top_emotions(probabilities)
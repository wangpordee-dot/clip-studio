"""
ถอดเสียงด้วย faster-whisper พร้อม timestamp ระดับคำ
ใช้: python transcribe.py --audio in.wav --out out.json [--model large-v3] [--device auto] [--models-dir DIR]

stderr: บรรทัด "PROGRESS <0-1>" สำหรับแถบความคืบหน้า
exit code: 0 สำเร็จ, 2 ยังไม่ได้ติดตั้ง faster-whisper, 3 โหลดโมเดลไม่ได้, 1 อื่น ๆ
"""
import argparse
import json
import os
import subprocess
import sys


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--audio", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--device", default="auto")
    ap.add_argument("--language", default=None, help="ไม่ระบุ = ตรวจจับอัตโนมัติ")
    ap.add_argument("--models-dir", default=None)
    ap.add_argument("--ffmpeg", default="ffmpeg")
    args = ap.parse_args()

    try:
        import numpy as np
        from faster_whisper import WhisperModel
    except ImportError as e:
        log(f"IMPORT_ERROR {e}")
        return 2

    # ถอดเสียงเป็น float32 16kHz mono ด้วย FFmpeg เอง (ไม่พึ่ง PyAV ที่เปลี่ยน API บ่อย)
    try:
        raw = subprocess.run(
            [args.ffmpeg, "-nostdin", "-v", "error", "-i", args.audio, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
            check=True,
            capture_output=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError) as e:
        log(f"AUDIO_ERROR {e}")
        return 1
    audio = np.frombuffer(raw, dtype=np.float32)

    device = args.device
    if device == "auto":
        try:
            import ctranslate2

            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    compute_type = "float16" if device == "cuda" else "int8"

    try:
        model = WhisperModel(
            args.model,
            device=device,
            compute_type=compute_type,
            download_root=args.models_dir,
            cpu_threads=os.cpu_count() or 4,
        )
    except Exception as e:  # ดาวน์โหลดโมเดลไม่ได้ / โมเดลเสีย
        log(f"MODEL_ERROR {type(e).__name__}: {e}")
        return 3

    log(f"INFO device={device} compute={compute_type} model={args.model}")
    segments, info = model.transcribe(
        audio,
        language=args.language,
        word_timestamps=True,
        vad_filter=False,  # ตัดช่วงเงียบด้วย FFmpeg แล้ว
        beam_size=5,
        condition_on_previous_text=False,  # ลดอาการวนซ้ำ/หลอน
    )
    duration = max(info.duration or 0.0, 0.001)
    words = []
    out_segments = []
    for seg in segments:
        out_segments.append({"start": round(seg.start, 3), "end": round(seg.end, 3), "text": seg.text})
        for w in seg.words or []:
            words.append(
                {
                    "text": w.word,
                    "start": round(w.start, 3),
                    "end": round(max(w.end, w.start + 0.01), 3),
                    "prob": round(float(w.probability), 3),
                }
            )
        log(f"PROGRESS {min(1.0, seg.end / duration):.3f}")

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(
            {
                "language": info.language,
                "languageProb": round(float(info.language_probability), 3),
                "duration": round(duration, 3),
                "model": args.model,
                "words": words,
                "segments": out_segments,
            },
            f,
            ensure_ascii=False,
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())

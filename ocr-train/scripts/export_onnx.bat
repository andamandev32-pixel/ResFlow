@echo off
rem แปลงโมเดล PaddleOCR (inference) -> ONNX ผ่าน Docker (บน Windows paddle2onnx DLL ชน — ดู ocr-svc/ov_engine.py)
rem ใช้:  scripts\export_onnx.bat <โฟลเดอร์โมเดลที่ export แล้วใน models\checkpoints> <ชื่อไฟล์ผลลัพธ์ไม่ต้องมี .onnx>
rem เช่น: scripts\export_onnx.bat th_rec_inference th_rec_finetuned
if "%~2"=="" (echo ใช้: %~nx0 ^<โฟลเดอร์โมเดล^> ^<ชื่อผลลัพธ์^> & exit /b 1)
cd /d "%~dp0.."
docker run --rm -v "%CD%\models\checkpoints\%~1:/model:ro" -v "%CD%\models\onnx:/out" python:3.11 bash -c "pip install paddlepaddle==3.2.2 paddle2onnx==2.1.0 && paddle2onnx --model_dir /model --model_filename inference.json --params_filename inference.pdiparams --save_file /out/%~2.onnx --opset_version 14"

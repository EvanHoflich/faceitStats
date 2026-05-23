#!/opt/homebrew/opt/python@3.11/bin/python3.11
import uvicorn
import os
import signal
import subprocess
from dotenv import load_dotenv

def kill_port(port: int):
    """Kill any process currently listening on the given port."""
    try:
        result = subprocess.run(
            ["lsof", "-ti", f"tcp:{port}"],
            capture_output=True, text=True
        )
        pids = result.stdout.strip().split()
        for pid in pids:
            if pid:
                os.kill(int(pid), signal.SIGKILL)
                print(f"Killed existing process on port {port} (PID {pid})")
    except Exception as e:
        print(f"Could not kill process on port {port}: {e}")

if __name__ == "__main__":
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    load_dotenv(os.path.join(BASE_DIR, ".env"))
    kill_port(8000)
    # Using the app from faceit_api.py
    # Serving on 0.0.0.0 for production access
    # reload=False for stability, workers=2 for parallel processing
    uvicorn.run("faceit_api:app", host="0.0.0.0", port=8000, reload=False, workers=2)

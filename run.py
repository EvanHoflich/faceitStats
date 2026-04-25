#!/opt/homebrew/opt/python@3.11/bin/python3.11
import uvicorn
import os
from dotenv import load_dotenv

if __name__ == "__main__":
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    load_dotenv(os.path.join(BASE_DIR, ".env"))
    # Using the app from faceit_api.py
    # Serving on 0.0.0.0 for production access
    # reload=False for stability, workers=2 for parallel processing
    uvicorn.run("faceit_api:app", host="0.0.0.0", port=8000, reload=False, workers=2)

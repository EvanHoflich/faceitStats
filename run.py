#!/opt/homebrew/opt/python@3.11/bin/python3.11
import uvicorn
import os
from dotenv import load_dotenv

if __name__ == "__main__":
    load_dotenv()
    # Using the app from faceit_api.py
    # Serving on 127.0.0.1:8000
    uvicorn.run("faceit_api:app", host="127.0.0.1", port=8000, reload=True)

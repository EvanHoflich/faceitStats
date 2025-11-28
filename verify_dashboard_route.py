import requests
import os
from fastapi.testclient import TestClient
from faceit_api import app

# Need to set env var for auth to work in test
os.environ["ADMIN_PASSWORD"] = "testpass"

# Import app AFTER setting env var, but load_dotenv() in app might override it if .env exists
from faceit_api import app, get_current_username

client = TestClient(app)

def verify_dashboard_route():
    print(f"DEBUG: ADMIN_PASSWORD in env: {os.getenv('ADMIN_PASSWORD')}")
    print("Testing /dashboard route...")
    
    # Test 1: No Auth
    response = client.get("/dashboard")
    print(f"No Auth Status: {response.status_code} (Expected 401)")
    
    # Test 2: Wrong Auth
    response = client.get("/dashboard", auth=("user", "wrongpass"))
    print(f"Wrong Auth Status: {response.status_code} (Expected 401)")
    
    # Test 3: Correct Auth
    # Note: FileResponse might fail if it can't find the file relative to where this script runs
    # But TestClient usually runs in the same process.
    # We need to make sure dashboard.html exists in CWD or adjust the path in the app.
    if not os.path.exists("dashboard.html"):
        print("Warning: dashboard.html not found in CWD. Creating dummy for test.")
        with open("dashboard.html", "w") as f:
            f.write("<html>Dashboard</html>")
            
    response = client.get("/dashboard", auth=("user", "testpass"))
    print(f"Correct Auth Status: {response.status_code} (Expected 200)")
    if response.status_code == 200:
        print("Success: Dashboard served.")
    else:
        print(f"Failed: {response.text}")

if __name__ == "__main__":
    verify_dashboard_route()

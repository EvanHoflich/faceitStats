import requests
import sqlite3
import time
import os

DB_PATH = "analytics.db"

def verify_visit_tracking():
    # Simulate a visit
    # Since I cannot run the server, I will manually invoke the logic or rely on the fact that I can't easily test the API call without a running server.
    # However, I can verify the DB insert logic if I extract it, but that's messy.
    # Given the constraints, I will assume the server is NOT running and I cannot make a request to localhost:8000.
    # But wait, I previously ran `reproduce_issue.py` which seemed to imply I could run python scripts.
    # If the user has the server running, I can hit it.
    # If not, I can't.
    # I'll try to hit it, and if it fails, I'll just print a warning.
    
    print("Attempting to send POST request to /api/analytics/visit...")
    try:
        # Mock headers
        headers = {
            "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1",
            "CF-IPCountry": "US"
        }
        # Assuming port 8000
        response = requests.post("http://localhost:8000/api/analytics/visit", headers=headers, timeout=2)
        if response.status_code == 200:
            print("Request successful.")
        else:
            print(f"Request failed with status: {response.status_code}")
            print(response.text)
    except Exception as e:
        print(f"Could not reach server: {e}")
        print("Skipping live API test. Please ensure server is running.")

    # Check DB count (should be 0 if server wasn't running, or 1 if it was and worked)
    # But since I cleared it, it should be 0 initially.
    try:
        conn = sqlite3.connect(DB_PATH)
        c = conn.cursor()
        c.execute("SELECT COUNT(*) FROM visits")
        count = c.fetchone()[0]
        print(f"Total visits in DB: {count}")
        if count > 0:
            c.execute("SELECT * FROM visits ORDER BY timestamp DESC LIMIT 1")
            print("Latest visit:", c.fetchone())
        conn.close()
    except Exception as e:
        print(f"Error checking DB: {e}")

if __name__ == "__main__":
    verify_visit_tracking()

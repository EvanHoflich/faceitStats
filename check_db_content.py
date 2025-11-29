import sqlite3
import os
import requests
import hashlib

DB_PATH = "analytics.db"

def check_db():
    if not os.path.exists(DB_PATH):
        print("DB not found")
        return

    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    
    print("--- Visits ---")
    try:
        c.execute("SELECT * FROM visits LIMIT 5")
        for row in c.fetchall():
            print(row)
    except Exception as e:
        print(e)

    print("\n--- Searches ---")
    try:
        c.execute("SELECT * FROM searches LIMIT 5")
        for row in c.fetchall():
            print(row)
    except Exception as e:
        print(e)

    print("\n--- Events ---")
    try:
        c.execute("SELECT * FROM events LIMIT 5")
        for row in c.fetchall():
            print(row)
    except Exception as e:
        print(e)
        
    conn.close()

def test_reset():
    # Simulate reset with cookie
    # We need to know the admin password to generate the hash
    pwd = "admin" # Default
    token = hashlib.sha256(pwd.encode()).hexdigest()
    
    cookies = {"admin_session": token}
    # Also need user_id cookie if it's required? No, reset_analytics only needs admin_session (via get_current_user_cookie)
    
    try:
        res = requests.post("http://localhost:8000/api/analytics/reset", cookies=cookies)
        print(f"\nReset Status: {res.status_code}")
        print(res.text)
    except Exception as e:
        print(f"\nReset Failed: {e}")

if __name__ == "__main__":
    check_db()
    test_reset() # Uncomment to test reset

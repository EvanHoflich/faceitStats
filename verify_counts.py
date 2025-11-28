import sqlite3
import os
import hashlib
from datetime import datetime, timezone

DB_PATH = "analytics.db"

def verify_counting_logic():
    # Setup test DB
    if os.path.exists("test_analytics.db"):
        os.remove("test_analytics.db")
    
    conn = sqlite3.connect("test_analytics.db")
    c = conn.cursor()
    c.execute('''CREATE TABLE visits 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, 
                  timestamp TEXT, 
                  ip_hash TEXT, 
                  country TEXT, 
                  device TEXT)''')
    
    # Insert duplicate visits for same user
    timestamp = datetime.now(timezone.utc).isoformat()
    ip_hash = "user1_hash"
    c.execute("INSERT INTO visits (timestamp, ip_hash, country, device) VALUES (?, ?, ?, ?)", (timestamp, ip_hash, "NZ", "desktop"))
    c.execute("INSERT INTO visits (timestamp, ip_hash, country, device) VALUES (?, ?, ?, ?)", (timestamp, ip_hash, "NZ", "desktop"))
    c.execute("INSERT INTO visits (timestamp, ip_hash, country, device) VALUES (?, ?, ?, ?)", (timestamp, ip_hash, "NZ", "desktop"))
    
    # Insert another user
    ip_hash2 = "user2_hash"
    c.execute("INSERT INTO visits (timestamp, ip_hash, country, device) VALUES (?, ?, ?, ?)", (timestamp, ip_hash2, "US", "mobile"))
    
    conn.commit()
    
    print("Testing Counting Logic...")
    
    # Test Country Count (Should be 1 for NZ, not 3)
    c.execute("SELECT country, COUNT(DISTINCT ip_hash) FROM visits GROUP BY country")
    rows = c.fetchall()
    print("Country Counts:", rows)
    for r in rows:
        if r[0] == "NZ" and r[1] == 1:
            print("PASS: NZ count is 1 (unique user)")
        elif r[0] == "NZ":
            print(f"FAIL: NZ count is {r[1]} (expected 1)")
            
    # Test Device Count
    c.execute("SELECT device, COUNT(DISTINCT ip_hash) FROM visits GROUP BY device")
    rows = c.fetchall()
    print("Device Counts:", rows)
    
    conn.close()
    if os.path.exists("test_analytics.db"):
        os.remove("test_analytics.db")

if __name__ == "__main__":
    verify_counting_logic()

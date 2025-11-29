import asyncio
import sqlite3
import json
from datetime import datetime, timezone
import faceit_api

async def debug_state():
    print("--- Debugging Full State ---")
    
    # 1. Check Database Content
    conn = sqlite3.connect(faceit_api.ANALYTICS_DB_PATH)
    c = conn.cursor()
    
    print("\n[Database: Events Table (Last 5)]")
    c.execute("SELECT timestamp, type, details, device, user_id FROM events ORDER BY timestamp DESC LIMIT 5")
    events = c.fetchall()
    for e in events:
        print(e)
        
    print("\n[Database: Visits Table (Last 5)]")
    c.execute("SELECT timestamp, device, user_id FROM visits ORDER BY timestamp DESC LIMIT 5")
    visits = c.fetchall()
    for v in visits:
        print(v)
        
    conn.close()
    
    # 2. Check API Response Logic
    print("\n[API Response Logic]")
    try:
        # Mocking dependency isn't easy here, so we'll just call the function and catch the error if dependency fails
        # Or better, we just run the queries that analytics_stats runs
        
        days = 30
        cutoff_date = (datetime.now(timezone.utc) - faceit_api.timedelta(days=days)).isoformat()
        conn = sqlite3.connect(faceit_api.ANALYTICS_DB_PATH)
        c = conn.cursor()
        
        c.execute("SELECT COUNT(*) FROM events WHERE type = 'Search' AND timestamp >= ?", (cutoff_date,))
        total_searches = c.fetchone()[0]
        print(f"Calculated Total Searches: {total_searches}")
        
        c.execute("SELECT COUNT(*) FROM events WHERE type = 'Leaderboard View' AND timestamp >= ?", (cutoff_date,))
        leaderboard_views = c.fetchone()[0]
        print(f"Calculated Leaderboard Views: {leaderboard_views}")
        
        conn.close()
        
    except Exception as e:
        print(f"Error checking API logic: {e}")

if __name__ == "__main__":
    asyncio.run(debug_state())

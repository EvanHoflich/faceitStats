import asyncio
import sqlite3
from unittest.mock import MagicMock
from fastapi import Request, BackgroundTasks
import faceit_api
from pydantic import BaseModel

# Mock Request
class MockRequest:
    def __init__(self, headers, cookies, client_host):
        self.headers = headers
        self.cookies = cookies
        self.client = MagicMock()
        self.client.host = client_host

async def test_counters_and_device():
    print("Testing counters and device detection...")
    
    # 1. Test Leaderboard View (via new endpoint logic)
    # We can't call the endpoint directly easily without full FastAPI setup, 
    # but we can call track_event which is what the endpoint does.
    
    mock_req_mobile = MockRequest(
        headers={"user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1"},
        cookies={"user_id": "test-counter-user"},
        client_host="127.0.0.1"
    )
    
    # Mock BackgroundTasks
    class MockBackgroundTasks(BackgroundTasks):
        def add_task(self, func, *args, **kwargs):
            print(f"Adding background task: {func.__name__} args={args}")
            func(*args, **kwargs)
            
    mock_bg = MockBackgroundTasks()
    
    # Track Leaderboard View (Mobile)
    print("Tracking Leaderboard View (Mobile)...")
    faceit_api.track_event("Leaderboard View", "EU", mock_req_mobile, mock_bg)
    
    # Track Search (Desktop)
    mock_req_desktop = MockRequest(
        headers={"user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.114 Safari/537.36"},
        cookies={"user_id": "test-counter-user"},
        client_host="127.0.0.1"
    )
    print("Tracking Search (Desktop)...")
    faceit_api.track_event("Search", "s1mple", mock_req_desktop, mock_bg)
    
    # Verify DB
    conn = sqlite3.connect(faceit_api.ANALYTICS_DB_PATH)
    c = conn.cursor()
    
    # Check Leaderboard View
    c.execute("SELECT device FROM events WHERE type='Leaderboard View' AND user_id='test-counter-user' ORDER BY timestamp DESC LIMIT 1")
    lb_row = c.fetchone()
    if lb_row and lb_row[0] == "Mobile":
        print("PASS: Leaderboard View logged as Mobile")
    else:
        print(f"FAIL: Leaderboard View log failed. Got: {lb_row}")
        
    # Check Search
    c.execute("SELECT device FROM events WHERE type='Search' AND user_id='test-counter-user' ORDER BY timestamp DESC LIMIT 1")
    search_row = c.fetchone()
    if search_row and search_row[0] == "Desktop":
        print("PASS: Search logged as Desktop")
    else:
        print(f"FAIL: Search log failed. Got: {search_row}")
        
    # Check Counters via analytics_stats
    # We need to mock get_current_user_cookie or just call the logic inside
    # Since analytics_stats is async and depends on DB, we can just call it if we mock the dependency or bypass it.
    # But wait, analytics_stats takes a dependency. We can't easily call it directly without mocking that.
    # Instead, let's just query the DB directly to verify counts incremented.
    
    c.execute("SELECT COUNT(*) FROM events WHERE type='Leaderboard View'")
    lb_count = c.fetchone()[0]
    print(f"Total Leaderboard Views in DB: {lb_count}")
    
    c.execute("SELECT COUNT(*) FROM events WHERE type='Search'")
    search_count = c.fetchone()[0]
    print(f"Total Searches in DB: {search_count}")
    
    if lb_count > 0 and search_count > 0:
        print("PASS: Counters are non-zero")
    else:
        print("FAIL: Counters are zero")

    conn.close()

if __name__ == "__main__":
    asyncio.run(test_counters_and_device())

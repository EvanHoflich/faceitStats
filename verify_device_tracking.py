import sqlite3
import os
import asyncio
from unittest.mock import MagicMock
from fastapi import Request, BackgroundTasks
import faceit_api

DB_PATH = "analytics.db"

def verify_schema():
    print("Verifying schema...")
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("PRAGMA table_info(events)")
    columns = [row[1] for row in c.fetchall()]
    conn.close()
    
    if "device" in columns:
        print("PASS: device column exists in events table")
    else:
        print("FAIL: device column MISSING in events table")

async def test_event_device_tracking():
    print("\nTesting event tracking with device...")
    
    # Mock Request
    mock_request = MagicMock(spec=Request)
    mock_request.client.host = "127.0.0.1"
    mock_request.headers = {"user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1"}
    mock_request.cookies = {"user_id": "test-device-user"}
    
    # Mock BackgroundTasks
    class MockBackgroundTasks(BackgroundTasks):
        def add_task(self, func, *args, **kwargs):
            print(f"Adding background task: {func.__name__} with args: {args}")
            func(*args, **kwargs)

    mock_bg = MockBackgroundTasks()
    
    # Call track_event
    faceit_api.track_event("TestEvent", "DeviceCheck", mock_request, mock_bg)
    
    # Verify DB
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("SELECT device FROM events WHERE user_id='test-device-user' ORDER BY timestamp DESC LIMIT 1")
    row = c.fetchone()
    conn.close()
    
    if row and row[0] == "Mobile":
        print(f"PASS: Device correctly logged as '{row[0]}'")
    else:
        print(f"FAIL: Device log failed. Got: {row}")

if __name__ == "__main__":
    # Run migration first (simulating app startup)
    faceit_api.migrate_db()
    
    verify_schema()
    asyncio.run(test_event_device_tracking())

import asyncio
from fastapi import Request, BackgroundTasks, Response
from unittest.mock import MagicMock
import faceit_api
import sqlite3
import os

# Mock Request
mock_request = MagicMock(spec=Request)
mock_request.client.host = "127.0.0.1"
mock_request.headers = {"User-Agent": "TestAgent"}
mock_request.url.hostname = "localhost"
mock_request.cookies = {}

# Mock BackgroundTasks
class MockBackgroundTasks(BackgroundTasks):
    def add_task(self, func, *args, **kwargs):
        print(f"Adding background task: {func.__name__}")
        func(*args, **kwargs)

mock_bg = MockBackgroundTasks()
mock_response = MagicMock(spec=Response)

async def test_tracking():
    print("Testing track_visit...")
    try:
        # Call the function
        res = await faceit_api.track_visit(mock_request, mock_bg, mock_response, user_id=None)
        print(f"Result: {res}")
        
        # Check DB
        conn = sqlite3.connect(faceit_api.ANALYTICS_DB_PATH)
        c = conn.cursor()
        c.execute("SELECT * FROM visits ORDER BY timestamp DESC LIMIT 1")
        row = c.fetchone()
        print(f"Latest Visit in DB: {row}")
        conn.close()
        
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    asyncio.run(test_tracking())

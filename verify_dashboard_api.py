from fastapi.testclient import TestClient
from faceit_api import app
import sys

client = TestClient(app)

def test_analytics_endpoint():
    print("Testing /api/analytics/stats endpoint...")
    try:
        response = client.get("/api/analytics/stats")
        
        if response.status_code != 200:
            print(f"FAILED: Expected status code 200, got {response.status_code}")
            print(f"Response: {response.text}")
            sys.exit(1)
            
        data = response.json()
        
        required_fields = ["active_users", "total_visits", "daily_users", "countries", "devices", "recent_searches", "recent_events", "users_list"]
        missing_fields = [field for field in required_fields if field not in data]
        
        if missing_fields:
            print(f"FAILED: Missing fields in response: {missing_fields}")
            sys.exit(1)
            
        print("SUCCESS: Endpoint returned 200 OK and all required fields.")
        print(f"Data keys: {list(data.keys())}")
        
    except Exception as e:
        print(f"FAILED: Exception occurred: {e}")
        sys.exit(1)

if __name__ == "__main__":
    test_analytics_endpoint()

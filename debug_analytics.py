import asyncio
import faceit_api
import sqlite3
from datetime import datetime, timezone

async def test_analytics():
    print("Testing analytics_stats...")
    try:
        # Mock active_users if needed, but it's global
        faceit_api.active_users = {}
        
        # Call the function
        res = await faceit_api.analytics_stats(days=30)
        print(f"Result Keys: {res.keys()}")
        print(f"Total Visits: {res['total_visits']}")
        print(f"Users List Count: {len(res['users_list'])}")
        if len(res['users_list']) > 0:
            print(f"First User: {res['users_list'][0]}")
        else:
            print("Users List is EMPTY")
            
    except Exception as e:
        print(f"Error: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    asyncio.run(test_analytics())

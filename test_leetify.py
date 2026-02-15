import requests
import os
from dotenv import load_dotenv
import json

load_dotenv()

LEETIFY_API_KEY = os.getenv("LEETIFY_API_KEY")
if not LEETIFY_API_KEY:
    print("LEETIFY_API_KEY not set")
    exit(1)

steam_id = "76561198065330315" # ropz

headers = {
    "Authorization": f"Bearer {LEETIFY_API_KEY}",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
}

url = "https://api-public.cs-prod.leetify.com/v3/profile"
print(f"Fetching {url} for {steam_id}")

try:
    response = requests.get(url, headers=headers, params={"id": steam_id}, timeout=10)
    print(f"Status: {response.status_code}")
    if response.status_code == 200:
        data = response.json()
        print("Keys in response:", data.keys())
        if "stats" in data:
            print("Stats:", json.dumps(data["stats"], indent=2))
        else:
            print("No 'stats' key found in response")
            # print(json.dumps(data, indent=2)) # Print full response if needed
    else:
        print(response.text)
except Exception as e:
    print(f"Error: {e}")

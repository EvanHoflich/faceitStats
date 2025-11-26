import requests
import json
import os
from dotenv import load_dotenv

load_dotenv()

# Use a known player ID for -iM (or search for it)
# -iM nickname.
# Search first
headers = {"Authorization": "Bearer " + os.environ.get("FACEIT_API_KEY", "")}
if not headers["Authorization"].endswith(" "):
    # If env var is missing, we might fail. But I can try without auth for unofficial API? 
    # Unofficial API doesn't need key usually.
    pass

nickname = "-iM"
# Get player ID from official API (needs key) or unofficial?
# Let's try unofficial search or just assume I can find it.
# Actually, I'll use the unofficial API to get stats directly if I had the ID.
# I'll use the official search to get ID.

api_key = os.environ.get("FACEIT_API_KEY")
if not api_key:
    print("No API KEY")
    exit(1)

headers = {"Authorization": f"Bearer {api_key}"}
resp = requests.get(f"https://open.faceit.com/data/v4/players?nickname={nickname}", headers=headers)
if resp.status_code != 200:
    print(f"Failed to get player: {resp.status_code} {resp.text}")
    exit(1)

player_id = resp.json()["player_id"]
print(f"Player ID: {player_id}")

# Now get unofficial stats
url = f"https://api.faceit.com/stats/v1/stats/time/users/{player_id}/games/cs2?page=0&size=5"
resp = requests.get(url)
if resp.status_code != 200:
    print(f"Failed to get stats: {resp.status_code} {resp.text}")
    exit(1)

data = resp.json()
if not data:
    print("No data")
    exit(1)

match = data[0]
print(json.dumps(match, indent=2))

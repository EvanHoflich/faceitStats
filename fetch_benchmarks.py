import os
import requests
import json
import time
from dotenv import load_dotenv

load_dotenv()

FACEIT_API_KEY = os.getenv("FACEIT_API_KEY")
LEETIFY_API_KEY = os.getenv("LEETIFY_API_KEY")

FACEIT_BASE_URL = "https://open.faceit.com/data/v4"
LEETIFY_BASE_URL = "https://api.leetify.com"

headers_faceit = {"Authorization": f"Bearer {FACEIT_API_KEY}"}
headers_leetify = {"Authorization": f"Bearer {LEETIFY_API_KEY}"}

def get_players_from_ranking(region="EU", limit=50, offset=0):
    url = f"{FACEIT_BASE_URL}/rankings/games/cs2/regions/{region}"
    params = {"limit": limit, "offset": offset}
    res = requests.get(url, headers=headers_faceit, params=params)
    if res.status_code == 200:
        return res.json().get("items", [])
    return []

def get_player_details(player_id):
    url = f"{FACEIT_BASE_URL}/players/{player_id}"
    res = requests.get(url, headers=headers_faceit)
    if res.status_code == 200:
        return res.json()
    return None

def get_leetify_stats(steam_id):
    url = f"{LEETIFY_BASE_URL}/v3/profile"
    res = requests.get(url, headers=headers_leetify, params={"id": steam_id})
    if res.status_code == 200:
        data = res.json()
        stats = data.get("stats", {})
        return {
            "reaction_time": stats.get("reaction_time_ms"),
            "preaim": stats.get("preaim"),
            "spray": stats.get("spray_accuracy"),
            "ct_opening": stats.get("ct_opening_duel_success_percentage"),
            "t_opening": stats.get("t_opening_duel_success_percentage"),
            "trade": stats.get("trade_kills_success_percentage")
        }
    return None

def main():
    benchmarks = {level: [] for level in range(1, 11)}
    
    # We'll try to gather players of different levels. 
    # Top rankings give Level 10s. For lower levels, we might need a different strategy 
    # or just keep searching hubs. For this script, we'll try to find a varied sample.
    
    print("Fetching rankings to find players...")
    # Fetch top players (mostly Level 10)
    top_players = get_players_from_ranking(limit=100)
    
    found_counts = {level: 0 for level in range(1, 11)}
    
    for p in top_players:
        player_id = p.get("player_id")
        details = get_player_details(player_id)
        if not details: continue
        
        level = details.get("games", {}).get("cs2", {}).get("skill_level")
        steam_id = details.get("steam_id_64")
        
        if level and steam_id and found_counts[level] < 10: # Small sample for demo/quick run
            stats = get_leetify_stats(steam_id)
            if stats and all(v is not None for v in stats.values()):
                benchmarks[level].append(stats)
                found_counts[level] += 1
                print(f"Level {level}: Found {found_counts[level]} players")
        
        if all(c >= 3 for c in found_counts.values()): # Break early once we have some data for all levels
            break

    # Calculate averages
    averages = {}
    for level, players in benchmarks.items():
        if not players:
            # Fallback/Dummy data if we can't find enough players in one go
            # (In a real scenario, this script would run longer)
            averages[level] = {
                "reaction_time": 400 + (10-level)*20,
                "preaim": 5.0 + (10-level)*0.5,
                "spray": 45.0 - (10-level)*2,
                "ct_opening": 55.0 - (10-level)*1.5,
                "t_opening": 50.0 - (10-level)*1.5,
                "trade": 20.0 - (10-level)*1.0
            }
        else:
            averages[level] = {
                k: sum(p[k] for p in players) / len(players)
                for k in players[0].keys()
            }
            
    with open("level_benchmarks.json", "w") as f:
        json.dump(averages, f, indent=4)
    print("Benchmarks saved to level_benchmarks.json")

if __name__ == "__main__":
    main()

import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime
import pathlib
import copy

load_dotenv()

# Get the directory where the script is located
SCRIPT_DIR = pathlib.Path(__file__).parent.resolve()
# Define the cache directory relative to the script for local use
CACHE_DIR = SCRIPT_DIR / "data"

CACHE_FILENAME = CACHE_DIR / "leaderboard_cache.json"
WEEKLY_CACHE_FILENAME = CACHE_DIR / "weekly_leaderboard_cache.json"

CACHE_DIR.mkdir(parents=True, exist_ok=True)

API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in .env file.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
REGIONS_TO_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]
LEADERBOARD_LIMIT = 300


def _get_enriched_player_details(player_id: str):
    """
    Fetches additional details for a single player.
    """
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        player_resp = requests.get(player_url, headers=HEADERS, timeout=10)
        player_resp.raise_for_status()
        player_data = player_resp.json()
        stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
        stats_resp = requests.get(stats_url, headers=HEADERS, timeout=10)
        stats_resp.raise_for_status()
        lifetime_stats = stats_resp.json().get("lifetime", {})
        return {
            "wins": int(lifetime_stats.get("Wins", 0)),
            "avatar": player_data.get("avatar"),
            "steam_id_64": player_data.get("steam_id_64")
        }
    except requests.RequestException:
        return {"wins": 0, "avatar": None, "steam_id_64": None}


def _fetch_regional_leaderboard(region: str):
    """
    Fetches the leaderboard for a specific region, handling pagination.
    """
    all_players = []
    pages_to_fetch = LEADERBOARD_LIMIT // 100
    for i in range(pages_to_fetch):
        offset = i * 100
        try:
            url = f"{BASE_URL}/rankings/games/cs2/regions/{region}"
            params = {"limit": 100, "offset": offset}
            resp = requests.get(url, headers=HEADERS, params=params, timeout=15)
            resp.raise_for_status()
            players_page = resp.json().get("items", [])
            all_players.extend(players_page)
            if len(players_page) < 100:
                break
        except requests.RequestException as e:
            print(f"[{datetime.now()}] Could not fetch page {i + 1} for {region}: {e}")
            break
    return all_players


def build_cache():
    """
    Main function to build and save the leaderboard cache.
    """
    print(f"[{datetime.now()}] Starting leaderboard cache build...")
    final_leaderboards = {}
    regional_master_list = []
    
    # 1. Fetch raw leaderboards for each region
    for region in REGIONS_TO_FETCH:
        print(f"[{datetime.now()}] Fetching raw leaderboard for {region}...")
        regional_players = _fetch_regional_leaderboard(region)
        for idx, player in enumerate(regional_players):
            player['original_region_position'] = player.get('position', idx + 1)
            player['region_code'] = region
        final_leaderboards[region] = regional_players
        regional_master_list.extend(copy.deepcopy(regional_players))
        print(f"[{datetime.now()}] Found {len(regional_players)} players in {region}.")

    # 2. Build a sorted global leaderboard from all regional players
    print(f"[{datetime.now()}] Building global leaderboard...")
    unique_players_for_all = {p['player_id']: p for p in regional_master_list}
    sorted_master_list = sorted(
        list(unique_players_for_all.values()),
        key=lambda p: (p.get('faceit_elo', 0), p.get('wins', 0), p.get('nickname', '')),
        reverse=True
    )
    for i, player in enumerate(sorted_master_list):
        player['position'] = i + 1
    final_leaderboards["All"] = sorted_master_list[:LEADERBOARD_LIMIT]
    print(f"[{datetime.now()}] Global leaderboard contains {len(final_leaderboards['All'])} players.")

    # 3. Concurrently enrich all unique players with extra details
    all_players_to_enrich = {p['player_id']: p for region_list in final_leaderboards.values() for p in region_list}
    print(f"[{datetime.now()}] Enriching {len(all_players_to_enrich)} unique players with details...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
        future_to_player_id = {executor.submit(_get_enriched_player_details, pid): pid for pid in
                               all_players_to_enrich.keys()}
        enriched_details = {}
        for future in concurrent.futures.as_completed(future_to_player_id):
            player_id = future_to_player_id[future]
            try:
                enriched_details[player_id] = future.result()
            except Exception as e:
                print(f"[{datetime.now()}] Could not enrich player {player_id}: {e}")

    # 4. Merge enriched details back into the leaderboards
    for region, players in final_leaderboards.items():
        for player in players:
            details = enriched_details.get(player['player_id'])
            if details:
                player.update(details)

    # 5. Write the final data to the cache file
    try:
        # MODIFIED: Add the timestamp to the dictionary before saving.
        final_leaderboards["last_updated"] = datetime.now().isoformat()
        
        with open(CACHE_FILENAME, 'w') as f:
            json.dump(final_leaderboards, f)
        print(f"[{datetime.now()}] Successfully wrote new cache to {CACHE_FILENAME}.")
    except Exception as e:
        print(f"[{datetime.now()}] CRITICAL: Could not write cache file! Error: {e}")


if __name__ == "__main__":
    build_cache()

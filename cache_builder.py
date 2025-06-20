import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime
import pathlib
import copy

# Use absolute paths to make the script runnable from anywhere
SCRIPT_DIR = pathlib.Path(__file__).parent.resolve()
CACHE_FILENAME = SCRIPT_DIR / "leaderboard_cache.json"
DOTENV_PATH = SCRIPT_DIR / ".env"
WEEKLY_CACHE_FILENAME = SCRIPT_DIR / "weekly_leaderboard_cache.json"

# Load environment variables from the specific .env file path
load_dotenv(dotenv_path=DOTENV_PATH)

# --- API Configuration ---
API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError(f"FACEIT_API_KEY not found. Please ensure it's in the .env file at {DOTENV_PATH}")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
REGIONS_TO_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]
LEADERBOARD_LIMIT = 300  # This is our desired total, not the per-request limit.


# --- Helper Functions ---
def _get_enriched_player_details(player_id: str):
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


# MODIFIED: This function now makes multiple paginated calls to get the full 300 players.
def _fetch_regional_leaderboard(region: str):
    """Fetches the top 300 players for a region by making multiple paginated calls."""
    all_players = []
    # Faceit API limit is 100 per call. We need 3 calls to get 300 players.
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
            # If a page returns less than 100 players, we've reached the end for that region.
            if len(players_page) < 100:
                break
        except requests.RequestException as e:
            print(f"[{datetime.now()}] Could not fetch page {i + 1} for {region}: {e}")
            break  # Stop if one page fails
    return all_players


# --- Main Caching Logic ---
def build_cache():
    print(f"[{datetime.now()}] Starting leaderboard cache build...")

    final_leaderboards = {}
    regional_master_list = []

    for region in REGIONS_TO_FETCH:
        print(f"[{datetime.now()}] Fetching raw leaderboard for {region}...")
        regional_players = _fetch_regional_leaderboard(region)
        for idx, player in enumerate(regional_players):
            # The 'position' from the API is already correct for the region.
            player['original_region_position'] = player.get('position', idx + 1)
            player['region_code'] = region

        final_leaderboards[region] = regional_players
        regional_master_list.extend(copy.deepcopy(regional_players))
        print(f"[{datetime.now()}] Found {len(regional_players)} players in {region}.")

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

    weekly_ranks = {}
    try:
        with open(WEEKLY_CACHE_FILENAME, 'r') as f:
            weekly_cache_data = json.load(f)
            for region, players in weekly_cache_data.items():
                weekly_ranks[region] = {p['player_id']: p['position'] for p in players}
        print(f"[{datetime.now()}] Successfully loaded weekly snapshot for rank comparison.")
    except (FileNotFoundError, json.JSONDecodeError):
        print(
            f"[{datetime.now()}] No valid weekly cache file found. Weekly changes will be calculated after the next snapshot.")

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

    for region, players in final_leaderboards.items():
        for player in players:
            details = enriched_details.get(player['player_id'])
            if details:
                player.update(details)
            last_pos = weekly_ranks.get(region, {}).get(player['player_id'])
            current_pos = player['position']
            if last_pos is not None:
                player['weekly_change'] = last_pos - current_pos
            else:
                player['weekly_change'] = None

    try:
        with open(CACHE_FILENAME, 'w') as f:
            json.dump(final_leaderboards, f)
        print(f"[{datetime.now()}] Successfully wrote new PURE cache to {CACHE_FILENAME}.")
    except Exception as e:
        print(f"[{datetime.now()}] CRITICAL: Could not write cache file! Error: {e}")


if __name__ == "__main__":
    build_cache()

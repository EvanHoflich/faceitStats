import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime
import pathlib
import copy
from tqdm import tqdm

load_dotenv()

# This path MUST match the Mount Path of the Persistent Disk on Render
CACHE_DIR = pathlib.Path("/var/data/cache")

CACHE_FILENAME = CACHE_DIR / "leaderboard_cache.json"
WEEKLY_CACHE_FILENAME = CACHE_DIR / "weekly_leaderboard_cache.json"

# Ensure the directory exists. This is safe to run even if it's already there.
CACHE_DIR.mkdir(parents=True, exist_ok=True)

API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in .env file.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
REGIONS_TO_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]
LEADERBOARD_LIMIT = 300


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


def _fetch_regional_leaderboard(region: str):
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
            tqdm.write(f"Could not fetch page {i + 1} for {region}: {e}")
            break
    return all_players


def build_cache():
    print(f"[{datetime.now()}] Starting leaderboard cache build...")
    final_leaderboards = {}
    regional_master_list = []

    # Setup for a single progress bar
    with tqdm(total=None, desc="Initializing...", bar_format="{l_bar}{bar} | [ETA: {remaining}]") as pbar:
        # Step 1: Fetching Regions
        pbar.set_description("Fetching Regions")
        for region in REGIONS_TO_FETCH:
            regional_players = _fetch_regional_leaderboard(region)
            for idx, player in enumerate(regional_players):
                player['original_region_position'] = player.get('position', idx + 1)
                player['region_code'] = region
            final_leaderboards[region] = regional_players
            regional_master_list.extend(copy.deepcopy(regional_players))

        # Step 2: Building Global Leaderboard
        pbar.set_description("Building Global Leaderboard")
        unique_players_for_all = {p['player_id']: p for p in regional_master_list}
        sorted_master_list = sorted(
            list(unique_players_for_all.values()),
            key=lambda p: (p.get('faceit_elo', 0), p.get('wins', 0), p.get('nickname', '')),
            reverse=True
        )
        for i, player in enumerate(sorted_master_list):
            player['position'] = i + 1
        final_leaderboards["All"] = sorted_master_list[:LEADERBOARD_LIMIT]

        # Step 3: Enriching Players
        all_players_to_enrich = {p['player_id']: p for region_list in final_leaderboards.values() for p in region_list}
        
        pbar.total = len(all_players_to_enrich)
        pbar.bar_format = "{l_bar}{bar} | {n_fmt}/{total_fmt} [ETA: {remaining}]"
        pbar.set_description(f"Enriching {len(all_players_to_enrich)} Players")
        
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
            future_to_player_id = {executor.submit(_get_enriched_player_details, pid): pid for pid in all_players_to_enrich.keys()}
            enriched_details = {}
            
            for future in concurrent.futures.as_completed(future_to_player_id):
                player_id = future_to_player_id[future]
                try:
                    enriched_details[player_id] = future.result()
                except Exception as e:
                    tqdm.write(f"Could not enrich player {player_id}: {e}")
                pbar.update(1)

    # Step 4: Finalizing data
    pbar.set_description("Finalizing data...")
    for region, players in final_leaderboards.items():
        for player in players:
            details = enriched_details.get(player['player_id'])
            if details:
                player.update(details)

    try:
        # THIS IS THE CRITICAL LINE THAT ADDS THE TIMESTAMP
        final_leaderboards["last_updated"] = datetime.now().isoformat()

        with open(CACHE_FILENAME, 'w') as f:
            json.dump(final_leaderboards, f)
        print(f"\n[{datetime.now()}] Cache build complete. Successfully wrote to {CACHE_FILENAME}.")
    except Exception as e:
        print(f"\n[{datetime.now()}] CRITICAL: Could not write cache file! Error: {e}")


if __name__ == "__main__":
    build_cache()

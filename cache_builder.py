import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime, timezone # 1. Import timezone
import pathlib
import copy
from tqdm import tqdm
import base64
import time

load_dotenv()

SCRIPT_DIR = pathlib.Path(__file__).parent.resolve()
CACHE_DIR = SCRIPT_DIR / "data"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in .env file.")

GITHUB_TOKEN = os.getenv("GITHUB_TOKEN")
GITHUB_REPO_OWNER = os.getenv("GITHUB_REPO_OWNER")
GITHUB_REPO_NAME = os.getenv("GITHUB_REPO_NAME")
GITHUB_BRANCH = os.getenv("GITHUB_BRANCH")
GITHUB_FILE_PATH = os.getenv("GITHUB_FILE_PATH")

if not all([GITHUB_TOKEN, GITHUB_REPO_OWNER, GITHUB_REPO_NAME, GITHUB_BRANCH, GITHUB_FILE_PATH]):
    raise ValueError("Missing one or more GitHub environment variables in .env file.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
REGIONS_TO_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]
LEADERBOARD_LIMIT = 1000


def _get_player_essentials(player_id: str):
    """
    Fetches essential details (avatar, steam_id) for a player.
    This is more reliable than the data from the leaderboard endpoint.
    """
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        player_resp = requests.get(player_url, headers=HEADERS, timeout=10)
        player_resp.raise_for_status()
        player_data = player_resp.json()
        
        time.sleep(0.3)
        
        return {
            "avatar": player_data.get("avatar"),
            "steam_id_64": player_data.get("steam_id_64")
        }
    except requests.RequestException:
        time.sleep(0.3)
        return {"avatar": None, "steam_id_64": None}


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


def upload_to_github(json_data, repo_owner, repo_name, file_path, branch, token):
    api_url = f"https://api.github.com/repos/{repo_owner}/{repo_name}/contents/{file_path}"
    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }

    resp = requests.get(api_url, headers=headers)
    sha = resp.json()['sha'] if resp.status_code == 200 else None

    payload = {
        'message': f'Update leaderboard cache ({datetime.now(timezone.utc).isoformat()})',
        'content': base64.b64encode(json_data.encode()).decode(),
        'branch': branch
    }
    if sha:
        payload['sha'] = sha

    put_resp = requests.put(api_url, headers=headers, json=payload)
    if put_resp.status_code in (200, 201):
        print(f"\n[{datetime.now(timezone.utc)}] Successfully uploaded cache to GitHub.")
    else:
        print(f"\n[{datetime.now(timezone.utc)}] Failed to upload cache to GitHub! {put_resp.status_code}: {put_resp.text}")


def build_cache():
    print(f"[{datetime.now(timezone.utc)}] Starting leaderboard cache build for Top {LEADERBOARD_LIMIT}...")
    final_leaderboards = {}
    regional_master_list = []

    with tqdm(total=len(REGIONS_TO_FETCH), desc="Fetching Regions") as pbar:
        for region in REGIONS_TO_FETCH:
            regional_players = _fetch_regional_leaderboard(region)
            for idx, player in enumerate(regional_players):
                player['original_region_position'] = player.get('position', idx + (pbar.n * 100) + 1)
                player['region_code'] = region
            final_leaderboards[region] = regional_players
            regional_master_list.extend(copy.deepcopy(regional_players))
            pbar.set_description(f"Fetched Top {len(regional_players)} for {region}")
            pbar.update(1)

    tqdm.write("Building Global Leaderboard...")
    unique_players_for_all = {p['player_id']: p for p in regional_master_list}
    sorted_master_list = sorted(
        list(unique_players_for_all.values()),
        key=lambda p: p.get('faceit_elo', 0),
        reverse=True
    )
    for i, player in enumerate(sorted_master_list):
        player['position'] = i + 1
    final_leaderboards["All"] = sorted_master_list[:LEADERBOARD_LIMIT]

    all_players_to_enrich = {p['player_id']: p for region_list in final_leaderboards.values() for p in region_list}

    pbar.total = len(all_players_to_enrich)
    pbar.bar_format = "{l_bar}{bar} | {n_fmt}/{total_fmt} [ETA: {remaining}]"
    pbar.set_description(f"Enriching {len(all_players_to_enrich)} player details")

    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
        future_to_player_id = {executor.submit(_get_player_essentials, pid): pid for pid in
                               all_players_to_enrich.keys()}
        enriched_details = {}

        for future in concurrent.futures.as_completed(future_to_player_id):
            player_id = future_to_player_id[future]
            try:
                enriched_details[player_id] = future.result()
            except Exception as e:
                tqdm.write(f"Could not enrich player {player_id}: {e}")
            pbar.update(1)

    pbar.set_description("Finalizing data...")
    for region, players in final_leaderboards.items():
        for player in players:
            details = enriched_details.get(player['player_id'])
            if details:
                player.update(details)

    try:
        # 2. Use timezone.utc to get the current time in GMT/UTC
        final_leaderboards["last_updated"] = datetime.now(timezone.utc).isoformat()
        json_data = json.dumps(final_leaderboards, indent=2)

        upload_to_github(
            json_data,
            repo_owner=GITHUB_REPO_OWNER,
            repo_name=GITHUB_REPO_NAME,
            file_path=GITHUB_FILE_PATH,
            branch=GITHUB_BRANCH,
            token=GITHUB_TOKEN
        )
    except Exception as e:
        print(f"\n[{datetime.now(timezone.utc)}] CRITICAL: Could not upload cache! Error: {e}")


if __name__ == "__main__":
    build_cache()

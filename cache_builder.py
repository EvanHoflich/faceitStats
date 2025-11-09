import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime, timezone
import pathlib
import copy
from tqdm import tqdm
import base64

load_dotenv(dotenv_path="/var/.env")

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


def _fetch_regional_leaderboard(region: str):
    """Fetches the basic player list from a region's leaderboard."""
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


def _fetch_player_details(player_data):
    """Fetches full player details (like avatar) for a given player ID and merges it."""
    player_id = player_data.get("player_id")
    if not player_id:
        player_data['avatar'] = ''
        return player_data

    try:
        url = f"{BASE_URL}/players/{player_id}"
        resp = requests.get(url, headers=HEADERS, timeout=10)
        resp.raise_for_status()
        details = resp.json()
        player_data['avatar'] = details.get('avatar', '')
    except requests.RequestException:
        player_data['avatar'] = ''

    return player_data


def upload_to_github(json_data, repo_owner, repo_name, file_path, branch, token):
    api_url = f"https://api.github.com/repos/{repo_owner}/{repo_name}/contents/{file_path}"
    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }

    resp = requests.get(api_url, headers=headers)
    sha = resp.json()['sha'] if resp.status_code == 200 else None

    # The timestamp in the commit message is also in UTC/GMT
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
        print(
            f"\n[{datetime.now(timezone.utc)}] Failed to upload cache to GitHub! {put_resp.status_code}: {put_resp.text}")


def build_cache():
    # All timestamps throughout the script are already in UTC/GMT
    print(f"[{datetime.now(timezone.utc)}] Starting leaderboard cache build for Top {LEADERBOARD_LIMIT}...")
    final_leaderboards = {}
    regional_master_list = []

    with tqdm(total=len(REGIONS_TO_FETCH), desc="Processing Regions") as pbar:
        for region in REGIONS_TO_FETCH:
            pbar.set_description(f"Fetching {region} leaderboard")
            regional_players_basic = _fetch_regional_leaderboard(region)

            regional_players_detailed = []
            with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
                future_to_player = {executor.submit(_fetch_player_details, player): player for player in
                                    regional_players_basic}

                for future in tqdm(concurrent.futures.as_completed(future_to_player), total=len(regional_players_basic),
                                   desc=f"Fetching Avatars for {region}"):
                    regional_players_detailed.append(future.result())

            # FIX: Re-sort the list by position, as concurrent execution disrupts the original order.
            regional_players_detailed.sort(key=lambda p: p.get('position', float('inf')))

            for idx, player in enumerate(regional_players_detailed):
                player['original_region_position'] = player.get('position', idx + 1)
                player['region_code'] = region

            final_leaderboards[region] = regional_players_detailed
            regional_master_list.extend(copy.deepcopy(regional_players_detailed))

            pbar.set_description(f"Processed {region}")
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

    tqdm.write("Finalizing and uploading data...")
    try:
        # This line already sets the timestamp in UTC (GMT)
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

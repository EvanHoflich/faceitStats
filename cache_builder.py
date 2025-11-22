import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime, timezone
import pathlib
from tqdm import tqdm
import time
import copy
import base64
import sys
import atexit

load_dotenv()

# --- Setup Directories ---
SCRIPT_DIR = pathlib.Path(__file__).parent.resolve()
CACHE_DIR = SCRIPT_DIR / "data"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
LOCK_FILE_PATH = CACHE_DIR / "cache_builder.lock"

# --- Load API Key ---
API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in .env file.")

# --- Load GitHub Variables ---
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN")
GITHUB_REPO_OWNER = os.getenv("GITHUB_REPO_OWNER")
GITHUB_REPO_NAME = os.getenv("GITHUB_REPO_NAME")
GITHUB_BRANCH = os.getenv("GITHUB_BRANCH")
GITHUB_FILE_PATH = os.getenv("GITHUB_FILE_PATH")

if not all([GITHUB_TOKEN, GITHUB_REPO_OWNER, GITHUB_REPO_NAME, GITHUB_BRANCH, GITHUB_FILE_PATH]):
    raise ValueError("Missing one or more GitHub environment variables in .env file.")

# --- Load Deploy Webhook ---
DEPLOY_WEBHOOK_URL = os.getenv("DEPLOY_WEBHOOK_URL")
if not DEPLOY_WEBHOOK_URL:
    raise ValueError("DEPLOY_WEBHOOK_URL not found in .env file.")

# --- API Constants ---
BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
RETRY_DELAY = 5
REGION_COOLDOWN = 10

# --- Script Configuration ---
REGIONS_TO_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]
LEADERBOARD_LIMIT = 1000
MAX_AVATAR_WORKERS = 5


def _fetch_regional_leaderboard(region: str, pbar: tqdm, pages_to_fetch: int):
    """Fetches the top {LEADERBOARD_LIMIT} players from a region's leaderboard with retries."""
    all_players = []

    try:
        for i in range(pages_to_fetch):
            pbar.set_description(f"Pages: {region} ({i + 1}/{pages_to_fetch})")

            offset = i * 100
            params = {"limit": 100, "offset": offset}
            url = f"{BASE_URL}/rankings/games/cs2/regions/{region}"

            for attempt in range(3):
                resp = requests.get(url, headers=HEADERS, params=params, timeout=15)

                if resp.status_code == 429:
                    time.sleep(RETRY_DELAY)
                    continue

                resp.raise_for_status()

                players_page = resp.json().get("items", [])
                all_players.extend(players_page)

                if len(players_page) < 100:
                    remaining_pages = pages_to_fetch - (i + 1)
                    if remaining_pages > 0:
                        pbar.update(remaining_pages)
                    break
                break
            else:
                remaining_pages = pages_to_fetch - (i + 1)
                if remaining_pages > 0:
                    pbar.update(remaining_pages)
                break

            if len(players_page) < 100:
                break

            pbar.update(1)
            time.sleep(1)

        current_page = (len(all_players) + 99) // 100
        if current_page == pages_to_fetch:
            pbar.update(1)


    except requests.RequestException:
        current_page = len(all_players) // 100
        remaining_pages = pages_to_fetch - current_page
        if remaining_pages > 0:
            pbar.update(remaining_pages)

    return all_players


def _fetch_player_details(player_data):
    """Fetches full player details (like avatar) for a given player ID."""
    player_id = player_data.get("player_id")
    if not player_id:
        player_data['avatar'] = ''
        return player_data

    try:
        url = f"{BASE_URL}/players/{player_id}"
        for attempt in range(3):
            resp = requests.get(url, headers=HEADERS, timeout=10)
            if resp.status_code == 429:
                time.sleep(RETRY_DELAY)
                continue
            resp.raise_for_status()
            details = resp.json()
            player_data['avatar'] = details.get('avatar', '')
            break
        else:
            player_data['avatar'] = ''
    except requests.RequestException:
        player_data['avatar'] = ''
    return player_data


def upload_to_github(json_data, repo_owner, repo_name, file_path, branch, token):
    """Uploads the JSON data string to the specified GitHub repo."""
    api_url = f"https://api.github.com/repos/{repo_owner}/{repo_name}/contents/{file_path}"
    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }
    sha = None
    try:
        resp = requests.get(api_url, headers=headers)
        if resp.status_code == 200:
            sha = resp.json().get('sha')
    except requests.RequestException:
        pass  # Silently fail

    payload = {
        'message': f'Update leaderboard cache ({datetime.now(timezone.utc).isoformat()})',
        'content': base64.b64encode(json_data.encode()).decode(),
        'branch': branch
    }
    if sha:
        payload['sha'] = sha

    try:
        put_resp = requests.put(api_url, headers=headers, json=payload)
        put_resp.raise_for_status()
        if put_resp.status_code in (200, 201):
            return True
        else:
            return False
    except requests.RequestException:
        return False


def trigger_deploy_webhook():
    """Sends a GET request to the deploy webhook URL with logging and headers."""
    url = DEPLOY_WEBHOOK_URL
    
    # 1. Add a timestamp to force the server to treat this as a new request (Cache busting)
    final_url = f"{url}?t={int(time.time())}"

    # 2. Add a User-Agent so the web server doesn't block python-requests
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
    }

    try:
        # Use tqdm.write so it prints cleanly above the progress bar
        tqdm.write(f"Triggering webhook: {url}...")
        
        resp = requests.get(final_url, headers=headers, timeout=30)
        
        if resp.status_code == 200:
            tqdm.write("Webhook success: Server triggered update.")
        else:
            tqdm.write(f"Webhook Warning: Server returned status {resp.status_code}")
            
    except requests.RequestException as e:
        # 3. Print the actual error if it fails
        tqdm.write(f"Webhook Error: {e}")


def build_cache():
    final_leaderboards = {}
    all_regional_players_basic = {}
    total_players_found = 0

    pages_per_region = LEADERBOARD_LIMIT // 100
    if LEADERBOARD_LIMIT % 100 != 0:
        pages_per_region += 1

    total_pages = len(REGIONS_TO_FETCH) * pages_per_region
    max_total_players = len(REGIONS_TO_FETCH) * LEADERBOARD_LIMIT
    total_work = total_pages + max_total_players

    with tqdm(total=total_work, desc="Starting...", unit="task") as pbar:
        # --- STAGE 1: Fetch all basic player lists ---
        for region in REGIONS_TO_FETCH:
            regional_players_basic = _fetch_regional_leaderboard(region, pbar, pages_per_region)

            if not regional_players_basic:
                continue

            all_regional_players_basic[region] = regional_players_basic
            total_players_found += len(regional_players_basic)

            if region != REGIONS_TO_FETCH[-1]:
                time.sleep(REGION_COOLDOWN)

        # --- STAGE 2: Fetch all avatars ---
        for region, regional_players_basic in all_regional_players_basic.items():
            pbar.set_description(f"Avatars: {region}")  # Update description

            regional_players_detailed = []
            with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_AVATAR_WORKERS) as executor:
                future_to_player = {executor.submit(_fetch_player_details, player): player for player in
                                    regional_players_basic}

                for future in concurrent.futures.as_completed(future_to_player):
                    regional_players_detailed.append(future.result())
                    pbar.update(1)

            regional_players_detailed.sort(key=lambda p: p.get('position', float('inf')))
            for idx, player in enumerate(regional_players_detailed):
                player['original_region_position'] = player.get('position', idx + 1)
                player['region_code'] = region
                player['position'] = player['original_region_position']

            final_leaderboards[region] = regional_players_detailed

        # --- STAGE 3: Build Global "All" Leaderboard ---
        pbar.set_description("Building 'All'...")
        all_players_map = {}
        for region_key, players_list in final_leaderboards.items():
            # Skip any non-list items, like a future 'last_updated' key
            if not isinstance(players_list, list):
                continue

            for player in players_list:
                player_id = player.get('player_id')
                if not player_id:
                    continue

                existing_player = all_players_map.get(player_id)

                if not existing_player:
                    # Add a copy so we don't modify the original regional entry
                    all_players_map[player_id] = copy.deepcopy(player)
                else:
                    # Player exists, check ELO and overwrite if current player is higher
                    existing_elo = existing_player.get('faceit_elo', 0)
                    current_elo = player.get('faceit_elo', 0)
                    if current_elo > existing_elo:
                        all_players_map[player_id] = copy.deepcopy(player)

        # Convert map back to list, sort by ELO
        global_leaderboard = list(all_players_map.values())
        global_leaderboard.sort(key=lambda p: p.get('faceit_elo', 0), reverse=True)

        global_leaderboard = global_leaderboard[:1000]  # Cap the list at 1000 players

        # Re-assign the global 'position'
        for i, player in enumerate(global_leaderboard):
            player['position'] = i + 1
            # The 'region_code' from their original list is preserved

        final_leaderboards['All'] = global_leaderboard

        players_not_found = max_total_players - total_players_found
        if players_not_found > 0:
            pbar.update(players_not_found)

        pbar.set_description("Finalizing...")

        try:
            final_leaderboards["last_updated"] = datetime.now(timezone.utc).isoformat()
            json_data = json.dumps(final_leaderboards, indent=2)

            upload_success = upload_to_github(
                json_data,
                repo_owner=GITHUB_REPO_OWNER,
                repo_name=GITHUB_REPO_NAME,
                file_path=GITHUB_FILE_PATH,
                branch=GITHUB_BRANCH,
                token=GITHUB_TOKEN
            )

            if upload_success:
                pbar.set_description("Waiting for GitHub...")
                # WAIT 5 SECONDS for GitHub to propagate the file before telling server to pull
                time.sleep(5) 
                
                pbar.set_description("Triggering deploy...")
                trigger_deploy_webhook()

            pbar.set_description("Cache build complete")

        except Exception:
            pass  # Silently fail

def cleanup_lock_file():
    """Ensure the lock file is removed on exit."""
    if LOCK_FILE_PATH.exists():
        try:
            LOCK_FILE_PATH.unlink()
        except OSError:
            pass


if __name__ == "__main__":
    if LOCK_FILE_PATH.exists():
        sys.exit(1)

    atexit.register(cleanup_lock_file)

    try:
        LOCK_FILE_PATH.touch()
        build_cache()

    except Exception:
        sys.exit(1)

    # --- Final Timestamp ---
    now = datetime.now()
    hour = now.strftime("%I").lstrip('0')
    rest = now.strftime(":%M%p %a %d %b")
    print(f"\nCode finished {hour}{rest}")

    sys.exit(0)

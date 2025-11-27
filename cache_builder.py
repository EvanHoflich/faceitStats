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
import traceback
from urllib3.util.retry import Retry

# --- Configuration & Setup ---

# 1. Try loading from the global server path (Raspberry Pi)
if not load_dotenv(dotenv_path="/var/.env"):
    # 2. If not found, look in the local directory (Laptop)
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
REGION_COOLDOWN = 1

# --- Script Configuration ---
REGIONS_TO_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]
LEADERBOARD_LIMIT = 1000
MAX_AVATAR_WORKERS = 10  # Balanced speed for Laptop & Pi

# --- OPTIMIZED SESSION SETUP ---
session = requests.Session()
retry_strategy = Retry(
    total=3,
    backoff_factor=0.2,
    status_forcelist=[429, 500, 502, 503, 504],
    allowed_methods=["HEAD", "GET", "OPTIONS"]
)
adapter = requests.adapters.HTTPAdapter(pool_connections=20, pool_maxsize=20, max_retries=retry_strategy)
session.mount("https://", adapter)
session.mount("http://", adapter)


def _fetch_regional_leaderboard_page(url, params):
    """Helper to fetch a single page."""
    try:
        resp = session.get(url, headers=HEADERS, params=params, timeout=15)
        if resp.status_code == 429:
            time.sleep(2)  # Manual sleep if rate limited
        resp.raise_for_status()
        return resp.json().get("items", [])
    except Exception:
        return []


def _fetch_regional_leaderboard(region: str, pbar: tqdm):
    """Fetches the top players for a region."""
    all_players = []
    pages_to_fetch = (LEADERBOARD_LIMIT // 100) + (1 if LEADERBOARD_LIMIT % 100 != 0 else 0)
    url = f"{BASE_URL}/rankings/games/cs2/regions/{region}"

    for i in range(pages_to_fetch):
        offset = i * 100
        params = {"limit": 100, "offset": offset}

        players_page = _fetch_regional_leaderboard_page(url, params)
        all_players.extend(players_page)

        pbar.update(1)

        if len(players_page) < 100:
            break

    return region, all_players


def _fetch_player_details(player_data):
    """Fetches full player details (avatar) for a given player ID."""
    player_id = player_data.get("player_id")
    if not player_id:
        player_data['avatar'] = ''
        return player_data

    try:
        url = f"{BASE_URL}/players/{player_id}"
        resp = session.get(url, headers=HEADERS, timeout=10)

        if resp.status_code == 429:
            time.sleep(1)

        resp.raise_for_status()
        details = resp.json()
        player_data['avatar'] = details.get('avatar', '')
    except Exception:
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
        resp = session.get(api_url, headers=headers)
        if resp.status_code == 200:
            sha = resp.json().get('sha')
    except requests.RequestException:
        pass

    payload = {
        'message': f'Update leaderboard cache ({datetime.now(timezone.utc).isoformat()})',
        'content': base64.b64encode(json_data.encode()).decode(),
        'branch': branch
    }
    if sha:
        payload['sha'] = sha

    try:
        put_resp = session.put(api_url, headers=headers, json=payload)
        put_resp.raise_for_status()
        return put_resp.status_code in (200, 201)
    except requests.RequestException:
        return False


def trigger_deploy_webhook():
    """Sends a GET request to the deploy webhook URL with logging and headers."""
    url = DEPLOY_WEBHOOK_URL
    final_url = f"{url}?t={int(time.time())}"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
    }

    try:
        tqdm.write(f"Triggering webhook...")
        resp = session.get(final_url, headers=headers, timeout=30)
        if resp.status_code == 200:
            tqdm.write("Webhook success: Server triggered update.")
        else:
            tqdm.write(f"Webhook Warning: Server returned status {resp.status_code}")
    except requests.RequestException as e:
        tqdm.write(f"Webhook Error: {e}")


def build_cache():
    final_leaderboards = {}

    # 1. Calculate Workload
    pages_per_region = (LEADERBOARD_LIMIT // 100) + (1 if LEADERBOARD_LIMIT % 100 != 0 else 0)
    total_pages = len(REGIONS_TO_FETCH) * pages_per_region
    max_total_players = len(REGIONS_TO_FETCH) * LEADERBOARD_LIMIT
    total_work = total_pages + max_total_players

    with tqdm(total=total_work, desc="Initializing...", unit="ops") as pbar:

        # --- STAGE 1: PARALLEL REGIONAL FETCHING ---
        pbar.set_description("Fetching Lists")
        all_regional_players_basic = {}

        with concurrent.futures.ThreadPoolExecutor(max_workers=len(REGIONS_TO_FETCH)) as executor:
            future_to_region = {
                executor.submit(_fetch_regional_leaderboard, region, pbar): region
                for region in REGIONS_TO_FETCH
            }

            for future in concurrent.futures.as_completed(future_to_region):
                region, players = future.result()
                all_regional_players_basic[region] = players

        # --- STAGE 2: MASSIVE AVATAR FETCHING ---
        pbar.set_description("Fetching Avatars")

        all_tasks = []
        for region, players in all_regional_players_basic.items():
            for player in players:
                player['_temp_region'] = region
                all_tasks.append(player)

        processed_players = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_AVATAR_WORKERS) as executor:
            future_to_player = {executor.submit(_fetch_player_details, p): p for p in all_tasks}

            for future in concurrent.futures.as_completed(future_to_player):
                processed_players.append(future.result())
                pbar.update(1)

        # Re-distribute players back to their region lists
        for p in processed_players:
            region = p.pop('_temp_region')
            if region not in final_leaderboards:
                final_leaderboards[region] = []
            final_leaderboards[region].append(p)

        # Sort and assign positions for regional lists
        for region in final_leaderboards:
            final_leaderboards[region].sort(key=lambda p: p.get('position', float('inf')))
            for idx, player in enumerate(final_leaderboards[region]):
                player['original_region_position'] = player.get('position', idx + 1)
                player['region_code'] = region
                player['position'] = player['original_region_position']

        # --- STAGE 3: Build Global "All" Leaderboard ---
        pbar.set_description("Building 'All'")
        all_players_map = {}

        for region_key, players_list in final_leaderboards.items():
            for player in players_list:
                player_id = player.get('player_id')
                if not player_id: continue

                existing_player = all_players_map.get(player_id)

                if not existing_player:
                    all_players_map[player_id] = copy.deepcopy(player)
                else:
                    if player.get('faceit_elo', 0) > existing_player.get('faceit_elo', 0):
                        all_players_map[player_id] = copy.deepcopy(player)

        global_leaderboard = list(all_players_map.values())
        global_leaderboard.sort(key=lambda p: p.get('faceit_elo', 0), reverse=True)
        global_leaderboard = global_leaderboard[:1000]

        for i, player in enumerate(global_leaderboard):
            player['position'] = i + 1

        final_leaderboards['All'] = global_leaderboard

        # --- STAGE 4: Upload ---
        pbar.set_description("Uploading to GitHub")

        try:
            final_leaderboards["last_updated"] = datetime.now(timezone.utc).isoformat()
            json_data = json.dumps(final_leaderboards, indent=2)

            # Validate JSON before upload
            try:
                json.loads(json_data)
                tqdm.write(f"JSON Validation Passed. Size: {len(json_data)} bytes")
            except json.JSONDecodeError as e:
                tqdm.write(f"CRITICAL: Generated JSON is invalid! Aborting upload. Error: {e}")
                raise

            # Save locally first (so the API sees it immediately if running on the same machine)
            local_cache_path = CACHE_DIR / "leaderboard_cache.json"
            try:
                with open(local_cache_path, "w", encoding="utf-8") as f:
                    f.write(json_data)
                tqdm.write(f"Saved local cache to {local_cache_path}")
            except Exception as e:
                tqdm.write(f"Warning: Failed to save local cache: {e}")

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
                time.sleep(5)

                pbar.set_description("Triggering deploy...")
                trigger_deploy_webhook()

            pbar.set_description("Done")

        except Exception as e:
            tqdm.write(f"Upload failed: {e}")


def cleanup_lock_file():
    """Remove lock file if it exists."""
    if LOCK_FILE_PATH.exists():
        try:
            LOCK_FILE_PATH.unlink()
        except OSError:
            pass


if __name__ == "__main__":
    # 1. Check lock file
    if LOCK_FILE_PATH.exists():
        file_age = time.time() - LOCK_FILE_PATH.stat().st_mtime
        if file_age > 1200:
            print("Removing stale lock file.")
            cleanup_lock_file()
        else:
            print(f"❌ Lock file exists at {LOCK_FILE_PATH}.")
            print("Script is already running. Delete file manually to force run.")
            sys.exit(1)

    atexit.register(cleanup_lock_file)

    try:
        LOCK_FILE_PATH.touch()
        build_cache()

    except KeyboardInterrupt:
        # THIS CATCHES CTRL+C so you don't see the ugly error
        print("\n\n⚠️ Script stopped by user. Cleaning up...")
        cleanup_lock_file()
        sys.exit(0)

    except Exception:
        print("\n\n" + "!" * 30)
        print("CRITICAL CRASH DURING EXECUTION")
        print("!" * 30)
        traceback.print_exc()
        sys.exit(1)

    now = datetime.now()
    print(f"\nCode finished {now.strftime('%I').lstrip('0')}:{now.strftime('%M%p %a %d %b')}")
    sys.exit(0)

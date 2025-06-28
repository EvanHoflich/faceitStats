import os
import json
import requests
import concurrent.futures
from dotenv import load_dotenv
from datetime import datetime
from cachetools import TTLCache, cached
from typing import Optional, Dict, List

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse  # MODIFIED: Added FileResponse

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

load_dotenv()

limiter = Limiter(key_func=get_remote_address)
app = FastAPI()
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# MODIFIED: Point to a 'build' or 'public' directory where your static files will live.
# Render often uses a 'public' or similar directory after a build step.
# Ensure your static files (CSS, JS, images) are inside a 'static' subfolder within this directory.
app.mount("/static", StaticFiles(directory="static"), name="static")


API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
API_TIMEOUT = 10

# --- IMPORTANT NOTE FOR RENDER ---
# Render's free instances have an ephemeral filesystem. This means local files (like these caches)
# will be DELETED every time your server restarts or redeploys.
# For persistent caching, consider using a managed caching service like Render Redis.
# The current code will work, but the cache will be temporary.
CACHE_DIR = "data"
CACHE_FILENAME = os.path.join(CACHE_DIR, "leaderboard_cache.json")
WEEKLY_CACHE_FILENAME = os.path.join(CACHE_DIR, "weekly_leaderboard_cache.json")

match_cache = TTLCache(maxsize=2048, ttl=43200)
player_stats_cache = TTLCache(maxsize=512, ttl=300)


# --- Helper Functions (some refactored from existing endpoints) ---

@cached(match_cache)
def _get_match_details_for_player(match_id: str, player_id: str):
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = requests.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
        stats_resp.raise_for_status()
        stats_data = stats_resp.json()
        rounds = stats_data.get("rounds", [])
        if not rounds: return None
        match_info = rounds[0]
        map_name = match_info.get("round_stats", {}).get("Map", "Unknown Map")
        player_stats_obj = None
        for team in match_info.get("teams", []):
            for player in team.get("players", []):
                if player.get("player_id") == player_id:
                    player_stats_obj = player.get("player_stats", {})
                    break
            if player_stats_obj: break
        if not player_stats_obj: return None
        return {
            "mapName": map_name,
            "kills": int(player_stats_obj.get("Kills", 0)),
            "assists": int(player_stats_obj.get("Assists", 0)),
            "deaths": int(player_stats_obj.get("Deaths", 0)),
            "first_kills": int(player_stats_obj.get("First Kills", 0))
        }
    except requests.RequestException:
        return None


def get_player_level(player_id: str) -> int:
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        resp = requests.get(player_url, headers=HEADERS, timeout=API_TIMEOUT)
        if resp.ok:
            player_data = resp.json()
            return player_data.get("games", {}).get("cs2", {}).get("skill_level", 1)
        return 1
    except Exception:
        return 1


@cached(player_stats_cache)
def _get_player_stats_from_api(player_id: str):
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    resp = requests.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
    resp.raise_for_status()
    return resp.json()


def _get_global_rank(player_id: str) -> Optional[int]:
    try:
        rank_url = f"{BASE_URL}/rankings/games/cs2/players/{player_id}"
        rank_resp = requests.get(rank_url, headers=HEADERS, timeout=API_TIMEOUT)
        if rank_resp.ok:
            return rank_resp.json().get("position")
        return None
    except requests.RequestException:
        return None


# --- REFACTORED HELPER --- Logic from the /maps endpoint is now an internal function
def _get_map_stats_internal(player_id: str) -> List[Dict]:
    try:
        stats_data = _get_player_stats_from_api(player_id)
        segments = stats_data.get("segments", [])
        map_stats = [
            {"name": s.get("label").replace("de_", ""), "win_rate": int(s.get("stats", {}).get("Win Rate %", 0)),
             "matches": int(s.get("stats", {}).get("Matches", 0))}
            for s in segments if
            s.get("mode") == "5v5" and s.get("type") == "Map" and int(s.get("stats", {}).get("Matches", 0)) > 0
        ]
        map_stats.sort(key=lambda x: x["matches"], reverse=True)
        return map_stats[:5]
    except Exception:
        return []


# --- REFACTORED HELPER --- Logic from the /history endpoint is now an internal function
def _get_history_internal(player_id: str, offset: int = 0, limit: int = 10) -> List[Dict]:
    try:
        history_url = f"{BASE_URL}/players/{player_id}/history?game=cs2&offset={offset}&limit={limit}"
        history_resp = requests.get(history_url, headers=HEADERS, timeout=API_TIMEOUT)
        history_resp.raise_for_status()
        raw_matches = history_resp.json().get("items", [])
        if not raw_matches: return []
        processed_matches = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=limit) as executor:
            future_to_match = {executor.submit(_get_match_details_for_player, match.get("match_id"), player_id): match
                               for match in raw_matches}
            for future in concurrent.futures.as_completed(future_to_match):
                match = future_to_match[future]
                details = future.result()
                if not details: continue
                results = match.get("results", {})
                teams = match.get("teams", {})
                player_faction_key = next(
                    (k for k, v in teams.items() if any(p.get("player_id") == player_id for p in v.get("players", []))),
                    None)
                if not player_faction_key: continue
                processed_matches.append({
                    "matchId": match.get("match_id"),
                    "result": "Win" if results.get("winner") == player_faction_key else "Loss",
                    "date": match.get("finished_at"),
                    "eloChange": match.get("elo"),
                    "details": details
                })
        processed_matches.sort(key=lambda x: x["date"], reverse=True)
        return processed_matches
    except Exception:
        return []


# --- API Endpoints ---

# MODIFIED: Added root endpoint to serve the main HTML file
@app.get("/")
def read_root():
    return FileResponse('index.html')


# --- NEW AGGREGATOR ENDPOINT ---
@app.get("/player-profile/{nickname}")
@limiter.limit("15/minute")
def get_player_profile(nickname: str, request: Request):
    """
    This single endpoint fetches all required player data in one go by running
    API calls in parallel on the server.
    """
    try:
        # 1. Get base profile to find the player_id (this is the only blocking call)
        profile_url = f"{BASE_URL}/players?nickname={nickname}"
        profile_resp = requests.get(profile_url, headers=HEADERS, timeout=API_TIMEOUT)
        profile_resp.raise_for_status()
        profile = profile_resp.json()
        player_id = profile.get("player_id")

        if not player_id:
            raise HTTPException(status_code=404, detail=f"Could not resolve player ID for '{nickname}'.")

        # 2. Use a ThreadPoolExecutor to run all subsequent API calls in parallel
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
            # Submit all tasks to the executor
            future_stats = executor.submit(_get_player_stats_from_api, player_id)
            future_rank = executor.submit(_get_global_rank, player_id)
            future_maps = executor.submit(_get_map_stats_internal, player_id)
            future_history = executor.submit(_get_history_internal, player_id, limit=10)

            # 3. Get the results as they complete
            stats_data = future_stats.result()
            global_rank = future_rank.result()
            map_data = future_maps.result()
            history_data = future_history.result()

        # 4. Combine all data into a single response object
        lifetime = stats_data.get("lifetime", {})
        cs2_data = profile.get("games", {}).get("cs2", {})
        avatar = profile.get("avatar") or f"{str(request.base_url)}static/user.jpg"

        full_stats_payload = {
            "player_id": player_id, "nickname": profile.get("nickname"), "avatar": avatar,
            "country": profile.get("country"), "steam_id_64": profile.get("steam_id_64"),
            "Faceit Elo cs2": cs2_data.get("faceit_elo"), "Level in cs2": cs2_data.get("skill_level"),
            "global_rank": global_rank, "K/D Ratio": lifetime.get("Average K/D Ratio", "0"),
            "Headshots %": lifetime.get("Average Headshots %", "0"), "Win Rate %": lifetime.get("Win Rate %", "0"),
            "Matches": int(lifetime.get("Matches", 0)), "Wins": int(lifetime.get("Wins", 0)),
            "Longest Win Streak": int(lifetime.get("Longest Win Streak", 0)),
            "1v1 Win Rate": lifetime.get("1v1 Win Rate"), "Total 1v1 Wins": lifetime.get("Total 1v1 Wins"),
            "1v2 Win Rate": lifetime.get("1v2 Win Rate"), "Total 1v2 Wins": lifetime.get("Total 1v2 Wins"),
            "Penta Kills": lifetime.get("Penta Kills", "0"), "Quad Kills": lifetime.get("Quad Kills", "0"),
        }

        return {
            "stats": full_stats_payload,
            "maps": map_data,
            "history": history_data
        }

    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504, detail="Request to Faceit API timed out.")
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail=f"Player '{nickname}' not found on Faceit.")
        status_code = e.response.status_code if e.response else 500
        raise HTTPException(status_code=status_code, detail="An error occurred with the Faceit API.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"An unexpected server error occurred: {e}")


# --- Your Existing Endpoints (can be kept for other purposes or removed if now redundant) ---

@app.get("/stats/{nickname}")
@limiter.limit("15/minute")
def get_player(nickname: str, request: Request):
    try:
        profile_url = f"{BASE_URL}/players?nickname={nickname}"
        profile_resp = requests.get(profile_url, headers=HEADERS, timeout=API_TIMEOUT)
        profile_resp.raise_for_status()
        profile = profile_resp.json()
        player_id = profile.get("player_id")
        if not player_id:
            raise HTTPException(status_code=404, detail=f"Could not resolve player ID for '{nickname}'.")

        stats_data = _get_player_stats_from_api(player_id)
        global_rank = _get_global_rank(player_id)

        lifetime = stats_data.get("lifetime", {})
        cs2_data = profile.get("games", {}).get("cs2", {})
        avatar = profile.get("avatar") or f"{str(request.base_url)}static/user.jpg"
        return {
            "player_id": player_id, "nickname": profile.get("nickname"), "avatar": avatar,
            "country": profile.get("country"), "steam_id_64": profile.get("steam_id_64"),
            "Faceit Elo cs2": cs2_data.get("faceit_elo"), "Level in cs2": cs2_data.get("skill_level"),
            "global_rank": global_rank, "K/D Ratio": lifetime.get("Average K/D Ratio", "0"),
            "Headshots %": lifetime.get("Average Headshots %", "0"), "Win Rate %": lifetime.get("Win Rate %", "0"),
            "Matches": int(lifetime.get("Matches", 0)), "Wins": int(lifetime.get("Wins", 0)),
            "Longest Win Streak": int(lifetime.get("Longest Win Streak", 0)),
            "1v1 Win Rate": lifetime.get("1v1 Win Rate"),
            "Total 1v1 Wins": lifetime.get("Total 1v1 Wins"), "1v2 Win Rate": lifetime.get("1v2 Win Rate"),
            "Total 1v2 Wins": lifetime.get("Total 1v2 Wins"), "Penta Kills": lifetime.get("Penta Kills", "0"),
            "Quad Kills": lifetime.get("Quad Kills", "0"),
        }
    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504, detail="Request to Faceit API timed out.")
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail=f"Player '{nickname}' not found on Faceit.")
        status_code = e.response.status_code if e.response else 500
        raise HTTPException(status_code=status_code, detail="An error occurred with the Faceit API.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"An unexpected server error occurred: {e}")


@app.get("/player/{player_id}/stats/maps")
@limiter.limit("15/minute")
def get_player_map_stats(player_id: str, request: Request):
    # This endpoint now uses the internal helper function
    return _get_map_stats_internal(player_id)


@app.get("/player/{player_id}/history/matches")
@limiter.limit("15/minute")
def get_player_match_history_with_details(player_id: str, request: Request, offset: int = 0, limit: int = 10):
    # This endpoint now uses the internal helper function
    return _get_history_internal(player_id, offset, limit)


@app.get("/matches/{match_id}/scoreboard")
@limiter.limit("15/minute")
def get_match_scoreboard(match_id: str, request: Request):
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = requests.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
        stats_resp.raise_for_status()
        stats_data = stats_resp.json().get("rounds", [{}])[0]
        response = {"teams": []}
        all_players_from_match = [p for team in stats_data.get("teams", []) for p in team.get("players", [])]
        player_ids = [p.get("player_id") for p in all_players_from_match]
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
            levels = list(executor.map(get_player_level, player_ids))
        player_levels_map = dict(zip(player_ids, levels))
        sorted_teams = sorted(stats_data.get("teams", []),
                              key=lambda t: int(t.get("team_stats", {}).get("Team Win", 0)), reverse=True)
        for team_data in sorted_teams:
            team_stats_raw = team_data.get("team_stats", {})
            team_info = {"name": team_stats_raw.get("Team"), "score": int(team_stats_raw.get("Final Score", 0)),
                         "result": "Win" if team_stats_raw.get("Team Win") == "1" else "Loss",
                         "firstHalf": int(team_stats_raw.get("First Half Score", 0)),
                         "secondHalf": int(team_stats_raw.get("Second Half Score", 0)), "players": []}
            sorted_players = sorted(team_data.get("players", []),
                                    key=lambda p: int(p.get("player_stats", {}).get("Kills", 0)), reverse=True)
            for player_data in sorted_players:
                p_stats = player_data.get("player_stats", {})
                player_id = player_data.get("player_id")
                team_info["players"].append({"nickname": player_data.get("nickname"), "playerId": player_id,
                                             "level": player_levels_map.get(player_id, 1),
                                             "kills": int(p_stats.get("Kills", 0)),
                                             "assists": int(p_stats.get("Assists", 0)),
                                             "deaths": int(p_stats.get("Deaths", 0)),
                                             "kdRatio": float(p_stats.get("K/D Ratio", 0)),
                                             "krRatio": float(p_stats.get("K/R Ratio", 0)),
                                             "hsPercentage": int(p_stats.get("Headshots %", 0)),
                                             "mvps": int(p_stats.get("MVPs", 0)), "adr": p_stats.get("ADR")})
            response["teams"].append(team_info)
        return response
    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504, detail="Request for scoreboard to Faceit API timed out.")
    except requests.RequestException as e:
        raise HTTPException(status_code=e.response.status_code if e.response else 500,
                            detail="Could not fetch scoreboard data.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"An unexpected error occurred: {e}")


@app.get("/rankings/games/{game_id}/regions/{region}")
@limiter.limit("15/minute")
def get_game_rankings(request: Request, game_id: str, region: str, limit: int = 100, offset: int = 0):
    try:
        # MODIFIED: Ensure the cache directory exists before trying to read from it.
        if not os.path.exists(CACHE_DIR):
            os.makedirs(CACHE_DIR)
            
        with open(CACHE_FILENAME, 'r') as f:
            all_leaderboards = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        # On Render, this will happen on the first run or after a restart.
        # Returning an empty list or a specific message might be better than an error.
        # For now, we'll stick to the original logic of raising an error.
        raise HTTPException(status_code=503, detail="Leaderboard data file not found. It may need to be generated.")

    lookup_key = "All" if region.lower() == "all" else region.upper()
    current_region_data = all_leaderboards.get(lookup_key)

    if not current_region_data:
        raise HTTPException(status_code=404, detail=f"Region '{region}' not found in cache file.")

    weekly_ranks = {}
    try:
        with open(WEEKLY_CACHE_FILENAME, 'r') as f:
            weekly_cache_data = json.load(f)
            weekly_players = weekly_cache_data.get(lookup_key, [])
            weekly_ranks = {p['player_id']: p['position'] for p in weekly_players}
    except (FileNotFoundError, json.JSONDecodeError):
        pass

    for player in current_region_data:
        last_pos = weekly_ranks.get(player['player_id'])
        current_pos = player['position']
        if last_pos is not None:
            player['weekly_change'] = last_pos - current_pos
        else:
            player['weekly_change'] = None

    return current_region_data[offset: offset + limit]


@app.get("/suggest/players/{nickname}")
@limiter.limit("15/minute")
def suggest_players(nickname: str, request: Request, limit: int = 3):
    try:
        search_url = f"{BASE_URL}/search/players"
        params = {"nickname": nickname, "game": "cs2", "limit": limit}
        search_resp = requests.get(search_url, headers=HEADERS, params=params, timeout=API_TIMEOUT)
        search_resp.raise_for_status()
        search_data = search_resp.json()
        suggestions = []
        for player in search_data.get("items", []):
            if player.get("games", {}).get("cs2"):
                suggestions.append({"nickname": player.get("nickname"),
                                    "level": player.get("games", {}).get("cs2", {}).get("skill_level", 0),
                                    "avatar": player.get("avatar")})
        return suggestions
    except (requests.RequestException, Exception):
        return []


@app.get("/health")
def health_check():
    return {"status": "ok"}

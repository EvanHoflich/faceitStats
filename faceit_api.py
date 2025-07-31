import os
import json
import requests
import concurrent.futures
import urllib3
from dotenv import load_dotenv
from datetime import datetime, timezone
from cachetools import TTLCache, cached
from typing import Optional, Dict, List

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

# --- Configuration & Setup ---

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
app.mount("/static", StaticFiles(directory="static"), name="static")

FACEIT_API_KEY = os.getenv("FACEIT_API_KEY")
STEAM_API_KEY = os.getenv("STEAM_API_KEY")
if not FACEIT_API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables.")
if not STEAM_API_KEY:
    raise ValueError("STEAM_API_KEY not found in environment variables.")

BASE_URL = "https://open.faceit.com/data/v4"
UNOFFICIAL_API_BASE_URL = "https://api.faceit.com/stats/v1/stats/time/users"
HEADERS = {"Authorization": f"Bearer {FACEIT_API_KEY}"}
API_TIMEOUT = 10
STATUS_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
}
CS2_APP_ID = "730"

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(BASE_DIR, "data")
CACHE_FILENAME = os.path.join(CACHE_DIR, "leaderboard_cache.json")
WEEKLY_CACHE_FILENAME = os.path.join(CACHE_DIR, "weekly_leaderboard_cache.json")

# --- Caches ---
match_cache = TTLCache(maxsize=2048, ttl=43200)
player_stats_cache = TTLCache(maxsize=512, ttl=300)
player_rank_cache = TTLCache(maxsize=512, ttl=300)
player_id_cache = TTLCache(maxsize=512, ttl=3600)
player_basic_info_cache = TTLCache(maxsize=1024, ttl=1800)
steam_status_cache = TTLCache(maxsize=512, ttl=60)


# --- Helper Functions ---

def find_player_in_cache(nickname: str) -> Optional[Dict]:
    if not os.path.exists(CACHE_FILENAME):
        return None
    try:
        with open(CACHE_FILENAME, 'r', encoding='utf-8') as f:
            cache_data = json.load(f)
        search_nickname = nickname.lower()
        for region, players in cache_data.items():
            for player in players:
                if player.get('nickname', '').lower() == search_nickname:
                    return {"global_rank": player.get("position"), "region": player.get("region_code")}
    except Exception:
        return None
    return None


@cached(player_id_cache)
def get_player_id(nickname: str) -> Dict:
    profile_url = f"{BASE_URL}/players?nickname={nickname}"
    profile_resp = requests.get(profile_url, headers=HEADERS, timeout=API_TIMEOUT)
    profile_resp.raise_for_status()
    profile = profile_resp.json()
    player_id = profile.get("player_id")
    if not player_id:
        raise HTTPException(status_code=404, detail=f"Could not resolve player ID for '{nickname}'.")
    return {
        "player_id": player_id,
        "nickname": profile.get("nickname"),
        "avatar": profile.get("avatar"),
        "country": profile.get("country"),
        "steam_id_64": profile.get("steam_id_64"),
        "cs2_level": profile.get("games", {}).get("cs2", {}).get("skill_level"),
        "cs2_elo": profile.get("games", {}).get("cs2", {}).get("faceit_elo"),
    }


@cached(steam_status_cache)
def get_steam_status(steam_id: str) -> dict:
    if not steam_id:
        return {"status": "offline", "status_text": "Offline"}

    try:
        steam_url = "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/"
        params = {"key": STEAM_API_KEY, "steamids": steam_id}
        response = requests.get(steam_url, params=params, timeout=API_TIMEOUT)
        response.raise_for_status()
        players = response.json().get("response", {}).get("players", [])

        if not players:
            return {"status": "offline", "status_text": "Offline"}

        player = players[0]

        if player.get("gameid") == CS2_APP_ID:
            return {"status": "ingame", "status_text": "In CS2 Game"}

        persona_state = player.get("personastate", 0)
        if persona_state > 0:
            return {"status": "online", "status_text": "Online"}
        else:
            return {"status": "offline", "status_text": "Offline"}

    except requests.RequestException:
        return {"status": "offline", "status_text": "Offline"}


@cached(match_cache)
def _get_match_stats_details(match_id: str, player_id: str):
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


@cached(player_basic_info_cache)
def get_player_basic_info(player_id: str) -> Dict:
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        resp = requests.get(player_url, headers=HEADERS, timeout=API_TIMEOUT)
        if resp.ok:
            data = resp.json()
            cs2_data = data.get("games", {}).get("cs2", {})
            return {
                "level": cs2_data.get("skill_level", 0),
                "avatar": data.get("avatar"),
                "country": data.get("country"),
            }
        return {"level": 0, "avatar": None, "country": None}
    except Exception:
        return {"level": 0, "avatar": None, "country": None}


@cached(player_stats_cache)
def _get_player_stats_from_api(player_id: str):
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    resp = requests.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
    resp.raise_for_status()
    return resp.json()


@cached(player_rank_cache)
def _get_global_rank(player_id: str) -> Optional[int]:
    try:
        rank_url = f"{BASE_URL}/rankings/games/cs2/players/{player_id}"
        rank_resp = requests.get(rank_url, headers=HEADERS, timeout=API_TIMEOUT)
        return rank_resp.json().get("position") if rank_resp.ok else None
    except requests.RequestException:
        return None


def _get_player_match_history_unofficial(player_id: str, offset: int = 0, limit: int = 10) -> List[Dict]:
    try:
        fetch_limit = limit + 1
        history_url = f"{UNOFFICIAL_API_BASE_URL}/{player_id}/games/cs2?size={fetch_limit}&page={offset // limit if limit > 0 else 0}"
        history_resp = requests.get(history_url, timeout=API_TIMEOUT)
        history_resp.raise_for_status()
        raw_matches = history_resp.json()
        if not raw_matches: return []

        with concurrent.futures.ThreadPoolExecutor(max_workers=limit) as executor:
            future_to_match_id = {
                executor.submit(_get_match_stats_details, m.get("matchId"), player_id): m.get("matchId") for m in
                raw_matches}
            stats_map = {future_to_match_id[f]: f.result() for f in concurrent.futures.as_completed(future_to_match_id)}

        processed_matches = []
        for i in range(min(limit, len(raw_matches))):
            match = raw_matches[i]
            stats_details = stats_map.get(match.get("matchId"))
            if not stats_details: continue

            elo = match.get("elo")
            elo_change = None
            result = "Unknown"

            if i + 1 < len(raw_matches):
                current_elo = match.get("elo")
                previous_elo = raw_matches[i + 1].get("elo")
                if current_elo is not None and previous_elo is not None:
                    try:
                        elo_change = int(current_elo) - int(previous_elo)
                    except (ValueError, TypeError):
                        pass

            if isinstance(elo_change, int):
                if elo_change > 0:
                    result = "Win"
                elif elo_change < 0:
                    result = "Loss"
                else:
                    result = "Draw"

            processed_matches.append({
                "matchId": match.get("matchId"),
                "result": result,
                "date": match.get("date"),
                "elo": elo,
                "eloChange": elo_change,
                "details": stats_details
            })

        return processed_matches
    except (requests.RequestException, Exception):
        return []


# --- API Endpoints ---

@app.get("/")
def read_root():
    return {"message": "Faceit Stats API is running!"}


@app.get("/api/status")
@limiter.limit("5/minute")
def get_api_status(request: Request):
    """Endpoint to get the live status of external game services."""

    def check_api_connectivity():
        """Checks if the app's own API key is valid and not rate-limited."""
        try:
            test_url = "https://open.faceit.com/data/v4/games?offset=0&limit=1"
            response = requests.get(test_url, headers=HEADERS, timeout=API_TIMEOUT)

            if response.status_code == 200:
                return "Operational"
            elif response.status_code == 401:
                return "Unauthorized"
            elif response.status_code == 429:
                return "Rate Limited"
            else:
                return "Error"
        except requests.RequestException:
            return "Error"

    def check_faceit_status():
        """Checks https://www.faceitstatus.com/ for detailed component status."""
        url = "https://www.faceitstatus.com/api/v2/summary.json"
        try:
            # Run the connectivity check at the same time as the status page check
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                future_status_page = executor.submit(requests.get, url, headers=STATUS_HEADERS, timeout=API_TIMEOUT)
                future_connectivity = executor.submit(check_api_connectivity)

                response = future_status_page.result()
                connectivity_status = future_connectivity.result()

            response.raise_for_status()
            data = response.json()

            components_to_show = {
                "Login": "Unknown",
                "Play": "Unknown",
                "Anti-cheat": "Unknown",
                "Subscriptions": "Unknown",
                "API Connectivity": connectivity_status
            }
            key_statuses = [connectivity_status.lower().replace(" ", "_")]

            for component in data.get('components', []):
                name = component.get('name', '')
                normalized_name = name.lower().replace('-', ' ')
                status_val = component.get('status', 'unknown')
                status_text = status_val.replace('_', ' ').title()

                found_key = None
                if "login" in normalized_name:
                    found_key = "Login"
                elif "play" in normalized_name:
                    found_key = "Play"
                elif "anti cheat" in normalized_name:
                    found_key = "Anti-cheat"
                elif "subscriptions" in normalized_name:
                    found_key = "Subscriptions"

                if found_key:
                    components_to_show[found_key] = status_text
                    key_statuses.append(status_val)

            overall_status = "operational"
            page_indicator = data.get("status", {}).get("indicator", "none")

            if page_indicator in ["critical", "major"] or connectivity_status in ["Unauthorized", "Error"]:
                overall_status = "down"
            elif page_indicator == "minor" or any(s not in ['operational', 'ok'] for s in key_statuses):
                overall_status = "degraded"

            return {"status": overall_status, "components": components_to_show}

        except Exception:
            # Fallback in case of error, still try to show connectivity
            connectivity_status = check_api_connectivity()
            # THIS IS THE CORRECTED LINE
            return {"status": "error", "components": {
                "Login": "Error", "Play": "Error", "Anti-cheat": "Error", "Subscriptions": "Error",
                "API Connectivity": connectivity_status
            }}

    def check_steam_status():
        """Checks the official Steam Web API server info."""
        url = "https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/"
        try:
            response = requests.get(url, headers=STATUS_HEADERS, timeout=API_TIMEOUT, verify=False)
            response.raise_for_status()
            data = response.json()

            response_data = data.get('response', data)
            if response_data and 'servertimestring' in response_data:
                return {"status": "operational", "message": "API is online and responsive."}
            else:
                return {"status": "down", "message": "API is unresponsive."}
        except Exception:
            return {"status": "error", "message": "Could not connect to Steam API."}

    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        future_faceit = executor.submit(check_faceit_status)
        future_steam = executor.submit(check_steam_status)
        faceit_status = future_faceit.result()
        steam_status = future_steam.result()

    return {"faceit": faceit_status, "steam": steam_status}


@app.get("/player/details/{nickname}")
@limiter.limit("15/minute")
def get_player_details(nickname: str, request: Request, offset: Optional[int] = None):
    try:
        basic_info = get_player_id(nickname)
        player_id = basic_info["player_id"]
        steam_id = basic_info.get("steam_id_64")

        if offset is not None:
            return _get_player_match_history_unofficial(player_id, offset, 5)

        rank_info_from_cache = find_player_in_cache(basic_info["nickname"])

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
            future_stats = executor.submit(_get_player_stats_from_api, player_id)
            future_rank_api = executor.submit(_get_global_rank, player_id)
            future_history = executor.submit(_get_player_match_history_unofficial, player_id, 0, 50)
            future_steam_status = executor.submit(get_steam_status, steam_id)

            stats_data = future_stats.result()
            global_rank_from_api = future_rank_api.result()
            history_data = future_history.result()
            steam_status = future_steam_status.result()

        map_elo_changes = {}
        for match in history_data:
            elo_change = match.get("eloChange")
            map_name = match.get("details", {}).get("mapName")
            if elo_change is not None and map_name:
                clean_map_name = map_name.replace("de_", "")
                if clean_map_name not in map_elo_changes:
                    map_elo_changes[clean_map_name] = {"gains": 0, "losses": 0}
                try:
                    elo_value = int(elo_change)
                    if elo_value > 0:
                        map_elo_changes[clean_map_name]["gains"] += elo_value
                    else:
                        map_elo_changes[clean_map_name]["losses"] += abs(elo_value)
                except (ValueError, TypeError):
                    continue

        lifetime = stats_data.get("lifetime", {})
        full_stats = {
            "K/D Ratio": lifetime.get("Average K/D Ratio", "0"),
            "Headshots %": lifetime.get("Average Headshots %", "0"),
            "Win Rate %": lifetime.get("Win Rate %", "0"),
            "Matches": int(lifetime.get("Matches", 0)),
            "Wins": int(lifetime.get("Wins", 0)),
            "Longest Win Streak": int(lifetime.get("Longest Win Streak", 0)),
            "1v1 Win Rate": lifetime.get("1v1 Win Rate"),
            "Total 1v1 Wins": lifetime.get("Total 1v1 Wins"),
            "1v2 Win Rate": lifetime.get("1v2 Win Rate"),
            "Total 1v2 Wins": lifetime.get("Total 1v2 Wins"),
        }

        segments = stats_data.get("segments", [])
        map_stats = [
            {"name": s.get("label").replace("de_", ""), "win_rate": int(s.get("stats", {}).get("Win Rate %", 0)),
             "matches": int(s.get("stats", {}).get("Matches", 0))}
            for s in segments if
            s.get("mode") == "5v5" and s.get("type") == "Map" and int(s.get("stats", {}).get("Matches", 0)) > 0
        ]
        map_stats.sort(key=lambda x: x["matches"], reverse=True)

        profile_data = {**basic_info}
        if rank_info_from_cache:
            profile_data.update(rank_info_from_cache)
        elif global_rank_from_api:
            profile_data["global_rank"] = global_rank_from_api
            profile_data["region"] = None

        profile_data["steam_status"] = steam_status

        return {
            "profile": profile_data,
            "stats": full_stats,
            "map_stats": map_stats[:5],
            "match_history": history_data,
            "map_elo_changes": map_elo_changes,
        }

    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504,
                            detail="The request to Faceit's services timed out. Please try again later.")
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail="Player does not exist.")
        else:
            raise HTTPException(status_code=502,
                                detail="A problem occurred while communicating with Faceit's services. Please try again later.")
    except Exception as e:
        raise HTTPException(status_code=500, detail="An unexpected internal server error occurred.")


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
            player_infos = list(executor.map(get_player_basic_info, player_ids))
        player_info_map = dict(zip(player_ids, player_infos))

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
                nickname = player_data.get("nickname")
                info = player_info_map.get(player_id, {"level": 0, "avatar": None, "country": None})
                rank_info = find_player_in_cache(nickname)

                player_json = {
                    "nickname": nickname,
                    "playerId": player_id,
                    "avatar": info.get("avatar"),
                    "level": info.get("level"),
                    "country": info.get("country"),
                    "kills": int(p_stats.get("Kills", 0)),
                    "assists": int(p_stats.get("Assists", 0)),
                    "deaths": int(p_stats.get("Deaths", 0)),
                    "kdRatio": float(p_stats.get("K/D Ratio", 0)),
                    "krRatio": float(p_stats.get("K/R Ratio", 0)),
                    "hsPercentage": int(p_stats.get("Headshots %", 0)),
                    "mvps": int(p_stats.get("MVPs", 0)),
                    "adr": p_stats.get("ADR")
                }
                if rank_info:
                    player_json["global_rank"] = rank_info.get("global_rank")
                    player_json["region"] = rank_info.get("region")
                team_info["players"].append(player_json)
            response["teams"].append(team_info)
        return response
    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504,
                            detail="The request for scoreboard data timed out. Please try again later.")
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail="Scoreboard data for this match could not be found.")
        else:
            raise HTTPException(status_code=502,
                                detail="A problem occurred while fetching scoreboard data from Faceit.")
    except Exception as e:
        raise HTTPException(status_code=500,
                            detail="An unexpected internal server error occurred while processing the scoreboard.")


@app.get("/rankings/games/{game_id}/regions/{region}")
@limiter.limit("15/minute")
def get_game_rankings(request: Request, game_id: str, region: str, limit: int = 100, offset: int = 0):
    try:
        with open(CACHE_FILENAME, 'r') as f:
            all_leaderboards = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        raise HTTPException(status_code=503,
                            detail="Leaderboard data is currently unavailable. Please try again in a few minutes.")

    last_updated_ts = all_leaderboards.get("last_updated")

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

    return {
        "players": current_region_data[offset: offset + limit],
        "last_updated": last_updated_ts
    }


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

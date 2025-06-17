import os
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import requests
from dotenv import load_dotenv
import concurrent.futures
from cachetools import TTLCache, cached
from typing import Optional, Dict, List
from datetime import datetime

# Load environment variables from .env file
load_dotenv()

app = FastAPI()

# --- Middleware Setup ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory="static"), name="static")

# --- API Configuration & Caching ---
API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables. Please create a .env file.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}

# --- Caching Setup ---
match_cache = TTLCache(maxsize=2048, ttl=43200)
player_stats_cache = TTLCache(maxsize=512, ttl=300)
master_leaderboard_cache = TTLCache(maxsize=1, ttl=600)
player_details_cache = TTLCache(maxsize=2048, ttl=3600)
leaderboard_data_cache = TTLCache(maxsize=128, ttl=3600)
leaderboard_history_cache = TTLCache(maxsize=10, ttl=604800)
# --- NEW: Cache for the new recent stats endpoint ---
recent_stats_cache = TTLCache(maxsize=512, ttl=900)  # Cache for 15 minutes

ALL_REGIONS_FOR_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]


# --- Internal Helper Functions ---
# --- MODIFIED: Helper now also returns 'first_kills' for entry count ---
@cached(match_cache)
def _get_match_details_for_player(match_id: str, player_id: str):
    """Fetches and caches detailed stats for a player from a specific match."""
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = requests.get(stats_url, headers=HEADERS, timeout=10)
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
    """Fetches a player's skill level."""
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        resp = requests.get(player_url, headers=HEADERS, timeout=5)
        if resp.ok:
            player_data = resp.json()
            return player_data.get("games", {}).get("cs2", {}).get("skill_level", 1)
        return 1
    except Exception:
        return 1


def _fetch_single_regional_leaderboard(region_code: str):
    """Fetches the leaderboard for a specific region directly from Faceit API."""
    try:
        url = f"{BASE_URL}/rankings/games/cs2/regions/{region_code}"
        params = {"limit": 1000}
        resp = requests.get(url, headers=HEADERS, params=params, timeout=15)
        resp.raise_for_status()
        return resp.json().get("items", [])
    except requests.RequestException as e:
        print(f"Could not fetch leaderboard for {region_code}: {e}")
        return []


@cached(master_leaderboard_cache)
def get_master_player_list():
    """Generates a master list of players by fetching all regional leaderboards."""
    print("Generating new master player list...")
    all_regional_players = []
    with concurrent.futures.ThreadPoolExecutor() as executor:
        future_to_region = {executor.submit(_fetch_single_regional_leaderboard, r): r for r in ALL_REGIONS_FOR_FETCH}
        for future in concurrent.futures.as_completed(future_to_region):
            region_code = future_to_region[future]
            regional_data = future.result()
            all_regional_players.extend([
                {**p, 'original_region_position': p.get('position', idx + 1), 'region_code': region_code}
                for idx, p in enumerate(regional_data)
            ])

    unique_players = {p['player_id']: p for p in all_regional_players}
    sorted_master_list = sorted(
        list(unique_players.values()),
        key=lambda p: (p.get('faceit_elo', 0), p.get('wins', 0), p.get('nickname', '')),
        reverse=True
    )

    for i, player in enumerate(sorted_master_list):
        player['position'] = i + 1

    return sorted_master_list


@cached(player_details_cache)
def _get_enriched_player_details(player_id: str):
    """Fetches detailed info (avatar, wins, steam_id) for a player to enrich leaderboard data."""
    try:
        stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
        stats_resp = requests.get(stats_url, headers=HEADERS, timeout=5)
        stats_resp.raise_for_status()
        lifetime_stats = stats_resp.json().get("lifetime", {})
        wins = int(lifetime_stats.get("Wins", 0))

        player_url = f"{BASE_URL}/players/{player_id}"
        player_resp = requests.get(player_url, headers=HEADERS, timeout=5)
        player_resp.raise_for_status()
        player_data = player_resp.json()
        avatar = player_data.get("avatar")
        steam_id_64 = player_data.get("steam_id_64")

        return {"wins": wins, "avatar": avatar, "steam_id_64": steam_id_64}
    except requests.RequestException:
        return {"wins": 0, "avatar": None, "steam_id_64": None}


@cached(leaderboard_data_cache)
def _generate_enriched_leaderboard(region: str, limit: int):
    """Fetches, enriches, and caches the leaderboard, including weekly rank change."""
    print(f"CACHE MISS: Generating new enriched leaderboard for region: {region} at {datetime.now()}")
    region_upper = region.upper()
    history_cache_key = f"history_{region_upper}"
    players_data_for_display = []

    if region_upper == "ALL":
        players_data_for_display = get_master_player_list()
    else:
        regional_players = _fetch_single_regional_leaderboard(region_upper)
        players_data_for_display = [
            {**p, 'original_region_position': p.get('position', idx + 1), 'region_code': region_upper}
            for idx, p in enumerate(regional_players)
        ]

    last_week_ranks: Dict[str, int] = leaderboard_history_cache.get(history_cache_key, {})
    players_to_process = players_data_for_display[:limit]
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
        future_to_player = {executor.submit(_get_enriched_player_details, p['player_id']): p for p in
                            players_to_process}
        for future in concurrent.futures.as_completed(future_to_player):
            player_summary_obj = future_to_player[future]
            try:
                enriched_data = future.result()
                player_summary_obj.update(enriched_data)
                last_pos = last_week_ranks.get(player_summary_obj['player_id'])
                player_summary_obj['weekly_change'] = last_pos - player_summary_obj[
                    'position'] if last_pos is not None else None
            except Exception as exc:
                print(f"Could not enrich data for {player_summary_obj['player_id']}: {exc}")
                player_summary_obj.update({"wins": 0, "avatar": None, "steam_id_64": None, "weekly_change": None})

    current_ranks_to_cache = {p['player_id']: p['position'] for p in players_data_for_display}
    leaderboard_history_cache[history_cache_key] = current_ranks_to_cache
    print(f"Updated history cache for {history_cache_key} with {len(current_ranks_to_cache)} players.")
    return players_to_process


# --- API Endpoints ---
@app.get("/stats/{nickname}")
def get_player(nickname: str, request: Request):
    """Fetches and returns the main stats for a given player nickname."""
    try:
        profile_url = f"{BASE_URL}/players?nickname={nickname}"
        profile_resp = requests.get(profile_url, headers=HEADERS)
        profile_resp.raise_for_status()
        profile = profile_resp.json()

        player_id = profile["player_id"]
        stats_data = _get_player_stats_from_api(player_id)
        lifetime = stats_data.get("lifetime", {})
        cs2_data = profile.get("games", {}).get("cs2", {})
        avatar = profile.get("avatar") or f"{str(request.base_url)}static/user.jpg"
        global_rank = _get_global_rank(player_id)

        # This endpoint now only returns stats that are reliable from this source.
        # Kills/Deaths/Entries are fetched from the new dedicated endpoint.
        return {
            "player_id": player_id,
            "nickname": profile.get("nickname"),
            "avatar": avatar,
            "country": profile.get("country"),
            "steam_id_64": profile.get("steam_id_64"),
            "Faceit Elo cs2": cs2_data.get("faceit_elo"),
            "Level in cs2": cs2_data.get("skill_level"),
            "global_rank": global_rank,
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
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail=f"Player '{nickname}' not found.")
        status_code = e.response.status_code if e.response else 500
        raise HTTPException(status_code=status_code, detail="Faceit API error.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"An unexpected error occurred: {e}")


# --- NEW: Dedicated endpoint for reliable combat stats ---
@app.get("/player/{player_id}/recent-performance-stats")
@cached(recent_stats_cache)
def get_recent_performance_stats(player_id: str):
    """Calculates total kills, deaths, and entry counts from the last 50 matches."""
    try:
        history_url = f"{BASE_URL}/players/{player_id}/history?game=cs2&offset=0&limit=50"
        history_resp = requests.get(history_url, headers=HEADERS, timeout=15)
        history_resp.raise_for_status()
        matches = history_resp.json().get("items", [])

        total_kills = 0
        total_deaths = 0
        total_entry_count = 0

        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
            future_to_match = {executor.submit(_get_match_details_for_player, match["match_id"], player_id): match for
                               match in matches}
            for future in concurrent.futures.as_completed(future_to_match):
                details = future.result()
                if details:
                    total_kills += details.get("kills", 0)
                    total_deaths += details.get("deaths", 0)
                    total_entry_count += details.get("first_kills", 0)

        return {
            "total_kills": total_kills,
            "total_deaths": total_deaths,
            "total_entry_count": total_entry_count,
            "matches_analyzed": len(matches)
        }
    except requests.RequestException as e:
        raise HTTPException(status_code=500, detail=f"Could not fetch recent match history: {e}")


@cached(player_stats_cache)
def _get_player_stats_from_api(player_id: str):
    """Internal function to fetch raw player stats from API, with caching."""
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    resp = requests.get(stats_url, headers=HEADERS, timeout=10)
    resp.raise_for_status()
    return resp.json()


def _get_global_rank(player_id: str) -> Optional[int]:
    """Helper to fetch a player's global rank."""
    try:
        rank_url = f"{BASE_URL}/rankings/games/cs2/players/{player_id}"
        rank_resp = requests.get(rank_url, headers=HEADERS, timeout=5)
        if rank_resp.ok:
            return rank_resp.json().get("position")
        return None
    except requests.RequestException:
        return None


@app.get("/player/{player_id}/stats/maps")
def get_player_map_stats(player_id: str):
    """Fetches and returns the top 5 most played maps for a given player."""
    try:
        stats_data = _get_player_stats_from_api(player_id)
        segments = stats_data.get("segments", [])
        map_stats = []
        for segment in segments:
            if segment.get("mode") == "5v5" and segment.get("type") == "Map":
                map_name = segment.get("label")
                stats = segment.get("stats", {})
                matches = int(stats.get("Matches", 0))
                if matches > 0:
                    map_stats.append({"name": map_name.replace("de_", ""), "win_rate": int(stats.get("Win Rate %", 0)),
                                      "matches": matches})
        map_stats.sort(key=lambda x: x["matches"], reverse=True)
        return map_stats[:5]
    except Exception:
        return []


@app.get("/player/{player_id}/history/matches")
def get_player_match_history_with_details(player_id: str, offset: int = 0, limit: int = 10):
    """Fetches a player's match history with additional match details."""
    history_url = f"{BASE_URL}/players/{player_id}/history?game=cs2&offset={offset}&limit={limit}"
    history_resp = requests.get(history_url, headers=HEADERS)
    if not history_resp.ok:
        raise HTTPException(status_code=history_resp.status_code, detail="Failed to fetch match history")
    raw_matches = history_resp.json().get("items", [])
    if not raw_matches: return []

    processed_matches = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=limit) as executor:
        future_to_match = {executor.submit(_get_match_details_for_player, match.get("match_id"), player_id): match for
                           match in raw_matches}
        for future in concurrent.futures.as_completed(future_to_match):
            match = future_to_match[future]
            try:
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
            except Exception as exc:
                print(f'Match {match.get("match_id")} generated an exception: {exc}')

    processed_matches.sort(key=lambda x: x["date"], reverse=True)
    return processed_matches


@app.get("/matches/{match_id}/scoreboard")
def get_match_scoreboard(match_id: str):
    """Fetches and returns the full scoreboard for a given match ID."""
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = requests.get(stats_url, headers=HEADERS)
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
    except requests.RequestException as e:
        raise HTTPException(status_code=e.response.status_code if e.response else 500,
                            detail="Could not fetch scoreboard data.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"An unexpected error occurred: {e}")


@app.get("/rankings/games/{game_id}/regions/{region}")
def get_game_rankings(request: Request, game_id: str, region: str, limit: int = 100):
    """Serves the regional leaderboard."""
    try:
        enriched_leaderboard = _generate_enriched_leaderboard(region.upper(), limit)
        return enriched_leaderboard
    except Exception as e:
        print(f"Error serving leaderboard for {region.upper()}: {e}")
        raise HTTPException(status_code=500, detail="An unexpected error occurred while fetching the leaderboard.")


@app.post("/leaderboard/prewarm-cache")
async def prewarm_leaderboard_cache():
    """Endpoint to trigger pre-warming of the master player list."""
    try:
        get_master_player_list()
        return {"message": "Master leaderboard cache pre-warmed successfully."}
    except Exception as e:
        print(f"Error during cache pre-warming: {e}")
        raise HTTPException(status_code=500, detail="Failed to pre-warm cache.")


@app.get("/suggest/players/{nickname}")
def suggest_players(nickname: str, limit: int = 3):
    """Searches for players with similar nicknames and returns suggestions."""
    try:
        search_url = f"{BASE_URL}/search/players"
        params = {"nickname": nickname, "game": "cs2", "limit": limit}
        search_resp = requests.get(search_url, headers=HEADERS, params=params, timeout=10)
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

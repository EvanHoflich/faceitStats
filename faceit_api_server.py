import os
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import requests
from dotenv import load_dotenv
import concurrent.futures
from cachetools import TTLCache, cached
from typing import Optional
from datetime import datetime, timedelta # Import timedelta for clearer cache management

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
# TTL values are in seconds
match_cache = TTLCache(maxsize=2048, ttl=43200)  # Match details cache for 12 hours
player_stats_cache = TTLCache(maxsize=512, ttl=300)  # Player stats cache for 5 minutes
master_leaderboard_cache = TTLCache(maxsize=1, ttl=600)  # Master leaderboard cache for 10 minutes (for the "All" tab combination)
player_details_cache = TTLCache(maxsize=2048, ttl=3600)  # Player details cache for 1 hour (used in enrichment)
# MODIFIED: Leaderboard data cache changed to 1 hour (3600 seconds)
leaderboard_data_cache = TTLCache(maxsize=128, ttl=3600)  # Regional/All leaderboard data for 1 hour

# List of regions to fetch for the combined "All" leaderboard
ALL_REGIONS_FOR_FETCH = ["EU", "NA", "SA", "OCE", "SEA"]


# --- Internal Helper Functions ---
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
    """
    Fetches the leaderboard for a specific region directly from Faceit API.
    The 'position' returned here is the player's rank within that specific region.
    """
    try:
        url = f"{BASE_URL}/rankings/games/cs2/regions/{region_code}"
        params = {"limit": 1000}  # Fetch up to 1000 players per region
        resp = requests.get(url, headers=HEADERS, params=params, timeout=15)
        resp.raise_for_status()
        return resp.json().get("items", [])
    except requests.RequestException as e:
        print(f"Could not fetch leaderboard for {region_code}: {e}")
        return []


@cached(master_leaderboard_cache)
def get_master_player_list():
    """
    Generates a master list of players by fetching all regional leaderboards,
    removing duplicates, and sorting by ELO to determine global ranks.
    Caches this expensive operation.
    """
    print("Generating new master player list...")
    all_regional_players = []
    with concurrent.futures.ThreadPoolExecutor() as executor:
        # Submit tasks to fetch each regional leaderboard concurrently
        future_to_region = {executor.submit(_fetch_single_regional_leaderboard, r): r for r in ALL_REGIONS_FOR_FETCH}
        for future in concurrent.futures.as_completed(future_to_region):
            # Extend the list with players from each completed regional fetch
            # Also store their original regional position and region code for badges
            region_code = future_to_region[future]
            regional_data = future.result()
            all_regional_players.extend([
                {**p, 'original_region_position': p.get('position', idx + 1), 'region_code': region_code}
                for idx, p in enumerate(regional_data)
            ])

    # Deduplicate players based on player_id (Faceit player IDs are unique)
    unique_players = {}
    for player in all_regional_players:
        # If a player appears in multiple regional leaderboards, prioritize the highest ELO entry
        # or simply keep the first one encountered if ELOs are similar.
        # For simplicity, we'll just use the last encountered entry for now.
        # A more robust solution might compare ELOs and take the highest.
        unique_players[player['player_id']] = player

    # Convert dictionary values back to a list
    unique_players_list = list(unique_players.values())

    # Sort the unique players globally by Faceit Elo, then wins, then nickname
    # This determines their "global" position for the "All" tab.
    sorted_master_list = sorted(
        unique_players_list,
        key=lambda p: (p.get('faceit_elo', 0), p.get('wins', 0), p.get('nickname', '')),
        reverse=True
    )

    # Assign a new 'position' field representing their global rank
    for i, player in enumerate(sorted_master_list):
        player['position'] = i + 1

    return sorted_master_list


# --- MODIFIED: Function now also fetches and returns steam_id_64 ---
@cached(player_details_cache)
def _get_enriched_player_details(player_id: str):
    """Fetches detailed info (avatar, wins, steam_id) for a player to enrich leaderboard data."""
    try:
        # Get lifetime stats for wins
        stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
        stats_resp = requests.get(stats_url, headers=HEADERS, timeout=5)
        stats_resp.raise_for_status()
        lifetime_stats = stats_resp.json().get("lifetime", {})
        wins = int(lifetime_stats.get("Wins", 0))

        # Get player details for avatar and steam_id_64
        player_url = f"{BASE_URL}/players/{player_id}"
        player_resp = requests.get(player_url, headers=HEADERS, timeout=5)
        player_resp.raise_for_status()
        player_data = player_resp.json()
        avatar = player_data.get("avatar")
        steam_id_64 = player_data.get("steam_id_64")

        return {"wins": wins, "avatar": avatar, "steam_id_64": steam_id_64}
    except requests.RequestException:
        # If any request fails, return default values
        return {"wins": 0, "avatar": None, "steam_id_64": None}


@cached(leaderboard_data_cache)
def _generate_enriched_leaderboard(region: str, limit: int):
    """
    Fetches, enriches, and caches the leaderboard for a specific region or all regions.
    This is the expensive operation that is now cached for 1 hour.
    """
    print(f"CACHE MISS: Generating new enriched leaderboard for region: {region}, limit: {limit} at {datetime.now()}")

    players_data_for_display = []
    region_upper = region.upper()

    if region_upper == "ALL":
        # For 'ALL' tab, use the globally sorted master list
        all_master_players = get_master_player_list()
        players_data_for_display = all_master_players
    else:
        # For specific regions (EU, NA, etc.), fetch that region's leaderboard directly
        # The 'position' field in these items is the regional rank from Faceit.
        regional_players = _fetch_single_regional_leaderboard(region_upper)
        # Manually ensure original_region_position and region_code are present for JS badge logic
        players_data_for_display = [
            {**p, 'original_region_position': p.get('position', idx + 1), 'region_code': region_upper}
            for idx, p in enumerate(regional_players)
        ]

    # Apply the display limit after determining the source data
    # Note: The 'limit' here is from the API request, not the total players in the region
    # The actual data fetched by _fetch_single_regional_leaderboard is capped at 1000.
    players_to_process = players_data_for_display[:limit]

    # Enrich players with additional details like wins and avatar using a thread pool
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
        future_to_player = {executor.submit(_get_enriched_player_details, p['player_id']): p for p in
                            players_to_process}
        for future in concurrent.futures.as_completed(future_to_player):
            player_summary_obj = future_to_player[future]
            try:
                enriched_data = future.result()
                player_summary_obj.update(enriched_data)
            except Exception as exc:
                print(f"Could not enrich data for {player_summary_obj['player_id']}: {exc}")
                # Ensure default values if enrichment fails
                player_summary_obj['avatar'] = player_summary_obj.get('avatar')
                player_summary_obj['wins'] = player_summary_obj.get('wins', 0)
                player_summary_obj['steam_id_64'] = None


    return players_to_process


# --- API Endpoints ---
@app.get("/stats/{nickname}")
def get_player(nickname: str, request: Request):
    """Fetches and returns detailed stats for a given player nickname."""
    try:
        profile_url = f"{BASE_URL}/players?nickname={nickname}"
        profile_resp = requests.get(profile_url, headers=HEADERS)
        profile_resp.raise_for_status()  # Raises an HTTPError for bad responses (4xx or 5xx)
        profile = profile_resp.json()

        player_id = profile["player_id"]
        stats_data = _get_player_stats_from_api(player_id)
        lifetime = stats_data.get("lifetime", {})
        cs2_data = profile.get("games", {}).get("cs2", {})

        # Use player's avatar if available, otherwise fallback to a static image
        avatar = profile.get("avatar") or f"{str(request.base_url)}static/user.jpg"

        # Calculate total deaths if K/D ratio and total kills are available
        total_kills = int(lifetime.get("Total Kills with extended stats", 0))
        kd_ratio_str = lifetime.get("Average K/D Ratio", "0")
        total_deaths = 0
        try:
            kd_ratio = float(kd_ratio_str)
            if kd_ratio > 0:
                total_deaths = int(total_kills / kd_ratio)
        except (ValueError, ZeroDivisionError):
            total_deaths = 0  # Default to 0 if calculation is not possible

        return {
            "player_id": player_id,
            "nickname": profile.get("nickname"),
            "avatar": avatar,
            "country": profile.get("country"),
            "steam_id_64": profile.get("steam_id_64"),
            "Faceit Elo cs2": cs2_data.get("faceit_elo"),
            "Level in cs2": cs2_data.get("skill_level"),
            "K/D Ratio": lifetime.get("Average K/D Ratio", "0"),
            "Headshots %": lifetime.get("Average Headshots %", "0"),
            "Win Rate %": lifetime.get("Win Rate %", "0"),
            "Matches": int(lifetime.get("Matches", 0)),
            "Wins": int(lifetime.get("Wins", 0)),
            "Current Win Streak": int(lifetime.get("Current Win Streak", 0)),
            "Longest Win Streak": int(lifetime.get("Longest Win Streak", 0)),
            "Total Kills": total_kills,
            "Total Deaths": total_deaths,
            "Total Assists": lifetime.get("Total Assists"),  # Assuming it might exist as 'Total Assists' or similar
            "Total Headshots": int(lifetime.get("Total Headshots", 0)),  # Corrected key
            "Enemies Flashed per Round": lifetime.get("Enemies Flashed per Round"),
            "Total Enemies Flashed": lifetime.get("Total Enemies Flashed"),
            "Total Entry Count": lifetime.get("Total Entry Count"),
            "Utility Damage per Round": lifetime.get("Utility Damage per Round"),
            "1v1 Win Rate": lifetime.get("1v1 Win Rate"),
            "Total 1v1 Wins": lifetime.get("Total 1v1 Wins"),
            "Total 1v1 Count": lifetime.get("Total 1v1 Count"),
            "1v2 Win Rate": lifetime.get("1v2 Win Rate"),
            "Total 1v2 Wins": lifetime.get("Total 1v2 Wins"),
            "Total 1v2 Count": lifetime.get("Total 1v2 Count"),
            "Entry Rate": lifetime.get("Entry Rate"),
        }
    except requests.RequestException as e:
        status_code = e.response.status_code if e.response else 404
        raise HTTPException(status_code=status_code, detail="Player not found or Faceit API error.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"An unexpected error occurred: {e}")


@cached(player_stats_cache)
def _get_player_stats_from_api(player_id: str):
    """Internal function to fetch raw player stats from API, with caching."""
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    resp = requests.get(stats_url, headers=HEADERS, timeout=10)
    resp.raise_for_status()
    return resp.json()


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
        map_stats.sort(key=lambda x: x["matches"], reverse=True)  # Sort by matches played in descending order
        return map_stats[:5]  # Return top 5 maps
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
    # Use ThreadPoolExecutor to fetch match details concurrently for speed
    with concurrent.futures.ThreadPoolExecutor(max_workers=limit) as executor:
        future_to_match = {executor.submit(_get_match_details_for_player, match.get("match_id"), player_id): match for
                           match in raw_matches}
        for future in concurrent.futures.as_completed(future_to_match):
            match = future_to_match[future]
            try:
                details = future.result()
                results = match.get("results", {})
                teams = match.get("teams", {})

                # Skip if essential data is missing
                if not results or not teams or not details: continue

                # Determine which faction the player was on
                player_faction_key = next(
                    (k for k, v in teams.items() if any(p.get("player_id") == player_id for p in v.get("players", []))),
                    None)
                if not player_faction_key: continue

                # Get scores and determine win/loss
                player_team_score = results.get("score", {}).get(player_faction_key, "0")
                opponent_faction_key = "faction2" if player_faction_key == "faction1" else "faction1"
                opponent_team_score = results.get("score", {}).get(opponent_faction_key, "0")

                processed_matches.append({
                    "matchId": match.get("match_id"),
                    "result": "Win" if results.get("winner") == player_faction_key else "Loss",
                    "score": f"{player_team_score} - {opponent_team_score}",
                    "date": match.get("finished_at"),
                    "eloChange": match.get("elo"),
                    "details": details
                })
            except Exception as exc:
                print(f'Match {match.get("match_id")} generated an exception during detail processing: {exc}')

    # Sort matches by date in descending order (most recent first)
    processed_matches.sort(key=lambda x: x["date"], reverse=True)
    return processed_matches


@app.get("/matches/{match_id}/scoreboard")
def get_match_scoreboard(match_id: str):
    """Fetches and returns the full scoreboard for a given match ID."""
    stats_url = f"{BASE_URL}/matches/{match_id}/stats"
    stats_resp = requests.get(stats_url, headers=HEADERS)
    if not stats_resp.ok:
        raise HTTPException(status_code=stats_resp.status_code, detail="Could not fetch scoreboard data.")

    # Get the first round's stats, which contains the overall match scoreboard
    stats_data = stats_resp.json().get("rounds", [{}])[0]
    response = {"teams": []}

    # Collect all player IDs from the match to fetch their levels concurrently
    all_players_from_match = [p for team in stats_data.get("teams", []) for p in team.get("players", [])]
    player_ids = [p.get("player_id") for p in all_players_from_match]

    # Fetch player levels concurrently
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        levels = list(executor.map(get_player_level, player_ids))
    player_levels_map = dict(zip(player_ids, levels))

    # Sort teams by their win status (winning team first)
    sorted_teams = sorted(stats_data.get("teams", []), key=lambda t: int(t.get("team_stats", {}).get("Team Win", 0)),
                          reverse=True)

    for team_data in sorted_teams:
        team_stats_raw = team_data.get("team_stats", {})
        team_info = {
            "name": team_stats_raw.get("Team"),
            "score": int(team_stats_raw.get("Final Score", 0)),
            "result": "Win" if team_stats_raw.get("Team Win") == "1" else "Loss",
            "firstHalf": int(team_stats_raw.get("First Half Score", 0)),
            "secondHalf": int(team_stats_raw.get("Second Half Score", 0)),
            "players": []
        }

        # Sort players within each team by kills in descending order
        sorted_players = sorted(team_data.get("players", []),
                                key=lambda p: int(p.get("player_stats", {}).get("Kills", 0)),
                                reverse=True)

        for player_data in sorted_players:
            p_stats = player_data.get("player_stats", {})
            player_id = player_data.get("player_id")
            player_info = {
                "nickname": player_data.get("nickname"),
                "playerId": player_id,
                "level": player_levels_map.get(player_id, 1),  # Get level from map, default to 1
                "kills": int(p_stats.get("Kills", 0)),
                "assists": int(p_stats.get("Assists", 0)),
                "deaths": int(p_stats.get("Deaths", 0)),
                "kdRatio": float(p_stats.get("K/D Ratio", 0)),
                "krRatio": float(p_stats.get("K/R Ratio", 0)),
                "hsPercentage": int(p_stats.get("Headshots %", 0)),
                "mvps": int(p_stats.get("MVPs", 0)),
                "adr": p_stats.get("ADR")
            }
            team_info["players"].append(player_info)
        response["teams"].append(team_info)
    return response


@app.get("/rankings/games/{game_id}/regions/{region}")
def get_game_rankings(request: Request, game_id: str, region: str, limit: int = 100):
    """
    Serves the regional leaderboard. Data is fetched and processed from cache.
    For specific regions (EU, NA, etc.), it directly uses Faceit's regional ranking.
    For 'ALL', it combines and globally sorts players from all regions.
    """
    try:
        # Calls the internal function to get the enriched leaderboard data
        # The caching mechanism handles whether to fetch new data or use cached.
        enriched_leaderboard = _generate_enriched_leaderboard(region.upper(), limit)
        return enriched_leaderboard
    except Exception as e:
        print(f"Error serving leaderboard for {region.upper()}: {e}")
        raise HTTPException(status_code=500, detail=f"An unexpected error occurred while fetching the leaderboard.")

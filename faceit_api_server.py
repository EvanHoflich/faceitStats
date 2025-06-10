import os
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import requests
from dotenv import load_dotenv
import concurrent.futures

# Load environment variables from .env file
load_dotenv()

app = FastAPI()

# --- Middleware Setup ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # For production, restrict this to your domain
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory="static"), name="static")

# --- API Configuration ---
API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables. Please create a .env file.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}


# --- Internal Helper Functions ---
def _get_match_details_for_player(match_id: str, player_id: str):
    """
    Internal helper function to fetch and process stats for a single match for the primary player.
    Returns a dictionary with stats or None on failure.
    """
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = requests.get(stats_url, headers=HEADERS)
        stats_resp.raise_for_status()  # Raise an exception for bad status codes

        stats_data = stats_resp.json()
        rounds = stats_data.get("rounds", [])
        if not rounds:
            return None

        match_info = rounds[0]
        map_name = match_info.get("round_stats", {}).get("Map", "Unknown Map")
        total_rounds = int(match_info.get("round_stats", {}).get("Rounds", 0))

        player_stats_obj = None
        for team in match_info.get("teams", []):
            for player in team.get("players", []):
                if player.get("player_id") == player_id:
                    player_stats_obj = player.get("player_stats", {})
                    break
            if player_stats_obj:
                break

        if not player_stats_obj:
            return None

        kills = int(player_stats_obj.get("Kills", 0))
        assists = int(player_stats_obj.get("Assists", 0))
        deaths = int(player_stats_obj.get("Deaths", 0))
        headshots = int(player_stats_obj.get("Headshots", 0))

        kd_ratio = kills / deaths if deaths > 0 else float(kills)
        hs_percentage = (headshots / kills * 100) if kills > 0 else 0
        kpr = kills / total_rounds if total_rounds > 0 else float(kills)

        return {
            "mapName": map_name,
            "kills": kills,
            "assists": assists,
            "deaths": deaths,
            "kdRatio": f"{kd_ratio:.2f}",
            "headshotsPercentage": f"{hs_percentage:.0f}%",
            "killsPerRound": f"{kpr:.2f}",
        }
    except requests.RequestException:
        return None  # Return None if fetching details fails


def get_player_level(player_id: str) -> int:
    """ Helper to fetch a single player's current CS2 level from their profile. """
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        resp = requests.get(player_url, headers=HEADERS, timeout=5)  # Added timeout
        if resp.ok:
            player_data = resp.json()
            # Navigate to the current skill level for CS2
            return player_data.get("games", {}).get("cs2", {}).get("skill_level", 1)
        return 1  # Default to 1 if request fails
    except Exception:
        return 1  # Default to 1 on any error


# --- API Endpoints ---

@app.get("/stats/{nickname}")
def get_player(nickname: str, request: Request):
    """ Fetches the main player profile and stats using their nickname. """
    profile_url = f"{BASE_URL}/players?nickname={nickname}"
    profile_resp = requests.get(profile_url, headers=HEADERS)
    if not profile_resp.ok:
        raise HTTPException(status_code=profile_resp.status_code, detail="Player not found or API error")

    profile = profile_resp.json()
    player_id = profile["player_id"]
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    stats_resp = requests.get(stats_url, headers=HEADERS)
    lifetime = stats_resp.json().get("lifetime", {}) if stats_resp.ok else {}
    cs2_data = profile.get("games", {}).get("cs2", {})
    avatar = profile.get("avatar") or f"{str(request.base_url)}static/user.jpg"
    return {
        "player_id": player_id,
        "nickname": profile.get("nickname"),
        "avatar": avatar,
        "country": profile.get("country"),
        "Faceit Elo cs2": cs2_data.get("faceit_elo"),
        "Level in cs2": cs2_data.get("skill_level"),
        "K/D Ratio": lifetime.get("Average K/D Ratio"),
        "Headshots %": lifetime.get("Average Headshots %"),
        "Win Rate %": lifetime.get("Win Rate %"),
    }


@app.get("/player/{player_id}/history/matches")
def get_player_match_history_with_details(player_id: str, offset: int = 0, limit: int = 10):
    """ Fetches a list of recent matches AND their detailed stats for the requesting player. """
    history_url = f"{BASE_URL}/players/{player_id}/history?game=cs2&offset={offset}&limit={limit}"
    history_resp = requests.get(history_url, headers=HEADERS)
    if not history_resp.ok:
        raise HTTPException(status_code=history_resp.status_code, detail="Failed to fetch match history")

    raw_history = history_resp.json().get("items", [])
    processed_matches = []

    for match in raw_history:
        results, teams = match.get("results"), match.get("teams", {})
        if not results or not teams: continue

        player_faction = next(
            (k for k, v in teams.items() if any(p["player_id"] == player_id for p in v.get("players", []))), None)
        if not player_faction: continue

        match_id = match.get("match_id")
        details = _get_match_details_for_player(match_id, player_id)

        processed_matches.append({
            "matchId": match_id,
            "result": "Win" if results.get("winner") == player_faction else "Loss",
            "date": match.get("finished_at"),
            "eloChange": match.get("elo"),
            "details": details
        })
    return processed_matches


@app.get("/matches/{match_id}/scoreboard")
def get_match_scoreboard(match_id: str):
    """ Fetches the full scoreboard and gets the CURRENT level for each player. """
    stats_url = f"{BASE_URL}/matches/{match_id}/stats"
    stats_resp = requests.get(stats_url, headers=HEADERS)
    if not stats_resp.ok:
        raise HTTPException(status_code=stats_resp.status_code, detail="Could not fetch scoreboard data.")

    stats_data = stats_resp.json().get("rounds", [{}])[0]
    response = {"teams": []}

    all_players_from_match = [p for team in stats_data.get("teams", []) for p in team.get("players", [])]
    player_ids = [p.get("player_id") for p in all_players_from_match]

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        levels = list(executor.map(get_player_level, player_ids))

    player_levels_map = dict(zip(player_ids, levels))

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
        sorted_players = sorted(team_data.get("players", []),
                                key=lambda p: int(p.get("player_stats", {}).get("Kills", 0)), reverse=True)
        for player_data in sorted_players:
            p_stats = player_data.get("player_stats", {})
            player_id = player_data.get("player_id")
            player_info = {
                "nickname": player_data.get("nickname"),
                "playerId": player_id,
                "level": player_levels_map.get(player_id, 1),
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

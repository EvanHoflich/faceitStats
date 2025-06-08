import os
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import requests
from dotenv import load_dotenv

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

# --- API Configuration ---
API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables. Please create a .env file.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}


# --- API Endpoints ---

@app.get("/stats/{nickname}")
def get_player(nickname: str, request: Request):
    """
    Endpoint 1: Fetches the main player profile and stats using their nickname.
    """
    profile_url = f"{BASE_URL}/players?nickname={nickname}"
    profile_resp = requests.get(profile_url, headers=HEADERS)

    if profile_resp.status_code != 200:
        raise HTTPException(status_code=profile_resp.status_code, detail="Player not found or API error")

    profile = profile_resp.json()
    player_id = profile["player_id"]
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    stats_resp = requests.get(stats_url, headers=HEADERS)

    lifetime = stats_resp.json().get("lifetime", {}) if stats_resp.status_code == 200 else {}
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
def get_player_match_history(player_id: str, offset: int = 0, limit: int = 10):
    """
    Endpoint 2: Fetches the list of recent matches with pagination.
    """
    history_url = f"{BASE_URL}/players/{player_id}/history?game=cs2&offset={offset}&limit={limit}"
    history_resp = requests.get(history_url, headers=HEADERS)
    if history_resp.status_code != 200:
        raise HTTPException(status_code=history_resp.status_code, detail="Failed to fetch match history")

    raw_history = history_resp.json().get("items", [])
    processed_matches = []
    for match in raw_history:
        results = match.get("results")
        if not results or "score" not in results or "winner" not in results:
            continue

        player_faction = ""
        for p in match.get("teams", {}).get("faction1", {}).get("players", []):
            if p["player_id"] == player_id:
                player_faction = "faction1"
                break
        if not player_faction:
            for p in match.get("teams", {}).get("faction2", {}).get("players", []):
                if p["player_id"] == player_id:
                    player_faction = "faction2"
                    break

        if not player_faction:
            continue

        result = "Win" if results["winner"] == player_faction else "Loss"
        # --- ADDED: Get ELO change from history payload ---
        elo_change = match.get("elo")

        processed_matches.append({
            "matchId": match.get("match_id"),
            "result": result,
            "date": match.get("finished_at"),
            "eloChange": elo_change
        })

    return processed_matches


@app.get("/matches/{match_id}/details/{player_id}")
def get_match_details(match_id: str, player_id: str):
    """
    Endpoint 3: Fetches detailed statistics for a single match.
    """
    stats_url = f"{BASE_URL}/matches/{match_id}/stats"
    stats_resp = requests.get(stats_url, headers=HEADERS)

    if stats_resp.status_code != 200:
        raise HTTPException(status_code=stats_resp.status_code, detail="Failed to fetch match details")

    stats_data = stats_resp.json()

    rounds = stats_data.get("rounds", [])
    if not rounds:
        raise HTTPException(status_code=404, detail="Match stats not available")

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
        raise HTTPException(status_code=404, detail="Player stats not found in this match")

    kills = int(player_stats_obj.get("Kills", 0))
    # --- ADDED: Get Assists ---
    assists = int(player_stats_obj.get("Assists", 0))
    deaths = int(player_stats_obj.get("Deaths", 0))
    headshots = int(player_stats_obj.get("Headshots", 0))

    kd_ratio = kills / deaths if deaths > 0 else kills
    headshot_percentage = (headshots / kills * 100) if kills > 0 else 0
    kills_per_round = kills / total_rounds if total_rounds > 0 else kills

    return {
        "mapName": map_name,
        "kills": kills,
        "assists": assists,
        "deaths": deaths,
        "kdRatio": f"{kd_ratio:.2f}",
        "headshotsPercentage": f"{headshot_percentage:.0f}%",
        "killsPerRound": f"{kills_per_round:.2f}",
    }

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
app.mount("/static", StaticFiles(directory="static"), name="static")

API_KEY = os.getenv("FACEIT_API_KEY")
if not API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables.")

BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}
API_TIMEOUT = 10

match_cache = TTLCache(maxsize=2048, ttl=43200)
player_stats_cache = TTLCache(maxsize=512, ttl=300)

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

def _get_player_stats_and_rank_parallel(player_id: str):
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        future_stats = executor.submit(_get_player_stats_from_api, player_id)
        future_rank = executor.submit(_get_global_rank, player_id)
        stats_data = future_stats.result()
        global_rank = future_rank.result()
    return stats_data, global_rank

@app.get("/")
def read_root():
    return {"message": "Faceit Stats API is running!"}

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
        stats_data, global_rank = _get_player_stats_and_rank_parallel(player_id)
        lifetime = stats_data.get("lifetime", {})
        cs2_data = profile.get("games", {}).get("cs2", {})
        avatar = profile.get("avatar") or f"{str(request.base_url)}static/user.jpg"
        return {
            "player_id": player_id, "nickname": profile.get("nickname"), "avatar": avatar,
            "country": profile.get("country"), "steam_id_64": profile.get("steam_id_64"),
            "Faceit Elo cs2": cs2_data.get("faceit_elo"), "Level in cs2": cs2_data.get("skill_level

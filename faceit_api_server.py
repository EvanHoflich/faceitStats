print("✅ Running faceit_api.py")

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import requests
import os

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory="static"), name="static")

API_KEY = "d6c25cf8-dd1b-47d1-a99d-b248f2dc1b92"
BASE_URL = "https://open.faceit.com/data/v4"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}

@app.get("/stats/{nickname}")
def get_player(nickname: str, request: Request):
    profile_url = f"{BASE_URL}/players?nickname={nickname}"
    profile_resp = requests.get(profile_url, headers=HEADERS)

    if profile_resp.status_code != 200:
        raise HTTPException(status_code=profile_resp.status_code, detail="Failed to fetch player profile")

    profile = profile_resp.json()
    player_id = profile["player_id"]

    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    stats_resp = requests.get(stats_url, headers=HEADERS)

    if stats_resp.status_code != 200:
        raise HTTPException(status_code=stats_resp.status_code, detail="Failed to fetch player stats")

    stats = stats_resp.json()
    lifetime = stats.get("lifetime", {})
    cs2_data = profile.get("games", {}).get("cs2", {})
    csgo_data = profile.get("games", {}).get("csgo", {})

    base_url = str(request.base_url)

    avatar = profile.get("avatar")
    if not avatar:
        avatar = f"{base_url}static/user.jpg"

    country_code = profile.get("country", "").lower()
    flag_path = f"static/flags/{country_code}.png"
    flag_url = f"{base_url}static/flags/{country_code}.png" if os.path.exists(flag_path) else ""

    return {
        "nickname": profile.get("nickname"),
        "avatar": avatar,
        "flag_url": flag_url,
        "country": profile.get("country"),
        "Faceit Elo cs2": cs2_data.get("faceit_elo"),
        "Level in cs2": cs2_data.get("skill_level"),
        "Faceit Elo csgo": csgo_data.get("faceit_elo"),
        "Level in csgo": csgo_data.get("skill_level"),
        "K/D Ratio": lifetime.get("Average K/D Ratio"),
        "Headshots %": lifetime.get("Average Headshots %"),
        "Win Rate %": lifetime.get("Win Rate %"),
    }

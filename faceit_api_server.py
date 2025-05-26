from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import requests

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # For dev only. Restrict in prod.
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

API_KEY = 'd6c25cf8-dd1b-47d1-a99d-b248f2dc1b92'

@app.get("/stats/{nickname}")
def get_faceit_stats(nickname: str):
    headers = {'Authorization': f'Bearer {API_KEY}'}
    url_player = f'https://open.faceit.com/data/v4/players?nickname={nickname}'
    response_player = requests.get(url_player, headers=headers)

    if response_player.status_code != 200:
        return {"error": "Failed to get player info"}

    player_data = response_player.json()
    player_id = player_data.get('player_id')
    level = player_data.get('games', {}).get('csgo', {}).get('skill_level', None)
    avatar = player_data.get('avatar', '')
    nickname = player_data.get('nickname', '')

    # Faceit level icon base URL
    level_icon_url = f"https://cdn.faceit.com/core/faceit_level_icons/small/{level}.svg" if level else ""

    url_stats = f'https://open.faceit.com/data/v4/players/{player_id}/stats/csgo'
    response_stats = requests.get(url_stats, headers=headers)

    if response_stats.status_code != 200:
        return {"error": "Failed to get player stats"}

    stats_data = response_stats.json()
    cs2_segments = [segment for segment in stats_data.get('segments', []) if 'cs2' in segment.get('label', '').lower()]

    return {
        "nickname": nickname,
        "avatar": avatar,
        "level": level,
        "level_icon_url": level_icon_url,
        "stats": cs2_segments or stats_data
    }

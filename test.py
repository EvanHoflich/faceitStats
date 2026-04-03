import os
import sys
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.append(BASE_DIR)

# we can just import the functions from faceit_api
from faceit_api import (
    _get_player_stats_from_api,
    _get_global_rank,
    _get_player_match_history_unofficial,
    get_steam_summary,
    get_steam_bans,
    get_steam_cs2_hours,
    get_steam_level,
    get_faceit_ban_status,
    get_player_loadout,
    get_leetify_stats,
    get_player_id
)
import time

nickname = "ropz"
try:
    print("Getting basic info...")
    basic_info = get_player_id(nickname)
    player_id = basic_info["player_id"]
    steam_id = basic_info.get("steam_id_64")
    
    fs = [
        ("stats", lambda: _get_player_stats_from_api(player_id)),
        ("rank", lambda: _get_global_rank(player_id)),
        ("history", lambda: _get_player_match_history_unofficial(player_id, 0, 50)),
        ("steam_sum", lambda: get_steam_summary(steam_id)),
        ("steam_ban", lambda: get_steam_bans(steam_id)),
        ("cs2_hours", lambda: get_steam_cs2_hours(steam_id)),
        ("steam_lvl", lambda: get_steam_level(steam_id)),
        ("faceit_ban", lambda: get_faceit_ban_status(player_id)),
        ("loadout", lambda: get_player_loadout(steam_id)),
        ("leetify", lambda: get_leetify_stats(steam_id)),
    ]
    
    print(f"Testing for player_id: {player_id}, steam_id: {steam_id}")
    for name, f in fs:
        start = time.perf_counter()
        try:
            res = f()
        except Exception as e:
            res = f"Error: {e}"
        dur = (time.perf_counter() - start) * 1000
        print(f"{name}: {dur:.2f} ms")
        
except Exception as e:
    print("Error:", e)


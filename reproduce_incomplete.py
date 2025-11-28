import requests
import json
import os

# Mocking the backend logic from faceit_api.py
def process_match(match):
    # ... (simplified logic from faceit_api.py) ...
    elo = match.get("elo")
    elo_change = None
    result = "Unknown"
    
    # ... (elo change logic omitted for brevity) ...
    
    # Fallback: Determine result from Team ID and Winner Team ID (i2)
    player_team_id = match.get("teamId")
    winner_team_id = match.get("i2")
    if player_team_id and winner_team_id:
        if player_team_id == winner_team_id:
            result = "Win"
        else:
            result = "Loss"
    else:
        result = "Unknown"

    stats_details = {
        "mapName": match.get("i1", "Unknown Map"),
        "kills": match.get("i6", "0"),
        "assists": match.get("i7", "0"),
        "deaths": match.get("i8", "0"),
        "K/D Ratio": match.get("c2", "0"),
        "Headshots %": match.get("c4", "0"),
        "Kills": match.get("i6", "0"),
        "Result": match.get("i18", "0") 
    }
    
    return {
        "matchId": match.get("matchId"),
        "result": result,
        "date": match.get("date"),
        "elo": elo,
        "eloChange": elo_change,
        "details": stats_details
    }

def reproduce_incomplete_match():
    # Simulate a match with missing i1 (map) and elo
    incomplete_match = {
        "matchId": "1-mock-match-id",
        "date": 1700000000000,
        "teamId": "team-a",
        "i2": "team-a", # Result derived as Win
        # Missing i1, i6, i7, i8, c2, c4, elo
    }
    
    processed = process_match(incomplete_match)
    print(json.dumps(processed, indent=2))

if __name__ == "__main__":
    reproduce_incomplete_match()

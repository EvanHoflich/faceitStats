import requests
import json
import os

def verify_derived_result():
    api_key = None
    try:
        with open(".env", "r") as f:
            for line in f:
                if line.startswith("FACEIT_API_KEY="):
                    api_key = line.strip().split("=")[1].strip("'").strip('"')
                    break
    except:
        pass
        
    if not api_key:
        print("Could not find FACEIT_API_KEY in .env")
        return

    headers = {"Authorization": f"Bearer {api_key}"}
    nickname = "RagnaroK-" 
    
    try:
        # Get Player ID
        resp = requests.get(f"https://open.faceit.com/data/v4/players?nickname={nickname}", headers=headers)
        if not resp.ok:
            print(f"Failed to find player {nickname}: {resp.status_code}")
            return
        
        player_data = resp.json()
        player_id = player_data["player_id"]
        
        # Now fetch unofficial history
        url = f"https://api.faceit.com/stats/v1/stats/time/users/{player_id}/games/cs2?size=10&page=0"
        response = requests.get(url, timeout=10)
        response.raise_for_status()
        raw_matches = response.json()
        
        print(f"Fetched {len(raw_matches)} matches")
        
        for i, match in enumerate(raw_matches):
            elo = match.get("elo")
            elo_change = None
            
            # SIMULATED FIX LOGIC
            if elo is not None:
                for j in range(i + 1, len(raw_matches)):
                    next_match_elo_val = raw_matches[j].get("elo")
                    if next_match_elo_val:
                        try:
                            elo_change = int(elo) - int(next_match_elo_val)
                            break
                        except (ValueError, TypeError):
                            continue
            
            result = "Unknown"
            if elo_change is not None:
                if elo_change > 0:
                    result = "Win"
                elif elo_change < 0:
                    result = "Loss"
                else:
                    result = "Win" 
            else:
                # Fallback: Determine result from Team ID and Winner Team ID (i2)
                player_team_id = match.get("teamId")
                winner_team_id = match.get("i2")
                if player_team_id and winner_team_id:
                    if player_team_id == winner_team_id:
                        result = "Win"
                    else:
                        result = "Loss"

            print(f"Match {i+1}: ELO={elo}, Change={elo_change}, Result={result}")

    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    verify_derived_result()

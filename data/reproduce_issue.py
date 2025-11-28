import requests
import json

def verify_fix():
    player_id = "3b536dda-e3dd-40cd-baed-7e66ab050c8f" # ZywOo
    # Fetch more matches to ensure we have enough history for diffs
    url = f"https://api.faceit.com/stats/v1/stats/time/users/{player_id}/games/cs2?size=10&page=0"
    
    try:
        response = requests.get(url, timeout=10)
        response.raise_for_status()
        raw_matches = response.json()
        
        if not raw_matches:
            print("No data returned")
            return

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
                    result = "Win" # Tie/0 change

            print(f"Match {i+1}: ELO={elo}, Change={elo_change}, Result={result}")

    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    verify_fix()

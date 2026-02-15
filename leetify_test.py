#!/usr/bin/env python3
"""
Leetify Stats Fetcher
Fetches player stats from Leetify API using a Faceit nickname.

Stats retrieved:
- All available Leetify stats including Ranks, Ratings, Aim, Utility, and Playstyle.
- Source attribution for each stat.
"""

import os
import sys
import requests
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Configuration
LEETIFY_API_KEY = os.getenv("LEETIFY_API_KEY")
FACEIT_API_KEY = os.getenv("FACEIT_API_KEY")
LEETIFY_BASE_URL = "https://api-public.cs-prod.leetify.com"
FACEIT_BASE_URL = "https://open.faceit.com/data/v4"

if not LEETIFY_API_KEY:
    print("ERROR: LEETIFY_API_KEY not found in .env file")
    sys.exit(1)

if not FACEIT_API_KEY:
    print("ERROR: FACEIT_API_KEY not found in .env file")
    sys.exit(1)

# Clean up API key (remove any extra whitespace)
LEETIFY_API_KEY = LEETIFY_API_KEY.strip()


def get_steam_id_from_faceit(faceit_nickname: str) -> str:
    """
    Get the Steam64 ID from a Faceit nickname.
    """
    headers = {"Authorization": f"Bearer {FACEIT_API_KEY}"}
    params = {"nickname": faceit_nickname}
    
    try:
        response = requests.get(
            f"{FACEIT_BASE_URL}/players",
            headers=headers,
            params=params,
            timeout=10
        )
        response.raise_for_status()
        data = response.json()
        
        steam_id = data.get("steam_id_64")
        if not steam_id:
            print(f"ERROR: Could not find Steam ID for Faceit player '{faceit_nickname}'")
            return None
            
        print(f"✓ Found Steam ID: {steam_id} for Faceit player: {faceit_nickname}")
        return steam_id
        
    except requests.exceptions.HTTPError as e:
        if e.response.status_code == 404:
            print(f"ERROR: Faceit player '{faceit_nickname}' not found")
        else:
            print(f"ERROR: Faceit API error: {e}")
        return None
    except requests.exceptions.RequestException as e:
        print(f"ERROR: Request failed: {e}")
        return None


def get_leetify_profile(steam_id: str) -> dict:
    """
    Get the Leetify profile for a player by their Steam64 ID.
    """
    headers = {"Authorization": LEETIFY_API_KEY}
    params = {"id": steam_id}
    
    try:
        response = requests.get(
            f"{LEETIFY_BASE_URL}/v3/profile",
            headers=headers,
            params=params,
            timeout=15
        )
        
        if response.status_code == 404:
            print(f"✗ Player with Steam ID {steam_id} not found on Leetify.")
            print("  This could mean the player hasn't used Leetify or their profile is private.")
            return None
        
        # Check if we got an error response
        try:
            data = response.json()
            if "error" in data:
                print(f"✗ Leetify API Error: {data['error']}")
                return None
        except:
            pass
            
        response.raise_for_status()
        return response.json()
        
    except requests.exceptions.RequestException as e:
        print(f"ERROR: Leetify API request failed: {e}")
        return None


def extract_stats(profile_data: dict) -> dict:
    """
    Extract ALL stats from the Leetify profile data and categorize them by source.
    """
    if not profile_data:
        return None
    
    # helper for safe extraction
    def get_val(data, path, default="N/A"):
        curr = data
        if not curr: return default
        
        try:
            for key in path.split('.'):
                if isinstance(curr, dict):
                    curr = curr.get(key)
                else:
                    return default
            return curr if curr is not None else default
        except:
            return default

    # 1. Identity & Account (Mixed Sources)
    identity = {
        "Name": (get_val(profile_data, "name"), "Steam"),
        "Steam ID": (get_val(profile_data, "steam64_id"), "Steam"),
        "Leetify ID": (get_val(profile_data, "id"), "Leetify"),
        "First Match Recorded": (get_val(profile_data, "first_match_date"), "Leetify"),
        "Privacy Mode": (get_val(profile_data, "privacy_mode"), "Leetify"),
        "Bans": (get_val(profile_data, "bans"), "Steam/Faceit"),
    }

    # 2. Ranks & Competitiveness (Source: Faceit / CS2 / Leetify)
    ranks_data = profile_data.get("ranks", {})
    # Rank Extraction Logic
    premier_rating = get_val(ranks_data, "premier")
    premier_source = "CS2"
    
    if not premier_rating or premier_rating == "N/A":
        # Fallback: Scan recent matches for latest Premier rank
        latest_premier_match = None
        
        recent_matches = profile_data.get("recent_matches", [])
        for match in recent_matches:
             rank = match.get("rank")
             # Heuristic: Premier ranks are > 1000. 
             # rank_type 11 is also observed for Premier in the JSON.
             if rank and isinstance(rank, (int, float)) and rank > 1000:
                 current_date = match.get("finished_at", "")
                 latest_date = latest_premier_match.get("finished_at", "") if latest_premier_match else ""
                 
                 if latest_premier_match is None or current_date > latest_date:
                     latest_premier_match = match
        
        if latest_premier_match:
            premier_rating = latest_premier_match.get("rank")
            premier_source = "CS2 (History)"

    ranks = {
        "Faceit Level": (get_val(ranks_data, "faceit"), "Faceit"),
        "Faceit Elo": (get_val(ranks_data, "faceit_elo"), "Faceit"),
        "Premier Rating": (premier_rating, premier_source),
        "Wingman Rank": (get_val(ranks_data, "wingman"), "CS2"),
        "Renown Rank": (get_val(ranks_data, "renown"), "Renown"),
        "Leetify Rating": (get_val(ranks_data, "leetify"), "Leetify"),
    }

    # Map Ranks (Source: CS2)
    # 1. Get current snapshot ranks
    map_ranks = {}
    for m in get_val(ranks_data, "competitive", []):
        if isinstance(m, dict):
            map_name = m.get("map_name", "").replace("de_", "").title()
            rank = m.get("rank")
            if rank and rank > 0:
                map_ranks[map_name] = (rank, "CS2 (Current)")
            else:
                map_ranks[map_name] = (0, "CS2")

    # 2. Scan recent matches for historical bests (Fallback)
    # CS2 Ranks are 1-18. Premier is 1000+.
    recent_matches = profile_data.get("recent_matches", [])
    for match in recent_matches:
        if match.get("data_source") == "matchmaking":
            rank = match.get("rank")
            map_name = match.get("map_name", "").replace("de_", "").title()
            
            # Heuristic: If rank is between 1 and 18, it's likely a Competitive Rank (Silver-Global)
            # Premier ranks are usually 1000+, so this safe.
            if rank and 1 <= rank <= 18:
                current_val = map_ranks.get(map_name, (0, ""))[0]
                if rank > current_val:
                    map_ranks[map_name] = (rank, "CS2 (History)")

    # 3. Leetify Specfic Ratings (Source: Leetify)
    rating_data = profile_data.get("rating", {})
    ratings = {
        "Aim Rating": (get_val(rating_data, "aim"), "Leetify"),
        "Positioning Rating": (get_val(rating_data, "positioning"), "Leetify"),
        "Utility Rating": (get_val(rating_data, "utility"), "Leetify"),
        "Clutch Rating": (get_val(rating_data, "clutch"), "Leetify"),
        "Opening Rating": (get_val(rating_data, "opening"), "Leetify"),
        "CT Rating": (get_val(rating_data, "ct_leetify"), "Leetify"),
        "T Rating": (get_val(rating_data, "t_leetify"), "Leetify"),
    }

    # 4. Detailed In-Game Stats (Source: Leetify Analysis)
    stats_data = profile_data.get("stats", {})
    
    # Aim & Mechanics
    aim_stats = {
        "Headshot %": (get_val(stats_data, "accuracy_head"), "Leetify"),
        "Spotted Accuracy": (get_val(stats_data, "accuracy_enemy_spotted"), "Leetify"),
        "Spray Accuracy": (get_val(stats_data, "spray_accuracy"), "Leetify"),
        "Pre-aim Angle": (get_val(stats_data, "preaim"), "Leetify"),
        "Reaction Time (ms)": (get_val(stats_data, "reaction_time_ms"), "Leetify"),
        "Counter-Strafing Success": (get_val(stats_data, "counter_strafing_good_shots_ratio"), "Leetify"),
    }

    # Utility Usage
    utility_stats = {
        "Flashes Thrown": (get_val(stats_data, "flashbang_thrown"), "Leetify"),
        "Flash Leading to Kill %": (get_val(stats_data, "flashbang_leading_to_kill"), "Leetify"),
        "Flash Duration per Enemy": (get_val(stats_data, "flashbang_hit_foe_avg_duration"), "Leetify"),
        "Team Flashes per Flash": (get_val(stats_data, "flashbang_hit_friend_per_flashbang"), "Leetify"),
        "HE Damage per Throw": (get_val(stats_data, "he_foes_damage_avg"), "Leetify"),
        "Utility Value Lost on Death": (get_val(stats_data, "utility_on_death_avg"), "Leetify"),
    }

    # Aggression & Teamplay
    playstyle_stats = {
        "CT Opening Duel Win %": (get_val(stats_data, "ct_opening_duel_success_percentage"), "Leetify"),
        "T Opening Duel Win %": (get_val(stats_data, "t_opening_duel_success_percentage"), "Leetify"),
        "CT Opening Aggression": (get_val(stats_data, "ct_opening_aggression_success_rate"), "Leetify"),
        "T Opening Aggression": (get_val(stats_data, "t_opening_aggression_success_rate"), "Leetify"),
        "Trade Kill Success %": (get_val(stats_data, "trade_kills_success_percentage"), "Leetify"),
        "Traded Death Success %": (get_val(stats_data, "traded_deaths_success_percentage"), "Leetify"),
        "Trade Opportunities/Round": (get_val(stats_data, "trade_kill_opportunities_per_round"), "Leetify"),
    }
    
    # 5. General Totals (Source: Leetify Aggregation)
    totals = {
        "Total Matches": (get_val(profile_data, "total_matches"), "Leetify"),
        "Win Rate": (get_val(profile_data, "winrate"), "Leetify"),
    }

    return {
        "identity": identity,
        "ranks": ranks,
        "map_ranks": map_ranks,
        "ratings": ratings,
        "aim_stats": aim_stats,
        "utility_stats": utility_stats,
        "playstyle_stats": playstyle_stats,
        "totals": totals
    }


def display_stats(faceit_nickname: str, all_stats: dict):
    """
    Display ALL extracted stats with source labels.
    """
    if not all_stats:
        print("No stats available to display.")
        return

    print("\n" + "█" * 70)
    print(f"  FULL LEETIFY PROFILE: {all_stats['identity']['Name'][0].upper()}")
    print("█" * 70)

    def print_section(title, data_dict):
        if not data_dict: return
        print(f"\n🔹 {title.upper()}")
        print("-" * 70)
        # Calculate padding for alignment
        max_label_len = max([len(k) for k in data_dict.keys()]) + 2
        
        for label, (value, source) in data_dict.items():
            if value == "N/A" or value is None:
                val_str = "N/A"
            elif isinstance(value, float):
                # Context aware formatting
                if "Rate" in label or "Percentage" in label or "%" in label or "Accuracy" in label or "Success" in label:
                     # Check if it's already 0-100 or 0-1. Leetify usually sends 0-100 for percentages in 'stats' 
                     # but 0-1 for 'winrate'.
                     if value <= 1.0 and ("Win Rate" in label): 
                         val_str = f"{value:.1%}"
                     else:
                         val_str = f"{value:.1f}%"
                elif "Rating" in label and value < 10: # Leetify rating is typically small float
                     val_str = f"{value:.2f}"
                else: 
                     val_str = f"{value:,.1f}"
            else:
                val_str = str(value)

            print(f"  {label:<{max_label_len}} : {val_str:<15} [Source: {source}]")

    # 1. Identity
    print_section("Identity & Account", all_stats['identity'])
    print_section("General Overview", all_stats['totals'])

    # 2. Ranks
    print_section("Competitive Ranks", all_stats['ranks'])
    
    # Map Ranks (Special handling to sort)
    if all_stats.get('map_ranks'):
        print(f"\n🔹 CS2 MAP RANKS")
        print("-" * 70)
        
        rank_names = {
            1: "Silver I", 2: "Silver II", 3: "Silver III", 4: "Silver IV", 5: "Silver Elite", 6: "Silver Elite Master",
            7: "Gold Nova I", 8: "Gold Nova II", 9: "Gold Nova III", 10: "Gold Nova Master",
            11: "Master Guardian I", 12: "Master Guardian II", 13: "Master Guardian Elite", 14: "Distinguished Master Guardian",
            15: "Legendary Eagle", 16: "Legendary Eagle Master", 17: "Supreme Master First Class", 18: "The Global Elite"
        }

        sorted_maps = sorted(all_stats['map_ranks'].items(), key=lambda x: x[1][0] if x[1][0] else 0, reverse=True)
        for m_name, (rank, src) in sorted_maps:
             if rank in rank_names:
                 rank_display = f"{rank_names[rank]} ({rank})"
             elif rank == 0:
                 rank_display = "Unranked"
             else:
                 rank_display = str(rank)
             
             print(f"  {m_name:<20} : {rank_display:<30} [Source: {src}]")

    # 3. Ratings
    print_section("Leetify Skill Ratings", all_stats['ratings'])

    # 4. Aim
    print_section("Aim & Mechanics", all_stats['aim_stats'])

    # 5. Utility
    print_section("Utility Statistics", all_stats['utility_stats'])
    
    # 6. Playstyle
    print_section("Aggression & Teamplay", all_stats['playstyle_stats'])

    print("\n" + "█" * 70)
    print("  FaceitStats.gg is not affiliated with FACEIT or Valve.")
    print("  Data provided by the official FACEIT API and Leetify.")
    print("█" * 70 + "\n")


def main():
    """
    Main function to run the Leetify stats fetcher.
    """
    # Get Faceit nickname from command line or prompt
    if len(sys.argv) > 1:
        faceit_nickname = sys.argv[1]
    else:
        faceit_nickname = input("Enter Steam ID (17 digits) or Faceit nickname: ").strip()
    
    if not faceit_nickname:
        print("ERROR: No Faceit nickname provided")
        sys.exit(1)
    
    print(f"\n🔍 Looking up comprehensive Leetify stats for: {faceit_nickname}")
    print("-" * 50)
    
    # Step 1: Resolve Steam ID
    if faceit_nickname.isdigit() and len(faceit_nickname) == 17 and faceit_nickname.startswith("7656"):
        print(f"\n1. Direct Steam ID provided: {faceit_nickname}")
        steam_id = faceit_nickname
    else:
        print(f"\n1. Getting Steam ID from Faceit for '{faceit_nickname}'...")
        steam_id = get_steam_id_from_faceit(faceit_nickname)
        if not steam_id:
            sys.exit(1)
    
    # Step 2: Get Leetify profile
    print(f"\n2. Fetching full Leetify profile for Steam ID: {steam_id}...")
    
    # Try with Bearer prefix
    headers = {
        "Authorization": f"Bearer {LEETIFY_API_KEY}",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
    }
    try:
        response = requests.get(
            f"{LEETIFY_BASE_URL}/v3/profile",
            headers=headers,
            params={"id": steam_id},
            timeout=15
        )
        if response.status_code == 200:
            profile_data = response.json()
        elif response.status_code == 401 or response.status_code == 403:
             # Fallback: Try without Bearer if Bearer fails
             print("  Token failed with Bearer, trying raw token...")
             headers = {"Authorization": LEETIFY_API_KEY}
             response = requests.get(
                f"{LEETIFY_BASE_URL}/v3/profile",
                headers=headers,
                params={"id": steam_id},
                timeout=15
            )
             if response.status_code == 200:
                 profile_data = response.json()
             else:
                 print(f"  Failed with status {response.status_code}: {response.text}")
                 profile_data = None
        else:
             print(f"  Failed with status {response.status_code}: {response.text}")
             profile_data = None
             
    except Exception as e:
        print(f"Error fetching Leetify profile: {e}")
        profile_data = None

    if not profile_data:
        sys.exit(1)
    
    print("✓ Profile retrieved successfully!")
    
    # Step 3: Extract and display stats
    print("\n3. Compartmentalizing stats by source...")
    all_stats = extract_stats(profile_data)
    display_stats(faceit_nickname, all_stats)


if __name__ == "__main__":
    main()

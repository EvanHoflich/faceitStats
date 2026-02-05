
@cached(cache=TTLCache(maxsize=1000, ttl=3600))
def get_leetify_stats(steam_id: str) -> Optional[Dict]:
    """
    Fetches map ranks from Leetify API.
    """
    if not LEETIFY_API_KEY or not steam_id:
        return None

    headers = {"Authorization": f"Bearer {LEETIFY_API_KEY}"}
    try:
        # Use a longer timeout as this is an external third-party API
        response = session.get(
            f"{LEETIFY_BASE_URL}/v3/profile",
            headers={"Authorization": LEETIFY_API_KEY}, # Leetify uses raw token without Bearer usually, but let's check leetify_test.py again. leetify_test.py uses headers = {"Authorization": LEETIFY_API_KEY}
            params={"id": steam_id},
            timeout=5
        )
        
        if response.status_code != 200:
            return None
            
        data = response.json()
        
        # Extract map ranks
        map_ranks = {}
        ranks_data = data.get("ranks", {})
        
        for m in ranks_data.get("competitive", []):
            if isinstance(m, dict):
                map_name = m.get("map_name", "").replace("de_", "").lower()
                rank = m.get("rank")
                if rank:
                    map_ranks[map_name] = rank
                    
        return {"map_ranks": map_ranks}
        
    except Exception as e:
        print(f"Leetify API Error: {e}")
        return None

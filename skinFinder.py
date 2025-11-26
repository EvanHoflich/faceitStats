import requests
import time


def get_knife_and_gloves(steam_id):
    # Validated ID provided by you
    steam_id = str(steam_id).strip()

    # Session helps maintain "browser-like" behavior
    session = requests.Session()

    # 1. FULL Browser Headers (Critical for avoiding Error 400)
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Accept-Encoding": "gzip, deflate, br",
        "Referer": f"https://steamcommunity.com/profiles/{steam_id}/inventory/",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1"
    }

    # 2. Try the Standard Endpoint (with lower count)
    # Lowering count from 5000 to 1000 often fixes "Bad Request"
    url_primary = f"https://steamcommunity.com/inventory/{steam_id}/730/2?l=english&count=1000"

    # 3. Alternative "Old" Endpoint (Backup)
    url_backup = f"https://steamcommunity.com/profiles/{steam_id}/inventory/json/730/2"

    print(f"Checking Loadout for: {steam_id}")

    # --- ATTEMPT 1: Standard API ---
    try:
        response = session.get(url_primary, headers=headers, timeout=10)
        if response.status_code == 200:
            data = response.json()
            parse_and_print(data)
            return
        else:
            print(f"Attempt 1 Failed (Status {response.status_code})... Trying backup method.")
            time.sleep(1)  # Wait a second to be safe
    except Exception as e:
        print(f"Attempt 1 Error: {e}")

    # --- ATTEMPT 2: Backup JSON Endpoint ---
    try:
        # The backup endpoint needs a slightly different Referer
        headers["Referer"] = f"https://steamcommunity.com/profiles/{steam_id}"
        response = session.get(url_backup, headers=headers, timeout=10)

        if response.status_code == 200:
            data = response.json()
            # The backup format is slightly different (rgDescriptions vs descriptions)
            # We normalize it here so the parser works for both
            if 'rgDescriptions' in data:
                data['descriptions'] = list(data['rgDescriptions'].values())

            parse_and_print(data)
            return
        else:
            print(f"Attempt 2 Failed (Status {response.status_code}).")
            print("Steam is strictly blocking this request right now.")

    except Exception as e:
        print(f"Attempt 2 Error: {e}")


def parse_and_print(data):
    knife = "Default Knife"
    gloves = "Default Gloves"
    found_k = False
    found_g = False

    # Handle different JSON structures
    descriptions = data.get('descriptions', [])

    for item in descriptions:
        if found_k and found_g: break

        market_name = item.get('market_hash_name', 'Unknown')
        tags = item.get('tags', [])

        for tag in tags:
            # Check internal_name for absolute certainty
            internal_name = tag.get('internal_name', '')
            category_name = tag.get('category_name', '')  # Backup check
            category = tag.get('category', '')

            if category == 'Type' or category_name == 'Type':
                # KNIFE CHECK
                if not found_k and (internal_name == 'CSGO_Type_Knife' or tag.get('name') == 'Knife'):
                    knife = market_name
                    found_k = True

                # GLOVES CHECK
                if not found_g and (internal_name == 'Type_Hands' or tag.get('name') == 'Gloves'):
                    gloves = market_name
                    found_g = True

    print("-" * 30)
    print(f"Knife:  {knife}")
    print(f"Gloves: {gloves}")
    print("-" * 30)


# --- Run with your ID ---
get_knife_and_gloves("76561197991272318")

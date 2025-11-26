import os
import time
import re
import requests
from bs4 import BeautifulSoup
from urllib.parse import urlparse

# --- Configuration ---
SEARCH_QUERY = "Flip Knife"
APP_ID = 730  # CS2 App ID
BASE_URL = "https://steamcommunity.com/market/search/render/"
# Construct the absolute path to the desktop folder
DESKTOP = os.path.join(os.path.join(os.environ['USERPROFILE']), 'Desktop') if os.name == 'nt' else os.path.join(
    os.path.expanduser('~'), 'Desktop')
SAVE_DIR = os.path.join(DESKTOP, "FaceitStats.gg", "venv", "static", "knives", "flip_knife")

# Headers to mimic a real browser (Essential for Steam)
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Referer": "https://steamcommunity.com/market/"
}


def clean_filename(name):
    """
    Converts a Steam market name into the requested format.
    Input: "★ StatTrak™ Flip Knife | Gamma Doppler (Factory New)"
    Output: "flip_knife_gamma_doppler"
    """
    # 1. Remove special prefixes like ★ or StatTrak™
    name = name.replace("★", "").replace("StatTrak™", "").strip()

    # 2. Extract the skin name.
    # Usually format is "Weapon Name | Skin Name (Wear)"
    if "|" in name:
        parts = name.split("|")
        # weapon_name = parts[0].strip() # e.g. Flip Knife
        skin_part = parts[1].strip()  # e.g. Gamma Doppler (Factory New)

        # Remove the wear condition in parentheses (e.g. (Factory New))
        skin_name = re.sub(r'\s*\(.*?\)', '', skin_part).strip()

        full_name = f"flip_knife_{skin_name}"
    else:
        # Vanilla knives often don't have a |
        # e.g. "Flip Knife" (Vanilla)
        full_name = "flip_knife_vanilla" if "Flip Knife" in name else name

    # 3. Sanitize for file system (lowercase, underscores, remove bad chars)
    clean = full_name.lower()
    clean = re.sub(r'[^a-z0-9\s_]', '', clean)  # Remove non-alphanumeric except spaces/underscores
    clean = re.sub(r'\s+', '_', clean)  # Replace spaces with underscores

    return clean


def ensure_directory_exists(path):
    if not os.path.exists(path):
        print(f"Creating directory: {path}")
        os.makedirs(path)


def download_image(img_url, file_path):
    try:
        # Get the higher res image if available in the URL logic
        # Steam market thumbs are often small, but usually sufficient for icons.
        # Sometimes URLs have size info like /62x62f, we can try to strip it,
        # but 360fx360f is standard for detailed views.

        response = requests.get(img_url, headers=HEADERS, stream=True)
        if response.status_code == 200:
            with open(file_path, 'wb') as f:
                for chunk in response.iter_content(1024):
                    f.write(chunk)
            print(f"Successfully saved: {os.path.basename(file_path)}")
            return True
    except Exception as e:
        print(f"Failed to download {img_url}: {e}")
    return False


def scrape_knives():
    ensure_directory_exists(SAVE_DIR)

    start = 0
    count = 100  # Max items per page allowed by Steam JSON render
    processed_skins = set()  # To avoid downloading "Doppler" 50 times for different wears

    print(f"Starting scrape for '{SEARCH_QUERY}'...")
    print(f"Saving to: {SAVE_DIR}")

    while True:
        # Steam Market Render API (Returns JSON with HTML)
        params = {
            'query': SEARCH_QUERY,
            'start': start,
            'count': count,
            'search_descriptions': 0,
            'sort_column': 'popular',
            'sort_dir': 'desc',
            'appid': APP_ID,
            'norender': 1
        }

        try:
            response = requests.get(BASE_URL, params=params, headers=HEADERS)

            if response.status_code == 429:
                print("Rate limit exceeded. Waiting 60 seconds...")
                time.sleep(60)
                continue

            if response.status_code != 200:
                print(f"Error accessing Steam: {response.status_code}")
                break

            data = response.json()
            results = data.get('results', [])
            total_count = data.get('total_count', 0)

            if not results:
                print("No more results found.")
                break

            new_items_found_on_page = False

            for item in results:
                raw_name = item.get('name')

                # Double check it's actually a Flip Knife (Steam search is fuzzy)
                if "Flip Knife" not in raw_name:
                    continue

                file_name_base = clean_filename(raw_name)

                # If we haven't seen this skin type yet (ignoring wear)
                if file_name_base not in processed_skins:

                    # Construct full path
                    filename = f"{file_name_base}.png"
                    save_path = os.path.join(SAVE_DIR, filename)

                    # Get Image URL
                    # The JSON response has a hash_name and asset_description,
                    # but the image URL is often in the 'asset_description' icon_url
                    # OR directly in top level depending on the endpoint version.
                    # The 'render' endpoint usually provides 'asset_description' -> 'icon_url'

                    icon_url_hash = item.get('asset_description', {}).get('icon_url')

                    if icon_url_hash:
                        # Construct the actual CDN URL
                        # 360fx360f ensures a decent size (360px)
                        img_url = f"https://community.cloudflare.steamstatic.com/economy/image/{icon_url_hash}/360fx360f"

                        download_image(img_url, save_path)
                        processed_skins.add(file_name_base)
                        new_items_found_on_page = True

            print(f"Processed items {start} to {start + len(results)} (Total: {total_count})")

            start += count
            if start >= total_count:
                print("Reached end of results.")
                break

            # Be polite to Steam
            time.sleep(3)

        except Exception as e:
            print(f"An error occurred: {e}")
            break


if __name__ == "__main__":
    scrape_knives()

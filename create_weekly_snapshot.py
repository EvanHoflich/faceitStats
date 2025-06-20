import shutil
from datetime import datetime
import pathlib

# Get the absolute path of the directory where the script is located
SCRIPT_DIR = pathlib.Path(__file__).parent.resolve()

# Define the filenames using absolute paths
HOURLY_CACHE_FILE = SCRIPT_DIR / "leaderboard_cache.json"
WEEKLY_CACHE_FILE = SCRIPT_DIR / "weekly_leaderboard_cache.json"

def take_snapshot():
    """
    Creates a weekly snapshot by copying the current hourly cache file.
    """
    print(f"[{datetime.now()}] Attempting to create weekly leaderboard snapshot...")
    try:
        # shutil.copyfile is a safe way to copy a file
        shutil.copyfile(HOURLY_CACHE_FILE, WEEKLY_CACHE_FILE)
        print(f"[{datetime.now()}] Successfully created weekly snapshot: {WEEKLY_CACHE_FILE}")
    except FileNotFoundError:
        print(f"[{datetime.now()}] ERROR: Live cache file '{HOURLY_CACHE_FILE}' not found. Cannot create weekly snapshot. Please ensure the hourly script has run at least once.")
    except Exception as e:
        print(f"[{datetime.now()}] ERROR: An unexpected error occurred while creating snapshot: {e}")

if __name__ == "__main__":
    take_snapshot()

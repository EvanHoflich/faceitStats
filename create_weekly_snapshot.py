import os
import requests
import base64
from datetime import datetime
from dotenv import load_dotenv

#load_dotenv()
load_dotenv(dotenv_path="/var/.env")

# --- GitHub Configuration ---
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN")
GITHUB_REPO_OWNER = os.getenv("GITHUB_REPO_OWNER")
GITHUB_REPO_NAME = os.getenv("GITHUB_REPO_NAME")
GITHUB_BRANCH = os.getenv("GITHUB_BRANCH")

# Source and destination file paths within the GitHub repository
SOURCE_FILE_PATH = "data/leaderboard_cache.json"
DESTINATION_FILE_PATH = "data/weekly_leaderboard_cache.json"

if not all([GITHUB_TOKEN, GITHUB_REPO_OWNER, GITHUB_REPO_NAME, GITHUB_BRANCH]):
    raise ValueError("Missing one or more GitHub environment variables in .env file.")


def get_github_file_content(repo_owner, repo_name, file_path, branch, token):
    """Fetches the content of a file from a GitHub repository."""
    api_url = f"https://api.github.com/repos/{repo_owner}/{repo_name}/contents/{file_path}?ref={branch}"
    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3.raw'  # Get raw content
    }
    resp = requests.get(api_url, headers=headers)
    resp.raise_for_status()  # Will raise an exception for 4xx/5xx errors
    return resp.text


def upload_to_github(content, repo_owner, repo_name, file_path, branch, token):
    """Uploads content to a file in a GitHub repository, creating or updating it."""
    api_url = f"https://api.github.com/repos/{repo_owner}/{repo_name}/contents/{file_path}"
    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }

    # Check if the file already exists to get its SHA
    sha = None
    try:
        resp = requests.get(api_url + f'?ref={branch}', headers=headers)
        if resp.status_code == 200:
            sha = resp.json().get('sha')
    except requests.RequestException as e:
        print(f"Could not check for existing file, will attempt to create. Error: {e}")

    payload = {
        'message': f'Create weekly leaderboard snapshot ({datetime.now().isoformat()})',
        'content': base64.b64encode(content.encode('utf-8')).decode('utf-8'),
        'branch': branch
    }
    if sha:
        payload['sha'] = sha
        payload['message'] = f'Update weekly leaderboard snapshot ({datetime.now().isoformat()})'

    put_resp = requests.put(api_url, headers=headers, json=payload)

    if put_resp.status_code in (200, 201):
        status = "updated" if sha else "created"
        print(f"[{datetime.now()}] Successfully {status} weekly snapshot on GitHub: {file_path}")
    else:
        print(f"[{datetime.now()}] ERROR: Failed to upload snapshot to GitHub! {put_resp.status_code}: {put_resp.text}")


def take_snapshot():
    """
    Creates a weekly snapshot by copying the current live cache file on GitHub.
    """
    print(f"[{datetime.now()}] Attempting to create weekly leaderboard snapshot...")
    try:
        # 1. Download the content of the source file from GitHub
        print(f"Downloading content from '{SOURCE_FILE_PATH}'...")
        live_cache_content = get_github_file_content(
            repo_owner=GITHUB_REPO_OWNER,
            repo_name=GITHUB_REPO_NAME,
            file_path=SOURCE_FILE_PATH,
            branch=GITHUB_BRANCH,
            token=GITHUB_TOKEN
        )

        # 2. Upload the downloaded content to the new destination file on GitHub
        print(f"Uploading content to '{DESTINATION_FILE_PATH}'...")
        upload_to_github(
            content=live_cache_content,
            repo_owner=GITHUB_REPO_OWNER,
            repo_name=GITHUB_REPO_NAME,
            file_path=DESTINATION_FILE_PATH,
            branch=GITHUB_BRANCH,
            token=GITHUB_TOKEN
        )

    except requests.exceptions.HTTPError as e:
        if e.response.status_code == 404:
            print(
                f"[{datetime.now()}] ERROR: Source file '{SOURCE_FILE_PATH}' not found in the repository. Cannot create snapshot.")
        else:
            print(f"[{datetime.now()}] ERROR: An HTTP error occurred: {e}")
    except Exception as e:
        print(f"[{datetime.now()}] ERROR: An unexpected error occurred: {e}")


if __name__ == "__main__":
    take_snapshot()

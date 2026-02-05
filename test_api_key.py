import os
import requests
from dotenv import load_dotenv

load_dotenv()
FACEIT_API_KEY = os.getenv("FACEIT_API_KEY")

def test_api():
    url = "https://open.faceit.com/data/v4/players?nickname=ropz"
    headers = {"Authorization": f"Bearer {FACEIT_API_KEY}"}
    try:
        resp = requests.get(url, headers=headers)
        print(f"Status Code: {resp.status_code}")
        if resp.status_code == 200:
            print("API Key is working.")
        else:
            print(f"API Key failed: {resp.text}")
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    test_api()

import requests

def check_headers(url):
    print(f"Checking headers for {url}...")
    try:
        response = requests.get(url, allow_redirects=False)
        print(f"Status: {response.status_code}")
        for k, v in response.headers.items():
            print(f"{k}: {v}")
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    # Assuming server is running on localhost:8000
    base_url = "http://127.0.0.1:8000"
    check_headers(base_url + "/")
    check_headers(base_url + "/index.html")
    check_headers(base_url + "/dashboard")
    check_headers(base_url + "/static/steam.svg")

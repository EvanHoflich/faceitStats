import requests
import time

start = time.perf_counter()
try:
    resp = requests.get("http://localhost:8000/api/player/details/s1mple", timeout=20)
    print("Status:", resp.status_code)
    data = resp.json()
    if 'timings' in data:
        for k, v in data['timings'].items():
            if type(v) == dict:
                print(f"{k}:")
                # sort dict by value descending
                for sub_k, sub_v in sorted(v.items(), key=lambda item: item[1], reverse=True):
                    print(f"  {sub_k}: {sub_v:.2f} ms")
            else:
                print(f"{k}: {v:.2f} ms")
except Exception as e:
    print(e)

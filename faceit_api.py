import os
import json
import requests
import time
import subprocess
import concurrent.futures
import urllib3
import threading

import numpy as np
import urllib3.util.connection as urllib3_cn
import socket

# Force IPv4 to avoid slow DNS resolver issues common on Raspberry Pi
def allowed_gai_family():
    return socket.AF_INET

urllib3_cn.allowed_gai_family = allowed_gai_family
from dotenv import load_dotenv
from datetime import datetime, timezone, timedelta
from cachetools import TTLCache, cached
from cachetools.keys import hashkey
from typing import Optional, Dict, List, Any
from urllib3.util.retry import Retry

from fastapi import FastAPI, HTTPException, Request, Depends, BackgroundTasks, Cookie, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse, RedirectResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from pydantic import BaseModel
import sqlite3
import hashlib
import secrets
import uuid
import re

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

# --- Configuration & Setup ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# Load .env from absolute path to ensure it works regardless of where the app is started
load_dotenv(os.path.join(BASE_DIR, ".env"))

limiter = Limiter(key_func=get_remote_address)
app = FastAPI()
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")

@app.middleware("http")
async def add_robots_headers(request: Request, call_next):
    # This middleware runs for all requests.
    # To ensure it has the final say on the response headers, 
    # we modify the response object AFTER call_next.
    response = await call_next(request)
    
    path = request.url.path.lower()
    
    # Define indexable paths
    is_indexable = (
        path == "/" or 
        path == "/index.html" or 
        path.startswith("/static/") or
        path == "/sitemap.xml" or
        path == "/robots.txt"
    )
    
    # Define explicitly hidden paths
    is_hidden = (
        path.startswith("/dashboard") or 
        path.startswith("/login") or 
        path.startswith("/api/auth") or
        path.startswith("/OvasINCZXaPf5k1V4NKqpSWE50tcrR2wQze0S8OKOxde7fbBvhuzmS7hU9Eki3yFhW8wYV2lBuA5yR6NStNDU4Qz76XF5wtKj6Lr0U5NUQSconVCZTYvVjbYkesUpc3n") or
        path.startswith("/api/analytics")
    )
    
    if is_indexable:
        # Remove any existing X-Robots-Tag to avoid duplicates/conflicts
        if "X-Robots-Tag" in response.headers:
            del response.headers["X-Robots-Tag"]
        response.headers["X-Robots-Tag"] = "index, follow"
    elif is_hidden:
        response.headers["X-Robots-Tag"] = "noindex, nofollow"
        
    return response

FACEIT_API_KEY = os.getenv("FACEIT_API_KEY", "").strip()
STEAM_API_KEY = os.getenv("STEAM_API_KEY", "").strip()
if not FACEIT_API_KEY:
    raise ValueError("FACEIT_API_KEY not found in environment variables.")
if not STEAM_API_KEY:
    raise ValueError("STEAM_API_KEY not found in environment variables.")

BASE_URL = "https://open.faceit.com/data/v4"
UNOFFICIAL_API_BASE_URL = "https://api.faceit.com/stats/v1/stats/time/users"
HEADERS = {"Authorization": f"Bearer {FACEIT_API_KEY}"}
API_TIMEOUT = 10
STATUS_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
}
CS2_APP_ID = "730"

LEETIFY_API_KEY = os.getenv("LEETIFY_API_KEY", "").strip()
LEETIFY_BASE_URL = "https://api-public.cs-prod.leetify.com"

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(BASE_DIR, "data")
CACHE_FILENAME = os.path.join(CACHE_DIR, "leaderboard_cache.json")
WEEKLY_CACHE_FILENAME = os.path.join(CACHE_DIR, "weekly_leaderboard_cache.json")
ANALYTICS_DB_PATH = os.path.join(BASE_DIR, "analytics.db")

# --- Analytics Setup ---
active_users: Dict[str, float] = {} # ip_hash -> timestamp
all_leaderboards = {} # Global cache for leaderboards

# --- GLOBAL SESSION (For all API calls) ---
# Defined early so helper functions can use it
session = requests.Session()
retry_strategy = Retry(
    total=3,
    backoff_factor=0.1,
    status_forcelist=[429, 500, 502, 503, 504],
    allowed_methods=["HEAD", "GET", "OPTIONS"]
)
adapter = requests.adapters.HTTPAdapter(pool_connections=40, pool_maxsize=40, max_retries=retry_strategy)
session.mount('https://', adapter)
session.mount('http://', adapter)

def get_db_connection(timeout=5):
    """Returns a SQLite connection without WAL to ensure no deadlocks on Pi."""
    return sqlite3.connect(ANALYTICS_DB_PATH, timeout=timeout)

MAINTENANCE_CACHE = {"value": False, "last_check": 0}

def is_maintenance_mode() -> bool:
    """Checks maintenance mode with in-memory caching to avoid slamming DB."""
    global MAINTENANCE_CACHE
    now = time.time()
    # Cache for 60 seconds
    if now - MAINTENANCE_CACHE["last_check"] < 60:
        return MAINTENANCE_CACHE["value"]
        
    try:
        conn = get_db_connection(timeout=2)
        c = conn.cursor()
        c.execute("SELECT value FROM settings WHERE key = 'maintenance_mode'")
        row = c.fetchone()
        conn.close()
        val = row[0].lower() == 'true' if row else False
        MAINTENANCE_CACHE = {"value": val, "last_check": now}
        return val
    except:
        return MAINTENANCE_CACHE["value"] # Return stale if error

def init_db():
    conn = get_db_connection()
    c = conn.cursor()
    # Analytics tables
    c.execute('''CREATE TABLE IF NOT EXISTS vists (timestamp TEXT, ip_hash TEXT, country TEXT, device TEXT, user_id TEXT, os TEXT, browser TEXT)''')
    # Backward compatibility for typo in table name if it already exists, otherwise use visits
    try:
        c.execute("ALTER TABLE vists RENAME TO visits")
    except:
        pass
    c.execute('''CREATE TABLE IF NOT EXISTS visits (timestamp TEXT, ip_hash TEXT, country TEXT, device TEXT, user_id TEXT, os TEXT, browser TEXT)''')
    c.execute('''CREATE TABLE IF NOT EXISTS events (timestamp TEXT, type TEXT, details TEXT, ip_hash TEXT, client_ip TEXT, user_id TEXT, device TEXT, country TEXT)''')
    c.execute('''CREATE TABLE IF NOT EXISTS searches (timestamp TEXT, client_ip TEXT, ip_hash TEXT, query TEXT, user_id TEXT, country TEXT)''')
    # Settings table
    c.execute('''CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)''')
    # Default settings
    c.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('maintenance_mode', 'false')")
    conn.commit()
    conn.close()

def migrate_db():
    conn = get_db_connection()
    c = conn.cursor()
    try:
        # Add columns selectively
        c.execute("PRAGMA table_info(visits)")
        cols = [col[1] for col in c.fetchall()]
        if 'user_id' not in cols: c.execute("ALTER TABLE visits ADD COLUMN user_id TEXT")
        if 'os' not in cols: c.execute("ALTER TABLE visits ADD COLUMN os TEXT")
        if 'browser' not in cols: c.execute("ALTER TABLE visits ADD COLUMN browser TEXT")
        
        c.execute("PRAGMA table_info(searches)")
        cols = [col[1] for col in c.fetchall()]
        if 'user_id' not in cols: c.execute("ALTER TABLE searches ADD COLUMN user_id TEXT")
        if 'client_ip' not in cols: c.execute("ALTER TABLE searches ADD COLUMN client_ip TEXT")
        
        c.execute("PRAGMA table_info(events)")
        cols = [col[1] for col in c.fetchall()]
        if 'user_id' not in cols: c.execute("ALTER TABLE events ADD COLUMN user_id TEXT")
        if 'device' not in cols: c.execute("ALTER TABLE events ADD COLUMN device TEXT")
        if 'client_ip' not in cols: c.execute("ALTER TABLE events ADD COLUMN client_ip TEXT")
        
        # Ensure settings table exists
        c.execute('''CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)''')
        c.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('maintenance_mode', 'false')")
        
        conn.commit()
    except Exception as e:
        print(f"Migration error: {e}")
    finally:
        conn.close()

print(f"[{datetime.now()}] Initializing DB...")
init_db()
print(f"[{datetime.now()}] Migrating DB...")
migrate_db()
print(f"[{datetime.now()}] Startup Checks Complete.")

def get_ip_hash(ip: str) -> str:
    return hashlib.sha256(ip.encode()).hexdigest()[:16]

def get_country_from_ip(ip: str) -> str:
    if ip in ("127.0.0.1", "localhost", "::1"):
        return "Local (Dev)"
    try:
        # Use common status headers to avoid blocking
        response = session.get(f"http://ip-api.com/json/{ip}?fields=country", headers=STATUS_HEADERS, timeout=2)
        if response.status_code == 200:
            return response.json().get("country", "Unknown")
    except:
        pass
    return "Unknown"

def get_device_type(user_agent: str) -> str:
    ua = user_agent.lower()
    if "mobile" in ua:
        return "Mobile"
    elif "tablet" in ua or "ipad" in ua:
        return "Tablet"
    return "Desktop"

def get_os_from_ua(user_agent: str) -> str:
    ua = user_agent.lower()
    if "windows" in ua: return "Windows"
    if "macintosh" in ua or "mac os" in ua: return "macOS"
    if "linux" in ua: return "Linux"
    if "android" in ua: return "Android"
    if "iphone" in ua or "ipad" in ua: return "iOS"
    return "Unknown"

def get_browser_from_ua(user_agent: str) -> str:
    ua = user_agent.lower()
    if "edg/" in ua: return "Edge"
    if "chrome/" in ua and "safari/" in ua: return "Chrome"
    if "safari/" in ua and "chrome/" not in ua: return "Safari"
    if "firefox/" in ua: return "Firefox"
    if "opr/" in ua or "opera/" in ua: return "Opera"
    return "Unknown"

def is_maintenance_mode() -> bool:
    try:
        # Use a timeout to avoid hangs if DB is locked
        conn = get_db_connection(timeout=2)
        c = conn.cursor()
        c.execute("SELECT value FROM settings WHERE key = 'maintenance_mode'")
        row = c.fetchone()
        conn.close()
        return row[0].lower() == 'true' if row else False
    except:
        return False

def get_excluded_ips() -> list:
    try:
        conn = get_db_connection()
        c = conn.cursor()
        c.execute("SELECT value FROM settings WHERE key = 'excluded_ips'")
        row = c.fetchone()
        conn.close()
        if row and row[0]:
            return row[0].split(',')
        return []
    except:
        return []

def save_excluded_ips(ips: list):
    try:
        conn = get_db_connection()
        c = conn.cursor()
        c.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('excluded_ips', ?)", (','.join(ips),))
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Error saving excluded IPs: {e}")

security = HTTPBasic()

def get_current_username(credentials: HTTPBasicCredentials = Depends(security)):
    correct_username = secrets.compare_digest(credentials.username, "admin")
    correct_password = secrets.compare_digest(credentials.password, os.getenv("ADMIN_PASSWORD", "admin"))
    if not (correct_username and correct_password):
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Basic"},
        )
    return credentials.username

# --- Auth & Session ---
class LoginRequest(BaseModel):
    password: str

def get_admin_hash():
    # Simple hash of the password to use as a session token
    pwd = os.getenv("ADMIN_PASSWORD", "admin")
    return hashlib.sha256(pwd.encode()).hexdigest()

@app.post("/api/auth/login")
async def login(data: LoginRequest, request: Request, response: Response):
    pwd = os.getenv("ADMIN_PASSWORD", "admin")
    if not secrets.compare_digest(data.password, pwd):
        raise HTTPException(status_code=401, detail="Incorrect password")
    
    # Set cookie
    token = get_admin_hash()
    cookie_domain = ".faceitstats.gg" if "faceitstats.gg" in request.url.hostname else None
    response.set_cookie(key="admin_session", value=token, httponly=True, max_age=86400 * 7, samesite="none", secure=True, domain=cookie_domain)
    return {"status": "ok"}

async def get_current_user_cookie(admin_session: Optional[str] = Cookie(None)):
    expected_token = get_admin_hash()
    if not admin_session or not secrets.compare_digest(admin_session, expected_token):
         raise HTTPException(status_code=401, detail="Unauthorized")
    return True

@app.get("/api/admin/maintenance")
async def get_maintenance_status(user: bool = Depends(get_current_user_cookie)):
    return {"status": is_maintenance_mode()}

class MaintenanceToggleRequest(BaseModel):
    enabled: bool

@app.post("/api/admin/maintenance")
async def toggle_maintenance_mode(data: MaintenanceToggleRequest, user: bool = Depends(get_current_user_cookie)):
    global MAINTENANCE_CACHE
    conn = get_db_connection()
    c = conn.cursor()
    c.execute("UPDATE settings SET value = ? WHERE key = 'maintenance_mode'", (str(data.enabled).lower(),))
    conn.commit()
    conn.close()
    # Invalidate cache
    MAINTENANCE_CACHE["last_check"] = 0
    return {"status": "ok", "enabled": data.enabled}

@app.get("/api/admin/excluded_ips")
async def get_excluded_ips_api(user: bool = Depends(get_current_user_cookie)):
    return {"ips": get_excluded_ips()}

class ExcludedIPRequest(BaseModel):
    ip: str

@app.post("/api/admin/excluded_ips/add")
async def add_excluded_ip_api(data: ExcludedIPRequest, user: bool = Depends(get_current_user_cookie)):
    ips = get_excluded_ips()
    if data.ip not in ips:
        ips.append(data.ip)
        save_excluded_ips(ips)
    return {"ips": ips}

@app.post("/api/admin/excluded_ips/remove")
async def remove_excluded_ip_api(data: ExcludedIPRequest, user: bool = Depends(get_current_user_cookie)):
    ips = get_excluded_ips()
    if data.ip in ips:
        ips.remove(data.ip)
        save_excluded_ips(ips)
    return {"ips": ips}


@app.post("/api/analytics/reset")
async def reset_analytics(user: bool = Depends(get_current_user_cookie)):
    conn = get_db_connection()
    c = conn.cursor()
    c.execute("DELETE FROM visits")
    c.execute("DELETE FROM searches")
    c.execute("DELETE FROM events")
    conn.commit()
    conn.close()
    active_users.clear()
    return {"status": "reset"}

@app.post("/OvasINCZXaPf5k1V4NKqpSWE50tcrR2wQze0S8OKOxde7fbBvhuzmS7hU9Eki3yFhW8wYV2lBuA5yR6NStNDU4Qz76XF5wtKj6Lr0U5NUQSconVCZTYvVjbYkesUpc3n")
async def secret_git_pull(user: bool = Depends(get_current_user_cookie)):
    try:
        # Perform a clean update using fetch and reset
        subprocess.run(["git", "fetch", "--all"], check=True, cwd=BASE_DIR)
        result = subprocess.run(["git", "reset", "--hard", "origin/main"], capture_output=True, text=True, cwd=BASE_DIR)
        
        # Calculate NZT Time
        # Use fixed offset for NZT (UTC+13) to avoid pytz dependency
        nz_tz = timezone(timedelta(hours=13))
        now_nz = datetime.now(nz_tz).strftime('%Y-%m-%d %H:%M:%S NZT')
        
        # Refined output format: Date/Time (NZT) + Status
        output = f"{now_nz}\n\nGit fetch successful\nGit reset successful"
        
        return {
            "status": "success" if result.returncode == 0 else "error",
            "output": output,
            "raw_git_output": result.stdout + result.stderr
        }
    except Exception as e:
        return {"status": "error", "error": str(e)}

def log_event_background(event_type: str, details: str, ip_hash: str, client_ip: str, user_id: Optional[str] = None, device: str = "desktop"):
    try:
        country = get_country_from_ip(client_ip)
        conn = get_db_connection()
        c = conn.cursor()
        timestamp = datetime.now(timezone.utc).isoformat()
        # Check if device column exists (handle old schema if migration didn't run yet, though it should have)
        # But for safety, we assume migration ran.
        c.execute("INSERT INTO events (timestamp, type, details, ip_hash, country, user_id, device) VALUES (?, ?, ?, ?, ?, ?, ?)", 
                  (timestamp, event_type, details, ip_hash, country, user_id, device))
        # Also log to visits if it's a visit (handled separately but good to know)
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Background Log Error: {e}")

def track_event(event_type: str, details: str, request: Request, background_tasks: BackgroundTasks):
    try:
        client_ip = request.client.host
        if "x-forwarded-for" in request.headers:
            client_ip = request.headers["x-forwarded-for"].split(",")[0]
            
        ip_hash = get_ip_hash(client_ip)
        
        # Update active users immediately (in-memory is fast)
        active_users[ip_hash] = time.time()
        
        # Offload DB and IP lookup to background
        user_id = request.cookies.get("user_id")
        
        user_agent = request.headers.get("user-agent", "")
        device = get_device_type(user_agent)
        
        background_tasks.add_task(log_event_background, event_type, details, ip_hash, client_ip, user_id, device)
            
    except Exception as e:
        print(f"Event Tracking Error: {e}")

def track_search(query: str, request: Request, background_tasks: BackgroundTasks):
    track_event("Search", query, request, background_tasks)
    try:
        client_ip = request.client.host
        # If behind proxy (like Nginx/Cloudflare), use X-Forwarded-For
        if "x-forwarded-for" in request.headers:
            client_ip = request.headers["x-forwarded-for"].split(",")[0]
            
        ip_hash = get_ip_hash(client_ip)
        
        # Extract user_id from cookies if present
        user_id = request.cookies.get("user_id")
        
        # Update active users (in-memory)
        active_users[ip_hash] = time.time()
        
        # Run in background to not block request
        def _log(client_ip, ip_hash, query, user_id):
            try:
                country = get_country_from_ip(client_ip)
                conn = get_db_connection()
                c = conn.cursor()
                timestamp = datetime.now(timezone.utc).isoformat()
                c.execute("INSERT INTO searches VALUES (?, ?, ?, ?, ?)", (timestamp, query, ip_hash, country, user_id))
                conn.commit()
                conn.close()
            except Exception as e:
                print(f"Search Logging Error: {e}")
            
        background_tasks.add_task(_log, client_ip, ip_hash, query, user_id)
    except Exception as e:
        print(f"Analytics Error: {e}")

def clean_active_users():
    """Remove users inactive for > 5 minutes"""
    cutoff = time.time() - 300
    to_remove = [ip for ip, ts in active_users.items() if ts < cutoff]
    for ip in to_remove:
        del active_users[ip]



# --- Caches ---
match_cache = TTLCache(maxsize=2048, ttl=43200)
player_stats_cache = TTLCache(maxsize=512, ttl=300)
player_rank_cache = TTLCache(maxsize=512, ttl=300)
player_id_cache = TTLCache(maxsize=512, ttl=3600)
player_basic_info_cache = TTLCache(maxsize=1024, ttl=1800)
steam_status_cache = TTLCache(maxsize=512, ttl=60)
steam_bans_cache = TTLCache(maxsize=512, ttl=3600)
steam_cs2_hours_cache = TTLCache(maxsize=512, ttl=1800)
steam_level_cache = TTLCache(maxsize=512, ttl=1800)
faceit_ban_cache = TTLCache(maxsize=512, ttl=3600)
player_details_cache = TTLCache(maxsize=100, ttl=180)
inventory_cache = TTLCache(maxsize=512, ttl=300)  # 5 Minutes TTL

BENCHMARKS = {
    1: {"kd": 0.72, "hs": 39}, 2: {"kd": 0.84, "hs": 42}, 3: {"kd": 0.91, "hs": 44},
    4: {"kd": 0.99, "hs": 44}, 5: {"kd": 1.09, "hs": 45}, 6: {"kd": 1.13, "hs": 46},
    7: {"kd": 1.17, "hs": 47}, 8: {"kd": 1.15, "hs": 46}, 9: {"kd": 1.14, "hs": 47},
    10: {"kd": 1.21, "hs": 48}
}

leaderboard_file_cache = TTLCache(maxsize=1, ttl=300)


@cached(leaderboard_file_cache)
def get_leaderboard_data_from_disk():
    if not os.path.exists(CACHE_FILENAME):
        return {}
    try:
        with open(CACHE_FILENAME, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


# --- Helper Functions ---

def find_player_in_cache(nickname: str) -> Optional[Dict]:
    cache_data = get_leaderboard_data_from_disk()
    if not cache_data:
        return None
    search_nickname = nickname.lower()
    for region_data in cache_data.values():
        if isinstance(region_data, list):
            for player in region_data:
                if player.get('nickname', '').lower() == search_nickname:
                    return {"global_rank": player.get("position"), "region": player.get("region_code")}
    return None


@cached(player_id_cache)
def get_player_id(nickname: str) -> Dict:
    # 0. Check for steam_vanity: prefix (sent by frontend for /id/ URLs)
    vanity_name = None
    steam_id_from_url = None
    if nickname.startswith("steam_vanity:"):
        vanity_name = nickname.split("steam_vanity:", 1)[1].strip()
    
    # 1. Check for Steam Profile URL (numeric: /profiles/76561198...)
    elif "steamcommunity.com/profiles/" in nickname:
        try:
            steam_id_from_url = nickname.split("profiles/")[1].split("/")[0].split("?")[0].strip()
        except:
            pass

    # 2. Check for Steam Vanity URL (custom: /id/vanityname) — direct URL input
    elif "steamcommunity.com/id/" in nickname:
        try:
            vanity_name = nickname.split("/id/")[1].split("/")[0].split("?")[0].strip()
        except:
            pass

    # 3. Resolve vanity name to Steam64 ID via Steam API
    if vanity_name and not steam_id_from_url:
        print(f"DEBUG: Resolving Steam vanity URL: {vanity_name}")
        try:
            vanity_resp = session.get(
                "https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/",
                params={"key": STEAM_API_KEY, "vanityurl": vanity_name},
                timeout=API_TIMEOUT
            )
            vanity_resp.raise_for_status()
            vanity_data = vanity_resp.json().get("response", {})
            if vanity_data.get("success") == 1:
                steam_id_from_url = vanity_data.get("steamid")
                print(f"DEBUG: Resolved vanity '{vanity_name}' -> Steam64 ID: {steam_id_from_url}")
            else:
                raise HTTPException(status_code=404, detail=f"Steam vanity URL '{vanity_name}' could not be resolved.")
        except requests.RequestException as e:
            print(f"DEBUG: Steam vanity resolve failed: {e}")
            raise HTTPException(status_code=404, detail=f"Could not resolve Steam vanity URL '{vanity_name}'.")

    # 4. Check for raw Steam ID (17 digits) or extracted ID
    search_id = steam_id_from_url if steam_id_from_url else (nickname if nickname.isdigit() and len(nickname) == 17 else None)

    if search_id:
        print(f"DEBUG: Resolving via Steam ID: {search_id}")
        # Try both CS2 and CSGO to find the Faceit account linked to this Steam ID
        params = {"game": "cs2", "game_player_id": search_id}
        profile_resp = session.get(f"{BASE_URL}/players", headers=HEADERS, params=params, timeout=API_TIMEOUT)
        
        if profile_resp.status_code == 404:
             params["game"] = "csgo"
             profile_resp = session.get(f"{BASE_URL}/players", headers=HEADERS, params=params, timeout=API_TIMEOUT)
    else:
        # 5. Standard Nickname Lookup
        params = {"nickname": nickname}
        profile_resp = session.get(f"{BASE_URL}/players", headers=HEADERS, params=params, timeout=API_TIMEOUT)
        
    profile_resp.raise_for_status()
    profile = profile_resp.json()
    player_id = profile.get("player_id")
    if not player_id:
        raise HTTPException(status_code=404, detail=f"Could not resolve player ID for '{nickname}'.")
    return {
        "player_id": player_id,
        "nickname": profile.get("nickname"),
        "avatar": profile.get("avatar"),
        "country": profile.get("country"),
        "steam_id_64": profile.get("steam_id_64"),
        "cs2_level": profile.get("games", {}).get("cs2", {}).get("skill_level"),
        "cs2_elo": profile.get("games", {}).get("cs2", {}).get("faceit_elo"),
    }


@cached(faceit_ban_cache)
def get_faceit_ban_status(player_id: str) -> Dict[str, Any]:
    if not player_id:
        return {"banned": False, "reason": None}
    try:
        url = f"{BASE_URL}/players/{player_id}/bans"
        response = session.get(url, headers=HEADERS, timeout=API_TIMEOUT)
        if response.status_code != 200:
            return {"banned": False, "reason": None}
        data = response.json()
        bans = data.get("items", [])
        if not bans:
            return {"banned": False, "reason": None}
        now = datetime.now(timezone.utc)
        for ban in bans:
            ends_at_str = ban.get("ends_at")
            if ends_at_str is None:
                return {"banned": True, "reason": ban.get("reason", "Permanent Ban")}
            try:
                ends_at_timestamp = int(ends_at_str)
                if len(str(ends_at_timestamp)) > 10:
                    ends_at_timestamp /= 1000
                ends_at_dt = datetime.fromtimestamp(ends_at_timestamp, tz=timezone.utc)
                if ends_at_dt > now:
                    return {"banned": True, "reason": ban.get("reason", "Active Ban")}
            except (ValueError, TypeError):
                continue
        return {"banned": False, "reason": None}
    except requests.RequestException:
        return {"banned": False, "reason": None}


@cached(steam_status_cache)
def get_steam_summary(steam_id: str) -> Optional[Dict[str, Any]]:
    if not steam_id:
        return None
    try:
        steam_url = "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/"
        params = {"key": STEAM_API_KEY, "steamids": steam_id}
        response = session.get(steam_url, params=params, timeout=API_TIMEOUT)
        response.raise_for_status()
        players = response.json().get("response", {}).get("players", [])
        return players[0] if players else None
    except requests.RequestException:
        return None


@cached(steam_bans_cache)
def get_steam_bans(steam_id: str) -> Dict[str, Any]:
    if not steam_id:
        return {"vac_banned": False, "game_bans": 0}
    try:
        url = "https://api.steampowered.com/ISteamUser/GetPlayerBans/v1/"
        params = {"key": STEAM_API_KEY, "steamids": steam_id}
        response = session.get(url, params=params, timeout=API_TIMEOUT)
        response.raise_for_status()
        player_bans = response.json().get("players", [{}])[0]
        return {
            "vac_banned": player_bans.get("VACBanned", False),
            "game_bans": player_bans.get("NumberOfGameBans", 0)
        }
    except requests.RequestException:
        return {"vac_banned": False, "game_bans": 0}


@cached(steam_cs2_hours_cache)
def get_steam_cs2_hours(steam_id: str) -> Optional[int]:
    if not steam_id:
        return None

    def get_recently_played():
        try:
            url = "https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v1/"
            params = {"key": STEAM_API_KEY, "steamid": steam_id, "count": 10}
            response = session.get(url, params=params, timeout=API_TIMEOUT)
            response.raise_for_status()
            data = response.json().get("response", {})
            if "games" in data:
                cs2_game = next((game for game in data["games"] if game["appid"] == int(CS2_APP_ID)), None)
                if cs2_game:
                    return cs2_game.get("playtime_forever", 0) // 60
        except Exception:
            pass
        return None

    def get_owned_games():
        try:
            url = "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/"
            params = {"key": STEAM_API_KEY, "steamid": steam_id, "include_played_free_games": "1"}
            response = session.get(url, params=params, timeout=5)
            response.raise_for_status()
            data = response.json().get("response", {})
            if "games" in data:
                cs2_game = next((game for game in data["games"] if game["appid"] == int(CS2_APP_ID)), None)
                if cs2_game:
                    return cs2_game.get("playtime_forever", 0) // 60
            return 0
        except Exception:
            return None

    recent_hours = get_recently_played()
    if recent_hours is not None:
        return recent_hours
    return get_owned_games()


@cached(steam_level_cache)
def get_steam_level(steam_id: str) -> Optional[int]:
    if not steam_id:
        return None
    try:
        url = "https://api.steampowered.com/IPlayerService/GetSteamLevel/v1/"
        params = {"key": STEAM_API_KEY, "steamid": steam_id}
        response = session.get(url, params=params, timeout=API_TIMEOUT)
        response.raise_for_status()
        return response.json().get("response", {}).get("player_level")
    except requests.RequestException:
        return None


# --- NEW: Inventory Fetching Logic (Using LOCAL SESSION) ---
@cached(inventory_cache)
def get_player_loadout(steam_id: str) -> Dict[str, str]:
    """
    Fetches a user's CS2 Knife and Gloves.
    USES A FRESH LOCAL SESSION PER REQUEST TO AVOID RATE LIMITS.
    """
    if not steam_id:
        return {"knife": "Default Knife", "gloves": "Default Gloves"}

    steam_id = str(steam_id).strip()

    # KEY FIX: Create a new session instance just for this request
    local_session = requests.Session()

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Accept-Encoding": "gzip, deflate, br",
        "Referer": f"https://steamcommunity.com/profiles/{steam_id}/inventory/",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1"
    }

    url_primary = f"https://steamcommunity.com/inventory/{steam_id}/730/2?l=english&count=1000&_t={int(time.time())}"
    url_backup = f"https://steamcommunity.com/profiles/{steam_id}/inventory/json/730/2?_t={int(time.time())}"

    print(f"DEBUG: Checking Loadout for: {steam_id}")

    try:
        # Attempt 1: Standard API
        response = local_session.get(url_primary, headers=headers, timeout=2)

        if response.status_code == 200:
            data = response.json()
            print(f"DEBUG: Steam inventory success for {steam_id}. Items found: {len(data.get('descriptions', []))}")
            return _parse_inventory_exact(data)
        else:
            print(f"DEBUG: Steam inventory failed (Status {response.status_code}) for {steam_id}")
            # Attempt 2: Backup JSON Endpoint
            headers["Referer"] = f"https://steamcommunity.com/profiles/{steam_id}"
            response = local_session.get(url_backup, headers=headers, timeout=2)

            if response.status_code == 200:
                data = response.json()
                if 'rgDescriptions' in data:
                    data['descriptions'] = list(data['rgDescriptions'].values())
                print(f"DEBUG: Steam backup success for {steam_id}. Items found: {len(data.get('descriptions', []))}")
                return _parse_inventory_exact(data)
            else:
                print(f"DEBUG: Steam backup failed (Status {response.status_code}) for {steam_id}")

    except Exception as e:
        print(f"DEBUG: Inventory fetch error for {steam_id}: {e}")

    return {"knife": "Default Knife", "gloves": "Default Gloves"}


def _score_item(market_name: str, item_type: str) -> int:
    """
    Scores a knife or glove based on type, skin, and wear to determine value.
    Higher score = more expensive/desirable. 
    """
    try:
        score = 0
        name_lower = market_name.lower()
        
        # Define type rankings (higher = more valuable)
        if item_type == 'knife':
            knife_types = {
                'karambit': 1000, 'm9 bayonet': 900, 'butterfly': 850,
                'bayonet': 800, 'talon': 750, 'ursus': 700,
                'flip knife': 750, 'kukri': 700,
                'navaja': 650, 'stiletto': 700, 'huntsman': 600,
                'bowie': 550, 'falchion': 500, 'shadow daggers': 450,
                'gut knife': 400, 'classic': 500, 'paracord': 550,
                'survival': 500, 'nomad': 550, 'skeleton': 750
            }
            for knife_type, value in knife_types.items():
                if knife_type in name_lower:
                    score += value
                    break
        else:  # gloves
            glove_types = {
                'sport gloves': 800, 'specialist gloves': 750,
                'driver gloves': 700, 'hand wraps': 650,
                'moto gloves': 600, 'hydra gloves': 550,
                'bloodhound gloves': 500, 'broken fang gloves': 450
            }
            for glove_type, value in glove_types.items():
                if glove_type in name_lower:
                    score += value
                    break
        
        # Skin rarity/popularity bonuses
        rare_skins = {
            'sapphire': 500, 'ruby': 500, 'black pearl': 450,
            'emerald': 450, 'fade': 300, 'marble fade': 350,
            'tiger tooth': 250, 'crimson web': 300, 'lore': 350,
            'gamma doppler': 280, 'autotronic': 250, 'case hardened': 200,
            'doppler': 200, 'slaughter': 180, 'damascus steel': 150
        }
        for skin, bonus in rare_skins.items():
            if skin in name_lower:
                score += bonus
                break
        
        # Wear condition bonuses
        wear_values = {
            'factory new': 200, 'minimal wear': 150,
            'field-tested': 100, 'well-worn': 50, 'battle-scarred': 10
        }
        for wear, bonus in wear_values.items():
            if wear in name_lower:
                score += bonus
                break
        
        return score
    except Exception as e:
        print(f"DEBUG: Error scoring item {market_name}: {e}")
        return 0


def _parse_inventory_exact(data: Dict) -> Dict[str, str]:
    try:
        knife = "Default Knife"
        gloves = "Default Gloves"
        
        # Collect all knives and gloves with their scores
        knives = []
        gloves_list = []
        
        descriptions = data.get('descriptions', [])
        
        for item in descriptions:
            try:
                market_name = item.get('market_hash_name', 'Unknown')
                tags = item.get('tags', [])
                
                for tag in tags:
                    internal_name = tag.get('internal_name', '')
                    category_name = tag.get('category_name', '')
                    category = tag.get('category', '')
                    
                    if category == 'Type' or category_name == 'Type':
                        # Clean up name (remove star and StatTrak™ - handle different encodings)
                        clean_name = market_name.replace('★ ', '').replace('★', '')
                        clean_name = clean_name.replace('StatTrak™ ', '').replace('StatTrak™', '')
                        clean_name = clean_name.replace('StatTrak ', '').strip()
                        
                        if internal_name == 'CSGO_Type_Knife' or tag.get('name') == 'Knife':
                            score = _score_item(clean_name, 'knife')
                            knives.append((clean_name, score))
                        
                        if internal_name == 'Type_Hands' or tag.get('name') == 'Gloves':
                            score = _score_item(clean_name, 'gloves')
                            gloves_list.append((clean_name, score))
            except Exception as e:
                print(f"DEBUG: Error processing item: {e}")
                continue
        
        # Select the highest-scoring items
        print(f"DEBUG: Parsed inventory for {len(descriptions)} items. Knives: {len(knives)}, Gloves: {len(gloves_list)}")
        if knives:
            knife = max(knives, key=lambda x: x[1])[0]
            print(f"DEBUG: Selected Knife: {knife}")
        if gloves_list:
            gloves = max(gloves_list, key=lambda x: x[1])[0]
            print(f"DEBUG: Selected Gloves: {gloves}")
        
        return {"knife": knife, "gloves": gloves}
    except Exception as e:
        print(f"DEBUG: Error parsing inventory: {e}")
        return {"knife": "Default Knife", "gloves": "Default Gloves"}


@cached(cache=TTLCache(maxsize=1000, ttl=3600))
def get_leetify_stats(steam_id: str) -> Optional[Dict]:
    """
    Fetches map ranks from Leetify API.
    """
    if not LEETIFY_API_KEY or not steam_id:
        return None

    try:
        # Include User-Agent to avoid blocking by WAF
        headers = {
            "Authorization": f"Bearer {LEETIFY_API_KEY}",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        }
        
        response = session.get(
            f"{LEETIFY_BASE_URL}/v3/profile",
            headers=headers, 
            params={"id": steam_id},
            timeout=3
        )
        
        if response.status_code != 200:
            return None
            
        data = response.json()
        
        # Extract map ranks
        map_ranks = {}
        ranks_data = data.get("ranks", {})
        
        premier_rank = ranks_data.get("premier") or ranks_data.get("premier_rating")
        is_historical = False

        # Fallback: Check recent matches if premier_rank is missing
        if not premier_rank:
            highest_rank = 0
            recent_matches = data.get("recent_matches", [])
            
            for match in recent_matches:
                rank = match.get("rank")
                if rank and isinstance(rank, (int, float)) and rank > 1000:
                    if rank > highest_rank:
                        highest_rank = rank
            
            if highest_rank > 0:
                premier_rank = highest_rank
                is_historical = True

        for m in ranks_data.get("competitive", []):
            if isinstance(m, dict):
                map_name = m.get("map_name", "").replace("de_", "").lower()
                rank = m.get("rank")
                if rank:
                    map_ranks[map_name] = rank
        
        # Extract additional stats
        stats_data = data.get("stats", {})
        
        return {
            "map_ranks": map_ranks, 
            "premier_rank": premier_rank,
            "premier_is_historical": is_historical,
            # Aim & Mechanics
            "reaction_time_ms": stats_data.get("reaction_time_ms"),
            "preaim": stats_data.get("preaim"),
            "spray_accuracy": stats_data.get("spray_accuracy"),
            # Aggression & Teamplay
            "ct_opening_duel_win": stats_data.get("ct_opening_duel_success_percentage"),
            "t_opening_duel_win": stats_data.get("t_opening_duel_success_percentage"),
            "trade_kill_success": stats_data.get("trade_kills_success_percentage"),
        }
        
    except Exception as e:
        print(f"Leetify API Error: {e}")
        return None


# ------------------------------------------------------------

def analyze_player_account(profile_data: Dict, stats_data: Dict, steam_summary: Optional[Dict],
                           steam_bans: Dict, cs2_hours: Optional[int], steam_level: Optional[int],
                           history_data: List[Dict], faceit_ban_info: Dict) -> Dict:
    checks = []
    faceit_level = profile_data.get("cs2_level")

    is_faceit_banned = faceit_ban_info.get("banned")
    is_steam_banned = steam_bans.get("vac_banned") or steam_bans.get("game_bans", 0) > 0

    if is_faceit_banned:
        reason = faceit_ban_info.get('reason', 'Reason not specified')
        final_reason = {"text": f"Banned on FACEIT: {reason}", "type": "negative"}
        return {"score": 0, "level": "Sus", "is_banned": True, "reasons": [final_reason]}
    if is_steam_banned:
        final_reason = {"text": "VAC or Game ban on record", "type": "negative"}
        return {"score": 0, "level": "Sus", "is_banned": True, "reasons": [final_reason]}

    checks.append({"text": "No FACEIT or VAC bans", "type": "positive", "score": 100, "weight": 6})

    age_score = 50
    age_text = "Steam account age not public"
    age_type = "neutral"
    if steam_summary and steam_summary.get("timecreated"):
        age_days = (datetime.now().timestamp() - steam_summary["timecreated"]) / 86400
        if age_days < 730:
            age_score, age_type, age_text = 30, "warning", "Steam account is less than 2 years old"
        else:
            age_score, age_type, age_text = 100, "positive", "Steam account is over 2 years old"
    checks.append({"text": age_text, "type": age_type, "score": age_score, "weight": 3})

    if cs2_hours is not None:
        if cs2_hours > 0:
            hours_score = 50
            hours_text = f"{cs2_hours} hours in CS2"
            hours_type = "neutral"
            if cs2_hours < 200:
                hours_score, hours_type = 0, "negative"
            elif cs2_hours < 500:
                hours_score, hours_type = 40, "warning"
            else:
                hours_score, hours_type = 100, "positive"
            checks.append({"text": hours_text, "type": hours_type, "score": hours_score, "weight": 3})
    else:
        checks.append({"text": "CS2 hours are private or unavailable", "type": "neutral", "score": 50, "weight": 3})

    steam_lvl_score = 50
    steam_lvl_text = "Steam Level not public"
    steam_lvl_type = "neutral"
    if steam_level is not None:
        steam_lvl_text = f"Steam Level is {steam_level}"
        if steam_level > 10:
            steam_lvl_score, steam_lvl_type = 100, "positive"
        elif 6 <= steam_level <= 10:
            steam_lvl_score, steam_lvl_type = 60, "warning"
        elif steam_level <= 5:
            steam_lvl_score, steam_lvl_type = 20, "warning"
    checks.append({"text": steam_lvl_text, "type": steam_lvl_type, "score": steam_lvl_score, "weight": 2})

    try:
        matches = int(stats_data.get("Matches", 0))
        kd_ratio = float(stats_data.get("K/D Ratio", 0))
        hs_percent = float(stats_data.get("Headshots %", 0))

        kd_score, kd_type, kd_text = 100, "positive", "K/D ratio is normal for this level"
        benchmark_kd = BENCHMARKS.get(faceit_level, BENCHMARKS[1])["kd"]
        if kd_ratio > (benchmark_kd * 1.25):
            if matches < 100:
                kd_score, kd_type, kd_text = 10, "negative", "K/D ratio is very high for a new account"
            else:
                kd_score, kd_type, kd_text = 30, "warning", "K/D ratio is high for this level"
        checks.append({"text": kd_text, "type": kd_type, "score": kd_score, "weight": 4})

        benchmark_hs = BENCHMARKS.get(faceit_level, BENCHMARKS[1])["hs"]
        hs_upper_bound = benchmark_hs * 1.20
        hs_lower_bound = benchmark_hs * 0.80
        hs_score, hs_type, hs_text = 100, "positive", "Headshot % is consistent for this level"

        if hs_percent > hs_upper_bound:
            if matches < 100:
                hs_score, hs_type, hs_text = 10, "warning", "Headshot % is high for a new account"
            else:
                hs_score, hs_type, hs_text = 40, "warning", "Headshot % is high for this level"
        elif hs_percent < hs_lower_bound:
            hs_score, hs_type, hs_text = 50, "warning", "Headshot % is low for this level"
        if hs_percent > 65:
            hs_score, hs_type, hs_text = 0, "negative", "Headshot % is abnormally high"
        checks.append({"text": hs_text, "type": hs_type, "score": hs_score, "weight": 3})

    except (ValueError, TypeError):
        checks.append({"text": "Could not analyze performance stats", "type": "neutral", "score": 50, "weight": 7})

    inconsistency_score, inconsistency_type, inconsistency_text = 100, "positive", "Performance is consistent"
    recent_kills = [match['details']['kills'] for match in history_data[:20] if
                    match.get('details') and 'kills' in match['details'] and isinstance(match['details']['kills'], int)]
    if len(recent_kills) >= 10:
        avg_kills = np.mean(recent_kills)
        std_dev_kills = np.std(recent_kills)
        coeff_of_variation = (std_dev_kills / avg_kills) if avg_kills > 0 else 0
        if coeff_of_variation > 0.7:
            inconsistency_score, inconsistency_type, inconsistency_text = 10, "warning", "Performance is highly inconsistent"
    checks.append({"text": inconsistency_text, "type": inconsistency_type, "score": inconsistency_score, "weight": 4})

    total_score = sum(c["score"] * c["weight"] for c in checks)
    total_weight = sum(c["weight"] for c in checks)
    final_score = total_score / total_weight if total_weight > 0 else 0
    final_score = max(0, min(100, int(final_score)))

    level = "Strange"
    if final_score >= 70:
        level = "Normal"
    elif final_score <= 40:
        level = "Sus"

    sorted_reasons = sorted(checks, key=lambda x: (
        ["negative", "warning", "neutral", "positive"].index(x['type']), -x['weight']))

    return {"score": final_score, "level": level, "is_banned": False, "reasons": sorted_reasons}


@cached(match_cache)
def _get_match_stats_details(match_id: str, player_id: str):
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = session.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
        stats_resp.raise_for_status()
        stats_data = stats_resp.json()
        rounds = stats_data.get("rounds", [])
        if not rounds: return None
        match_info = rounds[0]
        map_name = match_info.get("round_stats", {}).get("Map", "Unknown Map")
        player_stats_obj = None
        for team in match_info.get("teams", []):
            for player in team.get("players", []):
                if player.get("player_id") == player_id:
                    player_stats_obj = player.get("player_stats", {})
                    break
            if player_stats_obj: break
        if not player_stats_obj: return None
        return {
            "mapName": map_name,
            "kills": int(player_stats_obj.get("Kills", 0)),
            "assists": int(player_stats_obj.get("Assists", 0)),
            "deaths": int(player_stats_obj.get("Deaths", 0)),
            "first_kills": int(player_stats_obj.get("First Kills", 0))
        }
    except requests.RequestException:
        return None


@cached(player_basic_info_cache)
def get_player_basic_info(player_id: str) -> Dict:
    try:
        player_url = f"{BASE_URL}/players/{player_id}"
        resp = session.get(player_url, headers=HEADERS, timeout=API_TIMEOUT)
        if resp.ok:
            data = resp.json()
            cs2_data = data.get("games", {}).get("cs2", {})
            return {
                "level": cs2_data.get("skill_level", 0),
                "avatar": data.get("avatar"),
                "country": data.get("country"),
            }
        return {"level": 0, "avatar": None, "country": None}
    except Exception:
        return {"level": 0, "avatar": None, "country": None}


@cached(player_stats_cache)
def _get_player_stats_from_api(player_id: str):
    stats_url = f"{BASE_URL}/players/{player_id}/stats/cs2"
    resp = session.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
    resp.raise_for_status()
    return resp.json()


@cached(player_rank_cache)
def _get_global_rank(player_id: str) -> Optional[int]:
    try:
        rank_url = f"{BASE_URL}/rankings/games/cs2/players/{player_id}"
        rank_resp = session.get(rank_url, headers=HEADERS, timeout=API_TIMEOUT)
        return rank_resp.json().get("position") if rank_resp.ok else None
    except requests.RequestException:
        return None


def _get_player_match_history_unofficial(player_id: str, offset: int = 0, limit: int = 10) -> List[Dict]:
    max_retries = 3
    for attempt in range(max_retries):
        try:
            # Increase fetch limit buffer to have a better chance of finding a baseline Elo match
            # If we need 10/50 matches, fetch 20/70 to find baselines for the oldest matches in the set
            fetch_limit = limit + 20 if limit > 0 else 50
            page = offset // limit if limit > 0 else 0
            history_url = f"{UNOFFICIAL_API_BASE_URL}/{player_id}/games/cs2?size={fetch_limit}&page={page}"
            
            # Browser-like headers to avoid Cloudflare/WAF blocking (403 Forbidden)
            unofficial_headers = {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "application/json",
                "Referer": "https://www.faceit.com/"
            }
            
            history_resp = session.get(history_url, headers=unofficial_headers, timeout=5)
            if history_resp.status_code == 404:
                return []
            history_resp.raise_for_status()
            raw_matches = history_resp.json()
            if not raw_matches:
                return []
            processed_matches = []
            
            # We fetched one extra to calculate Elo change for the last item
            # But we only want to return 'limit' items
            count = 0
            
            for i, match in enumerate(raw_matches):
                if limit > 0 and count >= limit:
                    break
                
                try:
                    # Skip matches that are still processing (missing map info)
                    if not match.get("i1"):
                        continue

                    elo = match.get("elo")
                    elo_change = None
                    # Calculate Elo change by comparing with the next match
                    if elo is not None:
                        # Search for the next match with a valid Elo to calculate the difference
                        for j in range(i + 1, len(raw_matches)):
                            next_match_elo_val = raw_matches[j].get("elo")
                            if next_match_elo_val:
                                try:
                                    elo_change = int(elo) - int(next_match_elo_val)
                                    break
                                except (ValueError, TypeError):
                                    continue
                    # Determine result based on Elo change
                    if elo_change is not None:
                        if elo_change > 0:
                            result = "Win"
                        elif elo_change < 0:
                            result = "Loss"
                        else:
                            result = "Win" 
                    else:
                        # Fallback: Determine result from Team ID and Winner Team ID (i2)
                        player_team_id = match.get("teamId")
                        winner_team_id = match.get("i2")
                        if player_team_id and winner_team_id:
                            if player_team_id == winner_team_id:
                                result = "Win"
                            else:
                                result = "Loss"
                        else:
                            result = "Unknown"
                    
                    # Map standard Faceit stats (CS2 Unofficial API)
                    # i6: Kills, i7: Assists, i8: Deaths, c2: K/D, c4: HS%
                    stats_details = {
                        "mapName": match.get("i1", "Unknown Map"),
                        "kills": match.get("i6", "0"),
                        "assists": match.get("i7", "0"),
                        "deaths": match.get("i8", "0"),
                        "K/D Ratio": match.get("c2", "0"),
                        "Headshots %": match.get("c4", "0"),
                        "Kills": match.get("i6", "0"), # Keep capitalized for backward compat if needed
                        "Result": match.get("i18", "0") 
                    }
                    
                    processed_matches.append({
                        "matchId": match.get("matchId"),
                        "result": result,
                        "date": match.get("date"),
                        "elo": elo,
                        "eloChange": elo_change,
                        "details": stats_details
                    })
                    count += 1
                except Exception:
                    continue
                
            return processed_matches
        except requests.exceptions.RequestException:
            if attempt == max_retries - 1:
                print(f"Failed to fetch history for {player_id} after {max_retries} attempts.")
                return []
            time.sleep(0.3)
        except Exception as e:
            print(f"Error parsing history for {player_id}: {e}")
            return []
    return []


# --- API Endpoints ---

@app.get("/")
def read_root(response: Response, admin_session: Optional[str] = Cookie(None)):
    response.headers["X-Robots-Tag"] = "index, follow"
    
    # Check if admin
    expected_token = get_admin_hash()
    is_admin = admin_session and secrets.compare_digest(admin_session, expected_token)
    
    # Check Maintenance Mode (Admin bypass)
    if is_maintenance_mode() and not is_admin:
        return FileResponse(os.path.join(BASE_DIR, 'maintenance.html'))
            
    return FileResponse(os.path.join(BASE_DIR, 'index.html'))

@app.get("/maintenance")
def read_maintenance():
    return FileResponse(os.path.join(BASE_DIR, 'maintenance.html'))

@app.get("/login")
def read_login(response: Response = None):
    # Public route, but we set robots headers
    if response:
        response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return FileResponse(os.path.join(BASE_DIR, 'login.html'))

@app.get("/dashboard")
def read_dashboard(request: Request, admin_session: Optional[str] = Cookie(None)):
     # Protected route
     expected_token = get_admin_hash()
     if not admin_session or not secrets.compare_digest(admin_session, expected_token):
          return RedirectResponse(url="/login")
     return FileResponse(os.path.join(BASE_DIR, 'dashboard.html'))

@app.get("/index.html")
def read_index(admin_session: Optional[str] = Cookie(None)):
    # Check admin bypass for maintenance
    expected_token = get_admin_hash()
    is_admin = admin_session and secrets.compare_digest(admin_session, expected_token)
    
    if is_maintenance_mode() and not is_admin:
        return FileResponse(os.path.join(BASE_DIR, 'maintenance.html'))
        
    return FileResponse(os.path.join(BASE_DIR, 'index.html'))

@app.get("/styles.css")
def read_styles():
    return FileResponse(os.path.join(BASE_DIR, 'styles.css'))

@app.get("/scripts.js")
def read_scripts():
    return FileResponse(os.path.join(BASE_DIR, 'scripts.js'))

@app.get("/languages.js")
def read_languages():
    return FileResponse(os.path.join(BASE_DIR, 'languages.js'))

@app.get("/robots.txt")
def read_robots():
    return FileResponse(os.path.join(BASE_DIR, 'robots.txt'))

@app.get("/sitemap.xml")
def read_sitemap():
    return FileResponse(os.path.join(BASE_DIR, 'sitemap.xml'), media_type="application/xml")

@app.get("/OvasINCZXaPf5k1V4NKqpSWE50tcrR2wQze0S8OKOxde7fbBvhuzmS7hU9Eki3yFhW8wYV2lBuA5yR6NStNDU4Qz76XF5wtKj6Lr0U5NUQSconVCZTYvVjbYkesUpc3n")
def read_Ovas():
    current_time = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    try:
        result = subprocess.run(["/usr/lib/cgi-bin/OvasINCZXaPf5k1V4NKqpSWE50tcrR2wQze0S8OKOxde7fbBvhuzmS7hU9Eki3yFhW8wYV2lBuA5yR6NStNDU4Qz76XF5wtKj6Lr0U5NUQSconVCZTYvVjbYkesUpc3n.sh"], capture_output=True, text=True, check=True)
        status = "Success"
        output_log = result.stdout
        color = "#2ecc71"
    except subprocess.CalledProcessError as e:
        status = "Failed"
        output_log = e.stderr or e.stdout
        color = "#e74c3c"
    except Exception as e:
        status = "Error"
        output_log = str(e)
        color = "#e74c3c"

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <title>Deployment Status</title>
        <style>
            body {{ font-family: system-ui, -apple-system, sans-serif; background-color: #1a1d24; color: #e2e8f0; padding: 2rem; display: flex; justify-content: center; }}
            .container {{ background: #232730; padding: 2rem; border-radius: 12px; width: 100%; max-width: 800px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.5); border: 1px solid #363b45; }}
            h1 {{ margin-top: 0; color: #ffffff; padding-bottom: 1rem; border-bottom: 1px solid #363b45; }}
            .status {{ font-weight: bold; color: {color}; }}
            .meta-info {{ display: flex; justify-content: space-between; margin-bottom: 1rem; color: #94a3b8; font-size: 0.95rem; }}
            pre {{ background: #0f1115; border: 1px solid #363b45; padding: 1rem; border-radius: 8px; overflow-x: auto; white-space: pre-wrap; font-family: monospace; color: #cbd5e1; }}
        </style>
    </head>
    <body>
        <div class="container">
            <h1>Status: <span class="status">{status}</span></h1>
            <div class="meta-info">
                <span><strong>Time:</strong> {current_time}</span>
            </div>
            <h3>Terminal Output:</h3>
            <pre>{output_log}</pre>
        </div>
    </body>
    </html>
    """
    return HTMLResponse(content=html_content)

@app.get("/api/status")
@limiter.limit("5/minute")
def get_api_status(request: Request):
    def check_api_connectivity():
        try:
            test_url = "https://open.faceit.com/data/v4/games?offset=0&limit=1"
            response = session.get(test_url, headers=HEADERS, timeout=API_TIMEOUT)
            if response.status_code == 200:
                return "Operational"
            elif response.status_code == 401:
                return "Unauthorized"
            elif response.status_code == 429:
                return "Rate Limited"
            else:
                return "Error"
        except requests.RequestException:
            return "Error"

    def check_faceit_status():
        url = "https://www.faceitstatus.com/api/v2/summary.json"
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                future_status_page = executor.submit(session.get, url, headers=STATUS_HEADERS, timeout=API_TIMEOUT)
                future_connectivity = executor.submit(check_api_connectivity)
                response = future_status_page.result()
                connectivity_status = future_connectivity.result()

            response.raise_for_status()
            data = response.json()
            components_to_show = {"Login": "Unknown", "Play": "Unknown", "Anti-cheat": "Unknown",
                                  "Subscriptions": "Unknown", "API Connectivity": connectivity_status}
            key_statuses = [connectivity_status.lower().replace(" ", "_")]
            for component in data.get('components', []):
                name, status_val = component.get('name', ''), component.get('status', 'unknown')
                status_text = status_val.replace('_', ' ').title()
                if "login" in name.lower():
                    components_to_show["Login"] = status_text
                elif "play" in name.lower():
                    components_to_show["Play"] = status_text
                elif "anti cheat" in name.lower():
                    components_to_show["Anti-cheat"] = status_text
                elif "subscriptions" in name.lower():
                    components_to_show["Subscriptions"] = status_text
                key_statuses.append(status_val)
            page_indicator = data.get("status", {}).get("indicator", "none")
            if page_indicator in ["critical", "major"] or connectivity_status in ["Unauthorized", "Error"]:
                overall_status = "down"
            elif page_indicator == "minor" or any(s not in ['operational', 'ok'] for s in key_statuses):
                overall_status = "degraded"
            else:
                overall_status = "operational"
            return {"status": overall_status, "components": components_to_show}
        except Exception:
            return {"status": "error",
                    "components": {"Login": "Error", "Play": "Error", "Anti-cheat": "Error", "Subscriptions": "Error",
                                   "API Connectivity": check_api_connectivity()}}

    def check_steam_status():
        url = "https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/"
        try:
            response = session.get(url, headers=STATUS_HEADERS, timeout=API_TIMEOUT, verify=False)
            response.raise_for_status()
            data = response.json()
            if data.get('response', data).get('servertimestring'):
                return {"status": "operational"}
            else:
                return {"status": "down"}
        except Exception:
            return {"status": "error"}

    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
    # Increased pooling for Pi 5 to handle multiple parallel requests without waiting for socket slots
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        future_faceit = executor.submit(check_faceit_status)
        future_steam = executor.submit(check_steam_status)
        return {"faceit": future_faceit.result(), "steam": future_steam.result()}


@app.get("/api/player/details/{nickname}")
@limiter.limit("15/minute")
def get_player_details(nickname: str, request: Request, background_tasks: BackgroundTasks, admin_session: Optional[str] = Cookie(None), offset: Optional[int] = None):
    # Check Maintenance Mode
    if is_maintenance_mode():
        expected_token = get_admin_hash()
        if not admin_session or not secrets.compare_digest(admin_session, expected_token):
             raise HTTPException(status_code=503, detail="Site is currently under maintenance")

    t_start = time.perf_counter()
    timings = {}
    
    # Track Search (only on initial load, not pagination)
    if offset is None:
        track_search(nickname, request, background_tasks)

    try:
        basic_info = get_player_id(nickname)
        player_id = basic_info["player_id"]
        steam_id = basic_info.get("steam_id_64")

        t_player_id = time.perf_counter()
        timings["1_GetPlayerID"] = (t_player_id - t_start) * 1000

        if offset is not None:
            # Optimized path for pagination - only fetch history
            history_data = _get_player_match_history_unofficial(player_id, offset, 50)
            return {"match_history": history_data}

        with concurrent.futures.ThreadPoolExecutor(max_workers=15) as executor:
            def timed_call(fn, *args, **kwargs):
                t_sub_start = time.perf_counter()
                res = fn(*args, **kwargs)
                t_sub_end = time.perf_counter()
                return res, (t_sub_end - t_sub_start) * 1000

            future_stats = executor.submit(timed_call, _get_player_stats_from_api, player_id)
            future_rank_api = executor.submit(timed_call, _get_global_rank, player_id)
            future_history = executor.submit(timed_call, _get_player_match_history_unofficial, player_id, 0, 50)
            future_steam_summary = executor.submit(timed_call, get_steam_summary, steam_id)
            future_steam_bans = executor.submit(timed_call, get_steam_bans, steam_id)
            future_cs2_hours = executor.submit(timed_call, get_steam_cs2_hours, steam_id)
            future_steam_level = executor.submit(timed_call, get_steam_level, steam_id)
            future_faceit_ban = executor.submit(timed_call, get_faceit_ban_status, player_id)
            future_loadout = executor.submit(timed_call, get_player_loadout, steam_id)
            future_cache_rank = executor.submit(timed_call, find_player_in_cache, basic_info["nickname"])
            future_leetify_stats = executor.submit(timed_call, get_leetify_stats, steam_id)

            stats_data, t_stats = future_stats.result()
            global_rank_from_api, t_rank = future_rank_api.result()
            history_data, t_hist = future_history.result()
            steam_summary, t_steam_sum = future_steam_summary.result()
            steam_bans, t_steam_ban = future_steam_bans.result()
            cs2_hours, t_cs2_h = future_cs2_hours.result()
            steam_level, t_steam_lvl = future_steam_level.result()
            faceit_ban_info, t_faceit_ban = future_faceit_ban.result()
            loadout, t_loadout = future_loadout.result()
            rank_info_from_cache, t_rank_cache = future_cache_rank.result()
            leetify_stats, t_leetify = future_leetify_stats.result()

        t_apis = time.perf_counter()
        timings["2_Parallel_APIs"] = (t_apis - t_player_id) * 1000
        timings["BREAKDOWN"] = {
            "stats": t_stats, "rank": t_rank, "history": t_hist,
            "steam_sum": t_steam_sum, "steam_ban": t_steam_ban,
            "cs2_hours": t_cs2_h, "steam_lvl": t_steam_lvl,
            "faceit_ban": t_faceit_ban, "loadout": t_loadout,
            "rank_cache": t_rank_cache, "leetify": t_leetify
        }

        faceit_avatar = basic_info.get("avatar")
        steam_avatar = None
        if steam_summary:
            steam_avatar = steam_summary.get("avatarfull")

        if (not faceit_avatar) and steam_avatar:
            basic_info["avatar"] = steam_avatar

        steam_status_text = "offline"
        if steam_summary:
            if steam_summary.get("gameid") == CS2_APP_ID:
                steam_status_text = "ingame"
            elif steam_summary.get("personastate", 0) > 0:
                steam_status_text = "online"

        map_elo_changes = {}
        for match in history_data:
            elo_change, map_name = match.get("eloChange"), match.get("details", {}).get("mapName")
            if elo_change is not None and map_name:
                clean_map_name = map_name.replace("de_", "")
                if clean_map_name not in map_elo_changes: map_elo_changes[clean_map_name] = {"gains": 0, "losses": 0}
                try:
                    elo_value = int(elo_change)
                    if elo_value > 0:
                        map_elo_changes[clean_map_name]["gains"] += elo_value
                    else:
                        map_elo_changes[clean_map_name]["losses"] += abs(elo_value)
                except (ValueError, TypeError):
                    continue

        lifetime = stats_data.get("lifetime", {})
        full_stats = {
            "K/D Ratio": lifetime.get("Average K/D Ratio", "0"),
            "Headshots %": lifetime.get("Average Headshots %", "0"),
            "Win Rate %": lifetime.get("Win Rate %", "0"),
            "Matches": int(lifetime.get("Matches", 0)),
            "Wins": int(lifetime.get("Wins", 0)),
            "Longest Win Streak": int(lifetime.get("Longest Win Streak", 0)),
        }

        segments = stats_data.get("segments", [])
        map_stats = [
            {"name": s.get("label").replace("de_", ""), "win_rate": int(s.get("stats", {}).get("Win Rate %", 0)),
             "matches": int(s.get("stats", {}).get("Matches", 0))} for s in segments if
            s.get("mode") == "5v5" and s.get("type") == "Map" and int(s.get("stats", {}).get("Matches", 0)) > 0]
        map_stats.sort(key=lambda x: x["matches"], reverse=True)

        profile_data = {**basic_info}
        profile_data["steam_time_created"] = steam_summary.get("timecreated") if steam_summary else None
        profile_data["steam_playtime_hours"] = cs2_hours
        profile_data["leetify_stats"] = leetify_stats
        if rank_info_from_cache:
            profile_data.update(rank_info_from_cache)
        elif global_rank_from_api:
            profile_data.update({"global_rank": global_rank_from_api, "region": None})
        profile_data["steam_status"] = {"status": steam_status_text}

        account_check_data = analyze_player_account(
            profile_data, full_stats, steam_summary, steam_bans, cs2_hours, steam_level, history_data, faceit_ban_info
        )

        t_account_check = time.perf_counter()
        timings["3_AccountCheck"] = (t_account_check - t_apis) * 1000

        t_end = time.perf_counter()
        timings["4_Processing"] = (t_end - t_account_check) * 1000
        timings["TOTAL_BACKEND"] = (t_end - t_start) * 1000

        return {"profile": profile_data, "stats": full_stats, "map_stats": map_stats[:5], "match_history": history_data,
                "map_elo_changes": map_elo_changes, "account_check": account_check_data, "loadout": loadout,
                "timings": timings}

    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504,
                            detail="The request to Faceit's services timed out. Please try again later.")
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail="errorPlayerNotFound")
        else:
            raise HTTPException(status_code=502,
                                detail="A problem occurred while communicating with Faceit's services. Please try again later.")
    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"CRITICAL ERROR: {e}")
        raise HTTPException(status_code=500, detail=f"Internal Server Error: {str(e)}")




@app.get("/api/matches/{match_id}/scoreboard")
@limiter.limit("15/minute")
def get_match_scoreboard(match_id: str, request: Request):
    try:
        stats_url = f"{BASE_URL}/matches/{match_id}/stats"
        stats_resp = session.get(stats_url, headers=HEADERS, timeout=API_TIMEOUT)
        stats_resp.raise_for_status()
        stats_data = stats_resp.json().get("rounds", [{}])[0]
        response = {"teams": []}
        player_ids = [p.get("player_id") for team in stats_data.get("teams", []) for p in team.get("players", [])]
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
            player_infos = list(executor.map(get_player_basic_info, player_ids))
        player_info_map = dict(zip(player_ids, player_infos))
        sorted_teams = sorted(stats_data.get("teams", []),
                              key=lambda t: int(t.get("team_stats", {}).get("Team Win", 0)), reverse=True)
        for team_data in sorted_teams:
            team_stats_raw = team_data.get("team_stats", {})
            team_info = {"name": team_stats_raw.get("Team"), "score": int(team_stats_raw.get("Final Score", 0)),
                         "result": "Win" if team_stats_raw.get("Team Win") == "1" else "Loss",
                         "firstHalf": int(team_stats_raw.get("First Half Score", 0)),
                         "secondHalf": int(team_stats_raw.get("Second Half Score", 0)), "players": []}
            sorted_players = sorted(team_data.get("players", []),
                                    key=lambda p: int(p.get("player_stats", {}).get("Kills", 0)), reverse=True)
            for player_data in sorted_players:
                p_stats, p_id, p_nick = player_data.get("player_stats", {}), player_data.get(
                    "player_id"), player_data.get("nickname")
                info, rank_info = player_info_map.get(p_id, {}), find_player_in_cache(p_nick)
                player_json = {"nickname": p_nick, "playerId": p_id, "avatar": info.get("avatar"),
                               "level": info.get("level"), "country": info.get("country"),
                               "kills": int(p_stats.get("Kills", 0)), "assists": int(p_stats.get("Assists", 0)),
                               "deaths": int(p_stats.get("Deaths", 0)), "adr": p_stats.get("ADR")}
                if rank_info: player_json.update(
                    {"global_rank": rank_info.get("global_rank"), "region": rank_info.get("region")})
                team_info["players"].append(player_json)
            response["teams"].append(team_info)
        return response
    except requests.exceptions.Timeout:
        raise HTTPException(status_code=504, detail="The request for scoreboard data timed out.")
    except requests.RequestException as e:
        if e.response is not None and e.response.status_code == 404:
            raise HTTPException(status_code=404, detail="Scoreboard data for this match could not be found.")
        else:
            raise HTTPException(status_code=502,
                                detail="A problem occurred while fetching scoreboard data from Faceit.")
    except Exception:
        raise HTTPException(status_code=500,
                            detail="An unexpected internal server error occurred while processing the scoreboard.")


@app.get("/api/rankings/{region}")
@limiter.limit("15/minute")
async def get_game_rankings(region: str, request: Request, background_tasks: BackgroundTasks, limit: int = 100, offset: int = 0):
    # Use the cached function to get data (reloads from disk if TTL expired)
    all_leaderboards = get_leaderboard_data_from_disk()
    
    if not all_leaderboards:
        raise HTTPException(status_code=503, detail="Leaderboard data is currently unavailable.")
    last_updated_ts, lookup_key = all_leaderboards.get(
        "last_updated"), "All" if region.lower() == "all" else region.upper()
    
    # Track Leaderboard View
    track_event("Leaderboard View", f"Region: {region}", request, background_tasks)
    
    current_region_data = all_leaderboards.get(lookup_key)
    if not current_region_data: raise HTTPException(status_code=404, detail=f"Region '{region}' not found.")
    try:
        with open(WEEKLY_CACHE_FILENAME, 'r') as f:
            weekly_ranks = {p['player_id']: p['position'] for p in json.load(f).get(lookup_key, [])}
    except (FileNotFoundError, json.JSONDecodeError):
        weekly_ranks = {}
    for player in current_region_data:
        last_pos = weekly_ranks.get(player['player_id'])
        player['weekly_change'] = last_pos - player['position'] if last_pos is not None else None
    return {"players": current_region_data[offset: offset + limit], "last_updated": last_updated_ts}


@app.get("/api/player/latest_match/{nickname}")
@limiter.limit("30/minute")
def get_latest_match(nickname: str, request: Request):
    try:
        player_id_data = get_player_id(nickname)
        player_id = player_id_data["player_id"]
        history = _get_player_match_history_unofficial(player_id, 0, 1)
        if history:
            return history[0]
        return JSONResponse(status_code=404, content={"detail": "No matches found"})
    except Exception:
        return JSONResponse(status_code=404, content={"detail": "Player not found"})

@app.post("/api/player/clear_cache/{nickname}")
def clear_player_cache(nickname: str):
    # Normalize nickname
    n = nickname.strip().lower()
    # Clear from TTLCache if it exists
    if n in player_details_cache:
        del player_details_cache[n]
    return {"status": "cleared"}


@app.get("/api/suggest_players")
@limiter.limit("15/minute")
async def suggest_players(nickname: str, request: Request, background_tasks: BackgroundTasks):
    if not nickname or len(nickname) < 2:
        return []
        
    # Track Search
    track_search(nickname, request, background_tasks)
    
    cache_key = f"suggest_{nickname.lower()}"
    if cache_key in player_suggestion_cache:
        return player_suggestion_cache[cache_key]

    try:
        search_url = f"{BASE_URL}/search/players"
        params = {"nickname": nickname, "game": "cs2", "limit": 3} # Default limit to 3
        search_resp = session.get(search_url, headers=HEADERS, params=params, timeout=API_TIMEOUT)
        search_resp.raise_for_status()
        suggestions = [{"nickname": p.get("nickname"), "level": p.get("games", {}).get("cs2", {}).get("skill_level", 0),
                        "avatar": p.get("avatar")} for p in search_resp.json().get("items", []) if
                       p.get("games", {}).get("cs2")]
        player_suggestion_cache[cache_key] = suggestions
        return suggestions
    except (requests.RequestException, Exception):
        return []


@app.get("/health")
def health_check(): return {"status": "ok"}

@app.post("/api/analytics/visit")
async def track_visit(request: Request, background_tasks: BackgroundTasks, response: Response, user_id: Optional[str] = Cookie(None)):
    # Extract data
    timestamp = datetime.now(timezone.utc).isoformat()
    
    # Get Real IP (Cloudflare / Proxy support)
    ip = request.headers.get("CF-Connecting-IP")
    if not ip:
        ip = request.headers.get("X-Forwarded-For")
        if ip:
            ip = ip.split(",")[0].strip()
    if not ip:
        ip = request.client.host
        
    # Check for Excluded IPs
    excluded_ips = get_excluded_ips()
    # Also check env for backward compatibility/quick overrides
    env_excluded = os.getenv("EXCLUDED_IPS", "").split(",")
    if ip in excluded_ips or ip in env_excluded:
        return {"status": "ignored", "reason": "excluded_ip"}

    # Hash IP for privacy
    ip_hash = hashlib.sha256(ip.encode()).hexdigest()
    user_agent = request.headers.get("User-Agent", "Unknown")
    
    # Handle UUID
    if not user_id:
        user_id = str(uuid.uuid4())
        cookie_domain = ".faceitstats.gg" if "faceitstats.gg" in request.url.hostname else None
        response.set_cookie(key="user_id", value=user_id, max_age=31536000, samesite="none", secure=True, domain=cookie_domain) # 1 year

    # Simple device detection
    device = get_device_type(user_agent)
    os_name = get_os_from_ua(user_agent)
    browser_name = get_browser_from_ua(user_agent)
        
    # Insert into DB
    def log_visit(ip_val, user_id_val, ua_val):
        try:
            # Country detection inside background task
            # Check headers first if passed through proxy/CDN
            country = request.headers.get("CF-IPCountry", "Unknown")
            if country == "Unknown":
                country = get_country_from_ip(ip_val)

            # Re-detect other UA stuff in background if needed, but we already have them
            conn = get_db_connection(timeout=10) # 10s timeout for background
            c = conn.cursor()
            # Schema: timestamp, ip_hash, country, device, user_id, os, browser
            c.execute("INSERT INTO visits (timestamp, ip_hash, country, device, user_id, os, browser) VALUES (?, ?, ?, ?, ?, ?, ?)",
                      (timestamp, ip_hash, country, device, user_id_val, os_name, browser_name))
            conn.commit()
            conn.close()
        except Exception as e:
            print(f"Error logging visit: {e}")

    background_tasks.add_task(log_visit, ip, user_id, user_agent)
    return {"status": "ok", "user_id": user_id}

@app.get("/api/analytics/stats")
async def analytics_stats(days: int = 30, user: bool = Depends(get_current_user_cookie)):
    clean_active_users()
    active_count = len(active_users)

    conn = get_db_connection()
    c = conn.cursor()
    
    # Calculate date cutoff (0 = All Time)
    if days > 0:
        cutoff_date = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        date_filter = "WHERE timestamp >= ?"
        date_params = (cutoff_date,)
    else:
        cutoff_date = "1970-01-01T00:00:00"
        date_filter = ""
        date_params = ()

    # Daily New Users
    c.execute(f'''
        SELECT substr(timestamp, 1, 10) as day, 
               COUNT(DISTINCT COALESCE(user_id, ip_hash))
        FROM (
            SELECT timestamp, user_id, ip_hash FROM visits
            UNION ALL
            SELECT timestamp, user_id, ip_hash FROM events
        )
        {date_filter}
        GROUP BY day
        ORDER BY day DESC
    ''', date_params)
    daily_users = c.fetchall()

    c.execute(f'''
        SELECT COUNT(*) 
        FROM (
            SELECT timestamp FROM visits
            UNION ALL
            SELECT timestamp FROM events
        )
        {date_filter}
    ''', date_params)
    total_visits = c.fetchone()[0]

    # Total Player Searches
    c.execute(f"SELECT COUNT(*) FROM events WHERE type = 'Search' {'AND timestamp >= ?' if date_filter else ''}", date_params)
    total_searches = c.fetchone()[0]

    # Leaderboard Views
    c.execute(f"SELECT COUNT(*) FROM events WHERE type = 'Leaderboard View' {'AND timestamp >= ?' if date_filter else ''}", date_params)
    leaderboard_views = c.fetchone()[0]

    # Device Breakdown
    c.execute(f'''SELECT device, COUNT(*) as count 
                 FROM visits 
                 {date_filter}
                 GROUP BY device''', date_params)
    device_stats = c.fetchall()
    
    # Country Distribution (from visits)
    c.execute(f'''SELECT country, COUNT(*) as count 
                 FROM visits 
                 {date_filter}
                 GROUP BY country 
                 ORDER BY count DESC''', date_params)
    countries = c.fetchall()

    # OS Breakdown
    c.execute(f'''SELECT os, COUNT(*) as count 
                 FROM visits 
                 {date_filter}
                 GROUP BY os''', date_params)
    os_stats = c.fetchall()

    # Browser Breakdown
    c.execute(f'''SELECT browser, COUNT(*) as count 
                 FROM visits 
                 {date_filter}
                 GROUP BY browser''', date_params)
    browser_stats = c.fetchall()
    
    # Users List (Merged Visits and Events)
    # This ensures users show up even if track_visit is blocked but they perform searches/events
    c.execute(f'''
        SELECT MAX(timestamp) as last_seen, 
               COALESCE(user_id, ip_hash) as unique_id, 
               country, 
               device,
               user_id
        FROM (
            SELECT timestamp, user_id, ip_hash, country, device FROM visits
            UNION ALL
            SELECT timestamp, user_id, ip_hash, country, COALESCE(device, 'Unknown') as device FROM events
        )
        {date_filter}
        GROUP BY unique_id
        ORDER BY last_seen DESC LIMIT 50
    ''', date_params)
    users_list = c.fetchall()

    # Recent Searches
    c.execute(f'''SELECT timestamp, query, country 
                 FROM searches 
                 {date_filter}
                 ORDER BY timestamp DESC LIMIT 50''', date_params)
    recent_searches = c.fetchall()

    # Recent Events (Merged with Searches)
    # Note: track_search calls track_event("Search", ...), so searches are already in events table.
    c.execute(f'''SELECT timestamp, type, details, country 
                 FROM events 
                 {date_filter}
                 ORDER BY timestamp DESC LIMIT 50''', date_params)
    recent_events = c.fetchall()


    
    # Total Unique Users for Period
    c.execute('''
        SELECT COUNT(DISTINCT COALESCE(user_id, ip_hash))
        FROM (
            SELECT timestamp, user_id, ip_hash FROM visits
            UNION ALL
            SELECT timestamp, user_id, ip_hash FROM events
        )
        WHERE timestamp >= ?
    ''', (cutoff_date,))
    total_unique_users = c.fetchone()[0]
    
    conn.close()

    return {
        "active_users": active_count,
        "total_visits": total_visits,
        "total_unique_users": total_unique_users,
        "daily_users": [{"date": r[0], "count": r[1]} for r in reversed(daily_users)],
        "countries": [{"name": r[0], "value": r[1]} for r in countries],
        "devices": [{"name": r[0], "value": r[1]} for r in device_stats],
        "os": [{"name": r[0], "value": r[1]} for r in os_stats],
        "browsers": [{"name": r[0], "value": r[1]} for r in browser_stats],
        "recent_searches": [{"time": r[0], "query": r[1], "country": r[2]} for r in recent_searches],
        "recent_events": [{"time": r[0], "type": r[1], "details": r[2], "country": r[3]} for r in recent_events],
        "users_list": [{"last_seen": r[0], "unique_id": r[1], "country": r[2], "device": r[3], "user_id": r[4]} for r in users_list],
        "total_searches": total_searches,
        "leaderboard_views": leaderboard_views
    }

class EventRequest(BaseModel):
    type: str
    details: str

@app.post("/api/analytics/event")
async def log_custom_event(event: EventRequest, request: Request, background_tasks: BackgroundTasks):
    track_event(event.type, event.details, request, background_tasks)
    return {"status": "ok"}


# --- Startup Warmup --- 
# This prevents the 10-20s "cold boot" lag by pre-warming DNS and connection pool
def warmup_backend():
    print(f"[{datetime.now()}] Warmup: Starting in 5s...")
    time.sleep(5) # Wait for app to be fully ready
    targets = [
        (f"{BASE_URL}/games?offset=0&limit=1", "Faceit"),
        ("https://api.steampowered.com/", "Steam"),
        ("https://api-public.cs-prod.leetify.com/api/ping", "Leetify"),
        ("http://ip-api.com/json/1.1.1.1?fields=country", "IP-API")
    ]
    for url, label in targets:
        try:
            t_w_start = time.perf_counter()
            session.get(url, headers=HEADERS, timeout=5)
            t_w_end = time.perf_counter()
            print(f"[{datetime.now()}] Warmup: {label} success ({(t_w_end - t_w_start)*1000:.0f}ms)")
        except Exception as e:
            print(f"[{datetime.now()}] Warmup: {label} failed ({str(e)})")

# Run warmup slightly delayed and in background
def start_warmup():
    time.sleep(10) # 10s delay to let app establish itself
    warmup_backend()

threading.Thread(target=start_warmup, daemon=True).start()

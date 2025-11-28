import os
import hashlib
from datetime import datetime, timezone

# Mock Request object
class MockRequest:
    def __init__(self, headers, client_host):
        self.headers = headers
        self.client = type('obj', (object,), {'host': client_host})

def track_visit_logic(request, excluded_ips_env):
    # Simulate the logic in faceit_api.py
    
    # Get Real IP (Cloudflare / Proxy support)
    ip = request.headers.get("CF-Connecting-IP")
    if not ip:
        ip = request.headers.get("X-Forwarded-For")
        if ip:
            ip = ip.split(",")[0].strip()
    if not ip:
        ip = request.client.host
        
    # Check for Excluded IPs
    excluded_ips = excluded_ips_env.split(",")
    if ip in excluded_ips:
        return {"status": "ignored", "reason": "excluded_ip", "ip": ip}

    # Hash IP for privacy
    ip_hash = hashlib.sha256(ip.encode()).hexdigest()
    return {"status": "ok", "ip": ip, "hash": ip_hash}

def verify_logic():
    print("Test 1: Direct connection (no headers)")
    req1 = MockRequest({}, "1.2.3.4")
    res1 = track_visit_logic(req1, "")
    print(f"Result: {res1['ip']} (Expected: 1.2.3.4)")
    
    print("\nTest 2: Cloudflare Header")
    req2 = MockRequest({"CF-Connecting-IP": "5.6.7.8"}, "1.2.3.4")
    res2 = track_visit_logic(req2, "")
    print(f"Result: {res2['ip']} (Expected: 5.6.7.8)")
    
    print("\nTest 3: X-Forwarded-For Header")
    req3 = MockRequest({"X-Forwarded-For": "9.10.11.12, 1.2.3.4"}, "1.2.3.4")
    res3 = track_visit_logic(req3, "")
    print(f"Result: {res3['ip']} (Expected: 9.10.11.12)")
    
    print("\nTest 4: Excluded IP")
    req4 = MockRequest({"CF-Connecting-IP": "5.6.7.8"}, "1.2.3.4")
    res4 = track_visit_logic(req4, "5.6.7.8,9.9.9.9")
    print(f"Result: {res4['status']} (Expected: ignored)")

if __name__ == "__main__":
    verify_logic()

import json

with open("benchmark_checkpoint.json", "r") as f:
    data = json.load(f)

averages = {}

# Calculate averages for each level
for level_str, players in data.items():
    if not players:
        continue
    
    count = len(players)
    sums = {
        "reaction_time": 0,
        "preaim": 0,
        "spray": 0,
        "ct_opening": 0,
        "t_opening": 0,
        "trade": 0
    }
    
    for p in players:
        for k in sums.keys():
            if k in p and p[k] is not None:
                sums[k] += p[k]
                
    # Format with 1 decimal place, except reaction time to integer maybe? No, let's stick to consistent rounding
    averages[level_str] = {
        "reaction_time": round(sums["reaction_time"] / count, 1),
        "preaim": round(sums["preaim"] / count, 2),
        "spray": round(sums["spray"] / count, 1),
        "ct_opening": round(sums["ct_opening"] / count, 1),
        "t_opening": round(sums["t_opening"] / count, 1),
        "trade": round(sums["trade"] / count, 1)
    }

# Write back to level_benchmarks.json
with open("level_benchmarks.json", "w") as f:
    json.dump(averages, f, indent=4)

print("Updated level_benchmarks.json successfully!")

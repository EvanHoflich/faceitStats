#!/bin/bash
echo "--- Starting leaderboard update at $(date) ---"

# Navigate to your project directory
cd /Users/evanhoflich/FaceitTracker/

# MODIFIED: Pull from GitHub FIRST to ensure we are up-to-date
echo "Pulling latest changes from GitHub to sync..."
git pull origin main --no-rebase

# Now that we are synced, generate the new file
echo "Running cache_builder.py to fetch new data..."
/opt/homebrew/bin/python3 cache_builder.py

# Now, add, commit, and push the new data
echo "Adding new data to Git..."
git add data/leaderboard_cache.json
echo "Committing changes..."
git commit -m "chore: Automated leaderboard update for $(date)"
echo "Pushing changes to GitHub..."
git push origin main

echo "--- Finished leaderboard update ---"
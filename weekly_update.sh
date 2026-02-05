#!/bin/bash
echo "--- Starting WEEKLY snapshot at $(date) ---"

# Navigate to your project directory
cd /Users/evanhoflich/FaceitTracker/

# MODIFIED: Pull from GitHub FIRST to ensure we are up-to-date
echo "Pulling latest changes from GitHub to sync..."
git pull origin main --no-rebase

# Now that we are synced, generate the new file
echo "Running create_weekly_snapshot.py..."
/opt/homebrew/bin/python3 create_weekly_snapshot.py

# Now, add, commit, and push ONLY the weekly snapshot file
echo "Adding new snapshot to Git..."
git add data/weekly_leaderboard_cache.json
echo "Committing snapshot..."
git commit -m "chore: Automated weekly snapshot update"
echo "Pushing snapshot to GitHub..."
git push origin main

echo "--- Finished WEEKLY snapshot ---"

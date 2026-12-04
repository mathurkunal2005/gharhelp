#!/bin/bash
# Commit the latest features and push to GitHub.
cd "$(dirname "$0")"
git add .
git commit -m "Fix iPhone status bar overlap"
git push

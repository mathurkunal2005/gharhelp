#!/bin/bash
# Commit the UI update and push it; Render redeploys automatically.
cd "$(dirname "$0")"
git add .
git commit -m "New Forest and cream UI, bottom tab bar, installable PWA"
git push

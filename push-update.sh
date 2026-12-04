#!/bin/bash
# Commit the latest features and push to GitHub.
cd "$(dirname "$0")"
git add .
git commit -m "Make layout responsive for all screen sizes"
git push

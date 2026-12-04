#!/bin/bash
# Commit the latest features and push to GitHub.
cd "$(dirname "$0")"
git add .
git commit -m "Add chat, UPI pay link, receipts, map view, calendar, live status, earnings and flashcards"
git push

#!/bin/bash
# Commit the latest features and push to GitHub.
cd "$(dirname "$0")"
git add .
git commit -m "Add arrival code, push alerts, days off, salary reminders, full Hindi and CI tests"
git push

#!/bin/bash
# One-time: commit GharHelp and push it to github.com/mathurkunal2005/gharhelp
cd "$(dirname "$0")"
git init -b main
git add .
git commit -m "GharHelp: verified household help booking platform"
git remote add origin https://github.com/mathurkunal2005/gharhelp.git 2>/dev/null
git push -u origin main

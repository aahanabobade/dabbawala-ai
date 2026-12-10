#!/bin/sh
# Keep the dabbawala team running in the background
while true; do
  python -u supervisor.py
  sleep 3
done &

# Run the API in front
exec python -m uvicorn api:app --host 0.0.0.0 --port "${PORT:-8000}"

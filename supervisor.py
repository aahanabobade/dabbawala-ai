import asyncio
import os
import random
import subprocess
import sys
import time

import asyncpg
from dotenv import load_dotenv

load_dotenv()

NAMES = ["Raju", "Shyam", "Ganesh", "Sunil", "Vitthal"]
VICTIMS_PER_RAIN = 3
RESTART_AFTER_SECONDS = 5

LATEST_RAIN = "select coalesce(max(id), 0) from rain_events"
SAVE_VICTIMS = "update rain_events set victims = $2 where id = $1"


def start(name):
    return subprocess.Popen([sys.executable, "-u", "worker.py", name])


async def main():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], ssl="require")
    last_rain = await conn.fetchval(LATEST_RAIN)
    workers = {name: start(name) for name in NAMES}
    restart_at = {}

    try:
        while True:
            latest = await conn.fetchval(LATEST_RAIN)
            if latest > last_rain:
                last_rain = latest
                victims = random.sample(NAMES, VICTIMS_PER_RAIN)
                print(f"\n*** MUMBAI RAINS! Down: {', '.join(victims)} ***\n")
                for name in victims:
                    workers[name].kill()  # instant, no time to clean up
                await conn.execute(SAVE_VICTIMS, latest, victims)

            for name in NAMES:
                if workers[name].poll() is None:
                    continue  # still alive
                if name not in restart_at:
                    restart_at[name] = time.monotonic() + RESTART_AFTER_SECONDS
                elif time.monotonic() >= restart_at[name]:
                    print(f"+++ {name} is back +++")
                    workers[name] = start(name)
                    del restart_at[name]

            await asyncio.sleep(1)
    finally:
        for worker in workers.values():
            worker.kill()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nAll dabbawalas gone home")

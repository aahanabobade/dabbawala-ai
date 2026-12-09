import asyncio
import os

import asyncpg
from dotenv import load_dotenv

load_dotenv()


async def main():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], ssl="require")
    await conn.execute("insert into rain_events default values")
    await conn.close()
    print("It's raining!")


asyncio.run(main())
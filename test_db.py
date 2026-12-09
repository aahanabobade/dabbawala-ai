import asyncio
import os

import asyncpg
from dotenv import load_dotenv

load_dotenv()


async def main():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], ssl="require")
    count = await conn.fetchval("select count(*) from tiffins")
    print(f"Connected! Tiffins in the system: {count}")
    await conn.close()


asyncio.run(main())
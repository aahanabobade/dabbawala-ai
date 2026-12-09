import asyncio
import os
import sys

import asyncpg
from dotenv import load_dotenv

load_dotenv()

LANGUAGES = [
    "Hindi", "Marathi", "Gujarati", "Tamil", "Telugu",
    "Kannada", "Malayalam", "Bengali", "Punjabi", "Odia",
]


async def place_order(conn, message):
    # Transaction: either all 10 tiffins are created, or none are
    async with conn.transaction():
        order_id = await conn.fetchval(
            "insert into orders (message) values ($1) returning id", message
        )
        await conn.executemany(
            "insert into tiffins (order_id, language) values ($1, $2)",
            [(order_id, language) for language in LANGUAGES],
        )
    return order_id


async def main():
    message = " ".join(sys.argv[1:]) or "Your lunch is on the way!"
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], ssl="require")
    try:
        await place_order(conn, message)
        print(f"Order placed! {len(LANGUAGES)} tiffins are waiting at Andheri.")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
import asyncio
import os
import sys
import uuid

import asyncpg
from dotenv import load_dotenv

from translate import translate

load_dotenv()

NEXT_STATION = {"andheri": "dadar", "dadar": "churchgate"}
MAX_AI_ATTEMPTS = 3

# Borrow one tiffin for 30 seconds. "skip locked" means two dabbawalas
# can never grab the same tiffin. Expired tiffins can be borrowed again.
PICK_UP = """
update tiffins
set status = 'carried',
    carried_by = $1,
    lease_until = now() + interval '30 seconds',
    attempts = attempts + 1,
    updated_at = now()
where id = (
    select id from tiffins
    where status = 'waiting'
       or (status = 'carried' and lease_until < now())
    order by created_at
    limit 1
    for update skip locked
)
returning id, language, station, attempts,
    (select message from orders where orders.id = tiffins.order_id) as message
"""

# "carried_by = $2" means this only works if we still hold the tiffin
DROP_OFF = """
update tiffins
set station = $3, translation = coalesce($4, translation),
    status = 'waiting', carried_by = null, lease_until = null,
    attempts = 0, updated_at = now()
where id = $1 and carried_by = $2 and status = 'carried'
returning id
"""

DELIVER = """
update tiffins
set status = 'delivered', lease_until = null, updated_at = now()
where id = $1 and carried_by = $2 and status = 'carried'
returning id
"""

REGISTER = """
insert into deliveries (tiffin_id, delivered_by) values ($1, $2)
on conflict do nothing
"""

GIVE_UP = """
update tiffins
set status = 'failed', lease_until = null, updated_at = now()
where id = $1 and carried_by = $2 and status = 'carried'
"""


async def move(conn, me, tiffin, translation):
    """Finish one hop. Returns where the tiffin went, or None if we lost it."""
    next_station = NEXT_STATION.get(tiffin["station"])

    if next_station:
        moved = await conn.fetchval(
            DROP_OFF, tiffin["id"], me, next_station, translation
        )
        return next_station if moved else None

    # Last station: deliver and sign the register together
    async with conn.transaction():
        moved = await conn.fetchval(DELIVER, tiffin["id"], me)
        if moved:
            await conn.execute(REGISTER, tiffin["id"], me)
    return "DELIVERED" if moved else None


async def carry(conn, me, name, tiffin):
    language = tiffin["language"]
    rescued = " (RESCUED!)" if tiffin["attempts"] > 1 else ""
    print(f"{name} picked up {language} at {tiffin['station']}{rescued}")

    translation = None
    if tiffin["station"] == "andheri":
        try:
            # Must finish before our 30 second lease runs out
            translation = await asyncio.wait_for(
                translate(tiffin["message"], language), timeout=20
            )
            print(f"   cooked: {translation}")
        except Exception as error:
            print(f"   {language} -> AI failed: {type(error).__name__}")
            if tiffin["attempts"] >= MAX_AI_ATTEMPTS:
                await conn.execute(GIVE_UP, tiffin["id"], me)
            # Otherwise the lease runs out and someone tries again
            return

    await asyncio.sleep(2)  # the journey

    result = await move(conn, me, tiffin, translation)
    print(f"   {language} -> {result or 'lost, someone else took it'}")


async def main():
    name = sys.argv[1] if len(sys.argv) > 1 else "Raju"
    me = f"{name}-{uuid.uuid4().hex[:6]}"
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], ssl="require")
    print(f"{me} is ready for work")

    while True:
        tiffin = await conn.fetchrow(PICK_UP, me)
        if tiffin is None:
            await asyncio.sleep(1)
            continue
        await carry(conn, me, name, tiffin)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nGone home for the day")